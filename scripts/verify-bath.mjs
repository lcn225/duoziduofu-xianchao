// 炼体药浴断言（B4a，2026-10-27）
//
// 覆盖：
//   · 参数表（真值表 §5.11 的 18 行 / cap 倍率 / 边界夹取）
//   · 单件产气（五档 × 四成色）、器/兽不产气、灵植可吃
//   · **实例没有 fateElement 时靠 baseId 回查**（最容易踩的一条）
//   · 防呆漏斗九条排除规则
//   · 吞噬优先级（阶升序 → 成色升序 → 背包原顺序）
//   · 软上限（判断在加之前、加时不截断）与五系全满停嘴
//   · 吸收条件（五系同时 ≥ floor）与扣减
//   · 整轮「先补后吸」、满级停嘴、建池后只吸不补（B4b 闸门）
//   · 预览与执行 deep equal
//   · 运行时层：settleBodyRound 扣背包 / 写药力 / 交 cultivateBody；cultivateBody 余数连升
//   · 静态扫描：纯函数层不 import Vue / Pinia / store、不用 Math.random、不写 saveData
//
//   node scripts/verify-bath.mjs
//   node scripts/verify-bath.mjs --list
//   VERIFY_FILTER=吞 node scripts/verify-bath.mjs --quiet
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BATH_ELEMENTS,
  BATH_EPS,
  BATH_MAX_LEVEL,
  BATH_PARAMS,
  BATH_POOL_CONVERT_PER_HOUR,
  BATH_POOL_LEVELS,
  BATH_POOL_MAX_LEVEL,
  BATH_POOL_UNLOCK_MANOR_LEVEL,
  QUALITY_COEF,
  TIER_BASE_YIELD,
  absorbOnce,
  addBathPoolStock,
  bathCandidates,
  bathLogText,
  bathParamsOf,
  bathPoolCapMultiplierOf,
  bathPoolLevelOf,
  bathPoolStockLimitOf,
  canAbsorb,
  convertBathPool,
  createBathPoolState,
  diagnoseBathShortageOf,
  elementOf,
  emptyMedicine,
  isBathEligible,
  medicinePctOf,
  normalizeBathPool,
  planBathRound,
  planPoolFill,
  planTopUp,
  sortBathCandidates,
  yieldOf
} from '../src/plugins/bath.js'
import { ITEM_POOL } from '../src/plugins/items.js'
import { countUnits } from '../src/plugins/stacks.js'
import { actions as bathActions, getters as bathGetters } from '../src/stores/modules/bath.js'
import { actions as coreActions } from '../src/stores/modules/core.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const eq = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => eq(v, b[i]))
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

// ---------- 造数据：全部从真实物品池里捞，别手搓假底材 ----------
const baseOf = (category, element) =>
  ITEM_POOL.find(item => item.category === category && item.fateElement === element)

let seq = 0
/** 造一个背包实例（**故意不带 fateElement**，与 createItemInstance 的真实产物一致） */
const inst = (base, patch = {}) => {
  seq += 1
  return {
    id: patch.id || `inst_test_${seq}`,
    baseId: base.id,
    name: base.name,
    displayName: base.name,
    category: base.category,
    type: base.type,
    series: base.series,
    tier: base.tier,
    quality: '中',
    location: 'inventory',
    equippedBy: null,
    ...patch
  }
}
const byTier = (tier, quality = '中', category = '灵材', element = 'wood') => {
  const base = ITEM_POOL.find(
    item => item.category === category && item.fateElement === element && item.tier === tier
  )
  return inst(base, { quality })
}
/** 五系各一件（T1 / 中，产气 12） */
const fiveOfAKind = () => BATH_ELEMENTS.map(el => byTier(1, '中', '灵材', el))

// ================= 一、参数表 =================
check('参数表 30 级', Object.keys(BATH_PARAMS).length, 30)
check('L1 = 26 / 5 / 15', `${BATH_PARAMS[1].gain}/${BATH_PARAMS[1].floor}/${BATH_PARAMS[1].cap}`, '26/5/15')
check('L10 = 12 / 11 / 33', `${BATH_PARAMS[10].gain}/${BATH_PARAMS[10].floor}/${BATH_PARAMS[10].cap}`, '12/11/33')
// B9-c：旧 18 行的锻骨四档按 11/14/17/20、洗髓四档按 21/24/27/30 铺到 10 格
check('L11 = 16 / 33 / 99（锻骨一层）', `${BATH_PARAMS[11].gain}/${BATH_PARAMS[11].floor}/${BATH_PARAMS[11].cap}`, '16/33/99')
check('L14 = 15 / 40 / 120（旧锻骨中）', `${BATH_PARAMS[14].gain}/${BATH_PARAMS[14].floor}/${BATH_PARAMS[14].cap}`, '15/40/120')
check('L17 = 14 / 47 / 141（旧锻骨后）', `${BATH_PARAMS[17].gain}/${BATH_PARAMS[17].floor}/${BATH_PARAMS[17].cap}`, '14/47/141')
check('L20 = 11 / 55 / 165（旧锻骨圆满）', `${BATH_PARAMS[20].gain}/${BATH_PARAMS[20].floor}/${BATH_PARAMS[20].cap}`, '11/55/165')
check('L21 = 15 / 162 / 486（洗髓一层）', `${BATH_PARAMS[21].gain}/${BATH_PARAMS[21].floor}/${BATH_PARAMS[21].cap}`, '15/162/486')
check('L30 = 13 / 243 / 729（洗髓十层）', `${BATH_PARAMS[30].gain}/${BATH_PARAMS[30].floor}/${BATH_PARAMS[30].cap}`, '13/243/729')
check('cap 恒等于 3 × floor', Object.values(BATH_PARAMS).every(r => eq(r.cap, r.floor * 3)), true)
check('floor 逐级不减', Object.keys(BATH_PARAMS).map(Number).sort((a, b) => a - b)
  .every((lv, i, arr) => i === 0 || BATH_PARAMS[lv].floor >= BATH_PARAMS[arr[i - 1]].floor), true)
