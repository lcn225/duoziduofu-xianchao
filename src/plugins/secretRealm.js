// 【秘境】—— 纯函数层（无副作用，可被 node 直接加载跑断言）
//
// 设计（《三大挂机》§四，2026-10-21 Q1 定稿）：
//   · **难度 1、2、3……无限递增**，每个难度固定 50 层，顺序解锁
//   · 每 5 层一个 Boss，50 层是大 Boss（旧「每 10 层大 Boss」作废）
//   · 时间成本 = **ceil(已通关 Boss 层 / 10) 游戏天**（旧「固定 5 天」作废）
//   · 每 5 层 Boss 给 1 个宝匣，阶只看难度（1–10 一阶 … 41+ 五阶）
//   · 50 层首杀（每难度一次）：高一阶宝匣 + 洗命符 ×1
//   · 每通关 5 层，3 选 1 Buff；10 秒不选自动选品质最高
//   · 队伍 = 桂冈 + 最多 3 名子嗣 + 1 只灵兽（P43 起灵兽是独立第 5 坑）
//   · 自动撤退（默认 20%）；关闭后退可让子嗣真陨落
//
// ⚠ 战斗是**同步预演**：这里一次算出整段的 frames，视图只负责按倍速回放。
//   好处：结算不依赖任何计时器；刷新最多丢动画，不丢结果；node 也能断言。
// ⚠ 敌人随难度变强的曲线 2026-10-21 P25 已按锚点反推（§4.8）：
//   挂「等效境界」而不是「难度线性乘数」，详见 TUNING.enemy 的注释。
// ⚠ 纯函数层不读 Pinia；子嗣出战门槛的真源仍在模块二。
import { roguelikeOptions } from './dungeon.js'
// 敌人 / 层名 / 难度名（2026-11-07 B16 #4）：纯文案，真源 dungeonNames.data.js
import { DIFFICULTY_NAMES, ENEMY_NAME_TABLE, FLOOR_BANDS } from './dungeonNames.data.js'
// 名表也从这里转出，UI / 断言只认 `plugins/secretRealm` 一个入口
export { DIFFICULTY_NAMES, ENEMY_NAME_TABLE, FLOOR_BANDS }
// 子嗣出战门槛的真源在模块二（P14）。秘境只消费，不另立一套年龄口径。
import { canFightOf, offspringTraitChannelsOf, offspringCultivationTotalOf } from './innerCourt.js'
// 子嗣装备面板（P36 第 3 步）：**加算在最后**，不乘境界/灵根/本命。
import { offspringPanelOf } from './offspringEquipment.js'
// 境界系数（P43 抽出）：灵兽面板与子嗣共用，见 realmCoef.js 顶部注释。
import { REALM_COEF, realmCoefAt as realmCoefAtOf, realmCoefOf as realmCoefOfOf } from './realmCoef.js'
// 灵兽面板 / 同修（P43）：面板 = 白板 × 成色 × 境界系数。
import { PET_TUNING, petPanelOf } from './petUnit.js'
// 境界名只认 realm.js 的 30 级表（11 层起 = 筑基，别再硬拼「练气N层」）
import { getRealmName, realmPanelMultiplierOf } from './realm.js'
import { fateDefOf } from './items.js'

const DAY = 86400

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/** 真源：《三大挂机》§四 + 《数值真值表》§6.4 */
export const TUNING = {
  /** 每个难度固定 50 层；第 50 层是大 Boss（2026-10-21 Q1） */
  floorsPerDifficulty: 50,
  /**
   * 时间成本 = ceil(已通关 Boss 层 / floorsPerDay) 游戏天。
   * 2026-10-21 改：旧「固定 5 天」作废；不满 10 层按 1 天，0 层不扣。
   */
  floorsPerDay: 10,
  /** Boss 层：每 5 层一个；每 50 层一个大 Boss（= 难度终点） */
  bossEvery: 5,
  bigBossEvery: 50,
  /** 每通关多少层弹一次 Buff */
  buffEveryFloors: 5,
  /** 不选 Buff 的自动选择倒计时（现实秒，给 UI 用） */
  buffAutoPickSeconds: 10,
  /** 自动撤退默认线（百分比） */
  autoRetreatDefaultPct: 20,
  /** 单场战斗最大回合；超时按战败（自动撤退开启时按撤退） */
  maxRoundsPerBattle: 30,
  /** 单段最多预演多少层（安全阀；正常每 5 层就会停在 Buff 门） */
  maxFloorsPerSegment: 50,
  /** 出战位（不含桂冈）：3 名子嗣 + 1 只灵兽 = 5 人队（P43，2026-10-25） */
  companionSlots: 3,
  /** 灵兽出战位（独立第 5 坑，不与子嗣抢位置） */
  petSlots: 1,
  /**
   * 子嗣陨落 / 寿终时返还给桂冈的修为 = **子嗣本人累计修为 × 该比例**（《三大挂机》§4.4
   * 「生前修为按比例返还桂冈」；2026-12-25 纠正：旧实现乘的是桂冈自己的 `maxCultivation`）。
   * 基数算法见 `deathCultivationReturnOf` / `innerCourt.offspringCultivationTotalOf`。
   */
  deathReturnRatio: 0.05,
  /**
   * 子嗣战力（2026-10-21 Q3 定稿；**2026-11-16 P25 换乘区**）：
   *   四属性 = 基础值 × **本体乘区（1/4/16 × 小境界乘数）** × 灵根 × 本命 ×（1 + Σ词条）
   *   **删除品质与仙龄**（旧口径作废）。
   *   速度不吃大境界基数（与桂冈同一条口径）。
   */
  offspring: {
    /**
     * 旧口径 `realmCoef`（1.0→5.0 / 10 / 30）**已停用**：面板改走 `realm.realmPanelMultiplierOf`。
     * 字段保留是因为 `sim-realm` 的打印与旧断言还读它；不要再把新公式接回这里。
     */
    realmCoef: REALM_COEF,
    /** 单 2.0 / 双 1.5 / 三 1.2 / 四 1.0 / 五 0.8 */
    rootCoef: { 1: 2.0, 2: 1.5, 3: 1.2, 4: 1.0, 5: 0.8 },
    /** 无灵根永远不能出战，这里只是兜底值（不会被战斗读到） */
    rootlessMultiplier: 0.8,
    /** 本命按 tier：1→1.0 / 2→1.2 / 3→1.5 / 4–5→2.0 */
    fateTierCoef: { 1: 1.0, 2: 1.2, 3: 1.5, 4: 2.0, 5: 2.0 },
    /**
     * ~~词条加算：普通 +5% / 稀有 +10% / 传说 +20%~~
     * ⚠ **2026-10-30 作废**：战力侧读词条自己的 `effect.cultivation`（与修炼同一通道），
     *   稀有度不换算。现在池子里 `effect` 全为空 ⇒ 词条对战力贡献 **0**。
     */
    /** 2026-11-16（P25）：攻/血/防整体 ×10（60/6/3 → 600/60/30），速度不变 */
    base: { health: 600, damage: 60, defense: 30, speed: 8 }
  },
  /**
   * 灵兽（P43）：白板 / 成色 / 境界系数都在 `petUnit.PET_TUNING`，
   * 这里只留一个指针，别在两处各写一套。
   */
  pet: PET_TUNING,
  /**
   * 怪物阈值曲线（2026-10-21 P25 反推、**2026-10-23 P36 第 6 步按带装备的队伍重标**；
   * 真源《三大挂机》§4.8 /《数值真值表》§6.4b）
   *
   *   等效境界 E = 难度 + (层数−1)/(50−1) × floorSpan + 种类偏移
   *   四属性     = 基础值 × 本体乘区(E) × realmScale（速度除外）
   *
   *   **2026-11-16（P25）**：本体乘区换成「大境界基数 1/4/16 × 小境界乘数」，
   *   基础值 ×10（80/7/3 → 800/70/30），`realmScale` 用 `sim:realm --solve` 重标。
   *
   * 校准口径（2026-10-23 改队伍；**2026-11-17 战斗模型批改「5 层连打」**）：
   * **桂冈 + 3 名同境界单灵根子嗣，全穿 T2 中品装备 + 1 只灵兽**，
   * **回血丹按「血量 ≤70% 每层吃 1 粒」供给充足**。
   * 锚点 = 这套队伍在练气二层能过难度 1 的**第 1~5 层一段**（90%）。
   * 反推表见 `npm run sim:realm -- --solve`（默认 gauntlet 口径）；
   * 单层老表用 `--single`；队伍构造在 `scripts/lib/sim-party.mjs`。
   *
   * ⚠ 口径演进：P25 裸装 3 子嗣 = 4.5 → P36 四人队（桂冈 + 3 名 T2 子嗣）= 7
   *   → P42/P43 五人队（+ 1 灵兽、装备白板几何 ×3）= 8.4
   *   → **2026-11-16 属性公式重标（基础值 ×10、本体乘区换 1/4/16）× 成色乘区 = 5.6**
   *   → **2026-11-17 层间余血 + 回血丹 = 4.8**（目标：段门槛 ≈ 旧单层门槛）。
   *   每次都用 `sim:realm --solve` 反推，把「练气九层通难度 5」的护栏拉回来。
   *   改这个数 = 改整条难度曲线。
   */
  enemy: {
    /** 2026-11-16（P25）：攻/血/防整体 ×10（80/7/3 → 800/70/30），速度不变 */
    base: { health: 800, damage: 70, defense: 30, speed: 8 },
    /**
     * 队伍系数：敌人 = 约 N 个同级裸装子嗣的战力。
     * 这么高是因为对面是「桂冈 + 3 名带装备子嗣 + 1 只灵兽」共 5 个单位轮流出手。
     * 调它 = 整体难度一起松/紧（唯一的总开关）。
     *
     * 2026-11-17（战斗模型批）：层间余血 + 回血丹后按 `sim:realm --solve` 重标（现 = 4.8）。
     */
    realmScale: 4.8,
    /** 难度内 50 层跨 **1 个小境界**：第 1 层 ≈ 练气 D 层，第 50 层 ≈ D+1 层 */
    floorSpan: 1,
    /**
     * 种类偏移（按**等效境界**加，不再乘算）。
     * 乘算的坑：×3 在难度 8 折算成「高 7 个小境界」，练气九层永远过不了第 50 层。
     */
    bossOffset: 0.35,
    bigBossOffset: 0.7,
    /** 速度只随层数涨、不跟难度：双方速度差太大时战斗会变成单方面碾压 */
    speedPerFloor: 0.01
  },
  rewards: {
    /**
     * 灵石（**一阶灵石 / spiritual**）：round((20 + 8×层数) × 倍率 / 9)。
     * 真源《数值真值表》§6.4：2026-10-17 ÷3、2026-10-21 再 ÷3（总 ÷9）。
     * ⚠ P17 的「×10 记大子」是过渡口径，2026-10-21 返工时已按真值表切回一阶灵石。
     */
    spiritualBase: 20,
    spiritualPerFloor: 8,
    spiritualDivisor: 9,
    bossRefinement: 1,
    herbChance: 0.25,
    herbMax: 2,
    fragmentChance: 0.1,
    /**
     * Boss 首破（一次性，扫荡不给）：洗练石 +5 / 灵草 +2，灵石按难度与层数放大。
     * 灵石 = `round(firstClearSpiritual × 难度 × (1 + 层数 / floorsPerDifficulty))`
     * —— 真源《数值真值表》§6.4 / 《三大挂机》§4.3（2026-10-22 Q5）：
     * 旧口径「固定 +200」在难度 5 第 50 层等于废值（2026-10-22 作废）。
     */
    firstClearSpiritual: 200,
    firstClearRefinement: 5,
    firstClearHerbs: 2
  },
  /** 宝匣：《三大挂机》§4.3（2026-10-21 定稿） */
  chest: {
    /** 每个 Boss 层给 1 个 */
    perBossFloor: 1,
    /** 难度每 10 级 +1 阶：1–10 一阶 … 41+ 五阶 */
    difficultyPerTier: 10,
    maxTier: 5,
    /**
     * 段内位次（1~10，换阶重置）→ 开箱 pick 加成（P44 #8，2026-11-08）：
     * 1–4 / 5–8 / 9–10 → **+0 / +1 / +2**。宝匣**个数**不变（每 5 层 1 个），
     * 只是同一阶宝匣内部变肥。真源《三大挂机》§4.3 · 《真值表》§6.4。
     */
    bonusPicksByPosition: [0, 0, 0, 0, 1, 1, 1, 1, 2, 2],
    /** 50 层首杀：高一阶宝匣（封顶五阶）+ 洗命符 */
    finalBossBonusTier: 1,
    finalBossFateCharms: 1
  },
  shrine: {
    cultivationPerMartyr: 0.01,
    cultivationCap: 0.1,
    rootPerMartyr: 0.001,
    rootCap: 0.01
  }
}

