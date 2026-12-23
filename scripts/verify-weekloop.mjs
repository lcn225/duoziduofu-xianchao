// 金丹周引擎 · 纯函数层断言（B17-b W1，2026-12-23，《日常循环》§十六）。
//
// 覆盖：
//   · 常量（周 = 7 天 / 168h / 604800s；百艺 45m、炼体 1h；默认 28 / 35；上限 224 / 168；反哺 21h）
//   · 周界（与内宅周报 `courtWeekOf` 同键；半开区间 [start, end)；负秒兜底）
//   · 周计划规范化（缺省 / 小数 / 负数 / 超上限 / 168h 预算裁剪；越预算恒不通过）
//   · 艺间均分（余数按 ARTS 固定序 +1；输入序无关；去重；空选与 0 轮）
//   · 时间账（修炼秒数 / 摘要三项和恒 168h）
//   · 互动配额（3 / P10 4）
//   · 静态扫描：纯函数层不 import Vue / Pinia / store、不用 Math.random、不写 saveData
//
//   node scripts/verify-weekloop.mjs
//   node scripts/verify-weekloop.mjs --list
//   VERIFY_FILTER=预算 node scripts/verify-weekloop.mjs --quiet
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ART_ROUNDS_MAX,
  ART_ROUNDS_MIN,
  ART_ROUND_SECONDS,
  BODY_ROUNDS_MAX,
  BODY_ROUNDS_MIN,
  BODY_ROUND_SECONDS,
  DEFAULT_WEEK_PLAN,
  FEEDBACK_WEEKLY_CAP_HOURS,
  HOUR_SECONDS,
  INTERACT_PER_WEEK,
  INTERACT_PER_WEEK_P10,
  WEEK_DAYS,
  WEEK_HOURS,
  WEEK_SECONDS,
  allocatedSecondsOf,
  artRoundsByArtOf,
  createWeekPlan,
  cultivationSecondsOf,
  interactPerWeekOf,
  normalizeWeekPlan,
  weekBoundsOf,
  weekEndOf,
  weekIndexOf,
  weekPlanSummaryOf,
  weekStartOf
} from '../src/plugins/weekLoop.js'
import { ARTS, TUNING as ARTS_TUNING } from '../src/plugins/arts.js'
import { courtWeekOf } from '../src/plugins/innerCourt.js'

let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const eq = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => eq(v, b[i]))
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    return (
      ka.length === kb.length &&
      ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && eq(a[k], b[k]))
    )
  }
  return a === b
}
const check = (label, actual, expected) => {
  if (FILTER && !label.toLowerCase().includes(FILTER)) {
    skipped += 1
    return
  }
  labels.push(label)
  if (LIST) return
  const ok = eq(actual, expected)
  if (!ok) failures += 1
  results.push({ ok, label, actual, expected })
}

// ================= 一、常量 =================
check('常量：1 周 = 7 游戏天', WEEK_DAYS, 7)
check('常量：1 周 = 168 小时', WEEK_HOURS, 168)
check('常量：1 周 = 604800 游戏秒', WEEK_SECONDS, 604800)
check('常量：百艺 1 轮 = 45 分钟（与 arts TUNING 同源）', ART_ROUND_SECONDS, 45 * 60)
check('常量：百艺 1 轮 = arts TUNING.durationSeconds', ART_ROUND_SECONDS, ARTS_TUNING.durationSeconds)
check('常量：炼体 1 轮 = 3600 秒', BODY_ROUND_SECONDS, 3600)
check('常量：默认百艺 28 轮/周', DEFAULT_WEEK_PLAN.artRounds, 28)
check('常量：默认炼体 35 轮/周', DEFAULT_WEEK_PLAN.bodyRounds, 35)
check('常量：默认百艺 28 轮 = 21h', DEFAULT_WEEK_PLAN.artRounds * ART_ROUND_SECONDS / HOUR_SECONDS, 21)
check('常量：百艺上限 224 轮 = 168h', ART_ROUNDS_MAX * ART_ROUND_SECONDS, WEEK_SECONDS)
check('常量：炼体上限 168 轮 = 168h', BODY_ROUNDS_MAX * BODY_ROUND_SECONDS, WEEK_SECONDS)
check('常量：百艺下限 0 / 炼体下限 0', [ART_ROUNDS_MIN, BODY_ROUNDS_MIN], [0, 0])
check('常量：反哺周封顶 21h（3h × 7）', FEEDBACK_WEEKLY_CAP_HOURS, 21)
check('常量：互动每周 3 次 / P10 4 次', [INTERACT_PER_WEEK, INTERACT_PER_WEEK_P10], [3, 4])