check('bathParamsOf(1) 取 L1', bathParamsOf(1).gain, 26)
check('炼体等级 0 → 夹到 L1', bathParamsOf(0).level, 1)
check('炼体等级 99 → 夹到 L30', bathParamsOf(99).level, BATH_MAX_LEVEL)
check('L19~L30 不再复用旧 L18 行（B9-c 缺口）', bathParamsOf(24).floor !== bathParamsOf(30).floor, true)
check('脏值 null → L1', bathParamsOf(null).level, 1)
check('cap 倍率只乘 cap 的 1.5（22.5）', bathParamsOf(1, { capMultiplier: 1.5 }).cap, 22.5)
check('cap 倍率不碰 gain', bathParamsOf(1, { capMultiplier: 4 }).gain, 26)
check('cap 倍率不碰 floor', bathParamsOf(1, { capMultiplier: 4 }).floor, 5)
check('倍率 0 / 负数 → 当 1', bathParamsOf(1, { capMultiplier: 0 }).cap, 15)

// ================= 二、产气 =================
check('T1 下品产气 10', yieldOf(byTier(1, '下')), 10)
check('T1 中品产气 12', yieldOf(byTier(1, '中')), 12)
check('T1 上品产气 15', yieldOf(byTier(1, '上')), 15)
check('T1 极品产气 20', yieldOf(byTier(1, '极')), 20)
check('T5 极品产气 800', yieldOf(byTier(5, '极')), TIER_BASE_YIELD[5] * QUALITY_COEF['极'])
check('成色缺失 → 按中品 1.2', yieldOf(byTier(1, undefined)), 12)
check('阶越界 → 0', yieldOf({ tier: 9, quality: '中' }), 0)

const woodMat = baseOf('灵材', 'wood')
const beast = baseOf('灵兽', 'beast')
const earthGear = baseOf('灵器', 'earth')
const woodPlant = baseOf('灵植', 'wood')
check('灵材金系 -> metal', elementOf(inst(baseOf('灵材', 'metal'))), 'metal')
check('★实例无 fateElement 也能靠 baseId 认出木系', elementOf(inst(woodMat)), 'wood')
check('★灵植（整株）也能认出水系', elementOf(inst(baseOf('灵植', 'water'))), 'water')
check('灵兽（beast）不产五系', elementOf(inst(beast)), null)
check('底材直接传进来也认（用 id 回查）', elementOf(woodMat), 'wood')
check('空对象 → null', elementOf({}), null)
check('灵植可以进药浴', isBathEligible(inst(woodPlant)), true)
check('灵器（器物）不能进药浴', isBathEligible(inst(earthGear)), false)
check('灵兽不能进药浴', isBathEligible(inst(beast)), false)
check('vessel 灵材不产气 → 不吃', isBathEligible(inst(baseOf('灵材', 'vessel'))), false)

// ================= 三、防呆漏斗 =================
const plain = inst(woodMat)
check('普通灵材可吃', isBathEligible(plain), true)
check('品种锁 → 不吃', isBathEligible(plain, { lockedSpecies: [plain.baseId] }), false)
check('别的品种锁不影响', isBathEligible(plain, { lockedSpecies: ['别的东西'] }), true)
check('同参占用的品种 → 不吃', isBathEligible(plain, { activeFateItemId: plain.baseId }), false)
check('出战中灵宠 → 不吃', isBathEligible(plain, { activePetId: plain.id }), false)
check('装备中（equippedBy）→ 不吃', isBathEligible({ ...plain, equippedBy: '桂冈' }), false)
check('不在背包（location）→ 不吃', isBathEligible({ ...plain, location: 'secretRealm' }), false)
check('子嗣装备占用 → 不吃', isBathEligible(plain, { equippedIds: [plain.id] }), false)
check('没有实例 id → 不吃', isBathEligible({ ...plain, id: null }), false)
check('null → 不吃', isBathEligible(null), false)

// ================= 四、优先级 =================
const lowTierHigh = byTier(1, '极', '灵材', 'wood')
const lowTierLow = byTier(1, '下', '灵材', 'wood')
const lowTierMidA = byTier(1, '中', '灵材', 'wood')
const lowTierMidB = byTier(1, '中', '灵材', 'wood')
const highTier = byTier(3, '下', '灵材', 'wood')
const ordered = sortBathCandidates([highTier, lowTierHigh, lowTierMidB, lowTierLow, lowTierMidA])
check(
  '优先级：阶升序 → 成色升序 → 背包原顺序',
  ordered.map(item => item.id),
  [lowTierLow.id, lowTierMidB.id, lowTierMidA.id, lowTierHigh.id, highTier.id]
)
check(
  'bathCandidates 自动剔除不合格的',
  bathCandidates([plain, inst(beast), plain], { lockedSpecies: [plain.baseId] }).length,
  0
)
// P62 第二刀（2026-11-15）：排序从「包 {item,index} + 比较器」换成稳定计数桶，
// 输出必须与旧的稳定比较排序**逐位相同**（这里把旧算法原样留作参照）
const QUALITY_SEQ = { 下: 0, 中: 1, 上: 2, 极: 3 }
const refSortBath = list =>
  list
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        Number(a.item.tier) - Number(b.item.tier) ||
        (QUALITY_SEQ[a.item.quality] ?? 1) - (QUALITY_SEQ[b.item.quality] ?? 1) ||
        a.index - b.index
    )
    .map(entry => entry.item)
