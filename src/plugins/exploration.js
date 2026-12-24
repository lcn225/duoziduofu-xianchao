// 【探索】—— 纯函数层（无副作用，可被 node 直接加载跑断言）
//
// 设计真源：`design/20-系统设计/探索系统.md` v1.0（2026-10-20 定稿）。
//   练气四图 / 每 1 时辰（2 游戏小时）结算 1 次 / 12 次/天 /
//   空包 35 · 采植 20 · 采材 10 · 战斗 15 · 拾遗 10 · 奇遇 5 · 叙事 5 /
//   同境界 70% · 高 1 小境界 90% · 高 2 小境界 100% · 不可越阶。
//
// 不复用旧的「点地点 → 3 秒 setInterval + Worker」循环 —— 那是第二个计时器，
// 且产出不随游戏时间。这里只产出**事件结果**，由 store 负责落账与存档。
//
// ⚠ 探索**不发桂冈修为**（2026-10-17 决议）。修为唯一主源是镇守练功。
// ⚠ 幸运（luck）不再影响胜率：v1.0 只按境界差判定。
import { locations, eventWeightTable } from './locations.js'
import { pickBaseItemForEvent, rollItemQuality } from './items.js'
import { QI_ARTS, QI_ART_MAP } from './cultivationData.js'
import { REALM_MAX_LEVEL } from './realm.js'

/** 数值真源：《数值真值表》§6.3 / §6.3c / 《产出登记表》R10 / R70 */
export const TUNING = {
  /** 每 1 时辰 = 2 游戏小时结算一次；一天 12 次 */
  eventEveryGameHours: 2,
  /**
   * **金丹段大事件**（《探索系统》§9.3，2026-11-20 定稿 / 2026-11-21 落地）：
   * 每 1 游戏周（7 游戏天）结算**一次大事件**，收益 = `84` 个旧事件槽的期望。
   * 金丹 168× ⇒ **4.0 现实秒一次**（7 × 0.571）。
   * ⚠ 倍率是 84（7 ÷ 1/12），不是 3.5 —— 旧稿把 1/12 天当成 1 天，差 12 倍。
   * ⚠ 只改金丹；练气 / 筑基仍是「每 2 游戏小时」。
   */
  coreEventEveryGameDays: 7,
  /** 回滚开关：关掉退回「每 2 游戏小时」逐事件（金丹段会一闪而过） */
  coreBigEvent: true,
  /** 单次 tick 最多补结算多少个事件（24 = 2 个游戏天），防止掉帧/改时钟后一次刷屏 */
  maxEventsPerTick: 24,
  /** 流水账上限 */
  logLimit: 60,
  /**
   * 叙事弹窗（《探索系统》§9.1，2026-10-22 Q1 定稿）：
   * 20 现实秒超时自动选善意；积压最多 3 个，第 4 个进来时最旧的自动善意。
   * 超时按**游戏时间**算（20 现实秒 × 时钟速率），换算在 store 里做。
   */
  narrativeTimeoutRealSeconds: 20,
  narrativeQueueLimit: 3,
  /** 战斗胜率：同境界 / 高 1 小境界 / 高 2 小境界及以上 */
  winChanceSame: 0.7,
  winChancePlus1: 0.9,
  winChancePlus2: 1,
  /**
   * 段内高阶的兜底概率：只有调用方没给地图 `highTierChance` 时才用。
   * 实际四张练气图由 `locations.js` 给 0 / 0.3 / 0.6 / 0.9（2026-10-22 P30）。
   */
  defaultHighTierChance: 0.5,
  /**
   * 宝匣概率**仅用于文档/断言**：实际由「古修洞府」事件权重 1% 保证，
   * 事件命中即给 1 个，不要再乘一次 chestChance。
   */
  chestChance: 0.01
}

/**
 * 功法来源（《探索系统》§4.4 / 《功法系统》§七，2026-10-31 改用 90 本库）。
 *
 * | 事件 | 给什么 |
 * |---|---|
 * | 无字石碑 | **心法残页**（该境界段、随机一本、1 张） |
 * | 传承印记 | **非心法整本**（该境界段、随机一本） |
 *
 * 两池都按玩家境界段定阶（练气 一/二阶、筑基 二/三阶、金丹 三/四阶），
 * 与物品掉落同口径。旧的「练气篇 3 本整本」与 `vessel_jue` 已作废 ——
 * 御器诀在 90 本去重时被《双根御兽篇》吃掉，**不要再加回任何池子**。
 */
