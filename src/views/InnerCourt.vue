<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题取消。内宅 / 子嗣 / 家族树 已上移到导航第二行，
         当前留宿状态在「内宅概况」标题栏里（nightTag），不再重复。
         2026-12-02：手动留宿已删除，晚间一律自动。 -->
    <n-layout-content>
      <!-- B5.5（2026-10-31）：去掉最外层的 borderless 大卡 —— 它给整页又套了 24px 内边距，
           里面的分区框因此比状态条窄一圈。现在三个页签的 zone 直接对齐内容区（§2「不要一大张卡包整页」）。 -->
      <div>
        <!-- 2026-12-24 C 定案：老九带货常驻挂件（BrokerCountdown）已撤 ——
             到货看落盘鸦书邮箱（顶栏鸦书图标）与飞鹰阁页顶部「老九订货」区。 -->
        <!-- B17-b #7（2026-11-09）：删掉顶部「生命周期加速」提示 —— P55-a 把妻妾/子嗣的
             计时拉平到 365 游戏天 = 1 仙龄岁后，「加速」的前提已不存在，留着是错误引导。 -->
        <n-tabs type="line" v-model:value="tab" class="tab-host">
          <!-- ============ 内宅 ============ -->
          <n-tab-pane name="night" tab="内宅">
            <!-- 2026-10-23：与子嗣页统一成「分区框」（UI 视觉规范 §二）。
                 原写法是 n-space vertical + 两张并排 n-card；现在拆成三个 zone：
                 内宅概况 / 侍妾名单 / 内宅流水 —— 名单与流水各自占满整行。
                 ⚠ 外层同样不用 n-space vertical，原因见子嗣页签顶部的坑。 -->
            <div class="page-stack">
              <section class="zone">
                <div class="zone-head">
                  <span class="zone-title">内宅概况</span>
                  <!-- 实时状态按规范放标题栏右侧，别塞进标题文字。
                       ⚠ 筑基后一天只有 0.57~4 现实秒，「今夜未留宿」会刷成噪声 ——
                       改成「自动留宿中 / 桂冈在外」，见 nightTag。 -->
                  <n-tag size="small" :type="nightTag.type">{{ nightTag.text }}</n-tag>
                </div>
                <div class="zone-body">
                  <n-alert type="info" show-icon>
                    惠福提醒：「您只管出门，家里有我照看，妥妥帖帖。
                    <br />
                    只是夜里留宿，得您镇守山门时才成；出门探索、下秘境，我就安排不了了。」
                  </n-alert>

                  <!-- 窄屏 3 列两行（与子嗣概况同做法），宽屏 5 项一行 -->
                  <n-grid :cols="isNarrow ? 3 : 5" :x-gap="12" :y-gap="8">
                    <n-grid-item><n-statistic label="侍妾" :value="summary.total" /></n-grid-item>
                    <n-grid-item><n-statistic label="待孕" :value="summary.idle" /></n-grid-item>
                    <n-grid-item><n-statistic label="已孕" :value="summary.pregnant" /></n-grid-item>
                    <n-grid-item><n-statistic label="子嗣" :value="summary.offspring" /></n-grid-item>
                    <n-grid-item><n-statistic label="修行加成" :value="bonusPct" suffix="%" /></n-grid-item>
                  </n-grid>
                  <!-- 经期已取消（P55-a），这里只剩「已故」一条 -->
                  <n-text depth="3" style="font-size: 12px">
                    已故 {{ summary.passedAway }} 位（已移入家族树）
                  </n-text>
                  <!-- 2026-11-08：留宿人数为 0 时，把原因直接写出来 ——
                       「自动留宿中 · 0 人」单独出现会被读成 bug -->
                  <n-text
                    v-if="!summary.total"
                    depth="3"
                    style="font-size: 12px; display: block"
                  >
                    惠福叹道：「内宅里一个人也没有了。十三爷若还想添丁，得去郑家宝阁再纳一位。」
                  </n-text>
                  <n-text
                    v-else-if="summary.fullWives"
                    depth="3"
                    style="font-size: 12px; display: block"
                  >
                    惠福翻着名册：「过了育龄的有 {{ summary.pastFertility }} 位，
                    月钱照旧养着，只是不再留宿了。」
                  </n-text>
                  <!-- 体力是晚间互动的唯一节流阀：18:00 剩多少排多少，每位 20 点、最多 12 位 -->
                  <n-text v-if="!isCoreRealm" depth="3" style="font-size: 12px; display: block">
                    惠福问：「18:00 一到，我便按规矩挑人。体力剩多少，就留几位；一位
                    {{ TUNING.energy.perInteraction }} 点，至多 {{ TUNING.night.slots }} 位。」
                  </n-text>
                  <!-- 金丹周引擎：不跑体力 / 精力，留宿按周固定 3 次全员（《日常循环》§十六） -->
                  <n-text v-else depth="3" style="font-size: 12px; display: block">
                    惠福笑道：「金丹之后不耗体力：每周自动留宿 3 次，每次全员，不占修炼时间。」
                  </n-text>

                  <n-space v-if="!isCoreRealm" align="center" :wrap="false">
                    <n-text depth="3" style="white-space: nowrap">
                      <!-- 体力现在是**按切片小数结算**的（一个 tick 可能只扣 0.75），
                           所以这里要取整 —— 原始值会在界面上抖出一串小数 -->
                      体力 {{ Math.round(playerStore.energy) }} / {{ Math.round(playerStore.energyMax) }}
                    </n-text>
                    <n-progress
                      type="line"
                      style="flex: 1 1 auto"
                      :percentage="energyPct"
                      :color="energyColor"
                      :show-indicator="false"
                    />
                  </n-space>

                  <n-space v-if="!isCoreRealm" align="center">
                    <n-text depth="3">挑人规则</n-text>
                    <n-select
                      :value="autoRule"
                      :options="ruleOptions"
                      size="small"
                      style="width: 150px"
                      @update:value="playerStore.setAutoRule"
                    />
                    <!-- 2026-12-02：手动留宿已删除，晚间一律按规则自动挑人 -->
                    <n-text depth="3" style="font-size: 12px">
                      18:00 下班后自动留宿
                    </n-text>
                  </n-space>
                  <n-text v-else depth="3" style="font-size: 12px">
                    每周自动留宿 3 次（全员），遇育龄 / 孕中休养者自动跳过
                  </n-text>
                </div>
              </section>

              <!-- 侍妾名单 + 内宅流水（2026-10-23）：两张卡**仍左右并列**，
                   但按 UI 视觉规范做成同一个分区里的两个无边框子块 ——
                   与子嗣页「今日汇报」同写法：外框由 .zone 提供，卡只留面板底色 + 标题下边线。
                   ⚠ 别改成左右两个 zone：规范 §五.8 明确说并排的分区框会互相打架。
                   宽屏两列，<720px 由 .report-grid.is-narrow 堆叠。 -->
              <section class="zone">
                <div class="zone-head">
                  <span class="zone-title">侍妾与流水</span>
                </div>
                <div class="zone-body">
                  <div class="report-grid" :class="{ 'is-narrow': isNarrow }">
                    <!-- 左：侍妾名单（2026-12-02 起只读观战面板；手动挑人已删除） -->
                    <n-card size="small" title="侍妾名单" class="report-box" :bordered="false">
                      <template #header-extra>
                        <n-text depth="3" style="font-size: 12px">{{ listHint }}</n-text>
                      </template>

                      <n-empty v-if="!wifeRows.length" description="内宅空无一人" size="small" />
                      <template v-else>
                        <div class="wife-head">
                          <span></span>
                          <span>姓名</span>
                          <span>仙龄 / 育龄</span>
                          <span>位阶</span>
                          <span>状态</span>
                          <span>好感</span>
                          <span>预计间隔</span>
                          <span>剩余</span>
                        </div>

                        <div class="wife-list">
                          <!-- v-memo（零散 #3，2026-11-19）：行模型来自 wifeRows（3 秒节流），
                               依赖没变就不重patch这一行；「今晚轮到谁」单独作依赖。 -->
                          <div
                            v-for="row in wifeRows"
                            :key="row.id"
                            v-memo="[row, autoPlanSet.has(row.id)]"
                            class="wife-row"
                            :class="{ 'is-busy': row.busy }"
                          >
                            <!-- 只读观战面板：标出今晚会轮到谁 -->
                            <span class="plan-dot" :class="{ on: autoPlanSet.has(row.id) }">●</span>

                            <!-- 姓名格里带红点（B1 寿元 / B6 欠俸），**不再让红点单独占一格** ——
                                 单独占格会让整行在红点出现时错位一列 -->
                            <span class="wife-name-cell">
                              <span class="wife-name">{{ row.name }}</span>
                              <!-- B1 寿元 90%：第 1 档红点（不弹窗、不挡操作） -->
                              <span v-if="row.lifespanWarn" class="lifespan-dot" title="寿元将尽">●</span>
                              <!-- B6 欠俸：第 1 档红点（《模块解锁方针》§四「欠俸」） -->
                              <span v-if="row.stipendOwed" class="stipend-dot" title="欠俸（本月月饷未发）">●</span>
                            </span>
                            <span class="num dim age-cell">
                              <span>{{ row.ageText }}</span>
                              <span class="age-sub">{{ row.ageSub }}</span>
                            </span>
                            <span><n-tag size="tiny" :bordered="false">{{ row.rankName }}</n-tag></span>
                            <span>
                              <n-tag size="tiny" :bordered="false" :type="row.statusType">
                                {{ row.statusLabel }}
                              </n-tag>
                            </span>
                            <span class="num">{{ Math.round(row.affinity) }}</span>
                            <span class="num" :class="{ dim: row.chanceDim }">{{ row.chanceText }}</span>
                            <span class="num dim">{{ row.remainText }}</span>
                          </div>
                        </div>
                      </template>

                      <template #action>
                        <n-text depth="3" style="font-size: 12px">
                          {{
                            isCoreRealm
                              ? '惠福应道：「金丹起每周全员留宿 3 次，不占修炼时间、不耗体力。过育龄的转入颐养，不占名额，月饷照发，直到寿终。」'
                              : `惠福应道：「18:00 下班后按『${autoRuleLabel}』挑人。过育龄的转入颐养，不占名额，月饷照发，直到寿终。」`
                          }}
                        </n-text>
                      </template>
                    </n-card>

                    <!-- 右：流水 / 周报（2026-11-08；2026-11-22 金丹改表格）
                         练气 1:1 看实时流水；筑基 24× 看周报卡片；
                         金丹 168× 下一周只有 4 现实秒，改表格按列对齐、翻页看更早的周。 -->
                    <n-card
                      size="small"
                      :title="isAscended ? '内宅周报' : '内宅流水'"
                      class="report-box"
                      :bordered="false"
                    >
                      <template #header-extra>
                        <n-text depth="3" style="font-size: 12px">
                          {{
                            isCoreRealm
                              ? `每 ${COURT_WEEK_DAYS} 游戏天一行 · 最新在上`
                              : isAscended
                                ? `每 ${COURT_WEEK_DAYS} 游戏天汇总 · 只列有事件的周`
                                : '最新在上'
                          }}
                        </n-text>
                      </template>
                      <!-- 金丹段：表格（待办 #2，2026-11-22）。数据源仍是 weekly.buckets，只换渲染 -->
                      <n-data-table
                        v-if="isCoreRealm"
                        size="small"
                        :columns="weeklyColumns"
                        :data="weeklyRows"
                        :row-key="row => row.key"
                        :bordered="false"
                        :single-line="false"
                        :scroll-x="520"
                        :pagination="weeklyPagination"
                      />
                      <div v-else ref="logBox" class="court-log">
                        <template v-if="isAscended">
                          <n-empty v-if="!weeklyRows.length" description="暂无记录" size="small" />
                          <div v-for="row in weeklyRows" :key="row.key" v-memo="[row]" class="log-line">
                            <span class="log-day">
                              第 {{ row.week }} 周<template v-if="row.current">（进行中）</template>
                            </span>
                            <span :class="{ dim: row.current }">{{ row.text }}</span>
                          </div>
                        </template>
                        <template v-else>
                          <n-empty v-if="!log.length" description="暂无记录" size="small" />
                          <div v-for="(item, i) in log" :key="i" v-memo="[item]" class="log-line">
                            <span class="log-day">第 {{ item.day }} 天</span>
                            <span>{{ item.text }}</span>
                          </div>
                        </template>
                      </div>
                    </n-card>
                  </div>
                </div>
              </section>
            </div>
          </n-tab-pane>

          <!-- ============ 子嗣 ============ -->
          <n-tab-pane name="offspring" tab="子嗣">
            <!-- ⚠ 这里不用 n-space vertical：2026-10-20 实测，子嗣数据从 0 变成有数据时，
                 NSpace 会把工具栏这类动态子节点重复渲染多份（截图里出现了 4 个筛选器）。
                 换成普通 flex 容器后消失。 -->
            <div class="page-stack">
              <!-- P35：三区各自一个分区框（标题栏 + 边框 + 略浅底色），样式见 .zone -->
              <section class="zone">
                <div class="zone-head">
                  <span class="zone-title">子嗣概况</span>
                </div>
                <div class="zone-body">
                  <!-- 2026-11-22 S2 · 引导触点 5/6：无灵根子嗣说明改成常驻一行；
                       2026-12-22 #34：自动排班按钮按《模块解锁方针》灰显占位 + 明示条件，
                       乡侯府 Lv.3 起自动排班常开、红点与「可安排工作」提示同步消失 -->
                  <div class="offspring-hint">
                    <n-text depth="3" style="font-size: 12px">
                      凡人子嗣能当家族劳力。生母位阶越高，越容易生下仙师。
                    </n-text>
                    <n-space :size="8" align="center" wrap>
                      <template v-if="pendingJobs > 0">
                        <n-tag size="small" type="warning" :bordered="false">
                          {{ pendingJobs }} 名子嗣已可安排工作
                        </n-tag>
                        <n-button size="tiny" type="primary" @click="autoAssignJobs">一键安排</n-button>
                      </template>
                      <template v-if="!autoFamilyJobUnlocked">
                        <n-button
                          size="tiny"
                          disabled
                          :title="`乡侯府 Lv.${autoFamilyJobManorLevel} 解锁自动排班`"
                        >自动排班</n-button>
                        <n-text depth="3" style="font-size: 12px">
                          乡侯府 Lv.{{ autoFamilyJobManorLevel }} 解锁
                        </n-text>
                      </template>
                      <n-tag v-else size="small" :bordered="false" type="success">
                        自动排班已开启
                      </n-tag>
                    </n-space>
                  </div>
                  <!-- P28.5：窄屏 4 列两行，宽屏 8 项一行 -->
                  <n-grid :cols="isNarrow ? 4 : 9" :x-gap="12" :y-gap="8">
                    <n-grid-item><n-statistic label="子嗣总数" :value="summary.offspring" /></n-grid-item>
                    <n-grid-item>
                      <n-statistic label="已传" :value="summary.maxGeneration" suffix="代" />
                    </n-grid-item>
                    <n-grid-item><n-statistic label="子" :value="summary.males" /></n-grid-item>
                    <n-grid-item><n-statistic label="女" :value="summary.females" /></n-grid-item>
                    <n-grid-item><n-statistic label="有灵根" :value="summary.rooted" /></n-grid-item>
                    <n-grid-item><n-statistic label="无灵根" :value="summary.rootless" /></n-grid-item>
                    <n-grid-item>
                      <n-statistic label="可出战" :value="fightReadyCount" />
                    </n-grid-item>
                    <n-grid-item>
                      <n-statistic label="修行加成" :value="bonusPct" suffix="%" />
                    </n-grid-item>
                    <!-- B14-c #6：修炼位 = 基础 50 + 木屋等级×25；超出的当日不涨修为 -->
                    <n-grid-item>
                      <n-statistic
                        label="修炼位"
                        :value="slotView.trained"
                        :suffix="`/ ${slotView.slots}`"
                      />
                    </n-grid-item>
                    <!-- B14-c #7：只有已学功法的子嗣计入平均（没建传功阁 / 没匹配到 = 0%） -->
                    <n-grid-item>
                      <n-statistic
                        label="平均功法加成"
                        :value="libraryView.avgBonusPct.toFixed(1)"
                        suffix="%"
                      />
                    </n-grid-item>
                  </n-grid>

                  <!-- 2026-10-20：按代汇总。孙辈之后还有曾孙/玄孙，不能再只报一个「孙辈」。
                       P28.5：改普通 flex 行，别再踩 n-space 动态子节点重复渲染的坑。 -->
                  <div class="gen-row">
                    <n-text depth="3" style="font-size: 12px">各代存活</n-text>
                    <n-tag
                      v-for="g in summary.generations"
                      :key="g.generation"
                      size="small"
                      :bordered="false"
                    >
                      {{ g.label }} {{ g.count }}
                    </n-tag>
                    <n-text v-if="!summary.generations.length" depth="3" style="font-size: 12px">
                      暂无子嗣
                    </n-text>
                  </div>

                  <!-- P28.5：原来常显的 6 行长说明收进折叠项，默认收起（2026-10-22 用户拍板）。
                       「人口已满」这个告警状态挪到标题旁的小标签上，免得收起来就看不见。 -->
                  <n-collapse>
                    <n-collapse-item name="rules">
                      <template #header>
                        <n-space :size="6" align="center">
                          <span>子嗣规则说明</span>
                          <!-- 2026-11-08：人口上限只拦子孙的婚配/受孕，桂冈本人照生，文案必须说清楚 -->
                          <n-tag v-if="summary.atCap" size="tiny" type="warning" :bordered="false">
                            子孙到顶了 · 你自己还能生
                          </n-tag>
                        </n-space>
                      </template>
                      <n-text depth="3" style="font-size: 12px; line-height: 1.9">
                        有灵根子嗣提供修炼加成：灵根 × 本命契合 × 词条 = <strong>原始 +{{ rawBonusPct }}%</strong>；
                        再按宿主大境界套软上限（当前 {{ bonusCapPct }}%），实得 <strong>+{{ bonusPct }}%</strong>。
                        有灵根子嗣<strong>出生即启蒙</strong>、自动修炼，<strong>练气二层</strong>可入秘境出战；
                        同时打坐的名额 = <strong>{{ slotView.slots }}</strong> 个
                        （基础 {{ TUNING.offspringCultivation.slots.base }} + 快子峰木屋
                        {{ woodcutterLevel }} 级 × {{ TUNING.offspringCultivation.slots.perLevel }}），
                        超出的子嗣<strong>当日不涨修为</strong>、按灵根资质排位；
                        <strong>子嗣不走桂冈的契合度门槛，能走多远只看灵根 × 配给同参</strong>（封顶金丹十层）；
                        无灵根子嗣<strong>满 {{ TUNING.familyJobs.minAgeYears }} 岁</strong>后可安排家族工作。
                        子嗣到青年自动婚配并繁育下一代（女儿外嫁、不计其子女）；
                        <strong>全族上限 {{ summary.populationCap }} 人，只限制子嗣的婚配/受孕
                        —— 桂冈本人不受此限</strong>，桂冈这条线由<strong>育龄窗口</strong>自然封顶
                        （凡人 16–50 岁 · 女修按寿元放大）。陨落子嗣不再提供加成。
                      </n-text>
                    </n-collapse-item>
                  </n-collapse>
                </div>
              </section>

              <section class="zone">
                <div class="zone-head">
                  <span class="zone-title">今日汇报</span>
                </div>
                <div class="zone-body">
                  <!-- 汇报区（P28.5，2026-10-22）：宽屏两框并排、窄屏堆叠。
                       以前两张大卡各占一整行，把主表推到屏幕外；现在合并成一行。
                       普通 div + CSS grid，不用 n-space（见页签顶部那个重复渲染的坑）。 -->
                  <div class="report-grid" :class="{ 'is-narrow': isNarrow }">
                    <!-- 2026-10-20：子嗣历练（《探索系统》§七） -->
                    <n-card size="small" title="子嗣历练" class="report-box" :bordered="false">
                      <template #header-extra>
                        <n-space :size="8" align="center">
                          <n-text depth="3" style="font-size: 12px">
                            在外 {{ expSummary.active }}/{{ expSummary.cap }} 人
                          </n-text>
                          <n-tag
                            v-if="expSummary.overCap"
                            size="small"
                            type="warning"
                            :bordered="false"
                          >
                            超上限 {{ expSummary.overCap }} 人今日打坐
                          </n-tag>
                        </n-space>
                      </template>
                      <n-space vertical :size="8">
                        <n-text depth="3" style="font-size: 12px">
                          有灵根 + 练气二层可派出去历练；产出按子嗣自己可去的最高图，约为桂冈的 80%，
                          <strong>不产宝匣</strong>。战败只损失当次事件，不停止历练，最多
                          {{ expSummary.cap }} 人同时在外。仅探索 = 80% 打坐修为 + 80% 探索产出；
                          综合 = 90% 修为 + 40% 产出。
                        </n-text>
                        <n-space align="center" :size="12">
                          <n-text>可派 <strong>{{ expSummary.eligible }}</strong> 人</n-text>
                          <n-text>已配置 <strong>{{ expSummary.assigned }}</strong> 人</n-text>
                        </n-space>
                        <n-divider style="margin: 4px 0" />
                        <template v-if="expReport">
                          <n-space justify="space-between" align="center">
                            <n-text strong>第 {{ expReport.day + 1 }} 天 · 日结</n-text>
                            <n-text depth="3" style="font-size: 12px">
                              {{ expReport.totals.children }} 人在外 · 事件
                              {{ expReport.totals.events }} 次
                            </n-text>
                          </n-space>
                          <n-space :size="6" wrap>
                            <n-tag size="small" :bordered="false" type="info">
                              战斗 {{ expReport.totals.wins }} 胜 {{ expReport.totals.losses }} 负
                            </n-tag>
                            <n-tag size="small" :bordered="false">
                              采集 {{ expReport.totals.gathers }}
                            </n-tag>
                            <n-tag size="small" :bordered="false">
                              拾遗 {{ expReport.totals.pickups }}
                            </n-tag>
                            <n-tag size="small" :bordered="false" type="success">
                              灵石 +{{ expReport.totals.stones }}
                            </n-tag>
                            <n-tag size="small" :bordered="false">
                              材料 {{ expReport.totals.items }}
                            </n-tag>
                            <n-tag
                              v-if="expReport.totals.fragments"
                              size="small"
                              :bordered="false"
                            >
                              残页 +{{ expReport.totals.fragments }}
                            </n-tag>
                            <n-tag size="small" :bordered="false" type="warning">
                              修为 +{{ formatAmount(expReport.totals.cultivation) }}
                            </n-tag>
                            <n-tag
                              v-if="expReport.totals.levelUps"
                              size="small"
                              :bordered="false"
                              type="success"
                            >
                              {{ expReport.totals.levelUps }} 人突破
                            </n-tag>
                          </n-space>
                          <!-- P28.5：11 列明细收进折叠项，框保持矮；展开后半宽内横向滚动。
                               display-directive="if"：表格别在 display:none 下挂载，
                               否则首次展开时列宽要等一次 resize 才量准。 -->
                          <n-collapse display-directive="if">
                            <n-collapse-item
                              :title="`明细（${expReport.perChild.length} 人）`"
                              name="detail"
                            >
                              <n-data-table
                                size="small"
                                :columns="expeditionColumns"
                                :data="expReport.perChild"
                                :row-key="row => row.id"
                                :bordered="false"
                                :single-line="false"
                                :scroll-x="620"
                              />
                            </n-collapse-item>
                          </n-collapse>
                        </template>
                        <n-text v-else depth="3" style="font-size: 12px">
                          今日无子嗣在外历练。给练气二层以上的有灵根子嗣在「历练」列选择档位即可派出。
                        </n-text>
                      </n-space>
                    </n-card>

                    <!-- 2026-10-20：家族工作最小闭环（6 个经济岗，产出映射到现有资源） -->
                    <n-card size="small" title="家族工作" class="report-box" :bordered="false">
                      <template #header-extra>
                        <n-space :size="8">
                          <n-button size="tiny" type="primary" secondary @click="autoAssignJobs">
                            自动分配
                          </n-button>
                          <n-button size="tiny" quaternary @click="clearJobs">全部撤下</n-button>
                        </n-space>
                      </template>
                      <n-space vertical :size="8">
                        <n-text depth="3" style="font-size: 12px">
                          工作按游戏天结算，产出直接进钱袋 / 背包。当前只开放 6 个经济岗位；
                          粮草 / 情报 / 安全 / 好感等岗位属模块四 / 六，暂不开放。
                        </n-text>
                        <n-space align="center" :size="12">
                          <n-text>当值 <strong>{{ familySummary.workers }}</strong> 人</n-text>
                          <n-text depth="3">可安排 {{ familySummary.workable }} 人</n-text>
                          <n-text>日入：<strong>{{ familySummary.outputText || '—' }}</strong></n-text>
                        </n-space>
                        <n-space :size="6">
                          <n-tag
                            v-for="j in familySummary.jobs"
                            :key="j.id"
                            size="small"
                            :bordered="false"
                          >
                            {{ j.name }} {{ j.count }}
                          </n-tag>
                        </n-space>
                      </n-space>
                    </n-card>
                  </div>
                </div>
              </section>

              <!-- 子嗣名册（P28.5 复盘）：主表也成一块，与概况、汇报区凑成三个分区。
                   筛选按钮宽屏放分区标题栏右侧；窄屏放不下，回到正文首行。 -->
              <section class="zone">
                <div class="zone-head">
                  <span class="zone-title">子嗣名册</span>
                  <n-radio-group v-if="!isNarrow" v-model:value="filter" size="small">
                    <n-radio-button
                      v-for="o in filterOptions"
                      :key="o.value"
                      :value="o.value"
                    >
                      {{ o.label }}
                    </n-radio-button>
                  </n-radio-group>
                </div>
                <div class="zone-body">
                  <!-- 2026-10-20：原来这里是个下拉，和表格右下「每页条数」下拉并排时
                       看起来像两个筛选器。改成按钮组，筛选项一眼可见。
                       ⚠ 外层容器也换成了普通 div，原因见子嗣页签顶部的注释。 -->
                  <div class="table-toolbar">
                    <n-radio-group v-if="isNarrow" v-model:value="filter" size="small">
                      <n-radio-button
                        v-for="o in filterOptions"
                        :key="o.value"
                        :value="o.value"
                      >
                        {{ o.label }}
                      </n-radio-button>
                    </n-radio-group>
                    <n-space align="center" :size="12" wrap>
                      <!-- B15-b #1：死者（陨落 + 寿终）默认不显示，开关默认关 -->
                      <n-checkbox v-model:checked="showDead" size="small">
                        显示已故（{{ deadCount }}）
                      </n-checkbox>
                      <n-text depth="3">
                        名册 {{ filteredRows.length }} 位 · 全族存活 {{ summary.offspring }}（含人口层
                        {{ populationSummary ? populationSummary.alive : 0 }}）· 陨落 {{ summary.fallen }}
                        · 已故 {{ summary.passedAwayOffspring + summary.populationDead }}
                        · 人口 {{ summary.population }}/{{ summary.populationCap }} · 已婚 {{ summary.married }}
                      </n-text>
                    </n-space>
                  </div>

                  <!-- 批次 21 第 4 节 4-3：名册只列个体层（有灵根 + 子辈 + 物化父母）；
                       孙辈起无灵根凡人折叠在人口层，用这一行汇总，不逐人占表格行。 -->
                  <div v-if="populationSummary" class="population-row">
                    <n-tag size="small" :bordered="false">人口层</n-tag>
                    <n-text style="font-size: 12px">
                      孙辈起无灵根凡人 <strong>{{ populationSummary.alive }}</strong> 人（男
                      {{ populationSummary.male }} · 女 {{ populationSummary.female }}
                      <template v-if="populationSummary.married">
                        · 已婚 {{ populationSummary.married }}
                      </template>
                      ）
                    </n-text>
                    <n-text
                      v-for="g in populationSummary.generations"
                      :key="g.generation"
                      depth="3"
                      style="font-size: 12px"
                    >
                      {{ g.label }} {{ g.alive }}<template v-if="g.dead">（已故 {{ g.dead }}）</template>
                    </n-text>
                    <n-text depth="3" style="font-size: 12px">
                      不逐人列名，已计入子嗣总数、家族工作与封地人口；族谱见「支脉 · 代」聚合节点。
                    </n-text>
                  </div>

                  <n-empty
                    v-if="!filteredRows.length"
                    :description="
                      populationSummary
                        ? '没有符合条件的个体子嗣（孙辈起凡人见上方人口层汇总）'
                        : '尚无子嗣'
                    "
                  />

                  <!-- 宽屏：密集表格（默认按出生时间倒序；可点表头排序） -->
                  <n-data-table
                    v-else-if="!isNarrow"
                    :columns="offspringColumns"
                    :data="filteredRows"
                    :row-key="row => row.id"
                    :pagination="tablePagination"
                    :scroll-x="1910"
                    size="small"
                    :bordered="false"
                    :single-line="false"
                    @update:page="onPageChange"
                    @update:page-size="onPageSizeChange"
                  />

                  <!-- 窄屏（<720px）：退回卡片，避免十列挤成一团 -->
                  <template v-else>
                    <n-pagination
                      v-model:page="page"
                      :page-size="pageSize"
                      :item-count="filteredRows.length"
                      v-if="filteredRows.length > pageSize"
                      :page-slot="7"
                    />
                    <n-grid :cols="1" :x-gap="12" :y-gap="8">
                      <n-grid-item v-for="c in pageRows" :key="c.id">
                        <n-card hoverable>
                          <template #header>
                            <n-space justify="space-between" align="center">
                              <n-space align="center" :size="6">
                                <n-tag
                                  size="small"
                                  :type="c.gender === 'female' ? 'error' : 'info'"
                                  :bordered="false"
                                >
                                  {{ genderOf(c).label }}
                                </n-tag>
                                <n-button text type="primary" size="small" @click="openDetail(c)">
                                  {{ offspringDisplayNameOf(c) }}
                                </n-button>
                              </n-space>
                            </n-space>
                          </template>
                          <n-space vertical size="small">
                            <template v-if="c.hasRoot">
                              <n-text>{{ growthShortText(c) }} · {{ childStatusText(c) }}</n-text>
                              <n-text>境界：{{ realmText(c) }}</n-text>
                              <n-text>灵根：{{ c.rootCount }} 系（{{ elementNames(offspringRootElementsOf(c)) }}）</n-text>
                              <n-text>本命：{{ fateLabelOf(c) }}</n-text>
                              <n-text>词条：{{ traitBriefTextOf(c) }}</n-text>
                              <n-text strong type="primary">单个加成 +{{ (c.bonus * 100).toFixed(1) }}%</n-text>
                            </template>
                            <n-text v-else depth="3">
                              {{ growthShortText(c) }} · {{ childStatusText(c) }} ·
                              无灵根，不提供修炼加成
                            </n-text>
                            <n-text v-if="!c.hasRoot && hasAnyTraitOf(c)" depth="3">
                              词条：{{ traitBriefTextOf(c) }}
                            </n-text>
                            <n-text v-if="c.gender === 'male' && c.status !== 'fallen' && c.status !== 'passed_away'" depth="3">
                              配偶：{{ c.spouse ? `${c.spouse.name}（${rankName(c.spouse.rank)} · ${rootCountName(c.spouse.rootCount)}）` : '未婚' }}
                              <template v-if="c.childrenIds?.length">
                                · 子女 {{ c.childrenIds.length }} 人
                              </template>
                            </n-text>
                            <n-text v-else-if="isMarriedOut(c)" depth="3">已外嫁（其子女不计入子孙）</n-text>
                            <n-text depth="3">
                              {{ c.fatherName ? `生父：${c.fatherName} · ` : '' }}
                              生母：{{ c.motherName }}<template v-if="c.motherRankAtBirth !== undefined">（诞下时{{ rankName(c.motherRankAtBirth) }}）</template>
                            </n-text>
                            <n-space align="center" :size="8">
                              <n-button size="tiny" quaternary type="primary" @click="openEquipment(c)">
                                装备 {{ offspringEquippedCountOf(c) }}/{{ OFFSPRING_EQUIP_SLOTS.length }}
                              </n-button>
                              <n-text depth="3" style="font-size: 12px">
                                攻 +{{ Math.round(offspringPanelOf(c).attack) }} · 防 +{{ Math.round(offspringPanelOf(c).defense) }}
                              </n-text>
                            </n-space>
                            <n-space
                              v-if="!c.hasRoot && c.status !== 'fallen' && workable(c)"
                              align="center"
                              :size="8"
                            >
                              <n-text depth="3">岗位：</n-text>
                              <n-select
                                size="small"
                                style="width: 130px"
                                :value="c.job || null"
                                :options="jobOptions"
                                clearable
                                placeholder="安排"
                                @update:value="v => onAssignJob(c.id, v)"
                              />
                            </n-space>
                            <n-text
                              v-else-if="!c.hasRoot && c.status !== 'fallen'"
                              depth="3"
                              style="font-size: 12px"
                            >
                              岗位：{{ workBlockedText(c) }}
                            </n-text>
                            <n-space v-else-if="c.hasRoot" align="center" :size="8">
                              <template v-if="c.expeditionEligible">
                                <n-text depth="3">历练：</n-text>
                                <n-select
                                  size="small"
                                  style="width: 130px"
                                  :value="c.expeditionMode || 'cultivate'"
                                  :options="expeditionOptions"
                                  @update:value="v => onSetExpeditionMode(c.id, v)"
                                />
                              </template>
                              <!-- B14-c #6：没排进修炼位的子嗣当日不涨修为，别写「修炼中」 -->
                              <n-text v-else depth="3">
                                {{
                                  slotView.ids.has(c.id)
                                    ? '后台修炼中'
                                    : '候补修炼位（当日不涨修为）'
                                }}，练气二层后可历练
                              </n-text>
                            </n-space>
                          </n-space>
                        </n-card>
                      </n-grid-item>
                    </n-grid>
                  </template>
                </div>
              </section>
            </div>
          </n-tab-pane>

          <!-- ============ 家族树（英烈祠并入这里） ============ -->
          <n-tab-pane name="family" tab="家族树">
            <!-- B5.5（2026-10-31）：n-space vertical + n-divider → 两个分区框
                 （家族树 / 英烈祠）。只改结构与样式，内容一字未动。 -->
            <div class="page-stack">
              <section class="zone">
                <div class="zone-head">
                  <span class="zone-title">家族树</span>
                </div>
                <div class="zone-body">
                  <n-alert type="info" show-icon>
                    <strong>父系树</strong>：第一代挂在生母名下，之后按生父往下挂。默认只展开到第一代，点 ▾ 看孙辈以下。
                    <br />
                    女儿作「已外嫁」，只留节点、不展开；儿媳不上树，孙辈行旁注「母：xxx」。
                    <br />
                    人丁多了，孙辈起的无灵根凡人不再逐个建条目，按「支脉 · 代」聚合显示男、女、已故人数。有灵根的后代照常逐个上树，凡人父亲显示为「桂氏凡人」虚拟节点。
                    <br />
                    想看完整大树，点「导出族谱」，把文件拖进「族谱生成器」。
                  </n-alert>

                  <FamilyTree :tree="familyTree" @open-detail="openDetail" />
                </div>
              </section>

              <section class="zone">
                <div class="zone-head">
                  <span class="zone-title">英烈祠</span>
                </div>
                <div class="zone-body">
                  <n-alert type="info" show-icon>
                    在秘境或天劫中陨落的子嗣会供奉于此。每块牌位提供打坐修为与后代灵根概率加成；
                    陵园数据仍存放在秘境的存档里，这里只是换了入口。
                  </n-alert>
                  <n-descriptions :column="3" bordered size="small">
                    <n-descriptions-item label="牌位">
                      {{ playerStore.secretRealm.shrine.length }}
                    </n-descriptions-item>
                    <n-descriptions-item label="打坐修为加成">
                      +{{ Math.round(playerStore.shrineCultivationBonus * 100) }}%
                    </n-descriptions-item>
                    <n-descriptions-item label="灵根概率加成">
                      +{{ (playerStore.shrineRootChanceBonus * 100).toFixed(1) }}%
                    </n-descriptions-item>
                  </n-descriptions>
                  <n-empty v-if="!playerStore.secretRealm.shrine.length" description="还没有陨落的子嗣" />
                  <n-list v-else bordered>
                    <n-list-item v-for="m in playerStore.secretRealm.shrine" :key="m.id">
                      <n-space justify="space-between" align="center">
                        <n-space vertical :size="2">
                          <n-text strong>{{ m.name }}</n-text>
                          <n-text depth="3" style="font-size: 12px">
                            {{ rootCountName(m.rootCount) }} · 本命 {{ fateNameOf(m.fate) || '—' }}
                          </n-text>
                        </n-space>
                        <n-text depth="3">{{ m.source === 'tribulation' ? '陨落于天劫' : `止步第 ${m.deathFloor} 层` }}</n-text>
                      </n-space>
                    </n-list-item>
                  </n-list>
                </div>
              </section>
            </div>
          </n-tab-pane>
        </n-tabs>
      </div>
    </n-layout-content>

    <!-- P41 #4：子嗣详情卡（与秘境整备 / 家族树 / 历练流水共用同一张） -->
    <OffspringDetail
      :show="!!detailChildId"
      :child-id="detailChildId || ''"
      show-equip-button
      @update:show="value => { if (!value) closeDetail() }"
      @open-equipment="openEquipmentFromDetail"
    />

    <!-- P36 第 3 步：子嗣装备弹窗。
         四槽里只开 攻 / 防（进战力加算），同参、灵兽留「未开放」占位。 -->
    <n-modal
      :show="!!equipChild"
      preset="card"
      style="width: 640px; max-width: calc(100vw - 32px)"
      :title="equipChild ? `${equipChild.name} · 装备` : '装备'"
      :bordered="false"
      @update:show="v => { if (!v) closeEquipment() }"
    >
      <n-space vertical size="large">
        <n-alert v-if="equipView?.dead" type="warning" :show-icon="true">
          该子嗣已陨落 / 已故：离世时遗物已自动归入背包；若仍有遗留装备，只能卸下，不能再穿。
        </n-alert>

        <n-descriptions :column="2" size="small" bordered>
          <n-descriptions-item label="境界">
            {{ equipChild && equipChild.hasRoot ? offspringRealmNameOf(equipChild.realmLevel) : '凡人' }}
          </n-descriptions-item>
          <n-descriptions-item label="可穿阶位">
            <template v-if="equipView?.mortal">只认不入品的凡俗物品（灵器穿不了）</template>
            <template v-else>最高 {{ equipView?.maxTier }} 阶</template>
          </n-descriptions-item>
          <n-descriptions-item label="装备面板" :span="2">
            攻 +{{ Math.round(equipView?.panel.attack || 0) }} · 防 +{{ Math.round(equipView?.panel.defense || 0) }} ·
            生命 +{{ Math.round(equipView?.panel.health || 0) }} · 速 +{{ Math.round(equipView?.panel.speed || 0) }}
            <span style="color: var(--ui-ink-sub); font-size: 12px">（加算在境界/灵根/本命之后，不吃这些乘区）</span>
          </n-descriptions-item>
        </n-descriptions>

        <n-grid :cols="2" :x-gap="12" :y-gap="12">
          <n-grid-item v-for="slot in OFFSPRING_EQUIP_SLOTS" :key="slot">
            <n-card
              size="small"
              class="equip-slot"
              :class="{ active: equipSlot === slot }"
              @click="equipSlot = slot"
            >
              <template #header>
                <n-space align="center" :size="6">
                  <span>{{ OFFSPRING_EQUIP_SLOT_NAME[slot] }}</span>
                  <n-text depth="3" style="font-size: 12px">{{ slot === 'weapon' ? '武器' : '防具' }}</n-text>
                </n-space>
              </template>
              <n-space vertical :size="4">
                <template v-if="equipView?.equipment[slot]">
                  <n-text strong>{{ equipItemName(equipView.equipment[slot]) }}</n-text>
                  <n-text depth="3" style="font-size: 12px">
                    {{ equipView.equipment[slot].tier }} 阶 · {{ equipView.equipment[slot].quality }} ·
                    {{ equipItemStats(equipView.equipment[slot]) }}
                  </n-text>
                  <n-text v-if="equipItemTraits(equipView.equipment[slot])" depth="3" style="font-size: 12px">
                    词条：{{ equipItemTraits(equipView.equipment[slot]) }}
                  </n-text>
                  <n-button size="tiny" @click.stop="onUnequipSlot(slot)">卸下</n-button>
                </template>
                <n-text v-else depth="3">空 · 点这里选背包里的{{ slot === 'weapon' ? '武器' : '防具' }}</n-text>
              </n-space>
            </n-card>
          </n-grid-item>

          <n-grid-item v-for="locked in OFFSPRING_LOCKED_SLOTS" :key="locked.key">
            <n-card size="small" class="equip-slot locked">
              <template #header>{{ locked.name }}</template>
              <n-text depth="3" style="font-size: 12px">{{ locked.note }}</n-text>
            </n-card>
          </n-grid-item>
        </n-grid>

        <div>
          <n-text strong>
            背包里能穿的{{ OFFSPRING_EQUIP_SLOT_NAME[equipSlot] }}具（{{ equipCandidates.length }}）
          </n-text>
          <n-empty
            v-if="!equipCandidates.length"
            size="small"
            :description="
              equipView?.mortal
                ? '凡人子嗣只能穿不入品的凡俗物品（现在还没有产出源，属预期）'
                : '没有能穿的装备（阶位超了，或背包里没有这一槽）'
            "
          />
          <n-scrollbar v-else style="max-height: 260px">
            <n-list bordered>
              <n-list-item v-for="item in equipCandidates" :key="item.id">
                <n-space justify="space-between" align="center">
                  <n-space vertical :size="2">
                    <n-text>
                      {{ equipItemName(item) }}
                      <span style="color: var(--ui-ink-sub); font-size: 12px">{{ item.tier }} 阶 · {{ item.quality }}</span>
                    </n-text>
                    <n-text depth="3" style="font-size: 12px">{{ equipItemStats(item) }}</n-text>
                  </n-space>
                  <n-button size="tiny" type="primary" @click="onEquipItem(item)">穿上</n-button>
                </n-space>
              </n-list-item>
            </n-list>
          </n-scrollbar>
        </div>
      </n-space>
    </n-modal>

    <!-- 内宅初入（2026-11-22 S2-3）：归「模块解锁」第 3 档，**不暂停时钟**、可关。
         只给新档看一次；老档在 `normalizeInnerCourtOnLoad` 里静默置 true（不补弹）。 -->
    <n-modal
      :show="introOpen"
      preset="card"
      title="内宅初入"
      :closable="true"
      :mask-closable="true"
      :close-on-esc="true"
      :style="{ maxWidth: '92vw', width: '420px' }"
      @update:show="introOpen = $event"
    >
      <div class="intro-body">
        <p>
          惠福领你在内宅走了一圈：正房、厢房、后罩房，{{ wifeCount }} 位侍妾各自安顿。
          他把钥匙串往腰上一挂，低声道：「十三爷，往后这院里生养、月钱、看病，都得您拿主意。」
        </p>
        <p>
          育龄内的侍妾，夜里能留宿。<strong>生母位阶越高，越容易生下仙师</strong>。
          有灵根的子嗣一出生就开蒙，自己修炼。
        </p>
        <p class="intro-tip">内宅的时间一直在走，切到别的页面也一样。</p>
      </div>
      <template #footer>
        <n-space justify="end">
          <n-button type="primary" @click="introOpen = false">好</n-button>
        </n-space>
      </template>
    </n-modal>
  </n-layout>
