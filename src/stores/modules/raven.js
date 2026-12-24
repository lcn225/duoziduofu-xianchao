// 迅风鸦 · 鸦书邮箱（2026-12-24 C 定案）—— 存档内最近 10 封鸦书（含已读未读）。
//
// 口径：
//   · **真源在存档**：`raven.letters` 随 `persistSnapshot` 落盘，刷新 / 关页 / 离线归来仍在；
//     新到在前，最多 `RAVEN_ARCHIVE_LIMIT`（10）封；老档没有该字段时 deepMerge 保留默认空表。
//   · 每封字段：id（单调递增，只作清单 key）、kind、at（墙钟毫秒）、read、title、message、
//     buttonText、subTab（来自 `plugins/ravenPost.js` 的 `ravenLetterOf`）。
//   · 事件广播（弹窗队列 / 已读变化）走 `plugins/ravenPost.js` 的总线；
//     `pushRavenLetter` 的 `silent: true` = 只进邮箱、不弹第 3 档（筑基及以上到货用）。
//   · 模块内不 import usePlayerStore（避免循环依赖），跨模块走 `this.xxx`。
import {
  RAVEN_ARCHIVE_LIMIT,
  notifyRavenLetter,
  notifyRavenReadChange,
  ravenLetterOf
} from '../../plugins/ravenPost.js'

export const state = () => ({
  /** 鸦书邮箱（落盘）：新到在前，最多 10 封（含已读未读） */
  raven: {
    letters: []
  }
})

export const getters = {
  /** 邮箱清单（只读；按新到在前） */
  ravenLetters() {
    return Array.isArray(this.raven?.letters) ? this.raven.letters : []
  },
  /** 未读封数（顶栏红点 / 建设蓝图角标读它） */
  ravenUnreadCount() {
    return this.ravenLetters.filter(letter => !letter.read).length
  }
}

export const actions = {
  /**
   * 收一封鸦书：写入落盘邮箱（新到在前，超上限挤掉最旧一封）并广播。
   * @param {string} kind 'restock' | 'delivery' | 'stipend'
   * @param {object} payload 文案参数（见 `ravenLetterOf`）
   * @param {{ silent?: boolean }} opts silent = 只进邮箱清单、亮角标，不弹第 3 档
   */
  pushRavenLetter(kind, payload = {}, { silent = false } = {}) {
    if (!this.raven || !Array.isArray(this.raven.letters)) this.raven = { letters: [] }
    const current = this.raven.letters
    const maxId = current.reduce((max, item) => Math.max(max, Number(item?.id) || 0), 0)
    const letter = {
      id: maxId + 1,
      kind,
      at: Date.now(),
      read: false,
      ...ravenLetterOf(kind, payload)
    }
    this.raven.letters = [letter, ...current].slice(0, RAVEN_ARCHIVE_LIMIT)
    notifyRavenLetter(letter, { silent: !!silent })
    this.saveData()
    return letter
  },

  /**
   * 标已读：传 id 只标一封，不传则全标。返回是否有改动。
   * 有改动才广播已读变化并落盘。
   */
  markRavenLetterRead(letterId = null, { save = true } = {}) {
    const letters = this.ravenLetters
    let changed = false
    if (letterId == null) {
      for (const letter of letters) {
        if (!letter.read) {
          letter.read = true
          changed = true
        }
      }
    } else {
      const letter = letters.find(item => item.id === letterId)
      if (letter && !letter.read) {
        letter.read = true
        changed = true
      }
    }
    if (changed) {
      notifyRavenReadChange()
      if (save) this.saveData()
    }
    return changed
  },

  /**
   * 读档时的邮箱归一化（老档没有 `raven` 已是默认空表；这里收敛脏结构 / 非法条目）。
   * 幂等；返回是否有改动（有则由 `initializePlayer` 统一落盘）。
   */
  normalizeRavenOnLoad() {
    const raw = this.raven
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      this.raven = { letters: [] }
      return true
    }
    if (!Array.isArray(raw.letters)) {
      this.raven = { letters: [] }
      return true
    }
    let changed = false
    const seenIds = new Set()
    const letters = []
    for (const entry of raw.letters) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        changed = true
        continue
      }
      let id = Number(entry.id)
      if (!Number.isFinite(id) || id <= 0 || seenIds.has(id)) {
        id = seenIds.size ? Math.max(...seenIds) + 1 : 1
        changed = true
      }
      seenIds.add(id)
      const at = Number(entry.at)
      const letter = {
        id,
        kind: typeof entry.kind === 'string' ? entry.kind : 'restock',
        at: Number.isFinite(at) ? at : 0,
        read: !!entry.read,
        title: typeof entry.title === 'string' ? entry.title : '迅风鸦 · 鸦报',
        message: typeof entry.message === 'string' ? entry.message : '',
        buttonText: typeof entry.buttonText === 'string' ? entry.buttonText : '查看',
        subTab: typeof entry.subTab === 'string' ? entry.subTab : 'vault'
      }
      if (
        letter.id !== entry.id ||
        letter.kind !== entry.kind ||
        letter.at !== entry.at ||
        letter.read !== entry.read ||
        letter.title !== entry.title ||
        letter.message !== entry.message ||
        letter.buttonText !== entry.buttonText ||
        letter.subTab !== entry.subTab
      ) {
        changed = true
      }
      letters.push(letter)
    }
    const limited = letters.slice(0, RAVEN_ARCHIVE_LIMIT)
    if (limited.length !== raw.letters.length) changed = true
    if (changed) this.raven = { letters: limited }
    return changed
  }
}
