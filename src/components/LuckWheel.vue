<template>
  <!--
    气运轮盘（诞生抽奖）—— 背包页与宝匣并列。
    真源：《模块二》§6.0.2 · 《产出登记表》R74。

    2026-11-29 上线老虎机：九行 = 九档转轴（照原作第 103 章），拉杆一拉、
    自下而上逐行停格。机器本身是纯表现层（`components/slot/SlotMachine.vue`），
    这里负责：抽（store）→ 播动画 → 把结果列在侧栏。

    口径不变：≤5 抽逐条播动画、>5 抽不播动画直接按品阶降序汇总；
    抽数在出生瞬间锁定（离线只累计、不自动抽），本页只消费队列。
  -->
  <div class="wheel-stack">
    <div class="zone">
      <div class="zone-head">
        <div class="zone-title">气运轮盘</div>
        <n-space :size="8" align="center">
          <!-- 开发期直达模拟台 / 验收台（构建时 `import.meta.env.DEV` 为 false，整段不渲染） -->
          <n-button v-if="isDev" size="tiny" quaternary @click="goLab">模拟台（开发）</n-button>
          <n-button v-if="isDev" size="tiny" quaternary @click="goSlotLab">老虎机验收台（开发）</n-button>
        </n-space>
      </div>
      <div class="zone-body">
        <div class="wheel-summary">
          <span class="wheel-total">待抽 {{ pending }} 次</span>
          <n-tag v-for="row in summaryRows" :key="row.tier" size="small" :class="row.tone">
            {{ row.name }}档 ×{{ row.count }}
          </n-tag>
          <span v-if="!summaryRows.length" class="wheel-dim">还没有待抽的次数</span>
        </div>

        <!-- 老虎机 + 结果侧栏。窄屏（容器 < 880px）自动竖排，机器按容器宽度等比缩放。 -->
        <div ref="fitEl" class="wheel-lottery" :class="{ 'is-wide': wideLayout }">
          <div class="wheel-stage-wrap" :style="wrapStyle">
            <div class="wheel-stage" :style="stageStyle">
              <SlotMachine ref="machineRef" :pending="pending" :compact="compact" @lever="onLever" />
            </div>
          </div>

          <div class="wheel-result-panel">
            <div class="wheel-result-head">
              <span class="wheel-result-title">本次结果</span>
              <n-tag v-if="showResults && wheelResult" size="small" type="primary" :bordered="false">
                {{ wheelResult.animated ? `${wheelResult.draws} 抽` : `连抽 ${wheelResult.draws} 次 · 已汇总` }}
              </n-tag>
              <span v-else-if="spinning" class="wheel-dim">开奖中…</span>
            </div>

            <div v-if="showResults && resultTiles.length" class="wheel-grid">
              <div
                v-for="tile in resultTiles"
                :key="tile.key"
                class="wheel-tile"
                :class="tile.tone"
                :style="{ animationDelay: `${tile.delay}ms` }"
              >
                <span class="wheel-tile-name">{{ tile.name }}</span>
                <span v-if="tile.count > 1" class="wheel-tile-count">×{{ tile.count }}</span>
                <span v-if="tile.note" class="wheel-tile-note">{{ tile.note }}</span>
              </div>
            </div>
            <n-empty v-else-if="!spinning" description="拉一下拉杆开抽" />

            <p v-if="showResults && !wheelResult?.animated" class="wheel-hint wheel-dim">
              超过 5 抽不播动画，已按品阶降序汇总；灰档已直接折成凡俗货币。
            </p>
            <p v-else-if="showResults" class="wheel-hint wheel-dim">
              按出生顺序逐条开出；灰档已直接折成凡俗货币。
            </p>
            <p v-else class="wheel-hint wheel-dim">
              待抽 ≤ 5 次时拉杆逐档开奖；超过 5 次直接汇总，不播动画。
            </p>
          </div>
        </div>

        <p class="wheel-hint">
          每诞生一名子嗣（含孙辈）+1 抽（灰档）；每达成一个子嗣成就再 +1 抽、档位依次上抬
          （灰 → 白 → 绿 → 蓝 → 紫封顶）。抽数在出生瞬间锁定，离线只累计、不自动抽。
        </p>
        <p class="wheel-hint wheel-dim">
          灰档为纯凡俗物品，抽到即折 30 大子；白起档正常入背包。
          万子、千灵根子嗣当前可能不可达（人口上限与灵根率所致），不是故障。
        </p>
      </div>
    </div>

    <div class="zone">
      <div class="zone-head">
        <div class="zone-title">最近诞生</div>
        <span class="wheel-dim">抽数是怎么来的 · 凡人俗名按本房排行 + 本房惯用后缀，跨房可重名，房号用来区分</span>
      </div>
      <div class="zone-body">
        <div v-if="recentRows.length" class="wheel-recent">
          <div v-for="row in recentRows" :key="row.key" class="wheel-recent-row">
            <span class="wheel-recent-name">{{ row.name || '无名' }}</span>
            <span class="wheel-recent-ach">{{ row.achievementsText || '无新成就' }}</span>
            <span class="wheel-recent-draws">+{{ row.draws }} 抽</span>
          </div>
        </div>
        <n-empty v-else description="还没有子嗣诞生" />
      </div>
    </div>
  </div>