export const ART_DROP_KIND = Object.freeze({
  heartFragment: 'heart_fragment',
  otherArt: 'other_art'
})

/** 按「来源 + 境界段」取候选功法 id */
export const artDropPoolOf = (kind = ART_DROP_KIND.heartFragment, playerLevel = 1) => {
  const band = tierBandOf(playerLevel)
  const tiers = [band.low, band.high]
  return QI_ARTS.filter(art => {
    // 通用开关：带 `vaultLocked` 的功法不进任何掉落池。
    // 2026-12-06《同源归一真经》只挡了飞鹰阁（`rollVaultArts` + `buyVaultArt`），
    // 漏了本池 ⇒ 筑基段探索仍能凑心法残页到金丹；2026-12-24 补上。
    if (art.vaultLocked) return false
    if (!tiers.includes(art.tier)) return false
    return kind === ART_DROP_KIND.heartFragment
      ? art.category === '心法'
      : art.category !== '心法'
  }).map(art => art.id)
}

const HOUR_SECONDS = 3600
const DAY_SECONDS = 86400
const CHEST_TIER_NAMES = ['一', '二', '三', '四', '五', '六', '七']
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/**
 * 桂冈抢夺词条对探索的 8 条 B 级通道（词条 v2 M4 第 6 批，2026-12-24，R98）。
 * 统一走 `bonus` 参数对象，缺省全 0 ⇒ 老行为逐位不变。
 * `speed` 是减向（事件间隔 ×(1 − speed)），其余为加向；全部已在 `gangTraitBonusOf`
 * 按桂冈大境界套过软上限，这里再钳一次防脏值。
 */
export const EMPTY_EXPLORE_BONUS = Object.freeze({
  speed: 0,
  rare: 0,
  highTier: 0,
  win: 0,
  reward: 0,
  fragment: 0,
  art: 0,
  chest: 0
})
const exploreBonusOf = (bonus = {}) => ({
  speed: clamp(num(bonus?.speed), 0, 0.5),
  rare: clamp(num(bonus?.rare), 0, 1),
  highTier: clamp(num(bonus?.highTier), 0, 0.2),
  win: clamp(num(bonus?.win), 0, 0.25),
  reward: clamp(num(bonus?.reward), 0, 1),
  fragment: clamp(num(bonus?.fragment), 0, 1),
  art: clamp(num(bonus?.art), 0, 1),
  chest: clamp(num(bonus?.chest), 0, 1)
})
/** 整数数量的无偏放大：整数部分照拿，小数余量按 rng 概率 +1（与离线期望严格同口径） */
const scaleCountWithRng = (count, factor, rng) => {
  const v = Math.max(num(count), 0) * Math.max(num(factor, 1), 1)
  const base = Math.floor(v)
  const frac = v - base
  // 整数（含缺省 factor = 1）不掷 rng ⇒ 老行为逐位不变
  return frac > 0 ? base + (num(rng(), 0) < frac ? 1 : 0) : base
}

export const locationById = id => locations.find(l => l.id === id) || null

/** 可进入的地点（境界够、且数据存在） */
export const canEnterLocation = (playerLevel, location) =>
  !!location && num(playerLevel, 1) >= num(location.minLevel, 1)

/** 可选地点：等级够 */
export const availableLocations = level =>
  locations.filter(location => canEnterLocation(level, location))

/**
 * 金丹大事件 = 多少个旧事件槽（`K = 7 ÷ 1/12 = 84`）。
 * 真源 《探索系统》§9.3 · 真值表 §6.3c —— 改这两个 TUNING 值时断言会跟着算。
 */
export const coreEventSlotsOf = (tuning = TUNING, speedSave = 0) =>
  (Math.max(num(tuning.coreEventEveryGameDays, 7), 0.01) * DAY_SECONDS) /
  eventIntervalSeconds(tuning, 'qi', speedSave)

/**
 * 事件间隔（游戏秒）。
 * @param tier 境界段（`realm.realmTierOf`）：**只有 `core` 走大事件间隔**，其余按 2 游戏小时
 * @param speedSave 桂冈 `u_explore_speed`（探索效率，间隔 ×(1 − save)，缺省 0）
 */
export const eventIntervalSeconds = (tuning = TUNING, tier = 'qi', speedSave = 0) => {
  const base =
    tier === 'core' && tuning.coreBigEvent !== false
      ? Math.max(num(tuning.coreEventEveryGameDays, 7), 0.01) * DAY_SECONDS
      : Math.max(num(tuning.eventEveryGameHours, 2), 0.01) * HOUR_SECONDS
  return base * (1 - clamp(num(speedSave), 0, 0.5))
}

