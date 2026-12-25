<!--
  渡劫终局 · 结局页（批次 26 · 段 3 占位，段 6 落地完整内容）

  段 3 只建路由与最小页面（路由锁需要一个可渲染组件）：
  展示当前档的结局标题（胜 = 渡劫成功 / 败 = 身死道消）。
  段 6 在此补：总结块（仙龄 / 境界 / 子嗣 / 家业 / 成就）、阵容与阵亡名单、
  人生里程碑、完整战报（含 Boss 剩血）、胜后仅「回主界面」/ 败后「重开新档 / 导入存档」。
-->
<template>
  <n-card size="small" class="endgame-card">
    <template #header>
      <span class="endgame-title">{{ title || '终局' }}</span>
    </template>
    <p class="endgame-body">{{ body }}</p>
  </n-card>
</template>

<script setup>
  import { computed } from 'vue'
  import { usePlayerStore } from '../stores/player'
  import { TRIBULATION_TEXTS } from '../plugins/tribulation'

  const playerStore = usePlayerStore()
  const title = computed(() => {
    const result = playerStore.endgame?.result
    if (result === 'victory') return TRIBULATION_TEXTS.victoryTitle
    if (result === 'defeat') return TRIBULATION_TEXTS.defeatTitle
    return ''
  })
  const body = computed(() => {
    const result = playerStore.endgame?.result
    if (result === 'victory') return TRIBULATION_TEXTS.victoryBody
    if (result === 'defeat') return TRIBULATION_TEXTS.defeatBody
    return ''
  })
</script>

<style scoped>
  .endgame-title {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 1px;
    color: var(--ui-ink);
  }
  .endgame-body {
    font-size: 14px;
    line-height: 1.8;
    color: var(--ui-ink-sub);
  }
</style>
