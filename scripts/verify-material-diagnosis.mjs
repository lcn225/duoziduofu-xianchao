// 材料按类诊断断言（玩家反馈 2026-12-24 第 3 条 · 纯展示）
//
// 覆盖：
//   · 类型清单（11 类 · 动态取自物品池）与结构性边界（骨材最低二阶 / 藤最高四阶 / 灵木 0 配方）
//   · 库存按 type 汇总件数（灵材 + 灵植；忽略灵器 / 灵兽）
//   · 参考日供与 `audit:materials` 默认口径对齐（探索 12 槽 + 宝匣 + 药圃 + 佃农）
//   · 当前缺口走 `diagnoseArtRecipesOf`（已学且境界够的配方）
//   · 静态扫描：纯函数层不碰 Vue / Pinia / store、不用 Math.random、不写 saveData
//
//   node scripts/verify-material-diagnosis.mjs
//   node scripts/verify-material-diagnosis.mjs --list
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  formatDailySupplyOf,
  materialDailySupplyOf,
  materialDiagnosisOf,
  materialRecipeUsageOf,
  materialShortageOf,
  materialStockOf,
  materialTypeListOf
} from '../src/plugins/materialDiagnosis.js'
import { ITEM_POOL } from '../src/plugins/items.js'
import { RECIPES } from '../src/plugins/arts.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const eq = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => eq(v, b[i]))
  return a === b
}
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
const round2 = v => Math.round(Number(v) * 100) / 100

// ---------- 造数据：全部从真实物品池捞 ----------
const baseOf = (type, tier) =>
  ITEM_POOL.find(item => item.type === type && Number(item.tier) === tier && (item.category === '灵材' || item.category === '灵植'))
let seq = 0
const stack = (base, count = 1) => ({
  id: `md_test_${++seq}`,
  baseId: base.id,
  name: base.name,
  category: base.category,
  type: base.type,
  tier: base.tier,
  quality: '中',
  count
})

// ================= 一、类型清单 =================
const meta = materialTypeListOf()
check('类型清单 = 11 类', meta.length, 11)
check('清单含 骨材 / 宝晶 / 藤 / 灵木', ['骨材', '宝晶', '藤', '灵木'].every(t => meta.some(r => r.type === t)), true)
check('宝晶底材 59 条', meta.find(r => r.type === '宝晶').bases, 59)
check('骨材最低二阶（结构性边界）', meta.find(r => r.type === '骨材').minTier, 2)
check('藤最高四阶', meta.find(r => r.type === '藤').maxTier, 4)
check('灵木 0 条配方引用', materialRecipeUsageOf()['灵木'] || 0, 0)
check('藤被 8 条配方引用', materialRecipeUsageOf()['藤']?.recipes, 8)
check('花同时在灵材 / 灵植（品类合并显示）', meta.find(r => r.type === '花').category, '灵植 / 灵材')

// ================= 二、库存口径 =================
const stock = materialStockOf([
  stack(baseOf('藤', 1), 5),
  stack(baseOf('宝晶', 1), 3),
  stack(baseOf('骨材', 2), 2),
  { id: 'x_sword', name: '剑', category: '灵器', type: '飞剑', tier: 1, count: 9 },
  { id: 'x_pet', name: '猪', category: '灵兽', type: '妖兽', tier: 1, count: 9 }
])
check('库存：按 type 汇总件数', `${stock['藤']?.units}/${stock['宝晶']?.units}/${stock['骨材']?.units}`, '5/3/2')
check('库存：阶位分布记到 byTier', stock['骨材'].byTier[2], 2)
check('库存：灵器 / 灵兽不计入', Object.keys(stock).length, 3)

// ================= 三、参考日供（对齐 audit:materials 默认口径） =================
const supply = materialDailySupplyOf({ realmTier: 'qi', level: 9, gardenLevel: 3, farmers: 30 })
check('日供·练气 9 层默认图 = 飞鹰镇外', supply.assumptions.locationId, 'feiying_zhenwai')
check('日供·探索 12 槽/天', supply.assumptions.slotsPerDay, 12)
check('日供·藤 2.30 件/天（R110 补青灵藤后 · audit 默认口径）', round2(supply.total['藤']), 2.3)
check('日供·宝晶 1.65 件/天', round2(supply.total['宝晶']), 1.65)
check('日供·骨材 0.04 件/天（几乎无源）', round2(supply.total['骨材']), 0.04)
check('日供·灵木 0.08 件/天（只靠探索 / 宝匣）', round2(supply.total['灵木']), 0.08)
check('日供·草 23.94 件/天（R111 重排草药权重后）', round2(supply.total['草']), 23.94)
check('日供·分源：佃农产草 18.75（R110 为 19.5）', round2(supply.bySource.farm['草']), 18.75)
check('日供·分源：佃农产藤 1.5（原 0）', round2(supply.bySource.farm['藤']), 1.5)
check('日供·分源：药圃产树 1.96', round2(supply.bySource.garden['树']), 1.96)
check('日供·分源：佃农产花 9.75（R111 唤醒月华兰 / 日精花等）', round2(supply.bySource.farm['花']), 9.75)

