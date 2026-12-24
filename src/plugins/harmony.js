// 契合度：修行系统的唯一真源
//
//   综合契合度 = 功法契合 × 同参契合                              每维归一到 [0,1]
//   修炼速度   = 灵地基础产出 × (0.98 + SpeedFit × 0.32) × spiritRate
//                × 本命数量系数 × 行功带宽 × (1 + 子嗣修炼加成) × 门控补偿
//
// ⚠ 2026-12-17 批次 22「换地图」：灵地契合恒 1.0，三维连乘退化为二维（功法×同参）。
//   灵地变成进度标记（解锁新 tier 自动切换），不再是「选对/选错」的决策；
//   `spiritLand` 字段仍返回 1.0，供三维雷达图显示（UI 口径不变）。
//
// 三维里**只有同参**换了口径（2026-10-28 B7）：从六档离散值改成三层标签重合度，
// 公式在 `tagHarmony.js`，这里只做「对本命集合取最高」的转发。
//
//   ⚠ 2026-10-19 的 GateFit / SpeedFit 拆分 **2026-10-31（P56-a）已合并**：
//     旧拆分的唯一理由是「熟练度只加速、不帮门槛」，熟练度并入心法等级加成后两边同源，
//     `includeProficiency` / `calcHarmonyPair` 整条删除（《功法系统》§3.2）。
//     现在只有一套「综合契合度」，门槛与修炼速度都读它。
//
// ⚠ **2026-10-18 起废弃三维加权**（功法×0.15 + 同参×0.50 + 灵地×0.35）。
//   连乘下任何一维短板都会把整体拉低 —— 这正是「门槛动作 = 换功法 / 换同参 / 换灵地」
//   要成立的前提。旧权重表与 `FATE_ITEM_TIER_COEFF` 已整表删除，**不要再引回来**：
//   品阶系数会把「换到更接近本命的同参」稀释成一档小加成，连乘的惩罚感就没了。
//
// 契合度是**门票**不是收益引擎：0% → 100% 只把速度从 0.98× 拉到 1.30×。
// 真正驱动挂机收益的是 spiritRate（每次内功突破 ×1.2）、子嗣（最高 3×）和行功带宽。
//
// 全部是纯函数：不碰 store、不读全局，方便用 node 直接断言。

// 带 .js 后缀是刻意的：这两个文件被 scripts/verify-harmony.mjs 用 node 直接加载，
// 而 node 的 ESM 解析器不接受省略扩展名的相对路径（vite 两者都接受）。
import {
  QI_ART_MAP,
  SPIRIT_LAND_MAP,
  PLAYER_FATES,
  landOutput,
  artGradeOf,
  artTierOf,
  fateItemViewOf
} from './cultivationData.js'
import { bestHarmonyOf } from './tagHarmony.js'

