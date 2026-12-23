// 金丹周引擎 · store 侧（B17-b W2b，2026-12-23）
//
// 真源：《日常循环》§十六（金丹后周结算）· 拆单 `design/new/B17-b金丹周引擎-施工拆单-2026-12-23.md`
// 纯函数在 `plugins/weekLoop.js`；这里只做「一周一次事务」的编排与落盘：
//   ① 封地 7 天（块末一次入包）→ ② 内宅 7 天 → ③ 百艺每艺一次周批结 + 反哺（周封顶 21h）
//   → ④ 炼体一次配平 N 轮吸收 → ⑤ 药浴池（建成时）→ ⑥ 修炼（灵力 → 打坐）
//   → ⑦ 晚间留宿（每周 3 次、每次全员）→ ⑧ 记周键 + 落盘一次。
//
// ⚠ 本模块**尚未接运行时**：W3 才把时钟的跨周边界路由到这里（`clock.js` 的 onDay 分支）；
//   在那之前只在断言里直接调 `advanceWeekLoop`。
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
  weekIndexOf,
  weekStartOf
} from '../../plugins/weekLoop.js'
// 互动闸门的体力消耗（`energy >= picked × perInteraction`）只有一份真源
import { TUNING as COURT_TUNING } from '../../plugins/innerCourt.js'

const DAY_SECONDS = WEEK_SECONDS / WEEK_DAYS
/** 周内安排晚间留宿用的时刻：每天 18:00（与日循环晚间同一段） */
const EVENING_OFFSET_SECONDS = 18 * HOUR_SECONDS
const ENERGY_PER_INTERACTION = Number(COURT_TUNING?.energy?.perInteraction) || 0

export const state = () => ({
  weekLoop: {
    version: 1,
    /** 最近一次已结算的周（1 起；0 = 还没结算过）—— 幂等防重 */
    lastSettledWeek: 0,
    /** 周计划（轮）：百艺 0~224（默认 28 = 21h）· 炼体 0~168（默认 35 = 35h） */
    plan: { ...DEFAULT_WEEK_PLAN }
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
   * **结算一个游戏周**（同一周只结算一次，幂等）。
   *
   * @param weekEndSeconds 该周的**周末秒**（下一周首秒；半开区间 `[start, end)` 的右端）
   * @param opts.plan 可选覆盖本次计划（不传用 state 的 `weekLoop.plan`）
   * @param opts.offline 离线重放口径（静默诞生 / `countTime:false`）；在线传 false
   * @returns 周结算结果摘要（周号 / 各模块产出）
   */
  advanceWeekLoop(weekEndSeconds = this.clockGameTime, { plan = null, offline = false } = {}) {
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
    this.advanceEstateBlock?.({ from: start, days: WEEK_DAYS })

    // ② 内宅：7 天（繁育按块末、寿终按块内天数；`fromSeconds` 给准确块起点）
    this.advanceInnerCourtDay?.(end - 1, { days: WEEK_DAYS, fromSeconds: start, silent: offline })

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

    // ⑧ 游标 + 落盘（一周一次）
    this.weekLoop = {
      ...saved,
      version: 1,
      plan: saved.plan || planNow,
      lastSettledWeek: week
    }
    this.clockGameTime = end
    this.saveData()
    return out
  }
}
