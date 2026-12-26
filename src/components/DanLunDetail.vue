<!--
  丹论全文展示（论名 / 论辞 / 释义 / 自注）
  · #49（2026-12-26）从 Cultivation.vue 的丹论弹窗正文抽出为共享组件：
    修炼页弹窗与顶栏人物详情内嵌共用同一套排版与归一化口径（`buildDanLunDetailOf`）。
  · 纯展示：入参是存档快照 `playerStore.danLun`（`{ id, name, verse, lines, source }`）；
    未立论（null）时整个组件不渲染。
-->
<template>
  <div v-if="detail" class="danlun-detail">
    <div class="danlun-detail-name">{{ detail.name }}</div>
    <div class="danlun-detail-verse">论曰：{{ detail.verse }}</div>
    <p v-for="(line, index) in detail.lines" :key="index">{{ line }}</p>
    <div class="danlun-detail-source">· {{ detail.source }}</div>
  </div>
</template>

<script setup>
  import { computed } from 'vue'
  import { buildDanLunDetailOf } from '../plugins/characterDetail'

  const props = defineProps({
    danLun: { type: Object, default: null }
  })

  const detail = computed(() => buildDanLunDetailOf(props.danLun))
</script>

<style scoped>
  .danlun-detail-name {
    font-size: 17px;
    letter-spacing: 0.12em;
    color: var(--ui-gold);
    margin-bottom: 10px;
  }

  .danlun-detail-verse {
    font-size: 14px;
    line-height: 1.8;
    margin-bottom: 12px;
  }

  .danlun-detail p {
    margin: 0;
    font-size: 14px;
    line-height: 1.9;
  }

  .danlun-detail-source {
    margin-top: 10px;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }
</style>
