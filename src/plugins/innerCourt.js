// 内宅 / 多子多福的**数值唯一真源**与全部判定纯函数（模块二）
//
//   怀孕概率 = (基础 10% × 母方位阶怀孕系数 + 好感/10（上限 +10%）) × 0.6 − 自动 5%
//              （2026-10-18：无疲劳惩罚、无保底）
//   灵根概率 = 基础 10% × 母方位阶灵根系数 × 父方身份系数     （上限 100%）
//   有灵根后 → 先抽灵根数量（5/4/3/2/1 = 60/15/10/12/3%），品质由数量派生（P15.5(c)）
//   子嗣加成 = Σ 灵根系数 × 本命契合系数 × 词条系数           （按大境界软上限，§9.1）
//   子嗣成长 = 仙凡双轨，按游戏天推进；成年 = 18 仙龄岁      （§7.1，P14）
//
// 全部是纯函数：不碰 store、不读全局、**随机性走注入的 rng 参数**。
// 注入 rng 是本文件唯一的风格偏离（现有代码一律直调 Math.random）——
// 代价是每个调用点都要多传一个参数，收益是整个抽卡层变得可断言：
// scripts/verify-harmony.mjs 用常量 rng 就能把概率边界钉死。
//
// 带 .js 后缀是刻意的：本文件被 verify 脚本用 node 直接加载，
// 而 node 的 ESM 解析器不接受省略扩展名的相对路径（vite 两者都接受）。

import {
  TRAIT_POOL,
  MORTAL_TRAIT_POOL,
  SPECIALTY_POOL,
  SPECIALTY_GROUPS,
  SPECIALTY_TYPE_ALIAS,
  ART_KINDS,
  RANK_NAMES,
  SURNAMES,
  WIFE_GIVEN_NAMES,
  ORIGINAL_WIFE_NAMES,
  GENERATION_CHARS,
  GENERATION_TABOO_SURNAMES,
  SINGLE_NAME_CHARS,
  SPECIAL_NAMES,
  OFFSPRING_STAGES,
  CULTIVATOR_SPOUSE_SURNAMES,
  CULTIVATOR_SPOUSE_NAMES,
  newWife
} from './innerCourtData.js'
// 玩家本命与灵气集合的真源在 harmony.js（它已 import cultivationData.js）
import { artCoverage } from './harmony.js'
// B14-c #7 传功阁：子嗣学功法要按 id 取功法整本（tier / quality / elements）
import { QI_ART_MAP } from './cultivationData.js'
// 气运轮盘（2026-11-24）：离线索引要维护「出生成就」计数器（块内 O(1) 判定）
import { buildBirthCountersOf, absorbBirthCountersOf } from './offspringAchievements.js'
// 词条 v2（2026-12-23）：新出生子嗣换新制（一级 + 二级包），旧 `rollTraitList` 留给老档/断言
import {
  rollTraitPackageV2,
  effectiveTraitBonusOf,
  summarizeChildTraitSetOf,
  usefulEntryOf,
  usefulJobEntryOf,
  expectedJobSecondaryCountOf
} from './traitRoll.js'
// P17：子嗣本命从统一物品池抽（四池底材快照，同系列不重复、灵气可重复；
// 灵根 = 本命 fateElement 去重集合，3 件木系本命 = 单木灵根）
import { rollFateSet, fatesFromRoots, clampFateTiers, fateDefOf, fateIdOf } from './items.js'
// 子嗣升级所需 = 桂冈同层修为上限（2026-10-27，曲线同源）
import { getRealmName, realmTierOf, baseExpOf, powerLevelOf } from './realm.js'
// 子嗣配给同参按三层标签算（2026-10-28 B7）
import { companionHarmonyOf } from './tagHarmony.js'

/** 调参集中在这里，改数值只动这一处 */
export const TUNING = {
  /**
   * 位阶表。`promote` = **从本位阶升到下一阶**的条件（等价于设计 §2.1 里
   * 「晋升条件」那一列 —— 那一列写的正是「升到本位阶的条件」，两者差一级）。
   *
   * 本批只有 P1-P6 可达（P7+ 是女修段，女修还没有获取途径），
   * 但系数表要完整，否则 UI 读到 P9 会显示空白。
   */
  ranks: {
    1: { pregCoef: 1.0, rootCoef: 0.5, promote: { kind: 'interactions', n: 10 } },
    2: { pregCoef: 1.0, rootCoef: 0.5, promote: { kind: 'firstNight' } },
    3: { pregCoef: 1.0, rootCoef: 0.7, promote: { kind: 'pregnancies', n: 1 } },
    4: { pregCoef: 1.0, rootCoef: 0.8, promote: { kind: 'rootChildren', n: 1 } },
    5: { pregCoef: 1.0, rootCoef: 0.9, promote: { kind: 'topChildren', n: 1 } },
    6: { pregCoef: 1.0, rootCoef: 1.0, promote: null }, // 凡女天花板
    7: { pregCoef: 0.9, rootCoef: 1.2, promote: null },
    8: { pregCoef: 0.8, rootCoef: 1.5, promote: null },
    9: { pregCoef: 0.5, rootCoef: 2.0, promote: null },
    10: { pregCoef: 0.4, rootCoef: 2.5, promote: null },
    11: { pregCoef: 0.3, rootCoef: 3.0, promote: null },
    12: { pregCoef: 0.25, rootCoef: 3.5, promote: null },
    13: { pregCoef: 0.2, rootCoef: 4.0, promote: null }
  },
  /** 本批封顶。P7+ 的 promote 全是 null，所以就算位阶被塞到 7 也不会乱升 */
  rankReachableMax: 6,

  /**
   * **侍妾月饷**（2026-11-14 B6 落地；真源《模块六》§五 · 《模块二》§2.1 · 真值表 §5.3）。
   *
   * ⚠ **本表是月饷数值的唯一代码真源** —— 断言脚本读它，**不要往 verify 里抄一份**。
   *
   * 单位按设计分两层（2026-11-14 用户拍板「各层各付」）：
   *   · P1~P6 `unit: 'secular'` → 扣 `currency.secular`（大子）；
   *   · P7~P9 `unit: 'spiritual'` → 扣 `currency.spiritual`（**按一阶记账**）；
   *   · P10+ `familyAccount: false` → **不进家族账**，既不付款也不进欠俸计算。
   * 欠俸判定**只看本层余额**，不做自动兑换（兑换仍是手动、带价差）。
   *
   * `firstMonth` 只对 P1 有意义：原文锚点「首月 8 大子、之后 12 大子」。
   * 落地口径 = **按领取次数**（`wife.stipendMonthsPaid === 0` 时给首月价），
   * 妻子对象没有入府时间，老档在 `normalizeWifeOnLoad` 里补成「已领过」。
   *
   * P10 起的一/二阶换算：1 二阶 = 100 一阶；P3 原文「50 大子 + 衣物」的衣物未实现。
   */
  stipend: {
    byRank: {
      1: { unit: 'secular', amount: 12, firstMonth: 8 },
      2: { unit: 'secular', amount: 24 },
      3: { unit: 'secular', amount: 50 },
      4: { unit: 'secular', amount: 100 },
      5: { unit: 'secular', amount: 300 },
      6: { unit: 'secular', amount: 1000 },
      7: { unit: 'spiritual', amount: 4 },
      8: { unit: 'spiritual', amount: 10 },
      9: { unit: 'spiritual', amount: 30 },
      10: { unit: 'spiritual', amount: 100, familyAccount: false },
      11: { unit: 'spiritual', amount: 500, familyAccount: false },
      12: { unit: 'spiritual', amount: 5000, familyAccount: false },
      13: { unit: 'spiritual', amount: 50000, familyAccount: false }
    },
    /**
     * 欠俸惩罚：没能领到月饷的侍妾，**自动留宿挑人时排序分 ×0.5**（不清零）。
     * 2026-11-14 用户拍板「打分 ×0.5」—— 比「排到最后」软，补钱后下月立即恢复。
     */
    debtWeight: 0.5
  },

  /**
   * 父方（生父）身份系数。**键直接对齐 realm.js 境界对象的 tier 字段**
   * （练气 1-10 / 筑基 11-20 / 金丹 21-30），所以不需要另建映射表。
   *
   * ⚠ 这里修正了设计 §6.1 的自相矛盾：系数表写「练气 2.0」，紧跟着的
   *   「桂冈的子嗣灵根概率」表却直接用 ×4。**以本表为准**（随玩家境界）。
   */
  fatherCoef: { mortal: 1.0, qi: 2.0, foundation: 3.0, core: 4.0 },

  pregnancy: {
    /**
     * ⚠ **2026-11-12 起受孕率统一走 `TUNING.breeding.naturalChance`**（凡人 30%/次）。
     *   `baseChance` / `chanceScale` / `affinityScale` / `affinityCap` / `autoPenalty`
     *   已全部删除：**好感、手动/自动、奖励期都不再影响受孕率**。
     *   奖励期的唯一效果 = **孕期 90 / 产后 10**（见下方 `rewardDays`）。
     */
    /**
     * 自动模式的体力预留 / UI 低体力提示线。
     *
     * ⚠ 2026-12-02 定稿为 **0（无保底）**：《数值约束总表 v0.2》§1.6 的
     *   20 体力 / 1 小时 / 无保底。互动成本 15→20、0.5h→1h 那批已返工，
     *   这里不再是「留 30 不用」的节奏阀；体力剩多少就排多少（上限 12 槽）。
     *   **别再改回 30** —— 那会让「共享体力池」名不副实。
     */
    fatigueThreshold: 0,
    // 怀孕保底（pityLimit）已于 2026-10-17 拍板废除，2026-10-18 落地删除。
    // 自动模式 −5%（autoPenalty）已于 2026-11-12 随「受孕率脱钩」一起删除。
    /**
     * **自然模型**（2026-11-09 B17-a 定稿，2026-11-10 落地）：孕期 **280 天**、产后 **30 天**。
     *
     * ⚠ **2026-11-12 改口径**：受孕率抬到凡人 30%/次之后，「奖励期」**不再抬受孕率**，
     *   只保留**孕期压缩**（前 5 个灵根子嗣 90 / 10）—— 否则开局头胎要等 280 天
     *   = 练气 1:1 下 7.5 现实小时。
     *
     * ⚠ **前 5 个灵根子嗣走奖励期**（`rewardDays` / `rewardRecoveryDays` = 90 / 10）——
     *   第 6 个灵根子嗣出生后，**新怀孕**切自然模型；在孕的胎按 `pregnancyDays` 锁定不受影响。
     * ⚠ 老档（90 天口径时代）在孕的胎没有 `pregnancyDays` 时按 `legacyLockDays` 锁定，
     *   **不要拿 `days`（280）去套老档** —— 那会把 90 天的孕直接拉长到 280 天。
     */
    /**
     * 新档孕妇按 `daysRange` 随机锁定天数（250–310，B17-a）。
     * `days` 是自然模型的**基准值**（也是奖励期之外的归一化基准）。
     */
    days: 280,
    daysRange: [250, 310],
    recoveryDays: 30,
    /** 系统奖励期（前 5 个灵根子嗣）：孕期 / 产后压缩到 90 / 10 天 */
    rewardDays: 90,
    rewardRecoveryDays: 10,
    /** 旧档口径：受孕 + 270 天 / 产后 + 30 天。读档归一化用它们做等比折算 */
    legacyDays: 270,
    legacyRecoveryDays: 30,
    /** 90 天口径时代的老档没有 `pregnancyDays`：按 90 天锁定，不改成 280 */
    legacyLockDays: 90
  },

  /**
   * 经期（2026-10-19）—— **2026-10-29 P55-a 起取消，字段只留作老档兼容**。
   *
   * 取消理由（《时间刻度修订方案》§4.5）：P55-b 之后筑基期 1 游戏天 = 4 现实秒，
   * 28~35 天的周期折合 2 分钟，等于噪声。判定只看受孕率曲线（35 岁衰减、50 岁归零）。
   *
   * ⚠ **不要再把 `cycle` 接回任何判定**：`advanceInnerCourtDay` / `interactEvening`
   *   都不再读它。`rollWifeCycle` / `wifeCycleStateOf` 保留只为老档字段形状不报错。
   */
  cycle: {
    periodRange: [3, 7],
    cycleRange: [28, 35]
  },

  /**
   * 妻妾生命周期（2026-10-19）。
   *
   * **365 游戏天 = 1 仙龄岁（练气期 1:1）**；凡女 80 岁老死。
   * 老死移出内宅（`status: 'passed_away'`），但**不删数组**——家族树要读。
   *
   * ⚠ **受孕窗口 2026-11-09 B17-a 起按寿元等比**，不再写死在 `lifecycle`：
   *   起点 16 岁、终点 = 16 + 寿元 × q、衰减起点 = 终点 × 0.7。
   *   真源 `TUNING.breeding.fertilityQ / fertilityStartAge / fertilityDeclineRatio`
   *   与 `fertilityWindowOf` —— 凡人 16–50（衰减起 35），与旧值等价。
   *
   * ⚠ **2026-10-29 P55-a 改写**：P54 的「全局 3×（45 天/岁）」作废，改成
   *   《时间刻度修订方案》的**双层时间**：练气期 1:1（365 天/岁），筑基后靠
   *   P55-b 的 24× 钟速压缩现实时长。所以**规则层只有一个刻度 365**，
   *   「仙师老得慢」改由 B1 的境界寿元表表达，不再用双重刻度模拟。
   *   **仙凡同龄是预期行为，不是 bug。**
   *
   * ⚠ 改刻度必须同批改三处，否则规则会自相矛盾：
   *   ① `growth.daysPerAge` + `growth.boundaries`（子嗣成长）；
   *   ② `lifecycle.daysPerYear` / `cultivatorDaysPerYear`（妻妾年龄）；
   *   ③ `persistence.migrateAgeScale`（老档 `birthTime` 重锚，保持当前仙龄不倒退）。
   *   孕期 2026-11-10 起回到自然模型（280 / 30，奖励期 90 / 10），见 `pregnancy`。
   */
  lifecycle: {
    daysPerYear: 365,
    mortalLifespan: 80,
    ageRange: [16, 22],
    stageNames: [
      { key: 'maiden', name: '少女', toAge: 30 },
      { key: 'matron', name: '妇人', toAge: 50 },
      { key: 'elder', name: '老妇', toAge: 80 }
    ],
    /**
     * 女修妻妾另算（2026-10-20 用户拍板）。
     *
     * P1–P8 仍是凡女轨：寿元 80。
     * P9 及以上是女修（设计 §2.1：P9 练气起点 / P10 筑基 / P11+ 金丹），
     * 寿元按境界 120 / 200 / 500。
     *
     * ⚠ 2026-10-29 P55-a：**刻度拉平**，女修不再是 70 天/岁，与凡人同为 365。
     *   「仙师老得慢」这件事改由寿元表表达（`cultivatorLifespan`），
     *   两套刻度同时存在会让「仙龄」这个词自相矛盾。
     *
     * 目前还没有女修侍妾的获取途径，这条规则先把地基铺好；
     * `lifespanYears` 存档字段会被读档归一化同步成对应的值。
     */
    cultivatorFromRank: 9,
    cultivatorDaysPerYear: 365,
    cultivatorLifespan: { 9: 120, 10: 200, 11: 500 },

    /**
     * **子嗣寿元（B1，2026-10-30 落地）** —— 《模块二》§15.5。
     *
     * 按**当前境界实时同步**（不是出生时锁定）：升级即延长，与「侍妾寿元跟境界走」同一条规则。
     * 分档看 `realm.js` 的 `tierOf`：`1~10` 练气 / `11~20` 筑基 / `21~30` 金丹；
     * 无灵根与「有灵根但还没启灵（realmLevel 0）」都走凡人档。
     *
     * ⚠ **存量会成批寿终**：本批落地前存档里已经堆了越过寿元的子嗣（此前没有判定），
     *   第一次读档会一次性判死整批。这是**预期行为**，不是 bug。
     */
    offspringLifespan: { mortal: 80, qi: 120, foundation: 200, core: 500 },
    /**
     * 寿元随机 **±5%**（P59 #3，2026-10-30 定稿）：
     * `offset = FNV-1a(id + name) → [-5%, +5%]`，**一辈子固定**（刷新/读档不变）。
     * 妻妾与子嗣同规则；寿元实时派生，`lifespanYears` 存档字段只留作老档兼容。
     */
    lifespanJitter: 0.05,
    /** 寿元**预告**线：到这个比例就红点 + 流水一行（《模块二》§15.5.2） */
    lifespanWarnRatio: 0.9
  },

  /** 晚间互动（设计 §5.1「进入晚间（游戏时间 20:00）」） */
  night: {
    /** 一天里的第几小时算「晚间」。**只给旧自动模式用**（dayLoop 接管后是空操作） */
    eveningHour: 20,
    /** 晚间槽位上限：18:00 → 06:00 共 12 小时，互动 1h/次 ⇒ 最多 12 位 */
    slots: 12,
    /** 流水账保留条数。1 游戏天 = 24 现实秒，50 条约等于 20 分钟历史 */
    logLimit: 50
  },

  /**
   * 体力（《桂冈的一天 + 体力体力系统》§1.2 /《睡觉恢复》）。
   *
   * ⚠ **这个字段过去叫「精力」** —— 内宅专用的「一晚能宠几次」的节流阀，每游戏天自动回满。
   *   自「桂冈的一天」起它升级成**全局体力**：白天所有活动（巡视 / 练功 / 炼体）
   *   与晚上的互动都花它，恢复改由**睡觉**驱动（上限/4 每小时，4 小时回满），
   *   **不再每天自动回满**。
   *
   * 字段名与存档结构**刻意不动**（`energy.spentToday` 原样保留），避免存档迁移 ——
   * 只改中文标签与上限公式。新的「精力」（百艺的脑力）是**另一条资源**，
   * 放在 `dayLoop.focus`，**不要**复用这个字段（同一个键两套含义最容易出鬼）。
   */
  energy: {
    base: 145,
    /** 2026-12-02 定稿：15 → 20（1h/次、无保底，见《数值约束总表 v0.2》§1.6） */
    perInteraction: 20,
    /** 睡觉每小时恢复 上限/4 —— 4 小时回满（《睡觉恢复》§一） */
    sleepRestoreDivisor: 4,
    /** 设计 §4.1 的「每 5 名子嗣 +1」「P4+ 每位 +1」本批不做（没有消费口） */
    fromOffspring: 0,
    fromWives: 0
  },

  /**
   * 子嗣性别与命名（P12.6，2026-10-18）。
   *
   * `maleChance` 只作用于**出生那一刻**，不随母方位阶/父方境界变化。
   * 第一代子嗣男女都算「子孙」（Y 染规则：女儿本人的下一代才被排除），
   * 所以这里暂不影响修炼加成。
   */
  offspring: {
    maleChance: 0.5,
    /**
     * @deprecated 2026-11-08 起命名改为「姓 + 千字文辈分字 + 单字名」，
     *   掌门路彩蛋名池**保留数据、不再抽取**（《模块二》§7.5）。字段留着只为老档形状不变。
     */
    easterEggRate: 0.2,
    /** 单字名连续撞名多少次后走序号兜底 */
    nameAttempts: 60
  },

  draw: {
    baseRootChance: 0.1,
    /** 每 20 抽（= 每 20 个诞生的子嗣）必出有灵根（设计 §6.4） */
    pityRootLimit: 20,
    /** 首充礼包：第一个子嗣必定有灵根（设计 §6.1 末） */
    firstChildGuaranteed: true,
    /**
     * 第二步：**已确定有灵根**前提下的**灵根数量分布**，合计 1.00。
     *
     * ⚠ 2026-10-18 口径变更（P15.5(c)）：**品质不再是独立随机量**。
     *   真源只有「几灵根」，下品/中品/上品/极品只是叫法：
     *     5 → 下品、4 或 3 → 中品、2 → 上品、1 → 极品。
     *   概率沿用旧的品质分布（下品 60% / 中品 25%，其中四灵根 15%、三灵根 10% /
     *   上品 12% / 极品 3%），所以总产出曲线不变。
     */
    rootCountDist: { 5: 0.6, 4: 0.15, 3: 0.1, 2: 0.12, 1: 0.03 },
    /** 灵气池：7 类均匀抽（兽/器与五行同权，不额外加权） */
    elementPool: ['metal', 'wood', 'water', 'fire', 'earth', 'beast', 'vessel']
  },

  /**
   * 词条抽取（P60，2026-10-31）。
   *
   * · 修士按品质抽条数（`TRAIT_SPEC`），池子 = `TRAIT_POOL`；
   * · **凡人只抽 1 条**，池子 = `MORTAL_TRAIT_POOL`（岗位 6 + 闲趣 15）；
   * · **专精**单独掷：稀有槽 20% 出大类专精、传说槽 30% 出细类专精，
   *   全局**最多 1 条**（已经抽到专精后其余槽一律回普通池）。
   *
   * 为什么专精不按条数稀释：细类有 39 条，并进同级池会把传说位冲成「几乎抽不到」。
   */
  traits: {
    specialtyChance: { rare: 0.2, legend: 0.3 },
    /** 凡人抽几条（用户 2026-10-31 拍板 B：21 条池子里抽 1 条） */
    mortalDraws: 1
  },

  /**
   * 血脉遗传 / 灵根提纯（P15.5(b)，2026-10-18）。
   *
   * **只作用于子嗣繁育**（父母 = 儿子 + 其配偶），宿主侍妾不参与。
   * 规则：子嗣的灵根数量与**母亲（配偶）**落在同一档时，按下列概率减一个灵根（最少 1）：
   *   母亲 5 灵根     → 子 5 变 4：10%
   *   母亲 4 / 3 灵根 → 子 4 变 3 / 3 变 2：15%
   *   母亲 2 / 1 灵根 → 子 2 变 1：20%
   *
   * ⚠ 提纯只改**数量**；品质由数量派生（见 `qualityOfRootCount`），不用另维护。
   * ⚠ 数值集中在这里，方便后面调参。
   */
  heritage: {
    purifyChance: { 5: 0.1, 4: 0.15, 3: 0.15, 2: 0.2, 1: 0.2 }
  },

  /**
   * 子嗣修炼加成（设计 §9.1）。
   *
   * ⚠ 已**删掉「同五行 1.0」那一档**（用户决策）：设计写的是「子嗣**本命**与玩家
   *   本命的关系」，但桂冈的本命是兽 + 器（非五行），拿子嗣本命的单个 element
   *   去比对玩家的双元素集合永远为 false，这一档对当前数据是死代码。
   *   删掉后只剩三档，语义反而干净。连带 wuxing.js 的 isSameElementGroup
   *   失去唯一调用方（其注释里声明的用途就是这里）。
   */
  bonus: {
    /**
     * 灵根数量系数（2026-12-24 按原作口径重算，R89 / #36）。
     *
     * 原作四档为公比 3 的等比数列（1/9 → 1/3 → 1 → 3，每少一根 ×3），
     * 按「每名在世有灵根子嗣各贡献一次」进入 `(1 + Child)`。
     * 原作未提五灵根 ⇒ 忽略不计（系数 0）。
     *
     * 旧配平系数 0.012/0.03/0.06/0.12/0.24 作废；「本命契合」fateFitCoef
     * 是未知原作加成方式时的临时产物，同步删除。
     * 软上限仍保留（用户拍板：先保留，等元婴开放后再讨论放开的可能性）。
     */
    rootCountCoef: { 5: 0, 4: 0.111, 3: 0.333, 2: 1, 1: 3 },
    /**
     * ~~词条系数 `{ normal: 0.05, rare: 0.1, legend: 0.2 }`~~
     *
     * ⚠ **2026-10-30 作废（P60 前置）**：数值真源改成**每条词条自己的 `effect`**
     * （见 `traitEffectValuesOf`）。稀有度 `grade` 从此**只管抽卡**（抽几条、抽到几档），
     * **不再换算成任何数值**。老档词条只有 `{id,name,grade}` → 贡献 **0**，这是预期行为。
     */
    /**
     * **按宿主大境界解锁的软上限**（设计 §9.1，2026-10-18 改）。
     *
     * 硬上限已取消，但总和渐近于一档上限：
     *   `总加成 = cap × (1 − e^(−原始加成 / cap))`
     *
     * 为什么不能线性无上限：626 人口上限落地后，线性叠加会把修炼速度直接拉到几十倍。
     * cap 随宿主**当前**大境界切换，突破后立即重算 —— 不是子嗣各自的封顶。
     * `nascent`（元婴）暂时保留，等 22 级境界落地再启用。
     *
     * ⚠ 旧字段 `bonus.cap = 2.0`（硬上限 +200%）已删除，别再按它写代码。
     */
    softCap: { qi: 2.0, foundation: 4.0, core: 7.0, nascent: 10.0 }
  },

  /**
   * 子嗣成长（设计 §7.1，P14）。
   *
   * 世界钟固定「1 游戏天 = 96 现实秒」，按旧的 18 岁成年要 7.3 现实天，
   * 第一代孙辈要一周以上。世界钟不能动，所以把子嗣成长**单独压缩到游戏天**，
   * 并分仙凡两轨（有灵根 = 仙师，走慢轨；无灵根 = 凡人，走快轨）。
   *
   * `boundaries[track][i]` = 「第 i 个阶段结束时的游戏天数」，下标与
   * innerCourtData.OFFSPRING_STAGES 对齐；最后一档「中年」没有边界。
   * `daysPerAge` = 仙龄 1 岁对应多少游戏天。
   *
   * ⚠ **2026-10-29 P55-a 重排（《时间刻度修订方案》§4.2）**：
   *   两条轨**合并**成同一套刻度 365 天/岁，不再分仙凡快慢轨。
   *   五档边界 = 0 / 10 / 14 / 18 / 30 岁：
   *     启蒙 **0 岁**（出生即知灵根、即可修炼 —— 原作：受精即知灵根）
   *     上工 10 岁 / 婚配 14 岁 / 成年 18 岁 / 中年 30 岁
   *   `boundaries[0] = 0` 是刻意的：`offspringGrowthOf` 用 `totalDays < 边界` 找阶段，
   *   0 永不成立 ⇒ 子嗣出生即落在 `awaken`，`infant` 档变成纯历史名词。
   *
   * ⚠ **启蒙 0 岁是 1:1 刻度成立的前提**，不是可选优化：启蒙若按 3 岁算，
   *   「出生 → 练气二层」要 32 现实小时，打穿底线 1（4.8~9.6h）3.4 倍。
   *   `boundaries` 与 `daysPerAge` 是「天数」与「岁数」两套口径，**必须同步改**。
   */
  growth: {
    boundaries: {
      mortal: [0, 3650, 5110, 6570, 10950],
      immortal: [0, 3650, 5110, 6570, 10950]
    },
    daysPerAge: { mortal: 365, immortal: 365 },
    /**
     * 收益门槛（阶段 key，取自 OFFSPRING_STAGES）。
     *   启蒙：仙师开始修炼（0 岁，出生即修）
     *   少年：上工（10 岁，家族工作）
     *   ⚠ 派遣（= 飞鹰门驻扎）**不看年龄**，只看练气二层（2026-11-18 口径，见 faction.js）
     *   青年：可婚配、可繁育（14 岁）
     *
     * ⚠ 2026-10-29 P55-a：`workStage` 从 `'awaken'` 改到 **`'youth'`** ——
     *   启蒙提前到 0 岁后，「上工 = 启蒙」等于婴儿干活。
     *   上工从 3 岁 → **10 岁** 是玩法改动：练气期 1:1 下 = 3,650 游戏天 ≈ **4.1 现实天**
     *   （不是 4 小时 —— 4 小时是**筑基后 24×** 那一栏）。
     *   `familyJobs.minAgeYears` 必须 ≤ 10，否则这条门槛被它盖掉。
     */
    workStage: 'youth',
    /**
     * @deprecated 2026-10-20 起出战门槛改读 `TUNING.offspringCultivation.fightLevel`
     *   （练气二层）。字段保留只为老档/旧注释不报错，**不要再接进判定**。
     */
    combatStage: 'youth',
    marryStage: 'junior'
  },

  /**
   * 子嗣修炼（设计 §15.2，2026-10-20 落地；2026-10-27 改曲线）。
   *
   * 日增修为 = 基础值 × 灵根系数 × (1 + 同参契合) × (1 + 灵地加成)
   *   基础值 = 2 × **1.2**^(小境界-1)
   *   每级所需 = **桂冈同层修为上限**（境界表 `CULTIVATION_CURVE.inner`）
   *
   * ⚠ 2026-10-27 为什么改：
   *   旧曲线「日增 ×1.5、升级所需 ×1.5」⇒ 每级耗时**恒定 31 天**，与层数无关；
   *   而桂冈的打坐受灵力限制，每级耗时随层数明显变长
   *   （按 +200% 子嗣加成、快子峰 1 中灵地，练气八层约 105 天/层）。
   *   结果子嗣从练气六层左右开始反超桂冈，与「多子多福」的设计预期相反。
   *   现在改成**与桂冈同一条修为曲线**、日增按 1.2^层 涨（与 spiritRate 同速），
   *   每级耗时随层数上升：单灵根约 22 天（一层）→ 262 天（八层）。
   *   子嗣加成越高，桂冈的余量越大；加成很低时仍可能在中后期被追上（不是硬上限）。
   *
   * 同参：**2026-10-28（B7）起按标签现算** —— 家族按每个子嗣的本命，
   * 从「家里有的物品」里挑契合最高的一件当**配给同参**（不消耗、可共享，
   * 只是账面配给，不会从背包里扣）。见 `offspringCompanionFitOf`。
   * `companionFitFallback` 只给两种场景：① 老档回填（`legacyCultivationLevelOf`，
   * 按当年 0.6 的口径估历史层数，不能拿新规则重算过去）；② 调用方拿不到物品表。
   */
  offspringCultivation: {
    baseGain: 2,
    /** 日增成长（2026-10-27：1.5 → 1.2，与桂冈 spiritRate 同速） */
    gainPerLevel: 1.2,
    /**
     * 灵根系数（2026-10-29 P55-a 重排，`npm run sim:offspring` 校准）。
     *
     * **旧值 {1.0, 0.8, 0.7, 0.6, 0.6} 作废** —— 单灵根与五灵根只差 1.67 倍，
     * 五灵根 89 岁就能结丹圆满，灵根等于没意义。
     * 目标：单灵根铁定筑基、双灵根结丹擦线、三灵根金丹无望、**五灵根死也筑基不了**。
     *
     * ⚠ **子嗣保留 B7 的家族配给同参**（2026-10-29 用户拍板，不按 §4.4 「无同参」字面走），
     *   所以系数是按「配给同参 = 0.6」标定的，比 §4.4.2 的占位值更狠：
     *   跨度 **1 : 0.04 = 25 倍**（方案原写 ≈15 倍，这条已作废）。
     *   五灵根 0.055 → **0.04**，把「同参 0.6 下 103 岁筑基」压到 **142 岁**（寿元 120 ⇒ 无望）。
     *   配给同参越高练得越快，这是设计意图（家里囤对路的东西就是在铺子孙的路）。
     */
    rootCoef: { 1: 1.0, 2: 0.68, 3: 0.4, 4: 0.13, 5: 0.04 },
    /** 只在「没有物品表可算」时使用；正常路径见 offspringCompanionFitOf */
    companionFitFallback: 0.6,
    spiritLandBonus: 0,
    /**
     * 最高 **30 级 = 金丹十层**（2026-10-30：18 级 → 30 级，每大境界 10 层）。
     *
     * ⚠ 升级所需读的是**桂冈同层上限**（`offspringLevelCostOf`），30 级表是
     *   按「段总量守恒」切出来的，所以子嗣到筑基 / 金丹的**累计**时间与 18 级时代相同，
     *   只是中间多切了几刀（每个大境界 10 次突破而不是 4 次）。
     *   **改 `sim:offspring` 的目标表之前先重跑校准。**
     */
    maxLevel: 30,
    /**
     * **筑基段 / 金丹段 cost 加税**（`byTier` 按境界段给倍率）。
     *
     * 理由：子嗣没有灵地 / 功法 / 同参三件套，越往上越该难。
     *
     * ⚠ **2026-10-30 从「单倍率 4.8」改成「按段两档」（30 级表带来的）**：
     *   子嗣日增是指数 `1.2^(层-1)`，层号从 18 拉到 30 之后，金丹段的日增
     *   相对同一段故事位置膨胀了约 6 倍；单一倍率**同时压不住**金丹与圆满
     *   （单倍率 7.62 时金丹对上了，圆满却从 352 岁掉到 132 岁）。
     *   按段分两档后五项目标**逐格复现 18 级时代的原值**（`npm run sim:offspring`）：
     *     单 筑基 5.7 / 金丹 81.6 / 圆满 352 岁
     *     双 筑基 8.4 / 金丹 120.0（擦线 ✅） / 圆满 518 岁（超寿元）
     *     三 筑基 14.2 / 金丹 204 岁（金丹无望，寿元 200）
     *     四 筑基 43.8 / 金丹 628 岁
     *     五 筑基 142.2（死也筑基不了，寿元 120）
     *   **再动这几个数必须重跑 sim 并同步方案 §4.4.2。**
     *
     * 旧的 `from` / `multiplier` 保留字段名给 `--bump=` 与老断言兜底；新逻辑只读 `byTier`。
     */
    costBump: { from: 11, multiplier: 4.8, byTier: { foundation: 7.8, core: 39.6 } },
    /** 出战门槛：练气二层 */
    fightLevel: 2,
    /** 开始修炼的阶段（启蒙） */
    startStage: 'awaken',
    /**
     * **修炼位（B14-c #6，2026-11-04）**：同时在打坐的子嗣名额。
     *
     * 名额 = `base` + 快子峰木屋等级 × `perLevel`。
     * **木屋没建也照给 `base`**（2026-11-04 用户拍板）—— 否则老档的几十个子嗣会
     * 因为没盖木屋**集体停练**，是很强的行为变化；木屋只是扩容（最多 3 级）。
     *
     * ⚠ **2026-11-04 按真实档重标**：用户「筑基巅峰 + 115 名有灵根子嗣」为锚点，
     *   `perLevel` 10 → **25**（50 / 75 / 100 / 125），满级正好覆盖 115。
     *   旧值 +10/级（满级 80）只覆盖 70%，木屋升满也不够用。
     *
     * 超出名额的子嗣**当日不涨修为**（不攒、不补），按资质降序排位；
     * 历练出去的人不占名额（他们的修为由历练结算）。
     * 这是**刻意稀缺**（金丹期 600+ 子嗣时 125 也只覆盖两成），不是号码没算过。
     */
    slots: { base: 50, perLevel: 25 },
    /**
     * **传功阁 · 子嗣学功法（B14-c #7，2026-11-05 定稿）** —— 真源《模块四》§十三。
     *
     * 只加**子嗣修炼速度**，不碰战力、不碰 `artEffects.js` 那条桂冈通道。
     *
     *   b = 功法系数 × 等级倍率
     *   功法系数 = 1 + artCoefMax × score / scoreMax   // score = 3×(阶−1) + 品序，0~15
     *   等级倍率 = 1 + levelMultPerLevel × (传功阁等级 − 1)   // Lv1~3
     *   日增再乘全局基准 baseK
     *
     * `baseK = 0.80` 是**全局慢 19%**（没建 / 没匹配到的也吃），换来
     * 「三灵根金丹无望 / 五灵根死也筑基不了」两条定性不被传功阁推翻：
     *   三灵根 204.3 / (0.80 × 1.21) = 211 岁 > 200（含 11 岁余量）。
     * ⚠ 公式 `3×(阶−1)+品序` 的 score 上限是 **12**（T4 极品），除以 `scoreMax = 15`
     *   归一化 ⇒ 功法系数 1.00~**1.08**、`b` 算术上限 **1.188**（T4 极品 × Lv3）。
     *   现实到不了 T4（元婴档未落地）；金丹段实际最高 = T3 极品 × Lv3
     *   = 1.06 × 1.10 = **1.166**。
     */
    library: {
      baseK: 0.8,
      artCoefMax: 0.1,
      scoreMax: 15,
      levelMultPerLevel: 0.05,
      /** 品序：低 0 / 中 1 / 上 2 / 极 3（与 `ART_QUALITY_NAMES` 同序） */
      scoreByQuality: { low: 0, mid: 1, high: 2, peak: 3 },
      /** 首次到筑基（含）起可抽 / 可再抽（《模块四》§13.6 #2 / #4） */
      minLevel: 11
    }
  },

  /**
   * 子嗣历练（《探索系统》§七，2026-10-20 拍板落地）。
   *
   * 修为：
   *   仅打坐 = 纯打坐 100%；
   *   仅探索 = 纯打坐 × 80%；
   *   综合   = 打坐半天（100%）+ 探索半天（80%）= 纯打坐 × 90%。
   *
   * 产出（以子嗣可去的最高图为基准）：
   *   仅探索 = 桂冈名义事件的 80%；综合 = 40%。
   *   用 `eventsPerDay × 探索占比 × outputRatio` 折算成「有效事件数」，
   *   小数余数存 `expeditionCredit`，两天 9 + 10 次，长期正好 9.6 次/天。
   *
   * ⚠ **不产宝匣**（§七.1）：简化池已去掉奇遇，古修洞府进不来。
   * ⚠ **战败只作废当次事件**（2026-11-26 #2）：不停止历练、没有「养伤」状态。
   */
  offspringExpedition: {
    /**
     * 名义事件数：24 游戏小时 / 2 小时一次 = 12。
     * 与 `exploration.js` 的 `TUNING.eventEveryGameHours` 同源；改探索节奏时两处一起看。
     */
    eventsPerDay: 12,
    /** 产出 = 桂冈的 80%（用户 2026-10-20 拍板；真值表 §6.3b 记实际值） */
    outputRatio: 0.8,
    /** 探索那半天的修为效率 = 纯打坐的 80% */
    cultivationRatio: 0.8,
    /** 同时历练上限（用户 2026-10-20 拍板；不限会线性打穿经济） */
    maxExploring: 10
  },

  /**
   * 家族工作（设计 §8.1/§8.2，2026-10-20 MVP）。
   *
   * ⚠ MVP 只开放 6 个**经济产出岗位**；管事/商队护卫/驿站/亭卫/家族护卫/
   *   情报暗探/联姻使者/教书先生这 8 个安全/情报/好感岗位仍灰着 ——
   *   它们的消费口属模块四/六。
   * ⚠ 产出映射到现有资源（货币 v2 字段）：
   *   · 粮草 / 灵谷 → 凡俗层 `secular`（大子）/ 灵植（背包材料页，灵草已退役）
   *   · 原设计的「二阶灵石」在本批按 1:1 记作「一阶灵石」——
   *     二阶在现有经济里还是大额单位，照搬会把物价打穿。
   *   模块四/六上线后整表替换，不要在别处再写一套。
   */
  familyJobs: {
    /**
     * 最小上岗年龄 = **10 岁**（2026-10-29 P55-a 从 13 下调）。
     *
     * 2026-10-20 那条「起码 13 岁」是为了挡住「启蒙 3 岁就上工」；
     * 现在启蒙提前到 0 岁、上工阶段定在 10 岁，13 岁会把 `workStage` 整条盖掉。
     * **必须 ≤ `boundaries[1]/365`**，否则改 `workStage` 等于没改。
     * 有灵根子嗣本来就不做工，这条只约束无灵根的凡人子嗣。
     */
    minAgeYears: 10,
    jobs: [
      {
        id: 'steward',
        name: '庄头',
        desc: '管理田庄，收租与杂项',
        /** 50 大子 + 1 金页子 = 150 大子 */
        output: { secular: 150 }
      },
      {
        id: 'accountant',
        name: '账房',
        desc: '管账、放贷',
        output: { spiritual: 0.5 }
      },
      {
        id: 'caravan',
        name: '商队管事',
        desc: '经营商队',
        output: { spiritual: 5 }
      },
      {
        id: 'miner',
        name: '矿场监工',
        desc: '看管矿场',
        output: { spiritual: 2 }
      },
      {
        id: 'farmer',
        name: '灵田佃农',
        desc: '种植灵田',
        output: { herbs: 1 }
      },
      {
        id: 'artisan',
        name: '工坊匠人',
        desc: '制作法器折卖',
        // 2026-12-02（批次 17 #23）：产物不再进背包（`crafted` 没有出口，
        // 真档两个月堆到百万件量级），改为**每件按回收价 2 一阶灵石**直接折卖。
        // 等价于「1 件凡俗金饰 = 基础价 6 × 30% = 2 一阶」；与矿场监工同档。
        // ⚠ 百艺「桂冈亲手」那条路仍产实物，别把这里和 `RECIPES` 的凡俗三条混了。
        output: { spiritual: 2 }
      }
    ]
  },

  /**
   * 子嗣繁育（设计 §7.4，P14）。
   *
   * 第一版**只做儿子线**：女儿到青年外嫁，她的子女不建模（Y 染规则，§6.0）。
   * 儿子到青年自动婚配，配偶不入侍妾池；受孕率直接复用 §5.2 的基础 10%，
   * 但**不算宿主疲劳、不设保底**（保底已在 2026-10-17 废除）。
   */
  breeding: {
    /**
     * 全族子孙上限（含桂冈亲生）。陨落者腾出名额。
     *
     * **2026-10-31 起按大境界解锁**（用户拍板）：练气 626 / 筑基 900 / 金丹 1200 /
     * 元婴 1600。626 保留为 `qi` 档，同时作为纯函数默认参数（老断言兼容）。
     *
     * **2026-11-08 抬档（用户拍板「只抬数字」）**：筑基 900 → **1,500**、金丹 1,200 →
     * **2,400**、元婴 1,600 → **3,200**（占位）。练气 626 不动 —— 1:1 时钟下一个孩子
     * 要现实几小时，626 本来就够，抬它只会加大早期存档体量。
     *
     * ⚠ **抬数字治标不治本**：繁育吃游戏时间，金丹 168× 下一对夫妻约 60~70 现实秒
     *   就生一个，几百对同时跑 ⇒ 任何静态上限都会在几分钟内顶满。再觉得紧，下一档
     *   要么改「受孕率软坡」，要么改「繁育按现实秒记账」（同飞鹰门口径）。
     * ⚠ **名额只抬不配套**：修炼位仍是 50 + 木屋 ×25（封顶 125），人口上限抬高后
     *   覆盖率进一步下降 —— 多出来的子嗣只提供（已近软上限的）加成与封地人口，
     *   不涨修为。见《真值表》§5.7。
     * ⚠ 元婴 31~40 **尚未落地**（`realm.js` 的 tier 只到 `core`），`nascent` 只是
     *   占位值，等元婴开了再校准 —— 别把它当成已生效的上限写进玩家可见文案。
     * ⚠ 读上限一律走 `populationCapOf(realmTierOf(level))`，**不要直接读本字段**：
     *   直接读会在筑基/金丹档把上限锁死在练气值。
     */
    populationCap: 626,
    populationCapByTier: { qi: 626, foundation: 1500, core: 2400, nascent: 3200 },
    /**
     * 奖励期（前 5 个有灵根的一代子嗣）内用现役受孕公式；之后切自然模型。
     *
     * ⚠ **每对 / 每妾的胎数上限在 B17-a（2026-11-10）已删除** —— 旧的 6 胎
     *   （2026-11-08）真正压的是桂冈本人，不是子孙；新模型改由「育龄窗口 + 自然受孕率」
     *   自然封顶（全周期 B = 凡人 12 / 练气 6 / 筑基 6 / 金丹 4）。
     *   `wifeHasRoomOf` / `coupleHasRoomOf` 现在**只判育龄**，别再按 `childrenIds.length` 判。
     */
    rewardRootedCount: 5,
    /**
     * 育龄窗口（《模块二》§十七）：
     *   起点 16 岁、终点 = 16 + 寿元 × q、衰减起点 = 终点 × 0.7（线性降到终点归零）。
     * q 按妻妾位阶的**大境界**取：凡女 42.5% / 练气 47.5% / 筑基 52.5% / 金丹 57.5%。
     */
    fertilityStartAge: 16,
    fertilityQ: { mortal: 0.425, qi: 0.475, foundation: 0.525, core: 0.575 },
    fertilityDeclineRatio: 0.7,
    /**
     * **自然受孕率**（每次留宿，**未乘**育龄系数）—— 2026-11-12 起**直接给值**。
     *
     * 锚点 = 原作：凡人受孕率高到「一个游戏月内 36 人全员妊娠」（5 人/晚 × 30% ≈ 1.5 叮/晚）。
     * 修士按原比例等比递减（凡人 : 练气 : 筑基 : 金丹 = 1 : 0.229 : 0.119 : 0.028）。
     *
     * ⚠ 旧的 `birthTarget`（B = 12/6/6/4 反推 p）**已作废**：那是「现实农业社会 2~3 年/胎」
     *   的锚，反推出凡人 0.138% = 725 晚/胎，与《多子多福》的设定不符。
     * ⚠ 单妾产能仍受孕期约束：**1 / (280 + 30) = 1.18 胎/年**，p 再高也顶不破 ——
     *   所以形态是「一波全怀 → 静默 310 天 → 第二波」的锯齿，不是均匀出仔。
     */
    naturalChance: { mortal: 0.3, qi: 0.069, foundation: 0.036, core: 0.0085 },
    /**
     * **每位妻妾的全生命周期胎数 B**（2026-11-12）—— 只用来**反推休养期**：
     *   周期 = 育龄窗口 ÷ B，休养期 = 周期 − 孕期 − 1/p（见 `recoveryDaysOf`）。
     * ⇒ 凡人 24 / 练气 8 / 筑基 8 / 金丹 4。
     *
     * ⚠ 产量由 B 决定，**不由 p 决定** —— p 只决定「第一晚怀不怀」。
     *   抬 B 会让每次产后的休养期变短（凡人 234 / 练气 2,306 / 筑基 4,483 天）。
     * ⚠ 练气 B 2026-12-03 从 12 降到 8（#22）：金丹段 P9 池占人口上限 87.0% → 59.8%，
     *   仍是预期行为，不再追 12%~15% 目标（见《模块二》§17.7）。
     * ⚠ 子嗣夫妻的休养期也走同一张表（按男方境界段），所以全族繁衍同样被 B 收住。
     */
    lifeBirths: { mortal: 24, qi: 8, foundation: 8, core: 4 },
    /**
     * 配偶位阶：
     *   无灵根儿子 → 凡女 P1-P3
     *   有灵根儿子 → 女修 P7-P9
     *
     * ⚠ **B17-a 起配偶的 `pregCoef` 不再决定夫妻受孕率**（改按男方境界段取自然 p）；
     *   字段仍写进存档只为老档形状兼容与展示。**配偶的位阶现在只决定她的育龄窗口与寿元。**
     *
     * ⚠ 儿子自己的境界：设计里练气儿子配 P7-P9、筑基儿子配 P10-P12。
     *   B17-a 只把「受孕率」接到男方境界段，配偶位阶仍一律按练气段抽。
     */
    mortalSpouseRanks: [1, 2, 3],
    cultivatorSpouseRanks: [7, 8, 9],
    /** 配偶初始好感区间（不参与当前任何计算，留给将来的母子关系/联姻） */
    spouseAffinityRange: [40, 80]
  },

  // 侍妾池（原「抽奖」）—— 2026-10-19 P17 起抽奖页已删除，入口在郑家宝阁。
  // ⚠ **单价不在这里**：20 金页子/位 是回收口定价，真源是 `plugins/shop.js` 的 TUNING.maiden。
  gacha: {
    /**
     * 内宅人数上限（练气档）。**不要设太小**：2026-12-02 起过育龄的侍妾转「颐养」、
     * **不占名额**（月饷照发到寿终），所以名额只被「能生育的」占用，换批不会软锁。
     * 36 同时远高于体力上限（36 × 15 = 540 vs 145~232），体力仍是真正的节流阀。
     *
     * **2026-10-31 起按大境界解锁**（用户拍板）：练气 36 / 筑基 48 / 金丹 60 / 元婴 72。
     * 每档 +12；元婴档是占位值（元婴未落地）。读上限走 `householdCapOf(realmTierOf(level))`。
     */
    householdCap: 36,
    householdCapByTier: { qi: 36, foundation: 48, core: 60, nascent: 72 },
    /** ⚠ 设计未给：抽奖出 P1/P2/P3 的权重（**练气期池**） */
    rankWeights: { 1: 0.55, 2: 0.3, 3: 0.15 },
    /** ⚠ 设计未给：抽奖凡女的初始好感区间。刻意低于预置 8 位的 45~85 */
    affinityRange: [30, 60],
    /**
     * **筑基后池**（P55-b，《时间刻度修订方案》§二 #5「练气妻妾随筑基解锁」）。
     *
     * 只给 P9 一档：她是「练气期」妻妾（`pregCoef 0.5` / 寿元 120 岁），
     * 正好对上 §4.6「筑基后新人都是低受孕率的女修」。
     * 筑基/结丹妻妾（P10 / P11+）**没有获取途径**，等后续批次 —— 不是漏了。
     */
    cultivatorRankWeights: { 9: 1 },
    /** 女修初始好感略高：她们是带着修为进的府，不是买来的凡女 */
    cultivatorAffinityRange: [50, 80]
  },

  /** 本批好感静态；将来置 1 即开启「互动涨好感」 */
  affinityPerInteraction: 0
}

