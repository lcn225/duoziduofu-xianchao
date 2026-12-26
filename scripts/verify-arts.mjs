// 百艺纯函数与 store 底座断言（B11-a1，2026-11-07，《模块七》§11）。
//
// 覆盖：
//   · 配方表完整性（id 唯一 / 凡俗有槽位 / 灵器 baseId 在池内 / 阶位口径）
//   · 熟练度四档（阈值 / 降耗时 / 只缩短总时长）
//   · 进度条（一轮 +45 分钟 / 满则完成）
//   · 扣料（按 type 匹配 / 阶上限 / 先低阶后高阶 / 缺料）
//   · 配方锁（只锁配平会用到的品种）
//   · 产物（凡俗 tier 0；灵器升一阶、带 craftedClone、可合并）
//   · store（推进一轮扣料 + 熟练度 + 已做配方）
//   · 老档迁移（默认不勾 / 补学开局配方 / 幂等）
//
//   node scripts/verify-arts.mjs           完整输出
//   node scripts/verify-arts.mjs --list    只列断言标题
//   VERIFY_FILTER=扣料 node scripts/verify-arts.mjs --quiet
import {
  ARTS,
  RECIPES,
  STARTER_ARTS,
  STARTER_RECIPE_IDS,
  TUNING,
  recipeById,
  recipesOfArt,
  proficiencyOf,
  proficiencyIndex,
  proficiencyCoefOf,
  rollQualityOf,
  consumableQualityCoefOf,
  buildConsumableItem,
  refreshConsumableNames,
  fragmentsNeededOf,
  unlearnedFragmentRecipesOf,
  pickFragmentRecipeOf,
  fragmentPoolOf,
  fragmentPoolsByArtOf,
  entryManualOf,
  entryManualForLocationOf,
  ART_ENTRY_MANUALS,
  ENTRY_MANUAL_EVENT_THRESHOLD,
  FRAGMENT_ARTS_BY_SEGMENT,
  FRAGMENT_TIERS_BY_SEGMENT,
  recipeSecondsOf,
  requiredSecondsOf,
  advanceProgress,
  materialTierCapOf,
  planMaterialsOf,
  craftableCountOf,
  // P62 阶段 D1（2026-11-13）：离线材料账本
  beginOfflineMaterialBag,
  endOfflineMaterialBag,
  offlineMaterialBagActive,
  offlineMaterialBagItems,
  takeOfflineMaterialUnits,
  lockedBaseIdsOf,
  diagnoseArtRecipesOf,
  diagnoseRecipeShortageOf,
  artRecipeOptionsOf,
  upgradedBaseOf,
  buildRecipeOutput,
  buildCraftedItem,
  // B11-a3（2026-11-08）：秘境消耗品的分类与库存排序
  consumableKindOf,
  sortConsumableStock,
  normalizeConsumableOrder,
  effectTextOf
} from '../src/plugins/arts.js'
import { itemById } from '../src/plugins/items.js'
import {
  CONSUMABLE_CATEGORIES,
  addUnits,
  isCraftedClone,
  isStackable,
  normalizeStacks,
  stackKeyOf,
  unitsOf
} from '../src/plugins/stacks.js'
import { state as artsState, getters as artsGetters, actions as artsActions } from '../src/stores/modules/arts.js'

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

/** 造一份假 store：state + getters + actions */
const makeStore = (patch = {}) => {
  const base = artsState()
  const store = {
    arts: base.arts,
    items: [],
    saved: 0,
    savedForce: 0,
    saveData(opts = {}) {
      this.saved += 1
      if (opts.force) this.savedForce += 1
    },
    setDayArtsSelected(arts = []) {
      this.dayArtsSelected = [...arts]
    },
    pushDayLog(text) {
      this.dayLogs = [...(this.dayLogs || []), text]
    },
    gainItem(item) {
      if (!this.items) this.items = []
      this.items.push({ ...item, count: (item.count || 1) })
    }
  }
  Object.assign(store, artsGetters)
  Object.assign(store, artsActions)
  return Object.assign(store, patch)
}

/** 一件底材 */
const mat = (id, baseId, type, tier, count = 1, category = '灵材') => ({
  id,
  baseId,
  name: baseId,
  category,
  type,
  tier,
  count
})

// ================= 一、配方表完整性 =================
check('配方：id 唯一', new Set(RECIPES.map(r => r.id)).size, RECIPES.length)
check(
  '配方：art 都合法',
  RECIPES.every(r => ARTS.includes(r.art)),
  true
)
check(
  '配方：凡俗都有槽位与数值（阶位 1，B2 的杂物 tier 0 未做）',
  RECIPES.filter(r => r.output?.kind === 'crafted').every(r => !!r.slot && !!r.stats && r.tier === 1),
  true
)
check(
  '配方：灵器 baseId 都在物品池里',
  RECIPES.filter(r => r.output?.kind === '灵器').every(r => !!itemById(r.output.baseId)),
  true
)
check(
  '配方：灵器底材阶 = 配方阶（个人产同系列高一阶）',
  RECIPES.filter(r => r.output?.kind === '灵器').every(
    r => Number(itemById(r.output.baseId)?.tier) === Number(r.tier)
  ),
  true
)
check('配方：炼器 12 条（凡俗 3 + 核心 9）', recipesOfArt('forge').length, 12)
check('开局配方：6 条都认得', STARTER_RECIPE_IDS.length, 6)
check('开局配方：都指向存在的配方', STARTER_RECIPE_IDS.every(id => !!recipeById(id)), true)

// ================= 二、熟练度（五档，2026-11-20） =================
check('熟练度：0 经验 = 新手', proficiencyOf(0).name, '新手')
check('熟练度：99 经验仍是新手', proficiencyOf(99).name, '新手')
check('熟练度：100 经验 = 熟练', proficiencyOf(100).name, '熟练')
check('熟练度：500 经验 = 精通', proficiencyOf(500).name, '精通')
check('熟练度：2000 经验 = 大师', proficiencyOf(2000).name, '大师')
check('熟练度：5000 经验 = 宗师', proficiencyOf(5000).name, '宗师')
check(
  '熟练度：下标 0/1/2/3/4',
  [0, 100, 500, 2000, 5000].map(exp => proficiencyIndex(exp)),
  [0, 1, 2, 3, 4]
)
check(
  '熟练度：降耗时 0 / 0 / 10% / 25% / 50%',
  TUNING.proficiency.map(r => r.timeReduction),
  [0, 0, 0.1, 0.25, 0.5]
)
check('熟练度：二阶系数 ×3', proficiencyCoefOf(2), 3)
check('熟练度：三阶系数 ×9', proficiencyCoefOf(3), 9)
check('熟练度：二阶 1500 经验 = 精通', proficiencyOf(1500, 2).name, '精通')
check('熟练度：三阶 4500 经验 = 精通', proficiencyOf(4500, 3).name, '精通')
check('熟练度：二阶 15000 经验 = 宗师（5,000 轮）', proficiencyOf(15000, 2).name, '宗师')
// 每阶都是「从零到宗师 5,000 轮」：经验按阶加权、门槛同系数 ⇒ 互相抵消
const roundsToZong = tier => {
  let exp = 0
  let rounds = 0
  while (proficiencyOf(exp, tier).key !== 'zong' && rounds < 20000) {
    exp += proficiencyCoefOf(tier)
    rounds += 1
  }
  return rounds
}
check('熟练度：一/二/三阶都要 5,000 轮到宗师', [1, 2, 3].map(roundsToZong), [5000, 5000, 5000])
check(
  '熟练度：反哺率 0 / 0 / 10% / 25% / 50%',
  TUNING.proficiency.map(r => r.feedback),
  [0, 0, 0.1, 0.25, 0.5]
)
check('反哺：每日上限 = 3 游戏小时', TUNING.feedbackDailyCapHours, 3)

// 成色 roll（权重顺序 中 → 上 → 极；rng 返回固定值便于断言边界）
check('成色：新手 100% 中', rollQualityOf(0, () => 0.999), '中')
check('成色：熟练 100% 中', rollQualityOf(1, () => 0.999), '中')
check('成色：精通 10% 上（rng 0.95）', rollQualityOf(2, () => 0.95), '上')
check('成色：精通不出极品（表尾也只是上）', rollQualityOf(2, () => 0.999), '上')
check('成色：大师 3% 极（rng 0.98）', rollQualityOf(3, () => 0.98), '极')
check('成色：宗师 8% 极（rng 0.95）', rollQualityOf(4, () => 0.95), '极')
check('成色：宗师 rng 0.61 = 上', rollQualityOf(4, () => 0.61), '上')
check('成色：宗师 rng 0.59 = 中', rollQualityOf(4, () => 0.59), '中')

