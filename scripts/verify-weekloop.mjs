// 金丹周引擎 · 纯函数层断言（B17-b W1，2026-12-23，《日常循环》§十六）。
//
// 覆盖：
//   · 常量（周 = 7 天 / 168h / 604800s；百艺 45m、炼体 1h；默认 28 / 35；上限 224 / 168；反哺 21h）
//   · 周界（与内宅周报 `courtWeekOf` 同键；半开区间 [start, end)；负秒兜底）
//   · 周计划规范化（缺省 / 小数 / 负数 / 超上限 / 168h 预算裁剪；越预算恒不通过）
//   · 百分比显示（W4 方案 A：轮 → 百分比派生 / 百分比 → 吸附整数轮 / 往返一致 / 越预算先压百艺）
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
  WEEK_LOOP_VERSION,
  WEEK_SECONDS,
  allocatedSecondsOf,
  artRoundsByArtOf,
  createWeekPlan,
  cultivationSecondsOf,
  interactPerWeekOf,
  normalizeWeekLoopState,
  normalizeWeekPlan,
  planFromPercents,
  planPercentsOf,
  weekBoundsOf,
  weekEndOf,
  weekIndexOf,
  weekPlanSummaryOf,
  weekStartOf
} from '../src/plugins/weekLoop.js'
import { ARTS, TUNING as ARTS_TUNING, recipeById, settleArtWeek as settleArtWeekPure } from '../src/plugins/arts.js'
import { courtWeekOf } from '../src/plugins/innerCourt.js'
import {
  beginOfflineMaterialBag,
  endOfflineMaterialBag,
  offlineMaterialBagActive
} from '../src/plugins/arts.js'
import { gainInto, planFromUnits, stackKeyOf, takeUnits, unitsOf } from '../src/plugins/stacks.js'
import {
  BATH_ELEMENTS,
  bathParamsOf,
  emptyMedicine,
  planBathRound,
  planBathRounds,
  planPoolFill
} from '../src/plugins/bath.js'
import { actions as bathActions, getters as bathGetters } from '../src/stores/modules/bath.js'
import {
  state as artsState,
  getters as artsGetters,
  actions as artsActions
} from '../src/stores/modules/arts.js'
import {
  state as weekLoopState,
  getters as weekLoopGetters,
  actions as weekLoopActions
} from '../src/stores/modules/weekLoop.js'
import { actions as clockActions } from '../src/stores/modules/clock.js'
import {
  advance as clockAdvance,
  clockState,
  stop as stopGameClock,
  clearTimeScale
} from '../src/plugins/gameClock.js'
import { MODES } from '../src/plugins/idleMode.js'
import { realmTierOf } from '../src/plugins/realm.js'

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

// ================= 八、百艺周批结（B17-b W2，settleArtWeek） =================
//
// 目的：`settleArtWeek`（纯函数 + store action）与「逐轮 advanceArtRound」在固定 rng 下
// 逐位一致（出货批数 / 成色序列 / 熟练度 / 余料 / 余进度 / 产出键聚合）。

