<!--
  顶栏人物详情（#49，2026-12-26）
  · 由 App.vue 的「详细信息」切换，**只用 `v-if="showDetail"` 挂载**（折叠时不创建实例、不求值，护 168×）
  · 四块内容：基础属性终值 + 属性来历卡片 / 战斗属性（基础 + 桂冈词条）/ 词条汇总 / 丹论
  · 所有数值来自 `playerStore.characterDetail`（纯函数拆解，不在 UI 重算）；本组件只负责排版与格式化
  · 词条汇总复用 `GangTraitsSummary`（隐藏一级占位），丹论复用 `DanLunDetail`
-->
<template>
  <div v-if="detail" class="character-detail">
    <n-divider>基础属性</n-divider>
    <n-descriptions bordered :column="2" size="small">
      <n-descriptions-item v-for="row in detail.attributes.rows" :key="row.key" :label="row.label">
        {{ formatValue(row.final) }}
      </n-descriptions-item>
    </n-descriptions>

    <!-- 属性来历：逐属性卡片（方案 B，2026-12-26 拍板） -->
    <div class="detail-subhead">
      <span class="detail-subtitle">属性来历</span>
      <span class="detail-hint">
        终值 =（本体 × 境界乘区 + 装备 + 灵宠 + 炼体）× 传承战力 × 桂冈战力词条 × 非心法功法 × 四维单通道
      </span>
    </div>
    <div class="attr-cards">
      <section v-for="row in detail.attributes.rows" :key="row.key" class="attr-card">
        <header class="attr-card-head">
          <span class="attr-card-name">{{ row.label }}</span>
          <span class="attr-card-total">{{ formatValue(row.final) }}</span>
        </header>
        <div class="attr-lines">
          <span class="lk">本体基础 {{ formatValue(row.innate) }}</span>
          <span class="lv">
            × {{ formatMult(row.realmMultiplier) }}<span class="lv-sub"> = {{ formatValue(row.innateScaled) }}</span>
          </span>
          <span class="lk">+ 装备<span class="lk-sub">（含专精 / 器诀）</span></span>
          <span class="lv">{{ formatValue(row.artifact) }}</span>
          <span class="lk">+ 灵宠</span>
          <span class="lv">{{ formatValue(row.pet) }}</span>
          <span class="lk">+ 炼体</span>
          <span class="lv">{{ row.body ? formatValue(row.body) : '—' }}</span>
          <span class="sep"></span>
          <span class="lk">加成后小计</span>
          <span class="lv"><b>{{ formatValue(row.baseSum) }}</b></span>
          <span class="mult">
            × 传承 {{ formatMult(1 + row.legacyCombatBonus) }}
            × 桂冈战力 {{ formatMult(1 + row.gangCombatBonus) }}
            × 功法 {{ formatMult(1 + row.nonArtBonus) }}
            × 单通道 {{ formatMult(1 + row.singleChannelBonus) }}
          </span>
          <span class="lk">终值</span>
          <span class="lv"><b>{{ formatValue(row.final) }}</b></span>
        </div>
        <p v-if="row.usesSpeedMultiplier" class="attr-note">速度走速度斜坡乘数，不吃大境界基数。</p>
      </section>
    </div>

    <!-- 战斗属性：基础 + 桂冈词条 -->
    <n-divider>战斗属性 · 基础 + 桂冈词条</n-divider>
    <div class="rate-groups">
      <section v-for="group in detail.combatRates.groups" :key="group.key" class="rate-group">
        <p class="rate-group-title">{{ group.label }}</p>
        <div class="rate-grid">
          <div
            v-for="item in group.items"
            :key="item.key"
            class="rate-cell"
            :class="{ 'is-buffed': item.hasGangBonus }"
          >
            <span class="rk">{{ item.label }}</span>
            <span class="rv">{{ formatPct(item.total) }}</span>
            <span class="rf">
              基础 {{ formatPct(item.base) }}
              <template v-if="item.hasGangBonus"> + <b>词条 {{ formatPp(item.gangBonus) }}</b></template>
            </span>
          </div>
        </div>
      </section>
    </div>

    <!-- 词条汇总：抢夺（含仅展示 / 通道汇总）+ 旧制传承 -->
    <n-divider>词条汇总</n-divider>
    <div class="trait-layout">
      <section class="trait-block">
        <p class="block-title">抢夺词条</p>
        <GangTraitsSummary :show-primary="false" />
      </section>
      <section class="trait-block">
        <p class="block-title">
          传承词条
          <span class="block-count">{{ detail.traits.legacy.total }} 条</span>
        </p>
        <n-empty
          v-if="!detail.traits.legacy.total"
          size="small"
          description="没有旧制传承词条"
        />
        <template v-else>
          <ul class="legacy-list">
            <li v-for="(item, index) in detail.traits.legacy.items" :key="`${item.id}-${index}`">
              <span class="legacy-label">{{ item.label }}</span>
              <span class="legacy-from">得自 {{ item.fromChildName || '—' }}</span>
            </li>
          </ul>
          <p class="trait-footnote">
            旧制传承：子嗣陨落 / 寿终时曾返还的词条，仅保留既往获得，不再新增。
          </p>
        </template>
      </section>
    </div>

    <!-- 丹论：论名 / 论辞 / 释义 / 自注 -->
    <n-divider>丹论</n-divider>
    <DanLunDetail v-if="detail.danLun" :dan-lun="detail.danLun" />
    <div v-else class="danlun-empty">
      {{ playerStore.level >= 21 ? '未立论' : '结丹后立论' }}
    </div>
  </div>
