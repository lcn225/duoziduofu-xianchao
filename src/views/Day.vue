<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题全站取消 —— 「镇守」这个名字由导航第二行承担，
         页面从状态卡直接进内容。别在这里补回 n-page-header。 -->
    <n-layout-content>
      <!-- B5.5（2026-10-31）：外层 borderless 卡 + n-space vertical → 页级 page-stack + 分区框。
           规则见 UI 视觉规范 §2：区与区 24px，区内子块用 :bordered="false" 的 n-card。
           内容一字未动，只是换了结构。 -->
      <div class="page-stack">
          <!-- 开局红包：2026-11-20 起**直接入账**（旧「一个月月俸」走 90/10 拆分，
               贡献点与可提现都要练气六层开飞鹰门才看得见，开局等于空头支票） -->
          <n-alert v-if="playerStore.isNewPlayer" type="success" title="开局红包" show-icon>
            <n-space align="center" :size="12">
              <n-text>开局红包：{{ salaryText }}。点「领取」即入账；此后每个游戏月，月俸自动到账。</n-text>
              <n-button type="success" size="small" @click="receiveNewPlayerGift">领取</n-button>
            </n-space>
          </n-alert>

          <!-- ============ 修行状态：双资源 + 修行进度 ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">修行状态</span>
            </div>
            <div class="zone-body">
          <!-- ============ 双资源 ============ -->
          <!-- B5.5：n-space + `flex: 1 1 auto` 的进度条在 zone-body（flex 列）里会塌成 0 宽，
               改用 grid 的 `.meter-row`：标签 / 进度条 / 数值三列自己定宽。 -->
          <div class="meter-stack">
            <div class="meter-row">
              <n-text depth="3" class="meter-label">体力</n-text>
              <n-progress
                type="line"
                :height="8"
                :percentage="staminaPct"
                :color="staminaColor"
                rail-color="var(--ui-track)"
                :show-indicator="false"
              />
              <n-text class="meter-value">
                {{ Math.round(playerStore.stamina) }} / {{ playerStore.staminaMax }}
              </n-text>
            </div>

            <div class="meter-row">
              <n-text depth="3" class="meter-label">
                精力
                <n-tooltip trigger="hover">
                  <template #trigger><n-text depth="3" style="cursor: help">ⓘ</n-text></template>
                  用途：做百艺用的。<br />
                  消耗：每种百艺每天扣一次——炼丹 30、制符 30、炼阵 35、炼器 35。<br />
                  补充：打坐每小时 +10，睡觉每小时 +5，上限 100。
                </n-tooltip>
              </n-text>
              <n-progress
                type="line"
                :height="8"
                :percentage="focusPct"
                color="var(--ui-jade)"
                rail-color="var(--ui-track)"
                :show-indicator="false"
              />
              <n-text class="meter-value">
                {{ Math.round(playerStore.focus) }} / {{ playerStore.focusMax }}
              </n-text>
            </div>
          </div>

          <!-- ============ 修行进度 ============ -->
          <div class="meter-stack">
            <div class="meter-row is-cultivation">
              <n-text depth="3" class="meter-label">内功</n-text>
              <n-text class="meter-realm">{{ playerStore.realm }}</n-text>
              <n-progress
                type="line"
                :height="8"
                :percentage="cultivationPct"
                color="var(--ui-jade)"
                rail-color="var(--ui-track)"
                :show-indicator="false"
              />
              <n-text class="meter-value">
                修为 {{ Math.floor(playerStore.cultivation) }} / {{ playerStore.maxCultivation }}
              </n-text>
            </div>
            <div class="meter-row is-cultivation">
              <n-text depth="3" class="meter-label">外功</n-text>
              <n-text class="meter-realm">{{ playerStore.bodyRealm }}</n-text>
              <n-progress
                type="line"
                :height="8"
                :percentage="bodyCultivationPct"
                color="var(--ui-gold)"
                rail-color="var(--ui-track)"
                :show-indicator="false"
              />
              <n-text class="meter-value">
                体魄 {{ Math.floor(playerStore.bodyCultivation) }} / {{ playerStore.maxBodyCultivation }}
              </n-text>
            </div>
          </div>
            <!-- 炼体药浴（B4a）：五系药力 + 下一轮会吃哪些灵材。
                 设计《炼体药浴》§六.2 明确要求「必须给玩家一个会自动消耗哪些材料的预览」。 -->
            <div v-if="bodyEnabled" class="bath">
              <div class="bath-row">
                <span class="bath-title">药浴</span>
                <span class="bath-cells">
                  <span v-for="el in BATH_ELEMENTS" :key="el" class="bath-cell">
                    <span class="bath-el">{{ BATH_ELEMENT_LABELS[el] }}</span>
                    <span
                      class="bath-track"
                      :title="`${BATH_ELEMENT_LABELS[el]}系：${Math.round(bathMedicine[el])} / 上限 ${bathCap}，每系要 ≥ ${bathFloor} 才能吸`"
                    >
                      <n-progress
                        type="line"
                        :percentage="bathPct[el]"
                        :height="6"
                        :show-indicator="false"
                        color="var(--ui-jade)"
                        rail-color="var(--ui-track)"
                      />
                      <!-- 吸收下限：五系都越过这条竖线才吸得到 -->
                      <span class="bath-floor" :style="{ left: `${bathFloorPct}%` }" />
                    </span>
                    <span class="bath-num">{{ Math.round(bathMedicine[el]) }}/{{ bathCap }}</span>
                  </span>
                </span>
              </div>
              <n-text depth="3" class="bath-preview">
                竖线 = 吸收下限（五系都过线才吸一次）；{{ bathPreviewText }}
              </n-text>
              <!-- #38 炼体缺料就地应答：缺哪几系 + 就地给去处，跨页跳转只作兜底 -->
              <div v-if="bathShortageHint" class="bath-shortage">
                <n-text depth="3" style="font-size: 12px">{{ bathShortageHint.text }}</n-text>
                <span class="bath-shortage-links">
                  <n-button text size="tiny" type="primary" @click="router.push('/shop')">去坊市兑换 →</n-button>
                  <n-button text size="tiny" type="primary" @click="router.push('/estate')">去乡间建设 →</n-button>
                  <n-button text size="tiny" type="primary" @click="router.push('/exploration')">去探索 →</n-button>
                </span>
              </div>
            </div>

            <n-text depth="3" style="font-size: 13px">
              「练功」：一小时的灵力，当场换成修为。
              炼体走药浴：吃灵材攒五系药力，五系都过线才吸一次，不耗灵力。
              巡视、炼体、炼器占去白天，练功就少，修为也慢。
            </n-text>

            <!-- 2026-10-20 引导：修为顶到上限、但被契合度/灵地门槛拦住时，
                 玩家在镇守页只会看到进度条停住，不知道要去哪处理。 -->
            <n-alert v-if="breakthroughBlocked" type="warning" show-icon>
              修为已到门槛，突破还差一步。
              <n-button text type="warning" style="font-weight: 600" @click="goCultivation">
                去修炼 →
              </n-button>
              <br />
              <n-text depth="3" style="font-size: 12px">
                {{
                  !playerStore.isLandTierSufficient
                    ? `要更高品阶的灵地，眼下在「${playerStore.currentSpiritLand?.name}」。`
                    : `契合还差 ${(playerStore.nextGateGap * 100).toFixed(1)}%。`
                }}
              </n-text>
              <br />
              <n-text depth="3" style="font-size: 12px">
                修为已满，再练只涨功法熟练度，不出灵力。
              </n-text>
            </n-alert>
            </div>
          </section>

          <!-- ============ 养伤 ============ -->
          <section v-if="playerStore.isInjured" class="zone">
            <div class="zone-head">
              <span class="zone-title">养伤</span>
            </div>
            <div class="zone-body">
              <n-alert type="error" show-icon>
                探索战败，重伤回家。养伤期间<strong>不能干活、不能外出</strong>，镇守日常暂停。
              </n-alert>
              <n-descriptions :column="2" size="small" bordered>
                <n-descriptions-item label="剩余">
                  {{ formatCountdown(playerStore.injuryRemainingSeconds) }}
                </n-descriptions-item>
                <n-descriptions-item label="状态">养伤中 · 日常暂停</n-descriptions-item>
              </n-descriptions>
              <n-progress
                type="line"
                :percentage="playerStore.injuryProgressPct"
                indicator-placement="inside"
                status="error"
              />
              <n-text depth="3">
                这 1 个游戏天不会练功、巡视或互动；养伤结束会自动恢复日常。
              </n-text>
            </div>
          </section>

          <template v-if="!playerStore.isInjured">
            <!-- ============ 今日进度（筑基 24× / 金丹 168×）：一天只有 4 / 0.57 现实秒，
                 没有进度条就看不出「这一天跑到哪了」 ============ -->
            <section v-if="ascended" class="zone">
              <div class="zone-head">
                <span class="zone-title">今日进度</span>
                <n-text depth="3" style="font-size: 13px">
                  {{ formatClock(playerStore.clockGameTime) }} · {{ shichenOf(playerStore.clockGameTime) }}
                </n-text>
              </div>
              <div class="zone-body">
                <n-progress
                  type="line"
                  :percentage="dayProgressPct"
                  color="var(--ui-jade)"
                  rail-color="var(--ui-track)"
                  :height="8"
                  :show-indicator="false"
                />
                <n-text depth="3" style="font-size: 13px">
                  {{ fastClockNote }}。日程照常推进；来不及查看的进度，会记入「昨日战报」。
                </n-text>
              </div>
            </section>

            <!-- ============ 昨日战报（筑基后 24× / 金丹 168× 的主视图，P55-b） ============
                 《时间刻度修订方案》§6.2 #6：加速后一天只有 4 / 0.57 现实秒，
                 实时任务条与流水账肉眼不可读，Day 页降级成「昨日战报」。
                 注意：**小循环引擎照跑**（和离线结算同一条路），只是不再实时展示。 -->
            <section v-if="ascended" class="zone">
              <div class="zone-head">
                <span class="zone-title">昨日战报</span>
              </div>
              <div class="zone-body">
                <n-text depth="3" style="font-size: 13px">
                  {{ fastClockNote }}。日程照常跑，这里只报昨天。
                </n-text>
                <n-descriptions v-if="yesterday" :column="2" size="small" label-placement="left" bordered>
                  <n-descriptions-item label="日次">第 {{ yesterday.dayIndex + 1 }} 日</n-descriptions-item>
                  <n-descriptions-item label="练功">
                    {{ (yesterday.hours.practice || 0).toFixed(1) }} 小时
                  </n-descriptions-item>
                  <n-descriptions-item label="巡视">
                    {{ (yesterday.hours.patrol || 0).toFixed(1) }} 小时
                  </n-descriptions-item>
                  <n-descriptions-item label="炼体">
                    {{ (yesterday.hours.body || 0).toFixed(1) }} 小时
                  </n-descriptions-item>
                  <n-descriptions-item label="修为">
                    +{{ Math.round(yesterday.cultivation).toLocaleString() }}
                  </n-descriptions-item>
                  <n-descriptions-item label="体魄">
                    +{{ Math.round(yesterday.bodyCultivation).toLocaleString() }}
                  </n-descriptions-item>
                  <n-descriptions-item label="灵兽同修">
                    +{{ Math.round(yesterday.petXp || 0).toLocaleString() }} 经验
                  </n-descriptions-item>
                  <n-descriptions-item label="妻妾互动">{{ yesterday.interact }} 位</n-descriptions-item>
                  <n-descriptions-item label="百艺出品">
                    {{ yesterday.products.length ? yesterday.products.join('、') : '—' }}
                  </n-descriptions-item>
                </n-descriptions>
                <n-text v-else depth="3" style="font-size: 13px">
                  要跑完一整天，这里才有战报。明天 06:00 见。
                </n-text>
              </div>
            </section>

            <!-- 实时视图：**只有练气期**展示（筑基后一天 4 秒，读不出来，见上） -->
            <template v-if="!ascended">
          <!-- ============ 今日安排（当前任务条 + 日程 + 动作） ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">今日安排</span>
              <n-text depth="3" style="font-size: 13px">
                <n-text strong>当前：{{ taskView?.label || '—' }}</n-text>
                {{
                  taskView
                    ? ` · 剩余 ${formatCountdown(taskView.remainingSeconds)}${
                        taskView.phase === 'loop' ? `（本轮 ${formatDuration(taskView.totalSeconds)}）` : ''
                      }`
                    : ''
                }}
              </n-text>
            </div>
            <div class="zone-body">
              <n-progress
                type="line"
                :percentage="taskView?.progressPct || 0"
                :color="phaseColor"
                :show-indicator="false"
              />
            <div class="day-stage">
              <div class="day-stage-anim">
                <DayAnimation
                  :kind="taskView?.kind || 'idle'"
                  :anim-kind="bodyAnimKind"
                  :height="300"
                />
              </div>
              <div ref="scheduleBox" class="day-stage-schedule">
                <div
                  v-for="row in schedule"
                  :key="row.key"
                  class="schedule-row"
                  :class="{ 'is-doing': row.status === 'doing' }"
                >
                  <span class="mark">{{ MARK[row.status] }}</span>
                  <n-text :depth="row.status === 'todo' ? 3 : 1">{{ row.label }}</n-text>
                  <n-tag v-if="row.deferred" size="tiny" :bordered="false">后续开放</n-tag>
                  <n-text v-else-if="row.note" depth="3" style="font-size: 12px">{{ row.note }}</n-text>
                </div>
              </div>
            </div>
            </div>
          </section>

          <!-- ============ 今日统计 ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">今日统计</span>
            </div>
            <div class="zone-body">
              <n-grid :cols="6" :x-gap="12" :y-gap="8">
                <n-grid-item><n-statistic label="练功" :value="summary.practice" suffix=" 轮" /></n-grid-item>
                <n-grid-item><n-statistic label="炼体" :value="summary.body" suffix=" 轮" /></n-grid-item>
                <n-grid-item><n-statistic label="百艺" :value="summary.arts" suffix=" 轮" /></n-grid-item>
                <n-grid-item><n-statistic label="互动" :value="summary.interact" suffix=" 位" /></n-grid-item>
                <n-grid-item>
                  <n-statistic label="练功时长" :value="summary.spiritHours.toFixed(1)" suffix=" 游戏小时" />
                </n-grid-item>
                <!-- P43：出战灵兽的同修等级与本级经验（流水账里只报增量，这里报进度） -->
                <n-grid-item>
                  <n-statistic label="灵兽同修" :value="petProgressText" />
                </n-grid-item>
              </n-grid>
            </div>
          </section>

          <!-- ============ 流水账（最新在上，P51 #6） ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">流水账</span>
            </div>
            <div class="zone-body">
            <div ref="logBox" class="day-log">
              <n-empty v-if="!log.length" description="今日还没有记录" size="small" />
              <div v-for="(entry, i) in log" :key="i" class="log-line">
                <span class="log-time">{{ formatClock(entry.at) }}</span>
                <span>{{ entry.text }}</span>
              </div>
            </div>
            </div>
          </section>

          </template>
          <!-- ============ 介入 ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">调整</span>
            </div>
            <div class="zone-body">
            <n-space vertical size="medium">
              <!-- 巡视时长：标签/滑杆/说明分三层，窄屏也不会挤在一起 -->
              <div class="patrol-config">
                <div class="patrol-head">
                  <n-text depth="3">巡视乡间</n-text>
                  <!-- P51 #9：今天已经跑完巡视后再拖滑杆只影响明天 —— 两个数字都写出来，别让人以为没生效 -->
                  <n-text depth="3" style="font-size: 12px">
                    {{
                      patrolHoursToday === patrolHours
                        ? `当前 ${patrolHours} 小时`
                        : `今天 ${patrolHoursToday} 小时 · 明天起 ${patrolHours} 小时`
                    }}
                  </n-text>
                </div>
                <n-slider
                  style="width: 100%; max-width: 320px"
                  :value="patrolHours"
                  :min="1"
                  :max="5"
                  :step="1"
                  :marks="{ 1: '1h', 2: '2h', 3: '3h', 4: '4h', 5: '5h' }"
                  @update:value="playerStore.setDayPatrolHours"
                />
                <!-- B3：巡视不再是「无产出」—— 它给封地三条进度条加速；P53 #2 起只有巡视那几小时 ×2 -->
                <div class="patrol-hint">
                  <n-text depth="3" style="font-size: 12px">
                    巡视期间，封地建设、征收、产出的进度按 2 倍计算；其余时段按 1 倍。
                  </n-text>
                  <n-button text size="tiny" type="primary" @click="router.push('/estate')">
                    去封地 →
                  </n-button>
                </div>
              </div>

              <n-space align="center">
                <n-checkbox
                  :checked="bodyEnabled"
                  @update:checked="playerStore.setDayBodyEnabled"
                >
                  炼体排进小循环（1 小时一轮，体力 −15）
                </n-checkbox>
              </n-space>

              <!-- #38 A 口径：缺料自动取消勾选后的页内提示（不加导航红点） -->
              <n-alert
                v-if="shortageStops.length"
                type="warning"
                :bordered="false"
                size="small"
              >
                <template #header>已停止排班（缺料）</template>
                <div v-for="stop in shortageStops" :key="stop.art">
                  {{ ART_LABELS[stop.art] || stop.art }}「{{ stop.recipeName }}」缺
                  {{ stop.shortageText }} —— 请换配方或补料后重新勾选排班。
                </div>
              </n-alert>

              <!-- 百艺（B11-a2）：四艺逐行。未解锁的只显示锁态，配置面在 /arts -->
              <div v-for="row in artRows" :key="row.art" class="art-row">
                <!-- L12：不用 n-space —— naive-ui 给每个子节点包了硬编码 key:1 的 div，
                     子节点数量随 v-if 变化时会报 Vue duplicate keys；普通 flex 容器等价 -->
                <div class="art-row-line">
                  <n-checkbox
                    :checked="row.enabled"
                    :disabled="!row.unlocked"
                    @update:checked="playerStore.setArtEnabled(row.art, $event)"
                  >
                    <template v-if="row.unlocked">
                      {{ row.label }}排进小循环（45 分钟一轮，体力 −{{ row.stamina }}/时，精力 −{{
                        row.focus
                      }}/天）
                    </template>
                    <template v-else>🔒{{ row.label }}（去<strong>百艺</strong>看残页进度）</template>
                  </n-checkbox>
                  <n-tag v-if="row.unlocked" size="small" :bordered="false">
                    熟练度 {{ row.skill.rank.name }} · 经验 {{ row.skill.exp }} /
                    {{ row.skill.next ? row.skill.need : '—' }}
                  </n-tag>
                  <n-tag
                    v-if="row.missingText"
                    size="small"
                    type="warning"
                    :bordered="false"
                  >
                    缺 {{ row.missingText }}
                  </n-tag>
                  <n-tag
                    v-if="row.unlocked && !row.recipe"
                    size="small"
                    type="info"
                    :bordered="false"
                  >
                    筑基后开放
                  </n-tag>
                </div>
                <div v-if="row.unlocked && row.recipe" class="art-recipe-line">
                  <n-text depth="3" style="font-size: 12px">排班配方</n-text>
                  <!-- #38：标签带缺料前缀与产物效果，放宽到 420px；✓ 可做排在前 -->
                  <n-select
                    size="small"
                    style="width: 420px"
                    :value="row.recipeId"
                    :options="row.options"
                    @update:value="playerStore.setArtRecipe(row.art, $event)"
                  />
                  <n-checkbox :checked="readyOnly" @update:checked="readyOnly = $event">
                    只看可做
                  </n-checkbox>
                  <n-progress
                    v-if="row.progress"
                    type="line"
                    style="width: 180px"
                    :percentage="Math.round(row.progress.ratio * 100)"
                    :show-indicator="false"
                  />
                  <n-text v-if="row.progress" depth="3" style="font-size: 12px">
                    {{ Math.round(row.progress.ratio * 100) }}%
                  </n-text>
                </div>
                <!-- #38：缺料就地给决策信息与一键换配方，不替玩家自动改 -->
                <div v-if="row.unlocked && row.shortageText" class="art-shortage-line">
                  <n-text depth="3" style="font-size: 12px">
                    缺料应对：换下方任一「可做」配方，或去坊市「兑换」同阶同系三换二 / 封地仓按阶按系取回 /
                    对应五系偏置的探索图与秘境。
                  </n-text>
                  <div class="art-recipe-line">
                    <n-text depth="3" style="font-size: 12px">换配方</n-text>
                    <template v-if="row.alternatives.length">
                      <n-button
                        v-for="alt in row.alternatives.slice(0, 3)"
                        :key="alt.recipeId"
                        size="tiny"
                        tertiary
                        @click="playerStore.setArtRecipe(row.art, alt.recipeId)"
                      >
                        {{ alt.recipe.name }}（T{{ alt.recipe.tier }}）
                      </n-button>
                    </template>
                    <n-text v-else depth="3" style="font-size: 12px">
                      本艺当前没有不缺料的已学配方
                    </n-text>
                  </div>
                </div>
              </div>

              <n-text depth="3" style="font-size: 12px">
                小循环＝巡视回来后到 18:00，按队列轮着做：练功一小时，再做一轮炼体或百艺，再回来练功。勾得越多，练功越少。
              </n-text>

              <n-space align="center">
                <n-button size="small" :disabled="dayPhase === 'sleep'" @click="playerStore.finishDayEarly">
                  提前收工
                </n-button>
                <n-text depth="3" style="font-size: 12px">
                  「提前收工」：做完手上这轮就收工，今晚也不互动，直接睡。明天体力更足，代价是今夜不生。
                </n-text>
              </n-space>
            </n-space>
            </div>
          </section>
          </template>
      </div>
    </n-layout-content>
  </n-layout>