/**
 * 子嗣历练三档配置（《探索系统》§七）。
 * `exploreShare` = 一天里用于探索的比例；`cultivate` 档为 0。
 * 修为效率 = (1 − exploreShare) + exploreShare × `cultivationRatio`。
 */
export const EXPEDITION_MODES = Object.freeze([
  { id: 'cultivate', name: '仅打坐', exploreShare: 0 },
  { id: 'explore', name: '仅探索', exploreShare: 1 },
  { id: 'mixed', name: '综合 50/50', exploreShare: 0.5 }
])

/** 1 游戏天 = 86400 游戏秒。全模块的时间单位统一用「游戏天」 */
export const GAME_SECONDS_PER_DAY = 86400
export const GAME_SECONDS_PER_HOUR = 3600

/**
 * 仙龄刻度版本号（存档 `ageScaleVersion`）。
 *
 * 版本链（《时间刻度修订方案》§4.3）—— 每一步都**保持当前仙龄不变**：
 *
 * | 存档值 | 含义 | 迁移 |
 * |---|---|---|
 * | 0 / 缺失 | 15 游戏天/岁（P54 之前） | 15 → 365 重锚 |
 * | 1 | 45 天/岁（方案里的占位编号） | 45 → 365 重锚 |
 * | 2 | 365 天/岁（方案里的占位编号） | 不动，只补版本号 |
 * | 3 | **P54 实际写入的值**（AGE_SCALE = 3，45 天/岁） | 45 → 365 重锚 |
 * | ≥ 10 | **P55-a 之后的 365 天/岁** | 不动 |
 *
 * ⚠ 为什么是 10 而不是 4：P54 把 `AGE_SCALE`（=3）直接写进了存档，
 *   方案里的 0/1/2 只是纸面编号。留出 4~9 的空档，以后再改刻度时
 *   不会被别的批「顺手」占掉，读档逻辑也不会把 45 天/岁的档当成迁完的。
 */
export const AGE_SCALE_VERSION = 10

/**
 * 存档版本号 → 老刻度的「游戏天/岁」。返回 `365` 表示**不需要迁移**（只补版本号）。
 *
 * 这张表就是 `AGE_SCALE_VERSION` 注释里那张表，抽成纯函数是为了能断言。
 */
export const ageScaleFromPerYearOf = version => {
  const v = Number(version) || 0
  if (v >= AGE_SCALE_VERSION) return 365
  if (v === 2) return 365
  if (v >= 1) return 45
  return 15
}

/**
 * 仙龄迁移：按新刻度重算 `birthTime`，**当前仙龄一点不变**。
 *
 *   `birthTime' = now − (now − birthTime) × toPerYear / fromPerYear`
 *
 * 推导：age = (now − b)/from = (now − b')/to ⇒ b' = now − age·to = now − (now − b)·to/from。
 * 子嗣两条轨（凡人/仙师）、妻妾两条轨（凡女/女修）**全都同乘一个比**，所以一条公式通吃。
 *
 * @param fromPerYear 老档刻度的「游戏天/岁」（15 或 45）
 * @param toPerYear   新刻度的「游戏天/岁」（365）
 * @returns 新的 birthTime；`birthTime` 非法时返回 null（调用方跳过）。
 * ⚠ 未来时间会夹到 `now`（脏数据兜底，避免负年龄）。
 * ⚠ 幂等不在这里管，由调用方的 `ageScaleVersion` 保证。
 */
export const rebaseBirthTimeOf = (birthTime, nowGameSeconds, fromPerYear, toPerYear = 365) => {
  // ⚠ null 会被 `Number(null)` 当成 0（= 游戏开局那一刻），必须显式挡掉，
  //   否则「没有 birthTime 的妻妾」会被迁成 1970 年出生。
  if (birthTime == null || birthTime === '') return null
  const b = Number(birthTime)
  const now = Number(nowGameSeconds) || 0
  const from = Number(fromPerYear)
  const to = Number(toPerYear)
  if (!Number.isFinite(b) || !Number.isFinite(from) || !Number.isFinite(to)) return null
  if (!(from > 0) || !(to > 0)) return null
  const next = now - (now - b) * (to / from)
  if (!Number.isFinite(next)) return null
  return Math.min(next, now)
}
/** 游戏秒 → 一天里的第几小时（0-23），给晚间判定用 */
export const hourOfDay = gameSeconds =>
  Math.floor((Number(gameSeconds) || 0) / GAME_SECONDS_PER_HOUR) % 24