// ---------- 楼层 ----------

/** 'normal' | 'boss' | 'bigBoss' */
export const floorKind = floor => {
  const f = Math.max(Math.floor(num(floor, 1)), 1)
  if (f % num(TUNING.bigBossEvery, 50) === 0) return 'bigBoss'
  if (f % num(TUNING.bossEvery, 5) === 0) return 'boss'
  return 'normal'
}

/**
 * 从战斗帧统计击杀（2026-12-26 #55 抽成纯函数，store 与断言共用）。
 *
 * 口径：敌人 uid 以 `enemy:` 开头、`type === 'attack'` 且 `lethal` 才计 1 次击杀；
 *   · `boss` 层（每 5 层守关者，战斗里显示「精英」）→ `eliteKills`
 *   · `bigBoss` 层（每 50 层大 Boss，显示「首领」）→ `bossKills`
 *   · `kills` = 全部击杀（含精英 / 首领）
 */
export const killCountsOf = (frames = []) => {
  let kills = 0
  let eliteKills = 0
  let bossKills = 0
  for (const frame of Array.isArray(frames) ? frames : []) {
    if (!frame || frame.type !== 'attack' || !frame.lethal) continue
    if (!String(frame.target).startsWith('enemy:')) continue
    kills += 1
    const kind = floorKind(frame.floor)
    if (kind === 'bigBoss') bossKills += 1
    else if (kind === 'boss') eliteKills += 1
  }
  return { kills, eliteKills, bossKills }
}

/**
 * 扫荡上限 = **当前难度内**最后一个已通关的 Boss 层（卡 15 → 10；通 15 → 15）。
 * ⚠ 封顶 50：老档的 `highestBossCleared` 可能超过 50（旧结构 55/60 也有 Boss），
 *   不夹住的话扫荡会打出本难度不存在的层数。
 */
export const sweepLimitOf = highestBossCleared => {
  const cleared = Math.max(Math.floor(num(highestBossCleared, 0)), 0)
  const every = Math.max(Math.floor(num(TUNING.bossEvery, 5)), 1)
  const cap = Math.max(num(TUNING.floorsPerDifficulty, 50), 1)
  return Math.min(Math.floor(cleared / every) * every, cap)
}

/**
 * 时间成本（游戏天）= ceil(已通关 Boss 层 / 10)（《三大挂机》§4.1，2026-10-21）。
 * 例：通 20 层 → 2 天；卡 23 层但只通 20 层 Boss → 2 天；一层 Boss 都没通 → 0 天。
 *
 * **2026-10-23 加起点**：整备时可以选择从后面开始（跳过已走过的路），
 * 那几天就不能再算给玩家 —— 只按**本趟实际打过的那一段**计费：
 *   `ceil(max(0, 已通 Boss 层 − (起点 − 1)) / 10)`
 * 起点 = 1 时与旧公式完全等价（扫荡不传起点，行为不变）。
 * 例：从第 41 层起打通 50 层 → (50 − 40) / 10 = 1 天；从第 1 层打通 50 层仍是 5 天。
 */
export const timeCostDaysOf = (highestClearedFloor, startFloor = 1) => {
  const from = Math.max(Math.floor(num(startFloor, 1)), 1)
  const span = Math.max(sweepLimitOf(highestClearedFloor) - (from - 1), 0)
  return Math.ceil(span / Math.max(num(TUNING.floorsPerDay, 10), 1))
}

/** 时间成本对应的目标时刻 */
export const timeCostTargetOf = (nowSeconds, highestClearedFloor, startFloor = 1) =>
  num(nowSeconds, 0) + timeCostDaysOf(highestClearedFloor, startFloor) * DAY

/**
 * 起始层上限：**下一层**（= 本难度已到的最高层 + 1），封顶 50。
 * 第一趟（highestFloor = 0）只能是 1；已经打到 50 层就最晚从 50 层起（直接打大 Boss）。
 */
export const startFloorLimitOf = (highestFloor, tuning = TUNING) => {
  const cap = Math.max(num(tuning.floorsPerDifficulty, 50), 1)
  return clamp(Math.floor(num(highestFloor, 0)) + 1, 1, cap)
}

/** 把玩家请求的起始层夹进 [1, startFloorLimitOf]（2026-10-23 起始层选项） */
export const clampStartFloor = (requested, highestFloor, tuning = TUNING) =>
  clamp(Math.floor(num(requested, 1)), 1, startFloorLimitOf(highestFloor, tuning))

/** 宝匣阶只看难度：1–10 一阶 / 11–20 二阶 / … / 41+ 五阶（封顶） */
export const chestTierOfDifficulty = difficulty => {
  const d = Math.max(Math.floor(num(difficulty, 1)), 1)
  const per = Math.max(Math.floor(num(TUNING.chest.difficultyPerTier, 10)), 1)
  return clamp(Math.ceil(d / per), 1, Math.max(num(TUNING.chest.maxTier, 5), 1))
}

/** 难度在**本阶内**的位次（1~10）：难度 15 → 5，难度 21 → 1（换阶重置） */
export const difficultyPositionOf = (difficulty, tuning = TUNING) => {
  const d = Math.max(Math.floor(num(difficulty, 1)), 1)
  const per = Math.max(Math.floor(num(tuning.chest.difficultyPerTier, 10)), 1)
  return ((d - 1) % per) + 1
}

/**
 * 宝匣开箱 pick 加成（P44 #8，2026-11-08）：
 * 段内位次 **1–4 / 5–8 / 9–10 → +0 / +1 / +2**，换阶重置。
 * 难度 9 的一阶匣开 7 次、难度 11 的二阶匣回到 5 次。真源《三大挂机》§4.3。
 */
export const chestBonusPicksOf = (difficulty, tuning = TUNING) => {
  const table = tuning?.chest?.bonusPicksByPosition
  const fallback = [0, 0, 0, 0, 1, 1, 1, 1, 2, 2]
  const row = Array.isArray(table) ? table : fallback
  const index = difficultyPositionOf(difficulty, tuning) - 1
  return Math.max(num(row[index], fallback[index] ?? 0), 0)
}

/** 一趟 / 扫荡能拿到几个宝匣 = 已通关的完整 Boss 层数 */
export const chestCountOf = highestClearedFloor =>
  Math.floor(sweepLimitOf(highestClearedFloor) / Math.max(num(TUNING.bossEvery, 5), 1)) *
  Math.max(num(TUNING.chest.perBossFloor, 1), 0)

/** 是否已通关某个难度（50 层大 Boss） */
export const difficultyClearedOf = highestClearedFloor =>
  sweepLimitOf(highestClearedFloor) >= Math.max(num(TUNING.floorsPerDifficulty, 50), 1)

// ---------- 难度进度槽 ----------
//
// 2026-10-21（P24b）：难度可以回刷，所以进度必须**按难度分开存**。
// `secretRealm.difficultyProgress = { [难度]: { highestFloor, highestBossCleared,
// bossFirstClears, finalBossFirstKill } }`；store 里那四个同名字段只是**当前选中难度**
// 的工作副本，切换时先写回进度槽、再读目标槽。

/** 一个难度的空进度 */
export const emptyDifficultyProgress = () => ({
  highestFloor: 0,
  highestBossCleared: 0,
  bossFirstClears: {},
  finalBossFirstKill: false
})

/** 读某个难度的进度（缺省/脏数据一律回落到空进度，不共享引用） */
export const difficultyProgressOf = (map, difficulty) => {
  const d = String(Math.max(Math.floor(num(difficulty, 1)), 1))
  const raw = map && typeof map === 'object' && !Array.isArray(map) ? map[d] : null
  const progress = raw && typeof raw === 'object' ? raw : {}
  return {
    highestFloor: Math.max(num(progress.highestFloor, 0), 0),
    highestBossCleared: Math.max(num(progress.highestBossCleared, 0), 0),
    bossFirstClears:
      progress.bossFirstClears && typeof progress.bossFirstClears === 'object'
        ? { ...progress.bossFirstClears }
        : {},
    finalBossFirstKill: !!progress.finalBossFirstKill
  }
}

/** 写某个难度的进度，返回新对象（不改入参） */
export const withDifficultyProgress = (map, difficulty, progress = {}) => {
  const d = String(Math.max(Math.floor(num(difficulty, 1)), 1))
  const base = map && typeof map === 'object' && !Array.isArray(map) ? map : {}
  return { ...base, [d]: difficultyProgressOf({ [d]: progress }, d) }
}

/**
 * 子嗣能否出战 —— 直接读模块二的门槛（设计 §15.2，2026-10-20 起）：
 * **有灵根 + 修为达到练气二层**。
 *
 * ⚠ 旧的「有灵根 + 少年」是过渡口径，已作废；无灵根子嗣永远不能出战。
 *   门槛的真源在 `innerCourt.TUNING.offspringCultivation.fightLevel`，这里只转发。
 */
export const canFight = (child, nowSeconds) => canFightOf(child, nowSeconds)

/**
 * 「可出战的子嗣」列表（store getter 与整备页共用，**别各写一份 filter**）。
 *
 * `nowSeconds` 传**调用方自己的时钟快照**：整备页每秒重算一遍几百个战斗单位
 * 是性能灾难（见 `Dungeon.vue` 的 `listNow`），所以那边传的是低频快照，
 * store 的 getter 传实时的 `clockGameTime`。
 */
export const adultCandidatesOf = (list, nowSeconds) =>
  (Array.isArray(list) ? list : []).filter(child => canFight(child, nowSeconds))

// ---------- 陨落 / 寿终：修为返还基数 ----------

/**
 * 子嗣离世（陨落 or 寿终）时返还给桂冈的修为 = **子嗣本人累计修为 × `deathReturnRatio`**。
 *
 * - 累计修为 = 已过各层升级所需之和 + 当前层内进度（`offspringCultivationTotalOf`）。
 * - 凡人（无灵根）/ 累计为 0 ⇒ 返 0（不凭空给 1；`cultivate(0)` 也别调）。
 * - 有累计但 5% 不足 1 ⇒ 保底 1（原口径保留）。
 *
 * 2026-12-25 拍板：陨落（秘境 / 渡劫）与寿终共用这一份，真源只有这里。
 */
export const deathCultivationReturnOf = (child, tuning = TUNING) => {
  const total = offspringCultivationTotalOf(child)
  if (!(total > 0)) return 0
  return Math.max(total * tuning.deathReturnRatio, 1)
}

// ---------- 单位 ----------

const PERCENT_FIELDS = [
  'critRate',
  'comboRate',
  'counterRate',
  'stunRate',
  'dodgeRate',
  'vampireRate',
  'critResist',
  'comboResist',
  'counterResist',
  'stunResist',
  'dodgeResist',
  'vampireResist',
  'healBoost',
  'critDamageBoost',
  'critDamageReduce',
  'finalDamageBoost',
  'finalDamageReduce',
  'combatBoost',
  'resistanceBoost'
]

export const normalizeStats = (stats = {}) => {
  const health = Math.max(num(stats.health, stats.maxHealth || 100), 1)
  const out = {
    health,
    maxHealth: Math.max(num(stats.maxHealth, health), health),
    damage: Math.max(num(stats.damage, 10), 0),
    defense: Math.max(num(stats.defense, 5), 0),
    speed: Math.max(num(stats.speed, 10), 0)
  }
  for (const key of PERCENT_FIELDS) out[key] = clamp(num(stats[key], 0), 0, 10)
  out.critRate = clamp(num(stats.critRate, 0.05), 0, 1)
  out.dodgeRate = clamp(num(stats.dodgeRate, 0.05), 0, 1)
  out.critDamageBoost = Math.max(num(stats.critDamageBoost, 0.5), 0)
  return out
}

export const makeUnit = ({ uid, source, refId = '', name, level = 1, realm = '', stats = {} }) => {
  const normalized = normalizeStats(stats)
  return {
    uid,
    source,
    refId,
    name: name || '无名',
    level,
    realm,
    side: source === 'enemy' ? 'enemy' : 'ally',
    stats: normalized,
    currentHealth: normalized.maxHealth,
    alive: true,
    status: 'alive',
    stunned: false
  }
}

export const cloneUnit = unit => ({
  ...unit,
  stats: { ...unit.stats },
  currentHealth: unit.stats.maxHealth,
  alive: true,
  status: 'alive',
  stunned: false
})

/** 桂冈。入参是普通对象，不读 store */
export const buildPlayerUnit = (snapshot = {}) =>
  makeUnit({
    uid: 'player',
    source: 'player',
    refId: 'player',
    name: snapshot.name || '桂冈',
    level: num(snapshot.level, 1),
    realm: snapshot.realm || '',
    stats: snapshot.stats || snapshot
  })

