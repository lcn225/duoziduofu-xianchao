<template>
  <!-- 挂机页快捷入口（2026-11-14 标签页重构 §3）：整个「屋舍图标 + 时间状态」块可点击，
       落点按当前 idleMode 决定。提示文案只说「挂机页」，避免把镇守叫成主页。
       2026-12-22 #33：原 🏠 emoji 太现代，换成国风屋舍线描（色走 --ui-jade）。 -->
  <div class="time-status-wrap">
    <n-tooltip trigger="hover" placement="bottom-end">
      <template #trigger>
        <div
          class="time-status"
          role="button"
          tabindex="0"
          :aria-label="tooltipText"
          @click="goIdlePage"
          @keydown.enter.prevent="goIdlePage"
          @keydown.space.prevent="goIdlePage"
        >
          <svg class="idle-home" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M3 11 L12 4 L21 11" />
            <path d="M5 10 V20 H19 V10" />
            <path d="M10 20 V14 H14 V20" />
          </svg>
          <n-space align="center" :size="8">
            <n-tag :type="tagType" size="small" :bordered="false" round>{{ label }}</n-tag>
            <span class="game-date">{{ gameDateText }}</span>
          </n-space>
        </div>
      </template>
      {{ tooltipText }}
    </n-tooltip>

    <!-- 鸦书图标（2026-12-24）：放在「回家」按钮旁，与建设蓝图鸦巢共用同一份鸦书清单 -->
    <n-tooltip v-if="hasRookery" trigger="hover" placement="bottom-end">
      <template #trigger>
        <button
          type="button"
          class="raven-entry"
          :aria-label="ravenTooltip"
          @click="openRavenArchiveModal"
        >
          <svg class="raven-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 6 H20 V18 H4 Z" />
            <path d="M4 7 L12 13 L20 7" />
          </svg>
          <span v-if="ravenUnread > 0" class="raven-dot" aria-label="有未读鸦书" />
        </button>
      </template>
      {{ ravenTooltip }}
    </n-tooltip>
  </div>
</template>

<script setup>
  import { useRoute, useRouter } from 'vue-router'
  import { usePlayerStore } from '../stores/player'
  // 日期/时刻的换算只此一份 —— 主界面「桂冈的一天」也读它（见 plugins/dayDate.js）
  import { formatGameDate } from '../plugins/dayDate'
  import {
    onRavenLetter,
    onRavenReadChange,
    openRavenArchiveModal,
    unreadRavenCount
  } from '../plugins/ravenPost.js'

  const route = useRoute()
  const router = useRouter()
  const playerStore = usePlayerStore()

  /** running | paused | paused_event */
  const timeState = computed(() => playerStore.gameClockState.state)

  const tagType = computed(() => {
    if (timeState.value === 'paused') return 'warning'
    if (timeState.value === 'paused_event') return 'error'
    return 'success'
  })

  const label = computed(() => {
    if (timeState.value === 'paused') return '⏸ 已暂停'
    if (timeState.value === 'paused_event') return '⏸ 事件处理中'
    return '▶ 推进中'
  })

  /** 游戏内日期刻度：节奏由 plugins/gameClock.js 的 SECONDS_PER_GAME_HOUR 决定 */
  const gameDateText = computed(() => formatGameDate(playerStore.gameClockState.currentTime))

  /** 三个挂机页：与 MainNav.vue 的 IDLE_PATHS 同口径（那边是导航落点，这里只读 idleMode） */
  const IDLE_LABELS = { garrison: '镇守', exploration: '探索', secretRealm: '秘境' }
  const IDLE_PATHS = { garrison: '/', exploration: '/exploration', secretRealm: '/dungeon' }

  const idleMode = computed(() =>
    IDLE_PATHS[playerStore.idleMode] ? playerStore.idleMode : 'garrison'
  )

  const tooltipText = computed(() => `返回挂机页（当前：${IDLE_LABELS[idleMode.value]}）`)

  const goIdlePage = () => {
    const path = IDLE_PATHS[idleMode.value]
    if (route.path !== path) router.push(path)
  }

  /** 鸦书入口：建起迅风鸦巢舍后出现，未读数量随 ravenPost 总线同步 */
  const hasRookery = computed(() => Number(playerStore.estate?.buildings?.rookery) > 0)
  const ravenUnread = ref(unreadRavenCount())
  const ravenTooltip = computed(() =>
    ravenUnread.value > 0 ? `鸦书 · ${ravenUnread.value} 封未读` : '鸦书 · 查看信件清单'
  )
  let offRaven = null
  let offRavenRead = null
  const syncRavenUnread = () => {
    ravenUnread.value = unreadRavenCount()
  }
  onMounted(() => {
    offRaven = onRavenLetter(syncRavenUnread)
    offRavenRead = onRavenReadChange(syncRavenUnread)
    syncRavenUnread()
  })
  onBeforeUnmount(() => {
    if (offRaven) offRaven()
    if (offRavenRead) offRavenRead()
  })
</script>

<style scoped>
  .time-status-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .time-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 2px 6px;
    border-radius: 6px;
    cursor: pointer;
    transition: background-color 0.18s;
  }

  .time-status:hover,
  .time-status:focus-visible {
    background: var(--ui-surface);
    outline: none;
  }

  .idle-home {
    width: 15px;
    height: 15px;
    stroke: var(--ui-jade);
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.85;
  }

  .game-date {
    font-size: 12px;
    opacity: 0.65;
    white-space: nowrap;
  }

  .raven-entry {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
    transition: background-color 0.18s, border-color 0.18s;
  }

  .raven-entry:hover,
  .raven-entry:focus-visible {
    background: var(--ui-surface);
    border-color: var(--ui-line);
    outline: none;
  }

  .raven-icon {
    width: 15px;
    height: 15px;
    stroke: var(--ui-jade);
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.85;
  }

  .raven-dot {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ui-cinnabar);
  }
</style>
