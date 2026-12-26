// 模块二 · 内宅 / 多子多福的 store 侧
//
// state 两个顶层键：`innerCourt`（侍妾、体力、流水账）与 `offspring`（子嗣、诞生队列）。
// 键名已对着 12 个模块的全量 state 表逐键核对，无碰撞 ——
// ⚠ index.js 的 assertUnique **只查 getter/action 重名，不查 state 键重名**，
//   撞了是静默覆盖（practice.js 记过这个教训）。新增顶层键必须重跑一遍核对。
// ⚠ 尤其**不要**把 `energy` 提升成顶层键：以后任何模块新增顶层 `energy` 都会
//   静默覆盖内宅体力。永远走 `innerCourt.energy`。
//
// 数值与判定全在 plugins/innerCourt.js（纯函数、可被 node 直接断言）；
// 本文件只做状态、副作用与落盘。

import {
  TUNING,
  GAME_SECONDS_PER_DAY,
  rankName,
  promotedRankOf,
  energyMaxOf,
  pregnancyChanceOf,
  rollPregnancy,
  rollOffspring,
  rollOffspringGender,
  legacyOffspringGender,
  generateMaiden,
  offspringBonusOf,
  gameDayOf,
  hourOfDay,
  remainingDays,
  normalizePregnancy,
  normalizeWifeOnLoad,
  // ---------- 妻妾生命周期 / 仙龄迁移 ----------
  AGE_SCALE_VERSION,
  ageScaleFromPerYearOf,
  rebaseBirthTimeOf,
  wifeAgeYearsOf,
  wifeLifespanOf,
  isAliveWife,
  isRetiredWifeOf,
  rollPregnancyDays,
  randomOffspringName,
  // ---------- 姓名系统重构（2026-11-19）----------
  mortalRankKeyOf,
  nextMortalRankOf,
  offspringNameConflictOf,
  AUTO_RULES,
  pickAutoWives,
  // ---------- P14 成长 / 繁育 ----------
  bonusCapOf,
  applyBonusSoftCap,
  rawChildrenBonus,
  canMarryOf,
  canFightOf,
  coupleHasRoomOf,
  wifeHasRoomOf,
  // ---------- 内宅周报（2026-11-08）----------
  courtWeekOf,
  emptyCourtWeekStats,
  hasCourtWeekActivityOf,
  unionWifeIdsOf,
  COURT_WEEKLY_LOG_LIMIT,
  COURT_WEEKLY_VERSION,
  generateSpouse,
  rollSpousePregnancy,
  spouseChanceOf,
  // ---------- B17-a 孕产与生育模型（2026-11-10）----------
  fertilityCoefOf,
  fertilityWindowOf,
  fertilityTierOfRank,
  rankLifespanOf,
  recoveryDaysOf,
  spouseAgeYearsOf,
  legacySpouseBirthTimeOf,
  populationCapOf,
  householdCapOf,
  offspringGrowthOf,
  // ---------- P15.5 洗命 / 血脉遗传 ----------
  rollWashedProfileOf,
  autoWashProfileOf,
  legacySpouseRootCount,
  rootCountName,
  qualityOfRootCount,
  legacyFatesOf,
  // ---------- 子嗣修炼 / 家族工作（2026-10-20）----------
  canCultivateOf,
  advanceCultivationOf,
  // ---------- 修炼位（B14-c #6，2026-11-04）----------
  cultivationSlotsOf,
  pickCultivatorIdsOf,
  // ---------- 传功阁（B14-c #7，2026-11-05）----------
  pickArtForChildOf,
  libraryArtPoolOf,
  offspringLibraryCoefOf,
  legacyCultivationLevelOf,
  offspringRealmNameOf,
  offspringCultivationGainOf,
  offspringCompanionFitOf,
  offspringLevelCostOf,
  canDoFamilyJobOf,
  pendingJobOffspringOf,
  autoFamilyJobUnlockedOf,
  assignFamilyJobsOf,
  FAMILY_JOBS,
  familyJobById,
  familyJobOutputOf,
  familyJobBlockOutputOf,
  familyJobBonusOf,
  familyJobExpectedBonusOf,
  traitArtOf,
  specialtyOf,
  EXPEDITION_MODES,
  // ---------- 子嗣寿命（B1，2026-10-30）----------
  cnNumeral,
  traitEffectOf,
  isAliveOffspringOf,
  offspringRootElementsOf,
  clearDeceasedOffspringFieldsOf,
  deceasedSkeletonBelowGenerationOf,
  isDeceasedSkeletonTargetOf,
  slimDeceasedOffspringToSkeletonOf,
  offspringAgeYearsOf,
  offspringLifespanOf,
  isOffspringLifespanOverOf,
  isOffspringLifespanWarningOf,
  formatOffspringObituaryOf,
  // ---------- 离线活跃索引（P62 阶段 C，2026-11-13）----------
  buildOffspringIndexOf,
  blockWorkDaysOf,
  offspringDeathSecondsOf,
  offspringLifespanWarnSecondsOf,
  offspringMarryReadySecondsOf,
  // ---------- 侍妾月饷（B6，2026-11-14）----------
  planWifeStipendsOf
} from '../../plugins/innerCourt.js'
// 气运轮盘（2026-11-24）：在线路径用按 list 增量缓存的出生成就计数器
import {
  buildBirthCountersOf,
  absorbBirthCountersOf,
  evaluateOffspringAchievementsOf,
  emptyBirthCountersSnapshotOf,
  hydrateBirthCountersOf,
  mergeBirthCountersOf,
  birthCountersSnapshotHasBirthsOf
} from '../../plugins/offspringAchievements.js'
import {
  emptyPendingByTierOf,
  lotteryDrawCountOf,
  lotteryTierCountsOfDrawsOf
} from '../../plugins/lottery.js'
// B6：游戏月序号与月俸共用同一个「30 游戏天 = 1 月」口径
import { monthIndexOf } from '../../plugins/salary.js'
import {
  expeditionModeOf,
  expeditionModeNameOf,
  expeditionMapOf,
  canExpeditionOf,
  pickExpeditionChildren,
  resolveOffspringExpeditionDay
} from '../../plugins/offspringExpedition.js'
// 子嗣装备（P36 第 3 步）：纯函数在插件层，store 只搬物品与落盘
import {
  OFFSPRING_EQUIP_SLOTS,
  OFFSPRING_EQUIP_SLOT_NAME,
  canOffspringEquip,
  emptyOffspringEquipment
} from '../../plugins/offspringEquipment.js'
// 子嗣人口层（批次 21）：纯函数在插件层，store 只做读档折叠与在线日结接入
import {
  POPULATION_FOLD_ENABLED,
  POPULATION_LAYER_VERSION,
  emptyPopulationLayer,
  foldOffspringIntoPopulation,
  advancePopulationLayer,
  addOffspringBirthToPopulationLayer,
  isPopulationCandidateOf,
  populationAliveCountOf,
  populationListSummaryOf,
  populationWorkableCountOf,
  assignPopulationJobsOf,
  settlePopulationJobsOf
} from '../../plugins/offspringPopulation.js'
import { RECIPES, buildCraftedItem } from '../../plugins/arts.js'
import { createItemInstance, fateDefOf, fateRefsOf } from '../../plugins/items.js'
import {
  gainInto,
  instanceOf,
  isStackable,
  nextInstanceIdOf,
  unitsOf
} from '../../plugins/stacks.js'
import { getRandomHerb, herbToPlantOf } from '../../plugins/herbs.js'
import {
  addCurrency,
  spendCurrencyFrom,
  formatSecular,
  formatSpiritual,
  formatAmount
} from '../../plugins/currency.js'
import {
  buildInitialInnerCourt,
  buildInitialOffspring,
  newOffspring,
  OFFSPRING_GENDER_META,
  TRAIT_CATALOG,
  ART_KINDS
} from '../../plugins/innerCourtData.js'
// B14-c #7 传功阁：功法名与品阶展示
import { QI_ART_MAP } from '../../plugins/cultivationData.js'
import { getRealmName } from '../../plugins/realm.js'
import { emitDing, emitNotice } from '../../plugins/notice.js'
import { MODES } from '../../plugins/idleMode.js'
// P62 方向 6：离线块内历练走期望值（开关 `offspringExpect`）
import { OFFLINE_TUNING } from '../../plugins/offlineSimulation.js'
// P62 阶段 H（2026-11-15）：历练奖励块内先合并再落账（纯函数，无依赖环）
import { mergeRewardsOf } from '../../plugins/explorationExpect.js'
// B16 #4（2026-11-07）：陨落讣告要写难度名 / 层名。plugins/secretRealm 不反向依赖 store，无环。
import { difficultyNameOf, floorBandNameOf, deathCultivationReturnOf } from '../../plugins/secretRealm.js'
// P62 阶段 L（2026-11-15）：加成 memo 只对影子 store 开放（见文件内 `offspringRawBonusMemo`）
import { isPlainStore } from './plainStore.js'
// 词条 v2 · M3（2026-12-23）：抢夺动作 / 桂冈侧汇总 / 读档归一化（纯函数，零 store 依赖）
import {
  buildRobbedTraitRecordOf,
  markSecondaryRobbedOf,
  normalizeRobbedTraitsOf,
  robbedSpecialtiesOf,
  robbedTraitsViewOf,
  summarizeGangRobbedTraitsOf,
  validateRobTraitOf
} from '../../plugins/traitRoll.js'

/**
 * 离线活跃索引（P62 阶段 C，2026-11-13 · 《模块九》§3.7）：只活在一次离线重放的同步调用里。
 *
 * ⚠ **不进 Pinia state** —— 1,436 条子嗣引用进响应式会直接把重放拖慢（P62 的初衷）。
 * ⚠ 在线路径永远拿到 `null`：索引只由 `runOfflineSimulation` 在开始 / 结束时开合。
 */
let offlineCourtIndex = null

/** 人口层是否已启用（单向：version >= 1 后不回退） */
const populationLayerActiveOf = store =>
  Number(store?.offspring?.population?.version) >= POPULATION_LAYER_VERSION
/** 人口层存活总数（未启用时恒 0） */
const populationLayerAliveOf = store =>
  populationLayerActiveOf(store) ? populationAliveCountOf(store.offspring.population) : 0
/** 各代称呼（与子嗣概况「各代存活」、家族树聚合节点共用同一套） */
const GENERATION_LABELS = { 1: '子辈', 2: '孙辈', 3: '曾孙辈', 4: '玄孙辈' }
const generationLabelOf = generation => GENERATION_LABELS[generation] || `第 ${generation} 代`

/**
 * 子嗣**原始**加成的记忆化格子（P62 阶段 L，2026-11-15 · 《模块九》§3.18）。
 *
 * 为什么要有它：影子 store（方向 5）把 getter 变成「每次访问重算」，而
 * `spiritPerGameHour → offspringCultivationBonus → offspringRawBonus` 这条链
 * **每次都扫全族**（真档 4,148 人 × 每块十几次读数）。原来靠 Pinia 的 computed
 * 缓存兜着，换成普通对象后缓存没了 —— 真档里值 ≈1.8~2.4 秒。
 *
 * 键为什么是 `(list.length, aliveCount)` 就够（**可证**，别随手改成别的）：
 *   · `list` 只增不删（寿终 / 陨落都是改 `status`，家族树还要读），长度单调递增；
 *   · `aliveCount` 是索引里增量维护的存活数，出生 +1、死亡 −1，**对单个子嗣单调**。
 *   时刻 t1 < t2 两者都相等 ⇒ t1 之后没有出生（长度没变）；又因存活集只会缩小且
 *   大小相同 ⇒ 存活集相等（死的人一模一样）。所以加成之和必然相等。
 *   · 玩家本命画像 / 传承词条在重放期间不会变（不换装备）；修士寿终返还的传承
 *     词条发生在 `aliveCount` 递减的同一步，键自然失效。
 *
 * ⚠ **只对影子 store 生效**（`offlineCourtIndex` 非空 **且** `isPlainStore(this)`）：
 *   真 store 的 getter 是 computed，键里的 `aliveCount` 不是响应式依赖 ——
 *   吃了缓存会停在「人已经死了」的旧值。在线路径照旧现算，那边本来就有 computed 兜着。
 */
let offspringRawBonusMemo = { key: '', value: 0 }

/**
 * 繁育桶的预筛视野（游戏天）：**所有相位里最长的块长**（金丹 180 天，`OFFLINE_TUNING.blockDays`）。
 * 未婚男性按「块末能到青年」预筛 —— 视野取最长块就一定不漏；多收进来的几个
 * 每块仍会被 `canMarryOf` 再判一次，不会提前娶亲。
 */
const OFFLINE_COURT_BREEDER_HORIZON_DAYS = 180

/**
 * 在线的出生成就计数器缓存（2026-11-24，《模块二》§6.0.2.1）。
 *
 * 键 = **list 数组身份 + 已吸收条数**：`list` 只增不删（与 P62 的名字 Set 同口径），
 * 载入新档 / 离线影子 store 会换数组身份 ⇒ 自动重建；离线重放根本不走这里
 * （读 `offlineCourtIndex.achievementCounters`）。
 * ⚠ 只能在 action 里读（`birthAchievementCountersOf`），别写成 getter ——
 *   Pinia computed 会把非响应式的 `size` 冻结成首次的值。
 */
let birthCounterCache = { list: null, size: 0, counters: null }

const birthCountersForListOf = list => {
  const items = Array.isArray(list) ? list : []
  if (
    !birthCounterCache ||
    birthCounterCache.list !== items ||
    birthCounterCache.size > items.length
  ) {
    birthCounterCache = { list: items, size: items.length, counters: buildBirthCountersOf(items) }
    return birthCounterCache.counters
  }
  for (let i = birthCounterCache.size; i < items.length; i += 1) {
    absorbBirthCountersOf(birthCounterCache.counters, items[i])
  }
  birthCounterCache.size = items.length
  return birthCounterCache.counters
}

/**
 * 全族出生成就计数器（批次 21 第 4 节）= 个体层计数器 + 人口层折叠快照。
 *
 * 折叠掉的凡人不再是 `offspring.list` 的条目，它们的出生计数落在
 * `offspring.population.counters`（可序列化快照）；判定任意一次出生前都把两边合并。
 * 两边互不相交（折叠时条目已从 list 移出），所以直接相加即可。
 */
const mergedBirthCountersOf = store => {
  const base = offlineCourtIndex
    ? offlineCourtIndex.achievementCounters
    : birthCountersForListOf(store.offspring?.list)
  const snapshot = store.offspring?.population?.counters
  if (!birthCountersSnapshotHasBirthsOf(snapshot)) return base
  return mergeBirthCountersOf(base, hydrateBirthCountersOf(snapshot))
}

/**
 * B①（2026-12-26）：落库前从抽取结果里剥掉兼容旧字段 `fate`（= fates[0] 的副本）。
 * B②（2026-12-26）：同时把 `fates` 压成底材 id 引用（对不上当前底材的老快照原样保留对象）。
 * 新子嗣只存 `fates`；`rollOffspring` 的返回值保留 `fate` 给老断言 / 老调用方兜底。
 */
const withoutLegacyFateOf = roll => {
  if (!roll || typeof roll !== 'object') return roll
  const { fate: _legacyFate, ...rest } = roll
  if ('fates' in rest) rest.fates = fateRefsOf(rest.fates)
  return rest
}

/** 人口层折叠出生 → 判定成就用的最小档案（无灵根、无生母、无本命） */
const foldedBirthSubjectOf = roll => ({
  hasRoot: false,
  rootCount: 0,
  traits: Array.isArray(roll?.traits) ? roll.traits : [],
  // 词条 v2：折叠出生同样带 traitSet（成就判定读它）
  traitSet: roll?.traitSet && typeof roll.traitSet === 'object' ? roll.traitSet : null,
  fates: [],
  fate: null,
  motherId: ''
})

/**
 * 一卷折叠出生（无灵根孙辈凡人）的成就判定 + 计数吸收（批次 21 第 4 节）。
 * 先按「本次出生之前」合并计数判定，再把本次出生并入人口层计数快照。
 * 返回 `{ ids, draws }`；抽数由调用方通过轮盘模块入账（`recordFoldedBirthsLotteryOf`）。
 */
const recordFoldedBirthOfStore = (store, roll) => {
  const subject = foldedBirthSubjectOf(roll)
  const ids = evaluateOffspringAchievementsOf(subject, mergedBirthCountersOf(store))
  const population = store.offspring?.population
  if (population && typeof population === 'object') {
    if (!population.counters || typeof population.counters !== 'object') {
      population.counters = emptyBirthCountersSnapshotOf()
    }
    absorbBirthCountersOf(population.counters, subject)
  }
  return { ids, draws: lotteryDrawCountOf(ids.length) }
}

/**
 * 家族工作产出**落账**（批次 21 第 5 节抽出的共用尾段）：现银直给 / 灵石可延后 /
 * 灵植按「底材 + 成色」合并入包 / 法器按配方合并入包 / 写一条「家族产业」流水。
 * 个体层（`advanceFamilyJobs`）与人口层（`advanceOffspringPopulationLayer` 块内精算）共用。
 *
 * ⚠ 灵植 / 法器的掷骰次数与顺序与原 `advanceFamilyJobs` 逐件入包**完全一致**
 *   （`getRandomHerb` 仍按件调用、法器仍按件抽配方），只是每个键最后入包一次。
 * @returns {number} 被延后到块末的灵石（`deferSpiritual` 为 false 时恒 0）
 */
const creditFamilyJobOutput = (store, total, { deferSpiritual = false, workers = 0 } = {}) => {
  const outs = total || {}
  if (!(Number(outs.secular) > 0 || Number(outs.spiritual) > 0 || Number(outs.herbs) > 0 || Number(outs.forgeItems) > 0)) {
    return 0
  }
  if (outs.secular) store.currency = addCurrency(store.currency, 'secular', outs.secular)
  // P62 阶段 B：灵石通道可延后（离线块末入账）—— 扣下不落，由调用方补
  if (outs.spiritual && !deferSpiritual) {
    store.currency = addCurrency(store.currency, 'spiritual', outs.spiritual)
  }
  // P62 方向 7（2026-11-14）：先按「底材 + 成色」累计件数，最后每个键入包一次。
  // 掷骰次数与顺序与逐件入包**完全一致**（`getRandomHerb` 仍按件调用、法器仍按件抽配方），
  // 省掉的只是几万次 `gainInto` 的找堆 —— 真档里这一项单独占 8.5 秒。
  const herbBuckets = new Map()
  for (let i = 0; i < total.herbs; i += 1) {
    // 2026-11-08：灵草退役 → 家族工作直接产**灵植**（`herbToPlantOf` 是唯一折算真源，
    // 保持旧的 `getRandomHerb` 权重，只是落点从死掉的 `herbs` 换成能用的 `items`）
    const target = herbToPlantOf(getRandomHerb())
    if (!target) continue
    const key = `${target.base.id}|${target.quality}`
    const bucket = herbBuckets.get(key)
    if (bucket) bucket.units += 1
    else herbBuckets.set(key, { base: target.base, quality: target.quality, units: 1 })
  }
  for (const bucket of herbBuckets.values()) {
    const item = createItemInstance(bucket.base, { quality: bucket.quality })
    if (item) store.gainItemCount(item, bucket.units, { save: false })
  }
  // 家族工作只做**凡俗**配方（B11-a1 起 RECIPES 里还有灵器配方，
  // 那些要走真实扣料，不能在这里凭空产出）
  const familyRecipes = RECIPES.filter(recipe => recipe.output?.kind === 'crafted')
  const forgeBuckets = new Map()
  for (let i = 0; i < total.forgeItems; i += 1) {
    const recipe = familyRecipes[Math.floor(Math.random() * familyRecipes.length)]
    if (!recipe) break
    const bucket = forgeBuckets.get(recipe.id)
    if (bucket) bucket.units += 1
    else forgeBuckets.set(recipe.id, { recipe, units: 1, seq: i + 1 })
  }
  for (const bucket of forgeBuckets.values()) {
    const item = buildCraftedItem(bucket.recipe, { seq: bucket.seq })
    // P62：炼器产物可堆叠 —— 走 `gainItemCount`（它同时按件累加 itemsFound 并识别堆）。
    if (item) store.gainItemCount(item, bucket.units, { save: false })
  }

  const parts = []
  if (outs.secular) parts.push(formatSecular(outs.secular))
  if (outs.spiritual) parts.push(formatSpiritual(outs.spiritual))
  if (outs.herbs) parts.push(`${Math.round(outs.herbs)} 灵植`)
  if (outs.forgeItems) parts.push(`${Math.round(outs.forgeItems)} 法器`)
  if (parts.length) {
    const who = workers > 0 ? `${workers} 人当值` : '人口层当值'
    store.pushCourtLog(`家族产业：${who}，入${parts.join('、')}`)
  }
  return deferSpiritual ? Number(total.spiritual) || 0 : 0
}

/**
 * 批次 21 第 5 节：块内每日存活总人口（给封地税收 / 徭役人口分母逐日精算）。
 *
 * 口径 = 块内第 k 个 00:00 内宅日结后的「个体层 + 人口层」存活数：
 *   · 个体层：块首存活 − 截至当日 00:00 的凡人寿终（`deathAts`，真实死亡时刻）
 *     + 截至当日已物化的灵根出生（`rootedAts`，`birth.at` 为引擎逐日出生时刻）
 *     + 块末才结算的其余净增减（个体层出生 / 修士寿终 / 桂冈亲生 —— 块化路径本就在块末判，
 *       全记到最后一天 `otherDelta`，保证末日值 = 块末 `index.aliveCount`）；
 *   · 人口层：引擎逐日返回的 `layerAliveByDay[k]`。
 * 无活跃索引（在线路径）时返回 `null`（封地退回固定值 / getter）。
 */
const buildDailyPopulationOf = ({
  index = null,
  aliveAtStart = 0,
  span = 1,
  blockFrom = 0,
  endAlive = 0,
  deathAts = [],
  rootedAts = [],
  layerAliveByDay = []
} = {}) => {
  if (!index) return null
  const dayCount = Math.max(Math.floor(Number(span)) || 0, 0)
  if (!dayCount) return null
  const daySeconds = GAME_SECONDS_PER_DAY
  const firstMidnight = (Math.floor((Number(blockFrom) || 0) / daySeconds) + 1) * daySeconds
  const start = Math.max(Number(aliveAtStart) || 0, 0)
  const deaths = (Array.isArray(deathAts) ? deathAts : [])
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  const roots = (Array.isArray(rootedAts) ? rootedAts : [])
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  // 块末才结算的个体层净变化：末日值 = 块末 `index.aliveCount`
  const otherDelta = Math.max(Number(endAlive) || 0, 0) - start + deaths.length - roots.length
  let deadCount = 0
  let rootCount = 0
  const out = []
  for (let k = 0; k < dayCount; k += 1) {
    const midnight = firstMidnight + k * daySeconds
    while (deadCount < deaths.length && deaths[deadCount] <= midnight) deadCount += 1
    while (rootCount < roots.length && roots[rootCount] <= midnight) rootCount += 1
    const individual = start - deadCount + rootCount + (k === dayCount - 1 ? otherDelta : 0)
    const layerAlive = k < layerAliveByDay.length ? Number(layerAliveByDay[k]) || 0 : 0
    out.push(Math.max(Math.max(individual, 0) + Math.max(layerAlive, 0), 0))
  }
  return out
}

