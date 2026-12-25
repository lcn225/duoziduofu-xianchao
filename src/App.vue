<template>
  <n-config-provider :theme="playerStore.isDarkMode ? darkTheme : null">
    <n-message-provider>
      <n-dialog-provider>
        <n-spin v-if="!tabBlocked && !tabFrozen" :show="isLoading" description="正在加载游戏数据...">
          <n-layout>
            <n-layout-header class="top-bar">
              <div class="header-content">
                <!-- 第一行：标题 + 核心资源（UI 视觉规范 §1.3）。无底线，靠留白分隔。
                     2026-10-31 用户要求：**顶端第一行不再显示货币**（灵石挪回状态条第二行），
                     这一行只剩标题 + 时间 + 明暗切换。 -->
                <div class="nav-top">
                  <div class="brand">
                    <span class="brand-title">多子多福</span>
                    <span class="brand-sub">开创仙朝</span>
                  </div>
                  <div class="nav-core">
                    <time-status-indicator />
                    <n-button quaternary circle size="small" @click="playerStore.toggle">
                      <template #icon>
                        <n-icon>
                          <Sunny v-if="playerStore.isDarkMode" />
                          <Moon v-else />
                        </n-icon>
                      </template>
                    </n-button>
                  </div>
                </div>
                <!-- 第二行：模块页签（书签/卷标） -->
                <main-nav />
              </div>
            </n-layout-header>
            <n-layout-content>
              <div class="content-wrapper">
                <n-alert
                  v-if="saveWiped"
                  type="warning"
                  closable
                  style="margin-bottom: 16px"
                  @close="saveWiped = false"
                >
                  旧存档无法读取（可能已损坏，或与当前版本不兼容），已重置为<strong>练气一层</strong>的新档。
                  如果手上有之前导出的存档文件，可在设置页重新导入。
                </n-alert>
                <!-- 落盘失败（L07 §3.11）：第 2 档横幅，不挡操作、不暂停时钟；
                     下一次成功落盘（节流器自动重试）后自动消失。 -->
                <n-alert
                  v-if="saveStatus.failed"
                  type="error"
                  show-icon
                  style="margin-bottom: 16px"
                >
                  存档写入失败：浏览器可能空间不足，或处于隐私模式。
                  这一段进度还没保存成功；请清理空间后继续挂机，或先在设置页导出存档。
                </n-alert>
                <n-alert
                  v-if="playerStore.isInjured && route.path !== '/'"
                  type="error"
                  show-icon
                  style="margin-bottom: 16px"
                >
                  探索战败，正在养伤 {{ formatCountdown(playerStore.injuryRemainingSeconds) }}。
                  期间镇守日常暂停、不能外出。回「镇守」可以看养伤进度。
                </n-alert>
                <n-card size="small" class="status-card">
                  <!-- 顶部状态分两行：第一行身份 + 修为，第二行货币与家当。
                       两行都靠 flex-wrap 兜窄屏（2026-10-27 用户要求：货币不能和道号挤同一行）。 -->
                  <div class="status-line">
                    <span class="status-item is-main">
                      <span class="k">道号</span><span class="v">{{ playerStore.name }}</span>
                    </span>
                    <span class="status-item is-main">
                      <span class="k">境界</span><span class="v">{{ getRealmName(playerStore.level).name }}</span>
                    </span>
                    <span class="status-item is-main">
                      <span class="k">外功</span><span class="v">{{ playerStore.bodyRealm }}</span>
                    </span>
                    <span class="status-item">
                      <span class="k">契合度</span>{{ (playerStore.overallHarmony * 100).toFixed(1) }}%
                    </span>
                    <span class="status-item">
                      <span class="k">修为</span>{{ Math.floor(playerStore.cultivation) }} /
                      {{ Math.round(playerStore.maxCultivation) }}
                    </span>
                    <!-- 2026-10-20 引导：修为满了却突破不了时，进度条只会停住；
                         顶栏给一个常驻入口，免得玩家不知道去修炼页看门槛。 -->
                    <n-button
                      v-if="breakthroughBlocked"
                      size="tiny"
                      type="warning"
                      secondary
                      @click="router.push('/cultivation')"
                    >
                      修为已到门槛 · 前往【修炼】确认 →
                    </n-button>
                  </div>

                  <div class="status-line is-assets">
                    <!-- 货币 v2：凡俗层与修仙层分开显示，同层自动拆面额、不折算。
                         灵力不在这里显示（它是中间物），要看去「修炼」页。
                         2026-10-31 用户要求：合成一组「货币 · 灵石 … · 凡俗 …」，
                         **灵石在前、凡俗在后**，标签与数值靠字号/字重/颜色分开。 -->
                    <span class="status-item is-money">
                      <span class="k">货币</span>
                      <span class="money-part">
                        <span class="k">灵石</span>
                        <span class="v">{{ formatSpiritual(playerStore.currency.spiritual) }}</span>
                      </span>
                      <span class="money-part">
                        <span class="k">凡俗</span>
                        <span class="v">{{ formatSecular(playerStore.currency.secular) }}</span>
                      </span>
                    </span>
                    <span class="status-item">
                      <span class="k">材料</span>{{ materialSummary }}
                    </span>
                    <span class="status-item"><span class="k">强化石</span>{{ playerStore.reinforceStones }}</span>
                    <span class="status-item"><span class="k">洗命符</span>{{ playerStore.fateCharms }}</span>
                    <n-button text size="tiny" class="status-toggle" @click="showDetail = !showDetail">
                      {{ showDetail ? '收起详细信息' : '详细信息' }}
                    </n-button>
                  </div>

                  <n-progress
                    type="line"
                    :percentage="Number(((playerStore.cultivation / playerStore.maxCultivation) * 100).toFixed(2))"
                    rail-color="var(--ui-track)"
                    color="var(--ui-jade)"
                    :show-indicator="false"
                    :height="6"
                    class="status-progress"
                  />

                  <n-collapse-transition :show="showDetail">
                    <div class="status-detail">
                        <n-divider>基础属性</n-divider>
                        <n-descriptions bordered :column="2">
                          <n-descriptions-item label="生命值">
                            {{ (playerStore.totalHealth || 0).toFixed(0) }}
                          </n-descriptions-item>
                          <n-descriptions-item label="攻击力">
                            {{ (playerStore.combatPanel.attack || 0).toFixed(0) }}
                          </n-descriptions-item>
                          <n-descriptions-item label="防御力">
                            {{ (playerStore.totalDefense || 0).toFixed(0) }}
                          </n-descriptions-item>
                          <n-descriptions-item label="速度">
                            {{ (playerStore.combatPanel.speed || 0).toFixed(0) }}
                          </n-descriptions-item>
                        </n-descriptions>
                        <n-divider>战斗属性</n-divider>
                        <n-descriptions bordered :column="3">
                          <n-descriptions-item label="暴击率">
                            {{ (playerStore.combatRateStats.critRate * 100).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="连击率">
                            {{ (playerStore.combatRateStats.comboRate * 100).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="反击率">
                            {{ (playerStore.combatRateStats.counterRate * 100).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="眩晕率">
                            {{ (playerStore.combatRateStats.stunRate * 100).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="闪避率">
                            {{ (playerStore.combatRateStats.dodgeRate * 100).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="吸血率">
                            {{ (playerStore.combatRateStats.vampireRate * 100).toFixed(1) }}%
                          </n-descriptions-item>
                        </n-descriptions>
                        <n-divider>战斗抗性</n-divider>
                        <n-descriptions bordered :column="3">
                          <n-descriptions-item label="抗暴击">
                            {{ (playerStore.combatRateStats.critResist * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="抗连击">
                            {{ (playerStore.combatRateStats.comboResist * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="抗反击">
                            {{ (playerStore.combatRateStats.counterResist * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="抗眩晕">
                            {{ (playerStore.combatRateStats.stunResist * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="抗闪避">
                            {{ (playerStore.combatRateStats.dodgeResist * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="抗吸血">
                            {{ (playerStore.combatRateStats.vampireResist * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                        </n-descriptions>
                        <n-divider>特殊属性</n-divider>
                        <n-descriptions bordered :column="4">
                          <n-descriptions-item label="强化治疗">
                            {{ (playerStore.combatRateStats.healBoost * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="强化爆伤">
                            {{ (playerStore.combatRateStats.critDamageBoost * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="弱化爆伤">
                            {{ (playerStore.combatRateStats.critDamageReduce * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="最终增伤">
                            {{ (playerStore.combatRateStats.finalDamageBoost * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="最终减伤">
                            {{ (playerStore.combatRateStats.finalDamageReduce * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="战斗属性提升">
                            {{ (playerStore.combatRateStats.combatBoost * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                          <n-descriptions-item label="战斗抗性提升">
                            {{ (playerStore.combatRateStats.resistanceBoost * 100 || 0).toFixed(1) }}%
                          </n-descriptions-item>
                        </n-descriptions>
                    </div>
                  </n-collapse-transition>
                </n-card>
                <router-view />
              </div>
            </n-layout-content>
          </n-layout>
        </n-spin>
        <!-- 多标签页锁（L04）：另一页在跑 or 本页已被接管时，整页替换成选择屏。
             blocked = 本页还没读档（不跑时钟、不写盘）；frozen = 本页被接管（时钟已停、写盘锁死）。 -->
        <div v-else class="tab-lock-screen">
          <n-card class="tab-lock-card" :bordered="false">
            <div class="tab-lock-title">
              {{ tabFrozen ? '另一标签页已接管游戏' : '游戏已在另一个标签页运行' }}
            </div>
            <p class="tab-lock-text" v-if="tabFrozen">
              本页已停止计时并禁止保存，避免两个页面互相覆盖存档。
              要继续玩，请点下面的按钮（另一个页面会被冻结），或关闭本页。
            </p>
            <p class="tab-lock-text" v-else>
              两个页面同时玩会互相覆盖存档。要让本页继续，另一个页面会被冻结；否则请关闭本页。
            </p>
            <div class="tab-lock-actions">
              <n-button type="primary" :loading="tabTakeoverBusy" @click="handleTakeover">
                在本页继续（接管）
              </n-button>
              <n-button :disabled="tabTakeoverBusy" @click="handleCloseTab">关闭本页</n-button>
            </div>
            <p class="tab-lock-hint" v-if="tabCloseHint">
              浏览器不允许网页关闭手动打开的标签页，请按 Ctrl/Cmd + W 关闭。
            </p>
          </n-card>
        </div>
        <!-- 离线报告优先：报告未确认前不让诞生窗压在它上面（两个居中弹窗会叠） -->
        <offline-report />
        <!-- 诞生弹窗必须挂在全局：子嗣在任何页面都可能临产（日钩子驱动） -->
        <birth-modal v-if="!playerStore.offlineReport" />
        <!-- 「叮」挂在全局：有喜可能发生在任何页面（晚间自动留宿） -->
        <ding-notice />
        <!-- 筑基之途 · 仙凡永别（P55-b）：首次切入 24× 时弹一次，**不暂停时钟** -->
        <ascended-notice />
        <!-- 突破（A1-3）：第 3 档居中弹窗，**不暂停时钟**；离线重放期间静默（只进报告） -->
        <breakthrough-notice />
        <!-- 百艺解锁（B11-a2）：第 3 档居中弹窗，**不暂停时钟**，遮罩/ESC 可关 -->
        <art-unlock-notice />
        <!-- 飞鹰门解锁（2026-11-22 S2 · 模块解锁档）：练气三层 + 乡侯府 Lv1 首次达成时弹一次 -->
        <faction-unlock-notice />
        <!-- 迅风鸦传书（2026-12-23）：鸦巢已建 + 未筑基时，飞鹰阁上新 / 老九到货等由鸦书弹窗送达 -->
        <raven-letter-notice />
        <!-- 练气期月报（2026-11-27 #3）：第 3 档居中弹窗，**不暂停时钟**、可关；
             月界可能在任何页面发生，所以挂全局而不是只挂 Day 页 -->
        <monthly-report />
        <!-- 结丹之论（2026-11-06）：**暂停时钟、不可关**，放最后保证盖在突破提示上面 -->
        <dan-lun-notice />
        <!-- 渡劫首次资格（批次 26 段 4 · 第 3 档第六类）：**暂停时钟、可关（唯一出口「前往主界面」）**，全局挂载 -->
        <tribulation-notice />
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>

<script setup>
  import { useRouter, useRoute } from 'vue-router'
  import { usePlayerStore } from './stores/player'
  import { computed, ref } from 'vue'
  import { darkTheme } from 'naive-ui'
  import { Moon, Sunny } from '@vicons/ionicons5'
  import { getRealmName } from './plugins/realm'
  import { formatCountdown } from './plugins/dayDate'
  import { formatSecular, formatSpiritual } from './plugins/currency'
  import { unitsOf } from './plugins/stacks'
  import { SAVE_WIPED_KEY } from './stores/modules/persistence'
  import { saveStatus } from './plugins/saveStatus'
  import { tabLock } from './plugins/tabLock'
  import TimeStatusIndicator from './components/TimeStatusIndicator.vue'
  import BirthModal from './components/BirthModal.vue'
  import OfflineReport from './components/OfflineReport.vue'
  import DingNotice from './components/DingNotice.vue'
  import AscendedNotice from './components/AscendedNotice.vue'
  import BreakthroughNotice from './components/BreakthroughNotice.vue'
  import DanLunNotice from './components/DanLunNotice.vue'
  import TribulationNotice from './components/TribulationNotice.vue'
  import ArtUnlockNotice from './components/ArtUnlockNotice.vue'
  import FactionUnlockNotice from './components/FactionUnlockNotice.vue'
  import RavenLetterNotice from './components/RavenLetterNotice.vue'
  import MonthlyReport from './components/MonthlyReport.vue'
  import MainNav from './components/MainNav.vue'

  const router = useRouter()
  const route = useRoute()
  const playerStore = usePlayerStore()
  /**
   * 顶栏材料汇总：探索产出在 `items`（灵植/灵材）。
   * 灵草已于 2026-11-08 退役并迁并进灵植（`inventory.migrateHerbsToPlants`），不再单独显示。
   * 显示数量而不是明细 —— 明细去背包「材料」页签看。
   */
  const materialSummary = computed(() => {
    const items = playerStore.items || []
    // P57：灵植/灵材是「一条带 count」的堆，顶栏要报**件数**不是条目数
    const plantCount = items.filter(item => item.category === '灵植').reduce((s, i) => s + unitsOf(i), 0)
    const materialCount = items.filter(item => item.category === '灵材').reduce((s, i) => s + unitsOf(i), 0)
    return [`灵植 ${plantCount}`, `灵材 ${materialCount}`].join(' · ')
  })
  /** 修为顶到上限、但被契合度/灵地门槛拦住 —— 自动突破不会发生，需要引导去修炼页 */
  const breakthroughBlocked = computed(
    () =>
      playerStore.cultivation >= playerStore.maxCultivation &&
      playerStore.isBreakthroughBlocked &&
      route.path !== '/cultivation'
  )
  const isLoading = ref(true) // 添加加载状态
  /** 顶部状态条默认只显示一行；基础/战斗/抗性等详情按需展开 */
  const showDetail = ref(false)
  /** 存档因版本更新被重置时置位 —— 用一条 alert 解释，避免玩家以为丢档 */
  const saveWiped = ref(false)
  /** 多标签页锁（L04）：blocked = 另一页在跑、本页未读档；frozen = 本页被接管、时钟已停 */
  const tabBlocked = ref(false)
  const tabFrozen = ref(false)
  const tabTakeoverBusy = ref(false)
  const tabCloseHint = ref(false)

  let gameStarted = false
  const startGame = () => {
    if (gameStarted) return
    gameStarted = true
    playerStore.initializePlayer().then(() => {
      isLoading.value = false
      /**
       * 存档被作废（版本不兼容 / 损坏）时解释一句（L06，2026-12-09 修时序）。
       * ⚠ 必须在读档**完成之后**读标记：`initializePlayer` 是异步的，
       *   原先放在 onMounted 里的检查跑在它前面，标记还没落下 ⇒ 提示永远不显示。
       */
      if (localStorage.getItem(SAVE_WIPED_KEY) === '1') {
        saveWiped.value = true
        localStorage.removeItem(SAVE_WIPED_KEY)
      }
      // ⚠ P12.3：时钟必须在**读档完成之后**启动。之前放在 onMounted 里，
      //   旧档还没回灌就开始按默认 state tick，会先跑掉一段进度甚至覆盖存档。
      // 2026-12-25（批次 26 段 3）：败者终局锁 —— 档已终局，不启钟、不按 idleMode 跳，
      //   直接进结局页（配合 router 全局守卫；刷新也不会退回主界面）。
      if (playerStore.endgameLocked) {
        if (route.path !== '/endgame') router.replace('/endgame')
        return
      }
      playerStore.startClock()
      // 读档时人还在外面（探索/秘境），别把玩家扔回镇守主界面
      if (route.path === '/') {
        if (playerStore.idleMode === 'secretRealm') router.push('/dungeon')
        else if (playerStore.idleMode === 'exploration') router.push('/exploration')
      }
    })
  }

  /**
   * 被别的标签页接管时：先停时钟，再兜底落一份盘。
   * ⚠ 顺序不能反 —— `persistSnapshot` 的禁写门在 `tabLock` 置 frozen **之后**才生效，
   *   这里必须在 ack 之前写完（见 plugins/tabLock.js 的 freezeForTakeover）。
   */
  tabLock.setFrozenHandler(async () => {
    tabFrozen.value = true
    playerStore.stopClock()
    try {
      await playerStore.flushSave()
    } catch {
      // 落盘失败也要继续冻结：宁可丢最后一小段，也不能让两页继续对写
    }
  })

  // 开机抢锁：抢到才读档；被另一页占着就停在选择屏，**绝不初始化**（否则会跑时钟 / 写盘）
  tabLock
    .acquire()
    .then(result => {
      if (result === 'primary') startGame()
      else {
        isLoading.value = false
        tabBlocked.value = true
      }
    })
    .catch(() => startGame()) // 锁本身出错不能把玩家拦在门外

  /** 接管：让对方先冻结并落盘，再刷新本页重新抢锁、重新读档 */
  const handleTakeover = async () => {
    if (tabTakeoverBusy.value) return
    tabTakeoverBusy.value = true
    await tabLock.requestTakeover()
    window.location.reload()
  }

  const handleCloseTab = () => {
    window.close()
    // 浏览器只允许脚本关闭自己打开的标签页；手动打开的页 window.close() 是空操作
    tabCloseHint.value = true
  }

  // ⚠ 这里**过去**有一个 watch：非新玩家且停在 `/` 时自动跳 `/cultivation`。
  //   自「桂冈的一天」起 `/` 就是主界面，再跳走等于把玩家从主界面赶出去 —— 已删除。
  //   新玩家礼包的入口已搬进 `views/Day.vue`（`isNewPlayer` 为真时显示一条领取条）。

  /**
   * 关页 / 切走时补一次落盘。
   *
   * ⚠ 离线结算的**唯一基线**是存档里的 `lastOnlineRealMs`，它跟着写盘走。
   *   `saveData` 自 2026-10-29 P58 起是**节流**的（最多 15 秒一次、不脏就不写），
   *   所以这里必须 `force` 顶穿，**哪怕状态没变过也要写一次**：
   *   玩家在暂停页（背包 / 坊市……）挂半小时再关页时，一次 `saveData` 都没发生过，
   *   基线还停在半小时前 —— 不补这一笔，那半小时会被当成离线时间白送一遍。
   */
  const saveOnHide = () => {
    // 没读档的 blocked 页（选择屏）也绑了 pagehide / visibilitychange；
    // 不放行就别标脏，免得它用出厂默认 state 盖掉主页面的真档。
    if (!tabLock.canWrite()) return
    // 2026-12-25（批次 26 段 3）：败者终局档只读，关页 / 切后台不重写存档
    if (playerStore.endgameLocked) return
    return playerStore.saveData({ force: true })
  }
  /**
   * 切后台 / 回前台的**后台离线补算**（2026-12-23）。
   *
   * 手机浏览器把后台页面的 `setInterval` 节流 / 冻结；回来时时钟的 `advance()` 又把
   * 现实秒钳在 5 秒（`MAX_TICK_REAL_SECONDS`），所以「页面还在、放后台」这段时间没有收益。
   * 关闭页面再进反而正常（读档走 `settleOfflineOnLoad` 按 `lastOnlineRealMs` 结算）。
   * 现在把「后台的那段现实时间」在回到前台时按同一套离线结算补上：
   *   · hidden：先落盘基线（页面若随后被系统杀掉，下次读档仍按此刻算离线），
   *     再停掉计时器（后台的零星 tick 不产生有效推进，也不该继续写盘）；
   *   · visible：时长 ≥ 60 秒时调 `settleOfflineFromBackground`，不等 tick 钳制；
   *     不足 60 秒 / 后台期间时钟本来就停着（事件弹窗、暂停页）就直接恢复计时器。
   * 这三个变量是页面运行态，**不进 store**（不用序列化，也不该被 `$reset()` 影响）。
   */
  let hiddenAtRealMs = 0
  let hiddenWasRunning = false
  let backgroundSettling = false
  const onVisibilityChange = () => {
    // 2026-12-25（批次 26 段 3）：败者终局档不启钟、不跑后台离线补算、不落盘
    if (playerStore.endgameLocked) return
    if (document.visibilityState === 'hidden') {
      saveOnHide()
      // 读档中 / 被另一标签页冻结：不碰时钟，也不记后台时刻
      if (!playerStore.sessionHydrated || tabFrozen.value || tabLock.isFrozen()) return
      if (hiddenAtRealMs) return
      hiddenAtRealMs = Date.now()
      hiddenWasRunning = !playerStore.isTimePaused
      playerStore.stopClock()
      return
    }
    // ---- 回到前台 ----
    if (!hiddenAtRealMs) return
    const hiddenAt = hiddenAtRealMs
    const wasRunning = hiddenWasRunning
    hiddenAtRealMs = 0
    hiddenWasRunning = false
    const realSeconds = Math.max((Date.now() - hiddenAt) / 1000, 0)
    if (backgroundSettling) return
    if (!wasRunning) {
      // 后台期间本来就是暂停态（诞生弹窗 / 暂停页）：这段时间不走，补不了，直接恢复计时器
      playerStore.startClock()
      return
    }
    backgroundSettling = true
    // `advance()` 可以把同步重放跑完；这里包一层是为了等落盘结束再恢复计时器
    Promise.resolve()
      .then(() => playerStore.settleOfflineFromBackground(realSeconds))
      .catch(error => console.error('后台离线结算失败：', error))
      .finally(() => {
        backgroundSettling = false
        // `startClock()` 的 `start()` 会把 lastTickRealTime 重设为此刻，不会补扣暂停期间
        playerStore.startClock()
      })
  }
  /** 页面卸载时放掉标签页锁：没有存活页面 = 下次 probe 没人应答 */
  const disposeTabLock = () => tabLock.dispose()

  onMounted(() => {
    // 游戏时钟 / 存档作废提示都在读档完成后的 initializePlayer().then 里（见上，P12.3 / L06）。
    window.addEventListener('pagehide', saveOnHide)
    // 放在 saveOnHide 之后：先兜底落盘，再放锁（就算顺序反了，冻结页的写盘门也会拦住）
    window.addEventListener('pagehide', disposeTabLock)
    document.addEventListener('visibilitychange', onVisibilityChange)
  })

  onUnmounted(() => {
    window.removeEventListener('pagehide', saveOnHide)
    window.removeEventListener('pagehide', disposeTabLock)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    playerStore.stopClock()
    tabLock.dispose()
  })

</script>

<style>
  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }
  :root {
    --n-color: rgb(16, 16, 20);
    --n-text-color: rgba(255, 255, 255, 0.82);
  }

  /* 页面底色归 tokens.css 管（html / body 都是 --ui-paper），这里不再单独写。
     注意 .n-layout / .n-layout-content 自带 background-color: var(--n-color)，
     不盖掉的话「旧宣纸」只在页面边缘露一圈。 */

  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans',
      'Helvetica Neue', sans-serif;
  }

  .n-config-provider,
  .n-layout {
    height: 100%;
    min-height: 100vh;
  }

  /* 特异度压过 Naive 自己的 .n-layout（0,1,0），不受样式注入顺序影响 */
  body .n-layout,
  body .n-layout-content {
    background-color: var(--ui-paper);
  }

  .header-content {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 16px;
  }

  /* ===== 一级导航第一行：标题 + 核心资源（UI 视觉规范 §1.3） =====
     无底线，靠留白与字号权重分隔。 */
  .n-layout-header.top-bar {
    background-color: var(--ui-paper);
  }

  .nav-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px 24px;
    flex-wrap: wrap;
    padding: 16px 0 6px;
  }

  .brand {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }

  .brand-title {
    font-size: 21px;
    font-weight: 700;
    letter-spacing: 3px;
    color: var(--ui-ink);
  }

  .brand-sub {
    font-size: 13px;
    letter-spacing: 2px;
    color: var(--ui-ink-sub);
  }

  .nav-core {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }

  /* `.core-item` 已删（2026-10-31）：第一行不再显示货币，这套样式没有使用方。
     货币回到状态条第二行，样式见 `.status-item.is-money`。 */

  @media (max-width: 720px) {
    .nav-top {
      padding: 12px 0 4px;
    }

    .brand-title {
      font-size: 18px;
    }
  }

  .content-wrapper {
    max-width: 1200px;
    margin: 0 auto;
    padding: 16px;
  }

  .n-card {
    margin-bottom: 16px;
  }

  /* ===== 顶部状态条：一行显示，详情按需展开 ===== */
  .status-card .n-card__content {
    /* 2026-10-31：左右 14 → 15px —— 卡片有 1px 边框，加起来正好 16px，
       与第一行模块页签的文字（.nav-item 的 16px 内边距）和子页面标题左对齐。 */
    padding: 10px 15px;
  }

  .status-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 16px;
    font-size: 13px;
    line-height: 1.7;
  }

  /* 第二行（货币 / 材料 / 强化石 / 洗命符）：与第一行留一点呼吸，别看成同一条 */
  .status-line.is-assets {
    margin-top: 4px;
  }

  .status-item {
    white-space: nowrap;
    color: var(--n-text-color);
  }

  /* 标签加粗 + 弱化色，数值保持正文色：一眼能分出「这是什么」和「是多少」 */
  .status-item .k {
    color: var(--n-text-color-3);
    font-weight: 700;
    letter-spacing: 0.02em;
    margin-right: 5px;
  }

  /* 身份信息：**数值**（桂冈 / 练气五层 / 炼体一层）比资源大两个字号；
     标签反而收小，避免「道号」「境界」抢视觉重心。 */
  .status-item.is-main {
    line-height: 1.45;
  }

  .status-item.is-main .k {
    font-size: 12px;
    font-weight: 600;
  }

  .status-item.is-main .v {
    font-size: 17px;
    font-weight: 700;
  }

  /* ===== 货币组：「货币」大标签 + 灵石 / 凡俗 两段（2026-10-31） =====
     标签（货币 / 灵石 / 凡俗）= 小字号 + 弱化色 + 中等字重；
     数值 = 正文色 + 加粗 + 等宽数字。一眼分得清「这是什么」和「是多少」。 */
  .status-item.is-money {
    display: inline-flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 14px;
  }

  .status-item.is-money > .k {
    letter-spacing: 0.06em;
    margin-right: 0;
  }

  .money-part {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
  }

  .money-part .k {
    font-size: 12px;
    font-weight: 600;
    color: var(--n-text-color-3);
    letter-spacing: 0;
    margin-right: 0;
  }

  .money-part .v {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--n-text-color);
  }

  .status-toggle {
    margin-left: auto;
    opacity: 0.75;
    font-size: 12px;
  }

  .status-progress {
    margin-top: 6px;
  }

  .status-detail {
    padding-top: 8px;
  }

  .footer-content {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 12px;
  }

  ::-webkit-scrollbar {
    width: 12px;
    height: 12px;
  }

  ::-webkit-scrollbar-track {
    background-color: rgba(0, 0, 0, 0.03);
  }

  ::-webkit-scrollbar-thumb {
    background-color: rgba(0, 0, 0, 0.2);
    border-radius: 6px;
    border: 3px solid transparent;
    background-clip: padding-box;
  }

  ::-webkit-scrollbar-thumb:hover {
    background-color: rgba(0, 0, 0, 0.3);
  }

  html.dark ::-webkit-scrollbar-track {
    background-color: rgba(255, 255, 255, 0.03);
  }

  html.dark ::-webkit-scrollbar-thumb {
    background-color: rgba(255, 255, 255, 0.2);
  }

  html.dark ::-webkit-scrollbar-thumb:hover {
    background-color: rgba(255, 255, 255, 0.3);
  }

  /* ===== 多标签页锁（L04）选择屏 ===== */
  .tab-lock-screen {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: var(--ui-paper);
  }

  .tab-lock-card {
    width: 100%;
    max-width: 460px;
  }

  .tab-lock-title {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 1px;
    color: var(--ui-ink);
    margin-bottom: 10px;
  }

  .tab-lock-text {
    font-size: 14px;
    line-height: 1.7;
    color: var(--ui-ink-sub);
  }

  .tab-lock-actions {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
    margin-top: 16px;
  }

  .tab-lock-hint {
    margin-top: 10px;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }
</style>
