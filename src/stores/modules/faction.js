// 飞鹰门（贡献点 / 周任务 / 秘库）—— 模块五 §13 的落地。
//
// ⚠ 本批只做「贡献点 + 周任务 + 秘库货架」，**官位 / 内政 / 俸禄不做**（留给 B8 剩余）。
//   所以这里没有职位、没有月俸、没有升迁判定。
//
// 口径（真源《模块五》§13.1 / §13.2.1 / §13.3.3）：
//   · 普通任务 3 个/游戏周（交物品 / 杀怪 / 驻扎 各 1），困难 3 个/游戏月（4 抽 3）
//   · 同时最多接 3 个；奖励固定 30 / 100；放弃无惩罚
//   · 交物品即时完成；杀怪扣 1 游戏天；驻扎 3~10 游戏天，子嗣必须满足练气二层
//   · 子嗣「家族工作 / 历练 / 秘境出战 / 任务」四选一 —— 接任务时占 `factionTaskId`
//
// 时间：刷新与结算都挂在 clock 的 **day 钩子**（与内宅、封地同一处 00:00 边界），
// 离线重放走 `settleOfflineMidnightsBetween`，也是同一条路。
import { PLAYER_FATES, QI_ART_MAP, QI_ARTS, SPIRIT_LAND_MAP } from '../../plugins/cultivationData.js'
import { ART_ENTRY_MANUALS, STARTER_ARTS } from '../../plugins/arts.js'
import {
  ITEM_POOL,
  createItemInstance,
  itemById,
  rollItemQuality,
  surfaceNameOf
} from '../../plugins/items.js'
import { bestHarmonyOf, itemTagsOf } from '../../plugins/tagHarmony.js'
import {
  FACTION_MAX_REAL_STEP_SECONDS,
  FACTION_SECONDS_PER_DAY,
  FACTION_TUNING,
  STORY_QUESTS,
  STORY_QUEST_MAP,
  brokerDrawOf,
  brokerPriceOf,
  brokerTagsOf,
  collectRequirementOf,
  goodsTiersOf,
  hasGarrisonReadyChildOf,
  isTaskExpired,
  keyOfTask,
  manualRefreshCostOf,
  monthIndexOf,
  rollBrokerPool,
  rollTasksOf,
  rollVaultArts,
  rollVaultGoods,
  storyLevelOkOf,
  taskDueAtOf,
  vaultArtPoolOf,
  vaultPriceWithBonusOf,
  weekIndexOf
} from '../../plugins/faction.js'
import { isAliveOffspringOf } from '../../plugins/innerCourt.js'
import { emitNotice } from '../../plugins/notice.js'
import { getRealmName, isAscendedLevelOf } from '../../plugins/realm.js'
import { takeUnits, unitsOf } from '../../plugins/stacks.js'
import {
  shouldNotifyVaultRestockOf,
  shouldSendDeliveryRavenLetterOf
} from '../../plugins/ravenPost.js'
import {
  buildEnemy,
  buildOffspringUnit,
  buildPetUnit,
  buildPlayerUnit,
  combatPowerOf,
  consumeHealPillsOf,
  healPillThresholdOf,
  normalizeConsumableStockOf,
  simulateBattle
} from '../../plugins/secretRealm.js'

const LOG_LIMIT = 20

/** 存档默认形状（老档没有这个字段时用它补齐） */
export const defaultFactionState = () => ({
  /** 当前持有 —— 飞鹰阁唯一货币 */
  contribution: 0,
  /** 累计获得 —— 升职只看这个（不扣持有、不扣提现），阈值见 `plugins/salary.js` 的 SALARY_RANKS */
  contributionTotal: 0,
  /**
   * **可提现额度**（2026-11-06 B8-b）：单位**二阶灵石**，累积、无上限、无手续费。
   * 来源 = 每期俸禄的 10%；`withdrawSalary` 手动提现成 `currency.spiritual`（×100 一阶）。
   * **不进货币三字段、不参与物价、不参与升职门槛** —— 提现那一刻才进钱袋。
   */
  withdrawable: 0,
  /**
   * 飞鹰门自己的**现实秒累计**（不是游戏秒）。
   * ⚠ 锚点 96 现实秒/游戏天 = 练气期 1:1；筑基后 24× 世界里这里**不加速**，
   *   否则一游戏月 = 2 现实分钟、贡献点白送。详见 `plugins/faction.js` 顶部口径。
   */
  realSeconds: 0,
  /** 上一次累计现实秒的墙钟（ms）；读档后第一拍用它算离线经过的时间 */
  lastRealMs: 0,
  /** 上次刷新到的周 / 月序号（-1 = 还没刷过，第一次结算补刷） */
  weekKey: -1,
  monthKey: -1,
  /** 任务池：open 在货架上、accepted 在跑、done / failed / abandoned 是历史 */
  tasks: [],
  /**
   * 剧情任务线进度（P56-b；2026-12-25 批次 22-B 改造）：
   *   · `done` = 已打赢剧情 BOSS 并解锁灵地的步（胜利结算时写入）；
   *   · `sent` = 已由迅风鸦送来「飞鹰门传讯」的步（仅已建鸦巢舍时才会写，见 ravenPost）；
   *   · `pending` = 玩家**已接下、尚未打赢**的那一步（一次只能接一个；胜利自动清空，
   *     失败保留可重试，可主动放弃）。秘境页凭它进入「剧情整备」。
   * 灵地解锁**直接写** `practice.spiritLand.unlocked`，不另存一份 ——
   * 两份清单迟早对不上。这里只记展示与去重。
   */
  story: { done: [], sent: [], pending: null },
  /** 自增 id，保证跨周期不撞号 */
  seq: 1,
  /**
   * 「飞鹰门解锁」弹窗是否已弹过（2026-11-22 S2 · 引导触点 3）。
   * 归「模块解锁」第 3 档：解锁瞬间弹一次、不暂停时钟、可关。
   * 老档在读档归一化里按 `factionUnlocked` 静默置 true，**不补弹**。
   */
  unlockNoticeShown: false,
  log: [],
  /**
   * **飞鹰阁**货架（2026-11-06 B8-b，《模块五》§13.3.2）。
   *   · 功法栏 2 个库位：心法整本，全随机、排除已学、不保底（2026-12-02 从 3 减）
   *   · 物资栏 6 个库位：灵器 / 灵兽 / 灵植，按境界段随机（灵材 2026-12-02 删除）
   *   · **只限库位、不限购** —— 买掉一位就空，等下月刷新
   *   · 手动刷新：50 / 100 / 200 / 400，**每月重置**
   *
   * ⚠ 字段名 `vault` 保留不改（老档迁移成本低），语义 = 飞鹰阁。
   */
  vault: {
    monthKey: -1,
    seq: 1,
    manualRefreshUsed: 0,
    arts: [],
    goods: [],
    /**
     * 入门心得**周限购**（#4 批次 2）：周键 + 本周已买本数。
     * ⚠ 飞鹰阁货架是**月刷**，撑不起「每周 1 本」⇒ 单独一道周计数器，
     *   月刷 / 手动刷新都**不许**清它（清了下周就能反复买）。
     */
    manualWeekKey: -1,
    manualBought: 0,
    /** 老九订货：{ tags, chosenTag, orderedAt, readyAt, pool, prepay } */
    broker: null,
    /**
     * **老九已到货、待玩家收取**（2026-11-10）：`{ item, price, gap, arrivedAt }`。
     * 到货**不进背包**，先摆在飞鹰阁「老九带货」区让玩家看得见 —— 否则玩家感知不到买没买到。
     * ⚠ **不在 `rollVaultShelf` 的覆盖范围里**，月刷 / 手动刷新都碰不到它。
     * 未收取时不能下新单（`orderBroker` 拦）。
     */
    delivery: null
  }
})

export const state = () => ({
  faction: defaultFactionState()
})

