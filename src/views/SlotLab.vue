<template>
  <!--
    老虎机 M0 验收台（开发期临时页 `/#/slot-lab`）。
    ⚠ 只用 `plugins/lottery.js` 的纯函数抽，**不碰 store / 不落盘**。
    路由只在 `import.meta.env.DEV` 下注册（同 `/animtest`）。
  -->
  <n-layout>
    <n-layout-content>
      <div class="page-stack">
        <div class="zone">
          <div class="zone-head">
            <div class="zone-title">气运轮盘 · 老虎机 M0</div>
            <n-space :size="8" align="center">
              <n-tag size="small" type="warning" :bordered="false">开发页 · 不落盘</n-tag>
              <n-button size="tiny" @click="goBack">回背包</n-button>
            </n-space>
          </div>
          <div class="zone-body">
            <div class="lab-row">
              <span class="lab-label">模拟一次诞生</span>
              <n-input-number v-model:value="achievements" size="small" :min="0" :max="8" style="width: 110px" />
              <span class="lab-hint">成就数 k → {{ drawCount }} 抽：</span>
              <n-tag v-for="tier in previewTiers" :key="tier" size="small" :class="`ui-tier-${tier}`">
                {{ SLOT_TIER_LABEL[tier] }}
              </n-tag>
              <n-button size="small" type="primary" :loading="playing" @click="runBirth">抽这一趟</n-button>
            </div>
            <div class="lab-row">
              <span class="lab-label">直接单档</span>
              <n-select v-model:value="tier" size="small" :options="tierOptions" style="width: 130px" />
              <n-button size="small" :disabled="playing" @click="runTier">转这一档</n-button>
              <n-button size="small" :disabled="playing" @click="runAllTiers">九档巡演</n-button>
              <span class="lab-hint">拉杆点机器顶上的绿宝石；转完再点会重开一趟。</span>
            </div>
            <div class="lab-row">
              <span class="lab-label">转圈速度</span>
              <n-select v-model:value="spinSpeed" size="small" :options="speedOptions" style="width: 170px" />
              <span class="lab-hint">单行滚动 {{ (spinSpeed / 1000).toFixed(2) }} 秒；默认 1.8 秒，可切档对比。</span>
            </div>
          </div>
        </div>

        <div class="zone">
          <div class="zone-body slot-lab-body">
            <SlotMachine ref="machineRef" :pending="1" :spin-ms="spinSpeed" @lever="runBirth" />
            <div class="slot-lab-side">
              <div class="slot-lab-title">本次结果</div>
              <div v-if="results.length" class="slot-lab-chips">
                <div v-for="(row, index) in resultRows" :key="index" class="slot-lab-chip" :class="`ui-tier-${row.tier}`">
                  <span class="slot-lab-chip-name">{{ row.title }}</span>
                  <span class="slot-lab-chip-note">{{ row.note }}</span>
                </div>
              </div>
              <n-empty v-else description="点拉杆或「抽这一趟」" />
              <p class="slot-lab-hint">
                动画口径：灰→彩 九行 = 九个转轴，哪档亮转哪行（照原作第 103 章）。
                图标是五张线稿（飞剑 / 丹药 / 功法 / 灵材 / 凡俗）用 mask 染色，亮暗主题都能用。
              </p>
            </div>
          </div>
        </div>
      </div>
    </n-layout-content>
  </n-layout>
</template>