/** 闭区间整数 roll；[0,0] 直接返回 0（不消耗 rng） */
export const rollIntRange = (range, rng = Math.random) => {
  const min = Math.ceil(num(range?.[0], 0))
  const max = Math.floor(num(range?.[1], min))
  if (max <= min) return Math.max(min, 0)
  return min + Math.floor(num(rng(), 0) * (max - min + 1))
}

/**
 * 按权重表抽一个事件。`roll01` 是 [0,1) 的随机数。
 * 用整数百分比 + 单次乘法，避免浮点累加漂移；末尾兜底最后一个事件。
 */
export const pickEventFromTable = (table = [], roll01 = 0) => {
  const rows = table || []
  if (!rows.length) return null
  const roll = clamp(num(roll01, 0), 0, 1) * 100
  let acc = 0
  for (const row of rows) {
    acc += row.weightPct
    if (roll < acc) return row.event
  }
  return rows[rows.length - 1].event
}

export const pickEventAt = (location, roll01, rareBonus = 0) =>
  pickEventFromTable(eventWeightTable(location, rareBonus), roll01)

export const pickExploreEvent = (location, rng = Math.random, rareBonus = 0) =>
  pickEventAt(location, rng(), rareBonus)

/**
 * 战斗胜率：只按境界差 + 桂冈 `u_explore_win` 的 pp 加成（M4 第 6 批）。
 * 低于地图推荐境界 → 0（正常流程由 `canEnterLocation` 拦住）。
 */
export const battleWinChanceOf = (playerLevel, mapLevel, tuning = TUNING, winBonus = 0) => {
  const diff = Math.floor(num(playerLevel, 1)) - Math.floor(num(mapLevel, 1))
  if (diff < 0) return 0
  const base =
    diff === 0
      ? num(tuning.winChanceSame, 0.7)
      : diff === 1
        ? num(tuning.winChancePlus1, 0.9)
        : num(tuning.winChancePlus2, 1)
  return clamp(base + num(winBonus), 0, 1)
}

/**
 * 掉落阶的**境界段**（2026-10-22 P30 定稿）：阶不再看地图，只看玩家/子嗣自己的境界段。
 *   练气 1~10 → 一/二阶；筑基 11~20 → 二/三阶；金丹 21~30 → 三/四阶。
 * 段内取低阶还是高阶，由**地图深度**给的 `highTierChance` 决定：
 *   长岭乡外 0 / 诸猎人山口 0.3 / 长岭关外 0.6 / 飞鹰镇外 0.9。
 *
 * ⚠ 旧口径（2026-10-21 及以前）是「地图阶 = 物品阶」：长岭关外 mapTier 3，
 *   练气六层就能掉三阶材料。那是旧版「探索地等级 → 材料阶级」表的残留，
 *   与 §5.1「宝匣按境界段、不按地图阶」打架，2026-10-22 用户拍板统一到境界段。
 * ⚠ **预期行为不是 bug**：练气段最多掉二阶；三/四阶物品要等筑基/金丹图
 *   （秘境宝匣按难度给阶，是另一条线）。
 *
 * ⚠ 2026-10-30：段边界跟着 30 级表走（10 / 20 / 30）—— 旧值 10/14/18 会把
 *   筑基九层、筑基十层误判成金丹段，直接掉四阶。
 */
export const TIER_BANDS = Object.freeze([
  { maxLevel: 10, low: 1, high: 2 },
  { maxLevel: 20, low: 2, high: 3 },
  { maxLevel: 30, low: 3, high: 4 }
])

/** 境界 → 段内低阶/高阶；超过 30 级按最高段算 */
export const tierBandOf = (playerLevel = 1) => {
  const level = clamp(Math.floor(num(playerLevel, 1)), 1, REALM_MAX_LEVEL)
  return TIER_BANDS.find(band => level <= band.maxLevel) || TIER_BANDS[TIER_BANDS.length - 1]
}

/**
 * 物品阶：`high` = 段内高阶；`low` = 段内低阶；`mixed` = 按地图的 highTierChance 掷。
 * 2026-10-22 P30：参数从 `mapTier` 改成 `playerLevel + highTierChance`。
 */
