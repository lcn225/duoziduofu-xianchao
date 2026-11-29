// 气运轮盘 · 老虎机（M0，2026-11-28）—— 纯配置 / 映射层
//
// 交互模型照**原作第 103 章**（不是网页端方案书里的「中间一个格子」）：
//   「首先就是个类似老虎机的界面，从下倒上依次是灰、白、绿、蓝、紫、金、暗金、红、彩九档，
//     旁边有个拉杆……灰色档先转了起来……白色档立刻接着转……」
// ⇒ **九行本身就是九个转轴**；哪一档亮了就转哪一行，从下往上依次转到各自图案。
//   档位来自 `lottery.js` 的 `entry.tier`（灰/白/绿/蓝/紫，金以上挂 v1.5）。
//
// 素材：`src/assets/slot/`，由 `scripts/build-slot-assets.py` 从 `素材/老虎机/` 生成，别手改。

import { LOTTERY_TIER_META } from './lottery.js'

/** 九档，**自下而上**（原作第 103 章：从下倒上依次是灰→彩） */
export const SLOT_TIERS = ['gray', 'white', 'green', 'blue', 'purple', 'gold', 'darkgold', 'red', 'rainbow']

export const SLOT_TIER_LABEL = {
  gray: '灰',
  white: '白',
  green: '绿',
  blue: '蓝',
  purple: '紫',
  gold: '金',
  darkgold: '暗金',
  red: '红',
  rainbow: '彩'
}

/**
 * 主框架九个槽位的归一化矩形（**从上到下**）。
 * 画面顺序 = `[...SLOT_TIERS].reverse()`（第一项是彩虹档，最后一项是灰档）。
 *
 * ⚠ 这里是**槽口开孔全高**（含上下沿的暗边 + 金边），不是「纸面内芯」：
 *   `build-slot-assets.py` 量出的是内芯，而槽口在纸面上沿还有一圈暗影、下沿有一圈金边。
 *   不扩进这两圈的话，底槽图只盖到纸面 ⇒ 上下沿各露出一条槽底（亮白档最明显）。
 *
 * ⚠ 底槽图是 `width:100% / height:auto` 且**垂直居中**，比行高约 20%。
 *   所以行矩形必须在底槽图的覆盖范围内（`h ≤ 0.0748`）；只加 `h` 不加 `y` 会让
 *   行框向下长、底槽图跟着下移，上沿那道缝反而更宽 —— 「调高高度还是露」就是这个。
 *   上下必须**对称外扩**（`y -= 0.004` / `h += 0.008`，约 2.6px）。
 */
export const SLOT_ROW_RECTS = [
  { x: 0.175, y: 0.1187, w: 0.66, h: 0.0671 },
  { x: 0.175, y: 0.2005, w: 0.66, h: 0.0694 },
  { x: 0.175, y: 0.2831, w: 0.66, h: 0.0709 },
  { x: 0.175, y: 0.3687, w: 0.66, h: 0.0694 },
  { x: 0.175, y: 0.4528, w: 0.66, h: 0.0701 },
  { x: 0.175, y: 0.5369, w: 0.66, h: 0.0694 },
  { x: 0.175, y: 0.621, w: 0.66, h: 0.0694 },
  { x: 0.175, y: 0.7043, w: 0.66, h: 0.0701 },
  { x: 0.175, y: 0.7892, w: 0.66, h: 0.0716 }
]

/**
 * 图标 / 光晕的颜色 —— **跟底槽美术走，不跟亮暗主题走**。
 *
 * 白档底槽是银白色，图标必须深色；其余档底槽偏深，图标用浅色。
 * ⚠ 不要换成 `--ui-tier-*`：暗色主题下 `--ui-tier-white` 会变成浅灰，
 *   画在银白底槽上直接消失。这里是一套固定插画色板，不是 UI 色。
 */
export const SLOT_BAND_INK = {
  gray: '#d8d2c4', // 灰档底槽是暗蓝灰
  white: '#201b15', // 银白底槽，必须深色
  green: '#eaffdd',
  blue: '#dcefff',
  purple: '#f4e6ff',
  gold: '#2b2004', // 金档底槽本身很亮
  darkgold: '#ffe6a8',
  red: '#ffe1d8',
  rainbow: '#1a1610' // 彩档底槽是高明度彩虹，深色才读得出来
}

