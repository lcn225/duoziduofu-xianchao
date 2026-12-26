// 【渡劫终局】纯函数层（段 2，2026-12-25）—— 不 import store / Vue / Pinia。
//
// 设计真源：《渡劫终局-设计定稿备忘录-2026-12-25》§一~§六；施工计划 §3.1~§3.3 / §四 段 2。
// 数值真源：《数值真值表-6》§6.4d（2026-12-25 段 1 标定，1,000 场/档）。
//
// 这里只做「算」：
//   · 资格判定 / 默认阵容 / 改选归一化 / 最强补给挑选
//   · Boss 构造 / 招式表 / 一场渡劫战（复用 `simulateBattle` 的可选 `bossPattern`）
//   · 战报摘要 / 合击摘要帧（回放用）/ 结局状态归一 / 人生里程碑
//   · 准备度综合评分（拍板 #1 = B，sim 与后续共用；**不展示给玩家**）
// 落盘、扣库存、写阵亡、路由与 UI 都在后续段（store module / persistence / views）。
//
// ⚠ 不要在这里 import `stores/*`；`verify-tribulation.mjs` 有静态扫描锁这条约束。

import {
  HEAL_PILL_TUNING,
  adultCandidatesOf,
  applyConsumableEffectsOf,
  applyEnemyConsumableEffectsOf,
  buildOffspringUnit,
  buildPlayerUnit,
  cloneUnit,
  combatPowerOf,
  healPillThresholdOf,
  makeUnit,
  normalizeConsumableStockOf,
  simulateBattle
} from './secretRealm.js'
import { petPanelOf, petSameSeriesOf } from './petUnit.js'
import { consumableKindOf, sortConsumableStock } from './arts.js'
import { unitsOf } from './stacks.js'
import { rankOfContributionTotal } from './salary.js'

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

// ======================= 常量 / 数值表 =======================

/**
 * 渡劫数值表（段 1 标定 2026-12-25；2026-12-25 实测反馈重标定天式，改前重跑 `sim:tribulation`）。
 *
 * Boss = 血 1.2 亿 / 攻 9 亿 / 防 0 / 速 20 / `stunResist` 0；
 * 2026-12-25 实测「首回合天式全体秒杀一堆子嗣」→ 天式 0.30 降到 0.18（首回合 AOE 降 40%），
 * 以人式 0.20→0.30、回合末劈 0.10→0.20 补偿总体输出，不提高 Boss 攻血；
 * 曲线 100/95/90%→100% · 85%→80% · 80%→50% · 75%→20% · 70%→5% · 65%→0%（目标口径不变）。
 */
export const TRIBULATION_TUNING = Object.freeze({
  /** 资格：内功 30 级（金丹十层）且修为满条（外功不参与） */
  eligibleLevel: 30,
  /** 子嗣上阵上限（+ 桂冈 = 14 人；另带 1 只本命猪 = 15 单位） */
  maxOffspring: 13,
  /** 单场回合上限；超时判负（与秘境 `TUNING.maxRoundsPerBattle` 同值） */
  maxRounds: 30,
  /** 回血丹「带足」的在场人数口径（桂冈 + 13 子嗣；灵兽不计入） */
  maxHealUnits: 14,
  /** 准备度曲线（档位 → 目标胜率；`sim-tribulation` 的验收目标） */
  prepTarget: Object.freeze({
    1: 1,
    0.95: 1,
    0.9: 1,
    0.85: 0.8,
    0.8: 0.5,
    0.75: 0.2,
    0.7: 0.05,
    0.65: 0
  }),
  /** 天劫 Boss 四属性（+ 控制抗性） */
  boss: Object.freeze({
    health: 120000000,
    damage: 900000000,
    defense: 0,
    speed: 20,
    stunResist: 0
  }),
  /** 三式轮转（固定 天 → 地 → 人）：天 = 全体 18%；地 = 战力最高 1 人 150%；人 = 随机 3 人 30% + 30% 眩晕 1 回合 */
  sky: Object.freeze({ mult: 0.18 }),
  earth: Object.freeze({ mult: 1.5 }),
  human: Object.freeze({ mult: 0.3, count: 3, stunChance: 0.3 }),
  /** 回合末随机劈 1 名我方（20%）；与三式同回合末结算 */
  bolt: Object.freeze({ mult: 0.2 }),
  /**
   * 天劫单体招式加成（2026-12-25 三次实测反馈，用户拍板：不动回血丹、只加强单体伤害）：
   *   · 索敌 / 三式倍率 / 子嗣承伤 / 回血丹完全不动（保住 8 档曲线与子嗣阵亡节奏）；
   *   · 地式 / 人式 / 回合末劫雷等单体招式命中桂冈（`source === 'player'`）时，伤害乘 `lordDamageMult`；
   *   · 天式是全体 AOE，对桂冈与子嗣一视同仁、不吃加成；桂冈照常服回血丹，靠伤害压出血线。
   * 数值在 `sim-tribulation` 8 档曲线下标定，改前重跑 `node scripts/sim-tribulation.mjs`。
   */
  lordDamageMult: 35
})

