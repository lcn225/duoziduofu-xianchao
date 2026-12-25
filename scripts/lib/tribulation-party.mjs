// 渡劫终局 · 顶配队伍与「准备度综合评分」的唯一构造口（段 1，2026-12-25）
//
// 本文件只给 `scripts/sim-tribulation.mjs` 用：读生产纯函数，不手抄面板数值、不碰存档。
// 口径拍板（2026-12-25）：
//   · 准备度 = 自定综合评分（含率类属性）—— 见 `tribulationPowerScoreOf`
//   · 顶配装备按实际：桂冈 5 槽 **T5 极品**；子嗣 2 槽 **T4 极品**（子嗣段上限 T4）；灵兽 **T5 极品**
//   · 顶配桂冈 = 30 级 + 外功 30 + 5 槽 T5 极品 + 非心法功法全满（金丹期可学 tier ≤ 3）
//     + 桂冈词条通道全拉满（按金丹 cap，`practice.robbedTraits` 构造）
//   · 顶配子嗣 ×13 = 30 级 / 单灵根 / 本命 T5 / 词条 `traitSet` 通道全拉满（按金丹 cap）+ 2 槽 T4 极品
//   · 顶配灵兽 = T5 极品 · 31 级（本命同源 = 主角层 + 1）
//   · 顶配补给 = 三阶攻击类（九转丹 / 破天符 / 大聚灵阵）+ 三阶回血丹（续灵丹）
//
// ⚠ 装备词条是逐件随机的：这里用固定种子生成（与 `sim-party.mjs` 同法）——「顶配」是
//   一套确定性的高阶极品装，不是「理论最优词条」。改种子会改 Boss 数值，改前先重跑标定。
import { generateEquipment } from '../../src/plugins/equipment.js'
import { bodyBonusOf, playerPanel } from '../../src/plugins/stats.js'
import {
  buildOffspringUnit,
  buildPetUnit,
  buildPlayerUnit,
  cloneUnit,
  combatPowerOf
} from '../../src/plugins/secretRealm.js'
import { nonArtEffectsOf, vesselArtBonusForTypeOf, vesselArtBonusMapOf } from '../../src/plugins/artEffects.js'
import { QI_ARTS, artTierOf } from '../../src/plugins/cultivationData.js'
import { SECONDARY_USEFUL } from '../../src/plugins/traitSystemData.js'
import {
  mergeGangCombatRatesOf,
  robbedSpecialtiesOf,
  summarizeGangRobbedTraitsOf
} from '../../src/plugins/traitRoll.js'
import { specialtyCoefForType } from '../../src/plugins/innerCourt.js'
import { petPanelOf } from '../../src/plugins/petUnit.js'
import { RECIPES } from '../../src/plugins/arts.js'
import {
  tribulationPowerScoreOf as prodTribulationPowerScoreOf,
  unitPowerScoreOf
} from '../../src/plugins/tribulation.js'

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/** 可复现随机源（mulberry32），与 `sim-party.mjs` / `sim-realm.mjs` 同法 */
export const seeded = seed => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** 桂冈本体四属性（`stores/modules/attributes.js` state 初值） */
export const LORD_INNATE = { attack: 100, health: 1000, defense: 50, speed: 10 }

/** 顶配常量（改这里 = 改标定基准） */
export const TRIB_TOP = {
  level: 30,
  bodyLevel: 30,
  lordGear: { tier: 5, quality: '极' },
  offspringGear: { tier: 4, quality: '极' },
  pet: { tier: 5, quality: '极', level: 31 },
  offspringCount: 13,
  /** 召出的 13 名顶配子嗣彼此不同 id，其余面板完全一致（取「每个人都顶配」） */
  gearSeedBase: 700
}

/** 桂冈 5 槽（与 `sim-party.mjs` 的 `LORD_SLOTS` 同型） */
export const LORD_SLOTS = [
  { slot: 'weapon', type: '飞剑' },
  { slot: 'body', type: '盾' },
  { slot: 'head', type: '冠' },
  { slot: 'accessory', type: '牌' },
  { slot: 'artifact', type: '幡' }
]