export const clamp01 = v => Math.min(1, Math.max(0, v))

// ---------- 位阶 ----------

export const rankCoefOf = rank => TUNING.ranks[rank] || null

/** 位阶名（未知位阶回落到「凡女」，避免读脏数据时 UI 空白） */
export const rankName = rank => RANK_NAMES[rank] || '凡女'

/**
 * 位阶晋升判定：**严格逐级、每次只升一级**，返回新的 rank，或 null 表示不晋升。
 *
 * 「严格逐级」不是洁癖，是必需的：P3 的条件（入房 = 互动过）在第 1 次互动就满足，
 * 而 P2 要互动 10 次。不逐级的话侍妾会在第 1 次互动就直接跳到 P3，
 * 「互动 10 次」这条规则形同虚设。逐级后实际路径是
 * P1 --(互动满 10 次)--> P2 --(次日)--> P3，两条规则都成立。
 *
 * 调用方（innerCourt.advanceInnerCourtDay）还要再限制「每游戏天最多升一级」。
 */
export const promotedRankOf = wife => {
  const cur = Math.floor(Number(wife?.rank) || 1)
  const next = TUNING.ranks[cur]?.promote
  if (!next) return null // 已封顶（P6）或该档不参与晋升（P7+）
  const need = next.n || 1
  switch (next.kind) {
    case 'interactions':
      return (wife.interactionCount || 0) >= need ? cur + 1 : null
    case 'firstNight':
      return (wife.interactionCount || 0) >= 1 ? cur + 1 : null
    case 'pregnancies':
      return (wife.pregnancyCount || 0) >= need ? cur + 1 : null
    case 'rootChildren':
      return (wife.rootChildrenCount || 0) >= need ? cur + 1 : null
    case 'topChildren':
      return (wife.topChildrenCount || 0) >= need ? cur + 1 : null
    default:
      return null
  }
}

// ---------- 侍妾月饷（2026-11-14 B6）----------

/** 位阶 → 月饷行（未知位阶按下位 P1，不抛） */
export const stipendRowOf = rank => {
  const r = Math.floor(Number(rank) || 1)
  return TUNING.stipend.byRank[r] || TUNING.stipend.byRank[1]
}

/** 该位阶的月饷是否进家族账（P10+ 不进，既不付款也不进欠俸） */
export const stipendInFamilyAccountOf = rank => stipendRowOf(rank).familyAccount !== false

/**
 * **单月**月饷。`monthsPaid` = 这名侍妾已经领过几次（P1 的首月 8 大子靠它区分）。
 * 不进家族账的位阶返回 0。
 */
export const stipendAmountOf = ({ rank = 1, monthsPaid = 0 } = {}) => {
  const row = stipendRowOf(rank)
  if (row.familyAccount === false) return 0
  const paid = Math.max(0, Math.floor(Number(monthsPaid) || 0))
  return paid === 0 && Number.isFinite(row.firstMonth) ? row.firstMonth : row.amount
}

/** 连发 `months` 个月的总额（首月价只在第一次领取那一个月生效） */
export const stipendMonthsCostOf = ({ rank = 1, monthsPaid = 0, months = 1 } = {}) => {
  const n = Math.max(1, Math.floor(Number(months) || 1))
  const base = Math.max(0, Math.floor(Number(monthsPaid) || 0))
  let total = 0
  for (let i = 0; i < n; i += 1) total += stipendAmountOf({ rank, monthsPaid: base + i })
  return total
}

/**
 * 月饷结算计划（纯函数）—— 2026-11-14 B6。
 *
 * 规则真源《模块六》§五 / 《模块二》§2.1「欠俸」：
 *   · **按位阶从高到低发**（同阶按 id 稳定排序）；
 *   · 2026-11-14 拍板「**各层各付**」：凡俗位阶只看 `secular`、修仙位阶只看 `spiritual`，
 *     一层不够不影响另一层；**不自动兑换**（兑换仍是手动、带价差）；
 *   · 同层里**发到没钱为止**：一旦某位阶付不出，本层更低的位阶也记欠俸（cutoff）；
 *   · **P10+ 不进家族账**：直接跳过，不算已付也不算欠俸；
 *   · 已故（`passed_away`）跳过。
 *
 * @returns {{ payments: Array<{wifeId,rank,unit,amount,months}>, unpaidIds: string[],
 *             spent: { secular:number, spiritual:number } }}
 */
export const planWifeStipendsOf = ({ wives = [], currency = null, months = 1 } = {}) => {
  const n = Math.max(1, Math.floor(Number(months) || 1))
  const balance = {
    secular: Math.max(0, Math.floor(Number(currency?.secular) || 0)),
    spiritual: Math.max(0, Math.floor(Number(currency?.spiritual) || 0))
  }
  const initial = { ...balance }
  const cut = { secular: false, spiritual: false }
  const payments = []
  const unpaidIds = []
  const ordered = (Array.isArray(wives) ? wives : [])
    .filter(w => w && w.status !== 'passed_away')
    .map(w => ({ w, rank: Math.floor(Number(w.rank) || 1) }))
    .sort((a, b) => b.rank - a.rank || String(a.w.id).localeCompare(String(b.w.id)))
  for (const { w, rank } of ordered) {
    const row = stipendRowOf(rank)
    if (row.familyAccount === false) continue // P10+ 不进家族账
    const unit = row.unit
    const cost = stipendMonthsCostOf({ rank, monthsPaid: w.stipendMonthsPaid, months: n })
    if (cut[unit] || balance[unit] < cost) {
      cut[unit] = true
      unpaidIds.push(w.id)
      continue
    }
    balance[unit] -= cost
    payments.push({ wifeId: w.id, rank, unit, amount: cost, months: n })
  }
  return {
    payments,
    unpaidIds,
    spent: {
      secular: initial.secular - balance.secular,
      spiritual: initial.spiritual - balance.spiritual
    }
  }
}

/** 该侍妾是否处于欠俸状态（有未领到的月份） */
export const stipendOwedOf = wife => (Number(wife?.stipendOwedMonths) || 0) > 0

// ---------- 体力 ----------

/**
 * 体力上限 = 145 + 外功加成（《睡觉恢复》§五）。
 *
 * 外功按**境界跳档**（与内功的修为曲线同构：小境界平推、跨大境界那级跳一档）：
 *
 *   炼体 一层~十层   每级 +3   → 十层  = 145 + 9×3 = 172
 *   锻骨 初~圆满     每级 +6   → 圆满  = 172 + 4×6 = 196
 *   洗髓 初~圆满     每级 +9   → 圆满  = 196 + 4×9 = 232
 *   19 级起（超级炼体）每级 +25 → 23 级 357、24 级 382（360 的临界点在这两级之间）
 *
 * ⚠ **炼体一层 = 基准 145（开局即此）**，所以加成的第一段从**第 2 级**起算。
 *   写成从 1 级起算会让开局变成 148，与《睡觉恢复》§二的验算对不上。
 *
 * 脏数据（NaN / 负数）一律按 0 级算 —— 上限只能被拉高，不能被脏数据拉低。
 */
const ENERGY_LEVEL_BONUS = [
  { from: 2, to: 10, per: 3 }, // 炼体（第 2 级起；第 1 级是基准）
  { from: 11, to: 14, per: 6 }, // 锻骨
  { from: 15, to: 18, per: 9 } // 洗髓
]

/**
 * 体力上限 = 145 + 外功加成。
 *
 * ⚠ **分档表仍是 18 格时代的四档**，所以 30 级层号必须先过 `powerLevelOf`
 *   映回 18 格等效刻度再查表（P61 之后 L19~L30 会落进「洗髓」档）。
 *   直接按 30 级查旧表会让 L19+ 掉进不存在的「超级炼体 +25」档（体力上限 532）。
 *   洗髓十层 = 232，与 18 级时代一致。
 */
export const energyMaxOf = bodyLevel => {
  const lv = Math.max(Math.floor(powerLevelOf(bodyLevel)), 0)
  let bonus = 0
  for (const seg of ENERGY_LEVEL_BONUS) {
    const top = Math.min(lv, seg.to)
    if (top >= seg.from) bonus += (top - seg.from + 1) * seg.per
  }
  return TUNING.energy.base + bonus
}

// ---------- 怀孕 ----------

export const fatherCoefOf = tier => TUNING.fatherCoef[tier] ?? TUNING.fatherCoef.mortal

/**
 * 位阶 → 生育档（《模块二》§十七.2）：凡女 P1–P8 / 练气 P9 / 筑基 P10 / 金丹 P11+。
 * 出生灵根档、寿元表都按同一条线切，所以三处必须一起改。
 */
export const fertilityTierOfRank = rank => {
  const r = Math.max(Math.floor(Number(rank) || 1), 1)
  if (r < (Number(TUNING.lifecycle.cultivatorFromRank) || 9)) return 'mortal'
  if (r === 9) return 'qi'
  if (r === 10) return 'foundation'
  return 'core'
}

/** 位阶基准寿元（不带 ±5% 随机）—— 育龄窗口按它派生，与 `wifeLifespanBaseOf` 同源 */
export const rankLifespanOf = rank => {
  const L = TUNING.lifecycle
  const r = Math.max(Math.floor(Number(rank) || 1), 1)
  if (r < (Number(L.cultivatorFromRank) || 9)) return Number(L.mortalLifespan) || 80
  return Number((L.cultivatorLifespan || {})[r]) || Number((L.cultivatorLifespan || {})[11]) || 500
}

/**
 * 育龄窗口（B17-a）：起点 16、终点 `16 + 寿元 × q`、衰减起点 = 终点 × 0.7。
 *
 * 不传参数 = 凡人档（16–50 / 衰减起 35），**与旧写死的 35 / 50 完全等价** ——
 * 老断言 `fertilityCoefOf(42.5) = 0.5` 因此不用改。
 */
export const fertilityWindowOf = (tier = 'mortal', lifespanYears = null) => {
  const B = TUNING.breeding
  const L = TUNING.lifecycle
  const key = B.fertilityQ[tier] != null ? tier : 'mortal'
  const life = Number(lifespanYears) || Number((L.offspringLifespan || {})[key]) || 80
  const start = Number(B.fertilityStartAge) || 16
  const end = start + life * Number(B.fertilityQ[key] || 0.425)
  return { tier: key, start, end, declineStart: end * Number(B.fertilityDeclineRatio || 0.7) }
}

/** 侍妾的育龄窗口（按她的位阶 + 基准寿元，不吃 ±5% 寿元随机） */
export const wifeFertilityWindowOf = wife =>
  fertilityWindowOf(fertilityTierOfRank(wife?.rank), rankLifespanOf(wife?.rank))

/**
 * 年龄对受孕率的系数。
 *
 *   衰减起点前 1.0；之后线性降到育龄终点，终点及以后 = 0。
 * **不传窗口 = 凡人档**（16–50 / 衰减起 35），与 2026-10-19 的写死口径等价。
 * 不传年龄（老档 / 旧断言）时返回 1.0，保持既有概率不变。
 */
export const fertilityCoefOf = (ageYears, window = null) => {
  const age = Number(ageYears)
  if (!Number.isFinite(age)) return 1
  const w = window || fertilityWindowOf('mortal')
  if (age >= w.end) return 0
  if (age <= w.declineStart) return 1
  return (w.end - age) / (w.end - w.declineStart)
}

/**
 * **自然受孕率**（每次留宿 / 每天），2026-11-12 起**直接读表**：
 *
 * ⇒ 凡人 **30%** / 练气 **6.9%** / 筑基 **3.6%** / 金丹 **0.85%**（未乘育龄系数）。
 * 修士阶梯沿用旧比例等比放大（1 : 0.229 : 0.119 : 0.028）。
 * ⚠ 旧的「由全周期胎数 B 反推」已作废（见 `TUNING.breeding.naturalChance` 注释）。
 */
export const naturalChanceOf = (tier = 'mortal') => {
  const table = TUNING.breeding.naturalChance || {}
  const key = table[tier] != null ? tier : 'mortal'
  return Number(table[key]) || 0
}

/**
 * **休养期（天）** —— 由「终身胎数 B」反推（2026-11-12）。
 *
 *   周期 = 育龄窗口天数 ÷ B
 *   休养 = 周期 − 孕期基准(280) − 受孕等待(1/p)
 *
 * ⇒ 凡人 **234** / 练气 **2,306** / 筑基 **4,483** / 金丹 **25,837** 天。
 *
 * ⚠ 这是**产量唯一的闸门**：p 抬得再高，一位妻妾一辈子也只会生 B 胎。
 * ⚠ 下限 = `TUNING.pregnancy.recoveryDays`（30），防止 B 过大时算出负数。
 * ⚠ 不传参数 = 凡人档（与 `fertilityWindowOf` 同约定）。
 */
export const recoveryDaysOf = (tier = 'mortal') => {
  const B = TUNING.breeding
  const table = B.lifeBirths || {}
  const key = table[tier] != null ? tier : 'mortal'
  const life = Number((TUNING.lifecycle.offspringLifespan || {})[key]) || 80
  const windowDays =
    life * Number(B.fertilityQ[key] || 0.425) * (Number(TUNING.lifecycle.daysPerYear) || 365)
  const cycle = windowDays / (Number(table[key]) || 1)
  const wait = 1 / Math.max(naturalChanceOf(key), 1e-9)
  const days = cycle - Number(TUNING.pregnancy.days) - wait
  return Math.max(Math.round(days), Number(TUNING.pregnancy.recoveryDays) || 30)
}

/**
 * 单次互动的怀孕概率（2026-11-12 起单一路径）：
 *
 *   `naturalChanceOf(位阶档) × 育龄系数`
 *
 * ⚠ **好感、手动/自动、奖励期都不再参与** —— 奖励期只压孕期，不改受孕率。
 * ⚠ **疲劳 −10% 已废除**（2026-10-18）：体力低于 30 不再影响受孕率。
 * `ageYears` 不传 = 1.0（兼容旧断言与没有年龄字段的老档）。
 *
 * 词条新制 M4 第 10 批 C（2026-12-24）：桂冈侧 `u_fertility`（受孕率，cap +30%）
 * 经可选参数 `fertilityBonus` 乘进最后一步；缺省 / 0 = 旧行为逐位一致。
 */
export const pregnancyChanceOf = ({ rank = 1, ageYears, fertilityBonus = 0 } = {}) => {
  const tier = fertilityTierOfRank(rank)
  const window = fertilityWindowOf(tier, rankLifespanOf(rank))
  const bonus = Math.min(Math.max(Number(fertilityBonus) || 0, 0), 0.3)
  return clamp01(naturalChanceOf(tier) * fertilityCoefOf(ageYears, window) * (1 + bonus))
}

/**
 * 受孕概率 → 「预计间隔」文案（B17-a，UI 用）。
 *
 * 为什么不再显示百分比：自然期 p 只有 0.138%~0.0039%，写成「0.1%」玩家读不出差别；
 * 换算成「约 2 年 / 约 9 年」才看得出「修士难有后」。奖励期仍会落回「约 10 天」。
 */
export const pregnancyIntervalTextOf = chance => {
  const p = Number(chance)
  if (!(p > 0)) return '—'
  const days = 1 / p
  if (days < 60) return `约 ${Math.max(Math.round(days), 1)} 天`
  if (days < 365) return `约 ${Math.round(days / 30)} 个月`
  const years = days / 365
  return `约 ${Math.round(years)} 年`
}

/**
 * 判孕。**没有保底**（2026-10-17 决议废除，2026-10-18 落地）——
 * 可能连中，也可能长期不中；这是刻意的挂机随机性，不要把 pity 分支加回来。
 */
export const rollPregnancy = ({ chance = 0, rng = Math.random } = {}) => rng() < chance

/** 本次怀孕锁定的天数：**250–310** 闭区间（B17-a 自然模型；奖励期固定 90，不走这里） */
export const rollPregnancyDays = (rng = Math.random) => {
  const [lo, hi] = TUNING.pregnancy.daysRange
  return lo + Math.floor(rng() * (hi - lo + 1))
}

/** 入府时随机一套经期周期：周期 28–35 天，经期 3–7 天 */
export const rollWifeCycle = (rng = Math.random) => {
  const [cLo, cHi] = TUNING.cycle.cycleRange
  const [pLo, pHi] = TUNING.cycle.periodRange
  return {
    cycleDays: cLo + Math.floor(rng() * (cHi - cLo + 1)),
    periodDays: pLo + Math.floor(rng() * (pHi - pLo + 1))
  }
}

/** 入府年龄：16–22 岁闭区间 */
export const rollEntryAge = (rng = Math.random) => {
  const [lo, hi] = TUNING.lifecycle.ageRange
  return lo + Math.floor(rng() * (hi - lo + 1))
}

/** 妻妾是否走女修轨（P9+）。目前没有女修侍妾来源，但老档/GM 可能已经有。 */
export const wifeIsCultivatorOf = (wife, tuning = TUNING) =>
  (Number(wife?.rank) || 1) >= (Number(tuning.lifecycle.cultivatorFromRank) || 9)

/**
 * 这位妻妾一年按多少游戏天算。
 *
 * ⚠ 2026-10-29 P55-a：两条轨**都改成 365**（练气期 1:1）。
 *   字段保留是因为 B1 之后女修可能再单独调；但**现在两者相等**，
 *   「仙师老得慢」由 `wifeLifespanOf` 的境界寿元表表达，不是靠刻度。
 */
export const wifeDaysPerYearOf = (wife, tuning = TUNING) =>
  wifeIsCultivatorOf(wife, tuning)
    ? Number(tuning.lifecycle.cultivatorDaysPerYear) || 365
    : Number(tuning.lifecycle.daysPerYear) || 365

/**
 * 妻妾寿元。
 *   凡女（P1–P8）：80 岁
 *   女修：P9 练气 120 / P10 筑基 200 / P11+ 金丹 500
 * P12 是金丹圆满、P13 是元婴女修；本作境界只到结丹，元婴先按金丹上限 500 占位。
 */
export const wifeLifespanBaseOf = (wife, tuning = TUNING) => {
  const L = tuning.lifecycle
  if (!wifeIsCultivatorOf(wife, tuning)) return Number(L.mortalLifespan) || 80
  const rank = Math.floor(Number(wife?.rank) || 9)
  const table = L.cultivatorLifespan || {}
  return Number(table[rank]) || Number(table[11]) || 500
}

/**
 * 寿元的**随机偏移**（±`lifecycle.lifespanJitter`，默认 ±5%）。
 *
 * 只吃 `id + name`（FNV-1a 稳定哈希）——**绝不能用 Math.random**，
 * 否则刷新一次寿元就变一次。同一个人一辈子固定，切境界只换 base。
 */
export const lifespanJitterOf = (id, name, tuning = TUNING) => {
  const jitter = Math.max(Number(tuning.lifecycle.lifespanJitter) || 0, 0)
  if (!jitter) return 0
  const unit = stableUnit(`lifespan|${id || ''}|${name || ''}`)
  return (unit * 2 - 1) * jitter
}

/**
 * 妻妾寿元（含 ±5% 随机）。**实时派生**，不吃存档里的 `lifespanYears`。
 * 女修看 `rank`（P9 练气 120 / P10 筑基 200 / P11+ 结丹 500），凡女 80。
 */
export const wifeLifespanOf = (wife, tuning = TUNING) =>
  wifeLifespanBaseOf(wife, tuning) *
  (1 + lifespanJitterOf(wife?.id, wife?.name, tuning))

/** 当前仙龄（岁，可为小数）；缺 birthTime 返回 null */
export const wifeAgeYearsOf = (wife, nowGameSeconds, tuning = TUNING) => {
  const birth = Number(wife?.birthTime)
  if (!Number.isFinite(birth)) return null
  const perYear = wifeDaysPerYearOf(wife, tuning) * GAME_SECONDS_PER_DAY
  return Math.max(0, (Number(nowGameSeconds) - birth) / perYear)
}

/**
 * 生命周期阶段：少女 / 妇人 / 老妇；超过寿元返回「已故」。
 *
 * 2026-10-20：阶段阈值按寿元等比缩放。凡女 80 岁仍是 30/50/80；
 * 女修 120 岁就变成 45/75/120，500 岁变成 187.5/312.5/500。
 */
export const wifeLifeStageOf = (ageYears, lifespan = TUNING.lifecycle.mortalLifespan) => {
  const age = Number(ageYears)
  if (!Number.isFinite(age)) return null
  const L = TUNING.lifecycle
  const life = Number(lifespan) || Number(L.mortalLifespan) || 80
  if (age >= life) return { key: 'passed', name: '已故' }
  const ratio = life / (Number(L.mortalLifespan) || 80)
  const stage = L.stageNames.find(s => age < s.toAge * ratio) || L.stageNames[L.stageNames.length - 1]
  return { key: stage.key, name: stage.name }
}

/** 是否在世（已故妻妾仍留在 wives 数组里，家族树要读） */
export const isAliveWife = wife => !!wife && wife.status !== 'passed_away'

/**
 * 当前经期状态。纯派生，**不依赖 status** —— 时钟跳跃/读档后也能直接算出
 * 当前落在周期的第几天。
 *
 * ⚠ **2026-10-29 P55-a 起经期取消，本函数不再参与任何判定**（商店/内宅都不读它）。
 *   保留只为了：① 老档字段形状不报错；② 断言里还能验「旧数据能算」。
 *   要恢复经期，得先推翻《时间刻度修订方案》§4.5。
 */
export const wifeCycleStateOf = (wife, nowGameSeconds) => {
  const start = Number(wife?.cycleStartTime)
  const cycleDays = Number(wife?.cycleDays)
  const periodDays = Number(wife?.periodDays)
  if (!Number.isFinite(start) || !(cycleDays > 0) || !(periodDays > 0)) {
    return { inPeriod: false, cycleIndex: 0, periodStartTime: null, periodEndTime: null }
  }
  const now = Number(nowGameSeconds) || 0
  const elapsedDays = Math.floor((now - start) / GAME_SECONDS_PER_DAY)
  const cycleIndex = ((elapsedDays % cycleDays) + cycleDays) % cycleDays
  const cycleStartDay = Math.floor(elapsedDays / cycleDays)
  const periodStartTime = start + cycleStartDay * cycleDays * GAME_SECONDS_PER_DAY
  return {
    inPeriod: cycleIndex < periodDays,
    cycleIndex,
    periodStartTime,
    periodEndTime: periodStartTime + periodDays * GAME_SECONDS_PER_DAY
  }
}

/**
 * 是否在经期。**2026-10-29 P55-a 起已从所有判定里摘掉**，只有断言还在用。
 * @deprecated 不要再接回互动/自动挑人/每日结算，见 `wifeCycleStateOf` 的注释。
 */
export const isWifeInPeriod = (wife, nowGameSeconds) =>
  wifeCycleStateOf(wife, nowGameSeconds).inPeriod

// ---------- 自动模式的挑人规则（设计 §5.2）----------

/** 本批实现的三种规则。设计里的「优先未孕」是隐式的（候选人本来就全是待孕），「自定义顺序」留后 */
export const AUTO_RULES = ['relation', 'rank', 'robin']

/**
 * 按规则给候选侍妾排序（不改原数组）。
 *   relation —— 优先高好感
 *   rank     —— 优先高位阶，同位阶比好感
 *   robin    —— 平均分配：优先**最久没轮到的**（用 lastInteractionTime，没互动过的最先）
 */
export const sortWivesByRule = (wives = [], rule = 'relation') => {
  const list = [...wives]
  /**
   * 2026-11-14 B6「欠俸」。三条规则各自先算一个 **0~1 的排序分**，再统一乘惩罚系数 ——
   * 这样「权重减半」在三条规则下语义一致（直接砍 affinity / rank 的绝对值会变成
   * 「P9 欠俸排到 P4 后面」那种一刀切，与设计「减半、不清零」不符）。
   *
   * 归一化口径（无欠俸时与原比较器**同序**，不影响任何既有断言）：
   *   · relation（默认）：好感 / 100；
   *   · rank：位阶 / 13（同阶比好感，除以 1000 不越级）；
   *   · robin：轮换序（越久没留宿分越高），缺 `lastInteractionTime` 视为最久。
   */
  const times = list.map(w => Number(w?.lastInteractionTime)).filter(Number.isFinite)
  const maxTime = times.length ? Math.max(...times) : 0
  const minTime = times.length ? Math.min(...times) : 0
  const spanTime = maxTime - minTime
  const scoreOf = w => {
    if (rule === 'rank') {
      return ((Number(w?.rank) || 0) + (Number(w?.affinity) || 0) / 1000) / 13
    }
    if (rule === 'robin') {
      const t = Number(w?.lastInteractionTime)
      // 没互动过（null/脏值）的**严格排最前**：给 2 而不是 1，
      // 否则会与「最久没留宿的那位」（归一化后正好 1）打平，靠原数组序碰运气。
      if (!Number.isFinite(t)) return 2
      return spanTime > 0 ? (maxTime - t) / spanTime : 0
    }
    // 好感不设上限（0~100 是常规值，脏数据 > 100 也保持同序；截断会造出无谓的平局）
    return (Number(w?.affinity) || 0) / 100
  }
  const debtWeight = TUNING.stipend.debtWeight
  const scored = list.map((w, i) => ({
    w,
    i,
    score: scoreOf(w) * (stipendOwedOf(w) ? debtWeight : 1)
  }))
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map(x => x.w)
}

/**
 * 自动模式挑人 —— 返回可以留宿的侍妾 id 数组。
 *
 * ⚠ 2026-12-02 定稿：**无保底**（`fatigueThreshold = 0`）—— 体力剩多少排多少，
 *   只受晚间 12 槽（18:00 → 06:00，1h/次）封顶。
 *   145 体力 → 7 人；洗髓满 232 → 11 人；382（超级炼体）→ 12 人封顶。
 */
export const pickAutoWives = ({ wives = [], rule = 'relation', energy = 0, now = null } = {}) => {
  const budget = Math.max(Number(energy) || 0, 0)
  const max = Math.min(
    Math.floor(budget / TUNING.energy.perInteraction),
    Number(TUNING.night?.slots) || 12
  )
  if (max <= 0) return []
  // ⚠ 2026-10-29 P55-a：经期取消，不再按 `isWifeInPeriod` 过滤。
  //   2026-11-10 B17-a：6 胎上限删除，唯一闸门是**育龄窗口**（`wifeHasRoomOf`）。
  const candidates = wives.filter(w => {
    if (w.status !== 'idle') return false
    return wifeHasRoomOf(w, now)
  })
  return sortWivesByRule(candidates, rule)
    .slice(0, max)
    .map(w => w.id)
}

// ---------- 灵根与抽卡 ----------

