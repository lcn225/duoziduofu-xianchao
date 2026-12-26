// 契合度数值断言 —— 直接跑纯函数，不用起游戏
//
//   npm run verify
//
// 断言表就是《同参系统》§3.1/§3.4 与「连乘契合度」的机器可读版。改 harmony.js /
// tiers.js / cultivationData.js / realm.js 的数值后跑一遍，能挡住「改了数值但没意识到门槛被改坏」。
//
// 三条**反向断言**证明门槛不是装饰：
//   · 开局 0.114 < 练气三层 0.15 —— 第一道门槛必须拦人（连乘化的核心意图）
//   · 吕氏破境 0.206 过 0.15，但过不了六层 0.26 —— 一次门槛只对应一次「换」
//   · 木属性灵地对桂冈匹配 0% → 保底 0.2 → 结丹 0.144 < 0.76
//
// P56-a（2026-10-31）：品阶分十六档、心法等级加成进契合度、已修心法取最高、
// 通用心法叠加上限、门槛 0.15/0.26/0.35/0.40/0.76、GateFit = SpeedFit。
// S3（2026-11-22）：新增段内小门槛 0.45/0.55/0.60（筑基 14/17/20）与 0.77/0.79/0.80（金丹 24/27/29）。

import {
  TUNING,
  calcHarmony,
  calcQiArtHarmony,
  calcSpiritLandHarmony,
  fateItemHarmonyOf,
  qiArtHarmonyOf,
  qiArtBaseFitOf,
  qiArtLevelBonusOf,
  qiArtPoolOf,
  bestQiArtOf,
  universalBonusOf,
  isUniversalArt,
  landFit,
  playerFates,
  playerElements,
  fateSpeedCoef,
  fitFactorOf,
  spiritPerSecondOf,
  qiArtLevelOf,
  qiArtCumulativeHoursOf,
  qiArtLevelCostOf,
  qiArtLevelProgressOf,
  qiArtLevelsFromHours,
  artCoverage
} from '../src/plugins/harmony.js'
// 2026-12-01 #20 ④⑤：主修满级 → 备选 → 丢弃 的熟练度路由（在线 / 离线共用）
import {
  maxPracticeSecondsOf,
  practiceRoomOf,
  routePracticeSecondsOf,
  hasUnassignedUniversalArtOf
} from '../src/plugins/practicePace.js'
// B7 标签引擎（2026-10-28）：同参契合 = 三层标签重合度
import {
  TAG_WEIGHTS,
  COMPANION_CAP,
  companionHarmonyOf,
  harmonyOfTags,
  bestHarmonyOf,
  topWordHits
} from '../src/plugins/tagHarmony.js'
import { ITEM_TAGS, TOP_RELATIONS } from '../src/plugins/itemTags.data.js'
import { ITEM_POOL, itemById } from '../src/plugins/items.js'
import { TUNING as SHOP_TUNING } from '../src/plugins/shop.js'
import {
  onDing,
  emitDing,
  clearDingListeners,
  formatDingText,
  // 2026-10-30 B1：横幅扩成通用出口（讣告 / 陨落）
  emitNotice,
  formatNoticeText,
  formatObituaryText,
  formatFallText,
  // 2026-11-22 S2：资源不足横幅（第 2 档 + 跳转）
  formatResourceText,
  materialGuideOf,
  RESOURCE_GUIDE,
  rollCallOf,
  // 2026-12-24 金丹点检：讣告合并窗口 / 合并文案
  flushPendingNotices,
  DING_MERGE_MS,
  OBITUARY_MERGE_MS
} from '../src/plugins/notice.js'
// 2026-10-30 A1-3：突破提示（第 3 档弹窗）的文案 / 合并 / 队列上限
import {
  BREAKTHROUGH_NOTICE_LIMIT,
  buildBreakthroughRecord,
  breakthroughChestTextOf,
  breakthroughRowsOf,
  breakthroughTitleOf,
  breakthroughLineOf,
  enqueueBreakthrough,
  formatAttrNumber,
  setBreakthroughSilent,
  isBreakthroughSilent,
  emitBreakthrough,
  onBreakthrough,
  clearBreakthroughListeners
} from '../src/plugins/breakthroughNotice.js'
import {
  buildInitialPractice,
  SPIRIT_LANDS,
  SPIRIT_LAND_MAP,
  FATE_ITEM_MAP,
  FATE_ITEMS,
  QI_ARTS,
  QI_ART_MAP,
  ART_GRADES,
  ART_FRAGMENT_NEEDED,
  ART_CATEGORIES,
  landOutput,
  fateItemViewOf
} from '../src/plugins/cultivationData.js'
// 非心法效果（《功法系统》§四/§五，P56-c 2026-11-01）
import {
  TUNING as EFFECT_TUNING,
  NON_ART_STATS,
  QUALITY_INDEX,
  artEffectScoreOf,
  artEffectCoefOf,
  artEffectMaxOf,
  artEffectValueOf,
  artEffectSoftCapOf,
  nonArtEffectPartsOf,
  nonArtRawEffectsOf,
  nonArtEffectsOf,
  vesselArtBonusMapOf,
  vesselArtBonusForTypeOf,
  artEffectDecayingOf,
  artEffectTextOf,
  statsOf
} from '../src/plugins/artEffects.js'
import { isTierAtLeast, LAND_OUTPUT } from '../src/plugins/tiers.js'
// 桂冈四属性（《装备系统》§十 /《数值真值表》§5.10，P36 第 2 步 2026-10-23）
import {
  SUB_LEVEL_MULTIPLIERS,
  realmPanelMultiplierOf,
  speedMultiplierOf,
  innateAttributesOf,
  playerPanel,
  bodyBonusOf
} from '../src/plugins/stats.js'
import {
  BREAKTHROUGH_THRESHOLDS,
  getBreakthroughRequirement,
  getRealmName,
  getBodyRealmName,
  getRealmLength,
  isAscendedLevelOf,
  realmTierOf,
  powerLevelOf,
  mapLegacyRealmLevel,
  innerRealms,
  outerRealms,
  baseExpOf
} from '../src/plugins/realm.js'
// 模块二（内宅 / 多子多福）。全部走注入的确定性 rng，不做统计断言。
import {
  TUNING as COURT,
  fatherCoefOf,
  rankName,
  promotedRankOf,
  energyMaxOf,
  pregnancyChanceOf,
  rollPregnancy,
  rootChanceOf,
  qualityOfRootCount,
  rootCountName,
  rollRootCount,
  rollRootElements,
  rollRootProfile,
  AUTO_WASH_MAX_ROOTS,
  shouldAutoWashOf,
  autoWashProfileOf,
  purifiedRootCount,
  rollOffspring,
  rollTraitList,
  specialtyCoefOf,
  specialtyCoefForType,
  specialtyOf,
  traitArtOf,
  traitArtSumOf,
  familyJobBonusOf,
  offspringBonusOf,
  sumChildrenBonus,
  rawChildrenBonus,
  applyBonusSoftCap,
  cnNumeral,
  gameDayOf,
  hourOfDay,
  remainingDays,
  offspringAgeOf,
  formatOffspringAge,
  normalizePregnancy,
  // ---------- 2026-10-19 孕期随机 / 经期 / 妻妾生命周期 ----------
  rollPregnancyDays,
  rollWifeCycle,
  rollEntryAge,
  fertilityCoefOf,
  // ---------- 2026-11-10 B17-a 孕产与生育模型 ----------
  naturalChanceOf,
  recoveryDaysOf,
  fertilityWindowOf,
  fertilityTierOfRank,
  rankLifespanOf,
  wifeFertilityWindowOf,
  pregnancyIntervalTextOf,
  spouseAgeYearsOf,
  legacySpouseBirthTimeOf,
  wifeAgeYearsOf,
  wifeLifeStageOf,
  wifeDaysPerYearOf,
  wifeLifespanOf,
  wifeLifespanBaseOf,
  wifeIsCultivatorOf,
  isAliveWife,
  wifeCycleStateOf,
  isWifeInPeriod,
  legacyWifeProfile,
  normalizeWifeOnLoad,
  stableUnit,
  GAME_SECONDS_PER_DAY,
  // ---------- 2026-10-29 P55-a 仙龄刻度（365 天/岁，练气期 1:1）----------
  AGE_SCALE_VERSION,
  ageScaleFromPerYearOf,
  rebaseBirthTimeOf,
  // ---------- P14 成长 / 繁育 ----------
  offspringGrowthOf,
  formatOffspringGrowth,
  canWorkOf,
  canFightOf,
  canMarryOf,
  generateSpouse,
  generateMaiden,
  legacySpouseRootCount,
  spouseChanceOf,
  rollSpousePregnancy,
  coupleHasRoomOf,
  wifeHasRoomOf,
  isRetiredWifeOf,
  // ---------- 内宅周报（2026-11-08）----------
  COURT_WEEK_DAYS,
  courtWeekOf,
  emptyCourtWeekStats,
  hasCourtWeekActivityOf,
  unionWifeIdsOf,
  courtWeekReportTextOf,
  courtWeekOtherTextOf,
  populationCapReached,
  populationCapOf,
  householdCapOf,
  AUTO_RULES,
  sortWivesByRule,
  pickAutoWives,
  // ---------- B6 侍妾月饷（2026-11-14）----------
  stipendRowOf,
  stipendAmountOf,
  stipendMonthsCostOf,
  planWifeStipendsOf,
  stipendOwedOf,
  // ---------- P17 本命品阶上限 / 老档补齐 ----------
  fateTierCapOf,
  legacyFatesOf,
  // ---------- 2026-10-20 子嗣修炼 / 家族工作 ----------
  offspringRealmNameOf,
  offspringCultivationGainOf,
  offspringCompanionFitOf,
  offspringLevelCostOf,
  canCultivateOf,
  advanceCultivationOf,
  // ---------- B14-c #6 修炼位（2026-11-04）----------
  cultivationSlotsOf,
  compareCultivationPriorityOf,
  pickCultivatorIdsOf,
  // ---------- B14-c #7 传功阁（2026-11-05）----------
  libraryArtScoreOf,
  libraryArtCoefOf,
  libraryLevelMultOf,
  offspringLibraryCoefOf,
  libraryArtPoolOf,
  pickArtForChildOf,
  legacyCultivationLevelOf,
  canDoFamilyJobOf,
  pendingJobOffspringOf,
  AUTO_FAMILY_JOB_MANOR_LEVEL,
  autoFamilyJobUnlockedOf,
  assignFamilyJobsOf,
  familyJobById,
  familyJobOutputOf,
  familyJobBlockOutputOf,
  FAMILY_JOBS,
  EXPEDITION_MODES,
  // ---------- 2026-10-30 B1 子嗣寿命 / 陨落返还 ----------
  lifespanJitterOf,
  offspringLifespanOf,
  offspringAgeYearsOf,
  isAliveOffspringOf,
  isOffspringLifespanOverOf,
  isOffspringLifespanWarningOf,
  offspringTraitBonusOf,
  traitEffectOf,
  traitEffectSumOf,
  offspringBreakthroughAgesOf,
  formatOffspringObituaryOf,
  // ---------- P62 阶段 C 离线活跃索引（2026-11-13）----------
  buildOffspringIndexOf,
  blockWorkDaysOf,
  offspringDeathSecondsOf,
  offspringLifespanWarnSecondsOf,
  offspringMarryReadySecondsOf
} from '../src/plugins/innerCourt.js'
import {
  FATE_POOL,
  TRAIT_POOL,
  MORTAL_TRAIT_POOL,
  SPECIALTY_POOL,
  FLAVOR_TRAITS,
  TRAIT_CATALOG,
  PRESET_WIVES,
  ORIGINAL_WIFE_NAMES,
  buildInitialInnerCourt,
  buildInitialOffspring
} from '../src/plugins/innerCourtData.js'
import { ELEMENTS } from '../src/plugins/wuxing.js'
// 子嗣历练（《探索系统》§七，2026-10-20）
import {
  expeditionModeOf,
  expeditionExploreShareOf,
  canExpeditionOf,
  expeditionMapOf,
  pickExpeditionChildren,
  resolveOffspringExpeditionDay
} from '../src/plugins/offspringExpedition.js'
import {
  locations,
  childEventWeightTable,
  CHILD_CATEGORY_WEIGHTS,
  CHILD_CATEGORY_ORDER
} from '../src/plugins/locations.js'
// 家族树 v2（《模块二》§15.6.1，P28.6 2026-10-23）
import {
  buildFamilyTree,
  flattenFamilyTree,
  familyTreeToExport,
  generationLabelOf
} from '../src/plugins/familyTree.js'

let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const close = (a, b, eps = 1e-6) => Math.abs(a - b) < eps

const check = (label, actual, expected, detail = '') => {
  if (FILTER && !label.toLowerCase().includes(FILTER)) {
    skipped += 1
    return true
  }
  labels.push(label)
  if (LIST) return true
  const ok =
    typeof expected === 'number' && typeof actual === 'number'
      ? close(actual, expected)
      : actual === expected
  if (!ok) failures++
  results.push({ ok, label, actual, expected, detail })
  return ok
}

const pct = v => (typeof v === 'number' ? `${(v * 100).toFixed(2)}%` : String(v))
/** 连乘综合契合度 */
const mul = (a, f, l) => a * f * l

// ---------- 素材 ----------

const base = buildInitialPractice()
/** 练气篇（maxLevel 10）练满所需的游戏秒：1.5 递增曲线累计 10 层 */
const T1_MAX_HOURS = qiArtCumulativeHoursOf(10)
const HOURS_T1_MAX = T1_MAX_HOURS * 3600
const MAX_ENTRY = { practiceSeconds: HOURS_T1_MAX }
// ---------- 功法库 91 本（2026-10-31 落盘；2026-12-26 快办批-2 补御兽诀）----------
check('功法库 = 91 本', QI_ARTS.length, 91)
check('功法 id 唯一', new Set(QI_ARTS.map(a => a.id)).size, 91)
check(
  '四阶分布 26 / 28 / 22 / 15',
  [1, 2, 3, 4].map(t => QI_ARTS.filter(a => a.tier === t).length).join('/'),
  '26/28/22/15'
)
check('每本 grade 都在十六档表里', QI_ARTS.every(a => !!ART_GRADES[a.grade]), true)
check(
  '每本正文 20~90 字',
  QI_ARTS.every(a => {
    const n = (a.description || '').length
    return n >= 20 && n <= 90
  }),
  true
)
check('五大类都非空', ART_CATEGORIES.every(c => QI_ARTS.some(a => a.category === c)), true)
check('残页张数按阶 10/15/20/25', [1, 2, 3, 4].map(t => ART_FRAGMENT_NEEDED[t]).join('/'), '10/15/20/25')
check('御器诀已从功法库删除', QI_ART_MAP.vessel_jue, undefined)
check('通用心法覆盖率 = 100%', artCoverage(QI_ART_MAP.huangting_jing, ['beast', 'vessel']), 1)

/** 功法层数：100 × 1.5^(层−1) 递增曲线（2026-11-02 B15-a） */
const T2_MAX_HOURS = qiArtCumulativeHoursOf(15)
const T3_MAX_HOURS = qiArtCumulativeHoursOf(20)
const LEVEL_ENTRY = { practiceSeconds: qiArtCumulativeHoursOf(21) * 3600 }

/** 切换主修功法（时长不动 —— 开局那几本的时长都是 0，靠 active 进池） */
const activeArt = (practice, id) => ({ ...practice, qiArts: { ...practice.qiArts, active: id } })

/**
 * 单本功法的契合（品阶分 + 覆盖率 + 等级加成；不要求它已解锁、已进池）。
 * 门槛与速度**同一口径**（P56-a 合并）。
 */
const artFit = (id, hours = 0) =>
  qiArtHarmonyOf(QI_ART_MAP[id], { practiceSeconds: hours * 3600 }, base)

/** 金丹级完全匹配直接用真数据：同源归一真经（兽+器，覆盖率 2/2） */
const coreArtHarmony = () => artFit('beast_vessel_core')

// ---------- 0. 基础事实 ----------

check('玩家灵气 = 兽 + 器', JSON.stringify(playerElements(base)), JSON.stringify(['beast', 'vessel']))
check('本命数量系数 = 0.8（双本命双灵根）', fateSpeedCoef(base), 0.8)
check('桂冈两个本命都是三阶', playerFates(base).every(f => f.tier === '3'), true)
check('开局灵地 = 快子峰顶木屋', base.spiritLand.current, 'kuaizi_hut')
check('快子峰基础产出 = 1.5', landOutput(SPIRIT_LAND_MAP.kuaizi_hut), 1.5)

// ---------- 0·灵地：12 块 / 5 阶（P56-b，2026-11-01）----------
check('★灵地共 12 块', SPIRIT_LANDS.length, 12)
check('★灵地阶只有 1~5', [...new Set(SPIRIT_LANDS.map(l => l.tier))].sort().join(','), '1,2,3,4,5')
check(
  '★各阶块数 3/3/2/2/2',
  [1, 2, 3, 4, 5].map(t => SPIRIT_LANDS.filter(l => l.tier === String(t)).length).join('/'),
  '3/3/2/2/2'
)
check(
  '★开局赠送 3 块一阶地',
  SPIRIT_LANDS.filter(l => l.unlockAtStart).map(l => l.id).join(','),
  'feiying_village,kuaizi_hut,xiaojiashan_waist'
)
check(
  '★桂冈 5 阶路线（木屋→兽栏→谷心→秘库）契合均 1.0',
  ['kuaizi_hut', 'wanshou_valley', 'wanshou_valley_core', 'feiying_secret']
    .map(id => calcSpiritLandHarmony({ ...base, spiritLand: { ...base.spiritLand, current: id } }))
    .join('/'),
  '1/1/1/1'
)
// 2026-12-17 批次22「换地图」：契合恒 1.0 —— 不匹配地、保底地、空灵地都=1.0
check(
  '★契合恒 1.0：12 块灵地（含不匹配地）全部 1.0',
  SPIRIT_LANDS.every(l => calcSpiritLandHarmony({ ...base, spiritLand: { ...base.spiritLand, current: l.id } }) === 1),
  true
)
check('★契合恒 1.0：空灵地（无 current）也=1.0', calcSpiritLandHarmony({ spiritLand: {} }), 1)
check(
  '★金丹门槛可达：存在三阶兽器地（妖兽地界兽栏）',
  SPIRIT_LANDS.some(l => l.tier === '3' && l.elements.beast > 0 && l.elements.vessel > 0),
  true
)

// ---------- 0a. 十六档品阶分 + 心法等级加成（P56-a，2026-10-31）----------
// 真源《功法系统》§1.3 / §8.1 #1：T1 0.20/0.21/0.22/0.23 · T2 0.25/0.26/0.28/0.29
//                            T3 0.32/0.34/0.36/0.38 · T4 0.42/0.44/0.47/0.50
const GRADE_SCORE = TUNING.qiArt.gradeScore
check('★品阶分·一阶 0.20/0.21/0.22/0.23', [GRADE_SCORE.qi_low, GRADE_SCORE.qi_mid, GRADE_SCORE.qi_high, GRADE_SCORE.qi_peak].join('/'), '0.2/0.21/0.22/0.23')
check('★品阶分·二阶 0.25/0.26/0.28/0.29', [GRADE_SCORE.foundation_low, GRADE_SCORE.foundation_mid, GRADE_SCORE.foundation_high, GRADE_SCORE.foundation_peak].join('/'), '0.25/0.26/0.28/0.29')
check('★品阶分·三阶 0.32/0.34/0.36/0.38', [GRADE_SCORE.core_low, GRADE_SCORE.core_mid, GRADE_SCORE.core_high, GRADE_SCORE.core_peak].join('/'), '0.32/0.34/0.36/0.38')
check('★品阶分·四阶 0.42/0.44/0.47/0.50', [GRADE_SCORE.nascent_low, GRADE_SCORE.nascent_mid, GRADE_SCORE.nascent_high, GRADE_SCORE.nascent_peak].join('/'), '0.42/0.44/0.47/0.5')
check(
  '★同阶 peak > high > mid > low 严格成立',
  Object.keys(ART_GRADES).every((grade, i, all) => {
    if (i % 4 !== 3) return true
    const [low, mid, high, peak] = all.slice(i - 3, i + 1).map(g => GRADE_SCORE[g])
    return peak > high && high > mid && mid > low
  }),
  true
)
check('★二阶下品 0.25 > 一阶极品 0.23（边界不乱）', GRADE_SCORE.foundation_low > GRADE_SCORE.qi_peak, true)
check('★十六档表 = 16 项（旧三档已删）', Object.keys(GRADE_SCORE).length, 16)
check('★三档兼容层 legacyGradeOf 已删除', typeof TUNING.qiArt.gradeScore.qi, 'undefined')

// 功法升级曲线（2026-11-02 B15-a）：100 × 1.5^(层−1)，取代旧的固定 100h/层
check('★功法曲线·第 1 层成本 = 100h', qiArtLevelCostOf(1), 100)
check('★功法曲线·第 2 层成本 = 150h', qiArtLevelCostOf(2), 150)
check('★功法曲线·累计 2 层 = 100h', qiArtCumulativeHoursOf(2), 100)
check('★功法曲线·累计 3 层 = 250h', qiArtCumulativeHoursOf(3), 250)
check('★功法曲线·累计 10 层 = 7,488.67h', qiArtCumulativeHoursOf(10), 7488.671875)
check('★功法曲线·反推 0h = 1 层', qiArtLevelsFromHours(0), 1)
check('★功法曲线·反推 100h = 2 层', qiArtLevelsFromHours(100), 2)
check('★功法曲线·反推 250h = 3 层', qiArtLevelsFromHours(250), 3)
check('★功法曲线·连续进度 0h = 0（调试达成率不能兜底成 1）', qiArtLevelProgressOf(0), 0)

// 心法等级加成：L = 0.0025 × (等级 − 1)，等级 1 = 0，上限 = maxLevel
check('等级加成 @0 小时（1 级）= 0', qiArtLevelBonusOf(QI_ART_MAP.gui_blood, { practiceSeconds: 0 }), 0)
check('等级加成 @100 小时（2 级）= 0.0025', qiArtLevelBonusOf(QI_ART_MAP.gui_blood, { practiceSeconds: 100 * 3600 }), 0.0025)
check('★等级加成·练气篇满级（10 级）= +0.0225', qiArtLevelBonusOf(QI_ART_MAP.gui_blood, { practiceSeconds: T1_MAX_HOURS * 3600 }), 0.0225)
check('★等级加成·筑基满级（15 级）= +0.035', qiArtLevelBonusOf(QI_ART_MAP.beast_vessel_found, { practiceSeconds: T2_MAX_HOURS * 3600 }), 0.035)
check('★等级加成·金丹满级（20 级）= +0.0475', qiArtLevelBonusOf(QI_ART_MAP.beast_vessel_core, { practiceSeconds: T3_MAX_HOURS * 3600 }), 0.0475)
check('功法层数 @累计 21 层小时 = 21 → 钳制到 20', qiArtLevelOf(LEVEL_ENTRY, QI_ART_MAP.yuan_ming), 20)
check('功法层数 @0 小时 = 1', qiArtLevelOf({ practiceSeconds: 0 }, QI_ART_MAP.gui_blood), 1)
check('★等级加成参与契合：桂氏满级 = 0.21 + 0.0225', artFit('gui_blood', T1_MAX_HOURS), 0.2325)
check('★吕氏 baseFit 照吃等级加成：0.38 + 0.0225', artFit('lv_sequential', T1_MAX_HOURS), 0.4025)

// ---------- 0b. 标签权重、关系方向与灵地保底 ----------

check('标签权重·顶层 = 1.0', TAG_WEIGHTS.top, 1.0)
check('标签权重·中层 = 0.4', TAG_WEIGHTS.mid, 0.4)
check('标签权重·底层 = 0.25', TAG_WEIGHTS.base, 0.25)
check('非原物封顶 = 0.95', COMPANION_CAP, 0.95)
check('★六档枚举已删除（TUNING 里没有 fateItem）', 'fateItem' in TUNING, false)
// 批次22：保底常量与 landFit 保留为废弃口径（只为外部兼容），实际契合恒 1.0
check('灵地保底常量保留 = 0.2（废弃口径，不再参与计算）', TUNING.spiritLand.minFit, 0.2)

// 标签数据本身：498 件三层齐全，三阶以上必须有顶层（《同参标签契合度》§2.1）
const TAG_IDS = Object.keys(ITEM_TAGS)
check('标签表覆盖 498 件', TAG_IDS.length, 498)
check(
  '★498 件都有中层与底层',
  TAG_IDS.every(id => ITEM_TAGS[id].mid.length > 0 && ITEM_TAGS[id].base.length > 0),
  true
)
check(
  '★三阶以上必须 ≥1 个顶层标签',
  ITEM_POOL.filter(item => item.tier >= 3).every(item => (ITEM_TAGS[item.id]?.top || []).length > 0),
  true
)
check(
  '★物品池每一件都有标签（缺一件就是契合度静默归零）',
  ITEM_POOL.every(item => ITEM_TAGS[item.id]),
  true
)
const REL_KEYS = Object.keys(TOP_RELATIONS)
check('关系表 77 键，_meta 不算键', REL_KEYS.length, 77)
check('关系表没有 _meta 混进来', REL_KEYS.includes('_meta'), false)

// 公式：Σ(交集权重) / Σ(本命权重)。算例取《装备词条表》§8（54.1%）
check(
  '★本命【饕餮纹暗金镶青金石玉牌】总权重 = 3.05',
  harmonyOfTags(ITEM_TAGS.taotie_jade, ITEM_TAGS.taotie_jade).total,
  3.05
)
check(
  '★同参【饕餮纹风磨铜镶青金石玉盾】对玉牌 = 54.1%',
  companionHarmonyOf('taotie_shield', 'taotie_jade').fit,
  1.65 / 3.05
)
check('同一件物品 = 1.0', companionHarmonyOf('taotie_jade', 'taotie_jade').fit, 1)
check(
  '★非原物封顶 0.95（标签完全相同但不是同一件）',
  companionHarmonyOf({ id: 'copy', tags: ITEM_TAGS.taotie_jade }, 'taotie_jade').fit,
  0.95
)
check('★完全不重合 = 0，不再有 0.1 底分', companionHarmonyOf('cao_huichun_1', 'dao_back_boar').fit, 0)
check('没打标的 id 按 0 处理（不抛错）', companionHarmonyOf('不存在的物品', 'dao_back_boar').fit, 0)
check(
  '多本命取最高的那个（盾 54.1% 对玉牌 > 37.7% 对猪）',
  bestHarmonyOf('taotie_shield', playerFates(base)),
  1.65 / 3.05
)

// ---------- id 对记忆（P62 阶段 K，2026-11-15）----------
// 记忆只准加速，不准改答案：命中值与 harmonyOfTags 直算逐位相同，
// 自定义 tags 不能污染同一个 id 的按表查询，参数顺序也不能串格。
const memoHitA = companionHarmonyOf('taotie_shield', 'taotie_jade')
const memoHitB = companionHarmonyOf('taotie_shield', 'taotie_jade')
check('★记忆：同一对第二次返回同一个对象（命中）', memoHitA === memoHitB, true)
check(
  '记忆：命中值 = harmonyOfTags 直算',
  memoHitB.fit,
  Math.min(harmonyOfTags(ITEM_TAGS.taotie_shield, ITEM_TAGS.taotie_jade).fit, COMPANION_CAP)
)
check(
  '★记忆：参数顺序不串格（反向按直算）',
  companionHarmonyOf('taotie_jade', 'taotie_shield').fit,
  Math.min(harmonyOfTags(ITEM_TAGS.taotie_jade, ITEM_TAGS.taotie_shield).fit, COMPANION_CAP)
)
check(
  '★记忆：自定义 tags 不污染同 id 的按表查询',
  companionHarmonyOf({ id: 'copy_memo', tags: ITEM_TAGS.taotie_jade }, 'taotie_jade').fit === 0.95 &&
    companionHarmonyOf('copy_memo', 'taotie_jade').fit === 0,
  true
)

// 关系表方向：A → B = 同参带 A 命中本命 B，**不是反过来**（交付包审计第 6 条）
const REL_FWD = { 趋吉避凶: { derives: [], implies: ['避死延生'] } }
const REL_ITEM = { top: ['趋吉避凶'], mid: [], base: [] }
const REL_MASTER = { top: ['避死延生'], mid: [], base: [] }
const relFwd = harmonyOfTags(REL_ITEM, REL_MASTER, REL_FWD)
const relBack = harmonyOfTags(REL_MASTER, REL_ITEM, REL_FWD)
check('★关系正向：同参 趋吉避凶 命中本命 避死延生', relFwd.fit, 1)
check('★关系反向：同参 避死延生 撞不上本命 趋吉避凶', relBack.fit, 0)
check('关系命中按本命词全权重 1.0', relFwd.hit, 1)

// 只走一跳：A → B、B → C 不推出 A → C
const REL_CHAIN = { A: { derives: ['B'], implies: [] }, B: { derives: ['C'], implies: [] } }
check(
  '★关系只走一跳（不传递）',
  harmonyOfTags({ top: ['A'], mid: [], base: [] }, { top: ['C'], mid: [], base: [] }, REL_CHAIN).fit,
  0
)
// 同一本命词只计一次：同参一个「坚固」能覆盖本命「不灭 + 不动」两个词，各计一次、不叠加
check(
  '同参一个词覆盖本命两个衍生词 → 2.0 / 2.0',
  harmonyOfTags({ top: ['坚固'], mid: [], base: [] }, { top: ['不灭', '不动'], mid: [], base: [] }, TOP_RELATIONS).fit,
  1
)
// 中层/底层只认字面交集，不查关系表
check(
  '中层字面撞不上就是 0（同 category 不再送分）',
  harmonyOfTags({ top: [], mid: ['猪'], base: [] }, { top: [], mid: ['狐'], base: [] }).fit,
  0
)
check(
  '中层命中 1 个 = 0.4 / 0.8',
  harmonyOfTags({ top: [], mid: ['猪'], base: [] }, { top: [], mid: ['猪', '狐'], base: [] }).fit,
  0.5
)
check('topWordHits 字面相同', topWordHits('坚固', '坚固'), true)
check('topWordHits 无关系词返回 false', topWordHits('坚固', '月华'), false)

// ---------- 1. 开局（全链路，真实初始存档）----------

