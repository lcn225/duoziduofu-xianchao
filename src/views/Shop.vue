<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题取消（「郑家宝阁」由导航第二行承担）。 -->
    <n-layout-content>
      <!-- B5.5：去掉 `.shop-content` 的 16px 内边距（`.content-wrapper` 已经有 16px），
           卡片外沿与状态条对齐；钱包行与页签按 page-stack 的 24px 间距排列。 -->
      <div class="page-stack">
      <div class="wallet">
        <n-tag size="large" :bordered="false">
          凡俗 {{ formatSecular(playerStore.currency.secular) }}
        </n-tag>
        <n-tag size="large" :bordered="false">
          修仙 {{ formatSpiritual(playerStore.currency.spiritual) }}
        </n-tag>
        <n-tag v-if="playerStore.currency.strategic > 0" size="large" :bordered="false">
          战略 {{ formatStrategic(playerStore.currency.strategic) }}
        </n-tag>
      </div>

      <n-tabs v-model:value="tab" type="line" animated>
        <!-- ==================== 侍妾池 ==================== -->
        <n-tab-pane name="maiden" tab="侍妾池">
          <!-- B5.5（2026-10-31）：四张 n-card → 四个分区框（一页签一区）。只改结构与样式。 -->
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">侍妾池</span>
              <n-tag size="small" type="success">{{ MAIDEN.name }}</n-tag>
            </div>
            <div class="zone-body stack">
              <n-descriptions :column="2" size="small" label-placement="left">
                <n-descriptions-item label="单价">
                  {{ maidenPriceText }} / 位
                </n-descriptions-item>
                <n-descriptions-item label="内宅">
                  {{ playerStore.householdOccupied }} / {{ HOUSEHOLD_CAP }} 人
                </n-descriptions-item>
              </n-descriptions>
              <n-text v-if="ascendedRealm" depth="3" style="font-size: 12px">
                筑基后池子换成<strong>练气女修（P9）</strong>：受孕率低、寿元 120 岁 ——
                凡人妻妾在这个钟速下老得太快（《时间刻度修订方案》§4.6）。
                人数满 {{ HOUSEHOLD_CAP }} 位后无法再迎入（已过育龄的「颐养」不占名额）。
              </n-text>
              <n-text v-else depth="3" style="font-size: 12px">
                随机凡女（P1–P6），正妾与女修不入此池。人数满 {{ HOUSEHOLD_CAP }} 位后无法再迎入（已过育龄的「颐养」不占名额）。
              </n-text>
              <div class="row-actions">
                <n-button
                  type="primary"
                  :disabled="playerStore.maidenDrawCapacity <= 0"
                  @click="buyMaidens(1)"
                >
                  迎入 1 位（{{ maidenPriceText }}）
                </n-button>
                <n-button
                  secondary
                  :disabled="playerStore.maidenDrawCapacity <= 0"
                  @click="buyMaidens(10)"
                >
                  迎入 10 位（{{ maidenBulkText }}）
                </n-button>
              </div>
            </div>
          </section>
        </n-tab-pane>

        <!-- ==================== 宝匣 ==================== -->
        <n-tab-pane name="chest" tab="宝匣">
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">宝匣买入</span>
              <n-tag size="small" type="success">1~5 阶按境界解锁</n-tag>
            </div>
            <div class="zone-body">
            <n-text depth="3" style="font-size: 12px">
              七阶宝匣是宝匣阶级，不是物品基阶。买入后进背包「宝匣」页，不自动开启；
              <strong>宝匣不能回卖</strong>（Q3 定稿，防低买高卖）。
              <strong>按境界解锁</strong>：一/二阶练气、三阶筑基、四阶金丹、五阶结婴（P41）。
            </n-text>
            <n-table :bordered="false" :single-line="false" size="small" class="table-gap">
              <thead>
                <tr>
                  <th>阶级</th>
                  <th>材质</th>
                  <th>单价</th>
                  <th>解锁</th>
                  <th>持有</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="chest in CHEST_TIERS" :key="chest.tier">
                  <td :class="chestTierColorClassOf(chest.tier)">{{ chest.name }}</td>
                  <td>{{ chest.material }}</td>
                  <td>{{ chest.status === 'open' ? formatChestPrice(chest.tier, shopBonuses.chest) : '—' }}</td>
                  <td>
                    <n-text v-if="chest.status !== 'open'" depth="3">—</n-text>
                    <n-text
                      v-else
                      :depth="isUnlocked(chest.tier) ? 1 : 3"
                      :style="isUnlocked(chest.tier) ? '' : 'color:var(--ui-cinnabar)'"
                    >
                      {{ chestUnlockLabelOf(chest.tier) }}
                    </n-text>
                  </td>
                  <td>{{ playerStore.chests?.[chest.tier] || 0 }}</td>
                  <td>
                    <template v-if="chest.status === 'open' && isUnlocked(chest.tier)">
                      <n-space :size="6">
                        <n-button
                          size="small"
                          type="primary"
                          :disabled="!canAffordChest(chest.tier)"
                          @click="buyChest(chest, 1)"
                        >
                          购买
                        </n-button>
                        <n-button
                          size="small"
                          secondary
                          type="primary"
                          :disabled="!canAffordChest(chest.tier, CHEST_BULK)"
                          @click="buyChest(chest, CHEST_BULK)"
                        >
                          买 {{ CHEST_BULK }} 箱
                        </n-button>
                      </n-space>
                    </template>
                    <n-tag v-else-if="chest.status === 'open'" size="small" type="warning" :bordered="false">
                      未解锁
                    </n-tag>
                    <n-tag v-else size="small">暂不流通</n-tag>
                  </td>
                </tr>
              </tbody>
            </n-table>
            <n-text depth="3" style="font-size: 12px">
              结账走修仙层灵石（一阶）：1 二阶 = 100 一阶。灵石不足时按钮置灰，
              可先在「兑换」页用大子买入。
              当前境界 {{ playerStore.realmDisplayName }}（Lv.{{ playerStore.level }}）。
            </n-text>
            </div>
          </section>
        </n-tab-pane>

        <!-- ==================== 兑换 ==================== -->
        <n-tab-pane name="exchange" tab="兑换">
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">兑换：凡俗 ↔ 修仙</span>
              <n-tag size="small" type="success">不限额</n-tag>
            </div>
            <div class="zone-body stack">
              <n-text depth="3" style="font-size: 12px">
                买 1 一阶 = {{ formatSecular(exchangeBuyRate) }}（基准 3.8 金页子）；
                卖 1 一阶 = {{ formatSecular(EXCHANGE.sellRate) }}（3.2 金页子）。
                价差即手续费，按整一阶成交；「换汇优惠」只降买入价，最低降到卖价 320 为止。
              </n-text>
              <div class="row-actions">
                <n-input-number
                  v-model:value="exchangeCount"
                  :min="1"
                  :step="1"
                  style="width: 140px"
                />
                <n-text depth="3">一阶灵石</n-text>
              </div>
              <n-text depth="3">
                买需 {{ formatSecular(exchangeBuyCost) }} · 可买 {{ maxBuy }}
              </n-text>
              <div class="row-actions">
                <n-button type="primary" secondary @click="doBuySpiritual">买入一阶</n-button>
                <n-button secondary @click="doSellSpiritual">卖出一阶</n-button>
              </div>
            </div>
          </section>

          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">兑换：灵材五系（三换二）</span>
              <n-tag size="small" type="warning">定向</n-tag>
            </div>
            <div class="zone-body stack">
              <n-text depth="3" style="font-size: 12px">
                3 件同阶任意五系灵材 / 灵植 → 2 件同阶<strong>指定系</strong>。
                无视成色；灵材 / 灵植的成色是底材固有值（2026-11-26 起固定，不再随机）。
                源系默认取该阶件数最多、且不是目标系的那一系，也可在表里点选改用别的系；
                锁定 / 装备中 / 同参 / 出战灵宠不参与。
              </n-text>
              <div class="row-actions">
                <n-text depth="3">阶</n-text>
                <n-select v-model:value="exchangeTier" :options="exchangeTierOptions" style="width: 120px" />
              </div>
              <!-- #38 就地应答：富余 → 短缺 一句话摘要，不用玩家自己扫五系 -->
              <n-alert
                v-if="exchangeSummary"
                type="info"
                :bordered="false"
                :show-icon="false"
                style="font-size: 12px"
              >
                {{ exchangeSummary }}
              </n-alert>
              <n-table :bordered="false" :single-line="false" size="small" class="table-gap">
                <thead>
                  <tr>
                    <th>系</th>
                    <th>该阶件数</th>
                    <th>用哪一系作源（3 件）</th>
                    <th>兑换（2 件）</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in exchangeRows" :key="row.el">
                    <td>
                      {{ row.label }}系
                      <n-tag v-if="row.tag" size="tiny" :type="row.tagType">{{ row.tag }}</n-tag>
                    </td>
                    <td>{{ row.units }}</td>
                    <td>
                      <div class="source-picks">
                        <n-button
                          v-for="opt in row.sourceOptions"
                          :key="opt.el"
                          size="tiny"
                          :type="opt.selected ? 'primary' : 'default'"
                          :secondary="!opt.selected"
                          :disabled="!opt.usable"
                          @click="pickExchangeSource(row.el, opt.el)"
                        >
                          {{ opt.label }} {{ opt.units }}
                        </n-button>
                        <n-button
                          v-if="row.manualSource"
                          size="tiny"
                          quaternary
                          @click="pickExchangeSource(row.el, null)"
                        >
                          恢复自动
                        </n-button>
                      </div>
                    </td>
                    <td>
                      <n-button
                        size="tiny"
                        secondary
                        :disabled="!row.canExchange"
                        @click="doExchangeMaterial(row.el)"
                      >
                        {{ row.actionText }}
                      </n-button>
                    </td>
                  </tr>
                </tbody>
              </n-table>
              <n-text depth="3" style="font-size: 12px">
                只覆盖同阶五系灵材 / 灵植：器系（14 件）、灵木（9 种）与跨阶缺料换不了，
                请走探索 / 秘境 / 药圃或佃农。
              </n-text>
              <n-text v-if="estateStorageHint" depth="3" style="font-size: 12px">
                {{ estateStorageHint }}
              </n-text>
            </div>
          </section>
        </n-tab-pane>

        <!-- ==================== 回收 ==================== -->
        <n-tab-pane name="recycle" tab="回收">
          <section class="zone">
            <div class="zone-head">
              <span class="zone-title">物品回收</span>
              <n-tag size="small" type="success">
                可卖 {{ sellableSummary.count }} 件 · {{ formatSpiritual(sellableSummary.total) }}
              </n-tag>
            </div>
            <div class="zone-body">

            <n-text depth="3" style="font-size: 13px">
              回收价 = 基础价（1~5 阶 6/24/96/384/1,536）× 30%，逐件取整到一阶灵石，
              即 2 / 7 / 29 / 115 / 461；**成色不影响价格**。
              装备中、出战中灵宠、品种锁定不参与；特殊道具 / 残页 / 功法 / 宝匣不收。
            </n-text>

            <div class="filters">
              <n-select
                v-model:value="recycleCategory"
                :options="categoryOptions"
                size="small"
                style="width: 130px"
              />
              <n-select
                v-model:value="recycleTier"
                :options="tierOptions"
                size="small"
                style="width: 110px"
              />
              <n-button
                type="primary"
                secondary
                :disabled="sellableSummary.count === 0"
                @click="confirmSellAll"
              >
                一键售出（全部未锁定）
              </n-button>
            </div>

            <n-table
              v-if="filteredRows.length"
              :bordered="false"
              :single-line="false"
              size="small"
              class="table-gap"
            >
              <thead>
                <tr>
                  <th>物品</th>
                  <th>类别</th>
                  <th>成色</th>
                  <th>数量</th>
                  <th>回收</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in pagedRows" :key="row.item.id">
                  <td>{{ row.item.displayName || row.item.name }}</td>
                  <td>{{ row.item.category }}</td>
                  <td>{{ row.item.quality || '—' }}</td>
                  <td>{{ row.units }}</td>
                  <td>{{ row.total }}</td>
                  <td>
                    <div class="row-actions">
                      <n-button
                        size="tiny"
                        :type="row.locked ? 'warning' : 'default'"
                        secondary
                        :disabled="!row.item.baseId"
                        @click="toggleLock(row)"
                      >
                        {{ row.locked ? '解除品种锁' : '锁定此品种' }}
                      </n-button>
                      <n-button
                        size="tiny"
                        type="primary"
                        :disabled="!row.sellable"
                        @click="confirmSellOne(row)"
                      >
                        {{ row.active ? '出战中' : '卖出' }}
                      </n-button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </n-table>
            <n-empty v-else description="没有可回收的物品——探索、开宝匣或炼器产物会出现在这里" />

            <n-pagination
              v-if="filteredRows.length > PAGE_SIZE"
              v-model:page="page"
              :page-size="PAGE_SIZE"
              :item-count="filteredRows.length"
              class="table-gap"
            />
            </div>
          </section>
        </n-tab-pane>
      </n-tabs>
      </div>
    </n-layout-content>
  </n-layout>