// 消耗品成色系数（2026-11-20 用户拍板）
check(
  '消耗品成色系数：中 1 / 上 1.15 / 极 1.3',
  ['中', '上', '极'].map(consumableQualityCoefOf),
  [1, 1.15, 1.3]
)
const pillRecipe = RECIPES.find(r => r.output?.kind === '丹药' && Number(r.effect?.value) > 0)
const pillPlain = buildConsumableItem(pillRecipe, { quality: '中' })
const pillFine = buildConsumableItem(pillRecipe, { quality: '上' })
check(
  '消耗品成色：上品效果 = 中品 ×1.15',
  Math.abs(pillFine.effect.value - pillPlain.effect.value * 1.15) < 1e-9,
  true
)
check('消耗品成色：成色进堆叠键（分成两堆）', stackKeyOf(pillFine) !== stackKeyOf(pillPlain), true)
check('消耗品成色：中品描述沿用配方原文', pillPlain.desc, pillRecipe.desc)
check('消耗品成色：上品描述改写成实际效果', pillFine.desc.includes('成色'), true)
const craftedOne = buildRecipeOutput(
  RECIPES.find(r => r.output?.kind === 'crafted'),
  { quality: '极' }
)
check('成色：凡俗杂物恒「中」（没有落点，不拆空堆）', craftedOne.quality, '中')

// ================= 三、进度条 =================
const oneRound = RECIPES.find(r => r.rounds === 1 && r.art === 'forge')
check('耗时：1 轮 = 2700 秒', recipeSecondsOf(oneRound), 2700)
check('耗时：新手下需 2700 秒', requiredSecondsOf(oneRound, 0), 2700)
check('耗时：宗师下只缩短总量（1350 秒）', requiredSecondsOf(oneRound, 5000), 1350)
check('进度：跑半轮没完成', advanceProgress(oneRound, 0, 1350, 0).done, false)
check('进度：跑满一轮完成', advanceProgress(oneRound, 1350, 1350, 0).done, true)
check('进度：宗师下同样一轮完成', advanceProgress(oneRound, 0, 2700, 5000).done, true)
check(
  '进度：完成后进度夹在需求值',
  advanceProgress(oneRound, 0, 99999, 0).progress,
  2700
)

// ================= 四、扣料 =================
const recipeMix = RECIPES.find(r => r.output?.kind === '灵器' && r.inputs.some(i => i.type === '宝晶'))
check('耗料阶上限：凡俗按 1 阶算', materialTierCapOf({ tier: 0 }), 1)
check('耗料阶上限：二阶配方 = 2', materialTierCapOf({ tier: 2 }), 2)

const bagFull = [
  mat('a1', 'jin_1', '金属', 1, 5),
  mat('a2', 'jing_1', '宝晶', 1, 3),
  mat('b1', 'jin_2', '金属', 2, 5)
]
const fullPlan = planMaterialsOf(recipeMix, bagFull)
check('扣料：料齐 = ok', fullPlan.ok, true)
check(
  '扣料：按 type 各取所需（金属 2 / 宝晶 1）',
  fullPlan.plan.map(p => [p.baseId, p.units]).sort(),
  [
    ['jin_1', 2],
    ['jing_1', 1]
  ]
)
check(
  '扣料：**不吃高阶料**（二阶金属没被挑中）',
  fullPlan.plan.some(p => p.baseId === 'jin_2'),
  false
)

const bagLowTierFirst = [
  mat('h1', 'jin_3', '金属', 3, 5),
  mat('l1', 'jin_1', '金属', 1, 5),
  mat('j1', 'jing_1', '宝晶', 1, 5)
]
const lowFirst = planMaterialsOf(recipeMix, bagLowTierFirst)
check(
  '扣料：先低阶后高阶（三阶金属没被挑中）',
  lowFirst.plan.map(p => p.baseId).sort(),
  ['jin_1', 'jing_1']
)

const bagShort = [mat('a1', 'jin_1', '金属', 1, 1), mat('a2', 'jing_1', '宝晶', 1, 3)]
const shortPlan = planMaterialsOf(recipeMix, bagShort)
check('扣料：料不够 = 不 ok', shortPlan.ok, false)
check('扣料：缺料写明 type 与数量', shortPlan.missing[0], { type: '金属', need: 2, have: 1 })

const bagWrongCategory = [mat('x1', 'jin_1', '金属', 1, 5, '灵器')]
check('扣料：只认灵植/灵材（灵器不当底材）', planMaterialsOf(recipeMix, bagWrongCategory).ok, false)

// ================= 五、配方锁 =================
check(
  '配方锁：只锁配平会用到的品种',
  lockedBaseIdsOf(recipeMix, bagFull).sort(),
  ['jin_1', 'jing_1']
)
check('配方锁：没料时不锁东西', lockedBaseIdsOf(recipeMix, []), [])

// ================= 六、产物 =================
const up = upgradedBaseOf('huiguang_1', 1)
check('产物：辉光剑升阶后 = 辉光镇魔剑', up.name, '辉光镇魔剑')
check('产物：升阶后阶位 2', up.tier, 2)

const spiritRecipe = recipeById('forge_huiguang')
const spiritOut = buildRecipeOutput(spiritRecipe)
check('产物：灵器 category 是「灵器」', spiritOut.category, '灵器')
check('产物：灵器阶位 = 配方阶 + 1', spiritOut.tier, 2)
check('产物：灵器带 craftedClone 标记', spiritOut.craftedClone, true)
check('产物：灵器不 roll 词条（否则不能合并）', spiritOut.traits.length, 0)
check('产物：灵器可合并', isCraftedClone(spiritOut) && stackKeyOf(spiritOut).includes('|2|'), true)
check('产物：灵器能装备（有 equipSlot）', !!spiritOut.equipSlot, true)

const trinket = buildCraftedItem(recipeById('jin_zan'), { seq: 1 })
check('产物：凡俗仍是 crafted', trinket.category, 'crafted')
check('产物：凡俗阶位 = 1（仍可回收）', trinket.tier, 1)
check('产物：凡俗可合并', isCraftedClone(trinket), true)

// 同配方两次产物 → 合并键一致
const spiritOut2 = buildRecipeOutput(recipeById('forge_huiguang'))
check('产物：同配方两次合并键一致', stackKeyOf(spiritOut), stackKeyOf(spiritOut2))
check(
  '产物：不同阶不同合并键',
  stackKeyOf(spiritOut) === stackKeyOf(trinket),
  false
)

// ================= 七、store：推进一轮 =================
check('store：没设过排班 → 默认落在灵器配方', makeStore().activeRecipeOf('forge')?.id, 'forge_huiguang')

const store = makeStore()
store.arts.selected = ['forge']
store.arts.activeRecipe = { forge: 'forge_huiguang' }
store.items = [mat('m1', 'jin_1', '金属', 1, 4), mat('m2', 'jing_1', '宝晶', 1, 2)]

const first = store.advanceArtRound('forge')
check('store：第一轮就完成（1 轮配方）', first.completed, true)
check('store：产出辉光镇魔剑', first.product?.name, '辉光镇魔剑')
check('store：扣掉金属 2 件', unitsOf(store.items.find(i => i.id === 'm1')), 2)
check('store：扣掉宝晶 1 件', unitsOf(store.items.find(i => i.id === 'm2')), 1)
check('store：熟练度 +1', store.arts.skill.forge, 1)
check('store：已做配方记下', store.arts.craftedRecipes.includes('forge_huiguang'), true)
check('store：累计产出 +1', store.arts.crafted.forge, 1)
check('store：进度清零', store.arts.progress.forge_huiguang, undefined)

// 缺料时本轮空转（不涨进度、不扣料）
const empty = makeStore()
empty.arts.selected = ['forge']
empty.arts.activeRecipe = { forge: 'forge_huiguang' }
empty.items = []
const blocked = empty.advanceArtRound('forge')
check('store：缺料 blocked = materials', blocked.blocked, 'materials')
check('store：缺料不涨进度', empty.arts.progress.forge_huiguang, undefined)
check('store：缺料熟练度不涨', empty.arts.skill.forge, undefined)

