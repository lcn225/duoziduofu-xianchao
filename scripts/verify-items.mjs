// 物品池 / 20 品阶 / 宝箱 TC 引擎断言（P17 第 2 步）。
//
// 覆盖：
//   · 四池底材的 8 字段、id/series 唯一性、灵气与基阶合法性
//   · 物品 21 个显示档（20 品阶 + 不入品）与排序
//   · 三层标签（每件都有、三阶以上必有顶层、实例带着标签走）
//   · 多本命抽取（同系列不重复、灵气优先不重复）
//   · 七阶宝匣的 TC 引擎（Pick / NoDrop / 掉钱 / 物品 / 特殊道具）
//
// 同参契合度本身（公式 / 关系表方向 / 封顶）在 `verify-harmony.mjs` §0b，
// 这里只验物品池与标签的数据一致性。
//
// 全部常量或固定种子，不做统计断言。
import {
  DEFAULT_QUALITY_WEIGHTS,
  FATE_ELEMENTS,
  FATE_POOL,
  ITEM_CATEGORIES,
  ITEM_POOL,
  KIND_OF_CATEGORY,
  baseSnapshot,
  createItemInstance,
  createStarterPetInstance,
  displayNameOf,
  itemById,
  rollBaseItem,
  rollFateSet,
  rollItemQuality,
  fatesFromRoots,
  clampFateTiers,
  qualityOfBaseOf,
  surfaceNameOf,
  withFixedMaterialQualityOf
} from '../src/plugins/items.js'
// 存档瘦身 C（2026-12-26）：物品静态展示字段落盘剥离 / 读档水合
import {
  hydrateItemDefFieldsOf,
  hydrateItemDefsOnLoadOf,
  stripItemDefsForSaveOf,
  stripItemSaveFieldsOf
} from '../src/plugins/itemCompact.js'
// #8（2026-11-26）：灵材 / 灵植固定成色表（脚本生成，别手改）
import { MATERIAL_QUALITY_BY_BASE } from '../src/plugins/itemQuality.data.js'
import { ITEM_TAGS } from '../src/plugins/itemTags.data.js'
import {
  ITEM_QUALITIES,
  ITEM_TIER_KEYS,
  ITEM_TIER_NAMES,
  ITEM_TIER_RANK,
  chestTierColorClassOf,
  isItemTierAtLeast,
  itemColorClassOf,
  itemTierKey,
  itemTierName,
  splitItemTier
} from '../src/plugins/tiers.js'
import {
  MATERIAL_BOXES,
  MATERIAL_BOX_CATEGORY,
  MATERIAL_BOX_UNITS,
  MAX_BONUS_PICKS,
  SPECIAL_ITEMS,
  TUNING as CHEST_TUNING,
  QI_GATE_LEVELS,
  REALM_BREAK_LEVELS,
  breakthroughChestTierOf,
  chestMaxItemTier,
  chestNodesOf,
  chestOpenPlanOf,
  chestPicksOf,
  clampBonusPicks,
  isMaterialBoxId,
  isMaterialBoxOf,
  materialBoxBaseOf,
  normalizeChestBonusMap,
  openChest,
  openMaterialBoxesOf,
  pickWeighted,
  rollFragment,
  rollItemTierForChest,
  rollMaterialBoxContentsOf
} from '../src/plugins/chest.js'
import { CHEST_TIERS } from '../src/plugins/shop.js'
import {
  EQUIP_SLOT_KEYS,
  EQUIP_SLOT_NAME,
  equipSlotOfType,
  generateEquipment,
  whiteBoardOf
} from '../src/plugins/equipment.js'
import { TRAIT_ENTRIES, TRAIT_WORD_COUNT } from '../src/plugins/equipmentTraits.js'
import { statNameMapping } from '../src/plugins/stats.js'
import {
  compareEquipmentByTierPower,
  isBetterPick,
  offspringEquipScore,
  planAutoEquip,
  playerEquipScore,
  playerEquipSlotOfItem
} from '../src/plugins/autoEquip.js'
import { offspringBarePowerOf } from '../src/plugins/secretRealm.js'
import {
  addHerbs,
  addUnits,
  countUnits,
  herbStackKeyOf,
  herbTotalUnits,
  herbUnitsOf,
  herbUnitsOfQuality,
  gainHerbInto,
  gainInto,
  instanceOf,
  isStackable,
  normalizeHerbStacks,
  normalizeStacks,
  planFromUnits,
  stackKeyOf,
  takeUnits,
  unitsOf
} from '../src/plugins/stacks.js'
import { HERB_MERGE_VERSION, herbToPlantOf, herbs as HERB_DEFS } from '../src/plugins/herbs.js'
import { RECIPES, adoptLegacyCraftedItems, buildCraftedItem } from '../src/plugins/arts.js'
import { QUALITY_COEF, planPoolFill, qualityCoefOfBaseOf } from '../src/plugins/bath.js'
import {
  EXCHANGE_TUNING,
  exchangeBasesOf,
  exchangeRowOf,
  exchangeSourceOptionsOf,
  exchangeStockOf,
  planExchange,
  rollExchangeOutput
} from '../src/plugins/materialExchange.js'
import { isSellable, sellPriceOf, sumRecycle } from '../src/plugins/shop.js'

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
  console.log(`[${ok ? '  ok  ' : ' FAIL '}] ${name}`.padEnd(66), actual)
}
const checkTrue = (name, actual) => check(name, !!actual, true)