/** 可复现 LCG（同一 seed 产生同一序列） */
const makeRng = seed => {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const mat = (id, baseId, type, tier, count = 1, category = '灵材') => ({
  id,
  baseId,
  name: baseId,
  category,
  type,
  tier,
  count
})

/** 百艺 store 最小夹具（与 verify-arts 同形；入包走真实 gainInto 合并） */
const makeArtStore = (patch = {}) => {
  const base = artsState()
  const store = {
    arts: base.arts,
    items: [],
    saved: 0,
    saveData() {
      this.saved += 1
    },
    pushDayLog() {},
    setDayArtsSelected() {},
    gainItem(item) {
      gainInto(this.items, item, unitsOf(item))
    },
    gainItemCount(item, count = 1) {
      gainInto(this.items, item, count)
    }
  }
  Object.assign(store, artsGetters, artsActions)
  return Object.assign(store, patch)
}

const seedArt = ({ art, recipeId, items, exp = 0, progress = 0 }) => {
  const store = makeArtStore()
  store.arts.unlockedArts = [...ARTS]
  store.arts.selected = [art]
  store.arts.activeRecipe = { [art]: recipeId }
  store.arts.knownRecipes = [recipeId]
  store.items = items
  if (exp) store.arts.skill = { [art]: exp }
  if (progress) store.arts.progress = { [recipeId]: progress }
  store.realmTier = 'core'
  return store
}

/** 统计背包里「按堆叠键聚合」的件数（覆盖材料与产品） */
const unitsByKeyOf = items => {
  const m = new Map()
  for (const item of items || []) {
    const key = stackKeyOf(item)
    m.set(key, (m.get(key) || 0) + unitsOf(item))
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
}

/** 用同一 seed 跑「逐轮 advanceArtRound × rounds」与「一次 settleArtWeek」并返回对比面 */
const compareRoundByRound = ({ art, recipeId, items, rounds, exp = 0, progress = 0, seed = 7 }) => {
  const perRoundItems = items.map(it => ({ ...it }))
  const perRound = seedArt({ art, recipeId, items: perRoundItems, exp, progress })
  const oldRandom = Math.random
  Math.random = makeRng(seed)
  const perRoundQualities = []
  const perRoundProductKeys = []
  try {
    for (let i = 0; i < rounds; i += 1) {
      const res = perRound.advanceArtRound(art, { roundSeconds: 2700 })
      if (res?.completed && res.product) {
        perRoundQualities.push(res.product.quality)
        perRoundProductKeys.push(stackKeyOf(res.product))
      }
    }
  } finally {
    Math.random = oldRandom
  }

  const weekItems = items.map(it => ({ ...it }))
  const weekStore = seedArt({ art, recipeId, items: weekItems, exp, progress })
  const weekOut = weekStore.settleArtWeek(art, { rounds })

  // 逐轮的产出（按堆叠键）从背包里取：排除原材料键
  const materialKeys = new Set(items.map(it => stackKeyOf(it)))
  const perRoundProducts = unitsByKeyOf(perRound.items).filter(([k]) => !materialKeys.has(k))
  const weekProducts = unitsByKeyOf(weekStore.items).filter(([k]) => !materialKeys.has(k))

  return {
    perRound,
    weekStore,
    weekOut,
    perRoundQualities,
    perRoundProductKeys,
    perRoundProducts,
    weekProducts,
    perRoundMats: unitsByKeyOf(perRound.items).filter(([k]) => materialKeys.has(k)),
    weekMats: unitsByKeyOf(weekStore.items).filter(([k]) => materialKeys.has(k))
  }
}

// 8-1 消耗品（回血丹，1 轮/批，一批 10 粒）：8 轮 → 8 批，入包按成色聚合成最多 4 条
const consumableItems = [mat('c1', 'cao_1', '草', 1, 60)]
const cmpConsumable = compareRoundByRound({
  art: 'alchemy',
  recipeId: 'alchemy_huixue',
  items: consumableItems,
  rounds: 8,
  seed: 42
})
check('周批结：消耗品 8 轮 = 8 批（与逐轮一致）', cmpConsumable.weekOut.completions, 8)
check('周批结：消耗品批数与逐轮出货一致', cmpConsumable.weekOut.completions, cmpConsumable.perRoundQualities.length)
check('周批结：成色序列与逐轮一致', cmpConsumable.weekOut.qualities, cmpConsumable.perRoundQualities)
check('周批结：熟练度与逐轮一致', cmpConsumable.weekStore.arts.skill.alchemy, cmpConsumable.perRound.arts.skill.alchemy)
check('周批结：余进度与逐轮一致', cmpConsumable.weekStore.arts.progress.alchemy_huixue ?? 0, cmpConsumable.perRound.arts.progress.alchemy_huixue ?? 0)
check('周批结：余料与逐轮一致', cmpConsumable.weekMats, cmpConsumable.perRoundMats)
check('周批结：产出键与件数与逐轮一致', cmpConsumable.weekProducts, cmpConsumable.perRoundProducts)
check('周批结：消耗品一件不差（8 批 × 10 粒 = 80）', cmpConsumable.weekProducts.reduce((s, [, n]) => s + n, 0), 80)
check('周批结：入包条数按产出键聚合（≤ 成色档数）', cmpConsumable.weekOut.outputs.length <= 4, true)
check('周批结：入包聚合条数 = 实际产出键数', cmpConsumable.weekOut.keys, cmpConsumable.weekProducts.length)
check('周批结：一次配平计划 = 8 件草', cmpConsumable.weekOut.plan.map(p => [p.id, p.units]), [['c1', 8]])
check('周批结：只存 1 次档（500 次逐轮 → 1 次）', cmpConsumable.weekStore.saved <= 2, true)
check('周批结：累计产出批数', cmpConsumable.weekStore.arts.crafted.alchemy, 8)
check('周批结：产出阶计数按批累计', cmpConsumable.weekStore.arts.craftedByTier.alchemy[2], 8)
check('周批结：已做配方登记', cmpConsumable.weekStore.arts.craftedRecipes, ['alchemy_huixue'])
check('周批结：制作心得按批累计（8 批 → 8）', cmpConsumable.weekStore.arts.craftInsight.alchemy, 8)

// 8-2 两轮配方（凝神丹，2 轮/批）+ 余进度跨周结转
const twoRoundItems = () => [
  mat('h1', 'hua_1', '花', 1, 40),
  mat('s1', 'shu_1', '树', 1, 40)
]
const cmpTwoRound = compareRoundByRound({
  art: 'alchemy',
  recipeId: 'alchemy_ningshen',
  items: twoRoundItems(),
  rounds: 7,
  seed: 99
})
check('周批结：两轮配方 7 轮 = 3 批 + 余 1 轮进度', [cmpTwoRound.weekOut.completions, cmpTwoRound.weekOut.progressCarry], [3, 2700])
check('周批结：两轮配方与逐轮成色一致', cmpTwoRound.weekOut.qualities, cmpTwoRound.perRoundQualities)
check('周批结：两轮配方余进度与逐轮一致', cmpTwoRound.weekStore.arts.progress.alchemy_ningshen, cmpTwoRound.perRound.arts.progress.alchemy_ningshen)
check('周批结：两轮配方余料与逐轮一致', cmpTwoRound.weekMats, cmpTwoRound.perRoundMats)
check('周批结：两轮配方产物与逐轮一致', cmpTwoRound.weekProducts, cmpTwoRound.perRoundProducts)

// 余进度跨周结转：3 轮 +（带余进度）2 轮 ≡ 连续 5 轮
const carryItems = twoRoundItems()
const week1 = settleArtWeekPure(recipeById('alchemy_ningshen'), carryItems, { rounds: 3, exp: 0, progress: 0, rng: () => 0.5 })
check('周批结：首周 3 轮 → 1 批 + 余 2700', [week1.completions, week1.progress], [1, 2700])
const week2 = settleArtWeekPure(recipeById('alchemy_ningshen'), carryItems, { rounds: 2, exp: week1.exp, progress: week1.progress, rng: () => 0.5 })
const week5 = settleArtWeekPure(recipeById('alchemy_ningshen'), carryItems, { rounds: 5, exp: 0, progress: 0, rng: () => 0.5 })
check('周批结：跨周结转总批数 = 连续 5 轮', week1.completions + week2.completions, week5.completions)
check('周批结：跨周结转余进度 = 连续 5 轮', week2.progress, week5.progress)
check('周批结：跨周结转经验 = 连续 5 轮', week2.exp, week5.exp)

// 8-3 灵器配方（辉光剑，产物带 rng 面板 roll）：逐批 roll 成色 + 生成实例，随机序与逐轮一致
const spiritItems = [mat('m1', 'jin_1', '金属', 1, 40), mat('m2', 'jing_1', '宝晶', 1, 30)]
const cmpSpirit = compareRoundByRound({
  art: 'forge',
  recipeId: 'forge_huiguang',
  items: spiritItems,
  rounds: 6,
  seed: 123
})
check('周批结：灵器 6 轮 = 6 批', cmpSpirit.weekOut.completions, 6)
check('周批结：灵器成色序列与逐轮一致（rng 同序）', cmpSpirit.weekOut.qualities, cmpSpirit.perRoundQualities)
check('周批结：灵器产出键与逐轮一致', cmpSpirit.weekOut.outputs.map(o => o.key).sort(), [...new Set(cmpSpirit.perRoundProductKeys)].sort())
check('周批结：灵器余料与逐轮一致', cmpSpirit.weekMats, cmpSpirit.perRoundMats)
check('周批结：灵器熟练度与逐轮一致', cmpSpirit.weekStore.arts.skill.forge, cmpSpirit.perRound.arts.skill.forge)
check('周批结：灵器键计数与逐轮一致', cmpSpirit.weekProducts, cmpSpirit.perRoundProducts)

// 8-4 断料：按料封顶，剩余轮次回修炼（时间不浪费）
const starvedItems = [mat('c1', 'cao_1', '草', 1, 2)]
const starved = settleArtWeekPure(recipeById('alchemy_huixue'), starvedItems, {
  rounds: 8,
  exp: 0,
  progress: 0,
  rng: () => 0.5
})
check('周批结：断料按料封顶（2 件草 → 2 批）', starved.completions, 2)
check('周批结：断料剩余轮次交回修炼', starved.roundsToCultivation, 6)
check('周批结：断料标记 truncatedByMaterials', starved.truncatedByMaterials, true)
check('周批结：断料后余进度归零（完成即清零）', starved.progress, 0)
const starvedEmpty = settleArtWeekPure(recipeById('alchemy_huixue'), [], { rounds: 8, exp: 0, progress: 1800, rng: () => 0.5 })
check('周批结：全无料 blocked = materials', [starvedEmpty.completions, starvedEmpty.blocked, starvedEmpty.roundsToCultivation], [0, 'materials', 8])
check('周批结：全无料保留原余进度', starvedEmpty.progress, 1800)

// 8-5 熟练度门槛：不够则整周不推进、进度原样保留
const gatedRecipe = recipeById('alchemy_huixue')
gatedRecipe.skill = 3
const gated = settleArtWeekPure(gatedRecipe, consumableItems, { rounds: 28, exp: 0, progress: 900, rng: () => 0.5 })
gatedRecipe.skill = 0
check('周批结：熟练度不足 → blocked = skill 且 0 批', [gated.completions, gated.blocked], [0, 'skill'])
check('周批结：熟练度不足 → 进度原样保留', gated.progress, 900)
check('周批结：熟练度不足 → 全部轮次回修炼', gated.roundsToCultivation, 28)

// 8-6 纯函数不改入参 + 一次配平只有一条 plan
const pureItems = [mat('c1', 'cao_1', '草', 1, 60)]
const beforeSnap = JSON.stringify(pureItems)
const pureOut = settleArtWeekPure(recipeById('alchemy_huixue'), pureItems, {
  rounds: 8,
  exp: 0,
  progress: 0,
  seq: 0,
  rng: () => 0.5
})
check('周批结：纯函数不改 items', JSON.stringify(pureItems), beforeSnap)
check('周批结：planOk = true', pureOut.planOk, true)
check('周批结：一次配平只有一条计划（8 批 × 1 草）', pureOut.plan.map(p => [p.id, p.units]), [['c1', 8]])
check('周批结：固定 rng 0.5 → 全中成色（1 个产出键）', pureOut.outputs.map(o => [o.key, o.count]), [['丹药|alchemy_huixue|中|2', 80]])

// 8-7 store 空转保护：未勾选 / 没排班 / 非法艺
const offStore = seedArt({ art: 'alchemy', recipeId: 'alchemy_huixue', items: consumableItems })
offStore.arts.selected = []
const offRes = offStore.settleArtWeek('alchemy', { rounds: 8 })
check('周批结 store：未勾选 → 0 批', [offRes.completions, offRes.blocked], [0, null])
const unknownArt = offStore.settleArtWeek('nope', { rounds: 8 })
check('周批结 store：非法艺 → 0 批', unknownArt.completions, 0)

// 8-8 store 走离线材料账本：块内不碰 items，块末一次性落账
const ledgerStore = seedArt({
  art: 'alchemy',
  recipeId: 'alchemy_huixue',
  items: [mat('c1', 'cao_1', '草', 1, 60)]
})
beginOfflineMaterialBag(ledgerStore.items)
const ledgerOut = ledgerStore.settleArtWeek('alchemy', { rounds: 8 })
const ledgerItemsDuring = ledgerStore.items.filter(it => it.id === 'c1').map(it => [it.id, unitsOf(it)])
const ledgerSpent = endOfflineMaterialBag()
check('周批结账本：出货 8 批', ledgerOut.completions, 8)
check('周批结账本：块内不改 items（60 件仍在）', ledgerItemsDuring, [['c1', 60]])
check('周批结账本：块末汇总扣 8 件草', ledgerSpent.map(p => [p.id, p.units]), [['c1', 8]])
check('周批结账本：释放后回到在线口径', offlineMaterialBagActive(), false)
const ledgerApplied = takeUnits(ledgerStore.items, ledgerSpent)
check('周批结账本：一次性扣回后余 52 件', ledgerApplied.filter(it => it.id === 'c1').map(it => [it.id, unitsOf(it)]), [['c1', 52]])
check('周批结账本：产品聚合入包 80 粒', unitsByKeyOf(ledgerStore.items).filter(([k]) => k.startsWith('丹药|')), ledgerOut.outputs.map(o => [o.key, o.count]))

// 8-9 制作心得批量入口与单批等价
const insightStore = makeArtStore()
insightStore.arts.craftInsight = {}
for (let i = 0; i < 7; i += 1) insightStore.noteCraftCompletion('forge')
insightStore.arts.craftInsight.forge = 7
const insightHits = insightStore.noteCraftCompletions('forge', 13)
check('周批结：逐批心得 7 + 批量 13 = 20 触发并归零', insightStore.arts.craftInsight.forge, 0)
check('周批结：跨 20 时触发恰好 1 次心得（返回数组 ≤ 1）', Array.isArray(insightHits) && insightHits.length <= 1, true)

// ================= 九、W2b：炼体周批量（planBathRounds / settleBodyWeek） =================
//
// 目的：`planBathRounds` 与「连续 N 次 `planBathRound`」逐位等价（药力 / 消耗序列 / 吸收次数 / 修为），
// 且 store 侧 `settleBodyWeek` 一次调用 ≡ N 次 `settleBodyRound`。

const bathItem = (id, el, tier, quality, count) => ({
  id,
  baseId: `base_${id}`,
  name: id,
  category: '灵材',
  tier,
  quality,
  fateElement: el,
  count,
  location: 'inventory'
})

const bathBagLarge = () => [
  bathItem('m1', 'metal', 1, '中', 200),
  bathItem('w1', 'wood', 1, '中', 200),
  bathItem('wa1', 'water', 1, '中', 200),
  bathItem('f1', 'fire', 1, '中', 200),
  bathItem('e1', 'earth', 1, '中', 200),
  // 混入高阶 / 不同成色，验证排序与逐轮重排一致
  bathItem('m2', 'metal', 2, '下', 20),
  bathItem('w2', 'wood', 1, '极', 10),
  bathItem('f2', 'fire', 3, '上', 5)
]

const runBathRoundByRound = (opts, rounds) => {
  let items = (opts.items || []).map(it => ({ ...it }))
  let medicine = { ...emptyMedicine(), ...(opts.medicine || {}) }
  const consumedIds = []
  let gained = 0
  let absorbedCount = 0
  for (let i = 0; i < rounds; i += 1) {
    const p = planBathRound({ ...opts, items, medicine })
    consumedIds.push(...p.consumed.map(it => it.id))
    medicine = p.medicine
    if (p.consumed.length) items = takeUnits(items, planFromUnits(p.consumed))
    if (p.absorbed) {
      absorbedCount += 1
      gained += p.gained
    }
  }
  return { medicine, consumedIds, gained, absorbedCount }
}

const cmpBath = (opts, rounds) => {
  const batch = planBathRounds(opts, rounds)
  const seq = runBathRoundByRound(opts, rounds)
  return {
    batch,
    batchConsumedIds: batch.consumed.map(it => it.id),
    seq
  }
}

// 9-1 料足：35 轮（默认周炼体）
const b1 = cmpBath({ items: bathBagLarge(), medicine: emptyMedicine(), bodyLevel: 5 }, 35)
check('周炼体：料足 35 轮吸收次数与逐轮一致', b1.batch.absorbedCount, b1.seq.absorbedCount)
check('周炼体：料足 35 轮修为与逐轮一致', b1.batch.gained, b1.seq.gained)
check('周炼体：料足 35 轮药力与逐轮一致', b1.batch.medicine, b1.seq.medicine)
check('周炼体：料足 35 轮消耗序列与逐轮一致', b1.batchConsumedIds, b1.seq.consumedIds)
check('周炼体：35 轮确实跑满（无料荒）', b1.batch.absorbedCount, 35)

// 9-2 中途缺料：小袋（只剩前几轮吃）
const b2 = cmpBath(
  {
    items: [bathItem('m1', 'metal', 1, '中', 6), bathItem('w1', 'wood', 1, '中', 4), bathItem('wa1', 'water', 1, '中', 8)],
    medicine: emptyMedicine(),
    bodyLevel: 1
  },
  20
)
check('周炼体：缺料场景消耗序列与逐轮一致', b2.batchConsumedIds, b2.seq.consumedIds)
check('周炼体：缺料场景药力与逐轮一致', b2.batch.medicine, b2.seq.medicine)
check('周炼体：缺料场景吸收次数与逐轮一致', [b2.batch.absorbedCount, b2.seq.absorbedCount], [0, 0])

// 9-3 无料 / 0 轮 / 满级（maxed 不吸不吃）
const b3 = cmpBath({ items: [], medicine: emptyMedicine(), bodyLevel: 1 }, 10)
check('周炼体：无料 10 轮 0 消耗 0 吸收', [b3.batch.consumed.length, b3.batch.absorbedCount, b3.batch.gained], [0, 0, 0])
const b4 = planBathRounds({ items: bathBagLarge(), medicine: emptyMedicine(), bodyLevel: 5 }, 0)
check('周炼体：0 轮不动药力', [b4.rounds, b4.consumed.length, b4.absorbedCount], [0, 0, 0])
const b5 = planBathRounds({ items: bathBagLarge(), medicine: { ...emptyMedicine(), metal: 9 }, bodyLevel: 5, maxed: true }, 7)
check('周炼体：满级不吃不吸（药力原样）', [b5.rounds, b5.consumed.length, b5.absorbedCount, b5.medicine.metal], [0, 0, 0, 9])

// 9-4 药浴池口径（instantTopUp:false）：只吸不补
const poolMed = { metal: 300, wood: 300, water: 300, fire: 300, earth: 300 }
const b6 = cmpBath({ items: bathBagLarge(), medicine: poolMed, bodyLevel: 5, instantTopUp: false }, 12)
check('周炼体：建池只吸不补 12 轮吸收次数与逐轮一致', b6.batch.absorbedCount, b6.seq.absorbedCount)
check('周炼体：建池只吸不补 0 消耗', [b6.batch.consumed.length, b6.batchConsumedIds.length], [0, 0])
check('周炼体：建池只吸不补药力与逐轮一致', b6.batch.medicine, b6.seq.medicine)

// 9-5 store 侧：settleBodyWeek(35) ≡ 35 次 settleBodyRound
const makeBathWeekStore = (patch = {}) => {
  const base = {
    bath: { medicine: emptyMedicine() },
    items: [],
    bodyLevel: 1,
    bodyRealm: '炼体一层',
    bodyCultivation: 0,
    maxBodyCultivation: 100000,
    bodyScaleVersion: 1,
    level: 1,
    cultivation: 0,
    maxCultivation: 100,
    spirit: 0,
    luck: 1,
    rebirthCultivationMultiplier: 1,
    totalCultivationTime: 0,
    isBreakthroughBlocked: false,
    lockedSpecies: [],
    recipeLockedSpecies: [],
    activePet: null,
    practice: { fateItems: { active: null } },
    estate: { buildings: {} },
    saved: 0,
    gained: 0,
    saveData() {
      this.saved += 1
    },
    cultivateBody(amount) {
      this.gained += Number(amount) || 0
      this.bodyCultivation += Number(amount) || 0
      // 真版 `core.cultivateBody` 内部会 saveData —— 夹具同步计数
      this.saved += 1
    }
  }
  Object.assign(base, bathActions)
  for (const [key, fn] of Object.entries(bathGetters)) {
    Object.defineProperty(base, key, {
      get: () => fn.call(base),
      enumerable: true,
      configurable: true
    })
  }
  return Object.assign(base, patch)
}

const svBatch = makeBathWeekStore({ items: bathBagLarge(), bodyLevel: 5 })
const svRound = makeBathWeekStore({ items: bathBagLarge(), bodyLevel: 5 })
const svOut = svBatch.settleBodyWeek(35)
for (let i = 0; i < 35; i += 1) svRound.settleBodyRound()
check('周炼体 store：一次批量 ≡ 35 轮（体魄总量一致）', svBatch.gained, svRound.gained)
check('周炼体 store：余料一致', unitsByKeyOf(svBatch.items), unitsByKeyOf(svRound.items))
check('周炼体 store：药力一致', svBatch.bath.medicine, svRound.bath.medicine)
check('周炼体 store：吸收批次数 = 35', svOut.absorbedCount, 35)
check('周炼体 store：批量落盘次数远少于逐轮（≤3 vs 35）', [svBatch.saved <= 3, svRound.saved >= 35], [true, true])
// 没料时连一次扣料都不写（状态不动）
const svEmpty = makeBathWeekStore({ items: [], bodyLevel: 1 })
const svEmptyOut = svEmpty.settleBodyWeek(10)
check('周炼体 store：无料 10 轮 → 0 吸收、不落盘', [svEmptyOut.absorbedCount, svEmpty.saved, svEmpty.gained], [0, 0, 0])

// 9-6 堆叠回归（W2b 顺带修）：`consumed/picks` 必须是「一件一个」副本，
// `planFromUnits` 才按 1 件汇总 —— 否则一轮/一次 pick 会把整摞的材料全扣掉。
const stackStore = makeBathWeekStore({
  items: BATH_ELEMENTS.map((el, i) => bathItem(`s_${el}`, el, 1, '中', 50)),
  bodyLevel: 1
})
const stackOut = stackStore.settleBodyRound()
check('堆叠回归：一轮只吃 2 件/系（五系共 10 件），不整摞扣光', stackOut.consumed.length, 10)
check('堆叠回归：一摞 50 件扣完剩 48/系', unitsByKeyOf(stackStore.items).map(([, n]) => n), [48, 48, 48, 48, 48])
check('堆叠回归：药力 19（每系补到 24 后吸 5）', stackStore.bath.medicine.metal, 19)
const poolPicks = planPoolFill({
  items: [bathItem('p_w', 'wood', 1, '中', 40)],
  stock: [],
  stockLimit: 3,
  medicine: emptyMedicine(),
  bodyLevel: 1,
  opts: { bodyLevel: 1 }
})
check('堆叠回归：一键投入 picks 每条 count=1（不按整摞计）', poolPicks.map(p => p.count), [1, 1, 1])

// ================= 十、W2b：周反哺（grantArtFeedbackWeek） =================
//
// 拍板：道法万物按周封顶 21h（3h × 7），四艺合计；记录放 `arts.feedbackWeek`（不撞日版 `feedback`）。

const makeFeedbackStore = () => {
  const store = makeArtStore()
  store.arts.unlockedArts = [...ARTS]
  store.arts.selected = ['alchemy']
  store.arts.activeRecipe = { alchemy: 'alchemy_huixue', talisman: 'talisman_jifeng' }
  store.arts.knownRecipes = ['alchemy_huixue', 'talisman_jifeng']
  // 宗师 = 5000 经验（feedback 0.5），方便验证算式
  store.arts.skill = { alchemy: 5000, talisman: 5000 }
  store.realmTier = 'core'
  store.clockGameTime = 0
  store.gained = 0
  store.cultivate = function (amount) {
    this.gained += Number(amount) || 0
  }
  return store
}

const fbBaseline = makeFeedbackStore().artFeedbackBaselineOf()
const fb1 = makeFeedbackStore()
const fg1 = fb1.grantArtFeedbackWeek('alchemy', 10, { week: 1 })
check('周反哺：首笔 10h 入周记录', [fb1.arts.feedbackWeek.week, fb1.arts.feedbackWeek.hours], [1, 10])
check('周反哺：首笔修为 = 基准 × 0.5 × 10h', fg1, fbBaseline * 0.5 * 10)
const fg2 = fb1.grantArtFeedbackWeek('alchemy', 10, { week: 1 })
check('周反哺：第二笔 10h 全入（累计 20h，未到封顶 21h）', fb1.arts.feedbackWeek.hours, 20)
check('周反哺：第二笔修为 = 基准 × 0.5 × 10h', fg2, fbBaseline * 0.5 * 10)
const fg3 = fb1.grantArtFeedbackWeek('alchemy', 5, { week: 1 })
check('周反哺：第三笔 5h 只吃剩余 1h（周封顶 21h）', fb1.arts.feedbackWeek.hours, 21)
check('周反哺：第三笔修为 = 基准 × 0.5 × 1h', fg3, fbBaseline * 0.5 * 1)
check('周反哺：满 21h 后第四笔归零', fb1.grantArtFeedbackWeek('alchemy', 5, { week: 1 }), 0)
check('周反哺：跨周额度重置（week=2 再入 3h）', fb1.grantArtFeedbackWeek('alchemy', 3, { week: 2 }), fbBaseline * 0.5 * 3)
check('周反哺：跨周记录 week=2 / hours=3', [fb1.arts.feedbackWeek.week, fb1.arts.feedbackWeek.hours], [2, 3])
check('周反哺：日版 feedback 未被污染', fb1.arts.feedback ?? null, null)
const fb2 = makeFeedbackStore()
fb2.grantArtFeedbackWeek('alchemy', 15, { week: 5 })
const fb2Second = fb2.grantArtFeedbackWeek('talisman', 10, { week: 5 })
check('周反哺：四艺共享同一 21h 额度（另一艺只吃 6h）', [fb2.arts.feedbackWeek.hours, fb2Second], [21, fbBaseline * 0.5 * 6])
check('周反哺：0h / 无配方 → 0', [fb2.grantArtFeedbackWeek('alchemy', 0, { week: 5 }), fb2.grantArtFeedbackWeek('forge', 3, { week: 5 })], [0, 0])

// ================= 十一、W2b：周结算编排（advanceWeekLoop） =================
//
// 目的：一周只结算一次（同周重入幂等）、顺序固定（封地 → 内宅 → 百艺 → 反哺 → 炼体 → 池 → 修炼 → 留宿），
// 且断料回修炼 / 反哺按实际轮次折算 / 多艺均分 / 计划覆盖不落盘。

const makeWeekStore = (patch = {}) => {
  // `energy` 与真实 store 一致：只读 getter（= 上限 − spentToday），写它会直接抛错 ——
  // 周引擎曾写 `this.energy = need` 临时给足，在真实 store 上静默失效（2026-12-23 走查发现）。
  const base = {
    weekLoop: weekLoopState().weekLoop,
    clockGameTime: 0,
    energySpent: 0,
    energyMaxMock: 166,
    saves: 0,
    arts: { selected: ['alchemy'] },
    availableWives: [{ id: 'w1' }, { id: 'w2' }],
    calls: {
      estate: [],
      court: [],
      art: [],
      feedback: [],
      body: [],
      bath: [],
      spirit: [],
      meditate: [],
      evening: []
    },
    saveData() {
      this.saves += 1
    },
    advanceEstateBlock(arg) {
      this.calls.estate.push(arg)
    },
    advanceInnerCourtDay(t, opts) {
      this.calls.court.push([t, opts])
    },
    settleArtWeek(art, opts) {
      this.calls.art.push([art, opts])
      return { completions: 0, roundsToCultivation: 0 }
    },
    grantArtFeedbackWeek(art, hours, opts) {
      this.calls.feedback.push([art, hours, opts])
      return 0
    },
    settleBodyWeek(rounds, opts) {
      this.calls.body.push([rounds, opts])
      return { absorbedCount: 0, gained: 0 }
    },
    settleBathPool(t) {
      this.calls.bath.push(t)
    },
    gainSpirit(sec) {
      this.calls.spirit.push(sec)
      return sec / 900
    },
    meditateInSlice(sec, opts) {
      this.calls.meditate.push([sec, opts])
      return { gained: sec / 60 }
    },
    interactEvening(ids, opts) {
      this.calls.evening.push([ids.length, opts, this.clockGameTime])
      return { success: true, results: ids.map(() => ({})) }
    }
  }
  Object.defineProperty(base, 'energy', {
    get() {
      return Math.max(this.energyMaxMock - this.energySpent, 0)
    },
    enumerable: true
  })
  Object.assign(base, weekLoopActions)
  for (const [key, fn] of Object.entries(weekLoopGetters)) {
    Object.defineProperty(base, key, {
      get: () => fn.call(base),
      enumerable: true,
      configurable: true
    })
  }
  return Object.assign(base, patch)
}

// 11-1 第 1 周默认计划：顺序、参数、次数
const w1 = makeWeekStore()
const r1 = w1.advanceWeekLoop(WEEK_SECONDS)
check('周引擎：第 1 周结算成功', [r1.week, r1.settled, r1.skipped], [1, true, false])
check('周引擎：封地 7 天一整块（from=0，巡视强制 S=0）', w1.calls.estate, [{ from: 0, days: 7, patrolHours: 0 }])
check('周引擎：内宅 7 天（末秒 / from=周首 / days=7）', w1.calls.court, [
  [WEEK_SECONDS - 1, { days: 7, fromSeconds: 0, silent: false }]
])
check('周引擎：百艺每艺 1 次（默认 28 轮给唯一勾选的炼丹）', w1.calls.art, [['alchemy', { rounds: 28 }]])
check('周引擎：反哺 21h = 28 轮 × 0.75h（带 week=1）', w1.calls.feedback, [['alchemy', 21, { week: 1 }]])
check('周引擎：炼体每周 1 次批量（35 轮）', w1.calls.body, [[35, { offline: false }]])
check('周引擎：药浴池推进 1 次（周末秒）', w1.calls.bath, [WEEK_SECONDS])
check('周引擎：修炼 = 168 − 21 − 35 = 112h（403200s）', w1.calls.spirit, [403200])
check('周引擎：打坐 1 次（与练功同段同秒数）', w1.calls.meditate, [[403200, { offline: false }]])
check('周引擎：晚间留宿 3 次（每周配额）', w1.calls.evening.length, 3)
check('周引擎：每次全员 2 位（auto 自动 + 跳过体力闸门）', w1.calls.evening.map(x => [x[0], x[1]]), [
  [2, { auto: true, silent: false, ignoreStamina: true }],
  [2, { auto: true, silent: false, ignoreStamina: true }],
  [2, { auto: true, silent: false, ignoreStamina: true }]
])
check(
  '周引擎：3 次留宿落在 3 个不同游戏天（18:00）',
  w1.calls.evening.map(x => Math.floor(x[2] / 86400)),
  [0, 1, 2]
)
check('周引擎：结算结果带修炼产出（stub 403200/60=6720）', r1.cultivation, 403200 / 60)
check('周引擎：结算后游标 lastSettledWeek=1 且时钟推到周末', [w1.weekLoop.lastSettledWeek, w1.clockGameTime], [1, WEEK_SECONDS])
check('周引擎：只落盘 1 次（周一次事务）', w1.saves, 1)

// 11-2 同周重入幂等
const r1b = w1.advanceWeekLoop(WEEK_SECONDS)
check('周引擎：同周重入 skipped', [r1b.settled, r1b.skipped, r1b.reason], [false, true, 'already-settled'])
check('周引擎：重入不重复结算（各模块调用数不变）', [
  w1.calls.estate.length,
  w1.calls.court.length,
  w1.calls.art.length,
  w1.calls.body.length,
  w1.calls.spirit.length,
  w1.calls.evening.length
], [1, 1, 1, 1, 1, 3])

// 11-3 第 2 周：块起点推进
const r2 = w1.advanceWeekLoop(2 * WEEK_SECONDS)
check('周引擎：第 2 周封地从周首起', w1.calls.estate[1], { from: WEEK_SECONDS, days: 7, patrolHours: 0 })
check('周引擎：第 2 周内宅 from=604800', w1.calls.court[1], [
  2 * WEEK_SECONDS - 1,
  { days: 7, fromSeconds: WEEK_SECONDS, silent: false }
])
check('周引擎：第 2 周游标 = 2', [r2.week, w1.weekLoop.lastSettledWeek], [2, 2])

// 11-4 不满一整周不结算
const wInc = makeWeekStore()
const rInc = wInc.advanceWeekLoop(100)
check('周引擎：不满一周（100s）不结算', [rInc.settled, rInc.reason], [false, 'incomplete'])
check('周引擎：未结算不碰任何模块、不落盘', [
  wInc.calls.estate.length,
  wInc.calls.art.length,
  wInc.saves,
  wInc.weekLoop.lastSettledWeek
], [0, 0, 0, 0])

// 11-5 断料回修炼 + 反哺按实际轮次
const wStarve = makeWeekStore({
  settleArtWeek(art, opts) {
    this.calls.art.push([art, opts])
    return { completions: 4, roundsToCultivation: 10 }
  }
})
const rStarve = wStarve.advanceWeekLoop(WEEK_SECONDS)
check('周引擎：断料 10 轮回修炼（112h + 10 × 45m）', wStarve.calls.spirit[0], 403200 + 10 * 2700)
check('周引擎：反哺只按实际 18 轮折算（13.5h）', wStarve.calls.feedback, [['alchemy', 13.5, { week: 1 }]])
check('周引擎：产出批数入摘要（4 批）', rStarve.artCompletions, 4)

// 11-6 多艺均分 + 计划覆盖（不写回 state）
const wMulti = makeWeekStore({ arts: { selected: ['alchemy', 'talisman', 'forge'] } })
const rMulti = wMulti.advanceWeekLoop(WEEK_SECONDS, { plan: { artRounds: 10, bodyRounds: 0 } })
check('周引擎：三艺均分 10 轮 → 4 / 3 / 3', wMulti.calls.art, [
  ['alchemy', { rounds: 4 }],
  ['talisman', { rounds: 3 }],
  ['forge', { rounds: 3 }]
])
check('周引擎：炼体 0 轮仍走一次批量入口', wMulti.calls.body, [[0, { offline: false }]])
check('周引擎：10 轮百艺 → 修炼 168h − 7.5h（577800s）', wMulti.calls.spirit[0], 168 * 3600 - 10 * 2700)
check('周引擎：覆盖计划不写回 state（仍为默认 28/35）', wMulti.weekLoop.plan, { artRounds: 28, bodyRounds: 35 })
check('周引擎：多艺反哺按艺各一次（4×0.75 / 3×0.75 / 3×0.75）', wMulti.calls.feedback.map(x => [x[0], x[1]]), [
  ['alchemy', 3],
  ['talisman', 2.25],
  ['forge', 2.25]
])

// 11-7 一个艺都没勾 ⇒ 百艺 0，全部时间归修炼
const wNoArt = makeWeekStore({ arts: { selected: [] } })
wNoArt.advanceWeekLoop(WEEK_SECONDS, { plan: { artRounds: 28, bodyRounds: 0 } })
check('周引擎：未勾艺 → 不调 settleArtWeek / 反哺', [wNoArt.calls.art.length, wNoArt.calls.feedback.length], [0, 0])
check('周引擎：未勾艺 → 百艺工时全归修炼（168h）', wNoArt.calls.spirit[0], 168 * 3600)

// 11-8 无可用侍妾 ⇒ 不调互动；体力临时给足后还原
const wNoWife = makeWeekStore({ availableWives: [] })
wNoWife.advanceWeekLoop(WEEK_SECONDS)
check('周引擎：无侍妾 → 不调互动', wNoWife.calls.evening.length, 0)
// 体力耗到 0（spentToday = 上限）也要照常全员留宿：闸门被跳过，不扣也不补
const wEnergy = makeWeekStore({ energySpent: 166 })
wEnergy.advanceWeekLoop(WEEK_SECONDS)
check('周引擎：体力 0 时仍留宿 3 次（不靠写只读 energy）', wEnergy.calls.evening.length, 3)
check('周引擎：留宿带 ignoreStamina（存档体力不改）', wEnergy.calls.evening.every(c => c[1].ignoreStamina === true), true)
check('周引擎：留宿后体力已耗原值不变（0 体力仍为 0）', [wEnergy.energy, wEnergy.energySpent], [0, 166])

// 11-9 setWeekPlan：规范化 + 写回 + 标脏；getter 与 state 同口径
const wSet = makeWeekStore()
const setOut = wSet.setWeekPlan({ artRounds: 100, bodyRounds: 120 })
check('周计划：setWeekPlan 超预算先压百艺（64 / 120）', setOut, { artRounds: 64, bodyRounds: 120 })
check('周计划：写回 state', wSet.weekLoop.plan, { artRounds: 64, bodyRounds: 120 })
check('周计划：getter weekPlan 与 state 一致', wSet.weekPlan, { artRounds: 64, bodyRounds: 120 })
check('周计划：setWeekPlan 标脏 1 次', wSet.saves, 1)
check('周计划：currentWeek 跟随 clockGameTime（第 3 周中段）', (wSet.clockGameTime = 2 * WEEK_SECONDS + 10, wSet.currentWeek), 3)

// 11-10 静态：周 store 模块不 import usePlayerStore（循环依赖）
const weekStoreSrc = readFileSync(join(root, 'src/stores/modules/weekLoop.js'), 'utf8')
const weekStoreCode = weekStoreSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
check('周 store：不 import usePlayerStore', /usePlayerStore/.test(weekStoreCode), false)

// ================= 十二、W3：周游标对齐（迁移 / 读档 / 离线归来） =================
//
// 目的：老档 / 离线归来 / 突破进金丹时不追溯补算；游标只抬不降；计划随归一化裁剪。

const midWeek50 = 49 * WEEK_SECONDS + 12345
const migrated = normalizeWeekLoopState(undefined, midWeek50)
check('游标迁移：老档无 weekLoop ⇒ version 1', migrated.version, WEEK_LOOP_VERSION)
check('游标迁移：老档无 weekLoop ⇒ 游标抬到当前周 − 1（49）', migrated.lastSettledWeek, 49)
check('游标迁移：老档无 weekLoop ⇒ 计划补默认 28 / 35', migrated.plan, { artRounds: 28, bodyRounds: 35 })
check('游标迁移：老档有改动 ⇒ changed = true', migrated.changed, true)
const migratedAgain = normalizeWeekLoopState(migrated, midWeek50)
check('游标迁移：已对齐的存档再归一化 ⇒ changed = false（幂等）', migratedAgain.changed, false)
check('游标迁移：已对齐的存档游标不变', migratedAgain.lastSettledWeek, 49)
const ahead = normalizeWeekLoopState({ version: 1, lastSettledWeek: 60, plan: { artRounds: 28, bodyRounds: 35 } }, midWeek50)
check('游标迁移：游标只抬不降（60 不被 49 拉回）', [ahead.lastSettledWeek, ahead.changed], [60, false])
const clipped = normalizeWeekLoopState({ version: 1, lastSettledWeek: 0, plan: { artRounds: 224, bodyRounds: 168 } }, 0)
check('游标迁移：越预算计划过规范化（先压百艺）', clipped.plan, { artRounds: 0, bodyRounds: 168 })
check('游标迁移：新档 0 秒 ⇒ 游标 0', clipped.lastSettledWeek, 0)
check('游标迁移：负数 / 缺省秒 ⇒ 游标 0', normalizeWeekLoopState(undefined, -999).lastSettledWeek, 0)
check('游标迁移：缺 plan 只补计划不改已有游标', normalizeWeekLoopState({ lastSettledWeek: 7 }, 0).lastSettledWeek, 7)

const makeCursorStore = (lastSettledWeek = 0) =>
  makeWeekStore({
    weekLoop: { version: 1, lastSettledWeek, plan: { artRounds: 28, bodyRounds: 35 } }
  })

// 周中（第 4 周中段）：对齐 ⇒ 跳过当前半周，游标 = 4
const cur1 = makeCursorStore(3)
const cur4Now = 3 * WEEK_SECONDS + 200000
check('游标对齐：周中 ⇒ 游标跳到当前周（4）', [cur1.alignWeekLoopCursor(cur4Now), cur1.weekLoop.lastSettledWeek], [true, 4])
check('游标对齐：再次对齐是 no-op', [cur1.alignWeekLoopCursor(cur4Now), cur1.weekLoop.lastSettledWeek], [false, 4])
// 恰好周首（now = 4 × WEEK，即第 5 周首秒）：刚过去的第 4 周游标 = 4（已完成周）
const cur2 = makeCursorStore(2)
check('游标对齐：恰在周首 ⇒ 游标 = 刚过去的那一周（4）', [cur2.alignWeekLoopCursor(4 * WEEK_SECONDS), cur2.weekLoop.lastSettledWeek], [true, 4])
// 游标已在前面：不动
const cur3 = makeCursorStore(10)
check('游标对齐：游标在更前面 ⇒ 不倒退', [cur3.alignWeekLoopCursor(cur4Now), cur3.weekLoop.lastSettledWeek], [false, 10])
// 0 秒：不跳过第 1 周
const cur0 = makeCursorStore(0)
check('游标对齐：0 秒 ⇒ 游标 0（不跳过第 1 周）', [cur0.alignWeekLoopCursor(0), cur0.weekLoop.lastSettledWeek], [false, 0])

// ================= 十三、W3：advanceWeekClock（跨周路由 + 在线 / 离家） =================
//
// 目的：时钟层只认「已走完的周」——未满一周不结；跨多周逐周结且周键递增；
// 同周重复调用幂等；离家（探索）只结封地 / 内宅 / 药浴池；游标异常落后不追溯补算。

const wkA = makeWeekStore({ idleMode: MODES.GARRISON })
const clockBeforeWeek = wkA.advanceWeekClock(WEEK_SECONDS - 1)
check('周钟：未满一周不结算', [clockBeforeWeek.settled, clockBeforeWeek.weeks], [0, []])
check('周钟：未满一周不碰封地 / 内宅 / 百艺', [wkA.calls.estate.length, wkA.calls.court.length, wkA.calls.art.length], [0, 0, 0])
check('周钟：未满一周也把时钟还原到当前秒', wkA.clockGameTime, WEEK_SECONDS - 1)

const clockWeek1 = wkA.advanceWeekClock(WEEK_SECONDS)
check('周钟：满第 1 周 ⇒ 结 1 次，周键 [1]', [clockWeek1.settled, clockWeek1.weeks], [1, [1]])
check('周钟：封地强制 S=0（patrolHours: 0）', wkA.calls.estate, [{ from: 0, days: 7, patrolHours: 0 }])
check('周钟：结算后游标 = 1、时钟还原到 now', [wkA.weekLoop.lastSettledWeek, wkA.clockGameTime], [1, WEEK_SECONDS])
const clockWeek1Again = wkA.advanceWeekClock(WEEK_SECONDS)
check('周钟：同一时刻重调幂等（不重复结算）', [clockWeek1Again.settled, wkA.calls.estate.length, wkA.calls.court.length], [0, 1, 1])

// 一次 tick 跨两周（8 现实秒的极端跳变 ⇒ 断档）：逐周结算、周键递增
const wkB = makeWeekStore({ idleMode: MODES.GARRISON })
const clockJump = wkB.advanceWeekClock(2 * WEEK_SECONDS + 100)
check('周钟：一次跳两周 ⇒ 结算 2 次，周键 [1, 2]', [clockJump.settled, clockJump.weeks], [2, [1, 2]])
check('周钟：两周封地块起点递增', wkB.calls.estate.map(x => x.from), [0, WEEK_SECONDS])
check('周钟：两周内宅末秒递增', wkB.calls.court.map(x => x[0]), [WEEK_SECONDS - 1, 2 * WEEK_SECONDS - 1])
check('周钟：结算后游标 = 2、时钟还原到 now', [wkB.weekLoop.lastSettledWeek, wkB.clockGameTime], [2, 2 * WEEK_SECONDS + 100])

// 游标异常落后（> MAX_WEEKS_PER_TICK = 3）：不追溯补算，直接对齐当前周
const wkGap = makeCursorStore(0)
const clockGap = wkGap.advanceWeekClock(10 * WEEK_SECONDS + 5)
check('周钟：游标落后超过上限 ⇒ 不追溯补算（0 次结算）', [clockGap.settled, wkGap.calls.estate.length], [0, 0])
check('周钟：游标直接对齐到当前周上界（11）', wkGap.weekLoop.lastSettledWeek, 11)

// 离家（探索 / 秘境）：主角活动全停，封地 + 内宅 + 药浴池照常
const wkAway = makeWeekStore({ idleMode: MODES.EXPLORATION })
const awayClock = wkAway.advanceWeekClock(WEEK_SECONDS)
check('周钟：探索中满一周仍结算', [awayClock.settled, awayClock.weeks], [1, [1]])
check('周钟：探索中封地 / 内宅照常', [wkAway.calls.estate.length, wkAway.calls.court.length], [1, 1])
check('周钟：探索中药浴池照常转（周末秒）', wkAway.calls.bath, [WEEK_SECONDS])
check(
  '周钟：探索中百艺 / 反哺 / 炼体 / 修炼 / 留宿全停',
  [wkAway.calls.art.length, wkAway.calls.feedback.length, wkAway.calls.body.length, wkAway.calls.spirit.length, wkAway.calls.meditate.length, wkAway.calls.evening.length],
  [0, 0, 0, 0, 0, 0]
)
check('周钟：探索中周游标照常前进', wkAway.weekLoop.lastSettledWeek, 1)
// away 摘要口径
const wkAway2 = makeWeekStore()
const awayRes = wkAway2.advanceWeekLoop(WEEK_SECONDS, { away: true })
check('周钟：away 摘要标 away=true、修炼秒数 0', [awayRes.away, awayRes.cultivationSeconds, awayRes.artCompletions], [true, 0, 0])

// ================= 十四、W3：时钟路由集成（真实 clock.js 钩子 + gameClock.advance） =================
//
// 目的：金丹档 tick 不再调 advanceDayLoop、day 钩子不再推进内宅 / 封地、hour 钩子不再留宿；
// 练气 / 筑基路径原样；满一周 settleWeek = 1 / stepDay = 0；突破进金丹对齐游标。

const makeClockRouteMock = (level = 11) => {
  const emptyCalls = () => ({
    dayLoop: [],
    weekClock: [],
    hour: [],
    court: [],
    estateDay: [],
    estateBlock: [],
    faction: 0,
    salary: [],
    stipends: [],
    bath: [],
    art: [],
    feedback: [],
    body: [],
    spirit: [],
    meditate: [],
    evening: [],
    injury: [],
    exploration: []
  })
  const rt = {
    level,
    clockGameTime: 0,
    idleMode: MODES.GARRISON,
    injuryUntilSeconds: 0,
    weekLoop: weekLoopState().weekLoop,
    energy: 0,
    arts: { selected: ['alchemy'] },
    availableWives: [],
    ascendedNoticeShown: true,
    offlineReport: null,
    saveCalls: 0,
    calls: emptyCalls(),
    saveData() {
      this.saveCalls += 1
    },
    syncDanLunNotice() {},
    expireNarratives() {},
    settleBathPool(t) {
      this.calls.bath.push(t)
    },
    advanceDayLoop(t) {
      this.calls.dayLoop.push(t)
    },
    advanceInjury(t) {
      this.calls.injury.push(t)
    },
    advanceExploration(t) {
      this.calls.exploration.push(t)
    },
    onInnerCourtHour(t) {
      this.calls.hour.push(t)
    },
    advanceInnerCourtDay(t, opts) {
      this.calls.court.push([t, opts ?? null])
    },
    advanceEstateDay(t) {
      this.calls.estateDay.push(t)
    },
    advanceFactionReal() {
      this.calls.faction += 1
    },
    onMonthlyReportBoundary() {},
    paySalaryUpTo(t) {
      this.calls.salary.push(t)
    },
    payWifeStipendsUpTo(t) {
      this.calls.stipends.push(t)
    },
    advanceEstateBlock(arg) {
      this.calls.estateBlock.push(arg)
      return { days: Number(arg?.days) || 0, settled: Number(arg?.days) || 0 }
    },
    settleArtWeek(art, opts) {
      this.calls.art.push([art, opts])
      return { completions: 0, roundsToCultivation: 0 }
    },
    grantArtFeedbackWeek(art, hours, opts) {
      this.calls.feedback.push([art, hours, opts])
      return 0
    },
    settleBodyWeek(rounds, opts) {
      this.calls.body.push([rounds, opts])
      return { absorbedCount: 0, gained: 0 }
    },
    gainSpirit(sec) {
      this.calls.spirit.push(sec)
      return 0
    },
    meditateInSlice(sec, opts) {
      this.calls.meditate.push([sec, opts])
      return { gained: 0 }
    },
    interactEvening(ids, opts) {
      this.calls.evening.push([ids.length, opts])
      return { success: true, results: [] }
    }
  }
  Object.defineProperty(rt, 'realmTier', {
    get() {
      return realmTierOf(this.level)
    },
    enumerable: true,
    configurable: true
  })
  rt.syncClockRealm = function () {
    return clockActions.syncClockRealm.call(this)
  }
  rt.alignWeekLoopCursor = function (now) {
    return weekLoopActions.alignWeekLoopCursor.call(this, now)
  }
  rt.advanceWeekClock = function (now) {
    this.calls.weekClock.push(now)
    return weekLoopActions.advanceWeekClock.call(this, now)
  }
  rt.advanceWeekLoop = weekLoopActions.advanceWeekLoop
  rt.resetCalls = function () {
    this.calls = emptyCalls()
    this.saveCalls = 0
  }
  return rt
}

const rt = makeClockRouteMock(11)
clearTimeScale()
clockState.currentTime = 0
clockActions.startClock.call(rt)
stopGameClock()

// 14-1 筑基档（对照）：tick 仍走 advanceDayLoop、逐小时吐药浴池、hour 钩子照旧
rt.resetCalls()
rt.level = 11
rt.idleMode = MODES.GARRISON
rt.clockGameTime = 0
clockState.currentTime = 0
const dFound = clockAdvance(1)
check('路由·筑基：1 现实秒 = 6 游戏小时', dFound, 6 * 3600)
check('路由·筑基：tick 走 advanceDayLoop', rt.calls.dayLoop, [21600])
check('路由·筑基：不调周引擎', rt.calls.weekClock, [])
check('路由·筑基：药浴池由 tick 逐次转', rt.calls.bath, [21600])
check('路由·筑基：hour 钩子照常（6 个整点）', rt.calls.hour.length, 6)
check('路由·筑基：day 钩子不触发（未跨天）', [rt.calls.court.length, rt.calls.estateDay.length], [0, 0])

// 14-2 切金丹：tick 改周引擎，逐日路径全停
rt.resetCalls()
rt.level = 21
rt.weekLoop = weekLoopState().weekLoop
rt.clockGameTime = 0
clockState.currentTime = 0
rt.syncClockRealm() // 筑基 → 金丹：0 秒对齐（无改动）
check('路由·切金丹：0 秒对齐不改游标、不落盘', [rt.weekLoop.lastSettledWeek, rt.saveCalls], [0, 0])

const coreTicks = []
for (let i = 0; i < 4; i += 1) coreTicks.push(clockAdvance(1))
check('路由·金丹：4 现实秒 = 1 游戏周（每次 42 游戏小时）', coreTicks, [151200, 151200, 151200, 151200])
check('路由·金丹：4 tick 后时钟落在第 1 周周末 604800', clockState.currentTime, 604800)
check('路由·金丹：一周 tick 4 次、settleWeek 只发生 1 次', [rt.calls.weekClock.length, rt.calls.estateBlock.length, rt.calls.court.length], [4, 1, 1])
check('路由·金丹：stepDay / advanceDayLoop 0 次', rt.calls.dayLoop, [])
check('路由·金丹：逐日 advanceEstateDay 0 次', rt.calls.estateDay, [])
check('路由·金丹：hour 钩子不再推进留宿（onInnerCourtHour 0 次）', rt.calls.hour, [])
check(
  '路由·金丹：day 钩子只留飞鹰门（7 天 7 次；内宅 / 封地逐日 0 次）',
  [rt.calls.faction, rt.calls.court.length, rt.calls.estateDay.length],
  [7, 1, 0]
)
check('路由·金丹：封地 7 天一块、S=0', rt.calls.estateBlock, [{ from: 0, days: 7, patrolHours: 0 }])
check('路由·金丹：内宅 7 天一块（末秒 / from 周首）', rt.calls.court, [[604799, { days: 7, fromSeconds: 0, silent: false }]])
check('路由·金丹：百艺每艺 1 次（28 轮）', rt.calls.art, [['alchemy', { rounds: 28 }]])
check('路由·金丹：反哺 21h', rt.calls.feedback, [['alchemy', 21, { week: 1 }]])
check('路由·金丹：炼体 1 次批量 35 轮', rt.calls.body, [[35, { offline: false }]])
check('路由·金丹：修炼 112h = 403200s', [rt.calls.spirit, rt.calls.meditate], [[403200], [[403200, { offline: false }]]])
check('路由·金丹：药浴池只在周末转一次（不是每 tick）', rt.calls.bath, [604800])
check('路由·金丹：周后游标 = 1、clockGameTime = 604800', [rt.weekLoop.lastSettledWeek, rt.clockGameTime], [1, 604800])

// 14-3 第 2 周：再走 4 个 tick 到周末 ⇒ 封地块从周首起
rt.resetCalls()
clockAdvance(1) // 756000
check('路由·金丹：第 2 周内未到周末不结算', [rt.calls.weekClock.length, rt.calls.estateBlock.length], [1, 0])
clockAdvance(1)
clockAdvance(1)
clockAdvance(1) // 1209600
check('路由·金丹：第 2 周满 ⇒ 再结 1 次，封地从 604800 起', rt.calls.estateBlock, [{ from: WEEK_SECONDS, days: 7, patrolHours: 0 }])
check('路由·金丹：第 2 周后游标 = 2', rt.weekLoop.lastSettledWeek, 2)

// 14-4 单个 tick 跨周界（从第 1 周内发车，落到第 2 周）：只结刚走完的第 1 周，时钟落 now
rt.resetCalls()
rt.weekLoop = weekLoopState().weekLoop
rt.clockGameTime = 504000
clockState.currentTime = 504000
const dCross = clockAdvance(1)
check('路由·金丹：单 tick 跨周界落点 = 655200', dCross, 151200)
check('路由·金丹：跨周只结第 1 周、封地从 0 起', rt.calls.estateBlock, [{ from: 0, days: 7, patrolHours: 0 }])
check('路由·金丹：药浴池推到周末 604800', rt.calls.bath, [604800])
check('路由·金丹：结算后时钟还原到 tick 落点', rt.clockGameTime, 655200)

// 14-5 探索中（核心）：周引擎照常跑、只结封地 / 内宅 / 药浴池，桂冈活动全停
rt.resetCalls()
rt.idleMode = MODES.EXPLORATION
rt.weekLoop = weekLoopState().weekLoop
rt.clockGameTime = 0
clockState.currentTime = 0
for (let i = 0; i < 4; i += 1) clockAdvance(1)
check('路由·金丹探索：探索推进每 tick 1 次', rt.calls.exploration.length, 4)
check('路由·金丹探索：封地 / 内宅各 1 块', [rt.calls.estateBlock.length, rt.calls.court.length], [1, 1])
check('路由·金丹探索：药浴池周末转 1 次', rt.calls.bath, [WEEK_SECONDS])
check(
  '路由·金丹探索：百艺 / 反哺 / 炼体 / 修炼 / 留宿 / 逐日循环全 0',
  [rt.calls.art.length, rt.calls.feedback.length, rt.calls.body.length, rt.calls.spirit.length, rt.calls.meditate.length, rt.calls.evening.length, rt.calls.dayLoop.length],
  [0, 0, 0, 0, 0, 0, 0]
)

// 14-6 突破进金丹那一刻：周游标对齐当前周（当前半周跳过，下个完整周起接管）
rt.idleMode = MODES.GARRISON
rt.level = 11
rt.weekLoop = { version: 1, lastSettledWeek: 2, plan: { artRounds: 28, bodyRounds: 35 } }
clockState.currentTime = 3 * WEEK_SECONDS + 200000
rt.clockGameTime = clockState.currentTime
rt.resetCalls()
rt.syncClockRealm() // 金丹 → 筑基（上一次同步是 core，不算进入）
check('路由·突破：切回筑基不动周游标', rt.weekLoop.lastSettledWeek, 2)
rt.level = 21
rt.syncClockRealm() // 筑基 → 金丹：对齐到第 4 周
check('路由·突破：进入金丹对齐游标到当前周（4）', rt.weekLoop.lastSettledWeek, 4)
check('路由·突破：对齐有改动 ⇒ 落盘 1 次（force）', rt.saveCalls, 1)
rt.resetCalls()
const skippedWeek4 = rt.advanceWeekClock(4 * WEEK_SECONDS)
check('路由·突破：被跳过的第 4 周周末不结算', [skippedWeek4.settled, rt.calls.estateBlock.length], [0, 0])
const nextWeek = rt.advanceWeekClock(5 * WEEK_SECONDS)
check('路由·突破：第 5 周起正常结算（周键 [5]）', [nextWeek.weeks, rt.calls.estateBlock.length], [[5], 1])
check('路由·突破：第 5 周封地从 4 × WEEK 起、S=0', rt.calls.estateBlock, [{ from: 4 * WEEK_SECONDS, days: 7, patrolHours: 0 }])

// ================= 十五、W4：百分比显示（方案 A，2026-12-23） =================
// 口径：界面滑杆按 0~100%，底层仍存整数轮；修炼 = 100% − 百艺% − 炼体%。
check('百分比：默认 28/35 轮 ⇒ 12.5% / 20.83% / 66.67%', planPercentsOf(DEFAULT_WEEK_PLAN), {
  artPct: 12.5,
  bodyPct: 20.83,
  cultivationPct: 66.67,
  artRounds: 28,
  bodyRounds: 35
})
check('百分比：全修炼 ⇒ 0 / 0 / 100%', planPercentsOf({ artRounds: 0, bodyRounds: 0 }), {
  artPct: 0,
  bodyPct: 0,
  cultivationPct: 100,
  artRounds: 0,
  bodyRounds: 0
})
check('百分比：百艺拉满 224 轮 ⇒ 100% / 0 / 0', planPercentsOf({ artRounds: 224, bodyRounds: 0 }), {
  artPct: 100,
  bodyPct: 0,
  cultivationPct: 0,
  artRounds: 224,
  bodyRounds: 0
})
check('百分比：炼体拉满 168 轮 ⇒ 0 / 100% / 0', planPercentsOf({ artRounds: 0, bodyRounds: 168 }), {
  artPct: 0,
  bodyPct: 100,
  cultivationPct: 0,
  artRounds: 0,
  bodyRounds: 168
})
check('百分比：7 轮百艺 = 3.13%（取 2 位）', planPercentsOf({ artRounds: 7, bodyRounds: 0 }), {
  artPct: 3.13,
  bodyPct: 0,
  cultivationPct: 96.87,
  artRounds: 7,
  bodyRounds: 0
})
check('百分比：越预算输入先规范化再算（64/120 ⇒ 28.57% / 71.43% / 0）', planPercentsOf({ artRounds: 100, bodyRounds: 120 }), {
  artPct: 28.57,
  bodyPct: 71.43,
  cultivationPct: 0,
  artRounds: 64,
  bodyRounds: 120
})
check(
  '百分比：多组计划三项百分比合计恒为 100',
  [{ artRounds: 0, bodyRounds: 0 }, { artRounds: 28, bodyRounds: 35 }, { artRounds: 64, bodyRounds: 120 }, { artRounds: 224, bodyRounds: 0 }, { artRounds: 7, bodyRounds: 13 }].map(p => {
    const r = planPercentsOf(p)
    return Math.round((r.artPct + r.bodyPct + r.cultivationPct) * 100) / 100
  }),
  [100, 100, 100, 100, 100]
)
check('百分比：默认 12.5% + 20.83% 反算回 28/35 轮', planFromPercents({ artPct: 12.5, bodyPct: 20.83 }), { artRounds: 28, bodyRounds: 35 })
check('百分比：空入参 ⇒ 0 / 0', planFromPercents({}), { artRounds: 0, bodyRounds: 0 })
check('百分比：缺炼体按 0', planFromPercents({ artPct: 12.5 }), { artRounds: 28, bodyRounds: 0 })
check('百分比：非数字 / 负数按 0 夹', planFromPercents({ artPct: -5, bodyPct: 'abc' }), { artRounds: 0, bodyRounds: 0 })
check('百分比：超 100 夹到 100（百艺 999% ⇒ 224 轮）', planFromPercents({ artPct: 999, bodyPct: 0 }), { artRounds: 224, bodyRounds: 0 })
check('百分比：百艺 1% 吸附 2 轮（2.24）', planFromPercents({ artPct: 1, bodyPct: 0 }).artRounds, 2)
check('百分比：炼体 1% 吸附 2 轮（1.68）', planFromPercents({ artPct: 0, bodyPct: 1 }).bodyRounds, 2)
check('百分比：炼体 2% 吸附 3 轮（3.36）', planFromPercents({ artPct: 0, bodyPct: 2 }).bodyRounds, 3)
check('百分比：各 50% ⇒ 112 轮 / 84 轮、修炼 0h', [planFromPercents({ artPct: 50, bodyPct: 50 }), cultivationSecondsOf(planFromPercents({ artPct: 50, bodyPct: 50 }))], [{ artRounds: 112, bodyRounds: 84 }, 0])
check('百分比：两项合计超 100% 先压百艺（60/60 ⇒ 89/101）', planFromPercents({ artPct: 60, bodyPct: 60 }), { artRounds: 89, bodyRounds: 101 })
check('百分比：100/100 ⇒ 百艺让位成 0 / 炼体 168', planFromPercents({ artPct: 100, bodyPct: 100 }), { artRounds: 0, bodyRounds: 168 })
const pctSamples = [DEFAULT_WEEK_PLAN, { artRounds: 0, bodyRounds: 0 }, { artRounds: 64, bodyRounds: 120 }, { artRounds: 224, bodyRounds: 0 }, { artRounds: 0, bodyRounds: 168 }, { artRounds: 12, bodyRounds: 34 }]
check(
  '百分比：轮 → 百分比 → 轮 往返与原计划一致',
  pctSamples.map(p => planFromPercents(planPercentsOf(p))),
  pctSamples.map(p => normalizeWeekPlan(p))
)
check(
  '百分比：任意百分比换算后不超 168h 预算',
  [{ artPct: 0, bodyPct: 0 }, { artPct: 12.5, bodyPct: 20.83 }, { artPct: 60, bodyPct: 60 }, { artPct: 100, bodyPct: 100 }, { artPct: 37, bodyPct: 41 }].map(p => allocatedSecondsOf(planFromPercents(p)) <= WEEK_SECONDS),
  [true, true, true, true, true]
)
check(
  '百分比：摘要三项小时数仍恒为 168h（百分比换算后）',
  [planFromPercents({ artPct: 12.5, bodyPct: 20.83 }), planFromPercents({ artPct: 37, bodyPct: 41 })].map(p => Math.abs(weekPlanSummaryOf(p).totalHours - 168) < 1e-6),
  [true, true]
)

// ================= 十六、W4：周报摘要与显示 getters =================
const wRep = makeWeekStore({ clockGameTime: 3 * WEEK_SECONDS + Math.floor(WEEK_SECONDS / 2) })
wRep.weekLoop = { ...weekLoopState().weekLoop, lastSettledWeek: 3 }
check('周报 getter：未结算时 weekReport = null', wRep.weekReport, null)
check('周报 getter：周中（第 4 周中段）⇒ 进度 50%', Math.round(wRep.weekProgressPct), 50)
check('周报 getter：currentWeek = 4', wRep.currentWeek, 4)
wRep.clockGameTime = 4 * WEEK_SECONDS - 1
check('周报 getter：周末最后一秒 ⇒ 进度 > 99.99 且 ≤ 100', wRep.weekProgressPct > 99.99 && wRep.weekProgressPct <= 100, true)
check('周报 getter：计划百分比默认 12.5 / 20.83 / 66.67', [wRep.weekPlanPercents.artPct, wRep.weekPlanPercents.bodyPct, wRep.weekPlanPercents.cultivationPct], [12.5, 20.83, 66.67])
check('周报 getter：计划摘要默认 21 / 35 / 112h', [wRep.weekPlanSummary.artHours, wRep.weekPlanSummary.bodyHours, wRep.weekPlanSummary.cultivationHours], [21, 35, 112])

// 16-1 结算写入摘要（只留最近一周、精简字段）
const wRep2 = makeWeekStore({ clockGameTime: 0 })
wRep2.weekLoop = { ...weekLoopState().weekLoop, lastSettledWeek: 0 }
wRep2.advanceWeekLoop(WEEK_SECONDS)
check('周报：结算后 state 留最近一周摘要（第 1 周）', [wRep2.weekLoop.report?.week, wRep2.weekLoop.report?.eveningTimes, wRep2.weekLoop.report?.away], [1, 3, false])
check('周报：摘要里百艺每艺只留精简三项', wRep2.weekLoop.report?.art?.alchemy, {
  completions: 0,
  roundsToCultivation: 0,
  blocked: null
})
check('周报：摘要不携带产物 / 材料明细（outputs / plan 不进 report.art）', [
  'outputs' in (wRep2.weekLoop.report?.art?.alchemy || {}),
  'plan' in (wRep2.weekLoop.report?.art?.alchemy || {})
], [false, false])
check('周报：摘要带计划 / 修炼秒数 / 灵力 / 体魄', [
  wRep2.weekLoop.report?.plan,
  wRep2.weekLoop.report?.cultivationSeconds,
  wRep2.weekLoop.report?.spirit,
  wRep2.weekLoop.report?.bodyGained
], [{ artRounds: 28, bodyRounds: 35 }, 403200, 448, 0])
const rRep = wRep2.advanceWeekLoop(WEEK_SECONDS)
check('周报：同周重入不覆盖摘要', [rRep.skipped, wRep2.weekLoop.report?.week], [true, 1])
check('周报：迁移原样保留 report', normalizeWeekLoopState({ version: 1, lastSettledWeek: 2, plan: { artRounds: 28, bodyRounds: 35 }, report: { week: 1 } }, 0).report.week, 1)
check('周报：迁移缺失 report ⇒ null', normalizeWeekLoopState(undefined, 0).report, null)

// 16-2 滑杆写入（百分比 → 吸附整数轮）与 getter 同口径
const wPct = makeWeekStore({ clockGameTime: 0 })
wPct.weekLoop = { ...weekLoopState().weekLoop, lastSettledWeek: 0 }
const p50 = wPct.setWeekPlan(planFromPercents({ artPct: 50, bodyPct: 50 }))
check('滑杆：50/50 ⇒ 写回 112 / 84 轮', p50, { artRounds: 112, bodyRounds: 84 })
check('滑杆：getter 百分比回到 50 / 50 / 0', [wPct.weekPlanPercents.artPct, wPct.weekPlanPercents.bodyPct, wPct.weekPlanPercents.cultivationPct], [50, 50, 0])
check('滑杆：摘要修炼 0h、标脏 1 次', [wPct.weekPlanSummary.cultivationHours, wPct.saves], [0, 1])
check('滑杆：写计划不动已存摘要（仍为 null）', wPct.weekLoop.report, null)

// ================= 十七、B 性能专项：周结算分片调度（2026-12-24） =================
//
// 目的：在线时钟把一周结算拆成相位、按预算让出主线程；**结果必须与同步
// `advanceWeekLoop` 逐位一致**（调用顺序 / 参数 / 周报 / 游标 / 落盘次数），
// 且落盘前能同步收尾、异常后可重来、溢出游标对齐与离家口径不变。

const sliceBusy = ms => {
  const t = performance.now()
  while (performance.now() - t < ms) {
    /* 故意占住主线程，逼出预算让出 */
  }
}
const makeSliceStore = patch => makeWeekStore({ idleMode: MODES.GARRISON, ...patch })

// 17-1 单周：同步 vs 分片 逐位一致
const slSync = makeSliceStore()
const slSyncOut = slSync.advanceWeekLoop(WEEK_SECONDS)
const slAsync = makeSliceStore()
const slSched = slAsync.scheduleWeekClock(WEEK_SECONDS)
const slDone = await slSched.done
check('周分片：单周 settled / weeks 与同步一致', [slDone.failed, slDone.settled, slDone.weeks], [false, 1, [1]])
check('周分片：各模块调用序列与参数逐位一致', slAsync.calls, slSync.calls)
check('周分片：周报 / 计划 / 游标与同步一致', slAsync.weekLoop, slSync.weekLoop)
check('周分片：落盘次数与时钟落点一致', [slAsync.saves, slAsync.clockGameTime], [1, slSync.clockGameTime])
check('周分片：结果摘要其余字段一致（去掉 art 逐条结果）', { ...slDone }, { settled: 1, weeks: [1], failed: false })

// 17-2 多周（一次跳两周）：同口径逐周结、周键递增
const slSync2 = makeSliceStore()
const slSync2Clock = slSync2.advanceWeekClock(2 * WEEK_SECONDS + 100)
const slAsync2 = makeSliceStore()
const slSched2 = slAsync2.scheduleWeekClock(2 * WEEK_SECONDS + 100)
const slDone2 = await slSched2.done
check('周分片：一次跨两周 ⇒ 结算 2 次、周键 [1,2]', slDone2.weeks, slSync2Clock.weeks)
check('周分片：跨两周调用序列一致', slAsync2.calls, slSync2.calls)
check('周分片：跨两周游标 / 时钟 / 落盘一致', [slAsync2.weekLoop.lastSettledWeek, slAsync2.clockGameTime, slAsync2.saves], [2, 2 * WEEK_SECONDS + 100, 2])

// 17-3 预算让出：相位超 8ms ⇒ schedule 返回时仍在飞；让出期间时钟还原到 now（不是周末前一秒）
const slSlow = makeSliceStore({
  advanceEstateBlock(arg) {
    sliceBusy(12)
    this.calls.estate.push(arg)
  }
})
const slSlowSched = slSlow.scheduleWeekClock(WEEK_SECONDS)
check('周分片：相位超预算 ⇒ schedule 返回后作业在飞', [slSlow.isWeekSettlementInFlight(), slSlowSched.queued], [true, 1])
check('周分片：让出期间 clockGameTime 还原到 now（不是 end − 1）', slSlow.clockGameTime, WEEK_SECONDS)
const slSlowDone = await slSlowSched.done
check('周分片：后续分片跑完（结果与同步一致，无重复结算）', [slSlowDone.failed, slSlowDone.weeks, slSlow.calls.estate.length, slSlow.calls.court.length, slSlow.saves], [false, [1], 1, 1, 1])
check('周分片：收尾后不在飞、时钟落在 now', [slSlow.isWeekSettlementInFlight(), slSlow.clockGameTime], [false, WEEK_SECONDS])

// 17-4 在飞时再来 tick：只更新 latestNow，同一作业续结新跨过的周
const slExt = makeSliceStore({
  advanceEstateBlock(arg) {
    sliceBusy(12)
    this.calls.estate.push(arg)
  }
})
const slExtFirst = slExt.scheduleWeekClock(WEEK_SECONDS)
const slExtSecond = slExt.scheduleWeekClock(2 * WEEK_SECONDS + 100)
const slExtDone = await slExtFirst.done
check('周分片：在飞 tick 复用同一 done（不起第二个作业）', slExtSecond.done === slExtFirst.done, true)
check('周分片：在飞 tick 新跨的周由同一作业续结 [1,2]', [slExtDone.weeks, slExt.weekLoop.lastSettledWeek, slExt.calls.estate.length], [[1, 2], 2, 2])
check('周分片：续结后时钟落在最新 now', slExt.clockGameTime, 2 * WEEK_SECONDS + 100)

// 17-5 落盘前同步收尾（finishWeekSettlementSync）：save:false 不多落盘、定时器不再重跑
const slFin = makeSliceStore({
  advanceEstateBlock(arg) {
    sliceBusy(12)
    this.calls.estate.push(arg)
  }
})
const slFinSched = slFin.scheduleWeekClock(WEEK_SECONDS)
check('周分片：收尾前在飞', slFin.isWeekSettlementInFlight(), true)
const slFinRet = slFin.finishWeekSettlementSync({ save: false })
check('周分片：finishWeekSettlementSync 收掉作业并 return true', [slFinRet, slFin.isWeekSettlementInFlight()], [true, false])
check('周分片：收尾后各模块调用与同步一致', slFin.calls, slSync.calls)
check('周分片：save:false ⇒ 不在收尾里落盘（由外层写盘统一带）', slFin.saves, 0)
check('周分片：收尾后游标 / 时钟正确', [slFin.weekLoop.lastSettledWeek, slFin.clockGameTime], [1, WEEK_SECONDS])
check('周分片：收尾后 done 立即 resolve', await slFinSched.done, { settled: 1, weeks: [1], failed: false })
await new Promise(resolve => setTimeout(resolve, 40))
check('周分片：收尾后残留定时器不会重复结算', [slFin.calls.estate.length, slFin.calls.court.length], [1, 1])

// 17-6 溢出对齐（游标落后 > MAX_WEEKS_PER_TICK）：不追溯补算、直接对齐当前周
const slGap = makeSliceStore()
const slGapSched = slGap.scheduleWeekClock(10 * WEEK_SECONDS + 5)
check('周分片：游标落后超上限 ⇒ 不排队结算', [slGapSched.queued, slGap.isWeekSettlementInFlight()], [0, false])
check('周分片：游标对齐到当前周上界（11）、0 次模块调用', [slGap.weekLoop.lastSettledWeek, slGap.calls.estate.length], [11, 0])
check('周分片：未排队时 done 直接空结果', await slGapSched.done, { settled: 0, weeks: [], failed: false })

// 17-7 离家（探索）：只有封地 / 内宅 / 药浴池，与同步一致
const slAwaySync = makeSliceStore({ idleMode: MODES.EXPLORATION })
slAwaySync.advanceWeekLoop(WEEK_SECONDS, { away: true })
const slAway = makeSliceStore({ idleMode: MODES.EXPLORATION })
const slAwayDone = await slAway.scheduleWeekClock(WEEK_SECONDS).done
check('周分片·离家：调用集合与同步 away 一致', slAway.calls, slAwaySync.calls)
check(
  '周分片·离家：百艺 / 炼体 / 修炼 / 留宿全 0、周游标照常推进',
  [slAway.calls.art.length, slAway.calls.body.length, slAway.calls.spirit.length, slAway.calls.evening.length, slAwayDone.weeks],
  [0, 0, 0, 0, [1]]
)

// 17-8 相位抛错：作业中止、游标不动、时钟还原、可按原口径重试
const slErr = makeSliceStore({
  settleArtWeek() {
    throw new Error('boom')
  }
})
const savedError = console.error
let slErrLogs = 0
console.error = () => {
  slErrLogs += 1
}
const slErrDone = await slErr.scheduleWeekClock(WEEK_SECONDS).done
console.error = savedError
check('周分片·出错：done 标 failed、不推进游标、不在飞', [slErrDone.failed, slErr.weekLoop.lastSettledWeek, slErr.isWeekSettlementInFlight()], [true, 0, false])
check('周分片·出错：只打印一次、时钟还原到 now', [slErrLogs, slErr.clockGameTime], [1, WEEK_SECONDS])

// 17-9 静态：落盘闸门 / 读档取消 / 时钟路由接了分片入口
const persistSrc = readFileSync(join(root, 'src/stores/modules/persistence.js'), 'utf8')
const clockSrc = readFileSync(join(root, 'src/stores/modules/clock.js'), 'utf8')
check(
  '周分片：落盘前同步收尾（persistSnapshot 调 finishWeekSettlementSync）',
  /isWeekSettlementInFlight\?\.\(\)[\s\S]{0,120}finishWeekSettlementSync\?\.\(\{ save: false \}\)/.test(persistSrc),
  true
)
check('周分片：读档 / 后台离线重放前收掉在飞作业', [
  /initializePlayer\(\) \{[\s\S]{0,400}cancelWeekSettlement\?\.\(\)/.test(persistSrc),
  /settleOfflineFromBackground[\s\S]{0,900}finishWeekSettlementSync\?\.\(\{ save: false \}\)/.test(persistSrc)
], [true, true])
check('周分片：时钟 tick 优先走 scheduleWeekClock', /typeof this\.scheduleWeekClock === 'function'/.test(clockSrc), true)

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
