<template>
  <n-layout>
    <n-layout-content>
      <div class="page-stack">
        <!-- 未解锁：锁态占位（《模块解锁方针》§一，不许隐藏入口） -->
        <section v-if="!unlocked" class="zone">
          <div class="zone-head">
            <span class="zone-title">🔒 飞鹰门 · 内政</span>
          </div>
          <div class="zone-body">
            <div v-for="row in checklist" :key="row.label" class="check-row">
              <span class="check-dot" :class="{ done: row.done }">{{ row.done ? '✓' : '·' }}</span>
              <span>{{ row.label }}</span>
              <span class="hint">当前：{{ row.current }}</span>
            </div>
            <span class="hint">解锁后：贡献点任务 / 飞鹰阁兑换。</span>
          </div>
        </section>

        <!-- 门主议事：弹窗只报「有事开会」，玩法说明进页面后再讲一次。
             2026-12-25：只在「任务」页显示（解锁后默认落点，仍看得见）；
             切到飞鹰阁 / 内政时不再跟着顶在页首（原先 v-if="unlocked" 三页签常驻）。 -->
        <section v-if="unlocked && tab === 'task'" class="zone">
          <div class="zone-head">
            <span class="zone-title">门主议事</span>
          </div>
          <div class="zone-body">
            <p class="council-lead">
              门主召集众位太保齐聚议事堂。飞鹰门自此开张，门中差使按贡献点记功。
            </p>
            <p class="council-line">
              接取任务可换 <strong>贡献点</strong>；新手任务交上探索来的废料，当场换贡献点。
            </p>
            <p class="council-line">
              练气四层起开放<strong>飞鹰阁</strong>，用贡献点换功法与物资。职位越高俸禄越高，
              俸禄按月发放，其中 10% 累积为可提现额度。
            </p>
          </div>
        </section>

        <!-- 2026-12-24：老九订货进度前置到飞鹰门页顶，不必滚到飞鹰阁底部；
             2026-12-25：改为只挂在「飞鹰阁」页 —— 任务 / 内政页不再跟着显示。
             到货款不进背包、不受月刷影响，先摆在「已到货」区等玩家收取。 -->
        <section
          v-if="unlocked && vaultUnlocked && tab === 'vault'"
          class="zone"
          :class="{ 'broker-claimable': !!brokerDelivery }"
        >
          <div class="zone-head">
            <span class="zone-title">老九带货 · 订货进度</span>
            <n-tag v-if="brokerDelivery" size="small" type="warning" :bordered="false">
              已到货待领取
            </n-tag>
            <n-tag v-else-if="broker" size="small" :bordered="false">在途</n-tag>
          </div>
          <div v-if="brokerDelivery" class="zone-body">
            <div class="vault-head">已到货，等你收取</div>
            <div class="task-row">
              <div class="task-main">
                <div class="task-title">
                  <strong>{{ brokerDelivery.displayName }}</strong>
                  <n-tag v-if="brokerDelivery.category" size="small" :bordered="false">
                    {{ brokerDelivery.category }}
                  </n-tag>
                  <n-tag size="small" :bordered="false">{{ brokerDelivery.tier }} 阶</n-tag>
                  <span class="reward">{{ brokerDelivery.price }} 贡献点</span>
                </div>
                <span class="hint">
                  {{ brokerDelivery.gap > 0
                    ? `到货已补 ${brokerDelivery.gap} 点`
                    : brokerDelivery.gap < 0
                      ? `到货已退 ${-brokerDelivery.gap} 点`
                      : '按预扣结清' }}
                  · 本区不受每月刷新影响
                </span>
              </div>
              <div class="task-actions">
                <n-button size="small" type="primary" @click="onClaimDelivery">收货</n-button>
              </div>
            </div>
          </div>
          <div class="zone-body broker-block">
            <div class="vault-head">老九订货 · 预扣 500 贡献点 / 一单</div>
            <template v-if="!broker">
              <span class="hint">
                下单后老九亮出几个标签，你选一个；一个「飞鹰门月」后必带回 1 件带该标签的货，
                按货架价 ×2 多退少补。
              </span>
              <div class="task-actions">
                <n-button size="small" :disabled="!!brokerDelivery" @click="onOrderBroker">
                  向老九下单
                </n-button>
              </div>
              <span v-if="brokerDelivery" class="hint">先把上面那件货收了，才能下新单。</span>
            </template>
            <template v-else-if="!broker.chosenTag">
              <span class="hint">选一个标签锁定，老九必带回带该标签的 1 件货：</span>
              <div class="task-actions">
                <n-button
                  v-for="tag in broker.tags"
                  :key="tag"
                  size="small"
                  @click="onChooseTag(tag)"
                >
                  {{ tag }}
                </n-button>
              </div>
            </template>
            <template v-else>
              <span class="hint">
                已锁定「{{ broker.chosenTag }}」· 老九还在路上（{{ brokerCountdown }}）
              </span>
              <span v-if="broker.gap > 0" class="hint">
                到货需补 {{ broker.gap }} 贡献点（当前持有
                {{ Math.round(Number(faction.contribution) || 0).toLocaleString() }}）
              </span>
              <span v-else-if="broker.gap < 0" class="hint">
                到货退还 {{ -broker.gap }} 贡献点
              </span>
            </template>
          </div>
        </section>

        <!-- 2026-12-05：飞鹰门拆三段二级页签（任务 / 飞鹰阁 / 内政）。
             页签已上移到导航第二行（MainNav），页内这条只负责切面板，nav 藏掉。
             未解锁时只显示上面的解锁清单（MainNav 第二行不渲染）。 -->
        <n-tabs v-if="unlocked" v-model:value="tab" type="line" class="faction-tabs">
          <n-tab-pane name="task" tab="任务">
          <!-- ============ 2. 任务货架 ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">任务货架</span>
              <span class="hint">
                普通任务 {{ weekRefreshIn }} 后刷新 · 困难任务 {{ monthRefreshIn }} 后刷新
              </span>
            </div>
            <div class="zone-body">
              <div v-if="!openTasks.length" class="empty">本周没有可接的任务，等下一次刷新。</div>
              <div v-for="task in openTasks" :key="task.id" class="task-row">
                <div class="task-main">
                  <div class="task-title">
                    <strong>{{ task.name }}</strong>
                    <n-tag
                      size="small"
                      :bordered="false"
                      :type="task.difficulty === 'hard' ? 'warning' : 'default'"
                    >
                      {{ task.difficulty === 'hard' ? '困难' : '普通' }}
                    </n-tag>
                    <n-tag size="small" :bordered="false">{{ kindNameOf(task.kind) }}</n-tag>
                    <span class="reward">+{{ task.reward }} 贡献点</span>
                  </div>
                  <span class="hint">{{ requirementTextOf(task) }}</span>
                  <div
                    v-if="collectStocks[task.id]"
                    class="collect-stock"
                    :class="{ short: collectStocks[task.id].short > 0 }"
                  >
                    <span v-if="collectStocks[task.id].short > 0">
                      背包已有 {{ collectStocks[task.id].have }} / {{ collectStocks[task.id].count }} 件，
                      还差 {{ collectStocks[task.id].short }} 件
                    </span>
                    <span v-else>
                      背包已有 {{ collectStocks[task.id].have }} / {{ collectStocks[task.id].count }} 件，可交付
                    </span>
                    <span v-if="collectStocks[task.id].short > 0" class="hint">
                      {{ collectStocks[task.id].hint }}
                    </span>
                  </div>
                </div>
                <div class="task-actions">
                  <n-select
                    v-if="task.kind === 'garrison'"
                    v-model:value="garrisonPick[task.id]"
                    multiple
                    size="small"
                    class="garrison-select"
                    :max-tag-count="2"
                    :options="garrisonOptions"
                    placeholder="选择驻扎子嗣"
                  />
                  <n-button
                    size="small"
                    type="primary"
                    :disabled="task.kind !== 'collect' && !canAccept"
                    @click="onAccept(task)"
                  >
                    {{ task.kind === 'collect' ? '交付' : '接取' }}
                  </n-button>
                </div>
              </div>
            </div>
          </section>

          <!-- ============ 3. 进行中 ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">进行中</span>
              <span class="hint">同时最多 {{ maxAccepted }} 个 · 放弃无惩罚</span>
            </div>
            <div class="zone-body">
              <div v-if="!activeTasks.length" class="empty">没有进行中的任务。</div>
              <div v-for="task in activeTasks" :key="task.id" class="task-row">
                <div class="task-main">
                  <div class="task-title">
                    <strong>{{ task.name }}</strong>
                    <n-tag size="small" :bordered="false">{{ kindNameOf(task.kind) }}</n-tag>
                    <span class="reward">+{{ task.reward }} 贡献点</span>
                  </div>
                  <span class="hint">
                    剩余 {{ countdownOf(task) }}
                    <template v-if="task.assignees && task.assignees.length">
                      · 驻扎：{{ assigneeNamesOf(task) }}
                    </template>
                  </span>
                </div>
                <div class="task-actions">
                  <n-button size="small" quaternary @click="onAbandon(task)">放弃</n-button>
                </div>
              </div>
            </div>
          </section>

          <!-- ============ 3.5 最近战报（B10 杀怪逐层推）============ -->
          <section v-if="recentReports.length" class="zone">
            <div class="zone-head">
              <span class="zone-title">最近战报</span>
              <span class="hint">
                第 1~{{ combatFloors }} 层 · 血量跨层继承 · 回血丹自动服 · 任一层战败即整趟失败
              </span>
            </div>
            <div class="zone-body">
              <div v-for="task in recentReports" :key="task.id" class="report-block">
                <div class="task-title">
                  <strong>{{ task.name }}</strong>
                  <n-tag size="small" :bordered="false" :type="task.status === 'done' ? 'success' : 'error'">
                    {{ task.status === 'done' ? '通关' : '失手' }}
                  </n-tag>
                  <span v-if="task.status === 'done'" class="reward">+{{ task.reward }} 贡献点</span>
                  <span v-else class="hint">仍扣 1 游戏天 · 无贡献点</span>
                </div>
                <div v-for="row in task.report" :key="row.floor" class="report-row">
                  <span class="report-floor">第 {{ row.floor }} 层</span>
                  <span class="report-enemy">{{ row.enemyName }}</span>
                  <n-tag size="tiny" :bordered="false" :type="row.win ? 'success' : 'error'">
                    {{ row.win ? '胜' : '败' }}
                  </n-tag>
                  <span class="hint">
                    {{ row.rounds }} 回合 · 余血 {{ row.hpPct }}%
                    <template v-if="row.pills"> · 回血丹 ×{{ row.pills }}</template>
                  </span>
                </div>
              </div>
            </div>
          </section>
          </n-tab-pane>

          <n-tab-pane name="vault" tab="飞鹰阁">
          <!-- ============ 5. 飞鹰阁（2026-11-06 B8-b：秘库 + 大库合并）============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">飞鹰阁</span>
              <!-- #41：飞鹰阁页签内直接可见当前贡献点，不必切回「内政」页看概况 -->
              <n-tag v-if="vaultUnlocked" size="small" :bordered="false">
                当前贡献点 {{ Math.round(Number(faction.contribution) || 0).toLocaleString() }}
              </n-tag>
              <template v-if="vaultUnlocked">
                <span class="hint">
                  <template v-if="vaultArtPoolEmpty">本段位心法已全部学完，暂不可手动刷新</template>
                  <template v-else>每月自动换货（{{ monthRefreshIn }} 后）· 下次手动刷新 {{ vaultRefreshCost }} 点</template>
                </span>
                <n-button size="small" :disabled="vaultArtPoolEmpty" @click="onManualRefresh">手动刷新</n-button>
              </template>
              <n-tag v-else size="small" type="warning" :bordered="false">
                🔒 练气 4 层开放
              </n-tag>
            </div>
            <div v-if="vaultUnlocked" class="zone-body">
              <!-- 入门心得（#4 批次 2）：没入门的艺在这里兜底，每周限 1 本、直接解锁；已解锁 / 本周已买满的直接下架不显示 -->
              <template v-if="vaultEntryManuals.length">
                <div class="vault-head">入门心得 · 每周限 1 本</div>
                <div v-for="manual in vaultEntryManuals" :key="manual.art" class="task-row">
                  <div class="task-main">
                    <div class="task-title">
                      <strong>《{{ manual.name }}》</strong>
                      <n-tag size="small" :bordered="false">{{ artLabelOf(manual.art) }}</n-tag>
                      <span class="reward">{{ manual.price }} 贡献点</span>
                    </div>
                    <span class="hint">换得后直接解锁该艺；首通对应探索图也会送一本。</span>
                  </div>
                  <div class="task-actions">
                    <n-button size="small" type="primary" @click="onBuyEntryManual(manual)">
                      贡献点换取
                    </n-button>
                  </div>
                </div>
              </template>

              <div class="vault-head">功法栏 · 2 个库位（心法整本）</div>
              <div v-if="!vaultArts.length" class="empty">这一批没有可换的功法（都学过了）。</div>
              <div v-for="entry in vaultArts" :key="entry.id" class="task-row">
                <div class="task-main">
                  <div class="task-title">
                    <strong>《{{ entry.art?.name || entry.artId }}》</strong>
                    <n-tag v-if="entry.focus" size="small" type="warning" :bordered="false">
                      门主推荐
                    </n-tag>
                    <n-tag size="small" :bordered="false">{{ gradeNameOf(entry.art?.grade) }}</n-tag>
                    <span class="reward">{{ entry.price }} 贡献点</span>
                  </div>
                  <span class="hint">{{ entry.art?.description }}</span>
                </div>
                <div class="task-actions">
                  <n-button
                    size="small"
                    type="primary"
                    :disabled="entry.sold || entry.learned"
                    @click="onBuyArt(entry)"
                  >
                    {{ entry.sold ? '已换走' : entry.learned ? '已学会' : '贡献点换取' }}
                  </n-button>
                </div>
              </div>

              <div class="vault-head">物资栏 · 6 个库位（灵器 / 灵兽 / 灵植）</div>
              <div v-if="!vaultGoods.length" class="empty">这一批的货都被换走了，等下次刷新。</div>
              <div v-for="entry in vaultGoods" :key="entry.id" class="task-row">
                <div class="task-main">
                  <div class="task-title">
                    <strong>{{ entry.item?.name || entry.baseId }}</strong>
                    <n-tag size="small" :bordered="false">{{ entry.category }}</n-tag>
                    <n-tag size="small" :bordered="false">{{ entry.tier }} 阶</n-tag>
                    <span class="reward">{{ entry.price }} 贡献点</span>
                  </div>
                  <span class="hint">
                    本命契合 {{ Math.round((entry.fit || 0) * 100) }}%
                  </span>
                </div>
                <div class="task-actions">
                  <n-button
                    size="small"
                    type="primary"
                    :disabled="entry.sold"
                    @click="onBuyGoods(entry)"
                  >
                    {{ entry.sold ? '已换走' : '贡献点换取' }}
                  </n-button>
                </div>
              </div>
            </div>
            <div v-else class="zone-body">
              <span class="hint">突破练气四层后开放。每月 8 个库位全部重随。</span>
            </div>
          </section>
          </n-tab-pane>

          <n-tab-pane name="affairs" tab="内政">
          <!-- ============ 1. 概况 ============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">飞鹰门 · 内政</span>
              <n-tag size="small" :bordered="false">贡献点任务</n-tag>
              <n-tag v-if="!vaultUnlocked" size="small" type="warning" :bordered="false">
                飞鹰阁：练气四层开放
              </n-tag>
            </div>
            <div class="zone-body">
              <div class="stat-row">
                <div class="stat">
                  <span class="k">贡献点</span>
                  <span class="v">{{ Math.round(Number(faction.contribution) || 0).toLocaleString() }}</span>
                </div>
                <div class="stat">
                  <span class="k">累计获得</span>
                  <span class="v">{{ Math.round(Number(faction.contributionTotal) || 0).toLocaleString() }}</span>
                </div>
                <div class="stat">
                  <span class="k">职位</span>
                  <span class="v">{{ salaryRank.name }} · {{ salaryMonthlyStone2 }} 二阶/月</span>
                  <span class="sub">
                    {{ salaryNextRankGap > 0 ? `距下一级还差 ${salaryNextRankGap} 累计` : '已到顶' }}
                  </span>
                </div>
                <div class="stat">
                  <span class="k">可提现</span>
                  <span class="v">{{ salaryWithdrawable }} 二阶</span>
                  <span class="sub">
                    俸禄的 10%，累积后可随时提现
                    <n-button
                      v-if="salaryWithdrawable > 0"
                      size="tiny"
                      type="primary"
                      text
                      @click="onWithdraw"
                    >
                      提现
                    </n-button>
                  </span>
                </div>
                <div class="stat">
                  <span class="k">进行中</span>
                  <span class="v">{{ activeTasks.length }} / {{ maxAccepted }}</span>
                </div>
                <div class="stat">
                  <span class="k">本月产出</span>
                  <span class="v">≈ 690</span>
                  <span class="sub">3 普通/周 × 30 + 3 困难/月 × 100</span>
                </div>
              </div>
            </div>
          </section>

          <!-- ============ 4. 剧情任务线（灵地解锁，P56-b；22-B 改「到境界接取 → 剧情 BOSS 战 → 胜利解锁」）============ -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">门派剧情 · 灵地</span>
              <span class="hint">四步走完，九处灵地全部收回 · 到境界即可接取（不耗贡献点），接下后去秘境迎战 BOSS</span>
            </div>
            <div class="zone-body">
              <div v-for="q in storyQuests" :key="q.id" class="task-row">
                <div class="task-main">
                  <div class="task-title">
                    <strong>{{ q.step }}. {{ q.name }}</strong>
                    <n-tag size="small" :bordered="false" :type="storyStatusTagType(q.status)">
                      {{ storyStatusLabel(q) }}
                    </n-tag>
                  </div>
                  <span class="hint">{{ q.desc }}</span>
                  <span class="hint">解锁：{{ landNamesOf(q.lands) }}</span>
                </div>
                <div class="task-actions">
                  <template v-if="q.status === 'locked'">
                    <span class="hint">还差 {{ q.levelGap }} 层</span>
                    <n-button size="small" type="primary" disabled>未到境界</n-button>
                  </template>
                  <template v-else-if="q.status === 'ready'">
                    <n-button size="small" type="primary" @click="onAcceptStory(q)">
                      接下任务
                    </n-button>
                  </template>
                  <template v-else-if="q.status === 'accepted'">
                    <n-button size="small" type="primary" @click="goDungeon">去整备</n-button>
                    <n-button size="small" quaternary @click="onAbandonStory(q)">放弃</n-button>
                  </template>
                  <template v-else-if="q.status === 'fighting'">
                    <n-button size="small" type="primary" @click="goDungeon">继续战斗</n-button>
                  </template>
                  <template v-else>
                    <n-button size="small" disabled>已胜利</n-button>
                  </template>
                </div>
              </div>
            </div>
          </section>

          <!-- ============ 5. 流水 ============ -->
          <section v-if="faction.log.length" class="zone">
            <div class="zone-head">
              <span class="zone-title">飞鹰门流水</span>
            </div>
            <div class="zone-body">
              <div v-for="(row, index) in faction.log" :key="index" class="log-row">
                <span class="log-time">{{ formatGameDate(row.at) }}</span>
                <span>{{ row.text }}</span>
              </div>
            </div>
          </section>
          </n-tab-pane>
        </n-tabs>
      </div>
    </n-layout-content>
    <!-- 飞鹰阁开张（2026-12-03 A2 阶段 4）：首次进入已解锁的飞鹰阁弹一次，不暂停时钟 -->
    <GuideHintModal
      v-model:show="vaultIntroOpen"
      title="飞鹰阁 · 开张"
      :paragraphs="vaultIntroParagraphs"
    />
  </n-layout>
