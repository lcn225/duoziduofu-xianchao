// 【物品池】—— 四池唯一的物品数据源（P17 第 2 步，2026-10-19）
//
// 真源：
//   《物品池设计方案》—— 四池、8 字段底材、底材/实例两层模型、`series` 命名。
//   《数据定案》§一/§二/§三/§五/§十三/§十四 —— 条目、series、灵材、灵植。
//
// **两条结构铁律**：
//   1. 池子里只存**底材**（8 字段 + 三层标签，无成色、无战斗面板）。
//      成色（下/中/上/极）在掉落时 roll，见 `createItemInstance`。
//   2. 同参是**用途，不是分类**。没有「同参表」—— 能不能当同参，取决于
//      两件物品的**三层标签重合度**（2026-10-28 B7 起，见 `tagHarmony.js`）。
//      旧的六档 `affinity` 硬编已删除。
//
// ⚠ 本文件是**纯数据 + 纯函数**，被 `scripts/verify-items.mjs` 用 node 直接加载。
//   相对 import 必须带 `.js` 后缀。
// ⚠ 物品基阶 1~5，**不带成色**；20 品阶 = 5 基阶 × 下/中/上/极 + 不入品。
//   宝匣 7 阶是**宝匣阶级**，不是物品基阶。

import { ITEM_POOL } from './items.data.js'
// #8（2026-11-26）：灵材 / 灵植的固定成色表（由 scripts/build-item-quality.mjs 生成）
import { MATERIAL_QUALITY_BY_BASE } from './itemQuality.data.js'
import { ITEM_QUALITIES, itemTierKey, itemTierName } from './tiers.js'
import {
  EQUIPMENT_QUALITIES,
  equipQualityKeyOf,
  equipSlotOfType,
  generateEquipment
} from './equipment.js'
// P43：灵兽面板改成「白板 × 成色 × 境界系数」，由 petUnit.js 统一算；
// 零散 #3：初始等级按品阶（1/5/10/15/20），所有获取渠道共用同一个默认值
import { petInitialLevelOf, petPanelOf } from './petUnit.js'
// B7：三层标签（474 件，真源 design/30-数据与决议/物品标签-474.json）
import { itemTagsOf } from './tagHarmony.js'

/** 四池 */
export const ITEM_CATEGORIES = ['灵器', '灵兽', '灵植', '灵材']

/** 灵气枚举（与 wuxing.js 的 ELEMENTS 键一致） */
export const FATE_ELEMENTS = ['metal', 'wood', 'water', 'fire', 'earth', 'beast', 'vessel']

/** 旧词表 `kind`（模块二的加成判定还在用这套） */
export const KIND_OF_CATEGORY = {
  灵器: '器物',
  灵兽: '灵兽',
  灵植: '草木',
  灵材: '杂物'
}

/**
 * 物品池底材（数据在 `items.data.js`，由 `scripts/build-items.py` 生成；不要手改）。
 *
 * 每个条目只有 8 个字段：
 *   id / name / category / type / series / tier / fateElement / description
 *
 * - `tier` 是**整数 1~5**，纯基阶，不带成色。
 * - `series` 是**同系列分组标签**，同一 series 下可以有多件；跨 category 可重名
 *   （同参判定先比 category）。
 * - 灵植 = **整株活体**，type 只有 草/花/树/藤；灵材 = 材质 + **摘下来的花/果/叶**
 *   （《物品池设计方案》§二：同一株植物，整株进灵植，部位进灵材，不重复录入）。
 */
export { ITEM_POOL }

const BY_ID = new Map(ITEM_POOL.map(item => [item.id, item]))

/** 底材按 id 查；未知返回 null */
export const itemById = id => BY_ID.get(id) || null

/** 按 category 筛底材（不传则返回全部） */
export const itemsOfCategory = category =>
  category ? ITEM_POOL.filter(item => item.category === category) : [...ITEM_POOL]

/** 8 字段底材快照 + 三层标签（不暴露池内引用） */
export const baseSnapshot = item => {
  if (!item) return null
  return {
    id: item.id,
    baseId: item.id,
    name: item.name,
    category: item.category,
    type: item.type,
    series: item.series,
    tier: item.tier,
    fateElement: item.fateElement,
    description: item.description || '',
    // 兼容旧词表：子嗣加成判定读 kind
    kind: KIND_OF_CATEGORY[item.category] || '杂物',
    // B7：同参契合按标签算，本命快照必须带上它
    tags: itemTagsOf(item.id)
  }
}

