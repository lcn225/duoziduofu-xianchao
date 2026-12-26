import {
  getRealmName,
  getBodyRealmName,
  REALM_MAX_LEVEL,
  INITIAL_REALM_NAME,
  INITIAL_BODY_REALM_NAME
} from '../../plugins/realm.js'
// 游戏秒 → 游戏小时（就是 s/3600）。灵力按**游戏小时**结算，见 gainSpirit。
import { hoursFromSeconds } from '../../plugins/harmony.js'
// 卡门时灵力停产（2026-11-23）：判据与打坐停手同源，见该函数注释。
import { spiritGainBlockedAtGateOf } from '../../plugins/cultivationMath.js'
// A1-3 突破提示（第 3 档居中弹窗，不暂停时钟）。纯函数 + 事件总线在 plugins 层。
import {
  buildBreakthroughRecord,
  emitBreakthrough,
  isBreakthroughSilent
} from '../../plugins/breakthroughNotice.js'
// R15 突破赠礼（2026-12-02）：阶位表在宝匣侧，外功不发、元婴未落地。
import { breakthroughChestTierOf } from '../../plugins/chest.js'

/**
 * 突破结算的批次号：**同一次** `cultivate` / `cultivateBody` 里连升多级要合并成一条弹窗
 * （外功一轮药浴连跳数级就是这种形状）。计数器活在模块闭包里，不进存档。
 */
let breakthroughBatchSeq = 0
const nextBreakthroughBatch = () => `bt-${(breakthroughBatchSeq += 1)}`

/**
 * 突破提示要的「绝对值」快照 —— 取 `combatPanel`（含装备 / 灵宠 / 炼体）。
 * 拿不到就返回 `null`（断言里的 mock store 没有这个 getter），调用方据此跳过提示。
 */
const panelSnapshotOf = store => {
  const panel = store?.combatPanel
  return panel ? { ...panel } : null
}

/** 面板前后都在才发提示；`fromLevel === toLevel`（没升上去）也不发 */
const notifyBreakthrough = ({ kind, batchId, fromLevel, toLevel, panelBefore, panelAfter, chestTier = 0 }) => {
  if (!panelBefore || !panelAfter || toLevel === fromLevel) return
  emitBreakthrough(
    buildBreakthroughRecord({ kind, fromLevel, toLevel, panelBefore, panelAfter, batchId, chestTier })
  )
}

/** 默认道号（小说主角） */
export const INITIAL_PLAYER_NAME = '桂冈'

// 角色本体：身份、内外功境界、灵力与各项倍率、修炼统计
export const state = () => ({
  // 基础属性
  name: INITIAL_PLAYER_NAME,
  nameChangeCount: 0, // 道号修改次数
  level: 1, // 内功境界等级（扁平索引 1..18）
  realm: INITIAL_REALM_NAME, // 当前内功境界名称
  cultivation: 0, // 当前修为值
  maxCultivation: getRealmName(1).maxCultivation, // 当前境界最大修为值
  // 外功（炼体）平行线：与内功独立进度，不互为前置
  bodyLevel: 1, // 外功境界等级（扁平索引 1..18）
  bodyRealm: INITIAL_BODY_REALM_NAME, // 当前外功境界名称
  bodyCultivation: 0, // 当前体魄值
  maxBodyCultivation: getBodyRealmName(1).maxCultivation, // 当前外功境界最大体魄值
  spirit: 0, // 灵力值
  spiritRate: 1, // 灵力获取倍率
  luck: 1, // 幸运值
  cultivationRate: 1, // 修炼速率
  herbRate: 1, // 灵草获取倍率
  alchemyRate: 1, // 炼丹成功率加成
  // 统计数据
  totalCultivationTime: 0, // 总修炼时间
  breakthroughCount: 0 // 突破次数
})

export const getters = {}

