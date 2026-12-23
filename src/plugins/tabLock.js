// 多标签页存档锁（L04，2026-12-08）—— 纯逻辑，通道 / 定时器都靠注入，Node 里可测。
//
// **要解决的问题**：存档是「整档覆盖写」。两个标签页各跑各的时钟、各自 15 秒落盘，
// 后写的把先写的盖掉 —— 玩家丢进度，而且看不出是哪一页的错。只靠 README 写
// 「请只开一个标签页」不算修复（清单 A4）。
//
// **模型 = BroadcastChannel 租约**：
//   · 新页面开机先 `probe`；已在跑的主页面回 `alive` ⇒ 本页 blocked：
//     **不读档、不跑时钟、不写盘**，只弹「在本页继续（接管）/ 关闭本页」。
//   · 没人应答 ⇒ 广播 `claim` 并等 150ms 收对手；id 字典序小者留任 primary、
//     大者退回 blocked —— 两个页面同时开机时的确定性平手规则。
//   · blocked 页用户点「在本页继续」⇒ 广播 `takeover`；主页面先停时钟、
//     兜底 `flushSave()`，再把写盘锁死、回 `frozen`；请求方收到 ack 后刷新页面重新读档。
//   · `canWrite()` 只有 primary（含被接管时的最后一次兜底落盘）为真：blocked 页没读档、
//     冻结页内存是弃子，两者的 `persistSnapshot` / 关页兜底 `force` 一律写不进去，
//     绝不能用默认新档盖掉主页面的真档。冻结页也不再回 probe / claim，不参与后续接管。
//   · 没有 BroadcastChannel（很老的浏览器）⇒ 不加锁、直接当 primary，
//     退化成 L04 之前的单页行为，绝不能让游戏起不来。
//
// ⚠ 接管超时 2.5 秒是给「主页面 flush 一份 10MB 档」留的（实测加密写盘约 0.9 秒）。
//   超时也照样刷新，宁可少最后 15 秒进度，也不能卡死在选择页。
export const TAB_LOCK_CHANNEL = 'duoziduofu-tab-lock'
export const TAB_PROBE_TIMEOUT_MS = 300
export const TAB_CLAIM_SETTLE_MS = 150
export const TAB_TAKEOVER_TIMEOUT_MS = 2500

const defaultChannelFactory = () =>
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(TAB_LOCK_CHANNEL)