export const rollItemTier = ({
  playerLevel = 1,
  highTierChance = TUNING.defaultHighTierChance,
  policy = 'mixed',
  rng = Math.random
} = {}) => {
  const band = tierBandOf(playerLevel)
  if (policy === 'high') return band.high
  if (policy === 'low') return band.low
  return num(rng(), 0) < num(highTierChance, TUNING.defaultHighTierChance) ? band.high : band.low
}

/**
 * 宝匣阶级：同样按**玩家境界段**，段内高阶概率跟地图深度走（2026-10-22 P30）。
 * 旧口径是段内固定 50/50；现在长岭乡外 100% 一阶 → 飞鹰镇外 90% 二阶。
 */
export const chestTierForLevel = (
  playerLevel,
  rng = Math.random,
  highTierChance = TUNING.defaultHighTierChance
) => {
  const band = tierBandOf(playerLevel)
  return num(rng(), 0) < num(highTierChance, TUNING.defaultHighTierChance) ? band.high : band.low
}

/** 从候选池里扣掉已习得的，抽一本；全已学返回 null */
export const pickQiArt = (knownQiArts = [], rng = Math.random, pool = []) => {
  const known = new Set((knownQiArts || []).map(String))
  const candidates = pool.filter(id => !known.has(id))
  if (!candidates.length) return null
  return candidates[Math.min(Math.floor(num(rng(), 0) * candidates.length), candidates.length - 1)]
}

const isEmptyReward = reward =>
  !reward || (reward.type === 'spiritual_stone' && !reward.amount) ||
  (reward.type === 'craft_fragment' && !reward.amount) ||
  (reward.type === 'item' && !reward.count)

/**
 * 解析一个事件的奖励。**纯函数**：只返回描述对象，不生成物品实例。
 *
 * @returns {{ rewards: Array, missedPromise: boolean }}
 *   missedPromise = 有「条件奖励」没掉（残页概率、功法已集齐、物品 0 件），
 *   供文案选择 `textMiss`。
 */
