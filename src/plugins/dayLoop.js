// 桂冈的一天 —— 纯函数层（无副作用，可被 node 直接加载跑断言）
//
// 一天的骨架（《桂冈的一天 + 体力精力系统》§一）：
//
//   晨起 06:00 → 巡视乡间（1~5h）→ 小循环 08:00~18:00 → 妻妾互动 → 睡觉 → 次日 06:00
//
// 设计要点（为什么这么写）：
//
//   · **显式存 phase + 绝对时间锚点**，不用「累加已执行的秒数」。
//     浮点累加器跑几百个 tick 会漂；而 `now - taskStartSeconds` 每 tick 现算，
//     锚点是绝对的 → 掉帧、读档、时钟暂停全都自愈，等价于 gameClock 的 checkBoundary。
//
//   · 也**不**「按当前时间反推阶段」：日程是**路径相关**的 —— 精力耗尽提前下班、
//     体力耗尽自动睡觉、玩家随时打断。光知道 now 推不出这些。
//
//   · 所有推进都是 `(state, toSeconds, ctx) → { state, slices, pending }`。
//     ctx 把「只有 store 才知道的东西」（当前体力 / 上限 / 可互动人数）显式传进来，
//     纯函数不读 store。
//
//   · 时间单位统一**游戏秒**，复用 innerCourt.js 的时间常量（那已是事实上的真源）。
//
// ⚠ 边界只有一处容易搞混：本模块的「一天」是 **06:00 边界**（`workDayOf`），
//   而 innerCourt 的 `gameDayOf` 是 **00:00 边界**。名字刻意不同，别互相套用。

import {
  GAME_SECONDS_PER_HOUR as HOUR,
  GAME_SECONDS_PER_DAY as DAY,
  TUNING as COURT
} from './innerCourt.js'
import { ARTS, ART_LABELS, TUNING as ARTS_TUNING, isArtKind } from './arts.js'

export { HOUR as GAME_SECONDS_PER_HOUR, DAY as GAME_SECONDS_PER_DAY }

/** 辰时起床。也是 `dayStartSeconds` 指向的那一刻 */
export const WAKE_HOUR = 6
/** 下班（**绝对时刻 18:00**）。小循环结束、互动开始 */
export const OFF_WORK_HOUR = 18

/**
 * ⚠ 起床与下班是**一天里的绝对时刻**，而 `dayStartSeconds` 指向的是 06:00；
 * 换算成「相对 dayStart 的偏移」时要减去 `WAKE_HOUR`（不减就变成「起床后 18 小时」）。
 *
 * **小循环起点不再是常量**（2026-10-26 落地 Q8）：
 *   小循环 = **06:00 + 巡视时长 S** 开始、18:00 硬下班，`L = 12 − S`。
 *   默认 S=2 → 08:00 开工 / 10 小时；S=1 → 07:00 / 11 小时；S=5 → 11:00 / 7 小时。
 *   实现上就是「巡视一结束就进小循环」：`patrolEndSeconds` 同时是小循环起点。
 *   旧口径 `LOOP_START_HOUR = 8`（固定 08:00 开工）**已作废**。
 */
const offWorkOf = dayStartSeconds => dayStartSeconds + (OFF_WORK_HOUR - WAKE_HOUR) * HOUR

export const PHASES = ['patrol', 'idle', 'loop', 'evening', 'sleep']

export const TUNING = {
  /**
   * 巡视乡间（《桂冈的一天》§2.1）。占时间、扣体力、**无独立产出**（产出表 R04）——
   * 它只给封地建设 / 征收 / 产出 `(24+S)/24` 加速（S = 当天实际巡视小时，`patrolFactorOf`）。
   * 2026-11-19 结案：旧注释「模块四未上线」已作废，模块四 B3 / B14 早已落地。
   */
  patrol: { minHours: 1, maxHours: 5, defaultHours: 2, staminaPerHour: 10 },
  /**
   * 练功（打坐）：恢复精力、消耗一点体力、**唯一产灵力与熟练度的环节**。
   *
   * ⚠ 它同时也是**打坐** —— 设计里这个环节的名字就是「练功（打坐）」（《桂冈的一天》§2.1）。
   *   灵力只是中间物，玩家要的成长是**修为**：`spirit → 花掉 → cultivation`。
   *   少了这一步，灵力会一直堆着而修为永远是 0（主界面上根本看不到成长）。
   *   换算率见 `plugins/cultivationMath.js`，不在这里重复定义。
   */
  practice: {
    durationSeconds: HOUR,
    focusPerHour: 10,
    staminaPerHour: 3,
    /**
     * 一次打坐占多少**游戏秒** —— 只用来给换算**限速**。
     *
     * 为什么需要限速：老档里存着的一大笔灵力（2026-11-23 之前卡门时攒下的）会在
     * 第一个练功切片里被一次性抽干、修为瞬间飙一大截。
     * 1 游戏分钟一次 → 一个练功小时最多 60 次，攒下的灵力在一两个游戏天里平稳转完。
     *
     * ⚠ 2026-11-23 起**卡门时灵力停产**（`core.gainSpirit` 的
     *   `spiritGainBlockedAtGateOf`），新的「攒一大笔」不会再产生；
     *   这条限速只对存量余额还有意义，**别删**。
     */
    meditationSeconds: 60
  },
  /** 炼体：独立勾选项，1h/轮，体力消耗高 */
  body: { durationSeconds: HOUR, staminaPerHour: 15 },
  /** 妻妾互动：1h/次（**离散**，不按小时折算）。每次的体力消耗读 innerCourt 的 TUNING，别抄第二份 */
  evening: { perInteractSeconds: HOUR },
  /**
   * 睡觉：精力 +5/h；体力恢复率用 innerCourt 的「上限/4 每小时」。
   * `fastForwardSeconds` = 整段睡眠压缩成多少**现实秒**。默认 3 秒 ≈ 一轮炼器
   * （45 游戏分钟 × 0.25 秒/游戏小时 = 3 秒），让左侧动画和读条看得见。
   */
  sleep: { focusPerHour: 5, fastForwardSeconds: 3 },
  /** 百艺：45 分钟/轮与精力/体力消耗的真源在 plugins/arts.js（这里只挂引用） */
  arts: ARTS_TUNING,
  /** 精力上限**固定 100**，不随炼体涨（原作里主角的「注意力」问题还没解决） */
  focusMax: 100
}

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