let idSeq = 0
const defaultRandomId = () =>
  `${Date.now().toString(36)}-${(++idSeq).toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/**
 * @param channelFactory () => BroadcastChannel | null —— 只给断言注入假总线
 * @param setTimer / clearTimer / randomId 同样只给断言用
 */
export const createTabLock = ({
  channelFactory = defaultChannelFactory,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id),
  randomId = defaultRandomId
} = {}) => {
  const selfId = randomId()
  let channel = null
  let role = 'idle' // idle | probing | settling | primary | blocked | frozen
  let frozen = false
  let freezing = false
  // 写盘许可独立于 role：主页面 pagehide 时 `saveOnHide` 先发起异步加密写盘，
  // `dispose()` 随后才把 role 置 idle；若直接拿 role === 'primary' 当门，
  // 主页面自己的关页兜底落盘会被拦掉。接管冻结流程中也要保持可写，
  // 直到 frozenHandler（停时钟 + flushSave）跑完才彻底锁死。
  let writable = false
  let blockerId = null
  let probeWaiter = null
  let probeTimer = null
  let settleTimer = null
  let claimIds = new Set()
  let takeoverWaiter = null
  let takeoverTimer = null
  let frozenHandler = null

  const send = message => {
    if (!channel) return
    try {
      channel.postMessage({ ...message, from: selfId })
    } catch {
      // 通道被关掉（unmount / 浏览器回收）—— 静默，锁自然失效，不能影响游戏
    }
  }

  const clearProbeTimer = () => {
    if (probeTimer !== null) {
      clearTimer(probeTimer)
      probeTimer = null
    }
  }
  const clearSettleTimer = () => {
    if (settleTimer !== null) {
      clearTimer(settleTimer)
      settleTimer = null
    }
  }
  const clearTakeoverTimer = () => {
    if (takeoverTimer !== null) {
      clearTimer(takeoverTimer)
      takeoverTimer = null
    }
  }

  const resolveProbe = result => {
    const waiter = probeWaiter
    probeWaiter = null
    waiter?.resolve(result)
  }

  const settleBlocked = blocker => {
    if (role === 'blocked') return
    clearProbeTimer()
    clearSettleTimer()
    role = 'blocked'
    blockerId = blocker || null
    resolveProbe('blocked')
  }

  /**
   * 别人抢走了这个页面：
   * 先在 `frozen` 仍是 false 时让调用方「停时钟 + 兜底落盘」（flushSave 必须写得进去），
   * 落完再置 frozen 把写盘彻底锁死，最后回 ack。回 ack 之前不能锁死，否则 flush 写不出去。
   */
  const freezeForTakeover = async takerId => {
    if (frozen || freezing) return
    if (role !== 'primary' && role !== 'probing' && role !== 'settling') return
    const wasPrimary = role === 'primary'
    freezing = true
    clearProbeTimer()
    clearSettleTimer()
    const waiter = probeWaiter
    probeWaiter = null
    role = 'frozen'
    // 还没读档的页面没有可丢的东西，直接冻住；跑起来的页面先停时钟并落一份兜底档
    if (wasPrimary && frozenHandler) {
      try {
        await frozenHandler()
      } catch {
        // 落盘失败也要继续冻结：宁可丢最后一小段，也不能让两页继续对写
      }
    }
    frozen = true
    writable = false
    freezing = false
    waiter?.resolve('blocked')
    send({ type: 'frozen', to: takerId })
  }

  const handleMessage = (data) => {
    if (!data || typeof data !== 'object' || data.from === selfId) return
    switch (data.type) {
      case 'probe':
        if (role === 'primary') send({ type: 'alive', to: data.from })
        break
      case 'alive':
        if (data.to && data.to !== selfId) break
        if (role === 'probing' || role === 'settling') settleBlocked(data.from)
        break
      case 'claim':
        // probing 阶段也要记：对手可能比本页早几毫秒进入 settling，
        // 等本页的 probe 超时再比，双方看到的竞争者才是对称的
        if (role === 'probing' || role === 'settling') claimIds.add(data.from)
        else if (role === 'primary') send({ type: 'alive', to: data.from })
        break
      case 'takeover':
        void freezeForTakeover(data.from)
        break
      case 'frozen':
        if (data.to === selfId) finishTakeover()
        break
      default:
        break
    }
  }

  const ensureChannel = () => {
    if (channel) return true
    try {
      channel = channelFactory()
    } catch {
      channel = null
    }
    if (!channel) return false
    channel.onmessage = event => handleMessage(event?.data)
    return true
  }

  /**
   * 开机抢锁。返回 'primary'（本页继续）或 'blocked'（另一页在跑，本页不许初始化）。
   * 不支持的浏览器直接 'primary'。
   */
  const acquire = () => {
    if (!ensureChannel()) {
      role = 'primary'
      writable = true
      return Promise.resolve('primary')
    }
    if (role === 'primary') return Promise.resolve('primary')
    if (role === 'blocked') return Promise.resolve('blocked')
    role = 'probing'
    writable = false
    claimIds = new Set()
    return new Promise(resolve => {
      probeWaiter = { resolve }
      send({ type: 'probe' })
      probeTimer = setTimer(() => {
        probeTimer = null
        if (role !== 'probing') return
        // 没人应答：先广播自己的声明，再留 150ms 收同时开机的对手
        role = 'settling'
        send({ type: 'claim' })
        settleTimer = setTimer(() => {
          settleTimer = null
          if (role !== 'settling') return
          const rivals = [...claimIds].sort()
          const winner = rivals.find(id => id < selfId)
          if (winner) settleBlocked(winner)
          else {
            role = 'primary'
            writable = true
            resolveProbe('primary')
          }
        }, TAB_CLAIM_SETTLE_MS)
      }, TAB_PROBE_TIMEOUT_MS)
    })
  }

  /**
   * blocked / frozen 页请求接管。收到对方 `frozen` ack 就 resolve；超时也 resolve
   *（对方可能已经关页），调用方随后刷新页面重新抢锁。
   */
  const finishTakeover = () => {
    clearTakeoverTimer()
    const done = takeoverWaiter
    takeoverWaiter = null
    done?.()
  }

  const requestTakeover = () => {
    if (!ensureChannel()) return Promise.resolve()
    return new Promise(resolve => {
      clearTakeoverTimer()
      takeoverWaiter = resolve
      takeoverTimer = setTimer(finishTakeover, TAB_TAKEOVER_TIMEOUT_MS)
      send({ type: 'takeover' })
    })
  }

  /** 注册冻结回调：App 用它停时钟 + flushSave（可以返回 Promise） */
  const setFrozenHandler = handler => {
    frozenHandler = handler
  }

  /** 页面卸载：关通道即可（没有存活页面 = 下次 probe 没人应答） */
  const dispose = () => {
    clearProbeTimer()
    clearSettleTimer()
    clearTakeoverTimer()
    if (channel) {
      try {
        channel.close()
      } catch {
        // 忽略
      }
      channel = null
    }
    role = 'idle'
  }

  return {
    acquire,
    requestTakeover,
    setFrozenHandler,
    dispose,
    isFrozen: () => frozen,
    /**
     * 本页是否允许落盘：只有抢到锁的 primary（含关页放锁后、接管兜底落盘期间）为 true。
     * blocked 页从没读档，内存是出厂默认 state，必须禁写 —— 否则它关页 / 切后台时
     * 的 force 兜底会把主页面的真档盖成新档（2026-12-23 修）。
     */
    canWrite: () => writable,
    /** 仅供断言：看状态机走到哪一步 */
    getRole: () => role,
    /** 仅供断言：谁占着锁 */
    getBlockerId: () => blockerId,
    getId: () => selfId
  }
}

/** 全应用单例：persistence 用它判断「本页是否已被冻结，禁止写盘」 */
export const tabLock = createTabLock()
export const isTabFrozen = () => tabLock.isFrozen()
