// 【迅风鸦传书 · 鸦报】—— 第 3 档居中弹窗 + 鸦书邮箱（落盘）的总线 / 文案层
//
// 口径（2026-12-24 C 定案）：
//   · **鸦书邮箱落盘**：最近 10 封（含已读未读）存在 store 的 `raven.letters`，
//     真源在 `stores/modules/raven.js`（pushRavenLetter / markRavenLetterRead /
//     normalizeRavenOnLoad）。本文件只留纯函数、事件总线与「该不该发」判定，
//     不持有归档、不 import Vue / Pinia —— 保持 plugins 层能被 node 直接加载。
//   · 弹窗队列仍留在组件里（不进存档）；`notifyRavenLetter(letter, { silent: true })`
//     的静默信只进邮箱清单、亮角标，不弹第 3 档（筑基及以上到货走这条）。
//   · 弹窗一显示即由 `RavenLetterNotice.vue` 标已读（2026-12-25 玩家反馈：弹窗 + 邮箱未读
//     等于看两遍）；静默信未弹窗，仍保持未读直到玩家在邮箱里点开。
//   · 上新 / 月俸簿启用条件：迅风鸦巢舍已建 + 未筑基（筑基后 24× 时钟下「飞鹰门月」
//     约 2 分钟，继续弹会刷屏）；飞鹰阁上新另需飞鹰阁已解锁。
//   · 到货短笺（2026-12-24 扩）：迅风鸦巢舍已建即发（全境界）；筑基及以上静默入邮箱。
//     未建鸦巢仍走第 2 档红点横幅（`notice.js` 的 `kind: 'broker'`）。
//   · **飞鹰门传讯**（`kind: 'faction_story'`，2026-12-25 批次 22-B）：
//     剧情任务线四步（到境界可接取 → 去秘境打赢剧情 BOSS → 胜利解锁灵地）。
//     与上新 / 月俸簿不同：**只看鸦巢舍已建**（全境界都发、**都弹第 3 档**，筑基后照弹）；
//     未建鸦巢 = 不发、不弹、不红点（逻辑上不会卡死：留言不发也能接任务），
//     后建鸦巢补发一次（`faction.story.sent` 记已送达步，幂等）。
//     发放逻辑在 `stores/modules/raven.js` 的 `checkStoryRavenLetters`，
//     触发点 = 突破（`core.js`）/ 日结（`clock.js` day 钩子）/ 读档归一化（`persistence.js`）。
//   · 事件来源：`stores/modules/faction.js` 的 `advanceFactionReal`（自动月刷上新 /
//     `settleBroker` 老九到货）、`stores/modules/salary.js` 的 `paySalaryUpTo`（月度俸禄簿）、
//     `stores/modules/raven.js` 的 `checkStoryRavenLetters`（飞鹰门传讯）。
//   · 不暂停时钟、遮罩 / ESC 可关。

import { isAscendedLevelOf } from './realm.js'

/** 鸦书邮箱上限（2026-12-24 用户定案：10 封，含已读未读；落盘在同名 store 模块） */
export const RAVEN_ARCHIVE_LIMIT = 10
const listeners = new Set()
const archiveOpenListeners = new Set()
const readChangeListeners = new Set()

/** 订阅鸦书事件：`fn(letter, { silent })`；返回退订函数 */
export const onRavenLetter = fn => {
  if (typeof fn !== 'function') return () => {}
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 广播一封新鸦书（由 `stores/modules/raven.js` 的 pushRavenLetter 在写入邮箱后调用） */
export const notifyRavenLetter = (letter, meta = {}) => {
  for (const fn of [...listeners]) fn(letter, meta)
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

/** 订阅已读状态变化（顶栏红点 / 建设蓝图角标同步） */
export const onRavenReadChange = fn => {
  if (typeof fn !== 'function') return () => {}
  readChangeListeners.add(fn)
  return () => readChangeListeners.delete(fn)
}

/** 广播已读状态变化（由 `stores/modules/raven.js` 的 markRavenLetterRead 在改动后调用） */
export const notifyRavenReadChange = () => {
  for (const fn of [...readChangeListeners]) fn()
}

/** 测试 / 重置用：只清监听者（邮箱数据在 store state 里，由测试自行重置） */
export const clearRavenLetterListeners = () => {
  listeners.clear()
  archiveOpenListeners.clear()
  readChangeListeners.clear()
}

/**
 * 是否满足「迅风鸦传书」条件（上新 / 月俸簿）：鸦巢已建 + 飞鹰阁已解锁 + 未筑基。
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

/**
 * 老九到货短笺是否发鸦书（2026-12-24 C：全境界）。
 * 鸦巢已建即发；到货本身意味着飞鹰阁早已解锁、且玩家下过单。
 * 筑基及以上由调用方传 `{ silent: true }`（只进邮箱、不弹窗）。
 */
export const shouldSendDeliveryRavenLetterOf = ({ rookeryLevel = 0 } = {}) =>
  Number(rookeryLevel) > 0

/**
 * 「飞鹰门传讯」（剧情任务线）是否发鸦书（2026-12-25 批次 22-B 拍板）。
 * 只看迅风鸦巢舍已建 —— **全境界都发**（筑基后照发照弹，与上新 / 月俸簿的
 * `!isAscendedLevelOf` 不同）；未建鸦巢就不发（安静的惩罚，不卡任务）。
 */
export const shouldSendStoryRavenLetterOf = ({ rookeryLevel = 0 } = {}) =>
  Number(rookeryLevel) > 0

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
  if (kind === 'faction_story') {
    const name = payload.name || '门派差事'
    return {
      title: '飞鹰门传讯',
      message: `迅风鸦落在窗台，脚上绑着飞鹰门的火漆短笺：「『${name}』的差事已经挂在飞鹰门了，到境界便可接取。去秘境打赢守着灵地的妖物，那几处灵地就归你收回。」`,
      buttonText: '前往飞鹰门',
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

// —— 兼容旧「飞鹰阁上新」命名（断言与旧调用入口）——
export const onVaultRestock = fn =>
  onRavenLetter(letter => {
    if (letter?.kind === 'restock') fn(letter)
  })

export const shouldNotifyVaultRestockOf = ({
  rookeryLevel = 0,
  level = 1,
  vaultUnlocked = false
} = {}) => shouldSendRavenLetterOf({ rookeryLevel, level, vaultUnlocked })

export const vaultRestockMessageOf = () => ravenLetterOf('restock').message