/**
 * 境界系数（2026-10-21 Q3）：练气一~十层线性 1.0→5.0，筑基 10.0，结丹 30.0。
 * 传的是**层数**（子嗣 `realmLevel`）；11~20 视作筑基、21+ 视作结丹。
 *
 * 2026-10-25 P43：公式挪到 `realmCoef.js`（灵兽面板也要用，且不能反向 import 本文件）。
 * 这里保留原签名 `(level, tuning)`，断言与模拟器照旧从 secretRealm 读。
 */
export const realmCoefOf = (level, tuning = TUNING) => realmCoefOfOf(level, tuning.offspring.realmCoef)

/** **连续版**境界系数（敌人曲线 / 灵兽面板用）；口径见 realmCoef.js */
export const realmCoefAt = (level, tuning = TUNING) => realmCoefAtOf(level, tuning.offspring.realmCoef)

/**
 * 子嗣战力（2026-10-21 Q3 定稿；**2026-11-16 P25 换乘区**）：
 *   四属性 = 基础值 × 本体乘区（大境界基数 × 小境界乘数）× 灵根系数 × 本命系数 ×（1 + Σ词条）
 * **删除品质与仙龄** —— 旧口径（仙龄 × 品质）已作废，不要再加回来。
 * 速度：`基础值 + 0.2 × 层数`，不吃大境界基数（与桂冈同一条口径，2026-11-16 拍板）。
 */
export const buildOffspringUnit = (child, { nowSeconds = 0, tuning = TUNING } = {}) => {
  // 战死（fallen）与老死（passed_away）都不能再上场（B1，2026-10-30）
  if (!child || child.status === 'fallen' || child.status === 'passed_away') return null
  if (!canFight(child, nowSeconds)) return null

  const level = Math.max(Math.floor(num(child.realmLevel, 1)), 1)
  const bare = offspringBareStatsOf(child, { tuning })
  // 装备面板（P36 第 3 步）：**加算在最后**，不乘上面的任何系数。
  // 《装备系统》§十一 —— 它存在的意义就是给低境界子嗣补短板。
  const gear = offspringPanelOf(child)

  return makeUnit({
    uid: `off:${child.id}`,
    source: 'offspring',
    refId: child.id,
    name: child.name,
    level,
    realm: getRealmName(level).name,
    stats: {
      health: bare.health + gear.health,
      damage: bare.damage + gear.attack,
      defense: bare.defense + gear.defense,
      speed: bare.speed + gear.speed
    }
  })
}

/**
 * 子嗣**本体**四属性（不含装备，2026-12-24 从 `buildOffspringUnit` 抽出）：
 *   四属性 = 基础值 × 本体乘区（大境界基数 × 小境界乘数）× 灵根系数 × 本命系数 ×（1 + Σ词条）×（1 + 四维词条通道）
 * **删除品质与仙龄** —— 旧口径（仙龄 × 品质）已作废，不要再加回来。
 * 速度：`基础值 + 0.2 × 层数`，不吃大境界基数（与桂冈同一条口径，2026-11-16 拍板）。
 * 只算公式、不做存活 / 可出战判定；`buildOffspringUnit` 与 `offspringBarePowerOf` 共用这一份。
 */
export const offspringBareStatsOf = (child, { tuning = TUNING } = {}) => {
  if (!child) return null
  const level = Math.max(Math.floor(num(child.realmLevel, 1)), 1)
  // 2026-11-16（P25）：旧 realmCoefOf（1→5 / 10 / 30）换成「大境界基数 × 小境界乘数」
  const realm = realmPanelMultiplierOf(level)
  const root = child.hasRoot
    ? num(tuning.offspring.rootCoef[child.rootCount], 1)
    : num(tuning.offspring.rootlessMultiplier, 1)
  // B②（2026-12-26）：fates 存底材 id 字符串（老档完整对象 / 单件 fate 兼容），统一经 fateDefOf 取第一件
  const firstFate = fateDefOf((Array.isArray(child.fates) && child.fates[0]) || child.fate)
  const fateTier = clamp(Math.floor(num(firstFate?.tier, 1)), 1, 5)
  const fate = num(tuning.offspring.fateTierCoef[fateTier], 1)
  // 词条：**修炼 + 战力两个通道都进四属性乘区**（P60，2026-10-31）。
  // 功法 / 岗位 / 专精 / 闲趣对战力本身没有贡献：专精走装备面板（offspringPanelOf），
  // 功法只有桂冈消费，岗位只有凡人消费。
  // 词条 v2（M4 第 0 组，2026-12-24）：新制 `traitSet` 的 `u_combat` 与四维通道
  // （生命/攻击/防御/速度）按子嗣自己大境界套软上限；被夺走的二级不计。
  const channels = offspringTraitChannelsOf(child)
  const channelValue = key => Number(channels[key]?.value) || 0
  const trait =
    (child.traits || []).reduce((sum, t) => sum + num(t?.effect?.cultivation, 0), 0) +
    (child.traits || []).reduce((sum, t) => sum + num(t?.effect?.combat, 0), 0) +
    channelValue('u_combat')
  const mult = realm * root * fate * (1 + trait)
  const base = tuning.offspring.base
  return {
    health: base.health * mult * (1 + channelValue('u_max_health')),
    damage: base.damage * mult * (1 + channelValue('u_damage')),
    defense: base.defense * mult * (1 + channelValue('u_defense')),
    speed: (base.speed + level * 0.2) * (1 + channelValue('u_speed'))
  }
}

/**
 * 灵兽出战单位（P43，2026-10-25）。
 *
 * 面板走 `petUnit.petPanelOf`：**白板(T1~T5) × 成色 × 境界系数**，
 * 不再读实例上烘死的 `combatAttributes`（那只在 P43 之前有效）。
 */
export const buildPetUnit = (pet, { tuning = TUNING } = {}) => {
  if (!pet) return null
  const panel = petPanelOf(pet, { tuning: tuning.pet })
  const health = num(panel.health, num(panel.maxHealth, 0))
  const stats = {
    health,
    maxHealth: health,
    damage: num(panel.attack, num(panel.damage, 0)),
    defense: num(panel.defense, 0),
    speed: num(panel.speed, 9)
  }
  // 百分比字段（暴击/闪避…）只有旧灵宠实例带，有就沿用
  const ca = pet.combatAttributes || {}
  for (const key of PERCENT_FIELDS) {
    if (ca[key] != null) stats[key] = ca[key]
  }
  return makeUnit({
    uid: `pet:${pet.id}`,
    source: 'pet',
    refId: pet.id,
    name: pet.name || '灵宠',
    level: num(pet.level, 1),
    realm: pet.rarity || '',
    stats
  })
}

/**
 * 战力（**只展示，不参与任何战斗判定**）——《数值真值表》§5.5。
 *
 * 与 `resolveAttack` 的承伤公式同口径（防御 100 = 减伤一半）：
 *   有效生命 = 气血 × (100 + 防御) / 100
 *   战力     = 攻击 × 有效生命 / 100
 *
 * 速度**不进战力**：它只决定出手顺序（`simulateBattle` 按速度排序），
 * 不改变一个单位的输出量；算进去会造出「战力高但打不动」的假象。
 *
 * 入参可以是战斗单位（`buildPlayerUnit` / `buildOffspringUnit` / `buildPetUnit`
 * 的产物），也可以是面板本身。灵宠面板用 `attack`、子嗣/桂冈用 `damage`，两个键名都认。
 *
 * ⚠ 这只是估算：暴击/连击/闪避那些百分比字段只有灵宠和桂冈有，没算进去。
 */
export const combatPowerOf = unitOrStats => {
  const stats = unitOrStats?.stats || unitOrStats || {}
  const health = Math.max(num(stats.health, num(stats.maxHealth, 0)), 0)
  const damage = Math.max(num(stats.damage, num(stats.attack, 0)), 0)
  const defense = Math.max(num(stats.defense, 0), 0)
  const effectiveHealth = (health * (100 + defense)) / 100
  return Math.round((damage * effectiveHealth) / 100)
}

/**
 * 子嗣**裸装战力**（不含身上装备）—— `offspringBareStatsOf` 走 `combatPowerOf` 同一套公式。
 * 2026-12-24 拍板：一键装备的出战子嗣分配顺序改按裸装战力降序（谁本体强谁先挑）。
 * 本体乘区已含境界 / 灵根 / 本命 / 词条，不是专门扶灵根；只看境界会让同大境界里的
 * 五灵根子嗣先挑走好装备。不做存活判定，调用方自己筛完候选人。
 */
export const offspringBarePowerOf = (child, { tuning = TUNING } = {}) => {
  const stats = offspringBareStatsOf(child, { tuning })
  return stats ? combatPowerOf(stats) : 0
}

// ---------- 敌人 / 层名 / 难度名（2026-11-07 B16 #4） ----------
//
// 名表在 `dungeonNames.data.js`（纯文案）；这里只放取名的规则。
// ⚠ 段按**难度**切，不按 `effLevel`：段内 10 个难度名字统一，玩家一眼知道自己在打哪一段。
//   代价是难度 10 的 50 层强度已约等于筑基二层、名字还叫练气怪 —— **预期行为**。

/** 每个多少难度换一个境界段 */
export const ENEMY_SEGMENTS_PER_TIER = 10
/** 段上限：元婴 31~40 未实装，31+ 沿用金丹名（不编第四段） */
export const ENEMY_SEGMENT_CEILING = 'core'

/** 难度 → 敌人名境界段：1~10 `qi` / 11~20 `foundation` / 21+ `core` */
export const enemySegmentOf = difficulty => {
  const d = Math.max(Math.floor(num(difficulty, 1)), 1)
  const idx = Math.floor((d - 1) / ENEMY_SEGMENTS_PER_TIER)
  return ['qi', 'foundation', 'core'][Math.min(idx, 2)] || ENEMY_SEGMENT_CEILING
}

/**
 * 取一个敌人条目 `{ name, desc }`。
 * `kind` 用 `floorKind()` 的词（normal / boss / bigBoss）；未知 kind 落回 normal。
 */
export const enemyEntryOf = (difficulty, kind = 'normal', rng = Math.random) => {
  const table = ENEMY_NAME_TABLE[enemySegmentOf(difficulty)] || ENEMY_NAME_TABLE[ENEMY_SEGMENT_CEILING]
  const pool = table[kind] || table.normal
  return pool[Math.min(Math.floor(num(rng(), 0) * pool.length), pool.length - 1)]
}

/** 层号 → 层名档（1~50，每 5 层一档）；越界钳到首尾 */
export const floorBandIndexOf = floor => {
  const f = Math.min(Math.max(Math.floor(num(floor, 1)), 1), TUNING.floorsPerDifficulty)
  return Math.min(Math.floor((f - 1) / (TUNING.bossEvery || 5)), FLOOR_BANDS.length - 1)
}
export const floorBandOf = floor => FLOOR_BANDS[floorBandIndexOf(floor)]
/** 「第 23 层」后面跟的层名；UI 直接拼 */
export const floorBandNameOf = floor => floorBandOf(floor).name

/** 难度名：10 个一轮循环（`(难度 − 1) % 10`），对齐宝匣阶每 10 难度换档 */
export const difficultyCycleOf = difficulty => Math.floor((Math.max(Math.floor(num(difficulty, 1)), 1) - 1) / DIFFICULTY_NAMES.length) + 1
export const difficultyNameOf = difficulty => {
  const d = Math.max(Math.floor(num(difficulty, 1)), 1)
  return DIFFICULTY_NAMES[(d - 1) % DIFFICULTY_NAMES.length]
}

/**
 * 敌人名反查描述（UI 悬停用）。
 * 战斗帧里只带 `name`（形如「铁背狼·第23层」），不带 desc —— 不去改战斗核心，
 * 这里剥掉「·第N层」再查表。
 */
const ENEMY_DESC_INDEX = (() => {
  const map = new Map()
  for (const table of Object.values(ENEMY_NAME_TABLE)) {
    for (const pool of Object.values(table)) {
      for (const entry of pool) map.set(entry.name, entry.desc)
    }
  }
  return map
})()
export const enemyDescOf = name => ENEMY_DESC_INDEX.get(String(name || '').split('·')[0]) || ''

/**
 * 敌人实力 = 基础值 × 境界系数(等效境界) × 队伍系数。
 *
 * 等效境界 E = 难度 + 层数进度 × floorSpan + 种类偏移。
 * 例：难度 1 第 5 层 Boss → E = 1 + 4/49 + 0.35 ≈ 1.43，约等于练气一层半的强度。
 *
 * 曲线是 2026-10-21 P25 反推、2026-10-23 P36 按带装备的队伍重标的（§4.8），不是占位：
 * 练气二层的「桂冈 + 3 名 T2 中品子嗣」能过难度 1 第 5 层。
 * 重新反推用 `npm run sim:realm -- --solve`。
 */
