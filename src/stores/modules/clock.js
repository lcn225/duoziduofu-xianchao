// 游戏时钟的 store 侧接线：**只放 actions/getters，不放 state**
//
// 计时器句柄与钩子表活在 gameClock.js 的模块闭包里 —— 进 state 就会被序列化
// 进存档，而且 $reset() 会重建 state 却清不掉旧 timer。
// 这里只把 clockState 这个 reactive 影子对象透出去给 UI 读。
import {
  clockState,
  register,
  start,
  stop,
  pauseManual,
  resumeManual,
  setClockTier,
  // 加下划线别名：这两个与下面的 action 方法同名，别名开避免读代码时混淆
  pauseForEvent as _pauseForEvent,
  resumeFromEvent as _resumeFromEvent
} from '../../plugins/gameClock.js'
import { MODES } from '../../plugins/idleMode.js'
import { isAscendedLevelOf, realmTierOf } from '../../plugins/realm.js'

/**
 * 只存**可序列化的游戏时间**。计时器句柄与钩子表活在 gameClock.js 的模块闭包里，
 * 绝不进 state —— 进 state 会被序列化进存档，而且 $reset() 会重建 state 却清不掉旧 timer。
 * 但 currentTime 是个纯数字，必须存，否则刷新页面日期就归零。
 */
export const state = () => ({
  clockGameTime: 0
})

/**
 * 2026-12-24：**已取消「按页面自动暂停」**。
 *
 * 口径改为：只要运算资源允许，时间在所有页面都持续走（观战页、配置页一视同仁）。
 * 玩家需要停下来时，点顶栏小标签手动暂停（会话级，刷新页面恢复推进）；
 * 事件暂停（诞生弹窗 / 丹论 / 秘境回放 / 离线陨落）仍由 `pauseClockForEvent` 独立持有。
 *
 * 旧 `PAUSE_ROUTES` 白名单（inventory / settings / gm / achievements / shop /
 * cultivation / faction / 已废的 alchemy）已删除 —— 别再按路由自动冻结。
 */

/** 防止 App.vue 多次挂载时重复注册钩子（模块级闭包，不进 state） */
let hooked = false
/**
 * 「桂冈的一天」抛错只打印一次（2026-11-08）。
 * 168× 下 tick 约 1.75 次/现实秒，不去重会把控制台刷爆。
 */
let dayLoopFailureLogged = false
/**
 * 金丹周引擎抛错只打印一次（同 dayLoopFailureLogged 的理由：168× 下每秒刷屏）。
 */
let weekLoopFailureLogged = false
/**
 * 上一次 syncClockRealm 同步到的境界段（模块闭包，不进 state）。
 *
 * 只用来识别「普通段 → 金丹」这一次**突破瞬间**：那一刻要把周游标对齐到当前周
 * （跳过本半周，避免旧逐日路径已算过的天被周引擎再算一次）。
 * 首次调用（读档后第一帧）是 null ⇒ 不算突破，读档由 persistence 迁移对齐游标。
 */
let lastSyncedRealmTier = null

export const getters = {
  /** 时间状态（reactive 影子对象）：currentTime / state / pausedBy */
  gameClockState() {
    return clockState
  },
  isTimePaused() {
    return clockState.state !== 'running'
  },
  /**
   * 当前是否**筑基以上**（内功 ≥ 11 = 筑基初期）。
   *
   * ⚠ 语义仍是「筑基 / 金丹」两段合并的布尔值 —— 俸禄按月还是按年、内宅侍妾池、
   *   Day 页战报、探索叙事是否弹窗都用它。**时钟倍率不要读这个**，
   *   读 innerCourt 模块已有的 `realmTier` getter（'qi' / 'foundation' / 'core'）。
   */
  isAscendedRealm() {
    return isAscendedLevelOf(this.level)
  },
  /** 当前游戏秒（只读影子）。探索/秘境的启动与结算用它，避免各处直接 import clockState */
  nowGameSeconds() {
    return clockState.currentTime
  }
}

