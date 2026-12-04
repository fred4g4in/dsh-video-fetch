// Regression: a pasted share message is not a bare URL.
import { extractLink } from '../index.js'

const cases = [
  [
    '抖音整段分享文字',
    '3.07 :6pm gOX:/ 06/13 R@X.zG 风浪四起之时，巨舰在浪潮中浮沉。# 电视剧重庆号 # 重庆号阵容官宣 https://v.douyin.com/s6Dy2_iNLEg/ 复制此链接，打开Dou音搜索，直接观看视频！',
    'https://v.douyin.com/s6Dy2_iNLEg/',
  ],
  [
    '抖音文字紧跟链接',
    '疾风劲草杀青特辑 https://v.douyin.com/iC1BBxX8HVA/复制此链接打开抖音',
    'https://v.douyin.com/iC1BBxX8HVA/',
  ],
  ['纯链接', 'https://v.douyin.com/iJVzpNHj1_I/', 'https://v.douyin.com/iJVzpNHj1_I/'],
  ['带尾随句号', '看这个 https://www.bilibili.com/video/BV1GJ411x7h7。', 'https://www.bilibili.com/video/BV1GJ411x7h7'],
  ['括号包裹', '（https://youtu.be/dQw4w9WgXcQ）', 'https://youtu.be/dQw4w9WgXcQ'],
  ['没有链接', '这段文字里没有网址', ''],
  ['空值', undefined, ''],
]

let failed = 0
for (const [name, input, expected] of cases) {
  const actual = extractLink(input)
  const ok = actual === expected
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}`)
}
if (failed > 0) {
  console.error(`${failed} case(s) failed`)
  process.exit(1)
}
console.log('all link-extraction cases pass')
