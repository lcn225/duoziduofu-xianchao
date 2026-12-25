// 词条系统 v2 —— 抽取与结算纯函数（不碰 store / Vue / Pinia，rng 可注入）
//
// 口径真源（design/new）：
//   · Step 4《Step4-数值定标》 —— 1/10 过门、品质金字塔 40/30/15/10/4/1、有用 1~6、凑数随一级固定 3 条、统一软上限
//   · Step 5《Step5-施工拆单》 —— `traitSet` 形状 `{ v:2, quality, primary:{id,name}, secondaries:[{id,name,kind}] }`
//
// 四条硬口径（别改，除非重拍板）：
//   1. **与灵根脱钩**：凡人与修士同池同概率（`TRAIT_ROLL_V2.chance`），不看 `hasRoot` / 品质 / 灵根数。
//   2. **核心必出**：每级 1 条 `core` 必进有用列表，其余 `(useful − 1)` 条从「主 tag 池（排除核心）」不重复抽。
//   3. **凑数随一级固定**：每级固定挂 3 条属性式凑数（`primary.fillers`：属性 ± 数值（注脚）），不随机抽。
//   4. **二级可叠加、各自私有 cap**：同 id 重复出现累加进 raw，再走 `cap × (1 − e^(−raw/cap))`；
//      桂冈侧按**桂冈自己的大境界**取 cap，与子嗣自身那个软上限（`offspringCultivationBonus`）互不挤占。
//
// 不走软上限的两类（Step 4）：
//   · 专精 43 条（细类 39 + 大类 4）：细类 ×1.2 / 大类 ×1.1，**取最高不叠乘**（`specialties` 只回系数最高的 1 条）
//   · 岗位 6 条：+10% / 条，**同岗位 3 条封顶**（`maxStacks`）

import {
  COMBAT_RATE_CHANNEL_MAP,
  FILLER_BY_ID,
  PRIMARY_BY_ID,
  PRIMARY_TRAITS,
  QUALITY_BANDS,
  QUALITY_BAND_BY_KEY,
  TRAIT_ROLL_V2,
  USEFUL_BY_ID,
  USEFUL_BY_TAG
} from './traitSystemData.js'

/** 桂冈 / 子嗣的大境界键（与 `TUNING.bonus.softCap` 同键） */
export const TRAIT_REALM_KEYS = ['qi', 'foundation', 'core', 'nascent']

/** 从数组里不放回地抽 n 个（每次消耗 1 个 rng；池不够时抽满为止） */
const pickWithoutReplacementOf = (pool, n, rng) => {
  const work = [...pool]
  const out = []
  for (let i = 0; i < n && work.length; i++) {
    const idx = Math.min(Math.floor(rng() * work.length), work.length - 1)
    out.push(work.splice(idx, 1)[0])
  }
  return out
}

/** 品质档：按 `weight` 累积抽 1 个（1 个 rng） */
export const rollQualityBandOf = (rng = Math.random) => {
  const total = QUALITY_BANDS.reduce((s, b) => s + b.weight, 0)
  let roll = Math.max(0, Math.min(1, Number(rng()) || 0)) * total
  for (const band of QUALITY_BANDS) {
    roll -= band.weight
    if (roll < 0) return band
  }
  return QUALITY_BANDS[QUALITY_BANDS.length - 1]
}

/** 一级：64 条等概率抽 1 条（1 个 rng） */
export const rollPrimaryTraitOf = (rng = Math.random) => {
  const idx = Math.min(Math.floor(Math.max(0, Math.min(1 - 1e-12, Number(rng()) || 0)) * PRIMARY_TRAITS.length), PRIMARY_TRAITS.length - 1)
  return PRIMARY_TRAITS[idx]
}

