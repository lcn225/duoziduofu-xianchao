/**
 * 子嗣人口层（批次 21 · 《模块二》§7.4.1，2026-12-07 设计稿 v2）
 *
 * 第 1 节（2026-12-23）：数据结构 + 触发判定 + 迁移折叠。
 *   · 孙辈起（代码 generation >= 2）且无灵根的凡人不再逐条建档，
 *     折叠为「(支脉, 代, 性别) × 周岁」计数 + 寿终到期队列 + 孕/休养到期队列。
 * 第 2 节（2026-12-23）：期望引擎 `advancePopulationLayer`（校准通过）。
 * 第 3 节（2026-12-23）：在线日结接入；`POPULATION_FOLD_ENABLED = true` 读档即折叠。
 * 第 4 节（2026-12-23）：轮盘 / 成就聚合——`counters` 存折叠出生的成就计数快照
 *   （与个体层计数器合并后判全族出生序号，轮盘抽数按档累计 `pendingByTier`）。
 * 第 5 节（2026-12-23）：离线块精算——引擎按日返回 `aliveByDay` / `workableByDay`，
 *   岗位结算按每日可上工数逐日排岗（`settlePopulationJobsOf` 的 `workableByDay` 模式）。
 *
 * 口径：
 *   · 触发 = 存活子嗣（个体层 + 人口层，不含村民 / 妻妾）> 800；单向（version=1 后不回退）。
 *   · 有灵根永不折叠；第 1 代（子辈，含凡人）保留。
 *   · 折叠时装备退回背包、岗位 / 词条 / 成就 id 丢弃；nextChildSeq / gacha 不动。
 *
 * 纯函数层：不 import Vue / Pinia / store。
 */
import {
  TUNING,
  GAME_SECONDS_PER_DAY,
  isAliveOffspringOf,
  offspringAgeYearsOf,
  offspringDeathSecondsOf,
  offspringLifespanOf,
  rollOffspring,
  rollOffspringGender,
  recoveryDaysOf,
  naturalChanceOf,
  fertilityWindowOf,
  familyJobOutputOf,
  familyJobExpectedBonusOf,
  familyJobAgeLimitsOf
} from './innerCourt.js'
import { OFFSPRING_EQUIP_SLOTS } from './offspringEquipment.js'
import {
  buildBirthCountersOf,
  birthCountersSnapshotOf,
  emptyBirthCountersSnapshotOf
} from './offspringAchievements.js'

/** 人口层存档版本：0 = 未启用，1 = 已启用（已折叠 / 已进入人口层） */
export const POPULATION_LAYER_VERSION = 1
/** 触发阈值：存活子嗣 > 800 */
export const POPULATION_LAYER_THRESHOLD = 800
/** 折叠的最小代码代：2 = 孙辈（子辈 = 1） */
export const POPULATION_LAYER_MIN_GENERATION = 2
/**
 * 读档迁移开关。第 3 节（2026-12-23）起为 true：读档时存活子嗣 > 800 自动折叠；
 * 第 1 节曾为 false（只落地数据结构与折叠纯函数），单测仍可传 `enabled: false` 关闭。
 */
export const POPULATION_FOLD_ENABLED = true

/** 人口层存档形状（新档默认 / 老档 deepMerge 兜底用；与 innerCourtData 字面量保持一致） */
export const emptyPopulationLayer = () => ({
  version: 0,
  /** 人口层存活人数（= cohorts 的 ages 求和） */
  totalAlive: 0,
  /** 折叠时已故的条目数（不逐人留记录） */
  totalDead: 0,
  /**
   * 按 `支脉|代` 累计的已故人数（家族树聚合节点「已故 X 人」，第 4 节 4-2）：
   * 折叠时已故的候选 + 引擎寿终到期都计在这里；老档 layer 无此键时按 0 处理。
   */
  deadByCohort: {},
  /** 岁内偏移（0..364）：每过 1 天 +1，满 365 岁平移一层年龄桶 */
  ageDays: 0,
  /** 受孕的随机舍入余量（可为负 = 提前支用），保证长期出生数无偏 */
  birthCarry: 0,
  /** 在孕队列：[{ at, branchNo, generation, count }]（at 到期即出生；不受人口上限影响），按 at 升序 */
  pregnancies: [],
  /** 产后休养队列：[{ at, branchNo, generation, count }]（在孕出生时入队；到期后夫妻重新可受孕） */
  recoveries: [],
  /**
   * 婚配到期队列：[{ at, branchNo, generation, count }]（男性出生时排定 `出生 + 14 年`），按 at 升序。
   * ⚠ 2026-12-23：不能用「年龄桶 ≥14 即婚配」——年龄桶按全局日历跨年平移，个体进入 14 桶时实际才 13~14 岁
   *   （平均早 0.5 年），每代都提前会让世代周转变快，自由增长下引擎多算 +8.8%（6 代 +35%）。
   */
  marryQueue: [],
  /** [{ branchNo, generation, gender, ages: { [周岁]: 人数 }, marriedAges: { [周岁]: 人数 }, phaseMean }] */
  cohorts: [],
  /** 寿终到期队列：[{ at, age, branchNo, generation, gender, count }]，按 at 升序 */
  deathQueue: [],
  /** 在孕 / 休养到期队列：[{ at, kind: 'pregnant' | 'recovering', branchNo, generation }]，按 at 升序 */
  pending: [],
  /** 人口层岗位人数：{ [jobId]: count }（第 3 节接管；迁移时清空，每日按人数重排） */
  jobs: {},
  /** 人口层岗位产出的余数记账（账房 0.5 灵石/天等；凑够 1 才入账） */
  jobProgress: { spiritual: 0, herbs: 0, forgeItems: 0 },
  /**
   * 折叠出生的成就计数快照（第 4 节，可序列化形状 = `birthCountersSnapshotOf`）：
   * 折叠掉的凡人不再有个体条目，出生序号 / 词条等全族计数靠它持久化；
   * 判定时的总计数器 = 个体层计数器 + 本快照（`mergeBirthCountersOf`）。
   */
  counters: emptyBirthCountersSnapshotOf()
})