/**
 * B②（2026-12-26）：子嗣本命在存档里只存**底材 id 字符串**（`child.fates = ['x_...', ...]`）。
 *
 * 老档里的完整快照对象继续可读：字段与当前底材一致 → 解析 / 落档都归并成 id；
 * 对不上（老底材后来改过名或调过阶，例如真档里的 `x_lingshou_0032`）→ 原样保留对象，
 * 展示 / 战力继续用旧快照，不悄悄改玩法数值。`tags` 不落盘，读取时由 `baseSnapshot` 现算。
 */
const FATE_SNAPSHOT_FIELDS = [
  'id',
  'baseId',
  'name',
  'category',
  'type',
  'series',
  'tier',
  'fateElement',
  'description',
  'kind'
]

/** 老本命对象是否与当前底材快照逐字段一致（`tags` 除外，读取时现算） */
const sameFateSnapshotOf = (legacy, fresh) => {
  if (!legacy || !fresh) return false
  for (const key of FATE_SNAPSHOT_FIELDS) {
    if (legacy[key] !== fresh[key]) return false
  }
  return true
}

/** 本命引用 → 底材 id（字符串 / 老对象都吃；无效返回 null） */
export const fateIdOf = ref => {
  if (!ref) return null
  if (typeof ref === 'string') return ref
  if (typeof ref !== 'object') return null
  return ref.id || ref.baseId || null
}

/**
 * 本命引用 → 底材快照（展示 / 战力 / 词条判定统一入口）。
 * 字符串走物品池现算；老对象与当前底材一致也走现算，对不上的老快照原样兜底。
 */
export const fateDefOf = ref => {
  if (!ref) return null
  if (typeof ref === 'string') {
    const base = itemById(ref)
    return base ? baseSnapshot(base) : null
  }
  if (typeof ref !== 'object') return null
  const id = fateIdOf(ref)
  const base = id ? itemById(id) : null
  if (!base) return ref
  const fresh = baseSnapshot(base)
  return sameFateSnapshotOf(ref, fresh) ? fresh : ref
}

/** 落档前把一条本命引用压成 id 字符串；对不上当前底材的老快照原样保留对象 */
export const fateRefOf = ref => {
  if (!ref) return null
  if (typeof ref === 'string') return ref
  if (typeof ref !== 'object') return null
  const id = fateIdOf(ref)
  const base = id ? itemById(id) : null
  if (!base) return ref
  const fresh = baseSnapshot(base)
  return sameFateSnapshotOf(ref, fresh) ? id : ref
}

/** 批量落档（无效项丢弃；返回 `(string | 老对象)[]`） */
export const fateRefsOf = list =>
  Array.isArray(list) ? list.map(fateRefOf).filter(Boolean) : []

/** 同参判定用的 key（同 category 内 series 唯一） */
export const seriesKeyOf = item => `${item?.category || ''}:${item?.series || ''}`

/**
 * 六档同参亲和度、名字近似、类型近似 —— **2026-10-28（B7）全部删除**。
 *
 * 同参契合现在按三层标签算（`tagHarmony.companionHarmonyOf`），不按名字/系列/器型。
 * 旧的 `affinityOf` 是「准正主只能靠名字包含」的占位判定；标签引擎上线后
 * name/series/type 与同参**再无关系**，别再按名字比较把它们引回来。
 *
 * 保留下来的只有 `seriesKeyOf` —— 它服务抽本命时的「同系列不重复」，与同参无关。
 */

/** 默认成色权重（下 50 / 中 30 / 上 15 / 极 5），宝箱可按阶覆盖 */
export const DEFAULT_QUALITY_WEIGHTS = { 下: 0.5, 中: 0.3, 上: 0.15, 极: 0.05 }

