<!--
  桂冈词条面板（词条 v2 · M3，2026-12-23）
  弹窗壳：#49（2026-12-26）正文抽到共享组件 `GangTraitsSummary.vue`，
  修炼页弹窗与顶栏人物详情内嵌共用同一份展示，避免两处漂移。
-->
<template>
  <n-modal
    :show="show"
    preset="card"
    style="width: 720px; max-width: calc(100vw - 32px)"
    :bordered="false"
    title="桂冈词条"
    @update:show="value => emit('update:show', value)"
  >
    <GangTraitsSummary />
  </n-modal>
</template>

<script setup>
  import GangTraitsSummary from './GangTraitsSummary.vue'

  defineProps({
    show: { type: Boolean, default: false }
  })
  const emit = defineEmits(['update:show'])
</script>
