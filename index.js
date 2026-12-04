/**
 * dsh-video-fetch - paste a link, get the best-quality file.
 *
 * One operation, two callers:
 *   - the `video_download` tool (agent),
 *   - the sidebar page's HTTP bridge under /api/video-fetch (user).
 * Both call the same engine, so results and failures never diverge.
 *
 * Douyin links go through a headless browser that captures the aweme detail
 * payload (no login, no watermark); every other site is delegated to yt-dlp in
 * the same Python interpreter.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const name = 'video-fetch'
export const inject = ['tools', 'workingDirectory']

const ROOT = dirname(fileURLToPath(import.meta.url))
const SCRIPT = process.env.DSH_VIDEO_FETCH_SCRIPT || join(ROOT, 'py', 'mediadl.py')
const MARK = '__MEDIADL_RESULT__'
const QUALITIES = ['best', '2160', '1440', '1080', '720', '540', 'audio']
const ROUTE = '/api/video-fetch'
const MAX_JOBS = 30
const MAX_RUNNING = 3

const DEFAULTS = {
  pythonPath: '',
  outputDir: '',
  cookies: '',
  timeoutMinutes: 120,
  stallMinutes: 5,
  defaultQuality: 'best',
}

/** Mirror of the Python payload: every key is always present. */
const EMPTY_RESULT = {
  ok: false,
  platform: '',
  title: '',
  author: '',
  path: '',
  gearName: '',
  engine: '',
  notes: [],
  width: 0,
  height: 0,
  fps: 0,
  videoCodec: '',
  audioCodec: '',
  videoBitrateKbps: 0,
  audioBitrateKbps: 0,
  durationSec: 0,
  sizeBytes: 0,
  error: '',
  hint: '',
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    platform: { type: 'string' },
    title: { type: 'string' },
    author: { type: 'string' },
    path: { type: 'string' },
    gearName: { type: 'string' },
    engine: { type: 'string' },
    notes: { type: 'array', items: { type: 'string' } },
    width: { type: 'integer' },
    height: { type: 'integer' },
    fps: { type: 'number' },
    videoCodec: { type: 'string' },
    audioCodec: { type: 'string' },
    videoBitrateKbps: { type: 'integer' },
    audioBitrateKbps: { type: 'integer' },
    durationSec: { type: 'number' },
    sizeBytes: { type: 'number' },
    error: { type: 'string' },
    hint: { type: 'string' },
  },
  required: ['ok', 'platform', 'title', 'author', 'path', 'gearName', 'engine', 'notes',
    'width', 'height', 'fps', 'videoCodec', 'audioCodec', 'videoBitrateKbps',
    'audioBitrateKbps', 'durationSec', 'sizeBytes', 'error', 'hint'],
}

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    url: {
      type: 'string',
      description: 'Video page or share short link, e.g. https://v.douyin.com/xxxx/ . '
        + 'Short links are resolved automatically.',
    },
    quality: {
      type: 'string',
      enum: QUALITIES,
      description: 'Quality ceiling. best = highest resolution, then highest bitrate. '
        + 'A number caps the height (2160/1440/1080/720/540); audio extracts MP3.',
    },
    dir: {
      type: 'string',
      description: 'Absolute or workspace-relative output directory. Defaults to <workspace>/downloads.',
    },
  },
  required: ['url'],
}

const LINK_PATTERN = /^https?:\/\//i

/** Share messages wrap the link in prose; the client and the agent both send them as-is. */
function extractLink(raw) {
  const text = typeof raw === 'string' ? raw : ''
  const found = text.match(/https?:\/\/[!-~]+/i)
  if (!found) return ''
  return found[0].replace(/[)\]}"'>,.;:!?]+$/, '')
}