// ---------- 时间换算 ----------

/** 本「工作日」的序号（**06:00 边界**，与 innerCourt 的 00:00 边界 gameDayOf 刻意不同名） */
export const workDayOf = gameSeconds => Math.floor((num(gameSeconds) - WAKE_HOUR * HOUR) / DAY)

/** 本工作日的 06:00 的绝对游戏秒 */
export const dayStartOf = gameSeconds => workDayOf(gameSeconds) * DAY + WAKE_HOUR * HOUR

/** 一天里的第几小时，带小数（0.0 ~ 24.0）。给进度与消耗按比例算用 */
export const hourFloatOf = gameSeconds => {
  const t = ((num(gameSeconds) % DAY) + DAY) % DAY
  return t / HOUR
}

/** 下一次 06:00 的绝对游戏秒 */
export const nextWakeTime = gameSeconds => dayStartOf(gameSeconds) + DAY

/** 距下次起床还有多少游戏秒 */
export const secondsUntilNextWake = gameSeconds => Math.max(nextWakeTime(gameSeconds) - num(gameSeconds), 0)

// ---------- 小循环队列 ----------

/**
 * 生成小循环队列（《桂冈的一天》§3.1）。
 *
 *   ['practice', ...(body?['body']:[]), ...arts]
 *
 *   0 百艺、不勾炼体 → ['practice']              → 10 小时 10 轮练功
 *   勾炼器           → ['practice','forge']      → 练功/炼器交替
 *   勾炼体 + 炼器    → ['practice','body','forge']
 *
 * ⚠ 队列由 **state 里快照的已勾选百艺** 决定，纯函数不读 store；
 *   玩家改动时走 `setArtsSelected()` 重建。
 */
export const buildLoopQueue = ({ bodyEnabled = false, arts = [] } = {}) => [
  'practice',
  ...(bodyEnabled ? ['body'] : []),
  ...(arts || []).filter(isArtKind)
]

/** 小循环里第 i 个任务是什么（取模，i 从 0 起） */
export const queueTaskAt = (queue, i) => queue[Math.abs(Math.floor(i)) % queue.length]

// ---------- 任务表 ----------

const taskDurationOf = task => {
  if (task === 'practice') return TUNING.practice.durationSeconds
  if (task === 'body') return TUNING.body.durationSeconds
  // 百艺 45 分钟/轮（设计《日常循环》§2.1）
  if (isArtKind(task)) return TUNING.arts.durationSeconds
  return HOUR
}

/**
 * 当日的**累计量**（P55-b「昨日战报」）。纯函数层只给形状，数值全部由 store 写。
 *
 * `rounds` 用 kind 作键（practice / body / forge…），加百艺不用改这里。
 * `products` 只留最近 5 条出品名 —— 战报是摘要，不是账本。
 */
export const createDayTotals = () => ({
  /** 各环节实际跑了多少游戏小时：`{ patrol: 2, practice: 8, forge: 1.5, … }` */
  hours: {},
  spiritHours: 0,
  cultivation: 0,
  bodyCultivation: 0,
  /** P43 灵兽同修：当日实际记进账的经验（满级溢出的那部分已在 `growPet` 里扣掉） */
  petXp: 0,
  interact: 0,
  products: []
})

/** 把一份当日累计定格成战报；`dayIndex` 是**刚结束**的那个工作日序号（0 起） */
export const freezeDayReport = (daily, dayIndex) => {
  const d = daily || createDayTotals()
  const hours = {}
  for (const [k, v] of Object.entries(d.hours || {})) {
    const n = Math.round(num(v) * 10) / 10
    if (n > 0) hours[k] = n
  }
  return {
    dayIndex: Math.max(Math.floor(num(dayIndex)), 0),
    hours,
    spiritHours: Math.round(num(d.spiritHours) * 10) / 10,
    cultivation: Math.round(num(d.cultivation) * 10) / 10,
    bodyCultivation: Math.round(num(d.bodyCultivation) * 10) / 10,
    petXp: Math.round(num(d.petXp) * 10) / 10,
    interact: Math.max(Math.floor(num(d.interact)), 0),
    products: [...(d.products || [])].slice(-5)
  }
}

/** 当日计数器。百艺的 key 由 ARTS 生成，加新艺不用改两处 */
const emptyCounters = () => ({
  practice: 0,
  body: 0,
  interact: 0,
  spiritHours: 0,
  ...Object.fromEntries(ARTS.map(a => [a, 0]))
})

// ---------- 状态 ----------

/**
 * 建一个新的当日状态。
 *
 * ⚠ `lastSeconds` 是**推进锚点**：stepDay 每次都从它推到 toSeconds。
 *   读档时用当时的 `clockGameTime` 建，循环就当班开始了 —— 不需要补算离线时段
 *   （离线结算还没做，见模块九）。
 */