const shuffle = [
  byTier(2, '中'), byTier(1, '极'), byTier(3, '下'), byTier(1, '中'),
  byTier(2, '下'), byTier(1, '上'), byTier(3, '极'), byTier(1, '中')
]
check(
  '计数桶排序与旧比较器逐位相同',
  sortBathCandidates(shuffle).map(item => item.id),
  refSortBath(shuffle).map(item => item.id)
)
const sameKeyItems = shuffle.filter(item => item.tier === 1 && item.quality === '中')
check(
  '计数桶排序：全部同键时保持原顺序',
  sortBathCandidates(sameKeyItems).map(item => item.id),
  sameKeyItems.map(item => item.id)
)

// ================= 五、软上限与停嘴 =================
const p1 = bathParamsOf(1)
const top1 = planTopUp({ items: [byTier(1, '中'), byTier(1, '中'), byTier(1, '中')], params: p1 })
check('软上限：两件就把木系顶穿到 24（不截断）', top1.medicine.wood, 24)
check('软上限：第三件被跳过（加之前判 cap）', top1.consumed.length, 2)
const top2 = planTopUp({
  items: [byTier(1, '中')],
  medicine: { ...emptyMedicine(), wood: 15 },
  params: p1
})
check('木系已满 15 → 不再吃木系', top2.consumed.length, 0)
const top3 = planTopUp({
  items: fiveOfAKind(),
  medicine: { metal: 15, wood: 15, water: 15, fire: 15, earth: 15 },
  params: p1
})
check('五系全满 → 整体停嘴、材料留在背包', top3.consumed.length, 0)
const top4 = planTopUp({ items: [], params: p1 })
check('没材料 → 一件不吃', top4.consumed.length, 0)
check('没材料 → 药力不变', top4.medicine.wood, 0)

// ================= 六、吸收 =================
check('floor 边界：五系恰好 5 → 可吸收', canAbsorb({ metal: 5, wood: 5, water: 5, fire: 5, earth: 5 }, p1), true)
check('缺一系（木 4）→ 不能吸', canAbsorb({ metal: 9, wood: 4, water: 9, fire: 9, earth: 9 }, p1), false)
const abs1 = absorbOnce({ metal: 9, wood: 9, water: 9, fire: 9, earth: 9 }, p1)
check('吸一次扣五系各 floor', abs1.medicine.wood, 4)
check('吸一次得 gain', abs1.gained, 26)
check('吸一次标记 absorbed', abs1.absorbed, true)
const abs2 = absorbOnce({ metal: 9, wood: 4, water: 9, fire: 9, earth: 9 }, p1)
check('不够 floor → 药力原样退回', `${abs2.absorbed}/${abs2.medicine.wood}`, 'false/4')
check('EPS：差 1e-9 仍算够', canAbsorb({ metal: 5 - 1e-9, wood: 5, water: 5, fire: 5, earth: 5 }, p1), true)

// ================= 七、整轮（先补后吸） =================
// ⚠ 同一组材料只造一次：`planBathRound` 是纯函数不改输入，但每次 `fiveOfAKind()`
//   都会生成新的实例 id —— 预览与执行要用**同一份**才能比 deep equal。
const FIVE = fiveOfAKind()
const round1 = planBathRound({ items: FIVE, medicine: emptyMedicine(), bodyLevel: 1 })
check('空药力开局：先补 5 件', round1.consumed.length, 5)
check('补完每系 12，吸完剩 7', round1.medicine.metal, 7)
check('补完就吸 → 本轮有收益', round1.gained, 26)
check('本轮标记已补料', round1.toppedUp, true)

const round2 = planBathRound({ items: [], medicine: { metal: 7, wood: 7, water: 7, fire: 7, earth: 7 }, bodyLevel: 1 })
check('药力够、没材料 → 照样吸', round2.absorbed, true)
check('没材料也能吸完剩 2', round2.medicine.metal, 2)

const round3 = planBathRound({ items: FIVE, medicine: emptyMedicine(), bodyLevel: 1, maxed: true })
check('满级 → 不吃材料', round3.consumed.length, 0)
check('满级 → 不吸收', round3.absorbed, false)

const round4 = planBathRound({
  items: FIVE,
  medicine: emptyMedicine(),
  bodyLevel: 1,
  instantTopUp: false
})
check('建池后（B4b 闸门）→ 不吃材料', round4.consumed.length, 0)
check('建池后有空药力 → 也吸不出来', round4.absorbed, false)
const round5 = planBathRound({
  items: FIVE,
  medicine: { metal: 9, wood: 9, water: 9, fire: 9, earth: 9 },
  bodyLevel: 1,
  instantTopUp: false
})
check('建池后药力够 → 只吸不补', `${round5.absorbed}/${round5.consumed.length}`, 'true/0')

const preview = planBathRound({ items: FIVE, medicine: emptyMedicine(), bodyLevel: 1 })
const actual = planBathRound({ items: FIVE, medicine: emptyMedicine(), bodyLevel: 1 })
check(
  '预览与执行 deep equal（同一套 opts）',
  JSON.stringify(preview) === JSON.stringify(actual),
  true
)