/**
 * 第一步：判有无灵根（设计 §6.1）。
 * 上限 100% —— P11 以上母方位阶的系数会让原始值超过 100%，必须钳制。
 */
export const rootChanceOf = ({ rank = 1, fatherTier = 'mortal', rootBonus = 0 } = {}) =>
  clamp01(
    TUNING.draw.baseRootChance * (rankCoefOf(rank)?.rootCoef ?? 0.5) * fatherCoefOf(fatherTier) +
      (Number(rootBonus) || 0)
  )

/**
 * 子嗣性别：`rng < maleChance` 为男，否则为女。
 * 独立于诞生抽卡调用（不塞进 rollOffspring），避免改变既有 rng 序列的语义。
 */
export const rollOffspringGender = (rng = Math.random) =>
  rng() < TUNING.offspring.maleChance ? 'male' : 'female'

/**
 * 灵根数量 → 品质「叫法」。
 * ⚠ 品质只是标签，真源是几灵根（P15.5(c)）。无灵根返回 null。
 */
export const qualityOfRootCount = count => {
  const n = Math.floor(Number(count) || 0)
  if (n >= 5) return 'low'
  if (n >= 3) return 'mid'
  if (n === 2) return 'high'
  if (n === 1) return 'top'
  return null
}

/** 灵根数量的中文叫法（1 单 / 2 双 / 3~5） */
export const rootCountName = count => {
  const n = Math.floor(Number(count) || 0)
  if (n <= 0) return '无灵根'
  if (n === 1) return '单灵根'
  if (n === 2) return '双灵根'
  if (n >= 3 && n <= 5) return `${'三四五'[n - 3]}灵根`
  return `${n} 灵根`
}

/**
 * 第二步之一：**本命数量**分布（累积扫描，区间左闭右开）。
 *
 * ⚠ 2026-10-19 修正：这里抽的是**本命件数**，不是灵根数。
 *   灵根数 = 本命 `fateElement` 去重后的集合大小，可能小于本命数
 *   （3 件木系本命 = 单木灵根）。
 *   旧名 `rollRootCount` 保留为别名，避免老调用点/断言一次性全改。
 */
export const rollFateCount = (rng = Math.random) => {
  const dist = TUNING.draw.rootCountDist
  const entries = Object.entries(dist)
    .map(([count, p]) => [Number(count), Number(p)])
    .sort((a, b) => b[0] - a[0]) // 5 → 4 → 3 → 2 → 1，与旧品质顺序一致
  const r = rng()
  let acc = 0
  for (const [count, p] of entries) {
    acc += p
    if (r < acc) return count
  }
  return entries[entries.length - 1][0]
}

/** @deprecated 旧名；语义已改为「本命数量」，新代码用 `rollFateCount` */
export const rollRootCount = rollFateCount

/**
 * 血脉提纯（P15.5(b)）：按母亲（配偶）的灵根档修正子嗣的灵根数量。
 *
 * 只有「子嗣与母亲落在同一档」时才可能 −1，且最少保留 1 个灵根：
 *   母亲 5       + 子 5       → 10% 变 4
 *   母亲 4 / 3   + 子 4 / 3   → 15% 变少一个
 *   母亲 2 / 1   + 子 2       → 20% 变 1（子 1 已到底）
 *
 * ⚠ `motherRootCount <= 0`（宿主侍妾 / 无灵根配偶）时**不消耗 rng**，也没有提纯。
 *   其余情况**总是消耗一次 rng**（不短路），保证随机序列稳定、可断言。
 */
export const purifiedRootCount = (rootCount, motherRootCount = 0, rng = Math.random) => {
  const count = Math.max(Math.floor(Number(rootCount) || 0), 1)
  const mother = Math.floor(Number(motherRootCount) || 0)
  if (mother <= 0) return count

  const roll = rng()
  const chance = Number(TUNING.heritage.purifyChance[mother]) || 0
  const sameBand =
    (mother >= 5 && count >= 5) ||
    (mother >= 3 && mother <= 4 && count >= 3 && count <= 4) ||
    (mother >= 1 && mother <= 2 && count >= 1 && count <= 2)
  return sameBand && count > 1 && roll < chance ? count - 1 : count
}

/** 从池子里不放回地抽 n 个（n 超过池子大小时取满为止） */
const pickN = (pool, n, rng) => {
  const work = [...pool]
  const out = []
  for (let i = 0; i < n && work.length; i++) {
    const idx = Math.min(Math.floor(rng() * work.length), work.length - 1)
    out.push(work.splice(idx, 1)[0])
  }
  return out
}

/** 灵气集合：从 elementPool 里不重复地抽 count 个 */
export const rollRootElements = ({ count = 1, rng = Math.random } = {}) => {
  const n = Math.max(Math.min(Math.floor(Number(count) || 1), TUNING.draw.elementPool.length), 1)
  return pickN(TUNING.draw.elementPool, n, rng)
}

/** 词条数量按品质定（设计 §6.2 的「词条」列） */
const TRAIT_SPEC = {
  low: { normal: 1, rare: 0, legend: 0 },
  mid: { normal: 0, rare: 1, legend: 0 },
  high: { normal: 0, rare: 2, legend: 0 },
  top: { normal: 0, rare: 3, legend: 1 }
}

/** 专精词条在子嗣身上的存档形状（与普通词条同构，`grade` 标记它的档位） */
const specialtyTraitOf = (trait, grade) => ({
  id: trait.id,
  name: trait.name,
  grade,
  effect: trait.effect
})

/**
 * 第二步之二（**旧制 · 词条 v1**）：词条（同档内不重复）。
 *
 * ⚠ 2026-12-23 词条 v2 起，新出生子嗣改走 `rollTraitPackageV2`（`rollOffspring` 已切）；
 *   本函数**保留不删**，只供老档口径 / 旧断言与回放用，新代码不要再调用它分配词条。
 *
 * - 无灵根（凡人）→ 从 `MORTAL_TRAIT_POOL` 抽 `TUNING.traits.mortalDraws` 条；
 * - 有灵根 → 按品质抽 `TRAIT_POOL`，并把**专精**按概率插进稀有 / 传说槽。
 *
 * 专精的掉落顺序固定为「先稀有后传说」，所以同样的 rng 序列总能得到同样的结果。
 */
export const rollTraitList = ({ quality = 'low', hasRoot = true, rng = Math.random } = {}) => {
  if (!hasRoot) {
    return pickN(MORTAL_TRAIT_POOL, TUNING.traits.mortalDraws, rng).map(t => ({
      id: t.id,
      name: t.name,
      grade: 'normal',
      effect: t.effect ?? null,
      ...(t.jobId ? { jobId: t.jobId } : {})
    }))
  }

  const spec = TRAIT_SPEC[quality] || TRAIT_SPEC.low
  const out = []
  let specialtyTaken = false

  for (const grade of ['normal', 'rare', 'legend']) {
    const count = spec[grade] || 0
    if (grade === 'normal') {
      for (const t of pickN(TRAIT_POOL.normal, count, rng)) {
        out.push({ id: t.id, name: t.name, grade, effect: t.effect ?? null })
      }
      continue
    }
    // 稀有 / 传说：先为每个槽掷一次「是否出专精」
    const chance = TUNING.traits.specialtyChance[grade] || 0
    let regular = count
    for (let i = 0; i < count; i += 1) {
      if (!specialtyTaken && rng() < chance) {
        const pool = grade === 'legend' ? SPECIALTY_POOL.type : SPECIALTY_POOL.group
        const picked = pickN(pool, 1, rng)
        if (picked.length) {
          out.push(specialtyTraitOf(picked[0], grade))
          specialtyTaken = true
          regular -= 1
        }
      }
    }
    for (const t of pickN(TRAIT_POOL[grade] || [], regular, rng)) {
      out.push({ id: t.id, name: t.name, grade, effect: t.effect ?? null })
    }
  }
  return out
}

/**
 * 本命品阶上限（《物品池设计方案》§5.2，2026-10-19 定）。
 *
 * 灵根数量决定本命最高能抽到几阶：**5→1、4/3→2、2→4、1→5**。
 * ⚠ 这是**上限**，不是保底：单灵根也可以抽到 1 阶本命；五灵根只能抽到 1 阶。
 * 目的是恢复《模块二》§6.2「灵根越少、本命越稀有」的方向，同时不强制高阶。
 */
export const FATE_TIER_CAP = { 5: 1, 4: 2, 3: 2, 2: 4, 1: 5 }
export const fateTierCapOf = rootCount => {
  const n = Math.max(Math.min(Math.floor(Number(rootCount) || 1), 5), 1)
  return FATE_TIER_CAP[n] ?? 5
}

/**
 * 第二步之三：本命。
 *
 * ⚠ **P17 起本命是「多件」**：一次抽 `rootCount` 件底材快照，灵根 = 本命
 * `fateElement` 的集合。旧的一件式 API 保留为兼容包装，新代码用
 * `rollFateSet`（`plugins/items.js`）。
 */
export const rollFate = ({ rng = Math.random } = {}) =>
  rollFateSet({ count: 1, maxTier: 5, rng })[0] || null

/**
 * 诞生抽卡的**唯一入口** —— 两步走 + 两条保底都在这里。
 *
 * 保底优先于掷骰，且掷骰总是先执行（不短路），保证 rng 的消耗次数稳定 ——
 * 否则同一条随机序列在不同保底状态下会走到不同的分支，没法写确定性断言。
 *
 * @returns {{hasRoot, quality, rootCount, roots, fate, traitSet}}
 *          无灵根时 quality/rootCount/roots/fate 全为空值；`traitSet` 与灵根脱钩（凡人与修士同池）
 */
export const rollOffspring = ({
  rank = 1,
  fatherTier = 'mortal',
  totalDraws = 0,
  pityNoRoot = 0,
  /** 英烈祠：每块牌位 +0.1% 灵根概率（《秘境系统》§六） */
  rootBonus = 0,
  /**
   * 母亲的灵根数量（P15.5(b) 血脉提纯）。
   * ⚠ **只给子嗣繁育传**（母亲 = 儿子的配偶）；宿主侍妾的诞生不传，保持原样。
   */
  motherRootCount = 0,
  rng = Math.random
} = {}) => {
  const D = TUNING.draw
  const guaranteed = D.firstChildGuaranteed && (Number(totalDraws) || 0) === 0
  const pityHit = (Number(pityNoRoot) || 0) >= D.pityRootLimit - 1
  const roll = rng()
  const hasRoot =
    guaranteed || pityHit || roll < rootChanceOf({ rank, fatherTier, rootBonus })

  if (!hasRoot) {
    // 词条 v2（2026-12-23）：与灵根脱钩、凡人与修士同池 —— 1/10 过门（不看的 hasRoot / 本命）
    return {
      hasRoot: false,
      quality: null,
      rootCount: 0,
      roots: [],
      fate: null,
      traitSet: rollTraitPackageV2(rng)
    }
  }

  // 2026-10-19 修正：**先定本命，再查表判断灵根**。
  //   ① 抽本命数量 → ② 抽本命（灵气可重复）→ ③ 灵根 = 本命属性去重集合
  //   ④ 血脉提纯去掉一个灵根（连同该灵根的本命）→ ⑤ 按最终灵根数压本命阶数
  const fateCount = rollFateCount(rng)
  let fates = rollFateSet({ count: fateCount, rng })
  let roots = fates.length
    ? [...new Set(fates.map(fate => fate.fateElement))]
    : rollRootElements({ count: fateCount, rng })

  // 血脉提纯：只在「子嗣繁育」传 motherRootCount；命中时移除一个灵根，
  // 并把该灵根下的本命一并移除 —— 本命仍是灵根的来源，不能只改 roots。
  if (roots.length > 1 && purifiedRootCount(roots.length, motherRootCount, rng) < roots.length) {
    const idx = Math.min(Math.floor(rng() * roots.length), roots.length - 1)
    const removed = roots[idx]
    roots = roots.filter(element => element !== removed)
    fates = fates.filter(fate => fate.fateElement !== removed)
  }

  const rootCount = roots.length || Math.max(fateCount, 1)
  fates = clampFateTiers({ fates, maxTier: fateTierCapOf(rootCount), rng })
  const quality = qualityOfRootCount(rootCount)
  return {
    hasRoot: true,
    quality,
    rootCount,
    roots,
    fates,
    // 兼容旧字段：UI 还没全部改成多本命前，fate = 第一件
    fate: fates[0] || null,
    traitSet: rollTraitPackageV2(rng)
  }
}

/**
 * 洗命（P15.5(a)）：重抽**灵根数量 + 属性 + 本命**。
 * 词条 v2（2026-12-23 拍板）：词条不再随洗命重抽（`rollWashedProfileOf` 只调这里）。
 * 不碰 `hasRoot` —— 无灵根子嗣根本不能洗（store 层会拒绝）。
 * 品质由数量派生，所以不需要单独返回/重抽。
 */
export const rollRootProfile = (rng = Math.random) => {
  const fateCount = rollFateCount(rng)
  let fates = rollFateSet({ count: fateCount, rng })
  const roots = fates.length
    ? [...new Set(fates.map(fate => fate.fateElement))]
    : rollRootElements({ count: fateCount, rng })
  const rootCount = roots.length || Math.max(fateCount, 1)
  fates = clampFateTiers({ fates, maxTier: fateTierCapOf(rootCount), rng })
  return {
    hasRoot: true,
    rootCount,
    quality: qualityOfRootCount(rootCount),
    roots,
    fates
  }
}

/**
 * 自动洗命（2026-11-21，待办 #4）：**筑基后静默诞生**没人点弹窗，灵根数 ≥4 就自动烧洗命符，
 * 洗到 ≤3 为止。
 *
 * 口径（用户 2026-11-17 拍板）：
 *   · 仍然消耗洗命符、重抽分布不变 ⇒ **不是产出增加**，只是把手动操作代劳；
 *   · **符不足即停**，洗完仍是 4/5 灵根是预期行为；
 *   · **离线 / 读档补生 / 孙辈都不洗**（由调用方传 `autoWash` 决定，这里只做纯判定）。
 */
export const AUTO_WASH_MAX_ROOTS = 3

/** 这个子嗣还要不要继续洗（`charms` = 当前剩余洗命符张数） */
export const shouldAutoWashOf = ({ hasRoot, rootCount, charms }) =>
  !!hasRoot && (Number(rootCount) || 0) > AUTO_WASH_MAX_ROOTS && (Number(charms) || 0) > 0

/**
 * 单次洗命的结果 = **只重抽灵根档案（数量 + 属性 + 本命）**。
 * 词条 v2（2026-12-23 拍板）：洗命符**只洗灵根不洗词条**，子嗣原有 `traitSet` / 老档 `traits`
 * 原样保留（调用方也不得改）；与 `rerollOffspringFortune` 共用这一条纯函数。
 */
export const rollWashedProfileOf = (rng = Math.random) => rollRootProfile(rng)

/**
 * 自动洗命循环（纯函数，`roll` 可注入 ⇒ 断言里用固定序列就能测）。
 *
 * @returns {{ washes:number, charmsLeft:number, profile:object|null }}
 *          `washes = 0` ⇒ `profile = null`，一张符都不花。
 */
export const autoWashProfileOf = ({
  hasRoot,
  rootCount,
  charms,
  roll = rollWashedProfileOf
}) => {
  let left = Math.max(0, Math.floor(Number(charms) || 0))
  let current = Number(rootCount) || 0
  let profile = null
  let washes = 0
  while (shouldAutoWashOf({ hasRoot, rootCount: current, charms: left })) {
    profile = roll()
    current = Number(profile?.rootCount) || 0
    washes += 1
    left -= 1
  }
  return { washes, charmsLeft: left, profile }
}

/**
 * 老档子嗣的本命迁移：按 `roots` 稳定补齐 `fates[]`，**不重掷**。
 *
 * 旧档（P17 之前）的 `fate` 是单件，且与 `roots` 独立抽的 —— 例如
 * 「五系灵根 + 粗铁棍」这种组合。旧 `粗铁棍`（`crude_iron_rod`）已经不在
 * 当前物品池里，所以这里**以 `roots` 为准**重建本命：
 *   · roots 为空时退回旧 fate 的 element；
 *   · 再不行给一个稳定兜底（wood）；
 *   · 本命数量严格等于灵根数量，阶数受 `fateTierCapOf` 上限约束。
 *
 * 只在 `normalizeInnerCourtOnLoad` 里用；新档走 `rollOffspring`。
 */
export const legacyFatesOf = child => {
  if (!child?.hasRoot) return []
  let roots = offspringRootElementsOf(child)
  if (!roots.length) {
    const legacyElement = child?.fate?.fateElement || child?.fate?.element
    if (legacyElement) roots = [legacyElement]
  }
  if (!roots.length) roots = ['wood']
  const rootCount = Math.max(Math.min(roots.length, 5), 1)
  const seed = `${child?.id || ''}|${child?.name || ''}`
  let fates = fatesFromRoots({
    roots,
    maxTier: fateTierCapOf(rootCount),
    seed
  })
  if (!fates.length) {
    fates = fatesFromRoots({ roots: ['wood'], maxTier: 5, seed })
  }
  return fates
}

// ---------- 子嗣修炼加成 ----------

/**
 * 子嗣的本命列表（解析后的底材快照数组；新档读 id 引用，老档读完整对象 / 单件 fate 兜底）。
 */
export const childFatesOf = child => {
  const refs =
    Array.isArray(child?.fates) && child.fates.length
      ? child.fates
      : child?.fate
        ? [child.fate]
        : []
  return refs.map(fateDefOf).filter(Boolean)
}

/** 单条本命引用 → 展示名（字符串 id / 老完整对象都吃）；无效返回 `''` */
export const fateNameOf = ref => fateDefOf(ref)?.name || ''

/**
 * 子嗣的灵根元素数组（去重、保持顺序）。
 *
 * B③（2026-12-26）：已故子嗣读档后会清掉 `roots`（与 `fates[].fateElement` 逐条一致、
 * 纯冗余）；这里统一兜底成「有 roots 用 roots，缺失则从本命反推」。
 * 真档 5,543 条已故子嗣核对：roots 与 fates 反推结果（含顺序）逐条相等。
 */
export const offspringRootElementsOf = child => {
  const direct = Array.isArray(child?.roots) ? [...new Set(child.roots.filter(Boolean))] : []
  if (direct.length) return direct
  return [...new Set(childFatesOf(child).map(fate => fate?.fateElement || fate?.element).filter(Boolean))]
}

/** UI 用：`饕餮纹白玉牌、青玉剑`；没有本命 → `—` */
export const fateLabelOf = child => {
  const names = childFatesOf(child)
    .map(fate => fate?.name)
    .filter(Boolean)
  return names.length ? names.join('、') : '—'
}

// ---------- 词条效果（P60 前置，2026-10-30）----------
//
// **公式先行、数值后填**：
//   词条数值 = 每条词条自己的 `effect`（按通道取），**不再按稀有度换算**；
//   `effect` 缺省 / 老档只有 `{id,name,grade}` → 该条贡献 **0**。
//
// 通道（2026-10-30 定）：
//   · `cultivation`  → 修炼速度（子嗣给桂冈的加成、子嗣自己的日增都读它）
//   · `combat`       → 战斗面板（P60 填，当前不消费）
//   · `specialty`    → 装备专精（P60 填：细类 ×1.2 / 大类 ×1.1，取最高不叠乘）
//   · `job`          → 家族岗位产出（P60 填：匹配岗位 +10%）
//   · 无 / null      → 纯展示（搞笑词条）
//
// ⚠ **稀有度 `grade` 只管抽卡**（抽几条、抽到几档），**不等于任何数值**。
//   旧口径 `TUNING.bonus.traitCoef[grade]` 已作废。

/** 某条词条在某个通道上的数值；没有就是 0（**不是乘 0，是不参与**） */
export const traitEffectOf = (trait, channel = 'cultivation') => {
  const effect = trait?.effect
  if (!effect || typeof effect !== 'object') return 0
  const value = Number(effect[channel])
  return Number.isFinite(value) ? Math.max(value, 0) : 0
}

/** 一组词条在某个通道上的**累加**（子嗣身上通常 0~4 条） */
export const traitEffectSumOf = (traits, channel = 'cultivation') =>
  (traits || []).reduce((sum, trait) => sum + traitEffectOf(trait, channel), 0)

/** 某条词条对某个**功法类别**的熟练度加成（`effect.art[kind]`） */
export const traitArtOf = (trait, kind) => {
  const art = trait?.effect?.art
  if (!art || typeof art !== 'object') return 0
  const value = Number(art[kind])
  return Number.isFinite(value) ? Math.max(value, 0) : 0
}

/** 一组词条对某个功法类别的**累加** */
export const traitArtSumOf = (traits, kind = 'mind') =>
  (traits || []).reduce((sum, trait) => sum + traitArtOf(trait, kind), 0)

/** 词条上的专精描述；不是专精词条返回 null */
export const specialtyOf = trait => {
  const sp = trait?.effect?.specialty
  if (!sp || typeof sp !== 'object') return null
  const coef = Number(sp.coef)
  if (!Number.isFinite(coef) || coef <= 1) return null
  if ((sp.kind !== 'type' && sp.kind !== 'group') || !sp.key) return null
  return { kind: sp.kind, key: String(sp.key), coef }
}

const SPECIALTY_GROUP_OF_TYPE = Object.entries(SPECIALTY_GROUPS).reduce(
  (map, [group, types]) => {
    for (const type of types) map[type] = group
    return map
  },
  {}
)

/**
 * 一组词条对某件装备的专精系数（**取最高、不叠乘**）。
 * 器型先过 `SPECIALTY_TYPE_ALIAS`（物品池的「飞剑」按「剑」算）。
 */
export const specialtyCoefOf = (traits, itemType) => {
  if (!itemType) return 1
  const type = SPECIALTY_TYPE_ALIAS[itemType] || itemType
  const group = SPECIALTY_GROUP_OF_TYPE[type]
  let best = 1
  for (const trait of traits || []) {
    const sp = specialtyOf(trait)
    if (!sp) continue
    if (sp.kind === 'type' && sp.key === type) best = Math.max(best, sp.coef)
    else if (sp.kind === 'group' && group && sp.key === group) best = Math.max(best, sp.coef)
  }
  return best
}

/**
 * 子嗣专精系数（M4 第 0 组，2026-12-24）：老档 `traits` + 新制 `traitSet` 二级取最高。
 * 被夺走的二级不计；判定规则与 `specialtyCoefOf` 完全一致（细类 ×1.2 / 大类 ×1.1，取最高不叠乘）。
 */
export const offspringSpecialtyCoefOf = (child, itemType) => {
  if (!itemType) return 1
  let best = specialtyCoefOf(child?.traits, itemType)
  const type = SPECIALTY_TYPE_ALIAS[itemType] || itemType
  const group = SPECIALTY_GROUP_OF_TYPE[type]
  for (const s of child?.traitSet?.secondaries || []) {
    if (!s || s.robbed) continue
    const sp = usefulEntryOf(s)?.specialty
    if (!sp) continue
    const coef = Number(sp.coef) || 1
    if (sp.kind === 'type' && sp.key === type) best = Math.max(best, coef)
    else if (sp.kind === 'group' && group && sp.key === group) best = Math.max(best, coef)
  }
  return best
}

/**
 * 桂冈传承专精（返回的是 `{kind,key,coef}` 记录，不是词条对象）。
 * 与 `specialtyCoefOf` 同一套取最高规则 —— 两边别各写一套判定。
 */
export const specialtyCoefForType = (specialties, itemType) => {
  if (!itemType) return 1
  const type = SPECIALTY_TYPE_ALIAS[itemType] || itemType
  const group = SPECIALTY_GROUP_OF_TYPE[type]
  let best = 1
  for (const sp of specialties || []) {
    if (!sp) continue
    if (sp.kind === 'type' && sp.key === type) best = Math.max(best, sp.coef)
    else if (sp.kind === 'group' && group && sp.key === group) best = Math.max(best, sp.coef)
  }
  return best
}

/**
 * 词条的**一句话效果**（UI / 传承词条列表用）。
 * 通道优先级与存档里一致：修行 → 战力 → 岗位 → 功法 → 专精 → 闲趣。
 */
export const traitEffectLabelOf = trait => {
  const pct = value => `${Math.round(Number(value) * 100)}%`
  const cultivation = traitEffectOf(trait, 'cultivation')
  if (cultivation > 0) return `修行 ${pct(cultivation)}`
  const combat = traitEffectOf(trait, 'combat')
  if (combat > 0) return `战力 ${pct(combat)}`
  const job = traitEffectOf(trait, 'job')
  if (job > 0) return `岗位产出 ${pct(job)}`
  const art = trait?.effect?.art
  if (art && typeof art === 'object') {
    for (const [kind, label] of Object.entries(ART_KINDS)) {
      const value = Number(art[kind])
      if (Number.isFinite(value) && value > 0) return `${label}熟练 ${pct(value)}`
    }
  }
  const sp = specialtyOf(trait)
  if (sp) return `${sp.key}装备 +${Math.round((Number(sp.coef) || 1) * 100 - 100)}%`
  return '无效果'
}

/** 子嗣自身大境界的 token cap 档位（`qi` / `foundation` / `core` / `nascent`） */
export const offspringTraitRealmTierOf = child =>
  realmTierOf(Math.max(Math.floor(Number(child?.realmLevel) || 1), 1))

/**
 * 子嗣新制词条（`traitSet`）的通道生效值表（M4 第 0 组，2026-12-24）。
 *   · 被夺走的二级不计（桂冈抢走后子嗣侧当场失效）
 *   · cap 按**子嗣自己**大境界取；与桂冈侧（`gangTraitBonusOf`）各自独立、互不挤占
 */
export const offspringTraitChannelsOf = child =>
  summarizeChildTraitSetOf(child, { realmTier: offspringTraitRealmTierOf(child) }).channels

/** 子嗣新制词条在某通道上的生效值（无 / 被夺 → 0） */
export const offspringTraitChannelValueOf = (child, channel) =>
  Number(offspringTraitChannelsOf(child)[channel]?.value) || 0

/** 单个子嗣的加成。无灵根 → 0（词条与本命都不作数）；原作口径只吃灵根系数 × 词条修行系数 */
export const offspringBonusOf = ({ child } = {}) => {
  if (!child?.hasRoot) return 0
  const rootCoef = TUNING.bonus.rootCountCoef[child.rootCount] ?? 0
  const traitCoef =
    1 +
    traitEffectSumOf(child.traits, 'cultivation') +
    offspringTraitChannelValueOf(child, 'u_cultivation')
  return rootCoef * traitCoef
}

/** 宿主大境界 → 软上限 cap（未知境界按练气 2.0 兜底） */
export const bonusCapOf = tier => TUNING.bonus.softCap[tier] ?? TUNING.bonus.softCap.qi

