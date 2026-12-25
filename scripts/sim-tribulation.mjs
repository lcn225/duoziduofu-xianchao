// 渡劫终局 · Boss 数值标定 / 准备度曲线 / 轮椅审查 / 降配梯度 / 合击帧数（段 1，2026-12-25）
//
// 用法：
//   node scripts/sim-tribulation.mjs                 # 8 档曲线 + 4 组轮椅审查 + 越界留档 + 合击帧数（每档 1000 场）
//   node scripts/sim-tribulation.mjs --n=200         # 每档场次（默认 1000）
//   node scripts/sim-tribulation.mjs --gradient      # 追加「真实降配梯度」评分单调性核对（评分冻结依据）
//
// 口径：读生产纯函数，不碰存档、不落盘；随机源固定种子可复现。
// 设计真源：《渡劫终局-设计定稿备忘录-2026-12-25》§3.2.4 / §4，《渡劫终局-施工计划-2026-12-25》§3.1 / §四 段 1。
import { applyConsumableEffectsOf, cloneUnit, simulateBattle } from '../src/plugins/secretRealm.js'
import {
  TRIBULATION_TUNING,
  buildTribulationBossOf,
  buildTribulationPatternOf,
  compactFramesOf
} from '../src/plugins/tribulation.js'
import {
  maxChildTraitSet,
  maxGangRobbedTraits,
  partyAtPreparation,
  partySummary,
  seeded,
  topLordUnit,
  topOffspringUnit,
  topParty,
  topPowerScore,
  topSupplyStock,
  tribulationPowerScoreOf
} from './lib/tribulation-party.mjs'

export { compactFramesOf }

const arg = (name, fallback) => {
  const hit = process.argv.slice(2).find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const flag = name => process.argv.slice(2).includes(`--${name}`)
const N = Math.max(parseInt(arg('n', '1000'), 10) || 1000, 1)

/** 准备度 8 档（定稿 §4.2） */
export const PREP_TIERS = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65]
export const PREP_TARGET = TRIBULATION_TUNING.prepTarget

/** 天劫 Boss 四属性 + 三式（标定值，2026-12-25；真源 = `plugins/tribulation.js` 的 `TRIBULATION_TUNING`） */
export const BOSS_TUNING = Object.freeze({
  ...TRIBULATION_TUNING.boss,
  sky: TRIBULATION_TUNING.sky,
  earth: TRIBULATION_TUNING.earth,
  human: TRIBULATION_TUNING.human,
  bolt: TRIBULATION_TUNING.bolt,
  lordDamageMult: TRIBULATION_TUNING.lordDamageMult
})

/** 顶配补给与回血丹阈值（顶配词条：u_heal_pill_threshold 0.149 → 0.849 / u_heal_pill_ratio 0.149） */
export const HEAL_THRESHOLD = 0.7 + 0.1489893
export const HEAL_RATIO_BONUS = 0.1489893

// t 可能是 BOSS_TUNING（扁平四属性）或完整 TRIBULATION_TUNING（含 boss 子对象）；
// 统一取 boss 子对象，否则自定义 Boss 攻 / 血会被 buildTribulationBossOf 静默回退到生产常量。
export const buildBoss = (t = BOSS_TUNING) => buildTribulationBossOf(t?.boss || t)

export const patternOf = (t = BOSS_TUNING, healPills = null) =>
  buildTribulationPatternOf({ tuning: t, healPills })

/** 一场渡劫战：units 会就地被改（调用方传 clone）；supplies=是否吃三阶阵 / 符 / 丹，pills=是否带回血丹 */
export const runBattle = ({ units, boss, tuning = BOSS_TUNING, rng, supplies = true, pills = true }) => {
  const stock = topSupplyStock()
  if (supplies) {
    applyConsumableEffectsOf(units, [stock.array[0].effect, stock.potion[0].effect, stock.talisman[0].effect])
  }
  const healPills = pills
    ? {
        stock: stock.heal,
        thresholdPct: HEAL_THRESHOLD,
        ratioBonus: HEAL_RATIO_BONUS,
        spent: []
      }
    : null
  const res = simulateBattle(
    {
      allies: units,
      enemies: [boss],
      autoRetreatPct: 0,
      permadeath: true,
      maxRounds: 30,
      bossPattern: patternOf(tuning, healPills)
    },
    rng
  )
  return { res, healPills }
}

/** 准备度 p 的胜率（固定种子；顶配 damage / health 同乘 p） */
export const winRateAt = (p, tuning = BOSS_TUNING, n = N, seedBase = 9001) => {
  const top = topParty()
  let wins = 0
  let roundsSum = 0
  let timeout = 0
  for (let i = 0; i < n; i += 1) {
    const units = partyAtPreparation(p, top)
    const boss = buildBoss(tuning)
    const rng = seeded(seedBase + i * 7919)
    const { res } = runBattle({ units, boss, tuning, rng })
    if (res.outcome === 'victory') wins += 1
    if (res.outcome !== 'victory' && res.rounds >= 30) timeout += 1
    roundsSum += res.rounds
  }
  return { rate: wins / n, avgRounds: roundsSum / n, timeoutRate: timeout / n }
}

