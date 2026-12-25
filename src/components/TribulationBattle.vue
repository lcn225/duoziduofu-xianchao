<template>
  <!--
    渡劫轻量回放舞台 + 战报概要（批次 26 · 段 5）。
    - 不改造 Dungeon.vue；只把已算完的原始 frames 经 compactFramesOf 压成「合击摘要帧」播放；
    - 用 useRealmPlayback 默认 420ms/帧（30 回合最坏 61 帧 ≈ 25.6 秒 ≤ 60 秒）；
    - 硬口径：不可跳过（无跳过按钮、不调 playback.skip、无倍速按钮、禁 ESC/遮罩/叉中途退出）；
    - 播放期间 pauseClockForEvent('tribulation')；胜利自然播完即恢复；失败保留暂停 + stopClock 直至离页进 /endgame。
  -->
  <n-modal
    :show="show"
    preset="card"
    :title="texts.reportTitle"
    style="width: 1020px; max-width: calc(100vw - 32px)"
    :closable="false"
    :mask-closable="false"
    :close-on-esc="false"
    class="tribulation-battle-modal"
  >
    <div class="battle-body">
      <!-- Boss 血条 -->
      <section class="stage-card boss-card">
        <div class="boss-head">
          <div>
            <span class="boss-name">天劫</span>
            <n-text depth="3" style="font-size: 12px; margin-left: 10px">
              三式轮转：天 → 地 → 人 · 回合末随机劫雷 · 30 回合超时判负
            </n-text>
          </div>
          <n-text strong>第 {{ currentRound }} / {{ maxRounds }} 回合</n-text>
        </div>
        <n-progress
          type="line"
          :percentage="bossPct"
          :height="16"
          status="error"
          :show-indicator="false"
        />
        <div class="boss-meter-text">
          气血 {{ bossHpText }} / {{ bossMaxText }}（{{ bossPct.toFixed(1) }}%）
        </div>
        <div class="move-strip">
          <n-popover
            v-for="m in MOVE_PILLS"
            :key="m.key"
            trigger="manual"
            :show="activeMoveTip === m.key"
            placement="bottom"
          >
            <template #trigger>
              <span
                class="move-pill"
                :class="{ active: m.key === 'passive' ? passiveTriggered : m.key === 'bolt' ? !!currentBolt : currentMove === m.key }"
                @pointerenter="e => { if (e.pointerType === 'mouse') activeMoveTip = m.key }"
                @pointerleave="e => { if (e.pointerType === 'mouse' && activeMoveTip === m.key) activeMoveTip = null }"
                @click="activeMoveTip = activeMoveTip === m.key ? null : m.key"
              >
                {{ m.label }}
              </span>
            </template>
            <div class="move-tip">{{ MOVE_DESC[m.key] }}</div>
          </n-popover>
        </div>
      </section>

      <!-- 结束后战果卡：整块插在天劫与我方之间，突出成果、一目了然 -->
      <section v-if="finished" class="stage-card result-card">
        <div class="result-main">
          <span class="result-label">我方总伤</span>
          <span class="result-value">{{ formatAmount(report.totalDamageDealt) }}</span>
        </div>
        <div class="result-sub">
          {{ report.rounds }} 回合 · 【天劫】剩血 {{ formatAmount(report.bossRemainingHp) }} /
          {{ formatAmount(report.bossMaxHp) }}（剩 {{ bossRemainingPct.toFixed(1) }}%）
        </div>
        <n-alert :type="isVictory ? 'success' : 'error'" show-icon :bordered="false" style="margin-top: 10px">
          {{ isVictory ? texts.victoryBody : texts.defeatBody }}
        </n-alert>
        <n-descriptions :column="2" size="small" bordered label-placement="left" style="margin-top: 12px">
          <n-descriptions-item label="结果">
            <n-text :type="isVictory ? 'success' : 'error'" strong>
              {{ isVictory ? texts.victoryTitle : texts.defeatTitle }}
            </n-text>
          </n-descriptions-item>
          <n-descriptions-item label="总回合数">{{ report.rounds }} 回合</n-descriptions-item>
          <n-descriptions-item label="【天劫】剩血">
            {{ formatAmount(report.bossRemainingHp) }} / {{ formatAmount(report.bossMaxHp) }}
            <n-text depth="3" style="font-size: 12px">（剩 {{ bossRemainingPct.toFixed(1) }}%）</n-text>
          </n-descriptions-item>
          <n-descriptions-item :label="texts.permadeathLabel" :span="2">
            <span v-if="!report.deaths.length">无</span>
            <div v-else class="name-chips">
              <n-tag
                v-for="(d, i) in report.deaths"
                :key="`${d.refId}-${i}`"
                size="small"
                type="error"
                :bordered="false"
              >
                {{ d.name }}（亡于{{ d.killerName || '天劫' }}）
              </n-tag>
            </div>
          </n-descriptions-item>
          <n-descriptions-item label="补给消耗" :span="2">
            {{ spentText }}
          </n-descriptions-item>
        </n-descriptions>
      </section>

      <!-- 我方总血条 + 头像行 -->
      <section class="stage-card">
        <div class="ally-total-head">
          <span class="card-title">我方总气血</span>
          <n-text depth="3" style="font-size: 12px">
            存活 {{ aliveCount }} / {{ allyRows.length }} · {{ totalHpText }} / {{ totalMaxText }}
          </n-text>
        </div>
        <n-progress
          type="line"
          :percentage="allyTotalPct"
          :height="10"
          status="success"
          :show-indicator="false"
        />
        <div class="avatar-grid">
          <div
            v-for="unit in allyRows"
            :key="unit.uid"
            class="avatar-card"
            :class="{ down: unit.hp <= 0, hit: activeTargetUids.has(unit.uid) }"
          >
            <div class="avatar-row">
              <span class="avatar-circle" :class="`kind-${unit.kind}`">{{ unit.monogram }}</span>
              <div class="avatar-name-box">
                <div class="avatar-name">{{ unit.name }}</div>
                <div class="avatar-kind">{{ unit.roleLabel }}</div>
              </div>
            </div>
            <n-progress
              type="line"
              :percentage="unit.pct"
              :height="6"
              :show-indicator="false"
              :status="unit.hp <= 0 ? 'error' : unit.pct < 35 ? 'warning' : 'success'"
            />
            <div class="avatar-foot">
              <span>{{ Math.max(Math.round(unit.hp), 0) }} / {{ Math.round(unit.maxHp) }}</span>
              <span v-if="unit.hp <= 0" class="down-label">{{ unit.downLabel }}</span>
              <span v-else-if="activeStunUids.has(unit.uid)" class="stun-label">眩晕</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 当前帧文本 + 进度 + 最近战况 -->
      <section class="stage-card">
        <div class="frame-now">
          {{ playback.currentFrame.value?.text || defaultFrameText }}
        </div>
        <n-progress
          type="line"
          :percentage="playback.progressPct.value"
          :show-indicator="false"
          :processing="!finished"
        />
        <div class="log-list">
          <div v-for="(line, index) in battleLog" :key="`${line.round}-${index}`" class="log-line">
            <span class="log-round">R{{ line.round }}</span>{{ line.text }}
          </div>
        </div>
      </section>
    </div>

    <template #footer>
      <div class="battle-footer">
        <n-text v-if="!finished" depth="3" style="font-size: 12px">
          天劫之战不可中途退出、不可跳过（回放约 {{ estimatedSeconds }} 秒）
        </n-text>
        <div class="footer-right">
          <n-button v-if="finished && isVictory" type="primary" @click="leaveBattle">
            {{ texts.viewSummary }}
          </n-button>
          <n-button v-if="finished && !isVictory" type="primary" @click="leaveBattle">前往结局页</n-button>
        </div>
      </div>
    </template>
  </n-modal>
