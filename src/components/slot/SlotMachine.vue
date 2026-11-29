<!--
  气运轮盘 · 老虎机（M0，2026-11-28）

  交互模型照**原作第 103 章**：九行 = 九档（自下而上 灰→彩），旁边一根拉杆；
  哪一档亮了，拉杆一拉就从下往上依次转，各停在各自的图案上。

  · 纯presentational：不碰 store。父组件点 `lever` 事件后自己抽，
    再把 `entries` 传给 `play()`（返回 Promise，等动画播完）。
  · 图标是白色 alpha 图层，用 `mask` 染成档位色 —— **不用 mix-blend-mode: screen**：
    项目有亮/暗两套主题，screen 在宣纸亮底上会把线稿洗没。
  · 动画只用 CSS + WAAPI（Web Animations API），没引任何动画库。
-->
<template>
  <div
    ref="stageEl"
    class="slot-stage"
    :class="{ 'is-busy': busy, 'is-compact': compact }"
    :style="{
      '--mw': `${machineWidth}px`,
      '--slot-blur': `${SLOT_CONFIG.blurPx}px`,
      '--slot-press': `${SLOT_CONFIG.pressPx}px`,
      '--slot-release': `${SLOT_CONFIG.releaseMs}ms`
    }"
  >
    <div class="slot-machine" ref="machineEl">
      <img class="slot-frame" :src="frameSrc" alt="" draggable="false" />

      <!-- 彩档外发光：放在 rows 之前 ⇒ 被档块盖住中心，只在档块外圈溢出，碰不到图标 -->
      <div v-if="rainbowRow.lit" class="slot-rainbow-glow" :style="rainbowGlowStyle" aria-hidden="true">
        <img class="slot-rainbow-halo is-a" :src="bandRainbow" alt="" draggable="false" />
        <img class="slot-rainbow-halo is-b" :src="bandRainbow" alt="" draggable="false" />
      </div>

      <div
        v-for="row in rows"
        :key="row.tier"
        class="slot-row"
        :class="{
          'is-lit': row.lit,
          'is-spinning': row.spinning,
          'is-dark-ink': row.darkInk,
          'is-sheen': !!row.sheen,
          'is-sheen-sweep': row.sheen?.kind === 'sweep',
          'is-sheen-iridescent': row.sheen?.kind === 'iridescent'
        }"
        :style="rowStyleOf(row)"
      >
        <img class="slot-row-dark" :src="bandDarkSrc" alt="" draggable="false" />
        <img class="slot-row-band" :src="row.bandSrc" alt="" draggable="false" />
        <!-- 底槽呼吸（红/暗金/彩）：夹在底槽与图标之间，只让云纹流动，不糊图标 -->
        <div
          v-if="row.sheen"
          class="slot-sheen"
          aria-hidden="true"
          :style="{ '--sheen-ms': `${row.sheen.ms}ms`, '--sheen-delay': `${row.sheen.delayMs}ms` }"
        />

        <!-- 彩档内发光：在图标之下、档块之上 ⇒ 档块在发光，但图标永远压在最上面 -->
        <div v-if="row.sheen?.kind === 'iridescent'" class="slot-inner-halo" aria-hidden="true">
          <img :src="bandRainbow" alt="" draggable="false" />
        </div>

        <div class="slot-track" :ref="el => setTrackEl(row.tier, el)">
          <div class="slot-strip" :style="{ '--cell-w': `${row.cellW}px` }">
            <span v-for="(cell, index) in row.cells" :key="index" class="slot-cell" :style="{ '--halo': tierColorOf(row.tier) }">
              <b class="slot-halo" aria-hidden="true" />
              <i class="slot-icon" :style="iconStyleOf(row.tier, cell.kind)" />
            </span>
          </div>
        </div>

        <div class="slot-fade" />
        <div class="slot-burst" :ref="el => setBurstEl(row.tier, el)" :style="{ '--burst': tierColorOf(row.tier) }" />
      </div>
    </div>

    <!-- 拉杆：底座拆成「后半 + 前半」两层，拉杆夹在中间。
         杆身在孔洞上方露出来、越过孔洞前缘后被前半层挡住 ⇒ 看起来是插进孔里，不是站在底座背后。 -->
    <div class="slot-rig">
      <img class="slot-base slot-base-back" :src="baseSrc" alt="" draggable="false" />
      <div class="slot-lever" :class="leverClass">
        <img :src="leverSrc" alt="" draggable="false" />
        <button class="slot-lever-hit" type="button" :aria-label="pending > 0 ? `拉杆，待抽 ${pending} 次` : '暂无可抽次数'" @click="onLeverClick" />
      </div>
      <img class="slot-base slot-base-front" :src="baseSrc" alt="" draggable="false" />
    </div>

    <!-- 物品飞出（批次 5.3）：用克隆层把停格的图标抛出机柜，原行里仍留着结果 -->
    <div
      v-for="floater in floaters"
      :key="floater.id"
      class="slot-floater"
      :style="floater.style"
      :ref="el => setFloaterEl(floater.id, el)"
    >
      <i class="slot-icon" :style="{ ...iconStyleOf(floater.tier, floater.kind), aspectRatio: 'auto', width: '100%', height: '100%' }" />
    </div>
  </div>
