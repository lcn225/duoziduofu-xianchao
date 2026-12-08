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
  generateSpouse,
  rollOffspring,
  rollPregnancyDays,
  recoveryDaysOf,
  spouseChanceOf,
  fertilityCoefOf,
  fertilityWindowOf,
  fertilityTierOfRank,
  rankLifespanOf
} from '../src/plugins/innerCourt.js'

const argOf = key => process.argv.find(v => v.startsWith(`--${key}=`))?.split('=')[1]
const flag = key => process.argv.includes(`--${key}`)

const COUPLES = Math.max(Math.floor(Number(argOf('couples')) || 2000), 1)
const SEED = Number(argOf('seed')) || 1
const JSON_OUT = flag('json')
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
function simulateCouple(rng) {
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
  let totalDraws = 1 // 跳过「第一胎必出灵根」
  let pityNoRoot = 0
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
      totalDraws,
      pityNoRoot,
      rootBonus: 0,
      motherRootCount: 0,
      rng
    })
    totalDraws += 1
    pityNoRoot = roll.hasRoot ? 0 : pityNoRoot + 1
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

const fmt = (n, d = 2) => Number(n).toFixed(d)
const pct = n => `${fmt(n * 100, 2)}%`

const rng = rngOf(SEED)
const rows = []
for (let i = 0; i < COUPLES; i += 1) rows.push(simulateCouple(rng))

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
        table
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
}
