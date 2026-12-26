// 【炼体药浴】纯函数层（B4a，2026-10-27）
//
// 真源：
//   《炼体药浴》v3.0（§二 瞬间吞噬 / §三 产气 / §四 防呆漏斗 / §五 吸收与上限 / §八 体力）
//   《数值真值表》§5.11（gain / floor / cap 30 行）、§5.11b（药浴池，B4b 才接）
//
// 一句话链路：`灵材 → 五系药力 → 吸收 → 炼体修为`。
// 药浴把「炼体烧灵力」整条砍掉（体力照旧 15/h，见《炼体药浴》§八），
// 所以 `dayLoop` 的 body 轮次不再调 `meditateInSlice`，改成每轮调一次 `planBathRound`。
//
// ⚠ 本文件是**纯函数**：不 import store / Vue、不用 `Math.random`、不写存档。
//   被 `scripts/verify-bath.mjs` 用 node 直接加载，相对 import 必须带 `.js` 后缀。
// ⚠ 结算点是「一轮炼体」（= 1 游戏小时 = 4 个 tick），不是每个 tick ——
//   按 tick 结算会一轮吸 4 次，日修为直接翻四倍。

import { itemById, qualityOfBaseOf } from './items.js'
import { countUnits, isStackable, nextInstanceIdOf, stackKeyOf, unitsOf } from './stacks.js'

/** 五系药力（顺序即 UI 展示顺序，与 `FATE_ELEMENTS` 前五项一致） */
export const BATH_ELEMENTS = ['metal', 'wood', 'water', 'fire', 'earth']

/** 五系的单字标签（流水账 / 药力条用） */
export const BATH_ELEMENT_LABELS = { metal: '金', wood: '木', water: '水', fire: '火', earth: '土' }

/** 能吃进药浴的品类：灵材（材质/花果叶）+ 灵植（整株）。
 *  ⚠ **灵植必须算**：真值表 §5.11 的供给行把「药圃 3/天/级」算作药浴供给，而药圃产的是灵植；
 *  且 `灵材/wood` 全池只有 10 件底材、`灵植/wood` 63 件 —— 排除灵植会让木系永久死锁，
 *  五系「同时 ≥ floor」就再也满足不了。灵器（装备）与灵兽不吃。 */
export const BATH_CATEGORIES = ['灵材', '灵植']

/** 单件产气：基础(tier) × 成色系数（《炼体药浴》§三） */
export const TIER_BASE_YIELD = { 1: 10, 2: 25, 3: 60, 4: 150, 5: 400 }
export const QUALITY_COEF = { 下: 1.0, 中: 1.2, 上: 1.5, 极: 2.0 }

/** 成色从低到高的吞噬顺序（同阶先吃低成色） */
const QUALITY_ORDER = { 下: 0, 中: 1, 上: 2, 极: 3 }

/**
 * 灵材 / 灵植底材的**固有成色系数**（#8，2026-11-26）。
 *
 * 成色查 `items.qualityOfBaseOf`（`itemQuality.data.js`）；系数只认本文件的 `QUALITY_COEF`，
 * **不要抄第二份**。查不到成色时 `qualityOfBaseOf` 已兜底中品并 warn。
 */
export const qualityCoefOfBaseOf = baseId =>
  QUALITY_COEF[qualityOfBaseOf(baseId)] ?? QUALITY_COEF['中']

/** 外功最多 **30 级**（洗髓十层，P61 从 18 级改成每段 10 层） */
export const BATH_MAX_LEVEL = 30

/**
 * 炼体药浴参数表 —— 照《数值真值表》§5.11 **原样抄**，不要在这里做二次计算。
 *   gain  = 吸收一次得多少炼体修为（= 该级日产出 ÷ 5）
 *   floor = 吸收一次每系要扣多少药力（五系同时够了才能吸）
 *   cap   = 单系药力软上限（判断在**加之前**，加的时候不截断）
 *
 * ⚠ **2026-11-01 B9-c：18 行 → 30 行。**
 *   旧的锻骨 11~14 / 洗髓 15~18 是「每段 4 级」时代的四档（初/中/后/圆满）。
 *   P61 把每段切成 10 层后，这四档落在 **11 / 14 / 17 / 20** 与 **21 / 24 / 27 / 30**
 *   （`realm.powerLevelOf` 的等效层号），中间六格**线性插值**、`gain` 取整、
 *   `cap` 恒等于 `3 × floor`。**练气 10 行一个字没动。**
 *
 * ⚠ `gain` **不决定节奏**（B9-c）：`OUTER_PACE = 5 × gain × 目标天数`，
 *   gain 涨门槛也跟着涨，填满时间不变。它只影响「体魄 +N」的显示与 PACE 的数值量级；
 *   真正的节奏旋钮是 `realm.js` 的 `OUTER_PACE`。
 */