/**
 * 成色**由底材固定**的品类（#8，2026-11-26）。
 *
 * 灵材 / 灵植的成色不再逐次 roll，而是底材的固有属性（`MATERIAL_QUALITY_BY_BASE`）。
 * 收口在 `createItemInstance`，所以探索 / 宝匣 / 三换二 / 飞鹰阁 / 老九 / 轮盘 /
 * 封地取回 / 家族工作 / 事件 / 秘境 全部自动一致（同一个 baseId 只会有一个成色）。
 * **成品**（灵器 / 丹药 / 符箓 / 阵法）不在此列，仍走各自的 roll（P15.8）。
 */
export const FIXED_QUALITY_CATEGORIES = ['灵材', '灵植']

/** 成色是否由底材固定（灵材 / 灵植） */
export const isFixedQualityCategoryOf = category => FIXED_QUALITY_CATEGORIES.includes(category)

const QUALITY_WARNED = new Set()

/**
 * 灵材 / 灵植的固定成色（下 / 中 / 上 / 极），只读、无随机。
 *
 * 查不到 `baseId` 时返回中品并 warn（只警告一次）：静默兜底会掩盖漏配，
 * 断言要能通过「表覆盖全池」抓到。
 */
export const qualityOfBaseOf = baseId => {
  const quality = MATERIAL_QUALITY_BY_BASE[baseId]
  if (quality) return quality
  if (!QUALITY_WARNED.has(baseId)) {
    QUALITY_WARNED.add(baseId)
    console.warn('[items] 固定成色表缺底材：', baseId)
  }
  return '中'
}

/**
 * 老档迁移用：把一条灵材 / 灵植堆的成色改成固定值（连带 `tierKey` / `displayName`）。
 * 非材料条目原样返回；合并由 `stacks.normalizeStacks` 负责（键里带成色）。
 */
export const withFixedMaterialQualityOf = item => {
  if (!item || !isFixedQualityCategoryOf(item.category)) return item
  const baseId = item.baseId || item.id
  const quality = qualityOfBaseOf(baseId)
  const tier = Number(item.tier) || itemById(baseId)?.tier || 1
  return {
    ...item,
    quality,
    qualityKey: equipQualityKeyOf(quality),
    tierKey: itemTierKey(tier, quality),
    displayName: displayNameOf({ name: item.name, tier }, quality)
  }
}

/** roll 成色。rng 返回 1（边界）时不会越界 */
export const rollItemQuality = (rng = Math.random, weights = DEFAULT_QUALITY_WEIGHTS) => {
  const r = rng()
  let acc = 0
  for (const quality of ITEM_QUALITIES) {
    acc += Number(weights[quality]) || 0
    if (r < acc) return quality
  }
  return ITEM_QUALITIES[ITEM_QUALITIES.length - 1]
}

/**
 * 从池子里抽一件底材。
 * tier 区间与 category 都可收窄；`excludeSeries` 用于本命「同系列不重复」。
 */
export const rollBaseItem = ({
  category = null,
  minTier = 1,
  maxTier = 5,
  excludeSeries = new Set(),
  rng = Math.random,
  pool = ITEM_POOL
} = {}) => {
  const lo = Math.max(Math.floor(Number(minTier) || 1), 1)
  const hi = Math.min(Math.floor(Number(maxTier) || 5), 5)
  const candidates = pool.filter(
    item =>
      (!category || item.category === category) &&
      item.tier >= lo &&
      item.tier <= hi &&
      !excludeSeries.has(seriesKeyOf(item))
  )
  if (!candidates.length) return null
  return candidates[Math.min(Math.floor(rng() * candidates.length), candidates.length - 1)]
}

/**
 * 探索掉落用的「类型 + 阶」感知抽取。
 *
 * 物品池存在类型缺口（例如骨材最低二阶、叶只到一/二阶），直接按
 * `category + type + tier` 找会返回 null。这里按固定优先级兜底：
 *   1. 同 category + types + 精确 tier
 *   2. 同 category + fallbackTypes + 精确 tier（果园/茶园换同阶近似部位）
 *   3. 同 category + types + 逐阶向低
 *   4. 同 category + types + 逐阶向高（骨材最低二阶：T1 宁可给二阶骨材）
 *   5. 同 category + 任意 type，先精确阶、再逐阶向低
 *   6. null
 *
 * 兜底顺序是**故意的**：宁可换阶也不换成完全无关的类型；
 * 只有实在没有同类型时，才退到同 category 的其它类型。
 *
 * **元素加权（`elements`，2026-11-01 药浴五系配平）**：候选池算出来之后，
 * 先按元素权重抽，再在抽中的元素里均匀取一件。不传 = 老的均匀抽取。
 * 候选池里**一件该元素的条目都没有**时（例如「骨材」池里没有火系），
 * 该元素权重自然落空、其余元素重新归一化 —— 不跨类型硬凑，叙事不串味。
 *
 * @param {object|null} elements 五系权重 `{metal,wood,water,fire,earth}`；`null` = 不偏斜
 * @returns {object|null} 物品池底材
 */
