// 金丹周引擎 · store 侧（B17-b W2b，2026-12-23）
//
// 真源：《日常循环》§十六（金丹后周结算）· 拆单 `design/new/B17-b金丹周引擎-施工拆单-2026-12-23.md`
// 纯函数在 `plugins/weekLoop.js`；这里只做「一周一次事务」的编排与落盘：
//   ① 封地 7 天（块末一次入包）→ ② 内宅 7 天 → ③ 百艺每艺一次周批结 + 反哺（周封顶 21h）
//   → ④ 炼体一次配平 N 轮吸收 → ⑤ 药浴池（建成时）→ ⑥ 修炼（灵力 → 打坐）
//   → ⑦ 晚间留宿（每周 3 次、每次全员）→ ⑧ 记周键 + 落盘一次。
//
// ⚠ 运行时接线（W3）：`clock.js` 的 tick 钩子在金丹档调 `advanceWeekClock`（本模块），
//   `day` / `hour` 钩子在金丹档不再推进内宅 / 封地 / 留宿；练气 / 筑基路径原样不动。
// ⚠ 模块内不 import { usePlayerStore }（循环依赖）—— 跨模块一律走 `this.xxx`。
import {
  ART_ROUND_SECONDS,
  DEFAULT_WEEK_PLAN,
  HOUR_SECONDS,
  WEEK_DAYS,
  WEEK_SECONDS,
  artRoundsByArtOf,
  cultivationSecondsOf,
  interactPerWeekOf,
  normalizeWeekPlan,
  planPercentsOf,
  weekIndexOf,
  weekPlanSummaryOf,
  weekStartOf
} from '../../plugins/weekLoop.js'
import { MODES } from '../../plugins/idleMode.js'

const DAY_SECONDS = WEEK_SECONDS / WEEK_DAYS
/** 周内安排晚间留宿用的时刻：每天 18:00（与日循环晚间同一段） */
const EVENING_OFFSET_SECONDS = 18 * HOUR_SECONDS
/**
 * 单次 `advanceWeekClock` 最多补结算的周数。
 * 168× 下一次 tick（现实 ≤ 5 秒）最多跨 1.25 周；超过这个数说明中间某条路径
 * 漏了对齐游标（离线重放 / 读档 / 秘境跳时），此时**不追溯补算**、直接对齐到当前周，
 * 避免一次 tick 里循环结算几个月把页面卡死。
 */
const MAX_WEEKS_PER_TICK = 3

/**
 * 周结算分片调度（B 性能专项，2026-12-24）。
 *
 * 金丹 168× 下一周 = 4 现实秒，而一周结算（封地 7 天 / 内宅 7 天 / 百艺 / 炼体 /
 * 修炼 / 3 次全员留宿）以前是**一次同步跑完**（真档桌面 ~100~300ms，手机数倍）——
 * 每 4 秒卡一下，点不开、拖不动。
 *
 * 做法：`createWeekJob` 把一周拆成若干**相位**（与同步 `advanceWeekLoop` 共用同一份
 * 相位定义，顺序 / 参数 / 随机调用次序逐位一致）；在线时钟走 `scheduleWeekClock`，
 * 一片内按 8ms 预算连跑，超预算就 `setTimeout(0)` 让出主线程，浏览器的渲染与输入
 * 就能插队。作业本身是模块闭包（不进 state / 存档），游标仍在最后 commit 时推进。
 *
 * ⚠ 半结算期间**绝不落盘**：`persistSnapshot` 发现作业在飞会先调
 *   `finishWeekSettlementSync({ save: false })` 把剩余相位一次跑完再序列化 ——
 *   否则会存下「封地已结、内宅没结、游标没动」的半周，下次读档重复结算。
 *   关页兜底（flushSave → persistSnapshot）走的也是这条路。
 */
const WEEK_SLICE_BUDGET_MS = 8
let weekSliceJob = null
let weekSliceTimer = null
let weekSliceErrorLogged = false

const nowMsOf = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()

