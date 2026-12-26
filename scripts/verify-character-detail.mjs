// #49 人物详情纯函数拆解断言（2026-12-26）
//
// 覆盖：
//   · 四属性公式共用层 `combatPanelStagesOf`：各层求和能拼回终值、旧公式回归（与手算一致）
//   · 属性来历：反推本体扣原始 artifactBonuses、正向求和加 artifactPanel；速度斜坡 / 炼体只加两项
//   · 战斗百分比 19 项：基础 + 桂冈词条 = 合计，与 `mergeGangCombatRatesOf` 同源
//   · 词条汇总：抢夺生效 / 仅展示分区、通道汇总（含专精）、旧制传承五类文案
//   · 丹论：空值 / 缺字段 / 正常快照
//   · store getter `characterDetail` 与 `combatPanel` / `combatRateStats` 同源
//   · 静态扫描：纯函数层不 import Vue / Pinia / store、不写盘；不修改入参
//
//   node scripts/verify-character-detail.mjs           完整输出
//   node scripts/verify-character-detail.mjs --list    只列断言标题
//   VERIFY_FILTER=属性来历 node scripts/verify-character-detail.mjs --quiet

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ATTRIBUTE_LABELS,
  COMBAT_RATE_GROUPS,
  DETAIL_ATTRIBUTE_KEYS,
  buildAttributeDetailOf,
  buildCharacterDetailOf,
  buildCombatRateBreakdownOf,
  buildDanLunDetailOf,
  buildLegacyTraitSummaryOf,
  buildTraitSummaryOf,
  legacyTraitLabelOf
} from '../src/plugins/characterDetail.js'
import {
  BASE_ATTRIBUTE_KEYS,
  COMBAT_PANEL_SINGLE_CHANNELS,
  combatPanelStagesOf,
  playerPanel,
  realmPanelMultiplierOf,
  speedMultiplierOf
} from '../src/plugins/stats.js'
import {
  COMBAT_RATE_CHANNEL_MAP,
  USEFUL_BY_ID
} from '../src/plugins/traitSystemData.js'
import {
  mergeGangCombatRatesOf,
  summarizeGangRobbedTraitsOf,
  traitChannelValueTextOf
} from '../src/plugins/traitRoll.js'
import { getters as attrGetters } from '../src/stores/modules/attributes.js'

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
const round = (v, d = 6) => Number(Number(v).toFixed(d))
const near = (a, b, tol = 1e-6) => Math.abs(Number(a) - Number(b)) <= tol * Math.max(1, Math.abs(Number(b)))

// =====================================================================
// 一、combatPanelStagesOf（公式唯一真源）
// =====================================================================
const stageInput = {
  level: 21,
  innate: { health: 4800, attack: 480, defense: 240, speed: 28 },
  artifact: { health: 8600, attack: 1250, defense: 620, speed: 18 },
  pet: { health: 2000, attack: 300, defense: 120, speed: 6 },
  body: { health: 1800, defense: 120 },
  legacyCombatBonus: 0.15,
  gangCombatBonus: 0.24,
  nonArtEffects: { health: 0.25, attack: 0.32, defense: 0.35, speed: 0.18 },
  singleChannels: { health: 0.12, attack: 0.1, defense: 0.18, speed: 0.08 }
}
const stageFull = combatPanelStagesOf(stageInput)
check('层级：返回四项属性', Object.keys(stageFull.stages).join('/'), 'attack/health/defense/speed')
check('层级：金丹一层·境界乘区 ×16', stageFull.realmMultiplier, 16)
check('层级：金丹一层·速度乘区 ×3', stageFull.speedMultiplier, 3)
check('层级：生命终值（178,078.88）', round(stageFull.panel.health, 2), 178078.88)
check('层级：攻击终值（19,111.19）', round(stageFull.panel.attack, 2), 19111.19)
check('层级：防御终值（10,676.6）', round(stageFull.panel.defense, 1), 10676.6)
check('层级：速度终值（196.27）', round(stageFull.panel.speed, 2), 196.27)
check(
  '层级：stages[key].final 与 panel[key] 完全一致（四项）',
  BASE_ATTRIBUTE_KEYS.every(k => stageFull.stages[k].final === stageFull.panel[k]),
  true
)
check(
  '层级：各层相加 = baseSum（本体×乘区 + 装备 + 灵宠 + 炼体）',
  BASE_ATTRIBUTE_KEYS.every(k => {
    const s = stageFull.stages[k]
    return near(s.innateScaled + s.artifact + s.pet + s.body, s.baseSum)
  }),
  true
)
check(
  '层级：baseSum × multiplier = final（四项）',
  BASE_ATTRIBUTE_KEYS.every(k => {
    const s = stageFull.stages[k]
    return near(s.baseSum * s.multiplier, s.final)
  }),
  true
)
check('层级：速度走速度乘区、不吃大境界 ×16', stageFull.stages.speed.realmMultiplier, 3)
check('层级：生命/攻击/防御走境界乘区 ×16', [
  stageFull.stages.health.realmMultiplier,
  stageFull.stages.attack.realmMultiplier,
  stageFull.stages.defense.realmMultiplier
].join('/'), '16/16/16')
check('层级：炼体只加生命与防御（攻 / 速为 0）', [
  stageFull.stages.attack.body,
  stageFull.stages.speed.body
].join('/'), '0/0')
check('层级：炼体逐项值保留（生命 1800 / 防御 120）', [
  stageFull.stages.health.body,
  stageFull.stages.defense.body
].join('/'), '1800/120')
check('层级：multiplier 含连乘（1.15 × 1.24 × 1.25 × 1.12）', round(stageFull.stages.health.multiplier, 6), round(1.15 * 1.24 * 1.25 * 1.12, 6))
check('层级：攻/防/速各自的功法与单通道乘区', [
  round(stageFull.stages.attack.multiplier, 6),
  round(stageFull.stages.defense.multiplier, 6),
  round(stageFull.stages.speed.multiplier, 6)
].join('/'), [
  round(1.15 * 1.24 * 1.32 * 1.1, 6),
  round(1.15 * 1.24 * 1.35 * 1.18, 6),
  round(1.15 * 1.24 * 1.18 * 1.08, 6)
].join('/'))