export const BATH_PARAMS = {
  1: { gain: 26, floor: 5, cap: 15 },
  2: { gain: 13, floor: 5, cap: 15 },
  3: { gain: 14, floor: 6, cap: 18 },
  4: { gain: 12, floor: 7, cap: 21 },
  5: { gain: 10, floor: 7, cap: 21 },
  6: { gain: 12, floor: 8, cap: 24 },
  7: { gain: 12, floor: 9, cap: 27 },
  8: { gain: 12, floor: 9, cap: 27 },
  9: { gain: 14, floor: 10, cap: 30 },
  10: { gain: 12, floor: 11, cap: 33 },
  // 锻骨 11~20（旧 11~14 四档按 11 / 14 / 17 / 20 插值）
  11: { gain: 16, floor: 33, cap: 99 },
  12: { gain: 16, floor: 35, cap: 105 },
  13: { gain: 15, floor: 38, cap: 114 },
  14: { gain: 15, floor: 40, cap: 120 },
  15: { gain: 15, floor: 42, cap: 126 },
  16: { gain: 14, floor: 45, cap: 135 },
  17: { gain: 14, floor: 47, cap: 141 },
  18: { gain: 13, floor: 49, cap: 147 },
  19: { gain: 12, floor: 52, cap: 156 },
  20: { gain: 11, floor: 55, cap: 165 },
  // 洗髓 21~30（旧 15~18 四档按 21 / 24 / 27 / 30 插值）
  21: { gain: 15, floor: 162, cap: 486 },
  22: { gain: 15, floor: 171, cap: 513 },
  23: { gain: 14, floor: 180, cap: 540 },
  24: { gain: 14, floor: 189, cap: 567 },
  25: { gain: 13, floor: 198, cap: 594 },
  26: { gain: 13, floor: 207, cap: 621 },
  27: { gain: 12, floor: 216, cap: 648 },
  28: { gain: 12, floor: 225, cap: 675 },
  29: { gain: 13, floor: 234, cap: 702 },
  30: { gain: 13, floor: 243, cap: 729 }
}

/** 比较药力时的容差（浮点累加会出 24.999999999999996 这种事） */
export const BATH_EPS = 1e-6

/** 空的五系药力池 */
export const emptyMedicine = () => ({ metal: 0, wood: 0, water: 0, fire: 0, earth: 0 })

const num = value => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * 取某一级炼体的药浴参数。
 *
 * @param {number} bodyLevel 外功等级 1..30（超出按边界夹住，老档脏数据也不会 NaN）
 * @param {{capMultiplier?:number}} opts `capMultiplier` 是药浴池等级倍率（B4b：1/1.5/2/3/4），
 *   浴桶口径恒为 1。**只乘 cap**，gain / floor 一个都不改（真值表 §5.11b）。
 */
export const bathParamsOf = (bodyLevel, { capMultiplier = 1 } = {}) => {
  const level = Math.min(Math.max(Math.floor(num(bodyLevel)) || 1, 1), BATH_MAX_LEVEL)
  const row = BATH_PARAMS[level]
  const mult = num(capMultiplier) > 0 ? num(capMultiplier) : 1
  return { level, gain: row.gain, floor: row.floor, cap: row.cap * mult }
}

/**
 * 一件物品是哪一系。
 *
 * ⚠ **必须回查底材**：`createItemInstance` 生成的实例**不带** `fateElement`
 *   （`items.js` 的 common 字段里没有它），只读实例字段会让所有材料都判成「非五系」，
 *   药浴就永远吃不到东西。实例用 `baseId` 查，底材本身用 `id` 查。
 *
 * @returns {string|null} 'metal'|'wood'|'water'|'fire'|'earth'，器/兽/未知返回 null
 */
export const elementOf = item => {
  if (!item) return null
  const base = itemById(item.baseId || item.id)
  const el = base?.fateElement || item.fateElement || null
  return BATH_ELEMENTS.includes(el) ? el : null
}

/** 单件产气 = 基础(tier) × 成色系数；不在 1~5 阶或非五系 → 0 */
export const yieldOf = item => {
  if (!item) return 0
  const base = TIER_BASE_YIELD[Math.floor(num(item.tier))]
  if (!base) return 0
  // 底材没有成色（不该进背包，保险起见按「中」）；实例一定有
  const coef = QUALITY_COEF[item.quality] ?? QUALITY_COEF['中']
  return base * coef
}

/**
 * 防呆漏斗：这件东西能不能被药浴吃掉（《炼体药浴》§四 + §9.3）。
 *
 * @param {object} item 背包实例
 * @param {object} opts
 *   `lockedSpecies`   品种锁（baseId 数组，复用背包灵材页那套）
 *   `activeFateItemId` 当前同参（baseId；同参是**用途**不是分类，这里只做排除）
 *   `activePetId`     出战中灵宠实例 id
 *   `equippedIds`     额外要排除的实例 id（子嗣装备等）
 */