export const buildEnemy = (floor, { difficulty = 1, rng = Math.random, tuning = TUNING } = {}) => {
  const f = Math.max(Math.floor(num(floor, 1)), 1)
  const d = Math.max(Math.floor(num(difficulty, 1)), 1)
  const kind = floorKind(f)
  const spec = tuning.enemy
  const lastFloor = Math.max(num(tuning.floorsPerDifficulty, 50), 2)
  const progress = Math.min(Math.max((f - 1) / (lastFloor - 1), 0), 1)
  const kindOffset =
    kind === 'bigBoss'
      ? num(spec.bigBossOffset, 0.7)
      : kind === 'boss'
        ? num(spec.bossOffset, 0.35)
        : 0
  const effLevel = d + progress * num(spec.floorSpan, 1) + kindOffset
  const scale = realmPanelMultiplierOf(effLevel) * num(spec.realmScale, 5.6)
  const base = spec.base
  // 2026-11-07 B16 #4：名字按**难度**分段取（qi / foundation / core），见 enemySegmentOf
  const { name } = enemyEntryOf(d, kind, rng)
  return makeUnit({
    uid: `enemy:${f}`,
    source: 'enemy',
    refId: `floor:${f}`,
    name: `${name}·第${f}层`,
    level: f,
    realm: kind === 'normal' ? '' : kind === 'boss' ? '精英' : '首领',
    stats: {
      health: base.health * scale,
      damage: base.damage * scale,
      defense: base.defense * scale,
      speed: base.speed * (1 + f * num(spec.speedPerFloor, 0.01)),
      critRate: kind === 'normal' ? 0.05 : 0.1,
      dodgeRate: kind === 'normal' ? 0.03 : 0.05
    }
  })
}

// ---------- P53 #12 死前预警（2026-11-26） ----------

/**
 * 「这一趟有没有子嗣可能被一击陨落」—— **战前静态判定，纯 UI 用**。
 *
 * ⚠ 秘境**没有「允许陨落」开关**（2026-11-26 P53 #12 收尾）：陨落恒开，
 * 撤退线只是「活着掉到线下就退出」的保护，**挡不住一击打空血**。
 *
 * 只决定整备页那两行红黄字显不显示（文案见 `DEATH_WARNING_TEXTS`），
 * **不做战斗预演、不评估胜率、不改任何战斗参数**，文案里也不出现数字。
 *
 * 判据 = **撤退线低于一击线**（设计里的「敌人强度偏高 + 撤退线偏低」合成一个比较）：
 *   第 50 层大 Boss 对某个已选子嗣的**一击（扣过防御）** > **撤退线 × 该子嗣血量上限**。
 *
 * 为什么是这个比较：子嗣只要活着，血量永远高于「撤退线 × 上限」（掉到线下就立刻退出）；
 * 所以只有当一击能打掉比撤退线那一段更多的血时，才可能在他仍在线之上时把血打空 ——
 * 撤退来不及触发 ⇒ 陨落。反过来，撤退线设得比一击伤害还高，他就总能在挨到致命伤前退出。
 *
 * 不叠暴击 / 连击 / buff，只判断「有没有可能」，不预测胜率。
 * ⚠ 桂冈与灵宠**永远不会陨落**（`deaths` 只收 `source === 'offspring'`），
 *   所以只拿**已选子嗣**算；一个子嗣都没选 ⇒ 没有风险。
 */
export const oneShotRiskOf = ({
  allies = [],
  difficulty = 1,
  autoRetreatPct = 0,
  tuning = TUNING
} = {}) => {
  const line = clamp(num(autoRetreatPct), 0, 100) / 100
  const offspring = allies.filter(u => u?.source === 'offspring')
  if (!offspring.length) return false
  const boss = buildEnemy(num(tuning.floorsPerDifficulty, 50), { difficulty, tuning })
  const attack = num(boss?.stats?.damage)
  return offspring.some(unit => {
    const health = num(unit?.stats?.maxHealth)
    if (health <= 0) return false
    const taken = (attack * 100) / (100 + num(unit?.stats?.defense))
    // 撤退线 0 ⇒ line = 0 ⇒ 任何伤害都算「越过撤退线」（确实没有撤退兜底）
    return taken > line * health
  })
}

/**
 * P53 #12 的两处文案（UI 与断言共用同一份，别再各自抄）。
 * **不准出现数字 / 百分比 / 倍数、不准写「一定会死」**，统一用「陨落」。
 */
export const DEATH_WARNING_TEXTS = {
  /** 滑块旁黄字：解释为什么危险 */
  retreat: '本图敌人强度较高，而撤退线偏低：敌人可能一击越过撤退线，自动撤退来不及触发',
  /** 出击按钮旁红字：说清后果与建议 */
  launch: '有子嗣可能在撤退前被一击陨落（永久损失）。建议调高撤退线，或更换队伍后再出击'
}

// ---------- 秘境消耗品（B11-a3） ----------
//
// 三类各占一个槽位，**互不挤占**（《模块七》§11.4）：
//   · 丹药 = 每 5 层 1 粒，效果只管这 5 层（脉冲式，没续上就断）
//   · 符箓 = 每层 1 张，本层有效
//   · 阵法 = 整趟部署 1 份，每层重放效果
//
// ⚠ 这里**不碰背包**：`runSegment` 是纯函数，只吃一份「库存视图」并吐消耗账本，
//   真正的扣减在 store（`consumeSecretRealmConsumables`）—— 离线重放同一条路。
// ⚠ **不用 rng**：加消耗品不能改变战斗随机序列，否则老断言与回放会整体漂移。

/** 丹药的「每 5 层」——和 buff 门同频但**独立**（改 buff 门不该连带改丹药） */
export const CONSUMABLE_TUNING = {
  potionEveryFloors: 5
}

/**
 * 库存视图的组（`heal` = 回血丹，**不进三个槽位**，见 `arts.consumableKindOf`）。
 * 段内就地扣 `remaining`，与三类槽位同一条路。
 */
export const CONSUMABLE_STOCK_GROUPS = ['potion', 'talisman', 'array', 'heal']

/** 把 store 传来的库存拍平成可变副本（`remaining` 在本次段内递减） */
export const normalizeConsumableStockOf = (consumables = {}) => {
  const out = { potion: [], talisman: [], array: [], heal: [] }
  for (const kind of Object.keys(out)) {
    out[kind] = (consumables?.[kind] || [])
      .filter(entry => entry && num(entry.remaining ?? entry.count, 0) > 0)
      .map(entry => ({
        itemId: String(entry.itemId || ''),
        baseId: String(entry.baseId || ''),
        name: entry.name || '',
        tier: Number(entry.tier) || 1,
        kind,
        effect: entry.effect ? { ...entry.effect } : null,
        remaining: Math.max(Math.floor(num(entry.remaining ?? entry.count, 0)), 0)
      }))
      // 顺序即优先级：调用方已经按「阶降序 → 玩家自定义」排好
  }
  return out
}

const takeConsumableOf = list => {
  for (const entry of list || []) {
    if (num(entry.remaining, 0) > 0) {
      entry.remaining -= 1
      return entry
    }
  }
  return null
}

/** 桂冈抢夺词条 → 秘境消耗品 B 级 4 通道（M4 第 10 批 B，R105） */
export const CONSUMABLE_BONUS_CHANNELS = Object.freeze({
  potion: 'u_potion_effect',
  talisman: 'u_talisman_effect',
  array: 'u_array_effect',
  heal: 'u_heal_pill_ratio'
})

/** 从桂冈通道汇总表（`gangTraitRawByChannel`）取消耗品 4 条加成；无词条 / 缺省全 0 */
export const consumableTraitBonusOf = (rawByChannel = {}) => {
  const ch = rawByChannel || {}
  const out = {}
  for (const [key, id] of Object.entries(CONSUMABLE_BONUS_CHANNELS)) {
    out[key] = Math.max(Number(ch[id]?.value) || 0, 0)
  }
  return out
}

/** 词条新制 M4 第 10 批 B：秘境消耗品 4 条的缺省值（全 0 = 旧行为逐位不变） */
export const EMPTY_CONSUMABLE_BONUS = Object.freeze({
  potion: 0,
  talisman: 0,
  array: 0,
  heal: 0
})

/** 归一化消耗品词条加成：各自夹进 cap（丹药 / 符箓 / 阵法 50%，回血丹回复量 15%），缺省 / 脏值 → 0 */
export const normalizeConsumableBonusOf = (bonus = {}) => {
  const b = bonus || {}
  return {
    potion: clamp(num(b.potion), 0, 0.5),
    talisman: clamp(num(b.talisman), 0, 0.5),
    array: clamp(num(b.array), 0, 0.5),
    heal: clamp(num(b.heal), 0, 0.15)
  }
}

/**
 * 消耗品效果按词条放大：`value × (1 + bonus)`，返回新对象（不改库存原件）。
 * bonus ≤ 0 / 无 effect 时原样返回 —— 无词条与旧版逐位一致。
 */
export const scaleConsumableEffectOf = (effect, bonus = 0) => {
  if (!effect) return effect
  const b = clamp(num(bonus), 0, 0.5)
  if (b <= 0) return effect
  return { ...effect, value: num(effect.value, 0) * (1 + b) }
}

/**
 * 一层的消耗品结算。
 *
 * @param {object} state `{ potionSegment, potionEffect, arrayId, arrayEffect }`（跨层 / 跨段持久）
 * @param {object} stock `normalizeConsumableStockOf` 的结果（**会被就地扣减**）
 * @param {number} floor 本层层号
 * @param {object} consumableBonus 词条新制 M4 第 10 批 B：`{ potion, talisman, array, heal }`
 *   （缺省全 0 = 旧行为；只在新取用那一刻放大效果值，持久化在 run 里的 `potionEffect` / `arrayEffect` 是已放大值）
 * @returns {{ state, effects, spent }} `effects` = 本层生效的效果；`spent` = 本层实扣条目
 */
export const settleConsumablesOf = ({
  state = {},
  stock = {},
  floor = 1,
  consumableBonus = EMPTY_CONSUMABLE_BONUS
} = {}) => {
  const next = {
    potionSegment: num(state.potionSegment, 0),
    potionEffect: state.potionEffect || null,
    arrayId: state.arrayId || null,
    arrayEffect: state.arrayEffect || null
  }
  const b = normalizeConsumableBonusOf(consumableBonus)
  const effects = []
  const spent = []

  const note = entry => spent.push({
    itemId: entry.itemId,
    baseId: entry.baseId,
    name: entry.name,
    tier: entry.tier,
    kind: entry.kind,
    count: 1
  })

  // 阵法：整趟。第一次部署时扣一份，之后每层重放同一份效果
  if (!next.arrayId) {
    const entry = takeConsumableOf(stock.array)
    if (entry) {
      next.arrayId = entry.baseId
      next.arrayEffect = scaleConsumableEffectOf(entry.effect, b.array)
      note(entry)
    }
  }
  if (next.arrayEffect) effects.push(next.arrayEffect)

  // 丹药：段号变化时吃一粒。没货 → `potionEffect` 清空，本段后面都不再有（不降级、不失败）
  const segment = Math.ceil(Math.max(Math.floor(num(floor, 1)), 1) / CONSUMABLE_TUNING.potionEveryFloors)
  if (next.potionSegment !== segment) {
    const entry = takeConsumableOf(stock.potion)
    next.potionSegment = segment
    if (entry) {
      next.potionEffect = scaleConsumableEffectOf(entry.effect, b.potion)
      note(entry)
    } else {
      next.potionEffect = null
    }
  }
  if (next.potionEffect) effects.push(next.potionEffect)

  // 符箓：每层一张
  const talisman = takeConsumableOf(stock.talisman)
  if (talisman) {
    effects.push(scaleConsumableEffectOf(talisman.effect, b.talisman))
    note(talisman)
  }

  return { state: next, effects: effects.filter(Boolean), spent }
}

/**
 * 把消耗品效果打到己方单位上（每层 clone 后调用，与 `applyBuffIds` 同位置）。
 *
 * - attack → `finalDamageBoost` 加算（同 buff『小幅强化』）
 * - defense / speed → 乘算（同 buff『铁壁』『疾风』）
 * - health → **生命上限**乘算，当前血量按同样的绝对值抬升
 *   （老档的 `heal` 是别名，2026-11-08 前产出的丹药带它）
 * - `recover`（回血丹）**不在这里**：它走 `consumeHealPillsOf`，每层自动服
 *
 * ⚠ **2026-11-17 战斗模型批**：这里以前结尾无条件把当前血量补满；
 *   层间余血之后那行会把每层都变成满血开局，整条模型失效 —— 已删。
 *   上限涨 15% 时当前血量也涨「旧上限 × 15%」，保住受伤比例。
 */
