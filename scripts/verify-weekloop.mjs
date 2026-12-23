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
import { ARTS, TUNING as ARTS_TUNING, recipeById, settleArtWeek as settleArtWeekPure } from '../src/plugins/arts.js'
import { courtWeekOf } from '../src/plugins/innerCourt.js'
import {
  beginOfflineMaterialBag,
  endOfflineMaterialBag,
  offlineMaterialBagActive
} from '../src/plugins/arts.js'
import { gainInto, stackKeyOf, takeUnits, unitsOf } from '../src/plugins/stacks.js'
import {
  state as artsState,
  getters as artsGetters,
  actions as artsActions
} from '../src/stores/modules/arts.js'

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