/** 是否属于人口层折叠对象：代码代 >= 2 且无灵根 */
export const isPopulationCandidateOf = (child, minGeneration = POPULATION_LAYER_MIN_GENERATION) =>
  !!child &&
  (Number(child.generation) || 1) >= minGeneration &&
  !child.hasRoot

/** 存活子嗣数（逐条判活，含个体层 + 尚未折叠的条目） */
export const aliveOffspringCountOf = (list = []) =>
  (list || []).reduce((n, child) => n + (isAliveOffspringOf(child) ? 1 : 0), 0)

/** 是否触发人口层：存活子嗣 > 阈值 */
export const shouldFoldOffspringIntoPopulation = (
  list = [],
  { threshold = POPULATION_LAYER_THRESHOLD } = {}
) => aliveOffspringCountOf(list) > threshold

const cohortKeyOf = (branchNo, generation, gender) => `${branchNo}|${generation}|${gender}`

/**
 * 把孙辈起的无灵根凡人折叠进人口层（纯函数，不改入参的 kept 条目，只改被折叠条目的 equipment 槽）。
 *
 * ⚠ `child.equipment[slot] = null` 会就地清空被折叠条目的装备槽 —— 调用方随后把
 *   `returnedItems` 里的物品加回背包，并把 `kept` 写回 `offspring.list`。
 *
 * @returns {{
 *   triggered: boolean,
 *   population: object|null,
 *   kept: object[],
 *   removedIds: string[],
 *   removedCount: number,
 *   returnedItems: Array<{ childId: string, slot: string, item: object }>
 * }}
 */
export const foldOffspringIntoPopulation = (
  children = [],
  nowGameSeconds = 0,
  { threshold = POPULATION_LAYER_THRESHOLD, minGeneration = POPULATION_LAYER_MIN_GENERATION } = {}
) => {
  const list = Array.isArray(children) ? children : []
  const now = Number(nowGameSeconds) || 0
  if (!shouldFoldOffspringIntoPopulation(list, { threshold })) {
    return {
      triggered: false,
      population: null,
      kept: list,
      removedIds: [],
      removedCount: 0,
      returnedItems: []
    }
  }

  const layer = emptyPopulationLayer()
  const cohortMap = new Map()
  const deathMap = new Map()
  const pending = []
  const marryMap = new Map()
  const kept = []
  const foldedChildren = []
  const removedIds = []
  const returnedItems = []
  let totalAlive = 0
  let totalDead = 0

  for (const child of list) {
    if (!child || !isPopulationCandidateOf(child, minGeneration)) {
      kept.push(child)
      continue
    }
    foldedChildren.push(child)
    removedIds.push(child.id)

    // 无灵根可穿凡品装备：折叠时退回背包，不随凡人进人口层
    if (child.equipment && typeof child.equipment === 'object') {
      for (const slot of OFFSPRING_EQUIP_SLOTS) {
        const item = child.equipment[slot]
        if (!item) continue
        returnedItems.push({ childId: child.id, slot, item })
        child.equipment[slot] = null
      }
    }

    const branchNo = Number(child.branchNo) || 0
    const generation = Number(child.generation) || 1
    const gender = child.gender === 'female' ? 'female' : 'male'

    if (!isAliveOffspringOf(child)) {
      totalDead += 1
      // 第 4 节 4-2：已故者只计数，但要能归属到「支脉 × 代」聚合节点的「已故 X 人」
      const dkey = `${branchNo}|${generation}`
      layer.deadByCohort[dkey] = (layer.deadByCohort[dkey] || 0) + 1
      continue
    }

    const realAgeYears = Math.max(Number(offspringAgeYearsOf(child, now)) || 0, 0)
    const age = Math.max(Math.floor(realAgeYears), 0)
    const ageFrac = realAgeYears - age
    const key = cohortKeyOf(branchNo, generation, gender)
    let cohort = cohortMap.get(key)
    if (!cohort) {
      cohort = { branchNo, generation, gender, ages: {}, marriedAges: {}, phaseMean: 0, _phaseSum: 0, _count: 0 }
      cohortMap.set(key, cohort)
    }
    cohort.ages[age] = (cohort.ages[age] || 0) + 1
    // 出生位相（负值：折叠时刻引擎 frac = 0，真实年龄还差一个岁内小数）
    cohort._phaseSum += -ageFrac * POP_DAYS_PER_YEAR
    cohort._count += 1
    totalAlive += 1

    if (gender === 'male') {
      if (child.spouse) {
        cohort.marriedAges[age] = (cohort.marriedAges[age] || 0) + 1
        const status = child.spouseStatus
        if (status === 'pregnant' || status === 'recovering') {
          pending.push({
            at: Number(child.spouseStatusEndTime) || now,
            kind: status,
            branchNo,
            generation
          })
        }
      } else {
        // 未婚男性：从「当前满 14 岁」或「将来满 14 岁」那一刻排定婚配
        const birthAt = Number(child.birthTime)
        const at = Number.isFinite(birthAt)
          ? Math.max(birthAt + POPULATION_MARRY_AGE * POP_YEAR_SECONDS, now, 0)
          : now
        const mkey = `${Math.round(at)}|${branchNo}|${generation}`
        const hit = marryMap.get(mkey)
        if (hit) hit.count += 1
        else marryMap.set(mkey, { at, branchNo, generation, count: 1 })
      }
    }

    // 凡人寿元不随境界变化 ⇒ 到期时刻可直接预计算；同刻同桶合并计数。
    // `age` = 寿终时所在周岁桶（引擎按它从 ages / marriedAges 扣减）。
    const deathAt = offspringDeathSecondsOf(child)
    if (deathAt != null) {
      const lifeYears = Math.max(
        Math.floor(Number(offspringLifespanOf(child)) || TUNING.lifecycle.mortalLifespan || 80),
        0
      )
      const dkey = `${Math.round(deathAt)}|${lifeYears}|${branchNo}|${generation}|${gender}`
      const hit = deathMap.get(dkey)
      if (hit) hit.count += 1
      else deathMap.set(dkey, { at: deathAt, age: lifeYears, branchNo, generation, gender, count: 1 })
    }
  }

  layer.version = POPULATION_LAYER_VERSION
  layer.totalAlive = totalAlive
  layer.totalDead = totalDead
  layer.cohorts = [...cohortMap.values()].map(c => {
    const { _phaseSum, _count, ...rest } = c
    return { ...rest, phaseMean: _count > 0 ? _phaseSum / _count : 0 }
  })
  layer.deathQueue = [...deathMap.values()].sort((a, b) => a.at - b.at)
  layer.pending = pending.sort((a, b) => a.at - b.at)
  layer.marryQueue = [...marryMap.values()].sort((a, b) => a.at - b.at)
  // 第 4 节：折叠出生（含已故）的成就计数快照 —— 折叠前这些条目本来计在个体层计数器里，
  // 折完必须原样接过来，否则全族出生序号会倒退
  layer.counters = birthCountersSnapshotOf(buildBirthCountersOf(foldedChildren))

  return {
    triggered: true,
    population: layer,
    kept,
    removedIds,
    removedCount: removedIds.length,
    returnedItems
  }
}

