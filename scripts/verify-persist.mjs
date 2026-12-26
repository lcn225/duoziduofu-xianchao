// 存档加解密 + 落盘节流的断言（P58 性能批，2026-10-29）
//
//   node scripts/verify-persist.mjs          完整输出
//   node scripts/verify-persist.mjs --list   只列标题
//   VERIFY_FILTER=节流 node scripts/verify-persist.mjs
//
// 两件事，都是「坏了玩家直接丢档」的那种：
//   1. `src/plugins/crypto.js` —— 新格式（`vux2:` AES-GCM）**与老档（CryptoJS）都要解得开**。
//      换加密是 P58 唯一的**不可逆**改动：解错了不是卡顿，是整档消失。
//   2. `src/plugins/saveThrottle.js` —— 节流策略：15 秒窗口、force 顶穿、并发合并、写失败重试。
//
// ⚠ 这里**不测** persistence.js 的 store 编排（它 import 了 IndexedDB / gameClock，
//   Node 里起不来）；节流器的时序全在纯函数层，够用了。

import { readFileSync } from 'node:fs'
import CryptoJS from 'crypto-js'
import {
  SAVE_FORMAT_V2,
  SAVE_VERSION,
  encryptData,
  decryptData,
  encryptText,
  decryptText,
  encryptCipher,
  cipherToSaveText,
  validateData
} from '../src/plugins/crypto.js'
import { SAVE_INTERVAL_MS, createSaveScheduler } from '../src/plugins/saveThrottle.js'
import { createSaveTransport } from '../src/plugins/saveTransport.js'
import {
  stringifySnapshot,
  stringifySnapshotSync,
  snapshotSliceMs,
  JSON_SLICE_MS,
  JSON_ARRAY_CHUNK
} from '../src/plugins/jsonSnapshot.js'
import { holdClockTicks, releaseClockTicks, isClockTicksHeld } from '../src/plugins/gameClock.js'

let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const check = (label, actual, expected) => {
  if (FILTER && !label.toLowerCase().includes(FILTER)) {
    skipped += 1
    return
  }
  labels.push(label)
  if (LIST) return
  const ok = actual === expected
  if (!ok) failures += 1
  results.push({ ok, label, actual, expected })
}

/** 让挂起的 microtask（异步加密 / flush）跑完 */
const settle = async (n = 5) => {
  for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve))
}

/**
 * 假时钟：只由 `advance()` 推进，定时器按到期顺序触发。
 * ⚠ 节流器的断言就是「什么时候写」，用真 setTimeout 会既慢又不稳。
 */
const makeClock = () => {
  let t = 1000
  let seq = 0
  const timers = new Map()
  return {
    now: () => t,
    setTimer: (fn, ms) => {
      const id = ++seq
      timers.set(id, { at: t + ms, fn })
      return id
    },
    clearTimer: id => timers.delete(id),
    advance: async ms => {
      const target = t + ms
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, v]) => v.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        t = due[1].at
        due[1].fn()
        await settle()
      }
      t = target
    },
    pending: () => timers.size
  }
}

// ================= 一、新格式（AES-GCM）=================
const sample = { name: '桂冈', level: 3, nested: { items: [1, 2, 3] }, 中文键: '值' }
const cipher = await encryptText(JSON.stringify(sample))
check('加密结果带 vux2: 前缀', String(cipher).startsWith(SAVE_FORMAT_V2), true)
check('密文不是明文（真的加了密）', cipher.includes('桂冈'), false)
check('加密→解密 = 原文', await decryptText(cipher), JSON.stringify(sample))
const cipher2 = await encryptText(JSON.stringify(sample))
check('同一份明文两次加密结果不同（IV 随机）', cipher === cipher2, false)
check('第二份也解得回原文', (await decryptText(cipher2)) === JSON.stringify(sample), true)
check('对象往返（encryptData / decryptData）', JSON.stringify(await decryptData(cipher)), JSON.stringify(sample))