const seeded = seed => {
  let s = (Number(seed) >>> 0) || 1
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
const constRng = value => () => value

// ================= 一、四池底材 =================
check('四池类别', ITEM_CATEGORIES.join(','), '灵器,灵兽,灵植,灵材')
check('灵气枚举 7 类', FATE_ELEMENTS.join(','), 'metal,wood,water,fire,earth,beast,vessel')

const REQUIRED_FIELDS = ['id', 'name', 'category', 'type', 'series', 'tier', 'fateElement', 'description']
checkTrue(
  '★每个底材恰好 8 个字段',
  ITEM_POOL.every(item => {
    const keys = Object.keys(item)
    return keys.length === 8 && REQUIRED_FIELDS.every(field => field in item)
  })
)
checkTrue('★id 全局唯一', new Set(ITEM_POOL.map(item => item.id)).size === ITEM_POOL.length)
checkTrue(
  '★同 category + series 下 name 不重复',
  new Set(ITEM_POOL.map(item => `${item.category}:${item.series}:${item.name}`)).size ===
    ITEM_POOL.length
)
checkTrue('★category 都在四池内', ITEM_POOL.every(item => ITEM_CATEGORIES.includes(item.category)))
checkTrue(
  '★tier 都是 1~5 的整数（不带成色）',
  ITEM_POOL.every(item => Number.isInteger(item.tier) && item.tier >= 1 && item.tier <= 5)
)
checkTrue(
  '★fateElement 都在 7 类灵气内',
  ITEM_POOL.every(item => FATE_ELEMENTS.includes(item.fateElement))
)
const catCount = cat => ITEM_POOL.filter(i => i.category === cat).length
checkTrue('每池至少 10 件', ITEM_CATEGORIES.every(cat => catCount(cat) >= 10))
// 2026-10-28 内容裁剪：删 101 件 AI 生成的 n_lingcai（保留 6 件 x_lingcai）→ 575 - 101 = 474
// 2026-11-01 药浴五系配平：新增 20 件灵植（新增灵植20.json）→ 474 + 20 = 494
// 2026-12-22 #46：灵器池新增 4 件原作名品（白狼妖毫符笔 / 云纹环首书刀 / 紫金杵 / 绝影辉光）→ 494 + 4 = 498
check('★物品池总量 = 498', ITEM_POOL.length, 498)
// 《物品池调整-2026-10-20》§D 目标值；灵植 76 + 20 件五系（金/土/水/火 各阶 1 件）= 96。
check('灵器 113 件', catCount('灵器'), 113)
check('灵兽 90 件', catCount('灵兽'), 90)
check('灵植 96 件', catCount('灵植'), 96)
check('灵材 199 件（300 − 101）', catCount('灵材'), 199)
check(
  '全局灵气分布（金/木/水/火/土/兽/器）',
  FATE_ELEMENTS.map(e => ITEM_POOL.filter(i => i.fateElement === e).length).join('/'),
  '91/80/63/61/67/90/46'
)
// P19.5 补丁（items.patch.json）：删 30 / 改 37 / 增 200。
const DELETED_IDS = [
  'x_lingshou_0053', 'x_lingshou_0050', 'x_lingshou_0037', 'x_lingshou_0045', 'x_lingshou_0036',
  'x_lingshou_0049', 'x_lingshou_0038', 'x_lingshou_0029', 'x_lingshou_0048', 'x_lingshou_0042',
  'g_lingzhi_0001', 'g_lingzhi_0002', 'g_lingzhi_0003', 'g_lingzhi_0004', 'g_lingzhi_0005',
  'g_lingzhi_0006', 'g_lingzhi_0007', 'g_lingzhi_0008', 'g_lingzhi_0009', 'g_lingzhi_0010',
  'g_lingzhi_0011', 'g_lingzhi_0012', 'g_lingzhi_0013', 'g_lingzhi_0014', 'g_lingzhi_0015',
  'g_lingzhi_0017', 'g_lingzhi_0018', 'g_lingzhi_0019', 'g_lingzhi_0020', 'g_lingzhi_0021'
]
check('P19.5 删除的 30 件已移出池子', DELETED_IDS.filter(id => itemById(id)).length, 0)
// 2026-10-28：AI 生成的 200 件删 101 件，剩 99 件
check('P19.5 新增灵材 99 件（200 − 101）', ITEM_POOL.filter(i => i.id.startsWith('n_lingcai_')).length, 99)
check(
  'P19.5 改写：青玉剑 → 青玉寒水剑（水）',
  `${itemById('qingyu_sword')?.name}/${itemById('qingyu_sword')?.fateElement}`,
  '青玉寒水剑/water'
)
// 2026-10-21 拍板：9 件兽源灵材保留 type=骨材（探索事件与「T1 给二阶骨材」兜底要靠它），
// 只把灵气从 beast 改走、series 改名。
check(
  'P19.5 改写：兽源内丹保留骨材 type、灵气改器属',
  `${itemById('x_lingcai_0114')?.name}/${itemById('x_lingcai_0114')?.type}/${itemById('x_lingcai_0114')?.fateElement}`,
  '悬灯海蛟灵晶/骨材/vessel'
)
check('骨材仍有 T1 以下兜底（最低二阶）', Math.min(...ITEM_POOL.filter(i => i.type === '骨材').map(i => i.tier)), 2)
// 2026-10-21 拍板：苔/丝两件保留「灵木」type，只改 series/灵气（灵材 type 枚举不含草/藤）。
check('P19.5 改写：苔类保留灵木 type', itemById('g_lingcai_0117')?.type, '灵木')
checkTrue(
  '★同 category + name 唯一（跨池可重名）',
  new Set(ITEM_POOL.map(i => `${i.category}:${i.name}`)).size === ITEM_POOL.length
)
checkTrue('★series 全部非空', ITEM_POOL.every(i => !!i.series))
checkTrue(
  '★每个 category 都覆盖 1~5 阶',
  ITEM_CATEGORIES.every(cat => [1, 2, 3, 4, 5].every(t => ITEM_POOL.some(i => i.category === cat && i.tier === t)))
)
checkTrue(
  '★7 类灵气都有底材（本命抽卡不会无池可抽）',
  FATE_ELEMENTS.every(element => ITEM_POOL.some(item => item.fateElement === element))
)

// 灵植 vs 灵材的边界（《物品池设计方案》§二）：
// 整株活体 → 灵植（草/花/树/藤）；摘下来的部位 → 灵材（花/果/叶）。
const PLANT_TYPES = ['草', '花', '树', '藤']
const MATERIAL_TYPES = ['金属', '宝晶', '灵土', '灵木', '骨材', '花', '果', '叶']
checkTrue(
  '★灵植 type 只有 草/花/树/藤（整株活体）',
  ITEM_POOL.filter(i => i.category === '灵植').every(i => PLANT_TYPES.includes(i.type))
)
checkTrue(
  '★果/叶不再出现在灵植（它们属于灵材的植株部位）',
  ITEM_POOL.filter(i => i.category === '灵植').every(i => !['果', '叶'].includes(i.type))
)
checkTrue(
  '★灵材 type 在 金属/宝晶/灵土/灵木/骨材/花/果/叶 内',
  ITEM_POOL.filter(i => i.category === '灵材').every(i => MATERIAL_TYPES.includes(i.type))
)
checkTrue(
  '★灵材里确实有 花/果/叶 三类植株部位',
  ['花', '果', '叶'].every(type => ITEM_POOL.some(i => i.category === '灵材' && i.type === type))
)

// 兼容入口：开局五件 + 玩家两个本命
const OPENING_IDS = ['taotie_shield', 'wu_li_zhu_yao', 'qingyu_sword', 'jinggang_ci', 'lingteng_shield']
checkTrue('★开局五件都在物品池里', OPENING_IDS.every(id => !!itemById(id)))
checkTrue('★玩家两个本命都在物品池里', ['dao_back_boar', 'taotie_jade'].every(id => !!itemById(id)))
check('itemById 未知 id 返回 null', itemById('no_such_item'), null)
checkTrue(
  '★kind 映射只用旧词表',
  ITEM_POOL.every(item => ['灵兽', '器物', '草木', '杂物'].includes(KIND_OF_CATEGORY[item.category]))
)
check('FATE_POOL 四档都非空', ['low', 'mid', 'high', 'top'].every(q => FATE_POOL[q].length > 0), true)
checkTrue(
  'FATE_POOL 是底材兼容视图（带 id/element/kind）',
  Object.values(FATE_POOL)
    .flat()
    .every(f => f.id && f.element && f.kind)
)

// ================= 二、物品 21 档 =================
check('物品显示档共 21 个', ITEM_TIER_KEYS.length, 21)
check('不入品排最前', ITEM_TIER_KEYS[0], 'none')
check('最后一档 = 五阶极品', ITEM_TIER_KEYS[20], '5极')
check('成色共 4 档', ITEM_QUALITIES.join(','), '下,中,上,极')
check('一阶下品排序 = 1', ITEM_TIER_RANK['1下'], 1)
check('五阶极品排序 = 20', ITEM_TIER_RANK['5极'], 20)
check('不入品排序 = 0', ITEM_TIER_RANK.none, 0)
check('一阶中品显示名', ITEM_TIER_NAMES['1中'], '一阶中品')
check('五阶极品显示名', ITEM_TIER_NAMES['5极'], '五阶极品')
check('itemTierKey(1, 中)', itemTierKey(1, '中'), '1中')
check('itemTierKey(5, 极)', itemTierKey(5, '极'), '5极')
check('itemTierKey(3, none) = 不入品', itemTierKey(3, 'none'), 'none')
check('itemTierKey(9, 极) 封顶五阶', itemTierKey(9, '极'), '5极')
check('split(1中).tier', splitItemTier('1中').tier, 1)
check('split(1中).quality', splitItemTier('1中').quality, '中')
check('split(none).tier', splitItemTier('none').tier, 0)
check('itemTierName(2上)', itemTierName('2上'), '二阶上品')
checkTrue('★四阶极品 ≥ 三阶极品', isItemTierAtLeast('4极', '3极'))
checkTrue('★三阶极品 < 四阶下品', !isItemTierAtLeast('3极', '4下'))
check('空门槛一律通过', isItemTierAtLeast('none', null), true)

// ================= 三、三层标签（B7，2026-10-28）=================
// 六档 affinityOf / isNearName / isNearKind 已删除，判定改由 tagHarmony.js 负责。
check('498 件有标签', Object.keys(ITEM_TAGS).length, 498)
check(
  '★每件物品都能查到标签（物品池 498 = 标签 498）',
  ITEM_POOL.every(item => !!ITEM_TAGS[item.id]) && ITEM_POOL.length === Object.keys(ITEM_TAGS).length,
  true
)
check(
  '★标签 id 没有孤儿（标签表里每件都在物品池）',
  Object.keys(ITEM_TAGS).every(id => !!itemById(id)),
  true
)
check(
  '★三阶以上顶层标签全覆盖',
  ITEM_POOL.filter(item => item.tier >= 3).every(item => ITEM_TAGS[item.id].top.length > 0),
  true
)
check(
  '★标签不重复跨层（同一件物品同一个词只出现一次）',
  Object.values(ITEM_TAGS).every(tags => {
    const all = [...tags.top, ...tags.mid, ...tags.base]
    return new Set(all).size === all.length
  }),
  true
)
check('快照带上标签', baseSnapshot(itemById('dao_back_boar')).tags.top.includes('锋锐'), true)

// ================= 四、底材 → 实例 =================
const xuanbing = itemById('xuanbing_1')
const snap = baseSnapshot(xuanbing)
check('快照带 baseId', snap.baseId, 'xuanbing_1')
check('快照带 kind', snap.kind, '器物')
check('底材显示名', displayNameOf(xuanbing, 'none'), '不入品【寒冰刺】')
check('实例显示名', displayNameOf(xuanbing, '极'), '一阶极品【寒冰刺】')
const inst = createItemInstance(xuanbing, { quality: '极', instanceId: 'inst_test', rng: seeded(3) })
check('实例 id', inst.instanceId, 'inst_test')
check('实例指回底材', inst.baseId, 'xuanbing_1')
check('实例品阶键', inst.tierKey, '1极')
// 2026-10-23 P36：面板 = 白板 5 + 主属性 6.8~9.2，再乘词条乘区
checkTrue('实例白板+主属性（攻击 ≥ 11.8）', inst.stats?.attack >= 11.8)
check('实例带主属性', typeof inst.mainStats?.attack, 'number')
check('实例带副属性·速度', inst.subStats?.speed, 1)
check('极品 = 3 条词条', inst.traits?.length, 3)
check('灵器实例映射到武器槽', inst.equipSlot, 'weapon')
check('灵器实例带品质信息', inst.qualityInfo?.name, '极品')
check('实例位置默认背包', inst.location, 'inventory')

// 灵兽 → 灵宠（同一件物品三个身份，《模块一》§9.1）
const beastInst = createItemInstance(itemById('boar_2'), { quality: '中', instanceId: 'inst_beast', petLevel: 1 })
check('灵兽实例转成灵宠', beastInst.type, 'pet')
check('灵兽实例保留物种', beastInst.species, '妖兽')
check('灵兽实例成色→品阶', beastInst.rarity, 'spiritual')
// P25（2026-11-16）：面板 = 白板(T2) × 成色中 1.5 × 本体乘区（1 级 = 1.0）
//   白板 T2 = 生命 1280 / 攻 64 / 防 25.6（白板 T1 已 ×10）
//   生命 round(1280 × 1.5) = 1920；攻击 64 × 1.5 = 96；防御 25.6 × 1.5 = 38.4；速度 9 + 2 = 11
check('灵兽面板·生命 1920', beastInst.combatAttributes?.health, 1920)
check('灵兽面板·攻击 96', beastInst.combatAttributes?.attack, 96)
check('灵兽面板·防御 38.4', beastInst.combatAttributes?.defense, 38.4)
check('灵兽面板·速度 11', beastInst.combatAttributes?.speed, 11)
check('灵兽显式传 1 级', beastInst.level, 1)
check('灵兽初始经验 0（P43）', beastInst.xp, 0)
// 零散 #3（2026-11-16）：不传 petLevel → 按品阶给初始等级（二阶 = 5）；所有获取渠道共用
const beastDefault = createItemInstance(itemById('boar_2'), { quality: '中' })
check('灵兽默认初始等级·二阶 = 5', beastDefault.level, 5)
check('灵兽默认面板按 5 级算（生命 round(1280 × 1.5 × 1.5) = 2880）', beastDefault.combatAttributes?.health, 2880)
// 2026-11-03：新实例必须带 petVersion，否则 migratePetsV2 读档时把整批新灵兽打回 Lv.1
check('灵兽实例带 petVersion（防读档重置）', beastInst.petVersion, 1)
// 2026-10-28 同参标签资料包拍板、2026-12-22 补落地：老种 → 穿山鼬 + 4 件占位描述补齐
check('灵兽 x_lingshou_0032 已改名穿山鼬', itemById('x_lingshou_0032')?.name, '穿山鼬')
check('物品池无「老种」', ITEM_POOL.some(b => b.name === '老种'), false)
// 2026-12-22 用户拍板 A：补落 2026-10-28 原定案 tier 1 → 3（仅新产出；老档实例不动阶位）
check('穿山鼬 tier = 3（2026-10-28 定案补落）', itemById('x_lingshou_0032')?.tier, 3)
check('穿山鼬三阶顶层标签满足硬约束', ITEM_TAGS['x_lingshou_0032']?.top?.length > 0, true)
check('穿山鼬新实例默认初始等级 = 10（三阶）', createItemInstance(itemById('x_lingshou_0032')).level, 10)
check(
  'x_lingshou_0032 描述已补物种',
  itemById('x_lingshou_0032')?.description,
  '形如鼬鼠，爪尖如锥，一爪可裂甲破阵，专破防御与幻阵。'
)
check(
  'x_lingshou_0035 描述已补物种',
  itemById('x_lingshou_0035')?.description,
  '形如巨猿，金毛如针，御风攀岩如履平地。'
)
check(
  'x_lingshou_0059 描述已补物种',
  itemById('x_lingshou_0059')?.description,
  '形如巨龟，背甲如山，能负千斤而行，性温顺。'
)
check(
  'x_lingshou_0074 描述已补物种',
  itemById('x_lingshou_0074')?.description,
  '形如小狐，额生光纹，夜行如灯，性机警。'
)
// 2026-12-22 #46 第二节：4 件原作名品入池（同阶普通灵器）+ 镇尸铜钱描述对齐
const NAME_ITEMS = {
  bailang_fubi: ['白狼妖毫符笔', 1],
  yunwen_shudao: ['云纹环首书刀', 1],
  zijin_chu: ['紫金杵', 1],
  jueying_huiguang: ['绝影辉光', 2]
}
check(
  '名品入池：四件都在池内且阶位正确（3 件一阶 + 绝影辉光二阶）',
  Object.entries(NAME_ITEMS)
    .map(([id, [name, tier]]) => `${itemById(id)?.name}:${tier}`)
    .join(' / '),
  Object.values(NAME_ITEMS)
    .map(([name, tier]) => `${name}:${tier}`)
    .join(' / ')
)
check('名品入池：紫金杵新器型「杵」落武器槽', equipSlotOfType(itemById('zijin_chu')?.type), 'weapon')
check('名品入池：镇尸铜钱描述不再套模板（玄奥法纹 / 专克尸鬼道）', /玄奥法纹/.test(itemById('x_lingqi_0132')?.description ?? ''), true)
const beastLv6 = createItemInstance(itemById('boar_2'), { quality: '中', petLevel: 6 })
// 6 级小境界乘数 = 1.6：生命 round(1280 × 1.5 × 1.6) = 3072
check('灵兽按初始等级出面板（6 级 = 3072 血）', beastLv6.combatAttributes?.health, 3072)

check('成色 roll：0 → 下', rollItemQuality(constRng(0)), '下')
check('成色 roll：0.99 → 极', rollItemQuality(constRng(0.99)), '极')
check('成色权重合计 = 1', Object.values(DEFAULT_QUALITY_WEIGHTS).reduce((a, b) => a + b, 0), 1)

// ================= 四·二、装备生成（P36 第 1 步，2026-10-23） =================
// 真源：《装备系统》§四（白板）/§5.2（副属性）/§5.3（主属性分配）/§6.1（词条数）。
check('装备槽收敛到 5 个', EQUIP_SLOT_KEYS.length, 5)
checkTrue('5 个槽都有中文名', EQUIP_SLOT_KEYS.every(key => !!EQUIP_SLOT_NAME[key]))

const HEADWEAR_IDS = ['crown_qingyu', 'crown_zixia', 'zan_baiyu', 'crown_taotie', 'zan_lingyu']
checkTrue('★头饰 5 件都在池里', HEADWEAR_IDS.every(id => !!itemById(id)))
checkTrue('★头饰 冠/簪 → head 槽', HEADWEAR_IDS.every(id => equipSlotOfType(itemById(id).type) === 'head'))

const T1_SWORD = { slot: 'weapon', type: '飞剑', tier: 1, quality: '下', series: 'verify_sword' }
const sword1 = generateEquipment(T1_SWORD)
check('白板·T1 武器攻击 = 5', sword1.whiteBoard.attack, 5)
checkTrue('主属性·T1 武器 6.8~9.2', sword1.mainStats.attack >= 6.8 && sword1.mainStats.attack <= 9.2)
check(
  '主属性确定性：换 rng 不变',
  generateEquipment({ ...T1_SWORD, rng: seeded(99) }).mainStats.attack,
  sword1.mainStats.attack
)
check('副属性·T1 武器速度 = 1', sword1.subStats.speed, 1)
check('下品 = 0 条词条', sword1.traits.length, 0)
checkTrue('词条不进 stats（乘区已并进攻击）', !('attackPct' in sword1.stats))

const armor5 = generateEquipment({ slot: 'body', type: '袍', tier: 5, quality: '中', series: 'verify_armor', rng: seeded(1) })
// P42（2026-10-25）：白板从线性 ×1/2/3/4/5 改成几何 ×3/阶
//   防具 T5 防御 4 × 81 = 324、生命 30 × 81 = 2430
check('白板·T5 防具防御 = 324', armor5.whiteBoard.defense, 324)
check('白板·T5 防具生命 = 2430', armor5.whiteBoard.health, 2430)
const sword5 = generateEquipment({ slot: 'weapon', type: '飞剑', tier: 5, quality: '中', series: 'verify_sword' })
check('白板·T5 武器攻击 = 405（5 × 3⁴）', sword5.whiteBoard.attack, 405)
check('白板几何：T2 武器 = 15', whiteBoardOf('weapon', 2).attack, 15)
checkTrue(
  '双主属性·T5 防具各 27.0~36.6',
  armor5.mainStats.defense >= 27 && armor5.mainStats.defense <= 36.6 &&
    armor5.mainStats.health >= 27 && armor5.mainStats.health <= 36.6
)
check('副属性·T5 防具生命 = 15', armor5.subStats.health, 15)

check('中品 → 1 条词条', generateEquipment({ ...T1_SWORD, quality: '中', rng: seeded(5) }).traits.length, 1)
check('上品 → 2 条词条', generateEquipment({ ...T1_SWORD, quality: '上', rng: seeded(5) }).traits.length, 2)
check('极品 → 3 条词条', generateEquipment({ ...T1_SWORD, quality: '极', rng: seeded(5) }).traits.length, 3)

// 2026-11-16（P25）：**成色乘区** —— statMod 乘进「白板 + 主属性 + 副属性」，
// 词条再叠在上面。用 T5 武器放大数值、关掉词条，只看乘区本身。
// 下 1.0 / 中 1.5 / 上 2.0 / 极 2.5（`EQUIPMENT_QUALITIES.statMod`）。
const qWeapon = q =>
  generateEquipment({ slot: 'weapon', type: '飞剑', tier: 5, quality: q, series: 'verify_sword', withTraits: false }).stats
const qDown = qWeapon('下')
const ratioOf = q => qWeapon(q).attack / qDown.attack
checkTrue('★成色乘区·中品 ≈ 下品 ×1.5', Math.abs(ratioOf('中') - 1.5) < 0.01)
checkTrue('★成色乘区·上品 ≈ 下品 ×2.0', Math.abs(ratioOf('上') - 2.0) < 0.01)
checkTrue('★成色乘区·极品 ≈ 下品 ×2.5', Math.abs(ratioOf('极') - 2.5) < 0.01)
checkTrue('★同阶极品攻击 > 下品 2 倍（成色有体感）', qWeapon('极').attack > qDown.attack * 2)

let duplicateStatKeys = false
let legendaryConditional = false
for (let s = 1; s <= 200; s += 1) {
  const eq = generateEquipment({ slot: 'weapon', type: '飞剑', tier: 5, quality: '极', series: 'x', rng: seeded(s) })
  const keys = eq.traits.flatMap(t => t.statKeys)
  if (new Set(keys).size !== keys.length) duplicateStatKeys = true
  if (eq.traits.some(t => t.quality === '传说' && t.category === 'B')) legendaryConditional = true
}
checkTrue('★词条按 stat key 去重（200 次 roll）', !duplicateStatKeys)
checkTrue('★传说位不出条件克制类（200 次 roll）', !legendaryConditional)
checkTrue('面板 key 都有中文名', Object.keys(inst.stats).every(key => !!statNameMapping[key]))

const traitWords = category =>
  TRAIT_ENTRIES.filter(entry => entry.category === category).reduce((sum, entry) => sum + entry.words.length, 0)
check('词条表 90 词', TRAIT_WORD_COUNT, 90)
check('A 纯增益 52 词', traitWords('A'), 52)
check('B 条件克制 12 词', traitWords('B'), 12)
check('C 复合 17 词', traitWords('C'), 17)
check('D 无映射 9 词（不进 roll 池）', traitWords('D'), 9)
checkTrue('D 类 pool=false', TRAIT_ENTRIES.filter(e => e.category === 'D').every(e => e.pool === false))

// ================= 四·三、一键装备（P36 /《装备系统》§12.1） =================
// 真源：§12.1 评分公式 + 选装规则；《模块二》§15.4 分配顺序（强者先挑）。
const mkEquip = (id, stats, quality = '中', extra = {}) => ({
  id,
  name: id,
  category: '灵器',
  type: '飞剑',
  tier: 1,
  quality,
  stats,
  ...extra
})

// --- 评分公式 ---
check('评分：攻10/速2/防5/命30 = 20.5', playerEquipScore({ attack: 10, speed: 2, defense: 5, health: 30 }), 20.5)
check(
  '评分：暴击 10% 乘进攻侧',
  playerEquipScore({ attack: 10, speed: 2, defense: 5, health: 30, critRate: 0.1 }),
  22.45
)
check(
  '评分：最终减伤 5% 乘防御侧',
  playerEquipScore({ attack: 0, speed: 0, defense: 5, health: 30, finalDamageReduce: 0.05 }),
  7.88
)
checkTrue('★子嗣评分不吃暴击/闪避', offspringEquipScore({ attack: 10, speed: 2, defense: 5, health: 30, critRate: 0.5, dodgeRate: 0.5 }) === 20.5)
check('子嗣评分四条属性 = 20.5', offspringEquipScore({ attack: 10, speed: 2, defense: 5, health: 30 }), 20.5)

// --- 槽位判定 ---
check('槽位：灵器中文 type → 武器', playerEquipSlotOfItem({ category: '灵器', type: '飞剑' }), 'weapon')
check('槽位：炼器产物 slot 直接用', playerEquipSlotOfItem({ slot: 'head', type: 'head' }), 'head')
check('槽位：材料不进装备槽', playerEquipSlotOfItem({ category: '灵材', type: '木' }), null)

// --- 同分裁决 ---
// P60 起 `isBetterPick` 的 `scoreOf` 收**整件**（子嗣侧要按器型乘专精系数），
// 桂冈侧包一层取 stats。
const playerScoreOf = item => playerEquipScore(item?.stats)
checkTrue('分高者胜', isBetterPick(mkEquip('a', { attack: 10 }), mkEquip('b', { attack: 5 }), playerScoreOf))
checkTrue('同分比成色', isBetterPick(mkEquip('a', { attack: 10 }, '极'), mkEquip('b', { attack: 10 }, '中'), playerScoreOf))
checkTrue('同分同成色不换', !isBetterPick(mkEquip('a', { attack: 10 }), mkEquip('b', { attack: 10 }), playerScoreOf))
checkTrue('低分不换（不降级）', !isBetterPick(mkEquip('a', { attack: 1 }), mkEquip('b', { attack: 10 }), playerScoreOf))

// --- 桂冈 ---
const planGang = planAutoEquip({
  items: [mkEquip('w1', { attack: 5 }), mkEquip('w2', { attack: 20 })],
  level: 1,
  equippedArtifacts: {},
  children: []
})
check('桂冈：选高分那把', planGang.player[0]?.item.id, 'w2')
check('桂冈：没选上的留在背包', planGang.items.map(i => i.id).join(','), 'w1')

const planKeep = planAutoEquip({
  items: [mkEquip('w1', { attack: 5 })],
  level: 1,
  equippedArtifacts: { weapon: mkEquip('w0', { attack: 30 }) },
  children: []
})
check('桂冈：身上更好就不换', planKeep.player.length, 0)

const planSwap = planAutoEquip({
  items: [mkEquip('w1', { attack: 30 })],
  level: 1,
  equippedArtifacts: { weapon: mkEquip('w0', { attack: 5 }) },
  children: []
})
check('桂冈：换下的回背包', planSwap.items.map(i => i.id).join(','), 'w0')

check(
  '桂冈：锁住的候选不参与',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 30 }, '中', { baseId: 'sword_x' })],
    level: 1,
    equippedArtifacts: {},
    lockedSpecies: ['sword_x'],
    children: []
  }).player.length,
  0
)
check(
  '桂冈：身上锁住的不被替换',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 30 })],
    level: 1,
    equippedArtifacts: { weapon: mkEquip('w0', { attack: 1 }, '中', { baseId: 'sword_y' }) },
    lockedSpecies: ['sword_y'],
    children: []
  }).player.length,
  0
)
check(
  '桂冈：境界不够不穿',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 30 }, '中', { requiredRealm: 10 })],
    level: 3,
    equippedArtifacts: {},
    children: []
  }).player.length,
  0
)

