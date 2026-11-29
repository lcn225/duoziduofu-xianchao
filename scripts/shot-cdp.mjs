// 真实等待版截图：`shot.mjs` 用 `--virtual-time-budget`，虚拟时间跑得比 IndexedDB 快，
// 读档没完成就截图 ⇒ 开局 loading 遮罩还在（调 dev 路由时每次必现）。
//
// 这里改用 CDP：等页面 readyState=complete 后**真实**等 `--real-wait` 毫秒再截。
//
//   node scripts/shot-cdp.mjs --url=http://localhost:2025/#/slot-lab --out=a.png --real-wait=5000
//   （其余参数同 shot.mjs：--w --h --chrome）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

const args = process.argv.slice(2)
const get = (k, d) => {
  const hit = args.find(a => a.startsWith(`--${k}=`))
  return hit ? hit.slice(k.length + 3) : d
}

const url = get('url')
if (!url) {
  console.error('用法：node scripts/shot-cdp.mjs --url=... --out=... [--w=1280] [--h=900] [--real-wait=4000]')
  process.exit(1)
}
const out = path.resolve(get('out', 'shot.png'))
const width = Number(get('w', 1280))
const height = Number(get('h', 900))
const realWait = Number(get('real-wait', 4000))

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
]
const chrome = get('chrome', CANDIDATES.find(p => fs.existsSync(p)))
if (!chrome) {
  console.error('找不到 Chrome，用 --chrome=路径 指定。')
  process.exit(1)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
fs.mkdirSync(path.dirname(out), { recursive: true })
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shot-cdp-'))

const child = spawn(
  chrome,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    'about:blank'
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] }
)

const wsBrowser = await new Promise((resolve, reject) => {
  let buf = ''
  const timer = setTimeout(() => reject(new Error('等 DevTools 端口超时')), 20000)
  child.stderr.on('data', chunk => {
    buf += String(chunk)
    const match = buf.match(/DevTools listening on (ws:\/\/\S+)/)
    if (match) {
      clearTimeout(timer)
      resolve(match[1])
    }
  })
  child.on('exit', code => {
    clearTimeout(timer)
    reject(new Error(`chrome 提前退出：${code}`))
  })
})

const browserUrl = new URL(wsBrowser)
const httpBase = `http://${browserUrl.host}`
const targets = await fetch(`${httpBase}/json/list`).then(r => r.json())
let page = targets.find(t => t.type === 'page')
if (!page) {
  await fetch(`${httpBase}/json/new?about:blank`, { method: 'PUT' })
  page = (await fetch(`${httpBase}/json/list`).then(r => r.json())).find(t => t.type === 'page')
}
if (!page) {
  console.error('找不到可用的 page target')
  child.kill()
  process.exit(1)
}

const socket = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map()
let seq = 0
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })

socket.addEventListener('message', event => {
  const msg = JSON.parse(event.data)
  const slot = pending.get(msg.id)
  if (!slot) return
  pending.delete(msg.id)
  if (msg.error) slot.reject(new Error(msg.error.message))
  else slot.resolve(msg.result)
})

await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

try {
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false
  })
  await send('Page.navigate', { url })
  // 真实等待：轮询 document 是否就绪，再给读档 / 动画留 realWait
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const { result } = await send('Runtime.evaluate', { expression: 'document.readyState' })
    if (result?.value === 'complete') break
    await sleep(200)
  }
  const clickExpr = get('click')
  if (clickExpr) {
    // 等应用挂载 / 读档完成再点，点完的等待才是「动画进行到第几帧」
    await sleep(1200)
    await send('Runtime.evaluate', { expression: clickExpr, returnByValue: true })
  }
  await sleep(realWait)
  const evalExpr = get('eval')
  if (evalExpr) {
    const { result } = await send('Runtime.evaluate', {
      expression: evalExpr,
      returnByValue: true,
      awaitPromise: true
    })
    console.log(JSON.stringify(result?.value ?? result, null, 2))
    socket.close()
    child.kill()
    process.exit(0)
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'))
  console.log(`已保存 ${out}`)
} finally {
  socket.close()
  child.kill()
  // 等 chrome 真正退出再清临时 profile，否则 Windows 会锁文件报 EPERM
  await sleep(600)
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    /* 临时目录清不掉不影响截图结果 */
  }
}
