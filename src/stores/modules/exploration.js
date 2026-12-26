// 【探索】store 侧 —— 纯函数在 plugins/exploration.js，这里只做落账与存档。
//
// ⚠ 没有自己的 setInterval。推进入口是 clock.js 的 tick 钩子：
//   只有 idleMode === 'exploration' 时才会调 advanceExploration。
// ⚠ 探索事件是**非 tick 结算**（一 tick 可能补结算多个事件），必须自己 saveData()。
//   但奖励落账时全部传 `{ save: false }`，末尾统一存一次 —— 否则一个 8 秒 tick
//   会触发十几次 IndexedDB 加密写入。
import {
  TUNING,
  addRewardStats,
  advanceExploration as advanceExplorationPure,
  canEnterLocation,
  createExplorationSession,
  eventIntervalSeconds,
  formatRewardSummary,
  locationById,
  normalizeExplorationStats,
  rewardsOfResolution
} from '../../plugins/exploration.js'
import { resolveCoreBigEvent } from '../../plugins/explorationExpect.js'
import { secondsPerGameHourOf } from '../../plugins/gameClock.js'
import { createItemInstance, itemById } from '../../plugins/items.js'
import { getRealmName, realmTierOf } from '../../plugins/realm.js'
import { MODES } from '../../plugins/idleMode.js'
import {
  ENTRY_MANUAL_EVENT_THRESHOLD,
  entryManualForLocationOf
} from '../../plugins/arts.js'

/**
 * 1 现实秒 = 多少游戏秒。叙事弹窗的 20 秒超时按游戏时间存，这里做换算。
 *
 * ⚠ **必须按境界段取倍率**（2026-11-02 B15-a；2026-11-03 A1 扩到金丹）：
 *   旧版写死 900，24× 下 20 现实秒被压成 0.83 秒，弹窗一出现就自动善意。
 *   现在读 `realmTier`：练气 900 / 筑基 21,600 / 金丹 151,200 游戏秒。
 */
const gameSecondsPerRealSecondOf = tier => secondsPerGameHourOf(tier) * 3600
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)

/** 桂冈抢夺词条 → 探索 B 级 8 通道（M4 第 6 批，R98） */
const EXPLORE_BONUS_CHANNELS = Object.freeze({
  speed: 'u_explore_speed',
  rare: 'u_explore_rare',
  highTier: 'u_explore_high_tier',
  win: 'u_explore_win',
  reward: 'u_explore_reward',
  fragment: 'u_explore_fragment',
  art: 'u_explore_art',
  chest: 'u_explore_chest'
})

export const state = () => ({
  exploration: {
    active: false,
    locationId: '',
    startedAt: 0,
    nextEventAt: 0,
    /** { at, kind, text } —— at 是游戏秒，UI 用 dayDate 格式化 */
    log: [],
    /**
     * 一轮探索的累计。新会话整体替换，老档缺键由 normalizeExplorationStats 补齐。
     * stones = 一阶灵石；items = 灵植/灵材实例数；fragments = 百艺残页（旧称丹方残页）；
     * arts = 习得功法；chests = 宝匣；narratives = 叙事事件。
     */
    stats: normalizeExplorationStats(),
    /**
     * 叙事弹窗队列（《探索系统》§9.1）：`{ id, eventId, eventName, prompt,
     * autoChoice, options, at, expiresAt }`。
     * 普通事件不进队列，只进流水账。队长即当前弹窗。
     * ⚠ 老档没有这个键 —— 读档时靠 deepMerge 的默认值补上，不要写成可选链以外的东西。
     */
    narrativeQueue: []
  }
})

