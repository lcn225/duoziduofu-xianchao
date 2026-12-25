#!/usr/bin/env node
/**
 * 子嗣人口层断言（批次 21 · 《模块二》§7.4.1）
 *
 * 第 1 节（2026-12-23）：数据结构 / 触发判定 / 迁移折叠。
 * 第 2 节（2026-12-23）：期望引擎 —— 育龄窗口 / 孕期与休养队列 / 婚配对列 / 人口上限只拦新受孕 /
 *   随机舍入无偏 / 迁移 pending 一次性事件。
 * 第 3 节（2026-12-23）：在线日结接入 —— 繁育 / 寿终 / 上限 / 灵根物化 / 家族工作自动排岗 /
 *   期望词条加成产出 / 封地人口计数（税收徭役读计数由 verify-estate 覆盖）；读档开关已开启。
 * 第 4 节 4-1（2026-12-23）：轮盘 / 成就聚合 —— 层内计数快照 / 折叠出生判成就入 pendingByTier /
 *   个体层与折叠计数器合并。
 * 第 4 节 4-3（2026-12-23）：子嗣名册汇总行 —— 人口层摘要（性别 / 已婚 / 已故 / 按代）/
 *   courtSummary 计入人口层 / populationLayerSummary getter。
 * 第 5 节（2026-12-23）：离线块精算 —— 引擎逐日 aliveByDay / workableByDay /
 *   settlePopulationJobsOf 的 workableByDay 模式（逐日排岗 / 取整 / 进位）/
 *   离线索引 skipChild 不再收孙辈凡人 / 块化路径人口岗位精算与灵石延后。
 *
 *   node scripts/verify-population.mjs           完整输出
 *   node scripts/verify-population.mjs --list    只列断言标题
 *   VERIFY_FILTER=折叠 node scripts/verify-population.mjs --quiet
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FAMILY_JOBS,
  GAME_SECONDS_PER_DAY,
  TUNING,
  buildOffspringIndexOf,
  familyJobAgeLimitsOf,
  familyJobExpectedBonusOf,
  familyJobOutputOf,
  offspringDeathSecondsOf,
  recoveryDaysOf
} from '../src/plugins/innerCourt.js'
import { buildInitialOffspring, newOffspring } from '../src/plugins/innerCourtData.js'
import { expectedJobSecondaryCountOf } from '../src/plugins/traitRoll.js'
import {
  birthCountersSnapshotOf,
  buildBirthCountersOf,
  emptyBirthCountersSnapshotOf
} from '../src/plugins/offspringAchievements.js'
import { lotteryPendingByTierCountOf } from '../src/plugins/lottery.js'
import { actions as lotteryActions } from '../src/stores/modules/lottery.js'
import {
  POPULATION_FOLD_ENABLED,
  POPULATION_LAYER_MIN_GENERATION,
  POPULATION_LAYER_THRESHOLD,
  POPULATION_LAYER_VERSION,
  POPULATION_MARRY_AGE,
  addOffspringBirthToPopulationLayer,
  advancePopulationLayer,
  aliveOffspringCountOf,
  assignPopulationJobsOf,
  emptyPopulationLayer,
  foldOffspringIntoPopulation,
  isPopulationCandidateOf,
  populationAliveCountOf,
  populationCycleDaysOf,
  populationFertileBoundsOf,
  populationFertileWeightOf,
  populationListSummaryOf,
  populationSummaryOf,
  populationWorkableCountOf,
  settlePopulationJobsOf,
  shouldFoldOffspringIntoPopulation
} from '../src/plugins/offspringPopulation.js'
import {
  actions as innerCourtActions,
  getters as innerCourtGetters
} from '../src/stores/modules/innerCourt.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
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
    const ak = Object.keys(a)
    const bk = Object.keys(b)
    return ak.length === bk.length && ak.every(key => eq(a[key], b[key]))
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

const DAY = GAME_SECONDS_PER_DAY
const YEAR = 365 * DAY
const NOW = 1_000_000 * DAY
const ageBirth = age => NOW - age * YEAR

/** 800 条 gen2 凡人填充（男 400 女 400，age 10，无配偶） */
const filler = () => {
  const list = []
  for (let i = 0; i < 400; i += 1) {
    list.push(
      newOffspring({
        id: `m${i}`,
        name: `桂大郎${i}`,
        gender: 'male',
        generation: 2,
        branchNo: 1,
        birthTime: ageBirth(10),
        hasRoot: false
      })
    )
    list.push(
      newOffspring({
        id: `f${i}`,
        name: `桂大娘${i}`,
        gender: 'female',
        generation: 2,
        branchNo: 1,
        birthTime: ageBirth(10),
        hasRoot: false
      })
    )
  }
  return list
}

// ================= 一、数据结构与常量 =================
check('常量：版本 1', POPULATION_LAYER_VERSION, 1)
check('常量：阈值 800', POPULATION_LAYER_THRESHOLD, 800)
check('常量：最小代码代 2（孙辈）', POPULATION_LAYER_MIN_GENERATION, 2)
check('常量：第 3 节读档开关已开启（true）', POPULATION_FOLD_ENABLED, true)

const emptyLayer = emptyPopulationLayer()
check('结构：新层 version 0 / 计数 0 / 四个空容器', [
  emptyLayer.version,
  emptyLayer.totalAlive,
  emptyLayer.totalDead,
  emptyLayer.cohorts.length,
  emptyLayer.deathQueue.length,
  emptyLayer.pending.length,
  Object.keys(emptyLayer.jobs).length
], [0, 0, 0, 0, 0, 0, 0])
check('结构：emptyPopulationLayer 与 buildInitialOffspring().population 键一致', Object.keys(emptyLayer).sort(), Object.keys(buildInitialOffspring().population).sort())
check('结构：新档 population.version = 0（未启用，等 >800 再折叠）', buildInitialOffspring().population.version, 0)

// ================= 二、触发判定 =================
const list800 = filler()
check('触发：800 人存活 → 不触发（须严格大于 800）', shouldFoldOffspringIntoPopulation(list800), false)
check('触发：801 人存活 → 触发', shouldFoldOffspringIntoPopulation([...list800, newOffspring({ id: 'x1' })]), true)
const listWithDead = [
  ...list800,
  ...Array.from({ length: 50 }, (_, i) =>
    newOffspring({ id: `d${i}`, status: 'passed_away', generation: 2 })
  )
]
check('触发：只数存活（800 活 + 50 已故 = 不触发）', [
  aliveOffspringCountOf(listWithDead),
  shouldFoldOffspringIntoPopulation(listWithDead)
], [800, false])
check('判定：gen1 凡人保留（不折叠）', isPopulationCandidateOf(newOffspring({ generation: 1, hasRoot: false })), false)
check('判定：gen2 有灵根保留（不折叠）', isPopulationCandidateOf(newOffspring({ generation: 2, hasRoot: true })), false)
check('判定：gen2 无灵根 → 折叠', isPopulationCandidateOf(newOffspring({ generation: 2, hasRoot: false })), true)
check('判定：gen3 无灵根 → 折叠', isPopulationCandidateOf(newOffspring({ generation: 3, hasRoot: false })), true)
check('判定：generation 缺失按 1（不折叠）', isPopulationCandidateOf({ id: 'noGen', hasRoot: false }), false)

// ================= 三、折叠 =================
const untriggered = foldOffspringIntoPopulation(list800, NOW)
check('折叠：未触发时原样返回（kept 同引用 / 无移除 / population=null）', [
  untriggered.triggered,
  untriggered.kept === list800,
  untriggered.removedCount,
  untriggered.population,
  untriggered.returnedItems.length
], [false, true, 0, null, 0])

const gen1Mortal = newOffspring({ id: 's_gen1_mortal', name: '桂甲', gender: 'male', generation: 1, hasRoot: false })
const gen1Root = newOffspring({ id: 's_gen1_root', name: '桂乙', gender: 'male', generation: 1, hasRoot: true })
const gen2Root = newOffspring({ id: 's_gen2_root', name: '桂丙', gender: 'male', generation: 2, hasRoot: true })
const married25 = newOffspring({
  id: 's_married25',
  name: '桂丁',
  gender: 'male',
  generation: 2,
  branchNo: 1,
  birthTime: ageBirth(25),
  spouse: { name: '王氏', kind: 'mortal', rank: 2 }
})
const pregnant30 = newOffspring({
  id: 's_pregnant30',
  name: '桂戊',
  gender: 'male',
  generation: 2,
  branchNo: 1,
  birthTime: ageBirth(30),
  spouse: { name: '李氏', kind: 'mortal', rank: 1 },
  spouseStatus: 'pregnant',
  spouseStatusEndTime: NOW + 280 * DAY
})
const recovering30 = newOffspring({
  id: 's_recovering30',
  name: '桂己',
  gender: 'male',
  generation: 2,
  branchNo: 1,
  birthTime: ageBirth(30),
  spouse: { name: '赵氏', kind: 'mortal', rank: 3 },
  spouseStatus: 'recovering',
  spouseStatusEndTime: NOW + 100 * DAY
})
const weaponItem = { id: 'w1', name: '桃木剑', category: '灵器', equipSlot: 'weapon', quality: '下', tier: 1 }
const bodyItem = { id: 'b1', name: '粗布衣', category: '灵器', equipSlot: 'body', quality: '下', tier: 1 }
const equipped12 = newOffspring({
  id: 's_equipped12',
  name: '桂庚',
  gender: 'male',
  generation: 2,
  branchNo: 1,
  birthTime: ageBirth(12),
  equipment: { weapon: weaponItem, body: bodyItem }
})
const deadItem = { id: 'w2', name: '旧木刀', category: '灵器', equipSlot: 'weapon', quality: '下', tier: 1 }
const dead2 = newOffspring({
  id: 's_dead2',
  name: '桂辛',
  gender: 'male',
  generation: 2,
  branchNo: 1,
  birthTime: ageBirth(70),
  status: 'passed_away',
  equipment: { weapon: deadItem, body: null }
})
const workerFemale20 = newOffspring({
  id: 's_worker20',
  name: '桂壬',
  gender: 'female',
  generation: 2,
  branchNo: 1,
  birthTime: ageBirth(20),
  job: 'woodcutter',
  traits: [{ id: 't1' }],
  achievementIds: ['first_child']
})
const gen3Mortal5 = newOffspring({
  id: 's_gen3',
  name: '桂癸',
  gender: 'male',
  generation: 3,
  branchNo: 2,
  birthTime: ageBirth(5),
  hasRoot: false
})