export const applyConsumableEffectsOf = (units = [], effects = []) => {
  for (const unit of units) {
    if (unit.withdrawn) continue
    for (const effect of effects || []) {
      const type = effect?.type
      const value = num(effect?.value, 0)
      if (!type || !value) continue
      if (type === 'attack') {
        unit.stats.finalDamageBoost = num(unit.stats.finalDamageBoost) + value
      } else if (type === 'defense') {
        unit.stats.defense = num(unit.stats.defense, 5) * (1 + value)
      } else if (type === 'speed') {
        unit.stats.speed = num(unit.stats.speed, 10) * (1 + value)
      } else if (type === 'health' || type === 'heal') {
        const max = num(unit.stats.maxHealth, 100)
        const delta = max * value
        unit.stats.maxHealth = max + delta
        unit.currentHealth = Math.min(unit.stats.maxHealth, num(unit.currentHealth, max) + delta)
      }
    }
  }
  return units
}

/**
 * 回血丹口径（2026-11-17 战斗模型批；**2026-11-28 #4 起读单品 `effect.value`**）。
 *
 * **每层自动服 1 粒**：单位当前血量 ≤ `thresholdPct` 时吃一粒，回 `healRatio × 上限`；
 * 一个单位一层最多吃一粒（不叠加、没拿到的硬扛）。
 * `healRatio` 是**兜底值**：条目带 `effect.value` 时以单品为准（三阶差异化 30 / 35 / 40%，
 * 《百艺配方设计方针》§1.5），没带（老档 / 未配效果的条目）才退回全局 30%。
 * 不消耗 rng —— 加药不能改变战斗随机序列。
 *
 * ⚠ 全局 30% 是**兜底值**（`HEAL_PILL_TUNING.healRatio`）；三条回血丹自 2026-11-28 起
 *   `value` = 30 / 35 / 40%（一 / 二 / 三阶），读单品时以单品为准。
 */
export const HEAL_PILL_TUNING = {
  healRatio: 0.3,
  /** 只在血量 ≤70% 时吃：30% 一颗刚好贴满，不会「97% 还灌药」 */
  thresholdPct: 0.7
}

/**
 * 桂冈词条「回血丹阈值」（`u_heal_pill_threshold`，M4 第 2 批，2026-12-24）后的实际触发线：
 * `HEAL_PILL_TUNING.thresholdPct + 词条通道值`（通道已按桂冈大境界套软上限，cap 15pp），
 * 上限 95%（再高就永远「该吃」了，留 5% 口子给它偶尔硬扛）。无词条时恒为 0.7。
 */
export const healPillThresholdOf = (gangBonus = 0) =>
  Math.min(0.95, HEAL_PILL_TUNING.thresholdPct + Math.max(num(gangBonus, 0), 0))

/**
 * 层间自动服回血丹（2026-11-17 战斗模型批）。
 *
 * 每个**活着且在场**的单位：当前血量 ≤ `thresholdPct × 上限` 时吃 1 粒，
 * 回 `healRatio × 上限`（条目带 `effect.value` 时以单品为准：30 / 35 / 40%）。
 * 一个单位一层最多 1 粒；药不够就硬扛。
 * 就地扣 `stock[].remaining`，返回消耗账本（按 `itemId` 合并由调用方做）。
 */
export const consumeHealPillsOf = (units = [], stock = [], options = {}) => {
  const healRatio = num(options.healRatio, HEAL_PILL_TUNING.healRatio)
  const thresholdPct = num(options.thresholdPct, HEAL_PILL_TUNING.thresholdPct)
  /** 词条新制 M4 第 10 批 B：回血丹回复量 +X%（`u_heal_pill_ratio`，cap 15%）；缺省 0 = 旧值 */
  const ratioBonus = clamp(num(options.ratioBonus), 0, 0.15)
  const list = Array.isArray(stock) ? stock : stock?.heal || []
  const spent = []
  for (const unit of units || []) {
    if (!unit?.alive || unit.withdrawn) continue
    const max = num(unit.stats?.maxHealth, 0)
    if (max <= 0) continue
    if (num(unit.currentHealth, max) / max > thresholdPct) continue
    const entry = takeConsumableOf(list)
    if (!entry) continue
    // 单品 `recover` 的 value 优先（三阶 30 / 35 / 40%）；缺省 / 脏值退回全局
    const itemRatio = num(entry.effect?.value, 0)
    const baseRatio = itemRatio > 0 && itemRatio <= 1 ? itemRatio : healRatio
    const ratio = Math.min(1, baseRatio * (1 + ratioBonus))
    unit.currentHealth = Math.min(max, num(unit.currentHealth, 0) + max * ratio)
    spent.push({
      itemId: entry.itemId,
      baseId: entry.baseId,
      name: entry.name,
      tier: entry.tier,
      kind: 'heal',
      count: 1
    })
  }
  return spent
}

/** 敌方侧的消耗品效果（只有缚灵阵这类 `enemyAttack`） */
export const applyEnemyConsumableEffectsOf = (enemy, effects = []) => {
  for (const effect of effects || []) {
    if (effect?.type !== 'enemyAttack') continue
    enemy.stats.damage = Math.max(1, num(enemy.stats.damage, 1) * (1 + num(effect.value, 0)))
  }
  return enemy
}

// ---------- 战斗 ----------

const resolveAttack = (attacker, defender, rng = Math.random) => {
  const dodge = clamp(
    num(defender.stats.dodgeRate) - num(attacker.stats.dodgeResist),
    0,
    1
  )
  if (num(rng(), 1) < dodge) {
    return { dodged: true, damage: 0, crit: false, combo: false, vampire: false, stun: false }
  }

  let damage = Math.abs(num(attacker.stats.damage) * (1 + num(attacker.stats.combatBoost)))
  const critChance = clamp(
    num(attacker.stats.critRate) * (1 + num(attacker.stats.combatBoost)) -
      num(defender.stats.critResist) * (1 + num(defender.stats.resistanceBoost)),
    0,
    1
  )
  const crit = num(rng(), 1) < critChance
  if (crit) damage *= 1.5 + num(attacker.stats.critDamageBoost, 0.5)

  const comboChance = clamp(num(attacker.stats.comboRate) - num(defender.stats.comboResist), 0, 1)
  const combo = num(rng(), 1) < comboChance
  if (combo) damage *= 1.3

  damage *= 1 + num(attacker.stats.finalDamageBoost)
  damage *= 100 / (100 + num(defender.stats.defense) * (1 + num(defender.stats.combatBoost)))
  damage *= 1 - clamp(num(defender.stats.finalDamageReduce), 0, 1)
  damage = Math.max(1, damage)

  const vampire = num(rng(), 1) < clamp(num(attacker.stats.vampireRate) - num(defender.stats.vampireResist), 0, 1)
  const stun = num(rng(), 1) < clamp(num(attacker.stats.stunRate) - num(defender.stats.stunResist), 0, 1)

  return { dodged: false, damage, crit, combo, vampire, stun }
}

const healthPctOf = unit => {
  const max = num(unit?.stats?.maxHealth)
  return max > 0 ? (num(unit.currentHealth) / max) * 100 : 0
}

/**
 * 天劫 Boss 招式伤害（段 1 标定 / 段 2 渡劫战共用；`bossPattern` 默认 null ⇒ 秘境路径不经过这里）。
 *
 * 口径（施工计划 §3.2，2026-12-25）：
 *   · 伤害 = 天劫攻击力 × 招式倍率（天 0.3 / 地 1.5 / 人 0.2 / 回合末劈 0.1，数值表定）
 *   · 走同一条承伤公式（防御减伤 / `combatBoost` / `finalDamageReduce`）
 *   · **不吃暴击 / 连击 / 闪避**（可读条、可控）
 */
const tribulationMoveDamageOf = (boss, target, mult, lordDamageMult = 1) => {
  let damage = Math.abs(num(boss?.stats?.damage) * num(mult, 0))
  damage *= 100 / (100 + num(target?.stats?.defense) * (1 + num(target?.stats?.combatBoost)))
  damage *= 1 - clamp(num(target?.stats?.finalDamageReduce), 0, 1)
  // 天劫单体招式对桂冈加成：只放大主角承伤，子嗣 / 灵兽伤害完全不变（索敌也不动）
  if (target?.source === 'player') damage *= Math.max(num(lordDamageMult, 1), 1)
  return Math.max(1, damage)
}

/** 敌方式天劫招式帧（沿用 attack 帧字段 + `move` 标记，供合击摘要 / 读条 / 文案读） */
const tribulationMoveFrameOf = ({ boss, round, target, damage, move, stun }) => ({
  type: 'attack',
  round,
  floor: 0,
  attacker: boss.uid,
  attackerName: boss.name,
  attackerMax: boss.stats.maxHealth,
  target: target.uid,
  targetName: target.name,
  targetMax: target.stats.maxHealth,
  damage,
  hp: target.currentHealth,
  lethal: !target.alive,
  attackerHp: boss.currentHealth,
  move,
  ...(stun ? { stun: true } : {}),
  text:
    move === 'sky'
      ? `天式 · 雷云覆顶：${target.name} 受 ${Math.round(damage)} 伤害`
      : move === 'earth'
        ? `地式 · 劫火灼身：${target.name} 受 ${Math.round(damage)} 伤害`
        : move === 'human'
          ? `人式 · 心魔乱神：${target.name} 受 ${Math.round(damage)} 伤害${stun ? '，心神震荡' : ''}`
          : `劫雷 · 追魂灭顶：${target.name} 受 ${Math.round(damage)} 伤害`
})

/**
 * 渡劫回合末回血丹：每位存活且在场我方血量 ≤ 阈值时服 1 粒（有货即扣、每人每回合 1 粒）。
 * 与 `consumeHealPillsOf` 同口径（单品 `effect.value` 优先、`ratioBonus` 上限 0.15）。
 * 就地改 `stock[].remaining` 与 `unit.currentHealth`，返回本回合的 `heal` 帧。
 */
const tribulationHealPillsOf = ({ allies = [], state = null, round = 0 }) => {
  const stock = Array.isArray(state?.stock) ? state.stock : []
  if (!stock.length) return []
  const threshold = num(state.thresholdPct, HEAL_PILL_TUNING.thresholdPct)
  const ratioBonus = clamp(num(state.ratioBonus), 0, 0.15)
  const out = []
  for (const unit of allies) {
    if (!unit?.alive || unit.withdrawn) continue
    const max = num(unit.stats?.maxHealth, 0)
    if (max <= 0) continue
    if (num(unit.currentHealth, max) / max > threshold) continue
    const entry = stock.find(e => num(e?.remaining, 0) > 0)
    if (!entry) break
    entry.remaining -= 1
    const itemRatio = num(entry.effect?.value, 0)
    const baseRatio = itemRatio > 0 && itemRatio <= 1 ? itemRatio : HEAL_PILL_TUNING.healRatio
    const before = num(unit.currentHealth, 0)
    unit.currentHealth = Math.min(max, before + max * Math.min(1, baseRatio * (1 + ratioBonus)))
    if (Array.isArray(state.spent)) {
      state.spent.push({
        itemId: entry.itemId,
        baseId: entry.baseId,
        name: entry.name,
        tier: entry.tier,
        kind: 'heal',
        count: 1
      })
    }
    out.push({
      type: 'heal',
      round,
      floor: 0,
      target: unit.uid,
      targetName: unit.name,
      heal: unit.currentHealth - before,
      hp: unit.currentHealth,
      text: `${unit.name} 服下回血丹，回复 ${Math.round(unit.currentHealth - before)} 气血`
    })
  }
  return out
}

/**
 * 自动撤退看**每个人自己**的血量（2026-10-23 用户拍板，改自「全队平均」）。
 *
 * 旧口径：全队平均血量触线 → **整队**回家。结果是「一个脆皮连累全队，
 * 还不如桂冈一个人 SOLO」。新口径：谁触线谁自己退出这一趟，其余人继续。
 * 桂冈退出 = 挑战结束（他带队）。
 *
 * ⚠ 2026-11-26：**撤退只救「挨完这一下还活着、且掉到线下」的人**。
 *   旧口径「致命伤也留 1 血退出」已作废 —— 一击打空血的人撤退来不及触发，
 *   直接倒地（`permadeath` 下真陨落）。见 `simulateBattle` 的受击分支。
 *
 * 灵宠**不参与**（2026-10-22 拍板）：它只是出战位上的消耗品，
 * 倒地后按 `ko` 处理、下一层复活，不进入陨落账本，也不带走任何人。
 */
const retreatEligible = unit => unit?.side === 'ally' && unit.source !== 'pet'