/** 新生进索引：人口 +1；有灵根进修士桶，凡人进事件线（新生儿寿元远在块末之后，直接追加即可） */
const noteOffspringBornInIndex = child => {
  if (!offlineCourtIndex || !child) return
  // 气运轮盘：块内新生的成就计数（出生挂点在 push 之前，这里只补索引自己的账）
  if (offlineCourtIndex.achievementCounters) {
    absorbBirthCountersOf(offlineCourtIndex.achievementCounters, child)
  }
  offlineCourtIndex.aliveCount += 1
  // 阶段 G：名字集合追加（诞生查重读的就是它，漏加会生出重名的）
  offlineCourtIndex.names.add(String(child.name || ''))
  offlineCourtIndex.nameCount += 1
  // 姓名系统：凡人本房排行计数器 + 一代房号计数器（**块内必须同步**，
  // 漏加会让同一房的孩子拿到重复排行、或长房/二房重号）
  const rankKey = mortalRankKeyOf(child)
  offlineCourtIndex.birthRanks.set(rankKey, (offlineCourtIndex.birthRanks.get(rankKey) || 0) + 1)
  if (Math.max(Math.floor(Number(child.generation) || 1), 1) === 1) {
    offlineCourtIndex.firstGenCount += 1
  }
  if (child.hasRoot) {
    offlineCourtIndex.cultivators.push(child)
  }
  // 男婴到婚配年龄时按队列挪进繁育桶（出生时刻最晚，直接追加到队尾）
  if (child.gender === 'male') {
    const readyAt = offspringMarryReadySecondsOf(child)
    if (readyAt != null) offlineCourtIndex.youngMales.push({ child, at: readyAt })
  }
  if (child.hasRoot) return
  const deathAt = offspringDeathSecondsOf(child)
  if (deathAt != null) {
    offlineCourtIndex.mortalDeaths.push({ child, at: deathAt })
    offlineCourtIndex.mortalDeathAt.set(child.id, deathAt)
  }
  const warnAt = offspringLifespanWarnSecondsOf(child)
  if (warnAt != null) offlineCourtIndex.mortalWarnings.push({ child, at: warnAt })
}

/** 死亡 / 陨落出索引：人口 −1（寿终与秘境陨落两条路共用） */
const noteOffspringRemovedFromIndex = child => {
  if (!offlineCourtIndex || !child) return
  offlineCourtIndex.aliveCount = Math.max(offlineCourtIndex.aliveCount - 1, 0)
}

export const state = () => ({
  innerCourt: buildInitialInnerCourt(),
  offspring: buildInitialOffspring()
})

export const getters = {
  // ---------- 时间 ----------
  /** 当前游戏天（从 0 起）。内宅页**不在** PAUSE_ROUTES 里，停留时这个值会随游戏时间推进 */
  gameDay() {
    return gameDayOf(this.clockGameTime)
  },

  /**
   * 家族可配给子嗣的**同参物品池**（2026-10-28 B7）。
   *
   * = 背包 + 已装备 + 出战灵宠（`ownedFateItemIds`）+ 开局五件。
   * 配给**不消耗物品**、可共享 —— 只用来按子嗣本命算一个契合度。
   */
  fateSupplyIds() {
    const ids = new Set(this.ownedFateItemIds || [])
    for (const id of Object.keys(this.practice?.fateItems?.known || {})) ids.add(id)
    return [...ids]
  },

  // ---------- 体力 ----------
  /**
   * 体力上限 = 145 + 外功加成（《睡觉恢复》§五）。**派生值**，不进 state（存了会随炼体升级漂移）。
   * 词条 v2 · M4 第 10 批 D：桂冈抢来的「体力上限」（`u_stamina_cap`，无词条恒 0）乘在总上限上
   * —— 睡觉恢复按 `上限/4` 同比例放大、`spentToday` 的钳制与 `energy` 的余额自动跟随。
   */
  energyMax() {
    const base = energyMaxOf(this.bodyLevel) + TUNING.energy.fromOffspring + TUNING.energy.fromWives
    const bonus = Math.max(Number(this.gangTraitBonusOf?.('u_stamina_cap')) || 0, 0)
    return bonus > 0 ? base * (1 + bonus) : base
  },
  /**
   * 当前体力 = 上限 − 已耗。**两侧都 clamp**：
   *   下界 0 = 体力耗尽；上界 = 上限（睡觉补过头、或旧档里比新上限还大的 spentToday 都不会溢出）。
   *
   * ⚠ 字段名 `energy` 是历史包袱（存档键不能动），但它的**语义是体力**，
   *   文档与 UI 一律叫「体力」。新的「精力」（百艺的脑力）在 `dayLoop.focus`，别混。
   */
  energy() {
    const spent = this.innerCourt?.energy?.spentToday || 0
    return Math.min(Math.max(this.energyMax - spent, 0), this.energyMax)
  },
  /** 这点体力花得起吗（不部分执行） */
  canPayStamina(cost) {
    return this.energy >= (Number(cost) || 0)
  },
  canInteractToday() {
    return this.innerCourt?.lastInteractionDay !== this.gameDay
  },

  // ---------- 侍妾 ----------
  /** 全量（含已故）—— 家族树要读；内宅互动请走 livingWives / availableWives */
  wives() {
    return this.innerCourt?.wives || []
  },
  livingWives() {
    return this.wives.filter(isAliveWife)
  },
  /** 可留宿 = 活着 + 空闲 + **还在育龄内**（2026-11-10 B17-a：6 胎上限删除，闸门改育龄） */
  availableWives() {
    return this.livingWives.filter(w => w.status === 'idle' && wifeHasRoomOf(w, this.clockGameTime))
  },
  pregnantWives() {
    return this.livingWives.filter(w => w.status === 'pregnant')
  },
  recoveringWives() {
    return this.livingWives.filter(w => w.status === 'recovering')
  },
  periodWives() {
    return this.livingWives.filter(w => w.status === 'period')
  },
  passedAwayWives() {
    return this.wives.filter(w => w.status === 'passed_away')
  },

  /**
   * 受孕概率预览（设计 §5.5 要求 UI 的怀孕率列**由公式算出，不能手填**）。
   *
   * ⚠ **2026-11-12**：受孕率与好感、手动/自动、奖励期全部脱钩，只看位阶 + 育龄系数
   *   （凡人 30%/次）。UI 不显示百分比，改「预计间隔」（`pregnancyIntervalTextOf`）。
   */
  wifePregnancyChance() {
    return wife => {
      if (wife?.status && wife.status !== 'idle') return 0
      if (!wifeHasRoomOf(wife, this.clockGameTime)) return 0
      return pregnancyChanceOf({
        rank: wife?.rank,
        ageYears: wifeAgeYearsOf(wife, this.clockGameTime),
        // 词条新制 M4 第 10 批 C：桂冈 u_fertility 受孕率（cap +30%，缺省 0 = 旧值）
        fertilityBonus: this.gangTraitBonusOf?.('u_fertility')
      })
    }
  },

  /** 自动模式这一夜会挑哪些人（UI 用来预览「今晚会轮到谁」，不改任何状态） */
  autoNightPlan() {
    return pickAutoWives({
      wives: this.livingWives,
      rule: this.innerCourt?.autoRule,
      energy: this.energy,
      now: this.clockGameTime
    })
  },

  /** 内宅页顶部统计条一次取全（批次 21 第 4 节 4-3：人数 / 各代计入人口层，列表仍只列个体层） */
  courtSummary() {
    const wives = this.livingWives
    const living = this.livingOffspring
    const rooted = living.filter(c => c.hasRoot).length
    const males = living.filter(c => c.gender !== 'female')
    // 人口层（孙辈起无灵根凡人）：存活按人数计入总数 / 各代 / 性别 / 已婚，列表不逐人列
    const layer = populationLayerActiveOf(this)
      ? populationListSummaryOf(this.offspring.population)
      : null
    const layerAlive = layer ? layer.alive : 0
    // 2026-10-20：按代汇总。原来只报「孙辈」，到曾孙辈就说不清了。
    const genCounts = new Map()
    for (const c of living) {
      const gen = Math.max(Math.floor(Number(c.generation)) || 1, 1)
      genCounts.set(gen, (genCounts.get(gen) || 0) + 1)
    }
    if (layer) {
      for (const [key, count] of Object.entries(layer.byGeneration)) {
        const gen = Math.max(Math.floor(Number(key)) || 1, 1)
        genCounts.set(gen, (genCounts.get(gen) || 0) + Math.max(Number(count) || 0, 0))
      }
    }
    const generations = [...genCounts.entries()]
      .filter(([, count]) => count > 0)
      .sort((a, b) => a[0] - b[0])
      .map(([generation, count]) => ({
        generation,
        count,
        label: generationLabelOf(generation)
      }))
    return {
      total: wives.length,
      /** 待孕 = 空闲 **且** 还在育龄内（2026-11-10：闸门从「6 胎」改成育龄窗口） */
      idle: this.availableWives.length,
      /** 空闲的总数（含已过育龄）—— 用来区分「都在孕」和「都老了」 */
      idleAll: wives.filter(w => w.status === 'idle').length,
      /** 在世且已过育龄的侍妾数（留宿不再有意义） */
      pastFertility: wives.filter(w => !wifeHasRoomOf(w, this.clockGameTime)).length,
      // `period` 统计已删（2026-10-29 P55-a 经期取消）；老档残留的 `period` 状态
      // 会在读档归一化 / 每日结算时被清成 idle，不会再被计数。
      pregnant: wives.filter(w => w.status === 'pregnant').length,
      recovering: wives.filter(w => w.status === 'recovering').length,
      passedAway: this.passedAwayWives.length,
      offspring: living.length + layerAlive,
      males: males.length + (layer ? layer.male : 0),
      females: living.length - males.length + (layer ? layer.female : 0),
      fallen: this.offspring.list.filter(c => c.status === 'fallen').length,
      passedAwayOffspring: this.offspring.list.filter(c => c.status === 'passed_away').length,
      /** 人口层已故（折叠已故 + 引擎寿终；不逐人条目） */
      populationDead: layer ? layer.dead : 0,
      rooted,
      rootless: living.length - rooted + layerAlive,
      /** 每代存活人数（子辈/孙辈/曾孙辈/玄孙辈…），UI 顶部逐个展示 */
      generations,
      /** 当前已传到第几代（只算活着的） */
      maxGeneration: generations.length ? generations[generations.length - 1].generation : 0,
      /** @deprecated 用 `generations` —— 只报孙辈会在曾孙辈出现后失真 */
      grandchildren:
        living.filter(c => (c.generation || 1) > 1).length +
        (layer
          ? Object.entries(layer.byGeneration).reduce(
              (n, [gen, count]) => n + ((Number(gen) || 0) > 1 ? Number(count) || 0 : 0),
              0
            )
          : 0),
      married: males.filter(c => !!c.spouse).length + (layer ? layer.married : 0),
      population: living.length + layerAlive,
      populationCap: this.offspringPopulationCap,
      atCap: this.offspringAtPopulationCap,
      bonus: this.offspringCultivationBonus,
      rawBonus: this.offspringRawBonus + this.legacyTraitsRawBonus,
      bonusCap: this.offspringBonusCap
    }
  },

  // ---------- 子嗣 ----------
  /**
   * 活着的子嗣。秘境陨落后条目保留（生母的 childrenIds 还指着它），
   * 但所有展示、加成、出战候选都必须过滤掉 fallen。
   */
  livingOffspring() {
    // 2026-10-19：老死（passed_away）与战死（fallen）都不算活着；
    // 条目保留，家族树要读。
    return (this.offspring?.list || []).filter(
      c => c.status !== 'fallen' && c.status !== 'passed_away'
    )
  },

  pendingBirths() {
    const ids = this.offspring?.pendingBirthIds || []
    if (!ids.length) return []
    const byId = new Map(this.offspring.list.map(c => [c.id, c]))
    return ids.map(id => byId.get(id)).filter(Boolean)
  },

  /**
   * 给列表页用：每行补上现算的加成（bonus 不进 state，只在这里派生）。
   *
   * ⚠ **包含陨落子嗣**（P12.5）：列表要显示「存活 / 陨落」状态列，
   *   陨落者的加成按 0 计（`sumChildrenBonus` 本来也会过滤，这里保持展示口径一致）。
   */
  offspringRows() {
    return (this.offspring?.list || []).map(c => ({
      ...c,
      bonus: isAliveOffspringOf(c) ? offspringBonusOf({ child: c }) : 0,
      // 子嗣修炼 / 岗位的展示派生值（不落盘，随层数与时钟现算）
      realmName: offspringRealmNameOf(c.realmLevel),
      realmMaxed: (Number(c.realmLevel) || 0) >= TUNING.offspringCultivation.maxLevel,
      // B1 寿元：列表红点（第 1 档）只看 90% 那条线；`ageYears` 给详情卡显示
      lifelongAge: offspringAgeYearsOf(c, this.clockGameTime),
      lifespanYears: offspringLifespanOf(c),
      lifespanWarn: isOffspringLifespanWarningOf(c, this.clockGameTime),
      cultivationNeed: offspringLevelCostOf(Math.max(Number(c.realmLevel) || 1, 1)),
      // 2026-10-28 B7：日增按「家族配给同参」现算，与每日结算同一口径
      cultivationGain: offspringCultivationGainOf(
        c,
        undefined,
        offspringCompanionFitOf(c, this.fateSupplyIds),
        this.libraryLevel
      ),
      // B14-c #7 传功阁：功法名 + `b − 1`（0%~21%，**不显示含 `k` 的净值**，
      // 否则会出现「学了功法显示 −20%」——《模块四》§13.9）
      libraryArtName: QI_ART_MAP[c.libraryArtId]?.name || '',
      libraryArtBonusPct: QI_ART_MAP[c.libraryArtId]
        ? (offspringLibraryCoefOf(c, this.libraryLevel) - 1) * 100
        : 0,
      jobName: familyJobById(c.job)?.name || '',
      // 历练配置 / 状态（派生值，不进存档）
      expeditionMode: expeditionModeOf(c),
      expeditionModeName: expeditionModeNameOf(expeditionModeOf(c)),
      expeditionMapName: expeditionMapOf(c)?.name || '—',
      expeditionEligible: canExpeditionOf(c, this.clockGameTime),
      injuryDays: Math.max(Math.floor(Number(c.injuryDays) || 0), 0),
      // 词条 v2 · M3：可夺 = 在世 + 新制词条包 + 该子嗣尚未被夺过（每子嗣 1 次）
      traitsRobbed: !!c.traitsRobbed,
      robbable:
        isAliveOffspringOf(c) &&
        !c.traitsRobbed &&
        !!c.traitSet &&
        Array.isArray(c.traitSet.secondaries) &&
        c.traitSet.secondaries.length > 0
    }))
  },
  rootedOffspring() {
    return this.livingOffspring.filter(c => c.hasRoot)
  },

  /** 可出战：有灵根 + 练气二层（秘境队伍、内宅统计共用） */
  fightReadyOffspring() {
    return this.livingOffspring.filter(c => canFightOf(c, this.clockGameTime))
  },

  /** 正在后台修炼（启蒙以上、未满级） */
  cultivatingOffspring() {
    return this.livingOffspring.filter(
      c =>
        canCultivateOf(c, this.clockGameTime) &&
        (Number(c.realmLevel) || 0) < TUNING.offspringCultivation.maxLevel
    )
  },

  /**
   * **修炼位总数** = 基础 50 + 快子峰木屋等级 × 10（B14-c #6，2026-11-04）。
   * 木屋未建照给基础名额，见 `TUNING.offspringCultivation.slots`。
   */
  offspringCultivationSlots() {
    return cultivationSlotsOf(Number(this.estateSafe?.buildings?.woodcutter) || 0)
  },

  /**
   * 修炼位视图（UI 用）：名额 / 在练人数 / 有资格人数 / 候补人数。
   * ⚠ 这是**静态视图**，不扣历练出去的人；日结算里 `pickCultivatorIdsOf` 会传 `excludedIds`。
   */
  offspringCultivationSlotView() {
    const slots = this.offspringCultivationSlots
    const picked = pickCultivatorIdsOf(this.offspring?.list || [], slots, {
      nowGameSeconds: Number(this.clockGameTime) || 0
    })
    return {
      slots,
      trained: picked.trained,
      eligible: picked.eligible,
      benched: picked.benched,
      /** 拿到名额的子嗣 id（名册行用；没进 = 候补） */
      ids: picked.ids
    }
  },

  /**
   * 传功阁等级（B14-c #7；2026-11-05 传功阁并入传功阁）。**实时读封地**，
   * 不存快照 —— 升级立即生效、老档零迁移（《模块四》§13.5）。
   */
  libraryLevel() {
    return Number(this.estateSafe?.buildings?.library) || 0
  },

  /**
   * 传功阁汇总（封地卡片 / 内宅统计共用）：
   * `knownCount` = 桂冈已收录功法数（= 子嗣可抽的池子来源）；
   * `learnedCount` = **在世**且已学功法的子嗣数；
   * `avgBonusPct` = 已学者的平均 `b − 1`（0~21%，**不含全局 `k`**）。
   */
  libraryView() {
    const level = this.libraryLevel
    const knownIds = Object.keys(this.practice?.qiArts?.known || {})
    let learned = 0
    let sumCoef = 0
    for (const child of this.offspring?.list || []) {
      if (!isAliveOffspringOf(child)) continue
      if (!QI_ART_MAP[child.libraryArtId]) continue
      learned += 1
      sumCoef += offspringLibraryCoefOf(child, level)
    }
    return {
      level,
      knownCount: knownIds.length,
      learnedCount: learned,
      avgBonusPct: learned ? (sumCoef / learned - 1) * 100 : 0
    }
  },

  /** 当前能安排家族工作的无灵根子嗣（含已安排的） */
  workableOffspring() {
    return this.livingOffspring.filter(c => canDoFamilyJobOf(c, this.clockGameTime))
  },

  /** 能上工但还没排岗的人数（真实待安排数，供「一键安排」与统计用） */
  pendingJobOffspringCount() {
    return pendingJobOffspringOf(this.offspring?.list, this.clockGameTime).length
  },

  /** 自动排班是否已开放（2026-12-22 #34：乡侯府 Lv.3） */
  autoFamilyJobUnlocked() {
    return autoFamilyJobUnlockedOf(this.estate?.buildings?.manor)
  },

  /**
   * 导航红点 / 子嗣页「可安排工作」气泡的唯一口径。
   * 乡侯府 Lv.3 起自动排班常开，再催玩家手动排岗属于骚扰 ⇒ 归零。
   */
  pendingJobHintCount() {
    return this.autoFamilyJobUnlocked ? 0 : this.pendingJobOffspringCount
  },

  /** 家族工作汇总：人数、六岗分布、每日产出预览（UI 顶部卡片） */
  familyWorkSummary() {
    const now = this.clockGameTime
    const workable = this.workableOffspring
    const workers = workable.filter(c => !!c.job)
    // 批次 21：人口层凡人无逐个条目，按人数自动排岗；计入岗位人数与日入预览
    const layerActive = populationLayerActiveOf(this)
    const layerJobs = layerActive
      ? assignPopulationJobsOf(populationWorkableCountOf(this.offspring?.population), {
          rotation: Math.floor((Number(now) || 0) / GAME_SECONDS_PER_DAY)
        })
      : {}
    let layerWorkers = 0
    for (const n of Object.values(layerJobs)) layerWorkers += Math.max(Number(n) || 0, 0)
    const jobs = FAMILY_JOBS.map(job => ({
      ...job,
      count: workers.filter(c => c.job === job.id).length + (Number(layerJobs[job.id]) || 0),
      output: familyJobOutputOf(job)
    }))
    const output = { secular: 0, spiritual: 0, herbs: 0, forgeItems: 0 }
    for (const worker of workers) {
      const out = familyJobOutputOf(familyJobById(worker.job))
      for (const key of Object.keys(output)) output[key] += out[key]
    }
    for (const job of FAMILY_JOBS) {
      const count = Number(layerJobs[job.id]) || 0
      if (!count) continue
      const out = familyJobOutputOf(job)
      const mult = 1 + familyJobExpectedBonusOf(job.id)
      for (const key of Object.keys(output)) output[key] += out[key] * mult * count
    }
    const parts = []
    if (output.secular) parts.push(formatSecular(output.secular))
    // 预览里 spiritual 可能带 0.5（账房），不能按整数面额拆
    if (output.spiritual) {
      parts.push(
        Number.isInteger(output.spiritual)
          ? formatSpiritual(output.spiritual)
          : `${formatAmount(output.spiritual)} 一阶`
      )
    }
    // 人口层期望词条加成是浮点，日入预览只显示整数（实际入账由余数器凑整，见 familyJobBlockOutputOf）
    if (output.herbs) parts.push(`${Math.round(output.herbs)} 灵植`)
    if (output.forgeItems) parts.push(`${Math.round(output.forgeItems)} 法器`)
    return {
      workable: workable.length + layerWorkers,
      workers: workers.length + layerWorkers,
      jobs,
      output,
      outputText: parts.join('、')
    }
  },

  /**
   * 子嗣历练汇总（子嗣页顶部卡片）。
   *
   * `assigned` 是玩家配置了探索的人数；`active` 是真正能出去且没超出 10 人上限的人数。
   * 配置数 > 上限时，排名靠后的当天按打坐结算（配置保留，等人退出后自动补位）。
   */
  offspringExpeditionSummary() {
    const now = this.clockGameTime
    const living = this.livingOffspring
    const eligible = living.filter(child => canExpeditionOf(child, now))
    const assigned = living.filter(child => expeditionModeOf(child) !== 'cultivate')
    const active = pickExpeditionChildren(this.offspring?.list || [], now)
    const cap = TUNING.offspringExpedition.maxExploring
    return {
      eligible: eligible.length,
      assigned: assigned.length,
      active: active.length,
      cap,
      overCap: Math.max(assigned.length - cap, 0),
      modes: EXPEDITION_MODES,
      report: this.offspring?.expeditionReport || null
    }
  },

  /** 人口层是否已启用（批次 21：>800 折叠后单向开启） */
  populationLayerActive() {
    return populationLayerActiveOf(this)
  },
  /** 人口层存活凡人总数（未启用时 0） */
  populationLayerAlive() {
    return populationLayerAliveOf(this)
  },
  /**
   * 人口层「名册汇总行」数据（批次 21 第 4 节 4-3）：未启用返回 null。
   * 各代按「存活 + 已故」合并列出（代际称呼与子嗣概况一致）。
   */
  populationLayerSummary() {
    if (!populationLayerActiveOf(this)) return null
    const summary = populationListSummaryOf(this.offspring.population)
    const gens = new Set([
      ...Object.keys(summary.byGeneration).map(Number),
      ...Object.keys(summary.deadByGeneration).map(Number)
    ])
    const generations = [...gens]
      .filter(g => g > 0)
      .sort((a, b) => a - b)
      .map(generation => ({
        generation,
        label: generationLabelOf(generation),
        alive: summary.byGeneration[generation] || 0,
        dead: summary.deadByGeneration[generation] || 0
      }))
      .filter(g => g.alive > 0 || g.dead > 0)
    return {
      alive: summary.alive,
      male: summary.male,
      female: summary.female,
      married: summary.married,
      dead: summary.dead,
      generations
    }
  },
  /** 全族活着的子嗣数（人口上限的分子；个体层 + 人口层，陨落者腾出名额） */
  offspringPopulation() {
    return this.livingOffspring.length + populationLayerAliveOf(this)
  },
  /**
   * 当前大境界（`qi` / `foundation` / `core`）—— 子嗣与内宅上限都按它解锁。
   * 真源仍是 `realm.js`，这里只是把「宿主内功层号 → tier」的派生收在一处。
   */
  realmTier() {
    return getRealmName(this.level).tier
  },
  /** 当前大境界的子嗣总上限（练气 626 / 筑基 1,500 / 金丹 2,400） */
  offspringPopulationCap() {
    return populationCapOf(this.realmTier)
  },
  offspringAtPopulationCap() {
    return this.offspringPopulation >= this.offspringPopulationCap
  },
  /**
   * **系统奖励期**（《模块二》§17.3，B17-a）：前 5 个有灵根的一代子嗣。
   *
   * 奖励期内受孕率沿用现役公式（6~12%），孕期 / 产后压到 90 / 10 天 —— 否则开局
   * 一次 0.14% 的掷骰要等现实几小时，第一个灵根子嗣根本出不来。
   *
   * ⚠ **计数是运行时派生的**（`generation === 1 && hasRoot`），**不新增存档字段**。
   *   老档已有 ≥5 个灵根子嗣 → 直接进自然期，这是**预期行为**；
   *   在孕的胎按 `pregnancyDays` 锁定，第 6 个出生不会改已在肚子里的那一胎。
   */
  offspringRewardActive() {
    const need = Number(TUNING.breeding.rewardRootedCount) || 5
    const born = (this.offspring?.list || []).filter(
      o => (Math.floor(Number(o?.generation)) || 1) === 1 && !!o?.hasRoot
    ).length
    return born < need
  },

  /** 宿主当前大境界对应的软上限 cap（练气 2.0 / 筑基 4.0 / 结丹 7.0 / 元婴 10.0） */
  offspringBonusCap() {
    return bonusCapOf(getRealmName(this.level).tier)
  },

  /** 未套软上限的原始加成之和 —— UI 用来展示「原始 +X% → 实际 +Y%」 */
  offspringRawBonus() {
    const list = this.offspring?.list
    if (!list?.length) return 0
    // 两处都直接喂全族：`rawChildrenBonus` 自己会滤掉陨落 / 寿终（与 `livingOffspring`
    // 同一条判据），少一次全表 filter 与数组分配。
    if (offlineCourtIndex && isPlainStore(this)) {
      const key = `${list.length}:${offlineCourtIndex.aliveCount}`
      if (offspringRawBonusMemo.key === key) return offspringRawBonusMemo.value
      const value = rawChildrenBonus(list)
      offspringRawBonusMemo.key = key
      offspringRawBonusMemo.value = value
      return value
    }
    return rawChildrenBonus(list)
  },

  /**
   * ★ 模块二的核心产出：有灵根子嗣提供的修炼加成（**按大境界软上限**，设计 §9.1）。
   *
   *   `总加成 = cap × (1 − e^(−原始/cap))`
   *
   * cap 跟宿主当前大境界走（练气 2.0 / 筑基 4.0 / 结丹 7.0 / 元婴 10.0），
   * 突破后立即重算。硬上限 +200% 已删除（2026-10-18）。
   * practice.js 的 `childrenCultivationBonus` 转读它，再喂给 spiritPerGameHour。
   */
  offspringCultivationBonus() {
    const raw = this.offspringRawBonus + this.legacyTraitsRawBonus
    if (!(raw > 0)) return 0
    // ⚠ **合并一套 cap**（2026-10-30 拍板）：子嗣加成与陨落返还先相加再套软上限，
    //   返还不会额外再开一份额度（否则练气期总加成能到 +400%）。
    return applyBonusSoftCap(raw, this.offspringBonusCap)
  },

  /**
   * 传承词条的原始加成（未套软上限）—— **只有 A 类（修炼加成）计入**。
   * 老档记录没有 `type` 字段，按 A 类算（它们本来就只有修炼数值）。
   */
  legacyTraitsRawBonus() {
    const list = this.practice?.legacyTraits || []
    return list.reduce((s, t) => {
      if (t?.type && t.type !== 'cultivation') return s
      return s + Math.max(Number(t?.effect) || 0, 0)
    }, 0)
  },

  /** B 类（战力）传承的乘区 —— 桂冈 `combatPanel` × (1 + 本值)，**无上限**（§15.5.4） */
  legacyCombatBonus() {
    const list = this.practice?.legacyTraits || []
    return list.reduce(
      (s, t) => (t?.type === 'combat' ? s + Math.max(Number(t?.effect) || 0, 0) : s),
      0
    )
  },

  /** 功法类传承：某类功法熟练度获取 +X（键 = `ART_KINDS`） */
  legacyArtBonusOf() {
    const list = this.practice?.legacyTraits || []
    const out = Object.fromEntries(Object.keys(ART_KINDS).map(kind => [kind, 0]))
    for (const t of list) {
      if (t?.type !== 'art' || !t.artKind || out[t.artKind] == null) continue
      out[t.artKind] += Math.max(Number(t?.effect) || 0, 0)
    }
    return out
  },

  /** 专精类传承：返回所有专精记录，装备面板按件取最高系数 */
  legacySpecialties() {
    return (this.practice?.legacyTraits || [])
      .filter(t => t?.type === 'specialty' && t.specialty)
      .map(t => ({ kind: t.specialty.kind, key: t.specialty.key, coef: t.specialty.coef }))
  },

  // ---------- 词条 v2 · 桂冈抢夺侧（M3，2026-12-23）----------
  /**
   * 桂冈抢来的词条按通道汇总（按桂冈自己的大境界取 cap，与子嗣侧互不挤占）：
   * `{ [channel]: { channel, id, name, unit, dir, count, raw, cap, value } }`；
   * 专精条目也落在自己的 channel 下（value = coef − 1，取最高不叠乘）。
   * 纯子嗣条目（岗位 / 子嗣寿元 / 子嗣成年）不进此表。
   */
  gangTraitRawByChannel() {
    return summarizeGangRobbedTraitsOf(this.practice?.robbedTraits, { realmTier: this.realmTier }).channels
  },
  /** 桂冈某通道当前生效加成（已套软上限；专精为 coef − 1；无则 0） */
  gangTraitBonusOf() {
    return channel => Number(this.gangTraitRawByChannel?.[channel]?.value) || 0
  },
  /** 桂冈词条面板视图：`{ active:[…生效中], displayOnly:[…仅展示（凑数 / 仅子嗣可用）] }` */
  robbedTraitsView() {
    return robbedTraitsViewOf(this.practice?.robbedTraits)
  },
  /**
   * 桂冈抢来的专精列表（M4 第 3 批，2026-12-24）：与 `legacySpecialties` 同形的
   * `[{ kind, key, coef }]`，全部保留（不合并成 1 条）—— `artifactPanel` 按器型各自取最高。
   */
  gangSpecialties() {
    return robbedSpecialtiesOf(this.practice?.robbedTraits)
  },

  // ---------- 侍妾池 ----------
  /** 当前大境界的内宅人数上限（练气 36 / 筑基 48 / 金丹 60；元婴 72 为占位值） */
  householdCap() {
    return householdCapOf(this.realmTier)
  },
  /**
   * 已占用的内宅名额：在世且**未过育龄**的侍妾。
   * 2026-12-02 起「颐养」不占名额（月饷照发到寿终，见 `isRetiredWifeOf`）；
   * 已故也不占名额（数组里保留给家族树，但不能再挡着买人）。
   */
  householdOccupied() {
    return this.livingWives.filter(w => !isRetiredWifeOf(w, this.clockGameTime)).length
  },
  /** 内宅还能再容纳多少人（郑家宝阁的侍妾池按它钳制购买次数与扣费） */
  maidenDrawCapacity() {
    return Math.max(this.householdCap - this.householdOccupied, 0)
  }
}