/**
 * 底槽是**亮色**、图标用深色线稿的档位。
 * 这些行的图标光晕不能再叠暗色内衬（那是给浅色图标压在亮底槽上用的），
 * 否则深色线稿会正好落在自己的暗底上，看不清。
 */
export const SLOT_DARK_INK_TIERS = new Set(['white', 'gold', 'rainbow'])

/**
 * 底槽呼吸 / 扫光（v3.0 §2.3）—— **保留项，不随 cinematic 一起砍**。
 * 11-26 归档 §三 §2.3 判定「可留（纯视觉，不碰规则）」。灰/白/绿/蓝/紫不做（低档保持克制）。
 *
 * 三档**逐档错开**：时长不同 + 负延迟起手相位不同，避免三行同步扫光。
 *   · 红 / 暗金 = `sweep`：白色高光扫过，提亮云纹；
 *   · 彩      = `iridescent`：彩色光带流动 + 色相旋转 + 呼吸，另加行外彩光（v3.0「流光溢彩」）。
 * `ms` 是走一遍的时长，`delayMs` 用负数让动画从半途起步。
 */
export const SLOT_SHEEN_TIERS = {
  red: { kind: 'sweep', ms: 6800, delayMs: -300 },
  darkgold: { kind: 'sweep', ms: 8600, delayMs: -3900 },
  rainbow: { kind: 'iridescent', ms: 11000, delayMs: -2000 }
}

/** 动画参数（批次 3 的 `SLOT_CONFIG`）。改这里就够，别散进组件 */
export const SLOT_CONFIG = {
  /** 机器宽度（px）；窄屏走 compactWidth */
  machineWidth: 440,
  compactWidth: 300,
  /**
   * 单行滚动时长。1.15s 太快：942px 行程 + 动态模糊下肉眼容易误读成「先右后左」；
   * 1.8s 是验收过的档位。验收台可用 ?spin= 或下拉实时对比。
   */
  spinMs: 1800,
  /** 滚动缓动：先快后急停 */
  spinEasing: 'cubic-bezier(0.15, 0.72, 0.18, 1)',
  /** 结果格**前面**垫的随机格数：越多滚得越久越有手感 */
  leadCells: 12,
  /** 结果格**后面**垫的随机格数：停格后填满右半屏，不能留白（至少 2 格） */
  tailCells: 6,
  /** 单格宽度 = 行宽 × 该系数（3.3 格同屏） */
  cellRatio: 0.3,
  /** 滚动期模糊。⚠ 行高只有 ~33px，6px 会把图标糊没；3px 在这个尺度刚好 */
  blurPx: 3,
  /** 底槽切换交叉淡化 */
  bandFadeMs: 300,
  /** 停格光晕爆发 */
  burstMs: 620,
  /** 拉杆下拉 / 触底 / 回弹。pressPx 由组件写进 `--slot-press` */
  armMs: 130,
  pressMs: 60,
  pressPx: 22,
  releaseMs: 460,
  releaseEasing: 'cubic-bezier(0.25, 1.5, 0.5, 1)',
  /** 相邻两行的起转间隔 */
  staggerMs: 260
}

/**
 * 物品品类 → 图标。五张线稿：飞剑 / 丹瓶 / 古籍 / 灵材 / 凡俗。
 * **凡俗档（currency）走 `mortal`**，其余未登记品类仍退回古籍。
 */
const ICON_OF_CATEGORY = { 灵器: 'sword', 丹药: 'pill', 符箓: 'book', 灵材: 'material' }

/** 一抽落在哪个图标上 */
export const slotIconKindOfEntry = entry => {
  if (!entry || entry.kind === 'currency') return 'mortal'
  return ICON_OF_CATEGORY[entry.category] || 'book'
}

/** 一抽点亮哪一行（未知档退灰档，和队列清洗同口径） */
export const slotRowTierOfEntry = entry =>
  SLOT_TIERS.includes(entry?.tier) ? entry.tier : 'gray'

/** 结果条上的主标题 */
export const slotEntryTitleOf = entry => {
  if (!entry) return ''
  return entry.name || entry.category || ''
}

/** 结果条上的副标题 */
export const slotEntryNoteOf = entry => {
  if (!entry) return ''
  if (entry.kind === 'currency') return `凡俗 · ${Number(entry.amount) || 0} 大子`
  const meta = LOTTERY_TIER_META[entry.tier]
  return `${meta?.name || SLOT_TIER_LABEL[entry.tier] || ''}档 · ${entry.category || ''}`
}
