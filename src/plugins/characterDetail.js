// 桂冈人物详情 —— 纯函数拆解（#49，2026-12-26）
//
// 顶栏「详细信息」只展示终值；本文件把终值拆成「属性来历 / 战斗属性来源 /
// 词条汇总（抢夺 · 传承 · 通道）/ 丹论」四块。**纯读取，不写盘、不改输入、不 import Vue / Pinia / store**。
//
// 三条口径：
//   1. 四属性公式的唯一真源是 `stats.js` 的 `combatPanelStagesOf`（`combatPanel` 也读它）——
//      以后改公式只改那边，本文件与视图跟着拿新字段；断言会校验各层能拼回终值。
//   2. `baseAttributes` 混着装备与灵宠现值，反推本体扣的是**原始 `artifactBonuses`**；
//      正向求和加的是**已套专精 / 器诀系数的 `artifactPanel`** —— 两者不是同一份数。
//   3. 战斗百分比 = state 三组基础值（含装备）+ 桂冈 `COMBAT_RATE_CHANNEL_MAP` 19 条通道，
//      合计直接取 `mergeGangCombatRatesOf`，不在 UI 另算。

import {
  BASE_ATTRIBUTE_KEYS,
  combatPanelStagesOf,
  innateAttributesOf,
  statNameMapping
} from './stats.js'
import {
  COMBAT_RATE_CHANNEL_MAP
} from './traitSystemData.js'
import {
  mergeGangCombatRatesOf,
  robbedTraitsViewOf,
  summarizeGangRobbedTraitsOf,
  traitChannelValueTextOf
} from './traitRoll.js'
import { ART_KINDS } from './innerCourtData.js'

/** 人物详情四属性的展示顺序（与顶栏一致：生命 → 攻击 → 防御 → 速度） */
export const DETAIL_ATTRIBUTE_KEYS = ['health', 'attack', 'defense', 'speed']

export const ATTRIBUTE_LABELS = {
  health: '生命值',
  attack: '攻击力',
  defense: '防御力',
  speed: '速度'
}

/** 战斗百分比分组（与顶栏「战斗属性 / 战斗抗性 / 特殊属性」一一对应） */
export const COMBAT_RATE_GROUPS = [
  {
    key: 'combat',
    label: '战斗属性',
    fields: ['critRate', 'comboRate', 'counterRate', 'stunRate', 'dodgeRate', 'vampireRate']
  },
  {
    key: 'resistance',
    label: '战斗抗性',
    fields: [
      'critResist',
      'comboResist',
      'counterResist',
      'stunResist',
      'dodgeResist',
      'vampireResist'
    ]
  },
  {
    key: 'special',
    label: '特殊属性',
    fields: [
      'healBoost',
      'critDamageBoost',
      'critDamageReduce',
      'finalDamageBoost',
      'finalDamageReduce',
      'combatBoost',
      'resistanceBoost'
    ]
  }
]

/** 旧制传承词条类型名 */
export const LEGACY_TRAIT_KIND_LABELS = {
  cultivation: '修行',
  combat: '战力',
  art: '功法熟练',
  specialty: '装备专精',
  flavor: '闲趣（无效果）'
}

const pctTextOf = value => `${Math.round((Number(value) || 0) * 100)}%`

/**
 * 旧制传承词条的一行式文案（修炼页 / 人物详情共用，文案与此前 `Cultivation.vue` 完全一致）。
 */
export function legacyTraitLabelOf(t) {
  const name = t?.name || '词条'
  if (!t?.type || t.type === 'cultivation') return `${name}（修行 ${pctTextOf(t?.effect)}）`
  if (t.type === 'combat') return `${name}（战力 ${pctTextOf(t?.effect)}）`
  if (t.type === 'art') {
    return `${name}（${ART_KINDS[t.artKind] || '功法'}熟练 ${pctTextOf(t?.effect)}）`
  }
  if (t.type === 'specialty') {
    return `${name}（${t.specialty?.key || ''}装备 ×${Math.round(1 + (Number(t?.effect) || 0))}）`
  }
  return `${name}（无效果）`
}

/**
 * 四属性来历拆解。
 *
 * 入参：
 *   · `baseAttributes`：state 现值（本体 + 装备白板 + 灵宠）
 *   · `artifactBonuses`：装备白板加成（反推本体用）
 *   · `artifactPanel`：装备面板（已套专精 / 器诀系数；正向求和用）
 *   · `petAttributes`：出战灵宠面板（`activePet.combatAttributes`）
 *   · `bodyBonus`：炼体加成（`bodyBonusOf`，只有 health / defense）
 *   · 其余乘区与 `combatPanel` 同源：`legacyCombatBonus` / `gangCombatBonus` / `nonArtEffects` /
 *     `singleChannels`（键 = 四属性，值 = 对应通道加成）
 *
 * @returns {{ innate: object, realmMultiplier: number, speedMultiplier: number, rows: object[], panel: object }}
 */
export function buildAttributeDetailOf({
  level = 1,
  baseAttributes = {},
  artifactBonuses = {},
  artifactPanel = {},
  petAttributes = {},
  bodyBonus = {},
  legacyCombatBonus = 0,
  gangCombatBonus = 0,
  nonArtEffects = {},
  singleChannels = {}
} = {}) {
  const pet = petAttributes || {}
  const innate = innateAttributesOf({
    base: baseAttributes || {},
    artifact: artifactBonuses || {},
    pet
  })
  const detail = combatPanelStagesOf({
    level: Number(level) || 1,
    innate,
    artifact: artifactPanel || {},
    pet,
    body: bodyBonus || {},
    legacyCombatBonus,
    gangCombatBonus,
    nonArtEffects: nonArtEffects || {},
    singleChannels: singleChannels || {}
  })
  const rows = DETAIL_ATTRIBUTE_KEYS.map(key => ({
    ...detail.stages[key],
    label: ATTRIBUTE_LABELS[key],
    usesSpeedMultiplier: key === 'speed'
  }))
  return {
    innate,
    realmMultiplier: detail.realmMultiplier,
    speedMultiplier: detail.speedMultiplier,
    rows,
    panel: detail.panel
  }
}

