// 发布前快速体检（2026-12-25）：定版时几秒出结论，不跑全量断言。
//
//   node scripts/release-check.mjs              快速体检
//   node scripts/release-check.mjs --with=verify-faction.mjs,verify-items.mjs
//   node scripts/release-check.mjs --all        追加跑全部 verify 脚本
//
// 判定三件事：
//   1. 版本 / 更新日志一致性 —— verify-changelog.mjs（package ↔ lock ↔ README ↔ CHANGELOG ↔ 游戏内玩家版）
//   2. 设计文档门禁 —— check-docs.mjs（旧口径 + 坏链接）
//   3. 受影响 verify 脚本 —— 「上次本地发布 tag 以来 + 工作区未提交」改到的 src 文件，
//      与每个 verify 脚本直接 import 的 src 模块取交集反查（不做传递依赖，宁多跑不漏跑）
//
// 只读判定，不写盘。退出码：0 全过 / 1 有失败。
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const argv = process.argv.slice(2)
const withArg = argv.find(a => a.startsWith('--with='))
const extra = withArg ? withArg.slice('--with='.length).split(',').map(s => s.trim()).filter(Boolean) : []
const runAll = argv.includes('--all')

const git = args => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  return r.status === 0 ? `${r.stdout || ''}`.trim() : ''
}

const parseVer = tag => {
  const m = /^duoziduofu-v(\d+)\.(\d+)\.(\d+)$/.exec(tag)
  return m ? m.slice(1).map(Number) : null
}
const cmpVer = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

// ---------- 本次发布范围：上次发布 tag 之后 + 工作区未提交 ----------
const head = git(['rev-parse', 'HEAD'])
const headShort = head.slice(0, 7)
const versionTag = `duoziduofu-v${pkg.version}`
const tagsAtHead = git(['tag', '--points-at', 'HEAD']).split(/\s+/).filter(Boolean)
const mergedTags = git(['tag', '--merged', 'HEAD', '--list', 'duoziduofu-v*']).split(/\s+/).filter(Boolean)

let baseTag = ''
let baseVer = null
for (const tag of mergedTags) {
  if (!head || git(['rev-list', '-n', '1', tag]) === head) continue // 就在 HEAD 上的当前版本 tag 不作基准
  const v = parseVer(tag)
  if (!v) continue
  if (!baseVer || cmpVer(v, baseVer) > 0) {
    baseTag = tag
    baseVer = v
  }
}

const committed = baseTag ? git(['diff', '--name-only', `${baseTag}..HEAD`]).split(/\r?\n/).filter(Boolean) : []
const dirty = git(['status', '--porcelain'])
  .split(/\r?\n/)
  .filter(Boolean)
  .map(line => {
    let p = line.slice(3).trim()
    if (p.includes(' -> ')) p = p.split(' -> ').pop()
    return p.replace(/^"|"$/g, '')
  })
const changed = [...new Set([...committed, ...dirty])]
const srcChanged = changed.filter(f => f.startsWith('src/') && !f.endsWith('/'))

// ---------- 受影响 verify 脚本（直接 import 反查） ----------
const SKIP = new Set(['verify-all.mjs', 'verify-hooks.mjs', 'verify-changelog.mjs'])
const allVerify = readdirSync(join(root, 'scripts'))
  .filter(f => /^verify-[\w.-]+\.mjs$/.test(f) && !SKIP.has(f))
  .sort()
const importsOf = name => {
  const text = readFileSync(join(root, 'scripts', name), 'utf8')
  const out = new Set()
  for (const m of text.matchAll(/from\s+['"]\.\.\/src\/([^'"]+)['"]/g)) out.add(`src/${m[1]}`)
  return out
}
const importMap = new Map(allVerify.map(name => [name, importsOf(name)]))
const unknownExtra = extra.filter(name => !allVerify.includes(name))
const affected = runAll
  ? allVerify
  : [...new Set([...allVerify.filter(name => [...importMap.get(name)].some(f => srcChanged.includes(f))), ...extra.filter(name => allVerify.includes(name))])].sort()
const covered = new Set([...importMap.values()].flatMap(set => [...set]))
const uncovered = srcChanged.filter(f => !covered.has(f) && /\.(js|mjs|ts|vue)$/.test(f))

// ---------- 跑 ----------
const t0 = Date.now()
const rows = []
let failed = []

const runScript = (name, label) => {
  const r = spawnSync(process.execPath, [join('scripts', name)], { cwd: root, encoding: 'utf8' })
  const out = `${r.stdout || ''}${r.stderr || ''}`
  const ok = r.status === 0
  let detail = ''
  const verifyMatch = out.match(/^(\d+)\/(\d+) 通过$/m)
  if (verifyMatch) detail = `${verifyMatch[1]}/${verifyMatch[2]}`
  else if (/文档检查通过：(\d+) 份/.test(out)) detail = `${out.match(/文档检查通过：(\d+) 份/)[1]} 份`
  rows.push({ label, name, ok, detail })
  if (!ok) {
    failed.push({ name, out })
    if (r.error) failed[failed.length - 1].out = `启动失败: ${r.error.message}`
    return
  }
  if (!detail) rows[rows.length - 1].detail = 'ok'
}

runScript('verify-changelog.mjs', '版本一致性')
runScript('check-docs.mjs', '文档门禁')
for (const name of affected) runScript(name, '受影响断言')

// ---------- 汇总 ----------
console.log(`release:check · v${pkg.version} · HEAD ${headShort || '(无 git)'}${tagsAtHead.length ? `（${tagsAtHead.join(' ')}）` : '（未打 tag）'}`)
if (baseTag) {
  console.log(`范围：${baseTag}..HEAD ${committed.length} 个文件 + 工作区 ${dirty.length} 个未提交 → src 改动 ${srcChanged.length} 个`)
} else {
  console.log(`范围：工作区 ${dirty.length} 个未提交（没有更早的发布 tag 可作基准）→ src 改动 ${srcChanged.length} 个`)
}
if (!tagsAtHead.includes(versionTag)) console.log(`提示：HEAD 上没有 ${versionTag}（定版提交后再打本地 tag）`)
if (unknownExtra.length) console.log(`提示：--with 里的 ${unknownExtra.join(', ')} 不是 scripts/verify-*.mjs，已忽略`)

const width = Math.max(...rows.map(r => r.name.length), 20)
for (const r of rows) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  console.log(`[${mark}] ${r.label}  ${r.name.padEnd(width)}  ${r.detail}`)
}
if (uncovered.length) {
  const shown = uncovered.slice(0, 6).join(', ')
  console.log(`未覆盖：${uncovered.length} 个 src 代码改动没被任何 verify 脚本直接 import（${shown}${uncovered.length > 6 ? ' …' : ''}）`)
}
for (const f of failed) {
  const lines = f.out.trim().split(/\r?\n/)
  console.error(`\n--- ${f.name} 失败输出${lines.length > 40 ? '（前 40 行）' : ''} ---`)
  console.error(lines.slice(0, 40).join('\n'))
}

const secs = ((Date.now() - t0) / 1000).toFixed(1)
if (failed.length) {
  console.error(`\nrelease:check 未通过：${failed.length} 个失败（${failed.map(f => f.name).join(', ')}） · ${secs}s`)
  process.exit(1)
}
console.log(`\nrelease:check 通过 · ${rows.length} 项 · ${secs}s`)
