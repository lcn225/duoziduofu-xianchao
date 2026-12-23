<template>
  <!--
    「飞鹰门议事」弹窗（2026-11-22 S2 · 引导触点 3）—— 第 3 档居中弹窗。
    「模块解锁」是四类之一，所以不新增档位。
    ⚠ **不暂停时钟**（不进 `PAUSE_ROUTES`）；遮罩 / ESC / 「稍后」都能关。
    ⚠ 只弹一次：标记存在存档 `faction.unlockNoticeShown`，老档在读档归一化里静默置 true。
    ⚠ 只报「门主召集议事」，玩法说明放在进入飞鹰门后的页面里（剧情上桂冈先入飞鹰门、后受封乡侯）。
      传讯渠道按原作分流：建了迅风鸦巢舍 → 纸卷；没建 → 郑婉口头传话。
  -->
  <n-modal
    :show="open"
    preset="card"
    title="飞鹰门 · 议事"
    :closable="true"
    :mask-closable="true"
    :close-on-esc="true"
    :style="{ maxWidth: '92vw', width: '400px' }"
    class="faction-unlock-notice"
    @update:show="open = $event"
  >
    <div class="fu-body">
      <p class="fu-title">{{ summonText }}</p>
    </div>
    <template #footer>
      <n-space justify="end">
        <n-button @click="open = false">稍后</n-button>
        <n-button type="primary" @click="go">前往飞鹰门</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup>
  import { computed, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { usePlayerStore } from '../stores/player'

  const playerStore = usePlayerStore()
  const router = useRouter()
  const route = useRoute()
  const open = ref(false)

  /** 传讯渠道跟着「迅风鸦巢舍」走：建好了由纸卷传令，否则由郑婉当面跑腿 */
  const summonText = computed(() =>
    Number(playerStore.estate?.buildings?.rookery) > 0
      ? '迅风鸦衔来一纸短笺：「门主有令，速赴山门议事堂。」'
      : '郑婉传话：「门主召集众位太保，即刻去议事堂合议。」'
  )

  const go = () => {
    open.value = false
    router.push('/faction')
  }

  watch(
    () => [playerStore.factionUnlocked, playerStore.sessionHydrated],
    ([unlocked, hydrated]) => {
      // 读档完成前 factionUnlocked 恒 false；读档后老档已在归一化里把标记置 true。
      // 两个值一起监听：deepMerge 与 `sessionHydrated = true` 不在同一个微任务里落地。
      if (!unlocked || !hydrated) return
      if (playerStore.faction?.unlockNoticeShown) return
      playerStore.markFactionUnlockNotified()
      // 本人正停在飞鹰门页时不弹（页面本身就是最完整的引导）
      if (route.path !== '/faction') open.value = true
    },
    { immediate: true }
  )
</script>

<style scoped>
  .faction-unlock-notice {
    background: var(--ui-surface);
  }

  .fu-title {
    margin: 0;
    font-size: 14px;
    line-height: 1.8;
    color: var(--ui-ink);
  }
</style>