export const isBathEligible = (item, opts = {}) => {
  if (!item || !item.id) return false
  const { lockedSpecies = [], activeFateItemId = null, activePetId = null, equippedIds = [] } = opts
  if (!BATH_CATEGORIES.includes(item.category)) return false
  if (item.equippedBy) return false
  if (item.location && item.location !== 'inventory') return false
  if (activePetId && item.id === activePetId) return false
  if (item.baseId && (lockedSpecies || []).includes(item.baseId)) return false
  if (activeFateItemId && item.baseId === activeFateItemId) return false
  if ((equippedIds || []).includes(item.id)) return false
  if (!elementOf(item)) return false
  return yieldOf(item) > 0
}

/** 吞噬优先级：tier 升序 → 成色升序（下→极）→ 背包含原顺序（确定性，离线重放才对得上） */
export const sortBathCandidates = list => {
  const src = list || []
  if (src.length <= 1) return src.slice()
  // P62 第二刀（2026-11-15）：排序键只有 (tier, 成色序) 几十种 —— 换成**稳定计数桶**，
  // 免掉每个元素包 `{item,index}` + 比较器排序。桶内保持原数组顺序，
  // 输出与 `tier → 成色序 → 原下标` 的稳定比较排序**逐位相同**（断言守着）。
  const buckets = new Map()
  for (const item of src) {
    const tier = num(item.tier)
    const quality = QUALITY_ORDER[item.quality] ?? 1
    const key = `${tier}|${quality}`
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { tier, quality, items: [] }
      buckets.set(key, bucket)
    }
    bucket.items.push(item)
  }
  if (buckets.size <= 1) return src.slice()
  const ordered = [...buckets.values()].sort((a, b) => a.tier - b.tier || a.quality - b.quality)
  const out = []
  for (const bucket of ordered) {
    for (const item of bucket.items) out.push(item)
  }
  return out
}

/** 可用材料（已按优先级排好） */
export const bathCandidates = (items = [], opts = {}) =>
  sortBathCandidates((items || []).filter(item => isBathEligible(item, opts)))

const isFull = (medicine, params) =>
  BATH_ELEMENTS.every(el => num(medicine[el]) >= params.cap - BATH_EPS)

/**
 * 药力不足时**瞬间批量补料**，把五系补到 `cap`（浴桶口径，《炼体药浴》§二）。
 *
 * 三条硬规则：
 *   1. **软上限**：判断在加之前 —— 某系已经 ≥ cap 就跳过该系，但**加的时候不截断**。
 *      所以 T1 金系已有 14、再吃一件（+10）会变成 24，下一轮吸完自然降下来，溢出不会被浪费。
 *   2. 五系全满 → 整体停止，材料留在背包。
 *   3. 只补不吸是错的：调用方必须接着调 `absorbOnce`（见 `planBathRound`）。
 */
export const planTopUp = (opts = {}) => {
  const { items = [], medicine = emptyMedicine(), params, maxed = false } = opts
  const p = params || bathParamsOf(opts.bodyLevel, { capMultiplier: opts.capMultiplier })
  const med = { ...emptyMedicine(), ...(medicine || {}) }
  const consumed = []
  if (!maxed) {
    for (const item of bathCandidates(items, opts)) {
      if (isFull(med, p)) break
      const el = elementOf(item)
      if (!el) continue
      // P57：一个条目现在可能是**一整摞**（带 count）。按单位吃，
      // 否则合并之后一轮只能吃到「每种各一件」，补料会比以前慢一个量级。
      const units = unitsOf(item)
      for (let u = 0; u < units; u += 1) {
        if (num(med[el]) >= p.cap - BATH_EPS) break
        med[el] += yieldOf(item)
        // ⚠ 必须推「一件」的副本（`count: 1`）：调用方按 `planFromUnits(consumed)` 汇总扣料，
        //   而 `planFromUnits` 的契约是「一个条目 = 一件」（读 `unitsOf(item)`）。
        //   推原条目（仍带整摞 count）会让每一条都按整摞计 → 一轮吃掉整摞（2026-12-23 修，
        //   见 `scripts/verify-weekloop.mjs` 周炼体等价断言）。
        consumed.push({ ...item, count: 1 })
      }
    }
  }
  return { medicine: med, consumed }
}

/** 五系**同时** ≥ floor 才能吸（缺一系整体停摆 —— 二换一的兜底在 B11） */
export const canAbsorb = (medicine, params) =>
  BATH_ELEMENTS.every(el => num(medicine?.[el]) >= params.floor - BATH_EPS)

/**
 * 吸一次：五系各扣 floor，返回炼体修为 `gain`。
 *
 * ⚠ 这里的 `gain` 是**白板值**；词条 v2 ·「药浴效率」（`u_bath`，M4 第 10 批 D）
 *   的乘区不在这层 —— 由 `planBathRound` / `planBathRounds` 在吸收成功时乘
 *   `(1 + absorbBonus)`，这样预览与实得同口径、`absorbOnce` 的既有断言逐位不变。
 */