export const getters = {
  isExploring() {
    return this.exploration.active && this.idleMode === MODES.EXPLORATION
  },
  explorationLocation() {
    return locationById(this.exploration.locationId)
  },
  explorationNextEventInSeconds() {
    return Math.max((Number(this.exploration.nextEventAt) || 0) - (Number(this.clockGameTime) || 0), 0)
  },
  /** 当前要弹的叙事（队首）；没有就是 null */
  explorationNarrative() {
    return (this.exploration.narrativeQueue || [])[0] || null
  },
  /** 桂冈抢夺词条对探索 8 条通道的加成（一次取表、已套软上限；无词条时全 0） */
  explorationTraitBonus() {
    const ch = this.gangTraitRawByChannel || {}
    const out = {}
    for (const [key, id] of Object.entries(EXPLORE_BONUS_CHANNELS)) {
      // `u_explore_speed` 是减向通道（dir = −1，汇总 value 为负），这里取正的「节省比例」
      out[key] = Math.abs(Number(ch[id]?.value) || 0)
    }
    return out
  },
  /** 弹窗还剩几秒（现实秒，1x 速度下就是真实的秒数） */
  explorationNarrativeSecondsLeft() {
    const head = this.explorationNarrative
    if (!head) return 0
    const left = num(head.expiresAt) - num(this.clockGameTime)
    return Math.max(Math.ceil(left / gameSecondsPerRealSecondOf(this.realmTier)), 0)
  }
}

/**
 * 残页路由用的**境界段**（#4 批次 2）。
 *
 * **探索进行中**按**地图**的段（「段内所有图掉一样的艺」：筑基玩家回练气图刷，
 * 仍按练气表掉）；**不在探索**时（子嗣历练 / 事件 / 旧图残留）按**玩家当前段**，
 * 别拿 `exploration.locationId` 的历史图去路由。
 */
const fragmentRealmTierOf = store => {
  if (store.exploration?.active) {
    const location = locationById(store.exploration.locationId)
    if (location) return realmTierOf(Number(location.minLevel) || 1)
  }
  return store.realmTier || 'qi'
}

/**
 * 随机一条百艺残页（落账用；纯函数层只给数量，不给具体配方）。
 * 池子 = 该段路由表 ∩ **已解锁艺** ∩ 还没学会的配方（#4 批次 2），池空返回 null。
 */
const randomRecipeId = (store, realmTier) =>
  store.pickRecipeFragmentId({ source: 'exploration', realmTier })

