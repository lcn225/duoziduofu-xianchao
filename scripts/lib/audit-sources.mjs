// 两个审计工具（audit:materials / audit:income）共用的「期望产出」口径
//
// 这里只做**期望值**（不掷骰），全部从生产代码的常量 / 纯函数读：
//   · 探索 → `explorationExpect.addExpectedRewardsOfEvent` 的同一套账本（12 槽/游戏天）；
//   · 宝匣 → `chest.TUNING` 的 picks / mainTC / 品类权重 / 降阶越阶；
//   · 秘境 → `rollFloorLoot` 的公式（不首破、不 50 层首杀，按扫荡口径）；
//   · 家族工作 / 秘境灵植 → `getRandomHerb` 的累计权重（**按它的实际语义**，
//     不是把 `chance` 归一化：累计到 1.0 之后的灵草永远抽不到，这是既有行为）；
//   · 封地药圃取回 → 该阶灵植池的 type 占比。
//
// ⚠ 这是**校准用的期望模型**，不参与游戏运行；生产口改了要回来同步。

import { itemById, itemsOfCategory, ITEM_POOL } from '../../src/plugins/items.js'
import { eventProbabilitiesOf, addExpectedRewardsOfEvent } from '../../src/plugins/explorationExpect.js'
import { battleWinChanceOf, tierBandOf, TUNING as EXPLORATION_TUNING } from '../../src/plugins/exploration.js'
import { chestPicksOf, MATERIAL_BOX_UNITS, TUNING as CHEST_TUNING } from '../../src/plugins/chest.js'
import {
  chestBonusPicksOf,
  chestTierOfDifficulty,
  floorKind,
  TUNING as SECRET_TUNING
} from '../../src/plugins/secretRealm.js'
import { herbToPlantOf, herbs } from '../../src/plugins/herbs.js'
import { locations } from '../../src/plugins/locations.js'
import { productTierOf } from '../../src/plugins/estate.js'

const DAY = 86400
const num = (value, fallback = 0) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** 三大境界段 → 默认参数（玩家水平取段末、地图取段内最后一张） */
export const SEGMENTS = {
  qi: { key: 'qi', label: '练气', topLevel: 9, productTier: 1, difficulty: 1 },
  foundation: { key: 'foundation', label: '筑基', topLevel: 20, productTier: 2, difficulty: 11 },
  core: { key: 'core', label: '金丹', topLevel: 30, productTier: 3, difficulty: 21 }
}

/** 段内最后一张图（高 ticket 概率最高的那张） */
export const mapsOfSegment = segment =>
  locations.filter(location => {
    const key = segment?.key
    if (key === 'qi') return location.minLevel <= 9
    if (key === 'foundation') return location.minLevel > 9 && location.minLevel <= 20
    return location.minLevel > 20
  })

export const defaultLocationOf = segment => {
  const list = mapsOfSegment(segment)
  return list[list.length - 1] || locations[0]
}

/**
 * 一天探索的期望账本（12 槽/天；金丹大事件离线口径同样折成 12 槽/天）。
 * @returns {Map} 与 `explorationExpect` 同结构的桶：stones / item|baseId|quality / chest|tier / fragment
 */
export const explorationAccOfDay = ({ location, playerLevel, days = 1 } = {}) => {
  const loc = location || locations[0]
  const level = Math.max(Math.floor(num(playerLevel, 1)), 1)
  const interval = Math.max(num(EXPLORATION_TUNING.eventEveryGameHours, 2), 0.01) * 3600
  const slotsPerDay = DAY / interval
  const events = slotsPerDay * Math.max(num(days, 1), 0)
  const win = battleWinChanceOf(level, loc.minLevel, EXPLORATION_TUNING)
  const acc = new Map()
  for (const row of eventProbabilitiesOf(loc)) {
    const battle = row.event?.category === 'battle' && !row.event?.noBattle
    addExpectedRewardsOfEvent(
      acc,
      { event: row.event, location: loc, playerLevel: level, knownQiArts: [], tuning: EXPLORATION_TUNING },
      events * row.p * (battle ? win : 1)
    )
  }
  return { acc, events, winChance: win, location: loc }
}

const addTotal = (totals, key, amount) => {
  if (!(amount > 0)) return
  totals.set(key, (totals.get(key) || 0) + amount)
}

