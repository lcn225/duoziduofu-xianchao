<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题取消。「正在探索 / 尚未出发」由下面的卡片标题表达，
         「养伤」页内已有 alert，不再在标题栏重复一遍。 -->
    <n-layout-content>
      <div class="explore-wrap">
        <n-alert v-if="playerStore.idleModeNotice" type="warning" closable @close="playerStore.clearIdleModeNotice()">
          {{ playerStore.idleModeNotice }}
        </n-alert>

        <n-alert v-if="playerStore.isInjured" type="error" show-icon>
          探索战败，正在家中养伤。养伤期间无法外出，剩余
          {{ formatCountdown(playerStore.injuryRemainingSeconds) }}。
        </n-alert>

        <!-- 未出发：选地点 -->
        <n-card v-if="!isExploring" title="选择去处" :bordered="false">
          <n-grid :cols="gridCols" :x-gap="12" :y-gap="12">
            <n-grid-item v-for="location in locationCards" :key="location.id">
              <n-card
                :title="location.name"
                size="small"
                hoverable
                class="location-card"
                :class="{ 'is-locked': !location.enterable }"
              >
                <n-space vertical>
                  <n-text depth="3" class="location-desc">{{ location.description }}</n-text>
                  <n-space justify="space-between" align="center">
                    <n-text>推荐境界：{{ realmOf(location.minLevel) }}</n-text>
                    <n-text depth="3" class="location-tier">{{ location.tierLabel }}</n-text>
                  </n-space>
                  <n-space align="center" :size="6">
                    <n-text depth="3">当前胜率</n-text>
                    <n-tag size="small" :type="location.winTagType">{{ location.winLabel }}</n-tag>
                  </n-space>
                  <n-space class="location-tags">
                    <n-tag v-for="tag in location.eventTendencies" :key="tag" size="small" type="info">
                      {{ tag }}
                    </n-tag>
                  </n-space>
                  <n-button
                    type="primary"
                    block
                    :disabled="!playerStore.canStartExploration || !location.enterable"
                    @click="depart(location)"
                  >
                    {{ location.enterable ? '出发' : `${realmOf(location.minLevel)}解锁` }}
                  </n-button>
                </n-space>
              </n-card>
            </n-grid-item>
          </n-grid>
        </n-card>

        <!-- 探索中：场景 + 状态 + 流水账 -->
        <template v-else>
          <!-- 2026-12-25 补动画：探索场景接入（P28.2 横版卷轴）。
               纯表现层，不读不写结算：长岭乡远景 / 近景滚动 + 人物皮肤（练气走路 walk-alpha.webm /
               筑基骑黑猪「悟能」ride-pig.webm / 金丹御盾飞行 ride-shield.webm，按 playerStore.realmTier 切）。
               ⚠ 整幅画面按卡片宽度等比缩放（基准 = #/animtest 用户调好的 1028px 舞台）。
               2026-12-26 #50 起三皮肤各有一套基准（SCENE_BASE_BY_SKIN）：场景高都 220，但人物高 / 脚底离地 /
               远景近景速度 / 放大倍数分开——走路慢、骑猪中速、御盾最快且人物更小、离地更高；
               只改高度不改人物和速度会让人物占比变大、地面滚动相对变快（2026-12-25 两次修正）。
               切页随组件销毁停，后台由 ExploreScene 自己暂停（不补播）；叙事弹窗弹出时停背景。 -->
          <n-card :bordered="false" class="scene-card">
            <div ref="sceneBox" class="scene-box">
              <ExploreScene
                :skin="heroSkin"
                :scene-height="scene.sceneHeight"
                :hero-height="scene.heroHeight"
                :far-speed="scene.farSpeed"
                :near-speed="scene.nearSpeed"
                :hero-ground="sceneBase.ground"
                :hero-x="sceneBase.x"
                :far-scale="sceneBase.farScale"
                :near-scale="sceneBase.nearScale"
                :paused="!!narrative"
              />
            </div>
          </n-card>

          <n-card title="正在探索" :bordered="false">
            <n-space vertical size="large">
              <n-descriptions :column="descColumns" label-placement="left" bordered>
                <n-descriptions-item label="去处">
                  {{ playerStore.explorationLocation?.name || '未知' }}
                </n-descriptions-item>
                <n-descriptions-item v-if="showsEventProgress" label="下一次遭遇">
                  <template v-if="coreTier">{{ formatRealCountdown(coreSecondsLeftReal) }}</template>
                  <template v-else>{{ formatCountdown(playerStore.explorationNextEventInSeconds) }}</template>
                </n-descriptions-item>
                <n-descriptions-item label="结算节奏">
                  {{ cadenceText }}
                </n-descriptions-item>
                <n-descriptions-item :label="coreTier ? '已遇事件（按槽折算）' : '已遇事件'">
                  {{ stats.events }}
                </n-descriptions-item>
                <n-descriptions-item label="战斗胜 / 负">
                  {{ stats.wins }} / {{ stats.losses }}
                </n-descriptions-item>
                <n-descriptions-item label="叙事">
                  {{ stats.narratives }}
                </n-descriptions-item>
                <n-descriptions-item label="灵石（一阶）">
                  {{ stats.stones }}
                </n-descriptions-item>
                <n-descriptions-item label="物品 / 残页">
                  {{ stats.items }} / {{ stats.fragments }}
                </n-descriptions-item>
                <n-descriptions-item label="功法 / 宝匣">
                  {{ stats.arts }} / {{ stats.chests }}
                </n-descriptions-item>
              </n-descriptions>

              <n-progress
                v-if="showsEventProgress"
                class="event-progress"
                :class="{ 'is-big-event': coreTier }"
                type="line"
                :percentage="eventProgressPct"
                :show-indicator="false"
                processing
              />
              <n-text v-else depth="3" style="font-size: 13px">
                {{ fastClockHint }}
              </n-text>

              <n-space class="status-row" justify="space-between" align="center">
                <n-text depth="3">
                  <template v-if="coreTier">
                    金丹行止以一周为度，途中胜负不再单独记伤（预期行为）。切换页面仍会继续。
                  </template>
                  <template v-else>
                    同境界胜率 70%，高 1 小境界 90%，高 2 小境界 100%；战败只损失当次事件，调息后继续上路。
                    切换页面仍会继续。
                  </template>
                </n-text>
                <n-button type="warning" secondary @click="returnHome">回镇守</n-button>
              </n-space>
            </n-space>
          </n-card>

          <n-card title="流水账" :bordered="false">
            <template #header-extra>
              <n-text depth="3" style="font-size: 12px">最新在上</n-text>
            </template>
            <div ref="logEl" class="explore-log">
              <div v-if="!logs.length" class="explore-empty">还没有遭遇，先走走看。</div>
              <div v-for="(entry, i) in logs" :key="i" class="explore-log-row" :class="`kind-${entry.kind}`">
                <span class="explore-time">{{ formatClock(entry.at) }}</span>
                <span class="explore-text">{{ entry.text }}</span>
              </div>
            </div>
          </n-card>
        </template>
      </div>
    </n-layout-content>

    <!--
      叙事弹窗（《探索系统》§9.1，2026-10-22 Q1 定稿）：阻塞 UI，但**不暂停时钟**。
      ⚠ 不进 `clock.js` 的 PAUSE_ROUTES —— 内宅是同类先例，加进去会连带停掉镇守与日常循环。
      ⚠ `:show` 是单向绑定，不是 v-model：遮罩/ESC 都不能关，出口只有两个选项；
        一个都不点，20 秒后由 store 自动选善意（日志标「超时自动」）。
      ⚠ 奖励在选项落地时才入账，所以弹窗开着的时候不扣也不给。
    -->
    <n-modal
      :show="!!narrative"
      preset="dialog"
      :title="narrative?.eventName || '路上遇到'"
      :closable="false"
      :mask-closable="false"
      :close-on-esc="false"
      :style="{ maxWidth: '90vw', width: '560px' }"
    >
      <div v-if="narrative" class="stack">
        <n-text>{{ narrative.prompt }}</n-text>
        <n-progress type="line" :percentage="narrativePct" :show-indicator="false" status="warning" />
        <n-text depth="3" style="font-size: 12px">
          {{ narrativeSecondsLeft }} 秒后自动选择「{{ autoOptionLabel }}」；时钟不会停，探索照常推进。
        </n-text>
        <n-space justify="end">
          <n-button
            v-for="option in narrative.options"
            :key="option.id"
            :type="option.id === narrative.autoChoice ? 'primary' : 'default'"
            @click="chooseNarrative(option.id)"
          >
            {{ option.label }}
          </n-button>
        </n-space>
      </div>
    </n-modal>
  </n-layout>
