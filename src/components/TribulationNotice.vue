<template>
  <!--
    渡劫首次资格文案弹窗（批次 26 · 段 4，《模块解锁方针》§四 第 3 档第六类「渡劫资格」）。

    ⚠ **暂停时钟**：`endgame.syncTribulationPrompt()` 里 `pauseClockForEvent('tribulationPrompt')`，
      关窗走 `endgame.closeTribulationNotice()` 恢复。金丹 168× 下不暂停，读完文案已过去很多游戏天。
    ⚠ **可关，但只有一个出口**：「前往主界面」，无 X / ESC / 遮罩关闭。
    ⚠ **一辈子一次**：打开瞬间已落 `endgame.promptSeen = true` 并 `force` 写盘；挂在全局 `App.vue`。
  -->
  <n-modal
    :show="visible"
    preset="card"
    :title="texts.noticeTitle"
    :closable="false"
    :mask-closable="false"
    :close-on-esc="false"
    :style="{ maxWidth: '92vw', width: '560px' }"
    class="tribulation-notice"
  >
    <div class="tribulation-notice-body">
      <p class="lead">{{ texts.noticeBody }}</p>
      <p class="hint">「渡劫」入口将常驻主界面顶部，可随时整备。此战无论胜负，此档终局。</p>
    </div>
    <template #footer>
      <div class="tribulation-notice-footer">
        <n-button type="primary" @click="goMain">{{ texts.noticeAction }}</n-button>
      </div>
    </template>
  </n-modal>
</template>

<script setup>
  import { computed, onUnmounted } from 'vue'
  import { useRouter, useRoute } from 'vue-router'
  import { usePlayerStore } from '../stores/player'
  import { TRIBULATION_TEXTS } from '../plugins/tribulation'

  const playerStore = usePlayerStore()
  const router = useRouter()
  const route = useRoute()
  const texts = TRIBULATION_TEXTS

  const visible = computed(() => !!playerStore.tribulationNoticeVisible)

  const goMain = () => {
    playerStore.closeTribulationNotice()
    if (route.path !== '/') router.push('/')
  }

  // HMR / 极端卸载兜底：只释放自己持有的时钟暂停键，不动其它事件暂停；state 若仍为打开，下一 tick 看门狗会补持有。
  onUnmounted(() => {
    playerStore.resumeClockFromEvent('tribulationPrompt')
  })
</script>

<style scoped>
  .tribulation-notice {
    background: var(--ui-surface);
  }

  .tribulation-notice-body {
    padding: 4px 2px 0;
  }

  .lead {
    margin: 0 0 14px;
    font-size: 15px;
    line-height: 1.9;
    color: var(--ui-ink);
  }

  .hint {
    margin: 0;
    padding-top: 12px;
    border-top: 1px solid var(--ui-line);
    font-size: 13px;
    line-height: 1.7;
    color: var(--ui-ink-sub);
  }

  .tribulation-notice-footer {
    display: flex;
    justify-content: flex-end;
  }
</style>
