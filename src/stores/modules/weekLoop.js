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
// 互动闸门的体力消耗（`energy >= picked × perInteraction`）只有一份真源
import { TUNING as COURT_TUNING } from '../../plugins/innerCourt.js'
import { MODES } from '../../plugins/idleMode.js'

const DAY_SECONDS = WEEK_SECONDS / WEEK_DAYS
/** 周内安排晚间留宿用的时刻：每天 18:00（与日循环晚间同一段） */
const EVENING_OFFSET_SECONDS = 18 * HOUR_SECONDS
const ENERGY_PER_INTERACTION = Number(COURT_TUNING?.energy?.perInteraction) || 0
/**
 * 单次 `advanceWeekClock` 最多补结算的周数。
 * 168× 下一次 tick（现实 ≤ 5 秒）最多跨 1.25 周；超过这个数说明中间某条路径
 * 漏了对齐游标（离线重放 / 读档 / 秘境跳时），此时**不追溯补算**、直接对齐到当前周，
 * 避免一次 tick 里循环结算几个月把页面卡死。
 */
const MAX_WEEKS_PER_TICK = 3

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

    // 周内时钟统一落在本周内（末秒）—— 内宅日结 / 周报按它取周键，不能落到下一周
    this.clockGameTime = end - 1

    // ① 封地：7 天一次块结算（块内成品按配方累计，块末 `flushAutoArtOutputs` 一次入包）
    //    金丹砍掉巡视（S = 0）：显式传 0，不让旧 dayLoop 快照里的巡视时长漏进来
    this.advanceEstateBlock?.({ from: start, days: WEEK_DAYS, patrolHours: 0 })

    // ② 内宅：7 天（繁育按块末、寿终按块内天数；`fromSeconds` 给准确块起点）
    this.advanceInnerCourtDay?.(end - 1, { days: WEEK_DAYS, fromSeconds: start, silent: offline })

    // ③~④ 百艺 / 炼体：桂冈不在镇守时（探索 / 秘境）全部停止（《三大挂机》§1.1）
    if (!away) {
      // ③ 百艺：每艺每周 1 次 `settleArtWeek`（一次配平一次扣料、产物按堆叠键聚合入包）
      //    断料 / 熟练度不足没做的轮次自动回修炼（拍板：时间不浪费）；
      //    反哺按「实际做的轮次」折算工时 —— 回修炼的那部分已按修炼给修为，不再吃反哺，
      //    同一小时不领两份。
      const selected = Array.isArray(this.arts?.selected) ? this.arts.selected : []
      const roundsByArt = artRoundsByArtOf(planNow, selected)
      // 修炼工时按**实际分出去**的百艺轮数算（一艺都没勾时，计划里的百艺轮不占工时，全归修炼）
      const allocatedArtRounds = Object.values(roundsByArt).reduce(
        (sum, n) => sum + (Number(n) || 0),
        0
      )
      let cultivationSeconds = cultivationSecondsOf({
        artRounds: allocatedArtRounds,
        bodyRounds: planNow.bodyRounds
      })
      const artHours = {}
      for (const [art, rounds] of Object.entries(roundsByArt)) {
        const res = this.settleArtWeek(art, { rounds })
        out.art[art] = res
        const toCultivation = Math.max(0, Number(res.roundsToCultivation) || 0)
        const usedRounds = Math.max(rounds - toCultivation, 0)
        out.artCompletions += Number(res.completions) || 0
        cultivationSeconds += toCultivation * ART_ROUND_SECONDS
        if (usedRounds > 0) artHours[art] = (usedRounds * ART_ROUND_SECONDS) / HOUR_SECONDS
      }
      for (const [art, hours] of Object.entries(artHours)) {
        out.artFeedback += this.grantArtFeedbackWeek(art, hours, { week }) || 0
      }

      // ④ 炼体：一周一次配平 + `bodyRounds` 轮吸收（`settleBodyWeek`）
      const body = this.settleBodyWeek?.(planNow.bodyRounds, { offline }) || null
      out.bodyAbsorbed = Number(body?.absorbedCount) || 0
      out.bodyGained = Number(body?.gained) || 0

      // ⑤ 药浴池（建成时）：推完这一周的整小时转换（幂等，内部按整小时走）
      this.settleBathPool?.(end)

      // ⑥ 修炼：剩余工时产灵力 → 打坐换修为（含灵兽同修 / 兽苑，与日循环练功片同一条路）
      out.cultivationSeconds = cultivationSeconds
      out.spirit = this.gainSpirit(cultivationSeconds) || 0
      const md = this.meditateInSlice(cultivationSeconds, { offline })
      out.cultivation = Number(md?.gained) || 0

      // ⑦ 晚间留宿：每周 3 次（P10 后 4 次）、每次全员；分到不同的游戏天
      //    （`canInteractToday` 每游戏天只认一次）。金丹周引擎不跑体力 / 精力
      //    （《日常循环》§十六）：互动闸门的体力按「临时给足、结束后还原」处理 ——
      //    存档里的体力值一个数都不改。
      const quota = interactPerWeekOf({ p10Unlocked: false })
      if (quota > 0) {
        const savedEnergy = this.energy
        for (let i = 0; i < quota; i += 1) {
          this.clockGameTime = start + i * DAY_SECONDS + EVENING_OFFSET_SECONDS
          const wifeIds = (this.availableWives || []).map(w => w.id)
          if (!wifeIds.length) continue
          const need = wifeIds.length * ENERGY_PER_INTERACTION
          if (Number(this.energy) < need) this.energy = need
          const res = this.interactEvening(wifeIds, { auto: true, silent: offline })
          if (res?.success) {
            out.eveningTimes += 1
            out.eveningInteractions += (res.results || []).length
          }
        }
        this.energy = savedEnergy
      }
    } else {
      // 不在镇守：药浴池（设施）照转，其余主角活动全停
      this.settleBathPool?.(end)
    }

    // ⑧ 游标 + 最近一周摘要（只留精简字段，不带逐条产物/材料明细）+ 落盘（一周一次）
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
    this.weekLoop = {
      ...saved,
      version: 1,
      plan: saved.plan || planNow,
      lastSettledWeek: week,
      report
    }
    this.clockGameTime = end
    this.saveData()
    return out
  }
}