const list = [
  ...list800,
  gen1Mortal,
  gen1Root,
  gen2Root,
  married25,
  pregnant30,
  recovering30,
  equipped12,
  dead2,
  workerFemale20,
  gen3Mortal5
]
const folded = foldOffspringIntoPopulation(list, NOW)
const layer = folded.population
const cohortOf = (branchNo, generation, gender) =>
  layer.cohorts.find(c => c.branchNo === branchNo && c.generation === generation && c.gender === gender)

check('折叠：触发并产出 version 1', [folded.triggered, layer.version], [true, 1])
check('折叠：kept = 3 条个体（gen1 凡人 / gen1 有灵根 / gen2 有灵根）', folded.kept.map(c => c.id), [
  's_gen1_mortal',
  's_gen1_root',
  's_gen2_root'
])
check('折叠：removed 807 条（800 填充 + 7 个孙辈凡人）', [folded.removedCount, folded.removedIds.length], [807, 807])
check('折叠：totalAlive 806 / totalDead 1', [layer.totalAlive, layer.totalDead], [806, 1])
check('折叠：populationAliveCountOf = 806', populationAliveCountOf(layer), 806)

const maleCohort = cohortOf(1, 2, 'male')
const femaleCohort = cohortOf(1, 2, 'female')
const gen3Cohort = cohortOf(2, 3, 'male')
check('折叠：男 cohort（支脉 1 · 代 2）年龄桶', [
  maleCohort.ages['10'],
  maleCohort.ages['12'],
  maleCohort.ages['25'],
  maleCohort.ages['30']
], [400, 1, 1, 2])
check('折叠：已婚只数有配偶的男性（25 岁 1 / 30 岁 2）', [
  maleCohort.marriedAges['10'],
  maleCohort.marriedAges['25'],
  maleCohort.marriedAges['30']
], [undefined, 1, 2])
check('折叠：女 cohort（支脉 1 · 代 2）年龄桶 10 岁 400 / 20 岁 1', [
  femaleCohort.ages['10'],
  femaleCohort.ages['20'],
  Object.keys(femaleCohort.marriedAges).length
], [400, 1, 0])
check('折叠：gen3 进自己的 cohort（支脉 2 · 代 3 · 男 5 岁）', [
  gen3Cohort.ages['5'],
  layer.cohorts.length
], [1, 3])
check('折叠：cohort 不残留已故条目（dead2 不进任何桶）', [
  maleCohort.ages['70'],
  layer.cohorts.reduce((n, c) => n + (c.ages['70'] || 0), 0)
], [undefined, 0])

check('折叠：pending = 2 条按到期时刻升序（recovering 100 天 → pregnant 280 天）', layer.pending, [
  { at: NOW + 100 * DAY, kind: 'recovering', branchNo: 1, generation: 2 },
  { at: NOW + 280 * DAY, kind: 'pregnant', branchNo: 1, generation: 2 }
])
check('折叠：deathQueue 按 at 升序', layer.deathQueue.every((d, i, arr) => i === 0 || arr[i - 1].at <= d.at), true)
check('折叠：deathQueue 总人数 = 806（存活凡人全在队）', layer.deathQueue.reduce((n, d) => n + d.count, 0), 806)
const marriedDeath = offspringDeathSecondsOf(married25)
const deathHit = layer.deathQueue.find(d => Math.abs(d.at - marriedDeath) < 1e-6)
check('折叠：寿终到期时刻沿用逐人寿命（含 ±5% 偏移）', !!deathHit && deathHit.branchNo === 1 && deathHit.generation === 2 && deathHit.gender === 'male', true)
const dead2Death = offspringDeathSecondsOf(dead2)
check('折叠：已故条目不进 deathQueue', layer.deathQueue.some(d => Math.abs(d.at - dead2Death) < 1e-6), false)

check('折叠：装备退回（equipped12 两件 + dead2 一件 = 3 件）', folded.returnedItems.map(r => `${r.childId}:${r.slot}`), [
  's_equipped12:weapon',
  's_equipped12:body',
  's_dead2:weapon'
])
check('折叠：被折叠条目的装备槽已清空', [equipped12.equipment.weapon, equipped12.equipment.body, dead2.equipment.weapon], [null, null, null])
check('折叠：岗位 / 词条 / 成就随条目丢弃（jobs 为空对象）', [
  Object.keys(layer.jobs).length,
  folded.kept.includes(workerFemale20),
  folded.removedIds.includes('s_worker20')
], [0, false, true])
check('折叠：汇总按代（2 代 805 / 3 代 1 / 合计 806）', populationSummaryOf(layer), {
  total: 806,
  byGeneration: { 2: 805, 3: 1 }
})

// ================= 四、store 迁移（开关 / 幂等 / 保留计数） =================
const makeStore = over => ({
  clockGameTime: NOW,
  items: [],
  offspring: {
    list: over.list,
    gacha: { totalDraws: 123, pityNoRoot: 4 },
    nextChildSeq: 999,
    population: emptyPopulationLayer()
  },
  migrateOffspringPopulation: innerCourtActions.migrateOffspringPopulation
})

const offStore = makeStore({ list: filler() })
check('store：显式关闭开关（enabled=false）不折叠，返回 false', offStore.migrateOffspringPopulation({ enabled: false }), false)
check('store：显式关闭后 list / items / version 原样', [
  offStore.offspring.list.length,
  offStore.items.length,
  offStore.offspring.population.version
], [800, 0, 0])

const defaultOnStore = makeStore({
  list: [
    ...filler(),
    newOffspring({
      id: 'extra_default',
      gender: 'male',
      generation: 2,
      branchNo: 1,
      birthTime: ageBirth(10),
      hasRoot: false
    })
  ]
})
check('store：默认开关（true）下 >800 读档自动折叠（801 条全折）', [
  defaultOnStore.migrateOffspringPopulation(),
  defaultOnStore.offspring.list.length,
  defaultOnStore.offspring.population.version,
  defaultOnStore.offspring.population.totalAlive
], [true, 0, 1, 801])

const onStore = makeStore({
  list: [
    ...filler(),
    newOffspring({
      id: 'extra',
      gender: 'male',
      generation: 2,
      branchNo: 1,
      birthTime: ageBirth(10),
      hasRoot: false
    })
  ]
})
const onChanged = onStore.migrateOffspringPopulation({ enabled: true })
check('store：启用后折叠（801 条无灵根全折）', [onChanged, onStore.offspring.list.length], [true, 0])
check('store：population 版本置 1 并记 801 存活', [
  onStore.offspring.population.version,
  onStore.offspring.population.totalAlive
], [1, 801])
check('store：nextChildSeq / gacha 计数不动', [
  onStore.offspring.nextChildSeq,
  onStore.offspring.gacha.totalDraws,
  onStore.offspring.gacha.pityNoRoot
], [999, 123, 4])
check('store：单向幂等（二次启用调用返回 false）', onStore.migrateOffspringPopulation({ enabled: true }), false)
check('store：版本 1 后跌回 800 以下也不恢复（层保留）', onStore.offspring.population.totalAlive, 801)

const underStore = makeStore({ list: filler().slice(0, 799) })
check('store：未过线（799）启用也不折叠', underStore.migrateOffspringPopulation({ enabled: true }), false)

const gearStore = makeStore({
  list: [
    ...filler(),
    newOffspring({
      id: 'g_equipped',
      gender: 'male',
      generation: 2,
      branchNo: 1,
      birthTime: ageBirth(12),
      equipment: { weapon: { ...weaponItem }, body: null }
    })
  ]
})
const gearChanged = gearStore.migrateOffspringPopulation({ enabled: true })
check('store：装备退回背包（items 从 0 → 1）', [gearChanged, gearStore.items.length, gearStore.items[0].name], [true, 1, '桃木剑'])
check('store：原个体层只剩保留项（此例 0 条）', gearStore.offspring.list.length, 0)

