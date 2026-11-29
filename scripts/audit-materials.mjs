// 百艺材料供给审计（《百艺配方设计方针》§8.2 · G8）
//
// 用法：
//   npm run audit:materials                  # 三段全查（默认参考配置：药圃 Lv3 / 30 名佃农）
//   npm run audit:materials -- --segment=qi
//   npm run audit:materials -- --herbGarden=5 --farmers=60 --runsPerDay=0.2
//   npm run audit:materials -- --roundsPerDay=4 --share=0.25 --bufferDays=7
//
// 口径（全部读生产常量 / 纯函数，不掷骰）：
//   · **日均供给** = 一天游戏日（12 个探索槽）的期望产出：
//     探索 / 探索掉的宝匣（开箱期望）/ 封地药圃取回 / 家族工作佃农 / 秘境扫荡（可选，默认 0）；
//   · **单配方日耗** = `roundsPerDay ÷ 配方轮数 × 单批料数`（默认 4 轮/游戏日，G6 基准）；
//   · **达标** = 日耗 ≤ 该类日供 × 25%，且 1 ÷ 占比 ≥ 7 天（库存缓冲线）。
//   · 「玩家水平」默认取段末（练气 9 / 筑基 20 / 金丹 30）、地图取段内最后一张；
//     换图 / 换等级用 `--location=` / `--level=`。
//
// 参考配置（不是存档真值，是「典型中期」）：
//   药圃 Lv3（9 灵植/天）、家族工作 30 名佃农（30 灵植/天）、秘境 0 趟/天。
//   你的实际档差得远就改参数 —— 结论按参数变，别把默认值当唯一答案。

import {
  ALL_ITEM_TYPES,
  SEGMENTS,
  addBaseDistribution,
  chestMaterialsOf,
  chestTotalsOfAcc,
  defaultLocationOf,
  estateHerbTypeShareOf,
  estateHerbUnitsOfDay,
  elementByTypeOfAcc,
  elementTotalsOfAcc,
  explorationAccOfDay,
  herbBaseDistributionOf,
  itemTypeTotalsOfAcc,
  sweepExpectationOf
} from './lib/audit-sources.mjs'
import { outputCountOf, recipeById, recipesOfTier } from '../src/plugins/arts.js'
import { DEFAULT_LOADOUT } from './lib/buff-loadout.mjs'
import { MATERIAL_BOX_UNITS } from '../src/plugins/chest.js'
import { locations as LOCATIONS } from '../src/plugins/locations.js'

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
const HERB_GARDEN = numArg('herbGarden', 3)
const FARMERS = numArg('farmers', 30)
const RUNS_PER_DAY = numArg('runsPerDay', 0)
const ROUNDS_PER_DAY = numArg('roundsPerDay', 4)
const SHARE_LIMIT = numArg('share', 0.25)
const BUFFER_DAYS = numArg('bufferDays', 7)
/** 灵材箱一箱开几件（生产值 4；用户 2026-11-28 方向「可以大量增加」，这里用参数试算） */
const BOX_UNITS = numArg('boxUnits', MATERIAL_BOX_UNITS)
/** 每趟消耗视图：一趟几层 / 回血丹按几粒算（6~14 粒/5 层段 ×10 段 ≈ 100） */
const FLOORS_PER_RUN = numArg('floorsPerRun', 50)
const HEAL_PER_RUN = numArg('healPerRun', 100)
const LOCATION_ARG = arg('location', '')
const LEVEL_ARG = numArg('level', 0)
const DIFFICULTY_ARG = numArg('difficulty', 0)

const segments = Object.values(SEGMENTS).filter(
  segment => SEGMENT_ARG === 'all' || segment.key === SEGMENT_ARG
)
const ALL_TYPES = ALL_ITEM_TYPES
const locationById = id => LOCATIONS.find(location => location.id === id) || null

const sumMap = (target, add, scale = 1) => {
  for (const [key, value] of add) target.set(key, (target.get(key) || 0) + value * scale)
  return target
}
const fmt = v => (v >= 10 ? v.toFixed(1) : v.toFixed(2))
/** 终端列宽：中日韩字符按 2 格算 */
const widthOf = text => [...String(text)].reduce((n, ch) => n + (/[⺀-￯]/.test(ch) ? 2 : 1), 0)
const pad = (text, width) => String(text) + ' '.repeat(Math.max(width - widthOf(text), 0))

