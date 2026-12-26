<template>
  <div class="page-stack">
    <section class="zone">
      <div class="zone-head">
        <span class="zone-title">百艺</span>
        <n-text depth="3" style="font-size: 13px">
          桂冈亲手做，产高一阶；一阶配方解锁本艺即可做，二阶起集齐残页自动学会。
        </n-text>
      </div>
      <div class="zone-body">
        <!-- #38 A 口径：缺料自动取消勾选后的页内提示（不加导航红点） -->
        <n-alert
          v-if="shortageStops.length"
          type="warning"
          :bordered="false"
          size="small"
          style="margin-bottom: 12px"
        >
          <template #header>已停止排班（缺料）</template>
          <div v-for="stop in shortageStops" :key="stop.art">
            {{ ART_LABELS[stop.art] || stop.art }}「{{ stop.recipeName }}」缺
            {{ stop.shortageText }} —— 请换配方或补料后重新勾选「小循环里加入…」。
          </div>
        </n-alert>
        <!-- 2026-11-19 零散 #7b：四艺总览卡删除 —— 炼丹 / 制符 / 炼阵 / 炼器 已经上移到
             导航第二行（未解锁带 🔒），这里再画一遍就是同一条信息说两次。 -->
        <n-tabs type="line" v-model:value="activeArt" class="art-tabs">
          <n-tab-pane
            v-for="view in artViewList"
            :key="view.art"
            :name="view.art"
            :tab="view.unlocked ? view.label : `🔒${view.label}`"
          >
            <n-empty
              v-if="!view.unlocked"
              :description="`${view.label}尚未入门 —— 在对应的探索图累计遭遇 30 个事件会送《入门心得》，也可以在飞鹰阁每周换 1 本（已攒 ${view.fragments} 张残页）`"
            />
            <n-space v-else vertical :size="14">
              <!-- 2026-12-24：P27 遗留的炼丹 / 制符动画入口（炼阵暂无素材不显示） -->
              <div v-if="ART_ANIM[view.art]" class="art-stage">
                <DayAnimation :kind="ART_ANIM[view.art]" :height="180" />
              </div>
              <!-- 状态行 -->
              <n-space align="center" :size="10" wrap>
                <n-checkbox
                  :checked="view.enabled"
                  @update:checked="playerStore.setArtEnabled(view.art, $event)"
                >
                  小循环里加入{{ view.label }}
                </n-checkbox>
                <n-tag size="small" :bordered="false">
                  熟练度 {{ view.skill.rank.name }} · 经验 {{ view.skill.exp }} /
                  {{ view.skill.next ? view.skill.need : '—' }}（{{ view.skill.tier }} 阶配方）
                </n-tag>
                <n-tag size="small" :bordered="false">
                  降耗时 {{ Math.round(view.skill.rank.timeReduction * 100) }}%
                </n-tag>
                <n-tag size="small" :bordered="false">累计 {{ view.crafted }} 件</n-tag>
                <n-tag size="small" type="info" :bordered="false">
                  道法万物 反哺 {{ Math.round(view.skill.rank.feedback * 100) }}%（每日 3 游戏小时）
                </n-tag>
                <!-- 2026-11-19 零散 #7b：残页数从已删除的四艺总览卡搬进来 -->
                <n-tag size="small" :bordered="false">残页 {{ view.fragments }}</n-tag>
                <!-- #4 批次 2：制作心得，每 20 个完成批 = 1 张该艺残页 -->
                <n-tag size="small" type="info" :bordered="false">
                  制作心得 {{ view.insight }}/{{ view.insightNeed }}
                </n-tag>
              </n-space>

              <!-- 当前排班与进度（#54：配方唯一选择器 = 下方图鉴卡片，不再用下拉） -->
              <div class="arts-row">
                <n-text depth="3" style="font-size: 12px">当前排班</n-text>
                <n-text v-if="view.current" style="font-size: 13px">
                  {{ view.current.name }}（T{{ view.current.tier }} · {{ view.current.rounds }} 轮 / 批）
                </n-text>
                <n-text v-else depth="3" style="font-size: 12px">
                  未选配方 —— 在下方图鉴里点一张可做卡片
                </n-text>
                <n-tag
                  v-if="view.activeDiag"
                  size="small"
                  :bordered="false"
                  :type="view.activeDiag.status === 'ready' ? 'success' : 'warning'"
                >
                  {{
                    view.activeDiag.status === 'ready'
                      ? '✓ 可做'
                      : `✗ 缺 ${view.activeDiag.shortageText}`
                  }}
                </n-tag>
                <template v-if="view.progress">
                  <n-progress
                    type="line"
                    style="width: 200px"
                    :percentage="Math.round(view.progress.ratio * 100)"
                    :show-indicator="false"
                  />
                  <n-text depth="3" style="font-size: 12px">
                    {{ Math.round(view.progress.ratio * 100) }}% · {{ view.current.rounds }} 轮
                  </n-text>
                </template>
              </div>

              <!-- 材料与配方锁 -->
              <div v-if="view.current" class="arts-row">
                <n-text depth="3" style="font-size: 12px">所需材料</n-text>
                <n-tag
                  v-for="input in view.current.inputs"
                  :key="input.type"
                  size="small"
                  :type="view.missingFor(input.type) > 0 ? 'warning' : 'default'"
                  :bordered="false"
                >
                  {{ input.type }} ×{{ input.count
                  }}{{ view.missingFor(input.type) > 0 ? `（缺 ${view.missingFor(input.type)}）` : '' }}
                </n-tag>
                <n-tag v-if="view.lockedNames.length" size="small" type="info" :bordered="false">
                  配方锁：{{ view.lockedNames.join('、') }}
                </n-tag>
              </div>

              <!-- #38 缺料就地给决策信息 + 一键换可做配方（不自动替玩家改） -->
              <div v-if="view.activeDiag?.status === 'missing'" class="arts-shortage">
                <n-alert type="warning" :bordered="false" size="small">
                  <template #header>
                    当前配方缺料：{{ view.activeDiag.shortageText }}
                  </template>
                  可换下方任一「可做」配方；或补料：坊市「兑换」用同阶同系三换二（按五系定向，非指定品类）、
                  封地独立仓按阶按系取回、去对应五系偏置的探索图/秘境。
                </n-alert>
                <div class="arts-row" style="margin-top: 8px">
                  <n-text depth="3" style="font-size: 12px">换配方</n-text>
                  <template v-if="view.alternatives.length">
                    <n-button
                      v-for="alt in view.alternatives.slice(0, 3)"
                      :key="alt.recipeId"
                      size="tiny"
                      tertiary
                      @click="pickRecipe(view, alt.recipeId)"
                    >
                      {{ alt.recipe.name }}（T{{ alt.recipe.tier }}）
                    </n-button>
                  </template>
                  <n-text v-else depth="3" style="font-size: 12px">
                    本艺当前没有不缺料的已学配方
                  </n-text>
                </div>
              </div>

              <!-- 配方图鉴：唯一配方选择器（#54：卡片点选替代下拉） -->
              <div>
                <div class="arts-row">
                  <n-text depth="3" style="font-size: 12px">
                    配方图鉴（点可做卡片即可设为排班；缺料卡需确认）
                  </n-text>
                  <n-checkbox :checked="readyOnly" @update:checked="readyOnly = $event">
                    只看可做
                  </n-checkbox>
                </div>
                <n-text
                  v-if="!view.cards.length"
                  depth="3"
                  style="font-size: 12px; display: block; margin-top: 6px"
                >
                  {{
                    readyOnly
                      ? '本艺当前没有可做配方（取消「只看可做」可看缺料 / 未解锁卡片）'
                      : '本艺暂无配方'
                  }}
                </n-text>
                <div class="recipe-grid">
                  <div
                    v-for="entry in view.cards"
                    :key="entry.recipe.id"
                    class="recipe-card"
                    :class="{
                      on: entry.active,
                      locked: entry.state !== 'known',
                      short: entry.state === 'known' && entry.diag?.status === 'missing',
                      pickable: entry.state === 'known'
                    }"
                    @click="pickRecipe(view, entry.recipe.id)"
                  >
                    <div class="recipe-head">
                      <span class="recipe-name">{{ entry.recipe.name }}</span>
                      <n-tag size="tiny" :bordered="false" :type="stateTypeOf(entry)">
                        {{ stateLabelOf(entry) }}
                      </n-tag>
                    </div>
                    <div class="recipe-line">
                      耗料 {{ inputsTextOf(entry.recipe) }} · {{ entry.recipe.rounds }} 轮
                    </div>
                    <div class="recipe-line">
                      {{ effectTextOf(entry.recipe.effect) || '凡俗杂物' }} · 产
                      {{ outputTierOf(entry.recipe) }} 阶
                    </div>
                    <!-- #54：决策信息 —— 按现有料能做几批 / 预估产出 / 每批耗时 -->
                    <div v-if="entry.state === 'known' && entry.diag" class="recipe-line">
                      <template v-if="entry.diag.batches > 0">
                        按现有料可做 {{ entry.diag.batches }} 批 · 预估产出
                        {{ entry.diag.batches * outputCountOf(entry.recipe) }} 件
                      </template>
                      <template v-else>按现有料：0 批（缺料）</template>
                      · 每批约 {{ batchMinutesOf(entry.recipe, view.skill) }} 分钟
                    </div>
                    <div v-if="entry.state === 'fragment'" class="recipe-line">
                      残页 {{ entry.fragmentsHave }}/{{ entry.fragmentsNeed }}
                      <n-progress
                        type="line"
                        :percentage="pctOf(entry)"
                        :show-indicator="false"
                        :height="6"
                        style="margin-top: 4px"
                      />
                    </div>
                    <div v-else-if="entry.state === 'realm'" class="recipe-line">
                      {{ entry.realmLabel }}后开放
                    </div>
                    <!-- #4 批次 2：在研标记，每艺 1 条；残页 50% 落在它，10 次保底 -->
                    <div v-if="entry.state === 'fragment'" class="recipe-line recipe-focus">
                      <template v-if="entry.focus">
                        <n-tag size="tiny" type="warning" :bordered="false">
                          在研 · 保底 {{ entry.focusPity }}/10
                        </n-tag>
                        <n-button
                          size="tiny"
                          quaternary
                          @click.stop="playerStore.setArtFocus(view.art, '')"
                        >
                          取消在研
                        </n-button>
                      </template>
                      <n-button
                        v-else
                        size="tiny"
                        tertiary
                        @click.stop="playerStore.setArtFocus(view.art, entry.recipe.id)"
                      >
                        设为在研
                      </n-button>
                    </div>
                  </div>
                </div>
              </div>

              <n-text depth="3" style="font-size: 12px">
                一阶配方：入门本艺即可做；二阶 5 张 / 三阶 8 张残页自动学会（三阶另需大师）。
                残页来源：探索 / 秘境 / 宝匣（按段掉本段与下一段的艺）；在研配方吃 50% 残页，
                连续 10 次没中第 11 次必出。亲手做每 20 批另有 1 张制作心得。
                熟练度只涨「亲手做」，乡间自动不涨（B11-b）。
              </n-text>
            </n-space>
          </n-tab-pane>
        </n-tabs>
      </div>
    </section>
  </div>