// ---------- 存储层二进制（2026-12-26 P0·D）：库里存 Uint8Array，导出仍回 vux2: 文本 ----------
const binCipher = await encryptCipher(JSON.stringify(sample))
check('二进制密文：是 Uint8Array', binCipher instanceof Uint8Array, true)
check('二进制密文：解密回原文', await decryptText(binCipher), JSON.stringify(sample))
check('二进制密文：对象往返（decryptData）', JSON.stringify(await decryptData(binCipher)), JSON.stringify(sample))
const binCipher2 = await encryptCipher(JSON.stringify(sample))
check('二进制密文：两次加密不同（IV 随机）', Buffer.from(binCipher).equals(Buffer.from(binCipher2)), false)
check(
  '二进制密文：ArrayBuffer 也解得开',
  JSON.stringify(
    await decryptData(binCipher.buffer.slice(binCipher.byteOffset, binCipher.byteOffset + binCipher.byteLength))
  ),
  JSON.stringify(sample)
)
const binText = cipherToSaveText(binCipher)
check('二进制密文→导出文本带 vux2: 前缀', binText.startsWith(SAVE_FORMAT_V2), true)
check('二进制密文→导出文本可再解', JSON.stringify(await decryptData(binText)), JSON.stringify(sample))
check('导出文本：老文本原样返回', cipherToSaveText(cipher), cipher)
check('导出文本：null → null', cipherToSaveText(null), null)
check('二进制密文：被截断 → null', await decryptText(binCipher.slice(0, 8)), null)
check('二进制密文：空数组 → null', await decryptText(new Uint8Array(0)), null)
check('二进制密文体积：比 vux2 文本小约 1/4 以上', binCipher.length < cipher.length * 0.8, true)

// 跨分块的 base64（B64_CHUNK = 32KB）：200KB 中文，验证不从中间断掉
const big = { blob: '灵'.repeat(100000) }
const bigCipher = await encryptData(big)
const bigBack = await decryptData(bigCipher)
check('200KB 明文往返不丢字节', bigBack.blob.length, 100000)
check('200KB 明文往返内容一致', bigBack.blob === big.blob, true)

check('坏密文 → null（不抛）', await decryptText('vux2:不是base64!!'), null)
check('被截断的新格式 → null', await decryptText(cipher.slice(0, cipher.length - 8)), null)
check('空串 → null', await decryptText(''), null)
check('null → null', await decryptText(null), null)

// ================= 二、老档兼容（CryptoJS）=================
// 老档 = 换加密前写出来的密文，口令与格式都必须原样读得回来，
// 否则升级一次 P58 就把所有在线玩家的档清了。
const legacyCipher = CryptoJS.AES.encrypt(JSON.stringify(sample), 'vue-idle-xiuxian').toString()
check('老档密文没有 vux2: 前缀', legacyCipher.startsWith(SAVE_FORMAT_V2), false)
check('老档仍能解密', JSON.stringify(await decryptData(legacyCipher)), JSON.stringify(sample))
check('老档解密结果与内容一致', (await decryptData(legacyCipher)).name, '桂冈')
check(
  '老档口令写错 → null（不是脏数据）',
  await decryptData(CryptoJS.AES.encrypt('{}', 'wrong-passphrase').toString()),
  null
)

// 存档版本校验：换了加密格式**不升** SAVE_VERSION
check('SAVE_VERSION 仍是 3（换加密不动它）', SAVE_VERSION, 3)
check(
  'validateData 认得出缺字段',
  validateData({ name: 'x', level: 1 }),
  false
)
check(
  'validateData 认得出版本不符',
  validateData({
    name: 'x', level: 1, realm: '练气', cultivation: 0, maxCultivation: 10,
    spirit: 0, baseAttributes: {}, saveVersion: SAVE_VERSION - 1
  }),
  false
)
check(
  'validateData 接受完整档',
  validateData({
    name: 'x', level: 1, realm: '练气', cultivation: 0, maxCultivation: 10,
    spirit: 0, baseAttributes: {}, saveVersion: SAVE_VERSION
  }),
  true
)