/** 子嗣 2 槽（`OFFSPRING_EQUIP_SLOTS`：攻 / 防） */
export const OFFSPRING_SLOTS = [
  { slot: 'weapon', type: '飞剑' },
  { slot: 'body', type: '盾' }
]

const makeGear = (spec, gear, seed) => ({
  ...generateEquipment({
    slot: spec.slot,
    type: spec.type,
    tier: gear.tier,
    quality: gear.quality,
    series: 'trib',
    rng: seeded(seed)
  }),
  type: spec.type
})

/** 顶配子嗣词条：全部 `target: 'both'` 有用二级按金丹 cap 拉满（每通道 count = cap×5/m → 99.3% cap） */
export const maxChildTraitSet = () => {
  const secondaries = []
  for (const e of SECONDARY_USEFUL) {
    if (e.target !== 'both') continue
    if (e.unit === 'specialty') {
      secondaries.push({ id: e.id, name: e.name, kind: 'useful' })
      continue
    }
    const cap = e.capByRealm ? e.capByRealm.core : e.cap
    const count = Math.max(Math.ceil((Number(cap) * 5) / Number(e.m)), 1)
    for (let i = 0; i < count; i += 1) secondaries.push({ id: e.id, name: e.name, kind: 'useful' })
  }
  return { v: 2, quality: 'gold', primary: { id: 'p_test', name: '顶配' }, secondaries }
}

/** 顶配桂冈词条：全部 `target !== 'child'` 有用二级按金丹 cap 拉满（`robbedTraits` 记录） */
export const maxGangRobbedTraits = () => {
  const records = []
  for (const e of SECONDARY_USEFUL) {
    if (e.target === 'child') continue
    if (e.unit === 'specialty') {
      records.push({ uid: `top::${e.id}`, id: e.id })
      continue
    }
    const cap = e.capByRealm ? e.capByRealm.core : e.cap
    const count = Math.max(Math.ceil((Number(cap) * 5) / Number(e.m)), 1)
    for (let i = 0; i < count; i += 1) records.push({ uid: `top::${e.id}::${i}`, id: e.id })
  }
  return records
}

/** 顶配功法：非心法 / 金丹期可学（tier ≤ 3）全部满级（practiceSeconds 足够大 → 封顶 maxLevel） */
export const topPractice = () => {
  const known = {}
  for (const art of QI_ARTS) {
    if (art.category === '心法') continue
    if (artTierOf(art) > 3) continue
    known[art.id] = { practiceSeconds: 1e10 }
  }
  return { qiArts: { active: 'gui_blood', backup: null, known } }
}

/** 顶配灵兽对象（本命猪：T5 极品 Lv.31） */
export const topPet = () => ({
  id: 'trib-pet-top',
  name: '本命猪',
  tier: TRIB_TOP.pet.tier,
  quality: TRIB_TOP.pet.quality,
  level: TRIB_TOP.pet.level,
  species: '妖兽'
})

/** 顶配灵兽单位（战斗态） */
export const topPetUnit = () => buildPetUnit(topPet())