/** 调参集中在这里，改数值只动这一处 */
export const TUNING = {
  /** 单次累积上限（秒），供将来的离线结算模块直接传离线时长 */
  maxSecondsPerTick: 86400,

  qiArt: {
    /**
     * 品阶分 —— **四阶四品十六档**（《功法系统》§1.3，2026-10-31 定稿）。
     *
     * 旧的 `qi / foundation / core` 三档（0.20 / 0.30 / 0.40）**已删除**，
     * `cultivationData.legacyGradeOf` 兼容层随之删除。按 1.12^score 铺开、映射到
     * 0.20~0.50（低阶密、高阶疏），同阶 strict：peak > high > mid > low。
     */
    gradeScore: {
      qi_low: 0.2, qi_mid: 0.21, qi_high: 0.22, qi_peak: 0.23,
      foundation_low: 0.25, foundation_mid: 0.26, foundation_high: 0.28, foundation_peak: 0.29,
      core_low: 0.32, core_mid: 0.34, core_high: 0.36, core_peak: 0.38,
      nascent_low: 0.42, nascent_mid: 0.44, nascent_high: 0.47, nascent_peak: 0.5
    },
    /** 灵根匹配分 = coverageScale × 覆盖率 */
    coverageScale: 0.4,
    /**
     * 心法等级加成（《功法系统》§3.2 / §8.1 #2）：**每级 +0.25%**，加到品阶分，
     * `L = 0.0025 × (等级 − 1)`（等级 1 = 0）。上限 = 该功法 `maxLevel`。
     *
     * ⚠ **取代旧「熟练度」**（50h +1%、上限 20%）：两者是同一把时钟
     * （100h/层 × 10 层与 50h/1% × 20% 都在 1,000h 到顶），并存 = 同一段时间算两遍。
     * 合并后这唯一一项**同时进门槛与速度**（《功法系统》§3.2 的翻案）。
     */
    levelFitPerLevel: 0.0025,
    /**
     * 通用心法全局加成（《功法系统》§4.1 定稿）：
     * `0.01 × 阶 × (等级 / maxLevel)`，多本加算，**总额封顶 +0.05**。
     * 通用心法**不参与「取最高」**，其品阶分不进门槛 —— 否则各阶最优解全变成通用书。
     */
    universalPerTier: 0.01,
    universalCap: 0.05,
    /**
     * 功法升级曲线（2026-11-02 B15-a）。
     *
     * **旧口径「固定 100 游戏小时/层」已作废** —— 它做不出「前几层轻松、中间努努力、
     * 后几层几乎不可能」的手感；24× 下心法几分钟就满级，当时的金丹「17 级」门槛直接白送
     * （该口径 2026-11-07 已作废，见《功法系统》§3.3）。
     *
     * 每层成本：`baseHours × levelGrowth^(L−1)` 游戏小时（L = 当前层）；
     * 累计到 n 层：`baseHours × (levelGrowth^(n−1) − 1) / (levelGrowth − 1)`。
     * 等级上限仍由 `ART_GRADES[tier].maxLevel` 决定（10 / 15 / 20 / 25），
     * 所以一阶功法天然在练气段练得完、二阶要等筑基、三阶要等金丹。
     */
    baseHours: 100,
    levelGrowth: 1.5
  },

  /**
   * 同参亲和度六档 —— **2026-10-28（B7）已整表删除**。
   *
   * 现在是连续值：`Σ(交集标签权重) / Σ(本命标签权重)`，见 `tagHarmony.js`。
   * 六档（正主 1.0 / 准正主 0.8 / 同系列 0.6 / 近类型 0.4 / 同类型 0.25 / 无关 0.1）
   * 只是旧版的临时离散化，**不要把档位名当设计口径**，也不要在任何地方补「保底 0.1」。
   */

  /**
   * 灵地保底：匹配百分比再低也按 20% 算。
   * 连乘下 0 会把整个综合契合度归零，保底是给「属性不合的灵地」留一条活路；
   * 它**不是**让不匹配的灵地变好用 —— 20% 仍然会把综合压到五分之一。
   */
  spiritLand: { minFit: 0.2 },

  /**
   * 速度里的契合度项：0% → base，100% → base + span。
   *
   * 2026-10-18 连乘重构后**重新标定**：连乘的综合契合度天然比加权和小得多
   * （开局 0.5025 → 0.08），沿用旧的 0.7 + 0.6×Fit 会让开局灵力直接掉 25%。
   * 这里按「旧曲线在各阶段的实际速度」反推一条新直线：
   *
   * | 阶段 | 旧综合 → 旧因子 | 新综合 → 新因子 |
   * |---|---|---|
   * | 开局 | 0.5025 → 1.0015 | 0.08 → 1.0056 |
   * | 同系列同参 | 0.6425 → 1.0855 | 0.24 → 1.0568 |
   * | 筑基配置 | 0.7175 → 1.1305 | 0.56 → 1.1592 |
   * | 结丹配置 | 0.85 → 1.2100 | 0.80 → 1.2360 |
   * | 满配 | 1.0 → 1.3000 | 1.0 → 1.3000 |
   *
   * 新曲线与原曲线的偏差在 ±3% 以内。契合度仍然主要管**门票**，速度带宽刻意收窄
   * （0.98~1.30），防止连乘把速度曲线也一起放大。
   */
  speed: { base: 0.98, span: 0.32 },

  /**
   * **修行速度的总补偿系数 = 9.6**。它其实是两个因子乘出来的，拆开看才不糊涂：
   *
   * | 因子 | 值 | 补的是什么 |
   * |---|---|---|
   * | 门控补偿 | 24 / 10 = **2.4** | 灵力从「24 小时都在产」变成「只有练功 10 小时产」（《桂冈的一天》§十二） |
   * | 时钟补偿 | **4** | `SECONDS_PER_GAME_HOUR` 1 → 0.25，一个游戏天从 24 现实秒变成 96 现实秒 |
   *
   * 只补门控（2.4）的话，**每游戏天**产出与改造前持平，但现实节奏慢了 4 倍 ——
   * 实测就是「练气一层要 45 现实分钟」。再乘上时钟补偿，才回到改造前的现实节奏
   * （练气一层约 14 分钟）。
   *
   * 原注释（留档）：**练功门控的补偿系数**（《桂冈的一天》§十二「练功是主业」）。
   *
   * 灵力现在只在**练功**环节产出，而一天 24 小时里小循环只占 10 小时（08:00~18:00）。
   * 不补偿的话修行速度会掉到 10/24 ≈ 42%，突破时间表整体慢 2.4 倍。
   * `24 / 10 = 2.4` 的含义是：**按「默认的一天」（巡视 2h + 全练功 10h）标定，
   * 让每个游戏天的总产出与门控前持平**。
   *
   * ⚠ 这个系数是按默认天算的 —— 玩家把巡视拉长、或勾上炼体，当天练功小时数就变少，
   *   产出**真的**下降。那正是「白天怎么分配」这条取舍本身，不是 bug。
   */
  practiceGateCompensation: 9.6,

  /** 本命数量系数（《灵气系统》§1.3）—— 本命越多修炼越慢，纯惩罚 */
  fateCountCoef: {
    single: 1.0, // 单本命单灵根
    dualSingleRoot: 0.9, // 双本命单灵根
    dualDualRoot: 0.8, // 双本命双灵根
    triple: 0.7, // 三本命
    many: 0.6 // 三本命以上
  },

  /** 行功带宽占位：五种散功 + 边际衰减 + 上限尚未实现，本批恒 1.0 */
  bandwidth: 1.0,
  // 注：原 `childrenBonus: 0` 占位常量已随模块二接入**删除**。
  // 子嗣加成的真源是 stores/modules/innerCourt.js 的 `offspringCultivationBonus`
  // （按宿主大境界的软上限，系数表在 plugins/innerCourt.js 的 TUNING.bonus）。
  // 这里不留常量：一个没人读、却与那个 getter 名字近似的数，早晚会被误加进公式。

  /**
   * 炼体加成：随外功境界派生（见 `stats.bodyBonusOf` / `practice.bodyBonus`）。
   * 走**纯 getter 派生**而不是写进 baseAttributes —— 现有穿装备/灵宠加成都是
   * 双向增量加减、已有漂移风险，派生值没有任何写操作，物理上不可能漂移。
   *
   * **2026-11-25 改成「本体百分比」**（旧口径 `healthPerLevel: 20 / defensePerLevel: 2`
   * 是绝对值，已作废）。P25（2026-11-16）把本体生命抬了约 1000 倍后，绝对值加成
   * 只剩金丹本体生命的 2.25%，外功 84 小时打不过内功 6 小时的收益 ⇒ 用户判定「完全不成正比」。
   * 现在练气段数值几乎不变（十层 +310/+30 vs 旧 +311/+31），
   * 筑基/金丹随本体自动放大：锻骨十层 +1,600/+120、洗髓十层 **+6,400/+480**。
   *
   *   pct(L') = min(封顶, 每级占比 × L')      L' = powerLevelOf(外功层)，18 格等效刻度
   *   生命 + = floor(本体生命 × pct) · 防御 + = floor(本体防御 × pct)
   *
   * 本体 = `innateAttributes`（不含装备/灵宠），所以加成**不吃境界乘区以外的任何乘区**；
   * 外功不进门槛 / 契合度，改它不触发宪法第二章重算。
   */
  body: {
    healthPctPerLevel: 0.0155, // L'=10 时 15.5%（= 旧绝对值 311 / 本体 2000）
    healthPctCap: 0.2, // L'≥12.9 封顶 20%
    defensePctPerLevel: 0.03, // L'=10 时 30%（= 旧绝对值 31 / 本体 100）
    defensePctCap: 0.3 // L'≥10 封顶 30%
  }
}

