import { toRaw } from 'vue'
import { GameDB } from '../db'
import { encryptCipher, cipherToSaveText, decryptData, validateData, SAVE_VERSION } from '../../plugins/crypto'
import { createSaveTransport } from '../../plugins/saveTransport'
import { stringifySnapshot } from '../../plugins/jsonSnapshot'
import { hydrateItemDefsOnLoadOf, stripItemDefsForSaveOf } from '../../plugins/itemCompact'
import {
  setCurrentTime,
  clearEventPauses,
  clearManualPause,
  holdClockTicks,
  releaseClockTicks
} from '../../plugins/gameClock'
import { shouldSettleOffline } from '../../plugins/offlineSimulation'
import { MODES } from '../../plugins/idleMode'
import { createSaveScheduler } from '../../plugins/saveThrottle'
import { tabLock } from '../../plugins/tabLock'
import { markSaveFailed, clearSaveFailed } from '../../plugins/saveStatus'
import {
  mapLegacyRealmLevel,
  legacyMaxCultivationOf,
  getRealmName,
  getBodyRealmName,
  baseExpOf,
  REALM_MAX_LEVEL
} from '../../plugins/realm'
import { offspringLevelCostOf, TUNING as INNER_TUNING } from '../../plugins/innerCourt'
import { QI_ART_MAP, artGradeOf } from '../../plugins/cultivationData'
import { STARTER_RECIPE_IDS } from '../../plugins/arts'
import { HINT_KEYS } from '../../plugins/uiHints'
import { qiArtCumulativeHoursOf, qiArtLevelCostOf } from '../../plugins/harmony'
import { normalizeWeekLoopState } from '../../plugins/weekLoop'
/**
 * 清档标记的 localStorage 键。
 * **刻意不放 store state** —— 那样它会被写进新档、永久为真，
 * 导致每次启动都弹一次「存档已重置」。
 */
export const SAVE_WIPED_KEY = 'saveWiped'

/**
 * 读档前存档里记的「最后一次在线墙钟时间」（毫秒）。
 *
 * ⚠ **刻意放模块闭包、不进 `$state`**：它一旦进 state，就会被 `deepMerge` 当成普通字段
 * 参与迁移与重置；而离线时长必须是「这次读档一次性算清」的。
 * ⚠ 迁移里的 `saveData()` 必须写回**这个旧值**，不能写 `Date.now()` ——
 * 否则迁移一存，离线时长就被清零，玩家这次的离线收益直接蒸发。
 */
let preservedLastOnlineRealMs = null
/**
 * 保存批次深度。离线重放 75 天会产生上万次 `saveData()`（core/innerCourt/dayLoop 到处都有），
 * 每次都是 IndexedDB 加密写入，不吞掉会卡死。批次内直接 return，结束时统一存一次。
 */
let saveBatchDepth = 0

export const beginSaveBatch = () => {
  saveBatchDepth += 1
}
export const endSaveBatch = () => {
  saveBatchDepth = Math.max(saveBatchDepth - 1, 0)
}
export const isSaveBatching = () => saveBatchDepth > 0

/**
 * 落盘节流器（2026-10-29 P58）。
 *
 * ⚠ **刻意放模块闭包、不进 state**：它带着定时器句柄与「脏」标记，
 *   进 state 就会被序列化、被 `$reset()` 重建（旧定时器还挂着 → 幽灵落盘）。
 *
 * 为什么需要它：tick 里每秒至少一次 `saveData`（练功切片 `gainSpirit` + `cultivate` 各一次），
 * 每次整档加密写库 ⇒ 主线程 100%（P58 实测主界面 1.7 帧）。
 * 现在最多 15 秒一次，关键点用 `saveData({ force: true })` / `flushSave()` 顶穿。
 */
let saveScheduler = null
const schedulerOf = store => {
  if (!saveScheduler) {
    saveScheduler = createSaveScheduler({ write: () => store.persistSnapshot() })
  }
  return saveScheduler
}

/**
 * 主线程兜底写盘（2026-12-24 C）：加密 + 写库。Worker 不可用 / 传输失败时才走到这里。
 * 失败按阶段打 `stage` 标记，`persistSnapshot` 据此区分「加密失败」与「写库失败」的提示。
 */
const writeCipherOnMainThread = async json => {
  // 二进制密文（WebCrypto 通路）或老格式字符串（无 WebCrypto 回退），与 Worker 同口径
  const encryptedData = await encryptCipher(json)
  if (!encryptedData) {
    const error = new Error('encrypt failed')
    error.stage = 'encrypt'
    throw error
  }
  try {
    await GameDB.setData('playerData', encryptedData)
  } catch (error) {
    const wrapped = new Error(error?.message || 'IndexedDB write failed')
    wrapped.stage = 'write'
    wrapped.cause = error
    throw wrapped
  }
}

/**
 * 落盘传输（同 `saveScheduler`）：模块闭包、不进 state —— 它带着 Worker 句柄与在飞请求表。
 */
let saveTransport = null
const saveTransportOf = () => {
  if (!saveTransport) {
    saveTransport = createSaveTransport({ writeMainThread: writeCipherOnMainThread })
  }
  return saveTransport
}

const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * 深合并存量存档到初始 state 上。
 *
 * - 对象递归合并：新增字段能拿到默认值，旧档缺字段也不会报错
 * - 数组与原始值**整体替换**（items / herbs / equippedArtifacts 绝不能按元素合并）
 * - structuredClone 切断与解密结果的引用共享，避免改到缓存里的对象
 */
export const deepMerge = (target, source) => {
  for (const [key, value] of Object.entries(source || {})) {
    if (value === undefined) continue
    target[key] =
      isPlainObject(value) && isPlainObject(target[key])
        ? deepMerge({ ...target[key] }, value)
        : structuredClone(value)
  }
  return target
}

export const state = () => ({
  // 是否新玩家
  isNewPlayer: true,
  /**
   * 本次会话是否已读完档（2026-11-22 S2）。
   * **会话态、不进存档**（`persistSnapshot` 会把它剔掉）——
   * 给「读档前别弹新手引导」这类判断用：读档前默认 state 与老档分不清。
   */
  sessionHydrated: false,
  /**
   * 界面引导标记（2026-12-03 A2 阶段 4）。
   *
   * `hintsSeen` 的键见 `plugins/uiHints.js` 的 `HINT_KEYS`：页面首次进入的
   * 一次性叙事描写弹过就置 true。老档读档时统一静默补 true —— **不补弹**。
   * ⚠ 默认必须是空表：新档没有存档可合并，读到空表才会触发第一次。
   */
  ui: {
    hintsSeen: {}
  },
  // GM模式开关
  isGMMode: false,
  // 主题设置
  isDarkMode: localStorage.getItem('darkMode') === 'true',
  /**
   * 仙龄刻度版本（2026-10-28）。
   *
   * 3 = 「45 游戏天 = 1 仙龄岁」；0 = 老档（15 天/岁，未迁移）。
   * ⚠ 默认值**必须是 0**：`$reset()`（导入存档 / GM 重置）会把 state 打回默认，
   *   若默认是 3，导入一份老档就会跳过迁移，全族人一夜之间「返老还童」。
   */
  ageScaleVersion: 0,
  /**
   * 境界刻度版本（2026-10-30，18 级 → 30 级）。
   *
   * 10 = 已迁到 30 级表；0 = 老档（18 级表，未迁移）。
   * ⚠ 默认值**同样必须是 0** —— 理由同上：导入老档后必须真的跑一遍 `migrateRealmScale`。
   */
  realmScaleVersion: 0,
  /**
   * 内功配平版本（2026-11-01，P56-d：`maxCultivation` 换成有效上限）。
   *
   * 1 = 已按 `INNER_PACE` 缩放；0 = 老档（`maxCultivation` 还是裸 `Base_Exp`）。
   * ⚠ 默认值**必须也是 0** —— 导入老档后要真的跑一遍 `migratePaceScale`。
   */
  paceVersion: 0,
  /**
   * 功法升级曲线版本（2026-11-02，B15-a）。
   *
   * 1 = 已迁到「100 × 1.5^(层−1)」递增曲线；0 = 老档（固定 100 游戏小时/层）。
   * ⚠ 默认值**必须也是 0** —— 导入老档后要真的跑一遍 `migrateQiArtPace`。
   * 迁移**保留当前层数与层内进度**，不让老玩家掉层。
   */
  qiArtPaceVersion: 0
})