/** 顶配桂冈单位（战斗态）—— 率类 / 面板都按生产公式拼；可选覆盖 `gear` / `store.robbedTraits`（降配梯度用） */
export const topLordUnit = ({ store, gear = TRIB_TOP.lordGear } = {}) => {
  const practice = topPractice()
  const gearItems = LORD_SLOTS.map((s, i) => makeGear(s, gear, TRIB_TOP.gearSeedBase + 30 + i))
  const robbed = store?.robbedTraits || maxGangRobbedTraits()
  const specs = robbedSpecialtiesOf(robbed)
  const vesselMap = vesselArtBonusMapOf(practice)
  const channels = summarizeGangRobbedTraitsOf(robbed, { realmTier: 'core' }).channels
  const art = nonArtEffectsOf(practice)

  // 装备四属性（×专精 + 器诀加区）；率类不进专精乘区（游戏里 `combatRateStats` 读 `combatAttributes` 原值）
  const artifact = { attack: 0, health: 0, defense: 0, speed: 0 }
  const rawRates = {}
  for (const item of gearItems) {
    const coef = specialtyCoefForType(specs, item.type) + vesselArtBonusForTypeOf(vesselMap, item.type)
    for (const [key, value] of Object.entries(item.stats)) {
      if (key in artifact) artifact[key] += num(value) * coef
      else rawRates[key] = (rawRates[key] || 0) + num(value)
    }
  }
  // 率类按 state 的 `_applyArtifactStats` 夹（暴击 / 闪避等 0~1；抗性 0~1；其余不夹）
  const RATE_KEYS_01 = new Set([
    'critRate', 'comboRate', 'counterRate', 'stunRate', 'dodgeRate', 'vampireRate',
    'critResist', 'comboResist', 'counterResist', 'stunResist', 'dodgeResist', 'vampireResist'
  ])
  const baseRates = {}
  for (const [key, value] of Object.entries(rawRates)) baseRates[key] = RATE_KEYS_01.has(key) ? clamp(value, 0, 1) : num(value)

  const pet = store?.petPanel || petPanelOf(topPet())
  const body = bodyBonusOf({ bodyLevel: TRIB_TOP.bodyLevel, innate: LORD_INNATE })
  const panel = playerPanel({ level: TRIB_TOP.level, innate: LORD_INNATE, artifact, pet, body })

  const bonusOf = channel => num(channels[channel]?.value, 0)
  const combatMult = 1 + bonusOf('u_combat')
  const single = {
    health: bonusOf('u_max_health'),
    attack: bonusOf('u_damage'),
    defense: bonusOf('u_defense'),
    speed: bonusOf('u_speed')
  }
  for (const key of Object.keys(panel)) {
    panel[key] *= combatMult * (1 + num(art[key], 0)) * (1 + (single[key] || 0))
  }
  const rates = mergeGangCombatRatesOf(baseRates, channels)

  return buildPlayerUnit({
    name: '桂冈',
    level: TRIB_TOP.level,
    realm: '元婴',
    stats: {
      health: panel.health,
      maxHealth: panel.health,
      damage: panel.attack,
      defense: panel.defense,
      speed: panel.speed,
      ...rates
    }
  })
}

/** 顶配子嗣单位（战斗态）；id 可指定（`top-1`…`top-13`）；可选覆盖 `gear` / `traitSet`（降配梯度用） */
export const topOffspringUnit = (id = 'top-1', { gear = TRIB_TOP.offspringGear, traitSet = maxChildTraitSet() } = {}) => {
  const equipment = {
    weapon: makeGear(OFFSPRING_SLOTS[0], gear, TRIB_TOP.gearSeedBase + 11),
    body: makeGear(OFFSPRING_SLOTS[1], gear, TRIB_TOP.gearSeedBase + 22)
  }
  const child = {
    id,
    name: `顶配子嗣${id}`,
    status: 'alive',
    hasRoot: true,
    rootCount: 1,
    realmLevel: TRIB_TOP.level,
    fate: { tier: 5 },
    equipment,
    traitSet
  }
  return buildOffspringUnit(child, { nowSeconds: 0 })
}

/** 顶配整队（15 个单位：桂冈 + 13 子嗣 + 本命猪） */
export const topParty = () => {
  const lord = topLordUnit()
  const offspring = Array.from({ length: TRIB_TOP.offspringCount }, (_, i) => topOffspringUnit(`top-${i + 1}`))
  const pet = topPetUnit()
  return { lord, offspring, pet, units: [lord, ...offspring, pet] }
}

