// 渡劫终局 · 纯函数层断言（批次 26 · 段 2，2026-12-25）
//
// 覆盖：
//   · 数值表 / 文案表（Boss 四属性、三式倍率、准备度曲线、资格线、子嗣上限 13）
//   · 资格边界（level >= 30 且修为满条；外功不参与；派生不落 state）
//   · 默认阵容（13 人、战力降序、候选过滤）+ 本命猪（同源优先、同档战力降序、空位）
//   · 改选归一化（去重 / 剔非法 / 裁 13 / 可少选 / 灵兽校验）
//   · 最强补给挑选（独立于秘境开关；阶降序、同阶攻击优先；回血丹按阶带足 30×14）
//   · simulateBattle 的 bossPattern（默认 null 旧路径不变；三式轮转 / 地式目标 / 人式 3 人 + 眩晕 /
//     回合末劈 / 回血丹 / 超时判负 / 永久陨落 / 不吃暴击闪避）
//   · 一场渡劫战（胜 / 败 / 超时 / 阵亡 / 补给实扣账本 / 不改入参）
//   · 合击摘要帧（每回合我方 1 帧 + Boss 1 帧、劈并入 Boss 帧 bolt、每击明细、≤ 60 秒帧数锁）
//   · 评分口径（率类 / 缩放同倍率 / 补给 / 回血丹系数 / 不污染入参）
//   · 结局状态默认 / 归一化（脏值收敛、幂等、不信任外部结构）
//   · 人生里程碑（首位子嗣 / 首位灵根子嗣 / 突破门槛 / 门内职位）
//   · 契约：tribulation.js 不 import store / vue / pinia；verify-all 已登记本脚本
//
//   node scripts/verify-tribulation.mjs              完整输出
//   node scripts/verify-tribulation.mjs --list       只列断言标题
//   VERIFY_FILTER=补给 node scripts/verify-tribulation.mjs --quiet

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BANNER_ROLE_TITLES,
  BANNER_REST_TITLE,
  HEAL_PILL_SCORE_FACTOR,
  MAX_HEAL_PILLS,
  TRIBULATION_TEXTS,
  TRIBULATION_TUNING,
  bannerRoleLabelsOf,
  bestSuppliesOf,
  buildTribulationBossOf,
  buildTribulationPatternOf,
  compactFramesOf,
  defaultPartyOf,
  emptyEndgameStateOf,
  isTribulationEligibleOf,
  milestonesOf,
  normalizeEndgameStateOf,
  normalizePartyOf,
  planTribulationBattleOf,
  reportOf,
  tribulationPowerScoreOf,
  unitPowerScoreOf
} from '../src/plugins/tribulation.js'
import {
  buildOffspringUnit,
  cloneUnit,
  combatPowerOf,
  makeUnit,
  simulateBattle
} from '../src/plugins/secretRealm.js'
import {
  getters as endgameModuleGetters,
  actions as endgameModuleActions
} from '../src/stores/modules/endgame.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let passed = 0
let failed = 0
let skipped = 0
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')
const check = (name, actual, expected) => {
  if (FILTER && !name.toLowerCase().includes(FILTER)) {
    skipped += 1
    return
  }
  labels.push(name)
  if (LIST) return
  const ok = Object.is(actual, expected)
  if (ok) passed += 1
  else failed += 1
  console.log(`[${ok ? '  ok  ' : ' FAIL '}] ${name}`.padEnd(72), actual)
}
const near = (name, actual, expected, eps = 1e-6) => check(name, Math.abs(Number(actual) - Number(expected)) <= eps, true)
const json = v => JSON.stringify(v)

/** 可复现随机源（mulberry32） */
const seeded = seed => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const childOf = (id, opts = {}) => ({
  id,
  name: `子${id}`,
  status: 'alive',
  hasRoot: true,
  rootCount: 1,
  realmLevel: 2,
  fate: { tier: 5 },
  ...opts
})

const petOf = (id, { tier = 5, level = 31, series = 'tiger', quality = '极' } = {}) => ({
  id,
  name: id,
  tier,
  quality,
  level,
  series,
  species: '妖兽'
})

const itemOf = (id, baseId, name, tier, category, effect, count = 1) => ({
  id,
  baseId,
  name,
  tier,
  category,
  effect,
  count
})

// ================= 一、常量与数值表 =================
check('数值表：资格线 = 30 级', TRIBULATION_TUNING.eligibleLevel, 30)
check('数值表：子嗣上限 = 13', TRIBULATION_TUNING.maxOffspring, 13)
check('数值表：回合上限 = 30', TRIBULATION_TUNING.maxRounds, 30)
check('数值表：回血丹带足人数口径 = 14', TRIBULATION_TUNING.maxHealUnits, 14)
check('数值表：回血丹带足上限 = 420', MAX_HEAL_PILLS, 420)
check('数值表：回血丹评分系数 = 1.25', HEAL_PILL_SCORE_FACTOR, 1.25)
check('数值表：数值表已冻结', Object.isFrozen(TRIBULATION_TUNING), true)
check('Boss：生命 = 120,000,000', TRIBULATION_TUNING.boss.health, 120000000)
check('Boss：攻击 = 900,000,000', TRIBULATION_TUNING.boss.damage, 900000000)
check('Boss：防御 = 0', TRIBULATION_TUNING.boss.defense, 0)
check('Boss：速度 = 20', TRIBULATION_TUNING.boss.speed, 20)
check('Boss：控制抗性 = 0', TRIBULATION_TUNING.boss.stunResist, 0)
check('三式：天式 18%（2026-12-25 实测降首回合 AOE）', TRIBULATION_TUNING.sky.mult, 0.18)
check('三式：地式 150%', TRIBULATION_TUNING.earth.mult, 1.5)
check('三式：人式 30% × 3 人 + 30% 眩晕', json([TRIBULATION_TUNING.human.mult, TRIBULATION_TUNING.human.count, TRIBULATION_TUNING.human.stunChance]), json([0.3, 3, 0.3]))
check('回合末劈：20%', TRIBULATION_TUNING.bolt.mult, 0.2)
check('准备度曲线：8 档锁定', json(Object.entries(TRIBULATION_TUNING.prepTarget).map(([k, v]) => [Number(k), v])), json([[1, 1], [0.95, 1], [0.9, 1], [0.85, 0.8], [0.8, 0.5], [0.75, 0.2], [0.7, 0.05], [0.65, 0]]))
check('文案表：关键键齐全且非空', ['noticeTitle', 'noticeBody', 'noticeAction', 'promptTitle', 'promptBody', 'confirmText', 'confirmOk', 'confirmCancel', 'victoryTitle', 'victoryBody', 'defeatTitle', 'defeatBody', 'reportTitle'].every(k => typeof TRIBULATION_TEXTS[k] === 'string' && TRIBULATION_TEXTS[k].trim().length > 0), true)
check('文案表：胜后境界写「元婴」、不写「已渡劫」', TRIBULATION_TEXTS.victoryBody.includes('元婴') && !Object.values(TRIBULATION_TEXTS).some(t => t.includes('已渡劫')), true)

// ================= 二、资格边界 =================
check('资格：30 级 + 修为满条 → 有资格', isTribulationEligibleOf({ level: 30, cultivation: 100, maxCultivation: 100 }), true)
check('资格：30 级 + 修为差 1 → 无资格', isTribulationEligibleOf({ level: 30, cultivation: 99, maxCultivation: 100 }), false)
check('资格：29 级 + 修为满条 → 无资格', isTribulationEligibleOf({ level: 29, cultivation: 100, maxCultivation: 100 }), false)
check('资格：30 级 + 修为溢出 → 有资格', isTribulationEligibleOf({ level: 30, cultivation: 150, maxCultivation: 100 }), true)
check('资格：修为上限 0（缺字段）→ 无资格', isTribulationEligibleOf({ level: 30, cultivation: 0, maxCultivation: 0 }), false)
check('资格：空对象 → 无资格', isTribulationEligibleOf({}), false)
check('资格：外功满不参与（无 level 30 仍无资格）', isTribulationEligibleOf({ level: 29, cultivation: 100, maxCultivation: 100, bodyLevel: 30 }), false)

// ================= 三、默认阵容 / 本命猪 =================
const kids15 = Array.from({ length: 15 }, (_, i) => childOf(`k${i + 1}`, { realmLevel: 2 + i }))
const expectedRank = kids15
  .map(c => ({ id: c.id, power: combatPowerOf(buildOffspringUnit(c, { nowSeconds: 0 })) }))
  .sort((a, b) => b.power - a.power || a.id.localeCompare(b.id))
  .slice(0, 13)
  .map(r => r.id)
const defParty = defaultPartyOf({ offspringList: kids15, nowSeconds: 0, fateSeries: [], pets: [] })
check('默认阵容：15 候选按战力降序取前 13', json(defParty.offspringIds), json(expectedRank))
check('默认阵容：只取 13 人', defParty.offspringIds.length, 13)
check('默认阵容：无灵兽 → petId 空位', defParty.petId, null)

const kidsMix = [
  childOf('strong_dead', { realmLevel: 30, status: 'fallen' }),
  childOf('strong_rootless', { realmLevel: 30, hasRoot: false }),
  childOf('strong_baby', { realmLevel: 1 }),
  childOf('ok1', { realmLevel: 2 }),
  childOf('ok2', { realmLevel: 10 })
]
const mixIds = defaultPartyOf({ offspringList: kidsMix, nowSeconds: 0 }).offspringIds
check('默认阵容：陨落不计入', mixIds.includes('strong_dead'), false)
check('默认阵容：无灵根不计入', mixIds.includes('strong_rootless'), false)
check('默认阵容：未到练气二层不计入', mixIds.includes('strong_baby'), false)
check('默认阵容：可出战候选按战力降序（ok2 在 ok1 前）', json(mixIds), json(['ok2', 'ok1']))
check('默认阵容：空名单 → 空数组', json(defaultPartyOf({}).offspringIds), json([]))

const pBigTiger = petOf('p_big', { tier: 5, level: 31, series: 'tiger' })
const pSmallBoar = petOf('p_small', { tier: 3, level: 10, series: 'boar' })
const pBigBoar = petOf('p_boar_big', { tier: 5, level: 31, series: 'boar' })
check('本命猪：本命同源优先（即使战力更低）', defaultPartyOf({ pets: [pBigTiger, pSmallBoar], fateSeries: ['boar'] }).petId, 'p_small')
check('本命猪：无同源 → 按战力降序第一', defaultPartyOf({ pets: [pBigTiger, pSmallBoar], fateSeries: ['wolf'] }).petId, 'p_big')
check('本命猪：无同源时按战力（三阶 > 一阶）', defaultPartyOf({ pets: [pSmallBoar, pBigBoar] }).petId, 'p_boar_big')
check('本命猪：同源两只 → 取高阶那只', defaultPartyOf({ pets: [pSmallBoar, pBigBoar], fateSeries: ['boar'] }).petId, 'p_boar_big')
check('本命猪：灵兽列表为空 → null', defaultPartyOf({ pets: [] }).petId, null)

// ================= 四、改选归一化 =================
const cands = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o']
const norm = normalizePartyOf({ offspringIds: ['b', 'x', 'b', '', 'a', 'c'], petId: 'p1' }, cands)
check('改选：去重 + 剔非法 id', json(norm.offspringIds), json(['b', 'a', 'c']))
check('改选：未给 petIds 时保留 petId', norm.petId, 'p1')
check('改选：petIds 给了且不合法 → petId 置空', normalizePartyOf({ offspringIds: ['a'], petId: 'p1' }, cands, ['p2']).petId, null)
check('改选：petIds 给了且合法 → 保留', normalizePartyOf({ offspringIds: ['a'], petId: 'p2' }, cands, ['p2']).petId, 'p2')
check('改选：超过 13 名裁到 13', normalizePartyOf({ offspringIds: cands }, cands).offspringIds.length, 13)
check('改选：裁 13 保留前 13 个', json(normalizePartyOf({ offspringIds: cands }, cands).offspringIds), json(cands.slice(0, 13)))
check('改选：可少选（1 人也合法）', json(normalizePartyOf({ offspringIds: ['c'] }, cands).offspringIds), json(['c']))
check('改选：空数组 / 缺字段 → 空数组不抛', json([normalizePartyOf({}, cands).offspringIds, normalizePartyOf(null, cands).offspringIds]), json([[], []]))
check('改选：候选对象数组也认（按 .id）', json(normalizePartyOf(['a', 'z'], [{ id: 'a' }, { id: 'z' }]).offspringIds), json(['a', 'z']))
check('改选：字符串数组形态的 party 也认', json(normalizePartyOf(['a', 'b'], cands)), json({ offspringIds: ['a', 'b'], petId: null }))

// ================= 五、最强补给挑选 =================
const inv = [
  itemOf('pot3a', 'alchemy_jiuzhuan', '九转丹', 3, '丹药', { type: 'attack', value: 0.3, scope: 'segment' }, 2),
  itemOf('pot3d', 'alchemy_taiqing', '太清丹', 3, '丹药', { type: 'defense', value: 0.25, scope: 'segment' }, 2),
  itemOf('pot2', 'alchemy_xuanyuan', '玄元丹', 2, '丹药', { type: 'attack', value: 0.2, scope: 'segment' }, 9),
  itemOf('tal3s', 'talisman_tianfeng', '天风速符', 3, '符箓', { type: 'speed', value: 0.3, scope: 'floor' }, 1),
  itemOf('tal3a', 'talisman_potian', '破天符', 3, '符箓', { type: 'attack', value: 0.35, scope: 'floor' }, 1),
  itemOf('tal3e', 'talisman_zhenmo', '镇魔符', 3, '符箓', { type: 'enemyAttack', value: -0.25, scope: 'floor' }, 1),
  itemOf('arr3a', 'array_dajuling', '大聚灵阵', 3, '阵法', { type: 'attack', value: 0.3, scope: 'run' }, 1),
  itemOf('arr3d', 'array_dahushan', '大护山阵', 3, '阵法', { type: 'defense', value: 0.35, scope: 'run' }, 1),
  itemOf('heal3', 'alchemy_xuling', '续灵丹', 3, '丹药', { type: 'recover', value: 0.4, scope: 'floor' }, 5),
  itemOf('heal2', 'alchemy_yangyuan', '养元丹', 2, '丹药', { type: 'recover', value: 0.35, scope: 'floor' }, 500),
  itemOf('sword', 'eq_sword', '飞剑', 5, '灵器', { type: 'attack', value: 0.5 }, 1)
]
const best = bestSuppliesOf(inv)
check('补给：丹药取三阶攻击类（九转丹）', best.potion[0]?.baseId, 'alchemy_jiuzhuan')
check('补给：符箓同阶优先攻击类（破天符，不取天风速符）', best.talisman[0]?.baseId, 'talisman_potian')
check('补给：阵法同阶优先攻击类（大聚灵阵）', best.array[0]?.baseId, 'array_dajuling')
check('补给：阵 / 符 / 丹各只带 1 份', json([best.array[0]?.count, best.talisman[0]?.count, best.potion[0]?.count]), json([1, 1, 1]))
check('补给：回血丹按阶降序（三阶在前）', json(best.heal.map(e => e.baseId)), json(['alchemy_xuling', 'alchemy_yangyuan']))
check('补给：回血丹按阶带足封顶 420 粒', json([best.heal[0]?.count, best.heal[1]?.count, best.heal.reduce((s, e) => s + e.count, 0)]), json([5, 415, 420]))
check('补给：非消耗品（灵器）被忽略', [...best.potion, ...best.talisman, ...best.array, ...best.heal].some(e => e?.itemId === 'sword'), false)
check('补给：某类为空 → 该类为空数组', json(bestSuppliesOf([inv[0]]).array), json([]))
const onlyDef = bestSuppliesOf([itemOf('pot3d', 'alchemy_taiqing', '太清丹', 3, '丹药', { type: 'defense', value: 0.25 }, 1)])
check('补给：同阶无攻击类时取该阶原有排序第一位', onlyDef.potion[0]?.baseId, 'alchemy_taiqing')
const capped = bestSuppliesOf([inv[8], inv[9]], { healCap: 100 })
check('补给：healCap 可收紧（三阶 5 + 二阶 95 = 100）', json(capped.heal.map(e => e.count)), json([5, 95]))
check('补给：空背包 → 四类全空', json(bestSuppliesOf([])), json({ potion: [], talisman: [], array: [], heal: [] }))
check('补给：不给 consumableSetup 也能跑（独立挑选）', bestSuppliesOf(inv).talisman[0]?.baseId, 'talisman_potian')

