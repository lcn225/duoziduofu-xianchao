<!--
  渡劫终局 · 结局页（批次 26 · 段 6，胜 / 败两结局共用模板）

  · 胜（`endgame.result === 'victory'`）：顶「元婴」继续挂机，可回看总结 / 战报 / 只读族谱，主按钮「回主界面」；
  · 败（`endgame.result === 'defeat'`）：整档锁在 `/endgame`（不启钟 / 不落盘），仅可回看，
    提供「重开新档」与「导入存档」；
  · 总结只展示游戏内仙龄与修道天数（拍板 #4：存档无现实游玩时长累计字段）；
  · 只读回看是弹层，不做全局只读；族谱复用 `FamilyTree`（只展开 / 导出，不改状态）。
-->
<template>
  <div class="endgame-page">
    <n-card size="small" class="endgame-card">
      <template #header>
        <div class="endgame-head">
          <span class="endgame-title">{{ texts[isVictory ? 'victoryTitle' : 'defeatTitle'] }}</span>
          <n-tag size="small" :type="isVictory ? 'success' : 'error'" :bordered="false">
            {{ playerStore.realmDisplayName }}
          </n-tag>
        </div>
      </template>

      <div class="endgame-body">
        <p class="endgame-lead">{{ texts[isVictory ? 'victoryBody' : 'defeatBody'] }}</p>
        <n-alert :type="isVictory ? 'success' : 'warning'" show-icon :bordered="false">
          {{ texts[isVictory ? 'victorySummaryNote' : 'defeatNotice'] }}
        </n-alert>

        <!-- 总结块：两结局共用 -->
        <section class="endgame-section">
          <div class="section-head">
            <span class="section-title">{{ texts.summaryTitle }}</span>
            <n-text depth="3" style="font-size: 12px">{{ texts.summaryTimeHint }}</n-text>
          </div>
          <n-descriptions :column="2" size="small" bordered label-placement="left">
            <n-descriptions-item label="境界">{{ playerStore.realmDisplayName }}</n-descriptions-item>
            <n-descriptions-item label="外功">{{ playerStore.bodyRealm }}</n-descriptions-item>
            <n-descriptions-item label="仙龄">{{ gameDateText }}</n-descriptions-item>
            <n-descriptions-item label="修道天数">{{ cultivationDays }} 天</n-descriptions-item>
            <n-descriptions-item label="修为">
              {{ formatAmount(playerStore.cultivation) }} / {{ formatAmount(playerStore.maxCultivation) }}
            </n-descriptions-item>
            <n-descriptions-item label="突破次数">{{ playerStore.breakthroughCount || 0 }} 次</n-descriptions-item>
            <n-descriptions-item label="子嗣总数">{{ offspringTotal }} 人</n-descriptions-item>
            <n-descriptions-item label="在世子嗣">{{ offspringAlive }} 人</n-descriptions-item>
            <n-descriptions-item label="金丹子嗣">{{ offspringCore }} 人</n-descriptions-item>
            <n-descriptions-item label="家业等级">乡侯府 {{ manorLevel }} 级</n-descriptions-item>
            <n-descriptions-item label="成就统计">{{ achievementDone }} / {{ achievementTotal }}</n-descriptions-item>
            <n-descriptions-item label="结局时间">{{ endedAtText }}</n-descriptions-item>
          </n-descriptions>
        </section>

        <!-- 渡劫阵容与阵亡名单 -->
        <section class="endgame-section">
          <div class="section-head">
            <span class="section-title">渡劫阵容</span>
            <n-text depth="3" style="font-size: 12px">{{ partyNames.length }} 位出战</n-text>
          </div>
          <div v-if="partyNames.length" class="name-chips">
            <n-tag v-for="(entry, i) in partySnapshot" :key="`${entry.uid}-${i}`" size="small" :bordered="false">
              {{ entry.name }}
            </n-tag>
          </div>
          <n-empty v-else size="small" description="无阵容快照" />
          <div class="death-line">
            <span class="death-label">{{ texts.permadeathLabel }}：</span>
            <span v-if="!deaths.length">无</span>
            <div v-else class="name-chips">
              <n-tag v-for="(d, i) in deaths" :key="`${d.refId}-${i}`" size="small" type="error" :bordered="false">
                {{ d.name }}（亡于{{ d.killerName || '天劫' }}）
              </n-tag>
            </div>
          </div>
        </section>

        <!-- 人生里程碑 -->
        <section v-if="milestones.length" class="endgame-section">
          <div class="section-head">
            <span class="section-title">{{ texts.milestonesTitle }}</span>
          </div>
          <ul class="milestone-list">
            <li v-for="m in milestones" :key="m.key">
              <strong>{{ m.label }}</strong>
              <span>{{ m.detail }}</span>
              <span class="milestone-date">
                {{ m.dateGameSeconds ? formatGameDate(m.dateGameSeconds) : '—' }}{{ m.dateExact ? '' : ' · 截至结局' }}
              </span>
            </li>
          </ul>
          <p class="milestone-note">
            子嗣日期为出生时刻；境界与门内职位的日期为结局时的游戏内时间（存档未单独记录达成时刻）。
          </p>
        </section>

        <!-- 完整战报（含 Boss 剩血） -->
        <section class="endgame-section">
          <div class="section-head">
            <span class="section-title">{{ texts.reportTitle }}</span>
            <n-button size="small" secondary @click="reportShow = true">查看完整战报</n-button>
          </div>
          <n-text depth="3" style="font-size: 13px">
            {{ report.rounds }} 回合 · 我方总伤 {{ formatAmount(report.totalDamageDealt) }} ·
            Boss 剩血 {{ formatAmount(report.bossRemainingHp) }} / {{ formatAmount(report.bossMaxHp) }}
            （剩 {{ bossRemainingPct.toFixed(1) }}%）
          </n-text>
        </section>

        <!-- 只读回看：族谱 / 子嗣名录弹层，不做全局只读 -->
        <section class="endgame-section readonly-entry">
          <n-text depth="3" style="font-size: 12px">{{ texts.readonlyHint }}</n-text>
          <n-space :size="8">
            <n-button size="small" @click="openReadonly('lineage')">{{ texts.readonlyLineageTitle }}</n-button>
            <n-button size="small" @click="openReadonly('offspring')">{{ texts.readonlyOffspringTitle }}</n-button>
          </n-space>
        </section>
      </div>

      <template #footer>
        <div class="endgame-footer">
          <template v-if="isVictory">
            <n-button type="primary" @click="backHome">{{ texts.backHome }}</n-button>
          </template>
          <template v-else>
            <n-space :size="10">
              <n-upload :show-file-list="false" @change="onImportSave">
                <n-button>{{ texts.importButton }}</n-button>
              </n-upload>
              <n-button type="error" @click="confirmRestart">{{ texts.restartButton }}</n-button>
            </n-space>
          </template>
        </div>
      </template>
    </n-card>

    <!-- 完整战报弹层 -->
    <n-modal v-model:show="reportShow" preset="card" :title="texts.reportTitle" style="width: 620px; max-width: 92vw">
      <n-alert :type="isVictory ? 'success' : 'error'" show-icon :bordered="false">
        {{ texts[isVictory ? 'victoryBody' : 'defeatBody'] }}
      </n-alert>
      <n-descriptions :column="2" size="small" bordered label-placement="left" style="margin-top: 12px">
        <n-descriptions-item label="结果">{{ texts[isVictory ? 'victoryTitle' : 'defeatTitle'] }}</n-descriptions-item>
        <n-descriptions-item label="总回合数">{{ report.rounds }} 回合</n-descriptions-item>
        <n-descriptions-item label="我方总伤">{{ formatAmount(report.totalDamageDealt) }}</n-descriptions-item>
        <n-descriptions-item label="Boss 剩血">
          {{ formatAmount(report.bossRemainingHp) }} / {{ formatAmount(report.bossMaxHp) }}
          （剩 {{ bossRemainingPct.toFixed(1) }}%）
        </n-descriptions-item>
        <n-descriptions-item :label="texts.permadeathLabel" :span="2">
          <span v-if="!deaths.length">无</span>
          <div v-else class="name-chips">
            <n-tag v-for="(d, i) in deaths" :key="`${d.refId}-${i}`" size="small" type="error" :bordered="false">
              {{ d.name }}（亡于{{ d.killerName || '天劫' }}）
            </n-tag>
          </div>
        </n-descriptions-item>
      </n-descriptions>
    </n-modal>

    <!-- 只读族谱 / 子嗣名录弹层 -->
    <n-modal
      v-model:show="readonlyShow"
      preset="card"
      :title="readonlyTitle"
      style="width: 860px; max-width: 94vw"
    >
      <n-alert type="info" show-icon :bordered="false" style="margin-bottom: 12px">
        {{ texts.readonlyHint }}
      </n-alert>
      <n-tabs v-model:value="readonlyTab" type="line" size="small">
        <n-tab-pane name="lineage" :tab="texts.readonlyLineageTitle">
          <family-tree :tree="familyTree" />
        </n-tab-pane>
        <n-tab-pane name="offspring" :tab="texts.readonlyOffspringTitle">
          <n-data-table size="small" :columns="offspringColumns" :data="offspringRows" :pagination="false" />
        </n-tab-pane>
      </n-tabs>
    </n-modal>
  </div>
