// 存档瘦身 C（2026-12-26）：物品只存实例字段，静态展示字段在读档时按底材补回。
//
// 为什么：真档 `items` 10.16MB，其中约一半是每件都重复保存的底材展示字段
// （name / category / type / series / tier / description / tags / displayName /
// tierKey / qualityKey / qualityInfo / equipSlot / slot / equipType / species /
// rarity / combatAttributes）。这些值都能由 `baseId` 从 `items.data.js` 的静态
// 底材表 + 实例成色现算，不必逐件落盘。
//
// 口径（与 B② 本命改 id 引用一致）：
//   · **不悄悄改老档的展示 / 数值**：只有「存的值 == 当前底材现算的值」才从档里剥掉；
//     对不上的（问苍天真档：13 件调过阶的旧灵器、4 件改过描述的旧灵器、29 只面板
//     没跟着等级更新的灵兽）保留原值在档里，读档水合也只补**缺失字段**、不覆盖已有值。
//   · 读数一律不用改：运行时对象仍保持完整字段（读档水合 / 新实例照旧带全字段），
//     只在落盘那一刻生成剥离后的副本，不动内存里的 state。
//   · 覆盖容器：`items`、`equippedArtifacts`（桂冈 5 槽）、`activePet`（出战灵兽副本）、
//     `offspring.list[].equipment`（子嗣装备）、`bath.pool.stock`（药浴池存量）。
//     `faction.vault.goods` 只存 id/报价、不是实例，不在范围内；
//     丹药 / 符箓 / 阵法 / 炼器产物 crafted 等没有 `ITEM_POOL` 底材的条目原样不动。
//   · 回滚等级 R1（存档语义变更：旧前端读新档会丢展示字段；旧档新前端可读）。

import { itemById, displayNameOf, PET_RARITY_BY_QUALITY } from './items.js'
import { itemTierKey } from './tiers.js'
import { EQUIPMENT_QUALITIES, equipQualityKeyOf, equipSlotOfType } from './equipment.js'
import { itemTagsOf } from './tagHarmony.js'
import { petPanelOf } from './petUnit.js'
import { snapshotSliceMs } from './jsonSnapshot.js'

/** 直接来自底材的静态字段 */
const BASE_STATIC_KEYS = ['name', 'category', 'type', 'series', 'tier', 'description', 'tags']
/** 由底材 + 成色现算的字段（灵器） */
const EQUIP_QUALITY_KEYS = ['displayName', 'tierKey', 'qualityKey', 'qualityInfo', 'equipSlot', 'slot', 'equipType']
/** 由底材 + 成色现算的字段（灵兽） */
const PET_QUALITY_KEYS = ['displayName', 'tierKey', 'qualityKey', 'species', 'rarity']
/** 由底材 + 成色现算的字段（其余有底材的品类：灵材 / 灵植） */
const OTHER_QUALITY_KEYS = ['displayName', 'tierKey', 'qualityKey']

const STRIP_SETS = {
  equip: new Set([...BASE_STATIC_KEYS, ...EQUIP_QUALITY_KEYS]),
  pet: new Set([...BASE_STATIC_KEYS, ...PET_QUALITY_KEYS, 'combatAttributes']),
  other: new Set([...BASE_STATIC_KEYS, ...OTHER_QUALITY_KEYS])
}

const cloneTagsOf = tags =>
  tags ? { top: [...(tags.top || [])], mid: [...(tags.mid || [])], base: [...(tags.base || [])] } : null

/** baseId 稳定的底材缓存（底材表是静态数据） */
const DEF_CACHE = new WeakMap()
const defOf = base => {
  let def = DEF_CACHE.get(base)
  if (def) return def
  const isEquip = base.category === '灵器'
  const isPet = base.category === '灵兽'
  def = {
    base,
    isEquip,
    isPet,
    stripSet: isEquip ? STRIP_SETS.equip : isPet ? STRIP_SETS.pet : STRIP_SETS.other,
    name: base.name,
    category: base.category,
    // 灵兽实例的 type 被改成 'pet'（进灵宠页），原类型记在 species；其余直接用底材 type
    type: isPet ? 'pet' : base.type,
    series: base.series,
    tier: base.tier,
    description: base.description || '',
    tags: base.tags || itemTagsOf(base.id) || null,
    qualityCache: new Map(),
    panelCache: null
  }
  DEF_CACHE.set(base, def)
  return def
}