</template>

<script setup>
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useMessage } from 'naive-ui'
  import { usePlayerStore } from '../stores/player'
  import { useUiStore } from '../stores/ui'
  import {
    formatOffspringGrowth,
    offspringGrowthOf,
    stageAtLeast,
    rootCountName,
    rankName,
    fateLabelOf,
    fateNameOf,
    traitEffectLabelOf,
    wifeAgeYearsOf,
    wifeLifeStageOf,
    wifeLifespanOf,
    offspringRealmNameOf,
    offspringRootElementsOf,
    // 子嗣展示名统一走 offspringDisplayNameOf（2026-12-26 起不再附房号标签）
    offspringDisplayNameOf,
    offspringCultivationGainOf,
    offspringCompanionFitOf,
    offspringLevelCostOf,
    canDoFamilyJobOf,
    AUTO_FAMILY_JOB_MANOR_LEVEL,
    FAMILY_JOBS,
    EXPEDITION_MODES,
    COURT_WEEK_DAYS,
    COURT_WEEKLY_LOG_LIMIT,
    courtWeekOf,
    hasCourtWeekActivityOf,
    courtWeekReportTextOf,
    courtWeekOtherTextOf,
    // B17-a（2026-11-10）：受孕率不再显示百分比，改「预计间隔」
    pregnancyIntervalTextOf,
    pregnancyChanceOf,
    wifeFertilityWindowOf,
    wifeHasRoomOf,
    remainingDays,
    TUNING
  } from '../plugins/innerCourt'
  import { MODES } from '../plugins/idleMode'
  import { STATUS_META, OFFSPRING_GENDER_META } from '../plugins/innerCourtData'
  import { traitSetSummaryTextOf } from '../plugins/traitRoll'
  import { ELEMENTS } from '../plugins/wuxing'
  import { formatAmount } from '../plugins/currency'
  // 2026-10-22 P28.5：两套列定义搬到独立文件（P27 #3「列定义抽文件」）
  import { createExpeditionColumns, createOffspringColumns } from './offspringColumns'
  // 2026-10-23 P28.6：家族树 v2（纵向缩进树 + 导出）
  import FamilyTree from '../components/FamilyTree.vue'
  // 2026-10-25 P41 #4：子嗣详情卡（子嗣页 / 秘境整备 / 家族树 / 历练流水共用）
  import OffspringDetail from '../components/OffspringDetail.vue'
  import { buildFamilyTree } from '../plugins/familyTree'
  // 2026-10-23 P36 第 3 步：子嗣装备（攻 / 防两槽；同参、灵兽留未开放占位）
  import {
    OFFSPRING_EQUIP_SLOTS,
    OFFSPRING_EQUIP_SLOT_NAME,
    OFFSPRING_LOCKED_SLOTS,
    equipmentSlotOfItem,
    canOffspringEquip,
    offspringEquipmentOf,
    offspringPanelOf,
    offspringMaxTierOf,
    offspringEquippedCountOf
  } from '../plugins/offspringEquipment'
  import { compareEquipmentByTierPower } from '../plugins/autoEquip'

  const playerStore = usePlayerStore()
  const message = useMessage()

  /**
   * 2026-11-19 零散 #7b：「内宅 / 子嗣 / 家族树」已提升到导航第二行，
   * 页内 tab 条隐藏（见模板 `.tab-host` 的样式）。状态存在 `uiStore`，
   * 导航与页面读写同一份，切走再回来仍停在原页签。
   */
  const uiStore = useUiStore()
  const tab = computed({
    get: () => uiStore.subTab.innercourt,
    set: value => uiStore.setSubTab('innercourt', value)
  })
  /**
   * 内宅初入（2026-11-22 S2-3，归「模块解锁」第 3 档）：
   * **首次进内宅弹一次、可关、不暂停时钟**。
   * 必须等 `sessionHydrated` 为真 —— 否则读档前默认的 `introShown: false`
   * 会让老玩家也弹一次（老档的 true 是在读档归一化里写的）。
   */
  const introOpen = ref(false)
  const wifeCount = computed(() => (playerStore.innerCourt?.wives || []).length)
  watch(
    () => [playerStore.sessionHydrated, playerStore.innerCourt?.introShown],
    ([hydrated, shown]) => {
      if (!hydrated || shown) return
      playerStore.markInnerCourtIntroShown()
      introOpen.value = true
    },
    { immediate: true }
  )

  // ---------- P36 第 3 步：子嗣装备（攻 / 防两槽）----------
  // ⚠ 只存 id、按 id 回 store 里取子嗣：`offspringRows` 每 tick 都会重新 map 出新对象，
  //   存行对象会在时钟走动后读到一份过期快照（穿脱后弹窗不刷新）。
  const equipChildId = ref(null)
  const equipSlot = ref('weapon')
  const equipChild = computed(
    () => (playerStore.offspring?.list || []).find(c => c.id === equipChildId.value) || null
  )
  const openEquipment = row => {
    equipChildId.value = row.id
    equipSlot.value = 'weapon'
  }

  // ---------- P41 #4：子嗣详情卡（各页共用同一张，见 components/OffspringDetail.vue） ----------
  /** 同样只存 id：`offspringRows` 每 tick 重新 map，存行对象会读到过期快照 */
  const detailChildId = ref(null)
  const openDetail = rowOrId => {
    const id = typeof rowOrId === 'string' ? rowOrId : rowOrId?.id
    if (id) detailChildId.value = id
  }
  const closeDetail = () => {
    detailChildId.value = null
  }
  /** 详情卡里的「换装备」：先关详情再开装备弹窗，避免两层弹窗叠在一起 */
  const openEquipmentFromDetail = id => {
    closeDetail()
    openEquipment({ id })
  }
  const closeEquipment = () => {
    equipChildId.value = null
  }
  const equipView = computed(() => {
    const child = equipChild.value
    if (!child) return null
    return {
      equipment: offspringEquipmentOf(child),
      panel: offspringPanelOf(child),
      maxTier: offspringMaxTierOf(child),
      /** 凡人子嗣（无灵根）穿不了灵器，只认不入品的凡俗物品（P51 #5） */
      mortal: !child.hasRoot,
      dead: child.status === 'fallen' || child.status === 'passed_away'
    }
  })
  const equipCandidates = computed(() => {
    const child = equipChild.value
    // 陨落 / 已故只能卸：store 侧也会拦，这里先不列出来，少一次白点
    if (!child || child.status === 'fallen' || child.status === 'passed_away') return []
    return (playerStore.items || [])
      .filter(
        item => equipmentSlotOfItem(item) === equipSlot.value && canOffspringEquip(child, item).ok
      )
      .sort(compareEquipmentByTierPower)
  })
  const equipItemName = item => item?.displayName || item?.name || ''
  /** P59-2：子嗣装备槽也直接列词条名（数值点「详细」看） */
  const equipItemTraits = item =>
    (item?.traits || []).map(trait => trait.word || trait.name || '词条').join(' · ')
  /** 子嗣只认四条战斗属性（攻/防/生命/速），词条里的几率类面板对子嗣无效 */
  const equipItemStats = item => {
    const stats = item?.stats || {}
    const parts = []
    if (stats.attack) parts.push(`攻 +${Math.round(stats.attack)}`)
    if (stats.defense) parts.push(`防 +${Math.round(stats.defense)}`)
    if (stats.health) parts.push(`生命 +${Math.round(stats.health)}`)
    if (stats.speed) parts.push(`速 +${Math.round(stats.speed)}`)
    return parts.join(' · ') || '无战斗面板'
  }
  const onEquipItem = item => {
    const result = playerStore.equipOffspringItem(equipChild.value?.id, item.id)
    if (result.ok) message.success(`已穿上 ${equipItemName(item)}`)
    else message.warning(result.message)
  }
  const onUnequipSlot = slot => {
    const result = playerStore.unequipOffspringItem(equipChild.value?.id, slot)
    if (result.ok) message.success(`已卸下 ${equipItemName(result.item)}`)
    else message.warning(result.message)
  }

  const STATUS = STATUS_META
  const genderOf = c => OFFSPRING_GENDER_META[c.gender] || OFFSPRING_GENDER_META.male
  /** 词条列表卡一行：新制（traitSet）只报一级 + 条数（二级点名字在详情里展开）；老档按旧 traits */
  const traitBriefTextOf = c => {
    if (c?.traitSet) return traitSetSummaryTextOf(c.traitSet)
    return (c?.traits || []).map(t => `${t.name}（${traitEffectLabelOf(t)}）`).join('、') || '无'
  }
  const hasAnyTraitOf = c => !!(c?.traitSet || (c?.traits || []).length)

  // 晚间由 dayLoop 在 18:00 下班后接管；`TUNING.night.eveningHour` 只给旧自动模式的守卫用
  // 2026-12-02：手动留宿已删除，晚间只按自动规则挑人（老档 nightMode 不再参与判定）
  const autoRule = computed(() => playerStore.innerCourt.autoRule || 'relation')
  const ruleOptions = [
    { label: '优先高好感', value: 'relation' },
    { label: '优先高位阶', value: 'rank' },
    { label: '平均分配', value: 'robin' }
  ]
  const autoRuleLabel = computed(
    () => ruleOptions.find(option => option.value === autoRule.value)?.label || '优先高好感'
  )

  /**
   * 名单固定按「待孕 → 已孕 → 休养」分组，组内再按位阶、好感降序。
   * 待孕的排最前，一屏之内先看到能动的；顺序稳定（好感本批不变），不会边看边跳。
   */
  const STATUS_ORDER = { idle: 0, period: 1, pregnant: 2, recovering: 3, passed_away: 4 }

  /**
   * 名单行模型（零散 #3，2026-11-19）—— **一次算齐整行**，模板不再逐格调函数。
   *
   * 为什么要这样：72 位侍妾 × 每行 5 个派生值 × 时钟每秒 tick ⇒ 滚动 / 拖名单掉帧
   * （名单本身没有拖动实现，卡的是整页重渲染）。做两层减速：
   *   ① 派生值全收进一个 computed，按整行缓存；
   *   ② `uiNow` 按**现实 3 秒**节流 —— 年龄 / 剩余天 / 预计间隔本来就是天粒度，
   *      金丹 168× 下也最多 3 秒重算一次，不会每 tick 翻 72 行。
   * ⚠ 不要在这里读 `autoPlan`：它每 tick 变，会把整份行模型带成每 tick 重建；
   *   「今晚轮到谁」走 `autoPlanSet`，只作 v-memo 的依赖。
   * ⚠ 这也是「看起来卡住」的预期行为：剩余天数最多滞后 3 现实秒（金丹约 5 游戏天），
   *   数值口径不变，只是 UI 降频。
   */
  const UI_THROTTLE_MS = 3000
  const uiNow = ref(Number(playerStore.clockGameTime) || 0)
  let uiTimer = null

  // 内宅只显示在世妻妾；已故的留在 wives 数组里，家族树单独展示
  const wifeRows = computed(() => {
    const now = Number(uiNow.value) || 0
    return [...playerStore.livingWives]
      .sort(
        (a, b) =>
          (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
          (b.rank || 0) - (a.rank || 0) ||
          (b.affinity || 0) - (a.affinity || 0)
      )
      .map(w => {
        // 仙龄 + 阶段：少女 / 妇人 / 老妇（女修 P9+ 的阶段阈值按寿元等比缩放）
        const age = wifeAgeYearsOf(w, now)
        const life = wifeLifespanOf(w)
        const window = wifeFertilityWindowOf(w)
        const idle = w.status === 'idle'
        const pastFertility = !wifeHasRoomOf(w, now)
        // 2026-12-02 颐养：过育龄且空闲的侍妾不再接客、不占内宅名额，但月饷照发到寿终
        const retired = idle && pastFertility
        const stage = age == null ? null : wifeLifeStageOf(age, life)
        // 受孕概率由公式算出（2026-11-12 起只看位阶 + 育龄系数）
        // 词条新制 M4 第 10 批 C：与 store `wifePregnancyChance` 同口径（桂冈 u_fertility）
        const chance =
          idle && !pastFertility
            ? pregnancyChanceOf({
                rank: w.rank,
                ageYears: age,
                fertilityBonus: playerStore.gangTraitBonusOf?.('u_fertility') || 0
              })
            : 0
        // 剩余天：孕 / 休养共用 statusEndTime
        const remain = idle ? null : remainingDays(w.statusEndTime, now)
        // 年龄的第二行：剩余育龄 / 休养剩余（零散 #3 用户要求）
        let ageSub = ''
        if (w.status === 'pregnant') ageSub = `孕期剩 ${Math.round(remain)} 天`
        else if (w.status === 'recovering') ageSub = `休养剩 ${Math.round(remain)} 天`
        else if (pastFertility) ageSub = '已过育龄'
        else if (age != null) ageSub = `育龄剩 ${Math.max(0, Math.ceil(window.end - age))} 岁`
        return {
          id: w.id,
          name: w.name,
          rankName: rankName(w.rank),
          statusLabel: retired ? '颐养' : (STATUS[w.status] || STATUS.idle).label,
          statusType: retired ? 'default' : (STATUS[w.status] || STATUS.idle).type,
          affinity: w.affinity,
          busy: !idle,
          // B1 寿元预告（90%，第 1 档红点）—— 与 `settleOffspringLifespan` 同一比例
          lifespanWarn: age != null && age >= life * (TUNING.lifecycle.lifespanWarnRatio || 0.9),
          // B6 欠俸（第 1 档红点）：补钱后下月月结自动恢复
          stipendOwed: (Number(w.stipendOwedMonths) || 0) > 0,
          ageText: age == null ? '—' : `${Math.floor(age)}岁·${stage?.name || ''}`,
          ageSub,
          chanceDim: !idle || pastFertility,
          chanceText: idle ? (pastFertility ? '已过育龄' : pregnancyIntervalTextOf(chance)) : '—',
          remainText: idle ? '—' : `${Math.round(remain)} 天`
        }
      })
  })

  /** 「今晚会轮到谁」——只做 v-memo 依赖，别塞进 wifeRows（它每 tick 都会变） */
  const autoPlanSet = computed(() => new Set(autoPlan.value))

  // ---------- 家族树（v2：纵向缩进树，2026-10-23） ----------
  /**
   * 树由纯函数组装（`plugins/familyTree.js`），本页只管传数据。
   * 侍妾传**全量**（含已故）—— 寿终节点要保留，子嗣分支不能因她死亡而断（§15.6.1）。
   * 旧 v1 的「妻妾卡片 + 按代折叠」已删：妻妾与人数都并进树里了。
   */
  const familyTree = computed(() =>
    buildFamilyTree({
      playerName: '桂冈',
      playerRealm: playerStore.realmDisplayName,
      wives: playerStore.wives,
      offspring: playerStore.offspring?.list || [],
      // 批次 21 第 4 节 4-2：人口层 → 支脉 × 代聚合节点（未启用时 version 0 / 空 cohorts，不生成节点）
      population: playerStore.offspring?.population || null
    })
  )

  const summary = computed(() => playerStore.courtSummary)
  // 批次 21 第 4 节 4-3：人口层名册汇总行（未启用返回 null，不渲染汇总行）
  const populationSummary = computed(() => playerStore.populationLayerSummary)
  // B14-c #6：修炼位（50 + 木屋等级 × 25）。木屋等级从封地读，未建 = 0。
  const slotView = computed(() => playerStore.offspringCultivationSlotView)
  // B14-c #7：传功阁汇总（已收录 / 已学 / 平均 b−1）
  const libraryView = computed(() => playerStore.libraryView)
  const woodcutterLevel = computed(
    () => Number(playerStore.estateSafe?.buildings?.woodcutter) || 0
  )
  const bonusPct = computed(() => (summary.value.bonus * 100).toFixed(1))
  // P28.5：统计条补「可出战」= 有灵根 + 练气二层（与秘境出战同一口径）
  const fightReadyCount = computed(() => playerStore.fightReadyOffspring.length)
  const rawBonusPct = computed(() => (summary.value.rawBonus * 100).toFixed(1))
  const bonusCapPct = computed(() => (summary.value.bonusCap * 100).toFixed(0))
  // 存储按时间正序追加；展示时倒过来，**最新的在最上面**（用户要求）
  const log = computed(() => [...(playerStore.innerCourt.interactionLog || [])].reverse())
  const autoPlan = computed(() => playerStore.autoNightPlan)

  // ---------- 内宅周报（2026-11-08；金丹表格 2026-11-22 待办 #2）----------
  // 筑基后 24×/168× 下逐条流水读不过来，UI 改显示按游戏周汇总的周报；
  // 练气期 1:1 仍然显示实时流水。金丹段再进一步改表格（见 weeklyColumns）。
  const isAscended = computed(() => playerStore.isAscendedRealm)
  /** 金丹段（168×）：一周只有 4 现实秒，一行长文案读不过来 ⇒ 表格 */
  const isCoreRealm = computed(() => playerStore.realmTier === 'core')
  const courtWeekly = computed(
    () => playerStore.innerCourt.weekly || { version: 2, buckets: {}, seen: {} }
  )
  /** 当前游戏周（1 起）—— 周报按事件时刻分桶，当前周的桶可能还不存在。
   *  读 `uiNow`（3 秒节流）：周号本来就是周粒度，没必要跟 tick 每秒重算整张周报。 */
  const currentCourtWeek = computed(() => courtWeekOf(uiNow.value))
  /** 本周进行中 + 最近的非空周（按周号倒序）。
   *  `stats` 原样带给金丹表格；卡片式周报只用 `text`。 */
  const weeklyRows = computed(() => {
    const buckets = courtWeekly.value.buckets || {}
    const currentKey = String(currentCourtWeek.value)
    const currentStats = buckets[currentKey] || {}
    const rows = [
      {
        key: `cur-${currentKey}`,
        week: Number(currentKey),
        current: true,
        stats: currentStats,
        text: courtWeekReportTextOf(currentStats)
      }
    ]
    const past = Object.keys(buckets)
      .map(Number)
      .filter(key => String(key) !== currentKey && hasCourtWeekActivityOf(buckets[String(key)]))
      .sort((a, b) => b - a)
      .slice(0, COURT_WEEKLY_LOG_LIMIT)
    for (const key of past) {
      const stats = buckets[String(key)] || {}
      rows.push({
        key: `w-${key}`,
        week: key,
        current: false,
        stats,
        text: courtWeekReportTextOf(stats)
      })
    }
    return rows
  })
  /** 金丹表格分页：一周 4 现实秒，8 行 ≈ 32 秒，翻页看更早的周 */
  const weeklyPagination = { pageSize: 8, size: 'small' }
  /**
   * 金丹表格列（2026-11-22 待办 #2）。
   * 留宿 / 有喜 / 诞下 单独成列；洗命 / 成婚 / 添孙 / 寿终 / 突破收进「事件摘要」。
   * 0 显示「—」，与卡片式「0 项省略」同一口径（文案真源仍是 courtWeek*TextOf）。
   */
  const weeklyColumns = [
    {
      title: '周',
      key: 'week',
      width: 100,
      render: row => `第 ${row.week} 周${row.current ? '（进行中）' : ''}`
    },
    {
      title: '留宿',
      key: 'interact',
      width: 130,
      render: row => {
        const times = Number(row.stats?.interact) || 0
        if (!times) return '—'
        const people = Number(row.stats?.interactPeople) || 0
        return people ? `${people} 人（${times} 人次）` : `${times} 人次`
      }
    },
    {
      title: '有喜',
      key: 'pregnancies',
      width: 56,
      align: 'right',
      render: row => Number(row.stats?.pregnancies) || '—'
    },
    {
      title: '诞下',
      key: 'births',
      width: 124,
      render: row => {
        const births = Number(row.stats?.births) || 0
        if (!births) return '—'
        const rooted = Number(row.stats?.rootedBirths) || 0
        return rooted ? `${births} 人（有灵根 ${rooted}）` : `${births} 人`
      }
    },
    {
      title: '事件摘要',
      key: 'other',
      render: row => courtWeekOtherTextOf(row.stats || {})
    }
  ]
  /** 桂冈不在镇守（探索 / 秘境 / 养伤）—— 晚间互动不结算，页面必须说清楚 */
  const outOfGarrison = computed(
    () => playerStore.idleMode !== MODES.GARRISON || playerStore.isInjured
  )
  /** 时钟状态（running / paused / paused_event）—— 暂停时任何日推进都不会发生 */
  const clockPaused = computed(() => {
    const state = playerStore.gameClockState?.state
    return state && state !== 'running' ? state : null
  })
  /** 日循环上次抛错的内容（clock.js 兜住后写进 dayLoop.lastError） */
  const dayLoopError = computed(() => playerStore.dayLoop?.lastError || '')
  /** 右上角状态标签：高倍率下不再显示「今夜」这种按天的状态 */
  const nightTag = computed(() => {
    // 日循环报错是最高优先级 —— 它一挂，晚间互动和日结都不会推进
    if (dayLoopError.value) {
      return { type: 'error', text: `日循环报错：${dayLoopError.value}` }
    }
    // 时钟停了，谈「今晚留没留宿」没有意义 —— 先把这个说出来
    if (clockPaused.value) {
      return {
        type: 'warning',
        text:
          clockPaused.value === 'paused_event'
            ? '时间暂停中：有事件弹窗没处理（诞生/丹论/秘境/离线报告）'
            : '时间暂停中：已手动暂停（点顶栏小标签继续）'
      }
    }
    if (outOfGarrison.value) {
      return {
        type: 'warning',
        text:
          playerStore.idleMode === MODES.GARRISON
            ? '养伤中，晚间互动暂停'
            : `你在外（${playerStore.idleModeLabel}），${isCoreRealm.value ? '本周' : '今夜'}不留宿。`
      }
    }
    // 2026-12-23（B17-b W4）：金丹周引擎不跑体力 / 精力，留宿每周 3 次全员自动结算
    if (isCoreRealm.value) {
      const s = summary.value
      if (!s.total) {
        return { type: 'warning', text: '内宅已无侍妾。去郑家宝阁纳一位。' }
      }
      if (!s.idle) {
        return {
          type: 'warning',
          text: s.idleAll ? '可留宿的都过了育龄。纳新妾才能继续。' : '侍妾都在孕中或休养，本周无人可留宿。'
        }
      }
      return { type: 'default', text: '每周自动留宿 3 次（全员）' }
    }
    // 2026-11-08：先查「到底有没有人能留宿」，否则「自动留宿中 · 0 人」像坏了
    const s = summary.value
    if (!s.total) {
      return { type: 'warning', text: '内宅已无侍妾。去郑家宝阁纳一位。' }
    }
    if (!s.idle) {
      if (!s.idleAll) {
        return {
          type: 'warning',
          text: '侍妾都在孕中或休养，今夜无人可互动。'
        }
      }
      return {
        type: 'warning',
        text: '可留宿的都过了育龄。纳新妾才能继续。'
      }
    }
    // 2026-12-02 起无保底：体力 < 20/位 就是「一位都挑不出来」
    const eveningNeed = TUNING.energy.perInteraction
    if (playerStore.energy < eveningNeed) {
      return {
        type: 'warning',
        text: `体力不足（${Math.floor(playerStore.energy)}/${eveningNeed}），今晚不互动`
      }
    }
    // 有空闲也有名额，但自动挑人一个都不挑 → 只可能是都过了生育年龄
    if (!playerStore.autoNightPlan.length) {
      return {
        type: 'warning',
        text: '可留宿的都过了育龄。纳新妾才能继续。'
      }
    }
    if (isAscended.value) {
      const bucket = courtWeekly.value?.buckets?.[String(currentCourtWeek.value)]
      const n = Number(bucket?.interactPeople) || 0
      // 2026-11-08 用户拍板：只留「本周 N 人」—— 高倍率下「昨夜」只是噪声
      return { type: 'default', text: `自动留宿中 · 本周 ${n} 人` }
    }
    return {
      type: playerStore.canInteractToday ? 'success' : 'default',
      text: playerStore.canInteractToday ? '今夜未留宿' : '今夜已留宿'
    }
  })

  /** 名单右上角的一句话提示。今夜已过时不能再显示「今晚约 0 人」——那会被读成「挑不出人」 */
  const listHint = computed(() => {
    if (isCoreRealm.value) return '每周全员留宿 3 次'
    if (!playerStore.canInteractToday) return '今夜已留宿'
    return `今晚约 ${autoPlan.value.length} 人`
  })

  const energyPct = computed(() =>
    playerStore.energyMax ? Math.round((playerStore.energy / playerStore.energyMax) * 100) : 0
  )
  // 低于「一位互动」的体力才提示（无保底后没有 30 点预留线）
  const energyColor = computed(() =>
    playerStore.energy < TUNING.energy.perInteraction ? '#f0a020' : '#18a058'
  )

  // 受孕概率 / 育龄判定已收进 wifeRows 行模型（零散 #3），模板不再逐行调函数。

  // ---------- 流水自动滚动 ----------
  // 用原生 div 而不是 n-scrollbar：只要一行 `scrollTop = scrollHeight`，
  // 不必去猜组件实例把容器暴露在哪个字段上。
  const logBox = ref(null)
  watch(
    // 筑基后 UI 不渲染流水了 —— 不读 log，省掉一次每次 push 都要跑的 computed。
    // 周报按周追加，不需要逐条自动滚动（只在周切换时回顶一次即可）。
    () => (isAscended.value ? weeklyRows.value.length : log.value.length),
    async () => {
      await nextTick()
      // 最新在上：新记录出现时回到顶部，而不是滚到底
      if (logBox.value) logBox.value.scrollTop = 0
    }
  )

  // ---------- 子嗣页签 ----------
  const filter = ref('all')
  /**
   * B15-b #1：死者（陨落 + 寿终）默认不显示，免得名册被几十条「寿终正寝」淹没。
   * 「已故」筛选项是显式选择，不受这个开关影响。
   */
  const showDead = ref(false)
  const filterOptions = [
    { label: '全部', value: 'all' },
    { label: '有灵根', value: 'rooted' },
    // 2026-12-24：单灵根修炼系数最高（1.0 vs 双 0.68 / 五 0.04），配装优先对象
    { label: '单灵根', value: 'single_root' },
    { label: '无灵根', value: 'rootless' },
    // 词条 v2 · M3（2026-12-23）：在世 + 带新制词条包 + 未被夺过（每子嗣限 1 次）
    { label: '可夺词条', value: 'robbable' },
    { label: '已故', value: 'dead' }
  ]
  const page = ref(1)
  const pageSize = ref(12)

  /** 死人 = 战死（fallen）+ 寿终（passed_away）；判定与家族树同口径 */
  const isDeadChild = c => c.status === 'fallen' || c.status === 'passed_away'
  /** 窄屏卡片的状态文案：陨落 / 已故 / 存活（原来只认 fallen，寿终的会显示成「存活」） */
  const childStatusText = c =>
    c.status === 'fallen' ? '陨落' : c.status === 'passed_away' ? '已故' : '存活'
  const deadCount = computed(() => (playerStore.offspringRows || []).filter(isDeadChild).length)

  const filteredRows = computed(() => {
    const rows = playerStore.offspringRows
    // 「已故」页签 = 只看死者；其余页签按开关决定要不要把死者算进来
    let out =
      filter.value === 'dead'
        ? rows.filter(isDeadChild)
        : showDead.value
          ? rows
          : rows.filter(c => !isDeadChild(c))
    if (filter.value === 'rooted') out = out.filter(c => c.hasRoot)
    else if (filter.value === 'single_root') out = out.filter(c => c.hasRoot && Number(c.rootCount) === 1)
    else if (filter.value === 'rootless') out = out.filter(c => !c.hasRoot)
    else if (filter.value === 'robbable') out = out.filter(c => c.robbable)
    // 默认按出生时间倒序（最新在上）；表格列的 sorter 会覆盖这个初始顺序
    return [...out].sort((a, b) => (b.birthTime || 0) - (a.birthTime || 0))
  })
  const pageRows = computed(() =>
    filteredRows.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value)
  )
  watch(
    [filter, showDead, pageSize, () => playerStore.offspring.list.length],
    () => (page.value = 1)
  )

  const onPageChange = p => (page.value = p)
  const onPageSizeChange = size => {
    pageSize.value = size
    page.value = 1
  }
  const tablePagination = computed(() => ({
    page: page.value,
    pageSize: pageSize.value,
    pageSizes: [12, 24, 50],
    showSizePicker: true
  }))

  const elementNames = roots => (roots || []).map(e => ELEMENTS[e] || e).join('/')
  const nowGameSeconds = computed(() => playerStore.clockGameTime)
  /** P14：阶段 · 仙龄 · 进度（例：少年 · 9 岁 · 135/180 天）。仙凡双轨，别再按 365 天/年算 */
  const growthText = c => formatOffspringGrowth(c, nowGameSeconds.value)
  /**
   * 名册「阶段 / 仙龄」列只显示 `启蒙 · 9 岁`（2026-12-02）：
   * 宽表里再塞 `3476/3650 天` 会把列撑到换行；2026-12-02 起宽表与窄屏卡片
   * 都只显示阶段 + 仙龄（阶段内天数不再展示）。
   */
  const growthShortText = c => {
    const g = offspringGrowthOf(c, nowGameSeconds.value)
    return `${g.stageName} · ${g.ageYears} 岁`
  }
  const stageOf = c => offspringGrowthOf(c, nowGameSeconds.value)
  /** 女儿到青年外嫁（设计 §7.4；第一版不建模她的配偶与子女） */
  const isMarriedOut = c =>
    c.gender === 'female' &&
    c.status !== 'fallen' &&
    stageAtLeast(stageOf(c), TUNING.growth.marryStage)

  // ---------- 子嗣修炼 / 家族工作（2026-10-20）----------
  const familySummary = computed(() => playerStore.familyWorkSummary)
  /** 自动排班开放条件（2026-12-22 #34）：乡侯府 Lv.3 */
  const autoFamilyJobManorLevel = AUTO_FAMILY_JOB_MANOR_LEVEL
  const autoFamilyJobUnlocked = computed(() => playerStore.autoFamilyJobUnlocked)
  /** 可上工却没排岗的无灵根子嗣数（2026-11-22 S2 · 引导触点 6；未开放阶段导航红点同口径） */
  const pendingJobs = computed(() => playerStore.pendingJobHintCount)
  const jobOptions = FAMILY_JOBS.map(job => ({ label: job.name, value: job.id }))
  const workable = c => canDoFamilyJobOf(c, nowGameSeconds.value)
  /** 不能上岗时显示原因 —— 统一写「未启蒙」会把「才 6 岁」也混进去 */
  const workBlockedText = c => {
    const growth = stageOf(c)
    const min = TUNING.familyJobs.minAgeYears
    if (growth && growth.ageYears < min) return `未满 ${min} 岁`
    if (c.gender === 'female' && stageAtLeast(growth, TUNING.growth.marryStage)) return '已外嫁'
    return '未启蒙'
  }

  // ---------- 子嗣历练（《探索系统》§七，2026-10-20）----------
  const expSummary = computed(() => playerStore.offspringExpeditionSummary)
  const expReport = computed(() => expSummary.value.report)
  const expeditionOptions = EXPEDITION_MODES.map(mode => ({ label: mode.name, value: mode.id }))
  const onSetExpeditionMode = (id, mode) => {
    const result = playerStore.setOffspringExpeditionMode(id, mode)
    if (!result.ok) message.warning(result.message)
  }
  // 列定义在 views/offspringColumns.js（2026-10-22 P28.5 抽出）
  const expeditionColumns = createExpeditionColumns({ onOpenDetail: openDetail })

  /** 境界列：有灵根显示「练气N层 · 进度%」，无灵根显示「凡人」 */
  const realmText = c => {
    if (!c.hasRoot) return '凡人'
    const level = Number(c.realmLevel) || 0
    if (level <= 0) return '未启灵'
    const name = offspringRealmNameOf(level)
    if (level >= TUNING.offspringCultivation.maxLevel) return `${name} · 圆满`
    // E（2026-12-26）：已故归档骨架不再保留当前层修为进度，只显示境界名
    if (c.cultivation === undefined) return name
    const need = offspringLevelCostOf(level)
    const pct = Math.max(Math.min((Number(c.cultivation) || 0) / need, 1) * 100, 0)
    return `${name} · ${pct.toFixed(0)}%`
  }
  const cultivationTip = c => {
    if (!c.hasRoot || (Number(c.realmLevel) || 0) <= 0) return ''
    if ((Number(c.realmLevel) || 0) >= TUNING.offspringCultivation.maxLevel) {
      return `已至${offspringRealmNameOf(TUNING.offspringCultivation.maxLevel)}`
    }
    // B7：日增按「家族配给同参」现算，与每日结算同一口径
    const fit = offspringCompanionFitOf(c, playerStore.fateSupplyIds)
    // B14-c #7：传功阁等级要一起传，否则提示里的日增会漏掉功法 `b`（k 已在 TUNING 里）
    const gain = offspringCultivationGainOf(c, undefined, fit, playerStore.libraryLevel)
    const artText = c.libraryArtName
      ? `（含《${c.libraryArtName}》+${c.libraryArtBonusPct.toFixed(1)}%）`
      : ''
    return `日增 ${Math.round(gain)} 修为${artText}；升级需 ${offspringLevelCostOf(
      c.realmLevel
    ).toFixed(0)}`
  }

  const onAssignJob = (id, jobId) => {
    const result = playerStore.assignOffspringJob(id, jobId)
    if (!result.ok) message.warning(result.message)
  }
  const autoAssignJobs = () => {
    const result = playerStore.autoAssignFamilyJobs()
    if (result.count) message.success(`已安排 ${result.count} 人当值`)
    else message.info(result.message)
  }
  const clearJobs = () => {
    const result = playerStore.clearAllFamilyJobs()
    if (result.count) message.success(`已撤下 ${result.count} 人的岗位`)
  }

  /**
   * 宽屏密集表格的列定义，在 views/offspringColumns.js（2026-10-22 P28.5 抽出）。
   * 渲染函数直接读 growthShortText，时钟走动时阶段/仙龄会跟着更新 —— 传的是闭包本身。
   */
  const offspringColumns = createOffspringColumns({
    genderOf,
    growthText,
    growthShortText,
    realmText,
    cultivationTip,
    expeditionOptions,
    onSetExpeditionMode,
    workable,
    workBlockedText,
    jobOptions,
    onAssignJob,
    isMarriedOut,
    elementNames,
    onOpenEquipment: openEquipment,
    onOpenDetail: openDetail
  })

  // 窄屏退回卡片（<720px）。只监听 matchMedia，不挂任何计时器。
  const isNarrow = ref(false)
  let narrowMq = null
  const onNarrowChange = e => {
    isNarrow.value = e.matches
  }
  onMounted(() => {
    // 名单降频时钟（零散 #3）：按现实 3 秒取一次游戏时间，别跟着 1 秒 tick 重算 72 行
    uiTimer = setInterval(() => {
      uiNow.value = Number(playerStore.clockGameTime) || 0
    }, UI_THROTTLE_MS)
    if (typeof window === 'undefined' || !window.matchMedia) return
    narrowMq = window.matchMedia('(max-width: 720px)')
    isNarrow.value = narrowMq.matches
    narrowMq.addEventListener?.('change', onNarrowChange)
  })
  onBeforeUnmount(() => {
    if (uiTimer) clearInterval(uiTimer)
    uiTimer = null
    narrowMq?.removeEventListener?.('change', onNarrowChange)
  })