</template>

<script setup>
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { usePlayerStore } from '../stores/player'
  import ExploreScene from '../components/ExploreScene.vue'
  import { getRealmName } from '../plugins/realm'
  import { locations } from '../plugins/locations'
  import {
    TUNING as EXP_TUNING,
    battleWinChanceOf,
    canEnterLocation,
    eventIntervalSeconds,
    normalizeExplorationStats,
    tierBandOf
  } from '../plugins/exploration'
  import { formatClock, formatCountdown, formatRealCountdown } from '../plugins/dayDate'
  import { secondsPerGameHourOf } from '../plugins/gameClock'

  const router = useRouter()
  const playerStore = usePlayerStore()
  const logEl = ref(null)

  /**
   * 窄屏列数（2026-10-21 用户反馈：手机上汇总区挤成一团、地点卡两列太窄）。
   *
   * Naive 的 `n-descriptions` 只认数字列数，`n-grid` 的 `responsive` 在 `cols` 是
   * 数字时不解析断点 —— 所以这里用窗口宽度自己算，别指望组件属性。
   */
  const descColumns = ref(3)
  const gridCols = ref(2)
  const syncColumns = () => {
    const w = typeof window === 'undefined' ? 1200 : window.innerWidth
    descColumns.value = w < 640 ? 1 : w < 960 ? 2 : 3
    gridCols.value = w < 720 ? 1 : 2
  }
  syncColumns()

  /**
   * 探索场景等比缩放：基准是 #/animtest 用户调好的 1028px 宽舞台，按卡片实际宽度算同一个系数 k，
   * 场景高 / 人物高 / 两层速度同乘；离地%、横向% 与放大倍数（相对场景高）不乘，自动跟着缩。
   * 只缩场景不缩人物 → 人物显得巨大、滚动相对变快（12-25 踩过）。
   *
   * 2026-12-26 #50 三皮肤分别调定（此前三套皮肤共用一组基准，现已拆开）：
   *   walk  练气步行：场景高 220 / 人物 94 / 离地 8%  / 远景 9  / 近景 20  / 远景放大 1.06 / 近景放大 2.14
   *   pig   筑基骑猪：场景高 220 / 人物 104 / 离地 10% / 远景 28 / 近景 108 / 远景放大 1.06 / 近景放大 2.14
   *   float 金丹御盾：场景高 220 / 人物 78 / 离地 30% / 远景 60 / 近景 480 / 远景放大 1.06 / 近景放大 1.42
   * 三套横向都是 46%；御盾浮空四参（4px·5.2s / ±9px·8.4s）三皮肤相同，沿用 ExploreScene 默认值。
   */
  const TUNED_STAGE_WIDTH = 1028
  const SCENE_BASE_BY_SKIN = {
    walk: { height: 220, hero: 94, far: 9, near: 20, ground: 8, x: 46, farScale: 1.06, nearScale: 2.14 },
    pig: { height: 220, hero: 104, far: 28, near: 108, ground: 10, x: 46, farScale: 1.06, nearScale: 2.14 },
    float: { height: 220, hero: 78, far: 60, near: 480, ground: 30, x: 46, farScale: 1.06, nearScale: 1.42 }
  }
  /**
   * 人物皮肤按玩家内功境界段切：练气步行 `walk` / 筑基骑黑猪「悟能」`pig` / 金丹御盾飞行 `float`。
   * 三套素材同画布 640×360、人物像素级同高，但各皮肤在探索页的显示高度 / 速度 / 落点各自调定（见上表）。
   * 御盾的上下浮动与前后微摆由 ExploreScene 的 float CSS 动画叠（连续缓动），素材本身是原地循环。
   */
  const heroSkin = computed(() => (playerStore.realmTier === 'qi' ? 'walk' : playerStore.realmTier === 'core' ? 'float' : 'pig'))
  const sceneBase = computed(() => SCENE_BASE_BY_SKIN[heroSkin.value] || SCENE_BASE_BY_SKIN.walk)
  const sceneBox = ref(null)
  const sceneWidth = ref(TUNED_STAGE_WIDTH)
  const scene = computed(() => {
    const k = Math.min(Math.max(sceneWidth.value / TUNED_STAGE_WIDTH, 0.35), 1.35)
    const base = sceneBase.value
    return {
      sceneHeight: +(base.height * k).toFixed(1),
      heroHeight: +(base.hero * k).toFixed(1),
      farSpeed: +(base.far * k).toFixed(2),
      nearSpeed: +(base.near * k).toFixed(2)
    }
  })
  let sceneRo = null
  watch(sceneBox, el => {
    sceneRo?.disconnect()
    sceneRo = null
    if (!el || typeof ResizeObserver === 'undefined') return
    sceneRo = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width
      if (w > 0) sceneWidth.value = w
    })
    sceneRo.observe(el)
  })
  onMounted(() => window.addEventListener('resize', syncColumns))
  onBeforeUnmount(() => {
    window.removeEventListener('resize', syncColumns)
    sceneRo?.disconnect()
  })

  const isExploring = computed(() => playerStore.isExploring)
  // 存储仍按时间正序追加；**渲染时倒过来，最新的在最上面**（P15.2）
  const logs = computed(() => [...(playerStore.exploration.log || [])].reverse())
  const stats = computed(() => normalizeExplorationStats(playerStore.exploration.stats))

  const locationCards = computed(() =>
    locations.map(location => {
      const enterable = canEnterLocation(playerStore.level, location)
      const chance = battleWinChanceOf(playerStore.level, location.minLevel)
      // 阶按**玩家境界段**取两档（练气 一/二阶），地图只调段内高阶概率。
      // 换掉 2026-10-22 之前的「主掉 T3 · 辅掉 T2」：T 是地图阶，不是物品阶，玩家看不懂。
      const band = tierBandOf(playerStore.level)
      const low = tierLabelOf(band.low)
      const high = tierLabelOf(band.high)
      const highPct = Math.round(Math.min(Math.max(Number(location.highTierChance) || 0, 0), 1) * 100)
      const tierLabel =
        highPct <= 0
          ? `主掉${low}材料`
          : highPct >= 100
            ? `主掉${high}材料`
            : highPct > 50
              ? `主掉${high}材料 ${highPct}% · 偶掉${low} ${100 - highPct}%`
              : `主掉${low}材料 ${100 - highPct}% · 偶掉${high} ${highPct}%`
      return {
        ...location,
        enterable,
        tierLabel,
        winLabel: !enterable ? '不可进入' : `${Math.round(chance * 100)}%`,
        winTagType: !enterable ? 'default' : chance >= 1 ? 'success' : chance >= 0.9 ? 'info' : 'warning'
      }
    })
  )

  // —— 叙事弹窗（《探索系统》§9.1）——
  const narrative = computed(() => playerStore.explorationNarrative)
  const narrativeSecondsLeft = computed(() => playerStore.explorationNarrativeSecondsLeft)
  const narrativePct = computed(() =>
    Math.min(Math.max((narrativeSecondsLeft.value / EXP_TUNING.narrativeTimeoutRealSeconds) * 100, 0), 100)
  )
  const autoOptionLabel = computed(() => {
    const current = narrative.value
    if (!current) return ''
    return (current.options || []).find(o => o.id === current.autoChoice)?.label || '相助'
  })
  const chooseNarrative = optionId => playerStore.chooseNarrative(optionId)

  /**
   * 三段口径（《探索系统》§9.3 / B15-a；⚠ 判据用 `realmTier`，别把金丹当成 24×）：
   *   练气  1×   → 每 2 游戏小时 1 次，进度条可读
   *   筑基 24×   → 每 2 游戏小时 ≈ 0.33 现实秒，进度条看不出，只留说明
   *   金丹 168×  → **每 1 游戏周 1 个大事件**（收益 ×84），约 4.0 现实秒一次
   *                ⇒ 进度条重新有意义（2026-11-21 落地，真源 §9.3 / R70）
   */
  const ascended = computed(() => playerStore.isAscendedRealm)
  const coreTier = computed(() => playerStore.realmTier === 'core')
  /** 有进度条 / 有倒计时：练气 + 金丹；筑基（24×）没有 */
  const showsEventProgress = computed(() => !ascended.value || coreTier.value)
  const fastClockRateText = computed(() => '24× 加速：每 2 游戏小时 ≈ 0.33 现实秒，每秒约 3 次')
  const cadenceText = computed(() => {
    if (coreTier.value) {
      return '每 1 游戏周（7 游戏天）1 个大事件 · 金丹下约 4 现实秒 · 收益 ≈ 84 次旧遭遇'
    }
    if (ascended.value) return fastClockRateText.value
    return '每 1 时辰（2 游戏小时）1 次 · 约 8 现实秒'
  })
  const fastClockHint = computed(
    () =>
      '24× 加速中：事件结算太快，不再显示单次进度。' +
      '叙事事件按「相助」自动结算并记入流水，不再弹窗。'
  )

  const eventProgressPct = computed(() => {
    const total = eventIntervalSeconds(EXP_TUNING, playerStore.realmTier || 'qi')
    const left = playerStore.explorationNextEventInSeconds
    if (!total) return 0
    return Math.min(Math.max(((total - left) / total) * 100, 0), 100)
  })

  /**
   * 金丹段「下一次遭遇」按**现实秒**读（1 游戏天 ≈ 0.571 现实秒）：
   * 按游戏时间显示会变成「168 小时」而且一秒掉 42 小时，没法看。
   */
  const coreSecondsLeftReal = computed(() => {
    const perRealSecond = secondsPerGameHourOf(playerStore.realmTier) * 3600
    if (!(perRealSecond > 0)) return 0
    return playerStore.explorationNextEventInSeconds / perRealSecond
  })

  const realmOf = level => getRealmName(Math.max(Number(level) || 1, 1)).name
  /** 1~5 → 一阶…五阶（别再写 T 了，玩家看不懂） */
  const tierLabelOf = tier =>
    `${['', '一', '二', '三', '四', '五'][Number(tier) || 1] || tier}阶`

  const depart = location => {
    const r = playerStore.startExploration(location.id)
    if (!r.ok && r.reason) playerStore.setIdleModeNotice(r.reason)
  }

  const returnHome = () => {
    const r = playerStore.switchIdleMode('garrison')
    if (r.ok) router.push('/')
  }

  // 2026-11-26 #2：战败不再强制回家，页面不再因 `isInjured` 跳转
  //（老档残留的养伤记录仍会在进入探索前被 `startExploration` 拦住）。

  // 最新在上 → 新记录出现时回到**顶部**（不是滚到底）
  watch(
    () => logs.value.length,
    async () => {
      await nextTick()
      if (logEl.value) logEl.value.scrollTop = 0
    }
  )
