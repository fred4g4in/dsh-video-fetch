// Manual check: open the OS file manager at a real file and report what happened.
import { revealFile } from '../index.js'

const target = process.argv[2] ?? 'E:\\工作\\宣传片\\素材\\人间有味首发预告_1440p.mp4'
console.log('target:', target)
const keepAlive = setTimeout(() => {}, 15000)
const started = Date.now()
try {
  const outcome = await revealFile(target)
  console.log(`method=${outcome.method} code=${outcome.code} ms=${Date.now() - started}`)
} catch (error) {
  console.log(`FAILED: ${error.message}`)
} finally {
  clearTimeout(keepAlive)
}
