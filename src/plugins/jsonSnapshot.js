// 存档 JSON 序列化的「时间切片」版本（2026-12-24 性能专项 B 续 · C 之后）
//
// **为什么**：真档（筑基四层 12.11MB 明文：`items` 17976 件占 10.42MB、`offspring.list` 1.61MB）
// 一次 `JSON.stringify` 桌面约 204ms，手机 CPU 慢 3~4 倍 ⇒ 每 15 秒落盘时整屏卡死一下。
// 做完 C（加密 / base64 / 写库挪 Worker）之后，主线程上只剩这一段阻塞。
//
// **怎么做**（不重写 JSON 语义）：
//   · 普通对象 → 逐键展开（值里的 `undefined` / function / symbol 跳过，与 `JSON.stringify` 同口径）；
//   · **大数组**（length ≥ `JSON_ARRAY_CHUNK`）→ 按块切开，每块交给**原生** `JSON.stringify`，
//     去掉首尾方括号再拼（`JSON.stringify(arr)` ≡ 逐块的内层用逗号拼起来）；
//   · 小数组 / 非 plain 对象（Date 等）/ 带 `toJSON` 的值 → 整块交给原生 `JSON.stringify`；
//   · 叶子（字符串 / 数字 / 布尔）→ 直接输出（数字走 `String()`，`NaN`/`Infinity` → `null`，与原生同）。
//
// **保真**：块级切片只是把一次大 stringify 换成若干次小的再拼，逐字节相同 ——
//   `scripts/verify-persist.mjs` 在真档上把输出与 `JSON.stringify` 整串比对。
//
// **代价 / 边界**：
//   · 只有**页面可见**时才切片（`snapshotSliceMs()`）。隐藏页 / 关页（`pagehide`）/
//     Node 断言里一律 `Infinity` = 一次同步跑完 —— 后者是「页面马上要没了，等不了定时器」，
//     前者是「后台 setTimeout 被节流到 1 秒一次，切片反而把 200ms 拖成十几秒」。
//   · 切片期间会让出主线程 ⇒ 状态可能被别的代码改（周结算 / 玩家点击）。落盘方
//     （`persistence.persistSnapshot`）负责在这段时间**扣住时钟 tick**（`holdClockTicks`），
//     让游戏时间相关的改动不发生；玩家手动操作仍可能插进来（概率低，后果 = 一次跨操作的快照）。
//   · 顶层是 `undefined` 时返回 `undefined`（与 `JSON.stringify` 一致）；其余任何值都返回字符串。
//
// ⚠ 别把大数组阈值调得太小：每块一次 `slice` + 原生 stringify，块太碎反而比整段慢；
//   64 项一块在真档上约 0.5~2ms（实测 8ms 预算下 12.1MB 共 13~17 片、最长片 9ms）。

/** 每片最多占用主线程多少毫秒（超出就让出一次） */
export const JSON_SLICE_MS = 8
/** 数组长度达到它才按块切（小于等于它的整块交给原生 stringify） */
export const JSON_ARRAY_CHUNK = 64
/** 累积多少字符后把缓冲交给片段数组（避免 join 前挂一个巨大的 rope 串） */
const FLUSH_CHARS = 65536

const defaultNow = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()

const defaultYield = () => new Promise(resolve => setTimeout(resolve, 0))

/**
 * 这一次落盘该用多大的切片预算（毫秒）。
 *
 * **可见 → `JSON_SLICE_MS`**（有人看，值得让出主线程）；**隐藏 / 无 document（Node 断言）→
 * `Infinity`**（页面马上要卸载、或后台定时器被节流到 1 秒一次：一次同步跑完才是对的）。
 */
export const snapshotSliceMs = () => {
  if (typeof document === 'undefined') return Infinity
  return document.visibilityState === 'visible' ? JSON_SLICE_MS : Infinity
}

const stringifyWhole = value => {
  const text = JSON.stringify(value)
  return text === undefined ? 'null' : text
}

/**
 * 逐个产出 JSON 片段（generator）。**递归只发生在「容器」层**：
 * 大数组被块级原生 stringify 掉之后不会展开，所以真档上递归层数与片段数都很小。
 */
