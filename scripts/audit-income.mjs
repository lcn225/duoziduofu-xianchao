// 同段日收入审计（《百艺配方设计方针》§8.3 · G9）
//
// 用法：
//   npm run audit:income                      # 三段全查（参考配置：乡侯府 Lv2 / 5600 村民 / 乡间 Lv2）
//   npm run audit:income -- --segment=foundation
//   npm run audit:income -- --manor=3 --villagers=10000 --offspring=80 --autoLevel=3
//   npm run audit:income -- --runsPerDay=0.2 --market=2 --winery=2
//
// 口径（全部读生产常量 / 纯函数，不掷骰）：
//   · **同段日收入** = 俸禄可提现（10%）+ 税收 + 探索灵石 + 秘境扫荡（可选，默认 0），
//     单位统一折成**一阶灵石/游戏天**；与《模块六》「俸禄现银 + 税收 + 探索/秘境，不含挂账」一致。
//   · **百艺卖店线** = 桂冈亲手回收（`sellPriceOf` = 基础价 × 30%）+ 乡间自动回收 +
//     市集经营链成品（酒）。三块分开列，别混成一个数。
//   · G9 双指标（2026-12-01 A2 定稿）：**毛口径 = 上界 10~20%**（>20% 触发审计复核）；
//     **净口径 = 观察列，不设硬目标** —— 高阶产品是门票，不是商品。
//
// 参考配置（不是存档真值）：
//   下柱俸禄 · 乡侯府 Lv2 · 村民 5600 · 子嗣 0 · 乡间建筑 Lv2 · 市集 Lv0 · 酒坊 Lv0。
//   百艺轮数默认 4 轮/游戏天（G6 基准），`--roundsPerDay=` 可改。

import {
  PRODUCTS,
  ESTATE_TUNING,
  taxMonthlyStone1Of
} from '../src/plugins/estate.js'
import { ITEM_BASE_PRICE, sellPriceOf } from '../src/plugins/shop.js'
import { SALARY_RANKS, SALARY_WITHDRAW_RATIO } from '../src/plugins/salary.js'
import {
  SEGMENTS,
  defaultLocationOf,
  explorationAccOfDay,
  stonesOfAcc,
  sweepExpectationOf
} from './lib/audit-sources.mjs'
import { recipeById, outputCountOf, recipesOfTier } from '../src/plugins/arts.js'
import { DEFAULT_LOADOUT } from './lib/buff-loadout.mjs'