// 没勾选就不做
const off = makeStore()
off.arts.activeRecipe = { forge: 'forge_huiguang' }
check('store：没勾选 → null', off.advanceArtRound('forge'), null)

// 熟练度门槛
const gated = makeStore()
gated.arts.selected = ['forge']
gated.arts.activeRecipe = { forge: 'forge_huiguang' }
gated.arts.knownRecipes = ['forge_huiguang']
gated.items = [mat('m1', 'jin_1', '金属', 1, 4), mat('m2', 'jing_1', '宝晶', 1, 2)]
const gatedRecipe = recipeById('forge_huiguang')
gatedRecipe.skill = 3
check('store：熟练度不够 blocked = skill', gated.advanceArtRound('forge').blocked, 'skill')
gatedRecipe.skill = 0

// 多轮配方：跑一轮不完成
const multi = makeStore()
multi.arts.selected = ['forge']
multi.arts.activeRecipe = { forge: 'forge_huiguang' }
multi.arts.knownRecipes = ['forge_huiguang']
multi.items = [mat('m1', 'jin_1', '金属', 1, 40), mat('m2', 'jing_1', '宝晶', 1, 40)]
const multiRecipe = recipeById('forge_huiguang')
const savedRounds = multiRecipe.rounds
multiRecipe.rounds = 3
const step1 = multi.advanceArtRound('forge')
check('store：3 轮配方跑 1 轮不完成', step1.completed, false)
check('store：进度记到 2700 秒', multi.arts.progress.forge_huiguang, 2700)
check('store：没完成不扣料', unitsOf(multi.items.find(i => i.id === 'm1')), 40)
multiRecipe.rounds = savedRounds

// ================= 七之二、熟练度经验按阶加权 =================
// 二阶配方每轮 +3 经验（§四）；门槛同为 ×3 ⇒ 每阶内仍 5,000 轮
const tier2 = makeStore()
tier2.realmTier = 'foundation'
tier2.arts.unlockedArts = ['alchemy']
tier2.arts.selected = ['alchemy']
tier2.arts.knownRecipes = ['alchemy_xuanyuan']
tier2.arts.activeRecipe = { alchemy: 'alchemy_xuanyuan' }
tier2.items = [mat('c1', 'cao_1', '草', 1, 20), mat('f1', 'hua_1', '花', 1, 20)]
// 图纸门槛（2026-11-28 改口）：二阶以下只吃残页；三阶 = 大师（一阶表 2,000 轮）
check('store：二阶配方不要熟练度门（skill = 0）', recipeById('alchemy_xuanyuan').skill, 0)
check('store：三阶配方要大师（skill = 3）', recipeById('alchemy_xuling').skill, 3)
check('store：三阶炼阵也要大师（豁免已删）', recipeById('array_dajuling').skill, 3)
// 2026-12-26 快办批-2：一阶丹药改名（配方 id 不变 ⇒ 老档 baseId 继续有效）
check('改名：alchemy_juqi = 回气丹', recipeById('alchemy_juqi').name, '回气丹')
check('改名：alchemy_ningshen = 清心丹', recipeById('alchemy_ningshen').name, '清心丹')
check('改名：旧名已不在配方表', RECIPES.some(r => ['聚气丹', '凝神丹'].includes(r.name)), false)
check(
  '改名：回气丹效果 / 原料不变（攻击 +10% · 草×2 + 果×1）',
  [
    recipeById('alchemy_juqi').effect.type,
    recipeById('alchemy_juqi').effect.value,
    recipeById('alchemy_juqi').inputs.map(i => `${i.type}${i.count}`).join('+')
  ].join('|'),
  'attack|0.1|草2+果1'
)
check(
  '改名：清心丹效果 / 原料不变（防御 +10% · 花×2 + 树×1）',
  [
    recipeById('alchemy_ningshen').effect.type,
    recipeById('alchemy_ningshen').effect.value,
    recipeById('alchemy_ningshen').inputs.map(i => `${i.type}${i.count}`).join('+')
  ].join('|'),
  'defense|0.1|花2+树1'
)
const renamedOut = buildConsumableItem(recipeById('alchemy_ningshen'), { tier: 2 })
check('改名：出货名跟配方（清心丹）', renamedOut.name, '清心丹')
const staleStacks = [
  { id: 's1', baseId: 'alchemy_juqi', category: '丹药', name: '聚气丹', tier: 2, quality: '中', count: 3, effect: { type: 'attack', value: 0.1 } },
  { id: 's2', baseId: 'alchemy_ningshen', category: '丹药', name: '凝神丹', tier: 2, quality: '中', count: 1 },
  { id: 's3', baseId: 'x_lingzhi_0007', category: '灵植', name: '养心草', count: 2 }
]
const refreshedNames = refreshConsumableNames(staleStacks)
check('改名刷新：有变更', refreshedNames.changed, true)
check('改名刷新：聚气丹堆 → 回气丹', refreshedNames.list[0].name, '回气丹')
check('改名刷新：凝神丹堆 → 清心丹', refreshedNames.list[1].name, '清心丹')
check(
  '改名刷新：数量 / 阶 / 效果不动',
  [refreshedNames.list[0].count, refreshedNames.list[0].tier, refreshedNames.list[0].effect.value].join('|'),
  '3|2|0.1'
)
check('改名刷新：非消耗品条目不动', refreshedNames.list[2] === staleStacks[2], true)
check('改名刷新：纯函数不改入参', staleStacks[0].name, '聚气丹')
check('改名刷新：幂等（第二次 changed=false）', refreshConsumableNames(refreshedNames.list).changed, false)
tier2.arts.skill.alchemy = 0
const gateFree = tier2.advanceArtRound('alchemy')
check('store：0 经验也能做二阶（不 blocked）', gateFree?.blocked, undefined)
for (let i = 0; i < 3; i += 1) tier2.advanceArtRound('alchemy')
check('store：二阶配方完成一次 +3 经验', tier2.arts.skill.alchemy, 3)
check('store：二阶 1,500 经验 = 精通', proficiencyOf(1500, 2).name, '精通')

// ================= 七之三、道法万物（反哺） =================
const fb = makeStore()
fb.realmTier = 'qi'
fb.gameDay = 5
fb.cultivate = () => {}
fb.arts.unlockedArts = ['forge']
fb.arts.selected = ['forge']
fb.arts.activeRecipe = { forge: 'forge_huiguang' }
fb.arts.knownRecipes = ['forge_huiguang']
fb.items = [mat('m1', 'jin_1', '金属', 1, 99), mat('m2', 'jing_1', '宝晶', 1, 99)]
const fbBase = fb.artFeedbackBaselineOf()
check('反哺：基准速率 = 一阶灵地 × Fit(1.0) × 门控补偿', fbBase > 0, true)
check('反哺：新手档不反哺', fb.grantArtFeedback('forge', 1), 0)
fb.arts.skill.forge = 500 // 一阶精通 = 10%
check('反哺：精通 2 小时 = 基准 ×10% ×2', fb.grantArtFeedback('forge', 2), fbBase * 0.1 * 2)
check('反哺：额度累计 2/3 小时', fb.arts.feedback.hours, 2)
check('反哺：再用 2 小时只吃剩余 1 小时', fb.grantArtFeedback('forge', 2), fbBase * 0.1 * 1)
check('反哺：3 小时额度用完 → 0', fb.grantArtFeedback('forge', 1), 0)
fb.gameDay = 6
check('反哺：跨日额度重置', fb.grantArtFeedback('forge', 1), fbBase * 0.1 * 1)
check(
  '反哺：离线模板一天 = 四艺合计吃 3 小时',
  fb.artFeedbackPerDayOf({ forge: 2, alchemy: 0 }) > 0,
  true
)

// ================= 八、老档迁移 =================
const legacy = makeStore({
  arts: {
    manuals: [],
    knownRecipes: ['su_jin_ring', 'jin_zan', 'jin_chai'],
    selected: ['forge'],
    focus: 100,
    bodyEnabled: false,
    patrolHours: 2,
    crafted: { forge: 12 }
  }
})
check('迁移：老档跑一次 = true', legacy.migrateArtsV2(), true)
check('迁移：版本号变 2', legacy.arts.artsVersion, 2)
check('迁移：默认不勾', legacy.arts.selected, [])
check('迁移：补学灵器配方', legacy.arts.knownRecipes.length, 6)
check('迁移：保留累计产出', legacy.arts.crafted.forge, 12)
check('迁移：幂等（第二次 false）', legacy.migrateArtsV2(), false)