// ================= 八、文案与百分比 =================
check('文案：吞噬 + 吸收', bathLogText(round1), '吞噬 5 件灵材 · 体魄 +26')
check(
  '文案：只吃没吸',
  bathLogText(planBathRound({ items: [byTier(1, '中')], medicine: emptyMedicine(), bodyLevel: 1 })),
  '吞噬 1 件灵材（药力不足，未吸收）'
)
check('文案：什么都没有', bathLogText(planBathRound({ items: [], medicine: emptyMedicine(), bodyLevel: 1 })), '药力不足，未吸收')
check('文案：空结果', bathLogText(null), '')
check('百分比：满 cap = 100%', medicinePctOf({ metal: 15 }, 15).metal, 100)
check('百分比：半 cap = 50%', medicinePctOf({ metal: 7.5 }, 15).metal, 50)
check('百分比：超 cap 夹到 100%', medicinePctOf({ metal: 30 }, 15).metal, 100)

// ================= 九、运行时层（mock store） =================
// 只验「扣背包 / 写药力 / 交 cultivateBody」这几步接线；纯函数细节上面已经覆盖。
const BODY_CAPS = { 1: 80, 2: 100 }
const makePlayer = patch => {
  const base = {
  bath: { medicine: emptyMedicine() },
  items: [],
  bodyLevel: 1,
  bodyRealm: '炼体一层',
  bodyCultivation: 0,
  maxBodyCultivation: BODY_CAPS[1],
  level: 1,
  cultivation: 0,
  maxCultivation: 100,
  spirit: 0,
  luck: 1,
  rebirthCultivationMultiplier: 1,
  totalCultivationTime: 0,
  isBreakthroughBlocked: false,
  lockedSpecies: [],
  activePet: null,
  practice: { fateItems: { active: null } },
  estate: { buildings: { manor: 1 } },
  saved: 0,
  saveData() {
    this.saved += 1
  },
  /** 简化版突破：够上限就升一级、清 0（真版在 core.js，余数由 cultivateBody 自己接） */
  tryBodyBreakthrough() {
    if (this.bodyLevel >= BATH_MAX_LEVEL) return
    this.bodyLevel += 1
    this.maxBodyCultivation = BODY_CAPS[this.bodyLevel] || this.maxBodyCultivation
    this.bodyCultivation = 0
  },
  ...bathActions,
  cultivateBody: coreActions.cultivateBody
  }
  // getters 必须定义成**访问器**，不能当普通方法展开 ——
  // `bathPlanOptions` 里读的是 `this.bathMedicine`（值），展开成函数会拿到函数对象
  for (const [key, fn] of Object.entries(bathGetters)) {
    Object.defineProperty(base, key, {
      get: () => fn.call(base),
      enumerable: true,
      configurable: true
    })
  }
  return Object.assign(base, patch)
}

const player = makePlayer({ items: fiveOfAKind() })
const usedIds = player.items.map(item => item.id)
const r = player.settleBodyRound()
check('运行时：一轮吞掉 5 件', usedIds.every(id => !player.items.some(item => item.id === id)), true)
check('运行时：留下的药力 = 吸完的 7', player.bath.medicine.wood, 7)
check('运行时：体魄 +26', player.bodyCultivation, 26)
check('运行时：返回结果带 consumed', r.consumed.length, 5)
check('运行时：落盘一次（cultivateBody 里存）', player.saved, 1)

const noMat = makePlayer({ items: [], bath: { medicine: { metal: 9, wood: 4, water: 9, fire: 9, earth: 9 } } })
noMat.settleBodyRound()
check('运行时：药力不够又没有料 → 不动体魄', noMat.bodyCultivation, 0)
check('运行时：不落盘（什么都没变）', noMat.saved, 0)

const eatOnly = makePlayer({ items: [byTier(1, '中'), byTier(1, '中')] })
eatOnly.settleBodyRound()
check('运行时：只吃料没吸收 → 自己落盘', eatOnly.saved, 1)
check('运行时：吃了但五系不全 → 药力写回', eatOnly.bath.medicine.wood, 24)

// cultivateBody：一次加超一级 → 循环突破 + 余数携带
const big = makePlayer({})
big.cultivateBody(104)
check('运行时：104 点体魄 → 升到 L2', big.bodyLevel, 2)
check('运行时：余数 24 带到下一级（不再清零丢）', big.bodyCultivation, 24)

// ================= 九点五、药浴池（B4b，《炼体药浴》§九 / 真值表 §5.11b） =================

// ---- 等级表 ----
check('药浴池 5 级', Object.keys(BATH_POOL_LEVELS).length, 5)
check('池子等级上限 = 5', BATH_POOL_MAX_LEVEL, 5)
check('药浴池解锁 = 乡侯府 Lv.2', BATH_POOL_UNLOCK_MANOR_LEVEL, 2)
check('转换速率恒定 1 件/小时', BATH_POOL_CONVERT_PER_HOUR, 1)
check('Lv1 存量 100 / 药力 ×1', `${bathPoolStockLimitOf(1)}/${bathPoolCapMultiplierOf(1)}`, '100/1')
check('Lv2 存量 300 / 药力 ×1.5', `${bathPoolStockLimitOf(2)}/${bathPoolCapMultiplierOf(2)}`, '300/1.5')
check('Lv3 存量 1,000 / 药力 ×2', `${bathPoolStockLimitOf(3)}/${bathPoolCapMultiplierOf(3)}`, '1000/2')
check('Lv4 存量 3,000 / 药力 ×3', `${bathPoolStockLimitOf(4)}/${bathPoolCapMultiplierOf(4)}`, '3000/3')
check('Lv5 存量 10,000 / 药力 ×4', `${bathPoolStockLimitOf(5)}/${bathPoolCapMultiplierOf(5)}`, '10000/4')
check('没建池（0）→ 存量上限 0', bathPoolStockLimitOf(0), 0)
check('没建池（0）→ 药力倍率 1（浴桶口径）', bathPoolCapMultiplierOf(0), 1)
check('脏值 null → 0', bathPoolLevelOf(null), 0)
check('等级 99 → 夹到 5', bathPoolLevelOf(99), 5)
check('Lv2 药力上限 = 浴桶 cap × 1.5（15 → 22.5）', bathParamsOf(1, { capMultiplier: bathPoolCapMultiplierOf(2) }).cap, 22.5)