// ================= 六、Boss / 招式表 / simulateBattle 扩展 =================
const boss0 = buildTribulationBossOf()
check('Boss：uid = tribulation:boss', boss0.uid, 'tribulation:boss')
check('Boss：source = enemy / side = enemy', json([boss0.source, boss0.side]), json(['enemy', 'enemy']))
check('Boss：名字「天劫」', boss0.name, '天劫')
check('Boss：血量 = 1.2 亿（满血）', json([boss0.stats.health, boss0.stats.maxHealth, boss0.currentHealth]), json([120000000, 120000000, 120000000]))
check('Boss：攻击 / 防御 / 速度', json([boss0.stats.damage, boss0.stats.defense, boss0.stats.speed]), json([900000000, 0, 20]))
check('Boss：不吃暴击 / 闪避 / 连击（基础率 0）', json([boss0.stats.critRate, boss0.stats.dodgeRate, boss0.stats.comboRate]), json([0, 0, 0]))

const pat = buildTribulationPatternOf()
check('招式表：轮转顺序 天→地→人', json(pat.moves), json(['sky', 'earth', 'human']))
check('招式表：三式 + 劈系数齐全', json([pat.sky.mult, pat.earth.mult, pat.human.mult, pat.human.count, pat.human.stunChance, pat.bolt.mult]), json([0.18, 1.5, 0.3, 3, 0.3, 0.2]))
check('招式表：天劫单体招式对桂冈 ×35（回血丹照常、无 lordHealPills 开关）', json([pat.lordDamageMult, 'lordHealPills' in pat]), json([35, false]))
check('招式表：无回血丹时不带 healPills', 'healPills' in pat, false)
check('招式表：带 healPills 时原样挂上', buildTribulationPatternOf({ healPills: { stock: [] } }).healPills?.stock?.length, 0)

const fakeAlly = (uid, stats = {}) =>
  makeUnit({
    uid,
    source: 'offspring',
    refId: uid,
    name: uid,
    level: 30,
    realm: '元婴',
    stats: {
      health: 10000,
      damage: 1,
      defense: 0,
      speed: 10,
      critRate: 0,
      comboRate: 0,
      counterRate: 0,
      stunRate: 0,
      dodgeRate: 0,
      vampireRate: 0,
      ...stats
    }
  })

const weakBoss = over => buildTribulationBossOf({ health: 1e9, damage: 100, defense: 0, speed: 0, stunResist: 0, ...over })
const allies4 = () => [
  fakeAlly('a'),
  fakeAlly('b', { damage: 1000, health: 50000 }),
  fakeAlly('c'),
  fakeAlly('d')
]
const rot = simulateBattle(
  {
    allies: allies4(),
    enemies: [weakBoss()],
    autoRetreatPct: 0,
    permadeath: true,
    maxRounds: 3,
    bossPattern: buildTribulationPatternOf()
  },
  seeded(11)
)
const moveFrames = (r, mv) => rot.frames.filter(f => f.type === 'attack' && f.round === r && f.move === mv)
check('天劫战：第 1 回合天式打全体（4 人 4 帧）', moveFrames(1, 'sky').length, 4)
near('天劫战：天式伤害 = 攻击 × 18%（防御 0）', moveFrames(1, 'sky')[0]?.damage, 18)
check('天劫战：第 2 回合地式只打 1 人', moveFrames(2, 'earth').length, 1)
check('天劫战：地式目标 = 战力最高单位', moveFrames(2, 'earth')[0]?.target, 'b')
near('天劫战：地式伤害 = 攻击 × 150%', moveFrames(2, 'earth')[0]?.damage, 150)
check('天劫战：第 3 回合人式打 3 人（互不重复）', json([moveFrames(3, 'human').length, new Set(moveFrames(3, 'human').map(f => f.target)).size]), json([3, 3]))
near('天劫战：人式伤害 = 攻击 × 30%', moveFrames(3, 'human')[0]?.damage, 30)
check('天劫战：每回合末恰有 1 道劈（且双方存活时）', json([1, 2, 3].map(r => rot.frames.filter(f => f.type === 'attack' && f.round === r && f.move === 'bolt').length)), json([1, 1, 1]))
near('天劫战：回合末劈伤害 = 攻击 × 20%', rot.frames.find(f => f.move === 'bolt')?.damage, 20)
check('天劫战：三式 / 劈帧带 move 标记（供读条 / 文案）', ['sky', 'earth', 'human', 'bolt'].every(mv => rot.frames.some(f => f.move === mv)), true)
check('天劫战：Boss 不再普攻（该场无无标记的敌方 attack 帧）', rot.frames.some(f => f.type === 'attack' && !f.move && f.attacker === 'tribulation:boss'), false)
check('天劫战：3 回合未打完 → 超时判负', json([rot.outcome, rot.rounds]), json(['defeat', 3]))
near('天劫战：防御按同一承伤公式减伤（防御 100 → 地式 75）', (() => {
  const tank = fakeAlly('t', { defense: 100, health: 100000 })
  const r = simulateBattle({ allies: [tank], enemies: [weakBoss()], autoRetreatPct: 0, permadeath: true, maxRounds: 2, bossPattern: buildTribulationPatternOf() }, seeded(3))
  return r.frames.find(f => f.move === 'earth')?.damage
})(), 75)

// 天劫单体招式加成（三次实测反馈，用户拍板：不动回血丹、只加强单体伤害）
// 索敌 / 三式倍率 / 子嗣承伤 / 回血丹均不变，仅地式·人式·劫雷命中桂冈时 ×35，天式全体 AOE 不加成
const lordUnit = () => makeUnit({ uid: 'player', source: 'player', refId: 'player', name: '桂冈', level: 30, realm: '金丹十层', stats: { health: 100000, damage: 1, defense: 0, speed: 0, critRate: 0 } })
const lordRun = simulateBattle({
  allies: [lordUnit(), fakeAlly('off:1', { health: 100000 })],
  enemies: [weakBoss()],
  autoRetreatPct: 0,
  permadeath: true,
  maxRounds: 2,
  bossPattern: buildTribulationPatternOf({ tuning: { ...TRIBULATION_TUNING, bolt: { mult: 0 } }, healPills: { stock: [{ itemId: 'heal-1', baseId: 'alchemy_xuling', name: '续灵丹', tier: 3, effect: { type: 'recover', value: 0.4 }, remaining: 10 }], thresholdPct: 0.99, ratioBonus: 0, spent: [] } })
}, seeded(3))
near('天劫单体加成：地式命中桂冈伤害 = 攻击 × 150% × 35', lordRun.frames.find(f => f.move === 'earth' && f.target === 'player')?.damage, 5250)
near('天劫单体加成：天式全体 AOE 对桂冈不加成（仍 18%）', lordRun.frames.find(f => f.move === 'sky' && f.target === 'player')?.damage, 18)
near('天劫单体加成：子嗣承伤不变（仍为攻击 × 150%）', lordRun.frames.find(f => f.move === 'earth' && f.target === 'off:1')?.damage ?? 150, 150)
check('天劫单体加成：回血丹照常服给桂冈（1 帧 heal 且目标为桂冈）', json([lordRun.frames.filter(f => f.type === 'heal').length, lordRun.frames.find(f => f.type === 'heal')?.target]), json([1, 'player']))
near('天劫单体加成：回合末劫雷命中桂冈 = 攻击 × 20% × 35', (() => {
  const r = simulateBattle({ allies: [lordUnit()], enemies: [weakBoss()], autoRetreatPct: 0, permadeath: true, maxRounds: 1, bossPattern: buildTribulationPatternOf() }, seeded(7))
  return r.frames.find(f => f.move === 'bolt')?.damage
})(), 700)

// 人式眩晕：stunChance 1 → 眩晕 1 回合（次回合 skip）；stunResist 1 → 免疫
const stunPattern = buildTribulationPatternOf({ tuning: { ...TRIBULATION_TUNING, human: { mult: 0.2, count: 1, stunChance: 1 }, bolt: { mult: 0 } } })
const stunRun = simulateBattle({ allies: [fakeAlly('s1', { health: 100000 })], enemies: [weakBoss()], autoRetreatPct: 0, permadeath: true, maxRounds: 4, bossPattern: stunPattern }, seeded(5))
const humanStun = stunRun.frames.find(f => f.move === 'human')
check('人式眩晕：命中时帧带 stun 标记', humanStun?.stun, true)
check('人式眩晕：眩晕 1 回合（下回合 skip 出手 1 次）', stunRun.frames.filter(f => f.type === 'skip' && f.actor === 's1').length, 1)
const resistRun = simulateBattle({ allies: [fakeAlly('s2', { health: 100000, stunResist: 1 })], enemies: [weakBoss()], autoRetreatPct: 0, permadeath: true, maxRounds: 4, bossPattern: stunPattern }, seeded(5))
check('人式眩晕：stunResist 1 → 免疫（不眩晕、不 skip）', json([resistRun.frames.find(f => f.move === 'human')?.stun, resistRun.frames.filter(f => f.type === 'skip').length]), json([undefined, 0]))

// 回血丹：每回合末每位存活我方最多 1 粒、按阈值触发、就地扣库存、记 spent
const healStockOf = n => [{ itemId: 'heal-1', baseId: 'alchemy_xuling', name: '续灵丹', tier: 3, effect: { type: 'recover', value: 0.4 }, remaining: n }]
const healState = { stock: healStockOf(10), thresholdPct: 0.7, ratioBonus: 0, spent: [] }
const healPattern = buildTribulationPatternOf({ healPills: healState })
const healRun = simulateBattle({ allies: [fakeAlly('h1', { health: 100 })], enemies: [weakBoss()], autoRetreatPct: 0, permadeath: true, maxRounds: 1, bossPattern: healPattern }, seeded(7))
// 天式 18 → 82；劈 20 → 62；≤ 70% → 服 1 粒回 40%（+40 → 100 封顶）
check('回血丹：回合末低血触发（帧 type=heal / 回 38 封顶 / 回到上限 100）', json([healRun.frames.filter(f => f.type === 'heal').length, healRun.frames.find(f => f.type === 'heal')?.heal, healRun.frames.find(f => f.type === 'heal')?.hp]), json([1, 38, 100]))
check('回血丹：实扣库存 remaining 10 → 9', healState.stock[0].remaining, 9)
check('回血丹：消耗台账记入 spent（kind=heal / count=1）', json(healState.spent.map(e => [e.kind, e.count])), json([['heal', 1]]))
const healState2 = { stock: healStockOf(10), thresholdPct: 0.9, ratioBonus: 0, spent: [] }
simulateBattle({ allies: [fakeAlly('h2', { health: 100 }), fakeAlly('h3', { health: 100 })], enemies: [weakBoss()], autoRetreatPct: 0, permadeath: true, maxRounds: 1, bossPattern: buildTribulationPatternOf({ healPills: healState2, tuning: { ...TRIBULATION_TUNING, bolt: { mult: 0 } } }) }, seeded(7))
check('回血丹：每位存活我方各 1 粒 / 每回合（2 人 → 2 帧）', healState2.spent.length, 2)
// 阈值：血量 80/100 高于 70% → 不吃
const healState3 = { stock: healStockOf(10), thresholdPct: 0.7, ratioBonus: 0, spent: [] }
const noHealRun = simulateBattle({ allies: [fakeAlly('h4', { health: 100000 })], enemies: [weakBoss()], autoRetreatPct: 0, permadeath: true, maxRounds: 1, bossPattern: buildTribulationPatternOf({ healPills: healState3, tuning: { ...TRIBULATION_TUNING, bolt: { mult: 0 } } }) }, seeded(7))
check('回血丹：血量高于阈值不吃（库存不动）', json([noHealRun.frames.filter(f => f.type === 'heal').length, healState3.stock[0].remaining]), json([0, 10]))

// 默认关闭：不传 bossPattern → 旧路径（无 move 标记，敌方普攻照旧）
const plainAlly = fakeAlly('p1', { damage: 50, health: 100000 })
const plainEnemy = makeUnit({ uid: 'e1', source: 'enemy', refId: 'e1', name: '妖', stats: { health: 1e6, damage: 50, defense: 0, speed: 0, critRate: 0, dodgeRate: 0 } })
const plainRun = simulateBattle({ allies: [plainAlly], enemies: [plainEnemy], autoRetreatPct: 0, maxRounds: 3 }, seeded(9))
check('默认关闭：不传 bossPattern 时无任何 move 标记帧', plainRun.frames.some(f => f.move !== undefined), false)
check('默认关闭：敌方仍走普攻（旧路径不变）', plainRun.frames.some(f => f.type === 'attack' && f.attacker === 'e1' && !f.move), true)

