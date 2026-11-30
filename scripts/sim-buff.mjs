// 秘境的「带 / 不带三槽消耗品」胜率模拟器（《百艺配方设计方针》§8.1 · G7）
//
// 用法：
//   npm run sim:buff                         # 默认：一阶装载 × 难度 1/2/3 × 练气 2~9 层
//   npm run sim:buff -- --tier=2             # 二阶装载（玄元丹 / 破军符 / 聚灵阵 / 养元丹 35%）
//   npm run sim:buff -- --slot=potion=attack:0.12 --slot=array=defense:0.1
//   npm run sim:buff -- --pill=off           # 不带回血丹（只看三槽）
//   npm run sim:buff -- --n=60 --floors=5,20,40
//   npm run sim:buff -- --base=off           # 反向对照：把「带」当基线，显示 -Δ（调试用，一般不用）
//
// 口径：
//   · **走生产代码 `runSegment`**：消耗品的槽位结算、层间余血、回血丹自动服、
//     敌人 `enemyAttack` 全部与实机同一条路，不在脚本里重写一份。
//   · 「段」= 5 层（Buff 门就是段边界）；每段新建满血队，与实机「段间重建队伍」一致。
//   · 队伍 = `scripts/lib/sim-party.mjs` 的校准队（桂冈 + 3 子嗣 + 1 灵兽，T2 中品），
//     与 `sim:realm --solve` 同一份，改队伍请改那个文件。
//   · **不喂 Roguelike Buff**：本工具测的是消耗品，`buffs` 恒空。
//   · 装载默认取《百艺配方设计方针》v0.3 的「本阶攻击向三槽 + 回血丹」，
//     数值读生产 `src/plugins/arts.js` 的 RECIPES（选哪几条见 `scripts/lib/buff-loadout.mjs`）；
//     `--slot=` 可逐槽覆盖。
//
// 验收（G7）：同难度、同段，带齐 vs 不带 **≥ +15pp**，且**不带不是 100%**。

import {
  HEAL_PILL_TUNING,
  runSegment,
  TUNING
} from '../src/plugins/secretRealm.js'
import { calibrationParty } from './lib/sim-party.mjs'
import { recipeById } from '../src/plugins/arts.js'
import { DEFAULT_LOADOUT } from './lib/buff-loadout.mjs'