</template>

<script setup>
  import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
  import {
    SLOT_BAND_INK,
    SLOT_CONFIG,
    SLOT_DARK_INK_TIERS,
    SLOT_ROW_RECTS,
    SLOT_SHEEN_TIERS,
    SLOT_TIERS,
    slotIconKindOfEntry,
    slotRowTierOfEntry
  } from '../../plugins/slotMachine.js'

  import frameSrc from '../../assets/slot/frame.webp'
  import bandDarkSrc from '../../assets/slot/band-dark.webp'
  import leverSrc from '../../assets/slot/lever.webp'
  import baseSrc from '../../assets/slot/lever-base.webp'
  import iconPill from '../../assets/slot/icon-pill.webp'
  import iconBook from '../../assets/slot/icon-book.webp'
  import iconSword from '../../assets/slot/icon-sword.webp'
  import iconMaterial from '../../assets/slot/icon-material.webp'
  import iconMortal from '../../assets/slot/icon-mortal.webp'
  import bandGray from '../../assets/slot/band-gray.webp'
  import bandWhite from '../../assets/slot/band-white.webp'
  import bandGreen from '../../assets/slot/band-green.webp'
  import bandBlue from '../../assets/slot/band-blue.webp'
  import bandPurple from '../../assets/slot/band-purple.webp'
  import bandGold from '../../assets/slot/band-gold.webp'
  import bandDarkgold from '../../assets/slot/band-darkgold.webp'
  import bandRed from '../../assets/slot/band-red.webp'
  import bandRainbow from '../../assets/slot/band-rainbow.webp'

  const props = defineProps({
    /** 待抽次数：只用来显示拉杆旁的计数 / 禁用拉杆 */
    pending: { type: Number, default: 0 },
    /** 紧凑模式（窄屏 / 嵌入式） */
    compact: { type: Boolean, default: false },
    /** 单行滚动时长（ms）；默认走 `SLOT_CONFIG.spinMs`，验收台可用 ?spin= 放慢对比 */
    spinMs: { type: Number, default: SLOT_CONFIG.spinMs }
  })

  const emit = defineEmits(['lever', 'sound'])

  /**
   * 音效接口（批次 5.4）。项目里还没有音频系统，这里只发事件：
   * 父组件监听 `@sound` 就能接 `playAudio('lever')` / `playAudio('ding')`，
   * 不需要动动画层。M1 接音源时不用再改组件。
   */
  const playAudio = name => emit('sound', name)

  // 宽高比 = 构建产物（`icon-*.webp`）的实际像素比 —— 不然 mask contain 会在框里留白边
  const ICON_SRC = { pill: iconPill, book: iconBook, sword: iconSword, material: iconMaterial, mortal: iconMortal }
  const ICON_ASPECT = { pill: '0.948', book: '1.024', sword: '1.191', material: '0.828', mortal: '1.718' }
  const BAND_SRC = {
    gray: bandGray,
    white: bandWhite,
    green: bandGreen,
    blue: bandBlue,
    purple: bandPurple,
    gold: bandGold,
    darkgold: bandDarkgold,
    red: bandRed,
    rainbow: bandRainbow
  }

  // ---------------------------------------------------------------------------
  // 尺寸
  // ---------------------------------------------------------------------------
  // 宽度由配置定死（`--mw` 同时喂给 CSS 的 calc）；组件只量每行轨道的实际宽度
  const machineWidth = computed(() => (props.compact ? SLOT_CONFIG.compactWidth : SLOT_CONFIG.machineWidth))
  const machineEl = ref(null)
  const stageEl = ref(null)
  let resizeObserver = null

  const measure = () => {
    for (const row of rows) {
      const track = trackEls.get(row.tier)
      if (track) row.cellW = Math.round(track.clientWidth * SLOT_CONFIG.cellRatio)
    }
  }

  // ---------------------------------------------------------------------------
  // 九行
  // ---------------------------------------------------------------------------
  const RANDOM_KINDS = ['sword', 'pill', 'book', 'material', 'mortal']
  const randomKind = () => RANDOM_KINDS[Math.floor(Math.random() * RANDOM_KINDS.length)]

  // 画面顺序 = 自下而上的档位反过来：第一项（最上面）是彩档
  const rows = reactive(
    [...SLOT_TIERS].reverse().map((tier, index) => ({
      tier,
      rect: SLOT_ROW_RECTS[index],
      lit: false,
      spinning: false,
      // 亮底槽档位（白/金/彩）用深色线稿，光晕不能压暗色内衬，否则图标被自己的暗底吃掉
      darkInk: SLOT_DARK_INK_TIERS.has(tier),
      // 底槽呼吸（红/暗金/彩）：逐档配置（时长 / 相位 / 类型），见 `.slot-sheen`
      sheen: SLOT_SHEEN_TIERS[tier] || null,
      bandSrc: BAND_SRC[tier],
      // 未点亮的行**不放图标**：机器熄着的时候九行应该是空的（原作里没抽到就没有图案）
      cells: [],
      cellW: 60
    }))
  )
  const rowByTier = Object.fromEntries(rows.map(row => [row.tier, row]))

  // 彩档外发光：用同一行矩形定位一个独立层（在 `.slot-machine` 里，不受 row 的 overflow 裁切）
  const rainbowRow = rowByTier.rainbow
  const rainbowGlowStyle = {
    left: `${rainbowRow.rect.x * 100}%`,
    top: `${rainbowRow.rect.y * 100}%`,
    width: `${rainbowRow.rect.w * 100}%`,
    height: `${rainbowRow.rect.h * 100}%`
  }

  const rowStyleOf = row => ({
    left: `${row.rect.x * 100}%`,
    top: `${row.rect.y * 100}%`,
    width: `${row.rect.w * 100}%`,
    height: `${row.rect.h * 100}%`
  })

  /** 档位插画色（见 `SLOT_BAND_INK` 的注释：不跟主题走） */
  const tierColorOf = tier => SLOT_BAND_INK[tier] || SLOT_BAND_INK.gray

  /** 图标 = 档位色的 mask；`color` 是给 drop-shadow 的光晕用 */
  const iconStyleOf = (tier, kind) => {
    const url = ICON_SRC[kind] || ICON_SRC.book
    const ink = tierColorOf(tier)
    return {
      maskImage: `url(${url})`,
      WebkitMaskImage: `url(${url})`,
      aspectRatio: ICON_ASPECT[kind] || '1',
      background: ink,
      color: ink
    }
  }

  // ---------------------------------------------------------------------------
  // 元素引用
  // ---------------------------------------------------------------------------
  const trackEls = new Map()
  const burstEls = new Map()
  const setTrackEl = (tier, el) => {
    if (el) trackEls.set(tier, el)
    else trackEls.delete(tier)
  }
  const setBurstEl = (tier, el) => {
    if (el) burstEls.set(tier, el)
    else burstEls.delete(tier)
  }

  // ---------------------------------------------------------------------------
  // 拉杆
  // ---------------------------------------------------------------------------
  const leverState = ref('idle')
  const leverClass = computed(() => ({
    'is-arming': leverState.value === 'arming',
    'is-pressed': leverState.value === 'pressed',
    'is-release': leverState.value === 'release'
  }))

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const reducedMotion = () =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  /**
   * 状态机（批次 5.1）：`idle → arming → spinning → burst → reveal → … → idle`。
   * 外层只靠 `busy` 判断能不能点，这个字段给需要挂特写 / 音效的一侧用。
   */
  const phase = ref('idle')
  const busy = ref(false)
  let disposed = false

  const onLeverClick = () => {
    if (busy.value || props.pending <= 0) return
    emit('lever')
  }

  const pullLever = async () => {
    playAudio('lever')
    phase.value = 'arming'
    leverState.value = 'arming'
    await sleep(SLOT_CONFIG.armMs)
    leverState.value = 'pressed'
    await sleep(SLOT_CONFIG.pressMs)
  }

  const releaseLever = () => {
    leverState.value = 'release'
    setTimeout(() => {
      if (!disposed) leverState.value = 'idle'
    }, SLOT_CONFIG.releaseMs)
  }

  // ---------------------------------------------------------------------------
  // 单行滚动
  // ---------------------------------------------------------------------------
  const spinRow = async (row, kind) => {
    const track = trackEls.get(row.tier)
    if (!track) return
    const strip = track.firstElementChild
    if (!strip) return

    // 先把上一趟的位移 / 动画清干净。否则新内容会先在旧位移处画一帧、再跳回 0，
    // 看起来就像「先往右甩半圈，再开始往左转」——属于重开的残影，不是设计。
    strip.getAnimations().forEach(animation => animation.cancel())
    strip.style.transform = 'translateX(0px)'

    const cellW = Math.round(track.clientWidth * SLOT_CONFIG.cellRatio)
    row.cellW = cellW
    const lead = Array.from({ length: SLOT_CONFIG.leadCells }, () => ({ kind: randomKind() }))
    // 结果格后面也要垫格：停格时结果在正中，右半屏不能露白
    const tail = Array.from({ length: SLOT_CONFIG.tailCells }, () => ({ kind: randomKind() }))
    row.cells = [...lead, { kind }, ...tail]
    row.spinning = true
    phase.value = 'spinning'
    await nextTick()

    // 结果格中心搬到「轨道中心」；结果格前面有 lead 格，所以它的中心是 (lead + 0.5) 格
    const distance = (lead.length + 0.5) * cellW - track.clientWidth / 2
    const duration = reducedMotion() ? 200 : props.spinMs
    const animation = strip.animate(
      [{ transform: 'translateX(0px)' }, { transform: `translateX(${-distance}px)` }],
      { duration, easing: SLOT_CONFIG.spinEasing, fill: 'forwards' }
    )
    await animation.finished.catch(() => {})
    strip.style.transform = `translateX(${-distance}px)`
    animation.cancel()
    row.spinning = false
    phase.value = 'burst'
    burstOf(row)
    void flyOutOf(row, kind)
    await sleep(SLOT_CONFIG.staggerMs)
  }

  // ---------------------------------------------------------------------------
  // 物品飞出（批次 5.3）：克隆一层图标，从停格位置抛出去
  // ---------------------------------------------------------------------------
  const floaters = ref([])
  const floaterEls = new Map()
  let floaterSeq = 0
  const setFloaterEl = (id, el) => {
    if (el) floaterEls.set(id, el)
    else floaterEls.delete(id)
  }

  const flyOutOf = async (row, kind) => {
    const track = trackEls.get(row.tier)
    // 结果格不是最后一格（后面还有 tailCells 垫格），按 leadCells 索引取
    const cell = track?.firstElementChild?.children[SLOT_CONFIG.leadCells]
    const stage = stageEl.value
    if (!cell || !stage) return
    const rect = cell.getBoundingClientRect()
    const base = stage.getBoundingClientRect()
    // 宿主可能整台机器用 `transform: scale()` 缩放（背包页窄屏自适应）。
    // `getBoundingClientRect` 量的是**视觉**尺寸，而飞出层的 left/top 是**本地**坐标
    // ⇒ 按「视觉宽 / 布局宽」换算回本地，否则缩小后飞出位置和大小都会偏。
    const k = stage.offsetWidth ? base.width / stage.offsetWidth : 1
    const id = ++floaterSeq
    const size = Math.round(Math.max((rect.height / k) * 1.9, 40))
    floaters.value.push({
      id,
      tier: row.tier,
      kind,
      style: {
        left: `${(rect.left - base.left) / k + rect.width / k / 2}px`,
        top: `${(rect.top - base.top) / k + rect.height / k / 2}px`,
        width: `${size}px`,
        height: `${size}px`
      }
    })
    await nextTick()
    const el = floaterEls.get(id)
    const duration = reducedMotion() ? 0 : 560
    if (el && duration) {
      const animation = el.animate(
        [
          { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
          { transform: 'translate(-50%, -50%) translate(10px, -46px) scale(1.5)', opacity: 1, offset: 0.42 },
          { transform: 'translate(-50%, -50%) translate(-8px, -132px) scale(2.3)', opacity: 0 }
        ],
        // fill: forwards 必加：否则播完会回到初始态（原位置 opacity 1）再被移除，
        // 在下一档起转时闪一下
        { duration, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'forwards' }
      )
      await animation.finished.catch(() => {})
    }
    floaters.value = floaters.value.filter(floater => floater.id !== id)
  }

  /** 停格光晕：在图标位置放一下径向渐变 */
  const burstOf = row => {
    playAudio('ding')
    const el = burstEls.get(row.tier)
    if (!el) return
    const duration = reducedMotion() ? 0 : SLOT_CONFIG.burstMs
    if (!duration) return
    el.animate(
      [
        { opacity: 0.85, transform: 'translate(-50%, -50%) scale(0.55)' },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.9)' }
      ],
      { duration, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)' }
    )
  }

  // ---------------------------------------------------------------------------
  // 对外：播一次拉杆
  // ---------------------------------------------------------------------------
  const resetRows = () => {
    for (const row of rows) {
      const strip = trackEls.get(row.tier)?.firstElementChild
      if (strip) {
        strip.getAnimations().forEach(animation => animation.cancel())
        strip.style.transform = 'translateX(0px)'
      }
      row.lit = false
      row.spinning = false
      row.cells = []
    }
  }

  /**
   * 播一整趟：**先按 entries 点亮对应档位 → 拉杆 → 自下而上逐行滚动 / 停格**。
   * 原作第 103 章：拉杆之前对应档位就已经亮起，拉杆才是「开转」。
   * @param {Array} entries `pullLottery()` 返回的逐抽结果
   */
  const play = async entries => {
    if (busy.value || !Array.isArray(entries) || !entries.length) return
    if (disposed) return
    busy.value = true
    resetRows()
    await nextTick()

    const pendingRows = entries.map(entry => ({
      row: rowByTier[slotRowTierOfEntry(entry)] || rowByTier.gray,
      kind: slotIconKindOfEntry(entry)
    }))
    for (const item of pendingRows) item.row.lit = true
    await nextTick()
    // 让底槽交叉淡入先亮完，再拉杆
    await sleep(reducedMotion() ? 0 : SLOT_CONFIG.bandFadeMs)

    await pullLever()
    releaseLever()
    for (const item of pendingRows) {
      if (disposed) break
      await spinRow(item.row, item.kind)
    }
    if (!disposed) {
      phase.value = 'reveal'
      await sleep(reducedMotion() ? 0 : 420)
      phase.value = 'idle'
    }
    busy.value = false
  }

  // ---------------------------------------------------------------------------
  // 生命周期
  // ---------------------------------------------------------------------------
  onMounted(() => {
    // 九张底槽先解码，免得第一次点亮时闪一下白
    for (const src of Object.values(BAND_SRC)) {
      const img = new Image()
      img.src = src
    }
    measure()
    if (typeof ResizeObserver !== 'undefined' && machineEl.value) {
      resizeObserver = new ResizeObserver(() => measure())
      resizeObserver.observe(machineEl.value)
    }
    window.addEventListener('resize', measure)
  })

  onBeforeUnmount(() => {
    disposed = true
    resizeObserver?.disconnect()
    window.removeEventListener('resize', measure)
  })

  defineExpose({ play, reset: resetRows, phase })