/** 人口层存活人数（口径 = totalAlive，缺失时按 cohorts 求和） */
export const populationAliveCountOf = layer => {
  if (!layer || typeof layer !== 'object') return 0
  if (Number.isFinite(Number(layer.totalAlive))) return Math.max(Number(layer.totalAlive), 0)
  let total = 0
  for (const cohort of layer.cohorts || []) {
    for (const n of Object.values(cohort?.ages || {})) total += Math.max(Number(n) || 0, 0)
  }
  return total
}

/** 人口层按代 × 支脉的存活汇总（给 UI 汇总行 / 断言用） */
export const populationSummaryOf = layer => {
  const byGeneration = {}
  let total = 0
  for (const cohort of layer?.cohorts || []) {
    const generation = Number(cohort?.generation) || 0
    let count = 0
    for (const n of Object.values(cohort?.ages || {})) count += Math.max(Number(n) || 0, 0)
    if (!count) continue
    byGeneration[generation] = (byGeneration[generation] || 0) + count
    total += count
  }
  return { total, byGeneration }
}

/**
 * 人口层「列表汇总行」用的完整摘要（第 4 节 4-3）：
 * 性别 / 已婚 / 已故 / 按代拆分，子嗣名册只列个体层，人口层只用这一行汇总。
 * 与 `populationSummaryOf` 分开：后者只给 sim 校准与断言读 `{ total, byGeneration }`。
 */
export const populationListSummaryOf = layer => {
  const byGeneration = {}
  const deadByGeneration = {}
  let alive = 0
  let male = 0
  let female = 0
  let married = 0
  for (const cohort of layer?.cohorts || []) {
    const generation = Number(cohort?.generation) || 0
    let count = 0
    for (const n of Object.values(cohort?.ages || {})) count += Math.max(Number(n) || 0, 0)
    if (!count) continue
    alive += count
    if (cohort?.gender === 'female') female += count
    else {
      male += count
      for (const n of Object.values(cohort?.marriedAges || {})) {
        married += Math.max(Number(n) || 0, 0)
      }
    }
    byGeneration[generation] = (byGeneration[generation] || 0) + count
  }
  const deadByCohort =
    layer?.deadByCohort && typeof layer.deadByCohort === 'object' ? layer.deadByCohort : {}
  let dead = 0
  for (const key of Object.keys(deadByCohort)) {
    const generation = Number(String(key).split('|')[1]) || 0
    const n = Math.max(Number(deadByCohort[key]) || 0, 0)
    if (!n) continue
    dead += n
    deadByGeneration[generation] = (deadByGeneration[generation] || 0) + n
  }
  return { alive, male, female, married, dead, byGeneration, deadByGeneration }
}

// ================= 期望引擎（第 2 节，2026-12-23）=================

/** 婚配年龄（岁）—— 与 `TUNING.growth.boundaries.mortal` 的「青年」边界 14 岁对齐 */
export const POPULATION_MARRY_AGE = 14

/** 一对凡人夫妻的平均生育周期（天）= 孕期 280 + 产后休养 234 + 受孕等待 1/p */
export const populationCycleDaysOf = () =>
  (Number(TUNING.pregnancy?.days) || 280) +
  recoveryDaysOf('mortal') +
  1 / Math.max(naturalChanceOf('mortal'), 1e-9)

/**
 * 已婚男性的育龄有效窗口边界（按男性年龄近似）：
 *   婚配 14 岁 · 配偶入府 16~22 岁（`TUNING.lifecycle.ageRange`）· 配偶育龄终点 50。
 *   配偶在 50 岁停育 ⇒ 男性年龄 = 14 + (50 - 入府年龄) ∈ [42, 48]；均值 45。
 *   衰减段（配偶 35 岁起）对总量影响 < 1%（受孕等待仅占周期 0.6%），按满系数处理。
 *
 * ⚠ 2026-12-23：边界必须再往前扣一个**孕期**（`birthLag`）。
 *   逐人模型里「受孕在育龄终点前、但出生落在终点之后」的孕胎会被作废（`birthAge >= window.end` 直接 break）；
 *   引擎是「受孕即入队、280 天后必然出生」，若不扣孕期，每对夫妻会多出 ~0.5 胎（+2.4%）。
 */
export const populationFertileBoundsOf = (pregDays = null) => {
  const end = Number(fertilityWindowOf('mortal').end) || 50
  const [lo, hi] = TUNING.lifecycle.ageRange || [16, 22]
  const lagDays = Number(pregDays != null ? pregDays : TUNING.pregnancy?.days) || 280
  const lag = lagDays / 365
  return {
    fullEnd: POPULATION_MARRY_AGE + end - hi - lag,
    zeroAt: POPULATION_MARRY_AGE + end - lo - lag
  }
}

/** 一名已婚男性在该年龄的「有效夫妻」权重（1 = 满系数，0 = 已出育龄，中间线性） */
export const populationFertileWeightOf = (maleAgeYears, bounds = null) => {
  const age = Number(maleAgeYears)
  if (!Number.isFinite(age) || age < POPULATION_MARRY_AGE) return 0
  const b = bounds || populationFertileBoundsOf()
  if (age <= b.fullEnd) return 1
  if (age >= b.zeroAt) return 0
  return (b.zeroAt - age) / (b.zeroAt - b.fullEnd)
}

const POP_DAYS_PER_YEAR = 365
const POP_YEAR_SECONDS = POP_DAYS_PER_YEAR * GAME_SECONDS_PER_DAY

