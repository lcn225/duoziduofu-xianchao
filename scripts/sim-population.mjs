#!/usr/bin/env node
/**
 * 子嗣人口层校准（2026-12-07 批次 21 设计稿 §十）
 *
 * 目的：验证「孙辈凡人聚合」的期望引擎能不能复现现有逐人繁育模型的长期产出。
 * 只模拟**一对凡人夫妻的一辈子**（逐人 reference），不读存档、不碰游戏代码；
 * 输出每个育龄年龄段的「每对夫妻每日出生率」与灵根出生比例，供聚合引擎当校准表。
 *
 * 用法：
 *   node scripts/sim-population.mjs                 # 默认 2000 对、seed 1
 *   node scripts/sim-population.mjs --couples=20000 --seed=7
 *   node scripts/sim-population.mjs --json          # 输出 JSON 表
 *   node scripts/sim-population.mjs --pop-seeds=64  # 多 seed 均值（默认 32）
 *
 * 多代双跑（逐人 reference vs 聚合引擎）分两组，同一批 seed 取均值后对比：
 *   B · 人口上限组：`--pop-couples=`(默认 100) 对 · `--pop-years=`(默认 45) 年 · 上限 `--pop-cap=`(默认 900)
 *       —— 约第 8 年满员，测的是「人口上限只拦新受孕」；
 *   C · 自由增长组：`--free-couples=`(默认 50) 对 · 同年数 · 上限 `--free-cap=`(默认 100000)
 *       —— 不封顶，测多代繁育（第 3~5 代）。
 *
 * ⚠ 多代结果必须看多 seed 均值：50 对起步 45 年，单 seed 的总出生标准差约 3.7%、
 *   第 5 代约 7%（2026-12-23 实测逐 seed 在 −14.5% ~ +7.7% 间摆动），
 *   1 个 seed 测不出 ±2%。参考均值不足 1 人的行标「样本不足」，不计入验收。
 *
 * 第 3 节（2026-12-23）追加验收行：岗位产出（现银 / 灵石 / 灵植 ±1%，B/C 两组均计）
 * 、税收 / 徭役（±0.5%，只在 B 组计 —— 纯函数线性于人口数，C 组人口本身按 ±2% 验收）。
 *
 * 口径（真源 `src/plugins/innerCourt.js`）：
 *   · 受孕率 = naturalChanceOf('mortal') = 0.30/天 × 育龄系数
 *   · 孕期 = rollPregnancyDays()（250~310，基准 280）
 *   · 休养 = recoveryDaysOf('mortal') = 234 天
 *   · 育龄窗口 = fertilityWindowOf('mortal') = 16~50，衰减起 35
 *   · 灵根 = rollOffspring({ fatherTier:'mortal', ... })，与生产同源
 *   · 配偶 = generateSpouse({ child: 无灵根儿子 })：P1~P3 均匀、入府 16~22 岁
 *
 * ⚠ 第一次出生保底（totalDraws=0）在这里被跳过：那是桂冈第一胎的一次性事件，
 *   不属于「孙辈凡人夫妻」的稳态。从 totalDraws=1 开始。
 */

import {
  TUNING,
  GAME_SECONDS_PER_DAY,
  FAMILY_JOBS,
  assignFamilyJobsOf,
  familyJobById,
  familyJobBonusOf,
  familyJobExpectedBonusOf,
  familyJobOutputOf,
  generateSpouse,
  rollOffspring,
  rollOffspringGender,
  rollPregnancyDays,
  recoveryDaysOf,
  spouseChanceOf,
  fertilityCoefOf,
  fertilityWindowOf,
  fertilityTierOfRank,
  rankLifespanOf,
  offspringDeathSecondsOf
} from '../src/plugins/innerCourt.js'
import { rollTraitPackageV2 } from '../src/plugins/traitRoll.js'
import {
  advancePopulationLayer,
  assignPopulationJobsOf,
  emptyPopulationLayer,
  populationSummaryOf,
  populationWorkableCountOf
} from '../src/plugins/offspringPopulation.js'
import { laborTotalOf, taxMonthlyStone1Of } from '../src/plugins/estate.js'

const argOf = key => process.argv.find(v => v.startsWith(`--${key}=`))?.split('=')[1]
const flag = key => process.argv.includes(`--${key}`)