</template>

<script setup>
  import { computed, nextTick, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { useMessage } from 'naive-ui'
  import { usePlayerStore } from '../stores/player'
  import {
    formatClock,
    formatCountdown,
    formatDuration,
    shichenOf,
    GAME_SECONDS_PER_DAY
  } from '../plugins/dayDate'
  import { patrolHoursOfDay } from '../plugins/dayLoop'
  import { STARTING_GIFT } from '../plugins/salary.js'
  import { BATH_ELEMENTS, BATH_ELEMENT_LABELS } from '../plugins/bath.js'
  import {
    ARTS,
    ART_LABELS,
    TUNING as ARTS_TUNING,
    artRecipeOptionsOf,
    diagnoseArtRecipesOf,
    effectTextOf,
    upgradedBaseOf
  } from '../plugins/arts.js'
  // #19（2026-12-01）：配方下拉里显示产物效果 —— 灵器要白板摘要，配料走这两张表
  import { equipSlotOfType, whiteBoardOf } from '../plugins/equipment'
  import { CONSUMABLE_CATEGORIES } from '../plugins/stacks'
  import { getStatName } from '../plugins/stats'
  // P43 灵兽同修：首页要显示当前出战灵兽的等级与本级经验进度
  import { petLevelCapOf, petSameSeriesOf, petTierOf, petXpRequirementOf } from '../plugins/petUnit'
  import DayAnimation from '../components/DayAnimation.vue'

  const playerStore = usePlayerStore()
  const message = useMessage()
  const router = useRouter()

  /**
   * 开局红包文案：金额真源在 plugins/salary.js 的 `STARTING_GIFT`
   * （83 二阶 = 首月可提现的 10%；20 金页子 = 郑家宝阁一位凡女）。
   */
  const salaryText = `${STARTING_GIFT.stone2} 二阶灵石 + ${STARTING_GIFT.jinYeZi} 金页子`

  const MARK = { done: '✅', doing: '🔄', todo: '⬜' }

  const taskView = computed(() => playerStore.dayTaskView)
  const schedule = computed(() => playerStore.daySchedule)
  const summary = computed(() => playerStore.daySummary)
  /**
   * 灵兽同修进度（P43）：首页「今日统计」里的一格。
   * 上限 / 本级需求都走 `petUnit`（背包详情、秘境整备同一套），别在这里另算。
   */
  const petProgressText = computed(() => {
    const pet = playerStore.activePet
    if (!pet) return '未出战'
    const level = pet.level || 1
    const cap = petLevelCapOf(playerStore.level, petSameSeriesOf(pet, playerStore.playerFateSeries))
    if (level >= cap) return `Lv.${level} · 已满`
    return `Lv.${level} · ${Math.floor(pet.xp || 0)}/${petXpRequirementOf(level, { tier: petTierOf(pet) || 1 })}`
  })
  /**
   * 流水账**最新在上**（P51 #6）。
   * 与探索/秘境同一条口径：存储仍然按发生先后 append（`pushDayLog` 的
   * `slice(-LOG_LIMIT)` 掐的是最早的），只在展示层反转，别去改存储顺序。
   */
  const log = computed(() => [...(playerStore.dayLog || [])].reverse())
  const dayPhase = computed(() => playerStore.dayPhase)
  /**
   * P55-b：筑基后 24× / 金丹 168× —— Day 页降级成「昨日战报」+ 策略设置。
   * 显示判据用 `isAscendedRealm`（筑基以上即降级）；**倍率**另走 `fastClockNote` 的三段判断。
   */
  const ascended = computed(() => playerStore.isAscendedRealm)
  /** 三档时钟下「一天占多少现实时间」的说明文案（2026-11-03 A1） */
  const fastClockNote = computed(() =>
    playerStore.realmTier === 'core'
      ? '金丹境一日只值半息（游戏一天 ≈ 0.571 现实秒）'
      : '筑基后一日只值四息（游戏一天 = 4 现实秒）'
  )
  const yesterday = computed(() => playerStore.yesterdayReport)
  /**
   * 今日进度（P59 #7）：加速后一天只占 4 / 0.57 现实秒，没有进度条分不出「跑到哪了」。
   * 按 00:00 起算的一整天（0~100%），与顶栏日期同一个时钟源；练气期也有值但不展示。
   */
  const dayProgressPct = computed(() => {
    const t = Number(playerStore.clockGameTime) || 0
    return Math.max(0, Math.min(100, ((t % GAME_SECONDS_PER_DAY) / GAME_SECONDS_PER_DAY) * 100))
  })
  /** 滑杆值 = 偏好（明天起生效）；今天跑了几小时看 patrolEndSeconds 快照 */
  const patrolHours = computed(() => playerStore.dayLoop?.patrolHours ?? 2)
  const patrolHoursToday = computed(() =>
    playerStore.dayLoop ? Math.round(patrolHoursOfDay(playerStore.dayLoop)) : patrolHours.value
  )
  const bodyEnabled = computed(() => !!playerStore.dayLoop?.bodyEnabled)
  /**
   * 百艺四行（B11-a2）：未解锁的只显示锁态；缺料提示只读、不改状态。
   * 配置面（配方图鉴 / 残页 / 材料锁）在 `/arts`，这里只留「勾选 + 当前排班 + 进度」。
   */
  /**
   * #19（2026-12-01）：配方「做出来有什么用」的预览文案。
   * - 丹符阵 → `effectTextOf`（中成色基准；成品 roll 到上/极后自身 effectText 会按成色改写）
   * - 灵器 → 产物的**白板摘要**（同系列高一阶，如「攻击力 15」）
   * - 凡俗 → 固定「凡俗杂物」
   * ⚠ 纯展示：**不要**在这里调 `buildRecipeOutput` —— 它会 roll 成色/词条并递增实例号。
   */
  const recipeOutputSummaryOf = recipe => {
    const kind = recipe?.output?.kind
    if (kind === 'crafted') return '凡俗杂物'
    if (CONSUMABLE_CATEGORIES.includes(kind)) return effectTextOf(recipe.effect)
    if (kind === '灵器' && recipe.output.baseId) {
      const base = upgradedBaseOf(recipe.output.baseId, 1)
      if (!base) return ''
      const board = whiteBoardOf(equipSlotOfType(base.type), base.tier)
      return Object.entries(board)
        .map(([key, value]) => `${getStatName(key)} ${value}`)
        .join(' / ')
    }
    return ''
  }

  /** #38：只看可做（四艺共用，与百艺页同一把尺子） */
  const readyOnly = ref(false)
  const shortageStops = computed(() => playerStore.arts?.shortageStops || [])

  const artRows = computed(() => {
    const items = playerStore.items || []
    return ARTS.map(art => {
      const recipe = playerStore.activeRecipeOf(art)
      // 与百艺页同口径：只诊断「已学 + 境界够 + 熟练度图纸门槛到」的配方
      const usable = playerStore
        .artRecipeViewOf(art)
        .filter(entry => entry.state === 'known' && entry.realmOk)
      const diag = diagnoseArtRecipesOf(art, items, {
        knownRecipeIds: usable.map(entry => entry.recipe.id),
        realmTier: playerStore.realmTier || 'qi',
        activeRecipeId: recipe?.id
      })
      const allOptions = artRecipeOptionsOf(diag, row => {
        const r = row.recipe
        const summary = recipeOutputSummaryOf(r)
        const head =
          r.output?.kind === 'crafted'
            ? `${r.name}（凡俗）`
            : `${r.name}（产物 ${r.tier + 1} 阶）`
        return summary ? `${head} · ${summary}` : head
      })
      return {
        art,
        label: ART_LABELS[art] || art,
        unlocked: playerStore.artUnlockedOf(art),
        enabled: (playerStore.arts?.selected || []).includes(art),
        skill: playerStore.proficiencyOf(art),
        recipe,
        recipeId: recipe?.id || null,
        progress: recipe ? playerStore.recipeProgressOf(recipe, art) : null,
        missingText: diag.activeRow?.shortageText || '',
        alternatives: diag.alternatives,
        options: readyOnly.value
          ? allOptions.filter(opt => opt.status === 'ready')
          : allOptions,
        stamina: ARTS_TUNING.staminaPerHour[art] || 0,
        focus: ARTS_TUNING.focusPerDay[art] || 0
      }
    })
  })

  const staminaPct = computed(() =>
    playerStore.staminaMax ? Math.round((playerStore.stamina / playerStore.staminaMax) * 100) : 0
  )
  /** 体力见底是「今天干不动了」的信号，所以低的时候要变脸（V1.2：朱砂 / 暗金 / 青玉） */
  const staminaColor = computed(() =>
    staminaPct.value <= 15
      ? 'var(--ui-cinnabar)'
      : staminaPct.value <= 35
        ? 'var(--ui-gold)'
        : 'var(--ui-jade)'
  )
  const focusPct = computed(() =>
    playerStore.focusMax ? Math.round((playerStore.focus / playerStore.focusMax) * 100) : 0
  )

  const cultivationPct = computed(() =>
    playerStore.maxCultivation ? Math.round((playerStore.cultivation / playerStore.maxCultivation) * 100) : 0
  )
  /** 修为顶到上限、但门槛没过 —— 自动突破会一直停在这里，需要一句引导 */
  const breakthroughBlocked = computed(
    () =>
      playerStore.cultivation >= playerStore.maxCultivation &&
      playerStore.isBreakthroughBlocked
  )
  const goCultivation = () => router.push('/cultivation')
  const bodyCultivationPct = computed(() =>
    playerStore.maxBodyCultivation
      ? Math.round((playerStore.bodyCultivation / playerStore.maxBodyCultivation) * 100)
      : 0
  )

  // ---------- 炼体药浴（B4a）----------
  const bathMedicine = computed(() => playerStore.bathMedicine)
  const bathPct = computed(() => playerStore.bathMedicinePct)
  const bathParams = computed(() => playerStore.bathParams)
  const bathPreview = computed(() => playerStore.bathPreview)
  /** B4b：建了药浴池 → 浴桶关闭，炼体改成「从池中汲取」 */
  const bathPoolBuilt = computed(() => playerStore.bathPoolBuilt)
  const bathPool = computed(() => playerStore.bathPoolView)
  const bathCap = computed(() => Math.round(bathParams.value.cap))
  /**
   * 炼体轮的动画换成哪一段：
   *   本轮会补料 → `bath`（泡药）；药力已满 / 没料可吃 → `body`（打桩吸收）。
   * 《炼体药浴》§六.1「药浴、打桩按时间交替循环」—— 一轮之内两种状态互斥，
   * 所以按 `bathPreview.picks` 切段，而不是另起一套计时器。
   */
  const bodyAnimKind = computed(() => {
    if ((taskView.value?.kind || '') !== 'body') return ''
    return (bathPreview.value.picks || []).length ? 'bath' : 'body'
  })
  const bathFloor = computed(() => Math.round(bathParams.value.floor))
  /** 吸收下限在进度条上的位置（cap 恒为 3 × floor，所以约 33%） */
  const bathFloorPct = computed(() =>
    bathParams.value.cap > 0 ? (bathParams.value.floor / bathParams.value.cap) * 100 : 0
  )
  /** 预览文案：吃哪些、吃了能吸几次 */
  const bathPreviewText = computed(() => {
    if (playerStore.bathMaxed) return '外功已满级，药浴停用（不再消耗灵材）'
    const preview = bathPreview.value
    // B4b：建池后浴桶关闭（A4），本轮不再从背包抓料，只从池中的药力吸一次
    if (bathPoolBuilt.value) {
      const pool = bathPool.value
      const head = `药浴池：存量 ${pool.stockCount} / ${pool.stockLimit} 件，每小时转 1 件`
      if (preview.absorbed) {
        return `${head}；本轮从池中汲取一次 → 体魄 +${Math.round(preview.gained)}`
      }
      const short = BATH_ELEMENTS.filter(el => preview.medicine[el] < bathParams.value.floor).map(
        el => `缺${BATH_ELEMENT_LABELS[el]}系`
      )
      return `${head}；药力不足（${short.join(' ')}），本轮不吸收`
    }
    const picks = preview.picks || []
    if (!picks.length) {
      return '下一轮不吞噬：背包里没有可用的五系灵材（装备中 / 品种锁 / 灵兽都不吃）'
    }
    // 按名字聚合成「青玉竹×3」，最多列 8 种
    // #8（2026-11-26）：药浴吃料只显示名字，不显示成色（材料成色是底材固有值）
    const tally = new Map()
    for (const item of picks) {
      const name = item.name || item.displayName
      tally.set(name, (tally.get(name) || 0) + 1)
    }
    const names = [...tally.entries()]
      .slice(0, 8)
      .map(([name, count]) => (count > 1 ? `${name}×${count}` : name))
    const more = tally.size > 8 ? ` 等 ${tally.size} 种` : ''
    const head = `下一轮吞噬 ${picks.length} 件：${names.join('、')}${more}`
    if (preview.absorbed) return `${head} → 体魄 +${Math.round(preview.gained)}`
    // 吞完仍然不够 floor 的那几系（缺一系就整体停摆，二换一兜底在 B11）
    const short = BATH_ELEMENTS.filter(el => preview.medicine[el] < bathParams.value.floor).map(
      el => `缺${BATH_ELEMENT_LABELS[el]}系`
    )
    return `${head}（补完仍${short.join(' ')}，本轮不吸收）`
  })

  /**
   * #38 炼体缺料就地应答（2026-12-23，纯展示）：药浴 / 炼体轮缺料时给「缺哪几系 + 去哪补」。
   * 缺的系取 `bathPoolView.shortage`（与乡间建设药浴池卡片同一份诊断），不另算一套；
   * 建池后药力过关即不提示，未建池时看 `bathPreview.absorbed`（补完仍吸不到就提示）。
   */
  const bathShortageHint = computed(() => {
    if (!bodyEnabled.value || playerStore.bathMaxed) return null
    const shortage = playerStore.bathPoolView?.shortage
    const labels = (shortage?.shortages || []).map(s => s.label).filter(Boolean)
    const pathText =
      '可到坊市「兑换」按同阶三换二补缺的系，或经乡间建设从封地仓取回灵植后直接投料；探索走五系偏置图、秘境选对应难度段也能补'
    if (bathPoolBuilt.value) {
      if (!labels.length) return null
      return { text: `药浴池缺${labels.join('、')}系：${pathText}` }
    }
    if (bathPreview.value.absorbed) return null
    const noStock = !(bathPreview.value.picks || []).length ? '背包里没有可投的五系灵材' : ''
    const shortPart = labels.length ? `药力短板：缺${labels.join('、')}系` : ''
    const lead = [shortPart, noStock].filter(Boolean).join('，')
    return { text: `${lead}${lead ? '；' : ''}${pathText}` }
  })

  // V1.2 色只取 token（蓝 / 紫已废弃）：巡视=暗金、修炼=青玉、互动=朱砂、睡觉=淡墨
  const PHASE_COLOR = {
    patrol: 'var(--ui-gold)',
    idle: 'var(--ui-ink-fade)',
    loop: 'var(--ui-jade)',
    evening: 'var(--ui-cinnabar)',
    sleep: 'var(--ui-ink-sub)'
  }
  const phaseColor = computed(() => PHASE_COLOR[dayPhase.value] || 'var(--ui-jade)')

  const receiveNewPlayerGift = () => {
    // 2026-10-21：旧「20,000 灵石礼包」实发 200,000 大子（=100 位侍妾），
    // 既与文案不符又破坏物价。改成「一个月的开局俸禄」。
    // 2026-11-20：改成**直接入账**（83 二阶 + 20 金页子）—— 走 90/10 拆分的
    // 贡献点 / 可提现都要练气六层开飞鹰门才看得见，开局等于空头支票。
    // 领取动作自带 isNewPlayer=false 与落盘，这里不再重复。
    const gained = playerStore.claimStartingSalary()
    if (!gained.ok) {
      message.info('开局红包已经领过了')
      return
    }
    message.success(
      `开局红包到账：${STARTING_GIFT.stone2} 二阶 + ${STARTING_GIFT.jinYeZi} 金页子` +
        `（${gained.stone1.toLocaleString()} 一阶灵石 · ${gained.secular.toLocaleString()} 大子）`
    )
  }

  /**
   * 流水账：最新在上（P51 #6），所以新条目出现在**顶端** —— 自动滚到顶。
   * 照 Exploration.vue 的做法：watch 条数 + nextTick + 原生 scrollTop。
   */
  const logBox = ref(null)
  watch(
    () => log.value.length,
    async () => {
      await nextTick()
      if (logBox.value) logBox.value.scrollTop = 0
    }
  )

  /** 「今日安排」卷轴：当前 doing 行自动居中。只在 doing 变化时滚，不跟着每秒刻度抖 */
  const scheduleBox = ref(null)
  watch(
    () => schedule.value.find(row => row.status === 'doing')?.key || '',
    async () => {
      await nextTick()
      const box = scheduleBox.value
      if (!box) return
      const row = box.querySelector('.schedule-row.is-doing')
      if (!row) return
      const top = row.offsetTop - box.clientHeight / 2 + row.clientHeight / 2
      box.scrollTo({ top: Math.max(top, 0), behavior: 'smooth' })
    },
    { immediate: true }
  )
</script>

<style scoped>
  /* 双资源 / 修行进度：标签-进度条-数值三列（内功外功多一列境界）。
     用 grid 而不是 `n-space` + `flex: 1 1 auto` —— 后者放进 `.zone-body`（flex 列）后
     进度条会塌成 0 宽（2026-10-31 B5.5 实测）。 */
  .meter-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .meter-row {
    display: grid;
    grid-template-columns: 88px minmax(0, 1fr) 96px;
    align-items: center;
    gap: 10px;
  }

  .meter-row.is-cultivation {
    grid-template-columns: 88px 76px minmax(0, 1fr) 132px;
  }

  .meter-label,
  .meter-value {
    white-space: nowrap;
  }

  .meter-value {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  /* 炼体药浴（B4a）：一行装下五系，窄屏换行 —— 颜色只吃 token */
  .bath {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 8px;
    border-radius: var(--ui-radius);
    background: var(--ui-paper);
  }

  .bath-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  /* #38 炼体缺料就地应答：与百艺缺料行同一套视觉（左侧金线 + 小字） */
  .bath-shortage {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-left: 10px;
    border-left: 2px solid var(--ui-gold);
  }
  .bath-shortage-links {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
  }

  .bath-title {
    flex: 0 0 auto;
    width: 88px;
    color: var(--ui-ink-sub);
  }

  .bath-cells {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    flex: 1 1 auto;
  }

  .bath-cell {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 92px;
    flex: 1 1 92px;
  }

  .bath-el {
    flex: 0 0 auto;
    color: var(--ui-ink-sub);
    font-size: 13px;
  }

  /* 进度条 + 下限竖线：竖线绝对定位在轨道上，位置 = floor / cap */
  .bath-track {
    position: relative;
    flex: 1 1 auto;
    min-width: 24px;
    display: block;
  }

  .bath-floor {
    position: absolute;
    top: 50%;
    width: 2px;
    height: 10px;
    margin-left: -1px;
    transform: translateY(-50%);
    border-radius: 1px;
    background: var(--ui-gold);
    opacity: 0.9;
    pointer-events: none;
  }

  .bath-num {
    flex: 0 0 auto;
    min-width: 34px;
    text-align: right;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }

  .bath-preview {
    font-size: 12px;
    line-height: 1.5;
  }

  .day-stage {
    display: flex;
    gap: 16px;
    align-items: stretch;
  }

  .day-stage-anim {
    flex: 0 0 auto;
    width: 400px;
    max-width: 45%;
    display: flex;
    align-items: center;
  }

  .day-stage-schedule {
    position: relative;
    flex: 1 1 auto;
    height: 300px;
    overflow-y: auto;
    padding: 4px;
    scrollbar-width: thin;
    -webkit-mask-image: linear-gradient(
      to bottom,
      transparent 0,
      #000 20px,
      #000 calc(100% - 20px),
      transparent 100%
    );
    mask-image: linear-gradient(
      to bottom,
      transparent 0,
      #000 20px,
      #000 calc(100% - 20px),
      transparent 100%
    );
  }

  .schedule-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    transition: background-color 0.2s ease;
  }

  .schedule-row.is-doing {
    /* V1.2：蓝色底已废弃，用青玉的 12% 底色（不写死色值） */
    background: color-mix(in srgb, var(--ui-jade) 12%, transparent);
  }

  .schedule-row .mark {
    width: 18px;
    text-align: center;
  }

  /* 巡视时长：标签一行、滑杆一行、说明一行 */
  .patrol-config {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  /* 2026-10-20：「巡视乡间」和「当前 N 小时」原来用 space-between 拉到两端，
     中间空出一大截，读起来像两件事。改成紧挨着排。 */
  .patrol-head {
    display: flex;
    align-items: baseline;
    justify-content: flex-start;
    gap: 8px;
  }

  /* 巡视说明 + 去封地入口（B3）：窄屏时按钮换到下一行 */
  .art-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  /* L12：替代原来的 n-space（naive-ui 内部子节点 key 冲突） */
  .art-row-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .art-recipe-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
  }

  .art-shortage-line {
    margin-top: 6px;
    padding-left: 10px;
    border-left: 2px solid var(--ui-gold);
  }

  .patrol-hint {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 10px;
  }

  @media (max-width: 720px) {
    .day-stage {
      flex-direction: column;
    }

    .day-stage-anim {
      width: 100%;
      max-width: 100%;
    }

    .day-stage-schedule {
      height: 240px;
    }
  }

  .day-log {
    max-height: 220px;
    overflow-y: auto;
    font-size: 13px;
    line-height: 1.9;
    font-variant-numeric: tabular-nums;
  }

  .day-log .log-line {
    display: flex;
    gap: 10px;
  }

  .day-log .log-time {
    color: var(--n-text-color-3);
    flex: 0 0 auto;
  }
</style>
