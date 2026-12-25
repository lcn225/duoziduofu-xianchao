// 版本 / 更新日志一致性断言（2026-12-25 0.11.0 定版）
//
// 防漂移：package.json / package-lock.json / README / CHANGELOG.md / 游戏内玩家版 PLAYER_CHANGELOG
// 五处版本信息必须对齐，定版时漏改任何一处都会在这里被拦住。
//
// 覆盖：
//   · package.json ↔ package-lock.json（顶层 + packages[""]）版本一致
//   · 玩家版更新日志（src/plugins/changelog.js）最新一条 = package.json 当前版本，版本号严格递减
//   · 每条玩家版条目结构与字段（version / date / title / sections / items）、白名单小节、无内部口径泄漏
//   · CHANGELOG.md 每条玩家版版本都有 `## [x.y.z] - YYYY-MM-DD` 段落与 release tag 链接，首段 = 当前版本
//   · README「当前版本 vX.Y（YYYY-MM-DD）」与当前版本 / 日期一致
//
//   node scripts/verify-changelog.mjs
//   node scripts/verify-changelog.mjs --list
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLAYER_CHANGELOG } from '../src/plugins/changelog.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const eq = (a, b) => a === b
const check = (label, actual, expected) => {
  if (FILTER && !label.toLowerCase().includes(FILTER)) {
    skipped += 1
    return
  }
  labels.push(label)
  if (LIST) return
  const ok = eq(actual, expected)
  if (!ok) failures += 1
  results.push({ ok, label, actual, expected })
}

const read = file => readFileSync(join(root, file), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const changelogMd = read('CHANGELOG.md')
const readme = read('README.md')

const SECTIONS_WHITELIST = ['新增', '变更', '修复', '已知边界']
const cmpVer = (a, b) => {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}
const escapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const latest = PLAYER_CHANGELOG[0] || {}
const [major, minor] = String(pkg.version).split('.')

// ---------- 版本真源 ----------
check('package.json 与 package-lock.json 顶层版本一致', lock.version, pkg.version)
check('package-lock packages[""] 版本与 package.json 一致', lock.packages?.['']?.version, pkg.version)

// ---------- 玩家版更新日志 ----------
check('玩家版更新日志非空', Array.isArray(PLAYER_CHANGELOG) && PLAYER_CHANGELOG.length > 0, true)
check('玩家版最新一条版本 = package.json 当前版本', latest.version, pkg.version)
check(
  '玩家版版本号按新→旧严格递减',
  PLAYER_CHANGELOG.every((e, i) => i === 0 || cmpVer(PLAYER_CHANGELOG[i - 1].version, e.version) > 0),
  true
)

for (const entry of PLAYER_CHANGELOG) {
  const tag = `玩家版 ${entry.version}`
  check(`${tag} 日期格式 YYYY-MM-DD`, /^\d{4}-\d{2}-\d{2}$/.test(entry.date || ''), true)
  check(`${tag} 主题句非空`, typeof entry.title === 'string' && entry.title.trim().length > 0, true)
  check(
    `${tag} 小节结构合法（白名单 + 每条非空）`,
    Array.isArray(entry.sections) &&
      entry.sections.length > 0 &&
      entry.sections.every(
        s =>
          SECTIONS_WHITELIST.includes(s.name) &&
          Array.isArray(s.items) &&
          s.items.length > 0 &&
          s.items.every(item => typeof item === 'string' && item.trim().length > 0)
      ),
    true
  )
  check(
    `${tag} 不含内部口径泄漏（verify / check:docs / 文件路径）`,
    !/verify(?:\.js|:run|:quiet|-)|check:docs|src\/|\.vue|\.mjs|CHANGELOG\.md/.test(
      JSON.stringify(entry.sections)
    ),
    true
  )
  check(
    `${tag} 在 CHANGELOG.md 有定版段落「## [${entry.version}] - ${entry.date}」`,
    changelogMd.includes(`## [${entry.version}] - ${entry.date}`),
    true
  )
  check(
    `${tag} 在 CHANGELOG.md 有 release 链接定义`,
    new RegExp(`^\\[${escapeRe(entry.version)}\\]: .*releases/tag/duoziduofu-v${escapeRe(entry.version)}$`, 'm').test(changelogMd),
    true
  )
}

// ---------- CHANGELOG.md 首段 ----------
const firstHeading = changelogMd.match(/^## \[([^\]]+)\] - (\d{4}-\d{2}-\d{2})$/m)
check('CHANGELOG.md 首段版本 = package.json 当前版本', firstHeading?.[1], pkg.version)
check('CHANGELOG.md 首段日期 = 玩家版最新一条日期', firstHeading?.[2], latest.date)

// ---------- README ----------
check(
  `README 首屏「当前版本 v${major}.${minor}（${latest.date}）」与当前版本一致`,
  readme.includes(`当前版本 v${major}.${minor}（${latest.date}）`),
  true
)

if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言`)
  process.exit(0)
}

const width = Math.max(...results.map(r => r.label.length), 10)
console.log('\n版本 / 更新日志一致性断言（package ↔ README ↔ CHANGELOG ↔ 游戏内玩家版）\n')
for (const r of results) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  console.log(`[${mark}] ${r.label.padEnd(width)} ${r.actual}`)
}
const passed = results.length - failures
console.log(`\n${passed}/${results.length} 通过`)
if (failures > 0) {
  console.error(`\n${failures} 条断言失败\n`)
  process.exit(1)
}
console.log('全部通过 ✅\n')
if (skipped) console.log(`（${skipped} 条被 VERIFY_FILTER 跳过）`)