// ================= 三、落盘节流 =================
check('节流窗口 = 15 秒', SAVE_INTERVAL_MS, 15000)

{
  // 首次调用：立刻写（lastWriteAt = -Infinity）
  const clock = makeClock()
  let writes = 0
  const s = createSaveScheduler({
    write: async () => { writes += 1 },
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer
  })
  await s.markDirty()
  check('第一次 saveData 立刻写盘', writes, 1)
  check('写完之后不再脏', s.isDirty(), false)
  check('无写入时 flush 不写', await s.flush().then(() => writes), 1)
}
{
  // 窗口内：只标脏 + 排一次定时器；到点才写
  const clock = makeClock()
  let writes = 0
  const s = createSaveScheduler({
    write: async () => { writes += 1 },
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer
  })
  await s.markDirty() // 第 1 次：立刻写
  await clock.advance(1000)
  await s.markDirty()
  await s.markDirty()
  await s.markDirty()
  check('1 秒内连调 3 次：一次都没写', writes, 1)
  check('窗口内被标脏', s.isDirty(), true)
  check('排了且只排了一个定时器', clock.pending(), 1)
  // 定时器锚在「上一次写盘 + SAVE_INTERVAL_MS」= t=15000，现在是 t=1000
  await clock.advance(SAVE_INTERVAL_MS - 1001)
  check('还差 1ms 到窗口：仍未写', writes, 1)
  await clock.advance(1)
  check('满窗口：自动写一次', writes, 2)
  check('自动写完之后不脏', s.isDirty(), false)
  check('定时器已消费', clock.pending(), 0)
}
{
  // force 顶穿窗口（关页 / 切后台 / 读档收尾）
  const clock = makeClock()
  let writes = 0
  const s = createSaveScheduler({
    write: async () => { writes += 1 },
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer
  })
  await s.markDirty()
  await clock.advance(100)
  await s.markDirty({ force: true })
  check('force 在窗口内也立刻写', writes, 2)
  check('force 写完之后定时器被清掉', clock.pending(), 0)
}
{
  // 并发：写盘期间再标脏，不并排写第二份
  const clock = makeClock()
  let writes = 0
  let release = null
  const s = createSaveScheduler({
    write: () => { writes += 1; return new Promise(resolve => { release = resolve }) },
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer
  })
  const first = s.markDirty() // 进了 write，但没 resolve
  await settle()
  const second = s.markDirty({ force: true }) // 写盘还没结束
  await settle()
  check('写盘未结束时不并排写第二份', writes, 1)
  release()
  await first
  await second
  await settle()
  check('并发合并后总共只写了一次', writes, 1)
  check('写盘期间又被标脏 → 仍然脏（下个窗口再写）', s.isDirty(), true)
  check('写盘期间的脏会重新排定时器', clock.pending(), 1)
}
{
  // 写失败：保持脏，窗口过后自动重试
  const clock = makeClock()
  let writes = 0
  let fail = true
  const s = createSaveScheduler({
    write: async () => { writes += 1; if (fail) throw new Error('boom') },
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer
  })
  await s.markDirty()
  check('写失败：那一次算写过了', writes, 1)
  check('写失败后仍是脏的', s.isDirty(), true)
  fail = false
  await clock.advance(SAVE_INTERVAL_MS)
  check('窗口过后自动重试', writes, 2)
  check('重试成功后不脏', s.isDirty(), false)
}