export const getters = {
  /** 内政入口解锁：练气三层 + 乡侯府 Lv.1（《模块解锁方针》§五 · 2026-11-22 S1 从六层降） */
  factionUnlocked() {
    const level = Number(this.level) || 1
    const manor = Number(this.estate?.buildings?.manor) || 0
    return level >= FACTION_TUNING.unlock.innerLevel && manor >= FACTION_TUNING.unlock.buildingLevel
  },
  /** 秘库解锁：练气四层（2026-11-22 S1 从八层降，不再随内政） */
  vaultUnlocked() {
    return (Number(this.level) || 1) >= FACTION_TUNING.vaultUnlockInnerLevel
  },
  /** 未解锁时的 Checklist（导航悬停 / 页面占位共用，最多 3 条） */
  factionChecklist() {
    const level = Number(this.level) || 1
    const manor = Number(this.estate?.buildings?.manor) || 0
    const rows = [
      {
        label: `突破${getRealmName(FACTION_TUNING.unlock.innerLevel).name}`,
        done: level >= FACTION_TUNING.unlock.innerLevel,
        current: `当前内功 ${this.realmDisplayName || getRealmName(level).name}`
      },
      {
        label: `建造乡侯府并升到 Lv.${FACTION_TUNING.unlock.buildingLevel}`,
        done: manor >= FACTION_TUNING.unlock.buildingLevel,
        current: manor > 0 ? `当前 Lv.${manor}` : '未建造'
      }
    ]
    return rows
  },
  /**
   * 剧情任务线视图（灵地解锁的唯一入口，P56-b；2026-12-25 批次 22-B 状态机）。
   *
   * **不再看贡献点**（门槛已删）：每步按 `status` 给「挡在哪儿」——
   *   · `'done'`     已打赢剧情 BOSS，灵地已到手；
   *   · `'fighting'` 该步的剧情战正在秘境引擎里跑（`secretRealm.run.storyQuestId`）；
   *   · `'accepted'` 已接取、尚未开打（`faction.story.pending === q.id`）；
   *   · `'ready'`    境界已到、尚未接取；
   *   · `'locked'`   境界没到（`levelGap` = 还差几层）。
   * `canStart` = 可接取/可开打（未完成、境界够、且不是这步自己在打）。
   * ⚠ 是否弹传讯鸦书不在这里判断 —— 见 `plugins/ravenPost.js` / `stores/modules/raven.js`。
   */
  storyQuestView() {
    const done = new Set(this.faction?.story?.done || [])
    const pending = this.faction?.story?.pending || null
    const level = Number(this.level) || 1
    const run = this.secretRealm?.run
    const inBattleId =
      run && (run.status === 'fighting' || run.status === 'buff') && run.storyQuestId
        ? run.storyQuestId
        : null
    return STORY_QUESTS.map(q => {
      const isDone = done.has(q.id)
      const hasLevel = storyLevelOkOf(q, level)
      const inBattle = !isDone && inBattleId === q.id
      const accepted = !isDone && !inBattle && pending === q.id && hasLevel
      const status = isDone
        ? 'done'
        : inBattle
          ? 'fighting'
          : accepted
            ? 'accepted'
            : hasLevel
              ? 'ready'
              : 'locked'
      return {
        ...q,
        done: isDone,
        hasLevel,
        inBattle,
        accepted,
        canStart: !isDone && hasLevel && !inBattle,
        status,
        /** 差多少层境界，给 UI 直接用 */
        levelGap: Math.max(0, q.minInnerLevel - level)
      }
    })
  },
  /** 当前接取的剧情任务 id（已打完 / 脏值一律视为没有） */
  pendingStoryQuestId() {
    const id = this.faction?.story?.pending
    if (!id || !STORY_QUEST_MAP[id]) return null
    if ((this.faction?.story?.done || []).includes(id)) return null
    return id
  },
  factionOpenTasks() {
    return (this.faction?.tasks || []).filter(t => t.status === 'open')
  },
  factionActiveTasks() {
    return (this.faction?.tasks || []).filter(t => t.status === 'accepted')
  },
  factionAcceptedCount() {
    return this.factionActiveTasks.length
  },
  /** 飞鹰门自己的现实秒累计（任务时长 / 刷新都用它，与游戏时钟无关） */
  factionRealSeconds() {
    return Number(this.faction?.realSeconds) || 0
  },
  /**
   * **带小数的实时读数**：存档里的 `realSeconds` 只在日结钩子（96 / 4 现实秒一次）
   * 才推进，直接拿它当倒计时会一跳一跳。这里把「上次结算到现在」的墙钟差补上，
   * 供 UI 每秒重算一次。
   */
  factionLiveRealSeconds() {
    const base = Number(this.faction?.realSeconds) || 0
    const last = Number(this.faction?.lastRealMs) || 0
    if (!last) return base
    return base + Math.max((Date.now() - last) / 1000, 0)
  },
  /** 飞鹰阁·功法栏（3 个库位） */
  vaultArtsView() {
    const v = this.faction?.vault
    const bonus = this.gangTraitBonusOf?.('u_shop_faction') || 0
    return (v?.arts || []).map(entry => ({
      ...entry,
      // M4 第 9 批（R102）：`price` 为折后价（与购买扣点同口径），`listPrice` 保留货架原价
      price: vaultPriceWithBonusOf(entry.price, bonus),
      listPrice: entry.price,
      art: QI_ART_MAP[entry.artId] || null,
      learned: !!this.practice?.qiArts?.known?.[entry.artId]
    }))
  },
  /** 飞鹰阁·物资栏（6 个库位，含本命契合度给玩家看） */
  vaultGoodsView() {
    const v = this.faction?.vault
    const masters = PLAYER_FATES.map(fate => fate.id)
    const bonus = this.gangTraitBonusOf?.('u_shop_faction') || 0
    return (v?.goods || []).map(entry => {
      const base = itemById(entry.baseId)
      return {
        ...entry,
        // M4 第 9 批（R102）：`price` 为折后价（与购买扣点同口径），`listPrice` 保留货架原价
        price: vaultPriceWithBonusOf(entry.price, bonus),
        listPrice: entry.price,
        item: base,
        fit: base ? bestHarmonyOf(base, masters) : 0
      }
    })
  },
  /**
   * 飞鹰阁·**入门心得**（#4 批次 2）：未解锁的艺每周可买 1 本。
   * 周键按**飞鹰门现实秒**（`factionLiveRealSeconds`），与任务 / 月刷同一条时间轴。
   *
   * 2026-12-24：已解锁 / 本周已买满的直接**下架不显示**（不占飞鹰阁版面）；
   * 下周周键一翻，仍未解锁的会自动重新上架。购买限制仍由 `buyEntryManual` 把关。
   */
  vaultEntryManualsView() {
    const weekKey = weekIndexOf(this.factionLiveRealSeconds)
    const v = this.faction?.vault
    const bought = Number(v?.manualWeekKey) === weekKey ? Number(v?.manualBought) || 0 : 0
    const limit = Math.max(1, Number(FACTION_TUNING.eaglePavilion.entryManualWeeklyLimit) || 1)
    const unlocked = new Set(this.arts?.unlockedArts || STARTER_ARTS)
    return Object.values(ART_ENTRY_MANUALS)
      .filter(manual => !unlocked.has(manual.art) && bought < limit)
      .map(manual => ({
        ...manual,
        price: Number(FACTION_TUNING.eaglePavilion.entryManualPrice) || 250
      }))
  },
  /**
   * 飞鹰阁·「老九带货」待领取（2026-11-10）。
   * 到货不进背包，先摆在这里给玩家看一眼；**本区不受月刷 / 手动刷新影响**。
   */
  brokerDeliveryView() {
    const d = this.faction?.vault?.delivery
    if (!d || !d.item) return null
    const item = d.item
    return {
      item,
      name: item.name || itemById(item.baseId)?.name || item.baseId,
      // #8（2026-11-26）：灵材 / 灵植藏成色文字（`surfaceNameOf`），灵器 / 灵兽照旧带阶色名
      displayName: surfaceNameOf(item) || item.baseId,
      category: item.category || '',
      tier: Number(item.tier) || 0,
      quality: item.quality || '',
      price: Number(d.price) || 0,
      gap: Number(d.gap) || 0
    }
  },
  /** 下一次手动刷新的价格 */
  vaultManualRefreshCost() {
    return manualRefreshCostOf(Number(this.faction?.vault?.manualRefreshUsed) || 0)
  },
  /**
   * 功法栏候选池里还剩几本（当前境界段、未学、未锁定）。
   * 0 = 这段心法已全学完，手动刷新刷不出任何新功法 —— 走 `manualRefreshVault` 拦截并禁用按钮（2026-12-24）。
   */
  vaultArtPoolSize() {
    return vaultArtPoolOf({
      arts: QI_ARTS,
      knownIds: Object.keys(this.practice?.qiArts?.known || {}),
      innerLevel: this.level
    }).length
  },
  /** 功法栏池空 = 禁用/拦截手动刷新 */
  vaultArtPoolEmpty() {
    return this.vaultArtPoolSize === 0
  },
  /** 还能不能接新任务 */
  factionCanAccept() {
    return this.factionAcceptedCount < FACTION_TUNING.maxAccepted
  },
  /**
   * 能派去驻扎的子嗣：活着 + 练气二层以上 + 没被家族工作 / 历练 / 秘境 / 别的任务占着。
   * 秘境那一份占用在 `acceptFactionTask` 里再查一次（这里只给 UI 候选名单）。
   */
  factionGarrisonCandidates() {
    const inSecretRealm = new Set(
      (this.secretRealm?.run?.party || [])
        .filter(ref => ref.kind === 'offspring')
        .map(ref => ref.id)
    )
    return (this.offspring?.list || []).filter(
      child =>
        isAliveOffspringOf(child) &&
        (Number(child.realmLevel) || 1) >= FACTION_TUNING.garrisonMinRealmLevel &&
        !child.job &&
        !(child.expeditionMode && child.expeditionMode !== 'cultivate') &&
        !child.factionTaskId &&
        !inSecretRealm.has(child.id)
    )
  }
}