export const clamp01 = value => Math.min(1, Math.max(0, value))

/**
 * 游戏秒 → 游戏小时。
 *
 * 纯单位换算：1 现实秒 = 1 游戏小时（节奏旋钮在 gameClock.js），
 * 所以 1 游戏小时 = 3600 游戏秒。**不要**再引入 secondsPerGameHour——
 * 旧版用它做分母，导致熟练度快了 100 倍。
 */
export const hoursFromSeconds = seconds => (seconds || 0) / 3600

// ---------- 灵气集合与覆盖率 ----------

/** 玩家本命对象列表 */
export const playerFates = practice =>
  (practice?.destiny?.fates || [])
    .map(id => PLAYER_FATES.find(f => f.id === id))
    .filter(Boolean)

/** 玩家的灵气集合（去重）—— 桂冈 = ['beast', 'vessel'] */
export const playerElements = practice =>
  [...new Set(playerFates(practice).map(f => f.element))]

/**
 * 功法覆盖率：功法灵气覆盖了修士多少比例的灵气。**分母是修士**。
 *
 *   桂冈（兽+器）× 兽吼功（兽）      → 1/2 = 50%  （部分匹配）
 *   桂冈（兽+器）× 双根御兽篇（兽+器）→ 2/2 = 100%（完全匹配）
 *   桂冈（兽+器）× 桂氏气血经（火）   → 0/2 = 0%  （不匹配）
 */