/** 带足回血丹的评分系数（段 1 标定：顶配无回血丹 ≈ 80% 档 → ÷1.25 ≈ 0.80） */
export const HEAL_PILL_SCORE_FACTOR = 1.25

/** 回血丹「带足」上限 = 30 回合 × 14 人 = 420 粒 */
export const MAX_HEAL_PILLS = TRIBULATION_TUNING.maxRounds * TRIBULATION_TUNING.maxHealUnits

/** 结局文案表（初稿；胜不写「已渡劫」，境界名只写「元婴」） */
export const TRIBULATION_TEXTS = Object.freeze({
  noticeTitle: '道已至此，可叩天门',
  noticeBody:
    '金丹圆满，气机再无寸进。苍穹之上劫云低垂，隐约可见天威轮廓——往前一步，或褪凡入圣，或身死道消。',
  noticeAction: '前往主界面',
  noticeHint: '「渡劫」将常驻主界面顶部，可随时整备；从容备妥，再叩天门。',
  promptTitle: '三才幡阵 · 叩问天门',
  promptBody: '三才幡阵已列，静候天门一开。',
  promptExtra: '正在探索或秘境挂机也可直接渡劫；回放期间仙途时间暂停。',
  confirmText: '天门一开，便无退路；此役一了，仙途立判。若心下尚有未安，可先导出存档，留存此刻道痕，再叩关门。',
  confirmOk: '叩问天门',
  confirmCancel: '再作准备',
  victoryTitle: '渡劫成功',
  victoryBody: '劫雷散尽，紫气东来。元婴初成，仙途自此开阔。',
  defeatTitle: '身死道消',
  defeatBody: '天威难测，此身已尽。仙途止此，唯余旧卷供后人凭吊。',
  defeatNotice:
    '此档已封卷，仅可回看总结、族谱与子嗣名录；如需再开仙途，请重开新档或导入存档。',
  reportTitle: '渡劫战报',
  summaryTitle: '此生纪要',
  summaryTimeHint: '以下仙龄与修道天数均为游戏内时间',
  milestonesTitle: '人生里程碑',
  readonlyLineageTitle: '只读族谱',
  readonlyOffspringTitle: '只读子嗣名录',
  readonlyHint: '仅作回看，不可操作',
  restartButton: '重开新档',
  restartConfirm: '重开将清空当前存档并回到初始，确定继续？',
  importButton: '导入存档',
  backHome: '回主界面',
  viewSummary: '查看结局总结',
  permadeathLabel: '阵亡子嗣（不可复生）'
})

// ======================= 资格 =======================

/**
 * 渡劫资格：内功 30 级（金丹十层）且修为条满（「金丹圆满」）。
 * 派生判定，**不落 state**；外功（炼体）不参与。
 */
export const isTribulationEligibleOf = (player = {}) => {
  const level = Math.floor(num(player?.level, 0))
  const max = num(player?.maxCultivation, 0)
  const current = num(player?.cultivation, 0)
  return level >= TRIBULATION_TUNING.eligibleLevel && max > 0 && current >= max
}

// ======================= 阵容 =======================

/**
 * 默认阵容（整备弹窗初值）：
 *   · 子嗣 = 可出战候选（`adultCandidatesOf` / `canFight`）按 `buildOffspringUnit` 含装备战力降序取前 13；
 *     同战力按 id 升序（确定性）
 *   · 本命灵兽 = 本命同源（`petSameSeriesOf`）优先，同档按 `combatPowerOf(petPanelOf(pet))` 降序取第 1；
 *     无灵兽 → `petId: null`（空位）；玩家不可改选（仪式感，见定稿 §2.1）
 *
 * @param {{ offspringList?: any[], nowSeconds?: number, fateSeries?: string[], pets?: any[] }} input
 * @returns {{ offspringIds: string[], petId: string | null }}
 */
export const defaultPartyOf = ({ offspringList = [], nowSeconds = 0, fateSeries = [], pets = [] } = {}) => {
  const candidates = adultCandidatesOf(offspringList, nowSeconds)
  const ranked = []
  for (const child of candidates) {
    const unit = buildOffspringUnit(child, { nowSeconds })
    if (!unit) continue
    ranked.push({ id: String(child.id), power: combatPowerOf(unit) })
  }
  ranked.sort((a, b) => b.power - a.power || a.id.localeCompare(b.id))
  const offspringIds = ranked.slice(0, TRIBULATION_TUNING.maxOffspring).map(row => row.id)

  const petRanked = (Array.isArray(pets) ? pets : [])
    .filter(pet => pet && pet.id != null)
    .map(pet => ({
      id: String(pet.id),
      same: petSameSeriesOf(pet, fateSeries) ? 1 : 0,
      power: combatPowerOf(petPanelOf(pet))
    }))
    .sort((a, b) => b.same - a.same || b.power - a.power || a.id.localeCompare(b.id))

  return { offspringIds, petId: petRanked.length ? petRanked[0].id : null }
}