export const actions = {
  /**
   * 往内宅流水账里记一条。
   *
   * **按时间正序追加**（最新的在最后），UI 负责自动滚到底 —— 这是「流水」的观感：
   * 内宅不暂停时间，玩家待在这一页就能看着记录一行行往下长。
   * 超长时从**头部**裁掉最旧的。
   */
  pushCourtLog(text) {
    if (!this.innerCourt.interactionLog) this.innerCourt.interactionLog = []
    const log = this.innerCourt.interactionLog
    log.push({ day: this.gameDay, text })
    const limit = TUNING.night.logLimit
    if (log.length > limit) log.splice(0, log.length - limit)
  },

  // ---------- 侍妾月饷（B6，2026-11-14）----------
  /**
   * 结算到 `gameTime` 所在游戏月为止的**侍妾月饷**。
   *
   * 规则真源《模块六》§五 / 《模块二》§2.1：
   *   · **按位阶从高到低发，发到没钱为止**；没拿到的记欠俸
   *     （`stipendOwedMonths` 累加 ⇒ 第 1 档红点 + 自动留宿排序分 ×0.5）；
   *   · 2026-11-14 用户拍板「**各层各付**」：P1~P6 只看大子、P7~P9 只看一阶灵石，
   *     一层不够不影响另一层，**不自动兑换**；
   *   · **P10+ 不进家族账**（既不付款也不进欠俸）；已故侍妾跳过。
   *
   * ⚠ 与 `paySalaryUpTo` 同一挂点：在线挂 `clock.register('month')`，
   *   离线在块末补一次（掉帧/长期离线会一次补发多月）。
   * ⚠ **块粒度近似**（预期行为）：离线一块（筑基 7 天 / 金丹 180 天）内可能跨好几个月，
   *   这里用**块末余额**一次性判，等价于「几个月一起发、一起欠」；余额充裕时结果与逐月一致。
   *
   * @returns {{ months:number, paid:number, unpaid:number, secular:number, spiritual:number }}
   */
  payWifeStipendsUpTo(gameTime, { announce = true } = {}) {
    const empty = { months: 0, paid: 0, unpaid: 0, secular: 0, spiritual: 0 }
    const court = this.innerCourt
    if (!court) return empty
    if (!court.stipend || typeof court.stipend !== 'object') {
      court.stipend = { lastMonth: -1, unpaidIds: [], lastResult: null }
    }
    const currentMonth = monthIndexOf(gameTime)
    const last = Number(court.stipend.lastMonth)
    const lastMonth = Number.isFinite(last) ? Math.floor(last) : -1
    // 老档 / 新档 `lastMonth = -1`：只发当月，不补历史（与月俸同口径）
    const months = lastMonth < 0 ? 1 : currentMonth - lastMonth
    if (months <= 0) return empty

    const plan = planWifeStipendsOf({ wives: court.wives, currency: this.currency, months })
    for (const p of plan.payments) {
      // ⚠ 必须走 `spendCurrencyFrom`：`addCurrency` 会把负数金额 clamp 成 0
      //   （`amountOfRaw` 保底 0），扣款会静默失败。
      const paid = spendCurrencyFrom(this.currency, p.unit, p.amount)
      if (paid.ok) this.currency = paid.currency
    }
    const paidIds = new Set(plan.payments.map(p => p.wifeId))
    const unpaidIds = new Set(plan.unpaidIds)
    for (const wife of court.wives || []) {
      if (!wife) continue
      if (paidIds.has(wife.id)) {
        wife.stipendMonthsPaid = (Number(wife.stipendMonthsPaid) || 0) + months
        wife.stipendOwedMonths = 0
      } else if (unpaidIds.has(wife.id)) {
        wife.stipendOwedMonths = (Number(wife.stipendOwedMonths) || 0) + months
      }
    }
    court.stipend.lastMonth = currentMonth
    court.stipend.unpaidIds = plan.unpaidIds
    court.stipend.lastResult = {
      months,
      paid: plan.payments.length,
      unpaid: plan.unpaidIds.length,
      secular: plan.spent.secular,
      spiritual: plan.spent.spiritual
    }

    if (announce) {
      const parts = []
      if (plan.spent.secular > 0) parts.push(`大子 ${plan.spent.secular}`)
      if (plan.spent.spiritual > 0) parts.push(`一阶灵石 ${plan.spent.spiritual}`)
      const paidText = plan.payments.length
        ? `${plan.payments.length} 人已发${parts.length ? `（${parts.join(' · ')}）` : ''}`
        : '无月饷支出'
      const owedText = plan.unpaidIds.length ? ` · 欠俸 ${plan.unpaidIds.length} 人` : ''
      this.pushCourtLog(`月饷${months > 1 ? `（${months} 个月）` : ''}：${paidText}${owedText}`)
    }

    this.saveData()
    return {
      months,
      paid: plan.payments.length,
      unpaid: plan.unpaidIds.length,
      secular: plan.spent.secular,
      spiritual: plan.spent.spiritual
    }
  },

  // ---------- 内宅周报（2026-11-08）----------
  /**
   * 保证 `innerCourt.weekly` 形状正确；**版本不对就整份重置**。
   *
   * 形状：`{ version, buckets: { [week]: stats }, seen: { [week]: [wifeId] } }`。
   * 为什么按周分桶而不是「单一本周累加器」：离线镇守是**先跑整段日循环（互动）、
   * 再补每个 00:00 的内宅日结（诞下/寿终）**，事件不是按时间顺序到达的 ——
   * 单累加器会把整段离线算进最后一周（2026-11-08 用户实测「第 1 周」串到今天）。
   */
  ensureCourtWeekly() {
    const court = this.innerCourt
    if (!court) return null
    const w = court.weekly
    if (
      !w ||
      typeof w !== 'object' ||
      Number(w.version) !== COURT_WEEKLY_VERSION ||
      // 第 1 版的 `seen` 是数组；deepMerge 会把它并进来 → 形状不对就整份重置
      Array.isArray(w.seen) ||
      Array.isArray(w.buckets)
    ) {
      court.weekly = { version: COURT_WEEKLY_VERSION, buckets: {}, seen: {} }
    }
    if (!court.weekly.buckets || typeof court.weekly.buckets !== 'object') {
      court.weekly.buckets = {}
    }
    if (!court.weekly.seen || typeof court.weekly.seen !== 'object') {
      court.weekly.seen = {}
    }
    return court.weekly
  },

  /** 取（或建）某一周的计数桶；字段真源 = `emptyCourtWeekStats()` */
  courtWeekStatsAt(week = courtWeekOf(this.clockGameTime)) {
    const weekly = this.ensureCourtWeekly()
    if (!weekly) return null
    const key = String(Number(week) || 1)
    if (!weekly.buckets[key]) weekly.buckets[key] = emptyCourtWeekStats()
    return weekly.buckets[key]
  },

  /**
   * 累加某周的计数（只认 `emptyCourtWeekStats` 里有的键）。
   * `atSeconds` 必须传**事件发生时刻** —— 离线重放不是按时间顺序回调的。
   */
  recordCourtWeek(patch = {}, atSeconds = null) {
    const week = courtWeekOf(atSeconds == null ? this.clockGameTime : atSeconds)
    const stats = this.courtWeekStatsAt(week)
    if (!stats) return
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in stats)) continue
      stats[key] += Number(value) || 0
    }
    // 练气期月报（2026-11-27 #3）：出生 / 寿终 / 突破这些计数不再另记一套，
    // 周报与月报共用同一个入口。不认的键（留宿 / 有喜）由 `noteMonthly` 忽略。
    this.noteMonthly?.(patch, atSeconds == null ? this.clockGameTime : atSeconds)
    this.pruneCourtWeeks(week)
  },

  /**
   * 记一次留宿：**人次**累加，**人数**按侍妾 id 去重。
   *
   * 用户 2026-11-08 要求周报单列「留宿了多少人」—— 同一名侍妾一周被留宿三晚，
   * 人数只算 1、人次算 3。`seen[week]` 只存 id，最多 = 内宅上限（60）。
   */
  recordCourtWeekInteract(wifeIds = [], pregnancies = 0, atSeconds = null) {
    const week = courtWeekOf(atSeconds == null ? this.clockGameTime : atSeconds)
    const stats = this.courtWeekStatsAt(week)
    if (!stats) return
    stats.interact += (wifeIds || []).length
    stats.pregnancies += Number(pregnancies) || 0
    const weekly = this.ensureCourtWeekly()
    const key = String(Number(week) || 1)
    weekly.seen[key] = unionWifeIdsOf(weekly.seen[key], wifeIds)
    stats.interactPeople = weekly.seen[key].length
    this.pruneCourtWeeks(week)
  },

  /**
   * 周报只保留「当前周 + 最近 20 个非空周」。
   * 离线一次能跨 200+ 周，不裁会把存档撑大、列表也读不过来。
   */
  pruneCourtWeeks(currentWeek = courtWeekOf(this.clockGameTime)) {
    const weekly = this.ensureCourtWeekly()
    if (!weekly) return
    const keys = Object.keys(weekly.buckets)
    if (keys.length <= COURT_WEEKLY_LOG_LIMIT + 10) return
    const current = String(Number(currentWeek) || 1)
    const keep = new Set([current])
    let nonEmpty = 0
    for (const key of keys.map(Number).sort((a, b) => b - a)) {
      const k = String(key)
      if (keep.has(k)) continue
      if (!hasCourtWeekActivityOf(weekly.buckets[k])) continue
      keep.add(k)
      nonEmpty += 1
      if (nonEmpty >= COURT_WEEKLY_LOG_LIMIT) break
    }
    for (const key of keys) {
      if (keep.has(key)) continue
      delete weekly.buckets[key]
      delete weekly.seen[key]
    }
  },

  /**
   * @deprecated 2026-12-02 手动留宿已删除，UI 不再调用；保留只为老存档字段兼容。
   * 晚间是否自动 = 固定 true（`onInnerCourtHour` 不再读 `nightMode`）。
   */
  setNightMode(mode) {
    if (mode !== 'auto' && mode !== 'manual') return
    this.innerCourt.nightMode = mode
    this.saveData()
  },

  /** 切换自动模式的挑人规则 */
  setAutoRule(rule) {
    if (!AUTO_RULES.includes(rule)) return
    this.innerCourt.autoRule = rule
    this.saveData()
  },

  /** 记下「内宅初入」已看过（2026-11-22 S2-3；只影响下一次是否再弹） */
  markInnerCourtIntroShown() {
    if (this.innerCourt.introShown) return
    this.innerCourt.introShown = true
    this.saveData()
  },

  /**
   * 游戏时钟 onHour 钩子的内宅部分 —— 到「晚间」（默认第 20 小时）就把自动模式跑起来。
   *
   * 用 hour 钩子而不是 day 钩子：设计 §5.1 写的是「进入晚间（游戏时间 20:00）」。
   * gameClock 的 checkBoundary 会逐个补触发掉帧跨过的边界，所以哪怕一次 tick
   * 推进了 1.25 个游戏小时（MAX_TICK_REAL_SECONDS × SECONDS_PER_GAME_HOUR 的钳制），
   * 20 点这一次也不会漏。
   */
  onInnerCourtHour(gameTime) {
    // 不在镇守时晚间互动停止（《三大挂机》§1.1）。clock.js 的 hour 钩子也挡了一道，
    // 这里是第二道 —— 将来若有人绕过时钟直接调这个 action，也不能让互动偷偷跑。
    if (this.idleMode !== MODES.GARRISON) return
    // 养伤期间不自动留宿（人还躺着）
    if (this.isInjured) return
    if (hourOfDay(gameTime) !== TUNING.night.eveningHour) return
    // 2026-12-02：手动留宿功能已删除 —— 不再读 `nightMode`，老档的 'manual' 也按自动跑
    // ⚠ 白天循环接管夜晚后，20:00 的自动留宿**不该再插手**：
    //   「桂冈的一天」的互动阶段由 dayLoop 驱动，两边都调 interactEvening 会变成一晚两次。
    //   dayLoop 还没上线时这个守卫是空操作，不影响旧行为。
    if (this.dayLoop && this.dayLoop.phase !== 'idle') return
    this.runAutoNight()
  },

  /**
   * 自动留宿一晚：按规则挑人，挑到「预算用完但还留得住 30 点体力」为止。
   * 返回与 interactEvening 相同的结果；没得可挑时返回 success:false 且**不占用当天**。
   */
  runAutoNight() {
    if (!this.canInteractToday) return { success: false, message: '今日已过晚间', results: [] }
    const ids = pickAutoWives({
      wives: this.livingWives,
      rule: this.innerCourt.autoRule,
      energy: this.energy,
      now: this.clockGameTime
    })
    if (!ids.length) return { success: false, message: '体力不足以留宿', results: [] }
    return this.interactEvening(ids, { auto: true })
  },

  /**
   * 晚间互动 —— 每晚（每游戏天）一次，当场判孕（设计 §5.1 的核心爽点）。
   *
   * ⚠ 本 action **自己 saveData()**：互动可能发生在没有 tick 的时刻
   *   （内宅页不暂停时间，但 dayLoop 的 evening / 暂停中的手动互动都可能没有后续 tick），
   *   不能依赖每秒落盘（core.gainSpirit 是唯一的每秒落盘点）。
   *   漏掉这一句，玩家的互动结果会在刷新后消失。
   *
   * @param wifeIds 选中的侍妾 id 数组
   * @param opts.auto 自动模式（-5% 怀孕率，设计 §5.2）
   * @param opts.ignoreStamina 跳过体力闸门、不扣体力（仅金丹周引擎用：周引擎不跑体力，
   *   《日常循环》§十六 —— 不扣也不补，存档里的 `energy.spentToday` 一个数都不改）
   * @returns {{success, message, results}} results 逐人给出「是否当场有喜」
   */
  interactEvening(wifeIds = [], { auto = false, silent = false, ignoreStamina = false } = {}) {
    if (!this.canInteractToday) {
      return { success: false, message: '今日已过晚间，明日请早', results: [] }
    }

    const now = this.clockGameTime
    // ⚠ 2026-10-29 P55-a：**经期已取消**，不再按 `isWifeInPeriod` 挡人。
    //   别再把这行加回去 —— 判定只看受孕率曲线（育龄窗口）。
    // 2026-11-10 B17-a：**6 胎上限删除**，只剩「已过育龄」这一条闸门。
    const picked = this.wives.filter(
      w => wifeIds.includes(w.id) && w.status === 'idle' && wifeHasRoomOf(w, now)
    )
    if (!picked.length) {
      return {
        success: false,
        message: '没有可选侍妾（已孕、休养、已过育龄的不可互动）',
        results: []
      }
    }

    const cost = picked.length * TUNING.energy.perInteraction
    if (!ignoreStamina) {
      if (this.energy < cost) {
        return { success: false, message: `体力不足（需 ${cost}，余 ${this.energy}）`, results: [] }
      }
      this.spendStamina(cost)
    }
    // ⚠ 2026-11-12：受孕率只看位阶 + 育龄系数（凡人 30%/次）——
    //   好感、手动/自动、奖励期都不再参与。奖励期只剩「孕期 90/10」这一个效果。
    // ⚠ 2026-11-08：**全族人口上限不再挡这里** —— 上限只限制子嗣的婚配/受孕。
    // ⚠ 2026-11-10 B17-a：桂冈这条线的闸门 = **育龄窗口**（`wifeHasRoomOf`），6 胎上限已删除。
    const reward = this.offspringRewardActive

    const results = []
    for (const wife of picked) {
      const chance = pregnancyChanceOf({
        rank: wife.rank,
        ageYears: wifeAgeYearsOf(wife, now),
        // 词条新制 M4 第 10 批 C：与 `wifePregnancyChance` 预览同口径
        fertilityBonus: this.gangTraitBonusOf?.('u_fertility')
      })
      // 保底已废除（2026-10-17 决议 / 2026-10-18 落地）
      const hit = rollPregnancy({ chance })

      wife.interactionCount += 1
      wife.lastInteractionTime = now
      if (TUNING.affinityPerInteraction) {
        wife.affinity = Math.min(100, wife.affinity + TUNING.affinityPerInteraction)
      }

      if (hit) {
        wife.status = 'pregnant'
        // 孕期在受孕时锁定：自然期 250–310 天随机，奖励期固定 90 天。
        // 休养期同理（奖励期 10 天 / 自然期按「终身胎数 B」反推，见 `recoveryDaysOf`），
        // 存进 `pregnancyRecoveryDays` 供诞生时读 —— 奖励期生的胎不能按自然期恢复。
        wife.pregnancyDays = reward
          ? TUNING.pregnancy.rewardDays
          : rollPregnancyDays()
        wife.pregnancyRecoveryDays = reward
          ? TUNING.pregnancy.rewardRecoveryDays
          : recoveryDaysOf(fertilityTierOfRank(wife.rank))
        wife.statusEndTime = now + wife.pregnancyDays * GAME_SECONDS_PER_DAY
        wife.pregnancyStartTime = now
        // ⚠ 这里数的是「有喜」（设计 §2.1 的 P3→P4 晋升条件），不是「诞下」
        wife.pregnancyCount += 1
      }

      results.push({
        id: wife.id,
        name: wife.name,
        rank: wife.rank,
        rankName: rankName(wife.rank),
        pregnant: hit,
        chance
      })
    }

    this.innerCourt.lastInteractionDay = this.gameDay
    const hitCount = results.filter(r => r.pregnant).length
    // 周报计数（2026-11-08）：人次 + **去重人数** + 有喜人数（按事件时刻分周）
    this.recordCourtWeekInteract(picked.map(w => w.id), hitCount, now)
    const who = auto ? '自动留宿' : '留宿'
    // 流水左侧已有一列显示「第 N 天」，正文里不再重复
    this.pushCourtLog(
      hitCount
        ? `夜间${who} ${picked.length} 人 —— ${results.filter(r => r.pregnant).map(r => r.name).join('、')}有喜`
        : `夜间${who} ${picked.length} 人 —— 皆无所出`
    )

    // 「叮」发生在**有喜的当晚**，不是诞生时。
    // 此时 status 已经写成 pregnant，所以 pregnantWives 里包含刚有喜的侍妾。
    // 离线重放（silent）不补「叮」：75 天能弹几百次，统一进离线报告。
    // ⚠ 2026-11-08 用户拍板：**各阶段都弹**，高倍率下的刷屏由 `notice.emitDing`
    //   的 8 现实秒合并窗口处理（窗口内第一条立刻弹，其余合并成「子嗣加 N」）。
    if (hitCount && !silent) {
      emitDing({
        at: now,
        count: hitCount,
        names: this.pregnantWives.map(w => w.name)
      })
    }

    this.saveData() // ⚠ 不可省，见上方注释

    return {
      success: true,
      message: hitCount ? `喜讯：${hitCount} 人有喜` : '今夜无讯',
      results
    }
  },

  /**
   * 迎入凡女（郑家宝阁的侍妾池调用）。
   *
   * ⚠ **不扣钱** —— 扣费统一留在 `views/Shop.vue` 一个点，
   *   本 action 再扣一次就是双扣。调用方要按**钳制后的实际人数**计费。
   * 这里再钳一次人数是为了防 UI 漏改。
   */
  recruitMaidens(count = 1) {
    const room = this.maidenDrawCapacity
    const n = Math.max(Math.min(Math.floor(Number(count) || 0), room), 0)
    if (n <= 0) return { success: false, maidens: [], message: '内宅已满' }

    // P55-b：筑基后池子换成练气女修（P9）。判据与时钟同一个 —— `realm.isAscendedLevelOf`
    const ascended = this.isAscendedRealm
    const maidens = []
    for (let i = 0; i < n; i++) {
      const maiden = generateMaiden({
        seq: this.innerCourt.nextWifeSeq++,
        now: this.clockGameTime,
        ascended,
        existingNames: this.innerCourt.wives.map(w => w.name)
      })
      this.innerCourt.wives.push(maiden)
      maidens.push(maiden)
    }
    this.pushCourtLog(`迎入 ${n} 位${ascended ? '女修' : '姑娘'}`)
    this.saveData()
    return { success: true, maidens, message: `迎入 ${n} 位${ascended ? '女修' : '姑娘'}` }
  },

  /**
   * 花体力 —— **全仓库唯一的一处体力扣减规则**（clamp 到上限即止）。
   *
   * 「花不出去就花不出去」：`spentToday` 钳在 `energyMax` 就等价于「体力归零」，
   * 设计 §五 场景 D（全天炼体 170 > 上限 145 → 白天结束 0）自然成立，
   * 而且睡觉只需要补回**真正用掉的**，不会被那 170 多收账。
   *
   * ⚠ 不在这里 saveData()：调用方（dayLoop 的每 tick 结算 / interactEvening）
   *   自己负责落盘 —— 见 CLAUDE.md「坑 §11」。
   */
  spendStamina(amount) {
    const court = this.innerCourt
    if (!court) return
    const a = Math.max(Number(amount) || 0, 0)
    const before = court.energy.spentToday
    court.energy.spentToday = Math.min(before + a, this.energyMax)
    // 记**实际生效量**（夹过上限之后），否则「需求 170、上限 145」会报成 170
    this.debugNoteStamina(-(court.energy.spentToday - before))
  },

  /** 回体力（睡觉）。钳在 0 即止 —— 睡满就停在「已耗 0」。同 spendStamina，不落盘。 */
  recoverStamina(amount) {
    const court = this.innerCourt
    if (!court) return
    const a = Math.max(Number(amount) || 0, 0)
    const before = court.energy.spentToday
    court.energy.spentToday = Math.max(before - a, 0)
    // 同上：睡满后多出来的恢复量不该记进账
    this.debugNoteStamina(before - court.energy.spentToday)
  },

  /**
   * **开启离线活跃索引**（P62 阶段 C，2026-11-13 · 《模块九》§3.7）。
   *
   * `runOfflineSimulation` 在重放开始前调一次，结束后 `endOfflineCourtIndex()` 释放。
   * 索引只在**同步**的重放期间有效 —— 不进 state，也不跨帧。
   *
   * @param nowSeconds 重放起点（游戏秒），桶的年龄 / 岗位资格按它判定
   */
  beginOfflineCourtIndex(nowSeconds = this.clockGameTime) {
    // 换了一次重放 = 换了一份档，(条数, 存活数) 可能一模一样而子嗣完全不同
    offspringRawBonusMemo = { key: '', value: 0 }
    // 批次 21 第 5 节：人口层启用后，孙辈凡人（generation >= 2 且无灵根）归人口层引擎接管，
    // 离线索引不再收它们（折叠后本来就不在 `offspring.list`；这里兜底异常残留）。
    const layerOn = populationLayerActiveOf(this)
    offlineCourtIndex = buildOffspringIndexOf(this.offspring?.list || [], nowSeconds, {
      blockDays: OFFLINE_COURT_BREEDER_HORIZON_DAYS,
      skipChild: layerOn ? child => isPopulationCandidateOf(child) : null
    })
    return offlineCourtIndex
  },

  /** 释放离线活跃索引（重放结束 / 异常退出都要调） */
  endOfflineCourtIndex() {
    offlineCourtIndex = null
    offspringRawBonusMemo = { key: '', value: 0 }
  },

  /**
   * 活跃索引维护的**存活子嗣数**；没有索引时返回 `null`（封地会退回全族 filter）。
   *
   * ⚠ 必须是 **action 不是 getter**：Pinia 的 getter 是 computed，而索引是模块级
   *   **非响应式**变量 —— computed 没有依赖不会失效，会把第一次的 `null` 缓存一辈子。
   */
  offlineCourtAliveCountOf() {
    if (!offlineCourtIndex) return null
    // 批次 21：人口层启用后，封地税收 / 徭役的人口分母还要加上层内凡人。
    // ⚠ 第 5 节起这是**块末**的单一值（兜底用）；块化路径的逐日人口序列由
    //   `advanceInnerCourtDay` 返回的 `dailyPopulation` 提供（个体层死亡线 + 人口层引擎逐日）。
    return offlineCourtIndex.aliveCount + populationLayerAliveOf(this)
  },

  /**
   * 气运轮盘的出生成就计数器 —— **本次出生之前**的口径。
   * 离线重放读索引（块首建一次、块内 O(1) 递增）；在线走按 list 增量缓存。
   * ⚠ 必须早于 `noteOffspringBornInIndex` 调用（出生挂点已保证）。
   */
  birthAchievementCountersOf() {
    return mergedBirthCountersOf(this)
  },

  /**
   * 游戏时钟的 onDay 钩子 —— 内宅每天唯一入口。
   *
   * ⚠ **必须自己 saveData()**：诞生结算完成后时钟会立刻切到 paused_event，
   *   此后不再有 tick，也就没有 core.gainSpirit 的每秒落盘。漏掉它，
   *   这一天的诞生结果**永远不会进存档**，刷新即丢 —— 本模块最隐蔽的数据丢失路径。
   */
  advanceInnerCourtDay(
    gameTime,
    { silent = false, days = 1, deferFamilyIncome = false, fromSeconds = null } = {}
  ) {
    const court = this.innerCourt
    // 离线粗颗粒度（2026-11-11）：一次结算 `days` 个游戏天。在线永远传 1。
    // 口径：修炼 / 家族工作 / 历练按天线性折算；繁育按块末判定；寿终按块末判定。
    // P62 阶段 B（2026-11-13）`deferFamilyIncome`：把**凡人岗位灵石**扣下不落钱袋，
    //   由调用方（`settleOfflineBlock`）在封地块结算**之后**入账 —— 见 `advanceFamilyJobs`。
    // P62 阶段 C：有活跃索引时，6 遍全扫改扫各桶；凡人寿终 / 家族工作按存活天数收尾结清。
    const span = Math.max(Math.floor(Number(days)) || 1, 1)
    const index = offlineCourtIndex
    // 批次 21 第 5 节：块首个体层存活数（重建块内每日人口序列用）
    const aliveAtStart = index ? index.aliveCount : 0
    const nowSeconds = Number(gameTime) || 0
    // 块的起点只给「死亡在块内 ⇒ 只算存活天数」用；调用方不传就按块长反推
    const blockFrom =
      fromSeconds == null ? nowSeconds - span * GAME_SECONDS_PER_DAY : Number(fromSeconds) || 0
    const fatherTier = getRealmName(this.level).tier
    /**
     * 诞生是否静默（自动取名、不进诞生窗）。
     *
     * 2026-11-08：**筑基后一律静默**。24×/168× 下桂冈一天能生好几位，
     * 每个都弹窗会冻结时钟 —— 和离线重放同理，走自动取名。
     * 代价：这批孩子不能改名；**洗命改为自动**（2026-11-21 待办 #4）。
     */
    const birthSilent = silent || fatherTier !== 'qi'
    /**
     * 自动洗命（2026-11-21 待办 #4）：只给「时钟真的在跑、玩家看着它出生」的静默诞生。
     *   · `silent`（离线重放）不洗 —— 《模块九》「离线不用洗命符」；
     *   · 练气在线仍弹诞生窗、玩家手动洗；
     *   · 读档补生走 `settleOverdueBirthsOnLoad` 的独立路径，不传这个开关。
     */
    const autoWash = !silent && fatherTier !== 'qi'
    /** 今天的讣告（妻妾 / 子嗣各一组名字），结算末尾合并成一条横幅 */
    const obituary = { wives: [], offspring: [] }

    // ⚠ 早退条件**不能**写成 `if (!court?.wives?.length) return`：
    //   P14 之后子嗣繁育也挂在这个日钩子上，没侍妾（理论上不会）不代表没有孙辈要生。
    if (court?.wives?.length) {
      for (const wife of court.wives) {
        if (wife.status === 'passed_away') continue
        const now = Number(gameTime) || 0
        const end = wife.statusEndTime || 0
        const age = wifeAgeYearsOf(wife, now)
        // 女修妻妾（P9+）寿元按境界另算；位阶运行时晋升也能立刻生效
        const lifespan = wifeLifespanOf(wife)

        // B1 寿元预告（第 1 档红点）：第一次跨过 90% 记一条流水，名单行同时亮红点
        if (!wife.lifespanWarned && age != null && age >= lifespan * TUNING.lifecycle.lifespanWarnRatio) {
          wife.lifespanWarned = true
          this.pushCourtLog(`${wife.name}（${rankName(wife.rank)} · ${Math.floor(age)} 岁）寿元将尽。`)
        }

        // 老死：怀孕/产后中顺延，避免诞生队列出现半死状态
        if (
          age != null &&
          age >= lifespan &&
          wife.status !== 'pregnant' &&
          wife.status !== 'recovering'
        ) {
          wife.status = 'passed_away'
          wife.statusEndTime = null
          wife.passedAwayAt = now
          obituary.wives.push(wife.name)
          this.pushCourtLog(`${wife.name} 寿终，享年 ${Math.floor(age)} 岁`)
          this.recordCourtWeek({ wifeDeaths: 1 }, now)
          continue
        }

        if (wife.status === 'pregnant' && now >= end) {
          this.deliverOffspring(wife, now, fatherTier, { silent: birthSilent, autoWash })
          continue
        }
        if (wife.status === 'recovering' && now >= end) {
          wife.status = 'idle'
          wife.statusEndTime = null
          wife.recoveryStartTime = null
        }
        // ⚠ 2026-10-29 P55-a：**经期取消**，这里只剩「清理老档残留」，不再起算新经期。
        //   已经带着 `status: 'period'` 的老档，读到当天就恢复成 idle，不卡住互动。
        if (wife.status === 'period') {
          wife.status = 'idle'
          wife.statusEndTime = null
          wife.periodStartTime = null
        }
        if (wife.status === 'idle') {
          // 位阶晋升：严格逐级，且**每游戏天最多升一级**（见 innerCourt.promotedRankOf 的注释）
          const next = promotedRankOf(wife)
          if (next) {
            wife.rank = next
            this.pushCourtLog(`${wife.name} 晋为${rankName(next)}`)
          }
        }
      }
    }

    // B14-c #7 传功阁：先在结算前记下「还没到筑基」的有灵根子嗣，
    // 结算完若有跨线的人再统一抽一次（打坐 / 历练两条写路径都覆盖，§13.6）。
    const libraryMinLevel = TUNING.offspringCultivation.library.minLevel
    const preFoundationIds = new Set(
      (index ? index.cultivators : this.offspring?.list || [])
        .filter(c => c.hasRoot && (Number(c.realmLevel) || 0) < libraryMinLevel)
        .map(c => c.id)
    )

    // 2026-10-20：子嗣历练（设计 §七）—— 先结算出去的人，再让剩下的人纯打坐。
    // 出去的人（含养伤中）由历练统一处理修为，不能再按 100% 打坐领一次。
    const expedition = this.advanceOffspringExpedition(gameTime, span)
    this.advanceOffspringCultivation(gameTime, expedition.skipIds, span)
    this.grantLibraryArtsOnFoundation(preFoundationIds)

    // P62 阶段 C：块化路径把家族工作提到寿终之前 —— 块内刚死的凡人按「存活天数」结算
    //   最后一块工钱（C4 收尾结清）。在线的逐日路径顺序不变：先判死，再繁育 / 上工。
    const family = index
      ? this.advanceFamilyJobs(nowSeconds, span, {
          deferSpiritual: deferFamilyIncome,
          fromSeconds: blockFrom,
          // 第 5 节：块化路径的人口层岗位精算挪到层引擎推进里（逐日 workableByDay）
          skipPopulation: true
        })
      : null

    // B1：**先修炼突破、再判寿终**（《模块二》§15.5）——
    //   寿元按当前境界实时同步，顺序反了会把「今年升级延寿」的人提前判死。
    //   判死要在繁育之前，否则死人还会娶亲。
    const passedAway = this.settleOffspringLifespan(gameTime)
    obituary.offspring.push(...passedAway)

    // P14：子嗣成长 → 婚配 → 受孕 → 添孙（设计 §7.4）
    this.advanceOffspringBreeding(gameTime, span, { fromSeconds: blockFrom })

    // 批次 21 第 3 节：人口层期望引擎接入在线日结（孙辈凡人聚合繁育 / 寿终 / 上限 / 灵根物化）
    // 层未启用（version 0）时零行为变化；个体层与人口层共用 gacha 与人口上限。
    // 第 5 节：块化路径传 deferSpiritual，人口层岗位的灵石同样在封地块之后入账；
    //   引擎返回的 aliveByDay / workableByDay 供封地人口分母与岗位精算使用。
    let populationResult = null
    if (populationLayerActiveOf(this)) {
      populationResult = this.advanceOffspringPopulationLayer(gameTime, span, {
        fromSeconds: blockFrom,
        deferSpiritual: deferFamilyIncome
      })
    }

    // 2026-10-20：无灵根子嗣的家族工作（设计 §8，MVP 6 岗）
    // P62 阶段 B：灵石通道可延后（离线块末入账），其余三通道照旧在块末落
    const familyIncomeOfDay =
      family ||
      this.advanceFamilyJobs(nowSeconds, span, {
        deferSpiritual: deferFamilyIncome
      })

    // 2026-12-22 #34：乡侯府 Lv.3 起每日自动补岗（先撤后补，避免给块内寿终者排岗）；
    // 离线块化同样在块末补岗，下一块起计产出，不碰离线索引的 workers 桶。
    this.autoAssignFamilyJobsOnDay(nowSeconds)

    // ⚠ 这里**过去**有一行「体力每游戏天回满」（`court.energy.spentToday = 0`），
    //   自「桂冈的一天」起已删除：体力改由**睡觉**回补（上限/4 每小时），
    //   由 dayLoop 的切片结算驱动。留着它会在每天 00:00 白送一次满体力，
    //   把「白天多干活 → 晚上互动少」这条核心取舍直接抹平。

    // 诞生队列非空 → 冻结时间弹窗。**一轮结算只调一次**，不要每生一个调一次。
    // ⚠ 先落盘、再冻结（P12.3）：弹窗一出现，时钟就停了，之后没有 tick 兜底；
    //   顺序反了会出现「弹窗已经能点，但诞生结果还没写进 IndexedDB」的窗口。
    const needsBirthModal = this.offspring.pendingBirthIds.length > 0

    // B1：聚合讣告走**第 2 档横幅**（不弹窗、不暂停时钟）。
    //   ⚠ 离线重放（silent）**不弹**，由《离线报告》的 obituary 汇总（模块九）。
    if (!silent && (obituary.wives.length || obituary.offspring.length)) {
      // 2026-12-24：带上本次结算覆盖的游戏天数（日结 1 / 金丹周引擎 7），标题才写得对
      emitNotice({ kind: 'obituary', ...obituary, spanDays: span })
    }

    this.saveData() // ⚠ 不可省，见上方注释
    // 离线重放 / 筑基后：诞生已经自动定名、不进诞生窗，也不冻结时钟 ——
    // 24× 下一天能生好几位，排队弹窗等于把玩家钉死在按钮上。
    if (needsBirthModal && !birthSilent) this.pauseClockForEvent('birth')
    // 返回值只给离线块化用（在线调用方忽略）：
    //   · `familyIncome.spiritual` = 个体层 + 人口层（块内精算）被扣下的凡人岗位灵石
    //   · `dailyPopulation`（第 5 节）= 块内每个 00:00 日结后的存活总人口（个体层 + 人口层），
    //     给封地税收 / 徭役人口分母逐日精算用；没有活跃索引（在线）时为 null
    const deferredSpiritual =
      (Number(familyIncomeOfDay?.deferredSpiritual) || 0) +
      (Number(populationResult?.deferredSpiritual) || 0)
    return {
      familyIncome: { spiritual: deferredSpiritual },
      dailyPopulation: buildDailyPopulationOf({
        index,
        aliveAtStart,
        span,
        blockFrom,
        endAlive: index ? index.aliveCount : 0,
        deathAts: index?.mortalDeathAtsInBlock || [],
        rootedAts: populationResult?.rootedBirthAts || [],
        layerAliveByDay: populationResult?.aliveByDay || []
      })
    }
  },

  /**
   * **灵根出生物化**（批次 21 第 3 节，《模块二》§7.4.1）：人口层引擎只产出
   * 统计与抽卡结果，灵根出生由这里变成个体层条目。
   *
   * 口径：
   *   · 合成一个临时凡人父亲（`a_<seq>`，不落表）→ `generateSpouse` 生成凡人配偶 →
   *     组装孩子（`roll` 由引擎给，不重掷）；
   *   · 只把**灵根子嗣**入列，临时父母丢弃；孩子留 `fatherId/fatherName/motherName/
   *     motherRankAtBirth/branchNo/generation`，家族树按 `fatherId` 不在表时合成虚拟节点；
   *   · 不写 `pendingBirthIds`（孙辈不弹诞生窗），不 push `father.childrenIds`（无实体父亲）。
   *
   * @returns {object|null} 新子嗣对象；无灵根/入参为空返回 null
   */
  materializePopulationRootBirth(birth, rng = Math.random) {
    if (!birth?.hasRoot) return null
    const off = this.offspring
    if (!off) return null
    const now = Number(birth.at) || Number(this.clockGameTime) || 0
    const generation = Math.max(Math.floor(Number(birth.generation) || 1), 1)
    const branchNo = Number(birth.branchNo) || 0
    const gender = birth.gender === 'female' ? 'female' : 'male'
    const seq = Number(off.nextChildSeq) || 1
    const familyChar = String(this.name || '桂').trim().charAt(0) || '桂'
    const fatherId = `a_${String(seq).padStart(4, '0')}`
    const fatherName = `${familyChar}氏凡人`
    const father = {
      id: fatherId,
      name: fatherName,
      gender: 'male',
      hasRoot: false,
      rootCount: 0,
      generation: Math.max(generation - 1, 0),
      branchNo
    }
    const spouse = generateSpouse({ child: father, now, rng })
    const birthRank = this.offspringBirthRankOf({ branchNo, generation })
    const roll = birth.roll || {}
    const child = newOffspring({
      id: `c_${String(seq).padStart(4, '0')}`,
      name: randomOffspringName(fatherName, {
        existing: offlineCourtIndex ? offlineCourtIndex.names : (off.list || []).map(c => c.name),
        existingCount: offlineCourtIndex ? offlineCourtIndex.nameCount : null,
        rng,
        gender,
        generation,
        hasRoot: true,
        motherId: '',
        motherName: spouse.name,
        birthRank,
        branchNo
      }),
      gender,
      generation,
      branchNo,
      lineage: 'y',
      fatherId,
      fatherName,
      motherId: '',
      motherName: spouse.name,
      motherRankAtBirth: Number(birth.rank) || spouse.rank,
      birthTime: now,
      ...withoutLegacyFateOf(roll)
    })
    // 出生成就计数器必须在 push 之前判（口径 = 本次出生之前）
    this.noteOffspringBirthAchievements?.(child, now)
    off.list.push(child)
    off.nextChildSeq = seq + 1
    noteOffspringBornInIndex(child)
    return child
  },

  /**
   * **人口层在线日结推进**（批次 21 第 3 节，《模块二》§7.4.1）—— 由 `advanceInnerCourtDay` 调用。
   *
   * 一层一天：寿终 → 在孕/休养到期 → 年龄推进 → 婚配 → 受孕 → 出生。
   * · 无灵根出生：引擎直接计入人口层 cohort（不建个体条目）；第 4 节起同时判成就、
   *   计入人口层计数快照，抽数按出生顺序累计（每胎 1 抽 + 成就加抽）进轮盘 `pendingByTier`；
   * · 灵根出生：引擎返回 `births`，这里按出生顺序调 `materializePopulationRootBirth` 物化进个体层；
   * · gacha 与个体层共用（`offspring.gacha`，按**全部出生**累计，含无灵根）；
   * · 人口上限 = 全族上限 − 个体层存活数（上限只拦新受孕 / 新婚配，在途照常出生）；
   * · 不自己 saveData()：上层 `advanceInnerCourtDay` 统一落盘。
   * · 第 5 节：离线块化路径（有活跃索引）额外按引擎逐日 `workableByDay` 精算人口层岗位产出
   *   并落账（`deferredSpiritual` 交回上层，与个体层岗位同一延迟账户口径）。
   *
   * @returns {{births:number, rooted:number, deaths:number, married:number,
   *            deferredSpiritual:number, aliveByDay:number[], rootedBirthAts:number[]}}
   */
  advanceOffspringPopulationLayer(
    gameTime,
    days = 1,
    { fromSeconds = null, rng = Math.random, deferSpiritual = false } = {}
  ) {
    if (!populationLayerActiveOf(this)) {
      return {
        births: 0,
        rooted: 0,
        deaths: 0,
        married: 0,
        deferredSpiritual: 0,
        aliveByDay: [],
        rootedBirthAts: []
      }
    }
    const off = this.offspring
    const span = Math.max(Math.floor(Number(days)) || 1, 1)
    const now = Number(gameTime) || 0
    const blockFrom =
      fromSeconds == null ? now - span * GAME_SECONDS_PER_DAY : Number(fromSeconds) || 0
    const capRaw = Number(this.offspringPopulationCap)
    const cap =
      Number.isFinite(capRaw) && capRaw > 0 ? capRaw : populationCapOf(this.realmTier || 'qi')
    const individualAlive = (off.list || []).filter(c => isAliveOffspringOf(c)).length
    const layerCap = Math.max(cap - individualAlive, 0)
    const gachaIn = off.gacha || { totalDraws: 0, pityNoRoot: 0 }
    const res = advancePopulationLayer(off.population, {
      fromSeconds: blockFrom,
      toSeconds: now,
      populationCap: layerCap,
      gacha: gachaIn,
      rootBonus: Number(this.shrineRootChanceBonus) || 0,
      rng
    })
    off.population = res.layer
    off.gacha = { ...gachaIn, totalDraws: res.gacha.totalDraws, pityNoRoot: res.gacha.pityNoRoot }

    // 第 5 节：离线块化路径 —— 人口层岗位按引擎逐日 `workableByDay` 精算并落账
    // （块内出生 / 寿终 / 满 10 岁逐日反映；在线逐日走 `advanceFamilyJobs`，行为不变）
    let deferred = 0
    if (offlineCourtIndex && Array.isArray(res.workableByDay) && res.workableByDay.length) {
      const settled = settlePopulationJobsOf(off.population, {
        workableByDay: res.workableByDay,
        rotation: Math.floor(blockFrom / GAME_SECONDS_PER_DAY) + 1
      })
      off.population = settled.layer
      deferred = creditFamilyJobOutput(this, settled.output, {
        deferSpiritual,
        workers: settled.workers
      })
    }

    let rooted = 0
    const rootedBirthAts = []
    // 第 4 节：按出生时间顺序逐笔处理——无灵根折叠出生判成就并计入人口层计数快照，
    // 灵根出生物化（其成就判定要看到同一段里排在它前面的折叠出生计数）。
    // 折叠出生的抽数合并成一条「最近诞生」汇总行，由轮盘模块累计到 pendingByTier。
    let foldedCount = 0
    let foldedDraws = 0
    const foldedIds = new Set()
    // ⚠ 每胎分别折算档位再相加（不能把总抽数当成一胎的抽数）：
    //   2 胎各 2 抽 = 灰 2 白 2，若按 4 抽一胎折会多送绿/蓝
    const foldedTiers = emptyPendingByTierOf()
    for (const birth of res.births) {
      if (birth.hasRoot) {
        if (this.materializePopulationRootBirth(birth, rng)) {
          rooted += 1
          rootedBirthAts.push(Number(birth.at) || 0)
        }
        continue
      }
      const folded = recordFoldedBirthOfStore(this, birth.roll)
      foldedCount += 1
      foldedDraws += folded.draws
      const inc = lotteryTierCountsOfDrawsOf(folded.draws)
      for (const tier of Object.keys(foldedTiers)) foldedTiers[tier] += inc[tier]
      for (const id of folded.ids) foldedIds.add(id)
    }
    if (foldedCount) {
      this.recordFoldedBirthsLotteryOf?.({
        count: foldedCount,
        draws: foldedDraws,
        tiers: foldedTiers,
        ids: [...foldedIds],
        at: now
      })
    }
    const totalBorn = res.births.length
    if (totalBorn) {
      this.pushCourtLog(`家族添丁 ${totalBorn} 人${rooted ? `（灵根 ${rooted} 人）` : ''}`)
      this.recordCourtWeek({ grandchildren: totalBorn }, now)
    }
    if (res.married) this.recordCourtWeek({ marriages: res.married }, now)
    if (res.deaths) {
      this.pushCourtLog(`孙辈凡人寿终 ${res.deaths} 人`)
      this.recordCourtWeek({ offspringDeaths: res.deaths }, now)
    }
    return {
      births: totalBorn,
      rooted,
      deaths: res.deaths,
      married: res.married,
      deferredSpiritual: deferred,
      aliveByDay: Array.isArray(res.aliveByDay) ? res.aliveByDay : [],
      rootedBirthAts
    }
  },

  /**
   * **子嗣繁育的每日推进**（P14，设计 §7.4）—— 由 advanceInnerCourtDay 调用。
   *
   * 每个游戏天对**每名活着的儿子**走一遍状态机：
   *   未婚 + 到青年 → 自动婚配（人口满则停）
   *   已婚 + 空闲   → 掷一次受孕（按男方境界段的自然 p，2026-11-12 起凡人 30%）
   *   已孕 + 到期   → 生一名孙辈，转入**休养**（按男方境界段的「终身胎数 B」反推）
   *   休养 + 到期   → 回到空闲
   *
   * ⚠ **第一版只做儿子线**：女儿到青年外嫁，她的子女不计入子孙（Y 染，§6.0），
   *   所以这里直接跳过女性子嗣、不给她们建配偶。
   * ⚠ **孙辈不进诞生弹窗**（用户 2026-10-18 拍板）：弹窗会冻结时钟，
   *   626 人规模下一天可能生好几个，挂机会被反复打断。孙辈只写内宅流水。
   * ⚠ 人口上限用**本地计数**而不是 getter：同一轮里刚生下来的孙辈
   *   必须立刻占掉名额，不能让后面几位还按旧人数去娶亲/受孕。
   */
  advanceOffspringBreeding(gameTime, days = 1, { fromSeconds = null } = {}) {
    const index = offlineCourtIndex
    const span = Math.max(Math.floor(Number(days)) || 1, 1)
    const now = Number(gameTime) || 0
    // P62 阶段 C：块内到婚配年龄的男性先挪进繁育桶（离线可能一跑几十年，
    //   桶成员不能只看「离线起点时已成年」）
    if (index?.youngMales?.length) {
      while (index.youngMales.length && index.youngMales[0].at <= now) {
        const { child } = index.youngMales.shift()
        if (!isAliveOffspringOf(child)) continue
        index.breeders.push(child)
        // 阶段 G：新进桶的人未婚、没有孕/休养态 ⇒ 本块必处理（闸门 0），与 `breeders` 对齐
        index.breedGate.push(0)
      }
    }
    // ⚠ 有索引：只扫繁育桶（男性 + 已婚或块末到青年）；桶里留着「本块刚死」的人，
    //   他们按存活天数折算受孕概率（C4）。没索引：整份快照，口径与改前逐位一致。
    // ⚠ 先**快照**：deliverGrandchild 会往 this.offspring.list 里 push，
    //   直接 for...of 原数组会把刚出生的婴儿也遍历一遍（虽然后面被 canMarryOf 挡掉）。
    const list = index ? index.breeders : [...(this.offspring?.list || [])]
    if (!list.length) return { born: 0, married: 0 }

    // 离线块结算：块内每一天都掷一次受孕，等价概率 = 1 − (1 − p)^days
    // （块内只允许怀上一胎 —— 孕期 90+10 天，块长 7/30 天，本来就是一次量级）
    const blockFrom =
      fromSeconds == null ? now - span * GAME_SECONDS_PER_DAY : Number(fromSeconds) || 0
    const B = TUNING.breeding
    // 2026-10-31：人口上限按宿主大境界解锁（练气 626 / 筑基 1,500 / 金丹 2,400）。
    // 本函数在日结里只拿得到 gameTime，拿不到 level，所以走 store getter。
    const populationCap = this.offspringPopulationCap
    let population =
      (index ? index.aliveCount : list.filter(c => isAliveOffspringOf(c)).length) +
      populationLayerAliveOf(this)
    let married = 0
    let born = 0
    // 阶段 G：到期闸门。`null` = 没有索引（在线逐日），行为与改前完全一致。
    //   ⚠ 闸门只跳「孕 / 休养还没到点」这一种情形 —— 它们在循环里本来就是 `continue`，
    //     所以跳过**不消耗 rng、不改状态**，逐位不变；已婚空闲必须每块都掷，闸门 = 0。
    const gates = index?.breedGate || null

    for (let i = 0; i < list.length; i += 1) {
      const child = list[i]
      const alive = isAliveOffspringOf(child)
      // 战死（fallen）与老死（passed_away）都不再娶亲 / 受孕。
      // 例外：本块内刚死的凡人，前半块还算活着 —— 受孕天数按存活天数折算（C4）。
      if (!alive && !index?.diedThisBlock?.has(child.id)) continue
      // 未到点的孕 / 休养：连年龄与存活天数都不用算（4,000 人规模下这是繁育耗时的大头）
      if (gates && gates[i] > now) continue
      if (child.gender !== 'male') continue
      if (!canMarryOf(child, now)) continue
      // 本块内算繁育的天数：块内死了的只算死前的午夜
      const breedDays = alive
        ? span
        : blockWorkDaysOf(blockFrom, span, index?.mortalDeathAt?.get(child.id))
      if (breedDays <= 0) continue

      // 1) 孕育中 → 到日产子（产完立刻转产后恢复）
      //    ⚠ **已怀的照常出生**（设计 §7.4）：人口上限只拦新的婚配/受孕，
      //      不拦已经怀上的。所以这里故意不再判 population < cap。
      if (child.spouseStatus === 'pregnant') {
        if (now < (child.spouseStatusEndTime || 0)) continue
        if (this.deliverGrandchild(child, now)) {
          population += 1
          born += 1
        }
        child.spouseStatus = 'recovering'
        child.spouseStatusEndTime =
          now +
          (Number(child.spousePregnancyRecoveryDays) ||
            recoveryDaysOf(child.hasRoot ? getRealmName(child.realmLevel).tier : 'mortal')) *
            GAME_SECONDS_PER_DAY
        child.spousePregnancyStartTime = null
        child.spousePregnancyRecoveryDays = null
        // 阶段 G：下一站 = 休养结束（块内可能连生两胎的长块也不会被闸门漏掉）
        if (gates) gates[i] = Number(child.spouseStatusEndTime) || 0
        continue
      }

      // 2) 产后恢复 → 到期归位
      if (child.spouseStatus === 'recovering') {
        if (now >= (child.spouseStatusEndTime || 0)) {
          child.spouseStatus = null
          child.spouseStatusEndTime = null
          if (gates) gates[i] = 0
        }
        continue
      }

      // 3) 未婚 → 到青年自动婚配。人口已满就不再娶（娶了也生不了）
      //    ⚠ 块内刚死的人不给新婚（块末才补婚配 = 给死人办喜事），但已怀的胎照常出生
      if (!child.spouse) {
        if (!alive) continue
        if (population >= populationCap) continue
        child.spouse = generateSpouse({ child, now })
        married += 1
        continue
      }

      // 4) 已婚空闲 → 每日判孕（B17-a：只剩「育龄窗口 + 全族人口上限」两道闸）
      //    ⚠ p 按**男方（子嗣本人）的境界段**取（§17.5），年龄衰减按**配偶的**育龄窗口。
      //    ⚠ 人口上限先判：两条都是纯判定、互不影响结果，但满了以后就不必再算育龄窗口
      //      （那是本函数最贵的一段：两次年龄换算 + 两个窗口对象）。
      if (population >= populationCap) continue
      if (!coupleHasRoomOf(child, now)) continue
      const fatherTier = child.hasRoot ? getRealmName(child.realmLevel).tier : 'mortal'
      const spouseAge = spouseAgeYearsOf(child, now)
      const ageCoef = fertilityCoefOf(
        spouseAge,
        fertilityWindowOf(
          fertilityTierOfRank(child.spouse.rank),
          rankLifespanOf(child.spouse.rank)
        )
      )
      // 词条新制 M4 第 10 批 C：桂冈 u_fertility 同时抬「侍妾」与「子嗣夫妻」两条受孕线
      const fertilityBonus = this.gangTraitBonusOf?.('u_fertility') || 0
      const dailyChance = Math.min(
        Math.max(spouseChanceOf(child.spouse, { fatherTier, fertilityBonus }) * ageCoef, 0),
        1
      )
      const chance = breedDays > 1 ? 1 - Math.pow(1 - dailyChance, breedDays) : dailyChance
      if (rollSpousePregnancy({ spouse: child.spouse, fatherTier, chance })) {
        // 子嗣夫妻**不走奖励期**（奖励额度是给桂冈的前 5 个灵根子嗣的）
        child.spouseStatus = 'pregnant'
        child.spousePregnancyStartTime = now
        child.spousePregnancyDays = rollPregnancyDays()
        child.spousePregnancyRecoveryDays = recoveryDaysOf(fatherTier)
        child.spouseStatusEndTime = now + child.spousePregnancyDays * GAME_SECONDS_PER_DAY
        // 阶段 G：下一站 = 孕期结束。⚠ 不写这一格，这人会被闸门按「空闲」每块都掷一次
        if (gates) gates[i] = child.spouseStatusEndTime
      }
    }

    // 聚合写法：626 人规模下逐条写流水会把 50 条上限瞬间刷满
    if (married) this.pushCourtLog(`${married} 名子嗣成婚`)
    if (born) this.pushCourtLog(`本日添孙 ${born} 人`)
    // 周报计数：成婚（添孙由 deliverGrandchild 统一记，避免两条路径重复）
    if (married) this.recordCourtWeek({ marriages: married }, now)
    return { born, married }
  },

  /**
   * **子嗣修炼每日推进**（设计 §15.2，2026-10-20）—— 挂在 advanceInnerCourtDay 上。
   *
   * 有灵根子嗣到启蒙后自动打坐，每天结算一次；练气二层起可进秘境出战。
   * 626 人规模下不逐条写流水：只在有人突破时聚合一条。
   *
   * `skipIds` = 今天由「子嗣历练」结算过的人（含养伤中）。他们不能再按 100%
   * 打坐领一次；超出 10 人上限、没能出去的配置者不在其中，照常纯打坐。
   *
   * ⚠ **2026-11-04 B14-c #6 起有修炼位上限**：只有排进名额的子嗣当日涨修为，
   *   超出的**不攒不补**（`pickCultivatorIdsOf`）。名额 = 50 + 木屋等级×25。
   * ⚠ 日增乘区里的传功阁 `b` 按**当前等级实时算**（B14-c #7）。
   */
  advanceOffspringCultivation(gameTime, skipIds = null, days = 1) {
    // P62 阶段 C：有活跃索引时只扫修士桶（有灵根 + 活着）。`pickCultivatorIdsOf` 自带
    //   `canCultivateOf`（在世 / 有灵根 / 到启蒙）与满级过滤，桶里多几个未启灵的也不影响结果。
    const list = offlineCourtIndex ? offlineCourtIndex.cultivators : this.offspring?.list || []
    if (!list.length) return { trained: 0, breakthroughs: 0, fightReady: 0, slots: 0, benched: 0 }

    // 离线块结算：`days` 天一次算完（日增是常数，直接乘进 gainScale；
    // `advanceCultivationOf` 的 while 循环会把跨级补上）
    const span = Math.max(Math.floor(Number(days)) || 1, 1)
    const now = Number(gameTime) || 0
    let trained = 0
    let breakthroughs = 0
    let fightReady = 0
    // 配给同参：全家共用一份「家里有什么」的清单，按子嗣本命查表（B7）
    const supply = this.fateSupplyIds
    // 修炼位：历练出去的人不占名额（他们的修为由历练结算）
    const slots = this.offspringCultivationSlots
    const picked = pickCultivatorIdsOf(list, slots, { excludedIds: skipIds, nowGameSeconds: now })

    for (const child of list) {
      if (skipIds?.has?.(child.id)) continue
      if (!picked.ids.has(child.id)) continue
      const wasFightReady =
        (Number(child.realmLevel) || 0) >= TUNING.offspringCultivation.fightLevel
      const prevLevel = Math.floor(Number(child.realmLevel) || 0)
      const next = advanceCultivationOf(
        child,
        undefined,
        span,
        offspringCompanionFitOf(child, supply),
        this.libraryLevel
      )
      if (next.gained > 0) trained += 1

      // advanceCultivationOf 对 level 0 的老档按「练气一层」起算
      child.realmLevel = next.level
      child.cultivation = next.progress

      if (next.leveled) {
        // §15.5.5：全记录突破时间戳（讣告要写「几岁筑基、几岁结丹」）
        this.noteOffspringBreakthroughs(child, prevLevel, next.level, now)
        breakthroughs += 1
        if (!wasFightReady && next.level >= TUNING.offspringCultivation.fightLevel) {
          fightReady += 1
        }
      }
    }

    if (breakthroughs) {
      this.pushCourtLog(
        `${breakthroughs} 名子嗣修为精进` +
          (fightReady ? `，其中 ${fightReady} 人晋为练气二层，可入秘境出战` : '')
      )
      this.recordCourtWeek({ breakthroughs }, now)
    }
    return { trained, breakthroughs, fightReady, slots, benched: picked.benched }
  },

  /**
   * **给一名子嗣抽一本传功阁功法**（B14-c #7，《模块四》§13.1 / §13.6）。
   *
   * 幂等：已有功法 / 没灵根 / 没匹配 / 传功阁未建 → 都不抽。
   * 「没匹配不兜底」是设计口径（池子只认 `artCoverage > 0` 的功法）。
   *
   * @returns {boolean} 这一次是否真的学到了一门
   */
  grantLibraryArtTo(child, knownArtIds = null) {
    if (!child || !isAliveOffspringOf(child)) return false
    if (child.libraryArtId) return false
    if (this.libraryLevel < 1) return false
    const known = knownArtIds || Object.keys(this.practice?.qiArts?.known || {})
    const art = pickArtForChildOf(child, known)
    if (!art) return false
    child.libraryArtId = art.id
    return true
  },

  /**
   * **传功阁落成 / 老档首次结算**：给全体在世、有灵根、还没学过的子嗣各抽一次
   * （含已筑基 / 金丹，《模块四》§13.6 #1 / #5）。
   *
   * 幂等靠 `innerCourt.libraryArtSettled`：落成一次、老档读档一次。
   */
  grantLibraryArtsOnBuild() {
    const court = this.innerCourt
    if (!court) return { granted: 0 }
    if (this.libraryLevel < 1) return { granted: 0 }
    if (court.libraryArtSettled) return { granted: 0 }
    const known = Object.keys(this.practice?.qiArts?.known || {})
    let granted = 0
    for (const child of this.offspring?.list || []) {
      if (!child.hasRoot) continue
      if (this.grantLibraryArtTo(child, known)) granted += 1
    }
    court.libraryArtSettled = true
    if (granted) this.pushCourtLog(`传功阁开阁授课，${granted} 名子嗣习得功法`)
    return { granted }
  },

  /**
   * **首次到筑基**（本日跨过 `realmLevel >= 11`）：抽一次。
   *
   * `candidateIds` = 结算前还低于筑基门槛的人。放在打坐 + 历练**都结算完**之后判，
   * 两条写路径都覆盖（《模块四》§13.6）。
   */
  grantLibraryArtsOnFoundation(candidateIds) {
    if (!candidateIds?.size) return { granted: 0 }
    if (this.libraryLevel < 1) return { granted: 0 }
    const minLevel = TUNING.offspringCultivation.library.minLevel
    const known = Object.keys(this.practice?.qiArts?.known || {})
    // P62 阶段 C：候选集本来就是修士桶的子集，有索引时别再全族扫一遍
    const pool = offlineCourtIndex ? offlineCourtIndex.cultivators : this.offspring?.list || []
    let granted = 0
    for (const child of pool) {
      if (!candidateIds.has(child.id)) continue
      if ((Number(child.realmLevel) || 0) < minLevel) continue
      if (this.grantLibraryArtTo(child, known)) granted += 1
    }
    if (granted) this.pushCourtLog(`${granted} 名子嗣筑基，在传功阁习得功法`)
    return { granted }
  },

  /**
   * **桂冈学会一本新功法**：只给「有灵根、未学、已到筑基」的子嗣再抽一次
   * （《模块四》§13.6 #4 —— 池子变大才有意义；练气的人等他们自己到筑基）。
   */
  grantLibraryArtsOnNewArt() {
    if (this.libraryLevel < 1) return { granted: 0 }
    const minLevel = TUNING.offspringCultivation.library.minLevel
    const known = Object.keys(this.practice?.qiArts?.known || {})
    let granted = 0
    for (const child of this.offspring?.list || []) {
      if (!child.hasRoot) continue
      if ((Number(child.realmLevel) || 0) < minLevel) continue
      if (this.grantLibraryArtTo(child, known)) granted += 1
    }
    if (granted) this.pushCourtLog(`${granted} 名筑基子嗣在传功阁习得新功法`)
    return { granted }
  },

  /**
   * 记一次（或连跳数级的）突破时间戳（§15.5.5）。
   *
   * `realmBreakthroughs = { [level]: gameSeconds }`，**只写没写过的层**：
   * 老档没有历史，读档回填出来的层数不会伪造时间戳。
   */
  noteOffspringBreakthroughs(child, fromLevel, toLevel, atSeconds) {
    if (!child) return
    const to = Math.floor(Number(toLevel) || 0)
    const from = Math.floor(Number(fromLevel) || 0)
    if (!(to > from)) return
    if (!child.realmBreakthroughs || typeof child.realmBreakthroughs !== 'object') {
      child.realmBreakthroughs = {}
    }
    const at = Number(atSeconds) || 0
    for (let lv = Math.max(from + 1, 1); lv <= to; lv += 1) {
      if (child.realmBreakthroughs[lv] === undefined) child.realmBreakthroughs[lv] = at
    }
  },

  /**
   * **陨落 / 寿终的词条返还（旧制 v1，已停用）**。
   *
   * ⚠ 词条 v2（2026-12-23 拍板）：**已陨落 / 寿终不再返还词条**（只返还修为；
   *   桂冈的词条来源改成「活着时从子嗣身上抢夺」）。函数本体保留供老档查询 / 旧断言，
   *   `_retireOffspringAt` 与 `markOffspringFallen` 已不再调用；`practice.legacyTraits`
   *   里老档已累积的条目照旧生效、不追溯删除。
   *
   * P60 起按通道分流（`type` 字段），每类有自己的消费点：
   *   · `cultivation` → 桂冈修炼速度（与子嗣加成合并套同一条软上限）
   *   · `combat`      → 桂冈 `combatPanel` 乘区（**无上限**）
   *   · `art`         → 桂冈对应功法类别的熟练度获取（`artKind`）
   *   · `specialty`   → 桂冈 5 槽装备（取最高不叠乘）
   *   · `flavor`      → 纯展示，无效果（闲趣词条）
   *
   * **凡人子嗣不返还词条**（§15.5.4，只返还修为）—— 岗位词条对桂冈没有意义。
   *
   * @returns {number} 返还的词条条数
   */
  grantLegacyTraitsOf(child) {
    if (!child?.hasRoot) return 0
    const traits = Array.isArray(child?.traits) ? child.traits : []
    if (!traits.length) return 0
    if (!Array.isArray(this.practice.legacyTraits)) this.practice.legacyTraits = []
    for (const trait of traits) {
      const cultivation = traitEffectOf(trait, 'cultivation')
      const combat = traitEffectOf(trait, 'combat')
      const artKind = Object.keys(ART_KINDS).find(kind => traitArtOf(trait, kind) > 0)
      const specialty = specialtyOf(trait)
      const entry = {
        id: trait?.id || '',
        name: trait?.name || '词条',
        type: 'flavor',
        // A / B / 功法 类记数值；专精记系数；闲趣恒 0
        effect: 0,
        fromChildId: child.id,
        fromChildName: child.name
      }
      if (cultivation > 0) {
        entry.type = 'cultivation'
        entry.effect = cultivation
      } else if (combat > 0) {
        entry.type = 'combat'
        entry.effect = combat
      } else if (artKind) {
        entry.type = 'art'
        entry.artKind = artKind
        entry.effect = traitArtOf(trait, artKind)
      } else if (specialty) {
        entry.type = 'specialty'
        entry.specialty = specialty
        entry.effect = specialty.coef - 1
      }
      this.practice.legacyTraits.push(entry)
    }
    return traits.length
  },

  /**
   * **子嗣寿终判定**（B1，2026-10-30；《模块二》§15.5）。
   *
   * 必须在 `advanceOffspringCultivation` **之后**调用：寿元按当前境界实时同步，
   * 先突破再判，才不会把「今年升级延寿」的人提前判死。
   *
   * 规则：
   * - 岁数 ≥ 寿元 → `status: 'passed_away'`，**数组条目不删**（家族树要读）；
   * - 判定前先摘出家族岗位与秘境编成，否则名额会挂在死人身上；
   * - 寿元 90% → 第 1 档预告：流水一行 + 列表红点（`lifespanWarned` 只记一次）。
   *
   * ⚠ **存量会成批寿终**：本批落地前存档里已经堆了越过寿元的子嗣，第一次结算
   *   会一次性判死一整批。这是**预期行为**，不是 bug（§15.5 已写死）。
   *
   * @returns {string[]} 今天寿终的子嗣名字（给聚合讣告用）
   */
  settleOffspringLifespan(gameTime) {
    const now = Number(gameTime) || 0
    // P62 阶段 C：离线块化有活跃索引时走「凡人事件线 + 修士实时判」，不再全族扫
    if (offlineCourtIndex) return this.settleOffspringLifespanIndexed(now, offlineCourtIndex)
    const list = this.offspring?.list || []
    const names = []
    if (!list.length) return names

    for (const child of list) {
      if (!isAliveOffspringOf(child)) continue
      const age = offspringAgeYearsOf(child, now)
      if (age == null) continue
      const lifespan = offspringLifespanOf(child)

      // 寿元预告（第 1 档红点）：只在**第一次**跨过 90% 时记一条流水
      if (!child.lifespanWarned && age >= lifespan * TUNING.lifecycle.lifespanWarnRatio) {
        child.lifespanWarned = true
        const label =
          Math.floor(Number(child.realmLevel) || 0) > 0
            ? offspringRealmNameOf(child.realmLevel)
            : '凡人'
        this.pushCourtLog(`${child.name}（${label} · ${Math.floor(age)} 岁）寿元将尽。`)
      }

      if (!isOffspringLifespanOverOf(child, now)) continue
      this._retireOffspringAt(child, now)
      names.push(child.name)
    }

    if (names.length) this.pushCourtLog(`今日子嗣寿终 ${names.length} 人`)
    if (names.length) this.recordCourtWeek({ offspringDeaths: names.length }, now)
    return names
  },

  /**
   * **寿终判定 · 离线索引版**（P62 阶段 C，2026-11-13 · 《模块九》§3.7）。
   *
   * · 凡人：寿元不随境界变化 ⇒ 索引里已经按「出生 + 寿元」排好事件线，
   *   本块只处理到点的那几条（预告线同理）。死亡时刻就是真实到期日（C4）。
   * · 修士：寿元随突破实时同步 ⇒ 仍块内实时判（C6），只扫修士桶。
   * · 本块内刚死的 id 记进 `diedThisBlock`，繁育按存活天数折算（家族工作在寿终之前结算）。
   */
  settleOffspringLifespanIndexed(now, index) {
    const nowSeconds = Number(now) || 0
    const names = []
    // 每块重置：只用来区分「本块刚死」与「早就死了」
    index.diedThisBlock = new Set()
    // 批次 21 第 5 节：本块凡人寿终的到期时刻（离线块精算重建每日个体层人口用）
    index.mortalDeathAtsInBlock = []

    // 凡人预告线（90%）
    while (index.mortalWarnings.length && index.mortalWarnings[0].at <= nowSeconds) {
      const { child } = index.mortalWarnings.shift()
      if (!isAliveOffspringOf(child) || child.lifespanWarned) continue
      child.lifespanWarned = true
      const age = Math.floor(offspringAgeYearsOf(child, nowSeconds) ?? 0)
      this.pushCourtLog(`${child.name}（凡人 · ${age} 岁）寿元将尽。`)
    }

    // 凡人死亡线：到期时刻已过 ⇒ 判死（计时口径 = 出生 + 寿元）
    while (index.mortalDeaths.length && index.mortalDeaths[0].at <= nowSeconds) {
      const { child, at } = index.mortalDeaths.shift()
      if (!isAliveOffspringOf(child)) continue
      this._retireOffspringAt(child, at)
      index.diedThisBlock.add(child.id)
      index.mortalDeathAtsInBlock.push(Number(at) || 0)
      noteOffspringRemovedFromIndex(child)
      names.push(child.name)
    }

    // 修士：寿元随境界，实时判（人数少，块内扫一遍不心疼）
    for (const child of index.cultivators) {
      if (!isAliveOffspringOf(child)) continue
      const age = offspringAgeYearsOf(child, nowSeconds)
      if (age == null) continue
      const lifespan = offspringLifespanOf(child)
      if (!child.lifespanWarned && age >= lifespan * TUNING.lifecycle.lifespanWarnRatio) {
        child.lifespanWarned = true
        const label =
          Math.floor(Number(child.realmLevel) || 0) > 0
            ? offspringRealmNameOf(child.realmLevel)
            : '凡人'
        this.pushCourtLog(`${child.name}（${label} · ${Math.floor(age)} 岁）寿元将尽。`)
      }
      if (!isOffspringLifespanOverOf(child, nowSeconds)) continue
      this._retireOffspringAt(child, nowSeconds)
      index.diedThisBlock.add(child.id)
      noteOffspringRemovedFromIndex(child)
      names.push(child.name)
    }

    if (names.length) this.pushCourtLog(`今日子嗣寿终 ${names.length} 人`)
    if (names.length) this.recordCourtWeek({ offspringDeaths: names.length }, nowSeconds)
    return names
  },

  /**
   * 摘出「活人才该占的位置」并标记寿终（§15.5 / §15.5.2）。
   * 在线逐日与离线索引两条路共用；**不落盘**（调用方统一 saveData）。
   */
  _retireOffspringAt(child, atSeconds) {
    child.job = null
    child.jobProgress = 0
    child.expeditionMode = 'cultivate'
    child.injuryDays = 0
    child.expeditionCredit = 0
    const party = this.secretRealm?.run?.party
    if (Array.isArray(party)) {
      this.secretRealm.run.party = party.filter(
        ref => !(ref?.kind === 'offspring' && ref.id === child.id)
      )
    }

    child.status = 'passed_away'
    child.diedAtSeconds = atSeconds
    child.passedAwayAt = atSeconds
    // 词条 v2（2026-12-23 拍板）：寿终**不再返还词条**（`grantLegacyTraitsOf` 见注释）
    // 修为返还（2026-12-25 拍板，与陨落同一口径）：本人累计修为 × deathReturnRatio → 桂冈；
    //   凡人 / 累计为 0 返 0（不写流水，避免成批凡人寿终刷屏）。不落盘，调用方统一 saveData。
    const returnedCultivation = deathCultivationReturnOf(child)
    if (returnedCultivation > 0) this.cultivate(returnedCultivation)
    // 遗物退回背包（方案 A，2026-12-25）：不随死者留在名册里
    const returned = this.returnOffspringEquipmentOnDeath(child)
    // 单人流水：修士子嗣写「几岁筑基、几岁结丹」（§15.5.2）
    this.pushCourtLog(formatOffspringObituaryOf(child, atSeconds))
    if (returnedCultivation > 0) {
      this.pushCourtLog(`${child.name} 毕生修为返还 +${formatAmount(returnedCultivation)}。`)
    }
    if (returned.length) this.pushCourtLog(`${child.name} 遗物 ${returned.length} 件已归入背包。`)
    // B③（2026-12-26）：讣告（读 realmBreakthroughs）与遗物退回都做完后，再清死后不再用的字段
    clearDeceasedOffspringFieldsOf(child)
  },

  /**
   * **子嗣历练每日结算**（《探索系统》§七，2026-10-20）—— 挂在 advanceInnerCourtDay 上。
   *
   * 只结算「真正能出去」的前 10 人（`pickExpeditionChildren`，境界高者优先）。
   * 每人每天一次日结，不写流水账；全族只往内宅日志写一条聚合摘要。
   *
   * ⚠ 本 action **不自己 saveData()**：上层 advanceInnerCourtDay 统一落盘。
   * ⚠ 奖励走 `applyExplorationReward`（探索模块的同一套落账），传 `{ save:false }`。
   *
   * @returns {{ assigned:number, skipIds:Set, totals?:object }}
   */
  advanceOffspringExpedition(gameTime, days = 1) {
    // P62 阶段 C：有活跃索引时只扫历练桶（配了历练的人）。`pickExpeditionChildren`
    //   自带 `canExpeditionOf`（在世 + 有灵根 + 练气二层），桶里未达标的会被它筛掉。
    const list = offlineCourtIndex ? offlineCourtIndex.expedition : this.offspring?.list || []
    // 离线块结算：一次掷 `days` 天的事件
    const span = Math.max(Math.floor(Number(days)) || 1, 1)
    const now = Number(gameTime) || 0
    const skipIds = new Set()

    // 没人配置探索：清掉昨天的报表，卡片显示「今日无人在外」
    const selected = list.length ? pickExpeditionChildren(list, now) : []

    if (!selected.length) {
      if (this.offspring) this.offspring.expeditionReport = null
      return { assigned: 0, skipIds }
    }

    const totals = {
      children: selected.length,
      events: 0,
      battles: 0,
      wins: 0,
      losses: 0,
      gathers: 0,
      pickups: 0,
      stones: 0,
      items: 0,
      fragments: 0,
      cultivation: 0,
      levelUps: 0
    }
    const perChild = []
    // P62 阶段 H（2026-11-15）：全族一块的奖励**先攒后落** —— 每人一块能展开上千条，
    //   逐条 `applyExplorationReward` 要穿三层 pinia action 包装（真档 6.6 秒）。
    //   `supply` 在循环前就固定了，所以延后落账**不会**改变任何人的同参配给。
    const pendingRewards = []
    // 配给同参：与「留在家里纯打坐」的人用同一份清单（2026-10-29 P55-a）
    const supply = this.fateSupplyIds
    // P62 方向 6：块内不再逐事件掷骰，走闭式精确期望（在线 `span === 1` 一行不改）
    const useExpectation = span > 1 && OFFLINE_TUNING.offspringExpect !== false

    for (const child of selected) {
      const { result, patch } = resolveOffspringExpeditionDay({
        child,
        now,
        companionFit: offspringCompanionFitOf(child, supply),
        libraryLevel: this.libraryLevel,
        // 离线块结算：一次算 span 天（在线恒为 1）
        days: span,
        expectation: useExpectation
      })
      const prevLevel = Math.floor(Number(child.realmLevel) || 0)
      child.expeditionMode = patch.expeditionMode
      child.injuryDays = patch.injuryDays
      child.expeditionCredit = patch.expeditionCredit
      child.realmLevel = patch.realmLevel
      child.cultivation = patch.cultivation
      if (patch.realmLevel > prevLevel) {
        this.noteOffspringBreakthroughs(child, prevLevel, patch.realmLevel, now)
      }

      // 灵石/材料/残页先攒进块内账本，循环结束后合并落账（P62 阶段 H）
      for (const reward of result.rewards) pendingRewards.push(reward)

      totals.events += result.events
      totals.battles += result.battles
      totals.wins += result.wins
      totals.losses += result.losses
      totals.gathers += result.gathers
      totals.pickups += result.pickups
      totals.stones += result.stones
      totals.items += result.items
      totals.fragments += result.fragments
      totals.cultivation += result.cultivationGain
      if (result.leveled) totals.levelUps += 1

      perChild.push({
        id: child.id,
        name: child.name,
        mode: result.mode,
        modeName: expeditionModeNameOf(result.mode),
        mapName: result.mapName,
        events: result.events,
        battles: result.battles,
        wins: result.wins,
        losses: result.losses,
        gathers: result.gathers,
        pickups: result.pickups,
        stones: result.stones,
        items: result.items,
        fragments: result.fragments,
        cultivationGain: result.cultivationGain,
        levelFrom: result.levelFrom,
        level: result.level,
        leveled: result.leveled,
        maxed: result.maxed
      })
      skipIds.add(child.id)
    }

    // P62 阶段 H：块末一次落账 —— 合并后条数 ≈「唯一底材 × 成色」，与人数无关。
    //   `totals` / `perChild` 上面已按各自的 `result` 算完，报表数字不受落账合并影响。
    for (const reward of mergeRewardsOf(pendingRewards)) {
      this.applyExplorationReward(reward, { save: false })
    }

    this.offspring.expeditionReport = {
      day: gameDayOf(now),
      at: now,
      totals,
      perChild
    }

    // 聚合摘要（626 人规模下不逐人刷屏）
    const actions = []
    if (totals.battles) actions.push(`战斗 ${totals.wins} 胜 ${totals.losses} 负`)
    if (totals.gathers) actions.push(`采集 ${totals.gathers}`)
    if (totals.pickups) actions.push(`拾遗 ${totals.pickups}`)
    if (totals.levelUps) actions.push(`${totals.levelUps} 人突破`)
    const income = []
    if (totals.stones) income.push(`灵石 +${formatSpiritual(totals.stones)}`)
    if (totals.items) income.push(`材料 ${totals.items}`)
    if (totals.fragments) income.push(`残页 +${totals.fragments}`)
    if (totals.cultivation > 0) income.push(`修为 +${formatAmount(totals.cultivation)}`)
    let text = `子嗣历练：${selected.length} 人在外`
    if (actions.length) text += `，${actions.join('、')}`
    if (income.length) text += `；${income.join('、')}`
    this.pushCourtLog(text)

    return { assigned: selected.length, skipIds, totals }
  },

  /**
   * 设置子嗣历练配置（仅打坐 / 仅探索 / 综合 50/50）。
   *
   * 门槛与出战一致（有灵根 + 练气二层）；同时历练最多 10 人。
   * 已在外的人切档会立即生效，下一次日结按新档计算。
   */
  setOffspringExpeditionMode(childId, mode) {
    const next = EXPEDITION_MODES.find(item => item.id === mode)
    if (!next) return { ok: false, message: '未知的历练配置' }

    const child = (this.offspring?.list || []).find(item => item.id === childId)
    if (!child) return { ok: false, message: '子嗣不存在' }
    if (child.status === 'fallen' || child.status === 'passed_away') {
      return { ok: false, message: '该子嗣已不在' }
    }

    if (next.id !== 'cultivate') {
      if (!canExpeditionOf(child, this.clockGameTime)) {
        return { ok: false, message: '需有灵根且练气二层才能历练' }
      }
      const cap = TUNING.offspringExpedition.maxExploring
      const others = (this.offspring?.list || []).filter(
        item =>
          item.id !== childId &&
          item.status !== 'fallen' &&
          item.status !== 'passed_away' &&
          expeditionModeOf(item) !== 'cultivate' &&
          canExpeditionOf(item, this.clockGameTime)
      ).length
      if (others >= cap) {
        return { ok: false, message: `最多 ${cap} 名子嗣同时历练，请先撤回他人` }
      }
    }

    child.expeditionMode = next.id
    this.saveData()
    return { ok: true, mode: next.id }
  },

  /**
   * **家族工作每日结算**（设计 §8，2026-10-20 MVP）—— 挂在 advanceInnerCourtDay 上。
   *
   * 只结算 6 个经济岗；产出映射到现有资源。`spiritual` 允许小数（账房 0.5/天），
   * 用每名子嗣的 `jobProgress` 存余数，凑够 1 才入账 —— 不把 0.5 灵石塞进货币。
   *
   * **四类产出的落点**（P62 阶段 B，2026-11-13 · 《模块九》§3.6）：
   *   · 现银 `secular` → **直接入账**（不参与建设预算，无时序依赖）；
   *   · 灵植 `herbs`   → **块末入背包**（精确到天的注入要等阶段 D2 的批量重放）；
   *   · 法器 `forgeItems` → **块末入背包**。⚠ **2026-12-02 #23 起没有任何岗位产它**
   *     （工坊匠人改产 2 灵石/天）；字段与结算循环保留，只为兼容老档残留余数；
   *   · 灵石 `spiritual` → 默认**立即入账**（在线逐日）；离线块化传 `deferSpiritual`
   *     扣下不落，由 `settleOfflineBlock` 在封地块结算**之后**入账 ⇒ 相当于「块末入账、
   *     下一块的第一天才能花」，与封地延迟账户同一口径。
   *
   * ⚠ 本 action **不自己 saveData()**：上层 advanceInnerCourtDay 统一落盘。
   */
  advanceFamilyJobs(
    nowSeconds = this.clockGameTime,
    days = 1,
    { deferSpiritual = false, fromSeconds = null, skipPopulation = false } = {}
  ) {
    // P62 阶段 C：有活跃索引时只扫在岗桶。桶成员在重放期间不变（离线不分配新岗位），
    //   死亡按「存活天数」收尾结清（C4）—— 块内刚死的人还在桶里，见下面的 workDays。
    const index = offlineCourtIndex
    const list = index ? index.workers : this.offspring?.list || []
    const layerActive = populationLayerActiveOf(this)
    if (!list.length && !layerActive) return { workers: 0, output: null, deferredSpiritual: 0 }

    // ⚠ 离线重放时 `clockGameTime` 是游标，可能还没推到 00:00 边界，
    //   所以时间**必须由调用方显式传入**（`advanceInnerCourtDay` 会传边界时刻），
    //   否则岗位资格与年龄段判定会漂到错误的日期。
    const now = Number(nowSeconds) || 0
    // 离线块结算：日产出乘 `days`（余数账 `jobProgress` 等仍按每天的小数累积口径走）
    const span = Math.max(Math.floor(Number(days)) || 1, 1)
    const blockFrom =
      fromSeconds == null ? now - span * GAME_SECONDS_PER_DAY : Number(fromSeconds) || 0
    const total = { secular: 0, spiritual: 0, herbs: 0, forgeItems: 0 }
    let workers = 0

    // 批次 21：人口层凡人无逐个条目，按人数自动排岗 + 期望词条加成结算（层未启用时零行为变化）。
    // 在线逐日（无活跃索引）：层已由 `advanceOffspringPopulationLayer` 推进完，这里按当天层状态结算。
    // 离线块化（有活跃索引）：第 5 节起由 `advanceOffspringPopulationLayer` 按引擎逐日
    //   `workableByDay` 精算排岗（块内出生 / 寿终 / 满 10 岁逐日反映），这里传 `skipPopulation` 跳过。
    if (layerActive && !skipPopulation) {
      const settled = settlePopulationJobsOf(this.offspring.population, {
        days: span,
        rotation: Math.floor(now / GAME_SECONDS_PER_DAY)
      })
      this.offspring.population = settled.layer
      for (const key of Object.keys(total)) total[key] += Number(settled.output?.[key]) || 0
      workers += settled.workers
    }

    for (const child of list) {
      if (!child.job) continue
      // 本块内实际算工的天数：块内死了的只算死亡日之前的午夜（收尾结清）；
      // 早就死了的（上一块已判死）这里是 0 ⇒ 顺手把岗位摘掉。
      const deathAt = index ? index.mortalDeathAt.get(child.id) : null
      const workDays = index ? blockWorkDaysOf(blockFrom, span, deathAt) : span
      if (workDays <= 0) {
        child.job = null
        child.jobProgress = 0
        child.jobHerbProgress = 0
        child.jobForgeProgress = 0
        continue
      }

      const job = familyJobById(child.job)
      // 岗位失效（外嫁/陨落/改门槛/脏数据）→ 自动撤下。
      // ⚠ 块化路径下「本块内刚死」的人已经 passed_away，但仍要结最后一块工钱，
      //   所以这道校验只对还在世的人做。
      const aliveNow = isAliveOffspringOf(child)
      // 只有「凡人寿元在块内到点」这一种死人还能领工钱；秘境陨落 / 脏档一律撤岗
      const deadWithinBlock = !aliveNow && deathAt != null
      if (!job || (aliveNow ? !canDoFamilyJobOf(child, now) : !deadWithinBlock)) {
        child.job = null
        child.jobProgress = 0
        child.jobHerbProgress = 0
        child.jobForgeProgress = 0
        continue
      }

      const out = familyJobOutputOf(job)
      // P60：岗位词条 +10%（只对**对应岗位**生效；抽到闲趣就是没有加成）
      const bonus = 1 + familyJobBonusOf(child, child.job)

      // 三种产出各自的余数分开存：账房 0.5 灵石、灵田 1 灵草、老档工坊余数（已停产）
      // 乘 1.1 后都会出小数，整数资源必须靠自己凑够 1 才入账。
      // P62 阶段 C：账算在纯函数里（`familyJobBlockOutputOf`），便于断言收尾结清精度。
      const block = familyJobBlockOutputOf(
        out,
        bonus,
        {
          spiritual: child.jobProgress,
          herbs: child.jobHerbProgress,
          forgeItems: child.jobForgeProgress
        },
        workDays
      )
      child.jobProgress = block.progress.spiritual
      child.jobHerbProgress = block.progress.herbs
      child.jobForgeProgress = block.progress.forgeItems

      total.secular += block.secular
      total.spiritual += block.spiritual
      total.herbs += block.herbs
      total.forgeItems += block.forgeItems
      workers += 1
    }

    if (!workers) return { workers: 0, output: total, deferredSpiritual: 0 }

    // 落账尾段抽到 `creditFamilyJobOutput`（第 5 节）：人口层块内精算也走同一处
    const deferredSpiritual = creditFamilyJobOutput(this, total, { deferSpiritual, workers })
    // `deferredSpiritual` 只在 `deferSpiritual` 时为非 0；调用方负责补入账
    return { workers, output: total, deferredSpiritual }
  },

  /**
   * 安排 / 撤下家族工作岗位。
   * @param {string} id 子嗣 id
   * @param {string|null} jobId 岗位 id；null = 撤下
   */
  assignOffspringJob(id, jobId) {
    const child = this.offspring?.list?.find(c => c.id === id)
    if (!child) return { ok: false, message: '子嗣不存在' }

    if (!jobId) {
      child.job = null
      child.jobProgress = 0
      child.jobHerbProgress = 0
      child.jobForgeProgress = 0
      this.saveData()
      return { ok: true, job: null }
    }

    const job = familyJobById(jobId)
    if (!job) return { ok: false, message: '没有这个岗位' }
    if (!canDoFamilyJobOf(child, this.clockGameTime)) {
      return { ok: false, message: '该子嗣不能做工（需无灵根、启蒙以上、未外嫁）' }
    }
    if (child.job !== jobId) child.jobProgress = 0
    child.job = jobId
    this.saveData()
    return { ok: true, job }
  },

  /**
   * 给子嗣穿装备（P36 第 3 步，子嗣 4 槽里能进战力的 攻 / 防 两槽）。
   *
   * 搬法与桂冈 `equipArtifact` 一致：**整件实例从背包挪到子嗣身上**
   * （`child.equipment[slot]`），所以一键售出天然卖不到身上这件 ——
   * `items` 里已经没有它了。换下的旧件回背包，**不自动卖**。
   */
  equipOffspringItem(childId, itemId) {
    const child = this.offspring?.list?.find(c => c.id === childId)
    if (!child) return { ok: false, message: '子嗣不存在' }
    if (child.status === 'fallen' || child.status === 'passed_away') {
      return { ok: false, message: '子嗣已不在，只能卸下装备' }
    }
    const entry = this.items.find(entry => entry.id === itemId)
    if (!entry) return { ok: false, message: '背包里没有这件物品' }
    const check = canOffspringEquip(child, entry)
    if (!check.ok) return { ok: false, message: check.reason }
    const slot = check.slot
    if (!child.equipment || typeof child.equipment !== 'object') {
      child.equipment = emptyOffspringEquipment()
    }
    // P62：炼器产物是堆 —— 堆里还有多件就扣 1 拆出实例，只剩一件就整条挪走
    const at = this.items.findIndex(entry => entry.id === itemId)
    const have = unitsOf(entry)
    let item = entry
    if (isStackable(entry) && have > 1) {
      this.items[at] = { ...entry, count: have - 1 }
      item = instanceOf(entry, nextInstanceIdOf(entry))
    } else {
      this.items.splice(at, 1)
    }
    // 换下的旧件回背包（走 gainInto 才能并回自己的堆）
    if (child.equipment[slot]) gainInto(this.items, child.equipment[slot])
    child.equipment[slot] = item
    this.saveData()
    return { ok: true, slot, item }
  },

  /**
   * 卸下子嗣装备，回背包。
   * **陨落 / 已故的子嗣也能卸** —— 否则装备会永久锁在名单里，没有任何出口。
   */
  unequipOffspringItem(childId, slot) {
    const child = this.offspring?.list?.find(c => c.id === childId)
    if (!child) return { ok: false, message: '子嗣不存在' }
    if (!OFFSPRING_EQUIP_SLOTS.includes(slot)) return { ok: false, message: '没有这个槽位' }
    const item = child.equipment?.[slot]
    if (!item) return { ok: false, message: '这个槽是空的' }
    // P62：回背包走 gainInto —— 炼器产物要并回自己的堆
    gainInto(this.items, item)
    child.equipment[slot] = null
    this.saveData()
    return { ok: true, item, slotName: OFFSPRING_EQUIP_SLOT_NAME[slot] }
  },

  /**
   * **子嗣离世时的遗物回收（方案 A，2026-12-25 拍板）**。
   *
   * 陨落（秘境 / 渡劫）与寿终共用的收尾：两槽整件实例走 `gainInto` 退回背包
   * （炼器产物并回自己的堆），槽位置空。**不落盘**，由调用方统一 `saveData()`。
   * 改动前已故、身上仍挂着装备的老档，继续走 `unequipOffspringItem` 手动卸。
   *
   * @returns {Array<{ slot: string, item: object }>} 本次退回的装备（0~2 件）
   */
  returnOffspringEquipmentOnDeath(child) {
    const returned = []
    if (!child || !child.equipment || typeof child.equipment !== 'object') return returned
    if (!Array.isArray(this.items)) this.items = []
    for (const slot of OFFSPRING_EQUIP_SLOTS) {
      const item = child.equipment[slot]
      if (!item) continue
      gainInto(this.items, item)
      child.equipment[slot] = null
      returned.push({ slot, item })
    }
    return returned
  },

  /**
   * 一键把没安排的无灵根子嗣填进 6 个岗位。
   *
   * **先按词条匹配、再按人少均摊**（P60，用户 2026-10-27 拍板、2026-10-31 落地）：
   * 第一轮把有岗位词条的人放到对应岗位（哪怕那个岗已经有人），
   * 第二轮剩下的才按各岗人数贪心 —— 不得忽略词条。
   */
  autoAssignFamilyJobs() {
    const count = assignFamilyJobsOf(this.offspring?.list, this.clockGameTime)
    if (!count) return { ok: true, count: 0, message: '没有待安排的无灵根子嗣' }
    this.saveData()
    return { ok: true, count }
  },

  /**
   * 日循环自动排班（2026-12-22 #34）：乡侯府 Lv.3 起常开，沿用手动一键排班的
   * 词条优先 + 人少均摊算法。在线逐日 / 离线块化都挂在 `advanceInnerCourtDay` 的
   * 家族工作结算之后，因此**不自己 saveData()**（上层统一落盘）。
   *
   * 离线块化时 `offlineCourtIndex.workers` 桶在重放期间不变，本块新补的岗
   * 从下一块开始计产出（块末补岗口径），但只改 `child.job` 字段、不碰桶。
   */
  autoAssignFamilyJobsOnDay(nowSeconds = this.clockGameTime) {
    if (!this.autoFamilyJobUnlocked) return 0
    return assignFamilyJobsOf(this.offspring?.list, nowSeconds)
  },

  /** 撤下所有人的岗位（重新分配前用） */
  clearAllFamilyJobs() {
    let count = 0
    for (const child of this.offspring?.list || []) {
      if (child.job) {
        child.job = null
        child.jobProgress = 0
        child.jobHerbProgress = 0
        child.jobForgeProgress = 0
        count += 1
      }
    }
    if (count) this.saveData()
    return { ok: true, count }
  },

  /**
   * 结算一名**孙辈**的诞生（由 advanceOffspringBreeding 调用）。
   *
   * 与 `deliverOffspring`（桂冈亲生）的差别：
   *   · 不写 pendingBirthIds —— 孙辈不弹诞生窗，只在流水里记；
   *   · 生母是儿子的配偶，不是内宅侍妾，所以不碰 `innerCourt.wives`；
   *   · 父方身份系数用**儿子自己**的境界（有灵根按练气 qi、无灵根按凡人）。
   *     ⚠ 儿子的境界没有建模，这是占位口径，等子嗣修炼系统上线再换。
   *
   * @returns 新子嗣对象；不满足条件（没配偶）时返回 null（胎数上限已删除，人口满照常出生）
   */
  deliverGrandchild(son, gameTime, rng = Math.random) {
    const off = this.offspring
    const spouse = son?.spouse
    if (!spouse) return null
    // ⚠ B17-a（2026-11-10）：**「每对 6 胎」已删除**，这里不再判胎数；
    //   已怀的胎一律照常出生（人口上限也只拦新婚配 / 新受孕）。
    // ⚠ 这里**不判 626 上限**：已怀的照常出生（§7.4）。上限只在「婚配 / 新受孕」两道闸上。

    const roll = rollOffspring({
      rank: spouse.rank,
      fatherTier: son.hasRoot ? 'qi' : 'mortal',
      totalDraws: off.gacha.totalDraws,
      pityNoRoot: off.gacha.pityNoRoot,
      rootBonus: this.shrineRootChanceBonus,
      // P15.5(b)：血脉遗传只看子嗣繁育的父母 —— 母亲就是儿子的配偶
      motherRootCount: spouse.rootCount || 0,
      rng
    })
    off.gacha.totalDraws += 1
    off.gacha.pityNoRoot = roll.hasRoot ? 0 : off.gacha.pityNoRoot + 1

    const seq = off.nextChildSeq
    const gender = rollOffspringGender(rng)
    // 辈分字按**子嗣的代数**取（孙辈 = 父代 + 1）—— 与「按代取字、不按出生序号」一致
    const generation = (Number(son.generation) || 1) + 1
    // 姓名系统（2026-12-22）：孙辈及以下随父系继承房号，本房排行按房号 + 代计数，
    // 后缀按本房惯例 + 性别取（不按生母）
    const branchNo = Number(son.branchNo) || 0

    // 批次 21 第 3 节：人口层启用后，孙辈起无灵根凡人直接记进人口层
    // （不建个体条目、不取名、不占 nextChildSeq）。已怀的胎照常出生，不受人口上限影响。
    // 第 4 节：折叠出生仍走成就判定（计数并入人口层快照）与轮盘抽数（1 抽 + 成就加抽）。
    if (populationLayerActiveOf(this) && isPopulationCandidateOf({ generation, hasRoot: roll.hasRoot })) {
      off.population = addOffspringBirthToPopulationLayer(off.population, {
        branchNo,
        generation,
        gender,
        at: gameTime
      })
      const folded = recordFoldedBirthOfStore(this, roll)
      this.recordFoldedBirthsLotteryOf?.({
        count: 1,
        draws: folded.draws,
        tiers: lotteryTierCountsOfDrawsOf(folded.draws),
        ids: folded.ids,
        at: gameTime
      })
      this.recordCourtWeek({ grandchildren: 1 }, gameTime)
      return { id: null, folded: true }
    }

    const birthRank = this.offspringBirthRankOf({
      branchNo,
      generation
    })
    const child = newOffspring({
      id: `c_${String(seq).padStart(4, '0')}`,
      name: randomOffspringName(son.name, {
        // 阶段 G：离线重放读索引里的常驻 Set，不再每次把全族名字 map 一遍（O(n²) → O(1)）
        existing: offlineCourtIndex ? offlineCourtIndex.names : off.list.map(c => c.name),
        existingCount: offlineCourtIndex ? offlineCourtIndex.nameCount : null,
        gender,
        generation,
        hasRoot: roll.hasRoot,
        motherId: '',
        motherName: spouse.name,
        birthRank,
        branchNo
      }),
      gender,
      generation,
      // 孙辈及以下**随父系继承房号**（《模块二》§7.5）
      branchNo,
      lineage: 'y',
      fatherId: son.id,
      fatherName: son.name,
      motherId: '',
      motherName: spouse.name,
      motherRankAtBirth: spouse.rank,
      birthTime: gameTime,
      ...withoutLegacyFateOf(roll)
    })
    // 气运轮盘（2026-11-24）：**必须在 push 之前**判定 —— 计数口径是「这次出生之前」。
    // `?.` 兜住只装配 innerCourt actions 的断言 mock（生产 store 永远有 lottery 模块）
    this.noteOffspringBirthAchievements?.(child, gameTime)
    off.list.push(child)
    off.nextChildSeq += 1
    // P62 阶段 C：离线重放时新生要立刻进索引（人口 +1；有灵根进修士桶）
    noteOffspringBornInIndex(child)

    if (!Array.isArray(son.childrenIds)) son.childrenIds = []
    son.childrenIds.push(child.id)
    // 周报计数：添孙（按事件时刻分周）
    this.recordCourtWeek({ grandchildren: 1 }, gameTime)
    return child
  },

  /**
   * 老档迁移：仙龄刻度统一到 **365 游戏天/岁（练气期 1:1）**（2026-10-29 P55-a）。
   *
   * 取代 P54 的 `migrateAgeScale3x`。换算是
   * `birthTime' = now − (now − birthTime) × 365 / fromPerYear`，
   * 效果是**当前仙龄一点不变**（子嗣不回退阶段、妻妾不返老还童），
   * 只是从这一刻起按新刻度推进。
   *
   * 版本链见 `AGE_SCALE_VERSION` 的注释 —— 关键一条：
   * **P54 实际写进存档的是 3（= 45 天/岁）**，不是方案纸面上的 1。
   * 漏掉这一档，老档的仙龄会凭空老 8 倍。
   *
   * ⚠ 幂等靠 `ageScaleVersion`（默认 0，迁完写 `AGE_SCALE_VERSION`）。
   * ⚠ 必须早于 `normalizeInnerCourtOnLoad`（老死判定按新刻度算，先迁才不会误判）。
   * ⚠ 在途孕期/产后的 `statusEndTime` 是**绝对时间**，刻意不迁移：它们按原计划落地。
   *
   * @returns 是否要落盘（无妻妾子嗣的新档也返回 true，为了把版本号记下来）
   */
  migrateAgeScale() {
    if (Number(this.ageScaleVersion) >= AGE_SCALE_VERSION) return false
    const now = Number(this.clockGameTime) || 0
    // 版本 → 老刻度的映射在插件层（纯函数，有断言），store 只负责遍历
    const fromPerYear = ageScaleFromPerYearOf(this.ageScaleVersion)
    if (fromPerYear !== 365) {
      // 公式唯一真源在插件层（`rebaseBirthTimeOf`），store 只负责遍历与落盘
      const rebase = node => {
        if (!node) return
        const next = rebaseBirthTimeOf(node.birthTime, now, fromPerYear, 365)
        if (next == null) return
        node.birthTime = next
      }
      for (const wife of this.innerCourt?.wives || []) rebase(wife)
      for (const child of this.offspring?.list || []) rebase(child)
    }
    this.ageScaleVersion = AGE_SCALE_VERSION
    return true
  },

  /**
   * 子嗣人口层迁移（批次 21，2026-12-23）：存活子嗣 > 800 且尚未启用时，
   * 把孙辈起（generation >= 2）的无灵根凡人折叠进人口层（《模块二》§7.4.1）。
   *
   * · 折叠后被折叠条目的装备回背包（`gainInto`，炼器产物并回堆）；
   * · 岗位 / 词条 / 成就 id 随条目丢弃；`nextChildSeq` / `gacha` / 成就计数器不动；
   * · 单向：`population.version` 置 1 后不再折叠（跌回 800 以下也不恢复）。
   * · 第 3 节（2026-12-23）起 `POPULATION_FOLD_ENABLED = true`：读档 >800 自动折叠；
   *   单测 / 回滚可用 `{ enabled: false }` 显式关闭（此时恒返回 false）。
   *
   * ⚠ 必须晚于 `migrateAgeScale`（年龄按新刻度算）、早于 `normalizeInnerCourtOnLoad`
   *   （被折叠的条目不再补字段）与离线结算（离线块按人口层跑）。
   *
   * @returns 是否有改动（由 persistence.initializePlayer 决定是否强制落盘）
   */
  migrateOffspringPopulation({ enabled = POPULATION_FOLD_ENABLED } = {}) {
    if (!enabled) return false
    const off = this.offspring
    if (!off) return false
    const layer =
      off.population && typeof off.population === 'object' ? off.population : emptyPopulationLayer()
    if (Number(layer.version) >= POPULATION_LAYER_VERSION) return false
    const result = foldOffspringIntoPopulation(off.list || [], Number(this.clockGameTime) || 0)
    if (!result.triggered) return false
    for (const { item } of result.returnedItems) gainInto(this.items, item)
    off.list = result.kept
    off.population = { ...result.population, version: POPULATION_LAYER_VERSION }
    return true
  },

  /**
   * 读档自愈：
   * 1. 旧档子嗣没有 `gender`（P12.6）→ 按 id+name 稳定补男/女；
   * 2. 旧档的 270/30 天孕育/恢复 → 按 90/10 等比折算（只命中剩余超过当前完整周期的记录）；
   * 3. 逾期未结算的孕育/恢复当场结生/恢复。
   *
   * ⚠ 不直接调 advanceInnerCourtDay：那个函数还会做位阶晋升，读档重复调用会连升。
   * 返回是否有改动；由 persistence.initializePlayer 决定是否落盘。
   */
  normalizeInnerCourtOnLoad() {
    let changed = false

    // 2026-11-22 S2-3：「内宅初入」弹窗只给新档看一次。
    // `isNewPlayer` 是真的老档判据（新档首月内为 true）；老档静默置 true，**不补弹**。
    if (!this.innerCourt?.introShown && !this.isNewPlayer) {
      this.innerCourt.introShown = true
      changed = true
    }

    // B②（2026-12-26）：英烈祠旧牌位里存的 `fate` 完整快照 → 只留底材 id 引用
    // （对不上当前底材的老快照原样保留；无 secretRealm 的断言夹具直接跳过）
    for (const entry of this.secretRealm?.shrine || []) {
      if (entry && entry.fate && typeof entry.fate === 'object') {
        const compact = fateRefsOf([entry.fate])[0] || null
        if (compact !== entry.fate) {
          entry.fate = compact
          changed = true
        }
      }
    }

    /**
     * 老档的 offspring 数组会被存档整体替换，deepMerge 补不到新字段 —— 只能在这里补。
     *
     * · `gender`（P12.6）：用稳定哈希而不是 Math.random，同一名子嗣的性别不能随刷新变化。
     * · P14 繁育字段：老档没有 generation/spouse/childrenIds，
     *   不补的话 `coupleHasRoomOf` 会读到 undefined（它用 `?.length || 0` 兜底，
     *   但 `child.childrenIds.push` 会直接抛错），婚配也无从谈起。
     */
    const P14_DEFAULTS = {
      generation: 1,
      lineage: 'y',
      fatherId: null,
      fatherName: '',
      spouse: null,
      spouseStatus: null,
      spouseStatusEndTime: null,
      spousePregnancyStartTime: null,
      childrenIds: []
    }
    // B③（2026-12-26）：已故子嗣读档清理时连配偶四件套一起删掉；只有在世才补默认值，
    //   否则「补上 → 清理删掉」每次读档都会 changed=true 白落一次盘。
    const P14_SPOUSE_KEYS = new Set([
      'spouse',
      'spouseStatus',
      'spouseStatusEndTime',
      'spousePregnancyStartTime'
    ])
    const nowForOffspring = this.clockGameTime
    // E（2026-12-26）：已故归档骨架阈值 —— 代低于它的已故子嗣只留 20 个身份/生死/父母/灵根字段
    const skeletonBelowGen = deceasedSkeletonBelowGenerationOf(this.offspring?.list || [])
    let legacyReturnedGear = 0
    for (const child of this.offspring?.list || []) {
      const aliveForOffspring = isAliveOffspringOf(child)
      // E：老代已故子嗣读完下面必要校验后清成骨架；**不补默认值**，否则「补上 → 清理」每次读档都白落一次盘
      const slimForOffspring = isDeceasedSkeletonTargetOf(child, skeletonBelowGen)
      if (!child.gender) {
        child.gender = legacyOffspringGender(child)
        changed = true
      }
      // P17：多本命。老档只有单件 fate，或 fates 与 roots 数量不一致 →
      // 按 roots 稳定补齐（不重掷）。新档的 fates 已经与 roots 一一对应，不动。
      if (!child.hasRoot) {
        if (
          (child.fates || []).length ||
          child.fate ||
          (child.roots || []).length ||
          child.rootCount
        ) {
          child.fates = []
          // B①（2026-12-26）：不再写 `fate` 字段；无灵根子嗣若带遗留副本直接删掉
          delete child.fate
          child.roots = []
          child.rootCount = 0
          child.quality = null
          changed = true
        }
      } else {
        const roots = offspringRootElementsOf(child)
        const rawFates = Array.isArray(child.fates) ? child.fates : []
        // B②：解析后再校验（新档存 id 字符串，老档存完整快照对象）
        const fateDefs = rawFates.map(fateDefOf).filter(Boolean)
        const rootCount = Math.max(
          Math.min(Number(child.rootCount) || roots.length || 1, 5),
          1
        )
        const fateEls = new Set(fateDefs.map(fate => fate?.fateElement).filter(Boolean))
        const consistent =
          roots.length === rootCount &&
          fateDefs.length === rootCount &&
          fateEls.size === rootCount &&
          roots.every(element => fateEls.has(element))
        if (!consistent) {
          const migrated = legacyFatesOf(child)
          // B②：迁移产物（底材快照）落档只存 id 引用
          child.fates = fateRefsOf(migrated)
          child.roots = migrated.length
            ? [...new Set(migrated.map(fate => fate.fateElement))]
            : roots
          child.rootCount = Math.max(Math.min(child.roots.length || rootCount, 5), 1)
          child.quality = qualityOfRootCount(child.rootCount)
          changed = true
        } else if (rawFates.some(ref => typeof ref !== 'string')) {
          // B②：老档完整对象 → 只存 id（字段对不上的老快照原样保留对象）
          const compact = fateRefsOf(rawFates)
          if (JSON.stringify(compact) !== JSON.stringify(rawFates)) {
            child.fates = compact
            changed = true
          }
        }
      }
      // B①（2026-12-26）：旧档遗留的兼容副本 `fate`（有灵根 = fates[0]、凡人 = null）清掉，
      // 不再随存档写回。语义以 `fates` 为准（上面已补齐 / 校验）；读取侧仍保留 `fate` 兜底。
      if ('fate' in child) {
        delete child.fate
        changed = true
      }
      for (const [key, value] of Object.entries(P14_DEFAULTS)) {
        if (!aliveForOffspring && P14_SPOUSE_KEYS.has(key)) continue
        // E：已故骨架不留 childrenIds（家族树走 fatherId / motherId，不读它）
        if (slimForOffspring && key === 'childrenIds') continue
        const missing = key === 'childrenIds' ? !Array.isArray(child[key]) : child[key] === undefined
        if (missing) {
          child[key] = key === 'childrenIds' ? [] : Array.isArray(value) ? [...value] : value
          changed = true
        }
      }

      // ---------- 2026-10-20 子嗣修炼 / 家族工作 ----------
      // 老档没有修炼等级：有灵根按「启蒙后过了多少天」回填（不重掷），
      // 无灵根恒为 0。这样已经长大的老档子嗣不会全部从练气一层重新爬。
      if (typeof child.realmLevel !== 'number') {
        // E：已故归档骨架只保留 realmLevel 供展示，不回填生前修为进度
        child.realmLevel = slimForOffspring
          ? 0
          : child.hasRoot
            ? legacyCultivationLevelOf(child, nowForOffspring)
            : 0
        if (!slimForOffspring) child.cultivation = 0
        changed = true
      }
      // E：已故归档骨架不补「生前过程」字段的默认值（cultivation / job* / expedition* 等）
      if (!slimForOffspring) {
        if (typeof child.cultivation !== 'number') {
          child.cultivation = 0
          changed = true
        }
        if (child.job === undefined) {
          child.job = null
          changed = true
        }
        if (typeof child.jobProgress !== 'number') {
          child.jobProgress = 0
          changed = true
        }
        // P60：灵草 / 法器两种整数产出的余数（岗位词条 +10% 之后会出现小数）
        if (typeof child.jobHerbProgress !== 'number') {
          child.jobHerbProgress = 0
          changed = true
        }
        if (typeof child.jobForgeProgress !== 'number') {
          child.jobForgeProgress = 0
          changed = true
        }
      }

      // ---------- P60 词条 v2：按 id 回填 `effect`（不重掷）----------
      // 抽卡时 `effect` 是**快照**进子嗣对象的，只填池子不会让老档生效；
      // 「剑心通明」→「剑专精」也在这条路径上原地改造。
      if (Array.isArray(child.traits)) {
        for (const trait of child.traits) {
          const catalog = TRAIT_CATALOG[trait?.id]
          if (!catalog) continue
          if (trait.name !== catalog.name) {
            trait.name = catalog.name
            changed = true
          }
          if (JSON.stringify(trait.effect ?? null) !== JSON.stringify(catalog.effect ?? null)) {
            trait.effect = catalog.effect ? JSON.parse(JSON.stringify(catalog.effect)) : null
            changed = true
          }
          if (catalog.jobId && trait.jobId !== catalog.jobId) {
            trait.jobId = catalog.jobId
            changed = true
          }
        }
      }
      // 岗位失效（外嫁、改成有灵根、脏 id）→ 撤下，避免每天白算产出
      if (child.job && (!familyJobById(child.job) || !canDoFamilyJobOf(child, nowForOffspring))) {
        child.job = null
        child.jobProgress = 0
        changed = true
      }

      // ---------- 2026-10-23 子嗣装备（P36 第 3 步）----------
      // 装备是**整件实例存在子嗣身上**（同桂冈 equippedArtifacts），不是 id 引用，
      // 所以老档只需要补空槽，不用去背包里找。脏档的非对象值一律重置。
      // B③（2026-12-26）：已故子嗣不补装备槽 —— 旧档仍挂着的遗物在循环末尾退回背包后连 key 清掉
      if (aliveForOffspring) {
        if (!child.equipment || typeof child.equipment !== 'object') {
          child.equipment = emptyOffspringEquipment()
          changed = true
        } else {
          for (const slot of OFFSPRING_EQUIP_SLOTS) {
            if (child.equipment[slot] === undefined) {
              child.equipment[slot] = null
              changed = true
            }
          }
        }
      }

      // ---------- 2026-10-20 子嗣历练 ----------
      // 老档没有配置键 → 默认「仅打坐」，不把已有子嗣自动派出去。
      // E：已故归档骨架不留历练字段，跳过整段默认值回填
      if (!slimForOffspring) {
        if (child.expeditionMode === undefined) {
          child.expeditionMode = 'cultivate'
          changed = true
        } else if (expeditionModeOf(child) !== child.expeditionMode) {
          // 未知字符串（改过档/旧枚举）→ 退回仅打坐
          child.expeditionMode = 'cultivate'
          changed = true
        }
        if (typeof child.injuryDays !== 'number') {
          child.injuryDays = 0
          changed = true
        }
        if (typeof child.expeditionCredit !== 'number') {
          child.expeditionCredit = 0
          changed = true
        }
        // 配置了探索但门槛已不满足（练气回落/失去灵根）→ 退回打坐；
        // 养伤天数与事件余数一并清零，避免以后再开时白扣一天。
        if (expeditionModeOf(child) !== 'cultivate' && !canExpeditionOf(child, nowForOffspring)) {
          child.expeditionMode = 'cultivate'
          child.injuryDays = 0
          child.expeditionCredit = 0
          changed = true
        }
      }

      // P15.5(b)：P14 存档里的配偶还没有灵根档 —— 按「不优于子孙」稳定补一个。
      // roots 只是展示用，老档留空数组即可（提纯只看 rootCount）。
      if (aliveForOffspring && child.spouse && typeof child.spouse.rootCount !== 'number') {
        child.spouse.rootCount = legacySpouseRootCount(child)
        child.spouse.roots = []
        changed = true
      }

      // B17-a（2026-11-10）：老档配偶没有 `birthTime`，育龄窗口算不了。
      // 按**儿子自己的年龄**倒推一次（确定性，不掷 rng），老夫妻直接落在育龄外。
      if (
        aliveForOffspring &&
        child.spouse &&
        !Number.isFinite(Number(child.spouse.birthTime))
      ) {
        child.spouse.birthTime = legacySpouseBirthTimeOf(child, nowForOffspring)
        changed = true
      }

      // ---------- 2026-10-30 子嗣寿命（B1）----------
      // 突破时间戳：老档没有历史 → 空对象（不去伪造「几岁筑基」）
      // B③：已故子嗣不再补（死亡结算时已清；只给在世子嗣留时间线）
      if (aliveForOffspring && (!child.realmBreakthroughs || typeof child.realmBreakthroughs !== 'object')) {
        child.realmBreakthroughs = {}
        changed = true
      }

      // B14-c #7 传功阁：老档没有功法字段 → null（补抽在下面统一做）
      // E：已故归档骨架不留 libraryArtId
      if (!slimForOffspring && child.libraryArtId === undefined) {
        child.libraryArtId = null
        changed = true
      }

      // ---------- B③（2026-12-26）：已故子嗣清不再用字段 ----------
      // 老档死者身上若还挂着装备，先走统一遗物回收退回背包（不静默吞物品），
      // 再清配偶 / 词条 / 突破时间线 / roots（roots 可由 fates 反推，展示不受影响）。
      // E（2026-12-26）：较老世代的已故子嗣在 B③ 之后继续压成归档骨架（只留 20 键）。
      if (!aliveForOffspring) {
        const returned = this.returnOffspringEquipmentOnDeath(child)
        legacyReturnedGear += returned.length
        if (clearDeceasedOffspringFieldsOf(child)) changed = true
        if (slimForOffspring && slimDeceasedOffspringToSkeletonOf(child, skeletonBelowGen)) {
          changed = true
        }
      }
    }

    if (legacyReturnedGear > 0) {
      this.pushCourtLog(`旧档已故子嗣遗物 ${legacyReturnedGear} 件已归入背包。`)
    }

    // ---------- 2026-11-19 姓名系统：支脉房号回填（老档）----------
    // 房号 = 一代孩子的出生序（不分性别）；孙辈及以下随父系继承。
    // **只补字段、不改名**（用户拍板「老档不改名」）；幂等靠 `branchNo` 是否缺失。
    const branchList = this.offspring?.list || []
    if (branchList.length && branchList.some(c => !Number(c?.branchNo))) {
      const genOf = c => Math.max(Math.floor(Number(c?.generation)) || 1, 1)
      branchList
        .filter(c => genOf(c) === 1)
        .sort(
          (a, b) =>
            (Number(a.birthTime) || 0) - (Number(b.birthTime) || 0) ||
            String(a.id).localeCompare(String(b.id))
        )
        .forEach((c, i) => {
          c.branchNo = i + 1
        })
      const byId = new Map(branchList.map(c => [c.id, c]))
      for (const c of branchList) {
        if (genOf(c) === 1 || Number(c.branchNo)) continue
        const father = byId.get(c.fatherId)
        c.branchNo = Number(father?.branchNo) || 1
      }
      changed = true
    }

    // ⚠ **读档即判寿终**，且必须排在 `realmLevel` 回填之后 —— 寿元按当前境界算。
    //   存量会成批寿终（本批之前没有判定），这是**预期行为**，不是 bug（§15.5）。
    //   这里只写流水与标记，横幅留给下一次日结 / 离线报告，避免刷新时闪一个横幅。
    const passedOnLoad = this.settleOffspringLifespan(nowForOffspring)
    if (passedOnLoad.length) changed = true

    // E（2026-12-26）：寿终结算新判死的较老世代子嗣（上面循环时还在世，没走到骨架分支）统一归档骨架。
    // 必须在 settleOffspringLifespan 之后：讣告要读 realmBreakthroughs / 死因等字段。
    for (const child of this.offspring?.list || []) {
      if (slimDeceasedOffspringToSkeletonOf(child, skeletonBelowGen)) changed = true
    }

    // ---------- B14-c #7 传功阁：老档补抽（《模块四》§13.6 #5）----------
    // 读档时若传功阁等级 ≥ 1 且从未结算过 → **等价于「落成」**，对全体未学者抽一次。
    // 存量子嗣不能因为楼是早先建的就没功法；`libraryArtSettled` 保证只跑一次。
    if (Number(this.estateSafe?.buildings?.library) >= 1 && !this.innerCourt?.libraryArtSettled) {
      this.grantLibraryArtsOnBuild()
      changed = true
    }

    const court = this.innerCourt
    if (!court?.wives?.length) return changed
    const now = this.clockGameTime

    for (const wife of court.wives) {
      // 先补生命周期/经期字段（老档），再折算旧孕期
      const life = normalizeWifeOnLoad(wife, now)
      if (life !== wife) {
        Object.assign(wife, life)
        changed = true
      }
      const next = normalizePregnancy(wife, now)
      if (next !== wife) {
        Object.assign(wife, next)
        changed = true
      }
    }

    const fatherTier = getRealmName(this.level).tier
    // 2026-11-08：与日结同口径 —— 筑基后逾期结生也自动取名，不补诞生窗
    const loadBirthSilent = fatherTier !== 'qi'
    for (const wife of court.wives) {
      if (wife.status === 'passed_away') continue
      const end = wife.statusEndTime || 0
      if (wife.status === 'pregnant' && now >= end) {
        this.deliverOffspring(wife, now, fatherTier, { silent: loadBirthSilent })
        changed = true
        continue
      }
      if (wife.status === 'recovering' && now >= end) {
        wife.status = 'idle'
        wife.statusEndTime = null
        wife.recoveryStartTime = null
        // 产后恢复结束当天可能正好落在经期，下面继续判，不要 continue
        changed = true
      }
      // ⚠ 2026-10-29 P55-a：经期取消 —— 老档残留的 `period` 状态当场恢复成 idle，
      //   不再按周期起算新经期（`wifeCycleStateOf` 只留给老字段形状，不参与判定）。
      if (wife.status === 'period') {
        wife.status = 'idle'
        wife.statusEndTime = null
        wife.periodStartTime = null
        changed = true
      }
    }

    return changed
  },

  /**
   * 下一胎的**本房排行**（凡人俗名用，2026-12-22 改为父系房号口径）：
   * 同房 + 同代 + **全部孩子**（含修士、含已故 —— 修士占号，死亡不回退序号）。
   * 桂冈亲生（一代 / 祖房）= 按**全部一代孩子**计数，忽略各自存储房号（2026-12-26 修）；
   * 孙辈及以下 = 按父系房号分桶。
   *
   * 在线扫列表；离线重放读索引里的计数器（P62 硬口径：块内不许重扫全族，
   * 计数器是模块级变量，**只能用 action 读，绝不能写成 getter**）。
   */
  offspringBirthRankOf({ branchNo = 0, generation = 1, excludeId = '' } = {}) {
    if (offlineCourtIndex && isPlainStore(this)) {
      const key = mortalRankKeyOf({ branchNo, generation })
      // 离线重放不会用 excludeId（诞生时孩子还没进列表）；照常读计数器
      const stored = offlineCourtIndex.birthRanks.get(key) || 0
      return stored + 1
    }
    const list = excludeId
      ? (this.offspring?.list || []).filter(c => c.id !== excludeId)
      : this.offspring?.list || []
    return nextMortalRankOf(list, { branchNo }, generation)
  },

  /** 一代新生儿的房号 = 一代出生序（不分性别；女儿占号但不立支脉） */
  nextOffspringBranchNo() {
    if (offlineCourtIndex && isPlainStore(this)) return offlineCourtIndex.firstGenCount + 1
    let count = 0
    for (const c of this.offspring?.list || []) {
      if ((Math.floor(Number(c?.generation)) || 1) === 1) count += 1
    }
    return count + 1
  },

  /**
   * 结算一次诞生（由 advanceInnerCourtDay 调用，不单独对 UI 暴露）。
   * 抽卡结果在这里定死并存进列表，玩家稍后在诞生弹窗里看到的就是这结果。
   */
  deliverOffspring(wife, gameTime, fatherTier, { silent = false, autoWash = false } = {}) {
    const off = this.offspring
    const roll = rollOffspring({
      rank: wife.rank,
      fatherTier,
      totalDraws: off.gacha.totalDraws,
      pityNoRoot: off.gacha.pityNoRoot,
      // 英烈祠：每块牌位 +0.1% 灵根概率（上限 +1%），见《秘境系统》§六
      rootBonus: this.shrineRootChanceBonus
    })
    off.gacha.totalDraws += 1
    off.gacha.pityNoRoot = roll.hasRoot ? 0 : off.gacha.pityNoRoot + 1

    const seq = off.nextChildSeq
    // 性别在出生时定死（50/50），与灵根/品质无关；名字与 Y 染传承都读它
    const gender = rollOffspringGender()
    // 姓名系统（2026-12-22）：有灵根 = 千字文大名；无灵根 = 祖房本房排行 + 郎/娘（桂大郎）
    // 桂冈亲生同属祖房（**取名 branchNo = 0**；下面存的 branchNo 是一代出生序/立房号），
    // 排行不按生母，按全部孩子出生序（`offspringBirthRankOf` 对一代忽略存储房号，2026-12-26 修）
    const birthRank = this.offspringBirthRankOf({
      branchNo: 0,
      generation: 1
    })
    const child = newOffspring({
      id: `c_${String(seq).padStart(4, '0')}`,
      name: randomOffspringName(this.name, {
        // 阶段 G：与 deliverGrandchild 同口径 —— 离线重放走索引里的常驻 Set
        existing: offlineCourtIndex ? offlineCourtIndex.names : off.list.map(c => c.name),
        existingCount: offlineCourtIndex ? offlineCourtIndex.nameCount : null,
        gender,
        generation: 1,
        hasRoot: roll.hasRoot,
        motherId: wife.id,
        motherName: wife.name,
        birthRank,
        branchNo: 0
      }),
      gender,
      // 桂冈亲生 = 第一代。第一代男女都算子孙（Y 染只排除「女儿的女儿」，§6.0）
      generation: 1,
      // 支脉房号 = 一代出生序（不分性别）；女儿占号但不立支脉
      branchNo: this.nextOffspringBranchNo(),
      lineage: 'y',
      fatherId: null,
      fatherName: this.name,
      motherId: wife.id,
      motherName: wife.name,
      motherRankAtBirth: wife.rank,
      birthTime: gameTime,
      // ⚠ 只存 id，不存对象引用 —— 存引用会让 JSON.stringify 把同一个子嗣
      //   序列化多份，deepMerge 还会把它们变成互不相干的两个副本
      ...withoutLegacyFateOf(roll)
    })
    /**
     * 自动洗命（2026-11-21 待办 #4）：**洗在 push / 索引 / 妻妾计数之前**，
     * 后面所有读取点（家族树、加成、topChildrenCount、流水）都直接拿到洗后值。
     * ⚠ 不在这里 saveData() —— 上层 `advanceInnerCourtDay` 统一落盘。
     * ⚠ 符不足就停，洗完仍是 4/5 灵根是**预期行为**（用户 2026-11-17 拍板）。
     */
    const wash = autoWash
      ? autoWashProfileOf({
          hasRoot: child.hasRoot,
          rootCount: child.rootCount,
          charms: this.fateCharms
        })
      : { washes: 0, charmsLeft: this.fateCharms, profile: null }
    if (wash.washes && wash.profile) {
      const p = wash.profile
      // 词条 v2（2026-12-23 拍板）：洗命**只洗灵根** —— 不改 `traits` / `traitSet`
      // B①（2026-12-26）：不再写 `fate`；旧档遗留的副本顺手删掉，避免与洗后的 fates[0] 不一致
      delete child.fate
      Object.assign(child, {
        rootCount: p.rootCount,
        roots: p.roots,
        quality: p.quality,
        fates: fateRefsOf(p.fates)
      })
      this.fateCharms = wash.charmsLeft
    }
    // 气运轮盘（2026-11-24）：**必须在 push 之前**判定 —— 口径是「这次出生之前」；
    // 自动洗命已跑完，成就读的是洗后的灵根 / 词条（`?.` 同上，兜断言 mock）
    this.noteOffspringBirthAchievements?.(child, gameTime)
    off.list.push(child)
    // P62 阶段 C：离线重放时新生要立刻进索引（人口 +1；有灵根进修士桶）
    noteOffspringBornInIndex(child)
    // 离线重放：不写 pendingBirthIds（诞生窗是给「玩家看着出生」的那一个准备的）
    if (!silent) off.pendingBirthIds.push(child.id)
    off.nextChildSeq += 1

    wife.childrenIds.push(child.id)
    // ⚠ pregnancyCount 在**受孕时**已 +1，这里不能重复加
    if (roll.hasRoot) wife.rootChildrenCount += 1
    // 自动洗命可能改了品质 ⇒ 必须读**洗后**的 child.quality
    if (child.quality === 'top') wife.topChildrenCount += 1

    wife.status = 'recovering'
    // 休养天数在**受孕时**就跟着孕期一起锁定了（奖励期 10 / 自然期按终身胎数 B 反推）。
    // 老档没有 `pregnancyRecoveryDays` → 按孕期长短判：≤120 天（老档 90 / 奖励期 90）
    // 一律按老口径 10 天恢复，自然期（250~310）按 30 天。**不要给老档一股脑 30 天。**
    // ⚠ 新档（2026-11-12 之后）受孕时一定写入了 B 反推值，不会走到这里。
    const lockedPregDays = Number(wife.pregnancyDays) || TUNING.pregnancy.days
    const recoveryDays =
      Number(wife.pregnancyRecoveryDays) ||
      (lockedPregDays <= 120 ? TUNING.pregnancy.legacyRecoveryDays : TUNING.pregnancy.recoveryDays)
    wife.statusEndTime = gameTime + recoveryDays * GAME_SECONDS_PER_DAY
    wife.pregnancyStartTime = null
    wife.pregnancyDays = null
    wife.pregnancyRecoveryDays = null
    wife.recoveryStartTime = gameTime
    // 产后恢复结束后从这一天重新起算经期周期
    wife.cycleStartTime = gameTime
    // 周报计数：诞下 + 其中有灵根 + 自动洗命（按事件时刻分周）
    this.recordCourtWeek(
      {
        births: 1,
        rootedBirths: roll.hasRoot ? 1 : 0,
        autoWashes: wash.washes,
        autoWashBirths: wash.washes ? 1 : 0
      },
      gameTime
    )

    const genderLabel = OFFSPRING_GENDER_META[child.gender]?.long || '子嗣'
    // 自动洗命的明细只在这里留痕：周报记张数，流水记「洗成了什么」
    const washText = wash.washes
      ? `（自动洗命 ×${wash.washes}：${rootCountName(roll.rootCount)} → ${rootCountName(child.rootCount)}）`
      : ''
    this.pushCourtLog(
      `${wife.name} 诞下${child.hasRoot ? `有灵根的${genderLabel} ${child.name}` : `${genderLabel} ${child.name}`}${washText}`
    )
  },

  /**
   * 给子嗣改名（诞生弹窗里用）。空名与重名会被拒绝，返回 { ok, message }。
   *
   * ⚠ 2026-11-19 起查重口径变了（《模块二》§7.5）：
   *   · **修士**：同代互斥（跨代辈分字不同，天然不重名）；
   *   · **凡人**：同房同代互斥（**跨房重名合法**；一代（祖房）不论存储房号，统一按祖房同代互斥。
   *     2026-12-26 起名字不再附房号标签）。
   *   旧口径「全族唯一」会拦掉凡人的合法重名，别再改回去。
   * ⚠ 名字上限 8 个字；输入框也做了 maxlength，这里是第二道。
   */
  renameOffspring(id, name) {
    const child = this.offspring?.list?.find(c => c.id === id)
    if (!child) return { ok: false, message: '子嗣不存在' }
    const trimmed = String(name || '').trim().slice(0, 8)
    if (!trimmed) return { ok: false, message: '名字不能为空' }
    if (child.name === trimmed) return { ok: true }
    const candidate = { ...child, name: trimmed }
    if (this.offspring.list.some(c => offspringNameConflictOf(candidate, c))) {
      return {
        ok: false,
        message: child.hasRoot
          ? `同一代已有子嗣叫「${trimmed}」`
          : `同一生母名下已有子嗣叫「${trimmed}」`
      }
    }
    child.name = trimmed
    this.saveData()
    return { ok: true }
  },

  /**
   * 词条 v2 · M3（2026-12-23）：从在世子嗣身上夺走一条二级词条（桂冈侧新乘区入口）。
   *
   * 规则（已拍板）：
   *   · 每子嗣 1 次（`child.traitsRobbed`），已陨落 / 已故不能夺，旧制 `t_*` 不可夺；
   *   · 全部二级可夺：有用 → 桂冈侧生效；凑数 → 只入「仅展示」区（无任何结算）；
   *   · 子嗣侧该条标 `robbed: true`，`target` 含 `child` 的加成当场失效（岗位已认 `robbed`）；
   *   · 无全局上限、同 id 可叠（累加进 raw 再按桂冈大境界走软上限）。
   *
   * @returns {{ ok:boolean, message:string, entry?:object }}
   */
  robTraitOf(childId, secondaryId) {
    const child = (this.offspring?.list || []).find(c => c.id === childId)
    const checked = validateRobTraitOf(child, secondaryId)
    if (!checked.ok) return { ok: false, message: checked.message }
    const record = buildRobbedTraitRecordOf({
      child,
      secondary: checked.secondary,
      robbedAt: this.gameDay
    })
    markSecondaryRobbedOf(child, secondaryId)
    if (!Array.isArray(this.practice.robbedTraits)) this.practice.robbedTraits = []
    this.practice.robbedTraits.push(record)
    this.pushCourtLog(`从 ${child.name} 身上夺走词条「${record.name}」`)
    this.saveData()
    return { ok: true, entry: record, message: `已从 ${child.name} 身上夺走「${record.name}」` }
  },

  /**
   * 词条 v2 · M3：读档归一化 `practice.robbedTraits`（老档缺字段已由 deepMerge 默认 `[]` 补上）。
   * 非数组 / 非法条目 / 缺 uid / 重复 uid 在此收敛；返回是否有改动（由 initializePlayer 决定落盘）。
   */
  normalizeRobbedTraitsOnLoad() {
    const p = this.practice
    if (!p) return false
    const current = Array.isArray(p.robbedTraits) ? p.robbedTraits : null
    const next = normalizeRobbedTraitsOf(p.robbedTraits)
    const same = !!current && current.length === next.length && current.every((t, i) => t === next[i])
    if (same) return false
    p.robbedTraits = next
    return true
  },

  /**
   * 洗命（P15.5(a)）：消耗 1 张洗命符，重抽**灵根数量 + 灵根属性 + 本命**。
   * 词条 v2（2026-12-23 拍板）：**只洗灵根、不洗词条** —— 子嗣原有 `traitSet` / 老档 `traits`
   * 原样保留（不重抽、不清空）。
   *
   * ⚠ **无灵根子嗣不能洗**（2026-10-18 用户拍板）—— `hasRoot` 不参与重抽，
   *   所以能洗的子嗣洗完后一定仍有灵根（数量至少 1）。
   * ⚠ 品质由灵根数量派生（P15.5(c)），这里改数量后同步写回 `quality` 即可。
   *
   * @returns {{ ok:boolean, message?:string, rootCount?:number, quality?:string, fates?:Array }}
   */
  rerollOffspringFortune(id) {
    const child = this.offspring?.list?.find(c => c.id === id)
    if (!child) return { ok: false, message: '子嗣不存在' }
    if (!child.hasRoot) return { ok: false, message: '无灵根子嗣不能洗命' }
    if ((Number(this.fateCharms) || 0) <= 0) return { ok: false, message: '洗命符不足' }

    // 与自动洗命共用同一次抽取（只含灵根档案，不含词条）
    const root = rollWashedProfileOf()
    const fates = root.fates || []

    child.rootCount = root.rootCount
    child.roots = root.roots
    child.quality = root.quality
    // B①（2026-12-26）：不再写兼容旧字段 `fate`；旧档遗留的副本顺手删掉
    // B②（2026-12-26）：落档只存底材 id 引用；返回值 `fates` 仍给解析后的快照供界面展示
    child.fates = fateRefsOf(fates)
    delete child.fate

    this.fateCharms -= 1
    this.pushCourtLog(
      `${child.name} 洗命：${rootCountName(root.rootCount)}，` +
        `本命 ${fates.map(fate => fate.name).join('、') || '—'}（词条不变）`
    )
    this.saveData()
    return { ok: true, rootCount: root.rootCount, quality: root.quality, fates }
  },

  /**
   * 秘境陨落：标记 fallen，**不删列表条目**（生母的 childrenIds 还要指着它）。
   * 展示/加成/出战候选由 `livingOffspring` 过滤。
   */
  markOffspringFallen(id, { atSeconds = null, floor = null, killerName = null, source = 'secretRealm' } = {}) {
    const child = this.offspring?.list?.find(c => c.id === id)
    if (!child || child.status === 'fallen' || child.status === 'passed_away') return null

    // 单人流水（§15.5.2）：`桂某某（练气三层 · 42 岁）陨落于秘境·难度三（落雁坡）
    // 第 35 层（寒渊冰窟），亡于「赤炎虎王」。` —— 难度名 / 层名 2026-11-07 B16 #4 加
    const age = Math.floor(offspringAgeYearsOf(child, Number(atSeconds) || this.clockGameTime) ?? 0)
    const level = Math.floor(Number(child.realmLevel) || 0)
    const realmLabel = level > 0 ? offspringRealmNameOf(level) : '凡人'
    const difficulty = Number(this.secretRealm?.run?.difficulty) || 1
    const floorText = floor ? ` 第 ${floor} 层（${floorBandNameOf(floor)}）` : ''
    const killerText = killerName ? `，亡于「${killerName}」` : ''
    // 2026-12-25（批次 26 段 3）：渡劫阵亡来源标「天劫」（不写成「秘境 · 难度」）
    const whereText =
      source === 'tribulation'
        ? '陨落于天劫'
        : `陨落于秘境·难度${cnNumeral(difficulty)}（${difficultyNameOf(difficulty)}）${floorText}`
    this.pushCourtLog(`${child.name}（${realmLabel} · ${age} 岁）${whereText}${killerText}。`)

    child.status = 'fallen'
    child.diedAtSeconds = atSeconds
    child.deathFloor = floor
    child.killerName = killerName || null
    // P62 阶段 C：离线秘境陨落同样要出索引（人口 −1）
    noteOffspringRemovedFromIndex(child)
    // 词条 v2（2026-12-23 拍板）：**陨落不返还词条**（桂冈只能从活着的子嗣身上抢）；
    // 修为返还由秘境结算那侧另记（`recordSecretRealmDeaths`）
    // 遗物退回背包（方案 A，2026-12-25）：陨落即回收，不留在死者身上
    const equipment = this.returnOffspringEquipmentOnDeath(child)
    if (equipment.length) this.pushCourtLog(`${child.name} 遗物 ${equipment.length} 件已归入背包。`)
    // B③（2026-12-26）：陨落后清掉配偶 / 词条 / 突破时间线 / roots / 装备槽（只留家族树骨架）
    clearDeceasedOffspringFieldsOf(child)
    this.saveData()
    // `traits` 恒 0：保留字段只为兼容旧调用方 / 英烈祠提示文案
    return { child, traits: 0, equipment }
  },

  /** 玩家确认诞生弹窗。队列清空后恢复时间（事件暂停持有者随之释放） */
  acknowledgeBirths(ids = []) {
    const set = new Set(ids)
    this.offspring.pendingBirthIds = this.offspring.pendingBirthIds.filter(id => !set.has(id))
    if (!this.offspring.pendingBirthIds.length) this.resumeClockFromEvent('birth')
    this.saveData()
  },

  /** 剩余天数（UI 用）。放在 action 里只是为了模板少 import 一个纯函数 */
  remainingDaysOf(statusEndTime) {
    return remainingDays(statusEndTime, this.clockGameTime)
  }
}