export const absorbOnce = (medicine, params) => {
  const med = { ...emptyMedicine(), ...(medicine || {}) }
  if (!canAbsorb(med, params)) return { medicine: med, absorbed: false, gained: 0 }
  for (const el of BATH_ELEMENTS) med[el] = Math.max(0, num(med[el]) - params.floor)
  return { medicine: med, absorbed: true, gained: params.gain }
}

/** 词条 v2「药浴效率」乘区：`absorbBonus` 取非负，缺省 0 时恒等（旧行为不变） */
export const absorbBonusOf = absorbBonus => Math.max(num(absorbBonus), 0)

/**
 * 一轮炼体（1 游戏小时）的完整结算：**先补到 cap，再吸一次**。
 *
 * 为什么是先补后吸、而不是「有药力就只吸」：真值表 §5.11 拍板
 * 「吸收次数 = 炼体实际执行的轮次，日修为 = 轮次 × gain」。空药力开局如果不补，
 * 第一轮就白跑；满 5 轮也凑不到 `5 × gain`。
 *
 * @param {object} opts `items / medicine / bodyLevel / capMultiplier / maxed /
 *   instantTopUp / lockedSpecies / activeFateItemId / activePetId / equippedIds`
 *   `instantTopUp === false` = 药浴池已建成（A4：建池后浴桶关闭，只吸不补，由池子全天候转换）
 *   `absorbBonus` = 词条 v2「药浴效率」加成（`u_bath`，缺省 0）：吸收成功时 `gain ×(1 + bonus)`
 */
export const planBathRound = (opts = {}) => {
  const params = opts.params || bathParamsOf(opts.bodyLevel, { capMultiplier: opts.capMultiplier })
  const before = { ...emptyMedicine(), ...(opts.medicine || {}) }
  // 满级后不再吃材料（吃了也没地方放），但也不报错 —— 玩家只是白挂体力
  const topUp = opts.maxed || opts.instantTopUp === false ? null : planTopUp({ ...opts, params })
  const absorbedFrom = topUp ? topUp.medicine : before
  const absorbed = opts.maxed
    ? { medicine: absorbedFrom, absorbed: false, gained: 0 }
    : absorbOnce(absorbedFrom, params)
  const gained = absorbed.absorbed ? absorbed.gained * (1 + absorbBonusOf(opts.absorbBonus)) : 0
  return {
    params,
    before,
    medicine: absorbed.medicine,
    consumed: topUp ? topUp.consumed : [],
    absorbed: absorbed.absorbed,
    gained,
    toppedUp: !!topUp
  }
}

/**
 * **N 轮炼体的批量等价**（金丹周引擎 B17-b W2b，2026-12-23）。
 *
 * 语义 = 连续调 N 次 `planBathRound`（每轮先补到 cap、再吸一次）：
 *   · 候选筛选 + 排序只做一次，之后在「剩余件数」上推进（排序键是物品的阶/成色，与药力无关，
 *     所以逐轮重排得到同一顺序；某件吃光了后面轮次自然跳过，等价被 `takeUnits` 删掉）；
 *   · `consumed` 与逐轮版同序（同一件吃多单位会出现多次，`planFromUnits` 逐件汇总）；
 *   · 满级（maxed）不吃也不吸，与 `planBathRound` 的 maxed 分支一致。
 * 一次筛选换掉 N 次整包过滤排序：168× 下炼体轮是日循环热点之一。
 *
 * ⚠ 周粒度近似：`params` 取调用时的快照 —— 周内吸满突破后的新 `floor / gain`
 *   从下一周起生效（与离线块「块内不重取参数」同一条取舍，W5 数值校准登记）。
 *
 * @param opts 与 `planBathRound` 同一份 opts（items / medicine / bodyLevel / capMultiplier /
 *   maxed / instantTopUp / lockedSpecies / activeFateItemId / activePetId / equippedIds /
 *   absorbBonus）
 * @param rounds 要推进的轮数（1 轮 = 1 游戏小时）
 */
export const planBathRounds = (opts = {}, rounds = 0) => {
  const params = opts.params || bathParamsOf(opts.bodyLevel, { capMultiplier: opts.capMultiplier })
  const before = { ...emptyMedicine(), ...(opts.medicine || {}) }
  const med = { ...before }
  const n = Math.max(Math.floor(Number(rounds) || 0), 0)
  const out = {
    params,
    before,
    medicine: med,
    consumed: [],
    rounds: 0,
    absorbedCount: 0,
    gained: 0
  }
  // 满级 / 0 轮：不动药力、不消耗回合
  if (n <= 0 || opts.maxed) return out

  const topUpEnabled = opts.instantTopUp !== false
  const gainMult = 1 + absorbBonusOf(opts.absorbBonus)
  const pool = topUpEnabled
    ? sortBathCandidates((opts.items || []).filter(item => isBathEligible(item, opts))).map(item => ({
        item,
        left: unitsOf(item)
      }))
    : []

  for (let r = 0; r < n; r += 1) {
    // 先补到 cap（同 `planTopUp`：软上限，判断在加之前、加的时候不截断）
    if (topUpEnabled && !isFull(med, params)) {
      for (const entry of pool) {
        if (isFull(med, params)) break
        if (entry.left <= 0) continue
        const el = elementOf(entry.item)
        if (!el) continue
        const add = yieldOf(entry.item)
        while (entry.left > 0 && num(med[el]) < params.cap - BATH_EPS) {
          med[el] += add
          entry.left -= 1
          // 同 `planTopUp`：每条必须是「一件」副本，`planFromUnits` 才按 1 件汇总
          out.consumed.push({ ...entry.item, count: 1 })
        }
      }
    }
    const absorbed = absorbOnce(med, params)
    for (const el of BATH_ELEMENTS) med[el] = absorbed.medicine[el]
    out.rounds += 1
    if (absorbed.absorbed) {
      out.absorbedCount += 1
      out.gained += absorbed.gained * gainMult
    }
  }
  return out
}

