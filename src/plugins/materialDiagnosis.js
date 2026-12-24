// 材料按类诊断（纯函数 · 纯展示 · 2026-12-24）
//
// 用途（玩家反馈 2026-12-24 第 3 条）：骨材 / 宝晶「缺不缺」缺一个事实底座 ——
// 给背包材料页的「按类诊断」面板算三列：**库存 / 日供（参考）/ 当前缺口**。
//
// ⚠ 只读、只做展示：不写存档、不掷骰、不参与任何产出结算。
//   口径尽量与 `scripts/lib/audit-sources.mjs`（`npm run audit:materials` 的期望模型）同源，
//   在游戏里按玩家当前档位重算；**两边假设不同时以 audit 为准改这里**（只展示，不改数值）：
//     · 探索 = 12 槽/天（当前段默认图 · 玩家当前等级 · 战斗按胜率折算）；
//     · 探索掉的宝匣 → 宝匣期望材料（灵材一箱 `MATERIAL_BOX_UNITS` 件、灵植 1 件）；
//     · 药圃 = 等级 × 每级日产（`BUILDINGS` 的 `herbGarden.produces.perLevel`）；
//     · 灵田佃农 = 在岗人数 × `getRandomHerb` 的实际累计权重分布（不归一化，同既有行为）；
//     · **不含秘境**（按 0 趟/天，与 audit 默认参数一致）。
//
// 边界：只统计 `category` 为 灵材 / 灵植 的条目（与百艺 / 药浴 / 三换二的底材范围一致）；
//   库存按 `type` 汇总件数（`unitsOf`），不看成色与品阶。

import { ITEM_POOL, itemById, itemsOfCategory } from './items.js'
import { unitsOf } from './stacks.js'
import { eventProbabilitiesOf, addExpectedRewardsOfEvent } from './explorationExpect.js'
import { battleWinChanceOf, TUNING as EXPLORATION_TUNING } from './exploration.js'
import { MATERIAL_BOX_UNITS, TUNING as CHEST_TUNING, chestPicksOf } from './chest.js'
import { herbs, herbToPlantOf } from './herbs.js'
import { BUILDINGS, productTierOf } from './estate.js'
import { locations } from './locations.js'
import { ARTS, RECIPES, diagnoseArtRecipesOf } from './arts.js'

const num = (value, fallback = 0) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}
const MATERIAL_CATEGORIES = ['灵材', '灵植']
const DAY = 86400

const addTo = (totals, key, amount) => {
  if (!(amount > 0) || !key) return totals
  totals.set(key, (totals.get(key) || 0) + amount)
  return totals
}
const mapToObject = map => {
  const out = {}
  for (const [key, value] of map) out[key] = Math.round(value * 1000) / 1000
  return out
}

/**
 * 底材池里有哪 11 类（从 `ITEM_POOL` 动态取，别手抄清单 —— 加底材自动跟上）。
 * 固定按底材条数降序 + 名字兜底，保证每次顺序稳定。
 */
export const materialTypeListOf = () => {
  const map = new Map()
  for (const base of ITEM_POOL) {
    if (!MATERIAL_CATEGORIES.includes(base.category)) continue
    if (!map.has(base.type)) {
      map.set(base.type, { type: base.type, categories: [], bases: 0, minTier: 9, maxTier: 0, vessel: 0 })
    }
    const row = map.get(base.type)
    if (!row.categories.includes(base.category)) row.categories.push(base.category)
    row.bases += 1
    const tier = Math.floor(num(base.tier, 0))
    if (tier > 0) {
      row.minTier = Math.min(row.minTier, tier)
      row.maxTier = Math.max(row.maxTier, tier)
    }
    if (base.fateElement === 'vessel') row.vessel += 1
  }
  return [...map.values()]
    .map(row => ({
      type: row.type,
      category: row.categories.join(' / '),
      bases: row.bases,
      minTier: row.minTier === 9 ? 0 : row.minTier,
      maxTier: row.maxTier,
      vessel: row.vessel
    }))
    .sort((a, b) => b.bases - a.bases || String(a.type).localeCompare(String(b.type), 'zh'))
}