const computeEventBaseCandidates = ({ category, types, fallbackTypes, t, pool }) => {
  const wantTypes = Array.isArray(types) && types.length ? new Set(types) : null
  const wantFallback = Array.isArray(fallbackTypes) && fallbackTypes.length ? new Set(fallbackTypes) : null
  const inCategory = item => !category || item.category === category
  const matchesType = (item, set) => !set || set.has(item.type)
  const filter = predicate => pool.filter(predicate)
  /** 按兜底顺序取第一个非空候选池 */
  const firstPool = predicates => {
    for (const predicate of predicates) {
      const list = filter(predicate)
      if (list.length) return list
    }
    return []
  }

  // 1. 同类型 + 精确阶
  const exact = filter(item => inCategory(item) && matchesType(item, wantTypes) && item.tier === t)
  if (exact.length) return exact

  // 2. 同阶近似部位（只给显式声明 fallbackTypes 的事件用）
  if (wantFallback) {
    const near = filter(item => inCategory(item) && matchesType(item, wantFallback) && item.tier === t)
    if (near.length) return near
  }

  // 3. 同类型，逐阶向低
  const lower = []
  for (let low = t - 1; low >= 1; low -= 1) lower.push(low)
  const sameTypeLower = firstPool(
    lower.map(low => item => inCategory(item) && matchesType(item, wantTypes) && item.tier === low)
  )
  if (sameTypeLower.length) return sameTypeLower

  // 4. 同类型，逐阶向高（骨材最低二阶：T1 战斗宁可给二阶骨材，也不换类型）
  const higher = []
  for (let high = t + 1; high <= 5; high += 1) higher.push(high)
  const sameTypeHigher = firstPool(
    higher.map(high => item => inCategory(item) && matchesType(item, wantTypes) && item.tier === high)
  )
  if (sameTypeHigher.length) return sameTypeHigher

  // 5. 同 category 任意类型，先精确阶、再逐阶向低
  const anyTier = []
  for (let low = t; low >= 1; low -= 1) anyTier.push(low)
  return firstPool(anyTier.map(low => item => inCategory(item) && item.tier === low))
}

/**
 * 候选池的缓存（P62 第二刀，2026-11-15）：键 = `(品类, 类型, 兜底类型, 阶)`，挂在 `pool`
 * 的 WeakMap 上（物品池是同一次运行内的静态数据，所以可以跨调用复用）。
 *
 * 为什么值得：一次扫描要把整个物品池过 2~4 遍（实测约 61µs），而离线历练期望是
 * **每人每块每条事件 × 1~2 个掉落阶**地在调它 —— 真档里这一项独占 0.9 秒。
 */
const candidateCacheOf = new WeakMap()

export const eventBaseCandidatesOf = ({
  category = null,
  types = null,
  fallbackTypes = null,
  tier = 1,
  pool = ITEM_POOL
} = {}) => {
  const t = Math.max(Math.floor(Number(tier) || 1), 1)
  if (!pool || typeof pool !== 'object') {
    return computeEventBaseCandidates({ category, types, fallbackTypes, t, pool: pool || [] })
  }
  let cache = candidateCacheOf.get(pool)
  if (!cache) {
    cache = new Map()
    candidateCacheOf.set(pool, cache)
  }
  const key = `${category || ''}\u0000${types ? types.join(',') : ''}\u0000${
    fallbackTypes ? fallbackTypes.join(',') : ''
  }\u0000${t}`
  const hit = cache.get(key)
  if (hit) return hit
  // ⚠ 返回的是**同一份数组实例**：调用方只读，别原地改（排序也请先复制）
  const list = computeEventBaseCandidates({ category, types, fallbackTypes, t, pool })
  cache.set(key, list)
  return list
}