export const actions = {
  /** 出发。境界门槛 = 地图推荐境界，禁止越阶。 */
  startExploration(locationId) {
    if (this.idleMode !== MODES.GARRISON) {
      this.setIdleModeNotice('请先回镇守，再出发探索')
      return { ok: false, reason: '不在镇守' }
    }
    if (this.isInjured) {
      this.setIdleModeNotice('正在养伤，无法外出')
      return { ok: false, reason: '养伤中' }
    }
    const location = locationById(locationId)
    if (!location) return { ok: false, reason: '地点不存在' }
    if (!canEnterLocation(this.level, location)) {
      const realm = getRealmName(Number(location.minLevel) || 1).name
      this.setIdleModeNotice(`境界不足，需要 ${realm}`)
      return { ok: false, reason: '境界不足' }
    }

    this.exploration = {
      ...createExplorationSession({
        nowSeconds: this.clockGameTime,
        locationId,
        tier: this.realmTier || 'qi',
        tuning: TUNING,
        bonus: this.explorationTraitBonus
      }),
      // ⚠ 上一轮的叙事弹窗可能还没选（回镇守 → 再出发），别换会话时把它丢掉：
      //   丢了等于吞掉那次事件的奖励，而且玩家会觉得弹窗自己消失了。
      narrativeQueue: this.exploration.narrativeQueue || []
    }
    // 丹论的「星之无垠」要数走过的图 —— `unlockedLocations` 是死字段，只能用这份计数
    this.noteVisitedLocation(locationId)
    /**
     * **入门心得不再在「第一次进图」时发**（2026-12-02）。
     * 改为该图**累计结算 30 个事件**后由 `noteExplorationLocationEvents` 发 ——
     * 玩家至少先看过一轮采集 / 战斗 / 叙事，知道探索在干什么。
     * 老档 `locationEventCounts` 为空 ⇒ 重新探索累计即可，不追溯补发（飞鹰阁仍是兜底）。
     */
    this.switchIdleMode(MODES.EXPLORATION)
    this.saveData()
    return { ok: true }
  },

  /**
   * 每 tick 的唯一入口。补结算到 now，并落账。
   * 战败 → 只损失当次事件、继续探索（2026-11-26 #2，《探索系统》§八）。
   */
  advanceExploration(toSeconds) {
    const exp = this.exploration
    if (!exp?.active) return
    const location = locationById(exp.locationId)
    if (!location) {
      // 数据被改坏 / 旧地点 id：不要卡在探索模式
      exp.active = false
      exp.locationId = ''
      this.setIdleModeNotice('旧探索地点已移除，请重新出发')
      this.switchIdleMode(MODES.GARRISON)
      return
    }

    /**
     * 金丹段走**大事件**（《探索系统》§9.3）：每 1 游戏周结算一次、收益 ×84、
     * 期望 + 随机舍入、不产养伤。练气 / 筑基一行不动。
     */
    const tier = this.realmTier || 'qi'
    const coreBigEvent = tier === 'core' && TUNING.coreBigEvent !== false
    const { state: nextState, resolutions } = advanceExplorationPure(
      exp,
      toSeconds,
      {
        location,
        playerLevel: this.level,
        knownQiArts: Object.keys(this.practice?.qiArts?.known || {}),
        tuning: TUNING,
        tier,
        bonus: this.explorationTraitBonus,
        ...(coreBigEvent ? { resolveEvent: resolveCoreBigEvent } : {})
      },
      Math.random
    )
    this.exploration = nextState
    if (!resolutions.length) return

    /**
     * 筑基后 24× / 金丹 168×（2026-11-02 B15-a；A1 扩档）：事件 3 个/现实秒，
     * 叙事弹窗根本来不及看，队列上限 3 也会被瞬间挤爆。
     * 直接走**离线同一条路**（`narrative:'auto'`）：按 `autoChoice`（默认「相助」）入账、
     * 不弹窗。奖励路径与离线完全一致，所以产出分布不变。
     * 金丹段（2026-11-21）改成「1 游戏周 1 个大事件」后只有 4 秒 1 次，
     * 但**仍是期望结算、仍不弹窗** —— 一次大事件没有「单次叙事」可停。
     */
    this.applyExplorationBatch(resolutions, {
      nowSeconds: toSeconds,
      narrative: this.isAscendedRealm ? 'auto' : 'queue',
      logNarratives: this.isAscendedRealm
    })

    // 2026-11-26 #2：战败不再切模式、不再记养伤、不再追加第二条流水 ——
    //   `advanceExploration` 已经把「重伤败退，调息片刻后继续上路」写进探索流水。
    this.saveData()
  },

  /**
   * 落一批已结算的探索事件（在线 / 离线共用）。
   *
   * 在线：叙事事件进弹窗队列，奖励等玩家选完才入账。
   * 离线 / 在线加速（`narrative:'auto'`）：直接按 `autoChoice`（默认「相助」）入账，
   * **不入队、不弹窗** —— 75 天能积压上千个叙事，24× / 168× 下又是 3 / 21 个/现实秒，
   * 队列上限 3 只会把最旧的挤掉。在线加速用 `logNarratives` 留一行流水，
   * 离线不记（靠离线报告汇总）。
   *
   * 成就口径不变：`explorationCount` 是「事件次数」不是「出发次数」；
   * `eventTriggered` 是成就 exploration_9/10 读的字段。
   */
  applyExplorationBatch(
    resolutions = [],
    { narrative = 'queue', nowSeconds = this.clockGameTime, logNarratives = false } = {}
  ) {
    if (!resolutions.length) return
    let eventSlots = 0
    for (const ev of resolutions) {
      // 金丹大事件：叙事奖励已在期望账本里按 `autoChoice` 并入，这里只补计数
      // （丹论「逍遥逐本心」读的是 `noteHelpChoice`，不能因为不弹窗就漏记）。
      for (let i = 0; i < Math.floor(num(ev.helpChoices, 0)); i += 1) this.noteHelpChoice()
      eventSlots += Math.max(Math.floor(num(ev.eventCount, 1)), 1)
      if (ev.kind === 'narrative' && ev.narrative) {
        if (narrative === 'auto') {
          for (const reward of rewardsOfResolution(ev)) {
            this.applyExplorationReward(reward, { save: false })
          }
          // 丹论「逍遥逐本心」：加速/离线自动走的也是「相助」，一样计数
          if ((ev.narrative.autoChoice || 'help') === 'help') this.noteHelpChoice()
          // 在线加速时留一行流水（离线 75 天会有上千条，默认不记，靠离线报告汇总）
          if (logNarratives) {
            const option =
              (ev.narrative.options || []).find(o => o.id === ev.narrative.autoChoice) || null
            this.pushExplorationLog({
              at: num(ev.at, nowSeconds),
              kind: 'narrative',
              text: `【${ev.eventName || '路上遇到'}】${option?.text || ''}（加速中自动相助）`
            })
          }
        } else {
          this.enqueueNarrative(ev, { nowSeconds, save: false })
        }
        continue
      }
      for (const reward of ev.rewards || []) this.applyExplorationReward(reward, { save: false })
    }
    // ⚠ 记的是**事件槽数**不是结算次数：金丹一次大事件 = 84 槽（与离线 `plan.events` 同口径），
    //   成就 exploration_9/10 与丹论 `eventTriggered` 的节奏才不会因为大事件变慢。
    this.explorationCount += eventSlots
    this.eventTriggered += eventSlots
    this.noteExplorationLocationEvents(eventSlots)
    // 成就关键事件检查（2026-12-26 #55）：探索计数 / 掉落即时判一次（离线批处理期间自动静默）
    this.checkAchievementsNow?.()
  },

  /**
   * 记「当前探索图」累计结算的事件槽；达到阈值发该图的入门心得（2026-12-02）。
   *
   * 在线（`applyExplorationBatch`）与离线期望（`settleOfflineExplorationExpectation`）
   * 都调这一处 —— 两条路都要累计，否则离线探索永远拿不到心得。
   * 发奖走 `learnEntryManual`（幂等：已解锁直接返回 `already_unlocked`）。
   */
  noteExplorationLocationEvents(count = 0) {
    const n = Math.max(Math.floor(num(count, 0)), 0)
    const locationId = this.exploration?.locationId
    if (!n || !locationId) return
    const counts = this.locationEventCounts || {}
    const total = (Number(counts[locationId]) || 0) + n
    this.locationEventCounts = { ...counts, [locationId]: total }
    if (total < ENTRY_MANUAL_EVENT_THRESHOLD) return
    const manual = entryManualForLocationOf(locationId)
    if (!manual) return
    const result = this.learnEntryManual(manual.art, {
      source: 'exploration_threshold',
      save: false
    })
    if (result?.ok) {
      this.pushExplorationLog({
        at: this.clockGameTime,
        kind: 'find',
        text: `探索累计遭遇 ${ENTRY_MANUAL_EVENT_THRESHOLD} 个事件，获得《${manual.name}》，百艺已解锁`
      })
    }
  },

  /**
   * 奖励描述 → 现有资源/物品体系。批量落账统一传 `{ save: false }`。
   *
   * `count` = 合并后的件数（`mergeRewardsOf` 产出；未合并的条目缺省 1）。
   * 宝匣 / 功法 / 心法残页都按件处理，**与逐条调用等价**。
   */
  applyExplorationReward(reward, { save = false, fragmentRealmTier = null } = {}) {
    if (!reward) return
    const amount = Math.max(Number(reward.amount) || 0, 0)
    const copies = Math.max(Math.floor(Number(reward.count) || 1), 1)
    // 残页路由用的段：探索按当前地图段；子嗣历练 / 事件等没有地图时退回玩家境界段
    const fragmentTier = fragmentRealmTier || fragmentRealmTierOf(this)
    switch (reward.type) {
      case 'spiritual_stone':
        if (amount > 0) this.gainCurrency('spiritual', amount, { save })
        break
      case 'item': {
        const base = itemById(reward.baseId)
        if (!base) {
          console.warn('[exploration] 物品底材不存在:', reward.baseId)
          break
        }
        const count = Math.max(Number(reward.count) || 0, 0)
        if (!(count > 0)) break
        // P62 方向 7（2026-11-14）：一次入 `count` 件。`gainInto` 对可堆叠的并入一条、
        // 对灵器/灵宠仍按件 push —— 与逐件 `gainItem` 结果**逐位相同**。
        const item = createItemInstance(base, { quality: reward.quality })
        if (item) this.gainItemCount(item, count, { save })
        break
      }
      case 'craft_fragment':
        for (let i = 0; i < amount; i += 1) {
          const recipeId = randomRecipeId(this, fragmentTier)
          if (recipeId) this.gainRecipeFragment(recipeId, { save })
        }
        break
      case 'qi_art': {
        // P62 阶段 H：`count` = 同一条合并了几件（未合并时缺省 1，逐次学习/转换等价）
        for (let n = 0; n < copies; n += 1) {
          const result = this.learnQiArt(reward.artId, { save })
          if (!result?.success) {
            // 纯函数已经按 knownQiArts 去重；这里是并发/脏档兜底：转 2 张百艺残页
            for (let i = 0; i < 2; i += 1) {
              const recipeId = randomRecipeId(this, fragmentTier)
              if (recipeId) this.gainRecipeFragment(recipeId, { save })
            }
          }
        }
        break
      }
      case 'qi_art_fragment': {
        // 无字石碑：心法残页。集齐 `ART_FRAGMENT_NEEDED[tier]` 张自动解锁整本。
        for (let n = 0; n < copies; n += 1) {
          const result = this.gainArtFragment(reward.artId, { save })
          if (!result?.success) {
            // 已习得 / 非心法（脏档）：与功法整本同口径，转 2 张百艺残页
            for (let i = 0; i < 2; i += 1) {
              const recipeId = randomRecipeId(this, fragmentTier)
              if (recipeId) this.gainRecipeFragment(recipeId, { save })
            }
          }
        }
        break
      }
      case 'chest':
        this.gainChest(reward.tier, copies, { save })
        break
      default:
        // 未知奖励类型不静默吞掉：留给控制台排查
        console.warn('[exploration] 未处理的奖励类型:', reward.type)
    }
  },

  /**
   * 叙事事件进弹窗队列（《探索系统》§9.1）。
   *
   * ⚠ 上限 **3**：第 4 个进来时把最旧的自动选善意 —— 不是丢弃，丢弃等于吞奖励。
   * ⚠ 超时按**游戏时间**算（20 现实秒 × 时钟速率）：时钟是唯一计时器，
   *   弹窗本身不暂停时钟，也不加 `PAUSE_ROUTES`。
   */
  enqueueNarrative(resolution, { nowSeconds = this.clockGameTime, save = false } = {}) {
    const narrative = resolution.narrative || {}
    const queue = [...(this.exploration.narrativeQueue || [])]
    queue.push({
      id: `${resolution.eventId || 'narrative'}@${num(resolution.at, nowSeconds)}`,
      eventId: resolution.eventId || '',
      eventName: resolution.eventName || '',
      prompt: narrative.prompt || resolution.text || '',
      autoChoice: narrative.autoChoice || 'help',
      options: narrative.options || [],
      at: num(resolution.at, nowSeconds),
      expiresAt:
        num(nowSeconds) +
        TUNING.narrativeTimeoutRealSeconds * gameSecondsPerRealSecondOf(this.realmTier)
    })
    this.exploration.narrativeQueue = queue
    while (this.exploration.narrativeQueue.length > TUNING.narrativeQueueLimit) {
      const head = this.exploration.narrativeQueue[0]
      this.resolveNarrativeHead(head?.autoChoice || 'help', { nowSeconds, timeout: true, save: false })
    }
    if (save) this.saveData()
  },

  /** 玩家在弹窗里点了一项 */
  chooseNarrative(optionId) {
    return this.resolveNarrativeHead(optionId, { nowSeconds: this.clockGameTime })
  },

  /**
   * 结算队首叙事：落奖励 → 记一行流水账 → 出队。
   * @param optionId   选项 id；缺省用事件声明的 autoChoice
   * @param timeout    true = 超时/积压自动善意，日志标「（超时自动）」
   */
  resolveNarrativeHead(optionId = null, { nowSeconds = this.clockGameTime, timeout = false, save = true } = {}) {
    const queue = [...(this.exploration.narrativeQueue || [])]
    const head = queue.shift()
    if (!head) return null

    const wanted = optionId || head.autoChoice || 'help'
    const option =
      (head.options || []).find(o => o.id === wanted) || (head.options || [])[0] || null
    const rewards = option?.rewards || []
    for (const reward of rewards) this.applyExplorationReward(reward, { save: false })
    // 丹论「逍遥逐本心」计数（手选与超时自动都走这里）
    if (option?.id === 'help') this.noteHelpChoice()
    this.exploration.stats = addRewardStats(this.exploration.stats, rewards)
    this.exploration.narrativeQueue = queue

    const summary = formatRewardSummary(rewards)
    const choice = option?.label ? `你选择${option.label}` : '你选择了离开'
    const tail = timeout ? `${choice}（超时自动）` : choice
    this.pushExplorationLog({
      at: num(nowSeconds),
      kind: 'narrative',
      text: [head.eventName ? `【${head.eventName}】` : '', option?.text || '', `· ${tail}`, summary ? `· ${summary}` : '']
        .filter(Boolean)
        .join(' ')
    })
    if (save) this.saveData()
    return { option, rewards }
  },

  /**
   * 每 tick 调一次（clock.js 的 tick 钩子）：超时未选的叙事自动选善意。
   * 探索中途回镇守、或者玩家长时间不动，都靠这里兜底。
   */
  expireNarratives(nowSeconds = this.clockGameTime) {
    let changed = false
    while (true) {
      const head = (this.exploration.narrativeQueue || [])[0]
      if (!head || num(head.expiresAt) > num(nowSeconds)) break
      this.resolveNarrativeHead(head.autoChoice || 'help', { nowSeconds, timeout: true, save: false })
      changed = true
    }
    if (changed) this.saveData()
    return changed
  },

  pushExplorationLog(entry) {
    const log = [...(this.exploration.log || []), entry]
    this.exploration.log = log.slice(-TUNING.logLimit)
  },

  /**
   * 读档自愈：不补算离线时段（离线结算属模块九），把下一次事件重锚到现在之后。
   * active 但模式不是探索（存档写了一半）时，修回探索模式。
   *
   * 旧地点 id（上游 5 图）与新四图不等价 → 直接作废会话，不做 id 映射。
   *
   * @returns {boolean} 是否改动了存档（调用方据此决定要不要落盘）
   */
  resetExplorationRuntime(nowSeconds = this.clockGameTime) {
    const exp = this.exploration
    if (!exp?.active) return false
    if (!locationById(exp.locationId)) {
      exp.active = false
      exp.locationId = ''
      this.idleMode = MODES.GARRISON
      this.setIdleModeNotice('旧探索地点已移除，请重新出发')
      return true
    }
    exp.stats = normalizeExplorationStats(exp.stats)
    // 境界段跟着走：金丹下重新锚成「1 游戏周」，练气 / 筑基仍 2 游戏小时
    exp.tier = this.realmTier || 'qi'
    exp.nextEventAt =
      Number(nowSeconds) + eventIntervalSeconds(TUNING, exp.tier, this.explorationTraitBonus.speed)
    this.idleMode = MODES.EXPLORATION
    return true
  }
}