const open = calcHarmony(base)
check('开局·功法契合（桂氏练气篇 qi_mid 0.21，0 时长）', open.qiArt, 0.21)
check('开局·同参契合（饕餮纹盾 vs 玉牌 = 1.65/3.05）', open.fateItem, 1.65 / 3.05)
check('开局·灵地契合恒 1.0（批次22，快子峰）', open.spiritLand, 1.0)
check('开局·综合契合度 = 0.21 × 0.541（二维，灵地退化）', open.total, 0.21 * (1.65 / 3.05))
check('开局·综合 = 二维连乘（功法×同参）', open.total, open.qiArt * open.fateItem)
check('★旧权重表已随连乘重构删除', 'weights' in open, false)
check('开局·本命已不是契合度维度', 'destiny' in open, false)
// 2026-10-28 B7：开局五件的 affinity 硬编删除，全部按标签现算
check(
  '★开局五件同参全按标签算：猪妖 62.3% > 盾 54.1% > 刺 37.7% > 剑/藤盾 8.2%',
  companionHarmonyOf(FATE_ITEM_MAP.wu_li_zhu_yao, 'dao_back_boar').fit === 1.65 / 2.65 &&
    companionHarmonyOf(FATE_ITEM_MAP.taotie_shield, 'taotie_jade').fit === 1.65 / 3.05 &&
    companionHarmonyOf(FATE_ITEM_MAP.jinggang_ci, 'dao_back_boar').fit === 1 / 2.65 &&
    ['qingyu_sword', 'lingteng_shield'].every(
      id => companionHarmonyOf(FATE_ITEM_MAP[id], 'taotie_jade').fit === 0.25 / 3.05
    ),
  true
)
check('同参·猪妖本命同族（乌鬣猪 T2）= 62.3%', fateItemHarmonyOf(fateItemViewOf('boar_2'), base), 1.65 / 2.65)
check('同参·赤炎狐（同为灵兽但一个字都不撞）= 9.4%', fateItemHarmonyOf(fateItemViewOf('marten_2'), base), 0.25 / 2.65)
check('同参·回春草对兽/器本命 = 0（不再有 0.1 底分）', fateItemHarmonyOf(fateItemViewOf('cao_huichun_1'), base), 0)
check('  开局默认主同参仍是盾（54.1%）', base.fateItems.active, 'taotie_shield')
check(
  '  换猪妖 → 0.21 × 0.623 = 0.131，仍过不了三层',
  mul(0.21, 1.65 / 2.65, 1.0) < getBreakthroughRequirement(3),
  true
)
check('  换青玉剑 → 0.21 × 0.082 = 0.017', mul(0.21, 0.25 / 3.05, 1.0), 0.21 * (0.25 / 3.05))

const fit0 = fitFactorOf(open.total)
check('开局·契合度项 (0.98 + 0.114×0.32)', fit0, 0.98 + open.total * 0.32)
// 开局无子嗣 —— childrenBonus 不传，走 spiritPerSecondOf 的默认 0。
const sps0 = spiritPerSecondOf({
  landOutput: landOutput(SPIRIT_LAND_MAP.kuaizi_hut),
  fitFactor: fit0,
  spiritRate: 1,
  fateCoef: fateSpeedCoef(base),
  bandwidth: TUNING.bandwidth
})
// ⚠ 单位是**灵力/游戏小时**，末尾乘门控补偿。
//   1.5（快子峰产出）× 1.0146（契合度项）× 0.8（双本命系数）≈ 1.2175。
//   同参从硬编 0.4 变成标签 0.541 后，开局综合 0.08 → 0.114（P56-a 起桂氏 qi_mid 0.21）
//   —— 契合度是门票不是收益引擎，这正是速度带宽收窄（0.98~1.30）的目的。
check(
  '开局·灵力/游戏小时',
  sps0,
  1.5 * fit0 * 0.8 * TUNING.practiceGateCompensation,
  `${sps0.toFixed(4)}（1.5 × ${fit0.toFixed(4)} × 0.8 × ${TUNING.practiceGateCompensation} 补偿）`
)
check('★补偿系数 = 门控 2.4 × 时钟 4', TUNING.practiceGateCompensation, 2.4 * 4)

// 速度项重标定：与旧加权制在各阶段的因子对齐（偏差 ≤3%）
const SPEED_CURVE = [
  [0.08, 1.0015], // 开局（旧综合 0.5025）
  [0.24, 1.0855], // 同系列同参（旧综合 0.6425）
  [0.56, 1.1305], // 筑基配置（旧综合 0.7175）
  [0.8, 1.21], // 结丹配置（旧综合 0.85）
  [1.0, 1.3] // 满配
]
check(
  '★速度项按旧曲线重标定（各阶段偏差 ≤3%）',
  SPEED_CURVE.every(([fit, oldFactor]) => Math.abs(fitFactorOf(fit) / oldFactor - 1) <= 0.03),
  true,
  SPEED_CURVE.map(([fit, oldFactor]) => `${fit}:${fitFactorOf(fit).toFixed(4)}/${oldFactor}`).join(' ')
)

// ---------- 2. 连乘门槛表 + 吕氏破境（原著路线）----------

check('★门槛·练气三层 = 0.15（P56-a 重算后不动）', BREAKTHROUGH_THRESHOLDS[3], 0.15)
check('★门槛·练气六层 = 0.26（P56-a 从 0.24 抬：满级吕氏 0.251 会顶掉换书）', BREAKTHROUGH_THRESHOLDS[6], 0.26)
check('★门槛·练气九层 = 0.35（B7 从 0.40 下调：练气段同参上限只有 0.623）', BREAKTHROUGH_THRESHOLDS[9], 0.35)
check('★门槛·筑基一层 = 0.40（B7 从 0.55 下调）', BREAKTHROUGH_THRESHOLDS[11], 0.4)
check('★门槛·金丹一层 = 0.76（完美同参 0.95 封顶，0.80 × 0.95）', BREAKTHROUGH_THRESHOLDS[21], 0.76)
// S3（2026-11-22 用户拍板）：段内小门槛，数值口径见 realm.js 头注
check('★门槛·筑基四层 = 0.45（14）', BREAKTHROUGH_THRESHOLDS[14], 0.45)
check('★门槛·筑基七层 = 0.55（17）', BREAKTHROUGH_THRESHOLDS[17], 0.55)
check('★门槛·筑基十层 = 0.60（20）', BREAKTHROUGH_THRESHOLDS[20], 0.6)
check('★门槛·金丹四层 = 0.77（24）', BREAKTHROUGH_THRESHOLDS[24], 0.77)
check('★门槛·金丹七层 = 0.79（27）', BREAKTHROUGH_THRESHOLDS[27], 0.79)
check('★门槛·金丹九层 = 0.80（29；0.8475 上限内）', BREAKTHROUGH_THRESHOLDS[29], 0.8)
check('★门槛表已废弃旧加权值（三层仍是 0.15，不是 0.55）', getBreakthroughRequirement(3), 0.15)
check('★门槛严格递增', [3, 6, 9, 11, 14, 17, 20, 21, 24, 27, 29].every((lv, i, all) => i === 0 || BREAKTHROUGH_THRESHOLDS[lv] > BREAKTHROUGH_THRESHOLDS[all[i - 1]]), true)

// ---------- 2a. 心法池：已练过 + 当前主修（P56-a 的核心规则）----------
//
// 开局三本（桂氏 0.21 / 吕氏 0.38 / 元氏 0.38）都已在手，但**只有主修那本进池**，
// 否则开局直接 0.206，练气三层白送 —— 这是「取最高」最容易踩的坑。
check('★开局池里只有主修那本（未练过的吕氏/元氏不进池）', qiArtPoolOf(base).map(x => x.id).join('/'), 'gui_blood')
const learnedGui = { ...base, qiArts: { ...base.qiArts, known: { ...base.qiArts.known, gui_blood: { practiceSeconds: 3600 } } } }
check(
  '★练过就进池：桂氏练过 → 池 = 桂氏 + 主修（同一本）',
  qiArtPoolOf(learnedGui).map(x => x.id).join('/'),
  'gui_blood'
)
const switchToLv = activeArt(learnedGui, 'lv_sequential')
check('★换主修到吕氏 → 池 = 桂氏（已练）+ 吕氏（主修）', qiArtPoolOf(switchToLv).map(x => x.id).sort().join('/'), 'gui_blood/lv_sequential')
check('★池里取最高 → 吕氏 0.38 生效', bestQiArtOf(switchToLv).id, 'lv_sequential')
check('★取最高 = max(桂氏 0.21, 吕氏 0.38)', calcQiArtHarmony(switchToLv), 0.38)
check('★主修只改「哪本在涨层数」，不再是契合度本身', calcQiArtHarmony(learnedGui), 0.21)

// 非心法不进池（效果走 P56-c 的叠加 + 软上限，不进契合度）
const withSpell = {
  ...base,
  qiArts: { ...base.qiArts, known: { ...base.qiArts.known, suichen_ji: { practiceSeconds: 3600 } } }
}
check('★非心法练过也不进池', qiArtPoolOf(withSpell).every(x => x.art.category === '心法'), true)
check('★非心法不影响契合度', calcQiArtHarmony(withSpell), 0.21)

// ---------- 2b. 通用心法：不进取最高、只加全局、封顶 +0.05 ----------
// 黄庭经 = T1 通用（0.23 + 覆盖率 0.4 本该 0.63），但只按 0.01 × 阶 × 等级/maxLevel 加。
const withUniversal = hours => ({
  ...base,
  qiArts: {
    active: 'huangting_jing',
    known: { ...base.qiArts.known, huangting_jing: { practiceSeconds: hours * 3600 } }
  }
})
check('★通用心法不进「取最高」候选', bestQiArtOf(withUniversal(900)).id, null)
check('★通用心法满级（T1）= +0.01', universalBonusOf(QI_ART_MAP.huangting_jing, { practiceSeconds: T1_MAX_HOURS * 3600 }), 0.01)
check('★通用心法满级（T3）= +0.03', universalBonusOf(QI_ART_MAP.tongming_jing, { practiceSeconds: T3_MAX_HOURS * 3600 }), 0.03)
check(
  '★两本通用叠满 = +0.04（封顶线内）',
  calcQiArtHarmony({
    ...base,
    qiArts: {
      active: 'huangting_jing',
      known: {
        ...base.qiArts.known,
        huangting_jing: { practiceSeconds: T1_MAX_HOURS * 3600 },
        tongming_jing: { practiceSeconds: T3_MAX_HOURS * 3600 }
      }
    }
  }),
  0.04
)
check('★通用加成封顶 +0.05（TUNING）', TUNING.qiArt.universalCap, 0.05)
check('通用判定只看 universal 标记', isUniversalArt(QI_ART_MAP.huangting_jing) && !isUniversalArt(QI_ART_MAP.gui_blood), true)

// ---------- 2c. 备选功法路由（2026-12-01 #20 ④⑤）----------
// 规则：主修满级后溢出转备选并自动接替；都满 / 没备选 ⇒ 直接丢弃（不给补偿）。
// 同一份函数同时服务在线 tick（accumulatePractice）与离线块内批量（applyOfflineDayTemplate）。
const CAP_T1 = qiArtCumulativeHoursOf(10) * 3600
check('★熟练度上限·T1 满级 = 7,488.67h', maxPracticeSecondsOf(QI_ART_MAP.gui_blood), CAP_T1)
check('★剩余容量 = 上限 − 已有（未满）', practiceRoomOf({ practiceSeconds: 1000 }, QI_ART_MAP.gui_blood), CAP_T1 - 1000)
check('★剩余容量对老档超上限按 0（不回写存量）', practiceRoomOf({ practiceSeconds: CAP_T1 + 5000 }, QI_ART_MAP.gui_blood), 0)
const paceArts = ({ activeSeconds = 0, backupSeconds = 0, backup = null } = {}) => ({
  active: 'gui_blood',
  backup,
  known: {
    gui_blood: { practiceSeconds: activeSeconds },
    lv_sequential: { practiceSeconds: backupSeconds }
  }
})

let pace = paceArts({ backup: 'lv_sequential' })
let route = routePracticeSecondsOf(pace, 1000)
check('★主修没满：全部进主修', pace.known.gui_blood.practiceSeconds, 1000)
check('★主修没满：备选不动', pace.known.lv_sequential.practiceSeconds, 0)
check('★主修没满：不切替', route.switchedTo, null)
check('★主修没满：applied / discarded = 1000 / 0', `${route.applied}/${route.discarded}`, '1000/0')

pace = paceArts({ activeSeconds: CAP_T1 - 100, backup: 'lv_sequential' })
route = routePracticeSecondsOf(pace, 250)
check('★主修差 100 秒满：补满主修', pace.known.gui_blood.practiceSeconds, CAP_T1)
check('★溢出 150 秒转给备选', pace.known.lv_sequential.practiceSeconds, 150)
check('★自动接替后 active = 备选', pace.active, 'lv_sequential')
check('★自动接替后备选位清空', pace.backup, null)
check('★自动接替 switchedTo / applied / discarded', `${route.switchedTo}/${route.applied}/${route.discarded}`, 'lv_sequential/250/0')

pace = paceArts({ activeSeconds: CAP_T1, backup: 'lv_sequential' })
route = routePracticeSecondsOf(pace, 500)
check('★主修已满：500 秒直接进备选', pace.known.lv_sequential.practiceSeconds, 500)
check('★主修已满：applied = 500', route.applied, 500)

pace = paceArts({ activeSeconds: CAP_T1, backupSeconds: CAP_T1, backup: 'lv_sequential' })
route = routePracticeSecondsOf(pace, 500)
check('★主修与备选都满：500 秒全部丢弃', route.discarded, 500)
check('★都满：applied = 0', route.applied, 0)
check('★都满：不切主修', pace.active, 'gui_blood')

pace = paceArts({ activeSeconds: CAP_T1 })
route = routePracticeSecondsOf(pace, 500)
check('★没设备选：溢出直接丢弃（设计原文）', `${route.applied}/${route.discarded}`, '0/500')
check('★没设备选：备选位保持 null', pace.backup, null)

pace = paceArts({ activeSeconds: CAP_T1, backup: 'gui_blood' })
route = routePracticeSecondsOf(pace, 500)
check('★备选 = 主修（脏档）：当作没备选、直接丢弃', route.discarded, 500)
check('★备选 = 主修：active 不变', pace.active, 'gui_blood')

pace = paceArts({ activeSeconds: CAP_T1 + 5000 })
route = routePracticeSecondsOf(pace, 100)
check('★老档主修已超上限：剩余容量按 0、seconds 全丢', `${route.applied}/${route.discarded}`, '0/100')
check('★老档主修已超上限：存量原样保留（不 clamp）', pace.known.gui_blood.practiceSeconds, CAP_T1 + 5000)

// 备选不限心法（2026-12-01 拍板）：法术等级直接给战斗属性，满级后继续练同样是白练
pace = {
  active: 'gui_blood',
  backup: 'suichen_ji',
  known: { gui_blood: { practiceSeconds: CAP_T1 }, suichen_ji: { practiceSeconds: 0 } }
}
route = routePracticeSecondsOf(pace, 300)
check('★备选不限心法：法术也能接替并接住溢出', `${route.switchedTo}/${pace.active}/${pace.known.suichen_ji.practiceSeconds}`, 'suichen_ji/suichen_ji/300')

// 传承词条（mind）倍率在 store 里乘，路由函数只认最终秒数 —— 这里等价于直接传放大后的值
pace = paceArts({ backup: 'lv_sequential' })
route = routePracticeSecondsOf(pace, 1000 * 1.5)
check('★倍率在调用方乘：路由按最终秒数分账', pace.known.gui_blood.practiceSeconds, 1500)

// 开局：桂氏气血经 0.21 × 盾 0.541 × 快子峰 1.00 = 0.114，被三层死死拦住
check('★开局 0.114 < 练气三层 0.15 —— 必须换功法', open.total < getBreakthroughRequirement(3), true,
  `${pct(open.total)} vs ${pct(getBreakthroughRequirement(3))}`)

// 吕氏破境：练气篇中品只有 0.21，靠 baseFit 0.38 这条原著路线直接过第一门槛
const lv = activeArt(base, 'lv_sequential')
check('★吕氏练气次第论·功法基础契合 = 38%', calcQiArtHarmony(lv), 0.38)
check('★换吕氏 → 0.38 × 0.541 × 1.00 = 0.206', calcHarmony(lv).total, 0.38 * (1.65 / 3.05))
check('★吕氏破境过练气三层 0.15', calcHarmony(lv).total >= getBreakthroughRequirement(3), true,
  `${pct(calcHarmony(lv).total)} vs ${pct(getBreakthroughRequirement(3))}`)
check('  但过不了练气六层 0.26 —— 一次门槛只对应一次「换」', calcHarmony(lv).total < getBreakthroughRequirement(6), true)
check('★开局不发放《双根御兽篇》', base.qiArts.known.beast_vessel_dual, undefined)
check('  吕氏与桂氏不再等价（旧版「换了等于没换」已不成立）', calcHarmony(lv).total !== open.total, true)

// 元氏修命经（金丹级，开局即送）是第二条过三层的路：0.38 × 0.541 = 0.206
// 2026-10-21 用户拍板「功法不回收，元氏调低」：品阶分 0.40 → baseFit 0.38。
// 2026-10-31 P56-a 复核：元氏 × 猪妖 = 0.38 × 0.623 = 0.237，仍差一点过不了六层 0.26。
const yuan = activeArt(base, 'yuan_ming')
check('元氏修命经（金丹级）→ 功法 38%（2026-10-21 下调）', calcQiArtHarmony(yuan), 0.38)
check('  换元氏 0.206 也过三层', calcHarmony(yuan).total, 0.38 * (1.65 / 3.05))
check('  元氏同样过不了六层', calcHarmony(yuan).total < getBreakthroughRequirement(6), true)
check(
  '★元氏 × 猪妖 = 0.237 仍差一点过不了六层（P56-a 复核的卡线）',
  mul(0.38, 1.65 / 2.65, 1.0) < getBreakthroughRequirement(6),
  true,
  `${pct(mul(0.38, 1.65 / 2.65, 1.0))} vs ${pct(getBreakthroughRequirement(6))}`
)
// 关键回归：开局任一本功法（主修）× 任一件开局同参，都不能过六层
const OPENING_ART_IDS = ['gui_blood', 'lv_sequential', 'yuan_ming']
const OPENING_FATE_IDS = ['taotie_shield', 'wu_li_zhu_yao', 'qingyu_sword', 'jinggang_ci', 'lingteng_shield']
const openingCombos = OPENING_ART_IDS.flatMap(artId =>
  OPENING_FATE_IDS.map(fateId => {
    const p = activeArt(base, artId)
    p.fateItems = { ...p.fateItems, active: fateId }
    return calcHarmony(p).total
  })
)
check(
  '★开局免费组合全部过不了练气六层 0.26（元氏 0.4 时代的卡线已堵死）',
  Math.max(...openingCombos) < getBreakthroughRequirement(6),
  true,
  `最高 ${pct(Math.max(...openingCombos))}`
)
check(
  '开局三本都已在手（桂氏 / 吕氏 / 元氏）',
  ['gui_blood', 'lv_sequential', 'yuan_ming'].every(id => base.qiArts.known[id]),
  true
)
check(
  '兽/器五本开局都不发放（双根御兽篇走残碑 / 飞鹰阁，别偷偷发）',
  ['beast_roar', 'vessel_jue', 'beast_vessel_dual', 'beast_vessel_found', 'beast_vessel_core'].every(
    id => !base.qiArts.known[id]
  ),
  true
)

// ---------- 3. 成长路径（《模块一》§6.2，2026-10-28 B7 按标签重排）----------
//
// 三档同参（全部按 474 件现算，见《数值真值表》§2.5）：
//   A 盾 54.1%       — 开局默认，对玉牌 1.65/3.05
//   B 猪妖 62.3%     — 练气段最好的同参（T1 乌鬣猪妖 / T2 刃背黑猪妖）
//   C 变异恐獾 84.9% — 筑基段（三阶灵兽，锋锐 + 坚固 + 灵兽）

const FIT_SHIELD = 1.65 / 3.05
const FIT_BOAR = 1.65 / 2.65
const FIT_KAN = companionHarmonyOf('huan_3', 'dao_back_boar').fit

// 功法契合 = 十六档品阶分 + 覆盖率×40%（+ 等级加成，行里显式给 hours）
//   双修经 qi_mid 0.21 + 0.40 = 0.61 / 万兽 foundation_mid 0.26 + 0.40 = 0.66
//   同源经 core_high 0.36 + 0.40 = 0.76 / 吕氏·元氏 baseFit 0.38
const rows = [
  { stage: '开局', qiArt: open.qiArt, fateItem: open.fateItem, spiritLand: 1.0, level: 3, total: 0.21 * FIT_SHIELD, pass: false },
  {
    stage: '吕氏破境',
    qiArt: calcQiArtHarmony(lv),
    fateItem: FIT_SHIELD,
    spiritLand: 1.0,
    level: 3,
    total: 0.38 * FIT_SHIELD,
    pass: true
  },
  {
    // 元氏 × 猪妖 = 0.237：P56-a 复核后仍差一点过不了六层
    stage: '换同系列同参（元氏 × 猪妖）',
    qiArt: artFit('yuan_ming'),
    fateItem: FIT_BOAR,
    spiritLand: 1.0,
    level: 6,
    total: 0.38 * FIT_BOAR,
    pass: false
  },
  {
    // 六层的正路：换《双根御兽篇》。配开局那把盾就够（0.330），不必先换同参
    stage: '换双根御兽篇（仍用盾）',
    qiArt: artFit('beast_vessel_dual'),
    fateItem: FIT_SHIELD,
    spiritLand: 1.0,
    level: 6,
    total: 0.61 * FIT_SHIELD,
    pass: true
  },
  {
    // 等级加成两边都算：吕氏练满 10 级 0.4025 × 猪妖 = 0.251，仍差 0.009 过不了六层。
    // 这就是 0.24 → 0.26 的全部理由（《功法系统》§3.3）。
    stage: '吕氏练满 10 级（+0.0225）× 猪妖',
    qiArt: artFit('lv_sequential', T1_MAX_HOURS),
    fateItem: FIT_BOAR,
    spiritLand: 1.0,
    level: 6,
    total: 0.4025 * FIT_BOAR,
    pass: false
  },
  {
    // 同样配置到九层就不够了（0.330 < 0.35）—— 九层要先换同参
    stage: '双根御兽篇 + 盾 进九层',
    qiArt: artFit('beast_vessel_dual'),
    fateItem: FIT_SHIELD,
    spiritLand: 1.0,
    level: 9,
    total: 0.61 * FIT_SHIELD,
    pass: false
  },
  {
    stage: '换猪妖同参',
    qiArt: artFit('beast_vessel_dual'),
    fateItem: FIT_BOAR,
    spiritLand: 1.0,
    level: 9,
    total: 0.61 * FIT_BOAR,
    pass: true
  },
  {
    // 筑基：换《御兽器要》。同参仍可用练气段那件（三阶要筑基后才掉）
    stage: '换御兽器要',
    qiArt: artFit('beast_vessel_found'),
    fateItem: FIT_BOAR,
    spiritLand: 1.0,
    level: 11,
    total: 0.66 * FIT_BOAR,
    pass: true
  },
  {
    // 结丹：金丹级功法 + 三阶里最好的非原物（变异恐獾 84.9%）—— 还差一口气
    stage: '换金丹级功法 + 最好的三阶同参',
    qiArt: artFit('beast_vessel_core'),
    fateItem: FIT_KAN,
    spiritLand: 1.0,
    level: 21,
    total: 0.76 * FIT_KAN,
    pass: false
  },
  {
    // 结丹：裸书 + 完美同参（标签完全相同，封顶 0.95）**还不够**（0.722 < 0.76）
    stage: '换金丹级功法 + 完美同参（裸书）',
    qiArt: artFit('beast_vessel_core'),
    fateItem: COMPANION_CAP,
    spiritLand: 1.0,
    level: 21,
    total: 0.76 * COMPANION_CAP,
    pass: false
  },
  {
    // 结丹的正路：把心法练到 17 级（L = 0.0025×16 = 0.04）→ 0.80 × 0.95 = 0.760 卡线。
    // 这是「练心法 → 契合涨 → 门槛易过」的落地形态，不是 bug（《功法系统》§3.3）。
    stage: '金丹功法练到 17 级（+0.04）+ 完美同参',
    qiArt: artFit('beast_vessel_core', qiArtCumulativeHoursOf(17)),
    fateItem: COMPANION_CAP,
    spiritLand: 1.0,
    level: 21,
    total: 0.8 * COMPANION_CAP,
    pass: true
  }
]

for (const row of rows) {
  // 门槛与速度**同一口径**（P56-a 合并），连乘综合只有一个数。
  const total = mul(row.qiArt, row.fateItem, row.spiritLand)
  const gate = getBreakthroughRequirement(row.level)
  check(`${row.stage}·门槛综合`, total, row.total)
  check(
    `${row.stage}·门槛 ${row.pass ? '≥' : '<'} ${pct(gate)}`,
    total >= gate,
    row.pass,
    `${pct(total)} vs ${pct(gate)}`
  )
}

// ---------- 3b. S3 段内小门槛可达性（2026-11-22 用户拍板）----------
//
// 筑基 4/7/10（14/17/20）= 0.45 / 0.55 / 0.60：口径《御兽器要》+ 三阶同参 / 本命原物。
// 金丹 4/7/9（24/27/29）= 0.77 / 0.79 / 0.80：口径《同源归一真经》+ 本命原物 1.0。
// 两条反向断言证明新门不是装饰：筑基七层光有猪妖同参不够、金丹段三阶非原物不够。
const ORIGIN_FIT = companionHarmonyOf('dao_back_boar', 'dao_back_boar').fit // 本命原物 = 1.0
const ART_FOUND = artFit('beast_vessel_found') // 0.66（《御兽器要》裸书）
const ART_FOUND_MAX = artFit('beast_vessel_found', T2_MAX_HOURS) // 0.695（15 级满级）
const UNIVERSAL_04 = 0.04 // 黄庭经满级 0.01 + 通明经满级 0.03（通用封顶 0.05 内）
const CORE_AT = lv => artFit('beast_vessel_core', qiArtCumulativeHoursOf(lv))

check('★筑基四层·御兽器要 × 三阶同参 0.560 ≥ 0.45', ART_FOUND * FIT_KAN >= getBreakthroughRequirement(14), true, pct(ART_FOUND * FIT_KAN))
check(
  '★筑基四层·另一条路（满级 + 通用）× 猪妖 0.458 ≥ 0.45',
  (ART_FOUND_MAX + UNIVERSAL_04) * FIT_BOAR >= getBreakthroughRequirement(14),
  true,
  pct((ART_FOUND_MAX + UNIVERSAL_04) * FIT_BOAR)
)
check('★筑基七层·御兽器要 × 三阶同参 0.560 ≥ 0.55（余量仅 1.0%）', ART_FOUND * FIT_KAN >= getBreakthroughRequirement(17), true, pct(ART_FOUND * FIT_KAN))
check('  筑基七层·猪妖同参不够（0.411 < 0.55）—— 必须换三阶同参', ART_FOUND * FIT_BOAR < getBreakthroughRequirement(17), true, pct(ART_FOUND * FIT_BOAR))
check(
  '★筑基十层·满级 + 通用 × 三阶同参 0.624 ≥ 0.60',
  (ART_FOUND_MAX + UNIVERSAL_04) * FIT_KAN >= getBreakthroughRequirement(20),
  true,
  pct((ART_FOUND_MAX + UNIVERSAL_04) * FIT_KAN)
)
check('  筑基十层·满级但无通用 0.590 < 0.60（通用是硬需求）', ART_FOUND_MAX * FIT_KAN < getBreakthroughRequirement(20), true, pct(ART_FOUND_MAX * FIT_KAN))
check('★筑基十层·本命原物 0.66 × 1.0 ≥ 0.60', ART_FOUND * ORIGIN_FIT >= getBreakthroughRequirement(20), true, pct(ART_FOUND * ORIGIN_FIT))
check('★金丹四层·同源经 5 级 0.770 ≥ 0.77', CORE_AT(5) * ORIGIN_FIT >= getBreakthroughRequirement(24), true, pct(CORE_AT(5)))
check('★金丹七层·同源经 13 级 0.790 ≥ 0.79', CORE_AT(13) * ORIGIN_FIT >= getBreakthroughRequirement(27), true, pct(CORE_AT(13)))
check('★金丹九层·同源经 17 级 0.800 ≥ 0.80', CORE_AT(17) * ORIGIN_FIT >= getBreakthroughRequirement(29), true, pct(CORE_AT(17)))
check('★金丹九层·同源经 1 级 + 通用叠满 0.800 ≥ 0.80（第二条路）', CORE_AT(1) + UNIVERSAL_04 >= getBreakthroughRequirement(29), true, pct(CORE_AT(1) + UNIVERSAL_04))
check(
  '  金丹四层·同源经满级 × 三阶非原物 0.720 < 0.77 —— 必须本命原物',
  (CORE_AT(20) + UNIVERSAL_04) * FIT_KAN < getBreakthroughRequirement(24),
  true,
  pct((CORE_AT(20) + UNIVERSAL_04) * FIT_KAN)
)

// ---------- 4. 反向断言：灵地恒 1.0（批次22）—— 选地对契合度已零影响 ----------

const zhengjia = calcSpiritLandHarmony({ ...base, spiritLand: { ...base.spiritLand, current: 'zhengjia_core' } })
check('郑家核心（木）对桂冈原始匹配仍 = 0%（landFit 废弃口径保留）', landFit(SPIRIT_LAND_MAP.zhengjia_core, playerElements(base)), 0)
check('★契合恒 1.0：木属性灵地不再按 20%，同样 1.0', zhengjia, 1.0)
const atCore = mul(coreArtHarmony(), COMPANION_CAP, zhengjia)
check('★换地图后木地=兽栏：金丹综合 0.722 < 0.76（门槛不变）', atCore < getBreakthroughRequirement(21), true,
  `${pct(atCore)} vs ${pct(getBreakthroughRequirement(21))}`)

const wanshou = calcSpiritLandHarmony({ ...base, spiritLand: { ...base.spiritLand, current: 'wanshou_valley' } })
check('妖兽地界兽栏（兽70%+器30%）对桂冈匹配 100%', wanshou, 1.0)
const atValley = mul(coreArtHarmony(), COMPANION_CAP, wanshou)
// 裸书 0.76 × 0.95 = 0.722 < 0.76 —— 金丹必须把心法练到 17 级以上（0.80 × 0.95 = 0.760）
check('带妖兽地界兽栏·金丹裸书 0.722 < 门槛 0.76', atValley < getBreakthroughRequirement(21), true,
  `${pct(atValley)} vs ${pct(getBreakthroughRequirement(21))}`)
check('带妖兽地界兽栏·心法 17 级 → 0.760 卡线达标',
  mul(artFit('beast_vessel_core', qiArtCumulativeHoursOf(17)), COMPANION_CAP, wanshou) >= getBreakthroughRequirement(21), true)

check('★同参已无 0.1 底分：完全撞不上就是 0', companionHarmonyOf('cao_huichun_1', 'taotie_jade').fit, 0)

// ---------- 5. 同参判定只认标签（名字/系列/器型不再参与）----------

check('★开局五件不再带 affinity 硬编', FATE_ITEMS.every(item => !('affinity' in item)), true)
check(
  '★同 series 但标签不同 ≠ 高契合（名字/系列不再参与判定）',
  companionHarmonyOf('boar_1', 'dao_back_boar').fit === companionHarmonyOf('wu_li_zhu_yao', 'dao_back_boar').fit,
  true
)
check(
  '★同 category 不再送分：两个不同灵器的契合可以差 0',
  companionHarmonyOf('lingteng_shield', 'dao_back_boar').fit,
  0
)
check('本命快照带标签（子嗣本命靠它算同参）', Array.isArray(ITEM_TAGS.dao_back_boar.top), true)
check('★FATE_ITEM_TIER_COEFF 已整表删除', 'FATE_ITEM_TIER_COEFF' in (await import('../src/plugins/tiers.js')), false)