/**
 * 软上限：`cap × (1 − e^(−原始/cap))`（设计 §9.1）。
 *   raw = cap     → 63.2%
 *   raw = 2 × cap → 86.5%
 *   raw = 3 × cap → 95%
 * 负值/NaN 一律按 0；cap 非法时回落到练气档。
 */
export const applyBonusSoftCap = (raw, cap = TUNING.bonus.softCap.qi) => {
  const c = Number(cap) > 0 ? Number(cap) : TUNING.bonus.softCap.qi
  const r = Math.max(Number(raw) || 0, 0)
  return c * (1 - Math.exp(-r / c))
}

/**
 * 全部子嗣的**原始**加成之和（未套软上限）。
 * UI 用它展示「原始 +X% → 实际 +Y%」，让玩家看得见软上限在起作用。
 * 陨落的子嗣不再提供加成（防御性过滤：调用方通常已传 livingOffspring）。
 */
export const rawChildrenBonus = children =>
  (children || [])
    .filter(c => c.status !== 'fallen' && c.status !== 'passed_away')
    .reduce((s, c) => s + offspringBonusOf({ child: c }), 0)

/**
 * 全部子嗣的加成之和，**末尾套软上限**（设计 §9.1）。
 * @param cap 宿主当前大境界的 cap；不传则按练气 2.0（纯函数层不知道宿主境界）
 */
export const sumChildrenBonus = (children, cap = TUNING.bonus.softCap.qi) =>
  applyBonusSoftCap(rawChildrenBonus(children), cap)

// ---------- 抽奖凡女 ----------

const pickOne = (arr, rng) => arr[Math.min(Math.floor(rng() * arr.length), arr.length - 1)]

/**
 * 妻妾 / 女修配偶名字池（2026-11-19 姓名系统重构）：**50 姓 + 100 单字 + 50 双字**。
 * 每次抽取固定消耗 2 个随机数（姓 1 + 名 1），与旧实现同序 ——
 * 同一 rng 流下位阶 / 好感等后续抽卡结果不变。
 */
const WIFE_GIVEN_POOL = [...WIFE_GIVEN_NAMES.single, ...WIFE_GIVEN_NAMES.double]
const CULTIVATOR_SPOUSE_GIVEN_POOL = [
  ...CULTIVATOR_SPOUSE_NAMES.single,
  ...CULTIVATOR_SPOUSE_NAMES.double
]

const randomWifeNameOf = (surnames, givenPool, rng) =>
  `${pickOne(surnames, rng)}${pickOne(givenPool, rng)}`

/**
 * 原作指定侍妾全名命中率（2026-12-23 #46 第三节）。
 * 仅用于纳妾 `generateMaiden`，不影响女修配偶 `generateSpouse` 与既有 rng 序列。
 */
const ORIGINAL_WIFE_NAME_CHANCE = 0.08

/**
 * 纳妾取名：仍固定消耗 2 个随机数（姓 1 + 名 1），与旧实现同序 ——
 * 同一 rng 流下位阶 / 好感 / 年龄等后续抽卡结果完全不变。
 * 命中 8% 时从 13 位原作指定全名里按第二个数选；已在府中则顺延到下一个，
 * 全占用才退回随机组合名。
 */
const pickMaidenName = (rA, rB, existingNames = []) => {
  const used = new Set(existingNames)
  if (rA < ORIGINAL_WIFE_NAME_CHANCE) {
    const start = Math.min(Math.floor(rB * ORIGINAL_WIFE_NAMES.length), ORIGINAL_WIFE_NAMES.length - 1)
    for (let i = 0; i < ORIGINAL_WIFE_NAMES.length; i++) {
      const candidate = ORIGINAL_WIFE_NAMES[(start + i) % ORIGINAL_WIFE_NAMES.length]
      if (!used.has(candidate)) return candidate
    }
  }
  return `${SURNAMES[Math.min(Math.floor(rA * SURNAMES.length), SURNAMES.length - 1)]}${WIFE_GIVEN_POOL[Math.min(Math.floor(rB * WIFE_GIVEN_POOL.length), WIFE_GIVEN_POOL.length - 1)]}`
}

/** 按权重表抽一个键（键是位阶号，返回 number） */
const weightedPick = (weights, rng) => {
  const entries = Object.entries(weights)
  const total = entries.reduce((s, [, w]) => s + w, 0)
  const r = rng() * total
  let acc = 0
  for (const [key, w] of entries) {
    acc += w
    if (r < acc) return Number(key)
  }
  return Number(entries[entries.length - 1][0])
}

/**
 * 随机生成一位侍妾（纳妾入宅用）。
 *
 * **按境界换池**（P55-b）：练气期抽 P1–P3 凡女（好感 30~60）；
 * 筑基后抽 P9 练气女修（好感 50~80，`pregCoef 0.5`、寿元 120 岁）。
 *
 * @param ascended 是否筑基以上（`realm.isAscendedLevelOf`，由 store 传进来）
 * @param existingNames 已在府中的侍妾姓名，用于原作指定名避重（不改 rng 消耗）
 */
export const generateMaiden = ({ seq = 1, rng = Math.random, now = 0, ascended = false, existingNames = [] } = {}) => {
  const G = TUNING.gacha
  const cultivator = !!ascended
  const [lo, hi] = cultivator ? G.cultivatorAffinityRange : G.affinityRange
  const entryAge = rollEntryAge(rng)
  const cycle = rollWifeCycle(rng)
  // 池子里有哪些位阶由 TUNING 决定；仍按位阶取轨（寿元 / 刻度 / pregCoef 都按 rank 派生）
  const rank = weightedPick(cultivator ? G.cultivatorRankWeights : G.rankWeights, rng)
  const perYear = wifeDaysPerYearOf({ rank }) * GAME_SECONDS_PER_DAY
  const id = `w_${seq}`
  const name = pickMaidenName(rng(), rng(), existingNames)
  return newWife({
    id,
    name,
    rank,
    affinity: Math.round(lo + rng() * (hi - lo)),
    origin: 'gacha',
    sourceDetail: cultivator ? '筑基后纳妾' : '抽奖所得',
    // 生命周期 / 经期（2026-10-19；女修轨 2026-10-20）
    entryAgeYears: entryAge,
    birthTime: Number(now) - entryAge * perYear,
    // 寿元实时派生（含 ±5% 随机），存档字段只是快照 —— 见 `wifeLifespanOf`
    lifespanYears: wifeLifespanOf({ id, name, rank }),
    cycleStartTime: Number(now) - Math.floor(rng() * cycle.cycleDays) * GAME_SECONDS_PER_DAY,
    cycleDays: cycle.cycleDays,
    periodDays: cycle.periodDays
  })
}

// ---------- 展示用小工具 ----------

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/** 阿拉伯数字 → 中文数字（子嗣命名「桂十二」用）。100 以上原样返回 */
export const cnNumeral = n => {
  const v = Math.max(Math.floor(Number(n) || 0), 0)
  if (v <= 10) return v === 10 ? '十' : CN_DIGITS[v]
  if (v < 20) return `十${CN_DIGITS[v - 10]}`
  if (v < 100) {
    const tens = Math.floor(v / 10)
    const ones = v % 10
    return `${CN_DIGITS[tens]}十${ones ? CN_DIGITS[ones] : ''}`
  }
  return String(v)
}

/**
 * 子嗣命名：桂大 / 桂二 / … / 桂十二。
 * 长子叫「大」不是「一」—— 设计 §13.3 的谱系里是「桂大、桂二、桂四」。
 *
 * ⚠ **2026-11-19 起不再用于取名**：凡人俗名改成 `桂大郎 / 桂二娘`（带「郎 / 娘」后缀），
 *   由 `randomOffspringName` 的凡人分支直接生成；本函数只留给老档名字对照 / 外部脚本。
 */
export const offspringNameOf = (surname, seq) =>
  `${String(surname || '桂').charAt(0)}${(Math.floor(Number(seq)) || 1) === 1 ? '大' : cnNumeral(seq)}`

// ---------- 千字文辈分取名（2026-11-06 定稿，2026-11-08 落地）----------
/**
 * 可用辈分字序列（模块加载时算一次，按 `generation` 取第 N 个）。
 *
 * 避讳：`GENERATION_TABOO_SURNAMES`（十三太保 + 义父洪晃的姓）里的字**直接跳过**、
 * 序列压缩 —— 所以「天地玄黄宇宙洪荒」的 **洪被剔除**，荒成为第 7 个可用字。
 * 验算见《模块二》§7.5：天 地 玄 黄 宇 宙 荒 日 月 盈 昃 辰 宿 列 张 寒。
 */
export const GENERATION_USABLE_CHARS = (() => {
  const taboo = new Set(GENERATION_TABOO_SURNAMES)
  const seen = new Set()
  const out = []
  for (const ch of Array.from(GENERATION_CHARS)) {
    if (taboo.has(ch) || seen.has(ch)) continue
    seen.add(ch)
    out.push(ch)
  }
  return out
})()

/**
 * 第 N 代（`generation`，1 = 子辈）的辈分字。
 * 超出千字文可用字数时取模兜底（626 人口到不了，纯防御）。
 */
export const generationCharOf = (generation = 1) => {
  const n = Math.max(Math.floor(Number(generation) || 1), 1)
  return GENERATION_USABLE_CHARS[(n - 1) % GENERATION_USABLE_CHARS.length] || '天'
}

// ---------- 子嗣取名（2026-11-19 姓名系统重构，《模块二》§7.5）----------
/**
 * 原作指定名（作者预留通道）：出生起名**之前**按「父 / 母 / 代数 / 性别」匹配，
 * 命中直接返回指定名，并自然占用该代的重名名额。`SPECIAL_NAMES` 留空是正常状态。
 *
 * ⚠ `motherId` 优先于 `motherName`（50 姓 × 150 名的池子仍可能撞名，id 才稳）；
 *   `generation` / `gender` 不填 = 不限制。
 */
export const specialNameOf = (
  { fatherName = '', motherId = '', motherName = '', generation = 1, gender = 'male' } = {},
  table = SPECIAL_NAMES
) => {
  const f = String(fatherName || '')
  const mId = String(motherId || '')
  const mName = String(motherName || '')
  const gen = Math.max(Math.floor(Number(generation) || 1), 1)
  for (const entry of table || []) {
    if (!entry?.name) continue
    if (entry.generation != null && Math.floor(Number(entry.generation) || 1) !== gen) continue
    if (entry.gender && entry.gender !== gender) continue
    if (entry.motherId && String(entry.motherId) !== mId) continue
    if (!entry.motherId && entry.motherName && String(entry.motherName) !== mName) continue
    if (entry.fatherName && String(entry.fatherName) !== f) continue
    return String(entry.name)
  }
  return null
}

/** 同一个生母？`motherId` 有就用 id（孙辈没有 motherId，退回 motherName） */
export const sameMotherOf = (child, { motherId = '', motherName = '' } = {}) => {
  if (!child) return false
  const mId = String(motherId || '')
  if (mId) return String(child.motherId || '') === mId
  const mName = String(motherName || '')
  return !!mName && String(child.motherName || '') === mName
}

/**
 * 同房同代计数键（离线索引的排行计数器用；**不做对象键、不拼 id 以外的东西**）。
 *
 * 2026-12-26 修：**一代（祖房，桂冈亲生）统一归 0 号桶** —— 一代条目自身存的是
 * 各自将立的房号（1 = 长房、2 = 二房…），但取名排行按「全部一代孩子」计，
 * 不能按存储房号拆开；孙辈及以下才按父系 `branchNo` 分桶。
 */
export const mortalRankKeyOf = ({ branchNo = 0, generation = 1 } = {}) => {
  const gen = Math.max(Math.floor(Number(generation) || 1), 1)
  const branch = gen <= 1 ? 0 : Math.max(Math.floor(Number(branchNo) || 0), 0)
  return `${branch}|${gen}`
}

/**
 * 在线口径：下一胎的**本房排行** = 全族里「同房 + 同代」的条目数 + 1。
 *
 * 2026-12-22 用户拍板：房是**父系分支**（某位男性祖先的儿子及其男性后代），
 * 排行按本房、不按生母 —— 桂冈的子女同属祖房（`generation = 1`）统一排行，
 * 各房（`branchNo ≥ 1`）的孙辈及以下在本房内各自从「大」起排。
 *
 * 2026-12-26 修：**一代（祖房）忽略 `branchNo` 过滤**，按全部一代孩子计数 ——
 * 一代条目自身存储的房号是 1、2、3…（各自立的房），如果按它分桶，祖房永远
 * 数不到人、排行恒为 1（全叫「桂大郎 / 桂大娘」）。孙辈及以下仍按 `branchNo`。
 *
 * ⚠ 含修士、含已故：修士兄弟占号，死一个孩子序号不回退。
 */
export const nextMortalRankOf = (list, { branchNo = 0 } = {}, generation = 1) => {
  const gen = Math.max(Math.floor(Number(generation) || 1), 1)
  const branch = Math.max(Math.floor(Number(branchNo) || 0), 0)
  const firstGen = gen <= 1
  let count = 0
  for (const child of list || []) {
    if (!child) continue
    if (Math.max(Math.floor(Number(child.generation) || 1), 1) !== gen) continue
    if (!firstGen && Math.max(Math.floor(Number(child.branchNo) || 0), 0) !== branch) continue
    count += 1
  }
  return count + 1
}

/** 中文大写数字（池子耗尽兜底用：「桂天赐贰」）。100 以上原样返回 */
const CN_UPPER_DIGITS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']
export const cnUpperNumeral = n => {
  const v = Math.max(Math.floor(Number(n) || 0), 0)
  if (v < 10) return CN_UPPER_DIGITS[v]
  if (v < 20) return `拾${CN_UPPER_DIGITS[v - 10]}`
  if (v < 100) {
    const tens = Math.floor(v / 10)
    const ones = v % 10
    return `${CN_UPPER_DIGITS[tens]}拾${ones ? CN_UPPER_DIGITS[ones] : ''}`
  }
  return String(v)
}

/**
 * 凡人俗名后缀惯例（2026-12-22 用户拍板：本房惯例 + 性别，十组以上）。
 * 第 0 组固定给祖房（桂冈本房，子女都用郎 / 娘）；其余各组按房号顺次分给各房，
 * 同一房的后代共用一组，跨房一眼可辨出身。
 */
export const MORTAL_SUFFIX_PAIRS = [
  { male: '郎', female: '娘' }, // 祖房：桂冈亲生
  { male: '猪', female: '丫' },
  { male: '宝', female: '妞' },
  { male: '狗', female: '妮' },
  { male: '牛', female: '花' },
  { male: '虎', female: '翠' },
  { male: '蛋', female: '妹' },
  { male: '哥', female: '姐' },
  { male: '福', female: '喜' },
  { male: '安', female: '宁' },
  { male: '柱', female: '兰' },
  { male: '山', female: '梅' },
  { male: '石', female: '玉' },
  { male: '锁', female: '环' }
]

/** 房号 → 本房惯用后缀（男 / 女）；0 = 祖房固定郎 / 娘，房号超出组数则循环其余组 */
export const mortalSuffixOf = ({ branchNo = 0, gender = 'male' } = {}) => {
  const n = Math.max(Math.floor(Number(branchNo) || 0), 0)
  const pool = MORTAL_SUFFIX_PAIRS
  const pair = n === 0 ? pool[0] : pool[1 + ((n - 1) % (pool.length - 1))]
  return gender === 'female' ? pair.female : pair.male
}

/** 支脉房号 → 标签：1 = 长房 / 2 = 二房 / 3 = 三房 …（0 = 未回填，返回空串）；仅家族树聚合节点用 */
export const branchLabelOf = branchNo => {
  const n = Math.max(Math.floor(Number(branchNo) || 0), 0)
  if (!n) return ''
  return n === 1 ? '长房' : `${cnNumeral(n)}房`
}

/**
 * 名单 / 家族树展示名：直接返回子嗣名字。
 * 2026-12-26 起**不再附房号标签**（` · 长房` 方案撤回）；`branchNo` 只用于家族树
 * 聚合节点（`branchLabelOf`）与排行/后缀计算，不再拼进个人名字里。
 */
export const offspringDisplayNameOf = child => String(child?.name || '')

/**
 * 改名查重口径（2026-11-19 立，2026-12-22 随父系房号口径调整，2026-12-26 起不再显示房号标签）：
 *   · 修士：**同代互斥**（跨代辈分字不同，天然不重名）；
 *   · 凡人：**同房同代互斥**（跨房重名合法；一代（祖房）不论存储房号，统一按祖房同代互斥）。
 */
export const offspringNameConflictOf = (a, b) => {
  if (!a || !b || a === b || (a.id && a.id === b.id)) return false
  if (!a.name || String(a.name) !== String(b.name)) return false
  const genOf = c => Math.max(Math.floor(Number(c.generation) || 1), 1)
  if (genOf(a) !== genOf(b)) return false
  if (a.hasRoot) return !!b.hasRoot
  if (b.hasRoot) return false
  // 一代（祖房）统一归 0 桶；孙辈及以下按父系房号（与 mortalRankKeyOf 同口径）
  const branchOf = c => (genOf(c) <= 1 ? 0 : Math.max(Math.floor(Number(c.branchNo) || 0), 0))
  return branchOf(a) === branchOf(b)
}

/**
 * 老档子嗣没有 `gender` 字段（2026-10-18 之前）。读档时按 id+name 做 FNV-1a
 * 稳定哈希补一个 —— **不能每次刷新重掷**，否则同一名子嗣的性别会来回变。
 * 新档不走这里。
 */