export const artCoverage = (art, elements) => {
  const artEls = art?.elements || []
  if (!artEls.length || !elements?.length) return 0
  // 通用（《功法系统》§2.1）：`['universal']` 对所有修士视同完全匹配
  if (artEls.includes('universal')) return 1
  const covered = artEls.filter(e => elements.includes(e)).length
  return covered / elements.length
}

/**
 * 灵地匹配度：灵地灵气里修士能用上的比例。**分母是灵地**。
 *
 * 与 artCoverage 的分母不同，这是设计有意的 —— 功法看「修士的灵气被覆盖多少」，
 * 灵地看「灵地的灵气修士能吸收多少」。别把两个函数合并。
 *
 *   快子峰（兽60%+器40%）× 桂冈（兽+器）→ 100%
 *   郑家核心（木100%）   × 桂冈（兽+器）→ 0%
 */
export const landFit = (land, elements) => {
  const els = land?.elements
  if (!els || !elements?.length) return 0
  let sum = 0
  for (const [element, weight] of Object.entries(els)) {
    if (elements.includes(element)) sum += weight
  }
  return clamp01(sum)
}

// ---------- 三个维度 ----------

/**
 * 功法升级曲线（2026-11-02 B15-a）—— 与 `TUNING.qiArt` 的 `baseHours` / `levelGrowth` 同源。
 *
 * | 层 | 累计游戏小时 | 说明 |
 * |---:|---:|---|
 * | 2 | 100 | 第一层不变 |
 * | 5 | 813 | 练气 2.7 现实小时（8h/日练功） |
 * | 10 | 7,489 | 练气 25 小时 / 筑基 1 小时 |
 * | 15 | 58,186 | 筑基 8.1 小时 |
 * | 17 | 131,168 | 旧金丹门「心法 17 级」（已作废；金丹九层小门 0.80 仍用）≈ 筑基 18.2 小时 |
 * | 20 | 443,167 | 筑基 61.6 小时 / 金丹更快 |
 */
export const qiArtCumulativeHoursOf = level => {
  const n = Math.max(Number(level) || 1, 1)
  const { baseHours, levelGrowth } = TUNING.qiArt
  if (n <= 1) return 0
  return (baseHours * (Math.pow(levelGrowth, n - 1) - 1)) / (levelGrowth - 1)
}