// 旧公式回归：零加成时与 playerPanel 完全一致
const bareInnate = { attack: 100, health: 1000, defense: 50, speed: 10 }
const bareStages = combatPanelStagesOf({ level: 8, innate: bareInnate })
const barePanel = playerPanel({ level: 8, innate: bareInnate })
check(
  '回归：零加成时与 playerPanel 逐项一致',
  BASE_ATTRIBUTE_KEYS.every(k => bareStages.panel[k] === barePanel[k]),
  true
)
check('回归：零加成时 stages multiplier 全为 1', BASE_ATTRIBUTE_KEYS.every(k => bareStages.stages[k].multiplier === 1), true)
check('回归：练气八层本体攻 = 180', round(bareStages.panel.attack, 4), 180)
check('回归：练气八层本体速 = 18（10 × 1.8）', round(bareStages.panel.speed, 4), 18)

// 手动逐项核对一个简单组合：攻 = (100×1 + 10 + 5) × 1.1 × 1.2 × 1.05 × 1.2
const simpleStages = combatPanelStagesOf({
  level: 1,
  innate: { attack: 100 },
  artifact: { attack: 10 },
  pet: { attack: 5 },
  legacyCombatBonus: 0.1,
  gangCombatBonus: 0.2,
  nonArtEffects: { attack: 0.05 },
  singleChannels: { attack: 0.2 }
})
check(
  '回归：手算单属性组合 = 115 × 1.1 × 1.2 × 1.05 × 1.2',
  round(simpleStages.panel.attack, 6),
  round(115 * 1.1 * 1.2 * 1.05 * 1.2, 6)
)
check(
  '回归：缺省四属性均为 0 且不出 NaN',
  BASE_ATTRIBUTE_KEYS.every(k => Number.isFinite(combatPanelStagesOf().panel[k])),
  true
)
check(
  '回归：combatPanelStagesOf 不修改入参',
  JSON.stringify(stageInput),
  JSON.stringify({
    level: 21,
    innate: { health: 4800, attack: 480, defense: 240, speed: 28 },
    artifact: { health: 8600, attack: 1250, defense: 620, speed: 18 },
    pet: { health: 2000, attack: 300, defense: 120, speed: 6 },
    body: { health: 1800, defense: 120 },
    legacyCombatBonus: 0.15,
    gangCombatBonus: 0.24,
    nonArtEffects: { health: 0.25, attack: 0.32, defense: 0.35, speed: 0.18 },
    singleChannels: { health: 0.12, attack: 0.1, defense: 0.18, speed: 0.08 }
  })
)