function humanSize(bytes) {
  if (!bytes || !Number.isFinite(bytes)) return '-'
  const mb = bytes / 1048576
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(2)} MB`
}

function humanDuration(seconds) {
  if (!seconds || !Number.isFinite(seconds)) return '-'
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function renderText(value) {
  if (!value.ok) {
    return [
      `Video download failed${value.platform ? ` (${value.platform})` : ''}.`,
      value.error ? `error: ${value.error}` : '',
      value.hint ? `hint: ${value.hint}` : '',
    ].filter(Boolean).join('\n')
  }
  const lines = [
    `Downloaded ${value.platform || 'video'} at ${value.height}p.`,
    `title: ${value.title || '(untitled)'}`,
    value.author ? `author: ${value.author}` : '',
    `path: ${value.path}`,
    `video: ${value.width}x${value.height} ${value.videoCodec} ${value.videoBitrateKbps}kbps`
      + `${value.fps ? ` ${value.fps}fps` : ''} | audio: ${value.audioCodec || 'none'} `
      + `${value.audioBitrateKbps || 0}kbps`,
    `duration: ${humanDuration(value.durationSec)} | size: ${humanSize(value.sizeBytes)}`,
    value.gearName ? `gear: ${value.gearName}` : '',
    value.engine ? `engine: ${value.engine}` : '',
    ...(value.notes || []).map((note) => `note: ${note}`),
  ]
  return lines.filter(Boolean).join('\n')
}

/**
 * Spawn the downloader and collect its single JSON result line.
 * @param {string} python - interpreter command.
 * @param {string[]} preArgs - interpreter arguments before the script path.
 * @param {string[]} args - script arguments.
 * @param {number} timeoutMs - hard deadline for the child process.
 * @param {AbortSignal} [signal] - caller cancellation.
 * @param {(event: {progress?: number, stage?: string}) => void} [onEvent] - progress reporting.
 */
function span(ms) {
  return ms >= 60000 ? `${Math.round(ms / 60000)} minutes` : `${Math.round(ms / 1000)} seconds`
}

function runEngine(python, preArgs, args, limits, signal, onEvent) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [...preArgs, '-X', 'utf-8', SCRIPT, ...args], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    })
    let stdout = ''
    let stderr = ''
    let pending = ''
    let settled = false
    let timer = null
    let watchdog = null

    const finish = (error, value) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (watchdog) clearInterval(watchdog)
      if (signal) signal.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve(value)
    }

    const killTree = () => {
      if (child.exitCode !== null || child.signalCode !== null) return
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
      } else {
        child.kill('SIGTERM')
      }
    }

    const onAbort = () => {
      killTree()
      finish(new Error('download cancelled'))
    }
    if (signal) {
      if (signal.aborted) {
        killTree()
        finish(new Error('download cancelled'))
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    // A big video is allowed to take hours; what must not happen is a silent
    // stall. The total cap stays as a backstop, the stall cap watches progress.
    let lastActivity = Date.now()
    timer = limits.totalMs > 0
      ? setTimeout(() => {
        killTree()
        finish(new Error(`download exceeded ${span(limits.totalMs)} `
          + '(raise timeoutMinutes in the plugin config)'))
      }, limits.totalMs)
      : null
    if (timer && typeof timer.unref === 'function') timer.unref()

    watchdog = limits.stallMs > 0
      ? setInterval(() => {
        if (settled) return
        const idle = Date.now() - lastActivity
        if (idle < limits.stallMs) return
        killTree()
        finish(new Error(`no download progress for ${span(limits.stallMs)} `
          + '(raise stallMinutes in the plugin config if the source is just slow)'))
      }, Math.max(500, Math.min(15000, Math.floor((limits.stallMs || 60000) / 4))))
      : null
    if (watchdog && typeof watchdog.unref === 'function') watchdog.unref()

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      lastActivity = Date.now()
      stdout = (stdout + chunk).slice(-262144)
    })
    child.stderr.on('data', (chunk) => {
      lastActivity = Date.now()
      stderr = (stderr + chunk).slice(-32768)
      if (!onEvent) return
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const text = line.replace(/^\[mediadl\]\s*/, '').trim()
        if (!text) continue
        const percent = /^progress\s+(\d+)$/.exec(text)
        if (percent) onEvent({ progress: Number(percent[1]) })
        else onEvent({ stage: text.slice(0, 160) })
      }
    })

    child.on('error', (error) => finish(error))
    child.on('close', (code) => {
      const line = stdout.split(/\r?\n/).reverse().find((l) => l.startsWith(MARK))
      if (!line) {
        finish(new Error(`downloader produced no result (exit ${code}). ${stderr.trim().slice(-600)}`))
        return
      }
      try {
        finish(null, JSON.parse(line.slice(MARK.length)))
      } catch (error) {
        finish(new Error(`unreadable downloader result: ${error.message}`))
      }
    })
  })
}

/**
 * Find a Python that can import yt-dlp (and, for Douyin, playwright).
 * @param {string} configured - explicit interpreter path from plugin config.
 */
async function pickPython(configured) {
  const candidates = []
  if (configured) candidates.push({ command: configured, preArgs: [] })
  candidates.push({ command: 'python', preArgs: [] })
  candidates.push({ command: 'py', preArgs: ['-3'] })
  candidates.push({ command: 'python3', preArgs: [] })

  const failures = []
  for (const candidate of candidates) {
    const probed = await new Promise((resolve) => {
      const child = spawn(candidate.command, [...candidate.preArgs, '-c',
        'import sys;print(sys.version.split()[0])'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      const timer = setTimeout(() => child.kill(), 15000)
      child.stdout?.setEncoding('utf8')
      child.stdout?.on('data', (chunk) => { out += chunk })
      child.on('error', () => { clearTimeout(timer); resolve(null) })
      child.on('close', (code) => {
        clearTimeout(timer)
        resolve(code === 0 && out.trim() ? out.trim() : null)
      })
    })
    if (probed) return { ...candidate, version: probed }
    failures.push(candidate.command)
  }
  throw new Error(`no usable Python interpreter found (tried ${failures.join(', ')}); `
    + 'set pythonPath in the plugin config')
}

function writeJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
  })
  res.end(text)
}

function readJsonBody(req, limit = 65536) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        resolve(undefined)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        resolve(undefined)
      }
    })
    req.on('error', () => resolve(undefined))
  })
}

/**
 * Explorer reads the reveal switch and its target as two argv entries, and the
 * target must be a file URL whose commas and equals signs are escaped, or a
 * path containing them silently opens the wrong folder.
 * @param {string} windowsPath - absolute Windows path.
 */
function explorerTarget(windowsPath) {
  const href = pathToFileURL(windowsPath, { windows: true }).href
  return href
    .replace(/(?:%[89A-F][0-9A-F])+/gi, (escaped) => decodeURIComponent(escaped))
    .replaceAll(',', '%2C')
    .replaceAll('=', '%3D')
}

/**
 * Reveal one file in the OS file manager.
 * @param {string} target - absolute file path.
 * @returns {Promise<void>} resolves once the launcher accepted the request.
 */
/**
 * Reveal one file in the OS file manager.
 *
 * Explorer must run with a visible window: `windowsHide` maps to
 * CREATE_NO_WINDOW, and when Explorer serves the request from a fresh process
 * instead of handing it to the running shell, the folder window is created
 * hidden and the click looks like it did nothing.
 * @param {string} target - absolute file path.
 * @returns {Promise<{code: number|null, method: string}>} how it was launched.
 */
async function revealFile(target) {
  const windows = process.platform === 'win32'
  const attempts = windows
    ? [
      { method: 'select-url', command: 'explorer.exe', args: ['/select,', explorerTarget(target)] },
      { method: 'select-path', command: 'explorer.exe', args: ['/select,', target] },
      { method: 'open-folder', command: 'explorer.exe', args: [dirname(target)] },
    ]
    : [{
      method: process.platform === 'darwin' ? 'finder' : 'file-manager',
      command: process.platform === 'darwin' ? 'open' : 'xdg-open',
      args: process.platform === 'darwin' ? ['-R', target] : [dirname(target)],
    }]

  let lastError
  for (const attempt of attempts) {
    try {
      const result = await launchVisible(attempt)
      // Explorer reports 1 after delegating to the running shell; 0 and a
      // still-open window (no code yet) are equally fine.
      if (result.code === null || result.code === 0 || result.code === 1) return result
      lastError = new Error(`${attempt.method} exited with ${result.code}`)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error('no file manager accepted the request')
}

/**
 * Start one launcher without a hidden window and resolve on its exit.
 * @param {{method: string, command: string, args: string[]}} attempt
 * @returns {Promise<{code: number|null, method: string}>}
 */
function launchVisible(attempt) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(attempt.command, attempt.args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      })
    } catch (error) {
      reject(error)
      return
    }
    let settled = false
    const finish = (error, code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve({ code, method: attempt.method })
    }
    // Explorer may keep running as the folder window; do not block on it.
    const timer = setTimeout(() => finish(null, null), 6000)
    if (typeof timer.unref === 'function') timer.unref()
    child.on('error', (error) => finish(error))
    child.on('exit', (code) => finish(null, code))
    child.on('spawn', () => child.unref())
  })
}

export function apply(ctx, config) {
  const settings = { ...DEFAULTS, ...(config && typeof config === 'object' ? config : {}) }
  const timeoutMs = Number(settings.timeoutMinutes) > 0 ? Number(settings.timeoutMinutes) * 60000 : 0
  const stallMs = Number(settings.stallMinutes) > 0
    ? Number(settings.stallMinutes) * 60000
    : 5 * 60000
  let pythonPromise

  // The folder picked in the sidebar page outlives the process. It is plugin
  // state, not profile configuration, so it lives beside the profile instead of
  // in the user's cordis.patch.yml; `outputDir` in the row config stays the
  // default that this choice overrides.
  const stateFile = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-video-fetch', 'settings.json')
  let chosenDir = ''
  try {
    const stored = JSON.parse(readFileSync(stateFile, 'utf8'))
    if (typeof stored?.outputDir === 'string' && stored.outputDir.trim()) chosenDir = stored.outputDir.trim()
  } catch { /* first run, or an unreadable file falls back to the configured default */ }

  const rememberDir = (value) => {
    chosenDir = value
    try {
      mkdirSync(dirname(stateFile), { recursive: true })
      writeFileSync(stateFile, `${JSON.stringify({ outputDir: value }, null, 2)}\n`, 'utf8')
      return true
    } catch {
      return false
    }
  }

  const getPython = () => {
    if (!pythonPromise) {
      pythonPromise = pickPython(settings.pythonPath).catch((error) => {
        pythonPromise = undefined
        throw error
      })
    }
    return pythonPromise
  }

  const fallbackDir = () => {
    if (chosenDir) return chosenDir
    if (settings.outputDir) {
      const configured = String(settings.outputDir)
      if (isAbsolute(configured)) return configured
      try {
        return resolvePath(ctx.workingDirectory?.defaultDirectory ?? process.cwd(), configured)
      } catch {
        return configured
      }
    }
    try {
      if (ctx.workingDirectory?.defaultDirectory) return join(ctx.workingDirectory.defaultDirectory, 'downloads')
    } catch { /* service optional for the UI path */ }
    return join(homedir(), 'Downloads', 'dsh-video-fetch')
  }

  /**
   * The single download operation shared by the tool and the sidebar page.
   * @param {{url: string, quality?: string, dir?: string, cwd?: string, signal?: AbortSignal,
   *   onEvent?: (event: {progress?: number, stage?: string}) => void}} request
   */
  async function runDownload(request) {
    const url = extractLink(request.url)
    if (!LINK_PATTERN.test(url)) {
      return { ...EMPTY_RESULT, error: 'url must be an http(s) link',
        hint: '直接整段粘贴抖音分享文字也行，会自动取出里面的链接' }
    }
    const quality = QUALITIES.includes(request.quality) ? request.quality : settings.defaultQuality
    if (!QUALITIES.includes(quality)) {
      return { ...EMPTY_RESULT, error: `unsupported quality "${request.quality}"`,
        hint: `可选：${QUALITIES.join(' / ')}` }
    }

    const requested = typeof request.dir === 'string' && request.dir.trim() ? request.dir.trim() : ''
    const base = requested || fallbackDir()
    const outDir = request.cwd && !isAbsolute(base) ? resolvePath(request.cwd, base) : base
    try {
      mkdirSync(outDir, { recursive: true })
    } catch (error) {
      return { ...EMPTY_RESULT, error: `cannot create ${outDir}: ${error.message}` }
    }

    let python
    try {
      python = await getPython()
    } catch (error) {
      return { ...EMPTY_RESULT, error: error.message, hint: '在「插件」页把 pythonPath 指向 python.exe' }
    }

    const scriptArgs = ['--url', url, '--quality', quality, '--dir', outDir]
    if (settings.cookies) scriptArgs.push('--cookies', String(settings.cookies))

    let payload
    try {
      payload = await runEngine(python.command, python.preArgs, scriptArgs,
        { totalMs: timeoutMs, stallMs }, request.signal, request.onEvent)
    } catch (error) {
      return { ...EMPTY_RESULT, error: error.message, hint: '确认网络可达目标站点，或调大 timeoutMinutes' }
    }

    const merged = { ...EMPTY_RESULT, ...payload }
    if (merged.ok && merged.path && !existsSync(merged.path)) {
      merged.ok = false
      merged.error = `downloader reported ${merged.path} but the file is missing`
    }
    return merged
  }

  ctx.tools.register({
    name: 'video_download',
    description: 'Download a video from a shared link at the highest quality the platform serves, '
      + 'into the workspace. Handles Douyin share links without login (picks the top bitrate gear, '
      + 'watermark-free) and delegates every other site to yt-dlp. '
      + 'Returns the saved file path with measured resolution, codec, bitrate and duration; '
      + 'call present afterwards when the user wants the file as a deliverable.',
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: renderText(value) }],
    },
    async execute(args, exec) {
      let cwd
      try {
        cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      } catch {
        cwd = undefined
      }
      return runDownload({
        url: args?.url,
        quality: args?.quality,
        dir: args?.dir,
        cwd,
        signal: exec.signal,
      })
    },
  })

  // ---------------------------------------------------------------- sidebar page bridge
  const jobs = new Map()
  let sequence = 0

  const publicJob = (job) => ({
    id: job.id,
    url: job.url,
    quality: job.quality,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    platform: job.platform,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    result: job.result,
    error: job.error,
    hint: job.hint,
  })

  const prune = () => {
    const finished = [...jobs.values()].filter((job) => job.status !== 'running')
      .sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0))
    while (jobs.size > MAX_JOBS && finished.length > 0) {
      jobs.delete(finished.shift().id)
    }
  }

  const startJob = (url, quality) => {
    const running = [...jobs.values()].filter((job) => job.status === 'running').length
    if (running >= MAX_RUNNING) return { error: 'too many downloads are running; wait for one to finish' }
    const controller = new AbortController()
    const job = {
      id: `vf-${++sequence}`,
      url,
      quality,
      status: 'running',
      progress: null,
      stage: 'queued',
      platform: '',
      startedAt: Date.now(),
      endedAt: null,
      result: undefined,
      error: '',
      hint: '',
      controller,
    }
    jobs.set(job.id, job)
    runDownload({
      url,
      quality,
      signal: controller.signal,
      onEvent: (event) => {
        if (typeof event.progress === 'number') job.progress = event.progress
        if (event.stage) job.stage = event.stage
      },
    }).then((result) => {
      job.platform = result.platform
      job.progress = result.ok ? 100 : job.progress
      job.status = result.ok ? 'done' : 'failed'
      job.endedAt = Date.now()
      job.result = result.ok ? result : undefined
      job.error = result.ok ? '' : result.error
      job.hint = result.ok ? '' : result.hint
      job.stage = result.ok ? 'done' : 'failed'
      job.controller = undefined
      prune()
    }).catch((error) => {
      job.status = 'failed'
      job.error = error.message
      job.endedAt = Date.now()
      job.controller = undefined
      prune()
    })
    return { job }
  }

  const authorized = (req) => {
    // Cross-site pages are refused before anything else: a foreign Origin can
    // neither read a response (no CORS headers) nor drive a JSON POST.
    const origin = req.headers?.origin
    const host = req.headers?.host
    if (origin === 'null') return false
    if (origin) {
      try {
        if (!host || new URL(origin).host !== host) return false
      } catch {
        return false
      }
    }
    // The Desktop renderer reaches this bridge over IPC, which carries no socket
    // address and no HTTP cookies; the connection service exists for exactly
    // that peer. HTTP requests must pass DSH's own admission instead of the
    // loopback shortcut, so a local process without a session cannot drive it.
    if (!req.socket?.remoteAddress) return true
    let connection
    try {
      connection = ctx.get('connection')
    } catch {
      connection = undefined
    }
    if (connection) {
      if (typeof connection.requestRejection === 'function') {
        try {
          return connection.requestRejection(req) === undefined
        } catch {
          return false
        }
      }
      if (typeof connection.admit === 'function') {
        try {
          const admission = connection.admit(req)
          if (admission && typeof admission.then === 'function') return true
          return !(admission && 'rejection' in admission)
        } catch {
          return false
        }
      }
    }
    // No admission service in this composition: fall back to loopback only.
    const address = req.socket.remoteAddress
    return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
  }

  let pickerKind = false

  ctx.inject(['webServer'], (sctx) => {
    sctx.effect(() => {
      const disposers = [
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/info`,
          handler: (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            writeJson(res, 200, {
              ok: true,
              defaultQuality: settings.defaultQuality,
              qualities: QUALITIES,
              outputDir: fallbackDir(),
              customDir: Boolean(chosenDir),
              picker: pickerKind,
              cookies: Boolean(settings.cookies),
            })
          },
        }),
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/dir`,
          handler: async (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
            const body = await readJsonBody(req)
            const requested = body && typeof body.path === 'string' ? body.path.trim() : ''
            if (!requested) return writeJson(res, 400, { ok: false, error: 'path is required' })
            const target = isAbsolute(requested)
              ? requested
              : resolvePath(ctx.workingDirectory?.defaultDirectory ?? process.cwd(), requested)
            try {
              mkdirSync(target, { recursive: true })
            } catch (error) {
              return writeJson(res, 400, { ok: false, error: `cannot create ${target}: ${error.message}` })
            }
            if (!rememberDir(target)) {
              return writeJson(res, 500, { ok: false, error: `cannot save the folder next to the profile (${stateFile})` })
            }
            writeJson(res, 200, { ok: true, outputDir: target })
          },
        }),
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/download`,
          handler: async (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
            const body = await readJsonBody(req)
            if (!body || typeof body.url !== 'string') {
              return writeJson(res, 400, { ok: false, error: 'body must be { url, quality? }' })
            }
            const started = startJob(body.url.trim(), QUALITIES.includes(body.quality)
              ? body.quality : settings.defaultQuality)
            if (started.error) return writeJson(res, 429, { ok: false, error: started.error })
            writeJson(res, 200, { ok: true, job: publicJob(started.job) })
          },
        }),
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/jobs`,
          handler: (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            const list = [...jobs.values()]
              .sort((a, b) => b.startedAt - a.startedAt)
              .map((job) => publicJob(job))
            writeJson(res, 200, { ok: true, jobs: list })
          },
        }),
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/cancel`,
          handler: async (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
            const body = await readJsonBody(req)
            const job = body && jobs.get(String(body.id))
            if (!job) return writeJson(res, 404, { ok: false, error: 'unknown job' })
            job.controller?.abort()
            writeJson(res, 200, { ok: true })
          },
        }),
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/reveal`,
          handler: async (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
            const body = await readJsonBody(req)
            const target = body && typeof body.path === 'string' ? body.path : ''
            if (!target || !existsSync(target)) return writeJson(res, 404, { ok: false, error: 'file not found' })
            try {
              const outcome = await revealFile(target)
              writeJson(res, 200, { ok: true, method: outcome.method, code: outcome.code })
            } catch (error) {
              writeJson(res, 500, { ok: false, error: error.message })
            }
          },
        }),
      ]
      return () => { for (const dispose of disposers) dispose() }
    }, 'video-fetch: sidebar bridge')
  })

  // The directory-picker seam exposes a discriminated capability, not a method
  // set: `native` opens one OS chooser on the host display, `browse` serves
  // listing primitives the page drives itself (the remote/headless case).
  ctx.inject(['webServer', 'directoryPicker'], (sctx) => {
    const capabilityOf = () => {
      try {
        return sctx.directoryPicker.capability()
      } catch {
        return undefined
      }
    }
    pickerKind = capabilityOf()?.kind ?? false

    const persist = (picked) => {
      const target = isAbsolute(picked)
        ? picked
        : resolvePath(ctx.workingDirectory?.defaultDirectory ?? process.cwd(), picked)
      mkdirSync(target, { recursive: true })
      return rememberDir(target) ? target : ''
    }

    sctx.effect(() => {
      const disposers = [
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/pick-dir`,
          handler: async (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
            const capability = capabilityOf()
            if (!capability || capability.kind !== 'native' || typeof capability.pick !== 'function') {
              return writeJson(res, 400, {
                ok: false,
                mode: capability?.kind ?? 'none',
                error: 'this host has no native folder chooser; use the in-app browser or type a path',
              })
            }
            const controller = new AbortController()
            const timer = setTimeout(() => controller.abort(), 5 * 60000)
            try {
              const picked = await capability.pick(controller.signal)
              if (!picked) return writeJson(res, 200, { ok: false, cancelled: true })
              const target = persist(picked)
              if (!target) return writeJson(res, 500, { ok: false, error: 'cannot save the folder next to the profile' })
              writeJson(res, 200, { ok: true, outputDir: target })
            } catch (error) {
              writeJson(res, 400, { ok: false, error: error.message })
            } finally {
              clearTimeout(timer)
            }
          },
        }),
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/list-dir`,
          handler: async (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            const capability = capabilityOf()
            if (!capability || capability.kind !== 'browse' || typeof capability.list !== 'function') {
              return writeJson(res, 400, { ok: false, error: 'this host has no browsable folder picker' })
            }
            const requested = new URL(req.url, 'http://x').searchParams.get('path') || undefined
            try {
              const listing = await capability.list(requested)
              writeJson(res, 200, {
                ok: true,
                path: listing.path,
                home: listing.home,
                crumbs: listing.crumbs,
                entries: listing.entries,
                truncated: listing.truncated,
              })
            } catch (error) {
              writeJson(res, 400, { ok: false, error: error.message })
            }
          },
        }),
        sctx.webServer.register({
          kind: 'exact',
          path: `${ROUTE}/mkdir`,
          handler: async (req, res) => {
            if (!authorized(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
            if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
            const capability = capabilityOf()
            if (!capability || capability.kind !== 'browse' || typeof capability.createDirectory !== 'function') {
              return writeJson(res, 400, { ok: false, error: 'this host has no browsable folder picker' })
            }
            const body = await readJsonBody(req)
            if (!body || typeof body.path !== 'string' || typeof body.name !== 'string') {
              return writeJson(res, 400, { ok: false, error: 'body must be { path, name }' })
            }
            try {
              writeJson(res, 200, { ok: true, path: await capability.createDirectory(body.path, body.name) })
            } catch (error) {
              writeJson(res, 400, { ok: false, error: error.message })
            }
          },
        }),
      ]
      return () => {
        pickerKind = false
        for (const dispose of disposers) dispose()
      }
    }, 'video-fetch: directory picker routes')
  })
}

export { extractLink, revealFile, runEngine }