/** 把战斗单位按倍率缩放（只缩 `damage` 与 `health / maxHealth`，其余不动）→ 评分同比例变化 */
export const scaleUnit = (unit, k) => {
  const out = cloneUnit(unit)
  out.stats.damage *= k
  out.stats.health *= k
  out.stats.maxHealth *= k
  out.currentHealth = out.stats.maxHealth
  return out
}

// ---------- 准备度综合评分（拍板 #1 = B；段 2 起纯函数在 `plugins/tribulation.js`） ----------

/** 顶配补给的效果表（阵 / 丹 / 符）—— 评分与战斗用同一份三阶补给 */
const topSupplyEffectsOf = () => {
  const stock = topSupplyStock()
  return [stock.array[0].effect, stock.potion[0].effect, stock.talisman[0].effect]
}

/**
 * 一队「参战态」综合评分（准备度口径 = 本函数值 ÷ 顶配值）：
 *   生产实现 `plugins/tribulation.js` 的 `tribulationPowerScoreOf`（段 2 搬过去，sim 与后续展示共用）。
 *   这里只补 sim 的默认参数：`supplies: true` → 吃顶配三阶阵 / 丹 / 符；`healPills: true` → 带足回血丹 × 1.25。
 */
export const tribulationPowerScoreOf = (units, { supplies = true, healPills = true } = {}) =>
  prodTribulationPowerScoreOf(units, {
    supplies: supplies ? topSupplyEffectsOf() : [],
    healPills
  })

/** 顶配基准评分（缓存：构造成本高） */
let _topScore = 0
export const topPowerScore = () => {
  if (!_topScore) _topScore = tribulationPowerScoreOf(topParty().units)
  return _topScore
}

/** 按准备度 p 造一队（把顶配的 damage / health 同乘 p） */
export const partyAtPreparation = (p, top = topParty()) => top.units.map(u => scaleUnit(u, p))

// ---------- 顶配补给（读 RECIPES 实取） ----------

/** 按 id 取配方；返回可进 `settleConsumablesOf` / 回血丹库存的条目形状 */
export const recipeConsumable = (id, count = 4) => {
  const r = RECIPES.find(x => x.id === id)
  if (!r) throw new Error(`recipe not found: ${id}`)
  return {
    itemId: r.id,
    baseId: r.id,
    name: r.name,
    tier: r.tier,
    effect: { ...r.effect },
    remaining: count,
    count
  }
}

/**
 * 顶配补给（2026-12-25 标定口径）：
 *   阵法 大聚灵阵 (attack +30%) · 符箓 破天符 (attack +35%) · 丹药 九转丹 (attack +30%)
 *   回血丹 续灵丹 (recover 40%) × 够 30 回合 14 人吃满（420）
 */
export const TOP_SUPPLIES = Object.freeze({
  array: 'array_dajuling',
  talisman: 'talisman_potian',
  potion: 'alchemy_jiuzhuan',
  heal: 'alchemy_xuling',
  healCount: 30 * 14
})

export const topSupplyStock = () => ({
  array: [recipeConsumable(TOP_SUPPLIES.array, 1)],
  talisman: [recipeConsumable(TOP_SUPPLIES.talisman, 1)],
  potion: [recipeConsumable(TOP_SUPPLIES.potion, 1)],
  heal: [recipeConsumable(TOP_SUPPLIES.heal, TOP_SUPPLIES.healCount)]
})

/** 打印用摘要：一队的 4 属性 / 率类 */
export const partySummary = units =>
  units.map(u => ({
    name: u.name,
    hp: Math.round(u.stats.maxHealth),
    atk: Math.round(u.stats.damage),
    def: Math.round(u.stats.defense),
    spd: Math.round(u.stats.speed * 10) / 10,
    crit: Math.round((u.stats.critRate || 0) * 1000) / 10,
    dodge: Math.round((u.stats.dodgeRate || 0) * 1000) / 10,
    stun: Math.round((u.stats.stunRate || 0) * 1000) / 10,
    power: combatPowerOf(u),
    score: Math.round(unitPowerScoreOf(u))
  }))