/**
 * 抽一个完整的 v2 词条包（给「新出生的子嗣」用；洗命按已拍板**不重抽词条**）。
 *
 * 流程：1/10 过门 → 品质档 → 一级 → 核心必出 + 按主 tag 池抽 (useful−1) 条 → 该一级固定 3 条属性式凑数。
 * 凑数不消耗 rng（随一级绑定），因此灰档包只消耗 3 个 rng、紫档等同理。
 *
 * @param {() => number} rng
 * @returns {null | { v:2, quality:string, primary:{id:string,name:string}, secondaries:Array<{id:string,name:string,kind:'useful'|'filler',stat?:string,value?:number,note?:string}> }}
 */
export const rollTraitPackageV2 = (rng = Math.random) => {
  if (!(Number(rng()) < TRAIT_ROLL_V2.chance)) return null
  const band = rollQualityBandOf(rng)
  const primary = rollPrimaryTraitOf(rng)
  const core = USEFUL_BY_ID[primary.core]
  if (!core) return null
  // 核心必出；其余 (useful−1) 条从主 tag 池里排除核心后不重复抽
  const pool = (USEFUL_BY_TAG[primary.tag] || []).filter(id => id !== primary.core)
  const extra = pickWithoutReplacementOf(pool, Math.max(band.useful - 1, 0), rng)
  // 凑数：随一级固定 3 条（属性 ± 数值（注脚）），不随机抽
  const fillers = (primary.fillers || []).map(id => FILLER_BY_ID[id]).filter(Boolean).slice(0, TRAIT_ROLL_V2.fillerCount)
  const secondaries = [
    { id: core.id, name: core.name, kind: 'useful' },
    ...extra.map(id => ({ id, name: USEFUL_BY_ID[id].name, kind: 'useful' })),
    ...fillers.map(f => ({ id: f.id, name: f.name, kind: 'filler', stat: f.stat, value: f.value, note: f.note }))
  ]
  return {
    v: 2,
    quality: band.key,
    primary: { id: primary.id, name: primary.name },
    secondaries
  }
}

/** 一条二级（字符串 id 或 `{id}`）→ 有用二级定义；凑数 / 未知 → null */
export const usefulEntryOf = trait => {
  const id = typeof trait === 'string' ? trait : trait?.id
  return (id && USEFUL_BY_ID[id]) || null
}

/** 判定：是否「有用」二级 / 是否「凑数」二级 / 是否一级 */
export const isUsefulSecondaryOf = trait => !!usefulEntryOf(trait)
export const isFillerSecondaryOf = trait => {
  const id = typeof trait === 'string' ? trait : trait?.id
  return !!(id && FILLER_BY_ID[id])
}
export const isPrimaryTraitOf = trait => {
  const id = typeof trait === 'string' ? trait : trait?.id
  return !!(id && PRIMARY_BY_ID[id])
}

/** 品质档元数据（灰/白/绿/蓝/紫/金 + 权重 + 有用条数） */
export const qualityBandOf = key => QUALITY_BAND_BY_KEY[key] || null

/** 抹掉浮点尾巴（系数差 / 岗位整数倍） */
const roundBonusOf = v => Math.round(v * 1e6) / 1e6

/** 统一软上限：`cap × (1 − e^(−raw/cap))`；raw ≤ 0 → 0；cap 非法 → 0 */
export const applyTraitSoftCapOf = (raw, cap) => {
  const c = Number(cap)
  const r = Number(raw)
  if (!(c > 0) || !(r > 0)) return 0
  return c * (1 - Math.exp(-r / c))
}

/** 取某通道在指定大境界下的 cap（`capByRealm` 缺键回落练气档） */
export const traitChannelCapOf = (entry, realmTier = 'qi') => {
  if (!entry) return 0
  if (entry.capByRealm) return Number(entry.capByRealm[realmTier] ?? entry.capByRealm.qi ?? 0)
  return Number(entry.cap || 0)
}

/**
 * 单条通道在给定条数下的**生效值**（带符号，pct/pp 量纲 = 比例小数）。
 *   · softCap 通道：`dir × cap × (1 − e^(−(n·m)/cap))`，cap 按境界取
 *   · 岗位（`jobId`）：`dir × m × min(n, maxStacks)`（同岗 3 条封顶 +30%）
 *   · 专精：`coef − 1`（取最高不叠乘，调用方取 max，与 n 无关）
 */