const cloneLayerOf = layerInput => {
  const base = emptyPopulationLayer()
  const src = layerInput && typeof layerInput === 'object' ? layerInput : {}
  const ageDays = ((Number(src.ageDays) || 0) % POP_DAYS_PER_YEAR + POP_DAYS_PER_YEAR) % POP_DAYS_PER_YEAR
  const rawCarry = Number(src.birthCarry) || 0
  return {
    ...base,
    ...src,
    version: Number(src.version) || 0,
    totalAlive: Math.max(Number(src.totalAlive) || 0, 0),
    totalDead: Math.max(Number(src.totalDead) || 0, 0),
    deadByCohort: { ...(src.deadByCohort || {}) },
    ageDays,
    birthCarry: rawCarry,
    cohorts: (Array.isArray(src.cohorts) ? src.cohorts : []).map(c => ({
      branchNo: Number(c?.branchNo) || 0,
      generation: Number(c?.generation) || 1,
      gender: c?.gender === 'female' ? 'female' : 'male',
      ages: { ...(c?.ages || {}) },
      marriedAges: { ...(c?.marriedAges || {}) },
      phaseMean: Number.isFinite(Number(c?.phaseMean)) ? Number(c.phaseMean) : 0
    })),
    deathQueue: (Array.isArray(src.deathQueue) ? src.deathQueue : []).map(d => ({ ...d })),
    pending: (Array.isArray(src.pending) ? src.pending : []).map(p => ({ ...p })),
    marryQueue: (Array.isArray(src.marryQueue) ? src.marryQueue : []).map(m => ({ ...m })),
    pregnancies: (Array.isArray(src.pregnancies) ? src.pregnancies : []).map(p => ({ ...p })),
    recoveries: (Array.isArray(src.recoveries) ? src.recoveries : []).map(r => ({ ...r })),
    jobs: { ...(src.jobs || {}) },
    jobProgress: {
      spiritual: Number(src.jobProgress?.spiritual) || 0,
      herbs: Number(src.jobProgress?.herbs) || 0,
      forgeItems: Number(src.jobProgress?.forgeItems) || 0
    },
    counters: birthCountersSnapshotOf(src.counters || emptyBirthCountersSnapshotOf())
  }
}

const findCohortOf = (layer, branchNo, generation, gender) =>
  layer.cohorts.find(
    c => c.branchNo === branchNo && c.generation === generation && c.gender === gender
  ) || null

const ensureCohortOf = (layer, branchNo, generation, gender) => {
  let cohort = findCohortOf(layer, branchNo, generation, gender)
  if (!cohort) {
    cohort = { branchNo, generation, gender, ages: {}, marriedAges: {}, phaseMean: 0 }
    layer.cohorts.push(cohort)
  }
  return cohort
}

const sumOfBuckets = buckets => {
  let total = 0
  for (const key of Object.keys(buckets)) total += Math.max(Number(buckets[key]) || 0, 0)
  return total
}

/**
 * 从年龄桶里扣 `count` 人：优先目标桶，错位 ±3 岁兜底（全局岁内偏移导致 ≤1 岁误差）。
 * @returns 实际扣掉的人数
 */
const removeCountFromBuckets = (buckets, targetAge, count) => {
  let left = Math.max(Math.floor(Number(count) || 0), 0)
  let removed = 0
  const takeFrom = key => {
    if (left <= 0) return
    const v = Math.max(Number(buckets[key]) || 0, 0)
    if (v <= 0) return
    const take = Math.min(v, left)
    const rest = v - take
    if (rest > 0) buckets[key] = rest
    else delete buckets[key]
    left -= take
    removed += take
  }
  for (const delta of [0, 1, -1, 2, -2, 3, -3]) {
    if (left <= 0) break
    takeFrom(targetAge + delta)
  }
  return removed
}

/** 年龄桶整体 +1 岁（跨年时调用；已婚桶同步平移） */
const shiftAgesOf = layer => {
  for (const cohort of layer.cohorts) {
    const ages = {}
    for (const key of Object.keys(cohort.ages)) {
      const n = Math.max(Number(cohort.ages[key]) || 0, 0)
      if (n > 0) ages[Number(key) + 1] = (ages[Number(key) + 1] || 0) + n
    }
    cohort.ages = ages
    const marriedAges = {}
    for (const key of Object.keys(cohort.marriedAges)) {
      const n = Math.max(Number(cohort.marriedAges[key]) || 0, 0)
      if (n > 0) marriedAges[Number(key) + 1] = (marriedAges[Number(key) + 1] || 0) + n
    }
    cohort.marriedAges = marriedAges
  }
}

/** 按 at 升序插入死亡条目（新出生条目 at 单调递增，通常插在靠近队尾的位置） */
const pushDeathEntry = (layer, entry) => {
  const list = layer.deathQueue
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (Number(list[mid].at) <= entry.at) lo = mid + 1
    else hi = mid
  }
  list.splice(lo, 0, entry)
}

/** 按 at 升序插入队列条目（死亡 / 婚配 / 在孕 / 休养队列共用） */
const pushQueueEntry = (list, entry) => {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (Number(list[mid].at) <= entry.at) lo = mid + 1
    else hi = mid
  }
  list.splice(lo, 0, entry)
}

/**
 * 把一个**无灵根**出生直接记进人口层（不抽卡、不改 gacha）：
 * 0 岁桶 + totalAlive + 寿终队列 +（男性）14 年婚配队列 + 出生位相均值。
 * 供期望引擎的 `deliverOne` 与个体层 `deliverGrandchild`（折叠出生）共用。
 */
