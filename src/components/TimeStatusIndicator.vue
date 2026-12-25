<template>
  <!-- 顶栏「屋舍 + 时间状态 + 日期」块。
       2026-12-24：取消按页面自动暂停后，交互拆成两个按钮 ——
         · 屋舍按钮：回当前挂机页（镇守 / 探索 / 秘境，同 MainNav.vue 的 IDLE_PATHS）
         · 小标签按钮：手动暂停 / 继续推进（会话级，刷新页面恢复推进）
         · 日期只读；事件处理中（弹窗未关）标签不可点。 -->
  <div class="time-status-wrap">
    <n-tooltip trigger="hover" placement="bottom-end">
      <template #trigger>
        <button type="button" class="idle-home-btn" :aria-label="tooltipText" @click="goIdlePage">
          <svg class="idle-home" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M3 11 L12 4 L21 11" />
            <path d="M5 10 V20 H19 V10" />
            <path d="M10 20 V14 H14 V20" />
          </svg>
        </button>
      </template>
      {{ tooltipText }}
    </n-tooltip>

    <n-tooltip trigger="hover" placement="bottom-end">
      <template #trigger>
        <button
          type="button"
          class="time-tag-btn"
          :class="{ 'is-locked': isEventPaused }"
          :aria-label="pillTooltip"
          :aria-pressed="isManualPaused"
          @click="toggleManualPause"
        >
          <n-tag :type="tagType" size="small" :bordered="false" round>{{ label }}</n-tag>
        </button>
      </template>
      {{ pillTooltip }}
    </n-tooltip>

    <span class="game-date">{{ gameDateText }}</span>

    <!-- 鸦书图标（2026-12-24）：放在「回家」按钮旁，与建设蓝图鸦巢共用同一份鸦书清单；
         2026-12-25 玩家反馈：信封太现代，改为乌鸦剪影 -->
    <n-tooltip v-if="hasRookery" trigger="hover" placement="bottom-end">
      <template #trigger>
        <button
          type="button"
          class="raven-entry"
          :aria-label="ravenTooltip"
          @click="openRavenArchiveModal"
        >
          <svg class="raven-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M22.6 8 L17.6 6.6 C16.8 5.2 15.2 4.6 13.8 5.2 C12.6 5.7 11.8 6.8 11.4 8.2 L6.8 12.8 L2.2 19.4 L8.2 17.2 C9 18 10 18.4 11 18.4 C13.6 18.4 15.8 16.6 16.6 13.8 L17 9.2 Z"
            />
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
  import { openRavenArchiveModal } from '../plugins/ravenPost.js'

  const route = useRoute()
  const router = useRouter()
  const playerStore = usePlayerStore()

  /** running | paused（手动暂停） | paused_event（事件处理中） */
  const timeState = computed(() => playerStore.gameClockState.state)
  const isManualPaused = computed(() => timeState.value === 'paused')
  const isEventPaused = computed(() => timeState.value === 'paused_event')

  const tagType = computed(() => {
    if (isManualPaused.value) return 'warning'
    if (isEventPaused.value) return 'error'
    return 'success'
  })

  const label = computed(() => {
    if (isManualPaused.value) return '⏸ 已暂停'
    if (isEventPaused.value) return '⏸ 事件处理中'
    return '▶ 推进中'
  })

  /** 点小标签：手动暂停 ↔ 继续；事件处理中由 action 内部忽略 */
  const toggleManualPause = () => {
    playerStore.toggleClockManualPause()
  }

  const pillTooltip = computed(() => {
    if (isEventPaused.value) return '事件处理中（处理完自动恢复推进）'
    if (isManualPaused.value) return '已手动暂停 · 点击继续推进'
    return '运行中 · 点击手动暂停'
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

  /** 鸦书入口（2026-12-24 落盘邮箱）：建起迅风鸦巢舍后出现，未读数直接读 store（刷新后仍在） */
  const hasRookery = computed(() => Number(playerStore.estate?.buildings?.rookery) > 0)
  const ravenUnread = computed(() => playerStore.ravenUnreadCount)
  const ravenTooltip = computed(() =>
    ravenUnread.value > 0 ? `鸦书 · ${ravenUnread.value} 封未读` : '鸦书 · 查看信件清单'
  )
</script>

<style scoped>
  .time-status-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .idle-home-btn,
  .time-tag-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    border: none;
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
    transition: background-color 0.18s;
  }

  .idle-home-btn:hover,
  .idle-home-btn:focus-visible,
  .time-tag-btn:hover:not(.is-locked),
  .time-tag-btn:focus-visible {
    background: var(--ui-surface);
    outline: none;
  }

  .time-tag-btn.is-locked {
    cursor: default;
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
    width: 16px;
    height: 16px;
    fill: var(--ui-jade);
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