export const effectiveTraitBonusOf = ({ id, count = 1, realmTier = 'qi' } = {}) => {
  const entry = USEFUL_BY_ID[id]
  if (!entry) return 0
  const n = Math.max(Number(count) || 0, 0)
  if (!(n > 0)) return 0
  const dir = Number(entry.dir) < 0 ? -1 : 1
  if (entry.unit === 'specialty') return dir * roundBonusOf(Math.max(Number(entry.specialty?.coef || 1) - 1, 0))
  if (entry.jobId) return dir * roundBonusOf(Number(entry.m || 0) * Math.min(n, Math.max(Number(entry.maxStacks) || 1, 1)))
  const cap = traitChannelCapOf(entry, realmTier)
  if (cap <= 0) return 0
  return dir * applyTraitSoftCapOf(n * Number(entry.m || 0), cap)
}

/** jobId → 岗位二级条目（模块内只读索引） */
const SECONDARY_USEFUL_JOB_ENTRY = (() => {
  const out = {}
  for (const id in USEFUL_BY_ID) {
    const entry = USEFUL_BY_ID[id]
    if (entry.jobId) out[entry.jobId] = entry
  }
  return out
})()

/**
 * 汇总一串二级（可重复、可混杂数与未知 id）的生效总账。
 *
 * @param {Array<string|{id:string}>} traits
 * @param {{ realmTier?: string }} [opts]
 * @returns {{
 *   realmTier: string,
 *   channels: Record<string, { id:string, name:string, unit:string, dir:number, count:number, raw:number, cap:number, value:number }>,
 *   specialty: null | { id:string, name:string, kind:string, key:string, coef:number, bonus:number },
 *   jobs: Record<string, { jobId:string, id:string, name:string, count:number, value:number }>
 * }}
 */
export const summarizeTraitBonusesOf = (traits, { realmTier = 'qi' } = {}) => {
  const tier = TRAIT_REALM_KEYS.includes(realmTier) ? realmTier : 'qi'
  const counts = new Map()
  let specialty = null
  const jobCounts = new Map()
  for (const trait of traits || []) {
    const entry = usefulEntryOf(trait)
    if (!entry) continue // 凑数 / 未知：无结算
    if (entry.unit === 'specialty') {
      const coef = Number(entry.specialty?.coef || 1)
      if (!specialty || coef > specialty.coef) {
        specialty = {
          id: entry.id,
          name: entry.name,
          kind: entry.specialty.kind,
          key: entry.specialty.key,
          coef,
          bonus: roundBonusOf(Math.max(coef - 1, 0))
        }
      }
      continue
    }
    if (entry.jobId) {
      jobCounts.set(entry.jobId, (jobCounts.get(entry.jobId) || 0) + 1)
      continue
    }
    counts.set(entry.id, (counts.get(entry.id) || 0) + 1)
  }

  const channels = {}
  for (const [id, count] of counts) {
    const entry = USEFUL_BY_ID[id]
    const cap = traitChannelCapOf(entry, tier)
    channels[entry.channel] = {
      id: entry.id,
      name: entry.name,
      unit: entry.unit,
      dir: Number(entry.dir) < 0 ? -1 : 1,
      count,
      raw: count * Number(entry.m || 0),
      cap,
      value: effectiveTraitBonusOf({ id, count, realmTier: tier })
    }
  }

  const jobs = {}
  for (const [jobId, count] of jobCounts) {
    const entry = SECONDARY_USEFUL_JOB_ENTRY[jobId]
    jobs[jobId] = {
      jobId,
      id: entry.id,
      name: entry.name,
      count,
      value: effectiveTraitBonusOf({ id: entry.id, count, realmTier: tier })
    }
  }

  return { realmTier: tier, channels, specialty, jobs }
}

/**
 * 子嗣侧 `traitSet` 的通道汇总（M4 第 0 组，2026-12-24）：
 *   · 被夺走的二级（`robbed: true`）不计 —— 桂冈抢走后子嗣侧当场失效
 *   · cap 按**子嗣自己**的大境界取（与桂冈侧各自独立，Step 4 §0 第 4 条）
 *   · 子嗣侧消费的通道 = `both`（修行 / 战力 / 四维 / 秘境消耗品）；岗位走 `familyJobBonusOf`
 */