/** 流水账文案（`settlementText` 拼在「炼体 1 小时」后面） */
export const bathLogText = result => {
  if (!result) return ''
  const n = (result.consumed || []).length
  const gain = `体魄 +${Math.round(num(result.gained))}`
  if (result.absorbed) return n ? `吞噬 ${n} 件灵材 · ${gain}` : `吸收药力 · ${gain}`
  if (n) return `吞噬 ${n} 件灵材（药力不足，未吸收）`
  return '药力不足，未吸收'
}

// ---------- 药浴池（B4b，2026-10-28） ----------
//
// 真源：《炼体药浴》§九（运作 / 防呆 / 离线）·《数值真值表》§5.11b。
// 与浴桶的关系：**建池后浴桶关闭**（A4，`planBathRound` 的 `instantTopUp:false`），
// 材料改成池子里**全天候转换**。`yield / floor / gain` 一个都不改，
// 池子只改两件事：**什么时候转**（每小时 1 件）和**能装多少**（存量 + cap 倍率）。

/** 药浴池解锁：乡侯府 Lv.2（《炼体药浴》§9.1） */
export const BATH_POOL_UNLOCK_MANOR_LEVEL = 2

/** 转换速率恒定 1 件/游戏小时 = 24 件/天，**不随等级变**（§9.2） */
export const BATH_POOL_CONVERT_PER_HOUR = 1

/** 一游戏小时 = 3600 游戏秒 */
const SECONDS_PER_HOUR = 3600

/** 每级：存量上限（件）/ 药力上限倍率（× 浴桶 `cap`）—— 照真值表 §5.11b 原样抄 */
export const BATH_POOL_LEVELS = {
  1: { stockLimit: 100, capMultiplier: 1 },
  2: { stockLimit: 300, capMultiplier: 1.5 },
  3: { stockLimit: 1000, capMultiplier: 2 },
  4: { stockLimit: 3000, capMultiplier: 3 },
  5: { stockLimit: 10000, capMultiplier: 4 }
}

export const BATH_POOL_MAX_LEVEL = 5

/** 等级夹取：0 = 没建（返回 0，不是 1 —— 没建池就没有存量上限） */
export const bathPoolLevelOf = level => {
  const n = Math.floor(num(level))
  if (!(n >= 1)) return 0
  return Math.min(n, BATH_POOL_MAX_LEVEL)
}

/** 存量上限（件）；没建池 → 0 */
export const bathPoolStockLimitOf = level => BATH_POOL_LEVELS[bathPoolLevelOf(level)]?.stockLimit || 0

/** 药力上限倍率；没建池 → 1（浴桶口径） */
export const bathPoolCapMultiplierOf = level =>
  BATH_POOL_LEVELS[bathPoolLevelOf(level)]?.capMultiplier || 1

/** 新档 / 老档的池子状态：独立仓（不占背包容量）+ 转换游标 + 累计转换数 */
export const createBathPoolState = () => ({
  /** 独立仓里的材料实例（已从 `items` 移出） */
  stock: [],
  /** 上次转换结算到的游戏秒（懒结算：整小时才转一件） */
  lastConvertSeconds: 0,
  /** 累计转换件数（离线报告与 UI 用，不参与结算） */
  convertedTotal: 0
})

/**
 * 读档归一化。
 * ⚠ 老档没有 `bath.pool`：靠 `persistence.deepMerge` 补默认值，这里只处理脏数据。
 *   数组是**整体替换**（`deepMerge` 不按元素合并），所以 stock 必须自己兜成数组。
 *
 * 2026-12-26 池内存量改**堆叠**（存档瘦身 A）：老档 / 旧格式是「一件一条」，
 * 这里按 `stackKeyOf` 合并成「一摞带 `count`」，同键取第一条的 `id` /
 * 全部 `count` 相加（位置取首次出现处，保持顺序）。非可堆叠脏条目原样保留。
 * 只改存储形态、不改件数与产气口径 —— 转换 / 投入 / 取出 / 诊断都按 `unitsOf` 计件。
 */
