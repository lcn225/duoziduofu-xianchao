// 多标签页存档锁（L04，2026-12-08）的断言。
//
//   node scripts/verify-tablock.mjs          完整输出
//   node scripts/verify-tablock.mjs --list   只列标题
//   VERIFY_FILTER=接管 node scripts/verify-tablock.mjs
//
// 测的是 `src/plugins/tabLock.js` 的状态机：probe / claim 平手 / takeover / 冻结后不再应答。
// 通道与定时器全部注入（假总线 + 假时钟），不碰浏览器、不起 IndexedDB。
// 另外三条静态扫描：persistence / saveOnHide 的写盘许可门、App.vue 的「抢到锁才读档」。

import { readFileSync } from 'node:fs'
import {
  TAB_PROBE_TIMEOUT_MS,
  TAB_CLAIM_SETTLE_MS,
  TAB_TAKEOVER_TIMEOUT_MS,
  createTabLock
} from '../src/plugins/tabLock.js'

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

/** 让挂起的 microtask 跑完（BroadcastChannel 投递走 microtask） */
const settle = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve))
}

/**
 * 假 BroadcastChannel 总线：postMessage 异步投递、**不回投自己**（与原生一致）。
 * 每个端点各自记 `onmessage`，`close()` 从总线摘掉。
 */
const makeBus = () => {
  const endpoints = new Set()
  return () => {
    const endpoint = {
      onmessage: null,
      postMessage(data) {
        queueMicrotask(() => {
          for (const other of endpoints) {
            if (other !== endpoint && typeof other.onmessage === 'function') {
              other.onmessage({ data: structuredClone(data) })
            }
          }
        })
      },
      close() {
        endpoints.delete(endpoint)
      }
    }
    endpoints.add(endpoint)
    return endpoint
  }
}

/** 假时钟：只由 advance() 推进，定时器按到期顺序触发（同 verify-persist） */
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

const makeLock = (bus, clock, id) =>
  createTabLock({
    channelFactory: bus,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    randomId: () => id
  })

// ================= 一、单页开机 =================
{
  const bus = makeBus()
  const clock = makeClock()
  const a = makeLock(bus, clock, 'a')
  let result = null
  a.acquire().then(r => {
    result = r
  })
  await settle()
  check('单页：probe 阶段角色是 probing', a.getRole(), 'probing')
  await clock.advance(TAB_PROBE_TIMEOUT_MS)
  check('单页：无人应答进入 claim 阶段', a.getRole(), 'settling')
  await clock.advance(TAB_CLAIM_SETTLE_MS)
  check('单页：无对手 → primary', result, 'primary')
  check('单页：状态机停在 primary', a.getRole(), 'primary')
  check('单页：没有冻结', a.isFrozen(), false)
  check('单页：primary 允许写盘', a.canWrite(), true)
  a.dispose()
  // pagehide 里 saveOnHide 先发起异步写盘、dispose 随后放锁，写盘真正执行时 role 已是 idle
  check('单页：关页放锁后仍可完成已排队的兜底落盘', a.canWrite(), true)
}

// ================= 二、第二页探测到 alive =================
{
  const bus = makeBus()
  const clock = makeClock()
  const a = makeLock(bus, clock, 'a')
  const b = makeLock(bus, clock, 'b')
  a.acquire()
  await settle()
  await clock.advance(TAB_PROBE_TIMEOUT_MS + TAB_CLAIM_SETTLE_MS)
  let result = null
  b.acquire().then(r => {
    result = r
  })
  await settle()
  await clock.advance(10)
  check('第二页：收到 alive → blocked', result, 'blocked')
  check('第二页：状态机是 blocked', b.getRole(), 'blocked')
  // 2026-12-23 修：blocked 页没读档、内存是出厂默认 state，关页 / 切后台绝不能写盘
  check('第二页：没读档，禁写盘', b.canWrite(), false)
  check('主页面：仍允许写盘', a.canWrite(), true)
  check('第二页：记下占锁方', b.getBlockerId(), 'a')
  check('第二页：probe 定时器已清掉', clock.pending(), 0)

  // ================= 三、接管（blocked 页请求 → 主页面冻结）=================
  let frozenCalls = 0
  a.setFrozenHandler(async () => {
    frozenCalls += 1
    check('接管：兜底落盘期间主页面仍可写', a.canWrite(), true)
  })
  let takeoverDone = false
  b.requestTakeover().then(() => {
    takeoverDone = true
  })
  await settle(20)
  check('接管：主页面冻结回调跑了一次', frozenCalls, 1)
  check('接管：主页面进入 frozen', a.getRole(), 'frozen')
  check('接管：主页面写盘锁死', a.isFrozen(), true)
  check('接管：冻结后禁写盘', a.canWrite(), false)
  check('接管：请求方收到 ack', takeoverDone, true)

  // ================= 四、冻结页不再应答 =================
  const c = makeLock(bus, clock, 'c')
  let resultC = null
  c.acquire().then(r => {
    resultC = r
  })
  await settle()
  await clock.advance(TAB_PROBE_TIMEOUT_MS + TAB_CLAIM_SETTLE_MS)
  check('冻结页不回 probe：新页面拿到 primary', resultC, 'primary')
}