// v4（2026-11-20）：完成次数 → 加权经验，旧档位映射到新同名档 × 阶系数
const v4 = makeStore({
  arts: {
    artsVersion: 3,
    // 已解锁最高阶 = 2 ⇒ 系数 ×3
    knownRecipes: ['forge_huiguang', 'alchemy_xuanyuan'],
    skill: { forge: 30, alchemy: 100, array: 0 }
  }
})
check('迁移v4：跑一次 = true', v4.migrateArtsV4(), true)
check('迁移v4：版本号变 4', v4.arts.artsVersion, 4)
check('迁移v4：旧精通 30 次 → 新精通 500×3', v4.arts.skill.forge, 1500)
check('迁移v4：旧大师 100 次 → 新大师 2000×3', v4.arts.skill.alchemy, 6000)
check('迁移v4：0 次保持 0（不白送经验）', v4.arts.skill.array, 0)
check('迁移v4：幂等（第二次 false）', v4.migrateArtsV4(), false)
check(
  '迁移v4：档位不降（1500 经验按二阶查 = 精通，与旧档一致）',
  proficiencyOf(v4.arts.skill.forge, 2).name,
  '精通'
)

// ================= 九、B11-a2：三艺 / 残页 / 解锁 / 消耗品 =================
check(
  '三艺：炼丹 9 条（3 一阶 + 3 二阶 + 3 三阶）',
  recipesOfArt('alchemy').map(r => r.tier).sort(),
  [1, 1, 1, 2, 2, 2, 3, 3, 3]
)
check(
  '三艺：制符 9 条（3 一阶 + 3 二阶 + 3 三阶）',
  recipesOfArt('talisman').map(r => r.tier).sort(),
  [1, 1, 1, 2, 2, 2, 3, 3, 3]
)
check(
  '三艺：炼阵 9 条（3 一阶 + 3 二阶 + 3 三阶）',
  recipesOfArt('array').map(r => r.tier).sort(),
  [1, 1, 1, 2, 2, 2, 3, 3, 3]
)
check('配方：全表 39 条', RECIPES.length, 39)
check(
  '三艺：消耗品只有丹药 / 符箓 / 阵法三类',
  [
    ...new Set(
      RECIPES.filter(r => CONSUMABLE_CATEGORIES.includes(r.output?.kind)).map(r => r.output.kind)
    )
  ].sort(),
  ['丹药', '符箓', '阵法']
)
check('三艺：二阶配方要 5 张残页', fragmentsNeededOf(recipeById('alchemy_xuanyuan')), 5)
check('三艺：三阶配方要 8 张残页', fragmentsNeededOf(recipeById('alchemy_xuling')), 8)
check('三艺：一阶配方免残页', fragmentsNeededOf(recipeById('alchemy_huixue')), 0)
check(
  '配方：二阶不要熟练度门 / 三阶要大师',
  [recipeById('alchemy_xuanyuan').skill, recipeById('alchemy_xuling').skill, recipeById('array_xiaojuling').skill],
  [0, 3, 0]
)
check('三艺：开局只送炼器', STARTER_ARTS, ['forge'])

// 解锁（#4 批次 2，2026-11-30）：**入门心得**解锁，第一张残页不再解锁
const unlockStore = makeStore()
check('解锁：炼器开局就有', unlockStore.artUnlockedOf('forge'), true)
check('解锁：炼丹开局没有', unlockStore.artUnlockedOf('alchemy'), false)
const lockedFrag = unlockStore.gainRecipeFragment('alchemy_xuanyuan')
check('解锁：没入门的艺不收残页（reason = locked）', lockedFrag.success, false)
check('解锁：没入门的艺残页被拒的原因', lockedFrag.reason, 'locked')
check(
  '解锁：首通图 → 入门心得映射（长岭乡外 / 一线天峡谷 / 炼石废墟）',
  [
    entryManualForLocationOf('changling_xiangwai')?.art,
    entryManualForLocationOf('qingshi_gudao')?.art,
    entryManualForLocationOf('kugu_zhanchang')?.art
  ],
  ['alchemy', 'talisman', 'array']
)
check('解锁：没有对应图的入门心得 = null', entryManualForLocationOf('zhulieren_shankou'), null)
check('解锁：炼器没有入门心得（开局送）', entryManualOf('forge'), null)
check('解锁：三本入门心得都有 id / 名字', Object.values(ART_ENTRY_MANUALS).every(m => !!m.id && !!m.name), true)
check('★解锁：入门心得改「该图累计 30 个事件」后发（2026-12-02）', ENTRY_MANUAL_EVENT_THRESHOLD, 30)

const manualResult = unlockStore.learnEntryManual('alchemy', { source: 'exploration_threshold' })
check('解锁：拿到入门心得 → 解锁该艺', manualResult.ok && unlockStore.artUnlockedOf('alchemy'), true)
check(
  '解锁：心得写进 arts.manuals（不入包）',
  unlockStore.arts.manuals.some(m => m.id === 'entry_manual_alchemy'),
  true
)
check(
  '解锁：解锁即补三张一阶丹方',
  recipesOfArt('alchemy')
    .filter(r => r.tier === 1)
    .every(r => unlockStore.arts.knownRecipes.includes(r.id)),
  true
)
check('解锁：重复学习同一本心得 = already_unlocked', unlockStore.learnEntryManual('alchemy').reason, 'already_unlocked')
let lastFrag = unlockStore.gainRecipeFragment('alchemy_xuanyuan')
check('解锁：入门后残页记到 1/5', unlockStore.arts.recipeFragments.alchemy_xuanyuan, 1)
check('解锁：第一张残页还没学会二阶配方', unlockStore.arts.knownRecipes.includes('alchemy_xuanyuan'), false)
for (let i = 0; i < 4; i += 1) lastFrag = unlockStore.gainRecipeFragment('alchemy_xuanyuan')
check('残页：集齐 5 张自动学会', lastFrag.learned && unlockStore.arts.knownRecipes.includes('alchemy_xuanyuan'), true)
check('残页：一阶配方不收残页', unlockStore.gainRecipeFragment('alchemy_huixue').success, false)
check('残页：已学会的不再收', unlockStore.gainRecipeFragment('alchemy_xuanyuan').success, false)

// P62 第三刀（2026-11-15）：残页池改成「静态池 + 按 knownRecipes 数组缓存」。
// 缓存必须跟着 `push` 失效（只按数组身份缓存会永远返回旧结果）。
const fragPool = unlearnedFragmentRecipesOf(unlockStore.arts.knownRecipes)
check('★残页池不含已学会的配方', fragPool.some(r => r.id === 'alchemy_xuanyuan'), false)
check('★残页池只含需要残页的配方', fragPool.every(r => fragmentsNeededOf(r) > 0), true)
const fragPoolAgain = unlearnedFragmentRecipesOf(unlockStore.arts.knownRecipes)
check('★同数组同长度 → 命中缓存（同一引用）', fragPoolAgain === fragPool, true)
const fragMoved = [...unlockStore.arts.knownRecipes, 'array_juling']
check(
  '★数组长度变了（数组被替换）→ 重算，不含新学会的',
  unlearnedFragmentRecipesOf(fragMoved).some(r => r.id === 'array_juling'),
  false
)
unlockStore.arts.knownRecipes.push('array_juling')
check(
  '★原地 push 学新配方 → 缓存失效、重算',
  unlearnedFragmentRecipesOf(unlockStore.arts.knownRecipes).some(r => r.id === 'array_juling'),
  false
)

// ================= 九之二、#4 批次 2：残页路由 / 在研 / 制作心得 =================
// 目的：A1 按段路由（段内同艺、段间不同、炼器练气段出现）、在研 50% + 10 次保底、
//       制作心得 20 批 = 1 张、残页池只收已解锁艺。
const tier1Alchemy = recipesOfArt('alchemy')
  .filter(r => r.tier === 1)
  .map(r => r.id)