/** 当前层 → 下一层需要多少游戏小时（满级后无意义，调用方自己封顶） */
export const qiArtLevelCostOf = level => {
  const n = Math.max(Number(level) || 1, 1)
  const { baseHours, levelGrowth } = TUNING.qiArt
  return baseHours * Math.pow(levelGrowth, n - 1)
}

/**
 * 由累计游戏小时反推「连续层进度」：0 小时 = 0，累计到 n 层 = n−1。
 * 调试面板用它算达成率（0 小时必须是 0，不能像层数那样兜底成 1）。
 */
export const qiArtLevelProgressOf = hours => {
  const h = Math.max(Number(hours) || 0, 0)
  if (h <= 0) return 0
  const { baseHours, levelGrowth } = TUNING.qiArt
  return Math.log(1 + (h * (levelGrowth - 1)) / baseHours) / Math.log(levelGrowth)
}

/** 由累计游戏小时反推层数（不封顶，封顶交给 `qiArtLevelOf`） */
export const qiArtLevelsFromHours = hours =>
  Math.floor(qiArtLevelProgressOf(hours) + 1e-9) + 1

/** 功法层数：由修炼时长派生（1.5 倍递增曲线，上限 = 该功法 `maxLevel`） */
export const qiArtLevelOf = (entry, art) =>
  Math.min(qiArtLevelsFromHours(hoursFromSeconds(entry?.practiceSeconds)), artGradeOf(art).maxLevel)

/** 品阶分（十六档）。数据里没有 `grade` 时按一阶下品兜底 */
const gradeScoreOf = art => TUNING.qiArt.gradeScore[art?.grade] ?? TUNING.qiArt.gradeScore.qi_low

/**
 * 心法等级加成（《功法系统》§3.2）：`L = 0.0025 × (等级 − 1)`，等级 1 = 0。
 * 加到**品阶分**上，不加覆盖率；`baseFit` 类功法（吕氏 / 元氏 0.38）照吃。
 */
export const qiArtLevelBonusOf = (art, entry) =>
  TUNING.qiArt.levelFitPerLevel * (qiArtLevelOf(entry, art) - 1)

/** 通用心法判定（`elements: ['universal']`，所有修士视同完全匹配） */
export const isUniversalArt = art => (art?.elements || []).includes('universal')

/** 功法本体契合（品阶分 + 覆盖率×40%，**不含等级加成**）—— 校准工具与 UI 的静态值 */
export const qiArtBaseFitOf = (art, practice) => {
  if (!art) return 0
  return (
    art.baseFit ??
    gradeScoreOf(art) + TUNING.qiArt.coverageScale * artCoverage(art, playerElements(practice))
  )
}

/**
 * 单本功法的契合 = 品阶分（或 `baseFit` 硬编）+ 覆盖率×40% + 等级加成。
 *
 * 例外：功法可以带 `baseFit` 直接写死基础值（吕氏练气次第论 / 元氏修命经 = 0.38）。
 * 那是原著「散功重修、按次第破境」的路线，不是品阶分能解释的 ——
 * 练气篇的品阶分只有 0.21，而吕氏必须能过练气三层。等级加成仍在其上累加。
 */
export const qiArtHarmonyOf = (art, entry, practice) => {
  if (!art || !entry) return 0
  return clamp01(qiArtBaseFitOf(art, practice) + qiArtLevelBonusOf(art, entry))
}

/**
 * **已修心法池**（《功法系统》§四 C 方案）：
 *   池 = 已练过的心法（`practiceSeconds > 0`）∪ **当前主修那本**（哪怕 0 时长）
 *
 * ⚠ 这个「已练过」的门槛是**必须的**，不是实现细节：开局三本（桂氏 / 吕氏 / 元氏）
 *   都已在手，若按「已知」进池，吕氏与元氏 `baseFit 0.38` 会让开局直接 0.206，
 *   练气三层（0.15）白送 —— §3.3 的「开局 0.114 ❌ / 桂氏满级 0.126 ❌」两行验算
 *   与 §6.2「三层要换功法」会一起塌掉。池里只放**真练过**的，主修那本随时可换。
 * ⚠ 非心法（法术 / 身法 / 器诀 / 炼体）**不进池** —— 它们的效果是叠加式软上限（P56-c），
 *   不进契合度、不进门槛。
 */