/**
 * 改选归一化：去重 → 剔非法 id → 裁到 13 名（保留玩家给定次序：先勾的排前面）→ 可少选（空数组合法）。
 *
 * @param {{ offspringIds?: string[], petId?: string | null } | string[]} party
 * @param {string[] | { id?: string }[]} candidates 可出战子嗣（`adultCandidatesOf` 的 id 列表）
 * @param {string[] | null} [petIds] 可选：合法灵兽 id；给了才校验 petId
 * @returns {{ offspringIds: string[], petId: string | null }}
 */
export const normalizePartyOf = (party, candidates = [], petIds = null) => {
  const allowed = new Set(
    (Array.isArray(candidates) ? candidates : [])
      .map(c => (typeof c === 'string' ? c : c?.id))
      .filter(id => id != null && String(id) !== '')
      .map(String)
  )
  const rawIds = Array.isArray(party) ? party : party?.offspringIds
  const seen = new Set()
  const offspringIds = []
  for (const id of Array.isArray(rawIds) ? rawIds : []) {
    const key = id == null ? '' : String(id)
    if (!key || seen.has(key) || !allowed.has(key)) continue
    seen.add(key)
    offspringIds.push(key)
    if (offspringIds.length >= TRIBULATION_TUNING.maxOffspring) break
  }
  let petId = null
  if (!Array.isArray(party) && party && party.petId != null && String(party.petId) !== '') {
    const key = String(party.petId)
    if (!Array.isArray(petIds) || petIds.map(String).includes(key)) petId = key
  }
  return { offspringIds, petId }
}

// ======================= 三才幡阵职位标签（纯叙事，零数值） =======================

/** 子嗣岗按战力降序：第 1~9 强对应阵佐 ~ 大盾佐；第 10 强起全归游击将（与整备弹窗十一岗同序） */
export const BANNER_ROLE_TITLES = Object.freeze([
  '阵佐',
  '天幡将',
  '地幡将',
  '人幡将',
  '大盾将',
  '天幡佐',
  '地幡佐',
  '人幡佐',
  '大盾佐'
])
export const BANNER_GANG_TITLE = '阵将'
export const BANNER_PET_TITLE = '本命灵兽'
export const BANNER_REST_TITLE = '游击将'

/**
 * 战报 / 回放阵容卡职位标签（只读派生，**零数值加成**）：
 *   · 桂冈 → 阵将；本命灵兽 → 本命灵兽（单列不计岗）；
 *   · 子嗣按 `partySnapshot` 内 `power` 降序（同战力按 uid 升序）分岗，口径同整备弹窗。
 *
 * @param {{ uid?: string, kind?: string, power?: number }[]} partySnapshot
 * @returns {Record<string, string>} uid → 职位标签
 */
export const bannerRoleLabelsOf = (partySnapshot = []) => {
  const list = Array.isArray(partySnapshot) ? partySnapshot : []
  const labels = {}
  for (const unit of list) {
    const uid = String(unit?.uid ?? '')
    const kind = unit?.kind || 'offspring'
    if (kind === 'gang') labels[uid] = BANNER_GANG_TITLE
    else if (kind === 'pet') labels[uid] = BANNER_PET_TITLE
  }
  const ranked = list
    .filter(unit => (unit?.kind || 'offspring') === 'offspring')
    .map(unit => ({ uid: String(unit?.uid ?? ''), power: Number(unit?.power) || 0 }))
    .sort((a, b) => b.power - a.power || a.uid.localeCompare(b.uid))
  ranked.forEach((row, index) => {
    labels[row.uid] = BANNER_ROLE_TITLES[index] || BANNER_REST_TITLE
  })
  return labels
}

// ======================= 补给（独立挑选，实扣库存） =======================

/**
 * 同阶内优先攻击类（伤害竞速最优），其余保持 `sortConsumableStock` 同源次序。
 * 例：三阶符箓 = 天风速符(速) / 破天符(攻 35%) / 镇魔符(削敌) → 取破天符。
 */
const pickBestOfKind = entries => {
  if (!entries.length) return null
  const sorted = sortConsumableStock(entries)
  const topTier = Number(sorted[0].tier) || 0
  const tierGroup = sorted.filter(e => (Number(e.tier) || 0) === topTier)
  return tierGroup.find(e => e?.effect?.type === 'attack') || tierGroup[0]
}

/**
 * 「最强补给」独立挑选（拍板 5g：不受秘境 `consumableSetup` 开关 / 排序影响）：
 *   · 阵法 / 符箓 / 丹药：各类按「阶降序 → 同阶优先攻击类 → 配方表序」取 1 份
 *   · 回血丹：按阶降序累加，总粒数封顶 `healCap`（默认 30 回合 × 14 人 = 420；不够就全带）
 *   · 某类为空 → 该类数组为空（不判败）；一件都用不到不算
 *
 * 返回形状与 `normalizeConsumableStockOf` 同形（`{ potion, talisman, array, heal }`），
 * 每条 `count` = **本战带上的数量**（阵 / 符 / 丹固定 1，回血丹 = 实际带上粒数）。
 */