</template>

<script setup>
  import { computed, onUnmounted, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { usePlayerStore } from '../stores/player'
  import { useRealmPlayback } from '../composables/useRealmPlayback'
  import {
    BANNER_REST_TITLE,
    bannerRoleLabelsOf,
    compactFramesOf,
    TRIBULATION_TEXTS,
    TRIBULATION_TUNING
  } from '../plugins/tribulation'
  import { formatAmount } from '../plugins/currency'

  const props = defineProps({
    show: { type: Boolean, default: false },
    payload: { type: Object, default: null }
  })
  const emit = defineEmits(['close'])

  const playerStore = usePlayerStore()
  const router = useRouter()
  const texts = TRIBULATION_TEXTS
  const playback = useRealmPlayback()
  const finished = ref(false)
  const maxRounds = TRIBULATION_TUNING.maxRounds

  // 招式名一律加【】：四式 + 第五个被动【九霄诛逆】（惩罚逆天者的天劫被动）
  const MOVE_PILLS = [
    { key: 'sky', label: '【天式 · 雷云覆顶】' },
    { key: 'earth', label: '【地式 · 劫火灼身】' },
    { key: 'human', label: '【人式 · 心魔乱神】' },
    { key: 'bolt', label: '【回合末 · 劫雷劈落】' },
    { key: 'passive', label: '【九霄诛逆】' }
  ]
  const activeMoveTip = ref(null)
  const pctText = value => `${Math.round(Number(value) * 100)}%`
  const MOVE_DESC = computed(() => {
    const t = TRIBULATION_TUNING
    return {
      sky: `天 → 地 → 人轮转的第 1 式：对我方全体造成【天劫】攻击 × ${pctText(t.sky.mult)} 的伤害。`,
      earth: `轮转的第 2 式：集中打击战力最高的 1 名我方，造成【天劫】攻击 × ${pctText(t.earth.mult)} 的伤害。`,
      human: `轮转的第 3 式：随机打 ${t.human.count} 名我方，每人【天劫】攻击 × ${pctText(t.human.mult)}，并有 ${pctText(t.human.stunChance)} 概率眩晕 1 回合。`,
      bolt: `每回合末随机劈 1 名我方，造成【天劫】攻击 × ${pctText(t.bolt.mult)} 的伤害；与三式同回合结算。`,
      passive: `天劫被动：单体招式（地式 / 人式 / 回合末劫雷）只对渡劫者生效，造成 ${t.lordDamageMult} 倍伤害；天式（全体 AOE）不触发。`
    }
  })

  const report = computed(() => props.payload?.report || {})
  const isVictory = computed(() => report.value.outcome === 'victory')
  const bossMax = computed(() => Math.max(Number(report.value.bossMaxHp) || 0, 1))

  // 原始战斗帧 → 合击摘要帧（每回合最多 1 帧我方 + 1 帧 Boss，末帧 victory/defeat）
  const compact = computed(() => compactFramesOf(props.payload?.frames || []))
  const estimatedSeconds = computed(() => Math.max(Math.ceil((compact.value.length * 420) / 1000), 1))

  // ---------- 从摘要帧确定性重放血量（按 cursor 截断，rAF 掉帧跳步也不漂） ----------
  const roster = computed(() => {
    const snapshot = Array.isArray(props.payload?.partySnapshot) ? props.payload.partySnapshot : []
    // 阵容卡职位标签走三才幡阵十一岗（阵将 / 阵佐 / 天幡将…游击将 / 本命灵兽），按战力分岗、零数值
    const roleLabels = bannerRoleLabelsOf(snapshot)
    return snapshot.map(unit => {
      const maxHp = Math.max(Number(unit?.maxHp) || 0, 1)
      const kind = unit?.kind || 'offspring'
      const name = String(unit?.name || '未知')
      const uid = String(unit?.uid ?? '')
      return {
        uid,
        name,
        kind,
        maxHp,
        roleLabel: roleLabels[uid] || BANNER_REST_TITLE,
        monogram: name.slice(0, 1)
      }
    })
  })

  const computeStateAt = count => {
    const hpMap = {}
    const maxMap = {}
    for (const unit of roster.value) {
      hpMap[unit.uid] = unit.maxHp
      maxMap[unit.uid] = unit.maxHp
    }
    const total = Math.min(Math.max(Number(count) || 0, 0), compact.value.length)
    let bossHp = bossMax.value
    for (let i = 0; i < total; i += 1) {
      const frame = compact.value[i]
      if (!frame) continue
      if (frame.type === 'tribulationAllyStrike') {
        bossHp = Math.max(bossHp - (Number(frame.totalDamage) || 0), 0)
        for (const heal of frame.heals || []) {
          const uid = String(heal.target)
          const hp = Number(heal.hp)
          if (Number.isFinite(hp)) {
            hpMap[uid] = hp
            maxMap[uid] = Math.max(maxMap[uid] || 0, hp)
          }
        }
      } else if (frame.type === 'tribulationBossMove') {
        for (const hit of [...(frame.hits || []), ...(frame.bolt ? [frame.bolt] : [])]) {
          const uid = String(hit.target)
          const hp = Number(hit.hp)
          if (Number.isFinite(hp)) {
            hpMap[uid] = hp
            maxMap[uid] = Math.max(maxMap[uid] || 0, hp)
          }
        }
      }
    }
    return { hpMap, maxMap, bossHp }
  }

  const stateNow = computed(() => computeStateAt(playback.cursor.value))

  const bossHp = computed(() => (finished.value ? report.value.bossRemainingHp ?? stateNow.value.bossHp : stateNow.value.bossHp))
  const bossPct = computed(() => Math.min(Math.max((bossHp.value / bossMax.value) * 100, 0), 100))
  const bossHpText = computed(() => formatAmount(bossHp.value))
  const bossMaxText = computed(() => formatAmount(bossMax.value))
  const bossRemainingPct = computed(() => {
    const max = Number(report.value.bossMaxHp) || 0
    return max > 0 ? Math.min(Math.max(((Number(report.value.bossRemainingHp) || 0) / max) * 100, 0), 100) : 0
  })

  const currentFrame = computed(() => playback.currentFrame.value)
  const currentMove = computed(() => currentFrame.value?.move || null)
  const currentBolt = computed(() => currentFrame.value?.bolt || null)

  // 被动【九霄诛逆】触发：当前帧的单体招式（地 / 人 / 劫雷）打到渡劫者（uid 'player'）时点亮；天式不触发
  const passiveTriggered = computed(() => {
    const frame = currentFrame.value
    if (!frame) return false
    const hitLordByBolt = String(frame.bolt?.target ?? '') === 'player'
    const hitLordByMove =
      (frame.move === 'earth' || frame.move === 'human') &&
      (frame.hits || []).some(h => String(h.target) === 'player')
    return hitLordByMove || hitLordByBolt
  })

  const activeTargetUids = computed(() => {
    const set = new Set()
    const frame = currentFrame.value
    if (!frame) return set
    for (const h of frame.hits || []) set.add(String(h.target))
    if (frame.bolt) set.add(String(frame.bolt.target))
    for (const h of frame.heals || []) set.add(String(h.target))
    return set
  })

  const activeStunUids = computed(() => {
    const set = new Set()
    for (const h of currentFrame.value?.hits || []) {
      if (h.stun && !h.lethal) set.add(String(h.target))
    }
    return set
  })

  const deathRefIds = computed(() => new Set((report.value.deaths || []).map(d => String(d.refId))))
  const uidToRefId = computed(() => {
    const map = new Map()
    for (const unit of props.payload?.partySnapshot || []) {
      map.set(String(unit.uid), String(unit.refId ?? ''))
    }
    return map
  })

  const allyRows = computed(() =>
    roster.value.map(unit => {
      const maxHp = stateNow.value.maxMap[unit.uid] || unit.maxHp
      const rawHp = stateNow.value.hpMap[unit.uid]
      const hp = Math.min(Math.max(Number(rawHp ?? maxHp), 0), maxHp)
      const refId = uidToRefId.value.get(unit.uid)
      const permadead = unit.kind === 'offspring' && (deathRefIds.value.has(refId) || (finished.value && hp <= 0))
      return {
        ...unit,
        hp,
        maxHp,
        pct: maxHp > 0 ? Math.min((hp / maxHp) * 100, 100) : 0,
        downLabel: permadead ? '阵亡' : '倒地'
      }
    })
  )

  const allyTotalHp = computed(() => allyRows.value.reduce((sum, u) => sum + u.hp, 0))
  const allyTotalMax = computed(() => allyRows.value.reduce((sum, u) => sum + u.maxHp, 0))
  const allyTotalPct = computed(() => (allyTotalMax.value > 0 ? (allyTotalHp.value / allyTotalMax.value) * 100 : 0))
  const aliveCount = computed(() => allyRows.value.filter(u => u.hp > 0).length)
  const totalHpText = computed(() => formatAmount(allyTotalHp.value))
  const totalMaxText = computed(() => formatAmount(allyTotalMax.value))

  const currentRound = computed(() => {
    const r = currentFrame.value?.round
    if (r) return r
    return Math.min(Math.max(Number(report.value.rounds) || 1, 1), maxRounds)
  })

  const defaultFrameText = computed(() =>
    finished.value
      ? isVictory.value
        ? texts.victoryBody
        : texts.defeatBody
      : '劫云低垂，三才幡阵已成——天劫将临。'
  )

  const battleLog = computed(() => {
    const end = Math.min(playback.cursor.value, compact.value.length)
    return compact.value
      .slice(0, end)
      .filter(f => f?.text)
      .slice(-8)
      .reverse()
  })

  const spentText = computed(() => {
    const spent = Array.isArray(props.payload?.spent) ? props.payload.spent : []
    if (!spent.length) return '无消耗'
    return spent.map(e => `${e.name || e.kind} ×${e.count}`).join('、')
  })

  // ---------- 时钟暂停与生命周期 ----------
  const holdDefeatClock = () => {
    // 败者终局锁单独处理：保留 'tribulation' 事件暂停 + 停掉计时器，双保险绝不走 tick。
    // 后续读档 / 导入 / 重开走 initializePlayer 的 clearEventPauses() 统一清持有者。
    playerStore.stopClock()
  }

  const handlePlaybackDone = () => {
    finished.value = true
    if (report.value.outcome === 'victory') {
      playerStore.resumeClockFromEvent('tribulation')
    } else {
      holdDefeatClock()
    }
  }

  const startPlayback = () => {
    finished.value = false
    playerStore.pauseClockForEvent('tribulation')
    playback.load(compact.value, handlePlaybackDone)
  }

  watch(
    () => [props.show, props.payload],
    ([visible]) => {
      if (!visible) return
      startPlayback()
    },
    { immediate: true }
  )

  const leaveBattle = () => {
    if (!finished.value) return
    try {
      if (isVictory.value) {
        // 段 6 方案 A：胜者也进完整结局页（顶「元婴」继续仙途，可随时「回主界面」）
        playerStore.resumeClockFromEvent('tribulation')
      } else {
        holdDefeatClock()
      }
      // 导航完成后再清空 payload，避免结局页挂载期间 props.payload 提前变 null
      router.replace('/endgame').catch(error => console.error('[tribulation] 结局页跳转失败', error))
        .finally(() => emit('close'))
    } catch (error) {
      console.error('[tribulation] 离场异常', error)
      emit('close')
    }
  }

  onUnmounted(() => {
    playback.stop()
    if (report.value.outcome !== 'defeat') {
      playerStore.resumeClockFromEvent('tribulation')
    } else {
      holdDefeatClock()
    }
  })
</script>

<style scoped>
  .battle-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .stage-card {
    padding: 12px 14px;
    border: 1px solid var(--ui-line);
    border-radius: 8px;
    background: var(--ui-surface);
  }

  .boss-head,
  .ally-total-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }

  .boss-name {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--ui-gold);
  }

  .boss-meter-text {
    margin-top: 4px;
    font-size: 12px;
    color: var(--ui-ink-sub);
    text-align: right;
  }

  .move-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }

  .move-pill {
    padding: 3px 10px;
    border-radius: 999px;
    border: 1px solid var(--ui-line);
    font-size: 12px;
    color: var(--ui-ink-sub);
    cursor: help;
    user-select: none;
  }

  .move-pill.active {
    border-color: var(--ui-gold);
    color: var(--ui-gold);
    background: color-mix(in srgb, var(--ui-gold) 12%, transparent);
    font-weight: 600;
  }

  .move-tip {
    max-width: 280px;
    font-size: 12px;
    line-height: 1.7;
    color: var(--ui-ink);
  }

  .result-card {
    border-color: var(--ui-gold);
    background: color-mix(in srgb, var(--ui-gold) 8%, var(--ui-surface));
  }

  .result-main {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .result-label {
    font-size: 14px;
    font-weight: 700;
    color: var(--ui-gold);
  }

  .result-value {
    font-size: 26px;
    font-weight: 800;
    line-height: 1.2;
    letter-spacing: 0.02em;
    color: var(--ui-gold);
  }

  .result-sub {
    margin-top: 4px;
    font-size: 12px;
    color: var(--ui-ink-sub);
    text-align: right;
  }

  .card-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .avatar-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
    margin-top: 10px;
  }

  .avatar-card {
    padding: 8px;
    border-radius: 6px;
    border: 1px solid var(--ui-line);
    transition: border-color 0.15s ease;
  }

  .avatar-card.hit {
    border-color: var(--ui-gold);
  }

  .avatar-card.down {
    opacity: 0.62;
  }

  .avatar-row {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
    min-width: 0;
  }

  .avatar-circle {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--ui-ink);
    background: color-mix(in srgb, var(--ui-jade) 20%, transparent);
  }

  .avatar-circle.kind-gang {
    background: color-mix(in srgb, var(--ui-gold) 24%, transparent);
    color: var(--ui-gold);
  }

  .avatar-circle.kind-pet {
    background: color-mix(in srgb, var(--ui-jade) 28%, transparent);
  }

  .avatar-name-box {
    min-width: 0;
  }

  .avatar-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .avatar-kind {
    font-size: 11px;
    color: var(--ui-ink-sub);
  }

  .avatar-foot {
    display: flex;
    justify-content: space-between;
    gap: 4px;
    margin-top: 4px;
    font-size: 11px;
    color: var(--ui-ink-sub);
  }

  .down-label {
    color: var(--ui-error, #d03050);
  }

  .stun-label {
    color: var(--ui-gold);
  }

  .frame-now {
    min-height: 24px;
    margin-bottom: 8px;
    font-size: 14px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .log-list {
    margin-top: 10px;
    max-height: 132px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .log-line {
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-ink-sub);
  }

  .log-round {
    display: inline-block;
    width: 30px;
    color: var(--ui-gold);
    font-weight: 600;
  }

  .name-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }

  .battle-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }

  .footer-right {
    display: flex;
    justify-content: flex-end;
    margin-left: auto;
  }

  @media (max-width: 960px) {
    .avatar-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
</style>