const arg = (name, fallback) => {
  const hit = process.argv.slice(2).find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const numArg = (name, fallback) => {
  const raw = arg(name, null)
  if (raw == null || raw === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) ? n : fallback
}

const SEGMENT_ARG = arg('segment', 'all')
const MANOR = numArg('manor', 2)
const VILLAGERS = numArg('villagers', 5600)
const OFFSPRING = numArg('offspring', 0)
const PROSPERITY = numArg('prosperity', ESTATE_TUNING.prosperity)
const AUTO_LEVEL = numArg('autoLevel', 2)
const MARKET_LEVEL = numArg('market', 0)
const WINERY_LEVEL = numArg('winery', 0)
const RUNS_PER_DAY = numArg('runsPerDay', 0)
const ROUNDS_PER_DAY = numArg('roundsPerDay', 4)
/**
 * 「余量卖店」口径（#4 批次 2，2026-11-30 B1）：
 * 高阶消耗品是**门票**（支撑更高难度秘境），不是商品 —— 先扣秘境三槽消耗，剩余才卖。
 * 默认 **1 趟/周**（2026-11-30 拍板）；`--runsPerWeek=0` 可关掉这一列。
 */
const RUNS_PER_WEEK = numArg('runsPerWeek', 1)
const SECRET_FLOORS_PER_RUN = 50

const DAYS_PER_MONTH = ESTATE_TUNING.daysPerMonth
const segments = Object.values(SEGMENTS).filter(
  segment => SEGMENT_ARG === 'all' || segment.key === SEGMENT_ARG
)

/** 一阶灵石/游戏天 */
const stone1PerDayOfSalary = () => {
  const rank = SALARY_RANKS[0]
  const withdrawStone2 = Math.round(rank.stone2PerMonth * SALARY_WITHDRAW_RATIO)
  return (withdrawStone2 * ESTATE_TUNING.stone1PerStone2) / DAYS_PER_MONTH
}
const stone1PerDayOfTax = () => {
  const state = { buildings: { manor: MANOR }, villagers: VILLAGERS, prosperity: PROSPERITY }
  return taxMonthlyStone1Of(state, OFFSPRING) / DAYS_PER_MONTH
}

/** 可回收成品的单件价（`sellPriceOf` 只要 tier，不看成色/词条） */
const recyclePriceOfTier = tier => sellPriceOf({ tier }) || 0

const fmt = v => (v >= 100 ? v.toFixed(0) : v.toFixed(1))
/** 终端列宽：中日韩字符按 2 格算 */
const widthOf = text => [...String(text)].reduce((n, ch) => n + (/[⺀-￯]/.test(ch) ? 2 : 1), 0)
const pad = (text, width) => String(text) + ' '.repeat(Math.max(width - widthOf(text), 0))

/** 桂冈亲手回收：4 轮/天全部做同一条配方时的日产 */
const manualRecycleOf = (recipe, roundsPerDay = ROUNDS_PER_DAY) => {
  const batches = roundsPerDay / Math.max(recipe.rounds, 1)
  // 产出阶 = 配方阶 + 1（桂冈亲手高一阶；凡俗杂物仍按配方阶 1 算）
  const outputTier = recipe.output?.kind === 'crafted' ? recipe.tier : Math.min(recipe.tier + 1, 5)
  // 一批出 `outputCount` 件（2026-11-28 方向：丹药 / 符箓加产量）
  return batches * outputCountOf(recipe) * recyclePriceOfTier(outputTier)
}

/** 乡间自动回收：每栋每级 1 件/天，产**本段阶** */
const autoRecycleOf = segment => {
  if (AUTO_LEVEL <= 0) return 0
  const perBuilding = AUTO_LEVEL * 1 * recyclePriceOfTier(segment.productTier)
  const lines = 4 // 丹炉 / 工坊 / 符坊 / 阵堂
  return perBuilding * lines
}

/** 市集成品（酒）：酒坊等级 × 2 件/天 × 基础价 × 2.0 × 市集系数 */
const marketRecycleOf = segment => {
  if (WINERY_LEVEL <= 0 || MARKET_LEVEL < ESTATE_TUNING.market.minLevel) return 0
  const product = PRODUCTS.wine
  const base = ITEM_BASE_PRICE[segment.productTier] || 0
  const coef = ESTATE_TUNING.market.levelCoef[MARKET_LEVEL] || ESTATE_TUNING.market.levelCoef[1]
  return WINERY_LEVEL * product.outputPerLevel * base * ESTATE_TUNING.market.priceCoef * coef
}

/**
 * **秘境三槽消耗**折算的回收价（一阶灵石/游戏天）。
 *
 * 口径（#4 批次 2 B1）：高阶产品是门票、不是商品 ⇒ 卖店线要扣掉秘境吃掉的量。
 *   · 丹药：每 5 层 1 粒 → 50 层 10 粒/趟
 *   · 符箓：每层 1 张 → 50 张/趟
 *   · 阵法：整趟 1 份
 * 单价取**本段配方阶**（`segment.productTier`）的消耗品，回收价不看成色。
 */
const secretSlotCostOf = segment => {
  // 装载口径与 G8 同一个真源（`DEFAULT_LOADOUT`），别另挑一套配方
  const loadout = DEFAULT_LOADOUT[segment.productTier]
  const slots = [
    { recipeId: loadout.potion.recipeId, count: Math.ceil(SECRET_FLOORS_PER_RUN / 5) },
    { recipeId: loadout.talisman.recipeId, count: SECRET_FLOORS_PER_RUN },
    { recipeId: loadout.array.recipeId, count: 1 }
  ]
  let perRun = 0
  for (const slot of slots) {
    const recipe = recipeById(slot.recipeId)
    if (!recipe) continue
    const outputTier =
      recipe.output?.kind === 'crafted' ? Number(recipe.tier) : Math.min(Number(recipe.tier) + 1, 5)
    perRun += slot.count * recyclePriceOfTier(outputTier)
  }
  return (perRun * RUNS_PER_WEEK) / 7
}

console.log(`\n同段日收入审计（单位：一阶灵石 / 游戏天 · 期望值，不掷骰）`)
console.log(
  `参考配置：下柱俸禄 · 乡侯府 Lv${MANOR} · 村民 ${VILLAGERS} + 子嗣 ${OFFSPRING} · 繁荣 ${PROSPERITY} · 乡间 Lv${AUTO_LEVEL} · 市集 Lv${MARKET_LEVEL} · 酒坊 Lv${WINERY_LEVEL}`
)
console.log(
  `百艺 ${ROUNDS_PER_DAY} 轮/天；秘境 ${RUNS_PER_DAY} 趟/天；秘境消耗按 ${RUNS_PER_WEEK} 趟/周折算`
)
console.log(
  `双口径（2026-12-01 A2 定稿）：毛卖店线 = 上界 10~20%（>20% 复核）· 净余量卖店（毛产出 − 秘境三槽）= 观察列，不设硬目标`
)

const salaryDay = stone1PerDayOfSalary()
const taxDay = stone1PerDayOfTax()
console.log(`\n固定项：俸禄可提现 ${salaryDay.toFixed(1)} 一阶/天 · 税收 ${taxDay.toFixed(1)} 一阶/天`)

const rows = []
for (const segment of segments) {
  const location = defaultLocationOf(segment)
  const { acc } = explorationAccOfDay({ location, playerLevel: segment.topLevel })
  const exploreStones = stonesOfAcc(acc)

  let secretStones = 0
  if (RUNS_PER_DAY > 0) {
    secretStones = sweepExpectationOf(segment.difficulty).stones * RUNS_PER_DAY
  }

  const income = salaryDay + taxDay + exploreStones + secretStones
  const anchor = (ESTATE_TUNING.incomeStone2ByRealm[segment.key] * ESTATE_TUNING.stone1PerStone2) / DAYS_PER_MONTH

  // 桂冈亲手回收：同段内最快（1 轮）与最慢（4 轮）两条配方的区间
  const recipes = recipesOfTier(segment.productTier)
  const perBatch = recipes.map(recipe => ({ recipe, price: manualRecycleOf(recipe) }))
  const manualMin = Math.min(...perBatch.map(row => row.price))
  const manualMax = Math.max(...perBatch.map(row => row.price))
  const auto = autoRecycleOf(segment)
  const market = marketRecycleOf(segment)
  const artisanLine = manualMin + auto + market
  const artisanLineMax = manualMax + auto + market
  // 余量卖店（#4 批次 2）：毛产出先扣秘境三槽消耗，剩余才是真正能卖的
  const slotCost = secretSlotCostOf(segment)
  const netLine = Math.max(0, artisanLine - slotCost)
  const netLineMax = Math.max(0, artisanLineMax - slotCost)

  rows.push({
    segment,
    income,
    anchor,
    exploreStones,
    secretStones,
    manualMin,
    manualMax,
    auto,
    market,
    artisanLine,
    artisanLineMax,
    slotCost,
    netLine,
    netLineMax
  })
}

const HEAD1 = ['段', '俸禄', '税收', '探索', '秘境', '合计/天', '锚(二阶/月)', '锚折一阶/天']
const W1 = [6, 8, 8, 9, 8, 10, 12, 13]
console.log('\n' + HEAD1.map((h, i) => pad(h, W1[i])).join(''))
for (const row of rows) {
  console.log(
    [
      pad(row.segment.label, W1[0]),
      pad(salaryDay.toFixed(1), W1[1]),
      pad(taxDay.toFixed(1), W1[2]),
      pad(row.exploreStones.toFixed(1), W1[3]),
      pad(row.secretStones.toFixed(1), W1[4]),
      pad(row.income.toFixed(1), W1[5]),
      pad((row.anchor * DAYS_PER_MONTH / ESTATE_TUNING.stone1PerStone2).toFixed(0), W1[6]),
      pad(row.anchor.toFixed(1), W1[7])
    ].join('')
  )
}
const anchorGap = rows.find(row => row.segment.key === 'qi')
if (anchorGap) {
  console.log(
    `⚠ 锚 vs 代码：练气锚 ${anchorGap.anchor.toFixed(1)} 一阶/天，按代码重算 ${anchorGap.income.toFixed(1)} 一阶/天` +
      `（×${(anchorGap.income / Math.max(anchorGap.anchor, 0.001)).toFixed(1)}）。` +
      `\n  差在探索灵石（R10 仍是占位值）：88 二阶/月的口径写的是「83 现银 + 5~6 探索」，` +
      `\n  但飞鹰镇外 12 槽/天的期望 ≈ ${anchorGap.exploreStones.toFixed(0)} 一阶/天。` +
      `改锚要登 R 并重算封地定价轴，别只改文档。`
  )
}

console.log(`\n—— 百艺卖店线（回收 = 基础价 × 30%；市集链另计）——`)
const HEAD2 = [
  '段',
  '亲手(轮1~4)',
  '乡间自动',
  '市集成品',
  '毛合计',
  '毛占日收入(上界)',
  '毛占锚',
  '毛判读',
  '秘境三槽',
  '净可卖',
  '净占日收入(观察)'
]
const W2 = [6, 14, 10, 10, 14, 18, 9, 8, 10, 14, 18]
console.log(HEAD2.map((h, i) => pad(h, W2[i])).join(''))
for (const row of rows) {
  const share = row.income > 0 ? row.artisanLine / row.income : Infinity
  const shareMax = row.income > 0 ? row.artisanLineMax / row.income : Infinity
  const shareAnchor = row.anchor > 0 ? row.artisanLine / row.anchor : Infinity
  const shareAnchorMax = row.anchor > 0 ? row.artisanLineMax / row.anchor : Infinity
  const ok = share >= 0.1 && shareMax <= 0.2
  const note = ok ? '✓' : shareMax < 0.1 ? '偏低' : share > 0.2 ? '偏高' : '跨线'
  const netShare = row.income > 0 ? row.netLine / row.income : Infinity
  const netShareMax = row.income > 0 ? row.netLineMax / row.income : Infinity
  console.log(
    [
      pad(row.segment.label, W2[0]),
      pad(`${fmt(row.manualMin)}~${fmt(row.manualMax)}`, W2[1]),
      pad(fmt(row.auto), W2[2]),
      pad(fmt(row.market), W2[3]),
      pad(`${fmt(row.artisanLine)}~${fmt(row.artisanLineMax)}`, W2[4]),
      pad(`${(share * 100).toFixed(0)}~${(shareMax * 100).toFixed(0)}%`, W2[5]),
      pad(`${(shareAnchor * 100).toFixed(0)}~${(shareAnchorMax * 100).toFixed(0)}%`, W2[6]),
      pad(note, W2[7]),
      pad(fmt(row.slotCost), W2[8]),
      pad(`${fmt(row.netLine)}~${fmt(row.netLineMax)}`, W2[9]),
      pad(`${(netShare * 100).toFixed(0)}~${(netShareMax * 100).toFixed(0)}%`, W2[10])
    ].join('')
  )
}

console.log(`\nG9 判读（2026-12-01 A2 定稿 · 双指标）：`)
console.log(`  · 毛口径 = 上界：合计区间（轮 1 低 / 轮 4 高）落在 10~20%；>20% 触发审计复核；`)
console.log(`  · 净口径 = 观察列：只记录、不设硬目标 —— 高阶产品是门票，不是商品；`)
console.log(`  · --runsPerWeek= 可换档试算（默认 1 趟/周）；净口径不设硬目标。`)
console.log(`口径提醒：`)
console.log(`  · 俸禄只算**可提现 10%**（90% 是贡献点，只能在飞鹰阁花，不是现银）；`)
console.log(`  · 探索灵石按「段末等级 + 段内最后一张图 + 12 槽/天」的期望，不含宝匣/秘境灵石；`)
console.log(`  · 乡间自动 = 4 栋 × Lv × 1 件/天，产**本段阶**；`)
console.log(`  · 市集成品只有酒（R53 起经营链只剩酒坊一条），需要市集 Lv1；`)
console.log(`  · 秘境三槽 = 丹药 10 粒 + 符箓 50 张 + 阵法 1 份 / 趟 × ${RUNS_PER_WEEK} 趟/周；只扣这三槽，不扣药浴。\n`)