</template>

<script setup>
  import { computed, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { useMessage, useDialog } from 'naive-ui'
  import { usePlayerStore } from '../stores/player'
  import { TRIBULATION_TEXTS, milestonesOf } from '../plugins/tribulation'
  import { buildFamilyTree } from '../plugins/familyTree'
  import { formatAmount } from '../plugins/currency'
  import { formatGameDate, GAME_SECONDS_PER_DAY } from '../plugins/dayDate'
  import { offspringRealmNameOf } from '../plugins/innerCourt'
  import { achievements as ALL_ACHIEVEMENTS } from '../plugins/achievements'
  import FamilyTree from '../components/FamilyTree.vue'

  const playerStore = usePlayerStore()
  const router = useRouter()
  const message = useMessage()
  const dialog = useDialog()
  const texts = TRIBULATION_TEXTS

  const isVictory = computed(() => playerStore.endgame?.result === 'victory')
  const report = computed(() => playerStore.endgame?.report || {})
  const deaths = computed(() => Array.isArray(playerStore.endgame?.deaths) ? playerStore.endgame.deaths : [])
  const partySnapshot = computed(() =>
    Array.isArray(playerStore.endgame?.partySnapshot) ? playerStore.endgame.partySnapshot : []
  )
  const partyNames = computed(() => partySnapshot.value.map(e => e.name).filter(Boolean))
  const bossRemainingPct = computed(() => {
    const max = Number(report.value.bossMaxHp) || 0
    return max > 0 ? (Number(report.value.bossRemainingHp) || 0) / max * 100 : 0
  })

  const gameDateText = computed(() => formatGameDate(Number(playerStore.clockGameTime) || 0))
  const cultivationDays = computed(() =>
    Math.floor(Math.max(Number(playerStore.clockGameTime) || 0, 0) / GAME_SECONDS_PER_DAY)
  )
  const endedAtText = computed(() => {
    const t = Number(playerStore.endgame?.endedAtGameSeconds)
    return Number.isFinite(t) && t > 0 ? formatGameDate(t) : '—'
  })

  const offspringList = computed(() => Array.isArray(playerStore.offspring?.list) ? playerStore.offspring.list : [])
  const livingList = computed(() =>
    offspringList.value.filter(c => c.status !== 'fallen' && c.status !== 'passed_away')
  )
  const offspringTotal = computed(() => offspringList.value.length)
  const offspringAlive = computed(() => livingList.value.length)
  const offspringCore = computed(() =>
    livingList.value.filter(c => c.hasRoot && (Number(c.realmLevel) || 0) >= 21).length
  )
  const manorLevel = computed(() => Number(playerStore.estateSafe?.buildings?.manor) || 0)
  const achievementTotal = computed(() =>
    Object.values(ALL_ACHIEVEMENTS).reduce((sum, list) => sum + list.filter(a => !a.deprecated).length, 0)
  )
  const achievementDone = computed(() => {
    const ids = new Set((playerStore.completedAchievements || []).map(String))
    return Object.values(ALL_ACHIEVEMENTS).reduce(
      (sum, list) => sum + list.filter(a => !a.deprecated && ids.has(a.id)).length,
      0
    )
  })
  const milestones = computed(() => milestonesOf(playerStore))

  // 只读回看：族谱（复用现有组件，只展开/导出、不派发 open-detail）+ 子嗣名录
  const readonlyShow = ref(false)
  const readonlyTab = ref('lineage')
  const readonlyTitle = computed(() =>
    readonlyTab.value === 'lineage' ? texts.readonlyLineageTitle : texts.readonlyOffspringTitle
  )
  const familyTree = computed(() =>
    buildFamilyTree({
      playerName: playerStore.name || '桂冈',
      playerRealm: playerStore.realmDisplayName,
      wives: playerStore.wives || [],
      offspring: offspringList.value,
      population: playerStore.offspring?.population || null
    })
  )
  const offspringRows = computed(() =>
    offspringList.value.map(c => ({
      key: String(c.id),
      name: c.name || '',
      realm: c.hasRoot ? offspringRealmNameOf(c.realmLevel) : '凡人',
      rootCount: Number(c.rootCount) || 0,
      status:
        c.status === 'fallen' ? '陨落' : c.status === 'passed_away' ? '寿终' : '在世'
    }))
  )
  const offspringColumns = [
    { title: '姓名', key: 'name' },
    { title: '境界', key: 'realm' },
    { title: '灵根', key: 'rootCount', render: row => (row.rootCount ? `${row.rootCount} 根` : '无') },
    { title: '状态', key: 'status' }
  ]
  const openReadonly = tab => {
    readonlyTab.value = tab
    readonlyShow.value = true
  }

  const reportShow = ref(false)
  const backHome = () => router.replace('/')

  /** 重开新档：store 封装清库 + $reset + 初始化，再启钟回主界面 */
  const restartFresh = async () => {
    try {
      await playerStore.restartFreshSave()
      playerStore.startClock()
      await router.replace('/')
      message.success('已重开新档')
    } catch (error) {
      message.error('重开失败：' + (error?.message || '未知错误'))
    }
  }
  const confirmRestart = () => {
    dialog.warning({
      title: texts.restartButton,
      content: texts.restartConfirm,
      positiveText: texts.restartButton,
      negativeText: texts.confirmCancel,
      onPositiveClick: restartFresh
    })
  }

  /** 导入存档：与设置页同一入口（先验后写），导入后按存档结果进主界面或结局页 */
  const onImportSave = data => {
    const reader = new FileReader()
    reader.onload = async e => {
      try {
        await playerStore.importData(e.target.result)
        playerStore.startClock()
        message.success('存档导入成功！')
        await router.replace(playerStore.endgameLocked ? '/endgame' : '/')
      } catch (error) {
        message.error('导入失败：' + (error?.message || '未知错误'))
      }
    }
    reader.readAsText(data.file.file)
  }
</script>

<style scoped>
  .endgame-page {
    max-width: 960px;
    margin: 0 auto;
  }

  .endgame-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .endgame-title {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 1px;
    color: var(--ui-ink);
  }

  .endgame-body {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .endgame-lead {
    margin: 0;
    font-size: 15px;
    line-height: 1.9;
    color: var(--ui-ink);
  }

  .endgame-section {
    padding-top: 12px;
    border-top: 1px solid var(--ui-line);
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }

  .section-title {
    font-size: 14px;
    font-weight: 700;
    color: var(--ui-ink);
  }

  .name-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .death-line {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
    font-size: 13px;
    color: var(--ui-ink-sub);
  }

  .death-label {
    font-weight: 600;
  }

  .milestone-list {
    margin: 0;
    padding-left: 20px;
    font-size: 13px;
    line-height: 1.9;
    color: var(--ui-ink-sub);
  }

  .milestone-date {
    margin-left: 10px;
    font-size: 12px;
    color: var(--ui-gold);
  }

  .milestone-note {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--ui-ink-sub);
    opacity: 0.82;
  }

  .readonly-entry {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .endgame-footer {
    display: flex;
    justify-content: flex-end;
  }
</style>