// P56-b（2026-11-01）灵地 5 阶名义产出；2026-12-17 批次 22 拉平非基准档：
// 一/二/三阶（练气/筑基/金丹标定基准）20/50/80 分毫不动，四/五阶改 128/205（×1.6 等比）。
// 代码系数 = 名义 × 0.075，一阶 = 1.5（与旧快子峰相等，练气节奏不动）。
check('★灵地名义产出·五阶 = 205（批次22 拉平）', LAND_OUTPUT['5'], 205)
check('★灵地名义产出·四阶 = 128（批次22 拉平）', LAND_OUTPUT['4'], 128)
check('★灵地名义产出·一阶 = 20（基准档不动）', LAND_OUTPUT['1'], 20)
check('★灵地名义产出·二阶 = 50（基准档不动）', LAND_OUTPUT['2'], 50)
check('★灵地名义产出·三阶 = 80（基准档不动）', LAND_OUTPUT['3'], 80)
check('★四阶 = 三阶 ×1.6', LAND_OUTPUT['4'] / LAND_OUTPUT['3'], 1.6)
check('★五阶 = 四阶 ×1.6（取整后 1.6016）', Math.abs(LAND_OUTPUT['5'] / LAND_OUTPUT['4'] - 1.6) < 0.01, true)
check('★灵地产出系数·一阶 = 1.5（旧快子峰同值）', landOutput(SPIRIT_LAND_MAP.kuaizi_hut), 1.5)
check('★灵地产出系数·二阶 = 3.75', landOutput(SPIRIT_LAND_MAP.feiying_cave), 3.75)
check('★灵地产出系数·五阶 = 15.375（205×0.075）', landOutput(SPIRIT_LAND_MAP.feiying_secret), 15.375)
check('灵地四阶 ≥ 三阶', isTierAtLeast('4', '3'), true)
check('一阶 不满足三阶要求', isTierAtLeast('1', '3'), false)
check('物品阶串不再当灵地阶用（1中 ≠ 一阶）', isTierAtLeast('1中', '1'), false)
check('无灵地要求一律通过', isTierAtLeast('1', null), true)

// ---------- 6. 模块二：抽卡与概率（《模块二》§5.3 / §6.1 / §6.2）----------
//
// 全部用常量 rng，把累积分布的每一个边界都钉死；不做统计断言（会 flaky）。

// 父方身份系数 —— 修正设计 §6.1 的自相矛盾（系数表说练气 2.0，正文表却用 ×4）
check('父方系数·凡人 = 1.0', fatherCoefOf('mortal'), 1.0)
check('父方系数·练气 = 2.0', fatherCoefOf('qi'), 2.0)
check('父方系数·筑基 = 3.0', fatherCoefOf('foundation'), 3.0)
check('父方系数·结丹 = 4.0', fatherCoefOf('core'), 4.0)
check('父方系数·未知档回落 1.0', fatherCoefOf(undefined), 1.0)
// ★ 关键：系数键必须与 realm.js 境界对象的 tier 字段对齐，否则父方系数全靠默认值
check('★realm 练气一层 → 2.0', fatherCoefOf(getRealmName(1).tier), 2.0)
check('★realm 筑基一层 → 3.0', fatherCoefOf(getRealmName(11).tier), 3.0)
check('★realm 金丹一层 → 4.0', fatherCoefOf(getRealmName(21).tier), 4.0)

// 灵根概率 = 10% × 母方位阶灵根系数 × 父方系数（上限 100%）
check('灵根率 P1×练气 = 10%', rootChanceOf({ rank: 1, fatherTier: 'qi' }), 0.1)
check('灵根率 P3×练气 = 14%', rootChanceOf({ rank: 3, fatherTier: 'qi' }), 0.14)
check('灵根率 P4×练气 = 16%', rootChanceOf({ rank: 4, fatherTier: 'qi' }), 0.16)
check('灵根率 P5×练气 = 18%', rootChanceOf({ rank: 5, fatherTier: 'qi' }), 0.18)
check('灵根率 P6×练气 = 20%', rootChanceOf({ rank: 6, fatherTier: 'qi' }), 0.2)
check('灵根率 P4×筑基 = 24%', rootChanceOf({ rank: 4, fatherTier: 'foundation' }), 0.24)
check('灵根率 P4×结丹 = 32%', rootChanceOf({ rank: 4, fatherTier: 'core' }), 0.32)
check('★灵根率封顶：P10×结丹 = 100%（原始值正好 1.00）', rootChanceOf({ rank: 10, fatherTier: 'core' }), 1.0)
check('★灵根率封顶：P13×结丹 钳到 100%（原始值 160%）', rootChanceOf({ rank: 13, fatherTier: 'core' }), 1.0)

// 灵根数量分布（第二步，已确定有灵根前提下的条件概率）
// ⚠ P15.5(c)：品质不再是独立随机量，只是「几灵根」的派生叫法。
const RCD = COURT.draw.rootCountDist
check('灵根数量分布合计 = 1', Object.values(RCD).reduce((a, b) => a + b, 0), 1)
check('灵根数量·rng 0.00 → 五灵根', rollRootCount(() => 0.0), 5)
check('灵根数量·rng 0.5999 → 五灵根（右边界外）', rollRootCount(() => 0.5999), 5)
check('灵根数量·rng 0.61 → 四灵根', rollRootCount(() => 0.61), 4)
check('灵根数量·rng 0.74 → 四灵根（边界 0.75）', rollRootCount(() => 0.74), 4)
check('灵根数量·rng 0.76 → 三灵根', rollRootCount(() => 0.76), 3)
check('灵根数量·rng 0.86 → 双灵根', rollRootCount(() => 0.86), 2)
check('灵根数量·rng 0.98 → 单灵根', rollRootCount(() => 0.98), 1)
check('灵根数量分布键 = 1..5', Object.keys(RCD).map(Number).sort().join(','), '1,2,3,4,5')

// 品质只是内部派生档（P15.5(c)）；2026-10-18 起 UI 不再展示
check('派生档：5 → low（五灵根）', qualityOfRootCount(5), 'low')
check('派生档：4 → mid', qualityOfRootCount(4), 'mid')
check('派生档：3 → mid', qualityOfRootCount(3), 'mid')
check('派生档：2 → high', qualityOfRootCount(2), 'high')
check('派生档：1 → top', qualityOfRootCount(1), 'top')
check('派生档：0 → null（无灵根）', qualityOfRootCount(0), null)
check(
  '灵根叫法：1/2/3/4/5',
  [1, 2, 3, 4, 5].map(rootCountName).join('/'),
  '单灵根/双灵根/三灵根/四灵根/五灵根'
)
check('灵根叫法：0 = 无灵根', rootCountName(0), '无灵根')

const roots2 = rollRootElements({ count: 2, rng: () => 0 })
check('★灵气不重复：抽 2 个得到 2 个互不相同的灵气', roots2.length === 2 && new Set(roots2).size === 2, true)

// 血脉提纯（P15.5(b)）：只有子嗣与母亲同档时才会 −1，最少保留 1
check('提纯·母亲五灵根 + 子五灵根：0.05 < 10% → 4', purifiedRootCount(5, 5, () => 0.05), 4)
check('提纯·母亲五灵根 + 子五灵根：0.15 ≥ 10% → 仍是 5', purifiedRootCount(5, 5, () => 0.15), 5)
check('提纯·母亲五灵根 + 子四灵根：不同档 → 不提纯', purifiedRootCount(4, 5, () => 0), 4)
check('提纯·母亲三灵根 + 子四灵根：15% → 3', purifiedRootCount(4, 3, () => 0.1), 3)
check('提纯·母亲四灵根 + 子三灵根：15% → 2', purifiedRootCount(3, 4, () => 0.1), 2)
check('提纯·母亲双灵根 + 子双灵根：20% → 1', purifiedRootCount(2, 2, () => 0.1), 1)
check('提纯·母亲单灵根 + 子单灵根：已到底 → 1', purifiedRootCount(1, 1, () => 0), 1)
check('提纯·没有母亲灵根信息（宿主侍妾）→ 原样返回', purifiedRootCount(3, 0, () => 0), 3)
check('★提纯最少保留 1 个灵根', purifiedRootCount(2, 2, () => 0) >= 1, true)
const puriRolls = []
purifiedRootCount(3, 3, () => {
  puriRolls.push(1)
  return 0.99
})
check('★母亲有灵根时总是消耗一次 rng（不短路）', puriRolls.length, 1)

// 提纯接进 rollOffspring：motherRootCount 只在子嗣繁育时传
const plainChild = rollOffspring({ rank: 4, fatherTier: 'qi', totalDraws: 5, pityNoRoot: 0, rng: () => 0.05 })
const pureChild = rollOffspring({
  rank: 4,
  fatherTier: 'qi',
  totalDraws: 5,
  pityNoRoot: 0,
  motherRootCount: 5,
  rng: () => 0.05
})
check('宿主侍妾不传 motherRootCount → 单金灵根（rng 0.05 连抽金属）', plainChild.rootCount, 1)
check('母亲五灵根 + 1 灵根子嗣 → 到底了，不再提纯', pureChild.rootCount, 1)
check('提纯后品质跟着数量派生（1 灵根 = 极品）', pureChild.quality, 'top')

// 洗命重抽（P15.5(a)）：数量 + 属性 + 品质一起重抽，不改 hasRoot
const rerollProfile = rollRootProfile(() => 0.05)
check('洗命重抽·0.05 → 单金灵根 + 极品', `${rerollProfile.rootCount}/${rerollProfile.quality}`, '1/top')
check('洗命重抽·灵根属性数量与数量一致', rerollProfile.roots.length, 1)
const rerollProfile2 = rollRootProfile(() => 0.98)
check('洗命重抽·0.98 → 单灵根 + 极品', `${rerollProfile2.rootCount}/${rerollProfile2.quality}`, '1/top')

// 两步抽卡 + 两条保底
const p4qi = { rank: 4, fatherTier: 'qi', totalDraws: 5, pityNoRoot: 0 }
check('抽卡·16% 命中（rng 0.05）', rollOffspring({ ...p4qi, rng: () => 0.05 }).hasRoot, true)
check('抽卡·16% 未命中（rng 0.90）', rollOffspring({ ...p4qi, rng: () => 0.9 }).hasRoot, false)
check(
  '★首充礼包：第 1 个子嗣必定有灵根（rng 0.999 也中）',
  rollOffspring({ ...p4qi, totalDraws: 0, rng: () => 0.999 }).hasRoot,
  true
)
check(
  '★灵根保底：第 20 抽必出（pity 19）',
  rollOffspring({ ...p4qi, totalDraws: 19, pityNoRoot: 19, rng: () => 0.999 }).hasRoot,
  true
)
check(
  '  第 19 抽不保底（pity 18）',
  rollOffspring({ ...p4qi, totalDraws: 19, pityNoRoot: 18, rng: () => 0.999 }).hasRoot,
  false
)
const noRoot = rollOffspring({ ...p4qi, rng: () => 0.9 })
check(
  '无灵根时品质/灵根/本命为空值',
  noRoot.quality === null && noRoot.rootCount === 0 && noRoot.roots.length === 0 && noRoot.fate === null,
  true
)
// 词条 v2（2026-12-23）：与灵根脱钩，凡人与修士同池，1/10 过门；新出生只写 traitSet（不再有旧 traits）
check('★词条 v2：未过 1/10 门 → traitSet 为 null（rng 0.9）', noRoot.traitSet, null)
/** 顺序 rng：按给定序列返回（用尽后恒 0.99） */
const seqRngOf = seq => {
  let i = 0
  return () => (i < seq.length ? seq[i++] : 0.99)
}
// 第 1 抽 0.9 → 无灵根；第 2 抽 0.05 过词条门 → 灰档（0.05）→ 一级 F01 皮糙肉厚（0.0）
const mortalTrait = rollOffspring({ ...p4qi, rng: seqRngOf([0.9, 0.05, 0.05, 0]) })
check(
  '★词条 v2：凡人也能拿词条包（与灵根脱钩）',
  `${mortalTrait.hasRoot}/${mortalTrait.traitSet?.v}/${mortalTrait.traitSet?.primary?.id}`,
  'false/2/p_f01'
)
check('词条 v2：灰档 = 1 条有用（核心）+ 3 条凑数', mortalTrait.traitSet.secondaries.length, 4)
const withRoot = rollOffspring({ ...p4qi, rng: () => 0.05 })
check(
  '★词条 v2：修士 rng 0.05 过门 → traitSet v2（核心 + 凑数 3）',
  `${withRoot.traitSet?.v}/${withRoot.traitSet?.secondaries?.length}/${withRoot.traits === undefined}`,
  '2/4/true'
)
check('有灵根时本命非空', withRoot.fate !== null, true)
check('  该分支品质为极品（rng 0.05 连抽金属 → 单灵根）', withRoot.quality, 'top')

// 怀孕概率（2026-11-12：只看位阶 + 育龄系数；好感 / 手动自动 / 奖励期都不参与）
check('受孕率 凡女 P4 = 30%', pregnancyChanceOf({ affinity: 85, rank: 4, reward: true }), 0.3)
check('受孕率 凡女 P3 = 30%', pregnancyChanceOf({ affinity: 50, rank: 3 }), 0.3)
check('★好感不再参与：好感 500 仍是 30%', pregnancyChanceOf({ affinity: 500, rank: 4 }), 0.3)
check(
  '★奖励期不抬受孕率：reward true/false 同值',
  pregnancyChanceOf({ rank: 4, reward: true }),
  pregnancyChanceOf({ rank: 4 })
)
check('★疲劳惩罚已废除：低体力仍是 30%', pregnancyChanceOf({ rank: 4, fatigued: true, reward: true }), 0.3)
check('★怀孕保底已废：chance 0 + 旧 pity 10 仍是 false', rollPregnancy({ chance: 0, pity: 10, rng: () => 0.999 }), false)
check('  无保底：chance 1 必中', rollPregnancy({ chance: 1, rng: () => 0.999 }), true)

// 结构性断言：受孕率唯一真源 = naturalChance 表，旧公式字段必须保持删除
check('naturalChance 凡人 = 30%', COURT.breeding.naturalChance.mortal, 0.3)
check('★旧 baseChance 已删除', 'baseChance' in COURT.pregnancy, false)
check('★旧 chanceScale 已删除', 'chanceScale' in COURT.pregnancy, false)
check('★旧 autoPenalty 已删除', 'autoPenalty' in COURT.pregnancy, false)
check('★旧 birthTarget 已删除', 'birthTarget' in COURT.breeding, false)
check('疲劳惩罚字段已删除', 'fatiguePenalty' in COURT.pregnancy, false)
check('怀孕保底字段已删除', 'pityLimit' in COURT.pregnancy, false)
// P17（2026-10-19）：侍妾池改为 20 金页子/位，价格真源移到 plugins/shop.js
check('侍妾池（凡女）单价 20 金页子 = 2,000 大子', SHOP_TUNING.maiden.mortal.price, 2000)
check('侍妾池（凡女）币种 = secular', SHOP_TUNING.maiden.mortal.currency, 'secular')
// P55-b：筑基后池子换成 P9 练气女修，价 = 该位阶 20 个月月饷（30 一阶 × 20 = 600 一阶 = 6 二阶）
check('侍妾池（女修）单价 = 600 一阶（6 二阶）', SHOP_TUNING.maiden.cultivator.price, 600)
check('侍妾池（女修）币种 = spiritual', SHOP_TUNING.maiden.cultivator.currency, 'spiritual')
check('旧 200 灵石单价已删除', 'maidenPrice' in COURT.gacha, false)
// 位阶档决定受孕率（P7 仍是凡女档；P13 是金丹档）
check('P7（凡女档）受孕率 = 30%', pregnancyChanceOf({ affinity: 0, rank: 7, reward: true }), 0.3)
check('P13（金丹档）受孕率 = 0.85%', pregnancyChanceOf({ affinity: 0, rank: 13, auto: true, reward: true }), 0.0085)
// rollPregnancy 是严格小于
check('rollPregnancy: 0.499 < 0.5 命中', rollPregnancy({ chance: 0.5, rng: () => 0.499 }), true)
check('rollPregnancy: 0.5 不命中（严格小于）', rollPregnancy({ chance: 0.5, rng: () => 0.5 }), false)

// ---------- 7. 模块二：子嗣修炼加成（《模块二》§9.1）----------

const BONUS = COURT.bonus
check('灵根系数 五灵根 = 0（原作未提，忽略不计）', BONUS.rootCountCoef[5], 0)
check('灵根系数 四灵根 = 0.111', BONUS.rootCountCoef[4], 0.111)
check('灵根系数 三灵根 = 0.333', BONUS.rootCountCoef[3], 0.333)
check('灵根系数 双灵根 = 1', BONUS.rootCountCoef[2], 1)
check('灵根系数 单灵根 = 3', BONUS.rootCountCoef[1], 3)
check('★本命契合 fateFitCoef 已删除（原作口径重算）', 'fateFitCoef' in BONUS, false)
// 2026-10-30 公式先行：词条数值 = 每条自己的 `effect`，稀有度不换算
check('★旧口径 bonus.traitCoef 已删除', 'traitCoef' in BONUS, false)
// P14：硬上限 +200% 已改为按大境界解锁的软上限（设计 §9.1）
check('★软上限·练气 = 2.0', BONUS.softCap.qi, 2.0)
check('★软上限·筑基 = 4.0（筑基是练气的 2 倍）', BONUS.softCap.foundation, 4.0)
check('★软上限·结丹 = 7.0', BONUS.softCap.core, 7.0)
check('★软上限·元婴 = 10.0', BONUS.softCap.nascent, 10.0)
check('★硬上限字段 bonus.cap 已删除', 'cap' in BONUS, false)
check('软上限 原始 = cap → 63.2%', applyBonusSoftCap(2.0, 2.0), 2.0 * (1 - Math.exp(-1)))
check('软上限 原始 = 2cap → 86.5%', applyBonusSoftCap(4.0, 2.0), 2.0 * (1 - Math.exp(-2)))
check('软上限 原始 = 0 → 0', applyBonusSoftCap(0, 2.0), 0)
// ⚠ 不要拿 1000 这种值断言 `< cap`：e^-143 在浮点里直接下溢成 0，结果恰好等于 cap。
//   用 100（约 14 个 cap）还能看见渐近线。
check('★软上限渐近但不突破 cap', applyBonusSoftCap(100, 7.0) < 7.0, true)
check('★软上限随境界放大：同一原始值结丹 > 练气', applyBonusSoftCap(4, 7) > applyBonusSoftCap(4, 2), true)
check('★软上限单调：原始加成越大，结果越大', applyBonusSoftCap(3, 2) > applyBonusSoftCap(2, 2), true)

const mkFate = (id, kind) => ({ id, name: id, element: 'beast', kind })
const mkChild = over => ({
  id: 'c',
  hasRoot: true,
  quality: 'low',
  rootCount: 1,
  roots: ['fire'],
  fate: mkFate('wild_boar', '草木'),
  traits: [],
  ...over
})
// ⚠ 2026-10-30：数值来自 `effect`，不再来自 `grade`。这两组夹具必须分开：
//   · `mkTraits` = **已填数**的词条（用旧系数当夹具值，好让 §9.2 那几张示例表继续对得上）；
//   · `mkBareTraits` = 老档形状（只有 grade、没有 effect）→ 贡献必须为 0。
const TRAIT_FIXTURE = { normal: 0.05, rare: 0.1, legend: 0.2 }
const mkTraits = (...grades) =>
  grades.map((grade, i) => ({
    id: `t${i}`,
    name: `词条${i}`,
    grade,
    effect: { cultivation: TRAIT_FIXTURE[grade] }
  }))
const mkBareTraits = (...grades) => grades.map((grade, i) => ({ id: `b${i}`, name: `旧词条${i}`, grade }))
const bonusOf = child => offspringBonusOf({ child })

// 2026-12-24 原作口径：灵根系数 × (1 + 词条修行 effect)，本命契合层已删除
check('原作 单灵根+1稀有 = 3 × 1.1 = 3.3', bonusOf(mkChild({ rootCount: 1, traits: mkTraits('rare') })), 3.3)
check('原作 双灵根+1稀有 = 1 × 1.1 = 1.1', bonusOf(mkChild({ rootCount: 2, traits: mkTraits('rare') })), 1.1)
check('原作 三灵根+1稀有 = 0.333 × 1.1 = 0.3663', bonusOf(mkChild({ rootCount: 3, traits: mkTraits('rare') })), 0.3663)
check('原作 四灵根+无词条 = 0.111', bonusOf(mkChild({ rootCount: 4, traits: [] })), 0.111)
check('原作 五灵根+无词条 = 0（未提，忽略不计）', bonusOf(mkChild({ rootCount: 5, traits: [] })), 0)
check(
  '满配 单灵根+3稀有1传说 = 3 × 1.5 = 4.5',
  bonusOf(mkChild({ rootCount: 1, traits: mkTraits('rare', 'rare', 'rare', 'legend') })),
  4.5
)

// 反向断言
check('★无灵根子嗣加成为 0（词条与本命都不作数）', bonusOf(mkChild({ hasRoot: false, traits: mkTraits('legend') })), 0)

// ---------- 2026-10-30 公式先行：effect 才是数值真源 ----------
check('★老档词条（只有 grade，没有 effect）不给加成', bonusOf(mkChild({ rootCount: 1, traits: mkBareTraits('rare', 'legend') })), 3)
check('★effect 缺省 = 0，不按档位估算', traitEffectSumOf(mkBareTraits('legend', 'legend'), 'cultivation'), 0)
check('★通道隔离：combat 的值不算进 cultivation', traitEffectSumOf([{ effect: { combat: 0.5 } }], 'cultivation'), 0)
check('effect 按条累加 0.03 + 0.04 = 0.07', traitEffectSumOf([{ effect: { cultivation: 0.03 } }, { effect: { cultivation: 0.04 } }], 'cultivation'), 0.07)
check('负 effect 不参与（不返修）', traitEffectOf({ effect: { cultivation: -0.5 } }), 0)
check('effect: null → 0', traitEffectOf({ effect: null }), 0)

// ---------- P60（2026-10-31）：词条 v2 —— 池子结构 / 专精 / 功法 / 岗位 ----------
const poolSize = grade => TRAIT_POOL[grade].length
check('★修士池 4:2:1（20 / 10 / 5）', [poolSize('normal'), poolSize('rare'), poolSize('legend')].join('/'), '20/10/5')
check('★凡人池 = 岗位 6 + 闲趣 15 = 21', MORTAL_TRAIT_POOL.length, 21)
check(
  '★凡人池包含 5 条原岗位词条',
  ['t_hale', 't_quick', 't_diligent', 't_honest', 't_deft'].every(id =>
    MORTAL_TRAIT_POOL.some(t => t.id === id)
  ),
  true
)
check('闲趣池 15 条，全部无 effect', FLAVOR_TRAITS.length === 15 && FLAVOR_TRAITS.every(t => t.effect === null), true)
check(
  '修士池里只有 3 条闲趣没有 effect',
  [...TRAIT_POOL.normal, ...TRAIT_POOL.rare, ...TRAIT_POOL.legend].filter(t => !t.effect).length,
  3
)
check('★专精池 细类 39 + 大类 4', [SPECIALTY_POOL.type.length, SPECIALTY_POOL.group.length].join('/'), '39/4')
check('★剑心通明已改造为剑专精（id 保留）', TRAIT_CATALOG.t_sword_heart.name, '剑专精')
check(
  '细类专精 ×1.2 / 大类专精 ×1.1',
  [SPECIALTY_POOL.type[0].effect.specialty.coef, SPECIALTY_POOL.group[0].effect.specialty.coef].join('/'),
  '1.2/1.1'
)
const SWORD_SP = { effect: TRAIT_CATALOG.t_sword_heart.effect }
const MELEE_SP = { effect: TRAIT_CATALOG.sp_group_近战.effect }
check('★专精取最高不叠乘（细类压过大类）', specialtyCoefOf([SWORD_SP, MELEE_SP], '剑'), 1.2)
check('★飞剑按「剑」算（物品池叫法）', specialtyCoefOf([SWORD_SP], '飞剑'), 1.2)
check('大类专精命中组内器型', specialtyCoefOf([MELEE_SP], '刀'), 1.1)
check('★器型对不上 = 1（没有保底）', specialtyCoefOf([SWORD_SP], '盾'), 1)
check('不是专精词条 → null', specialtyOf({ effect: { cultivation: 0.01 } }), null)
check('桂冈传承专精与子嗣同一条规则', specialtyCoefForType([TRAIT_CATALOG.t_sword_heart.effect.specialty], '飞剑'), 1.2)
check('功法词条按类别读值', traitArtOf(TRAIT_CATALOG.t_vessel_heart, 'vessel'), 0.04)
check('功法通道按条累加', traitArtSumOf([TRAIT_CATALOG.t_chant_daily, TRAIT_CATALOG.t_chant_daily], 'mind'), 0.02)
check('★岗位词条只对对应岗位生效', familyJobBonusOf({ job: 'miner', traits: [TRAIT_CATALOG.t_hale] }), 0.1)
check('★岗位对不上 = 0', familyJobBonusOf({ job: 'farmer', traits: [TRAIT_CATALOG.t_hale] }), 0)
const specialtyDraw = rollTraitList({ quality: 'top', rng: () => 0 })
check('★极品子嗣最多 1 条专精', specialtyDraw.filter(t => specialtyOf(t)).length, 1)
check('极品子嗣仍是 4 条词条', specialtyDraw.length, 4)
// 词条 id 唯一：35 修士 + 6 岗位 + 15 闲趣 + 43 专精（细类 39 + 大类 4）− 3 条共享闲趣 = 96
check('★词条 id 全局唯一（目录 96 条）', Object.keys(TRAIT_CATALOG).length, 96)
let dupFree = true
for (let i = 0; i < 200; i += 1) {
  const draw = rollTraitList({ quality: 'top' })
  if (new Set(draw.map(t => t.id)).size !== draw.length) dupFree = false
}
check('★200 次极品抽卡没有重复词条', dupFree, true)
check(
  '★修士池每档的修行/战力数值 = 1% / 2% / 4%',
  [
    TRAIT_CATALOG.t_spirit_awake.effect.cultivation,
    TRAIT_CATALOG.t_innate_meridian.effect.cultivation,
    TRAIT_CATALOG.t_innate_dao_body.effect.cultivation
  ].join('/'),
  '0.01/0.02/0.04'
)

const maxChild = mkChild({
  rootCount: 1,
  traits: mkTraits('rare', 'rare', 'rare', 'legend')
})
check('★20 个满配子嗣：原始 +4500%（4.5 × 20）', rawChildrenBonus(Array(20).fill(maxChild)), 90)
check(
  '★20 个满配子嗣：练气软上限后 ≈ +200%',
  sumChildrenBonus(Array(20).fill(maxChild), 2.0),
  2.0 * (1 - Math.exp(-90 / 2))
)
check(
  '★同一批子嗣到了结丹：软上限放大到 ≈ +700%',
  sumChildrenBonus(Array(20).fill(maxChild), 7.0),
  7.0 * (1 - Math.exp(-90 / 7))
)
check('★原作未提五灵根：10 个「五灵根+无词条」原始 = 0', rawChildrenBonus(Array(10).fill(mkChild({ rootCount: 5, traits: [] }))), 0)
check(
  '  套软上限后 10 个五灵根仍为 0',
  sumChildrenBonus(Array(10).fill(mkChild({ rootCount: 5, traits: [] })), 2.0),
  0
)
check('一个子嗣都没有 → 加成为 0', sumChildrenBonus([]), 0)
check('★陨落子嗣不计入原始加成', rawChildrenBonus([{ ...maxChild, status: 'fallen' }]), 0)

// 加成接进速度公式：+150% 就是 ×2.5（回归 spiritPerSecondOf 的 (1 + childrenBonus) 因子）
const spsNoChild = spiritPerSecondOf({ landOutput: 1.5, fitFactor: 1.0, spiritRate: 1, fateCoef: 1, bandwidth: 1 })
const spsWithChild = spiritPerSecondOf({ landOutput: 1.5, fitFactor: 1.0, spiritRate: 1, fateCoef: 1, bandwidth: 1, childrenBonus: 1.5 })
check('★子嗣 +150% → 灵力/秒 ×2.5', spsWithChild / spsNoChild, 2.5)

// ---------- 8. 模块二：内宅杂项（体力 / 位阶 / 开局预置 / 池完整性）----------

// 体力上限 = 145 + 外功加成（《睡觉恢复》§五）。**炼体一层即基准 145**，加成从第 2 级起算。
check('体力上限 基础 = 145', energyMaxOf(0), 145)
check('体力上限 炼体一层 = 145（开局）', energyMaxOf(1), 145)
check('体力上限 炼体十层 = 172', energyMaxOf(10), 172)
// ⚠ 30 级表下「锻骨圆满 = L20」「洗髓圆满 = L30」；分档表仍是 18 格四档，
//   所以内部按 `powerLevelOf` 映射（B9-c）。直接喂旧层号会落在段中间。
check('体力上限 锻骨圆满 = 196（L20）', energyMaxOf(20), 196)
check('体力上限 洗髓圆满 = 232（L30）', energyMaxOf(30), 232)
check('★脏数据不降上限：bodyLevel 负数', energyMaxOf(-5), 145)
check('★脏数据不降上限：bodyLevel 非数', energyMaxOf(undefined), 145)
check(
  '★体力上限随外功单调不减',
  [0, 1, 5, 10, 11, 14, 15, 18, 22].every((lv, i, arr) => i === 0 || energyMaxOf(lv) >= energyMaxOf(arr[i - 1])),
  true
)
check('互动消耗 20/人（2026-12-02 定稿）', COURT.energy.perInteraction, 20)
// 2026-11-09 B17-a：回到自然模型 —— 孕期 280（250~310 随机）/ 产后 30；
// 前 5 个灵根子嗣走奖励期 90 / 10（2026-10-16 那套 90/10 现在只属于奖励期）。
check('孕育 280 游戏天（自然模型）', COURT.pregnancy.days, 280)
check('产后恢复 30 游戏天', COURT.pregnancy.recoveryDays, 30)
check('★奖励期孕期 / 产后 = 90 / 10', `${COURT.pregnancy.rewardDays}/${COURT.pregnancy.rewardRecoveryDays}`, '90/10')
// 2026-11-12：产量的闸门 = 终身胎数 B，p 只决定「第一晚怀不怀」
check(
  '终身胎数 B 凡人 24 / 练气 8 / 筑基 8 / 金丹 4',
  `${COURT.breeding.lifeBirths.mortal}/${COURT.breeding.lifeBirths.qi}/${COURT.breeding.lifeBirths.foundation}/${COURT.breeding.lifeBirths.core}`,
  '24/8/8/4'
)
check('休养期 凡人 = 234 天（周期 517 − 280 − 3.3）', recoveryDaysOf('mortal'), 234)
check('休养期 练气 = 2,306 天', recoveryDaysOf('qi'), 2306)
check('休养期 筑基 = 4,483 天', recoveryDaysOf('foundation'), 4483)
check('休养期 金丹 = 25,837 天', recoveryDaysOf('core'), 25837)
check(
  '★休养期随位阶递增',
  recoveryDaysOf('mortal') < recoveryDaysOf('qi') &&
    recoveryDaysOf('qi') < recoveryDaysOf('foundation') &&
    recoveryDaysOf('foundation') < recoveryDaysOf('core'),
  true
)
check('★休养期不低于基准 30 天', recoveryDaysOf('mortal') >= COURT.pregnancy.recoveryDays, true)
check('★自然期与奖励期不同源（280 ≠ 90）', COURT.pregnancy.days !== COURT.pregnancy.rewardDays, true)