const insertCohortBirthInto = (
  layer,
  { branchNo = 0, generation = 1, gender = 'male', at = 0, maxBreedGeneration = Infinity, lifespanYears = null }
) => {
  const g = gender === 'female' ? 'female' : 'male'
  const lifeYears = Math.max(
    Math.floor(Number(lifespanYears != null ? lifespanYears : TUNING.lifecycle?.mortalLifespan) || 80),
    0
  )
  const cohort = ensureCohortOf(layer, branchNo, generation, g)
  // 出生位相：当日岁内偏移（年龄桶按它校正「实际年龄 = 桶 + frac − phaseMean/365」）
  const cntBefore = sumOfBuckets(cohort.ages)
  layer.ageDays = ((Number(layer.ageDays) % POP_DAYS_PER_YEAR) + POP_DAYS_PER_YEAR) % POP_DAYS_PER_YEAR
  const phaseDays = layer.ageDays
  cohort.phaseMean =
    cntBefore > 0 ? (cohort.phaseMean * cntBefore + phaseDays) / (cntBefore + 1) : phaseDays
  cohort.ages[0] = (cohort.ages[0] || 0) + 1
  layer.totalAlive += 1
  pushQueueEntry(layer.deathQueue, {
    at: at + lifeYears * POP_YEAR_SECONDS,
    age: lifeYears,
    branchNo,
    generation,
    gender: g,
    count: 1
  })
  // 男性 14 年后婚配（按出生时刻精确排期，不再靠年龄桶 ≥14 近似）
  if (g === 'male' && generation <= maxBreedGeneration) {
    pushQueueEntry(layer.marryQueue, {
      at: at + POPULATION_MARRY_AGE * POP_YEAR_SECONDS,
      branchNo,
      generation,
      count: 1
    })
  }
}

const pruneLayerOf = layer => {
  for (const cohort of layer.cohorts) {
    for (const key of Object.keys(cohort.ages)) {
      if (!Number(cohort.ages[key])) delete cohort.ages[key]
    }
    for (const key of Object.keys(cohort.marriedAges)) {
      if (!Number(cohort.marriedAges[key])) delete cohort.marriedAges[key]
    }
  }
  layer.cohorts = layer.cohorts.filter(
    c => Object.keys(c.ages).length > 0 || Object.keys(c.marriedAges).length > 0
  )
}

/**
 * 人口层期望推进器（在线逐日 / 离线块共用）。
 *
 * 每天依次处理：寿终到期 → 在途孕/休养到期 → 年龄推进 → 婚配（≥14 岁未婚转已婚）
 * → 受孕（有效夫妻数 × 1/周期，随机舍入取整）→ 出生（抽母亲位阶 → `rollOffspring` 同源）。
 *
 * · 灵根出生**不进人口层**（由调用方物化进个体层），只出现在返回的 `births` 里；
 * · 无灵根出生进 `(支脉, 代, 性别)` cohort 的 0 岁桶 + 期望寿命寿终队列；
 * · `gacha` 状态按**全部出生**维护（含无灵根），保底同源；
 * · 人口满（`totalAlive >= populationCap`）不再婚配 / 受孕，但已在途的孕（含迁移 pending）照常出生；
 * · 迁移 `pending` 是一次性事件：到期即出队（已孕 → 出生 + 入休养队列；休养 → 直接丢弃）；
 * · 不改入参：返回新的 layer + births + deaths + gacha。
 *
 * @returns {{
 *   layer: object,
 *   births: Array<{ at:number, branchNo:number, generation:number, gender:'male'|'female', hasRoot:boolean, rank:number, roll:object }>,
 *   deaths: number,
 *   married: number,
 *   gacha: { totalDraws:number, pityNoRoot:number },
 *   cappedDays: number,
 *   aliveByDay: number[],
 *   workableByDay: number[]
 * }}
 */