export const bestSuppliesOf = (items = [], { healCap = MAX_HEAL_PILLS } = {}) => {
  const groups = { potion: [], talisman: [], array: [], heal: [] }
  for (const item of Array.isArray(items) ? items : []) {
    if (!item) continue
    const isHeal = item?.effect?.type === 'recover'
    const kind = isHeal ? null : consumableKindOf(item)
    if (!isHeal && !kind) continue
    const baseId = String(item?.baseId || item?.id || '')
    if (!baseId) continue
    const count = unitsOf(item)
    if (count <= 0) continue
    const entry = {
      itemId: item.id,
      baseId,
      name: item.name || '',
      tier: Number(item.tier) || 1,
      kind: isHeal ? 'heal' : kind,
      effect: item.effect ? { ...item.effect } : null,
      count
    }
    if (isHeal) groups.heal.push(entry)
    else groups[kind].push(entry)
  }
  const out = { potion: [], talisman: [], array: [], heal: [] }
  for (const kind of ['array', 'potion', 'talisman']) {
    const best = pickBestOfKind(groups[kind])
    if (best) out[kind] = [{ ...best, count: 1 }]
  }
  let remain = Math.max(Math.floor(num(healCap, 0)), 0)
  for (const entry of sortConsumableStock(groups.heal)) {
    if (remain <= 0) break
    const take = Math.min(entry.count, remain)
    if (take <= 0) continue
    out.heal.push({ ...entry, count: take })
    remain -= take
  }
  return out
}

// ======================= Boss / 招式表 =======================

/** 天劫 Boss：单目标单位（`uid:'tribulation:boss'`、`source:'enemy'`）；**不进任何敌人池** */
export const buildTribulationBossOf = (bossTuning = TRIBULATION_TUNING.boss) => {
  const t = bossTuning || TRIBULATION_TUNING.boss
  return makeUnit({
    uid: 'tribulation:boss',
    source: 'enemy',
    refId: 'tribulation:boss',
    name: '天劫',
    level: 30,
    realm: '天劫',
    stats: {
      health: num(t.health, TRIBULATION_TUNING.boss.health),
      maxHealth: num(t.health, TRIBULATION_TUNING.boss.health),
      damage: num(t.damage, TRIBULATION_TUNING.boss.damage),
      defense: Math.max(num(t.defense, 0), 0),
      speed: Math.max(num(t.speed, 0), 0),
      critRate: 0,
      dodgeRate: 0,
      critResist: 0,
      comboResist: 0,
      dodgeResist: 0,
      stunResist: Math.max(num(t.stunResist, 0), 0)
    }
  })
}

/**
 * 交 `simulateBattle` 的 `bossPattern`（可选入参；默认 null 时旧路径逐字节不变）。
 * `healPills` = 回血丹状态（`{ stock, thresholdPct, ratioBonus, spent }`）；无回血丹则不传。
 */
export const buildTribulationPatternOf = ({ tuning = TRIBULATION_TUNING, healPills = null } = {}) => {
  const t = tuning || TRIBULATION_TUNING
  return {
    moves: ['sky', 'earth', 'human'],
    sky: { mult: num(t.sky?.mult, TRIBULATION_TUNING.sky.mult) },
    earth: { mult: num(t.earth?.mult, TRIBULATION_TUNING.earth.mult) },
    human: {
      mult: num(t.human?.mult, TRIBULATION_TUNING.human.mult),
      count: Math.max(Math.floor(num(t.human?.count, TRIBULATION_TUNING.human.count)), 1),
      stunChance: clamp(num(t.human?.stunChance, TRIBULATION_TUNING.human.stunChance), 0, 1)
    },
    bolt: { mult: num(t.bolt?.mult, TRIBULATION_TUNING.bolt.mult) },
    lordDamageMult: num(t.lordDamageMult, TRIBULATION_TUNING.lordDamageMult),
    ...(healPills ? { healPills } : {})
  }
}

// ======================= 一场渡劫战 =======================

/**
 * 战报摘要（由战斗帧与单位状态整理，**不含帧**；存进 `endgame.report`）。
 *
 * @returns {{ outcome:'victory'|'defeat', rounds:number, totalDamageDealt:number,
 *   deaths:{refId:string,name:string,killerName:string|null}[],
 *   bossRemainingHp:number, bossMaxHp:number }}
 */
export const reportOf = ({
  frames = [],
  allies = [],
  boss = null,
  outcome = 'defeat',
  rounds = 0,
  deaths = []
} = {}) => {
  const allyUids = new Set((allies || []).map(u => String(u?.uid ?? '')))
  let totalDamageDealt = 0
  for (const f of Array.isArray(frames) ? frames : []) {
    if (!f || f.type !== 'attack' || f.move || f.dodged) continue
    if (!allyUids.has(String(f.attacker ?? ''))) continue
    totalDamageDealt += Math.max(num(f.damage, 0), 0)
  }
  const bossMaxHp = Math.max(Math.floor(num(boss?.stats?.maxHealth, 0)), 0)
  const bossRemainingHp = clamp(Math.floor(num(boss?.currentHealth, bossMaxHp)), 0, bossMaxHp || Infinity)
  return {
    outcome: outcome === 'victory' ? 'victory' : 'defeat',
    rounds: Math.max(Math.floor(num(rounds, 0)), 0),
    totalDamageDealt: Math.round(totalDamageDealt),
    deaths: (Array.isArray(deaths) ? deaths : []).map(d => ({
      refId: String(d?.refId ?? ''),
      name: String(d?.name ?? ''),
      killerName: d?.killerName != null ? String(d.killerName) : null
    })),
    bossRemainingHp,
    bossMaxHp
  }
}