export const resolveEventRewards = ({
  event,
  location,
  playerLevel = 1,
  knownQiArts = [],
  rng = Math.random,
  tuning = TUNING,
  bonus = {}
} = {}) => {
  const rewards = []
  const spec = event?.reward || {}
  let missedPromise = false
  const b = exploreBonusOf(bonus)
  const highTierChance = clamp(
    num(location?.highTierChance, tuning.defaultHighTierChance) + b.highTier,
    0,
    1
  )
  // 2026-11-01（药浴五系配平）：地图元素倾向 + 战斗/拾遗不再限定骨材/金属。
  // 原因：战斗 15% + 拾遗 10% 只掉骨材/金属，金系因此吃掉 ~40% 的掉落，
  // 药浴「五系同时 ≥ floor」被金系之外的最短板系卡死（详见日报 2026-11-01 §十三）。
  // 2026-11-30（#4 批次 2）：**事件级偏置优先**，没填才退回地图级 —— 资源采集事件
  // 逐类调偏斜，主题绑定 / 叙事 / Boss 类不填（见 `locations.js` 的 `BIAS_ALLOWED_CATEGORIES`）。
  const elementBias = event?.elementBias || location?.elementBias || null
  const lootUnrestricted = event?.category === 'battle' || event?.category === 'pickup'

  // 1. 灵石（通用产出 `u_explore_reward` 无偏放大）
  const stones = scaleCountWithRng(rollIntRange(spec.stones, rng), 1 + b.reward, rng)
  if (stones > 0) rewards.push({ type: 'spiritual_stone', amount: stones })

  // 2. 物品（同 base + 同成色合并成一条，避免日志刷屏）
  const merged = new Map()
  for (const itemSpec of spec.items || []) {
    if (num(itemSpec.chance, 1) < 1 && num(rng(), 1) >= num(itemSpec.chance, 1)) {
      missedPromise = true
      continue
    }
    const count = scaleCountWithRng(rollIntRange(itemSpec.count || [1, 1], rng), 1 + b.reward, rng)
    if (count <= 0) {
      missedPromise = true
      continue
    }
    for (let i = 0; i < count; i += 1) {
      const tier = rollItemTier({
        playerLevel,
        highTierChance,
        policy: itemSpec.tierPolicy,
        rng
      })
      const base = pickBaseItemForEvent({
        category: itemSpec.category,
        // 战斗/拾遗掉的是「战利品」，不限骨材/金属（见上面 lootUnrestricted）
        types: lootUnrestricted && itemSpec.category === '灵材' ? null : itemSpec.types,
        fallbackTypes: itemSpec.fallbackTypes,
        tier,
        elements: elementBias,
        rng
      })
      if (!base) continue
      const quality = rollItemQuality(rng)
      const key = `${base.id}|${quality}`
      if (merged.has(key)) {
        merged.get(key).count += 1
      } else {
        merged.set(key, {
          type: 'item',
          baseId: base.id,
          name: base.name,
          category: base.category,
          itemType: base.type,
          tier: base.tier,
          quality,
          count: 1
        })
      }
    }
  }
  for (const reward of merged.values()) rewards.push(reward)

  // 3. 百艺残页（旧「丹方残页」，B11-a2 改口径；`u_explore_fragment` 抬掉率、`u_explore_reward` 抬数量）
  if (spec.fragment) {
    const chance = clamp(num(spec.fragment.chance, 1) * (1 + b.fragment), 0, 1)
    const dropped = chance >= 1 || num(rng(), 1) < chance
    if (dropped) {
      const amount = scaleCountWithRng(rollIntRange(spec.fragment.amount || [1, 1], rng), 1 + b.reward, rng)
      if (amount > 0) rewards.push({ type: 'craft_fragment', amount })
    } else {
      missedPromise = true
    }
  }

  // 4. 功法（无字石碑 = 心法残页 / 传承印记 = 非心法整本，《探索系统》§4.4）
  //    `spec.art.artId` = **指定书名**（残碑，2026-11-22 S1）：不走随机池，必掉该本残页；
  //    `spec.art.amount` = 一次给几张（残碑 ×2，缺省 1）。
  if (spec.art) {
    const chance = clamp(num(spec.art.chance, 1) * (1 + b.art), 0, 1)
    const dropped = chance >= 1 || num(rng(), 1) < chance
    const kind = spec.art.kind || ART_DROP_KIND.heartFragment
    const copies = Math.max(
      Math.round(scaleCountWithRng(Math.max(Math.round(num(spec.art.amount, 1)), 1), 1 + b.reward, rng)),
      1
    )
    const fixedId = spec.art.artId ? String(spec.art.artId) : ''
    const known = new Set((knownQiArts || []).map(String))
    let artId = null
    if (dropped) {
      if (fixedId) {
        // 已学会 → 转 2 张百艺残页（不是每张残页转 2 张）：与「学会后转 2 张」口径一致
        artId = QI_ART_MAP[fixedId] && !known.has(fixedId) ? fixedId : null
      } else {
        artId = pickQiArt(knownQiArts, rng, artDropPoolOf(kind, playerLevel))
      }
    }
    if (artId && QI_ART_MAP[artId]) {
      if (kind === ART_DROP_KIND.otherArt) {
        rewards.push({ type: 'qi_art', artId, name: QI_ART_MAP[artId].name })
      } else {
        rewards.push({ type: 'qi_art_fragment', artId, name: QI_ART_MAP[artId].name, count: copies })
      }
    } else {
      // 该段功法已全学（或没掷中）：转 2 张百艺残页，文案改用 textMiss
      missedPromise = true
      rewards.push({ type: 'craft_fragment', amount: 2 })
    }
  }

  // 5. 宝匣（古修洞府事件命中即给；`u_explore_chest` 无偏增加额外宝匣数，至少 1 个）
  if (spec.chest) {
    const chestCount = Math.max(1, scaleCountWithRng(1, 1 + b.chest, rng))
    const tier = chestTierForLevel(playerLevel, rng, highTierChance)
    for (let i = 0; i < chestCount; i += 1) rewards.push({ type: 'chest', tier })
  }

  return { rewards: rewards.filter(r => !isEmptyReward(r)), missedPromise }
}

const PLACEHOLDER_KEYS = [
  ['灵植名', r => r.category === '灵植'],
  ['灵藤名', r => r.itemType === '藤'],
  ['灵果名', r => r.itemType === '果'],
  ['灵花名', r => r.itemType === '花'],
  ['灵叶名', r => r.itemType === '叶'],
  ['灵土名', r => r.itemType === '灵土'],
  ['骨材名', r => r.itemType === '骨材'],
  ['灵木名', r => r.itemType === '灵木'],
  ['宝晶名', r => r.itemType === '宝晶'],
  ['灵材名', r => r.category === '灵材']
]