export const advancePopulationLayer = (layerInput, opts = {}) => {
  const {
    fromSeconds = 0,
    toSeconds = 0,
    populationCap = Infinity,
    /** 只允许「父亲代 ≤ 此值」的男性婚配/受孕（模拟/断言做单代对比用；生产不传 = 不限） */
    breedMaxGeneration = Infinity,
    gacha: gachaIn = null,
    rootBonus = 0,
    rng = Math.random
  } = opts
  const layer = cloneLayerOf(layerInput)
  const gacha = {
    totalDraws: Math.max(Math.floor(Number(gachaIn?.totalDraws) || 0), 0),
    pityNoRoot: Math.max(Math.floor(Number(gachaIn?.pityNoRoot) || 0), 0)
  }
  const bounds = populationFertileBoundsOf()
  const ranks = TUNING.breeding?.mortalSpouseRanks || [1, 2, 3]
  const lifespanYears = Number(TUNING.lifecycle?.mortalLifespan) || 80
  const pregDays = Number(TUNING.pregnancy?.days) || 280
  const recoveryDays = recoveryDaysOf('mortal')
  const conceptionChance = naturalChanceOf('mortal')
  const cap = Number.isFinite(Number(populationCap)) ? Number(populationCap) : Infinity
  const maxBreedGen = Number.isFinite(Number(breedMaxGeneration))
    ? Number(breedMaxGeneration)
    : Infinity
  const fromDay = Math.floor((Number(fromSeconds) || 0) / GAME_SECONDS_PER_DAY)
  const toDay = Math.floor((Number(toSeconds) || 0) / GAME_SECONDS_PER_DAY)
  const births = []
  let deaths = 0
  let married = 0
  let cappedDays = 0
  /**
   * 第 5 节（离线块精算）：每天结束后的存活人口与可上工凡人数（与 `fromDay+1..toDay` 逐日对应）。
   * `aliveByDay[i]` = 第 i+1 天 00:00 日结后的 `layer.totalAlive`；
   * `workableByDay[i]` = 同日按 `populationWorkableCountOf` 算的可上工期望人数（岗位逐日排岗用）。
   */
  const aliveByDay = []
  const workableByDay = []

  /** 按 at 升序插入队列条目 */
  const pushSorted = pushQueueEntry

  /** 出生结算（孕期到期 / 迁移在途事件共用）：抽母亲位阶 → rollOffspring → 无灵根入层 + 寿终队列 */
  const deliverOne = (branchNo, fatherGeneration, at) => {
    const rank = ranks[Math.min(Math.floor(rng() * ranks.length), ranks.length - 1)]
    const roll = rollOffspring({
      rank,
      fatherTier: 'mortal',
      totalDraws: gacha.totalDraws,
      pityNoRoot: gacha.pityNoRoot,
      rootBonus,
      rng
    })
    gacha.totalDraws += 1
    gacha.pityNoRoot = roll.hasRoot ? 0 : gacha.pityNoRoot + 1
    const gender = rollOffspringGender(rng)
    const generation = fatherGeneration + 1
    births.push({ at, branchNo, generation, gender, hasRoot: roll.hasRoot, rank, roll })
    if (roll.hasRoot) return
    insertCohortBirthInto(layer, {
      branchNo,
      generation,
      gender,
      at,
      maxBreedGeneration: maxBreedGen,
      lifespanYears
    })
  }

  for (let d = fromDay + 1; d <= toDay; d += 1) {
    const t = d * GAME_SECONDS_PER_DAY

    // 1) 寿终到期：从 cohort 桶里扣人（已婚男性同步扣已婚桶）
    while (layer.deathQueue.length && Number(layer.deathQueue[0].at) <= t) {
      const item = layer.deathQueue.shift()
      const n = Math.max(Math.floor(Number(item.count) || 0), 0)
      if (!n) continue
      const cohort = findCohortOf(
        layer,
        Number(item.branchNo) || 0,
        Number(item.generation) || 1,
        item.gender === 'female' ? 'female' : 'male'
      )
      if (cohort) {
        removeCountFromBuckets(cohort.ages, Number(item.age) || 0, n)
        if (cohort.gender === 'male') {
          const marriedNow = sumOfBuckets(cohort.marriedAges)
          if (marriedNow > 0) {
            removeCountFromBuckets(cohort.marriedAges, Number(item.age) || 0, Math.min(n, marriedNow))
          }
        }
      }
      layer.totalAlive = Math.max(layer.totalAlive - n, 0)
      layer.totalDead += n
      deaths += n
      // 第 4 节 4-2：寿终按「支脉 × 代」归属，供家族树聚合节点显示已故数
      const dkey = `${Number(item.branchNo) || 0}|${Number(item.generation) || 1}`
      layer.deadByCohort[dkey] = (layer.deadByCohort[dkey] || 0) + n
    }

    // 2) 年龄推进（满 365 天跨年平移）——必须早于当日出生，出生才落在 0 岁桶
    layer.ageDays += 1
    if (layer.ageDays >= POP_DAYS_PER_YEAR) {
      layer.ageDays -= POP_DAYS_PER_YEAR
      shiftAgesOf(layer)
    }
    const frac = layer.ageDays / POP_DAYS_PER_YEAR

    // 3) 在途孕 / 休养到期：
    //    · `pregnancies`（引擎自带在孕队列）：到期出生，产后进入 `recoveries`（234 天后重新可受孕）
    //    · `pending`（迁移带入的一次性事件）：已怀的出生、休养的直接丢弃
    //    已在孕的出生都不受人口上限影响（与逐人「人口上限只拦新受孕」一致）
    while (layer.pregnancies.length && Number(layer.pregnancies[0].at) <= t) {
      const item = layer.pregnancies.shift()
      const n = Math.max(Math.floor(Number(item.count) || 0), 0)
      for (let i = 0; i < n; i += 1) {
        deliverOne(Number(item.branchNo) || 0, Number(item.generation) || 1, t)
      }
      if (n > 0) {
        pushSorted(layer.recoveries, {
          at: t + recoveryDays * GAME_SECONDS_PER_DAY,
          branchNo: Number(item.branchNo) || 0,
          generation: Number(item.generation) || 1,
          count: n
        })
      }
    }
    //    ⚠ 用严格小于：逐人模型里休养到期当天只清状态、次日才掷受孕（`advanceOffspringBreeding` 同口径），
    //    引擎若在到期当天就恢复可受孕，每个周期少 1 天（约 +0.19%）。
    while (layer.recoveries.length && Number(layer.recoveries[0].at) < t) {
      layer.recoveries.shift()
    }
    while (layer.pending.length && Number(layer.pending[0].at) <= t) {
      const item = layer.pending.shift()
      if (item.kind === 'pregnant') {
        const n = Math.max(Math.floor(Number(item.count) || 1), 0)
        for (let i = 0; i < n; i += 1) {
          deliverOne(Number(item.branchNo) || 0, Number(item.generation) || 1, t)
        }
        // 迁移带入的已孕：生完同样产后休养 234 天（与引擎自带在孕、逐人模型一致），否则次日就能再受孕
        if (n > 0) {
          pushSorted(layer.recoveries, {
            at: t + recoveryDays * GAME_SECONDS_PER_DAY,
            branchNo: Number(item.branchNo) || 0,
            generation: Number(item.generation) || 1,
            count: n
          })
        }
      }
    }

    // 4) 婚配：到期的未婚男性转已婚。
    //    ⚠ 人口上限同样拦新的婚配（逐人模型 / 生产 `advanceOffspringBreeding` 口径：满了不再娶），
    //      但队列条目**留着** —— 人口回落腾出名额后照常婚配（`break` 不出队）。
    //    ⚠ 只让「还活着的未婚男性」成婚：`ages − marriedAges` = 活着的未婚人数，
    //      队列条目里的 count 不会因早亡扣减，所以在这里钳住（否则会给死人办喜事）。
    while (layer.marryQueue.length && Number(layer.marryQueue[0].at) <= t) {
      if (layer.totalAlive >= cap) break
      const item = layer.marryQueue.shift()
      const n = Math.max(Math.floor(Number(item.count) || 0), 0)
      if (!n) continue
      const cohort = findCohortOf(layer, Number(item.branchNo) || 0, Number(item.generation) || 1, 'male')
      if (!cohort) continue
      const unmarried = Math.max(sumOfBuckets(cohort.ages) - sumOfBuckets(cohort.marriedAges), 0)
      const take = Math.min(n, unmarried)
      if (take <= 0) continue
      const delayDays = Math.max(Math.floor((t - Number(item.at)) / GAME_SECONDS_PER_DAY), 0)
      const bucket =
        POPULATION_MARRY_AGE + Math.floor((cohort.phaseMean + delayDays) / POP_DAYS_PER_YEAR)
      cohort.marriedAges[bucket] = (cohort.marriedAges[bucket] || 0) + take
      married += take
    }

    // 4) 受孕：可受孕容量 = 有效夫妻权重 − 在孕 / 休养中的夫妻；每日受孕率 = 自然 p（0.3）
    //    ⚠ 人口上限只拦新的受孕（已在孕的照常出生）；受孕后孕期 280 天出生、产后休养 234 天
    let conceptionsToday = 0
    let availableTotal = 0
    const availableByCohort = []
    if (layer.totalAlive < cap) {
      const busyByCohort = new Map()
      for (const item of layer.pregnancies) {
        const k = `${Number(item.branchNo) || 0}|${Number(item.generation) || 1}`
        busyByCohort.set(k, (busyByCohort.get(k) || 0) + (Number(item.count) || 0))
      }
      for (const item of layer.recoveries) {
        const k = `${Number(item.branchNo) || 0}|${Number(item.generation) || 1}`
        busyByCohort.set(k, (busyByCohort.get(k) || 0) + (Number(item.count) || 0))
      }
      // 迁移带入的 pending（在孕 / 休养）：到期前同样算「忙碌」，否则已休养的夫妻会被当成空闲
      for (const item of layer.pending) {
        const k = `${Number(item.branchNo) || 0}|${Number(item.generation) || 1}`
        busyByCohort.set(k, (busyByCohort.get(k) || 0) + (Number(item.count) || 1))
      }
      for (const cohort of layer.cohorts) {
        if (cohort.gender !== 'male' || cohort.generation > maxBreedGen) continue
        let w = 0
        for (const key of Object.keys(cohort.marriedAges)) {
          const n = Number(cohort.marriedAges[key]) || 0
          if (n <= 0) continue
          // 实际年龄 = 桶 + 岁内偏移 − 出生位相（忽略位相会把年龄高估 0~1 岁，育龄窗口提前关闭）
          // ⚠ 位相用的是整批均值 `phaseMean`：出生位相早于均值的男性，婚后头几个月估计年龄会 < 14 岁。
          //    若照此返回 0，这批人等于白白损失可育时间（每人约 0.25 年，引擎出生的代系统性偏低：
          //    多代第 4 代 −0.8%、第 5 代 −2.7%）。已婚桶只会在婚配事件时入桶，入桶者必然已婚 ⇒
          //    估计年龄钳到不低于婚龄。初始代 `phaseMean = 0`，不受影响（所以单代对比测不出来）。
          const actualAge = Number(key) + frac - (Number(cohort.phaseMean) || 0) / POP_DAYS_PER_YEAR
          w += n * populationFertileWeightOf(Math.max(actualAge, POPULATION_MARRY_AGE), bounds)
        }
        const busy = busyByCohort.get(`${cohort.branchNo}|${cohort.generation}`) || 0
        const avail = Math.max(w - busy, 0)
        if (avail > 0) {
          availableByCohort.push({ cohort, weight: avail })
          availableTotal += avail
        }
      }
      if (availableTotal > 0) {
        layer.birthCarry += availableTotal * conceptionChance
        let n = Math.floor(layer.birthCarry)
        if (n < 0) n = 0
        layer.birthCarry -= n
        // 随机舍入：进位后 carry 变负（相当于提前支用），之后几天自然等待补回；长期无偏
        if (rng() < layer.birthCarry) {
          n += 1
          layer.birthCarry -= 1
        }
        conceptionsToday = n
      }
    } else {
      cappedDays += 1
    }

    // 6) 受孕入队：按可受孕权重抽父亲 cohort，孕期到期后由第 2 步出生
    for (let i = 0; i < conceptionsToday; i += 1) {
      let r = rng() * availableTotal
      let picked = availableByCohort[availableByCohort.length - 1] || null
      for (const item of availableByCohort) {
        r -= item.weight
        if (r <= 0) {
          picked = item
          break
        }
      }
      if (!picked) break
      layer.pregnancies.push({
        at: t + pregDays * GAME_SECONDS_PER_DAY,
        branchNo: picked.cohort.branchNo,
        generation: picked.cohort.generation,
        count: 1
      })
    }

    // 7) 第 5 节：当天日结后的存活人口与可上工凡人数（离线块精算 / 封地人口分母 / 岗位逐日排岗）
    aliveByDay.push(layer.totalAlive)
    workableByDay.push(populationWorkableCountOf(layer, { frac }))
  }

  pruneLayerOf(layer)
  return { layer, births, deaths, married, gacha, cappedDays, aliveByDay, workableByDay }
}