const routeBase = {
  knownRecipes: tier1Alchemy,
  unlockedArts: ['alchemy', 'talisman', 'array', 'forge']
}
const qiPool = fragmentPoolOf({ ...routeBase, realmTier: 'qi' })
check('路由：练气只掉二阶配方残页', qiPool.every(r => Number(r.tier) === 2), true)
check(
  '路由：练气段艺 = 炼丹 / 制符 / 炼器（无炼阵）',
  [...new Set(qiPool.map(r => r.art))].sort(),
  ['alchemy', 'forge', 'talisman']
)
const foundationPool = fragmentPoolOf({ ...routeBase, realmTier: 'foundation' })
check(
  '路由：筑基段 = 二阶 + 三阶',
  foundationPool.every(r => [2, 3].includes(Number(r.tier))),
  true
)
check(
  '路由：筑基段四条艺全开',
  [...new Set(foundationPool.map(r => r.art))].sort(),
  ['alchemy', 'array', 'forge', 'talisman']
)
const corePool = fragmentPoolOf({ ...routeBase, realmTier: 'core' })
check('路由：金丹只掉三阶配方残页', corePool.every(r => Number(r.tier) === 3), true)
check('路由：金丹段没有制符', corePool.some(r => r.art === 'talisman'), false)
check('路由：金丹段有炼阵', corePool.some(r => r.art === 'array'), true)
check(
  '路由：残页池只收已解锁艺（只解锁炼器）',
  [...new Set(fragmentPoolOf({ knownRecipes: [], realmTier: 'qi', unlockedArts: ['forge'] }).map(r => r.art))],
  ['forge']
)
check(
  '路由：段表常量与断言同步',
  [FRAGMENT_ARTS_BY_SEGMENT.qi, FRAGMENT_TIERS_BY_SEGMENT.foundation],
  [['alchemy', 'talisman', 'forge'], [2, 3]]
)
check(
  '路由：宝匣 3 阶 → 二阶配方残页',
  [...new Set(fragmentPoolOf({ ...routeBase, source: 'chest', chestTier: 3 }).map(r => Number(r.tier)))],
  [2]
)
check(
  '路由：宝匣 5 阶 → 三阶配方残页',
  [...new Set(fragmentPoolOf({ ...routeBase, source: 'chest', chestTier: 5 }).map(r => Number(r.tier)))],
  [3]
)
check('路由：宝匣 1 阶没有百艺残页', fragmentPoolOf({ ...routeBase, source: 'chest', chestTier: 1 }), [])

// 在研加权：用固定 rng 序列做确定性断言，再用可复现 LCG 做 50% 统计检验
const seqRng = values => {
  let i = 0
  return () => values[Math.min(i++, values.length - 1)]
}
const focusOpts = {
  knownRecipes: tier1Alchemy,
  unlockedArts: ['alchemy'],
  realmTier: 'qi',
  source: 'insight',
  art: 'alchemy',
  focusByArt: { alchemy: 'alchemy_xuanyuan' }
}
const focusHit = pickFragmentRecipeOf({ ...focusOpts, rng: seqRng([0.1]), pityByArt: {} })
check('在研：50% 命中 → 落在在研配方', [focusHit.recipe.id, focusHit.focusHit], ['alchemy_xuanyuan', true])
const focusMiss = pickFragmentRecipeOf({ ...focusOpts, rng: seqRng([0.9, 0]), pityByArt: {} })
check('在研：没命中 → 落其他配方', [focusMiss.recipe.id !== 'alchemy_xuanyuan', focusMiss.focusHit], [true, false])
const pityFocus = pickFragmentRecipeOf({ ...focusOpts, rng: seqRng([0.9]), pityByArt: { alchemy: 10 } })
check('在研：10 次未中 → 第 11 次必出', [pityFocus.recipe.id, pityFocus.focusHit], ['alchemy_xuanyuan', true])
check(
  '在研：池空（全学完）返回 null',
  pickFragmentRecipeOf({
    knownRecipes: RECIPES.map(r => r.id),
    unlockedArts: ['alchemy'],
    realmTier: 'qi',
    source: 'insight',
    art: 'alchemy'
  }),
  null
)
let seed = 42
const seeded = () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}
let focusHits = 0
const FOCUS_SAMPLES = 2000
for (let i = 0; i < FOCUS_SAMPLES; i += 1) {
  if (pickFragmentRecipeOf({ ...focusOpts, rng: seeded, pityByArt: {} }).focusHit) focusHits += 1
}
check(
  '在研：无保底时约 50% 命中（±3%）',
  Math.abs(focusHits / FOCUS_SAMPLES - 0.5) < 0.03,
  true
)

// store 侧保底计数：连续 10 次未中 → 第 11 次必出
const pityStore = makeStore()
pityStore.arts.unlockedArts = ['alchemy']
pityStore.arts.knownRecipes = [...tier1Alchemy]
pityStore.arts.focusRecipe = { alchemy: 'alchemy_xuanyuan' }
pityStore.arts.focusPity = { alchemy: 0 }
const oldRandom = Math.random
try {
  Math.random = () => 0.9
  for (let i = 0; i < 10; i += 1) {
    pityStore.pickRecipeFragmentId({ source: 'insight', art: 'alchemy', realmTier: 'qi' })
  }
  check('在研：连续 10 次未中 → 保底计数 10', pityStore.arts.focusPity.alchemy, 10)
  const forcedId = pityStore.pickRecipeFragmentId({ source: 'insight', art: 'alchemy', realmTier: 'qi' })
  check('在研：第 11 次必出在研', forcedId, 'alchemy_xuanyuan')
} finally {
  Math.random = oldRandom
}
check('在研：命中后保底归零', pityStore.arts.focusPity.alchemy, 0)
check('在研：设未知配方失败', pityStore.setArtFocus('alchemy', 'nope'), false)
check('在研：设已学会的失败', pityStore.setArtFocus('alchemy', 'alchemy_huixue'), false)
check('在研：清除在研', pityStore.setArtFocus('alchemy', ''), true)
check('在研：清除后为空', pityStore.arts.focusRecipe.alchemy, undefined)
check('在研：重新设上', pityStore.setArtFocus('alchemy', 'alchemy_yangyuan'), true)
check('在研：持久化到 arts.focusRecipe', pityStore.arts.focusRecipe.alchemy, 'alchemy_yangyuan')
check(
  '在研：配方卡带在研标记',
  pityStore.artRecipeViewOf('alchemy').find(e => e.recipe.id === 'alchemy_yangyuan')?.focus,
  true
)

// 字段撞键回归（2026-12-08）：精力 `arts.focus` 必须是数字，在研走 `arts.focusRecipe`。
// 11-30 ~ 12-08 的档把在研写成对象覆盖了精力，新档 Day 页显示 `NaN / 100`。
const focusState = artsState().arts
check('精力：默认值是数字 100', [typeof focusState.focus, focusState.focus], ['number', 100])
check('在研：独立字段 focusRecipe 是对象', typeof focusState.focusRecipe, 'object')
const migrateStore = makeStore()
migrateStore.arts.artsVersion = 4
migrateStore.arts.focus = { alchemy: 'alchemy_yangyuan' } // 脏档：在研占了精力字段
migrateStore.dayLoop = { focus: 88 }
check('迁移 v5：旧对象搬进 focusRecipe', migrateStore.migrateArtsV5(), true)
check('迁移 v5：在研配方保留', migrateStore.arts.focusRecipe.alchemy, 'alchemy_yangyuan')
check('迁移 v5：精力恢复成数字', [typeof migrateStore.arts.focus, migrateStore.arts.focus], ['number', 88])
check('迁移 v5：版本号 5', migrateStore.arts.artsVersion, 5)
check('迁移 v5：重跑 no-op', migrateStore.migrateArtsV5(), false)
const migrateNoLive = makeStore()
migrateNoLive.arts.artsVersion = 4
migrateNoLive.arts.focus = {}
migrateNoLive.migrateArtsV5()
check('迁移 v5：没有实时精力 → 回满 100', migrateNoLive.arts.focus, 100)

// 制作心得：20 个完成批 = 1 张，只落在本艺
const insightStore = makeStore()
insightStore.arts.unlockedArts = ['alchemy']
insightStore.arts.knownRecipes = [...tier1Alchemy]
for (let i = 0; i < 19; i += 1) insightStore.noteCraftCompletion('alchemy')
check('制作心得：19 批还没出', Object.keys(insightStore.arts.recipeFragments).length, 0)
const insightId = insightStore.noteCraftCompletion('alchemy')
check(
  '制作心得：第 20 批出 1 张',
  !!insightId && insightStore.arts.recipeFragments[insightId],
  1
)
check('制作心得：只落在本艺', recipeById(insightId).art, 'alchemy')
check('制作心得：计数归零', insightStore.arts.craftInsight.alchemy, 0)