export const createDayState = ({
  nowSeconds = 0,
  patrolHours = TUNING.patrol.defaultHours,
  bodyEnabled = false,
  /** 已勾选的百艺（store 传 `arts.selected`；纯函数默认 0 百艺） */
  arts = [],
  focus = TUNING.focusMax
} = {}) => {
  const t = Math.max(num(nowSeconds), 0)
  const firstWake = WAKE_HOUR * HOUR
  /**
   * ⚠ **新档的起点（游戏时间 0 = 00:00）比第一个 06:00 还早**：
   *   `workDayOf(0)` = **-1**、`dayStartOf(0)` = **-64800** —— 也就是「本日的 06:00
   *   已经在过去」，日程整个过期。所以这段时间先**等天亮**（一个 `idle` 任务），
   *   到 06:00 再正常开工。
   *
   *   （早先的写法是把首日夹到 `dayStart = 0`，结果第一天变成 00:00 开工、
   *   12:00 就下班、睡 16 小时 —— 日志上一眼就能看出不对。）
   */
  const beforeFirstDay = t < firstWake
  const dayStartSeconds = beforeFirstDay ? firstWake : dayStartOf(t)
  const hours = clamp(patrolHours, TUNING.patrol.minHours, TUNING.patrol.maxHours)

  /**
   * 2026-10-22 修复：刷新页面后不再无脑从「巡视乡间」开始。
   *
   * 旧行为：读档 → resetDayLoop → 下一个 tick 用 createDayState(now) 重建，
   * 而 phase 永远写死 'patrol'。于是凌晨三点刷新，界面也会从巡视跑 2 小时，
   * 第二天直接跳过睡觉与小循环（用户反馈「无论几点都这样」）。
   *
   * 现在按**当日时刻**接上：
   *   · 06:00 之前（首日）→ 等天亮
   *   · 06:00 ~ 巡视结束 → 巡视（进度从 06:00 起算）
   *   · 巡视结束（06:00+S）~ 18:00 → 小循环，按已过时长算到第几轮
   *   · 18:00 之后 → 直接睡到次日 06:00（不补互动；离线不结算是既有口径）
   *
   * ⚠ 2026-10-26 起**没有「候工」段**：Q8 落地后巡视一结束就进小循环。
   */
  /**
   * 今天巡视的**绝对结束时刻**（= 当日 06:00 + h 小时），同时是**小循环起点**（Q8）。
   *
   * ⚠ 2026-10-26（P51 #9）：它是**快照**，不是每 tick 拿 `patrolHours` 现算。
   *   中途拖滑杆只改「明天」与「还在跑的这一段」，当天已经跑过的巡视不该被改写；
   *   更关键的是小循环起点由它决定 —— 若按 `taskStartSeconds + h` 现算，
   *   读档接手中途巡视时 taskStart 是接手时刻，小循环会跟着晚开工（P51 #9 的根因）。
   */
  const patrolEnd = dayStartSeconds + hours * HOUR
  const loopStart = patrolEnd
  const offWork = offWorkOf(dayStartSeconds)

  let phase = 'idle'
  let taskKind = 'idle'
  let taskStartSeconds = t
  let taskDurationSeconds = firstWake - t
  let loopIndex = 0
  let queue = undefined

  if (beforeFirstDay) {
    phase = 'idle'
    taskKind = 'idle'
    taskDurationSeconds = firstWake - t
  } else if (t <= dayStartSeconds) {
    phase = 'patrol'
    taskKind = 'patrol'
    taskDurationSeconds = hours * HOUR
  } else if (t < patrolEnd) {
    phase = 'patrol'
    taskKind = 'patrol'
    // 读到「巡视中途」时也锚在 06:00，而不是接手时刻：进度条要反映已经走过的那一段
    taskStartSeconds = dayStartSeconds
    taskDurationSeconds = hours * HOUR
  } else if (t < offWork) {
    queue = buildLoopQueue({ bodyEnabled: !!bodyEnabled, arts: (arts || []).filter(isArtKind) })
    let cursor = loopStart
    let idx = 0
    // 顺着小循环队列走到「当前时刻落在哪一轮」；队列取模，不会越界
    while (idx < 5000) {
      const dur = taskDurationOf(queueTaskAt(queue, idx))
      if (cursor + dur > t) break
      cursor += dur
      idx += 1
    }
    loopIndex = idx
    phase = 'loop'
    taskKind = queueTaskAt(queue, idx)
    /**
     * ⚠ 锚在**本轮的真正起点**（`cursor`），不是接手时刻 `t`。
     *
     * 读档落在某一轮中途时（例：09:49 落在 09:00–10:00 的炼体轮），
     * 若把起点记成接手时刻，任务卡会显示「进度 0%、剩余 11 分钟」——
     * 玩家看到的就是「小循环时间坏了」（P51 #9）。锚回起点后进度条是 82%、
     * 剩余仍是 11 分钟，两者自洽；本轮结束时刻也不变（依然是 10:00）。
     */
    taskStartSeconds = cursor
    taskDurationSeconds = taskDurationOf(taskKind)
  } else {
    // 夜间：小循环已结束。互动需要侍妾/体力上下文，读档时无法重建，直接睡觉。
    phase = 'sleep'
    taskKind = 'sleep'
    taskStartSeconds = t
    taskDurationSeconds = Math.max(nextWakeTime(t) - t, 1)
  }

  return {
    workDayIndex: Math.max(workDayOf(t), 0),
    dayStartSeconds,
    /**
     * 今天巡视的绝对结束时刻（06:00 + h 小时）。
     * 今日安排、调试计划值都按它算；中途改滑杆只影响明天（见 setPatrolHours）。
     */
    patrolEndSeconds: Math.max(patrolEnd, dayStartSeconds),
    phase,
    taskKind,
    /**
     * 当前任务的起点。
     * · 巡视 / 小循环：锚在**本段真正的起点**（06:00 或本轮起点），进度条才如实；
     * · 睡觉：夜间读档无法重建入睡时刻，只能锚在接手时刻（`t`）。
     */
    taskStartSeconds,
    taskDurationSeconds,
    loopIndex,
    queue,
    patrolHours: hours,
    bodyEnabled: !!bodyEnabled,
    /** 已勾选的百艺快照（队列由它生成；改勾选走 setArtsSelected） */
    arts: (arts || []).filter(isArtKind),
    /**
     * 今天哪些百艺已经扣过精力。**每个百艺每天只扣一次**（设计 §2.1），
     * 45 分钟被 tick 切成 3 片时只在第一片扣。换日由 rollToNewDay 清空。
     */
    artsFocusSpent: {},
    focus: clamp(num(focus, TUNING.focusMax), 0, TUNING.focusMax),
    /** 精力耗尽后已补过一轮打坐（防重复补） */
    earlyOff: false,
    /** 玩家点了「打断循环」 */
    endedByPlayer: false,
    /** 玩家点了「提前停止互动」 */
    stopInteracting: false,
    counters: emptyCounters(),
    /**
     * **当日累计量**（P55-b「昨日战报」的数据源）。形状见 `createDayTotals()`。
     * ⚠ 与 `counters` 的分工：`counters` 是**轮次计数**、换日清零；`daily` 是
     *   「这一天到底拿到了什么」，数值由 store 写，换日时由 store 定格成 `lastDayReport`。
     *   两份都留着是因为 `counters` 被调试日志/断言当契约用，不能改语义。
     */
    daily: createDayTotals(),
    /** 当日流水账。由 store 写（纯函数不产生日志），换日时清空 */
    log: [],
    /**
     * 当前任务的**结算累加器**（见 stepDay 的 `completions`）。
     *
     * ⚠ 它必须住在 state 里，不能是 `stepDay` 的局部变量 ——
     *   一个练功轮 = 1 游戏小时 = 4 个 tick，而 `stepDay` **每 tick 只被调用一次**，
     *   局部累加器每 tick 清零，结果就是把一轮报成「0.25 小时」而不是「1 小时」。
     *   （这个 bug 连踩两次：先放在 store 的函数体里，又放在 stepDay 的函数体里。）
     */
    settle: null,
    lastSeconds: t
  }
}