export const qiArtPoolOf = practice => {
  const arts = practice?.qiArts
  if (!arts) return []
  const active = arts.active
  return Object.entries(arts.known || {})
    .map(([id, entry]) => ({ id, art: QI_ART_MAP[id], entry }))
    .filter(
      ({ id, art, entry }) =>
        art && art.category === '心法' && (id === active || (entry?.practiceSeconds || 0) > 0)
    )
}

/**
 * 通用心法全局加成（《功法系统》§4.1）：
 *   `0.01 × 阶 × (等级 / maxLevel)`，多本加算、总额封顶 +0.05
 * 黄庭经（T1 满级）+0.01、通明经（T3 满级）+0.03，两本叠满 = +0.04，在封顶线内。
 */
export const universalBonusOf = (art, entry) => {
  if (!isUniversalArt(art)) return 0
  const grade = artGradeOf(art)
  return (
    TUNING.qiArt.universalPerTier * artTierOf(art) * (qiArtLevelOf(entry, art) / grade.maxLevel)
  )
}

/**
 * 心法**取最高**：已修心法池里契合度最高的那本（通用心法不参与）。
 * 返回 `{ id, art, fit }`，池空时 `{ id: null, art: null, fit: 0 }`。
 * 给 UI 标「当前生效」用 —— 门槛与速度都读它。
 */
export const bestQiArtOf = practice => {
  const pool = qiArtPoolOf(practice).filter(({ art }) => !isUniversalArt(art))
  return pool.reduce(
    (best, { id, art, entry }) => {
      const fit = qiArtHarmonyOf(art, entry, practice)
      return fit > best.fit ? { id, art, fit } : best
    },
    { id: null, art: null, fit: 0 }
  )
}

/**
 * **功法契合**（唯一口径，门槛与速度同源）：
 *   max(已修心法) + min(0.05, Σ 通用加成)
 * ⚠ 主修（`qiArts.active`）只决定哪本在涨等级，**不再直接决定这一维**
 *   —— 2026-10-30 翻案「已修功法池取最高」（《功法系统》§四）。
 */
export const calcQiArtHarmony = practice => {
  const universal = Math.min(
    TUNING.qiArt.universalCap,
    qiArtPoolOf(practice)
      .filter(({ art }) => isUniversalArt(art))
      .reduce((sum, { art, entry }) => sum + universalBonusOf(art, entry), 0)
  )
  return clamp01(bestQiArtOf(practice).fit + universal)
}

/**
 * 同参契合 = **标签重合度**（2026-10-28 B7）。
 *
 *   Σ(本命被命中的标签权重) / Σ(本命全部标签权重)
 *
 * 多本命时逐个本命算、取最高的那个（同参只能挂一件，服务最好的本命）。
 * 不设保底：完全撞不上就是 0；同一件物品 = 1.0，其余封顶 0.95。
 * 六档亲和度（正主/准正主/…）与 0.1 底分**已整表删除**。
 *
 * 不含熟练度、不含祭炼 —— 同参不能升级，只能更换。
 */
export const fateItemHarmonyOf = (item, practice) => {
  if (!item) return 0
  const fates = playerFates(practice)
  if (!fates.length) return 0
  return clamp01(bestHarmonyOf(item, fates))
}

export const calcFateItemHarmony = practice => {
  const id = practice?.fateItems?.active
  // 2026-10-22：不再要求 `known[id]` —— 同参改为「已拥有的物品」后，
  // known 只有开局五件，继续用它做门槛会让新选中的同参恒为 0。
  const item = fateItemViewOf(id)
  return item ? fateItemHarmonyOf(item, practice) : 0
}

/**
 * 灵地契合**恒 1.0**（2026-12-17 批次 22「换地图」，用户拍板）。
 *
 * 旧口径 max(匹配%, 0.2) 让灵地成为「唯一解查表」：12 块地只有全匹配 1.0 与保底 0.2，
 * 选地不是决策。改后灵地退化为**进度标记**，属性匹配不再有任何意义；
 * 门槛表本就按灵地 1.0 标定，这条改动不动门槛、不动宪法第二章。
 *
 * `landFit` / `TUNING.spiritLand.minFit` 保留为**废弃口径**，只为老断言与可能的外部引用，
 * 不要再在新代码里调用；灵地品阶仍只管基础产出（`spiritLandOutputOf`），不进契合度。
 */