export const summarizeChildTraitSetOf = (child, { realmTier = 'qi' } = {}) => {
  const list = (child?.traitSet?.secondaries || []).filter(s => s && !s.robbed)
  return summarizeTraitBonusesOf(list, { realmTier })
}

/**
 * 统计一个 traitSet 里「有用 / 凑数」的条数（断言与 UI 用）。
 * 兼容 `traitSet` 对象或二级数组；未知 id 计入 `unknown`。
 */
export const traitSetCountsOf = traitSet => {
  const list = Array.isArray(traitSet) ? traitSet : traitSet?.secondaries || []
  let useful = 0
  let filler = 0
  let unknown = 0
  for (const s of list) {
    if (usefulEntryOf(s)) useful += 1
    else if (isFillerSecondaryOf(s)) filler += 1
    else unknown += 1
  }
  return { useful, filler, unknown, total: list.length }
}

/** 比例 → 百分比文本（去掉多余尾零：0.02 → `2`，0.005 → `0.5`，0.003 → `0.3`） */
const pctNumberTextOf = v => String(Math.round(Number(v) * 100 * 1000) / 1000)

/** 岗位二级条目（`jobId → entry`），岗位期望与岗位加成共用 */
export const usefulJobEntryOf = jobId => SECONDARY_USEFUL_JOB_ENTRY[jobId] || null

/**
 * 一条岗位二级在「从零到有」随机抽卡下的期望条数（**已含 1/10 过门**）：
 * `E[该岗位二级条数] = Σ_一级 (1/64) Σ_品质 (w/100) × (核心是否本岗 + (n−1) × 池内本岗占比)`。
 *
 * 供 `familyJobExpectedBonusOf`（人口层折叠凡人的期望岗位加成）使用。
 */
export const expectedJobSecondaryCountOf = jobId => {
  let sum = 0
  for (const primary of PRIMARY_TRAITS) {
    const core = USEFUL_BY_ID[primary.core]
    const pool = (USEFUL_BY_TAG[primary.tag] || []).filter(id => id !== primary.core)
    const hits = pool.filter(id => USEFUL_BY_ID[id]?.jobId === jobId).length
    const base = core?.jobId === jobId ? 1 : 0
    for (const band of QUALITY_BANDS) {
      const draws = Math.max(band.useful - 1, 0)
      const extra = pool.length > 0 ? Math.min(draws, pool.length) * (hits / pool.length) : 0
      sum += (band.weight / 100) * (base + extra)
    }
  }
  return (sum / PRIMARY_TRAITS.length) * TRAIT_ROLL_V2.chance
}

/**
 * 单条二级的效果文本（UI 用）：
 *   · 有用：`+2%` / `−0.5%`（dir<0）/ `剑装备 ×1.2`（专精）/ `+10%`（岗位）
 *   · 凑数：返回整条属性文本 `性欲 +20（此人色欲较高）`
 */
export const traitSecondaryEffectTextOf = idOrEntry => {
  const id = typeof idOrEntry === 'string' ? idOrEntry : idOrEntry?.id
  const entry = USEFUL_BY_ID[id]
  if (!entry) return FILLER_BY_ID[id]?.name || ''
  if (entry.unit === 'specialty') {
    const sp = entry.specialty || {}
    return `${sp.key || ''}装备 +${Math.round((Number(sp.coef || 1) - 1) * 100)}%`
  }
  const sign = Number(entry.dir) < 0 ? '−' : '+'
  return `${sign}${pctNumberTextOf(entry.m)}${entry.unit === 'pp' ? 'pp' : '%'}`
}

/** 一行式摘要（列表 / 表格列用）：`【金】超雄（二级 9 条）` */
export const traitSetSummaryTextOf = traitSet => {
  const view = traitSetViewOf(traitSet)
  if (!view) return ''
  return `【${view.qualityName}】${view.primaryName}（二级 ${view.secondaries.length} 条）`
}