/** 把 {灵植名} 之类的占位符换成本次实际掉到的物品名 */
export const fillEventText = (text = '', rewards = []) => {
  const items = rewards.filter(reward => reward.type === 'item')
  let out = String(text || '')
  for (const [key, match] of PLACEHOLDER_KEYS) {
    const placeholder = `{${key}}`
    if (!out.includes(placeholder)) continue
    const hit = items.find(match)
    const fallback = key === '灵材名' ? '灵材' : key === '灵植名' ? '灵植' : '材料'
    out = out.split(placeholder).join(hit?.name || fallback)
  }
  // 兜底：清掉任何残留的 {xxx名}
  return out.replace(/\{[^}]*名\}/g, '材料')
}

const REWARD_LABELS = {
  spiritual_stone: '灵石',
  // 2026-11-07 B11-a2：旧「丹方残页」→ 百艺残页（二阶及以上配方拼图 / 首张解锁该艺）
  craft_fragment: '百艺残页'
}

/**
 * 把奖励描述拼成流水账里的「结算」后缀。
 * @param maxEntries 最多列几项（金丹大事件一次 84 槽，条目太多会把流水折成十几行）；
 *   超出时补「等 N 项」，总数仍是全量
 */
export const formatRewardSummary = (rewards = [], { maxEntries = Infinity } = {}) => {
  const rows = (rewards || [])
    .filter(reward => reward && reward.type)
    .map(reward => {
      if (reward.type === 'item') return `${reward.category}【${reward.name}】×${reward.count}`
      if (reward.type === 'qi_art') return `习得《${reward.name}》`
      if (reward.type === 'qi_art_fragment') {
        return `《${reward.name}》残页 +${Math.max(Number(reward.count) || 1, 1)}`
      }
      if (reward.type === 'chest') {
        const tierName = CHEST_TIER_NAMES[clamp(num(reward.tier, 1), 1, 7) - 1]
        return `宝匣（${tierName}阶）×1`
      }
      const label = REWARD_LABELS[reward.type] || reward.type
      return `${label} +${reward.amount}`
    })
  if (rows.length > Math.max(num(maxEntries, Infinity), 1)) {
    const shown = rows.slice(0, Math.max(num(maxEntries, Infinity), 1))
    return [...shown, `等 ${rows.length} 项`].join(' · ')
  }
  return rows.join(' · ')
}

/**
 * 叙事事件的两选一选项：把 `help` 分支的奖励按当前 rng 滚好。
 *
 * ⚠ **只滚 `help` 一支**：离开分支没有奖励。rng 消耗与旧版（结算时滚一次奖励）
 *   完全一致，所以固定种子的断言不会因为加弹窗而漂。
 * @returns {Array<{id,label,text,rewards:Array}>}
 */
export const buildNarrativeOptions = (event, ctx = {}) => {
  const declared = Array.isArray(event?.narrative?.options) ? event.narrative.options : []
  return declared.map(option => {
    if (option.id !== 'help') return { ...option, rewards: [] }
    const { rewards } = resolveEventRewards({
      ...ctx,
      event: { ...event, reward: option.reward || event.reward }
    })
    return { ...option, rewards }
  })
}

/**
 * 一条已结算事件该入账哪些奖励。
 *
 * 叙事事件在纯函数层 `rewards` 是空的 —— 奖励挂在 `narrative.options` 里，
 * 选完（或 20 秒超时自动善意）才入账。离线结算直接用 `autoChoice` 分支。
 */
export const rewardsOfResolution = resolution => {
  if (resolution?.kind === 'narrative' && resolution.narrative) {
    const pick = (resolution.narrative.options || []).find(
      option => option.id === resolution.narrative.autoChoice
    )
    return pick?.rewards || []
  }
  return resolution?.rewards || []
}

/**
 * 结算一个探索事件。
 *
 * @returns {{
 *   kind:'nothing'|'find'|'battle'|'defeat'|'adventure'|'narrative',
 *   category:string, eventId:string, eventName:string, text:string,
 *   rewards:Array, narrative:object|null
 * }}
 *   rewards 是**描述对象**，落账由 store 做；纯函数层不碰 Pinia。
 */
