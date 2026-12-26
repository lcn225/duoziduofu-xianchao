// 气运轮盘（诞生抽奖）的 store 侧（2026-11-24 施工）
//
// 真源：《模块二》§6.0.2 · 《产出登记表》R74。
// 纯函数层在 `plugins/lottery.js` / `plugins/offspringAchievements.js`，这里只做：
//   ① 出生瞬间把「成就 → 抽数 / 档位」锁进累计表；
//   ② 拉杆时把累计表抽掉并落账。
//
// ⚠ 2026-12-23（批次 21 第 4 节）：待抽从「一次出生一条队列 `queue`」改为
//   **按档累计 `pendingByTier`（`{ gray, white, green, blue, purple }`）** ——
//   人口层孙辈凡人按期望成批出生，不能再一胎一条段；`at`（出生时刻）随之取消。
//   老档的 `queue` 由 `migrateLotteryQueueToPendingByTier()` 读档时折算并删除。
// ⚠ 档位仍在出生瞬间锁定（不积攒、不延后抬档）：每胎 1 抽灰 + 每成就 +1 抽抬一档（紫封顶）。
// ⚠ 离线只累计不自动抽 —— 重放在影子 store 上跑，待抽表跟着写回，上线亮红点。

import {
  emptyPendingByTierOf,
  LOTTERY_TUNING,
  lotteryDrawCountOf,
  lotteryPendingByTierCountOf,
  lotteryPendingByTierSummaryOf,
  lotteryTierCountsOfDrawsOf,
  mergePendingByTierOf,
  normalizePendingByTierOf,
  pendingByTierOfLegacyQueue,
  rollLotteryPendingByTierOf
} from '../../plugins/lottery.js'
import { evaluateOffspringAchievementsOf } from '../../plugins/offspringAchievements.js'
import { offspringDisplayNameOf } from '../../plugins/innerCourt.js'

/** 最近诞生记录保留条数（只给面板看「为什么有抽数」，不参与判定） */
const LOTTERY_RECENT_LIMIT = 20

const emptyLotteryState = () => ({
  /** 待抽（按档累计）：`{ gray, white, green, blue, purple }` */
  pendingByTier: emptyPendingByTierOf(),
  /** 累计已抽次数（统计用） */
  pulled: 0,
  /** 最近诞生：`[{ name, displayName, at, achievements:[id], draws, folded?, count? }]`，最多 20 条 */
  recent: []
})

/** 当前待抽表：优先 `pendingByTier`；老档（迁移前 / 夹具）退回把 `queue` 折算 */
const pendingByTierOfLottery = lottery => {
  if (
    lottery &&
    typeof lottery.pendingByTier === 'object' &&
    lottery.pendingByTier &&
    !Array.isArray(lottery.pendingByTier)
  ) {
    return normalizePendingByTierOf(lottery.pendingByTier)
  }
  return pendingByTierOfLegacyQueue(lottery?.queue)
}

const ensureRecentOf = lottery => {
  if (!lottery || typeof lottery !== 'object') return null
  if (!Array.isArray(lottery.recent)) lottery.recent = []
  return lottery.recent
}

export const state = () => ({
  lottery: emptyLotteryState()
})

export const getters = {
  /** 待抽总次数（MainNav 红点 / 面板按钮都读它） */
  lotteryPendingCount() {
    return lotteryPendingByTierCountOf(pendingByTierOfLottery(this.lottery))
  },
  /** 按档位汇总的待抽次数 `{gray, white, green, blue, purple}`（UI 总览用） */
  lotteryQueueSummary() {
    return lotteryPendingByTierSummaryOf(pendingByTierOfLottery(this.lottery))
  }
}