/**
 * **单笔无灵根出生**记进人口层（纯函数，不改入参）—— 供个体层在层已启用时
 * （`deliverGrandchild` 生出的孙辈凡人）直接把孩子交进人口层，不走个体条目。
 *
 * 与 `advancePopulationLayer` 的 `deliverOne` 共用 `insertCohortBirthInto`：
 * 0 岁桶 / totalAlive / 寿终队列 / 男性婚配队列 / 出生位相均值一套口径。
 * 抽卡（`rollOffspring` / gacha）由调用方完成，这里只负责入层。
 *
 * @param {object} layerInput 当前层（不会被修改）
 * @param {{ branchNo?:number, generation?:number, gender?:'male'|'female', at?:number }} birth
 * @returns {object} 新的 layer
 */
export const addOffspringBirthToPopulationLayer = (layerInput, birth = {}) => {
  const layer = cloneLayerOf(layerInput)
  insertCohortBirthInto(layer, {
    branchNo: Number(birth.branchNo) || 0,
    generation: Math.max(Math.floor(Number(birth.generation) || 1), 1),
    gender: birth.gender === 'female' ? 'female' : 'male',
    at: Number(birth.at) || 0
  })
  return layer
}

// ================= 家族工作 / 税收人口（第 3 节，2026-12-23）=================

/**
 * 人口层的**可上工凡人**（期望人数，可为小数）。
 *
 * 与逐人 `canDoFamilyJobOf` 同口径：无灵根凡人（层内全是）、满 `minAge` 岁（10）、
 * 女性到 `femaleMaxAge` 岁（14，青年外嫁）前才做工。
 * 年龄桶按全局日历跨年平移（实际年龄 = 桶 + frac − 出生相位），边界桶按 frac 折算期望人数：
 *   · `桶 === minAge`：约 `frac` 的人已满 minAge 岁；`桶 > minAge` 全算；
 *   · 女性 `桶 === femaleMaxAge`：约 `1 − frac` 的人未满 femaleMaxAge 岁（仍可上工）。
 *
 * @param {object} layer
 * @param {{ frac?:number, minAge?:number, femaleMaxAge?:number }} [opts]
 * @returns {number}
 */
