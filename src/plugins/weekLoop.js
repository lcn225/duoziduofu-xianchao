// 金丹周引擎 · 纯函数层（B17-b W1，2026-12-23）
//
// 真源：《日常循环》§十六（金丹后周结算）·《金丹后周结算 · 设计备忘录 v2》§三。
// 口径（2026-12-23 拍板）：1 游戏周 = 7 游戏天 = 168h，全部可分配：
//   修炼小时 = 168 − 百艺轮 × 0.75 − 炼体轮 × 1
//   百艺 0~224 轮/周（默认 28 = 21h）· 炼体 0~168 轮/周（默认 35 = 35h）
//   互动每周 3 次（P10 开放后 4 次）
//
// ⚠ 本文件是纯函数：不 import vue / pinia / store、不用 Math.random、不写 saveData。
// ⚠ 周界必须与内宅周报（`innerCourt.courtWeekOf`）**同键**，所以直接复用它的周序与常量，
//    不另写一套「第几周」。
import { ARTS, TUNING as ARTS_TUNING } from './arts.js'
import { COURT_WEEK_DAYS, GAME_SECONDS_PER_DAY, courtWeekOf } from './innerCourt.js'

/** 1 游戏周 = 7 游戏天（与 `innerCourt` 周报同一周期） */
export const WEEK_DAYS = COURT_WEEK_DAYS
export const WEEK_HOURS = 168
export const HOUR_SECONDS = 3600
export const WEEK_SECONDS = GAME_SECONDS_PER_DAY * WEEK_DAYS

/** 百艺 1 轮 = 45 分钟（与练气/筑基 `advanceArtRound` 同一常量，不另写数值） */
export const ART_ROUND_SECONDS = ARTS_TUNING.durationSeconds
/** 炼体 1 轮 = 1 游戏小时（备忘录 §3.3） */
export const BODY_ROUND_SECONDS = HOUR_SECONDS

export const ART_ROUNDS_MIN = 0
export const ART_ROUNDS_MAX = 224
export const BODY_ROUNDS_MIN = 0
export const BODY_ROUNDS_MAX = 168

/** 默认周计划：百艺 28 轮（21h）+ 炼体 35 轮（35h = 外功 PACE 标定 5 轮/天 × 7） */
export const DEFAULT_WEEK_PLAN = Object.freeze({ artRounds: 28, bodyRounds: 35 })

/** 每周互动配额：默认 3 次（P10 筑基女修开放后 4 次，见备忘录 §3.4） */
export const INTERACT_PER_WEEK = 3
export const INTERACT_PER_WEEK_P10 = 4

/**
 * 道法万物反哺上限：练气/筑基按天 3 小时（`ARTS_TUNING.feedbackDailyCapHours`），
 * 金丹周引擎按周一次结算 ⇒ 周封顶 = 3h × 7 = 21h（四艺合计）。
 */
export const FEEDBACK_WEEKLY_CAP_HOURS =
  Number(ARTS_TUNING.feedbackDailyCapHours) * WEEK_DAYS

/** 周计划状态版本（存档 `weekLoop.version`） */
export const WEEK_LOOP_VERSION = 1

// ======================= 周游标（读档迁移） =======================

/**
 * 读档时的周引擎状态归一化（纯函数，persistence.migrateWeekLoopState 用）。
 *
 * - `version` 固定到当前版本；`plan` 过一遍 `normalizeWeekPlan`（缺字段补默认、超预算裁剪）；
 * - `lastSettledWeek` 只抬不降：下限 = **当前周 − 1**（已过去的周视为「旧路径已处理」，
 *   不追溯补算，与「老档进入金丹同理」）。
 *
 * @param saved 存档里的 `weekLoop`（老档可能是 undefined）
 * @param nowSeconds 当前游戏秒
 * @returns {{version:number,lastSettledWeek:number,plan:{artRounds:number,bodyRounds:number},report:object|null,changed:boolean}}
 */
export const normalizeWeekLoopState = (saved, nowSeconds = 0) => {
  const s = saved && typeof saved === 'object' ? saved : {}
  const plan = normalizeWeekPlan(s.plan || {})
  const floor = Math.max(weekIndexOf(Math.max(Number(nowSeconds) || 0, 0)) - 1, 0)
  const lastRaw = Math.max(Math.floor(Number(s.lastSettledWeek) || 0), 0)
  const lastSettledWeek = Math.max(lastRaw, floor)
  // 最近一周结算摘要（W4 周报）：原样保留；缺失 / 非对象按 null
  const report = s.report && typeof s.report === 'object' ? s.report : null
  const changed =
    Number(s.version) !== WEEK_LOOP_VERSION ||
    lastSettledWeek !== lastRaw ||
    !s.plan ||
    Number(s.plan.artRounds) !== plan.artRounds ||
    Number(s.plan.bodyRounds) !== plan.bodyRounds
  return { version: WEEK_LOOP_VERSION, lastSettledWeek, plan, report, changed }
}