export const normalizeBathPool = raw => {
  const base = createBathPoolState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const src = Array.isArray(raw.stock) ? raw.stock.filter(item => item && item.id) : []
  const stock = []
  const indexByKey = new Map()
  for (const item of src) {
    if (!isStackable(item)) {
      stock.push(item)
      continue
    }
    const key = stackKeyOf(item)
    const at = indexByKey.get(key)
    if (at === undefined) {
      indexByKey.set(key, stock.length)
      stock.push({ ...item, count: unitsOf(item) })
    } else {
      stock[at] = { ...stock[at], count: unitsOf(stock[at]) + unitsOf(item) }
    }
  }
  return {
    stock,
    lastConvertSeconds: Math.max(num(raw.lastConvertSeconds), 0),
    convertedTotal: Math.max(num(raw.convertedTotal), 0)
  }
}

/**
 * 把「一件一条」的 picks（`planPoolFill` 的清单）按堆叠键并进池内存量。
 *
 * —— 2026-12-26 存档瘦身 A：池内不再「一件一条」。真档 9,228 条只对应 5 种灵材
 *   （4.12 MB），改成 5 摞带 `count` 后不到 2 KB；件数 / 消耗 / 产出一样。
 * 命中原有堆 → 累加 `count`（保留原 `id`）；新堆 → 发新 `id`、`location:'estate'`。
 * 返回新数组（不改入参）；`moved` = 并入的件数。
 *
 * @param {Array} stock 归一化后的池内存量（一摞一条）
 * @param {Array} picks 一件一条的投入清单（count:1）
 * @param {(item:object)=>string} [makeId] 新堆 id 生成器（测试可注入）
 */
export const addBathPoolStock = (stock = [], picks = [], makeId = nextInstanceIdOf) => {
  const out = [...(stock || [])]
  const indexByKey = new Map()
  for (let i = 0; i < out.length; i += 1) {
    const entry = out[i]
    if (!isStackable(entry)) continue
    const key = stackKeyOf(entry)
    if (!indexByKey.has(key)) indexByKey.set(key, i)
  }
  let moved = 0
  for (const item of picks || []) {
    if (!item) continue
    moved += unitsOf(item)
    if (!isStackable(item)) {
      for (let u = 0; u < unitsOf(item); u += 1) {
        out.push({ ...item, id: makeId(item), count: 1, location: 'estate' })
      }
      continue
    }
    const key = stackKeyOf(item)
    const at = indexByKey.get(key)
    if (at === undefined) {
      indexByKey.set(key, out.length)
      out.push({ ...item, id: makeId(item), count: unitsOf(item), location: 'estate' })
    } else {
      out[at] = { ...out[at], count: unitsOf(out[at]) + unitsOf(item) }
    }
  }
  return { stock: out, moved }
}

/** 池子里的材料能不能转（只看品类 + 五系 + 产气；装备 / 灵宠已经拦在投入那一步） */
const isConvertible = item =>
  !!item && BATH_CATEGORIES.includes(item.category) && !!elementOf(item) && yieldOf(item) > 0

/**
 * 池子按**整小时**转换：每满 1 小时转 1 件，某系到 `cap` 就跳过该系。
 *
 * 三条硬口径：
 *   1. **懒结算**：只按「上次结算 → now」之间的整小时数转，调用频率随意（tick / 离线各来一次都行）；
 *   2. **空转不攒**：五系全满或存量空了，那几个小时就是白过 —— 不把没转的次数存起来以后补，
 *      否则「关着池子挂一天再吸」会一次性吐出 24 件（设计 §9.2「五系全满 → 材料留在池中」）；
 *   3. **软上限**：判断在加之前，加的时候不截断（与浴桶同一套，§5.11）。
 *
 * @param {object} pool `normalizeBathPool` 的形状
 * @param {{nowSeconds?:number, medicine?:object, params?:object, maxed?:boolean}} opts
 *   `maxed` = 外功满级：与浴桶同规则，一口都不再吃（游标照推，不攒成一次性爆发）
 * @returns {{pool:object, medicine:object, converted:Array, hours:number}}
 */