export const getters = {}

export const actions = {
  // 更新HTML暗黑模式类
  updateHtmlDarkMode(isDarkMode) {
    const htmlEl = document.documentElement
    if (isDarkMode) {
      htmlEl.classList.add('dark')
    } else {
      htmlEl.classList.remove('dark')
    }
  },
  // 初始化玩家数据
  async initializePlayer() {
    // 每次进这个函数都从「没有基线」开始：老档 / 新档 / 导入存档都不该继承上一次的墙钟时间
    preservedLastOnlineRealMs = null
    // B 性能专项（2026-12-24）：读档 / 导入 / 重置前丢弃在飞的周结算分片作业，
    // 否则它的定时器会在新状态上继续跑（相位闭包还指着旧 store 的数据）。
    this.cancelWeekSettlement?.()
    /**
     * 本次是否**全新开局**（无存档 / 存档被作废）。
     * 两条用途：
     *   ① 跳过 P25 的「老档 → 新刻度」属性迁移（见下方，2026-11-26 修）；
     *   ② 发开局灵宠（#5，2026-11-26）。老档一律不发，这是预期行为。
     */
    let freshStart = false
    /**
     * 存档里**原本就有** `ui.hintsSeen` 吗（2026-12-03 A2 阶段 4）。
     * 老档判定用它、不用 `isNewPlayer` —— 新玩家领完开局红包后可能很久才第一次进飞鹰阁，
     * 那时 `isNewPlayer` 已是 false，按它判会把新档误当老档、从此看不到这批描写。
     */
    let savedHasHints = false
    try {
      const savedData = await GameDB.getData('playerData')
      if (savedData) {
        // 2026-10-29 P58：解密改成异步（WebCrypto AES-GCM）；2026-12-26 起库里存二进制密文
        // （`Uint8Array`），老档仍是 base64 / CryptoJS 文本串 —— `decryptData` 两种都吃
        const decryptedData = await decryptData(savedData)
        if (decryptedData && validateData(decryptedData)) {
          // saveVersion 只用于版本判定，不写进 state
          // lastOnlineRealMs 同理：它是**这次读档要用的基线**，放闭包不放 state
          const { saveVersion, lastOnlineRealMs, ...playerData } = decryptedData
          preservedLastOnlineRealMs = Number.isFinite(Number(lastOnlineRealMs))
            ? Number(lastOnlineRealMs)
            : null
          savedHasHints = isPlainObject(playerData.ui?.hintsSeen)
          // 存档瘦身 C（2026-12-26）：物品只存实例，读档时按底材把剥掉的静态展示字段补回
          // （只补缺失字段、不覆盖已有值；老档本来就有全部字段，这里是 no-op）
          hydrateItemDefsOnLoadOf(playerData)
          deepMerge(this.$state, playerData)
        } else {
          // 校验失败（含旧版本存档）：清掉，以新档重开，避免旧数据污染新结构。
          // 落一个标记，供 App.vue 启动时向玩家解释「不是丢档，是版本更新」。
          await GameDB.deleteData('playerData')
          localStorage.setItem(SAVE_WIPED_KEY, '1')
          this.clockGameTime = 0
          freshStart = true
          console.info('存档数据无效或版本过旧，已丢弃并以新档重开')
        }
        // 把存档里的游戏时间回灌进时钟 —— 少了这一步，刷新页面日期会归零。
        // 放在这里而不是 startClock()：App.vue 的 onMounted 早于 initializePlayer 完成。
        setCurrentTime(this.clockGameTime)
      } else {
        freshStart = true
      }
    } catch (error) {
      console.error('加载存档失败:', error)
      preservedLastOnlineRealMs = null
      // 没合并进任何数据 ⇒ 后面看到的就是默认 state，按新档处理
      freshStart = true
    }

    /**
     * **新档不能跑「老档 → 新刻度」的属性迁移**（2026-11-26，#5 顺手修）。
     *
     * `migrateAttributeScale` 的默认版本是 0（导入老档必须真跑一遍），新档同样会进；
     * 但 state 初值已经是 P25 之后的 **100 / 1,000 / 50**，再 ×10 会让练气一层本体
     * 变成 **1,000 / 10,000 / 500**（真值表 §5.10 的 10 倍，炼体加成会显示 +155 而不是 +15）。
     * 新档没有旧数据可迁，直接把标记拉到当前值。
     * **只动这一条** —— 其余迁移对新档本来就是 no-op（空背包 / 空子嗣 / 默认功法）。
     */
    if (freshStart) this.attributeScaleVersion = 1
    // 新档 state 初值已是现行 INNER_PACE / OUTER_PACE，直接置 PACE 迁移到当前版本（v4）
    if (freshStart) this.paceVersion = 4
    // 词条 v2 · M3（2026-12-23）：新档显式空表（`buildInitialPractice` 也带默认，双保险）
    if (freshStart && this.practice) this.practice.robbedTraits = []

    // 货币迁移，必须早于任何模块读钱，顺序不能反：
    //   1. 货币 v2（2026-10-20）：四字段折叠成 { secular, spiritual, strategic }；
    //   2. 货币 v4（2026-10-31 回滚 A1）：`spiritual1/2/3` 三档合并回 `spiritual` 总一阶数；
    //   3. 旧 `spiritStones` 1:1 当一阶灵石，90% 留一阶、10% 拆金页子/大子；
    //   4. 已经按旧 1:10 迁移过的存档，补一次差额。
    // 四步都幂等，新档 no-op。
    // 功法库 90 本（2026-10-31）：删掉的《御器诀》要从老档里摘干净，
    // 否则 `active` 指向不存在的 id，契合度恒为 0，破境直接卡死。
    const qiArtsMigrated = this.migrateQiArtsV2()
    // 2026-11-02（B15-a）：功法升级从「固定 100h/层」改成「100 × 1.5^(层−1)」。
    // 必须紧跟 `migrateQiArtsV2` —— 先清掉已删除的御器诀，再换算剩余功法的时长。
    // 迁移保留层数与层内进度，老档不掉层。
    const qiArtPaceMigrated = this.migrateQiArtPace()
    const structureMigrated = this.migrateCurrencyV2()
    const tiersMerged = this.migrateCurrencyV4()
    const legacyMigrated = this.migrateLegacyCurrency()
    const legacyFixed = legacyMigrated ? false : this.fixLegacyCurrencyRate()
    // 2026-10-22：老档里开出的灵器/灵兽补上装备部位、面板与灵宠身份
    const itemsMigrated = this.migrateItemInstances()
    // 2026-10-23（P36）：13 槽 → 5 槽。拔下来的只进背包、不自动卖。
    const equipMigrated = this.migrateEquipSlotsV2()
    // 2026-10-25（P43）：灵兽删精华/升星，等级归 1、面板换新口径
    const petsMigrated = this.migratePetsV2()
    // 出战灵兽与背包里的同 id 项是两份拷贝；不重新指回去，同修等级只涨在出战那份上，
    // 背包/秘境名单永远显示旧等级（2026-10-27 修）。
    const petsRelinked = this.relinkActivePet()
    // 2026-11-16（P25）：本体四属性 ×10 + 灵兽面板换新公式（大境界基数 1/4/16）。
    // 必须紧跟 `relinkActivePet` —— 它要按出战灵兽的 tier/level 重算面板再回填本体。
    const attributeScaleMigrated = this.migrateAttributeScale()
    // 2026-10-29（P55-a）：仙龄刻度统一到 365 天/岁（练气期 1:1）。
    // 必须早于 `normalizeInnerCourtOnLoad` —— 那边的老死判定/阶段回填都按新刻度
    // 读 `birthTime`，先迁才不会误判超龄。
    const ageScaleMigrated = this.migrateAgeScale()
    // 2026-12-23（批次 21）：子嗣人口层折叠。必须晚于 `migrateAgeScale`（年龄按新刻度算）、
    // 早于 `normalizeInnerCourtOnLoad`（被折叠条目不再补字段）与离线结算（离线块按人口层跑）。
    // 第 3 节开关已开（`POPULATION_FOLD_ENABLED = true`）：>800 老档读档即折叠；未过线 / 已启用幂等返回 false。
    const offspringPopulationMigrated = this.migrateOffspringPopulation()
    // 2026-12-23（批次 21 第 4 节）：气运轮盘待抽从 `lottery.queue`（一胎一段）改为按档累计
    // `pendingByTier`。必须早于离线结算 —— 离线重放会把新抽数按新形状累计。
    const lotteryMigrated = this.migrateLotteryQueueToPendingByTier()
    // 2026-10-30：18 级 → 30 级（每个大境界 10 层）。必须早于同样的那些判定：
    //   寿终 / 离线分段看 `realmTierOf`、子嗣修炼看 `offspringLevelCostOf`。
    const realmScaleMigrated = this.migrateRealmScale()
    // 2026-11-01（P56-d）：内功 `maxCultivation` 从裸 Base_Exp 换成有效上限（PACE）。
    // 必须紧跟在 `migrateRealmScale` 后面 —— 那边刚把层号/上限对齐到 30 级表。
    const paceScaleMigrated = this.migratePaceScale()
    // 2026-10-29（P57）：灵植/灵材/灵草合并成「一条带 count」。
    // 必须在 `migrateItemInstances` 之后（那边补 equipSlot/category 相关字段），
    // 且必须在离线结算之前 —— 否则重放期间又会往碎片数组里加，白合并一遍。
    const stacksMigrated = this.migrateStacks()
    // 2026-12-26（快办批-2）：聚气丹 → 回气丹、凝神丹 → 清心丹。
    // 老档消耗品堆的 `name` 是出货时的配方名快照，按 `baseId` 对回配方表刷新（只改展示名，幂等）。
    const consumableNamesFixed = this.migrateConsumableNames()
    // 2026-11-08：灵草退役 → 迁并进灵植。必须在 `migrateStacks` 之后（先合并成堆再折算，
    // 否则一株一条老档要折算几千次）且**在离线结算之前** —— 离线重放里秘境还会掉灵草。
    const herbsMerged = this.migrateHerbsToPlants()
    // 2026-11-08（P44 #8）：宝匣开箱 pick 加成分布。**老档不迁移**（全部 +0），
    // 这里只收敛形状，保证 `openChestAt` 读 `chestBonus[tier]` 时不会踩到脏数据。
    const chestBonusNormalized = this.normalizeChestBonus()
    // 2026-11-07（B11-a1）：百艺从「凭空产出」改「真实扣料 + 进度条」。
    // 只补字段 + 补学开局配方 + **默认不勾**（《数据定案》§7.1 翻案）；
    // 老档已有的产物/累计件数一律不动。
    const artsMigrated = this.migrateArtsV2()
    // 2026-11-07（B11-a2）：三艺 + 残页解锁。必须紧跟 v2 ——
    // 它要把旧 `pillFragments`（丹方残页）折算成炼丹残页并清空旧字段。
    const artsV3Migrated = this.migrateArtsV3()
    // 2026-11-20（P15.8）：熟练度四档 → 五档，`skill` 从「完成次数」改存「加权经验」。
    // 必须紧跟 v3（v3 会补 knownRecipes，v4 要按**最高已解锁配方的阶**定系数）。
    const artsV4Migrated = this.migrateArtsV4()
    // 2026-12-08：在研配方字段 `focus` 与精力字段撞键，改名 `focusRecipe`。
    // 11-30 ~ 12-08 的档要在这里把对象搬回去，并把精力恢复成数字。
    const artsV5Migrated = this.migrateArtsV5()
    // 2026-12-23（B17-b W3）：金丹周引擎状态归一。老档没有 `weekLoop` ⇒ 补默认计划 +
    // 游标抬到「当前周 − 1」（已过去的周不追溯补算）。必须早于离线结算 ——
    // 离线归来后还要再对齐一次（离线块已经结过当前半周，见下方 alignWeekLoopCursor）。
    const weekLoopMigrated = this.migrateWeekLoopState()
    // 词条 v2 · M3（2026-12-23）：读档归一化 `practice.robbedTraits`（老档缺字段 → []；
    // 脏档收敛非数组 / 非法条目 / 重复 uid）。不升 SAVE_VERSION。
    const robbedTraitsMigrated = this.normalizeRobbedTraitsOnLoad()
    // 2026-12-24（C 定案）：鸦书邮箱落盘归一化。老档没有 `raven` 字段时 deepMerge 保留
    // 默认空表（无需迁移）；这里只收敛脏结构 / 非法条目。必须在离线结算之前
    // （离线块不产鸦书，但读档恢复的邮箱要能稳定带上未读角标）。
    const ravenMigrated = this.normalizeRavenOnLoad()
    // 2026-12-25（批次 26 段 3）：渡劫终局状态归一。老档没有 `endgame` 字段时 deepMerge 已保留
    // 默认形状（result:null / promptSeen:false / …），无需迁移版本；这里只收敛脏结构 / 未知 result。
    // 必须早于离线结算与下面的败者早退判定。
    const endgameMigrated = this.normalizeEndgameOnLoad()
    if (
      qiArtsMigrated ||
      qiArtPaceMigrated ||
      structureMigrated ||
      tiersMerged ||
      legacyMigrated ||
      legacyFixed ||
      itemsMigrated ||
      equipMigrated ||
      petsMigrated ||
      petsRelinked ||
      attributeScaleMigrated ||
      ageScaleMigrated ||
      offspringPopulationMigrated ||
      lotteryMigrated ||
      realmScaleMigrated ||
      paceScaleMigrated ||
      stacksMigrated ||
      consumableNamesFixed ||
      herbsMerged ||
      chestBonusNormalized ||
      artsMigrated ||
      artsV3Migrated ||
      artsV4Migrated ||
      artsV5Migrated ||
      endgameMigrated ||
      ravenMigrated ||
      weekLoopMigrated ||
      robbedTraitsMigrated
    ) {
      // 读档路径上的落盘一律 force：迁移结果必须当场进库，
      // 不能等节流窗口（这期间玩家可能直接关页，虽然 pagehide 会兜底，但没必要赌）
      await this.saveData({ force: true })
    }

    // 事件暂停的持有者活在 gameClock.js 的**模块闭包**里 —— 刷新页面会清空它，
    // `$reset()`（导入存档 / GM 重置）也清不掉它；而 pendingBirthIds 是存在存档里的。
    // 两边不在这里对齐，就会出现两种坏状态：
    //   · 持有者没了、队列还在 → 弹窗挂着但时钟在走
    //   · 持有者泄漏、队列已空 → 时钟永久卡在 paused_event，且没有任何弹窗能关掉它
    clearEventPauses()
    // 手动暂停同样是会话级（顶栏小标签）：读档 / 导入 / 重置时一并清掉，
    // 否则换了存档还停在「已暂停」且玩家找不到原因。
    clearManualPause()
    // P12.3：旧档孕育/恢复归一化 + 逾期结生。必须在 pendingBirthIds 判空**之前**跑，
    // 否则读档结生的子嗣不会触发弹窗；落盘放在冻结时钟之前。
    const pregnancyChanged = this.normalizeInnerCourtOnLoad()
    if (pregnancyChanged) await this.saveData({ force: true })
    // 飞鹰门（模块五 §13）：老档没有 `faction` 字段，补齐默认形状。
    // 刷新不在这里做 —— 交给下一次日结，避免读档与日界各刷一次。
    const factionChanged = this.normalizeFactionOnLoad()
    if (factionChanged) await this.saveData({ force: true })
    // 2026-12-03 A2 阶段 4：老档没有 `ui.hintsSeen` ⇒ 视为全部已看过，**不补弹**。
    // 新档（freshStart）保持空表，等玩家第一次进对应页面时弹。
    if (!freshStart && !savedHasHints && this.markAllHintsSeen({ save: false })) {
      await this.saveData({ force: true })
    }
    /**
     * 2026-12-25（批次 26 段 3）：**败者终局锁**（`endgame.result === 'defeat'`）。
     *
     * 整档已终局、只读回看：上面已跑完形状归一；从这里起**不跑离线结算 / 周游标 /
     * 四个 reset / 月报 / 传讯补发 / 开局赠宠**，也不改时钟与离线基线 ——
     * 读档后由 `App.vue` 不启钟 + `router` 锁直入 `/endgame`。不写盘（保持终局档原样）。
     */
    if (this.endgameLocked) {
      this.isDarkMode = localStorage.getItem('darkMode') === 'true'
      this.updateHtmlDarkMode(this.isDarkMode)
      this.sessionHydrated = true
      return
    }
    if (this.offspring?.pendingBirthIds?.length) this.pauseClockForEvent('birth')

    // ---- 离线结算（模块九，2026-10-26 B2）----
    // ⚠ 必须排在四个 reset **之前**：那四个 reset 的前提是「不补算离线」，
    //   会把 dayLoop / 探索锚点 / 养伤状态全部按「现在」重置，
    //   重放就没有下线瞬间的配置可续了。
    const settled = await this.settleOfflineOnLoad()

    /**
     * 离线归来（B17-b W3）：离线块已把当前这一周的已经过天数结过了；
     * 把周游标对齐到「刚过去的那一周」——当前半周跳过，下一个完整周起由周引擎接管。
     * ⚠ 只在真的重放过时对齐：没离线时当前周还没被任何人结过，要留给周末整周结算。
     */
    if (settled && this.alignWeekLoopCursor?.(this.clockGameTime)) {
      await this.saveData({ force: true })
    }

    if (!settled) {
      // 「桂冈的一天」的当日状态锚在**绝对游戏秒**上，读档时必须清成「未初始化」，
      // 让它在下一个 tick 按回灌后的 clockGameTime 重建。
      // 不清的话，上一局的锚点会让第一次推进把中间那些游戏秒当作「今天已经过去」补算一遍。
      this.resetDayLoop()
      // 三大挂机：清掉过期的养伤、修正「模式与进度对不上」的脏数据。
      // 必须在 resetDayLoop 之后 —— 回镇守时它会重新锚定当日状态。
      this.resetIdleRuntime()
      // 探索不补算离线时段：把下一次事件重锚到现在之后（离线结算属模块九）。
      // 旧地点 id 会被直接作废 —— 这一条改写必须落盘，否则刷新后还会复活。
      if (this.resetExplorationRuntime(this.clockGameTime)) await this.saveData({ force: true })
      // 秘境：丢掉回放帧、修队伍引用、Buff 门自动选（避免模式永久卡住）。
      // 2026-10-21 起还会给老档的在途 run 补难度轴字段 —— 改过就要落盘。
      if (this.resetSecretRealmRuntime()) await this.saveData({ force: true })
    } else if (this.idleMode !== MODES.GARRISON) {
      // 重放已经推进了当前挂机模式；dayLoop 是上一段镇守的旧状态，先清掉，
      // 回镇守时由 `resumeGarrisonMode` 按「归来时刻」重新接上。
      // ⚠ 反过来：**镇守模式重放过就不能 reset**，否则整段的当日状态白推。
      this.resetDayLoop()
    }

    // 结算完成：基线换成「现在」，下次读档从此刻起算
    preservedLastOnlineRealMs = null
    // 练气期月报（2026-11-27 #3）：
    //   · 离线重放不触发 month 钩子，跨过的月本来就不出报；
    //   · 回线时当前这个月被离线切了一半 ⇒ 跳过它，从下一个完整月开始计数
    //     （用户拍板「离线不弹」）。
    //   没有离线结算时只做形状归一（老档没这个字段 / 月序号对不上）。
    if (settled) this.startMonthlyReportCleanSlate()
    else this.normalizeMonthlyReportOnLoad()
    // force：离线重放的产出必须当场进库（否则玩家刷新一次就白赚一份）
    if (settled) await this.saveData({ force: true })
    // 批次 22-B（2026-12-25）：读档归一化补发「飞鹰门传讯」——
    // 离线重放里突破不弹（`core.js` 跳过），统一回线到这里一次补；老档已到境界 +
    // 已建鸦巢舍也在这里收到。只在已建鸦巢舍时发，`faction.story.sent` 幂等。
    if (this.checkStoryRavenLetters?.() > 0) await this.saveData({ force: true })
    // 唯一暂停点：子嗣陨落 → 报告未确认前冻结时钟
    if (this.offlineReport?.pausedByFall) this.pauseClockForEvent('offlineFall')

    // 初始化主题设置
    this.isDarkMode = localStorage.getItem('darkMode') === 'true'
    // 同步暗黑模式状态到HTML标签
    this.updateHtmlDarkMode(this.isDarkMode)
    // 2026-11-26（#5）：开局发一只 1 阶下品乌鬣猪妖并自动出战。
    // **只在新档发**（老档不补发 = 预期行为）；必须排在所有迁移之后 ——
    // `migrateAttributeScale` 会按「旧灵宠面板」反推本体，先发会让加成被 ×10。
    // force 落盘：发完立刻进库，否则玩家开页就关、下次仍按无存档走这条路。
    if (freshStart) {
      this.grantStarterPet({ save: false })
      await this.saveData({ force: true })
    }
    // 成就统一检查（2026-12-26 #55）：读档 / 离线重放 / 迁移后的补判入口。
    // 不弹横幅（避免读档瞬间刷屏），有新解锁才补一次 force 落盘。
    const newlyAchieved = this.checkAchievementsNow?.({ save: false, notify: false }) || []
    if (newlyAchieved.length) await this.saveData({ force: true })
    // 2026-11-22 读档完成信号（会话态，不落盘）——
    // 新手引导类弹窗必须等它，否则会在默认 state 上误判成「老档没看过」。
    this.sessionHydrated = true
    // 批次 26 段 4：读档完成即检查一次渡劫资格弹窗（老档已满修为条补弹；离线报告未确认时由它自己延后）。
    // 此后 `App.vue` 的 `startClock()` 会先跑一次 `syncClockRealm()`，弹窗已打开时只补持有暂停、不重弹。
    this.syncTribulationPrompt?.()
  },
  /**
   * 记下一条界面引导已看过（2026-12-03 A2 阶段 4）。
   * 键见 `plugins/uiHints.js`。只影响下一次是否再弹，不产生任何数值。
   * 返回是否真的写入（重复调用是 no-op）。
   */
  markHintSeen(key, { save = true } = {}) {
    if (!key) return false
    if (!isPlainObject(this.ui)) this.ui = { hintsSeen: {} }
    if (!isPlainObject(this.ui.hintsSeen)) this.ui.hintsSeen = {}
    if (this.ui.hintsSeen[key]) return false
    this.ui.hintsSeen[key] = true
    if (save) this.saveData()
    return true
  },

  /** 该引导是否已看过（读档前恒 false —— 页面要等 `sessionHydrated`） */
  hasSeenHint(key) {
    return !!key && !!this.ui?.hintsSeen?.[key]
  },

  /**
   * 把 `HINT_KEYS` 全部标记为已看 —— **只给老档读档归一化用**。
   * 返回是否有改动（有改动才落盘）。
   */
  markAllHintsSeen({ save = true } = {}) {
    let changed = false
    for (const key of HINT_KEYS) {
      if (this.markHintSeen(key, { save: false })) changed = true
    }
    if (changed && save) this.saveData()
    return changed
  },

  // 切换暗黑模式
  toggle() {
    this.isDarkMode = !this.isDarkMode
    localStorage.setItem('darkMode', this.isDarkMode)
    // 更新html标签的class
    this.updateHtmlDarkMode(this.isDarkMode)
    this.saveData()
  },

  /**
   * 境界刻度迁移：18 级表 → 30 级表（2026-10-30）。
   *
   * 层号映射走 `mapLegacyRealmLevel`（初/中/后/圆满 → 一/四/七/十层，按「走完该大境界几成」）；
   * **已攒的修为按 `新旧上限比` 等比缩放**，否则一个满格筑基老号会瞬间掉级。
   * 子嗣同理（上限读 `offspringLevelCostOf`，含筑基段加税）；灵兽等级直接映射层号。
   *
   * ⚠ `realmBreakthroughs` 的**键是层号**，必须跟着重映射 ——
   *   不迁的话老键 15（结丹初期）在新表里会变成「筑基五层」，
   *   讣告会把「四十七岁金丹」写成「四十七岁筑基」。
   *
   * 幂等靠 `realmScaleVersion`；>= 10 直接 no-op。
   */
  /**
   * 功法库 90 本（2026-10-31）：清理库中已删 / 不存在的功法 id。
   *
   * 90 本落盘时删掉了《御器诀》（`vessel_jue`，三维去重时被《双根御兽篇》吃掉）。
   * 老档可能：① `known.vessel_jue` 还在；② `active` 正指着它；③ `artFragments` 里有残页。
   * **不迁的后果**：`QI_ART_MAP[active]` 是 undefined → 功法契合 0 → 综合契合 0 →
   * 所有门槛都过不去，玩家会以为存档坏了。
   *
   * 幂等：没有残留就直接 no-op。
   */
  migrateQiArtsV2() {
    const arts = this.practice?.qiArts
    if (!arts || typeof arts !== 'object') return false
    let changed = false
    const known = arts.known && typeof arts.known === 'object' ? arts.known : {}
    for (const id of Object.keys(known)) {
      if (!QI_ART_MAP[id]) {
        delete known[id]
        changed = true
      }
    }
    arts.known = known
    if (!QI_ART_MAP[arts.active]) {
      // 回落顺序：开局三本优先，再退到任意一本已学的；一本都没有就留空
      const fallback =
        ['gui_blood', 'lv_sequential', 'yuan_ming'].find(id => known[id]) ||
        Object.keys(known)[0] ||
        ''
      if (arts.active !== fallback) {
        arts.active = fallback
        changed = true
      }
    }
    // 2026-12-01 #20 ④：备选功法 —— 书被删 / 没学过 / 等于主修，一律当「未设」。
    // 老档没这个字段时 `undefined` 直接跳过，不写空值、不升版本。
    if (arts.backup && (!QI_ART_MAP[arts.backup] || !known[arts.backup] || arts.backup === arts.active)) {
      arts.backup = null
      changed = true
    }
    const fragments = this.practice.artFragments
    if (fragments && typeof fragments === 'object') {
      for (const id of Object.keys(fragments)) {
        if (!QI_ART_MAP[id]) {
          delete fragments[id]
          changed = true
        }
      }
    }
    return changed
  },

  /**
   * 功法升级曲线（2026-11-02 B15-a）：固定 100 游戏小时/层 → `100 × 1.5^(层−1)`。
   *
   * **保留层数与层内进度**：老档不掉层。旧层数按 100h/层的旧口径反推，
   * 再把 `practiceSeconds` 换到新曲线的「同层同比例」位置。
   * 幂等靠 `qiArtPaceVersion`；>= 1 直接 no-op。
   */
  migrateQiArtPace() {
    if (Number(this.qiArtPaceVersion) >= 1) return false
    /** 旧曲线的唯一常数（《功法系统》§3.2 2026-10-31 口径） */
    const OLD_HOURS_PER_LEVEL = 100
    const known = this.practice?.qiArts?.known
    if (known && typeof known === 'object') {
      for (const [id, entry] of Object.entries(known)) {
        const art = QI_ART_MAP[id]
        if (!art || !entry) continue
        const maxLevel = artGradeOf(art).maxLevel
        const oldHours = Math.max(Number(entry.practiceSeconds) || 0, 0) / 3600
        const oldLevel = Math.min(Math.floor(oldHours / OLD_HOURS_PER_LEVEL) + 1, maxLevel)
        if (oldLevel >= maxLevel) {
          entry.practiceSeconds = qiArtCumulativeHoursOf(maxLevel) * 3600
          continue
        }
        const oldBase = (oldLevel - 1) * OLD_HOURS_PER_LEVEL
        const frac = Math.min(Math.max((oldHours - oldBase) / OLD_HOURS_PER_LEVEL, 0), 1)
        const newHours = qiArtCumulativeHoursOf(oldLevel) + frac * qiArtLevelCostOf(oldLevel)
        entry.practiceSeconds = newHours * 3600
      }
    }
    this.qiArtPaceVersion = 1
    return true
  },

  migrateRealmScale() {
    if (Number(this.realmScaleVersion) >= 10) return false
    const scaleProgress = (value, oldMax, newMax) => {
      const ratio = Number(oldMax) > 0 ? Number(newMax) / Number(oldMax) : 0
      return Math.min(Number(newMax), Math.max(0, (Number(value) || 0) * ratio))
    }
    // ---- 内功 ----
    const oldInner = Math.floor(Number(this.level) || 1)
    const newInner = Math.min(mapLegacyRealmLevel(oldInner) || 1, REALM_MAX_LEVEL)
    const innerRealm = getRealmName(newInner)
    // 层号 > 18 = 已经是新表（脏档 / 版本字段丢了），按存档自带的旧上限缩，别拿 1 当分母
    const oldInnerMax =
      oldInner > 18 ? Number(this.maxCultivation) || innerRealm.maxCultivation : legacyMaxCultivationOf(oldInner, 'inner')
    this.cultivation = scaleProgress(this.cultivation, oldInnerMax, innerRealm.maxCultivation)
    this.level = newInner
    this.realm = innerRealm.name
    this.maxCultivation = innerRealm.maxCultivation
    // ---- 外功 ----
    const oldOuter = Math.floor(Number(this.bodyLevel) || 1)
    const newOuter = Math.min(mapLegacyRealmLevel(oldOuter) || 1, REALM_MAX_LEVEL)
    const outerRealm = getBodyRealmName(newOuter)
    const oldOuterMax =
      oldOuter > 18 ? Number(this.maxBodyCultivation) || outerRealm.maxCultivation : legacyMaxCultivationOf(oldOuter, 'outer')
    this.bodyCultivation = scaleProgress(this.bodyCultivation, oldOuterMax, outerRealm.maxCultivation)
    this.bodyLevel = newOuter
    this.bodyRealm = outerRealm.name
    this.maxBodyCultivation = outerRealm.maxCultivation
    // ---- 子嗣 ----
    // ⚠ 这里算的是**老表**的子嗣加税，永远是「L11 起 ×4.8」那一版；
    //   别读 `costBump.byTier`（那是 30 级表的新口径，拿来算旧进度会错)。
    const bump = INNER_TUNING.offspringCultivation.costBump
    const legacyCostOf = lv => {
      const base = legacyMaxCultivationOf(lv, 'inner')
      const taxed = bump && lv >= Number(bump.from) && lv <= Number(bump.to ?? Infinity)
      return taxed ? base * (Number(bump.multiplier) || 1) : base
    }
    for (const child of this.offspring?.list || []) {
      const oldLevel = Math.floor(Number(child?.realmLevel) || 0)
      if (!oldLevel) continue
      const newLevel = Math.min(mapLegacyRealmLevel(oldLevel), INNER_TUNING.offspringCultivation.maxLevel)
      // 同上：层号 > 18 说明已经是新表，新旧上限相同 ⇒ 不缩放
      const oldCost = oldLevel > 18 ? offspringLevelCostOf(oldLevel) : legacyCostOf(oldLevel)
      child.cultivation = scaleProgress(child.cultivation, oldCost, offspringLevelCostOf(newLevel))
      child.realmLevel = newLevel
      const stamps = child.realmBreakthroughs
      if (stamps && typeof stamps === 'object') {
        const next = {}
        for (const [levelText, atSeconds] of Object.entries(stamps)) {
          const mapped = mapLegacyRealmLevel(Number(levelText))
          next[mapped || levelText] = atSeconds
        }
        child.realmBreakthroughs = next
      }
    }
    // ---- 灵兽（等级 = 小境界；灵兽实例住在 `items` 里，`type: 'pet'`）----
    // ⚠ 用 Set 去重：`relinkActivePet` 跑过之后 `activePet` 与 `items` 里那只是**同一个对象**，
    //   重复映射会把它推两级（14 → 20 → 30）。
    const seenPets = new Set()
    const remapPet = pet => {
      if (!pet || pet.type !== 'pet' || seenPets.has(pet) || Number(pet.level) <= 0) return
      seenPets.add(pet)
      pet.level = Math.min(mapLegacyRealmLevel(pet.level), REALM_MAX_LEVEL)
    }
    for (const item of this.items || []) remapPet(item)
    // activePet 是同一只的第二份拷贝（见 `relinkActivePet`），漏了它会同修经验对不上
    remapPet(this.activePet)
    this.realmScaleVersion = 10
    return true
  },

  /**
   * **`maxCultivation`：裸 `Base_Exp` → 有效上限（`INNER_PACE` / `OUTER_PACE`）。**
   *
   * 老档的上限存的是裸曲线值，换成有效上限后同一个「已攒修为」占的比例会变小
   * （内功筑基一层 9,100 → 19,137 只剩 48%；外功锻骨一层 7,280 → 237,760 只剩 3%），
   * 所以必须按 `新上限 / 旧上限` 等比缩放进度，否则读档当场掉进度。
   *
   * 版本：
   *   1 —— 2026-11-01 P56-d，**内功** `INNER_PACE`；
   *   2 —— 2026-11-01 B9-c，**外功** `OUTER_PACE`；
   *   3 —— 2026-11-07 内功**仙龄锚重标**（筑基 ×4.16 / 金丹 ×4.82）；
   *   4 —— 2026-12-24 内功**标准玩家全 30 级门槛重标**（R89/R90：练气末三层 /
   *        筑基全段 ×5 / 金丹全段 ×35.6238）。v3 档此前被 `version >= 3` 直接跳过，
   *        导致老档 `maxCultivation` 仍停在旧 PACE、新门槛只对全新档生效。
   * 分档是为了让已经跑过旧版的档只补缺的那一步。
   * ⚠ 若 `migrateRealmScale` 刚在同一个档上跑过，外功上限已经是 PACE（比值 1），这里是无害 no-op。
   * ⚠ v3 的分母读存档里的旧 `maxCultivation` —— 老档存的正是旧 PACE，直接按
   *   新/旧等比缩放即可；v0 档在 v1 那步已经直接缩到新表，v3 进来时比值是 1。
   */
  migratePaceScale() {
    const version = Number(this.paceVersion) || 0
    if (version >= 4) return false
    const scaleProgress = (value, oldMax, newMax) => {
      const ratio = Number(oldMax) > 0 ? Number(newMax) / Number(oldMax) : 1
      return Math.min(Number(newMax), Math.max(0, (Number(value) || 0) * ratio))
    }
    // ---- 内功 ----
    if (version < 1) {
      const lv = Math.min(Math.max(Math.floor(Number(this.level) || 1), 1), REALM_MAX_LEVEL)
      const realm = getRealmName(lv)
      const oldMax = Number(this.maxCultivation) || baseExpOf(lv)
      this.cultivation = scaleProgress(this.cultivation, oldMax, realm.maxCultivation)
      this.maxCultivation = realm.maxCultivation
      this.paceVersion = 1
    }
    // ---- 外功（B9-c）----
    const lv = Math.min(Math.max(Math.floor(Number(this.bodyLevel) || 1), 1), REALM_MAX_LEVEL)
    const realm = getBodyRealmName(lv)
    // 兜底用 `baseExp`（裸值）：缺字段的老档上限就是裸值，不能拿新上限当分母
    const oldMax = Number(this.maxBodyCultivation) || realm.baseExp
    this.bodyCultivation = scaleProgress(this.bodyCultivation, oldMax, realm.maxCultivation)
    this.maxBodyCultivation = realm.maxCultivation
    this.paceVersion = 2
    // ---- 内功仙龄锚重标（2026-11-07）----
    // 老档的 maxCultivation 是旧 PACE（或 v1 刚写进去的旧表），按新/旧等比缩放。
    const innerLv = Math.min(Math.max(Math.floor(Number(this.level) || 1), 1), REALM_MAX_LEVEL)
    const innerRealm = getRealmName(innerLv)
    const innerOldMax = Number(this.maxCultivation) || innerRealm.baseExp
    this.cultivation = scaleProgress(this.cultivation, innerOldMax, innerRealm.maxCultivation)
    this.maxCultivation = innerRealm.maxCultivation
    this.paceVersion = 3
    // ---- 内功标准玩家全 30 级门槛重标（2026-12-24，R89/R90）----
    // v3 档的 maxCultivation 是旧 PACE；按新/旧等比缩放已攒修为（进度百分比不变，不掉进度）。
    // v0~v2 档刚在 v3 块直接写到新表，这里比值 1、无副作用；外功 OUTER_PACE 未动，不迁。
    const v4Lv = Math.min(Math.max(Math.floor(Number(this.level) || 1), 1), REALM_MAX_LEVEL)
    const v4Realm = getRealmName(v4Lv)
    const v4OldMax = Number(this.maxCultivation) || v4Realm.baseExp
    this.cultivation = scaleProgress(this.cultivation, v4OldMax, v4Realm.maxCultivation)
    this.maxCultivation = v4Realm.maxCultivation
    this.paceVersion = 4
    return true
  },

  /**
   * **金丹周引擎状态归一**（B17-b W3，2026-12-23）。
   *
   * 老档没有 `weekLoop` 字段（deepMerge 后就是 state 默认值：version 1 / 游标 0 / 默认计划），
   * 若游标停在 0，金丹档下一次 tick 会把历史几百周逐周补结 —— 必须在这里抬到「当前周 − 1」
   * （已过去的周不追溯补算，用户 2026-12-23 口径）。计划缺字段 / 越预算一并规范化。
   * 纯函数在 `plugins/weekLoop.js` 的 `normalizeWeekLoopState`。
   *
   * @returns 是否有改动（有则走 initializePlayer 的统一落盘）
   */
  migrateWeekLoopState() {
    const next = normalizeWeekLoopState(this.weekLoop, this.clockGameTime)
    if (!next.changed) return false
    this.weekLoop = {
      version: next.version,
      lastSettledWeek: next.lastSettledWeek,
      plan: next.plan,
      report: next.report ?? null
    }
    return true
  },

  /**
   * 读档时的离线结算入口。
   *
   * @returns 是否真的重放了（false = 老档没有墙钟基线 / 离开不足 1 分钟 / 出错）
   */
  async settleOfflineOnLoad() {
    const stamp = preservedLastOnlineRealMs
    if (!stamp) return false
    const realSeconds = Math.max((Date.now() - stamp) / 1000, 0)
    if (!shouldSettleOffline(realSeconds)) return false
    beginSaveBatch()
    try {
      const report = this.runOfflineSimulation({
        realSeconds,
        fromGameSeconds: this.clockGameTime
      })
      if (!report) return false
      this.clockGameTime = report.toGameSeconds
      setCurrentTime(this.clockGameTime)
      return true
    } catch (error) {
      // 离线出错不能把玩家卡在读档里：时钟按当前游标落地，四个 reset 照常兜底
      console.error('离线结算失败，已跳过：', error)
      setCurrentTime(this.clockGameTime)
      return false
    } finally {
      endSaveBatch()
    }
  },
  /**
   * **页面从后台回到前台**时的离线补算（2026-12-23 · 手机浏览器切后台无收益修复）。
   *
   * 为什么需要它：手机浏览器把后台页面的 `setInterval` 节流 / 冻结，回到前台时
   * `advance()` 又会把 `deltaRealSeconds` 钳在 `MAX_TICK_REAL_SECONDS`（5 秒）——
   * 后台放多久都只推进 5 秒游戏时间，等于没有收益。而关闭页面再进走的是
   * `settleOfflineOnLoad()`（按存档里的 `lastOnlineRealMs` 算离线时长），所以反而正常。
   * 这里把「切后台的那段现实时间」交给与读档**同一套** `runOfflineSimulation` 结算。
   *
   * 收尾与 `initializePlayer` 的 `settled` 分支对齐：
   *   · 非镇守模式清掉旧的 `dayLoop`（镇守模式不能清：重放刚推进过）；
   *   · 月报按「离线回线」口径跳过当前半个月（`startMonthlyReportCleanSlate`）；
   *   · 立刻落盘：基线 `lastOnlineRealMs` 跟着写成 now，之后若被杀进程重开不会重复算这段；
   *   · 子嗣陨落仍冻结时钟（真·暂停点）。
   *
   * @param realSeconds 页面在后台的现实秒数（`Date.now() − 隐藏时刻`）
   * @returns 是否真的结算了（不足 `shouldSettleOffline` 的门槛 / 出错 = false）
   */
  async settleOfflineFromBackground(realSeconds = 0) {
    // 2026-12-25（批次 26 段 3）：败者终局档不跑后台离线补算（不启钟、不写盘）
    if (this.endgameLocked) return false
    if (!shouldSettleOffline(realSeconds)) return false
    // 上一轮离线归来的报告还没确认：它只是一层 UI，数值早已落盘，新报告直接顶替它
    this.offlineReport = null
    // B 性能专项（2026-12-24）：隐藏标签页里 setTimeout 被节流，周结算分片可能停在半路；
    // 先同步收尾再跑离线重放（否则旧相位会在重放后的状态上继续结，等于重算一遍）。
    if (this.isWeekSettlementInFlight?.()) {
      this.finishWeekSettlementSync?.({ save: false })
    }
    beginSaveBatch()
    let report = null
    try {
      report = this.runOfflineSimulation({ realSeconds, fromGameSeconds: this.clockGameTime })
      if (report) {
        this.clockGameTime = report.toGameSeconds
        // 时钟骨架里的当前时刻也要跟着推进，否则回到前台的下一 tick 仍从旧时刻走
        setCurrentTime(this.clockGameTime)
        // B17-b W3：离线块已结过当前半周 ⇒ 周游标对齐（不追溯补算，下周起重结）
        this.alignWeekLoopCursor?.(this.clockGameTime)
        // 与 initializePlayer 的 settled 分支同口径：非镇守模式的 dayLoop 是上一段镇守的旧状态
        if (this.idleMode !== MODES.GARRISON) this.resetDayLoop()
        this.startMonthlyReportCleanSlate()
      }
    } catch (error) {
      // 出错不能把玩家卡在后台归来：时钟停在当前游标，照常回到在线
      console.error('后台离线结算失败，已跳过：', error)
      report = null
      setCurrentTime(this.clockGameTime)
    } finally {
      endSaveBatch()
    }
    if (!report) return false
    if (report.pausedByFall) this.pauseClockForEvent('offlineFall')
    // force：重放产出与「基线 = 现在」必须当场进库
    await this.saveData({ force: true })
    return true
  },

  /**
   * 标脏 + 按节流窗口决定要不要现在写（2026-10-29 P58）。
   *
   * ⚠ **已经不是「调了就写」了**：默认最多 15 秒才真落一次盘（见 `plugins/saveThrottle.js`）。
   *   需要「立刻进库」的地方传 `{ force: true }`，或者直接 `await flushSave()` ——
   *   哪些地方需要，见 App.vue 的 pagehide / 读档收尾 / 导出。
   */
  async saveData({ force = false } = {}) {
    // 离线重放期间：所有模块的 saveData 一律吞掉，结束时统一存一次
    if (saveBatchDepth > 0) return
    await schedulerOf(this).markDirty({ force })
  },

  /** 顶穿节流：把当前状态立刻写进去（关页 / 切后台 / 读档收尾 / 导出前） */
  async flushSave() {
    if (saveBatchDepth > 0) return
    await schedulerOf(this).flush()
  },

  /**
   * 真正的那一次落盘：`toRaw` 剥掉响应式代理 → 序列化 → 加密 → IndexedDB。
   *
   * 2026-12-24（C + 序列化切片）：主线程只剩**分片的序列化**（`plugins/jsonSnapshot.js`，
   * 页面可见时每片 ≤8ms 让出；真档 12.1MB 一次 `JSON.stringify` 桌面约 210ms ⇒ 十几片、
   * 单片 ≤9ms），`TextEncoder → AES-GCM → base64 → IndexedDB 写` 整段交给 Worker
   * （`plugins/saveTransport.js`）。传输失败（Worker 不可用）自动退回主线程
   * → `writeCipherOnMainThread`，行为与 C 之前一致。
   *
   * `toRaw` 不是洁癖：实测同一份 4.96MB 明文，`JSON.stringify(代理)` 275ms、
   * `toRaw` 后 61ms（差 4.5 倍，全是 Proxy 的 get/ownKeys 陷阱）。
   *
   * 附带存档版本号，读档时据此判断是否兼容。
   * `lastOnlineRealMs` 是离线结算的**唯一基线**：重放过程中必须写旧值，
   * 否则迁移/诞生弹窗的提前落盘会把离线时长清零。
   * 它也**跟着写盘走** —— 所以离线时长最多偏差一个节流窗口，这是 P58 明码登记的代价。
   */
  async persistSnapshot() {
    // 多标签页锁（L04）：只有持锁主页面能落盘；blocked（没读档、内存是默认新档）与
    // frozen 页一律禁写。放在序列化之前，关页 / 切后台兜底的 `force` 也写不出去。
    // 2026-12-23 修：原先只挡 frozen，后开页直接关掉时用默认档盖掉了主页面的真档。
    if (!tabLock.canWrite()) return
    // B 性能专项（2026-12-24）：分片周结算进行到一半时不能落盘（会存下半周：
    // 封地已结、内宅未结、游标没动 ⇒ 读档重复结算）。落盘前把剩余相位同步跑完
    // （`save:false`：外层这次写盘本来就会带上结算后的状态）。
    if (this.isWeekSettlementInFlight?.()) {
      this.finishWeekSettlementSync?.({ save: false })
    }
    // `sessionHydrated` 是会话态：写进档会让下次读档前就以为「已读完」，新手引导再也不弹
    const { sessionHydrated, ...persisted } = toRaw(this.$state)
    let envelope = {
      ...persisted,
      saveVersion: SAVE_VERSION,
      lastOnlineRealMs: preservedLastOnlineRealMs ?? Date.now()
    }
    // 2026-12-24 性能专项（C 之后）：序列化也切片。
    // 页面可见时每片 ≤ `JSON_SLICE_MS`（8ms）让出主线程（`plugins/jsonSnapshot.js`）；
    // 隐藏 / 关页（pagehide）/ Node 断言下自动变回一次同步跑完（`snapshotSliceMs()` = Infinity，
    // 否则后台定时器被节流到 1 秒一次，反把 200ms 拖成十几秒，且关页根本等不到）。
    // **切片期间扣住时钟 tick**：否则金丹周结算 / 日结会在快照写到一半时改状态。
    // 存档瘦身 C（2026-12-26）：物品静态展示字段不落盘（切片剥，不动内存 state）。
    let json
    holdClockTicks()
    try {
      envelope = await stripItemDefsForSaveOf(envelope)
      json = await stringifySnapshot(envelope)
    } finally {
      releaseClockTicks()
    }
    try {
      const via = await saveTransportOf().write(json)
      // Worker 写库用的是它自己的连接，主线程 `GameDB` 的缓存要作废（否则导出 / 再读拿到上一份密文）
      if (via === 'worker') GameDB.invalidate('playerData')
      clearSaveFailed()
    } catch (error) {
      if (error?.stage === 'encrypt') {
        // 抛出去让节流器保持「脏」并重试；这里只负责说清楚原因
        console.error('数据加密失败')
        markSaveFailed('encrypt failed')
        throw new Error('encrypt failed')
      }
      console.error('数据保存失败:', error)
      // 玩家可见提示（L07 §3.11）：写盘失败不能让玩家以为“已经存好了”。
      // 节流器仍会标脏重试；横幅在 App.vue，成功落盘后自动消失。
      markSaveFailed(error?.message || 'IndexedDB write failed')
      throw error
    }
  },
  // 导出存档数据
  async exportData() {
    try {
      // ⚠ 节流之后必须先把脏写掉，否则导出的可能是 5 秒前的档（玩家刚做的事不在里面）
      await this.flushSave()
      const data = await GameDB.getData('playerData')
      // 库里是二进制密文（新档）或 base64 文本（老档）：导出文件统一回 `vux2:` 文本，格式不变
      return cipherToSaveText(data)
    } catch (error) {
      console.error('导出存档失败:', error)
      throw error
    }
  },
  // 导入存档数据
  async importData(encryptedData) {
    try {
      /**
       * ⚠ **先验后写**（L06，2026-12-09）：损坏 / 空 / 版本不符的导入必须在这里就报错退回，
       * 不能先覆盖再让 `initializePlayer` 把档作废 —— 那样 UI 会先弹「导入成功」，
       * 玩家以为换档成功，实际是拿损坏文件把现有存档冲掉了。校验通过才落库。
       */
      const decrypted = await decryptData(encryptedData)
      if (!decrypted || !validateData(decrypted)) {
        throw new Error('存档文件损坏、为空或版本不兼容')
      }
      await GameDB.setData('playerData', encryptedData)
      this.$reset()
      await this.initializePlayer()
    } catch (error) {
      console.error('导入存档失败:', error)
      throw error
    }
  },
  // 清除存档数据
  async clearData() {
    try {
      await GameDB.setData('playerData', null)
    } catch (error) {
      console.error('清除存档失败:', error)
      throw error
    }
  },

  /**
   * 结局页「重开新档」：复用 GM 页 `resetPlayerData` 那套（`$reset()` + `debugResetAll()` +
   * 清库 + `initializePlayer()`），并额外清掉事件/手动暂停，确保刷新不回档。
   * 不直接整页跳转，由调用方（Endgame.vue）在成功后 `startClock()` + `router.replace('/')`。
   */
  async restartFreshSave() {
    this.$reset()
    this.debugResetAll?.()
    clearEventPauses()
    clearManualPause()
    await this.clearData()
    await this.initializePlayer()
    await this.saveData({ force: true })
  }
}