// ================= 五、两页同时开机（claim 平手）=================
{
  const bus = makeBus()
  const clock = makeClock()
  const x = makeLock(bus, clock, 'aaa')
  const y = makeLock(bus, clock, 'bbb')
  let rx = null
  let ry = null
  x.acquire().then(r => {
    rx = r
  })
  y.acquire().then(r => {
    ry = r
  })
  await settle()
  await clock.advance(TAB_PROBE_TIMEOUT_MS)
  await settle()
  await clock.advance(TAB_CLAIM_SETTLE_MS)
  check('同时开机：id 小者留任 primary', rx, 'primary')
  check('同时开机：id 大者退回 blocked', ry, 'blocked')
  check('同时开机：输家记下赢家', y.getBlockerId(), 'aaa')
}

// ================= 六、takeover 超时兜底 =================
{
  const bus = makeBus()
  const clock = makeClock()
  const lonely = makeLock(bus, clock, 'd') // 没有主页面在跑
  let done = false
  lonely.requestTakeover().then(() => {
    done = true
  })
  await settle()
  check('接管：等 ack 时还没完成', done, false)
  await clock.advance(TAB_TAKEOVER_TIMEOUT_MS)
  check('接管：超时也放行（对方可能已关页）', done, true)
}

// ================= 七、不支持 BroadcastChannel =================
{
  const lock = createTabLock({ channelFactory: () => null, randomId: () => 'no-channel' })
  let result = null
  lock.acquire().then(r => {
    result = r
  })
  await settle()
  check('无 BroadcastChannel：直接当 primary（不拦游戏）', result, 'primary')
  check('无 BroadcastChannel：isFrozen 恒 false', lock.isFrozen(), false)
  check('无 BroadcastChannel：允许写盘', lock.canWrite(), true)
}

// ================= 八、静态扫描 =================
{
  const persistenceSource = readFileSync(
    new URL('../src/stores/modules/persistence.js', import.meta.url),
    'utf8'
  )
  check(
    '静态：persistSnapshot 开头有写盘许可门',
    /async persistSnapshot\(\) \{\s*\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(!tabLock\.canWrite\(\)\) return/.test(
      persistenceSource
    ),
    true
  )

  const appSource = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8')
  check(
    '静态：saveOnHide 也过写盘许可门',
    /const saveOnHide = \(\) => \{[\s\S]{0,160}if \(!tabLock\.canWrite\(\)\) return/.test(appSource),
    true
  )
  check('静态：App 开机先 tabLock.acquire()', /tabLock\s*\n?\s*\.acquire\(\)/.test(appSource), true)
  check('静态：只有抢到锁才 startGame', /if \(result === 'primary'\) startGame\(\)/.test(appSource), true)
  check('静态：App 注册了冻结回调（停时钟 + flushSave）', /setFrozenHandler\(async \(\) =>/.test(appSource), true)
  check('静态：接管后刷新页面重新读档', /requestTakeover\(\)[\s\S]{0,80}window\.location\.reload\(\)/.test(appSource), true)
  check(
    '静态：playerStore.initializePlayer 只在 startGame 里调一次',
    (appSource.match(/playerStore\.initializePlayer\(\)/g) || []).length,
    1
  )
}

// ---------- 输出 ----------
if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言${FILTER ? `（filter=${FILTER}）` : ''}`)
  process.exit(0)
}
const pad = (s, n) => String(s).padEnd(n)
const width = Math.max(...results.map(r => [...r.label].length)) + 2

console.log('\n多标签页存档锁断言（L04：probe / claim / takeover / 写盘许可门）\n')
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