// 接入在线完成分支：第 20 批出货时给
const craftHook = makeStore()
craftHook.arts.selected = ['forge']
craftHook.arts.activeRecipe = { forge: 'forge_huiguang' }
craftHook.arts.knownRecipes = ['forge_huiguang']
craftHook.arts.craftInsight = { forge: 19 }
craftHook.items = [mat('m1', 'jin_1', '金属', 1, 4), mat('m2', 'jing_1', '宝晶', 1, 2)]
const craftHookOut = craftHook.advanceArtRound('forge')
check(
  '制作心得：接入 advanceArtRound（完成批 +1）',
  craftHookOut.completed && Object.keys(craftHook.arts.recipeFragments).length,
  1
)

// 境界段门：配方阶 = 境界段，不是物品阶
const gateStore = makeStore()
gateStore.arts.unlockedArts = ['forge', 'alchemy', 'array']
gateStore.arts.knownRecipes = [...STARTER_RECIPE_IDS, 'array_juling', 'alchemy_juqi']
gateStore.realmTier = 'qi'
check('境界：练气做不了二阶阵法', gateStore.activeRecipeOf('array'), null)
check('境界：练气能排一阶丹方', gateStore.activeRecipeOf('alchemy')?.id, 'alchemy_juqi')
check('境界：练气选不了二阶阵法', gateStore.setArtRecipe('array', 'array_juling'), false)
gateStore.realmTier = 'foundation'
check('境界：筑基能排二阶阵法', gateStore.activeRecipeOf('array')?.id, 'array_juling')
check('境界：筑基能选二阶阵法', gateStore.setArtRecipe('array', 'array_juling'), true)

// 扣料：三艺按 type 配平，仍守「料阶 ≤ 配方阶」
const alchemyBag = [
  mat('c1', 'cao_1', '草', 1, 3, '灵植'),
  mat('c2', 'cao_2', '草', 2, 3, '灵植'),
  mat('g1', 'guo_1', '果', 1, 2)
]
const juqiPlan = planMaterialsOf(recipeById('alchemy_juqi'), alchemyBag)
check(
  '扣料：炼丹配出草 2 + 果 1',
  juqiPlan.plan.map(p => [p.baseId, p.units]).sort(),
  [
    ['cao_1', 2],
    ['guo_1', 1]
  ]
)
check('扣料：炼丹不吃二阶草', juqiPlan.plan.some(p => p.baseId === 'cao_2'), false)
const arrayBag = [
  mat('t1', 'tu_1', '灵土', 2, 3),
  mat('b1', 'gu_1', '骨材', 2, 2)
]
check('扣料：炼阵二阶骨材可用', planMaterialsOf(recipeById('array_juling'), arrayBag).ok, true)
check(
  '扣料：炼阵缺骨材就不 ok',
  planMaterialsOf(recipeById('array_juling'), [mat('t1', 'tu_1', '灵土', 2, 9)]).ok,
  false
)

// 产物：消耗品形状 / 文案 / 堆叠 / 迁移保全
const pillOut = buildRecipeOutput(recipeById('alchemy_yusui'))
check('产物：丹药 category', pillOut.category, '丹药')
check('产物：丹药阶 = 配方阶 + 1', pillOut.tier, 3)
// 2026-11-08 B11-a3：`heal` → `health`（生命上限）。秘境每层满血重开，
// 「回血」加在满血队伍上是空效果，所以改成 +气血上限，和 buff「气血增加」同口径。
check('产物：丹药效果文案', pillOut.effectText, '每 5 层气血 +25%')
check('产物：丹药效果是 health（不是 heal）', pillOut.effect.type, 'health')
check('产物：老档 heal 文案仍是「气血」', effectTextOf({ type: 'heal', value: 0.15, scope: 'segment' }), '每 5 层气血 +15%')
check('产物：丹药效果走 effectTextOf', effectTextOf(pillOut.effect), pillOut.effectText)
check('产物：丹药可堆叠', isStackable(pillOut), true)
check('产物：丹药合并键带阶', stackKeyOf(pillOut).endsWith('|3'), true)
check('产物：一批出 5 粒（outputCount）', unitsOf(pillOut), 5)
check('产物：符箓一批出 10 张', unitsOf(buildRecipeOutput(recipeById('talisman_jifeng'))), 10)
check('产物：阵法一批 1 件', unitsOf(buildRecipeOutput(recipeById('array_juling'))), 1)

// 回血丹（2026-11-17 战斗模型批）：recover 是**回血**，不是 health（生命上限）；
// 2026-11-28 #4 起三阶差异化 30 / 35 / 40%（读单品 `effect.value`）。
const healPillOut = buildRecipeOutput(recipeById('alchemy_huixue'))
check('回血丹：效果类型 = recover', healPillOut?.effect?.type, 'recover')
check('回血丹：一阶回上限 30%', healPillOut?.effect?.value, 0.3)
check('回血丹：二阶回上限 35%', buildRecipeOutput(recipeById('alchemy_yangyuan'))?.effect?.value, 0.35)
check('回血丹：三阶回上限 40%', buildRecipeOutput(recipeById('alchemy_xuling'))?.effect?.value, 0.4)
check('回血丹：文案 = 每层自动服 1 粒', effectTextOf(healPillOut?.effect), '每层自动服 1 粒，回气血上限 30%')
check('回血丹：一阶配方免残页', fragmentsNeededOf(recipeById('alchemy_huixue')), 0)
check('回血丹：不进三个消耗品槽位（单独自动服）', consumableKindOf(healPillOut), null)
check('回血丹：三阶配方存在（金丹段）', recipeById('alchemy_xuling')?.tier, 3)
check(
  '产物：不同阶不同合并键',
  stackKeyOf(pillOut) === stackKeyOf({ ...pillOut, tier: 2 }),
  false
)
const singlePill = { ...pillOut, count: 1 }
const stackedPills = addUnits([], singlePill, 2)
check('产物：同配方合并成一条 ×2', stackedPills.length === 1 && unitsOf(stackedPills[0]) === 2, true)
check('产物：迁移不把配方产物当「底材已删」清掉', normalizeStacks(stackedPills, () => false).list.length, 1)
check('产物：符箓文案（每层）', buildRecipeOutput(recipeById('talisman_jifeng')).effectText, '每层速度 +10%')
const arrayOut = buildRecipeOutput(recipeById('array_juling'))
check('产物：阵法阶 = 二阶配方 + 1', arrayOut.tier, 3)
check('产物：阵法文案（整趟）', arrayOut.effectText, '整趟攻击 +20%')
check('产物：缚灵阵是负向（敌方）', buildRecipeOutput(recipeById('array_fuling')).effectText, '整趟敌方攻击 −15%')

// ---------- 秘境消耗品：分类与库存排序（B11-a3，2026-11-08） ----------
const stockEntry = (id, tier, count = 1) => ({ itemId: `it_${id}`, baseId: id, name: id, tier, count })
check('消耗品分类：丹药 → potion', consumableKindOf({ category: '丹药' }), 'potion')
check('消耗品分类：符箓 → talisman', consumableKindOf({ category: '符箓' }), 'talisman')
check('消耗品分类：阵法 → array', consumableKindOf({ category: '阵法' }), 'array')
check('消耗品分类：灵器不算消耗品', consumableKindOf({ category: '灵器' }), null)
check('消耗品分类：凡俗不算消耗品', consumableKindOf({ category: 'crafted' }), null)

// 默认 = 阶降序（高阶优先）
const tiersDesc = sortConsumableStock([
  stockEntry('talisman_jifeng', 2),
  stockEntry('talisman_pojun', 3),
  stockEntry('talisman_jingang', 2)
])
check('库存排序：默认阶降序', tiersDesc.map(e => e.tier).join(','), '3,2,2')
check('库存排序：同阶按配方表顺序', tiersDesc.map(e => e.baseId).join(','), 'talisman_pojun,talisman_jifeng,talisman_jingang')