/**
 * 跑一场渡劫战（整备完的输入 → 战斗结果；**不改入参**，内部 clone 我方单位）。
 *
 * 口径：
 *   · 我方 = 桂冈（`buildPlayerUnit(playerSnapshot)`）+ 上阵子嗣单位 + 本命猪单位
 *   · Boss = `buildTribulationBossOf`（单血条单目标）
 *   · 补给 = `bestSuppliesOf` 的库存视图（阵 / 符 / 丹各吃 1 份、回血丹每回合末按阈值自动服）；
 *     阵 / 符 / 丹对**我方**走 `applyConsumableEffectsOf`，对**Boss**走 `applyEnemyConsumableEffectsOf`
 *     （与秘境 `runSegment` 同一条效果表）；实扣台账进 `spent`（`{ itemId, baseId, name, tier, kind, count }`）
 *   · `autoRetreatPct: 0`（死战）、`permadeath: true`、`maxRounds: 30`（超时判负）⇒ `outcome` 只可能 `victory` / `defeat`
 *   · `healOptions.thresholdPct` / `healOptions.ratioBonus`：桂冈「回血丹阈值 / 回复量」词条加成后的值
 *     （缺省 = `healPillThresholdOf(0)` / 0；与秘境同一套词条通道）
 *
 * @returns {{ frames: object[], outcome:'victory'|'defeat', rounds:number, deaths:object[],
 *   report:object, spent:{itemId:string,baseId:string,name:string,tier:number,kind:string,count:number}[] }}
 */
export const planTribulationBattleOf = ({
  playerSnapshot = {},
  offspringUnits = [],
  petUnit = null,
  consumables = null,
  healOptions = null,
  rng = Math.random,
  tuning = TRIBULATION_TUNING
} = {}) => {
  const t = tuning || TRIBULATION_TUNING
  const allies = [buildPlayerUnit(playerSnapshot)]
  for (const unit of Array.isArray(offspringUnits) ? offspringUnits : []) {
    if (unit) allies.push(cloneUnit(unit))
  }
  if (petUnit) allies.push(cloneUnit(petUnit))

  const boss = buildTribulationBossOf(t.boss || TRIBULATION_TUNING.boss)
  const stock = normalizeConsumableStockOf(consumables || {})
  const spent = []
  const effects = []
  for (const kind of ['array', 'potion', 'talisman']) {
    const entry = (stock[kind] || []).find(e => num(e.remaining, 0) > 0)
    if (!entry) continue
    entry.remaining -= 1
    if (entry.effect) effects.push(entry.effect)
    spent.push({
      itemId: entry.itemId,
      baseId: entry.baseId,
      name: entry.name,
      tier: entry.tier,
      kind,
      count: 1
    })
  }
  if (effects.length) {
    applyConsumableEffectsOf(allies, effects)
    applyEnemyConsumableEffectsOf(boss, effects)
  }

  const healStock = (stock.heal || []).filter(e => num(e.remaining, 0) > 0)
  const healPills = healStock.length
    ? {
        stock: healStock,
        thresholdPct: clamp(
          num(healOptions?.thresholdPct, healPillThresholdOf(0)),
          0,
          0.95
        ),
        ratioBonus: clamp(num(healOptions?.ratioBonus, 0), 0, 0.15),
        spent: []
      }
    : null

  const res = simulateBattle(
    {
      allies,
      enemies: [boss],
      autoRetreatPct: 0,
      permadeath: true,
      maxRounds: Math.max(Math.floor(num(t.maxRounds, TRIBULATION_TUNING.maxRounds)), 1),
      bossPattern: buildTribulationPatternOf({ tuning: t, healPills })
    },
    rng
  )

  if (healPills) {
    const byItem = new Map(spent.map(e => [e.itemId, e]))
    for (const entry of healPills.spent) {
      const at = byItem.get(entry.itemId)
      if (at) at.count += num(entry.count, 0)
      else {
        const fresh = {
          itemId: entry.itemId,
          baseId: entry.baseId,
          name: entry.name,
          tier: entry.tier,
          kind: 'heal',
          count: num(entry.count, 0)
        }
        byItem.set(entry.itemId, fresh)
        spent.push(fresh)
      }
    }
  }

  const outcome = res.outcome === 'victory' ? 'victory' : 'defeat'
  return {
    frames: res.frames,
    outcome,
    rounds: res.rounds,
    deaths: res.deaths || [],
    report: reportOf({
      frames: res.frames,
      allies,
      boss,
      outcome,
      rounds: res.rounds,
      deaths: res.deaths
    }),
    spent
  }
}

// ======================= 合击摘要帧（回放，拍板 #2） =======================

