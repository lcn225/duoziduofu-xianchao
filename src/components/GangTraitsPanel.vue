<!--
  桂冈词条面板（词条 v2 · M3，2026-12-23）
  · 顶部一级占位「雄健之体」（本轮不填数值，不占子嗣 64 条一级池）
  · 「生效中」：从在世子嗣身上夺来的有用二级（按桂冈当前大境界走软上限；显示通道汇总 + 逐条来源）
  · 「仅展示」：凑数二级（属性式描述，无任何结算）+ 仅子嗣可用的条目（桂冈不生效）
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
    <n-space vertical size="large">
      <!-- 一级词条：占位（待定数值） -->
      <div class="gang-primary">
        <span class="zone-label">一级词条</span>
        <n-tag size="small" :bordered="false" type="warning">雄健之体</n-tag>
        <n-text depth="3" style="font-size: 12px">占位（待定数值），不占子嗣 64 条一级池</n-text>
      </div>

      <!-- 生效中 -->
      <section>
        <div class="gang-section-head">
          <span class="zone-label">生效中</span>
          <n-text depth="3" style="font-size: 12px">
            {{ view.active.length }} 条 · 按桂冈当前大境界（{{ tierLabel }}）各通道走软上限，与子嗣侧互不挤占
          </n-text>
        </div>
        <n-empty
          v-if="!view.active.length"
          size="small"
          description="还没有夺到有用词条：在子嗣详情卡里对二级词条点「夺取」"
        />
        <template v-else>
          <div v-if="channelRows.length" class="gang-channel-summary">
            <n-tag
              v-for="ch in channelRows"
              :key="ch.channel"
              size="small"
              :bordered="false"
              type="success"
            >
              {{ ch.name }} {{ ch.valueText }}（{{ ch.count }} 条）
            </n-tag>
          </div>
          <ul class="gang-list">
            <li v-for="item in view.active" :key="item.uid">
              <span class="gang-name">{{ item.name }}</span>
              <span class="gang-effect">{{ item.effectText }}</span>
              <span class="gang-from">
                来自 {{ item.fromChildName || '—' }}
                <template v-if="item.fromPrimaryName"> · {{ item.fromPrimaryName }}</template>
              </span>
            </li>
          </ul>
        </template>
      </section>

      <!-- 仅展示 -->
      <section>
        <div class="gang-section-head">
          <span class="zone-label">仅展示</span>
          <n-text depth="3" style="font-size: 12px">
            凑数条（属性式描述，不产生任何结算）与仅子嗣可用的条目
          </n-text>
        </div>
        <n-empty v-if="!view.displayOnly.length" size="small" description="还没有夺到凑数词条" />
        <ul v-else class="gang-list">
          <li v-for="item in view.displayOnly" :key="item.uid" class="is-display">
            <span class="gang-name">{{ item.name }}</span>
            <span v-if="item.note" class="gang-note">{{ item.note }}</span>
            <span class="gang-from">
              来自 {{ item.fromChildName || '—' }}
              <template v-if="item.fromPrimaryName"> · {{ item.fromPrimaryName }}</template>
            </span>
          </li>
        </ul>
      </section>
    </n-space>
  </n-modal>
</template>

<script setup>
  import { computed } from 'vue'
  import { usePlayerStore } from '../stores/player'
  import { traitChannelValueTextOf } from '../plugins/traitRoll'

  const props = defineProps({
    show: { type: Boolean, default: false }
  })
  const emit = defineEmits(['update:show'])
  const playerStore = usePlayerStore()

  const TIER_NAMES = { qi: '练气', foundation: '筑基', core: '金丹', nascent: '元婴' }
  const tierLabel = computed(() => TIER_NAMES[playerStore.realmTier] || '练气')

  const view = computed(() => playerStore.robbedTraitsView || { active: [], displayOnly: [] })

  /** 通道汇总行（只列当前有值的通道） */
  const channelRows = computed(() =>
    Object.values(playerStore.gangTraitRawByChannel || {}).map(ch => ({
      ...ch,
      valueText: traitChannelValueTextOf(ch)
    }))
  )
</script>

<style scoped>
  .zone-label {
    font-weight: 600;
    font-size: 15px;
  }
  .gang-primary {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .gang-section-head {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 8px;
  }
  .gang-channel-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 10px;
  }
  .gang-list {
    margin: 0;
    padding-left: 18px;
    line-height: 1.8;
  }
  .gang-list .is-display {
    opacity: 0.7;
  }
  .gang-name {
    font-weight: 600;
  }
  .gang-effect {
    margin-left: 6px;
    color: var(--ui-jade);
  }
  .gang-note {
    margin-left: 6px;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }
  .gang-from {
    margin-left: 8px;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }
</style>