export const convertBathPool = (pool, { nowSeconds = 0, medicine, params, maxed = false } = {}) => {
  const src = normalizeBathPool(pool)
  const med = { ...emptyMedicine(), ...(medicine || {}) }
  const p = params || bathParamsOf(1)
  const now = num(nowSeconds)
  const hours = Math.max(Math.floor((now - src.lastConvertSeconds) / SECONDS_PER_HOUR), 0)
  if (hours <= 0) return { pool: src, medicine: med, converted: [], hours: 0 }

  const isCapped = el => num(med[el]) >= p.cap - BATH_EPS
  const converted = []
  /**
   * ⚠ 2026-12-26 池内存量改**堆叠**（一摞带 `count`）后，按「每条实际转走几件」记账：
   *   `used` 映射键是 `src.stock` 里的条目，构造新数组时只对用过的堆扣数量。
   *   （旧实现按对象引用删整条 —— 那是「一件一条」时代的写法。）
   */
  const used = new Map()
  let convertedCount = 0
  // P62 第二刀（2026-11-15）：五系已经全满 / 外功满级 ⇒ 这几十个小时就是空转
  //（口径「空转不攒」），**一件都不用看**，连排序都省掉。与旧实现逐件 `continue`
  // 的结果完全相同：函数结尾只推游标、加 `convertedTotal`，转换数必为 0。
  const capped = new Set(BATH_ELEMENTS.filter(el => isCapped(el)))
  if (!maxed && capped.size < BATH_ELEMENTS.length) {
    // 排序只做一次：转换过程中某系只会「更满」，不会从满变不满，所以一次扫描就够
    const ordered = sortBathCandidates(src.stock.filter(isConvertible))
    const budget = hours * BATH_POOL_CONVERT_PER_HOUR
    for (const entry of ordered) {
      if (convertedCount >= budget) break
      // 五系全满 ⇒ 剩下的逐件都会被 cap 挡掉，直接收尾
      if (capped.size >= BATH_ELEMENTS.length) break
      const el = elementOf(entry)
      if (!el || capped.has(el)) continue
      const add = yieldOf(entry)
      const want = Math.min(unitsOf(entry), budget - convertedCount)
      let take = 0
      while (take < want) {
        if (capped.has(el)) break
        med[el] += add
        take += 1
        converted.push({ ...entry, count: 1 })
        if (isCapped(el)) capped.add(el)
      }
      if (take > 0) {
        convertedCount += take
        used.set(entry, take)
      }
    }
  }

  let stock = src.stock
  if (used.size) {
    stock = []
    for (const entry of src.stock) {
      const takenUnits = used.get(entry) || 0
      if (!takenUnits) {
        stock.push(entry)
        continue
      }
      const left = unitsOf(entry) - takenUnits
      if (left > 0) stock.push({ ...entry, count: left })
    }
  }

  return {
    pool: {
      // 一条没转时（空转）原样带走，不复制整池数组。
      stock,
      // 游标**无条件**推到 now 所在的整小时点：空转的那几个小时不攒（见上面第 2 条）
      lastConvertSeconds: src.lastConvertSeconds + hours * SECONDS_PER_HOUR,
      convertedTotal: src.convertedTotal + converted.length
    },
    medicine: med,
    converted,
    hours
  }
}

/**
 * 一键投入计划：**按池内五系存量均衡抓料**（2026-11-07 改；原口径是纯「先低阶」）。
 *
 * 为什么改（用户真档，Lv.5 池）：池中存量 **9,487 / 10,000**，其中金/水/土各约三千、
 * **木和火 0 件**；药力 金 132 / 水 135 / 土 133（cap 120 全超）、木 20、**火 5（< floor 10）**。
 *   · 转换只吃「该系药力还没满」的材料 ⇒ 金/水/土整摞躺在池里不动；
 *   · 吸收要「五系同时 ≥ floor」，火不够 ⇒ **整体停摆**；
 *   · 旧口径「先低阶」一键投入，会继续把土/水/金塞进仅剩的 513 个空位 —— 池子彻底冻死。
 *   · 只按「药力缺口」排也不够：513 个空位全给火，**木两天后又见底**（木存量同样是 0）。
 *
 * 新口径（《炼体药浴》§9.3）：
 *   1. 名额按**池内该系件数离「五等分」的缺口**分配（欠得最多的系先拿）；
 *   2. 缺口相同时，**药力缺口大的先拿**（`cap − 药力`）；
 *   3. 系内仍按「先低阶 → 同阶先低成色」（`bathCandidates` 已排好，按元素分队列保序）。
 *
 * 预期行为：池子偏科时一键投入会把五系拉回均衡；五系本来就均衡时，
 * 表现与旧的「先低阶」完全一致（每个元素轮流拿，系内还是低阶先走）。
 *
 * 与浴桶共用 `bathCandidates` 的漏斗（装备中 / 品种锁 / 同参 / 出战灵宠全部跳过）。
 *
 * @returns 一件一个的清单（`picks` 仍是 `count:1` 副本，扣料走 `planFromUnits`；
 *   入池后由 `addBathPoolStock` 按堆叠键并进存量 —— 2026-12-26 起池内存量是一摞一条）
 */
