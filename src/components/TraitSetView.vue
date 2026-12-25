<!--
  词条 v2（2026-12-23）展示组件：一级名 + 品质色带 + 可展开的二级列表。
  · 二级列表默认收起（`<details>` 原生展开，无额外状态）
  · 有用二级显示数值（如「修行加速（+2%）」）；凑数显示属性 ± 数值（注脚），
    两者不直接打「有用 / 凑数」标签 —— 靠有没有数值自然区分（Step 5 §8）
  · 只收 `traitSet` 对象；老档子嗣没有 `traitSet`，调用方走旧 `traits` 渲染
-->
<template>
  <span v-if="view" class="trait-set">
    <span class="trait-set-head" :class="view.toneClass">
      {{ view.primaryName }}
      <span v-if="view.qualityName" class="trait-set-quality">{{ view.qualityName }}品</span>
    </span>
    <details class="trait-set-details">
      <summary>二级 {{ view.secondaries.length }} 条</summary>
      <ul class="trait-set-list">
        <li
          v-for="(s, i) in view.secondaries"
          :key="`${s.id}-${i}`"
          :class="[s.kind === 'filler' ? 'is-filler' : 'is-useful', { 'is-robbed': s.robbed }]"
        >
          <span class="trait-set-label" :class="{ 'trait-set-robbed-text': s.robbed }">{{ s.label }}</span>
          <span v-if="s.robbed" class="trait-set-robbed-tag">已夺</span>
          <slot v-if="!s.robbed" name="action" :secondary="s" :index="i" />
        </li>
      </ul>
    </details>
  </span>
</template>

<script setup>
  import { computed } from 'vue'
  import { traitSetViewOf } from '../plugins/traitRoll.js'

  const props = defineProps({
    traitSet: { type: Object, default: null }
  })

  const view = computed(() => traitSetViewOf(props.traitSet))
</script>

<style scoped>
  .trait-set {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px;
  }
  .trait-set-head {
    font-weight: 600;
  }
  .trait-set-quality {
    margin-left: 4px;
    font-size: 12px;
    font-weight: 500;
    opacity: 0.85;
  }
  .trait-set-details {
    display: inline-block;
    font-size: 12px;
  }
  .trait-set-details summary {
    cursor: pointer;
    opacity: 0.75;
    user-select: none;
  }
  .trait-set-list {
    margin: 4px 0 0;
    padding-left: 18px;
    line-height: 1.6;
  }
  /* 凑数只压暗文字本身；同一行右侧的「夺取」按钮保持正常亮度（2026-12-25 玩家反馈） */
  .trait-set-list .is-filler .trait-set-label {
    opacity: 0.65;
  }
  .trait-set-list .is-robbed .trait-set-robbed-text {
    text-decoration: line-through;
    opacity: 0.5;
  }
  .trait-set-robbed-tag {
    margin-left: 4px;
    padding: 0 4px;
    font-size: 11px;
    color: var(--ui-ink-sub);
    border: 1px solid currentColor;
    border-radius: 3px;
  }
</style>