const MOVE_NAMES = {
  sky: '【天式 · 雷云覆顶】',
  earth: '【地式 · 劫火灼身】',
  human: '【人式 · 心魔乱神】',
  bolt: '【劫雷 · 追魂灭顶】'
}

/**
 * 把原始战斗帧压成「合击摘要帧」（回放用；帧间隔沿用 420ms）：
 *   · 每回合我方全部出手合并为 1 帧 `tribulationAllyStrike`（保留每击明细 + 回血丹 + 本回合我方阵亡）
 *   · 每回合 Boss 的三式合并为 1 帧 `tribulationBossMove`；**回合末劈并入该回合 Boss 帧的 `bolt` 字段**
 *   · 末帧保留 `victory` / `defeat` / `retreat`
 *   · 顶层帧数：正常一轮 2 帧（我方合击 + Boss 招式）；30 回合最坏 ≈ 61 帧 ≈ 25.6 秒 ≤ 60 秒
 *
 * 帧形状（定稿 §3.2）：
 *   `{ type:'tribulationAllyStrike', round, totalDamage, hits:[{ attacker, attackerName, target, targetName,
 *      damage, crit, combo, lethal }], heals:[{ target, targetName, heal, hp }], deaths:[{ uid, name }], text }`
 *   `{ type:'tribulationBossMove', round, move:'sky'|'earth'|'human'|null, hits:[{ target, targetName, damage,
 *      lethal, hp, stun? }], bolt:{ target, targetName, damage, lethal, hp }|null, totalDamage, text }`
 */
export const compactFramesOf = (frames = []) => {
  const byRound = new Map()
  const slotOf = round => {
    const key = Math.floor(num(round, 0))
    if (!byRound.has(key)) {
      byRound.set(key, { round: key, ally: [], boss: [], heal: [], bolt: null })
    }
    return byRound.get(key)
  }
  let final = null
  for (const f of Array.isArray(frames) ? frames : []) {
    if (!f) continue
    if (f.type === 'victory' || f.type === 'defeat' || f.type === 'retreat') {
      final = { ...f }
      continue
    }
    const slot = slotOf(f.round)
    if (f.type === 'attack' && f.move === 'bolt') slot.bolt = f
    else if (f.type === 'attack' && f.move) slot.boss.push(f)
    else if (f.type === 'attack') slot.ally.push(f)
    else if (f.type === 'heal') slot.heal.push(f)
  }

  const out = []
  for (const slot of [...byRound.values()].sort((a, b) => a.round - b.round)) {
    const hits = slot.ally.map(f => ({
      attacker: f.attacker,
      attackerName: f.attackerName || '',
      target: f.target,
      targetName: f.targetName || '',
      damage: Math.max(num(f.damage, 0), 0),
      crit: !!f.crit,
      combo: !!f.combo,
      lethal: !!f.lethal
    }))
    const heals = slot.heal.map(f => ({
      target: f.target,
      targetName: f.targetName || '',
      heal: Math.max(num(f.heal, 0), 0),
      hp: Math.max(num(f.hp, 0), 0)
    }))
    const deaths = [...slot.boss, ...(slot.bolt ? [slot.bolt] : [])]
      .filter(f => f.lethal)
      .map(f => ({ uid: f.target, name: f.targetName || '' }))

    if (hits.length || heals.length) {
      const totalDamage = hits.reduce((sum, h) => sum + h.damage, 0)
      out.push({
        type: 'tribulationAllyStrike',
        round: slot.round,
        totalDamage: Math.round(totalDamage),
        hits,
        heals,
        deaths,
        text: `我方合击，造成 ${Math.round(totalDamage)} 点伤害${heals.length ? `；回血丹 ${heals.length} 粒` : ''}`
      })
    }

    if (slot.boss.length || slot.bolt) {
      const move = slot.boss[0]?.move || null
      const bHits = slot.boss.map(f => ({
        target: f.target,
        targetName: f.targetName || '',
        damage: Math.max(num(f.damage, 0), 0),
        lethal: !!f.lethal,
        hp: Math.max(num(f.hp, 0), 0),
        ...(f.stun ? { stun: true } : {})
      }))
      const bolt = slot.bolt
        ? {
            target: slot.bolt.target,
            targetName: slot.bolt.targetName || '',
            damage: Math.max(num(slot.bolt.damage, 0), 0),
            lethal: !!slot.bolt.lethal,
            hp: Math.max(num(slot.bolt.hp, 0), 0)
          }
        : null
      const totalDamage = bHits.reduce((sum, h) => sum + h.damage, 0) + (bolt ? bolt.damage : 0)
      out.push({
        type: 'tribulationBossMove',
        round: slot.round,
        move,
        hits: bHits,
        bolt,
        totalDamage: Math.round(totalDamage),
        text: `${move ? `天劫施展${MOVE_NAMES[move] || move}` : '天劫'}${bolt ? `，回合末${MOVE_NAMES.bolt}` : ''}（${Math.round(totalDamage)} 点伤害）`
      })
    }
  }
  if (final) out.push(final)
  return out
}

// ======================= 准备度综合评分（拍板 #1 = B） =======================