// ================= 二、周界（与内宅周报同键） =================
check('周界：第 0 秒 = 第 1 周', weekIndexOf(0), 1)
check('周界：第 1 周最后一秒仍是第 1 周', weekIndexOf(WEEK_SECONDS - 1), 1)
check('周界：满一周进第 2 周', weekIndexOf(WEEK_SECONDS), 2)
check('周界：负秒兜底为第 1 周', weekIndexOf(-5), 1)
check('周界：第 1 周首秒 = 0', weekStartOf(0), 0)
check('周界：第 2 周首秒 = 604800', weekStartOf(WEEK_SECONDS), WEEK_SECONDS)
check('周界：周内任意秒的起点落在周首', weekStartOf(3 * WEEK_SECONDS + 12345), 3 * WEEK_SECONDS)
check('周界：周末 = 下一周首秒', weekEndOf(0), WEEK_SECONDS)
check('周界：周末是排他边界（周末秒属于下一周）', weekIndexOf(weekEndOf(0)), 2)
check('周界：三件套（第 3 周）', weekBoundsOf(2 * WEEK_SECONDS + 1), {
  week: 3,
  startSeconds: 2 * WEEK_SECONDS,
  endSeconds: 3 * WEEK_SECONDS
})
const samples = [0, 1, 12345, WEEK_SECONDS - 1, WEEK_SECONDS, 5 * WEEK_SECONDS + 99, 26 * WEEK_SECONDS]
check('周界：与内宅周报 courtWeekOf 逐样本一致', samples.map(s => weekIndexOf(s)), samples.map(s => courtWeekOf(s)))

// ================= 三、周计划规范化 =================
check('计划：空入参 ⇒ 默认', normalizeWeekPlan(), { artRounds: 28, bodyRounds: 35 })
check('计划：undefined ⇒ 默认', normalizeWeekPlan(undefined), { artRounds: 28, bodyRounds: 35 })
check('计划：缺百艺 ⇒ 补默认 28', normalizeWeekPlan({ bodyRounds: 10 }), { artRounds: 28, bodyRounds: 10 })
check('计划：缺炼体 ⇒ 补默认 35', normalizeWeekPlan({ artRounds: 10 }), { artRounds: 10, bodyRounds: 35 })
check('计划：非数字 ⇒ 用默认', normalizeWeekPlan({ artRounds: NaN, bodyRounds: 'abc' }), { artRounds: 28, bodyRounds: 35 })
check('计划：小数向下取整', normalizeWeekPlan({ artRounds: 28.9, bodyRounds: 35.7 }), { artRounds: 28, bodyRounds: 35 })
check('计划：数字字符串可解析', normalizeWeekPlan({ artRounds: '12', bodyRounds: '5' }), { artRounds: 12, bodyRounds: 5 })
check('计划：负数夹到 0', normalizeWeekPlan({ artRounds: -5, bodyRounds: -1 }), { artRounds: 0, bodyRounds: 0 })
check('计划：百艺超上限夹到 224', normalizeWeekPlan({ artRounds: 999, bodyRounds: 0 }), { artRounds: 224, bodyRounds: 0 })
check('计划：炼体超上限夹到 168 且百艺让位到 0', normalizeWeekPlan({ artRounds: 28, bodyRounds: 999 }), { artRounds: 0, bodyRounds: 168 })
check('计划：小数向下取整不四舍五入（214.9 ⇒ 214）', normalizeWeekPlan({ artRounds: 214.9, bodyRounds: 0 }).artRounds, 214)
check('计划：超预算先压缩百艺（100 轮+120 轮 ⇒ 百艺 64）', normalizeWeekPlan({ artRounds: 100, bodyRounds: 120 }), { artRounds: 64, bodyRounds: 120 })
check('计划：满预算边界（150+130 ⇒ 百艺 50 = 37.5h 舍余）', normalizeWeekPlan({ artRounds: 150, bodyRounds: 130 }), { artRounds: 50, bodyRounds: 130 })