/** FNV-1a 32 位整数哈希。老档补字段一律用它，**不要用 Math.random**。 */
const stableHash = seed => {
  let hash = 2166136261
  const text = String(seed || '')
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** 稳定映射到 [0,1) */
export const stableUnit = seed => stableHash(seed) / 4294967296

export const legacyOffspringGender = child =>
  stableHash(`${child?.id || ''}|${child?.name || ''}`) % 2 === 0 ? 'male' : 'female'

/**
 * 给子嗣起名（《模块二》§7.5，2026-11-18 重设计 / 2026-11-19 落地）。
 *
 *   · **有灵根**（`hasRoot`）= 姓 + 千字文辈分字 + 单字名（桂天赐），同代不重名；
 *   · **无灵根** = 姓 + **本房排行** + **本房惯例后缀**（桂大郎 / 桂大猪 / 桂二丫 …），
 *     排行按父系房号 + 代计数，后缀按房号惯例 + 性别取（祖房固定郎 / 娘）；
 *   · `SPECIAL_NAMES` 命中 → 直接返回指定名（作者预留通道，优先于上面两条）。
 *
 * ⚠ 修士与凡人名字形态不同，所以**凡人允许跨房重名**（2026-12-26 起不再附房号标签，
 *   跨房同名不靠展示区分）。
 * ⚠ 老档子嗣**不改名**（桂青云 / 桂天 1761 保留是预期行为），只有新生走这条路。
 *
 * @param {string} fatherName 父方道号，取首字作姓
 * @param {{
 *   existing?: string[]|Set<string>, existingCount?: number|null, rng?: () => number,
 *   gender?: 'male'|'female', generation?: number, hasRoot?: boolean,
 *   motherId?: string, motherName?: string, birthRank?: number, branchNo?: number
 * }} options
 *   `birthRank` = 本房同代已生数 + 1（在线 `nextMortalRankOf` / 离线索引计数器）；
 *   不传按 1 处理。**`hasRoot` 缺省 = false（凡人）—— 调用方必须显式传**。
 *   `branchNo` = **取名用本房编号**：一代（祖房 / 桂冈亲生）传 0；孙辈及以下传父系房号。
 *   （一代条目自身存储的房号是 1、2、3…，那是立房用的；即便误传，函数内也会把
 *   `generation ≤ 1` 统一按祖房 0 处理，后缀恒为郎 / 娘。）
 */
export const randomOffspringName = (
  fatherName = '桂',
  {
    existing = [],
    existingCount = null,
    rng = Math.random,
    gender = 'male',
    generation = 1,
    hasRoot = false,
    motherId = '',
    motherName = '',
    birthRank = 1,
    branchNo = 0,
    // 作者指定名表（断言可注入；线上永远用数据层的 `SPECIAL_NAMES`）
    specialNames = SPECIAL_NAMES
  } = {}
) => {
  const family = String(fatherName || '桂').charAt(0) || '桂'
  const g = gender === 'female' ? 'female' : 'male'
  const gen = Math.max(Math.floor(Number(generation) || 1), 1)

  const special = specialNameOf(
    {
      fatherName: String(fatherName || ''),
      motherId,
      motherName,
      generation: gen,
      gender: g
    },
    specialNames
  )
  if (special) return special

  // 凡人俗名：本房排行由调用方给（同房同代序号天然唯一），**不做查重**。
  if (!hasRoot) {
    const rank = Math.max(Math.floor(Number(birthRank) || 1), 1)
    const numeral = rank === 1 ? '大' : cnNumeral(rank)
    // 2026-12-26 修：一代（祖房 / 桂冈亲生）一律用祖房后缀（郎 / 娘）；
    // 条目自身存的 branchNo = 1、2…（立房号）不能串成长房/二房后缀。
    const mortalBranch = gen <= 1 ? 0 : Math.max(Math.floor(Number(branchNo) || 0), 0)
    return `${family}${numeral}${mortalSuffixOf({ branchNo: mortalBranch, gender: g })}`
  }

  const genChar = generationCharOf(gen)
  const pool = SINGLE_NAME_CHARS[g] || SINGLE_NAME_CHARS.male
  const N = TUNING.offspring
  // ⚠ P62（2026-11-14）：离线重放把索引里常驻的 `Set` 直接传进来 —— 4,000 人规模下
  //   每生一个就 `map` + `new Set` 一遍是 O(n²)，金丹长档实测占诞生耗时的大头。
  //   `existingCount` = 全族条目数（`off.list.length`），只给兜底分支的起始序号用。
  const taken =
    existing instanceof Set ? existing : new Set((existing || []).map(name => String(name || '')))
  const existingTotal =
    existingCount == null
      ? existing instanceof Set
        ? existing.size
        : (existing || []).length
      : Number(existingCount) || 0

  // 单字名：随机取字，凑成「姓 + 辈分字 + 字」；撞名就换一个再试
  for (let i = 0; i < N.nameAttempts; i += 1) {
    const given = pickOne(pool, rng)
    // 避开「桂天天」这种辈分字与单字重字的组合
    if (given === genChar) continue
    const candidate = `${family}${genChar}${given}`
    if (!taken.has(candidate)) return candidate
  }

  // 兜底（设计 §7.5）：单字池同代用尽 → 单字 + 中文大写数字（桂天赐贰），
  // 「极度异常」标记只在文档里；**暂不解禁双字名**。
  let given = pickOne(pool, rng)
  if (given === genChar) given = pickOne(pool, rng)
  const prefix = `${family}${genChar}${given}`
  let seq = existingTotal + 1
  while (taken.has(`${prefix}${cnUpperNumeral(seq)}`)) seq += 1
  return `${prefix}${cnUpperNumeral(seq)}`
}

/** 游戏秒 → 游戏天（从 0 开始） */
export const gameDayOf = gameSeconds => Math.floor((Number(gameSeconds) || 0) / GAME_SECONDS_PER_DAY)

/**
 * 子嗣年龄（展示用）：一年 365 天、一月 30 天，余数向下取整。
 * 只用于列表展示，不参与任何数值判定 —— 所以不进 TUNING。
 * @returns {{ totalDays:number, years:number, months:number, days:number }}
 */
export const offspringAgeOf = (birthTime, nowGameSeconds) => {
  const elapsed = (Number(nowGameSeconds) || 0) - (Number(birthTime) || 0)
  const totalDays = Math.max(Math.floor(elapsed / GAME_SECONDS_PER_DAY), 0)
  const years = Math.floor(totalDays / 365)
  const months = Math.floor((totalDays % 365) / 30)
  return {
    totalDays,
    years,
    months,
    // 余下的天数要扣掉整年 + 整月，不能直接 totalDays % 30
    days: totalDays - years * 365 - months * 30
  }
}

/**
 * 年龄文案：X 岁 Y 月 / Y 月 / X 天（不足一月按天显示）。
 *
 * ⚠ 这是**旧口径**（一年 365 天），保留给诞生弹窗/日志等不分仙凡的场合。
 *   列表里的「阶段 · 仙龄 · 进度」请用 `formatOffspringGrowth`（仙凡双轨）。
 */
export const formatOffspringAge = (birthTime, nowGameSeconds) => {
  const { totalDays, years, months, days } = offspringAgeOf(birthTime, nowGameSeconds)
  if (years > 0) return `${years} 岁 ${months} 月`
  if (months > 0) return `${months} 月`
  return `${days ?? totalDays} 天`
}

// ---------- 子嗣成长（P14，设计 §7.1）----------

/** 走哪条轨：有灵根 = 仙师（慢轨），无灵根 = 凡人（快轨） */
export const growthTrackOf = child => (child?.hasRoot ? 'immortal' : 'mortal')

/**
 * 子嗣自身词条「成年提前」（`u_child_grow`，M4 第 10 批 C，2026-12-24）：
 * 减向通道的通道值取绝对值当「提前比例」（0~cap 20%）；无词条 / 被桂冈夺走（`robbed`）= 0。
 */
export const offspringGrowSaveOf = child => {
  const raw = Number(offspringTraitChannelValueOf(child, 'u_child_grow')) || 0
  return Math.min(Math.max(-raw, 0), 0.2)
}

/**
 * 子嗣成长边界（天）—— 与 `TUNING.growth.boundaries[track]` 同形；
 * 只把「婚配（`junior` 起点 = 下标 2）」与「成年（`adult` 起点 = 下标 3）」两条边界
 * 按 `offspringGrowSaveOf` 等比提前（取整），上工（10 岁）/ 中年（30 岁）边界不动。
 * 无该词条（老档 / 未抽到 / 被夺走）时原样返回 `boundaries`。
 */
export const offspringGrowthBoundsOf = (child, tuning = TUNING) => {
  const base = tuning.growth.boundaries?.[growthTrackOf(child)] || []
  const save = offspringGrowSaveOf(child)
  if (!(save > 0)) return base
  // 下标对齐 OFFSPRING_STAGES：2 = youth 结束（junior 婚配开始）、3 = junior 结束（adult 成年开始）
  return base.map((b, i) => (i === 2 || i === 3 ? Math.round(b * (1 - save)) : b))
}

/**
 * 子嗣成长快照。
 *
 * @returns {{
 *   track: 'mortal'|'immortal',
 *   totalDays: number,       // 出生至今的游戏天
 *   stageIndex: number,      // 0..5，对应 OFFSPRING_STAGES
 *   stageKey: string,        // 'infant' | 'awaken' | 'youth' | 'junior' | 'adult' | 'elder'
 *   stageName: string,
 *   ageYears: number,        // **仙龄**（向下取整）：两条轨都是 365 天/岁（P55-a）
 *   stageStart: number,      // 本阶段起始天数（含）
 *   stageEnd: number|null,   // 本阶段结束天数（不含）；「中年」为 null
 *   progress: number         // 本阶段进度 0..1（中年恒 1）
 * }}
 */
export const offspringGrowthOf = (child, nowGameSeconds, tuning = TUNING) => {
  const G = tuning.growth
  const track = growthTrackOf(child)
  // 词条新制 M4 第 10 批 C：子嗣「成年提前」可把婚配 / 成年两条边界提前（无词条时与 boundaries 逐位相同）
  const bounds = offspringGrowthBoundsOf(child, tuning)
  const perAge = G.daysPerAge[track]
  const elapsed = Math.max((Number(nowGameSeconds) || 0) - (Number(child?.birthTime) || 0), 0)
  const totalDays = Math.floor(elapsed / GAME_SECONDS_PER_DAY)

  // 找第一个「totalDays < 边界」的阶段；都越过了就是「中年」
  let idx = bounds.findIndex(b => totalDays < b)
  if (idx < 0) idx = OFFSPRING_STAGES.length - 1

  const stageStart = idx === 0 ? 0 : bounds[idx - 1]
  const stageEnd = idx < bounds.length ? bounds[idx] : null
  return {
    track,
    totalDays,
    stageIndex: idx,
    stageKey: OFFSPRING_STAGES[idx].key,
    stageName: OFFSPRING_STAGES[idx].name,
    ageYears: Math.floor(totalDays / perAge),
    stageStart,
    stageEnd,
    progress: stageEnd ? Math.min((totalDays - stageStart) / (stageEnd - stageStart), 1) : 1
  }
}

/** 阶段文案：`少年 · 9 岁 · 135/180 天`（中年没有终点，只显示仙龄） */
export const formatOffspringGrowth = (child, nowGameSeconds, tuning = TUNING) => {
  const g = offspringGrowthOf(child, nowGameSeconds, tuning)
  return g.stageEnd == null
    ? `${g.stageName} · ${g.ageYears} 岁`
    : `${g.stageName} · ${g.ageYears} 岁 · ${g.totalDays}/${g.stageEnd} 天`
}

// ---------- 子嗣寿命与寿终（B1，设计 §15.5）----------

/** 是否在世：战死（fallen）与老死（passed_away）都不算；条目保留给家族树 */
export const isAliveOffspringOf = child =>
  !!child && child.status !== 'fallen' && child.status !== 'passed_away'

/**
 * B③（2026-12-26）：已故子嗣清不再用字段 —— 只留家族树 / 名册骨架。
 *
 * 清：配偶四件套 / 装备槽 / 词条（`traitSet` + 旧 `traits`）/ 突破时间线 / `roots`。
 * 留：身份（id / name / gender / 代 / 房号 / 父母）、状态与死因（status / diedAtSeconds /
 *     deathFloor / killerName）、灵根结果（hasRoot / rootCount / quality / fates）、
 *     childrenIds 等家族树与名册展示所需。
 *
 * ⚠ 装备不能在这里静默丢：调用方必须先 `returnOffspringEquipmentOnDeath(child)` 把遗物
 *   退回背包（方案 A，2026-12-25），再调本函数；否则就是吞玩家物品。
 * ⚠ `roots` 可由 `fates[].fateElement` 完全派生，展示侧走 `offspringRootElementsOf` 兜底。
 *
 * @returns {boolean} 是否实际删掉了字段（调用方据此决定是否强制落盘）
 */
export const clearDeceasedOffspringFieldsOf = child => {
  if (!child || isAliveOffspringOf(child)) return false
  let changed = false
  for (const key of [
    'spouse',
    'spouseStatus',
    'spouseStatusEndTime',
    'spousePregnancyStartTime',
    'equipment',
    'traitSet',
    'traits',
    'realmBreakthroughs',
    'roots'
  ]) {
    if (key in child) {
      delete child[key]
      changed = true
    }
  }
  return changed
}

/**
 * E（2026-12-26）：已故子嗣**归档骨架** —— 最近 {@link DECEASED_RECENT_FULL_GENERATIONS} 代保留完整，
 * 更早世代的已故子嗣只留 20 个「身份 / 生死 / 父母 + 灵根结果」字段。
 *
 * 留（20 键，见 {@link DECEASED_SKELETON_KEYS}）：
 *   · 身份世系：id / name / gender / generation / branchNo / lineage / 父母 id 与名
 *   · 生死：birthTime / status / diedAtSeconds / passedAwayAt / deathFloor / killerName
 *   · 灵根结果：hasRoot / rootCount / fates / realmLevel
 *
 * 砍（只在生前有意义、或只给详情卡看的字段）：
 *   job / jobProgress / jobHerbProgress / jobForgeProgress / expeditionMode / expeditionCredit /
 *   injuryDays / lifespanWarned / spousePregnancyDays / spousePregnancyRecoveryDays / traitsRobbed /
 *   factionTaskId / achievementIds / cultivation / motherRankAtBirth / libraryArtId / childrenIds / quality
 *
 * ⚠ 为什么必须保留 hasRoot / rootCount / fates / realmLevel（虽然它们也占 ~0.5MB）：
 *   · 出生计数（`buildBirthCountersOf`）按全族 list 统计 rooted / anyDoubleRoot / anyTripleRoot /
 *     anyBeastFate / anyPlantFate，砍了会让未来新生子嗣重拿「灵根 / 本命」类子嗣成就（多进气运轮盘抽数）；
 *   · `offspringRewardActive`（前 5 个灵根一代子嗣的受孕奖励期）与结局里程碑「首位灵根子嗣」
 *     都需要 `hasRoot` 判定；
 *   · 名册 / 家族树 / 详情卡的境界、灵根、本命展示全靠这 4 个字段。
 *   砍掉这几个字段属产出判定改动，须先登 R 并补计数快照，不在本批范围。
 *
 * ⚠ 只在**读档归一化**调用（`normalizeInnerCourtOnLoad`）：死亡结算（`_retireOffspringAt` /
 *   `markOffspringFallen`）之后还有英烈祠牌位（`recordSecretRealmDeaths` 读 quality / fates /
 *   realmLevel）与讣告横幅，不能在结算当场删字段。
 *
 * @returns {boolean} 是否实际删掉了字段
 */
export const DECEASED_RECENT_FULL_GENERATIONS = 3

/** 已故归档骨架保留的字段（顺序即文档顺序，便于 diff） */
export const DECEASED_SKELETON_KEYS = [
  'id',
  'name',
  'gender',
  'generation',
  'branchNo',
  'lineage',
  'fatherId',
  'fatherName',
  'motherId',
  'motherName',
  'birthTime',
  'status',
  'diedAtSeconds',
  'passedAwayAt',
  'deathFloor',
  'killerName',
  'hasRoot',
  'rootCount',
  'fates',
  'realmLevel'
]

const DECEASED_SKELETON_KEY_SET = new Set(DECEASED_SKELETON_KEYS)

/**
 * 骨架化代数阈值：`generation < 返回值` 的已故子嗣才是归档目标
 * （= 全族最高代 − 保留代数 + 1；返回值 ≤ 1 时没有人的代低于它，即不骨架化）。
 */
export const deceasedSkeletonBelowGenerationOf = (
  list,
  keepRecent = DECEASED_RECENT_FULL_GENERATIONS
) => {
  let maxGen = 1
  for (const child of list || []) {
    const g = Math.floor(Number(child?.generation) || 1)
    if (g > maxGen) maxGen = g
  }
  return maxGen - Math.max(Math.floor(Number(keepRecent)) || 0, 0) + 1
}

/** 该子嗣是否落在归档骨架范围（已故 且 代低于阈值） */
export const isDeceasedSkeletonTargetOf = (child, belowGeneration) =>
  !!child &&
  !isAliveOffspringOf(child) &&
  Math.floor(Number(child.generation) || 1) < Number(belowGeneration)

/**
 * 把一名「已故且代低于阈值」的子嗣压缩成归档骨架（就地删字段）。
 * 在世子嗣 / 已故但属最近 N 代 / 已骨架化过的条目一律不动（幂等返回 false）。
 *
 * @returns {boolean} 是否实际删掉了字段
 */
export const slimDeceasedOffspringToSkeletonOf = (child, belowGeneration) => {
  if (!isDeceasedSkeletonTargetOf(child, belowGeneration)) return false
  let changed = false
  for (const key of Object.keys(child)) {
    if (!DECEASED_SKELETON_KEY_SET.has(key)) {
      delete child[key]
      changed = true
    }
  }
  return changed
}

/** 子嗣当前仙龄（岁，可为小数）；缺 birthTime 返回 null。两轨都是 365 天/岁（P55-a） */
export const offspringAgeYearsOf = (child, nowGameSeconds, tuning = TUNING) => {
  const birth = Number(child?.birthTime)
  if (!Number.isFinite(birth)) return null
  const perAge = (tuning.growth.daysPerAge?.[growthTrackOf(child)] ?? 365) * GAME_SECONDS_PER_DAY
  return Math.max(0, (Number(nowGameSeconds) - birth) / perAge)
}

/**
 * 子嗣寿元（仙龄岁，**含 ±5% 随机**）。
 *
 * 分档按**当前境界实时同步**（§15.5）：未启灵 / 无灵根走凡人档，
 * `1~10` 练气 120、`11~14` 筑基 200、`15~18` 结丹 500。
 * 所以要判寿终必须**先修炼突破、再判**（见 `advanceInnerCourtDay` 的调用顺序）。
 */
export const offspringLifespanOf = (child, tuning = TUNING) => {
  const L = tuning.lifecycle
  const table = L.offspringLifespan || {}
  const level = Math.floor(Number(child?.realmLevel) || 0)
  const tier = level > 0 ? realmTierOf(level) : 'mortal'
  const base = Number(table[tier]) || Number(table.mortal) || Number(L.mortalLifespan) || 80
  // 词条新制 M4 第 10 批 C：子嗣自身「子嗣寿元」（`u_child_lifespan`，cap +20%；被桂冈夺走即归零）
  const lifespanBonus = Math.max(Number(offspringTraitChannelValueOf(child, 'u_child_lifespan')) || 0, 0)
  return base * (1 + lifespanJitterOf(child?.id, child?.name, tuning)) * (1 + lifespanBonus)
}

/** 寿元是否已进入预告线（90%，且还没死）—— 第 1 档红点 + 流水一行 */
export const isOffspringLifespanWarningOf = (child, nowGameSeconds, tuning = TUNING) => {
  if (!isAliveOffspringOf(child)) return false
  const age = offspringAgeYearsOf(child, nowGameSeconds, tuning)
  if (age == null) return false
  const ratio = Number(tuning.lifecycle.lifespanWarnRatio) || 0.9
  return age >= offspringLifespanOf(child, tuning) * ratio
}

/** 是否已到寿元（判寿终的唯一口径） */
export const isOffspringLifespanOverOf = (child, nowGameSeconds, tuning = TUNING) => {
  const age = offspringAgeYearsOf(child, nowGameSeconds, tuning)
  if (age == null) return false
  return age >= offspringLifespanOf(child, tuning)
}

/**
 * 子嗣的**首次**筑基 / 金丹岁数（读 `realmBreakthroughs`，§15.5.5）。
 *
 * `realmBreakthroughs = { [level]: gameSeconds }` —— 每次突破时写入的绝对游戏秒。
 * 老档没有这个字段 → 两项都是 `null`（讣告就只写「寿终」，不编造年龄）。
 *
 * @returns {{ foundation: number|null, core: number|null }}
 */
export const offspringBreakthroughAgesOf = (child, tuning = TUNING) => {
  const map = child?.realmBreakthroughs
  const birth = Number(child?.birthTime)
  const result = { foundation: null, core: null }
  if (!map || typeof map !== 'object' || !Number.isFinite(birth)) return result
  const perAge = (tuning.growth.daysPerAge?.[growthTrackOf(child)] ?? 365) * GAME_SECONDS_PER_DAY
  for (const [levelText, atSeconds] of Object.entries(map)) {
    const level = Math.floor(Number(levelText) || 0)
    const at = Number(atSeconds)
    if (level <= 0 || !Number.isFinite(at)) continue
    const tier = realmTierOf(level)
    if (tier !== 'foundation' && tier !== 'core') continue
    const age = Math.floor(Math.max(at - birth, 0) / perAge)
    if (result[tier] == null || age < result[tier]) result[tier] = age
  }
  return result
}

/**
 * 单人讣告流水（§15.5.2）。
 *
 *   `桂某某（凡人 · 79 岁）寿终。`
 *   `桂某某（练气三层 · 79 岁）寿终。十二岁筑基，四十七岁金丹。`
 *
 * 「几岁筑基」读 `realmBreakthroughs`，老档没有就**不写**这句。
 */
export const formatOffspringObituaryOf = (child, nowGameSeconds, tuning = TUNING) => {
  const age = Math.floor(offspringAgeYearsOf(child, nowGameSeconds, tuning) ?? 0)
  const level = Math.floor(Number(child?.realmLevel) || 0)
  const label = level > 0 ? offspringRealmNameOf(level, tuning) : '凡人'
  const head = `${child?.name || '—'}（${label} · ${age} 岁）寿终。`
  const ages = offspringBreakthroughAgesOf(child, tuning)
  const tail = []
  if (ages.foundation != null) tail.push(`${cnNumeral(ages.foundation)}岁筑基`)
  if (ages.core != null) tail.push(`${cnNumeral(ages.core)}岁金丹`)
  return tail.length ? `${head}${tail.join('，')}。` : head
}

/** 阶段是否已达到 `minKey`（按 OFFSPRING_STAGES 的顺序） */
export const stageAtLeast = (growth, minKey) => {
  const min = OFFSPRING_STAGES.findIndex(s => s.key === minKey)
  if (min < 0) return true
  return (growth?.stageIndex ?? 0) >= min
}

/** 可做工 / 可修炼（凡人启蒙、仙师启蒙） */
export const canWorkOf = (child, nowGameSeconds, tuning = TUNING) =>
  !!child &&
  child.status !== 'fallen' &&
  child.status !== 'passed_away' &&
  stageAtLeast(offspringGrowthOf(child, nowGameSeconds, tuning), tuning.growth.workStage)

/**
 * 可出战（设计 §15.2，2026-10-20 起）：**有灵根 + 修为达到练气二层**。
 *
 * ⚠ 旧的「有灵根 + 少年」是过渡口径，已作废；`nowGameSeconds` 保留只为
 *   调用方签名不变，判定不再读年龄。
 */
export const canFightOf = (child, nowGameSeconds, tuning = TUNING) =>
  !!child &&
  child.status !== 'fallen' &&
  child.status !== 'passed_away' &&
  !!child.hasRoot &&
  Math.floor(Number(child.realmLevel) || 0) >= tuning.offspringCultivation.fightLevel

// ---------- 子嗣修炼（设计 §15.2，2026-10-20）----------

/**
 * `0 → 未启灵`；`1..30 → 练气一..十层 / 筑基一..十层 / 金丹一..十层`。
 *
 * 2026-10-29 P55-a：`maxLevel` 从 9 放开到 18，名字直接读境界表，
 * **不要再手写一张 10 项的中文数组**（旧版到练气十层就 `undefined`）。
 */
export const offspringRealmNameOf = (level, tuning = TUNING) => {
  const max = tuning.offspringCultivation.maxLevel
  const n = Math.max(Math.min(Math.floor(Number(level) || 0), max), 0)
  if (n <= 0) return '未启灵'
  return getRealmName(n).name
}

/**
 * 子嗣的**配给同参契合**（2026-10-28 B7）。
 *
 * 规则：家族从「家里有的物品」（背包 / 已装备 / 出战灵宠 / 开局五件）里，
 * 按每个子嗣的**本命标签**挑契合最高的一件，当他的同参配给。
 *
 * - **不消耗、可共享**：这是账面配给，不从背包扣物品 —— 否则 500 个子孙
 *   会要 500 件同款，规则上根本凑不出来。
 * - 算整组本命取最高（与桂冈「同参服务最好的那个本命」同一条口径）。
 * - 家里一件能对上的都没有就是 **0**（没有保底）—— 大砍是有意的：
 *   想让孩子练得快，家里就得囤对路的物品。
 *
 * 性能：按「物品表」缓存 `本命 id → 最大契合`。背包不变时，
 * 每天只按子嗣的本命 id 查表（500 子嗣 × 1~5 个本命，无嵌套扫描）。
 *
 * ⚠ 2026-11-08 性能修复：以前**每次调用**都重新 `Set + sort + join` 一遍物品表，
 *   子嗣页每 tick 对全部子嗣各算一次（3,000 子嗣 × 400 件 ≈ 200ms/帧），
 *   页面明显卡顿。现在先按**数组引用**挡一道（同一块内 50 个子嗣共用一份 supply）。
 *
 * ⚠ **2026-11-15 P62 阶段 K：引用挡不住影子 store**。离线重放里 getter 每次访问都
 *   重算（`plainStore.js` 约束 2），`fateSupplyIds` **每块都返回新数组** ⇒ 以前
 *   「引用变了就清表」= 每块把 supply × 本命 的表从头再算一遍（真档 340 × 79 × 168 块
 *   ≈ 450 万次，4.2 秒）。现在引用变了还要再比**内容签名**（排序后 join）：
 *   内容一样就留表，只有真的换了物品才重建。回放里背包里进的大多是新掉落，
 *   底材 id 集合很快饱和，所以绝大多数块直接命中。
 *   **调用方不得原地修改**传入数组（改内容会命中旧缓存）。
 *
 * @param {object} child      子嗣（读 `fates[].id`）
 * @param {string[]} supplyIds 家里可配给的底材 id（调用方去重）
 * @returns {number} 0 ~ 1
 */
let supplyCacheRef = null
let supplyCacheLen = -1
let supplySignature = null
let supplyIds = []
let supplyFitByFate = new Map()

export const offspringCompanionFitOf = (child, supplyIdsIn = []) => {
  if (supplyIdsIn !== supplyCacheRef || supplyIdsIn.length !== supplyCacheLen) {
    supplyCacheRef = supplyIdsIn
    supplyCacheLen = supplyIdsIn.length
    const next = [...new Set(supplyIdsIn.filter(Boolean))].sort()
    // 内容签名：引用变了但家底没变（影子 store 每块新建数组）就别重建表
    const signature = next.join('\u0001')
    if (signature !== supplySignature) {
      supplySignature = signature
      supplyIds = next
      supplyFitByFate = new Map()
    }
  }
  if (!supplyIds.length) return 0
  const fitOfFate = fateId => {
    if (!fateId) return 0
    if (!supplyFitByFate.has(fateId)) {
      let best = 0
      for (const id of supplyIds) best = Math.max(best, companionHarmonyOf(id, fateId).fit)
      supplyFitByFate.set(fateId, best)
    }
    return supplyFitByFate.get(fateId)
  }

  const fates = Array.isArray(child?.fates) ? child.fates : []
  let best = 0
  // B②：存档只存底材 id 字符串（老档完整对象同样经 fateIdOf 取 id）
  for (const ref of fates) best = Math.max(best, fitOfFate(fateIdOf(ref)))
  return Math.min(best, 1)
}

// ---------- B14-c #7 传功阁：子嗣学功法（《模块四》§十三）----------

/** 功法品阶分：`3 × (阶 − 1) + 品序`，范围 0~15（与 `harmony.gradeScore` 同构，但不吃那边的数值表） */
export const libraryArtScoreOf = (art, tuning = TUNING) => {
  const L = tuning.offspringCultivation.library
  if (!art) return 0
  const tier = Math.max(Math.min(Math.floor(Number(art.tier) || 1), 4), 1)
  const q = L.scoreByQuality[art.quality] ?? 0
  return Math.min(3 * (tier - 1) + q, L.scoreMax)
}

/** 功法系数 = `1 + 0.10 × score / 15`（1.00 ~ 1.10；**不是** `artEffects` 的 1.12^score） */
export const libraryArtCoefOf = (art, tuning = TUNING) => {
  const L = tuning.offspringCultivation.library
  if (!art) return 1
  return 1 + (L.artCoefMax * libraryArtScoreOf(art, tuning)) / L.scoreMax
}

/** 传功阁等级倍率 = `1 + 0.05 × (等级 − 1)`（实时读当前等级，不存快照） */
export const libraryLevelMultOf = (level, tuning = TUNING) => {
  const L = tuning.offspringCultivation.library
  const lv = Math.max(Math.floor(Number(level) || 0), 0)
  return 1 + L.levelMultPerLevel * Math.max(lv - 1, 0)
}

/**
 * 子嗣的功法系数 `b`（1.00 ~ 1.21）。没学 / 没建 = **1.0** ——
 * 全局基准 `k` 不在这里乘，由 `offspringCultivationGainOf` 统一处理。
 */
export const offspringLibraryCoefOf = (child, libraryLevel = 0, tuning = TUNING) => {
  const art = QI_ART_MAP[child?.libraryArtId]
  if (!art) return 1
  return libraryArtCoefOf(art, tuning) * libraryLevelMultOf(libraryLevel, tuning)
}

/**
 * 可抽的功法池：**只从匹配的功法里抽**（`artCoverage(art, child.roots) > 0`）。
 *
 * - `universal` 对所有人匹配；`elements: []`（无属性）对谁都不匹配；
 * - 无灵根子嗣永远匹配不上（`roots = []` ⇒ 覆盖率 0）；
 * - 部分交集 `> 0` 即算匹配（不要求全覆盖）。
 *
 * 已知预期行为（不是 bug）：桂冈开局只有火 / 土 / 金三本，木 / 水 / 兽 / 器灵根
 * 的子嗣一开始抽不到，要等桂冈学了新功法才缓解。
 */
export const libraryArtPoolOf = (child, knownArtIds = [], tuning = TUNING) => {
  if (!child?.hasRoot) return []
  const roots = offspringRootElementsOf(child)
  if (!roots.length) return []
  return knownArtIds
    .map(id => QI_ART_MAP[id])
    .filter(art => art && artCoverage(art, roots) > 0)
}

/** 抽一本（随机池 = 匹配的功法；没匹配返回 `null`，**不兜底**） */
export const pickArtForChildOf = (child, knownArtIds = [], rng = Math.random, tuning = TUNING) => {
  const pool = libraryArtPoolOf(child, knownArtIds, tuning)
  if (!pool.length) return null
  const idx = Math.min(Math.floor(rng() * pool.length), pool.length - 1)
  return pool[idx]
}

/**
 * 当前小境界的日增修为（纯函数，不含阶段门槛）。
 *
 * `companionFit` 传 `null` 时用 `companionFitFallback`（0.6）——
 * 只有老档回填和拿不到物品表的调用方才走这条；正常每日结算传
 * `offspringCompanionFitOf(child, 家里物品)`。
 *
 * `libraryLevel` 传当前传功阁等级（0 = 未建）：只影响**已学功法**的 `b` 倍率，
 * 全局基准 `baseK` 对所有子嗣恒生效（《模块四》§13.7）。
 */
export const offspringCultivationGainOf = (
  child,
  tuning = TUNING,
  companionFit = null,
  libraryLevel = 0
) => {
  const C = tuning.offspringCultivation
  if (!child?.hasRoot) return 0
  const level = Math.max(Math.floor(Number(child.realmLevel) || 1), 1)
  const rootCount = Math.min(Math.max(Math.floor(Number(child.rootCount) || 1), 1), 5)
  const rootCoef = C.rootCoef[rootCount] ?? 1
  const base = C.baseGain * Math.pow(C.gainPerLevel, level - 1)
  const fit = companionFit == null ? C.companionFitFallback : Math.max(0, Math.min(1, companionFit))
  return (
    base *
    rootCoef *
    (1 + fit) *
    (1 + C.spiritLandBonus) *
    (1 + offspringTraitBonusOf(child, tuning)) *
    (C.library?.baseK ?? 1) *
    offspringLibraryCoefOf(child, libraryLevel, tuning)
  )
}

/**
 * 子嗣**自身词条**带来的修炼加速（P59 拍板，2026-10-30：**真加这一项**）。
 *
 * `Σ(effect.cultivation)` 先求和，再按**子嗣自己当前大境界**套软上限
 * （`cap × (1 − e^(−原始/cap))`）—— 与桂冈侧的「子嗣加成 / 陨落返还」共用同一张 cap 表。
 *
 * ⚠ **2026-10-30 公式先行（P60 前置）**：数值真源改成每条词条自己的 `effect`。
 *   **现有 11 条词条的 `effect` 都是空的 ⇒ 这一项目前恒为 0**，等 P60 填数才生效。
 *   老档词条只有 `{id,name,grade}` 同理 → 0。不用 `--trait=` 之外的方式"估算"它。
 */
export const offspringTraitBonusOf = (child, tuning = TUNING) => {
  const level = Math.max(Math.floor(Number(child?.realmLevel) || 1), 1)
  const legacy = applyBonusSoftCap(
    traitEffectSumOf(child?.traits, 'cultivation'),
    bonusCapOf(realmTierOf(level))
  )
  const v2 = offspringTraitChannelValueOf(child, 'u_cultivation')
  return legacy + v2
}

/**
 * 升到下一小境界所需的修为（从 0 起算）。
 *
 * **2026-10-27 起直接复用桂冈的修为曲线**（`CULTIVATION_CURVE.inner`）：
 * 子嗣与桂冈走同一条「越往后越难」的曲线，不再单独维护 `100 × 1.5^层`。
 * 练气一层 70 / 二层 150 / 三层 300 …… 八层 3000。
 *
 * ⚠ **2026-10-29 P55-a 起加税；2026-10-30 改成按境界段两档**：
 *   筑基段 ×`byTier.foundation`、金丹段 ×`byTier.core`（理由与校准表见
 *   `TUNING.offspringCultivation.costBump`）。练气段不加税。
 *   `from` / `multiplier` 只作旧读法兜底（`--bump=` 与老断言）。
 */
export const offspringLevelCostOf = (level, tuning = TUNING) => {
  const lv = Math.max(Math.floor(Number(level) || 1), 1)
  const C = tuning.offspringCultivation
  // ⚠ 读**裸 Base_Exp**，不读 `maxCultivation`（后者自 P56-d 起是桂冈的有效上限）。
  //    子嗣的整张校准表是在裸曲线上标定的，跟着 PACE 变会把 §5.7 全打乱。
  let cost = baseExpOf(lv)
  const bump = C.costBump
  if (bump) {
    const byTier = bump.byTier || {}
    const tierMult = byTier[realmTierOf(lv)]
    if (tierMult != null) {
      cost *= Number(tierMult) || 1
    } else if (lv >= Number(bump.from) && lv <= Number(bump.to ?? Infinity) && !bump.byTier) {
      cost *= Number(bump.multiplier) || 1
    }
  }
  return cost
}

/**
 * 子嗣「生前累计修为」= 已过各层升级所需之和 + 当前层内进度（受本级所需封顶）。
 *
 * **2026-12-25 拍板**：陨落 / 寿终的修为返还按**子嗣本人累计修为** × `deathReturnRatio`，
 * **不再读桂冈的 `maxCultivation`** —— 那是桂冈自己境界的门槛（金丹一层 8,076,912），
 * 会让金丹期一个练气二层子嗣陨落也返 40 万，远超其生前全部修为（练气段总需 22,070）。
 *
 * 口径：凡人（无灵根）恒 0；未启灵（`realmLevel` 0）按练气一层起算（与 `advanceCultivationOf` 同）。
 */
export const offspringCultivationTotalOf = (child, tuning = TUNING) => {
  if (!child?.hasRoot) return 0
  const C = tuning.offspringCultivation
  const level = Math.min(Math.max(Math.floor(Number(child.realmLevel) || 1), 1), C.maxLevel)
  let total = 0
  for (let lv = 1; lv < level; lv += 1) total += offspringLevelCostOf(lv, tuning)
  if (level >= C.maxLevel) return total
  const progress = Math.max(Number(child.cultivation) || 0, 0)
  return total + Math.min(progress, offspringLevelCostOf(level, tuning))
}

/**
 * **修炼位总数**：基础 50 + 快子峰木屋等级 × 10（B14-c #6，2026-11-04）。
 *
 * 木屋未建 / 读档拿到 null 都按 0 级算，**基础名额照给**（用户 2026-11-04 拍板）。
 */
export const cultivationSlotsOf = (woodcutterLevel = 0, tuning = TUNING) => {
  const S = tuning.offspringCultivation.slots || {}
  const lv = Math.max(Math.floor(Number(woodcutterLevel) || 0), 0)
  return Math.max(Number(S.base) || 0, 0) + Math.max(Number(S.perLevel) || 0, 0) * lv
}

/** 子嗣的资质系数（灵根系数）；无灵根 / 脏数据按 0 */
const cultivationAptitudeOf = (child, tuning = TUNING) => {
  const C = tuning.offspringCultivation
  if (!child?.hasRoot) return 0
  const n = Math.min(Math.max(Math.floor(Number(child.rootCount) || 1), 1), 5)
  return Number(C.rootCoef[n]) || 0
}

/**
 * 修炼位排序：**资质（灵根系数）降序** → 当前境界降序 → 出生早 → id。
 *
 * 前两条是设计口径（资质差的让位）；后两条只为**结果稳定** ——
 * 同资质同境界的人每天换一批会让「谁在练」在 UI 上乱跳。
 */
export const compareCultivationPriorityOf = (a, b, tuning = TUNING) => {
  const byAptitude = cultivationAptitudeOf(b, tuning) - cultivationAptitudeOf(a, tuning)
  if (byAptitude) return byAptitude
  const byLevel = (Number(b?.realmLevel) || 0) - (Number(a?.realmLevel) || 0)
  if (byLevel) return byLevel
  const byBirth = (Number(a?.birthTime) || 0) - (Number(b?.birthTime) || 0)
  if (byBirth) return byBirth
  return String(a?.id ?? '').localeCompare(String(b?.id ?? ''))
}

/** 有灵根 + 活着 + 到了启蒙阶段，才会在后台打坐 */
export const canCultivateOf = (child, nowGameSeconds, tuning = TUNING) =>
  !!child &&
  child.status !== 'fallen' &&
  child.status !== 'passed_away' &&
  !!child.hasRoot &&
  stageAtLeast(
    offspringGrowthOf(child, nowGameSeconds, tuning),
    tuning.offspringCultivation.startStage
  )

/**
 * **今天拿到修炼位的子嗣 id**（B14-c #6，纯函数，不改入参）。
 *
 * 候选 = 能修炼 且 不满级 且 今天没被历练接管（`excludedIds`）；
 * 按 `compareCultivationPriorityOf` 排序后取前 `slots` 名。
 *
 * **满级（金丹十层）不占名额** —— 他们再打坐也不会涨，占着只会白饿别人。
 *
 * @returns {{ ids: Set<string>, trained: number, eligible: number, benched: number }}
 */
export const pickCultivatorIdsOf = (
  children,
  slots,
  { excludedIds = null, nowGameSeconds = 0, tuning = TUNING } = {}
) => {
  const C = tuning.offspringCultivation
  const cap = Math.max(Math.floor(Number(slots) || 0), 0)
  const pool = []
  for (const child of children || []) {
    if (!child) continue
    if (excludedIds?.has?.(child.id)) continue
    if (!canCultivateOf(child, nowGameSeconds, tuning)) continue
    if ((Math.floor(Number(child.realmLevel) || 0) || 0) >= C.maxLevel) continue
    pool.push(child)
  }
  pool.sort((a, b) => compareCultivationPriorityOf(a, b, tuning))
  const picked = pool.slice(0, cap)
  return {
    ids: new Set(picked.map(c => c.id)),
    trained: picked.length,
    eligible: pool.length,
    benched: Math.max(pool.length - picked.length, 0)
  }
}

/**
 * 推进一天修炼（**纯函数**，不修改入参）。
 *
 * `gainScale` 是「这一天的修炼效率」：纯打坐 = 1；子嗣历练按模式打折
 * （仅探索 0.8、综合 0.9），见 `TUNING.offspringExpedition.cultivationRatio`。
 *
 * @returns {{ level, progress, gained, leveled, maxed }}
 */
export const advanceCultivationOf = (
  child,
  tuning = TUNING,
  gainScale = 1,
  companionFit = null,
  libraryLevel = 0
) => {
  const C = tuning.offspringCultivation
  if (!child?.hasRoot) return { level: 0, progress: 0, gained: 0, leveled: false, maxed: true }

  const level = Math.max(Math.floor(Number(child.realmLevel) || 1), 1)
  const progress = Math.max(Number(child.cultivation) || 0, 0)
  if (level >= C.maxLevel) {
    return { level: C.maxLevel, progress: 0, gained: 0, leveled: false, maxed: true }
  }

  const gained = offspringCultivationGainOf(child, tuning, companionFit, libraryLevel) *
    Math.max(Number(gainScale) || 0, 0)
  let nextLevel = level
  let nextProgress = progress + gained
  let leveled = false

  // 单日收益远小于一级所需；保留 while 是为以后调大 baseGain 时不丢级
  while (nextLevel < C.maxLevel) {
    const cost = offspringLevelCostOf(nextLevel, tuning)
    if (nextProgress < cost) break
    nextProgress -= cost
    nextLevel += 1
    leveled = true
  }
  if (nextLevel >= C.maxLevel) nextProgress = 0

  return { level: nextLevel, progress: nextProgress, gained, leveled, maxed: nextLevel >= C.maxLevel }
}

/**
 * 老档回填：按「启蒙后过了多少游戏天」估算应到的层数（不重掷、不回退）。
 *
 * 2026-10-27 曲线改成「每级耗时随层数增长」后，不能再拿一层耗时线性外推；
 * 这里从一层开始逐级累加 `所需 / 日增`，走到第几天卡住为止。
 *
 * ⚠ 2026-10-29 P55-a：仙龄迁移改成**保持仙龄不变**之后，`totalDays` 已经是
 *   「当年实际过了多少天」，**不再需要折回旧刻度**（旧的 `/ AGE_SCALE` 已删）。
 *   只影响 P20（2026-10-20）之前、没有 `realmLevel` 的老档。
 */
export const legacyCultivationLevelOf = (child, nowGameSeconds, tuning = TUNING) => {
  const C = tuning.offspringCultivation
  if (!child?.hasRoot) return 0
  const growth = offspringGrowthOf(child, nowGameSeconds, tuning)
  if (!stageAtLeast(growth, C.startStage)) return 0

  const bounds = offspringGrowthBoundsOf(child, tuning)
  const awakenStart = bounds[0] || 0
  const days = Math.max(growth.totalDays - awakenStart, 0)
  const rootCount = Math.min(Math.max(Math.floor(Number(child.rootCount) || 1), 1), 5)

  let earned = 1
  let elapsed = 0
  for (let lv = 1; lv < C.maxLevel; lv += 1) {
    const need = offspringLevelCostOf(lv, tuning)
    const gain = offspringCultivationGainOf({ hasRoot: true, rootCount, realmLevel: lv }, tuning)
    if (!(gain > 0)) break
    elapsed += need / gain
    if (elapsed > days) break
    earned = lv + 1
  }
  return Math.min(Math.max(earned, 1), C.maxLevel)
}

// ---------- 家族工作（设计 §8.1/§8.2，2026-10-20 MVP）----------

/** 岗位表（6 个经济岗；真源在 TUNING.familyJobs.jobs） */
export const FAMILY_JOBS = TUNING.familyJobs.jobs

export const familyJobById = id => FAMILY_JOBS.find(job => job.id === id) || null

/**
 * 能不能被安排家族工作：**无灵根 + 活着 + 上工阶段（10 岁）+ 未外嫁**。
 * 有灵根子嗣走修炼/出战线，不做工。
 *
 * 年龄按子嗣自己的成长轨算；`minAgeYears` 与 `workStage` 是同一个门槛的两个表述，
 * 改一个就要看另一个（见 `TUNING.familyJobs.minAgeYears` 的注释）。
 */
export const canDoFamilyJobOf = (child, nowGameSeconds, tuning = TUNING) => {
  if (!child || child.status === 'fallen' || child.status === 'passed_away') return false
  if (child.hasRoot) return false
  if (!canWorkOf(child, nowGameSeconds, tuning)) return false
  const growth = offspringGrowthOf(child, nowGameSeconds, tuning)
  if (growth.ageYears < tuning.familyJobs.minAgeYears) return false
  if (child.gender === 'female' && stageAtLeast(growth, tuning.growth.marryStage)) return false
  return true
}

/**
 * 待安排工作的子嗣（2026-11-22 S2 引导触点 6）。
 *
 * 红点 / 「可安排工作」气泡的唯一口径 = **能上工 + 还没有岗位**。
 * 只算无灵根 —— 有灵根子嗣 10 岁也没有可派的活（历练要练气二层），
 * 给他们点红点等于永远消不掉，所以 `canDoFamilyJobOf` 已经排除。
 *
 * 纯函数、按当前游戏秒算：子嗣成年不是「事件」，是时间的函数，
 * 读档 / 离线推进后直接重算即可，不需要另存标记。
 */
export const pendingJobOffspringOf = (list, nowGameSeconds, tuning = TUNING) =>
  (list || []).filter(child => !child.job && canDoFamilyJobOf(child, nowGameSeconds, tuning))

/**
 * 自动排班开放条件（2026-12-22 #34 用户拍板）：**乡侯府 Lv.3**。
 *
 * 参照《模块解锁方针》显性条件口径：未达条件时按钮灰显占位 + 明示解锁条件，
 * 红点 / 「可安排工作」气泡只在未开放阶段显示；达标后每日结算自动补岗。
 */
export const AUTO_FAMILY_JOB_MANOR_LEVEL = 3
export const autoFamilyJobUnlockedOf = manorLevel =>
  (Number(manorLevel) || 0) >= AUTO_FAMILY_JOB_MANOR_LEVEL

/**
 * 自动排班算法（P60：先按岗位词条匹配，再按人少均摊；2026-12-22 从
 * `autoAssignFamilyJobs` 抽出供日循环复用，**不写 saveData**）。
 *
 * 只给 `canDoFamilyJobOf` 通过且无岗的人排班，返回新安排人数；
 * 在线日循环与离线块化共用同一口径，避免手动/自动两套分配漂移。
 */
export const assignFamilyJobsOf = (list, nowGameSeconds, tuning = TUNING) => {
  const now = Number(nowGameSeconds) || 0
  const idle = (list || []).filter(child => !child.job && canDoFamilyJobOf(child, now, tuning))
  if (!idle.length) return 0
  const jobs = tuning.familyJobs.jobs
  const counts = Object.fromEntries(jobs.map(job => [job.id, 0]))
  for (const child of list || []) {
    if (child.job && counts[child.job] != null) counts[child.job] += 1
  }
  const assign = (child, job) => {
    child.job = job.id
    child.jobProgress = 0
    child.jobHerbProgress = 0
    child.jobForgeProgress = 0
    counts[job.id] += 1
  }
  const rest = []
  for (const child of idle) {
    const preferredId = preferredFamilyJobIdOf(child)
    const preferred = preferredId ? jobs.find(job => job.id === preferredId) : null
    if (preferred) assign(child, preferred)
    else rest.push(child)
  }
  for (const child of rest) {
    const job = jobs.reduce(
      (best, candidate) => (counts[candidate.id] < counts[best.id] ? candidate : best),
      jobs[0]
    )
    assign(child, job)
  }
  return idle.length
}

/**
 * 排班偏好岗位：词条 v2 先读 `traitSet` 的岗位二级（未夺走），老档再读旧 `traits[].jobId`。
 */
export const preferredFamilyJobIdOf = child => {
  for (const s of child?.traitSet?.secondaries || []) {
    if (!s || s.robbed) continue
    const entry = usefulEntryOf(s)
    if (entry?.jobId) return entry.jobId
  }
  return (child?.traits || []).find(t => t?.jobId)?.jobId || null
}

/**
 * 岗位词条加成（P60）：凡人抽到的岗位词条只对**对应岗位**生效，+10%。
 * 没安排岗位 / 词条与岗位对不上 → 0（这是预期行为：抽到闲趣或别岗词条就是没有加成）。
 *
 * 词条 v2（2026-12-23）：新子嗣读 `traitSet` 里 `jobId` 匹配的有用二级（被抢走的 `robbed` 不计），
 * 同岗多条按 `effectiveTraitBonusOf` 的 `maxStacks`（3 条）封顶；老档子嗣仍读旧 `traits`。
 */
export const familyJobBonusOf = (child, jobId = child?.job) => {
  if (!child || !jobId) return 0
  let sum = 0
  for (const trait of child.traits || []) {
    if (trait?.jobId !== jobId) continue
    sum += traitEffectOf(trait, 'job')
  }
  const counts = {}
  for (const s of child.traitSet?.secondaries || []) {
    if (!s || s.robbed) continue
    const entry = usefulEntryOf(s)
    if (entry?.jobId !== jobId) continue
    counts[entry.id] = (counts[entry.id] || 0) + 1
  }
  for (const [id, count] of Object.entries(counts)) {
    sum += effectiveTraitBonusOf({ id, count })
  }
  return sum
}

/**
 * 凡人**期望岗位词条加成**（批次 21 人口层 · 《模块二》§7.4.1）：人口层不逐人存词条，
 * 岗位产出按 ×「新制随机抽一个词条包」的期望折算。
 *
 * 词条 v2（2026-12-23）：每人 1/10 过门 → 品质档 → 64 一级 → 核心必出 + 主 tag 池抽 (n−1) 条。
 * 某岗位的二级在包里出现的期望条数 = `expectedJobSecondaryCountOf(jobId)`（已含 1/10 过门）。
 * 自动排班仍是「词条优先 → 人数均摊」：带本岗词条的人先排本岗，因此
 *   **每名本岗在岗凡人的期望加成 = 岗位数 × 期望包内本岗条数 × 单条加成 m**。
 * 与 `familyJobBonusOf` 同源（都走 `traitSystemData` 的岗位二级）。
 */
export const familyJobExpectedBonusOf = (jobId, tuning = TUNING) => {
  const jobs = tuning.familyJobs?.jobs || []
  const jobCount = Math.max(jobs.length, 1)
  const jobEntry = usefulJobEntryOf(jobId)
  if (!jobEntry) return 0
  return jobCount * expectedJobSecondaryCountOf(jobId) * Number(jobEntry.m || 0)
}

/**
 * 家族工作的年龄门槛（岁）：`minAge` = 上工起点；`femaleMaxAge` = 女性外嫁上限（婚配阶段边界）。
 * 逐人判定在 `canDoFamilyJobOf`，人口层按同一组门槛从年龄桶折算出可上工人数
 * （`offspringPopulation.populationWorkableCountOf`）—— 两处必须同源，防止一边改了另一边没改。
 */
export const familyJobAgeLimitsOf = (tuning = TUNING) => {
  const idx = OFFSPRING_STAGES.findIndex(stage => stage.key === tuning.growth.marryStage)
  const bounds = tuning.growth.boundaries?.mortal || []
  const boundaryDays = Number(bounds[Math.max(idx - 1, 0)]) || 0
  const daysPerAge = Number(tuning.growth.daysPerAge?.mortal) || 365
  return {
    minAge: Number(tuning.familyJobs.minAgeYears) || 0,
    femaleMaxAge: boundaryDays / daysPerAge
  }
}

/**
 * **家族工作一块的产出**（纯函数，P62 阶段 C）：日产出 × 词条加成 × 实际天数 + 余数。
 *
 * `days` 由 `blockWorkDaysOf` 给：在线逐日恒为 1，离线块化是块长，
 * **块内寿终的人只算存活天数**（《模块九》§3.6 的收尾结清）。
 * 三类产出各自记余数（`progress`），凑够 1 才入账 —— 与改前逐日累积口径一致。
 */
export const familyJobBlockOutputOf = (out, bonus = 1, progress = {}, days = 1) => {
  const span = Math.max(Math.floor(Number(days) || 0), 0)
  const b = Number(bonus) || 1
  const carried = {
    spiritual: Number(progress.spiritual) || 0,
    herbs: Number(progress.herbs) || 0,
    forgeItems: Number(progress.forgeItems) || 0
  }
  const spiritual = carried.spiritual + (Number(out?.spiritual) || 0) * b * span
  const spiritualWhole = Math.floor(spiritual)
  const herbs = carried.herbs + (Number(out?.herbs) || 0) * b * span
  const herbWhole = Math.floor(herbs)
  const forge = carried.forgeItems + (Number(out?.forgeItems) || 0) * b * span
  const forgeWhole = Math.floor(forge)
  return {
    secular: Math.round((Number(out?.secular) || 0) * b) * span,
    spiritual: spiritualWhole,
    herbs: herbWhole,
    forgeItems: forgeWhole,
    progress: {
      spiritual: spiritual - spiritualWhole,
      herbs: herbs - herbWhole,
      forgeItems: forge - forgeWhole
    }
  }
}

/** 岗位的固定日产出（未知岗位返回全 0） */
export const familyJobOutputOf = job => {
  const out = { secular: 0, spiritual: 0, herbs: 0, forgeItems: 0 }
  if (!job?.output) return out
  for (const key of Object.keys(out)) {
    out[key] = Math.max(Number(job.output[key]) || 0, 0)
  }
  return out
}

/** 可婚配 / 可繁育（青年） */
export const canMarryOf = (child, nowGameSeconds, tuning = TUNING) =>
  !!child &&
  child.status !== 'fallen' &&
  stageAtLeast(offspringGrowthOf(child, nowGameSeconds, tuning), tuning.growth.marryStage)

// ---------- 离线活跃索引（P62 阶段 C，2026-11-13 · 《模块九》§3.6）----------

/**
 * 子嗣的**寿元到期时刻**（绝对游戏秒）= 出生 + 寿元 × 每年天数。
 *
 * ⚠ 只对**寿元不随境界变化**的子嗣成立（无灵根 ⇒ 永远是凡人档）。
 *   有灵根的修士寿元随突破实时同步，必须块内实时判（C6），不能用这个预计算。
 */
export const offspringDeathSecondsOf = (child, tuning = TUNING) => {
  const birth = Number(child?.birthTime)
  if (!Number.isFinite(birth)) return null
  const perAge = (tuning.growth.daysPerAge?.[growthTrackOf(child)] ?? 365) * GAME_SECONDS_PER_DAY
  return birth + offspringLifespanOf(child, tuning) * perAge
}

/** 可婚配（青年）的时刻 = 出生 + 婚配阶段的边界天数（`growth.marryStage` 对应的档） */
export const offspringMarryReadySecondsOf = (child, tuning = TUNING) => {
  const birth = Number(child?.birthTime)
  if (!Number.isFinite(birth)) return null
  const idx = OFFSPRING_STAGES.findIndex(stage => stage.key === tuning.growth.marryStage)
  // 词条新制 M4 第 10 批 C：与 `offspringGrowthOf` 共用同一份「成年提前」边界
  const bounds = offspringGrowthBoundsOf(child, tuning)
  const boundary = Number(bounds[Math.max(idx - 1, 0)]) || 0
  return birth + boundary * GAME_SECONDS_PER_DAY
}

/** 寿元预告线（90%）的时刻；口径与 `isOffspringLifespanWarningOf` 一致 */
export const offspringLifespanWarnSecondsOf = (child, tuning = TUNING) => {
  const birth = Number(child?.birthTime)
  const deathAt = offspringDeathSecondsOf(child, tuning)
  if (!Number.isFinite(birth) || deathAt == null) return null
  const ratio = Number(tuning.lifecycle.lifespanWarnRatio) || 0.9
  return birth + (deathAt - birth) * ratio
}

/**
 * 繁育桶的**到期闸门**（P62 阶段 G，2026-11-14）：未到点的孕 / 休养要能 O(1) 跳过。
 *
 *   0          = 本块必须处理（未婚 / 已婚空闲 —— 每块都要掷受孕，这是繁育的地板）
 *   > 0        = 状态到期时刻（孕期结束 / 休养结束），`now < 它` 时逐位不变地 `continue`
 *
 * ⚠ 只做**跳过未到点**这一件事：到期判定本身仍按块末 `now` 读 `spouseStatusEndTime`，
 *   两边必须同源，否则闸门会跳过本该出生的人。
 */
export const breedDueAtOf = child => {
  const status = child?.spouseStatus
  if (status !== 'pregnant' && status !== 'recovering') return 0
  return Number(child.spouseStatusEndTime) || 0
}

/**
 * **离线活跃索引**（P62 阶段 C）：离线重放开始时扫一次全族建桶，之后每个块只扫相关桶，
 * 不再每块 6 遍全扫。
 *
 * 桶的口径（《模块九》§3.6）：
 *   · `cultivators`  修士桶：有灵根 + 活着 —— 修炼 / `preFoundationIds` 只扫它；
 *   · `expedition`   历练桶：配了历练（非「仅打坐」）；2026-11-26 #2 起不再收「养伤中」；
 *   · `breeders`     繁育桶：男性 + 活着 +（已婚 或 **块末**能到青年）—— 年龄只增不减，
 *                    按块末判定不会漏掉块内才成年的；
 *   · `workers`      在岗桶：有岗位且 `canDoFamilyJobOf` —— 家族工作只扫它；
 *   · `mortalDeaths` / `mortalWarnings` 凡人桶的**排序事件线**（死亡 / 预告），
 *                    寿元固定，可一次算准（修士不进来，见 C6）；
 *   · `aliveCount`   建桶时的存活数，块内按新生 − 死亡增量维护（C5）。
 *
 * ⚠ 桶成员在重放期间**不变**（离线不分配新岗位、不配置新历练、不新增修炼位）。
 *   死亡子嗣留在桶里由各消费方跳过（`canCultivateOf` / `canFightOf` 自带在世判定），
 *   这样「块内刚死的人」还能按存活天数收尾结清。
 *
 * ⚠ 这份索引**不进 Pinia state** —— 1,436 条子嗣引用进响应式会把重放拖慢（P62 的初衷）。
 *
 * @param {{blockDays?:number, tuning?:object, skipChild?:(child:object)=>boolean}} [opts]
 *   `skipChild`：返回 true 的条目完全不进索引（批次 21 第 5 节：人口层启用后跳过孙辈凡人）
 * @returns {{now:number, span:number, aliveCount:number, cultivators:object[],
 *   expedition:object[], breeders:object[], breedGate:number[],
 *   names:Set<string>, nameCount:number, birthRanks:Map<string, number>, firstGenCount:number,
 *   youngMales:{child:object, at:number}[],
 *   workers:object[], mortalWarnings:{child:object, at:number}[],
 *   mortalDeaths:{child:object, at:number}[], mortalDeathAt:Map<string, number>,
 *   diedThisBlock:Set<string>}}
 */
export const buildOffspringIndexOf = (
  children,
  nowGameSeconds = 0,
  { blockDays = 1, tuning = TUNING, skipChild = null } = {}
) => {
  const now = Number(nowGameSeconds) || 0
  const span = Math.max(Math.floor(Number(blockDays) || 1), 1)
  const horizon = now + span * GAME_SECONDS_PER_DAY
  const index = {
    now,
    span,
    aliveCount: 0,
    cultivators: [],
    expedition: [],
    breeders: [],
    /**
     * 与 `breeders` 一一对应的**到期闸门**（阶段 G）：0 = 本块处理；> 0 = 未到点就跳过。
     * 见 `breedDueAtOf`。⚠ 繁育循环里**状态一变就要同步这一格**，否则会漏生。
     */
    breedGate: [],
    /**
     * 全族名字集合 + 条目数（阶段 G）：诞生时查重不再每次 `off.list.map(c => c.name)`。
     * 口径 = **全量**（含已故条目，与 `map` 一样），新生由 `noteOffspringBornInIndex` 追加。
     */
    names: new Set(),
    nameCount: 0,
    /**
     * 凡人本房排行的按房计数器（2026-12-22 父系房号口径）：`mortalRankKeyOf(child)` → 已生数。
     * 块内出生由 `noteOffspringBornInIndex` 递增，**不重扫全族**（P62 硬口径：
     * 模块级索引，不进 Pinia、不能写成 getter）。
     */
    birthRanks: new Map(),
    /** 一代（桂冈亲生）条目数 —— 新生的房号 = 这个数 + 1 */
    firstGenCount: 0,
    /** 未到婚配年龄的男性（按到点时刻升序）：块内到点的挪进 `breeders` */
    youngMales: [],
    workers: [],
    mortalWarnings: [],
    mortalDeaths: [],
    /** 子嗣 id → 寿元到期时刻（凡人桶才有；家族工作 / 繁育按它算存活天数） */
    mortalDeathAt: new Map(),
    /** 本块内刚死的 id（`settleOffspringLifespan` 每块重置） */
    diedThisBlock: new Set(),
    /**
     * 本块凡人寿终的到期时刻（按事件线顺序；`settleOffspringLifespanIndexed` 每块重置）。
     * 第 5 节：离线块精算重建「块内每日个体层存活人口」用（封地税收 / 徭役人口分母逐日）。
     */
    mortalDeathAtsInBlock: [],
    /**
     * 气运轮盘的出生成就计数器（2026-11-24，《模块二》§6.0.2.1）。
     * 口径 = **全量**（含已故条目，与 `names` / `birthRanks` 同）；块内新生由
     * `noteOffspringBornInIndex` 递增。判定「本次出生之前」的计数，
     * 所以出生挂点必须在 `noteOffspringBornInIndex` 之前调用。
     */
    achievementCounters: buildBirthCountersOf([])
  }
  for (const child of children || []) {
    if (!child) continue
    // 批次 21 第 5 节：人口层启用后孙辈凡人由人口层引擎接管，离线索引不再收它们
    // （折叠后本来就不在 list 里；这里兜底老档 / 异常残留，判据由调用方传 `skipChild`）
    if (typeof skipChild === 'function' && skipChild(child)) continue
    index.names.add(String(child.name || ''))
    // 成就计数器收**全量**条目（含已故）—— 见字段注释
    absorbBirthCountersOf(index.achievementCounters, child)
    index.nameCount += 1
    // 排行 / 房号计数器建桶一次（含已故条目 —— 「全部孩子」口径，死的不回退序号）
    const rankKey = mortalRankKeyOf(child)
    index.birthRanks.set(rankKey, (index.birthRanks.get(rankKey) || 0) + 1)
    if (Math.max(Math.floor(Number(child.generation) || 1), 1) === 1) index.firstGenCount += 1
    if (!isAliveOffspringOf(child)) continue
    index.aliveCount += 1
    if (child.hasRoot) index.cultivators.push(child)
    // 历练桶：老档 / 脏数据的 mode 也先收进来，`pickExpeditionChildren` 会按 `expeditionModeOf` 再筛一次。
    // 2026-11-26 #2 起不再收「养伤中」的人 —— 养伤已删除，没有需要扫的倒计时。
    const mode = child.expeditionMode
    if (mode && mode !== 'cultivate') {
      index.expedition.push(child)
    }
    if (child.gender === 'male') {
      if (child.spouse || canMarryOf(child, horizon, tuning)) {
        index.breeders.push(child)
        index.breedGate.push(breedDueAtOf(child))
      } else {
        // 还没到婚配年龄：按「到点时刻」排队，块内到点的人当块就挪进繁育桶
        const readyAt = offspringMarryReadySecondsOf(child, tuning)
        if (readyAt != null) index.youngMales.push({ child, at: readyAt })
      }
    }
    // 在岗桶只按「有没有岗位」收：资格（年龄 / 外嫁 / 脏岗位）留给第一块的循环去撤，
    // 口径与逐日路径的「自动撤下」逐位一致（桶里多几个无效岗位不影响产出）
    if (child.job) index.workers.push(child)
    if (!child.hasRoot) {
      const deathAt = offspringDeathSecondsOf(child, tuning)
      if (deathAt != null) {
        index.mortalDeaths.push({ child, at: deathAt })
        index.mortalDeathAt.set(child.id, deathAt)
      }
      const warnAt = offspringLifespanWarnSecondsOf(child, tuning)
      if (warnAt != null) index.mortalWarnings.push({ child, at: warnAt })
    }
  }
  index.mortalDeaths.sort((a, b) => a.at - b.at)
  index.mortalWarnings.sort((a, b) => a.at - b.at)
  index.youngMales.sort((a, b) => a.at - b.at)
  return index
}

/**
 * 块内**实际算工 / 算繁育的天数**：块内死了的按存活天数收尾结清（C4），没死的整块算。
 *
 * 天数口径与逐日路径的 00:00 网格一致：死亡时刻之后的**第一个午夜**起不再结算
 * （逐日路径也是「午夜先判死、再结繁育与家族工作」）。所以 0 天是常态，不是兜底。
 *
 * @param fromSeconds 块的起点（秒）
 * @param days        本块跨过的 00:00 个数
 * @param deathAtSeconds 寿元到期时刻（`null` / 非有限值 = 本块不会死）
 */
export const blockWorkDaysOf = (fromSeconds, days, deathAtSeconds) => {
  const span = Math.max(Math.floor(Number(days) || 0), 0)
  if (!span) return 0
  if (deathAtSeconds == null) return span
  const deathAt = Number(deathAtSeconds)
  if (!Number.isFinite(deathAt)) return span
  const firstMidnight =
    (Math.floor((Number(fromSeconds) || 0) / GAME_SECONDS_PER_DAY) + 1) * GAME_SECONDS_PER_DAY
  const alive = Math.ceil((deathAt - firstMidnight) / GAME_SECONDS_PER_DAY)
  return Math.min(Math.max(alive, 0), span)
}

// ---------- 子嗣繁育（P14，设计 §7.4）----------

/** 儿子能娶的位阶（有灵根 → 女修 P7-P9；无灵根 → 凡女 P1-P3） */
export const spouseRanksOf = child =>
  child?.hasRoot ? TUNING.breeding.cultivatorSpouseRanks : TUNING.breeding.mortalSpouseRanks

/**
 * 给儿子生成一位配偶。
 * `pregCoef` / `rootCoef` 从位阶表复制一份存进对象 —— 派生值也能现算，
 * 但存下来对存档更稳（将来改位阶表不会让老档的配偶系数漂移）。
 *
 * P15.5(b)：配偶**随机获得，灵根档不优于该子孙**（不能「高攀」）。
 *   单灵根 > 双 > 三 > 四 > 五灵根，所以 `配偶 rootCount >= 子孙 rootCount`。
 *   无灵根子孙 → 凡女配偶（rootCount 0，不产生提纯）。
 */
export const generateSpouse = ({ child, now = 0, rng = Math.random } = {}) => {
  const B = TUNING.breeding
  const ranks = spouseRanksOf(child)
  const rank = ranks[Math.min(Math.floor(rng() * ranks.length), ranks.length - 1)]
  const coef = rankCoefOf(rank) || { pregCoef: 1.0, rootCoef: 0.5 }
  const [lo, hi] = B.spouseAffinityRange
  const name = child?.hasRoot
    ? randomWifeNameOf(CULTIVATOR_SPOUSE_SURNAMES, CULTIVATOR_SPOUSE_GIVEN_POOL, rng)
    : randomWifeNameOf(SURNAMES, WIFE_GIVEN_POOL, rng)

  const childCount = Math.max(
    Math.floor(Number(child?.rootCount) || 0),
    child?.hasRoot ? 1 : 0
  )
  // 子孙 1 灵根 → 配偶 1~5；子孙 5 灵根 → 只能 5
  const rootCount = child?.hasRoot
    ? childCount + Math.floor(rng() * (6 - childCount))
    : 0
  const roots = rootCount > 0 ? rollRootElements({ count: rootCount, rng }) : []

  // B17-a：配偶也要有年龄（育龄窗口要用）。入府 16~22 岁，出生时刻按现在倒推。
  // ⚠ 放在最后取随机数，免得改动已有的名字 / 灵根序列（同一 rng 序列下结果不变）。
  const [ageLo, ageHi] = TUNING.lifecycle.ageRange
  const ageYears = ageLo + rng() * (ageHi - ageLo)
  const birthTime = Number(now) - ageYears * TUNING.lifecycle.daysPerYear * GAME_SECONDS_PER_DAY

  return {
    name,
    kind: child?.hasRoot ? 'cultivator' : 'mortal',
    rank,
    affinity: Math.round(lo + rng() * (hi - lo)),
    pregCoef: coef.pregCoef,
    rootCoef: coef.rootCoef,
    // P15.5(b)：配偶的灵根档（只用于血脉提纯与展示）
    rootCount,
    roots,
    /** 配偶出生时刻（游戏秒）—— 育龄窗口 + 产后恢复都按她的仙龄算 */
    birthTime
  }
}

/**
 * 子嗣配偶的仙龄（岁）。没有 `birthTime`（老档）返回 null。
 * 两轨都是 365 天/岁（P55-a 拉平）。
 */
export const spouseAgeYearsOf = (child, nowGameSeconds, tuning = TUNING) => {
  const birth = Number(child?.spouse?.birthTime)
  if (!Number.isFinite(birth)) return null
  const perAge =
    (tuning.lifecycle.daysPerYear || 365) * GAME_SECONDS_PER_DAY
  return Math.max(0, (Number(nowGameSeconds) - birth) / perAge)
}

/**
 * 老档配偶没有 `birthTime`：按**儿子自己的年龄**倒推（确定性，不掷 rng）。
 *
 * 理由：旧档没有婚配时刻，但「夫妻年纪相仿」是最稳的近似。
 * 老夫妻（儿子已几百岁）会直接落在育龄外 ⇒ 停止生育，这也符合「旧档已经生满了」的现状；
 * 年轻夫妻则继续走自然模型。**不要再给老档掷随机年龄**，那会让刷新改变生育节奏。
 */
export const legacySpouseBirthTimeOf = (child, nowGameSeconds, tuning = TUNING) => {
  const sonAge = Number(offspringAgeYearsOf(child, nowGameSeconds, tuning))
  const age = Number.isFinite(sonAge) ? Math.max(sonAge, 16) : 16
  return Number(nowGameSeconds) - age * (tuning.lifecycle.daysPerYear || 365) * GAME_SECONDS_PER_DAY
}

/**
 * 老档配偶没有 `rootCount`（P14 存档）。读档时按同一条「不优于子孙」的规则
 * **稳定**补一个（FNV-1a，刷新不重掷）。
 * 无灵根子孙 → 0；有灵根 → 在 `[子.rootCount, 5]` 里取。
 */
export const legacySpouseRootCount = child => {
  if (!child?.hasRoot) return 0
  const sonCount = Math.max(Math.floor(Number(child.rootCount) || 0), 1)
  if (sonCount >= 5) return 5
  const hash = stableHash(`${child.id || ''}|${child.name || ''}|spouse`)
  return sonCount + (hash % (6 - sonCount))
}

/**
 * 子嗣夫妻的每日受孕率（《模块二》§17.5）。
 *
 * 旧口径 = 10% × 配偶 `pregCoef`（儿子境界完全没参与）；B17-a 起改成
 * **按男方（子嗣本人）的境界段取自然 p** —— 凡人 0.138% / 练气 0.0317% /
 * 筑基 0.0165% / 金丹 0.0039%。年龄衰减由调用方乘 `fertilityCoefOf`（配偶的窗口）。
 */
export const spouseChanceOf = (spouse, { fatherTier = 'mortal', fertilityBonus = 0 } = {}) => {
  const bonus = Math.min(Math.max(Number(fertilityBonus) || 0, 0), 0.3)
  return clamp01(naturalChanceOf(fatherTier) * (1 + bonus))
}

/**
 * 掷一次受孕。纯一句 `rng() < chance`，**不设保底**。
 * `chance` 可由调用方传入（已乘年龄系数的当日概率）；不传则回落到 `spouseChanceOf`。
 */
export const rollSpousePregnancy = ({ spouse, chance, fatherTier = 'mortal', rng = Math.random } = {}) =>
  rng() < (Number.isFinite(chance) ? chance : spouseChanceOf(spouse, { fatherTier }))

/**
 * 这一对还能不能生 —— **只判配偶的育龄窗口**（B17-a 删掉了「每对 6 胎」）。
 *
 * `now` 不传 = 无法算年龄 → 返回 true（老调用/断言兼容）。
 * 已怀的胎不读这里：出生只看 `spouseStatusEndTime`（人口上限也只拦新婚配/新受孕）。
 */
export const coupleHasRoomOf = (child, nowGameSeconds = null) => {
  if (!child?.spouse) return false
  // 老档配偶还没有 birthTime（读档归一化会补）：当作育龄内
  if (nowGameSeconds == null || !Number.isFinite(Number(child.spouse.birthTime))) return true
  const age = spouseAgeYearsOf(child, nowGameSeconds)
  if (age == null) return true
  return fertilityCoefOf(age, fertilityWindowOf(fertilityTierOfRank(child.spouse.rank), rankLifespanOf(child.spouse.rank))) > 0
}

/**
 * 桂冈自己的侍妾还能不能留宿。
 *
 * 2026-11-08：人口上限不再拦桂冈本人的生育（上限只限制子嗣的婚配/受孕）。
 * 2026-11-10 B17-a：**「每名侍妾 6 胎」已删除** —— 唯一闸门是**育龄窗口**
 * （年龄 ≥ 育龄终点 ⇒ 受孕率恒为 0，挑上只会白花体力）。
 * 不传 `now` = 只判在世（老调用/断言兼容）。
 */
export const wifeHasRoomOf = (wife, nowGameSeconds = null) => {
  if (!isAliveWife(wife)) return false
  if (nowGameSeconds == null) return true
  const age = wifeAgeYearsOf(wife, nowGameSeconds)
  return age == null || fertilityCoefOf(age, wifeFertilityWindowOf(wife)) > 0
}

/**
 * **颐养**（2026-12-02）：在世但已过育龄的侍妾。
 *
 * 用户拍板：颐养 **不占内宅名额**（可以继续纳新妾），也 **不接客**，
 * 但 **月饷照发到寿终**（`planWifeStipendsOf` 读全量 `wives`，不在这里过滤）。
 * 不落存档字段 —— 纯按年龄派生，读档 / 时间推进自动生效。
 */
export const isRetiredWifeOf = (wife, nowGameSeconds = null) => {
  if (!isAliveWife(wife)) return false
  if (nowGameSeconds == null) return false
  return !wifeHasRoomOf(wife, nowGameSeconds)
}

/**
 * 大境界 `tier` → 子嗣总上限（2026-10-31 按境界解锁）。
 * 未知 tier（含尚未落地的 `nascent` 以外的脏值）回落到练气档 626。
 */
export const populationCapOf = (tier = 'qi') =>
  TUNING.breeding.populationCapByTier[tier] ?? TUNING.breeding.populationCap

/** 大境界 `tier` → 内宅人数上限（2026-10-31 按境界解锁；未知回落到练气档 36） */
export const householdCapOf = (tier = 'qi') =>
  TUNING.gacha.householdCapByTier[tier] ?? TUNING.gacha.householdCap

/** 全族是否已达上限（只数活着的；陨落者腾出名额） */
export const populationCapReached = (offspringList = [], cap = TUNING.breeding.populationCap) =>
  (offspringList || []).filter(c => c?.status !== 'fallen' && c?.status !== 'passed_away').length >=
  cap

// ---------- 内宅周报（2026-11-08）----------
/**
 * 周报周期 = **7 游戏天**（用户 2026-11-08 拍板）。
 *
 * 为什么需要：24×/168× 下 1 游戏天只有 4 / 0.57 现实秒，逐条流水既读不过来、
 * 又会把「今夜未留宿」这类按天的状态刷成噪声。改成按周汇总计数后，
 * 金丹下一条周报约 4 现实秒（筑基约 28 秒），阅读节奏才正常。
 */
export const COURT_WEEK_DAYS = 7
/** 周报列表保留最近多少周（只留非空周） */
export const COURT_WEEKLY_LOG_LIMIT = 20
/**
 * 周报数据形状版本（2026-11-08 第 2 版）。
 *
 * 第 1 版是「单一本周累加器 + log」，离线重放时事件乱序到达，会把整段离线
 * 记成一周、还会冒出假的「第 1 周」。第 2 版改成**按周分桶**。
 * 版本不匹配 ⇒ 整份重置（回显层，丢历史无害）。
 */
export const COURT_WEEKLY_VERSION = 2

/** 游戏秒 → 第几游戏周（1 起） */
export const courtWeekOf = gameSeconds =>
  Math.floor(Math.max(0, Number(gameSeconds) || 0) / (GAME_SECONDS_PER_DAY * COURT_WEEK_DAYS)) + 1

/** 一周的空计数（字段集合是唯一真源，UI 与断言都读它） */
export const emptyCourtWeekStats = () => ({
  /** 留宿人次（不是人数：同一人可能多晚） */
  interact: 0,
  /** 留宿**人数**（去重后的侍妾数）—— 用户 2026-11-08 要求单独列出 */
  interactPeople: 0,
  /** 有喜人数 */
  pregnancies: 0,
  /** 诞下（桂冈亲生） */
  births: 0,
  /** 其中带灵根 */
  rootedBirths: 0,
  /** 自动洗命消耗的洗命符张数（2026-11-21 待办 #4） */
  autoWashes: 0,
  /** 触发过自动洗命的子嗣人数 */
  autoWashBirths: 0,
  /** 子嗣成婚对数 */
  marriages: 0,
  /** 添孙（子嗣的后代） */
  grandchildren: 0,
  /** 妻妾寿终 */
  wifeDeaths: 0,
  /** 子嗣寿终 */
  offspringDeaths: 0,
  /** 子嗣修为精进（突破）人数 */
  breakthroughs: 0
})

/**
 * 把本周留宿过的侍妾 id 并进去重集合。
 *
 * 周报要同时报「人数」和「人次」：`interact` 累加人次，
 * `interactPeople` 由这个集合的 length 派生。**只存 id → 体积最多 = 内宅上限**。
 */
export const unionWifeIdsOf = (seen = [], ids = []) => {
  const set = new Set((Array.isArray(seen) ? seen : []).map(String).filter(Boolean))
  for (const id of ids || []) {
    if (id) set.add(String(id))
  }
  return [...set]
}

/** 这一周有没有任何计数（全 0 的周不写进周报列表） */
export const hasCourtWeekActivityOf = stats =>
  Object.values(stats || {}).some(v => (Number(v) || 0) > 0)

/**
 * 一周计数 → 分项文案（`{ key, text }`，0 项省略）。
 *
 * 周报文案与金丹表格共用这一批字符串：卡片一行拼全部，表格把
 * interaction / pregnancies / births 拆成独立列、其余进「事件摘要」。
 */
const courtWeekPartTextsOf = (stats = {}) => {
  const n = key => Number(stats?.[key]) || 0
  const parts = []
  if (n('interact')) {
    // 人数优先（用户 2026-11-08 要求）；老计数只有人次时退回人次
    const people = n('interactPeople')
    parts.push({
      key: 'interact',
      text: people ? `留宿 ${people} 人（${n('interact')} 人次）` : `留宿 ${n('interact')} 人次`
    })
  }
  if (n('pregnancies')) parts.push({ key: 'pregnancies', text: `有喜 ${n('pregnancies')} 人` })
  if (n('births')) {
    parts.push({
      key: 'births',
      text:
        `诞下 ${n('births')} 人` +
        (n('rootedBirths') ? `（有灵根 ${n('rootedBirths')}）` : '')
    })
  }
  if (n('autoWashes')) {
    // 自动洗命（2026-11-21）：只报「花了几张、洗了几人」，明细在内宅流水里
    parts.push({
      key: 'autoWashes',
      text:
        `洗命 ${n('autoWashes')} 次` +
        (n('autoWashBirths') ? `（${n('autoWashBirths')} 人）` : '')
    })
  }
  if (n('marriages')) parts.push({ key: 'marriages', text: `成婚 ${n('marriages')} 对` })
  if (n('grandchildren')) parts.push({ key: 'grandchildren', text: `添孙 ${n('grandchildren')} 人` })
  if (n('wifeDeaths')) parts.push({ key: 'wifeDeaths', text: `妻妾寿终 ${n('wifeDeaths')} 人` })
  if (n('offspringDeaths')) {
    parts.push({ key: 'offspringDeaths', text: `子嗣寿终 ${n('offspringDeaths')} 人` })
  }
  if (n('breakthroughs')) parts.push({ key: 'breakthroughs', text: `修为精进 ${n('breakthroughs')} 人` })
  return parts
}

/** 一周的计数 → 一行周报文案（0 项省略；全 0 = 「无事」） */
export const courtWeekReportTextOf = (stats = {}) => {
  const parts = courtWeekPartTextsOf(stats).map(p => p.text)
  return parts.length ? parts.join(' · ') : '无事'
}

/** 金丹表格里已经单独成列的三项 —— 「事件摘要」列不再重复 */
const COURT_WEEK_PRIMARY_KEYS = ['interact', 'pregnancies', 'births']

/** 金丹表格的「事件摘要」列（2026-11-22 待办 #2；全 0 = 「—」） */
export const courtWeekOtherTextOf = (stats = {}) => {
  const parts = courtWeekPartTextsOf(stats)
    .filter(p => !COURT_WEEK_PRIMARY_KEYS.includes(p.key))
    .map(p => p.text)
  return parts.length ? parts.join(' · ') : '—'
}

/** 距某个绝对游戏秒还有多少**天**（向上取整，已过期归 0） */
export const remainingDays = (statusEndTime, nowGameSeconds) =>
  Math.max(
    0,
    Math.ceil(((Number(statusEndTime) || 0) - (Number(nowGameSeconds) || 0)) / GAME_SECONDS_PER_DAY)
  )

const hasNumber = value =>
  value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))