// --- 子嗣 ---
const mkChild = (id, realmLevel, extra = {}) => ({
  id,
  name: id,
  hasRoot: true,
  realmLevel,
  status: 'alive',
  birthTime: 0,
  equipment: null,
  ...extra
})

/** 桂冈已经穿满且更强 —— 子嗣的断言要先把 5 槽占住，否则桂冈会先把背包里的好件挑走 */
const GANG_FULL = {
  weapon: mkEquip('gw', { attack: 999 }),
  body: mkEquip('gb', { defense: 999, health: 999 })
}

check(
  '子嗣：练气穿不上 3 阶',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 40 }, '中', { tier: 3 })],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [mkChild('c1', 3)]
  }).offspring.length,
  0
)
check(
  '子嗣：练气二层起才分配（练气一层不穿）',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 40 })],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [mkChild('c1', 1)]
  }).offspring.length,
  0
)
check(
  '★子嗣：境界高的先挑',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 40 })],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [mkChild('c_weak', 2), mkChild('c_strong', 5)]
  }).offspring[0]?.childId,
  'c_strong'
)
// 2026-12-25 拍板：分配顺序改按裸装战力降序（不含装备），替代纯境界降序。
check(
  '★子嗣：裸装战力优先 —— 同境界单灵根压过五灵根',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 40 })],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [
      mkChild('c_five', 5, { rootCount: 5, birthTime: 1 }),
      mkChild('c_single', 5, { rootCount: 1, birthTime: 2 })
    ]
  }).offspring[0]?.childId,
  'c_single'
)
check(
  '★子嗣：裸装战力优先 —— 练气 8 层单灵根压过练气 10 层五灵根',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 40 })],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [
      mkChild('c_lv10_five', 10, { rootCount: 5 }),
      mkChild('c_lv8_single', 8, { rootCount: 1 })
    ]
  }).offspring[0]?.childId,
  'c_lv8_single'
)
checkTrue(
  '子嗣：裸装战力单灵根 > 五灵根（同境界同本命）',
  offspringBarePowerOf(mkChild('a', 5, { rootCount: 1 })) >
    offspringBarePowerOf(mkChild('b', 5, { rootCount: 5 }))
)
check(
  '子嗣：裸装战力同分退回出生时间（早者先挑）',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 40 })],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [
      mkChild('c_late', 5, { rootCount: 1, birthTime: 100 }),
      mkChild('c_early', 5, { rootCount: 1, birthTime: 1 })
    ]
  }).offspring[0]?.childId,
  'c_early'
)
check(
  '子嗣：攻/防两槽各一件',
  planAutoEquip({
    items: [
      mkEquip('w1', { attack: 20 }),
      { id: 'b1', name: 'b1', category: '灵器', type: '袍', tier: 1, quality: '中', stats: { defense: 10, health: 30 } }
    ],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [mkChild('c1', 3)]
  }).offspring.length,
  2
)
check(
  '子嗣：换下的回背包',
  planAutoEquip({
    items: [mkEquip('w1', { attack: 40 })],
    level: 1,
    equippedArtifacts: GANG_FULL,
    children: [mkChild('c1', 3, { equipment: { weapon: mkEquip('w0', { attack: 1 }), body: null } })]
  }).items.map(i => i.id).join(','),
  'w0'
)
check(
  '一键装备：材料原样留着',
  planAutoEquip({
    items: [{ id: 'm1', category: '灵材', type: '木' }],
    level: 1,
    equippedArtifacts: {},
    children: []
  }).items.length,
  1
)

// ================= 五、多本命 =================
const fateRng = seeded(7)
const fates = rollFateSet({ count: 5, rng: fateRng })
check('抽 5 件本命', fates.length, 5)
check('★本命同系列不重复', new Set(fates.map(f => `${f.category}:${f.series}`)).size, 5)
checkTrue('本命允许灵气重复（灵根 = 去重集合）', new Set(fates.map(f => f.fateElement)).size <= 5)
checkTrue('本命快照带 kind', fates.every(f => !!f.kind))

// ★核心口径（2026-10-19）：先定本命，再查表判断灵根；3 件木系本命 = 单木灵根
const woodPool = ITEM_POOL.filter(item => item.fateElement === 'wood').filter(
  (item, index, arr) => arr.findIndex(other => other.series === item.series) === index
)
const woodFates = rollFateSet({ count: 3, rng: constRng(0), pool: woodPool.slice(0, 3) })
check('★3 件木系本命', woodFates.length, 3)
check('★3 件木系本命 → 单木灵根', new Set(woodFates.map(f => f.fateElement)).size, 1)

// 压阶：只换同灵气的低阶底材，灵根集合不变
const clamped = clampFateTiers({
  fates: [baseSnapshot(itemById('taotie_jade')), baseSnapshot(itemById('qingmu_2'))],
  maxTier: 2,
  rng: constRng(0)
})
checkTrue('压阶：全部 ≤2 阶', clamped.every(f => f.tier <= 2))
check('压阶：灵气不变', clamped.map(f => f.fateElement).join(','), 'vessel,wood')
check('抽 1 件本命', rollFateSet({ count: 1, rng: seeded(3) }).length, 1)
check('抽 0 件本命返回空', rollFateSet({ count: 0, rng: seeded(3) }).length, 0)

// P17 修正（2026-10-19）：本命品阶上限（是上限，不是保底）
const capped5 = rollFateSet({ count: 5, maxTier: 1, rng: seeded(7) })
check('★五灵根本命全部 ≤1 阶', capped5.every(f => f.tier <= 1), true)
check('★五灵根仍能抽满 5 件（1 阶池子够）', capped5.length, 5)
check('★上限不是保底：单件 maxTier=5、rng 0 → 1 阶', rollFateSet({ count: 1, maxTier: 5, rng: constRng(0) })[0].tier, 1)
check('四灵根上限 2 阶', rollFateSet({ count: 4, maxTier: 2, rng: seeded(7) }).every(f => f.tier <= 2), true)