/** 合击摘要帧已搬进 `plugins/tribulation.js`（段 2）；这里只做帧数 / 回放时长实测 */

const pctText = v => `${Math.round(v * 100)}%`.padStart(4)

// ---------- 轮椅审查（定稿 §3.2.4） ----------

/**
 * 4 组极端阵容。率类合法上限由 `traitSystemData` 词条 cap 封顶：
 *   暴击 0.2 / 暴伤 0.5 / 连击 0.2 / 眩晕 0.1 / 闪避 0.2 / 吸血 0.15（顶配桂冈已全部吃满，装备再略加）。
 * 组一~三 = 桂冈只把该组率类顶到合法上限（其余与顶配一致、按准备度 p 缩放同乘）→ 对照同档曲线值；
 * 组四 = 顶配缩放到 p=0.65 + 回血丹带足，验证「超时判负」真执行。
 * 越界值（眩晕 0.5 / 暴击 1.0 / 闪避 1.0）不可达，另见 STRESS_OVERSHOOT 留档。
 */
export const WHEELCHAIRS = [
  {
    id: 'stun',
    name: '全眩晕队（桂冈眩晕率 0.10 · 合法上限）',
    patch: lord => {
      lord.stats.stunRate = 0.1
    }
  },
  {
    id: 'crit',
    name: '全暴击队（桂冈暴击 0.26 / 暴伤 0.50 · 合法上限）',
    patch: lord => {
      lord.stats.critRate = 0.26
      lord.stats.critDamageBoost = 0.5
    }
  },
  {
    id: 'dodge',
    name: '全闪避队（桂冈闪避率 0.20 · 合法上限）',
    patch: lord => {
      lord.stats.dodgeRate = 0.2
    }
  },
  {
    id: 'heal',
    name: '回血丹拉满 + 低输出（p=0.65）',
    patch: () => {}
  }
]

const wheelPartyOf = (p, caseId, base) => {
  const units = partyAtPreparation(p, base)
  const wheel = WHEELCHAIRS.find(c => c.id === caseId)
  if (wheel) wheel.patch(units[0])
  return units
}

/**
 * 固定种子下某一准备度 p 的轮椅胜率。
 * 判据（施工计划 §四 段 1）：胜率 ≤ 同准备度档曲线值（p=0.65 → 0%，p=0.80 → 50%）。
 */
export const winRateCase = ({ p, caseId, n = N, tuning = BOSS_TUNING, seedBase = 9001 }) => {
  const base = topParty()
  let wins = 0
  let deaths = 0
  for (let i = 0; i < n; i += 1) {
    const units = wheelPartyOf(p, caseId, base)
    const { res } = runBattle({ units, boss: buildBoss(tuning), tuning, rng: seeded(seedBase + i * 7919) })
    if (res.outcome === 'victory') wins += 1
    deaths += res.deaths.length
  }
  return { rate: wins / n, deaths: deaths / n, target: PREP_TARGET[p] ?? 0 }
}

/**
 * 越界压力测试（不可达，留档）：把桂冈单项率类推到假想上限，看会不会破曲线。
 * 用途：若未来放开率类上限，据此决定是否启用 Boss `stunResist` 等护栏。
 */
export const STRESS_OVERSHOOT = [
  { id: 'stun', name: '全眩晕队 · 越界（眩晕 0.5）', key: 'stunRate', value: 0.5 },
  { id: 'crit', name: '全暴击队 · 越界（暴击 1.0 / 暴伤 +1.0）', key: 'critRate', value: 1, extra: { critDamageBoost: 1 } },
  { id: 'dodge', name: '全闪避队 · 越界（闪避 1.0）', key: 'dodgeRate', value: 1 }
]

const stressCase = ({ p, spec, n = N, tuning = BOSS_TUNING, seedBase = 9001 }) => {
  const base = topParty()
  let wins = 0
  for (let i = 0; i < n; i += 1) {
    const units = partyAtPreparation(p, base)
    units[0].stats[spec.key] = spec.value
    if (spec.extra) for (const [k, v] of Object.entries(spec.extra)) units[0].stats[k] = v
    const { res } = runBattle({ units, boss: buildBoss(tuning), tuning, rng: seeded(seedBase + i * 7919) })
    if (res.outcome === 'victory') wins += 1
  }
  return { rate: wins / n }
}

// ---------- 真实降配梯度（§3.1 评分单调性核对） ----------