export const calcSpiritLandHarmony = () => 1

/**
 * 二维连乘 + 综合。**只有一套口径**：门槛与修炼速度都读它
 * （GateFit = SpeedFit，2026-10-31 P56-a 合并，见文件顶部）。
 *
 * 2026-12-17 批次 22：灵地那维恒 1.0、`total` 退化为 `功法 × 同参`。
 * `spiritLand` 字段仍返回（UI 三维雷达图第三栏显示恒 100%，防原作后续变化）。
 */
export const calcHarmony = practice => {
  const qiArt = calcQiArtHarmony(practice)
  const fateItem = calcFateItemHarmony(practice)
  const spiritLand = calcSpiritLandHarmony(practice)
  return { qiArt, fateItem, spiritLand, total: qiArt * fateItem }
}

/** 速度里的契合度项：0.7 + 契合度 × 0.6。**不是**灵力倍率，别当倍率用 */
export const fitFactorOf = total => TUNING.speed.base + clamp01(total) * TUNING.speed.span

/**
 * 本命数量系数（《灵气系统》§1.3）——按「本命数 + 灵根数」定档。
 * 桂冈 = 双本命双灵根 → 0.8×。
 */
export const fateSpeedCoef = practice => {
  const fates = playerFates(practice)
  const count = fates.length
  const C = TUNING.fateCountCoef
  if (count <= 1) return C.single
  if (count === 2) return new Set(fates.map(f => f.element)).size <= 1 ? C.dualSingleRoot : C.dualDualRoot
  if (count === 3) return C.triple
  return C.many
}

/** 当前灵地的基础产出 */
export const spiritLandOutputOf = practice => landOutput(SPIRIT_LAND_MAP[practice?.spiritLand?.current])

/**
 * 灵力/秒 —— 速度公式的唯一真源。
 *
 * UI 与实得都走这里，物理上不可能分叉（旧版页面里另拼了一份公式，漏了
 * rebirthSpiritMultiplier，两处口径对不上）。
 */
/**
 * 灵力**每游戏小时**的产出（`practice.js` 的 `spiritPerGameHour` getter 是它的转发）。
 *
 * ⚠ 单位是**游戏小时**不是现实秒 —— 原因见 `core.gainSpirit`。
 * ⚠ 末尾乘了 `practiceGateCompensation`：灵力只在练功环节产出，这个系数把它补回原节奏。
 */
export const spiritPerSecondOf = ({
  landOutput: output = 0,
  fitFactor = 0,
  spiritRate = 1,
  fateCoef = 1,
  bandwidth = 1,
  childrenBonus = 0,
  gangBonus = 0
} = {}) =>
  output *
  fitFactor *
  spiritRate *
  fateCoef *
  bandwidth *
  (1 + childrenBonus) *
  (1 + gangBonus) *
  TUNING.practiceGateCompensation

// ---------- 预览：换成另一件之后该维度会变成多少 ----------
// 切换器的信息核心 —— 让玩家在**切换之前**就看出会变好还是变坏，而不是切完才发现。
// 纯函数，不碰 store。

/**
 * 功法预览 = **这本功法自己的契合值**（不是「换过去之后」）。
 *
 * 取最高之后主修不再直接决定功法契合这一维，所以「切过去会是多少」
 * 对功法已经无意义；列表里该显示的是「这本能值多少、生效的是哪本」。
 */
export const previewQiArtHarmony = (practice, id) =>
  qiArtHarmonyOf(QI_ART_MAP[id], practice?.qiArts?.known?.[id], practice)

export const previewFateItemHarmony = (practice, id) =>
  calcFateItemHarmony({ ...practice, fateItems: { ...practice.fateItems, active: id } })

export const previewSpiritLandHarmony = (practice, id) =>
  calcSpiritLandHarmony({ ...practice, spiritLand: { ...practice.spiritLand, current: id } })