// 老档迁移：按 roots 稳定补齐（不重掷）
const migratedFates = fatesFromRoots({
  roots: ['water', 'fire', 'wood', 'beast', 'vessel'],
  maxTier: 1,
  seed: 'c_legacy_iron'
})
check('老档补齐：数量 = roots 数量', migratedFates.length, 5)
check(
  '老档补齐：属性 = roots',
  [...new Set(migratedFates.map(f => f.fateElement))].sort().join(','),
  ['water', 'fire', 'wood', 'beast', 'vessel'].sort().join(',')
)
check('老档补齐：全部 ≤1 阶', migratedFates.every(f => f.tier <= 1), true)
check(
  '老档补齐：稳定（同 seed 同结果）',
  fatesFromRoots({
    roots: ['water', 'fire', 'wood', 'beast', 'vessel'],
    maxTier: 1,
    seed: 'c_legacy_iron'
  })
    .map(f => f.id)
    .join(','),
  migratedFates.map(f => f.id).join(',')
)
checkTrue('★tier 区间可收窄', rollBaseItem({ minTier: 3, maxTier: 3, rng: seeded(1) }).tier === 3)
checkTrue(
  '★excludeSeries 生效',
  (() => {
    const banned = new Set(['灵兽:boar'])
    return rollBaseItem({ category: '灵兽', excludeSeries: banned, rng: seeded(1) }).series !== 'boar'
  })()
)

// ================= 六、宝箱 TC 引擎 =================
check('宝匣价格表 7 阶', CHEST_TIERS.length, 7)
check('一阶匣 Pick = 5', CHEST_TUNING.picks[1], 5)
check('五阶匣 Pick = 5', CHEST_TUNING.picks[5], 5)
check('六阶匣 Pick = 6', CHEST_TUNING.picks[6], 6)
check('七阶匣 Pick = 6', CHEST_TUNING.picks[7], 6)
check('六阶匣最高物品基阶封顶五阶', chestMaxItemTier(6), 5)
check('七阶匣最高物品基阶封顶五阶', chestMaxItemTier(7), 5)
check('一阶匣最高物品基阶 = 1', chestMaxItemTier(1), 1)

// ---------- R15 突破赠礼（2026-12-02 接线；外功不发、元婴未落地）----------
check('突破赠礼：练气门槛层号 3/6/9', QI_GATE_LEVELS.join(','), '3,6,9')
check('突破赠礼：大境界层号 10/20', REALM_BREAK_LEVELS.join(','), '10,20')
check(
  '★突破赠礼：练气小境界 = 一阶',
  [1, 2, 4, 5, 7, 8].map(breakthroughChestTierOf).join(','),
  '1,1,1,1,1,1'
)
check(
  '★突破赠礼：练气门槛 = 二阶',
  QI_GATE_LEVELS.map(breakthroughChestTierOf).join(','),
  '2,2,2'
)
check(
  '★突破赠礼：练气→筑基 = 四阶',
  breakthroughChestTierOf(10),
  4
)
check(
  '★突破赠礼：筑基小境界 = 三阶（含 14/17/20 段内小门）',
  Array.from({ length: 9 }, (_, i) => breakthroughChestTierOf(11 + i)).join(','),
  '3,3,3,3,3,3,3,3,3'
)
check(
  '★突破赠礼：筑基→金丹 = 四阶',
  breakthroughChestTierOf(20),
  4
)
check(
  '★突破赠礼：金丹小境界 = 四阶（2026-12-02 拍板，含 24/27/29）',
  Array.from({ length: 9 }, (_, i) => breakthroughChestTierOf(21 + i)).join(','),
  '4,4,4,4,4,4,4,4,4'
)
check('突破赠礼：满级不发', breakthroughChestTierOf(30), 0)
check('突破赠礼：表外层号不发', breakthroughChestTierOf(0), 0)
// 整档 1→30 共 29 次突破：6 一阶 + 3 二阶 + 9 三阶 + 11 四阶
const breakthroughChestHistogram = {}
for (let lv = 1; lv < 30; lv += 1) {
  const tier = breakthroughChestTierOf(lv)
  breakthroughChestHistogram[tier] = (breakthroughChestHistogram[tier] || 0) + 1
}
check(
  '整档突破赠礼 = 6/3/9/11（一/二/三/四阶）',
  [1, 2, 3, 4].map(t => breakthroughChestHistogram[t]).join(','),
  '6,3,9,11'
)

const nodes1 = chestNodesOf(1)
check('一阶匣 TC 节点 = 5 类', nodes1.length, 5)
check('一阶匣 TC 权重合计 = 100', nodes1.reduce((s, n) => s + n.weight, 0), 100)
const nodes7 = chestNodesOf(7)
check('七阶匣 TC 权重合计 = 100', nodes7.reduce((s, n) => s + n.weight, 0), 100)
// 2026-10-25（P41 #1）：特殊道具 5% → 1%，让出的 4% 并入「大类」物品
checkTrue('一阶匣也有特殊道具节点（全阶 1%）', chestNodesOf(1).some(n => n.kind === 'special' && n.weight === 1))
checkTrue('四阶匣特殊道具权重 = 1', chestNodesOf(4).some(n => n.kind === 'special' && n.weight === 1))
checkTrue('七阶匣特殊道具权重 = 1', chestNodesOf(7).some(n => n.kind === 'special' && n.weight === 1))
check('一阶匣大类物品 = 54（原 50 + 让出的 4）', chestNodesOf(1).find(n => n.kind === 'item').weight, 54)
check('三阶匣大类物品 = 59（原 55 + 让出的 4）', chestNodesOf(3).find(n => n.kind === 'item').weight, 59)
check('七阶匣大类物品 = 69（原 65 + 让出的 4）', chestNodesOf(7).find(n => n.kind === 'item').weight, 69)
check('一阶匣 NoDrop 没被让出的份额污染', chestNodesOf(1).find(n => n.kind === 'noDrop').weight, 10)
check('六阶匣 NoDrop 降到 5', chestNodesOf(6).find(n => n.kind === 'noDrop').weight, 5)
check('三阶匣残页权重 = 20', chestNodesOf(3).find(n => n.kind === 'fragment').weight, 20)

check(
  '加权抽取：第一个节点',
  pickWeighted([{ kind: 'a', weight: 1 }, { kind: 'b', weight: 1 }], constRng(0)).kind,
  'a'
)
check(
  '加权抽取：第二个节点',
  pickWeighted([{ kind: 'a', weight: 1 }, { kind: 'b', weight: 1 }], constRng(0.9)).kind,
  'b'
)
check('加权抽取：全 0 返回 null', pickWeighted([{ weight: 0 }], constRng(0)), null)

check('降阶：0 → 本箱 -1', rollItemTierForChest(5, constRng(0)), 4)
check('越阶：0.99 → 本箱 +1', rollItemTierForChest(4, constRng(0.99)), 5)
check('越阶封顶五阶', rollItemTierForChest(5, constRng(0.99)), 5)
check('降阶下限一阶', rollItemTierForChest(1, constRng(0)), 1)
check('常态 = 本箱阶级', rollItemTierForChest(3, constRng(0.5)), 3)

const chest1 = openChest(1, seeded(11))
check('一阶匣 Pick 次数', chest1.picks, 5)
checkTrue('一阶匣掉落不超过 Pick', chest1.entries.length <= chest1.picks)
checkTrue(
  '一阶匣掉落只有物品/货币/特殊',
  chest1.entries.every(e =>
    e.kind === 'item' || e.kind === 'special' || (e.kind === 'currency' && e.currency === 'spiritual')
  )
)
checkTrue(
  '物品掉落带 baseId / 成色 / 品阶键 / 显示名',
  chest1.entries
    .filter(e => e.kind === 'item')
    .every(e => e.baseId && e.quality && e.tierKey && e.displayName)
)

const chest5 = openChest(5, seeded(23))
check('五阶匣 Pick 次数', chest5.picks, 5)
checkTrue(
  '五阶匣掉落币种 = spiritual（一阶总数）',
  chest5.entries.filter(e => e.kind === 'currency').every(e => e.currency === 'spiritual')
)
const chest7 = openChest(7, seeded(31))
checkTrue(
  '★七阶匣也不出六阶物品',
  chest7.entries.filter(e => e.kind === 'item').every(e => splitItemTier(e.tierKey).tier <= 5)
)
checkTrue(
  '★所有物品掉落的品阶键合法',
  [chest1, chest5, chest7].every(chest =>
    chest.entries.filter(e => e.kind === 'item').every(e => ITEM_TIER_KEYS.includes(e.tierKey))
  )
)

// ---- P44 #8 秘境难度加成（2026-11-08）：宝匣 bonusPicks，个数不变、开箱变肥 ----
check('加成上限 = 设计值 +2', MAX_BONUS_PICKS, 2)
check('加成超过上限被夹住', clampBonusPicks(9), 2)
check('负加成 → 0', clampBonusPicks(-3), 0)
check('非数字加成 → 0', clampBonusPicks('abc'), 0)
check('小数加成向下取整', clampBonusPicks(1.9), 1)
check('一阶匣基础 pick = 5', chestPicksOf(1), 5)
check('一阶匣 +2 → 7', chestPicksOf(1, 2), 7)
check('六阶匣基础 pick = 6', chestPicksOf(6), 6)
check('六阶匣 +2 → 8', chestPicksOf(6, 2), 8)
check('加成超上限时 pick 也夹住', chestPicksOf(1, 99), 7)

const bonusChest = openChest(1, { rng: seeded(11), bonusPicks: 2 })
check('带 +2 的一阶匣 pick = 7', bonusChest.picks, 7)
check('开箱结果回传 bonusPicks', bonusChest.bonusPicks, 2)
checkTrue('带加成的掉落不超过 pick', bonusChest.entries.length <= 7)
checkTrue(
  '★加成只往后追加 Pick，不改变前 5 次的 roll',
  JSON.stringify(bonusChest.entries.slice(0, chest1.entries.length)) === JSON.stringify(chest1.entries)
)
check('不传加成时 bonusPicks = 0', chest1.bonusPicks, 0)

// 多箱分配：先吃肥的（加成高的先开）
const planA = chestOpenPlanOf({ 1: 2, 2: 1 }, 2)
check('★连开时高加成先分配（第一个）', planA.bonuses[0], 2)
check('连开时高加成先分配（第二个）', planA.bonuses[1], 1)
check('开完后剩余的 +1 件数', planA.rest[1], 1)
checkTrue('开完后高加成已清零', planA.rest[2] === undefined)
const planB = chestOpenPlanOf({}, 3)
check('没有加成分布 → 全部 +0', planB.bonuses.join(','), '0,0,0')
const planC = chestOpenPlanOf({ 1: 5 }, 3)
check('加成件数多于开箱数时只取够的', planC.bonuses.join(','), '1,1,1')
check('加成件数多于开箱数时留存余量', planC.rest[1], 2)
const planD = chestOpenPlanOf({ 2: 1 }, 3)
check('加成不够时剩余用 +0 补齐', planD.bonuses.join(','), '2,0,0')

// 分布清洗：只留 1~2 的正整数
const dirtyMap = normalizeChestBonusMap({ 0: 5, 1: -2, 2: 3, 3: 9, abc: 1 })
check('清洗后只剩合法加成项', JSON.stringify(dirtyMap), '{"2":3}')
check('非对象输入 → 空分布', JSON.stringify(normalizeChestBonusMap(null)), '{}')

// 特殊道具：10 种占位，全阶都能出；洗命符不再从宝箱出
const specialIds = new Set(SPECIAL_ITEMS.map(item => item.id))
check('特殊道具 10 种', SPECIAL_ITEMS.length, 10)
const specialSeen = new Set()
for (let seed = 1; seed <= 500; seed += 1) {
  for (const e of openChest(1, seeded(seed)).entries) if (e.kind === 'special') specialSeen.add(e.id)
}
checkTrue('★一阶匣能开出特殊道具', specialSeen.size > 0)
checkTrue('★特殊道具 id 都在 10 种占位里', [...specialSeen].every(id => specialIds.has(id)))
checkTrue(
  '★洗命符不再从宝箱出',
  [1, 4, 7].every(tier =>
    Array.from({ length: 300 }, (_, i) => openChest(tier, seeded(i + 1)))
      .every(box => !box.entries.some(e => e.kind === 'special' && e.id === 'fate_charm'))
  )
)

// 残页：传池子就出残页，没池子退回物品
const fragPool = [
  { kind: 'recipe', id: 'r1', name: '回春丹残页', tier: 1 },
  { kind: 'art', id: 'a3', name: '兽吼功残页', tier: 3 }
]
check('残页池按物品基阶过滤', rollFragment(1, fragPool, constRng(0))?.id, 'r1')
check('残页池超阶返回 null', rollFragment(1, [fragPool[1]], constRng(0)), null)
const fragBox = openChest(1, { rng: seeded(77), fragmentPool: fragPool })
checkTrue(
  '★传残页池时能出残页且 id 合法',
  fragBox.entries.filter(e => e.kind === 'fragment').every(e => e.id === 'r1' || e.id === 'a3')
)
checkTrue(
  '★没传残页池时不会出残页',
  openChest(1, seeded(77)).entries.every(e => e.kind !== 'fragment')
)