/**
 * 老档妻妾的生命周期 / 经期补全（2026-10-19）。
 *
 * 新档在 `newWife` / `generateMaiden` 里已经写好；老档 wives 数组会被存档整体替换，
 * `deepMerge` 补不到，只能在这里用 **FNV 稳定哈希**补 —— 绝不能 `Math.random()`，
 * 否则刷新一次年龄/经期就变。
 */
export const legacyWifeProfile = (wife, tuning = TUNING) => {
  const seed = `${wife?.id || ''}|${wife?.name || ''}`
  const [aLo, aHi] = tuning.lifecycle.ageRange
  const [cLo, cHi] = tuning.cycle.cycleRange
  const [pLo, pHi] = tuning.cycle.periodRange
  const cycleDays = cLo + Math.floor(stableUnit(`${seed}|cycleDays`) * (cHi - cLo + 1))
  const periodDays = pLo + Math.floor(stableUnit(`${seed}|periodDays`) * (pHi - pLo + 1))
  return {
    entryAgeYears: aLo + Math.floor(stableUnit(`${seed}|age`) * (aHi - aLo + 1)),
    cycleDays,
    periodDays,
    cycleOffsetDays: Math.floor(stableUnit(`${seed}|cycleStart`) * cycleDays)
  }
}

/**
 * 读档补全妻妾的年龄/寿元/经期；返回新对象（无需改动时返回原对象）。
 * 老死判定放在这里，保证读档后立刻把已经超龄的妻妾标成 `passed_away`。
 * ⚠ 怀孕/产后中的妻妾**顺延**到恢复结束再判老死，避免诞生队列出现半死状态。
 */