export const rollExploreEvent = ({
  location,
  eventId = null,
  playerLevel = 1,
  knownQiArts = [],
  rng = Math.random,
  tuning = TUNING,
  bonus = {}
} = {}) => {
  const b = exploreBonusOf(bonus)
  if (!location) {
    return {
      kind: 'nothing',
      category: 'nothing',
      eventId: '',
      eventName: '',
      text: '走了半天，一无所获。',
      rewards: [],
      narrative: null
    }
  }

  let event = null
  if (eventId) {
    event = (location.events || []).find(e => e.id === eventId) || null
  } else {
    event = pickExploreEvent(location, rng, b.rare)
  }
  if (!event) {
    return {
      kind: 'nothing',
      category: 'nothing',
      eventId: '',
      eventName: '',
      text: '走了半天，一无所获。',
      rewards: [],
      narrative: null
    }
  }

  const base = { eventId: event.id, eventName: event.name, category: event.category }

  // 战斗：只有 battle 大类且没标 noBattle 才掷胜率
  if (event.category === 'battle' && !event.noBattle) {
    const winChance = battleWinChanceOf(playerLevel, location.minLevel, tuning, b.win)
    if (num(rng(), 0) >= winChance) {
      return {
        ...base,
        kind: 'defeat',
        // 2026-11-26 #2：战败只损失当次事件，不再回城养伤（《探索系统》§八）
        text: '遭遇强敌，重伤败退，调息片刻后继续上路。',
        rewards: [],
        narrative: null
      }
    }
    const { rewards } = resolveEventRewards({ event, location, playerLevel, knownQiArts, rng, tuning, bonus: b })
    return { ...base, kind: 'battle', text: fillEventText(event.text, rewards), rewards, narrative: null }
  }

  // 叙事事件：**不在这里落奖励**（《探索系统》§9.1）。只把两支选项与「相助」分支的
  // 奖励一起交出去，由 store 排队弹窗；玩家选完（或 20 秒超时自动善意）才入账。
  // ⚠ 结算与选择解耦：时钟照走，这里不等待、不暂停。
  if (event.category === 'narrative') {
    const options = buildNarrativeOptions(event, { location, playerLevel, knownQiArts, rng, tuning, bonus: b })
    const helpRewards = options.find(option => option.id === 'help')?.rewards || []
    const prompt = fillEventText(event.text, helpRewards)
    return {
      ...base,
      kind: 'narrative',
      text: prompt,
      rewards: [],
      narrative: {
        autoChoice: event.narrative?.autoChoice || 'help',
        prompt,
        options
      }
    }
  }

  const { rewards, missedPromise } = resolveEventRewards({
    event,
    location,
    playerLevel,
    knownQiArts,
    rng,
    tuning,
    bonus: b
  })
  const rawText = missedPromise && event.textMiss ? event.textMiss : event.text
  const text = fillEventText(rawText, rewards)

  // narrative 已在上面单独 return，这里只剩空包 / 奇遇 / 普通发现
  const kind = event.category === 'nothing' ? 'nothing' : event.category === 'adventure' ? 'adventure' : 'find'

  return {
    ...base,
    kind,
    text,
    rewards,
    narrative: event.narrative ? { ...event.narrative } : null
  }
}

/** 新建一次探索会话（纯数据） */
export const createExplorationSession = ({
  nowSeconds = 0,
  locationId = '',
  tier = 'qi',
  tuning = TUNING,
  bonus = {}
} = {}) => {
  const now = Math.max(num(nowSeconds), 0)
  return {
    active: true,
    locationId,
    /** 会话按哪一段的间隔走（换段时 `advanceExploration` 会重锚，见那里） */
    tier,
    startedAt: now,
    nextEventAt: now + eventIntervalSeconds(tuning, tier, bonus?.speed),
    log: [],
    stats: {
      events: 0,
      wins: 0,
      losses: 0,
      stones: 0,
      items: 0,
      fragments: 0,
      arts: 0,
      chests: 0,
      narratives: 0
    }
  }
}

const appendLog = (log, entry, limit) => [...log, entry].slice(-Math.max(num(limit, 60), 1))

const EMPTY_STATS = Object.freeze({
  events: 0,
  wins: 0,
  losses: 0,
  stones: 0,
  items: 0,
  fragments: 0,
  arts: 0,
  chests: 0,
  narratives: 0
})

/** 老档 stats 可能只有 events/wins/losses：先补键，避免 += undefined 变 NaN */
export const normalizeExplorationStats = (stats = {}) => ({ ...EMPTY_STATS, ...(stats || {}) })

/**
 * 把一批奖励描述累加进 stats，返回新对象。
 *
 * 叙事事件的奖励**不在结算时计入**（玩家还没选），由 store 在选项落地后调用这里。
 */