</script>

<style scoped>
  .slot-stage {
    --mw: 440px;
    position: relative;
    display: inline-block;
    width: calc(var(--mw) + var(--mw) * 0.34);
    padding-right: calc(var(--mw) * 0.34);
    user-select: none;
  }

  .slot-machine {
    position: relative;
    width: var(--mw);
    height: calc(var(--mw) * 1.5);
  }

  .slot-frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  /* ---------- 单行：底槽 + 滚动轨道 ---------- */
  .slot-row {
    position: absolute;
    overflow: hidden;
    border-radius: calc(var(--mw) * 0.008);
    /* 扫光的 mix-blend-mode 只在本行内混合，别漏到框架 / 页面底 */
    isolation: isolate;
    /* 行内的云海左右渐隐交由 .slot-fade / mask 处理 */
  }

  /* 底槽图**保持原比例**，别再 `object-fit: fill`：
     底槽图约 5.85:1、槽约 9.5:1，纵向压扁会把彩云压成一半高。
     按宽度铺满、高度按原比例、垂直居中，超出行外的金边由 row 的 overflow 裁掉。 */
  .slot-row-dark,
  .slot-row-band {
    position: absolute;
    left: 0;
    top: 50%;
    width: 100%;
    height: auto;
    transform: translateY(-50%);
    pointer-events: none;
  }

  /* 未点亮：暗槽压一层，让整台机器像「熄着」 */
  .slot-row-dark {
    opacity: 0.62;
    filter: saturate(0.45) brightness(0.72);
  }

  /* 点亮：该档的底槽交叉淡入 */
  .slot-row-band {
    opacity: 0;
    transition: opacity 300ms ease;
  }

  .slot-row.is-lit .slot-row-band {
    opacity: 1;
  }

  .slot-row.is-lit {
    box-shadow: 0 0 14px -2px color-mix(in srgb, var(--ui-gold) 55%, transparent);
  }

  /* 底槽呼吸（v3.0 §2.3）：红 / 暗金 / 彩点亮后跑。三档时长 + 负延迟相位错开，不同步。
     红/暗金 = 白色高光扫过；彩 = 扩散型柔光团不规则流动 + 行外彩光（不是跑马灯）。
     只在 `SLOT_SHEEN_TIERS` 的行渲染；灰/白/绿/蓝/紫不动。 */
  .slot-sheen {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    opacity: 0;
    transition: opacity 500ms ease;
  }

  .slot-row.is-sheen .slot-sheen {
    mix-blend-mode: overlay;
  }

  /* 彩档也用 overlay：screen 叠在本身就很亮的彩虹底槽上会被推成白色、看不出彩光。
     overlay 的暗部会压暗、亮部会提亮，彩色带在亮底上才有「流动」的对比。 */
  .slot-row.is-sheen-iridescent .slot-sheen {
    mix-blend-mode: overlay;
  }

  .slot-sheen::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: -70%;
    width: 70%;
    will-change: transform, filter;
  }

  /* 时长 / 相位由每行的内联变量给（`SLOT_SHEEN_TIERS`） */
  .slot-row.is-lit.is-sheen .slot-sheen::before {
    animation-duration: var(--sheen-ms, 8000ms);
    animation-delay: var(--sheen-delay, 0ms);
    animation-timing-function: linear;
    animation-iteration-count: infinite;
  }

  /* 红 / 暗金：白色高光扫过（比之前粗、比之前亮） */
  .slot-row.is-lit.is-sheen-sweep .slot-sheen::before {
    animation-name: slot-sheen-sweep;
    background: linear-gradient(
      100deg,
      transparent 0%,
      rgba(255, 255, 255, 0.55) 38%,
      rgba(255, 255, 255, 0.98) 50%,
      rgba(255, 255, 255, 0.55) 62%,
      transparent 100%
    );
  }

  /* 彩：扩散型光团，不是跑马灯。两层柔光 blob 各自独立漂移 / 胀缩，时长不同 ⇒ 不规则流动。 */
  .slot-row.is-lit.is-sheen-iridescent .slot-sheen::before,
  .slot-row.is-lit.is-sheen-iridescent .slot-sheen::after {
    content: '';
    position: absolute;
    top: -60%;
    bottom: auto;
    width: 55%;
    height: 220%;
    border-radius: 50%;
    filter: blur(8px);
    will-change: transform, opacity;
  }

  .slot-row.is-lit.is-sheen-iridescent .slot-sheen::before {
    left: 6%;
    background: radial-gradient(50% 50% at 50% 50%, rgba(255, 50, 130, 0.9) 0%, rgba(255, 50, 130, 0) 72%);
    animation: slot-aurora-blob-a 7.5s ease-in-out infinite alternate;
  }

  .slot-row.is-lit.is-sheen-iridescent .slot-sheen::after {
    left: 52%;
    background: radial-gradient(50% 50% at 50% 50%, rgba(0, 205, 255, 0.85) 0%, rgba(0, 205, 255, 0) 72%);
    animation: slot-aurora-blob-b 10.5s ease-in-out infinite alternate;
  }

  .slot-row.is-lit.is-sheen .slot-sheen {
    opacity: 1;
  }

  /* 彩档整体：一层缓慢漂移的金 / 紫光场（背景），再叠透明度呼吸。
     和两个 blob 一起构成「扩散 + 不规则流动」，不靠横向平移。 */
  .slot-row.is-lit.is-sheen-iridescent .slot-sheen {
    background:
      radial-gradient(circle at 38% 52%, rgba(255, 200, 50, 0.5) 0%, transparent 58%),
      radial-gradient(circle at 64% 46%, rgba(150, 80, 255, 0.48) 0%, transparent 60%);
    background-size: 180% 180%;
    animation:
      slot-sheen-breathe 5.5s ease-in-out infinite alternate,
      slot-aurora-field 12s ease-in-out infinite alternate;
  }

  /* 彩档发光：拿底槽图本身做两层模糊放大的光晕，**盖在行上方**。
     形状贴着档块、颜色就是档块自己的彩云 ⇒ 读作「整块在发光」；
     放在上方所以不会再被不透明档块吃掉。两层模糊 / 相位不同 ⇒ 不规则流动。 */
  .slot-rainbow-glow {
    position: absolute;
    pointer-events: none;
    mix-blend-mode: screen;
  }

  .slot-rainbow-halo {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 100%;
    height: auto;
    transform: translate(-50%, -50%);
    will-change: transform, opacity, filter;
  }

  .slot-rainbow-halo.is-a {
    filter: blur(9px) saturate(1.7) brightness(1.55);
    animation: slot-rainbow-halo-a 5.5s ease-in-out -0.8s infinite alternate;
  }

  .slot-rainbow-halo.is-b {
    filter: blur(18px) saturate(2) brightness(1.7);
    animation: slot-rainbow-halo-b 8.5s ease-in-out -3.2s infinite alternate;
  }

  @keyframes slot-rainbow-halo-a {
    from {
      transform: translate(-50%, -50%) scale(1.01);
      opacity: 0.55;
    }
    to {
      transform: translate(-50%, -50%) scale(1.07);
      opacity: 0.9;
    }
  }

  @keyframes slot-rainbow-halo-b {
    from {
      transform: translate(-50%, -50%) scale(1.1);
      opacity: 0.35;
      filter: blur(18px) saturate(2) brightness(1.7) hue-rotate(0deg);
    }
    to {
      transform: translate(-50%, -50%) scale(1.03);
      opacity: 0.7;
      filter: blur(18px) saturate(2) brightness(1.7) hue-rotate(95deg);
    }
  }

  /* 彩档内发光：行内、图标之下 ⇒ 档块自己亮起来，图标始终压在最上层。
     彩档 icon 是深色线稿（`SLOT_DARK_INK_TIERS`），亮底反而让图标更清楚。 */
  .slot-inner-halo {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    mix-blend-mode: screen;
    opacity: 0;
    transition: opacity 320ms ease;
  }

  .slot-row.is-lit .slot-inner-halo {
    opacity: 1;
  }

  .slot-inner-halo img {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 100%;
    height: auto;
    transform: translate(-50%, -50%);
    filter: blur(6px) saturate(1.5) brightness(1.25);
    animation: slot-inner-halo-breathe 5.5s ease-in-out -0.8s infinite alternate;
    will-change: transform, opacity, filter;
  }

  @keyframes slot-inner-halo-breathe {
    from {
      transform: translate(-50%, -50%) scale(1);
      opacity: 0.5;
    }
    to {
      transform: translate(-50%, -50%) scale(1.05);
      opacity: 0.8;
    }
  }

  @keyframes slot-sheen-sweep {
    from {
      transform: translateX(0);
    }
    to {
      /* 70% 宽 × 243% ≈ 跑过整行再完全移出右侧 */
      transform: translateX(243%);
    }
  }

  @keyframes slot-aurora-field {
    from {
      background-position: 38% 52%, 64% 46%;
    }
    to {
      background-position: 60% 44%, 40% 58%;
    }
  }

  @keyframes slot-aurora-blob-a {
    0% {
      transform: translate(0, 0) scale(0.8);
      opacity: 0.45;
    }
    50% {
      transform: translate(16%, -12%) scale(1.18);
      opacity: 0.85;
    }
    100% {
      transform: translate(-12%, 9%) scale(1.32);
      opacity: 0.5;
    }
  }

  @keyframes slot-aurora-blob-b {
    0% {
      transform: translate(0, 0) scale(1.16);
      opacity: 0.5;
    }
    50% {
      transform: translate(-20%, 10%) scale(0.86);
      opacity: 0.8;
    }
    100% {
      transform: translate(11%, -9%) scale(1.26);
      opacity: 0.55;
    }
  }

  @keyframes slot-sheen-breathe {
    from {
      opacity: 0.62;
    }
    to {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .slot-row.is-lit.is-sheen-sweep .slot-sheen::before {
      animation: none;
      /* 静态停在行中，留一点高光，不跑动 */
      transform: translateX(121%);
    }
    /* 彩档：停掉漂移与呼吸，光团留在原位当静态彩光 */
    .slot-row.is-lit.is-sheen-iridescent .slot-sheen,
    .slot-row.is-lit.is-sheen-iridescent .slot-sheen::before,
    .slot-row.is-lit.is-sheen-iridescent .slot-sheen::after,
    .slot-row.is-lit.is-sheen-iridescent {
      animation: none;
    }
    .slot-row.is-lit.is-sheen .slot-sheen {
      opacity: 0.9;
    }
    /* 彩档光晕：停掉漂移 / 色相变化，留静态彩光 */
    .slot-rainbow-glow .slot-rainbow-halo {
      animation: none;
      opacity: 0.4;
    }
    .slot-inner-halo img {
      animation: none;
      opacity: 0.6;
    }
  }

  /* 滚动轨道：左右两端渐隐，让图标「隐入云海」 */
  .slot-track {
    position: absolute;
    inset: 0;
    overflow: hidden;
    -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 9%, #000 91%, transparent 100%);
    mask-image: linear-gradient(90deg, transparent 0%, #000 9%, #000 91%, transparent 100%);
  }

  .slot-strip {
    display: flex;
    align-items: center;
    height: 100%;
    will-change: transform;
    transition: filter 120ms ease;
  }

  .slot-row.is-spinning .slot-strip {
    filter: blur(var(--slot-blur, 3px));
  }

  .slot-cell {
    position: relative;
    flex: 0 0 var(--cell-w, 60px);
    width: var(--cell-w, 60px);
    height: 100%;
    display: grid;
    place-items: center;
  }

  /* 图标底衬：档位色径向光晕，压住云纹让线稿读得出来 */
  .slot-halo {
    position: absolute;
    width: 128%;
    aspect-ratio: 1;
    border-radius: 50%;
    pointer-events: none;
    /* 两层：内层暗牌让线稿在亮底槽上也读得出来，外层档位色光晕 */
    background:
      radial-gradient(closest-side, rgba(8, 10, 14, 0.5) 0%, rgba(8, 10, 14, 0.28) 55%, transparent 76%),
      radial-gradient(
        closest-side,
        color-mix(in srgb, var(--halo, transparent) 62%, transparent) 0%,
        color-mix(in srgb, var(--halo, transparent) 22%, transparent) 50%,
        transparent 74%
      );
    opacity: 0.95;
  }

  .slot-icon {
    position: relative;
    display: block;
    /* 行框 = 开孔全高（含上下沿暗边 + 金边），纸面内芯只占约 72%。
       图标撑满 100% 会顶到上下框线，按内芯高度收 ⇒ 四周留出呼吸位。 */
    height: 72%;
    mask-size: contain;
    mask-repeat: no-repeat;
    mask-position: center;
    -webkit-mask-size: contain;
    -webkit-mask-repeat: no-repeat;
    -webkit-mask-position: center;
    /* 深色描边 + 档位色光晕：浅色线稿压在亮底槽上也读得出来 */
    filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.8)) drop-shadow(0 0 3px currentColor);
    opacity: 0.92;
  }

  .slot-row.is-lit .slot-icon {
    opacity: 1;
    filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.8)) drop-shadow(0 0 6px currentColor);
  }

  /* 亮底槽 + 深色线稿：光晕改成浅色，图标描边改成浅色，别用暗底吞掉线稿 */
  .slot-row.is-dark-ink .slot-halo {
    background: radial-gradient(closest-side, rgba(255, 252, 240, 0.4) 0%, rgba(255, 252, 240, 0.14) 55%, transparent 76%);
  }

  .slot-row.is-dark-ink .slot-icon,
  .slot-row.is-dark-ink.is-lit .slot-icon {
    filter: drop-shadow(0 1px 0 rgba(255, 252, 240, 0.95)) drop-shadow(0 0 3px rgba(255, 252, 240, 0.7));
  }

  /* 轨道两侧再压一道暗边，避免图标贴在金色边框上 */
  .slot-fade {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(90deg, rgba(0, 0, 0, 0.35), transparent 14%, transparent 86%, rgba(0, 0, 0, 0.35));
    opacity: 0.5;
  }

  /* 停格光晕 */
  .slot-burst {
    position: absolute;
    left: 50%;
    top: 50%;
    /* 尺寸按行宽算会铺满整行；30% 才是「图标周围的一团光」 */
    width: 30%;
    aspect-ratio: 1;
    border-radius: 50%;
    pointer-events: none;
    opacity: 0;
    background: radial-gradient(closest-side, var(--burst, var(--ui-gold)) 0%, transparent 72%);
    mix-blend-mode: screen;
  }

  /* ---------- 拉杆 ----------
   * 坐标系：`.slot-rig` 铺满整个 stage（含右侧留白）。
   * 底座可见底边（图片底 99.31% 处）对齐主框架可见底边（图片底 96.67% 处），
   * ⇒ 底座盒子要抬起来 `(1 - 0.9667) - (1 - 0.9931) * 底座高`。
   * 素材按可见不透明度裁紧后：底座 560×289（宽高比 1.94），拉杆 120×800（宽高比 0.15）。
   * 拉杆中心 x = 底座孔洞中心 x（1.05 + 0.10/2 = 0.89 + 0.42/2 = 1.10 mw）。
   * 底座分前后两层，拉杆夹在中间：孔洞亮色前环缘在底座高 18%~24% 处，
   * 前半层从 18% 起裁 ⇒ 前环缘和正面一起挡住杆身，杆身在孔洞暗部（5%~16%）还看得见，
   * 到前环缘为止 ⇒ 视觉上是穿过环孔、被前环挡住。
   */
  .slot-rig {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .slot-lever {
    position: absolute;
    z-index: 2; /* 夹在底座后半（1）与前半（3）之间 */
    left: calc(var(--mw) * 1.05);
    bottom: calc(var(--mw) * 0.198);
    width: calc(var(--mw) * 0.1);
    pointer-events: auto;
    transform-origin: 50% 100%;
    transition:
      transform 130ms cubic-bezier(0.4, 0, 0.2, 1),
      filter 130ms ease;
  }

  .slot-lever img {
    display: block;
    width: 100%;
    pointer-events: none;
  }

  /* 发光宝石的点击区（卡片顶部约 26%） */
  .slot-lever-hit {
    position: absolute;
    left: 6%;
    top: 0;
    width: 88%;
    height: 26%;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
  }

  .slot-stage.is-busy .slot-lever-hit {
    cursor: default;
  }

  .slot-lever.is-arming,
  .slot-lever.is-pressed {
    transform: translateY(var(--slot-press, 22px)) scaleY(0.992);
    filter: brightness(0.72); /* 越往下越暗：模拟插进孔洞里的阴影 */
  }

  .slot-lever.is-pressed {
    transform: translateY(calc(var(--slot-press, 22px) * 1.12)) scale(1.02, 0.978);
    transition: transform 60ms ease-out;
  }

  .slot-lever.is-release {
    transform: translateY(0) scaleY(1);
    filter: brightness(1);
    transition:
      transform var(--slot-release, 460ms) cubic-bezier(0.25, 1.5, 0.5, 1),
      filter 300ms ease;
  }

  .slot-base {
    position: absolute;
    left: calc(var(--mw) * 0.89);
    /* 让「可见底边」与主框架可见底边同线，而不是图片盒子底边 */
    bottom: calc(var(--mw) * 0.0485);
    width: calc(var(--mw) * 0.42);
    pointer-events: none;
  }

  .slot-base-back {
    z-index: 1;
  }

  /* 前半层与后半层是同一张图：裁到「孔洞亮色前环缘」起（18%），
     让前环缘+正面挡住拉杆，接缝不可见（两层像素完全一致） */
  .slot-base-front {
    z-index: 3;
    clip-path: inset(18% 0 0 0);
  }

  /* 飞出层：克隆的图标，从停格位置抛向机柜外 */
  .slot-floater {
    position: absolute;
    z-index: 20;
    display: grid;
    place-items: center;
    pointer-events: none;
    transform: translate(-50%, -50%);
    will-change: transform, opacity;
  }

  .slot-floater .slot-icon {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
  }

  /* 窄屏宽度由 `SLOT_CONFIG.compactWidth` 经 `--mw` 内联喂进来 */
</style>