/** 候选池 → 每件的抽取概率（元素权重归一；无元素 / 权重全零时均匀） */
export const eventCandidateWeightsOf = (list = [], elements = null) => {
  if (!list.length) return []
  if (elements && typeof elements === 'object') {
    const raw = list.map(item => {
      const w = Number(elements[item.fateElement])
      return Number.isFinite(w) && w > 0 ? w : 0
    })
    const total = raw.reduce((sum, w) => sum + w, 0)
    if (total > 0) return raw.map(w => w / total)
  }
  return list.map(() => 1 / list.length)
}

export const pickBaseItemForEvent = ({
  category = null,
  types = null,
  fallbackTypes = null,
  tier = 1,
  elements = null,
  rng = Math.random,
  pool = ITEM_POOL
} = {}) => {
  const list = eventBaseCandidatesOf({ category, types, fallbackTypes, tier, pool })
  if (!list.length) return null
  const weights = eventCandidateWeightsOf(list, elements)
  let roll = rng()
  for (let i = 0; i < list.length; i += 1) {
    if (weights[i] <= 0) continue
    roll -= weights[i]
    if (roll < 0) return list[i]
  }
  // 浮点兜底：落在最后一档之外时，返回最后一个权重为正的条目
  for (let i = list.length - 1; i >= 0; i -= 1) if (weights[i] > 0) return list[i]
  return list[list.length - 1]
}

/**
 * 子嗣本命：抽 `count` 件底材快照。
 *
 * 约束（《物品池设计方案》§5.2）：
 *   · 同系列不重复（`category:series`）
 *   · **灵气允许重复**（2026-10-19 修正）：灵根 = 本命 `fateElement` 的**去重集合**，
 *     不是本命数量。3 件木系本命 = 单木灵根；5 件不同属性 = 五灵根。
 *     `usedElements` 已删除，不要再加回来。
 *   · **品阶上限 `maxTier`** 可由调用方传入；子嗣流程在「得到灵根数」之后
 *     再用 `clampFateTiers` 压阶（5→1、4/3→2、2→4、1→5）。这是**上限，不是保底**。
 *   · tier 权重暂按均匀；境界加权等本命强度模型定了再接。
 */
export const rollFateSet = ({ count = 1, maxTier = 5, rng = Math.random, pool = ITEM_POOL } = {}) => {
  const requested = Number(count)
  const n = Number.isFinite(requested)
    ? Math.max(Math.min(Math.floor(requested), 5), 0)
    : 1
  const cap = Math.max(Math.min(Math.floor(Number(maxTier) || 5), 5), 1)
  const eligible = item => Number(item?.tier) <= cap
  const out = []
  const usedSeries = new Set()
  for (let i = 0; i < n; i += 1) {
    // 均匀选一个**还有同系列可用底材的灵气**；灵气可以重复。
    // 这样灵气分布不被池子条目数量带偏（兽类条目多，但不应更容易抽到兽灵根）。
    const availableElements = FATE_ELEMENTS.filter(element =>
      pool.some(
        item =>
          item.fateElement === element && eligible(item) && !usedSeries.has(seriesKeyOf(item))
      )
    )
    const candidatesForElement = element =>
      pool.filter(
        item =>
          item.fateElement === element && eligible(item) && !usedSeries.has(seriesKeyOf(item))
      )

    let item = null
    if (availableElements.length) {
      const element =
        availableElements[
          Math.min(Math.floor(rng() * availableElements.length), availableElements.length - 1)
        ]
      const candidates = candidatesForElement(element)
      item = candidates[Math.min(Math.floor(rng() * candidates.length), candidates.length - 1)]
    } else {
      // 所有系列都用完了：允许同系列重复，保证能抽满
      const candidates = pool.filter(entry => eligible(entry))
      if (candidates.length) {
        item = candidates[Math.min(Math.floor(rng() * candidates.length), candidates.length - 1)]
      }
    }
    if (!item) break
    out.push(baseSnapshot(item))
    usedSeries.add(seriesKeyOf(item))
  }
  return out
}

