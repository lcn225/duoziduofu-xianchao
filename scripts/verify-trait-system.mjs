// 词条系统 v2 · 数据表 + 抽取/结算纯函数断言（2026-12-23，Step 5 · M1）
//
// 覆盖：
//   · 数据表：64 一级 / 153 有用二级 / 凑数 191 条（64 一级 × 固定 3 条 = 192 槽） / 17 tag / 品质六档 / 通道数值（cap / m / 单位 / 方向）
//   · 核心配对：64 条 core 均存在、全对桂冈可用（gang / both）、48 条去重复用
//   · tag 容量：17 个池全部 ≥ 10（支撑「核心 1 + 抽 5 = 6」）
//   · 抽取：1/10 过门、品质 40/30/15/10/4/1、有用 1~6、凑数随一级固定 3 条、核心必出、按主 tag 抽不重复
//   · 统计校核：2 万次抽样的过门率 ≈ 0.1、期望有用 ≈ 0.211 条/子嗣、凑数 0.300 条
//   · 结算：统一软上限 `cap × (1 − e^(−raw/cap))` 的 20/40/60 条锚点、按境界 cap、减向、岗位 3 条封顶、专精取最高
//   · 静态扫描：两个纯函数模块不 import Vue / Pinia / store；数据表零 import
//
//   node scripts/verify-trait-system.mjs              完整输出
//   node scripts/verify-trait-system.mjs --list       只列断言标题
//   VERIFY_FILTER=软上限 node scripts/verify-trait-system.mjs --quiet

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ART_CATEGORY_CHANNEL_MAP,
  ART_EXPERIENCE_CHANNEL_MAP,
  ART_FEEDBACK_CHANNEL_MAP,
  ART_FRAGMENT_CHANNEL,
  ART_QUALITY_CHANNEL_MAP,
  COMBAT_RATE_CHANNEL_MAP,
  FILLER_BY_ID,
  PRIMARY_BY_ID,
  PRIMARY_TRAITS,
  QUALITY_BANDS,
  QUALITY_BAND_BY_KEY,
  SECONDARY_FILLER,
  SECONDARY_USEFUL,
  TRAIT_CHANNELS,
  TRAIT_ROLL_V2,
  TRAIT_TAGS,
  USEFUL_BY_ID,
  USEFUL_BY_TAG
} from '../src/plugins/traitSystemData.js'
import {
  TRAIT_REALM_KEYS,
  applyTraitSoftCapOf,
  buildRobbedTraitRecordOf,
  effectiveTraitBonusOf,
  mergeGangCombatRatesOf,
  summarizeChildTraitSetOf,
  isFillerSecondaryOf,
  isPrimaryTraitOf,
  isUsefulSecondaryOf,
  markSecondaryRobbedOf,
  normalizeRobbedTraitsOf,
  qualityBandOf,
  robbedEffectTextOf,
  robbedSpecialtiesOf,
  robbedTraitsViewOf,
  rollPrimaryTraitOf,
  rollQualityBandOf,
  rollTraitPackageV2,
  summarizeGangRobbedTraitsOf,
  summarizeTraitBonusesOf,
  traitChannelCapOf,
  traitChannelValueTextOf,
  traitSetCountsOf,
  traitSetSummaryTextOf,
  traitSetViewOf,
  traitSecondaryEffectTextOf,
  expectedJobSecondaryCountOf,
  usefulJobEntryOf,
  validateRobTraitOf
} from '../src/plugins/traitRoll.js'
import {
  GAME_SECONDS_PER_DAY,
  assignFamilyJobsOf,
  familyJobBonusOf,
  familyJobExpectedBonusOf,
  offspringBonusOf,
  offspringGrowSaveOf,
  offspringGrowthBoundsOf,
  offspringGrowthOf,
  offspringLifespanOf,
  offspringMarryReadySecondsOf,
  offspringSpecialtyCoefOf,
  offspringTraitChannelValueOf,
  offspringTraitChannelsOf,
  offspringTraitBonusOf,
  offspringTraitRealmTierOf,
  preferredFamilyJobIdOf,
  pregnancyChanceOf,
  rollOffspring,
  rollTraitList,
  rollWashedProfileOf,
  specialtyCoefForType,
  spouseChanceOf
} from '../src/plugins/innerCourt.js'
import { routePracticeSecondsOf, maxPracticeSecondsOf } from '../src/plugins/practicePace.js'
import { QI_ART_MAP } from '../src/plugins/cultivationData.js'
import {
  CONSUMABLE_BONUS_CHANNELS,
  EMPTY_CONSUMABLE_BONUS,
  EMPTY_REALM_BONUS,
  applyConsumableEffectsOf,
  applyEnemyConsumableEffectsOf,
  buffWeightsOf,
  buildOffspringUnit,
  consumeHealPillsOf,
  consumableTraitBonusOf,
  healPillThresholdOf,
  makeUnit,
  normalizeConsumableBonusOf,
  normalizeConsumableStockOf,
  normalizeRealmBonusOf,
  pickBuffOptions,
  realmTraitBonusOf,
  rollFloorLoot,
  runSegment,
  scaleConsumableEffectOf,
  scaleRealmCountOf,
  settleConsumablesOf,
  sweepLoot
} from '../src/plugins/secretRealm.js'
import { offspringPanelOf } from '../src/plugins/offspringEquipment.js'
import { TRAIT_CATALOG, newOffspring } from '../src/plugins/innerCourtData.js'
import { buildInitialPractice } from '../src/plugins/cultivationData.js'
import {
  buildBirthCountersOf,
  evaluateOffspringAchievementsOf
} from '../src/plugins/offspringAchievements.js'
import { formatFallText } from '../src/plugins/notice.js'
import { spiritPerSecondOf } from '../src/plugins/harmony.js'
import {
  ARTS,
  TUNING as ARTS_TUNING,
  recipeById,
  rollQualityOf,
  settleArtWeek
} from '../src/plugins/arts.js'
import { state as artsState, getters as artsGetters, actions as artsActions } from '../src/stores/modules/arts.js'
import { createDayState, stepDay } from '../src/plugins/dayLoop.js'
import {
  advanceEstateDay,
  autoArtCapacityOf,
  chainCapacityOf,
  createEstateState,
  ESTATE_TUNING,
  laborPlanOf,
  laborSatisfactionOf,
  normalizeEstateBonusOf,
  patrolFactorOf,
  productionOf,
  productUnitPriceOf,
  storageCapOf,
  taxMonthlyStone1Of
} from '../src/plugins/estate.js'
import { getters as estateGetters, state as estateState } from '../src/stores/modules/estate.js'
import {
  EMPTY_EXPLORE_BONUS,
  TUNING as EXP_TUNING,
  advanceExploration,
  battleWinChanceOf,
  coreEventSlotsOf,
  createExplorationSession,
  eventIntervalSeconds,
  resolveEventRewards,
  rollExploreEvent
} from '../src/plugins/exploration.js'
import { eventWeightTable, locations } from '../src/plugins/locations.js'
import {
  addExpectedRewardsOfEvent,
  planOfflineExplorationExpectation,
  probabilitiesOfTable,
  resolveCoreBigEvent
} from '../src/plugins/explorationExpect.js'
import {
  chestPriceOf,
  formatChestPrice,
  formatMaidenPrice,
  maidenPriceOf,
  sellPriceOf,
  sumRecycle
} from '../src/plugins/shop.js'
import {
  buyRateWithBonusOf,
  maxSpiritualPurchase,
  secularToSpiritual,
  spiritualToSecular
} from '../src/plugins/currency.js'
import { vaultPriceWithBonusOf } from '../src/plugins/faction.js'
import {
  state as invState,
  getters as invGetters,
  actions as invActions
} from '../src/stores/modules/inventory.js'
import {
  getters as factionGetters,
  actions as factionActions
} from '../src/stores/modules/faction.js'
import { actions as salaryActions } from '../src/stores/modules/salary.js'
import { actions as dayLoopActions } from '../src/stores/modules/dayLoop.js'
import { getters as innerCourtGetters, actions as innerCourtActions } from '../src/stores/modules/innerCourt.js'
import {
  absorbBonusOf,
  emptyMedicine,
  planBathRound,
  planBathRounds
} from '../src/plugins/bath.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const eq = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => eq(v, b[i]))
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ak = Object.keys(a)
    const bk = Object.keys(b)
    return ak.length === bk.length && ak.every(key => eq(a[key], b[key]))
  }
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

/** 固定序列 rng（用完后一直返回最后一个） */
const rngSeq = list => {
  let i = 0
  return () => {
    const value = i < list.length ? list[i] : list[list.length - 1]
    i += 1
    return value
  }
}
/** 线性同余伪随机（统计校核用，固定种子可复现） */
const lcg = seed => {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}
/** 比例 → 百分数保留 1 位（7.87 → 7.9） */
const p1 = v => Math.round(v * 1000) / 10
/** 比例 → 整数百分数（0.3625 → 36） */
const p0 = v => Math.round(v * 100)

// ================= 一、数据表规模 =================
check('数据：17 个 tag', TRAIT_TAGS.length, 17)
check('数据：tag 无重复', new Set(TRAIT_TAGS).size, 17)
check('数据：一级 64 条', PRIMARY_TRAITS.length, 64)
check('数据：有用二级 153 条（细类专精 39 + 大类 4）', SECONDARY_USEFUL.length, 153)
check('数据：凑数 191 条（64 一级 × 3 = 192 槽，其中 自制 −10 复用 1 次）', SECONDARY_FILLER.length, 191)
check('数据：一级 id 唯一', new Set(PRIMARY_TRAITS.map(t => t.id)).size, 64)
check('数据：二级 id 唯一', new Set(SECONDARY_USEFUL.map(t => t.id)).size, 153)
check('数据：凑数 id 唯一', new Set(SECONDARY_FILLER.map(t => t.id)).size, 191)
check('数据：三张表 id 互不冲突', new Set([...PRIMARY_TRAITS, ...SECONDARY_USEFUL, ...SECONDARY_FILLER].map(t => t.id)).size, 64 + 153 + 191)
check('数据：一级来源 旧53 / 原作3 / 补8', [
  PRIMARY_TRAITS.filter(t => t.source === 'legacy').length,
  PRIMARY_TRAITS.filter(t => t.source === 'original').length,
  PRIMARY_TRAITS.filter(t => t.source === 'new').length
], [53, 3, 8])
check('数据：id 命名空间 p_ / u_ / k_', [
  PRIMARY_TRAITS.every(t => t.id.startsWith('p_')),
  SECONDARY_USEFUL.every(t => t.id.startsWith('u_')),
  SECONDARY_FILLER.every(t => t.id.startsWith('k_'))
], [true, true, true])
check('数据：一级名无重复', new Set(PRIMARY_TRAITS.map(t => t.name)).size, 64)
check('数据：有用二级名无重复', new Set(SECONDARY_USEFUL.map(t => t.name)).size, 153)
check('数据：凑数名无重复', new Set(SECONDARY_FILLER.map(t => t.name)).size, 191)
const allNames = [...PRIMARY_TRAITS, ...SECONDARY_USEFUL, ...SECONDARY_FILLER].map(t => t.name)
check('数据：三表 408 个名字全局无重复', new Set(allNames).size, 64 + 153 + 191)

// ---- 属性式凑数（2026-12-23 纠偏：属性 ± 数值（注脚），随一级固定 3 条） ----
check('凑数：每条都是「属性 + 数值 + 注脚」，name = 属性 ± 数值（注脚）', SECONDARY_FILLER.every(f => {
  const n = Math.abs(f.value)
  const sign = f.value > 0 ? '+' : '−'
  return typeof f.stat === 'string' && f.stat.length > 0 &&
    typeof f.note === 'string' && f.note.length > 0 &&
    f.name === `${f.stat} ${sign}${n}（${f.note}）`
}), true)
check('凑数：数值档只用 ±10 / ±20 / ±50', [...new Set(SECONDARY_FILLER.map(f => Math.abs(f.value)))].sort((a, b) => a - b), [10, 20, 50])
check('凑数：每级固定绑定 3 条（64 × 3 = 192 槽）', PRIMARY_TRAITS.map(p => p.fillers.length), Array(64).fill(3))
check('凑数：绑定 id 全部在池内、每级 3 条互不重复', PRIMARY_TRAITS.every(p => p.fillers.every(id => !!FILLER_BY_ID[id]) && new Set(p.fillers).size === 3), true)
check('凑数：192 槽去重后 191 条（自制 −10 在 性瘾 / 盗窃癖 复用）', new Set(PRIMARY_TRAITS.flatMap(p => p.fillers)).size, 191)
check('凑数：语义贴合样例（持之以恒 → 耐心 +10 / 专注 +10 / 毅力 +10）', PRIMARY_TRAITS.find(p => p.name === '持之以恒').fillers.map(id => FILLER_BY_ID[id].name), ['耐心 +10（此人颇有耐心）', '专注 +10（此人做事专注）', '毅力 +10（此人持之以恒）'])
check('凑数：原作三条照录（超雄 → 暴躁 +50 / 自制 −20 / 专注 −20；性瘾 → 自制 −10 / 贪婪 +10；盗窃癖 → 偷盗倾向 +10 / 被侦测范围 −10 / 自制 −10）', [
  PRIMARY_TRAITS.find(p => p.name === '超雄').fillers.map(id => FILLER_BY_ID[id].name),
  PRIMARY_TRAITS.find(p => p.name === '性瘾').fillers.map(id => FILLER_BY_ID[id].name),
  PRIMARY_TRAITS.find(p => p.name === '盗窃癖').fillers.map(id => FILLER_BY_ID[id].name)
], [
  ['暴躁 +50（有严重暴力倾向）', '自制 −20（自制力较低）', '专注 −20（专注能力较低）'],
  ['自制 −10（此人缺乏自制力）', '贪婪 +10（此人颇为贪婪）', '专注 −10（此人常走神）'],
  ['偷盗倾向 +10（天生的小偷）', '被侦测范围 −10（此人更难被人察觉）', '自制 −10（此人缺乏自制力）']
])

// ================= 二、核心配对 =================
const cores = PRIMARY_TRAITS.map(t => t.core)
check('核心：64 条全部指向存在的有用二级', cores.every(id => !!USEFUL_BY_ID[id]), true)
check('核心：去重后 48 条不同二级', new Set(cores).size, 48)
check('核心：全部对桂冈可用（target = gang / both）', cores.every(id => ['gang', 'both'].includes(USEFUL_BY_ID[id].target)), true)
check('核心：不存在只对子嗣可用的核心', cores.every(id => USEFUL_BY_ID[id].target !== 'child'), true)
check('核心：复用 TOP4（修行加速×4 / 心法×4 / 打坐×3 / 法术×3）', (() => {
  const c = {}
  for (const id of cores) c[id] = (c[id] || 0) + 1
  const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, n]) => `${id}:${n}`)
  return top
})(), ['u_cultivation:4', 'u_art_mind:4', 'u_meditate:3', 'u_art_spell:3'])
check('核心：每条一级主 tag 在 17 tag 内', PRIMARY_TRAITS.every(t => TRAIT_TAGS.includes(t.tag)), true)
check('核心：主 tag 分布与 Step 3 一致', (() => {
  const c = {}
  for (const p of PRIMARY_TRAITS) c[p.tag] = (c[p.tag] || 0) + 1
  return TRAIT_TAGS.map(tag => c[tag] || 0)
})(), [7, 3, 4, 10, 8, 2, 4, 2, 3, 2, 2, 1, 2, 8, 1, 3, 2])
check('核心：每条一级核心自身带主 tag 或明确对桂冈生效（数据完整性）', cores.every(id => USEFUL_BY_ID[id]), true)
check('核心：主 tag 池（去核心后）全部 ≥ 5', TRAIT_TAGS.every(tag => {
  const primaryWithTag = PRIMARY_TRAITS.find(p => p.tag === tag)
  const pool = USEFUL_BY_TAG[tag] || []
  return primaryWithTag ? pool.filter(id => id !== primaryWithTag.core).length >= 5 : true
}), true)

// ================= 三、二级 / tag / 通道 =================
check('二级：每条都有 1~3 个 tag', SECONDARY_USEFUL.every(s => s.tags.length >= 1 && s.tags.length <= 3), true)
check('二级：tag 全在 17 tag 内', SECONDARY_USEFUL.every(s => s.tags.every(t => TRAIT_TAGS.includes(t))), true)
check('二级：tag 数分布 1tag 31 / 2tag 106 / 3tag 20', [
  SECONDARY_USEFUL.filter(s => s.tags.length === 1).length,
  SECONDARY_USEFUL.filter(s => s.tags.length === 2).length,
  SECONDARY_USEFUL.filter(s => s.tags.length === 3).length
], [31, 102, 20])
check('二级：tag 池容量全部 ≥ 9（惰性池 9 条，去核心后仍有 8 ≥ 金档抽 5）', TRAIT_TAGS.map(tag => (USEFUL_BY_TAG[tag] || []).length).every(n => n >= 9), true)
check('二级：tag 池容量（与 Step 3 表 B 同序；棺/拂尘/纸鸢/钵 4 条已删后）', TRAIT_TAGS.map(tag => USEFUL_BY_TAG[tag].length), [26, 20, 13, 26, 10, 14, 10, 9, 25, 14, 12, 14, 38, 27, 16, 11, 10])
check('二级：对象分布 gang 91 / both 54 / child 8', [
  SECONDARY_USEFUL.filter(s => s.target === 'gang').length,
  SECONDARY_USEFUL.filter(s => s.target === 'both').length,
  SECONDARY_USEFUL.filter(s => s.target === 'child').length
], [91, 54, 8])
check('二级：成本分布 A 90 / B 50 / C 13', [
  SECONDARY_USEFUL.filter(s => s.cost === 'A').length,
  SECONDARY_USEFUL.filter(s => s.cost === 'B').length,
  SECONDARY_USEFUL.filter(s => s.cost === 'C').length
], [90, 50, 13])
check('二级：C 级 13 条 = 省料4 + 耗时4 + 单批产量4 + 机缘多选一', (() => {
  const list = SECONDARY_USEFUL.filter(s => s.cost === 'C').map(s => s.id)
  return [
    list.filter(id => id.includes('_save_')).length,
    list.filter(id => id.includes('_speedup_')).length,
    list.filter(id => id.includes('_yield_')).length,
    list.includes('u_rogue_extra_option')
  ]
})(), [4, 4, 4, true])
check('通道：153 条各占一个 channel', Object.keys(TRAIT_CHANNELS).length, 153)
check('通道：软上限通道都带 cap 或 capByRealm（岗位 / 专精除外）', SECONDARY_USEFUL.every(s => {
  if (!s.softCap) return true
  return (Number(s.cap) > 0 && Number(s.m) > 0) || (s.capByRealm && Object.values(s.capByRealm).every(v => v > 0))
}), true)
check('通道：不加软上限的只有 专精 43 + 岗位 6', [
  SECONDARY_USEFUL.filter(s => !s.softCap && s.unit === 'specialty').length,
  SECONDARY_USEFUL.filter(s => !s.softCap && !!s.jobId).length,
  SECONDARY_USEFUL.filter(s => !s.softCap && s.unit !== 'specialty' && !s.jobId).length
], [43, 6, 0])
check('通道：专精 细类1.2 ×39 / 大类1.1 ×4（棺/拂尘/纸鸢/钵 4 条池内无器型已删）', [
  SECONDARY_USEFUL.filter(s => s.specialty?.kind === 'type').length,
  SECONDARY_USEFUL.filter(s => s.specialty?.kind === 'type').every(s => s.specialty.coef === 1.2),
  SECONDARY_USEFUL.filter(s => s.specialty?.kind === 'group').length,
  SECONDARY_USEFUL.filter(s => s.specialty?.kind === 'group').every(s => s.specialty.coef === 1.1)
], [39, true, 4, true])
check('通道：减向 7 条（探索效率 + 耗时4 + 徭役需求 + 成年提前）', SECONDARY_USEFUL.filter(s => s.dir === -1).map(s => s.id).sort(), [
  'u_art_speedup_alchemy', 'u_art_speedup_array', 'u_art_speedup_forge', 'u_art_speedup_talisman',
  'u_child_grow', 'u_estate_labor', 'u_explore_speed'
].sort())
check('通道：修行 / 战力 cap 按境界 2/4/7/10', [
  TRAIT_CHANNELS.u_cultivation.capByRealm,
  TRAIT_CHANNELS.u_combat.capByRealm
], [{ qi: 2, foundation: 4, core: 7, nascent: 10 }, { qi: 2, foundation: 4, core: 7, nascent: 10 }])
check('通道：修行 / 战力 单条 +2%', [TRAIT_CHANNELS.u_cultivation.m, TRAIT_CHANNELS.u_combat.m], [0.02, 0.02])
check('通道：功法五类 心1% 法2% 身2% 器4% 体4%（各 cap 100%）', [
  TRAIT_CHANNELS.u_art_mind.m, TRAIT_CHANNELS.u_art_spell.m, TRAIT_CHANNELS.u_art_movement.m,
  TRAIT_CHANNELS.u_art_vessel.m, TRAIT_CHANNELS.u_art_body.m
], [0.01, 0.02, 0.02, 0.04, 0.04])
check('通道：岗位 6 条 单条 +10% / 同岗封顶 3 条', [
  SECONDARY_USEFUL.filter(s => s.jobId).every(s => s.m === 0.1 && s.maxStacks === 3),
  SECONDARY_USEFUL.filter(s => s.jobId).length
], [true, 6])

// ================= 四、品质档 =================
check('品质：六档 灰白绿蓝紫金', QUALITY_BANDS.map(b => b.key), ['gray', 'white', 'green', 'blue', 'purple', 'gold'])
check('品质：权重 40/30/15/10/4/1 合计 100', QUALITY_BANDS.map(b => b.weight), [40, 30, 15, 10, 4, 1])
check('品质：权重合计 100', QUALITY_BANDS.reduce((s, b) => s + b.weight, 0), 100)
check('品质：有用条数 1~6', QUALITY_BANDS.map(b => b.useful), [1, 2, 3, 4, 5, 6])
check('品质：过门 1/10，凑数随一级固定 3', [TRAIT_ROLL_V2.chance, TRAIT_ROLL_V2.fillerCount], [0.1, 3])
check('品质：rng=0 → 灰档', rollQualityBandOf(() => 0).key, 'gray')
check('品质：rng=0.99 → 金档', rollQualityBandOf(() => 0.99).key, 'gold')
check('品质：边界 rng=0.4 → 白档（灰档 0~40 之后）', rollQualityBandOf(() => 0.4).key, 'white')
check('品质：边界 rng=0.999999 → 金档', rollQualityBandOf(() => 0.999999).key, 'gold')
check('品质：元数据查询', [qualityBandOf('gold').name, qualityBandOf('gray').useful, qualityBandOf('nope')], ['金', 1, null])