</template>

<script setup>
  import { computed } from 'vue'
  import { usePlayerStore } from '../stores/player'
  import GangTraitsSummary from './GangTraitsSummary.vue'
  import DanLunDetail from './DanLunDetail.vue'

  const playerStore = usePlayerStore()
  /** 纯函数拆解结果（属性来历 / 战斗百分比 / 词条汇总 / 丹论） */
  const detail = computed(() => playerStore.characterDetail)

  const formatValue = value => Math.round(Number(value) || 0).toLocaleString('zh-CN')
  const formatMult = value => {
    const n = Number(value) || 0
    return String(Number(n.toFixed(3)))
  }
  const formatPct = value => `${((Number(value) || 0) * 100).toFixed(1)}%`
  const formatPp = value => {
    const n = Number(value) || 0
    const sign = n < 0 ? '−' : '+'
    return `${sign}${(Math.abs(n) * 100).toFixed(1)}pp`
  }
</script>

<style scoped>
  .character-detail {
    color: var(--ui-ink);
  }

  .detail-subhead {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
    margin: 4px 0 8px;
  }

  .detail-subtitle {
    font-size: 14px;
    font-weight: 700;
  }

  .detail-hint {
    font-size: 11.5px;
    color: var(--ui-ink-sub);
    line-height: 1.6;
  }

  /* ---------- 属性来历卡片 ---------- */
  .attr-cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .attr-card {
    border: 1px solid var(--ui-track);
    border-radius: 10px;
    padding: 10px 12px;
    background: var(--ui-surface);
  }

  .attr-card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 6px;
  }

  .attr-card-name {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ui-ink-sub);
    letter-spacing: 0.04em;
  }

  .attr-card-total {
    font-size: 18px;
    font-weight: 700;
    color: var(--ui-jade);
    font-variant-numeric: tabular-nums;
  }

  .attr-lines {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 10px;
    font-size: 12.5px;
    line-height: 1.6;
    font-variant-numeric: tabular-nums;
  }

  .attr-lines .lk {
    color: var(--ui-ink-sub);
  }

  .attr-lines .lk-sub,
  .attr-lines .lv-sub {
    color: var(--ui-ink-sub);
    font-size: 11.5px;
  }

  .attr-lines .lv {
    text-align: right;
  }

  .attr-lines .lv b {
    font-weight: 700;
  }

  .attr-lines .sep {
    grid-column: 1 / -1;
    border-top: 1px dashed var(--ui-track);
    margin: 2px 0;
  }

  .attr-lines .mult {
    grid-column: 1 / -1;
    color: var(--ui-ink-sub);
    font-size: 11.5px;
    line-height: 1.6;
    background: color-mix(in srgb, var(--ui-track) 38%, transparent);
    border-radius: 6px;
    padding: 4px 8px;
  }

  .attr-note {
    margin: 6px 0 0;
    font-size: 11.5px;
    color: var(--ui-ink-sub);
  }

  /* ---------- 战斗百分比 ---------- */
  .rate-groups {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .rate-group-title {
    margin: 0 0 5px;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ui-ink-sub);
    letter-spacing: 0.04em;
  }

  .rate-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }

  .rate-cell {
    border: 1px solid var(--ui-track);
    border-radius: 8px;
    padding: 6px 9px;
    display: flex;
    flex-direction: column;
    gap: 1px;
    background: var(--ui-surface);
  }

  .rate-cell.is-buffed {
    border-color: color-mix(in srgb, var(--ui-jade) 35%, var(--ui-track));
  }

  .rate-cell .rk {
    font-size: 11.5px;
    color: var(--ui-ink-sub);
  }

  .rate-cell .rv {
    font-size: 13.5px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rate-cell .rf {
    font-size: 11px;
    color: var(--ui-ink-sub);
    font-variant-numeric: tabular-nums;
  }

  .rate-cell .rf b {
    color: var(--ui-jade);
    font-weight: 600;
  }

  /* ---------- 词条汇总 ---------- */
  .trait-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    gap: 16px;
    align-items: start;
  }

  .trait-block {
    min-width: 0;
  }

  .block-title {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 700;
  }

  .block-count {
    margin-left: 6px;
    font-size: 11.5px;
    font-weight: 400;
    color: var(--ui-ink-sub);
  }

  .legacy-list {
    margin: 0;
    padding-left: 16px;
    font-size: 12.5px;
    line-height: 1.85;
  }

  .legacy-label {
    color: var(--ui-ink);
  }

  .legacy-from {
    margin-left: 6px;
    font-size: 11.5px;
    color: var(--ui-ink-sub);
  }

  .trait-footnote {
    margin: 8px 0 0;
    font-size: 11.5px;
    color: var(--ui-ink-sub);
    line-height: 1.6;
  }

  .danlun-empty {
    font-size: 13px;
    color: var(--ui-ink-sub);
  }

  @media (max-width: 760px) {
    .attr-cards {
      grid-template-columns: 1fr;
    }
    .rate-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .trait-layout {
      grid-template-columns: 1fr;
    }
  }
</style>