/**
 * `traitSet` → UI 视图模型（不做任何结算；凑数只回文本、有用额外回效果文本）。
 * 旧档子嗣没有 `traitSet` → 返回 null，调用方继续走旧 `traits` 渲染。
 */
export const traitSetViewOf = traitSet => {
  const set = traitSet && typeof traitSet === 'object' ? traitSet : null
  if (!set || !Array.isArray(set.secondaries)) return null
  const band = QUALITY_BAND_BY_KEY[set.quality] || null
  return {
    quality: band?.key || 'gray',
    qualityName: band?.name || '',
    toneClass: `ui-tier-${band?.key || 'gray'}`,
    primaryName: set.primary?.name || '',
    secondaries: set.secondaries.map(s => {
      const entry = usefulEntryOf(s)
      const robbed = !!s?.robbed
      if (entry) {
        const text = traitSecondaryEffectTextOf(entry.id)
        return { id: entry.id, name: entry.name, kind: 'useful', text, label: `${entry.name}（${text}）`, robbed }
      }
      const filler = FILLER_BY_ID[s?.id]
      const name = filler?.name || s?.name || ''
      return { id: s?.id || '', name, kind: 'filler', text: '', label: name, robbed }
    })
  }
}

// ================= 词条 v2 · M3 抢夺（桂冈侧） =================

/**
 * 校验「能否从该子嗣身上夺走某条二级」。
 * 规则（2026-12-23 拍板）：在世 + 未夺过（每子嗣 1 次）+ 有新制 `traitSet` + 二级存在且未被夺。
 * 旧档子嗣的旧 `t_*` 词条（无 `traitSet`）不可夺。
 *
 * @returns {{ ok:true, secondary:object } | { ok:false, code:string, message:string }}
 */
export const validateRobTraitOf = (child, secondaryId) => {
  if (!child) return { ok: false, code: 'not_found', message: '子嗣不存在' }
  if (child.status === 'fallen' || child.status === 'passed_away') {
    return { ok: false, code: 'dead', message: '已陨落 / 已故的子嗣不能夺取词条' }
  }
  if (child.traitsRobbed) {
    return { ok: false, code: 'used', message: '该子嗣的词条已被夺取过一次' }
  }
  const set = child.traitSet
  if (!set || !Array.isArray(set.secondaries)) {
    return { ok: false, code: 'legacy', message: '旧制词条不可夺取' }
  }
  const secondary = set.secondaries.find(s => s && s.id === secondaryId)
  if (!secondary) return { ok: false, code: 'missing', message: '该子嗣没有这条二级词条' }
  if (secondary.robbed) return { ok: false, code: 'robbed', message: '这条词条已被夺取' }
  return { ok: true, secondary }
}

/** 在子嗣侧标 `robbed: true` 并把 `traitsRobbed` 置真（每子嗣 1 次用尽） */
export const markSecondaryRobbedOf = (child, secondaryId) => {
  const set = child?.traitSet
  const secondary = set?.secondaries?.find(s => s && s.id === secondaryId)
  if (!secondary) return false
  secondary.robbed = true
  child.traitsRobbed = true
  return true
}

/**
 * 构造一条桂冈侧抢夺记录（`practice.robbedTraits` 元素）。
 * `fromChildId` 允许 `'aggregate'` 占位（批次 21 孙辈层预留；当前只从个体子嗣夺）。
 */
