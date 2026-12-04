// Probe: does the yt-dlp engine report progress to the host watchdog?
import { runEngine } from '../index.js'

const url = process.argv[2] ?? 'https://www.bilibili.com/video/BV1GJ411x7h7'
const outDir = process.argv[3] ?? process.cwd()
const script = new URL('../py/mediadl.py', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
process.env.DSH_VIDEO_FETCH_SCRIPT = decodeURIComponent(script)

const mod = await import('../index.js')
const events = []
const started = Date.now()
try {
  const result = await mod.runEngine('python', [], ['--url', url, '--quality', '540', '--dir', outDir],
    { totalMs: 600000, stallMs: 120000 }, undefined, (event) => events.push(event))
  const progress = events.filter((event) => typeof event.progress === 'number')
  console.log('result ok:', result.ok, 'size:', result.sizeBytes)
  console.log('progress events:', progress.length, 'first/last:', progress[0]?.progress, progress.at(-1)?.progress)
  console.log('ms:', Date.now() - started)
  if (progress.length === 0) {
    console.log('WARN: no progress events; the stall watchdog would have nothing to watch')
    process.exitCode = 1
  }
} catch (error) {
  console.log('FAILED:', error.message)
  process.exitCode = 1
}