// 玩家调过的顺序优先；新做出来的配方追加在末尾（不打乱已排好的）
const reordered = sortConsumableStock(
  [stockEntry('alchemy_ningshen', 2), stockEntry('alchemy_juqi', 2), stockEntry('alchemy_xuanyuan', 3)],
  ['alchemy_juqi', 'alchemy_ningshen']
)
check('库存排序：玩家顺序优先', reordered[0].baseId, 'alchemy_juqi')
check('库存排序：新配方排在末尾', reordered[2].baseId, 'alchemy_xuanyuan')

// 存档顺序里已经没有的 id 要丢掉
const normalized = normalizeConsumableOrder(
  [stockEntry('alchemy_juqi', 2), stockEntry('alchemy_ningshen', 2)],
  ['alchemy_deleted', 'alchemy_juqi']
)
check('顺序归一：丢掉已删除的配方', normalized.includes('alchemy_deleted'), false)
check('顺序归一：覆盖现存配方', normalized.length, 2)
check('顺序归一：保留玩家顺序', normalized[0], 'alchemy_juqi')

// 迁移 v3：旧丹方残页 1:1 → 炼丹残页
const v2Store = makeStore({
  arts: {
    artsVersion: 2,
    selected: [],
    knownRecipes: [...STARTER_RECIPE_IDS],
    unlockedArts: ['forge'],
    recipeFragments: {}
  },
  pillFragments: { spirit_gathering: 3, thunder_power: 2 }
})
check('迁移 v3：跑一次 true', v2Store.migrateArtsV3(), true)
check('迁移 v3：版本 3', v2Store.arts.artsVersion, 3)
check(
  '迁移 v3：旧残页 1:1 转炼丹残页（5 张）',
  Object.values(v2Store.arts.recipeFragments).reduce((sum, n) => sum + n, 0),
  5
)
check('迁移 v3：清空旧残页字段', Object.keys(v2Store.pillFragments).length, 0)
check('迁移 v3：幂等（第二次 false）', v2Store.migrateArtsV3(), false)

// ================= 十、P62 阶段 D1：离线材料账本（2026-11-13） =================
// 目的：块首建索引后，百艺 / 乡间 / 药浴只改账本、不碰背包；块末一次写回。
const ledgerBag = [
  mat('L1', 'jin_1', '金属', 1, 5),
  mat('L2', 'jin_2', '金属', 2, 4),
  mat('L3', 'jing_1', '宝晶', 1, 3)
]
beginOfflineMaterialBag(ledgerBag)
check('D1：账本生效', offlineMaterialBagActive(), true)
check('D1：账本只收灵植 / 灵材', offlineMaterialBagItems().length, 3)
const ledgerPlan = planMaterialsOf(recipeMix, [])
check('D1：背包传空也能配平（走账本索引）', ledgerPlan.ok, true)
check(
  'D1：吃料顺序与在线一致（先低阶，二阶金属不动）',
  ledgerPlan.plan.map(p => p.baseId).sort(),
  ['jin_1', 'jing_1']
)
check('D1：craftableCountOf 也走账本', craftableCountOf(recipeMix, []), 2)
check('D1：扣料返回 true（调用方别再动 items）', takeOfflineMaterialUnits(ledgerPlan.plan), true)
check(
  'D1：扣料后账本剩余 3 件一阶金属',
  offlineMaterialBagItems().find(item => item.id === 'L1').count,
  3
)
check('D1：扣料后可做份数下降', craftableCountOf(recipeMix, []), 1)
// ⚠ 块内新到货看不见（凡人灵植块末入包）—— 这是有意为之的近似
ledgerBag[0].count = 50
check(
  'D1：块内新到货看不见（账本块内只减不增）',
  offlineMaterialBagItems().find(item => item.id === 'L1').count,
  3
)
const ledgerSpent = endOfflineMaterialBag()
check(
  'D1：块末汇总只含真正吃掉的量',
  ledgerSpent.map(p => [p.id, p.units]).sort(),
  [['L1', 2], ['L3', 1]]
)
check('D1：账本释放', offlineMaterialBagActive(), false)
check(
  'D1：释放后回到在线口径（用传进来的 items）',
  planMaterialsOf(recipeMix, ledgerBag).ok,
  true
)
check('D1：没有账本时扣料返回 false', takeOfflineMaterialUnits(ledgerPlan.plan), false)

// ================= 十一、P62 阶段 D2：批量百艺（2026-11-13） =================
// 目的：`advanceArtDays` 与「逐日调用 advanceArtRound」逐位等价（次数 / 熟练度 / 余料 / 进度）。
const seedArtStore = () => {
  const s = makeStore()
  s.arts.selected = ['forge']
  s.arts.activeRecipe = { forge: 'forge_huiguang' }
  s.arts.knownRecipes = ['forge_huiguang']
  s.items = [mat('m1', 'jin_1', '金属', 1, 40), mat('m2', 'jing_1', '宝晶', 1, 20)]
  return s
}
const perDayArts = seedArtStore()
for (let i = 0; i < 6; i += 1) perDayArts.advanceArtRound('forge', { roundSeconds: 2700 })
const batchArts = seedArtStore()
const batchArtOut = batchArts.advanceArtDays('forge', { hoursPerDay: 0.75, days: 6 })
check('D2：批量与逐日出货次数一致', batchArtOut.completions, perDayArts.arts.crafted.forge)
check('D2：批量与逐日熟练度一致', batchArts.arts.skill.forge, perDayArts.arts.skill.forge)
check(
  'D2：批量与逐日余料一致',
  unitsOf(batchArts.items.find(i => i.id === 'm1')),
  unitsOf(perDayArts.items.find(i => i.id === 'm1'))
)
check(
  'D2：批量与逐日进度一致',
  batchArts.arts.progress.forge_huiguang,
  perDayArts.arts.progress.forge_huiguang
)
// 半轮 × 天数：与逐日一样，完成后多出来的进度丢掉
const halfPerDay = seedArtStore()
for (let i = 0; i < 3; i += 1) halfPerDay.advanceArtRound('forge', { roundSeconds: 1800 })
const halfBatch = seedArtStore()
halfBatch.advanceArtDays('forge', { hoursPerDay: 0.5, days: 3 })
check('D2：半轮批量出货 1 次', halfBatch.arts.crafted.forge, 1)
check('D2：半轮批量与逐日进度一致（1800 秒）', halfBatch.arts.progress.forge_huiguang, 1800)
check('D2：半轮批量与逐日进度逐位相同', halfBatch.arts.progress.forge_huiguang, halfPerDay.arts.progress.forge_huiguang)
// 缺料：天数照走、进度不涨（与在线 blocked = materials 同口径）
const starved = seedArtStore()
starved.items = []
const starvedOut = starved.advanceArtDays('forge', { hoursPerDay: 0.75, days: 6 })
check('D2：缺料不出货', starvedOut.completions, 0)
check('D2：缺料不涨进度', starved.arts.progress.forge_huiguang, undefined)
// 熟练度门：配方要 skill 3，一次没做过 → 整段停工（与 advanceArtRound 的 blocked='skill' 同口径）
const gatedBatch = seedArtStore()
const gatedBatchRecipe = recipeById('forge_huiguang')
gatedBatchRecipe.skill = 3
const gatedBatchOut = gatedBatch.advanceArtDays('forge', { hoursPerDay: 0.75, days: 6 })
gatedBatchRecipe.skill = 0
check('D2：熟练度不够 → 0 次出货', gatedBatchOut.completions, 0)
check('D2：熟练度不够 → 不涨进度', gatedBatch.arts.progress.forge_huiguang, undefined)

// ================= 十二、#38 缺料诊断（2026-12-23） =================
const diagKnown = ['su_jin_ring', 'forge_huiguang', 'forge_lingteng', 'forge_xuanbing_2']
const diagOpts = { knownRecipeIds: diagKnown, realmTier: 'qi' }
const diagShort = diagnoseArtRecipesOf('forge', bagShort, {
  ...diagOpts,
  activeRecipeId: 'forge_huiguang'
})
const diagFull = diagnoseArtRecipesOf('forge', bagFull, {
  ...diagOpts,
  activeRecipeId: 'forge_huiguang'
})
const diagRowOf = (diag, id) => diag.rows.find(row => row.recipeId === id)