// ================= 五、静态扫描 =================
const source = readFileSync(join(root, 'src/plugins/offspringPopulation.js'), 'utf8')
check('静态：offspringPopulation.js 不 import Vue', /from ['"]vue['"]/.test(source), false)
check('静态：offspringPopulation.js 不 import Pinia', /pinia/.test(source), false)
check('静态：offspringPopulation.js 不 import store', /stores\//.test(source), false)

// ================= 六、期望引擎（第 2 节） =================
const PREG = Number(TUNING.pregnancy?.days) || 280
const RECOV = recoveryDaysOf('mortal')

/** 常数 rng（控制受孕取整 / 抽母亲位阶 / 子嗣性别走向） */
const constRng = v => () => v

/** 最小层：单支脉 1、代 2、指定年龄的 1 男 1 女（默认已婚） */
const engineLayer = ({ age = 14, married = true, generation = 2, males = 1, females = 1 } = {}) => {
  const layer = emptyPopulationLayer()
  layer.version = 1
  layer.cohorts = [
    {
      branchNo: 1,
      generation,
      gender: 'male',
      ages: { [age]: males },
      marriedAges: married ? { [age]: males } : {},
      phaseMean: 0
    },
    { branchNo: 1, generation, gender: 'female', ages: { [age]: females }, marriedAges: {}, phaseMean: 0 }
  ]
  layer.totalAlive = males + females
  return layer
}

/** 逐日推进，返回 [{ day, res }]（day 从 1 起；res 为该日结果） */
const runDays = (layerInput, { days, rng = constRng(0.99), cap = Infinity, gacha = null, breedMaxGeneration = Infinity }) => {
  const state = { layer: layerInput, gacha: gacha || { totalDraws: 1, pityNoRoot: 0 } }
  const trace = []
  for (let day = 1; day <= days; day += 1) {
    const res = advancePopulationLayer(state.layer, {
      fromSeconds: (day - 1) * DAY,
      toSeconds: day * DAY,
      populationCap: cap,
      breedMaxGeneration,
      gacha: state.gacha,
      rng
    })
    state.layer = res.layer
    state.gacha = res.gacha
    trace.push({ day, res })
  }
  return trace
}
const layerAt = (trace, day) => trace[day - 1].res.layer
const firstDayWhere = (trace, pred) => trace.find(pred)?.day ?? null
const pregCountOf = layer => layer.pregnancies.reduce((s, p) => s + (Number(p.count) || 0), 0)
const marriedCountOf = layer =>
  layer.cohorts
    .filter(c => c.gender === 'male')
    .reduce((s, c) => s + Object.values(c.marriedAges).reduce((n, v) => n + (Number(v) || 0), 0), 0)

// —— 育龄窗口与周期口径 ——
const bounds = populationFertileBoundsOf()
check('引擎：育龄窗口边界（减一个孕期）', [
  Number(bounds.fullEnd.toFixed(4)),
  Number(bounds.zeroAt.toFixed(4))
], [Number((14 + 50 - 22 - PREG / 365).toFixed(4)), Number((14 + 50 - 16 - PREG / 365).toFixed(4))])
check('引擎：育龄权重（婚龄起满系数 → 线性 → 育龄终点 0）', [
  populationFertileWeightOf(POPULATION_MARRY_AGE - 0.1, bounds),
  populationFertileWeightOf(20, bounds),
  populationFertileWeightOf((bounds.fullEnd + bounds.zeroAt) / 2, bounds),
  populationFertileWeightOf(bounds.zeroAt, bounds)
], [0, 1, 0.5, 0])
check('引擎：单胎周期口径 = 孕期 + 休养 + 1/p', Number(populationCycleDaysOf().toFixed(4)), Number((PREG + RECOV + 1 / TUNING.breeding.naturalChance.mortal).toFixed(4)))

// —— 孕期 / 休养队列 ——
const t1 = runDays(engineLayer(), { days: 900 })
const firstPregDay = firstDayWhere(t1, x => x.res.layer.pregnancies.length > 0)
const firstBirthDay = firstDayWhere(t1, x => x.res.births.length > 0)
check('引擎：孕期恰好 280 天（受孕日 → 出生日）', [firstPregDay, firstBirthDay, firstBirthDay - firstPregDay], [4, 284, PREG])
check('引擎：出生当天入产后休养队列（234 天后到期）', layerAt(t1, firstBirthDay).recoveries, [
  { at: (firstBirthDay + RECOV) * DAY, branchNo: 1, generation: 2, count: 1 }
])
check('引擎：休养期间不再受孕（出生后到休养到期前无在孕）', (
  t1.filter(x => x.day > firstBirthDay && x.day <= firstBirthDay + RECOV).every(x => x.res.layer.pregnancies.length === 0)
), true)
check('引擎：休养到期当天仍不可受孕（严格小于出队），次日才解禁', [
  layerAt(t1, firstBirthDay + RECOV).recoveries.length,
  layerAt(t1, firstBirthDay + RECOV + 1).recoveries.length
], [1, 0])
const secondPregDay = firstDayWhere(t1, x => x.day > firstBirthDay && x.res.layer.pregnancies.length > 0)
check('引擎：第二轮受孕发生在休养到期之后', secondPregDay > firstBirthDay + RECOV, true)
const birthEvent = t1[firstBirthDay - 1].res.births[0]
const newCohort = layerAt(t1, firstBirthDay).cohorts.find(c => c.generation === 3)
check('引擎：出生（无灵根）落 0 岁桶 + totalAlive +1 + 记录出生位相', [
  birthEvent.hasRoot,
  !!newCohort,
  newCohort?.ages['0'],
  layerAt(t1, firstBirthDay).totalAlive,
  Number(newCohort?.phaseMean)
], [false, true, 1, 3, firstBirthDay % 365])

// —— 婚配对列 ——
const t2 = runDays(engineLayer({ age: 0, married: false }), {
  days: 14 * 365 + 2,
  rng: constRng(0.99),
  // 补一条婚配队列：出生（第 0 天）起满 14 年
})
check('引擎：未婚层（无婚配对列）一直不成婚', marriedCountOf(layerAt(t2, 14 * 365 + 2)), 0)
const mkUnmarried = () => {
  const layer = engineLayer({ age: 0, married: false })
  layer.marryQueue = [{ at: 14 * 365 * DAY, branchNo: 1, generation: 2, count: 1 }]
  return layer
}
const t3 = runDays(mkUnmarried(), { days: 14 * 365 + 2, rng: constRng(0.99) })
check('引擎：满 14 岁当天才转已婚（前一日仍是未婚）', [
  marriedCountOf(layerAt(t3, 14 * 365 - 1)),
  marriedCountOf(layerAt(t3, 14 * 365)),
  layerAt(t3, 14 * 365).cohorts.find(c => c.gender === 'male' && c.generation === 2).marriedAges
], [0, 1, { 14: 1 }])
check('引擎：婚配计入返回的 married 计数', t3[14 * 365 - 1].res.married, 1)

// —— marryQueue 不给死亡者办喜事 ——
const deadBeforeMarry = () => {
  const layer = engineLayer({ age: 0, married: false, males: 2, females: 1 })
  layer.deathQueue = [{ at: 5 * 365 * DAY, age: 5, branchNo: 1, generation: 2, gender: 'male', count: 1 }]
  layer.marryQueue = [{ at: 14 * 365 * DAY, branchNo: 1, generation: 2, count: 2 }]
  return layer
}
const t4 = runDays(deadBeforeMarry(), { days: 14 * 365 + 1, rng: constRng(0.99) })
check('引擎：早亡一人后只给活着的办婚配（2 条队列 → 1 人已婚）', [
  marriedCountOf(layerAt(t4, 14 * 365)),
  t4[14 * 365 - 1].res.married,
  layerAt(t4, 14 * 365).totalAlive
], [1, 1, 2])
check('引擎：全族死亡时婚配队列不成婚（无活人可配）', (() => {
  const layer = engineLayer({ age: 0, married: false })
  layer.deathQueue = [{ at: 3 * 365 * DAY, age: 3, branchNo: 1, generation: 2, gender: 'male', count: 1 }]
  layer.marryQueue = [{ at: 14 * 365 * DAY, branchNo: 1, generation: 2, count: 1 }]
  const tr = runDays(layer, { days: 14 * 365 + 1, rng: constRng(0.99) })
  return marriedCountOf(layerAt(tr, 14 * 365 + 1))
})(), 0)

// —— 人口上限只拦新受孕（+ 满员不婚配、在途照常出生、腾出名额后补办） ——
const capLayer = engineLayer()
check('上限：满员（totalAlive = cap）不受孕 —— 400 天零出生、零在孕、逐日计满员', (() => {
  const tr = runDays(capLayer, { days: 400, rng: constRng(0.99), cap: 2 })
  const last = tr[tr.length - 1].res
  return [
    last.births.length,
    last.layer.pregnancies.length,
    tr.reduce((s, x) => s + x.res.cappedDays, 0),
    tr.reduce((s, x) => s + x.res.births.length, 0)
  ]
})(), [0, 0, 400, 0])
const inFlightLayer = () => {
  const layer = engineLayer()
  layer.pregnancies = [{ at: 6 * DAY, branchNo: 1, generation: 2, count: 1 }]
  return layer
}
const t5 = runDays(inFlightLayer(), { days: 20, rng: constRng(0.99), cap: 2 })
check('上限：满员时在途孕照常出生，且不引起新受孕', [
  t5.reduce((s, x) => s + x.res.births.length, 0),
  firstDayWhere(t5, x => x.res.births.length > 0),
  layerAt(t5, 20).totalAlive,
  t5.reduce((s, x) => s + x.res.cappedDays, 0),
  t5[19].res.layer.pregnancies.length
], [1, 6, 3, 20, 0])
check('上限：在途出生后照样进休养队列（不受满员影响）', layerAt(t5, 20).recoveries, [
  { at: (6 + RECOV) * DAY, branchNo: 1, generation: 2, count: 1 }
])
const capMarryLayer = () => {
  const layer = engineLayer({ age: 0, married: false })
  layer.marryQueue = [{ at: 14 * 365 * DAY, branchNo: 1, generation: 2, count: 1 }]
  return layer
}
const tm = runDays(capMarryLayer(), { days: 14 * 365 + 5, rng: constRng(0.99), cap: 2 })
check('上限：满员不婚配（队列留队）', [
  marriedCountOf(layerAt(tm, 14 * 365 + 5)),
  layerAt(tm, 14 * 365 + 5).marryQueue.length
], [0, 1])
check('上限：腾出名额后队列补办婚配', (() => {
  const layer = layerAt(tm, 14 * 365 + 5)
  layer.totalAlive = 1
  const res = advancePopulationLayer(layer, {
    fromSeconds: (14 * 365 + 5) * DAY,
    toSeconds: (14 * 365 + 6) * DAY,
    populationCap: 2,
    rng: constRng(0.99)
  })
  return [marriedCountOf(res.layer), res.layer.marryQueue.length, res.married]
})(), [1, 0, 1])

// —— 随机舍入无偏 ——
const roundingCheck = rngValue => {
  const couples = 300
  const days = 12
  const tr = runDays(engineLayer({ males: couples, females: couples }), { days, rng: constRng(rngValue) })
  let cum = 0
  let sumAvail = 0
  for (const { res } of tr) {
    sumAvail += Math.max(couples - cum, 0)
    cum = pregCountOf(res.layer)
  }
  return {
    diff: Math.abs(cum - sumAvail * TUNING.breeding.naturalChance.mortal),
    carry: Math.abs(tr[days - 1].res.layer.birthCarry),
    cum
  }
}
const roundLow = roundingCheck(0)
const roundHigh = roundingCheck(0.9999)
check('舍入：长期受孕数 = 每日受孕期望之和（±1 内），进位余量留 (−1, 1)', [
  roundLow.diff <= 1,
  roundHigh.diff <= 1,
  roundLow.carry < 1,
  roundHigh.carry < 1,
  roundLow.cum > roundHigh.cum || roundLow.cum === roundHigh.cum
], [true, true, true, true, true])
check('舍入：极端取整方向下总受孕数仍一致（相差 ≤ 1）', Math.abs(roundLow.cum - roundHigh.cum) <= 1, true)

// —— 迁移 pending 一次性事件 ——
const pendingLayer = () => {
  const layer = engineLayer({ age: 50 }) // 已过育龄 → 不会自己受孕，出生只能来自 pending
  layer.pending = [
    { at: 5 * DAY, kind: 'recovering', branchNo: 1, generation: 2 },
    { at: 10 * DAY, kind: 'pregnant', branchNo: 1, generation: 2 }
  ]
  return layer
}
const t6 = runDays(pendingLayer(), { days: 400, rng: constRng(0.99) })
const pendingBirths = t6.flatMap(x => x.res.births.map(b => x.day))
check('迁移 pending：pregnant 到期出 1 胎（recovering 条目不生）', [pendingBirths.length, pendingBirths[0]], [1, 10])
check('迁移 pending：到期即出队（一次性，后续不再重放）', [
  layerAt(t6, 5).pending.map(p => p.kind),
  layerAt(t6, 10).pending.length,
  t6.filter(x => x.day > 10).reduce((s, x) => s + x.res.births.length, 0)
], [['pregnant'], 0, 0])
check('迁移 pending：已孕出生后同样入产后休养队列，到期次日清队', [
  layerAt(t6, 10).recoveries,
  layerAt(t6, 10 + 1 + RECOV).recoveries.length
], [[{ at: (10 + RECOV) * DAY, branchNo: 1, generation: 2, count: 1 }], 0])
const pendingBusyLayer = () => {
  const layer = engineLayer()
  layer.pending = [{ at: 10 * DAY, kind: 'recovering', branchNo: 1, generation: 2 }]
  return layer
}
const t7 = runDays(pendingBusyLayer(), { days: 20, rng: constRng(0.99) })
const pendingBusyPregDay = firstDayWhere(t7, x => x.res.layer.pregnancies.length > 0)
check('迁移 pending：休养条目到期前算忙碌（不算空闲受孕）', pendingBusyPregDay > 10, true)

// ================= 七、在线日结核心接入（第 3 节 · 一） =================
const LIFE_YEARS = Number(TUNING.lifecycle?.mortalLifespan) || 80
const makeDailyStore = ({
  population = null,
  list = [],
  gacha = { totalDraws: 1, pityNoRoot: 0 },
  cap = 100000
} = {}) => {
  const ctx = {
    clockGameTime: 0,
    name: '桂冈',
    shrineRootChanceBonus: 0,
    offspringPopulationCap: cap,
    lottery: {
      pendingByTier: { gray: 0, white: 0, green: 0, blue: 0, purple: 0 },
      pulled: 0,
      recent: []
    },
    offspring: {
      list,
      population: population || emptyPopulationLayer(),
      gacha: { ...gacha },
      nextChildSeq: 1,
      pendingBirthIds: []
    },
    logs: [],
    weeks: [],
    pushCourtLog(text) {
      this.logs.push(text)
    },
    recordCourtWeek(patch, at) {
      this.weeks.push({ patch, at })
    },
    offspringBirthRankOf: () => 1,
    noteOffspringBirthAchievements: () => {}
  }
  ctx.appendLotteryDrawsOf = lotteryActions.appendLotteryDrawsOf
  ctx.recordFoldedBirthsLotteryOf = lotteryActions.recordFoldedBirthsLotteryOf
  ctx.materializePopulationRootBirth = innerCourtActions.materializePopulationRootBirth
  ctx.deliverGrandchild = innerCourtActions.deliverGrandchild
  return ctx
}

// 1) 单笔凡人出生入层（纯函数）
const seedLayer = engineLayer({ age: 14, males: 1, females: 1 })
const addedLayer = addOffspringBirthToPopulationLayer(seedLayer, {
  branchNo: 1,
  generation: 3,
  gender: 'male',
  at: 7 * DAY
})
const addedCohort = addedLayer.cohorts.find(c => c.generation === 3 && c.gender === 'male')
check('日结：单笔无灵根出生入层（不改入参 / 0 岁桶 / 寿终与婚配队列）', [
  seedLayer.totalAlive,
  seedLayer.cohorts.some(c => c.generation === 3),
  addedLayer.totalAlive,
  addedCohort?.ages['0'],
  addedLayer.deathQueue.some(
    d => d.at === 7 * DAY + LIFE_YEARS * 365 * DAY && d.generation === 3 && d.count === 1
  ),
  addedLayer.marryQueue.some(
    m => m.at === 7 * DAY + POPULATION_MARRY_AGE * 365 * DAY && m.generation === 3 && m.count === 1
  )
], [2, false, 3, 1, true, true])

// 2) 在线日结：无灵根出生只进人口层
const pendingOnlyLayer = engineLayer({ age: 50 })
pendingOnlyLayer.pending = [{ at: 5 * DAY, kind: 'pregnant', branchNo: 1, generation: 2, count: 1 }]
const pendingOnlyStore = makeDailyStore({
  population: pendingOnlyLayer,
  gacha: { totalDraws: 1, pityNoRoot: 0 }
})
const pendingOnlyRes = innerCourtActions.advanceOffspringPopulationLayer.call(
  pendingOnlyStore,
  10 * DAY,
  10,
  { fromSeconds: 0, rng: constRng(0.99) }
)
check('日结：无灵根出生只入人口层（不建条目 / gacha 记抽 / 周报记添丁）', [
  pendingOnlyRes.births,
  pendingOnlyRes.rooted,
  pendingOnlyStore.offspring.list.length,
  pendingOnlyStore.offspring.population.totalAlive,
  pendingOnlyStore.offspring.gacha.totalDraws,
  pendingOnlyStore.offspring.gacha.pityNoRoot,
  pendingOnlyStore.weeks.some(w => w.patch.grandchildren === 1 && w.at === 10 * DAY),
  pendingOnlyStore.logs.some(line => line.includes('家族添丁 1 人'))
], [1, 0, 0, 3, 2, 1, true, true])

// 3) 灵根出生物化进个体层（临时凡人父亲 a_<seq> + 母亲信息 + roll 不重掷）
const rootLayer = engineLayer({ age: 50 })
rootLayer.pending = [{ at: 5 * DAY, kind: 'pregnant', branchNo: 1, generation: 2, count: 1 }]
const pityStart = Math.max((Number(TUNING.draw?.pityRootLimit) || 20) - 1, 0)
const rootStore = makeDailyStore({
  population: rootLayer,
  gacha: { totalDraws: 5, pityNoRoot: pityStart }
})
const rootRes = innerCourtActions.advanceOffspringPopulationLayer.call(
  rootStore,
  10 * DAY,
  10,
  { fromSeconds: 0, rng: constRng(0.99) }
)
const rootChild = rootStore.offspring.list[0]
check('日结：灵根出生物化进个体层（父亲 a_+seq / 母亲信息 / 只进个体层）', [
  rootRes.births,
  rootRes.rooted,
  rootStore.offspring.list.length,
  rootChild?.hasRoot,
  rootChild?.generation,
  rootChild?.branchNo,
  rootChild?.fatherId,
  rootChild?.fatherName,
  typeof rootChild?.motherName === 'string' && rootChild.motherName.length > 0,
  rootChild?.motherRankAtBirth >= 1 && rootChild?.motherRankAtBirth <= 3,
  rootChild?.birthTime,
  rootChild?.name?.charAt(0),
  rootStore.offspring.population.totalAlive,
  rootStore.offspring.nextChildSeq,
  rootStore.offspring.gacha.totalDraws,
  rootStore.offspring.gacha.pityNoRoot
], [1, 1, 1, true, 3, 1, 'a_0001', '桂氏凡人', true, true, 5 * DAY, '桂', 2, 2, 6, 0])

// 4) 人口上限：层内满员 / 个体层占满均不新受孕
const capLayerStore = makeDailyStore({
  population: engineLayer({ age: 14 }),
  cap: 2
})
const capLayerRes = innerCourtActions.advanceOffspringPopulationLayer.call(
  capLayerStore,
  400 * DAY,
  400,
  { fromSeconds: 0, rng: constRng(0.99) }
)
check('日结：层满员（cap=2）400 天零出生零在孕', [
  capLayerRes.births,
  capLayerStore.offspring.population.totalAlive,
  capLayerStore.offspring.population.pregnancies.length
], [0, 2, 0])
const indivAlive = [
  newOffspring({ id: 'ind1', name: '桂甲', gender: 'male', generation: 1 }),
  newOffspring({ id: 'ind2', name: '桂乙', gender: 'female', generation: 1 })
]
const capIndivStore = makeDailyStore({
  population: engineLayer({ age: 14 }),
  list: indivAlive,
  cap: 2
})
const capIndivRes = innerCourtActions.advanceOffspringPopulationLayer.call(
  capIndivStore,
  400 * DAY,
  400,
  { fromSeconds: 0, rng: constRng(0.99) }
)
check('日结：个体层已占满上限 → 人口层 0 出生', [
  capIndivRes.births,
  capIndivStore.offspring.population.pregnancies.length
], [0, 0])

// 5) 个体层生育的孙辈凡人直接进人口层；层未启用时行为不变
const foldSon = newOffspring({
  id: 's_fold',
  name: '桂大郎',
  gender: 'male',
  generation: 1,
  branchNo: 1,
  hasRoot: false,
  spouse: { name: '王氏', kind: 'mortal', rank: 1, rootCount: 0, roots: [], birthTime: -10 * 365 * DAY }
})
const foldBirthStore = makeDailyStore({
  population: engineLayer({ age: 14 }),
  gacha: { totalDraws: 50, pityNoRoot: 0 }
})
const foldBirthOut = innerCourtActions.deliverGrandchild.call(
  foldBirthStore,
  foldSon,
  3 * DAY,
  constRng(0.99)
)
const foldBirthLayer = foldBirthStore.offspring.population
const gen2Zero = foldBirthLayer.cohorts
  .filter(c => c.generation === 2)
  .reduce((n, c) => n + (Number(c.ages['0']) || 0), 0)
check('日结：个体层生育的孙辈凡人直接进人口层（不建条目 / 不占 seq）', [
  foldBirthOut?.folded,
  foldBirthStore.offspring.list.length,
  foldBirthStore.offspring.nextChildSeq,
  foldBirthLayer.totalAlive,
  gen2Zero,
  foldBirthStore.offspring.gacha.totalDraws
], [true, 0, 1, 3, 1, 51])
const noLayerStore = makeDailyStore({ gacha: { totalDraws: 50, pityNoRoot: 0 } })
const noLayerOut = innerCourtActions.deliverGrandchild.call(
  noLayerStore,
  foldSon,
  3 * DAY,
  constRng(0.99)
)
check('日结：人口层未启用时 deliverGrandchild 照旧建个体条目', [
  !!noLayerOut?.id && noLayerOut.id.startsWith('c_'),
  noLayerOut?.generation,
  noLayerOut?.hasRoot,
  noLayerStore.offspring.list.length,
  noLayerStore.offspring.nextChildSeq
], [true, 2, false, 1, 2])

// 6) 人口数量 / 上限 getter 计入人口层
const aliveCtx = {
  livingOffspring: [{}, {}, {}],
  offspring: { population: { version: 1, totalAlive: 30 } },
  offspringPopulationCap: 33
}
check('getter：全族人口 = 个体层 + 人口层', innerCourtGetters.offspringPopulation.call(aliveCtx), 33)
check('getter：populationLayerActive / populationLayerAlive', [
  innerCourtGetters.populationLayerActive.call(aliveCtx),
  innerCourtGetters.populationLayerAlive.call(aliveCtx)
], [true, 30])
const inactiveCtx = {
  livingOffspring: [{}, {}],
  offspring: { population: { version: 0, totalAlive: 999 } }
}
check('getter：层未启用时人口层计数恒 0', [
  innerCourtGetters.populationLayerActive.call(inactiveCtx),
  innerCourtGetters.populationLayerAlive.call(inactiveCtx),
  innerCourtGetters.offspringPopulation.call(inactiveCtx)
], [false, 0, 2])
Object.defineProperty(aliveCtx, 'offspringPopulation', {
  get() {
    return innerCourtGetters.offspringPopulation.call(this)
  }
})
check('getter：达到上限（个体 + 人口层 ≥ cap）', innerCourtGetters.offspringAtPopulationCap.call(aliveCtx), true)
aliveCtx.offspringPopulationCap = 34
check('getter：未达上限（个体 + 人口层 < cap）', innerCourtGetters.offspringAtPopulationCap.call(aliveCtx), false)

// ================= 八、家族工作 / 税收人口（第 3 节 · 二） =================
// 词条 v2（2026-12-23）：岗位期望加成改成「1/10 过门 × 期望包内本岗条数 × 单条 m」派生（各岗不同）
const jobEBCheckOk = FAMILY_JOBS.every(
  job =>
    Math.abs(familyJobExpectedBonusOf(job.id) - 6 * expectedJobSecondaryCountOf(job.id) * 0.1) < 1e-12
)
const JOB_EB = familyJobExpectedBonusOf('steward')
const EB1 = 1 + JOB_EB
check(
  '岗位：期望词条加成 = 岗位数 × 期望包内本岗条数 × 单条 +10%（v2，按岗派生）',
  `${familyJobExpectedBonusOf('steward') > 0}/${jobEBCheckOk}`,
  'true/true'
)
/** 六岗各 1 人时某通道的原始日产出（与结算同一组真源：基础产出 × 各岗期望加成） */
const jobOutSumOf = (field, multDays = 1) =>
  FAMILY_JOBS.reduce((sum, job) => {
    const out = familyJobOutputOf(job)
    const mult = 1 + familyJobExpectedBonusOf(job.id)
    return sum + (Number(out[field]) || 0) * mult * multDays
  }, 0)
check('岗位：年龄门槛与逐人同源（上工 10 岁 / 女性 14 岁外嫁）', familyJobAgeLimitsOf(), {
  minAge: 10,
  femaleMaxAge: 14
})

const workLayer = emptyPopulationLayer()
workLayer.cohorts = [
  { branchNo: 1, generation: 2, gender: 'male', ages: { 9: 5, 10: 10, 11: 7, 14: 8 }, marriedAges: {}, phaseMean: 0 },
  { branchNo: 1, generation: 2, gender: 'female', ages: { 10: 10, 13: 3, 14: 10, 15: 4 }, marriedAges: {}, phaseMean: 0 }
]
check('岗位：可上工人数按年龄桶折算（男 ≥10 / 女 10~14 前，边界桶按 frac）', [
  populationWorkableCountOf(workLayer, { frac: 0.5 }),
  populationWorkableCountOf(workLayer, { frac: 0 })
], [33, 28])
check('岗位：按人数均摊（14 人 → 前 2 岗各 +1）', assignPopulationJobsOf(14, { rotation: 0 }), {
  steward: 3,
  accountant: 3,
  caravan: 2,
  miner: 2,
  farmer: 2,
  artisan: 2
})
check('岗位：余数按 rotation 轮换（rotation=1 从账房起）', assignPopulationJobsOf(14, { rotation: 1 }), {
  steward: 2,
  accountant: 3,
  caravan: 3,
  miner: 2,
  farmer: 2,
  artisan: 2
})
check('岗位：无人可上工 → 六岗全 0', assignPopulationJobsOf(0), {
  steward: 0,
  accountant: 0,
  caravan: 0,
  miner: 0,
  farmer: 0,
  artisan: 0
})

const settleBase = emptyPopulationLayer()
settleBase.version = 1
settleBase.totalAlive = 6
settleBase.cohorts = [
  { branchNo: 1, generation: 2, gender: 'male', ages: { 20: 6 }, marriedAges: {}, phaseMean: 0 }
]
const spirRaw1 = jobOutSumOf('spiritual')
const herbRaw1 = jobOutSumOf('herbs')
const settle1 = settlePopulationJobsOf(settleBase, { days: 1, rotation: 0 })
check('岗位：6 人按 6 岗各 1 人结算（现银取整，灵石 / 灵植入余数）', [
  settle1.workers,
  settle1.layer.jobs.steward,
  settle1.output.secular,
  settle1.output.spiritual,
  settle1.output.herbs,
  Number(settle1.layer.jobProgress.spiritual.toFixed(6)),
  Number(settle1.layer.jobProgress.herbs.toFixed(6))
], [
  6,
  1,
  Math.round(jobOutSumOf('secular')),
  Math.floor(spirRaw1),
  Math.floor(herbRaw1),
  Number((spirRaw1 - Math.floor(spirRaw1)).toFixed(6)),
  Number((herbRaw1 - Math.floor(herbRaw1)).toFixed(6))
])
check('岗位：结算不改入参（原层 jobs 仍空 / 余数仍 0）', [
  Object.keys(settleBase.jobs).length,
  settleBase.jobProgress.spiritual,
  settleBase.jobProgress.herbs,
  settleBase.jobProgress.forgeItems
], [0, 0, 0, 0])
const spirRaw2 = spirRaw1 * 2
const settle2 = settlePopulationJobsOf(settleBase, { days: 2, rotation: 0 })
check('岗位：多天一次结算与逐日入余数等价（2 天现银 / 灵石凑整 + 余数）', [
  settle2.output.secular,
  settle2.output.spiritual,
  Number(settle2.layer.jobProgress.spiritual.toFixed(4))
], [
  Math.round(jobOutSumOf('secular', 2)),
  Math.floor(spirRaw2),
  Number((spirRaw2 - Math.floor(spirRaw2)).toFixed(4))
])

const jobStoreLayer = emptyPopulationLayer()
jobStoreLayer.version = 1
jobStoreLayer.totalAlive = 6
jobStoreLayer.cohorts = [
  { branchNo: 1, generation: 2, gender: 'male', ages: { 20: 6 }, marriedAges: {}, phaseMean: 0 }
]
const jobStore = {
  clockGameTime: 0,
  offspring: { list: [], population: jobStoreLayer },
  currency: { secular: 0, spiritual: 0, strategic: 0 },
  logs: [],
  gained: [],
  pushCourtLog(text) {
    this.logs.push(text)
  },
  gainItemCount(item, units) {
    this.gained.push({ item, units })
  }
}
const jobResult = innerCourtActions.advanceFamilyJobs.call(jobStore, 0, 1)
check('日结：层启用时家族工作按人数自动结算（入账 / 岗位人数 / 流水 / 灵植入包挂点）', [
  jobResult.workers,
  jobResult.output.secular,
  jobResult.output.spiritual,
  jobResult.output.herbs,
  jobStore.currency.secular,
  jobStore.currency.spiritual,
  jobStore.offspring.population.jobs.steward,
  jobStore.logs.some(line => line.includes('家族产业：6 人当值')),
  jobStore.gained.length > 0
], [
  6,
  Math.round(jobOutSumOf('secular')),
  Math.floor(spirRaw1),
  Math.floor(herbRaw1),
  Math.round(jobOutSumOf('secular')),
  Math.floor(spirRaw1),
  1,
  true,
  true
])
const noJobStore = {
  clockGameTime: 0,
  offspring: { list: [], population: emptyPopulationLayer() },
  currency: { secular: 0, spiritual: 0, strategic: 0 }
}
const noJobResult = innerCourtActions.advanceFamilyJobs.call(noJobStore, 0, 1)
check('日结：层未启用时空列表家族工作返回零值（行为不变）', [
  noJobResult.workers,
  noJobResult.output,
  noJobResult.deferredSpiritual
], [0, null, 0])

const summaryCtx = {
  clockGameTime: 0,
  workableOffspring: [],
  offspring: { list: [], population: jobStoreLayer }
}
const summary = innerCourtGetters.familyWorkSummary.call(summaryCtx)
check('getter：家族工作汇总计入人口层（可安排 / 当值 / 六岗人数 / 日入预览）', [
  summary.workable,
  summary.workers,
  summary.jobs.map(job => job.count),
  Number(summary.output.secular.toFixed(2)),
  Number(summary.output.spiritual.toFixed(2)),
  summary.outputText.length > 0
], [
  6,
  6,
  [1, 1, 1, 1, 1, 1],
  Number(jobOutSumOf('secular').toFixed(2)),
  Number(jobOutSumOf('spiritual').toFixed(2)),
  true
])
// 非百分比数字展示不带小数点：人口层岗位期望加成产生的浮点灵植/法器预览须取整
check('getter：家族工作日入预览文本不含小数点', summary.outputText.includes('.'), false)

// ================= 九、轮盘 / 成就聚合（第 4 节） =================
// 1) 层自带可序列化的成就计数快照（与 innerCourtData 字面量同形）
const emptySnapshot = emptyBirthCountersSnapshotOf()
check('成就：空层带计数快照（born/rooted 0 / 标志 false / motherBirths 可序列化对象）', [
  JSON.stringify(emptyPopulationLayer().counters) === JSON.stringify(emptySnapshot),
  JSON.stringify(buildInitialOffspring().population.counters) === JSON.stringify(emptySnapshot),
  Array.isArray(emptySnapshot.motherBirths)
], [true, true, false])

// 2) 折叠把被折叠条目（含已故）的计数接进快照 —— 读档后全族出生序号不倒退
const extraFolded = newOffspring({
  id: 'fold_extra',
  gender: 'male',
  generation: 2,
  branchNo: 1,
  birthTime: ageBirth(10),
  hasRoot: false
})
const foldCounters = foldOffspringIntoPopulation([...filler(), extraFolded], NOW)
const foldSnapshot = foldCounters.population.counters
check('折叠：计数快照接住全部被折叠条目（801 条全折 / born 801 / JSON 往返一致）', [
  foldCounters.triggered,
  foldCounters.removedCount,
  foldSnapshot.born,
  foldSnapshot.rooted,
  JSON.stringify(JSON.parse(JSON.stringify(foldSnapshot))) === JSON.stringify(foldSnapshot)
], [true, 801, 801, 0, true])
const foldWithRoot = foldOffspringIntoPopulation(
  [
    ...filler(),
    extraFolded,
    newOffspring({
      id: 'fold_root',
      gender: 'male',
      generation: 3,
      branchNo: 2,
      birthTime: ageBirth(20),
      hasRoot: true,
      rootCount: 2,
      traits: [{ id: 't', grade: 'normal' }]
    })
  ],
  NOW
)
check('折叠：有灵根条目不进快照（born 仍 801 / rooted 0）', [
  foldWithRoot.kept.length,
  foldWithRoot.population.counters.born,
  foldWithRoot.population.counters.rooted
], [1, 801, 0])

// 3) store 迁移后计数快照落层；引擎 / 克隆不改快照
check('迁移：store 折叠后层内计数快照 born = 801', [
  onStore.offspring.population.counters.born,
  onStore.offspring.population.counters.rooted
], [801, 0])
const layerWithCounters = {
  ...engineLayer({ age: 14, males: 2, females: 2 }),
  counters: { ...emptySnapshot, born: 801, rooted: 5, anyTrait: true, motherBirths: { w1: 3 } }
}
const counterEngine = advancePopulationLayer(layerWithCounters, {
  fromSeconds: 0,
  toSeconds: 30 * DAY,
  populationCap: 100000,
  gacha: { totalDraws: 1000, pityNoRoot: 0 },
  rng: constRng(0.99)
})
check('引擎：推进 / 克隆保留计数快照（值相等、非同一对象、入参未被改）', [
  counterEngine.layer.counters.born,
  counterEngine.layer.counters.rooted,
  counterEngine.layer.counters.anyTrait,
  counterEngine.layer.counters.motherBirths.w1,
  counterEngine.layer.counters !== layerWithCounters.counters,
  layerWithCounters.counters.born
], [801, 5, true, 3, true, 801])

// 4) 全族计数器 = 个体层计数器 + 人口层折叠快照
const mergeCtx = {
  offspring: {
    list: [
      newOffspring({
        id: 'mc1',
        name: '桂天赐',
        gender: 'male',
        generation: 1,
        branchNo: 1,
        hasRoot: true,
        rootCount: 3,
        traits: [{ id: 't1', grade: 'normal' }],
        motherId: 'w1'
      })
    ],
    population: {
      counters: {
        ...emptySnapshot,
        born: 800,
        rooted: 2,
        anyTrait: true,
        anyLegendTrait: true,
        motherBirths: { w2: 4 }
      }
    }
  }
}
const mergedCounters = innerCourtActions.birthAchievementCountersOf.call(mergeCtx)
check('成就：全族计数器合并（个体 1 + 折叠 800 = 801 / 标志取或 / 同母计数并集）', [
  mergedCounters.born,
  mergedCounters.rooted,
  mergedCounters.anyTripleRoot,
  mergedCounters.anyTrait,
  mergedCounters.anyLegendTrait,
  mergedCounters.motherBirths.get('w1'),
  mergedCounters.motherBirths.get('w2')
], [801, 3, true, true, true, 1, 4])
const noSnapshotCtx = { offspring: { list: mergeCtx.offspring.list, population: { counters: emptyBirthCountersSnapshotOf() } } }
check('成就：快照无出生时退回个体层计数器（born 1）', innerCourtActions.birthAchievementCountersOf.call(noSnapshotCtx).born, 1)

// 5) 在线：人口层引擎折叠出生判成就 + 入 pendingByTier + 汇总最近诞生
check('日结：引擎折叠出生计入人口层计数快照 / 轮盘待抽 / 汇总行', [
  pendingOnlyStore.offspring.population.counters.born,
  pendingOnlyStore.lottery.recent.length,
  pendingOnlyStore.lottery.recent[0]?.folded,
  pendingOnlyStore.lottery.recent[0]?.displayName,
  pendingOnlyStore.lottery.recent[0]?.count,
  lotteryPendingByTierCountOf(pendingOnlyStore.lottery.pendingByTier),
  pendingOnlyStore.lottery.recent[0]?.draws >= 1 &&
    lotteryPendingByTierCountOf(pendingOnlyStore.lottery.pendingByTier) ===
      pendingOnlyStore.lottery.recent[0]?.draws
], [1, 1, true, '孙辈凡人', 1, pendingOnlyStore.lottery.recent[0]?.draws, true])

// 6) 个体层 deliverGrandchild 折叠分支同样判成就 / 记计数 / 入轮盘
check('日结：deliverGrandchild 折叠出生（计数 +1 / 轮盘 1 抽起 / 汇总行）', [
  foldBirthLayer.counters.born,
  foldBirthStore.lottery.recent.length,
  foldBirthStore.lottery.recent[0]?.folded,
  foldBirthStore.lottery.recent[0]?.displayName,
  foldBirthStore.lottery.recent[0]?.draws >= 1 &&
    lotteryPendingByTierCountOf(foldBirthStore.lottery.pendingByTier) ===
      foldBirthStore.lottery.recent[0]?.draws
], [1, 1, true, '孙辈凡人', true])

// 7) 折叠出生触发计数类成就（第 10 个出生）→ 每胎 1 抽 + 成就加抽 = 2 抽（灰 + 白）
const tenthLayer = emptyPopulationLayer()
tenthLayer.version = 1
tenthLayer.counters = { ...birthCountersSnapshotOf(buildBirthCountersOf([])), born: 9, anyTrait: true }
tenthLayer.cohorts = []
const tenthStore = makeDailyStore({ population: tenthLayer })
const tenthSon = newOffspring({
  id: 's_tenth',
  name: '桂大郎',
  gender: 'male',
  generation: 1,
  branchNo: 1,
  hasRoot: false,
  spouse: { name: '王氏', kind: 'mortal', rank: 1, rootCount: 0, roots: [], birthTime: -10 * 365 * DAY }
})
const tenthOut = innerCourtActions.deliverGrandchild.call(tenthStore, tenthSon, 5 * DAY, constRng(0.99))
check('日结：折叠出生达成第 10 个成就 = 2 抽（灰 + 白各 1）', [
  tenthOut?.folded,
  tenthStore.offspring.population.counters.born,
  tenthStore.lottery.recent[0]?.achievements,
  tenthStore.lottery.pendingByTier
], [true, 10, ['tenth_child'], { gray: 1, white: 1, green: 0, blue: 0, purple: 0 }])

// ================= 十、家族树聚合：已故按支脉 × 代归属（第 4 节 4-2）=================
check('已故归属：emptyPopulationLayer.deadByCohort = {}', emptyPopulationLayer().deadByCohort, {})
check('已故归属：新档 population.deadByCohort 同形', buildInitialOffspring().population.deadByCohort, {})
check('已故归属：折叠时已故条目计入 deadByCohort（支脉 1 · 代 2 → 1）', layer.deadByCohort, { '1|2': 1 })
check('已故归属：引擎寿终到期计入 deadByCohort（支脉 1 · 代 2 → 1）', layerAt(t4, 5 * 365).deadByCohort, { '1|2': 1 })
const deadCarryLayer = emptyPopulationLayer()
deadCarryLayer.deadByCohort = { '1|2': 3, '2|3': 1 }
const deadCarryOut = addOffspringBirthToPopulationLayer(deadCarryLayer, {
  branchNo: 1,
  generation: 2,
  gender: 'male',
  at: 0
})
check('已故归属：单笔出生入层保留已有 deadByCohort', deadCarryOut.deadByCohort, { '1|2': 3, '2|3': 1 })
check('已故归属：入层不改入参 deadByCohort', deadCarryLayer.deadByCohort, { '1|2': 3, '2|3': 1 })
const noDeadKeyLayer = engineLayer()
delete noDeadKeyLayer.deadByCohort
noDeadKeyLayer.deathQueue = [
  { at: 5 * DAY, age: 5, branchNo: 1, generation: 2, gender: 'male', count: 1 }
]
const noDeadKeyTrace = runDays(noDeadKeyLayer, { days: 6, rng: constRng(0.99), cap: 0 })
check('已故归属：老档 layer 无 deadByCohort 键时引擎照样记账（不崩）', layerAt(noDeadKeyTrace, 6).deadByCohort['1|2'], 1)

// ================= 十一、子嗣名册汇总行（第 4 节 4-3）=================
// 1) 人口层摘要（性别 / 已婚 / 已故 / 按代）
// 折叠夹具：男 = 400 填充 + 已婚25 / 在孕30 / 休养30 / 12岁 + 代3 男童 = 405；女 = 400 + 20岁女 = 401
check('汇总行：populationListSummaryOf 计数（存活 806 / 男 405 / 女 401 / 已婚 3 / 已故 1）', (() => {
  const s = populationListSummaryOf(layer)
  return [s.alive, s.male, s.female, s.married, s.dead]
})(), [806, 405, 401, 3, 1])
check('汇总行：populationListSummaryOf 按代存活与按代已故', (() => {
  const s = populationListSummaryOf(layer)
  return [s.byGeneration, s.deadByGeneration]
})(), [{ 2: 805, 3: 1 }, { 2: 1 }])
check('汇总行：空层全零（不崩）', (() => {
  const s = populationListSummaryOf(emptyPopulationLayer())
  return [s.alive, s.male, s.female, s.married, s.dead, s.byGeneration, s.deadByGeneration]
})(), [0, 0, 0, 0, 0, {}, {}])
check('汇总行：老档 layer 无 deadByCohort 键按 0 已故', (() => {
  const noDead = { ...layer }
  delete noDead.deadByCohort
  const s = populationListSummaryOf(noDead)
  return [s.dead, s.deadByGeneration, s.alive]
})(), [0, {}, 806])

// 2) courtSummary 计入人口层（个体层 + 人口层口径）
const makeSummaryCtx = ({ list, population }) => {
  const ctx = {
    clockGameTime: NOW,
    livingWives: [],
    availableWives: [],
    passedAwayWives: [],
    offspring: { list, population },
    offspringPopulationCap: 9999,
    offspringCultivationBonus: 0,
    offspringRawBonus: 0,
    legacyTraitsRawBonus: 0,
    offspringBonusCap: 1
  }
  Object.defineProperty(ctx, 'livingOffspring', {
    get() {
      return innerCourtGetters.livingOffspring.call(this)
    }
  })
  Object.defineProperty(ctx, 'offspringPopulation', {
    get() {
      return innerCourtGetters.offspringPopulation.call(this)
    }
  })
  Object.defineProperty(ctx, 'offspringAtPopulationCap', {
    get() {
      return innerCourtGetters.offspringAtPopulationCap.call(this)
    }
  })
  return ctx
}
const activeSummary = innerCourtGetters.courtSummary.call(
  makeSummaryCtx({ list: folded.kept, population: layer })
)
check('汇总行：courtSummary 子嗣总数 = 个体层 3 + 人口层 806', [
  activeSummary.offspring,
  activeSummary.population,
  activeSummary.populationDead
], [809, 809, 1])
check('汇总行：courtSummary 男 / 女 / 有灵根 / 无灵根计入人口层', [
  activeSummary.males,
  activeSummary.females,
  activeSummary.rooted,
  activeSummary.rootless
], [408, 401, 2, 807])
check('汇总行：courtSummary 各代存活合并个体层与人口层（子辈 2 / 孙辈 806 / 曾孙辈 1）', [
  activeSummary.generations.map(g => [g.generation, g.label, g.count]),
  activeSummary.maxGeneration
], [
  [[1, '子辈', 2], [2, '孙辈', 806], [3, '曾孙辈', 1]],
  3
])
check('汇总行：courtSummary 已婚计入人口层（个体层 0 + 人口层 3）', activeSummary.married, 3)

const inactiveSummary = innerCourtGetters.courtSummary.call(
  makeSummaryCtx({
    list: [
      newOffspring({ id: 'i1', gender: 'male', generation: 1, hasRoot: false }),
      newOffspring({ id: 'i2', gender: 'female', generation: 1, hasRoot: true })
    ],
    population: { version: 0, totalAlive: 999 }
  })
)
check('汇总行：人口层未启用时 courtSummary 与旧口径一致（不读 totalAlive）', [
  inactiveSummary.offspring,
  inactiveSummary.males,
  inactiveSummary.females,
  inactiveSummary.rootless,
  inactiveSummary.populationDead,
  inactiveSummary.generations.map(g => [g.generation, g.count])
], [2, 1, 1, 1, 0, [[1, 2]]])

// 3) getter populationLayerSummary（UI 汇总行数据 / 未启用返回 null / 代际称呼）
const layerSummaryCtx = { offspring: { population: layer } }
check('汇总行：populationLayerSummary 同名计数 + 带称呼的各代（存活 / 已故）', (() => {
  const s = innerCourtGetters.populationLayerSummary.call(layerSummaryCtx)
  return [
    s.alive,
    s.male,
    s.female,
    s.married,
    s.dead,
    s.generations.map(g => [g.generation, g.label, g.alive, g.dead])
  ]
})(), [
  806,
  405,
  401,
  3,
  1,
  [[2, '孙辈', 805, 1], [3, '曾孙辈', 1, 0]]
])
check('汇总行：populationLayerSummary 未启用返回 null', [
  innerCourtGetters.populationLayerSummary.call({
    offspring: { population: emptyPopulationLayer() }
  }),
  innerCourtGetters.populationLayerSummary.call({ offspring: {} })
], [null, null])
check('汇总行：populationLayerSummary 只有已故的代也列出（存活 0 / 已故 N）', (() => {
  const onlyDead = emptyPopulationLayer()
  onlyDead.version = 1
  onlyDead.deadByCohort = { '1|2': 4 }
  const s = innerCourtGetters.populationLayerSummary.call({ offspring: { population: onlyDead } })
  return [s.alive, s.dead, s.generations.map(g => [g.generation, g.label, g.alive, g.dead])]
})(), [0, 4, [[2, '孙辈', 0, 4]]])

// ================= 十二、离线块精算（第 5 节）=================
/** 灵石余数逐日进位（与 settlePopulationJobsOf 内部 creditCarry 同口径） */
const accrueSpiritual = raws => {
  let carry = 0
  let out = 0
  for (const raw of raws) {
    const t = carry + raw
    const whole = Math.floor(t + 1e-9)
    out += whole
    carry = Math.max(t - whole, 0)
  }
  return { out, carry }
}

// 1) 引擎逐日输出 aliveByDay / workableByDay（与逐日单步调用逐位一致）
const s5Days = t1.length
const s5Block = advancePopulationLayer(engineLayer(), {
  fromSeconds: 0,
  toSeconds: s5Days * DAY,
  populationCap: Infinity,
  gacha: { totalDraws: 1, pityNoRoot: 0 },
  rng: constRng(0.99)
})
check('块精算：引擎按日返回 aliveByDay / workableByDay（长度 = 天数）', [
  s5Block.aliveByDay.length,
  s5Block.workableByDay.length
], [s5Days, s5Days])
check('块精算：aliveByDay 与逐日单步的 totalAlive 逐位一致（末日 = 块末 totalAlive / 块内有变化）', [
  t1.every((x, i) => x.res.layer.totalAlive === s5Block.aliveByDay[i]),
  s5Block.aliveByDay[s5Days - 1] === s5Block.layer.totalAlive,
  new Set(s5Block.aliveByDay).size > 1
], [true, true, true])
check('块精算：workableByDay = 当日层状态按 frac（d mod 365 / 365）折算的可上工数', (
  t1.every((x, i) => {
    const frac = (x.day % 365) / 365
    return Math.abs(s5Block.workableByDay[i] - populationWorkableCountOf(x.res.layer, { frac })) < 1e-9
  })
), true)
check('块精算：workableByDay 全为非负有限数且有正值', [
  s5Block.workableByDay.every(v => Number.isFinite(v) && v >= 0),
  s5Block.workableByDay.some(v => v > 0)
], [true, true])
const s5QuietBlock = advancePopulationLayer(engineLayer({ age: 60, married: true, males: 3, females: 0 }), {
  fromSeconds: 0,
  toSeconds: 5 * DAY,
  populationCap: 100000,
  gacha: { totalDraws: 1, pityNoRoot: 0 },
  rng: constRng(0.99)
})
check('块精算：无出生 / 无寿终时 aliveByDay 与 workableByDay 恒定', [
  s5QuietBlock.aliveByDay,
  s5QuietBlock.workableByDay
], [[3, 3, 3, 3, 3], [3, 3, 3, 3, 3]])
const s5Zero = advancePopulationLayer(engineLayer(), { fromSeconds: 0, toSeconds: 0 })
check('块精算：块长为 0 时两个逐日序列为空数组', [
  s5Zero.aliveByDay.length,
  s5Zero.workableByDay.length
], [0, 0])

// 2) settlePopulationJobsOf 的 workableByDay 模式（逐日排岗 / 取整 / 进位）
const s5SettleOne = settlePopulationJobsOf(settleBase, { workableByDay: [6] })
check('块精算：workableByDay 单日与默认模式逐位一致', [
  s5SettleOne.workers,
  s5SettleOne.output,
  s5SettleOne.layer.jobs,
  Number(s5SettleOne.layer.jobProgress.spiritual.toFixed(6)),
  Number(s5SettleOne.layer.jobProgress.herbs.toFixed(6))
], [
  settle1.workers,
  settle1.output,
  settle1.layer.jobs,
  Number(settle1.layer.jobProgress.spiritual.toFixed(6)),
  Number(settle1.layer.jobProgress.herbs.toFixed(6))
])
const settleSevenLayer = emptyPopulationLayer()
settleSevenLayer.version = 1
settleSevenLayer.totalAlive = 7
settleSevenLayer.cohorts = [
  { branchNo: 1, generation: 2, gender: 'male', ages: { 20: 7 }, marriedAges: {}, phaseMean: 0 }
]
/** 某天 n 人、给定 rotation 下某通道的原始产出（六岗按各自期望加成加权；与结算同真源） */
const jobDayOutOf = (n, rotation, field) => {
  const counts = assignPopulationJobsOf(n, { rotation })
  return FAMILY_JOBS.reduce((sum, job) => {
    const out = familyJobOutputOf(job)
    const mult = 1 + familyJobExpectedBonusOf(job.id)
    return sum + (Number(out[field]) || 0) * mult * (Number(counts[job.id]) || 0)
  }, 0)
}
const s5Seven = settlePopulationJobsOf(settleSevenLayer, { workableByDay: [7, 7], rotation: 0 })
const s5SevenSpir = accrueSpiritual([jobDayOutOf(7, 0, 'spiritual'), jobDayOutOf(7, 1, 'spiritual')])
check('块精算：workableByDay 逐日轮换余数岗位（7 人两日：庄头 2 → 账房 2）', [
  s5Seven.workers,
  s5Seven.layer.jobs.steward,
  s5Seven.layer.jobs.accountant,
  s5Seven.layer.jobs.farmer
], [7, 1, 2, 1])
check('块精算：现银逐日取整累加（逐日 round 后相加）', s5Seven.output.secular,
  Math.round(jobDayOutOf(7, 0, 'secular')) + Math.round(jobDayOutOf(7, 1, 'secular')))
check('块精算：灵石逐日进位（与逐日结算同口径）', [
  s5Seven.output.spiritual,
  Number(s5Seven.layer.jobProgress.spiritual.toFixed(6))
], [s5SevenSpir.out, Number(s5SevenSpir.carry.toFixed(6))])
const s5Grow = settlePopulationJobsOf(settleBase, { workableByDay: [3, 6], rotation: 0 })
const s5GrowSpir = accrueSpiritual([jobDayOutOf(3, 0, 'spiritual'), jobDayOutOf(6, 1, 'spiritual')])
const s5GrowHerbs = jobDayOutOf(3, 0, 'herbs') + jobDayOutOf(6, 1, 'herbs')
check('块精算：块内上工数逐日变化（3 人 → 6 人：末日岗位 / 现银 / 灵石 / 灵植）', [
  s5Grow.workers,
  s5Grow.layer.jobs.steward,
  s5Grow.layer.jobs.farmer,
  s5Grow.output.secular,
  s5Grow.output.spiritual,
  s5Grow.output.herbs
], [
  6,
  1,
  1,
  Math.round(jobDayOutOf(3, 0, 'secular')) + Math.round(jobDayOutOf(6, 1, 'secular')),
  s5GrowSpir.out,
  Math.floor(s5GrowHerbs + 1e-9)
])
const s5Tail = settlePopulationJobsOf(settleBase, { workableByDay: [6, 3, 2], rotation: 0 })
check('块精算：workers 取末日值 / jobs 为末日排岗（第 3 日 rotation=2：商队 + 矿场各 1）', [
  s5Tail.workers,
  s5Tail.layer.jobs.caravan,
  s5Tail.layer.jobs.miner,
  s5Tail.layer.jobs.steward,
  s5Tail.layer.jobs.accountant
], [2, 1, 1, 0, 0])
const s5Fallback = settlePopulationJobsOf(settleBase, { workableByDay: [] })
check('块精算：workableByDay 为空数组时退回默认模式（与逐日一次结算一致）', [
  s5Fallback.workers,
  s5Fallback.output
], [settle1.workers, settle1.output])
check('块精算：workableByDay 模式不改入参层（jobs 仍空 / 余数仍 0）', [
  Object.keys(settleBase.jobs).length,
  settleBase.jobProgress.spiritual,
  settleBase.jobProgress.herbs
], [0, 0, 0])

// 3) 离线活跃索引 skipChild：人口层启用后孙辈凡人不再进索引
const s5IdxChildren = [
  newOffspring({ id: 's5_g1m', name: '桂甲', gender: 'male', generation: 1, hasRoot: false, birthTime: 0 }),
  newOffspring({ id: 's5_g2r', name: '桂乙', gender: 'male', generation: 2, hasRoot: true, rootCount: 1, birthTime: 0 }),
  newOffspring({ id: 's5_g2m', name: '桂丙', gender: 'male', generation: 2, hasRoot: false, birthTime: 0 }),
  newOffspring({ id: 's5_g3f', name: '桂丁', gender: 'female', generation: 3, hasRoot: false, birthTime: 0 }),
  newOffspring({ id: 's5_dead', name: '桂戊', gender: 'male', generation: 2, hasRoot: false, status: 'passed_away', birthTime: 0 })
]
const s5IdxAll = buildOffspringIndexOf(s5IdxChildren, 0)
const s5IdxSkip = buildOffspringIndexOf(s5IdxChildren, 0, { skipChild: isPopulationCandidateOf })
check('离线索引：skipChild 跳过孙辈凡人（全部 vs 跳过：存活 / 名字 / 寿终线）', [
  [s5IdxAll.aliveCount, s5IdxAll.names.size, s5IdxAll.nameCount, s5IdxAll.mortalDeaths.length],
  [s5IdxSkip.aliveCount, s5IdxSkip.names.size, s5IdxSkip.nameCount, s5IdxSkip.mortalDeaths.length],
  s5IdxSkip.names.has('桂甲'),
  s5IdxSkip.names.has('桂丙'),
  s5IdxSkip.mortalDeaths.some(x => x.child.id === 's5_g2m')
], [[4, 5, 5, 3], [2, 2, 2, 1], true, false, false])
check('离线索引：mortalDeathAtsInBlock 初始为空数组（每块由寿终结算重置）', [
  Array.isArray(s5IdxSkip.mortalDeathAtsInBlock),
  s5IdxSkip.mortalDeathAtsInBlock.length
], [true, 0])

// 4) 块化路径：advanceOffspringPopulationLayer 用引擎逐日 workableByDay 精算岗位
const makeBlockPopStore = () => {
  const st = makeDailyStore({ population: engineLayer({ age: 60, married: true, males: 6, females: 0 }) })
  st.currency = { secular: 0, spiritual: 0, strategic: 0 }
  st.itemsGained = []
  st.gainItemCount = function (item, units) {
    this.itemsGained.push({ item, units })
  }
  return st
}
const s5Store = makeBlockPopStore()
innerCourtActions.beginOfflineCourtIndex.call(s5Store, 0)
check('块精算：人口层启用时 offlineCourtAliveCountOf = 索引存活 0 + 层存活 6',
  innerCourtActions.offlineCourtAliveCountOf.call(s5Store), 6)
const s5PopOut = innerCourtActions.advanceOffspringPopulationLayer.call(s5Store, 10 * DAY, 10, {
  fromSeconds: 0,
  rng: constRng(0.99),
  deferSpiritual: true
})
const s5PopSpir = accrueSpiritual(new Array(10).fill(9.5 * EB1))
check('块精算：离线块化按引擎逐日 workableByDay 结算人口层岗位（10 天）', [
  s5PopOut.deferredSpiritual,
  s5PopOut.aliveByDay,
  s5PopOut.births,
  s5PopOut.rooted,
  s5PopOut.deaths,
  s5PopOut.rootedBirthAts
], [s5PopSpir.out, new Array(10).fill(6), 0, 0, 0, []])
check('块精算：灵石延后不落袋 / 现银按日入账 / 灵植入包 / 流水', [
  s5Store.currency.spiritual,
  s5Store.currency.secular,
  s5Store.offspring.population.jobs.steward,
  s5Store.offspring.population.totalAlive,
  s5Store.logs.some(line => line.includes('家族产业：6 人当值')),
  s5Store.itemsGained.length > 0
], [0, 10 * Math.round(150 * EB1), 1, 6, true, true])
innerCourtActions.endOfflineCourtIndex.call(s5Store)

const s5Online = makeBlockPopStore()
const s5OnlineOut = innerCourtActions.advanceOffspringPopulationLayer.call(s5Online, 10 * DAY, 10, {
  fromSeconds: 0,
  rng: constRng(0.99),
  deferSpiritual: true
})
check('块精算：无离线索引（在线）时不做人口岗位结算（行为不变）', [
  s5OnlineOut.deferredSpiritual,
  s5OnlineOut.aliveByDay.length,
  s5Online.currency.secular,
  s5Online.currency.spiritual,
  Object.keys(s5Online.offspring.population.jobs).length
], [0, 10, 0, 0, 0])

const s5SkipStore = makeBlockPopStore()
innerCourtActions.beginOfflineCourtIndex.call(s5SkipStore, 0)
const s5SkipOut = innerCourtActions.advanceFamilyJobs.call(s5SkipStore, 10 * DAY, 10, {
  fromSeconds: 0,
  deferSpiritual: true,
  skipPopulation: true
})
check('块精算：块化路径 advanceFamilyJobs 带 skipPopulation 不重复结算人口层', [
  s5SkipOut.workers,
  s5SkipOut.deferredSpiritual,
  s5SkipStore.currency.secular,
  Object.keys(s5SkipStore.offspring.population.jobs).length
], [0, 0, 0, 0])
innerCourtActions.endOfflineCourtIndex.call(s5SkipStore)

const s5OffStore = makeDailyStore({ population: { version: 0, totalAlive: 0 } })
const s5OffOut = innerCourtActions.advanceOffspringPopulationLayer.call(s5OffStore, 10 * DAY, 10, { fromSeconds: 0 })
check('块精算：层未启用返回扩展零对象（含 aliveByDay / rootedBirthAts）', [
  s5OffOut.births,
  s5OffOut.rooted,
  s5OffOut.deaths,
  s5OffOut.married,
  s5OffOut.deferredSpiritual,
  s5OffOut.aliveByDay,
  s5OffOut.rootedBirthAts
], [0, 0, 0, 0, 0, [], []])

// ================= 输出 =================
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言`)
  process.exit(0)
}

const width = Math.max(...results.map(r => r.label.length), 10)
console.log('\n子嗣人口层断言（《模块二》§7.4.1 · 第 1 节：结构 / 触发 / 迁移折叠）\n')
for (const r of results) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  console.log(`[${mark}] ${r.label.padEnd(width)} ${JSON.stringify(r.actual)}`)
}
const passed = results.length - failures
console.log(`\n${passed}/${results.length} 通过`)
if (failures > 0) {
  console.error(`\n${failures} 条断言失败\n`)
  process.exit(1)
}
console.log('全部通过 ✅\n')
if (skipped) console.log(`（${skipped} 条被 VERIFY_FILTER 跳过）`)