/** 账本里的物品桶 → `Map(type → 期望件数)`（灵材/灵植的成色不影响种类统计） */
export const itemTypeTotalsOfAcc = (acc, totals = new Map()) => {
  for (const bucket of acc.values()) {
    if (bucket.type !== 'item') continue
    addTotal(totals, bucket.itemType || '未知', bucket.amount)
  }
  return totals
}

/**
 * 探索掉落账本的**五系占比**（按底材 `fateElement` 合计件数）。
 * 只统计探索账本（带 `baseId` 的那个）；宝匣 / 封地 / 家族工作按 type 汇总，丢了元素信息。
 * 用途：改事件 / 掉率后自查「五系有没有被调歪」（药浴供给的底层保证）。
 */
export const elementTotalsOfAcc = acc => {
  const totals = {}
  for (const bucket of acc.values()) {
    if (bucket.type !== 'item') continue
    const element = itemById(bucket.baseId)?.fateElement
    if (!element) continue
    totals[element] = (totals[element] || 0) + bucket.amount
  }
  return totals
}

/** 五系 × 类型（只给「调平」诊断用：哪类料把某一系拉高了） */
export const elementByTypeOfAcc = acc => {
  const totals = new Map()
  for (const bucket of acc.values()) {
    if (bucket.type !== 'item') continue
    const element = itemById(bucket.baseId)?.fateElement
    if (!element) continue
    const key = bucket.itemType || '未知'
    if (!totals.has(key)) totals.set(key, {})
    totals.get(key)[element] = (totals.get(key)[element] || 0) + bucket.amount
  }
  return totals
}

/** 账本里的宝匣桶 → `Map(tier → 期望个数)` */
export const chestTotalsOfAcc = acc => {
  const totals = new Map()
  for (const bucket of acc.values()) {
    if (bucket.type !== 'chest') continue
    const tier = Math.max(Math.floor(num(bucket.tier, 1)), 1)
    totals.set(tier, (totals.get(tier) || 0) + bucket.amount)
  }
  return totals
}

/** 账本里的灵石桶（一阶/天） */
export const stonesOfAcc = acc => {
  let total = 0
  for (const bucket of acc.values()) if (bucket.type === 'spiritual_stone') total += bucket.amount
  return total
}

/** 某阶、某品类的底材池（与 `rollBaseItem` 同筛选） */
const basesOf = (category, tier) => itemsOfCategory(category).filter(item => Number(item.tier) === Number(tier))

/**
 * 一只宝匣的**期望材料**（按 `openChest` 的节点口径展开，不掷骰）。
 *
 * 物品 pick：`mainTC.item%` ÷ 四品类；灵材 = **一箱 4 件同阶**（B15-c #1），灵植 = 1 件；
 * 阶：15% 降一阶 / 5% 越一阶 / 80% 本阶（`chestMaxItemTier` 封顶五阶）。
 */
/** `boxUnits` = 灵材箱一箱开几件（生产值 `MATERIAL_BOX_UNITS`，试算用可覆盖） */
export const chestMaterialsOf = (tier, totals = new Map(), bonusPicks = 0, boxUnits = MATERIAL_BOX_UNITS) => {
  const t = Math.min(Math.max(Math.floor(num(tier, 1)), 1), 7)
  const picks = chestPicksOf(t, bonusPicks)
  const itemP = num(CHEST_TUNING.mainTC[t]?.item, 0) / 100
  if (!(itemP > 0)) return totals
  const catWeight = (cat, units) => {
    const share = num(CHEST_TUNING.categoryWeights[cat], 0) / 100
    if (!(share > 0)) return
    const baseCap = Math.min(t, 5)
    const rows = [
      [Math.max(baseCap - 1, 1), num(CHEST_TUNING.downgradeChance, 0)],
      [baseCap, 1 - num(CHEST_TUNING.downgradeChance, 0) - num(CHEST_TUNING.upgradeChance, 0)],
      [Math.min(baseCap + 1, 5), num(CHEST_TUNING.upgradeChance, 0)]
    ]
    for (const [itemTier, pTier] of rows) {
      if (!(pTier > 0)) continue
      let pool = basesOf(cat, itemTier)
      if (!pool.length) pool = itemsOfCategory(cat) // 与 `rollBaseItem` 的兜底一致
      if (!pool.length) continue
      const perBase = (picks * itemP * share * pTier * units) / pool.length
      for (const base of pool) addTotal(totals, base.type, perBase)
    }
  }
  catWeight('灵材', Math.max(Math.floor(num(boxUnits, 1)), 1)) // 灵材箱：一箱 N 件
  catWeight('灵植', 1)
  return totals
}