// ---- 归一化 ----
check('池子默认状态：空仓 + 游标 0', createBathPoolState().stock.length, 0)
check('老档没有 pool → 重建默认', normalizeBathPool(null).lastConvertSeconds, 0)
check('stock 被写成非数组 → 兜成空', normalizeBathPool({ stock: 3 }).stock.length, 0)
check('缺 id 的脏条目 → 扔掉', normalizeBathPool({ stock: [{ name: 'x' }] }).stock.length, 0)
check('负数游标 → 夹到 0', normalizeBathPool({ lastConvertSeconds: -5 }).lastConvertSeconds, 0)
check('累计转换保留', normalizeBathPool({ convertedTotal: 42 }).convertedTotal, 42)

// ---- 2026-12-26 存档瘦身 A：池内存量堆叠（一件一条 → 一摞带 count） ----
const legacyWood = byTier(1, '中', '灵材', 'wood')
const legacyStock = [
  { ...legacyWood, id: 'lg_1', count: 1, location: 'estate' },
  { ...legacyWood, id: 'lg_2', count: 1, location: 'estate' },
  { ...legacyWood, id: 'lg_3', count: 1, location: 'estate' }
]
const normLegacy = normalizeBathPool({ stock: legacyStock, lastConvertSeconds: 0, convertedTotal: 0 })
check('老档一件一条 → 并成 1 摞', normLegacy.stock.length, 1)
check('老档并摞后件数不变（3 件）', countUnits(normLegacy.stock), 3)
check('并摞保留第一条 id（身份不重发）', normLegacy.stock[0].id, 'lg_1')
check('并摞不改入参（纯函数）', legacyStock.length, 3)
const mergedAdd = addBathPoolStock(
  normLegacy.stock,
  [{ ...legacyWood, id: 'pick_same', count: 1, location: 'inventory' }, byTier(2, '中', '灵材', 'wood')],
  item => `new_${item.baseId}`
)
check('投入并入已有堆：不新开条目', mergedAdd.stock.length, 2)
check('投入并入已有堆：count 累加 3+1', mergedAdd.stock[0].count, 4)
check('投入并入已有堆：保留池内原 id', mergedAdd.stock[0].id, 'lg_1')
check('新堆发新 id + location=estate', `${mergedAdd.stock[1].id}/${mergedAdd.stock[1].location}`, 'new_' + mergedAdd.stock[1].baseId + '/estate')
check('投入件数返回', mergedAdd.moved, 2)

// ---- 转换：1 件/小时 ----
const poolStock = () => [byTier(1, '中'), byTier(1, '中')]
const conv0 = convertBathPool(
  { stock: poolStock(), lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 3599, medicine: emptyMedicine(), params: p1 }
)
check('不到 1 小时 → 一件不转', conv0.converted.length, 0)
check('不到 1 小时 → 游标不动（不会半件）', conv0.pool.lastConvertSeconds, 0)

const conv1 = convertBathPool(
  { stock: poolStock(), lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 3600, medicine: emptyMedicine(), params: p1 }
)
check('正好 1 小时 → 转 1 件', conv1.converted.length, 1)
check('转完药力 +12（T1 中品）', conv1.medicine.wood, 12)
check('存量少 1 件', conv1.pool.stock.length, 1)
check('游标推到 1 小时', conv1.pool.lastConvertSeconds, 3600)
check('累计转换 +1', conv1.pool.convertedTotal, 1)

const conv2 = convertBathPool(
  { stock: poolStock(), lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 7200, medicine: emptyMedicine(), params: p1 }
)
check('2 小时 → 转 2 件', conv2.converted.length, 2)
check('2 小时 → 药力 24（软上限不截断）', conv2.medicine.wood, 24)

// ---- 空转不攒 / 跳过满系 ----
const poolFull = { metal: 15, wood: 15, water: 15, fire: 15, earth: 15 }
const convFull = convertBathPool(
  { stock: poolStock(), lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 3600 * 5, medicine: poolFull, params: p1 }
)
check('五系全满 → 一件不转（材料留在池中）', convFull.converted.length, 0)
check('全满时游标照样推进（空转不攒）', convFull.pool.lastConvertSeconds, 3600 * 5)
check('全满时药力不变', convFull.medicine.wood, 15)

const convAfterFull = convertBathPool(
  { stock: poolStock(), lastConvertSeconds: 3600 * 5, convertedTotal: 0 },
  { nowSeconds: 3600 * 6, medicine: { ...poolFull, wood: 0 }, params: p1 }
)
check('吸空木系后只转新的 1 小时，不补之前的 5 小时', convAfterFull.converted.length, 1)

const convSkip = convertBathPool(
  {
    stock: [byTier(1, '中', '灵材', 'wood'), byTier(1, '中', '灵材', 'metal')],
    lastConvertSeconds: 0,
    convertedTotal: 0
  },
  { nowSeconds: 3600, medicine: { ...emptyMedicine(), wood: 15 }, params: p1 }
)
check('木系到上限 → 跳过木系转金系', convSkip.converted.length, 1)
check('跳过满系后药力落在金系', convSkip.medicine.metal, 12)

