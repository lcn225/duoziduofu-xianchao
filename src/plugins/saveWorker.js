// 存档写盘 Worker（2026-12-24 C 项）—— 只干一件事：
// 收主线程发来的**明文 JSON 串**，在这里做完 `TextEncoder → AES-GCM → 二进制密文 → IndexedDB` 再回 ack。
// 密文直接以 `Uint8Array`（iv + 密文与 tag）存库，不再转 base64 文本（32MB vs 43MB）。
//
// 主线程只剩 `JSON.stringify`（真档 12MB 桌面约 200ms），落盘其余开销全在这个 Worker 里。
// 协议与失败分类见 `plugins/saveTransport.js` 文件头。
//
// ⚠ 序列化仍在主线程：`structuredClone` 12MB 状态比 `JSON.stringify` 更慢（Node 实测 686ms vs 204ms），
//   所以不把 state 对象丢进 Worker，只传已序列化好的串（字符串拷贝几 ms）。
// ⚠ **不回传密文**：32MB 的二进制密文拷回主线程再写库等于白搬。Worker 有自己的 IndexedDB 连接，
//   写完后主线程用 `GameDB.invalidate('playerData')` 作废缓存（见 `persistence.persistSnapshot`）。
// ⚠ 单队列串行：`onmessage` 回调是 async，不串起来两次写入的事务可能交错
//   （节流器本来就保证同时只有一份在飞，这里再兜一层）。
import { encryptCipher } from './crypto'
import { GameDB } from '../stores/db'

let chain = Promise.resolve()

const handle = async data => {
  const { id, json } = data || {}
  let cipher = null
  try {
    // 二进制密文（WebCrypto 通路）或老格式字符串（无 WebCrypto 回退）
    cipher = await encryptCipher(json)
  } catch {
    cipher = null
  }
  if (!cipher) {
    self.postMessage({ id, ok: false, stage: 'encrypt', message: 'encrypt failed' })
    return
  }
  try {
    // 以 IndexedDB **事务提交**为 ack（`GameDB.setData` 已按事务完成 resolve）
    await GameDB.setData('playerData', cipher)
    self.postMessage({ id, ok: true })
  } catch (error) {
    self.postMessage({ id, ok: false, stage: 'write', message: error?.message || 'IndexedDB write failed' })
  }
}

self.onmessage = event => {
  const data = event.data
  chain = chain.then(() => handle(data)).catch(() => {})
}