// =====================================================================
// 二、store getter combatPanel（共用纯函数后零回归）
// =====================================================================
const mockGangChannels = {
  u_combat: { value: 0.24 },
  u_max_health: { value: 0.12 },
  u_damage: { value: 0.1 },
  u_defense: { value: 0.18 },
  u_speed: { value: 0.08 }
}
const panelMock = {
  level: 21,
  innateAttributes: stageInput.innate,
  artifactPanel: stageInput.artifact,
  activePet: { combatAttributes: stageInput.pet },
  bodyBonus: stageInput.body,
  legacyCombatBonus: 0.15,
  nonArtEffects: stageInput.nonArtEffects,
  gangTraitBonusOf: ch => mockGangChannels[ch]?.value || 0
}
const storePanel = attrGetters.combatPanel.call(panelMock)
check(
  'getter：combatPanel 与 combatPanelStagesOf.panel 逐项一致',
  BASE_ATTRIBUTE_KEYS.every(k => storePanel[k] === stageFull.panel[k]),
  true
)
check('getter：combatPanel 生命终值对齐示例', round(storePanel.health, 2), 178078.88)
const noGangMock = { ...panelMock, gangTraitBonusOf: undefined }
const noGangPanel = attrGetters.combatPanel.call(noGangMock)
check(
  'getter：无 gangTraitBonusOf 时照常（缺省通道 0）',
  BASE_ATTRIBUTE_KEYS.every(k => Number.isFinite(noGangPanel[k])),
  true
)
check(
  'getter：无词条时只剩传承/功法乘区（生命 = 89,200 × 1.15 × 1.25）',
  round(noGangPanel.health, 2),
  round(89200 * 1.15 * 1.25, 2)
)
check(
  '单通道映射：四属性各对应独立通道',
  Object.entries(COMBAT_PANEL_SINGLE_CHANNELS).map(([k, c]) => `${k}:${c}`).join('|'),
  'health:u_max_health|attack:u_damage|defense:u_defense|speed:u_speed'
)

// =====================================================================
// 三、属性来历 buildAttributeDetailOf
// =====================================================================
const rawAttr = {
  health: 4800 + 8000 + 2000, // 本体 4800 + 装备白板 8000 + 灵宠 2000
  attack: 480 + 1000 + 300,
  defense: 240 + 600 + 120,
  speed: 28 + 15 + 6
}
// 关键陷阱：装备白板 artifactBonuses ≠ 套专精/器诀后的 artifactPanel
const detailInput = {
  level: 21,
  baseAttributes: rawAttr,
  artifactBonuses: { health: 8000, attack: 1000, defense: 600, speed: 15 },
  artifactPanel: { health: 8600, attack: 1250, defense: 620, speed: 18 },
  petAttributes: { health: 2000, attack: 300, defense: 120, speed: 6 },
  bodyBonus: { health: 1800, defense: 120 },
  legacyCombatBonus: 0.15,
  gangCombatBonus: 0.24,
  nonArtEffects: stageInput.nonArtEffects,
  singleChannels: stageInput.singleChannels
}
const detailBefore = JSON.stringify(detailInput)
const attrDetail = buildAttributeDetailOf(detailInput)
check('来历：反推本体扣原始 artifactBonuses（生命 4,800）', attrDetail.innate.health, 4800)
check('来历：反推本体扣灵宠（攻击 480 / 防御 240 / 速度 28）', [
  attrDetail.innate.attack,
  attrDetail.innate.defense,
  attrDetail.innate.speed
].join('/'), '480/240/28')
check('来历：正向求和用 artifactPanel（生命装备 8,600，不是 8,000）', attrDetail.rows.find(r => r.key === 'health').artifact, 8600)
check(
  '来历：四行顺序 = 生命 → 攻击 → 防御 → 速度',
  attrDetail.rows.map(r => r.key).join('/'),
  DETAIL_ATTRIBUTE_KEYS.join('/')
)
check(
  '来历：四行标签齐全',
  attrDetail.rows.map(r => r.label).join('/'),
  '生命值/攻击力/防御力/速度'
)
check(
  '来历：终值与 combatPanel 同源（四项一致）',
  BASE_ATTRIBUTE_KEYS.every(k => attrDetail.panel[k] === stageFull.panel[k]),
  true
)
check(
  '来历：每行「本体×乘区 + 装备 + 灵宠 + 炼体 = 加成小计」',
  attrDetail.rows.every(r => near(r.innateScaled + r.artifact + r.pet + r.body, r.baseSum)),
  true
)
check(
  '来历：每行「加成小计 × 乘区连乘 = 终值」',
  attrDetail.rows.every(r => near(r.baseSum * r.multiplier, r.final)),
  true
)
check('来历：速度行标记 usesSpeedMultiplier', attrDetail.rows.find(r => r.key === 'speed').usesSpeedMultiplier, true)
check('来历：生命行不标记速度乘区', attrDetail.rows[0].usesSpeedMultiplier, false)
check(
  '来历：level 缺省 / 脏值兜到 1 层，不出 NaN',
  buildAttributeDetailOf({ baseAttributes: rawAttr }).rows.every(r => Number.isFinite(r.final)),
  true
)
check('来历：完全空入参也返回四行且数值为 0', buildAttributeDetailOf().rows.map(r => r.final).join('/'), '0/0/0/0')
check('来历：不修改入参', JSON.stringify(detailInput), detailBefore)
check(
  '来历：返回值不共享入参引用（改 rows 不影响入参）',
  (() => {
    const out = buildAttributeDetailOf(detailInput)
    out.rows[0].final = 1
    return detailInput.artifactPanel.health === 8600
  })(),
  true
)