</template>

<script setup>
  import { computed, ref } from 'vue'
  import { usePlayerStore } from '../stores/player'
  import { useUiStore } from '../stores/ui'
  import { useDialog } from 'naive-ui'
  import {
    ART_LABELS,
    ARTS,
    TUNING as ARTS_TUNING,
    diagnoseArtRecipesOf,
    effectTextOf,
    lockedBaseIdsOf,
    outputCountOf,
    planMaterialsOf,
    requiredSecondsOf
  } from '../plugins/arts.js'
  import { itemById } from '../plugins/items.js'
  import DayAnimation from '../components/DayAnimation.vue'

  /** 有专片可直接播的艺（炼阵暂无素材，不显示占位）；键 = 艺，值 = 动画 kind */
  const ART_ANIM = { forge: 'forge', alchemy: 'alchemy', talisman: 'talisman' }

  const playerStore = usePlayerStore()
  const dialog = useDialog()

  /**
   * 2026-11-19 零散 #7b：四艺已提升到导航第二行，页内页签条隐藏。
   * 默认停在炼器（唯一开局解锁的艺）；锁定艺也能点开看残页进度。
   * 状态与 `components/MainNav.vue` 共用 `uiStore.subTab.arts`。
   */
  const uiStore = useUiStore()
  const activeArt = computed({
    get: () => uiStore.subTab.arts,
    set: value => uiStore.setSubTab('arts', value)
  })

  const inputsTextOf = recipe =>
    (recipe?.inputs || []).map(input => `${input.type}×${input.count}`).join(' + ')

  /** 产物阶：凡俗按配方阶（1），灵器 / 消耗品 = 配方阶 + 1（个人产高一阶） */
  const outputTierOf = recipe =>
    recipe?.output?.kind === 'crafted' ? Number(recipe.tier) || 1 : (Number(recipe?.tier) || 1) + 1

  /** #38：只看可做（四艺共用）；#54 改过滤图鉴卡片（下拉已取消） */
  const readyOnly = ref(false)
  const shortageStops = computed(() => playerStore.arts?.shortageStops || [])

  /** 每批预计耗时（分钟）：走真源 `requiredSecondsOf`（已含熟练度降耗时） */
  const batchMinutesOf = (recipe, skill) =>
    Math.max(1, Math.round(requiredSecondsOf(recipe, skill?.exp || 0) / 60))

  /**
   * 点图鉴卡片或候选按钮，手动确认换配方（不替玩家自动改）。
   * #54：缺料卡不直接排班 —— 排了小循环也会在下一 tick 被自动停，
   * 先确认一次（金丹周批允许故意排缺料配方，所以不硬禁）。
   */
  const pickRecipe = (view, recipeId) => {
    const entry = view.recipes.find(item => item.recipe.id === recipeId)
    if (entry?.state !== 'known') return
    if (entry.diag?.status === 'missing' && !entry.active) {
      dialog.warning({
        title: '该配方当前缺料',
        content: `「${entry.recipe.name}」缺 ${entry.diag.shortageText}。设为排班后，小循环会在下一次检查时因缺料自动停止排班；确定仍要设为排班配方？`,
        positiveText: '仍要排班',
        negativeText: '取消',
        onPositiveClick: () => playerStore.setArtRecipe(view.art, recipeId)
      })
      return
    }
    playerStore.setArtRecipe(view.art, recipeId)
  }

  /** 卡片排序：可做 → 缺料 → 残页 / 境界 / 熟练度锁（同档保持配方表原顺序） */
  const cardRankOf = entry => {
    if (entry.state === 'known') return entry.diag?.status === 'ready' ? 0 : 1
    if (entry.state === 'fragment') return 2
    if (entry.state === 'realm') return 3
    if (entry.state === 'skill') return 4
    return 5
  }

  const stateLabelOf = entry => {
    if (entry.state === 'known') {
      if (entry.diag?.status === 'missing') return `✗ 缺 ${entry.diag.shortageText}`
      return entry.active ? '已排班' : '✓ 可做'
    }
    if (entry.state === 'fragment') return `残页 ${entry.fragmentsHave}/${entry.fragmentsNeed}`
    if (entry.state === 'realm') return '境界未到'
    if (entry.state === 'skill') return `需 ${entry.skillLabel}（${entry.recipe.tier} 阶图纸）`
    return '未解锁'
  }

  const stateTypeOf = entry =>
    entry.state === 'known'
      ? entry.diag?.status === 'missing'
        ? 'warning'
        : 'success'
      : entry.state === 'fragment'
        ? 'warning'
        : 'default'

  const pctOf = entry =>
    entry.fragmentsNeed > 0
      ? Math.min(100, Math.round((entry.fragmentsHave / entry.fragmentsNeed) * 100))
      : 0

  const buildView = art => {
    const unlocked = playerStore.artUnlockedOf(art)
    const enabled = (playerStore.arts?.selected || []).includes(art)
    const skill = playerStore.proficiencyOf(art)
    const rawRecipes = playerStore.artRecipeViewOf(art)
    const current = playerStore.activeRecipeOf(art)
    const diag = diagnoseArtRecipesOf(art, playerStore.items || [], {
      knownRecipeIds: rawRecipes
        .filter(entry => entry.state === 'known' && entry.realmOk)
        .map(entry => entry.recipe.id),
      realmTier: playerStore.realmTier || 'qi',
      activeRecipeId: current?.id
    })
    const diagOf = new Map(diag.rows.map(row => [row.recipeId, row]))
    const recipes = rawRecipes.map(entry => ({
      ...entry,
      diag: diagOf.get(entry.recipe.id) || null
    }))
    const progress = current ? playerStore.recipeProgressOf(current, art) : null
    const plan = current
      ? planMaterialsOf(current, playerStore.items || [])
      : { ok: true, plan: [], missing: [] }
    const lockedNames = current
      ? lockedBaseIdsOf(current, playerStore.items || []).map(
          baseId => itemById(baseId)?.name || baseId
        )
      : []
    const fragments = recipes.reduce((sum, entry) => sum + entry.fragmentsHave, 0)
    const crafted = Number(playerStore.arts?.crafted?.[art]) || 0
    const cards = recipes
      .filter(entry => !readyOnly.value || (entry.state === 'known' && entry.diag?.status === 'ready'))
      .sort((a, b) => cardRankOf(a) - cardRankOf(b))
    return {
      art,
      label: ART_LABELS[art] || art,
      unlocked,
      enabled,
      skill,
      recipes,
      crafted,
      fragments,
      // 制作心得进度（#4 批次 2）：每 20 个完成批 = 1 张
      insight: Number(playerStore.arts?.craftInsight?.[art]) || 0,
      insightNeed: Number(ARTS_TUNING.craftInsightEvery) || 20,
      current,
      progress,
      lockedNames,
      activeDiag: diag.activeRow,
      alternatives: diag.alternatives,
      /** 图鉴卡片（可做在前；「只看可做」时只剩可做卡） */
      cards,
      /** 某类材料缺多少（0 = 够） */
      missingFor: type => {
        const miss = (plan.missing || []).find(item => item.type === type)
        return miss ? Math.max(0, miss.need - miss.have) : 0
      }
    }
  }

  const artViewList = computed(() => ARTS.map(buildView))
