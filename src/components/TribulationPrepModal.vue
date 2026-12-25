<template>
  <!--
    渡劫整备弹窗（批次 26 · 段 5）：形态照秘境整备，但不复用整页。
    - 子嗣默认战力前 13（可改选、最多 13、可少选；勾满再勾拦截并提示），点名字看共用详情卡；
    - 三才幡阵只做「阵将（桂冈）+ 阵佐 / 天幡 / 地幡 / 人幡 / 大盾 / 游击」十一岗叙事编排（按战力分岗），零数值加成；
      本命猪自动选取不可改，单列一栏；
    - 补给走独立「最强补给」预览，确认后才由 startTribulation 同一事务实扣库存 + 结算 + force 落盘。
  -->
  <n-modal
    :show="show"
    preset="card"
    :title="texts.promptTitle"
    style="width: 980px; max-width: calc(100vw - 32px)"
    :closable="!submitting"
    :mask-closable="!submitting"
    :close-on-esc="!submitting"
    class="tribulation-prep-modal"
    @update:show="onUpdateShow"
  >
    <div class="prep-body">
      <n-alert type="warning" show-icon :bordered="false">
        <div>{{ texts.promptBody }}</div>
        <div class="prep-extra">{{ texts.promptExtra }}</div>
      </n-alert>

      <!-- 三才幡阵：纯叙事 / UI 十一岗编排（按战力分岗），不参与任何数值计算 -->
      <section class="prep-card">
        <div class="card-head">
          <span class="card-title">三才幡阵</span>
          <n-text depth="3" style="font-size: 12px">
            桂冈亲镇阵眼，出战子嗣按战力分列十一岗 · 仅叙事编排，无数值加成
          </n-text>
        </div>
        <div class="banner-grid">
          <div
            v-for="slot in bannerSlots"
            :key="slot.key"
            class="banner-cell"
            :class="{ 'banner-gang': slot.isGang }"
          >
            <div class="banner-name">{{ slot.title }}</div>
            <div class="banner-members">
              {{ slot.names.length ? slot.names.join('、') : '（虚位）' }}
            </div>
          </div>
        </div>
      </section>

      <div class="side-grid">
        <!-- 本命猪：自动选取，不可改选 -->
        <section class="prep-card">
          <div class="card-head">
            <span class="card-title">本命灵兽 · 相随（自动）</span>
            <n-tag v-if="petRow" size="small" :type="petSameSeries ? 'success' : 'default'" :bordered="false">
              {{ petSameSeries ? '本命同源' : '无同源 · 择强相随' }}
            </n-tag>
          </div>
          <div v-if="petRow" class="pet-card-body">
            <div class="pet-name">{{ petDisplayNameOf(petRow) }}</div>
            <div class="pet-meta">
              <span v-if="petTierNameOf(petRow)">{{ petTierNameOf(petRow) }} · </span>等级
              {{ petLevelOf(petRow) }} · {{ petQualityInfoOf(petRow).name }}
            </div>
            <n-text depth="3" style="font-size: 12px">
              战力 {{ petPowerText }} · 自动选取，不可更换
            </n-text>
          </div>
          <div v-else class="pet-empty">空位（当前没有可相随的灵兽，不影响渡劫）</div>
        </section>

        <!-- 补给预览：不受秘境 consumableSetup 影响，确认后实扣 -->
        <section class="prep-card">
          <div class="card-head">
            <span class="card-title">补给预览</span>
            <n-text depth="3" style="font-size: 12px">按最高阶 / 最优效果自动挑</n-text>
          </div>
          <div class="supply-line">将使用：{{ supplySummaryText }}</div>
          <n-text depth="3" style="font-size: 12px">
            默认全用最优补给：阵 / 符 / 丹各吃 1 份；回血丹每回合末达阈值自动服，按实际用量扣库存，空类不判负。
          </n-text>
        </section>
      </div>

      <!-- 子嗣改选 -->
      <section class="prep-card">
        <div class="card-head offspring-head">
          <div class="offspring-head-left">
            <span class="card-title">出战子嗣</span>
            <n-text strong :type="selectedIds.length ? 'primary' : 'default'">
              已选 {{ selectedIds.length }} / {{ maxOffspring }}
            </n-text>
            <n-text depth="3" style="font-size: 12px">（含桂冈与灵兽最多 15 单位；子嗣可少选）</n-text>
          </div>
          <div class="offspring-tools">
            <n-radio-group v-model:value="sortMode" size="small">
              <n-radio-button
                v-for="opt in SORT_OPTIONS"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </n-radio-button>
            </n-radio-group>
            <n-button size="small" :disabled="submitting" @click="resetToDefaultSelection">恢复默认前 13</n-button>
          </div>
        </div>

        <n-data-table
          size="small"
          :columns="columns"
          :data="sortedCandidates"
          :row-key="row => String(row.id)"
          :checked-row-keys="selectedIds"
          :pagination="pagination"
          :scroll-x="760"
          @update:checked-row-keys="onCheckedKeysChange"
        />
        <n-empty
          v-if="!sortedCandidates.length"
          size="small"
          description="暂无可出战子嗣（需存活、有灵根且练气二层起）；可由桂冈独自或携灵兽渡劫"
          style="margin-top: 12px"
        />
      </section>
    </div>

    <template #footer>
      <div class="modal-footer">
        <n-button :disabled="submitting" @click="closePrep">再想想</n-button>
        <n-button type="error" :disabled="submitting" @click="openConfirm">整备完毕 · 前往确认</n-button>
      </div>
    </template>

    <!-- 二次确认：独立弹层，只有点「叩问天门」才真正调 startTribulation -->
    <n-modal
      v-model:show="confirmVisible"
      preset="card"
      title="二次确认 · 渡劫"
      style="width: 540px; max-width: calc(100vw - 32px)"
      :closable="!submitting"
      :mask-closable="!submitting"
      :close-on-esc="!submitting"
      :z-index="3200"
    >
      <div class="confirm-body">
        <n-alert type="error" show-icon :bordered="false">{{ texts.confirmText }}</n-alert>
        <n-descriptions :column="1" size="small" bordered label-placement="left">
          <n-descriptions-item label="阵容">
            桂冈 + 子嗣 {{ selectedIds.length }} 人{{ petRow ? ` + ${petRow.name}` : '' }}
          </n-descriptions-item>
          <n-descriptions-item label="补给">将使用：{{ supplySummaryText }}（确认即实扣）</n-descriptions-item>
          <n-descriptions-item label="后果">
            此战无撤退保护，子嗣陨落不可复生；胜则仙途再续，败则仙途断绝。
          </n-descriptions-item>
        </n-descriptions>
        <n-text depth="3" style="font-size: 12px">
          若尚未备份，可先点击下方「导出存档备份」把当前档存到本地（不会替你对局内重开）。
        </n-text>
      </div>
      <template #footer>
        <div class="modal-footer confirm-footer">
          <n-button size="small" :loading="exporting" :disabled="submitting" @click="exportBackup">
            导出存档备份
          </n-button>
          <div class="confirm-actions">
            <n-button size="small" :disabled="submitting" @click="confirmVisible = false">
              {{ texts.confirmCancel }}
            </n-button>
            <n-button
              size="small"
              type="error"
              :loading="submitting"
              :disabled="submitting"
              @click="confirmStartTribulation"
            >
              {{ texts.confirmOk }}
            </n-button>
          </div>
        </div>
      </template>
    </n-modal>

    <!-- 点名字弹共用子嗣详情卡（只读查看之外的改装备/夺词条入口与原卡一致） -->
    <OffspringDetail
      :show="!!detailChildId"
      :child-id="detailChildId"
      @update:show="value => { if (!value) detailChildId = '' }"
    />
  </n-modal>