// ---------- 新档初始化（2026-11-26，#5 顺手修 + 开局灵宠）----------
// persistence.js 本体在 Node 里起不来（IndexedDB / gameClock），这里只做静态扫描。
// 两条都是「坏了不会报错、只会悄悄错」的那种：新档属性 ×10、开局灵宠不发。
const persistenceSource = readFileSync(new URL('../src/stores/modules/persistence.js', import.meta.url), 'utf8')
check('静态：initializePlayer 识别新档（freshStart）', /let freshStart = false/.test(persistenceSource), true)
check(
  '静态：新档跳过 P25 属性迁移（版本直接置 1）',
  /if \(freshStart\) this\.attributeScaleVersion = 1/.test(persistenceSource),
  true
)
// 2026-12-24 R89/R90：v3 老档此前被 `version >= 3` 挡住，吃不到新 INNER_PACE。
check(
  '静态：PACE 迁移已升 v4（老档吃到 R89/R90 新门槛）',
  /if \(version >= 4\) return false/.test(persistenceSource),
  true
)
check(
  '静态：v4 按新/旧上限等比缩放内功修为并落版本',
  /v4OldMax[\s\S]{0,240}?this\.paceVersion = 4/.test(persistenceSource),
  true
)
check(
  '静态：新档 paceVersion 直接置 4（不重复迁移）',
  /if \(freshStart\) this\.paceVersion = 4/.test(persistenceSource),
  true
)
check(
  '静态：新档发开局灵宠（排在迁移之后）',
  /if \(freshStart\) \{[\s\S]{0,120}grantStarterPet/.test(persistenceSource),
  true
)

// ---------- 导入存档：先验后写 / 作废提示时序（L06，2026-12-09）----------
// 两条都是「错了会静默丢档」的：坏档导入先覆盖再作废（UI 还报成功）、
// 作废提示在异步读档之前读标记（永远不显示）。继续用静态扫描（store 在 Node 里起不来）。
check(
  '静态：导入先解密 + 校验，校验通过才落库',
  /decryptData\(encryptedData\)[\s\S]{0,200}?validateData\(decrypted\)[\s\S]{0,300}?GameDB\.setData\('playerData', encryptedData\)/.test(
    persistenceSource
  ),
  true
)
const appSource = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8')
check(
  '静态：存档作废提示在读档完成之后读标记',
  /initializePlayer\(\)\.then\(\(\) => \{[\s\S]{0,400}?SAVE_WIPED_KEY/.test(appSource),
  true
)
check(
  '静态：onMounted 不再提前读作废标记',
  /onMounted\(\(\) => \{[\s\S]{0,200}?SAVE_WIPED_KEY/.test(appSource),
  false
)

// ================= 四、Worker 传输层（2026-12-24 C 项）=================
// 「TextEncoder → AES-GCM → base64 → IndexedDB 写」整段挪进 Worker（`plugins/saveTransport.js`）。
// 断言覆盖：协议路由、业务失败不换主线程重试、传输失败当次退回主线程、判死后不再起 Worker、
// 主线程兜底也失败时错误原样向上抛。
const makeFakeSpawn = ({ autoReply = true, failSpawn = false } = {}) => {
  const state = { spawned: 0, posted: [], terminated: 0, handlers: null, onPost: null }
  const spawnWorker = handlers => {
    if (failSpawn) throw new Error('no Worker here')
    state.spawned += 1
    state.handlers = handlers
    return {
      post: data => {
        state.posted.push(data)
        if (state.onPost) state.onPost(data)
        if (autoReply) queueMicrotask(() => handlers.onMessage({ id: data.id, ok: true }))
      },
      terminate: () => {
        state.terminated += 1
      }
    }
  }
  return { state, spawnWorker }
}

{
  // 正常路径：明文串交给 Worker，主线程兜底不触发
  const { state, spawnWorker } = makeFakeSpawn()
  const mainCalls = []
  const t = createSaveTransport({
    spawnWorker,
    writeMainThread: async json => {
      mainCalls.push(json)
    }
  })
  const via = await t.write('{"a":1}')
  check('Worker 正常：write 返回 worker', via, 'worker')
  check('Worker 正常：postMessage 带明文串', state.posted[0]?.json, '{"a":1}')
  check('Worker 正常：主线程兜底没被调用', mainCalls.length, 0)
  check('Worker 正常：只起了一个 Worker', state.spawned, 1)
  check('Worker 正常：状态健康', t.isWorkerHealthy(), true)
}
{
  // id 路由：同时两份在飞（防御性），回复乱序也只结算对应那条
  const { state, spawnWorker } = makeFakeSpawn({ autoReply: false })
  const t = createSaveTransport({ spawnWorker, writeMainThread: async () => {} })
  const done = []
  const p1 = t.write('a').then(v => done.push(`1:${v}`))
  const p2 = t.write('b').then(v => done.push(`2:${v}`))
  await settle()
  check('并发请求：id 递增', state.posted.map(p => p.id).join(','), '1,2')
  state.handlers.onMessage({ id: 2, ok: true })
  await settle()
  check('按 id 路由：先回 id=2 只结算第二条', done.join(','), '2:worker')
  state.handlers.onMessage({ id: 1, ok: true })
  await p1
  await p2
  check('第一条随后也结算', done.join(','), '2:worker,1:worker')
}
{
  // 业务失败（Worker 明确回报 ok:false）：原样抛，不换主线程重试，Worker 不判死
  const { state, spawnWorker } = makeFakeSpawn({ autoReply: false })
  let mainCalls = 0
  const t = createSaveTransport({
    spawnWorker,
    writeMainThread: async () => {
      mainCalls += 1
    }
  })
  let caught = null
  const p = t.write('a').catch(error => {
    caught = error
  })
  await settle()
  state.handlers.onMessage({ id: 1, ok: false, stage: 'encrypt', message: 'encrypt failed' })
  await p
  check('Worker 回报加密失败：stage=encrypt', caught?.stage, 'encrypt')
  check('Worker 回报加密失败：不退回主线程重试', mainCalls, 0)
  check('Worker 回报加密失败：Worker 不判死', t.isWorkerHealthy(), true)
  check('Worker 回报加密失败：Worker 不被 terminate', state.terminated, 0)

  let caughtWrite = null
  const p2 = t.write('b').catch(error => {
    caughtWrite = error
  })
  await settle()
  state.handlers.onMessage({ id: 2, ok: false, stage: 'write', message: 'IndexedDB write failed' })
  await p2
  check('Worker 回报写库失败：stage=write', caughtWrite?.stage, 'write')
  check('Worker 回报写库失败：仍不换主线程', mainCalls, 0)
}
{
  // 传输失败（Worker error 事件）：当次退回主线程补写，Worker 判死、以后不再起
  const { state, spawnWorker } = makeFakeSpawn({ autoReply: false })
  const mainCalls = []
  const fallbacks = []
  const t = createSaveTransport({
    spawnWorker,
    writeMainThread: async json => {
      mainCalls.push(json)
    },
    onFallback: message => fallbacks.push(message)
  })
  let first = null
  const p = t.write('x').then(v => {
    first = v
  })
  await settle()
  state.handlers.onError('boom')
  await p
  check('Worker 报错：当次退回主线程补写成功', first, 'main')
  check('Worker 报错：主线程兜底收到同一份明文', mainCalls[0], 'x')
  check('Worker 报错：判死回调只触发一次', fallbacks.length, 1)
  check('Worker 报错：死 Worker 被 terminate', state.terminated, 1)
  check('Worker 报错：状态不健康', t.isWorkerHealthy(), false)
  const second = await t.write('y')
  check('判死之后：后续写盘直接走主线程', second, 'main')
  check('判死之后：不再起第二个 Worker', state.spawned, 1)
  check('判死之后：主线程共写两份', mainCalls.join(','), 'x,y')
}
{
  // postMessage 抛错（如数据不可克隆）：同样算传输失败，退回主线程
  const { state, spawnWorker } = makeFakeSpawn({ autoReply: false })
  state.onPost = () => {
    throw new Error('DataCloneError')
  }
  let mainCalls = 0
  const t = createSaveTransport({
    spawnWorker,
    writeMainThread: async () => {
      mainCalls += 1
    }
  })
  const via = await t.write('z')
  check('post 抛错：退回主线程', via, 'main')
  check('post 抛错：主线程写了一份', mainCalls, 1)
  check('post 抛错：Worker 判死', t.isWorkerHealthy(), false)
  check('post 抛错：Worker 被 terminate', state.terminated, 1)
}
{
  // 构造 Worker 就失败（CSP / 没有 Worker）：直接走主线程且之后再试也不起
  const made = []
  let spawnCalls = 0
  const t = createSaveTransport({
    spawnWorker: () => {
      spawnCalls += 1
      throw new Error('CSP')
    },
    writeMainThread: async json => {
      made.push(json)
    }
  })
  const via = await t.write('m')
  check('构造失败：直接走主线程', via, 'main')
  check('构造失败：主线程收到明文', made.join(','), 'm')
  check('构造失败：状态不健康', t.isWorkerHealthy(), false)
  await t.write('n')
  check('构造失败后：不再反复尝试起 Worker', spawnCalls, 1)
  check('构造失败后：第二次也走主线程', made.join(','), 'm,n')
}
{
  // 主线程兜底也失败：错误原样向上抛（带 stage，供 persistSnapshot 分类提示）
  const { spawnWorker } = makeFakeSpawn({ failSpawn: true })
  const t = createSaveTransport({
    spawnWorker,
    writeMainThread: async () => {
      const error = new Error('idb boom')
      error.stage = 'write'
      throw error
    }
  })
  let caught = null
  await t.write('q').catch(error => {
    caught = error
  })
  check('主线程兜底失败：错误原样上抛', `${caught?.message}/${caught?.stage}`, 'idb boom/write')
}

// ---------- 存档序列化切片（2026-12-24 性能专项：JSON 切片） ----------
// 判据只有一条：**与 JSON.stringify 逐字节一致**。切片的唯一自由是「什么时候让出主线程」。
{
  // 混合样本：嵌套 / 稀疏数组 / 各种原始值 / 需要转义的字符串 / toJSON / 原型为 null 的对象
  const tricky = {
    s: '桂冈 "引号" \\ 反斜杠 \n\t\u0007 控制符 😀',
    n: [0, -0, 0.1, 1e21, 1e-7, NaN, Infinity, -Infinity, 12345678901234567890],
    b: [true, false, null],
    u: [undefined, () => 1, Symbol('x')],
    skip: { a: undefined, b: () => 1, c: Symbol('y'), d: 1, e: null },
    nested: { deep: { arr: [1, [2, [3, { k: 'v' }]]] } },
    date: new Date('2026-12-24T00:00:00.000Z'),
    toJSON: { toJSON: () => ({ z: 1 }) },
    sparse: (() => {
      const a = [1, , 3]
      a[6] = 7
      return a
    })(),
    nullProto: Object.assign(Object.create(null), { x: 1, y: 'z' })
  }
  check('切片序列化：混合样本与 JSON.stringify 逐字节一致', stringifySnapshotSync(tricky) === JSON.stringify(tricky), true)

  // 大数组（≥ 阈值）按块走原生 stringify：跨块边界、块内 undefined、块内 toJSON、末尾补 undefined
  const big = []
  for (let i = 0; i < JSON_ARRAY_CHUNK * 2 + 5; i++) {
    big.push(
      i % 7 === 0
        ? null
        : {
            i,
            s: `项${i}`,
            n: i / 3,
            arr: [i, undefined, i + 1],
            f: i % 5 === 0 ? undefined : true
          }
    )
  }
  big.push(undefined)
  big.push({ toJSON: () => 'tj' })
  check('切片序列化：大数组（跨多块）与原生一致', stringifySnapshotSync({ big }) === JSON.stringify({ big }), true)
  check(
    '切片序列化：恰好一块（阈值处）与原生一致',
    stringifySnapshotSync(big.slice(0, JSON_ARRAY_CHUNK)) === JSON.stringify(big.slice(0, JSON_ARRAY_CHUNK)),
    true
  )
  check(
    '切片序列化：块边界 +1 与原生一致',
    stringifySnapshotSync(big.slice(0, JSON_ARRAY_CHUNK + 1)) === JSON.stringify(big.slice(0, JSON_ARRAY_CHUNK + 1)),
    true
  )

  // 顶层 undefined：与原生相同返回 undefined（不是字符串 'null'）
  check(
    '切片序列化：顶层 undefined 与原生同为 undefined',
    stringifySnapshotSync(undefined) === undefined && (await stringifySnapshot(undefined)) === undefined,
    true
  )

  // BigInt：两边都抛 TypeError（不能悄悄变 null）
  const throwsOf = fn => {
    try {
      fn()
      return 'no'
    } catch (error) {
      return error?.name || 'err'
    }
  }
  check(
    '切片序列化：BigInt 照原生抛 TypeError',
    throwsOf(() => stringifySnapshotSync({ x: 1n })),
    throwsOf(() => JSON.stringify({ x: 1n }))
  )
  check('切片序列化：BigInt 抛的是 TypeError', throwsOf(() => stringifySnapshotSync({ x: 1n })), 'TypeError')

  // 分片：超预算让出主线程，输出不变
  let tickCount = 0
  const fakeNow = () => (tickCount += 1)
  let yields = 0
  const sliced = await stringifySnapshot(tricky, {
    sliceMs: 2,
    now: fakeNow,
    yieldTask: async () => {
      yields += 1
    }
  })
  check('切片序列化：超预算会让出主线程（多次）', yields > 2, true)
  check('切片序列化：分片输出与原生一致', sliced === JSON.stringify(tricky), true)

  // sliceMs = Infinity（隐藏页 / 关页 / Node）：一次同步跑完，一次都不让出
  let yieldsWhole = 0
  const whole = await stringifySnapshot(tricky, {
    sliceMs: Infinity,
    now: fakeNow,
    yieldTask: async () => {
      yieldsWhole += 1
    }
  })
  check('切片序列化：Infinity 预算一次跑完（不让出）', yieldsWhole, 0)
  check('切片序列化：不让出的输出也一致', whole === JSON.stringify(tricky), true)

  // 大数组在 Infinity 预算下也照常分块拼（结果不变）
  check(
    '切片序列化：Infinity 预算下大数组输出一致',
    (await stringifySnapshot({ big }, { sliceMs: Infinity })) === JSON.stringify({ big }),
    true
  )

  // 口径常量与默认预算：Node 没有 document ⇒ Infinity（不让出）
  check('切片序列化：Node 下默认不切片（snapshotSliceMs = Infinity）', snapshotSliceMs(), Infinity)
  check('切片序列化：默认预算 8ms / 块 64 项', `${JSON_SLICE_MS}/${JSON_ARRAY_CHUNK}`, '8/64')
}

// 切片期间「扣住时钟 tick」的持有者计数（配对 / 嵌套 / 不欠账）
{
  check('扣钟：初始未扣', isClockTicksHeld(), false)
  holdClockTicks()
  check('扣钟：扣住后为真', isClockTicksHeld(), true)
  holdClockTicks()
  releaseClockTicks()
  check('扣钟：嵌套两次只释放一次仍在扣', isClockTicksHeld(), true)
  releaseClockTicks()
  check('扣钟：配平后恢复', isClockTicksHeld(), false)
  releaseClockTicks()
  releaseClockTicks()
  check('扣钟：多释放不欠账（不会变负）', isClockTicksHeld(), false)
  holdClockTicks()
  check('扣钟：多释放之后仍能正常再扣', isClockTicksHeld(), true)
  releaseClockTicks()
  check('扣钟：收尾恢复', isClockTicksHeld(), false)
}

// ---------- 静态扫描：persistSnapshot 走传输层 / Worker 不假装成功 ----------
check(
  '静态：persistSnapshot 切片序列化后交给传输层写盘',
  /json = await stringifySnapshot\(envelope\)[\s\S]{0,200}?saveTransportOf\(\)\.write\(json\)/.test(
    persistenceSource
  ),
  true
)
check(
  '静态：切片序列化期间扣住时钟 tick（hold → await → release）',
  /holdClockTicks\(\)[\s\S]{0,120}?await stringifySnapshot\(envelope\)[\s\S]{0,120}?releaseClockTicks\(\)/.test(
    persistenceSource
  ),
  true
)
check(
  '静态：persistSnapshot 不再有整段同步 JSON.stringify(envelope)',
  /JSON\.stringify\(envelope\)/.test(persistenceSource),
  false
)
const gameClockSource = readFileSync(new URL('../src/plugins/gameClock.js', import.meta.url), 'utf8')
check(
  '静态：gameClock 扣住 tick 时不动 lastTickRealTime（恢复后补推进）',
  /if \(tickHolds > 0\) return\s*\n\s*const now = Date\.now\(\)/.test(gameClockSource),
  true
)
check(
  '静态：Worker 写库后作废主线程缓存',
  /via === 'worker'\) GameDB\.invalidate\('playerData'\)/.test(persistenceSource),
  true
)
check('静态：persistSnapshot 不再在主线程加密（encryptData 已移除）', /encryptData/.test(persistenceSource), false)
const saveWorkerSource = readFileSync(new URL('../src/plugins/saveWorker.js', import.meta.url), 'utf8')
check(
  '静态：Worker 复用 encryptCipher 加密（不另抄口令）',
  /import \{ encryptCipher \} from '\.\/crypto'/.test(saveWorkerSource) &&
    /await encryptCipher\(json\)/.test(saveWorkerSource),
  true
)
check('静态：Worker 写库的是二进制密文（不再转 base64）', /bytesToBase64/.test(saveWorkerSource), false)
check(
  '静态：主线程兜底用 encryptCipher 写二进制密文',
  /const encryptedData = await encryptCipher\(json\)/.test(persistenceSource) &&
    /GameDB\.setData\('playerData', encryptedData\)/.test(persistenceSource),
  true
)
check(
  '静态：导出存档把库内密文转回 vux2 文本',
  /cipherToSaveText\(data\)/.test(persistenceSource),
  true
)
check(
  '静态：Worker 自己写 IndexedDB 并回 ack',
  /await GameDB\.setData\('playerData', cipher\)[\s\S]{0,120}?ok: true/.test(saveWorkerSource),
  true
)
check(
  '静态：Worker 业务失败分 stage 回报（不假装成功）',
  /stage: 'encrypt'/.test(saveWorkerSource) && /stage: 'write'/.test(saveWorkerSource),
  true
)
const dbSource = readFileSync(new URL('../src/stores/db.js', import.meta.url), 'utf8')
check(
  '静态：setData 以事务提交（oncomplete）为 ack',
  /transaction\.oncomplete = \(\) => resolve\(\)/.test(dbSource),
  true
)
check(
  '静态：setData 事务 abort 回滚缓存',
  /transaction\.onabort = \(\) => \{\s*CACHE\.delete\(key\)/.test(dbSource),
  true
)
check('静态：GameDB 提供 invalidate 作废缓存', /static invalidate\(key\) \{\s*CACHE\.delete\(key\)/.test(dbSource), true)

// ---------- 输出 ----------
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言${FILTER ? `（filter=${FILTER}）` : ''}`)
  process.exit(0)
}
const pad = (s, n) => String(s).padEnd(n)
const width = Math.max(...results.map(r => [...r.label].length)) + 2

console.log('\n存档加密 / 落盘节流断言（P58：AES-GCM 换格式 + 15 秒节流）\n')
for (const r of results) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  console.log(`[${mark}] ${pad(r.label, width)} ${r.actual}`)
}
console.log(`\n${results.length - failures}/${results.length} 通过`)
if (failures > 0) {
  console.error(`\n${failures} 条断言失败\n`)
  process.exit(1)
}
console.log('全部通过 ✅\n')