</script>

<style scoped>
  /* 2026-11-19 零散 #7b：四艺已上移到导航第二行，页内这条只剩切面板的作用，藏掉。 */
  .art-tabs :deep(.n-tabs-nav) {
    display: none;
  }

  .arts-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
  }

  .art-stage {
    display: flex;
    justify-content: center;
    width: 100%;
  }

  /* 图鉴卡片：自适应列宽（n-grid 的响应式断点在这里没生效，用 CSS Grid 更稳） */
  .recipe-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 10px;
    margin-top: 8px;
  }

  .recipe-card {
    border: 1px solid var(--ui-line);
    border-radius: 8px;
    padding: 10px 12px;
    background: var(--ui-surface);
    height: 100%;
  }

  .recipe-card.on {
    border-color: var(--ui-jade);
  }

  .recipe-card.short {
    border-color: var(--ui-gold);
  }

  .recipe-card.pickable {
    cursor: pointer;
  }

  .recipe-card.pickable:hover {
    border-color: var(--ui-line-strong);
  }

  .recipe-card.locked {
    opacity: 0.72;
  }

  .arts-shortage {
    margin-top: 2px;
  }

  .recipe-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
  }

  .recipe-name {
    font-weight: 700;
    color: var(--ui-ink);
  }

  .recipe-line {
    font-size: 12px;
    color: var(--ui-ink-sub);
    line-height: 1.7;
  }

  .recipe-focus {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
  }
</style>