const convMaxed = convertBathPool(
  { stock: poolStock(), lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 3600 * 3, medicine: emptyMedicine(), params: p1, maxed: true }
)
check('外功满级 → 池子一口不吃（与浴桶同规则）', convMaxed.converted.length, 0)
check('满级时游标照推，不攒成一次性爆发', convMaxed.pool.lastConvertSeconds, 3600 * 3)

const convEmpty = convertBathPool(
  { stock: [byTier(1, '中')], lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 3600 * 10, medicine: emptyMedicine(), params: p1 }
)
check('存量只有 1 件 → 只转 1 件', convEmpty.converted.length, 1)
check('存量空也把游标推到 10 小时（不攒）', convEmpty.pool.lastConvertSeconds, 3600 * 10)

// ---- 优先级：先低阶 → 同阶低成色 ----
const convPrio = convertBathPool(
  {
    stock: [
      byTier(3, '下', '灵材', 'wood'),
      byTier(1, '下', '灵材', 'wood'),
      byTier(1, '极', '灵材', 'metal')
    ],
    lastConvertSeconds: 0,
    convertedTotal: 0
  },
  { nowSeconds: 3600 * 3, medicine: emptyMedicine(), params: p1 }
)
check(
  '池子吞噬优先级：阶升序 → 成色升序',
  convPrio.converted.map(item => `${item.tier}:${item.quality}`),
  ['1:下', '1:极', '3:下']
)

// ---- 2026-11-30：同一摞共享 id → 只能删「真转走的那几件」，不能整摞带走 ----
// 真档：Lv.3 池 1000 件一键投入，3~4 秒清零、材料凭空消失。
// 根因 = 堆叠后同摞每件共用 id，旧实现按 id 删条目。这里用 500 条同 id 复现。
const sameIdUnit = { ...byTier(1, '中'), id: 'stack_shared' }
const sameIdStock = Array.from({ length: 500 }, () => ({ ...sameIdUnit }))
const convSharedId = convertBathPool(
  { stock: sameIdStock, lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 3600 * 6, medicine: emptyMedicine(), params: bathParamsOf(20, { capMultiplier: 2 }) }
)
check('同 id 摞：6 小时只转 6 件', convSharedId.converted.length, 6)
check('同 id 摞：池内剩 494 件（并成 1 摞后 count=494）', countUnits(convSharedId.pool.stock), 494)
check('同 id 摞：并成 1 摞而非 494 条', convSharedId.pool.stock.length, 1)
check('同 id 摞：药力只按转走的 6 件加（72）', convSharedId.medicine.wood, 72)

// 堆叠存量转换：每小时从摞里扣 1 件，扣光才删条目
const stackConvStock = [{ ...byTier(1, '中'), id: 'st_wood', count: 5, location: 'estate' }]
const stackConv = convertBathPool(
  { stock: stackConvStock, lastConvertSeconds: 0, convertedTotal: 0 },
  { nowSeconds: 7200, medicine: emptyMedicine(), params: p1 }
)
check('堆叠转换：2 小时转 2 件', stackConv.converted.length, 2)
check('堆叠转换：摞内剩 3 件', stackConv.pool.stock[0].count, 3)
check('堆叠转换：药力 +24', stackConv.medicine.wood, 24)
check('堆叠转换：不改入参 count', stackConvStock[0].count, 5)

// ---- 一键投入 ----
const fillItems = [byTier(2, '中'), byTier(1, '极'), byTier(1, '下')]
const fillPlan = planPoolFill({ items: fillItems, stock: [], stockLimit: 100 })
check('一键投入按优先级抓料', fillPlan.map(item => `${item.tier}:${item.quality}`), ['1:下', '1:极', '2:中'])
check('存量已满 → 一件不抓', planPoolFill({ items: fillItems, stock: new Array(100).fill({ id: 'x' }), stockLimit: 100 }).length, 0)
check('容量只剩 2 件 → 只抓 2 件', planPoolFill({ items: fillItems, stock: new Array(98).fill({ id: 'x' }), stockLimit: 100 }).length, 2)
check(
  '存量一摞 98 件 → 按件数只抓 2 件（不按条目数）',
  planPoolFill({ items: fillItems, stock: [{ ...byTier(1, '中'), id: 'st98', count: 98 }], stockLimit: 100 }).length,
  2
)
check(
  '品种锁 / 装备中 / 灵兽都不抓',
  planPoolFill({
    items: [inst(baseOf('灵材', 'wood')), inst(beast), { ...inst(woodMat), equippedBy: '桂冈' }],
    stock: [],
    stockLimit: 100,
    opts: { lockedSpecies: [woodMat.id] }
  }).length,
  0
)

// ---- 2026-11-07：一键投入改「五系存量均衡」 ----
// 用户真档形态（Lv.5 池 / cap 120 / floor 10）：池里 9,487 件全是金/水/土，木/火 0 件；
// 药力火只有 5 < floor ⇒ 吸收整体停摆，转换也因三系都超 cap 而停吃。只剩 513 个空位。
const pool9 = bathParamsOf(9, { capMultiplier: 4 })
check('用户真档口径：cap 120 / floor 10', `${pool9.cap}/${pool9.floor}`, '120/10')
const mkStock = (el, n) => Array.from({ length: n }, () => byTier(1, '中', '灵材', el))
const cloggedStock = [...mkStock('metal', 3000), ...mkStock('water', 3200), ...mkStock('earth', 3287)]
const backlog = [...mkStock('fire', 600), ...mkStock('wood', 600), ...mkStock('metal', 50)]
const clogPlan = planPoolFill({
  items: backlog,
  stock: cloggedStock,
  stockLimit: 10000,
  medicine: { metal: 132, wood: 20, water: 135, fire: 5, earth: 133 },
  opts: { params: pool9 }
})
const countEl = (list, el) => list.filter(item => elementOf(item) === el).length
check('★偏科池子：513 个空位全部给木/火', clogPlan.length, 513)
check('★偏科池子：已堆满的金系一件不拿', countEl(clogPlan, 'metal'), 0)
check('★偏科池子：木、火都拿到货（不再只喂一系）', countEl(clogPlan, 'wood') > 0 && countEl(clogPlan, 'fire') > 0, true)
check('★偏科池子：木、火大致对半', Math.abs(countEl(clogPlan, 'wood') - countEl(clogPlan, 'fire')) <= 1, true)