</template>

<script setup>
  import { computed, h, reactive, ref, watch } from 'vue'
  import { useMessage } from 'naive-ui'
  import { saveAs } from 'file-saver'
  import { usePlayerStore } from '../stores/player'
  import {
    TRIBULATION_TEXTS,
    TRIBULATION_TUNING
  } from '../plugins/tribulation'
  import {
    adultCandidatesOf,
    buildOffspringUnit,
    combatPowerOf
  } from '../plugins/secretRealm'
  import { petPanelOf, petDisplayNameOf, petLevelOf, petQualityInfoOf, petTierNameOf, petSameSeriesOf } from '../plugins/petUnit'
  import { formatAmount } from '../plugins/currency'
  import { offspringGrowthOf, offspringRealmNameOf } from '../plugins/innerCourt'
  import { ELEMENTS } from '../plugins/wuxing'
  import { createOffspringColumns } from '../views/offspringColumns'
  import OffspringDetail from './OffspringDetail.vue'

  const props = defineProps({
    show: { type: Boolean, default: false }
  })
  const emit = defineEmits(['update:show', 'started'])

  const playerStore = usePlayerStore()
  const message = useMessage()
  const texts = TRIBULATION_TEXTS
  const maxOffspring = TRIBULATION_TUNING.maxOffspring

  const SORT_OPTIONS = [
    { label: '战力', value: 'power' },
    { label: '境界', value: 'realm' },
    { label: '灵根', value: 'roots' }
  ]

  const selectedIds = ref([])
  const sortMode = ref('power')
  const petIdSnapshot = ref(null)
  const nowSeconds = ref(0)
  const detailChildId = ref('')
  const confirmVisible = ref(false)
  const submitting = ref(false)
  const exporting = ref(false)
  const pagination = reactive({ page: 1, pageSize: 10, showSizePicker: false })

  watch(sortMode, () => {
    pagination.page = 1
  })

  // 打开时取一份时间快照（与秘境整备一致：翻页 / 勾选时名单不因时钟走动乱跳）
  watch(
    () => props.show,
    value => {
      if (value) resetDraft()
    },
    { immediate: true }
  )

  const resetToDefaultSelection = () => {
    const defaults = playerStore.tribulationPartyDefaults
    selectedIds.value = (defaults.offspringIds || []).map(String).slice(0, maxOffspring)
  }

  const resetDraft = () => {
    nowSeconds.value = Number(playerStore.clockGameTime) || 0
    const defaults = playerStore.tribulationPartyDefaults
    selectedIds.value = (defaults.offspringIds || []).map(String).slice(0, maxOffspring)
    petIdSnapshot.value = defaults.petId != null ? String(defaults.petId) : null
    sortMode.value = 'power'
    pagination.page = 1
    detailChildId.value = ''
    confirmVisible.value = false
    submitting.value = false
  }

  // ---------- 子嗣候选与列（复用 offspringColumns.js 的姓名 / 仙龄 / 境界 / 灵根列定义） ----------
  const candidateRows = computed(() => {
    const list = playerStore.offspring?.list || []
    const candidates = adultCandidatesOf(list, nowSeconds.value)
    const rows = []
    for (const child of candidates) {
      const unit = buildOffspringUnit(child, { nowSeconds: nowSeconds.value })
      if (!unit) continue
      rows.push({
        ...child,
        id: String(child.id),
        power: combatPowerOf(unit),
        realmLevel: Number(child.realmLevel) || 0,
        rootCount: Math.max(Number(child.rootCount) || 5, 1)
      })
    }
    return rows
  })

  const childNameMap = computed(() => {
    const map = new Map()
    for (const row of candidateRows.value) map.set(String(row.id), row.name)
    return map
  })

  const sortedCandidates = computed(() => {
    const power = row => row.power || 0
    const realm = row => row.realmLevel || 0
    const roots = row => row.rootCount || 5
    const primary =
      sortMode.value === 'realm' ? realm : sortMode.value === 'roots' ? row => -roots(row) : power
    return [...candidateRows.value].sort(
      (a, b) =>
        primary(b) - primary(a) ||
        power(b) - power(a) ||
        realm(b) - realm(a) ||
        roots(a) - roots(b) ||
        String(a.id).localeCompare(String(b.id))
    )
  })

  const columns = computed(() => {
    const shared = createOffspringColumns({
      genderOf: row => (row.gender === 'female' ? { label: '女' } : { label: '男' }),
      growthText: child => {
        const g = offspringGrowthOf(child, nowSeconds.value)
        return `${g.stageName} · ${g.ageYears} 岁`
      },
      growthShortText: child => {
        const g = offspringGrowthOf(child, nowSeconds.value)
        return `${g.stageName} · ${g.ageYears} 岁`
      },
      realmText: child => offspringRealmNameOf(Number(child.realmLevel) || 1),
      cultivationTip: () => '',
      expeditionOptions: [],
      onSetExpeditionMode: () => {},
      workable: () => false,
      workBlockedText: () => '',
      jobOptions: [],
      onAssignJob: () => {},
      isMarriedOut: () => false,
      elementNames: roots => (roots || []).map(e => ELEMENTS[e] || e).join('/'),
      onOpenEquipment: () => {},
      onOpenDetail: id => {
        detailChildId.value = String(id)
      }
    })
    const keep = ['name', 'birthTime', 'realmLevel', 'rootCount']
    return [
      { type: 'selection' },
      {
        title: '战力',
        key: 'power',
        width: 120,
        align: 'right',
        render: row => h('b', { style: 'color: var(--ui-jade)' }, formatAmount(row.power))
      },
      ...shared
        .filter(col => keep.includes(col.key))
        .map(col => ({ ...col, width: col.key === 'name' ? 150 : col.width, sorter: undefined }))
    ]
  })

  /** 勾选变更：去重 / 限候选 / 满 13 再勾直接拦截并提示（保留原勾选），可少选 */
  const onCheckedKeysChange = keys => {
    const candidateIds = new Set(candidateRows.value.map(row => String(row.id)))
    const seen = new Set()
    const next = []
    for (const key of Array.isArray(keys) ? keys : []) {
      const id = String(key)
      if (!candidateIds.has(id) || seen.has(id)) continue
      seen.add(id)
      next.push(id)
    }
    if (next.length > maxOffspring) {
      message.warning(`渡劫最多选择 ${maxOffspring} 名子嗣，请先取消一名再勾选（也可少选）`)
      return
    }
    selectedIds.value = next
  }

  // 十一岗叙事编排：阵将（桂冈）+ 阵佐 / 天幡 / 地幡 / 人幡 / 大盾 / 游击。
  // rank = 战力降序位次（0 最强）；'rest' = 第 10~13 强全部归入游击将。
  const BANNER_ROLES = [
    { key: 'marshal', title: '阵将', rank: 'gang' },
    { key: 'marshal_aide', title: '阵佐', rank: 0 },
    { key: 'sky_general', title: '天幡将', rank: 1 },
    { key: 'sky_aide', title: '天幡佐', rank: 5 },
    { key: 'earth_general', title: '地幡将', rank: 2 },
    { key: 'earth_aide', title: '地幡佐', rank: 6 },
    { key: 'human_general', title: '人幡将', rank: 3 },
    { key: 'human_aide', title: '人幡佐', rank: 7 },
    { key: 'shield_general', title: '大盾将', rank: 4 },
    { key: 'shield_aide', title: '大盾佐', rank: 8 },
    { key: 'guerrilla', title: '游击将', rank: 'rest' }
  ]

  /** 按当前战力排序（不受勾选先后影响），保证「最强 / 第二强」分岗准确 */
  const rankedSelectedIds = computed(() => {
    const order = new Map(sortedCandidates.value.map((row, index) => [String(row.id), index]))
    return [...selectedIds.value].sort(
      (a, b) => (order.get(String(a)) ?? 1e9) - (order.get(String(b)) ?? 1e9)
    )
  })

  const bannerSlots = computed(() => {
    const ids = rankedSelectedIds.value
    const nameOf = id => childNameMap.value.get(String(id)) || String(id)
    return BANNER_ROLES.map(role => {
      if (role.rank === 'gang') {
        return { ...role, names: [playerStore.name || '桂冈'], isGang: true }
      }
      if (role.rank === 'rest') {
        return { ...role, names: ids.slice(9).map(nameOf), isGang: false }
      }
      const id = ids[role.rank]
      return { ...role, names: id ? [nameOf(id)] : [], isGang: false }
    })
  })

  // ---------- 本命猪 / 补给预览 ----------
  const petRow = computed(() => {
    if (!petIdSnapshot.value) return null
    return (
      (playerStore.petCandidates || []).find(p => String(p.id) === String(petIdSnapshot.value)) || null
    )
  })
  const petSameSeries = computed(() => {
    if (!petRow.value) return false
    return petSameSeriesOf(petRow.value, playerStore.playerFateSeries)
  })
  const petPowerText = computed(() =>
    petRow.value ? formatAmount(combatPowerOf(petPanelOf(petRow.value))) : '—'
  )

  const supplyPreview = computed(() => playerStore.tribulationSupplyPreview || {})
  const supplySummaryText = computed(() => {
    const preview = supplyPreview.value
    const firstName = kind => preview[kind]?.[0]?.name || '无'
    const healCount = (preview.heal || []).reduce((sum, e) => sum + (Number(e.count) || 0), 0)
    return `阵法 ${firstName('array')} / 符箓 ${firstName('talisman')} / 丹药 ${firstName('potion')} / 回血丹 ${
      healCount > 0 ? `${healCount} 粒` : '无'
    }`
  })

  // ---------- 二次确认与事务提交 ----------
  const onUpdateShow = value => {
    if (!value && submitting.value) return
    emit('update:show', value)
  }
  const closePrep = () => {
    if (!submitting.value) emit('update:show', false)
  }
  const openConfirm = () => {
    if (playerStore.endgame?.result || !playerStore.tribulationEligible) {
      message.warning('渡劫资格已不满足或此档已终局')
      return
    }
    confirmVisible.value = true
  }

  const sanitizeFilenamePart = value =>
    String(value ?? '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()

  /** 与设置页同一入口导出加密存档（手动备份，不自动备份） */
  const exportBackup = async () => {
    if (exporting.value) return
    exporting.value = true
    try {
      const data = await playerStore.exportData()
      if (!data) throw new Error('没有可导出的存档数据')
      const date = new Date().toISOString().slice(0, 10)
      const who = sanitizeFilenamePart(playerStore.name) || '无名'
      const realm = sanitizeFilenamePart(playerStore.realmDisplayName || playerStore.realm) || `Lv${playerStore.level}`
      saveAs(
        new Blob([data], { type: 'application/json;charset=utf-8' }),
        `多子多福-开创仙朝-渡劫前备份-${who}-${realm}-v${__APP_VERSION__}-${date}.json`
      )
      message.success('渡劫前备份已导出！')
    } catch (error) {
      message.error(`导出失败：${error?.message || error}`)
    } finally {
      exporting.value = false
    }
  }

  const confirmStartTribulation = async () => {
    if (submitting.value) return
    submitting.value = true
    try {
      const result = await playerStore.startTribulation({
        offspringIds: [...selectedIds.value],
        petId: petIdSnapshot.value
      })
      if (!result?.ok) {
        message.warning(result?.reason || '当前无法渡劫')
        confirmVisible.value = false
        if (playerStore.endgame?.result || !playerStore.tribulationEligible) {
          emit('update:show', false)
        }
        return
      }
      confirmVisible.value = false
      emit('update:show', false)
      emit('started', result)
    } catch (error) {
      // 兜底：若事务已写入 endgame.result（如落盘报错但内存已结算），直接进入回放，绝不给二次结算机会
      if (playerStore.endgame?.result && playerStore.endgame?.report) {
        confirmVisible.value = false
        emit('update:show', false)
        emit('started', {
          ok: true,
          result: playerStore.endgame.result,
          frames: [],
          report: playerStore.endgame.report,
          spent: []
        })
        message.error(`结算已生效，但当场存档出现异常：${error?.message || error}`)
      } else {
        message.error(`渡劫结算失败：${error?.message || error}`)
      }
    } finally {
      submitting.value = false
    }
  }
</script>

<style scoped>
  .prep-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .prep-extra {
    margin-top: 4px;
    font-size: 12px;
    opacity: 0.82;
  }

  .prep-card {
    padding: 14px 16px;
    border: 1px solid var(--ui-line);
    border-radius: 8px;
    background: var(--ui-surface);
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 10px;
  }

  .card-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .banner-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .banner-cell {
    padding: 10px 12px;
    border-radius: 6px;
    border: 1px solid var(--ui-line);
    min-height: 76px;
  }

  .banner-gang {
    border-color: var(--ui-gold);
  }

  .banner-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-gold);
    margin-bottom: 6px;
  }

  .banner-members {
    font-size: 12px;
    line-height: 1.65;
    color: var(--ui-ink-sub);
    word-break: break-word;
  }

  .side-grid {
    display: grid;
    grid-template-columns: 1fr 1.4fr;
    gap: 14px;
  }

  .pet-card-body {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .pet-name {
    font-size: 15px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .pet-meta {
    font-size: 13px;
    color: var(--ui-ink-sub);
  }

  .pet-empty {
    padding: 10px 0;
    font-size: 13px;
    color: var(--ui-ink-sub);
  }

  .supply-line {
    margin-bottom: 8px;
    font-size: 13px;
    line-height: 1.7;
    color: var(--ui-ink);
  }

  .offspring-tools,
  .offspring-head-left {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .modal-footer {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
  }

  .confirm-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .confirm-footer {
    justify-content: space-between;
    flex-wrap: wrap;
  }

  .confirm-actions {
    display: flex;
    gap: 10px;
  }

  @media (max-width: 900px) {
    .banner-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .side-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