check('位阶名 P1 = 通房丫鬟', rankName(1), '通房丫鬟')
check('位阶名 P6 = 六等正妻', rankName(6), '六等正妻')
check('★位阶名越界回落「凡女」，不崩', rankName(99), '凡女')
check('★凡女段 P1-P6 的怀孕系数全是 1.0', [1, 2, 3, 4, 5, 6].every(r => COURT.ranks[r].pregCoef === 1.0), true)
check(
  '★灵根系数随位阶单调不减（P1→P13）',
  Array.from({ length: 12 }, (_, i) => i + 1).every(r => COURT.ranks[r].rootCoef <= COURT.ranks[r + 1].rootCoef),
  true
)

// 位阶晋升：严格逐级
check('P1 互动 9 次不升阶', promotedRankOf({ rank: 1, interactionCount: 9 }), null)
check('P1 互动 10 次 → P2', promotedRankOf({ rank: 1, interactionCount: 10 }), 2)
check('P2 互动过就「入房」 → P3', promotedRankOf({ rank: 2, interactionCount: 1 }), 3)
check('P3 有喜 → P4', promotedRankOf({ rank: 3, pregnancyCount: 1 }), 4)
check('P4 诞下有灵根子嗣 → P5', promotedRankOf({ rank: 4, rootChildrenCount: 1 }), 5)
check('P5 诞下极品 → P6', promotedRankOf({ rank: 5, topChildrenCount: 1 }), 6)
check('★P6 是凡女天花板，不升阶', promotedRankOf({ rank: 6, topChildrenCount: 99 }), null)

// ---------- 8c. 侍妾月饷（B6，2026-11-14）----------
//
// 数值真源 = `innerCourt.TUNING.stipend`（**脚本读它，不抄表**）；
// 规则真源《模块六》§五 · 《模块二》§2.1 · 真值表 §5.3。
// 折大子：3.5 金页子 = 1 一阶 → 1 一阶 = 350 大子；1 二阶 = 100 一阶。

const STIPEND_DAZI_PER_UNIT = { secular: 1, spiritual: 350 }
// ⚠ 读**原表** amount，不用 `stipendAmountOf` —— 后者会把 P10+ 归零（不进家族账），
//   单调性要覆盖到 P13 才能防「晋升降薪」。
const stipendDaziOf = rank => {
  const row = stipendRowOf(rank)
  return (Number(row.amount) || 0) * (STIPEND_DAZI_PER_UNIT[row.unit] || 1)
}

check(
  '★侍妾月饷折大子后严格单调（P1→P13，防「晋升降薪」）',
  Array.from({ length: 12 }, (_, i) => i + 1).every(r => stipendDaziOf(r) < stipendDaziOf(r + 1)),
  true
)
check(
  'P1 首月 8 大子、之后 12',
  [stipendAmountOf({ rank: 1, monthsPaid: 0 }), stipendAmountOf({ rank: 1, monthsPaid: 1 })].join(','),
  '8,12'
)
check('★首月价只在第一次领取生效（连发 3 个月 = 8 + 12 + 12）', stipendMonthsCostOf({ rank: 1, monthsPaid: 0, months: 3 }), 32)
check('P9 月饷 = 30 一阶', stipendAmountOf({ rank: 9, monthsPaid: 1 }), 30)
check('★P10+ 不进家族账（月饷 0，也不进欠俸）', stipendAmountOf({ rank: 10, monthsPaid: 3 }), 0)

const stipendWife = (id, rank, extra = {}) => ({ id, rank, status: 'idle', stipendMonthsPaid: 1, stipendOwedMonths: 0, ...extra })

// 余额够：全发
const planRich = planWifeStipendsOf({
  wives: [stipendWife('p9', 9), stipendWife('p6', 6), stipendWife('p1', 1)],
  currency: { secular: 5000, spiritual: 100 },
  months: 1
})
check('月饷·余额够 → 三人全发', planRich.payments.length, 3)
check('月饷·欠俸 0 人', planRich.unpaidIds.length, 0)
check(
  '月饷·扣账金额（大子 1000+12 / 一阶 30）',
  [planRich.spent.secular, planRich.spent.spiritual].join(','),
  '1012,30'
)

// 同层没钱：按位阶从高到低，发到没钱为止（高位阶先欠，本层更低的一起欠）
const planPoorSpiritual = planWifeStipendsOf({
  wives: [stipendWife('p9', 9), stipendWife('p8', 8), stipendWife('p6', 6)],
  currency: { secular: 5000, spiritual: 20 },
  months: 1
})
check('★欠俸·一阶不够 → P9 先欠（按位阶从高到低）', planPoorSpiritual.unpaidIds.includes('p9'), true)
check('★欠俸·「发到没钱为止」：P9 付不出后本层 P8 也记欠', planPoorSpiritual.unpaidIds.includes('p8'), true)
check('★欠俸·各层各付：一阶层欠俸不影响大子层的 P6', planPoorSpiritual.payments.map(p => p.wifeId).join(','), 'p6')
// 2026-12-02：颐养（过育龄）不占名额，但月饷不按育龄过滤 —— 照发到寿终
const planRetired = planWifeStipendsOf({
  wives: [
    {
      id: 'retired',
      rank: 4,
      status: 'idle',
      birthTime: -365 * GAME_SECONDS_PER_DAY * 60,
      stipendMonthsPaid: 1,
      stipendOwedMonths: 0
    }
  ],
  currency: { secular: 5000, spiritual: 100 },
  months: 1
})
check('★颐养侍妾仍发月饷（不按育龄过滤）', planRetired.payments.length, 1)
check('月饷·一阶层一分没扣（cutoff 后低阶不再扣）', planPoorSpiritual.spent.spiritual, 0)

// 大子层欠俸、一阶层照发
const planPoorSecular = planWifeStipendsOf({
  wives: [stipendWife('p9', 9), stipendWife('p6', 6), stipendWife('p1', 1)],
  currency: { secular: 20, spiritual: 100 },
  months: 1
})
check('★欠俸·大子不够 → P6 欠俸，P1 跟着欠（cutoff）', planPoorSecular.unpaidIds.sort().join(','), 'p1,p6')
check('月饷·大子层欠俸不影响一阶层的 P9', planPoorSecular.payments.map(p => p.wifeId).join(','), 'p9')

// 不进家族账 / 已故
const planSkip = planWifeStipendsOf({
  wives: [stipendWife('p10', 10), stipendWife('dead', 3, { status: 'passed_away' })],
  currency: { secular: 5000, spiritual: 5000 },
  months: 1
})
check(
  '★月饷·P10+ 与已故都不付、也不算欠俸',
  [planSkip.payments.length, planSkip.unpaidIds.length].join(','),
  '0,0'
)

// 欠俸惩罚：排序分减半（不清零）
const debtPool = [
  stipendWife('rich_low', 3, { affinity: 60 }),
  stipendWife('owed_high', 3, { affinity: 90, stipendOwedMonths: 1 })
]
check(
  '★欠俸·排序分减半（好感 90 → 有效 45，排在好感 60 之后）',
  sortWivesByRule(debtPool, 'relation').map(w => w.id).join(','),
  'rich_low,owed_high'
)
check(
  '欠俸判定读 stipendOwedMonths > 0',
  [stipendOwedOf({ stipendOwedMonths: 2 }), stipendOwedOf({ stipendOwedMonths: 0 })].join(','),
  'true,false'
)

// ---------- 8b. 自动模式与晚间判定（内宅不暂停时间的配套）----------
//
// 内宅**不在 PAUSE_ROUTES 里** —— 时间照走，晚间到点自动留宿。
// 这里的断言保证「自动模式」的三个数值约定不会被后续改动悄悄带偏。

check('晚间 = 游戏时间第 20 小时', COURT.night.eveningHour, 20)
check('★自动模式受孕率惩罚已删除（2026-11-12）', 'autoPenalty' in COURT.pregnancy, false)

check('时刻换算 0 秒 = 第 0 时', hourOfDay(0), 0)
check('时刻换算 20 时', hourOfDay(20 * 3600), 20)
check('时刻换算 23 时', hourOfDay(23 * 3600), 23)
check('★时刻换算跨天归零：第 24 小时 = 第 0 时', hourOfDay(24 * 3600), 0)
check('★次日 20 时仍是 20（不是 44）', hourOfDay(44 * 3600), 20)

check('★自动模式不影响受孕率：仍是 30%', pregnancyChanceOf({ affinity: 85, rank: 4, auto: true, reward: true }), 0.3)
check(
  '★自动 + 低体力仍是 30%（疲劳已废）',
  pregnancyChanceOf({ affinity: 85, rank: 4, fatigued: true, auto: true, reward: true }),
  0.3
)
check('★奖励期与自然期同值：30%', pregnancyChanceOf({ affinity: 85, rank: 4, reward: true }), 0.3)

// ---------- 8a2. 孕期随机 / 经期 / 妻妾生命周期（2026-10-19）----------
const DAY_MS = GAME_SECONDS_PER_DAY

check('孕期随机下界 = 250 天', rollPregnancyDays(() => 0), 250)
check('孕期随机上界 = 310 天', rollPregnancyDays(() => 0.999999), 310)
const cycleLo = rollWifeCycle(() => 0)
check('周期下界 28 天 / 经期下界 3 天', `${cycleLo.cycleDays}/${cycleLo.periodDays}`, '28/3')
const cycleHi = rollWifeCycle(() => 0.999999)
check('周期上界 35 天 / 经期上界 7 天', `${cycleHi.cycleDays}/${cycleHi.periodDays}`, '35/7')
check('入府年龄下界 16 岁', rollEntryAge(() => 0), 16)
check('入府年龄上界 22 岁', rollEntryAge(() => 0.999999), 22)

check('35 岁前受孕率不降', fertilityCoefOf(34), 1)
check('35 岁整仍是 1', fertilityCoefOf(35), 1)
check('42.5 岁受孕率减半', fertilityCoefOf(42.5), 0.5)
check('50 岁归零', fertilityCoefOf(50), 0)
check('60 岁仍是 0', fertilityCoefOf(60), 0)
check('不传年龄按 1.0（老档兼容）', fertilityCoefOf(undefined), 1)
check('★50 岁受孕率 = 0（年龄曲线接进公式）', pregnancyChanceOf({ affinity: 85, rank: 4, ageYears: 50 }), 0)

check('★年龄：365 天 1 岁 → 20 岁（练气期 1:1）', wifeAgeYearsOf({ birthTime: -365 * DAY_MS * 20 }, 0), 20)
check('阶段：20 岁少女', wifeLifeStageOf(20).name, '少女')
check('阶段：40 岁妇人', wifeLifeStageOf(40).name, '妇人')
check('阶段：60 岁老妇', wifeLifeStageOf(60).name, '老妇')
check('阶段：80 岁已故', wifeLifeStageOf(80).name, '已故')
check('在世：idle 算活', isAliveWife({ status: 'idle' }), true)
check('在世：passed_away 不算', isAliveWife({ status: 'passed_away' }), false)

// ⚠ 2026-10-29 P55-a：**经期取消**，`cycle` 只剩老档字段形状。
// 下面几条验的是「旧数据还能算」，**不是**「还在判定」—— 判定已经全摘掉了。
const cycleWife = { cycleStartTime: 0, cycleDays: 30, periodDays: 5 }
check('（旧数据）第 2 天在经期', wifeCycleStateOf(cycleWife, 2 * DAY_MS).inPeriod, true)
check('（旧数据）第 5 天不在经期（左闭右开）', wifeCycleStateOf(cycleWife, 5 * DAY_MS).inPeriod, false)
check('（旧数据）第 31 天回到经期', wifeCycleStateOf(cycleWife, 31 * DAY_MS).inPeriod, true)
// 真正的行为：经期不再挡自动挑人（旧版这里会返回 []）
check(
  '★经期中的妻妾照样被自动挑中（经期不再挡人）',
  pickAutoWives({
    wives: [{ ...cycleWife, id: 'w1', status: 'idle', rank: 4 }],
    energy: 145,
    now: 2 * DAY_MS
  }).join(''),
  'w1'
)

// ---------- 2026-10-20 女修妻妾生命周期另算（P9+）----------
// 2026-10-30 B1：寿命加了 ±5% 稳定随机（`lifespanJitterOf`），
// 基准值断言改读 `wifeLifespanBaseOf`，带随机的口径单独断言（见下方「寿元随机」段）
check('凡女 P8 寿元基准 80', wifeLifespanBaseOf({ rank: 8 }), 80)
check('女修 P9（练气）寿元基准 120', wifeLifespanBaseOf({ rank: 9 }), 120)
check('女修 P10（筑基）寿元基准 200', wifeLifespanBaseOf({ rank: 10 }), 200)
check('女修 P11（金丹）寿元基准 500', wifeLifespanBaseOf({ rank: 11 }), 500)
check('女修 P13（元婴占位）寿元基准 500', wifeLifespanBaseOf({ rank: 13 }), 500)
check('★女修 1 仙龄岁 = 365 天（P55-a 刻度拉平）', wifeDaysPerYearOf({ rank: 9 }), 365)
check('★凡女 1 仙龄岁 = 365 天（练气期 1:1）', wifeDaysPerYearOf({ rank: 8 }), 365)
check(
  '★女修 100 岁（与凡人同刻度，「老得慢」改由寿元表表达）',
  wifeAgeYearsOf({ rank: 9, birthTime: -100 * 365 * DAY_MS }, 0),
  100
)
check('女修 100 岁是老妇、未到 120 寿元', wifeLifeStageOf(100, 120).name, '老妇')
check('凡女 100 岁已故（80 寿元）', wifeLifeStageOf(100).name, '已故')
check('P9 走女修轨', wifeIsCultivatorOf({ rank: 9 }), true)
check('P8 走凡女轨', wifeIsCultivatorOf({ rank: 8 }), false)
check(
  '老档 P9 寿元同步为 120（含 ±5% 随机）',
  normalizeWifeOnLoad({ id: 'w9', name: '女修', rank: 9, status: 'idle' }, 0).lifespanYears,
  wifeLifespanOf({ id: 'w9', name: '女修', rank: 9 })
)

const stable1 = stableUnit('w_old|阿旧|age')
const stable2 = stableUnit('w_old|阿旧|age')
check('★稳定哈希：同 seed 同值（刷新不重掷）', stable1, stable2)

const oldWife = { id: 'w_old', name: '阿旧', status: 'idle' }
const n1 = normalizeWifeOnLoad(oldWife, 0)
const n2 = normalizeWifeOnLoad(oldWife, 0)
check(
  '老档补年龄落在 16–22 岁',
  wifeAgeYearsOf(n1, 0) >= 16 && wifeAgeYearsOf(n1, 0) <= 22,
  true
)
check('★老档补年龄稳定', n1.birthTime, n2.birthTime)
check('★老档补周期稳定', `${n1.cycleDays}/${n1.periodDays}`, `${n2.cycleDays}/${n2.periodDays}`)
check('老档补寿元 = 80 ×（1 ± 5%）', n1.lifespanYears, wifeLifespanOf(oldWife))
const profile1 = legacyWifeProfile(oldWife)
check('legacyWifeProfile 与 normalizeWifeOnLoad 同源', profile1.cycleDays, n1.cycleDays)

const tooOld = {
  id: 'w_old2',
  name: '老妪',
  status: 'idle',
  birthTime: -81 * 365 * DAY_MS,
  lifespanYears: 80
}
check('★81 岁老档读档即老死', normalizeWifeOnLoad(tooOld, 0).status, 'passed_away')
const fullyOld = {
  id: 'w_old3',
  name: '老妪三',
  status: 'idle',
  birthTime: -81 * 365 * DAY_MS,
  lifespanYears: 80,
  cycleStartTime: 0,
  cycleDays: 30,
  periodDays: 5
}
check(
  '★字段齐全但已超龄也会老死（不是只有补字段时才判）',
  normalizeWifeOnLoad(fullyOld, 0).status,
  'passed_away'
)
check(
  '怀孕中到寿元顺延，不立刻老死',
  normalizeWifeOnLoad({ ...tooOld, status: 'pregnant', statusEndTime: 10 * DAY_MS }, 0).status,
  'pregnant'
)

const newPreg = {
  status: 'pregnant',
  pregnancyDays: 100,
  statusEndTime: 95 * DAY_MS,
  pregnancyStartTime: -5 * DAY_MS
}
check('孕期 100 天的新档不被折算', normalizePregnancy(newPreg, 0).pregnancyDays, 100)

// ---------- 8a3. 「叮」通知：发生在有喜当晚（2026-10-19）----------
clearDingListeners()
const dingGot = []
const offDing = onDing(payload => dingGot.push(payload))
emitDing({ count: 1, names: ['萧金桂'] })
check('叮：订阅者收到事件', dingGot.length, 1)
check(
  '叮：单胎文案 = 子嗣加一',
  formatDingText({ count: 1, names: ['萧金桂'] }).message,
  '宿主您好，系统显示您子嗣加一，请注意查看'
)
check(
  '叮：孕育中名单格式',
  formatDingText({ count: 1, names: ['萧金桂', '丁赛喜'] }).rollCall,
  '孕育中子嗣：萧金桂（1），丁赛喜（1）！'
)
check(
  '叮：多胎用数字',
  formatDingText({ count: 2, names: ['a', 'b'] }).message,
  '宿主您好，系统显示您子嗣加2，请注意查看'
)
check('叮：空名单显示暂无', formatDingText({ count: 1, names: [] }).rollCall, '孕育中子嗣：暂无！')
offDing()
emitDing({ count: 1 })
check('叮：退订后不再收到', dingGot.length, 1)
clearDingListeners()

// 挑人规则
const mkWife = (id, affinity, rank, last = null, status = 'idle') => ({
  id,
  name: id,
  affinity,
  rank,
  status,
  lastInteractionTime: last
})
const POOL = [
  mkWife('a', 90, 3, 500),
  mkWife('b', 80, 4, 100),
  mkWife('c', 70, 4, null),
  mkWife('d', 60, 3, 300),
  mkWife('e', 50, 4, null),
  mkWife('f', 40, 3, 900),
  mkWife('g', 30, 3, 800),
  mkWife('h', 20, 3, 700)
]
const idsOf = list => list.map(w => w.id)

check('自动规则只有三种（自定义顺序留后）', JSON.stringify(AUTO_RULES), JSON.stringify(['relation', 'rank', 'robin']))
check('规则·优先高好感', idsOf(sortWivesByRule(POOL, 'relation')).slice(0, 4).join(''), 'abcd')
check('规则·优先高位阶（同位阶比好感）', idsOf(sortWivesByRule(POOL, 'rank')).slice(0, 5).join(''), 'bcead')
check('规则·平均分配（最久没轮到的优先，没互动过的最先）', idsOf(sortWivesByRule(POOL, 'robin')).slice(0, 4).join(''), 'cebd')

// ⚠ 2026-12-02 定稿：**无保底**（fatigueThreshold = 0）—— 145 体力 → 7 人，
// 剩的 5 点不够再排一位；晚间槽位上限 12（18:00 → 06:00，1h/次）。
check('★无保底：145 体力挑 7 人（floor(145/20)）', pickAutoWives({ wives: POOL, rule: 'relation', energy: 145 }).length, 7)
check(
  '★无保底：剩余体力 < 一次互动成本（5 < 20）',
  145 - pickAutoWives({ wives: POOL, rule: 'relation', energy: 145 }).length * COURT.energy.perInteraction <
    COURT.energy.perInteraction,
  true
)
check('体力 45 → 2 人（floor(45/20)）', pickAutoWives({ wives: POOL, rule: 'relation', energy: 45 }).length, 2)
check('体力 30 → 1 人', pickAutoWives({ wives: POOL, rule: 'relation', energy: 30 }).length, 1)
check('★体力不够一位（19）→ 不挑', pickAutoWives({ wives: POOL, rule: 'relation', energy: 19 }).length, 0)
check('体力 0 → 不挑', pickAutoWives({ wives: POOL, rule: 'relation', energy: 0 }).length, 0)
{
  // 晚间槽位上限：18:00 → 06:00 共 12h，1h/次 ⇒ 体力再多也只排 12 位
  const MANY = Array.from({ length: 30 }, (_, i) => mkWife('z' + i, 50, 3, null))
  check('★晚间 12 槽封顶：382 体力 + 30 位待孕 → 12 人', pickAutoWives({ wives: MANY, rule: 'relation', energy: 382 }).length, 12)
  check('★上限不是体力：382 体力若按 20/位本可排 19 人', Math.floor(382 / COURT.energy.perInteraction), 19)
}
check(
  '★候选人不够时按实际人数封顶',
  pickAutoWives({ wives: POOL.slice(0, 3), rule: 'relation', energy: 145 }).length,
  3
)
check(
  '★已孕 / 产后恢复的不参与自动挑人',
  pickAutoWives({
    wives: [...POOL, mkWife('x', 99, 4, null, 'pregnant'), mkWife('y', 99, 4, null, 'recovering')],
    rule: 'relation',
    energy: 145
  }).includes('x'),
  false
)
check(
  '挑人是按规则取前 N 个（不是随机）',
  pickAutoWives({ wives: POOL, rule: 'relation', energy: 145 }).join(''),
  'abcdefg'
)

const court0 = buildInitialInnerCourt()
check('开局预置 侍妾 8 位', court0.wives.length, 8)
check(
  '★开局 8 位姓名与设计 §13.2 逐字一致',
  court0.wives.map(w => w.name).join(','),
  '萧金桂,丁赛喜,冯珠儿,叶梨儿,丁金宝,林多儿,黄娇,冯大妮'
)
check('★开局全部「待孕」（冯珠儿的例假 / 冯大妮的已孕本批不做）', court0.wives.every(w => w.status === 'idle' && w.statusEndTime === null), true)
check('开局位阶落在 P3/P4', court0.wives.every(w => w.rank === 3 || w.rank === 4), true)
check('开局好感都在 0-100', court0.wives.every(w => w.affinity >= 0 && w.affinity <= 100), true)
check('★开局体力是满的（spentToday 0 ⇒ 上限即当前值）', court0.energy.spentToday, 0)
check('★开局默认自动模式（内宅不暂停时间，主要体验是看它自己跑）', court0.nightMode, 'auto')
check('开局自动规则 = 优先高好感', court0.autoRule, 'relation')
check('开局流水账为空', court0.interactionLog.length, 0)
const off0 = buildInitialOffspring()
check('开局无子嗣', off0.list.length, 0)
check('开局抽卡计数归零', off0.gacha.totalDraws === 0 && off0.gacha.pityNoRoot === 0, true)
check('开局无待确认诞生', off0.pendingBirthIds.length, 0)

// 池完整性 —— 防死代码
check('本命池 四档都非空', ['low', 'mid', 'high', 'top'].every(q => FATE_POOL[q]?.length > 0), true)
const ALL_FATES = Object.values(FATE_POOL).flat()
check('★本命池元素全在 ELEMENTS 里', ALL_FATES.every(f => f.element in ELEMENTS), true)
const KIND_WHITELIST = ['灵兽', '器物', '草木', '杂物']
check('★本命池 kind 词汇统一', ALL_FATES.every(f => KIND_WHITELIST.includes(f.kind)), true)
check('本命池里存在「灵兽」与「器物」档', ALL_FATES.some(f => f.kind === '灵兽') && ALL_FATES.some(f => f.kind === '器物'), true)
check('词条池 三档都非空', ['normal', 'rare', 'legend'].every(g => TRAIT_POOL[g]?.length > 0), true)
check('抽奖位阶权重合计 = 1', Object.values(COURT.gacha.rankWeights).reduce((a, b) => a + b, 0), 1)
check('抽奖位阶只出 P1-P3（本批可达段）', Object.keys(COURT.gacha.rankWeights).every(k => Number(k) <= COURT.rankReachableMax), true)
check('内宅上限 ≥ 开局人数', COURT.gacha.householdCap >= PRESET_WIVES.length, true)
// P55-b：筑基后池子换成 P9 练气女修（《时间刻度修订方案》§二 #5 / §4.6）
check('筑基后池位阶权重合计 = 1', Object.values(COURT.gacha.cultivatorRankWeights).reduce((a, b) => a + b, 0), 1)
check('筑基后池只出 P9（练气女修）', Object.keys(COURT.gacha.cultivatorRankWeights).join(','), '9')
const halfRng = () => 0.5
check('练气期纳妾：位阶落回 P1–P3', generateMaiden({ rng: halfRng }).rank <= 3, true)
check('筑基后纳妾：位阶 = P9', generateMaiden({ rng: halfRng, ascended: true }).rank, 9)
check(
  '筑基后纳妾：来源文案可区分',
  generateMaiden({ rng: halfRng, ascended: true }).sourceDetail,
  '筑基后纳妾'
)
check(
  '筑基后纳妾：寿元按 P9 = 120 岁（±5% 随机）',
  close(generateMaiden({ rng: halfRng, ascended: true }).lifespanYears, 120, 120 * 0.05 + 1e-9),
  true
)

// 原作指定侍妾全名通道（2026-12-23 #46 第三节，纯名字不改数值）
check(
  '原作指定名 13 位与开局预置 8 位不重名',
  ORIGINAL_WIFE_NAMES.every(n => !PRESET_WIVES.some(w => w.name === n)),
  true
)
check('纳妾命中原作指定名（rng=0 → 首位）', generateMaiden({ rng: () => 0 }).name, ORIGINAL_WIFE_NAMES[0])
check('纳妾未命中时走随机组合名', ORIGINAL_WIFE_NAMES.includes(generateMaiden({ rng: halfRng }).name), false)
check(
  '原作指定名已在府中则顺延不重复',
  generateMaiden({ rng: () => 0, existingNames: [ORIGINAL_WIFE_NAMES[0]] }).name,
  ORIGINAL_WIFE_NAMES[1]
)
const rngCalls = value => {
  let n = 0
  return { rng: () => { n++; return value }, count: () => n }
}
const cOriginal = rngCalls(0)
const cRandom = rngCalls(0.5)
generateMaiden({ rng: cOriginal.rng })
generateMaiden({ rng: cRandom.rng })
check('原作名通道不额外消耗 rng（后续抽卡结果不漂移）', cOriginal.count(), cRandom.count())

check('中文数字 1 = 一', cnNumeral(1), '一')
check('中文数字 10 = 十', cnNumeral(10), '十')
check('中文数字 11 = 十一', cnNumeral(11), '十一')
check('中文数字 20 = 二十', cnNumeral(20), '二十')
check('中文数字 21 = 二十一', cnNumeral(21), '二十一')

check('游戏天：0 秒 = 第 0 天', gameDayOf(0), 0)
check('游戏天：86400 秒 = 第 1 天', gameDayOf(86400), 1)
check('剩余天数：270 天后向上取整为 270', remainingDays(270 * 86400, 0), 270)
check('★剩余天数已过期归 0（不出现负数）', remainingDays(0, 270 * 86400), 0)

// 子嗣年龄（P12.5 列表展示）：365 天/年、30 天/月，只用于 UI
const D = GAME_SECONDS_PER_DAY
check('年龄：刚出生 = 0 天', formatOffspringAge(0, 0), '0 天')
check('年龄：29 天按天显示', formatOffspringAge(0, 29 * D), '29 天')
check('年龄：30 天 = 1 月', formatOffspringAge(0, 30 * D), '1 月')
check('年龄：59 天仍 = 1 月', formatOffspringAge(0, 59 * D), '1 月')
check('年龄：60 天 = 2 月', formatOffspringAge(0, 60 * D), '2 月')
check('年龄：365 天 = 1 岁 0 月', formatOffspringAge(0, 365 * D), '1 岁 0 月')
check('年龄：400 天 = 1 岁 1 月', formatOffspringAge(0, 400 * D), '1 岁 1 月')
check('★出生时间在未来：夹到 0 天，不出现负数', offspringAgeOf(10 * D, 0).totalDays, 0)
check('年龄结构：400 天 = 1 年 1 月 5 天', offspringAgeOf(0, 400 * D).days, 5)

// ---------- 8b'. P14 子嗣成长：仙凡双轨（设计 §7.1）----------
const mortalChild = { hasRoot: false, birthTime: 0 }
const immortalChild = { hasRoot: true, birthTime: 0 }

// 2026-10-29 P55-a：两条轨合并成 365 天/岁，边界 0 / 3650 / 5110 / 6570 / 10950
// ⚠ boundaries[0] = 0 ⇒ **出生即启蒙**，`幼年` 档从此只是历史名词
check('★出生即启蒙（boundaries[0] = 0）', offspringGrowthOf(mortalChild, 0).stageName, '启蒙')
check('凡人 3649 天 = 启蒙', offspringGrowthOf(mortalChild, 3649 * D).stageName, '启蒙')
check('凡人 3650 天 = 少年（10 岁，上工）', offspringGrowthOf(mortalChild, 3650 * D).stageName, '少年')
check('凡人 5110 天 = 青年（14 岁，婚配）', offspringGrowthOf(mortalChild, 5110 * D).stageName, '青年')
check('凡人 6570 天 = 成年（18 岁）', offspringGrowthOf(mortalChild, 6570 * D).stageName, '成年')
check('凡人 10950 天 = 中年（30 岁）', offspringGrowthOf(mortalChild, 10950 * D).stageName, '中年')
// 仙凡同龄是预期行为（「仙师老得慢」改由寿元表表达，不再用双重刻度）
check('★仙凡同龄：仙师 3650 天 = 少年', offspringGrowthOf(immortalChild, 3650 * D).stageName, '少年')
check('★仙凡同龄：仙师 6570 天 = 18 仙龄岁', offspringGrowthOf(immortalChild, 6570 * D).ageYears, 18)
check('★凡人 6570 天 = 18 仙龄岁', offspringGrowthOf(mortalChild, 6570 * D).ageYears, 18)
check('★设计示例：凡人 405 天 = 启蒙 · 1 岁 · 405/3650 天', formatOffspringGrowth(mortalChild, 405 * D), '启蒙 · 1 岁 · 405/3650 天')
check('中年没有终点（不显示 x/xx 天）', formatOffspringGrowth(mortalChild, 11000 * D), '中年 · 30 岁')
check('★脏数据：出生时间在未来 → 启蒙 0 天', formatOffspringGrowth(mortalChild, -10 * D), '启蒙 · 0 岁 · 0/3650 天')