// ---- B15-c #1 灵材箱（2026-11-08；2026-11-28 一箱 4 → 12 件）：宝匣「灵材」池 ----
check('灵材箱 1~5 阶各一种', MATERIAL_BOXES.length, 5)
check('灵材箱品类', MATERIAL_BOX_CATEGORY, '灵材箱')
check('一箱固定 12 件（2026-11-28 从 4 抬到 12）', MATERIAL_BOX_UNITS, 12)
check('灵材箱 id 按阶唯一', new Set(MATERIAL_BOXES.map(box => box.id)).size, 5)
check('灵材箱底材按阶取', materialBoxBaseOf(3).id, 'material_box_3')
check('灵材箱底材越界夹到五阶', materialBoxBaseOf(9).id, 'material_box_5')
checkTrue(
  '★灵材箱底材不在 ITEM_POOL（不占本命/回收/掌门路选品配额）',
  !ITEM_POOL.some(item => isMaterialBoxId(item.id))
)

// 主 TC 落 item（20%）→ 大类落灵材（<25%）→ 本阶 → 下品；全链都是同一个常量 rng
const boxedChest = openChest(3, constRng(0.2))
checkTrue(
  '★宝匣的灵材池掉的是灵材箱',
  boxedChest.entries.every(entry => entry.kind === 'item' && entry.baseId === 'material_box_3')
)
check('灵材箱没有成色（固定中）', boxedChest.entries[0].quality, '中')
check('灵材箱显示名不带成色', boxedChest.entries[0].displayName, '三阶灵材箱')

for (const tier of [1, 2, 3, 4, 5]) {
  const one = rollMaterialBoxContentsOf(tier, seeded(tier + 40))
  check(`灵材箱 ${tier} 阶开满 ${MATERIAL_BOX_UNITS} 件`, one.length, MATERIAL_BOX_UNITS)
  checkTrue(`灵材箱 ${tier} 阶内容全是灵材`, one.every(one => one.base.category === '灵材'))
  checkTrue(`灵材箱 ${tier} 阶内容同阶`, one.every(one => one.base.tier === tier))
  checkTrue(
    `灵材箱 ${tier} 阶内容不重样`,
    new Set(one.map(one => one.base.id)).size === MATERIAL_BOX_UNITS
  )
}

const boxBatch = openMaterialBoxesOf(
  [{ category: MATERIAL_BOX_CATEGORY, tier: 2, count: 3 }],
  seeded(5)
)
check('灵材箱 count 记的是箱数', boxBatch.units, 3)
check(`3 箱开 ${3 * MATERIAL_BOX_UNITS} 件`, boxBatch.gained.length, 3 * MATERIAL_BOX_UNITS)
check('非灵材箱条目被忽略', openMaterialBoxesOf([{ category: '灵材', tier: 2, count: 9 }], seeded(5)).units, 0)

const boxUnit = createItemInstance(materialBoxBaseOf(2), { quality: '中' })
checkTrue('灵材箱实例被认出来', isMaterialBoxOf(boxUnit))
checkTrue('灵材箱可堆叠', isStackable(boxUnit))
check('同阶灵材箱堆成一摞', addUnits(addUnits([], boxUnit), boxUnit)[0].count, 2)
checkTrue('★灵材箱不可回收', !isSellable(boxUnit))

// ================= 堆叠（P57，2026-10-29）=================
// 用户真档 12,189 条 items 里有 7,510 条是「一物一条」堆出来的（本质 729 组），
// 存档 4.96MB、每秒加密一次把主线程打满。这里锁住「合并 / 扣减 / 迁移」三条链。

const matBase = ITEM_POOL.find(i => i.category === '灵材')
const plantBase = ITEM_POOL.find(i => i.category === '灵植')
const weaponBase = ITEM_POOL.find(i => i.category === '灵器')
const petBase = ITEM_POOL.find(i => i.category === '灵兽')

/** 造一条可堆叠实例（不关心词条，只关心 baseId + 成色） */
const matOf = (base, quality = '中') => ({
  id: `t_${base.id}_${quality}`,
  baseId: base.id,
  name: base.name,
  category: base.category,
  type: base.type,
  tier: base.tier,
  quality
})

checkTrue('★灵材可堆叠', isStackable(matOf(matBase)))
checkTrue('★灵植可堆叠', isStackable(matOf(plantBase)))
checkTrue('★灵器不可堆叠', !isStackable(createItemInstance(weaponBase, { quality: '中' })))
checkTrue('★灵宠不可堆叠', !isStackable(createItemInstance(petBase, { quality: '中' })))
check('老档条目没有 count 时按 1 计', unitsOf({ name: '无 count' }), 1)
check('count 为 0 / 负数按 1 计', unitsOf({ count: 0 }), 1)

checkTrue(
  '★合并键带成色（同底材不同成色不合并）',
  stackKeyOf(matOf(matBase, '下')) !== stackKeyOf(matOf(matBase, '极'))
)
check('合并键与底材一致时相等', stackKeyOf(matOf(matBase, '极')), stackKeyOf(matOf(matBase, '极')))

const merged1 = addUnits([], matOf(matBase, '中'), 1)
const merged2 = addUnits(merged1, matOf(matBase, '中'), 3)
check('★同键入栈只留一条', merged2.length, 1)
check('★同键入栈数量累加', unitsOf(merged2[0]), 4)
check('不同成色入栈留两条', addUnits(merged2, matOf(matBase, '极'), 1).length, 2)
check(
  '★装备入栈不合并（两条实例）',
  addUnits(addUnits([], createItemInstance(weaponBase, { quality: '中' })), createItemInstance(weaponBase, { quality: '中' })).length,
  2
)
check('装备条目不带 count 字段', 'count' in addUnits([], createItemInstance(weaponBase, { quality: '中' }))[0], false)

// ---- P62（2026-11-01）：固定配方产物（炼器）可堆叠 ----
// 用户真档 12.4 万条 items 全是 `craft_` 金簪/金钗/素金戒指（同 3 种签名），存档 48MB。
// 它们不走 `generateEquipment`：成色写死、没有词条/主副属性 roll —— 同配方同成色同等级逐字段相同。
const craftRecipe = RECIPES[0]
const craftOf = (extra = {}) => ({ ...buildCraftedItem(craftRecipe, { seq: 1 }), ...extra })
checkTrue('★炼器产物带 baseId（合并键）', buildCraftedItem(craftRecipe, { seq: 1 }).baseId === craftRecipe.id)
check('★炼器产物 category 为 crafted', buildCraftedItem(craftRecipe, { seq: 1 }).category, 'crafted')
checkTrue('★炼器产物可堆叠', isStackable(craftOf()))
check('★炼器产物同配方合并成一条', addUnits(addUnits([], craftOf()), craftOf()).length, 1)
check('★炼器产物合并数量累加', unitsOf(addUnits(addUnits([], craftOf()), craftOf({ id: 'b' }))[0]), 2)
check('炼器产物不同等级不合并', addUnits(addUnits([], craftOf()), craftOf({ id: 'b', level: 2 })).length, 2)
checkTrue('★强化过的炼器产物退回一条一件', !isStackable(craftOf({ enhanceLevel: 1 })))
checkTrue('★洗练过的炼器产物退回一条一件', !isStackable(craftOf({ reforged: true })))
checkTrue('带词条的炼器产物不合并（老档脏数据兜底）', !isStackable(craftOf({ traits: [{ word: '锋锐' }] })))
const craftNorm = normalizeStacks([craftOf(), craftOf({ id: 'b' }), craftOf({ id: 'c' })], () => false)
check('★迁移：炼器产物不受「底材已删除」影响', craftNorm.list.length, 1)
check('★迁移：炼器产物数量不丢', unitsOf(craftNorm.list[0]), 3)
check('拆实例不带 count（穿上的是独立一件）', 'count' in instanceOf({ ...craftOf(), count: 5 }, 'new_id'), false)
check('拆实例换新 id', instanceOf({ ...craftOf(), count: 5 }, 'new_id').id, 'new_id')

// 老档迁移：旧 buildCraftedItem 不写 category/baseId，靠 `craft_` 前缀 + 配方名回填
const legacyCraft = id => ({ id: `craft_${id}_1`, name: craftRecipe.name, type: 'accessory', slot: 'accessory', tier: 1, quality: 'common', level: 1, stats: {} })
const adopted = adoptLegacyCraftedItems([legacyCraft('1'), legacyCraft('2'), createItemInstance(weaponBase, { quality: '中' })])
check('★老档炼器产物补出 category', adopted[0].category, 'crafted')
check('老档炼器产物补出 baseId', adopted[0].baseId, craftRecipe.id)
check('老档掉落灵器不被打标', adopted[2].category, '灵器')
checkTrue('★老档炼器产物迁移后能合并成一条', isStackable(adopted[0]))
check('★老档 3 条炼器产物迁移后塌成 1 条', normalizeStacks(adoptLegacyCraftedItems([legacyCraft('1'), legacyCraft('2'), legacyCraft('3')]), () => false).list.length, 1)

// 原地入栈（gainItem / 开箱的热路径，会改入参）
const live = []
gainInto(live, matOf(matBase, '中'), 1)
gainInto(live, matOf(matBase, '中'), 2)
check('★原地入栈：合并成一条', live.length, 1)
check('★原地入栈：数量累加', unitsOf(live[0]), 3)
check('原地入栈：并入已有堆返回 true', gainInto(live, matOf(matBase, '中'), 1), true)
check('原地入栈：新开一条返回 false', gainInto(live, matOf(matBase, '极'), 1), false)
const liveEquip = []
gainInto(liveEquip, createItemInstance(weaponBase, { quality: '中' }))
gainInto(liveEquip, createItemInstance(weaponBase, { quality: '中' }))
check('原地入栈：装备仍是一条一件', liveEquip.length, 2)
check('原地入栈：装备不写 count 字段', 'count' in liveEquip[0], false)
const liveHerbs = []
const herbProto = { id: 'spirit_grass', name: '灵精草', quality: 'common' }
gainHerbInto(liveHerbs, herbProto, 2)
gainHerbInto(liveHerbs, herbProto, 3)
check('原地入栈：灵草按 id+品质 合并', liveHerbs.length, 1)
check('原地入栈：灵草株数累加', unitsOf(liveHerbs[0]), 5)

// 扣减
const stack4 = addUnits([], matOf(matBase, '中'), 4)
check('扣 1 件后剩 3', unitsOf(takeUnits(stack4, [{ id: stack4[0].id, units: 1 }])[0]), 3)
check('扣光后条目消失', takeUnits(stack4, [{ id: stack4[0].id, units: 4 }]).length, 0)
check('扣超量也只扣到 0', takeUnits(stack4, [{ id: stack4[0].id, units: 99 }]).length, 0)

// 同一 id 多堆（灵草按 id+品质 分堆，炼丹只按 id 扣）：吃到够数就停，不能每堆都扣一遍
const twoStacks = [
  { id: 'h1', quality: 'rare', count: 2 },
  { id: 'h1', quality: 'common', count: 5 }
]
const afterTake = takeUnits(twoStacks, [{ id: 'h1', units: 3 }])
check('★同 id 多堆：第一条扣光', afterTake.length, 1)
check('★同 id 多堆：第二条只扣剩下的 1 件', unitsOf(afterTake[0]), 4)

check('planFromUnits 汇总同一 id', JSON.stringify(planFromUnits([{ id: 'a' }, { id: 'a' }, { id: 'b' }])),
  JSON.stringify([{ id: 'a', units: 2 }, { id: 'b', units: 1 }]))

// 迁移
const shards = Array.from({ length: 5 }, () => ({ ...matOf(matBase, '中') }))
const norm = normalizeStacks(shards, () => true)
check('★迁移：5 条碎片 → 1 条', norm.list.length, 1)
check('★迁移：数量不丢', unitsOf(norm.list[0]), 5)
check('迁移：changed 为真', norm.changed, true)

const withOrphan = [
  { ...matOf(matBase, '中'), baseId: 'gone_lingcai_1' },
  { ...matOf(matBase, '中'), baseId: 'gone_lingcai_1' },
  matOf(matBase, '中')
]
const orphanNorm = normalizeStacks(withOrphan, id => id !== 'gone_lingcai_1')
check('★迁移：底材已删除的条目被清掉', orphanNorm.list.length, 1)
check('迁移：清掉的底材登记在 droppedIds', orphanNorm.droppedIds.length, 2)

const orphanEquip = { ...createItemInstance(weaponBase, { quality: '中' }), baseId: 'gone_equip_1' }
check(
  '★迁移：装备即使查不到底材也保留（不删玩家东西）',
  normalizeStacks([orphanEquip], () => false).list.length,
  1
)
check('迁移后可重跑（无碎片时 changed 为假）', normalizeStacks([matOf(matBase, '中')], () => true).changed, false)