</script>

<style scoped>
  /* 2026-11-19 零散 #7b：页签已上移到导航第二行，页内这条只剩切面板的作用，藏掉。
     ⚠ 别把 `n-tabs` 整个换掉 —— 三个 pane 的内容与 v-if 都挂在它下面。 */
  .tab-host :deep(.n-tabs-nav) {
    display: none;
  }

  /* 分区框 / 页签级堆叠容器已挪到 src/styles/ui.css（B5.5，2026-10-31）——
     原来这里那份是 V1.2 之前的样式（--n-text-color 的 color-mix + #2080f0 蓝条），
     留在 scoped 里会盖掉全局的 V1.2 版本（scoped 多一个属性选择器）。 */

  /* 2026-11-22 S2：子嗣概况顶部常驻提示 + 待安排气泡 */
  .offspring-hint {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 10px;
    margin-bottom: 10px;
    border-bottom: 1px solid var(--ui-line);
  }

  .intro-body p {
    margin: 0 0 10px;
    line-height: 1.8;
    font-size: 13px;
    color: var(--ui-ink);
  }

  .intro-tip {
    color: var(--ui-ink-sub);
  }

  /* P36 第 3 步：装备弹窗的四个槽位卡。点哪张，下面的选装列表就切到哪一槽 */
  .equip-slot {
    cursor: pointer;
  }
  .equip-slot.active {
    outline: 2px solid var(--ui-gold);
    outline-offset: -2px;
  }
  /* 同参 / 灵兽两槽还没开放：不响应点击，也不和可点区抢视觉 */
  .equip-slot.locked {
    cursor: default;
    opacity: 0.6;
  }

  /* 汇报区（P28.5）：宽屏两框并排、窄屏堆叠。
     align-items: start —— 家族工作框天然比历练框矮，别把两框拉成等高。
     ⚠ 轨道必须写成 minmax(0, 1fr)：默认的 1fr = minmax(auto, 1fr)，最小值是内容的
     min-content；历练框里那张 scroll-x=620 的明细表一展开就会把左列撑宽、把右列挤细。 */
  .report-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 16px;
    align-items: start;
  }
  .report-grid.is-narrow {
    grid-template-columns: minmax(0, 1fr);
  }
  .report-grid > * {
    min-width: 0;
  }
  /* App.vue 有一条全局 .n-card { margin-bottom: 16px }；放进网格后会把两框各撑高 16px */
  .report-grid > :deep(.n-card) {
    margin-bottom: 0;
  }

  /* 汇报区两个子块：不画外框（外框已由 .zone 提供），靠面板底色 + 标题下边线区分 */
  .report-box :deep(.n-card-header) {
    border-bottom: 1px solid color-mix(in srgb, var(--n-text-color) 12%, transparent);
    padding-bottom: 8px;
  }

  /* 各代存活标签行（替代 n-space，见模板注释） */
  .gen-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  /* 子嗣表格工具栏：左侧筛选、右侧人数汇总 */
  .table-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  /* 人口层汇总行（批次 21 第 4 节 4-3）：名单只列个体层，这一行顶替被折叠的孙辈起凡人 */
  .population-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: 4px;
    border: 1px dashed color-mix(in srgb, var(--n-text-color) 22%, transparent);
    background: color-mix(in srgb, var(--n-text-color) 4%, transparent);
  }

  /* 名单用 grid 对齐成表，比一人一张卡片紧凑得多 —— 36 人也一屏扫得完。
     2026-10-23：名单升为整行分区后不再用 1fr 撑满 —— 姓名列按内容定宽（3.5em~8em），
     多出来的宽度留在表格右侧，否则八列会被拉成一条稀稀拉拉的横线。 */
  .wife-head,
  .wife-row {
    display: grid;
    /* 第 3 列 = 仙龄 / 育龄两行 → 5.2em 放宽到 6.6em（零散 #3）；
       第 7 列 = 预计间隔（「约 8.7 年」/「已过育龄」），B17-a 从 3.6em 放宽到 5.2em */
    grid-template-columns: 26px minmax(3.5em, 8em) 6.6em 5.4em 4.6em 2.6em 5.2em 3.4em;
    justify-content: start;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }

  .wife-head {
    padding: 0 10px 4px;
    color: var(--n-text-color-3, #999);
    font-size: 12px;
    border-bottom: 1px solid var(--n-border-color);
  }

  .wife-list {
    max-height: 420px;
    overflow-y: auto;
  }

  .wife-row {
    padding: 5px 10px;
    border-bottom: 1px solid var(--n-border-color);
  }
  .wife-row:last-child {
    border-bottom: none;
  }
  .wife-row.is-busy {
    opacity: 0.55;
  }

  /* 姓名 + 两个红点共用一个网格格（红点不再单独占列，否则整行会错位） */
  .wife-name-cell {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }

  .wife-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  /* B1 寿元预告（第 1 档红点）：朱砂色，只是提示、不挡操作 */
  .lifespan-dot {
    font-size: 10px;
    line-height: 1;
    color: var(--ui-cinnabar);
  }

  /* B6 欠俸（第 1 档红点）：同一档位，换金色以示「欠钱」而不是「将死」 */
  .stipend-dot {
    font-size: 10px;
    line-height: 1;
    color: var(--ui-gold, var(--ui-cinnabar));
  }

  /* 仙龄列：**显式两行**（零散 #3，2026-11-19）——
     第一行「20岁·少女」，第二行「育龄剩 25 岁 / 休养剩 400 天 / 已过育龄」。
     原来的「不能换行」是防自动折行；这里是排版意图，两行都在 nowrap 里。 */
  .age-cell {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    line-height: 1.25;
    white-space: nowrap;
    font-size: 12px;
  }

  .age-sub {
    font-size: 11px;
    color: var(--ui-ink-fade);
  }

  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .dim {
    color: var(--n-text-color-3, #999);
  }

  /* 自动模式的「今晚轮到谁」标记 */
  .plan-dot {
    text-align: center;
    font-size: 10px;
    color: transparent;
  }
  .plan-dot.on {
    /* V1.2：蓝色已废弃，改用青玉（正向/进行中） */
    color: var(--ui-jade);
  }

  .court-log {
    max-height: 420px;
    overflow-y: auto;
    font-size: 12px;
    line-height: 1.7;
  }
  .log-line {
    display: flex;
    gap: 8px;
    padding: 1px 0;
    border-bottom: 1px dashed var(--n-border-color);
  }
  .log-line:last-child {
    border-bottom: none;
  }
  .log-day {
    flex: 0 0 4.6em;
    color: var(--n-text-color-3, #999);
  }
</style>