// ---------- 8b''. 2026-10-29 P55-a：仙龄刻度统一到 365，老档两段迁移 ----------
// 迁移的唯一要求：**当前仙龄一点不变**，只是换一套刻度（子嗣/妻妾同一条公式）
check('★AGE_SCALE_VERSION = 10', AGE_SCALE_VERSION, 10)
check('★版本 0（缺失）= 15 天/岁时代', ageScaleFromPerYearOf(0), 15)
check('★版本 3（P54 实际写入）= 45 天/岁', ageScaleFromPerYearOf(3), 45)
check('版本 1 = 45 天/岁（方案占位编号）', ageScaleFromPerYearOf(1), 45)
check('版本 2 = 已是 365（只补版本号）', ageScaleFromPerYearOf(2), 365)
check('★版本 10 = 已是 365，不再迁移', ageScaleFromPerYearOf(AGE_SCALE_VERSION), 365)
check(
  '★迁移：凡女 20 岁（15 天/岁）迁完仍是 20 岁',
  wifeAgeYearsOf({ birthTime: rebaseBirthTimeOf(-20 * 15 * D, 0, 15, 365) }, 0),
  20
)
check(
  '★迁移：凡女 20 岁（P54 的 45 天/岁）迁完仍是 20 岁',
  wifeAgeYearsOf({ birthTime: rebaseBirthTimeOf(-20 * 45 * D, 0, 45, 365) }, 0),
  20
)
check(
  '★迁移：女修 18 岁（45 天/岁，与凡人同刻度）迁完仍是 18 岁',
  wifeAgeYearsOf({ rank: 9, birthTime: rebaseBirthTimeOf(-18 * 45 * D, 0, 45, 365) }, 0),
  18
)
const migNow = 900 * D
const migChildBirth = migNow - 18 * 45 * D // 45 天/岁刻度下的 18 仙龄岁
check(
  '★迁移：子嗣仙龄不变（18 岁还是 18 岁）',
  offspringGrowthOf({ hasRoot: true, birthTime: rebaseBirthTimeOf(migChildBirth, migNow, 45, 365) }, migNow).ageYears,
  18
)
check('迁移：刻度相同时 birthTime 不动', rebaseBirthTimeOf(-100 * D, 0, 365, 365), -100 * D)
check('迁移：未来时间夹到 now（不产生负年龄）', rebaseBirthTimeOf(50 * D, 10 * D, 15, 365), 10 * D)
check('迁移：birthTime 缺失 → null（调用方跳过）', rebaseBirthTimeOf(null, 10 * D, 15, 365), null)

// 收益门槛：上工 = 10 岁（youth）、婚配 = 14 岁（junior）
check('★凡人 10 岁（3650 天）可做工', canWorkOf(mortalChild, 3650 * D), true)
check('★上工前（3649 天）不能做工 —— 上工从 3 岁挪到 10 岁', canWorkOf(mortalChild, 3649 * D), false)
check('★出生即启蒙：仙师出生当天就能修炼', canCultivateOf(immortalChild, 0), true)
check('★无灵根：练气九层也不能出战', canFightOf({ ...mortalChild, realmLevel: 9 }, 6570 * D), false)
check('★有灵根：练气一层不能出战', canFightOf({ ...immortalChild, realmLevel: 1 }, 3650 * D), false)
check('★有灵根：练气二层可出战', canFightOf({ ...immortalChild, realmLevel: 2 }, 3650 * D), true)
check('★青年（5110 天）可婚配', canMarryOf(mortalChild, 5110 * D), true)
check('★少年（5109 天）不可婚配', canMarryOf(mortalChild, 5109 * D), false)
check('★陨落子嗣不参与婚配', canMarryOf({ ...mortalChild, status: 'fallen' }, 999 * D), false)
check('★陨落子嗣不能出战', canFightOf({ ...immortalChild, realmLevel: 9, status: 'fallen' }, 999 * D), false)

// ---------- 2026-10-20 子嗣修炼（设计 §15.2；2026-10-29 P55-a 放开到 18 级）----------
check('境界名：0 = 未启灵', offspringRealmNameOf(0), '未启灵')
check('境界名：1 = 练气一层', offspringRealmNameOf(1), '练气一层')
check('境界名：9 = 练气九层', offspringRealmNameOf(9), '练气九层')
check('★境界名：12 = 筑基二层（2026-10-30 起 30 级表）', offspringRealmNameOf(12), '筑基二层')
check('★境界名：20 = 筑基十层', offspringRealmNameOf(20), '筑基十层')
check('★境界名：21 = 金丹一层（旧版到这里是 undefined）', offspringRealmNameOf(21), '金丹一层')
check('★境界名：30 = 金丹十层（maxLevel）', offspringRealmNameOf(30), '金丹十层')
check('★境界名：超过 30 钳到金丹十层', offspringRealmNameOf(31), '金丹十层')

const singleRoot = { hasRoot: true, rootCount: 1, realmLevel: 1, cultivation: 0 }
const fiveRoot = { hasRoot: true, rootCount: 5, realmLevel: 1, cultivation: 0 }
// B14-c #7：全局基准 k = 0.80 —— 没建传功阁 / 没匹配到的子嗣也一起吃
check('★单灵根练气一层日增 2.56 修为（2 × 1.6 × k 0.8）', offspringCultivationGainOf(singleRoot), 2.56)
check('★五灵根练气一层日增 0.1024 修为（系数 1.00 → 0.04）', offspringCultivationGainOf(fiveRoot), 2 * 0.04 * 1.6 * 0.8)
check('练气二层日增 = 一层 ×1.2（2026-10-27 与 spiritRate 同速）', offspringCultivationGainOf({ ...singleRoot, realmLevel: 2 }), 3.072)
check('练气一层升级需 70 修为（桂冈同层上限）', offspringLevelCostOf(1), 70)
check('练气二层升级需 150 修为', offspringLevelCostOf(2), 150)
check('练气八层升级需 3000 修为（与桂冈同源）', offspringLevelCostOf(8), 3000)
// 2026-10-29 P55-a：筑基起加税；2026-10-30 改「按境界段两档」（筑基 ×7.8 / 金丹 ×39.6）
check('★练气十层仍不加税：8500', offspringLevelCostOf(10), 8500)
check('★筑基一层加税 ×7.8：9100 → 70980', offspringLevelCostOf(11), 70980)
check('★筑基十层仍走筑基档：21450 × 7.8', offspringLevelCostOf(20), 21450 * 7.8)
check('★金丹一层走金丹档：37230 × 39.6', offspringLevelCostOf(21), 37230 * 39.6)
check('★金丹十层加税 ×39.6：121080 → 4794768', offspringLevelCostOf(30), 121080 * 39.6)
// 每级耗时必须随层数增长（旧曲线恒 31 天，导致子嗣从六层左右反超桂冈）
const offspringDaysPerLevel = lv =>
  offspringLevelCostOf(lv) / offspringCultivationGainOf({ hasRoot: true, rootCount: 1, realmLevel: lv })
check(
  `每级耗时随层数增长（一层 ${offspringDaysPerLevel(1).toFixed(1)} 天 → 八层 ${offspringDaysPerLevel(8).toFixed(1)} 天）`,
  offspringDaysPerLevel(8) > offspringDaysPerLevel(1) * 5,
  true
)
check('无灵根日增 0', offspringCultivationGainOf({ hasRoot: false }), 0)

// ---------- 2026-10-28 B7：子嗣配给同参（家族按本命挑最好的那件）----------
const boarChild = { hasRoot: true, rootCount: 1, realmLevel: 1, fates: [{ id: 'boar_2' }] }
const jadeChild = { hasRoot: true, rootCount: 1, realmLevel: 1, fates: [{ id: 'taotie_jade' }] }
const emptyChild = { hasRoot: true, rootCount: 1, realmLevel: 1, fates: [{ id: 'cao_huichun_1' }] }
check('★配给：家里正好有他本命那件 → 1.0', offspringCompanionFitOf(boarChild, ['boar_2']), 1)
check(
  '★配给：只撞中「猪 + 灵兽」= 0.394（子嗣看的是他自己本命的标签）',
  offspringCompanionFitOf(boarChild, ['wu_li_zhu_yao']),
  0.65 / 1.65
)
check('★配给：家里只有盾 → 玉牌本命 0.541', offspringCompanionFitOf(jadeChild, ['taotie_shield']), 1.65 / 3.05)
check('★配给：本命对不上任何一件 = 0（没有保底）', offspringCompanionFitOf(emptyChild, ['taotie_shield']), 0)
check('配给：家里没东西 = 0', offspringCompanionFitOf(boarChild, []), 0)
check(
  '★配给：多本命取最高的那个（回春草 0 / 猪 1.0）',
  offspringCompanionFitOf({ ...boarChild, fates: [{ id: 'cao_huichun_1' }, { id: 'boar_2' }] }, ['boar_2']),
  1
)
check(
  '★配给：家里东西变多只会涨不会跌',
  offspringCompanionFitOf(emptyChild, ['taotie_shield', 'boar_2']) >=
    offspringCompanionFitOf(emptyChild, ['taotie_shield']),
  true
)
// P62 阶段 K（2026-11-15）：supply 缓存从「数组引用」升级成「引用 + 内容签名」。
// 影子 store 每块新建数组，内容没变时必须继续命中；内容变了必须重建。
const sigSupply = ['boar_2']
check('★缓存：同一份 supply = 1.0', offspringCompanionFitOf(boarChild, sigSupply), 1)
check('★缓存：新数组内容相同 → 仍命中 = 1.0', offspringCompanionFitOf(boarChild, ['boar_2']), 1)
check(
  '★缓存：内容变了要重建（单件 supply 与直算同值）',
  offspringCompanionFitOf(boarChild, ['taotie_shield']),
  companionHarmonyOf('taotie_shield', 'boar_2').fit
)
check('★缓存：换回来又是 1.0（重建不残留）', offspringCompanionFitOf(boarChild, ['boar_2']), 1)
check(
  '日增接入配给：0.394 → 一层 2 × 1.394 × 0.8 = 2.2303',
  offspringCultivationGainOf(boarChild, undefined, 0.65 / 1.65),
  2 * (1 + 0.65 / 1.65) * 0.8
)
check(
  '日增接入配给：0 → 一层 1.6 修为（比旧固定 0.6 的 2.56 少一大截，收益减少已登记）',
  offspringCultivationGainOf(emptyChild, undefined, 0),
  2 * 0.8
)
check('不传配给时走老口径 0.6（仅老档回填）', offspringCultivationGainOf(singleRoot), 2.56)

const day1 = advanceCultivationOf(singleRoot)
check(
  '修炼一天：练气一层 2.56 修为、未升级',
  `${day1.level}|${day1.progress.toFixed(2)}|${day1.leveled}`,
  '1|2.56|false'
)
const dayBreak = advanceCultivationOf({ ...singleRoot, cultivation: 69 })
check(
  '修为满 70：晋练气二层、余 1.56',
  `${dayBreak.level}|${dayBreak.progress.toFixed(2)}|${dayBreak.leveled}`,
  '2|1.56|true'
)
const dayMax = advanceCultivationOf({ ...singleRoot, realmLevel: 30, cultivation: 0 })
check('★金丹十层封顶：不再涨修为', `${dayMax.level}|${dayMax.gained}|${dayMax.maxed}`, '30|0|true')

const rootedEarly = { hasRoot: true, birthTime: 0 }
check('★出生即可修炼（启蒙 0 岁）', canCultivateOf(rootedEarly, 0), true)
check('无灵根不能修炼', canCultivateOf(mortalChild, 999 * D), false)
check('陨落子嗣不能修炼', canCultivateOf({ ...rootedEarly, status: 'fallen' }, 999 * D), false)

// ---------- B14-c #6 修炼位（2026-11-04）----------
check('★修炼位：木屋未建照给基础 50', cultivationSlotsOf(0), 50)
// 2026-11-04 按真实档（筑基巅峰 / 115 有灵根）重标：每级 +10 → +25
check('★修炼位：木屋 Lv1 = 50 + 25 = 75', cultivationSlotsOf(1), 75)
check('★修炼位：木屋 Lv3 = 50 + 3×25 = 125（覆盖 115 子嗣）', cultivationSlotsOf(3), 125)
check('修炼位：脏数据 / null 按未建算', cultivationSlotsOf(null), 50)
check('修炼位：负数等级不扣名额', cultivationSlotsOf(-2), 50)

const aptChild = (rootCount, realmLevel = 1, birthTime = 0, id = '') => ({
  hasRoot: true,
  rootCount,
  realmLevel,
  birthTime,
  id,
  status: 'alive'
})
check(
  '★资质降序：单灵根排在五灵根之前',
  compareCultivationPriorityOf(aptChild(1, 1, 0, 'a'), aptChild(5, 1, 0, 'b')) < 0,
  true
)
check(
  '同资质按当前境界降序',
  compareCultivationPriorityOf(aptChild(1, 5), aptChild(1, 3)) < 0,
  true
)
check(
  '同资质同境界按出生早者优先（结果稳定，不逐日轮换）',
  compareCultivationPriorityOf(aptChild(1, 1, 100), aptChild(1, 1, 50)) > 0,
  true
)

const slotKids = [aptChild(5, 1, 0, 'w5'), aptChild(1, 1, 0, 'w1'), aptChild(3, 1, 0, 'w3')]
const pick2 = pickCultivatorIdsOf(slotKids, 2, { nowGameSeconds: 0 })
check('★名额 2：按资质取前 2（单 / 三灵根）', [...pick2.ids].join(','), 'w1,w3')
check('名额 2：候补 1 人', pick2.benched, 1)
check('名额 0：谁都不练', pickCultivatorIdsOf(slotKids, 0, { nowGameSeconds: 0 }).ids.size, 0)
check(
  '★满级（金丹十层）不占名额',
  pickCultivatorIdsOf([aptChild(1, 30, 0, 'max')], 1, { nowGameSeconds: 0 }).eligible,
  0
)
check(
  '历练出去的人不占名额（修为由历练结算）',
  pickCultivatorIdsOf(slotKids, 1, {
    excludedIds: new Set(['w1']),
    nowGameSeconds: 0
  }).ids.has('w1'),
  false
)
check(
  '无灵根不进修炼位池',
  pickCultivatorIdsOf([{ ...mortalChild, id: 'm' }], 5, { nowGameSeconds: 0 }).eligible,
  0
)

// ---------- B14-c #7 传功阁（2026-11-05，《模块四》§十三）----------
check('★功法品阶分：T1 下品 = 0', libraryArtScoreOf(QI_ART_MAP.suichen_ji), 0)
check('★功法品阶分：T3 上品 = 8', libraryArtScoreOf(QI_ART_MAP.yuan_ming), 8)
// ⚠ 公式 `3×(阶−1)+品序` 的实际上限是 **12**（T4 极品），`scoreMax = 15` 只做归一化；
//   设计稿原表把 12/15 两格写早了，已按公式更正（《模块四》§13.4）。
check('★功法品阶分：T3 极品 = 9', libraryArtScoreOf(QI_ART_MAP.gengjin_bumie), 9)
check('★功法品阶分：T4 极品 = 12（公式上限，不是 15）', libraryArtScoreOf(QI_ART_MAP.jiuyang_yuanying), 12)
check('★功法系数：score 0 = 1.00', libraryArtCoefOf(QI_ART_MAP.suichen_ji), 1)
check('★功法系数：T3 极品 = 1.06（现实锚点，×Lv3 = 1.166）', libraryArtCoefOf(QI_ART_MAP.gengjin_bumie), 1.06)
check('★功法系数：score 12 = 1.08（线性，不是 1.12^score）', libraryArtCoefOf(QI_ART_MAP.jiuyang_yuanying), 1.08)
check('功法系数：score 8 = 1.0533', close(libraryArtCoefOf(QI_ART_MAP.yuan_ming), 1 + (0.1 * 8) / 15), true)
check('★等级倍率：Lv1 = 1.00', libraryLevelMultOf(1), 1)
check('★等级倍率：Lv3 = 1.10', libraryLevelMultOf(3), 1.1)
check('等级倍率：未建（0 级）也按 1.0', libraryLevelMultOf(0), 1)
check('★b 算术上限：T4 极品 × Lv3 = 1.188', offspringLibraryCoefOf({ libraryArtId: 'jiuyang_yuanying' }, 3), 1.08 * 1.1)
check('没学功法 = 1.0（不给任何加成）', offspringLibraryCoefOf({ libraryArtId: null }, 3), 1)

const fireChild = { hasRoot: true, roots: ['fire'] }
const woodChild = { hasRoot: true, roots: ['wood'] }
const noRootChild = { hasRoot: false, roots: [] }
check('★无灵根：池子恒空（凡人学不了功法）', libraryArtPoolOf(noRootChild, ['gui_blood']).length, 0)
check('★灵根不匹配：火系功法不给木灵根', libraryArtPoolOf(woodChild, ['gui_blood']).length, 0)
check(
  '★灵根匹配：火灵根可学火系 / 通用功法',
  libraryArtPoolOf(fireChild, ['gui_blood', 'beast_roar', 'tongming_jing'])
    .map(a => a.id)
    .join(','),
  'gui_blood,tongming_jing'
)
check('★没匹配不兜底：抽不到就返回 null', pickArtForChildOf(woodChild, ['gui_blood'], () => 0), null)
check(
  '★只从匹配的池里抽（rng 0 取池首）',
  pickArtForChildOf(fireChild, ['beast_roar', 'gui_blood'], () => 0)?.id,
  'gui_blood'
)
check(
  '★日增乘功法 b：火灵根学火系中品（score 1）× Lv3',
  offspringCultivationGainOf({ ...singleRoot, libraryArtId: 'gui_blood' }, undefined, 0.6, 3),
  2 * 1.6 * 0.8 * (1 + 0.1 / 15) * 1.1
)
check(
  '★等级实时生效：Lv3 比 Lv1 快 10%',
  close(
    offspringLibraryCoefOf({ libraryArtId: 'gui_blood' }, 3) /
      offspringLibraryCoefOf({ libraryArtId: 'gui_blood' }, 1),
    1.1
  ),
  true
)

// 老档回填：按「启蒙后过了多少游戏天」逐级累加（`legacyCultivationLevelOf`）
// ⚠ P55-a 起 `totalDays` 已是真实天数，不再折回旧刻度（`/ AGE_SCALE` 已删）。
// 单灵根 + fallback 同参 0.6 + 传功阁 k 0.8：一层 70/2.56 = 27.3 天、二层 +48.8、三层 +81.4 ……
// （2026-11-05 B14-c #7 起 k=0.8 一并进历史回填，210 天从练气五层落到四层）
check('老档回填：出生当天 = 练气一层', legacyCultivationLevelOf(rootedEarly, 0), 1)
check('老档回填：启蒙后 210 天 = 练气四层', legacyCultivationLevelOf(rootedEarly, 210 * D), 4)
check('老档回填：1260 天（3.5 仙龄岁）= 练气九层', legacyCultivationLevelOf(rootedEarly, 1260 * D), 9)
check('老档回填：无灵根 = 0', legacyCultivationLevelOf(mortalChild, 999 * D), 0)

// ---------- 2026-10-20 家族工作（设计 §8，MVP 6 岗）----------
const mortalBoy = { hasRoot: false, gender: 'male', birthTime: 0, status: 'alive' }
const mortalGirl = { hasRoot: false, gender: 'female', birthTime: 0, status: 'alive' }
// 2026-10-29 P55-a：上工门槛从 13 岁下调到 10 岁（与 `growth.workStage = 'youth'` 对齐）
check('★无灵根男子满 10 岁（3650 天）可做工', canDoFamilyJobOf(mortalBoy, 3650 * D), true)
check('★无灵根男子 9 岁（3649 天）不能做工', canDoFamilyJobOf(mortalBoy, 3649 * D), false)
check('有灵根子嗣不做工', canDoFamilyJobOf({ ...mortalBoy, hasRoot: true }, 9999 * D), false)
// 女儿 14 岁（婚配阶段）起外嫁；10~13 岁这段上工窗口是**新开出来的**
check('★女儿 10 岁已能做工（婚配前）', canDoFamilyJobOf(mortalGirl, 3650 * D), true)
check('★女儿满 14 岁（5110 天）已外嫁、不做工', canDoFamilyJobOf(mortalGirl, 5110 * D), false)
check('陨落子嗣不做工', canDoFamilyJobOf({ ...mortalBoy, status: 'fallen' }, 999 * D), false)
check('岗位表 6 个（只开经济岗）', FAMILY_JOBS.length, 6)
check('账房日产出 0.5 一阶灵石', familyJobOutputOf(familyJobById('accountant')).spiritual, 0.5)
check('灵田佃农日产 1 灵草', familyJobOutputOf(familyJobById('farmer')).herbs, 1)
// 2026-12-02（批次 17 #23）：凡俗法器没有出口 ⇒ 工坊匠人改为按回收价直接折灵石
check('工坊匠人日产 2 灵石（法器折卖）', familyJobOutputOf(familyJobById('artisan')).spiritual, 2)
check('工坊匠人不再产实物法器', familyJobOutputOf(familyJobById('artisan')).forgeItems, 0)
check('未知岗位产出全 0', familyJobOutputOf(familyJobById('nope')).spiritual, 0)
// 2026-11-22 S2 · 引导触点 6：红点 / 气泡口径 = 能上工 + 没排岗（只算无灵根）
const pendingAt = (list, now) => pendingJobOffspringOf(list, now).length
check(
  '★待安排：10 岁无灵根无岗 = 1 人',
  pendingAt([{ ...mortalBoy, id: 'a' }], 3650 * D),
  1
)
check(
  '★待安排：已排岗不计',
  pendingAt([{ ...mortalBoy, id: 'a', job: 'farmer' }], 3650 * D),
  0
)
check(
  '★待安排：有灵根 10 岁不计（红点会永远消不掉）',
  pendingAt([{ ...mortalBoy, id: 'a', hasRoot: true }], 3650 * D),
  0
)
check(
  '★待安排：未满 10 岁不计',
  pendingAt([{ ...mortalBoy, id: 'a' }], 3649 * D),
  0
)

// 2026-12-22 #34：乡侯府 Lv.3 开放自动排班（手动一键与日循环共用同一算法）
check('自动排班开放条件 = 乡侯府 Lv.3', AUTO_FAMILY_JOB_MANOR_LEVEL, 3)
check('自动排班：乡侯府 Lv.2 未开放', autoFamilyJobUnlockedOf(2), false)
check('自动排班：乡侯府 Lv.3 已开放', autoFamilyJobUnlockedOf(3), true)
const autoList = [
  { ...mortalBoy, id: 'auto_a', traits: [{ jobId: 'miner' }] },
  { ...mortalBoy, id: 'auto_b' },
  { ...mortalBoy, id: 'auto_c', hasRoot: true },
  { ...mortalBoy, id: 'auto_d', job: 'farmer' }
]
check('自动排班：只给能上工且无岗者排（2 人）', assignFamilyJobsOf(autoList, 3650 * D), 2)
check('自动排班：词条优先（体健 → 矿场监工）', autoList[0].job, 'miner')
check('自动排班：其余按人少均摊落进 6 岗', FAMILY_JOBS.some(j => j.id === autoList[1].job), true)
check('自动排班：有灵根不排', autoList[2].job, undefined)
check('自动排班：已排岗不被覆盖', autoList[3].job, 'farmer')
check('自动排班：幂等（再跑一次 0 人）', assignFamilyJobsOf(autoList, 3650 * D), 0)

// ---------- 2026-10-20 子嗣历练（《探索系统》§七）----------
check('历练配置缺省 = 仅打坐', expeditionModeOf({}), 'cultivate')
check('未知配置退回仅打坐', expeditionModeOf({ expeditionMode: 'nope' }), 'cultivate')
check('三档配置', EXPEDITION_MODES.length, 3)
check('仅探索探索占比 1', expeditionExploreShareOf('explore'), 1)
check('综合探索占比 0.5', expeditionExploreShareOf('mixed'), 0.5)
check('仅打坐探索占比 0', expeditionExploreShareOf('cultivate'), 0)

const expChild = {
  id: 'exp1',
  name: '桂一',
  hasRoot: true,
  rootCount: 1,
  realmLevel: 2,
  cultivation: 0,
  birthTime: 0,
  status: 'alive',
  expeditionMode: 'explore'
}
check('练气二层可历练', canExpeditionOf(expChild, 999 * D), true)
check('练气一层不能历练', canExpeditionOf({ ...expChild, realmLevel: 1 }, 999 * D), false)
check('无灵根不能历练', canExpeditionOf({ ...expChild, hasRoot: false }, 999 * D), false)
check('陨落子嗣不能历练', canExpeditionOf({ ...expChild, status: 'fallen' }, 999 * D), false)

// 地图按子嗣自己的境界选最高可去图（用户 2026-10-20 拍板）
check('练气二层去 T1', expeditionMapOf({ realmLevel: 2 })?.id, 'changling_xiangwai')
check('练气三层去 T2', expeditionMapOf({ realmLevel: 3 })?.id, 'zhulieren_shankou')
check('练气六层去 T3', expeditionMapOf({ realmLevel: 6 })?.id, 'changling_guanwai')
check('练气九层去 T4', expeditionMapOf({ realmLevel: 9 })?.id, 'feiying_zhenwai')

// 简化池：五类、权重 39/22/11/17/11，合计 100；无奇遇/叙事/宝匣/功法
const childTableSum = locations.map(location =>
  childEventWeightTable(location).reduce((sum, row) => sum + row.weightPct, 0)
)
check('每张图子嗣权重都合计 100', childTableSum.every(sum => Math.abs(sum - 100) < 1e-9), true)
check(
  '简化池只含五个大类',
  locations.every(location =>
    childEventWeightTable(location).every(row => CHILD_CATEGORY_ORDER.includes(row.event.category))
  ),
  true
)
const childPool = locations.flatMap(location =>
  childEventWeightTable(location).map(row => row.event)
)
check('子嗣池不产宝匣', childPool.every(event => !event.reward?.chest), true)
check('子嗣池不产功法', childPool.every(event => !event.reward?.art), true)
check('简化池权重 39/22/11/17/11', JSON.stringify(CHILD_CATEGORY_WEIGHTS), '{"nothing":39,"gatherHerb":22,"gatherMaterial":11,"battle":17,"pickup":11}')

// 日结：仅探索 9/10 次交替（12 × 0.8 = 9.6），修为 = 纯打坐 ×80%
const expDay1 = resolveOffspringExpeditionDay({ child: expChild, now: 500 * D, rng: () => 0 })
check('仅探索第一天结算 9 个事件', expDay1.result.events, 9)
check('仅探索第一天事件余数 0.6', Number(expDay1.patch.expeditionCredit.toFixed(2)), 0.6)
check('仅探索修为 = 纯打坐 ×80%（k 0.8 后 3.84 → 3.07 → 2.46）', Number(expDay1.result.cultivationGain.toFixed(2)), 2.46)
const expDay2 = resolveOffspringExpeditionDay({
  child: { ...expChild, ...expDay1.patch },
  now: 501 * D,
  rng: () => 0
})
check('仅探索第二天补到 10 个事件', expDay2.result.events, 10)

const mixedDay = resolveOffspringExpeditionDay({
  child: { ...expChild, expeditionMode: 'mixed' },
  now: 500 * D,
  rng: () => 0
})
check('综合第一天结算 4 个事件', mixedDay.result.events, 4)
check('综合修为 = 纯打坐 ×90%', Number(mixedDay.result.cultivationGain.toFixed(2)), 2.76)

const pureDay = resolveOffspringExpeditionDay({
  child: { ...expChild, expeditionMode: 'cultivate' },
  now: 500 * D,
  rng: () => 0
})
check('仅打坐不出门', pureDay.result.events, 0)
check('仅打坐修为 100%', Number(pureDay.result.cultivationGain.toFixed(2)), 3.07)

// 2026-11-26 #2：老档残留的 injuryDays 不再停摆 —— 照常探索、照常打坐，并顺手清 0
const injuredDay = resolveOffspringExpeditionDay({
  child: { ...expChild, injuryDays: 1 },
  now: 500 * D,
  rng: () => 0
})
check('老档养伤记录不再停止探索', injuredDay.result.events, 9)
check('老档养伤记录不再停止打坐', Number(injuredDay.result.cultivationGain.toFixed(2)), 2.46)
check('读档后 injuryDays 清零', injuredDay.patch.injuryDays, 0)

// 战败：第一次掷到战斗（0.75 → battle 17% 区间），第二次掷输（0.99 ≥ 90% 胜率）
const loseQueue = [0.75, 0.99]
const lostDay = resolveOffspringExpeditionDay({
  child: expChild,
  now: 500 * D,
  rng: () => loseQueue.shift() ?? 0
})
check('战败后继续结算当天剩余事件', lostDay.result.events, 9)
check('战败记 1 负', lostDay.result.losses, 1)
check('战败不再产生养伤', lostDay.patch.injuryDays, 0)
check('战败后照常打坐', Number(lostDay.result.cultivationGain.toFixed(2)), 2.46)

// 同时历练上限 10，境界高者优先
const manyChildren = Array.from({ length: 12 }, (_, i) => ({
  ...expChild,
  id: `c${i}`,
  birthTime: i,
  realmLevel: 2 + (i % 8)
}))
const pickedChildren = pickExpeditionChildren(manyChildren, 999 * D)
check('同时历练上限 10 人', pickedChildren.length, 10)
check('超上限时境界高者优先', pickedChildren.every(child => child.realmLevel > 2), true)
check('子嗣初始带历练报表字段', buildInitialOffspring().expeditionReport, null)

// ---------- 8b''. P14 繁育：配偶 / 受孕 / 节流（设计 §7.4）----------
const mortalSon = { hasRoot: false, gender: 'male' }
const rootedSon = { hasRoot: true, gender: 'male', rootCount: 3 }
const spouseM = generateSpouse({ child: mortalSon, rng: () => 0 })
const spouseC = generateSpouse({ child: rootedSon, rng: () => 0 })
// 名字池 2026-11-19 扩成「50 姓 + 100 单字 + 50 双字」，rng=0 取池首：
// 凡女 = 赵 + 桃（单字池首），女修 = 苏 + 清（单字池首）
check('无灵根儿子 → 凡女 P1（pregCoef 1.0）', `${spouseM.name}|${spouseM.rank}|${spouseM.pregCoef}`, '赵桃|1|1')
check('有灵根儿子 → 女修 P7（pregCoef 0.9）', `${spouseC.name}|${spouseC.rank}|${spouseC.pregCoef}`, '苏清|7|0.9')
check('配偶不入侍妾池：只是个普通对象（没有 status 字段）', 'status' in spouseM, false)

// 配偶灵根（P15.5(b)）：随机、但不优于子孙
check('无灵根儿子的配偶 → 无灵根', spouseM.rootCount, 0)
check('有灵根儿子的配偶 → 灵根属性数量 = rootCount', spouseC.roots.length, spouseC.rootCount)
check('三灵根儿子 + rng 0 → 配偶三灵根（下限）', spouseC.rootCount, 3)
check('三灵根儿子 + rng 0.99 → 配偶五灵根（上限）', generateSpouse({ child: rootedSon, rng: () => 0.99 }).rootCount, 5)
check(
  '★配偶永不高攀：三灵根儿子的配偶始终 >= 三灵根',
  [0, 0.2, 0.5, 0.8, 0.99].every(r => generateSpouse({ child: rootedSon, rng: () => r }).rootCount >= 3),
  true
)
check('单灵根儿子的配偶可以是一~五灵根', [0, 0.99].every(r => generateSpouse({ child: { ...rootedSon, rootCount: 1 }, rng: () => r }).rootCount >= 1), true)
const legacySon = { id: 'c_0001', name: '桂大', hasRoot: true, rootCount: 3 }
check('老档配偶灵根补齐稳定（刷新不重掷）', legacySpouseRootCount({ ...legacySon }), legacySpouseRootCount({ ...legacySon }))
check('老档配偶灵根不低于子孙', legacySpouseRootCount(legacySon) >= 3, true)
check('无灵根子孙的老档配偶 = 0', legacySpouseRootCount({ ...legacySon, hasRoot: false }), 0)
// ---------- 8c-1a. B17-a 孕产与生育模型（2026-11-10）----------
// 子嗣夫妻的 p 改按**男方境界段**取自然值（不再是 10% × 配偶 pregCoef）。
check('子嗣夫妻 男方凡人 p = 30%', spouseChanceOf(spouseM, { fatherTier: 'mortal' }), 0.3)
check('子嗣夫妻 男方练气 p = 6.9%', spouseChanceOf(spouseC, { fatherTier: 'qi' }), 0.069)
check('子嗣夫妻 男方筑基 p = 3.6%', spouseChanceOf(spouseC, { fatherTier: 'foundation' }), 0.036)
check('子嗣夫妻 男方金丹 p = 0.85%', spouseChanceOf(spouseC, { fatherTier: 'core' }), 0.0085)
check('受孕掷骰：0 必中', rollSpousePregnancy({ spouse: spouseM, rng: () => 0 }), true)
check('受孕掷骰：0.31 不中（严格小于 30%）', rollSpousePregnancy({ spouse: spouseM, rng: () => 0.31 }), false)
check(
  '★受孕掷骰吃调用方传入的当日概率（× 年龄系数）',
  rollSpousePregnancy({ spouse: spouseM, chance: 0.5, rng: () => 0.499 }),
  true
)

