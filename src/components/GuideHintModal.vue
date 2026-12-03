<template>
  <!--
    「首次进入」的一次性叙事描写（2026-12-03 A2 阶段 4）。

    归《引导文案清单》§一 的「说明文案 · ① 首次进入」：只弹一次、可关，
    **不暂停时钟**；判重走存档 `ui.hintsSeen`（老档读档静默置 true，不补弹）。
    ⚠ 后续要「收进『？』或摘要条」时，复用 `paragraphs` 即可，不必再存一份文案。
  -->
  <n-modal
    :show="show"
    preset="card"
    :title="title"
    :closable="true"
    :mask-closable="true"
    :close-on-esc="true"
    :style="{ maxWidth: '92vw', width: '440px' }"
    @update:show="value => emit('update:show', value)"
  >
    <div class="guide-hint-body">
      <p v-for="(line, i) in paragraphs" :key="i">{{ line }}</p>
    </div>
    <template #footer>
      <n-space justify="end">
        <n-button type="primary" @click="emit('update:show', false)">好</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup>
  defineProps({
    show: { type: Boolean, default: false },
    title: { type: String, default: '' },
    paragraphs: { type: Array, default: () => [] }
  })
  const emit = defineEmits(['update:show'])
</script>

<style scoped>
  .guide-hint-body p {
    margin: 0 0 10px;
    line-height: 1.8;
    font-size: 13px;
    color: var(--ui-ink);
  }

  .guide-hint-body p:last-child {
    margin-bottom: 0;
  }
</style>