</template>

<script setup>
  import { computed, onUnmounted, reactive, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { useMessage } from 'naive-ui'
  import { usePlayerStore } from '../stores/player'
  import { useUiStore } from '../stores/ui'
  import GuideHintModal from '../components/GuideHintModal.vue'
  import { HINT_FACTION_VAULT } from '../plugins/uiHints'
  import {
    FACTION_TUNING,
    collectStockViewOf,
    refreshRemainingOf,
    taskRemainingSecondsOf
  } from '../plugins/faction'
  import { unitsOf } from '../plugins/stacks'
  import { ART_LABELS } from '../plugins/arts'
  import { SPIRIT_LAND_MAP } from '../plugins/cultivationData'
  import { getRealmName } from '../plugins/realm'
  import { formatGameDate, formatRealCountdown } from '../plugins/dayDate'
  import { formatSpiritual } from '../plugins/currency'
  import { emitResourceShortage } from '../plugins/notice'

  const playerStore = usePlayerStore()
  const uiStore = useUiStore()
  const message = useMessage()
  const router = useRouter()

  /** 二级页签（2026-12-05）：导航第二行与页面共用同一份 uiStore，不换路由 */
  const tab = computed({
    get: () => uiStore.subTab.faction,
    set: value => uiStore.setSubTab('faction', value)
  })

  /**
   * 失败提示 + 资源不足引导（2026-11-22 S2）。
   * 飞鹰门的失败几乎都是「贡献点不够」或「材料不够」，按文案分流；
   * 其余失败（冷却、货架已空、内宅满）只发短提示。
   */
  const warnFactionFailure = result => {
    const detail = result?.message || '操作失败'
    message.warning(detail)
    if (/贡献点不足/.test(detail)) emitResourceShortage({ resource: 'contribution', detail })
    else if (/材料不足/.test(detail)) {
      // #38 材料横幅细化（2026-12-23）：交物品缺料时带上品类 / 阶位 / 现有与差额
      emitResourceShortage({
        resource: 'material',
        detail,
        material: result?.shortage?.scene === 'collect' ? result.shortage : null
      })
    }
  }

  const faction = computed(() => playerStore.faction)
  const unlocked = computed(() => playerStore.factionUnlocked)
  const vaultUnlocked = computed(() => playerStore.vaultUnlocked)
  /**
   * 飞鹰阁开张（2026-12-03 A2 阶段 4，归「说明文案 · 首次进入」）：
   * 首次进入已解锁的飞鹰阁弹一次，**不暂停时钟**、可关。
   * 老档已在读档归一化里静默置 true ⇒ 必须等 `sessionHydrated` 再判，
   * 否则读档前默认的空表会让老玩家也弹一次。
   */
  const vaultIntroOpen = ref(false)
  const vaultIntroParagraphs = [
    '老九把账本往桌上一摊：「飞鹰阁开张。门中大库的旧货都在这儿，要什么，开单子，我按实惠价给你淘。',
    '定金先付——别回头又有人说我贪了财货。」'
  ]
  watch(
    () => [playerStore.sessionHydrated, unlocked.value, vaultUnlocked.value],
    ([hydrated, factionOpen, vaultOpen]) => {
      // 页面本身还锁着（乡侯府没建）就不算「进入飞鹰阁页内区」，
      // 等 `factionUnlocked` 与 `vaultUnlocked` 都为真再说。
      if (!hydrated || !factionOpen || !vaultOpen) return
      if (playerStore.hasSeenHint(HINT_FACTION_VAULT)) return
      playerStore.markHintSeen(HINT_FACTION_VAULT)
      vaultIntroOpen.value = true
    },
    { immediate: true }
  )
  const checklist = computed(() => playerStore.factionChecklist)
  const openTasks = computed(() => playerStore.factionOpenTasks)
  /**
   * #38 交物品就地应答（2026-12-23）：货架上的交物品任务直接报「背包已有 / 所需」，
   * 缺料时就地给补料路径（不等到点交付失败才弹横幅）。纯展示，不拦按钮。
   */
  const collectStocks = computed(() =>
    Object.fromEntries(
      openTasks.value
        .filter(task => task.kind === 'collect')
        .map(task => [task.id, collectStockViewOf(playerStore.items || [], task.requirements, unitsOf)])
    )
  )
  const activeTasks = computed(() => playerStore.factionActiveTasks)
  const canAccept = computed(() => playerStore.factionCanAccept)
  const maxAccepted = FACTION_TUNING.maxAccepted
  const combatFloors = FACTION_TUNING.combatFloors
  /**
   * 最近战报（B10）：杀怪任务结算后把逐层流水挂在 `task.report` 上。
   * 已完成/失败的任务会进 `faction.tasks` 的历史段（下次周月刷新只留 10 条），
   * 这里按到期时刻倒序取最近 3 条 —— 不另建存储字段。
   */
  const recentReports = computed(() => {
    const list = (faction.value?.tasks || []).filter(
      t => t.kind === 'combat' && Array.isArray(t.report) && t.report.length
    )
    return [...list].sort((a, b) => (Number(b.dueAt) || 0) - (Number(a.dueAt) || 0)).slice(0, 3)
  })

  /** 职位 / 俸禄（B8-b）：累计贡献点升职；10% 累积为可提现额度 */
  const salaryRank = computed(() => playerStore.salaryRank)
  const salaryMonthlyStone2 = computed(() => playerStore.salaryMonthlyStone2)
  const salaryNextRankGap = computed(() => playerStore.salaryNextRankGap)
  const salaryWithdrawable = computed(() => playerStore.salaryWithdrawable)

  const onWithdraw = () => {
    const result = playerStore.withdrawSalary()
    if (!result.ok) {
      message.warning(result.message || '无法提现')
      return
    }
    message.success(`已提现 ${result.stone2} 二阶灵石（${formatSpiritual(result.stone1)}）`)
  }

  /**
   * 飞鹰门按**现实时间**刷新，倒计时必须每秒走一格 ——
   * 存档里的 `realSeconds` 只在日结钩子推进（练气 96 秒 / 筑基 4 秒一次），
   * 所以这里挂一个 1 秒的心跳，读 `factionLiveRealSeconds`（它会把墙钟零头补上）。
   */
  const nowTick = ref(Date.now())
  const ticker = setInterval(() => {
    nowTick.value = Date.now()
  }, 1000)
  onUnmounted(() => clearInterval(ticker))

  const liveSeconds = computed(() => {
    void nowTick.value
    return playerStore.factionLiveRealSeconds
  })
  // 现实秒 → `分:秒`，必须走 formatRealCountdown（分钟档的 formatDuration 一分钟才动一格）
  const weekRefreshIn = computed(() =>
    formatRealCountdown(refreshRemainingOf('normal', liveSeconds.value))
  )
  const monthRefreshIn = computed(() =>
    formatRealCountdown(refreshRemainingOf('hard', liveSeconds.value))
  )

  /** 剧情任务线（P56-b）—— 灵地的唯一获取途径；22-B 起改「接取 → 秘境剧情 BOSS 战 → 胜利解锁」 */
  const storyQuests = computed(() => playerStore.storyQuestView)
  const realmNameOf = level => getRealmName(level).name
  const landNamesOf = ids => ids.map(id => SPIRIT_LAND_MAP[id]?.name || id).join(' / ')

  const storyStatusLabel = q => {
    if (q.status === 'done') return '已胜利'
    if (q.status === 'fighting') return '战斗中'
    if (q.status === 'accepted') return '已接取'
    if (q.status === 'ready') return '可接取'
    return `需 ${realmNameOf(q.minInnerLevel)}`
  }
  const storyStatusTagType = status =>
    status === 'done' ? 'success' : status === 'fighting' ? 'warning' : status === 'accepted' ? 'info' : 'default'

  /** 去秘境页整备/继续剧情战 */
  const goDungeon = () => router.push('/dungeon')

  const onAcceptStory = q => {
    const result = playerStore.acceptStoryQuest(q.id)
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法接取' })
      return
    }
    message.success(`接下「${q.name}」，去秘境整备迎战 BOSS`)
    router.push('/dungeon')
  }

  const onAbandonStory = q => {
    const result = playerStore.abandonStoryQuest()
    if (!result.ok) {
      message.warning(result.message || '无法放弃')
      return
    }
    message.success(`已放弃「${q.name}」，可随时回来再接`)
  }

  const vaultArts = computed(() => playerStore.vaultArtsView)
  const vaultGoods = computed(() => playerStore.vaultGoodsView)
  const vaultEntryManuals = computed(() => playerStore.vaultEntryManualsView)
  const vaultRefreshCost = computed(() => playerStore.vaultManualRefreshCost)
  const vaultArtPoolEmpty = computed(() => playerStore.vaultArtPoolEmpty)

  const gradeNameOf = grade =>
    grade === 'foundation' ? '筑基级' : grade === 'core' ? '金丹级' : '练气篇'
  const artLabelOf = art => ART_LABELS[art] || art

  const onManualRefresh = () => {
    const result = playerStore.manualRefreshVault()
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法刷新' })
      return
    }
    message.success(`货架已刷新，-${result.cost} 贡献点`)
  }

  const onBuyArt = entry => {
    const result = playerStore.buyVaultArt(entry.id)
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法换取' })
      return
    }
    message.success(`已换得《${result.name}》`)
  }

  const broker = computed(() => playerStore.faction?.vault?.broker || null)
  // 老九已到货、待收取（2026-11-10）：到货不进背包，先摆在这里让玩家看得见
  const brokerDelivery = computed(() => playerStore.brokerDeliveryView)

  const onClaimDelivery = () => {
    const result = playerStore.claimBrokerDelivery()
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法收货' })
      return
    }
    message.success(`已收入背包：「${result.name}」`)
  }
  const brokerCountdown = computed(() => {
    if (!broker.value) return ''
    const left = Math.max((Number(broker.value.readyAt) || 0) - liveSeconds.value, 0)
    return left > 0 ? formatRealCountdown(left) : '即将到货'
  })

  const onOrderBroker = () => {
    const result = playerStore.orderBroker()
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法下单' })
      return
    }
    message.success('已下单（预扣 500 点），选一个标签锁定')
  }

  const onChooseTag = tag => {
    const result = playerStore.chooseBrokerTag(tag)
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法锁定' })
      return
    }
    const tail =
      result.gap > 0 ? `，到货需补 ${result.gap} 点` : result.gap < 0 ? `，到货退 ${-result.gap} 点` : ''
    message.success(`已请老九留「${result.name}」${tail}`)
  }

  const onBuyGoods = entry => {
    const result = playerStore.buyVaultGoods(entry.id)
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法换取' })
      return
    }
    message.success(`已换得「${result.name}」，已放进背包`)
  }

  /** 入门心得（#4 批次 2）：每周 1 本，买入即解锁该艺 */
  const onBuyEntryManual = entry => {
    const result = playerStore.buyEntryManual(entry.art)
    if (!result.ok) {
      warnFactionFailure({ message: result.message || '无法换取' })
      return
    }
    message.success(`已换得《${result.name}》，百艺已解锁`)
  }

  /** 驻扎人选（每个任务单独记一份选择） */
  const garrisonPick = reactive({})
  const garrisonOptions = computed(() =>
    playerStore.factionGarrisonCandidates.map(child => ({
      // 境界名走 getRealmName：11 层起是筑基，别再硬拼「练气N层」
      label: `${child.name} · ${realmNameOf(child.realmLevel)}`,
      value: child.id
    }))
  )

  const kindNameOf = kind =>
    kind === 'collect' ? '交物品' : kind === 'combat' ? '杀怪' : '驻扎'

  const requirementTextOf = task => {
    const req = task.requirements || {}
    if (task.kind === 'collect') {
      return `交付 ${req.category} · ${req.tierMin}~${req.tierMax} 阶 · ${req.count} 件（当场结算）`
    }
    if (task.kind === 'garrison') {
      return `派 ${req.count} 名${realmNameOf(req.minRealmLevel)}以上子嗣 · ${task.days} 游戏天`
    }
    return `桂冈 + 3 名子嗣 + 出战灵宠出行 · 5 层微型副本 · ${task.days} 游戏天`
  }

  // 飞鹰门的时间轴是**现实秒**（96 秒 = 一游戏天），所以倒计时走 `formatRealCountdown`
  // （分:秒，每秒动一格）；`formatCountdown` 是游戏内 15 分档、`formatDuration` 是分钟档，
  // 拿后两者显示现实秒会「一分钟才动一次」。
  const countdownOf = task => {
    const left = taskRemainingSecondsOf(task, liveSeconds.value)
    return left > 0 ? formatRealCountdown(left) : '即将结算'
  }

  const assigneeNamesOf = task => {
    const list = playerStore.offspring?.list || []
    return (task.assignees || [])
      .map(id => list.find(c => c.id === id)?.name)
      .filter(Boolean)
      .join('、')
  }

  const onAccept = task => {
    const assignees = task.kind === 'garrison' ? [...(garrisonPick[task.id] || [])] : []
    const result = playerStore.acceptFactionTask(task.id, { assignees })
    if (!result.ok) {
      warnFactionFailure(result)
      return
    }
    if (task.kind === 'garrison') delete garrisonPick[task.id]
    message.success(result.completed ? `交付完成，+${result.reward} 贡献点` : '已接取')
  }

  const onAbandon = task => {
    const result = playerStore.abandonFactionTask(task.id)
    if (!result.ok) message.warning(result.message || '无法放弃')
  }