export const actions = {
  /**
   * 把一次出生的抽数锁进按档累计表：第 1 抽灰、每多一抽抬一档、紫封顶。
   * `count` = 本次出生的总抽数（1 + 成就数），逐抽折算成五档增量后累加。
   */
  appendLotteryDrawsOf(count) {
    if (!this.lottery || typeof this.lottery !== 'object') this.lottery = emptyLotteryState()
    const n = Math.max(Math.floor(Number(count) || 0), 0)
    if (!n) return 0
    const current = pendingByTierOfLottery(this.lottery)
    this.lottery.pendingByTier = mergePendingByTierOf(current, lotteryTierCountsOfDrawsOf(n))
    // 老档混着 `queue` 走时清掉，避免同一笔被折算两次
    if (Object.prototype.hasOwnProperty.call(this.lottery, 'queue')) delete this.lottery.queue
    return n
  },

  /**
   * 出生挂点：判定子嗣成就 → 写入子嗣 → 把抽数锁进累计表。
   *
   * ⚠ **必须在 `off.list.push(child)` 之前调用**：
   *   · 判定的计数口径是「这次出生之前」（在线缓存 / 离线索引都不含这个孩子；
   *     人口层折叠出生的计数在 `offspring.population.counters`，由 `birthAchievementCountersOf` 合并）；
   *   · 调用顺序由 `deliverOffspring` / `deliverGrandchild` 保证，别挪到 push 之后。
   *
   * @returns {{ ids:string[], draws:number }} 本次达成的成就与新抽数
   */
  noteOffspringBirthAchievements(child, gameTime = 0) {
    if (!child) return { ids: [], draws: 0 }
    const counters = this.birthAchievementCountersOf?.()
    const ids = evaluateOffspringAchievementsOf(child, counters)
    if (ids.length) child.achievementIds = ids
    const draws = lotteryDrawCountOf(ids.length)
    this.appendLotteryDrawsOf(draws)
    // 面板「最近诞生」：让玩家看得见抽数是怎么来的（不参与判定）
    if (!this.lottery || typeof this.lottery !== 'object') this.lottery = emptyLotteryState()
    const recent = ensureRecentOf(this.lottery)
    recent.unshift({
      name: child.name || '',
      // 面板「最近诞生」展示名：统一走 offspringDisplayNameOf（2026-12-26 起不再附房号标签）
      displayName: offspringDisplayNameOf(child),
      at: Number(gameTime) || 0,
      achievements: ids,
      draws
    })
    if (recent.length > LOTTERY_RECENT_LIMIT) recent.length = LOTTERY_RECENT_LIMIT
    return { ids, draws }
  },

  /**
   * **人口层折叠出生**的轮盘入账（批次 21 第 4 节）：孙辈凡人不再有条目 / 姓名，
   * 一次结算（引擎一天或离线一块）里的所有折叠出生合并成一条「最近诞生」汇总行。
   *
   * @param {{ count?:number, ids?:string[], draws?:number, tiers?:object, at?:number }} entry
   *   `count` = 折叠出生人数；`ids` = 这批出生触发的成就 id（去重后展示）；`draws` = 总抽数；
   *   `tiers` = **逐胎分别折算后相加**的五档增量（调用方算好；漏传时按单胎 `draws` 折算兜底）
   */
  recordFoldedBirthsLotteryOf({ count = 0, ids = [], draws = 0, tiers = null, at = 0 } = {}) {
    const n = Math.max(Math.floor(Number(count) || 0), 0)
    if (!n) return 0
    if (!this.lottery || typeof this.lottery !== 'object') this.lottery = emptyLotteryState()
    const total = Math.max(Math.floor(Number(draws) || 0), 0)
    if (tiers && typeof tiers === 'object') {
      this.lottery.pendingByTier = mergePendingByTierOf(
        pendingByTierOfLottery(this.lottery),
        normalizePendingByTierOf(tiers)
      )
      if (Object.prototype.hasOwnProperty.call(this.lottery, 'queue')) delete this.lottery.queue
    } else {
      this.appendLotteryDrawsOf(total)
    }
    const recent = ensureRecentOf(this.lottery)
    recent.unshift({
      name: '',
      displayName: `孙辈凡人${n > 1 ? ` ×${n}` : ''}`,
      at: Number(at) || 0,
      achievements: [...new Set((ids || []).filter(Boolean))],
      draws: total,
      folded: true,
      count: n
    })
    if (recent.length > LOTTERY_RECENT_LIMIT) recent.length = LOTTERY_RECENT_LIMIT
    return total
  },

  /**
   * 读档迁移（幂等）：老档的 `lottery.queue`（`[{tier,count,at}]`）折算进 `pendingByTier` 并删除 `queue`。
   * 新档默认状态没有 `queue` 键 ⇒ 直接返回 false；老档即使队列为空也只迁一次。
   *
   * @returns 是否有改动（由 persistence.initializePlayer 决定强制落盘）
   */
  migrateLotteryQueueToPendingByTier() {
    const lottery = this.lottery
    if (!lottery || typeof lottery !== 'object') return false
    if (!Object.prototype.hasOwnProperty.call(lottery, 'queue')) return false
    const fromQueue = pendingByTierOfLegacyQueue(lottery.queue)
    const current =
      lottery.pendingByTier &&
      typeof lottery.pendingByTier === 'object' &&
      !Array.isArray(lottery.pendingByTier)
        ? normalizePendingByTierOf(lottery.pendingByTier)
        : emptyPendingByTierOf()
    lottery.pendingByTier = mergePendingByTierOf(current, fromQueue)
    delete lottery.queue
    return true
  },

  /**
   * 拉杆：把按档累计的待抽全部抽掉并落账。
   * 灰档直接加凡俗货币；白起档物品走 `gainItem`（灵材 / 消耗品按堆叠合并）。
   *
   * @param {function} rng 随机源（默认 `Math.random`；断言 / 模拟台可注入确定性序列）
   */
  pullLottery(rng = Math.random) {
    if (!this.lottery || typeof this.lottery !== 'object') this.lottery = emptyLotteryState()
    const pending = pendingByTierOfLottery(this.lottery)
    const total = lotteryPendingByTierCountOf(pending)
    if (total <= 0) return { ok: false, message: '暂无可抽次数' }

    // 白档一次性功法格（御兽诀）：只在还没学过时在场；抽中就 learnQiArt 并从奖池删除
    const slot = LOTTERY_TUNING.artSlot
    const artSlot =
      slot?.artId && !this.practice?.qiArts?.known?.[slot.artId] ? slot : null
    const { entries, draws } = rollLotteryPendingByTierOf(pending, rng, { artSlot })
    for (const entry of entries) {
      if (entry.kind === 'currency') {
        this.gainCurrency?.(entry.currency, entry.amount, { save: false })
      } else if (entry.kind === 'item' && entry.item) {
        this.gainItem?.(entry.item, { save: false })
      } else if (entry.kind === 'art' && entry.artId) {
        this.learnQiArt?.(entry.artId, { save: false })
      }
    }
    this.lottery.pendingByTier = emptyPendingByTierOf()
    if (Object.prototype.hasOwnProperty.call(this.lottery, 'queue')) delete this.lottery.queue
    this.lottery.pulled = (Number(this.lottery.pulled) || 0) + draws
    this.saveData?.()
    return {
      ok: true,
      entries,
      draws,
      // 「≤5 次逐条播 / >5 次跳过动画、按品阶降序汇总」（按档累计后逐条顺序 = 灰→紫）
      animated: draws <= 5
    }
  }
}