/** 一个段的供给账本 */
const supplyOfSegment = segment => {
  const picked = LOCATION_ARG ? locationById(LOCATION_ARG) : null
  if (LOCATION_ARG && !picked) console.error(`找不到地图 ${LOCATION_ARG}，改用段内默认地图`)
  const location = picked || defaultLocationOf(segment)
  const level = LEVEL_ARG > 0 ? LEVEL_ARG : segment.topLevel
  const { acc, events, winChance } = explorationAccOfDay({ location, playerLevel: level })

  const explore = itemTypeTotalsOfAcc(acc)
  const chestTotal = new Map()
  for (const [tier, count] of chestTotalsOfAcc(acc)) {
    sumMap(chestTotal, chestMaterialsOf(tier, new Map(), 0, BOX_UNITS), count)
  }

  const estate = new Map()
  const estateUnits = estateHerbUnitsOfDay(HERB_GARDEN)
  if (estateUnits > 0) {
    for (const [type, share] of estateHerbTypeShareOf(segment.productTier)) {
      estate.set(type, estateUnits * share)
    }
  }

  const family = new Map()
  if (FARMERS > 0) addBaseDistribution(family, herbBaseDistributionOf(), FARMERS)

  const secret = new Map()
  let secretPlants = 0
  let secretStones = 0
  if (RUNS_PER_DAY > 0) {
    const difficulty = DIFFICULTY_ARG > 0 ? DIFFICULTY_ARG : segment.difficulty
    const sweep = sweepExpectationOf(difficulty)
    secretPlants = sweep.plants * RUNS_PER_DAY
    secretStones = sweep.stones * RUNS_PER_DAY
    addBaseDistribution(secret, herbBaseDistributionOf(), secretPlants)
    for (const [tier, count] of sweep.chests) {
      sumMap(secret, chestMaterialsOf(tier, new Map(), sweep.bonusPicks, BOX_UNITS), count * RUNS_PER_DAY)
    }
  }

  const total = new Map()
  for (const source of [explore, chestTotal, estate, family, secret]) sumMap(total, source)

  return {
    segment,
    location,
    level,
    events,
    winChance,
    sources: { explore, chestTotal, estate, family, secret },
    total,
    elementTotals: elementTotalsOfAcc(acc),
    elementByType: elementByTypeOfAcc(acc),
    secretPlants,
    secretStones
  }
}

console.log(`\n百艺材料供给审计（单位：件/游戏天 · 期望值，不掷骰）`)
console.log(
  `假设：探索 12 槽/天 · 药圃 Lv${HERB_GARDEN}（${estateHerbUnitsOfDay(HERB_GARDEN)} 灵植/天）· 佃农 ${FARMERS} 人 · 秘境 ${RUNS_PER_DAY} 趟/天 · 百艺 ${ROUNDS_PER_DAY} 轮/天 · 灵材箱 ${BOX_UNITS} 件/箱`
)
console.log(
  `主判读（G8）：一趟 ${FLOORS_PER_RUN} 层的标准装载能在 ${BUFFER_DAYS} 游戏天内攒齐（看绑定材料）`
)
console.log(`辅表：满负荷日耗 ≤ ${(SHARE_LIMIT * 100).toFixed(0)}% 日供 —— 只在「整天只做这一条」时成立，不是设计目标`)

let failing = 0
let checked = 0
let noSustain = 0