// ---- 2026-11-07：可堆叠条目缺 id（用户真档 121 摞 / 约 50,281 件 / 占 21%）----
// 药浴 / 一键投入 / 三换二 都按 id 找条目（takeUnits / planFromUnits），
// 缺 id 的条目会被**静默跳过** —— 玩家看到的是「材料明明有，就是投不进去」。
const { id: _droppedId, ...noIdMat } = matOf(matBase, '中')
const noIdNorm = normalizeStacks([{ ...noIdMat }, { ...noIdMat }], () => true)
checkTrue('★迁移：缺 id 的可堆叠条目补出 id', typeof noIdNorm.list[0].id === 'string' && !!noIdNorm.list[0].id)
check('迁移：补 id 的摞数记在 backfilledIds', noIdNorm.backfilledIds, 1)
checkTrue('迁移：补 id 后 changed 为真', noIdNorm.changed)
check('迁移：补 id 后可按 id 扣光', takeUnits(noIdNorm.list, [{ id: noIdNorm.list[0].id, units: 2 }]).length, 0)
check(
  '迁移：有 instanceId 时优先沿用',
  normalizeStacks([{ ...noIdMat, instanceId: 'legacy_inst' }], () => true).list[0].id,
  'legacy_inst'
)
const twoNoId = normalizeStacks([{ ...noIdMat, quality: '中' }, { ...noIdMat, quality: '极' }], () => true).list
checkTrue('迁移：两摞都缺 id 时各自补、不撞', twoNoId.length === 2 && twoNoId[0].id !== twoNoId[1].id)
check('迁移：id 齐全时不补', normalizeStacks([matOf(matBase, '中')], () => true).backfilledIds, 0)

// 灵草
const herbOf = (id, quality, count) => ({ id, name: id, quality, count })
const herbNorm = normalizeHerbStacks([herbOf('spirit_grass', 'common', 1), herbOf('spirit_grass', 'common', 1), herbOf('spirit_grass', 'rare', 2)])
check('★灵草按 id+品质 合并', herbNorm.list.length, 2)
check('灵草同堆数量累加', unitsOf(herbNorm.list[0]), 2)
checkTrue('灵草不同品质不同键', herbStackKeyOf(herbOf('x', 'common')) !== herbStackKeyOf(herbOf('x', 'rare')))
const herbList = [herbOf('spirit_grass', 'common', 30), herbOf('spirit_grass', 'rare', 5), herbOf('cloud_flower', 'epic', 70)]
check('★灵草株数按 count 求和（不是条数）', herbTotalUnits(herbList), 105)
check('按 id 数株数', herbUnitsOf('spirit_grass', herbList), 35)
check('按品质数株数', herbUnitsOfQuality('epic', herbList), 70)
check('灵草入栈合并', addHerbs([herbOf('a', 'common', 1)], herbOf('a', 'common', 1)).length, 1)
check('countUnits 汇总件数', countUnits([{ count: 3 }, { count: 2 }, {}]), 6)

// ==================== 灵草退役 → 灵植迁并（2026-11-08） ====================
// 折算真源 `herbs.herbToPlantOf`：同名优先，其余按 baseValue 定阶 + 名字定器型。
const herbDefOf = id => HERB_DEFS.find(one => one.id === id)
const plantOf = (id, quality = 'common') => herbToPlantOf({ ...herbDefOf(id), quality })

check('迁并版本号 = 1', HERB_MERGE_VERSION, 1)

// 同名优先：阶跟同名灵植走，不按 baseValue 改
check('★同名优先：灵精草 → cao_lingjing_1', plantOf('spirit_grass').base.id, 'cao_lingjing_1')
check('同名优先：云雾花 → hua_yunwu_1', plantOf('cloud_flower').base.id, 'hua_yunwu_1')
check('同名优先：玄阴草 → cao_xuanyin_3（3 阶，不按 baseValue 30 折成 2 阶）', plantOf('dark_yin_grass').base.tier, 3)
check('同名优先：龙息草 → cao_longxi_4（4 阶）', plantOf('dragon_breath_herb').base.tier, 4)
check('同名优先：仙玉草 → cao_xianyu_5（5 阶）', plantOf('immortal_jade_grass').base.tier, 5)

// 其余按 baseValue 定阶：≤20 / ≤40 / ≤60 / ≤80 / ≥81
check('★baseValue 定阶：雷击根 25 → 2 阶', plantOf('thunder_root').base.tier, 2)
check('baseValue 定阶：九叶灵芝 45 → 3 阶', plantOf('nine_leaf_lingzhi').base.tier, 3)
check('baseValue 定阶：月华兰 70 → 4 阶', plantOf('moonlight_orchid').base.tier, 4)
check('baseValue 定阶：天露草 90 → 5 阶', plantOf('celestial_dew_grass').base.tier, 5)

// 器型：名字带 花/兰/莲 → 花，其余 → 草
check('器型：月华兰 → 灵植·花', plantOf('moonlight_orchid').base.type, '花')
check('器型：寒霜莲 → 灵植·花', plantOf('frost_lotus').base.type, '花')
check('器型：雷击根 → 灵植·草', plantOf('thunder_root').base.type, '草')
check('折算目标一律是灵植', plantOf('thunder_root').base.category, '灵植')

// 2026-12-24 R110：青灵藤（一阶藤类灵草）→ 灵植·藤 → 一阶唯一藤底材沙棘草
check(
  '★器型：青灵藤 → 灵植·藤 → 一阶沙棘草',
  (() => {
    const p = plantOf('green_vine')
    return `${p.base.category}|${p.base.tier}|${p.base.type}|${p.base.id}|${p.base.name}`
  })(),
  '灵植|1|藤|x_lingzhi_0010|沙棘草'
)
// 权重必须挤进累计到 1.0 之前（`getRandomHerb` 累计到 1.0 后的条目永远抽不到）
check('青灵藤 = 0.05 权重且排在首位', `${HERB_DEFS[0].id}:${HERB_DEFS[0].chance}`, 'green_vine:0.05')
check('灵精草 R111 后 = 0.15', HERB_DEFS.find(h => h.id === 'spirit_grass').chance, 0.15)
// 2026-12-25 R111：全表权重合计必须 = 1.00（`getRandomHerb` 累计到 1.0 就停，超出的永远抽不到）
check(
  '★16 味草药权重合计 = 1.00（全部可抽到）',
  Math.round(HERB_DEFS.reduce((s, h) => s + Number(h.chance || 0), 0) * 100) / 100,
  1
)
// R111 唤醒的水系落点：玄阴草 / 九叶灵芝 / 紫金参 → 三阶玄阴草（水），月华兰 / 日精花 → 四阶玄冰莲（水）
check(
  '★玄阴草 → 灵植·草 三阶玄阴草（水系）',
  (() => {
    const p = plantOf('dark_yin_grass')
    return `${p.base.tier}|${p.base.type}|${p.base.id}|${p.base.fateElement}`
  })(),
  '3|草|cao_xuanyin_3|water'
)
check('九叶灵芝 / 紫金参同样落三阶玄阴草（水系）',
  `${plantOf('nine_leaf_lingzhi').base.id}|${plantOf('purple_ginseng').base.id}`,
  'cao_xuanyin_3|cao_xuanyin_3')
check(
  '★月华兰 / 日精花 → 灵植·花 四阶玄冰莲（水系）',
  `${plantOf('moonlight_orchid').base.id}|${plantOf('sun_essence_flower').base.id}|${plantOf('moonlight_orchid').base.tier}|${plantOf('moonlight_orchid').base.fateElement}`,
  'lingzhi_xuanbing_4|lingzhi_xuanbing_4|4|water'
)

// 成色：普通下 / 优质中 / 稀有上 / 极品极 / 仙品也记极
check('成色：普通 → 下', plantOf('thunder_root', 'common').quality, '下')
check('成色：优质 → 中', plantOf('thunder_root', 'uncommon').quality, '中')
check('成色：稀有 → 上', plantOf('thunder_root', 'rare').quality, '上')
check('成色：极品 → 极', plantOf('thunder_root', 'epic').quality, '极')
check('成色：仙品并进「极」', plantOf('thunder_root', 'legendary').quality, '极')

// 16 种灵草全都有落点（迁移时不许有静默丢弃）
check('★16 种灵草全部可折算', HERB_DEFS.filter(def => !herbToPlantOf(def)).length, 0)
// 确定性：同一输入两次结果一致
check(
  '★折算确定性（同输入同结果）',
  JSON.stringify(plantOf('celestial_dew_grass', 'rare')),
  JSON.stringify(plantOf('celestial_dew_grass', 'rare'))
)

// P62 第三刀（2026-11-15）：`herbToPlantOf` 改成查表 + 按 `id|成色` 缓存。
// 断言用**旧实现（每次 find）**当参照，穷举 15 草 × 5 成色逐位比对 —— 提速不许改结果。
const herbToPlantLegacy = herb => {
  const canonical = HERB_DEFS.find(one => one.id === herb.id) || herb
  const sameName = ITEM_POOL.find(one => one.id === HERB_PLANT_SAME_NAME_REF[canonical.id])
  if (sameName) return { base: sameName, quality: HERB_QUALITY_TO_ITEM_REF[herb.quality] || '下' }
  const value = Number(canonical.baseValue) || 0
  const tier = value <= 20 ? 1 : value <= 40 ? 2 : value <= 60 ? 3 : value <= 80 ? 4 : 5
  const type = /[花兰莲]/.test(String(canonical.name || '')) ? '花' : /藤/.test(String(canonical.name || '')) ? '藤' : '草'
  const base =
    ITEM_POOL.find(one => one.category === '灵植' && one.tier === tier && one.type === type) ||
    ITEM_POOL.find(one => one.category === '灵植' && one.tier === tier) ||
    ITEM_POOL.find(one => one.category === '灵植')
  if (!base) return null
  return { base, quality: HERB_QUALITY_TO_ITEM_REF[herb.quality] || '下' }
}
const HERB_PLANT_SAME_NAME_REF = {
  spirit_grass: 'cao_lingjing_1',
  cloud_flower: 'hua_yunwu_1',
  dark_yin_grass: 'cao_xuanyin_3',
  dragon_breath_herb: 'cao_longxi_4',
  immortal_jade_grass: 'cao_xianyu_5'
}
const HERB_QUALITY_TO_ITEM_REF = { common: '下', uncommon: '中', rare: '上', epic: '极', legendary: '极' }
const QUALITY_KEYS = ['common', 'uncommon', 'rare', 'epic', 'legendary']
const plantMismatch = []
for (const def of HERB_DEFS) {
  for (const q of QUALITY_KEYS) {
    const got = herbToPlantOf({ ...def, quality: q })
    const want = herbToPlantLegacy({ ...def, quality: q })
    const g = got ? `${got.base.id}|${got.quality}` : 'null'
    const w = want ? `${want.base.id}|${want.quality}` : 'null'
    if (g !== w) plantMismatch.push(`${def.id}/${q}: ${g} ≠ ${w}`)
  }
}
check('★折算查表 = 旧实现（16 草 × 5 成色逐位一致）', plantMismatch.join(' ; '), '')

// 缓存不许按「对象身份」：同一 id 换成色要拿到对应的那一份
check(
  '★换成色后折算跟着变（缓存键含成色）',
  herbToPlantOf({ ...herbDefOf('thunder_root'), quality: 'rare' }).quality,
  '上'
)
// 老档野 id（不在权威表里）现算：结果由它自己的 baseValue / 名字决定
check(
  '老档野 id 定阶 / 器型',
  (() => {
    const p = herbToPlantOf({ id: 'legacy_ghost_herb', name: '月华兰', baseValue: 70, quality: 'rare' })
    return `${p.base.category}|${p.base.tier}|${p.base.type}`
  })(),
  '灵植|4|花'
)

// 回收计价：一个堆要按件算钱
const sellStack = addUnits([], matOf(matBase, '中'), 3)
const sellEquip = createItemInstance(weaponBase, { quality: '中' })
const recycle = sumRecycle([...sellStack, sellEquip], {})
check('★一键售出的件数按单位算', recycle.count, 4)
check(
  '★一键售出总价 = 单价 × 件数',
  recycle.total,
  sellPriceOf(sellStack[0]) * 3 + sellPriceOf(sellEquip)
)

// 药浴：一摞要能同时填多个池位（合并后条目数骤减，不能「一种只补一次」）
const fillPicks = planPoolFill({
  items: addUnits([], matOf(matBase, '中'), 10),
  stock: [],
  stockLimit: 3,
  opts: {}
})
check('★一键投入：一摞能填满多个池位', fillPicks.length, 3)
check('一键投入：池位上限为 0 时不出料', planPoolFill({ items: addUnits([], matOf(matBase, '中'), 10), stock: [], stockLimit: 0, opts: {} }).length, 0)

// ================= 六、灵材定向兑换（三换二，2026-11-01）=================
const stackOf = (base, n, quality = '中') => ({
  ...matOf(base, quality),
  count: n,
  id: `t_${base.id}_${quality}`
})
const metalT1 = ITEM_POOL.find(i => i.category === '灵材' && i.fateElement === 'metal' && i.tier === 1)
const fireT1 = ITEM_POOL.find(i => i.category === '灵材' && i.fateElement === 'fire' && i.tier === 1)
const fireT1b = ITEM_POOL.filter(i => i.category === '灵材' && i.fateElement === 'fire' && i.tier === 1)[1]

