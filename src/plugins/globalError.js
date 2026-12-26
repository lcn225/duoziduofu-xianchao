// 全局错误兜底（L16）：捕获 Vue 组件内错误与未处理的 Promise 拒绝，给出「导出存档 / 刷新」入口。
//
// 为什么用原生 DOM、不复用 Naive UI 弹窗：
//   app.config.errorHandler 触发时组件树可能已被 Vue 卸载，走 Vue/Naive UI 的弹窗会跟着一起消失；
//   只有直接挂在 body 上的原生层才能在渲染崩溃时依然可见 —— 这正是「不白屏」的关键。
//
// 导出存档直接读 GameDB('playerData') 的原始加密数据，**不经过 store 的 exportData()**：
//   崩溃源往往就在 store 里，走 store 可能二次抛错；GameDB 自带内存缓存，抢救进度更稳。
//   库里是二进制密文（新档）或 base64 文本（老档），导出时统一转回 `vux2:` 文本。
// 不展示堆栈给玩家（与 saveStatus 口径一致），完整信息只进 console 方便诊断。

import { GameDB } from '../stores/db'
import { cipherToSaveText } from './crypto'

const SAVE_KEY = 'playerData'
const THROTTLE_MS = 3000

let overlay = null
let msgEl = null
let shown = false
let lastShownAt = 0

const setMsg = text => {
  if (msgEl) msgEl.textContent = text
}

/** 导出最近一次保存的存档（加密串原样下载）。 */
const exportSave = async () => {
  try {
    const data = cipherToSaveText(await GameDB.getData(SAVE_KEY))
    if (!data) {
      setMsg('这个标签页里没有可导出的存档（它可能还没加载存档）。')
      return
    }
    const blob = new Blob([data], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `多子多福-开创仙朝-急救存档-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setMsg('存档已导出。刷新后可在设置页导入这个档，接续最近一次保存的进度。')
  } catch (error) {
    console.error('[globalError] 导出存档失败', error)
    setMsg('导出失败：浏览器可能禁用了存储。可试试刷新页面。')
  }
}

const dismiss = () => {
  if (overlay) overlay.remove()
  overlay = null
  msgEl = null
  shown = false
}

const buildOverlay = () => {
  overlay = document.createElement('div')
  overlay.setAttribute('role', 'alertdialog')
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483647',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    background: 'rgba(10, 11, 15, 0.88)',
    color: '#e8e8ea',
    fontFamily: '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
    boxSizing: 'border-box'
  })

  const card = document.createElement('div')
  Object.assign(card.style, {
    width: 'min(420px, 100%)',
    background: '#1d1f27',
    border: '1px solid #2c2f3a',
    borderRadius: '12px',
    padding: '24px',
    boxShadow: '0 18px 60px rgba(0,0,0,0.6)'
  })

  const title = document.createElement('div')
  title.textContent = '游戏遇到了一点问题'
  Object.assign(title.style, { fontSize: '18px', fontWeight: '600', marginBottom: '12px', color: '#ffb347' })

  const body = document.createElement('div')
  body.textContent = '可能无法正常继续。建议先导出存档保住进度，再刷新页面。'
  Object.assign(body.style, { fontSize: '13px', lineHeight: '1.7', color: '#cfd3da' })

  msgEl = document.createElement('div')
  Object.assign(msgEl.style, { fontSize: '12px', lineHeight: '1.6', color: '#9aa0ac', marginTop: '10px', minHeight: '18px' })

  const bar = document.createElement('div')
  Object.assign(bar.style, { display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '22px' })

  const mkBtn = (label, primary, onClick) => {
    const btn = document.createElement('button')
    btn.textContent = label
    btn.type = 'button'
    Object.assign(btn.style, {
      flex: '1',
      minWidth: '110px',
      padding: '9px 14px',
      fontSize: '13px',
      cursor: 'pointer',
      borderRadius: '6px',
      border: primary ? '1px solid #ffb347' : '1px solid #2c2f3a',
      background: primary ? 'rgba(255,179,71,0.12)' : 'transparent',
      color: primary ? '#ffb347' : '#cfd3da'
    })
    btn.addEventListener('click', onClick)
    return btn
  }

  bar.appendChild(mkBtn('导出存档', true, exportSave))
  bar.appendChild(mkBtn('刷新页面', false, () => window.location.reload()))

  const skip = document.createElement('button')
  skip.textContent = '忽略并继续'
  skip.type = 'button'
  Object.assign(skip.style, {
    display: 'block',
    margin: '16px auto 0',
    padding: '4px 8px',
    fontSize: '12px',
    cursor: 'pointer',
    border: 'none',
    background: 'transparent',
    color: '#7a7f88',
    textDecoration: 'underline'
  })
  skip.addEventListener('click', dismiss)

  card.append(title, body, msgEl, bar, skip)
  overlay.appendChild(card)
  document.body.appendChild(overlay)
}

/**
 * 显示兜底层。幂等 + 节流：错误风暴（循环里反复抛错）时只弹一次，
 * 其余仍进 console，避免遮罩反复重建或挡死页面。
 */
const showFatal = (reason, source) => {
  console.error(`[globalError] ${source}`, reason)
  const now = Date.now()
  if (shown || now - lastShownAt < THROTTLE_MS) return
  lastShownAt = now
  shown = true
  buildOverlay()
}

/** 在 main.js 里、mount 之前安装，确保挂载期的渲染错误也能捕获。 */
export function installGlobalErrorHandler(app) {
  app.config.errorHandler = (err, _instance, info) => {
    showFatal(err, `Vue error [${info}]`)
  }
  window.addEventListener('unhandledrejection', event => {
    showFatal(event.reason, 'Unhandled promise rejection')
  })
}