// 存量一样多时，药力缺口大的系先拿
const equalStock = mkStock('metal', 10)
const gapItems = BATH_ELEMENTS.map(el => byTier(1, '中', '灵材', el))
const gapPlan = planPoolFill({
  items: gapItems,
  stock: equalStock,
  stockLimit: 100,
  medicine: { metal: 10, wood: 5, water: 20, fire: 25, earth: 20 },
  opts: { params: { gain: 10, floor: 1, cap: 30 } }
})
check('★存量打平时按药力缺口大优先（木缺 25 最大）', elementOf(gapPlan[0]), 'wood')

// 新档（空池）：五系轮流拿，系内仍是低阶先走
const freshPlan = planPoolFill({ items: fiveOfAKind(), stock: [], stockLimit: 100, opts: { params: p1 } })
check('★空池：五系各拿一件（不再是一系吃到饱）', freshPlan.length, 5)
check('空池：五系各出现一次', BATH_ELEMENTS.map(el => countEl(freshPlan, el)).join(','), '1,1,1,1,1')

// ---- 运行时：池子接线 ----
const poolPlayer = makePlayer({
  items: fiveOfAKind(),
  estate: { buildings: { manor: 2, bathhouse: 1 } },
  clockGameTime: 0
})
check('运行时：建池后浴桶关闭（instantTopUp = false）', poolPlayer.bathPlanOptions.instantTopUp, false)
check('运行时：Lv1 药力倍率 = 1', poolPlayer.bathCapMultiplier, 1)
check('运行时：没到整小时 → 直接跳过（快路径，不碰 state）', poolPlayer.settleBathPool(1800), null)
const fillRes = poolPlayer.fillBathPool()
check('运行时：一键投入搬走 5 件', fillRes.count, 5)
check('运行时：背包清空', poolPlayer.items.length, 0)
check('运行时：池子里 5 件', poolPlayer.bath.pool.stock.length, 5)
poolPlayer.settleBathPool(3600 * 2)
check('运行时：2 小时转 2 件', poolPlayer.bath.pool.stock.length, 3)
check('运行时：药力写进 bath.medicine', poolPlayer.bath.medicine.wood > 0, true)
check('运行时：累计转换 2', poolPlayer.bath.pool.convertedTotal, 2)
const emptyRes = poolPlayer.emptyBathPool()
check('运行时：全部取出 3 件', emptyRes.count, 3)
check('运行时：取回背包', poolPlayer.items.length, 3)
check('运行时：取回后 location 回到 inventory', poolPlayer.items.every(item => item.location === 'inventory'), true)
check('运行时：建池后药浴轮不再吞背包材料', planBathRound(poolPlayer.bathPlanOptions).consumed.length, 0)

// ---- 2026-11-30：一摞投入后每件 id 唯一，转几件只少几件 ----
const stackPlayer = makePlayer({
  items: [{ ...byTier(1, '中'), id: 'stack_runtime', count: 40 }],
  estate: { buildings: { manor: 2, bathhouse: 3 } },
  clockGameTime: 0
})
const stackFill = stackPlayer.fillBathPool()
check('运行时：一摞 40 件全部投入', stackFill.count, 40)
check('运行时：投入后池内堆成 1 摞（不再 40 条）', stackPlayer.bath.pool.stock.length, 1)
check('运行时：池内那一摞 count=40', stackPlayer.bath.pool.stock[0].count, 40)
check('运行时：池内堆 id 唯一（1 条）', new Set(stackPlayer.bath.pool.stock.map(item => item.id)).size, 1)
stackPlayer.settleBathPool(3600 * 2)
check('运行时：转 2 件只少 2 件', countUnits(stackPlayer.bath.pool.stock), 38)
check('运行时：药力只按 2 件加', stackPlayer.bath.medicine.wood, 24)
const stackEmpty = stackPlayer.emptyBathPool()
check('运行时：剩余 38 件全部取回', stackEmpty.count, 38)
check('运行时：取回后合并回一摞', stackPlayer.items.length, 1)
check('运行时：取回的件数守恒', stackPlayer.items[0].count, 38)
check('运行时：堆叠后 bathPoolView 仍按件数展示', makePlayer({
  estate: { buildings: { manor: 2, bathhouse: 1 } },
  bath: { medicine: emptyMedicine(), pool: { stock: [{ ...byTier(1, '中'), id: 'view_st', count: 7, location: 'estate' }], lastConvertSeconds: 0, convertedTotal: 0 } }
}).bathPoolView.stockCount, 7)

const noPool = makePlayer({ items: fiveOfAKind() })
check('运行时：没建池 settleBathPool 返回 null', noPool.settleBathPool(3600 * 10), null)
check('运行时：没建池一键投入被拒', noPool.fillBathPool().ok, false)
check('运行时：空池子「全部取出」被拒', noPool.emptyBathPool().ok, false)

