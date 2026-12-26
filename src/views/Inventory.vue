<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题取消，最外层无边框卡片也去掉 ——
         卡片自带的内边距会让 6 个页签比别的页多缩进一层。 -->
    <n-layout-content>
        <n-tabs ref="invTabsRef" type="line" class="inv-tabs">
          <n-tab-pane name="equipment" tab="装备">
            <!-- P36 一键装备（《装备系统》§12.1）：桂冈 5 槽 + 所有出战子嗣的攻/防两槽 -->
            <section class="inv-summary">
              <div class="inv-sum-row">
                <span class="inv-sum-key">已装备</span>
                <span class="inv-sum-item">{{ equippedCount }} / {{ equipmentSlotCount }} 槽</span>
                <span class="inv-sum-item is-dim">
                  一键装备：桂冈 5 槽 + 出战子嗣的攻/防两槽一起穿，换下的回背包（不卖）·
                  点下方槽位卡片可查看该部位全部装备（高阶在前）
                </span>
              </div>
              <div class="inv-sum-row">
                <span class="inv-sum-key">操作</span>
                <n-button size="small" type="primary" :disabled="!playerStore.items?.length" @click="handleAutoEquip">
                  一键装备
                </n-button>
              </div>
            </section>
            <div class="inv-grid">
              <div
                v-for="(name, type) in equipmentTypes"
                :key="type"
                class="inv-card is-clickable"
                @click="showEquipmentList(type)"
              >
                <div class="inv-main">
                  <div class="inv-head">
                    <span class="inv-name">{{ name }}</span>
                    <span v-if="!playerStore.equippedArtifacts[type]" class="inv-count">
                      未装备 · 背包 {{ equipmentCountOf(type) }} 件
                    </span>
                    <span v-else-if="equipmentCountOf(type) > 1" class="inv-count">
                      另有 {{ equipmentCountOf(type) - 1 }} 件
                    </span>
                  </div>
                  <template v-if="playerStore.equippedArtifacts[type]">
                    <div class="inv-meta">
                      <n-tag
                        size="small"
                        type="warning"
                        :class="itemColorClassOf(
                          playerStore.equippedArtifacts[type].tier ?? 1,
                          playerStore.equippedArtifacts[type].quality
                        )"
                      >
                        {{ playerStore.equippedArtifacts[type].tier ?? 1 }} 阶
                      </n-tag>
                      <n-tag size="small" type="info">
                        {{ playerStore.equippedArtifacts[type].qualityInfo?.name || '—' }}
                      </n-tag>
                    </div>
                    <div class="inv-desc">{{ playerStore.equippedArtifacts[type].name }}</div>
                    <!-- P59-2（2026-11-16）：词条与属性直接摆出来，不用再点「详细」 -->
                    <div v-if="equippedTraitsTextOf(playerStore.equippedArtifacts[type])" class="inv-desc">
                      词条：{{ equippedTraitsTextOf(playerStore.equippedArtifacts[type]) }}
                    </div>
                    <div v-if="equippedStatsTextOf(playerStore.equippedArtifacts[type])" class="inv-desc">
                      属性：{{ equippedStatsTextOf(playerStore.equippedArtifacts[type]) }}
                    </div>
                  </template>
                </div>
                <div v-if="playerStore.equippedArtifacts[type]" class="inv-actions">
                  <n-button
                    size="tiny"
                    @click.stop="showEquipmentDetails(playerStore.equippedArtifacts[type])"
                  >
                    详细
                  </n-button>
                  <n-button size="tiny" type="error" @click.stop="unequipItem(type)">卸下</n-button>
                </div>
              </div>
            </div>
          </n-tab-pane>
          <n-tab-pane name="materials" tab="材料">
            <!-- 灵材箱（B15-c #1，2026-11-08）：宝匣的「灵材」大类现在掉箱子，这里一键全开 -->
            <section v-if="materialBoxStats.units" class="inv-summary">
              <div class="inv-sum-row">
                <span class="inv-sum-key">灵材箱</span>
                <span class="inv-sum-item">共 {{ fmtUnits(materialBoxStats.units) }} 个</span>
                <span v-for="row in materialBoxStats.byTier" :key="row.tier" class="inv-sum-item">
                  {{ row.tier }} 阶 {{ fmtUnits(row.count) }}
                </span>
                <span class="inv-sum-item is-dim">
                  每箱开 {{ MATERIAL_BOX_UNITS }} 件同阶灵材（尽量不重样）
                </span>
              </div>
              <div class="inv-sum-row">
                <n-button size="small" type="primary" @click="handleOpenAllMaterialBoxes">
                  一键全开
                </n-button>
              </div>
            </section>
            <!-- 材料总览（B15-c #2，2026-11-08）：表格 + 筛选 + 统计。
                 原来卡片网格在 100+ 品种时要长滚动找货 —— 改成一行一品种、表头点一下切排序。
                 灵草（旧库存）并进同一张表；丹符阵仍是单独页签（终端产品，不是底材）。 -->
            <template v-if="materialRows.length">
              <div class="filters">
                <n-select
                  v-model:value="materialElements"
                  multiple
                  clearable
                  size="small"
                  :options="materialElementOptions"
                  placeholder="五系"
                  style="width: 210px"
                />
                <n-select
                  v-model:value="materialTiers"
                  multiple
                  clearable
                  size="small"
                  :options="materialTierOptions"
                  placeholder="品阶"
                  style="width: 190px"
                />
                <n-input
                  v-model:value="materialKeyword"
                  size="small"
                  clearable
                  placeholder="搜索名称 / 品类"
                  style="width: 180px"
                />
                <n-button
                  v-if="materialFilterActive"
                  size="small"
                  quaternary
                  @click="resetMaterialFilters"
                >
                  清除筛选
                </n-button>
                <!-- 2026-12-24（玩家反馈第 3 条）：按类诊断 —— 库存 / 参考日供 / 当前缺口（纯展示） -->
                <n-button size="small" secondary @click="showMaterialDiagnosis = true">
                  按类诊断
                </n-button>
              </div>

              <!-- 统计口径 = 全表（含灵草）；筛选结果单独一行，别让统计跟着筛选跳 -->
              <section class="inv-summary">
                <div class="inv-sum-row">
                  <span class="inv-sum-key">五系</span>
                  <span v-for="el in MATERIAL_ELEMENTS" :key="el.key" class="inv-sum-item">
                    {{ el.label }} {{ fmtUnits(materialStats.byElement[el.key]) }}
                  </span>
                  <span v-if="materialStats.byElement.none" class="inv-sum-item is-dim">
                    无系 {{ fmtUnits(materialStats.byElement.none) }}
                  </span>
                </div>
                <div class="inv-sum-row">
                  <span class="inv-sum-key">品阶</span>
                  <span v-for="row in materialStats.byTier" :key="row.tier" class="inv-sum-item">
                    {{ row.label }} {{ fmtUnits(row.count) }}
                  </span>
                </div>
                <div class="inv-sum-row">
                  <span class="inv-sum-key">总览</span>
                  <span class="inv-sum-item">
                    {{ materialStats.groups }} 种 · {{ fmtUnits(materialStats.units) }} 件
                  </span>
                  <span class="inv-sum-item" :class="{ 'is-warn': materialStats.lockedGroups > 0 }">
                    已锁定 {{ materialStats.lockedGroups }} 种 · {{ fmtUnits(materialStats.lockedUnits) }} 件
                  </span>
                  <span v-if="materialFilterActive" class="inv-sum-item is-warn">
                    筛选后 {{ filteredMaterialRows.length }} 种 · {{ fmtUnits(filteredMaterialUnits) }} 件
                  </span>
                </div>
              </section>

              <div v-if="filteredMaterialRows.length" class="mat-table-wrap">
                <n-table :bordered="false" :single-line="false" size="small" class="table-gap">
                  <thead>
                    <tr>
                      <th class="mat-th-sort" @click="toggleMaterialSort('name')">
                        名称<span class="mat-sort">{{ materialSortMark('name') }}</span>
                      </th>
                      <th>品类</th>
                      <th>系</th>
                      <th class="mat-th-sort" @click="toggleMaterialSort('tier')">
                        阶<span class="mat-sort">{{ materialSortMark('tier') }}</span>
                      </th>
                      <th class="mat-th-sort" @click="toggleMaterialSort('count')">
                        数量<span class="mat-sort">{{ materialSortMark('count') }}</span>
                      </th>
                      <th>占比</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in pagedMaterialRows"
                      :key="row.key"
                      :class="{ 'is-locked': row.locked }"
                    >
                      <td :class="itemColorClassOf(row.tier, row.quality)">{{ row.name }}</td>
                      <td>{{ row.category }}</td>
                      <td>{{ row.elementLabel }}</td>
                      <td>{{ row.tier ? `${row.tier} 阶` : '—' }}</td>
                      <td>{{ fmtUnits(row.count) }}</td>
                      <td>
                        <div class="mat-share">
                          <span class="mat-share-track">
                            <span class="mat-share-bar" :style="{ width: `${row.sharePercent}%` }" />
                          </span>
                          <span class="mat-share-text">{{ row.sharePercent }}%</span>
                        </div>
                      </td>
                      <td>
                        <!-- B4b 品种锁：只对材料条目成立；灵草（旧库存）没有品种锁 -->
                        <n-button
                          v-if="row.kind === 'item'"
                          size="tiny"
                          :type="row.locked ? 'warning' : 'default'"
                          :secondary="!row.locked"
                          @click="toggleLock(row)"
                        >
                          {{ row.locked ? '已锁定' : '锁定' }}
                        </n-button>
                        <span v-else class="mat-na">—</span>
                      </td>
                    </tr>
                  </tbody>
                </n-table>
              </div>
              <n-empty
                v-else
                description="没有符合筛选条件的材料"
                style="margin-top: 12px"
              >
                <template #extra>
                  <n-button size="small" @click="resetMaterialFilters">清除筛选</n-button>
                </template>
              </n-empty>

              <n-pagination
                v-if="filteredMaterialRows.length > MATERIAL_PAGE_SIZE"
                v-model:page="materialPage"
                :page-size="MATERIAL_PAGE_SIZE"
                :item-count="filteredMaterialRows.length"
                class="table-gap"
              />

              <n-text depth="3" style="font-size: 12px; display: block; margin-top: 10px">
                锁定 = 这个品种（不分成色）不进药浴（浴桶 / 药浴池）、不参与一键回收与三换二。
                灵草是旧库存，不参与药浴与百艺，也没有品种锁。
              </n-text>
            </template>
            <n-empty
              v-else
              :description="
                materialBoxStats.units
                  ? '灵材箱开出的灵材会出现在这里'
                  : '探索采到的灵植 / 灵材会出现在这里'
              "
            />
          </n-tab-pane>
          <n-tab-pane name="chests" tab="宝匣">
            <section class="inv-summary">
              <div class="inv-sum-row">
                <span class="inv-sum-key">总览</span>
                <span class="inv-sum-item">共 {{ fmtUnits(chestStats.total) }} 个</span>
                <span v-if="chestStats.groups" class="inv-sum-item">
                  {{ chestStats.groups }} 个阶位有货
                </span>
                <span v-if="chestStats.bonus" class="inv-sum-item">
                  其中 {{ fmtUnits(chestStats.bonus) }} 个带难度加成
                </span>
                <span v-for="row in chestStats.byTier" :key="row.tier" class="inv-sum-item">
                  {{ row.name }}阶 {{ fmtUnits(row.count) }}
                </span>
              </div>
              <div class="inv-sum-row">
                <span class="inv-sum-key">提示</span>
                <span class="inv-sum-item is-dim">
                  连开最多 10 个、批量开一次 100 个；开出的灵器 / 灵宠 / 残页直接进背包，灵石直接入库
                </span>
              </div>
            </section>
            <div class="inv-grid">
              <div
                v-for="chest in chestList"
                :key="chest.tier"
                class="inv-card"
                :class="{ 'is-empty': chest.count <= 0 }"
              >
                <div class="inv-main">
                  <div class="inv-head">
                    <span class="inv-name" :class="chestTierColorClassOf(chest.tier)">{{ chest.name }}阶宝匣</span>
                    <span class="inv-count">×{{ fmtUnits(chest.count) }}</span>
                  </div>
                  <div class="inv-meta">
                    <n-tag size="small" type="warning" :class="chestTierColorClassOf(chest.tier)">
                      {{ chest.tier }} 阶
                    </n-tag>
                    <n-tag
                      v-for="row in chest.bonus"
                      :key="row.level"
                      size="small"
                      type="success"
                    >
                      开箱 +{{ row.level }} ×{{ fmtUnits(row.count) }}
                    </n-tag>
                  </div>
                </div>
                <div class="inv-actions">
                  <n-button
                    size="small"
                    type="primary"
                    :disabled="chest.count <= 0"
                    @click="handleOpenChest(chest.tier, 1)"
                  >
                    开启
                  </n-button>
                  <n-button
                    size="small"
                    secondary
                    type="primary"
                    :disabled="chest.count < 2"
                    @click="handleOpenChest(chest.tier, 10)"
                  >
                    连开 ×{{ Math.min(chest.count, 10) }}
                  </n-button>
                  <!-- 2026-11-25 #9：大量宝匣（如秘境扫荡攒到几千个）不逐个点；只在够 100 个时出现 -->
                  <n-button
                    v-if="chest.count >= 100"
                    size="small"
                    secondary
                    type="warning"
                    @click="handleOpenChest(chest.tier, 100)"
                  >
                    批量开 ×100
                  </n-button>
                  <!-- 2026-12-01 #17：扫荡攒到上千个时 ×100 也嫌慢；只在够 1000 个时出现。
                       ⚠ 打开箱循环里逐箱 buildFragmentPool() 是有意的（开箱学到残页会改池），
                       别为性能把它提到循环外。 -->
                  <n-button
                    v-if="chest.count >= 1000"
                    size="small"
                    secondary
                    type="warning"
                    @click="handleOpenChest(chest.tier, 1000)"
                  >
                    批量开 ×1000
                  </n-button>
                </div>
              </div>
            </div>
          </n-tab-pane>
          <!-- 气运轮盘（2026-11-24，《模块二》§6.0.2）：与宝匣并列。
               2026-11-25 #12：页签自身亮红点 + 「待抽 N 次」，让背包红点有解释。 -->
          <n-tab-pane name="wheel">
            <template #tab>
              <span class="inv-tab-label">
                气运轮盘
                <span v-if="lotteryPending > 0" class="inv-tab-dot" aria-label="有未抽次数" />
                <span v-if="lotteryPending > 0" class="inv-tab-count">待抽 {{ lotteryPending }} 次</span>
              </span>
            </template>
            <LuckWheel />
          </n-tab-pane>
          <n-tab-pane name="special" tab="特殊道具">
            <template v-if="specialList.length">
              <section class="inv-summary">
                <div class="inv-sum-row">
                  <span class="inv-sum-key">总览</span>
                  <span class="inv-sum-item">{{ specialList.length }} 种 · {{ fmtUnits(specialUnits) }} 件</span>
                  <span class="inv-sum-item is-dim">用途未知，暂不可使用（后续版本开放）</span>
                </div>
              </section>
              <div class="inv-grid">
                <div v-for="item in specialList" :key="item.id" class="inv-card">
                  <div class="inv-main">
                    <div class="inv-head">
                      <span class="inv-name">{{ item.name }}</span>
                      <span class="inv-count">×{{ fmtUnits(item.count) }}</span>
                    </div>
                    <div class="inv-meta">
                      <n-tag size="small" type="info">特殊道具</n-tag>
                      <n-tag size="small" type="warning">后续版本开放</n-tag>
                    </div>
                    <div class="inv-desc">{{ item.description }}</div>
                  </div>
                </div>
              </div>
            </template>
            <n-empty v-else description="开宝匣有机会得到用途未知的特殊道具" />
          </n-tab-pane>
          <n-tab-pane name="consumables" tab="丹符阵">
            <template v-if="groupedConsumables.length">
              <section class="inv-summary">
                <div class="inv-sum-row">
                  <span class="inv-sum-key">总览</span>
                  <span class="inv-sum-item">
                    {{ consumableStats.groups }} 种 · {{ fmtUnits(consumableStats.units) }} 件
                  </span>
                  <span class="inv-sum-item is-dim">
                    秘境里自动使用（B11-a3 接入）；同配方同阶可叠加数量
                  </span>
                </div>
              </section>
              <div class="inv-grid">
                <div
                  v-for="item in groupedConsumables"
                  :key="item.id || item.baseId"
                  class="inv-card"
                >
                  <div class="inv-main">
                    <div class="inv-head">
                      <span class="inv-name" :class="itemColorClassOf(item.tier ?? 1, item.quality)">{{ item.name }}</span>
                      <span class="inv-count">×{{ fmtUnits(unitsOf(item)) }}</span>
                    </div>
                    <div class="inv-meta">
                      <n-tag size="small" type="info" :bordered="false">
                        {{ item.category }} · {{ item.tier }} 阶
                      </n-tag>
                      <n-tag v-if="item.effectText" size="small" :bordered="false">
                        {{ item.effectText }}
                      </n-tag>
                    </div>
                    <div class="inv-desc">{{ item.desc }}</div>
                  </div>
                  <div class="inv-actions">
                    <n-tag size="tiny" :bordered="false">秘境自动</n-tag>
                  </div>
                </div>
              </div>
            </template>
            <n-empty v-else description="百艺做出来的丹药 / 符箓 / 阵法会出现在这里" />
          </n-tab-pane>
          <n-tab-pane name="pets" tab="灵宠">
            <n-alert
              v-if="playerStore.petCultivationPaused"
              type="warning"
              :bordered="false"
              style="margin-bottom: 12px"
            >
              桂冈修为已满，且被突破门槛挡住 —— 打坐已停止，出战灵宠的同修也随之暂停。
              桂冈突破后会自动继续（不是灵兽系统坏了）。
            </n-alert>
            <section class="inv-summary">
              <div class="inv-sum-row">
                <span class="inv-sum-key">总览</span>
                <span class="inv-sum-item">{{ petStats.total }} 只</span>
                <span v-for="row in petStats.byQuality" :key="row.key" class="inv-sum-item">
                  {{ row.label }} {{ row.count }}
                </span>
                <span class="inv-sum-item" :class="{ 'is-warn': !playerStore.activePet }">
                  {{
                    playerStore.activePet
                      ? `出战：${petDisplayNameOf(playerStore.activePet)}`
                      : '未出战'
                  }}
                </span>
              </div>
              <div class="inv-sum-row">
                <span class="inv-sum-key">筛选</span>
                <n-select
                  v-model:value="filterDimension"
                  :options="filterDimensionOptions"
                  style="width: 96px"
                />
                <n-select
                  v-model:value="selectedRarityToRelease"
                  :options="options"
                  :placeholder="filterDimension === 'quality' ? '选择放生成色' : '选择放生阶位'"
                  style="width: 128px"
                />
                <span class="inv-sum-key">排序</span>
                <n-select
                  v-model:value="petSortMode"
                  :options="petSortOptions"
                  style="width: 156px"
                />
                <n-button
                  size="small"
                  :disabled="!petStats.total"
                  title="把一只灵兽当狗粮喂给主兽（吞噬）"
                  @click="openPetEnhance"
                >
                  强化
                </n-button>
                <n-button
                  size="small"
                  @click="showBatchReleaseConfirm = true"
                  :disabled="!petStats.total"
                >
                  一键放生
                </n-button>
                <span class="inv-sum-item is-dim">放生不返还已消耗的道具</span>
              </div>
            </section>
            <n-modal v-model:show="showBatchReleaseConfirm" preset="dialog" title="批量放生确认" style="width: 600px">
              <p>
                确定要放生{{ releaseFilterLabel() }}的未出战灵宠共
                <b>{{ batchReleaseCount }}</b> 只吗？此操作不可撤销。
              </p>
              <n-space justify="end" style="margin-top: 16px">
                <n-button size="small" @click="showBatchReleaseConfirm = false">取消</n-button>
                <n-button size="small" type="error" :disabled="batchReleaseCount === 0" @click="batchReleasePets">
                  确认放生
                </n-button>
              </n-space>
            </n-modal>
            <!-- 强化 = 吞噬（2026-11-18：用户反馈吞噬藏在详情弹窗里，找不到） -->
            <n-modal
              v-model:show="showPetEnhanceModal"
              preset="dialog"
              title="灵兽强化 · 吞噬"
              style="width: 600px"
              @after-leave="resetPetEnhance"
            >
              <n-alert type="info" :bordered="false">
                把一只灵兽当狗粮喂给主兽，它<b>累计的全部同修经验 1:1 转入</b>
                （免费、无倍率），狗粮消失。品阶不变；主兽满级时溢出的经验作废。
                出战中 / 秘境征战中的灵兽不能当狗粮。
              </n-alert>
              <n-space vertical style="margin-top: 12px">
                <n-select
                  v-model:value="petEnhanceTargetId"
                  :options="petEnhanceTargetOptions"
                  placeholder="主灵兽（要变强的那只）"
                  clearable
                  @update:value="onPetEnhanceTargetChange"
                />
                <n-select
                  v-model:value="petEnhanceFoodId"
                  :options="petEnhanceFoodOptions"
                  :disabled="!petEnhanceTarget"
                  placeholder="狗粮灵兽（会被吃掉）"
                  clearable
                />
                <n-alert v-if="petEnhancePreview" :type="petEnhancePreview.drops ? 'error' : 'success'" :bordered="false">
                  「{{ petEnhancePreview.targetName }}」Lv.{{ petEnhancePreview.targetLevel }} →
                  <b>Lv.{{ petEnhancePreview.plan.level }}</b> ·
                  战力 {{ petEnhancePreview.powerBefore }} → <b>{{ petEnhancePreview.powerAfter }}</b>
                  <br />对比狗粮「{{ petEnhancePreview.foodName }}」：战力 {{ petEnhancePreview.foodPower }} →
                  吞噬后 <b>{{ petEnhancePreview.powerAfter }}</b>
                  （{{ petEnhancePreview.delta >= 0 ? '+' : '' }}{{ petEnhancePreview.delta }}）
                  <template v-if="petEnhancePreview.plan.lostXp > 0">
                    <br />⚠ 溢出经验 {{ Math.round(petEnhancePreview.plan.lostXp).toLocaleString() }} 会作废（已达上限）。
                  </template>
                </n-alert>
                <n-button
                  :type="petEnhancePreview?.drops ? 'error' : 'primary'"
                  :disabled="!petEnhancePreview"
                  @click="requestPetEnhanceDevour"
                >
                  {{ petEnhancePreview?.drops ? '吞噬（战力会下降）' : '吞噬' }}
                </n-button>
              </n-space>
              <n-modal v-model:show="showPetEnhanceConfirm" preset="dialog" title="确认吞噬" style="width: 560px">
                <p v-if="petEnhancePreview">
                  吞噬后战力预计下降 <b>{{ -petEnhancePreview.delta }}</b> 点
                  （狗粮「{{ petEnhancePreview.foodName }}」{{ petEnhancePreview.foodPower }} →
                  主兽吞噬后 {{ petEnhancePreview.powerAfter }}），是否确认？
                </p>
                <n-space justify="end" style="margin-top: 16px">
                  <n-button size="small" @click="showPetEnhanceConfirm = false">取消</n-button>
                  <n-button size="small" type="error" @click="confirmPetEnhanceDevour">确认吞噬</n-button>
                </n-space>
              </n-modal>
            </n-modal>
            <n-pagination
              v-if="filteredPets.length > 12"
              v-model:page="currentPage"
              :page-size="pageSize"
              :item-count="filteredPets.length"
              @update:page-size="onPageSizeChange"
              :page-slot="7"
              style="margin-bottom: 12px"
            />
            <div v-if="displayPets.length" class="inv-grid">
              <div v-for="pet in displayPets" :key="pet.id" class="inv-card">
                <div class="inv-main">
                  <div class="inv-head">
                    <!-- B15-b #2：新档带「阶·名字」，老档没有 tier 就只显示名字 -->
                    <span class="inv-name">{{ petDisplayNameOf(pet) }}</span>
                  </div>
                  <div class="inv-meta">
                    <!-- 老档没有阶：不显示空格子，也不硬凑「一阶」 -->
                    <n-tag v-if="petTierNameOf(pet)" size="small" :bordered="false">
                      {{ petTierNameOf(pet) }}
                    </n-tag>
                    <n-tag size="small" :style="{ color: petQualityInfoOf(pet).color }">
                      {{ petQualityInfoOf(pet).name }}
                    </n-tag>
                    <n-tag size="small">同修 Lv.{{ pet.level || 1 }} / {{ petLevelCap(pet) }}</n-tag>
                    <n-tag v-if="petSameSeries(pet)" size="small" type="success">本命同源</n-tag>
                    <!-- 零散 #3：兽苑受益中的灵兽（未出战、战力降序前 2/4/6 只） -->
                    <n-tag v-if="petInGarden(pet)" size="small" type="warning" :bordered="false">兽苑</n-tag>
                  </div>
                  <div class="inv-desc">{{ pet.description }}</div>
                </div>
                <div class="inv-actions">
                  <n-button size="tiny" type="primary" @click="useItem(pet)">
                    {{ playerStore.activePet?.id === pet.id ? '召回' : '出战' }}
                  </n-button>
                  <n-button size="tiny" @click="showPetDetails(pet)">详情</n-button>
                </div>
              </div>
            </div>
            <n-empty
              v-else
              :description="petStats.total ? '没有符合筛选的灵宠' : '开宝匣有机会得到灵宠'"
            />
          </n-tab-pane>
        </n-tabs>
    </n-layout-content>
  </n-layout>
  <!-- 灵宠详情弹窗 -->
  <n-modal
    v-model:show="showPetModal"
    preset="dialog"
    title="灵宠详情"
    style="width: 600px"
    @after-leave="resetDevour"
  >
    <template v-if="selectedPet">
      <n-descriptions bordered>
        <n-descriptions-item label="名称">{{ selectedPet.name }}</n-descriptions-item>
        <!-- B15-b #2：老档（P43 之前）没有 tier / species，按「无」显示，不猜 -->
        <n-descriptions-item label="阶">
          {{ petTierNameOf(selectedPet) || '—（旧档）' }}
        </n-descriptions-item>
        <n-descriptions-item label="种类">
          {{ petKindOf(selectedPet) || '—（旧档）' }}
        </n-descriptions-item>
        <n-descriptions-item label="成色">
          <n-tag :style="{ color: petQualityInfoOf(selectedPet).color }">
            {{ petQualityInfoOf(selectedPet).name }}
          </n-tag>
        </n-descriptions-item>
        <n-descriptions-item label="同修等级">
          Lv.{{ selectedPet.level || 1 }} / {{ petLevelCap(selectedPet) }}
        </n-descriptions-item>
        <n-descriptions-item label="本级经验">
          {{ Math.floor(selectedPet.xp || 0) }} / {{ petXpNeed(selectedPet) }}
        </n-descriptions-item>
        <n-descriptions-item label="面板来源" :span="2">
          <template v-if="petTierOf(selectedPet)">
            白板(T{{ petTierOf(selectedPet) }}) × 成色 × 本体乘区（按同修等级）；随同修等级成长
          </template>
          <template v-else>旧档实例沿用保存时的面板，随同修等级成长</template>
        </n-descriptions-item>
      </n-descriptions>
      <n-divider>同修</n-divider>
      <n-alert v-if="playerStore.petCultivationPaused" type="warning" :bordered="false">
        桂冈修为已满，且被突破门槛挡住 —— 打坐已停止，同修也暂停。桂冈突破后会自动继续。
      </n-alert>
      <n-alert type="info" :bordered="false">
        桂冈镇守打坐时，出战的灵兽额外获得 50% 修为经验（不扣桂冈）。
        封地建了<b>兽苑</b>后，未出战的灵兽每只再拿 25%（Lv1/2/3 受益 2/4/6 只，按战力降序）。
        上限 = 桂冈小境界{{ petSameSeries(selectedPet) ? ' + 1（本命同源）' : '' }}。
        <template v-if="petInGarden(selectedPet)">本兽<b>正在兽苑受益</b>。</template>
      </n-alert>
      <n-divider>吞噬</n-divider>
      <n-alert type="info" :bordered="false">
        把另一只灵兽当狗粮喂给本兽，它<b>累计的全部同修经验 1:1 转入</b>（免费、无倍率），狗粮消失。
        品阶不变；本兽已满级时溢出的经验作废。
      </n-alert>
      <n-space vertical>
        <n-select
          v-model:value="devourFoodId"
          :options="devourFoodOptions"
          placeholder="选择狗粮灵兽"
          clearable
          size="small"
        />
        <n-alert v-if="devourPreview" :type="devourPreview.drops ? 'error' : 'success'" :bordered="false">
          主兽：Lv.{{ selectedPet.level || 1 }} → <b>Lv.{{ devourPreview.plan.level }}</b> ·
          战力 {{ devourPreview.powerBefore }} → <b>{{ devourPreview.powerAfter }}</b>
          <br />对比狗粮：战力 {{ devourPreview.foodPower }} → 吞噬后 <b>{{ devourPreview.powerAfter }}</b>
          （{{ devourPreview.delta >= 0 ? '+' : '' }}{{ devourPreview.delta }}）
          <template v-if="devourPreview.plan.lostXp > 0">
            <br />⚠ 溢出经验 {{ Math.round(devourPreview.plan.lostXp).toLocaleString() }} 会作废（已达上限）。
          </template>
        </n-alert>
        <n-button
          size="small"
          :type="devourPreview?.drops ? 'error' : 'primary'"
          :disabled="!devourPreview"
          @click="requestDevour"
        >
          {{ devourPreview?.drops ? '吞噬（战力会下降）' : '吞噬' }}
        </n-button>
      </n-space>
      <n-modal v-model:show="showDevourConfirm" preset="dialog" title="确认吞噬" style="width: 560px">
        <p v-if="devourPreview">
          吞噬后战力预计下降 <b>{{ -devourPreview.delta }}</b> 点
          （狗粮 {{ devourPreview.foodPower }} → 主兽吞噬后 {{ devourPreview.powerAfter }}），是否确认？
        </p>
        <n-space justify="end" style="margin-top: 16px">
          <n-button size="small" @click="showDevourConfirm = false">取消</n-button>
          <n-button size="small" type="error" @click="confirmDevour">确认吞噬</n-button>
        </n-space>
      </n-modal>
      <n-divider>灵宠属性</n-divider>
      <n-collapse>
        <n-collapse-item title="展开" name="1">
          <n-divider>基础属性</n-divider>
          <n-descriptions bordered :column="2">
            <n-descriptions-item label="攻击力">{{ Math.round(petLivePanel(selectedPet).attack) }}</n-descriptions-item>
            <n-descriptions-item label="生命值">{{ Math.round(petLivePanel(selectedPet).health) }}</n-descriptions-item>
            <n-descriptions-item label="防御力">{{ Math.round(petLivePanel(selectedPet).defense) }}</n-descriptions-item>
            <n-descriptions-item label="速度">{{ Math.round(petLivePanel(selectedPet).speed) }}</n-descriptions-item>
          </n-descriptions>
          <n-divider>战斗属性</n-divider>
          <n-descriptions bordered :column="3">
            <n-descriptions-item label="暴击率">
              {{ ((selectedPet.combatAttributes?.critRate || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="连击率">
              {{ ((selectedPet.combatAttributes?.comboRate || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="反击率">
              {{ ((selectedPet.combatAttributes?.counterRate || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="眩晕率">
              {{ ((selectedPet.combatAttributes?.stunRate || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="闪避率">
              {{ ((selectedPet.combatAttributes?.dodgeRate || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="吸血率">
              {{ ((selectedPet.combatAttributes?.vampireRate || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
          </n-descriptions>
          <n-divider>战斗抗性</n-divider>
          <n-descriptions bordered :column="3">
            <n-descriptions-item label="抗暴击">
              {{ ((selectedPet.combatAttributes?.critResist || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="抗连击">
              {{ ((selectedPet.combatAttributes?.comboResist || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="抗反击">
              {{ ((selectedPet.combatAttributes?.counterResist || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="抗眩晕">
              {{ ((selectedPet.combatAttributes?.stunResist || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="抗闪避">
              {{ ((selectedPet.combatAttributes?.dodgeResist || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="抗吸血">
              {{ ((selectedPet.combatAttributes?.vampireResist || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
          </n-descriptions>
          <n-divider>特殊属性</n-divider>
          <n-descriptions bordered :column="3">
            <n-descriptions-item label="强化治疗">
              {{ ((selectedPet.combatAttributes?.healBoost || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="强化爆伤">
              {{ ((selectedPet.combatAttributes?.critDamageBoost || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="弱化爆伤">
              {{ ((selectedPet.combatAttributes?.critDamageReduce || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="最终增伤">
              {{ ((selectedPet.combatAttributes?.finalDamageBoost || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="最终减伤">
              {{ ((selectedPet.combatAttributes?.finalDamageReduce || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="战斗属性提升">
              {{ ((selectedPet.combatAttributes?.combatBoost || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
            <n-descriptions-item label="战斗抗性提升">
              {{ ((selectedPet.combatAttributes?.resistanceBoost || 0) * 100).toFixed(1) }}%
            </n-descriptions-item>
          </n-descriptions>
        </n-collapse-item>
      </n-collapse>
      <n-divider>操作</n-divider>
      <n-space vertical>
        <n-space justify="space-between">
          <span>放生灵宠（不会返还已消耗的道具）</span>
          <n-button size="small" type="error" @click="confirmReleasePet(selectedPet)">放生灵宠</n-button>
          <n-modal v-model:show="showReleaseConfirm" preset="dialog" title="灵宠放生" style="width: 600px">
            <template v-if="petToRelease">
              <p>确定要放生 {{ petToRelease.name }} 吗？此操作不可撤销，且不会返还已消耗的道具。</p>
              <n-space justify="end" style="margin-top: 16px">
                <n-button size="small" @click="cancelReleasePet">取消</n-button>
                <n-button size="small" type="error" @click="releasePet">确认放生</n-button>
              </n-space>
            </template>
          </n-modal>
        </n-space>
      </n-space>
    </template>
  </n-modal>
  <!-- 装备列表弹窗 -->
  <n-modal
    v-model:show="showEquipmentModal"
    preset="dialog"
    :title="`${equipmentTypes[selectedEquipmentType]}列表`"
    style="width: 800px"
  >
    <n-space vertical>
      <n-space justify="space-between">
        <n-select v-model:value="selectedQuality" :options="qualityOptions" style="width: 150px" />
        <n-button type="warning" :disabled="equipmentList.length === 0" @click="batchSellEquipments">一键卖出</n-button>
      </n-space>
      <n-pagination
        v-model:page="currentEquipmentPage"
        :page-size="equipmentPageSize"
        :item-count="filteredEquipmentList.length"
        v-if="equipmentList.length > 8"
        @update:page-size="onEquipmentPageSizeChange"
        :page-slot="7"
      />
      <div v-if="equipmentList.length" class="inv-grid">
        <div
          v-for="equipment in equipmentList"
          :key="equipment.id"
          class="inv-card is-clickable"
          @click="showEquipmentDetails(equipment)"
        >
          <div class="inv-main">
            <div class="inv-head">
              <!-- P62：炼器产物是一条带 count 的堆，卡片上要写清「这条有几件」 -->
              <span class="inv-name" :class="itemColorClassOf(equipment.tier ?? 1, equipment.quality)">{{ equipment.name }}</span>
              <span v-if="unitsOf(equipment) > 1" class="inv-count">×{{ unitsOf(equipment) }}</span>
            </div>
            <div class="inv-meta">
              <!-- 2026-12-24 通用口径：先阶再品；有战力换算时列表直接按阶 → 子嗣战力排 -->
              <n-tag size="small" type="warning" :class="itemColorClassOf(equipment.tier ?? 1, equipment.quality)">
                {{ equipment.tier ?? 1 }} 阶
              </n-tag>
              <n-tag size="small" :style="{ color: equipment.qualityInfo.color }">
                {{ equipment.qualityInfo.name }}
              </n-tag>
            </div>
            <div class="inv-desc">
              境界要求：{{ equipment.requiredRealm ? getRealmName(equipment.requiredRealm).name : '无' }}
            </div>
          </div>
          <div class="inv-actions">
            <n-button size="tiny" type="warning" @click.stop="sellEquipment(equipment)">卖出</n-button>
          </div>
        </div>
      </div>
      <n-empty description="没有任何装备" v-else></n-empty>
    </n-space>
  </n-modal>
  <!-- 批量卖出装备确认 -->
  <n-modal v-model:show="showBatchSellEquipConfirm" preset="dialog" title="批量卖出确认" style="width: 600px">
    <p>
      确定卖出{{ batchSellEquipQualityLabel }}的{{ equipmentTypes[selectedEquipmentType] }}共
      <b>{{ batchSellEquipCount }}</b> 件吗？卖出后折算为强化石，此操作不可撤销。
    </p>
    <n-space justify="end" style="margin-top: 16px">
      <n-button size="small" @click="showBatchSellEquipConfirm = false">取消</n-button>
      <n-button size="small" type="warning" :disabled="batchSellEquipCount === 0" @click="confirmBatchSellEquipments">
        确认卖出
      </n-button>
    </n-space>
  </n-modal>
  <!-- 装备详情弹窗 -->
  <n-modal v-model:show="showEquipmentDetailModal" preset="dialog" :title="selectedEquipment?.name || '装备详情'">
    <n-descriptions bordered>
      <n-descriptions-item label="品质">
        <span :style="{ color: selectedEquipment?.qualityInfo.color }">
          {{ selectedEquipment?.qualityInfo.name }}
        </span>
      </n-descriptions-item>
      <n-descriptions-item label="阶位">{{ selectedEquipment?.tier ?? 1 }} 阶</n-descriptions-item>
      <n-descriptions-item label="类型">
        {{ equipmentTypes[selectedEquipment?.equipSlot || selectedEquipment?.type] || selectedEquipment?.type }}
      </n-descriptions-item>
      <n-descriptions-item label="强化等级">+{{ selectedEquipment?.enhanceLevel || 0 }}</n-descriptions-item>
      <template v-if="selectedEquipment?.stats">
        <n-descriptions-item v-for="(value, stat) in selectedEquipment.stats" :key="stat" :label="getStatName(stat)">
          {{ formatStatValue(stat, value) }}
        </n-descriptions-item>
      </template>
      <n-descriptions-item
        v-if="selectedEquipment?.traits?.length"
        label="词条"
      >
        <n-space vertical :size="2">
          <n-text v-for="(trait, i) in selectedEquipment.traits" :key="i" depth="2">
            {{ trait.word }}（{{ trait.quality }}）：{{ traitText(trait) }}
          </n-text>
        </n-space>
      </n-descriptions-item>
    </n-descriptions>
    <div
      class="stats-comparison"
      v-if="equipmentComparison && selectedEquipment?.id != playerStore.equippedArtifacts[selectedEquipment?.slot]?.id"
    >
      <n-divider>属性对比</n-divider>
      <n-table :bordered="false" :single-line="false">
        <thead>
          <tr>
            <th>属性</th>
            <th>当前装备</th>
            <th>选中装备</th>
            <th>属性变化</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(comparison, stat) in equipmentComparison" :key="stat">
            <td>{{ getStatName(stat) }}</td>
            <td>{{ formatStatValue(stat, comparison.current) }}</td>
            <td>{{ formatStatValue(stat, comparison.selected) }}</td>
            <td>
              <n-gradient-text :type="comparison.isPositive ? 'success' : 'error'">
                {{ comparison.isPositive ? '+' : '' }}{{ formatStatValue(stat, comparison.diff) }}
              </n-gradient-text>
            </td>
          </tr>
        </tbody>
      </n-table>
    </div>
    <template #action>
      <n-space justify="space-between">
        <n-space>
          <n-button
            type="primary"
            @click="showEnhanceConfirm = true"
            :disabled="(selectedEquipment?.enhanceLevel || 0) >= 100"
          >
            强化
          </n-button>
          <!-- P34 封存（2026-10-26）：灵器洗练会抛 TypeError，洗练石只进不出。
               按 P52 B5 只做「置灰 + 未开放」，不动 plugins/equipment.js 的根因。
               disabled 的 n-button 不触发鼠标事件，所以这里不挂 tooltip（要挂得外面包 span）。 -->
          <n-button type="info" disabled>
            洗练（后续版本开放）
          </n-button>
        </n-space>
        <n-space>
          <n-button
            @click="equipItem(selectedEquipment)"
            :disabled="playerStore.level < selectedEquipment?.requiredRealm"
            v-if="selectedEquipment?.id != playerStore.equippedArtifacts[selectedEquipment?.slot]?.id"
          >
            装备
          </n-button>
          <n-button
            @click="unequipItem(selectedEquipment?.slot)"
            :disabled="playerStore.level < selectedEquipment?.requiredRealm"
            v-else
          >
            卸下
          </n-button>
          <n-button
            type="error"
            @click="sellEquipment(selectedEquipment)"
            v-if="selectedEquipment?.id != playerStore.equippedArtifacts[selectedEquipment?.slot]?.id"
          >
            出售
          </n-button>
        </n-space>
      </n-space>
    </template>
  </n-modal>
  <!-- 强化确认弹窗 -->
  <n-modal v-model:show="showEnhanceConfirm" preset="dialog" title="装备强化">
    <n-space vertical>
      <p>是否消耗 {{ ((selectedEquipment?.enhanceLevel || 0) + 1) * 10 }} 强化石强化装备？</p>
      <p>当前强化石数量：{{ playerStore.reinforceStones }}</p>
    </n-space>
    <template #action>
      <n-space justify="end">
        <n-button @click="showEnhanceConfirm = false">取消</n-button>
        <n-button
          type="primary"
          @click="handleEnhanceEquipment"
          :disabled="playerStore.reinforceStones < ((selectedEquipment?.enhanceLevel || 0) + 1) * 10"
        >
          确认强化
        </n-button>
      </n-space>
    </template>
  </n-modal>
  <!-- 洗练确认弹窗 -->
  <n-modal v-model:show="showReforgeConfirm" preset="dialog" title="洗练结果确认">
    <template v-if="reforgeResult">
      <div class="reforge-compare">
        <div class="old-stats">
          <h3>原始属性</h3>
          <div v-for="(value, key) in reforgeResult.oldStats" :key="key">
            {{ getStatName(key) }}: {{ formatStatValue(key, value) }}
          </div>
        </div>
        <div class="new-stats">
          <h3>新属性</h3>
          <div v-for="(value, key) in reforgeResult.newStats" :key="key">
            {{ getStatName(key) }}: {{ formatStatValue(key, value) }}
          </div>
        </div>
      </div>
    </template>
    <template #action>
      <n-button type="primary" @click="confirmReforgeResult(true)">确认新属性</n-button>
      <n-button @click="confirmReforgeResult(false)">保留原属性</n-button>
    </template>
  </n-modal>
  <!-- 开箱结果（2026-10-22 重做：不显示空包、从左往右排开、高品阶有光、可连开） -->
  <n-modal v-model:show="chestResultVisible" preset="card" style="width: 680px">
    <template #header>
      <n-space align="center" :size="10">
        <span>开箱结果</span>
        <n-tag v-if="chestResult?.opened > 1" size="small" type="primary" :bordered="false">
          连开 {{ chestResult.opened }} 个
        </n-tag>
        <!-- P44 #8：秘境高难度的宝匣每箱多 1~2 次拾取，这里标出本批多吃到几次 -->
        <n-tag v-if="chestResult?.bonusPicks" size="small" type="success" :bordered="false">
          难度加成 +{{ chestResult.bonusPicks }} 次拾取
        </n-tag>
      </n-space>
    </template>
    <div class="chest-grid">
      <div
        v-for="(tile, i) in chestTiles"
        :key="tile.key"
        class="chest-tile"
        :class="[`tile-${tile.kind}`, tile.quality ? `q-${tile.quality}` : '']"
        :style="{ animationDelay: `${Math.min(i * 45, 450)}ms` }"
      >
        <span class="tile-name">{{ tile.name }}</span>
        <span v-if="tile.count > 1" class="tile-count">×{{ tile.count }}</span>
        <span v-if="tile.note" class="tile-note">{{ tile.note }}</span>
      </div>
    </div>
    <n-text v-if="chestResult?.opened > 1" depth="3" style="display: block; margin-top: 12px; font-size: 12px">
      已汇总 {{ chestResult.opened }} 个宝匣的掉落；灵石已直接入库。
    </n-text>
  </n-modal>
  <!-- 一键装备结果（P36）：换装明细，旧 → 新 + 评分 -->
  <n-modal
    v-model:show="showAutoEquipResult"
    preset="card"
    style="width: 680px; max-width: calc(100vw - 32px)"
    title="一键装备结果"
  >
    <n-space vertical size="large">
      <n-alert type="success" :bordered="false" :show-icon="true">
        共换上 {{ autoEquipResult?.changed }} 件。
        桂冈 {{ autoEquipResult?.playerCount }} 件 · {{ autoEquipResult?.childCount }} 名子嗣
        {{ autoEquipResult?.offspringCount }} 件。换下的已回背包（不会自动卖）。
      </n-alert>

      <div v-if="autoEquipResult?.player.length">
        <n-text strong>桂冈</n-text>
        <n-list bordered size="small" style="margin-top: 6px">
          <n-list-item v-for="move in autoEquipResult.player" :key="move.slot">
            <n-space justify="space-between" align="center">
              <n-tag size="small" :bordered="false">{{ EQUIP_SLOT_NAME[move.slot] }}</n-tag>
              <n-text depth="3" style="font-size: 12px">
                {{ move.previous ? equipLabel(move.previous, playerEquipScore) : '空' }}
                <span style="margin: 0 4px">→</span>
                <n-text strong>{{ equipLabel(move.item, playerEquipScore) }}</n-text>
              </n-text>
            </n-space>
          </n-list-item>
        </n-list>
      </div>

      <div v-if="autoEquipGroups.length">
        <n-text strong>子嗣（{{ autoEquipGroups.length }} 名）</n-text>
        <n-text depth="3" style="margin-left: 8px; font-size: 12px">
          子嗣只认攻/防/生命/速，暴击闪避类词条不计分
        </n-text>
        <n-scrollbar style="max-height: 320px; margin-top: 6px">
          <n-list bordered size="small">
            <n-list-item v-for="group in autoEquipGroups" :key="group.childId">
              <n-space vertical :size="2">
                <n-text strong>{{ group.childName || group.childId }}</n-text>
                <n-text
                  v-for="move in group.slots"
                  :key="move.slot"
                  depth="3"
                  style="font-size: 12px"
                >
                  {{ OFFSPRING_EQUIP_SLOT_NAME[move.slot] }}：
                  {{ move.previous ? equipLabel(move.previous, offspringEquipScore) : '空' }}
                  <span style="margin: 0 4px">→</span>
                  <n-text>{{ equipLabel(move.item, offspringEquipScore) }}</n-text>
                </n-text>
              </n-space>
            </n-list-item>
          </n-list>
        </n-scrollbar>
      </div>
    </n-space>
  </n-modal>
  <!-- 材料按类诊断（2026-12-24 · 玩家反馈第 3 条）：库存 / 参考日供 / 当前缺口 · 纯展示，不登 R、不动数值 -->
  <n-modal
    v-model:show="showMaterialDiagnosis"
    preset="card"
    style="width: 780px; max-width: calc(100vw - 32px)"
    title="材料按类诊断"
  >
    <n-space v-if="materialDiagnosis" vertical size="small">
      <div class="diag-summary">
        <span class="inv-sum-item">
          库存合计 {{ fmtUnits(materialDiagnosis.summary.units) }} 件
        </span>
        <span class="inv-sum-item">
          参考日供 {{ formatDailySupplyOf(materialDiagnosis.summary.dailySupply) }} 件/天
        </span>
        <span
          class="inv-sum-item"
          :class="{ 'is-warn': materialDiagnosis.summary.shortUnits > 0 }"
        >
          已学配方缺料 {{ materialDiagnosis.summary.shortTypes.length }} 类 ·
          共缺 {{ fmtUnits(materialDiagnosis.summary.shortUnits) }} 件
        </span>
      </div>

      <div class="mat-table-wrap">
        <n-table :bordered="false" :single-line="false" size="small">
          <thead>
            <tr>
              <th>类型</th>
              <th>品类</th>
              <th>库存（件）</th>
              <th>日供（参考 · 件/天）</th>
              <th>当前缺口（已学配方）</th>
              <th>配方引用</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in materialDiagnosis.rows" :key="row.type">
              <td>{{ row.type }}</td>
              <td>{{ row.category }}</td>
              <td>{{ fmtUnits(row.units) }}</td>
              <td>{{ formatDailySupplyOf(row.dailySupply) }}</td>
              <td :class="{ 'diag-short': row.short > 0 }">
                <template v-if="row.short > 0">
                  缺 {{ row.short }} 件 · {{ row.shortRecipes.length }} 条配方
                </template>
                <template v-else>—</template>
              </td>
              <td>{{ row.recipeCount ? `${row.recipeCount} 条` : '—' }}</td>
            </tr>
          </tbody>
        </n-table>
      </div>

      <n-text depth="3" style="font-size: 12px; line-height: 1.7; display: block">
        日供参考（期望值 · 不掷骰）：探索 {{ materialDiagnosis.assumptions.slotsPerDay }} 槽/天
        （{{ materialDiagnosis.assumptions.locationName || '当前段默认图' }} ·
        {{ materialDiagnosis.assumptions.level }} 级 · 战斗胜率
        {{ Math.round(materialDiagnosis.assumptions.winChance * 100) }}%）+
        探索掉的宝匣期望 + 药圃 Lv{{ materialDiagnosis.assumptions.gardenLevel }}
        （{{ materialDiagnosis.assumptions.gardenUnitsPerDay }} 灵植/天）+
        灵田佃农 {{ materialDiagnosis.assumptions.farmers }} 人；不含秘境（按 0 趟/天）。
        缺口 = 已学且境界够的配方按当前排料口径缺的件数合计（与百艺页缺料提示同源）；
        配方引用 = 全部配方里有几条吃这类料（灵木 0 条，只走药浴 / 兑换 / 卖）。
      </n-text>
    </n-space>
  </n-modal>
</template>

<script setup>
  import { usePlayerStore } from '../stores/player'
  import { ref, computed, watch, nextTick } from 'vue'
  import { useMessage } from 'naive-ui'
  import { emitResourceShortage } from '../plugins/notice'
  import { getStatName, formatStatValue } from '../plugins/stats'
  import { getRealmName } from '../plugins/realm'
  // 零散 #4（2026-11-23 九色定稿）：品阶代表色的 class 名（色值在 tokens.css）
  import { itemColorClassOf, chestTierColorClassOf } from '../plugins/tiers'
  // #8（2026-11-26）：灵材 / 灵植在界面上藏成色文字
  import { surfaceNameOf } from '../plugins/items'
  import { MATERIAL_BOX_UNITS, SPECIAL_ITEMS } from '../plugins/chest'
  // 百艺成品（B11-a2）：丹药 / 符箓 / 阵法
  import { CONSUMABLE_CATEGORIES, unitsOf } from '../plugins/stacks'
  // 材料页统计的五系口径：直接用炼体药浴那套（回查底材 fateElement），不要另写一份
  import { elementOf } from '../plugins/bath'
  // 材料按类诊断（2026-12-24 · 玩家反馈第 3 条）：库存 / 参考日供 / 当前缺口（纯展示，不登 R）
  import { formatDailySupplyOf, materialDiagnosisOf } from '../plugins/materialDiagnosis'
  // ⚠ `reforgeEquipment` 暂不引入：P34 封存，洗练入口置灰（解封时连同根因一起修）
  import {
    enhanceEquipment,
    equipQualityKeyOf,
    EQUIP_SLOT_NAME
  } from '../plugins/equipment'
  // P36 一键装备：结果弹窗按各自口径回显评分（子嗣与桂冈不是同一套）
  import {
    compareEquipmentByTierPower,
    offspringEquipScore,
    playerEquipScore
  } from '../plugins/autoEquip'
  import { OFFSPRING_EQUIP_SLOT_NAME } from '../plugins/offspringEquipment'
  // P43：灵兽同修（等级上限 / 本级经验 / 本命同源）；零散 #3 加吞噬
  import {
    petDevourPlanOf,
    petDisplayNameOf,
    petKindOf,
    petLevelCapOf,
    petPanelOf,
    petQualityInfoOf,
    petQualityOf,
    petSameSeriesOf,
    petTierNameOf,
    petTierOf,
    petXpRequirementOf
  } from '../plugins/petUnit'
  // 吞噬前后的「面板战力」比较 —— 与秘境名单同一套公式，不要在这里另算
  import { combatPowerOf } from '../plugins/secretRealm'

  /** #35（2026-12-22）：灵兽列表/下拉默认按战力降序，与吞噬预览同一套面板公式 */
  const petPowerDesc = (a, b) =>
    combatPowerOf(petPanelOf(b)) - combatPowerOf(petPanelOf(a))

  // #35：阶比品重要 —— 玩家不会想按品排序（四阶下品比一阶极品更值得先看）。
  // 只留两种：成品战力（默认），或先按阶、同阶再比战力。不碰战力公式本身。
  const tierDesc = (a, b) => (petTierOf(b) || 0) - (petTierOf(a) || 0)
  const petSortMode = ref('power')
  const petSortOptions = [
    { label: '战力优先', value: 'power' },
    { label: '阶优先 · 同阶比战力', value: 'tier' }
  ]
  const petComparators = {
    power: petPowerDesc,
    tier: (a, b) => tierDesc(a, b) || petPowerDesc(a, b)
  }
  // 背包列表与强化弹窗的下拉共用同一把尺子，切换一处全局一致
  const currentPetComparator = () => petComparators[petSortMode.value] || petPowerDesc

  // 分页相关
  const currentPage = ref(1)
  const pageSize = ref(12)

  // 筛选维度：默认成色（P51 #4 旧口径），#35 起可切阶位
  const filterDimension = ref('quality')
  const filterDimensionOptions = [
    { label: '按成色', value: 'quality' },
    { label: '按阶位', value: 'tier' }
  ]
  const selectedRarityToRelease = ref('all')
  // 切维度时退回「全部」：成色键和阶号会互相串，留旧值会得到空列表
  watch(filterDimension, () => { selectedRarityToRelease.value = 'all' })

  // 老档没有 tier，按阶筛时自然落空（不硬凑「一阶」）
  const matchesPetFilter = pet => {
    const selected = selectedRarityToRelease.value
    if (selected === 'all') return true
    return filterDimension.value === 'quality'
      ? petQualityOf(pet) === selected
      : (petTierOf(pet) || 0) === Number(selected)
  }
  // 确认弹窗与成功提示共用，避免两处口径分叉
  const releaseFilterLabel = () => {
    const selected = selectedRarityToRelease.value
    if (selected === 'all') return '所有'
    return filterDimension.value === 'quality'
      ? `${petQualityInfoOf({ quality: selected }).name}成色`
      : petTierNameOf({ tier: selected })
  }
  // 批量放生确认框：预览将放生的未出战灵宠只数（与 batchReleasePets 同一筛选口径）
  const batchReleaseCount = computed(
    () =>
      (playerStore.items || []).filter(
        item =>
          item?.type === 'pet' && item.id !== playerStore.activePet?.id && matchesPetFilter(item)
      ).length
  )

  // 过滤后的灵宠列表
  const filteredPets = computed(() => {
    const pets = (playerStore.items || []).filter(
      item => item?.type === 'pet' && matchesPetFilter(item)
    )
    return [...pets].sort(currentPetComparator())
  })

  // 当前页显示的灵宠
  const displayPets = computed(() => {
    const start = (currentPage.value - 1) * pageSize.value
    const end = start + pageSize.value
    return filteredPets.value.slice(start, end)
  })

  // 页大小改变处理
  const onPageSizeChange = size => {
    pageSize.value = size
    currentPage.value = 1
  }

  const playerStore = usePlayerStore()
  const message = useMessage()
  // 气运轮盘未抽次数（2026-11-25 #12）：页签红点 + 「待抽 N 次」，父级背包红点同源
  const lotteryPending = computed(() => playerStore.lotteryPendingCount || 0)
  // #16（2026-12-01）：「待抽 N 次」红点/计数是页签里的动态内容，宽度会变；
  // Naive UI 的 line 指示条只在切页签 / 字体就绪时量宽，内容变化时不重算 ⇒
  // 指示条停在旧宽度（抽完最后一次，计数整段消失时尤其明显）。
  // 用官方暴露的 syncBarPosition() 在计数变化后重测。
  const invTabsRef = ref(null)
  watch(lotteryPending, async () => {
    await nextTick()
    invTabsRef.value?.syncBarPosition()
  })

  // 灵宠总览：只统计有货的成色，顺序固定为 极 → 上 → 中 → 下
  const petStats = computed(() => {
    const pets = (playerStore.items || []).filter(item => item.type === 'pet')
    const counts = new Map()
    for (const pet of pets) {
      const key = petQualityOf(pet)
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    const byQuality = ['极', '上', '中', '下']
      .filter(key => counts.has(key))
      .map(key => ({ key, label: petQualityInfoOf({ quality: key }).name, count: counts.get(key) }))
    return { total: pets.length, byQuality }
  })


  // 灵宠详情相关
  const showPetModal = ref(false)
  const selectedPet = ref(null)

  // 放生确认弹窗
  const showReleaseConfirm = ref(false)
  const showBatchReleaseConfirm = ref(false)
  const petToRelease = ref(null)

  // 显示放生确认弹窗
  const confirmReleasePet = pet => {
    petToRelease.value = pet
    showReleaseConfirm.value = true
  }

  // 取消放生
  const cancelReleasePet = () => {
    petToRelease.value = null
    showReleaseConfirm.value = false
  }

  // 执行放生
  const releasePet = () => {
    if (petToRelease.value) {
      // 如果灵宠正在出战，先走 recallPet —— 它会 resetPetBonuses()
      // ⚠ 不能只置 activePet = null：灵兽平加的面板会永久留在桂冈身上（零散 #11）
      if (playerStore.activePet?.id === petToRelease.value.id) {
        playerStore.recallPet()
      }
      // 从背包中移除灵宠
      const index = playerStore.items.findIndex(item => item.id === petToRelease.value.id)
      if (index > -1) {
        playerStore.items.splice(index, 1)
        playerStore.saveData()
        message.success('已放生灵宠')
      }
      // 关闭所有相关弹窗
      showReleaseConfirm.value = false
      showPetModal.value = false
      petToRelease.value = null
    }
  }

  // 批量放生函数（#35：筛选维度统一走 matchesPetFilter，按阶筛时不会误放全部）
  const batchReleasePets = () => {
    const releasedCount = batchReleaseCount.value
    playerStore.items = playerStore.items.filter(
      item =>
        item.type !== 'pet' ||
        item.id === playerStore.activePet?.id ||
        !matchesPetFilter(item)
    )
    showBatchReleaseConfirm.value = false
    message.success(`已放生${releaseFilterLabel()}的未出战灵宠 ${releasedCount} 只`)
  }

  // 显示灵宠详情
  const showPetDetails = pet => {
    selectedPet.value = pet
    showPetModal.value = true
  }

  // P43：同修等级上限 / 本级经验需求（与战斗面板同一套纯函数）
  const petLivePanel = pet => petPanelOf(pet)
  const petLevelCap = pet =>
    petLevelCapOf(playerStore.level, petSameSeriesOf(pet, playerStore.playerFateSeries))
  const petXpNeed = pet =>
    (pet?.level || 1) >= petLevelCap(pet)
      ? '已满'
      // 品阶越高每级越贵（零散 #3）—— 必须把 tier 传进去，否则高阶兽显示便宜价
      : petXpRequirementOf(pet?.level || 1, { tier: petTierOf(pet) || 1 })
  const petSameSeries = pet => petSameSeriesOf(pet, playerStore.playerFateSeries)
  /** 兽苑当前受益（store getter，战力降序、满级跳过）—— 列表 / 详情打标签用 */
  const petInGarden = pet => (playerStore.gardenPetIds || []).includes(pet?.id)

  // ---------- 吞噬（零散 #3） ----------
  // 两个入口共用同一套「狗粮候选 / 预览 / 确认」：
  //   ① 灵兽详情弹窗 —— 方向固定：当前详情这只 = 主兽，下拉只选狗粮；
  //   ② 灵宠页「强化」按钮 —— 主兽与狗粮都在弹窗里选（2026-11-18 加，用户反馈吞噬藏得太深）。
  const devourFoodId = ref(null)
  const showDevourConfirm = ref(false)
  const resetDevour = () => {
    devourFoodId.value = null
    showDevourConfirm.value = false
  }
  /** 狗粮候选（排除主兽自己）：出战中 / 秘境征战中置灰 —— store 层还有一道校验 */
  const petFoodOptionsOf = excludeId => {
    const activeId = playerStore.activePet?.id
    const run = playerStore.secretRealm?.run
    const inRunIds = new Set(
      run && ['fighting', 'buff'].includes(run.status)
        ? (run.party || []).filter(ref => ref.kind === 'pet').map(ref => ref.id)
        : []
    )
    return (playerStore.items || [])
      .filter(item => item?.type === 'pet' && item.id !== excludeId)
      .sort(currentPetComparator())
      .map(pet => {
        const blocked = pet.id === activeId ? '出战中' : inRunIds.has(pet.id) ? '秘境征战中' : ''
        return {
          label: `${petDisplayNameOf(pet)} · Lv.${pet.level || 1}${blocked ? `（${blocked}）` : ''}`,
          value: pet.id,
          disabled: !!blocked
        }
      })
  }
  const devourFoodOptions = computed(() => petFoodOptionsOf(selectedPet.value?.id))
  /**
   * 吞噬预览：等级变化 + 面板战力对比（§二.2）。
   *
   * ⚠ 警示基准是**狗粮当前战力 vs 主兽吞噬后战力**，不是「主兽前后」——
   * 主兽只会涨，前后永远不降；定稿担心的是「拿 15 级二阶喂 1 级三阶，三阶只到 12 级，
   * 结果还不如原来那只狗粮」。
   */
  const devourPreviewOf = (target, foodId) => {
    const food = (playerStore.items || []).find(item => item?.type === 'pet' && item.id === foodId)
    if (!target || !food) return null
    const plan = petDevourPlanOf(target, food, {
      playerLevel: playerStore.level,
      sameSeries: petSameSeries(target)
    })
    const powerBefore = combatPowerOf(petPanelOf(target))
    const powerAfter = combatPowerOf(petPanelOf({ ...target, level: plan.level }))
    const foodPower = combatPowerOf(petPanelOf(food))
    return {
      plan,
      targetName: petDisplayNameOf(target),
      targetLevel: target.level || 1,
      foodName: petDisplayNameOf(food),
      powerBefore,
      powerAfter,
      foodPower,
      // 与狗粮比：负数 = 吃了一只能打的狗粮、换回一只更弱的
      delta: powerAfter - foodPower,
      drops: powerAfter < foodPower
    }
  }
  const devourPreview = computed(() => devourPreviewOf(selectedPet.value, devourFoodId.value))
  /** 真正落账：两个入口共用，二次确认由调用方各自负责 */
  const doDevour = (targetId, foodId) => {
    if (!foodId || !targetId) return false
    const res = playerStore.devourPet(targetId, foodId)
    if (!res.ok) {
      message.warning(res.message || '吞噬失败')
      return false
    }
    message.success(
      `「${res.targetName}」吞噬「${res.foodName}」：Lv.${res.fromLevel} → Lv.${res.toLevel}`
    )
    return true
  }
  const requestDevour = () => {
    if (!devourPreview.value) return
    if (devourPreview.value.drops) showDevourConfirm.value = true
    else confirmDevour()
  }
  const confirmDevour = () => {
    if (doDevour(selectedPet.value?.id, devourFoodId.value)) resetDevour()
    showDevourConfirm.value = false
  }

  // ---------- 强化（吞噬）弹窗：主兽 + 狗粮都在弹窗里选 ----------
  // ⚠ 名字一律带 `Pet` 前缀 —— 本文件里「强化」已被炼器强化（showEnhanceConfirm）占用。
  const showPetEnhanceModal = ref(false)
  const showPetEnhanceConfirm = ref(false)
  const petEnhanceTargetId = ref(null)
  const petEnhanceFoodId = ref(null)
  const petEnhanceTarget = computed(
    () => (playerStore.items || []).find(item => item?.type === 'pet' && item.id === petEnhanceTargetId.value) || null
  )
  const petEnhanceTargetOptions = computed(() =>
    (playerStore.items || [])
      .filter(item => item?.type === 'pet')
      .sort(currentPetComparator())
      .map(pet => ({
        label: `${petDisplayNameOf(pet)} · Lv.${pet.level || 1}`,
        value: pet.id
      }))
  )
  const petEnhanceFoodOptions = computed(() => petFoodOptionsOf(petEnhanceTargetId.value))
  const petEnhancePreview = computed(() => devourPreviewOf(petEnhanceTarget.value, petEnhanceFoodId.value))
  const resetPetEnhance = () => {
    petEnhanceTargetId.value = null
    petEnhanceFoodId.value = null
    showPetEnhanceConfirm.value = false
  }
  const openPetEnhance = () => {
    resetPetEnhance()
    showPetEnhanceModal.value = true
  }
  /** 换主兽后狗粮必须重选（旧狗粮可能就是新主兽） */
  const onPetEnhanceTargetChange = () => {
    petEnhanceFoodId.value = null
  }
  const requestPetEnhanceDevour = () => {
    if (!petEnhancePreview.value) return
    if (petEnhancePreview.value.drops) showPetEnhanceConfirm.value = true
    else confirmPetEnhanceDevour()
  }
  const confirmPetEnhanceDevour = () => {
    if (doDevour(petEnhanceTargetId.value, petEnhanceFoodId.value)) resetPetEnhance()
    showPetEnhanceConfirm.value = false
  }

  // 装备槽配置（5 槽，P36 2026-10-23；旧 13 槽已废）
  const equipmentTypes = {
    weapon: '武器',
    body: '防具',
    head: '头饰',
    accessory: '饰品',
    artifact: '法宝'
  }
  const equipmentSlotCount = Object.keys(equipmentTypes).length
  const equippedCount = computed(
    () => Object.values(playerStore.equippedArtifacts || {}).filter(Boolean).length
  )

  /**
   * P59-2（2026-11-16）：已装备槽位的一句话摘要。
   * 词条只列名字（数值点「详细」看），属性按 `属性: 值 ·` 拼一行；
   * 没有词条 / 属性时返回空串，模板用 `v-if` 把整行藏掉。
   */
  const equippedTraitsTextOf = item =>
    (item?.traits || []).map(trait => trait.word || trait.name || '词条').join(' · ')
  const equippedStatsTextOf = item =>
    Object.entries(item?.stats || {})
      .map(([stat, value]) => `${getStatName(stat)} ${formatStatValue(stat, value)}`)
      .join(' · ')

  /** 词条一句话：`锋锐 → 攻击加成 +2.0%`（词条数值都是百分比） */
  const traitText = trait => {
    const parts = Object.entries(trait?.stats || {}).map(
      ([key, value]) => `${getStatName(key)} +${(Number(value) * 100).toFixed(1)}%`
    )
    return parts.join('，') || '—'
  }

  // 当前选中的装备类型
  const selectedType = ref('')

  // 显示装备类型弹窗
  const showEquipmentList = type => {
    selectedType.value = type
    selectedEquipmentType.value = type
    showEquipmentModal.value = true
  }

  // 卸下装备
  const unequipItem = slot => {
    const result = playerStore.unequipArtifact(slot)
    if (result) {
      showEquipmentDetailModal.value = false
      message.success('当前装备已卸下')
    } else {
      message.error('卸下装备失败')
    }
  }

  /**
   * 一键装备（P36 /《装备系统》§12.1）。
   * 分配逻辑全在 `store.autoEquipAll()` → `plugins/autoEquip.js`；
   * 这里只把换装明细摊开给玩家看（旧件 → 新件 + 评分）。
   */
  const showAutoEquipResult = ref(false)
  const autoEquipResult = ref(null)
  /** 明细按子嗣分组：一个人可能同时换了攻和防两槽 */
  const autoEquipGroups = computed(() => {
    const list = autoEquipResult.value?.offspring || []
    const groups = new Map()
    for (const move of list) {
      if (!groups.has(move.childId)) {
        groups.set(move.childId, { childId: move.childId, childName: move.childName, slots: [] })
      }
      groups.get(move.childId).slots.push(move)
    }
    return [...groups.values()]
  })
  /** 一件装备的展示名 + 评分（两种口径由调用方传进来） */
  const equipLabel = (item, scoreOf) =>
    item ? `${item.displayName || item.name || ''}（${Math.round(scoreOf(item.stats) || 0)} 分）` : '空'

  const handleAutoEquip = () => {
    const result = playerStore.autoEquipAll()
    if (!result.ok) {
      message.error(result.message || '一键装备失败')
      return
    }
    if (!result.changed) {
      message.info('已经是最好的配置了，没有更值得换的装备')
      return
    }
    autoEquipResult.value = result
    showAutoEquipResult.value = true
  }

  // 装备列表相关
  const showEquipmentModal = ref(false)
  const showBatchSellEquipConfirm = ref(false)
  const selectedEquipmentType = ref('')
  const selectedQuality = ref('all')
  const currentEquipmentPage = ref(1)
  const equipmentPageSize = ref(8)

  /** 某部位在背包里的件数（用于槽位卡片上的「未装备 · 背包 N 件」入口提示） */
  const equipmentCountOf = type =>
    (playerStore.items || []).reduce(
      (n, item) => n + ((item.equipSlot || item.type) === type ? unitsOf(item) : 0),
      0
    )

  // 装备品质选项
  // ⚠ 宝匣开出的灵器 quality 是中文（下/中/上/极），炼器产物是英文键；
  //   统一走 equipQualityKeyOf 再统计，否则「中品」筛选会漏掉宝匣装备。
  const qualityOptions = computed(() => {
    const equipmentsByQuality = {}
    playerStore.items
      .filter(item => !selectedEquipmentType.value || (item.equipSlot || item.type) === selectedEquipmentType.value)
      .forEach(item => {
        const key = equipQualityKeyOf(item.quality)
        equipmentsByQuality[key] = (equipmentsByQuality[key] || 0) + 1
      })
    return [
      { label: '全部品质', value: 'all' },
      { label: '仙品', value: 'mythic', disabled: !equipmentsByQuality['mythic'] },
      { label: '极品', value: 'legendary', disabled: !equipmentsByQuality['legendary'] },
      { label: '上品', value: 'epic', disabled: !equipmentsByQuality['epic'] },
      { label: '中品', value: 'rare', disabled: !equipmentsByQuality['rare'] },
      { label: '下品', value: 'uncommon', disabled: !equipmentsByQuality['uncommon'] },
      { label: '凡品', value: 'common', disabled: !equipmentsByQuality['common'] }
    ]
  })

  // 过滤后的装备列表（2026-12-24：高阶在前，同阶按子嗣战力降序）
  const filteredEquipmentList = computed(() => {
    const list = playerStore.items.filter(item => {
      if (!selectedEquipmentType.value) return false
      // 宝匣灵器的部位在 equipSlot，旧炼器装备的 type 本身就是部位
      if ((item.equipSlot || item.type) !== selectedEquipmentType.value) return false
      if (selectedQuality.value !== 'all' && equipQualityKeyOf(item.quality) !== selectedQuality.value) return false
      return true
    })
    return [...list].sort(compareEquipmentByTierPower)
  })

  // 当前页显示的装备
  const equipmentList = computed(() => {
    const start = (currentEquipmentPage.value - 1) * equipmentPageSize.value
    const end = start + equipmentPageSize.value
    return filteredEquipmentList.value.slice(start, end)
  })

  // 装备页大小改变处理
  const onEquipmentPageSizeChange = size => {
    equipmentPageSize.value = size
    currentEquipmentPage.value = 1
  }

  // 批量卖出装备：先弹确认框（显示部位 / 品质 / 将卖出的件数，筛选与结算规则不变）
  const batchSellEquipCount = computed(() =>
    filteredEquipmentList.value.reduce((sum, item) => sum + unitsOf(item), 0)
  )
  const batchSellEquipQualityLabel = computed(
    () => qualityOptions.value.find(option => option.value === selectedQuality.value)?.label || '全部品质'
  )
  const batchSellEquipments = () => {
    if (!batchSellEquipCount.value) return
    showBatchSellEquipConfirm.value = true
  }
  const confirmBatchSellEquipments = async () => {
    showBatchSellEquipConfirm.value = false
    const result = await playerStore.batchSellEquipments(
      selectedQuality.value === 'all' ? null : selectedQuality.value,
      selectedEquipmentType.value
    )
    if (result.success) {
      message.success(result.message)
    } else {
      message.error(result.message || '批量卖出失败')
    }
  }

  // 卖出单件装备
  const sellEquipment = async equipment => {
    const result = await playerStore.sellEquipment(equipment)
    if (result.success) {
      message.success(result.message)
      showEquipmentDetailModal.value = false
    } else {
      message.error(result.message || '卖出失败')
    }
  }

  // 显示装备详情
  const showEquipmentDetails = equipment => {
    selectedEquipment.value = equipment
    showEquipmentDetailModal.value = true
  }

  // 装备详情相关
  const showEquipmentDetailModal = ref(false)
  const selectedEquipment = ref(null)

  // 强化确认弹窗
  const showEnhanceConfirm = ref(false)

  // 强化装备
  const handleEnhanceEquipment = () => {
    if (!selectedEquipment.value) return
    const result = enhanceEquipment(selectedEquipment.value, playerStore.reinforceStones)
    if (result.success) {
      playerStore.reinforceStones -= result.cost
      selectedEquipment.value.stats = { ...result.newStats }
      selectedEquipment.value.enhanceLevel = result.newLevel
      message.success('强化成功')
      playerStore.saveData()
    } else {
      message.error(result.message || '强化失败')
      // 2026-11-22 S2：材料类不足也走「去哪拿」引导
      if (/强化石不足/.test(result.message || '')) {
        emitResourceShortage({ resource: 'stone', detail: result.message })
      }
    }
  }

  // 洗练确认弹窗
  const showReforgeConfirm = ref(false)
  const reforgeResult = ref(null)

  // 洗练装备 —— 入口已置灰（P34 封存），这里留早退保险：
  // 灵器洗练在 `plugins/equipment.js` 里会抛 TypeError（type 是中文、查不到部位表），
  // 洗练石因此只进不出。解封时连同根因一起修（见《下一步》P34）。
  const handleReforgeEquipment = () => {
    if (!selectedEquipment.value) return
    message.warning('洗练将在后续版本开放')
  }

  // 确认洗练结果
  const confirmReforgeResult = confirm => {
    if (!reforgeResult.value) return
    if (confirm) {
      // 用户确认后，应用新属性
      selectedEquipment.value.stats = reforgeResult.value.newStats
      message.success('已确认新属性')
    } else {
      // 用户取消，保留原属性
      message.info('已保留原有属性')
    }
    showReforgeConfirm.value = false
    reforgeResult.value = null
    playerStore.saveData()
  }

  // 使用装备
  const equipItem = equipment => {
    // 宝匣灵器的部位在 equipSlot（type 是中文形态，不能直接当槽位）
    const slot = equipment.equipSlot || equipment.slot || equipment.type
    const result = playerStore.equipArtifact(equipment, slot)
    if (result.success) {
      message.success(result.message)
      showEquipmentModal.value = false
      showEquipmentDetailModal.value = false
    } else {
      message.error(result.message || '装备失败')
    }
  }

  // 探索产出的灵植 / 灵材（物品实例，与装备/丹药/灵宠混存在 items 里）
  const MATERIAL_CATEGORIES = ['灵植', '灵材']
  const groupedMaterials = computed(() => {
    const groups = {}
    for (const item of playerStore.items || []) {
      if (!MATERIAL_CATEGORIES.includes(item.category)) continue
      const key = `${item.baseId || item.name}|${item.quality || ''}`
      if (!groups[key]) {
        groups[key] = {
          key,
          // 品种锁按 baseId（一物一行）：同品种不同成色共用一把锁
          baseId: item.baseId || item.name,
          // 卡片标题用素名：阶与成色已经由下面的标签表达，`displayName` 会把同一信息再写一遍
          name: item.name,
          category: item.category,
          itemType: item.type,
          tier: item.tier,
          quality: item.quality,
          count: 0
        }
      }
      // P57：同键的条目已经是「一条带 count」的堆，数量按件累加（老档未迁移时 count 缺省 1）
      groups[key].count += unitsOf(item)
    }
    const locks = new Set(playerStore.lockedSpecies || [])
    for (const group of Object.values(groups)) group.locked = locks.has(group.baseId)
    return Object.values(groups).sort(
      (a, b) =>
        String(a.category).localeCompare(String(b.category)) ||
        (Number(a.tier) || 0) - (Number(b.tier) || 0) ||
        String(a.name).localeCompare(String(b.name))
    )
  })

  // 灵材箱（B15-c #1，2026-11-08）：宝匣「灵材」大类改掉的箱子，不进材料卡片，单独一行统计
  const materialBoxStats = computed(() => {
    const tierMap = new Map()
    let units = 0
    for (const item of playerStore.items || []) {
      if (item.category !== '灵材箱') continue
      const n = unitsOf(item)
      units += n
      tierMap.set(item.tier, (tierMap.get(item.tier) || 0) + n)
    }
    const byTier = [...tierMap.entries()]
      .sort((a, b) => (Number(a[0]) || 0) - (Number(b[0]) || 0))
      .map(([tier, count]) => ({ tier, count }))
    return { units, byTier }
  })

  const handleOpenAllMaterialBoxes = () => {
    const result = playerStore.openAllMaterialBoxes()
    if (!result?.ok) {
      message.warning(result?.message || '没有灵材箱')
      return
    }
    message.success(
      `开掉 ${fmtUnits(result.units)} 个灵材箱，获得 ${fmtUnits(result.gained.length)} 件灵材`
    )
  }

  // ---- 材料总览（2026-11-06）----
  // 统计口径：**件数**（`unitsOf`，一条堆可能几十件），不是条目数。
  const MATERIAL_ELEMENTS = [
    { key: 'metal', label: '金' },
    { key: 'wood', label: '木' },
    { key: 'water', label: '水' },
    { key: 'fire', label: '火' },
    { key: 'earth', label: '土' }
  ]
  const fmtUnits = n => Math.round(Number(n) || 0).toLocaleString('zh-CN')

  // ==================== 材料表格（B15-c #2，2026-11-08） ====================
  //
  // 原来材料页是卡片网格，100+ 品种要长滚动找货。用户 2026-11-08 拍板：
  //   · 形态 = 表格（一行一品种，点表头切排序）；
  //   · 筛选 = 五系 + 品阶 + 关键字搜索（不做品类 / 成色 / 只看已锁）；
  //   · 范围 = 灵材 + 灵植 + **灵草（旧库存）** 合并；丹符阵仍是单独页签。
  //
  // ⚠ 灵草是**旧库存**（`player.herbs`）：炼丹体系删掉后没有消费口，只有家族工作 / 秘境还在产。
  //   这里只做**展示合并**，不迁移数据 —— `items` 与 `herbs` 是两套数组，同一张表里对齐口径。
  //   灵草没有五系 / 品阶，记成「无系 / —」，筛「无系」「无阶」时一起出来。
  const MATERIAL_PAGE_SIZE = 40
  // 默认序的品类先后：灵材 → 灵植 → 灵草（旧库存垫底，别插在新料中间）
  const MATERIAL_CATEGORY_ORDER = { 灵材: 0, 灵植: 1, 灵草: 2 }
  const materialElements = ref([])
  const materialTiers = ref([])
  const materialKeyword = ref('')
  const materialSortKey = ref('')
  const materialSortOrder = ref('desc')
  const materialPage = ref(1)

  const materialElementOptions = [
    ...MATERIAL_ELEMENTS.map(el => ({ label: el.label, value: el.key })),
    { label: '无系', value: 'none' }
  ]
  const materialTierOptions = [
    ...[1, 2, 3, 4, 5].map(tier => ({ label: `${tier} 阶`, value: tier })),
    { label: '无阶', value: 0 }
  ]

  /** 材料表的唯一行源：材料条目（按 baseId + 成色分组）+ 旧库存灵草 */
  const materialRows = computed(() => {
    const rows = []
    for (const group of groupedMaterials.value) {
      rows.push({
        key: `item:${group.key}`,
        kind: 'item',
        baseId: group.baseId,
        name: group.name,
        category: group.category,
        // 五系口径唯一真源是 `bath.elementOf`（回查底材的 fateElement），别在这页另写一套
        element: elementOf({ baseId: group.baseId }) || 'none',
        tier: Number(group.tier) || 0,
        quality: group.quality,
        count: group.count,
        locked: !!group.locked
      })
    }
    // 灵草已于 2026-11-08 退役（迁并进灵植，`inventory.migrateHerbsToPlants`）。
    // 这里只是**迁移前的兜底**：读档迁移跑完后 `herbs` 恒为空，这一段不会再出行。
    for (const herb of groupedHerbs.value) {
      rows.push({
        key: `herb:${herb.name}|${herb.quality || ''}`,
        kind: 'herb',
        baseId: '',
        name: herb.name,
        category: '灵草',
        element: 'none',
        tier: 0,
        quality: herb.quality,
        count: herb.count,
        locked: false
      })
    }
    const total = rows.reduce((sum, row) => sum + row.count, 0)
    const elementLabels = Object.fromEntries(MATERIAL_ELEMENTS.map(el => [el.key, el.label]))
    for (const row of rows) {
      row.elementLabel = row.element === 'none' ? '—' : elementLabels[row.element] || '—'
      // #8（2026-11-26）：灵材 / 灵植成色固定，材料表**不再显示成色列**
      // （名称的品阶色照旧由 `itemColorClassOf` 给，藏的是成色文字）
      // 占比 = 该品种件数 / 全表件数（含灵草），一位小数
      row.sharePercent = total ? Math.round((row.count / total) * 1000) / 10 : 0
    }
    return rows
  })

  const materialFilterActive = computed(
    () =>
      !!(materialElements.value.length ||
        materialTiers.value.length ||
        materialKeyword.value.trim())
  )

  const filteredMaterialRows = computed(() => {
    const keyword = materialKeyword.value.trim()
    return materialRows.value.filter(row => {
      if (materialElements.value.length && !materialElements.value.includes(row.element)) return false
      if (materialTiers.value.length && !materialTiers.value.includes(row.tier)) return false
      if (keyword && !`${row.name}${row.category}`.includes(keyword)) return false
      return true
    })
  })

  const filteredMaterialUnits = computed(() =>
    filteredMaterialRows.value.reduce((sum, row) => sum + row.count, 0)
  )

  const sortedMaterialRows = computed(() => {
    const rows = [...filteredMaterialRows.value]
    const key = materialSortKey.value
    // 没点表头时沿用卡片时代的默认序：品类 → 阶 → 名
    if (!key) {
      return rows.sort(
        (a, b) =>
          (MATERIAL_CATEGORY_ORDER[a.category] ?? 9) - (MATERIAL_CATEGORY_ORDER[b.category] ?? 9) ||
          a.tier - b.tier ||
          String(a.name).localeCompare(String(b.name))
      )
    }
    const dir = materialSortOrder.value === 'asc' ? 1 : -1
    return rows.sort((a, b) => {
      if (key === 'name') return dir * String(a.name).localeCompare(String(b.name))
      return dir * ((Number(a[key]) || 0) - (Number(b[key]) || 0))
    })
  })

  const pagedMaterialRows = computed(() => {
    const start = (materialPage.value - 1) * MATERIAL_PAGE_SIZE
    return sortedMaterialRows.value.slice(start, start + MATERIAL_PAGE_SIZE)
  })

  const toggleMaterialSort = key => {
    if (materialSortKey.value === key) {
      materialSortOrder.value = materialSortOrder.value === 'desc' ? 'asc' : 'desc'
    } else {
      materialSortKey.value = key
      materialSortOrder.value = 'desc'
    }
    materialPage.value = 1
  }

  const materialSortMark = key =>
    materialSortKey.value === key ? (materialSortOrder.value === 'asc' ? '↑' : '↓') : ''

  const resetMaterialFilters = () => {
    materialElements.value = []
    materialTiers.value = []
    materialKeyword.value = ''
    materialPage.value = 1
  }

  // 筛选变化后回到第一页，否则会停在一个已经不存在的页码上
  watch([materialElements, materialTiers, materialKeyword], () => {
    materialPage.value = 1
  })

  /** 统计口径 = 全表（含灵草）；筛选结果在模板里单独一行，不让统计跟着筛选跳 */
  const materialStats = computed(() => {
    const byElement = { metal: 0, wood: 0, water: 0, fire: 0, earth: 0, none: 0 }
    const tierMap = new Map()
    let units = 0
    let lockedGroups = 0
    let lockedUnits = 0
    for (const row of materialRows.value) {
      units += row.count
      tierMap.set(row.tier, (tierMap.get(row.tier) || 0) + row.count)
      byElement[row.element] += row.count
      if (row.locked) {
        lockedGroups += 1
        lockedUnits += row.count
      }
    }
    const byTier = [...tierMap.entries()]
      .sort((a, b) => (Number(a[0]) || 0) - (Number(b[0]) || 0))
      .map(([tier, count]) => ({ tier, label: Number(tier) ? `${tier} 阶` : '无阶', count }))
    return { byElement, byTier, units, lockedGroups, lockedUnits, groups: materialRows.value.length }
  })

  // ==================== 材料按类诊断（2026-12-24 · 玩家反馈第 3 条） ====================
  // 库存 / 参考日供 / 当前缺口三列；纯展示、不登 R、不动数值（口径在 plugins/materialDiagnosis.js）。
  // 弹窗打开才算 —— 日供模型要跑探索事件表 + 宝匣期望，不开弹窗不花这份算力。
  const showMaterialDiagnosis = ref(false)
  const materialDiagnosis = computed(() => {
    if (!showMaterialDiagnosis.value) return null
    const farmers =
      Number(playerStore.familyWorkSummary?.jobs?.find(job => job.id === 'farmer')?.count) || 0
    return materialDiagnosisOf({
      items: playerStore.items || [],
      knownRecipeIds: playerStore.arts?.knownRecipes || [],
      realmTier: playerStore.realmTier || 'qi',
      level: playerStore.level || 1,
      gardenLevel: Number(playerStore.estate?.buildings?.herbGarden) || 0,
      farmers
    })
  })

  /** 品种锁开关（B4b）：锁住 = 药浴不吃、一键回收不卖；与坊市回收页共用同一份 `lockedSpecies` */
  const toggleLock = material => {
    const nowLocked = playerStore.toggleSpeciesLock(material.baseId)
    message.success(nowLocked ? `已锁定「${material.name}」` : `已解锁「${material.name}」`)
  }

  // 宝匣按阶级计数（开箱走 store 的 openChestAt）
  const CHEST_TIER_NAMES = ['一', '二', '三', '四', '五', '六', '七']
  const chestList = computed(() =>
    CHEST_TIER_NAMES.map((name, index) => {
      // P44 #8：秘境高难度的宝匣带开箱 pick 加成（+1 / +2），这里按阶摊开给玩家看
      const bonusMap = playerStore.chestBonus?.[index + 1] || {}
      const bonus = [2, 1]
        .map(level => ({ level, count: Number(bonusMap[level]) || 0 }))
        .filter(row => row.count > 0)
      return {
        tier: index + 1,
        name,
        count: Number(playerStore.chests?.[index + 1]) || 0,
        bonus,
        bonusTotal: bonus.reduce((sum, row) => sum + row.count, 0)
      }
    })
  )
  // 宝匣总览：只统计有货的阶，避免统计条里挂一串 0
  const chestStats = computed(() => {
    const byTier = chestList.value
      .filter(chest => chest.count > 0)
      .map(chest => ({ tier: chest.tier, name: chest.name, count: chest.count }))
    return {
      groups: byTier.length,
      total: byTier.reduce((sum, row) => sum + row.count, 0),
      bonus: chestList.value.reduce((sum, row) => sum + row.bonusTotal, 0),
      byTier
    }
  })

  const chestResult = ref(null)
  const chestResultVisible = ref(false)

  const CHEST_QUALITY_ORDER = { 下: 1, 中: 2, 上: 3, 极: 4 }
  const KIND_ORDER = { item: 0, special: 1, fragment: 2, currency: 3 }

  /**
   * 开箱结果 → 从左到右的格子。
   *
   * 2026-10-22 用户反馈：原来的竖列表太长、空包也占一行、十连没法看。
   * 现在：没有掉落的 Pick 直接不显示；同名同成色的合并成 `×N`；
   * 排序按成色高→低（《宝箱系统》§七.2）。
   */
  const chestTiles = computed(() => {
    const entries = chestResult.value?.entries || []
    const map = new Map()
    const bump = (key, make) => {
      const tile = map.get(key)
      if (tile) tile.count += 1
      else map.set(key, { key, count: 1, ...make() })
    }

    for (const entry of entries) {
      if (entry.kind === 'item') {
        bump(`item:${entry.baseId}:${entry.quality}`, () => ({
          kind: 'item',
          // #8（2026-11-26）：灵材 / 灵植藏成色文字（名称的品阶色仍由 `tile-*` 上）
          name: surfaceNameOf({ ...entry.base, displayName: entry.displayName }),
          quality: entry.quality,
          note: entry.base?.category || '',
          tierRank: Number(entry.base?.tier) || 0,
          qualityRank: CHEST_QUALITY_ORDER[entry.quality] || 0
        }))
      } else if (entry.kind === 'special') {
        bump(`special:${entry.id}`, () => ({
          kind: 'special',
          name: entry.name,
          note: '特殊道具 · 后续版本开放',
          qualityRank: 0
        }))
      } else if (entry.kind === 'fragment') {
        bump(`fragment:${entry.id}`, () => ({
          kind: 'fragment',
          name: entry.name,
          note: '残页',
          qualityRank: 0
        }))
      } else if (entry.kind === 'currency') {
        const tile = map.get('currency')
        if (tile) tile.amount += Number(entry.amount) || 0
        else {
          map.set('currency', {
            key: 'currency',
            kind: 'currency',
            name: '一阶灵石',
            amount: Number(entry.amount) || 0,
            count: 1,
            note: '',
            qualityRank: 0
          })
        }
      }
    }

    return [...map.values()]
      .map(tile =>
        tile.kind === 'currency'
          ? { ...tile, name: `${tile.amount} 一阶灵石`, count: 1 }
          : tile
      )
      .sort(
        (a, b) =>
          KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
          (b.tierRank || 0) - (a.tierRank || 0) ||
          (b.qualityRank || 0) - (a.qualityRank || 0) ||
          String(a.name).localeCompare(String(b.name))
      )
  })

  const handleOpenChest = (tier, times = 1) => {
    const result = playerStore.openChestAt(tier, times)
    if (!result.ok) {
      message.warning(result.message)
      return
    }
    const box = result.box
    chestResult.value = box
    // 空包不弹窗（用户 2026-10-22：不要显示空包），只给一句提示
    if (!box.entries.length) {
      message.info(box.opened > 1 ? `连开 ${box.opened} 个，都是空的` : '这箱空空如也')
      return
    }
    chestResultVisible.value = true
  }

  // 特殊道具（10 种占位，只显示持有量 > 0 的）
  const specialList = computed(() => {
    const owned = playerStore.specialItems || {}
    return SPECIAL_ITEMS.filter(item => (Number(owned[item.id]) || 0) > 0).map(item => ({
      ...item,
      count: Number(owned[item.id]) || 0
    }))
  })
  const specialUnits = computed(() => specialList.value.reduce((sum, item) => sum + item.count, 0))

  // 计算灵草分组（P57：条目本身已按「id + 品质」合并成堆，数量直接读 count）
  const groupedHerbs = computed(() => {
    const groups = {}
    playerStore.herbs.forEach(herb => {
      const key = `${herb.name}|${herb.quality || ''}`
      if (!groups[key]) {
        groups[key] = {
          ...herb,
          count: unitsOf(herb)
        }
      } else {
        groups[key].count += unitsOf(herb)
      }
    })
    return Object.values(groups)
  })
  /**
   * 百艺成品分组（B11-a2）：丹药 / 符箓 / 阵法。
   *
   * 它们是**可堆叠条目**（合并键见 `stacks.stackKeyOf`，带阶），所以这里直接列条目、
   * 用 `unitsOf` 报件数。**效果本批不生效** —— 秘境自动消耗是 B11-a3。
   * 旧「丹方」页签（旧炼丹体系）随本批删除，配方图鉴在 `/arts`。
   */
  const groupedConsumables = computed(() =>
    (playerStore.items || [])
      .filter(item => CONSUMABLE_CATEGORIES.includes(item.category))
      .sort(
        (a, b) =>
          String(a.category).localeCompare(String(b.category)) ||
          Number(a.tier) - Number(b.tier) ||
          String(a.name).localeCompare(String(b.name))
      )
  )
  const consumableStats = computed(() => ({
    groups: groupedConsumables.value.length,
    units: groupedConsumables.value.reduce((sum, item) => sum + unitsOf(item), 0)
  }))
  // 使用物品
  const useItem = item => {
    if (item.type === 'pet') {
      const result = playerStore.usePet(item)
      if (result.success) {
        message.success(result.message)
      } else {
        message.error(result.message || '操作失败')
      }
    }
  }

  // 装备属性对比计算
  const equipmentComparison = computed(() => {
    if (!selectedEquipment.value || !selectedEquipmentType.value) return null
    const currentEquipment = playerStore.equippedArtifacts[selectedEquipmentType.value]
    if (!currentEquipment) return null
    const comparison = {}
    const allStats = new Set([...Object.keys(selectedEquipment.value.stats), ...Object.keys(currentEquipment.stats)])
    allStats.forEach(stat => {
      const selectedValue = selectedEquipment.value.stats[stat] || 0
      const currentValue = currentEquipment.stats[stat] || 0
      const diff = selectedValue - currentValue
      comparison[stat] = {
        current: currentValue,
        selected: selectedValue,
        diff: diff,
        isPositive: diff > 0
      }
    })
    return comparison
  })

  /**
   * 放生筛选选项（#35 2026-12-22 起随维度切换）。
   * 成色四档沿用 P51 #4 口径（旧神/仙/玄/灵/凡档位是上游遗留，已删）；
   * 阶位 1~5 与 petTierOf 的取值一致，老档无 tier 不会被筛中。
   */
  const options = computed(() => {
    if (filterDimension.value === 'tier') {
      return [
        { label: '全部阶位', value: 'all' },
        { label: '一阶', value: 1 },
        { label: '二阶', value: 2 },
        { label: '三阶', value: 3 },
        { label: '四阶', value: 4 },
        { label: '五阶', value: 5 }
      ]
    }
    return [
      { label: '全部成色', value: 'all' },
      { label: '极品', value: '极' },
      { label: '上品', value: '上' },
      { label: '中品', value: '中' },
      { label: '下品', value: '下' }
    ]
  })
</script>

<style scoped>
  /* 页签条与状态卡同缩进 16px（UI 视觉规范 §1.3） */
  .inv-tabs :deep(.n-tabs-nav) {
    padding-left: 16px;
  }

  /* 气运轮盘页签（2026-11-25 #12）：红点 + 待抽次数，解释背包红点 */
  .inv-tab-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .inv-tab-dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ui-cinnabar);
  }

  .inv-tab-count {
    font-size: 11px;
    color: var(--ui-cinnabar);
    white-space: nowrap;
  }

  .n-card {
    cursor: pointer;
  }

  .reforge-compare {
    display: flex;
    justify-content: space-between;
    gap: 20px;
    margin: 16px 0;
  }

  .old-stats,
  .new-stats {
    flex: 1;
    padding: 16px;
    border-radius: 8px;
    background-color: rgba(0, 0, 0, 0.05);
  }

  .old-stats h3,
  .new-stats h3 {
    margin-top: 0;
    margin-bottom: 12px;
    font-size: 16px;
    color: #666;
  }

  /* ---------- 开箱结果（2026-10-22） ---------- */
  .chest-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
  }

  .chest-tile {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 74px;
    padding: 10px 12px;
    border-radius: 10px;
    border-left: 4px solid rgba(128, 128, 128, 0.35);
    background: rgba(128, 128, 128, 0.07);
    animation: chest-pop 0.28s cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
  }

  .tile-name {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.45;
    word-break: break-all;
  }

  .tile-note {
    font-size: 11px;
    opacity: 0.65;
  }

  .tile-count {
    position: absolute;
    top: 8px;
    right: 10px;
    font-size: 12px;
    font-weight: 700;
    opacity: 0.85;
  }

  /* 成色：下 / 中 / 上 / 极，越高越亮；极品加一圈呼吸光 */
  .chest-tile.q-下 {
    border-left-color: #9e9e9e;
  }

  .chest-tile.q-中 {
    border-left-color: #2196f3;
    background: rgba(33, 150, 243, 0.1);
  }

  .chest-tile.q-上 {
    border-left-color: #9c27b0;
    background: rgba(156, 39, 176, 0.12);
  }

  .chest-tile.q-极 {
    border-left-color: #ff9800;
    background: rgba(255, 152, 0, 0.16);
    box-shadow: 0 0 0 1px rgba(255, 152, 0, 0.45), 0 0 18px rgba(255, 152, 0, 0.35);
    animation: chest-pop 0.28s cubic-bezier(0.2, 0.9, 0.3, 1.2) both,
      chest-glow 1.8s ease-in-out 0.4s infinite;
  }

  .chest-tile.tile-currency {
    border-left-color: #18a058;
    background: rgba(24, 160, 88, 0.1);
  }

  .chest-tile.tile-special {
    border-left-color: #d48806;
    background: rgba(212, 136, 6, 0.1);
  }

  .chest-tile.tile-fragment {
    border-left-color: #7b61ff;
    background: rgba(123, 97, 255, 0.1);
  }

  @keyframes chest-pop {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.94);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes chest-glow {
    0%,
    100% {
      box-shadow: 0 0 0 1px rgba(255, 152, 0, 0.45), 0 0 10px rgba(255, 152, 0, 0.25);
    }
    50% {
      box-shadow: 0 0 0 1px rgba(255, 152, 0, 0.7), 0 0 22px rgba(255, 152, 0, 0.5);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .chest-tile {
      animation: none;
    }
  }

  /* ---------- 背包各页统一卡片（2026-11-06 材料页起，2026-11-07 推广到全部页签） ----------
     色值一律走 tokens.css 的 --ui-*（UI 视觉规范 V1.2 §一）。
     结构：总览条（inv-summary）+ 自适应卡片网格（inv-grid）。
     卡片左边信息、右边操作；描述类内容放 inv-desc，不另开第二种卡片样式。 */
  .inv-summary {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 16px;
    padding: 12px 16px;
    border: 1px solid var(--ui-line);
    border-radius: var(--ui-radius);
    background: var(--ui-surface);
  }

  .inv-sum-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 18px;
    font-size: 13px;
    color: var(--ui-ink);
  }

  .inv-sum-key {
    min-width: 36px;
    color: var(--ui-ink-sub);
    letter-spacing: 1px;
  }

  .inv-sum-item {
    white-space: nowrap;
  }

  .inv-sum-item.is-dim {
    color: var(--ui-ink-fade);
  }

  .inv-sum-item.is-warn {
    color: var(--ui-cinnabar);
  }

  /* ---------- 材料按类诊断弹窗（2026-12-24） ---------- */
  .diag-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 18px;
    font-size: 13px;
    color: var(--ui-ink);
  }

  .diag-short {
    color: var(--ui-cinnabar);
  }

  /* ---------- 材料表格（B15-c #2，2026-11-08） ----------
     筛选条 + 可排序表头 + 占比条。窄屏靠容器横向滚动，不裁列（UI 视觉规范 §六 7）。 */
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }

  .table-gap {
    margin-top: 10px;
  }

  .mat-table-wrap {
    overflow-x: auto;
  }

  .mat-th-sort {
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
  }

  .mat-th-sort:hover {
    color: var(--ui-gold);
  }

  .mat-sort {
    display: inline-block;
    min-width: 10px;
    font-size: 11px;
    color: var(--ui-ink-sub);
  }

  .mat-share {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .mat-share-track {
    display: block;
    width: 64px;
    height: 6px;
    border-radius: 3px;
    background: var(--ui-track);
    overflow: hidden;
  }

  .mat-share-bar {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--ui-jade);
    opacity: 0.7;
  }

  .mat-share-text {
    min-width: 42px;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }

  .mat-na {
    color: var(--ui-ink-fade);
  }

  /* 锁定行：朱砂太扎眼，用金色描边同色系做淡底（tokens 里唯一的半透明金） */
  tr.is-locked {
    background: var(--ui-line);
  }

  .inv-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
    gap: 10px;
  }

  .inv-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border: 1px solid var(--ui-line);
    border-radius: 10px;
    background: var(--ui-surface);
  }

  .inv-card.is-clickable {
    cursor: pointer;
  }

  .inv-card.is-clickable:hover {
    border-color: var(--ui-line-strong);
  }

  /* 空仓（0 件的宝匣阶）：保留位置，但压暗，避免误以为「没有这一阶」 */
  .inv-card.is-empty {
    opacity: 0.55;
    background: var(--ui-paper);
  }

  /* 锁定品种：虚线框 + 变暗，和按钮文字一起表达锁态 */
  .inv-card.is-locked {
    border-style: dashed;
    border-color: var(--ui-line-strong);
    background: var(--ui-paper);
  }

  .inv-card.is-locked .inv-name,
  .inv-card.is-locked .inv-count {
    color: var(--ui-ink-sub);
  }

  .inv-main {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }

  .inv-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .inv-name {
    font-size: 14px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .inv-count {
    font-size: 12px;
    color: var(--ui-ink-sub);
  }

  .inv-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }

  .inv-desc {
    font-size: 12px;
    color: var(--ui-ink-sub);
    line-height: 1.5;
    word-break: break-word;
  }

  .inv-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }
</style>
