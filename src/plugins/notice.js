// 系统「叮」通知的纯事件总线（2026-10-19）
//
// 触发点：**有喜的当晚**（innerCourt.interactEvening 判定受孕成功后），
// 不是诞生时。诞生弹窗只负责起名/洗命，不再重复「叮」。
//
// 2026-10-30（B1）：同一条总线扩成**第 2 档横幅**的通用出口 ——
// 除「叮」（有喜）外，还接**聚合讣告**（子嗣 / 妻妾寿终）。
// 两者都是「已经发生、不需要玩家确认」的事：不弹窗、不暂停时钟。
//
// 这里不 import Vue/Pinia —— 保持 plugins 层可被 node 直接加载；
// 订阅方（DingNotice.vue）自己持有 reactive 状态，卸载时退订。

const listeners = new Set()

/** 订阅横幅事件；返回退订函数 */
export const onDing = fn => {
  if (typeof fn !== 'function') return () => {}
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * 第 2 档横幅的统一出口（讣告 / 陨落 / 叮 / 到货 / 资源不足）。
 *
 * `kind: 'obituary'` 不进总线，先过**合并窗口**（见 `OBITUARY_MERGE_MS`）；
 * 窗口内的后续讣告只累计人数与名单，窗口结束补一条「近期寿终」；
 * 其余 kind 原样广播。
 */
export const emitNotice = (payload = {}, { bypassMerge = false } = {}) => {
  if (!bypassMerge && payload?.kind === 'obituary') {
    emitObituary(payload)
    return
  }
  for (const fn of [...listeners]) fn(payload)
}

/** 仅测试用：立刻结算所有待合并的横幅（不等现实秒） */
export const flushPendingNotices = () => {
  if (dingTimer) {
    clearTimeout(dingTimer)
    dingTimer = null
  }
  flushBufferedDing()
  if (obTimer) {
    clearTimeout(obTimer)
    obTimer = null
  }
  flushBufferedObituary()
}

/**
 * 「叮」的合并窗口（真实毫秒）。
 *
 * 练气期 1 游戏天 = 96 现实秒，有喜本来就很稀疏；**筑基后 24× / 金丹 168×**
 * 一天只有 4 / 0.57 现实秒，自动留宿几乎天天有人有喜 —— 如果每次受孕都弹一条，
 * 金丹下约每秒一条，屏幕会被横幅糊死（2026-11-08 用户拍板「合并弹」）。
 *
 * 2026-12-24 金丹点检：8 秒窗口在金丹下仍约每 8 秒一条、6 秒横幅刚收起又来，
 * 与讣告轮流占屏；与讣告同口径拉长到 **20 现实秒**（《模块二》§13.4）。
 *
 * 口径：**窗口内第一条立刻弹**（不延迟首条），窗口内的后续有喜累计起来，
 * 窗口结束时补一条「子嗣加 N」。
 */
export const DING_MERGE_MS = 20000

/** 当前窗口起点（0 = 无窗口，下一条立刻弹） */
let dingWindowStart = 0
/** 窗口内待合并的 payload */
let dingBuffered = null
/** 窗口结束的补发定时器 */
let dingTimer = null

const flushBufferedDing = () => {
  dingTimer = null
  dingWindowStart = 0
  const buffered = dingBuffered
  dingBuffered = null
  if (buffered) emitNotice({ kind: 'ding', ...buffered })
}

/**
 * 触发一次「叮」（有喜）。payload = { at, count, names }
 *
 * 合并见 `DING_MERGE_MS`：同一条总线上，后到的 payload 只累加 `count`，
 * `names` 取最新一份（它本来就是「当前孕育中侍妾名单」，不是增量名单）。
 */
export const emitDing = (payload = {}) => {
  const now = Date.now()
  const incoming = payload || {}
  const incomingCount = Math.max(1, Math.floor(Number(incoming.count) || 1))

  // 新窗口：第一条立刻弹，用户不会等 20 秒才看到「叮」
  if (!dingWindowStart || now - dingWindowStart >= DING_MERGE_MS) {
    if (dingTimer) clearTimeout(dingTimer)
    dingTimer = null
    dingBuffered = null
    dingWindowStart = now
    emitNotice({ kind: 'ding', ...incoming })
    return
  }

  // 窗口内：累计，窗口结束时补一条汇总
  const merged = dingBuffered || { at: incoming.at, count: 0, names: [] }
  merged.count += incomingCount
  if (Array.isArray(incoming.names) && incoming.names.length) merged.names = incoming.names
  if (incoming.at != null) merged.at = incoming.at
  dingBuffered = merged
  if (!dingTimer) {
    dingTimer = setTimeout(flushBufferedDing, DING_MERGE_MS - (now - dingWindowStart))
    // node（断言脚本）里不要因此挂住事件循环
    if (typeof dingTimer?.unref === 'function') dingTimer.unref()
  }
}

/** 测试/重置用：清空所有订阅，并丢弃未发放的合并窗口（叮 + 讣告） */
export const clearDingListeners = () => {
  listeners.clear()
  if (dingTimer) clearTimeout(dingTimer)
  dingTimer = null
  dingBuffered = null
  dingWindowStart = 0
  if (obTimer) clearTimeout(obTimer)
  obTimer = null
  obBuffered = null
  obWindowStart = 0
}

/**
 * 「叮」的三行文案。
 *
 *   count = 1 → 「子嗣加一」
 *   count > 1 → 「子嗣加 N」
 *   names     → 当前孕育中的侍妾名单，每人一个（1）
 */
export const formatDingText = ({ names = [], count = 1 } = {}) => {
  const n = Math.max(1, Math.floor(Number(count) || 1))
  const list = Array.isArray(names) ? names.filter(Boolean) : []
  return {
    title: '叮！',
    message: `宿主您好，系统显示您子嗣加${n === 1 ? '一' : n}，请注意查看`,
    rollCall: `孕育中子嗣：${list.length ? list.map(name => `${name}（1）`).join('，') : '暂无'}！`
  }
}

/**
 * 姓名点名：**前 3 个列名字，超出写「等 N 人」**（《模块二》§15.5.2）。
 * N 是这一组的总人数，不是剩下的数量。
 */
export const rollCallOf = (names = []) => {
  const list = (names || []).filter(Boolean)
  if (!list.length) return ''
  const head = list.slice(0, 3).join(' · ')
  return list.length > 3 ? `${head} 等 ${list.length} 人` : head
}

/**
 * 聚合讣告的合并窗口（真实毫秒；2026-12-24）。
 *
 * 金丹周引擎每 4 现实秒结一周（7 游戏天），讣告原来**没有合并**：每 4 秒
 * 一条新横幅打断上一条 6 秒的展示计时，横幅几乎常驻、每 4 秒整块重绘。
 * 与「叮」同口径：窗口内第一条立刻弹，之后只累计人数与名单，
 * 窗口结束补一条「近期寿终」（`merged: true`）。
 */
export const OBITUARY_MERGE_MS = 20000

/** 窗口起点（0 = 无窗口） */
let obWindowStart = 0
/** 窗口内待合并的 payload：{ kind, wives, offspring, spanDays, merged: true } */
let obBuffered = null
let obTimer = null

const flushBufferedObituary = () => {
  obTimer = null
  obWindowStart = 0
  const buffered = obBuffered
  obBuffered = null
  if (buffered) emitNotice(buffered, { bypassMerge: true })
}

const emitObituary = payload => {
  const now = Date.now()
  const wives = Array.isArray(payload.wives) ? payload.wives.filter(Boolean) : []
  const offspring = Array.isArray(payload.offspring) ? payload.offspring.filter(Boolean) : []
  const spanDays = Math.max(Math.floor(Number(payload.spanDays) || 1), 1)

  // 新窗口：第一条立刻弹
  if (!obWindowStart || now - obWindowStart >= OBITUARY_MERGE_MS) {
    if (obTimer) clearTimeout(obTimer)
    obTimer = null
    obBuffered = null
    obWindowStart = now
    emitNotice({ ...payload, kind: 'obituary', wives, offspring, spanDays }, { bypassMerge: true })
    obTimer = setTimeout(flushBufferedObituary, OBITUARY_MERGE_MS)
    if (typeof obTimer?.unref === 'function') obTimer.unref()
    return
  }

  // 窗口内：累计人数与名单，窗口结束时补一条
  const merged = obBuffered || { kind: 'obituary', wives: [], offspring: [], spanDays: 0, merged: true }
  merged.wives.push(...wives)
  merged.offspring.push(...offspring)
  merged.spanDays += spanDays
  obBuffered = merged
}

/**
 * 聚合讣告（第 2 档横幅，不暂停时钟）。
 *
 * ```
 * 今日寿终 · 妻妾 2 人、子嗣 3 人        ← 练气 / 筑基：按日结算
 * 本周寿终 · 妻妾 2 人、子嗣 3 人        ← 金丹周引擎（spanDays = 7）
 * 近期寿终 · 妻妾 2 人、子嗣 3 人        ← 合并窗口攒了多条（merged）
 * ```
 *
 * @param {{wives?: string[], offspring?: string[], offline?: boolean,
 *          spanDays?: number, merged?: boolean}} payload
 *        `offline` = 离线报告用（前置「离线期间」），在线横幅不传；
 *        `spanDays` = 本次结算覆盖的游戏天数（日结 1 / 周引擎 7）；
 *        `merged` = 合并窗口攒了多条（标题写「近期」，不再按单日起算）。
 */
export const formatObituaryText = ({
  wives = [],
  offspring = [],
  offline = false,
  spanDays = 1,
  merged = false
} = {}) => {
  const w = (wives || []).filter(Boolean)
  const c = (offspring || []).filter(Boolean)
  if (!w.length && !c.length) return { title: '', message: '', rollCall: '' }
  const parts = []
  if (w.length) parts.push(`妻妾 ${w.length} 人`)
  if (c.length) parts.push(`子嗣 ${c.length} 人`)
  const prefix = offline
    ? '离线期间 · '
    : merged
      ? '近期'
      : Math.max(Number(spanDays) || 1, 1) >= 7
        ? '本周'
        : '今日'
  return {
    title: `${prefix}寿终 · ${parts.join('、')}`,
    message: rollCallOf(w),
    rollCall: rollCallOf(c)
  }
}

/**
 * 战斗陨落横幅（第 2 档；《模块二》§15.5.3）。
 *
 * ```
 * 陨落 · 2 人
 * 桂某某（练气三层）、某某（凡人）
 * 返还：修为 +120
 * ```
 *
 * 同一结算周期内合并成一条；跨周期各出一条，不堆叠。
 * 词条 v2（2026-12-23）：陨落不再返还词条，`traits` 只在 >0 时才附加（兼容老调用方）。
 */
export const formatFallText = ({ deaths = [], cultivation = 0, traits = 0 } = {}) => {
  const list = (deaths || []).filter(Boolean)
  if (!list.length) return { title: '', message: '', rollCall: '' }
  const gained = Math.max(Math.round(Number(cultivation) || 0), 0)
  const traitCount = Math.max(Math.floor(Number(traits) || 0), 0)
  return {
    title: `陨落 · ${list.length} 人`,
    message: list.map(d => `${d.name}（${d.realm || '凡人'}）`).join('、'),
    rollCall: traitCount > 0 ? `返还：修为 +${gained} · 词条 ${traitCount} 条` : `返还：修为 +${gained}`
  }
}

/**
 * 老九带货到货（第 2 档横幅，2026-11-10）。
 *
 * 到货**不直接进背包**，先摆在飞鹰阁「老九带货」区等玩家收取
 * （`settleBroker` → `vault.delivery` → `claimBrokerDelivery`）。
 * 这条横幅的作用 = 玩家多半不在飞鹰阁页，只有流水一行会错过到货。
 *
 * 离线不弹（`settleBroker({ silent: true })`），进离线日志。
 *
 * ```
 * 老九带货归来
 * 「青玉符」已在飞鹰阁等你收取 · 694 点（补 194 点）
 * 去飞鹰阁「老九带货」点「收货」
 * ```
 */
export const formatBrokerText = ({ name = '', price = 0, gap = 0 } = {}) => {
  if (!name) return { title: '', message: '', rollCall: '' }
  const p = Math.max(Math.round(Number(price) || 0), 0)
  const g = Math.round(Number(gap) || 0)
  const tail = g > 0 ? `补 ${g} 点` : g < 0 ? `退 ${-g} 点` : '按预扣结清'
  return {
    title: '老九带货归来',
    message: `「${name}」已在飞鹰阁等你收取 · ${p} 点（${tail}）`,
    rollCall: '去飞鹰阁「老九带货」点「收货」'
  }
}

/**
 * 资源不足引导（第 2 档横幅，2026-11-22 S2）。
 *
 * 玩家点「消耗资源」的按钮却不够时，除了原来的 `message.error` 之外再补一条横幅：
 * 横幅负责回答「那我该去哪」，短提示负责说清差多少。**不加第 5 档** ——
 * 它就是第 2 档横幅，只是多带一组跳转按钮。
 *
 * `resource` 决定文案与跳转；未知值按灵石处理（宁可给一条通用引导，也别静默）。
 */
export const RESOURCE_GUIDE = {
  spiritual: {
    title: '灵石不足',
    rollCall: '可先在【乡间建设】经营、征收赚灵石，或去【探索】获取、【飞鹰门】做任务换取',
    actions: [
      { label: '去乡间建设', to: '/estate' },
      { label: '去探索', to: '/exploration' }
    ]
  },
  secular: {
    title: '大子不足',
    rollCall: '大子不产自探索与飞鹰门：可让子嗣在【内宅】当庄头挣大子，或去【乡间建设】经营赚灵石、再到【郑家宝阁】兑换',
    actions: [
      { label: '去乡间建设', to: '/estate' },
      { label: '去宝阁', to: '/shop' }
    ]
  },
  contribution: {
    title: '贡献点不足',
    rollCall: '先回【飞鹰门】做任务攒贡献点',
    actions: [{ label: '去飞鹰门', to: '/faction' }]
  },
  material: {
    title: '材料不足',
    rollCall:
      '先看【乡间建设】封地仓能否按阶取回，再试坊市【兑换】同阶三换二（3 件换 2 件，只认五系），仍缺再去【探索】五系偏置地图或【秘境】对应难度段',
    actions: [
      { label: '去乡间建设', to: '/estate' },
      { label: '去坊市', to: '/shop' },
      { label: '去探索', to: '/exploration' }
    ]
  },
  stone: {
    title: '强化石不足',
    rollCall: '可前往【秘境】或【探索】获取',
    actions: [
      { label: '去秘境', to: '/dungeon' },
      { label: '去探索', to: '/exploration' }
    ]
  },
  charm: {
    title: '洗命符不足',
    rollCall: '可前往【秘境】或【探索】获取',
    actions: [
      { label: '去秘境', to: '/dungeon' },
      { label: '去探索', to: '/exploration' }
    ]
  }
}

/**
 * 同一种资源 **8 现实秒**内只弹一次 —— 玩家连点买不起的按钮时，
 * `message.error` 每条都在（那是点击反馈），横幅只留一条，别把屏幕刷满。
 */
export const SHORTAGE_MERGE_MS = 8000
let lastShortage = { resource: '', at: 0 }

/** 重置合并窗口（断言 / 测试用） */
export const resetShortageWindow = () => {
  lastShortage = { resource: '', at: 0 }
}

/** 发出一条资源不足横幅；同资源 8 秒内重复的直接丢弃 */
export const emitResourceShortage = (payload = {}) => {
  const resource = RESOURCE_GUIDE[payload.resource] ? payload.resource : 'spiritual'
  const now = Date.now()
  if (lastShortage.resource === resource && now - lastShortage.at < SHORTAGE_MERGE_MS) return
  lastShortage = { resource, at: now }
  emitNotice({ kind: 'resource', ...payload, resource })
}

/**
 * #38 材料横幅细化（2026-12-23）：按「缺什么」给对应去处，不再一句「去探索或秘境」。
 *
 * 四维口径 `(品类, 阶, 五系, 所在仓)`；应答优先级 = 封地仓按阶取回 → 坊市三换二 →
 * 对应艺的替代配方（页面内已有）→ 能定向产出的地点（五系偏置探索图 / 秘境段）。
 * 入参全是普通字段（本文件不 import 业务模块，调用方从诊断结果里自行摘取）：
 *   scene: 'exchange' 兑换凑不齐 | 'collect' 飞鹰门交物品 | 'bath' 药浴 / 炼体缺料
 *   category: '灵材' | '灵植' | '灵器'
 *   tier / tierMin / tierMax: 阶位
 *   elements: 缺的五系名数组（bath）
 *   （旧字段 have / need 已不再拼进文案：现有与差额由调用方自己的 detail / 卡片首行给出）
 * 返回 null = 没有可用的场景信息，调用方退回 `RESOURCE_GUIDE.material` 通用一句。
 */
const MATERIAL_ACTION = {
  estate: { label: '去乡间建设', to: '/estate' },
  explore: { label: '去探索', to: '/exploration' },
  dungeon: { label: '去秘境', to: '/dungeon' },
  shop: { label: '去坊市', to: '/shop' },
  arts: { label: '去百艺', to: '/arts' }
}

const tierRangeTextOf = ({ tier, tierMin, tierMax } = {}) => {
  if (Number(tier) > 0) return `${Number(tier)} 阶`
  const min = Number(tierMin) || 0
  const max = Number(tierMax) || 0
  if (min && max && min !== max) return `${min}~${max} 阶`
  if (min || max) return `${min || max} 阶`
  return ''
}

export const materialGuideOf = (ctx = {}) => {
  const scene = ctx?.scene || ''
  const category = ctx?.category || ''
  const tierText = tierRangeTextOf(ctx)

  if (scene === 'exchange') {
    return {
      title: tierText ? `材料不足 · ${tierText}兑换` : '材料不足 · 兑换',
      rollCall:
        '三换二只收同阶五系（3 件换 2 件），跨阶换不了，器系与灵木也不收；可先到【乡间建设】的封地仓按阶取回灵植，再去【探索】五系偏置地图或【秘境】对应难度段补料',
      actions: [MATERIAL_ACTION.estate, MATERIAL_ACTION.explore, MATERIAL_ACTION.dungeon]
    }
  }

  if (scene === 'collect') {
    if (category === '灵器') {
      return {
        title: `材料不足 · 灵器${tierText ? ` ${tierText}` : ''}`,
        rollCall:
          '灵器由【百艺】炼制，三换二与探索偏置都产不出；可看百艺里能做的配方，或到【飞鹰阁】买现成灵器',
        actions: [MATERIAL_ACTION.arts]
      }
    }
    // 现有 / 差额件数由调用方自己的文案给出（横幅 detail、任务卡首行），这里只答「去哪补」
    return {
      title: `材料不足 · ${category || '材料'}${tierText ? ` ${tierText}` : ''}`,
      rollCall: [
        `同阶三换二只换五系、不指定品类（${category || '灵材'}或灵植随机），封地仓可把灵植取回背包`,
        `去【探索】五系偏置地图或【秘境】对应难度段可补${category || '灵材'}`
      ].join('；'),
      actions: [MATERIAL_ACTION.estate, MATERIAL_ACTION.explore, MATERIAL_ACTION.dungeon]
    }
  }

  if (scene === 'bath') {
    const els = (Array.isArray(ctx?.elements) ? ctx.elements : []).filter(Boolean)
    return {
      title: els.length ? `材料不足 · 药浴缺${els.join('、')}系` : '材料不足 · 药浴',
      rollCall:
        '五系药力要同时过线：到坊市【兑换】按同阶三换二补缺的系（3 件换 2 件），封地仓的灵植取回背包即可投池；器系 14 件不投药浴、也不能换，别留着当料',
      actions: [MATERIAL_ACTION.shop, MATERIAL_ACTION.estate, MATERIAL_ACTION.explore]
    }
  }

  return null
}

/**
 * 资源不足横幅文案。
 * `detail` = 调用方原有的「需要 X，当前 Y」；没给就退回通用一句。
 * `material` = 材料不足场景的四维上下文（见 `materialGuideOf`），只对 `resource: 'material'` 生效。
 */
export const formatResourceText = ({
  resource = 'spiritual',
  detail = '',
  material = null
} = {}) => {
  const contextual = resource === 'material' && material ? materialGuideOf(material) : null
  const guide = contextual || RESOURCE_GUIDE[resource] || RESOURCE_GUIDE.spiritual
  return {
    title: guide.title,
    message: detail || '这次消耗没有成功',
    rollCall: guide.rollCall,
    actions: guide.actions
  }
}

/**
 * 成就达成横幅（第 2 档横幅，不暂停时钟；2026-12-26 #55 起）。
 *
 * 单条：`成就达成 · 名称` + 描述；一次解锁多条合并成一条（`成就达成 · N 项` + 名称列表），
 * 不逐条刷屏。本文件不 import 业务模块，payload 只要 `{ items: [{ name, description }] }`。
 */
export const formatAchievementText = (payload = {}) => {
  const rows = (Array.isArray(payload?.items) ? payload.items : [])
    .filter(item => item?.name)
    .map(item => ({ name: String(item.name), description: String(item.description || '') }))
  const list = rows.length ? rows : payload?.name ? [{ name: String(payload.name), description: String(payload.description || '') }] : []
  if (!list.length) return { title: '', message: '', rollCall: '' }
  if (list.length === 1) {
    return { title: `成就达成 · ${list[0].name}`, message: list[0].description, rollCall: '' }
  }
  return {
    title: `成就达成 · ${list.length} 项`,
    message: list.map(item => item.name).join('、'),
    rollCall: ''
  }
}

/** 统一入口：调用方给 payload，UI 拿到 { title, message, rollCall, actions? } */
export const formatNoticeText = (payload = {}) => {
  if (payload.kind === 'obituary') return formatObituaryText(payload)
  if (payload.kind === 'fall') return formatFallText(payload)
  if (payload.kind === 'broker') return formatBrokerText(payload)
  if (payload.kind === 'resource') return formatResourceText(payload)
  if (payload.kind === 'achievement') return formatAchievementText(payload)
  return formatDingText(payload)
}
