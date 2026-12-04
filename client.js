/**
 * Client half of dsh-video-fetch: a global sidebar entry plus the main panel
 * page where a link is pasted and downloaded through the Host bridge.
 */
window.__ModuleLoader__.load({
  id: 'dsh-video-fetch',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'video.fetch'
    const API = '/api/video-fetch'
    const PANEL_ID = 'video-fetch'

    const zh = {
      panel: '视频下载',
      title: '视频下载',
      subtitle: '粘贴链接，自动识别平台并取最高画质存档。',
      placeholder: '直接粘贴抖音分享文字或链接都行，会自动取出里面的链接',
      download: '下载',
      downloading: '提交中…',
      quality: '画质',
      qBest: '最高画质',
      q2160: '4K 上限',
      q1440: '2K 上限',
      q1080: '1080p 上限',
      q720: '720p 上限',
      q540: '540p 上限',
      qAudio: '仅音频 MP3',
      empty: '还没有下载记录。粘一条链接按「下载」，或直接回车。',
      running: '下载中',
      done: '已完成',
      failed: '失败',
      cancel: '取消',
      reveal: '打开位置',
      copy: '复制路径',
      copied: '已复制',
      output: '保存到',
      saveDir: '保存',
      dirSaved: '已保存',
      browse: '浏览…',
      parent: '上一级',
      useThisFolder: '选用此文件夹',
      close: '关闭',
      emptyFolder: '这里没有子文件夹',
      truncated: '子文件夹太多，只显示了前一部分',
      dirFailed: '保存目录失败：',
      revealFailed: '打开位置失败：',
      notDetected: '未识别',
      platformDouyin: '抖音',
      platformBilibili: 'B站',
      platformYoutube: 'YouTube',
      platformTiktok: 'TikTok',
      platformKuaishou: '快手',
      platformXiaohongshu: '小红书',
      platformWeibo: '微博',
      platformInstagram: 'Instagram',
      platformX: 'X',
      platformGeneric: '其它站点',
      pythonMissing: '未找到可用的 Python 解释器：在「插件」页把 pythonPath 指向 python.exe。',
      badLink: '没找到 http(s) 链接：整段分享文字也可以直接粘贴。',
      queued: '排队中',
    }

    const en = {
      panel: 'Video fetch',
      title: 'Video fetch',
      subtitle: 'Paste a link; the platform is detected and the best quality is saved.',
      placeholder: 'Paste a share message or a link; the URL inside is picked out automatically',
      download: 'Download',
      downloading: 'Starting…',
      quality: 'Quality',
      qBest: 'Best',
      q2160: 'Up to 4K',
      q1440: 'Up to 2K',
      q1080: 'Up to 1080p',
      q720: 'Up to 720p',
      q540: 'Up to 540p',
      qAudio: 'Audio only (MP3)',
      empty: 'No downloads yet. Paste a link and press Download, or hit Enter.',
      running: 'Downloading',
      done: 'Done',
      failed: 'Failed',
      cancel: 'Cancel',
      reveal: 'Show in folder',
      copy: 'Copy path',
      copied: 'Copied',
      output: 'Saved to',
      saveDir: 'Save',
      dirSaved: 'Saved',
      browse: 'Browse…',
      parent: 'Up one level',
      useThisFolder: 'Use this folder',
      close: 'Close',
      emptyFolder: 'No subfolders here',
      truncated: 'Too many subfolders; only the first part is listed',
      dirFailed: 'Could not save the folder: ',
      revealFailed: 'Could not open the location: ',
      notDetected: 'Not detected',
      platformDouyin: 'Douyin',
      platformBilibili: 'Bilibili',
      platformYoutube: 'YouTube',
      platformTiktok: 'TikTok',
      platformKuaishou: 'Kuaishou',
      platformXiaohongshu: 'Xiaohongshu',
      platformWeibo: 'Weibo',
      platformInstagram: 'Instagram',
      platformX: 'X',
      platformGeneric: 'Other site',
      pythonMissing: 'No usable Python interpreter. Set pythonPath to python.exe in the plugin settings.',
      badLink: 'No http(s) link found - pasting the whole share message works too.',
      queued: 'Queued',
    }

    const CSS = `
.vf-root{display:flex;flex-direction:column;height:100%;min-height:0;overflow:auto;padding:20px 24px 40px;gap:14px;
  color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.vf-head{display:flex;flex-direction:column;gap:3px}
.vf-title{font-size:16px;font-weight:600;letter-spacing:.01em}
.vf-sub{color:var(--dsw-alias-label-tertiary);font-size:12px}
.vf-form{display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.vf-input{width:100%;box-sizing:border-box;min-height:58px;resize:vertical;padding:10px 12px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:inherit;font:inherit;outline:none}
.vf-input:focus{border-color:var(--dsw-alias-state-business-primary)}
.vf-dir{height:30px;box-sizing:border-box;flex:1;min-width:160px;padding:0 10px;border-radius:8px;font:inherit;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:inherit;outline:none}
.vf-dir:focus{border-color:var(--dsw-alias-state-business-primary)}
.vf-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.vf-select{height:30px;padding:0 8px;border-radius:8px;font:inherit;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:inherit;outline:none}
.vf-btn{height:30px;padding:0 14px;border-radius:8px;border:1px solid transparent;font:inherit;cursor:pointer;
  background:var(--dsw-alias-state-business-primary);color:#fff}
.vf-btn[disabled]{opacity:.45;cursor:default}
.vf-btn.ghost{background:transparent;color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2)}
.vf-btn.ghost:hover{background:var(--dsw-alias-interactive-bg-hover)}
.vf-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:999px;font-size:11px;
  color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.vf-spacer{flex:1}
.vf-list{display:flex;flex-direction:column;gap:10px}
.vf-card{display:flex;flex-direction:column;gap:6px;padding:11px 12px;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.vf-card-title{display:flex;align-items:center;gap:8px;font-weight:500}
.vf-card-title .vf-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
.vf-status{font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.vf-bar{height:4px;border-radius:999px;overflow:hidden;background:var(--dsw-alias-border-l2)}
.vf-bar > i{display:block;height:100%;background:var(--dsw-alias-state-business-primary);transition:width .3s ease}
.vf-bar.indet > i{width:35%;animation:vf-slide 1.2s ease-in-out infinite}
@keyframes vf-slide{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}
.vf-meta{display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.vf-path{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;
  color:var(--dsw-alias-label-secondary);word-break:break-all}
.vf-err{color:var(--dsw-alias-state-error-primary);font-size:12px}
.vf-note{color:var(--dsw-alias-state-warn-label);font-size:11px}
.vf-empty{padding:10px 2px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.vf-actions{display:flex;gap:8px;align-items:center}
.vf-browser{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}
.vf-browser-list{display:flex;flex-wrap:wrap;gap:6px;max-height:190px;overflow:auto}
.vf-dirrow{padding:4px 10px;border-radius:8px;font:inherit;cursor:pointer;color:inherit;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base)}
.vf-dirrow:hover{background:var(--dsw-alias-interactive-bg-hover)}
.vf-dot{width:7px;height:7px;border-radius:999px;background:var(--dsw-alias-state-business-primary)}
.vf-dot.done{background:var(--dsw-alias-state-success-primary)}
.vf-dot.failed{background:var(--dsw-alias-state-error-primary)}
`

    const PLATFORMS = [
      ['douyin', /douyin\.com|iesdouyin\.com/],
      ['bilibili', /bilibili\.com|b23\.tv/],
      ['tiktok', /tiktok\.com/],
      ['youtube', /youtube\.com|youtu\.be/],
      ['kuaishou', /kuaishou\.com|chenzhongtech/],
      ['xiaohongshu', /xiaohongshu\.com|xhslink/],
      ['weibo', /weibo\.com|weibo\.cn/],
      ['instagram', /instagram\.com/],
      ['x', /(^|\/\/)(x|twitter)\.com/],
    ]

    // A share message is a sentence with the link buried in it; keep only the link.
    function extractLink(raw) {
      const text = String(raw || '')
      const found = text.match(/https?:\/\/[!-~]+/i)
      if (!found) return ''
      return found[0].replace(/[)\]}"'>,.;:!?]+$/, '')
    }

    function detectPlatform(raw) {
      const text = (raw || '').toLowerCase()
      if (!text) return ''
      for (const [id, pattern] of PLATFORMS) {
        if (pattern.test(text)) return id
      }
      return /^https?:\/\//.test(text) ? 'generic' : ''
    }

    function platformLabel(t, id) {
      if (!id) return t('notDetected')
      const key = `platform${id.charAt(0).toUpperCase()}${id.slice(1)}`
      const label = t(key)
      return label === key ? t('platformGeneric') : label
    }

    function sizeText(bytes) {
      if (!bytes || !Number.isFinite(bytes)) return ''
      const mb = bytes / 1048576
      return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`
    }

    function durationText(seconds) {
      if (!seconds || !Number.isFinite(seconds)) return ''
      const total = Math.round(seconds)
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
    }

    function baseName(filePath) {
      if (!filePath) return ''
      const parts = String(filePath).split(/[\\/]/)
      return parts[parts.length - 1] || filePath
    }

    async function postJson(path, body) {
      const response = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
      try {
        return await response.json()
      } catch {
        return { ok: false, error: `HTTP ${response.status}` }
      }
    }

    function copyText(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text))
      }
      return Promise.resolve(fallbackCopy(text))
    }

    function fallbackCopy(text) {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      try { document.execCommand('copy') } catch { /* clipboard unavailable */ }
      document.body.removeChild(area)
    }

    function JobCard({ job, t, now, onCancel, onReveal }) {
      const [copied, setCopied] = useState(false)
      const running = job.status === 'running'
      const result = job.result || {}
      const elapsed = job.endedAt ? Math.round((job.endedAt - job.startedAt) / 1000) : Math.round((now - job.startedAt) / 1000)
      const name = result.path ? baseName(result.path) : (job.url || '')
      const specs = result.ok
        ? [result.width && result.height ? `${result.width}×${result.height}` : '',
          result.videoCodec, result.videoBitrateKbps ? `${result.videoBitrateKbps}kbps` : '',
          result.fps ? `${result.fps}fps` : '',
          sizeText(result.sizeBytes), durationText(result.durationSec)].filter(Boolean).join(' · ')
        : ''

      return h('div', { className: 'vf-card' },
        h('div', { className: 'vf-card-title' },
          h('span', { className: `vf-dot ${job.status}` }),
          h('span', { className: 'vf-name', title: name }, name),
          h('span', { className: 'vf-status' },
            running ? `${t('running')} ${elapsed}s` : `${t(job.status === 'done' ? 'done' : 'failed')} · ${elapsed}s`),
        ),
        running ? h('div', { className: `vf-bar ${typeof job.progress === 'number' ? '' : 'indet'}` },
          h('i', { style: typeof job.progress === 'number' ? { width: `${Math.max(3, job.progress)}%` } : undefined }))
          : null,
        running && job.stage ? h('div', { className: 'vf-status' }, job.stage) : null,
        specs ? h('div', { className: 'vf-meta' }, specs) : null,
        result.ok && result.notes && result.notes.length
          ? result.notes.map((note, index) => h('div', { className: 'vf-note', key: index }, note))
          : null,
        job.status === 'failed' ? h('div', { className: 'vf-err' }, job.error || t('failed')) : null,
        job.status === 'failed' && job.hint ? h('div', { className: 'vf-note' }, job.hint) : null,
        result.ok ? h('div', { className: 'vf-path' }, result.path) : null,
        h('div', { className: 'vf-actions' },
          running
            ? h('button', {
              type: 'button',
              className: 'vf-btn ghost',
              onClick: () => onCancel(job.id),
            }, t('cancel'))
            : null,
          result.ok ? h('button', {
            type: 'button',
            className: 'vf-btn ghost',
            onClick: () => onReveal(result.path),
          }, t('reveal')) : null,
          result.ok ? h('button', {
            type: 'button',
            className: 'vf-btn ghost',
            onClick: () => {
              copyText(result.path)
              setCopied(true)
              setTimeout(() => setCopied(false), 1400)
            },
          }, copied ? t('copied') : t('copy')) : null,
        ),
      )
    }

    function DirBrowser(props) {
      const { t, onChoose, onClose } = props
      const [listing, setListing] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)

      const load = useCallback(async (target) => {
        setBusy(true)
        try {
          const url = target ? `${API}/list-dir?path=${encodeURIComponent(target)}` : `${API}/list-dir`
          const response = await fetch(url, { headers: { Accept: 'application/json' } })
          const data = await response.json()
          if (!data.ok) {
            setError(data.error || 'failed')
            return
          }
          setListing(data)
          setError('')
        } catch (failure) {
          setError(String((failure && failure.message) || failure))
        } finally {
          setBusy(false)
        }
      }, [])

      useEffect(() => { load('') }, [load])

      const parent = listing && listing.crumbs && listing.crumbs.length > 1
        ? listing.crumbs[listing.crumbs.length - 2].path
        : ''
      const entries = listing ? listing.entries || [] : []

      return h('div', { className: 'vf-browser' },
        h('div', { className: 'vf-row' },
          h('button', {
            type: 'button', className: 'vf-btn ghost', disabled: busy || !parent,
            onClick: () => load(parent),
          }, t('parent')),
          h('span', { className: 'vf-path', style: { flex: 1 } }, listing ? listing.path : '…'),
        ),
        error ? h('div', { className: 'vf-err' }, error) : null,
        h('div', { className: 'vf-browser-list' },
          entries.length === 0 ? h('div', { className: 'vf-empty' }, t('emptyFolder')) : null,
          entries.map((entry) => h('button', {
            type: 'button', className: 'vf-dirrow', key: entry.path, title: entry.path,
            onClick: () => load(entry.path),
          }, entry.name)),
        ),
        listing && listing.truncated ? h('div', { className: 'vf-note' }, t('truncated')) : null,
        h('div', { className: 'vf-row' },
          h('button', {
            type: 'button', className: 'vf-btn', disabled: busy || !listing,
            onClick: () => onChoose(listing.path),
          }, t('useThisFolder')),
          h('button', { type: 'button', className: 'vf-btn ghost', onClick: onClose }, t('close')),
        ),
      )
    }

    function Page(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const [url, setUrl] = useState('')
      const [quality, setQuality] = useState('best')
      const [jobs, setJobs] = useState([])
      const [info, setInfo] = useState(null)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState('')
      const [now, setNow] = useState(Date.now())
      const [dir, setDir] = useState('')
      const [savedDir, setSavedDir] = useState('')
      const [dirBusy, setDirBusy] = useState(false)
      const [browserOpen, setBrowserOpen] = useState(false)
      const mounted = useRef(true)

      useEffect(() => () => { mounted.current = false }, [])

      const refresh = useCallback(async () => {
        try {
          const response = await fetch(`${API}/jobs`, { headers: { Accept: 'application/json' } })
          const data = await response.json()
          if (mounted.current && data && data.ok) setJobs(data.jobs || [])
        } catch { /* host bridge not reachable yet */ }
      }, [])

      useEffect(() => {
        refresh()
        fetch(`${API}/info`, { headers: { Accept: 'application/json' } })
          .then((response) => response.json())
          .then((data) => {
            if (!mounted.current || !data || !data.ok) return
            setInfo(data)
            if (data.defaultQuality) setQuality(data.defaultQuality)
            if (data.outputDir) {
              setDir(data.outputDir)
              setSavedDir(data.outputDir)
            }
          })
          .catch(() => {})
      }, [refresh])

      const runningCount = jobs.filter((job) => job.status === 'running').length

      useEffect(() => {
        if (runningCount === 0) return undefined
        const poll = setInterval(refresh, 900)
        const clock = setInterval(() => setNow(Date.now()), 500)
        return () => {
          clearInterval(poll)
          clearInterval(clock)
        }
      }, [runningCount > 0, refresh])

      const submit = useCallback(async () => {
        const value = extractLink(url)
        if (busy) return
        if (!value) {
          setNotice(t('badLink'))
          return
        }
        setBusy(true)
        setNotice('')
        const data = await postJson('/download', { url: value, quality })
        setBusy(false)
        if (!data || !data.ok) {
          setNotice((data && data.error) || t('failed'))
          return
        }
        setUrl('')
        refresh()
      }, [url, quality, busy, refresh, t])

      const cancel = useCallback(async (id) => {
        await postJson('/cancel', { id })
        refresh()
      }, [refresh])

      const reveal = useCallback(async (filePath) => {
        const data = await postJson('/reveal', { path: filePath })
        if (!data || !data.ok) setNotice(`${t('revealFailed')}${(data && data.error) || 'unknown error'}`)
      }, [t])

      const chooseDir = useCallback(async () => {
        setDirBusy(true)
        const data = await postJson('/pick-dir', {})
        setDirBusy(false)
        if (!data || !data.ok) {
          if (data && data.cancelled) return
          setNotice(`${t('dirFailed')}${(data && data.error) || 'unknown error'}`)
          return
        }
        setDir(data.outputDir)
        setSavedDir(data.outputDir)
        setNotice('')
      }, [t])

      const saveDir = useCallback(async (value) => {
        const next = (typeof value === 'string' ? value : dir).trim()
        if (!next) return
        setDirBusy(true)
        const data = await postJson('/dir', { path: next })
        setDirBusy(false)
        if (!data || !data.ok) {
          setNotice(`${t('dirFailed')}${(data && data.error) || 'unknown error'}`)
          return
        }
        setDir(data.outputDir)
        setSavedDir(data.outputDir)
        setNotice('')
      }, [dir, t])

      const platform = detectPlatform(extractLink(url) || url)
      const qualityOptions = [
        ['best', t('qBest')], ['2160', t('q2160')], ['1440', t('q1440')],
        ['1080', t('q1080')], ['720', t('q720')], ['540', t('q540')], ['audio', t('qAudio')],
      ]

      return h('div', { className: 'vf-root' },
        h('style', null, CSS),
        h('div', { className: 'vf-head' },
          h('div', { className: 'vf-title' }, t('title')),
          h('div', { className: 'vf-sub' }, t('subtitle')),
        ),
        h('div', { className: 'vf-form' },
          h('textarea', {
            className: 'vf-input',
            placeholder: t('placeholder'),
            value: url,
            spellCheck: false,
            onChange: (event) => { setUrl(event.target.value); setNotice('') },
            onPaste: (event) => {
              const pasted = event.clipboardData?.getData('text') ?? ''
              const link = extractLink(pasted)
              if (!link) return
              // Douyin's copy button yields a whole sentence: keep just the link.
              event.preventDefault()
              setUrl(link)
              setNotice('')
            },
            onKeyDown: (event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                submit()
              }
            },
          }),
          h('div', { className: 'vf-row' },
            h('span', { className: 'vf-status' }, t('output')),
            h('input', {
              className: 'vf-dir',
              value: dir,
              spellCheck: false,
              title: dir,
              placeholder: 'C:\\Users\\me\\Videos',
              onChange: (event) => { setDir(event.target.value); setNotice('') },
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  saveDir()
                }
              },
            }),
            info && info.picker
              ? h('button', {
                type: 'button',
                className: 'vf-btn ghost',
                disabled: dirBusy,
                onClick: info.picker === 'browse' ? () => setBrowserOpen(true) : chooseDir,
              }, t('browse'))
              : null,
            h('button', {
              type: 'button',
              className: 'vf-btn ghost',
              disabled: dirBusy || !dir.trim() || dir.trim() === savedDir,
              onClick: saveDir,
            }, dir.trim() === savedDir && savedDir ? t('dirSaved') : t('saveDir')),
          ),
          browserOpen
            ? h(DirBrowser, {
              t,
              onClose: () => setBrowserOpen(false),
              onChoose: (picked) => {
                setBrowserOpen(false)
                saveDir(picked)
              },
            })
            : null,
          h('div', { className: 'vf-row' },
            h('span', { className: 'vf-status' }, `${t('quality')}`),
            h('select', {
              className: 'vf-select',
              value: quality,
              onChange: (event) => setQuality(event.target.value),
            }, qualityOptions.map(([value, label]) => h('option', { value, key: value }, label))),
            h('span', { className: 'vf-chip' }, platformLabel(t, platform)),
            h('span', { className: 'vf-spacer' }),
            h('button', {
              type: 'button',
              className: 'vf-btn',
              disabled: busy || !url.trim(),
              onClick: submit,
            }, busy ? t('downloading') : t('download')),
          ),
          notice ? h('div', { className: 'vf-err' }, notice) : null,
        ),
        h('div', { className: 'vf-list' },
          jobs.length === 0
            ? h('div', { className: 'vf-empty' }, t('empty'))
            : jobs.map((job) => h(JobCard, {
              key: job.id, job, t, now, onCancel: cancel, onReveal: reveal,
            })),
        ),
      )
    }

    function PanelIcon(props) {
      const size = props && props.size ? props.size : 18
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('rect', { x: 2.5, y: 4, width: 12, height: 12, rx: 3 }),
        h('path', { d: 'M6.6 7.6 L6.6 12.8 L10.6 10.2 Z', fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M18 8.5 L18 17.5' }),
        h('path', { d: 'M15.4 14.9 L18 17.6 L20.6 14.9' }),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'video-fetch: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, Page))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 12,
          locale: NS,
          label: () => t('panel'),
        }, PanelIcon))
      },
    }
  },
})