/** 下一条该结算的周号；游标异常落后超过上限时对齐当前周并返回 null（同 advanceWeekClock 口径） */
const nextDueWeekOf = (store, latestNow) => {
  const completed = Math.floor(Math.max(Number(latestNow) || 0, 0) / WEEK_SECONDS)
  const saved = store.weekLoop || {}
  const last = Math.max(Math.floor(Number(saved.lastSettledWeek) || 0), 0)
  if (completed - last > MAX_WEEKS_PER_TICK) {
    store.alignWeekLoopCursor?.(latestNow)
    return null
  }
  return last < completed ? last + 1 : null
}

/**
 * 把「一个游戏周的结算」打包成相位表（不立即执行）。
 *
 * 相位顺序与旧 `advanceWeekLoop` 逐条一致：封地 → 内宅 → 每艺 1 次周批 → 反哺 →
 * 炼体 → 药浴池 → 修炼（灵力 + 打坐）→ 每周 3 次全员留宿。`away` 时只有封地 /
 * 内宅 / 药浴池。
 */
const createWeekJob = (store, weekEndSeconds, { plan = null, offline = false, away = false } = {}) => {
  const end = Math.max(Math.floor(Number(weekEndSeconds) || 0), 0)
  const week = weekIndexOf(end - 1)
  const saved = store.weekLoop || {}
  const planNow = normalizeWeekPlan(plan || saved.plan || {})
  const start = weekStartOf(end - 1)
  const out = {
    week,
    settled: true,
    skipped: false,
    away: !!away,
    plan: planNow,
    art: {},
    artCompletions: 0,
    artFeedback: 0,
    bodyAbsorbed: 0,
    bodyGained: 0,
    cultivationSeconds: 0,
    cultivation: 0,
    spirit: 0,
    eveningTimes: 0,
    eveningInteractions: 0
  }
  // 相位执行前统一把时钟钉在本周末秒前一秒（内宅周报周键 / 百艺周键按它取）
  const atWeek = fn => () => {
    store.clockGameTime = end - 1
    fn()
  }
  let cultivationSeconds = 0
  const artHours = {}
  const phases = [
    // ① 封地：7 天一块（巡视 S=0）
    atWeek(() => {
      store.advanceEstateBlock?.({ from: start, days: WEEK_DAYS, patrolHours: 0 })
    }),
    // ② 内宅：7 天（繁育按块末、寿终按块内天数；fromSeconds 给准确块起点）
    atWeek(() => {
      store.advanceInnerCourtDay?.(end - 1, { days: WEEK_DAYS, fromSeconds: start, silent: offline })
    })
  ]
  if (!away) {
    const selected = Array.isArray(store.arts?.selected) ? store.arts.selected : []
    const roundsByArt = artRoundsByArtOf(planNow, selected)
    const allocatedArtRounds = Object.values(roundsByArt).reduce(
      (sum, n) => sum + (Number(n) || 0),
      0
    )
    cultivationSeconds = cultivationSecondsOf({
      artRounds: allocatedArtRounds,
      bodyRounds: planNow.bodyRounds
    })
    // ③ 百艺：每艺 1 次周批（各自一个相位，让出主线程）
    for (const [art, rounds] of Object.entries(roundsByArt)) {
      phases.push(
        atWeek(() => {
          const res = store.settleArtWeek(art, { rounds })
          out.art[art] = res
          const toCultivation = Math.max(0, Number(res.roundsToCultivation) || 0)
          const usedRounds = Math.max(rounds - toCultivation, 0)
          out.artCompletions += Number(res.completions) || 0
          cultivationSeconds += toCultivation * ART_ROUND_SECONDS
          if (usedRounds > 0) artHours[art] = (usedRounds * ART_ROUND_SECONDS) / HOUR_SECONDS
        })
      )
    }
    // 反哺按「实际做的轮次」折算工时（全部艺做完后再发）
    phases.push(
      atWeek(() => {
        for (const [art, hours] of Object.entries(artHours)) {
          out.artFeedback += store.grantArtFeedbackWeek(art, hours, { week }) || 0
        }
      })
    )
    // ④ 炼体：一周一次配平 + bodyRounds 轮吸收
    phases.push(
      atWeek(() => {
        const body = store.settleBodyWeek?.(planNow.bodyRounds, { offline }) || null
        out.bodyAbsorbed = Number(body?.absorbedCount) || 0
        out.bodyGained = Number(body?.gained) || 0
      })
    )
    // ⑤ 药浴池（建成时）：推完这一周的整小时转换
    phases.push(
      atWeek(() => {
        store.settleBathPool?.(end)
      })
    )
    // ⑥ 修炼：剩余工时产灵力 → 打坐换修为
    phases.push(
      atWeek(() => {
        out.cultivationSeconds = cultivationSeconds
        out.spirit = store.gainSpirit(cultivationSeconds) || 0
        const md = store.meditateInSlice(cultivationSeconds, { offline })
        out.cultivation = Number(md?.gained) || 0
      })
    )
    // ⑦ 晚间留宿：每周 3 次全员、分到不同的游戏天（每次一个相位）
    const quota = interactPerWeekOf({ p10Unlocked: false })
    for (let i = 0; i < quota; i += 1) {
      phases.push(() => {
        store.clockGameTime = start + i * DAY_SECONDS + EVENING_OFFSET_SECONDS
        const wifeIds = (store.availableWives || []).map(w => w.id)
        if (!wifeIds.length) return
        const res = store.interactEvening(wifeIds, {
          auto: true,
          silent: offline,
          ignoreStamina: true
        })
        if (res?.success) {
          out.eveningTimes += 1
          out.eveningInteractions += (res.results || []).length
        }
      })
    }
  } else {
    // 不在镇守：药浴池（设施）照转，其余主角活动全停
    phases.push(
      atWeek(() => {
        store.settleBathPool?.(end)
      })
    )
  }
  // ⑧ 收尾：周报摘要 + 游标 + 时钟（+ 落盘，分片兜底时传 save:false 交给外层写盘）
  const commit = ({ save = true } = {}) => {
    const report = {
      week,
      away: !!away,
      plan: planNow,
      art: Object.fromEntries(
        Object.entries(out.art).map(([art, res]) => [
          art,
          {
            completions: Number(res?.completions) || 0,
            roundsToCultivation: Number(res?.roundsToCultivation) || 0,
            blocked: res?.blocked || null
          }
        ])
      ),
      artCompletions: out.artCompletions,
      artFeedback: out.artFeedback,
      bodyAbsorbed: out.bodyAbsorbed,
      bodyGained: out.bodyGained,
      cultivationSeconds: out.cultivationSeconds,
      cultivation: out.cultivation,
      spirit: out.spirit,
      eveningTimes: out.eveningTimes,
      eveningInteractions: out.eveningInteractions
    }
    const latest = store.weekLoop || {}
    store.weekLoop = {
      ...latest,
      version: 1,
      plan: latest.plan || planNow,
      lastSettledWeek: week,
      report
    }
    store.clockGameTime = end
    if (save) store.saveData()
  }
  return { week, end, start, out, phases, commit }
}