/** 底材 + 成色 → 展示派生字段（缓存，按值共享，调用方只读） */
const qualityFieldsOf = (def, quality) => {
  let fields = def.qualityCache.get(quality)
  if (fields) return fields
  const base = def.base
  const qualityKey = equipQualityKeyOf(quality)
  fields = {
    displayName: base.displayName || displayNameOf(base, quality),
    tierKey: itemTierKey(base.tier, quality),
    qualityKey
  }
  if (def.isEquip) {
    const slot = equipSlotOfType(base.type)
    fields.qualityInfo = EQUIPMENT_QUALITIES[qualityKey]
    fields.equipSlot = slot
    fields.slot = slot
    fields.equipType = slot
  } else if (def.isPet) {
    fields.species = base.type
    fields.rarity = PET_RARITY_BY_QUALITY[quality] || 'mortal'
  }
  def.qualityCache.set(quality, fields)
  return fields
}

/** 灵兽当前面板（按 底材阶 / 成色 / 等级 现算，缓存） */
const petPanelCacheOf = (def, quality, level) => {
  const key = `${quality}\u0000${level}`
  let cache = def.panelCache
  if (!cache) {
    cache = new Map()
    def.panelCache = cache
  }
  let panel = cache.get(key)
  if (!panel) {
    panel = petPanelOf({ tier: def.base.tier, quality, level })
    cache.set(key, panel)
  }
  return panel
}

const sameTags = (a, b) => {
  if (a === b) return true
  if (!a || !b) return false
  const aTop = a.top || []
  const bTop = b.top || []
  if (aTop.length !== bTop.length) return false
  for (let i = 0; i < aTop.length; i += 1) if (aTop[i] !== bTop[i]) return false
  const aMid = a.mid || []
  const bMid = b.mid || []
  if (aMid.length !== bMid.length) return false
  for (let i = 0; i < aMid.length; i += 1) if (aMid[i] !== bMid[i]) return false
  const aBase = a.base || []
  const bBase = b.base || []
  if (aBase.length !== bBase.length) return false
  for (let i = 0; i < aBase.length; i += 1) if (aBase[i] !== bBase[i]) return false
  return true
}

const sameQualityInfo = (a, b) =>
  a === b ||
  (!!a &&
    !!b &&
    a.name === b.name &&
    a.color === b.color &&
    a.statMod === b.statMod &&
    a.maxStatMod === b.maxStatMod)

const samePetPanel = (a, b) =>
  a === b ||
  (!!a &&
    !!b &&
    a.health === b.health &&
    a.attack === b.attack &&
    a.defense === b.defense &&
    a.speed === b.speed)

const isVanillaItemOf = (item, def, qf) => {
  if (
    item.name !== def.name ||
    item.category !== def.category ||
    item.type !== def.type ||
    item.series !== def.series ||
    item.tier !== def.tier ||
    item.description !== def.description ||
    item.displayName !== qf.displayName ||
    item.tierKey !== qf.tierKey ||
    item.qualityKey !== qf.qualityKey ||
    !sameTags(item.tags, def.tags)
  ) {
    return false
  }
  if (def.isEquip) {
    return (
      item.equipSlot === qf.equipSlot &&
      item.slot === qf.slot &&
      item.equipType === qf.equipType &&
      sameQualityInfo(item.qualityInfo, qf.qualityInfo)
    )
  }
  if (def.isPet) {
    return (
      item.species === qf.species &&
      item.rarity === qf.rarity &&
      samePetPanel(item.combatAttributes, petPanelCacheOf(def, item.quality, Number(item.level) || 1))
    )
  }
  return true
}

/**
 * 落盘前把一件物品的静态展示字段剥掉（纯函数，返回新对象；没东西可剥时返回原对象）。
 *
 * 只有与当前底材 / 成色现算值**完全一致**的字段才剥；不一致的保留在档里。
 */