</script>

<style scoped>
  .explore-wrap {
    display: flex;
    flex-direction: column;
    gap: 12px;
    /* 2026-10-31 用户要求：选择去处的卡片要和上面的状态条左右对齐。
       原来是 `padding: 12px` + `max-width: 1100px` 居中 —— 比内容区窄 68px、还内缩 12px。
       `.content-wrapper` 已经给了 16px 内边距，这里不再加任何边距。 */
  }

  /* 叙事弹窗正文：不用 n-space vertical（动态子节点 0 → N 会重复渲染，踩过两次） */
  .stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .is-locked {
    opacity: 0.55;
  }

  /* 四张地点卡等高：描述行数不同也不会让按钮/标签上下错位 */
  .location-card {
    height: 100%;
  }

  .location-card :deep(.n-card__content) {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  /* 只作用于卡片里最外层那个纵向 n-space，不影响内部横向 n-space */
  .location-card :deep(.n-card__content > .n-space) {
    flex: 1;
  }

  /* 按钮永远贴底，左右两列对齐 */
  .location-card :deep(.n-card__content > .n-space > .n-space-item:last-child) {
    margin-top: auto;
  }

  /* 描述固定两行高度、标签行固定一行高度，让中间信息行也对齐 */
  .location-desc {
    display: block;
    min-height: 2.9em;
  }

  .location-tier {
    white-space: nowrap;
  }

  .location-tags {
    min-height: 24px;
  }

  .explore-log {
    /* 小屏占满大半屏会让上面的汇总区完全没有滚动空间 */
    height: min(360px, 45vh);
    overflow-y: auto;
    padding: 8px 12px;
    border-radius: 8px;
    background: rgba(128, 128, 128, 0.06);
    font-size: 14px;
    line-height: 1.9;
  }

  .explore-log-row {
    display: flex;
    gap: 12px;
  }

  /* 窄屏：说明文字与「回镇守」按钮上下排，别互相抢宽度 */
  @media (max-width: 720px) {
    .status-row {
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
    }
  }

  .explore-time {
    flex: 0 0 52px;
    color: #888;
    font-variant-numeric: tabular-nums;
  }

  .explore-text {
    flex: 1;
  }

  .kind-find .explore-text {
    color: #18a058;
  }

  /* 金丹大事件（每游戏周一条）：金色，与普通发现区分 */
  .kind-big .explore-text {
    color: #d48806;
    font-weight: 600;
  }

  /* 金丹读条：时钟每现实秒把进度推 25%，补一段线性过渡让它看起来是连续的 4 秒 */
  .event-progress.is-big-event :deep(.n-progress-graph-line-fill) {
    transition: width 0.95s linear;
  }

  .kind-battle .explore-text {
    color: #2080f0;
  }

  .kind-defeat .explore-text {
    color: #d03050;
    font-weight: 600;
  }

  .kind-adventure .explore-text {
    color: #d48806;
    font-weight: 600;
  }

  .kind-narrative .explore-text {
    color: #7b61ff;
  }

  .kind-nothing .explore-text {
    color: #999;
  }

  .explore-empty {
    color: #999;
    padding: 24px 0;
    text-align: center;
  }
</style>
