// 存档写盘的 Worker 传输层（2026-12-24 C 项）。
//
// 为什么需要它：一次落盘的同步开销里，**`JSON.stringify` 留在主线程**（下一步再切时间片），
// 而 `TextEncoder → AES-GCM → base64 → IndexedDB 写入` 这整段（真档 12MB 实测约 280ms，
// 手机 CPU 慢 3~4 倍）挪进 Worker。主线程只付序列化那一笔，且不再被 18MB base64 搬运占住。
//
// 协议（主 ↔ Worker，见 `plugins/saveWorker.js`）：
//   主 → Worker   `{ id, json }`                        明文 JSON 串（字符串拷贝，几 ms）
//   Worker → 主   `{ id, ok: true }`                    加密并写库已完成（IDB 事务提交后）
//   Worker → 主   `{ id, ok: false, stage, message }`   明确失败（encrypt = 加密出 null；write = 写库抛错）
//
// 失败分两类，**不能混**：
//   · Worker 明确回报 `ok: false` = 业务失败（加密失败 / 写库出错）—— 与主线程直接写同口径：
//     原样抛给调用方（标「存档失败」横幅、节流器下个窗口重试）。**不换主线程重试**（换也必然一样失败）。
//   · 传输层失败（Worker 构造失败 / `error` 事件 / `postMessage` 抛错）—— 本页 Worker 判死
//     （`broken`，以后永久走主线程），当次请求也在主线程补写一次，这次写盘不丢。
//
// ⚠ 主线程的 `spawnSaveWorker` 在 Node 断言里不会执行（`Worker` 不存在）；
//   断言通过注入假 `spawnWorker` 走完整协议。

/** 传输层失败标记（区别于业务失败：只有它会让本页判定 Worker 不可用并退回主线程） */
const transportError = (message, cause) => {
  const error = new Error(message)
  error.transport = true
  if (cause) error.cause = cause
  return error
}

/**
 * 浏览器里的真实 Worker 构造（`vite.config.js` 的 `worker.format: 'es'` 对应 module worker）。
 * @param {{ onMessage: (data: any) => void, onError: (message: string) => void }} handlers
 * @returns {{ post: (data: any) => void, terminate: () => void }}
 */
export const spawnSaveWorker = handlers => {
  const worker = new Worker(new URL('./saveWorker.js', import.meta.url), { type: 'module' })
  worker.onmessage = event => handlers.onMessage(event.data)
  worker.onerror = event => {
    // 不 preventDefault 的话浏览器还会把这条错误再往控制台抛一遍（已经由传输层接住了）
    event?.preventDefault?.()
    handlers.onError(event?.message || 'save worker error')
  }
  worker.onmessageerror = () => handlers.onError('save worker messageerror')
  return {
    post: data => worker.postMessage(data),
    terminate: () => worker.terminate()
  }
}

/**
 * @param {object} opts
 * @param {(handlers: { onMessage: Function, onError: Function }) => { post: Function, terminate: Function }} [opts.spawnWorker]
 * @param {(json: string) => Promise<void>} opts.writeMainThread 主线程兜底（加密 + 写库；失败要抛带 `stage` 的错）
 * @param {(message: string) => void} [opts.onFallback] Worker 判死时通知（诊断/断言用）
 */
export const createSaveTransport = ({
  spawnWorker = spawnSaveWorker,
  writeMainThread,
  onFallback = () => {}
} = {}) => {
  let worker = null
  /** 一旦传输层失败就永久为 true：本页后续写盘全部直接走主线程 */
  let broken = false
  let seq = 0
  /** id → { resolve, reject }（同时只有一份在飞，仍按 id 路由） */
  const pending = new Map()

  const failPending = message => {
    const error = transportError(message)
    for (const entry of pending.values()) entry.reject(error)
    pending.clear()
  }

  /** 判死当前 Worker：终止 + 拒掉在飞的请求 + 以后走主线程（幂等） */
  const breakDown = message => {
    if (broken) return
    broken = true
    const dead = worker
    worker = null
    if (dead) {
      try {
        dead.terminate()
      } catch {
        // 已经死掉的 Worker 再 terminate 可能抛，忽略
      }
    }
    failPending(message)
    onFallback(message)
  }

  const ensureWorker = () => {
    if (broken) return null
    if (worker) return worker
    try {
      worker = spawnWorker({
        onMessage: data => {
          const entry = pending.get(data?.id)
          if (!entry) return
          pending.delete(data.id)
          if (data.ok) {
            entry.resolve()
            return
          }
          const error = new Error(data.message || 'save worker failed')
          error.stage = data.stage || 'write'
          entry.reject(error)
        },
        onError: message => breakDown(String(message || 'save worker error'))
      })
    } catch (error) {
      // 构造失败（CSP / 环境没有 Worker）：直接判死，本次及以后都走主线程
      worker = null
      breakDown(`save worker unavailable: ${error?.message || error}`)
    }
    return worker
  }

  const writeViaWorker = (target, json) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      try {
        target.post({ id, json })
      } catch (error) {
        pending.delete(id)
        reject(transportError(`save worker post failed: ${error?.message || error}`, error))
      }
    })

  /**
   * 写一份明文 JSON：优先 Worker；Worker 不可用 / 传输失败时在主线程补写。
   * @returns {'worker' | 'main'} 实际由哪一侧写成（业务失败时抛出，无返回值）
   */
  const write = async json => {
    const target = ensureWorker()
    if (target) {
      try {
        await writeViaWorker(target, json)
        return 'worker'
      } catch (error) {
        // 业务失败（Worker 明确回报）原样抛；只有传输失败才退回主线程
        if (!error?.transport) throw error
        breakDown(error.message)
      }
    }
    await writeMainThread(json)
    return 'main'
  }

  return {
    write,
    /** 诊断用：Worker 当前可用（构造过且没判死） */
    isWorkerHealthy: () => !!worker && !broken,
    dispose() {
      if (worker) {
        try {
          worker.terminate()
        } catch {
          // noop
        }
      }
      worker = null
      if (!broken) {
        broken = true
        failPending('save transport disposed')
      }
    }
  }
}
