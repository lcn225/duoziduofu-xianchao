// 【渡劫终局】存档层 / 事务层（批次 26 · 段 3，2026-12-25）
//
// 口径真源：《渡劫终局-设计定稿备忘录-2026-12-25》§一~§六；施工计划 §四 段 3。
// 纯函数在 `plugins/tribulation.js`（资格 / 阵容 / 补给 / Boss / 一场战斗 / 结局状态归一）；
// 本模块只做「读存档状态 → 调纯函数 → 一次性落账 → 落盘」：
//   · state：`endgame`（`emptyEndgameStateOf()` 的默认形状；老档缺字段由 `deepMerge` 补齐）
//   · getters：渡劫资格 / 败者终局锁 / 境界展示名 / 默认阵容 / 补给预览
//   · actions：`normalizeEndgameOnLoad`（读档归一）、`startTribulation`（一场渡劫的同一事务）、
//     `markTribulationPromptSeen`（首次资格文案已弹）、`syncTribulationPrompt` / `closeTribulationNotice`（段 4 弹窗）
//
// 纪律：
//   · 模块内不 import `usePlayerStore`（循环依赖），跨模块走 `this.xxx`；
//   · 不接 UI / 路由（段 4~6）；`startTribulation` 的结果只落 `endgame`（帧与过程不落盘）；
//   · **先纯计算（`planTribulationBattleOf`）再一次性写 state + `saveData({ force: true })`**：
//     中途抛错 = 什么都不落，不会出现「扣了库存没写结局」的半截档。
import {
  bestSuppliesOf,
  defaultPartyOf,
  emptyEndgameStateOf,
  isTribulationEligibleOf,
  normalizeEndgameStateOf,
  normalizePartyOf,
  planTribulationBattleOf
} from '../../plugins/tribulation.js'
import {
  adultCandidatesOf,
  buildOffspringUnit,
  buildPlayerUnit,
  buildPetUnit,
  combatPowerOf,
  healPillThresholdOf
} from '../../plugins/secretRealm.js'
import { takeUnits } from '../../plugins/stacks.js'
import { getRealmName } from '../../plugins/realm.js'

export const state = () => ({
  /**
   * 渡劫终局状态（落盘）：
   * `{ result: null|'victory'|'defeat', promptSeen, endedAtGameSeconds, endedAtRealMs,
   *    party: { offspringIds, petId }, partySnapshot, deaths, report }`
   */
  endgame: emptyEndgameStateOf(),
  /**
   * 首次资格弹窗当前是否打开（段 4，纯会话 UI 态）。
   * ⚠ 不放进 `this.endgame`：`normalizeEndgameOnLoad` 用整对象 JSON 比对，多出的键会被当脏值洗掉；
   * 也不落盘 —— 刷新后 `promptSeen` 已防重、`clearEventPauses()` 清掉旧暂停，不会留「弹窗没了时钟还停着」。
   */
  tribulationNoticeVisible: false
})

export const getters = {
  /** 渡劫资格：内功 30 级（金丹十层）且修为满条；外功不参与；派生、不落 state */
  tribulationEligible() {
    return isTribulationEligibleOf(this)
  },
  /** 败者终局锁：`result === 'defeat'`（读档直入结局页 / 不启钟 / 路由只放行 `/endgame`） */
  endgameLocked() {
    return this.endgame?.result === 'defeat'
  },
  /**
   * 境界展示名（拍板 5a）：胜后只显示「元婴」，**不写「已渡劫」**；其余走现有境界表。
   * 只影响展示，不动 `level` / 突破 / 上限 / 时间倍率。
   */
  realmDisplayName() {
    if (this.endgame?.result === 'victory') return '元婴'
    return getRealmName(this.level).name
  },
  /** 整备弹窗默认阵容（只读派生）：子嗣按战力降序前 13 + 本命同源灵兽 1 只 */
  tribulationPartyDefaults() {
    return defaultPartyOf({
      offspringList: this.offspring?.list || [],
      nowSeconds: this.clockGameTime,
      fateSeries: this.playerFateSeries,
      pets: this.petCandidates
    })
  },
  /** 补给预览（只读）：最强挑选口径，不扣库存、不受秘境 `consumableSetup` 影响 */
  tribulationSupplyPreview() {
    return bestSuppliesOf(this.items || [])
  }
}