/**
 * 多单位战斗（一方队伍 vs 一方敌人）。按速度排序，每回合每个存活单位行动一次。
 *
 * `withdrawn` 是本场自己退出的桂冈/子嗣（2026-10-23 改：单人退出，不再整队撤退）。
 *
 * `bossPattern`（可选，**默认 null ⇒ 旧路径逐字节不变**）：渡劫天劫 Boss 的招式表（段 1 标定起）。
 *   `{ moves:['sky','earth','human'], sky:{mult}, earth:{mult}, human:{mult,count,stunChance}, bolt:{mult},
 *      lordDamageMult,
 *      healPills:{ stock:[{remaining,effect,...}], thresholdPct, ratioBonus, spent:[] } }`
 *   · Boss（敌方第一个存活单位）不再普攻，改为按其回合走三式轮转（天：全体；地：战力最高 1 人；
 *     人：随机 `count` 人 + `stunChance` 眩晕 1 回合，受我方 `stunResist` 减免）
 *   · 回合末双方仍存活时：随机劈 1 名我方（`bolt`）+ 回血丹按阈值自动服（`healPills`，可选）
 *   · 三式 / 劈走 `tribulationMoveDamageOf` 同一承伤公式，不吃暴击 / 连击 / 闪避
 *   · 帧仍是 `type:'attack'` 形状 + `move:'sky'|'earth'|'human'|'bolt'` 标记；回血丹帧 `type:'heal'`
 *
 * @returns {{ allies, enemies, frames, outcome:'victory'|'defeat'|'retreated', rounds, deaths, withdrawn }}
 */
export const simulateBattle = (
  { allies = [], enemies = [], autoRetreatPct = TUNING.autoRetreatDefaultPct, permadeath = false, maxRounds = TUNING.maxRoundsPerBattle, bossPattern = null } = {},
  rng = Math.random
) => {
  const pattern = bossPattern && typeof bossPattern === 'object' ? bossPattern : null
  const frames = []
  let round = 0
  let outcome = 'ongoing'
  const autoRetreatOn = num(autoRetreatPct) > 0
  /** 本场自己退出的桂冈/子嗣（本趟后续楼层不再出场，由 runSegment 接着累计） */
  const withdrawn = []
  /**
   * 谁打死了谁（uid → 敌人名）。2026-10-30 B1：陨落讣告要写「亡于『赤炎虎王』」，
   * 旧版 `deaths` 只带 id/名字，敌人名在结算时已经丢了。
   */
  const killerOf = new Map()

  /** 让一个桂冈/子嗣退出：不陨落、不进英烈祠。返回是否是桂冈本人 */
  const withdrawAlly = unit => {
    unit.alive = false
    unit.withdrawn = true
    unit.status = 'retreated'
    withdrawn.push({ uid: unit.uid, refId: unit.refId, name: unit.name, source: unit.source })
    frames.push({
      type: 'withdraw',
      round,
      floor: 0,
      actor: unit.uid,
      actorName: unit.name,
      targetMax: unit.stats.maxHealth,
      hp: unit.currentHealth,
      text: `${unit.name} 伤势过重，退出本次秘境`
    })
    return unit.source === 'player'
  }

  while (round < Math.max(num(maxRounds, 30), 1)) {
    round += 1
    const actors = [...allies, ...enemies]
      .filter(u => u.alive)
      .sort((a, b) => num(b.stats.speed) - num(a.stats.speed) || String(a.uid).localeCompare(String(b.uid)))
    let playerWithdrew = false

    for (const actor of actors) {
      if (!actor.alive) continue
      if (actor.stunned) {
        actor.stunned = false
        frames.push({
          type: 'skip',
          round,
          floor: 0,
          actor: actor.uid,
          actorName: actor.name,
          text: `${actor.name} 被震得无法出手`
        })
        continue
      }
      // 渡劫天劫 Boss：按回合走三式轮转，不普攻（`bossPattern` 为 null 时整段不进入）
      if (pattern && actor.side === 'enemy') {
        const moves = Array.isArray(pattern.moves) && pattern.moves.length ? pattern.moves : ['sky', 'earth', 'human']
        const move = moves[(round - 1) % moves.length]
        const pool = allies.filter(u => u.alive)
        if (!pool.length) break
        const hitAlly = (target, mult, withStun = false) => {
          // 天式是全体 AOE，对桂冈与子嗣一视同仁；只有单体招式（地 / 人）吃桂冈加成
          const lordMult = move === 'sky' ? 1 : pattern.lordDamageMult
          const damage = tribulationMoveDamageOf(actor, target, mult, lordMult)
          target.currentHealth = Math.max(target.currentHealth - damage, 0)
          if (target.currentHealth <= 0) {
            target.alive = false
            target.status = permadeath && target.source === 'offspring' ? 'fallen' : 'ko'
            killerOf.set(target.uid, actor.name)
          }
          const stunned = withStun && target.alive
          if (stunned) target.stunned = true
          frames.push(tribulationMoveFrameOf({ boss: actor, round, target, damage, move, stun: stunned }))
        }
        if (move === 'sky') {
          const mult = num(pattern.sky?.mult, 0.3)
          for (const target of pool) hitAlly(target, mult)
        } else if (move === 'earth') {
          const mult = num(pattern.earth?.mult, 1.5)
          let target = pool[0]
          for (const u of pool) if (combatPowerOf(u) > combatPowerOf(target)) target = u
          hitAlly(target, mult)
        } else if (move === 'human') {
          const cfg = pattern.human || {}
          const mult = num(cfg.mult, 0.2)
          const count = Math.min(Math.max(Math.floor(num(cfg.count, 3)), 1), pool.length)
          const work = [...pool]
          for (let i = 0; i < count; i += 1) {
            const idx = Math.min(Math.floor(num(rng(), 0) * work.length), work.length - 1)
            const target = work.splice(idx, 1)[0]
            if (!target) break
            const chance = clamp(num(cfg.stunChance, 0.3) - num(target.stats.stunResist), 0, 1)
            const stun = num(rng(), 1) < chance
            hitAlly(target, mult, stun)
          }
        }
        continue
      }
      const foes = (actor.side === 'ally' ? enemies : allies).filter(u => u.alive)
      if (!foes.length) break
      const target = foes[Math.min(Math.floor(num(rng(), 0) * foes.length), foes.length - 1)]
      const hit = resolveAttack(actor, target, rng)

      if (hit.dodged) {
        frames.push({
          type: 'attack',
          round,
          floor: 0,
          attacker: actor.uid,
          attackerName: actor.name,
          // 2026-11-04 B15-d：闪避帧也必须带攻击方血量，否则秘境敌人卡读到 undefined
          // 会退成 `max || 1` 显示 1/1 满血，看起来像「闪避后回血」（实际血量没变）。
          attackerMax: actor.stats.maxHealth,
          attackerHp: actor.currentHealth,
          target: target.uid,
          targetName: target.name,
          targetMax: target.stats.maxHealth,
          dodged: true,
          damage: 0,
          hp: target.currentHealth,
          text: `${actor.name} 的攻击被 ${target.name} 闪开了`
        })
        continue
      }

      const damage = hit.damage
      // 2026-11-26（P53 #12 收尾）：**删掉「致命伤留 1 血退出」的保命**。
      // 旧口径让「撤退线 > 0 ⇒ 永不死人」，与原始需求「撤退下限低时一击归零而陨落」冲突，
      // 也让死前预警在撤退线 > 0 时变成误报。现在撤退只在**挨完这一下还活着、且掉到线下**
      // 时才救人；一击打空血 = 倒地（`permadeath` 下真陨落）。
      target.currentHealth = Math.max(target.currentHealth - damage, 0)
      if (target.currentHealth <= 0) {
        target.alive = false
        target.status = permadeath && target.source === 'offspring' ? 'fallen' : 'ko'
        // 记下凶手名字（敌人 unit 的 name 形如「赤炎虎王·第35层」）
        if (actor.side !== 'ally') killerOf.set(target.uid, actor.name)
      }
      if (hit.vampire) {
        const heal = damage * 0.2
        actor.currentHealth = Math.min(actor.stats.maxHealth, actor.currentHealth + heal)
      }
      if (hit.stun && target.alive) target.stunned = true

      frames.push({
        type: 'attack',
        round,
        floor: 0,
        attacker: actor.uid,
        attackerName: actor.name,
        attackerMax: actor.stats.maxHealth,
        target: target.uid,
        targetName: target.name,
        targetMax: target.stats.maxHealth,
        damage,
        crit: hit.crit,
        combo: hit.combo,
        vampire: hit.vampire,
        stun: hit.stun,
        lethal: target.currentHealth <= 0,
        hp: target.currentHealth,
        attackerHp: actor.currentHealth,
        text: `${actor.name} 对 ${target.name} 造成 ${Math.round(damage)} 伤害`
      })

      // 受击后**立刻**判定他自己是否触线：只退他一个人，其余人继续打。
      // ⚠ 必须 `target.alive` —— 已经倒地 / 陨落的人不能再走「退出」分支，
      //   否则陨落会被记成撤退（`deaths` 靠 `!withdrawn` 过滤，见 2026-10-23 那条）。
      if (
        target.alive &&
        retreatEligible(target) &&
        autoRetreatOn &&
        healthPctOf(target) <= num(autoRetreatPct)
      ) {
        if (withdrawAlly(target)) playerWithdrew = true
      }
    }

    // 渡劫回合末：双方仍有存活时 —— 随机劈 1 人（`bolt`）+ 回血丹按阈值自动服（`healPills`）
    if (pattern && enemies.some(u => u.alive) && allies.some(u => u.alive && !u.withdrawn)) {
      const boss = enemies.find(u => u.alive)
      if (num(pattern.bolt?.mult, 0) > 0) {
        const pool = allies.filter(u => u.alive && !u.withdrawn)
        const target = pool[Math.min(Math.floor(num(rng(), 0) * pool.length), pool.length - 1)]
        const damage = tribulationMoveDamageOf(boss, target, pattern.bolt.mult, pattern.lordDamageMult)
        target.currentHealth = Math.max(target.currentHealth - damage, 0)
        if (target.currentHealth <= 0) {
          target.alive = false
          target.status = permadeath && target.source === 'offspring' ? 'fallen' : 'ko'
          killerOf.set(target.uid, boss.name)
        }
        frames.push(tribulationMoveFrameOf({ boss, round, target, damage, move: 'bolt' }))
      }
      if (pattern.healPills) {
        for (const frame of tribulationHealPillsOf({ allies, state: pattern.healPills, round })) frames.push(frame)
      }
    }

    if (!enemies.some(u => u.alive)) {
      outcome = 'victory'
      break
    }
    // 桂冈是带队的人：他自己退出，这趟挑战就结束（2026-10-23 用户拍板）
    if (playerWithdrew) {
      outcome = 'retreated'
      break
    }
    // 「还在场」= 没退出的那些；都倒下了才算没得打。
    // 有人退出过就记撤退（保住了命），全员倒地才算战败。
    const standing = allies.filter(u => !u.withdrawn)
    if (!standing.some(u => u.alive)) {
      outcome = withdrawn.length ? 'retreated' : 'defeat'
      break
    }
  }

  if (outcome === 'ongoing') outcome = autoRetreatOn ? 'retreated' : 'defeat'

  if (outcome === 'victory') frames.push({ type: 'victory', round, text: '本层通过' })
  else if (outcome === 'retreated') frames.push({ type: 'retreat', round, text: '队伍撤退，本次挑战结束' })
  else frames.push({ type: 'defeat', round, text: '队伍战败' })

  // ⚠ 退出的人也是 `alive = false`，但**绝不算陨落** —— 不排掉会把撤退算成阵亡
  const deaths = allies
    .filter(u => !u.alive && !u.withdrawn && u.source === 'offspring' && permadeath)
    .map(u => ({
      uid: u.uid,
      refId: u.refId,
      name: u.name,
      source: u.source,
      /** 亡于谁（B1 讣告用）；没有记录时为 null */
      killerName: killerOf.get(u.uid) || null
    }))

  return { allies, enemies, frames, outcome, rounds: round, deaths, withdrawn }
}

// ---------- Buff ----------

const BUFF_BY_ID = new Map()
// 品质由**池的键**决定（`roguelikeOptions.common/rare/epic`）。
// 存一份带 quality 的副本，UI 反查时不用再猜这个 id 属于哪一档。
for (const [quality, pool] of Object.entries(roguelikeOptions)) {
  for (const option of pool) BUFF_BY_ID.set(option.id, { ...option, quality })
}

/**
 * 反查一个 Buff 的展示信息。
 * `run.buffs` 只存 id（存档友好）；名字 / 描述 / 品质都在这里补。
 * 未知 id 返回 null —— 老档里若有已删除的 Buff，不能让 UI 渲染出空标签。
 */
export const buffInfoOf = id => {
  const option = BUFF_BY_ID.get(id)
  if (!option) return null
  return { id: option.id, name: option.name, description: option.description, quality: option.quality }
}

/** 本轮已获得的 Buff 列表（UI 用）。重复选同一项会返回重复条目，由调用方决定怎么合并 */
export const buffListOf = ids => (ids || []).map(buffInfoOf).filter(Boolean)

const QUALITY_RANK = { common: 1, rare: 2, epic: 3 }