export const planPoolFill = ({
  items = [],
  stock = [],
  stockLimit = 0,
  medicine = emptyMedicine(),
  opts = {}
} = {}) => {
  const stocked = countUnits(stock)
  const room = Math.max(num(stockLimit) - stocked, 0)
  if (!room) return []
  const params = opts.params || bathParamsOf(opts.bodyLevel, { capMultiplier: opts.capMultiplier })
  const cap = num(params.cap)
  const med = { ...emptyMedicine(), ...(medicine || {}) }

  // 池子里五系各有多少件（存量均衡的起点）—— 按 `unitsOf` 计件，堆叠后与旧口径等值
  const have = emptyMedicine()
  for (const entry of stock || []) {
    const el = elementOf(entry)
    if (el) have[el] += unitsOf(entry)
  }
  // 每系一条队列：`bathCandidates` 已按「低阶 → 低成色 → 原序」排好，分队列后顺序不变
  const queues = {}
  for (const el of BATH_ELEMENTS) queues[el] = []
  for (const item of bathCandidates(items, opts)) {
    const el = elementOf(item)
    if (el) queues[el].push({ item, left: unitsOf(item) })
  }

  const total = stocked + room
  const target = total / BATH_ELEMENTS.length
  const deficitOf = el => target - have[el]
  const gapOf = el => cap - num(med[el])
  /** a 系是否比 b 系更该拿货：存量缺口大优先，同档看药力缺口 */
  const better = (a, b) =>
    deficitOf(a) > deficitOf(b) + BATH_EPS ||
    (Math.abs(deficitOf(a) - deficitOf(b)) <= BATH_EPS && gapOf(a) > gapOf(b) + BATH_EPS)

  const picks = []
  while (picks.length < room) {
    let best = null
    for (const el of BATH_ELEMENTS) {
      while (queues[el].length && queues[el][0].left <= 0) queues[el].shift()
      if (!queues[el].length) continue
      if (!best || better(el, best)) best = el
    }
    if (!best) break
    // 一次只拿一件：拿完这一系的存量缺口立刻变小，下一件就会轮到别的系
    // ⚠ 推「一件」副本（`count: 1`）：`fillBathPool` 按 `planFromUnits(picks)` 汇总扣料，
    //   推原条目会让一摞 N 件每次 pick 都按 N 件计 → 多扣整摞（2026-12-23 修）
    picks.push({ ...queues[best][0].item, count: 1 })
    queues[best][0].left -= 1
    have[best] += 1
  }
  return picks
}

/** 五系药力百分比（0~100，UI 药力条用） */
export const medicinePctOf = (medicine, cap) => {
  const c = num(cap) > 0 ? num(cap) : 1
  const out = {}
  for (const el of BATH_ELEMENTS) {
    const v = (num(medicine?.[el]) / c) * 100
    out[el] = Math.max(0, Math.min(100, Math.round(v * 10) / 10))
  }
  return out
}

/**
 * #38 A 层余下：药浴 / 药浴池**短板系诊断**（纯函数，只读、不排序、不建大数组）。
 *
 * 五系药力必须同时 ≥ floor 才能吸收，任一系短一截就整体停摆；建池后材料进池要按
 * 每小时 1 件转换，短板系池内无货时只能靠背包一键投入 / 坊市三换二 / 定向产出补。
 * 本函数给出「缺哪几系、各差多少药力、池内该系几件、背包可投几件」，
 * 供页内提示与补料路径使用，**不改任何结算口径、不登 R**。
 *
 * 背包计数走 `isBathEligible` 同一套防呆漏斗（品种锁 / 同参 / 出战灵宠 / 装备中全跳过），
 * 并按 `unitsOf` 计**件数**而非条目数；池内 `stock` 自 2026-12-26 起按 `unitsOf` 计件（一摞一条）。
 *
 * @param {object} opts `medicine / params / stock / items / ...bathExcludeOptions`
 * @returns {{ready:boolean, shortages:Array, poolStockByElement:object, bagByElement:object, summaryText:string}}
 */
export const diagnoseBathShortageOf = (opts = {}) => {
  const p = opts.params || bathParamsOf(opts.bodyLevel, { capMultiplier: opts.capMultiplier })
  const med = { ...emptyMedicine(), ...(opts.medicine || {}) }
  const poolStockByElement = emptyMedicine()
  for (const entry of opts.stock || []) {
    const el = elementOf(entry)
    if (el) poolStockByElement[el] += unitsOf(entry)
  }
  const bagByElement = emptyMedicine()
  for (const item of opts.items || []) {
    if (!isBathEligible(item, opts)) continue
    const el = elementOf(item)
    if (el) bagByElement[el] += unitsOf(item)
  }
  const shortages = []
  for (const el of BATH_ELEMENTS) {
    const have = num(med[el])
    if (have >= p.floor - BATH_EPS) continue
    shortages.push({
      element: el,
      label: BATH_ELEMENT_LABELS[el],
      have,
      floor: p.floor,
      gap: Math.round((p.floor - have) * 10) / 10,
      poolStockCount: poolStockByElement[el],
      bagCount: bagByElement[el]
    })
  }
  const ready = shortages.length === 0
  const summaryText = ready
    ? ''
    : `短板：${shortages
        .map(s => `${s.label}系 ${Math.round(s.have)}/${Math.round(s.floor)}（差 ${s.gap}）`)
        .join('、')}`
  return { ready, shortages, poolStockByElement, bagByElement, summaryText }
}