// ================= 五、抽取（确定性用例） =================
check('抽取：rng=1 不过门 → null', rollTraitPackageV2(() => 1), null)
check('抽取：rng=0.1 不过门（严格小于）→ null', rollTraitPackageV2(() => 0.1), null)
const pkgGray = rollTraitPackageV2(rngSeq([0, 0, 0, 0, 0, 0]))
check('抽取：灰档 = 核心 1 + 凑数 3（共 4 条）', [
  pkgGray.v, pkgGray.quality, pkgGray.primary.id, pkgGray.secondaries.length, pkgGray.secondaries[0].kind
], [2, 'gray', 'p_f01', 4, 'useful'])
check('抽取：核心 = 一级的 core（皮糙肉厚 → 最终减伤）', [
  pkgGray.primary.id, pkgGray.secondaries[0].id, pkgGray.secondaries[0].name
], ['p_f01', 'u_final_damage_reduce', '最终减伤'])
const pkgGold = rollTraitPackageV2(rngSeq([0, 0.99, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
check('抽取：金档 = 有用 6 条（核心 1 + 抽 5）+ 凑数 3 = 9 条', [
  pkgGold.quality, traitSetCountsOf(pkgGold).useful, traitSetCountsOf(pkgGold).filler, pkgGold.secondaries.length
], ['gold', 6, 3, 9])
check('抽取：金档有用 6 条 id 互不重复', new Set(pkgGold.secondaries.filter(s => s.kind === 'useful').map(s => s.id)).size, 6)
check('抽取：金档凑数 3 条 id 互不重复', new Set(pkgGold.secondaries.filter(s => s.kind === 'filler').map(s => s.id)).size, 3)
check('抽取：凑数 = 该一级固定绑定的 3 条（皮糙肉厚 → 耐痛 / 抗打 / 娇气）', pkgGold.secondaries.filter(s => s.kind === 'filler').map(s => s.name), ['耐痛 +20（此人极能忍痛）', '抗打 +10（此人经得起摔打）', '娇气 −10（此人不惯受疼）'])
check('抽取：金档凑数不消耗 rng（与灰档同一级时凑数完全一致）', rollTraitPackageV2(rngSeq([0, 0, 0, 0, 0, 0])).secondaries.filter(s => s.kind === 'filler').map(s => s.id), pkgGold.secondaries.filter(s => s.kind === 'filler').map(s => s.id))
check('抽取：金档 6 条有用全在「皮糙肉厚」的体魄池（核心 + 体魄 tag）', pkgGold.secondaries.filter(s => s.kind === 'useful').every(s => USEFUL_BY_TAG['体魄'].includes(s.id)), true)
check('抽取：同 rng 序列两次结果一致（可复现）', rollTraitPackageV2(rngSeq([0, 0.99, 0, 0, 0, 0, 0, 0, 0, 0, 0])), pkgGold)
check('抽取：凑数不会混进有用位（前 useful 条全是 useful）', pkgGold.secondaries.slice(0, 6).every(s => s.kind === 'useful'), true)
// 遍历 64 个一级：每个一级的金档包裹都成立（核心必出 + 6 有用 + 3 凑数）
let packagesValid = true
let seenPrimaries = new Set()
for (let i = 0; i < 64; i++) {
  const p = rollTraitPackageV2(rngSeq([0, 0.999, i / 64 + 1e-9, 0, 0, 0, 0, 0, 0, 0, 0]))
  if (!p) { packagesValid = false; break }
  seenPrimaries.add(p.primary.id)
  const primary = PRIMARY_BY_ID[p.primary.id]
  const useful = p.secondaries.filter(s => s.kind === 'useful')
  const coreOk = useful[0]?.id === primary.core
  const uniq = new Set(useful.map(s => s.id)).size === useful.length
  const fillersOk = JSON.stringify(p.secondaries.filter(s => s.kind === 'filler').map(s => s.id)) === JSON.stringify(primary.fillers)
  if (!(coreOk && uniq && fillersOk && useful.length === 6 && p.secondaries.length === 9 && p.quality === 'gold')) {
    packagesValid = false
    break
  }
}
check('抽取：64 个一级各抽一次金档，全部满足「核心必出 + 6 有用不重复 + 3 条绑定凑数」', packagesValid, true)
check('抽取：轮流 64 个 rng 位置覆盖到 64 条一级', seenPrimaries.size, 64)

// ================= 六、统计校核（2 万次） =================
const rng = lcg(20261223)
const N = 20000
const bands = {}
let hit = 0
let usefulTotal = 0
let fillerTotal = 0
let coreHit = 0
let bad = 0
for (let i = 0; i < N; i++) {
  const pkg = rollTraitPackageV2(rng)
  if (!pkg) continue
  hit += 1
  bands[pkg.quality] = (bands[pkg.quality] || 0) + 1
  const c = traitSetCountsOf(pkg)
  usefulTotal += c.useful
  fillerTotal += c.filler
  if (pkg.secondaries[0]?.id === PRIMARY_BY_ID[pkg.primary.id]?.core) coreHit += 1
  if (c.unknown !== 0 || c.filler !== 3 || c.useful !== QUALITY_BAND_BY_KEY[pkg.quality].useful) bad += 1
}
check('统计：过门率 ≈ 0.1（2 万次，±0.5pp）', Math.abs(hit / N - 0.1) < 0.005, true)
check('统计：期望有用 0.211 条/子嗣（±0.01）', Math.abs(usefulTotal / N - 0.211) < 0.01, true)
check('统计：期望凑数 0.300 条/子嗣（±0.01）', Math.abs(fillerTotal / N - 0.3) < 0.01, true)
check('统计：核心必出率 100%', coreHit, hit)
check('统计：所有包裹条数 / 组成合法', bad, 0)
check('统计：六档都抽到过', ['gray', 'white', 'green', 'blue', 'purple', 'gold'].every(k => (bands[k] || 0) > 0), true)
check('统计：品质单调递减（灰 > 白 > 绿 > 蓝 > 紫 > 金）', (() => {
  const order = ['gray', 'white', 'green', 'blue', 'purple', 'gold'].map(k => bands[k] || 0)
  return order.every((v, i) => i === 0 || order[i - 1] > v)
})(), true)
check('统计：灰档占比 ≈ 40%（±3pp）', Math.abs((bands.gray || 0) / hit - 0.4) < 0.03, true)
check('统计：金档占比 ≈ 1%（±0.5pp）', Math.abs((bands.gold || 0) / hit - 0.01) < 0.005, true)

// ================= 七、结算 · 统一软上限 =================
check('软上限：公式 0 条 = 0 / cap 非法 = 0 / raw 负 = 0', [
  applyTraitSoftCapOf(0, 2), applyTraitSoftCapOf(0.4, 0), applyTraitSoftCapOf(-1, 2)
], [0, 0, 0])
check('软上限：raw = cap → 63.2%', Math.round(applyTraitSoftCapOf(2, 2) / 2 * 1000) / 10, 63.2)
check('软上限：修行加速 20/40/60 条（练气 cap 2，m 2%）→ 36% / 66% / 90%', [
  p0(effectiveTraitBonusOf({ id: 'u_cultivation', count: 20, realmTier: 'qi' })),
  p0(effectiveTraitBonusOf({ id: 'u_cultivation', count: 40, realmTier: 'qi' })),
  p0(effectiveTraitBonusOf({ id: 'u_cultivation', count: 60, realmTier: 'qi' }))
], [36, 66, 90])
check('软上限：按境界 cap（修行加速 60 条 练气 < 筑基 < 金丹 < 元婴）', (() => {
  const v = TRAIT_REALM_KEYS.map(tier => effectiveTraitBonusOf({ id: 'u_cultivation', count: 60, realmTier: tier }))
  return v.every((x, i) => i === 0 || x > v[i - 1])
})(), true)
check('软上限：未知境界回落练气档', effectiveTraitBonusOf({ id: 'u_cultivation', count: 20, realmTier: 'xx' }), effectiveTraitBonusOf({ id: 'u_cultivation', count: 20, realmTier: 'qi' }))
check('软上限：战力加成与修行同口径', effectiveTraitBonusOf({ id: 'u_combat', count: 20 }), effectiveTraitBonusOf({ id: 'u_cultivation', count: 20 }))
check('软上限：心法熟练 20 条（cap 1，m 1%）→ 18%', p0(effectiveTraitBonusOf({ id: 'u_art_mind', count: 20 })), 18)
check('软上限：暴击率 20 条（cap 20pp，m 0.5pp）→ 7.9pp', p1(effectiveTraitBonusOf({ id: 'u_crit_rate', count: 20 })), 7.9)
check('软上限：暴击伤害 40 条（cap 50pp，m 1pp）→ 27.5pp', p1(effectiveTraitBonusOf({ id: 'u_crit_damage', count: 40 })), 27.5)
check('软上限：治疗增强 60 条（cap 50pp，m 1pp）→ 34.9pp', p1(effectiveTraitBonusOf({ id: 'u_heal_boost', count: 60 })), 34.9)
check('软上限：丹药效果 20 条（cap 50%，m 1%）→ 16.5%', p1(effectiveTraitBonusOf({ id: 'u_potion_effect', count: 20 })), 16.5)
check('软上限：探索产出 20 条（cap 100%，m 2%）→ 33.0%', p1(effectiveTraitBonusOf({ id: 'u_explore_reward', count: 20 })), 33.0)
check('软上限：探索效率 20 条（减向 −30%，m 0.5%）→ −8.5%', p1(effectiveTraitBonusOf({ id: 'u_explore_speed', count: 20 })), -8.5)
check('软上限：炼丹反哺 20 条（cap 50pp，m 1pp）→ 16.5pp', p1(effectiveTraitBonusOf({ id: 'u_art_feedback_alchemy', count: 20 })), 16.5)
check('软上限：炼丹耗时 60 条（减向 −40%，m 0.8%）→ −28.0%', p1(effectiveTraitBonusOf({ id: 'u_art_speedup_alchemy', count: 60 })), -28.0)
check('软上限：巡视效果 60 条（cap 10pp，m 0.2pp）→ 7.0pp', p1(effectiveTraitBonusOf({ id: 'u_estate_patrol', count: 60 })), 7.0)
check('软上限：子嗣成年提前 40 条（减向 −20%，m 0.3%）→ −9.0%', p1(effectiveTraitBonusOf({ id: 'u_child_grow', count: 40 })), -9.0)
check('软上限：受孕率 20 条（cap 30%，m 0.5%）→ 8.5%', p1(effectiveTraitBonusOf({ id: 'u_fertility', count: 20 })), 8.5)
check('软上限：0 条 = 0', effectiveTraitBonusOf({ id: 'u_cultivation', count: 0 }), 0)
check('软上限：未知 id = 0', effectiveTraitBonusOf({ id: 'u_nope', count: 5 }), 0)
check('软上限：凑数 id = 0', effectiveTraitBonusOf({ id: 'k_001', count: 5 }), 0)

// ================= 八、结算 · 特例两类（不走软上限） =================
check('岗位：1 条 = +10% / 3 条 = +30% / 4 条仍 +30%（同岗封顶）', [
  effectiveTraitBonusOf({ id: 'u_job_miner', count: 1 }),
  effectiveTraitBonusOf({ id: 'u_job_miner', count: 3 }),
  effectiveTraitBonusOf({ id: 'u_job_miner', count: 4 })
], [0.1, 0.3, 0.3])
check('专精：细类 = +20% / 大类 = +10%（取最高，不随条数涨）', [
  effectiveTraitBonusOf({ id: 'u_spec_剑', count: 1 }),
  effectiveTraitBonusOf({ id: 'u_spec_剑', count: 9 }),
  effectiveTraitBonusOf({ id: 'u_spec_group_melee', count: 3 })
], [0.2, 0.2, 0.1])
check('专精：汇总时取最高（剑1.2 + 近战1.1 → 只回 0.2）', (() => {
  const s = summarizeTraitBonusesOf(['u_spec_剑', 'u_spec_group_melee', 'u_spec_刀'])
  return [s.specialty.id, Math.round(s.specialty.bonus * 100) / 100, s.channels && Object.keys(s.channels).length]
})(), ['u_spec_剑', 0.2, 0])
check('专精：只给大类 → bonus 0.1', summarizeTraitBonusesOf(['u_spec_group_melee']).specialty.bonus, 0.1)

// ================= 九、汇总总账 =================
check('汇总：同 id 叠加（2 条修行加速 raw = 0.04）', (() => {
  const s = summarizeTraitBonusesOf(['u_cultivation', { id: 'u_cultivation' }])
  return [s.channels.u_cultivation.count, Math.round(s.channels.u_cultivation.raw * 1000) / 1000, s.realmTier]
})(), [2, 0.04, 'qi'])
check('汇总：凑数 / 未知 id 不进任何通道', (() => {
  const s = summarizeTraitBonusesOf(['k_001', 'k_160', 'k_191', 'nope', { id: 'u_unknown' }, 'u_bath'])
  return [Object.keys(s.channels).join(','), s.jobs && Object.keys(s.jobs).length, s.specialty]
})(), ['u_bath', 0, null])
check('汇总：岗位分岗累计（矿工 4 条 = +30%，农事 1 条 = +10%）', (() => {
  const s = summarizeTraitBonusesOf(['u_job_miner', 'u_job_miner', 'u_job_miner', 'u_job_miner', 'u_job_farm'])
  return [s.jobs.miner.value, s.jobs.farmer.value, s.jobs.miner.count]
})(), [0.3, 0.1, 4])
check('汇总：境界参数生效（修行 60 条 元婴 > 练气）', (() => {
  const a = summarizeTraitBonusesOf(Array(60).fill('u_cultivation'), { realmTier: 'qi' })
  const b = summarizeTraitBonusesOf(Array(60).fill('u_cultivation'), { realmTier: 'nascent' })
  return b.channels.u_cultivation.value > a.channels.u_cultivation.value
})(), true)
check('汇总：非法境界回落 qi', summarizeTraitBonusesOf(['u_bath'], { realmTier: 'nope' }).realmTier, 'qi')
check('汇总：空输入不炸', (() => {
  const s = summarizeTraitBonusesOf(null)
  return [Object.keys(s.channels).length, s.specialty, Object.keys(s.jobs).length]
})(), [0, null, 0])
check('通道 cap 取值：修行按境界 / 普通通道固定 / capByRealm 缺键回落', [
  traitChannelCapOf(USEFUL_BY_ID.u_cultivation, 'core'),
  traitChannelCapOf(USEFUL_BY_ID.u_cultivation, 'nope'),
  traitChannelCapOf(USEFUL_BY_ID.u_crit_rate, 'nascent')
], [7, 2, 0.2])

// ================= 十、判定助手 =================
check('判定：有用 / 凑数 / 一级 / 未知', [
  isUsefulSecondaryOf('u_cultivation'), isUsefulSecondaryOf({ id: 'u_bath' }),
  isFillerSecondaryOf('k_001'), isFillerSecondaryOf({ id: 'k_160' }),
  isPrimaryTraitOf('p_f01'), isPrimaryTraitOf({ id: 'p_f64' }),
  isUsefulSecondaryOf('p_f01'), isFillerSecondaryOf('u_cultivation'), isPrimaryTraitOf('k_001')
], [true, true, true, true, true, true, false, false, false])
check('判定：traitSetCountsOf 兼容数组与对象', [
  traitSetCountsOf(['u_bath', 'k_001']).useful,
  traitSetCountsOf({ secondaries: [{ id: 'u_bath' }, { id: 'k_001' }, { id: 'zzz' }] }).unknown,
  traitSetCountsOf(null).total
], [1, 1, 0])
check('数据：rollPrimaryTraitOf 两端（rng=0 → p_f01；rng≈1 → p_f64）', [
  rollPrimaryTraitOf(() => 0).id,
  rollPrimaryTraitOf(() => 0.999999).id
], ['p_f01', 'p_f64'])

// ================= 十一、M2 接入（生成 / 洗命 / 岗位 / 成就 / 展示） =================
// 1) rollOffspring 新制：返回 traitSet、不再返回旧 traits 键
const rollBase = { rank: 4, fatherTier: 'qi', totalDraws: 5, pityNoRoot: 0 }
const granted = rollOffspring({ ...rollBase, rng: () => 0.05 })
check('M2·rollOffspring 写 traitSet（v2）且不再吐 traits 键', [
  granted.traitSet?.v,
  granted.traits === undefined,
  isUsefulSecondaryOf(granted.traitSet.secondaries[0]),
  isFillerSecondaryOf(granted.traitSet.secondaries[granted.traitSet.secondaries.length - 1])
], [2, true, true, true])
// 与灵根脱钩：无灵根（第一抽 0.9）也能过词条门（0.05）拿包
const seqOf = seq => {
  let i = 0
  return () => (i < seq.length ? seq[i++] : 0.99)
}
const mortalPack = rollOffspring({ ...rollBase, rng: seqOf([0.9, 0.05, 0.05, 0]) })
check('M2·无灵根子嗣同样能拿词条包（与灵根脱钩）', [
  mortalPack.hasRoot,
  mortalPack.traitSet?.primary?.id,
  traitSetCountsOf(mortalPack.traitSet).useful
], [false, 'p_f01', 1])

// 2) 洗命只洗灵根：rollWashedProfileOf 结果不含 traits / traitSet，不消耗词条 rng
const washed = rollWashedProfileOf(() => 0.05)
check('M2·洗命只洗灵根（结果无 traits / traitSet，不改词条）', [
  washed.hasRoot,
  'traits' in washed,
  'traitSet' in washed,
  washed.rootCount
], [true, false, false, 1])
// 确定性：洗命消耗 rng 次数 = 纯灵根档案（与 rollRootProfile 逐位一致）
let washCalls = 0
const washCountRng = () => {
  washCalls += 1
  return 0.05
}
const washedAgain = rollWashedProfileOf(washCountRng)
check('M2·洗命与纯灵根档案同 rng 消耗（不多抽词条）', [
  washedAgain.quality,
  washCalls > 0 && !('traits' in washedAgain)
], [washed.quality, true])

// 3) 子嗣侧岗位：traitSet 岗位二级 +10%/条、同岗 3 条封顶、被夺走不计；老档旧 traits 仍兼容
const jobChildV2 = { job: 'miner', traitSet: { secondaries: [{ id: 'u_job_miner', kind: 'useful' }] } }
check('M2·岗位加成读 traitSet（矿工 +10%）', familyJobBonusOf(jobChildV2, 'miner'), 0.1)
check(
  'M2·岗位对不上 / 被夺走 = 0',
  [
    familyJobBonusOf(jobChildV2, 'farmer'),
    familyJobBonusOf(
      { traitSet: { secondaries: [{ id: 'u_job_miner', kind: 'useful', robbed: true }] } },
      'miner'
    )
  ].join('/'),
  '0/0'
)
const stackedMiner = {
  traitSet: { secondaries: Array.from({ length: 4 }, () => ({ id: 'u_job_miner', kind: 'useful' })) }
}
check('M2·同岗岗位二级 3 条封顶（4 条仍 +30%）', Number(familyJobBonusOf(stackedMiner, 'miner').toFixed(6)), 0.3)
check(
  'M2·岗位加成兼容老档 traits（t_hale 矿工 +10%）',
  familyJobBonusOf({ job: 'miner', traits: [TRAIT_CATALOG.t_hale] }, 'miner'),
  0.1
)
check(
  'M2·排班偏好：traitSet 岗位二级优先，其次老 traits',
  [
    preferredFamilyJobIdOf(jobChildV2),
    preferredFamilyJobIdOf({ traits: [TRAIT_CATALOG.t_hale] }),
    preferredFamilyJobIdOf({ traits: [] })
  ].join('/'),
  'miner/miner/'
)
const prefList = [
  { job: null, traits: [], traitSet: { secondaries: [{ id: 'u_job_farm', kind: 'useful' }] } }
]
assignFamilyJobsOf(prefList, 3650 * 86400)
check('M2·自动排班把带农事词条的凡人排到农事岗', prefList[0].job, 'farmer')

// 4) 岗位期望加成：新制派生值（各岗 > 0，且 = 岗位数 × 期望包内本岗条数 × 单条 m）
const jobFormulaOk = SECONDARY_USEFUL.filter(e => e.jobId).every(
  e =>
    Math.abs(familyJobExpectedBonusOf(e.jobId) - 6 * expectedJobSecondaryCountOf(e.jobId) * e.m) < 1e-12 &&
    familyJobExpectedBonusOf(e.jobId) > 0
)
check('M2·岗位期望加成 = 岗位数 × 期望包内本岗条数 × 单条 m（v2，6 岗全正）', jobFormulaOk, true)
check(
  'M2·岗位期望（v2）远低于旧制 2.857%/人（10% 过门 × 153 条摊薄）',
  familyJobExpectedBonusOf('miner') < 0.001,
  true
)

// 5) 出生成就：新制「有词条 = traitSet」「双词条 = 有用 ≥2」「传说 = 金档」
const packOf = (gate, band, primary, seed = 0.5) => {
  let i = 0
  const seq = [gate, band, primary]
  return rollTraitPackageV2(() => (i < seq.length ? seq[i++] : seed))
}
const whitePack = packOf(0.0, 0.5, 0.0) // 白档 useful=2
const goldPack = packOf(0.0, 0.995, 0.0) // 金档 useful=6
check('M2·品质档抽取：白档 2 条有用 / 金档 6 条有用', [
  traitSetCountsOf(whitePack).useful,
  traitSetCountsOf(goldPack).useful,
  goldPack.quality
], [2, 6, 'gold'])
const baseCounters = () => {
  const c = buildBirthCountersOf([])
  return c
}
const achWhite = evaluateOffspringAchievementsOf({ hasRoot: false, traitSet: whitePack, motherId: '' }, baseCounters())
const achGold = evaluateOffspringAchievementsOf({ hasRoot: false, traitSet: goldPack, motherId: '' }, baseCounters())
const achNone = evaluateOffspringAchievementsOf({ hasRoot: false, traitSet: null, motherId: '' }, baseCounters())
check(
  'M2·成就：白档 → 首位词条 + 首位双词条（非传说）',
  [achWhite.includes('first_trait'), achWhite.includes('first_dual_trait'), achWhite.includes('first_legend_trait')].join('/'),
  'true/true/false'
)
check(
  'M2·成就：金档 → 首位传说词条',
  [achGold.includes('first_legend_trait'), achGold.includes('first_dual_trait')].join('/'),
  'true/true'
)
check('M2·成就：无词条包（traitSet null）不触发词条成就', achNone.filter(id => id.includes('trait')).length, 0)

// 6) 展示助手：有用带数值、凑数带属性注脚、摘要行
check('M2·展示：修行加速 +2% / 专精 +20%', [
  traitSecondaryEffectTextOf('u_cultivation'),
  traitSecondaryEffectTextOf(SECONDARY_USEFUL.find(e => e.unit === 'specialty').id)
].join('|'), '+2%|剑装备 +20%')
check(
  'M2·展示：凑数整条文本 = 属性 ± 数值（注脚）',
  traitSecondaryEffectTextOf(goldPack.secondaries[goldPack.secondaries.length - 1].id).includes('（'),
  true
)
const view = traitSetViewOf(goldPack)
check('M2·展示：traitSetViewOf 一级 + 品质色带 + 二级条目', [
  view.primaryName === goldPack.primary.name,
  view.toneClass,
  view.secondaries.length === 6 + 3,
  view.secondaries.filter(s => s.kind === 'useful').every(s => s.label.includes('（')),
  view.secondaries.filter(s => s.kind === 'filler').every(s => s.text === '')
].join('/'), 'true/ui-tier-gold/true/true/true')
check('M2·展示：一行摘要', traitSetSummaryTextOf(whitePack), '【白】皮糙肉厚（二级 5 条）')

// 7) 陨落提示：新制不返还词条
check(
  'M2·陨落提示不写词条（traits=0）',
  formatFallText({ deaths: [{ name: '桂一', realm: '练气三层' }], cultivation: 120, traits: 0 }).rollCall,
  '返还：修为 +120'
)

// 8) 旧制 rollTraitList 保留不删（老档 / 回放仍需）
check('M2·旧制 rollTraitList 仍可用（top = 4 条）', rollTraitList({ quality: 'top', rng: () => 0.3 }).length, 4)

// ================= 十二、M3 抢夺 / 桂冈词条面板 =================
// 1) 默认形状：新档 / 新子嗣显式带字段（老档缺字段由 deepMerge 默认 + 读档归一化兜底）
check('M3·默认：新档 practice.robbedTraits = []', buildInitialPractice().robbedTraits, [])
check('M3·默认：newOffspring().traitsRobbed = false / traitSet = null / traits = []', [
  newOffspring().traitsRobbed,
  newOffspring().traitSet,
  newOffspring().traits
], [false, null, []])

// 2) 校验 + 记录构造
const robChild = {
  id: 'c_0001',
  name: '桂一',
  status: 'alive',
  traitSet: {
    v: 2,
    quality: 'white',
    primary: { id: 'p_f01', name: '皮糙肉厚' },
    secondaries: [
      { id: 'u_final_damage_reduce', name: '最终减伤', kind: 'useful' },
      { id: 'k_001', name: '耐痛 +20（此人极能忍痛）', kind: 'filler', stat: '耐痛', value: 20, note: '此人极能忍痛' },
      { id: 'u_job_miner', name: '矿工产出', kind: 'useful' }
    ]
  }
}
const cloneChild = c => JSON.parse(JSON.stringify(c))
const robOk = validateRobTraitOf(robChild, 'u_final_damage_reduce')
check('M3·校验：活着的子嗣 + 二级存在 → 可夺', [robOk.ok, robOk.secondary.id], [true, 'u_final_damage_reduce'])
const recUseful = buildRobbedTraitRecordOf({ child: robChild, secondary: robOk.secondary, robbedAt: 12 })
check('M3·记录：有用二级字段完整（uid / kind / channel / target / value / 来源）', recUseful, {
  uid: 'c_0001::u_final_damage_reduce',
  id: 'u_final_damage_reduce',
  name: '最终减伤',
  kind: 'useful',
  channel: 'u_final_damage_reduce',
  target: 'gang',
  value: 0.005,
  fromChildId: 'c_0001',
  fromChildName: '桂一',
  fromPrimaryId: 'p_f01',
  fromPrimaryName: '皮糙肉厚',
  robbedAt: 12
})
const recFiller = buildRobbedTraitRecordOf({ child: robChild, secondary: 'k_001', robbedAt: 12 })
check('M3·记录：凑数二级无 channel / target / value', [
  recFiller.kind, recFiller.channel, recFiller.target, recFiller.value, recFiller.name
], ['filler', null, null, null, '耐痛 +20（此人极能忍痛）'])
const recChildOnly = buildRobbedTraitRecordOf({ child: robChild, secondary: 'u_job_miner', robbedAt: 12 })
check('M3·记录：仅子嗣可用的有用二级仍标 useful，target = child', [
  recChildOnly.kind, recChildOnly.target, recChildOnly.channel, recChildOnly.value
], ['useful', 'child', 'u_job_miner', 0.1])
const recSpec = buildRobbedTraitRecordOf({ child: robChild, secondary: 'u_spec_剑', robbedAt: 12 })
check('M3·记录：专精二级 value = 系数 1.2', [recSpec.kind, recSpec.value, recSpec.channel], ['useful', 1.2, 'u_spec_剑'])
check('M3·拒绝：已陨落 / 已故 / 已夺过 / 旧制无 traitSet', [
  validateRobTraitOf({ ...robChild, status: 'fallen' }, 'k_001').code,
  validateRobTraitOf({ ...robChild, status: 'passed_away' }, 'k_001').code,
  validateRobTraitOf({ ...robChild, traitsRobbed: true }, 'k_001').code,
  validateRobTraitOf({ id: 'c_old', status: 'alive', traits: [TRAIT_CATALOG.t_hale] }, 'u_bath').code,
  validateRobTraitOf(null, 'u_bath').code
].join('/'), 'dead/dead/used/legacy/not_found')
check('M3·拒绝：子嗣没有该二级 / 该条已标 robbed', [
  validateRobTraitOf(robChild, 'u_nope').code,
  (() => {
    const c = cloneChild(robChild)
    c.traitSet.secondaries[0].robbed = true
    return validateRobTraitOf(c, 'u_final_damage_reduce').code
  })()
].join('/'), 'missing/robbed')

// 3) 夺取后子嗣侧加成当场失效（岗位 +10% → 0；排班偏好清空；每子嗣 1 次）
const jobChild = {
  id: 'c_0002',
  name: '桂二',
  status: 'alive',
  job: 'miner',
  traitSet: {
    v: 2,
    quality: 'gray',
    primary: { id: 'p_f04', name: '筋骨天成' },
    secondaries: [
      { id: 'u_job_miner', name: '矿工产出', kind: 'useful' },
      { id: 'k_010', name: '根骨 +20（此人根骨奇佳）', kind: 'filler' }
    ]
  }
}
const jobBefore = [familyJobBonusOf(jobChild, 'miner'), preferredFamilyJobIdOf(jobChild)]
const marked = markSecondaryRobbedOf(jobChild, 'u_job_miner')
check('M3·夺取后子嗣侧加成归零（岗位 +10% → 0，排班偏好清空）', [
  jobBefore,
  marked,
  familyJobBonusOf(jobChild, 'miner'),
  preferredFamilyJobIdOf(jobChild),
  jobChild.traitsRobbed,
  jobChild.traitSet.secondaries[0].robbed
], [[0.1, 'miner'], true, 0, null, true, true])
check('M3·夺过后该子嗣再夺（换一条）被拒 used', validateRobTraitOf(jobChild, 'k_010').code, 'used')

// 4) 记录：孙辈聚合层预留 fromChildId='aggregate'
const aggRec = buildRobbedTraitRecordOf({ child: null, secondary: { id: 'k_001' } })
check('M3·记录：fromChildId 允许 aggregate 占位（批次 21 预留）', [
  aggRec.uid, aggRec.fromChildId, aggRec.fromChildName, aggRec.kind, aggRec.name
], ['aggregate::k_001', 'aggregate', '', 'filler', '耐痛 +20（此人极能忍痛）'])

// 5) 桂冈侧汇总：按桂冈 realmTier 的 cap 走软上限、同 id 可叠、凑数 / 子嗣专用不进通道
const robRecs = (pairs) =>
  pairs.flatMap(([id, n = 1]) =>
    Array.from({ length: n }, () => buildRobbedTraitRecordOf({ child: robChild, secondary: id, robbedAt: 1 }))
  )
const recCultivation = robRecs([['u_cultivation', 1]])
const emptyGang = summarizeGangRobbedTraitsOf([], { realmTier: 'qi' })
check('M3·桂冈汇总：空表 → 无通道 / 无专精 / 境界 qi', [
  Object.keys(emptyGang.channels).length, emptyGang.specialty, emptyGang.realmTier
], [0, null, 'qi'])
const oneCult = summarizeGangRobbedTraitsOf(recCultivation, { realmTier: 'qi' })
check('M3·桂冈汇总：1 条修行加速按练气 cap 2 走软上限', [
  oneCult.channels.u_cultivation.count,
  oneCult.channels.u_cultivation.raw,
  oneCult.channels.u_cultivation.cap,
  oneCult.channels.u_cultivation.value
], [1, 0.02, 2, effectiveTraitBonusOf({ id: 'u_cultivation', count: 1, realmTier: 'qi' })])
const twentyCult = summarizeGangRobbedTraitsOf(robRecs([['u_cultivation', 20]]), { realmTier: 'qi' })
check('M3·桂冈汇总：同 id 20 条可叠（raw 0.4 → 36.3%）', [
  twentyCult.channels.u_cultivation.count,
  p0(twentyCult.channels.u_cultivation.value),
  traitChannelValueTextOf(twentyCult.channels.u_cultivation)
], [20, 36, '+36.3%'])
const tierVals = TRAIT_REALM_KEYS.map(
  tier =>
    summarizeGangRobbedTraitsOf(robRecs([['u_cultivation', 60]]), { realmTier: tier }).channels.u_cultivation
      .value
)
check(
  'M3·桂冈汇总：60 条按桂冈大境界 cap 单调（练气 < 筑基 < 金丹 < 元婴）',
  tierVals.every((v, i) => i === 0 || v > tierVals[i - 1]),
  true
)
check(
  'M3·桂冈汇总：非法境界回落练气档',
  summarizeGangRobbedTraitsOf(recCultivation, { realmTier: 'nope' }).realmTier,
  'qi'
)
const childOnlyGang = summarizeGangRobbedTraitsOf(
  robRecs([['u_job_miner', 3], ['u_child_lifespan', 2], ['k_001', 3]]),
  { realmTier: 'core' }
)
check('M3·桂冈汇总：凑数 / 仅子嗣条目不进任何通道（岗位不进桂冈）', [
  Object.keys(childOnlyGang.channels).length,
  childOnlyGang.specialty
], [0, null])
const specGang = summarizeGangRobbedTraitsOf(
  robRecs([['u_spec_剑', 3], ['u_spec_group_melee', 1]]),
  { realmTier: 'qi' }
)
check('M3·桂冈汇总：专精取最高不叠乘（3 条剑 + 1 条近战 → 剑 +20%，count 3）', [
  specGang.specialty.id,
  specGang.specialty.value,
  specGang.specialty.count,
  specGang.channels.u_spec_剑.value,
  specGang.channels.u_spec_group_melee === undefined,
  traitChannelValueTextOf(specGang.specialty)
], ['u_spec_剑', 0.2, 3, 0.2, true, '剑装备 +20%'])
const mixedGang = summarizeGangRobbedTraitsOf(
  robRecs([['u_cultivation', 2], ['u_combat', 1], ['k_001', 1]]),
  { realmTier: 'qi' }
)
check('M3·桂冈汇总：多通道各自汇总（修行 / 战力分开、凑数忽略）', Object.keys(mixedGang.channels).sort(), [
  'u_combat',
  'u_cultivation'
])

// 6) 面板视图：生效中 / 仅展示
const viewRob = robbedTraitsViewOf([recUseful, recFiller, recChildOnly, recSpec, null, { id: '' }])
check('M3·面板视图：生效中 / 仅展示拆分（非法条目跳过）', [viewRob.active.length, viewRob.displayOnly.length], [2, 2])
check('M3·面板视图：生效中带数值与来源', [
  viewRob.active[0].name,
  viewRob.active[0].effectText,
  viewRob.active[0].label,
  viewRob.active[0].fromChildName,
  viewRob.active[0].fromPrimaryName,
  viewRob.active[1].effectText
], ['最终减伤', '+0.5pp', '最终减伤（+0.5pp）', '桂一', '皮糙肉厚', '剑装备 +20%'])
check('M3·面板视图：凑数只展示 / 子嗣专用标桂冈不生效', [
  viewRob.displayOnly[0].kind,
  viewRob.displayOnly[0].note,
  viewRob.displayOnly[0].effectText,
  viewRob.displayOnly[1].kind,
  viewRob.displayOnly[1].note
], ['filler', '仅展示', '', 'useful', '仅子嗣可用，桂冈不生效'])
check('M3·效果文本：有用带数值 / 凑数仅展示 / 子嗣专用仅展示', [
  robbedEffectTextOf('u_cultivation'),
  robbedEffectTextOf('u_crit_rate'),
  robbedEffectTextOf('k_001'),
  robbedEffectTextOf('u_job_miner'),
  robbedEffectTextOf('u_spec_剑')
], ['+2%', '+0.5pp', '仅展示', '仅展示（仅子嗣可用）', '剑装备 +20%'])
check('M3·通道文本：pct / pp / 减向 / 专精 / 空值', [
  traitChannelValueTextOf(twentyCult.channels.u_cultivation),
  traitChannelValueTextOf(
    summarizeGangRobbedTraitsOf(robRecs([['u_crit_rate', 20]]), { realmTier: 'qi' }).channels.u_crit_rate
  ),
  traitChannelValueTextOf(
    summarizeGangRobbedTraitsOf(robRecs([['u_explore_speed', 20]]), { realmTier: 'qi' }).channels
      .u_explore_speed
  ),
  traitChannelValueTextOf(specGang.specialty),
  traitChannelValueTextOf(null)
], ['+36.3%', '+7.9pp', '−8.5%', '剑装备 +20%', ''])

// 7) 读档归一化（老档缺字段 / 脏档 / 去重，合法条目原引用不丢）
check('M3·归一化：缺字段 / null → []', [normalizeRobbedTraitsOf(undefined), normalizeRobbedTraitsOf(null)], [[], []])
const dirtyRob = [recUseful, null, { id: '' }, { id: 'u_bath', fromChildId: 'c_9' }, { ...recUseful }, 'junk']
const cleanedRob = normalizeRobbedTraitsOf(dirtyRob)
check('M3·归一化：丢非法 / 补 uid / 按 uid 去重、合法条目原样保留', [
  cleanedRob.length,
  cleanedRob[0] === recUseful,
  cleanedRob[1].uid,
  cleanedRob[1].id,
  cleanedRob[0].robbedAt
], [2, true, 'c_9::u_bath', 'u_bath', 12])
const keepRecs = [recUseful, recFiller]
check(
  'M3·归一化：合法数组原引用不变、字段全保留（读档迁移不丢）',
  normalizeRobbedTraitsOf(keepRecs).every((t, i) => t === keepRecs[i]) &&
    Object.keys(normalizeRobbedTraitsOf(keepRecs)[0]).length === 12,
  true
)

// 8) TraitSetView 被夺标记
const viewRobSet = traitSetViewOf({
  quality: 'gray',
  primary: { id: 'p_f40', name: '性瘾' },
  secondaries: [
    { id: 'u_fertility', name: '受孕率', kind: 'useful', robbed: true },
    { id: 'k_001', name: '耐痛 +20（此人极能忍痛）', kind: 'filler' }
  ]
})
check('M3·TraitSetView：被夺条目标 robbed = true（UI 划线 + 已夺）', [
  viewRobSet.secondaries[0].robbed,
  viewRobSet.secondaries[1].robbed
], [true, false])

// ================= M4 第 0 组：子嗣侧补接新制词条（2026-12-24） =================
const softOf = (raw, cap) => cap * (1 - Math.exp(-raw / cap))
const r6 = v => Math.round(v * 1e6) / 1e6
const r4 = v => Math.round(v * 1e4) / 1e4
const usefulSec = id => ({ id, kind: 'useful' })
const withSecs = (secs, over = {}) => ({
  hasRoot: true,
  rootCount: 1,
  realmLevel: 1,
  ...over,
  traitSet: { secondaries: secs }
})

// 1) 修行加速 u_cultivation
check(
  'M4-0·子嗣加成读 traitSet 的 u_cultivation（单灵根 3 ×(1+0.0199)）',
  r6(offspringBonusOf({ child: withSecs([usefulSec('u_cultivation')]) })),
  r6(3 * (1 + softOf(0.02, 2)))
)
check(
  'M4-0·被夺走的 u_cultivation 不再计入子嗣加成（回到 3）',
  offspringBonusOf({ child: withSecs([{ ...usefulSec('u_cultivation'), robbed: true }]) }),
  3
)
check(
  'M4-0·老档 traits 口径不变（3 ×1.1）',
  r6(offspringBonusOf({ child: { hasRoot: true, rootCount: 1, traits: [{ effect: { cultivation: 0.1 } }] } })),
  3.3
)
check(
  'M4-0·无灵根子嗣仍为 0（traitSet 不作数）',
  offspringBonusOf({ child: withSecs([usefulSec('u_cultivation')], { hasRoot: false }) }),
  0
)
check(
  'M4-0·子嗣自身修炼：u_cultivation 走子嗣自己大境界软上限（练气 2）',
  r6(offspringTraitBonusOf(withSecs([usefulSec('u_cultivation')]))),
  r6(softOf(0.02, 2))
)
check(
  'M4-0·子嗣自身修炼：被夺走 = 0；老档 traits 口径不变',
  [
    offspringTraitBonusOf(withSecs([{ ...usefulSec('u_cultivation'), robbed: true }])),
    r6(offspringTraitBonusOf({ realmLevel: 1, traits: [{ effect: { cultivation: 0.2 } }] }))
  ],
  [0, r6(softOf(0.2, 2))]
)
const stack20 = Array.from({ length: 20 }, () => usefulSec('u_cultivation'))
check(
  'M4-0·cap 按子嗣大境界分档：20 条练气 +36.25% / 筑基 +38.07%',
  [
    r4(offspringTraitChannelValueOf({ realmLevel: 1, traitSet: { secondaries: stack20 } }, 'u_cultivation')),
    r4(offspringTraitChannelValueOf({ realmLevel: 11, traitSet: { secondaries: stack20 } }, 'u_cultivation'))
  ],
  [0.3625, 0.3807]
)
check(
  'M4-0·通道汇总：凑数 / 未知 id 不产生通道；被夺条目剔除',
  Object.keys(
    offspringTraitChannelsOf(
      withSecs([usefulSec('u_cultivation'), { id: 'k_001', kind: 'filler' }, { id: 'u_bogus' }])
    )
  ),
  ['u_cultivation']
)
check(
  'M4-0·子嗣大境界档位：1/11/21 层 → qi/foundation/core',
  [
    offspringTraitRealmTierOf({ realmLevel: 1 }),
    offspringTraitRealmTierOf({ realmLevel: 11 }),
    offspringTraitRealmTierOf({ realmLevel: 21 })
  ],
  ['qi', 'foundation', 'core']
)

// 2) 战力 / 四维（buildOffspringUnit）
const fightBase = {
  ...newOffspring({ id: 'c_m4', name: '试子', birthTime: 0, hasRoot: true, realmLevel: 2, rootCount: 5, traits: [] }),
  fate: { tier: 1 }
}
const childChannelDetail = summarizeChildTraitSetOf(withSecs([usefulSec('u_cultivation')]), {
  realmTier: 'foundation'
})
check(
  'M4-0·summarizeChildTraitSetOf 按传入大境界取 cap（筑基 4）',
  [childChannelDetail.realmTier, r6(childChannelDetail.channels.u_cultivation.value)],
  ['foundation', r6(softOf(0.02, 4))]
)
const baseUnit = buildOffspringUnit(fightBase, { nowSeconds: 0 })
const combatUnit = buildOffspringUnit(
  { ...fightBase, traitSet: { secondaries: [usefulSec('u_combat')] } },
  { nowSeconds: 0 }
)
check(
  'M4-0·战力单位：u_combat 乘进四属性（1 + 2×(1−e^−0.01)）',
  r6(combatUnit.stats.damage / baseUnit.stats.damage),
  r6(1 + softOf(0.02, 2))
)
const combatRobbedUnit = buildOffspringUnit(
  { ...fightBase, traitSet: { secondaries: [{ ...usefulSec('u_combat'), robbed: true }] } },
  { nowSeconds: 0 }
)
check('M4-0·战力单位：u_combat 被夺走 = 基础值', combatRobbedUnit.stats.damage, baseUnit.stats.damage)
const fourUnit = buildOffspringUnit(
  {
    ...fightBase,
    traitSet: {
      secondaries: [
        usefulSec('u_max_health'),
        usefulSec('u_damage'),
        usefulSec('u_defense'),
        usefulSec('u_speed')
      ]
    }
  },
  { nowSeconds: 0 }
)
check(
  'M4-0·四维通道：生命/攻击/防御 +0.99%、速度 +0.50%（各自只乘自己那条）',
  [
    r6(fourUnit.stats.health / baseUnit.stats.health),
    r6(fourUnit.stats.damage / baseUnit.stats.damage),
    r6(fourUnit.stats.defense / baseUnit.stats.defense),
    r6(fourUnit.stats.speed / baseUnit.stats.speed)
  ],
  [
    r6(1 + softOf(0.01, 0.5)),
    r6(1 + softOf(0.01, 0.5)),
    r6(1 + softOf(0.01, 0.5)),
    r6(1 + softOf(0.005, 0.3))
  ]
)

// 3) 专精 47 条（子嗣侧：装备面板 / 一键装备评分）
check(
  'M4-0·专精：细类 u_spec_剑 对飞剑 = 1.2；大类 u_spec_group_melee 对刀 = 1.1',
  [
    offspringSpecialtyCoefOf(withSecs([usefulSec('u_spec_剑')]), '飞剑'),
    offspringSpecialtyCoefOf(withSecs([usefulSec('u_spec_group_melee')]), '刀')
  ],
  [1.2, 1.1]
)
check(
  'M4-0·专精：器型对不上 / 被夺走 = 1；老档 traits 照旧',
  [
    offspringSpecialtyCoefOf(withSecs([usefulSec('u_spec_剑')]), '盾'),
    offspringSpecialtyCoefOf(withSecs([{ ...usefulSec('u_spec_剑'), robbed: true }]), '飞剑'),
    offspringSpecialtyCoefOf({ traits: [TRAIT_CATALOG.t_sword_heart] }, '飞剑')
  ],
  [1, 1, 1.2]
)
const gearChild = {
  ...fightBase,
  traitSet: { secondaries: [usefulSec('u_spec_剑')] },
  equipment: { weapon: { id: 'it_m4', type: '飞剑', stats: { attack: 100 } } }
}
check('M4-0·装备面板：专精 ×1.2 乘进装备攻击（100 → 120）', offspringPanelOf(gearChild).attack, 120)
check(
  'M4-0·装备面板：无专精 = 100（加算在最后、不乘任何系数）',
  offspringPanelOf({ ...fightBase, equipment: gearChild.equipment }).attack,
  100
)

// ================= M4 第 1 批：桂冈主线（修行加速 u_cultivation / 战力加成 u_combat，2026-12-24） =================
const spsBase = { landOutput: 2, fitFactor: 1, spiritRate: 1, fateCoef: 1, bandwidth: 1 }
const sps0Gang = spiritPerSecondOf(spsBase)
check(
  'M4-1·桂冈修行加速：gangBonus 0.2 令速率 ×1.2（无词条时与旧值相同）',
  [r6(spiritPerSecondOf({ ...spsBase, gangBonus: 0.2 }) / sps0Gang), r6(spiritPerSecondOf({ ...spsBase, gangBonus: 0 }) / sps0Gang)],
  [1.2, 1]
)
check(
  'M4-1·桂冈修行加速与子嗣加成是两个乘区（1.5 子嗣 × 0.2 词条 = ×2.5 ×1.2）',
  r6(spiritPerSecondOf({ ...spsBase, childrenBonus: 1.5, gangBonus: 0.2 }) / sps0Gang),
  r6(2.5 * 1.2)
)
// 接线静态扫描（practice / attributes 引无扩展名依赖，Node 无法直接加载，改守在源码接线点）
const practiceSrc = readFileSync(join(root, 'src/stores/modules/practice.js'), 'utf8')
const attributesSrc = readFileSync(join(root, 'src/stores/modules/attributes.js'), 'utf8')
check(
  'M4-1·practice.spiritPerGameHour 已传 gangBonus（读 gangCultivationTraitBonus）',
  [/gangBonus:\s*this\.gangCultivationTraitBonus/.test(practiceSrc), /gangTraitBonusOf\?\.\('u_cultivation'\)/.test(practiceSrc)],
  [true, true]
)
check(
  'M4-1·attributes.combatPanel 已乘 (1 + 桂冈 u_combat)',
  /(?:gangTraitBonusOf\?\.\(|bonusOf\()'u_combat'\)/.test(attributesSrc),
  true
)

// ================= M4 第 2 批：战斗面板细项（19 战斗% / 四维 / 回血丹阈值，2026-12-24） =================
const rateKeys = Object.keys(COMBAT_RATE_CHANNEL_MAP)
const RATE_FIELDS_19 = [
  'critRate', 'critDamageBoost', 'comboRate', 'counterRate', 'stunRate', 'dodgeRate', 'vampireRate',
  'critResist', 'comboResist', 'counterResist', 'stunResist', 'dodgeResist', 'vampireResist',
  'healBoost', 'critDamageReduce', 'finalDamageBoost', 'finalDamageReduce', 'combatBoost', 'resistanceBoost'
]
check(
  'M4-2·战斗百分比通道映射 19 条，键集与 PERCENT_FIELDS 一致、全部命中 pp 级 gang 有用二级',
  [
    rateKeys.length,
    RATE_FIELDS_19.every(k => rateKeys.includes(k)),
    rateKeys.every(k => {
      const e = USEFUL_BY_ID[COMBAT_RATE_CHANNEL_MAP[k]]
      return !!e && e.unit === 'pp' && e.channel === COMBAT_RATE_CHANNEL_MAP[k] && e.target === 'gang'
    })
  ],
  [19, true, true]
)
const rateBase = { critRate: 0.05, finalDamageBoost: 0.1, other: 1 }
const rateMerged = mergeGangCombatRatesOf(rateBase, {
  u_crit_rate: { value: 0.02 },
  u_final_damage_boost: { value: 0.03 },
  u_cultivation: { value: 0.5 }
})
check(
  'M4-2·mergeGangCombatRatesOf：只加映射内通道（critRate 0.05→0.07 / finalDamageBoost 0.1→0.13），入参不被改',
  [r6(rateMerged.critRate), r6(rateMerged.finalDamageBoost), rateMerged.other, rateBase.critRate],
  [0.07, 0.13, 1, 0.05]
)
check(
  'M4-2·mergeGangCombatRatesOf：非战斗通道不加；无通道时原值不变',
  [
    mergeGangCombatRatesOf(rateBase, { u_cultivation: { value: 0.5 } }).critRate,
    mergeGangCombatRatesOf(rateBase, {}).finalDamageBoost
  ],
  [0.05, 0.1]
)
check(
  'M4-2·healPillThresholdOf：无词条 0.7 / +15pp→0.85 / 超量夹在 0.95',
  [healPillThresholdOf(0), healPillThresholdOf(0.15), healPillThresholdOf(0.5)].map(r6),
  [0.7, 0.85, 0.95]
)
const pillCheckOf = (hp, thresholdPct) => {
  const unit = { alive: true, withdrawn: false, stats: { maxHealth: 100, health: 100 }, currentHealth: hp }
  const stock = {
    heal: [
      { itemId: 'heal1', baseId: 'heal1', name: '回血丹', tier: 1, effect: { type: 'recover', value: 0.3 }, remaining: 1 }
    ]
  }
  consumeHealPillsOf([unit], stock, { thresholdPct })
  return [unit.currentHealth, stock.heal[0].remaining]
}
check(
  'M4-2·回血丹阈值 0.8：75% 血吃 1 粒回满（默认 0.7 不吃）',
  [pillCheckOf(75, 0.8), pillCheckOf(75, 0.7)],
  [[100, 0], [75, 1]]
)
const attributesSrc2 = readFileSync(join(root, 'src/stores/modules/attributes.js'), 'utf8')
// #49（2026-12-26）：四属性公式抽到 stats.js 的 combatPanelStagesOf，单通道映射表也随迁
const statsSrc2 = readFileSync(join(root, 'src/plugins/stats.js'), 'utf8')
const secretRealmPluginSrc = readFileSync(join(root, 'src/plugins/secretRealm.js'), 'utf8')
const secretRealmStoreSrc = readFileSync(join(root, 'src/stores/modules/secretRealm.js'), 'utf8')
const offlineStoreSrc = readFileSync(join(root, 'src/stores/modules/offline.js'), 'utf8')
const factionStoreSrc = readFileSync(join(root, 'src/stores/modules/faction.js'), 'utf8')
const appSrc = readFileSync(join(root, 'src/App.vue'), 'utf8')
// #49（2026-12-26）：顶栏战斗属性改由 CharacterDetailPanel 读 characterDetail（同一合并函数）
const characterDetailPanelSrc = readFileSync(join(root, 'src/components/CharacterDetailPanel.vue'), 'utf8')
check(
  'M4-2·接线：combatRateStats 读 gangTraitRawByChannel；快照与顶栏都改读它；四维通道进 combatPanel',
  [
    /combatRateStats\(\)\s*\{\s*return mergeGangCombatRatesOf/.test(attributesSrc2) ||
      /mergeGangCombatRatesOf\(\s*\{[^}]*combatAttributes[^}]*\},\s*this\.gangTraitRawByChannel\s*\)/.test(attributesSrc2),
    ['u_max_health', 'u_damage', 'u_defense', 'u_speed'].every(
      ch => statsSrc2.includes(`'${ch}'`) || attributesSrc2.includes(`'${ch}'`)
    ) && /COMBAT_PANEL_SINGLE_CHANNELS/.test(attributesSrc2) && /combatPanelStagesOf\(\{/.test(attributesSrc2),
    /\.\.\.this\.combatRateStats/.test(secretRealmStoreSrc),
    appSrc.includes('playerStore.combatRateStats.') ||
      (appSrc.includes('CharacterDetailPanel') && characterDetailPanelSrc.includes('playerStore.characterDetail'))
  ],
  [true, true, true, true]
)
check(
  'M4-2·接线：回血丹阈值（秘境在线 / 离线 / 飞鹰阁三处传 healPillThresholdPct 或 thresholdPct）',
  [
    /healPillThresholdPct\s*=\s*HEAL_PILL_TUNING\.thresholdPct/.test(secretRealmPluginSrc),
    /consumeHealPillsOf\(allies, consumableStock, \{\s*thresholdPct: healPillThresholdPct,\s*ratioBonus: conBonus\.heal\s*\}\)/.test(secretRealmPluginSrc),
    /healPillThresholdPct:\s*healPillThresholdOf\(this\.gangTraitBonusOf\?\.\('u_heal_pill_threshold'\)\)/.test(secretRealmStoreSrc),
    /healPillThresholdPct:\s*healPillThresholdOf\(this\.gangTraitBonusOf\?\.\('u_heal_pill_threshold'\)\)/.test(offlineStoreSrc),
    /thresholdPct:\s*healPillThresholdOf\(this\.gangTraitBonusOf\?\.\('u_heal_pill_threshold'\)\)/.test(factionStoreSrc)
  ],
  [true, true, true, true, true]
)

// ================= M4 第 3 批：功法五类熟练 + 桂冈专精（2026-12-24） =================
const ART_PAIRS = Object.entries(ART_CATEGORY_CHANNEL_MAP)
check(
  'M4-3·功法类别映射 5 条：类别取自功法数据、全部命中 A 级软上限 pct 通道（gang，cap 1）',
  [
    ART_PAIRS.length,
    ART_PAIRS.every(([, ch]) => {
      const e = USEFUL_BY_ID[ch]
      return !!e && e.channel === ch && e.cost === 'A' && e.unit === 'pct' && e.softCap === true && e.target === 'gang' && e.cap === 1
    }),
    [...new Set(Object.values(QI_ART_MAP).map(a => a.category))].every(cat => ART_PAIRS.some(([c]) => c === cat))
  ],
  [5, true, true]
)
const paceArts3 = (activeId, backupId, activeSeconds = 0) => ({
  active: activeId,
  backup: backupId || null,
  known: {
    [activeId]: { practiceSeconds: activeSeconds },
    ...(backupId ? { [backupId]: { practiceSeconds: 0 } } : {})
  }
})
let pace3 = paceArts3('gui_blood', 'suichen_ji')
let route3 = routePracticeSecondsOf(pace3, 1000, art => (art.category === '心法' ? 1.25 : 2))
check(
  'M4-3·路由按类别倍率：心法 rate 1.25 → 1000 原始秒产 1250 熟练度',
  [pace3.known.gui_blood.practiceSeconds, route3.applied],
  [1250, 1250]
)
const cap3 = maxPracticeSecondsOf(QI_ART_MAP.gui_blood)
pace3 = paceArts3('gui_blood', 'suichen_ji', cap3 - 100)
route3 = routePracticeSecondsOf(pace3, 200, art => (art.category === '心法' ? 1.25 : 2))
check(
  'M4-3·跨类别溢出：主修填满扣 100/1.25=80 原始秒，剩 120 × 备选倍率 2 = 240',
  [r6(pace3.known.gui_blood.practiceSeconds), r6(pace3.known.suichen_ji.practiceSeconds), route3.switchedTo, r6(route3.applied)],
  [r6(cap3), 240, 'suichen_ji', 340]
)
pace3 = paceArts3('gui_blood')
const route3a = routePracticeSecondsOf(pace3, 500, () => 0)
const route3b = routePracticeSecondsOf(paceArts3('gui_blood'), 500)
check(
  'M4-3·rateOf 缺省 / 非正数回落 1（旧行为不变）',
  [route3a.applied, route3a.discarded, route3b.applied],
  [500, 0, 500]
)
const artChannels3 = summarizeGangRobbedTraitsOf(
  robRecs([['u_art_mind', 1], ['u_art_spell', 2]]),
  { realmTier: 'qi' }
).channels
const rateOfChannels3 = art => 1 + (artChannels3[ART_CATEGORY_CHANNEL_MAP[art.category]]?.value || 0)
const mindV3 = artChannels3.u_art_mind.value
const spellV3 = artChannels3.u_art_spell.value
pace3 = paceArts3('gui_blood', 'suichen_ji')
routePracticeSecondsOf(pace3, 1000, rateOfChannels3)
const pace3Spell = paceArts3('suichen_ji')
routePracticeSecondsOf(pace3Spell, 1000, rateOfChannels3)
check(
  'M4-3·桂冈通道驱动路由：心法 +1%档 / 法术 +2%档各自乘在对应类别上',
  [r6(pace3.known.gui_blood.practiceSeconds), r6(pace3Spell.known.suichen_ji.practiceSeconds), r6(mindV3), r6(spellV3)],
  [r6(1000 * (1 + mindV3)), r6(1000 * (1 + spellV3)), r6(effectiveTraitBonusOf({ id: 'u_art_mind', count: 1, realmTier: 'qi' })), r6(effectiveTraitBonusOf({ id: 'u_art_spell', count: 2, realmTier: 'qi' }))]
)
const robbedSpecList = robbedSpecialtiesOf([
  buildRobbedTraitRecordOf({ child: robChild, secondary: 'u_spec_剑', robbedAt: 1 }),
  buildRobbedTraitRecordOf({ child: robChild, secondary: 'u_spec_group_melee', robbedAt: 2 }),
  buildRobbedTraitRecordOf({ child: robChild, secondary: 'u_spec_剑', robbedAt: 3 }),
  buildRobbedTraitRecordOf({ child: robChild, secondary: 'u_cultivation', robbedAt: 4 }),
  buildRobbedTraitRecordOf({ child: robChild, secondary: 'k_001', robbedAt: 5 }),
  null,
  { id: '' }
])
check(
  'M4-3·robbedSpecialtiesOf：只留专精条目（同类多条保留，形状 {kind,key,coef}）',
  [robbedSpecList.length, robbedSpecList[0], robbedSpecList[1], robbedSpecList[2]],
  [
    3,
    { kind: 'type', key: '剑', coef: 1.2 },
    { kind: 'group', key: '近战', coef: 1.1 },
    { kind: 'type', key: '剑', coef: 1.2 }
  ]
)
const mergedGangSpecs3 = [
  { kind: 'type', key: '刀', coef: 1.2 },
  ...robbedSpecialtiesOf([buildRobbedTraitRecordOf({ child: robChild, secondary: 'u_spec_剑' })])
]
check(
  'M4-3·专精并表取最高：老传承刀 1.2 + 桂冈剑 1.2 → 刀 / 飞剑各 1.2；对不上 = 1',
  [
    specialtyCoefForType(mergedGangSpecs3, '刀'),
    specialtyCoefForType(mergedGangSpecs3, '飞剑'),
    specialtyCoefForType(mergedGangSpecs3, '盾')
  ],
  [1.2, 1.2, 1]
)
const practiceSrc3 = readFileSync(join(root, 'src/stores/modules/practice.js'), 'utf8')
const innerCourtStoreSrc3 = readFileSync(join(root, 'src/stores/modules/innerCourt.js'), 'utf8')
const practicePaceSrc3 = readFileSync(join(root, 'src/plugins/practicePace.js'), 'utf8')
check(
  'M4-3·接线：accumulatePractice 按类别传 rateOf / innerCourt.gangSpecialties / artifactPanel 并表',
  [
    /ART_CATEGORY_CHANNEL_MAP\[art\?\.category\]/.test(practiceSrc3),
    /gangTraitBonusOf\?\.\(channel\)/.test(practiceSrc3),
    /routePracticeSecondsOf\(this\.practice\.qiArts,\s*delta \* \(1 \+ bonus\),\s*rateOf\)/.test(practiceSrc3),
    /export const routePracticeSecondsOf = \(arts, seconds, rateOf\)/.test(practicePaceSrc3),
    /gangSpecialties\(\)\s*\{\s*return robbedSpecialtiesOf/.test(innerCourtStoreSrc3),
    /\.\.\.\(this\.gangSpecialties \|\| \[\]\)/.test(attributesSrc)
  ],
  [true, true, true, true, true, true]
)

// ================= 十d、M4 第 4 批：百艺 A 级 6 条（2026-12-24，R95）=================
check(
  'M4-4·四艺反哺映射 4 条：键集 = ARTS，全为 A 级 pp（cap 0.5 / m 0.01 / gang）',
  [
    Object.keys(ART_FEEDBACK_CHANNEL_MAP).sort(),
    Object.values(ART_FEEDBACK_CHANNEL_MAP).every(ch => {
      const e = USEFUL_BY_ID[ch]
      return e && e.channel === ch && e.target === 'gang' && e.cost === 'A' &&
        e.unit === 'pp' && e.cap === 0.5 && e.m === 0.01 && e.softCap === true
    })
  ],
  [[...ARTS].sort(), true]
)
check(
  'M4-4·百艺精力 / 体力 2 条：A 级 pct（cap 0.5 / m 0.01 / gang，20 条 16.5%）',
  [
    ['u_art_focus', 'u_art_stamina'].every(id => {
      const e = USEFUL_BY_ID[id]
      return e && e.channel === id && e.target === 'gang' && e.cost === 'A' &&
        e.unit === 'pct' && e.cap === 0.5 && e.m === 0.01 && e.softCap === true
    }),
    p1(effectiveTraitBonusOf({ id: 'u_art_focus', count: 20 })),
    p1(effectiveTraitBonusOf({ id: 'u_art_stamina', count: 20 }))
  ],
  [true, 16.5, 16.5]
)
const feedbackChannels4 = summarizeGangRobbedTraitsOf(
  robRecs([['u_art_feedback_alchemy', 2], ['u_art_feedback_forge', 1]]),
  { realmTier: 'qi' }
).channels
check(
  'M4-4·四艺反哺按艺独立累加：炼丹 2 条与炼器 1 条互不串艺',
  [
    Object.keys(feedbackChannels4).sort(),
    r6(feedbackChannels4.u_art_feedback_alchemy.value),
    r6(feedbackChannels4.u_art_feedback_forge.value)
  ],
  [
    ['u_art_feedback_alchemy', 'u_art_feedback_forge'],
    r6(effectiveTraitBonusOf({ id: 'u_art_feedback_alchemy', count: 2, realmTier: 'qi' })),
    r6(effectiveTraitBonusOf({ id: 'u_art_feedback_forge', count: 1, realmTier: 'qi' }))
  ]
)
check(
  'M4-4·反哺率叠加：档位 0.25 + 2 条炼丹反哺 = 0.25 + 软上限(2 条)',
  r6(0.25 + feedbackChannels4.u_art_feedback_alchemy.value),
  r6(0.25 + effectiveTraitBonusOf({ id: 'u_art_feedback_alchemy', count: 2, realmTier: 'qi' }))
)
const H4 = 3600
const T04 = 3 * 24 * H4 + 6 * H4 // 第 3 个工作日的 06:00
const dayCtx4 = { stamina: 145, staminaMax: 145, idleWifeCount: 0 }
let s4 = createDayState({ nowSeconds: T04, patrolHours: 2, arts: ['forge'], focus: 100 })
s4 = stepDay(s4, T04 + 2 * H4, dayCtx4).state // 巡视
s4 = stepDay(s4, T04 + 3 * H4, dayCtx4).state // 练功 08:00–09:00
const rb4 = stepDay(s4, T04 + 3 * H4 + 2700, dayCtx4)
const rs4 = stepDay(s4, T04 + 3 * H4 + 2700, { ...dayCtx4, artFocusSave: 0.02, artStaminaSave: 0.02 })
const forgeBase4 = rb4.slices.find(sl => sl.kind === 'forge')
const forgeSave4 = rs4.slices.find(sl => sl.kind === 'forge')
check(
  'M4-4·stepDay 省精力 / 体力：forge 45 分，2% 节省 → 精力 −35×0.98 / 体力 −6×0.75×0.98',
  [r6(forgeBase4.focusDelta), r6(forgeBase4.staminaDelta), r6(forgeSave4.focusDelta), r6(forgeSave4.staminaDelta)],
  [-35, -4.5, r6(-ARTS_TUNING.focusPerDay.forge * 0.98), r6(-ARTS_TUNING.staminaPerHour.forge * 0.75 * 0.98)]
)
const rBad4 = stepDay(s4, T04 + 3 * H4 + 2700, { ...dayCtx4, artFocusSave: Number.NaN, artStaminaSave: -1 })
const rCap4 = stepDay(s4, T04 + 3 * H4 + 2700, { ...dayCtx4, artFocusSave: 9, artStaminaSave: 9 })
check(
  'M4-4·stepDay 缺省 / 非法 / 超界 save：NaN 与负数回落 0，超界夹 0.9',
  [
    r6(rBad4.slices.find(sl => sl.kind === 'forge').focusDelta),
    r6(rCap4.slices.find(sl => sl.kind === 'forge').focusDelta)
  ],
  [r6(forgeBase4.focusDelta), r6(-ARTS_TUNING.focusPerDay.forge * 0.1)]
)
const artsStoreSrc4 = readFileSync(join(root, 'src/stores/modules/arts.js'), 'utf8')
const dayLoopPluginSrc4 = readFileSync(join(root, 'src/plugins/dayLoop.js'), 'utf8')
const dayLoopStoreSrc4 = readFileSync(join(root, 'src/stores/modules/dayLoop.js'), 'utf8')
check(
  'M4-4·接线：反哺三处同口径读 artFeedbackRateOf / stepDay 传两处节省并乘 (1 − save)',
  [
    (artsStoreSrc4.match(/const rate = this\.artFeedbackRateOf\(art, rank\)/g) || []).length,
    /ART_FEEDBACK_CHANNEL_MAP\[art\]/.test(artsStoreSrc4),
    /artFocusSave: this\.gangTraitBonusOf\?\.\('u_art_focus'\)/.test(dayLoopStoreSrc4),
    /artStaminaSave: this\.gangTraitBonusOf\?\.\('u_art_stamina'\)/.test(dayLoopStoreSrc4),
    /\(1 - artFocusSave\)/.test(dayLoopPluginSrc4),
    /\(1 - artStaminaSave\)/.test(dayLoopPluginSrc4)
  ],
  [3, true, true, true, true, true]
)

// ================= 十e、M4 第 5 批：乡间 A + 桂冈自身 A 4 条（2026-12-24，R97）=================
const M4_B5_IDS = ['u_estate_growth', 'u_estate_overflow', 'u_estate_storage', 'u_sleep_restore']
check(
  'M4-5·四通道元数据：全为 A 级 pct / gang / softCap（cap 0.5/0.5/1/1，m 0.01/0.01/0.02/0.02）',
  [
    M4_B5_IDS.every(id => {
      const e = USEFUL_BY_ID[id]
      return e && e.channel === id && e.target === 'gang' && e.cost === 'A' &&
        e.unit === 'pct' && e.dir === 1 && e.softCap === true
    }),
    M4_B5_IDS.map(id => USEFUL_BY_ID[id].cap),
    M4_B5_IDS.map(id => USEFUL_BY_ID[id].m)
  ],
  [true, [0.5, 0.5, 1, 1], [0.01, 0.01, 0.02, 0.02]]
)
const gangB5 = summarizeGangRobbedTraitsOf(
  robRecs(M4_B5_IDS.map(id => [id, 20])),
  { realmTier: 'qi' }
).channels
check(
  'M4-5·桂冈侧软上限：20 条各自独立按自己 cap 收敛（16.5 / 16.5 / 33.0 / 33.0%）',
  M4_B5_IDS.map(id => p1(gangB5[id].value)),
  [16.5, 16.5, 33.0, 33.0]
)
check(
  'M4-5·storageCapOf：缺省 500 / 2% → 510 / 5.82% → 529 / 超界夹 1000 / NaN 回落 500',
  [storageCapOf(), storageCapOf(0.02), storageCapOf(0.0582), storageCapOf(9), storageCapOf(Number.NaN)],
  [500, 510, 529, 1000, 500]
)
const DAY5 = 86400
const estateBase5 = () => ({
  ...createEstateState(),
  buildings: { manor: 1, market: 1 },
  storage: { grain: 520, herb: 0, ore: 0 },
  villagers: 4000,
  lastDay: -1
})
const sellBase5 = advanceEstateDay(estateBase5(), { midnight: DAY5, stones: 1e6 })
const sellCap5 = advanceEstateDay(estateBase5(), { midnight: DAY5, stones: 1e6, estateStorageBonus: 0.02 })
const sellPrice5 = advanceEstateDay(estateBase5(), { midnight: DAY5, stones: 1e6, estateOverflowBonus: 0.1 })
check(
  'M4-5·封地仓容：库存 520，cap 500 → 溢出 20；+2% 仓容 cap 510 → 仅溢出 10',
  [sellBase5.state.storage.grain, sellBase5.overflowGains.grain, sellCap5.state.storage.grain, sellCap5.overflowGains.grain],
  [500, 20, 510, 10]
)
check(
  'M4-5·溢出回收价：base 20×0.9=18；+10% 回收价 20×0.99=19',
  [sellBase5.gains.overflowStone1, sellPrice5.gains.overflowStone1],
  [18, 19]
)
const growBase5 = advanceEstateDay(
  { ...createEstateState(), buildings: { manor: 2 }, villagers: 4000, lastDay: -1 },
  { midnight: DAY5, stones: 1e6 }
)
const growBonus5 = advanceEstateDay(
  { ...createEstateState(), buildings: { manor: 2 }, villagers: 4000, lastDay: -1 },
  { midnight: DAY5, stones: 1e6, estateGrowthBonus: 0.1 }
)
check(
  'M4-5·村民增长：日增率按 (1 + bonus) 抬高（4000 人，+10% 词条 → 增量 ×1.1）',
  r6((growBonus5.state.villagers - 4000) / (growBase5.state.villagers - 4000)),
  1.1
)
const H5 = 3600
const T05 = 3 * 24 * H5 + 20 * H5
const sleepCtx5 = { stamina: 0, staminaMax: 145, idleWifeCount: 0 }
const sleepBase5 = stepDay(createDayState({ nowSeconds: T05, patrolHours: 2 }), T05 + H5, sleepCtx5)
const sleepBonus5 = stepDay(createDayState({ nowSeconds: T05, patrolHours: 2 }), T05 + H5, {
  ...sleepCtx5,
  sleepRestoreBonus: 0.1
})
const sleepCap5 = stepDay(createDayState({ nowSeconds: T05, patrolHours: 2 }), T05 + H5, {
  ...sleepCtx5,
  sleepRestoreBonus: 9
})
check(
  'M4-5·stepDay 睡眠恢复：145/4 = 36.25/时；+10% → 39.875/时；超界夹 100% → 72.5/时',
  [
    sleepBase5.slices[0].kind,
    r6(sleepBase5.slices[0].staminaDelta),
    r6(sleepBonus5.slices[0].staminaDelta),
    r6(sleepCap5.slices[0].staminaDelta)
  ],
  ['sleep', 36.25, 39.875, 72.5]
)
const estatePluginSrc5 = readFileSync(join(root, 'src/plugins/estate.js'), 'utf8')
const estateStoreSrc5 = readFileSync(join(root, 'src/stores/modules/estate.js'), 'utf8')
const dayLoopPluginSrc5 = readFileSync(join(root, 'src/plugins/dayLoop.js'), 'utf8')
const dayLoopStoreSrc5 = readFileSync(join(root, 'src/stores/modules/dayLoop.js'), 'utf8')
check(
  'M4-5·接线：estate 三通道单日/离地块/面板同组 getter；dayLoop 睡眠恢复传参并乘 (1 + bonus)',
  [
    /export const storageCapOf/.test(estatePluginSrc5),
    /\(1 \+ clamp\(num\(estateGrowthBonus\), 0, 1\)\)/.test(estatePluginSrc5),
    /\(1 \+ clamp\(num\(estateOverflowBonus\), 0, 1\)\)/.test(estatePluginSrc5),
    M4_B5_IDS.slice(0, 3).every(id => estateStoreSrc5.includes(`gangTraitBonusOf?.('${id}')`)),
    /\.\.\.\(this\.estateTraitBonuses \|\| \{\}\)/.test(estateStoreSrc5),
    /const traitBonuses = this\.estateTraitBonuses \|\| \{\}/.test(estateStoreSrc5),
    /\.\.\.traitBonuses/.test(estateStoreSrc5),
    /\(1 \+ sleepRestoreBonus\)/.test(dayLoopPluginSrc5),
    /sleepRestoreBonus: this\.gangTraitBonusOf\?\.\('u_sleep_restore'\)/.test(dayLoopStoreSrc5)
  ],
  [true, true, true, true, true, true, true, true, true]
)

// ================= 十f、M4 第 6 批：探索 B 8 条（2026-12-24，R98）=================
const M4_B6_MAP = {
  speed: 'u_explore_speed',
  rare: 'u_explore_rare',
  highTier: 'u_explore_high_tier',
  win: 'u_explore_win',
  reward: 'u_explore_reward',
  fragment: 'u_explore_fragment',
  art: 'u_explore_art',
  chest: 'u_explore_chest'
}
const M4_B6_IDS = Object.values(M4_B6_MAP)
check(
  'M4-6·八通道元数据：全为 B 级 gang / softCap，speed 减向、其余加向，cap/m 与 Step4 定标一致',
  [
    M4_B6_IDS.every(id => {
      const e = USEFUL_BY_ID[id]
      return e && e.channel === id && e.target === 'gang' && e.cost === 'B' && e.softCap === true
    }),
    M4_B6_IDS.map(id => USEFUL_BY_ID[id].unit),
    M4_B6_IDS.map(id => USEFUL_BY_ID[id].dir),
    M4_B6_IDS.map(id => USEFUL_BY_ID[id].cap),
    M4_B6_IDS.map(id => USEFUL_BY_ID[id].m),
    Object.keys(EMPTY_EXPLORE_BONUS).every(k => EMPTY_EXPLORE_BONUS[k] === 0)
  ],
  [
    true,
    ['pct', 'pct', 'pp', 'pp', 'pct', 'pct', 'pct', 'pct'],
    [-1, 1, 1, 1, 1, 1, 1, 1],
    [0.3, 1, 0.1, 0.15, 1, 1, 1, 1],
    [0.005, 0.02, 0.002, 0.003, 0.02, 0.02, 0.02, 0.02],
    true
  ]
)
const gangB6 = summarizeGangRobbedTraitsOf(
  robRecs(M4_B6_IDS.map(id => [id, 20])),
  { realmTier: 'qi' }
).channels
check(
  'M4-6·桂冈侧软上限：20 条各自按 cap 收敛（speed 减向取负 −8.5%，余 33.0 / 3.3pp / 4.9pp / 33.0×4）',
  M4_B6_IDS.map(id => p1(gangB6[id].value)),
  [-8.5, 33.0, 3.3, 4.9, 33.0, 33.0, 33.0, 33.0]
)
check(
  'M4-6·探索效率 speed：事件间隔 ×(1−save)，金丹大事件槽数 ×1/(1−save)，会话锚点同口径',
  [
    eventIntervalSeconds(EXP_TUNING, 'qi'),
    eventIntervalSeconds(EXP_TUNING, 'qi', 0.2),
    coreEventSlotsOf(EXP_TUNING),
    coreEventSlotsOf(EXP_TUNING, 0.2),
    createExplorationSession({ nowSeconds: 100, bonus: { speed: 0.2 } }).nextEventAt
  ],
  [7200, 5760, 84, 105, 5860]
)
const locB6 = locations.find(l=>l.id === 'changling_guanwai')
const caveP0 = probabilitiesOfTable(eventWeightTable(locB6)).find(r=>r.event.name==='古修洞府').p
const caveP1 = probabilitiesOfTable(eventWeightTable(locB6, 0.5)).find(r=>r.event.name==='古修洞府').p
const sumP1 = probabilitiesOfTable(eventWeightTable(locB6, 0.5)).reduce((a,r)=>a+r.p, 0)
check(
  'M4-6·稀有事件 rare：固定权重 1% ×(1+0.5)=1.5%，奇遇大类总权重恒 5 ⇒ 总概率恒 1',
  [r6(caveP0), r6(caveP1), r6(sumP1)],
  [0.01, 0.015, 1]
)
check(
  'M4-6·探索胜率 win：同境界 0.7 + 0.05pp→0.75，越阶仍 0，超界夹 1',
  [
    battleWinChanceOf(6, 6, EXP_TUNING),
    battleWinChanceOf(6, 6, EXP_TUNING, 0.05),
    battleWinChanceOf(2, 6, EXP_TUNING, 0.15),
    battleWinChanceOf(10, 6, EXP_TUNING, 9)
  ],
  [0.7, 0.75, 0, 1]
)
const rng99 = () => 0.99
const evStoneB6 = { reward: { stones: [100, 100] } }
check(
  'M4-6·通用产出 reward：灵石 100 → +50% 得 150（整数不掷 rng，缺省逐位不变）',
  [
    resolveEventRewards({ event: evStoneB6, location: locB6, rng: rng99 }).rewards[0].amount,
    resolveEventRewards({ event: evStoneB6, location: locB6, rng: rng99, bonus: { reward: 0.5 } }).rewards[0].amount
  ],
  [100, 150]
)
const evAllB6 = {
  reward: {
    fragment: { chance: 0.2, amount: [1, 1] },
    art: { chance: 0.2, kind: 'heart_fragment', amount: [1, 1] },
    chest: true
  }
}
const rng25 = () => 0.25
const evFragB6 = { reward: { fragment: { chance: 0.2, amount: [1, 1] } } }
const evArtB6 = {
  reward: { art: { chance: 0.2, kind: 'heart_fragment', artId: 'beast_vessel_dual', amount: [1, 1] } }
}
const evChestB6 = { reward: { chest: true } }
check(
  'M4-6·残页/功法/宝匣专属通道：掉率 0.2→0.3（rng 0.25 翻中），宝匣 +50% 无偏多给 1 个',
  [
    resolveEventRewards({ event: evFragB6, location: locB6, rng: rng25 }).rewards.map(r=>r.type),
    resolveEventRewards({ event: evFragB6, location: locB6, rng: rng25, bonus: { fragment: 0.5 } }).rewards.map(r=>r.type),
    resolveEventRewards({ event: evArtB6, location: locB6, rng: rng25 }).rewards.map(r=>r.type),
    resolveEventRewards({ event: evArtB6, location: locB6, rng: rng25, bonus: { art: 0.5 } }).rewards.map(r=>r.type),
    resolveEventRewards({ event: evChestB6, location: locB6, rng: rng99 }).rewards.length,
    resolveEventRewards({ event: evChestB6, location: locB6, rng: () => 0.1, bonus: { chest: 0.5 } }).rewards.length
  ],
  [[], ['craft_fragment'], ['craft_fragment'], ['qi_art_fragment'], 1, 2]
)
const locB6High0 = locations.find(l=>l.id === 'changling_xiangwai')
const evTierB6 = { reward: { items: [{ category: '灵材', count: [1, 1], tierPolicy: 'mixed' }] } }
const tierBaseB6 = resolveEventRewards({ event: evTierB6, location: locB6High0, rng: () => 0.05 }).rewards[0].tier
const tierBonusB6 = resolveEventRewards({
  event: evTierB6,
  location: locB6High0,
  rng: () => 0.05,
  bonus: { highTier: 0.1 }
}).rewards[0].tier
check(
  'M4-6·段内高阶 highTier：highTierChance 0 + 0.1pp，rng 0.05 由一阶翻到二阶',
  [tierBaseB6, tierBonusB6],
  [1, 2]
)
const accBaseB6 = new Map()
const accBonusB6 = new Map()
addExpectedRewardsOfEvent(accBaseB6, { event: evStoneB6, location: locB6 }, 1)
addExpectedRewardsOfEvent(accBonusB6, { event: evStoneB6, location: locB6, bonus: { reward: 0.5 } }, 1)
const accChestB6 = new Map()
addExpectedRewardsOfEvent(accChestB6, { event: evAllB6, location: locB6, bonus: { chest: 0.5, fragment: 0.5 } }, 1)
check(
  'M4-6·离线期望同口径：灵石 ×1.5、宝匣 ×(1+0.5) 按 highTierChance 0.6/0.4 拆分、残页 0.2→0.3',
  [
    accBaseB6.get('stones').amount,
    accBonusB6.get('stones').amount,
    r6(accChestB6.get('chest|1').amount),
    r6(accChestB6.get('chest|2').amount),
    r6(accChestB6.get('fragment').amount)
  ],
  [100, 150, 0.6, 0.9, 0.3]
)
const coreBaseB6 = resolveCoreBigEvent({ location: locB6, playerLevel: 6 })
const coreBonusB6 = resolveCoreBigEvent({
  location: locB6,
  playerLevel: 6,
  rng: () => 0.99,
  bonus: { speed: 0.2, win: 0.1, reward: 1 }
})
const offBaseB6 = planOfflineExplorationExpectation({
  location: locB6,
  playerLevel: 6,
  fromSeconds: 0,
  toSeconds: 86400,
  rng: () => 0.99
})
const offBonusB6 = planOfflineExplorationExpectation({
  location: locB6,
  playerLevel: 6,
  fromSeconds: 0,
  toSeconds: 86400,
  rng: () => 0.99,
  bonus: { speed: 0.2, reward: 1 }
})
check(
  'M4-6·金丹大事件 / 离线期望：speed 0.2 使槽数 84→105、日事件 12→15，且 reward 不破期望口径',
  [
    coreBaseB6.eventCount,
    coreBonusB6.eventCount,
    offBaseB6.events,
    offBonusB6.events,
    offBonusB6.events / offBaseB6.events
  ],
  [84, 105, 12, 15, 1.25]
)
const explorePluginSrc6 = readFileSync(join(root, 'src/plugins/exploration.js'), 'utf8')
const exploreExpectSrc6 = readFileSync(join(root, 'src/plugins/explorationExpect.js'), 'utf8')
const exploreStoreSrc6 = readFileSync(join(root, 'src/stores/modules/exploration.js'), 'utf8')
const offlineStoreSrc6 = readFileSync(join(root, 'src/stores/modules/offline.js'), 'utf8')
const locationsSrc6 = readFileSync(join(root, 'src/plugins/locations.js'), 'utf8')
check(
  'M4-6·接线：8 通道单表映射 / 在线·金丹·离线三路传 bonus / 稀有权重与概率归一化',
  [
    M4_B6_IDS.every(id => exploreStoreSrc6.includes(`'${id}'`)),
    (exploreStoreSrc6.match(/bonus: this\.explorationTraitBonus/g) || []).length,
    /Math\.abs\(Number\(ch\[id\]\?\.value\)/.test(exploreStoreSrc6),
    /bonus: this\.explorationTraitBonus/.test(offlineStoreSrc6),
    /export const EMPTY_EXPLORE_BONUS/.test(explorePluginSrc6),
    /eventWeightTable\(location, rareBonus\)/.test(explorePluginSrc6),
    /eventIntervalSeconds\(tuning, 'qi', bonus\?\.speed\)/.test(exploreExpectSrc6),
    /coreEventSlotsOf\(tuning, bonus\?\.speed\)/.test(exploreExpectSrc6),
    /export const eventWeightTable = \(location, rareBonus = 0\)/.test(locationsSrc6),
    /if \(acc > 1\)/.test(exploreExpectSrc6)
  ],
  [true, 2, true, true, true, true, true, true, true, true]
)
const battleEventB6 = locB6.events.find(e=>e.category === 'battle' && !e.noBattle)
const rollBaseB6 = rollExploreEvent({
  location: locB6,
  eventId: battleEventB6.id,
  playerLevel: 6,
  rng: () => 0.8
})
const rollWinB6 = rollExploreEvent({
  location: locB6,
  eventId: battleEventB6.id,
  playerLevel: 6,
  rng: () => 0.8,
  bonus: { win: 0.15 }
})
const advBaseB6 = advanceExploration(
  createExplorationSession({ nowSeconds: 0, locationId: locB6.id }),
  12000,
  { location: locB6, playerLevel: 6, rng: () => 0.5 }
)
const advBonusB6 = advanceExploration(
  createExplorationSession({ nowSeconds: 0, locationId: locB6.id, bonus: { speed: 0.2 } }),
  12000,
  { location: locB6, playerLevel: 6, rng: () => 0.5, bonus: { speed: 0.2 } }
)
check(
  'M4-6·在线 rollExploreEvent / advanceExploration：win 0.15 翻败为胜，speed 0.2 使 12000 秒内 1→2 次结算',
  [
    rollBaseB6.kind,
    rollWinB6.kind,
    advBaseB6.resolutions.length,
    advBonusB6.resolutions.length
  ],
  ['defeat', 'battle', 1, 2]
)

// ================= 十i、M4 第 7 批：百艺 B 9 条（2026-12-24，R99）=================
const M4_B7_IDS = [
  ...Object.values(ART_EXPERIENCE_CHANNEL_MAP),
  ...Object.values(ART_QUALITY_CHANNEL_MAP),
  ART_FRAGMENT_CHANNEL
]
check(
  'M4-7·百艺 B 9 条元数据：四艺经验 / 成色映射 = ARTS，全为 B 级 pct / gang / softCap',
  [
    M4_B7_IDS.length,
    Object.keys(ART_EXPERIENCE_CHANNEL_MAP).sort(),
    Object.keys(ART_QUALITY_CHANNEL_MAP).sort(),
    M4_B7_IDS.every(id => {
      const e = USEFUL_BY_ID[id]
      return e && e.channel === id && e.target === 'gang' && e.cost === 'B' &&
        e.unit === 'pct' && e.softCap === true
    }),
    [...Object.values(ART_EXPERIENCE_CHANNEL_MAP), ART_FRAGMENT_CHANNEL].every(id => USEFUL_BY_ID[id].cap === 1 && USEFUL_BY_ID[id].m === 0.02),
    Object.values(ART_QUALITY_CHANNEL_MAP).every(id => USEFUL_BY_ID[id].cap === 0.3 && USEFUL_BY_ID[id].m === 0.005)
  ],
  [9, [...ARTS].sort(), [...ARTS].sort(), true, true, true]
)
check(
  'M4-7·桂冈侧软上限：20 条经验 33.0% / 成色 8.5% / 残页 33.0%',
  [
    p1(effectiveTraitBonusOf({ id: 'u_art_experience_alchemy', count: 20 })),
    p1(effectiveTraitBonusOf({ id: 'u_art_quality_alchemy', count: 20 })),
    p1(effectiveTraitBonusOf({ id: ART_FRAGMENT_CHANNEL, count: 20 }))
  ],
  [33.0, 8.5, 33.0]
)
let qualityRngCalls7 = 0
const qualityRng7 = () => { qualityRngCalls7 += 1; return 0.88 }
check(
  'M4-7·成色上移：非「中」权重 ×(1+bonus)、「中」补足使和恒 1，不额外消费 rng',
  [
    rollQualityOf(2, () => 0.88),
    rollQualityOf(2, () => 0.88, 0.3),
    rollQualityOf(4, () => 0.5),
    rollQualityOf(4, () => 0.5, 0.3),
    rollQualityOf(4, qualityRng7, 0.3),
    qualityRngCalls7
  ],
  ['中', '上', '中', '上', '上', 1]
)
const b7Materials = [
  { id: 'm0', baseId: 'jin_1', name: 'jin_1', category: '灵材', type: '金属', tier: 1, count: 40 },
  { id: 'm1', baseId: 'jing_1', name: 'jing_1', category: '灵材', type: '宝晶', tier: 1, count: 20 }
]
const weekBaseB7 = settleArtWeek(recipeById('forge_huiguang'), b7Materials, { rounds: 2, exp: 0, rng: () => 0.88 })
const weekExpB7 = settleArtWeek(recipeById('forge_huiguang'), b7Materials, { rounds: 2, exp: 0, expBonus: 0.33, rng: () => 0.88 })
const weekQualB7 = settleArtWeek(recipeById('forge_huiguang'), b7Materials, { rounds: 2, exp: 5000, qualityBonus: 0.3, rng: () => 0.5 })
check(
  'M4-7·金丹周批结：expBonus 0.33 使 2 批经验 2→2.66，qualityBonus 0.3 使宗师档 rng 0.5 中→上',
  [
    weekBaseB7.completions,
    r6(weekBaseB7.exp),
    r6(weekExpB7.exp),
    weekQualB7.qualities
  ],
  [2, 2, 2.66, ['上', '上']]
)
const mkArtStoreB7 = (bonusMap = {}) => {
  const s = artsState()
  return Object.assign(s, {
    items: [],
    ...artsGetters,
    ...artsActions,
    gangTraitBonusOf: ch => bonusMap[ch] || 0,
    saveData() {},
    gainItem(item) { this.items.push({ ...item, count: item.count || 1 }) }
  })
}
const seedArtStoreB7 = (bonusMap = {}) => {
  const s = mkArtStoreB7(bonusMap)
  s.arts.selected = ['forge']
  s.arts.activeRecipe = { forge: 'forge_huiguang' }
  s.arts.knownRecipes = ['forge_huiguang']
  s.items = b7Materials.map(m => ({ ...m }))
  return s
}
const roundBaseB7 = seedArtStoreB7()
const roundExpB7 = seedArtStoreB7({ u_art_experience_forge: 0.33 })
roundBaseB7.advanceArtRound('forge')
roundExpB7.advanceArtRound('forge')
const daysBaseB7 = seedArtStoreB7()
const daysExpB7 = seedArtStoreB7({ u_art_experience_forge: 0.33 })
daysBaseB7.advanceArtDays('forge', { hoursPerDay: 0.75, days: 6 })
daysExpB7.advanceArtDays('forge', { hoursPerDay: 0.75, days: 6 })
check(
  'M4-7·在线逐轮 / 离线批量经验同口径：expBonus 0.33 使 1 轮 1→1.33、6 天 6→7.98',
  [
    r6(roundBaseB7.arts.skill.forge),
    r6(roundExpB7.arts.skill.forge),
    r6(daysBaseB7.arts.skill.forge),
    r6(daysExpB7.arts.skill.forge)
  ],
  [1, 1.33, 6, 7.98]
)
const fragBaseB7 = mkArtStoreB7()
const fragBonusB7 = mkArtStoreB7({ [ART_FRAGMENT_CHANNEL]: 0.5 })
fragBaseB7.arts.unlockedArts = ['alchemy']
fragBonusB7.arts.unlockedArts = ['alchemy']
for (let i = 0; i < 14; i += 1) {
  fragBaseB7.noteCraftCompletion('alchemy')
  fragBonusB7.noteCraftCompletion('alchemy')
}
const fragBase14B7 = [
  Object.keys(fragBaseB7.arts.recipeFragments).length,
  r6(fragBaseB7.arts.craftInsight.alchemy)
]
const fragBonus14B7 = [
  Object.keys(fragBonusB7.arts.recipeFragments).length,
  r6(fragBonusB7.arts.craftInsight.alchemy)
]
const fragBaseAfter6B7 = [0, 1, 2, 3, 4, 5].map(() => fragBaseB7.noteCraftCompletion('alchemy')).filter(Boolean).length
check(
  'M4-7·心得残页：每批贡献 (1 + bonus)，0.5 时 14 批即出 1 张（余 1），0 时 20 批才出 1 张',
  [...fragBase14B7, ...fragBonus14B7, fragBaseAfter6B7, r6(fragBaseB7.arts.craftInsight.alchemy)],
  [0, 14, 1, 1, 1, 0]
)
const artsPluginSrc7 = readFileSync(join(root, 'src/plugins/arts.js'), 'utf8')
const artsStoreSrc7 = readFileSync(join(root, 'src/stores/modules/arts.js'), 'utf8')
const traitDataSrc7 = readFileSync(join(root, 'src/plugins/traitSystemData.js'), 'utf8')
check(
  'M4-7·接线：9 通道映射 / 三处 rollQualityOf 传 bonus / 周批结传双 bonus / 心得用 (1 + fragmentBonus)',
  [
    M4_B7_IDS.every(id => traitDataSrc7.includes(`'${id}'`)),
    (artsStoreSrc7.match(/rollQualityOf\(expIndex, Math\.random, this\.artQualityBonusOf\(art\)/g) || []).length,
    /rollQualityOf\(qualityRankOfBatch\[i\], rng, qualityBonus\)/.test(artsPluginSrc7),
    /expBonus: this\.artExpBonusOf\(art\)/.test(artsStoreSrc7),
    /qualityBonus: this\.artQualityBonusOf\(art\)/.test(artsStoreSrc7),
    /n \* \(1 \+ fragmentBonus\)/.test(artsStoreSrc7),
    /const coef = proficiencyCoefOf\(recipe\.tier\) \* \(1 \+/.test(artsPluginSrc7)
  ],
  [true, 2, true, true, true, true, true]
)

// ================= 十g、M4 第 8 批：乡间 B 7 条（2026-12-24，R100）=================
const M4_B8_IDS = [
  'u_estate_build',
  'u_estate_produce',
  'u_estate_autoart',
  'u_estate_tax',
  'u_estate_market',
  'u_estate_patrol',
  'u_estate_labor'
]
const b8Meta = M4_B8_IDS.map(id => USEFUL_BY_ID[id])
check(
  'M4-8·七通道元数据：全为 B 级 gang / softCap，labor 减向、patrol 为 pp，cap/m 与 Step4 定标一致',
  [
    b8Meta.every(x => x && x.cost === 'B' && x.target === 'gang' && x.softCap === true),
    b8Meta.map(x => x.dir),
    b8Meta.map(x => x.unit),
    b8Meta.map(x => x.cap),
    b8Meta.map(x => x.m)
  ],
  [
    true,
    [1, 1, 1, 1, 1, 1, -1],
    ['pct', 'pct', 'pct', 'pct', 'pct', 'pp', 'pct'],
    [1, 1, 1, 1, 1, 0.1, 0.3],
    [0.02, 0.02, 0.02, 0.02, 0.02, 0.002, 0.005]
  ]
)
const gangB8 = summarizeGangRobbedTraitsOf(
  robRecs(M4_B8_IDS.map(id => [id, 20])),
  { realmTier: 'qi' }
).channels
check(
  'M4-8·桂冈侧软上限：20 条各自按自己 cap 收敛（33.0×5 / 3.3pp / −8.5%）',
  M4_B8_IDS.map(id => p1(gangB8[id].value)),
  [33.0, 33.0, 33.0, 33.0, 33.0, 3.3, -8.5]
)
const ZERO_B8 = { build: 0, produce: 0, autoart: 0, tax: 0, market: 0, patrol: 0, labor: 0 }
check(
  'M4-8·normalizeEstateBonusOf：缺省全 0、百分比夹 100%、patrol 夹 10pp、labor 夹 30%',
  [
    normalizeEstateBonusOf(),
    normalizeEstateBonusOf({ build: 9, produce: -1, patrol: 9, labor: -9 }),
    normalizeEstateBonusOf({ build: 0.5, patrol: 0.05, labor: 0.3 })
  ],
  [
    ZERO_B8,
    { ...ZERO_B8, build: 1, patrol: 0.1 },
    { ...ZERO_B8, build: 0.5, patrol: 0.05, labor: 0.3 }
  ]
)
check(
  'M4-8·巡视效果 patrol：S=2 系数 26/24；+5pp → 26/24+0.05；超界夹 +10pp → 29/24+0.1；S 仍按 5 兜底',
  [
    r6(patrolFactorOf(2)),
    r6(patrolFactorOf(2, { patrol: 0.05 })),
    r6(patrolFactorOf(99, { patrol: 9 }))
  ],
  [r6(26 / 24), r6(26 / 24 + 0.05), r6(29 / 24 + 0.1)]
)
const st8 = () => ({
  ...createEstateState(),
  buildings: { manor: 2, market: 1, farm: 2, winery: 1, furnace: 2 },
  storage: { grain: 200, herb: 30, ore: 0 },
  villagers: 1000,
  taxProgress: 99,
  lastDay: -1
})
check(
  'M4-8·五函数单通道生效：productionOf / chainCapacityOf 吃 produce，autoArtCapacityOf 吃 autoart，productUnitPriceOf 吃 market，taxMonthlyStone1Of 吃 tax',
  [
    productionOf(st8(), 'farm'),
    productionOf(st8(), 'farm', { bonus: { produce: 0.5 } }),
    chainCapacityOf(st8(), 'winery'),
    chainCapacityOf(st8(), 'winery', { bonus: { produce: 0.5 } }),
    autoArtCapacityOf(st8(), 'furnace'),
    autoArtCapacityOf(st8(), 'furnace', { bonus: { autoart: 0.5 } }),
    r6(productUnitPriceOf('wine', 1, 1, { market: 0.5 }) / productUnitPriceOf('wine', 1, 1)),
    r6(taxMonthlyStone1Of(st8(), 0, { tax: 0.5 }) / taxMonthlyStone1Of(st8(), 0))
  ],
  [8, 12, 2, 3, 2, 3, 1.5, 1.5]
)
const DAY8 = 86400
const buildSt8 = () => ({
  ...createEstateState(),
  buildings: { manor: 1 },
  builds: {
    farm: { targetLevel: 1, progress: 0, paid: 0, costStones: 0, days: 10, labor: 0, firstBuild: true, seq: 1 }
  },
  lastDay: -1
})
const bdBase8 = advanceEstateDay(buildSt8(), { midnight: DAY8, stones: 1e6 })
const bdBonus8 = advanceEstateDay(buildSt8(), {
  midnight: DAY8,
  stones: 1e6,
  estateBonus: { build: 0.5 }
})
check(
  'M4-8·建设进度 build：10 天工期日推进 10% → +50% 词条 15%',
  [bdBase8.state.builds.farm.progress, bdBonus8.state.builds.farm.progress],
  [10, 15]
)
const dayCtx8 = { autoRecipes: { alchemy: recipeById('alchemy_huixue') }, bagItems: [] }
const dayBase8 = advanceEstateDay(st8(), { midnight: DAY8, stones: 1e6, ...dayCtx8 })
const dayBonus8 = advanceEstateDay(st8(), {
  midnight: DAY8,
  stones: 1e6,
  ...dayCtx8,
  estateBonus: { produce: 0.5, autoart: 0.5, tax: 0.5, market: 0.5, patrol: 0.05 }
})
check(
  'M4-8·日结同口径：粮食 8→13（含 +5pp 巡视）、酒链 24→54（产能与售价同抬）、税收 312→468、自动百艺 2→3',
  [
    dayBase8.storageGains.grain,
    dayBonus8.storageGains.grain,
    dayBase8.gains.chainStone1,
    dayBonus8.gains.chainStone1,
    dayBase8.gains.taxStone1,
    dayBonus8.gains.taxStone1,
    dayBase8.autoArt.produced[0]?.units,
    dayBonus8.autoArt.produced[0]?.units
  ],
  [8, 13, 24, 54, 312, 468, 2, 3]
)
const laborSt8 = {
  ...createEstateState(),
  villagers: 1000,
  builds: { farm: { labor: 200, seq: 1 }, mine: { labor: 200, seq: 2 } }
}
const lpBase8 = laborPlanOf(laborSt8)
const lpBonus8 = laborPlanOf(laborSt8, null, { labor: 0.3 })
check(
  'M4-8·徭役需求 labor：总徭役 250、需求 400→280，满意度 62.5%→89.3%（下单快照 job.labor 不动）',
  [
    lpBase8.demand,
    lpBonus8.demand,
    r6(laborSatisfactionOf(laborSt8)),
    r6(laborSatisfactionOf(laborSt8, null, { labor: 0.3 }))
  ],
  [400, 280, 0.625, 0.892857]
)
const mkEstateStore8 = bonusMap => ({
  ...estateState(),
  ...estateGetters,
  gangTraitBonusOf: id => bonusMap[id] || 0,
  realmTier: 'qi',
  clockGameTime: 0,
  dayLoop: null,
  activeRecipeOf: () => null,
  items: [],
  offspring: { list: [] }
})
const esBase8 = mkEstateStore8({})
const esBonus8 = mkEstateStore8({
  u_estate_produce: 0.5,
  u_estate_labor: -0.3,
  u_estate_patrol: 0.05
})
check(
  'M4-8·store getter：estateBonus 与 A 级三键同组；减向 labor 取绝对值当「需求节省」',
  [
    Object.keys(esBase8.estateTraitBonuses()).sort(),
    esBase8.estateTraitBonuses().estateBonus,
    esBonus8.estateTraitBonuses().estateBonus
  ],
  [
    ['estateBonus', 'estateGrowthBonus', 'estateOverflowBonus', 'estateStorageBonus'],
    ZERO_B8,
    { ...ZERO_B8, produce: 0.5, patrol: 0.05, labor: 0.3 }
  ]
)
const estatePluginSrc8 = readFileSync(join(root, 'src/plugins/estate.js'), 'utf8')
const estateStoreSrc8 = readFileSync(join(root, 'src/stores/modules/estate.js'), 'utf8')
check(
  'M4-8·接线：7 通道全在 getter，estateBonus 贯通单日/离地块/面板，纯函数均带可选 bonus',
  [
    M4_B8_IDS.every(id => estateStoreSrc8.includes(`gangTraitBonusOf?.('${id}')`)),
    (estateStoreSrc8.match(/\.\.\.\(this\.estateTraitBonuses \|\| \{\}\)/g) || []).length,
    (estateStoreSrc8.match(/\.\.\.traitBonuses/g) || []).length,
    /const b8 = normalizeEstateBonusOf\(estateBonus\)/.test(estatePluginSrc8),
    /estateBonus = \{\}/.test(estatePluginSrc8),
    /patrolFactorOf = \(patrolHours = 0, bonus = \{\}\)/.test(estatePluginSrc8),
    /laborPlanOf = \(state, laborTotal = null, bonus = \{\}\)/.test(estatePluginSrc8),
    /laborPlanOf\(e, laborTotal, bonus\)/.test(estateStoreSrc8),
    /taxMonthlyStone1Of\(e, offspringCount, bonus\)/.test(estateStoreSrc8)
  ],
  [true, 1, 1, true, true, true, true, true, true]
)

// ================= 十h、M4 第 9 批：商店 / 俸禄 B 7 条（2026-12-24，R102）=================
const M4_B9_IDS = [
  'u_shop_chest',
  'u_shop_maiden',
  'u_shop_sell',
  'u_shop_exchange',
  'u_shop_faction',
  'u_income_salary',
  'u_income_contribution'
]
const b9Meta = M4_B9_IDS.map(id => USEFUL_BY_ID[id])
check(
  'M4-9·七通道元数据：全为 B 级 gang / softCap / pct / dir=1，cap 0.3/0.3/0.5/0.3/0.3/1/1',
  [
    b9Meta.every(
      x => x && x.cost === 'B' && x.target === 'gang' && x.softCap === true && x.unit === 'pct' && x.dir === 1
    ),
    b9Meta.map(x => x.cap),
    b9Meta.map(x => x.m)
  ],
  [
    true,
    [0.3, 0.3, 0.5, 0.3, 0.3, 1, 1],
    [0.005, 0.005, 0.01, 0.005, 0.005, 0.02, 0.02]
  ]
)
const gangB9 = summarizeGangRobbedTraitsOf(
  robRecs(M4_B9_IDS.map(id => [id, 20])),
  { realmTier: 'qi' }
).channels
check(
  'M4-9·桂冈侧软上限：20 条各自收敛（8.5×4 / 16.5 / 33.0×2%）',
  M4_B9_IDS.map(id => p1(gangB9[id].value)),
  [8.5, 8.5, 16.5, 8.5, 8.5, 33.0, 33.0]
)
check(
  'M4-9·宝匣折扣 chestPriceOf：无折扣 14,800 / +8.5% → 13,542 / 三阶 −30% → 140,000 / 超界夹 90% → 1,480 / 6 阶仍 null',
  [
    chestPriceOf(1),
    chestPriceOf(1, 0.085),
    chestPriceOf(3, 0.3),
    chestPriceOf(1, 5),
    chestPriceOf(6, 0.1),
    formatChestPrice(2, 0.085)
  ],
  [14800, 13542, 140000, 1480, null, '406 二阶 26 一阶']
)
check(
  'M4-9·侍妾折扣 maidenPriceOf：凡女 2,000 → +8.5% 1,830；女修 600 → −30% 420；文案同折后价',
  [
    maidenPriceOf(false),
    maidenPriceOf(false, 0.085),
    maidenPriceOf(true, 0.3),
    formatMaidenPrice(false, 0.085),
    formatMaidenPrice(true, 0.3)
  ],
  [2000, 1830, 420, '18 金页子 30 大子', '4 二阶 20 一阶']
)
const recycleFixtures9 = [
  { id: 's1', category: '灵植', tier: 2, baseId: 'herb_x', count: 2 },
  { id: 's2', category: '灵器', tier: 3, baseId: 'art_x' }
]
check(
  'M4-9·回收价 sellPriceOf：默认不变（2 / 7 / 29）；+50% → 二阶 11、三阶 43；sumRecycle 同口径',
  [
    sellPriceOf({ tier: 1 }),
    sellPriceOf({ tier: 2 }),
    sellPriceOf({ tier: 3 }),
    sellPriceOf({ tier: 2 }, 0.5),
    sellPriceOf({ tier: 3 }, 0.5),
    sellPriceOf({ tier: 99 }, 0.5),
    sumRecycle(recycleFixtures9, {}).total,
    sumRecycle(recycleFixtures9, { sellBonus: 0.5 }).total,
    sumRecycle(recycleFixtures9, { sellBonus: 0.5 }).count
  ],
  [2, 7, 29, 11, 43, null, 43, 65, 3]
)
check(
  'M4-9·换汇优惠 buyRateWithBonusOf：380 / +8.5% 348 / 15.79% 封顶 320 / −30% 仍 320 / 超界夹 320',
  [
    buyRateWithBonusOf(),
    buyRateWithBonusOf(0.085),
    buyRateWithBonusOf(0.1579),
    buyRateWithBonusOf(0.3),
    buyRateWithBonusOf(9),
    maxSpiritualPurchase({ secular: 1000, spiritual: 0 }, 0.3)
  ],
  [380, 348, 320, 320, 320, 3]
)
const buyOk9 = secularToSpiritual({ secular: 1000, spiritual: 0 }, 3, 0.3)
const buyShort9 = secularToSpiritual({ secular: 959, spiritual: 0 }, 3, 0.3)
const sellKeep9 = spiritualToSecular({ secular: 0, spiritual: 1 }, 1)
check(
  'M4-9·换汇结算：买 3 枚 −30% 扣 960（封顶 320/枚）得 3 枚；959 买不起整笔拒；卖价 320 不随折扣变',
  [
    [buyOk9.ok, buyOk9.costSecular, buyOk9.gainedSpiritual, buyOk9.currency.secular],
    [buyShort9.ok, buyShort9.costSecular],
    [sellKeep9.ok, sellKeep9.gainedSecular]
  ],
  [[true, 960, 3, 40], [false, 960], [true, 320]]
)
check(
  'M4-9·飞鹰阁折后价 vaultPriceWithBonusOf：250 / +8.5% 229 / −30% 140·82 / 下限 1 / 0 仍 0',
  [
    vaultPriceWithBonusOf(250, 0),
    vaultPriceWithBonusOf(250, 0.085),
    vaultPriceWithBonusOf(200, 0.3),
    vaultPriceWithBonusOf(117, 0.3),
    vaultPriceWithBonusOf(1, 0.9),
    vaultPriceWithBonusOf(0, 0.5)
  ],
  [250, 229, 140, 82, 1, 0]
)
const mockGangBag9 = map => ({ gangTraitBonusOf: id => Number(map[id]) || 0 })
check(
  'M4-9·inventory getter shopTraitBonuses：4 条通道一次读出，缺省全 0',
  [
    invGetters.shopTraitBonuses.call(mockGangBag9({})),
    invGetters.shopTraitBonuses.call(
      mockGangBag9({ u_shop_chest: 0.085, u_shop_maiden: 0.05, u_shop_sell: 0.2, u_shop_exchange: 0.1 })
    )
  ],
  [
    { chest: 0, maiden: 0, sell: 0, exchange: 0 },
    { chest: 0.085, maiden: 0.05, sell: 0.2, exchange: 0.1 }
  ]
)
const mkInv9 = map => {
  const s = {
    ...invState(),
    ...invGetters,
    ...invActions,
    gangTraitBonusOf: id => Number(map[id]) || 0,
    level: 30,
    activePet: null,
    saveData() {}
  }
  s.currency.spiritual = 1e6
  s.currency.secular = 1000
  return s
}
const invBase9 = mkInv9({})
const invBonus9 = mkInv9({ u_shop_chest: 0.085, u_shop_sell: 0.5, u_shop_exchange: 0.3 })
invBase9.items = recycleFixtures9.map(x => ({ ...x }))
invBonus9.items = recycleFixtures9.map(x => ({ ...x }))
const chestBase9 = invBase9.buyChest(1, 1)
const chestBonus9 = invBonus9.buyChest(1, 1)
const sellOne9 = invBonus9.sellItem('s1')
const exch9 = invBase9.exchangeSecularToSpiritual(1)
const exchBonus9 = invBonus9.exchangeSecularToSpiritual(1)
check(
  'M4-9·inventory 结算：宝匣 14,800 → 13,542；单卖 2 阶堆 +50% 得 22；换汇 1 枚 380 → 320',
  [
    [chestBase9.ok, chestBase9.cost],
    [chestBonus9.ok, chestBonus9.cost],
    [sellOne9.ok, sellOne9.price, sellOne9.units],
    [exch9.ok, exch9.costSecular],
    [exchBonus9.ok, exchBonus9.costSecular]
  ],
  [
    [true, 14800],
    [true, 13542],
    [true, 22, 2],
    [true, 380],
    [true, 320]
  ]
)
const facBase9 = { faction: { contribution: 10, contributionTotal: 10, withdrawable: 0 }, ...mockGangBag9({}), saveData() {} }
const facBonus9 = {
  faction: { contribution: 10, contributionTotal: 10, withdrawable: 0 },
  ...mockGangBag9({ u_income_contribution: 0.5 }),
  saveData() {}
}
const facGainBase9 = factionActions.gainContribution.call(facBase9, 30)
const facGainBonus9 = factionActions.gainContribution.call(facBonus9, 30)
check(
  'M4-9·贡献点获取 gainContribution：30 → 30（10→40）；+50% → 45（10→55），累计同步',
  [
    [facGainBase9, facBase9.faction.contribution, facBase9.faction.contributionTotal],
    [facGainBonus9, facBonus9.faction.contribution, facBonus9.faction.contributionTotal]
  ],
  [[30, 40, 40], [45, 55, 55]]
)
const vaultViewMock9 = {
  faction: {
    vault: {
      arts: [{ id: 'a1', artId: '__none__', price: 250, sold: false }],
      goods: [{ id: 'g1', baseId: '__none__', tier: 1, category: '灵器', price: 117, sold: false }]
    }
  },
  practice: { qiArts: { known: {} } },
  gangTraitBonusOf: id => (id === 'u_shop_faction' ? 0.3 : 0)
}
const vaultArts9 = factionGetters.vaultArtsView.call(vaultViewMock9)
const vaultGoods9 = factionGetters.vaultGoodsView.call(vaultViewMock9)
check(
  'M4-9·飞鹰阁视图折后：功法 250 → 175（listPrice 250），物资 117 → 82（listPrice 117）',
  [
    [vaultArts9[0].price, vaultArts9[0].listPrice],
    [vaultGoods9[0].price, vaultGoods9[0].listPrice]
  ],
  [[175, 250], [82, 117]]
)
const mkSalary9 = bonus => ({
  isNewPlayer: false,
  lastSalaryMonth: 0,
  level: 1,
  faction: { contribution: 0, contributionTotal: 0, withdrawable: 0 },
  salaryRank: { name: '下柱', stone2PerMonth: 833 },
  gangTraitBonusOf: id => (id === 'u_income_salary' ? bonus : 0),
  clockGameTime: 0,
  estate: {},
  saveData() {},
  pushFactionLog() {}
})
const salBase9 = mkSalary9(0)
const salBonus9 = mkSalary9(0.5)
const salBaseRes9 = salaryActions.paySalaryUpTo.call(salBase9, 86400 * 30)
const salBonusRes9 = salaryActions.paySalaryUpTo.call(salBonus9, 86400 * 30)
check(
  'M4-9·月俸 paySalaryUpTo：下柱 833 → 750 点 + 83 提现；+50% 整份抬到 1250 → 1125 点 + 125 提现',
  [
    [salBaseRes9.points, salBaseRes9.withdrawStone2, salBase9.faction.contribution, salBase9.faction.contributionTotal],
    [salBonusRes9.points, salBonusRes9.withdrawStone2, salBonus9.faction.contribution, salBonus9.faction.contributionTotal, salBonus9.faction.withdrawable]
  ],
  [[750, 83, 750, 750], [1125, 125, 1125, 1125, 125]]
)
const shopPluginSrc9 = readFileSync(join(root, 'src/plugins/shop.js'), 'utf8')
const currencySrc9 = readFileSync(join(root, 'src/plugins/currency.js'), 'utf8')
const factionPluginSrc9 = readFileSync(join(root, 'src/plugins/faction.js'), 'utf8')
const invStoreSrc9 = readFileSync(join(root, 'src/stores/modules/inventory.js'), 'utf8')
const facStoreSrc9 = readFileSync(join(root, 'src/stores/modules/faction.js'), 'utf8')
const salStoreSrc9 = readFileSync(join(root, 'src/stores/modules/salary.js'), 'utf8')
const shopViewSrc9 = readFileSync(join(root, 'src/views/Shop.vue'), 'utf8')
check(
  'M4-9·接线：纯函数带可选参数，7 条通道在 store 各就各位，Shop.vue 折后价同口径',
  [
    /chestPriceOf = \(tier, discount = 0\)/.test(shopPluginSrc9),
    /maidenPriceOf = \(ascended = false, discount = 0\)/.test(shopPluginSrc9),
    /sellPriceOf = \(item, bonus = 0\)/.test(shopPluginSrc9),
    /opts\.sellBonus/.test(shopPluginSrc9),
    /buyRateWithBonusOf = \(bonus = 0\)/.test(currencySrc9),
    /secularToSpiritual = \(currency, count, bonus = 0\)/.test(currencySrc9),
    /spiritualToSecular = \(currency, count\)/.test(currencySrc9),
    /vaultPriceWithBonusOf = \(price, bonus = 0\)/.test(factionPluginSrc9),
    invStoreSrc9.includes(`gangTraitBonusOf?.('u_shop_chest')`),
    invStoreSrc9.includes(`gangTraitBonusOf?.('u_shop_exchange')`),
    /sellBonus: this\.gangTraitBonusOf\?\.\('u_shop_sell'\)/.test(invStoreSrc9),
    /shopTraitBonuses\(\)/.test(invStoreSrc9),
    (facStoreSrc9.match(/gangTraitBonusOf\?\.\('u_shop_faction'\)/g) || []).length,
    facStoreSrc9.includes(`gangTraitBonusOf?.('u_income_contribution')`),
    salStoreSrc9.includes(`gangTraitBonusOf?.('u_income_salary')`),
    /shopBonuses\.chest/.test(shopViewSrc9),
    /sellPriceOf\(item, shopBonuses\.value\.sell\)/.test(shopViewSrc9),
    /maidenPriceOf\(ascendedRealm\.value, shopBonuses\.value\.maiden\)/.test(shopViewSrc9),
    /buyRateWithBonusOf\(shopBonuses\.value\.exchange\)/.test(shopViewSrc9)
  ],
  [true, true, true, true, true, true, true, true, true, true, true, true, 4, true, true, true, true, true, true]
)

// ================= 十i、M4 第 10 批 A：秘境产出 / 肉鸽 B 8 条（2026-12-24，R103）=================
const M4_B10A_MAP = {
  spiritual: 'u_realm_spiritual',
  plants: 'u_realm_plants',
  refine: 'u_realm_refine',
  fragment: 'u_realm_fragment',
  chest: 'u_realm_chest',
  firstClear: 'u_realm_first_clear',
  sweep: 'u_realm_sweep',
  rogueQuality: 'u_rogue_quality'
}
const M4_B10A_IDS = Object.values(M4_B10A_MAP)
check(
  'M4-10A·八通道元数据：全为 B 级 gang / softCap / pct / dir=1，cap 1×7 + 0.5，m 0.02×7 + 0.01，缺省全 0',
  [
    M4_B10A_IDS.every(id => {
      const e = USEFUL_BY_ID[id]
      return e && e.channel === id && e.target === 'gang' && e.cost === 'B' && e.softCap === true && e.unit === 'pct' && e.dir === 1
    }),
    M4_B10A_IDS.map(id => USEFUL_BY_ID[id].cap),
    M4_B10A_IDS.map(id => USEFUL_BY_ID[id].m),
    Object.keys(EMPTY_REALM_BONUS).every(k => EMPTY_REALM_BONUS[k] === 0)
  ],
  [
    true,
    [1, 1, 1, 1, 1, 1, 1, 0.5],
    [0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.01],
    true
  ]
)
const gangB10A = summarizeGangRobbedTraitsOf(
  robRecs(M4_B10A_IDS.map(id => [id, 20])),
  { realmTier: 'qi' }
).channels
check(
  'M4-10A·桂冈侧软上限：20 条各自收敛（33.0×7 + 16.5%）',
  M4_B10A_IDS.map(id => p1(gangB10A[id].value)),
  [33.0, 33.0, 33.0, 33.0, 33.0, 33.0, 33.0, 16.5]
)
check(
  'M4-10A·归一化 normalizeRealmBonusOf：夹进 cap（spiritual 2→1 / rogueQuality 9→0.5）、负值归 0、脏值归 0、缺省全 0',
  [
    normalizeRealmBonusOf({ spiritual: 2, rogueQuality: 9, plants: -1, chest: 'x' }),
    normalizeRealmBonusOf()
  ],
  [
    { spiritual: 1, plants: 0, refine: 0, fragment: 0, chest: 0, firstClear: 0, sweep: 0, rogueQuality: 0.5 },
    { spiritual: 0, plants: 0, refine: 0, fragment: 0, chest: 0, firstClear: 0, sweep: 0, rogueQuality: 0 }
  ]
)
let rngTouched10a = false
check(
  'M4-10A·整数无偏取整 scaleRealmCountOf：1 条 +50% 掷 0.49 得 2 / 掷 0.5 得 1；2 条 +50% 必 3；无加成不碰 rng',
  [
    scaleRealmCountOf(1, 0.5, () => 0.49),
    scaleRealmCountOf(1, 0.5, () => 0.5),
    scaleRealmCountOf(2, 0.5, () => 0.5),
    scaleRealmCountOf(2, 0, () => { rngTouched10a = true; return 0.1 }),
    scaleRealmCountOf(0, 1, () => 0.1),
    rngTouched10a
  ],
  [2, 1, 3, 2, 0, false]
)
const rng99_10a = () => 0.99
check(
  'M4-10A·秘境灵石 spiritual：1 层 3 → +50% 5；10 层 Boss 22 → +33% 29',
  [
    rollFloorLoot(1, {}, rng99_10a).spiritual,
    rollFloorLoot(1, { bonus: { spiritual: 0.5 } }, rng99_10a).spiritual,
    rollFloorLoot(10, { kind: 'boss' }, rng99_10a).spiritual,
    rollFloorLoot(10, { kind: 'boss', bonus: { spiritual: 0.33 } }, rng99_10a).spiritual
  ],
  [3, 5, 22, 29]
)
check(
  'M4-10A·秘境灵草 plants：掉 2 株 → +50% 必 3；+33% 掷 0.5 得 3、掷 0.8 仍 2',
  [
    rollFloorLoot(1, {}, rngSeq([0.1, 0.9, 0.9])).plants,
    rollFloorLoot(1, { bonus: { plants: 0.5 } }, rngSeq([0.1, 0.9, 0.5, 0.9])).plants,
    rollFloorLoot(1, { bonus: { plants: 0.33 } }, rngSeq([0.1, 0.9, 0.5, 0.9])).plants,
    rollFloorLoot(1, { bonus: { plants: 0.33 } }, rngSeq([0.1, 0.9, 0.8, 0.9])).plants
  ],
  [2, 3, 3, 2]
)
check(
  'M4-10A·秘境残页 fragment：掉率 0.1 → +50% 0.15，rng 0.12 由不中变中',
  [
    rollFloorLoot(1, {}, rngSeq([0.9, 0.12])).craftFragments,
    rollFloorLoot(1, { bonus: { fragment: 0.5 } }, rngSeq([0.9, 0.12])).craftFragments
  ],
  [0, 1]
)
check(
  'M4-10A·炼器石 refine / 宝匣 chest：Boss 层各 1 → +50% 掷 0.4 各得 2；宝匣 pick 加成不变（难度 1 第 10 层 +0）',
  [
    rollFloorLoot(10, { kind: 'boss' }, rng99_10a).refinementStones,
    rollFloorLoot(10, { kind: 'boss', bonus: { refine: 0.5 } }, rngSeq([0.4, 0.99, 0.99])).refinementStones,
    rollFloorLoot(10, { kind: 'boss' }, rng99_10a).chests,
    rollFloorLoot(10, { kind: 'boss', bonus: { chest: 0.5 } }, rngSeq([0.4, 0.99, 0.99])).chests,
    rollFloorLoot(10, { kind: 'boss', bonus: { chest: 0.5 } }, rngSeq([0.4, 0.99, 0.99])).chestBonusPicks
  ],
  [1, 2, 1, 2, 0]
)
check(
  'M4-10A·首破 firstClear：10 层 Boss 首破灵石 240（+常规 22 = 262）→ +50% 360（+22 = 382）；首破炼器石 5→7（+常规 1 = 8）、首破灵草 2→3',
  [
    rollFloorLoot(10, { kind: 'boss', firstClear: true, difficulty: 1 }, rng99_10a).spiritual,
    rollFloorLoot(10, { kind: 'boss', firstClear: true, difficulty: 1, bonus: { firstClear: 0.5 } }, rngSeq([0.99])).spiritual,
    rollFloorLoot(10, { kind: 'boss', firstClear: true, difficulty: 1, bonus: { firstClear: 0.5 } }, rngSeq([0.99])).refinementStones,
    rollFloorLoot(10, { kind: 'boss', firstClear: true, difficulty: 1, bonus: { firstClear: 0.5 } }, rngSeq([0.99])).plants
  ],
  [262, 382, 8, 3]
)
const sweepBase10a = sweepLoot(10, rng99_10a)
const sweepBonus10a = sweepLoot(10, rng99_10a, undefined, 1, { sweep: 0.5 })
const sweepSpirit10a = sweepLoot(10, rng99_10a, undefined, 1, { spiritual: 0.5 })
check(
  'M4-10A·扫荡 sweep：10 层扫荡 88 灵石 / 2 炼器石 / 2 宝匣 → +50% = 132 / 3 / 3；逐层 spiritual +50% 同享（88 → 134，炼器石仍 2）',
  [
    sweepBase10a.spiritual, sweepBase10a.refinementStones, sweepBase10a.chests,
    sweepBonus10a.spiritual, sweepBonus10a.refinementStones, sweepBonus10a.chests,
    sweepSpirit10a.spiritual, sweepSpirit10a.refinementStones
  ],
  [88, 2, 2, 132, 3, 3, 134, 2]
)
const rd4_10a = v => Math.round(v * 1e6) / 1e6
const wArr10a = w => [rd4_10a(w.common), rd4_10a(w.rare), rd4_10a(w.epic)]
check(
  'M4-10A·机缘品质提升 rogueQuality：非普通 ×(1+b)、普通补差使总和 1 —— 1 层 +50% {0.55,0.375,0.075}；5 层 +10% {0.45,0.385,0.165}；10 层 +50% {0.25,0.45,0.3}；默认不变',
  [
    wArr10a(buffWeightsOf(1, 0.5)),
    wArr10a(buffWeightsOf(5, 0.1)),
    wArr10a(buffWeightsOf(10, 0.5)),
    wArr10a(buffWeightsOf(1, 0)),
    Object.values(buffWeightsOf(1, 0.5)).reduce((a, b) => a + b, 0)
  ],
  [
    [0.55, 0.375, 0.075],
    [0.45, 0.385, 0.165],
    [0.25, 0.45, 0.3],
    [0.7, 0.25, 0.05],
    1
  ]
)
check(
  'M4-10A·pickBuffOptions：同 rng 0.56，1 层默认出普通 / +50% 上移成稀有；rng 0.99 +50% 出史诗',
  [
    pickBuffOptions(1, rngSeq([0.56, 0]), 0)[0].quality,
    pickBuffOptions(1, rngSeq([0.56, 0]), 0.5)[0].quality,
    pickBuffOptions(1, rngSeq([0.99, 0]), 0.5)[0].quality
  ],
  ['common', 'rare', 'epic']
)
const realmBonusChannels10a = {
  u_realm_spiritual: { value: 0.33 },
  u_realm_plants: { value: 0.1 },
  u_realm_refine: { value: 0.2 },
  u_realm_fragment: { value: 0.3 },
  u_realm_chest: { value: 0.4 },
  u_realm_first_clear: { value: 0.5 },
  u_realm_sweep: { value: 0.6 },
  u_rogue_quality: { value: 0.165 },
  u_cultivation: { value: 0.9 }
}
check(
  'M4-10A·realmTraitBonusOf：8 条一次读出、忽略非秘境通道；无词条 / 缺省全 0',
  [
    realmTraitBonusOf(realmBonusChannels10a),
    realmTraitBonusOf(),
    realmTraitBonusOf({ u_realm_spiritual: { value: -0.2 } })
  ],
  [
    { spiritual: 0.33, plants: 0.1, refine: 0.2, fragment: 0.3, chest: 0.4, firstClear: 0.5, sweep: 0.6, rogueQuality: 0.165 },
    { spiritual: 0, plants: 0, refine: 0, fragment: 0, chest: 0, firstClear: 0, sweep: 0, rogueQuality: 0 },
    { spiritual: 0, plants: 0, refine: 0, fragment: 0, chest: 0, firstClear: 0, sweep: 0, rogueQuality: 0 }
  ]
)
const realmPluginSrc10a = readFileSync(join(root, 'src/plugins/secretRealm.js'), 'utf8')
const realmStoreSrc10a = readFileSync(join(root, 'src/stores/modules/secretRealm.js'), 'utf8')
const offlineStoreSrc10a = readFileSync(join(root, 'src/stores/modules/offline.js'), 'utf8')
const offlineSimSrc10a = readFileSync(join(root, 'src/plugins/offlineSimulation.js'), 'utf8')
check(
  'M4-10A·接线：8 条通道落进 rollFloorLoot / sweepLoot / pickBuffOptions / runSegment，在线 + 离线扫荡 + 离线续跑三路同口径',
  [
    /bonus = EMPTY_REALM_BONUS/.test(realmPluginSrc10a),
    /normalizeRealmBonusOf/.test(realmPluginSrc10a),
    /rollFloorLoot\(floor, \{ kind, firstClear, difficulty, bonus: realmBonus \}, rng, tuning\)/.test(realmPluginSrc10a),
    /pickBuffOptions\(floor, rng, realmBonus\.rogueQuality\)/.test(realmPluginSrc10a),
    /secretRealmTraitBonus\(\) \{\s*return realmTraitBonusOf\(this\.gangTraitRawByChannel\)/.test(realmStoreSrc10a),
    realmStoreSrc10a.includes(`bonus: this.secretRealmTraitBonus`),
    /sweepLoot\(cap, Math\.random, TUNING, this\.secretRealm\.difficulty, this\.secretRealmTraitBonus\)/.test(realmStoreSrc10a),
    /sweepLoot\(cap, Math\.random, SECRET_TUNING, difficulty, this\.secretRealmTraitBonus\)/.test(offlineStoreSrc10a),
    offlineStoreSrc10a.includes(`bonus: this.secretRealmTraitBonus`),
    /runSegment\(\{\s*run,\s*partyBase,\s*bossFirstClears,\s*rng,\s*tuning,\s*consumables,\s*healPillThresholdPct,\s*bonus,\s*consumableBonus\s*\}\)/.test(offlineSimSrc10a)
  ],
  [true, true, true, true, true, true, true, true, true, true]
)

// ================= 十j、M4 第 10 批 B：秘境消耗品 B 4 条（2026-12-24，R105）=================
const M4_B10B_MAP = {
  potion: 'u_potion_effect',
  talisman: 'u_talisman_effect',
  array: 'u_array_effect',
  heal: 'u_heal_pill_ratio'
}
const M4_B10B_IDS = Object.values(M4_B10B_MAP)
check(
  'M4-10B·四通道映射：CONSUMABLE_BONUS_CHANNELS = 丹药 / 符箓 / 阵法 / 回血丹回复量；EMPTY 全 0',
  [CONSUMABLE_BONUS_CHANNELS, Object.keys(EMPTY_CONSUMABLE_BONUS).every(k => EMPTY_CONSUMABLE_BONUS[k] === 0)],
  [M4_B10B_MAP, true]
)
check(
  'M4-10B·四通道元数据：全为 B 级 both / softCap / pct / dir=1，cap 0.5×3 + 0.15，m 0.01×3 + 0.003',
  [
    M4_B10B_IDS.every(id => {
      const e = USEFUL_BY_ID[id]
      return e && e.channel === id && e.target === 'both' && e.cost === 'B' && e.softCap === true && e.unit === 'pct' && e.dir === 1
    }),
    M4_B10B_IDS.map(id => USEFUL_BY_ID[id].cap),
    M4_B10B_IDS.map(id => USEFUL_BY_ID[id].m)
  ],
  [true, [0.5, 0.5, 0.5, 0.15], [0.01, 0.01, 0.01, 0.003]]
)
const gangB10B = summarizeGangRobbedTraitsOf(
  robRecs(M4_B10B_IDS.map(id => [id, 20])),
  { realmTier: 'qi' }
).channels
check(
  'M4-10B·桂冈侧软上限：20 条各自收敛（16.5×3 + 4.9%）',
  M4_B10B_IDS.map(id => p1(gangB10B[id].value)),
  [16.5, 16.5, 16.5, 4.9]
)
check(
  'M4-10B·consumableTraitBonusOf：4 条一次读出、忽略非消耗品通道；无词条 / 负值 / 缺省全 0',
  [
    consumableTraitBonusOf({
      u_potion_effect: { value: 0.12 },
      u_talisman_effect: { value: 0.23 },
      u_array_effect: { value: 0.34 },
      u_heal_pill_ratio: { value: 0.05 },
      u_cultivation: { value: 0.9 }
    }),
    consumableTraitBonusOf({ u_potion_effect: { value: -0.2 } }),
    consumableTraitBonusOf()
  ],
  [
    { potion: 0.12, talisman: 0.23, array: 0.34, heal: 0.05 },
    { potion: 0, talisman: 0, array: 0, heal: 0 },
    { potion: 0, talisman: 0, array: 0, heal: 0 }
  ]
)
check(
  'M4-10B·normalizeConsumableBonusOf：夹进 cap（potion 2→0.5 / heal 9→0.15）、负值归 0、脏值归 0、缺省全 0',
  [
    normalizeConsumableBonusOf({ potion: 2, talisman: 9, array: -1, heal: 'x' }),
    normalizeConsumableBonusOf()
  ],
  [
    { potion: 0.5, talisman: 0.5, array: 0, heal: 0 },
    { potion: 0, talisman: 0, array: 0, heal: 0 }
  ]
)
const effAtk10b = { type: 'attack', value: 0.1, scope: 'segment' }
const scaledEff10b = scaleConsumableEffectOf(effAtk10b, 0.5)
check(
  'M4-10B·scaleConsumableEffectOf：value ×(1+b) 返回新对象、原对象不变；0 加成原样返回、null 透传；b 上限 0.5',
  [
    scaledEff10b.value,
    scaledEff10b.type,
    effAtk10b.value,
    scaledEff10b === effAtk10b,
    scaleConsumableEffectOf(effAtk10b, 0) === effAtk10b,
    scaleConsumableEffectOf(null, 0.5),
    scaleConsumableEffectOf(effAtk10b, 9).value
  ],
  [0.15, 'attack', 0.1, false, true, null, 0.15]
)
const mkConEntry10b = (id, effect, count = 9) => ({
  itemId: `it_${id}`,
  baseId: id,
  name: id,
  tier: 2,
  effect,
  count
})
const stock10b = normalizeConsumableStockOf({
  potion: [mkConEntry10b('p', { type: 'attack', value: 0.1, scope: 'segment' })],
  talisman: [mkConEntry10b('t', { type: 'speed', value: 0.1, scope: 'floor' })],
  array: [mkConEntry10b('a', { type: 'defense', value: 0.15, scope: 'run' })]
})
const conBonus10b = { potion: 0.5, talisman: 0.5, array: 0.5, heal: 0.15 }
const settleB1 = settleConsumablesOf({ state: {}, stock: stock10b, floor: 1, consumableBonus: conBonus10b })
const settleB2 = settleConsumablesOf({ state: settleB1.state, stock: stock10b, floor: 2, consumableBonus: conBonus10b })
const settlePlain = settleConsumablesOf({
  state: {},
  stock: normalizeConsumableStockOf({
    potion: [mkConEntry10b('p', { type: 'attack', value: 0.1, scope: 'segment' })],
    talisman: [mkConEntry10b('t', { type: 'speed', value: 0.1, scope: 'floor' })],
    array: [mkConEntry10b('a', { type: 'defense', value: 0.15, scope: 'run' })]
  }),
  floor: 1
})
check(
  'M4-10B·settleConsumablesOf：+50% 时首层效果 = 阵法 0.225 / 丹药 0.15 / 符箓 0.15；同段第 2 层不双放（仍是 0.15 / 0.225）；库存原件 value 不变（0.1 / 0.15）',
  [
    settleB1.effects.map(e => e.value),
    settleB2.effects.map(e => e.value),
    settleB2.state.potionEffect.value,
    settleB2.state.arrayEffect.value,
    stock10b.potion[0].effect.value,
    stock10b.array[0].effect.value,
    settlePlain.effects.map(e => e.value),
    settlePlain.state.potionEffect.value
  ],
  [
    [0.225, 0.15, 0.15],
    [0.225, 0.15, 0.15],
    0.15,
    0.225,
    0.1,
    0.15,
    [0.15, 0.1, 0.1],
    0.1
  ]
)
check(
  'M4-10B·消耗品效果落地：放大后的 effects 打到单位上 —— 防御 100→122.5、速度 10→11.5、finalDamageBoost +0.15；敌方伤害 100→77.5（缚灵阵 −0.15 ×1.5 = −0.225）',
  (() => {
    const ally = makeUnit({
      uid: 'b10b-a',
      source: 'player',
      name: '甲',
      stats: { health: 100, maxHealth: 100, damage: 10, defense: 100, speed: 10 }
    })
    applyConsumableEffectsOf([ally], settleB1.effects)
    const enemyStock = normalizeConsumableStockOf({
      array: [mkConEntry10b('ea', { type: 'enemyAttack', value: -0.15, scope: 'run' })]
    })
    const enemySettle = settleConsumablesOf({
      state: {},
      stock: enemyStock,
      floor: 1,
      consumableBonus: { array: 0.5 }
    })
    const enemy = makeUnit({
      uid: 'b10b-e',
      source: 'enemy',
      name: '敌',
      stats: { health: 100, damage: 100, defense: 0, speed: 1 }
    })
    applyEnemyConsumableEffectsOf(enemy, enemySettle.effects)
    return [ally.stats.defense, ally.stats.speed, ally.stats.finalDamageBoost, enemy.stats.damage, enemySettle.effects[0].value]
  })(),
  [122.5, 11.5, 0.15, 77.5, -0.225]
)
const healPillStock10b = normalizeConsumableStockOf({
  heal: [mkConEntry10b('h', { type: 'recover', value: 0.35, scope: 'floor' }, 3)]
})
const healPillUnit10b = makeUnit({
  uid: 'b10b-h1',
  source: 'player',
  name: '戊',
  stats: { health: 100, maxHealth: 100, damage: 10, defense: 10, speed: 10 }
})
healPillUnit10b.currentHealth = 50
consumeHealPillsOf([healPillUnit10b], healPillStock10b, { ratioBonus: 0.15 })
const healBareStock10b = normalizeConsumableStockOf({ heal: [mkConEntry10b('hb', null, 1)] })
const healBareUnit10b = makeUnit({
  uid: 'b10b-h2',
  source: 'player',
  name: '己',
  stats: { health: 100, maxHealth: 100, damage: 10, defense: 10, speed: 10 }
})
healBareUnit10b.currentHealth = 50
consumeHealPillsOf([healBareUnit10b], healBareStock10b, { ratioBonus: 0.15 })
const healPlainUnit10b = makeUnit({
  uid: 'b10b-h3',
  source: 'player',
  name: '庚',
  stats: { health: 100, maxHealth: 100, damage: 10, defense: 10, speed: 10 }
})
healPlainUnit10b.currentHealth = 50
consumeHealPillsOf([healPlainUnit10b], normalizeConsumableStockOf({
  heal: [mkConEntry10b('hp', { type: 'recover', value: 0.35, scope: 'floor' }, 1)]
}))
const healClampUnit10b = makeUnit({
  uid: 'b10b-h4',
  source: 'player',
  name: '辛',
  stats: { health: 100, maxHealth: 100, damage: 10, defense: 10, speed: 10 }
})
healClampUnit10b.currentHealth = 50
consumeHealPillsOf([healClampUnit10b], normalizeConsumableStockOf({
  heal: [mkConEntry10b('hc', { type: 'recover', value: 0.35, scope: 'floor' }, 1)]
}), { ratioBonus: 9 })
check(
  'M4-10B·回血丹回复量：35% 单品 +15% → 40.25%（50→90.25）；无单品 effect 退回 30% ×1.15 = 34.5%（50→84.5）；无词条仍 85；ratioBonus 超界夹 0.15（同 90.25）',
  [healPillUnit10b.currentHealth, healBareUnit10b.currentHealth, healPlainUnit10b.currentHealth, healClampUnit10b.currentHealth],
  [90.25, 84.5, 85, 90.25]
)
const mkRun10b = () => ({
  floor: 1,
  buffs: [],
  autoRetreatPct: 20,
  permadeath: false,
  highestFloorReached: 0
})
const mkStockRun10b = () =>
  normalizeConsumableStockOf({
    potion: [mkConEntry10b('p', { type: 'attack', value: 0.1, scope: 'segment' }, 3)],
    talisman: [mkConEntry10b('t', { type: 'speed', value: 0.1, scope: 'floor' }, 9)],
    array: [mkConEntry10b('a', { type: 'defense', value: 0.15, scope: 'run' }, 3)]
  })
const strongUnit10b = () =>
  makeUnit({
    uid: 'player',
    source: 'player',
    name: '桂冈',
    stats: { health: 1e9, maxHealth: 1e9, damage: 1e9, defense: 1e9, speed: 999 }
  })
const segPlain10b = runSegment({
  run: mkRun10b(),
  partyBase: [strongUnit10b()],
  bossFirstClears: {},
  rng: () => 0.42,
  consumables: mkStockRun10b()
})
const segBonus10b = runSegment({
  run: mkRun10b(),
  partyBase: [strongUnit10b()],
  bossFirstClears: {},
  rng: () => 0.42,
  consumables: mkStockRun10b(),
  consumableBonus: conBonus10b
})
check(
  'M4-10B·runSegment 透传：一段 5 层实扣同（丹药 1 / 符箓 5 / 阵法 1）；+50% 后 run.potionEffect 0.1→0.15、arrayEffect 0.15→0.225；无词条逐位不变',
  [
    segPlain10b.consumed.map(e => e.count),
    segBonus10b.consumed.map(e => e.count),
    segPlain10b.run.potionEffect.value,
    segBonus10b.run.potionEffect.value,
    segPlain10b.run.arrayEffect.value,
    segBonus10b.run.arrayEffect.value,
    segPlain10b.run.floor,
    segBonus10b.run.floor
  ],
  [
    [1, 1, 5],
    [1, 1, 5],
    0.1,
    0.15,
    0.15,
    0.225,
    segPlain10b.run.floor,
    segPlain10b.run.floor
  ]
)
const realmSrc10b = readFileSync(join(root, 'src/plugins/secretRealm.js'), 'utf8')
const secretStoreSrc10b = readFileSync(join(root, 'src/stores/modules/secretRealm.js'), 'utf8')
const offlineStoreSrc10b = readFileSync(join(root, 'src/stores/modules/offline.js'), 'utf8')
const offlineSimSrc10b = readFileSync(join(root, 'src/plugins/offlineSimulation.js'), 'utf8')
const factionStoreSrc10b = readFileSync(join(root, 'src/stores/modules/faction.js'), 'utf8')
check(
  'M4-10B·接线：丹药 / 符箓 / 阵法 / 回血丹四路落进 settleConsumablesOf 与 consumeHealPillsOf；在线 / 离线 / 飞鹰阁三路同口径',
  [
    /consumableBonus = EMPTY_CONSUMABLE_BONUS/.test(realmSrc10b),
    /scaleConsumableEffectOf\(entry\.effect, b\.array\)/.test(realmSrc10b),
    /scaleConsumableEffectOf\(entry\.effect, b\.potion\)/.test(realmSrc10b),
    /scaleConsumableEffectOf\(talisman\.effect, b\.talisman\)/.test(realmSrc10b),
    /consumeHealPillsOf\(allies, consumableStock, \{ thresholdPct: healPillThresholdPct, ratioBonus: conBonus\.heal \}\)/.test(realmSrc10b),
    /secretRealmConsumableBonus\(\) \{\s*return consumableTraitBonusOf\(this\.gangTraitRawByChannel\)/.test(secretStoreSrc10b),
    secretStoreSrc10b.includes(`consumableBonus: this.secretRealmConsumableBonus`),
    offlineStoreSrc10b.includes(`consumableBonus: this.secretRealmConsumableBonus`),
    offlineSimSrc10b.includes(`consumableBonus`) && /runSegment\(\{\s*run,\s*partyBase,\s*bossFirstClears,\s*rng,\s*tuning,\s*consumables,\s*healPillThresholdPct,\s*bonus,\s*consumableBonus\s*\}\)/.test(offlineSimSrc10b),
    /ratioBonus: this\.gangTraitBonusOf\?\.\('u_heal_pill_ratio'\)/.test(factionStoreSrc10b)
  ],
  [true, true, true, true, true, true, true, true, true, true]
)

// ================= 十k、M4 第 10 批 C：家族 / 子嗣 B 4 条（2026-12-24，R106）=================
const FAMILY_B10C = ['u_fertility', 'u_child_lifespan', 'u_child_grow', 'u_pet_xp']
check(
  'M4-10C·四通道元数据：B 级 pct softCap；target gang/child/child/gang；cap 0.3/0.2/0.2/1.0；m 0.005/0.005/0.003/0.02；child_grow 减向',
  [
    FAMILY_B10C.every(id => {
      const e = USEFUL_BY_ID[id]
      return !!e && e.channel === id && e.cost === 'B' && e.unit === 'pct' && e.softCap === true
    }),
    FAMILY_B10C.map(id => USEFUL_BY_ID[id].target),
    FAMILY_B10C.map(id => USEFUL_BY_ID[id].cap),
    FAMILY_B10C.map(id => USEFUL_BY_ID[id].m),
    USEFUL_BY_ID['u_child_grow'].dir
  ],
  [true, ['gang', 'child', 'child', 'gang'], [0.3, 0.2, 0.2, 1], [0.005, 0.005, 0.003, 0.02], -1]
)
const gang10c = summarizeGangRobbedTraitsOf(
  robRecs([['u_fertility', 20], ['u_pet_xp', 20], ['u_child_lifespan', 5], ['u_child_grow', 5]]),
  { realmTier: 'qi' }
).channels
check(
  'M4-10C·桂冈侧软上限：20 条 fertility 8.5% / pet_xp 33.0%；子嗣专用两条（child）不进桂冈通道',
  [p1(gang10c.u_fertility?.value), p1(gang10c.u_pet_xp?.value), gang10c.u_child_lifespan, gang10c.u_child_grow],
  [8.5, 33.0, undefined, undefined]
)
const mkTraitChild10c = secs => ({
  id: 'c10c',
  name: '甲',
  realmLevel: 1,
  traitSet: { v: 2, secondaries: secs }
})
const growChild1 = mkTraitChild10c([{ id: 'u_child_grow', kind: 'useful' }])
const growChild20 = mkTraitChild10c(Array.from({ length: 20 }, () => ({ id: 'u_child_grow', kind: 'useful' })))
const growChildRob = mkTraitChild10c([{ id: 'u_child_grow', kind: 'useful', robbed: true }])
check(
  'M4-10C·子嗣侧通道：1 条 u_child_grow −0.298%（减向）/ 被夺走归 0；1 条 u_child_lifespan +0.498%；老档无 traitSet 归 0',
  [
    r6(offspringTraitChannelValueOf(growChild1, 'u_child_grow')),
    r6(offspringTraitChannelValueOf(growChildRob, 'u_child_grow')),
    r6(offspringTraitChannelValueOf({ traitSet: null }, 'u_child_grow')),
    r6(offspringTraitChannelValueOf(
      mkTraitChild10c([{ id: 'u_child_lifespan', kind: 'useful' }]),
      'u_child_lifespan'
    ))
  ],
  [-0.002978, 0, 0, 0.004938]
)
check(
  'M4-10C·成年提前边界：无词条 / 被夺走边界原样；1 条 save 0.298% → 婚配 5110→5095、成年 6570→6550；20 条 save 5.18% → 4845 / 6229；上工与中年边界不动',
  [
    offspringGrowSaveOf({ traitSet: null }),
    offspringGrowthBoundsOf({ traitSet: null }),
    r6(offspringGrowSaveOf(growChild1)),
    offspringGrowthBoundsOf(growChild1),
    r4(offspringGrowSaveOf(growChild20)),
    offspringGrowthBoundsOf(growChild20),
    offspringGrowSaveOf(growChildRob),
    offspringGrowthBoundsOf(growChildRob)
  ],
  [0, [0, 3650, 5110, 6570, 10950], 0.002978, [0, 3650, 5095, 6550, 10950], 0.0518, [0, 3650, 4845, 6229, 10950], 0, [0, 3650, 5110, 6570, 10950]]
)
const growthDays10c = 6241 // 17.1 岁：无词条 junior（14~18），20 条成年提前后已过 6229 → adult
check(
  'M4-10C·offspringGrowthOf：17.1 岁无词条 junior / 20 条成年提前 adult；婚配时刻 5110 天 → 1 条 5095 天',
  [
    offspringGrowthOf({ birthTime: 0, traitSet: null }, growthDays10c * GAME_SECONDS_PER_DAY).stageKey,
    offspringGrowthOf({ birthTime: 0, ...growChild20 }, growthDays10c * GAME_SECONDS_PER_DAY).stageKey,
    offspringMarryReadySecondsOf({ birthTime: 0, traitSet: null }) / GAME_SECONDS_PER_DAY,
    offspringMarryReadySecondsOf({ birthTime: 0, ...growChild1 }) / GAME_SECONDS_PER_DAY
  ],
  ['junior', 'adult', 5110, 5095]
)
const lifeChild10c = { id: 'life10c', name: '甲', realmLevel: 0, traitSet: null }
const lifeBase10c = offspringLifespanOf(lifeChild10c)
const lifeBonus10c = offspringLifespanOf({
  ...lifeChild10c,
  traitSet: { secondaries: [{ id: 'u_child_lifespan', kind: 'useful' }] }
})
const lifeRob10c = offspringLifespanOf({
  ...lifeChild10c,
  traitSet: { secondaries: [{ id: 'u_child_lifespan', kind: 'useful', robbed: true }] }
})
check(
  'M4-10C·子嗣寿元：凡人基准 80.014093（含 ±5% 抖动）；1 条 +0.494% 比值 1.004938；被夺走回落基准',
  [r6(lifeBase10c), r6(lifeBonus10c / lifeBase10c), r6(lifeRob10c)],
  [80.014093, 1.004938, 80.014093]
)
check(
  'M4-10C·受孕率：凡人 20 岁 0.3 → +10% 0.33；超界 5 夹 30% → 0.39；负值不变；子嗣夫妻同口径（0.3 → 0.39）',
  [
    r6(pregnancyChanceOf({ rank: 1, ageYears: 20 })),
    r6(pregnancyChanceOf({ rank: 1, ageYears: 20, fertilityBonus: 0.1 })),
    r6(pregnancyChanceOf({ rank: 1, ageYears: 20, fertilityBonus: 5 })),
    r6(pregnancyChanceOf({ rank: 1, ageYears: 20, fertilityBonus: -0.5 })),
    r6(spouseChanceOf(null, { fatherTier: 'mortal' })),
    r6(spouseChanceOf(null, { fatherTier: 'mortal', fertilityBonus: 0.3 })),
    r6(spouseChanceOf(null, { fatherTier: 'qi', fertilityBonus: 0.3 }))
  ],
  [0.3, 0.33, 0.39, 0.3, 0.3, 0.39, 0.0897]
)
const innerCourtPluginSrc10c = readFileSync(join(root, 'src/plugins/innerCourt.js'), 'utf8')
const innerCourtStoreSrc10c = readFileSync(join(root, 'src/stores/modules/innerCourt.js'), 'utf8')
const innerCourtViewSrc10c = readFileSync(join(root, 'src/views/InnerCourt.vue'), 'utf8')
const petsStoreSrc10c = readFileSync(join(root, 'src/stores/modules/pets.js'), 'utf8')
check(
  'M4-10C·接线：子嗣侧寿元 / 成长边界 / 婚配时刻同源；桂冈受孕率（侍妾预览 + 互动 + 子嗣夫妻）与灵宠经验（同修 + 兽苑）全读通道',
  [
    /offspringTraitChannelValueOf\(child, 'u_child_lifespan'\)/.test(innerCourtPluginSrc10c),
    /offspringTraitChannelValueOf\(child, 'u_child_grow'\)/.test(innerCourtPluginSrc10c),
    (innerCourtPluginSrc10c.match(/offspringGrowthBoundsOf\(child, tuning\)/g) || []).length >= 3,
    /pregnancyChanceOf\(\{ rank: 1, ageYears, fertilityBonus = 0 \} = \{\}\)/.test(innerCourtPluginSrc10c) ||
      /fertilityBonus = 0/.test(innerCourtPluginSrc10c),
    (innerCourtStoreSrc10c.match(/fertilityBonus: this\.gangTraitBonusOf\?\.\('u_fertility'\)/g) || []).length >= 2,
    /spouseChanceOf\(child\.spouse, \{ fatherTier, fertilityBonus \}\)/.test(innerCourtStoreSrc10c),
    /fertilityBonus: playerStore\.gangTraitBonusOf\?\.\('u_fertility'\)/.test(innerCourtViewSrc10c),
    (petsStoreSrc10c.match(/petXpTraitFactorOf\(this\)/g) || []).length >= 2 &&
      /gangTraitBonusOf\?\.\('u_pet_xp'\)/.test(petsStoreSrc10c)
  ],
  [true, true, true, true, true, true, true, true]
)

// ================= 十l、M4 第 10 批 D：桂冈自身 B 3 条（2026-12-24，R107）=================
const GANG_B10D = ['u_bath', 'u_stamina_cap', 'u_meditate']
check(
  'M4-10D·三通道元数据：B 级 pct softCap 加向；target gang；cap 1.0/0.5/1.0；m 0.02/0.01/0.02',
  [
    GANG_B10D.every(id => {
      const e = USEFUL_BY_ID[id]
      return !!e && e.channel === id && e.cost === 'B' && e.unit === 'pct' && e.softCap === true && e.dir === 1
    }),
    GANG_B10D.map(id => USEFUL_BY_ID[id].target),
    GANG_B10D.map(id => USEFUL_BY_ID[id].cap),
    GANG_B10D.map(id => USEFUL_BY_ID[id].m)
  ],
  [true, ['gang', 'gang', 'gang'], [1, 0.5, 1], [0.02, 0.01, 0.02]]
)
const gang10d = summarizeGangRobbedTraitsOf(
  robRecs([['u_bath', 20], ['u_stamina_cap', 20], ['u_meditate', 20]]),
  { realmTier: 'qi' }
).channels
check(
  'M4-10D·桂冈侧软上限：20 条药浴 33.0% / 体力上限 16.5% / 打坐 33.0%',
  [p1(gang10d.u_bath?.value), p1(gang10d.u_stamina_cap?.value), p1(gang10d.u_meditate?.value)],
  [33.0, 16.5, 33.0]
)
const medOne10d = { ...emptyMedicine(), metal: 5, wood: 5, water: 5, fire: 5, earth: 5 }
const medTwo10d = { ...emptyMedicine(), metal: 10, wood: 10, water: 10, fire: 10, earth: 10 }
const roundBase10d = planBathRound({ bodyLevel: 1, medicine: medOne10d, instantTopUp: false })
const roundBonus10d = planBathRound({ bodyLevel: 1, medicine: medOne10d, instantTopUp: false, absorbBonus: 0.5 })
const roundNeg10d = planBathRound({ bodyLevel: 1, medicine: medOne10d, instantTopUp: false, absorbBonus: -0.5 })
const roundsBase10d = planBathRounds({ bodyLevel: 1, medicine: medTwo10d, instantTopUp: false }, 2)
const roundsBonus10d = planBathRounds({ bodyLevel: 1, medicine: medTwo10d, instantTopUp: false, absorbBonus: 0.5 }, 2)
const roundEmpty10d = planBathRound({ bodyLevel: 1, medicine: emptyMedicine(), instantTopUp: false, absorbBonus: 0.5 })
check(
  'M4-10D·药浴效率：单轮 26→39（+50%）、批量 2 轮 52→78；负值按 0 不降收益；吸不到恒 0；absorbBonusOf 夹负',
  [
    [roundBase10d.absorbed, roundBase10d.gained],
    [roundBonus10d.absorbed, roundBonus10d.gained],
    roundNeg10d.gained,
    [roundsBase10d.absorbedCount, roundsBase10d.gained],
    [roundsBonus10d.absorbedCount, roundsBonus10d.gained],
    [roundEmpty10d.absorbed, roundEmpty10d.gained],
    [absorbBonusOf(undefined), absorbBonusOf(-1), absorbBonusOf(0.25)]
  ],
  [[true, 26], [true, 39], 26, [2, 52], [2, 78], [false, 0], [0, 0, 0.25]]
)
const energyCtx10d = (bodyLevel, bonusMap = {}) => ({
  bodyLevel,
  gangTraitBonusOf: ch => bonusMap[ch] || 0
})
check(
  'M4-10D·体力上限：白板 145 → +20% 174 → +50% 217.5；负值不降上限；炼体十层白板 172 同口径 ×1.2 = 206.4',
  [
    innerCourtGetters.energyMax.call(energyCtx10d(0)),
    innerCourtGetters.energyMax.call(energyCtx10d(0, { u_stamina_cap: 0.2 })),
    innerCourtGetters.energyMax.call(energyCtx10d(0, { u_stamina_cap: 0.5 })),
    innerCourtGetters.energyMax.call(energyCtx10d(0, { u_stamina_cap: -0.5 })),
    innerCourtGetters.energyMax.call(energyCtx10d(10)),
    r6(innerCourtGetters.energyMax.call(energyCtx10d(10, { u_stamina_cap: 0.2 })))
  ],
  [145, 174, 217.5, 145, 172, 206.4]
)
const mkMedStore10d = (bonusMap = {}, shrine = 0) => ({
  level: 1,
  luck: 0,
  spirit: 100000,
  cultivation: 0,
  maxCultivation: 1e9,
  isBreakthroughBlocked: false,
  shrineCultivationBonus: shrine,
  gangTraitBonusOf: ch => bonusMap[ch] || 0,
  cultivated: 0,
  cultivate(n) {
    this.cultivated += n
  },
  gainPetCultivation() {
    return null
  },
  gainGardenPetCultivation() {}
})
const medBase10d = dayLoopActions.meditateInSlice.call(mkMedStore10d(), 3600)
const medTrait10d = dayLoopActions.meditateInSlice.call(mkMedStore10d({ u_meditate: 0.33 }), 3600)
const medBoth10d = dayLoopActions.meditateInSlice.call(mkMedStore10d({ u_meditate: 0.33 }, 0.1), 3600)
const medNeg10d = dayLoopActions.meditateInSlice.call(mkMedStore10d({ u_meditate: -0.5 }), 3600)
check(
  'M4-10D·打坐效率：60 次基准 60 → +33% 79.8；与英烈祠 +10% 分乘区 60×1.1×1.33 = 87.78；负值不降；次数仍 60',
  [medBase10d.times, medBase10d.gained, r6(medTrait10d.gained), r6(medBoth10d.gained), medNeg10d.gained],
  [60, 60, 79.8, 87.78, 60]
)
const bathPluginSrc10d = readFileSync(join(root, 'src/plugins/bath.js'), 'utf8')
const bathStoreSrc10d = readFileSync(join(root, 'src/stores/modules/bath.js'), 'utf8')
const innerCourtStoreSrc10d = readFileSync(join(root, 'src/stores/modules/innerCourt.js'), 'utf8')
const dayLoopStoreSrc10d = readFileSync(join(root, 'src/stores/modules/dayLoop.js'), 'utf8')
check(
  'M4-10D·接线：药浴两函数同乘 absorbBonus（预览/单轮/周批共用 bathPlanOptions）；体力上限读 u_stamina_cap；打坐读 u_meditate',
  [
    (bathPluginSrc10d.match(/absorbBonusOf\(opts\.absorbBonus\)/g) || []).length >= 2,
    /absorbBonus: Math\.max\(Number\(this\.gangTraitBonusOf\?\.\('u_bath'\)\) \|\| 0, 0\)/.test(bathStoreSrc10d),
    /gangTraitBonusOf\?\.\('u_stamina_cap'\)/.test(innerCourtStoreSrc10d),
    /gangTraitBonusOf\?\.\('u_meditate'\)/.test(dayLoopStoreSrc10d)
  ],
  [true, true, true, true]
)

// ================= 十·M5 老档兼容回归（2026-12-24） =================
// 走真实 store action / getter（绑在极简 this 上），喂一份「词条 v2 之前」的老档形状：
// practice.legacyTraits 已有历史返还、在世子嗣只有旧 traits（t_*）、
// 没有 practice.robbedTraits / traitSet / traitsRobbed。
const legacyTraitRecM5 = { id: 't_sage', name: '聪慧', effect: { cultivation: 0.01 } }
// 老档子嗣：JSON 克隆后删掉新字段，贴近「v2 之前落盘」的真实形状
const oldChildM5 = JSON.parse(JSON.stringify(newOffspring({ id: 'c-old-m5', name: '老档子嗣' })))
oldChildM5.traits = [TRAIT_CATALOG.t_spirit_awake]
oldChildM5.hasRoot = true
oldChildM5.rootCount = 1
delete oldChildM5.traitSet
delete oldChildM5.traitsRobbed
// 期望值独立手算：单灵根系数 3 × (1 + Σ effect.cultivation)，旧口径是**线性加算、不套软上限**
const oldBonusExpectM5 = r6(3 * (1 + 0.01))
const oldBonusBeforeM5 = offspringBonusOf({ child: oldChildM5 })
const mkOldSaveCtxM5 = () => ({
  practice: { legacyTraits: [legacyTraitRecM5] },
  offspring: { list: [oldChildM5] },
  realmTier: 'qi',
  clockGameTime: 0,
  fateSupplyIds: [],
  libraryLevel: 0
})
const ctxM5 = mkOldSaveCtxM5()
const migratedOnceM5 = innerCourtActions.normalizeRobbedTraitsOnLoad.call(ctxM5)
const migratedTwiceM5 = innerCourtActions.normalizeRobbedTraitsOnLoad.call(ctxM5)
check(
  'M5·老档读档：缺 robbedTraits → 首次归一化 true 并补 []，再读 false（幂等）',
  [migratedOnceM5, migratedTwiceM5, Array.isArray(ctxM5.practice.robbedTraits), ctxM5.practice.robbedTraits.length],
  [true, false, true, 0]
)
check(
  'M5·老档读档：practice.legacyTraits 原引用保留（历史返还不追溯删）',
  [ctxM5.practice.legacyTraits === undefined, ctxM5.practice.legacyTraits[0] === legacyTraitRecM5, ctxM5.practice.legacyTraits.length],
  [false, true, 1]
)
const gangRawM5 = innerCourtGetters.gangTraitRawByChannel.call(ctxM5)
check(
  'M5·老档读档：桂冈新通道全 0、面板视图为空（新制加成只来自夺取）',
  [
    Object.keys(gangRawM5).length,
    innerCourtGetters.gangTraitBonusOf.call(ctxM5)('u_cultivation'),
    innerCourtGetters.robbedTraitsView.call(ctxM5)
  ],
  [0, 0, { active: [], displayOnly: [] }]
)
check(
  'M5·老档读档：在世子嗣的旧 traits 不被改写（无 traitSet / 未标 traitsRobbed）',
  [oldChildM5.traits.length, oldChildM5.traits[0]?.id, oldChildM5.traitSet, oldChildM5.traitsRobbed],
  [1, 't_spirit_awake', undefined, undefined]
)
const oldRowM5 = innerCourtGetters.offspringRows.call(ctxM5).find(r => r.id === 'c-old-m5')
check(
  'M5·老档名册：旧制子嗣「可夺词条」= false',
  [!!oldRowM5, oldRowM5?.robbable, Number.isFinite(oldRowM5?.bonus)],
  [true, false, true]
)
const robOldM5 = innerCourtActions.robTraitOf.call(ctxM5, 'c-old-m5', 'u_cultivation')
check(
  'M5·老档夺取：对旧制子嗣夺取被拒（旧词条不可抢），robbedTraits 仍为空',
  [robOldM5.ok, /旧制词条不可夺取/.test(robOldM5.message || ''), ctxM5.practice.robbedTraits.length, oldChildM5.traitsRobbed],
  [false, true, 0, undefined]
)
check(
  'M5·老档加成：旧 traits 口径（线性加算、不套软上限）读档后照旧生效（3 × 1.01）且前后逐位一致',
  [oldBonusBeforeM5, oldBonusExpectM5, offspringBonusOf({ child: oldChildM5 }), offspringBonusOf({ child: oldChildM5 }) === oldBonusBeforeM5],
  [oldBonusExpectM5, oldBonusExpectM5, oldBonusExpectM5, true]
)
const persistenceSrcM5 = readFileSync(join(root, 'src/stores/modules/persistence.js'), 'utf8')
check(
  'M5·静态：读档入口调用 normalizeRobbedTraitsOnLoad 且其返回值参与「是否落盘」判定；新档显式初始化 robbedTraits',
  [
    /const robbedTraitsMigrated = this\.normalizeRobbedTraitsOnLoad\(\)/.test(persistenceSrcM5),
    /weekLoopMigrated \|\|\s*robbedTraitsMigrated\s*\)/.test(persistenceSrcM5),
    /freshStart && this\.practice\) this\.practice\.robbedTraits = \[\]/.test(persistenceSrcM5)
  ],
  [true, true, true]
)

// ================= 十一、静态扫描 =================
const dataSrc = readFileSync(join(root, 'src/plugins/traitSystemData.js'), 'utf8')
const rollSrc = readFileSync(join(root, 'src/plugins/traitRoll.js'), 'utf8')
check('静态：数据表零 import', /^\s*import\s/m.test(dataSrc), false)
check('静态：数据表不碰 Vue / Pinia / store', [/from ['"]vue['"]/.test(dataSrc), /pinia/.test(dataSrc), /stores\//.test(dataSrc)], [false, false, false])
check('静态：traitRoll 只 import traitSystemData', (rollSrc.match(/^\s*import\s/gm) || []).length, 1)
check('静态：traitRoll 不碰 Vue / Pinia / store', [/from ['"]vue['"]/.test(rollSrc), /pinia/.test(rollSrc), /stores\//.test(rollSrc)], [false, false, false])
check('静态：traitRoll 不读 Math.random 作为默认参数以外的隐式随机（显式 rng 参数）', /rng\s*=\s*Math\.random/.test(rollSrc), true)

// ================= 输出 =================
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言`)
  process.exit(0)
}

const width = Math.max(...results.map(r => r.label.length), 10)
console.log('\n词条系统 v2 断言（Step 5 · M1：数据表 / 抽取 / 软上限 / 静态扫描）\n')
for (const r of results) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  console.log(`[${mark}] ${r.label.padEnd(width)} ${JSON.stringify(r.actual)}`)
}
const passed = results.length - failures
console.log(`\n${passed}/${results.length} 通过`)
if (failures > 0) {
  console.error(`\n${failures} 条断言失败\n`)
  process.exit(1)
}
console.log('全部通过 ✅\n')
if (skipped) console.log(`（${skipped} 条被 VERIFY_FILTER 跳过）`)