/** 桂冈抢夺词条 → 秘境产出 / 肉鸽 B 级 8 通道（M4 第 10 批，R103） */
export const REALM_BONUS_CHANNELS = Object.freeze({
  spiritual: 'u_realm_spiritual',
  plants: 'u_realm_plants',
  refine: 'u_realm_refine',
  fragment: 'u_realm_fragment',
  chest: 'u_realm_chest',
  firstClear: 'u_realm_first_clear',
  sweep: 'u_realm_sweep',
  rogueQuality: 'u_rogue_quality'
})

/** 从桂冈通道汇总表（`gangTraitRawByChannel`）取秘境 8 条加成；无词条 / 缺省全 0 */
export const realmTraitBonusOf = (rawByChannel = {}) => {
  const ch = rawByChannel || {}
  const out = {}
  for (const [key, id] of Object.entries(REALM_BONUS_CHANNELS)) {
    out[key] = Math.max(Number(ch[id]?.value) || 0, 0)
  }
  return out
}

/** 词条新制 M4 第 10 批（2026-12-24，R103）：秘境产出 / 肉鸽 8 条桂冈通道的缺省值（全 0 = 旧行为逐位不变） */
export const EMPTY_REALM_BONUS = Object.freeze({
  spiritual: 0,
  plants: 0,
  refine: 0,
  fragment: 0,
  chest: 0,
  firstClear: 0,
  sweep: 0,
  rogueQuality: 0
})

/** 归一化秘境词条加成：各通道夹进自身 cap（缺省 / 脏值 → 0，缺省对象全 0） */
export const normalizeRealmBonusOf = (bonus = {}) => {
  const b = bonus || {}
  const pct = key => clamp(num(b[key]), 0, 1)
  return {
    spiritual: pct('spiritual'),
    plants: pct('plants'),
    refine: pct('refine'),
    fragment: pct('fragment'),
    chest: pct('chest'),
    firstClear: pct('firstClear'),
    sweep: pct('sweep'),
    rogueQuality: clamp(num(b.rogueQuality), 0, 0.5)
  }
}

/**
 * 整数数量 ×(1 + bonus) 的无偏取整：整数部分照给、小数部分按 rng 掷一次补 1。
 * `bonus <= 0` 或结果恰为整数时**不掷 rng** —— 无词条 / 缺省时随机序列与旧版逐位一致。
 */
export const scaleRealmCountOf = (count, bonus = 0, rng = Math.random) => {
  const base = Math.max(Math.floor(num(count, 0)), 0)
  const b = clamp(num(bonus), 0, 1)
  if (b <= 0 || base <= 0) return base
  const v = base * (1 + b)
  const whole = Math.floor(v)
  const frac = v - whole
  return frac > 0 ? whole + (num(rng(), 0) < frac ? 1 : 0) : whole
}

export const buffWeightsOf = (floor, qualityBonus = 0) => {
  const f = Math.max(Math.floor(num(floor, 1)), 1)
  const base = f % 10 === 0
    ? { common: 0.5, rare: 0.3, epic: 0.2 }
    : f % 5 === 0
      ? { common: 0.5, rare: 0.35, epic: 0.15 }
      : { common: 0.7, rare: 0.25, epic: 0.05 }
  const bonus = clamp(num(qualityBonus), 0, 0.5)
  if (bonus <= 0) return base
  // 肉鸽品质上移（u_rogue_quality）：稀有 / 史诗 ×(1 + bonus)，普通补足使总和恒 1
  const rare = base.rare * (1 + bonus)
  const epic = base.epic * (1 + bonus)
  return { common: Math.max(1 - rare - epic, 0), rare, epic }
}

const rollQuality = (weights, rng) => {
  const roll = num(rng(), 1)
  let acc = 0
  for (const q of ['common', 'rare', 'epic']) {
    acc += num(weights[q], 0)
    if (roll < acc) return q
  }
  return 'common'
}

/**
 * 3 选 1。返回纯描述对象（不带 effect），方便存进存档。
 * `qualityBonus`（词条 M4 第 10 批）：`u_rogue_quality` 肉鸽品质上移，缺省 0 = 旧权重。
 */
export const pickBuffOptions = (floor, rng = Math.random, qualityBonus = 0) => {
  const weights = buffWeightsOf(floor, qualityBonus)
  const options = []
  let guard = 0
  while (options.length < 3 && guard < 30) {
    guard += 1
    const quality = rollQuality(weights, rng)
    const pool = (roguelikeOptions[quality] || []).filter(o => !options.some(x => x.id === o.id))
    if (!pool.length) continue
    const option = pool[Math.min(Math.floor(num(rng(), 0) * pool.length), pool.length - 1)]
    options.push({
      id: option.id,
      name: option.name,
      description: option.description,
      quality
    })
  }
  return options
}

/** 10 秒不选时的自动选择：史诗 > 稀有 > 普通，同品质取第一个 */
export const autoPickBuff = options => {
  if (!Array.isArray(options) || !options.length) return null
  return [...options].sort((a, b) => QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality])[0]
}

/** 把 buff id 应用到一队单位。每层战斗前重算，避免 buff 跨层叠加错乱 */
export const applyBuffIds = (units, buffIds = []) => {
  for (const unit of units) {
    // 兜底：已经退出本趟的人不能被「满血 + alive = true」复活。
    // 真正的过滤在 runSegment 里（每层先按 run.withdrawn 剔除再进来）。
    if (unit.withdrawn) continue
    for (const id of buffIds) {
      const option = BUFF_BY_ID.get(id)
      if (option && typeof option.effect === 'function') option.effect(unit)
    }
    // ⚠ 2026-11-17 战斗模型批：这里以前会把当前血量补满 —— 现在层间余血，
    //   **不能再补**。倒地的人由 runSegment 的 carry 表挡在场外，段末才复活。
    unit.alive = true
    unit.status = 'alive'
    unit.stunned = false
  }
  return units
}

// ---------- 掉落 ----------

/**
 * 一份空掉落。**导出给 store 用**：一趟挑战会被切成若干 5 层段，
 * 结果面板要显示整趟的累计（`run.lootTotal`），不能只显示最后一段。
 */
export const emptyLoot = () => ({
  spiritual: 0,
  refinementStones: 0,
  /** 灵草退役后改记**灵植**件数（2026-11-08）；旧档 `herbs` 仍按同名读取 */
  plants: 0,
  /** 百艺残页（B11-a2 起；旧字段名 `pillFragments` 已作废） */
  craftFragments: 0,
  /** 本段/本趟拿到的宝匣数量与阶（同难度同阶，取最大值即可） */
  chests: 0,
  chestTier: 0,
  /** 该难度的开箱 pick 加成（P44 #8）：段内 1–4 / 5–8 / 9–10 → +0 / +1 / +2 */
  chestBonusPicks: 0,
  /** 50 层首杀的高一阶宝匣（单独记，因为阶级和普通宝匣不同） */
  bonusChests: 0,
  bonusChestTier: 0,
  fateCharms: 0,
  firstClear: false
})

/** 把 `add` 累进 `target`（原地改 `target` 并返回它）。宝匣阶取两者最高。 */
export const mergeLoot = (target, add) => {
  target.spiritual += num(add.spiritual)
  target.refinementStones += num(add.refinementStones)
  // 老档的 run.result.loot 可能还是 `herbs`（灵草时代）—— 读的时候兜一下
  target.plants += num(add.plants ?? add.herbs)
  target.craftFragments += num(add.craftFragments)
  target.chests += num(add.chests)
  target.chestTier = Math.max(num(target.chestTier), num(add.chestTier))
  // 加成跟阶走：同一趟里两者都由难度决定，取最大值与 `chestTier` 同规则
  target.chestBonusPicks = Math.max(num(target.chestBonusPicks), num(add.chestBonusPicks))
  target.bonusChests += num(add.bonusChests)
  target.bonusChestTier = Math.max(num(target.bonusChestTier), num(add.bonusChestTier))
  target.fateCharms += num(add.fateCharms)
  target.firstClear = target.firstClear || !!add.firstClear
  return target
}

/**
 * 单层基础掉落。**首破奖励只在 firstClear 时加一次**。
 * 扫荡/重复挑战调用时不传 firstClear。
 *
 * @param options.difficulty 决定宝匣阶；缺省按难度 1（一阶）
 */
export const rollFloorLoot = (
  floor,
  { kind = 'normal', firstClear = false, difficulty = 1, bonus = EMPTY_REALM_BONUS } = {},
  rng = Math.random,
  tuning = TUNING
) => {
  const b = normalizeRealmBonusOf(bonus)
  const f = Math.max(Math.floor(num(floor, 1)), 1)
  const mult = kind === 'bigBoss' ? 3 : kind === 'boss' ? 2 : 1
  const divisor = Math.max(num(tuning.rewards.spiritualDivisor, 9), 1)
  const loot = emptyLoot()
  const baseSpiritual = Math.round(
    ((num(tuning.rewards.spiritualBase) + f * num(tuning.rewards.spiritualPerFloor)) * mult) /
      divisor
  )
  // `u_realm_spiritual` 秘境灵石：只乘常规层产出，不碰首破那笔（首破归 `u_realm_first_clear`）
  loot.spiritual = Math.round(baseSpiritual * (1 + b.spiritual))
  if (kind !== 'normal') {
    loot.refinementStones += scaleRealmCountOf(num(tuning.rewards.bossRefinement), b.refine, rng)
    loot.chests += scaleRealmCountOf(Math.max(num(tuning.chest.perBossFloor, 1), 0), b.chest, rng)
    loot.chestTier = chestTierOfDifficulty(difficulty)
    // P44 #8：段内位次 1–4 / 5–8 / 9–10 → +0 / +1 / +2（换阶重置）
    loot.chestBonusPicks = chestBonusPicksOf(difficulty, tuning)
  }
  if (num(rng(), 1) < num(tuning.rewards.herbChance)) {
    const rolled = 1 + Math.floor(num(rng(), 0) * Math.max(num(tuning.rewards.herbMax, 1), 1))
    loot.plants += scaleRealmCountOf(rolled, b.plants, rng)
  }
  // `u_realm_fragment` 秘境残页：抬掉率（cap +100% → 翻倍，封顶 1）
  const fragmentChance = clamp(num(tuning.rewards.fragmentChance, 0) * (1 + b.fragment), 0, 1)
  if (num(rng(), 1) < fragmentChance) loot.craftFragments += 1
  if (firstClear) {
    // 首破灵石随难度与层数递增：难度 1 第 5 层 = 220、难度 5 第 50 层 = 2,000
    const clearDifficulty = Math.max(Math.floor(num(difficulty, 1)), 1)
    const floorSpan = Math.max(num(tuning.floorsPerDifficulty, 50), 1)
    const clearSpiritual = Math.round(
      num(tuning.rewards.firstClearSpiritual) * clearDifficulty * (1 + f / floorSpan)
    )
    loot.spiritual += Math.round(clearSpiritual * (1 + b.firstClear))
    loot.refinementStones += scaleRealmCountOf(num(tuning.rewards.firstClearRefinement), b.firstClear, rng)
    loot.plants += scaleRealmCountOf(num(tuning.rewards.firstClearHerbs), b.firstClear, rng)
    loot.firstClear = true
  }
  return loot
}

/**
 * 扫荡：1..cap 的基础掉落之和，**永远不含首破、不含 50 层首杀**。
 * 宝匣按每个 Boss 层 1 个结算。
 *
 * @param bonus 词条 M4 第 10 批：`u_realm_*` 常规产出逐层同口径，另 `sweep`（扫荡收益）
 *              在合计后再乘一次（仅扫荡通道，与逐层通道独立叠加）；缺省全 0 = 旧行为。
 */
export const sweepLoot = (
  cap,
  rng = Math.random,
  tuning = TUNING,
  difficulty = 1,
  bonus = EMPTY_REALM_BONUS
) => {
  const b = normalizeRealmBonusOf(bonus)
  const limit = Math.max(Math.floor(num(cap, 0)), 0)
  const loot = emptyLoot()
  for (let floor = 1; floor <= limit; floor += 1) {
    mergeLoot(
      loot,
      rollFloorLoot(floor, { kind: floorKind(floor), firstClear: false, difficulty, bonus: b }, rng, tuning)
    )
  }
  if (b.sweep > 0) {
    loot.spiritual = Math.round(loot.spiritual * (1 + b.sweep))
    loot.refinementStones = scaleRealmCountOf(loot.refinementStones, b.sweep, rng)
    loot.plants = scaleRealmCountOf(loot.plants, b.sweep, rng)
    loot.craftFragments = scaleRealmCountOf(loot.craftFragments, b.sweep, rng)
    loot.chests = scaleRealmCountOf(loot.chests, b.sweep, rng)
  }
  return loot
}

// ---------- 一段挑战 ----------