// 育龄窗口按寿元等比：起点 16、终点 16 + 寿元 × q、衰减起点 = 终点 × 0.7
check('育龄窗口 凡人 = 16–50（衰减起 35）', `${fertilityWindowOf('mortal').start}/${fertilityWindowOf('mortal').end}/${fertilityWindowOf('mortal').declineStart}`, '16/50/35')
check('育龄窗口 练气 P9 = 16–73（衰减起 51）', `${fertilityWindowOf('qi').start}/${Math.round(fertilityWindowOf('qi').end)}/${Math.round(fertilityWindowOf('qi').declineStart)}`, '16/73/51')
check('育龄窗口 筑基 P10 = 16–121', Math.round(fertilityWindowOf('foundation').end), 121)
check('育龄窗口 金丹 P11 = 16–303', Math.floor(fertilityWindowOf('core').end), 303)
check('位阶→生育档：P3 凡人 / P9 练气 / P10 筑基 / P11 金丹', `${fertilityTierOfRank(3)}/${fertilityTierOfRank(9)}/${fertilityTierOfRank(10)}/${fertilityTierOfRank(11)}`, 'mortal/qi/foundation/core')
check('位阶寿元：P8 80 / P9 120 / P10 200 / P11 500', `${rankLifespanOf(8)}/${rankLifespanOf(9)}/${rankLifespanOf(10)}/${rankLifespanOf(11)}`, '80/120/200/500')
check('★侍妾育龄窗口按位阶（P9 = 16–73，不是凡人的 16–50）', Math.round(wifeFertilityWindowOf({ rank: 9 }).end), 73)

// 自然受孕率直接给值（《模块二》§17.2，2026-11-12）
check('自然受孕率 凡人 = 30%/次', naturalChanceOf('mortal'), 0.3)
check('自然受孕率 练气 = 6.9%/次', naturalChanceOf('qi'), 0.069)
check('自然受孕率 筑基 = 3.6%/次', naturalChanceOf('foundation'), 0.036)
check('自然受孕率 金丹 = 0.85%/次', naturalChanceOf('core'), 0.0085)
check('★自然期受孕率随位阶递减', naturalChanceOf('mortal') > naturalChanceOf('qi') && naturalChanceOf('qi') > naturalChanceOf('foundation') && naturalChanceOf('foundation') > naturalChanceOf('core'), true)
check('受孕率不受好感影响（好感 500 仍是 30%）', pregnancyChanceOf({ affinity: 500, rank: 4 }), 0.3)
check('★auto 不改变受孕率（仍是 30%）', pregnancyChanceOf({ affinity: 0, rank: 4, auto: true }), 0.3)
check('自然期 35 岁前系数 1.0', fertilityCoefOf(20, fertilityWindowOf('mortal')), 1)
check('自然期 50 岁归零（凡人）', fertilityCoefOf(50, fertilityWindowOf('mortal')), 0)
check('★练气女修 50 岁仍在育龄（16–73）', fertilityCoefOf(50, fertilityWindowOf('qi')) > 0, true)
check('★金丹女修 100 岁仍在育龄（16–303）', fertilityCoefOf(100, fertilityWindowOf('core')) > 0, true)

// 「预计间隔」文案（UI 不再显示百分比）
check('间隔文案：凡人 30% = 约 3 天', pregnancyIntervalTextOf(0.3), '约 3 天')
check('间隔文案：练气 6.9% = 约 14 天', pregnancyIntervalTextOf(0.069), '约 14 天')
check('间隔文案：金丹 0.85% = 约 4 个月', pregnancyIntervalTextOf(0.0085), '约 4 个月')
check('间隔文案：概率 0 = —', pregnancyIntervalTextOf(0), '—')

// 配偶年龄（B17-a 起育龄窗口要用）
check('配偶 20 岁（365 天 1 岁）', spouseAgeYearsOf({ spouse: { birthTime: -365 * GAME_SECONDS_PER_DAY * 20 } }, 0), 20)
check('老档配偶没有 birthTime → null', spouseAgeYearsOf({ spouse: {} }, 0), null)
const legacyChild = { id: 'c_0009', name: '桂大', birthTime: -365 * GAME_SECONDS_PER_DAY * 40 }
const legacySpouse = { birthTime: legacySpouseBirthTimeOf(legacyChild, 0) }
check('★老档配偶按儿子年龄倒推（40 岁 → 40 岁）', Math.round(spouseAgeYearsOf({ ...legacyChild, spouse: legacySpouse }, 0)), 40)
check('★老档倒推是确定性的（不掷 rng）', legacySpouseBirthTimeOf(legacyChild, 0), legacySpouseBirthTimeOf(legacyChild, 0))

// ---------- 8c-1b. 6 胎上限已删除（B17-a）：闸门改成育龄窗口 ----------
check('★侍妾没有 childrenIds 也不崩（按在世算）', wifeHasRoomOf({ status: 'idle' }), true)
check('★已故侍妾不可留宿', wifeHasRoomOf({ status: 'passed_away' }), false)
const youngFertileWife = { status: 'idle', rank: 4, birthTime: -365 * GAME_SECONDS_PER_DAY * 20 }
const oldSterileWife = { status: 'idle', rank: 4, birthTime: -365 * GAME_SECONDS_PER_DAY * 60 }
check('20 岁侍妾在育龄内', wifeHasRoomOf(youngFertileWife, 0), true)
check('★60 岁侍妾已过育龄（凡人 16–50）', wifeHasRoomOf(oldSterileWife, 0), false)
check('★生过很多胎的老档侍妾仍可留宿（不再数胎数）', wifeHasRoomOf({ ...youngFertileWife, childrenIds: Array(12).fill('x') }, 0), true)
check('60 岁 P9 女修仍在育龄（16–73）', wifeHasRoomOf({ status: 'idle', rank: 9, birthTime: -365 * GAME_SECONDS_PER_DAY * 60 }, 0), true)
// 2026-12-02 颐养：过育龄不占内宅名额（可用 `householdOccupied` 推算），但月饷照发到寿终
check('★颐养：60 岁凡女已过育龄', isRetiredWifeOf(oldSterileWife, 0), true)
check('★颐养：20 岁在育龄内不算颐养', isRetiredWifeOf(youngFertileWife, 0), false)
check('颐养：已故不算颐养', isRetiredWifeOf({ status: 'passed_away', rank: 4 }, 0), false)
check(
  '★自动挑人跳过已过育龄的侍妾',
  pickAutoWives({ wives: [{ ...oldSterileWife, id: 'w_old', affinity: 99 }], rule: 'relation', energy: 145, now: 0 }).length,
  0
)
check(
  '自动挑人仍会挑 20 岁侍妾',
  pickAutoWives({ wives: [{ ...youngFertileWife, id: 'w_young', affinity: 10 }], rule: 'relation', energy: 145, now: 0 }).join(''),
  'w_young'
)
// 每对夫妻：只判配偶育龄，不判胎数（出生时不再被 6 胎挡）
const fertileCouple = { spouse: { rank: 1, birthTime: -365 * GAME_SECONDS_PER_DAY * 20 }, childrenIds: Array(9).fill('x') }
const sterileCouple = { spouse: { rank: 1, birthTime: -365 * GAME_SECONDS_PER_DAY * 60 }, childrenIds: [] }
check('★生了 9 胎的年轻夫妻还能生（6 胎上限已删）', coupleHasRoomOf(fertileCouple, 0), true)
check('配偶已过育龄 → 不再新怀', coupleHasRoomOf(sterileCouple, 0), false)
check('老档配偶没有 birthTime → 不拦（读档会补）', coupleHasRoomOf({ spouse: {} }, 0), true)
check('没有配偶 → false', coupleHasRoomOf({}, 0), false)

// ---------- 8c-1c. 内宅周报（2026-11-08）----------
const WEEK = GAME_SECONDS_PER_DAY * COURT_WEEK_DAYS
check('周报：第 0 秒 = 第 1 周', courtWeekOf(0), 1)
check('周报：一周最后一秒仍是第 1 周', courtWeekOf(WEEK - 1), 1)
check('★周报：满一周进第 2 周', courtWeekOf(WEEK), 2)
check('周报：空计数全 0', hasCourtWeekActivityOf(emptyCourtWeekStats()), false)
check('周报：有计数就算非空', hasCourtWeekActivityOf({ ...emptyCourtWeekStats(), births: 1 }), true)
check('周报文案：全 0 = 无事', courtWeekReportTextOf(emptyCourtWeekStats()), '无事')
check(
  '★周报文案：只列非 0 项',
  courtWeekReportTextOf({ interact: 3, pregnancies: 1, births: 1, rootedBirths: 1 }),
  '留宿 3 人次 · 有喜 1 人 · 诞下 1 人（有灵根 1）'
)
check('★周报文案：人数优先，人次跟括号', courtWeekReportTextOf({ interact: 3, interactPeople: 2 }), '留宿 2 人（3 人次）')
// 金丹表格（2026-11-22 待办 #2）：留宿 / 有喜 / 诞下 单独成列，摘要列不再重复
check(
  '★表格摘要：主列三项不重复',
  courtWeekOtherTextOf({ interact: 3, interactPeople: 2, pregnancies: 1, births: 1 }),
  '—'
)
check(
  '★表格摘要：只留其余事件',
  courtWeekOtherTextOf({
    births: 1,
    rootedBirths: 1,
    autoWashes: 2,
    autoWashBirths: 1,
    marriages: 1,
    grandchildren: 2,
    wifeDeaths: 1,
    offspringDeaths: 1,
    breakthroughs: 3
  }),
  '洗命 2 次（1 人） · 成婚 1 对 · 添孙 2 人 · 妻妾寿终 1 人 · 子嗣寿终 1 人 · 修为精进 3 人'
)
check('表格摘要：全 0 = —', courtWeekOtherTextOf(emptyCourtWeekStats()), '—')
check(
  '★表格摘要 + 主列 = 卡片文案（同一批分项文案）',
  ['留宿 1 人（2 人次）', '有喜 1 人', '诞下 1 人', courtWeekOtherTextOf({ autoWashes: 1 })].join(' · '),
  courtWeekReportTextOf({ interact: 2, interactPeople: 1, pregnancies: 1, births: 1, autoWashes: 1 })
)

// ---------- 8c-1d. 自动洗命（2026-11-21 待办 #4）----------
// 筑基后静默诞生没人点弹窗 ⇒ 灵根 ≥4 自动烧洗命符，洗到 ≤3 或符尽为止。
// ⚠ 仍然消耗洗命符、分布不变 ⇒ 不算产出增加；离线 / 读档补生 / 孙辈都不洗。
check('自动洗命：上限 = 3 灵根', AUTO_WASH_MAX_ROOTS, 3)
check('自动洗命：4 灵根 + 有符 → 洗', shouldAutoWashOf({ hasRoot: true, rootCount: 4, charms: 1 }), true)
check('自动洗命：3 灵根 → 不洗', shouldAutoWashOf({ hasRoot: true, rootCount: 3, charms: 1 }), false)
check('自动洗命：无灵根 → 不洗', shouldAutoWashOf({ hasRoot: false, rootCount: 5, charms: 3 }), false)
check('自动洗命：符 0 → 不洗', shouldAutoWashOf({ hasRoot: true, rootCount: 5, charms: 0 }), false)

/** 假 rng：按给定序列返回灵根数（序列用尽后一直返回 5） */
const washRollOf = seq => {
  let i = 0
  return () => ({ rootCount: seq[i++] ?? 5 })
}

// 初始 5 灵根 → 第 1 次洗出 5（继续）→ 第 2 次洗出 3（停）
const washLoop = autoWashProfileOf({ hasRoot: true, rootCount: 5, charms: 5, roll: washRollOf([5, 3]) })
check('★自动洗命：5→(5)→(3) 洗 2 次', washLoop.washes, 2)
check('★自动洗命：洗完落在 3 灵根', washLoop.profile.rootCount, 3)
check('自动洗命：扣符 2 张', washLoop.charmsLeft, 3)

const washShort = autoWashProfileOf({ hasRoot: true, rootCount: 4, charms: 1, roll: washRollOf([5]) })
check('★自动洗命：符不足即停（1 张）', washShort.washes, 1)
check('  符尽后仍是 5 灵根 = 预期行为', washShort.profile.rootCount, 5)
check('  符尽时 charmsLeft = 0', washShort.charmsLeft, 0)

const washNone = autoWashProfileOf({ hasRoot: true, rootCount: 2, charms: 3, roll: washRollOf([1]) })
check('★自动洗命：本来就 ≤3 → 不洗、不花符', washNone.washes, 0)
check('  不洗时 profile = null', washNone.profile, null)
check('  不洗时符数原样', washNone.charmsLeft, 3)

check('自动洗命：周报空计数含 0', emptyCourtWeekStats().autoWashes, 0)
check('自动洗命：周报另计被洗人数', emptyCourtWeekStats().autoWashBirths, 0)
check(
  '★周报文案：洗命 N 次（M 人）',
  courtWeekReportTextOf({ births: 1, rootedBirths: 1, autoWashes: 2, autoWashBirths: 1 }),
  '诞下 1 人（有灵根 1） · 洗命 2 次（1 人）'
)
check('周报文案：没洗命就不出现「洗命」', courtWeekReportTextOf({ births: 1 }).includes('洗命'), false)
check('留宿人数去重：同一个人算 1', unionWifeIdsOf(['w_1'], ['w_1', 'w_2']).join(','), 'w_1,w_2')
check('留宿人数去重：空输入不炸', unionWifeIdsOf(undefined, ['w_3']).join(','), 'w_3')
const alive625 = Array(625).fill({ status: 'alive' })
check('625 人未达全族上限', populationCapReached(alive625), false)
check('★626 人达到全族上限', populationCapReached([...alive625, { status: 'alive' }]), true)
check('★陨落者腾出名额', populationCapReached([...alive625, { status: 'fallen' }]), false)

// ---------- 8c-2. 上限按大境界解锁（2026-10-31；2026-11-08 抬档）----------
check('★练气子嗣上限 = 626', populationCapOf('qi'), 626)
check('★筑基于嗣上限 = 1500', populationCapOf('foundation'), 1500)
check('★金丹子嗣上限 = 2400', populationCapOf('core'), 2400)
check('元婴子嗣上限占位 = 3200', populationCapOf('nascent'), 3200)
check('未知 tier 回落练气 626', populationCapOf('nonsense'), 626)
check('★练气内宅上限 = 36', householdCapOf('qi'), 36)
check('★筑基内宅上限 = 48', householdCapOf('foundation'), 48)
check('金丹内宅上限 = 60', householdCapOf('core'), 60)
check('未知 tier 回落练气 36', householdCapOf('nonsense'), 36)
const alive1499 = Array(1499).fill({ status: 'alive' })
check('1499 人未达筑基于嗣上限', populationCapReached(alive1499, populationCapOf('foundation')), false)
check('★1500 人达到筑基于嗣上限', populationCapReached([...alive1499, { status: 'alive' }], populationCapOf('foundation')), true)

// ---------- 8d. P17 本命品阶上限 / 老档补齐（2026-10-19） ----------
check('本命上限·五灵根 = 1 阶', fateTierCapOf(5), 1)
check('本命上限·四/三灵根 = 2 阶', `${fateTierCapOf(4)}/${fateTierCapOf(3)}`, '2/2')
check('本命上限·双灵根 = 4 阶', fateTierCapOf(2), 4)
check('★本命上限·单灵根 = 5 阶（上限不是保底）', fateTierCapOf(1), 5)

// rng 0.05 → 灵根数量 5；五灵根只能出 1 阶本命
const capRoll = rollOffspring({ rank: 6, fatherTier: 'core', totalDraws: 0, rng: () => 0.05 })
check('本命数量 = 5（rng 0.05 → 5 件）', capRoll.fates.length, 5)
check('★灵根数 = 本命属性去重（5 件金属 → 单灵根）', capRoll.rootCount, 1)
check(
  '★灵根集合 = 本命属性去重',
  [...new Set(capRoll.fates.map(fate => fate.fateElement))].sort().join(','),
  [...capRoll.roots].sort().join(',')
)

// 旧档「五系灵根 + 粗铁棍」：以 roots 为准补齐，旧物品不再出现
const legacyIron = {
  id: 'c_legacy_iron',
  name: '桂大',
  hasRoot: true,
  rootCount: 5,
  roots: ['water', 'fire', 'wood', 'beast', 'vessel'],
  fate: { id: 'crude_iron_rod', name: '粗铁棍', element: 'metal', kind: '器物' }
}
const legacyFates = legacyFatesOf(legacyIron)
check('★老档粗铁棍：按 roots 补齐 5 件本命', legacyFates.length, 5)
check(
  '★老档粗铁棍：本命属性 = roots',
  [...new Set(legacyFates.map(fate => fate.fateElement))].sort().join(','),
  [...legacyIron.roots].sort().join(',')
)
check('★老档粗铁棍：不再出现粗铁棍', legacyFates.some(fate => fate.name === '粗铁棍'), false)
check('★老档粗铁棍：补齐稳定（刷新不重掷）', legacyFatesOf({ ...legacyIron }).map(fate => fate.id).join(','), legacyFates.map(fate => fate.id).join(','))
check('★老档粗铁棍：五灵根仍受 1 阶上限', legacyFates.every(fate => fate.tier <= 1), true)

// ---------- 8c. P12.3 读档归一化：旧档 270/30 → 90/10 ----------
const DAY = GAME_SECONDS_PER_DAY
const T0 = 100 * DAY
const legacyPreg = { status: 'pregnant', statusEndTime: T0 + 160 * DAY }
const np = normalizePregnancy(legacyPreg, T0)
check('★旧档孕育 270 天：剩 160 → 53.33 天', np.statusEndTime - T0, (160 / 3) * DAY)
check('  折算后起点 = 到期 - 90 天', np.statusEndTime - np.pregnancyStartTime, 90 * DAY)
check('  原对象未被修改', legacyPreg.statusEndTime, T0 + 160 * DAY)

const freshPreg = { status: 'pregnant', statusEndTime: T0 + 50 * DAY, pregnancyStartTime: T0 - 40 * DAY }
check('新档孕育 90 天：原样保留', normalizePregnancy(freshPreg, T0) === freshPreg, true)

const noStart = { status: 'pregnant', statusEndTime: T0 + 30 * DAY }
check('缺 pregnancyStartTime：按 90 天反推', normalizePregnancy(noStart, T0).pregnancyStartTime, T0 + 30 * DAY - 90 * DAY)

const legacyRec = { status: 'recovering', statusEndTime: T0 + 20 * DAY }
const nr = normalizePregnancy(legacyRec, T0)
// B17-a：产后基准 10 → 30 天（老档 legacyRecoveryDays 也是 30）⇒ 不再有折算，
// 恢复起点按 30 天反推；在恢复中的老档照原 statusEndTime 到期，不会被拉长。
check('★旧档产后恢复：剩 20 天 < 30 天基准 → 不折算', nr.statusEndTime - T0, 20 * DAY)
check('  恢复起点按 30 天反推 = 到期 - 30 天', nr.statusEndTime - nr.recoveryStartTime, 30 * DAY)

const freshRec = { status: 'recovering', statusEndTime: T0 + 4 * DAY, recoveryStartTime: T0 - 6 * DAY }
check('新档产后 10 天：原样保留', normalizePregnancy(freshRec, T0) === freshRec, true)

const overdue = { status: 'pregnant', statusEndTime: T0 - DAY }
check('逾期不折算（交给结生）', normalizePregnancy(overdue, T0) === overdue, true)

const idleWife = { status: 'idle', statusEndTime: null }
check('待孕原样返回', normalizePregnancy(idleWife, T0) === idleWife, true)

// ---------- 8e. 家族树 v2（《模块二》§15.6.1，P28.6 2026-10-23） ----------
//
// 覆盖三件容易写错的事：
//   · 第一代挂生母、孙辈挂生父 —— 两条挂载路径不能混
//   · 缺父缺母的老档子嗣必须落到「旁系/失传」兜底，不能凭空消失
//   · 女儿是叶子（💍），脏档里挂在她名下的子嗣也要移到兜底，不能挂在叶子下面

const wifeA = { id: 'w_1', name: '萧金桂', rank: 3, status: 'idle' }
const wifeB = { id: 'w_2', name: '丁赛喜', rank: 2, status: 'passed_away' }
const sonA = {
  id: 'c_1',
  name: '桂大',
  gender: 'male',
  generation: 1,
  fatherId: null,
  motherId: 'w_1',
  motherName: '萧金桂',
  hasRoot: true,
  realmLevel: 5,
  rootCount: 1,
  roots: ['wood'],
  fates: [{ name: '青玉剑', tier: 5 }],
  status: 'alive',
  birthTime: 10
}
const daughterA = {
  id: 'c_2',
  name: '桂三',
  gender: 'female',
  generation: 1,
  fatherId: null,
  motherId: 'w_1',
  motherName: '萧金桂',
  hasRoot: false,
  realmLevel: 0,
  rootCount: 0,
  roots: [],
  fates: [],
  status: 'alive',
  birthTime: 20
}
const grandson = {
  id: 'c_3',
  name: '桂小一',
  gender: 'male',
  generation: 2,
  fatherId: 'c_1',
  motherId: '',
  motherName: '张氏',
  hasRoot: false,
  realmLevel: 0,
  rootCount: 0,
  roots: [],
  fates: [],
  status: 'alive',
  birthTime: 30
}
// 老档：既无 fatherId 也无 motherId
const orphan = {
  id: 'c_4',
  name: '桂旧',
  gender: 'male',
  generation: 1,
  fatherId: null,
  motherId: '',
  motherName: '',
  hasRoot: false,
  status: 'alive',
  birthTime: 5
}
// 脏档：挂在外嫁女儿名下
const dirtyUnderDaughter = {
  id: 'c_5',
  name: '桂脏',
  gender: 'male',
  generation: 2,
  fatherId: 'c_2',
  motherId: '',
  motherName: '某人',
  hasRoot: false,
  status: 'alive',
  birthTime: 40
}

const ft = buildFamilyTree({
  playerName: '桂冈',
  playerRealm: '练气八层',
  wives: [wifeA, wifeB],
  offspring: [sonA, daughterA, grandson, orphan, dirtyUnderDaughter]
})
const findByName = (node, name) => {
  if (!node) return null
  if (node.name === name) return node
  for (const child of node.children || []) {
    const hit = findByName(child, name)
    if (hit) return hit
  }
  return null
}

check('★家族树：根是桂冈', ft.type === 'player' && ft.name === '桂冈', true)
check('★家族树：侍妾全量入树（含已故）', ft.children.filter(c => c.type === 'wife').length, 2)
check('  已故侍妾节点保留但 alive=false', findByName(ft, '丁赛喜')?.alive, false)
check('★第一代按生母挂：桂大在萧金桂名下', findByName(ft, '萧金桂')?.children.some(c => c.name === '桂大'), true)
check('★孙辈按生父挂：桂小一在桂大名下', findByName(ft, '桂大')?.children.some(c => c.name === '桂小一'), true)
check('  侍妾亲生子女数只数第一代', findByName(ft, '萧金桂')?.childCount, 2)
check('★女儿是外嫁叶子（💍，无子）', findByName(ft, '桂三')?.marriedOut, true)
check('  外嫁女儿没有子节点', findByName(ft, '桂三')?.children.length, 0)
const lostNode = ft.children.find(c => c.type === 'lost')
check('★缺父缺母的老档子嗣进兜底节点', !!lostNode && lostNode.children.some(c => c.name === '桂旧'), true)
check('★挂在外嫁女儿名下的脏档也进兜底', !!lostNode && lostNode.children.some(c => c.name === '桂脏'), true)
check('  兜底节点不重复计入人数外的分支', findByName(ft, '桂旧')?.type, 'offspring')

const rowsCollapsed = flattenFamilyTree(ft, node => node.type === 'offspring' && node.children.length > 0)
const rowsExpanded = flattenFamilyTree(ft, () => false)
check('★默认收起孙辈：可见行不含桂小一', rowsCollapsed.some(r => r.node.name === '桂小一'), false)
check('  默认收起时桂大仍可见（第一代要露出来）', rowsCollapsed.some(r => r.node.name === '桂大'), true)
check('  全展开行数 = 桂冈 + 2 侍妾 + 4 子嗣 + 兜底节点', rowsExpanded.length, 1 + 2 + 5 + 1)
check('  展开后桂小一深度 = 3', rowsExpanded.find(r => r.node.name === '桂小一')?.depth, 3)
check('  折叠行带 collapsed 标记', rowsCollapsed.find(r => r.node.name === '桂大')?.collapsed, true)

const exported = familyTreeToExport(ft)
const exSon = exported.root.children
  .find(c => c.type === 'wife')
  .children.find(c => c.name === '桂大')
check('★导出带灵根属性（外部图发光用）', exSon.roots.join(''), '木')
check('★导出带本命明细（外部图边框用）', exSon.fates[0]?.tier, 5)
check('  导出本命不带物品池内部字段', Object.keys(exSon.fates[0]).join(','), 'name,tier')
check('  导出留生成时间戳', typeof exported.exportedAt, 'string')
check('  导出的侍妾带位阶与亲生数', exported.root.children.find(c => c.type === 'wife')?.rank, 3)

// ---------- 8e2. 家族树 v2 · 人口层聚合节点 / 虚拟父母（批次 21 第 4 节 4-2，2026-12-23） ----------
//   孙辈起无灵根凡人折叠进人口层 → 树上按「支脉 × 代」聚合显示人数；
//   灵根出生物化时生父 `a_<seq>` 不在个体层 → 合成虚拟凡人父亲，挂同支脉同代聚合节点下。
const popSon = { ...sonA, id: 'c_p1', name: '桂房祖', branchNo: 1, birthTime: 10 }
const popRootedChild = {
  id: 'c_pv1',
  name: '桂灵根',
  gender: 'male',
  generation: 3,
  branchNo: 1,
  fatherId: 'a_0001',
  fatherName: '桂氏凡人',
  motherId: '',
  motherName: '张氏',
  motherRankAtBirth: 1,
  hasRoot: true,
  realmLevel: 3,
  rootCount: 1,
  roots: ['fire'],
  fates: [],
  status: 'alive',
  birthTime: 100
}
const popLayer = {
  version: 1,
  totalAlive: 7,
  totalDead: 4,
  deadByCohort: { '1|2': 4 },
  cohorts: [
    { branchNo: 1, generation: 2, gender: 'male', ages: { 5: 2, 6: 1 }, marriedAges: {} },
    { branchNo: 1, generation: 2, gender: 'female', ages: { 4: 3 }, marriedAges: {} },
    { branchNo: 1, generation: 3, gender: 'male', ages: { 0: 1 }, marriedAges: {} }
  ]
}
const popTree = buildFamilyTree({
  playerName: '桂冈',
  playerRealm: '练气八层',
  wives: [wifeA, wifeB],
  offspring: [popSon, popRootedChild],
  population: popLayer
})
const findNodeById = (node, id) => {
  if (!node) return null
  if (node.id === id) return node
  for (const child of node.children || []) {
    const hit = findNodeById(child, id)
    if (hit) return hit
  }
  return null
}
const agg12 = findNodeById(popTree, 'agg_1_2')
const agg13 = findNodeById(popTree, 'agg_1_3')
const virtualNode = findNodeById(popTree, 'virtual_a_0001')
const popSonNode = findNodeById(popTree, 'c_p1')
check('★聚合节点：支脉 1 · 孙辈（长房 · 孙辈 · 男 3 / 女 3 / 已故 4）', [
  agg12?.type,
  agg12?.name,
  agg12?.male,
  agg12?.female,
  agg12?.aliveCount,
  agg12?.dead
].join('/'), 'aggregate/长房 · 孙辈/3/3/6/4')
check('★聚合节点：挂在本房房祖（第一代）名下', popSonNode?.children.some(c => c.id === 'agg_1_2'), true)
check('★聚合节点：下一代聚合节点挂上一代下（第 3 代挂第 2 代）', agg12?.children.some(c => c.id === 'agg_1_3'), true)
check('  聚合节点：第 3 代人数（男 1 / 女 0 / 已故 0）', [agg13?.male, agg13?.female, agg13?.aliveCount, agg13?.dead].join('/'), '1/0/1/0')
check('★虚拟父母：不在表的生父合成虚拟节点（桂氏凡人 / 第 2 代 / 支脉 1）', [
  virtualNode?.type,
  virtualNode?.name,
  virtualNode?.generation,
  virtualNode?.branchNo
].join('/'), 'virtual/桂氏凡人/2/1')
check('★虚拟父母：挂在同支脉同代的聚合节点下', agg12?.children.some(c => c.id === 'virtual_a_0001'), true)
check('★虚拟父母：灵根子嗣挂在虚拟父亲下（不进兜底）', [
  virtualNode?.children.some(c => c.id === 'c_pv1'),
  !!findNodeById(popTree, '__lost__')
].join('/'), 'true/false')
check('  虚拟父母不计入侍妾亲生数', findNodeById(popTree, 'w_1')?.childCount, 1)
check('  代际称呼：2 孙辈 / 3 曾孙辈 / 99 第99代', [
  generationLabelOf(2),
  generationLabelOf(3),
  generationLabelOf(99)
].join('/'), '孙辈/曾孙辈/第99代')
const popRows = flattenFamilyTree(popTree, () => false)
check('  全展开行数 = 桂冈 + 2 侍妾 + 房祖 + 聚合×2 + 虚拟父亲 + 灵根子嗣', popRows.length, 8)
check('  灵根子嗣挂在虚拟父亲下（深度 5）', popRows.find(r => r.node.id === 'c_pv1')?.depth, 5)

// 无聚合节点时：虚拟父母退房祖，无房祖退兜底
const orphanVirtualChild = {
  ...popRootedChild,
  id: 'c_pv2',
  name: '桂无房',
  branchNo: 7,
  fatherId: 'a_0002'
}
const noAggTree = buildFamilyTree({
  playerName: '桂冈',
  wives: [wifeA],
  offspring: [{ ...popSon, id: 'c_p_other', branchNo: 1 }, orphanVirtualChild],
  population: null
})
check('  无聚合节点且无房祖：虚拟父母与灵根子嗣进兜底节点', [
  findNodeById(noAggTree, 'virtual_a_0002')?.type,
  findNodeById(noAggTree, '__lost__')?.children.some(c => c.id === 'virtual_a_0002'),
  !!findNodeById(noAggTree, 'agg_1_2')
].join('/'), 'virtual/true/false')
const fallbackTree = buildFamilyTree({
  playerName: '桂冈',
  wives: [wifeA],
  offspring: [
    { ...popSon, id: 'c_p_branch', branchNo: 1 },
    { ...popRootedChild, id: 'c_pv3', branchNo: 1, fatherId: 'a_0003' }
  ],
  population: { version: 1, cohorts: [], deadByCohort: {} }
})
check('  无同代聚合节点时虚拟父母挂房祖（支脉 1 第一代）', [
  !!findNodeById(fallbackTree, 'agg_1_2'),
  findNodeById(fallbackTree, 'c_p_branch')?.children.some(c => c.id === 'virtual_a_0003')
].join('/'), 'false/true')