</template>

<script setup>
  import { computed, ref, watch } from 'vue'
  import { useDialog, useMessage } from 'naive-ui'
  import { usePlayerStore } from '../stores/player'
  import {
    formatSecular,
    formatSpiritual,
    formatStrategic,
    buyRateWithBonusOf,
    maxSpiritualPurchase
  } from '../plugins/currency'
  import {
    CHEST_TIERS,
    SELLABLE_CATEGORIES,
    TUNING as SHOP_TUNING,
    chestPriceOf,
    chestUnlockLabelOf,
    formatChestPrice,
    formatMaidenPrice,
    maidenPoolOf,
    maidenPriceOf,
    isChestUnlockedAt,
    sellPriceOf,
    sumRecycle
  } from '../plugins/shop'
  import { unitsOf } from '../plugins/stacks'
  // 零散 #4（2026-11-23 九色定稿）：宝匣 1~7 阶代表色（色值在 tokens.css）
  import { chestTierColorClassOf } from '../plugins/tiers'
  import { BATH_ELEMENTS, BATH_ELEMENT_LABELS } from '../plugins/bath'
  import { exchangeRowOf } from '../plugins/materialExchange'
  import { productTierOf } from '../plugins/estate'
  import { emitResourceShortage } from '../plugins/notice'

  const playerStore = usePlayerStore()
  const message = useMessage()
  const dialog = useDialog()

  /** P55-b：筑基前是凡女池、筑基后换成练气女修池（价格与货币跟着换） */
  const ascendedRealm = computed(() => playerStore.isAscendedRealm)
  /** 桂冈商店侧 4 条词条（M4 第 9 批）：宝匣折扣 / 侍妾折扣 / 回收价 / 换汇优惠 */
  const shopBonuses = computed(
    () => playerStore.shopTraitBonuses || { chest: 0, maiden: 0, sell: 0, exchange: 0 }
  )
  const MAIDEN = computed(() => maidenPoolOf(ascendedRealm.value))
  const maidenPrice = computed(() => maidenPriceOf(ascendedRealm.value, shopBonuses.value.maiden))
  const maidenPriceText = computed(() =>
    formatMaidenPrice(ascendedRealm.value, shopBonuses.value.maiden)
  )
  /** 十位总价——两档货币不同，按池子自己的格式显示 */
  const maidenBulkText = computed(() => {
    const total = maidenPrice.value * 10
    return MAIDEN.value.currency === 'spiritual' ? formatSpiritual(total) : formatSecular(total)
  })
  const EXCHANGE = SHOP_TUNING.exchange
  /** 换汇买入价（只降买入、封顶卖价 320；见 currency.js `buyRateWithBonusOf`） */
  const exchangeBuyRate = computed(() => buyRateWithBonusOf(shopBonuses.value.exchange))
  /** 内宅人数上限按大境界解锁（2026-10-31），真源在 store 的 `householdCap` */
  const HOUSEHOLD_CAP = computed(() => playerStore.householdCap)

  const tab = ref('maiden')

  /** 跨层兑换：按整一阶成交，买 / 卖共用这个数量 */
  const exchangeCount = ref(1)
  const exchangeBuyCost = computed(
    () => Math.max(Number(exchangeCount.value) || 0, 0) * exchangeBuyRate.value
  )
  const maxBuy = computed(() => maxSpiritualPurchase(playerStore.currency, shopBonuses.value.exchange))

  // ---------- 灵材五系定向兑换（三换二，2026-11-01；#38 就地应答 2026-12-23） ----------
  const exchangeTier = ref(1)
  const exchangeTierOptions = [1, 2, 3, 4, 5].map(t => ({ label: `T${t}`, value: t }))
  /** 自选源系：key = `${tier}:${目标系}`，值为源系；没选就按自动（该阶件数最多） */
  const exchangeSourceChoice = ref({})

  const exchangeRows = computed(() => {
    const tier = exchangeTier.value
    const excl = playerStore.bathExcludeOptions
    const rows = BATH_ELEMENTS.map(el => {
      const key = `${tier}:${el}`
      const manual = exchangeSourceChoice.value[key] || null
      const base = exchangeRowOf({ items: playerStore.items || [], tier, targetElement: el, ...excl })
      // 手选源系若已不够 3 件，回退自动（不让旧选择卡住整行）
      const manualUsable = manual && base.sources.some(o => o.el === manual && o.usable)
      const row = manualUsable
        ? exchangeRowOf({ items: playerStore.items || [], tier, targetElement: el, sourceElement: manual, ...excl })
        : base
      const label = BATH_ELEMENT_LABELS[el]
      return {
        el,
        label,
        units: base.units,
        canExchange: row.canExchange,
        sourceElement: row.sourceElement,
        manualSource: manualUsable ? manual : null,
        reason: row.reason || '不可兑换',
        actionText: row.canExchange
          ? `用${BATH_ELEMENT_LABELS[row.sourceElement]}系 3 件 → ${label}系 2 件（换后剩 ${row.sourceUnitsAfter} 件）`
          : row.reason || '不可兑换',
        sourceOptions: base.sources.map(o => ({
          el: o.el,
          label: BATH_ELEMENT_LABELS[o.el],
          units: o.units,
          usable: o.usable,
          selected: row.sourceElement === o.el
        }))
      }
    })
    // 富余 → 短缺 排序（同件数按五系固定序，sort 稳定）
    const unitsList = rows.map(r => r.units)
    const max = Math.max(...unitsList)
    const min = Math.min(...unitsList)
    for (const r of rows) {
      if (max === min) {
        r.tag = ''
        r.tagType = 'default'
      } else if (r.units === max) {
        r.tag = '富余'
        r.tagType = 'success'
      } else if (r.units === min) {
        r.tag = '短缺'
        r.tagType = 'warning'
      } else {
        r.tag = ''
        r.tagType = 'default'
      }
    }
    return rows.sort((a, b) => b.units - a.units)
  })

  /** 顶部一句话：哪系多、哪系少、能怎么换 */
  const exchangeSummary = computed(() => {
    const tier = exchangeTier.value
    const rows = exchangeRows.value
    if (!rows.length) return ''
    const top = rows[0]
    const low = rows[rows.length - 1]
    if (!top.units) return `T${tier}：背包里还没有这一阶的五系底材`
    const head =
      top.units === low.units
        ? `T${tier}：五系各 ${top.units} 件`
        : `T${tier}：${top.label}系 ${top.units} 件（富余）· ${low.label}系 ${low.units} 件（短缺）`
    // 缺哪系就先答哪系：从最少的系往上找第一个现在能换的
    const target = [...rows].reverse().find(r => r.canExchange)
    if (!target) return `${head} —— 各系都凑不齐 3 件，去探索 / 秘境 / 封地仓补料`
    return `${head} → 可 3 ${BATH_ELEMENT_LABELS[target.sourceElement]} 换 2 ${target.label}`
  })

  const pickExchangeSource = (targetEl, sourceEl) => {
    const key = `${exchangeTier.value}:${targetEl}`
    const next = { ...exchangeSourceChoice.value }
    if (sourceEl) next[key] = sourceEl
    else delete next[key]
    exchangeSourceChoice.value = next
  }

  /** #38：封地仓的灵植 / 矿石不在兑换口径内（只认背包），就地说明取回即可用 */
  const estateStorageHint = computed(() => {
    const s = playerStore.estate?.storage || {}
    const herb = Math.floor(Number(s.herb) || 0)
    const ore = Math.floor(Number(s.ore) || 0)
    if (!herb && !ore) return ''
    const tier = productTierOf(playerStore.realmTier)
    return `封地仓另有灵植 ${herb} 件、矿石 ${ore} 件（不在兑换口径内）：在乡间建设取回后为 T${tier}、五系按药浴缺口分配，取回后即可在这里兑换。`
  })

  const doExchangeMaterial = el => {
    const row = exchangeRows.value.find(r => r.el === el)
    const res = playerStore.exchangeMaterial({
      tier: exchangeTier.value,
      targetElement: el,
      sourceElement: row?.sourceElement || undefined
    })
    if (!res.ok) {
      message.warning(res.message || '兑换失败')
      if (/凑不齐/.test(res.message || '')) {
        // #38 材料横幅细化（2026-12-23）：带上兑换阶位，横幅按「同阶三换二」口径给去处
        emitResourceShortage({
          resource: 'material',
          detail: res.message,
          material: { scene: 'exchange', tier: exchangeTier.value }
        })
      }
      return
    }
    message.success(
      `${BATH_ELEMENT_LABELS[res.sourceElement]}系 3 件 → ${BATH_ELEMENT_LABELS[res.targetElement]}系 2 件`
    )
  }

  // ---------- 宝匣买入 ----------
  /** 境界解锁（P41 #2）：真源在 shop.js，store 的 buyChest 也会再拦一次 */
  const isUnlocked = tier => isChestUnlockedAt(tier, playerStore.level)

  // 批量买入：一次买 10 箱（store 的 `buyChest(tier, count)` 本来就支持多件）
  const CHEST_BULK = 10

  const canAffordChest = (tier, count = 1) => {
    const price = chestPriceOf(tier, shopBonuses.value.chest)
    return price != null && (Number(playerStore.currency.spiritual) || 0) >= price * count
  }

  const buyChest = (chest, count = 1) => {
    const result = playerStore.buyChest(chest.tier, count)
    if (!result.ok) {
      message.error(result.message || '买入失败')
      // 2026-11-22 S2：灵石不够时给「去哪赚」，不只是一句红字
      if (/灵石不足/.test(result.message || '')) {
        emitResourceShortage({ resource: 'spiritual', detail: result.message })
      }
      return
    }
    message.success(`买入 ${chest.name} ×${result.count}，花费 ${formatSpiritual(result.cost)}`)
  }

  // ---------- 物品回收 ----------
  const PAGE_SIZE = 20
  const recycleCategory = ref('all')
  const recycleTier = ref('all')
  const page = ref(1)

  const categoryOptions = [
    { label: '全部类别', value: 'all' },
    ...SELLABLE_CATEGORIES.map(category => ({ label: category, value: category }))
  ]
  const tierOptions = [
    { label: '全部阶', value: 'all' },
    ...[1, 2, 3, 4, 5].map(tier => ({ label: `${tier} 阶`, value: tier }))
  ]

  /**
   * 回收页的完整清单：**包含已锁定 / 出战中的条目**，否则锁上之后
   * 那一行就消失、玩家再也解不开。价格仍是真源算的，视图只做筛选。
   */
  const recycleRows = computed(() => {
    const locked = playerStore.lockedSpecies || []
    const activePetId = playerStore.activePet?.id || null
    return (playerStore.items || [])
      .filter(item => SELLABLE_CATEGORIES.includes(item.category))
      .map(item => {
        const price = sellPriceOf(item, shopBonuses.value.sell)
        const units = unitsOf(item)
        const isLocked = !!item.baseId && locked.includes(item.baseId)
        const isActive = !!activePetId && item.id === activePetId
        return {
          item,
          price,
          units,
          // P57：灵植/灵材一行就是一整摞，卖出价 = 单价 × 件数
          total: price == null ? null : price * units,
          locked: isLocked,
          active: isActive,
          sellable: price != null && !isLocked && !isActive
        }
      })
      .filter(row => row.price != null)
  })

  const filteredRows = computed(() =>
    recycleRows.value.filter(row => {
      if (recycleCategory.value !== 'all' && row.item.category !== recycleCategory.value) return false
      if (recycleTier.value !== 'all' && Number(row.item.tier) !== recycleTier.value) return false
      return true
    })
  )

  const pagedRows = computed(() => {
    const start = (page.value - 1) * PAGE_SIZE
    return filteredRows.value.slice(start, start + PAGE_SIZE)
  })

  // 换筛选条件回到第一页，否则会停在一个空页
  watch([recycleCategory, recycleTier], () => {
    page.value = 1
  })

  /** 一键售出范围**不受筛选影响**：全部未锁定物品（设计 §4.1） */
  const sellableSummary = computed(() =>
    sumRecycle(playerStore.items, playerStore.recycleOptions())
  )

  /** 确认框用：按品类汇总可回收件数（固定按 SELLABLE_CATEGORIES 顺序，只列有件数的） */
  const sellableCategoryCountsOf = entries => {
    const counts = new Map()
    for (const entry of entries) {
      const category = entry.item?.category || '其他'
      counts.set(category, (counts.get(category) || 0) + (Number(entry.units) || 0))
    }
    return SELLABLE_CATEGORIES.map(category => ({
      category,
      count: counts.get(category) || 0
    })).filter(row => row.count > 0)
  }

  const toggleLock = row => {
    const nowLocked = playerStore.toggleSpeciesLock(row.item.baseId)
    message.success(`${row.item.name}：${nowLocked ? '已锁定，不再参与回收' : '已解除锁定'}`)
  }

  const confirmSellOne = row => {
    dialog.warning({
      title: '卖出物品',
      content: `确定卖出「${row.item.displayName || row.item.name}」${
        row.units > 1 ? `×${row.units}` : ''
      }，获得 ${formatSpiritual(row.total)}？`,
      positiveText: '卖出',
      negativeText: '取消',
      onPositiveClick: () => {
        const result = playerStore.sellItem(row.item.id)
        if (!result.ok) {
          message.error(result.message || '卖出失败')
          return
        }
        message.success(
          `卖出「${result.item.displayName || result.item.name}」${
            result.units > 1 ? `×${result.units}` : ''
          }，获得 ${formatSpiritual(result.price)}`
        )
      }
    })
  }

  const confirmSellAll = () => {
    const { count, total, entries } = sellableSummary.value
    if (!count) {
      message.warning('没有可出售的物品')
      return
    }
    const byCategory = sellableCategoryCountsOf(entries)
      .map(row => `${row.category} ${row.count} 件`)
      .join('、')
    dialog.warning({
      title: '一键售出',
      content: `将卖出 ${count} 件未锁定物品（${byCategory}），合计 ${formatSpiritual(total)}，确认？`,
      positiveText: '全部卖出',
      negativeText: '取消',
      onPositiveClick: () => {
        const result = playerStore.sellAllUnlocked()
        if (!result.ok) {
          message.error(result.message || '卖出失败')
          return
        }
        page.value = 1
        message.success(`已售出 ${result.count} 件，获得 ${formatSpiritual(result.total)}`)
      }
    })
  }

  // ---------- 侍妾池 ----------
  /**
   * 买侍妾。**先按内宅容量钳一次再计费** —— 和旧抽奖页同一条教训：
   * 否则玩家会花 10 个人的钱只拿到剩下的那几个。
   */
  const buyMaidens = count => {
    const room = playerStore.maidenDrawCapacity
    const draws = Math.min(count, room)
    if (draws <= 0) {
      message.error('内宅已满，无处安置')
      return
    }
    if (draws < count) message.warning(`内宅将满，本次只迎入 ${draws} 位`)

    const pool = MAIDEN.value
    const cost = draws * maidenPrice.value
    const costText = pool.currency === 'spiritual' ? formatSpiritual(cost) : formatSecular(cost)
    if (!playerStore.spendCurrency(pool.currency, cost)) {
      const detail =
        pool.currency === 'spiritual'
          ? `修仙层不足：需要 ${costText}`
          : `凡俗层不足：需要 ${costText}，可先在「兑换」页换`
      message.error(detail)
      emitResourceShortage({ resource: pool.currency === 'spiritual' ? 'spiritual' : 'secular', detail })
      return
    }
    const result = playerStore.recruitMaidens(draws)
    if (!result.success) {
      // 兜底退款：正常走不到（容量已经钳过），但扣钱后不给人是不能接受的
      playerStore.gainCurrency(pool.currency, cost)
      message.error(result.message || '迎入失败')
      return
    }
    message.success(`迎入 ${draws} 位 · 花费 ${costText}`)
  }

  const doBuySpiritual = () => {
    const result = playerStore.exchangeSecularToSpiritual(exchangeCount.value)
    if (!result.ok) {
      const detail = `凡俗层不足：需要 ${formatSecular(result.costSecular)}`
      message.error(detail)
      emitResourceShortage({ resource: 'secular', detail })
      return
    }
    message.success(`买入 ${result.gainedSpiritual} 一阶，花费 ${formatSecular(result.costSecular)}`)
  }

  const doSellSpiritual = () => {
    const result = playerStore.exchangeSpiritualToSecular(exchangeCount.value)
    if (!result.ok) {
      const detail = `修仙层不足：需要 ${result.costSpiritual} 一阶`
      message.error(detail)
      emitResourceShortage({ resource: 'spiritual', detail })
      return
    }
    message.success(`卖出 ${result.costSpiritual} 一阶，得到 ${formatSecular(result.gainedSecular)}`)
  }
</script>

<style scoped>
  /* 页签条与页面标题同缩进 16px（UI 视觉规范 §1.3，2026-10-31） */
  :deep(.n-tabs-nav) {
    padding-left: 16px;
  }

  .wallet {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0 0 12px;
  }

  .stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .row-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .source-picks {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 12px 0;
  }

  .table-gap {
    margin-top: 10px;
  }
</style>