const badPlans = [
  { artRounds: 224, bodyRounds: 168 },
  { artRounds: 100, bodyRounds: 120 },
  { artRounds: 150, bodyRounds: 130 },
  { artRounds: 999, bodyRounds: 999 },
  { artRounds: -10, bodyRounds: 200 },
  { artRounds: 0.2, bodyRounds: 167.9 }
]
check(
  '计划：任意输入规范化后不超 168h 预算',
  badPlans.map(p => allocatedSecondsOf(normalizeWeekPlan(p)) <= WEEK_SECONDS),
  badPlans.map(() => true)
)
check('计划：createWeekPlan 与 normalizeWeekPlan 同口径', createWeekPlan({ artRounds: 100, bodyRounds: 120 }), normalizeWeekPlan({ artRounds: 100, bodyRounds: 120 }))
check('计划：createWeekPlan() 无参 = 默认', createWeekPlan(), { artRounds: 28, bodyRounds: 35 })
check('计划：默认计划预算不触发裁剪', allocatedSecondsOf(DEFAULT_WEEK_PLAN), 56 * HOUR_SECONDS)

// ================= 四、艺间均分 =================
check('均分：28 轮四艺 ⇒ 各 7', artRoundsByArtOf({ artRounds: 28 }, ARTS), { alchemy: 7, talisman: 7, array: 7, forge: 7 })
check('均分：10 轮三艺 ⇒ 4 / 3 / 3（余数按 ARTS 固定序 +1）', artRoundsByArtOf({ artRounds: 10 }, ['alchemy', 'talisman', 'array']), { alchemy: 4, talisman: 3, array: 3 })
check('均分：输入倒序结果不变（仍按 ARTS 固定序 +1）', artRoundsByArtOf({ artRounds: 10 }, ['array', 'talisman', 'alchemy']), { alchemy: 4, talisman: 3, array: 3 })
check('均分：只勾炼阵 / 炼器 ⇒ 各 14', artRoundsByArtOf({ artRounds: 28 }, ['forge', 'array']), { array: 14, forge: 14 })
check('均分：重复勾选去重', artRoundsByArtOf({ artRounds: 28 }, ['forge', 'forge']), { forge: 28 })
check('均分：非法艺名忽略', artRoundsByArtOf({ artRounds: 28 }, ['forge', 'nope']), { forge: 28 })
check('均分：一个都没勾 ⇒ 空对象', artRoundsByArtOf({ artRounds: 28 }, []), {})
check('均分：0 轮 ⇒ 各艺 0（键仍齐）', artRoundsByArtOf({ artRounds: 0 }, ['forge', 'array']), { array: 0, forge: 0 })
check('均分：1 轮四艺 ⇒ 仅固定序第一艺 1', artRoundsByArtOf({ artRounds: 1 }, ARTS), { alchemy: 1, talisman: 0, array: 0, forge: 0 })
check('均分：总和不超输入总轮（224 三艺）', artRoundsByArtOf({ artRounds: 224 }, ['alchemy', 'talisman', 'forge']), { alchemy: 75, talisman: 75, forge: 74 })