const popExported = familyTreeToExport(popTree)
const exAgg = findByName(popExported.root, '长房 · 孙辈')
const exVirtual = findByName(popExported.root, '桂氏凡人')
check('★导出：聚合节点带人数（male/female/aliveCount/dead）', [
  exAgg?.type,
  exAgg?.male,
  exAgg?.female,
  exAgg?.aliveCount,
  exAgg?.dead
].join('/'), 'aggregate/3/3/6/4')
check('★导出：虚拟父亲标 virtual 且带代与支脉', [
  exVirtual?.type,
  exVirtual?.virtual,
  exVirtual?.generation,
  exVirtual?.branchNo
].join('/'), 'virtual/true/2/1')

// ---------- 8e. 境界表 30 级（2026-10-30：每大境界 10 层，「结丹」改「金丹」） ----------
check('★境界总级数 = 30', getRealmLength(), 30)
check('★段边界：10 练气十层 / 11 筑基一层', `${getRealmName(10).name}|${getRealmName(11).name}`, '练气十层|筑基一层')
check('★段边界：20 筑基十层 / 21 金丹一层', `${getRealmName(20).name}|${getRealmName(21).name}`, '筑基十层|金丹一层')
check('★顶：30 金丹十层', getRealmName(30).name, '金丹十层')
check('★外功平行：21 洗髓一层 / 30 洗髓十层', `${getBodyRealmName(21).name}|${getBodyRealmName(30).name}`, '洗髓一层|洗髓十层')
check('★段判定：10 练气 / 11 筑基 / 20 筑基 / 21 金丹 / 30 金丹',
  [10, 11, 20, 21, 30].map(lv => realmTierOf(lv)).join(','), 'qi,foundation,foundation,core,core')
check('★24× 分界点仍是 11（筑基一层）', `${isAscendedLevelOf(10)}|${isAscendedLevelOf(11)}`, 'false|true')
// 段总量守恒：改层数不动时间锚点，靠的就是这一条
const sumRange = (list, from, to) => list.slice(from - 1, to).reduce((a, b) => a + b, 0)
// ⚠ 2026-11-01 P56-d：守恒的是**裸 `Base_Exp`**（`r.baseExp`），不是 `maxCultivation` ——
//   后者现在是理想曲线的有效上限（含逐级 K），本来就不该守恒。
check('★内功·练气段总量守恒 22070', sumRange(innerRealms.map(r => r.baseExp), 1, 10), 22070)
check('★内功·筑基段总量守恒 145000', sumRange(innerRealms.map(r => r.baseExp), 11, 20), 145000)
check('★内功·金丹段总量守恒 720000', sumRange(innerRealms.map(r => r.baseExp), 21, 30), 720000)
// ⚠ B9-c 起外功也有 PACE，守恒同样只对**裸 Base_Exp** 成立
check('★外功·锻骨段总量守恒 116000', sumRange(outerRealms.map(r => r.baseExp), 11, 20), 116000)
check('★外功·洗髓段总量守恒 576000', sumRange(outerRealms.map(r => r.baseExp), 21, 30), 576000)
check('  段内修为上限单调递增（内功）', innerRealms.every((r, i) => i === 0 || r.maxCultivation > innerRealms[i - 1].maxCultivation), true)
check('  段内修为上限单调递增（外功）', outerRealms.every((r, i) => i === 0 || r.maxCultivation > outerRealms[i - 1].maxCultivation), true)

// ---- 2026-11-07 仙龄锚重标：`maxCultivation` = 有效上限，`baseExp` = 裸值 ----
// 真源 `npm run sim:pace`；这里只钉住几个关键点，防止有人手滑改表。
// 口径：筑基/练气 2026-11-07 / 11-20 按宪法第二章重标；2026-12-24 再按
//       《各阶段标准子嗣数量表》补标准子嗣加速（练气 L8~L10、筑基 L11~L20 全段 ×5.000）；
//       金丹段 2026-12-24 按标准玩家全部加速反推静态门槛（R89，原作四档灵根系数、×35.6238，见真值表 §2.4c）。
check('★有效上限全表单调（内功 30 级）', innerRealms.every((r, i) => i === 0 || r.maxCultivation > innerRealms[i - 1].maxCultivation), true)
check('  有效上限关键点 L1/L11/L20/L21/L30',
  [1, 11, 20, 21, 30].map(l => getRealmName(l).maxCultivation).join(','), '10,410612,688795,8076912,17746599')
// 练气段总量：2026-11-20 宪法重标为 3,102；2026-12-24 按《各阶段标准子嗣数量表》
// 补 L8~L10 标准子嗣加速（逐日全内宅模型，×1.244/×1.244/×1.811）→ 4,399。
check('★练气段有效上限总量 4,399（2026-12-24 标准子嗣表重标）',
  sumRange(innerRealms.map(r => r.maxCultivation), 1, 10), 4399)
check('★裸 Base_Exp 未被有效上限污染（L11/L20/L21）',
  [11, 20, 21].map(l => getRealmName(l).baseExp).join(','), '9100,21450,37230')
check('  baseExpOf 与 innerRealms[].baseExp 一致', [1, 10, 15, 22, 30].every(l => baseExpOf(l) === getRealmName(l).baseExp), true)
// ---- B9-c（2026-11-01）：外功 OUTER_PACE = 5 轮/天 × gain × 内功同级目标天数 ----
// 真源 `npm run sim:body`；关键点是「24× 分界两侧」与「30 级尾部」。
check('★外功有效上限关键点 L1/L10/L11/L20/L21/L30',
  [1, 10, 11, 20, 21, 30].map(l => outerRealms[l - 1].maxCultivation).join(','),
  '81,6713,237760,407798,615544,1330713')
check('★外功裸 Base_Exp 未被有效上限污染（L11/L20/L30）',
  [11, 20, 30].map(l => outerRealms[l - 1].baseExp).join(','), '7280,17160,96860')
check('★锻骨段 PACE 相对练气段有 24× 台阶（L10 → L11 至少 ×30）',
  outerRealms[10].maxCultivation / outerRealms[9].maxCultivation > 30, true)
check('★灵地门槛：11 一阶 / 21 三阶', `${getRealmName(11).spiritLandRequired}|${getRealmName(21).spiritLandRequired}`, '1|3')
// 老档迁移映射（初/中/后/圆满 → 一/四/七/十层）
check('★迁移映射：练气原样', [1, 10].map(mapLegacyRealmLevel).join(','), '1,10')
check('★迁移映射：筑基 初/中/后/圆满 → 11/14/17/20', [11, 12, 13, 14].map(mapLegacyRealmLevel).join(','), '11,14,17,20')
check('★迁移映射：结丹 初/中/后/圆满 → 21/24/27/30', [15, 16, 17, 18].map(mapLegacyRealmLevel).join(','), '21,24,27,30')
check('  迁移映射幂等（已迁过的档不再变）', [11, 20, 21, 30].map(mapLegacyRealmLevel).join(','), '11,20,21,30')
// 量级型公式用的等效层号（18 格刻度）
check('★等效层号：练气原样', [1, 10].map(powerLevelOf).join(','), '1,10')
check('★等效层号：筑基 11..20 → 11..14', [11, 20].map(powerLevelOf).join(','), '11,14')
check('★等效层号：金丹 21..30 → 15..18', [21, 30].map(powerLevelOf).join(','), '15,18')

// ---------- 8f. 桂冈四属性（P25 / 零散 #10，2026-11-16 定稿） ----------
//
// 三条容易写错的事：
//   · 乘区 = **大境界基数（1/4/16）× 小境界乘数（1.0~2.0）**，两件事分开；
//     层号直接读 1..30，**不再过 `powerLevelOf`**（小境界乘数本来就是按 30 级表定的）
//   · 乘区**只乘本体**，装备/灵宠/炼体一律平加 —— 否则换装备会被境界放大
//   · **速度不吃大境界基数**（只看小境界乘数），否则高境界永远先手
//   · innate 是从「含加成的 baseAttributes」反推出来的，扣错一份就会让面板随穿脱漂移

check('★练气一层本体乘区 = ×1.0', Number(realmPanelMultiplierOf(1).toFixed(6)), 1)
check('★练气八层 = 1 × 1.8', Number(realmPanelMultiplierOf(8).toFixed(6)), 1.8)
check('★筑基一层 = 第 11 层 = 4 × 1.0', Number(realmPanelMultiplierOf(11).toFixed(6)), 4)
check('  筑基二层 = 4 × 1.1 = 4.4', Number(realmPanelMultiplierOf(12).toFixed(6)), 4.4)
check('  筑基十层 = 4 × 2.0 = 8', Number(realmPanelMultiplierOf(20).toFixed(6)), 8)
check('★金丹一层 = 16 × 1.0 = 16', Number(realmPanelMultiplierOf(21).toFixed(6)), 16)
check('★金丹十层 = 16 × 2.0 = 32', Number(realmPanelMultiplierOf(30).toFixed(6)), 32)
check('  脏档层数 0 夹到 1 层', Number(realmPanelMultiplierOf(0).toFixed(6)), 1)
check('  脏档层数 99 走最后一档（元婴 64 × 1.9）', Number(realmPanelMultiplierOf(99).toFixed(6)), 121.6)
check('  非数字层数按 1 层', Number(realmPanelMultiplierOf(undefined).toFixed(6)), 1)

// 速度：接续斜坡（不吃大境界基数，但段起点 = 上段终点；2026-11-25）
check('★速度·练气一层 ×1.0', Number(speedMultiplierOf(1).toFixed(6)), 1)
check('★速度·练气十层 ×2.0（段末）', Number(speedMultiplierOf(10).toFixed(6)), 2)
check('★速度·筑基一层 ×2.0（破境不回落）', Number(speedMultiplierOf(11).toFixed(6)), 2)
check('★速度·筑基十层 ×3.0', Number(speedMultiplierOf(20).toFixed(6)), 3)
check('★速度·金丹一层 ×3.0（破境不回落）', Number(speedMultiplierOf(21).toFixed(6)), 3)
check('★速度·金丹十层 ×4.0', Number(speedMultiplierOf(30).toFixed(6)), 4)
let speedDrops = 0
for (let lv = 1; lv < 30; lv += 1) {
  if (speedMultiplierOf(lv + 1) < speedMultiplierOf(lv) - 1e-9) speedDrops += 1
}
check('★速度·1~30 层全程单调不回落', speedDrops, 0)

// 小境界表：1.0 / 1.1 / 1.2 / 1.4 / 1.5 / 1.6 / 1.7 / 1.8 / 1.9 / 2.0（3→4 层跳 0.2）
check('★小境界乘数表（3→4 层跳 0.2）', SUB_LEVEL_MULTIPLIERS.join('/'), '1/1.1/1.2/1.4/1.5/1.6/1.7/1.8/1.9/2')

const rawBase = { attack: 100, health: 1000, defense: 50, speed: 10 }
const bareLv8 = playerPanel({ level: 8, innate: rawBase })
check('★练气八层本体攻 180（100 × 1.8）', Number(bareLv8.attack.toFixed(4)), 180)
check('  练气八层本体生命 1800（1000 × 1.8）', Number(bareLv8.health.toFixed(4)), 1800)

// 装备平加：不会被乘区放大
const withGear = playerPanel({
  level: 8,
  innate: rawBase,
  artifact: { attack: 10, health: 50, defense: 5, speed: 2 }
})
check('★装备攻平加：100×1.8 + 10 = 190', Number(withGear.attack.toFixed(4)), 190)
check('  装备防平加：50×1.8 + 5 = 95', Number(withGear.defense.toFixed(4)), 95)
check('  装备速平加：10×1.8 + 2 = 20', Number(withGear.speed.toFixed(4)), 20)

// 灵宠平加 + 炼体只加生命/防御
const full = playerPanel({
  level: 8,
  innate: rawBase,
  artifact: { attack: 10 },
  pet: { attack: 5, health: 50, defense: 2, speed: 1 },
  body: { health: 231, defense: 23 }
})
check('★灵宠攻平加：180 + 10 + 5 = 195', Number(full.attack.toFixed(4)), 195)
check('★炼体只加生命：1800 + 50 + 231 = 2081', Number(full.health.toFixed(4)), 2081)
check('  炼体只加防御：90 + 2 + 23 = 115', Number(full.defense.toFixed(4)), 115)
check('  炼体不加攻/速（速仍 18 + 1）', Number(full.speed.toFixed(4)), 19)

// ★炼体加成百分比化（2026-11-25）：练气段几乎不变，筑基/金丹随本体自动放大
// 本体按**外功自己的层号**算（2026-11-26 #14 候选②），所以这里只传外功层。
const bodyOf = bodyLevel => bodyBonusOf({ bodyLevel, innate: rawBase })
check('★炼体·练气十层：生命 310（旧绝对值 311）', bodyOf(10).health, 310)
check('  炼体·练气十层：防御 30（旧绝对值 31）', bodyOf(10).defense, 30)
check('★炼体·洗髓十层：生命 6,400 = 金丹本体 32,000 × 20%', bodyOf(30).health, 6400)
check('  炼体·洗髓十层：防御 480 = 金丹本体 1,600 × 30%', bodyOf(30).defense, 480)
check('★炼体·锻骨十层：生命 1,600 = 筑基本体 8,000 × 20%', bodyOf(20).health, 1600)
check('  炼体·锻骨一层：生命 682 = 筑基本体 4,000 × 17.05%', bodyOf(11).health, 682)
check('★炼体·不练外功（bodyLevel 0）= 0', `${bodyOf(0).health}/${bodyOf(0).defense}`, '0/0')
check('★炼体·旧绝对值公式作废：洗髓十层不再是 +720', bodyOf(30).health === 720, false)
{
  // 本体固定时，外功每升一级加成不减（1~30）
  let drop = 0
  for (let lv = 2; lv <= 30; lv += 1) {
    if (bodyOf(lv).health < bodyOf(lv - 1).health) drop += 1
    if (bodyOf(lv).defense < bodyOf(lv - 1).defense) drop += 1
  }
  check('★炼体·1~30 级加成单调不减', drop, 0)
}

// ★炼体 × 散功重修（#14 候选②，2026-11-26）：内功归 1 不让加成倒退 ——
//   散功后内功本体只有 1,000，而洗髓十层仍给 +6,400（= 640%，**预期行为**，没有软 cap）。
const scattered = bodyBonusOf({ bodyLevel: 30, innate: rawBase })
check('★炼体·散功后（内功一层 + 洗髓十层）仍是 +6,400', scattered.health, 6400)
check('  炼体·散功后防御仍是 +480', scattered.defense, 480)
check(
  '★炼体·加成可超内功本体 40%（6,400 > 1,000 × 40%）= 预期行为',
  scattered.health > rawBase.health * 0.4,
  true
)
check(
  '★炼体·外功落后内功：外功一层只按练气一层本体（+15/+1），不吃金丹本体',
  `${bodyOf(1).health}/${bodyOf(1).defense}`,
  '15/1'
)

// 反推本体：baseAttributes 里混着装备与灵宠
const mixed = innateAttributesOf({
  base: { attack: 30, health: 200, defense: 20, speed: 15 },
  artifact: { attack: 10, health: 50, defense: 5, speed: 2 },
  pet: { attack: 10, health: 50, defense: 10, speed: 3 }
})
check('★反推本体四属性 = 10/100/5/10', Object.values(mixed).join('/'), '10/100/5/10')
check(
  '  没穿装备没灵宠时本体原样',
  Object.values(innateAttributesOf({ base: rawBase })).join('/'),
  '100/1000/50/10'
)
// 反推 → 再拼回：只有本体吃乘区，装备与灵宠平加
const roundTrip = playerPanel({
  level: 1,
  innate: mixed,
  artifact: { attack: 10, health: 50, defense: 5, speed: 2 },
  pet: { attack: 10, health: 50, defense: 10, speed: 3 }
})
check('★反推再拼回：攻 = 10×1 + 10 + 10 = 30', Number(roundTrip.attack.toFixed(4)), 30)
check('  反推再拼回：生命 = 100×1 + 50 + 50 = 200', Number(roundTrip.health.toFixed(4)), 200)

// 老档迁移（2026-11-16 P25）：本体 ×10，装备/灵宠加成不动、灵宠面板换新口径。
{
  const { actions: attrActions } = await import('../src/stores/modules/attributes.js')
  const oldPet = { tier: 1, quality: '下', level: 1, combatAttributes: { health: 80, attack: 4, defense: 1.6, speed: 10 } }
  const store = {
    // 老档口径：本体 10/100/5/10 + 出战灵宠 4/80/1.6/10（速度 10 → 20 是因为本体速度 10 + 灵宠 10）
    baseAttributes: { attack: 14, health: 180, defense: 6.6, speed: 20 },
    artifactBonuses: {},
    activePet: { ...oldPet, combatAttributes: { ...oldPet.combatAttributes } },
    attributeScaleVersion: 0,
    saveData() {},
    migrateAttributeScale: attrActions.migrateAttributeScale
  }
  const changed = store.migrateAttributeScale()
  check('★迁移：本体 ×10 后攻 = 100 + 新灵宠 40 = 140', store.baseAttributes.attack, 140)
  check('迁移：生命 = 1000 + 800 = 1800', store.baseAttributes.health, 1800)
  check('迁移：防御 = 50 + 16 = 66', store.baseAttributes.defense, 66)
  check('迁移：速度不放大 = 10 + 10 = 20', store.baseAttributes.speed, 20)
  check('迁移：出战灵宠面板换成新口径（攻 40）', store.activePet.combatAttributes.attack, 40)
  check('迁移：版本号置 1', store.attributeScaleVersion, 1)
  check('迁移：二次调用是 no-op', store.migrateAttributeScale(), false)
  check('迁移：有改动时返回 true', changed, true)
  // 只迁本体、不放大已经穿着的装备
  const geared = {
    baseAttributes: { attack: 20, health: 150, defense: 10, speed: 12 },
    artifactBonuses: { attack: 10, health: 50, defense: 5, speed: 2 },
    activePet: null,
    attributeScaleVersion: 0,
    saveData() {},
    migrateAttributeScale: attrActions.migrateAttributeScale
  }
  geared.migrateAttributeScale()
  check('★迁移只放本体：攻 = (20−10)×10 + 10 = 110', geared.baseAttributes.attack, 110)
  check('迁移只放本体：生命 = (150−50)×10 + 50 = 1050', geared.baseAttributes.health, 1050)
  check('迁移只放本体：速度不变 = 12', geared.baseAttributes.speed, 12)
}

// ---------- 2026-10-30 B1：子嗣寿命 / 陨落返还 / 讣告文案 ----------
// 断言基准表时关掉 ±5% 随机（真源同一套，只换 `lifespanJitter`）。
// ⚠ 内宅的 TUNING 在本文件里叫 `COURT`；裸 `TUNING` 是 harmony.js 的那份。
const NO_JITTER = { ...COURT, lifecycle: { ...COURT.lifecycle, lifespanJitter: 0 } }
const lifespanBase = level => offspringLifespanOf({ realmLevel: level }, NO_JITTER)
check('寿元：未启灵（realmLevel 0）走凡人档 80', lifespanBase(0), 80)
check('寿元：练气一层 120', lifespanBase(1), 120)
check('寿元：练气十层 120（练气段上限）', lifespanBase(10), 120)
check('寿元：筑基一层 200', lifespanBase(11), 200)
check('寿元：筑基十层 200', lifespanBase(20), 200)
check('寿元：金丹一层 500', lifespanBase(21), 500)
check('寿元：金丹十层 500', lifespanBase(30), 500)

// ±5% 随机：稳定、可复现、落在区间内
const jitter1 = lifespanJitterOf('c_9001', '桂测试')
check('★寿元随机：同 id+name 不重掷', lifespanJitterOf('c_9001', '桂测试'), jitter1)
check('★寿元随机：落在 ±5% 内', Math.abs(jitter1) <= 0.05 + 1e-9, true)
check('★寿元随机：不同 id 有差异', lifespanJitterOf('c_9002', '桂测试') !== jitter1, true)
check(
  '★寿元随机：妻妾与子嗣同一套公式',
  wifeLifespanOf({ id: 'w_j', name: '张氏', rank: 8 }),
  wifeLifespanBaseOf({ rank: 8 }) * (1 + lifespanJitterOf('w_j', '张氏'))
)

check('子嗣仙龄：365 游戏天 = 1 岁', offspringAgeYearsOf({ birthTime: -365 * GAME_SECONDS_PER_DAY }, 0), 1)
check('子嗣仙龄：没有 birthTime 返回 null', offspringAgeYearsOf({}, 0), null)

const mortal80 = { id: 'c_0080', name: '桂八十', realmLevel: 0, status: 'alive' }
const atAge = years => ({ ...mortal80, birthTime: -years * 365 * GAME_SECONDS_PER_DAY })
check('★80 岁凡人子嗣到寿元', isOffspringLifespanOverOf(atAge(80), 0, NO_JITTER), true)
check('79 岁凡人子嗣未到寿元', isOffspringLifespanOverOf(atAge(79), 0, NO_JITTER), false)
check('★90% 预告线：72 岁凡人进入预告', isOffspringLifespanWarningOf(atAge(72), 0, NO_JITTER), true)
check('90% 预告线：71 岁凡人还没进预告', isOffspringLifespanWarningOf(atAge(71), 0, NO_JITTER), false)
check(
  '★境界升级即延寿：119 岁的练气子嗣还活着',
  isOffspringLifespanOverOf({ ...atAge(119), realmLevel: 5 }, 0, NO_JITTER),
  false
)
check(
  '寿元边界：刚好 = 寿元（120）即判寿终',
  isOffspringLifespanOverOf({ ...atAge(120), realmLevel: 5 }, 0, NO_JITTER),
  true
)
check('…但同一岁数的凡人已经寿终', isOffspringLifespanOverOf(atAge(120), 0, NO_JITTER), true)
check('在世判定：陨落不算', isAliveOffspringOf({ status: 'fallen' }), false)
check('在世判定：寿终不算', isAliveOffspringOf({ status: 'passed_away' }), false)
check('在世判定：alive 算', isAliveOffspringOf({ status: 'alive' }), true)

// 子嗣自身词条 → 修炼加速（套软上限）
check('子嗣无词条：日增不加成', offspringTraitBonusOf({ realmLevel: 1, traits: [] }), 0)
check(
  '★老档词条（无 effect）子嗣日增也不加成',
  offspringTraitBonusOf({ realmLevel: 1, traits: mkBareTraits('rare', 'legend') }),
  0
)
check(
  '★子嗣 A 类词条套软上限（effect 合计 0.2 → cap 2.0 软化）',
  offspringTraitBonusOf({ realmLevel: 1, traits: mkTraits('rare', 'rare') }),
  applyBonusSoftCap(0.2, 2.0)
)
check(
  '★软上限：effect 合计 0.6 不等于线性 0.6',
  close(offspringTraitBonusOf({ realmLevel: 1, traits: mkTraits('legend', 'legend', 'legend') }), 0.6),
  false
)
const gainNoTrait = offspringCultivationGainOf(
  { hasRoot: true, rootCount: 1, realmLevel: 1, traits: [] },
  undefined,
  0
)
const gainTrait = offspringCultivationGainOf(
  { hasRoot: true, rootCount: 1, realmLevel: 1, traits: mkTraits('rare') },
  undefined,
  0
)
check(
  '★词条真加进子嗣日增（1 条稀有 → ×(1+0.0975)）',
  gainTrait / gainNoTrait,
  1 + applyBonusSoftCap(0.1, 2.0)
)

// 突破时间戳 → 讣告「几岁筑基 / 几岁结丹」
const birthAt = -79 * 365 * GAME_SECONDS_PER_DAY
check(
  '讣告（无突破记录）：只写寿终',
  formatOffspringObituaryOf({ id: 'c_o1', name: '桂某', realmLevel: 3, birthTime: birthAt }, 0),
  '桂某（练气三层 · 79 岁）寿终。'
)
check(
  '讣告（凡人）写「凡人」',
  formatOffspringObituaryOf({ id: 'c_o2', name: '桂某', realmLevel: 0, birthTime: birthAt }, 0),
  '桂某（凡人 · 79 岁）寿终。'
)
const breakthroughChild = {
  id: 'c_o3',
  name: '桂某',
  realmLevel: 21,
  birthTime: birthAt,
  realmBreakthroughs: {
    11: birthAt + 12 * 365 * GAME_SECONDS_PER_DAY,
    21: birthAt + 47 * 365 * GAME_SECONDS_PER_DAY
  }
}
check(
  '★讣告（有突破记录）：十二岁筑基，四十七岁金丹',
  formatOffspringObituaryOf(breakthroughChild, 0),
  '桂某（金丹一层 · 79 岁）寿终。十二岁筑基，四十七岁金丹。'
)
check('突破岁数：取首次', offspringBreakthroughAgesOf(breakthroughChild).foundation, 12)

// 横幅文案（第 2 档）
check('点名：1 个名字', rollCallOf(['张氏']), '张氏')
check('点名：3 个名字全列', rollCallOf(['a', 'b', 'c']), 'a · b · c')
check('★点名：超过 3 个写「等 N 人」', rollCallOf(['a', 'b', 'c', 'd']), 'a · b · c 等 4 人')
check(
  '★聚合讣告标题：妻妾 / 子嗣分列',
  formatObituaryText({ wives: ['张氏', '李氏'], offspring: ['桂一', '桂二', '桂三'] }).title,
  '今日寿终 · 妻妾 2 人、子嗣 3 人'
)
check('聚合讣告：只有子嗣也出标题', formatObituaryText({ offspring: ['桂一'] }).title, '今日寿终 · 子嗣 1 人')
check('聚合讣告：没人不出横幅', formatObituaryText({}).title, '')
// 2026-12-24 金丹点检：周引擎一次结 7 天，标题不再写「今日」；合并窗口攒多条写「近期」
check(
  '★聚合讣告：周结算（7 天）写「本周寿终」',
  formatObituaryText({ wives: ['张氏'], spanDays: 7 }).title,
  '本周寿终 · 妻妾 1 人'
)
check(
  '★聚合讣告：合并窗口攒了多条写「近期寿终」',
  formatObituaryText({ offspring: ['桂一', '桂二'], spanDays: 14, merged: true }).title,
  '近期寿终 · 子嗣 2 人'
)
check(
  '★聚合讣告：合并时仍优先写「离线期间」',
  formatObituaryText({ offspring: ['桂一'], spanDays: 7, merged: true, offline: true }).title,
  '离线期间 · 寿终 · 子嗣 1 人'
)
check('★横幅合并窗口：叮与讣告同为 20 现实秒', DING_MERGE_MS === 20000 && OBITUARY_MERGE_MS === 20000, true)
check(
  '★陨落横幅：返还修为 + 词条条数（老调用方带 traits 时照旧）',
  formatFallText({ deaths: [{ name: '桂一', realm: '练气三层' }], cultivation: 120, traits: 3 }).rollCall,
  '返还：修为 +120 · 词条 3 条'
)
check(
  '★陨落横幅（词条 v2）：不返还词条时只写修为',
  formatFallText({ deaths: [{ name: '桂一', realm: '练气三层' }], cultivation: 120, traits: 0 }).rollCall,
  '返还：修为 +120'
)
check(
  '★有喜仍是「叮」',
  formatNoticeText({ kind: 'ding', count: 2 }).message,
  '宿主您好，系统显示您子嗣加2，请注意查看'
)
// 2026-11-22 S2：资源不足横幅 —— 标题跟资源走、detail 原样带出、跳转按钮至少一个
check('资源不足：灵石标题', formatResourceText({ resource: 'spiritual' }).title, '灵石不足')
check(
  '资源不足：detail 原样带出',
  formatResourceText({ resource: 'contribution', detail: '贡献点不足（需要 300）' }).message,
  '贡献点不足（需要 300）'
)
check('资源不足：未知资源退回灵石', formatResourceText({ resource: 'nope' }).title, '灵石不足')
check(
  '资源不足：每种资源都带跳转',
  Object.values(RESOURCE_GUIDE).every(g => Array.isArray(g.actions) && g.actions.length > 0),
  true
)
check(
  '资源不足：kind=resource 走同一条 formatNoticeText',
  formatNoticeText({ kind: 'resource', resource: 'material', detail: '材料不足' }).actions.length > 0,
  true
)
// #38 材料横幅细化（2026-12-23）：按场景给对应去处，而不是一句「去探索或秘境」
{
  const ex = materialGuideOf({ scene: 'exchange', tier: 2 })
  check('★材料横幅：兑换场景标题带阶位', ex.title, '材料不足 · 2 阶兑换')
  check(
    '★材料横幅：兑换场景给封地仓 / 探索 / 秘境三处',
    ex.actions.map(a => a.to).join(','),
    '/estate,/exploration,/dungeon'
  )
  check('★材料横幅：兑换场景说明三换二只认同阶五系', /同阶五系/.test(ex.rollCall) && /跨阶换不了/.test(ex.rollCall), true)
  const col = materialGuideOf({
    scene: 'collect',
    category: '灵植',
    tierMin: 1,
    tierMax: 2,
    need: 1,
    have: 2
  })
  check('★材料横幅：交物品标题带品类与阶段', col.title, '材料不足 · 灵植 1~2 阶')
  check('★材料横幅：交物品给封地仓 / 探索两条去处', /封地仓/.test(col.rollCall) && /探索/.test(col.rollCall), true)
  check('★材料横幅：交物品说明三换二不指定品类', /不指定品类/.test(col.rollCall), true)
  const art = materialGuideOf({ scene: 'collect', category: '灵器', tierMin: 2, tierMax: 2, need: 1, have: 0 })
  check('★材料横幅：灵器走百艺、不去探索', art.actions.map(a => a.to).join(','), '/arts')
  check('★材料横幅：灵器点明三换二 / 探索产不出', /产不出/.test(art.rollCall), true)
  const bath = materialGuideOf({ scene: 'bath', elements: ['金', '水'] })
  check('★材料横幅：药浴标题带缺的系', bath.title, '材料不足 · 药浴缺金、水系')
  check('★材料横幅：药浴先指坊市兑换', bath.actions[0].to, '/shop')
  check('★材料横幅：无场景退回 null（走通用句）', materialGuideOf({} ), null)
  const ctx = formatResourceText({
    resource: 'material',
    detail: '该阶凑不齐 3 件可换材料',
    material: { scene: 'exchange', tier: 3 }
  })
  check('★材料横幅：上下文生效时标题走场景', ctx.title, '材料不足 · 3 阶兑换')
  check('★材料横幅：detail 原样带出（不变）', ctx.message, '该阶凑不齐 3 件可换材料')
  check(
    '★材料横幅：非 material 资源忽略 material 上下文',
    formatResourceText({ resource: 'spiritual', detail: 'x', material: { scene: 'exchange', tier: 3 } }).title,
    '灵石不足'
  )
  check(
    '★材料横幅：通用句也按补料优先级（封地仓 → 三换二 → 探索）',
    /封地仓/.test(RESOURCE_GUIDE.material.rollCall) && /三换二/.test(RESOURCE_GUIDE.material.rollCall),
    true
  )
  check(
    '★材料横幅：每条场景动作的 to 互不重复（横幅 key 用 to）',
    ['exchange', 'collect', 'bath'].every(scene => {
      const g = materialGuideOf(scene === 'collect' ? { scene, category: '灵材' } : scene === 'bath' ? { scene } : { scene, tier: 1 })
      return new Set(g.actions.map(a => a.to)).size === g.actions.length
    }),
    true
  )
}