/**
 * `getRandomHerb` 的**实际**分布（累计权重，rand ∈ [0,1)）。
 * 注意：`herbs[].chance` 合计 > 1，累计到 1.0 之后的条目永远抽不到 —— 这是既有行为，
 * 审计跟着它走，不要把 chance 归一化（那会凭空多出草/花以外的种类）。
 */
export const herbBaseDistributionOf = () => {
  const out = new Map()
  let cumulative = 0
  for (const herb of herbs) {
    const lower = Math.min(cumulative, 1)
    cumulative += num(herb.chance, 0)
    const upper = Math.min(cumulative, 1)
    const p = Math.max(upper - lower, 0)
    if (!(p > 0)) continue
    const target = herbToPlantOf({ ...herb, quality: 'common' })
    if (!target) continue
    out.set(target.base, (out.get(target.base) || 0) + p)
  }
  return out
}

/** 把「底材分布」按 type 合计并乘件数 */
export const addBaseDistribution = (totals, distribution, units = 1) => {
  for (const [base, p] of distribution) addTotal(totals, base.type, p * units)
  return totals
}

/**
 * 封地药圃取回时的 type 占比：该阶灵植池按条数分摊（取回按五系轮转，单件近似等概率）。
 * @returns {Map(type → 占比)}，合计 1
 */
export const estateHerbTypeShareOf = tier => {
  const pool = itemsOfCategory('灵植').filter(item => Number(item.tier) === Number(tier))
  const out = new Map()
  if (!pool.length) return out
  for (const base of pool) out.set(base.type, (out.get(base.type) || 0) + 1 / pool.length)
  return out
}

/** 封地药圃日供灵植件数（药圃 Lv × 3/天，巡视系数按 1 = 不加速的保守口径） */
export const estateHerbUnitsOfDay = herbGardenLevel =>
  Math.max(Math.floor(num(herbGardenLevel, 0)), 0) * 3

/**
 * 一趟 50 层扫荡的**期望**产出（无首破、无 50 层首杀 —— 与 `sweepLoot` 同口径）。
 * @returns {{ stones:number, plants:number, chests:Map<number, number> }}
 */
export const sweepExpectationOf = (difficulty = 1, tuning = SECRET_TUNING) => {
  const cap = Math.max(num(tuning.floorsPerDifficulty, 50), 1)
  const divisor = Math.max(num(tuning.rewards.spiritualDivisor, 9), 1)
  let stones = 0
  let plants = 0
  const chests = new Map()
  for (let floor = 1; floor <= cap; floor += 1) {
    const kind = floorKind(floor)
    const mult = kind === 'bigBoss' ? 3 : kind === 'boss' ? 2 : 1
    stones += Math.round(((num(tuning.rewards.spiritualBase, 0) + floor * num(tuning.rewards.spiritualPerFloor, 0)) * mult) / divisor)
    plants += num(tuning.rewards.herbChance, 0) * (1 + (Math.max(num(tuning.rewards.herbMax, 1), 1) - 1) / 2)
    if (kind !== 'normal') {
      const tier = chestTierOfDifficulty(difficulty)
      chests.set(tier, (chests.get(tier) || 0) + Math.max(num(tuning.chest.perBossFloor, 1), 0))
    }
  }
  return { stones, plants, chests, bonusPicks: chestBonusPicksOf(difficulty, tuning) }
}

/** 段 → 产出阶（百艺 = 配方阶 + 1；乡间产本段阶） */
export const upgradedTierOf = recipeTier => Math.min(Number(recipeTier) + 1, 5)

/** 段 → 封地成品阶（`estate.productTierOf`） */
export const estateTierOfSegment = segment => productTierOf(segment?.key)

export const ALL_ITEM_TYPES = [...new Set(ITEM_POOL.map(item => item.type))].sort()
export const TIER_BAND_LABEL = level => {
  const band = tierBandOf(level)
  return `${band.low}~${band.high} 阶`
}