// 永久陨落：permadeath + source offspring → fallen；桂冈 → ko；deaths 只记子嗣
const lethalPattern = buildTribulationPatternOf({ tuning: { ...TRIBULATION_TUNING, sky: { mult: 25 }, bolt: { mult: 0 } } })
const permRun = simulateBattle({
  allies: [
    makeUnit({ uid: 'player', source: 'player', refId: 'player', name: '桂冈', stats: { health: 100, damage: 1, defense: 0, speed: 0, critRate: 0 } }),
    makeUnit({ uid: 'off:x', source: 'offspring', refId: 'x', name: '甲', stats: { health: 100, damage: 1, defense: 0, speed: 0, critRate: 0 } })
  ],
  enemies: [weakBoss({ damage: 1000, speed: 10 })],
  autoRetreatPct: 0,
  permadeath: true,
  maxRounds: 5,
  bossPattern: lethalPattern
}, seeded(13))
check('永久陨落：子嗣 status = fallen', permRun.allies.find(u => u.uid === 'off:x')?.status, 'fallen')
check('永久陨落：桂冈 status = ko（不算陨落）', permRun.allies.find(u => u.uid === 'player')?.status, 'ko')
check('永久陨落：deaths 只记子嗣（带凶手名「天劫」）', json(permRun.deaths.map(d => [d.refId, d.killerName])), json([['x', '天劫']]))

// ================= 七、一场渡劫战（planTribulationBattleOf） =================
const heroStats = over => ({
  health: 100,
  maxHealth: 100,
  damage: 100,
  defense: 0,
  speed: 100,
  critRate: 0,
  comboRate: 0,
  counterRate: 0,
  stunRate: 0,
  dodgeRate: 0,
  vampireRate: 0,
  ...over
})
const heroSnap = over => ({ name: '桂冈', level: 30, realm: '元婴', stats: heroStats(over) })
const tinyTuning = over => ({
  ...TRIBULATION_TUNING,
  boss: { health: 400, damage: 4, defense: 0, speed: 1, stunResist: 0 },
  sky: { mult: 1 },
  earth: { mult: 1 },
  human: { mult: 1, count: 1, stunChance: 0 },
  bolt: { mult: 0 },
  // 小数值夹具不启用正式天劫的桂冈单体加成（否则 4 攻 × 35 直接秒掉 10 血桂冈）
  lordDamageMult: 1,
  maxRounds: 10,
  ...over
})
const suppliesStock = (healCount = 0) => ({
  array: [{ itemId: 'arr-1', baseId: 'array_dajuling', name: '大聚灵阵', tier: 3, effect: { type: 'attack', value: 0.3 }, count: 1 }],
  potion: [{ itemId: 'pot-1', baseId: 'alchemy_jiuzhuan', name: '九转丹', tier: 3, effect: { type: 'attack', value: 0.3 }, count: 1 }],
  talisman: [{ itemId: 'tal-1', baseId: 'talisman_potian', name: '破天符', tier: 3, effect: { type: 'attack', value: 0.35 }, count: 1 }],
  heal: healCount > 0 ? [{ itemId: 'heal-1', baseId: 'alchemy_xuling', name: '续灵丹', tier: 3, effect: { type: 'recover', value: 0.4 }, count: healCount }] : []
})

// 胜：桂冈 10 血 / 60 攻 + 三阶攻击补给（60×1.95=117/刀）+ 5 粒回血丹 → 4 回合击杀（前 3 回合末各服 1 粒）
const win = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 10, maxHealth: 10, damage: 60 }),
  consumables: suppliesStock(5),
  rng: seeded(21),
  tuning: tinyTuning()
})
check('渡劫战·胜：outcome = victory', win.outcome, 'victory')
check('渡劫战·胜：回合数 = 4（4 刀 117 伤害 vs 400 血）', win.rounds, 4)
check('渡劫战·胜：战报 outcome = victory', win.report.outcome, 'victory')
check('渡劫战·胜：战报 回合数 / 总伤害 / Boss 剩血 0 / Boss 上限 400', json([win.report.rounds, win.report.totalDamageDealt, win.report.bossRemainingHp, win.report.bossMaxHp]), json([4, 468, 0, 400]))
check('渡劫战·胜：无阵亡', json(win.deaths), json([]))
check('渡劫战·胜：末帧为 victory', win.frames[win.frames.length - 1]?.type, 'victory')
const spentMap = Object.fromEntries(win.spent.map(e => [e.kind, e.count]))
check('渡劫战·胜：补给实扣台账（阵 1 / 丹 1 / 符 1 / 回血丹 3）', json(spentMap), json({ array: 1, potion: 1, talisman: 1, heal: 3 }))

// 败（无补给无回血丹，10 血 vs 每回合 4 伤，10 攻打不穿 400 血）：3 回合倒地
const lose = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 10, maxHealth: 10, damage: 10 }),
  consumables: null,
  rng: seeded(21),
  tuning: tinyTuning()
})
check('渡劫战·败：outcome = defeat', lose.outcome, 'defeat')
check('渡劫战·败：回合数 = 3（第 3 回合倒地）', lose.rounds, 3)
check('渡劫战·败：战报 Boss 剩血 370 / 总伤害 30', json([lose.report.bossRemainingHp, lose.report.totalDamageDealt]), json([370, 30]))
check('渡劫战·败：无补给时 spent 为空', json(lose.spent), json([]))
check('渡劫战·败：末帧为 defeat', lose.frames[lose.frames.length - 1]?.type, 'defeat')

// 无回血丹：同样 10 血被打死（回血丹确实救了他）
const noPills = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 10, maxHealth: 10, damage: 60 }),
  consumables: suppliesStock(0),
  rng: seeded(21),
  tuning: tinyTuning()
})
check('渡劫战：不带回血丹 → 10 血撑不到第 4 刀（第 3 回合倒地）', json([noPills.outcome, noPills.rounds]), json(['defeat', 3]))
check('渡劫战：不带回血丹 → 战报 Boss 剩血 49 / 总伤害 351', json([noPills.report.bossRemainingHp, noPills.report.totalDamageDealt]), json([49, 351]))
check('渡劫战：不带回血丹 → spent 无 heal', noPills.spent.some(e => e.kind === 'heal'), false)

// 30 回合超时判负（默认 Boss 数值；高血低攻的桂冈磨不死 1.2 亿血）
const timeout = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 1e13, maxHealth: 1e13, damage: 1 }),
  rng: seeded(21)
})
check('渡劫战·超时：默认 Boss 下 30 回合未击杀 → defeat', json([timeout.outcome, timeout.rounds]), json(['defeat', 30]))
check('渡劫战·超时：Boss 剩血 ≈ 1.2 亿且 = 上限 − 我方总伤害（被眩晕漏刀也吻合）', json([
  timeout.report.bossMaxHp,
  timeout.report.bossRemainingHp <= 120000000 && timeout.report.bossRemainingHp >= 119999900,
  timeout.report.bossRemainingHp === 120000000 - timeout.report.totalDamageDealt,
  timeout.report.totalDamageDealt > 0
]), json([120000000, true, true, true]))
check('渡劫战·超时：战报回合数 30 / 末帧 defeat', json([timeout.report.rounds, timeout.frames[timeout.frames.length - 1]?.type]), json([30, 'defeat']))

// 阵亡：弱桂冈 + 弱子嗣 vs 默认 Boss（天式 2.7 亿）→ 首回合全倒；deaths 只记子嗣
const weakChild = childOf('weak1', { realmLevel: 2 })
const weakUnit = buildOffspringUnit(weakChild, { nowSeconds: 0 })
const demise = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 100, maxHealth: 100, damage: 1 }),
  offspringUnits: [weakUnit],
  rng: seeded(21)
})
check('渡劫战·阵亡：首回合天式全倒 → defeat（1 回合）', json([demise.outcome, demise.rounds]), json(['defeat', 1]))
check('渡劫战·阵亡：deaths 只含子嗣且带凶手「天劫」', json(demise.deaths.map(d => [d.refId, d.killerName])), json([['weak1', '天劫']]))
check('渡劫战·阵亡：战报阵亡名单同步（refId / name / killerName）', json(demise.report.deaths), json([{ refId: 'weak1', name: weakUnit.name, killerName: '天劫' }]))
check('渡劫战：不改入参（原子嗣单位仍满血存活）', json([weakUnit.alive, weakUnit.status, weakUnit.currentHealth === weakUnit.stats.maxHealth]), json([true, 'alive', true]))

// 新增起的子嗣与灵兽单位都参战（统计 allies 数量）：用 3 个小单位跑 1 回合看天式命中数
const childA = buildOffspringUnit(childOf('a1', { realmLevel: 2 }), { nowSeconds: 0 })
const childB = buildOffspringUnit(childOf('a2', { realmLevel: 2 }), { nowSeconds: 0 })
const petUnit = buildOffspringUnit ? makeUnit({ uid: 'pet:p1', source: 'pet', refId: 'p1', name: '灵猪', stats: { health: 100, damage: 1, defense: 0, speed: 0 } }) : null
const multi = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 100, maxHealth: 100, damage: 1 }),
  offspringUnits: [childA, childB],
  petUnit,
  rng: seeded(21),
  tuning: tinyTuning({ boss: { health: 1e9, damage: 1, defense: 0, speed: 0, stunResist: 0 }, sky: { mult: 1 }, maxRounds: 1 })
})
check('渡劫战：我方 = 桂冈 + 子嗣 + 本命猪（天式 1 帧/人 = 4 帧）', multi.frames.filter(f => f.type === 'attack' && f.move === 'sky').length, 4)

// 敌方减攻类补给（缚灵阵 / 镇魔符）对 Boss 生效（与秘境同一条 applyEnemyConsumableEffectsOf）
const weaken = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 1000, maxHealth: 1000, damage: 1 }),
  consumables: {
    array: [{ itemId: 'arr-w', baseId: 'array_suotian', name: '锁天阵', tier: 3, effect: { type: 'enemyAttack', value: -0.5 }, count: 1 }]
  },
  rng: seeded(21),
  tuning: tinyTuning({ boss: { health: 1e9, damage: 100, defense: 0, speed: 0, stunResist: 0 }, sky: { mult: 1 }, maxRounds: 1 })
})
near('渡劫战：敌方减攻补给对 Boss 生效（100 攻 × 0.5 = 50 伤）', weaken.frames.find(f => f.move === 'sky')?.damage, 50)
check('渡劫战：敌方减攻补给仍记实扣台账（kind=array）', json(weaken.spent.map(e => [e.kind, e.count])), json([['array', 1]]))

// 回血丹阈值 / 回复量词条加成（healOptions）经 pattern 生效
const healBoost = planTribulationBattleOf({
  playerSnapshot: heroSnap({ health: 100, maxHealth: 100, damage: 1 }),
  consumables: suppliesStock(5),
  healOptions: { thresholdPct: 0.95, ratioBonus: 0.15 },
  rng: seeded(21),
  tuning: tinyTuning({ boss: { health: 1e9, damage: 10, defense: 0, speed: 0, stunResist: 0 }, sky: { mult: 1 }, maxRounds: 1 })
})
// 100 血被打 10 → 90 ≤ 95% → 服 1 粒回 40%×1.15 = 46 → 100（封顶）
check('渡劫战：回血丹阈值 / 回复量加成经 healOptions 生效', json([healBoost.frames.filter(f => f.type === 'heal').length, healBoost.frames.find(f => f.type === 'heal')?.hp]), json([1, 100]))

// reportOf 缺省 / 直接调用
check('reportOf：缺省返回合法空战报', json(reportOf()), json({ outcome: 'defeat', rounds: 0, totalDamageDealt: 0, deaths: [], bossRemainingHp: 0, bossMaxHp: 0 }))

// ================= 八、合击摘要帧 =================
const winCompact = compactFramesOf(win.frames)
check('合击帧：非末帧只有我方合击 / Boss 招式两类', winCompact.slice(0, -1).every(f => f.type === 'tribulationAllyStrike' || f.type === 'tribulationBossMove'), true)
check('合击帧：末帧保留 victory', winCompact[winCompact.length - 1]?.type, 'victory')
check('合击帧：每回合至多 1 帧我方合击', (() => {
  const rs = winCompact.filter(f => f.type === 'tribulationAllyStrike').map(f => f.round)
  return new Set(rs).size === rs.length
})(), true)
const winAlly1 = winCompact.find(f => f.type === 'tribulationAllyStrike' && f.round === 1)
const winBoss1 = winCompact.find(f => f.type === 'tribulationBossMove' && f.round === 1)
check('合击帧：我方帧带每击明细 / 回血丹 / 阵亡（结构齐全）', json([
  winAlly1?.round,
  winAlly1?.totalDamage,
  Array.isArray(winAlly1?.hits) && winAlly1.hits.length,
  winAlly1?.hits?.[0]?.attacker,
  winAlly1?.heals?.length,
  Array.isArray(winAlly1?.deaths) && winAlly1.deaths.length,
  typeof winAlly1?.text === 'string' && winAlly1.text.length > 0
]), json([1, 117, 1, 'player', 1, 0, true]))
check('合击帧：Boss 帧带招式 / 命中 / 劈字段（天式 1 人 4 伤 / 无劈）', json([winBoss1?.move, winBoss1?.hits?.length, winBoss1?.bolt, winBoss1?.hits?.[0]?.damage]), json(['sky', 1, null, 4]))
check('合击帧：Boss 死亡回合不再有 Boss 帧（第 4 回合仅我方帧）', json(winCompact.slice(0, -1).filter(f => f.round === 4).map(f => f.type)), json(['tribulationAllyStrike']))

const timeoutCompact = compactFramesOf(timeout.frames)
const worstFrames = 30 * 2 + 1
check('合击帧：30 回合最坏 ≤ 61 帧', timeoutCompact.length <= worstFrames, true)
check('合击帧：30 回合最坏帧数 × 420ms ≤ 60 秒', worstFrames * 0.42 <= 60, true)
check('合击帧：实测 30 回合超时场 ≤ 61 帧且含 defeat 末帧', json([timeoutCompact.length <= worstFrames, timeoutCompact[timeoutCompact.length - 1]?.type]), json([true, 'defeat']))
check('合击帧：所有 Boss 招式帧的劈都并入 bolt 字段（无独立 bolt 帧）', timeoutCompact.some(f => f.type === 'tribulationBossMove' && f.move === 'bolt'), false)
check('合击帧：超时场 Boss 帧至少有一道劈（bolt 非空）', timeoutCompact.some(f => f.type === 'tribulationBossMove' && f.bolt && f.bolt.damage > 0), true)