const lv2Player = makePlayer({
  estate: { buildings: { manor: 2, bathhouse: 2 } },
  bodyLevel: 1
})
check('运行时：Lv2 池子药力倍率 ×1.5', lv2Player.bathCapMultiplier, 1.5)
check('运行时：Lv2 池子 cap = 22.5', lv2Player.bathParams.cap, 22.5)
check('运行时：Lv2 存量上限 300', lv2Player.bathPoolView.stockLimit, 300)
check('运行时：bathPoolView 带转换速率', lv2Player.bathPoolView.perHour, 1)

// ================= 九点五、#38 药浴池短板系诊断（纯展示，不登 R） =================
const fullMed = { metal: 5, wood: 5, water: 5, fire: 5, earth: 5 }
const diagFull = diagnoseBathShortageOf({ medicine: fullMed, params: p1 })
check('短板诊断：五系达 floor 即 ready', diagFull.ready, true)
check('短板诊断：无短板系', diagFull.shortages.length, 0)
check('短板诊断：ready 时摘要为空', diagFull.summaryText, '')

const diagFire = diagnoseBathShortageOf({ medicine: { ...fullMed, fire: 1 }, params: p1 })
check('短板诊断：火系短板 1/5', diagFire.ready, false)
check('短板诊断：只报火系', diagFire.shortages.map(s => s.element).join(','), 'fire')
check('短板诊断：差值 4、中文标签火', `${diagFire.shortages[0].label}/${diagFire.shortages[0].gap}`, '火/4')
check('短板诊断：摘要含火系差值', diagFire.summaryText, '短板：火系 1/5（差 4）')

const diagMulti = diagnoseBathShortageOf({
  medicine: { metal: 5, wood: 0, water: 5, fire: 3, earth: 5 },
  params: p1
})
check('短板诊断：多系按五系顺序报', diagMulti.shortages.map(s => s.label).join('、'), '木、火')
check(
  '短板诊断：容差内不算短板',
  diagnoseBathShortageOf({
    medicine: { ...fullMed, metal: p1.floor - BATH_EPS / 10 },
    params: p1
  }).ready,
  true
)
check(
  '短板诊断：脏药力按 0 兜底',
  diagnoseBathShortageOf({ medicine: { fire: null }, params: p1 }).shortages.length,
  5
)

const poolFire = byTier(1, '中', '灵材', 'fire')
const poolWood = byTier(1, '中', '灵植', 'wood')
const bagFireStack = inst(baseOf('灵材', 'fire'), { id: 'bag_fire_stack', count: 6 })
const bagLocked = inst(baseOf('灵植', 'fire'), { id: 'bag_fire_locked', count: 3 })
const bagEquipped = inst(baseOf('灵材', 'fire'), { id: 'bag_fire_equipped', equippedBy: 'o1' })
const diagStock = diagnoseBathShortageOf({
  medicine: { ...fullMed, fire: 1 },
  params: p1,
  stock: [poolFire, poolWood, inst(baseOf('灵材', 'vessel'), { id: 'pool_vessel', location: 'estate' })],
  items: [bagFireStack, bagLocked, bagEquipped],
  lockedSpecies: [bagLocked.baseId]
})
check('短板诊断：池内存量按五系计件', `${diagStock.poolStockByElement.fire}/${diagStock.poolStockByElement.wood}`, '1/1')
check('短板诊断：背包按件数算（一摞 6 件）', diagStock.bagByElement.fire, 6)
check('短板诊断：品种锁与装备中排除', diagStock.bagByElement.wood, 0)
check('短板诊断：短板项带池内与背包件数', `${diagStock.shortages[0].poolStockCount}/${diagStock.shortages[0].bagCount}`, '1/6')

const shortPlayer = makePlayer({
  items: [inst(baseOf('灵材', 'fire'), { id: 'bag_fire_6', count: 6 })],
  bath: {
    medicine: { ...fullMed, fire: 1 },
    pool: { stock: [poolFire], lastConvertSeconds: 0, convertedTotal: 0 }
  },
  estate: { buildings: { manor: 2, bathhouse: 2 } },
  bodyLevel: 1
})
check('运行时：bathPoolView 带短板诊断', shortPlayer.bathPoolView.shortage.summaryText, '短板：火系 1/5（差 4）')
check(
  '运行时：bathPoolView 短板带池内与背包件数',
  `${shortPlayer.bathPoolView.shortage.shortages[0].poolStockCount}/${shortPlayer.bathPoolView.shortage.shortages[0].bagCount}`,
  '1/6'
)

// ================= 十、静态扫描 =================
const source = readFileSync(join(root, 'src/plugins/bath.js'), 'utf8')
// 先剥掉注释再扫 —— 注释里写着「不用 Math.random」也会被正则抓到
const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
check('纯函数层不依赖 Vue / Pinia / store', /from ['"](vue|pinia)/.test(code) || /from ['"][^'"]*stores\//.test(code), false)
check('纯函数层不用 Math.random（离线重放要确定性）', /Math\.random/.test(code), false)
check('纯函数层不写 saveData', /saveData\s*\(/.test(code), false)
check('五系顺序与真值表一致', BATH_ELEMENTS.join(','), 'metal,wood,water,fire,earth')
check('EPS 是正的小数', BATH_EPS > 0 && BATH_EPS < 0.001, true)

// ================= 输出 =================
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言`)
  process.exit(0)
}

const width = Math.max(...results.map(r => r.label.length), 10)
console.log('\n炼体药浴断言（《炼体药浴》v3.0 · 产气 / 漏斗 / 软上限 / 吸收 / 接线）\n')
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