/**
 * 把一批本命压到 `maxTier` 以内：超阶的换成**同灵气**的低阶底材。
 *
 * 用于「先定本命 → 由本命去重得到灵根数 → 再按灵根数封顶」的第二遍。
 * 换底材不换灵气，所以灵根集合不变；同系列尽量不重复。
 * 换不到同灵气的低阶底材时保留原样（宁可越阶，也不改灵根集合）。
 */
export const clampFateTiers = ({ fates = [], maxTier = 5, rng = Math.random, pool = ITEM_POOL } = {}) => {
  const cap = Math.max(Math.min(Math.floor(Number(maxTier) || 5), 5), 1)
  const out = fates.map(fate => ({ ...fate }))
  for (let i = 0; i < out.length; i += 1) {
    if (Number(out[i]?.tier) <= cap) continue
    const element = out[i].fateElement
    const used = new Set(out.filter((_, j) => j !== i).map(seriesKeyOf))
    const candidates = pool.filter(
      item =>
        item.fateElement === element &&
        Number(item.tier) <= cap &&
        !used.has(seriesKeyOf(item))
    )
    if (!candidates.length) continue
    const item = candidates[Math.min(Math.floor(rng() * candidates.length), candidates.length - 1)]
    out[i] = baseSnapshot(item)
  }
  return out
}

/** FNV-1a：老档补齐本命时的稳定索引（刷新不重掷） */
const stableIndex = (seed, mod) => {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return mod > 0 ? (hash >>> 0) % mod : 0
}

/**
 * 老档迁移：按已有的 `roots` 稳定补齐本命，**不重掷**。
 *
 * P17 之前的 `fate` 是单件、且与 `roots` 独立抽的；读档时要把
 * 「本命数量 = 灵根数量」补回来（**老档迁移例外**：保留旧档已确定的灵根数，
 * 新档走「本命去重 → 灵根」，两者方向相反）。`seed` 用子嗣 id + 名字，
 * 保证刷新稳定。新档不要用这个 —— 新档走 `rollFateSet`。
 */
export const fatesFromRoots = ({ roots = [], maxTier = 5, seed = '', pool = ITEM_POOL } = {}) => {
  const elements = [...new Set((roots || []).filter(Boolean))]
  const cap = Math.max(Math.min(Math.floor(Number(maxTier) || 5), 5), 1)
  const out = []
  const usedSeries = new Set()
  for (let i = 0; i < elements.length; i += 1) {
    const element = elements[i]
    const candidates = pool.filter(
      item =>
        item.fateElement === element &&
        Number(item.tier) <= cap &&
        !usedSeries.has(seriesKeyOf(item))
    )
    // 上限优先：该灵气在上限内没有底材就跳过，宁可少一件，也不越阶。
    // 当前 7 种灵气都有一阶底材，正常走不到这里。
    if (!candidates.length) continue
    const item = candidates[stableIndex(`${seed}|${element}|${i}`, candidates.length)]
    out.push(baseSnapshot(item))
    usedSeries.add(seriesKeyOf(item))
  }
  return out
}

/** 底材显示名：`一阶【寒冰刺】` */
export const baseDisplayNameOf = item => {
  if (!item) return '—'
  return `${item.tier}阶【${item.name}】`
}

/** 实例显示名：`一阶极品【寒冰刺】`；不入品 → `一阶【寒冰刺】` */
export const displayNameOf = (item, quality = '中') => {
  if (!item) return '—'
  return `${itemTierName(itemTierKey(item.tier, quality))}【${item.name}】`
}

/**
 * 界面显示名（#8 A-4，2026-11-26）：**灵材 / 灵植藏成色文字**，其余仍用实例 `displayName`。
 *
 * 只是展示层口径 —— 数据字段（`quality` / `displayName`）不动，名称的品阶色也照旧
 * 由 `itemColorClassOf(tier, quality)` 上色（颜色本身是「这件是什么成色」的提示）。
 */
export const surfaceNameOf = item => {
  if (!item) return '—'
  if (isFixedQualityCategoryOf(item.category)) return item.name || ''
  return item.displayName || item.name || ''
}

/** 物品成色 → 灵宠品阶（宠物 store 用英文键，与抽奖时代的字段保持一致） */
export const PET_RARITY_BY_QUALITY = {
  下: 'mortal',
  中: 'spiritual',
  上: 'mystic',
  极: 'celestial'
}