/**
 * 离开镇守（探索/秘境）后回来的重新锚定。
 *
 * 为什么不直接 `createDayState()`：那会把「今天已经跑过的任务」全丢掉，
 * 玩家只是出门两天，回来当天就从巡视重新开始，流水账也断了。
 *
 * 规则：
 *   · 跨了工作日 / 正在睡觉 / 没有旧状态 → 全新一天（`freshDay: true`）；
 *   · 同一工作日内 → 保留 phase/taskKind/counters/log，把当前任务**截断到剩余时长**，
 *     并从 `now` 重新起算。离开期间不结算任何镇守活动。
 *
 * @returns {{ state: object, freshDay: boolean }}
 */
export const rebaseDayState = (state, nowSeconds, { leftAtSeconds = null } = {}) => {
  const now = Math.max(num(nowSeconds), 0)
  if (!state || workDayOf(now) !== state.workDayIndex || state.phase === 'sleep') {
    return {
      state: createDayState({
        nowSeconds: now,
        patrolHours: state?.patrolHours,
        bodyEnabled: state?.bodyEnabled,
        arts: state?.arts,
        focus: state?.focus
      }),
      freshDay: true
    }
  }

  const taskStart = num(state.taskStartSeconds, now)
  const taskEnd = taskStart + num(state.taskDurationSeconds, 0)
  // leftAt 为 0 表示没有记录（老档/异常），保守地从 now 算
  const leftAtRaw = num(leftAtSeconds, 0)
  const leftAt = leftAtRaw > 0 ? leftAtRaw : now
  // 离开时刻若早于任务开始（理论上不该发生），按任务开始算，免得把任务拉长
  const from = Math.max(leftAt, taskStart)
  // 保底取**一个时钟整步**（15 游戏分），不能写 60：任务终点必须落在 15 分格点上，
  // 否则任务边界会夹在两个 tick 之间，小循环又要多拖一个 tick（见 gameClock 的 GAME_STEP_SECONDS）。
  const remaining = Math.max(taskEnd - from, 900)

  return {
    state: {
      ...state,
      counters: { ...state.counters },
      log: [...(state.log || [])],
      settle: null,
      taskStartSeconds: now,
      taskDurationSeconds: remaining,
      lastSeconds: now
    },
    freshDay: false
  }
}

/** 流水账保留条数。一天 12~14 条任务 + 晚间几条，40 条足够覆盖一整天 */
export const LOG_LIMIT = 40

const setTask = (s, kind, startAt, durationSeconds) => {
  s.taskKind = kind
  s.taskStartSeconds = startAt
  s.taskDurationSeconds = Math.max(num(durationSeconds), 1)
}

/** 进入小循环的第 index 个任务 */
const enterLoop = (s, t, index) => {
  s.phase = 'loop'
  s.loopIndex = index
  const q = buildLoopQueue({ bodyEnabled: s.bodyEnabled, arts: s.arts })
  s.queue = q
  setTask(s, queueTaskAt(q, index), t, taskDurationOf(queueTaskAt(q, index)))
}

const enterSleep = (s, t) => {
  s.phase = 'sleep'
  setTask(s, 'sleep', t, Math.max(nextWakeTime(t) - t, 1))
}

/** 次日 06:00：重置当日的可变量。精力留着（它是脑力，睡一觉也补不满） */
const rollToNewDay = (s, t) => {
  s.workDayIndex += 1
  s.dayStartSeconds = dayStartOf(t)
  s.phase = 'patrol'
  s.loopIndex = 0
  s.earlyOff = false
  s.endedByPlayer = false
  s.stopInteracting = false
  // 百艺的「今天已扣过精力」按天重置；勾选列表本身保留
  s.artsFocusSpent = {}
  s.counters = emptyCounters()
  const hours = clamp(s.patrolHours, TUNING.patrol.minHours, TUNING.patrol.maxHours)
  // 新一天按「当前偏好」重算绝对结束时刻（昨天中途改过的设置从今天起生效）
  s.patrolEndSeconds = s.dayStartSeconds + hours * HOUR
  setTask(s, 'patrol', s.dayStartSeconds, hours * HOUR)
}