export const buildRobbedTraitRecordOf = ({ child, secondary, robbedAt = 0 } = {}) => {
  const id = typeof secondary === 'string' ? secondary : secondary?.id
  const entry = USEFUL_BY_ID[id] || null
  const filler = FILLER_BY_ID[id] || null
  const rawSecondary = typeof secondary === 'object' && secondary ? secondary : null
  const set = child?.traitSet || {}
  const name = entry?.name || rawSecondary?.name || filler?.name || ''
  const value = entry
    ? entry.unit === 'specialty'
      ? Number(entry.specialty?.coef) || 1
      : Number(entry.m) || 0
    : null
  return {
    uid: `${child?.id || 'aggregate'}::${id}`,
    id,
    name,
    kind: entry ? 'useful' : 'filler',
    channel: entry ? entry.channel : null,
    target: entry ? entry.target : null,
    value,
    fromChildId: child?.id || 'aggregate',
    fromChildName: child?.name || '',
    fromPrimaryId: set.primary?.id || '',
    fromPrimaryName: set.primary?.name || '',
    robbedAt: Number(robbedAt) || 0
  }
}

/**
 * 读档归一化 `practice.robbedTraits`：非数组 → []；丢掉非法条目；补 `uid`；按 `uid` 去重。
 * 合法条目保持原对象引用（无改动时上层可判定不落盘）。
 */
export const normalizeRobbedTraitsOf = raw => {
  const list = Array.isArray(raw) ? raw : []
  const seen = new Set()
  const out = []
  for (const t of list) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id) continue
    const uid = typeof t.uid === 'string' && t.uid ? t.uid : `${t.fromChildId || 'aggregate'}::${t.id}`
    if (seen.has(uid)) continue
    seen.add(uid)
    out.push(t.uid === uid ? t : { ...t, uid })
  }
  return out
}

/**
 * 桂冈侧抢夺词条汇总（按桂冈自己的大境界取 cap，与子嗣侧互不挤占）：
 *   · 只取「有用二级」且 `target !== 'child'`（纯子嗣条目抢来无桂冈效果、不进任何通道）
 *   · 同 id 可叠加 → 走统一软上限 `cap × (1 − e^(−raw/cap))`；专精取最高不叠乘
 *   · 岗位（`jobId`）不进桂冈侧
 *
 * @returns {{ realmTier:string, channels:Record<string,object>, specialty:null|object }}
 */
export const summarizeGangRobbedTraitsOf = (robbedTraits, { realmTier = 'qi' } = {}) => {
  const tier = TRAIT_REALM_KEYS.includes(realmTier) ? realmTier : 'qi'
  const list = (Array.isArray(robbedTraits) ? robbedTraits : []).filter(t => {
    if (!t || !t.id) return false
    const entry = USEFUL_BY_ID[t.id]
    return !!entry && entry.target !== 'child'
  })
  const summary = summarizeTraitBonusesOf(list.map(t => t.id), { realmTier: tier })
  const channels = {}
  for (const [channel, ch] of Object.entries(summary.channels)) {
    channels[channel] = { ...ch, channel }
  }
  let specialty = null
  if (summary.specialty) {
    const entry = USEFUL_BY_ID[summary.specialty.id]
    const count = list.filter(t => t.id === summary.specialty.id).length
    specialty = {
      ...summary.specialty,
      channel: entry.channel,
      count,
      unit: 'specialty',
      dir: 1,
      value: summary.specialty.bonus
    }
    channels[entry.channel] = { ...specialty }
  }
  return { realmTier: tier, channels, specialty }
}

/**
 * 桂冈抢来的专精条目（M4 第 3 批，2026-12-24）：`practice.robbedTraits` 里
 * `u_spec_*` 有用二级 → `[{ kind, key, coef }]`（与 `legacySpecialties` 同形）。
 *
 * 与 `summarizeGangRobbedTraitsOf` 的 `specialty`（面板展示只留系数最高 1 条）不同：
 * 这里**保留全部专精条目**，交给 `specialtyCoefForType` 按器型各自取最高
 * （细类 ×1.2 / 大类 ×1.1，不叠乘）—— 抢了剑专精与刀专精，剑装备和刀装备都该各吃各的。
 * 非专精 / 凑数 / 非法条目跳过；同一 id 多条保留（取最高时自然幂等）。
 */
export const robbedSpecialtiesOf = (robbedTraits = []) => {
  const out = []
  for (const t of Array.isArray(robbedTraits) ? robbedTraits : []) {
    if (!t || !t.id) continue
    const entry = USEFUL_BY_ID[t.id]
    if (!entry || entry.unit !== 'specialty' || !entry.specialty) continue
    const sp = entry.specialty
    out.push({ kind: sp.kind, key: sp.key, coef: Number(sp.coef) || 1 })
  }
  return out
}