/** 每条配方按 `type` 引用了几处（静态 · 「配方引用」列） */
export const materialRecipeUsageOf = () => {
  const out = {}
  for (const recipe of RECIPES) {
    for (const input of recipe.inputs || []) {
      const type = input?.type
      if (!type) continue
      if (!out[type]) out[type] = { recipes: 0, kinds: {} }
      out[type].recipes += 1
      out[type].kinds[recipe.art] = (out[type].kinds[recipe.art] || 0) + 1
    }
  }
  return out
}

/** 背包里灵材 / 灵植按 `type` 汇总件数（口径 = `unitsOf` 的堆叠件数） */
export const materialStockOf = (items = []) => {
  const out = {}
  const ensure = type => {
    if (!out[type]) out[type] = { units: 0, byTier: {} }
    return out[type]
  }
  for (const item of items || []) {
    if (!item) continue
    const category = item.category || itemById(item.baseId)?.category
    if (!MATERIAL_CATEGORIES.includes(category)) continue
    const type = item.type || itemById(item.baseId)?.type
    if (!type) continue
    const row = ensure(type)
    const units = unitsOf(item)
    row.units += units
    const tier = Math.floor(num(item.tier, itemById(item.baseId)?.tier))
    if (tier > 0) row.byTier[tier] = (row.byTier[tier] || 0) + units
  }
  return out
}

/** 当前段（大境界）的默认地图：段内最后一张（同 `audit-sources.mjs` 的 `defaultLocationOf`） */
const defaultLocationOfTier = realmTier => {
  const list = locations.filter(loc => {
    const min = num(loc.minLevel, 0)
    if (realmTier === 'qi') return min <= 9
    if (realmTier === 'foundation') return min > 9 && min <= 20
    return min > 20
  })
  return list[list.length - 1] || locations[0]
}

/** 探索账本（12 槽/天）：同 `audit-sources.explorationAccOfDay` */
const explorationAccOfDay = ({ location, playerLevel }) => {
  const loc = location || locations[0]
  const level = Math.max(Math.floor(num(playerLevel, 1)), 1)
  const interval = Math.max(num(EXPLORATION_TUNING.eventEveryGameHours, 2), 0.01) * 3600
  const events = DAY / interval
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
  return { acc, win }
}

/** 账本里 `type:'item'` 的桶 → `type → 件数` */
const itemTypeTotalsOfAcc = acc => {
  const totals = new Map()
  for (const bucket of acc.values()) {
    if (bucket.type !== 'item') continue
    addTo(totals, bucket.itemType || '未知', bucket.amount)
  }
  return totals
}

/** 账本里 `type:'chest'` 的桶 → `tier → 个数` */
const chestTotalsOfAcc = acc => {
  const totals = new Map()
  for (const bucket of acc.values()) {
    if (bucket.type !== 'chest') continue
    const tier = Math.max(Math.floor(num(bucket.tier, 1)), 1)
    addTo(totals, tier, bucket.amount)
  }
  return totals
}

const basesOf = (category, tier) =>
  itemsOfCategory(category).filter(item => num(item.tier) === num(tier))