export const actions = {
  /**
   * 一段**练功**的结算。由「桂冈的一天」的 dayLoop 在练功切片上调用
   * （旧版是每 tick 无条件调 —— 那次改动见下）。
   *
   * ⚠ **灵力按游戏小时结算**（`gameSeconds / 3600`），不是每 tick 加一个常数。
   *   历史写法是 `this.spirit += this.spiritPerSecond` —— 那在「1 现实秒 = 1 游戏小时」时
   *   恰好等价，但时钟一放慢就露馅：一个游戏天的 tick 数从 24 变成 96，
   *   **每游戏天白送 4 倍灵力**。现在口径是「灵力 / 游戏小时」，与时钟快慢解耦。
   *   （这正是 CLAUDE.md「坑 §2」那个「单位换算藏在常量里」的同一个形状。）
   *
   * 一并累积功法熟练度 —— 放这里是为了每秒只写一次 IndexedDB，
   * 所以 accumulatePractice 自己不再 saveData。
   *
   * @param gameSeconds 本段推进的游戏秒（由时钟 / dayLoop 给出，含 MAX_TICK_REAL_SECONDS 钳制）
   *
   * 速率直接读 getter `spiritPerGameHour`（唯一真源），不由调用方传 amount ——
   * 旧版 UI 另拼了一份公式且漏了 rebirthSpiritMultiplier，两处口径对不上。
   */
  gainSpirit(gameSeconds = 0, { countTime = true } = {}) {
    this.accumulatePractice(gameSeconds)
    /**
     * 卡在门槛上时**灵力停产**（2026-11-23 用户拍板）。
     *
     * 旧行为：修为封顶 + 突破被拦 ⇒ 打坐停手，但灵力照产、只进不出 ⇒ 卡门期间
     * 攒成一大笔，松门后每次打坐顶一层、几秒连升数级（有玩家反馈，且不符合修真常识）。
     * 现在修为满格且被卡住时不再产灵力；**功法熟练度照涨**（`accumulatePractice` 在上），
     * 卡门期间练心法仍能抬契合度。
     *
     * 未满格时照常产 —— 修为条要靠打坐填满，停了就永远卡在门槛前。
     */
    const stopped = spiritGainBlockedAtGateOf({
      cultivation: this.cultivation,
      maxCultivation: this.maxCultivation,
      breakthroughBlocked: this.isBreakthroughBlocked
    })
    const gained = stopped ? 0 : this.spiritPerGameHour * hoursFromSeconds(gameSeconds)
    this.spirit += gained
    // 离线重放按批调用：`totalCultivationTime` 的语义是「在线 tick 次数 ≈ 现实秒」，
    // 逐切片加会把 75 天算成几十万秒；离线结束时按练功总时长一次性折算。
    if (countTime) this.totalCultivationTime += 1
    // 调试日志（P15.6）：记**产出量**而不是余额变化 —— 灵力紧接着就被打坐花掉了。
    // 关闭时 debugEnsureAccumulator 直接返回 null，这里没有额外开销。
    this.debugNoteSpirit(gained, gameSeconds)
    this.saveData()
    // 流水账要按**实得**记灵力（卡门停产时是 0），见 `advanceDayLoop` 的 `medAcc.spirit`
    return gained
  },
  // 修炼增加修为
  cultivate(amount, { countTime = true } = {}) {
    // 确保amount是数字类型
    const numAmount = Number(String(amount).replace(/[^0-9.-]/g, '')) || 0
    this.cultivation = Number(String(this.cultivation).replace(/[^0-9.-]/g, '')) || 0
    this.cultivation += numAmount * this.rebirthCultivationMultiplier
    if (countTime) this.totalCultivationTime += 1 // 增加修炼时间统计
    // 修为封顶：被门槛拦住时不再无限膨胀，也让「还需多少」的显示稳定
    if (this.cultivation > this.maxCultivation) this.cultivation = this.maxCultivation
    // 被契合度门槛拦住时不调用，避免每秒自动修炼都在做一次无效突破尝试
    if (this.cultivation >= this.maxCultivation && !this.isBreakthroughBlocked) {
      this.tryBreakthrough({ batchId: nextBreakthroughBatch() })
    }
    this.saveData()
  },
  /**
   * 修炼增加体魄（外功）—— 与 cultivate 同构，只是走 bodyCultivation。
   *
   * ⚠ **一次加的量可以超过一级上限**（B4a 药浴：一次吸收 = 整轮的量，结丹期 gain 也在 11~16，
   *   而低阶上限只有 80，溢出很常见）。所以这里不能「夹到上限就突破、余数丢掉」，
   *   必须**循环突破 + 余数携带**：扣掉上限 → 突破（`tryBodyBreakthrough` 会把值清 0）→
   *   把余数写回去 → 再判一次。
   *
   * 为什么内功 `cultivate` 不改：它一次只加一点（单次打坐），而且被门槛拦住时
   * 本来就要「卡 100% 不溢出」，两者的语义不同，别为了对称把内功也改炸。
   */
  cultivateBody(amount, { countTime = true } = {}) {
    const numAmount = Number(String(amount).replace(/[^0-9.-]/g, '')) || 0
    this.bodyCultivation = Number(String(this.bodyCultivation).replace(/[^0-9.-]/g, '')) || 0
    this.bodyCultivation += numAmount * this.rebirthCultivationMultiplier
    if (countTime) this.totalCultivationTime += 1
    // 外功**不设契合度门槛** —— 内功被门槛卡住时，炼体是一条始终可推进的路
    // A1-3：这一轮的连跳共用同一个批次号，弹窗合并成「炼体三层 → 炼体六层」一条
    const batchId = nextBreakthroughBatch()
    while (this.bodyCultivation >= this.maxBodyCultivation && this.bodyLevel < REALM_MAX_LEVEL) {
      const overflow = this.bodyCultivation - this.maxBodyCultivation
      this.tryBodyBreakthrough({ batchId })
      this.bodyCultivation = Math.max(0, overflow)
    }
    // 已经 18 级封顶：打出来的体魄没有去处，夹在上限（预期行为，不是丢数据）
    if (this.bodyLevel >= REALM_MAX_LEVEL && this.bodyCultivation > this.maxBodyCultivation) {
      this.bodyCultivation = this.maxBodyCultivation
    }
    this.saveData()
  },
  // 尝试突破（内功）
  // `batchId` 由 `cultivate` 生成，只用于把同一次结算的连升合并成一条弹窗（A1-3）
  tryBreakthrough({ batchId = '' } = {}) {
    // 检查是否可以突破到下一个境界
    if (this.level < REALM_MAX_LEVEL) {
      // 注意：getRealmName(n) 返回的是「第 n 级」的境界，
      // 所以要突破到下一级就得传 this.level + 1，传 this.level 会停在原地
      const nextRealm = getRealmName(this.level + 1)
      // 门槛节点需**综合契合度**达标；普通小境界 harmonyRequired 为 0，直接放行。
      // 只做门槛拦截，不做随机失败 —— 达标即必定成功。
      if (nextRealm.harmonyRequired > 0 && this.overallHarmony < nextRealm.harmonyRequired) {
        return false
      }
      // 灵地品阶是**硬条件**：不达标时契合度再高也不能突破（筑基要一阶、结丹要三阶）
      if (nextRealm.spiritLandRequired && !this.isLandTierSufficient) {
        return false
      }
      // A1-3：面板快照要**在等级跳变前后**各取一次 —— 增量 = 前后差，
      // 装备 / 灵宠 / 炼体都没变，差出来正好是「本体 × Δ乘区」（外功则是炼体加成）。
      const fromLevel = this.level
      const panelBefore = panelSnapshotOf(this)
      // 更新境界信息
      this.level += 1
      this.realm = nextRealm.name // 使用完整的境界名称（如：练气三层）
      this.maxCultivation = nextRealm.maxCultivation
      this.cultivation = 0 // 重置修为值
      this.breakthroughCount += 1 // 增加突破次数
      // 解锁新境界
      if (!this.unlockedRealms.includes(nextRealm.name)) {
        this.unlockedRealms.push(nextRealm.name)
      }
      // 突破奖励：
      // · `spiritRate ×1.2` **必须保留** —— 整条修行速度曲线（`sim:pace`）按 1.2^(L-1) 标定。
      // · 旧版还有一句 `spirit += 100 × 层`（上游遗留，无设计依据）：**2026-11-20 删除**。
      //   练气门槛重标到 10~23 之后，它一次就等于 1~3 整级的打坐量，会把宪法锚点冲垮；
      //   筑基以后它只值一两次打坐，删掉的体感损失可以忽略。属**产出减少**，已登《产出登记表》。
      this.spiritRate *= 1.2 // 提升灵力获取倍率
      /**
       * R15 突破赠礼（2026-12-02 接线）：每次突破成功发 1 个宝匣，阶位按**突破前**层号查表。
       * 在线 / 离线同一条路（dayLoop → cultivate → tryBreakthrough），离线报告按 chests 快照差记账。
       * ⚠ 外功 `tryBodyBreakthrough` **不发**（R15 只覆盖内功境界）；
       *   `save: false` —— 本次结算末尾统一 `saveData()`。
       */
      const chestTier = breakthroughChestTierOf(fromLevel)
      if (chestTier && typeof this.gainChest === 'function') {
        this.gainChest(chestTier, 1, { save: false })
      }
      notifyBreakthrough({
        kind: 'inner',
        batchId,
        fromLevel,
        toLevel: this.level,
        panelBefore,
        panelAfter: panelSnapshotOf(this),
        chestTier
      })
      // 批次 22-B（2026-12-25）：突破到剧情任务门槛 → 飞鹰门传讯鸦书（仅在已建鸦巢舍时发）。
      // 离线重放期间（`isBreakthroughSilent`）跳过 —— 回线时由 `initializePlayer` 的读档
      // 归一化统一补发，否则几十连升会在重放途中连弹 / 刷屏。
      if (typeof this.checkStoryRavenLetters === 'function' && !isBreakthroughSilent()) {
        this.checkStoryRavenLetters()
      }
      // 成就关键事件检查（2026-12-26 #55）：突破成功即时判一次（离线重放批处理期间自动静默）
      this.checkAchievementsNow?.()
      this.saveData()
      return true
    }
    return false
  },
  // 尝试突破（外功）
  // 与内功对称、进度完全独立。**不设契合度门槛**（纯水磨，符合「外功天然落后」）。
  tryBodyBreakthrough({ batchId = '' } = {}) {
    if (this.bodyLevel < REALM_MAX_LEVEL) {
      const nextRealm = getBodyRealmName(this.bodyLevel + 1)
      const fromLevel = this.bodyLevel
      const panelBefore = panelSnapshotOf(this)
      this.bodyLevel += 1
      this.bodyRealm = nextRealm.name
      this.maxBodyCultivation = nextRealm.maxCultivation
      this.bodyCultivation = 0
      // 与内功对称的奖励。炼体的生命/防御加成**不在这里发** —— 它由
      // practice.bodyBonus 纯 getter 派生，避免与装备/灵宠的增量加减叠加产生漂移。
      this.spirit += 50 * this.bodyLevel
      notifyBreakthrough({
        kind: 'body',
        batchId,
        fromLevel,
        toLevel: this.bodyLevel,
        panelBefore,
        panelAfter: panelSnapshotOf(this)
      })
      // 成就关键事件检查（2026-12-26 #55）：外功突破成功即时判一次
      this.checkAchievementsNow?.()
      this.saveData()
      return true
    }
    return false
  }
}