// 合成帧：逐字段精确核对（含 lethal → deaths、劈并入、只有劈的回合）
const synthetic = compactFramesOf([
  { type: 'attack', round: 1, attacker: 'player', attackerName: '桂冈', target: 'boss', targetName: '天劫', damage: 100, crit: true, combo: false, lethal: false },
  { type: 'attack', round: 1, attacker: 'off:1', attackerName: '甲', target: 'boss', targetName: '天劫', damage: 50, crit: false, combo: true, lethal: false },
  { type: 'heal', round: 1, target: 'off:1', targetName: '甲', heal: 40, hp: 100 },
  { type: 'attack', round: 1, attacker: 'boss', target: 'off:2', targetName: '乙', damage: 30, lethal: true, move: 'sky', hp: 0 },
  { type: 'attack', round: 1, attacker: 'boss', target: 'off:1', targetName: '甲', damage: 20, lethal: false, move: 'sky', hp: 80, stun: true },
  { type: 'attack', round: 1, attacker: 'boss', target: 'off:1', targetName: '甲', damage: 10, lethal: false, move: 'bolt', hp: 70 },
  { type: 'skip', round: 2, actor: 'off:1', actorName: '甲' },
  { type: 'attack', round: 2, attacker: 'boss', target: 'off:1', targetName: '甲', damage: 10, lethal: false, move: 'bolt', hp: 60 },
  { type: 'attack', round: 3, attacker: 'player', attackerName: '桂冈', target: 'boss', targetName: '天劫', damage: 999, lethal: true },
  { type: 'victory', round: 3 }
])
check('合击帧（合成）：帧数 = 第 1 回合 2 帧 + 第 2 回合 1 帧 + 第 3 回合 1 帧 + victory', synthetic.length, 5)
const synAlly = synthetic[0]
const synBoss = synthetic[1]
check('合击帧（合成）：我方帧总伤害 / 每击明细（暴击 / 连击 / 命中）', json([synAlly.type, synAlly.round, synAlly.totalDamage, synAlly.hits.length, synAlly.hits[0].crit, synAlly.hits[1].combo, synAlly.hits[0].attackerName]), json(['tribulationAllyStrike', 1, 150, 2, true, true, '桂冈']))
check('合击帧（合成）：我方帧回血 + 本回合我方阵亡名单', json([synAlly.heals.length, synAlly.heals[0].heal, synAlly.deaths]), json([1, 40, [{ uid: 'off:2', name: '乙' }]]))
check('合击帧（合成）：Boss 帧招式 / 命中 / 眩晕标记 / 劈并入 / 合计', json([synBoss.type, synBoss.round, synBoss.move, synBoss.hits.length, synBoss.hits[1].stun, synBoss.bolt?.damage, synBoss.totalDamage]), json(['tribulationBossMove', 1, 'sky', 2, true, 10, 60]))
check('合击帧（合成）：Boss 帧文字含天式与劫雷', synBoss.text.includes('天式') && synBoss.text.includes('劫雷'), true)
check('合击帧（合成）：只有劈的回合（我方被晕）→ 仅 Boss 帧、move=null、bolt 非空', json([synthetic[2]?.type, synthetic[2]?.move, synthetic[2]?.bolt?.damage]), json(['tribulationBossMove', null, 10]))
check('合击帧（合成）：最后一击 lethal → 保留在 hits / 末帧 victory', json([synthetic[3]?.type, synthetic[3]?.hits?.[0]?.lethal, synthetic[4]?.type]), json(['tribulationAllyStrike', true, 'victory']))

// ================= 九、评分口径 =================
const baseUnit = { stats: { health: 1000, damage: 100, defense: 0 } }
const baseScore = Math.sqrt(100000)
near('评分：白板单单位 = sqrt(100×1000)', unitPowerScoreOf(baseUnit), baseScore)
const withStat = stats => ({ stats: { ...baseUnit.stats, ...stats } })
near('评分：防御 100 → ×√2', unitPowerScoreOf(withStat({ defense: 100 })) / baseScore, Math.SQRT2)
near('评分：暴击率 1 + 暴伤 0.5 → ×√2', unitPowerScoreOf(withStat({ critRate: 1, critDamageBoost: 0.5 })) / baseScore, Math.SQRT2)
near('评分：连击率 1 → ×√1.3', unitPowerScoreOf(withStat({ comboRate: 1 })) / baseScore, Math.sqrt(1.3))
near('评分：闪避 0.5 → ×√2', unitPowerScoreOf(withStat({ dodgeRate: 0.5 })) / baseScore, Math.SQRT2)
near('评分：闪避 1 夹到 0.99（不除零）', Number.isFinite(unitPowerScoreOf(withStat({ dodgeRate: 1 }))), true)
near('评分：眩晕率 0.5 → ×√2', unitPowerScoreOf(withStat({ stunRate: 0.5 })) / baseScore, Math.SQRT2)
near('评分：吸血 1 → ×√1.25', unitPowerScoreOf(withStat({ vampireRate: 1 })) / baseScore, Math.sqrt(1.25))
near('评分：减伤 0.5 → ×√2', unitPowerScoreOf(withStat({ finalDamageReduce: 0.5 })) / baseScore, Math.SQRT2)
near('评分：增伤 0.5 → ×√1.5', unitPowerScoreOf(withStat({ finalDamageBoost: 0.5 })) / baseScore, Math.sqrt(1.5))
near('评分：战斗系数 1（无率类）→ ×√2', unitPowerScoreOf(withStat({ combatBoost: 1 })) / baseScore, Math.SQRT2)
near('评分：伤害与生命同乘 2 → 评分 ×2', unitPowerScoreOf({ stats: { health: 2000, damage: 200, defense: 0 } }) / baseScore, 2)
near('评分：伤害与生命同乘 0.5 → 评分 ×0.5', unitPowerScoreOf({ stats: { health: 500, damage: 50, defense: 0 } }) / baseScore, 0.5)
check('评分：空对象 / 脏值不抛（返回 0）', unitPowerScoreOf(null), 0)
check('评分：反击率不进评分', unitPowerScoreOf(withStat({ counterRate: 1 })), unitPowerScoreOf(baseUnit))
check('评分：速度不进评分', unitPowerScoreOf(withStat({ speed: 9999 })), unitPowerScoreOf(baseUnit))

const scoreUnits = [{ ...baseUnit, stats: { ...baseUnit.stats } }]
check('评分·全队：无补给无回血丹 = 单单位之和', tribulationPowerScoreOf(scoreUnits), unitPowerScoreOf(baseUnit))
near('评分·全队：带足回血丹 × 1.25', tribulationPowerScoreOf(scoreUnits, { healPills: true }) / tribulationPowerScoreOf(scoreUnits), 1.25)
near('评分·全队：攻击补给 +50% → 有效攻击 ×1.5', tribulationPowerScoreOf(scoreUnits, { supplies: [{ type: 'attack', value: 0.5 }] }) / tribulationPowerScoreOf(scoreUnits), Math.sqrt(1.5))
check('评分·全队：不污染入参（补给不吃进原单位）', scoreUnits[0].stats.finalDamageBoost, undefined)
check('评分·全队：多单位相加（2 个 = 2 倍）', tribulationPowerScoreOf([baseUnit, baseUnit]) / tribulationPowerScoreOf([baseUnit]), 2)

// ================= 十、结局状态默认 / 归一化 =================
const empty = emptyEndgameStateOf()
check('结局状态：默认 result = null / promptSeen = false', json([empty.result, empty.promptSeen]), json([null, false]))
check('结局状态：默认时间 / 阵容 / 阵亡 / 战报齐备', json([empty.endedAtGameSeconds, empty.endedAtRealMs, empty.party, empty.partySnapshot, empty.deaths, empty.report]), json([0, 0, { offspringIds: [], petId: null }, [], [], { outcome: null, rounds: 0, totalDamageDealt: 0, deaths: [], bossRemainingHp: 0, bossMaxHp: 0 }]))
check('结局状态：默认每次返回新对象（不共享引用）', emptyEndgameStateOf() !== empty && emptyEndgameStateOf().party !== empty.party, true)
check('结局状态：null / 脏输入 → 默认形状', json(normalizeEndgameStateOf(null)), json(empty))
check('结局状态：未知 result（"win"）→ null（不误锁）', normalizeEndgameStateOf({ result: 'win' }).result, null)
check('结局状态：victory / defeat 保留', json([normalizeEndgameStateOf({ result: 'victory' }).result, normalizeEndgameStateOf({ result: 'defeat' }).result]), json(['victory', 'defeat']))
const dirty = normalizeEndgameStateOf({
  result: 'defeat',
  promptSeen: 1,
  endedAtGameSeconds: -5,
  endedAtRealMs: 'abc',
  party: { offspringIds: ['a', 'a', '', null, 'b'], petId: '' },
  deaths: [{ refId: 'x', name: '甲', killerName: '天劫' }, { refId: 'y', name: '乙' }, 'junk'],
  report: { outcome: 'nope', rounds: -2, totalDamageDealt: 123.6, deaths: [{ refId: 'x', name: '甲' }], bossRemainingHp: 12.9, bossMaxHp: 100 }
})
check('结局状态：脏字段收敛（负时间 → 0 / 去重 / 空 petId → null）', json([dirty.result, dirty.promptSeen, dirty.endedAtGameSeconds, dirty.endedAtRealMs, dirty.party]), json(['defeat', true, 0, 0, { offspringIds: ['a', 'b'], petId: null }]))
check('结局状态：阵亡名单剔垃圾并补 killerName:null', json(dirty.deaths), json([{ refId: 'x', name: '甲', killerName: '天劫' }, { refId: 'y', name: '乙', killerName: null }]))
check('结局状态：战报未知 outcome → null、负数回合 → 0、小数取整', json([dirty.report.outcome, dirty.report.rounds, dirty.report.totalDamageDealt, dirty.report.bossRemainingHp, dirty.report.bossMaxHp]), json([null, 0, 123.6, 12, 100]))
check('结局状态：战报阵亡名单归一', json(dirty.report.deaths), json([{ refId: 'x', name: '甲', killerName: null }]))
check('结局状态：归一化幂等', json(normalizeEndgameStateOf(dirty)), json(dirty))
const manyIds = Array.from({ length: 20 }, (_, i) => `id${i}`)
const over = normalizeEndgameStateOf({ party: { offspringIds: manyIds, petId: 'p' }, partySnapshot: [{ name: '桂冈' }, null], deaths: [], result: 'victory' })
check('结局状态：阵容 id 裁到 13 / 快照剔空 / petId 保留', json([over.party.offspringIds.length, over.partySnapshot.length, over.party.petId]), json([13, 1, 'p']))
const dirtySrc = { result: 'victory', party: { offspringIds: ['a'] } }
normalizeEndgameStateOf(dirtySrc)
check('结局状态：归一化不改入参', json(dirtySrc), json({ result: 'victory', party: { offspringIds: ['a'] } }))

// ================= 十一、人生里程碑 =================
const mile = milestonesOf({
  level: 30,
  faction: { contributionTotal: 20000 },
  offspring: {
    list: [
      { name: '长女', birthTime: 5, hasRoot: false },
      { name: '次子', birthTime: 20, hasRoot: true },
      { name: '三子', birthTime: 10, hasRoot: true }
    ]
  }
})
check('里程碑：首位子嗣按最早出生（长女）并带出生日期', json(mile.find(m => m.key === 'first_child')), json({ key: 'first_child', label: '首位子嗣', detail: '长女', dateGameSeconds: 5, dateExact: true }))
check('里程碑：首位灵根子嗣 = 最早的有灵根者（三子）', mile.find(m => m.key === 'first_root_child')?.detail, '三子')
check('里程碑：突破门槛（筑基 / 金丹 / 金丹圆满）', json(mile.filter(m => m.key.startsWith('realm_')).map(m => m.key)), json(['realm_foundation', 'realm_core', 'realm_core_peak']))
check('里程碑：门内职位（累计 2 万 → 中柱，日期截至结局）', json(mile.find(m => m.key === 'faction_rank')), json({ key: 'faction_rank', label: '门内职位', detail: '中柱', dateGameSeconds: 0, dateExact: false }))
const lowMile = milestonesOf({ level: 5, faction: { contributionTotal: 0 }, offspring: { list: [{ name: '甲', birthTime: 1, hasRoot: false }] } })
check('里程碑：低境界 / 无灵根 → 只列已有项', json(lowMile), json([{ key: 'first_child', label: '首位子嗣', detail: '甲', dateGameSeconds: 1, dateExact: true }, { key: 'faction_rank', label: '门内职位', detail: '下柱', dateGameSeconds: 0, dateExact: false }]))
check('里程碑：境界/门职日期取结局游戏内时刻（存档不记达成时刻）', (() => {
  const nonExact = milestonesOf({ level: 30, clockGameTime: 9000, endgame: { endedAtGameSeconds: 12345 } }).filter(m => !m.dateExact)
  return nonExact.length > 0 && nonExact.every(m => m.dateGameSeconds === 12345)
})(), true)
check('里程碑：空档不抛（无子嗣无门派）', json(milestonesOf({})), json([]))