/**
 * 同步预演：从 `run.floor` 开始打到下一个 Buff 门（每 5 层）或挑战结束。
 *
 * **层间余血（2026-11-17 战斗模型批）**：段内（≤5 层）血量由本函数内存携带
 * （`carry` 表，按 uid），**不写存档** —— Buff 门就是段边界，下一段 store 会
 * 用 `buildSecretRealmParty` 重建满血队，天然「Buff 门回满」。
 * 倒地（ko）的人到段末才复活，与飞鹰门「ko 的人后续层不上」同口径。
 *
 * @param run             { floor, buffs, autoRetreatPct, permadeath, highestFloorReached, withdrawn }
 * @param partyBase       已构建好的队伍模板（每层 clone；当前血量由 `carry` 覆盖）
 * @param bossFirstClears 持久化的首破账本（只读，返回新对象）
 * @param consumables     消耗品库存视图（`normalizeConsumableStockOf` 的四组：
 *                        potion / talisman / array / **heal**）。
 *                        **本函数只读一次并就地扣 `remaining`**；实扣由 store 按 `consumed` 落账
 * @param rng             注入的随机源
 * @returns {{ run, frames, pendingBuff, loot, deaths, firstClears, consumed, result }}
 */
export const runSegment = (
  {
    run,
    partyBase = [],
    bossFirstClears = {},
    rng = Math.random,
    tuning = TUNING,
    consumables = null,
    /** 词条新制 M4 第 2 批：回血丹触发线（缺省 = HEAL_PILL_TUNING.thresholdPct，见 `healPillThresholdOf`） */
    healPillThresholdPct = HEAL_PILL_TUNING.thresholdPct,
    /** 词条新制 M4 第 10 批：秘境产出 / 肉鸽 8 条（`EMPTY_REALM_BONUS`，缺省全 0 = 旧行为） */
    bonus = EMPTY_REALM_BONUS,
    /** 词条新制 M4 第 10 批 B：秘境消耗品 4 条（丹药 / 符箓 / 阵法效果 + 回血丹回复量，缺省全 0 = 旧行为） */
    consumableBonus = EMPTY_CONSUMABLE_BONUS
  } = {}
) => {
  const realmBonus = normalizeRealmBonusOf(bonus)
  const conBonus = normalizeConsumableBonusOf(consumableBonus)
  let floor = Math.max(Math.floor(num(run?.floor, 1)), 1)
  let highest = Math.max(num(run?.highestFloorReached, floor - 1), floor - 1)
  const frames = []
  const loot = emptyLoot()
  const deaths = []
  const firstClears = { ...(bossFirstClears || {}) }
  const buffs = [...(run?.buffs || [])]
  const autoRetreatPct = num(run?.autoRetreatPct, tuning.autoRetreatDefaultPct)
  const permadeath = !!run?.permadeath
  const difficulty = Math.max(Math.floor(num(run?.difficulty, 1)), 1)
  /**
   * 剧情战（批次 22-B，2026-12-25）：`run.mode === 'story'` = 一次性 BOSS 战，只打
   * `run.floor` 这一层。胜利后直接收尾 —— **不滚掉落、不记首破、不判 50 层、不进 Buff 门**，
   * 灵地解锁交给 store 的 `finishStorySecretRealmRun`。常规 run 没有 `mode` 字段，行为不变。
   */
  const storyMode = run?.mode === 'story'
  const lastFloor = Math.max(num(tuning.floorsPerDifficulty, 50), 1)
  /** 50 层首杀（每难度一次）：本难度此前已经拿过就置 true */
  let finalBossFirstKill = !!run?.finalBossFirstKill
  /**
   * 本趟已经自己退出的人（uid）。2026-10-23：撤退从「整队回家」改成「谁触线谁走」，
   * 所以牌桌上要一直记着这份名单 —— 否则下一层 `applyBuffIds` 会把满血 + alive 重新给他。
   */
  const withdrawnSet = new Set((Array.isArray(run?.withdrawn) ? run.withdrawn : []).map(String))
  const withdrawnInfo = new Map()

  /**
   * 消耗品状态跨层 / 跨段持久：段与段之间 `runSegment` 是新调用，
   * 阵法的「已部署」和丹药的「本段已结算」必须跟着 `run` 走，否则每段都会重吃一次。
   */
  const consumableState = {
    potionSegment: num(run?.potionSegment, 0),
    potionEffect: run?.potionEffect || null,
    arrayId: run?.arrayId || null,
    arrayEffect: run?.arrayEffect || null
  }
  const consumableStock = normalizeConsumableStockOf(consumables || {})
  /**
   * 段内余血表（2026-11-17）：`uid → { currentHealth, alive }`。
   * 只在**这一段**有效；段末（Buff 门）直接丢掉，下一段满血重建。
   */
  const carry = new Map()
  /** 本段实扣（按 itemId 合并；store 用 `takeUnits` 落账） */
  const consumedMap = new Map()
  const noteConsumed = entries => {
    for (const entry of entries || []) {
      const at = consumedMap.get(entry.itemId)
      if (at) at.count += entry.count
      else consumedMap.set(entry.itemId, { ...entry })
    }
  }

  let guard = 0
  while (guard < num(tuning.maxFloorsPerSegment, 50)) {
    guard += 1
    // 本层能上场的：没退出本趟 + 没在本段前几层倒地（倒地到段末才复活）
    const inPlay = partyBase.filter(u => {
      const uid = String(u.uid)
      if (withdrawnSet.has(uid)) return false
      const state = carry.get(uid)
      return !(state && state.alive === false)
    })
    if (!inPlay.length) {
      // 脏档兜底：一个能上场的人都没有了，按撤退收尾
      return {
        run: {
          ...run,
          floor,
          buffs,
          highestFloorReached: highest,
          status: 'finished',
          finalBossFirstKill,
          withdrawn: [...withdrawnSet],
          ...consumableState
        },
        frames,
        pendingBuff: null,
        loot,
        deaths,
        firstClears,
        consumed: [...consumedMap.values()],
        result: {
          outcome: 'retreated',
          floor,
          rounds: 0,
          deaths,
          loot,
          retreated: true,
          withdrawn: [...withdrawnInfo.values()]
        }
      }
    }
    // 消耗品在本层真的开打时才结算（全员退出那条 return 在它之前，不白扣）
    const settled = settleConsumablesOf({
      state: consumableState,
      stock: consumableStock,
      floor,
      consumableBonus: conBonus
    })
    Object.assign(consumableState, settled.state)
    noteConsumed(settled.spent)
    // 顺序：先按余血表继承血量 → buff → 消耗品 → 回血丹（每层自动服）
    // （以前这里结尾会无条件补满血；2026-11-17 起删除 —— 那会让层间余血失效）
    const carried = inPlay.map(base => {
      const unit = cloneUnit(base)
      const state = carry.get(String(unit.uid))
      if (state) unit.currentHealth = Math.min(unit.stats.maxHealth, Math.max(num(state.currentHealth), 1))
      return unit
    })
    const allies = applyConsumableEffectsOf(applyBuffIds(carried, buffs), settled.effects)
    noteConsumed(consumeHealPillsOf(allies, consumableStock, { thresholdPct: healPillThresholdPct, ratioBonus: conBonus.heal }))
    const enemy = applyEnemyConsumableEffectsOf(
      buildEnemy(floor, { difficulty, rng, tuning }),
      settled.effects
    )
    const battle = simulateBattle(
      {
        allies,
        enemies: [enemy],
        autoRetreatPct,
        permadeath,
        maxRounds: tuning.maxRoundsPerBattle
      },
      rng
    )
    frames.push(...battle.frames.map(frame => ({ ...frame, floor })))
    deaths.push(...battle.deaths)
    for (const unit of battle.withdrawn || []) {
      withdrawnSet.add(String(unit.uid))
      withdrawnInfo.set(String(unit.uid), unit)
    }
    // 余血写回本段牌桌：倒地的人本段不再上场（撤退的由 withdrawnSet 另管）
    for (const unit of battle.allies || []) {
      carry.set(String(unit.uid), {
        currentHealth: num(unit.currentHealth),
        alive: unit.alive && !unit.withdrawn
      })
    }

    if (battle.outcome !== 'victory') {
      return {
        run: {
          ...run,
          floor,
          buffs,
          highestFloorReached: highest,
          status: 'finished',
          finalBossFirstKill,
          withdrawn: [...withdrawnSet],
          ...consumableState
        },
        frames,
        pendingBuff: null,
        loot,
        deaths,
        firstClears,
        consumed: [...consumedMap.values()],
        result: {
          outcome: battle.outcome,
          floor,
          rounds: battle.rounds,
          deaths,
          loot,
          retreated: battle.outcome === 'retreated',
          withdrawn: [...withdrawnInfo.values()],
          // 剧情战：把实产 BOSS 名带回给 UI（常规 run 不加，保持结果形状不变）
          ...(storyMode ? { enemyName: enemy?.name || '' } : {})
        }
      }
    }

    // 剧情战胜利：单一层打完即止。不滚掉落、不记首破、不判 50 层、不进 Buff 门。
    if (storyMode) {
      return {
        run: {
          ...run,
          floor,
          buffs,
          highestFloorReached: Math.max(highest, floor),
          status: 'finished',
          finalBossFirstKill,
          withdrawn: [...withdrawnSet],
          ...consumableState
        },
        frames,
        pendingBuff: null,
        loot,
        deaths,
        firstClears,
        consumed: [...consumedMap.values()],
        result: {
          outcome: 'victory',
          floor,
          rounds: battle.rounds,
          deaths,
          loot,
          retreated: false,
          withdrawn: [...withdrawnInfo.values()],
          enemyName: enemy?.name || '',
          storyCleared: true
        }
      }
    }

    const kind = floorKind(floor)
    const firstClear = kind !== 'normal' && !firstClears[String(floor)]
    mergeLoot(loot, rollFloorLoot(floor, { kind, firstClear, difficulty, bonus: realmBonus }, rng, tuning))
    if (firstClear) firstClears[String(floor)] = true
    highest = Math.max(highest, floor)

    // 50 层首杀（每个难度一次）：高一阶宝匣（封顶五阶）+ 洗命符 ×1。
    // 扫荡与重复爬塔不再给 —— 只有「本难度此前没拿过」的挑战才会走到这里。
    if (kind === 'bigBoss' && !finalBossFirstKill) {
      finalBossFirstKill = true
      loot.bonusChests += 1
      loot.bonusChestTier = Math.min(
        chestTierOfDifficulty(difficulty) + num(tuning.chest.finalBossBonusTier, 1),
        num(tuning.chest.maxTier, 5)
      )
      loot.fateCharms += num(tuning.chest.finalBossFateCharms, 1)
    }

    // 打穿本难度 50 层：挑战结束（解锁下一难度由 store 处理）
    if (floor >= lastFloor) {
      return {
        run: {
          ...run,
          floor: lastFloor,
          buffs,
          highestFloorReached: highest,
          status: 'finished',
          finalBossFirstKill,
          withdrawn: [...withdrawnSet],
          ...consumableState
        },
        frames,
        pendingBuff: null,
        loot,
        deaths,
        firstClears,
        consumed: [...consumedMap.values()],
        result: {
          outcome: 'victory',
          floor: lastFloor,
          rounds: battle.rounds,
          deaths,
          loot,
          retreated: false,
          clearedDifficulty: true,
          withdrawn: [...withdrawnInfo.values()]
        }
      }
    }

    if (floor % num(tuning.buffEveryFloors, 5) === 0) {
      return {
        run: {
          ...run,
          floor: floor + 1,
          buffs,
          highestFloorReached: highest,
          status: 'buff',
          finalBossFirstKill,
          withdrawn: [...withdrawnSet],
          ...consumableState
        },
        frames,
        pendingBuff: { options: pickBuffOptions(floor, rng, realmBonus.rogueQuality) },
        loot,
        deaths,
        firstClears,
        consumed: [...consumedMap.values()],
        result: null
      }
    }
    floor += 1
  }

  // 安全阀：正常不会走到这里（每 5 层必然停在 Buff 门）
  return {
    run: {
      ...run,
      floor,
      buffs,
      highestFloorReached: highest,
      status: 'fighting',
      finalBossFirstKill,
      withdrawn: [...withdrawnSet],
      ...consumableState
    },
    frames,
    pendingBuff: null,
    loot,
    deaths,
    firstClears,
    consumed: [...consumedMap.values()],
    result: null
  }
}

// ---------- 英烈祠 ----------

export const shrineBonuses = count => {
  const n = Math.max(Math.floor(num(count, 0)), 0)
  return {
    cultivationBonus: Math.min(n * num(TUNING.shrine.cultivationPerMartyr), num(TUNING.shrine.cultivationCap)),
    rootChanceBonus: Math.min(n * num(TUNING.shrine.rootPerMartyr), num(TUNING.shrine.rootCap))
  }
}