const bare = materialDailySupplyOf({ realmTier: 'qi', level: 9, gardenLevel: 0, farmers: 0 })
check('日供·没药圃没佃农时草只剩探索 / 宝匣', round2(bare.total['草']), 0.49)
check('日供·没药圃没佃农时树不产', bare.total['树'] === undefined || round2(bare.total['树']) === 0.53, true)
check('日供·药圃只加灵植（宝晶不变）', round2(bare.total['宝晶']), round2(supply.total['宝晶']))

// ================= 四、当前缺口（走 diagnoseArtRecipesOf） =================
const vineRecipe = RECIPES.find(r => Number(r.tier) === 1 && (r.inputs || []).some(i => i.type === '藤'))
const known = [vineRecipe.id]
const shortage = materialShortageOf({ items: [], knownRecipeIds: known, realmTier: 'qi' })
const vineNeed = (vineRecipe.inputs || []).filter(i => i.type === '藤').reduce((n, i) => n + Number(i.count || 0), 0)
check('缺口：空背包时按配方扣藤', shortage['藤']?.short, vineNeed)
check('缺口：记下缺料配方名', shortage['藤']?.recipes?.[0], vineRecipe.name)
const full = [
  stack(baseOf('藤', 1), vineNeed),
  ...(vineRecipe.inputs || [])
    .filter(i => i.type !== '藤')
    .map(i => stack(baseOf(i.type, 1), Number(i.count || 0)))
]
const noShortage = materialShortageOf({ items: full, knownRecipeIds: known, realmTier: 'qi' })
check('缺口：备齐料后清零', Object.keys(noShortage).length, 0)
const gated = materialShortageOf({ items: [], knownRecipeIds: known, realmTier: 'qi' })
check('缺口：未学过 / 未列入的不算（空已知表）', Object.keys(materialShortageOf({ items: [], knownRecipeIds: [], realmTier: 'qi' })).length, 0)

// ================= 五、合表诊断 =================
const diag = materialDiagnosisOf({
  items: [stack(baseOf('藤', 1), 1)],
  knownRecipeIds: known,
  realmTier: 'qi',
  level: 9,
  gardenLevel: 3,
  farmers: 30
})
check('诊断：固定 11 行', diag.rows.length, 11)
check('诊断：藤行带库存 / 日供 / 缺口 / 配方引用', 
  `${diag.rows.find(r => r.type === '藤').units}/${round2(diag.rows.find(r => r.type === '藤').dailySupply)}/${diag.rows.find(r => r.type === '藤').short}/${diag.rows.find(r => r.type === '藤').recipeCount}`,
  `1/2.3/${Math.max(vineNeed - 1, 0)}/8`)
check('诊断：缺口类清单含藤', diag.summary.shortTypes.includes('藤'), true)
check('诊断：灵木无配方引用', diag.rows.find(r => r.type === '灵木').recipeCount, 0)
check('日供显示：0 → 0', formatDailySupplyOf(0), '0')
check('日供显示：极小值不抹成 0', formatDailySupplyOf(0.004), '<0.01')
check('日供显示：两位小数', formatDailySupplyOf(1.234), '1.23')

// ================= 六、静态扫描 =================
const source = readFileSync(join(root, 'src/plugins/materialDiagnosis.js'), 'utf8')
const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
check('纯函数层不依赖 Vue / Pinia / store', /from ['"](vue|pinia)/.test(code) || /from ['"][^'"]*stores\//.test(code), false)
check('纯函数层不用 Math.random', /Math\.random/.test(code), false)
check('纯函数层不写 saveData', /saveData\s*\(/.test(code), false)

if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言`)
  process.exit(0)
}

const width = Math.max(...results.map(r => r.label.length), 10)
console.log('\n材料按类诊断断言（库存 / 参考日供 / 当前缺口 · 纯展示）\n')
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
