// L05 离线时长再检讨：同一份真档，跑 4.8 / 8 / 12 / 24 现实小时的离线结算，
// 出「产出 / 耗时 / 存档体量」三列。**只读**：不写 IndexedDB、不改存档文件。
//
//   node scripts/sim-offline-cap.mjs --save=save/xxx.json
//   node scripts/sim-offline-cap.mjs --save=save/xxx.json --caps=4.8,8,12,24
//   node scripts/sim-offline-cap.mjs --save=save/xxx.json --caps=4.8 --out=.tmp/cap.json
//
// 为什么要用 esbuild 打包：`src/stores/modules/` 里有省略扩展名的 import，
// Node ESM 解析不了；打包后能跑**与 App 同一套 action/getter** 的真实离线重放。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { decryptData } from '../src/plugins/crypto.js'
import {
  isAliveWife,
  isAliveOffspringOf,
  populationCapOf,
  wifeAgeYearsOf,
  wifeHasRoomOf
} from '../src/plugins/innerCourt.js'
import { realmTierOf } from '../src/plugins/realm.js'

const args = process.argv.slice(2)
const get = (k, d) => {
  const hit = args.find(a => a.startsWith(`--${k}=`))
  return hit ? hit.slice(k.length + 3) : d
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const savePath = get('save', '')
if (!savePath) {
  console.error('用法：node scripts/sim-offline-cap.mjs --save=save/xxx.json [--caps=4.8,8,12,24]')
  process.exit(1)
}
const hoursList = get('caps', '4.8,8,12,24')
  .split(',')
  .map(Number)
  .filter(n => Number.isFinite(n) && n > 0)
const outPath = path.resolve(get('out', '.tmp/offline-cap.json'))

const raw = fs.readFileSync(path.resolve(savePath), 'utf8').trim()
const decoded = await decryptData(raw)
if (!decoded) {
  console.error('解密失败：口令或格式变了？')
  process.exit(1)
}
// 与 persistence.initializePlayer 同口径：这两个键不进 state
const { saveVersion, lastOnlineRealMs, ...playerData } = decoded
const level = Number(playerData.level) || 1
console.log(`存档 ${path.basename(savePath)}`)
console.log(
  `存档等级 ${level} · 明文 ${(JSON.stringify(playerData).length / 1048576).toFixed(2)} MB` +
    ` · 物品 ${playerData.items?.length ?? 0} 条 · 子嗣 ${playerData.offspring?.list?.length ?? 0} 条` +
    ` · 挂机模式 ${playerData.idleMode || 'garrison'}`
)

if (args.includes('--stats')) {
  const now = Number(playerData.clockGameTime) || 0
  const tier = realmTierOf(level)
  const list = playerData.offspring?.list || []
  const wives = playerData.innerCourt?.wives || []
  const aliveWives = wives.filter(isAliveWife)
  const ages = aliveWives.map(w => wifeAgeYearsOf(w, now)).filter(a => a != null)
  console.log(`大境界 ${tier} · 子嗣上限 ${populationCapOf(tier)}`)
  console.log(
    `子嗣条目 ${list.length} · 活着 ${list.filter(isAliveOffspringOf).length}` +
      ` · 陨落/寿终 ${list.length - list.filter(isAliveOffspringOf).length}`
  )
  console.log(
    `侍妾 ${wives.length} · 在世 ${aliveWives.length}` +
      ` · 可育龄 ${aliveWives.filter(w => wifeHasRoomOf(w, now)).length}` +
      ` · 状态 ${['idle', 'pregnant', 'recovering', 'period', 'passed_away']
        .map(s => `${s}:${wives.filter(w => w.status === s).length}`)
        .join(' ')}`
  )
  if (ages.length) {
    console.log(
      `在世侍妾年龄 ${Math.min(...ages).toFixed(1)} ~ ${Math.max(...ages).toFixed(1)} 岁` +
        ` · 均值 ${(ages.reduce((s, a) => s + a, 0) / ages.length).toFixed(1)}`
    )
  }
  console.log(
    `游戏时间 ${(now / 86400).toFixed(0)} 天 · 挂机 ${playerData.idleMode || 'garrison'}` +
      ` · 探索地点 ${playerData.exploration?.locationId || '无'}`
  )
  const buildings = playerData.estate?.buildings || {}
  console.log(
    `封地建筑 ${Object.keys(buildings).length} 栋 · ` +
      Object.entries(buildings)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 10)
        .map(([k, v]) => `${k}:Lv${v}`)
        .join(' ')
  )
  const jobs = {}
  for (const child of list) {
    if (!isAliveOffspringOf(child)) continue
    const key = child.job?.kind || child.job?.type || child.job || '无'
    jobs[key] = (jobs[key] || 0) + 1
  }
  console.log(`在岗 ${JSON.stringify(jobs)}`)
  process.exit(0)
}

const production = args.includes('--production')
const bundlePath = path.join(root, '.tmp/offline-cap.bundle.mjs')
fs.mkdirSync(path.dirname(bundlePath), { recursive: true })
await build({
  entryPoints: [path.join(root, 'scripts/lib/offline-cap-entry.mjs')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  outfile: bundlePath,
  logLevel: 'silent'
})
const mod = await import(`${pathToFileURL(bundlePath).href}?t=${Date.now()}`)

const mb = n => (n / 1048576).toFixed(2)
const rows = []
for (const hours of hoursList) {
  process.stdout.write(`跑 ${hours}h … `)
  const row = mod.runCase(playerData, hours, { production })
  rows.push(row)
  if (row.error) {
    console.log(`失败：${row.error.split('\n')[0]}`)
  } else {
    console.log(
      `${row.daysSettled?.toFixed?.(0)} 游戏天 · ${(row.ms / 1000).toFixed(1)}s` +
        ` · 子嗣 +${row.births?.count ?? 0}`
    )
  }
}

const HEAD = [
  '上限', '游戏天', '结算天', '触顶', '耗时', '灵石', '大子', '物品', '宝匣', '灵植',
  '出生(灵根)', '寿终(妻/子)', '修为', '突破', '明文 MB', '物品条'
]
const table = rows.map(row => [
  `${row.hours}h`,
  String(row.gameDays),
  row.daysSettled?.toFixed?.(0) ?? '-',
  row.capped ? '是' : '否',
  `${(row.ms / 1000).toFixed(1)}s`,
  row.gains?.stones ? Math.round(row.gains.stones).toLocaleString('en-US') : '0',
  row.gains?.secular ? Math.round(row.gains.secular).toLocaleString('en-US') : '0',
  row.gains?.items ?? 0,
  row.gains?.chests ?? 0,
  row.gains?.plants ?? 0,
  `${row.births?.count ?? 0}(${row.births?.withSpiritRoot ?? 0})`,
  `${row.obituary?.wives ?? 0}/${row.obituary?.offspring ?? 0}`,
  Math.round(row.cultivation?.gained ?? 0).toLocaleString('en-US'),
  row.cultivation?.breakthroughCount ?? 0,
  `${mb(row.before.bytes)} → ${mb(row.after.bytes)}`,
  `${row.before.items} → ${row.after.items}`
])

const widths = HEAD.map((h, i) => Math.max(h.length * 2, ...table.map(r => String(r[i]).length)))
const line = r => r.map((c, i) => String(c).padEnd(widths[i])).join('  ')
console.log(`\n${line(HEAD)}`)
for (const r of table) console.log(line(r))

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, JSON.stringify({ save: path.basename(savePath), level, rows }, null, 2))
console.log(`\n明细：${outPath}`)