const arg = (name, fallback) => {
  const hit = process.argv.slice(2).find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const flag = name => process.argv.slice(2).includes(`--${name}`)
/** 同一参数可多次出现：`--slot=potion=attack:0.2` */
const argList = name =>
  process.argv
    .slice(2)
    .filter(a => a.startsWith(`--${name}=`))
    .map(a => a.slice(name.length + 3))

const N = Math.max(parseInt(arg('n', '120'), 10) || 120, 1)
const TIER = Math.min(Math.max(Math.floor(Number(arg('tier', '1')) || 1), 1), 3)
const DIFFICULTIES = arg('difficulty', '1,2,3')
  .split(',')
  .map(Number)
  .filter(n => Number.isFinite(n) && n >= 1)
/** 段尾层号（段 = tail−4 .. tail）。F1 与 F5 是同一段，默认不重复列 */
const FLOORS = arg('floors', '5,10,20,30,40,50')
  .split(',')
  .map(Number)
  .filter(n => Number.isFinite(n) && n >= 5)
const LEVELS = arg('levels', '2,3,4,5,6,7,8,9')
  .split(',')
  .map(Number)
  .filter(n => Number.isFinite(n) && n >= 1 && n <= 30)
/** `--gear=阶:成色|off`（默认 T2 中品 = 练气段上限；试算筑基要自己传并看注释） */
const GEAR = (() => {
  const spec = arg('gear', '2:中')
  if (!spec || spec === 'off') return null
  const [tier, quality = '下'] = spec.split(':')
  return { tier: Math.min(Math.max(Math.floor(Number(tier) || 1), 1), 5), quality }
})()
/** 回血丹是否随行（`--pill=off` 只测三槽） */
const PILL_ON = arg('pill', 'on') !== 'off'

/** `--slot=key=type:value` → 覆盖默认装载 */
const parseSlots = () => {
  const loadout = JSON.parse(JSON.stringify(DEFAULT_LOADOUT[TIER]))
  for (const spec of argList('slot')) {
    const [key, effectSpec] = spec.split('=')
    const [type, value] = String(effectSpec || '').split(':')
    const amount = Number(value)
    if (!loadout[key] || !type || !Number.isFinite(amount)) {
      console.error(`忽略无法解析的 --slot=${spec}（格式 key=type:value，key ∈ potion/talisman/array/heal）`)
      continue
    }
    if (key === 'heal') loadout.heal.ratio = amount
    else loadout[key].effect = { type, value: amount }
  }
  return loadout
}
const LOADOUT = parseSlots()

/** 消耗品库存（每种都管够：本工具问「效果多大」，不是「药够不够」） */
const makeStock = () => ({
  potion: [entryOf('potion', LOADOUT.potion.effect, 20)],
  talisman: [entryOf('talisman', LOADOUT.talisman.effect, 60)],
  array: [entryOf('array', LOADOUT.array.effect, 1)],
  heal: PILL_ON ? [entryOf('heal', { type: 'recover', value: LOADOUT.heal.ratio }, 200)] : []
})

const entryOf = (kind, effect, remaining) => ({
  itemId: `sim-${kind}`,
  baseId: `sim-${kind}`,
  name: `模拟${{ potion: '丹药', talisman: '符箓', array: '阵法', heal: '回血丹' }[kind]}`,
  tier: TIER,
  effect: { ...effect },
  remaining
})

// 可复现随机源（mulberry32），与 sim-realm 同口径
const seeded = seed => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * 打一个 5 层段。返回 true = 段内全胜（走到 Buff 门 / 打穿 50 层）。
 * `withBuff=false` 时库存为空 —— 与「什么都不带」逐位一致（结算函数照常跑）。
 */
const runSegmentOf = (level, difficulty, tailFloor, withBuff, rng) => {
  const start = Math.max(tailFloor - 4, 1)
  const res = runSegment({
    run: {
      floor: start,
      difficulty,
      autoRetreatPct: 0, // 问「能不能赢」，不是「能不能活」
      permadeath: false,
      buffs: [],
      withdrawn: []
    },
    partyBase: calibrationParty({ level, rootCount: 1, fateTier: 1, gear: GEAR }),
    rng,
    consumables: withBuff ? makeStock() : null,
    tuning: TUNING
  })
  if (res.result?.outcome === 'victory') return true
  if (res.result) return false
  return res.run?.status === 'buff'
}

const rateOf = (level, difficulty, tailFloor, withBuff) => {
  let wins = 0
  for (let i = 0; i < N; i += 1) {
    const rng = seeded(1009 + i * 7919 + tailFloor * 131 + difficulty * 17 + level * 7)
    if (runSegmentOf(level, difficulty, tailFloor, withBuff, rng)) wins += 1
  }
  return wins / N
}

const pct = v => `${Math.round(v * 100)}%`
const pp = v => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}pp`

/**
 * G7 单格判定（2026-11-30 #4 回填定稿）：
 *   · 不带 ≥85%（「已经稳过」）：**带 = 100% 即通过** —— Δ 被 100% 天花板压住，
 *     再要求 +15pp 在数学上不可能；
 *   · 不带 <85%（边缘局）：仍要求 **Δ ≥ +15pp**；
 *   · 不带 = 100%：不计入（没有表现空间）。
 */
const SAFE_PLAIN_RATE = 0.85
const cellPassOf = (plain, buff) => {
  if (plain >= 1) return false
  if (plain >= SAFE_PLAIN_RATE) return buff >= 0.999
  return buff - plain >= 0.15
}

const loadoutLine = [
  `丹药 每5层 ${LOADOUT.potion.effect.type} ${(LOADOUT.potion.effect.value * 100).toFixed(0)}%（${recipeById(LOADOUT.potion.recipeId)?.name || '?'}）`,
  `符箓 每层 ${LOADOUT.talisman.effect.type} ${(LOADOUT.talisman.effect.value * 100).toFixed(0)}%（${recipeById(LOADOUT.talisman.recipeId)?.name || '?'}）`,
  `阵法 整趟 ${LOADOUT.array.effect.type} ${(LOADOUT.array.effect.value * 100).toFixed(0)}%（${recipeById(LOADOUT.array.recipeId)?.name || '?'}）`,
  PILL_ON ? `回血丹 每层 ${(LOADOUT.heal.ratio * 100).toFixed(0)}%` : '回血丹 不带'
].join(' · ')

const gearLabel = GEAR ? `${GEAR.tier} 阶 ${GEAR.quality}品` : '裸装'
console.log(`\n百艺三槽消耗品 · 胜率模拟（G7 目标：边缘 +15pp；不带 ≥85% 时要求带满 100%）`)
console.log(`装载：${TIER} 阶 · ${loadoutLine}`)
console.log(`队伍：桂冈 + 3 名子嗣 + 1 灵兽（${gearLabel}） · 每格 ${N} 场 · 段 = 5 层（不带 Roguelike Buff）`)

let pass = 0
let total = 0
const fails = []
/** 每列挑一个「不带在 30~95%」的格子，作为 G7 的可读判读点（最接近 75%） */
const columnCells = new Map()

for (const difficulty of DIFFICULTIES) {
  console.log(`\n—— 难度 ${difficulty} ——（格内：不带 → 带，Δ；✓ = 边缘 Δ≥15pp / 已稳过带满 100%）`)
  console.log(['层数', ...FLOORS.map(f => `F${f}`.padStart(16))].join('  '))
  for (const level of LEVELS) {
    const cells = FLOORS.map(tailFloor => {
      const plain = rateOf(level, difficulty, tailFloor, false)
      const buff = rateOf(level, difficulty, tailFloor, true)
      const delta = buff - plain
      total += 1
      const ok = cellPassOf(plain, buff)
      if (ok) pass += 1
      else if (plain < 1) fails.push(`难度${difficulty} 练气${level}层 F${tailFloor} ${pct(plain)}→${pct(buff)} ${pp(delta)}`)
      // 判读点：只收「不带 30~95%」的格子，取最接近 75% 的那个
      if (plain >= 0.3 && plain <= 0.95) {
        const key = `${difficulty}|${tailFloor}`
        const prev = columnCells.get(key)
        const score = Math.abs(plain - 0.75)
        if (!prev || score < prev.score) {
          columnCells.set(key, { difficulty, tailFloor, level, plain, buff, delta, score })
        }
      }
      const cell = `${pct(plain)}→${pct(buff)} ${pp(delta)}`
      return (ok ? '✓' : ' ').padStart(1) + cell.padStart(15)
    })
    console.log([`练气${level}层`.padEnd(8), ...cells].join('  '))
  }
}

console.log(`\nG7 判读：${pass}/${total} 格达标（边缘 Δ ≥ +15pp；不带 ≥85% 时要求带 = 100%）`)
if (fails.length) {
  console.log(`未达标（不带 <100% 的格）：`)
  for (const line of fails.slice(0, 24)) console.log('  ' + line)
  if (fails.length > 24) console.log(`  …还有 ${fails.length - 24} 格`)
}

const edge = [...columnCells.values()].sort(
  (a, b) => a.difficulty - b.difficulty || a.tailFloor - b.tailFloor
)
if (edge.length) {
  console.log(`\n判读点（每列取「不带最接近 75%」的那一层；G7 只看这些格子）：`)
  let edgePass = 0
  for (const cell of edge) {
    const ok = cellPassOf(cell.plain, cell.buff)
    if (ok) edgePass += 1
    console.log(
      `  难度${cell.difficulty} F${cell.tailFloor} 练气${cell.level}层  ${pct(cell.plain)}→${pct(cell.buff)}  ${pp(cell.delta)}  ${ok ? '✓' : '✗'}`
    )
  }
  console.log(`  判读点达标：${edgePass}/${edge.length}`)
}

console.log(
  `\n说明：不带 = 100% 的格不计入判读（本来稳过、没有表现空间）；不带 ≥85% 的格被 100% 天花板压住，` +
    `只要求「带 = 100%」，不再要求 +15pp。`
)
console.log(`回血丹阈值 ${(HEAL_PILL_TUNING.thresholdPct * 100).toFixed(0)}%（全局兜底 ${(HEAL_PILL_TUNING.healRatio * 100).toFixed(0)}%，单品 effect 优先）\n`)
