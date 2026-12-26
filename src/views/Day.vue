<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题全站取消 —— 「镇守」这个名字由导航第二行承担，
         页面从状态卡直接进内容。别在这里补回 n-page-header。 -->
    <n-layout-content>
      <!-- B5.5（2026-10-31）：外层 borderless 卡 + n-space vertical → 页级 page-stack + 分区框。
           规则见 UI 视觉规范 §2：区与区 24px，区内子块用 :bordered="false" 的 n-card。
           内容一字未动，只是换了结构。 -->
      <div class="page-stack">
          <!-- ============ 渡劫终局入口（批次 26 · 段 4 · 拍板 5d）============
               资格满足（内功 30 级 + 修为满条）且未渡劫 → 顶部出卡；资格不满足**不渲染**（不占位不灰显）；
               已胜改「已渡劫」灰色不可点；已败整档锁在 `/endgame` 不会停在此页。 -->
          <section v-if="showTribulationCard" class="zone tribulation-zone">
            <div class="zone-head">
              <span class="zone-title">渡劫</span>
              <n-text depth="3" style="font-size: 12px">{{ tribulationEntryHint }}</n-text>
            </div>
            <div class="zone-body">
              <div class="tribulation-row">
                <div class="tribulation-copy">
                  <div class="tribulation-lead">{{ tribulationLead }}</div>
                  <p class="tribulation-desc">{{ tribulationBody }}</p>
                </div>
                <n-button
                  :type="isTribulationDone ? 'default' : 'primary'"
                  :disabled="isTribulationDone"
                  @click="onOpenTribulationPrep"
                >
                  {{ isTribulationDone ? '已渡劫' : '整备渡劫' }}
                </n-button>
              </div>
            </div>
          </section>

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
          <div v-if="!isCoreRealm" class="meter-stack">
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
              <n-text class="meter-realm">{{ playerStore.realmDisplayName }}</n-text>
              <n-progress
                type="line"
                :height="8"
                :percentage="cultivationPct"
                color="var(--ui-jade)"
                rail-color="var(--ui-track)"
                :show-indicator="false"
              />
              <n-text class="meter-value">
                修为 {{ Math.floor(playerStore.cultivation) }} / {{ Math.round(playerStore.maxCultivation) }}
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
                体魄 {{ Math.floor(playerStore.bodyCultivation) }} / {{ Math.round(playerStore.maxBodyCultivation) }}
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

            <n-text v-if="!isCoreRealm" depth="3" style="font-size: 13px">
              「练功」：一小时的灵力，当场换成修为。
              炼体走药浴：吃灵材攒五系药力，五系都过线才吸一次，不耗灵力。
              巡视、炼体、炼器占去白天，练功就少，修为也慢。
            </n-text>
            <n-text v-else depth="3" style="font-size: 13px">
              金丹后不再按天排班：一周 168 小时由「周计划」分给百艺、炼体与修炼，周末统一结算一次。
              练功的工时直接换算成灵力与修为；炼体按药浴方案吸收，不耗灵力。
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
            <section v-if="ascended && !isCoreRealm" class="zone">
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
            <section v-if="ascended && !isCoreRealm" class="zone">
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
                    {{ Math.round(yesterday.hours.practice || 0) }} 小时
                  </n-descriptions-item>
                  <n-descriptions-item label="巡视">
                    {{ Math.round(yesterday.hours.patrol || 0) }} 小时
                  </n-descriptions-item>
                  <n-descriptions-item label="炼体">
                    {{ Math.round(yesterday.hours.body || 0) }} 小时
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
                  <n-statistic label="练功时长" :value="Math.round(summary.spiritHours)" suffix=" 游戏小时" />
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
          <!-- ============ 金丹周视图（B17-b W4）============
               金丹 168× 下一周只有 4 现实秒：不展示逐日日程 / 流水 / 战报，
               改成本周进度 + 周计划（百分比滑杆）+ 上周结算摘要。
               口径（拆单 §十）：滑杆按百分比显示，底层仍存整数轮（吸附最近整轮）。 -->
          <template v-if="isCoreRealm">
            <!-- 本周进度 -->
            <section class="zone">
              <div class="zone-head">
                <span class="zone-title">本周进度</span>
                <n-text depth="3" style="font-size: 13px">
                  第 {{ playerStore.currentWeek }} 周 · 还剩 {{ weekRemainText }}
                </n-text>
              </div>
              <div class="zone-body">
                <n-progress
                  type="line"
                  :percentage="weekProgressPct"
                  color="var(--ui-jade)"
                  rail-color="var(--ui-track)"
                  :height="8"
                  :show-indicator="false"
                />
                <n-text depth="3" style="font-size: 13px">
                  一周 168 游戏小时 = 7 游戏天。到周末 00:00 统一结算一次：封地、内宅、百艺、炼体、修炼与留宿一起入账。
                </n-text>
              </div>
            </section>

            <!-- 周计划 -->
            <section class="zone">
              <div class="zone-head">
                <span class="zone-title">周计划</span>
                <n-text depth="3" style="font-size: 13px">按百分比分配一周的 168 小时</n-text>
              </div>
              <div class="zone-body">
                <div class="week-plan">
                  <div class="week-plan-item">
                    <div class="week-plan-head">
                      <n-text>百艺</n-text>
                      <n-text strong>{{ hoursText(weekSummary.artHours) }} 小时</n-text>
                      <n-text depth="3" class="week-plan-sub">
                        {{ weekPercent.artRounds }} 轮（45 分/轮）· {{ weekPercent.artPct }}%
                      </n-text>
                    </div>
                    <n-slider
                      :value="rawArtPct"
                      :min="0"
                      :max="100"
                      :step="1"
                      :tooltip="false"
                      @update:value="onArtPctChange"
                    />
                  </div>
                  <div class="week-plan-item">
                    <div class="week-plan-head">
                      <n-text>炼体</n-text>
                      <n-text strong>{{ hoursText(weekSummary.bodyHours) }} 小时</n-text>
                      <n-text depth="3" class="week-plan-sub">
                        {{ weekPercent.bodyRounds }} 轮（1 小时/轮）· {{ weekPercent.bodyPct }}%
                      </n-text>
                    </div>
                    <n-slider
                      :value="rawBodyPct"
                      :min="0"
                      :max="100"
                      :step="1"
                      :tooltip="false"
                      @update:value="onBodyPctChange"
                    />
                  </div>
                  <div class="week-plan-item is-cultivation">
                    <div class="week-plan-head">
                      <n-text>修炼</n-text>
                      <n-text strong>{{ hoursText(weekSummary.cultivationHours) }} 小时</n-text>
                      <n-text depth="3" class="week-plan-sub">
                        {{ weekPercent.cultivationPct }}% · 剩余时间全归修炼
                      </n-text>
                    </div>
                  </div>
                </div>
                <n-text depth="3" style="font-size: 12px">
                  百艺轮数在下面勾选的艺之间均分；缺料没做成的轮次自动回流修炼（时间不浪费）。
                  炼体按药浴方案每周吸收，吸满或没料即停。滑杆吸附到最近整轮，小时数按实际轮数显示。
                  每周自动留宿 {{ weekInteractQuota }} 次（每次全员，不占时间、不耗体力）。
                </n-text>

                <!-- 百艺勾选（金丹版）：勾选决定周计划轮数分给哪些艺；配方在「百艺」页配好 -->
                <div class="week-art-list">
                  <n-text depth="3" style="font-size: 12px">参与周计划的百艺</n-text>
                  <div v-for="row in artRows" :key="row.art" class="art-row">
                    <div class="art-row-line">
                      <n-checkbox
                        :checked="row.enabled"
                        :disabled="!row.unlocked"
                        @update:checked="playerStore.setArtEnabled(row.art, $event)"
                      >
                        <template v-if="row.unlocked">{{ row.label }}</template>
                        <template v-else>🔒{{ row.label }}（去<strong>百艺</strong>看残页进度）</template>
                      </n-checkbox>
                      <n-tag v-if="row.unlocked" size="small" :bordered="false">
                        熟练度 {{ row.skill.rank.name }} · 经验 {{ Math.round(row.skill.exp) }} /
                        {{ row.skill.next ? Math.round(row.skill.need) : '—' }}
                      </n-tag>
                      <n-tag v-if="row.unlocked && !row.recipe" size="small" type="info" :bordered="false">
                        筑基后开放
                      </n-tag>
                    </div>
                    <!-- #54（2026-12-26）：配方配置归百艺页，这里只读展示当前排班 + 单条缺料状态 -->
                    <div v-if="row.unlocked && row.recipe" class="art-recipe-line">
                      <n-text depth="3" style="font-size: 12px">周批配方</n-text>
                      <n-text style="font-size: 13px">
                        {{ row.recipe.name }}（T{{ row.recipe.tier }}）
                      </n-text>
                      <n-tag
                        v-if="row.diag"
                        size="tiny"
                        :bordered="false"
                        :type="row.diag.status === 'ready' ? 'success' : 'warning'"
                      >
                        {{ row.diag.status === 'ready' ? '✓ 可做' : `✗ 缺 ${row.diag.shortageText}` }}
                      </n-tag>
                      <n-button text size="tiny" type="primary" @click="goArts(row.art)">
                        去百艺换配方 →
                      </n-button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <!-- 上周结算 -->
            <section class="zone">
              <div class="zone-head">
                <span class="zone-title">上周结算</span>
                <n-text v-if="weekReport" depth="3" style="font-size: 13px">第 {{ weekReport.week }} 周</n-text>
              </div>
              <div class="zone-body">
                <template v-if="weekReport">
                  <n-alert v-if="weekReport.away" type="info" :bordered="false" size="small">
                    桂冈不在镇守（探索 / 秘境）：主角的百艺、炼体、修炼、留宿全停，只结算封地、内宅与药浴池。
                  </n-alert>
                  <n-grid :cols="4" :x-gap="12" :y-gap="8">
                    <n-grid-item>
                      <n-statistic label="修为" :value="Math.round(weekReport.cultivation)" />
                    </n-grid-item>
                    <n-grid-item>
                      <n-statistic
                        label="修炼"
                        :value="hoursText(weekReport.cultivationSeconds / 3600)"
                        suffix=" 小时"
                      />
                    </n-grid-item>
                    <n-grid-item>
                      <n-statistic label="百艺完成" :value="weekReport.artCompletions" suffix=" 批" />
                    </n-grid-item>
                    <n-grid-item>
                      <n-statistic label="炼体吸收" :value="weekReport.bodyAbsorbed" suffix=" 轮" />
                    </n-grid-item>
                  </n-grid>
                  <n-descriptions :column="2" size="small" label-placement="left" bordered>
                    <n-descriptions-item label="体魄">
                      +{{ Math.round(weekReport.bodyGained).toLocaleString() }}
                    </n-descriptions-item>
                    <n-descriptions-item label="灵力">
                      +{{ Math.round(weekReport.spirit).toLocaleString() }}
                    </n-descriptions-item>
                    <n-descriptions-item label="反哺">
                      {{ hoursText(weekReport.artFeedback) }} 小时修炼
                    </n-descriptions-item>
                    <n-descriptions-item label="留宿">
                      {{ weekReport.eveningTimes }} 次 · 互动 {{ weekReport.eveningInteractions }} 人次
                    </n-descriptions-item>
                  </n-descriptions>
                  <!-- #54：周批缺料不会停排班，而是把轮次静默回流修炼 —— 周报里必须显式说出来 -->
                  <n-alert
                    v-if="weekShortageReturn.length"
                    type="warning"
                    :bordered="false"
                    size="small"
                  >
                    <template #header>因缺料回流修炼</template>
                    <div class="shortage-stop-line">
                      <span>
                        {{ weekShortageReturn.map(item => `${item.label} ${item.rounds} 轮`).join('、') }}
                        因排班配方缺料没能做成，已改回修炼（可在百艺页换配方或补料）。
                      </span>
                      <n-button text size="tiny" type="warning" @click="goArts()">
                        去百艺页调整 →
                      </n-button>
                    </div>
                  </n-alert>
                  <n-text depth="3" style="font-size: 12px">
                    封地产出与内宅添丁 / 婚配 / 寿终见「内宅 → 内宅周报」；这里只列主角的修行结算。
                  </n-text>
                </template>
                <n-text v-else depth="3" style="font-size: 13px">
                  本周末（第 {{ playerStore.currentWeek }} 周结束）结算后，这里才有上周的记录。
                </n-text>
              </div>
            </section>
          </template>

          <!-- ============ 介入 ============ -->
          <section v-if="!isCoreRealm" class="zone">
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

              <!-- #38 A 口径：缺料自动取消勾选后的页内提示（不加导航红点）
                   #54（2026-12-26）：每条补「去百艺页调整」入口（换配方 / 补料都在百艺页） -->
              <n-alert
                v-if="shortageStops.length"
                type="warning"
                :bordered="false"
                size="small"
              >
                <template #header>已停止排班（缺料）</template>
                <div v-for="stop in shortageStops" :key="stop.art" class="shortage-stop-line">
                  <span>
                    {{ ART_LABELS[stop.art] || stop.art }}「{{ stop.recipeName }}」缺
                    {{ stop.shortageText }} —— 请去百艺页换配方或补料后再回来勾选。
                  </span>
                  <n-button text size="tiny" type="warning" @click="goArts(stop.art)">
                    去百艺页调整 →
                  </n-button>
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
                      {{ row.label }}排进小循环（45 分钟一轮，体力 −{{ Math.round(row.stamina) }}/时，精力 −{{
                        Math.round(row.focus)
                      }}/天）
                    </template>
                    <template v-else>🔒{{ row.label }}（去<strong>百艺</strong>看残页进度）</template>
                  </n-checkbox>
                  <n-tag v-if="row.unlocked" size="small" :bordered="false">
                    熟练度 {{ row.skill.rank.name }} · 经验 {{ Math.round(row.skill.exp) }} /
                    {{ row.skill.next ? Math.round(row.skill.need) : '—' }}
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
                <!-- #54（2026-12-26）：配方配置统一归百艺页；这里只读展示当前排班配方 +
                     单条状态灯（每艺 1 次 planMaterialsOf，不做逐配方全量诊断） -->
                <div v-if="row.unlocked && row.recipe" class="art-recipe-line">
                  <n-text depth="3" style="font-size: 12px">排班配方</n-text>
                  <n-text style="font-size: 13px">
                    {{ row.recipe.name }}（T{{ row.recipe.tier }}）
                  </n-text>
                  <n-tag
                    v-if="row.diag"
                    size="tiny"
                    :bordered="false"
                    :type="row.diag.status === 'ready' ? 'success' : 'warning'"
                  >
                    {{ row.diag.status === 'ready' ? '✓ 可做' : `✗ 缺 ${row.diag.shortageText}` }}
                  </n-tag>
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
                  <n-button text size="tiny" type="primary" @click="goArts(row.art)">
                    去百艺换配方 →
                  </n-button>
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

    <!-- 渡劫整备与不可跳过回放（批次 26 · 段 5）：整备弹窗确认后回调 started，再进回放舞台 -->
    <tribulation-prep-modal v-model:show="tribulationPrepShow" @started="onTribulationStarted" />
    <tribulation-battle
      :show="tribulationBattleShow"
      :payload="tribulationBattlePayload"
      @close="onTribulationBattleClose"
    />
  </n-layout>
