// 【迅风鸦传书 · 鸦报】—— 第 3 档居中弹窗 + 可回看鸦报的统一出口（2026-12-23）
//
// 口径：
//   · 启用条件：迅风鸦巢舍已建 + 未筑基（筑基后 24× 时钟下「飞鹰门月」约 2 分钟，
//     继续弹会刷屏）；飞鹰阁上新另需飞鹰阁已解锁。
//   · 事件来源：`stores/modules/faction.js` 的 `advanceFactionReal`（自动月刷上新）
//     与 `settleBroker`（老九到货）、`stores/modules/salary.js` 的 `paySalaryUpTo`（月度俸禄簿）。
//   · 不暂停时钟、遮罩 / ESC 可关；弹窗队列与鸦报归档都留在模块闭包，不进存档。
//
// 这里不 import Vue / Pinia —— 保持 plugins 层能被 node 直接加载。

import { isAscendedLevelOf } from './realm.js'

/** 鸦报归档上限（2026-12-24 用户定案：10 封，含已读未读） */
export const RAVEN_ARCHIVE_LIMIT = 10
const listeners = new Set()
const archiveOpenListeners = new Set()
const readChangeListeners = new Set()
/** 鸦报归档（新到在前；刷新页面即清空，不进存档） */
let archive = []
/** 每封鸦书的单调 id，供逐封标已读 */
let nextLetterId = 1

/** 订阅鸦书事件；返回退订函数 */
export const onRavenLetter = fn => {
  if (typeof fn !== 'function') return () => {}
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 订阅「打开鸦书清单」请求（顶栏鸦书图标 / 建设蓝图鸦巢 共用）；返回退订函数 */
export const onRavenArchiveOpen = fn => {
  if (typeof fn !== 'function') return () => {}
  archiveOpenListeners.add(fn)
  return () => archiveOpenListeners.delete(fn)
}

/** 请求打开鸦书清单 */
export const openRavenArchiveModal = () => {
  for (const fn of [...archiveOpenListeners]) fn()
}

/** 鸦报列表（只读快照，含已读 / 未读） */
export const ravenArchive = () => archive.map(letter => ({ ...letter }))

/** 未读封数 = 归档中未读的封数（旧封被挤出归档时其未读状态一并消失） */
export const unreadRavenCount = () => archive.filter(letter => !letter.read).length

/** 订阅已读状态变化（顶栏红点 / 建设蓝图角标同步） */
export const onRavenReadChange = fn => {
  if (typeof fn !== 'function') return () => {}
  readChangeListeners.add(fn)
  return () => readChangeListeners.delete(fn)
}

/** 标已读：传 id 只标一封，不传则全标（兼容旧调用） */
export const markRavenRead = letterId => {
  let changed = false
  if (letterId == null) {
    for (const letter of archive) {
      if (!letter.read) {
        letter.read = true
        changed = true
      }
    }
  } else {
    const letter = archive.find(item => item.id === letterId)
    if (letter && !letter.read) {
      letter.read = true
      changed = true
    }
  }
  if (changed) {
    for (const fn of [...readChangeListeners]) fn()
  }
}

/** 测试 / 重置用 */
export const clearRavenLetterListeners = () => {
  listeners.clear()
  archiveOpenListeners.clear()
  readChangeListeners.clear()
  archive = []
  nextLetterId = 1
}

/**
 * 是否满足「迅风鸦传书」条件。
 * @param {object} o
 * @param {number} o.rookeryLevel 鸦巢舍等级（> 0 = 已建）
 * @param {number} o.level 主角内功层数
 * @param {boolean} o.vaultUnlocked 飞鹰阁是否已解锁（仅上新要求）
 */
export const shouldSendRavenLetterOf = ({
  rookeryLevel = 0,
  level = 1,
  vaultUnlocked = true
} = {}) => Number(rookeryLevel) > 0 && !!vaultUnlocked && !isAscendedLevelOf(level)

/** 补 / 退点数尾注 */
const gapTailOf = gap => {
  const g = Math.round(Number(gap) || 0)
  return g > 0 ? `，补 ${g} 点` : g < 0 ? `，退 ${-g} 点` : '，按预扣结清'
}

/**
 * 各类鸦书的文案与跳转。组件与断言共用这一条真源。
 * @returns {{ title: string, message: string, buttonText: string, subTab: string }}
 */
export const ravenLetterOf = (kind, payload = {}) => {
  if (kind === 'delivery') {
    const name = payload.name || ''
    return {
      title: '老九带货归来',
      message: `迅风鸦衔回老九的短笺：「${name}」已送到，就摆在飞鹰阁「老九带货」区等你收取（${Math.max(Math.round(Number(payload.price) || 0), 0)} 点${gapTailOf(payload.gap)}）。`,
      buttonText: '前往飞鹰阁',
      subTab: 'vault'
    }
  }
  if (kind === 'stipend') {
    const pts = Math.max(Math.round(Number(payload.points) || 0), 0)
    const withdraw = Math.max(Math.round(Number(payload.withdrawStone2) || 0), 0)
    const total = Math.max(Math.round(Number(payload.withdrawable) || 0), 0)
    const months = Math.max(Math.round(Number(payload.months) || 0), 1)
    const prefix = months > 1 ? `${months} 个月` : '本月'
    return {
      title: '月度俸禄簿',
      message: `迅风鸦送来${payload.rank || '门中'}的俸禄簿：「${prefix}俸禄已入账，贡献点 +${pts}，可提现 +${withdraw} 二阶（累计 ${total} 二阶）。」`,
      buttonText: '前往内政',
      subTab: 'affairs'
    }
  }
  return {
    title: '飞鹰阁上新',
    message:
      '迅风鸦落在窗台，竹筒里卷着老九的短笺：「飞鹰阁上新了。这月的货已摆齐，要什么，开单子，我按实惠价给你淘。」',
    buttonText: '前往飞鹰阁',
    subTab: 'vault'
  }
}

/** 发一封鸦书：弹窗队列消费 + 记入鸦报归档（新到在前，最多 10 封，初始未读） */
export const sendRavenLetter = (kind, payload = {}) => {
  const letter = {
    id: nextLetterId++,
    kind,
    at: Date.now(),
    read: false,
    ...ravenLetterOf(kind, payload)
  }
  archive = [letter, ...archive].slice(0, RAVEN_ARCHIVE_LIMIT)
  for (const fn of [...listeners]) fn(letter)
  return letter
}

// —— 兼容旧「飞鹰阁上新」命名（断言与旧调用入口）——
export const onVaultRestock = fn =>
  onRavenLetter(letter => {
    if (letter?.kind === 'restock') fn(letter)
  })

export const emitVaultRestock = () => sendRavenLetter('restock')

export const shouldNotifyVaultRestockOf = ({
  rookeryLevel = 0,
  level = 1,
  vaultUnlocked = false
} = {}) => shouldSendRavenLetterOf({ rookeryLevel, level, vaultUnlocked })

export const vaultRestockMessageOf = () => ravenLetterOf('restock').message