/** 作业收尾（成功 / 失败共用：清定时器、还原时钟、resolve done） */
const settleWeekSliceJob = (job, error = null) => {
  if (weekSliceTimer !== null) {
    clearTimeout(weekSliceTimer)
    weekSliceTimer = null
  }
  if (weekSliceJob === job) weekSliceJob = null
  try {
    job.store.clockGameTime = Math.max(Number(job.latestNow) || 0, 0)
  } catch {
    /* 影子 / 已销毁的 store：忽略 */
  }
  if (error) {
    if (!weekSliceErrorLogged) {
      weekSliceErrorLogged = true
      console.error('[clock] 金丹周引擎分片结算失败：本周未结算，下一 tick 重试', error)
    }
  } else {
    weekSliceErrorLogged = false
  }
  job.resolve({
    settled: job.weeks.length,
    weeks: job.weeks.slice(),
    failed: !!error,
    ...(error ? { error } : {})
  })
}

const scheduleWeekSlice = job => {
  weekSliceTimer = setTimeout(() => {
    weekSliceTimer = null
    runWeekSlice(job)
  }, 0)
}

/** 跑一片：每相位后看预算，超 8ms 就让出主线程（下一片由 setTimeout(0) 接着跑） */
const runWeekSlice = job => {
  if (weekSliceJob !== job) return
  const store = job.store
  const startedAt = nowMsOf()
  try {
    for (;;) {
      if (!job.weekJob) {
        const nextWeek = nextDueWeekOf(store, job.latestNow)
        if (nextWeek === null) {
          settleWeekSliceJob(job)
          return
        }
        job.weekJob = createWeekJob(store, nextWeek * WEEK_SECONDS, { away: job.away })
        job.phaseIndex = 0
      }
      const wj = job.weekJob
      if (job.phaseIndex < wj.phases.length) {
        wj.phases[job.phaseIndex]()
        job.phaseIndex += 1
        // 让出期间把可见时钟还原到当前时刻（不把「周末前一秒」留给界面）
        store.clockGameTime = Math.max(Number(job.latestNow) || 0, 0)
        if (nowMsOf() - startedAt >= WEEK_SLICE_BUDGET_MS) {
          scheduleWeekSlice(job)
          return
        }
        continue
      }
      wj.commit({ save: true })
      job.weeks.push(wj.week)
      job.weekJob = null
      job.phaseIndex = 0
      store.clockGameTime = Math.max(Number(job.latestNow) || 0, 0)
      if (nowMsOf() - startedAt >= WEEK_SLICE_BUDGET_MS) {
        scheduleWeekSlice(job)
        return
      }
    }
  } catch (error) {
    settleWeekSliceJob(job, error)
  }
}