// ======================= 周界 =======================

/** 游戏秒 → 第几游戏周（1 起，与内宅周报 `courtWeekOf` 同一把尺子） */
export const weekIndexOf = gameSeconds => courtWeekOf(gameSeconds)

/** 该游戏秒所在周的首秒（第 1 周 = 0） */
export const weekStartOf = gameSeconds =>
  (courtWeekOf(gameSeconds) - 1) * WEEK_SECONDS

/** 该游戏秒所在周的周末秒（= 下一周首秒，半开区间 [start, end)） */
export const weekEndOf = gameSeconds => weekStartOf(gameSeconds) + WEEK_SECONDS

/** 周界三件套：`{ week, startSeconds, endSeconds }`（W2 结算入口直接用） */
export const weekBoundsOf = gameSeconds => {
  const startSeconds = weekStartOf(gameSeconds)
  return {
    week: courtWeekOf(gameSeconds),
    startSeconds,
    endSeconds: startSeconds + WEEK_SECONDS
  }
}

// ======================= 周计划 =======================

const clampInt = (value, fallback, min, max) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.floor(n)))
}

/**
 * 规范化周计划：夹范围 + 保证 168h 时间预算。
 *
 * - 缺字段 / 非数字 ⇒ 用默认值（百艺 28 / 炼体 35）；小数向下取整；负数 ⇒ 0。
 * - 超预算（百艺 × 0.75h + 炼体 × 1h > 168h）时**先压缩百艺**（炼体优先），
 *   再压炼体；返回的一定满足 `allocatedSecondsOf(plan) <= WEEK_SECONDS`。
 */
export const normalizeWeekPlan = (plan = {}) => {
  let artRounds = clampInt(plan?.artRounds, DEFAULT_WEEK_PLAN.artRounds, ART_ROUNDS_MIN, ART_ROUNDS_MAX)
  let bodyRounds = clampInt(plan?.bodyRounds, DEFAULT_WEEK_PLAN.bodyRounds, BODY_ROUNDS_MIN, BODY_ROUNDS_MAX)

  const artBudgetSeconds = Math.max(0, WEEK_SECONDS - bodyRounds * BODY_ROUND_SECONDS)
  const artMaxByBudget = Math.floor(artBudgetSeconds / ART_ROUND_SECONDS)
  if (artRounds > artMaxByBudget) artRounds = artMaxByBudget

  const bodyBudgetSeconds = Math.max(0, WEEK_SECONDS - artRounds * ART_ROUND_SECONDS)
  const bodyMaxByBudget = Math.floor(bodyBudgetSeconds / BODY_ROUND_SECONDS)
  if (bodyRounds > bodyMaxByBudget) bodyRounds = bodyMaxByBudget

  return { artRounds, bodyRounds }
}

/** 新周计划（默认值或局部覆盖，同样过 `normalizeWeekPlan`） */
export const createWeekPlan = (patch = {}) => normalizeWeekPlan(patch)

/**
 * 把周百艺总轮数**均分**给已勾选的艺（余数按 `ARTS` 固定序 +1）。
 *
 * - 输入顺序无关（按 `ARTS` 固定序输出），重复项去重，非法艺忽略；
 * - 一个艺都没勾 ⇒ `{}`；总轮 0 ⇒ 返回各艺 0 轮（键仍齐，W2 遍历不用判空）。
 */
export const artRoundsByArtOf = (plan = {}, selectedArts = []) => {
  const total = clampInt(plan?.artRounds, 0, ART_ROUNDS_MIN, ART_ROUNDS_MAX)
  const picked = new Set((Array.isArray(selectedArts) ? selectedArts : []).map(String))
  const arts = ARTS.filter(art => picked.has(art))
  const out = {}
  if (!arts.length) return out
  const base = Math.floor(total / arts.length)
  const remainder = total - base * arts.length
  arts.forEach((art, index) => {
    out[art] = base + (index < remainder ? 1 : 0)
  })
  return out
}

// ======================= 时间账 =======================