/** 该条二级被桂冈夺走后的效果文本（确认弹窗用）：有用 → 数值；凑数 / 纯子嗣条目 → 「仅展示」 */
export const robbedEffectTextOf = idOrEntry => {
  const entry = usefulEntryOf(idOrEntry)
  if (!entry) return '仅展示'
  if (entry.target === 'child') return '仅展示（仅子嗣可用）'
  return traitSecondaryEffectTextOf(entry.id)
}

/**
 * 桂冈词条面板视图：拆「生效中 / 仅展示」。
 *   · 生效中 = 有用二级且 `target !== 'child'`（按通道/专精走桂冈大境界软上限）
 *   · 仅展示 = 凑数二级（属性式描述）+ 仅子嗣可用的有用条目（桂冈不生效）
 */
export const robbedTraitsViewOf = (robbedTraits = []) => {
  const active = []
  const displayOnly = []
  for (const t of Array.isArray(robbedTraits) ? robbedTraits : []) {
    if (!t || !t.id) continue
    const entry = usefulEntryOf(t)
    const base = {
      uid: t.uid || `${t.fromChildId || 'aggregate'}::${t.id}`,
      id: t.id,
      name: t.name || entry?.name || FILLER_BY_ID[t.id]?.name || '',
      kind: entry ? 'useful' : 'filler',
      target: entry ? entry.target : null,
      channel: entry ? entry.channel : null,
      fromChildId: t.fromChildId || '',
      fromChildName: t.fromChildName || '',
      fromPrimaryId: t.fromPrimaryId || '',
      fromPrimaryName: t.fromPrimaryName || '',
      robbedAt: t.robbedAt
    }
    if (entry && entry.target !== 'child') {
      const effectText = traitSecondaryEffectTextOf(entry.id)
      active.push({ ...base, effectText, label: `${base.name}（${effectText}）` })
    } else if (entry) {
      displayOnly.push({ ...base, effectText: '', label: base.name, note: '仅子嗣可用，桂冈不生效' })
    } else {
      displayOnly.push({ ...base, effectText: '', label: base.name, note: '仅展示' })
    }
  }
  return { active, displayOnly }
}

/** 通道汇总值的展示文本：`+36.3%` / `+7.9pp` / `剑装备 ×1.2`；未知返回空串 */
export const traitChannelValueTextOf = channelEntry => {
  if (!channelEntry) return ''
  const entry = USEFUL_BY_ID[channelEntry.id]
  const value = Number(channelEntry.value) || 0
  if (channelEntry.unit === 'specialty' || entry?.unit === 'specialty') {
    const sp = entry?.specialty || {}
    return `${sp.key || ''}装备 +${Math.round((Number(sp.coef || 1) - 1) * 100)}%`
  }
  const sign = value < 0 ? '−' : '+'
  const unit = channelEntry.unit === 'pp' ? 'pp' : '%'
  return `${sign}${(Math.abs(value) * 100).toFixed(1)}${unit}`
}

/**
 * 战斗百分比通道 → 战斗属性字段合并（M4 第 2 批，2026-12-24）。
 * `base` = `combatAttributes` / `combatResistance` / `specialAttributes` 合并后的基础值；
 * `channels` = `gangTraitRawByChannel`（已按桂冈大境界套过软上限）。
 * 只对 `COMBAT_RATE_CHANNEL_MAP` 的 19 个键加算，其余键原样带过（返回新对象，不改入参）。
 */
export const mergeGangCombatRatesOf = (base = {}, channels = {}) => {
  const out = { ...(base || {}) }
  for (const [key, channel] of Object.entries(COMBAT_RATE_CHANNEL_MAP)) {
    const bonus = Number(channels?.[channel]?.value) || 0
    if (bonus) out[key] = (Number(out[key]) || 0) + bonus
  }
  return out
}