export const stripItemSaveFieldsOf = item => {
  if (!item || typeof item !== 'object') return item
  const base = itemById(item.baseId || item.id)
  if (!base) return item
  const def = defOf(base)
  const qf = qualityFieldsOf(def, item.quality)

  let drop = null
  if (isVanillaItemOf(item, def, qf)) {
    drop = def.stripSet
  } else {
    // 慢路径（老档极少数被改过底材的实例）：逐字段比对，只剥还对得上的
    drop = new Set()
    if (item.name === def.name) drop.add('name')
    if (item.category === def.category) drop.add('category')
    if (item.type === def.type) drop.add('type')
    if (item.series === def.series) drop.add('series')
    if (item.tier === def.tier) drop.add('tier')
    if (item.description === def.description) drop.add('description')
    if (sameTags(item.tags, def.tags)) drop.add('tags')
    if (item.displayName === qf.displayName) drop.add('displayName')
    if (item.tierKey === qf.tierKey) drop.add('tierKey')
    if (item.qualityKey === qf.qualityKey) drop.add('qualityKey')
    if (def.isEquip) {
      if (sameQualityInfo(item.qualityInfo, qf.qualityInfo)) drop.add('qualityInfo')
      if (item.equipSlot === qf.equipSlot) drop.add('equipSlot')
      if (item.slot === qf.slot) drop.add('slot')
      if (item.equipType === qf.equipType) drop.add('equipType')
    } else if (def.isPet) {
      if (item.species === qf.species) drop.add('species')
      if (item.rarity === qf.rarity) drop.add('rarity')
      if (
        samePetPanel(
          item.combatAttributes,
          petPanelCacheOf(def, item.quality, Number(item.level) || 1)
        )
      ) {
        drop.add('combatAttributes')
      }
    }
    if (!drop.size) return item
  }

  const out = {}
  for (const key in item) {
    if (drop.has(key)) continue
    out[key] = item[key]
  }
  return out
}

/**
 * 读档时把一件物品缺失的静态展示字段按底材补齐（**就地修改**读档刚解析出的对象）。
 *
 * @returns {boolean} 是否补过字段
 */
export const hydrateItemDefFieldsOf = item => {
  if (!item || typeof item !== 'object') return false
  // 快路径：老档 / 已水合的实例字段齐全 → 直接跳过（不查底材、不算派生值）
  if (
    item.name !== undefined &&
    item.category !== undefined &&
    item.type !== undefined &&
    item.series !== undefined &&
    item.tier !== undefined &&
    item.description !== undefined &&
    item.tags !== undefined &&
    item.displayName !== undefined &&
    item.tierKey !== undefined &&
    item.qualityKey !== undefined
  ) {
    if (item.category === '灵器') {
      if (
        item.qualityInfo !== undefined &&
        item.equipSlot !== undefined &&
        item.slot !== undefined &&
        item.equipType !== undefined
      ) {
        return false
      }
    } else if (item.category === '灵兽') {
      if (
        item.species !== undefined &&
        item.rarity !== undefined &&
        item.combatAttributes !== undefined
      ) {
        return false
      }
    } else {
      return false
    }
  }
  const base = itemById(item.baseId || item.id)
  if (!base) return false
  const def = defOf(base)
  const qf = qualityFieldsOf(def, item.quality)
  let changed = false
  if (item.name === undefined) {
    item.name = def.name
    changed = true
  }
  if (item.category === undefined) {
    item.category = def.category
    changed = true
  }
  if (item.type === undefined) {
    item.type = def.type
    changed = true
  }
  if (item.series === undefined) {
    item.series = def.series
    changed = true
  }
  if (item.tier === undefined) {
    item.tier = def.tier
    changed = true
  }
  if (item.description === undefined) {
    item.description = def.description
    changed = true
  }
  if (item.tags === undefined) {
    item.tags = cloneTagsOf(def.tags)
    changed = true
  }
  if (item.displayName === undefined) {
    item.displayName = qf.displayName
    changed = true
  }
  if (item.tierKey === undefined) {
    item.tierKey = qf.tierKey
    changed = true
  }
  if (item.qualityKey === undefined) {
    item.qualityKey = qf.qualityKey
    changed = true
  }
  if (def.isEquip) {
    if (item.equipSlot === undefined) {
      item.equipSlot = qf.equipSlot
      changed = true
    }
    if (item.slot === undefined) {
      item.slot = qf.slot
      changed = true
    }
    if (item.equipType === undefined) {
      item.equipType = qf.equipType
      changed = true
    }
    if (item.qualityInfo === undefined) {
      item.qualityInfo = qf.qualityInfo ? { ...qf.qualityInfo } : undefined
      changed = true
    }
  } else if (def.isPet) {
    if (item.species === undefined) {
      item.species = qf.species
      changed = true
    }
    if (item.rarity === undefined) {
      item.rarity = qf.rarity
      changed = true
    }
    if (item.combatAttributes === undefined) {
      item.combatAttributes = {
        ...petPanelCacheOf(def, item.quality, Number(item.level) || 1)
      }
      changed = true
    }
  }
  return changed
}