</template>

<script setup>
  import { computed, nextTick, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { useMessage } from 'naive-ui'
  import { usePlayerStore } from '../stores/player'
  import { useUiStore } from '../stores/ui'
  import {
    formatClock,
    formatCountdown,
    formatDuration,
    shichenOf,
    GAME_SECONDS_PER_DAY
  } from '../plugins/dayDate'
  import { patrolHoursOfDay } from '../plugins/dayLoop'
  import {
    WEEK_SECONDS,
    interactPerWeekOf,
    planFromPercents
  } from '../plugins/weekLoop.js'
  import { STARTING_GIFT } from '../plugins/salary.js'
  import { BATH_ELEMENTS, BATH_ELEMENT_LABELS } from '../plugins/bath.js'
  import {
    ARTS,
    ART_LABELS,
    TUNING as ARTS_TUNING,
    diagnoseRecipeShortageOf
  } from '../plugins/arts.js'
  // P43 灵兽同修：首页要显示当前出战灵兽的等级与本级经验进度
  import { petLevelCapOf, petSameSeriesOf, petTierOf, petXpRequirementOf } from '../plugins/petUnit'
  import DayAnimation from '../components/DayAnimation.vue'
  import TribulationPrepModal from '../components/TribulationPrepModal.vue'
  import TribulationBattle from '../components/TribulationBattle.vue'
  import { TRIBULATION_TEXTS } from '../plugins/tribulation'

  const playerStore = usePlayerStore()
  const uiStore = useUiStore()
  const message = useMessage()
  const router = useRouter()

  /** #54：跳去百艺页配这个艺的配方（带页签，落到该艺的卡片面） */
  const goArts = art => {
    if (art) uiStore.setSubTab('arts', art)
    router.push('/arts')
  }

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
  // ---------- 金丹周视图（B17-b W4，方案 A：界面百分比、底层整数轮）----------
  /** 金丹档（168×）：Day 页换成周视图（本周进度 + 周计划 + 上周结算） */
  const isCoreRealm = computed(() => playerStore.realmTier === 'core')
  const weekPercent = computed(() => playerStore.weekPlanPercents)
  const weekSummary = computed(() => playerStore.weekPlanSummary)
  const weekReport = computed(() => playerStore.weekReport)
  const weekProgressPct = computed(() => Math.round(playerStore.weekProgressPct || 0))
  /** 每周互动配额（P10 开放前 3 次；与周引擎同一真源） */
  const weekInteractQuota = computed(() => interactPerWeekOf({ p10Unlocked: false }))
  /** 本周剩余游戏秒 → 「x小时y分」 */
  const weekRemainText = computed(() => {
    const t = Number(playerStore.clockGameTime) || 0
    const remain = WEEK_SECONDS - (t % WEEK_SECONDS)
    return formatCountdown(remain)
  })
  /** 小时文案：整数不带小数（21 / 35 / 112），半轮类保留 1 位（20.5） */
  const hoursText = value => {
    const n = Number(value) || 0
    return String(Math.round(n))
  }
  /**
   * 滑杆拖拽值（原始百分比）：拖动时立即跟手，不因「吸附整轮后回到原百分比」弹回。
   * 只有底层轮数真的变了才用实际百分比重新对齐（含读档 / 切境界）。
   * 显示的小时数与百分比一律取 `weekPercent` / `weekSummary`（按实际轮数），
   * 拖拽目标值不直接上屏，避免出现「显示 21% 实际 20.8%」的口径混淆。
   */
  const rawArtPct = ref(0)
  const rawBodyPct = ref(0)
  watch(
    () => [weekPercent.value.artRounds, weekPercent.value.bodyRounds, isCoreRealm.value],
    () => {
      rawArtPct.value = weekPercent.value.artPct
      rawBodyPct.value = weekPercent.value.bodyPct
    },
    { immediate: true }
  )
  const applyWeekPercents = () => {
    playerStore.setWeekPlan(
      planFromPercents({ artPct: rawArtPct.value, bodyPct: rawBodyPct.value })
    )
  }
  const onArtPctChange = value => {
    rawArtPct.value = Number(value) || 0
    applyWeekPercents()
  }
  const onBodyPctChange = value => {
    rawBodyPct.value = Number(value) || 0
    applyWeekPercents()
  }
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
  /** 缺料自动停止的横幅数据（A1：主界面唯一缺料提示来源） */
  const shortageStops = computed(() => playerStore.arts?.shortageStops || [])

  /**
   * 百艺四行（A1，2026-12-23；#54，2026-12-26 改口径）：未解锁只显示锁态；
   * 这里只留「勾选 + 当前排班配方（只读）+ 状态灯 + 进度」，**配方配置统一归百艺页**。
   *
   * ⚠ **不做逐配方全量诊断**（168× 每渲染 33 条配方）：只对**当前排班那一条**做单条诊断
   *   （每艺 1 次 `planMaterialsOf`），给 ✓可做 / ✗缺 X 的状态灯；完整诊断与换配方在百艺页。
   *   缺料自动停排的提示走顶部 `shortageStops` 横幅。
   */
  const artRows = computed(() =>
    ARTS.map(art => {
      const recipe = playerStore.activeRecipeOf(art)
      return {
        art,
        label: ART_LABELS[art] || art,
        unlocked: playerStore.artUnlockedOf(art),
        enabled: (playerStore.arts?.selected || []).includes(art),
        skill: playerStore.proficiencyOf(art),
        recipe,
        recipeId: recipe?.id || null,
        diag: recipe ? diagnoseRecipeShortageOf(recipe, playerStore.items || []) : null,
        progress: recipe ? playerStore.recipeProgressOf(recipe, art) : null,
        stamina: ARTS_TUNING.staminaPerHour[art] || 0,
        focus: ARTS_TUNING.focusPerDay[art] || 0
      }
    })
  )

  /** #54：上周周批因缺料回流修炼的艺（周批缺料不停排班，只在周报里显式列出） */
  const weekShortageReturn = computed(() => {
    const artReport = weekReport.value?.art || {}
    return ARTS.map(art => ({
      art,
      label: ART_LABELS[art] || art,
      rounds: Number(artReport[art]?.roundsToCultivation) || 0
    })).filter(item => item.rounds > 0)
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

  // ---------- 渡劫终局入口卡（批次 26 · 段 4）----------
  const isTribulationDone = computed(() => playerStore.endgame?.result === 'victory')
  const showTribulationCard = computed(
    () =>
      !playerStore.endgameLocked &&
      (isTribulationDone.value || (!!playerStore.tribulationEligible && !playerStore.endgame?.result))
  )
  const tribulationLead = computed(() =>
    isTribulationDone.value ? '道已至此，天门已叩。' : TRIBULATION_TEXTS.noticeTitle
  )
  const tribulationBody = computed(() =>
    isTribulationDone.value ? TRIBULATION_TEXTS.victoryBody : TRIBULATION_TEXTS.noticeBody
  )
  const tribulationEntryHint = computed(() =>
    isTribulationDone.value ? '元婴已成 · 不可再战' : '金丹圆满 · 此战一战定局'
  )
  // 段 5：打开整备弹窗（改选 / 补给预览 / 二次确认在 TribulationPrepModal 内完成，Day 不直接开战）
  const tribulationPrepShow = ref(false)
  const tribulationBattleShow = ref(false)
  const tribulationBattlePayload = ref(null)
  const onOpenTribulationPrep = () => {
    if (isTribulationDone.value || playerStore.endgame?.result) return
    tribulationPrepShow.value = true
  }
  const onTribulationStarted = result => {
    if (!result?.ok) return
    tribulationBattlePayload.value = {
      frames: Array.isArray(result.frames) ? result.frames : [],
      report: result.report || playerStore.endgame?.report || {},
      spent: Array.isArray(result.spent) ? result.spent : [],
      partySnapshot: Array.isArray(playerStore.endgame?.partySnapshot)
        ? playerStore.endgame.partySnapshot
        : []
    }
    tribulationBattleShow.value = true
  }
  const onTribulationBattleClose = () => {
    tribulationBattleShow.value = false
    tribulationBattlePayload.value = null
  }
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
  /* 渡劫入口卡（批次 26 段 4）：文案列自适应换行、按钮固定右侧 */
  .tribulation-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }
  .tribulation-copy {
    flex: 1 1 320px;
    min-width: 0;
  }
  .tribulation-lead {
    margin-bottom: 6px;
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.06em;
    color: var(--ui-gold);
  }
  .tribulation-desc {
    margin: 0;
    font-size: 13px;
    line-height: 1.75;
    color: var(--ui-ink-sub);
  }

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

  /* 金丹周计划（W4）：三条分配行，百分比滑杆 + 小时说明 */
  .week-plan {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .week-plan-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px;
    border-radius: var(--ui-radius);
    background: var(--ui-paper);
  }

  .week-plan-item.is-cultivation {
    background: transparent;
    padding: 4px 10px;
  }

  .week-plan-head {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
  }

  .week-plan-sub {
    font-size: 12px;
  }

  .week-art-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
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

  /* #54：缺料横幅每行（文案 + 去百艺页按钮），窄屏换行不挤 */
  .shortage-stop-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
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
