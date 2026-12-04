// Tool-level check: a raw Douyin share message must download, and text without
// a link must fail with the friendly hint instead of a network error.
import { apply, extractLink } from '../index.js'

const registered = []
const ctx = {
  tools: { register: (definition) => { registered.push(definition); return () => {} } },
  workingDirectory: { ensure: async () => process.cwd(), defaultDirectory: process.cwd() },
  // No webServer in this stub: the plugin skips its HTTP bridge entirely.
  inject: () => () => {},
  get: () => undefined,
}

apply(ctx, {})
const tool = registered.find((definition) => definition.name === 'video_download')
if (!tool) throw new Error('video_download was not registered')

const exec = { agent: undefined, signal: new AbortController().signal }
const share = '3.07 :6pm gOX:/ 06/13 R@X.gZ 风浪四起之时，巨舰在浪潮中浮沉。# 电视剧重庆号 # 重庆号阵容官宣 https://v.douyin.com/s6Dy2_iNLEg/ 复制此链接，打开Dou音搜索，直接观看视频！'

console.log('extract:', extractLink(share))

const noLink = await tool.execute({ url: '这条消息里没有网址' }, exec)
console.log('no-link ->', noLink.ok, '|', noLink.error, '|', noLink.hint)
if (noLink.ok) throw new Error('text without a link must not start a download')

const started = Date.now()
const result = await tool.execute({ url: share, quality: '540' }, exec)
console.log('elapsed ms:', Date.now() - started)
console.log('download ->', result.ok, result.platform, `${result.width}x${result.height}`, result.sizeBytes, 'bytes')
console.log('path:', result.path)
if (!result.ok) throw new Error(`share-message download failed: ${result.error}`)
if (!result.path.endsWith('.mp4')) throw new Error('unexpected output')
console.log('ok: raw share text downloads')