export const actions = {
  /**
   * 注册时间钩子并启动时钟。App.vue 的 onMounted 调用。
   *
   * onTick 直接调 store action，用的是方法简写里的 `this` ——
   * 所以不需要 import { usePlayerStore }，不违反模块间禁止互相 import 的约定。
   *
   * 熟练度为什么挂在 tick 而不是 onHour：1 现实秒 = 1 游戏小时，两者同频，
   * 都挂会重复累加。tick 还能拿到**精确的游戏秒增量**（含钳制后的值）。
   */
  startClock() {
    if (!hooked) {
      hooked = true
      register('tick', () => {
        /**
         * P55-b / A1：把「现在是哪一段（qi / foundation / core）」推给时钟骨架
         * （每 tick 一次，幂等）。
         *
         * 放在最前面：本 tick 的 `advance()` 已经按上一帧的判定走完了，
         * 但突破就发生在上一个 tick 里，这一帧推过去、**下一帧**起就换倍率。
         * 差一帧可以忽略（练气 1 秒 = 1 游戏小时），换来的是「突破/读档/重置
         * 三种来源全都自愈」，不需要在每个改动境界的地方各插一次。
         */
        this.syncClockRealm()
        // 先把时间写回 state —— 后面的结算（含末尾的 saveData）才能把它一起落盘
        this.clockGameTime = clockState.currentTime
        /**
         * 叙事弹窗的 20 秒超时（《探索系统》§9.1）。
         * 放在模式分支**之前**、且不判断探索模式：玩家中途回镇守时队列还在，
         * 不能因为「已经不在探索」就让弹窗永久挂着。
         * 弹窗本身不暂停时钟，所以这条只做「到点自动选善意」。
         */
        this.expireNarratives(clockState.currentTime)
        /**
         * 药浴池：**全天候转换**（1 件/游戏小时），所以不挂在镇守分支里 ——
         * 探索 / 秘境时 dayLoop 冻结，池子照样要转（《炼体药浴》§9.2）。
         * 懒结算：按「上次结算 → 现在」的整小时数转，没到整小时就什么都不做。
         * 离线重放不走 tick，由 `advanceDayLoop` 补一次（同一个 action，幂等）。
         *
         * ⚠ 金丹周引擎（B17-b W3）：池子改由 `advanceWeekLoop` 在周末推一次
         *   （`settleBathPool(end)`），tick 不再逐帧转 —— 否则一周被扫很多遍。
         */
        const isCoreTier = this.realmTier === 'core'
        if (!isCoreTier) this.settleBathPool(clockState.currentTime)
        /**
         * 金丹周引擎（B17-b W3）：`realmTier === 'core'` 时**不跑逐日 `advanceDayLoop`**，
         * 改由 `advanceWeekClock` 在跨过周末时结算整周（封地 / 内宅 / 百艺 / 炼体 /
         * 修炼 / 留宿），一次事务。
         *
         * ⚠ 放在镇守分支**之外**：内宅 + 封地改由周引擎统一推进后，`day` 钩子在金丹档
         *   不再推进它们（见下），所以探索 / 秘境时也得让周引擎照常跑 —— 桂冈不在家时
         *   `advanceWeekClock` 会把 `away` 标志带进 `advanceWeekLoop`（主角活动全停，
         *   封地 / 内宅 / 药浴池照常，对应《三大挂机》§1.1）。
         */
        if (isCoreTier) {
          try {
            // B 性能专项（2026-12-24）：在线走**分片**结算（一周拆相位、8ms 预算让出主线程），
            // 语义与同步 `advanceWeekClock` 一致；测试打桩 / 旧环境没有分片入口时退回同步。
            if (typeof this.scheduleWeekClock === 'function') {
              this.scheduleWeekClock(clockState.currentTime)
            } else {
              this.advanceWeekClock(clockState.currentTime)
            }
          } catch (error) {
            if (!weekLoopFailureLogged) {
              weekLoopFailureLogged = true
              console.error('[clock] 金丹周引擎推进失败：本周未结算，下一 tick 重试', error)
            }
          }
        }
        /**
         * 「桂冈的一天」接管了每秒结算。
         *
         * 它内部按**任务边界**把这一 tick 切成若干片，只在**练功**那一片上调 gainSpirit
         * （灵力 + 熟练度都只在练功产出），睡觉片上回体力，其余只记账，最后统一落盘。
         *
         * ⚠ 这里不再无条件调 gainSpirit —— 那等于「24 小时都在练功」，
         *   白天怎么分配就没有取舍了（《桂冈的一天》§十二「练功是主业」）。
         *
         * ⚠ 三大挂机是**互斥**的：不在镇守时，练功/炼体/互动一律不结算，
         *   只有探索按游戏时间推进。秘境没有每秒进度（5 天在开局一次性扣）。
         */
        if (this.idleMode === MODES.GARRISON) {
          // 养伤期间镇守日常冻结，只推进「养伤读条」；到期后 advanceInjury 会重新锚定。
          // ⚠ 判据是 `injuryUntilSeconds > 0`（还有养伤记录），不是 `isInjured` ——
          //   后者在到期那一 tick 已经是 false，会漏掉收尾。
          if (Number(this.injuryUntilSeconds) > 0) this.advanceInjury(clockState.currentTime)
          else if (!isCoreTier) {
            /**
             * ⚠ 2026-11-08：这里**必须兜异常**。
             *   `advance()` 的顺序是「先 fire('tick')，再 checkBoundary 逐日补日结」——
             *   tick 里抛错会把当天的**全部 day 钩子**（内宅诞下/寿终、封地日结、
             *   飞鹰门刷新）一起连坐跳过，画面表现是「周报停在某一周、时间却在涨」。
             *   只打印一次，避免 168× 下每秒刷屏。
             */
            try {
              this.advanceDayLoop(clockState.currentTime)
              // 恢复正常后清掉上一条错误，内宅页的状态标签会跟着回到正常
              if (this.dayLoop?.lastError) this.dayLoop.lastError = null
            } catch (error) {
              // 留一份给 UI 看（内宅页状态标签直接显示），不用开控制台也知道坏了
              if (this.dayLoop) {
                this.dayLoop.lastError = String(error?.message || error || '未知错误').slice(0, 160)
              }
              if (!dayLoopFailureLogged) {
                dayLoopFailureLogged = true
                console.error(
                  '[clock] 「桂冈的一天」推进失败：日循环停摆，但日结（诞下/寿终/封地/俸禄）继续',
                  error
                )
              }
            }
          }
        } else if (this.idleMode === MODES.EXPLORATION) {
          this.advanceExploration(clockState.currentTime)
        }
      })
      /**
       * 模块二：内宅的每日推进（孕程、产后恢复、位阶晋升）。
       * ⚠ 体力**不再**在这里回满 —— 改由「桂冈的一天」的睡觉阶段回补，见 dayLoop。
       *
       * 用钩子给的 gameTime（= 日边界，i × 86400）而不是 clockState.currentTime ——
       * 后者最多可能超前 5 游戏小时（MAX_TICK_REAL_SECONDS 的钳制），不是干净的边界。
       *
       * ⚠ 这个 `hooked` 布尔是全模块唯一的防重复注册机制，绝不能去掉：
       *   重复注册会让每天结算跑多次（App.vue 挂载 + HMR 各来一次就够了）。
       * onHour 已用于晚间留宿；onMonth 已用于月报 + 月俸（见下）；onYear 仍不注册，
       * 接口留在 gameClock.register。
       */
      register('day', gameTime => {
        /**
         * 金丹周引擎（B17-b W3）：内宅 + 封地改由 `advanceWeekLoop` 在跨周末时 7 天一块结算
         * （一次配平 / 一次入包 / 一次落盘），逐日 `day` 钩子不再推进它们 —— 否则同一周
         * 会被「逐日 + 周批结」各算一遍。飞鹰门按墙钟累计，照旧每边界推进（它只是触发信号）。
         */
        if (this.realmTier !== 'core') {
          this.advanceInnerCourtDay(gameTime)
          // 模块四封地：与内宅同一处 00:00 边界。巡视 ×2 由 estate 自己读 dayLoop 判定
          // （tick 先于边界钩子触发，所以此刻 dayLoop 已推进到该刻）。
          this.advanceEstateDay(gameTime)
        }
        // 模块五飞鹰门：任务到点结算 + 周/月任务池刷新。
        // ⚠ 它自己按**墙钟**累计现实秒（96 现实秒 = 一游戏天，跨境界不变），
        //   `gameTime` 只是触发信号 —— 筑基后 24× 不能让飞鹰门跟着 24 倍速。
        this.advanceFactionReal()
        // 批次 22-B（2026-12-25）：日结时补查「飞鹰门传讯」（后建鸦巢补发 / 读档漏发兜底）。
        // 只在已建迅风鸦巢舍时发；未送过的步一次补齐，`faction.story.sent` 幂等。
        this.checkStoryRavenLetters?.()
        // 成就统一检查（2026-12-26 #55）：读数全走现值，一次检查全表；有新解锁才一次落盘 + 一条横幅。
        // 离线重放不走 day 钩子（读档末尾 initializePlayer 会补判一次），不在 168× 热路径里。
        this.checkAchievementsNow?.()
      })
      /**
       * 模块六：月俸（2026-10-21）。
       *
       * 一个游戏月 = 30 游戏天 ≈ 48 现实分钟。跨边界时 `checkBoundary` 会补触发，
       * 所以掉帧跨了多个月也能一次补发多月，不会吞。
       * 发的是凡俗层大子，数额锚点见 `plugins/salary.js`。
       */
      register('month', gameTime => {
        // 练气期月报（2026-11-27 #3）：**排在俸禄之前** —— 月初发的俸禄算进
        // 下一个月的收支，而不是被月界快照吞掉。筑基后不出报（函数内部判段位）。
        this.onMonthlyReportBoundary?.(gameTime)
        this.paySalaryUpTo(gameTime)
        // B6（2026-11-14）：侍妾月饷与月俸同一挂点。按位阶从高到低发、不够则欠俸，
        // 规则真源《模块六》§五 / 《模块二》§2.1；代码真值在 innerCourt 的 payWifeStipendsUpTo。
        this.payWifeStipendsUpTo(gameTime)
      })
      /**
       * 模块二：晚间到点自动留宿。
       *
       * 挂在 hour 而不是 day，是因为设计 §5.1 写的是「进入晚间（游戏时间 20:00）」——
       * 一晚是 24 现实秒，20 点在每天的第 20 秒。checkBoundary 会逐个补触发
       * 掉帧跨过的边界，所以一次 tick 推进 5 个游戏小时也不会漏掉 20 点这一次。
       * 非自动模式时这个回调什么都不做（一行判断退出）。
       */
      register('hour', gameTime => {
        // 不在镇守时晚间互动停止（《三大挂机》§1.1）。日内其他推进（孕程、位阶）
        // 仍走 day 钩子，不受影响。
        if (this.idleMode !== MODES.GARRISON) return
        // 金丹周引擎：留宿改为每周 3 次全员（advanceWeekLoop ⑦），不再挂在 20:00 小时钩子上；
        // 而且 168× 下每 tick 要补触发 42 次 hour 边界，这里直接返回省掉空转。
        if (this.realmTier === 'core') return
        this.onInnerCourtHour(gameTime)
      })
    }
    // 开局先推一次：读档进来就是筑基 / 金丹时，第一帧就该按对应倍率走
    this.syncClockRealm()
    start()
  },

  /**
   * 把「当前境界段」同步给时钟骨架，并在**首次进筑基**时弹「仙凡永别」。
   *
   * 倍率按段查表（`qi` 1× / `foundation` 24× / `core` 168×，2026-11-03 A1）；
   * 「仙凡永别」仍只在**首次筑基**弹一次，金丹不再弹第二个弹窗。
   *
   * @returns 当前是否筑基以上
   */
  syncClockRealm() {
    const tier = realmTierOf(this.level)
    const ascended = isAscendedLevelOf(this.level)
    setClockTier(tier)
    /**
     * 突破进金丹的那一瞬间（普通段 → core）：把周游标对齐到当前周（不追溯补算）。
     * 本半周在突破前是按逐日 dayLoop 算的，周引擎周末若从周首整周重算会双算；对齐后
     * 当前半周跳过、从下一个完整周起由周引擎接管。
     * ⚠ 只在「上一次同步不是 core」时做：读档后第一帧 lastSyncedRealmTier 为 null，
     *   不算突破（游标由 persistence 迁移 / 存档原值负责，否则每次刷新都会丢本半周）。
     */
    if (tier === 'core' && lastSyncedRealmTier !== null && lastSyncedRealmTier !== 'core') {
      if (this.alignWeekLoopCursor?.(clockState.currentTime)) this.saveData({ force: true })
    }
    lastSyncedRealmTier = tier
    /**
     * 「仙凡永别」：**进了筑基且一辈子没看过**就弹，不看是不是「刚刚切进来的」——
     * 这样「离线期间破境」也能补上（那一路没有实时过渡，`was` 恒为 true）。
     *
     * ⚠ 离线报告没确认之前**不弹**：两个居中弹窗会叠在一起（App.vue 里离线报告优先）。
     *   报告一确认，下一 tick 自然补弹。
     * ⚠ 弹窗**不暂停时钟**（《时间刻度修订方案》§6.3），所以这里不碰 pauseForEvent。
     * ⚠ `saveData({ force: true })`：「已弹过」这一位不能等 15 秒节流 ——
     *   中途刷新会让玩家再被弹一次。
     */
    if (ascended && !this.ascendedNoticeShown && !this.offlineReport) {
      this.ascendedNoticeShown = true
      this.ascendedNoticeVisible = true
      this.saveData({ force: true })
    }
    /**
     * 丹论（2026-11-06）：金丹一层起弹一次，**暂停时钟**（与仙凡永别相反 ——
     * 那个是代价预告，这个是必须做的选择）。
     * 挂在同一处：读档 / 离线破境 / 刷新恢复暂停全都自愈，不用在别处再插一次。
     */
    this.syncDanLunNotice()
    // 渡劫首次资格弹窗（批次 26 段 4）：照丹论挂在同一处，读档 / 离线破境 / 满修为条自愈触发。
    // 可选调用：verify-weekloop 的最小 mock `this` 上没有该 action，缺省不炸。
    this.syncTribulationPrompt?.()
    return ascended
  },

  /**
   * 关掉「仙凡永别」弹窗（唯一出口；不恢复任何暂停 —— 它从来没暂停过）。
   * ⚠ `force`：`ascendedNoticeVisible` 也进存档，靠 15 秒节流的话，
   *   关掉后立刻刷新会从存档读回 `true`、弹窗又冒出来（2026-10-29 实测踩到）。
   */
  dismissAscendedNotice() {
    this.ascendedNoticeVisible = false
    this.saveData({ force: true })
  },

  stopClock() {
    stop()
  },

  /**
   * 手动暂停 / 继续（顶栏小标签点击触发）。
   *
   * 会话级：不落存档 —— 刷新页面即恢复推进（离线时长照旧按 lastOnlineRealMs 结算）。
   * 与事件暂停（诞生 / 丹论 / 秘境 / 离线陨落）是两条独立持有者线：
   * 事件处理完若手动暂停还开着，会回到 'paused'，不会被踩成 running。
   */
  toggleClockManualPause() {
    // 事件处理中时间本来就停着，点标签不改变手动标志（避免事件结束后意外停住）
    if (clockState.state === 'paused_event') return
    if (clockState.state === 'paused') resumeManual()
    else pauseManual()
  },

  /**
   * 事件暂停：诞生弹窗开着时冻结时间。
   * 与手动暂停走两条独立的线，互相不会踩掉。
   */
  pauseClockForEvent(reason = null) {
    _pauseForEvent(reason)
  },

  resumeClockFromEvent(reason = null) {
    _resumeFromEvent(reason)
  }
}