<script setup>
  import { computed, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import SlotMachine from '../components/slot/SlotMachine.vue'
  import { LOTTERY_TIERS, lotteryDrawCountOf, lotteryTierOfIndex, rollLotteryDrawOf } from '../plugins/lottery.js'
  import { SLOT_CONFIG, SLOT_TIERS, SLOT_TIER_LABEL, slotEntryNoteOf, slotEntryTitleOf, slotRowTierOfEntry } from '../plugins/slotMachine.js'

  const router = useRouter()
  const route = useRoute()
  const goBack = () => router.push('/inventory')

  // 转圈速度实时对比：下拉选择，地址 `?spin=` 可指定初始值
  const initialSpin = (() => {
    const value = Number(route.query.spin)
    return Number.isFinite(value) && value > 0 ? value : SLOT_CONFIG.spinMs
  })()
  const spinSpeed = ref(initialSpin)
  const speedOptions = [1150, 1800, 2200, 2600, 3000, 4000].map(ms => ({
    label: ms === 1150 ? '1.15 秒（原速）' : `${ms / 1000} 秒`,
    value: ms
  }))

  const machineRef = ref(null)
  const playing = ref(false)
  // 默认 4 = 五抽（灰白绿蓝紫），一按就是完整演示
  const achievements = ref(4)
  const tier = ref('white')
  const results = ref([])

  const drawCount = computed(() => lotteryDrawCountOf(achievements.value))
  const previewTiers = computed(() => Array.from({ length: drawCount.value }, (_, i) => lotteryTierOfIndex(i)))

  const TIER_OPTIONS = LOTTERY_TIERS.map(item => ({
    label: `${SLOT_TIER_LABEL[item]}档`,
    value: item
  }))
  const tierOptions = TIER_OPTIONS

  const resultRows = computed(() =>
    results.value.map(entry => ({
      tier: slotRowTierOfEntry(entry),
      title: slotEntryTitleOf(entry),
      note: slotEntryNoteOf(entry)
    }))
  )

  const playEntries = async entries => {
    results.value = entries
    playing.value = true
    try {
      await machineRef.value?.play(entries)
    } finally {
      playing.value = false
    }
  }

  const runBirth = () => {
    if (playing.value) return
    const count = drawCount.value
    const entries = []
    for (let i = 0; i < count; i += 1) {
      const entry = rollLotteryDrawOf(lotteryTierOfIndex(i))
      if (entry) entries.push(entry)
    }
    playEntries(entries)
  }

  const runTier = () => {
    if (playing.value) return
    const entry = rollLotteryDrawOf(tier.value)
    if (entry) playEntries([entry])
  }

  // 正式抽奖只有灰~紫五档（金以上挂 v1.5）；这里造九条演示数据，
  // 只为让 M0 验收台能看全九行底槽 / 图标 / 停格，不进任何真实数据。
  // 指标图标全五张：灰档走凡俗（currency），其余按品类轮换（灵材也在内）。
  const runAllTiers = () => {
    if (playing.value) return
    const categories = ['灵器', '丹药', '符箓', '灵材']
    const entries = SLOT_TIERS.map((slotTier, index) =>
      index === 0
        ? { tier: slotTier, kind: 'currency', amount: 30, name: '三十大子' }
        : {
            tier: slotTier,
            kind: 'item',
            category: categories[(index - 1) % categories.length],
            name: `${SLOT_TIER_LABEL[slotTier]}档演示`
          }
    )
    playEntries(entries)
  }
</script>

<style scoped>
  .lab-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .lab-label {
    min-width: 96px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .lab-hint {
    font-size: 12.5px;
    color: var(--ui-ink-fade);
  }

  .slot-lab-body {
    display: flex;
    /* ⚠ 必须显式写 row：`.zone-body` 是 column，只写 display:flex 会被它按住变竖排 */
    flex-direction: row;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 28px;
  }

  .slot-lab-side {
    flex: 1 1 280px;
    min-width: 260px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .slot-lab-title {
    font-weight: 700;
    color: var(--ui-ink);
  }

  .slot-lab-chips {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .slot-lab-chip {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 8px 12px;
    border: 1px solid var(--ui-line);
    border-radius: var(--ui-radius);
    background: var(--ui-surface);
    animation: slot-chip-in 0.35s ease both;
  }

  @keyframes slot-chip-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .slot-lab-chip-name {
    font-weight: 600;
    color: inherit;
  }

  .slot-lab-chip-note {
    font-size: 12px;
    color: var(--ui-ink-sub);
    white-space: nowrap;
  }

  .slot-lab-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.7;
    color: var(--ui-ink-fade);
  }
</style>