// ---------- 切片 ----------

const makeSlice = (s, from, to, staminaMax, artStaminaSave = 0, sleepRestoreBonus = 0) => {
  const gameSeconds = to - from
  const h = gameSeconds / HOUR
  const kind = s.taskKind
  const sl = {
    kind,
    from,
    to,
    gameSeconds,
    focusDelta: 0,
    staminaDelta: 0,
    spirit: false,
    /** 非空 = 这个切片属于某个百艺，精力按「每天一次」在 stepDay 里扣 */
    focusOnceKey: null
  }

  switch (kind) {
    case 'patrol':
      sl.staminaDelta = -TUNING.patrol.staminaPerHour * h
      break
    case 'practice':
      sl.focusDelta = TUNING.practice.focusPerHour * h
      sl.staminaDelta = -TUNING.practice.staminaPerHour * h
      sl.spirit = true
      break
    case 'body':
      sl.staminaDelta = -TUNING.body.staminaPerHour * h
      break
    case 'sleep':
      // 词条 v2 · M4 第 5 批：桂冈 `u_sleep_restore` 按百分比抬高睡眠体力回补，缺省 0 旧行为不变
      sl.staminaDelta = (staminaMax / COURT.energy.sleepRestoreDivisor) * (1 + sleepRestoreBonus) * h
      sl.focusDelta = TUNING.sleep.focusPerHour * h
      break
    default:
      // 百艺：体力按小时扣；精力**不在这里扣**（每个艺每天只扣一次，见 stepDay）
      // 词条 v2 · M4 第 4 批：桂冈 `u_art_stamina` 按 (1 − save) 省体力，缺省 0 旧行为不变
      if (isArtKind(kind)) {
        sl.staminaDelta = -(TUNING.arts.staminaPerHour[kind] || 0) * (1 - artStaminaSave) * h
        sl.focusOnceKey = kind
      }
      break // idle：什么都不耗
  }
  return sl
}

// ---------- 阶段推进 ----------

/**
 * 一个任务做完之后的去向。**必须保证 taskStartSeconds 前进**，否则外层循环会空转。
 *
 * @param stam      本次 step 内的**模型**体力（起点来自 ctx，随切片增减）
 * @param ctx.idleWifeCount 可互动的侍妾数（没有内宅时传 0，晚间就跳过）
 */
const advancePhase = (s, t, stam, ctx, pending) => {
  switch (s.phase) {
    case 'patrol': {
      // Q8：巡视一结束就进小循环（`patrolEndSeconds` 就是小循环起点），没有候工段。
      // 只在「中途把巡视拖短、结束时刻已经过去」时会直接落到这里 —— 此时从 t 起排第一轮。
      enterLoop(s, t, 0)
      break
    }

    case 'idle':
      // 现在只剩「新档等天亮」会走到这里（t 还没到本日的 06:00）→ 之后是**巡视**
      s.phase = 'patrol'
      s.patrolEndSeconds = s.dayStartSeconds + s.patrolHours * HOUR
      setTask(s, 'patrol', t, Math.max(s.patrolEndSeconds - t, HOUR))
      break

    case 'loop': {
      // 体力见底 → 自动睡觉，直接跳过晚间（设计 §4.1 场景 D）
      if (stam <= 0) {
        enterSleep(s, t)
        break
      }
      // 精力见底 → 补一轮打坐，然后放弃当天剩余安排、提前下班（设计 §3.3）
      if (s.focus <= 0 && !s.earlyOff) {
        s.earlyOff = true
        s.phase = 'loop'
        setTask(s, 'practice', t, TUNING.practice.durationSeconds)
        break
      }
      const nextIndex = s.loopIndex + 1
      const offWork = offWorkOf(s.dayStartSeconds)
      const nextStart = t
      const done = s.earlyOff || s.endedByPlayer || nextStart >= offWork
      if (done) {
        enterEvening(s, t, stam, ctx, pending)
        break
      }
      enterLoop(s, t, nextIndex)
      break
    }

    case 'evening':
      enterSleep(s, t)
      break

    case 'sleep':
      rollToNewDay(s, t)
      break

    default:
      setTask(s, 'idle', t, HOUR)
      break
  }
}

/**
 * 进入晚间互动：**一次算清今晚互动几位**，然后整段占掉 n × 1 小时。
 *
 * 为什么不是「每小时调一次内宅」：内宅的 `interactEvening(wifeIds)` 收的是
 * **一组**侍妾、一次扣完，且被 `canInteractToday` 限成每游戏天一次。
 * 「1h/次」在那边本来就是「一位 1 小时」的意思 —— 所以一次调用 + n 位，
 * 与设计 §2.2 完全一致，也复用了已经测过的判定逻辑。
 *
 * 具体挑哪几位由 store 做（它才有规则与好感），纯函数只算 n 与时长。
 */
const enterEvening = (s, t, stam, ctx, pending) => {
  s.phase = 'evening'
  const per = num(COURT.energy.perInteraction, 20)
  const slots = num(COURT.night?.slots, 12)
  const room = Math.max(Math.min(Math.floor(stam / per), slots), 0)
  const n = s.stopInteracting ? 0 : Math.min(room, Math.max(Math.floor(num(ctx.idleWifeCount)), 0))
  setTask(s, 'evening', t, n > 0 ? n * TUNING.evening.perInteractSeconds : 1)
  if (n > 0) pending.push({ kind: 'evening', count: n, atSeconds: t })
  s.counters.interact = n
}