export const state = () => ({
  weekLoop: {
    version: 1,
    /** 最近一次已结算的周（1 起；0 = 还没结算过）—— 幂等防重 */
    lastSettledWeek: 0,
    /** 周计划（轮）：百艺 0~224（默认 28 = 21h）· 炼体 0~168（默认 35 = 35h） */
    plan: { ...DEFAULT_WEEK_PLAN },
    /** 最近一次周结算摘要（W4 周报用；只留最近 1 周，null = 还没结算过） */
    report: null
  }
})

export const getters = {
  /** 当前周计划（夹过范围与 168h 预算，缺字段补默认） */
  weekPlan() {
    return normalizeWeekPlan(this.weekLoop?.plan || {})
  },
  /** 当前时钟所在周（1 起，与内宅周报同一把尺子） */
  currentWeek() {
    return weekIndexOf(this.clockGameTime)
  },
  /** 最近一次周结算摘要（UI 周报；未结算 = null） */
  weekReport() {
    return this.weekLoop?.report || null
  },
  /** 周计划百分比显示值（W4 方案 A：轮 → 三项百分比，合计恒 100） */
  weekPlanPercents() {
    return planPercentsOf(this.weekPlan)
  },
  /** 周计划小时摘要（三项合计恒 168h） */
  weekPlanSummary() {
    return weekPlanSummaryOf(this.weekPlan)
  },
  /** 当前周进度（0~100，按周首到周末线性） */
  weekProgressPct() {
    const now = Math.max(Number(this.clockGameTime) || 0, 0)
    const start = weekStartOf(now)
    return Math.max(0, Math.min(100, ((now - start) / WEEK_SECONDS) * 100))
  }
}