check('★兑换比例 = 3 件 → 2 件', `${EXCHANGE_TUNING.cost}→${EXCHANGE_TUNING.gain}`, '3→2')
check('该阶五系都有底材（T1）', ['metal', 'wood', 'water', 'fire', 'earth'].every(el => exchangeBasesOf(el, 1).length > 0), true)

const exStock = exchangeStockOf([stackOf(metalT1, 5), stackOf(fireT1, 1)])
check('★盘点按「件」不按「条目」', `${exStock[1].metal}/${exStock[1].fire}`, '5/1')

const exPlan = planExchange({
  items: [stackOf(metalT1, 3), stackOf(fireT1, 1), stackOf(fireT1b, 2)],
  tier: 1,
  targetElement: 'fire'
})
check('★源系自动取件数最多且非目标系', exPlan.sourceElement, 'metal')
check('★扣 3 件', exPlan.consumed.length, 3)
check('产 2 件', exPlan.gain, 2)

const exLocked = planExchange({
  items: [stackOf(metalT1, 3)],
  tier: 1,
  targetElement: 'fire',
  lockedSpecies: [metalT1.id]
})
check('锁定品种不参与兑换', exLocked.ok, false)

const exFew = planExchange({ items: [stackOf(metalT1, 2)], tier: 1, targetElement: 'fire' })
check('凑不齐 3 件 → 拒绝并给原因', `${exFew.ok}/${typeof exFew.reason}`, 'false/string')

const exBad = planExchange({ items: [stackOf(metalT1, 3)], tier: 1, targetElement: 'beast' })
check('非五系目标 → 拒绝', exBad.ok, false)

// ---- #38 三换二就地应答 + 源系自选（2026-12-23） ----
const woodT1 = ITEM_POOL.find(i => i.category === '灵材' && i.fateElement === 'wood' && i.tier === 1)
const exPickItems = [stackOf(metalT1, 5), stackOf(woodT1, 3)]
check(
  '默认源系仍自动取件数最多',
  planExchange({ items: exPickItems, tier: 1, targetElement: 'fire' }).sourceElement,
  'metal'
)
const exPickManual = planExchange({
  items: exPickItems,
  tier: 1,
  targetElement: 'fire',
  sourceElement: 'wood'
})
check(
  '★自选源系：按玩家指定的系扣料',
  `${exPickManual.ok}/${exPickManual.sourceElement}/${exPickManual.consumed.every(c => c.id === stackOf(woodT1, 3).id)}`,
  'true/wood/true'
)
check(
  '自选源系不能等于目标系',
  planExchange({ items: exPickItems, tier: 1, targetElement: 'fire', sourceElement: 'fire' }).ok,
  false
)
check(
  '自选源系不够 3 件 → 拒绝（不偷偷换回自动）',
  planExchange({ items: exPickItems, tier: 1, targetElement: 'fire', sourceElement: 'water' }).ok,
  false
)
const exSourceOpts = exchangeSourceOptionsOf({ metal: 5, wood: 3, water: 2, fire: 9, earth: 0 }, 'fire')
check('可作源系清单排除目标系', exSourceOpts.map(o => o.el).join(','), 'metal,wood,water,earth')
check(
  '可作源系清单标出够不够 3 件',
  exSourceOpts.map(o => `${o.el}:${o.usable}`).join(' '),
  'metal:true wood:true water:false earth:false'
)
const exRow = exchangeRowOf({ items: exPickItems, tier: 1, targetElement: 'fire' })
check(
  '★行视图：默认源系 / 换后余量',
  `${exRow.canExchange}/${exRow.sourceElement}/${exRow.sourceUnits}/${exRow.sourceUnitsAfter}`,
  'true/metal/5/2'
)
const exRowPick = exchangeRowOf({
  items: exPickItems,
  tier: 1,
  targetElement: 'fire',
  sourceElement: 'wood'
})
check('行视图：自选源系换后余量归零', `${exRowPick.sourceElement}/${exRowPick.sourceUnitsAfter}`, 'wood/0')
check(
  '行视图：该阶凑不齐时给原因、源系为空',
  `${exchangeRowOf({ items: [stackOf(metalT1, 2)], tier: 1, targetElement: 'fire' }).canExchange}/${typeof exchangeRowOf({ items: [stackOf(metalT1, 2)], tier: 1, targetElement: 'fire' }).reason}`,
  'false/string'
)

const outs = rollExchangeOutput(exchangeBasesOf('fire', 1), 2, () => 0.5)
// ⚠ 实例不带 fateElement（bath.js 顶部那条注释），要回查底材
check(
  '产物 2 件且都是目标系',
  `${outs.length}/${outs.every(o => itemById(o.baseId).fateElement === 'fire' && o.tier === 1)}`,
  '2/true'
)

// ================= 七、原作九色 · 品阶代表色（零散 #4，2026-11-23 定稿）=================
// 真源《UI 视觉规范》§八：九色 = 灰/白/绿/蓝/紫/金/暗金/红/彩。
// 物品色 = tier + 成色；宝匣 1~7 阶与物品错开两档。
check('★九色 · 不入品 = 灰', itemColorClassOf(0, 'none'), 'ui-tier-gray')
check('★九色 · 一阶下/中 = 白', itemColorClassOf(1, '下'), 'ui-tier-white')
check('★九色 · 一阶上/极 = 绿', itemColorClassOf(1, '极'), 'ui-tier-green')
check('★九色 · 二阶下/中 = 蓝', itemColorClassOf(2, '中'), 'ui-tier-blue')
check('★九色 · 二阶上/极 = 紫', itemColorClassOf(2, '上'), 'ui-tier-purple')
check('★九色 · 三阶下/中 = 金', itemColorClassOf(3, '中'), 'ui-tier-gold')
check('★九色 · 三阶上/极 = 暗金', itemColorClassOf(3, '上'), 'ui-tier-darkgold')
check('★九色 · 四阶 = 红（不分成色）', itemColorClassOf(4, '极'), 'ui-tier-red')
check('★九色 · 五阶 = 彩（流光）', itemColorClassOf(5, '中'), 'ui-tier-rainbow')
check('九色 · 越界阶封顶五阶 = 彩', itemColorClassOf(9, '下'), 'ui-tier-rainbow')
check('宝匣 1 阶 = 白 / 3 阶 = 蓝 / 5 阶 = 金', `${chestTierColorClassOf(1)}|${chestTierColorClassOf(3)}|${chestTierColorClassOf(5)}`, 'ui-tier-white|ui-tier-blue|ui-tier-gold')
check('宝匣 6/7 阶 = 暗金/红（暂不产，token 预留）', `${chestTierColorClassOf(6)}|${chestTierColorClassOf(7)}`, 'ui-tier-darkgold|ui-tier-red')
check('宝匣越界 → 空串（不染色）', chestTierColorClassOf(8), '')

// ================= 八、灵材 / 灵植固定成色（#8，2026-11-26）=================
// 真源 `src/plugins/itemQuality.data.js`（scripts/build-item-quality.mjs 生成）。
// 口径：每阶独立按 50/30/15/5 最大余数法落位；打平按下 → 中 → 上 → 极 给前排。
const QUALITY_FIXED_CATEGORIES = ['灵材', '灵植']
const fixedPool = ITEM_POOL.filter(item => QUALITY_FIXED_CATEGORIES.includes(item.category))
const fixedTableIds = Object.keys(MATERIAL_QUALITY_BY_BASE)
check('★固定成色表覆盖全部灵材 / 灵植', `${fixedTableIds.length}/${fixedPool.length}`, `${fixedPool.length}/${fixedPool.length}`)
check(
  '★固定成色表没有多余 id（只含灵材 / 灵植）',
  fixedTableIds.every(id => fixedPool.some(item => item.id === id)),
  true
)
check(
  '成色取值只有 下 / 中 / 上 / 极',
  fixedTableIds.every(id => ITEM_QUALITIES.includes(MATERIAL_QUALITY_BY_BASE[id])),
  true
)
// 每阶分布（生成脚本的输出，改动即代表重新落位 —— 老玩家的堆会变值，必须人工确认）
const fixedCounts = QUALITY_FIXED_CATEGORIES.flatMap(category =>
  [1, 2, 3, 4, 5].map(tier => {
    const list = fixedPool.filter(item => item.category === category && Number(item.tier) === tier)
    const counts = Object.fromEntries(ITEM_QUALITIES.map(q => [q, list.filter(item => MATERIAL_QUALITY_BY_BASE[item.id] === q).length]))
    return `${category}${tier}:${list.length}=${ITEM_QUALITIES.map(q => counts[q]).join('/')}`
  })
).join(' · ')
check(
  '★每阶 50/30/15/5 落位（10 组件数守恒）',
  fixedCounts,
  '灵材1:52=26/16/8/2 · 灵材2:40=20/12/6/2 · 灵材3:38=19/11/6/2 · 灵材4:31=15/9/5/2 · 灵材5:38=19/11/6/2 · 灵植1:23=12/7/3/1 · 灵植2:22=11/7/3/1 · 灵植3:23=12/7/3/1 · 灵植4:18=9/5/3/1 · 灵植5:10=5/3/2/0'
)
check(
  '五阶灵植没有「极」（最大余数法打平的既有后果）',
  fixedPool.filter(item => item.category === '灵植' && item.tier === 5 && MATERIAL_QUALITY_BY_BASE[item.id] === '极').length,
  0
)
check('固定成色表查不到 → 兜底「中」', qualityOfBaseOf('__no_such_base__'), '中')
check(
  '成色系数只认 bath.QUALITY_COEF（不抄第二份）',
  qualityCoefOfBaseOf('__no_such_base__'),
  QUALITY_COEF['中']
)

const matT1 = ITEM_POOL.find(item => item.category === '灵材' && item.tier === 1)
const fixedMatInst = createItemInstance(matT1, { quality: '极' })
check('★材料实例无视传入成色（收口在 createItemInstance）', fixedMatInst.quality, qualityOfBaseOf(matT1.id))
check('材料实例的 tierKey 跟着固定成色', fixedMatInst.tierKey, itemTierKey(matT1.tier, qualityOfBaseOf(matT1.id)))
const weaponInst = createItemInstance(ITEM_POOL.find(item => item.category === '灵器'), { quality: '极' })
check('灵器实例仍吃传入成色（成品不固定）', weaponInst.quality, '极')
const boxInst = createItemInstance(materialBoxBaseOf(2), { quality: '中' })
check('灵材箱不受影响（仍「中」、显示名不带成色）', `${boxInst.quality}/${boxInst.displayName}`, '中/二阶灵材箱')

const legacyMat = { id: 'legacy_1', baseId: matT1.id, name: matT1.name, category: '灵材', tier: 1, quality: '极', displayName: '一阶极品【旧】' }
const rewritten = withFixedMaterialQualityOf(legacyMat)
check('★迁移：旧堆成色改写成固定值', rewritten.quality, qualityOfBaseOf(matT1.id))
check('迁移：显示名按新成色重写', rewritten.displayName, displayNameOf(matT1, qualityOfBaseOf(matT1.id)))
const legacyEquip = { id: 'legacy_w', category: '灵器', quality: '极', displayName: '一阶极品【剑】' }
check('迁移：非材料原样返回（不改装备）', withFixedMaterialQualityOf(legacyEquip) === legacyEquip, true)

const mergedLegacy = normalizeStacks(
  [
    { ...legacyMat, id: 'm1', quality: '下', count: 3 },
    { ...legacyMat, id: 'm2', quality: '极', count: 4 }
  ].map(withFixedMaterialQualityOf),
  () => true
)
check('★迁移合并：同名不同成色 → 一条堆', mergedLegacy.list.length, 1)
check('迁移合并：件数守恒 3 + 4', unitsOf(mergedLegacy.list[0]), 7)
check('迁移合并：合并后成色 = 固定值', mergedLegacy.list[0].quality, qualityOfBaseOf(matT1.id))

check('界面素名：灵材藏成色', surfaceNameOf(fixedMatInst), matT1.name)
check('界面素名：灵器仍带成色', surfaceNameOf(weaponInst), weaponInst.displayName)
check(
  '三换二产物成色 = 目标底材固有值',
  rollExchangeOutput(exchangeBasesOf('fire', 1), 4, () => 0.5).every(
    item => item.quality === qualityOfBaseOf(item.baseId)
  ),
  true
)

// A2 防回归：灵材与灵植**不允许跨类重名**（养魂木 → 养魂古木，2026-11-26 修）
const materialNames = new Set(ITEM_POOL.filter(item => item.category === '灵材').map(item => item.name))
const crossNames = ITEM_POOL.filter(item => item.category === '灵植' && materialNames.has(item.name)).map(item => item.name)
check('★灵材 / 灵植无跨类重名', crossNames.join('、'), '')