// ================= 五、时间账 =================
check('时间：默认计划修炼 = 112h = 403200s', cultivationSecondsOf(DEFAULT_WEEK_PLAN), 112 * HOUR_SECONDS)
check('时间：空计划 ⇒ 全部修炼 168h', cultivationSecondsOf({}), WEEK_SECONDS)
check('时间：百艺拉满 224 轮 ⇒ 修炼 0', cultivationSecondsOf({ artRounds: 224, bodyRounds: 0 }), 0)
check('时间：炼体拉满 168 轮 ⇒ 修炼 0', cultivationSecondsOf({ artRounds: 0, bodyRounds: 168 }), 0)
check('时间：负数按 0 计', cultivationSecondsOf({ artRounds: -10, bodyRounds: -10 }), WEEK_SECONDS)
check('时间：越预算原始输入 ⇒ 修炼夹 0 不为负', cultivationSecondsOf({ artRounds: 224, bodyRounds: 168 }), 0)
check('时间：已分配秒数 = 28×2700 + 35×3600', allocatedSecondsOf({ artRounds: 28, bodyRounds: 35 }), 56 * HOUR_SECONDS)
check('时间：摘要三项合计恒 168h（默认）', weekPlanSummaryOf(DEFAULT_WEEK_PLAN), {
  artRounds: 28,
  bodyRounds: 35,
  artHours: 21,
  bodyHours: 35,
  cultivationHours: 112,
  cultivationSeconds: 403200,
  totalHours: 168
})
check('时间：摘要对越预算输入先规范化', weekPlanSummaryOf({ artRounds: 100, bodyRounds: 120 }), weekPlanSummaryOf({ artRounds: 64, bodyRounds: 120 }))
check('时间：摘要满百艺 ⇒ 修炼 0 / 合计 168h', weekPlanSummaryOf({ artRounds: 224, bodyRounds: 0 }).totalHours, 168)
check(
  '时间：多组计划摘要合计恒为 168h',
  [{ artRounds: 0, bodyRounds: 0 }, { artRounds: 28, bodyRounds: 35 }, { artRounds: 64, bodyRounds: 120 }, { artRounds: 224, bodyRounds: 0 }].map(
    p => Math.abs(weekPlanSummaryOf(p).totalHours - 168) < 1e-6
  ),
  [true, true, true, true]
)

// ================= 六、互动配额 =================
check('互动：默认每周 3 次', interactPerWeekOf(), 3)
check('互动：空入参 = 默认 3 次', interactPerWeekOf({}), 3)
check('互动：P10 开放后 4 次', interactPerWeekOf({ p10Unlocked: true }), 4)

// ================= 七、静态扫描：纯函数层不碰 Vue/Pinia =================
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = readFileSync(join(root, 'src/plugins/weekLoop.js'), 'utf8')
// 注释里出现的反面词（「不用 Math.random」）不算违规：先剥注释再扫描
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
check('纯函数层：不 import vue', /from ['"]vue['"]/.test(code), false)
check('纯函数层：不 import pinia', /from ['"]pinia['"]/.test(code), false)
check('纯函数层：不 import store', /stores\//.test(code), false)
check('纯函数层：不用 Math.random', /Math\.random/.test(code), false)
check('纯函数层：不写 saveData', /saveData/.test(code), false)
check('纯函数层：周界复用 courtWeekOf（单一真源）', /courtWeekOf/.test(code), true)

// ================= 汇总 =================
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
} else {
  for (const r of results) {
    if (!r.ok) {
      console.log(`[ FAIL ] ${r.label}\n         实际: ${JSON.stringify(r.actual)}\n         期望: ${JSON.stringify(r.expected)}`)
    }
  }
  const passed = results.filter(r => r.ok).length
  console.log(`${passed}/${results.length} 通过${skipped ? `（过滤掉 ${skipped} 条）` : ''}`)
  if (failures) console.log(`${failures} 条断言失败`)
  process.exit(failures ? 1 : 0)
}