</script>

<style scoped>
  /* 2026-12-05：三个二级页签的 pane 内保持页面原来的 24px 纵向间距；
     页签条已上移到导航第二行，页内 nav 藏掉（同 InnerCourt / Arts）。 */
  .faction-tabs :deep(.n-tabs-nav) {
    display: none;
  }
  .faction-tabs :deep(.n-tab-pane) {
    display: flex;
    flex-direction: column;
    gap: 24px;
    /* 2026-12-25：Naive UI 页签默认 `--n-pane-padding` = `12px 0 0 0`，页签条藏掉后这 12px
       变成看不见的顶边距。任务 / 飞鹰阁两页首框（门主议事 / 老九订货）已移到 n-tabs 之外
       直接贴页顶，内政页首框仍在 pane 里 ⇒ 比另外两页低 12px、顶端不对齐。整块清零。 */
    padding: 0;
  }

  /* 页面骨架原子（与 Estate / InnerCourt 同款；这三页重复，将来一并收进 ui.css） */
  /* 2026-11-19 零散 #7b：`.page-stack` / `.zone*` 的整份副本已删 ——
     真源在 `src/styles/ui.css`（《UI 视觉规范》§四.13：scoped 副本会盖掉全局版）。
     这里只留本页自己的业务样式。 */
  .hint {
    font-size: 13px;
    line-height: 1.6;
    color: var(--ui-ink-sub);
  }
  .council-lead,
  .council-line {
    margin: 0;
    font-size: 13px;
    line-height: 1.8;
  }
  .council-lead {
    color: var(--ui-ink);
  }
  .council-line {
    color: var(--ui-ink-sub);
  }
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

  .check-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0;
  }
  .check-dot {
    width: 16px;
    text-align: center;
    color: var(--ui-ink-sub);
  }
  .check-dot.done {
    color: var(--ui-jade);
  }
  .task-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 14px;
    border-bottom: 1px dashed var(--ui-line);
  }
  .task-row:last-of-type {
    border-bottom: none;
    padding-bottom: 0;
  }
  .task-main {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1 1 auto;
    min-width: 0;
  }
  .task-title {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  /* #38 交物品就地应答：够 / 缺两态靠左侧色条区分，缺料时补料路径直接排在下面 */
  .collect-stock {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-left: 10px;
    border-left: 2px solid var(--ui-line);
    font-size: 13px;
    line-height: 1.6;
    color: var(--ui-ink-sub);
  }
  .collect-stock.short {
    border-left-color: var(--ui-gold);
    color: var(--ui-ink);
  }
  .task-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
  }
  /* 驻扎任务的子嗣选择器：桌面定宽，窄屏跟行动区一起换行铺满（见下方 @media）。
     ⚠ 别改回内联 style —— 内联样式赢不过媒体查询，窄屏就没法收窄了。 */
  .garrison-select {
    min-width: 200px;
  }
  .reward {
    color: var(--ui-gold);
    font-weight: 600;
  }
  .empty {
    padding: 4px 0;
    font-size: 13px;
    color: var(--ui-ink-sub);
  }
  /* 最近战报（B10）：一条任务一组，组内按层一行 */
  .report-block + .report-block {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px dashed var(--ui-line);
  }
  .report-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 2px 0 2px 12px;
    font-size: 13px;
    color: var(--ui-ink);
  }
  .report-floor {
    flex: none;
    width: 52px;
    color: var(--ui-ink-sub);
  }
  .report-enemy {
    flex: none;
  }
  .broker-block {
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px dashed var(--ui-line);
  }
  .zone.broker-claimable {
    border-color: var(--ui-gold);
  }
  .vault-head {
    margin-top: 6px;
    font-size: 14px;
    font-weight: 700;
    color: var(--ui-ink);
  }
  .log-row {
    display: flex;
    gap: 12px;
    padding: 3px 0;
    font-size: 13px;
  }
  .log-time {
    color: var(--ui-ink-fade);
    flex: none;
  }

  /* 窄屏（手机）：任务行改上下排 —— 原来「左边说明 + 右边选择器/按钮」横向排，
     选完子嗣后标签把选择器撑宽，`.task-actions { flex: none }` 不缩，按钮直接被
     `.zone { overflow: hidden }` 裁掉，接不了驻扎任务（2026-11-04 实测）。
     与 Estate.vue 同一断点、同一手法。 */
  @media (max-width: 720px) {
    .zone {
      padding: 18px;
    }
    .task-row {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }
    .task-actions {
      width: 100%;
      flex-wrap: wrap;
    }
    .garrison-select {
      min-width: 0;
      width: 100%;
    }
    .stat {
      min-width: calc(50% - 14px);
    }
  }
</style>