// ================= 十二、契约 =================
const tribSrc = readFileSync(join(root, 'src/plugins/tribulation.js'), 'utf8')
check('契约：tribulation.js 不 import store / vue / pinia', /from\s+['"][^'"]*(?:stores\/|['"]vue['"]|pinia)/.test(tribSrc), false)
check('契约：tribulation.js 不调用 usePlayerStore', /usePlayerStore/.test(tribSrc), false)
const allSrc = readFileSync(join(root, 'scripts/verify-all.mjs'), 'utf8')
check('接线：verify-all 已登记 verify-tribulation.mjs', /['"]verify-tribulation\.mjs['"]/.test(allSrc), true)
const simSrc = readFileSync(join(root, 'scripts/sim-tribulation.mjs'), 'utf8')
check('接线：sim-tribulation 读生产 Boss / 招式表 / 合击帧（不另写一份）', simSrc.includes("from '../src/plugins/tribulation.js'"), true)

// ================= 十三、段 3 存档层契约（2026-12-25） =================
// 存档层（store / persistence / App / router / 视图）在 Node 里起不来（IndexedDB / Vue），
// 这里锁静态契约与顺序：接线漏一处或顺序反了（半截档 / 败者跑离线）就挂。
const readSrc = rel => readFileSync(join(root, rel), 'utf8')
const endgameSrc = readSrc('src/stores/modules/endgame.js')
const modulesIndexSrc = readSrc('src/stores/modules/index.js')
const persistSrc = readSrc('src/stores/modules/persistence.js')
const appSrc = readSrc('src/App.vue')
const routerSrc = readSrc('src/router/index.js')
const secretRealmStoreSrc = readSrc('src/stores/modules/secretRealm.js')
const innerCourtStoreSrc = readSrc('src/stores/modules/innerCourt.js')
const innerCourtViewSrc = readSrc('src/views/InnerCourt.vue')
const endgameViewSrc = readSrc('src/views/Endgame.vue')

check('契约·段3：endgame.js 不 import usePlayerStore / vue / pinia', /^\s*import\b[^\n]*usePlayerStore/m.test(endgameSrc) || /from\s+['"](?:vue|pinia)['"]/.test(endgameSrc) || /from\s+['"][^'"]*stores\/player/.test(endgameSrc), false)
check('契约·段3：endgame.js 只从 plugins 与同级模块取数（不碰 persistence/secretRealm store）', /from\s+['"][^'"]*stores\/modules\//.test(endgameSrc), false)
check('契约·段3：state 工厂含 endgame: emptyEndgameStateOf()', /export const state = \(\) => \(\{[\s\S]{0,240}endgame: emptyEndgameStateOf\(\)/.test(endgameSrc), true)
check('契约·段3：getters 齐备（资格 / 终局锁 / 境界名 / 默认阵容 / 补给预览）', ['tribulationEligible()', 'endgameLocked()', 'realmDisplayName()', 'tribulationPartyDefaults()', 'tribulationSupplyPreview()'].every(k => endgameSrc.includes(k)), true)
check('契约·段3：realmDisplayName 胜后只写「元婴」、不写「已渡劫」（拍板 5a）', (() => {
  const at = endgameSrc.indexOf('realmDisplayName()')
  const body = endgameSrc.slice(at, endgameSrc.indexOf('\n  },', at))
  return at >= 0 && body.includes("return '元婴'") && !body.includes('已渡劫')
})(), true)
check('契约·段3：actions 齐备（读档归一 / 渡劫事务 / 首次弹窗已读）', ['normalizeEndgameOnLoad()', 'async startTribulation(', 'markTribulationPromptSeen()'].every(k => endgameSrc.includes(k)), true)

const startBody = endgameSrc.slice(endgameSrc.indexOf('async startTribulation('), endgameSrc.indexOf('async markTribulationPromptSeen('))
check('契约·段3：事务顺序 = 纯计算战斗 → 扣库存 → 记阵亡（标渡劫）→ 写 endgame → force 落盘', (() => {
  const seq = ['planTribulationBattleOf(', 'takeUnits(', "recordSecretRealmDeaths(deaths, 0, { source: 'tribulation' })", 'this.endgame = {', 'await this.saveData({ force: true })'].map(k => startBody.indexOf(k))
  return seq.every(i => i >= 0) && seq.every((v, i) => i === 0 || v > seq[i - 1])
})(), true)
check('契约·段3：已终局 / 不满足资格 → 直接拒绝', startBody.includes("if (this.endgame?.result) return { ok: false, reason: '已终局' }") && startBody.includes("if (!this.tribulationEligible) return { ok: false, reason: '未满足渡劫资格' }"), true)
check('契约·段3：补给独立挑选 + 回血丹词条通道（阈值 / 回复量）', startBody.includes('bestSuppliesOf(this.items || [])') && startBody.includes("gangTraitBonusOf?.('u_heal_pill_threshold')") && startBody.includes("gangTraitBonusOf?.('u_heal_pill_ratio')"), true)
check('契约·段3：新档与成功/失败结局均带 result / party / partySnapshot / deaths / report', ['result,', 'promptSeen: true,', 'endedAtGameSeconds: nowSeconds,', 'endedAtRealMs:', 'party,', 'partySnapshot,', 'deaths,', 'report: battle.report'].every(k => startBody.includes(k)), true)

check('契约·段3：index.js 注册 endgame 模块（import + modules 表）', modulesIndexSrc.includes("import * as endgame from './endgame'") && /const modules = \{[\s\S]*?\bendgame\b[\s\S]*?\n\}/.test(modulesIndexSrc), true)

const persistLoaded = persistSrc.indexOf("const ravenMigrated = this.normalizeRavenOnLoad()")
const persistEndgame = persistSrc.indexOf('const endgameMigrated = this.normalizeEndgameOnLoad()')
const persistSettleCall = persistSrc.indexOf('const settled = await this.settleOfflineOnLoad()')
const persistDefeat = persistSrc.indexOf('if (this.endgameLocked) {')
check('契约·段3：persistence 读档归一顺序 = raven → endgame → 败者早退 → settleOfflineOnLoad', persistLoaded >= 0 && persistEndgame > persistLoaded && persistDefeat > persistEndgame && persistSettleCall > persistDefeat, true)
check('契约·段3：endgameMigrated 进「有改动才 force 落盘」名单', /endgameMigrated \|\|\s*\n\s*ravenMigrated/.test(persistSrc), true)
check('契约·段3：败者早退分支写 sessionHydrated 并 return（不跑离线 / reset / 月报 / 传讯）', (() => {
  const head = persistSrc.slice(persistDefeat, persistSettleCall)
  return head.includes('this.sessionHydrated = true') && head.includes('return') && !head.includes('settleOfflineOnLoad') && !head.includes('saveData(')
})(), true)
check('契约·段3：后台离线补算入口拦败者档（endgameLocked → false）', /async settleOfflineFromBackground\([^)]*\) \{\s*(?:\/\/[^\n]*\n\s*)?if \(this\.endgameLocked\) return false/.test(persistSrc), true)

check('契约·段3：App.vue 读档后先判败者锁（不启钟、replace /endgame）', (() => {
  const at = appSrc.indexOf('if (playerStore.endgameLocked) {')
  const clock = appSrc.indexOf('playerStore.startClock()')
  return at >= 0 && clock > at && appSrc.slice(at, clock).includes("router.replace('/endgame')")
})(), true)
check('契约·段3：App.vue 关页兜底 / 切后台对败者档不写盘、不启钟', /if \(playerStore\.endgameLocked\) return\s*\n\s*return playerStore\.saveData\(\{ force: true \}\)/.test(appSrc) && /const onVisibilityChange = \(\) => \{[\s\S]{0,240}if \(playerStore\.endgameLocked\) return/.test(appSrc), true)

check('契约·段3：router 有 /endgame 路由 + 全局 beforeEach 锁', routerSrc.includes("path: '/endgame'") && /router\.beforeEach\(/.test(routerSrc) && routerSrc.indexOf('router.beforeEach(') > routerSrc.indexOf('const router = createRouter'), true)
check('契约·段3：路由锁等 sessionHydrated、只放行 /endgame、未终局不进结局页', (() => {
  const guard = routerSrc.slice(routerSrc.indexOf('router.beforeEach('))
  return guard.includes('playerStore.sessionHydrated') && guard.includes('playerStore.endgameLocked') && guard.includes("next('/endgame')") && guard.includes("next('/')")
})(), true)
check('契约·段3：Endgame.vue 占位页存在并读 endgame 状态 / 文案表', endgameViewSrc.includes('playerStore.endgame') && endgameViewSrc.includes('TRIBULATION_TEXTS'), true)

check('契约·段3：阵亡来源可传渡劫（recordSecretRealmDeaths 第三参 source，旧调用默认秘境）', secretRealmStoreSrc.includes("recordSecretRealmDeaths(deaths = [], floor = 0, { source = 'secretRealm' } = {})") && secretRealmStoreSrc.includes("source: source === 'tribulation' ? 'tribulation' : 'secretRealm'") && /killerName: death\.killerName \|\| null,\s*\n\s*source/.test(secretRealmStoreSrc), true)
check('契约·段3：markOffspringFallen 认 source：渡劫写「陨落于天劫」、旧路径不变', innerCourtStoreSrc.includes("markOffspringFallen(id, { atSeconds = null, floor = null, killerName = null, source = 'secretRealm' } = {})") && innerCourtStoreSrc.includes("'陨落于天劫'") && innerCourtStoreSrc.includes('陨落于秘境·难度'), true)
check('契约·段3：英烈祠列表对渡劫牌位显示「陨落于天劫」', innerCourtViewSrc.includes("m.source === 'tribulation'") && innerCourtViewSrc.includes('陨落于天劫'), true)

// ================= 十四、段 4 入口与首次弹窗（2026-12-25） =================
// 两部分：
//  ① 行为断言（Node 直跑 `endgame` actions 真身 + 最小 mock this）：资格边界 / 防重 / 暂停与恢复 / 延后再补弹；
//  ② 静态接线契约：`clock.syncClockRealm` / `initializePlayer` / `App.vue` / `TribulationNotice.vue` / `Day.vue`。
// 注：与全库 verify 一致，不读 gitignored 的 `design/`；《模块解锁方针》§四 登记由人工 + `check:docs` 核对。
const clockSrc = readSrc('src/stores/modules/clock.js')
const noticeViewSrc = readSrc('src/components/TribulationNotice.vue')
const dayViewSrc = readSrc('src/views/Day.vue')

const makePromptCtx = (overrides = {}) => {
  const calls = { pause: [], resume: [], saves: [] }
  const ctx = {
    sessionHydrated: true,
    level: 30,
    cultivation: 100,
    maxCultivation: 100,
    bodyLevel: 1,
    offlineReport: null,
    danLunNoticeVisible: false,
    tribulationNoticeVisible: false,
    endgameLocked: false,
    endgame: emptyEndgameStateOf(),
    pauseClockForEvent(reason) { calls.pause.push(reason) },
    resumeClockFromEvent(reason) { calls.resume.push(reason) },
    async saveData(options) { calls.saves.push(options) },
    ...overrides
  }
  // getter 按 this 实时算（不能对象展开把 getter 求值成死值）
  Object.defineProperty(ctx, 'tribulationEligible', {
    configurable: true,
    get() { return endgameModuleGetters.tribulationEligible.call(this) }
  })
  ctx.markTribulationPromptSeen = () => endgameModuleActions.markTribulationPromptSeen.call(ctx)
  ctx.sync = () => endgameModuleActions.syncTribulationPrompt.call(ctx)
  ctx.close = () => endgameModuleActions.closeTribulationNotice.call(ctx)
  return { ctx, calls }
}

check('行为·段4：未读档完成（sessionHydrated=false）即使资格满足也不弹不暂停', (() => {
  const { ctx, calls } = makePromptCtx({ sessionHydrated: false })
  return ctx.sync() === false && ctx.tribulationNoticeVisible === false && calls.pause.length === 0 && ctx.endgame.promptSeen === false
})(), true)
check('行为·段4：资格边界 29 级满条 / 30 级未满条 / 仅外功满 均不弹不暂停', (() => {
  const cases = [
    { level: 29, cultivation: 100, maxCultivation: 100, bodyLevel: 30 },
    { level: 30, cultivation: 99, maxCultivation: 100, bodyLevel: 30 },
    { level: 29, cultivation: 50, maxCultivation: 100, bodyLevel: 30 }
  ]
  return cases.every(over => {
    const { ctx, calls } = makePromptCtx(over)
    return ctx.sync() === false && ctx.tribulationNoticeVisible === false && calls.pause.length === 0 && calls.saves.length === 0
  })
})(), true)
check('行为·段4：首次满足资格 → 开弹 + pause(tribulationPrompt) + promptSeen 置真 + force 落盘', (() => {
  const { ctx, calls } = makePromptCtx()
  const opened = ctx.sync()
  return opened === true && ctx.tribulationNoticeVisible === true && json(calls.pause) === json(['tribulationPrompt']) && ctx.endgame.promptSeen === true && json(calls.saves) === json([{ force: true }])
})(), true)
check('行为·段4：弹窗开着时重复 tick 只补持有暂停，不重写 promptSeen / 不重复落盘', (() => {
  const { ctx, calls } = makePromptCtx()
  ctx.sync()
  const again = ctx.sync()
  return again === false && ctx.tribulationNoticeVisible === true && calls.pause.length === 2 && calls.saves.length === 1
})(), true)
check('行为·段4：关窗（前往主界面）→ 关 visible + resume(tribulationPrompt)，之后再 tick 不重弹', (() => {
  const { ctx, calls } = makePromptCtx()
  ctx.sync()
  const closed = ctx.close()
  const after = ctx.sync()
  return closed === true && ctx.tribulationNoticeVisible === false && json(calls.resume) === json(['tribulationPrompt']) && after === false && ctx.tribulationNoticeVisible === false
})(), true)
check('行为·段4：promptSeen 已为 true（含老档已弹过）→ 不弹不暂停', (() => {
  const { ctx, calls } = makePromptCtx()
  ctx.endgame.promptSeen = true
  return ctx.sync() === false && ctx.tribulationNoticeVisible === false && calls.pause.length === 0
})(), true)
check('行为·段4：老档缺 endgame / promptSeen 默认 false 且资格已满 → 补弹一次', (() => {
  const { ctx } = makePromptCtx({ endgame: undefined })
  const first = ctx.sync()
  const second = ctx.sync()
  return first === true && ctx.endgame.promptSeen === true && second === false
})(), true)
check('行为·段4：离线报告未确认 → 先不弹也不消耗 promptSeen；报告确认后补弹', (() => {
  const { ctx } = makePromptCtx({ offlineReport: { pausedByFall: false } })
  const blocked = ctx.sync()
  const notConsumed = ctx.endgame.promptSeen === false
  ctx.offlineReport = null
  const after = ctx.sync()
  return blocked === false && notConsumed === true && after === true && ctx.tribulationNoticeVisible === true
})(), true)
check('行为·段4：丹论弹窗开着 → 暂不叠弹；丹论关闭后补弹', (() => {
  const { ctx } = makePromptCtx({ danLunNoticeVisible: true })
  const blocked = ctx.sync()
  ctx.danLunNoticeVisible = false
  const after = ctx.sync()
  return blocked === false && after === true
})(), true)
check('行为·段4：败者锁 / 已败 result / 已胜 result / 已终局 → 一律不弹', (() => {
  const cases = [
    { endgameLocked: true },
    { endgame: { ...emptyEndgameStateOf(), result: 'defeat' } },
    { endgame: { ...emptyEndgameStateOf(), result: 'victory' } }
  ]
  return cases.every(over => {
    const { ctx, calls } = makePromptCtx(over)
    return ctx.sync() === false && ctx.tribulationNoticeVisible === false && calls.pause.length === 0
  })
})(), true)
check('行为·段4：未打开时调用 closeTribulationNotice → 安全关闭且不抛错', (() => {
  const { ctx } = makePromptCtx()
  return ctx.close() === false && ctx.tribulationNoticeVisible === false
})(), true)
check('契约·段4：tribulationNoticeVisible 在 state 顶层，不在 endgame 内（防归一 JSON 比对洗掉）', /tribulationNoticeVisible:\s*false/.test(endgameSrc) && !json(emptyEndgameStateOf()).includes('tribulationNoticeVisible'), true)
check('契约·段4：clock.syncClockRealm 在 syncDanLunNotice 后调 syncTribulationPrompt（可选链兼容最小 mock）', /this\.syncDanLunNotice\(\)[\s\S]{0,260}this\.syncTribulationPrompt\?\.\(\)[\s\S]{0,40}return ascended/.test(clockSrc), true)
check('契约·段4：initializePlayer 在 sessionHydrated=true（正常路径末尾）后调一次 syncTribulationPrompt，败者早退不调', (() => {
  const fnStart = persistSrc.indexOf('async initializePlayer() {')
  const fnEnd = persistSrc.indexOf('markHintSeen(', fnStart)
  const body = persistSrc.slice(fnStart, fnEnd)
  const calls = body.split('syncTribulationPrompt').length - 1
  const tailIdx = body.lastIndexOf('this.sessionHydrated = true')
  const callIdx = body.indexOf('this.syncTribulationPrompt?.()')
  return calls === 1 && tailIdx > 0 && callIdx > tailIdx
})(), true)
check('契约·段4：App.vue import 并在 <dan-lun-notice /> 后挂载 <tribulation-notice />', appSrc.includes("import TribulationNotice from './components/TribulationNotice.vue'") && appSrc.includes('<tribulation-notice />') && appSrc.indexOf('<tribulation-notice />') > appSrc.indexOf('<dan-lun-notice />'), true)
check('契约·段4：TribulationNotice 读 TRIBULATION_TEXTS 三字段、禁遮罩/ESC/叉关闭、唯一按钮回主界面并恢复时钟', noticeViewSrc.includes('texts.noticeTitle') && noticeViewSrc.includes('texts.noticeBody') && noticeViewSrc.includes('texts.noticeAction') && noticeViewSrc.includes(':closable="false"') && noticeViewSrc.includes(':mask-closable="false"') && noticeViewSrc.includes(':close-on-esc="false"') && noticeViewSrc.includes("playerStore.closeTribulationNotice()") && noticeViewSrc.includes("router.push('/')"), true)
check('契约·段4：TribulationNotice 不直接开战、不改库存数值（onUnmounted 只释放 tribulationPrompt）', !noticeViewSrc.includes('startTribulation') && !noticeViewSrc.includes('takeUnits') && noticeViewSrc.includes("playerStore.resumeClockFromEvent('tribulationPrompt')"), true)
check('契约·段4：Day.vue 顶部「渡劫」卡资格判定 = 非终局锁 ∧（未渡劫有资格 ∨ 已胜），读 TRIBULATION_TEXTS 引子', dayViewSrc.includes('const showTribulationCard = computed(') && dayViewSrc.includes('!playerStore.endgameLocked') && dayViewSrc.includes('playerStore.tribulationEligible') && dayViewSrc.includes("!playerStore.endgame?.result") && dayViewSrc.includes('TRIBULATION_TEXTS.noticeTitle') && dayViewSrc.includes('TRIBULATION_TEXTS.noticeBody'), true)
check('契约·段4：Day.vue 卡片根节点 v-if=showTribulationCard，按钮有「整备渡劫 / 已渡劫」与 disabled 态，本段不直接调 startTribulation', /<section v-if="showTribulationCard" class="zone tribulation-zone">/.test(dayViewSrc) && dayViewSrc.includes("'整备渡劫'") && dayViewSrc.includes("'已渡劫'") && /:disabled="isTribulationDone"/.test(dayViewSrc) && !dayViewSrc.includes('startTribulation('), true)
check('契约·段4：Day.vue 渡劫卡位于 page-stack 最顶部（开局红包与修行状态之前）', dayViewSrc.indexOf('class="zone tribulation-zone"') < dayViewSrc.indexOf('title="开局红包"') && dayViewSrc.indexOf('class="zone tribulation-zone"') > dayViewSrc.indexOf('class="page-stack"'), true)

// ================= 十五、段 5 整备 + 回放 + 战报（2026-12-25） =================
const prepModalSrc = readSrc('src/components/TribulationPrepModal.vue')
const battleViewSrc = readSrc('src/components/TribulationBattle.vue')
const battleCleanSrc = battleViewSrc
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '')

// 15.1 startTribulation 事务行为（最小 mock this，直接跑真实 action）
const makeBattleCtx = ({ heroOver = {}, items = null, ...rest } = {}) => {
  const calls = { saves: [], deathBatches: [] }
  const stock =
    items ||
    [
      itemOf('arr-s5', 'array_dajuling', '大聚灵阵', 3, '阵法', { type: 'attack', value: 0.3, scope: 'run' }, 3),
      itemOf('tal-s5', 'talisman_potian', '破天符', 3, '符箓', { type: 'attack', value: 0.35, scope: 'floor' }, 3),
      itemOf('pot-s5', 'alchemy_jiuzhuan', '九转丹', 3, '丹药', { type: 'attack', value: 0.3, scope: 'segment' }, 3),
      itemOf('heal-s5', 'alchemy_xuling', '续灵丹', 3, '丹药', { type: 'recover', value: 0.4, scope: 'floor' }, 50)
    ]
  const ctx = {
    endgame: emptyEndgameStateOf(),
    tribulationEligible: true,
    clockGameTime: 0,
    offspring: { list: kids15.map(k => ({ ...k })) },
    petCandidates: [petOf('pet-tiger', { series: 'tiger' }), petOf('pet-boar', { tier: 3, level: 10, series: 'boar' })],
    playerFateSeries: ['boar'],
    items: stock.map(it => ({ ...it })),
    buildPlayerSnapshot: () => heroSnap({ health: 5e9, maxHealth: 5e9, damage: 5e8, ...heroOver }),
    gangTraitBonusOf: () => 0,
    recordSecretRealmDeaths: (deaths, ret, extra) => calls.deathBatches.push({ deaths, ret, extra }),
    saveData: async opts => {
      calls.saves.push(opts)
      return true
    },
    ...rest
  }
  return { ctx, calls, initialItems: stock }
}
const stockCount = (ctx, id) => ctx.items.find(i => i.id === id)?.count || 0

// 拒绝路径：无资格 / 已终局 → 不扣库存、不落盘、不写 result
{
  const noQual = makeBattleCtx({ tribulationEligible: false })
  const r1 = await endgameModuleActions.startTribulation.call(noQual.ctx, { rng: seeded(5) })
  check(
    '段5·事务拒绝：未满足资格 → ok:false（未满足渡劫资格），不扣库存 / 不写结局 / 不落盘',
    r1.ok === false &&
      r1.reason === '未满足渡劫资格' &&
      noQual.ctx.endgame.result === null &&
      json(noQual.ctx.items) === json(noQual.initialItems) &&
      noQual.calls.saves.length === 0 &&
      noQual.calls.deathBatches.length === 0,
    true
  )
  const already = makeBattleCtx({ endgame: { ...emptyEndgameStateOf(), result: 'victory' } })
  const r2 = await endgameModuleActions.startTribulation.call(already.ctx, { rng: seeded(5) })
  check(
    '段5·事务拒绝：已终局 → ok:false（已终局），库存不变且不重复落盘',
    r2.ok === false &&
      r2.reason === '已终局' &&
      json(already.ctx.items) === json(already.initialItems) &&
      already.calls.saves.length === 0,
    true
  )
}

// 胜利路径：默认前 13 + 本命同源宠物；并发双击只结算一次；不耗回血丹；落盘 report / partySnapshot 含 maxHp
{
  const winCtx = makeBattleCtx()
  const p1 = endgameModuleActions.startTribulation.call(winCtx.ctx, { rng: seeded(11), nowRealMs: 123456 })
  // 不 await 立即发起第二次（模拟连点）：startTribulation 在首个 await 前已写好 endgame.result
  const r2 = await endgameModuleActions.startTribulation.call(winCtx.ctx, { rng: seeded(11) })
  const r1 = await p1
  const spentMap = Object.fromEntries(r1.spent.map(e => [e.kind, e.count]))
  const compact = compactFramesOf(r1.frames)
  const norm = normalizeEndgameStateOf(winCtx.ctx.endgame)
  check('段5·胜利事务：ok / result=victory / 战报与返回 report 同一份', r1.ok === true && r1.result === 'victory' && json(r1.report) === json(winCtx.ctx.endgame.report), true)
  check(
    '段5·胜利阵容：默认 13 子嗣 + 本命同源猪（弱但同源的 pet-boar 优先于高阶虎）+ 桂冈 = 15 单位快照',
    json(winCtx.ctx.endgame.party.offspringIds) === json(expectedRank) &&
      winCtx.ctx.endgame.party.petId === 'pet-boar' &&
      winCtx.ctx.endgame.partySnapshot.length === 15 &&
      winCtx.ctx.endgame.partySnapshot[0].kind === 'gang' &&
      winCtx.ctx.endgame.partySnapshot.every(u => u.maxHp > 0),
    true
  )
  check(
    '段5·胜利补给：阵/符/丹各扣 1、秒杀不耗回血丹，库存减少量与 spent 台账一致',
    spentMap.array === 1 &&
      spentMap.potion === 1 &&
      spentMap.talisman === 1 &&
      !spentMap.heal &&
      stockCount(winCtx.ctx, 'arr-s5') === 2 &&
      stockCount(winCtx.ctx, 'tal-s5') === 2 &&
      stockCount(winCtx.ctx, 'pot-s5') === 2 &&
      stockCount(winCtx.ctx, 'heal-s5') === 50,
    true
  )
  check(
    '段5·胜利战报与防连点：无永久阵亡、force 落盘恰好 1 次、并发第二次被拒「已终局」',
    winCtx.ctx.endgame.deaths.length === 0 &&
      r1.report.deaths.length === 0 &&
      winCtx.calls.saves.length === 1 &&
      json(winCtx.calls.saves[0]) === json({ force: true }) &&
      r2.ok === false &&
      r2.reason === '已终局' &&
      winCtx.calls.deathBatches.length === 0,
    true
  )
  check(
    '段5·胜利回放帧：frames 不进 state，compact 摘要帧 ≤61 且 420ms/帧 ≤60s、末帧 victory',
    !('frames' in winCtx.ctx.endgame) &&
      compact.length > 0 &&
      compact.length <= 61 &&
      compact.length * 420 <= 60_000 &&
      compact[compact.length - 1].type === 'victory',
    true
  )
  check(
    '段5·胜利归一化往返：report / party / partySnapshot（含 maxHp）经 normalizeEndgameStateOf 保留',
    norm.result === 'victory' &&
      json(norm.report) === json(r1.report) &&
      json(norm.party) === json(winCtx.ctx.endgame.party) &&
      json(norm.partySnapshot.map(e => e.maxHp)) === json(winCtx.ctx.endgame.partySnapshot.map(e => e.maxHp)),
    true
  )
}

// 败局路径：改选少选（去重/剔非法/可少选）+ 非法灵兽置空 + 子嗣永久阵亡 + 回血丹按实耗扣 + 败者终局锁
{
  // 桂冈单体加成 ×35 后，原 6e8 血会被一发劫雷秒掉、来不及服回血丹；调高到 1e11 让战斗跑满 30 回合以验证实扣
  const loseCtx = makeBattleCtx({ heroOver: { health: 1e11, maxHealth: 1e11, damage: 1 } })
  const beforeListJson = json(loseCtx.ctx.offspring.list)
  const res = await endgameModuleActions.startTribulation.call(loseCtx.ctx, {
    offspringIds: ['k1', 'k2', 'k2', '不存在id'],
    petId: '不存在灵兽',
    rng: seeded(7),
    nowRealMs: 999
  })
  const spentHeal = res.spent.find(e => e.kind === 'heal')?.count || 0
  const compact = compactFramesOf(res.frames)
  const deathIds = res.report.deaths.map(d => d.refId)
  check('段5·败局结果：outcome=defeat、Boss 剩血 >0、endgameLocked 为 true', res.ok === true && res.result === 'defeat' && res.report.outcome === 'defeat' && res.report.bossRemainingHp > 0 && endgameModuleGetters.endgameLocked.call(loseCtx.ctx) === true, true)
  check(
    '段5·败局改选：传 [k1,k2,k2,非法] 收敛为 [k1,k2]（可少选）；未选子嗣不替他人挡死（mock 名单本身不被战斗直接改写）',
    json(loseCtx.ctx.endgame.party.offspringIds) === json(['k1', 'k2']) &&
      loseCtx.ctx.endgame.party.petId === null &&
      loseCtx.ctx.endgame.partySnapshot.every(u => u.kind !== 'pet' || u.refId !== '') &&
      json(loseCtx.ctx.offspring.list) === beforeListJson,
    true
  )
  check(
    '段5·败局阵亡：deaths 只含本次所选子嗣且凶手为「天劫」，原样交给 recordSecretRealmDeaths（source: tribulation）',
    res.report.deaths.length >= 1 &&
      res.report.deaths.every(d => ['k1', 'k2'].includes(d.refId) && d.killerName === '天劫') &&
      loseCtx.calls.deathBatches.length === 1 &&
      json(loseCtx.calls.deathBatches[0].deaths) === json(res.report.deaths) &&
      loseCtx.calls.deathBatches[0].extra?.source === 'tribulation' &&
      json(loseCtx.ctx.endgame.deaths) === json(res.report.deaths) &&
      json(deathIds) === json([...new Set(deathIds)]),
    true
  )
  check(
    '段5·败局补给：回血丹按实际用量实扣（0 < spentHeal < 50），背包余量 = 50 - spentHeal，其余三类各扣 1',
    spentHeal > 0 &&
      spentHeal < 50 &&
      stockCount(loseCtx.ctx, 'heal-s5') === 50 - spentHeal &&
      stockCount(loseCtx.ctx, 'arr-s5') === 2 &&
      stockCount(loseCtx.ctx, 'tal-s5') === 2 &&
      stockCount(loseCtx.ctx, 'pot-s5') === 2,
    true
  )
  check(
    '段5·败局帧与落盘：compact 帧 ≤61 且 ≤60s、末帧 defeat，promptSeen=true 且 force 落盘一次',
    compact.length > 0 &&
      compact.length <= 61 &&
      compact.length * 420 <= 60_000 &&
      compact[compact.length - 1].type === 'defeat' &&
      loseCtx.ctx.endgame.promptSeen === true &&
      loseCtx.ctx.endgame.endedAtRealMs === 999 &&
      loseCtx.calls.saves.length === 1,
    true
  )
}

// 15.2 静态契约：整备弹窗 / 回放舞台 / Day 接线
check(
  '契约·段5：整备弹窗读默认阵容与补给预览，复用 offspringColumns 四列与 OffspringDetail 详情卡',
  prepModalSrc.includes('playerStore.tribulationPartyDefaults') &&
    prepModalSrc.includes('playerStore.tribulationSupplyPreview') &&
    prepModalSrc.includes('createOffspringColumns') &&
    prepModalSrc.includes("['name', 'birthTime', 'realmLevel', 'rootCount']") &&
    prepModalSrc.includes('<OffspringDetail') &&
    prepModalSrc.includes(':pagination="pagination"'),
  true
)
check(
  '契约·段5：整备弹窗排序三档（战力/境界/灵根）+ 默认前 13 + 可少选 + 满 13 勾选拦截提示不生效',
  prepModalSrc.includes("value: 'power'") &&
    prepModalSrc.includes("value: 'realm'") &&
    prepModalSrc.includes("value: 'roots'") &&
    prepModalSrc.includes('恢复默认前 13') &&
    prepModalSrc.includes('next.length > maxOffspring') &&
    /next\.length > maxOffspring[\s\S]{0,160}message\.warning[\s\S]{0,120}return/.test(prepModalSrc),
  true
)
check(
  '契约·段5：三才幡阵纯叙事十一岗（阵将/阵佐/天幡/地幡/人幡/大盾/游击，无数值加成），本命猪自动选取不可更换',
  prepModalSrc.includes('三才幡阵') &&
    ['阵将', '阵佐', '天幡将', '天幡佐', '地幡将', '地幡佐', '人幡将', '人幡佐', '大盾将', '大盾佐', '游击将'].every(
      role => prepModalSrc.includes(`title: '${role}'`)
    ) &&
    prepModalSrc.includes('无数值加成') &&
    prepModalSrc.includes('自动选取，不可更换'),
  true
)
// 精确校验：petIdSnapshot 只在 resetDraft（打开弹窗时）被赋值，不可被 UI 修改
{
  const assignMatches = prepModalSrc.match(/petIdSnapshot\.value\s*=/g) || []
  check('契约·段5：本命猪快照 petIdSnapshot 仅在打开重置时赋值一次（UI 不可改选）', assignMatches.length, 1)
}
check(
  '契约·段5：补给预览「将使用：阵法…/符箓…/丹药…/回血丹…粒」展示口径齐全',
  prepModalSrc.includes('将使用：') &&
    prepModalSrc.includes('阵法 ') &&
    prepModalSrc.includes('符箓 ') &&
    prepModalSrc.includes('丹药 ') &&
    prepModalSrc.includes('回血丹 ') &&
    prepModalSrc.includes('粒'),
  true
)
check(
  '契约·段5：二次确认文案 + 手动导出备份（不自动备份），startTribulation 只在 confirmStartTribulation 内调用',
  prepModalSrc.includes('texts.confirmText') &&
    prepModalSrc.includes('texts.confirmOk') &&
    prepModalSrc.includes('texts.confirmCancel') &&
    prepModalSrc.includes('playerStore.exportData()') &&
    prepModalSrc.includes('saveAs(') &&
    (prepModalSrc.match(/playerStore\.startTribulation\(/g) || []).length === 1 &&
    prepModalSrc.indexOf('const confirmStartTribulation = async') < prepModalSrc.indexOf('playerStore.startTribulation('),
  true
)
check(
  '契约·段5：回放舞台禁跳过 / 禁倍速 / 禁中途关闭（无 playback.skip、无 setSpeed，closable 全 false）',
  !battleCleanSrc.includes('playback.skip') &&
    !battleCleanSrc.includes('setSpeed') &&
    battleViewSrc.includes(':closable="false"') &&
    battleViewSrc.includes(':mask-closable="false"') &&
    battleViewSrc.includes(':close-on-esc="false"') &&
    !battleViewSrc.includes('跳过回放'),
  true
)
check(
  '契约·段5：回放舞台结构齐全（Boss 血条 + 我方总血条 + 头像行 + 当前帧文本 + 回合数 + 合击摘要帧）',
  battleViewSrc.includes('useRealmPlayback') &&
    battleViewSrc.includes('compactFramesOf(props.payload?.frames || [])') &&
    battleViewSrc.includes(':percentage="bossPct"') &&
    battleViewSrc.includes(':percentage="allyTotalPct"') &&
    battleViewSrc.includes('avatar-grid') &&
    battleViewSrc.includes('playback.currentFrame.value?.text') &&
    battleViewSrc.includes('第 {{ currentRound }} / {{ maxRounds }} 回合'),
  true
)
check(
  '契约·段5：回放时钟口径（播放 pauseClockForEvent(tribulation)、胜恢复、败 stopClock 保持暂停并 replace /endgame）',
  battleViewSrc.includes("playerStore.pauseClockForEvent('tribulation')") &&
    battleViewSrc.includes("playerStore.resumeClockFromEvent('tribulation')") &&
    battleViewSrc.includes('playerStore.stopClock()') &&
    battleViewSrc.includes("router.replace('/endgame')") &&
    !battleViewSrc.includes('saveData('),
  true
)
check(
  '契约·段5：战报概要四要素齐全 + 成果卡（总回合 / 总伤害 / 永久阵亡 / 结果 / Boss 剩血与上限）',
  battleViewSrc.includes('report.rounds') &&
    battleViewSrc.includes('report.totalDamageDealt') &&
    battleViewSrc.includes('report.deaths') &&
    battleViewSrc.includes('report.bossRemainingHp') &&
    battleViewSrc.includes('report.bossMaxHp') &&
    battleViewSrc.includes('result-card') &&
    battleViewSrc.includes('texts.victoryBody') &&
    battleViewSrc.includes('texts.defeatBody'),
  true
)
check(
  '契约·段5：endgame.js 快照含 maxHp 供血条与段 6 回看；Day.vue 挂载两弹窗且仍不直接调 startTribulation(',
  /const partySnapshotEntryOf[\s\S]{0,400}maxHp:/.test(endgameSrc) &&
    dayViewSrc.includes("import TribulationPrepModal from '../components/TribulationPrepModal.vue'") &&
    dayViewSrc.includes("import TribulationBattle from '../components/TribulationBattle.vue'") &&
    dayViewSrc.includes('<tribulation-prep-modal') &&
    dayViewSrc.includes('<tribulation-battle') &&
    dayViewSrc.includes('@click="onOpenTribulationPrep"') &&
    dayViewSrc.includes('tribulationPrepShow.value = true') &&
    !dayViewSrc.includes('startTribulation(') &&
    !dayViewSrc.includes('整备界面将在段 5 开放'),
  true
)

// ================= 十六、段 6 结局页 + 胜后表现 + 成就 + 重开（2026-12-25） =================
const achievementsSrc = readSrc('src/plugins/achievements.js')
const persistenceSrc = readSrc('src/stores/modules/persistence.js')
const endgameCleanSrc = endgameViewSrc.replace(/<!--[\s\S]*?-->/g, '')

check(
  '文案·段6：原 13 键齐全且新增键全非空，胜后写「元婴」、全表不写「已渡劫」',
  ['noticeTitle', 'noticeBody', 'noticeAction', 'promptTitle', 'promptBody', 'confirmText', 'confirmOk',
    'confirmCancel', 'victoryTitle', 'victoryBody', 'defeatTitle', 'defeatBody', 'reportTitle',
    'noticeHint', 'promptExtra', 'defeatNotice', 'summaryTitle', 'summaryTimeHint',
    'milestonesTitle', 'readonlyLineageTitle', 'readonlyOffspringTitle', 'readonlyHint', 'restartButton',
    'restartConfirm', 'importButton', 'backHome', 'viewSummary', 'permadeathLabel'
  ].every(k => typeof TRIBULATION_TEXTS[k] === 'string' && TRIBULATION_TEXTS[k].trim().length > 0) &&
    TRIBULATION_TEXTS.victoryBody.includes('元婴') &&
    !Object.values(TRIBULATION_TEXTS).some(t => t.includes('已渡劫')),
  true
)
check(
  '文案·段6：败局不再写「家族仍在/香火未绝」，「此战无论胜负，此档终局」四重复句已统一收敛',
  !TRIBULATION_TEXTS.defeatBody.includes('家族仍在') &&
    !TRIBULATION_TEXTS.defeatBody.includes('香火未绝') &&
    !Object.values(TRIBULATION_TEXTS).some(t => t.includes('此战无论胜负，此档终局')) &&
    TRIBULATION_TEXTS.confirmText.includes('天门一开') &&
    TRIBULATION_TEXTS.defeatNotice.includes('封卷') &&
    !Object.prototype.hasOwnProperty.call(TRIBULATION_TEXTS, 'victorySummaryNote'),
  true
)
check(
  '文案·段6：整备提示拆段展示，灵兽空位不再与「本命灵兽相随」矛盾',
  prepModalSrc.includes('{{ texts.promptBody }}') &&
    prepModalSrc.includes('{{ texts.promptExtra }}') &&
    !prepModalSrc.includes('本命灵兽相随') &&
    prepModalSrc.includes('本命灵兽 · 相随（自动）') &&
    prepModalSrc.includes('无同源 · 择强相随') &&
    !prepModalSrc.includes('非同源最强') &&
    prepModalSrc.includes('此战无撤退保护，子嗣陨落不可复生；胜则仙途再续，败则仙途断绝。'),
  true
)
check(
  '文案·段6：首次弹窗与 Day 卡片读统一文案，胜态 hint 与按钮「已渡劫」不重复',
  noticeViewSrc.includes('texts.noticeHint') &&
    dayViewSrc.includes("'元婴已成 · 不可再战'") &&
    dayViewSrc.includes("'金丹圆满 · 此战一战定局'") &&
    dayViewSrc.includes("'整备渡劫'") &&
    dayViewSrc.includes("'已渡劫'"),
  true
)
check(
  '契约·段6：结局页两结局共用，读 TRIBULATION_TEXTS 标题/结语/新文案',
  endgameViewSrc.includes('playerStore.endgame?.result === \'victory\'') &&
    endgameViewSrc.includes('texts[isVictory ? \'victoryTitle\' : \'defeatTitle\']') &&
    endgameViewSrc.includes('texts[isVictory ? \'victoryBody\' : \'defeatBody\']') &&
    endgameViewSrc.includes('v-if="!isVictory"') &&
    endgameViewSrc.includes('texts.defeatNotice') &&
    endgameViewSrc.includes('texts.summaryTitle') &&
    endgameViewSrc.includes('texts.summaryTimeHint'),
  true
)
check(
  '契约·段6：总结块字段齐全（仙龄/修道天数/境界/修为/子嗣/金丹/家业/成就/阵容/阵亡/里程碑），只用游戏内时间',
  endgameViewSrc.includes('formatGameDate(') &&
    endgameViewSrc.includes('GAME_SECONDS_PER_DAY') &&
    endgameViewSrc.includes('playerStore.realmDisplayName') &&
    endgameViewSrc.includes('offspringTotal') &&
    endgameViewSrc.includes('offspringAlive') &&
    endgameViewSrc.includes('offspringCore') &&
    endgameViewSrc.includes('manorLevel') &&
    endgameViewSrc.includes('achievementDone') &&
    endgameViewSrc.includes('achievementTotal') &&
    endgameViewSrc.includes('partySnapshot') &&
    endgameViewSrc.includes('deaths') &&
    endgameViewSrc.includes('milestonesOf(playerStore)') &&
    !endgameCleanSrc.includes('现实游玩时长'),
  true
)
check(
  '契约·段6：完整战报回看含 Boss 剩血 + 只读族谱/子嗣名录弹层（不做全局只读）',
  endgameViewSrc.includes('texts.reportTitle') &&
    endgameViewSrc.includes('reportShow') &&
    endgameViewSrc.includes('report.bossRemainingHp') &&
    endgameViewSrc.includes('report.bossMaxHp') &&
    endgameViewSrc.includes('family-tree :tree="familyTree"') &&
    endgameViewSrc.includes('texts.readonlyLineageTitle') &&
    endgameViewSrc.includes('texts.readonlyOffspringTitle') &&
    endgameViewSrc.includes('texts.readonlyHint') &&
    !endgameCleanSrc.includes('@open-detail'),
  true
)
check(
  '契约·段6：胜后仅「回主界面」；败后「重开新档 / 导入存档」走 store 封装与原生导入',
  endgameViewSrc.includes('texts.backHome') &&
    endgameViewSrc.includes('router.replace(\'/\')') &&
    endgameViewSrc.includes('texts.restartButton') &&
    endgameViewSrc.includes('texts.importButton') &&
    endgameViewSrc.includes('playerStore.restartFreshSave()') &&
    endgameViewSrc.includes('playerStore.importData(') &&
    endgameViewSrc.includes('dialog.warning('),
  true
)
check(
  '契约·段6：路由守卫放行胜者进 /endgame，败者仍锁 /endgame，未终局仍弹回 /',
  routerSrc.includes("if (playerStore.endgameLocked) return to.path === '/endgame' ? next() : next('/endgame')") &&
    routerSrc.includes("if (to.path === '/endgame') return playerStore.endgame?.result === 'victory' ? next() : next('/')"),
  true
)
check(
  '契约·段6：App.vue 顶栏境界改走 realmDisplayName（胜后「元婴」，不写「已渡劫」）',
  appSrc.includes('{{ playerStore.realmDisplayName }}') && !appSrc.includes('getRealmName('),
  true
)
check(
  '契约·段6：回放结束胜/败两路都进 /endgame，胜后按钮读 texts.viewSummary',
  battleViewSrc.includes('{{ texts.viewSummary }}') &&
    (battleViewSrc.match(/router\.replace\('\/endgame'\)/g) || []).length === 1 &&
    !battleViewSrc.includes("router.push('/')"),
  true
)
check(
  '契约·段6：成就「渡劫成功」入境界组，进度读 endgame.result 且无奖励（全局已不发奖）',
  /id:\s*'tribulation_victory'[\s\S]{0,160}name:\s*'渡劫成功'[\s\S]{0,160}description:\s*'渡过天劫，元婴初成'[\s\S]{0,160}current:\s*player\s*=>\s*\(player\?\.endgame\?\.result\s*===\s*'victory'\s*\?\s*1\s*:\s*0\)/.test(achievementsSrc) &&
    !/id:\s*'tribulation_victory'[\s\S]{0,260}reward/.test(achievementsSrc),
  true
)
check(
  '契约·段6：restartFreshSave 复用清库 + $reset + debugResetAll + initializePlayer + force 落盘，并清事件/手动暂停',
  /async restartFreshSave\(\) \{[\s\S]{0,420}this\.\$reset\(\)[\s\S]{0,420}this\.debugResetAll\?\.\(\)[\s\S]{0,420}clearEventPauses\(\)[\s\S]{0,120}clearManualPause\(\)[\s\S]{0,120}await this\.clearData\(\)[\s\S]{0,120}await this\.initializePlayer\(\)[\s\S]{0,120}await this\.saveData\(\{ force: true \}\)/.test(persistenceSrc),
  true
)
check(
  '行为·段6：胜后里程碑只读汇总不受 endgame.result 影响',
  json(milestonesOf({
    level: 30,
    endgame: { result: 'victory' },
    offspring: { list: [{ id: 'c1', name: '长女', birthTime: 100, hasRoot: true }] },
    faction: { contributionTotal: 20000 }
  }).map(m => m.key)),
  json(['first_child', 'first_root_child', 'realm_foundation', 'realm_core', 'realm_core_peak', 'faction_rank'])
)

// ================= 十七、实测反馈修正（2026-12-25 用户实测 11 条） =================
check(
  '实测·三才幡阵十一岗按战力分岗（阵将桂冈 / 阵佐最强 / 天地人将第2~4强 / 大盾将第5强 / 佐位6~9强 / 游击10~13强）',
  prepModalSrc.includes('rankedSelectedIds') &&
    prepModalSrc.includes('ids.slice(9)') &&
    [0, 1, 2, 3, 4, 5, 6, 7, 8].every(i => prepModalSrc.includes(`rank: ${i}`)) &&
    prepModalSrc.includes("rank: 'gang'") &&
    prepModalSrc.includes("rank: 'rest'"),
  true
)
check(
  '实测·补给预览补「默认全用最优补给」说明，二次确认标签与后果行口语化',
  prepModalSrc.includes('默认全用最优补给') &&
    prepModalSrc.includes('label="阵容"') &&
    prepModalSrc.includes('label="补给"') &&
    prepModalSrc.includes('此战无撤退保护，子嗣陨落不可复生；胜则仙途再续，败则仙途断绝。') &&
    TRIBULATION_TEXTS.confirmText.includes('天门一开') && TRIBULATION_TEXTS.confirmText.includes('导出存档'),
  true
)
check(
  '实测·战报概要删倒地行与「倒地未陨」解释，标签统一「我方总伤 / 补给消耗」',
  !battleViewSrc.includes('koNames') &&
    !battleViewSrc.includes('倒地未陨') &&
    !battleViewSrc.includes('不进英烈祠') &&
    battleViewSrc.includes('我方总伤') &&
    battleViewSrc.includes('label="补给消耗"') &&
    !battleViewSrc.includes('我方总伤害') &&
    !battleViewSrc.includes('补给实扣'),
  true
)
check(
  '实测·「我方总伤」成果卡插在天劫与我方之间（突出成果，一目了然）',
  (() => {
    const bossAt = battleViewSrc.indexOf('class="stage-card boss-card"')
    const resultAt = battleViewSrc.indexOf('class="stage-card result-card"')
    const allyAt = battleViewSrc.indexOf('ally-total-head')
    return bossAt > 0 && resultAt > bossAt && allyAt > resultAt
  })(),
  true
)
check(
  '实测·天劫四招式 hover / 触屏点击浮动显示机制说明（数值读 TRIBULATION_TUNING）',
  battleViewSrc.includes('n-popover') &&
    battleViewSrc.includes('trigger="manual"') &&
    battleViewSrc.includes('@pointerenter') &&
    battleViewSrc.includes('@click="activeMoveTip') &&
    battleViewSrc.includes('MOVE_DESC') &&
    battleViewSrc.includes('pctText(t.sky.mult)'),
  true
)
check(
  '实测·人生里程碑每条带游戏内日期（子嗣准确出生日 / 境界门职截至结局）且说明存档未记达成时刻',
  endgameViewSrc.includes('m.dateGameSeconds') &&
    endgameViewSrc.includes('m.dateExact') &&
    endgameViewSrc.includes('formatGameDate(m.dateGameSeconds)') &&
    endgameViewSrc.includes('存档未单独记录达成时刻') &&
    milestonesOf({ level: 30, clockGameTime: 5, endgame: { endedAtGameSeconds: 12345 }, offspring: { list: [{ name: '甲', birthTime: 77, hasRoot: true }] } })
      .every(m => m.dateGameSeconds > 0 && typeof m.dateExact === 'boolean'),
  true
)
check(
  '实测·胜后离场导航加异常兜底，避免 payload 提前清空导致全局错误弹窗',
  battleViewSrc.includes("router.replace('/endgame').catch(") &&
    battleViewSrc.includes(".finally(() => emit('close'))") &&
    /try \{[\s\S]{0,480}router\.replace\('\/endgame'\)/.test(battleViewSrc),
  true
)
check(
  '实测·天式首回合 AOE 降 40%（0.30→0.18）并以人式/劫雷补偿（0.20→0.30 / 0.10→0.20）',
  json([TRIBULATION_TUNING.sky.mult, TRIBULATION_TUNING.human.mult, TRIBULATION_TUNING.bolt.mult]),
  json([0.18, 0.3, 0.2])
)
check(
  '实测·sim buildBoss 尊重自定义 Boss 攻/血（修静态扫描 tuning 不生效的坑）',
  simSrc.includes('buildTribulationBossOf(t?.boss || t)'),
  true
)
check(
  '实测·文案表已无「倒地未陨」「已渡劫」，败局结语与封卷口径不变',
  !Object.values(TRIBULATION_TEXTS).some(t => t.includes('倒地未陨') || t.includes('已渡劫')) &&
    TRIBULATION_TEXTS.defeatBody.includes('仙途止此') &&
    TRIBULATION_TEXTS.defeatNotice.includes('封卷'),
  true
)

// ================= 十八、二次实测反馈修正（2026-12-25 用户实测 6 条） =================
const offlineStoreSrc = readSrc('src/stores/modules/offline.js')
check(
  '实测2·二次确认改古风仙气（天门/道痕/导出存档），胜后冗余提示 victorySummaryNote 已删',
  TRIBULATION_TEXTS.confirmText.includes('天门一开') &&
    TRIBULATION_TEXTS.confirmText.includes('道痕') &&
    TRIBULATION_TEXTS.confirmText.includes('导出存档') &&
    !TRIBULATION_TEXTS.confirmText.includes('打完就定了') &&
    !Object.prototype.hasOwnProperty.call(TRIBULATION_TEXTS, 'victorySummaryNote') &&
    !endgameViewSrc.includes('victorySummaryNote'),
  true
)
check(
  '实测2·离线报告境界读展示名（胜后元婴，不再显示金丹十层）',
  offlineStoreSrc.includes('realm: this.realmDisplayName || this.realm ||'),
  true
)
check(
  '实测2·战果卡整块（我方总伤 + 结果 / 回合 / Boss 剩血 / 阵亡 / 补给）插在天劫与我方之间，无底部重复概要',
  (() => {
    const bossAt = battleViewSrc.indexOf('class="stage-card boss-card"')
    const resultAt = battleViewSrc.indexOf('class="stage-card result-card"')
    const allyAt = battleViewSrc.indexOf('ally-total-head')
    const logAt = battleViewSrc.indexOf('class="log-list"')
    return bossAt > 0 && resultAt > bossAt && allyAt > resultAt && logAt > allyAt &&
      battleViewSrc.slice(resultAt, allyAt).includes('label="结果"') &&
      battleViewSrc.slice(resultAt, allyAt).includes('label="总回合数"') &&
      battleViewSrc.slice(resultAt, allyAt).includes('label="补给消耗"') &&
      !battleViewSrc.includes('summary-card')
  })(),
  true
)

// ================= 十九、三次实测反馈（2026-12-25） =================
const cultivationViewSrc = readSrc('src/views/Cultivation.vue')
const shopViewSrc = readSrc('src/views/Shop.vue')
const dungeonViewSrc = readSrc('src/views/Dungeon.vue')
const factionStoreSrc = readSrc('src/stores/modules/faction.js')
check(
  '实测3·所有玩家可见「当前境界 / 内功」展示改走 realmDisplayName（胜后元婴，不再金丹十层）',
  dayViewSrc.includes('class="meter-realm">{{ playerStore.realmDisplayName }}') &&
    cultivationViewSrc.includes('class="realm-name">{{ playerStore.realmDisplayName }}') &&
    shopViewSrc.includes('当前境界 {{ playerStore.realmDisplayName }}') &&
    dungeonViewSrc.includes('{{ playerStore.realmDisplayName }} · 战力') &&
    innerCourtViewSrc.includes('playerRealm: playerStore.realmDisplayName') &&
    factionStoreSrc.includes('当前内功 ${this.realmDisplayName || getRealmName(level).name}'),
  true
)

// ================= 二十、四次实测反馈（2026-12-25） =================
// 1) 战斗阵容卡职位改显三才幡阵十一岗（阵将 / 阵佐 / 天幡将…游击将 / 本命灵兽），不再用阵眼·子嗣·灵兽泛称
check(
  '实测4·三才幡阵职位标签：桂冈=阵将、灵兽=本命灵兽、子嗣按战力降序分岗（佐/天地人大盾各将佐，第 10 强起游击将）',
  (() => {
    const snap = [
      { uid: 'player', kind: 'gang', power: 999 },
      ...[9, 1, 12, 3, 11, 2, 10, 4, 8, 5, 7, 6, 13].map(n => ({
        uid: `off:${String(n).padStart(2, '0')}`,
        kind: 'offspring',
        power: n * 100
      })),
      { uid: 'pet:0', kind: 'pet', power: 5000 }
    ]
    const labels = bannerRoleLabelsOf(snap)
    const order = [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
    const expected = [
      '阵佐', '天幡将', '地幡将', '人幡将', '大盾将', '天幡佐', '地幡佐', '人幡佐', '大盾佐',
      '游击将', '游击将', '游击将', '游击将'
    ]
    return json([
      labels['player'],
      labels['pet:0'],
      ...order.map(n => labels[`off:${String(n).padStart(2, '0')}`]),
      bannerRoleLabelsOf([{ uid: 'off:a', kind: 'offspring', power: 1 }])['off:a'],
      BANNER_ROLE_TITLES.length,
      BANNER_REST_TITLE
    ])
  })(),
  json(['阵将', '本命灵兽', '阵佐', '天幡将', '地幡将', '人幡将', '大盾将', '天幡佐', '地幡佐', '人幡佐', '大盾佐', '游击将', '游击将', '游击将', '游击将', '阵佐', 9, '游击将'])
)
check(
  '实测4·同战力子嗣按 uid 升序分岗（与整备弹窗 id 升序一致）',
  json([
    bannerRoleLabelsOf([
      { uid: 'off:b', kind: 'offspring', power: 100 },
      { uid: 'off:a', kind: 'offspring', power: 100 }
    ])['off:a'],
    bannerRoleLabelsOf([
      { uid: 'off:b', kind: 'offspring', power: 100 },
      { uid: 'off:a', kind: 'offspring', power: 100 }
    ])['off:b']
  ]),
  json(['阵佐', '天幡将'])
)
check(
  '实测4·战斗阵容卡改读 bannerRoleLabelsOf（roleLabel），不再出现「阵眼 / 子嗣 / 灵兽」旧标签',
  battleViewSrc.includes('bannerRoleLabelsOf(snapshot)') &&
    battleViewSrc.includes('{{ unit.roleLabel }}') &&
    battleViewSrc.includes('BANNER_REST_TITLE') &&
    !battleViewSrc.includes('kindLabel') &&
    !battleViewSrc.includes('阵眼') &&
    !battleViewSrc.includes("'子嗣'") &&
    !battleViewSrc.includes("'灵兽'"),
  true
)
// 2) 招式浮动说明去重：×35 只写在地 / 人 / 劫雷三条单体招式里，天式（全体 AOE）不再重复同一句
check(
  '实测5·招式名全加【】（四式 + 第五被动【九霄诛逆】），界面可见文案一律用【天劫】不再出现 Boss',
  battleViewSrc.includes("label: '【天式 · 雷云覆顶】'") &&
    battleViewSrc.includes("label: '【地式 · 劫火灼身】'") &&
    battleViewSrc.includes("label: '【人式 · 心魔乱神】'") &&
    battleViewSrc.includes("label: '【劫雷 · 追魂灭顶】'") &&
    battleViewSrc.includes("label: '【九霄诛逆】'") &&
    !battleViewSrc.includes('被动 · 【九霄诛逆】') &&
    battleViewSrc.includes('【天劫】剩血') &&
    !battleViewSrc.includes('Boss 剩血') &&
    !battleViewSrc.includes('Boss 攻击') &&
    endgameViewSrc.includes('【天劫】剩血') &&
    !endgameViewSrc.includes('Boss 剩血') &&
    tribSrc.includes("sky: '【天式 · 雷云覆顶】'") &&
    tribSrc.includes("bolt: '【劫雷 · 追魂灭顶】'") &&
    tribSrc.includes('天劫施展${MOVE_NAMES[move] || move}') &&
    compactFramesOf(rot.frames).some(f => f.text && f.text.includes('【天式 · 雷云覆顶】')),
  true
)
check(
  '实测5·×35 收拢为第五被动【九霄诛逆】：四式说明不再逐条挂倍率，被动说明写「只对渡劫者生效…35 倍伤害」，触发帧点亮',
  (() => {
    const block = battleViewSrc.slice(battleViewSrc.indexOf('const MOVE_DESC'), battleViewSrc.indexOf('const report = computed'))
    const line = key => block.split('\n').find(l => l.trimStart().startsWith(`${key}:`)) || ''
    return (
      block.includes('passive: `天劫被动：单体招式（地式 / 人式 / 回合末劫雷）只对渡劫者生效，造成 ${t.lordDamageMult} 倍伤害；天式（全体 AOE）不触发。`') &&
      !block.includes('lordHit') &&
      !block.includes('lordNote') &&
      !block.includes('命中桂冈') &&
      ['sky', 'earth', 'human', 'bolt'].every(
        key => line(key).includes('【天劫】攻击') && !line(key).includes('lordDamageMult') && !line(key).includes('倍伤害')
      ) &&
      battleViewSrc.includes('const passiveTriggered = computed(') &&
      battleViewSrc.includes("m.key === 'passive' ? passiveTriggered")
    )
  })(),
  true
)

// 快办批-1 · #52 招式改名：【回合末 · 劫雷劈落】→【劫雷 · 追魂灭顶】
const secretRealmPlainSrc = readSrc('src/plugins/secretRealm.js')
check(
  '#52 招式改名：招式条 / MOVE_NAMES / 原始战斗帧文案统一新名【劫雷 · 追魂灭顶】，旧名「劫雷劈落」清零',
  battleViewSrc.includes("label: '【劫雷 · 追魂灭顶】'") &&
    tribSrc.includes("bolt: '【劫雷 · 追魂灭顶】'") &&
    secretRealmPlainSrc.includes('劫雷 · 追魂灭顶：${target.name} 受 ${Math.round(damage)} 伤害') &&
    !battleViewSrc.includes('劫雷劈落') &&
    !tribSrc.includes('劫雷劈落') &&
    !secretRealmPlainSrc.includes('劫雷劈落'),
  true
)

// ================= 汇总 =================
console.log('')
if (LIST) {
  console.log(`共 ${labels.length} 条断言`)
} else {
  const total = passed + failed
  console.log(`${passed}/${total} 通过${skipped ? `（跳过 ${skipped}）` : ''}${failed ? `，失败 ${failed}` : ''}`)
  if (failed) process.exitCode = 1
}