check('缺料诊断：只列已学且境界够的配方', diagShort.rows.length, 3)
check('缺料诊断：练气段不列二阶配方', diagShort.rows.some(r => r.recipeId === 'forge_xuanbing_2'), false)
check('缺料诊断：空背包全为 missing', diagnoseArtRecipesOf('forge', [], diagOpts).rows.every(r => r.status === 'missing'), true)
check('缺料诊断：缺料明细带 short', diagRowOf(diagShort, 'su_jin_ring').missing[0], {
  type: '金属',
  need: 2,
  have: 1,
  short: 1
})
check('缺料诊断：缺料文案格式', diagRowOf(diagShort, 'su_jin_ring').shortageText, '金属 1/2')
check('缺料诊断：料齐为 ready、带配方锁品种', diagRowOf(diagFull, 'forge_huiguang').status, 'ready')
check(
  '缺料诊断：配方锁品种与 lockedBaseIdsOf 一致',
  diagRowOf(diagFull, 'forge_huiguang').lockedBaseIds.sort(),
  lockedBaseIdsOf(recipeById('forge_huiguang'), bagFull).sort()
)
check('缺料诊断：分组计数', [diagShort.readyRows.length, diagShort.missingRows.length], [1, 2])
check('缺料诊断：activeRow 命中当前排班', diagShort.activeRow?.recipeId, 'forge_huiguang')
check('缺料诊断：缺料时给可立刻切换的候选', diagShort.alternatives.map(r => r.recipeId), ['forge_lingteng'])
check('缺料诊断：当前可做时不给替代候选', diagFull.alternatives, [])
check('缺料诊断：未传当前配方时无替代候选', diagnoseArtRecipesOf('forge', bagShort, diagOpts).alternatives, [])
check(
  '缺料诊断：与 planMaterialsOf 口径逐条一致',
  diagShort.rows.every(row => (row.status === 'ready') === planMaterialsOf(row.recipe, bagShort).ok),
  true
)
// #54（2026-12-26）：单条诊断（镇守页只看当前排班配方）+ 可做批数（百艺页卡片预估产量）
const diagOneReady = diagnoseRecipeShortageOf(recipeById('forge_lingteng'), bagShort)
const diagOneMissing = diagnoseRecipeShortageOf(recipeById('forge_huiguang'), bagShort)
const diagOneMissingRow = diagRowOf(diagShort, 'forge_huiguang')
check('单条诊断：料齐为 ready、无缺料文案', [diagOneReady.status, diagOneReady.shortageText], [
  'ready',
  ''
])
check(
  '单条诊断：缺料为 missing、带缺料文案',
  [diagOneMissing.status, diagOneMissing.shortageText],
  ['missing', '金属 1/2']
)
check(
  '单条诊断：缺料明细（type/need/have/short）与全量诊断同口径',
  [diagOneMissing.missing, diagOneMissingRow.missing],
  [
    [{ type: '金属', need: 2, have: 1, short: 1 }],
    [{ type: '金属', need: 2, have: 1, short: 1 }]
  ]
)
check('单条诊断：空配方返回 null', diagnoseRecipeShortageOf(null, bagShort), null)
check('可做批数：缺料配方为 0', diagOneMissingRow.batches, 0)
check('可做批数：料齐配方 = craftableCountOf', diagRowOf(diagShort, 'forge_lingteng').batches, 1)
check(
  '可做批数：全量诊断与 craftableCountOf 逐条一致',
  diagFull.rows.every(row => row.batches === craftableCountOf(row.recipe, bagFull)),
  true
)
check(
  '可做批数：ready 的配方至少 1 批、missing 的为 0 批',
  [
    diagFull.rows.filter(r => r.status === 'ready').every(r => r.batches >= 1),
    diagShort.missingRows.every(r => r.batches === 0)
  ],
  [true, true]
)

const optsOfShort = artRecipeOptionsOf(diagShort, row => row.recipe.name)
check('缺料选项：可做排在最前', optsOfShort[0].status, 'ready')
check('缺料选项：可做带 ✓ 前缀', optsOfShort[0].label.startsWith('✓ '), true)
check('缺料选项：缺料带 ✗ 与缺料明细', optsOfShort[1].label, '✗ 缺 金属 1/2 · 素金戒指')
check('缺料选项：保留 value 与 status', optsOfShort.map(o => [o.value, o.status]), [
  ['forge_lingteng', 'ready'],
  ['su_jin_ring', 'missing'],
  ['forge_huiguang', 'missing']
])
check('缺料选项：自定义 labelOf 生效', artRecipeOptionsOf(diagShort, row => `T${row.recipe.tier}`)[0].label, '✓ T1')

// ================= 十三、#38 A 口径：缺料自动取消勾选（2026-12-23） =================
const makeStopStore = items => {
  const s = makeStore()
  s.arts.selected = ['forge']
  s.arts.knownRecipes = [recipeMix.id]
  s.arts.activeRecipe = { forge: recipeMix.id }
  s.items = items
  return s
}
const stopStore = makeStopStore(bagShort)
const stopped = stopStore.stopShortageArtsOf()
check('缺料停排：返回被停条目与缺料明细', stopped.map(s => [s.art, s.recipeId, s.shortageText]), [
  ['forge', recipeMix.id, '金属 1/2']
])
check('缺料停排：自动取消勾选', stopStore.arts.selected, [])
check('缺料停排：同步日循环队列', stopStore.dayArtsSelected, [])
check('缺料停排：写页内停止提示', stopStore.arts.shortageStops.map(s => s.art), ['forge'])
check('缺料停排：在线立刻落盘', stopStore.savedForce, 1)
check('缺料停排：写日循环流水', /已停止排班/.test(stopStore.dayLogs?.[0] || ''), true)

const stopOk = makeStopStore(bagFull)
check('缺料停排：料齐不取消勾选', stopOk.stopShortageArtsOf(), [])
check('缺料停排：料齐不写提示', stopOk.arts.shortageStops, [])

const stopOffline = makeStopStore(bagShort)
stopOffline.stopShortageArtsOf({ offline: true })
check('缺料停排：离线不 force 落盘', stopOffline.savedForce, 0)
check('缺料停排：离线不写在线流水', stopOffline.dayLogs || [], [])

const clearedByRecipe = makeStopStore(bagShort)
clearedByRecipe.arts.shortageStops = [{ art: 'forge', recipeName: '测试', shortageText: '金属 0/2' }]
clearedByRecipe.setArtRecipe('forge', recipeMix.id)
check('提示清理：换配方清掉该艺停止提示', clearedByRecipe.arts.shortageStops, [])

const clearedByEnable = makeStopStore(bagShort)
clearedByEnable.arts.shortageStops = [{ art: 'forge', recipeName: '测试', shortageText: '金属 0/2' }]
clearedByEnable.setArtEnabled('forge', true)
check('提示清理：重新勾选清掉该艺停止提示', clearedByEnable.arts.shortageStops, [])

// ================= 十四、静态扫描：纯函数层不碰 Vue/Pinia =================
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = readFileSync(join(root, 'src/plugins/arts.js'), 'utf8')
check('纯函数层：不 import vue', /from ['"]vue['"]/.test(src), false)
check('纯函数层：不 import pinia', /from ['"]pinia['"]/.test(src), false)
check('纯函数层：不 import store', /stores\//.test(src), false)

// #54（2026-12-26）：配方配置单点化（镇守页只读 + 跳转，百艺页卡片为唯一选择器）
const dayViewSrc = readFileSync(join(root, 'src/views/Day.vue'), 'utf8')
const artsViewSrc = readFileSync(join(root, 'src/views/Arts.vue'), 'utf8')
check('镇守页：不再有配方下拉（无 n-select / setArtRecipe）', /<n-select|setArtRecipe/.test(dayViewSrc), false)
check('镇守页：缺料横幅带去百艺页入口', /goArts\(stop\.art\)/.test(dayViewSrc), true)
check('镇守页：周批与排班行都带有去百艺换配方入口', /goArts\(row\.art\)/.test(dayViewSrc), true)
check('镇守页：只看当前排班配方做单条诊断', /diagnoseRecipeShortageOf/.test(dayViewSrc), true)
check('百艺页：取消排班下拉（无 n-select）', /<n-select/.test(artsViewSrc), false)
check('百艺页：图鉴卡片为唯一选择器', /v-for="entry in view\.cards"/.test(artsViewSrc), true)
check('百艺页：缺料卡排班需确认（弹出 dialog）', /dialog\.warning/.test(artsViewSrc), true)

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