// =====================================================================
// 四、战斗百分比 buildCombatRateBreakdownOf
// =====================================================================
const rateFields = COMBAT_RATE_GROUPS.flatMap(g => g.fields)
check('战斗百分比：三组（战斗属性 / 战斗抗性 / 特殊属性）', COMBAT_RATE_GROUPS.map(g => g.label).join('/'), '战斗属性/战斗抗性/特殊属性')
check('战斗百分比：6 + 6 + 7 = 19 项', [COMBAT_RATE_GROUPS[0].fields.length, COMBAT_RATE_GROUPS[1].fields.length, COMBAT_RATE_GROUPS[2].fields.length].join('+'), '6+6+7')
check('战斗百分比：字段无重复', new Set(rateFields).size, 19)
check('战斗百分比：与 COMBAT_RATE_CHANNEL_MAP 的 19 键一一对应', Object.keys(COMBAT_RATE_CHANNEL_MAP).every(k => rateFields.includes(k)) && rateFields.every(k => !!COMBAT_RATE_CHANNEL_MAP[k]), true)

const rateBase = {
  critRate: 0.125,
  comboRate: 0.08,
  counterRate: 0.05,
  stunRate: 0.02,
  dodgeRate: 0.09,
  vampireRate: 0.04,
  critResist: 0.03,
  healBoost: 0.1,
  critDamageBoost: 0.15,
  finalDamageBoost: 0.05,
  combatBoost: 0.04
}
const rateChannels = {
  u_crit_rate: { value: 0.03, name: '锐意' },
  u_counter_rate: { value: 0.015, name: '反击本能' },
  u_dodge_rate: { value: 0.02, name: '身轻如燕' },
  u_crit_resist: { value: 0.02, name: '磐石之心' },
  u_heal_boost: { value: 0.02, name: '回春' },
  u_crit_damage: { value: 0.05, name: '重击' },
  u_final_damage_boost: { value: 0.03, name: '破障' },
  u_combat_boost: { value: 0.02, name: '战意' }
}
const rateDetail = buildCombatRateBreakdownOf({ base: rateBase, channels: rateChannels })
const rateItems = rateDetail.groups.flatMap(g => g.items)
check('战斗百分比：输出 19 项', rateItems.length, 19)
check(
  '战斗百分比：每项 基础 + 桂冈词条 = 合计',
  rateItems.every(it => near(it.base + it.gangBonus, it.total)),
  true
)
check(
  '战斗百分比：合计与 mergeGangCombatRatesOf 逐项一致',
  rateFields.every(k => rateDetail.totalByKey[k] === (mergeGangCombatRatesOf(rateBase, rateChannels)[k] || 0)),
  true
)
const critItem = rateItems.find(it => it.key === 'critRate')
check('战斗百分比：暴击率 = 12.5% + 3.0pp = 15.5%', [
  round(critItem.base, 4),
  round(critItem.gangBonus, 4),
  round(critItem.total, 4),
  critItem.hasGangBonus
].join('|'), '0.125|0.03|0.155|true')
check('战斗百分比：暴击率通道名取通道条目', [critItem.channel, critItem.channelName].join('|'), 'u_crit_rate|锐意')
check('战斗百分比：无词条项 hasGangBonus = false', rateItems.find(it => it.key === 'comboRate').hasGangBonus, false)
check('战斗百分比：无词条时合计 = 基础', round(rateItems.find(it => it.key === 'comboRate').total, 4), 0.08)
check(
  '战斗百分比：缺 base 字段时为 0，不出 NaN',
  rateItems.every(it => Number.isFinite(it.total) && Number.isFinite(it.base) && Number.isFinite(it.gangBonus)),
  true
)
const rateOnlyChannel = buildCombatRateBreakdownOf({ channels: { u_stun_rate: { value: 0.005 } } })
check('战斗百分比：只有词条也能出合计 0.5pp', round(rateOnlyChannel.totalByKey.stunRate, 4), 0.005)
check('战斗百分比：完全空入参全部为 0', buildCombatRateBreakdownOf().groups.flatMap(g => g.items).every(it => it.total === 0), true)

// =====================================================================
// 五、词条汇总 buildTraitSummaryOf / buildLegacyTraitSummaryOf
// =====================================================================
const emptyTraits = buildTraitSummaryOf({})
check('词条汇总：空入参不报错', [
  emptyTraits.robbed.activeCount,
  emptyTraits.robbed.displayOnlyCount,
  emptyTraits.channels.length,
  emptyTraits.legacy.total
].join('/'), '0/0/0/0')