export const populationWorkableCountOf = (
  layer,
  { frac = null, minAge = null, femaleMaxAge = null } = {}
) => {
  if (!layer || typeof layer !== 'object') return 0
  const limits = familyJobAgeLimitsOf()
  const lo = minAge == null ? limits.minAge : Number(minAge)
  const hi = femaleMaxAge == null ? limits.femaleMaxAge : Number(femaleMaxAge)
  const f =
    frac == null
      ? (((Number(layer.ageDays) || 0) % POP_DAYS_PER_YEAR) + POP_DAYS_PER_YEAR) % POP_DAYS_PER_YEAR /
        POP_DAYS_PER_YEAR
      : Math.min(Math.max(Number(frac) || 0, 0), 1)
  let total = 0
  for (const cohort of layer.cohorts || []) {
    const female = cohort?.gender === 'female'
    for (const key of Object.keys(cohort?.ages || {})) {
      const n = Math.max(Number(cohort.ages[key]) || 0, 0)
      if (n <= 0) continue
      const age = Number(key) || 0
      let w = 0
      if (age > lo) w = 1
      else if (age === lo) w = f
      if (w <= 0) continue
      if (female) {
        if (age >= hi + 1) w = 0
        else if (age === hi) w *= 1 - f
      }
      total += n * w
    }
  }
  return total
}

/**
 * 人口层按人数自动分配岗位（纯函数）：
 * 全员平摊到 6 个经济岗（任意两岗人数差 ≤ 1）；有岗位词条的凡人优先对应岗位的规则
 * 已在产出的期望词条加成里折算（见 `familyJobExpectedBonusOf`），这里只决定每岗人数。
 *
 * `rotation` 控制余数从哪一岗起加 1：逐日按游戏日轮换，避免长期偏向排在前面的岗位
 * （逐人自动排班按「人少优先」也会自然轮转）。
 *
 * @returns {Record<string, number>} `{ [jobId]: count }`
 */
export const assignPopulationJobsOf = (
  workableCount,
  { rotation = 0, jobs = TUNING.familyJobs.jobs } = {}
) => {
  const list = (jobs || []).filter(job => job?.id)
  const counts = {}
  for (const job of list) counts[job.id] = 0
  const total = Math.max(Math.floor(Number(workableCount) || 0), 0)
  const n = list.length
  if (!n || total <= 0) return counts
  const base = Math.floor(total / n)
  let rem = total - base * n
  for (const job of list) counts[job.id] = base
  let i = ((Math.floor(Number(rotation) || 0) % n) + n) % n
  while (rem > 0) {
    counts[list[i].id] += 1
    rem -= 1
    i = (i + 1) % n
  }
  return counts
}

/**
 * 人口层家族工作**结算**（纯函数，不改入参）：自动排岗 + 按期望词条加成出产。
 *
 * 产出 = 岗位人数 × 基础日产出 × (1 + 该岗期望词条加成) × 天数；
 * 灵石 / 灵植 / 法器带余数（`layer.jobProgress`，凑够 1 才入账，与逐人
 * `familyJobBlockOutputOf` 同口径），现银四舍五入到整数入账。
 *
 * 两种模式：
 *   · 默认（`workableByDay` 未传）：按层当前状态 × `days` 一次结算（在线逐日 / 断言）；
 *   · **第 5 节离线块精算**（`workableByDay` 数组）：逐日按当天可上工数排岗、
 *     `rotation` 逐日轮换、现银逐日取整（与在线逐日 `advanceFamilyJobs` 同口径）。
 *     引擎 `advancePopulationLayer` 的 `workableByDay` 直接可传。
 *
 * @returns {{ layer: object, workers: number, output: {secular:number,spiritual:number,herbs:number,forgeItems:number} }}
 */
export const settlePopulationJobsOf = (layerInput, opts = {}) => {
  const { days = 1, rotation = 0, jobs = TUNING.familyJobs.jobs, workableByDay = null } = opts
  const layer = cloneLayerOf(layerInput)
  const span = Math.max(Math.floor(Number(days)) || 1, 1)
  const jobList = jobs || []
  const output = { secular: 0, spiritual: 0, herbs: 0, forgeItems: 0 }
  let workers = 0
  const carry = layer.jobProgress
  const creditCarry = () => {
    for (const key of ['spiritual', 'herbs', 'forgeItems']) {
      const raw = Number(carry[key]) || 0
      const whole = Math.floor(raw + 1e-9)
      output[key] += whole
      carry[key] = Math.max(raw - whole, 0)
    }
  }
  const addDayOutput = (counts, multDays = 1) => {
    let countSum = 0
    let secularRaw = 0
    for (const job of jobList) {
      const count = Number(counts[job.id]) || 0
      if (count <= 0) continue
      countSum += count
      const out = familyJobOutputOf(job)
      const mult = 1 + familyJobExpectedBonusOf(job.id)
      secularRaw += (Number(out.secular) || 0) * mult * count * multDays
      carry.spiritual += (Number(out.spiritual) || 0) * mult * count * multDays
      carry.herbs += (Number(out.herbs) || 0) * mult * count * multDays
      carry.forgeItems += (Number(out.forgeItems) || 0) * mult * count * multDays
    }
    return { countSum, secularRaw }
  }

  // 第 5 节：离线块精算 —— 逐日按当天可上工数排岗（块内出生 / 寿终 / 满 10 岁自然反映）
  if (Array.isArray(workableByDay) && workableByDay.length) {
    const baseRotation = Math.floor(Number(rotation) || 0)
    for (let i = 0; i < workableByDay.length; i += 1) {
      const counts = assignPopulationJobsOf(workableByDay[i], {
        rotation: baseRotation + i,
        jobs: jobList
      })
      layer.jobs = counts
      const { countSum, secularRaw } = addDayOutput(counts, 1)
      workers = countSum
      output.secular += Math.round(secularRaw)
      creditCarry()
    }
    layer.jobProgress = carry
    return { layer, workers, output }
  }

  const workable = populationWorkableCountOf(layer)
  const counts = assignPopulationJobsOf(workable, { rotation, jobs: jobList })
  layer.jobs = counts
  const { countSum, secularRaw } = addDayOutput(counts, span)
  workers = countSum
  output.secular = Math.round(secularRaw)
  creditCarry()
  layer.jobProgress = carry
  return { layer, workers, output }
}
