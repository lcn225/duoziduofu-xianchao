<template>
  <n-layout>
    <n-layout-content>
      <div class="page-stack">
        <!-- P50 ②（2026-11-10）：老九倒计时常驻挂件（有在途订单才占位） -->
        <BrokerCountdown />
        <!-- 2026-12-05：建设页拆四段二级页签（概况 / 建设 / 经营 / 记录）。
             页签已上移到导航第二行（MainNav），页内这条只负责切面板，nav 藏掉。 -->
        <n-tabs v-model:value="tab" type="line" class="estate-tabs">
        <n-tab-pane name="overview" tab="概况">
        <!-- ============ 1. 封地概况 ============ -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">{{ view.name }} · 乡侯府 Lv.{{ view.manorLevel }}</span>
            <!-- 2026-11-19 排版重做：「新手引导已完成」不再常驻标题栏 ——
                 新手引导分区在目标达成后自己整块消失（下方 `v-if`），
                 这枚标签留着只会变成一个永远叉不掉的纪念章。 -->
            <n-tag v-if="view.patrolled" size="small" type="success">
              今日巡视 {{ view.patrolHours }} 小时 · 三进度 +{{ view.patrolBonusPct }}%
            </n-tag>
            <n-tag v-else size="small" :bordered="false">今日未巡视 · ×1</n-tag>
            <!-- 2026-11-22 S2-2：境界推荐进度（软限制，不是锁；不阻塞任何操作） -->
            <n-tag size="small" :bordered="false" :type="manorRecommendation.type">
              {{ manorRecommendation.text }}
            </n-tag>
          </div>
          <div class="zone-body">
            <!-- #48 乡侯府中枢条（纯 UI）：全封地的等级源头，可升 / 升级中 / 满级一眼可见 -->
            <div
              class="manor-banner"
              :class="{
                'manor-building': !!manorBuilding?.job,
                'manor-ready': !manorBuilding?.job && !!manorBuilding?.quote
              }"
            >
              <div class="manor-banner-main">
                <span class="manor-seal">中枢</span>
                <span class="manor-level">
                  乡侯府 Lv.{{ view.manorLevel }}
                  <template v-if="manorBuilding?.job"> → Lv.{{ manorBuilding.job.targetLevel }}</template>
                </span>
                <span v-if="manorBuilding?.job" class="hint">
                  升级中 · {{ Math.round(manorBuilding.job.progress) }}% · 工期 {{ manorBuilding.job.days }} 天
                </span>
                <span v-else-if="manorUpgradeSummary" class="hint">{{ manorUpgradeSummary }}</span>
                <span v-else class="hint">已达最高级，附属建筑等级上限全部开放</span>
              </div>
              <div class="manor-banner-acts">
                <template v-if="manorBuilding?.job">
                  <n-progress
                    type="line"
                    :percentage="Math.round(manorBuilding.job.progress)"
                    :height="6"
                    :show-indicator="false"
                    color="var(--ui-gold)"
                    rail-color="var(--ui-track)"
                  />
                </template>
                <template v-else-if="manorBuilding?.quote">
                  <n-button
                    size="small"
                    type="primary"
                    :disabled="!manorCanAfford"
                    @click="doUpgrade(manorBuilding)"
                  >
                    升级乡侯府 → Lv.{{ manorNextLevel }}
                  </n-button>
                  <span class="hint">
                    {{ formatStones(manorBuilding.quote.costStones) }} ·
                    {{ manorBuilding.quote.days }} 天 · 徭役 {{ manorBuilding.quote.labor }}
                  </span>
                  <span v-if="!manorCanAfford" class="hint warn">
                    灵石不足：开工后每天约需 {{ formatStones(manorUpgradePay) }} 一阶
                  </span>
                </template>
                <n-tag v-else size="small" :bordered="false" type="warning">已满级</n-tag>
              </div>
            </div>
            <div class="stat-row">
              <div class="stat">
                <span class="k">总人口</span>
                <span class="v">{{ Math.floor(view.population).toLocaleString() }}</span>
                <span class="sub">{{ Math.floor(view.villagers).toLocaleString() }} 村民 + {{ view.offspringCount }} 子嗣</span>
              </div>
              <div class="stat">
                <span class="k">徭役</span>
                <span class="v">{{ view.laborUsed }} / {{ view.laborTotal }}</span>
                <span class="sub">已派 / 总数 · 在建需求 {{ view.laborDemand }}</span>
              </div>
              <div class="stat">
                <span class="k">村民上限</span>
                <span class="v">{{ view.townCap.toLocaleString() }}</span>
                <span class="sub">乡侯府 Lv.{{ view.manorLevel }} · 年增 2.5%</span>
              </div>
              <div class="stat">
                <span class="k">繁荣</span>
                <span class="v">{{ view.prosperity }}</span>
              </div>
              <div class="stat">
                <span class="k">灵田产粮</span>
                <span class="v">{{ farmDaily }} / 天</span>
              </div>
              <div class="stat">
                <span class="k">灵石</span>
                <span class="v">{{ formatSpiritual(playerStore.currency.spiritual) }}</span>
              </div>
            </div>
            <span class="hint">
              村民上限由乡侯府等级卡，每年自然增长 2.5%；总人口 = 村民 + 活着的子嗣，徭役 = 总人口 × 25%。
            </span>
          </div>
        </section>

        <!-- ============ 2. 新手引导 ============
             2026-10-27：三步建完就**自动收起**（不再留一张永远挂着的清单）；
             收起后如果还有「下一目标」（征收要乡侯府 Lv.2）就换成一条新引导，
             目标达成后整块消失。
             2026-11-19 排版重做：整块提到概况下面 —— 新玩家最先要看到「下一步做什么」，
             不再压在建筑列表与流水之间。 -->
        <section v-if="!view.tutorialDone || nextObjective" class="zone">
          <div class="zone-head">
            <span class="zone-title">新手引导</span>
            <span v-if="!view.tutorialDone" class="hint">
              第 {{ view.tutorialStep + 1 }} / {{ tutorialSteps.length }} 步
            </span>
          </div>
          <div class="zone-body">
            <template v-if="!view.tutorialDone">
              <n-alert type="info" :show-icon="false">
                下一步：建造 <strong>{{ tutorialCurrent?.name }}</strong>
                <template v-if="tutorialCurrent"> —— {{ tutorialCurrent.effectText }}</template>
                。建完这一步会自动跳到下一步，三步建完本引导自动收起。
              </n-alert>
              <div v-for="(step, i) in tutorialSteps" :key="step.id" class="tutorial-row">
                <span class="tutorial-mark">{{ tutorialMark(i) }}</span>
                <span>{{ step.name }}</span>
                <span class="hint">{{ step.effectText }}</span>
              </div>
            </template>
            <template v-else>
              <n-alert type="success" :show-icon="false">
                建造三步已完成。下一目标：<strong>{{ nextObjective.title }}</strong> ——
                {{ nextObjective.desc }}
              </n-alert>
              <div class="tutorial-actions">
                <n-button
                  v-if="manorBuilding?.quote && !manorBuilding?.job"
                  size="small"
                  type="primary"
                  @click="doUpgrade(manorBuilding)"
                >
                  升级乡侯府（{{ formatStones(manorBuilding.quote.costStones) }} · {{ manorBuilding.quote.days }} 天）
                </n-button>
                <span v-else-if="manorBuilding?.job" class="hint">
                  乡侯府升级中 → Lv.{{ manorBuilding.job.targetLevel }} · {{ Math.round(manorBuilding.job.progress) }}%
                </span>
                <span v-else class="hint">乡侯府已满级</span>
              </div>
            </template>
            <span class="hint">
              乡侯府开局即有；建完灵田 → 鸦巢舍 → 亭卫，封地自动运转。
              鸦巢舍掌瞭望、亭卫司巡防，眼下只铺基建、静待情报与告急之制齐备，其效方显。
            </span>
          </div>
        </section>

        <!-- ============ 3. 药浴池（B4b《炼体药浴》§九） ============
             配置面全部放这里：存量 + 五系占比 + 一键投入 / 全部取出。
             灵材页只加锁图标、Day 页只显示药力条 —— 一个主界面里不摆第二套投入 UI。
             2026-11-19 排版重做：这是本页最高频的日常操作，从原来的第 8 个分区提到概况下面。 -->
        <section v-if="view.bathhouseUnlocked" class="zone">
          <div class="zone-head">
            <span class="zone-title">药浴池</span>
            <n-tag v-if="pool.built" size="small" type="success">Lv.{{ pool.level }}</n-tag>
            <n-tag v-else size="small" type="warning" :bordered="false">未建造</n-tag>
          </div>
          <div class="zone-body">
            <template v-if="pool.built">
              <div class="stat-row">
                <div class="stat">
                  <span class="k">池中存量</span>
                  <span class="v">{{ pool.stockCount }} / {{ pool.stockLimit }}</span>
                  <span class="sub">件 · 不占背包</span>
                </div>
                <div class="stat">
                  <span class="k">转换速率</span>
                  <span class="v">1 件/小时</span>
                  <span class="sub">24 件/天，不随等级变</span>
                </div>
                <div class="stat">
                  <span class="k">药力上限</span>
                  <span class="v">×{{ pool.capMultiplier }}</span>
                  <span class="sub">每系 {{ Math.round(pool.cap) }} · 下限 {{ Math.round(pool.floor) }}</span>
                </div>
                <div class="stat">
                  <span class="k">累计转换</span>
                  <span class="v">{{ pool.convertedTotal }}</span>
                  <span class="sub">件</span>
                </div>
              </div>

              <div class="pool-bars">
                <div v-for="el in BATH_ELEMENTS" :key="el" class="pool-bar">
                  <span class="pool-el">{{ BATH_ELEMENT_LABELS[el] }}</span>
                  <span class="pool-track">
                    <n-progress
                      type="line"
                      :percentage="pool.medicinePct[el]"
                      :height="6"
                      :show-indicator="false"
                      color="var(--ui-jade)"
                      rail-color="var(--ui-track)"
                    />
                  </span>
                  <span class="pool-num">{{ Math.round(pool.medicine[el]) }}/{{ Math.round(pool.cap) }}</span>
                </div>
              </div>

              <!-- #38 A 层余下：药浴池短板系就地诊断与补料路径（页内提醒、不加导航红点） -->
              <n-alert
                v-if="pool.shortage.shortages.length"
                type="warning"
                :bordered="false"
                size="small"
                class="pool-shortage"
              >
                <template #header>
                  药力停涨：{{ pool.shortage.summaryText }}
                </template>
                <div v-for="s in pool.shortage.shortages" :key="s.element">
                  {{ s.label }}系：池中 {{ s.poolStockCount }} 件、背包可投 {{ s.bagCount }} 件。
                </div>
                补料：背包有可投料时点「一键投入」（按五系缺口抓料）；池中无该系则去坊市「兑换」
                同阶同系三换二（按五系定向，非指定品类）、封地仓按阶按系取回灵植，
                或去对应五系偏置的探索图 / 秘境。
              </n-alert>

              <div class="tutorial-actions">
                <n-button size="small" type="primary" @click="doFillPool">一键投入</n-button>
                <n-button size="small" :disabled="!pool.stockCount" @click="doEmptyPool">
                  全部取出
                </n-button>
                <span class="hint">
                  按「五系缺口优先、同档先低阶低成色」抓料；装备中 / 品种锁 / 同参 / 出战灵宠自动跳过。
                </span>
              </div>
              <span class="hint">
                建池后浴桶关闭，炼体只从池中汲取药力；未转换的材料可随时取出退回背包，
                <strong>已转化的药力不可逆</strong>。某系到上限就停止转换该系，五系全满则整体停转。
              </span>
            </template>
            <template v-else>
              <n-alert type="info" :show-icon="false">
                乡侯府已到 Lv.{{ view.manorLevel }}，可以在下面的「建筑与进度」里建造药浴池
                <template v-if="bathQuote">（首建免费 · 工期 {{ bathQuote.days }} 天）</template>
                。建成后浴桶关闭，灵材全天候转换。
              </n-alert>
            </template>
          </div>
        </section>

        <!-- ============ 4. 封地仓库（中间产物，不占背包） ============
             2026-11-19 排版重做：紧跟在药浴池下面 —— 取回灵植就是给药浴池备料，
             两步操作挨着放。 -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">封地仓库</span>
            <span class="hint">
              每种上限 {{ view.storageCap }} ·
              {{ view.storageOverflow.enabled ? '溢出部分按 30% 自动卖出' : '溢出部分弃置（未建市集）' }}
            </span>
          </div>
          <div class="zone-body">
            <div class="stat-row">
              <div v-for="key in view.storageKeys" :key="key" class="stat">
                <span class="k">{{ STORAGE_LABELS[key] }}</span>
                <span class="v">{{ Math.floor(view.storage[key] || 0) }} / {{ view.storageCap }}</span>
              </div>
            </div>
            <div class="tutorial-actions">
              <n-button
                size="small"
                type="primary"
                :disabled="!Math.floor(view.storage.herb || 0)"
                @click="doWithdrawHerb()"
              >
                取回灵植 ×{{ view.storageWithdraw.unitsPerClick }}
              </n-button>
              <n-button
                size="small"
                :disabled="!Math.floor(view.storage.herb || 0)"
                @click="doWithdrawHerb(100)"
              >
                取回灵植 ×100
              </n-button>
              <n-button
                size="small"
                :disabled="!Math.floor(view.storage.herb || 0)"
                @click="doWithdrawHerbAll"
              >
                全部取出
              </n-button>
              <span class="hint">
                取回的是<strong>本段阶 · 五系按缺口</strong>的灵植（成色随底材固定，当前
                {{ view.storageWithdraw.tier }} 阶），进背包后可投入药浴池 / 炼丹；
                ×100 与全部取出同样「仓里不足就取现有量」。丹炉照旧直接吃仓，不受影响。
              </span>
            </div>
            <span class="hint">
              灵田产粮、药圃产灵植、矿场产矿石；中间产物在「生产链」（酒坊）与「乡间百艺」
              （丹炉 / 工坊）里被消耗。先扣料、后卖溢出：酒坊与丹炉 / 工坊当天扣完之后，
              超出上限的部分按 30% 基础价自动卖出（粮
              {{ view.storageOverflow.unitPrice.grain }} / 灵植
              {{ view.storageOverflow.unitPrice.herb }} / 矿石
              {{ view.storageOverflow.unitPrice.ore }} 一阶每件，按天取整）；没建市集则不卖、直接弃置。
              炭场不产中间产物，只给炼丹 / 炼器提速。粮与矿石只在封地内消耗，没有背包形态；
              药圃的灵植可以取回背包。
            </span>
          </div>
        </section>

        <!-- ============ 5. 征收 ============ -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">征收</span>
            <span v-if="view.taxUnlocked" class="hint">
              满格入库 {{ view.taxMonthly.toFixed(1) }} 一阶 · 每游戏月至多 1 次
            </span>
            <span v-else class="hint">乡侯府 Lv.2 解锁</span>
          </div>
          <div class="zone-body">
            <template v-if="view.taxUnlocked">
              <n-progress
                type="line"
                :percentage="Math.round(view.taxProgress)"
                :height="6"
                :show-indicator="false"
                color="var(--ui-jade)"
                rail-color="var(--ui-track)"
              />
              <span class="hint">
                每天 +1/30，按当天巡视时长加算（S 小时 ⇒ (24+S)/24）；每月最多入库 1 次（提前满不叠下月）。
                <strong>进度每天 00:00 结算一次</strong>（现实约 96 秒），不是实时条。
              </span>
            </template>
            <template v-else>
              <!-- Lv.1 不画一条永远 0% 的绿条：那看起来像卡住了。这里直接说清未解锁与怎么开。 -->
              <n-alert type="warning" :show-icon="true">
                征收未开：乡侯府还是 Lv.{{ view.manorLevel }}。升到 Lv.2 后进度条才会开始走
                （每天 +1/30，按当天巡视时长加算）。现在显示 0 是预期行为，不是卡住。
              </n-alert>
              <div class="tutorial-actions">
                <n-button
                  v-if="manorBuilding?.quote && !manorBuilding?.job"
                  size="small"
                  type="primary"
                  @click="doUpgrade(manorBuilding)"
                >
                  升级乡侯府到 Lv.2（{{ formatStones(manorBuilding.quote.costStones) }} · {{ manorBuilding.quote.days }} 天）
                </n-button>
                <span v-else-if="manorBuilding?.job" class="hint">
                  乡侯府升级中 → Lv.{{ manorBuilding.job.targetLevel }} · {{ Math.round(manorBuilding.job.progress) }}%
                </span>
                <span v-else class="hint">乡侯府已满级</span>
              </div>
            </template>
          </div>
        </section>
        </n-tab-pane>

        <n-tab-pane name="build" tab="建设">
        <!-- ============ 6. 封地全景（B14-d，2026-11-05，《模块四》§十五） ============
             三态：灰（未解锁 / 未建造）→ 彩（已建成）→ 彩 + 进度条（建造中）。
             灰色地块只显示轮廓 + 解锁条件，**不显示效果详情**（设计口径）。
             地块布局 = 本页 `PLOT_LAYOUT`（§十六 #2 交开发组）；点地块跳到下方建设明细。 -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">封地全景</span>
            <span class="hint">
              已建 {{ builtCount }} / {{ plots.length }} 栋
              <template v-if="buildingCount"> · 在建 {{ buildingCount }}</template>
              · 点地块跳到下方的建设明细（鸦巢舍建成后可点开鸦书）
            </span>
          </div>
          <div class="zone-body">
            <div class="estate-map">
              <div
                v-for="plot in plots"
                :key="plot.id"
                class="plot"
                :class="plotClassOf(plot)"
                :style="{ gridArea: plot.area }"
                @click="focusBuilding(plot)"
              >
                <span class="plot-name">{{ plot.name }}</span>
                <span v-if="plot.job" class="plot-state">
                  {{ plot.id === 'manor' ? '升级中' : '建造中' }} → Lv.{{ plot.job.targetLevel }} ·
                  {{ Math.round(plot.job.progress) }}%
                </span>
                <span v-else-if="plot.level" class="plot-state">
                  Lv.{{ plot.level }} / {{ plot.levelCap }}
                </span>
                <span v-else-if="plot.unlocked" class="plot-state">可建造</span>
                <span v-else class="plot-state">{{ plot.unlockText }}</span>
                <span v-if="plot.id === 'rookery' && plot.level" class="plot-raven">
                  鸦书<span v-if="ravenUnread"> · {{ ravenUnread }} 未读</span>
                </span>
                <n-progress
                  v-if="plot.job"
                  type="line"
                  :percentage="Math.round(plot.job.progress)"
                  :height="4"
                  :show-indicator="false"
                  :color="plot.id === 'manor' ? 'var(--ui-gold)' : 'var(--ui-jade)'"
                  rail-color="var(--ui-track)"
                />
              </div>
            </div>
            <div class="plot-legend">
              <span class="legend-item"><i class="sw sw-locked" />未解锁 · 只显示解锁条件</span>
              <span class="legend-item"><i class="sw sw-open" />已解锁未建造</span>
              <span class="legend-item"><i class="sw sw-built" />已建成</span>
              <span class="legend-item"><i class="sw sw-building" />建造中（带进度条）</span>
              <span class="legend-item"><i class="sw sw-manor" />乡侯府中枢（升级带动全封地）</span>
            </div>
          </div>
        </section>

        <!-- ============ 7. 建筑与进度 ============ -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">建筑与进度</span>
            <span class="hint">
              徭役 {{ view.laborUsed }} / {{ view.laborTotal }} 已派
              <template v-if="view.laborDemand > 0">
                · 在建需求 {{ view.laborDemand }}
                <template v-if="view.laborQueued > 0">· {{ view.laborQueued }} 项排队中</template>
              </template>
            </span>
          </div>
          <div class="zone-body">
            <div
              v-for="b in view.activeBuildings"
              :id="`build-row-${b.id}`"
              :key="b.id"
              class="build-row"
              :class="{ 'build-focus': focusId === b.id, 'build-manor': b.id === 'manor' }"
            >
              <div class="build-main">
                <div class="build-title">
                  <strong>{{ b.name }}</strong>
                  <n-tag v-if="b.id === 'manor'" size="small" :bordered="false" type="warning">中枢</n-tag>
                  <n-tag v-if="b.level" size="small" :bordered="false">Lv.{{ b.level }} / {{ b.levelCap }}</n-tag>
                  <n-tag v-else size="small" :bordered="false" type="warning">未建造</n-tag>
                  <n-tag size="small" :bordered="false">{{ TIER_LABELS[b.tier] || '' }}</n-tag>
                </div>
                <!-- 零散 #6（2026-11-19）：效果在代码里没有落点的建筑，灰显 +「待开放」，
                     不再把「b/c 段接」「未接」这类施工备注露给玩家 -->
                <span class="hint" :class="{ 'is-pending': b.effectPending }">
                  {{ b.effectText }}
                  <n-tag v-if="b.effectPending" size="tiny" :bordered="false">待开放</n-tag>
                </span>
                <!-- B14-c #7 传功阁：已收录 / 已学弟子 / 平均加成（b − 1） -->
                <span v-if="b.id === 'library' && b.level" class="hint">
                  已收录 {{ libraryView.knownCount }} 本 ·
                  已学弟子 {{ libraryView.learnedCount }} 人 ·
                  平均加成 {{ libraryView.avgBonusPct.toFixed(1) }}%
                </span>
                <!-- 英烈祠（2026-11-05 用户拍板）：不另给加成，展示家族树牌位加成（R13） -->
                <span v-if="b.id === 'shrine'" class="hint">
                  牌位 {{ shrineView.count }} 座 ·
                  打坐修为 +{{ shrineView.cultivationPct }}% ·
                  新生灵根 +{{ shrineView.rootChancePct }}%
                </span>
                <!-- 零散 #9（2026-11-15）：乡侯府是附属建筑的上限来源，自身豁免 -->
                <span v-if="b.id === 'manor'" class="hint">
                  当前附属建筑等级上限 Lv.{{ b.level }}（自身不受限，最高 Lv.{{ b.maxLevel }}）
                </span>

                <!-- 建设条 -->
                <div v-if="b.job" class="bar-block">
                  <n-progress
                    type="line"
                    :percentage="Math.round(b.job.progress)"
                    :height="6"
                    :show-indicator="false"
                    color="var(--ui-jade)"
                    rail-color="var(--ui-track)"
                  />
                  <span class="hint">
                    {{ b.id === 'manor' ? '升级中' : '建设中' }} → Lv.{{ b.job.targetLevel }} ·
                    {{ Math.round(b.job.progress) }}% · 应付 {{ formatStones(b.job.costStones) }} ·
                    工期 {{ b.job.days }} 天
                  </span>
                  <span v-if="b.laborShare" class="hint">
                    徭役 {{ Math.round(b.laborShare.assigned) }} / {{ b.laborShare.demand }}
                    <template v-if="b.laborShare.waiting">
                      · {{ b.laborShare.reason === 'queue' ? '排队中（先开工的优先）' : '徭役不足' }}
                    </template>
                  </span>
                  <span v-if="stallHint(b)" class="hint warn">
                    {{ stallHint(b) }}
                  </span>
                </div>

                <!-- 产出条（灵田） -->
                <div v-else-if="b.outputPerDay > 0" class="bar-block">
                  <n-progress
                    type="line"
                    :percentage="productionBar"
                    :height="6"
                    :show-indicator="false"
                    color="var(--ui-jade)"
                    rail-color="var(--ui-track)"
                  />
                  <span class="hint">
                    今日产出 {{ b.outputPerDay }} / 天（按当天巡视时长加算）
                  </span>
                </div>
              </div>

              <div class="build-acts">
                <template v-if="b.job">
                  <span class="hint">{{ b.id === 'manor' ? '升级中…' : '施工中…' }}</span>
                </template>
                <template v-else-if="!b.level">
                  <n-button size="small" type="primary" @click="doBuild(b)">建造</n-button>
                  <span class="hint">
                    首建免费 · 工期 {{ b.quote?.days }} 天 · 徭役 {{ b.quote?.labor }}
                  </span>
                </template>
                <!-- 零散 #9：被乡侯府卡住 → 按钮直接写「需乡侯府 Lv.N」，不是灰个没理由的按钮 -->
                <template v-else-if="b.quote?.locked">
                  <n-button size="small" disabled>需乡侯府 Lv.{{ b.quote.needManorLevel }}</n-button>
                  <span class="hint">附属建筑等级不能超过乡侯府（现 Lv.{{ b.levelCap }}）</span>
                </template>
                <template v-else-if="b.quote">
                  <!-- 开工不预付，但要付得起「首日工钱」，否则一开工就停工（看得懂比能点更重要） -->
                  <n-button
                    size="small"
                    :type="b.id === 'manor' ? 'primary' : undefined"
                    :disabled="!canAffordUpgrade(b)"
                    @click="doUpgrade(b)"
                  >
                    升级 Lv.{{ b.level + 1 }}
                  </n-button>
                  <span class="hint">
                    {{ formatStones(b.quote.costStones) }} · {{ b.quote.days }} 天 · 徭役 {{ b.quote.labor }}
                  </span>
                  <span v-if="!canAffordUpgrade(b)" class="hint warn">
                    灵石不足：开工后每天约需 {{ dailyPayOf(b.quote) }} 一阶
                  </span>
                </template>
                <span v-else class="hint">已满级</span>
              </div>
            </div>

            <span class="hint">
              建设按天分期付款：进度推多少就付多少，总付款恒等于总成本；灵石不够当天就停工，补上后继续。
            </span>
          </div>
        </section>
        </n-tab-pane>

        <n-tab-pane name="manage" tab="经营">
        <!-- ============ 8. 经营链 L1（B14-b，2026-11-03） ============ -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">生产链</span>
            <span class="hint">
              <template v-if="view.marketLevel">
                市集 Lv.{{ view.marketLevel }} · 固定价 · 满产约
                {{ formatStones(view.chainFullIncomePerDay) }} / 天
              </template>
              <template v-else>
                市集未建：酒链停摆（不耗原料、不产成品）
              </template>
            </span>
          </div>
          <div class="zone-body">
            <div v-for="row in view.chain" :key="row.building" class="chain-row">
              <div class="chain-main">
                <div class="chain-title">
                  <strong>{{ buildingName(row.building) }}</strong>
                  <n-tag v-if="row.level" size="small" :bordered="false">
                    Lv.{{ row.level }} · {{ row.productName }}
                    <template v-if="row.capacity">×{{ row.capacity }}/天</template>
                  </n-tag>
                  <n-tag v-else size="small" type="warning" :bordered="false">未建造</n-tag>
                  <n-tag size="small" :type="chainTagType(row.reason)" :bordered="false">
                    {{ chainReasonText(row.reason) }}
                  </n-tag>
                </div>
                <span class="hint">
                  原料 {{ STORAGE_LABELS[row.input] }} 库存 {{ Math.floor(row.stock) }} /
                  {{ view.storageCap }}
                  <template v-if="row.capacity">
                    · 日耗 {{ row.intake }} · 转化 {{ row.inputPerOutput }} : 1
                  </template>
                </span>
              </div>
              <div class="chain-acts">
                <!-- 单价 = 基础价 × 2.0 × 市集系数，×1.2 时是 57.6 这种小数，直接插值会漏浮点尾巴 -->
                <span class="hint">单价 {{ formatAmount(row.unitPrice) }} 一阶 / 件</span>
                <strong>{{ formatStones(row.fullIncome) }} / 天</strong>
                <span class="hint">按满产计，原料不足会打折</span>
              </div>
            </div>
            <span class="hint">
              成品按当前大境界换阶：练气「灵酒」· 筑基「玉液」· 金丹「仙酿」。
              成品即产即卖，不占背包；市集等级抬价 +20% / 级。
              丹炉 / 工坊 已改为下方「乡间百艺」，不再走这条链（B11-b）。
            </span>
          </div>
        </section>

        <!-- ============ 9. 乡间百艺（B11-b，2026-11-08） ============ -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">乡间百艺</span>
            <span class="hint">丹炉 / 工坊 吃封地仓 · 符坊 / 阵堂 吃背包 · 成品进背包</span>
          </div>
          <div class="zone-body">
            <div v-for="row in view.autoArts" :key="row.building" class="chain-row">
              <div class="chain-main">
                <div class="chain-title">
                  <strong>{{ buildingName(row.building) }}</strong>
                  <n-tag v-if="row.level" size="small" :bordered="false">
                    Lv.{{ row.level }} · {{ artLabel(row.art) }}
                    <template v-if="row.recipeName">· {{ row.recipeName }}（{{ row.tier }} 阶）</template>
                  </n-tag>
                  <n-tag v-else size="small" type="warning" :bordered="false">未建造</n-tag>
                  <n-tag size="small" :type="chainTagType(row.reason)" :bordered="false">
                    {{ chainReasonText(row.reason) }}
                  </n-tag>
                </div>
                <span class="hint">
                  <template v-if="row.source === 'storage'">
                    原料 {{ STORAGE_LABELS[row.inputKey] }} 库存 {{ Math.floor(row.stock) }} /
                    {{ view.storageCap }} · 转化 {{ row.inputPerOutput }} : 1
                  </template>
                  <template v-else>
                    原料从背包扣：按「{{ artLabel(row.art) }}」当前排班配方的所需底材
                  </template>
                </span>
              </div>
              <div class="chain-acts">
                <strong>{{ row.made }} / 天</strong>
                <span class="hint">{{ row.tier || '—' }} 阶成品进背包</span>
              </div>
            </div>
            <span class="hint">
              乡间产本段阶（桂冈亲手产高一阶）：丹炉 3 灵植 → 1 件、工坊 4 矿石 → 1 件；
              符坊 / 阵堂 按「百艺」页当前排班配方扣背包料。成品可在坊市回收（基础价 × 30%）。
              配方未解锁 / 原料不足时停产，不欠账。
            </span>
          </div>
        </section>
        </n-tab-pane>

        <n-tab-pane name="log" tab="记录">
        <!-- ============ 10. 封地流水 ============ -->
        <section class="zone">
          <div class="zone-head">
            <span class="zone-title">封地流水</span>
            <div class="log-tools">
              <span class="hint">最新在上 · 共 {{ view.log.length }} / 40 条</span>
              <!-- 2026-11-19 排版重做：默认只放最近 5 条，别让 40 行流水把页面拉长 -->
              <n-button
                v-if="view.log.length > LOG_COLLAPSED"
                size="tiny"
                :bordered="false"
                @click="logExpanded = !logExpanded"
              >
                {{ logExpanded ? '收起' : `展开全部 ${view.log.length} 条` }}
              </n-button>
            </div>
          </div>
          <div class="zone-body">
            <n-empty v-if="!view.log.length" description="还没有封地记录" size="small" />
            <div
              v-for="(row, i) in visibleLog"
              :key="i"
              class="log-row"
              :class="`log-${row.kind}`"
            >
              <span class="log-day">第 {{ row.day + 1 }} 日</span>
              <span>{{ row.text }}</span>
            </div>
          </div>
        </section>
        </n-tab-pane>
        </n-tabs>
      </div>
    </n-layout-content>
    <!-- 封地建设（2026-12-03 A2 阶段 4）：首次进入建设页弹一次，不暂停时钟 -->
    <GuideHintModal
      v-model:show="buildIntroOpen"
      title="封地 · 建设"
      :paragraphs="buildIntroParagraphs"
    />
  </n-layout>