/** 一只宝匣的期望材料（同 `audit-sources.chestMaterialsOf`，`bonusPicks = 0`） */
const chestMaterialsOf = (tier, totals = new Map()) => {
  const t = Math.min(Math.max(Math.floor(num(tier, 1)), 1), 7)
  const picks = chestPicksOf(t, 0)
  const itemP = num(CHEST_TUNING.mainTC[t]?.item, 0) / 100
  if (!(itemP > 0)) return totals
  const catWeight = (category, units) => {
    const share = num(CHEST_TUNING.categoryWeights[category], 0) / 100
    if (!(share > 0)) return
    const baseCap = Math.min(t, 5)
    const rows = [
      [Math.max(baseCap - 1, 1), num(CHEST_TUNING.downgradeChance, 0)],
      [baseCap, 1 - num(CHEST_TUNING.downgradeChance, 0) - num(CHEST_TUNING.upgradeChance, 0)],
      [Math.min(baseCap + 1, 5), num(CHEST_TUNING.upgradeChance, 0)]
    ]
    for (const [itemTier, pTier] of rows) {
      if (!(pTier > 0)) continue
      let pool = basesOf(category, itemTier)
      if (!pool.length) pool = itemsOfCategory(category)
      if (!pool.length) continue
      const perBase = (picks * itemP * share * pTier * units) / pool.length
      for (const base of pool) addTo(totals, base.type, perBase)
    }
  }
  catWeight('灵材', Math.max(Math.floor(MATERIAL_BOX_UNITS), 1))
  catWeight('灵植', 1)
  return totals
}

/** `getRandomHerb` 的实际累计权重分布（同 `audit-sources.herbBaseDistributionOf`，不归一化） */
const herbBaseDistributionOf = () => {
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
    addTo(out, target.base?.type, p)
  }
  return out
}

/** 封地药圃该阶灵植池的 type 占比（同 `audit-sources.estateHerbTypeShareOf`） */
const estateHerbTypeShareOf = tier => {
  const pool = itemsOfCategory('灵植').filter(item => num(item.tier) === num(tier))
  const out = new Map()
  if (!pool.length) return out
  for (const base of pool) addTo(out, base.type, 1 / pool.length)
  return out
}

/** 药圃每级日产灵植（读生产建筑表，别硬写 3） */
const herbGardenPerLevelOf = () => {
  const building = BUILDINGS.find(b => b.id === 'herbGarden')
  return Math.max(num(building?.produces?.perLevel, 0), 0)
}

/**
 * 参考日供（件/游戏天 · 期望值，不掷骰）。
 * @param {object} opts
 * @param {string} [opts.realmTier] 'qi' | 'foundation' | 'core'（决定默认图 / 药圃产出阶）
 * @param {number} [opts.level] 玩家当前等级（探索战斗胜率用）
 * @param {number} [opts.gardenLevel] 药圃等级（封地 `buildings.herbGarden`，0 = 未建）
 * @param {number} [opts.farmers] 灵田佃农在岗人数
 * @returns {{ total: Record<string, number>, bySource: Record<string, Record<string, number>>, assumptions: object }}
 */
export const materialDailySupplyOf = ({
  realmTier = 'qi',
  level = 9,
  gardenLevel = 0,
  farmers = 0
} = {}) => {
  const location = defaultLocationOfTier(realmTier)
  const { acc, win } = explorationAccOfDay({ location, playerLevel: level })

  const explore = itemTypeTotalsOfAcc(acc)
  const chest = new Map()
  for (const [tier, count] of chestTotalsOfAcc(acc)) {
    const one = chestMaterialsOf(tier, new Map())
    for (const [type, amount] of one) addTo(chest, type, amount * count)
  }
  const garden = new Map()
  const gardenLevelSafe = Math.max(Math.floor(num(gardenLevel, 0)), 0)
  const gardenUnits = gardenLevelSafe * herbGardenPerLevelOf()
  if (gardenUnits > 0) {
    for (const [type, share] of estateHerbTypeShareOf(productTierOf(realmTier))) {
      addTo(garden, type, gardenUnits * share)
    }
  }
  const farm = new Map()
  const farmersSafe = Math.max(Math.floor(num(farmers, 0)), 0)
  if (farmersSafe > 0) {
    for (const [type, p] of herbBaseDistributionOf()) addTo(farm, type, p * farmersSafe)
  }

  const total = new Map()
  for (const source of [explore, chest, garden, farm]) {
    for (const [type, amount] of source) addTo(total, type, amount)
  }

  return {
    total: mapToObject(total),
    bySource: {
      explore: mapToObject(explore),
      chest: mapToObject(chest),
      garden: mapToObject(garden),
      farm: mapToObject(farm)
    },
    assumptions: {
      realmTier,
      level: Math.max(Math.floor(num(level, 1)), 1),
      locationId: location?.id || '',
      locationName: location?.name || '',
      winChance: Math.round(win * 1000) / 1000,
      gardenLevel: gardenLevelSafe,
      gardenUnitsPerDay: gardenUnits,
      farmers: farmersSafe,
      slotsPerDay: Math.round(DAY / (Math.max(num(EXPLORATION_TUNING.eventEveryGameHours, 2), 0.01) * 3600))
    }
  }
}