/**
 * 单单位「有效输出 × 有效生存」的几何平均（量纲对齐 `combatPowerOf` 的平方根）：
 *   有效攻击 = damage × (1 + combatBoost) × (1 + finalDamageBoost)
 *              × (1 + min(1, critRate×(1+combatBoost)) × (0.5 + critDamageBoost))
 *              × (1 + min(1, comboRate) × 0.3)          —— 对齐 `resolveAttack` 的期望增伤
 *   有效生命 = health × (1 + defense×(1+combatBoost)/100) × 1/(1 − dodgeRate)
 *              × 1/(1 − min(vampireRate×0.2, 0.5)) × 1/(1 − finalDamageReduce) × 1/(1 − stunRate)
 *   score    = sqrt(有效攻击 × 有效生命)
 * 口径（2026-12-25 段 1 冻结）：
 *   · 速度不进评分（与 `combatPowerOf` 同口径）；`counterRate` 不进评分（`simulateBattle` 未实现反击）
 *   · 缩放 `damage` 与 `health` 同倍率时评分同倍率变化 → 准备度可直接用 k 构造
 */
export const unitPowerScoreOf = unit => {
  const s = unit?.stats || unit || {}
  const cb = Math.max(num(s.combatBoost), 0)
  const critRate = clamp(num(s.critRate) * (1 + cb), 0, 1)
  const critBoost = Math.max(num(s.critDamageBoost), 0)
  const comboRate = clamp(num(s.comboRate), 0, 1)
  const dodge = clamp(num(s.dodgeRate), 0, 0.99)
  const vampire = clamp(num(s.vampireRate) * 0.2, 0, 0.5)
  const fdr = clamp(num(s.finalDamageReduce), 0, 0.99)
  const stun = clamp(num(s.stunRate), 0, 0.9)
  const effAtk =
    num(s.damage, num(s.attack)) *
    (1 + cb) *
    (1 + Math.max(num(s.finalDamageBoost), 0)) *
    (1 + critRate * (0.5 + critBoost)) *
    (1 + comboRate * 0.3)
  const effHp =
    num(s.health, num(s.maxHealth)) *
    (1 + (Math.max(num(s.defense), 0) * (1 + cb)) / 100) *
    (1 / (1 - dodge)) *
    (1 / (1 - vampire)) *
    (1 / (1 - fdr)) *
    (1 / (1 - stun))
  return Math.sqrt(Math.max(effAtk, 0) * Math.max(effHp, 0))
}

/**
 * 一队「参战态」综合评分（准备度 = 本函数值 ÷ 顶配值；**不展示给玩家**）：
 *   · `supplies` = 参战补给的效果表（阵 / 符 / 丹的 `effect` 对象数组，按 `applyConsumableEffectsOf` 吃 buff，不污染入参）
 *   · `healPills` = 是否带足回血丹（× `HEAL_PILL_SCORE_FACTOR` = 1.25）
 * 准备度 p 的构造（damage / health 同乘 p）下评分同乘 p。
 */
export const tribulationPowerScoreOf = (units = [], { supplies = [], healPills = false } = {}) => {
  let list = Array.isArray(units) ? units : []
  const effects = (Array.isArray(supplies) ? supplies : []).filter(e => e && typeof e === 'object')
  if (effects.length) {
    list = list.map(u => cloneUnit(u))
    applyConsumableEffectsOf(list, effects)
  }
  let base = 0
  for (const u of list) base += unitPowerScoreOf(u)
  return base * (healPills ? HEAL_PILL_SCORE_FACTOR : 1)
}

// ======================= 结局状态（段 3 落 store / persistence 用） =======================

const emptyEndgameReportOf = () => ({
  outcome: null,
  rounds: 0,
  totalDamageDealt: 0,
  deaths: [],
  bossRemainingHp: 0,
  bossMaxHp: 0
})

const normalizeReportDeathsOf = list =>
  (Array.isArray(list) ? list : [])
    .filter(d => d && typeof d === 'object')
    .map(d => ({
      refId: String(d.refId ?? ''),
      name: String(d.name ?? ''),
      killerName: d.killerName != null ? String(d.killerName) : null
    }))

const normalizeEndgameReportOf = raw => {
  const base = emptyEndgameReportOf()
  if (!raw || typeof raw !== 'object') return base
  return {
    outcome: raw.outcome === 'victory' || raw.outcome === 'defeat' ? raw.outcome : null,
    rounds: Math.max(Math.floor(num(raw.rounds, 0)), 0),
    totalDamageDealt: Math.max(num(raw.totalDamageDealt, 0), 0),
    deaths: normalizeReportDeathsOf(raw.deaths),
    bossRemainingHp: Math.max(Math.floor(num(raw.bossRemainingHp, 0)), 0),
    bossMaxHp: Math.max(Math.floor(num(raw.bossMaxHp, 0)), 0)
  }
}

const nonNegOf = v => Math.max(num(v, 0), 0)