// ---------- 主推进 ----------

const cloneState = s => ({
  ...s,
  counters: { ...s.counters },
  arts: s.arts ? [...s.arts] : [],
  artsFocusSpent: s.artsFocusSpent ? { ...s.artsFocusSpent } : {},
  queue: s.queue ? [...s.queue] : undefined,
  log: s.log ? [...s.log] : [],
  settle: s.settle ? { ...s.settle } : null
})

/** 一个任务的结算累加器 —— **住在 state 里**（见 createDayState 的 `settle`） */
const newAcc = (kind, taskStart) => ({
  kind,
  taskStart,
  hours: 0,
  focusDelta: 0,
  staminaDelta: 0,
  /** 产灵力的游戏秒（练功段才有）—— 由 store 乘速率换算成灵力，不在这里算 */
  spiritSeconds: 0
})

/**
 * 把一天的模型从 `state.lastSeconds` 推到 `toSeconds`。
 *
 * @returns {{ state, slices, pending, completions }}
 *   slices      —— 按任务边界切开的时间段，每段落在**同一个任务**内，比例精确。
 *                  store 逐段结算：practice 段调 gainSpirit、sleep 段回体力、其余只记账。
 *   pending     —— 需要 store 去做副作用的动作（目前只有 `evening`：真正调内宅互动）。
 *   completions —— **本次调用里跑完的那些任务**，每项是该任务的**汇总**
 *                  （时长 / 精力 / 体力 / 产灵力的秒数）。流水账按它记一条带结算结果的行。
 *
 * ⚠ **切片边界由任务决定，不由 tick 决定**。一个 tick 在 0.25 的时钟下是 15 游戏分钟，
 *   而一个任务 30~60 分钟 —— 单个 tick 必然横跨边界，整 tick 记就会算错比例。
 *
 * ⚠ **汇总必须在这里做**，不能在 store 里做：一个练功轮跨 4 个 tick，store 每次调用都
 *   只看到其中一片；累加器只要放在 store 的函数体里就会每个 tick 重置，
 *   最后报出来的时长只有 0.25 小时而不是 1 小时。（这个 bug 已经踩过一次。）
 */
export const stepDay = (state, toSeconds, ctx = {}) => {
  const s = cloneState(state)
  const slices = []
  const pending = []
  /** 本次调用里跑完的任务（跨 tick 的那部分时长也已经由纯函数累加好） */
  const completions = []

  const to = num(toSeconds)
  let cursor = num(s.lastSeconds)
  if (to <= cursor) return { state: s, slices, pending, completions }

  const staminaMax = num(ctx.staminaMax)
  // 词条 v2 · M4 第 4 批：桂冈抢来的百艺精力 / 体力节省（cap 50%，缺省 0 旧行为不变）
  const artFocusSave = clamp(num(ctx.artFocusSave), 0, 0.9)
  const artStaminaSave = clamp(num(ctx.artStaminaSave), 0, 0.9)
  // 词条 v2 · M4 第 5 批：桂冈抢来的睡眠恢复加成（cap 100%，缺省 0 旧行为不变）
  const sleepRestoreBonus = clamp(num(ctx.sleepRestoreBonus), 0, 1)
  // 本次 step 内的**模型**体力：起点来自 store 的真实值，随切片增减。
  // 每 tick 结束由 store 用真实值反写对齐（见 dayLoop store 的注释）。
  let stam = clamp(num(ctx.stamina), 0, staminaMax)

  let guard = 0
  while (cursor < to && guard++ < 128) {
    const taskEnd = s.taskStartSeconds + s.taskDurationSeconds
    const sliceTo = Math.min(to, taskEnd)

    if (sliceTo > cursor) {
      const sl = makeSlice(s, cursor, sliceTo, staminaMax, artStaminaSave, sleepRestoreBonus)
      // 给 store 用：同 `taskStart` 的切片属于同一个任务；`taskDone` 表示这条把任务跑完了。
      // 流水账按**任务**记（一条带结算结果），不按切片记 —— 否则一个练功小时会被 tick
      // 切成 4 条「练功 0.25 小时」，一天刷 40 条。
      sl.taskStart = s.taskStartSeconds
      sl.taskDone = sliceTo >= taskEnd

      // 按任务汇总（累加器在 state 里，跨 tick 存活）。任务换了就开新的一条。
      if (!s.settle || s.settle.taskStart !== s.taskStartSeconds) {
        s.settle = newAcc(s.taskKind, s.taskStartSeconds)
      }
      s.settle.hours += sl.gameSeconds / HOUR
      if (sl.spirit) s.settle.spiritSeconds += sl.gameSeconds

      // ⚠ 汇总的是**实际生效的**增减（夹过上下限之后的），不是原始量 ——
      //   否则「睡觉 9.3 小时」会报出「体力 +335」，而体力上限只有 145。
      const stamBefore = stam
      stam = clamp(stam + sl.staminaDelta, 0, staminaMax)
      s.settle.staminaDelta += stam - stamBefore
      sl.staminaAfter = stam

      // 百艺精力：**每个艺每天只在第一片扣一次**（不是每轮、也不是每片）
      if (sl.focusOnceKey) {
        if (!s.artsFocusSpent) s.artsFocusSpent = {}
        if (!s.artsFocusSpent[sl.focusOnceKey]) {
          sl.focusDelta = -(TUNING.arts.focusPerDay[sl.focusOnceKey] || 0) * (1 - artFocusSave)
          s.artsFocusSpent[sl.focusOnceKey] = true
        }
      }

      // 精力：练功回、睡觉回、百艺扣，**上限固定 100**
      const focusBefore = s.focus
      s.focus = clamp(s.focus + sl.focusDelta, 0, TUNING.focusMax)
      s.settle.focusDelta += s.focus - focusBefore

      if (sl.spirit) s.counters.spiritHours += sl.gameSeconds / HOUR
      slices.push(sl)
      cursor = sliceTo
    }

    if (cursor >= taskEnd) {
      const before = s.taskStartSeconds
      // 数「完成了多少轮」——按**任务收尾**计，不按切片计（切片会被 tick 切碎）
      if (s.taskKind === 'practice') s.counters.practice += 1
      else if (s.taskKind === 'body') s.counters.body += 1
      else if (isArtKind(s.taskKind)) s.counters[s.taskKind] = (s.counters[s.taskKind] || 0) + 1
      // 任务收尾 → 把这一条的汇总推出去（**必须在 advancePhase 之前**，
      // 它会把 taskStartSeconds 换成下一个任务）
      if (s.settle && s.settle.taskStart === s.taskStartSeconds) {
        completions.push(s.settle)
        s.settle = null
      }
      advancePhase(s, cursor, stam, ctx, pending)
      // 防死循环：任何 transition 都必须让时间前进
      if (s.taskStartSeconds < cursor) s.taskStartSeconds = cursor
      if (s.taskStartSeconds === before && s.taskDurationSeconds <= 0) s.taskDurationSeconds = 1
    }
  }

  s.lastSeconds = to
  return { state: s, slices, pending, completions }
}