</template>

<script setup>
  import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
  import { useMessage } from 'naive-ui'
  import { usePlayerStore } from '../stores/player'
  import { useUiStore } from '../stores/ui'
  import { formatSpiritual, formatAmount } from '../plugins/currency.js'
  import {
    recommendedManorLevelOf,
    buildingById,
    productionBarOf,
    villagerCapOf,
    TUTORIAL_IDS
  } from '../plugins/estate.js'
  import GuideHintModal from '../components/GuideHintModal.vue'
  import { HINT_ESTATE_BUILD } from '../plugins/uiHints.js'
  import { emitResourceShortage } from '../plugins/notice.js'
  import { ART_LABELS } from '../plugins/arts.js'
  import { BATH_ELEMENTS, BATH_ELEMENT_LABELS } from '../plugins/bath.js'
  import {
    onRavenLetter,
    onRavenReadChange,
    openRavenArchiveModal,
    unreadRavenCount
  } from '../plugins/ravenPost.js'
  import BrokerCountdown from '../components/BrokerCountdown.vue'

  const playerStore = usePlayerStore()
  const uiStore = useUiStore()
  const message = useMessage()

  /** 二级页签（2026-12-05）：导航第二行与页面共用同一份 uiStore，不换路由 */
  const tab = computed({
    get: () => uiStore.subTab.estate,
    set: value => uiStore.setSubTab('estate', value)
  })

  /** 中间产物显示名（封地独立仓，不占背包） */
  const STORAGE_LABELS = { grain: '粮', herb: '灵植', ore: '矿石' }
  /** 建筑档位（只影响价格；§十六.1） */
  const TIER_LABELS = { small: '小', medium: '中', large: '大' }

  const view = computed(() => playerStore.estateView)

  /**
   * 封地建设（2026-12-03 A2 阶段 4，归「说明文案 · 首次进入」）：
   * 首次进入建设页弹一次，**不暂停时钟**、可关。
   * 老档已在读档归一化里静默置 true ⇒ 必须等 `sessionHydrated` 再判。
   */
  const buildIntroOpen = ref(false)
  const buildIntroParagraphs = [
    '洪晃在合议上定下：「山门既立，便不能只靠劫掠。灵田、坊市、各乡生息，一样样恢复起来。',
    '日后尔等在这飞鹰门中，求大道的求大道，享荣华的享荣华，开枝散叶，告别劫修漂泊。」'
  ]
  watch(
    () => [playerStore.sessionHydrated, playerStore.hasSeenHint(HINT_ESTATE_BUILD)],
    ([hydrated, seen]) => {
      if (!hydrated || seen) return
      playerStore.markHintSeen(HINT_ESTATE_BUILD)
      buildIntroOpen.value = true
    },
    { immediate: true }
  )

  /** 封地流水默认折叠条数（2026-11-19 排版重做）：最近 5 条，其余「展开全部」 */
  const LOG_COLLAPSED = 5
  const logExpanded = ref(false)
  const visibleLog = computed(() =>
    logExpanded.value ? view.value.log : view.value.log.slice(0, LOG_COLLAPSED)
  )

  /**
   * 全景图地块布局（B14-d，《模块四》§十五 · §十六 #2「地块布局交开发组」）。
   *
   * 6 列 × 5 行，同乡侯府居中 2×2。分四条带：
   *   上行 = 北面山野与戍守（木屋 / 矿场 / 炭场 / 烽火台 / 长墙 / 驿道口）
   *   次行 = 田产与工坊（灵田 / 药圃 / 工坊 / 丹炉 / 酒坊 / 市集）
   *   中下 = 府邸与内宅（乡侯府居中，药浴池 / 宅邸 / 传功阁 / 英烈祠 / 亭卫 / 鸦巢舍 / 义庄）
   *   末行 = 乡间百艺（符坊 / 阵堂，B11-b 新增）
   * 值是 CSS `grid-area`：`行起 / 列起 / 行止 / 列止`。
   */
  const PLOT_LAYOUT = {
    // 北 · 山野与戍守
    woodcutter: '1 / 1 / 2 / 2',
    mine: '1 / 2 / 2 / 3',
    charcoal: '1 / 3 / 2 / 4',
    beacon: '1 / 4 / 2 / 5',
    wall: '1 / 5 / 2 / 6',
    relay: '1 / 6 / 2 / 7',
    // 北 · 田产与工坊
    farm: '2 / 1 / 3 / 2',
    herbGarden: '2 / 2 / 3 / 3',
    workshop: '2 / 3 / 3 / 4',
    furnace: '2 / 4 / 3 / 5',
    winery: '2 / 5 / 3 / 6',
    market: '2 / 6 / 3 / 7',
    // 中枢 · 乡侯府居中 2×2
    bathhouse: '3 / 1 / 4 / 2',
    manor: '3 / 2 / 5 / 4',
    residence: '3 / 4 / 4 / 5',
    library: '3 / 5 / 4 / 6',
    shrine: '3 / 6 / 4 / 7',
    // 南 · 内宅外围
    pavilion: '4 / 1 / 5 / 2',
    rookery: '4 / 4 / 5 / 5',
    mortuary: '4 / 5 / 5 / 6',
    // 南 · 灵兽（零散 #3，2026-11-16）
    beastGarden: '4 / 6 / 5 / 7',
    // 南 · 乡间百艺（B11-b 新增）
    talismanShop: '5 / 3 / 6 / 4',
    arrayHall: '5 / 4 / 6 / 5'
  }

  /** 全景图地块：建筑数据 + 格位；未排到的建筑落到自动流（现在 23 栋全排满） */
  const plots = computed(() =>
    view.value.buildings.map(b => ({ ...b, area: PLOT_LAYOUT[b.id] || '' }))
  )
  const builtCount = computed(() => plots.value.filter(b => b.level > 0).length)
  const buildingCount = computed(() => plots.value.filter(b => b.job).length)

  /**
   * 三态（《模块四》§十五）：灰（未解锁 / 未建造）→ 彩（已建成）→ 彩 + 进度条（建造中）。
   * 未解锁与已解锁未建造都走灰底轮廓，靠边框虚实与文案区分。
   */
  const plotClassOf = b => ({
    'plot-locked': !b.unlocked,
    'plot-open': b.unlocked && !b.level && !b.job,
    'plot-built': b.level > 0 && !b.job,
    'plot-building': !!b.job,
    'plot-manor': b.id === 'manor',
    'plot-clickable': b.unlocked
  })

  /** 2026-12-24：鸦巢舍建成后点蓝图鸦巢 → 打开鸦书清单（与顶栏鸦书图标同一入口） */
  const ravenUnread = ref(unreadRavenCount())
  let offRaven = null
  let offRavenRead = null
  const syncRavenUnread = () => {
    ravenUnread.value = unreadRavenCount()
  }
  onMounted(() => {
    offRaven = onRavenLetter(syncRavenUnread)
    offRavenRead = onRavenReadChange(syncRavenUnread)
    syncRavenUnread()
  })

  /** 点地块 → 滚到下方「建筑与进度」对应行并高亮（徭役 / 生产链都在那层） */
  const focusId = ref('')
  let focusTimer = 0
  const focusBuilding = b => {
    if (b.id === 'rookery' && b.level > 0) {
      openRavenArchiveModal()
      return
    }
    if (!b.unlocked) return
    focusId.value = b.id
    const row = document.getElementById(`build-row-${b.id}`)
    if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.clearTimeout(focusTimer)
    focusTimer = window.setTimeout(() => {
      focusId.value = ''
    }, 2400)
  }
  onBeforeUnmount(() => {
    window.clearTimeout(focusTimer)
    if (offRaven) offRaven()
    if (offRavenRead) offRavenRead()
  })
  /** B14-c #7 传功阁汇总（已收录 / 已学弟子 / 平均加成） */
  const libraryView = computed(() => playerStore.libraryView)
  /** 英烈祠：牌位加成沿用家族树（R13），建筑卡只做展示、不另给加成 */
  const shrineView = computed(() => ({
    count: playerStore.secretRealm?.shrine?.length || 0,
    cultivationPct: (Number(playerStore.shrineCultivationBonus) * 100).toFixed(0),
    rootChancePct: (Number(playerStore.shrineRootChanceBonus) * 100).toFixed(1)
  }))

  /** 药浴池卡片（B4b）：存量 / 转换速率 / 五系药力 / 累计转换 */
  const pool = computed(() => playerStore.bathPoolView)
  const bathroomBuilding = computed(
    () => view.value.buildings.find(building => building.id === 'bathhouse') || null
  )
  // 被乡侯府卡上限时不当作报价（`locked` 没有工期 / 成本字段）
  const bathQuote = computed(() => {
    const quote = bathroomBuilding.value?.quote
    return quote && !quote.locked ? quote : null
  })

  const doFillPool = () => {
    const result = playerStore.fillBathPool()
    if (!result.ok) {
      message.warning(result.message)
      if (/没有.*灵材/.test(result.message || '')) {
        // #38 材料横幅细化（2026-12-23）：把药浴池缺的系带给横幅，按「五系同过线」口径给去处
        const shortage = playerStore.bathPoolView?.shortage
        emitResourceShortage({
          resource: 'material',
          detail: result.message,
          material: {
            scene: 'bath',
            elements: (shortage?.shortages || []).map(s => s.label).filter(Boolean)
          }
        })
      }
    } else message.success(`投入 ${result.count} 件灵材`)
  }

  /** 封地仓 → 背包（2026-11-11 路线 4）：只灵植有背包形态 */
  const doWithdrawHerb = (units) => {
    const result = playerStore.withdrawEstateStorage('herb', units)
    if (!result.ok) message.warning(result.reason)
    else message.success(`取回 ${result.count} 件灵植（${result.tier} 阶）`)
  }

  /** 全部取出：按仓里现有灵植件数一次取完（不足 / 为 0 由底层的校验兜底） */
  const doWithdrawHerbAll = () => {
    doWithdrawHerb(Math.floor(view.value.storage.herb || 0))
  }

  const doEmptyPool = () => {
    const result = playerStore.emptyBathPool()
    if (!result.ok) message.warning(result.message)
    else message.success(`取回 ${result.count} 件灵材`)
  }

  /** 产出条：按当日已过时间走，巡视那几小时多算（纯展示，结算在 00:00） */
  const productionBar = computed(() =>
    Math.round(
      productionBarOf(playerStore.clockGameTime, {
        patrolStartSeconds: view.value.patrolStartSeconds,
        patrolEndSeconds: view.value.patrolEndSeconds
      })
    )
  )

  /**
   * 境界推荐进度（2026-11-22 S2-2，《模块四》§16.3）。
   * **只展示，不参与任何解锁判定**；早到早解锁、晚到晚解锁都是预期行为。
   */
  const manorRecommendation = computed(() => {
    const recommended = recommendedManorLevelOf(playerStore.level)
    const current = Number(view.value.manorLevel) || 0
    if (current >= recommended) {
      return {
        type: current > recommended ? 'success' : 'default',
        text:
          current > recommended
            ? `已提前解锁 · 推荐 Lv.${recommended}`
            : `推荐进度 Lv.${recommended}`
      }
    }
    return {
      type: recommended - current === 1 ? 'warning' : 'default',
      text:
        recommended - current === 1
          ? `差一步 · 推荐乡侯府 Lv.${recommended}`
          : `推荐乡侯府 Lv.${recommended}（当前 Lv.${current}）`
    }
  })

  /** 灵田日产量（每级 4 粮 × (24+S)/24，v2 不再乘民心） */
  const farmDaily = computed(() => {
    const farm = view.value.buildings.find(b => b.id === 'farm')
    return farm?.outputPerDay || 0
  })

  /** 经营链（b 段）+ 乡间百艺（B11-b）状态文案 */
  const CHAIN_REASON_TEXT = {
    ok: '运转',
    'no-market': '市集未建',
    starved: '原料不足',
    'no-recipe': '配方未解锁',
    unbuilt: '未建造'
  }
  const CHAIN_REASON_TYPE = {
    ok: 'success',
    'no-market': 'warning',
    starved: 'warning',
    'no-recipe': 'default',
    unbuilt: 'default'
  }
  const chainReasonText = reason => CHAIN_REASON_TEXT[reason] || ''
  const chainTagType = reason => CHAIN_REASON_TYPE[reason] || 'default'
  const buildingName = id => buildingById(id)?.name || id
  /** 四艺显示名（乡间百艺卡片） */
  const artLabel = art => ART_LABELS[art] || art

  const tutorialSteps = TUTORIAL_IDS.map(id => buildingById(id))
  const tutorialCurrent = computed(() => tutorialSteps[view.value.tutorialStep] || null)
  const tutorialMark = i => {
    if (i < view.value.tutorialStep) return '✅'
    if (i === view.value.tutorialStep) return '🔄'
    return '⬜'
  }

  const manorBuilding = computed(
    () => view.value.buildings.find(building => building.id === 'manor') || null
  )

  /**
   * 建造三步完成后**接上下一条引导**（2026-10-27）。
   *
   * 只接一条硬门槛：征收要乡侯府 Lv.2。这是玩家最容易卡住的地方 ——
   * 不升乡侯府，征收条永远是 0，看起来像坏了。目标达成后 `nextObjective` 变 null，
   * 整块引导自动消失（不再留一张读完的清单）。
   */
  const nextObjective = computed(() => {
    if (!view.value.tutorialDone) return null
    if (view.value.manorLevel < 2) {
      return {
        title: '乡侯府升到 Lv.2',
        desc: '解锁征收：每天 +1/30，满格入库一次；村民上限与更多建筑也会解锁。'
      }
    }
    return null
  })

  /** 成本显示：一阶账本整数 → 面额串（100 一阶 = 1 二阶） */
  const formatStones = total => formatSpiritual(total)

  /** 首日工钱（付款按天分期，至少付得起一天才有意义） */
  const dailyPayOf = quote =>
    quote?.costStones ? Math.ceil(quote.costStones / Math.max(quote.days, 1)) : 0
  const canAffordUpgrade = b =>
    (Number(playerStore.currency?.spiritual) || 0) >= dailyPayOf(b?.quote)

  /** #48 乡侯府中枢条（纯 UI）：下一级到底换来什么，直接摊开给玩家看 */
  const manorNextLevel = computed(() => (manorBuilding.value?.level || 0) + 1)
  const manorNextTownCap = computed(() => villagerCapOf(manorNextLevel.value))
  const manorNextUnlocks = computed(() =>
    view.value.buildings
      .filter(b => b.unlock?.manorLevel === manorNextLevel.value)
      .map(b => b.name)
  )
  const manorUpgradePay = computed(() => dailyPayOf(manorBuilding.value?.quote))
  const manorCanAfford = computed(() => canAffordUpgrade(manorBuilding.value))
  const manorUpgradeSummary = computed(() => {
    if (!manorBuilding.value?.quote || manorBuilding.value?.job) return ''
    const parts = [
      `村民上限 ${view.value.townCap.toLocaleString()} → ${manorNextTownCap.value.toLocaleString()}`,
      `附属建筑上限 Lv.${manorBuilding.value.level} → Lv.${manorNextLevel.value}`
    ]
    if (manorNextLevel.value === 2) parts.push('开启封地征收')
    const names = manorNextUnlocks.value
    if (names.length > 3) {
      parts.push(`解锁 ${names.slice(0, 3).join(' / ')} 等 ${names.length} 栋建筑`)
    } else if (names.length) {
      parts.push(`解锁 ${names.join(' / ')}`)
    }
    return parts.join(' · ')
  })

  /** 停工原因（只有真的会停时才提示，避免常态刷警告） */
  const stallHint = b => {
    if (b?.job && b?.laborShare?.waiting) {
      const pct = Math.round(b.laborShare.satisfaction * 100)
      return b.laborShare.reason === 'queue'
        ? `排队中：徭役先给先开工的项目（本项分到 ${pct}%，需 ≥50%）`
        : `停工：徭役不足（分到 ${pct}%，需 ≥50%）`
    }
    const pay = b?.job ? Math.round(b.job.costStones / Math.max(b.job.days, 1)) : 0
    if (pay > 0 && (playerStore.currency?.spiritual || 0) < pay) {
      return `灵石不足：今天需要 ${pay} 一阶，进度冻结`
    }
    return ''
  }

  /**
   * 开工成功但付不起工钱时补一条资源引导（2026-11-22 S2）。
   * 封地的灵石是**逐日扣**，开工当场不会失败；玩家最容易在这里踩空，
   * 所以开工那一刻就告诉他「每天要多少、现在不够」。
   */
  const warnDailyPay = quote => {
    const pay = dailyPayOf(quote)
    if (!pay || (Number(playerStore.currency?.spiritual) || 0) >= pay) return
    emitResourceShortage({
      resource: 'spiritual',
      detail: `开工后每天约需 ${pay} 一阶灵石，当前余额不够，进度会冻结`
    })
  }

  const doBuild = b => {
    const quote = b?.quote
    const result = playerStore.startEstateBuild(b.id)
    if (!result.ok) message.warning(result.message)
    else {
      message.success(`${b.name}动工`)
      warnDailyPay(quote)
    }
  }

  const doUpgrade = b => {
    const quote = b?.quote
    const result = playerStore.startEstateUpgrade(b.id)
    if (!result.ok) message.warning(result.message)
    else {
      message.success(`${b.name}开始升级`)
      warnDailyPay(quote)
    }
  }