/**
 * 灵兽底材 → 灵宠面板（2026-10-22；**2026-10-25 P43 改口径**）。
 *
 * 旧版是「绝对属性 + 固定 1 级」，现在灵兽会随同修升级，面板必须按
 * `白板(T1~T5) × 成色 × 境界系数` 现算 —— 烘死在一处的 `combatAttributes`
 * 只作为**当前面板缓存**给桂冈加成用，真源始终是 `petUnit.petPanelOf`。
 *
 * @param {number} tier    基阶 1~5
 * @param {string} quality 成色 下/中/上/极
 * @param {number} level   同修等级（默认 1）
 */
export const generatePetAttributes = (tier = 1, quality = '中', level = 1) =>
  petPanelOf({ tier, quality, level })

let instanceSeq = 0
/**
 * 底材 → 实例（《物品池设计方案》§4.2）。
 * 池子只存模板；掉落后才 roll 成色、生成 stats。
 *
 * 2026-10-22 起**在这里把灵器/灵兽接到对应系统**（《模块一》§9.1：
 * 灵器 → 装备、灵兽 → 灵宠）：
 *   · 灵器实例带 `equipSlot` / `stats` / `qualityInfo`，装备页能直接穿；
 *   · 灵兽实例变成 `type: 'pet'`，进灵宠页、可出战。
 *   灵植 / 灵材保持原样（材料页）。
 *
 * @param base   底材（池内对象或快照）
 * @param quality 成色：下/中/上/极/none
 * @param stats  战斗面板（显式传入时优先，供百艺/测试覆盖）
 * @param petLevel 灵兽初始等级（零散 #3：按品阶 1/5/10/15/20，由调用方传入）
 * @param rng    词条随机源（默认 Math.random；测试可注入）
 * @param withTraits 灵器是否 roll 词条（固定配方产物传 false 才能按 P62 合并成堆）
 */
export const createItemInstance = (
  base,
  {
    quality = '中',
    stats = null,
    instanceId = null,
    equippedBy = null,
    location = 'inventory',
    // 零散 #3：不传 = 按品阶给初始等级（一阶 1 / 二阶 5 / 三阶 10 / 四阶 15 / 五阶 20）。
    // 宝匣路径会传主角层做上限夹取；探索 / 飞鹰阁 / 事件等渠道走默认值。
    petLevel = null,
    rng = Math.random,
    withTraits = true
  } = {}
) => {
  if (!base) return null
  // #8（2026-11-26）：材料成色 = 底材的纯函数，**无视调用方传进来的值**。
  // 收口放在这里，9 条产线一次覆盖（逐出口改会漏，见《2026-11-26 设计定稿备忘录》A-3）。
  if (isFixedQualityCategoryOf(base.category)) quality = qualityOfBaseOf(base.id)
  instanceSeq += 1
  const id = instanceId || `inst_${Date.now().toString(36)}_${instanceSeq}`
  const tierKey = itemTierKey(base.tier, quality)
  const qualityKey = equipQualityKeyOf(quality)
  const equipSlot = base.category === '灵器' ? equipSlotOfType(base.type) : null
  const common = {
    // `id` 与 `instanceId` 同值：装备/出售等旧代码按 `id` 找物品，没有它会误删别的条目
    id,
    instanceId: id,
    baseId: base.id,
    name: base.name,
    category: base.category,
    type: base.type,
    series: base.series,
    tier: base.tier,
    quality,
    qualityKey,
    tierKey,
    // `base.displayName` 是给「没有成色概念的底材」用的（目前只有灵材箱）：
    // 默认的「一阶中品【灵材箱】」会把成色误读成箱子的属性。
    displayName: base.displayName || displayNameOf(base, quality),
    description: base.description || '',
    // 三层标签跟着底材走：实例（背包 / 已装备 / 出战灵宠）都能直接当同参
    tags: base.tags || itemTagsOf(base.id),
    stats,
    equippedBy,
    location
  }

  if (base.category === '灵器') {
    // P36 第 1 步：白板 + 主属性 + 副属性 + 词条（《装备系统》§四~§六）
    const rolled =
      stats || !equipSlot
        ? null
        : generateEquipment({
            slot: equipSlot,
            type: base.type,
            tier: base.tier,
            quality,
            series: base.series,
            rng,
            withTraits
          })
    return {
      ...common,
      equipSlot,
      // 兼容旧装备字段：`slot` / `equipType` 都指向同一个部位
      slot: equipSlot,
      equipType: equipSlot,
      stats: stats || rolled.stats,
      // 主属性 / 副属性 / 词条分开存：装备详情要按「白板 → 主属性 → 词条」展示
      mainStats: rolled?.mainStats || {},
      subStats: rolled?.subStats || {},
      traits: rolled?.traits || [],
      statsVersion: 1,
      qualityInfo: EQUIPMENT_QUALITIES[qualityKey] || EQUIPMENT_QUALITIES.common
    }
  }

  if (base.category === '灵兽') {
    const startLevel =
      petLevel == null
        ? petInitialLevelOf(base.tier)
        : Math.max(Math.floor(Number(petLevel) || 1), 1)
    return {
      ...common,
      // 灵宠页按 `type === 'pet'` 过滤；原 type（妖兽/凶兽…）留在 species
      type: 'pet',
      species: base.type,
      rarity: PET_RARITY_BY_QUALITY[quality] || 'mortal',
      // 等级由同修 / 吞噬 / 兽苑推进，初始 = 按品阶 1/5/10/15/20；star 字段已废弃
      level: startLevel,
      xp: 0,
      star: 0,
      // ⚠ 必须带 `petVersion: 1`：`inventory.migratePetsV2` 会把**没有这个标记**的灵兽
      //   当成 P43 之前的老档，读档时打回 Lv.1 / 经验 0。漏了它的症状是
      //   「宝匣开出一堆 Lv.17，刷新页面全变 Lv.1」（2026-11-03 用户实测）。
      petVersion: 1,
      stats: null,
      // 面板缓存：真源是 petUnit.petPanelOf，这里只是给桂冈加成用的当前值
      combatAttributes: generatePetAttributes(base.tier, quality, startLevel)
    }
  }

  return common
}