// ================= 九、开局赠送灵宠（#5，2026-11-26）=================
// 新档初始化会发一只 1 阶下品乌鬣猪妖并自动出战（`pets.grantStarterPet`）。
// 这里只验纯函数产物；store 侧（入包 / 出战 / 幂等）在 verify-idle。
const starterPet = createStarterPetInstance()
check('开局灵宠：乌鬣猪妖', starterPet?.name, '乌鬣猪妖')
check('开局灵宠：1 阶下品', `${starterPet?.tier}/${starterPet?.quality}`, '1/下')
check('开局灵宠：type = pet（进灵宠页）', starterPet?.type, 'pet')
check('开局灵宠：品阶 = 凡品（下 → mortal）', starterPet?.rarity, 'mortal')
check('开局灵宠：初始等级 1（一阶按品阶）', starterPet?.level, 1)
check('开局灵宠：boar 系（与桂冈本命同系列）', starterPet?.series, 'boar')
check('开局灵宠：带 petVersion（防读档打回 Lv.1）', starterPet?.petVersion, 1)
// 面板 = 白板 T1（800/40/16/10）× 成色下 1.0 × 本体乘区（1 级 = 1.0）
const starterPanel = starterPet?.combatAttributes || {}
check(
  '开局灵宠：面板 800 / 40 / 16 / 10',
  `${starterPanel.health}/${starterPanel.attack}/${starterPanel.defense}/${starterPanel.speed}`,
  '800/40/16/10'
)

// 2026-12-24 装备列表通用展示口径：高阶在前 → 同阶按子嗣战力 → id 稳定；品质不参与排序
const cmpEquip = [
  { id: 'a', tier: 1, quality: 'mythic', stats: { attack: 999 } },
  { id: 'b', tier: 3, quality: 'common', stats: { attack: 1 } },
  { id: 'c', tier: 3, quality: 'legendary', stats: { attack: 50 } },
  { id: 'd', tier: 2, quality: 'epic', stats: { attack: 100 } }
].sort(compareEquipmentByTierPower)
check('装备展示序：高阶在前，低阶仙品也排在高阶凡品后', cmpEquip.map(i => i.id).join(','), 'c,b,d,a')
check(
  '装备展示序：同阶按子嗣有效战力排，品质不参与',
  compareEquipmentByTierPower(
    { id: 'x', tier: 2, quality: 'mythic', stats: { attack: 10 } },
    { id: 'y', tier: 2, quality: 'common', stats: { attack: 80 } }
  ) > 0,
  true
)
check(
  '装备展示序：同阶同战力按 id 稳定',
  compareEquipmentByTierPower(
    { id: 'a', tier: 2, stats: { attack: 10 } },
    { id: 'b', tier: 2, stats: { attack: 10 } }
  ) < 0,
  true
)

// ================= 十、存档瘦身 C（物品静态字段读档水合，2026-12-26）=================
// 落盘只存实例字段（静态展示字段读档时按底材补回）；改过底材的老实例保留旧值。
const sameItem = (a, b) =>
  JSON.stringify(Object.keys(a).sort().map(k => [k, a[k]])) ===
  JSON.stringify(Object.keys(b).sort().map(k => [k, b[k]]))

// 灵器：落盘剥静态字段，读档水合回完整实例
const strippedWeapon = stripItemSaveFieldsOf(inst)
check(
  'C：灵器落盘剥掉静态展示字段',
  ['name', 'category', 'type', 'series', 'tier', 'description', 'tags', 'displayName', 'tierKey', 'qualityKey', 'qualityInfo', 'equipSlot', 'slot', 'equipType']
    .filter(k => k in strippedWeapon)
    .join(','),
  ''
)
check(
  'C：灵器落盘保留实例字段（baseId / quality / stats / 词条 / 主副属性）',
  strippedWeapon.baseId === 'xuanbing_1' &&
    strippedWeapon.quality === '极' &&
    strippedWeapon.stats === inst.stats &&
    strippedWeapon.traits === inst.traits &&
    strippedWeapon.mainStats === inst.mainStats &&
    strippedWeapon.subStats === inst.subStats,
  true
)
check('C：落盘文本比原实例小', JSON.stringify(strippedWeapon).length < JSON.stringify(inst).length, true)

const rehydratedWeapon = JSON.parse(JSON.stringify(strippedWeapon))
check('C：水合返回有改动', hydrateItemDefFieldsOf(rehydratedWeapon), true)
check(
  'C：读档补水 name / category / series / tier',
  `${rehydratedWeapon.name}/${rehydratedWeapon.category}/${rehydratedWeapon.series}/${rehydratedWeapon.tier}`,
  '寒冰刺/灵器/xuanbing/1'
)
check(
  'C：读档补水 displayName / tierKey / qualityKey',
  `${rehydratedWeapon.displayName}|${rehydratedWeapon.tierKey}|${rehydratedWeapon.qualityKey}`,
  `${inst.displayName}|${inst.tierKey}|${inst.qualityKey}`
)
check('C：读档补水 tags 内容一致', JSON.stringify(rehydratedWeapon.tags), JSON.stringify(inst.tags))
check('C：读档补水 qualityInfo', rehydratedWeapon.qualityInfo?.name, '极品')
check(
  'C：读档补水装备槽位',
  `${rehydratedWeapon.equipSlot}/${rehydratedWeapon.slot}/${rehydratedWeapon.equipType}`,
  'weapon/weapon/weapon'
)
check(
  'C：水合后不共享底材表 / 品质表引用',
  rehydratedWeapon.tags !== inst.tags && rehydratedWeapon.qualityInfo !== inst.qualityInfo,
  true
)
check('C：灵器 剥→补 逐字段一致', sameItem(rehydratedWeapon, inst), true)
check('C：老档（字段齐全）水合为 no-op', hydrateItemDefFieldsOf(JSON.parse(JSON.stringify(inst))), false)
check(
  'C：剥→补→再剥 幂等',
  JSON.stringify(stripItemSaveFieldsOf(rehydratedWeapon)) === JSON.stringify(strippedWeapon),
  true
)

// 灵兽：type / species / rarity / combatAttributes 也由底材+成色（+等级）现算
const strippedBeast = stripItemSaveFieldsOf(beastInst)
check(
  'C：灵兽落盘剥掉 type / species / rarity / combatAttributes 等',
  ['name', 'category', 'type', 'series', 'tier', 'description', 'tags', 'displayName', 'tierKey', 'qualityKey', 'species', 'rarity', 'combatAttributes']
    .filter(k => k in strippedBeast)
    .join(','),
  ''
)
check(
  'C：灵兽落盘保留实例字段（level / xp / petVersion / quality / 初阶）',
  strippedBeast.level === 1 &&
    strippedBeast.xp === 0 &&
    strippedBeast.petVersion === 1 &&
    strippedBeast.quality === '中' &&
    strippedBeast.baseId === 'boar_2',
  true
)
const rehydratedBeast = JSON.parse(JSON.stringify(strippedBeast))
hydrateItemDefFieldsOf(rehydratedBeast)
check(
  'C：灵兽读档补回 type=pet / species / rarity',
  `${rehydratedBeast.type}/${rehydratedBeast.species}/${rehydratedBeast.rarity}`,
  'pet/妖兽/spiritual'
)
check(
  'C：灵兽读档按等级补回面板（生命 1920）',
  `${rehydratedBeast.combatAttributes?.health}/${rehydratedBeast.combatAttributes?.attack}`,
  '1920/96'
)
check('C：灵兽 剥→补 逐字段一致', sameItem(rehydratedBeast, beastInst), true)

// 灵材（固定成色）：同样剥离展示字段
const strippedMat = stripItemSaveFieldsOf(fixedMatInst)
check(
  'C：灵材落盘剥掉展示字段',
  ['name', 'category', 'type', 'series', 'tier', 'description', 'tags', 'displayName', 'tierKey', 'qualityKey']
    .filter(k => k in strippedMat)
    .join(','),
  ''
)
const rehydratedMat = JSON.parse(JSON.stringify(strippedMat))
hydrateItemDefFieldsOf(rehydratedMat)
check(
  'C：灵材读档补回 name / displayName / tierKey',
  `${rehydratedMat.name}/${rehydratedMat.displayName}/${rehydratedMat.tierKey}`,
  `${fixedMatInst.name}/${fixedMatInst.displayName}/${fixedMatInst.tierKey}`
)
check('C：灵材 剥→补 逐字段一致', sameItem(rehydratedMat, fixedMatInst), true)

// 老档异常值不悄悄改：调过阶的灵器 / 改过描述的灵器 / 面板没跟等级的老灵兽
const legacyWeapon = { ...inst, tier: 2, displayName: '二阶极品【寒冰刺】', tierKey: '2极' }
const strippedLegacy = stripItemSaveFieldsOf(legacyWeapon)
check(
  'C：调过阶的老实例保留 tier / displayName / tierKey',
  `${strippedLegacy.tier}/${strippedLegacy.displayName}/${strippedLegacy.tierKey}`,
  '2/二阶极品【寒冰刺】/2极'
)
check('C：调过阶的老实例其余静态字段照剥（name 不落盘）', 'name' in strippedLegacy, false)
const rehydratedLegacy = JSON.parse(JSON.stringify(strippedLegacy))
hydrateItemDefFieldsOf(rehydratedLegacy)
check(
  'C：水合不覆盖已有旧值（调过阶仍为 2 阶）',
  `${rehydratedLegacy.tier}/${rehydratedLegacy.displayName}/${rehydratedLegacy.tierKey}`,
  '2/二阶极品【寒冰刺】/2极'
)
check(
  'C：调过阶的老实例其余字段补齐（name 恢复）',
  rehydratedLegacy.name === '寒冰刺' && rehydratedLegacy.description === inst.description,
  true
)

const legacyBeast = {
  ...beastInst,
  level: 9,
  combatAttributes: { health: 1, attack: 1, defense: 1, speed: 1 }
}
const strippedLegacyBeast = stripItemSaveFieldsOf(legacyBeast)
check(
  'C：面板与等级对不上的老灵兽保留 combatAttributes',
  strippedLegacyBeast.combatAttributes?.health,
  1
)
check('C：老灵兽其余静态字段照剥（name 不落盘）', 'name' in strippedLegacyBeast, false)
const rehydratedLegacyBeast = JSON.parse(JSON.stringify(strippedLegacyBeast))
hydrateItemDefFieldsOf(rehydratedLegacyBeast)
check(
  'C：水合不覆盖老灵兽的旧面板',
  rehydratedLegacyBeast.combatAttributes?.health,
  1
)

// 无底材条目（符箓 / 丹药 / 阵法 / crafted）不在剥离范围
const artItem = {
  id: 'art_alchemy_test_1',
  baseId: 'art_alchemy_test',
  category: '丹药',
  name: '回血丹',
  tier: 1,
  quality: '中',
  count: 3
}
check('C：无底材条目落盘原样返回', stripItemSaveFieldsOf(artItem) === artItem, true)
check('C：无底材条目水合为 no-op', hydrateItemDefFieldsOf(artItem), false)

// 全容器（背包 / 已穿 / 出战 / 子嗣装备 / 药浴池）
const miniState = {
  items: [JSON.parse(JSON.stringify(inst)), JSON.parse(JSON.stringify(fixedMatInst))],
  equippedArtifacts: {
    weapon: { ...JSON.parse(JSON.stringify(inst)), id: 'eq1', instanceId: 'eq1' }
  },
  activePet: JSON.parse(JSON.stringify(beastInst)),
  bath: { pool: { stock: [JSON.parse(JSON.stringify(fixedMatInst))], lastConvertSeconds: 0, convertedTotal: 0 } },
  offspring: {
    list: [
      { id: 'c1', equipment: { weapon: { ...JSON.parse(JSON.stringify(inst)), id: 'ce1', instanceId: 'ce1' } } },
      { id: 'c2' }
    ]
  }
}
const miniBefore = JSON.stringify(miniState)
const compactMini = await stripItemDefsForSaveOf(miniState, { sliceMs: Infinity })
check(
  'C：落盘副本剥离全部容器的静态字段',
  [
    'name' in compactMini.items[0],
    'name' in compactMini.equippedArtifacts.weapon,
    'name' in compactMini.activePet,
    'name' in compactMini.bath.pool.stock[0],
    'name' in compactMini.offspring.list[0].equipment.weapon
  ].join(','),
  'false,false,false,false,false'
)
check('C：落盘剥离不改内存 state', JSON.stringify(miniState) === miniBefore, true)
const reloadMini = JSON.parse(JSON.stringify(compactMini))
check('C：读档水合返回有改动', hydrateItemDefsOnLoadOf(reloadMini), true)
check(
  'C：读档水合覆盖全部容器',
  [
    reloadMini.items[0].displayName === inst.displayName,
    reloadMini.items[0].tags?.mid?.length === inst.tags.mid.length,
    reloadMini.equippedArtifacts.weapon.qualityInfo?.name === '极品',
    reloadMini.activePet.combatAttributes?.health === 1920,
    reloadMini.bath.pool.stock[0].name === fixedMatInst.name,
    reloadMini.offspring.list[0].equipment.weapon.tierKey === inst.tierKey
  ].join(','),
  'true,true,true,true,true,true'
)
check('C：老档 state 水合 no-op', hydrateItemDefsOnLoadOf(JSON.parse(JSON.stringify(miniState))), false)

// ================= 汇总 =================
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言${FILTER ? `（filter=${FILTER}）` : ''}`)
  process.exit(0)
}
console.log(`\n${passed}/${passed + failed} 通过`)
if (failed) {
  console.error(`${failed} 条断言失败`)
  process.exit(1)
}