/** 已分配秒数 = 百艺轮 × 0.75h + 炼体轮 × 1h（负数按 0） */
export const allocatedSecondsOf = ({ artRounds = 0, bodyRounds = 0 } = {}) => {
  const art = Math.max(0, Math.floor(Number(artRounds) || 0))
  const body = Math.max(0, Math.floor(Number(bodyRounds) || 0))
  return art * ART_ROUND_SECONDS + body * BODY_ROUND_SECONDS
}

/** 修炼秒数 = 168h − 已分配（下限 0；规范化后的计划不会为负） */
export const cultivationSecondsOf = (plan = {}) =>
  Math.max(0, WEEK_SECONDS - allocatedSecondsOf(plan))

/** 周计划摘要（UI / 周报 / 断言用）：小时口径且三项合计恒为 168h */
export const weekPlanSummaryOf = (plan = {}) => {
  const normalized = normalizeWeekPlan(plan)
  const artHours = (normalized.artRounds * ART_ROUND_SECONDS) / HOUR_SECONDS
  const bodyHours = (normalized.bodyRounds * BODY_ROUND_SECONDS) / HOUR_SECONDS
  const cultivationSeconds = cultivationSecondsOf(normalized)
  return {
    artRounds: normalized.artRounds,
    bodyRounds: normalized.bodyRounds,
    artHours,
    bodyHours,
    cultivationHours: cultivationSeconds / HOUR_SECONDS,
    cultivationSeconds,
    totalHours: artHours + bodyHours + cultivationSeconds / HOUR_SECONDS
  }
}

/** 本周互动配额：默认 3 次；P10（筑基女修）开放后 4 次（备忘录 §3.4） */
export const interactPerWeekOf = ({ p10Unlocked = false } = {}) =>
  p10Unlocked ? INTERACT_PER_WEEK_P10 : INTERACT_PER_WEEK

// ======================= 百分比显示（W4 方案 A） =======================
// 2026-12-23 补拍板（拆单 §十）：界面滑杆按 0~100% 显示，**底层仍存整数轮**。
//   - 百分比是派生显示值：轮 × 单位秒 ÷ 168h；
//   - 拖动时：百分比 → 秒 → 吸附最近整数轮 → `normalizeWeekPlan` 夹预算；
//   - 不存浮点、不改 `plan` 结构（存档 / 断言照旧）。
//   - 修炼 = 100% − 百艺% − 炼体%，不单独设滑杆。

/** 四舍五入到 2 位小数（去掉 20.833333333333332 这类浮点尾巴） */
const roundPercent = value => Math.round((Number(value) || 0) * 100) / 100

/** 百分比入参夹到 [0, 100]（非数字按 0） */
const clampPercent = value => {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(0, n))
}

/**
 * 计划的百分比显示值（轮 → 三项百分比）。
 *
 * - `artPct` / `bodyPct` 取 2 位小数；`cultivationPct = 100 − 两者之和`，
 *   保证三项合计恒为 100.00（不因各自独立取整而多 / 少 0.01）。
 * - 同时带回规范化后的轮数，UI 不用再算一遍。
 */
export const planPercentsOf = (plan = {}) => {
  const normalized = normalizeWeekPlan(plan)
  const artPct = roundPercent((normalized.artRounds * ART_ROUND_SECONDS * 100) / WEEK_SECONDS)
  const bodyPct = roundPercent((normalized.bodyRounds * BODY_ROUND_SECONDS * 100) / WEEK_SECONDS)
  return {
    artPct,
    bodyPct,
    cultivationPct: roundPercent(100 - artPct - bodyPct),
    artRounds: normalized.artRounds,
    bodyRounds: normalized.bodyRounds
  }
}

/**
 * 百分比 → 周计划（吸附最近整数轮 + 预算裁剪）。
 *
 * - 入参缺失 / 非数字按 0；负数按 0；超 100 夹 100；
 * - 轮数**四舍五入**吸附最近整数轮（避免拖到 99% 反而少一轮）；
 * - 两项合计 > 100% 由 `normalizeWeekPlan` 按「先压百艺（炼体优先）」夹回预算；
 * - 返回与 `normalizeWeekPlan` 同形：`{ artRounds, bodyRounds }`。
 */
export const planFromPercents = ({ artPct = 0, bodyPct = 0 } = {}) => {
  const artRounds = Math.round((clampPercent(artPct) / 100) * (WEEK_SECONDS / ART_ROUND_SECONDS))
  const bodyRounds = Math.round((clampPercent(bodyPct) / 100) * (WEEK_SECONDS / BODY_ROUND_SECONDS))
  return normalizeWeekPlan({ artRounds, bodyRounds })
}