export const addRewardStats = (stats, rewards = []) => {
  const next = normalizeExplorationStats(stats)
  for (const reward of rewards || []) {
    if (reward.type === 'spiritual_stone') next.stones += reward.amount
    if (reward.type === 'item') next.items += reward.count
    if (reward.type === 'craft_fragment') next.fragments += reward.amount
    // 功法残页与百艺残页共用「残页」计数（探索页只有一栏）
    if (reward.type === 'qi_art_fragment') next.fragments += Math.max(Number(reward.count) || 1, 1)
    if (reward.type === 'qi_art') next.arts += 1
    if (reward.type === 'chest') next.chests += 1
  }
  return next
}

/**
 * 结算结果 → 累计统计。
 *
 * 普通事件一次记 1；**金丹大事件**一次等价 `eventCount` 个旧事件槽，
 * 胜 / 负 / 叙事由期望模型给出（`explorationExpect.resolveCoreBigEvent`）。
 * 口径与离线期望结算一致：`explorationCount` / `eventTriggered` 记的都是**事件槽数**，
 * 不是「结算次数」—— 成就节奏不因为金丹变大事件而变慢。
 */
const addStats = (stats, result) => {
  const next = addRewardStats(stats, result.rewards)
  const count = Math.max(Math.floor(num(result.eventCount, 1)), 1)
  next.events += count
  next.wins += num(result.wins, result.kind === 'battle' ? count : 0)
  next.losses += num(result.losses, result.kind === 'defeat' ? count : 0)
  next.narratives += num(result.narratives, result.kind === 'narrative' ? count : 0)
  return next
}

/**
 * 把探索状态推进到 `toSeconds`。**纯函数**：不读 store、不存档、不碰时钟。
 *
 * @returns {{ state, resolutions, defeated }}
 *   resolutions 是本次补结算的事件列表（按时间正序），store 用它落账/写提示。
 */
export const advanceExploration = (state, toSeconds, ctx = {}, rng = Math.random) => {
  if (!state?.active) return { state, resolutions: [], defeated: false }
  const to = num(toSeconds, 0)
  const tuning = ctx.tuning || TUNING
  const location = ctx.location || locationById(state.locationId)
  const tier = ctx.tier || state.tier || 'qi'
  const b = exploreBonusOf(ctx.bonus)
  const interval = eventIntervalSeconds(tuning, tier, b.speed)
  /**
   * 会话换了境界段（qi → foundation → core）⇒ 旧锚点是按旧间隔定的，**作废重锚**：
   * 否则金丹第一个大事件会拿「2 游戏小时」的等待换 84 槽收益。
   * 老档没有 `tier` 字段：练气 / 筑基间隔不变，只补字段、不动锚点。
   */
  let working = state
  if (state.tier !== tier) {
    const reanchor = tier === 'core' || state.tier === 'core'
    if (reanchor) {
      return {
        state: { ...state, tier, nextEventAt: to + interval },
        resolutions: [],
        defeated: false
      }
    }
    working = { ...state, tier }
  }
  let next = num(state.nextEventAt, to + interval)
  const resolutions = []
  let defeated = false
  let guard = 0
  // 金丹大事件由 `explorationExpect.resolveCoreBigEvent` 注入（期望 + 随机舍入）；
  // 练气 / 筑基仍逐个 `rollExploreEvent`。
  const resolve = typeof ctx.resolveEvent === 'function' ? ctx.resolveEvent : rollExploreEvent

  while (next <= to && guard < num(tuning.maxEventsPerTick, 24)) {
    const result = resolve({
      location,
      playerLevel: ctx.playerLevel,
      knownQiArts: ctx.knownQiArts,
      rng,
      tuning,
      bonus: b
    })
    // 流水账必须带**结算结果**，不能只写「发现一处矿脉」——
    // 玩家得看见这次到底拿到了什么。金丹大事件条目多，只列前 8 项 + 总数。
    const summary = formatRewardSummary(result.rewards, {
      maxEntries: result.kind === 'big' ? 8 : Infinity
    })
    const text = summary ? `${result.text} · ${summary}` : result.text
    resolutions.push({ ...result, at: next, text })

    working = {
      ...working,
      nextEventAt: next + interval,
      log: appendLog(working.log || [], { at: next, kind: result.kind, text }, tuning.logLimit),
      stats: addStats(working.stats, result)
    }

    guard += 1
    // 2026-11-26 #2（《探索系统》§八）：战败只作废当次事件，**不停止探索**。
    //   旧口径是「active = false + 强制回镇守养伤 0.5 天」，已作废；
    //   现在与离线逐窗口路径同口径，`defeated` 只作报表用，不影响后续槽。
    if (result.kind === 'defeat') defeated = true
    next += interval
  }

  return { state: working, resolutions, defeated }
}
