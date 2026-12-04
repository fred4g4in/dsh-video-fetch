// Watchdog check: an engine that stops producing output must be killed by the
// stall budget, while one that keeps printing keeps running past it.
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'vf-stall-'))
const quiet = join(dir, 'quiet.py')
const chatty = join(dir, 'chatty.py')

writeFileSync(quiet, 'import time\ntime.sleep(30)\nprint("__MEDIADL_RESULT__{}")\n')
writeFileSync(chatty, [
  'import sys, time',
  'for i in range(8):',
  '    sys.stderr.write("[mediadl] progress %d\\n" % i)',
  '    sys.stderr.flush()',
  '    time.sleep(1)',
  'print("__MEDIADL_RESULT__{}")',
  '',
].join('\n'))

const run = async (script, limits) => {
  process.env.DSH_VIDEO_FETCH_SCRIPT = script
  // The module reads the script path once, so import a fresh instance per case.
  const mod = await import(`../index.js?case=${encodeURIComponent(script)}`)
  const started = Date.now()
  try {
    await mod.runEngine(process.env.DSH_VIDEO_FETCH_PYTHON || 'python', [], [], limits, undefined, () => {})
    return { ok: true, ms: Date.now() - started }
  } catch (error) {
    return { ok: false, ms: Date.now() - started, error: error.message }
  }
}

const stalled = await run(quiet, { totalMs: 60000, stallMs: 3000 })
console.log('quiet engine ->', stalled.ok ? 'completed' : 'stopped', `${stalled.ms}ms`, stalled.error ?? '')
if (stalled.ok) throw new Error('a silent engine should have been killed by the stall budget')
if (stalled.ms > 12000) throw new Error(`stall watchdog reacted too slowly: ${stalled.ms}ms`)

const alive = await run(chatty, { totalMs: 25000, stallMs: 3000 })
console.log('chatty engine ->', alive.ok ? 'ran to completion' : 'stopped', `${alive.ms}ms`, alive.error ?? '')
if (!alive.ok) throw new Error(`progress should keep the engine alive: ${alive.error}`)

console.log('ok: stall watchdog distinguishes slow from stuck')