const robbedSample = [
  { uid: 'c1::u_combat', id: 'u_combat', name: '战力加成', fromChildId: 'c1', fromChildName: '桂三郎', fromPrimaryName: '天生神力', robbedAt: 1 },
  { uid: 'c2::u_combat', id: 'u_combat', name: '战力加成', fromChildId: 'c2', fromChildName: '桂五郎', fromPrimaryName: '灵根深厚', robbedAt: 2 },
  { uid: 'c3::u_job_miner', id: 'u_job_miner', name: '矿工产出', fromChildId: 'c3', fromChildName: '桂七郎', fromPrimaryName: '勤快', robbedAt: 3 },
  { uid: 'c4::k_001', id: 'k_001', name: '耐痛 +20（此人极能忍痛）', fromChildId: 'c4', fromChildName: '桂九郎', fromPrimaryName: '耐痛', robbedAt: 4 }
]
const robbedBefore = JSON.stringify(robbedSample)
const traitsSample = buildTraitSummaryOf({ robbedTraits: robbedSample, realmTier: 'core' })
check('词条汇总：抢夺生效 2 条 / 仅展示 2 条', [
  traitsSample.robbed.activeCount,
  traitsSample.robbed.displayOnlyCount
].join('/'), '2/2')
check('词条汇总：生效条目带效果文案与来源', [
  traitsSample.robbed.active[0].name,
  traitsSample.robbed.active[0].effectText,
  traitsSample.robbed.active[0].fromChildName,
  traitsSample.robbed.active[0].fromPrimaryName
].join('|'), '战力加成|+2%|桂三郎|天生神力')
check('词条汇总：仅子嗣可用条目归入仅展示', traitsSample.robbed.displayOnly.some(it => it.id === 'u_job_miner' && /仅子嗣可用/.test(it.note)), true)
check('词条汇总：凑数条目归入仅展示', traitsSample.robbed.displayOnly.some(it => it.id === 'k_001' && it.note === '仅展示'), true)
const gangSummary = summarizeGangRobbedTraitsOf(robbedSample, { realmTier: 'core' })
check('词条汇总：通道汇总与 summarizeGangRobbedTraitsOf 同源（键集一致）', traitsSample.channels.map(c => c.channel).sort().join('/'), Object.keys(gangSummary.channels).sort().join('/'))
const combatChannel = traitsSample.channels.find(c => c.channel === 'u_combat')
check('词条汇总：同一通道 2 条叠加入 count', combatChannel.count, 2)
check('词条汇总：通道值取软上限生效值', round(combatChannel.value, 6), round(gangSummary.channels.u_combat.value, 6))
check('词条汇总：通道文案复用 traitChannelValueTextOf', combatChannel.valueText, traitChannelValueTextOf(gangSummary.channels.u_combat))
check('词条汇总：通道文案形如 +x.x%', /^\+\d+\.\d%$/.test(combatChannel.valueText), true)
check('词条汇总：不修改抢夺记录入参', JSON.stringify(robbedSample), robbedBefore)

const specTraits = buildTraitSummaryOf({
  robbedTraits: [{ uid: 'sp::u_spec_剑', id: 'u_spec_剑', name: '剑专精', fromChildId: 'sp', fromChildName: '桂大郎' }],
  realmTier: 'core'
})
const specChannel = specTraits.channels.find(c => c.id === 'u_spec_剑')
check('词条汇总：专精通道取最高系数并生成装备文案', specChannel ? specChannel.valueText : '', '剑装备 +20%')
check('词条汇总：专精条目在生效中', specTraits.robbed.active.some(it => it.id === 'u_spec_剑'), true)