</template>

<script setup>
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useMessage } from 'naive-ui'
  import { useRouter } from 'vue-router'
  import { usePlayerStore } from '../stores/player'
  import SlotMachine from './slot/SlotMachine.vue'
  import { SLOT_CONFIG } from '../plugins/slotMachine.js'
  import { LOTTERY_TIERS, LOTTERY_TIER_META } from '../plugins/lottery.js'
  import { itemColorClassOf } from '../plugins/tiers.js'
  // #8（2026-11-26）：灵材藏成色文字（品阶色仍由 `itemColorClassOf` 给）
  import { surfaceNameOf } from '../plugins/items.js'
  import { offspringAchievementNameOf } from '../plugins/offspringAchievements.js'

  const playerStore = usePlayerStore()
  const message = useMessage()
  const router = useRouter()
  const isDev = import.meta.env.DEV
  const goLab = () => router.push('/lottery-lab')
  const goSlotLab = () => router.push('/slot-lab')

  const pending = computed(() => playerStore.lotteryPendingCount)
  const summary = computed(() => playerStore.lotteryQueueSummary)

  const summaryRows = computed(() =>
    LOTTERY_TIERS.map(tier => ({
      tier,
      name: LOTTERY_TIER_META[tier].name,
      count: Number(summary.value?.[tier]) || 0,
      tone: `ui-tier-${tier}`
    })).filter(row => row.count > 0)
  )

  const recentRows = computed(() =>
    (playerStore.lottery?.recent || []).map((row, index) => ({
      key: `${row.at}-${index}`,
      name: row.displayName || row.name,
      draws: Number(row.draws) || 0,
      achievementsText: (row.achievements || []).map(offspringAchievementNameOf).join(' · ')
    }))
  )

  // ---------------------------------------------------------------------------
  // 老虎机尺寸：按容器宽度等比缩放（机器内部仍按 `--mw` 的原始像素量轨道）
  // ---------------------------------------------------------------------------
  const machineRef = ref(null)
  const fitEl = ref(null)
  const fitWidth = ref(0)
  let fitObserver = null

  const compact = computed(() => fitWidth.value > 0 && fitWidth.value < 560)
  const machineWidth = computed(() => (compact.value ? SLOT_CONFIG.compactWidth : SLOT_CONFIG.machineWidth))
  // 机器宽高：`SlotMachine` 的舞台宽 = 机身 + 拉杆留白（34%），高 = 机身 × 1.5
  const stageW = computed(() => machineWidth.value * 1.34)
  const stageH = computed(() => machineWidth.value * 1.5)
  /** 宽屏 = 机器 + 结果侧栏并排；结果栏预留 280px + 间距 */
  const wideLayout = computed(() => fitWidth.value >= 880)
  const availableWidth = computed(() => {
    const width = fitWidth.value || stageW.value
    return wideLayout.value ? width - 280 - 24 : width
  })
  const scale = computed(() => Math.max(0.5, Math.min(1, availableWidth.value / stageW.value)))
  const stageStyle = computed(() => ({ transform: `scale(${scale.value})`, transformOrigin: 'top left' }))
  const wrapStyle = computed(() => ({
    width: `${stageW.value * scale.value}px`,
    height: `${stageH.value * scale.value}px`
  }))

  onMounted(() => {
    if (typeof ResizeObserver === 'undefined' || !fitEl.value) return
    fitObserver = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect?.width
      if (width) fitWidth.value = width
    })
    fitObserver.observe(fitEl.value)
    fitWidth.value = fitEl.value.clientWidth || 0
  })

  onBeforeUnmount(() => {
    fitObserver?.disconnect()
    fitObserver = null
  })

  // ---------------------------------------------------------------------------
  // 抽奖 → 播动画 → 结果列表
  // ---------------------------------------------------------------------------
  const wheelResult = ref(null)
  /** 结果在动画播完后才显出来，转轴期间不剧透 */
  const showResults = ref(false)
  const spinning = ref(false)

  const TIER_TONE = { gray: 'ui-tier-gray', white: 'ui-tier-white', green: 'ui-tier-green', blue: 'ui-tier-blue', purple: 'ui-tier-purple' }
  const QUALITY_ORDER = { 下: 1, 中: 2, 上: 3, 极: 4 }

  /** 一条抽取记录 → 格子（名称 / 品阶 / 成色） */
  const tileOfEntry = entry => {
    if (entry.kind === 'currency') {
      return {
        name: entry.name,
        note: entry.amount === 30 ? '凡俗 · 折 30 大子' : '凡俗 · 金页子折现',
        tone: TIER_TONE.gray,
        tierRank: 0,
        qualityRank: 0
      }
    }
    const meta = LOTTERY_TIER_META[entry.tier] || { tier: 1 }
    return {
      // 灵材的成色是底材固有值，卡片只留名字（品阶色照旧）
      name: entry.item ? surfaceNameOf(entry.item) : entry.name,
      note: `${meta.tier} 阶 · ${entry.category || ''}`,
      tone: itemColorClassOf(meta.tier, entry.quality),
      tierRank: Number(meta.tier) || 0,
      qualityRank: QUALITY_ORDER[entry.quality] || 0
    }
  }

  const resultTiles = computed(() => {
    const entries = wheelResult.value?.entries || []
    if (!entries.length) return []
    // ≤5 抽：逐条按出生时间播放，不合并（结果在动画结束后一起显出，给一点错峰）
    if (wheelResult.value?.animated) {
      return entries.map((entry, index) => ({
        key: `one-${index}`,
        count: 1,
        delay: index * 70,
        ...tileOfEntry(entry)
      }))
    }
    // >5 抽：按「名称 + 品阶 + 成色」合并，品阶降序
    const map = new Map()
    for (const entry of entries) {
      const tile = tileOfEntry(entry)
      const key = `${tile.name}|${tile.tierRank}|${tile.qualityRank}`
      const found = map.get(key)
      if (found) found.count += 1
      else map.set(key, { key, count: 1, delay: 0, ...tile })
    }
    return [...map.values()].sort(
      (a, b) =>
        (b.tierRank || 0) - (a.tierRank || 0) ||
        (b.qualityRank || 0) - (a.qualityRank || 0) ||
        String(a.name).localeCompare(String(b.name))
    )
  })

  /**
   * 拉杆：**先抽（落账 + 清队列），再播结果**。
   * `pullLottery()` 同步返回逐抽结果；物品在返回前已入包，动画只是展示。
   * >5 抽按既定口径不播动画，直接列汇总。
   */
  const onLever = async () => {
    if (spinning.value) return
    const result = playerStore.pullLottery()
    if (!result.ok) {
      message.warning(result.message)
      return
    }
    wheelResult.value = result
    showResults.value = false
    if (!result.animated) {
      showResults.value = true
      return
    }
    if (!result.entries.length || !machineRef.value) {
      showResults.value = true
      return
    }
    spinning.value = true
    try {
      await machineRef.value.play(result.entries)
    } finally {
      spinning.value = false
      showResults.value = true
    }
  }