function* walk(value) {
  if (value === null) {
    yield 'null'
    return
  }
  const type = typeof value
  if (type === 'string') {
    yield JSON.stringify(value)
    return
  }
  if (type === 'number') {
    // 与 JSON.stringify 同口径：NaN / ±Infinity → null；-0 → "0"（String(-0) 也是 "0"）
    yield Number.isFinite(value) ? String(value) : 'null'
    return
  }
  if (type === 'boolean') {
    yield value ? 'true' : 'false'
    return
  }
  if (type === 'bigint') {
    // 原生 JSON.stringify 对 BigInt 直接抛（不是悄悄变 null）——照抄
    throw new TypeError('Do not know how to serialize a BigInt')
  }
  if (type !== 'object') {
    // undefined / function / symbol：数组元素与顶层口径都是 null（对象属性由上层跳过）
    yield 'null'
    return
  }
  if (Array.isArray(value)) {
    const len = value.length
    // 小数组 / 自带 toJSON：整块原生（保证元素里 undefined → null、toJSON 被调用等语义）
    if (len < JSON_ARRAY_CHUNK || typeof value.toJSON === 'function') {
      yield stringifyWhole(value)
      return
    }
    yield '['
    for (let i = 0; i < len; i += JSON_ARRAY_CHUNK) {
      // `JSON.stringify(切片)` 形如 `[...]`：去掉首尾方括号，块间补逗号
      const part = JSON.stringify(value.slice(i, i + JSON_ARRAY_CHUNK))
      yield i === 0 ? part.slice(1, -1) : ',' + part.slice(1, -1)
    }
    yield ']'
    return
  }
  const proto = Object.getPrototypeOf(value)
  const isPlain = proto === Object.prototype || proto === null
  // 非 plain（Date / Map / class 实例）或自带 toJSON：整块原生，语义交给 JSON.stringify
  if (!isPlain || typeof value.toJSON === 'function') {
    yield stringifyWhole(value)
    return
  }
  yield '{'
  let first = true
  for (const key of Object.keys(value)) {
    const item = value[key]
    const itemType = typeof item
    // JSON.stringify 会跳过对象属性里的 undefined / function / symbol
    if (itemType === 'undefined' || itemType === 'function' || itemType === 'symbol') continue
    const prefix = JSON.stringify(key) + ':'
    yield first ? prefix : ',' + prefix
    first = false
    yield* walk(item)
  }
  yield '}'
}

/** 顶层就是 undefined / function / symbol 时，`JSON.stringify` 返回 `undefined`（不是字符串） */
const isTopLevelVoid = value => {
  const type = typeof value
  return value === undefined || type === 'function' || type === 'symbol'
}

/** 同步整串（不切片）—— 断言、隐藏页 / 关页、Node 里走这条 */
export const stringifySnapshotSync = value => {
  if (isTopLevelVoid(value)) return undefined
  const out = []
  let buf = ''
  for (const piece of walk(value)) {
    buf += piece
    if (buf.length >= FLUSH_CHARS) {
      out.push(buf)
      buf = ''
    }
  }
  if (buf) out.push(buf)
  return out.join('')
}

/**
 * 分片序列化（与 `JSON.stringify(value)` 逐字节一致）。
 *
 * @param {any} value
 * @param {object} [opts]
 * @param {number} [opts.sliceMs] 每片预算；`Infinity` = 不切片（整段同步跑完，不 await）
 * @param {() => number} [opts.now]
 * @param {() => Promise<void>} [opts.yieldTask] 让出主线程（默认 `setTimeout(0)`，与周结算分片同）
 * @returns {Promise<string | undefined>}
 */
export const stringifySnapshot = async (
  value,
  { sliceMs = snapshotSliceMs(), now = defaultNow, yieldTask = defaultYield } = {}
) => {
  if (isTopLevelVoid(value)) return undefined
  const sliceable = Number.isFinite(sliceMs) && sliceMs > 0
  const out = []
  let buf = ''
  let deadline = sliceable ? now() + sliceMs : Infinity
  for (const piece of walk(value)) {
    buf += piece
    if (buf.length >= FLUSH_CHARS) {
      out.push(buf)
      buf = ''
    }
    // 每个片段后都看表：单个片段本身最大也就一块（64 项，真档约 0.5~2ms），
    // 所以「一片最长 ≈ sliceMs + 一个块」，不会像按次数跳检那样攒出 30ms 的块。
    if (!sliceable) continue
    if (now() < deadline) continue
    if (buf) {
      out.push(buf)
      buf = ''
    }
    await yieldTask()
    deadline = now() + sliceMs
  }
  if (buf) out.push(buf)
  return out.join('')
}