const legacySample = [
  { id: 't_1', name: '聪慧', effect: 0.01, fromChildName: '桂大郎' },
  { id: 't_2', name: '虎威', type: 'combat', effect: 0.15, fromChildName: '桂二郎' },
  { id: 't_3', name: '剑意', type: 'art', artKind: 'mind', effect: 0.1, fromChildName: '桂三郎' },
  { id: 't_4', name: '剑心', type: 'specialty', effect: 0.2, specialty: { key: '剑', coef: 1.2 }, fromChildName: '桂四郎' },
  { id: 't_5', name: '棋圣', type: 'flavor', effect: 0, fromChildName: '桂五郎' },
  { id: 't_6', name: '未知类', type: 'unknown_type', effect: 0, fromChildName: '桂六郎' }
]
const legacyBefore = JSON.stringify(legacySample)
const legacySummary = buildLegacyTraitSummaryOf(legacySample)
check('传承：总数 6 条', legacySummary.total, 6)
check('传承：按类计数（修行/战力/功法/专精/其他）', [
  legacySummary.countsByType.cultivation,
  legacySummary.countsByType.combat,
  legacySummary.countsByType.art,
  legacySummary.countsByType.specialty,
  legacySummary.countsByType.flavor
].join('/'), '1/1/1/1/2')
check('传承文案：默认 A 类修行', legacySummary.items[0].label, '聪慧（修行 1%）')
check('传承文案：B 类战力', legacySummary.items[1].label, '虎威（战力 15%）')
check('传承文案：功法类带类别名', legacySummary.items[2].label, '剑意（心法熟练 10%）')
check('传承文案：专精类带器型', legacySummary.items[3].label, '剑心（剑装备 ×1）')
check('传承文案：闲趣 / 未知类 = 无效果', [
  legacySummary.items[4].label,
  legacySummary.items[5].label
].join('|'), '棋圣（无效果）|未知类（无效果）')
check('传承：单条 helper 与汇总文案一致', legacyTraitLabelOf(legacySample[1]), legacySummary.items[1].label)
check('传承：不修改入参', JSON.stringify(legacySample), legacyBefore)
check('传承：空入参不报错', buildLegacyTraitSummaryOf(undefined).total, 0)
check('传承：非对象条目跳过', buildLegacyTraitSummaryOf([null, 1, { name: '聪慧', effect: 0.02 }]).total, 1)

// =====================================================================
// 六、丹论 buildDanLunDetailOf
// =====================================================================
check('丹论：未立论 → null', buildDanLunDetailOf(null), null)
check('丹论：非对象 → null', buildDanLunDetailOf('x'), null)
const danLunSample = {
  id: 'dao_water',
  name: '水之污浊',
  verse: '水无常形，浊者能容；容而成海，清者反枯。',
  lines: ['凿池求清，清极无鱼；', '引浊灌园，浑水生鳞。'],
  source: '自注：少习《观潮经并注》，出入风涛，遂知水性。',
  chosenAt: 12345,
  extra: 'ignored'
}
const danLunDetail = buildDanLunDetailOf(danLunSample)
check('丹论：保留论名 / 论辞 / 自注', [
  danLunDetail.name,
  danLunDetail.verse,
  danLunDetail.source
].join('|'), '水之污浊|水无常形，浊者能容；容而成海，清者反枯。|自注：少习《观潮经并注》，出入风涛，遂知水性。')
check('丹论：释义四句保留（按行数组）', danLunDetail.lines.join('|'), '凿池求清，清极无鱼；|引浊灌园，浑水生鳞。')
check('丹论：释义是新数组（不共享入参引用）', danLunDetail.lines !== danLunSample.lines, true)
check('丹论：chosenAt 归一到数字', danLunDetail.chosenAt, 12345)
check('丹论：缺 lines 时返回空数组', buildDanLunDetailOf({ name: '守拙' }).lines.length, 0)
check('丹论：过滤非字符串释义行', buildDanLunDetailOf({ name: '守拙', lines: ['a', 1, null, 'b'] }).lines.join('|'), 'a|b')
check('丹论：不输出无关字段', 'extra' in danLunDetail, false)

// =====================================================================
// 七、总装 buildCharacterDetailOf + store getter characterDetail
// =====================================================================
const fullInput = {
  ...detailInput,
  combatRateBase: rateBase,
  gangChannels: rateChannels,
  robbedTraits: robbedSample,
  legacyTraits: legacySample,
  realmTier: 'core',
  danLun: danLunSample
}
const fullInputBefore = JSON.stringify(fullInput)
const fullDetail = buildCharacterDetailOf(fullInput)
check(
  '总装：四块齐全（attributes / combatRates / traits / danLun）',
  ['attributes', 'combatRates', 'traits', 'danLun'].every(k => k in fullDetail),
  true
)
check('总装：属性来历终值与 combatPanel 同源', BASE_ATTRIBUTE_KEYS.every(k => fullDetail.attributes.panel[k] === stageFull.panel[k]), true)
check('总装：战斗百分比 19 项', fullDetail.combatRates.groups.flatMap(g => g.items).length, 19)
check('总装：词条汇总与单块构建一致', [
  fullDetail.traits.robbed.activeCount,
  fullDetail.traits.robbed.displayOnlyCount,
  fullDetail.traits.legacy.total,
  fullDetail.traits.channels.length
].join('/'), [
  traitsSample.robbed.activeCount,
  traitsSample.robbed.displayOnlyCount,
  legacySummary.total,
  traitsSample.channels.length
].join('/'))
check('总装：丹论带入', fullDetail.danLun?.name, '水之污浊')
check('总装：不修改入参', JSON.stringify(fullInput), fullInputBefore)
check('总装：空入参返回合法空结构', (() => {
  const d = buildCharacterDetailOf()
  return d.attributes.rows.length === 4 && d.danLun === null && d.traits.legacy.total === 0
})(), true)