const partySnapshotEntryOf = (unit, kind) => ({
  uid: String(unit?.uid ?? ''),
  refId: String(unit?.refId ?? ''),
  name: String(unit?.name ?? ''),
  kind,
  power: Math.round(Math.max(Number(combatPowerOf(unit)) || 0, 0)),
  // 段 5 回放舞台 / 段 6 阵容回看用血条上限（只读快照字段，normalizeEndgameStateOf 按对象展开保留）
  maxHp: Math.round(Math.max(Number(unit?.stats?.maxHealth) || Number(unit?.currentHealth) || 0, 0))
})

export const actions = {
  /**
   * 读档归一化（老档没有 `endgame` 时 `deepMerge` 已保留默认形状，无需迁移版本）：
   * 收敛脏结构 / 未知 result / 非法名单。幂等；返回是否有改动（由 `initializePlayer` 统一落盘）。
   */
  normalizeEndgameOnLoad() {
    const current = this.endgame
    const next = normalizeEndgameStateOf(current)
    let changed = false
    try {
      changed = JSON.stringify(current) !== JSON.stringify(next)
    } catch {
      changed = true
    }
    if (changed) this.endgame = next
    return changed
  },

  /**
   * 渡劫（整备完成 → **同一事务**）：校验 → 建队 → 挑补给 → 打 → 扣库存 → 记阵亡 → 写 `endgame` → `saveData({ force: true })`。
   *
   * @param {{ offspringIds?: string[], petId?: string | null, rng?: () => number, nowRealMs?: number }} [config]
   *   `offspringIds` / `petId` 缺省 = 默认阵容（`tribulationPartyDefaults`）；给了则按 `normalizePartyOf` 收敛
   *   （去重 / 剔非法 / 裁 13 / 可少选；灵兽必须是当前拥有的）。
   * @returns {Promise<{ ok: true, result: 'victory'|'defeat', frames: object[], report: object, spent: object[] }
   *   | { ok: false, reason: string }>}
   *   `frames` 只回给调用方（段 5 回放用），**不进 state / 不落盘**。
   */
  async startTribulation({ offspringIds, petId, rng = Math.random, nowRealMs } = {}) {
    // ---- ① 校验 ----
    if (this.endgame?.result) return { ok: false, reason: '已终局' }
    if (!this.tribulationEligible) return { ok: false, reason: '未满足渡劫资格' }

    const nowSeconds = Number(this.clockGameTime) || 0
    const list = this.offspring?.list || []
    const candidates = adultCandidatesOf(list, nowSeconds)
    const pets = this.petCandidates || []
    const defaults = defaultPartyOf({
      offspringList: list,
      nowSeconds,
      fateSeries: this.playerFateSeries,
      pets
    })
    const party = normalizePartyOf(
      {
        offspringIds: offspringIds === undefined ? defaults.offspringIds : offspringIds,
        petId: petId === undefined ? defaults.petId : petId
      },
      candidates,
      pets.map(p => String(p.id))
    )

    // ---- ② 建队（纯构建，不写 state）----
    const playerSnapshot = this.buildPlayerSnapshot()
    const childMap = new Map(list.map(c => [String(c.id), c]))
    const offspringUnits = []
    for (const id of party.offspringIds) {
      const child = childMap.get(String(id))
      const unit = child ? buildOffspringUnit(child, { nowSeconds }) : null
      if (unit) offspringUnits.push(unit)
    }
    const pet = party.petId ? pets.find(p => String(p.id) === String(party.petId)) : null
    const petUnit = pet ? buildPetUnit(pet) : null

    // ---- ③ 挑补给 + 桂冈回血丹词条（与秘境 / 飞鹰阁同一套通道）----
    const consumables = bestSuppliesOf(this.items || [])
    const healOptions = {
      thresholdPct: healPillThresholdOf(this.gangTraitBonusOf?.('u_heal_pill_threshold')),
      ratioBonus: this.gangTraitBonusOf?.('u_heal_pill_ratio') ?? 0
    }

    // ---- ④ 打（纯计算；不改入参、不改 state）----
    const battle = planTribulationBattleOf({
      playerSnapshot,
      offspringUnits,
      petUnit,
      consumables,
      healOptions,
      rng
    })
    const result = battle.outcome === 'victory' ? 'victory' : 'defeat'

    const partySnapshot = [
      partySnapshotEntryOf(buildPlayerUnit(playerSnapshot), 'gang'),
      ...offspringUnits.map(unit => partySnapshotEntryOf(unit, 'offspring')),
      ...(petUnit ? [partySnapshotEntryOf(petUnit, 'pet')] : [])
    ]

    // ---- ⑤ 以下一次性落账（同一事务）----
    // 补给实扣：背包直扣（不写秘境 `run.consumedTotal`，渡劫是独立一趟）
    if (battle.spent?.length) {
      this.items = takeUnits(
        this.items || [],
        battle.spent.map(entry => ({ id: entry.itemId, units: Number(entry.count) || 0 }))
      )
    }
    // 阵亡：沿用秘境全套（标记 fallen / 英烈祠来源标「渡劫」/ 讣告 / 修为返还 / 统计）
    const deaths = (battle.report?.deaths || []).map(d => ({
      refId: String(d?.refId ?? ''),
      name: String(d?.name ?? ''),
      killerName: d?.killerName != null ? String(d.killerName) : null
    }))
    if (deaths.length) this.recordSecretRealmDeaths(deaths, 0, { source: 'tribulation' })

    // 写结局（result 与上面的扣库存 / 阵亡同一次落盘）
    this.endgame = {
      result,
      promptSeen: true,
      endedAtGameSeconds: nowSeconds,
      endedAtRealMs: Number.isFinite(Number(nowRealMs)) ? Math.max(Number(nowRealMs), 0) : Date.now(),
      party,
      partySnapshot,
      deaths,
      report: battle.report
    }
    // 成就检查（2026-12-26 #55）：胜则「渡劫成功」与结局一并落同一次盘；不另弹横幅（结局页已展示）
    this.checkAchievementsNow?.({ save: false, notify: false })
    // 当场落盘：不能等 15 秒节流窗口（刷新一次会回到「未渡劫」）
    await this.saveData({ force: true })
    return { ok: true, result, frames: battle.frames, report: battle.report, spent: battle.spent }
  },

  /**
   * 首次资格文案弹窗已弹过（段 4 触发）：置 `promptSeen` 并当场落盘防重。
   * @returns {Promise<boolean>} 是否写入（已弹过 = no-op false）
   */
  async markTribulationPromptSeen() {
    if (!this.endgame || typeof this.endgame !== 'object') this.endgame = emptyEndgameStateOf()
    if (this.endgame.promptSeen) return false
    this.endgame.promptSeen = true
    await this.saveData({ force: true })
    return true
  },

  /**
   * 首次资格弹窗看门狗（段 4，照丹论 `syncDanLunNotice`）：
   * `clock.syncClockRealm()` 每 tick 调一次 + `initializePlayer` 读档完成后调一次。
   *
   * 触发条件：读档完成 ∧ 资格满足（内功 30 级且修为满条）∧ `!promptSeen` ∧ 未终局 ∧ 非败者锁
   * ∧ 无未确认离线报告 ∧ 丹论弹窗未开。老档满足资格时 `promptSeen` 默认 false，自然补弹一次。
   * 命中：打开弹窗 → 暂停时钟（`'tribulationPrompt'`）→ `promptSeen = true` 并 `force` 落盘防重。
   * 已打开时再调：只补持有事件暂停（防暂停被意外清掉），不重写 `promptSeen`。
   *
   * @returns {boolean} 本次是否新打开弹窗
   */
  syncTribulationPrompt() {
    if (!this.sessionHydrated) return false
    if (this.endgameLocked || this.endgame?.result) return false
    if (this.tribulationNoticeVisible) {
      this.pauseClockForEvent('tribulationPrompt')
      return false
    }
    if (!this.tribulationEligible || this.endgame?.promptSeen) return false
    if (this.offlineReport || this.danLunNoticeVisible) return false
    if (!this.endgame || typeof this.endgame !== 'object') this.endgame = emptyEndgameStateOf()
    this.tribulationNoticeVisible = true
    this.pauseClockForEvent('tribulationPrompt')
    this.markTribulationPromptSeen()
    return true
  },

  /** 关闭首次资格弹窗（唯一出口「前往主界面」）：恢复 `'tribulationPrompt'` 事件暂停并关窗 */
  closeTribulationNotice() {
    const wasOpen = !!this.tribulationNoticeVisible
    this.tribulationNoticeVisible = false
    this.resumeClockFromEvent('tribulationPrompt')
    return wasOpen
  }
}