export const actions = {
  /** 改周计划（W4 的滑杆写这里）：写回 state + 标脏；返回规范化后的计划 */
  setWeekPlan(patch = {}) {
    const current = normalizeWeekPlan(this.weekLoop?.plan || {})
    const next = normalizeWeekPlan({ ...current, ...(patch || {}) })
    this.weekLoop = { ...(this.weekLoop || {}), version: 1, plan: next }
    this.saveData()
    return next
  },

  /**
   * 把周游标对齐到「已经过去的周」（**不追溯补算**）—— 进金丹 / 离线归来用。
   *
   * 游标取 `weekIndexOf(now − 1)`：即「刚过去那一秒属于哪一周」。效果：
   *   · 周中（now 落在第 k 周中段）⇒ 游标 = k：**当前这半周直接跳过**，下周起正常结算。
   *     （这些天已被旧路径处理过：筑基逐日 dayLoop / 离线块结算 / 老档读档，
   *      再让周引擎整周结算一次就是双算。）
   *   · 恰好落在周首（now = k × WEEK）⇒ 游标 = k − 1：刚走完的那一周已处理过，下周起正常。
   *
   * ⚠ 读档不调它（周引擎自己还没结算当前周，游标保持存档值，周末照常整周结算）；
   *   迁移走纯函数 `normalizeWeekLoopState`（按设计取「当前周 − 1」）。
   *
   * @returns {boolean} 是否真的改了游标（调用方据此决定要不要落盘）
   */
  alignWeekLoopCursor(nowSeconds = this.clockGameTime) {
    const now = Math.max(Number(nowSeconds) || 0, 0)
    const target = now > 0 ? weekIndexOf(now - 1) : 0
    const saved = this.weekLoop || {}
    const last = Math.max(Math.floor(Number(saved.lastSettledWeek) || 0), 0)
    if (last >= target) return false
    this.weekLoop = {
      ...saved,
      version: 1,
      plan: saved.plan || { ...DEFAULT_WEEK_PLAN },
      lastSettledWeek: target
    }
    return true
  },

  /**
   * **金丹时钟路由的周结算入口**（clock.js 的 tick 钩子每 tick 调一次）。
   *
   * 只做两件事：① 把已走完的周逐周交给 `advanceWeekLoop`（幂等，同周不会重复结）；
   * ② 把 `clockGameTime` 还原成本次 tick 的当前时间（`advanceWeekLoop` 内部会临时
   *    把时钟拨到周内各时刻去算内宅周报 / 晚间留宿）。
   *
   * @param nowSeconds 本 tick 结束时的游戏秒（= clockState.currentTime）
   * @returns {{now:number, settled:number, weeks:number[]}}
   */
  advanceWeekClock(nowSeconds = this.clockGameTime) {
    const now = Math.max(Number(nowSeconds) || 0, 0)
    const completed = Math.floor(now / WEEK_SECONDS)
    const saved = this.weekLoop || {}
    let last = Math.max(Math.floor(Number(saved.lastSettledWeek) || 0), 0)
    // 兜底：游标落后超过一整个 tick 能跨越的量 ⇒ 说明中间漏了对齐，不追溯补算
    if (completed - last > MAX_WEEKS_PER_TICK) {
      this.alignWeekLoopCursor(now)
      last = Math.max(Math.floor(Number(this.weekLoop?.lastSettledWeek) || 0), 0)
    }
    const weeks = []
    const away = (this.idleMode || MODES.GARRISON) !== MODES.GARRISON
    for (let w = last + 1; w <= completed; w += 1) {
      const res = this.advanceWeekLoop(w * WEEK_SECONDS, { away })
      if (res?.settled) weeks.push(w)
    }
    this.clockGameTime = now
    return { now, settled: weeks.length, weeks }
  },

  /**
   * **金丹时钟路由的分片入口**（B 性能专项，2026-12-24）。
   *
   * 语义与 `advanceWeekClock` 相同（把已走完的周逐周结算、时钟还原到 now），
   * 区别只在执行方式：一周拆成若干相位，按 8ms 预算跨宏任务跑（见文件头
   * 「周结算分片调度」）。同一时刻只允许一个作业在飞；作业期间再来一次 tick
   * 只更新 `latestNow`，不重复起第二个作业（新跨过的周由同一作业接着补结）。
   *
   * @returns {{now:number, queued:number, done:Promise<{settled:number, weeks:number[], failed:boolean}>}}
   */
  scheduleWeekClock(nowSeconds = this.clockGameTime) {
    const now = Math.max(Number(nowSeconds) || 0, 0)
    if (weekSliceJob) {
      weekSliceJob.latestNow = Math.max(weekSliceJob.latestNow, now)
      this.clockGameTime = now
      return {
        now,
        queued: weekSliceJob.weeks.length + (weekSliceJob.weekJob ? 1 : 0),
        done: weekSliceJob.done
      }
    }
    this.clockGameTime = now
    const firstWeek = nextDueWeekOf(this, now)
    if (firstWeek === null) {
      return {
        now,
        queued: 0,
        done: Promise.resolve({ settled: 0, weeks: [], failed: false })
      }
    }
    let resolveDone
    const done = new Promise(resolve => {
      resolveDone = resolve
    })
    const job = {
      store: this,
      latestNow: now,
      away: (this.idleMode || MODES.GARRISON) !== MODES.GARRISON,
      weekJob: null,
      phaseIndex: 0,
      weeks: [],
      done,
      resolve: resolveDone
    }
    weekSliceJob = job
    // 先在同一次 tick 内跑掉前面几个相位（≤ 8ms），剩下的交给 setTimeout(0)
    runWeekSlice(job)
    return { now, queued: 1, done }
  },

  /** 是否有分片周结算正在进行（persistSnapshot / 断言用） */
  isWeekSettlementInFlight() {
    return !!weekSliceJob
  },

  /**
   * 立刻把还没跑完的分片相位全部同步跑完（**落盘 / 关页兜底专用**）。
   *
   * `persistSnapshot` 在序列化前调它（`save:false`，外层会统一写盘）：
   * 这样磁盘上永远只有「整周都没结」或「整周都结完」的快照，不会出现半周。
   *
   * @returns {boolean} 是否真的收掉了一个在飞作业
   */
  finishWeekSettlementSync({ save = true } = {}) {
    const job = weekSliceJob
    if (!job) return false
    if (weekSliceTimer !== null) {
      clearTimeout(weekSliceTimer)
      weekSliceTimer = null
    }
    const store = job.store
    try {
      for (;;) {
        if (!job.weekJob) {
          const nextWeek = nextDueWeekOf(store, job.latestNow)
          if (nextWeek === null) break
          job.weekJob = createWeekJob(store, nextWeek * WEEK_SECONDS, { away: job.away })
          job.phaseIndex = 0
        }
        const wj = job.weekJob
        while (job.phaseIndex < wj.phases.length) {
          wj.phases[job.phaseIndex]()
          job.phaseIndex += 1
        }
        wj.commit({ save })
        job.weeks.push(wj.week)
        job.weekJob = null
        job.phaseIndex = 0
      }
    } catch (error) {
      settleWeekSliceJob(job, error)
      return false
    }
    settleWeekSliceJob(job)
    return true
  },

  /** 丢弃在飞的分片作业（读档 / 导入重置前调；不推进游标、不回滚已跑的相位） */
  cancelWeekSettlement() {
    const job = weekSliceJob
    if (!job) return false
    if (weekSliceTimer !== null) {
      clearTimeout(weekSliceTimer)
      weekSliceTimer = null
    }
    weekSliceJob = null
    if (!Array.isArray(job.weeks)) job.weeks = []
    job.resolve({
      settled: job.weeks.length,
      weeks: job.weeks.slice(),
      failed: false,
      cancelled: true
    })
    return true
  },

  /**
   * **结算一个游戏周**（同一周只结算一次，幂等）。
   *
   * @param weekEndSeconds 该周的**周末秒**（下一周首秒；半开区间 `[start, end)` 的右端）
   * @param opts.plan 可选覆盖本次计划（不传用 state 的 `weekLoop.plan`）
   * @param opts.offline 离线重放口径（静默诞生 / `countTime:false`）；在线传 false
   * @param opts.away 桂冈不在镇守（探索 / 秘境）：按《三大挂机》§1.1 ——
   *   主角的练功 / 炼体 / 百艺 / 晚间互动全部停止，只结封地 + 内宅 + 药浴池；
   *   周游标照常前进（这一周不补算）。
   * @returns 周结算结果摘要（周号 / 各模块产出）
   */
  advanceWeekLoop(weekEndSeconds = this.clockGameTime, { plan = null, offline = false, away = false } = {}) {
    const end = Math.max(Math.floor(Number(weekEndSeconds) || 0), 0)
    // 第 1 周是 [0, 604800)：end < 一整周 ⇒ 还没有可结算的完整周
    if (end < WEEK_SECONDS) {
      return { week: weekIndexOf(Math.max(end - 1, 0)), settled: false, skipped: false, reason: 'incomplete' }
    }
    const week = weekIndexOf(end - 1)
    const saved = this.weekLoop || {}
    if ((Number(saved.lastSettledWeek) || 0) >= week) {
      return { week, settled: false, skipped: true, reason: 'already-settled' }
    }
    // 相位定义与分片路径（scheduleWeekClock）共用同一份 `createWeekJob`：
    //   顺序 / 参数 / 随机调用次序逐位一致，同步执行完所有相位后 commit。
    const job = createWeekJob(this, end, { plan, offline, away })
    for (const phase of job.phases) phase()
    job.commit({ save: true })
    return job.out
  }
}