</script>

<style scoped>
  .wheel-stack {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .wheel-summary {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .wheel-total {
    font-weight: 700;
    color: var(--ui-ink);
  }

  .wheel-dim {
    color: var(--ui-ink-fade);
    font-size: 12.5px;
  }

  .wheel-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.7;
    color: var(--ui-ink-sub);
  }

  /* ---------- 老虎机 + 结果侧栏 ---------- */
  .wheel-lottery {
    display: flex;
    flex-direction: column;
    gap: 20px;
    width: 100%;
    /* 机器是主体，别被 .zone-body 的 column 压成窄条 */
    align-items: flex-start;
  }

  .wheel-lottery.is-wide {
    flex-direction: row;
    align-items: flex-start;
  }

  /* 竖排时机器居中（宽屏是左右并排，机器靠左） */
  .wheel-lottery:not(.is-wide) .wheel-stage-wrap {
    align-self: center;
  }

  .wheel-stage-wrap {
    flex: 0 0 auto;
    position: relative;
    overflow: visible;
  }

  /* 缩放用 transform（不改布局尺寸）：`SlotMachine` 量轨道读的是 clientWidth，不受影响 */
  .wheel-stage {
    position: absolute;
    left: 0;
    top: 0;
  }

  .wheel-result-panel {
    flex: 1 1 240px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .wheel-result-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .wheel-result-title {
    font-weight: 700;
    color: var(--ui-ink);
  }

  .wheel-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  /* 与宝匣结果同一种格子节奏：逐条显出 */
  .wheel-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 92px;
    padding: 12px 10px;
    border: 1px solid var(--ui-line);
    border-radius: var(--ui-radius);
    background: var(--ui-surface);
    animation: wheel-tile-in 0.35s ease both;
  }

  @keyframes wheel-tile-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  /* 颜色继承父层 `.ui-tier-*`（2026-11-25 #11：别再覆盖，否则品阶色失效） */
  .wheel-tile-name {
    font-weight: 600;
    font-size: 13px;
    text-align: center;
  }

  .wheel-tile-count {
    font-size: 12px;
    color: var(--ui-ink-sub);
  }

  /* 同上：成色 / 品阶色由父层 `.ui-tier-*` 给，这里只留字号与对齐 */
  .wheel-tile-note {
    font-size: 11.5px;
    text-align: center;
    opacity: 0.78;
  }

  /* ---------- 最近诞生 ---------- */
  .wheel-recent {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .wheel-recent-row {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding-bottom: 8px;
    border-bottom: 1px dashed var(--ui-line);
  }

  .wheel-recent-row:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }

  .wheel-recent-name {
    min-width: 96px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .wheel-recent-ach {
    flex: 1;
    font-size: 12.5px;
    color: var(--ui-ink-sub);
  }

  .wheel-recent-draws {
    font-size: 12.5px;
    color: var(--ui-gold);
    white-space: nowrap;
  }
</style>