const storeMock = {
  level: 21,
  innateAttributes: { health: 4800, attack: 480, defense: 240, speed: 28 },
  baseAttributes: rawAttr,
  artifactBonuses: { health: 8000, attack: 1000, defense: 600, speed: 15 },
  artifactPanel: { health: 8600, attack: 1250, defense: 620, speed: 18 },
  activePet: { combatAttributes: { health: 2000, attack: 300, defense: 120, speed: 6 } },
  bodyBonus: { health: 1800, defense: 120 },
  legacyCombatBonus: 0.15,
  nonArtEffects: stageInput.nonArtEffects,
  gangTraitBonusOf: ch => mockGangChannels[ch]?.value || 0,
  combatAttributes: {
    critRate: 0.125,
    comboRate: 0.08,
    counterRate: 0.05,
    stunRate: 0.02,
    dodgeRate: 0.09,
    vampireRate: 0.04
  },
  combatResistance: { critResist: 0.03 },
  specialAttributes: { healBoost: 0.1, critDamageBoost: 0.15, finalDamageBoost: 0.05, combatBoost: 0.04 },
  gangTraitRawByChannel: rateChannels,
  practice: { robbedTraits: robbedSample, legacyTraits: legacySample },
  realmTier: 'core',
  danLun: danLunSample
}
const storeDetail = attrGetters.characterDetail.call(storeMock)
const storePanelAgain = attrGetters.combatPanel.call(storeMock)
check('getter：characterDetail 属性终值 = combatPanel', BASE_ATTRIBUTE_KEYS.every(k => storeDetail.attributes.panel[k] === storePanelAgain[k]), true)
check('getter：characterDetail 属性来历与纯函数结果一致', storeDetail.attributes.rows.map(r => round(r.final, 4)).join('/'), fullDetail.attributes.rows.map(r => round(r.final, 4)).join('/'))
const storeRateStats = attrGetters.combatRateStats.call(storeMock)
check(
  'getter：characterDetail 战斗百分比与 combatRateStats 逐项一致',
  rateFields.every(k => storeDetail.combatRates.totalByKey[k] === (storeRateStats[k] || 0)),
  true
)
check('getter：characterDetail 抢夺 / 传承 / 丹论带入', [
  storeDetail.traits.robbed.activeCount,
  storeDetail.traits.robbed.displayOnlyCount,
  storeDetail.traits.legacy.total,
  storeDetail.danLun?.name
].join('/'), '2/2/6/水之污浊')
check('getter：缺 practice / gang 等字段时安全降级', (() => {
  const minimal = { level: 1, baseAttributes: {}, artifactBonuses: {}, artifactPanel: {}, activePet: null, bodyBonus: {}, combatAttributes: {}, combatResistance: {}, specialAttributes: {} }
  const out = attrGetters.characterDetail.call(minimal)
  return out.attributes.rows.length === 4 && out.traits.legacy.total === 0 && out.danLun === null
})(), true)