/**
 * 战斗百分比拆解（19 项）：`基础 + 桂冈词条 = 合计`。
 *
 * `base` 是 `combatAttributes` / `combatResistance` / `specialAttributes` 的并集（含装备）；
 * `channels` 是 `gangTraitRawByChannel`；合计取 `mergeGangCombatRatesOf`，与 `combatRateStats` 同源。
 */
export function buildCombatRateBreakdownOf({ base = {}, channels = {} } = {}) {
  const merged = mergeGangCombatRatesOf(base || {}, channels || {})
  const groups = COMBAT_RATE_GROUPS.map(group => ({
    key: group.key,
    label: group.label,
    items: group.fields.map(key => {
      const channel = COMBAT_RATE_CHANNEL_MAP[key]
      const baseValue = Number(base?.[key]) || 0
      const gangBonus = Number(channels?.[channel]?.value) || 0
      const total = Number(merged?.[key]) || 0
      return {
        key,
        label: statNameMapping[key] || key,
        channel,
        channelName: channels?.[channel]?.name || '',
        base: baseValue,
        gangBonus,
        total,
        hasGangBonus: !!gangBonus
      }
    })
  }))
  const totalByKey = {}
  for (const group of groups) {
    for (const item of group.items) totalByKey[item.key] = item.total
  }
  return { groups, totalByKey }
}

/**
 * 旧制传承词条汇总（按类计数 + 逐条文案）。
 * 未写 `type` 的老记录按 A 类「修行」处理（与 `legacyTraitsRawBonus` 同口径）。
 */
export function buildLegacyTraitSummaryOf(legacyTraits = []) {
  const list = Array.isArray(legacyTraits) ? legacyTraits : []
  const countsByType = { cultivation: 0, combat: 0, art: 0, specialty: 0, flavor: 0 }
  const items = []
  for (const t of list) {
    if (!t || typeof t !== 'object') continue
    const type = !t.type || t.type === 'cultivation' ? 'cultivation' : t.type
    const bucket = Object.prototype.hasOwnProperty.call(countsByType, type) ? type : 'flavor'
    countsByType[bucket] += 1
    items.push({
      id: t.id || '',
      name: t.name || '词条',
      type,
      typeLabel: LEGACY_TRAIT_KIND_LABELS[bucket] || LEGACY_TRAIT_KIND_LABELS.flavor,
      effect: Number(t.effect) || 0,
      artKind: t.artKind || '',
      artKindLabel: t.artKind ? ART_KINDS[t.artKind] || '功法' : '',
      specialtyKey: t.specialty?.key || '',
      specialtyCoef: t.specialty?.coef,
      fromChildId: t.fromChildId || '',
      fromChildName: t.fromChildName || '',
      label: legacyTraitLabelOf(t)
    })
  }
  return { total: items.length, countsByType, items }
}

/**
 * 词条汇总：抢夺（生效中 / 仅展示）+ 通道汇总 + 旧制传承。
 * 数值与 `GangTraitsPanel` / 修炼页完全同源（`robbedTraitsViewOf` / `summarizeGangRobbedTraitsOf` / `traitChannelValueTextOf`）。
 */
export function buildTraitSummaryOf({ robbedTraits = [], legacyTraits = [], realmTier = 'qi' } = {}) {
  const view = robbedTraitsViewOf(robbedTraits)
  const { channels } = summarizeGangRobbedTraitsOf(robbedTraits, { realmTier })
  const channelRows = Object.values(channels).map(ch => ({
    ...ch,
    valueText: traitChannelValueTextOf(ch)
  }))
  return {
    robbed: {
      active: view.active,
      displayOnly: view.displayOnly,
      activeCount: view.active.length,
      displayOnlyCount: view.displayOnly.length
    },
    channels: channelRows,
    legacy: buildLegacyTraitSummaryOf(legacyTraits)
  }
}

/** 丹论快照（论名 / 论辞 / 释义 / 自注）；未立论返回 null */
export function buildDanLunDetailOf(danLun) {
  if (!danLun || typeof danLun !== 'object') return null
  return {
    id: danLun.id || '',
    name: danLun.name || '',
    verse: danLun.verse || '',
    lines: Array.isArray(danLun.lines)
      ? danLun.lines.filter(line => typeof line === 'string')
      : [],
    source: danLun.source || '',
    chosenAt: Number(danLun.chosenAt) || 0
  }
}

/**
 * 人物详情总装。入参形状见 `attributes.js` 的 `characterDetail` getter：
 * 四属性相关字段与 `buildAttributeDetailOf` 相同，另加
 *   `combatRateBase` / `gangChannels` / `robbedTraits` / `legacyTraits` / `realmTier` / `danLun`。
 */
export function buildCharacterDetailOf(input = {}) {
  const base = input && typeof input === 'object' ? input : {}
  return {
    attributes: buildAttributeDetailOf(base),
    combatRates: buildCombatRateBreakdownOf({
      base: base.combatRateBase,
      channels: base.gangChannels
    }),
    traits: buildTraitSummaryOf({
      robbedTraits: base.robbedTraits,
      legacyTraits: base.legacyTraits,
      realmTier: base.realmTier
    }),
    danLun: buildDanLunDetailOf(base.danLun)
  }
}

export { BASE_ATTRIBUTE_KEYS }