/** 8 档真实降配（只降一项）：评分 q 应与实测胜率同向单调 */
export const gradientCases = () => {
  const top = topParty()
  const halfChildTraits = (() => {
    const set = maxChildTraitSet()
    return { ...set, secondaries: set.secondaries.filter((_, i) => i % 2 === 0) }
  })()
  const halfRobbed = maxGangRobbedTraits().filter((_, i) => i % 2 === 0)
  const lowerLord = topLordUnit({ gear: { tier: 4, quality: '极' } })
  const lowerOffspring = Array.from({ length: 13 }, (_, i) =>
    topOffspringUnit(`d-${i + 1}`, { gear: { tier: 3, quality: '极' } })
  )
  const halfLord = topLordUnit({ store: { robbedTraits: halfRobbed } })
  const halfOffspring = Array.from({ length: 13 }, (_, i) =>
    topOffspringUnit(`h-${i + 1}`, { traitSet: halfChildTraits })
  )
  return [
    { id: 'top', name: '顶配（基准）', units: top.units },
    { id: 'noHeal', name: '无回血丹', units: top.units, pills: false },
    { id: 'noSupplies', name: '无阵 / 符 / 丹（仅回血丹）', units: top.units, supplies: false },
    { id: 'drop1', name: '少 1 子嗣（12 人）', units: top.units.slice(0, 13).concat(top.units.slice(14)) },
    { id: 'drop5', name: '少 5 子嗣（8 人）', units: top.units.slice(0, 9).concat(top.units.slice(14)) },
    { id: 'noPet', name: '无本命猪', units: top.units.slice(0, 14) },
    { id: 'lowerGear', name: '装备降 1 阶（桂冈 T4 / 子嗣 T3）', units: [lowerLord, ...lowerOffspring, top.pet] },
    { id: 'halfTraits', name: '词条减半（桂冈 / 子嗣）', units: [halfLord, ...halfOffspring, top.pet] }
  ]
}

export const gradientRate = ({ units, pills = true, supplies = true, n = N, tuning = BOSS_TUNING, seedBase = 9001 }) => {
  const q = tribulationPowerScoreOf(units, { supplies, healPills: pills }) / topPowerScore()
  let wins = 0
  const base = units.map(u => cloneUnit(u))
  for (let i = 0; i < n; i += 1) {
    const fresh = base.map(u => cloneUnit(u))
    const { res } = runBattle({ units: fresh, boss: buildBoss(tuning), tuning, rng: seeded(seedBase + i * 7919), supplies, pills })
    if (res.outcome === 'victory') wins += 1
  }
  return { q, rate: wins / n }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('sim-tribulation.mjs')) {
  const top = topParty()
  console.log('\n顶配队伍（桂冈 + 13 子嗣 + 本命猪）：')
  console.table(partySummary([top.lord, top.offspring[0], top.pet]))
  console.log('顶配评分 tribulationPowerScoreOf =', Math.round(topPowerScore()))
  console.log(`预算：每档 ${N} 场`)
  console.log('Boss：', JSON.stringify(BOSS_TUNING))
  console.log('\n准备度  胜率   平均回合  超时率')
  const curve = {}
  for (const p of PREP_TIERS) {
    const r = winRateAt(p)
    curve[p] = r.rate
    console.log(`${String(Math.round(p * 100)).padStart(4)}%  ${pctText(r.rate)}  ${r.avgRounds.toFixed(1).padStart(6)}  ${pctText(r.timeoutRate)}`)
  }
  console.log('\n轮椅审查（合法上限 · 判据：不超过同准备度档曲线值；允许 +3pp 抽样误差）')
  for (const c of WHEELCHAIRS) {
    for (const p of [0.65, 0.8]) {
      const r = winRateCase({ p, caseId: c.id })
      const ref = Math.max(curve[p] ?? 0, r.target)
      const ok = r.rate <= ref + 0.03 ? '✅' : '❌'
      console.log(
        `${c.name} · p=${Math.round(p * 100)}% → 胜率 ${pctText(r.rate)}（曲线 ${pctText(ref)}）${ok} · 阵亡 ${r.deaths.toFixed(1)}`
      )
    }
  }
  console.log('\n越界压力测试（不可达，仅留档）')
  for (const spec of STRESS_OVERSHOOT) {
    for (const p of [0.65, 0.8]) {
      const r = stressCase({ p, spec })
      console.log(`${spec.name} · p=${Math.round(p * 100)}% → 胜率 ${pctText(r.rate)}（曲线 ${pctText(PREP_TARGET[p] ?? 0)}）`)
    }
  }
  if (flag('gradient')) {
    console.log('\n真实降配梯度（评分 q = 队列评分 ÷ 顶配评分 · 实战胜率）')
    for (const c of gradientCases()) {
      const r = gradientRate({ units: c.units, pills: c.pills, supplies: c.supplies })
      console.log(`${c.name.padEnd(22, '　')} q=${r.q.toFixed(3)}  胜率 ${pctText(r.rate)}`)
    }
  }
  const frameUnitRounds = (() => {
    const units = partyAtPreparation(1, top)
    const { res } = runBattle({ units, boss: buildBoss(), rng: seeded(9001) })
    const compact = compactFramesOf(res.frames)
    return { raw: res.frames.length, compact: compact.length, rounds: res.rounds }
  })()
  console.log(`\n合击摘要帧（顶配一场，${frameUnitRounds.rounds} 回合）：原始 ${frameUnitRounds.raw} 帧 → 摘要 ${frameUnitRounds.compact} 帧；420ms/帧 ≈ ${(frameUnitRounds.compact * 0.42).toFixed(1)} 秒；30 回合最坏 ≈ ${(61 * 0.42).toFixed(1)} 秒`)
}