// ---------- 视图（纯展示，给 UI 用） ----------

const PHASE_LABELS = {
  patrol: '巡视乡间',
  idle: '候工',
  loop: '小循环',
  evening: '妻妾互动',
  sleep: '睡觉'
}

export const phaseLabel = phase => PHASE_LABELS[phase] || phase

const TASK_LABELS = {
  practice: '练功',
  body: '炼体',
  ...ART_LABELS,
  patrol: '巡视乡间',
  idle: '候工',
  evening: '妻妾互动',
  sleep: '睡觉'
}

/** 当前任务卡：名称 + 进度 + 剩余 */
export const currentTaskView = (state, nowSeconds) => {
  if (!state) return null
  const t = num(nowSeconds)
  const end = state.taskStartSeconds + state.taskDurationSeconds
  const pct = clamp((t - state.taskStartSeconds) / state.taskDurationSeconds, 0, 1)
  const showRound = state.phase === 'loop' && (state.taskKind === 'practice' || isArtKind(state.taskKind))
  const baseLabel = TASK_LABELS[state.taskKind] || state.taskKind
  // 睡觉不是瞬间跳过了：它按「约一轮炼器」的现实时长加速走完，标签写明
  const label =
    state.taskKind === 'sleep'
      ? `${baseLabel}（加速中）`
      : showRound
        ? `${baseLabel}（第 ${state.loopIndex + 1} 轮）`
        : baseLabel
  return {
    kind: state.taskKind,
    phase: state.phase,
    label,
    progressPct: Math.round(pct * 100),
    remainingSeconds: Math.max(end - t, 0),
    /** 本轮总时长 —— 任务卡写「剩余 11 分钟（本轮 1 小时）」，读档接手中途也不会像坏掉（P51 #9） */
    totalSeconds: state.taskDurationSeconds,
    endSeconds: end
  }
}

/**
 * 今天**实际**巡视几小时。
 *
 * 按 `patrolEndSeconds` 快照算，不看偏好 —— 中途把滑杆拖到 5 小时，
 * 今天已经跑过的 2 小时不该被显示成「巡视 5 小时（进行中）」（P51 #9 的显示面）。
 */
export const patrolHoursOfDay = state => {
  if (!state) return TUNING.patrol.defaultHours
  const start = num(state.dayStartSeconds)
  const end = num(state.patrolEndSeconds, start + num(state.patrolHours, TUNING.patrol.defaultHours) * HOUR)
  return Math.max((end - start) / HOUR, TUNING.patrol.minHours)
}

/**
 * 今日安排清单（设计 §七 的 ✅🔄⬜）。
 *
 * ⚠ **巡视乡间不直接产资源**（B3 起）：它给封地建设 / 征收 / 产出三条进度条加速，
 *   且**只有巡视那几小时 ×2**（P53 #2，日结按 `(24+S)/24` 折算），资源从封地日结入库
 *   （《模块四》§十一）。百艺四个槽位标 `deferred` 只做展示 —— 模块七 还没上线。
 */
export const scheduleView = (state, nowSeconds) => {
  if (!state) return []
  const t = num(nowSeconds)
  const rows = [{ key: 'wake', label: '晨起', status: 'done' }]

  const statusOf = (startSeconds, endSeconds) =>
    t >= endSeconds ? 'done' : t >= startSeconds ? 'doing' : 'todo'

  const patrolEnd = num(
    state.patrolEndSeconds,
    state.dayStartSeconds + state.patrolHours * HOUR
  )
  const patrolHoursToday = patrolHoursOfDay(state)
  rows.push({
    key: 'patrol',
    label: `巡视乡间（${Math.round(patrolHoursToday)} 小时）`,
    status: statusOf(state.dayStartSeconds, patrolEnd),
    note: '封地进度按巡视时长加速'
  })

  const q = buildLoopQueue({ bodyEnabled: state.bodyEnabled, arts: state.arts })
  const offWork = offWorkOf(state.dayStartSeconds)
  // Q8：小循环从巡视结束那一刻开始（06:00 + S），没有候工段
  let cursor = patrolEnd
  let i = 0
  while (cursor < offWork && i < 24) {
    const task = queueTaskAt(q, i)
    const end = Math.min(cursor + taskDurationOf(task), offWork)
    rows.push({
      key: `loop-${i}`,
      label: `${TASK_LABELS[task]}（第 ${i + 1} 轮）`,
      status: i < state.loopIndex ? 'done' : statusOf(cursor, end)
    })
    cursor = end
    i += 1
  }

  // ⚠ 百艺不再有独立的占位行：已勾选的百艺已经作为循环任务出现在上面，
  //   再放一行「待模块七」会和真实的炼器轮次重复（P12.4）。
  // ⚠ 妻妾互动的结束不是「次日 06:00」，而是**进入睡觉那一刻**。
  //   旧写法用 `statusOf(offWork, nextWake)` 会把整段睡眠都算成「互动进行中」——
  //   睡觉时「妻妾互动」和「睡觉」两行同时显示循环图标（2026-10-18 用户报）。
  const eveningStatus =
    state.phase === 'sleep'
      ? 'done'
      : state.phase === 'evening'
        ? 'doing'
        : t >= offWork
          ? 'doing'
          : 'todo'
  rows.push({ key: 'evening', label: '妻妾互动', status: eveningStatus })
  rows.push({ key: 'sleep', label: '睡觉', status: state.phase === 'sleep' ? 'doing' : 'todo' })
  return rows
}