/**
 * 开局赠送的灵宠（#5，2026-11-26 定稿）：**1 阶下品乌鬣猪妖**。
 *
 * 为什么是它：boar 系 = 桂冈本命「刃背乌鬣猪」的同系列活体（`petSameSeriesOf` 成立
 * ⇒ 等级上限 = 主角层 + 1），也是小说开局那头猪。
 * **开局五件的同参兼容视图不动** —— `cultivationData.FATE_ITEMS` 里那条是「同参」，
 * 这里是「灵宠实例」，两回事。
 *
 * ⚠ 只在**新档初始化**发一次（`pets.grantStarterPet`，由 `persistence.initializePlayer`
 *   在无存档时调用）；老档**不补发** = 预期行为。等级走默认 = 按品阶 1 级。
 */
export const STARTER_PET = Object.freeze({ id: 'wu_li_zhu_yao', quality: '下' })

/** 生成开局那只灵宠的实例（纯函数；底材缺失时返回 null） */
export const createStarterPetInstance = () => {
  const base = itemById(STARTER_PET.id)
  return base ? createItemInstance(base, { quality: STARTER_PET.quality }) : null
}

/**
 * 子嗣本命池的**兼容视图**（旧代码按品质四档读）。
 *
 * P17 起本命真源是上面的 ITEM_POOL；这里只把底材按基阶粗分四档，
 * 供 `innerCourtData` 继续导出旧名字、供 verify 检查元素/kind 词汇。
 * **新代码不要再用它抽本命** —— 用 `rollFateSet`。
 */
const fateEntryOf = item => ({
  id: item.id,
  name: item.name,
  element: item.fateElement,
  kind: KIND_OF_CATEGORY[item.category] || '杂物'
})

export const FATE_POOL = {
  low: ITEM_POOL.filter(item => item.tier === 1).map(fateEntryOf),
  mid: ITEM_POOL.filter(item => item.tier === 2).map(fateEntryOf),
  high: ITEM_POOL.filter(item => item.tier === 3).map(fateEntryOf),
  top: ITEM_POOL.filter(item => item.tier >= 4).map(fateEntryOf)
}