// =====================================================================
// 八、静态契约
// =====================================================================
const characterDetailSrc = readFileSync(join(root, 'src/plugins/characterDetail.js'), 'utf8')
const statsSrc = readFileSync(join(root, 'src/plugins/stats.js'), 'utf8')
const attributesSrc = readFileSync(join(root, 'src/stores/modules/attributes.js'), 'utf8')
check('静态：characterDetail.js 不 import Vue', /from ['"]vue['"]/.test(characterDetailSrc), false)
check('静态：characterDetail.js 不 import Pinia', /pinia/.test(characterDetailSrc), false)
check('静态：characterDetail.js 不 import store', /stores\//.test(characterDetailSrc), false)
check('静态：characterDetail.js 不写盘', /saveData|persistSnapshot|flushSave/.test(characterDetailSrc), false)
check('静态：characterDetail.js 无随机 / 时间依赖', /Math\.random|Date\.now|new Date/.test(characterDetailSrc), false)
check('静态：stats.js 导出 combatPanelStagesOf', /export function combatPanelStagesOf/.test(statsSrc), true)
check('静态：attributes.js combatPanel 调用共用纯函数', /combatPanelStagesOf\(\{/.test(attributesSrc), true)
check('静态：attributes.js 不再直接拼 playerPanel（避免两套公式）', /playerPanel/.test(attributesSrc), false)
check('静态：attributes.js 提供 characterDetail getter', /characterDetail\(\)\s*\{/.test(attributesSrc), true)
check('静态：USEFUL_BY_ID 示例 id 存在', !!USEFUL_BY_ID.u_combat && !!USEFUL_BY_ID.u_job_miner, true)

// 第 2 节共享展示组件（2026-12-26）
const gangSummarySrc = readFileSync(join(root, 'src/components/GangTraitsSummary.vue'), 'utf8')
const gangPanelSrc = readFileSync(join(root, 'src/components/GangTraitsPanel.vue'), 'utf8')
const danLunDetailSrc = readFileSync(join(root, 'src/components/DanLunDetail.vue'), 'utf8')
const cultivationSrc = readFileSync(join(root, 'src/views/Cultivation.vue'), 'utf8')
check('静态：GangTraitsSummary 含抢夺 / 通道 / 仅展示三块', /robbedTraitsView/.test(gangSummarySrc) && /gangTraitRawByChannel/.test(gangSummarySrc) && /仅展示/.test(gangSummarySrc), true)
check('静态：GangTraitsPanel 薄壳复用 GangTraitsSummary（不再自带正文）', /GangTraitsSummary/.test(gangPanelSrc) && !/robbedTraitsView/.test(gangPanelSrc), true)
check('静态：DanLunDetail 走 buildDanLunDetailOf 归一化', /buildDanLunDetailOf/.test(danLunDetailSrc), true)
check('静态：Cultivation 复用 DanLunDetail + legacyTraitLabelOf', /import DanLunDetail/.test(cultivationSrc) && /legacyTraitLabelOf\(/.test(cultivationSrc) && !/const legacyTraitLabel =/.test(cultivationSrc), true)
check('静态：Cultivation 不再保留丹论正文重复模板 / 样式', /danlun-detail-name|danlun-detail-verse|danlun-detail-source/.test(cultivationSrc), false)
check('静态：Cultivation 丹论弹窗仍保留（组件内嵌）', /<DanLunDetail :dan-lun="playerStore\.danLun" \/>/.test(cultivationSrc), true)

// 第 3 节顶栏接线（2026-12-26）
const detailPanelSrc = readFileSync(join(root, 'src/components/CharacterDetailPanel.vue'), 'utf8')
const appVueSrc = readFileSync(join(root, 'src/App.vue'), 'utf8')
const gangSummaryFinalSrc = readFileSync(join(root, 'src/components/GangTraitsSummary.vue'), 'utf8')
check('静态：CharacterDetailPanel 读 characterDetail（不在 UI 重算）', /playerStore\.characterDetail/.test(detailPanelSrc) && !/playerPanel|mergeGangCombatRatesOf|combatPanelStagesOf/.test(detailPanelSrc), true)
check('静态：人物详情四块齐全（属性来历 / 战斗属性 / 词条汇总 / 丹论）', ['属性来历', '战斗属性', '词条汇总', '丹论'].every(t => detailPanelSrc.includes(t)), true)
check('静态：人物详情复用 GangTraitsSummary + DanLunDetail', /import GangTraitsSummary/.test(detailPanelSrc) && /import DanLunDetail/.test(detailPanelSrc) && /<GangTraitsSummary/.test(detailPanelSrc) && /<DanLunDetail/.test(detailPanelSrc), true)
check('静态：GangTraitsSummary 支持隐藏一级占位（嵌入时不重复画）', /showPrimary/.test(gangSummaryFinalSrc) && /:show-primary="false"/.test(detailPanelSrc), true)
check('静态：App.vue 导入 CharacterDetailPanel', /import CharacterDetailPanel from '\.\/components\/CharacterDetailPanel\.vue'/.test(appVueSrc), true)
check('静态：App.vue 详情面板受 v-if="showDetail" 懒挂载（折叠不求值）', /<div v-if="showDetail" class="status-detail">\s*<CharacterDetailPanel \/>\s*<\/div>/.test(appVueSrc), true)
check('静态：App.vue 不再直接渲染旧战斗属性终值表', /playerStore\.combatRateStats/.test(appVueSrc), false)
check('静态：showDetail 默认 false（折叠不发请求）', /const showDetail = ref\(false\)/.test(appVueSrc), true)
check('静态：CharacterDetailPanel 无写盘 / 持久化', /saveData|persistSnapshot|localStorage/.test(detailPanelSrc), false)

// ================= 输出 =================
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言`)
  process.exit(0)
}

const width = Math.max(...results.map(r => r.label.length), 10)
console.log('\n人物详情拆解断言（#49 · 属性来历 / 战斗百分比 / 词条汇总 / 丹论）\n')
for (const r of results) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  console.log(`[${mark}] ${r.label.padEnd(width)} ${r.actual}`)
}
const passed = results.length - failures
console.log(`\n${passed}/${results.length} 通过`)
if (failures > 0) {
  console.error(`\n${failures} 条断言失败\n`)
  process.exit(1)
}
console.log('全部通过 ✅\n')
if (skipped) console.log(`（${skipped} 条被 VERIFY_FILTER 跳过）`)