</script>

<style scoped>
  /* 2026-12-05：四个二级页签的 pane 内保持原来的 24px 纵向间距；
     页签条已上移到导航第二行，页内 nav 藏掉（同 InnerCourt / Arts）。 */
  .estate-tabs :deep(.n-tabs-nav) {
    display: none;
  }
  .estate-tabs :deep(.n-tab-pane) {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  /* 分区框：照《UI 视觉规范》§2.2（唯一实现，直接复制）。InnerCourt.vue 那份是 scoped，不能跨页复用。
     2026-10-27 B3.5：从 --n-text-color 的 color-mix 换成 --ui-* token —— 本页是第一块吃 V1.2 的页面。 */
  .page-stack {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .zone {
    background: var(--ui-surface);
    border: 1px solid var(--ui-line);
    border-radius: var(--ui-radius);
    padding: 28px;
    box-shadow: var(--ui-shadow);
    overflow: hidden; /* 子块底色 / 表格横向滚动别溢出圆角 */
  }
  .zone-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 22px;
  }
  .zone-title {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: var(--ui-font-title);
    font-weight: 700;
    letter-spacing: 1px;
    color: var(--ui-ink);
  }
  .zone-title::before {
    /* V1.2 视觉锚点：暗金菱形，替代已废弃的蓝色竖条 */
    content: '';
    width: 5px;
    height: 5px;
    background: var(--ui-gold);
    transform: rotate(45deg);
  }
  .zone-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* #48 乡侯府中枢条（V1.2 暗金锚点，不靠色块与强闪烁） */
  .manor-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px 20px;
    padding: 14px 18px;
    border: 1px solid color-mix(in srgb, var(--ui-gold) 55%, transparent);
    border-left: 3px solid var(--ui-gold);
    border-radius: var(--ui-radius);
    background: color-mix(in srgb, var(--ui-gold) 8%, var(--ui-surface));
  }
  .manor-banner.manor-building {
    background: color-mix(in srgb, var(--ui-gold) 13%, var(--ui-surface));
  }
  .manor-banner-main {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px 12px;
    min-width: 0;
  }
  .manor-seal {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border: 1px solid var(--ui-gold);
    border-radius: 3px;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 1px;
    color: var(--ui-gold);
    background: var(--ui-surface);
  }
  .manor-level {
    font-size: 18px;
    font-weight: 700;
    color: var(--ui-ink);
    font-variant-numeric: tabular-nums;
  }
  .manor-banner-acts {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .manor-banner-acts :deep(.n-progress) {
    width: 180px;
  }

  /* 正文里的小字：辅助字号 ≥13px（规范 §六 验收线，原来一律 12px） */
  .hint {
    font-size: 13px;
    line-height: 1.6;
    color: var(--ui-ink-sub);
  }
  .hint.warn {
    color: var(--ui-cinnabar);
  }
  /* 效果待开放（零散 #6）：整行淡下去，别和已生效的效果同样醒目 */
  .hint.is-pending {
    opacity: 0.6;
  }
  .hint.is-pending :deep(.n-tag) {
    margin-left: 4px;
  }

  /* 概况：数值平权（18px / 700），标签 13px 淡色 */
  .stat-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 28px;
  }
  .stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 96px;
  }
  .stat .k {
    font-size: 13px;
    color: var(--ui-ink-sub);
  }
  .stat .v {
    font-size: 18px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--ui-ink);
  }
  .stat .sub {
    font-size: 13px;
    color: var(--ui-ink-sub);
  }

  /* 建筑行：左标题 + 进度，右操作。行与行靠间距 + 极淡虚线分隔，不实线框死 */
  .build-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 14px;
    border-bottom: 1px dashed var(--ui-line);
  }
  /* #48 乡侯府行：暗金细线，不占布局、不影响 focus 高亮 */
  .build-manor {
    box-shadow: inset 3px 0 0 var(--ui-gold);
    padding-left: 12px;
  }
  .build-row:last-of-type {
    border-bottom: none;
    padding-bottom: 0;
  }
  .build-main {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1 1 auto;
    min-width: 0;
  }
  .build-title {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    color: var(--ui-ink);
  }
  .bar-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 520px;
  }
  /* 药浴池：五系药力条（与 Day 页同一套观感，但这里只读） */
  .pool-shortage {
    margin: 10px 0;
  }
  .pool-bars {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
  }
  .pool-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 220px;
  }
  .pool-el {
    width: 16px;
    color: var(--ui-ink-sub);
    font-size: 13px;
  }
  .pool-track {
    flex: 1 1 auto;
    min-width: 90px;
  }
  .pool-num {
    font-size: 13px;
    color: var(--ui-ink-sub);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .build-acts {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    flex: 0 0 auto;
    text-align: right;
  }

  /* 生产链（b 段）：与建筑行同构，右侧放单价与满产日入 */
  .chain-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 14px;
    border-bottom: 1px dashed var(--ui-line);
  }
  .chain-row:last-of-type {
    border-bottom: none;
    padding-bottom: 0;
  }
  .chain-main {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1 1 auto;
    min-width: 0;
  }
  .chain-title {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    color: var(--ui-ink);
  }
  .chain-acts {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    flex: 0 0 auto;
    text-align: right;
    color: var(--ui-ink);
  }

  /* 教程 */
  .tutorial-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    color: var(--ui-ink);
  }
  .tutorial-mark {
    width: 18px;
    text-align: center;
  }
  .tutorial-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  /* 流水标题栏右侧：条数 + 展开/收起（2026-11-19） */
  .log-tools {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  /* 流水：字号 14 / 行高 32（§1.6）；时间戳极淡，事件名青玉 */
  .log-row {
    display: flex;
    gap: 10px;
    font-size: 14px;
    line-height: 32px;
    color: var(--ui-ink);
  }
  .log-day {
    flex: 0 0 auto;
    color: var(--ui-ink-fade);
    font-variant-numeric: tabular-nums;
  }
  .log-built {
    color: var(--ui-jade);
    font-weight: 700;
  }
  /* 仓库溢出自动卖出（#10，2026-11-26） */
  .log-sell {
    color: var(--ui-jade);
  }

  /* ===== 封地全景（B14-d） =====
     地块三态只在这里配：灰 = 未解锁 / 未建造，彩 = 已建成，彩 + 进度条 = 建造中。
     色值一律 var(--ui-*)，不写第二套色（《UI 视觉规范》§1.2）。 */
  .estate-map {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    grid-auto-rows: minmax(72px, auto);
    gap: 8px;
  }
  .plot {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid transparent;
    background: color-mix(in srgb, var(--ui-ink) 4%, transparent);
    color: var(--ui-ink);
    min-width: 0;
    transition: border-color 0.15s ease, background-color 0.15s ease;
  }
  .plot-clickable {
    cursor: pointer;
  }
  .plot-clickable:hover {
    border-color: var(--ui-line-strong);
  }
  .plot-name {
    font-size: 14px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .plot-state {
    font-size: 13px; /* 辅助字号 ≥13px（《UI 视觉规范》§六 验收线） */
    color: var(--ui-ink-sub);
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* 鸦巢舍：蓝图上直接提示可点开鸦书；有未读用朱砂色 */
  .plot-raven {
    font-size: 13px;
    color: var(--ui-jade);
    font-weight: 700;
    white-space: nowrap;
  }
  .plot-raven:not(:only-child) {
    margin-top: 2px;
  }
  /* 灰：未解锁 —— 只有轮廓，文字最淡 */
  .plot-locked {
    background: transparent;
    border: 1px dashed var(--ui-line);
    color: var(--ui-ink-fade);
  }
  .plot-locked .plot-name,
  .plot-locked .plot-state {
    color: var(--ui-ink-fade);
  }
  /* 灰：已解锁未建造 —— 与未解锁同样无彩，但虚线更实、文字正常 */
  .plot-open {
    background: transparent;
    border: 1px dashed var(--ui-line-strong);
  }
  /* 彩：已建成（10% 太淡看不出「彩色地块」，16% 仍然只吃 token） */
  .plot-built {
    background: color-mix(in srgb, var(--ui-jade) 16%, var(--ui-surface));
    border-color: color-mix(in srgb, var(--ui-jade) 45%, transparent);
  }
  /* 彩 + 进度条：建造中（比建成淡一档，进度条自己说明状态） */
  .plot-building {
    background: color-mix(in srgb, var(--ui-jade) 10%, var(--ui-surface));
    border-color: color-mix(in srgb, var(--ui-jade) 45%, transparent);
  }
  /* #48 乡侯府地块：暗金锚点，全景图里一眼认出中枢 */
  .plot-manor {
    background: color-mix(in srgb, var(--ui-gold) 14%, var(--ui-surface));
    border-color: color-mix(in srgb, var(--ui-gold) 60%, transparent);
  }
  .plot-manor .plot-name {
    font-size: 15px;
  }
  /* 图例 */
  .plot-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
  }
  .legend-item {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--ui-ink-sub);
  }
  .sw {
    width: 14px;
    height: 14px;
    border-radius: 3px;
    flex: 0 0 auto;
  }
  .sw-locked {
    border: 1px dashed var(--ui-line);
  }
  .sw-open {
    border: 1px dashed var(--ui-line-strong);
  }
  /* 图例小样要比地块本身更显眼一档，否则 14px 方块缩到几乎看不见 */
  .sw-built {
    background: color-mix(in srgb, var(--ui-jade) 25%, var(--ui-surface));
    border: 1px solid color-mix(in srgb, var(--ui-jade) 55%, transparent);
  }
  .sw-building {
    background: linear-gradient(
      to right,
      color-mix(in srgb, var(--ui-jade) 25%, var(--ui-surface)) 55%,
      var(--ui-surface) 55%
    );
    border: 1px solid color-mix(in srgb, var(--ui-jade) 55%, transparent);
  }
  .sw-manor {
    background: color-mix(in srgb, var(--ui-gold) 25%, var(--ui-surface));
    border: 1px solid color-mix(in srgb, var(--ui-gold) 60%, transparent);
  }
  /* 从全景图跳过来的那一行：短暂金框，2.4 秒后自己消失 */
  .build-focus {
    border-radius: 8px;
    outline: 1px solid var(--ui-line-strong);
    outline-offset: 6px;
  }

  @media (max-width: 720px) {
    .zone {
      padding: 18px;
    }
    .build-row,
    .chain-row {
      flex-direction: column;
      gap: 8px;
    }
    .build-acts,
    .chain-acts {
      align-items: flex-start;
      text-align: left;
    }
    .stat {
      min-width: calc(50% - 14px);
    }
    /* 手机：地块放弃绝对格位，两列自动流（乡侯府的 2×2 也跟着收成 1×1） */
    .estate-map {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .plot {
      grid-area: auto !important;
    }
  }
</style>