for (const segment of segments) {
  const data = supplyOfSegment(segment)
  const difficulty = DIFFICULTY_ARG > 0 ? DIFFICULTY_ARG : segment.difficulty
  console.log(`\n================ ${segment.label}段（玩家 ${data.level} 层 · ${data.location?.name || '?'} · 秘境难度 ${difficulty}）================`)
  console.log(`探索胜率（战斗事件）：${(data.winChance * 100).toFixed(0)}% · 日事件槽 ${data.events}`)
  const elementTotals = data.elementTotals || {}
  const elementSum = Object.values(elementTotals).reduce((sum, v) => sum + v, 0)
  if (elementSum > 0) {
    const label = { metal: '金', wood: '木', water: '水', fire: '火', earth: '土' }
    const parts = ['metal', 'wood', 'water', 'fire', 'earth']
      .map(key => `${label[key]} ${(((elementTotals[key] || 0) / elementSum) * 100).toFixed(0)}%`)
      .join(' · ')
    console.log(`五系（仅探索掉落，不含宝匣 / 封地 / 家族工作）：${parts}`)
    // 哪类料把某一系拉高了 —— 只列消耗品用到的六类
    const byType = data.elementByType
    const detail = ['叶', '果', '藤', '树', '草', '花']
      .map(type => {
        const row = byType.get(type)
        if (!row) return null
        const sum = Object.values(row).reduce((a, b) => a + b, 0)
        if (!(sum > 0)) return null
        const top = Object.entries(row).sort((a, b) => b[1] - a[1])[0]
        return `${type}→${label[top[0]] || top[0]}${Math.round((top[1] / sum) * 100)}%`
      })
      .filter(Boolean)
    if (detail.length) console.log(`  主系：${detail.join(' · ')}`)
  }
  if (RUNS_PER_DAY > 0) {
    console.log(`秘境：灵植 ${fmt(data.secretPlants)} 件/天 · 灵石 ${fmt(data.secretStones)} 一阶/天`)
  }

  const header = ['类型', '探索', '宝匣', '封地', '家族', '秘境', '合计/天']
  console.log(header.map((h, i) => pad(h, i === 0 ? 6 : 9)).join(''))
  for (const type of ALL_TYPES) {
    const row = [
      data.sources.explore.get(type) || 0,
      data.sources.chestTotal.get(type) || 0,
      data.sources.estate.get(type) || 0,
      data.sources.family.get(type) || 0,
      data.sources.secret.get(type) || 0,
      data.total.get(type) || 0
    ]
    if (row.every(v => v <= 0.001)) continue
    console.log([type, ...row.map(v => fmt(v))].map((v, i) => pad(v, i === 0 ? 6 : 9)).join(''))
  }

  // ---------------------------------------------------------------
  // 每趟消耗视图（G8 的主判读）：一趟 50 层的标准装载 = 三槽 + 回血丹
  //   丹药每 5 层 1 粒 → 10；符箓每层 1 张 → 50；阵法 1；回血丹按 6~14 粒/段 ×10 ≈ 100
  //   「攒齐天数」= 绑定材料「一趟需要件数 ÷ 该材料日供」——看的是**能不能供上下一趟**
  // ---------------------------------------------------------------
  const loadout = DEFAULT_LOADOUT[segment.productTier]
  const RUN_NEED = { potion: Math.ceil(FLOORS_PER_RUN / 5), talisman: FLOORS_PER_RUN, array: 1, heal: HEAL_PER_RUN }
  console.log(`\n—— ${segment.label}段 · 每趟 ${FLOORS_PER_RUN} 层消耗（标准装载，产量=一批几件）——`)
  console.log(
    ['槽位', '需要', '产量/批', '批次', '料（趟耗）', '绑定', '日供', '攒齐天数', '判读']
      .map((h, i) => pad(h, [8, 6, 8, 6, 22, 6, 7, 9, 10][i]))
      .join('')
  )
  let runOk = 0
  for (const slot of ['potion', 'talisman', 'array', 'heal']) {
    const recipe = recipeById(loadout[slot].recipeId)
    if (!recipe) continue
    const need = RUN_NEED[slot]
    const perBatch = outputCountOf(recipe)
    const batches = Math.ceil(need / perBatch)
    const totals = new Map()
    for (const input of recipe.inputs) {
      totals.set(input.type, (totals.get(input.type) || 0) + input.count * batches)
    }
    let bindType = ''
    let bindDays = 0
    let bindSupply = 0
    for (const [type, units] of totals) {
      const supply = data.total.get(type) || 0
      const days = supply > 0 ? units / supply : Infinity
      if (days > bindDays) {
        bindDays = days
        bindType = type
        bindSupply = supply
      }
    }
    const ok = bindDays <= BUFFER_DAYS
    if (ok) runOk += 1
    console.log(
      [
        pad({ potion: '丹药', talisman: '符箓', array: '阵法', heal: '回血丹' }[slot], 8),
        pad(need, 6),
        pad(perBatch, 8),
        pad(batches, 6),
        pad([...totals].map(([type, n]) => `${type}${fmt(n)}`).join(' '), 22),
        pad(bindType, 6),
        pad(fmt(bindSupply), 7),
        pad(Number.isFinite(bindDays) ? bindDays.toFixed(1) : '∞', 9),
        pad(ok ? '✓' : '✗ 料不够', 10)
      ].join('')
    )
  }
  console.log(
    `每趟判读：${runOk}/4 槽可在 ${BUFFER_DAYS} 天内攒齐（回血丹按 ${HEAL_PER_RUN} 粒/趟；` +
      `灵材箱按 ${BOX_UNITS} 件/箱）`
  )

  console.log(`\n—— ${segment.label}段配方满负荷压力（${ROUNDS_PER_DAY} 轮/天全砸在一条配方上）——`)
  console.log(
    ['配方', '轮', '产/批', '料', '日耗（件/天）', '占比', '天数', '可持续批次/天', '判读'].map((h, i) => pad(h, [10, 4, 6, 18, 24, 7, 6, 14, 14][i])).join('')
  )
  for (const recipe of recipesOfTier(segment.productTier)) {
    const batches = ROUNDS_PER_DAY / Math.max(recipe.rounds, 1)
    const parts = []
    let worstShare = 0
    let worstDays = Infinity
    let worstType = ''
    /** 一批料占日供的最大比例 —— 「可持续批次 = 25% ÷ 它」 */
    let perBatchShare = 0
    let bindingType = ''
    for (const input of recipe.inputs) {
      const daily = input.count * batches
      const supply = data.total.get(input.type) || 0
      const share = supply > 0 ? daily / supply : Infinity
      const days = share > 0 && Number.isFinite(share) ? 1 / share : 0
      if (share > worstShare) {
        worstShare = share
        worstDays = days
        worstType = input.type
      }
      const one = supply > 0 ? input.count / supply : Infinity
      if (one > perBatchShare) {
        perBatchShare = one
        bindingType = input.type
      }
      parts.push(`${input.type}${input.count}`)
    }
    const sustainable = perBatchShare > 0 ? SHARE_LIMIT / perBatchShare : 0
    checked += 1
    const shareOk = worstShare <= SHARE_LIMIT
    const bufferOk = worstDays >= BUFFER_DAYS
    const ok = shareOk && bufferOk
    if (!ok) failing += 1
    if (sustainable < 1) noSustain += 1
    const flags = `${shareOk ? '' : '占比超'}${bufferOk ? '' : '库存薄'}`
    const dailyText = recipe.inputs
      .map(input => `${input.type}${fmt(input.count * batches)}`)
      .join(' ')
    console.log(
      [
        pad(recipe.name, 10),
        pad(recipe.rounds, 4),
        pad(outputCountOf(recipe), 6),
        pad(parts.join('+'), 18),
        pad(dailyText, 24),
        pad(`${(worstShare * 100).toFixed(0)}%`, 7),
        pad(Number.isFinite(worstDays) ? worstDays.toFixed(1) : '∞', 6),
        pad(sustainable >= 99 ? '99+' : sustainable.toFixed(2), 14),
        pad(ok ? '✓' : `✗ ${bindingType}${flags}`, 14)
      ].join('')
    )
  }
}

console.log(`\n满负荷压力汇总（辅表，不是 G8 判读）：${checked} 条配方里 ${noSustain} 条可持续批次 < 1。`)
console.log(`说明：占比 = 日耗 ÷ 同类日供；天数 = 1 ÷ 占比；可持续批次 = 25% 线允许的「每天最多几批」。`)
console.log(`这张表回答的是「整天只做这一条、连做 7 天会不会断料」；材料稀缺本身是预期行为，不作达标线。`)
console.log(`G8 只看上面的「每趟消耗」：攒齐天数 > ${BUFFER_DAYS} 的槽位才是需要改的（降耗 / 加产量 / 改事件 / 加箱量）。`)
console.log(`参考配置不是存档真值 —— 用 --herbGarden / --farmers / --runsPerDay / --boxUnits 换成你的实际档。\n`)