/** 装备槽对象（桂冈 `equippedArtifacts` / 子嗣 `equipment`）：逐槽替换被剥过的那几件 */
const stripSlotsOf = slots => {
  if (!slots || typeof slots !== 'object') return slots
  let out = null
  for (const key of Object.keys(slots)) {
    const item = slots[key]
    if (!item || typeof item !== 'object') continue
    const next = stripItemSaveFieldsOf(item)
    if (next !== item) {
      if (!out) out = { ...slots }
      out[key] = next
    }
  }
  return out || slots
}

const hydrateSlotsOf = slots => {
  if (!slots || typeof slots !== 'object') return false
  let changed = false
  for (const key of Object.keys(slots)) {
    if (hydrateItemDefFieldsOf(slots[key])) changed = true
  }
  return changed
}

const defaultNow = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
const defaultYield = () => new Promise(resolve => setTimeout(resolve, 0))

/**
 * 读档水合入口（`initializePlayer` 在 deepMerge 之前调用；就地补字段，返回是否有改动）。
 * 老档（字段本就齐全）是 no-op。
 */
export const hydrateItemDefsOnLoadOf = state => {
  if (!state || typeof state !== 'object') return false
  let changed = false
  const items = state.items
  if (Array.isArray(items)) {
    for (let i = 0; i < items.length; i += 1) {
      if (hydrateItemDefFieldsOf(items[i])) changed = true
    }
  }
  if (hydrateSlotsOf(state.equippedArtifacts)) changed = true
  if (hydrateItemDefFieldsOf(state.activePet)) changed = true
  const bathStock = state.bath?.pool?.stock
  if (Array.isArray(bathStock)) {
    for (let i = 0; i < bathStock.length; i += 1) {
      if (hydrateItemDefFieldsOf(bathStock[i])) changed = true
    }
  }
  const children = state.offspring?.list
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i += 1) {
      const equipment = children[i]?.equipment
      if (equipment && typeof equipment === 'object' && hydrateSlotsOf(equipment)) changed = true
    }
  }
  return changed
}

/**
 * 落盘剥离入口（`persistSnapshot` 在切片序列化之前调用）。
 *
 * 返回新的快照对象（浅拷 + 被改动的容器换新），**不改内存里的 state**。
 * 与 `stringifySnapshot` 同一套切片口径：页面可见时每片 ≤ `sliceMs`（默认 8ms）
 * 让出主线程，隐藏页 / 关页 / Node 断言里一次同步跑完。
 */
export const stripItemDefsForSaveOf = async (
  state,
  { sliceMs = snapshotSliceMs(), now = defaultNow, yieldTask = defaultYield } = {}
) => {
  if (!state || typeof state !== 'object') return state
  const sliceable = Number.isFinite(sliceMs) && sliceMs > 0
  let deadline = sliceable ? now() + sliceMs : Infinity
  const patch = {}

  // 大数组：背包 items / 药浴池存量（老档未归一化时也可能上千条）
  const stripListSliced = async list => {
    const len = list.length
    let out = null
    for (let i = 0; i < len; i += 1) {
      const item = list[i]
      const next = stripItemSaveFieldsOf(item)
      if (next !== item) {
        if (!out) out = list.slice()
        out[i] = next
      }
      if (sliceable && now() >= deadline) {
        await yieldTask()
        deadline = now() + sliceMs
      }
    }
    return out
  }

  if (Array.isArray(state.items) && state.items.length) {
    const next = await stripListSliced(state.items)
    if (next) patch.items = next
  }
  if (Array.isArray(state.bath?.pool?.stock) && state.bath.pool.stock.length) {
    const stock = state.bath.pool.stock
    const nextStock = await stripListSliced(stock)
    if (nextStock) patch.bath = { ...state.bath, pool: { ...state.bath.pool, stock: nextStock } }
  }
  const nextEquipped = stripSlotsOf(state.equippedArtifacts)
  if (nextEquipped !== state.equippedArtifacts) patch.equippedArtifacts = nextEquipped
  if (state.activePet) {
    const nextPet = stripItemSaveFieldsOf(state.activePet)
    if (nextPet !== state.activePet) patch.activePet = nextPet
  }
  const children = state.offspring?.list
  if (Array.isArray(children)) {
    let nextChildren = null
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i]
      const equipment = child?.equipment
      if (!equipment || typeof equipment !== 'object') continue
      const nextEquipment = stripSlotsOf(equipment)
      if (nextEquipment === equipment) continue
      if (!nextChildren) nextChildren = children.slice()
      nextChildren[i] = { ...child, equipment: nextEquipment }
    }
    if (nextChildren) patch.offspring = { ...state.offspring, list: nextChildren }
  }
  return Object.keys(patch).length ? { ...state, ...patch } : state
}