/** 今日统计 */
export const daySummaryOf = state => {
  const counters = state?.counters || {}
  // B11-a2：四艺都要单独计数，`arts` 是四艺合计（Day 页「今日统计」显示它）
  const arts = ARTS.reduce((sum, art) => sum + (Number(counters[art]) || 0), 0)
  return {
    practice: counters.practice || 0,
    body: counters.body || 0,
    forge: counters.forge || 0,
    alchemy: counters.alchemy || 0,
    talisman: counters.talisman || 0,
    array: counters.array || 0,
    arts,
    interact: counters.interact || 0,
    spiritHours: Math.round((counters.spiritHours || 0) * 100) / 100
  }
}

// ---------- 玩家介入（都是 (state, x) → 新 state） ----------

/**
 * 调整巡视时长。
 *
 * 语义（《日常循环》§四）：
 *   · **今天还在巡视里** → 立刻按新时长把巡视结束时刻重锚到「06:00 + h 小时」
 *     （缩短到已经过去的时刻 → 巡视马上结束，下一 tick 直接进小循环）；
 *   · **今天已经跑完巡视**（小循环/晚间/睡觉）→ 只改明天，今日安排里的
 *     「巡视乡间（N 小时）」保持**实际跑过的**小时数。
 *
 * ⚠ 2026-10-26（P51 #9）：结束时刻必须从**当日 06:00** 起算。
 *   旧写法 `taskDurationSeconds = h * HOUR` 是相对 `taskStartSeconds` 的，
 *   而读档接手中途巡视时 taskStart 是**接手时刻**（例 07:30）——
 *   于是拖到 1 小时反而把巡视拖到 08:30，小循环跟着晚了半小时才开工，
 *   与「今日安排」写的 08:00 对不上。
 */
export const setPatrolHours = (state, hours) => {
  const h = clamp(Math.round(num(hours, TUNING.patrol.defaultHours)), TUNING.patrol.minHours, TUNING.patrol.maxHours)
  const s = cloneState(state)
  s.patrolHours = h
  if (s.phase === 'patrol') {
    const end = num(s.dayStartSeconds) + h * HOUR
    s.patrolEndSeconds = end
    // 结束时刻已经过去 → 留 1 秒占位，下一 tick 由 advancePhase 直接进小循环
    s.taskDurationSeconds = Math.max(end - num(s.taskStartSeconds), 1)
  }
  return s
}

/** 勾选 / 取消炼体。**当天即生效**（下一个小循环任务重算队列） */
export const setBodyEnabled = (state, enabled) => {
  const s = cloneState(state)
  s.bodyEnabled = !!enabled
  if (s.phase === 'loop') {
    const q = buildLoopQueue({ bodyEnabled: s.bodyEnabled, arts: s.arts })
    s.queue = q
    // 队列变了，当前任务的**剩余**时长按新队列重算（已跑过的部分不退）
    const next = queueTaskAt(q, s.loopIndex)
    const elapsed = Math.max(num(s.lastSeconds) - s.taskStartSeconds, 0)
    s.taskKind = next
    s.taskStartSeconds = num(s.lastSeconds) - Math.min(elapsed, taskDurationOf(next))
    s.taskDurationSeconds = taskDurationOf(next)
  }
  return s
}

/**
 * 勾选 / 取消某个百艺。**当天即生效**，重锚逻辑与 setBodyEnabled 相同。
 * `arts` 传的是已勾选列表（例如 `['forge']`）。
 */
export const setArtsSelected = (state, arts = []) => {
  const s = cloneState(state)
  s.arts = (arts || []).filter(isArtKind)
  if (s.phase === 'loop') {
    const q = buildLoopQueue({ bodyEnabled: s.bodyEnabled, arts: s.arts })
    s.queue = q
    const next = queueTaskAt(q, s.loopIndex)
    const elapsed = Math.max(num(s.lastSeconds) - s.taskStartSeconds, 0)
    s.taskKind = next
    s.taskStartSeconds = num(s.lastSeconds) - Math.min(elapsed, taskDurationOf(next))
    s.taskDurationSeconds = taskDurationOf(next)
  }
  return s
}

/**
 * 提前收工 —— 做完当前任务就下班，今晚也不互动，直接睡（换更多睡眠）。
 * 2026-12-03 起的唯一入口：原「打断循环」+「今晚不互动」两个按钮合并成一个。
 * 两个标记各自的下游不变：`endedByPlayer` 让本轮做完就进夜间
 * （设计 §八「正在执行的任务必须完成才下班」）；`stopInteracting` 让
 * `enterEvening` 把互动次数算成 0。**只有在本轮收工之前点才生效** ——
 * 晚间互动在进 `evening` 那一刻就结算了，之后再点只影响不了今夜。
 */
export const requestFinishEarly = state => ({
  ...cloneState(state),
  endedByPlayer: true,
  stopInteracting: true
})