export const normalizeWifeOnLoad = (wife, nowGameSeconds, tuning = TUNING) => {
  if (!wife) return wife
  const now = Number(nowGameSeconds) || 0
  const profile = legacyWifeProfile(wife, tuning)
  const perYear = tuning.lifecycle.daysPerYear * GAME_SECONDS_PER_DAY
  let changed = false
  const next = { ...wife }

  if (!hasNumber(next.birthTime)) {
    const entry = hasNumber(next.entryAgeYears) ? Number(next.entryAgeYears) : profile.entryAgeYears
    next.entryAgeYears = entry
    next.birthTime = now - entry * perYear
    changed = true
  }
  if (!hasNumber(next.lifespanYears)) {
    next.lifespanYears = wifeLifespanOf(next, tuning)
    changed = true
  } else if (
    // 女修妻妾（P9+）的寿元按境界另算；老档/位阶晋升后同步一次
    wifeIsCultivatorOf(next, tuning) &&
    Number(next.lifespanYears) !== wifeLifespanOf(next, tuning)
  ) {
    next.lifespanYears = wifeLifespanOf(next, tuning)
    changed = true
  }
  if (!hasNumber(next.cycleDays)) {
    next.cycleDays = profile.cycleDays
    changed = true
  }
  if (!hasNumber(next.periodDays)) {
    next.periodDays = profile.periodDays
    changed = true
  }
  if (!hasNumber(next.cycleStartTime)) {
    next.cycleStartTime = now - profile.cycleOffsetDays * GAME_SECONDS_PER_DAY
    changed = true
  }
  /**
   * 月饷（2026-11-14 B6）：老档没有这两个字段。
   * `stipendMonthsPaid` 补 **1**（= 已经领过，不吃 P1 的首月 8 大子）——
   * 老档在被月饷覆盖之前已经白住了很久，不该在读档那一刻补一笔折扣。
   */
  if (!hasNumber(next.stipendMonthsPaid)) {
    next.stipendMonthsPaid = 1
    changed = true
  }
  if (!hasNumber(next.stipendOwedMonths)) {
    next.stipendOwedMonths = 0
    changed = true
  }

  // 超龄：只在不孕/不产的状态下判，怀孕/产后顺延。
  // ⚠ 即使字段都齐全（changed=false）也要判，否则老档里已超龄的妻妾要等到第二天才死。
  let died = false
  if (
    next.status !== 'passed_away' &&
    next.status !== 'pregnant' &&
    next.status !== 'recovering'
  ) {
    const age = (now - Number(next.birthTime)) / perYear
    if (age >= Number(next.lifespanYears)) {
      next.status = 'passed_away'
      next.statusEndTime = null
      next.passedAwayAt = now
      died = true
    }
  }

  return changed || died ? next : wife
}

/**
 * 读档归一化（P12.3）：把旧档按 **270/30 天**写下的孕育/产后到期时间，等比折算到当前的 **90/10 天**。
 *
 * 只处理「剩余时长 > 当前完整周期」的记录 —— 新档不可能超过 90 天（产后 10 天），
 * 命中它的一定是旧口径。折算保留**已过时长的比例**：
 * 旧档剩 160/270 → 新档剩 160 × (90/270) ≈ 53.3 天。
 *
 * ⚠ 逾期记录（end <= now）不折算，交给读档自愈的结生逻辑。
 * ⚠ 返回新对象；不需要改时返回原对象，调用方可用 `!==` 判断。
 */
export const normalizePregnancy = (wife, nowGameSeconds, tuning = TUNING) => {
  if (!wife) return wife
  const now = Number(nowGameSeconds) || 0
  const end = Number(wife.statusEndTime) || 0
  const P = tuning.pregnancy

  if (wife.status === 'pregnant') {
    // 新档：本次孕期在受孕时已锁定（自然 250–310 / 奖励 90）；**锁定值优先，不按新基准重算**。
    // ⚠ 老档没有 pregnancyDays（90 天口径时代）→ 按 `legacyLockDays` 锁定，
    //   **绝不能拿 `P.days`（280）去套** —— 那会把一胎 90 天的孕直接拉长到 280 天。
    const full = (hasNumber(wife.pregnancyDays) ? Number(wife.pregnancyDays) : P.legacyLockDays) * GAME_SECONDS_PER_DAY
    const remaining = end - now
    // 只有「剩余 > 当前完整周期」才可能是更早的 270 天口径；新档不会命中。
    if (remaining > full) {
      const scaled = remaining * (P.legacyLockDays / P.legacyDays)
      return { ...wife, statusEndTime: now + scaled, pregnancyStartTime: now + scaled - full }
    }
    if (!wife.pregnancyStartTime && end > now) {
      return { ...wife, pregnancyStartTime: end - full }
    }
  }

  if (wife.status === 'recovering') {
    const full = P.recoveryDays * GAME_SECONDS_PER_DAY
    const remaining = end - now
    if (remaining > full) {
      const scaled = remaining * (P.recoveryDays / P.legacyRecoveryDays)
      return { ...wife, statusEndTime: now + scaled, recoveryStartTime: now + scaled - full }
    }
    if (!wife.recoveryStartTime && end > now) {
      return { ...wife, recoveryStartTime: end - full }
    }
  }

  return wife
}