const COUPLES = Math.max(Math.floor(Number(argOf('couples')) || 2000), 1)
const SEED = Number(argOf('seed')) || 1
const JSON_OUT = flag('json')
// 双跑对比 B（人口上限组）参数
const POP_COUPLES = Math.max(Math.floor(Number(argOf('pop-couples')) || 100), 1)
const POP_YEARS = Math.max(Number(argOf('pop-years')) || 45, 1)
const POP_CAP = Math.max(Math.floor(Number(argOf('pop-cap')) || 900), 2)
// 双跑对比 C（自由增长组）参数
const FREE_COUPLES = Math.max(Math.floor(Number(argOf('free-couples')) || 50), 1)
const FREE_CAP = Math.max(Math.floor(Number(argOf('free-cap')) || 100000), 2)
// 多 seed 取均值：单 seed 噪声远大于 ±2% 验收线（见文件头）
const POP_SEEDS = Math.max(Math.floor(Number(argOf('pop-seeds')) || 32), 1)
/** 参考均值低于此值的行 = 样本不足，不计入验收 */
const MIN_SAMPLE = 1
const TOL = 0.02
const DAYS_PER_YEAR = 365

/** 可复现随机数（同 sim-fertility） */
function rngOf(seed) {
  let a = seed >>> 0
  return () => {
    a += 0x6d2b79f5
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const AGE_BUCKETS = [
  [16, 20],
  [20, 25],
  [25, 30],
  [30, 35],
  [35, 40],
  [40, 45],
  [45, 50]
]
const bucketOf = age => {
  const hit = AGE_BUCKETS.find(([lo, hi]) => age >= lo && age < hi)
  return hit ? `${hit[0]}-${hit[1]}` : null
}

/**
 * 模拟一对凡人夫妻的完整一生。
 *
 * 逐人 reference 与生产 `advanceOffspringBreeding` 同口径：
 *   每天在「空闲」时按 p × 育龄系数掷一次；命中后孕期 250~310 天、产后休养 234 天。
 * 为了跑得快，把「等受孕」从逐日掷骰换成等价几何等待（p 在 3 天量级内几乎不变）。
 */
function simulateCouple(rng, sharedGacha = null) {
  const son = {
    id: `sim_${Math.floor(rng() * 1e9)}`,
    name: '桂大郎',
    gender: 'male',
    hasRoot: false,
    rootCount: 0,
    generation: 2,
    birthTime: 0
  }
  const spouse = generateSpouse({ child: son, now: 0, rng })
  const window = fertilityWindowOf(fertilityTierOfRank(spouse.rank), rankLifespanOf(spouse.rank))
  const entryAge = -Number(spouse.birthTime) / (DAYS_PER_YEAR * GAME_SECONDS_PER_DAY)
  const recoveryDays = recoveryDaysOf('mortal')

  let age = entryAge
  let now = 0
  let births = 0
  let rooted = 0
  // 灵根保底是**全族共享**的（生产 `offspring.gacha`）：逐对模拟也必须共享，
  // 否则每对从 pity=0 重新开始，灵根率会系统性偏低（7.06% vs 共享 8.2%）。
  const gacha = sharedGacha || { totalDraws: 1, pityNoRoot: 0 }
  const byBucket = new Map()
  const rootedByBucket = new Map()
  const daysByBucket = new Map()
  let lastDay = 0

  /** 记录一段处于某个年龄桶的天数 */
  const addDays = (fromAge, toAge, days) => {
    let a = fromAge
    const step = 0.5
    let left = days
    while (left > 0 && a < toAge) {
      const b = Math.min(toAge, a + step)
      const d = Math.min(left, (b - a) * DAYS_PER_YEAR)
      const bucket = bucketOf(a)
      if (bucket) daysByBucket.set(bucket, (daysByBucket.get(bucket) || 0) + d)
      a = b
      left -= d
    }
  }

  while (age < window.end) {
    // 未到育龄起点先等到 16 岁
    if (age < window.start) {
      const wait = Math.max(1, Math.ceil((window.start - age) * DAYS_PER_YEAR))
      age = window.start
      now += wait
      lastDay = now
      continue
    }

    const p = Math.min(
      Math.max(spouseChanceOf(spouse, { fatherTier: 'mortal' }) * fertilityCoefOf(age, window), 0),
      1
    )
    if (p <= 0) break

    // 几何等待：等几天才受孕（p 恒定时的精确分布）
    const u = Math.max(rng(), 1e-12)
    const wait = Math.max(1, Math.ceil(Math.log(1 - u) / Math.log(1 - p)))
    const nextAge = age + wait / DAYS_PER_YEAR
    if (nextAge >= window.end) {
      addDays(age, window.end, (window.end - age) * DAYS_PER_YEAR)
      age = window.end
      break
    }
    addDays(age, nextAge, wait)
    age = nextAge
    now += wait

    // 孕期
    const pregDays = rollPregnancyDays(rng)
    const birthAge = age + pregDays / DAYS_PER_YEAR
    if (birthAge >= window.end) {
      addDays(age, window.end, (window.end - age) * DAYS_PER_YEAR)
      age = window.end
      break
    }
    addDays(age, birthAge, pregDays)
    age = birthAge
    now += pregDays

    const roll = rollOffspring({
      rank: spouse.rank,
      fatherTier: 'mortal',
      totalDraws: gacha.totalDraws,
      pityNoRoot: gacha.pityNoRoot,
      rootBonus: 0,
      motherRootCount: 0,
      rng
    })
    gacha.totalDraws += 1
    gacha.pityNoRoot = roll.hasRoot ? 0 : gacha.pityNoRoot + 1
    births += 1
    if (roll.hasRoot) rooted += 1
    const bucket = bucketOf(age)
    if (bucket) {
      byBucket.set(bucket, (byBucket.get(bucket) || 0) + 1)
      if (roll.hasRoot) rootedByBucket.set(bucket, (rootedByBucket.get(bucket) || 0) + 1)
    }

    // 产后休养
    const recAge = age + recoveryDays / DAYS_PER_YEAR
    if (recAge >= window.end) {
      addDays(age, window.end, (window.end - age) * DAYS_PER_YEAR)
      age = window.end
      break
    }
    addDays(age, recAge, recoveryDays)
    age = recAge
    now += recoveryDays
    lastDay = now
  }

  return {
    rank: spouse.rank,
    entryAge,
    births,
    rooted,
    lifeDays: lastDay,
    byBucket,
    rootedByBucket,
    daysByBucket
  }
}

// ---------- 双跑对比：逐人 reference vs 人口层聚合引擎（第 2 节，2026-12-23）----------

/** 按 at 升序插入 */
const pushSortedByAt = (list, entry) => {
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
 * 逐人岗位产出（瞬时日产出，含每人实际词条加成）：与 `advanceFamilyJobs` 同口径。
 * 复用生产 `assignFamilyJobsOf`（词条优先 → 人数均摊），每个在世人按自己抽到的词条算价。
 */
const JOB_OUTPUT_KEYS = ['secular', 'spiritual', 'herbs', 'forgeItems']
const emptyJobOutput = () => ({ secular: 0, spiritual: 0, herbs: 0, forgeItems: 0 })
const referenceJobOutputOf = (persons, nowSeconds) => {
  const out = emptyJobOutput()
  const workers = (persons || []).filter(p => !p.dead)
  assignFamilyJobsOf(workers, nowSeconds)
  for (const w of workers) {
    const job = familyJobById(w.job)
    if (!job) continue
    const base = familyJobOutputOf(job)
    const bonus = 1 + familyJobBonusOf(w, w.job)
    for (const key of JOB_OUTPUT_KEYS) out[key] += (base[key] || 0) * bonus
  }
  return out
}

/**
 * 聚合引擎岗位产出（瞬时日产出，人数 × 基础产出 × 期望词条加成）。
 * 词条 v2（2026-12-24 M5 对齐）：岗位期望走 `familyJobExpectedBonusOf`（岗位数 × 每岗
 * `expectedJobSecondaryCountOf` × 10%，已含 1/10 过门与同岗 3 条封顶），不再逐人抽词条。
 * 拍板（2026-12-24）：期望从旧制约 2.857%/人 降到 0.013%~0.036%/人，接受下降、不补。
 */
const engineJobOutputOf = layer => {
  const out = emptyJobOutput()
  const counts = assignPopulationJobsOf(populationWorkableCountOf(layer), { rotation: 0 })
  for (const job of FAMILY_JOBS) {
    const count = Number(counts[job.id]) || 0
    if (!count) continue
    const base = familyJobOutputOf(job)
    const mult = 1 + familyJobExpectedBonusOf(job.id)
    for (const key of JOB_OUTPUT_KEYS) out[key] += (base[key] || 0) * mult * count
  }
  return out
}

/** 封地税收 / 徭役：纯函数读人口数（与生产同源；固定中等配置只为对比口径） */
const FINANCE_STATE = { villagers: 0, buildings: { manor: 3 }, prosperity: 0 }
const financeOf = offspringCount => ({
  taxMonthly: taxMonthlyStone1Of(FINANCE_STATE, offspringCount),
  laborTotal: laborTotalOf(FINANCE_STATE, offspringCount)
})

/**
 * 逐人群体 reference（多代）：与生产 `advanceOffspringBreeding` / `settleOffspringLifespan` 同口径。
 * 初始 = couples 个 14 岁凡人男 + couples 个 14 岁凡人女（代 2 · 支脉 1）。
 *   · 男性满 14 岁且人口层凡人 < cap → 娶凡人配偶（generateSpouse，16~22 岁）
 *   · 已婚空闲：每天掷 p = 0.3 × 育龄系数（配偶年龄）；孕期 rollPregnancyDays；产后休养 234 天
 *   · 出生：rollOffspring（共享 gacha）；有灵根 → 只记「灵根出生」，不入人口层、不再繁衍（sim 口径）
 *   · 寿终：birthAt + 寿元（含 ±5% jitter，同 offspringDeathSecondsOf）
 *   · 女性只计人口与寿终
 */
function simulateReferencePopulation({ couples, seed, years, cap }) {
  const rng = rngOf(seed)
  // 词条单独一路 rng：不扰动主序列（出生 / 性别 / 寿元）。
  // 词条 v2（2026-12-24 M5）：逐人参考按新制 `rollTraitPackageV2` 抽词条（与生产 `rollOffspring` 同口径），
  // 岗位加成经 `familyJobBonusOf` 读 `traitSet` —— 旧版这里抽的是旧制 `rollTraitList`（每人约 +2.9%），
  // 与聚合引擎的新制期望（每人 0.013%~0.036%）口径不一致，会把岗位产出对比带偏约 2.8%。
  const traitRng = rngOf((seed ^ 0x5bd1e995) >>> 0)
  const gacha = { totalDraws: 1, pityNoRoot: 0 }
  const DAY = GAME_SECONDS_PER_DAY
  const Y = 365 * DAY
  const totalDays = Math.floor(years * 365)
  const window = fertilityWindowOf('mortal')
  const recoveryDays = recoveryDaysOf('mortal')
  const naturalP = TUNING.breeding.naturalChance.mortal

  let seq = 0
  let alive = 0
  let births = 0
  let rooted = 0
  let deaths = 0
  let cappedDays = 0
  const byGeneration = {}
  const deathQueue = []
  const active = [] // 已婚、配偶育龄内的男性
  const waiting = [] // 已满 14 岁、尚未成婚的男性
  const growing = [] // 未满 14 岁的男性（marryAt 升序）

  const addPerson = (gender, generation, branchNo, birthAt, countBirth) => {
    seq += 1
    const person = {
      id: `ref_${seq}`,
      name: `桂${seq}`,
      gender,
      generation,
      branchNo,
      hasRoot: false,
      realmLevel: 0,
      birthAt,
      birthTime: birthAt,
      dead: false,
      spouse: null,
      spouseBirthAt: null,
      status: null,
      statusEndAt: 0,
      marryAt: birthAt + 14 * Y,
      traitSet: rollTraitPackageV2(traitRng)
    }
    if (countBirth) births += 1
    alive += 1
    byGeneration[generation] = (byGeneration[generation] || 0) + 1
    pushSortedByAt(deathQueue, { at: offspringDeathSecondsOf(person), person })
    return person
  }

  // 初始人口（14 岁，不算出生）
  for (let i = 0; i < couples; i += 1) {
    const male = addPerson('male', 2, 1, -14 * Y, false)
    waiting.push(male)
    addPerson('female', 2, 1, -14 * Y, false)
  }

  const deliver = (father, t) => {
    const roll = rollOffspring({
      rank: father.spouse.rank,
      fatherTier: 'mortal',
      totalDraws: gacha.totalDraws,
      pityNoRoot: gacha.pityNoRoot,
      rootBonus: 0,
      rng
    })
    gacha.totalDraws += 1
    gacha.pityNoRoot = roll.hasRoot ? 0 : gacha.pityNoRoot + 1
    const gender = rollOffspringGender(rng)
    if (roll.hasRoot) {
      births += 1
      rooted += 1
      return
    }
    const person = addPerson(gender, father.generation + 1, father.branchNo, t, true)
    if (gender === 'male') growing.push(person)
  }

  for (let d = 1; d <= totalDays; d += 1) {
    const t = d * DAY
    // 1) 寿终
    while (deathQueue.length && Number(deathQueue[0].at) <= t) {
      const { person } = deathQueue.shift()
      if (person.dead) continue
      person.dead = true
      alive -= 1
      byGeneration[person.generation] = Math.max((byGeneration[person.generation] || 0) - 1, 0)
      deaths += 1
    }
    // 2) 满 14 岁 → 待婚
    while (growing.length && growing[0].marryAt <= t) {
      const male = growing.shift()
      if (!male.dead) waiting.push(male)
    }
    // 3) 婚配
    for (let i = 0; i < waiting.length; ) {
      const male = waiting[i]
      if (male.dead) {
        waiting.splice(i, 1)
        continue
      }
      if (alive >= cap) {
        i += 1
        continue
      }
      male.spouse = generateSpouse({ child: male, now: t, rng })
      male.spouseBirthAt = Number(male.spouse.birthTime)
      male.status = null
      male.statusEndAt = 0
      active.push(male)
      waiting.splice(i, 1)
    }
    // 4) 繁育
    for (let i = 0; i < active.length; ) {
      const male = active[i]
      if (male.dead) {
        active.splice(i, 1)
        continue
      }
      const spouseAge = (t - male.spouseBirthAt) / Y
      if (spouseAge >= window.end) {
        active.splice(i, 1)
        continue
      }
      if (male.status === 'pregnant') {
        if (t >= male.statusEndAt) {
          deliver(male, t)
          male.status = 'recovering'
          male.statusEndAt = t + recoveryDays * DAY
        }
        i += 1
        continue
      }
      if (male.status === 'recovering') {
        if (t >= male.statusEndAt) male.status = null
        i += 1
        continue
      }
      if (alive >= cap) {
        i += 1
        continue
      }
      const chance = Math.min(Math.max(naturalP * fertilityCoefOf(spouseAge, window), 0), 1)
      if (rng() < chance) {
        male.status = 'pregnant'
        male.statusEndAt = t + rollPregnancyDays(rng) * DAY
      }
      i += 1
    }
    if (alive >= cap) cappedDays += 1
  }
  // 期末在世人 = 尚未出寿终队列的人
  const alivePersons = deathQueue.map(entry => entry.person)
  return {
    births,
    rooted,
    deaths,
    alive,
    byGeneration,
    cappedDays,
    jobOutput: referenceJobOutputOf(alivePersons, totalDays * DAY),
    finance: financeOf(alive)
  }
}

/** 聚合引擎 · 多代群体（与 `simulateReferencePopulation` 同初始条件） */
function simulateEnginePopulation({ couples, seed, years, cap }) {
  const layer = emptyPopulationLayer()
  layer.version = 1
  layer.cohorts = [
    { branchNo: 1, generation: 2, gender: 'male', ages: { 14: couples }, marriedAges: { 14: couples }, phaseMean: 0 },
    { branchNo: 1, generation: 2, gender: 'female', ages: { 14: couples }, marriedAges: {}, phaseMean: 0 }
  ]
  layer.totalAlive = 2 * couples
  const res = advancePopulationLayer(layer, {
    fromSeconds: 0,
    toSeconds: years * 365 * GAME_SECONDS_PER_DAY,
    populationCap: cap,
    gacha: { totalDraws: 1, pityNoRoot: 0 },
    rng: rngOf(seed)
  })
  return {
    births: res.births.length,
    rooted: res.births.filter(b => b.hasRoot).length,
    deaths: res.deaths,
    alive: res.layer.totalAlive,
    byGeneration: populationSummaryOf(res.layer).byGeneration,
    cappedDays: res.cappedDays,
    jobOutput: engineJobOutputOf(res.layer),
    finance: financeOf(res.layer.totalAlive)
  }
}

/** 聚合引擎 · 单代（couples 对 14 岁凡人，只让代 2 生育，跑 80 年） */
function simulateEngineSingleGeneration(couples, seed) {
  const layer = emptyPopulationLayer()
  layer.version = 1
  layer.cohorts = [
    { branchNo: 1, generation: 2, gender: 'male', ages: { 14: couples }, marriedAges: { 14: couples }, phaseMean: 0 },
    { branchNo: 1, generation: 2, gender: 'female', ages: { 14: couples }, marriedAges: {}, phaseMean: 0 }
  ]
  layer.totalAlive = 2 * couples
  const res = advancePopulationLayer(layer, {
    fromSeconds: 0,
    toSeconds: 80 * 365 * GAME_SECONDS_PER_DAY,
    breedMaxGeneration: 2,
    gacha: { totalDraws: 1, pityNoRoot: 0 },
    rng: rngOf(seed)
  })
  return {
    births: res.births.length,
    rooted: res.births.filter(b => b.hasRoot).length
  }
}

const fmt = (n, d = 2) => Number(n).toFixed(d)
const pct = n => `${fmt(n * 100, 2)}%`

const rng = rngOf(SEED)
const rows = []
// 灵根保底全族共享（生产 `offspring.gacha` 同口径）
const sharedGacha = { totalDraws: 1, pityNoRoot: 0 }
for (let i = 0; i < COUPLES; i += 1) rows.push(simulateCouple(rng, sharedGacha))

const totalBirths = rows.reduce((s, r) => s + r.births, 0)
const totalRooted = rows.reduce((s, r) => s + r.rooted, 0)
const meanBirths = totalBirths / COUPLES
const meanRooted = totalRooted / COUPLES
const rootFraction = totalBirths ? totalRooted / totalBirths : 0

const byRank = new Map()
for (const r of rows) {
  const cur = byRank.get(r.rank) || { n: 0, births: 0, rooted: 0 }
  cur.n += 1
  cur.births += r.births
  cur.rooted += r.rooted
  byRank.set(r.rank, cur)
}

// 年龄桶：每对夫妻每日出生率 + 灵根出生率
const table = AGE_BUCKETS.map(([lo, hi]) => {
  const key = `${lo}-${hi}`
  let days = 0
  let births = 0
  let rooted = 0
  for (const r of rows) {
    days += r.daysByBucket.get(key) || 0
    births += r.byBucket.get(key) || 0
    rooted += r.rootedByBucket.get(key) || 0
  }
  return {
    age: `${lo}~${hi}`,
    coupleDays: days,
    births,
    rooted,
    birthsPerCoupleDay: days ? births / days : 0,
    rootedPerCoupleDay: days ? rooted / days : 0
  }
})

// 粗略解析式：只用于展示「不用年龄表会偏多少」
const P = TUNING.breeding.naturalChance.mortal
const CYCLE = TUNING.pregnancy.days + recoveryDaysOf('mortal') + 1 / P
const meanEntryAge = rows.reduce((s, r) => s + r.entryAge, 0) / COUPLES
const analyticBirths = ((TUNING.lifecycle.offspringLifespan?.mortal || 80) * 0.425 * DAYS_PER_YEAR -
  (meanEntryAge - 16) * DAYS_PER_YEAR) / CYCLE
const analyticDiff = meanBirths ? (meanBirths - analyticBirths) / meanBirths : 0

// ---------- 双跑对比（单代 + 多代）----------
const engineSingle = simulateEngineSingleGeneration(COUPLES, SEED)
const singleDiffOf = (ref, engine) => (ref ? (engine - ref) / ref : 0)
const singleRows = [
  { key: '出生/对', ref: meanBirths, engine: engineSingle.births / COUPLES },
  { key: '灵根/对', ref: meanRooted, engine: engineSingle.rooted / COUPLES },
  { key: '灵根率', ref: rootFraction, engine: engineSingle.births ? engineSingle.rooted / engineSingle.births : 0 }
].map(r => ({ ...r, diff: singleDiffOf(r.ref, r.engine), tol: 0.02 }))

/** 多代双跑：同一批 seed 各跑逐人 / 聚合，取均值后逐行对比 */
const runMultiGroup = ({ couples, cap, includeFinance = false }) => {
  const refs = []
  const engines = []
  for (let s = 0; s < POP_SEEDS; s += 1) {
    const seed = SEED + s
    refs.push(simulateReferencePopulation({ couples, seed, years: POP_YEARS, cap }))
    engines.push(simulateEnginePopulation({ couples, seed, years: POP_YEARS, cap }))
  }
  const meanOf = (list, pick) => list.reduce((sum, x) => sum + pick(x), 0) / list.length
  const gens = [...new Set(
    [...refs, ...engines].flatMap(x => Object.keys(x.byGeneration).map(Number))
  )].sort((a, b) => a - b)
  const rows = [
    { key: '总出生', ref: meanOf(refs, x => x.births), engine: meanOf(engines, x => x.births) },
    { key: '灵根出生', ref: meanOf(refs, x => x.rooted), engine: meanOf(engines, x => x.rooted) },
    { key: '寿终', ref: meanOf(refs, x => x.deaths), engine: meanOf(engines, x => x.deaths) },
    { key: '存活人口', ref: meanOf(refs, x => x.alive), engine: meanOf(engines, x => x.alive) },
    ...gens.map(g => ({
      key: `第 ${g} 代存活`,
      ref: meanOf(refs, x => x.byGeneration[g] || 0),
      engine: meanOf(engines, x => x.byGeneration[g] || 0)
    })),
    // 家族工作各项产出（第 3 节接入）：期末瞬时日产出对比，验收线 ±1%
    {
      key: '岗位产出·现银',
      ref: meanOf(refs, x => x.jobOutput.secular),
      engine: meanOf(engines, x => x.jobOutput.secular),
      tol: 0.01
    },
    {
      key: '岗位产出·灵石',
      ref: meanOf(refs, x => x.jobOutput.spiritual),
      engine: meanOf(engines, x => x.jobOutput.spiritual),
      tol: 0.01
    },
    {
      key: '岗位产出·灵植',
      ref: meanOf(refs, x => x.jobOutput.herbs),
      engine: meanOf(engines, x => x.jobOutput.herbs),
      tol: 0.01
    },
    // 封地税收 / 徭役（第 3 节接入）：纯函数读人口数 ⇒ 与存活人口同偏差。
    // 验收线 ±0.5% 只在 B（人口上限组，人口钉在 cap 上、存活偏差 ±0.02%）计入；
    // C 组是自由增长，存活人口本身按 ±2% 验收（−0.89%），线性传导到税收 / 徭役，不重复按 ±0.5% 判。
    ...(includeFinance
      ? [
          {
            key: '税收(一阶/月)',
            ref: meanOf(refs, x => x.finance.taxMonthly),
            engine: meanOf(engines, x => x.finance.taxMonthly),
            tol: 0.005
          },
          {
            key: '徭役(人)',
            ref: meanOf(refs, x => x.finance.laborTotal),
            engine: meanOf(engines, x => x.finance.laborTotal),
            tol: 0.005
          }
        ]
      : [])
  ].map(r => {
    // 样本不足的行（参考均值不足 1 人）按百分比比没有意义，不计入验收
    const counted = r.ref >= MIN_SAMPLE
    const tol = r.tol ?? TOL
    const diff = singleDiffOf(r.ref, r.engine)
    return { ...r, diff, tol, counted, ok: counted && Math.abs(diff) <= tol }
  })
  const countedRows = rows.filter(r => r.counted)
  return {
    params: { couples, years: POP_YEARS, cap, seeds: POP_SEEDS },
    cappedDays: {
      ref: meanOf(refs, x => x.cappedDays),
      engine: meanOf(engines, x => x.cappedDays)
    },
    rows,
    // 一行都没计入（样本全不足）不能算通过
    pass: countedRows.length > 0 && countedRows.every(r => r.ok)
  }
}

const dual = {
  single: singleRows,
  capped: runMultiGroup({ couples: POP_COUPLES, cap: POP_CAP, includeFinance: true }),
  free: runMultiGroup({ couples: FREE_COUPLES, cap: FREE_CAP })
}
dual.pass =
  singleRows.every(r => Math.abs(r.diff) <= r.tol) && dual.capped.pass && dual.free.pass
const signedPct = n => `${n >= 0 ? '+' : ''}${pct(n)}`

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        seed: SEED,
        couples: COUPLES,
        meanBirths,
        meanRooted,
        rootFraction,
        meanEntryAge,
        analyticCycleDays: CYCLE,
        analyticBirths,
        analyticDiff,
        table,
        dual
      },
      null,
      2
    )
  )
} else {
  console.log(`子嗣人口层校准 · seed=${SEED} · couples=${COUPLES}`)
  console.log(`平均入府年龄 ${fmt(meanEntryAge)} 岁；育龄窗口 16~50（衰减起 35）`)
  console.log('')
  console.log('逐人 reference（现有 advanceOffspringBreeding 同口径）：')
  console.log(`  每对终身出生   ${fmt(meanBirths)} 人`)
  console.log(`  每对灵根出生   ${fmt(meanRooted)} 人（占出生 ${pct(rootFraction)}）`)
  console.log('')
  console.log('按配偶位阶：')
  for (const [rank, v] of [...byRank.entries()].sort((a, b) => a[0] - b[0])) {
    console.log(
      `  P${rank}: n=${v.n}  出生/对 ${fmt(v.births / v.n)}  灵根/对 ${fmt(v.rooted / v.n)}`
    )
  }
  console.log('')
  console.log('年龄桶 → 每对夫妻每日出生率（聚合引擎用这张表）：')
  for (const row of table) {
    console.log(
      `  ${row.age.padEnd(6)} 出生率 ${row.birthsPerCoupleDay.toFixed(7)}  灵根率 ${row.rootedPerCoupleDay.toFixed(7)}  (${row.births} 胎 / ${Math.round(row.coupleDays)} 夫妻日)`
    )
  }
  console.log('')
  console.log('粗略解析式（只用来标出「不用年龄表会偏多少」）：')
  console.log(
    `  周期 ${fmt(CYCLE, 1)} 天 → 终身 ${fmt(analyticBirths)} 人，与逐人相差 ${pct(analyticDiff)}`
  )
  if (Math.abs(analyticDiff) > 0.02) {
    console.log('  ⚠ 偏差 > 2%：聚合引擎必须按年龄桶表算，不能只用 1/周期 的常数。')
  }
  console.log('')
  console.log('==============================================================')
  console.log(`双跑对比 A · 单代（${COUPLES} 对 · seed=${SEED} · 逐人 vs 聚合引擎）`)
  for (const row of singleRows) {
    const ok = Math.abs(row.diff) <= row.tol
    console.log(
      `  ${row.key.padEnd(8)} 逐人 ${fmt(row.ref, 4).padStart(9)}   聚合 ${fmt(row.engine, 4).padStart(9)}   偏差 ${signedPct(row.diff).padStart(8)}   ${ok ? 'PASS' : '超线'}`
    )
  }
  console.log('')
  const printGroup = (label, tag, group) => {
    const p = group.params
    console.log(
      `双跑对比 ${tag} · ${label}（${p.seeds} seeds × ${p.couples} 对 · ${p.years} 年 · 上限 ${p.cap}）`
    )
    for (const row of group.rows) {
      const mark = row.ok ? 'PASS' : row.counted ? '超线' : '样本不足·不计入'
      console.log(
        `  ${row.key.padEnd(10)} 逐人 ${fmt(row.ref, 2).padStart(9)}   聚合 ${fmt(row.engine, 2).padStart(9)}   偏差 ${signedPct(row.diff).padStart(8)}   ${mark}`
      )
    }
    console.log(
      `  （满员天数：逐人 ${fmt(group.cappedDays.ref, 0)} / 聚合 ${fmt(group.cappedDays.engine, 0)}）`
    )
    console.log('')
  }
  printGroup('人口上限组', 'B', dual.capped)
  printGroup('自由增长组（多代验收）', 'C', dual.free)
  console.log('注：税收 / 徭役读数线性于人口数，±0.5% 验收在 B 组计入（C 组人口本身按 ±2% 验收）。')
  console.log(
    dual.pass
      ? '验收线（出生 / 人口 ±2% · 岗位产出 ±1% · 税收徭役 ±0.5%）：全部 PASS ✅'
      : '⚠ 验收线有计入行超线（见上表「超线」行，分项容差见各行），失败'
  )
}