/**
 * 当前缺口：已学且境界够的配方里，每条缺的料按 `type` 汇总。
 * 复用 `diagnoseArtRecipesOf`（#38 的统一缺料诊断器），不另写一套匹配口径。
 * @returns {Record<string, { short: number, recipes: string[] }>}
 */
export const materialShortageOf = ({ items = [], knownRecipeIds = [], realmTier = 'qi' } = {}) => {
  const known = Array.isArray(knownRecipeIds) ? knownRecipeIds : []
  const out = {}
  for (const art of ARTS) {
    const diagnosis = diagnoseArtRecipesOf(art, items, { knownRecipeIds: known, realmTier })
    for (const row of diagnosis.missingRows) {
      for (const missing of row.missing) {
        const type = missing.type
        if (!type) continue
        if (!out[type]) out[type] = { short: 0, recipes: [] }
        out[type].short += Math.max(num(missing.short, 0), 0)
        if (!out[type].recipes.includes(row.recipe.name)) out[type].recipes.push(row.recipe.name)
      }
    }
  }
  return out
}

/**
 * 面板的唯一数据源：11 类材料逐行给出 库存 / 日供（参考）/ 当前缺口（已学配方）/ 配方引用。
 */
export const materialDiagnosisOf = ({
  items = [],
  knownRecipeIds = [],
  realmTier = 'qi',
  level = 9,
  gardenLevel = 0,
  farmers = 0
} = {}) => {
  const types = materialTypeListOf()
  const stock = materialStockOf(items)
  const usage = materialRecipeUsageOf()
  const supply = materialDailySupplyOf({ realmTier, level, gardenLevel, farmers })
  const shortage = materialShortageOf({ items, knownRecipeIds, realmTier })
  let units = 0
  let daily = 0
  let shortUnits = 0
  const rows = types.map(meta => {
    const stockRow = stock[meta.type] || { units: 0, byTier: {} }
    const supplyValue = Math.round(num(supply.total[meta.type], 0) * 1000) / 1000
    const shortageRow = shortage[meta.type] || { short: 0, recipes: [] }
    units += stockRow.units
    daily += supplyValue
    shortUnits += shortageRow.short
    return {
      ...meta,
      units: stockRow.units,
      byTier: stockRow.byTier,
      dailySupply: supplyValue,
      short: shortageRow.short,
      shortRecipes: shortageRow.recipes,
      recipeCount: num(usage[meta.type]?.recipes, 0)
    }
  })
  return {
    rows,
    supply: supply.total,
    supplyBySource: supply.bySource,
    assumptions: supply.assumptions,
    summary: {
      types: rows.length,
      units,
      dailySupply: Math.round(daily * 1000) / 1000,
      shortUnits,
      shortTypes: rows.filter(row => row.short > 0).map(row => row.type)
    }
  }
}

/** 日供显示：0 显示 0；<0.01 的极低供给显示「<0.01」而不是四舍五入成 0（骨材这类「几乎无源」要看得见） */
export const formatDailySupplyOf = value => {
  const n = num(value, 0)
  if (n <= 0) return '0'
  if (n < 0.01) return '<0.01'
  return (Math.round(n * 100) / 100).toLocaleString('zh-CN')
}