// 事件总线：订阅 → 收到 → 退订后不再收到
{
  const seen = []
  const off = onDing(payload => seen.push(payload.kind || 'ding'))
  emitNotice({ kind: 'obituary', wives: ['张氏'] })
  off()
  emitNotice({ kind: 'fall', deaths: [{ name: '桂一' }] })
  check('★横幅总线：只收到订阅期内的那一条', seen.join(','), 'obituary')
  clearDingListeners()
}

// 2026-12-24 金丹点检：讣告合并窗口（窗口内第一条立刻弹，后续累计，窗口末补一条）
{
  clearDingListeners()
  const seen = []
  const off = onDing(payload => seen.push(payload))
  emitNotice({ kind: 'obituary', wives: ['张氏'], spanDays: 7 })
  check('★讣告合并：窗口内第一条立刻弹', seen.length, 1)
  check('★讣告合并：首条带跨度 7 天', seen[0].spanDays, 7)
  emitNotice({ kind: 'obituary', wives: ['李氏'], offspring: ['桂一'], spanDays: 7 })
  emitNotice({ kind: 'obituary', offspring: ['桂二'], spanDays: 7 })
  check('★讣告合并：窗口内后续只累计、不打断', seen.length, 1)
  flushPendingNotices()
  const merged = seen[seen.length - 1]
  check('★讣告合并：窗口结束补一条合并横幅', seen.length, 2)
  check('★讣告合并：妻妾名单累加', merged.wives.join(','), '李氏')
  check('★讣告合并：子嗣名单累加', merged.offspring.join(','), '桂一,桂二')
  // 首条已单独弹过，合并横幅只累计窗口内的 2 批（7 + 7 天）
  check('★讣告合并：标记 merged 并累加跨度', merged.merged === true && merged.spanDays, 14)
  check(
    '★讣告合并：合并横幅标题写「近期寿终」',
    formatObituaryText(merged).title,
    '近期寿终 · 妻妾 1 人、子嗣 2 人'
  )
  // 合并完窗口关闭：下一条又是立刻弹
  emitNotice({ kind: 'obituary', wives: ['王氏'], spanDays: 1 })
  check('★讣告合并：窗口结束后下一条恢复立刻弹', seen.length, 3)
  check('★讣告合并：窗口后首条不带 merged', !!seen[2].merged, false)
  off()
  clearDingListeners()
}

// ---------- P62 阶段 C（2026-11-13）：离线活跃索引 / 收尾结清 ----------
// 目的：验证桶划分（修士 / 历练 / 繁育 / 在岗 / 凡人事件线）与「块内存活天数」的精度，
//       —— 这是把内宅 6 遍全扫改小的唯一依据，桶划错了不会报错，只会悄悄少算产出。
{
  const DAYS = GAME_SECONDS_PER_DAY
  const NOW = 1000 * DAYS
  const mk = (id, patch = {}) => ({
    id,
    name: id,
    gender: 'male',
    hasRoot: false,
    birthTime: NOW - 40 * 365 * DAYS,
    realmLevel: 0,
    status: 'alive',
    job: null,
    spouse: null,
    ...patch
  })
  const family = [
    // 凡人 · 在岗（庄头）
    mk('mortal_worker', { job: 'steward' }),
    // 修士
    mk('rooted', { hasRoot: true, realmLevel: 3 }),
    // 已故：任何桶都不进
    mk('dead_one', { status: 'passed_away' }),
    // 13 岁未婚男：还没到婚配，只进「到点队列」
    mk('young_male', { birthTime: NOW - 13 * 365 * DAYS }),
    // 已婚成年男：繁育桶
    mk('adult_male', { birthTime: NOW - 30 * 365 * DAYS, spouse: { name: '某氏', rank: 1 } }),
    // 配了历练：历练桶（2026-11-26 #2 起「养伤中」不再单列进桶）
    mk('explorer', { expeditionMode: 'explore', injuryDays: 2 })
  ]
  const index = buildOffspringIndexOf(family, NOW, { blockDays: 180 })
  check('阶段 C：存活人口不含已故', index.aliveCount, 5)
  check('阶段 C：修士桶只有有灵根的', index.cultivators.map(c => c.id).join(','), 'rooted')
  check('阶段 C：历练桶只收配了历练的', index.expedition.map(c => c.id).join(','), 'explorer')
  // 繁育桶口径 = 男性 +（已婚 或 块末能到青年）⇒ 成年男都进，未成年男进到点队列
  check('阶段 C：成年男进繁育桶（含未婚）', index.breeders.map(c => c.id).join(','),
    'mortal_worker,rooted,adult_male,explorer')
  check('阶段 C：未婚未成年男进到点队列', index.youngMales.map(e => e.child.id).join(','), 'young_male')
  check('阶段 C：在岗桶只收在岗的', index.workers.map(c => c.id).join(','), 'mortal_worker')
  check('阶段 C：已故的人不进任何桶', index.breeders.some(c => c.id === 'dead_one'), false)
  const mortalDeathTimes = index.mortalDeaths.map(e => e.at)
  check('阶段 C：凡人死亡线按到期时刻升序',
    mortalDeathTimes.every((at, i) => i === 0 || at >= mortalDeathTimes[i - 1]), true)
  check('阶段 C：有灵根的不进凡人死亡线', index.mortalDeathAt.has('rooted'), false)

  // 婚配到点 = 出生 + 14 岁（5110 天）
  check('阶段 C：婚配到点 = 出生 + 5110 天',
    offspringMarryReadySecondsOf({ birthTime: 0, hasRoot: false }), 5110 * DAYS)
  // 寿元到期 = 出生 + 寿元 × 365 天（含 ±5% 稳定随机）
  const mortal80 = { id: 'm1', name: '桂某', hasRoot: false, birthTime: 0, realmLevel: 0 }
  const deathAt = offspringDeathSecondsOf(mortal80)
  check('阶段 C：寿元到期时刻 = 出生 + 寿元',
    Math.round(offspringAgeYearsOf(mortal80, deathAt) * 100) / 100,
    Math.round(offspringLifespanOf(mortal80) * 100) / 100)
  check('阶段 C：预告线 = 寿元 90% 处',
    Math.round(offspringAgeYearsOf(mortal80, offspringLifespanWarnSecondsOf(mortal80)) * 100) / 100,
    Math.round(offspringLifespanOf(mortal80) * 0.9 * 100) / 100)

  // 收尾结清：块内死了的只算死亡前的午夜
  check('阶段 C：块内没死 → 整块算', blockWorkDaysOf(0, 10, null), 10)
  check('阶段 C：死亡日在块前 → 0 天', blockWorkDaysOf(0, 10, 0), 0)
  check('阶段 C：死于第 6 个午夜 → 只算 5 天', blockWorkDaysOf(0, 10, 6 * DAYS), 5)
  check('阶段 C：死亡时刻在半天处 → 向上取整到该午夜', blockWorkDaysOf(0, 10, 5.5 * DAYS), 5)
  check('阶段 C：块起点不在午夜 → 按第一个午夜起算', blockWorkDaysOf(0.5 * DAYS, 3, 2.5 * DAYS), 2)
  check('阶段 C：死亡晚于整块 → 整块算', blockWorkDaysOf(0, 10, 99 * DAYS), 10)

  // 家族工作一块的产出（账算在纯函数里，块内寿终用 workDays 收尾结清）
  const steward = familyJobOutputOf(familyJobById('steward'))
  check('阶段 C：庄头 10 天现银 = 150 × 10', familyJobBlockOutputOf(steward, 1, {}, 10).secular, 1500)
  check('阶段 C：庄头只活 5 天 → 只结 750',
    familyJobBlockOutputOf(steward, 1, {}, blockWorkDaysOf(0, 10, 6 * DAYS)).secular, 750)
  const accountant = familyJobOutputOf(familyJobById('accountant'))
  const accTen = familyJobBlockOutputOf(accountant, 1, {}, 10)
  check('阶段 C：账房 0.5 × 10 天 = 5 灵石', accTen.spiritual, 5)
  check('阶段 C：账房余数清零', accTen.progress.spiritual, 0)
  const accOdd = familyJobBlockOutputOf(accountant, 1, {}, 3)
  check('阶段 C：账房 0.5 × 3 天 = 1 灵石 + 余 0.5', accOdd.spiritual, 1)
  check('阶段 C：账房余数记账（0.5）', accOdd.progress.spiritual, 0.5)
  const accBonus = familyJobBlockOutputOf(accountant, 1.1, {}, 10)
  check('阶段 C：岗位词条 +10% → 0.55 × 10 = 5 灵石 + 余 0.5', accBonus.spiritual, 5)
  check('阶段 C：词条加成的余数也记账', Math.round(accBonus.progress.spiritual * 100) / 100, 0.5)
  check('阶段 C：0 天不产', familyJobBlockOutputOf(steward, 1, {}, 0).secular, 0)
}

// ---------- 2026-10-30 A1-3：突破提示（第 3 档居中弹窗） ----------
//
// 口径见《下一步》A1-3 §2.2 / §五。断言只覆盖**纯函数**：文案格式 / 连升合并 / 队列溢出，
// 弹窗本体（n-modal）与「不暂停时钟」靠代码审查与手工验收。
{
  // 绝对值取 combatPanel、增量取前后差（示例数值照抄《下一步》A1-3 §2.2）
  const inner = buildBreakthroughRecord({
    kind: 'inner',
    fromLevel: 6,
    toLevel: 9,
    panelBefore: { attack: 17.2, health: 172, defense: 8.6, speed: 17.2 },
    panelAfter: { attack: 20.8, health: 208, defense: 10.4, speed: 20.8 }
  })
  check('★突破文案：练气六层 → 练气九层', breakthroughTitleOf(inner), '练气六层 → 练气九层')
  check('★突破文案：内功四项，增量带括号', breakthroughLineOf(inner),
    '练气六层→练气九层。攻 21（+4） · 生命 208（+36） · 防御 10（+2） · 速度 21（+4）')
  check('突破文案：外功只写生命 / 防御', breakthroughRowsOf({ ...inner, kind: 'body' }).map(r => r.label).join(','), '生命,防御')

  // 一律取整（玩家可见数字除百分比外不出现小数点）
  check('★数字格式：整数原样', formatAttrNumber(208), '208')
  check('★数字格式：小数取整', formatAttrNumber(20.84), '21')
  check('数字格式：脏值兜底', formatAttrNumber(null), '0')

  // 同一次结算连升多级 → 合并成一条（起点用旧的、终点用新的）
  const body3 = buildBreakthroughRecord({
    kind: 'body', fromLevel: 3, toLevel: 4, batchId: 'b1',
    panelBefore: { health: 30, defense: 3 }, panelAfter: { health: 40, defense: 4 }
  })
  const body4 = buildBreakthroughRecord({
    kind: 'body', fromLevel: 4, toLevel: 5, batchId: 'b1',
    panelBefore: { health: 40, defense: 4 }, panelAfter: { health: 50, defense: 5 }
  })
  const body6 = buildBreakthroughRecord({
    kind: 'body', fromLevel: 5, toLevel: 6, batchId: 'b1',
    panelBefore: { health: 50, defense: 5 }, panelAfter: { health: 62, defense: 6 }
  })
  let q = enqueueBreakthrough([], body3)
  q = enqueueBreakthrough(q, body4)
  q = enqueueBreakthrough(q, body6)
  check('★连升合并：三次进队只留一条', q.length, 1)
  check('★连升合并：起点取第一次、终点取最后一次', breakthroughTitleOf(q[0]), '炼体三层 → 炼体六层')
  check('连升合并：面板增量是累计差', breakthroughRowsOf(q[0])[0].delta, '+32')

  // R15 突破赠礼（2026-12-02）：弹窗逐条显示；连升多级时同阶合并、跨阶并列
  check('突破赠礼：外功不发匣（无赠礼文案）', breakthroughChestTextOf(body3), '')
  const chestA = buildBreakthroughRecord({
    kind: 'inner', fromLevel: 2, toLevel: 3, batchId: 'c1', chestTier: 1
  })
  const chestB = buildBreakthroughRecord({
    kind: 'inner', fromLevel: 3, toLevel: 4, batchId: 'c1', chestTier: 2
  })
  check('突破赠礼：单次文案', breakthroughChestTextOf(chestA), '一阶木匣 ×1')
  let chestQ = enqueueBreakthrough([], chestA)
  chestQ = enqueueBreakthrough(chestQ, chestB)
  check('★突破赠礼：连升合并后追赠礼清单', breakthroughChestTextOf(chestQ[0]), '一阶木匣 ×1、二阶铁匣 ×1')

  // 跨结算分开弹；队列上限 5，超出折叠成一条「共 M 次」放队尾
  let many = []
  for (let lv = 1; lv <= 6; lv += 1) {
    many = enqueueBreakthrough(
      many,
      buildBreakthroughRecord({
        kind: 'inner', fromLevel: lv, toLevel: lv + 1, batchId: `s${lv}`,
        panelBefore: { attack: lv, health: lv * 10, defense: lv, speed: lv },
        panelAfter: { attack: lv + 1, health: (lv + 1) * 10, defense: lv + 1, speed: lv + 1 }
      })
    )
  }
  check('★队列上限：最多 5 条', many.length, BREAKTHROUGH_NOTICE_LIMIT)
  check('★队列溢出不丢：末尾是折叠汇总', many[many.length - 1].collapsed, true)
  check('★队列溢出不丢：共 M 次 = 被折叠的总条数', breakthroughTitleOf(many[many.length - 1]), '突破至练气七层（共 2 次）')

  // 离线重放期间静默：只进报告、不弹窗
  {
    const seen = []
    const off = onBreakthrough(r => seen.push(r))
    setBreakthroughSilent(true)
    emitBreakthrough(inner)
    setBreakthroughSilent(false)
    emitBreakthrough(inner)
    off()
    check('★离线静默：重放期间不推弹窗，恢复后照常', seen.length, 1)
    check('静默开关复位', isBreakthroughSilent(), false)
    clearBreakthroughListeners()
  }
}

// 接线：`core.tryBreakthrough` 真的会把「面板前后差」推给订阅者（store 侧唯一的调用点）
{
  const { actions: coreActions } = await import('../src/stores/modules/core.js')
  const seen = []
  const off = onBreakthrough(r => seen.push(r))
  const store = {
    level: 1,
    cultivation: 100,
    maxCultivation: 100,
    breakthroughCount: 0,
    spirit: 0,
    spiritRate: 1,
    unlockedRealms: [],
    overallHarmony: 1,
    isLandTierSufficient: true,
    // 本体 × 本体乘区（P25，2026-11-16）；装备 / 灵宠 / 炼体都没变，
    // 练气一层 → 二层 = 小境界 1.0 → 1.1，攻击差分 = 100 × 0.1 = 10
    get combatPanel() {
      const mult = realmPanelMultiplierOf(this.level)
      return {
        attack: 100 * mult,
        health: 1000 * mult,
        defense: 50 * mult,
        speed: 10 * speedMultiplierOf(this.level)
      }
    },
    saveData() {},
    tryBreakthrough: coreActions.tryBreakthrough
  }
  const ok = store.tryBreakthrough({ batchId: 'x' })
  off()
  check('★接线：突破成功', ok, true)
  check('★接线：推了一条突破提示', seen.length, 1)
  check(
    '★接线：带前后境界与批次号',
    `${seen[0]?.fromLabel}→${seen[0]?.toLabel}|${seen[0]?.batchId}`,
    '练气一层→练气二层|x'
  )
  check('★接线：增量按本体算（小境界 1.0 → 1.1，100 × 0.1 = 10）', breakthroughRowsOf(seen[0])[0].delta, '+10')

  // mock store 没有 combatPanel（verify-bath 那种）时只静默跳过，不能抛
  const bare = []
  const off2 = onBreakthrough(r => bare.push(r))
  const noPanel = { ...store, combatPanel: undefined, level: 1, tryBreakthrough: coreActions.tryBreakthrough }
  noPanel.saveData = () => {}
  let threw = false
  try {
    noPanel.tryBreakthrough()
  } catch {
    threw = true
  }
  off2()
  check('无 combatPanel 的 mock 不抛错', threw, false)
  check('无 combatPanel 时不推提示', bare.length, 0)
  clearBreakthroughListeners()
}

// ---------- 输出 ----------

// ---------- 8z. 非心法效果（P56-c，2026-11-01）----------
//
// 真源《功法系统》§5.3 / §8.1 #4~#7：categoryBase **5/5/4+2/4%**、
// cap **80/60/80/80%**、`coef = 1.12^score` 不缩放、器诀与词条加算、心法不进这条。
const CB = EFFECT_TUNING.categoryBase
check('★非心法基准·法术 攻击 5%', CB.法术.attack, 0.05)
check('★非心法基准·身法 速度 5%', CB.身法.speed, 0.05)
check('★非心法基准·炼体 气血 4% / 防御 2%', `${CB.炼体.health}/${CB.炼体.defense}`, '0.04/0.02')
check('★非心法基准·器诀 装备 4%', CB.器诀.equip, 0.04)
check('心法不在非心法基准表里', CB.心法, undefined)
check(
  '★软上限 cap 攻击 .8 / 速度 .6 / 气血 .8 / 防御 .8',
  NON_ART_STATS.map(k => EFFECT_TUNING.softCap[k]).join('/'),
  '0.8/0.6/0.8/0.8'
)

// coef = 1.12^score，score = 3×(阶−1) + 品序
check('品序 low/mid/high/peak = 0/1/2/3', Object.values(QUALITY_INDEX).join(''), '0123')
check('score·一阶下品 = 0', artEffectScoreOf({ tier: 1, quality: 'low' }), 0)
check('score·四阶极品 = 12', artEffectScoreOf({ tier: 4, quality: 'peak' }), 12)
check('★coef·一阶下品 = 1.000', artEffectCoefOf({ tier: 1, quality: 'low' }).toFixed(3), '1.000')
check('★coef·一阶极品 = 1.405', artEffectCoefOf({ tier: 1, quality: 'peak' }).toFixed(3), '1.405')
check('★coef·四阶极品 = 3.896', artEffectCoefOf({ tier: 4, quality: 'peak' }).toFixed(3), '3.896')
check(
  '同阶严格 peak > high > mid > low',
  [1, 2, 3, 4].every(tier =>
    ['peak', 'high', 'mid', 'low']
      .map(q => artEffectCoefOf({ tier, quality: q }))
      .every((v, i, arr) => i === 0 || arr[i - 1] > v)
  ),
  true
)

// 满级总效果 = categoryBase × coef；按等级线性
const SPELL_LOW = { tier: 1, quality: 'low', category: '法术' } // 一阶下品法术
check('★一阶下品法术满级 = +5%', artEffectMaxOf(SPELL_LOW, 'attack'), 0.05)
check('★一阶极品法术满级 = +7.02%', artEffectMaxOf({ tier: 1, quality: 'peak', category: '法术' }, 'attack').toFixed(4), '0.0702')
check('未知通道返回 0', artEffectMaxOf(SPELL_LOW, 'defense'), 0)
check('等级 10 / 10 = 满级', artEffectValueOf(SPELL_LOW, { practiceSeconds: T1_MAX_HOURS * 3600 }, 'attack'), 0.05)
check('等级 5 / 10 = 一半', artEffectValueOf(SPELL_LOW, { practiceSeconds: qiArtCumulativeHoursOf(5) * 3600 }, 'attack').toFixed(4), '0.0250')
check('等级 1 = 满级的 1/10（学过就有，不是 0）', artEffectValueOf(SPELL_LOW, { practiceSeconds: 0 }, 'attack').toFixed(4), '0.0050')

// 软上限 B：cap × (1 − e^(−原始/cap))
check('★软上限 @原始 = cap → 0.632×cap', artEffectSoftCapOf(0.8, 0.8).toFixed(4), '0.5057')
check('★软上限 @原始 = 10×cap → 收在 cap 以内', artEffectSoftCapOf(8, 0.8) < 0.8, true)
check('软上限：原始 0 → 0', artEffectSoftCapOf(0, 0.8), 0)
check('软上限：永远小于原始（原始 > 0）', artEffectSoftCapOf(0.05, 0.8) < 0.05, true)
check('速度 cap 更紧（0.6）', artEffectSoftCapOf(0.6, 0.6).toFixed(4), '0.3793')

// 聚合：同一条通道先加总，再套一次软上限
const twoSpells = {
  ...base,
  qiArts: {
    ...base.qiArts,
    known: { ...base.qiArts.known, suichen_ji: MAX_ENTRY, jinmang_ci: MAX_ENTRY }
  }
}
check('★两本法术原始值 = 5% + 5.6%', nonArtRawEffectsOf(twoSpells).attack.toFixed(4), '0.1060')
check(
  '★两本法术套一次软上限（不是各套一次）',
  nonArtEffectsOf(twoSpells).attack.toFixed(4),
  (0.8 * (1 - Math.exp(-0.106 / 0.8))).toFixed(4)
)
check('法术不给气血/防御/速度', `${nonArtRawEffectsOf(twoSpells).health}/${nonArtRawEffectsOf(twoSpells).defense}/${nonArtRawEffectsOf(twoSpells).speed}`, '0/0/0')
check('开局（只有心法）四属性全 0', NON_ART_STATS.every(k => nonArtEffectsOf(base)[k] === 0), true)
check('逐本清单只收非心法', nonArtEffectPartsOf(twoSpells).every(p => p.art.category !== '心法'), true)

// 器诀：按器型的装备百分比，缺失 equipType = 全部灵器
const swordArts = {
  ...base,
  qiArts: {
    ...base.qiArts,
    known: { ...base.qiArts.known, fengyun_jianjue: MAX_ENTRY, yanqi_jue: MAX_ENTRY }
  }
}
const vesselMap = vesselArtBonusMapOf(swordArts)
check('★剑诀只进「剑」这一格', vesselMap['剑'].toFixed(4), '0.0502')
check('★缺 equipType 的器诀进「*」（全部灵器）', vesselMap['*'].toFixed(4), '0.0400')
check('飞剑按「剑」算（与专精共用别名表）', vesselArtBonusForTypeOf(vesselMap, '飞剑').toFixed(4), '0.0902')
check('盾吃不到剑诀', vesselArtBonusForTypeOf(vesselMap, '盾').toFixed(4), '0.0400')
check('器诀不进四属性', NON_ART_STATS.every(k => nonArtRawEffectsOf(swordArts)[k] === 0), true)
check('剑诀满级 text 带器型名', artEffectTextOf(QI_ART_MAP.fengyun_jianjue, MAX_ENTRY), '剑装备 +5.0%')
check('炼体 text 双通道', artEffectTextOf(QI_ART_MAP.jingang_lianti, { practiceSeconds: 0 }), '气血 +0.4% · 防御 +0.2%')

// UI：收益递减提示（§4.4，只提示、不显示精确上限）
check('攻击原始 0.6 > cap×0.7 → 提示递减', artEffectDecayingOf(0.6, 'attack'), true)
check('攻击原始 0.5 → 不提示', artEffectDecayingOf(0.5, 'attack'), false)
check('速度 cap 更小，0.45 就算递减', artEffectDecayingOf(0.45, 'speed'), true)

// ---------- 8z-2. 御兽诀（2026-12-26 快办批-2）：法术类 + `effectBase` 单本覆盖 ----------
const YUSHOU = QI_ART_MAP.yushou_jue
check('御兽诀：法术类 / 练气中品 / 兽灵根', [YUSHOU.category, YUSHOU.grade, YUSHOU.elements.join(',')].join('|'), '法术|qi_mid|beast')
check('御兽诀：单本 effectBase 只给灵宠经验 10%', JSON.stringify(statsOf(YUSHOU)), JSON.stringify({ petXp: 0.10 }))
check('★御兽诀满级灵宠经验 = 0.10 × 1.12 = 0.112', artEffectMaxOf(YUSHOU, 'petXp').toFixed(4), '0.1120')
check('★御兽诀满级不给攻击（覆盖法术类基准 5%）', artEffectMaxOf(YUSHOU, 'attack'), 0)
check('御兽诀 5 级 = 满级一半', artEffectMaxOf(YUSHOU, 'petXp') * 0.5, artEffectValueOf(YUSHOU, { practiceSeconds: qiArtCumulativeHoursOf(5) * 3600 }, 'petXp'))
check('御兽诀 1 级 = 满级的 1/10（学过就有）', artEffectValueOf(YUSHOU, { practiceSeconds: 0 }, 'petXp').toFixed(4), '0.0112')
check('statsOf 回归：普通法术仍走类别基准 攻击 5%', JSON.stringify(statsOf(SPELL_LOW)), JSON.stringify({ attack: 0.05 }))
check('petXp 软上限 cap = 0.5', EFFECT_TUNING.softCap.petXp, 0.5)
const withYushou = {
  ...base,
  qiArts: {
    ...base.qiArts,
    known: { ...base.qiArts.known, yushou_jue: MAX_ENTRY }
  }
}
check(
  '★御兽诀满级套软上限后实际灵宠经验（0.5×(1−e^(−0.112/0.5))）',
  nonArtEffectsOf(withYushou).petXp.toFixed(4),
  (0.5 * (1 - Math.exp(-0.112 / 0.5))).toFixed(4)
)
check(
  '御兽诀不给四属性（全 0）',
  NON_ART_STATS.every(k => nonArtRawEffectsOf(withYushou)[k] === 0),
  true
)
check('御兽诀 text = 灵宠经验 +11.2%', artEffectTextOf(YUSHOU, MAX_ENTRY), '灵宠经验 +11.2%')
check('开局（无御兽诀）灵宠经验 = 0', nonArtEffectsOf(base).petXp, 0)

// ---------- 9. 静态结构检查：getter 被当成方法调用 ----------
//
// ⚠ **Pinia 的 getter 是 computed 属性，不是方法** —— `this.dimensionBreakdown()` 会去
//   调用那个**数组**，抛 `is not a function`。
//   这个 bug 真的发生过：`practice.js` 的 `bestImprovement` 这么写，而它只在
//   **被门槛拦住时**才求值（Cultivation.vue 的 `v-if="blockedByGate"`），
//   所以练气一层→二层一路平推都正常，**第一次触发是「练气二层圆满」** —— 那一页整页白屏。
//   静态扫一遍就能提前发现，成本几乎为零。
{
  const { readdirSync, readFileSync } = await import('node:fs')
  const path = await import('node:path')
  const getterNames = new Set()
  const actionNames = new Set()
  const collectTopLevel = (src, keyword) => {
    const m = src.match(new RegExp(`export const ${keyword} = \\{([\\s\\S]*?)\\n\\}`))
    if (!m) return
    for (const hit of m[1].matchAll(/^ {2}([A-Za-z_$][\w$]*)\s*\(/gm)) {
      ;(keyword === 'getters' ? getterNames : actionNames).add(hit[1])
    }
  }
  const dir = 'src/stores/modules'
  for (const f of readdirSync(dir)) {
    const src = readFileSync(path.join(dir, f), 'utf8')
    collectTopLevel(src, 'getters')
    collectTopLevel(src, 'actions')
  }
  // 自检：扫描器要是失效了（正则没匹配上），这条会先红
  check('静态检查：扫到了 getter 定义（防扫描器失效）', getterNames.size > 50, true)

  const offenders = []
  const scan = (file, src) => {
    src.split('\n').forEach((line, i) => {
      // 跳过注释行 —— 别把注释里举的反例当成真错
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
      for (const hit of line.matchAll(/(?:this|playerStore)\.([A-Za-z_$][\w$]*)\(\)/g)) {
        const n = hit[1]
        if (getterNames.has(n) && !actionNames.has(n)) offenders.push(`${file}:${i + 1} ${n}`)
      }
    })
  }
  for (const f of readdirSync(dir)) scan(`${dir}/${f}`, readFileSync(path.join(dir, f), 'utf8'))
  for (const f of readdirSync('src/views')) scan(`src/views/${f}`, readFileSync(path.join('src/views', f), 'utf8'))
  check('★没有把 getter 当方法调的地方', offenders.join(' | ') || '无', '无')
}

// ---------- 2026-12-24：通用心法红点判据（安排上就消） ----------

const universalRedDotOf = qiArts => hasUnassignedUniversalArtOf(qiArts)
const htKnown = { huangting_jing: { practiceSeconds: 0 } }
const tmKnown = { tongming_jing: { practiceSeconds: 0 } }

check('通用心法红点：已习得黄庭经、未安排 → 亮', universalRedDotOf({ active: 'lv_sequential', backup: null, known: htKnown }), true)
check('通用心法红点：黄庭经设为主修 → 消', universalRedDotOf({ active: 'huangting_jing', backup: null, known: htKnown }), false)
check('通用心法红点：黄庭经设为备选 → 消', universalRedDotOf({ active: 'lv_sequential', backup: 'huangting_jing', known: htKnown }), false)
check('通用心法红点：未安排但已练满 → 不亮', universalRedDotOf({ active: 'lv_sequential', backup: null, known: { huangting_jing: { practiceSeconds: 1e12 } } }), false)
check('通用心法红点：两本都习得、只安排黄庭经 → 消（安排任意一本即全消）', universalRedDotOf({ active: 'huangting_jing', backup: null, known: { ...htKnown, ...tmKnown } }), false)
check('通用心法红点：通明经备选、黄庭经未安排 → 消（截图场景）', universalRedDotOf({ active: 'beast_vessel_found', backup: 'tongming_jing', known: { ...htKnown, ...tmKnown } }), false)
check('通用心法红点：只把非通用心法设备选、通用都没安排 → 仍亮', universalRedDotOf({ active: 'beast_vessel_found', backup: 'lv_sequential', known: { ...htKnown, ...tmKnown, lv_sequential: { practiceSeconds: 0 } } }), true)
check('通用心法红点：两本都安排（一本主修一本备选）→ 消', universalRedDotOf({ active: 'huangting_jing', backup: 'tongming_jing', known: { ...htKnown, ...tmKnown } }), false)
check('通用心法红点：未习得通用心法 → 不亮', universalRedDotOf({ active: 'lv_sequential', backup: null, known: { lv_sequential: { practiceSeconds: 0 } } }), false)

// ---------- 输出 ----------

if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言${FILTER ? `（filter=${FILTER}）` : ''}`)
  process.exit(0)
}

const pad = (s, n) => String(s).padEnd(n, ' ')
const width = Math.max(...results.map(r => [...r.label].length)) + 2

console.log('\n纯函数断言（连乘契合度 + 同参六档 · 模块二《多子多福》）\n')
for (const r of results) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  const detail = r.detail ? `   ${r.detail}` : ''
  const show = typeof r.actual === 'number' ? r.actual.toFixed(4) : r.actual
  console.log(`[${mark}] ${pad(r.label, width)} ${show}${detail}`)
}

console.log(`\n${results.length - failures}/${results.length} 通过`)
if (failures > 0) {
  console.error(`\n${failures} 条断言失败\n`)
  process.exit(1)
}
console.log('全部通过 ✅\n')