/** 结局状态默认形状（`endgame` 存档字段；老档缺字段靠 deepMerge 补这一份） */
export const emptyEndgameStateOf = () => ({
  /** `null` = 未渡劫 · `'victory'` = 胜（元婴，可继续挂机）· `'defeat'` = 败（终局锁定） */
  result: null,
  /** 首次资格文案弹窗已弹过（老档补齐后首次满足也会补弹一次） */
  promptSeen: false,
  /** 结局时刻（游戏内时钟秒；总结页仙龄 / 天数用） */
  endedAtGameSeconds: 0,
  /** 结局时刻（现实时间戳 ms；仅记录，不展示） */
  endedAtRealMs: 0,
  /** 上阵名单引用：`{ offspringIds, petId }` */
  party: { offspringIds: [], petId: null },
  /** 阵容快照（只读回看用；每条独立对象） */
  partySnapshot: [],
  /** 阵亡名单：`[{ refId, name, killerName }]` */
  deaths: [],
  /** 战报摘要（`reportOf` 的产物） */
  report: emptyEndgameReportOf()
})

/**
 * 结局状态归一化（读档 / 持久化用）：脏值收敛、缺省补默认、去重 / 裁到 13、不信任外部结构。
 * 未知 `result` → `null`（宁可不锁也不误锁）；负数时间 → 0。
 */
export const normalizeEndgameStateOf = raw => {
  const base = emptyEndgameStateOf()
  if (!raw || typeof raw !== 'object') return base
  const result = raw.result === 'victory' || raw.result === 'defeat' ? raw.result : null

  const partyRaw = raw.party && typeof raw.party === 'object' ? raw.party : {}
  const seen = new Set()
  const offspringIds = []
  for (const id of Array.isArray(partyRaw.offspringIds) ? partyRaw.offspringIds : []) {
    const key = id == null ? '' : String(id)
    if (!key || seen.has(key)) continue
    seen.add(key)
    offspringIds.push(key)
    if (offspringIds.length >= TRIBULATION_TUNING.maxOffspring) break
  }
  const petId =
    partyRaw.petId == null || String(partyRaw.petId) === '' ? null : String(partyRaw.petId)

  const partySnapshot = (Array.isArray(raw.partySnapshot) ? raw.partySnapshot : [])
    .filter(e => e && typeof e === 'object')
    .map(e => ({ ...e }))

  return {
    result,
    promptSeen: !!raw.promptSeen,
    endedAtGameSeconds: nonNegOf(raw.endedAtGameSeconds),
    endedAtRealMs: nonNegOf(raw.endedAtRealMs),
    party: { offspringIds, petId },
    partySnapshot,
    deaths: normalizeReportDeathsOf(raw.deaths),
    report: normalizeEndgameReportOf(raw.report)
  }
}

// ======================= 人生里程碑（总结页只读回顾） =======================

const REALM_MILESTONES = [
  { key: 'realm_foundation', label: '突破筑基', level: 11 },
  { key: 'realm_core', label: '突破金丹', level: 21 },
  { key: 'realm_core_peak', label: '金丹圆满', level: 30 }
]

/**
 * 人生里程碑（只读整理；有则显示）：
 *   · 首位子嗣 / 首位灵根子嗣（按 `birthTime` 最早）
 *   · 突破门槛（筑基 / 金丹 / 金丹圆满，按当前 level）
 *   · 门内职位（`faction.contributionTotal` → `rankOfContributionTotal`）
 *
 * @returns {{ key:string, label:string, detail:string }[]}
 */
export const milestonesOf = (playerLike = {}) => {
  const player = playerLike || {}
  const list = Array.isArray(player?.offspring?.list)
    ? player.offspring.list.filter(Boolean)
    : []
  const byBirth = list.slice().sort((a, b) => num(a.birthTime, 0) - num(b.birthTime, 0))
  // 存档只记子嗣出生时间与时钟 / 结局时刻，不单独记录境界与门职的达成时刻。
  // 子嗣类给准确出生日期（dateExact: true）；其余给「截至结局」的游戏内日期（dateExact: false）。
  const asOf = num(player.endgame?.endedAtGameSeconds, 0) || num(player.clockGameTime, 0)
  const out = []
  if (byBirth.length) {
    out.push({
      key: 'first_child',
      label: '首位子嗣',
      detail: String(byBirth[0].name ?? ''),
      dateGameSeconds: num(byBirth[0].birthTime, 0),
      dateExact: true
    })
    const rooted = byBirth.find(c => c.hasRoot)
    if (rooted) {
      out.push({
        key: 'first_root_child',
        label: '首位灵根子嗣',
        detail: String(rooted.name ?? ''),
        dateGameSeconds: num(rooted.birthTime, 0),
        dateExact: true
      })
    }
  }
  const level = Math.max(Math.floor(num(player.level, 0)), 0)
  for (const m of REALM_MILESTONES) {
    if (level >= m.level) {
      out.push({
        key: m.key,
        label: m.label,
        detail: '已达成',
        dateGameSeconds: asOf,
        dateExact: false
      })
    }
  }
  if (player.faction && typeof player.faction === 'object') {
    const rank = rankOfContributionTotal(num(player.faction.contributionTotal, 0))
    out.push({
      key: 'faction_rank',
      label: '门内职位',
      detail: rank.name,
      dateGameSeconds: asOf,
      dateExact: false
    })
  }
  return out
}