export const actions = {
  /**
   * 读档归一化：老档没有 `faction` 字段时补默认形状。
   * 刷新不在这里做 —— 交给下一次日结（`advanceFactionDay`），
   * 否则「读档那一刻」与「日界那一刻」会各刷一次，任务池出现两份。
   */
  normalizeFactionOnLoad() {
    const base = defaultFactionState()
    const current = this.faction || {}
    let changed = false
    for (const key of Object.keys(base)) {
      if (current[key] === undefined) {
        current[key] = base[key]
        changed = true
      }
    }

    // —— 2026-11-06 B8-b 老档迁移 ——
    // ① `faction.credit`（**一阶**挂账）→ 贡献点（1 点 = 1 二阶 = 100 一阶）。
    //    ⚠ **必须 ÷100**，照 1:1 迁会把金丹老档 1,241 万 一阶变成 1,241 万点。
    //    转出来的点也计入 `contributionTotal`（它本来就是俸禄发的），然后删字段。
    if (current.credit !== undefined) {
      const points = Math.floor((Number(current.credit) || 0) / 100)
      if (points > 0) {
        current.contribution = (Number(current.contribution) || 0) + points
        current.contributionTotal = (Number(current.contributionTotal) || 0) + points
      }
      delete current.credit
      changed = true
    }
    // ② 秘库两栏（arts + materials）→ 飞鹰阁（arts + goods）。
    //    功法栏结构没变、直接留；物资栏结构变了（materials → goods），
    //    清空并置 `monthKey = -1`，让下一次日结强制重摆一屏新货。
    if (!current.vault || typeof current.vault !== 'object') {
      current.vault = base.vault
      changed = true
    } else {
      const v = current.vault
      if (!Array.isArray(v.arts)) {
        v.arts = []
        changed = true
      }
      if (!Array.isArray(v.goods)) {
        v.goods = []
        v.monthKey = -1
        delete v.materials
        delete v.materialBoughtThisMonth
        changed = true
      }
      // ④ 老九待领取的货（2026-11-10）：老档没有这个字段，补 null 即可
      if (!('delivery' in v)) {
        v.delivery = null
        changed = true
      }
      // ③ 老九老档订单：旧口径「下单即扣 400、到货再抽签」没有 `deliverBaseId`。
      //    这里补抽一次并补上 `prepay`（旧档按 400 记），否则 `settleBroker` 会当成失手。
      if (v.broker && !v.broker.deliverBaseId && v.broker.chosenTag && Array.isArray(v.broker.pool)) {
        const picked = brokerDrawOf(v.broker.pool, v.broker.chosenTag, itemTagsOf)
        const base = picked.length ? itemById(picked[0]) : null
        v.broker.deliverBaseId = base?.id || null
        v.broker.price = base ? brokerPriceOf(base) : 0
        v.broker.prepay = Number(v.broker.prepay) || 400
        v.broker.gap = v.broker.price - v.broker.prepay
        delete v.broker.pool
        changed = true
      }
    }
    // 2026-11-22 S2：老档如果已经解锁飞鹰门，把「解锁弹窗」视为已看 —— 不补弹历史玩家。
    // 新档默认 false，等 `factionUnlocked` 翻真的那一刻由组件弹。
    if (!current.unlockNoticeShown && this.factionUnlocked) {
      current.unlockNoticeShown = true
      changed = true
    }
    if (!Array.isArray(current.tasks)) {
      current.tasks = []
      changed = true
    }
    if (!Array.isArray(current.log)) {
      current.log = []
      changed = true
    }
    // P56-b：剧情任务线进度。老档补 `{ done: [], sent: [] }` —— 已解锁的灵地不在这里补，
    // 它们本来就在 `practice.spiritLand.unlocked` 里（`story.done` 只用于展示）。
    // `sent`（2026-12-25 批次 22-B）= 已送过「飞鹰门传讯」鸦书的步；老档补空表，
    // 已到境界的步由传讯检查在下次日结/读档补发（见 raven.js 的 checkStoryRavenLetters）。
    if (!current.story || typeof current.story !== 'object') {
      current.story = { done: [], sent: [], pending: null }
      changed = true
    } else {
      if (!Array.isArray(current.story.done)) {
        current.story.done = []
        changed = true
      }
      if (!Array.isArray(current.story.sent)) {
        current.story.sent = []
        changed = true
      }
      // `pending`（2026-12-25 批次 22-B）：已接取、尚未打赢的剧情步。老档补 null；
      // 指向不存在的步 / 已打完的步（脏档）一律清掉，免得秘境页卡在「剧情整备」。
      const pendingRaw = current.story.pending
      const pendingValid =
        typeof pendingRaw === 'string' &&
        !!STORY_QUEST_MAP[pendingRaw] &&
        !current.story.done.includes(pendingRaw)
      const pendingNext = pendingValid ? pendingRaw : null
      if (pendingRaw !== pendingNext) {
        current.story.pending = pendingNext
        changed = true
      }
    }
    this.faction = current
    return changed
  },

  /** 记下「飞鹰门解锁」弹窗已弹过（2026-11-22 S2 · 只影响下一次是否再弹） */
  markFactionUnlockNotified() {
    if (this.faction.unlockNoticeShown) return
    this.faction.unlockNoticeShown = true
    this.saveData()
  },

  /**
   * 贡献点入账（周任务 / 驻扎 / 杀怪等奖励的统一入口）。
   * 桂冈「贡献点获取」词条（`u_income_contribution`）在此乘 (1 + bonus) 后取整；
   * 月俸折算的 90% 不经过这里（走 `salary.js`，由 `u_income_salary` 管），不双叠。
   */
  gainContribution(points, { save = true } = {}) {
    const base = Math.max(Math.floor(Number(points) || 0), 0)
    if (!base) return 0
    const bonus = Math.min(Math.max(Number(this.gangTraitBonusOf?.('u_income_contribution')) || 0, 0), 5)
    const n = Math.max(base, Math.round(base * (1 + bonus)))
    this.faction.contribution = (Number(this.faction.contribution) || 0) + n
    this.faction.contributionTotal = (Number(this.faction.contributionTotal) || 0) + n
    if (save) this.saveData()
    return n
  },

  spendContribution(points) {
    const n = Math.max(Math.floor(Number(points) || 0), 0)
    if ((Number(this.faction.contribution) || 0) < n) return false
    this.faction.contribution -= n
    this.saveData()
    return true
  },

  /**
   * 接取剧情任务（批次 22-B，2026-12-25）：到境界即可接，**不耗贡献点**。
   *
   * 一次只能接一步（`faction.story.pending`）；接了之后在秘境页整备开打。
   * 有剧情战正在跑时不许换接 —— 先把这一场打完（或失败后再放弃）。
   */
  acceptStoryQuest(questId) {
    const quest = STORY_QUEST_MAP[questId]
    if (!quest) return { ok: false, message: '没有这个剧情任务' }
    if (!this.faction) this.faction = defaultFactionState()
    const story = this.faction.story || (this.faction.story = { done: [], sent: [], pending: null })
    if (!Array.isArray(story.done)) story.done = []
    if (story.done.includes(questId)) return { ok: false, message: '这一步已经打完了' }
    if (!this.factionUnlocked) return { ok: false, message: '飞鹰门尚未开放' }
    if (!storyLevelOkOf(quest, this.level)) {
      return { ok: false, message: `需内功 ${getRealmName(quest.minInnerLevel).name} 以上` }
    }
    const run = this.secretRealm?.run
    const inStoryBattle =
      run && (run.status === 'fighting' || run.status === 'buff') && run.storyQuestId
    if (inStoryBattle) return { ok: false, message: '先打完正在进行的剧情战' }
    if (story.pending === questId) return { ok: true, pending: questId }
    if (story.pending && story.pending !== questId) {
      return { ok: false, message: '手上已有接取的剧情任务，先打完或放弃' }
    }
    story.pending = questId
    this.saveData()
    return { ok: true, pending: questId }
  },

  /**
   * 放弃已接取的剧情任务（批次 22-B）：只清 `pending`，**不退还任何东西**（本来也没收）。
   * 战斗进行中不许放弃 —— 打完这一场（胜/败）再说。
   * 若秘境页还留着上一场已结束的剧情 run，一并清掉，免得回来又看到旧战况。
   */
  abandonStoryQuest() {
    const story = this.faction?.story
    if (!story?.pending) return { ok: true, pending: null }
    const run = this.secretRealm?.run
    if (run && run.mode === 'story' && (run.status === 'fighting' || run.status === 'buff')) {
      return { ok: false, message: '剧情战进行中不能放弃，先把这一场打完' }
    }
    if (run && run.mode === 'story') this.clearSecretRealmRun()
    story.pending = null
    this.saveData()
    return { ok: true, pending: null }
  },

  /**
   * **剧情 BOSS 胜利结算**：完成一步剧情任务 → 直接解锁它带来的灵地（P56-b）。
   *
   * 2026-12-25 批次 22-B：本 action 只由剧情战胜利回调调用（`secretRealm` 的 story run 收尾）；
   * **不再检查 / 扣除贡献点**（门槛已删）；境界不够 / 刚巧已被别的路径解锁仍幂等。
   * `faction.story.done` 只记「这一步做完了」，不另存一份灵地清单。
   *
   * 幂等：已完成的步再调用直接返回 done，不重复 push。
   */
  completeStoryQuest(questId) {
    const quest = STORY_QUEST_MAP[questId]
    if (!quest) return { ok: false, message: '没有这个剧情任务' }
    if (!this.faction) this.faction = defaultFactionState()
    const story = this.faction.story || (this.faction.story = { done: [], sent: [], pending: null })
    const done = Array.isArray(story.done) ? story.done : (story.done = [])
    if (done.includes(questId)) {
      if (story.pending === questId) story.pending = null
      return { ok: true, done: true, lands: [] }
    }
    if (!this.factionUnlocked) return { ok: false, message: '飞鹰门尚未开放' }
    if (!storyLevelOkOf(quest, this.level)) {
      return { ok: false, message: `需内功 ${getRealmName(quest.minInnerLevel).name} 以上` }
    }

    const unlocked = this.practice.spiritLand.unlocked || (this.practice.spiritLand.unlocked = [])
    const granted = []
    for (const id of quest.lands) {
      if (!unlocked.includes(id)) {
        unlocked.push(id)
        granted.push(id)
      }
    }
    done.push(questId)
    if (story.pending === questId) story.pending = null
    this.pushFactionLog(`「${quest.name}」得胜，收回灵地 ${granted.length} 处`)

    // 2026-12-17 批次 22「换地图」：灵地契合恒 1.0，解锁只带来产出（tier）。
    // 解锁到更高 tier 时自动迁往该批代表地 —— 只升不降：玩家若已手动切到更高地，
    // 不会被后来完成的任务拉回。老档不补切：只有本次新解锁（granted 非空）才触发。
    let switchedTo = null
    let bestTier = Number(SPIRIT_LAND_MAP[this.practice.spiritLand.current]?.tier) || 1
    for (const id of granted) {
      const tier = Number(SPIRIT_LAND_MAP[id]?.tier) || 1
      if (tier > bestTier) {
        bestTier = tier
        switchedTo = id
      }
    }
    if (switchedTo) {
      this.practice.spiritLand.current = switchedTo
      this.pushFactionLog(`灵地契合恒定，已自动迁往「${SPIRIT_LAND_MAP[switchedTo].name}」`)
    }
    this.saveData()
    return { ok: true, done: false, lands: granted, switchedTo }
  },

  pushFactionLog(text, at = this.clockGameTime) {
    const log = Array.isArray(this.faction.log) ? this.faction.log : []
    log.unshift({ at: Number(at) || 0, text })
    this.faction.log = log.slice(0, LOG_LIMIT)
  },

  /**
   * 接取任务。三类分别处理：
   *   · 交物品 —— 当场交齐、当场结算（不占「同时 3 个」的名额）
   *   · 杀怪   —— 占 1 游戏天，到点第 1~5 层逐层推（层间回满，见 `resolveFactionCombat`）
   *   · 驻扎   —— 占 3~10 游戏天，需要指定满足境界的子嗣
   *
   * @param {string} taskId
   * @param {{ assignees?: string[] }} opts
   */
  acceptFactionTask(taskId, { assignees = [] } = {}) {
    const task = (this.faction.tasks || []).find(t => t.id === taskId && t.status === 'open')
    if (!task) return { ok: false, message: '任务不存在或已刷新' }
    if (task.kind !== 'collect' && !this.factionCanAccept) {
      return { ok: false, message: `同时最多接 ${FACTION_TUNING.maxAccepted} 个任务` }
    }

    if (task.kind === 'collect') {
      // 动态难度：要求阶位随主角**当前**境界段（接取这一刻定，之后不再变）
      const template = { category: task.requirements.category, countMin: 1, countMax: 1 }
      const req = collectRequirementOf(template, this.level)
      task.requirements = {
        category: task.requirements.category,
        tierMin: req.tierMin,
        tierMax: req.tierMax,
        count: task.requirements.count
      }
      const plan = []
      let need = task.requirements.count
      for (const item of this.items || []) {
        if (need <= 0) break
        if (item.category !== task.requirements.category) continue
        const tier = Number(item.tier) || 0
        if (tier < task.requirements.tierMin || tier > task.requirements.tierMax) continue
        const take = Math.min(unitsOf(item), need)
        plan.push({ id: item.id, units: take })
        need -= take
      }
      if (need > 0) {
        return {
          ok: false,
          message: `材料不足：还需 ${need} 件${task.requirements.category}（${task.requirements.tierMin}~${task.requirements.tierMax} 阶）`,
          // #38 材料横幅细化（2026-12-23）：把四维缺料信息带给横幅，不再只给一句「去探索」
          shortage: {
            scene: 'collect',
            category: task.requirements.category,
            tierMin: task.requirements.tierMin,
            tierMax: task.requirements.tierMax,
            need,
            have: task.requirements.count - need
          }
        }
      }
      this.items = takeUnits(this.items || [], plan)
      task.status = 'done'
      // ⚠ 飞鹰门的时间轴是**现实秒**（见 plugins/faction.js 顶部），不是 clockGameTime
      task.acceptedAt = this.factionRealSeconds
      task.dueAt = task.acceptedAt
      this.gainContribution(task.reward, { save: false })
      this.pushFactionLog(`交付「${task.name}」，得 ${task.reward} 贡献点`)
      this.saveData()
      return { ok: true, completed: true, reward: task.reward }
    }

    const now = this.factionRealSeconds
    if (task.kind === 'garrison') {
      const need = task.requirements?.count || 1
      // 秘境出战也算占用（子嗣三个状态互斥 + 秘境编成，见《模块五》§12.1 #13）
      const inSecretRealm = new Set(
        (this.secretRealm?.run?.party || [])
          .filter(ref => ref.kind === 'offspring')
          .map(ref => ref.id)
      )
      const picked = []
      for (const id of assignees) {
        if (picked.length >= need) break
        const child = (this.offspring?.list || []).find(c => c.id === id)
        if (!child || !isAliveOffspringOf(child)) continue
        if ((Number(child.realmLevel) || 1) < task.requirements.minRealmLevel) continue
        if (child.job || (child.expeditionMode && child.expeditionMode !== 'cultivate')) continue
        if (child.factionTaskId || inSecretRealm.has(id)) continue
        picked.push(child)
      }
      if (picked.length < need) {
        return {
          ok: false,
          message: `需要 ${need} 名${getRealmName(task.requirements.minRealmLevel).name}以上、且没在忙的子嗣`
        }
      }
      task.assignees = picked.map(c => c.id)
      for (const child of picked) child.factionTaskId = task.id
    }

    task.status = 'accepted'
    task.acceptedAt = now
    task.dueAt = taskDueAtOf(now, task.days)
    this.pushFactionLog(`接下「${task.name}」，${task.days} 天后回报`)
    this.saveData()
    return { ok: true, completed: false }
  },

  /** 放弃任务（随时、无惩罚）：把子嗣放出来 */
  abandonFactionTask(taskId) {
    const task = (this.faction.tasks || []).find(t => t.id === taskId && t.status === 'accepted')
    if (!task) return { ok: false, message: '没有这个进行中的任务' }
    this._releaseFactionAssignees(task)
    task.status = 'abandoned'
    this.pushFactionLog(`放弃「${task.name}」`)
    this.saveData()
    return { ok: true }
  },

  _releaseFactionAssignees(task) {
    for (const id of task?.assignees || []) {
      const child = (this.offspring?.list || []).find(c => c.id === id)
      if (child && child.factionTaskId === task.id) child.factionTaskId = null
    }
  },

  /**
   * 杀怪任务的队伍：桂冈 + 战力最高的 3 名出战候选子嗣 + 出战灵宠。
   * 与秘境整备的默认编成同口径（《三大挂机》§4.4），只是不需要玩家每次手选。
   */
  buildFactionPartyUnits() {
    const units = [buildPlayerUnit(this.buildPlayerSnapshot())]
    const scored = (this.adultOffspringCandidates || [])
      .map(child => {
        const unit = buildOffspringUnit(child, { nowSeconds: this.clockGameTime })
        return unit ? { unit, power: combatPowerOf(unit) } : null
      })
      .filter(Boolean)
      .sort((a, b) => b.power - a.power)
    for (const { unit } of scored.slice(0, 3)) units.push(unit)
    if (this.activePet) {
      const petUnit = buildPetUnit(this.activePet)
      if (petUnit) units.push(petUnit)
    }
    return units
  },

  /**
   * 打一趟飞鹰门「微型副本」（B10，2026-11-17）：**第 1 层逐层推到第 5 层**。
   *
   *   · 每层敌人 = 秘境同难度 D 的对应层（`buildEnemy(floor, { difficulty })`）
   *   · 队伍是同一批人跨层连续作战：**层间继承余血**，倒地（ko）的人后续层不参战
   *   · **层间自动服回血丹**（2026-11-17 战斗模型批，替掉 B10 的「免费回满」）：
   *     血量 ≤70% 的单位每层吃 1 粒、回上限 30%，与秘境同一条 `consumeHealPillsOf`；
   *     药从背包直扣（`takeUnits`），没药就硬扛
   *   · 任一层战败 ⇒ 整趟失败（`win: false`），已过的层**不折抵**贡献点
   *   · `permadeath: false` ⇒ 子嗣永不陨落（只会 ko）；不扣人、不养伤、不掉东西
   *
   * @returns {{ win: boolean, report: Array<{floor:number, enemyName:string, win:boolean, hpPct:number, rounds:number, pills:number}>, consumed: Array<{itemId,baseId,name,tier,kind,count}> }}
   *   战报一行一层：遭遇的敌人、胜负、**本层打完后队伍剩余血量百分比**
   *   （Σ当前 / Σ上限，倒地的人按 0 计）、**本层开打前消耗的回血丹粒数**；
   *   战败时 report 止于失败的那一层。`consumed` = 整趟实扣（store 已经扣过背包）。
   */
  resolveFactionCombat(task, { rng = Math.random } = {}) {
    const difficulty = Number(task?.requirements?.dungeonDifficulty) || 1
    const floors = Math.max(Number(FACTION_TUNING.combatFloors) || 5, 1)
    // 回血丹库存视图：与秘境同一条规范化（段内就地扣 remaining），最后一次性扣背包
    const healStock = normalizeConsumableStockOf({
      heal: (this.items || [])
        .filter(item => item?.effect?.type === 'recover')
        .map(item => ({
          itemId: item.id,
          baseId: String(item.baseId || item.id),
          name: item.name,
          tier: item.tier,
          effect: item.effect,
          count: unitsOf(item)
        }))
        .filter(entry => entry.count > 0)
    })
    let allies = this.buildFactionPartyUnits()
    const report = []
    const consumedMap = new Map()
    for (let floor = 1; floor <= floors; floor++) {
      // 层间自动服回血丹（第 1 层满血，函数自己会跳过）
      // 词条新制 M4 第 2 批：触发线 = 70% + 桂冈 u_heal_pill_threshold 通道（与秘境同口径）
      // 词条新制 M4 第 10 批 B：回复量 +X% = 桂冈 u_heal_pill_ratio 通道（与秘境同口径）
      const usedNow = FACTION_TUNING.combatHealPills
        ? consumeHealPillsOf(allies, healStock, {
            thresholdPct: healPillThresholdOf(this.gangTraitBonusOf?.('u_heal_pill_threshold')),
            ratioBonus: this.gangTraitBonusOf?.('u_heal_pill_ratio')
          })
        : []
      for (const entry of usedNow) {
        const at = consumedMap.get(entry.itemId)
        if (at) at.count += entry.count
        else consumedMap.set(entry.itemId, { ...entry })
      }
      const enemies = [buildEnemy(floor, { difficulty, rng })]
      const result = simulateBattle({ allies, enemies, autoRetreatPct: 0, permadeath: false }, rng)
      // simulateBattle 原地改 units：`allies` 带血量进下一层，倒地（alive=false）的不会上场
      allies = result.allies
      const win = result.outcome === 'victory'
      const max = allies.reduce((s, u) => s + (Number(u.stats?.maxHealth) || 0), 0)
      const now = allies.reduce((s, u) => s + Math.max(Number(u.currentHealth) || 0, 0), 0)
      report.push({
        floor,
        enemyName: enemies[0]?.name || `第${floor}层`,
        win,
        hpPct: max > 0 ? Math.round((now / max) * 100) : 0,
        rounds: Number(result.rounds) || 0,
        pills: usedNow.length
      })
      if (!win) break
    }
    // 实扣背包（离线重放同一条路；扣不到就扣到 0，不抛错 —— 与 takeUnits 同口径）
    const consumed = [...consumedMap.values()]
    if (consumed.length) {
      this.items = takeUnits(
        this.items || [],
        consumed.map(entry => ({ id: entry.itemId, units: entry.count }))
      )
    }
    return { win: report.length === floors && report.every(r => r.win), report, consumed }
  },

  /** 到点结算所有进行中的任务（日结 / 离线重放共用） */
  settleFactionTasks(nowSeconds, { silent = false } = {}) {
    const now = Number(nowSeconds) || 0
    let changed = false
    for (const task of this.faction.tasks || []) {
      if (task.status !== 'accepted') continue
      if ((Number(task.dueAt) || 0) > now) continue
      let done = true
      if (task.kind === 'combat') {
        const battle = this.resolveFactionCombat(task)
        done = !!battle?.win
        // 战报挂在任务条目上（页面「最近战报」读它）；老档 / 打桩返回布尔值时按空战报处理
        task.report = Array.isArray(battle?.report) ? battle.report : []
      }
      this._releaseFactionAssignees(task)
      task.status = done ? 'done' : 'failed'
      changed = true
      if (done) {
        this.gainContribution(task.reward, { save: false })
        // 流水显示的是**游戏日期**（`formatGameDate`），所以这里用 clockGameTime，不用现实秒
        this.pushFactionLog(`「${task.name}」回报，得 ${task.reward} 贡献点`)
      } else {
        const lostAt = task.report?.length || 0
        this.pushFactionLog(
          lostAt ? `「${task.name}」在第 ${lostAt} 层失手，无功而返` : `「${task.name}」失手，无功而返`
        )
      }
      void silent
    }
    return changed
  },

  /**
   * 周 / 月刷新：普通任务每 7 游戏天换一批、困难任务每 30 游戏天换一批。
   * 规则（《模块五》§13.2.1）：
   *   · 过期未接的普通/困难任务**直接消失**
   *   · 已接的照常跑完
   *   · 「同一周内不重复出现同一模板」—— 靠排除**进行中**任务的模板实现
   */
  refreshFactionTasks(nowSeconds, { rng = Math.random } = {}) {
    const now = Number(nowSeconds) || 0
    const weekKey = weekIndexOf(now)
    const monthKey = monthIndexOf(now)
    const f = this.faction
    const weekChanged = f.weekKey !== weekKey
    const monthChanged = f.monthKey !== monthKey
    if (!weekChanged && !monthChanged) return false

    // 过期未接的先清掉；历史只留最近 10 条，防止任务数组无限长
    const kept = []
    const history = []
    for (const task of f.tasks || []) {
      if (isTaskExpired(task, now)) continue
      if (task.status === 'open' || task.status === 'accepted') kept.push(task)
      else history.push(task)
    }

    const activeTemplates = kept.filter(t => t.status === 'accepted').map(t => t.templateId)
    // 2026-11-22 S1：前期任务池只留交物品，驻扎 / 杀怪等「已有子嗣练气二层」再进池
    const allowGarrisonCombat = hasGarrisonReadyChildOf(this.offspring?.list || [], {
      isAlive: isAliveOffspringOf
    })
    const next = [...kept]
    let seq = Number(f.seq) || 1
    if (weekChanged) {
      const fresh = rollTasksOf('normal', {
        rng,
        nowSeconds: now,
        startId: seq,
        exclude: activeTemplates,
        allowGarrisonCombat
      })
      seq += fresh.length
      next.push(...fresh)
      f.weekKey = weekKey
    }
    if (monthChanged) {
      const fresh = rollTasksOf('hard', {
        rng,
        nowSeconds: now,
        startId: seq,
        exclude: activeTemplates,
        allowGarrisonCombat
      })
      seq += fresh.length
      next.push(...fresh)
      f.monthKey = monthKey
    }
    f.seq = seq
    f.tasks = [...next, ...history.slice(0, 10)]
    // 订单中的 id 必须能用 `seq` 继续加，所以不重排
    return true
  },

  /**
   * 飞鹰门的时间推进（clock 的 day 钩子 + 离线重放的每个 00:00 边界都会调）。
   *
   * ⚠ **累计的是现实秒**：用墙钟差，不用游戏秒（`gameTime` 只是个触发信号）。
   *   · 练气期 day 钩子约 96 现实秒来一次、筑基后约 4 秒来一次，差多少记多少；
   *   · 读档/离线：`lastRealMs` 是上一次会话的墙钟，第一拍就把离线经过的时间补上
   *     （上限 `FACTION_MAX_REAL_STEP_SECONDS` = 180 游戏天 × 96 秒 ≈ 4.8 现实小时）。
   *
   * 顺序：先累计时间，再结算到点任务，最后刷新周/月任务池。
   */
  advanceFactionReal(nowMs = Date.now(), { silent = false, rng = Math.random } = {}) {
    if (!this.faction) this.faction = defaultFactionState()
    const last = Number(this.faction.lastRealMs) || 0
    const now = Number(nowMs) || Date.now()
    // 首次进入（last = 0）不补时间，只把基线钉到现在
    const delta = last > 0 ? Math.min(Math.max((now - last) / 1000, 0), FACTION_MAX_REAL_STEP_SECONDS) : 0
    this.faction.lastRealMs = now
    this.faction.realSeconds = (Number(this.faction.realSeconds) || 0) + delta
    const settled = this.settleFactionTasks(this.faction.realSeconds, { silent })
    const refreshed = this.refreshFactionTasks(this.faction.realSeconds, { rng })
    // 秘库跟着同一条现实时间轴按月换货（筑基后不会 24 倍速刷）
    const vaultChanged = this.refreshVault(this.faction.realSeconds, { rng })
    // 鸦巢已建 + 飞鹰阁已开 + 未筑基：自动月刷时收到迅风鸦送来的老九上新笺
    if (
      vaultChanged &&
      !silent &&
      shouldNotifyVaultRestockOf({
        rookeryLevel: this.estate?.buildings?.rookery,
        level: this.level,
        vaultUnlocked: this.vaultUnlocked
      })
    ) {
      this.pushRavenLetter('restock')
    }
    // 老九到点带货（离线重放传 silent，只进日志不弹横幅）
    const brokerArrived = this.settleBroker({ rng, silent })
    if (settled || refreshed || vaultChanged || brokerArrived || delta > 0) this.saveData()
    return settled || refreshed || vaultChanged || brokerArrived
  },

  /**
   * 重摆一次货架（月刷 / 手动刷新共用）。
   * 功法栏 **2 位**（心法整本）、物资栏 6 位（灵器/灵兽/灵植；灵材 2026-12-02 删除）。
   */
  rollVaultShelf({ rng = Math.random } = {}) {
    const v = this.faction.vault
    let seq = Number(v.seq) || 1
    const knownIds = Object.keys(this.practice?.qiArts?.known || {})
    // 2026-11-22 S1：3~5 层功法栏固定刷《双根御兽篇》，学完或突破六层后恢复全随机
    const focusArtId =
      (Number(this.level) || 1) < FACTION_TUNING.eaglePavilion.focusBelowInnerLevel
        ? FACTION_TUNING.eaglePavilion.focusArtId
        : ''
    const arts = rollVaultArts({
      arts: QI_ARTS,
      knownIds,
      innerLevel: this.level,
      count: FACTION_TUNING.eaglePavilion.artSlots,
      rng,
      startId: seq,
      focusArtId
    })
    seq += arts.length
    const goods = rollVaultGoods({
      pool: ITEM_POOL,
      innerLevel: this.level,
      count: FACTION_TUNING.eaglePavilion.goodsSlots,
      rng,
      startId: seq
    })
    seq += goods.length
    v.arts = arts
    v.goods = goods
    v.seq = seq
  },

  /** 月刷：每「飞鹰门月」（30 × 96 现实秒）**全部库位重随**，顺带重置手动刷新价 */
  refreshVault(nowSeconds, { rng = Math.random, force = false } = {}) {
    const v = this.faction.vault
    const monthKey = monthIndexOf(nowSeconds)
    if (!force && v.monthKey === monthKey) return false
    v.monthKey = monthKey
    v.manualRefreshUsed = 0
    this.rollVaultShelf({ rng })
    return true
  },

  /** 手动刷新：50 → 100 → 200 → 400，当月内递增，下月重置 */
  manualRefreshVault({ rng = Math.random } = {}) {
    if (!this.vaultUnlocked) return { ok: false, message: '飞鹰阁尚未开放（练气四层）' }
    // 池空（本段心法已全学完）：不扣贡献点、不刷货，避免白刷（2026-12-24）
    if (this.vaultArtPoolEmpty) {
      return { ok: false, message: '本段位心法已全部学完，功法栏没有可刷的功法了' }
    }
    const v = this.faction.vault
    const cost = manualRefreshCostOf(v.manualRefreshUsed)
    if ((Number(this.faction.contribution) || 0) < cost) {
      return { ok: false, message: `贡献点不足（需要 ${cost}）` }
    }
    this.faction.contribution -= cost
    v.manualRefreshUsed = (Number(v.manualRefreshUsed) || 0) + 1
    this.rollVaultShelf({ rng })
    this.pushFactionLog(`手动刷新飞鹰阁货架，-${cost} 贡献点`)
    this.saveData()
    return { ok: true, cost }
  },

  /**
   * 买功法（整本、一次性）：扣贡献点 → 学功法。
   * 飞鹰阁**只收贡献点**（2026-11-06 B8-b），旧 `payWith: 'credit'` 已删。
   */
  buyVaultArt(entryId) {
    if (!this.vaultUnlocked) return { ok: false, message: '飞鹰阁尚未开放（练气四层）' }
    const entry = (this.faction.vault.arts || []).find(e => e.id === entryId && !e.sold)
    if (!entry) return { ok: false, message: '这本已经换走了' }
    // 通用拦截：带 `vaultLocked` 的功法不可购（2026-12-06 用于《同源归一真经》；
    // 2026-12-24 批次 24 第 4 步已解除锁定，当前无功法带此标记）
    if (QI_ART_MAP[entry.artId]?.vaultLocked) {
      return { ok: false, message: '这本暂时不在飞鹰阁出售' }
    }
    const price = vaultPriceWithBonusOf(entry.price, this.gangTraitBonusOf?.('u_shop_faction') || 0)
    if (!this.spendContribution(price)) {
      return { ok: false, message: `贡献点不足（需要 ${price}）` }
    }
    const result = this.learnQiArt(entry.artId, { save: false })
    entry.sold = true
    const name = QI_ART_MAP[entry.artId]?.name || entry.artId
    this.pushFactionLog(`从飞鹰阁换得《${name}》，-${price} 贡献点`)
    this.saveData()
    return { ok: true, artId: entry.artId, alreadyKnown: !!result.alreadyKnown, name, price }
  },

  /**
   * 买物资（灵器 / 灵兽 / 灵植）：扣贡献点 → 生成一件实例进背包。
   * **只限库位、不限购** —— 买掉这一位就空，等下月刷新（2026-11-06 B8-b）。
   */
  buyVaultGoods(entryId, { rng = Math.random } = {}) {
    if (!this.vaultUnlocked) return { ok: false, message: '飞鹰阁尚未开放（练气四层）' }
    const v = this.faction.vault
    const entry = (v.goods || []).find(e => e.id === entryId && !e.sold)
    if (!entry) return { ok: false, message: '这件已经换走了' }
    const base = itemById(entry.baseId)
    if (!base) return { ok: false, message: '这件货已经不在物品池里' }
    const price = vaultPriceWithBonusOf(entry.price, this.gangTraitBonusOf?.('u_shop_faction') || 0)
    if (!this.spendContribution(price)) {
      return { ok: false, message: `贡献点不足（需要 ${price}）` }
    }
    const item = createItemInstance(base, { quality: rollItemQuality(rng), rng })
    this.gainItem(item, { save: false })
    entry.sold = true
    this.pushFactionLog(`从飞鹰阁换得「${base.name}」，-${price} 贡献点`)
    this.saveData()
    return { ok: true, item, name: base.name, price }
  },

  /**
   * **买入门心得**（#4 批次 2，2026-11-30 A2 兜底）：扣贡献点 → 直接解锁该艺。
   *
   * · **每周限 1 本**（周键按飞鹰门现实秒；月刷不清计数器）；
   * · 心得**不入包**，写 `arts.manuals` + 置 `unlockedArts`（见 `learnEntryManual`）；
   * · 只卖还没解锁的艺；炼器开局送，不在货架上。
   */
  buyEntryManual(art) {
    if (!this.vaultUnlocked) return { ok: false, message: '飞鹰阁尚未开放（练气四层）' }
    const manual = ART_ENTRY_MANUALS[art]
    if (!manual) return { ok: false, message: '没有这本入门心得' }
    if (this.artUnlockedOf(art)) return { ok: false, message: '这门艺已经解锁了' }
    if (!this.faction.vault) this.faction.vault = { manualWeekKey: -1, manualBought: 0 }
    const v = this.faction.vault
    const weekKey = weekIndexOf(Number(this.faction.realSeconds) || 0)
    if (Number(v.manualWeekKey) !== weekKey) {
      v.manualWeekKey = weekKey
      v.manualBought = 0
    }
    const limit = Math.max(1, Number(FACTION_TUNING.eaglePavilion.entryManualWeeklyLimit) || 1)
    if ((Number(v.manualBought) || 0) >= limit) {
      return { ok: false, message: '本周的入门心得已经买过了（每周 1 本）' }
    }
    const price = Math.max(1, Number(FACTION_TUNING.eaglePavilion.entryManualPrice) || 250)
    if (!this.spendContribution(price)) {
      return { ok: false, message: `贡献点不足（需要 ${price}）` }
    }
    const result = this.learnEntryManual(art, { source: 'eagle_pavilion', save: false })
    if (!result?.ok) {
      // 理论不可达（前面已查过）；真发生就退钱，别吞贡献点
      this.faction.contribution = (Number(this.faction.contribution) || 0) + price
      return { ok: false, message: '解锁失败，贡献点已退回' }
    }
    v.manualBought = (Number(v.manualBought) || 0) + 1
    this.pushFactionLog(`从飞鹰阁换得《${manual.name}》，-${price} 贡献点`)
    this.saveData()
    return { ok: true, name: manual.name, price }
  },

  /**
   * 老九订货（《模块五》§13.3.3，**2026-11-06 改**）：**预扣 500 点 + 1 个「飞鹰门月」**。
   *
   * 下单瞬间按两个本命生成暗池（5~10 件、保底 1~2 件高契合），
   * 亮 4~5 个标签给玩家选；选定标签时**立即抽签**（固定 1 件），存下 `deliverBaseId`，
   * 到货按**实际那件的货架价 × 2** 结算，与预扣的 500 **多退少补**（`chooseBrokerTag` 里算的 `gap`）。
   *
   * ⚠ 抽签放在锁标签那一刻、不放结算时：这样 UI 能提前展示「到货需补 X / 退 X」，
   *   玩家可以决定要不要攒点。概率与「到货再抽」完全一致。
   */
  orderBroker({ rng = Math.random } = {}) {
    if (!this.vaultUnlocked) return { ok: false, message: '飞鹰阁尚未开放（练气四层）' }
    if (this.faction.vault.delivery) {
      return { ok: false, message: '上一单的货还没收，先去飞鹰阁「老九带货」收取' }
    }
    if (this.faction.vault.broker) return { ok: false, message: '上一单还没回来' }
    const cost = FACTION_TUNING.broker.prePay
    if ((Number(this.faction.contribution) || 0) < cost) {
      return { ok: false, message: `贡献点不足（需要 ${cost}）` }
    }
    const masters = PLAYER_FATES.map(fate => fate.id)
    const pool = rollBrokerPool({
      pool: ITEM_POOL,
      masters,
      innerLevel: this.level,
      harmonyOf: bestHarmonyOf,
      rng
    })
    if (!pool.length) return { ok: false, message: '这个境界段没有可订的底材' }
    this.faction.contribution -= cost
    const now = this.factionRealSeconds
    this.faction.vault.broker = {
      pool,
      tags: brokerTagsOf(pool, itemTagsOf),
      chosenTag: null,
      /** 预扣（二阶口径 = 贡献点），到货结算时多退少补 */
      prepay: cost,
      /** 抽签结果，锁标签时填：{ deliverBaseId, price, gap } */
      deliverBaseId: null,
      price: 0,
      gap: 0,
      orderedAt: now,
      readyAt: now + FACTION_TUNING.broker.delayMonths * 30 * FACTION_SECONDS_PER_DAY
    }
    this.pushFactionLog(`向老九下单，预扣 ${cost} 贡献点`)
    this.saveData()
    return { ok: true, tags: this.faction.vault.broker.tags }
  },

  /**
   * 选定暗池标签（选定后不可改）—— 同时**立即抽签**并算好到货价。
   * @returns {{ ok:boolean, message?:string, name?:string, price?:number, gap?:number }}
   *   `gap > 0` = 到货要补的点数；`gap < 0` = 到货会退的点数。
   */
  chooseBrokerTag(tag, { rng = Math.random } = {}) {
    const broker = this.faction.vault.broker
    if (!broker) return { ok: false, message: '没有进行中的订单' }
    if (broker.chosenTag) return { ok: false, message: '标签已经锁定' }
    if (!(broker.tags || []).includes(tag)) return { ok: false, message: '不在这一单的标签里' }
    broker.chosenTag = tag
    const picked = brokerDrawOf(broker.pool || [], tag, itemTagsOf, rng)
    const base = picked.length ? itemById(picked[0]) : null
    broker.deliverBaseId = base?.id || null
    broker.price = base ? brokerPriceOf(base) : 0
    broker.gap = broker.price - (Number(broker.prepay) || 0)
    // 暗池抽完就没用了，删掉省存档体量（P58/P62 的口径：别留无用的整块数据）
    delete broker.pool
    const name = base?.name || '别的货'
    const tail =
      broker.gap > 0 ? `，到货需补 ${broker.gap} 点` : broker.gap < 0 ? `，到货退 ${-broker.gap} 点` : ''
    this.pushFactionLog(`老九记下「${tag}」：${name}${tail}`)
    this.saveData()
    return { ok: true, name, price: broker.price, gap: broker.gap }
  },

  /**
   * 到点交货：没选标签就一直等着（不吞单）。
   *
   * 结算 = 按 `gap` 多退少补：
   *   · `gap < 0` → 退还 |gap| 点（**不计入累计贡献**，只是把预扣的还回来）
   *   · `gap > 0` → 扣 gap 点；**贡献点不够就挂起**，攒够后下一拍自动交付（不吞货）
   *
   * ⚠ **到货只「上架待领取」、不直接进背包**（2026-11-10 用户拍板）：
   *   货写进 `vault.delivery`，摆在飞鹰阁「老九带货」区，玩家点「收货」才 `gainItem`
   *   （见 `claimBrokerDelivery`）。理由：直接进背包玩家感知不到自己买没买到。
   *
   * ⚠ **`vault.delivery` 与 `vault.broker` 都不在 `rollVaultShelf` 的覆盖范围里** ——
   *   飞鹰阁 8 个库位每月 / 每次手动刷新整体重随（覆盖 `v.arts` / `v.goods`），
   *   若把到货写进货架就会被刷掉。**别为了省字段把它塞进 `goods`**。
   *   回归断言见 `verify-faction`「老九：月刷不丢在途订单 / 月刷不丢待领取的货」。
   */
  settleBroker({ rng = Math.random, silent = false } = {}) {
    const broker = this.faction.vault.broker
    if (!broker || !broker.chosenTag) return false
    if (this.factionRealSeconds < (Number(broker.readyAt) || 0)) return false
    const gap = Number(broker.gap) || 0
    const have = Number(this.faction.contribution) || 0
    if (gap > 0 && have < gap) return false
    const base = itemById(broker.deliverBaseId)
    if (!base) {
      // 货已经不在池里（删过底材）：退预扣、清单，别让玩家白丢 500 点
      this.faction.contribution = have - gap
      this.faction.vault.broker = null
      this.pushFactionLog('老九带货失手，预扣已退回')
      this.saveData()
      return true
    }
    this.faction.contribution = have - gap
    const item = createItemInstance(base, { quality: rollItemQuality(rng), rng })
    this.faction.vault.broker = null
    // 先摆上「老九带货」区，等玩家自己收 —— 成色在到货那一刻就定死，收取只是搬运
    this.faction.vault.delivery = {
      item,
      price: Number(broker.price) || 0,
      gap,
      arrivedAt: this.factionRealSeconds
    }
    const tail = gap > 0 ? `，补 ${gap} 点` : gap < 0 ? `，退 ${-gap} 点` : ''
    this.pushFactionLog(`老九带货归来：「${base.name}」，去飞鹰阁收货（${broker.price} 点${tail}）`)
    // 2026-12-24 C 定案：老九到货入落盘鸦书邮箱（全境界）。
    //   · 鸦巢已建：发「老九带货归来」短笺；筑基及以上只进邮箱清单 / 亮角标，不弹窗（silent）。
    //   · 未建鸦巢：仍走第 2 档红点横幅。
    // 挂件（BrokerCountdown）已撤；在途 / 补款进度看飞鹰阁页顶部「老九订货」区。
    if (!silent) {
      if (
        shouldSendDeliveryRavenLetterOf({
          rookeryLevel: this.estate?.buildings?.rookery
        })
      ) {
        this.pushRavenLetter(
          'delivery',
          { name: base.name, price: broker.price, gap },
          { silent: isAscendedLevelOf(this.level) }
        )
      } else {
        emitNotice({ kind: 'broker', name: base.name, price: broker.price, gap })
      }
    }
    this.saveData()
    return true
  },

  /**
   * 收老九送来的货：`vault.delivery` → 背包。
   *
   * 不收货就一直挂着（不超时、不被刷新刷掉），但**不能下新单**（`orderBroker` 拦），
   * 所以不会堆积成第二件。
   */
  claimBrokerDelivery() {
    const v = this.faction?.vault
    const d = v?.delivery
    if (!d || !d.item) return { ok: false, message: '没有待收的货' }
    const name = d.item.name || itemById(d.item.baseId)?.name || d.item.baseId
    this.gainItem(d.item, { save: false })
    v.delivery = null
    this.pushFactionLog(`收起老九带货：「${name}」`)
    this.saveData()
    return { ok: true, name }
  }
}
