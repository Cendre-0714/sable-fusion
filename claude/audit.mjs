#!/usr/bin/env node
// 玄曜 手机界面审计：零依赖。检查源码关键元素 + 截图 PNG 尺寸。
// 用法: node claude/audit.mjs [截图目录，默认 shots]
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const shotsDir = join(root, process.argv[2] ?? 'shots')
let pass = 0, fail = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`)
  ok ? pass++ : fail++
}
const read = (p) => existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : ''

const xuanyaoCss = read('src/app/xuanyao.css')
check('手机融合层存在 (<768px)', xuanyaoCss.includes('DeepSeek 手机界面融合层'))
check('浅蓝灰气泡令牌', xuanyaoCss.includes('--dsw-specific-bubble: #eef2fe'))
check('液态玻璃按压 0.935', xuanyaoCss.includes('scale(0.935)'))
check('玻璃 blur/saturate', /blur\(16px\) saturate\(160%\)/.test(xuanyaoCss))
check('减弱动态效果关闭按压', xuanyaoCss.includes('prefers-reduced-motion'))
check('龙图标已内嵌', read('src/assets/xuanyao-icon.ts').includes('玄曜龙图'))
check('主页 logo+问候', read('src/components/session/Welcome.tsx').includes('xuanyaoIcon'))
check('顶栏新对话常显', !read('src/components/session/MobileHeader.tsx').includes('title === undefined ? null'))
check('占位「发消息或按住说话」', read('src/i18n/zh.ts').includes('发消息或按住说话'))
check('深度思考/智能搜索文案', read('src/i18n/zh.ts').includes('深度思考') && read('src/i18n/zh.ts').includes('智能搜索'))
check('输入卡片手机圆角', read('src/components/chatInput/ChatInput.module.css').includes('border-radius: 26px'))

// PNG 尺寸：读 IHDR（宽高在字节 16-24，大端）
const pngSize = (buf) => buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG'
  ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null
if (existsSync(shotsDir)) {
  for (const f of readdirSync(shotsDir).filter((f) => f.endsWith('.png')).sort()) {
    const size = pngSize(readFileSync(join(shotsDir, f)))
    check(`截图 ${f}`, !!size && size[0] === 390, size ? `${size[0]}x${size[1]}` : '非 PNG')
  }
} else check('截图目录存在', false, shotsDir)

console.log(`\n${pass} 通过, ${fail} 失败`)
process.exit(fail ? 1 : 0)
