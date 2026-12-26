// 【百艺】—— 数值、配方、扣料与产物的纯函数层（模块七 v2）
//
// v2（B11-a1，2026-11-07）：配方从「凭空生成」改为
//   **真实扣料 → 按轮推进进度条 → 完成后出成品**。
//
// 硬口径（《模块七》§11.2 / §11.5）：
//   · `tier` 是**乡间阶**（配方所在境界段），桂冈亲手做产 **tier + 1**；
//   · 产出种类由 `output.kind` 决定 —— 凡俗（`crafted`）不参与「高一阶」，
//     B2 的「杂物 tier 0 + 30 大子回收」**本批不做**，所以它们仍是 1 阶可回收；
//   · 二阶及以上才要残页（`fragments`），熟练度只作「学高阶配方」的门槛；
//   · 熟练度**只有桂冈亲手制作才涨**，乡间自动不涨（B11-b）。
//
// 数值以《数值真值表》§5.12 为准（2026-12-15 L08 已终审冻结），改动须先过 verify + 重算门槛。
// ⚠ 功法/配方**绝不能放进 inventory.items**：那里任何带 type 的条目都会被
//   `batchSellEquipments` 当成 1 灵石装备卖掉。它们住在 `arts.manuals`。
//
// 带 .js 后缀是刻意的：本文件会被 verify 脚本用 node 直接加载。

import { EQUIPMENT_QUALITIES } from './equipment.js'
import { createItemInstance, itemById, itemsOfCategory } from './items.js'
import { CONSUMABLE_CATEGORIES, stackKeyOf, unitsOf } from './stacks.js'

/** 四艺。顺序也用作 UI 展示顺序 */
export const ARTS = ['alchemy', 'talisman', 'array', 'forge']

/** 中文字典（流水账、主界面勾选、日程都用它，别在视图里另写一份） */
export const ART_LABELS = {
  alchemy: '炼丹',
  talisman: '制符',
  array: '炼阵',
  forge: '炼器'
}

/**
 * 开局就解锁的艺。
 *
 * 口径（《模块解锁方针》§五 / 《模块七》§二）：**炼器开局即送**，
 * 炼丹 / 制符 / 炼阵靠 **入门心得**解锁（#4 批次 2，2026-11-30）。
 * 旧口径「拿到第一张残页即解锁」**已作废** —— 残页池现在按已解锁艺过滤，
 * 拿残页解锁会形成死锁（见 store 的 `learnEntryManual` / `gainRecipeFragment`）。
 */
export const STARTER_ARTS = ['forge']

/**
 * 境界段序号：练气 1 / 筑基 2 / 金丹 3。
 *
 * 配方的 `tier` 是**境界段**（§11.2）：tier 1 的配方练气段就能做、tier 2 要筑基、
 * tier 3 要金丹。**不是**「物品阶」——产物阶 = `tier + 1`（桂冈个人产高一阶）。
 */
export const REALM_TIER_INDEX = { qi: 1, foundation: 2, core: 3 }

/** 配方在当前境界段能不能做（配方阶 ≤ 当前段） */
export const recipeAvailableAtOf = (recipe, realmTier = 'qi') =>
  !!recipe && Number(recipe.tier) <= (REALM_TIER_INDEX[realmTier] || 1)

/** 境界段名（给「筑基后开放」之类的提示用） */
export const RECIPE_REALM_LABELS = { 1: '练气', 2: '筑基', 3: '金丹' }

/** 配方要求的境界段文案 */
export const recipeRealmLabelOf = recipe => RECIPE_REALM_LABELS[Number(recipe?.tier)] || '练气'

// ======================= 消耗品效果（B11-a2 写数值位，a3 生效） =======================
//
// 真正的消耗口在 `runSegment` 的层循环开头（B11-a3，见 `plugins/secretRealm.js`
// 的 `applyConsumableEffectsOf`）。这里负责把「玉髓丹 → 每 5 层气血上限 +25%」这层意思
// 写进物品，UI 与战斗都读它。
//
// ⚠ **`health` 是「生命上限」，不是「回血」**（2026-11-08 拍板）：
//   秘境每层开战前 `applyBuffIds` 都会把全队补满血，层间不继承血量
//   （B10 血量继承已降级 v1.5）——「回血 15%」加在满血队伍上是空效果。
//   所以改成 +maxHealth，和 roguelike buff「气血增加」同口径，立刻可见。

/** 生效范围：每层（符箓）/ 每 5 层（丹药）/ 整趟（阵法） */
export const EFFECT_SCOPES = {
  floor: '每层',
  segment: '每 5 层',
  run: '整趟'
}

/**
 * 效果目标（`health` = 生命上限；老档的 `heal` 走同一档）。
 *
 * ⚠ **`recover` = 回血**（2026-11-17 战斗模型批）：层间自动服用的回血丹专用，
 *   与 `health` 是两回事。别把 `recover` 当成 `heal` 的别名 —— 旧档的 `heal`
 *   已经按「生命上限」存进存档，改语义会让老丹药凭空变强。
 */
export const EFFECT_STAT_LABELS = {
  attack: '攻击',
  defense: '防御',
  speed: '速度',
  health: '气血',
  /** 老档别名，2026-11-08 前存下的丹药带这个 type */
  heal: '气血',
  /** 回血丹：层间自动服用，回**当前**气血（不是上限） */
  recover: '气血',
  enemyAttack: '敌方攻击'
}

/**
 * 效果文案（唯一真源）：
 *   正向   →「每 5 层攻击 +10%」/「每 5 层气血 +15%」
 *   负向   →「整趟敌方攻击 −10%」（用 U+2212 减号，跟 UI 一致）
 */
export const effectTextOf = (effect = {}) => {
  const type = effect?.type
  // 凡俗 / 灵器配方没有 effect —— 返回空串，别显示「+0%」
  if (!type) return ''
  const value = Number(effect?.value) || 0
  const pct = Math.round(Math.abs(value) * 1000) / 10
  // 回血丹（2026-11-17）：动作是「每层自动服 1 粒」，不是「每 5 层 +30% 上限」
  if (type === 'recover') return `每层自动服 1 粒，回气血上限 ${pct}%`
  const scope = EFFECT_SCOPES[effect?.scope] || ''
  const stat = EFFECT_STAT_LABELS[type] || ''
  const sign = value < 0 ? '−' : '+'
  return `${scope}${stat} ${sign}${pct}%`
}

// ======================= 秘境消耗品：分类与库存排序（B11-a3） =======================

/**
 * 三类消耗品（`runSegment` 的槽位名 → 物品 category）。
 * 槽位名刻意不用「丹药」当键：代码里一直是 ASCII 键，中文只出现在 UI。
 */
export const CONSUMABLE_KINDS = {
  potion: '丹药',
  talisman: '符箓',
  array: '阵法'
}

export const CONSUMABLE_KIND_LABELS = {
  potion: '丹药',
  talisman: '符箓',
  array: '阵法'
}

/**
 * 物品 category → 槽位名；不是**可配置槽位**的消耗品返回 null。
 *
 * ⚠ 回血丹（`effect.type === 'recover'`）**不进三个槽位**（2026-11-17 战斗模型批）：
 *   它是层间自动服用的，不占「每 5 层 1 粒」的丹药槽。它在 `secretRealmHealStock`
 *   里单独成一份库存，见 `plugins/secretRealm.js` 的 `consumeHealPillsOf`。
 */
export const consumableKindOf = item => {
  if (item?.effect?.type === 'recover') return null
  const category = item?.category
  for (const [kind, label] of Object.entries(CONSUMABLE_KINDS)) {
    if (category === label) return kind
  }
  return null
}

// ⚠ 惰性建表：这段代码在 `RECIPES` 定义之前，直接 `new Map(RECIPES…)` 会撞 TDZ。
let RECIPE_INDEX = null
const recipeIndexOf = id => {
  if (!RECIPE_INDEX) RECIPE_INDEX = new Map(RECIPES.map((recipe, index) => [recipe.id, index]))
  return RECIPE_INDEX.has(id) ? RECIPE_INDEX.get(id) : Number.MAX_SAFE_INTEGER
}

/**
 * 库存排序（默认 = 高阶优先）。
 *
 * 规则：**阶降序 → 配方表顺序 → id**。
 * 玩家在整备页调过顺序的，`order` 里按位置优先；不在 `order` 里的（新做出来的配方）
 * 按默认序排在后面 —— 所以加新配方不会打乱玩家已排好的顺序。
 *
 * @param {Array} entries [{ itemId, baseId, name, tier, count, effect }]
 * @param {string[]} order  玩家保存的 baseId 顺序（可空）
 */
export const sortConsumableStock = (entries = [], order = []) => {
  const rank = new Map((order || []).map((id, index) => [id, index]))
  const defaultRank = entry => Number(entry?.tier) || 0
  return [...entries].sort((a, b) => {
    const ra = rank.has(a.baseId) ? rank.get(a.baseId) : Infinity
    const rb = rank.has(b.baseId) ? rank.get(b.baseId) : Infinity
    if (ra !== rb) return ra - rb
    if (defaultRank(a) !== defaultRank(b)) return defaultRank(b) - defaultRank(a)
    const ia = recipeIndexOf(a.baseId)
    const ib = recipeIndexOf(b.baseId)
    if (ia !== ib) return ia - ib
    return String(a.baseId).localeCompare(String(b.baseId))
  })
}

/**
 * 把「现存配方」和「存档顺序」合并成一份可直接展示的 id 序列表。
 * 存档里有但不存在的 id 丢掉；现存但存档没列的按默认规则插到末尾。
 */
export const normalizeConsumableOrder = (entries = [], order = []) => {
  const present = new Set(entries.map(entry => entry.baseId))
  const kept = (order || []).filter(id => present.has(id))
  const seen = new Set(kept)
  for (const entry of sortConsumableStock(entries, kept)) {
    if (!seen.has(entry.baseId)) {
      seen.add(entry.baseId)
      kept.push(entry.baseId)
    }
  }
  return kept
}

/** 调参集中在这里 */
export const TUNING = {
  /** 每轮 45 分钟（设计《日常循环》§2.1）。也是进度条的步长 */
  durationSeconds: 45 * 60,
  /** 体力按小时扣 */
  staminaPerHour: { alchemy: 5, talisman: 5, array: 6, forge: 6 },
  /**
   * 精力是**每个百艺每天扣一次**，不是每轮扣。
   * 设计场景 B（2 百艺）= 30 + 35 = 65/天；场景 C（4 百艺）= 130/天。
   */
  focusPerDay: { alchemy: 30, talisman: 30, array: 35, forge: 35 },
  /**
   * 熟练度**五档**（《模块七》§四，2026-11-20 定稿）。`threshold` 是**一阶配方**的门槛。
   *
   * 经验 = 桂冈亲手完成的轮数按配方阶折算（1 / 3 / 9），门槛按阶 ×3 / ×9
   * ⇒ **每个阶内都是 5,000 轮到宗师**（见 `proficiencyCoefOf`）。
   * 等级用**正在炼的配方的阶**查表，跨阶不换算 —— 刚进新阶显示回落 = 预期行为。
   *
   * `timeReduction` 缩短的是**所需总时长**，不是每轮收益 —— 45 分钟是日循环的
   * 最小步长，本轮没法再拆。所以 1 轮配方在宗师下仍是 1 轮，
   * 但 4 轮的高阶配方会变成 2 轮。
   *
   * `quality` = 桂冈亲手产出的成色权重（不出下品；乡间自动恒「中」，不走这里）。
   * `feedback` = 「道法万物」反哺率（§五），每日 3 游戏小时封顶、四艺合计。
   */
  proficiency: [
    { key: 'xin', name: '新手', threshold: 0, timeReduction: 0, feedback: 0, quality: { 中: 1 } },
    { key: 'shu', name: '熟练', threshold: 100, timeReduction: 0, feedback: 0, quality: { 中: 1 } },
    {
      key: 'jing',
      name: '精通',
      threshold: 500,
      timeReduction: 0.1,
      feedback: 0.1,
      quality: { 中: 0.9, 上: 0.1 }
    },
    {
      key: 'da',
      name: '大师',
      threshold: 2000,
      timeReduction: 0.25,
      feedback: 0.25,
      quality: { 中: 0.75, 上: 0.22, 极: 0.03 }
    },
    {
      key: 'zong',
      name: '宗师',
      threshold: 5000,
      timeReduction: 0.5,
      feedback: 0.5,
      quality: { 中: 0.6, 上: 0.32, 极: 0.08 }
    }
  ],
  /** 反哺每日上限（**游戏小时等效，四艺合计**）——《模块七》§五 */
  feedbackDailyCapHours: 3,
  /**
   * **消耗品**成色系数（2026-11-20 用户拍板）。
   *
   * 装备走 `EQUIPMENT_QUALITIES[x].statMod`（1.0 / 1.5 / 2.0 / 2.5），
   * 消耗品吃的是**效果百分比**，用独立一套轻系数，别混用。
   */
  consumableQualityCoef: { 下: 1, 中: 1, 上: 1.15, 极: 1.3 },
  /**
   * 二阶及以上配方的残页数（《百艺配方设计方针》v0.3 §6.2，2026-11-28 拍板）：
   * **二阶 5 张 / 三阶 8 张**。旧口径「5 × 阶」（10 / 15）已作废。
   */
  fragmentsByTier: { 2: 5, 3: 8 },
  /**
   * 在研加权（#4 批次 2，2026-11-30 拍板）：残页 **50%** 落在在研配方；
   * 同艺连续 **10 次**没落中（第 11 次）强制命中。真源《百艺配方设计方针》§6.2。
   */
  fragmentFocusChance: 0.5,
  fragmentFocusPity: 10,
  /**
   * 制作心得（§6.3）：每 **20 个实际产出批** → 1 张该艺残页。
   * 只算桂冈亲手（`advanceArtRound` / 离线 `advanceArtDays` 的完成批），
   * 缺料空转与乡间自动都不算。先固定 20，不按配方阶加权。
   */
  craftInsightEvery: 20
}

/** 开局功法。放在 `arts.manuals` 的工厂默认值里，老档经 deepMerge 同样获得 */
export const STARTER_MANUALS = [
  { id: 'xiao_forging_1', name: '萧氏炼器基础卷一', art: 'forge', tier: '1下' }
]

/**
 * **入门心得**（#4 批次 2，2026-11-30 拍板 A2）—— 解锁百艺的唯一道具。
 *
 * 口径：
 *   · 练气 / 筑基 / 金丹 的首通图各给一张（炼器开局送，没有心得）；
 *   · **直接解锁、不入包**（写 `arts.manuals` + 置 `unlockedArts`），所以它不是物品；
 *   · **老档不追溯补发**：2026-12-02 起改为该图**累计结算 30 个探索事件**后发
 *     （`ENTRY_MANUAL_EVENT_THRESHOLD`，在线 / 离线都累计）；走过但没满 30 槽的图，
 *     再探索即可；老档缺的艺走飞鹰阁兜底（每周限 1 本）。
 *
 * 首通图（2026-11-30 已核 minLevel）：长岭乡外 1 / 一线天峡谷 11 / 炼石废墟 17。
 * `locationId` 是探索图 id，**不是** minLevel —— 改图 id 时这里要一起改。
 */
export const ART_ENTRY_MANUALS = {
  alchemy: { id: 'entry_manual_alchemy', name: '青囊丹经', art: 'alchemy', locationId: 'changling_xiangwai' },
  talisman: { id: 'entry_manual_talisman', name: '灵符初解', art: 'talisman', locationId: 'qingshi_gudao' },
  array: { id: 'entry_manual_array', name: '阵道入门', art: 'array', locationId: 'kugu_zhanchang' }
}

export const entryManualOf = art => ART_ENTRY_MANUALS[art] || null

/**
 * 某张探索图**累计结算多少个事件**后才发入门心得（2026-12-02）。
 *
 * 旧口径「第一次进图（首通）就发」太快 —— 玩家还没看懂探索在干什么，炼丹/制符/炼阵
 * 就已经解锁了。改为在该图累计结算 **30 个事件槽**后发（练气约 2.5 游戏天 ≈ 4 现实分钟；
 * 金丹大事件一次算 84 槽，所以高段图仍是一次大事件即达）。
 */
export const ENTRY_MANUAL_EVENT_THRESHOLD = 30

/** 某张探索图给哪本入门心得（没有就是 null） */
export const entryManualForLocationOf = locationId =>
  Object.values(ART_ENTRY_MANUALS).find(manual => manual.locationId === locationId) || null

/**
 * 配方阶 → 熟练度系数：一阶 1 / 二阶 3 / 三阶 9（= 3^(阶−1)）。
 * 经验与门槛走**同一个系数** ⇒ 每个阶内都是 5,000 轮到宗师。
 */
export const proficiencyCoefOf = tier => 3 ** (Math.min(Math.max(Math.floor(Number(tier) || 1), 1), 4) - 1)

/** 熟练度档位对象（传**累计经验**与**配方阶**） */
export const proficiencyOf = (exp, tier = 1) => {
  const n = Math.max(0, Number(exp) || 0)
  const coef = proficiencyCoefOf(tier)
  let rank = TUNING.proficiency[0]
  for (const item of TUNING.proficiency) if (n >= item.threshold * coef) rank = item
  return rank
}

/** 熟练度档位下标（0 新手 / 1 熟练 / 2 精通 / 3 大师 / 4 宗师） */
export const proficiencyIndexOf = (exp, tier = 1) =>
  TUNING.proficiency.findIndex(r => r.key === proficiencyOf(exp, tier).key)

/** 旧名保留：UI / 调用点都读 `proficiencyIndex`，口径同 `proficiencyIndexOf` */
export const proficiencyIndex = (exp, tier = 1) => proficiencyIndexOf(exp, tier)

/**
 * **图纸门槛**用的档位下标：一律按**一阶表**查（§11.5 的轮数是一阶等价轮数）。
 *
 * 为什么不用配方自己的阶：二阶配方正是涨二阶经验的唯一来源 —— 按自身阶查会死锁。
 * 与「出货成色 / 降耗时」用**当前配方阶**查表是两回事，别合并。
 */
export const recipeGateIndexOf = exp => proficiencyIndexOf(exp, 1)

/**
 * 熟练度视图（UI 与门槛判定共用）：当前档 / 下一档 / 进度 / 本阶每轮经验。
 *
 * @param {number} exp 累计经验（旧档迁移后已是加权值）
 * @param {number} tier **正在炼的配方的阶**（换阶显示回落 = 预期行为）
 */
export const proficiencyViewOf = (exp, tier = 1) => {
  const t = Math.min(Math.max(Math.floor(Number(tier) || 1), 1), 4)
  const coef = proficiencyCoefOf(t)
  const n = Math.max(0, Number(exp) || 0)
  const index = proficiencyIndexOf(n, t)
  const rank = TUNING.proficiency[index]
  const next = TUNING.proficiency[index + 1] || null
  const base = rank.threshold * coef
  const need = next ? next.threshold * coef : base
  return {
    exp: n,
    tier: t,
    coef,
    index,
    rank,
    next,
    need,
    ratio: next ? Math.min(1, Math.max(0, (n - base) / Math.max(1, need - base))) : 1
  }
}

/**
 * 桂冈亲手产出的成色 roll（《模块七》§四表；乡间自动恒「中」，**不要**调这里）。
 * 权重顺序固定（中 → 上 → 极），同一 rng 序列可复现。
 *
 * `qualityBonus`（词条 v2 · M4 第 7 批 `u_art_quality_<art>`）：把「上 / 极」权重
 * 乘 `(1 + bonus)`，「中」补足差额使总和恒 1（若非「中」已超过 1 则等比压回）；
 * 不额外消费 rng、不产生「下品」，缺省 0 时逐位保持旧行为。
 */
export const rollQualityOf = (rankIndex, rng = Math.random, qualityBonus = 0) => {
  const index = Math.min(
    Math.max(Math.floor(Number(rankIndex) || 0), 0),
    TUNING.proficiency.length - 1
  )
  const table = TUNING.proficiency[index]?.quality || { 中: 1 }
  const entries = Object.entries(table)
  const bonus = Math.max(Number(qualityBonus) || 0, 0)
  let weights = entries
  if (bonus > 0) {
    const lifted = entries.map(([quality, weight]) =>
      quality === '中' ? [quality, Number(weight)] : [quality, Number(weight) * (1 + bonus)]
    )
    const nonMid = lifted.reduce((sum, [quality, w]) => sum + (quality === '中' ? 0 : w), 0)
    const scale = nonMid > 1 ? 1 / nonMid : 1
    const mid = Math.max(0, 1 - nonMid)
    weights = lifted.map(([quality, w]) =>
      quality === '中' ? [quality, mid] : [quality, w * scale]
    )
  }
  let r = Math.max(0, Math.min(0.999999, Number(rng()) || 0))
  for (const [quality, weight] of weights) {
    if (r < weight) return quality
    r -= weight
  }
  return weights[weights.length - 1][0]
}

/** 消耗品成色系数（中 = 1，上 = 1.15，极 = 1.3；未知成色按中） */
export const consumableQualityCoefOf = quality =>
  TUNING.consumableQualityCoef[quality] ?? TUNING.consumableQualityCoef['中']

/** 学某条配方需要的残页数（凡俗与一阶 = 0；二阶 5 / 三阶 8） */
export const fragmentsNeededOf = recipe =>
  Number(recipe?.tier) >= 2 ? TUNING.fragmentsByTier[Number(recipe.tier)] || 0 : 0

/**
 * **一批出几件**（2026-11-28 用户拍板「增加符箓 / 丹药每次产量」）。
 *
 * 只作用于**桂冈亲手**；乡间自动仍按「每级每天 1 件」的产能口径走
 * （`estate.AUTO_ART_LINES`，别在两处同时乘）。料按**批**扣、不按件扣。
 */
export const outputCountOf = recipe => Math.max(1, Math.floor(Number(recipe?.outputCount) || 1))

/**
 * 残页在宝匣里挂在第几阶（宝匣最多 7 阶）。
 * 对齐功法残页的既有映射（`ART_FRAGMENT_ITEM_TIER`），别另编一套。
 */
export const RECIPE_FRAGMENT_CHEST_TIER = { 2: 3, 3: 5, 4: 6 }

export const recipeFragmentChestTierOf = recipe =>
  RECIPE_FRAGMENT_CHEST_TIER[Number(recipe?.tier) || 0] || 7

export const recipeFragmentNameOf = recipe => `${recipe?.name || ''}残页`

/**
 * 还没学会、且需要残页的配方（宝匣 / 探索 / 秘境的残页池）。
 *
 * P62 第三刀（2026-11-15）：离线重放里每掉一次残页就要调一次（探索/秘境逐事件）。
 * 原来每次都把**整张配方表**过一遍 `fragmentsNeededOf` + 现建一个 Set；
 * 现在① 只筛一次的「需要残页的配方」静态池，② 结果按 `knownRecipes` 的**数组身份 + 长度**缓存
 *    —— `knownRecipes` 只会 `push`（学会新配方），长度变了就重算；整个数组被替换时
 *    WeakMap 天然换键，不会读到旧结果。
 *
 * ⚠ 返回的是**缓存里的同一个数组**，调用方只读不排序 / 不改。（现有调用方都是 filter。）
 */
let FRAGMENT_RECIPES = null
const UNLEARNED_CACHE = new WeakMap()

export const unlearnedFragmentRecipesOf = (knownRecipes = []) => {
  if (!FRAGMENT_RECIPES) {
    FRAGMENT_RECIPES = RECIPES.filter(recipe => fragmentsNeededOf(recipe) > 0)
  }
  const list = Array.isArray(knownRecipes) ? knownRecipes : []
  const cached = UNLEARNED_CACHE.get(list)
  if (cached && cached.len === list.length) return cached.recipes
  const known = new Set(list)
  const recipes = FRAGMENT_RECIPES.filter(recipe => !known.has(recipe.id))
  UNLEARNED_CACHE.set(list, { len: list.length, recipes })
  return recipes
}

/**
 * 残页**来源**（#4 批次 2）：决定按哪张路由表抽艺。
 *   · `exploration` / `secret`：按**段**（练气 / 筑基 / 金丹）路由；
 *   · `chest`：按**宝匣阶**路由（与 `RECIPE_FRAGMENT_CHEST_TIER` 同一条线）；
 *   · `insight`：制作心得，跟着**正在做的艺**（与段无关）。
 */
export const FRAGMENT_SOURCES = ['exploration', 'secret', 'chest', 'insight']

/**
 * 段内掉哪些艺的残页（A1 路由表，2026-11-30 拍板）：
 *   练气 炼丹 / 制符 / 炼器 · 筑基 四条全开 · 金丹 炼丹 / 炼阵 / 炼器。
 * **段内所有图一样**（不绑图，消灭「去哪刷」决策）；炼器从练气段就出现。
 */
export const FRAGMENT_ARTS_BY_SEGMENT = {
  qi: ['alchemy', 'talisman', 'forge'],
  foundation: ['alchemy', 'talisman', 'array', 'forge'],
  core: ['alchemy', 'array', 'forge']
}

/**
 * 段内能拿到的配方阶 = **本段 + 下一段**（2026-11-30 归档说明 §二修正）：
 * 一阶配方免残页，残页只服务二阶 / 三阶配方 ⇒
 *   练气 = 二阶 · 筑基 = 二阶 + 三阶 · 金丹 = 三阶。
 *
 * ⚠ 这里的「段」是**玩家所在境界段**，不是 `recipe.tier` 的字面值 ——
 *   练气玩家拿的是**二阶**配方残页（学会后筑基才能做）。
 */
export const FRAGMENT_TIERS_BY_SEGMENT = {
  qi: [2],
  foundation: [2, 3],
  core: [3]
}

/**
 * 残页候选池（单一真源，按来源 / 段 / 宝匣阶过滤）。
 *
 * 三条过滤：
 *   ① **按已解锁艺** —— 没入门的艺不掉它的残页（否则新解锁模型不生效）；
 *   ② 探索 / 秘境按段的路由表；宝匣按 `RECIPE_FRAGMENT_CHEST_TIER` **精确匹配**本箱阶；
 *   ③ 制作心得只抽 `art` 指定的那门艺。
 */
export const fragmentPoolOf = ({
  knownRecipes = [],
  realmTier = 'qi',
  source = 'exploration',
  chestTier = 0,
  unlockedArts = ARTS,
  art = ''
} = {}) => {
  const seg = FRAGMENT_TIERS_BY_SEGMENT[realmTier] ? realmTier : 'qi'
  const tierList = FRAGMENT_TIERS_BY_SEGMENT[seg]
  const artList = source === 'insight' ? (art ? [art] : []) : FRAGMENT_ARTS_BY_SEGMENT[seg]
  const unlocked = new Set(Array.isArray(unlockedArts) ? unlockedArts : ARTS)
  const all = unlearnedFragmentRecipesOf(knownRecipes)
  return all.filter(recipe => {
    if (!unlocked.has(recipe.art)) return false
    if (source === 'chest') return recipeFragmentChestTierOf(recipe) === Number(chestTier)
    if (!artList.includes(recipe.art)) return false
    return tierList.includes(Number(recipe.tier))
  })
}

/** 候选池按艺分组（`{ alchemy: [recipe…], … }`，只保留非空的艺） */
export const fragmentPoolsByArtOf = (opts = {}) => {
  const pools = {}
  for (const recipe of fragmentPoolOf(opts)) {
    if (!pools[recipe.art]) pools[recipe.art] = []
    pools[recipe.art].push(recipe)
  }
  return pools
}

/**
 * 随机抽一条「该掉残页的配方」+ 在研加权。
 *
 * 流程：
 *   1. 按来源路由出「艺 → 池」（空池的艺不参与）；
 *   2. 选艺：`insight` 固定为正在做的艺，其余在候选艺里**均分**；
 *   3. 在研：该艺有在研配方时，**50%** 落到它；连续 10 次没落中 ⇒ 第 11 次必出；
 *   4. 没在研 / 没落中 → 在**其余**配方里均分（池里只有它一条时仍出它）。
 *
 * @returns {{ recipe:object, art:string, hasFocus:boolean, focusHit:boolean } | null}
 *   `null` = 路由后池空（该段已全学 / 艺都没解锁），调用方把这条奖励丢掉。
 */
export const pickFragmentRecipeOf = ({
  knownRecipes = [],
  rng = Math.random,
  source = 'exploration',
  realmTier = 'qi',
  chestTier = 0,
  unlockedArts = ARTS,
  art = '',
  focusByArt = {},
  pityByArt = {}
} = {}) => {
  const pools = fragmentPoolsByArtOf({ knownRecipes, realmTier, source, chestTier, unlockedArts, art })
  const arts = ARTS.filter(a => (pools[a] || []).length)
  if (!arts.length) return null
  // 制作心得固定在本艺；该艺池空时退回均分（不让心得奖励凭空消失）
  const pickedArt =
    art && (pools[art] || []).length
      ? art
      : arts[Math.min(Math.floor(rng() * arts.length), arts.length - 1)]
  const pool = pools[pickedArt]
  const focusId = focusByArt?.[pickedArt] || ''
  const focus = focusId ? pool.find(recipe => recipe.id === focusId) || null : null
  const pity = Math.max(0, Number(pityByArt?.[pickedArt]) || 0)

  let recipe = null
  let focusHit = false
  if (focus) {
    // 硬保底第 11 次必出；否则 50%（`||` 短路，保底时不消耗 rng）
    if (pity >= TUNING.fragmentFocusPity || rng() < TUNING.fragmentFocusChance) {
      recipe = focus
      focusHit = true
    }
  }
  if (!recipe) {
    const others = focus ? pool.filter(item => item.id !== focus.id) : pool
    const list = others.length ? others : pool
    recipe = list[Math.min(Math.floor(rng() * list.length), list.length - 1)]
  }
  return { recipe, art: pickedArt, hasFocus: !!focus, focusHit }
}

/**
 * 配方总表（39 条，《百艺配方设计方针》v0.3 §五，2026-11-28 校准后并入）。
 * 炼丹 9 / 制符 9 / 炼阵 9 / 炼器 12（凡俗 3 + 核心 9）。
 *
 * 凡俗（`output.kind: 'crafted'`）：三件金饰，产物仍是 `category: 'crafted'`。
 *   它们同时是家族工作「工坊匠人」的产出模板（`buildCraftedItem`），**别删 id**。
 *   阶位写 1（不是 0）：B2 的「杂物 tier 0 + 30 大子回收」是另一件事，本批不做，
 *   所以它们仍走灵石的回收口（2 灵石/件），不然就是静默的收益减少。
 * 灵器（`output.kind: '灵器'`）：`output.baseId` 指向物品池底材，桂冈亲手做产**同系列高一阶**灵器；
 *   没有同系列下一阶时由 `upgradedBaseOf` 原地升阶。
 *
 * **`outputCount` = 一批出几件**：只有丹药（5）/ 符箓（10）/ 回血丹（10）写，
 * 缺省 1（阵法 / 炼器 / 凡俗）。只压**桂冈亲手**的产线（见 `outputCountOf`）。
 *
 * ⚠ `inputs[].type` 对应物品池的 `type`（金属 / 宝晶 / 叶 / 藤 / 骨材 / 灵土…），
 *   不是 `category`。匹配规则见 `planMaterialsOf`。
 */
export const RECIPES = [
  // ---------- 凡俗（v1 的萧氏炼器基础，产物是 crafted） ----------
  {
    id: 'su_jin_ring',
    name: '素金戒指',
    art: 'forge',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [{ type: '金属', count: 2 }],
    output: { kind: 'crafted' },
    // 旧字段保留：`buildCraftedItem` 还按它生成凡俗产物
    slot: 'accessory',
    stats: { attack: 3 }
  },
  {
    id: 'jin_zan',
    name: '金簪',
    art: 'forge',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [{ type: '金属', count: 2 }],
    output: { kind: 'crafted' },
    slot: 'head',
    stats: { defense: 2, health: 20 }
  },
  {
    id: 'jin_chai',
    name: '金钗',
    art: 'forge',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [{ type: '金属', count: 2 }],
    output: { kind: 'crafted' },
    slot: 'head',
    stats: { defense: 2, health: 20, speed: 1 }
  },
  // ---------- 灵器（配方阶 = 底材阶，个人产**同系列高一阶**） ----------
  // 练气段：产二阶
  {
    id: 'forge_huiguang',
    name: '辉光剑',
    art: 'forge',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [
      { type: '金属', count: 2 },
      { type: '宝晶', count: 1 }
    ],
    output: { kind: '灵器', baseId: 'huiguang_1' }
  },
  {
    id: 'forge_lingteng',
    name: '灵藤木盾',
    art: 'forge',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [
      { type: '金属', count: 1 },
      { type: '宝晶', count: 2 }
    ],
    output: { kind: '灵器', baseId: 'lingteng_shield' }
  },
  {
    id: 'forge_crown',
    name: '青玉冠',
    art: 'forge',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [
      { type: '金属', count: 1 },
      { type: '宝晶', count: 2 }
    ],
    output: { kind: '灵器', baseId: 'crown_qingyu' }
  },
  // 筑基段：产三阶
  {
    id: 'forge_xuanbing_2',
    name: '月影玄冰剑',
    art: 'forge',
    tier: 2,
    rounds: 2,
    skill: 0,
    inputs: [
      { type: '金属', count: 3 },
      { type: '宝晶', count: 2 }
    ],
    output: { kind: '灵器', baseId: 'xuanbing_2' }
  },
  {
    id: 'forge_taotie_2',
    name: '饕餮纹白玉牌',
    art: 'forge',
    tier: 2,
    rounds: 2,
    skill: 0,
    inputs: [
      { type: '金属', count: 2 },
      { type: '宝晶', count: 3 }
    ],
    output: { kind: '灵器', baseId: 'taotie_white_2' }
  },
  {
    id: 'forge_crown_zixia',
    name: '紫霞冠',
    art: 'forge',
    tier: 2,
    rounds: 3,
    skill: 0,
    inputs: [
      { type: '金属', count: 2 },
      { type: '宝晶', count: 3 }
    ],
    output: { kind: '灵器', baseId: 'crown_zixia' }
  },
  // 金丹段：产四阶
  {
    id: 'forge_xuanbing_3',
    name: '极寒玄冰剑',
    art: 'forge',
    tier: 3,
    rounds: 3,
    skill: 0,
    inputs: [
      { type: '金属', count: 4 },
      { type: '宝晶', count: 3 }
    ],
    output: { kind: '灵器', baseId: 'xuanbing_3' }
  },
  {
    id: 'forge_houtu_3',
    name: '厚土镜',
    art: 'forge',
    tier: 3,
    rounds: 4,
    skill: 0,
    inputs: [
      { type: '金属', count: 3 },
      { type: '宝晶', count: 4 }
    ],
    output: { kind: '灵器', baseId: 'houtu_3' }
  },
  {
    id: 'forge_crown_taotie',
    name: '饕餮纹金冠',
    art: 'forge',
    tier: 3,
    rounds: 4,
    skill: 0,
    inputs: [
      { type: '金属', count: 4 },
      { type: '宝晶', count: 3 }
    ],
    output: { kind: '灵器', baseId: 'crown_taotie' }
  },

  // ==================== 炼丹（9 条）====================
  // 料是灵植：草 / 花 / 树 / 果（果在物品池里是 `灵材`，匹配只看 `type`，见 planMaterialsOf）。
  // 产量：普通丹药 5 粒/批、回血丹 10 粒/批（`outputCount`）。
  {
    id: 'alchemy_huixue',
    name: '回血丹',
    art: 'alchemy',
    tier: 1,
    rounds: 1,
    skill: 0,
    outputCount: 10,
    inputs: [{ type: '草', count: 1 }],
    output: { kind: '丹药' },
    effect: { type: 'recover', value: 0.3, scope: 'floor' },
    desc: '秘境与击杀任务中每层自动服 1 粒，回气血上限 30%。'
  },
  {
    id: 'alchemy_juqi',
    name: '回气丹',
    art: 'alchemy',
    tier: 1,
    rounds: 1,
    skill: 0,
    outputCount: 5,
    inputs: [
      { type: '草', count: 2 },
      { type: '果', count: 1 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'attack', value: 0.1, scope: 'segment' },
    desc: '秘境中每跨过 5 层，全队攻击 +10%。'
  },
  {
    id: 'alchemy_ningshen',
    name: '清心丹',
    art: 'alchemy',
    tier: 1,
    rounds: 2,
    skill: 0,
    outputCount: 5,
    inputs: [
      { type: '花', count: 2 },
      { type: '树', count: 1 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'defense', value: 0.1, scope: 'segment' },
    desc: '秘境中每跨过 5 层，全队防御 +10%。'
  },
  {
    id: 'alchemy_yusui',
    name: '玉髓丹',
    art: 'alchemy',
    tier: 2,
    rounds: 2,
    skill: 0,
    outputCount: 5,
    inputs: [
      { type: '花', count: 3 },
      { type: '果', count: 2 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'health', value: 0.25, scope: 'segment' },
    desc: '秘境中每跨过 5 层，全队气血上限 +25%。'
  },
  {
    id: 'alchemy_xuanyuan',
    name: '玄元丹',
    art: 'alchemy',
    tier: 2,
    rounds: 3,
    skill: 0,
    outputCount: 5,
    inputs: [
      { type: '草', count: 3 },
      { type: '花', count: 2 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'attack', value: 0.2, scope: 'segment' },
    desc: '秘境中每跨过 5 层，全队攻击 +20%。'
  },
  {
    id: 'alchemy_yangyuan',
    name: '养元丹',
    art: 'alchemy',
    tier: 2,
    rounds: 2,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '草', count: 2 },
      { type: '花', count: 1 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'recover', value: 0.35, scope: 'floor' },
    desc: '秘境与击杀任务中每层自动服 1 粒，回气血上限 35%。'
  },
  {
    id: 'alchemy_xuling',
    name: '续灵丹',
    art: 'alchemy',
    tier: 3,
    rounds: 3,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '草', count: 3 },
      { type: '花', count: 2 },
      { type: '果', count: 1 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'recover', value: 0.4, scope: 'floor' },
    desc: '秘境与击杀任务中每层自动服 1 粒，回气血上限 40%。'
  },
  {
    id: 'alchemy_jiuzhuan',
    name: '九转丹',
    art: 'alchemy',
    tier: 3,
    rounds: 4,
    skill: 0,
    outputCount: 5,
    inputs: [
      { type: '草', count: 4 },
      { type: '花', count: 3 },
      { type: '果', count: 2 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'attack', value: 0.3, scope: 'segment' },
    desc: '秘境中每跨过 5 层，全队攻击 +30%。'
  },
  {
    id: 'alchemy_taiqing',
    name: '太清丹',
    art: 'alchemy',
    tier: 3,
    rounds: 4,
    skill: 0,
    outputCount: 5,
    inputs: [
      { type: '花', count: 4 },
      { type: '树', count: 3 },
      { type: '果', count: 2 }
    ],
    output: { kind: '丹药' },
    effect: { type: 'defense', value: 0.25, scope: 'segment' },
    desc: '秘境中每跨过 5 层，全队防御 +25%。'
  },

  // ==================== 制符（9 条，10 张/批）====================
  // ⚠ 设计写的是「叶 + 藤 + 妖兽」，但**物品池里没有「妖兽材料」这个 type**
  //   （灵兽是灵宠，不是材料），所以本批只用叶 / 藤。加妖兽材料要动物品池，另批。
  {
    id: 'talisman_jifeng',
    name: '疾风符',
    art: 'talisman',
    tier: 1,
    rounds: 1,
    skill: 0,
    outputCount: 10,
    inputs: [{ type: '叶', count: 2 }],
    output: { kind: '符箓' },
    effect: { type: 'speed', value: 0.1, scope: 'floor' },
    desc: '秘境中每层全队速度 +10%。'
  },
  {
    id: 'talisman_jingang',
    name: '金刚符',
    art: 'talisman',
    tier: 1,
    rounds: 1,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 1 },
      { type: '藤', count: 2 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'defense', value: 0.15, scope: 'floor' },
    desc: '秘境中每层全队防御 +15%。'
  },
  {
    id: 'talisman_pofeng',
    name: '破锋符',
    art: 'talisman',
    tier: 1,
    rounds: 2,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 2 },
      { type: '藤', count: 1 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'attack', value: 0.15, scope: 'floor' },
    desc: '秘境中每层全队攻击 +15%。'
  },
  {
    id: 'talisman_shenxing',
    name: '神行符',
    art: 'talisman',
    tier: 2,
    rounds: 2,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 3 },
      { type: '藤', count: 2 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'speed', value: 0.2, scope: 'floor' },
    desc: '秘境中每层全队速度 +20%。'
  },
  {
    id: 'talisman_pojun',
    name: '破军符',
    art: 'talisman',
    tier: 2,
    rounds: 3,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 2 },
      { type: '藤', count: 3 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'attack', value: 0.25, scope: 'floor' },
    desc: '秘境中每层全队攻击 +25%。'
  },
  {
    id: 'talisman_luanshen',
    name: '乱神符',
    art: 'talisman',
    tier: 2,
    rounds: 2,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 3 },
      { type: '藤', count: 2 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'enemyAttack', value: -0.15, scope: 'floor' },
    desc: '秘境中每层敌方攻击 −15%。'
  },
  {
    id: 'talisman_tianfeng',
    name: '天风速符',
    art: 'talisman',
    tier: 3,
    rounds: 3,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 4 },
      { type: '藤', count: 3 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'speed', value: 0.3, scope: 'floor' },
    desc: '秘境中每层全队速度 +30%。'
  },
  {
    id: 'talisman_potian',
    name: '破天符',
    art: 'talisman',
    tier: 3,
    rounds: 4,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 3 },
      { type: '藤', count: 4 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'attack', value: 0.35, scope: 'floor' },
    desc: '秘境中每层全队攻击 +35%。'
  },
  {
    id: 'talisman_zhenmo',
    name: '镇魔符',
    art: 'talisman',
    tier: 3,
    rounds: 4,
    skill: 0,
    outputCount: 10,
    inputs: [
      { type: '叶', count: 4 },
      { type: '藤', count: 3 }
    ],
    output: { kind: '符箓' },
    effect: { type: 'enemyAttack', value: -0.25, scope: 'floor' },
    desc: '秘境中每层敌方攻击 −25%。'
  },

  // ==================== 炼阵（9 条）====================
  // 一阶只用灵土 / 宝晶（练气段就有）；二阶起才吃骨材（物品池骨材最低二阶）。
  // 2026-11-28 补上一阶三条后，**炼阵不再需要「熟练度门槛豁免」** ——
  // 有了一阶练习配方，三阶的「大师」门就能靠亲手制作达到（旧死锁理由已消失）。
  {
    id: 'array_xiaojuling',
    name: '小聚灵阵',
    art: 'array',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [{ type: '灵土', count: 2 }],
    output: { kind: '阵法' },
    effect: { type: 'attack', value: 0.1, scope: 'run' },
    desc: '整趟秘境全队攻击 +10%。'
  },
  {
    id: 'array_xiaohushan',
    name: '小护山阵',
    art: 'array',
    tier: 1,
    rounds: 1,
    skill: 0,
    inputs: [{ type: '灵土', count: 2 }],
    output: { kind: '阵法' },
    effect: { type: 'defense', value: 0.1, scope: 'run' },
    desc: '整趟秘境全队防御 +10%。'
  },
  {
    id: 'array_jixing',
    name: '疾行阵',
    art: 'array',
    tier: 1,
    rounds: 2,
    skill: 0,
    inputs: [
      { type: '灵土', count: 1 },
      { type: '宝晶', count: 1 }
    ],
    output: { kind: '阵法' },
    effect: { type: 'speed', value: 0.1, scope: 'run' },
    desc: '整趟秘境全队速度 +10%。'
  },
  {
    id: 'array_juling',
    name: '聚灵阵',
    art: 'array',
    tier: 2,
    rounds: 2,
    skill: 0,
    inputs: [
      { type: '灵土', count: 2 },
      { type: '骨材', count: 1 }
    ],
    output: { kind: '阵法' },
    effect: { type: 'attack', value: 0.2, scope: 'run' },
    desc: '整趟秘境全队攻击 +20%。'
  },
  {
    id: 'array_hushan',
    name: '护山阵',
    art: 'array',
    tier: 2,
    rounds: 2,
    skill: 0,
    inputs: [
      { type: '骨材', count: 2 },
      { type: '灵土', count: 1 }
    ],
    output: { kind: '阵法' },
    effect: { type: 'defense', value: 0.25, scope: 'run' },
    desc: '整趟秘境全队防御 +25%。'
  },
  {
    id: 'array_fuling',
    name: '缚灵阵',
    art: 'array',
    tier: 2,
    rounds: 3,
    skill: 0,
    inputs: [
      { type: '骨材', count: 2 },
      { type: '灵土', count: 2 }
    ],
    output: { kind: '阵法' },
    effect: { type: 'enemyAttack', value: -0.15, scope: 'run' },
    desc: '整趟秘境敌方攻击 −15%。'
  },
  {
    id: 'array_dajuling',
    name: '大聚灵阵',
    art: 'array',
    tier: 3,
    rounds: 3,
    skill: 0,
    inputs: [
      { type: '骨材', count: 3 },
      { type: '灵土', count: 3 }
    ],
    output: { kind: '阵法' },
    effect: { type: 'attack', value: 0.3, scope: 'run' },
    desc: '整趟秘境全队攻击 +30%。'
  },
  {
    id: 'array_dahushan',
    name: '大护山阵',
    art: 'array',
    tier: 3,
    rounds: 4,
    skill: 0,
    inputs: [
      { type: '骨材', count: 4 },
      { type: '灵土', count: 3 }
    ],
    output: { kind: '阵法' },
    effect: { type: 'defense', value: 0.35, scope: 'run' },
    desc: '整趟秘境全队防御 +35%。'
  },
  {
    id: 'array_suotian',
    name: '锁天阵',
    art: 'array',
    tier: 3,
    rounds: 4,
    skill: 0,
    inputs: [
      { type: '骨材', count: 4 },
      { type: '灵土', count: 4 }
    ],
    output: { kind: '阵法' },
    effect: { type: 'enemyAttack', value: -0.25, scope: 'run' },
    desc: '整趟秘境敌方攻击 −25%。'
  }
]

/**
 * 图纸门槛（《百艺配方设计方针》v0.3 §六，2026-11-28 改口）：
 * **二阶以下只吃残页**；**三阶 = 残页 ×8 + 大师（2,000 轮）**。
 * 旧口径「二阶 = 精通（500 轮）」已作废；**炼阵整表豁免也一并删除** ——
 * 2026-11-28 补了一阶阵法，三阶的「大师」门能靠一阶练习配方达到，不再死锁。
 *
 * 存的是**熟练度档位下标**（3 = 大师），判定走 `recipeGateIndexOf`
 * —— ⚠ **一律按一阶表查**：2,000 轮是**一阶等价轮数**，按配方自身的阶查会死锁。
 *
 * ⚠ RECIPES 表里写的 `skill: 0` 是历史默认值，**整表以这里为准** —— 别在配方上手动改。
 */
for (const recipe of RECIPES) {
  const tier = Number(recipe.tier) || 1
  recipe.skill = tier >= 3 ? 3 : 0
}

export const recipeById = id => RECIPES.find(r => r.id === id) || null

/**
 * 老档消耗品堆的 `name` 快照刷新（2026-12-26 快办批-2 改丹名）。
 *
 * 丹药 / 符箓 / 阵法的堆在 `buildConsumableItem` 里把配方名写进了 `name`（快照），
 * 2026-12-26 把「聚气丹 / 凝神丹」改名为「回气丹 / 清心丹」后，老档背包里已有的堆
 * 仍然是旧名。这里按 `baseId`（= 配方 id）对回配方表刷新展示名，**只改 `name`**，
 * 不动 tier / quality / effect / count / desc；幂等（名字已一致则 changed=false）。
 * 纯函数：返回新数组，不改入参。
 */
export const refreshConsumableNames = (list = []) => {
  let changed = false
  const out = (list || []).map(item => {
    if (!item || !CONSUMABLE_CATEGORIES.includes(item.category)) return item
    const recipe = recipeById(item.baseId)
    if (!recipe || !recipe.name || item.name === recipe.name) return item
    changed = true
    return { ...item, name: recipe.name }
  })
  return { list: changed ? out : list, changed }
}

/** 开局就认得的配方：萧氏基础卷的凡俗三件 + 练气段三条灵器 */
export const STARTER_RECIPE_IDS = RECIPES.filter(
  recipe => recipe.art === 'forge' && Number(recipe.tier) <= 1
).map(recipe => recipe.id)

/** 某艺的全部配方 */
export const recipesOfArt = art => RECIPES.filter(r => r.art === art)

/** 某阶（境界段）的全部配方 */
export const recipesOfTier = tier => RECIPES.filter(r => Number(r.tier) === Number(tier))

/** 配方名 → id（老档没有 `baseId` 时靠名字回填） */
const RECIPE_ID_BY_NAME = new Map(RECIPES.map(r => [r.name, r.id]))

/**
 * 老档迁移（P62）：给 2026-11-01 之前产出的炼器产物补上 `category` / `baseId`。
 *
 * 旧 `buildCraftedItem` 不带这两个字段，于是读档合并堆时认不出它们。
 * 判据用 **id 前缀 `craft_`**（只有 `buildCraftedItem` 会生成）+ 配方名查表 ——
 * 不带前缀的（宝匣/探索掉的灵器）一律不碰，它们本来就有实例差异。
 *
 * @returns 新数组（无改动时元素原样返回）
 */
export const adoptLegacyCraftedItems = (list = []) =>
  (list || []).map(item => {
    if (!item || item.category) return item
    if (!String(item.id || '').startsWith('craft_')) return item
    const baseId = RECIPE_ID_BY_NAME.get(item.name)
    if (!baseId) return item
    return { ...item, baseId, category: 'crafted' }
  })

/** 这个任务名是不是百艺（用于 dayLoop 的切片与队列判断） */
export const isArtKind = kind => ARTS.includes(kind)

// ======================= 配方耗时与进度 =======================

/** 配方基础耗时（秒）= 轮数 × 45 分钟 */
export const recipeSecondsOf = recipe =>
  Math.max(1, Math.floor(Number(recipe?.rounds) || 1)) * TUNING.durationSeconds

/**
 * 完成所需的**有效进度秒数**。
 * 熟练度缩短的是所需总量（不是每轮收益），见 `TUNING.proficiency` 的注释。
 * 等级用**这条配方自己的阶**查表（§四「等级怎么查」）。
 */
export const requiredSecondsOf = (recipe, exp = 0) =>
  recipeSecondsOf(recipe) * (1 - proficiencyOf(exp, recipe?.tier).timeReduction)

/**
 * 推进一轮：返回新进度与是否完成。
 * @param {number} progress 已累积的有效进度（秒）
 * @param {number} exp 该艺的累计经验（按配方阶查档）
 */
export const advanceProgress = (recipe, progress, roundSeconds, exp = 0) => {
  const next = Math.max(0, Number(progress) || 0) + Math.max(0, Number(roundSeconds) || 0)
  const need = requiredSecondsOf(recipe, exp)
  return { progress: Math.min(next, need), required: need, done: next >= need - 1e-6 }
}

// ======================= 扣料 =======================

/** 耗料的阶上限：凡俗按 1 阶算 */
export const materialTierCapOf = recipe => Math.max(1, Number(recipe?.tier) || 0)

/** 背包里能当百艺底材的条目（灵植 / 灵材的堆） */
const materialsOf = items =>
  (items || []).filter(
    item => item && (item.category === '灵材' || item.category === '灵植') && unitsOf(item) > 0
  )

// ======================= 离线材料账本（P62 阶段 D1，2026-11-13） =======================
//
// 为什么需要：`planMaterialsOf` / `craftableCountOf` 每次都要把整个背包（真档 4,500+ 条）
// filter + sort 一遍；离线 12,600 天 × 每天 4 门百艺 + 药浴，光这一项就是几亿次比较。
// 块首建一次索引（按 `type` 分组、组内按吃料顺序排好），块内只改计数，块末一次性写回背包。
//
// ⚠ **块内背包材料只减不增** —— 这是账本能成立的前提，也是有意的近似：
//   · 自动百艺的成品是丹药 / 法器，不是材料，不进账本；
//   · 凡人岗位的灵植被推迟到块末入包，**下一块才看得见**（预期行为，不是 bug）。
//   探索 / 秘境线的背包会进料，所以**只在镇守块里开账本**（离线 store 的 `settleOfflineGarrison`）。
//
// 用法（只允许这四个调用点，别在别处用）：
//   `beginOfflineMaterialBag(items)`     块首建
//   `takeOfflineMaterialUnits(plan)`     扣料时先问它，返回 true =「账本已扣、别动 items」
//   `offlineMaterialBagItems()`          给药浴这种只认 `items` 数组的纯函数一份视图
//   `endOfflineMaterialBag()`            块末拿汇总 plan，交给 `takeUnits` 一次性落账

let offlineMaterialBag = null
/** `offlineMaterialBagItems()` 的缓存：每次扣料后失效（药浴一轮一次，量级很大） */
let offlineMaterialBagView = null

export const beginOfflineMaterialBag = (items = []) => {
  const entries = new Map()
  const byType = new Map()
  for (const item of materialsOf(items)) {
    const entry = { item, units: unitsOf(item), consumed: 0 }
    entries.set(String(item.id), entry)
    const list = byType.get(item.type)
    if (list) list.push(entry)
    else byType.set(item.type, [entry])
  }
  // 吃料顺序与 `planMaterialsOf` 的在线口径**逐位一致**：阶升序 → baseId → id
  for (const list of byType.values()) {
    list.sort((a, b) => {
      const ta = Number(a.item.tier) || 0
      const tb = Number(b.item.tier) || 0
      if (ta !== tb) return ta - tb
      const ba = String(a.item.baseId || '')
      const bb = String(b.item.baseId || '')
      if (ba !== bb) return ba.localeCompare(bb)
      return String(a.item.id || '').localeCompare(String(b.item.id || ''))
    })
  }
  offlineMaterialBag = { entries, byType }
  offlineMaterialBagView = null
  return offlineMaterialBag
}

export const offlineMaterialBagActive = () => !!offlineMaterialBag

/**
 * 账本里还没吃的材料（快照视图）—— 给药浴这种只认 `items` 数组的调用方。
 * 缓存到下一次扣料：药浴一轮要一次视图，块内 180 天 × 5 轮，不能每轮重建。
 */
export const offlineMaterialBagItems = () => {
  if (!offlineMaterialBag) return []
  if (offlineMaterialBagView) return offlineMaterialBagView
  const out = []
  for (const entry of offlineMaterialBag.entries.values()) {
    if (entry.units > 0) out.push({ ...entry.item, count: entry.units })
  }
  offlineMaterialBagView = out
  return out
}

/**
 * 从账本扣料（`plan` = `[{id, units}]`，与 `takeUnits` 同口径）。
 * @returns {boolean} true = 账本已生效，调用方**不要**再动 `items`
 */
export const takeOfflineMaterialUnits = plan => {
  if (!offlineMaterialBag) return false
  let changed = false
  for (const entry of plan || []) {
    const rec = offlineMaterialBag.entries.get(String(entry?.id))
    const take = Math.max(Math.floor(Number(entry?.units) || 0), 0)
    if (!rec || take <= 0) continue
    const actual = Math.min(take, rec.units)
    if (actual <= 0) continue
    rec.units -= actual
    rec.consumed += actual
    changed = true
  }
  // 有新扣减就让视图缓存失效（没扣到东西时别白重建）
  if (changed) offlineMaterialBagView = null
  return true
}

/** 块末取汇总（`[{id, units}]`）并释放账本；调用方拿它做一次 `takeUnits` */
export const endOfflineMaterialBag = () => {
  if (!offlineMaterialBag) return []
  const plan = []
  for (const entry of offlineMaterialBag.entries.values()) {
    if (entry.consumed <= 0) continue
    plan.push({
      id: entry.item.id,
      baseId: entry.item.baseId || entry.item.id,
      name: entry.item.name || '',
      units: entry.consumed
    })
  }
  offlineMaterialBag = null
  offlineMaterialBagView = null
  return plan
}

/**
 * 为一条配方配平材料。
 *
 * 规则（B11-a1 拍板）：
 *   · 按底材 `type` 匹配（金属 / 宝晶 / 叶 / 藤 / 骨材 / 灵土…），不看 category；
 *   · **阶 ≤ 配方阶**（凡俗按 1 阶算）；
 *   · **先低阶后高阶**、同阶按 `baseId`、再按 `id` 排序 —— 结果确定，不吃好料。
 *
 * @returns {{ ok:boolean, plan:Array<{id:string,baseId:string,name:string,count:number}>,
 *            missing:Array<{type:string,need:number,have:number}> }}
 *   `plan` 按**条目 id** 聚合，可直接喂给 `stacks.planFromUnits` + `takeUnits`。
 */
export const planMaterialsOf = (recipe, items = [], { times = 1 } = {}) => {
  const cap = materialTierCapOf(recipe)
  const runs = Math.max(1, Math.floor(Number(times) || 1))
  const bag = offlineMaterialBag
  // 在线：整包 filter + sort（口径不变）；离线：账本按 type 分好组、组内已排好序
  const pool = bag
    ? null
    : materialsOf(items).map(item => ({ item, units: unitsOf(item) }))
  const takenByEntry = new Map()
  const missing = []

  for (const input of recipe?.inputs || []) {
    const type = input?.type
    const total = Math.max(0, Math.floor(Number(input?.count) || 0)) * runs
    let need = total
    if (!type || total <= 0) continue

    const candidates = bag
      ? (bag.byType.get(type) || []).filter(entry => Number(entry.item.tier) <= cap)
      : pool
          .filter(entry => entry.item.type === type && Number(entry.item.tier) <= cap)
          .sort((a, b) => {
            const ta = Number(a.item.tier) || 0
            const tb = Number(b.item.tier) || 0
            if (ta !== tb) return ta - tb
            const ba = String(a.item.baseId || '')
            const bb = String(b.item.baseId || '')
            if (ba !== bb) return ba.localeCompare(bb)
            return String(a.item.id || '').localeCompare(String(b.item.id || ''))
          })

    for (const entry of candidates) {
      if (need <= 0) break
      const already = takenByEntry.get(entry) || 0
      const units = entry.units - already
      if (units <= 0) continue
      const take = Math.min(units, need)
      takenByEntry.set(entry, already + take)
      need -= take
    }

    if (need > 0) {
      missing.push({ type, need: total, have: total - need })
    }
  }

  // `units` 是 `stacks.takeUnits` 的入参口径（不是 `count`）
  const plan = [...takenByEntry.entries()].map(([entry, count]) => ({
    id: entry.item.id,
    baseId: entry.item.baseId || entry.item.id,
    name: entry.item.name || '',
    units: count
  }))

  return { ok: missing.length === 0, plan, missing }
}

/** 配方锁：当前配平会吃掉的品种（baseId）。药浴 / 回收 / 三换二共用这份锁。 */
export const lockedBaseIdsOf = (recipe, items = []) => {
  const { plan } = planMaterialsOf(recipe, items)
  return [...new Set(plan.map(entry => entry.baseId).filter(Boolean))]
}

/**
 * #38 缺料诊断（2026-12-23）：一次算清某艺所有可用配方的可做性。
 *
 * 纯函数；与 `planMaterialsOf` 共用同一套扣料口径（按 type、阶 ≤ 配方阶、先低阶后高阶），
 * 供百艺页 / 小循环排班 / 缺料自动停止共用，避免各页面各算一套。
 *
 * @param {string} art 四艺之一
 * @param {Array} items 背包物品（堆叠条目带 count）
 * @param {{knownRecipeIds?:string[], realmTier?:string, activeRecipeId?:string}} opts
 * @returns {{rows:Array, readyRows:Array, missingRows:Array, activeRow:Object|null, alternatives:Array}}
 *   row = { recipe, recipeId, status:'ready'|'missing', missing:[{type,need,have,short}],
 *           shortageText, batches, lockedBaseIds };
 *   `batches` = 按当前库存够做几批（0 = 缺料；与 `craftableCountOf` 同口径，一次汇总不逐条扫包）
 *   alternatives 仅在 activeRow 缺料时给出：当前库存可直接开工的候选，
 *   按「产物阶位接近当前配方 → 同阶优先」排，供玩家手动确认更换（不自动替玩家换）。
 */
/**
 * 单条配方缺料诊断（#54，2026-12-26）：与 `diagnoseArtRecipesOf` 的 row 同形（另带 `plan`）。
 *
 * 给镇守页「只看当前排班这一条」用 —— 每次只算 1 条 `planMaterialsOf`，
 * 不做逐配方全量诊断（守 168× 口径：主界面 4 艺 × 1 条，完整诊断只在百艺页）。
 */
export const diagnoseRecipeShortageOf = (recipe, items = []) => {
  if (!recipe) return null
  const plan = planMaterialsOf(recipe, items)
  const missing = (plan.missing || []).map(m => ({
    type: m.type,
    need: m.need,
    have: m.have,
    short: Math.max(0, m.need - m.have)
  }))
  return {
    recipe,
    recipeId: recipe.id,
    status: missing.length ? 'missing' : 'ready',
    missing,
    shortageText: missing.map(m => `${m.type} ${m.have}/${m.need}`).join('、'),
    plan
  }
}

/**
 * 按 `type` × 阶汇总可用件数（一次遍历，供多配方批量估算「够做几批」）。
 * 口径同 `craftableCountOf`：按 `type` 匹配、阶 ≤ 配方阶。
 */
const materialTierTotalsOf = items => {
  const totals = new Map()
  const add = (type, tier, units) => {
    if (!type || units <= 0) return
    let buckets = totals.get(type)
    if (!buckets) {
      buckets = new Map()
      totals.set(type, buckets)
    }
    const key = Math.max(0, Number(tier) || 0)
    buckets.set(key, (buckets.get(key) || 0) + units)
  }
  const bag = offlineMaterialBag
  if (bag) {
    for (const list of bag.byType.values()) {
      for (const entry of list) add(entry.item.type, entry.item.tier, entry.units - entry.consumed)
    }
  } else {
    for (const item of materialsOf(items)) add(item.type, item.tier, unitsOf(item))
  }
  return totals
}

/** 由 type×阶汇总算「现有库存够做几批」（口径同 `craftableCountOf`） */
const batchesFromTotalsOf = (recipe, totals) => {
  const cap = materialTierCapOf(recipe)
  const needByType = new Map()
  for (const input of recipe?.inputs || []) {
    const type = input?.type
    const count = Math.max(0, Math.floor(Number(input?.count) || 0))
    if (!type || count <= 0) continue
    needByType.set(type, (needByType.get(type) || 0) + count)
  }
  if (!needByType.size) return 0
  let runs = Infinity
  for (const [type, need] of needByType.entries()) {
    let have = 0
    for (const [tier, units] of totals.get(type) || []) {
      if (tier <= cap) have += units
    }
    runs = Math.min(runs, Math.floor(have / need))
  }
  return Number.isFinite(runs) ? Math.max(runs, 0) : 0
}

export const diagnoseArtRecipesOf = (art, items = [], opts = {}) => {
  const known = Array.isArray(opts.knownRecipeIds) ? new Set(opts.knownRecipeIds) : null
  const realmTier = opts.realmTier || 'qi'
  const totals = materialTierTotalsOf(items)
  const rows = recipesOfArt(art)
    .filter(recipe => recipeAvailableAtOf(recipe, realmTier) && (!known || known.has(recipe.id)))
    .map(recipe => {
      const { plan, ...row } = diagnoseRecipeShortageOf(recipe, items)
      return {
        ...row,
        /** 按当前库存够做几批（0 = 缺料）；百艺页卡片「预估产量」用它 */
        batches: batchesFromTotalsOf(recipe, totals),
        lockedBaseIds: [...new Set(plan.plan.map(entry => entry.baseId).filter(Boolean))]
      }
    })
  const readyRows = rows.filter(row => row.status === 'ready')
  const missingRows = rows.filter(row => row.status === 'missing')
  const activeRow = rows.find(row => row.recipeId === opts.activeRecipeId) || null
  const targetTier = activeRow ? Number(activeRow.recipe.tier) || 0 : 0
  const alternatives =
    activeRow && activeRow.status === 'missing'
      ? [...readyRows].sort((a, b) => {
          const ta = Number(a.recipe.tier) || 0
          const tb = Number(b.recipe.tier) || 0
          return Math.abs(ta - targetTier) - Math.abs(tb - targetTier) || ta - tb
        })
      : []
  return { rows, readyRows, missingRows, activeRow, alternatives }
}

/**
 * #38 把诊断结果转成两处配方下拉共用的选项：可做在前、缺料在后，并带状态前缀。
 * 纯展示，不改配方语义；`labelOf` 由页面决定要不要附产物效果摘要。
 */
export const artRecipeOptionsOf = (diagnosis, labelOf = row => row.recipe.name) =>
  [...(diagnosis?.rows || [])]
    .sort((a, b) => (a.status === 'ready' ? 0 : 1) - (b.status === 'ready' ? 0 : 1))
    .map(row => ({
      label:
        row.status === 'ready'
          ? `✓ ${labelOf(row)}`
          : `✗ 缺 ${row.shortageText} · ${labelOf(row)}`,
      value: row.recipeId,
      status: row.status,
      shortageText: row.shortageText
    }))

/**
 * 背包里的料**够做几份**这条配方（B11-b 乡间自动用）。
 *
 * 与 `planMaterialsOf` 同一套匹配口径（按 `type`、阶 ≤ 配方阶），
 * 只是不排具体条目、只算总量：`min(floor(可用件数 / 每份需求))`。
 * 同类型出现多条 input 时先合并需求（当前配方没有这种写法，留作兜底）。
 *
 * @returns {number} 0 = 做不了
 */
export const craftableCountOf = (recipe, items = []) => {
  const cap = materialTierCapOf(recipe)
  const bag = offlineMaterialBag
  const pool = bag ? null : materialsOf(items)
  const needByType = new Map()
  for (const input of recipe?.inputs || []) {
    const type = input?.type
    const count = Math.max(0, Math.floor(Number(input?.count) || 0))
    if (!type || count <= 0) continue
    needByType.set(type, (needByType.get(type) || 0) + count)
  }
  if (!needByType.size) return 0
  let runs = Infinity
  for (const [type, need] of needByType.entries()) {
    const have = bag
      ? (bag.byType.get(type) || [])
          .filter(entry => Number(entry.item.tier) <= cap)
          .reduce((sum, entry) => sum + entry.units, 0)
      : pool
          .filter(item => item.type === type && Number(item.tier) <= cap)
          .reduce((sum, item) => sum + unitsOf(item), 0)
    runs = Math.min(runs, Math.floor(have / need))
  }
  return Number.isFinite(runs) ? Math.max(runs, 0) : 0
}

/**
 * **金丹周批结**（B17-b W2，2026-12-23）：一周对一条配方**一次事务**，结算单位从「轮」升级为「批」。
 *
 * 口径（《日常循环》§十六 / 施工拆单 §八，2026-12-23 拍板）：
 *   · **一次算批数**：在本函数内本地推进熟练度（逐批 + 经验系数，降耗时 / 升成色档即时生效），
 *     模拟 `rounds` 遍 `advanceRound` 的进度步进（每轮 = 45 分钟，**与逐轮逐位等价**）；
 *     材料上限 `craftableCountOf` 封顶 —— 够做几批做几批，多出来的轮次按 `roundsToCultivation`
 *     交回修炼（时间不浪费）；没满一批的余进度原样返回**跨周结转**。
 *   · **一次配平一次扣料**：`planMaterialsOf(recipe, items, { times: 批数 })` 只配一次，
 *     扣料由调用方一次性 `takeUnits`（或离线账本一次性落账）。
 *   · **成色照旧逐批 roll**（`rollQualityOf(expIndex, rng)`，随机序与逐轮同序），
 *     产物按堆叠键（品类 | baseId | 成色 | 阶）聚合：同键 N 件合 1 条 `gainItemCount` 入包。
 *   · 本函数**纯**：不改 `items`、不碰 store、不落盘；`items` 只用于配平 / 材料上限。
 *
 * @param {object} recipe RECIPES 里的一条
 * @param {Array} items 背包（离线账本激活时 `planMaterialsOf` / `craftableCountOf` 自动改读账本）
 * @param {{rounds?:number, exp?:number, progress?:number, seq?:number, rng?:Function, roundSeconds?:number,
 *          expBonus?:number, qualityBonus?:number}} opts
 *   `rounds` = 本站分给该艺的轮数；`exp` = 当前熟练度经验；`progress` = 上周结转到该配方的进度
 *   （秒）；`seq` = 已累积成品序号（灵器实例号起点，缺省 0）；`rng` 供断言注入；
 *   `expBonus` / `qualityBonus` = 词条 v2 的 `u_art_experience_<art>` / `u_art_quality_<art>`（缺省 0）。
 * @returns {{recipe:object|null, completions:number, roundCount:number, roundsUsed:number,
 *            roundsToCultivation:number, truncatedByMaterials:boolean, progress:number,
 *            exp:number, craftInsightGain:number, plan:Array, planOk:boolean,
 *            outputs:Array<{key:string,item:object,count:number}>, qualities:string[],
 *            blocked:null|'skill'|'materials'}}
 */
export const settleArtWeek = (
  recipe,
  items = [],
  {
    rounds = 0,
    exp = 0,
    progress = 0,
    seq = 0,
    rng = Math.random,
    roundSeconds = TUNING.durationSeconds,
    expBonus = 0,
    qualityBonus = 0
  } = {}
) => {
  const totalRounds = Math.max(Math.floor(Number(rounds) || 0), 0)
  const perRound = Math.max(Number(roundSeconds) || TUNING.durationSeconds, 0)
  const out = {
    recipe: recipe || null,
    completions: 0,
    roundCount: totalRounds,
    roundsUsed: 0,
    roundsToCultivation: 0,
    truncatedByMaterials: false,
    progress: Math.max(Number(progress) || 0, 0),
    exp: Number(exp) || 0,
    craftInsightGain: 0,
    plan: [],
    planOk: true,
    outputs: [],
    qualities: [],
    blocked: null
  }
  if (!recipe || totalRounds <= 0 || perRound <= 0) {
    out.roundsToCultivation = totalRounds
    return out
  }

  // ① 熟练度门槛（一阶表，与 advanceArtRound 同口径）：不够则整周不推进、进度原样结转
  if (recipeGateIndexOf(out.exp) < (Number(recipe.skill) || 0)) {
    out.blocked = 'skill'
    out.roundsToCultivation = totalRounds
    return out
  }

  // ② 料封顶：材料只减不增 ⇒ 一个上限管整周
  const materialCap = craftableCountOf(recipe, items)
  if (materialCap <= 0) {
    out.blocked = 'materials'
    out.roundsToCultivation = totalRounds
    return out
  }

  // ③ 逐轮推进（与 advanceArtRound 逐位同口径）：每轮 +45 分钟；完成清零 + 经验 + 系数
  const coef = proficiencyCoefOf(recipe.tier) * (1 + Math.max(Number(expBonus) || 0, 0))
  const qualityRankOfBatch = []
  let curProgress = out.progress
  let curExp = out.exp
  let batches = 0
  let used = 0
  for (let r = 0; r < totalRounds; r += 1) {
    if (batches >= materialCap) break
    // 成色档位取**出货这一刻**的档（与 advanceArtRound 在完成分支读 expIndex 同口径）
    const expIndex = proficiencyIndexOf(curExp, recipe.tier)
    const step = advanceProgress(recipe, curProgress, perRound, curExp)
    used += 1
    if (!step.done) {
      curProgress = step.progress
      continue
    }
    curProgress = 0
    batches += 1
    qualityRankOfBatch.push(expIndex)
    curExp += coef
  }
  out.completions = batches
  out.roundsUsed = used
  out.roundsToCultivation = totalRounds - used
  out.truncatedByMaterials = batches >= materialCap && used < totalRounds
  out.progress = curProgress
  out.exp = curExp
  out.craftInsightGain = batches

  if (batches <= 0) return out

  // ④ 一次配平：整周用量（`times: 批数`）；料够 ⇒ planOk 必为 true（batches 由 craftableCountOf 封顶）
  const plan = planMaterialsOf(recipe, items, { times: batches })
  out.plan = plan.plan
  out.planOk = plan.ok

  // ⑤ 成色逐批 roll + 产物按堆叠键入包（同键 N 件合 1 次 gainItemCount）
  //    ⚠ 必须逐批「roll 成色 → 生成产物」交错消费 rng，才与逐轮 advanceArtRound 的随机序列同序
  const groups = new Map()
  const seqBase = Math.max(Math.floor(Number(seq) || 0), 0)
  for (let i = 0; i < batches; i += 1) {
    const quality = rollQualityOf(qualityRankOfBatch[i], rng, qualityBonus)
    out.qualities.push(quality)
    const product = buildRecipeOutput(recipe, { seq: seqBase + i + 1, quality, rng })
    if (!product) continue
    const key = stackKeyOf(product)
    const units = unitsOf(product)
    const group = groups.get(key)
    if (group) group.count += units
    else groups.set(key, { key, item: product, count: units })
  }
  out.outputs = [...groups.values()]
  return out
}

// ======================= 产物 =======================

/**
 * 同一系列、指定阶的底材；没有就原地升阶（名字不变，但阶与面板跟着变）。
 * @param {string} baseId 池内底材 id
 * @param {number} steps  升几阶（个人百艺 = 1）
 */
export const upgradedBaseOf = (baseId, steps = 1) => {
  const base = itemById(baseId)
  if (!base) return null
  const target = Math.min(5, Math.max(1, Number(base.tier) || 1) + Math.max(1, Number(steps) || 1))
  if (target === base.tier) return base
  // 优先找**同系列 + 同器型 + 目标阶**的条目 —— 名字会更好听（辉光剑 → 辉光镇魔剑）
  const sibling = itemsOfCategory('灵器').find(
    item => item.series === base.series && item.type === base.type && item.tier === target
  )
  return sibling || { ...base, tier: target }
}

/**
 * 生成一件**消耗品**（丹药 / 符箓 / 阵法，B11-a2）。
 *
 * 形状：
 *   · `baseId` = 配方 id（物品池里查不到，`normalizeStacks` 已放行）；
 *   · `tier`   = 配方阶 + 1（桂冈个人产**高一阶**，§11.2）；
 *   · **成色吃效果系数**（2026-11-20 用户拍板）：中 1.0 / 上 1.15 / 极 1.3，
 *     直接乘 `effect.value`；同名同阶不同成色分堆（`stackKeyOf` 带成色）；
 *   · `effect` 由秘境的层循环消费（B11-a3 已接上，见 `secretRealm.js` 的
 *     `settleConsumablesOf` / `applyConsumableEffectsOf`）。
 */
export const buildConsumableItem = (
  recipe,
  { seq = 1, tier: tierOverride = null, quality = '中', count = 1 } = {}
) => {
  if (!recipe || !CONSUMABLE_CATEGORIES.includes(recipe.output?.kind)) return null
  const recipeTier = Math.max(1, Number(recipe.tier) || 1)
  // 桂冈个人产 tier + 1；乡间自动传 `tier: recipe.tier`（本段阶，B11-b）
  const base = Number.isFinite(Number(tierOverride)) && Number(tierOverride) > 0
    ? Math.floor(Number(tierOverride))
    : recipeTier + 1
  const tier = Math.min(5, Math.max(1, base))
  const q = TUNING.consumableQualityCoef[quality] != null ? quality : '中'
  const coef = consumableQualityCoefOf(q)
  const effect = { ...(recipe.effect || {}) }
  if (coef !== 1 && Number.isFinite(Number(effect.value))) {
    // 保 4 位小数：百分比文案按千分位进 1，别让 0.15×1.15 显示成 17.2% / 17.3% 两种
    effect.value = Math.round(Number(effect.value) * coef * 10000) / 10000
  }
  return {
    // id 只是条目标识（合并靠 `stackKeyOf`）——仍带上配方 id，避免同一毫秒里两艺撞号
    id: `art_${recipe.id}_${Date.now()}_${seq}`,
    baseId: recipe.id,
    category: recipe.output.kind,
    name: recipe.name,
    tier,
    quality: q,
    count: Math.max(1, Math.floor(Number(count) || 1)),
    effect,
    effectText: effectTextOf(effect),
    // 成色 ≠ 中时配方原描述里的百分比已经不对，改写成实际效果（预期行为）
    desc: q === '中' ? recipe.desc || '' : `${effectTextOf(effect)}（${q}成色）`
  }
}

/**
 * 生成一件炼器产物。
 *
 * - 凡俗（`output.kind === 'crafted'`）：v1 形状，`category: 'crafted'`，可合并；
 * - 灵器：`category: '灵器'`，**升一阶**，不 roll 词条 + 打 `craftedClone` 标记，
 *   于是它既能穿、能回收，又能按 `baseId + 阶 + 成色` 合并（见 `plugins/stacks.js`）。
 * - 消耗品：成色乘 `effect.value`（见 `buildConsumableItem`）。
 *
 * ⚠ 成色**只对有落点的产物 roll**（灵器面板 / 消耗品效果）。凡俗杂物没有属性、
 *   回收价也不吃成色 ⇒ 恒「中」，避免只把一条配方拆成四条空堆。
 *
 * @param {object} recipe  RECIPES 里的一条
 * @param {{ seq?:number, quality?:string, level?:number, rng?:Function }} options
 */
export const buildRecipeOutput = (recipe, { seq = 1, quality = '中', level = 1, rng } = {}) => {
  if (!recipe) return null
  if (CONSUMABLE_CATEGORIES.includes(recipe.output?.kind)) {
    // 桂冈亲手：一批出 `outputCount` 件（丹药 5 / 符箓 10 / 回血丹 10）
    return buildConsumableItem(recipe, { seq, quality, count: outputCountOf(recipe) })
  }
  if (recipe.output?.kind === '灵器' && recipe.output.baseId) {
    const base = upgradedBaseOf(recipe.output.baseId, 1)
    if (!base) return null
    const instance = createItemInstance(base, { quality, rng, withTraits: false })
    if (!instance) return null
    return { ...instance, craftedClone: true }
  }
  return buildCraftedItem(recipe, { seq, quality: '中', level })
}

/**
 * 乡间自动产物（B11-b，2026-11-08）：**同一配方的本段阶版本**。
 *
 * 与 `buildRecipeOutput` 的唯一差别是**不升阶** ——
 * 桂冈亲手做产 `recipe.tier + 1`，乡间自动产 `recipe.tier`（《模块七》§11.2）。
 * 两条产线的产物因此天然落在不同的堆叠键上（`stacks.stackKeyOf` 带 tier）。
 *
 * @param {object} recipe RECIPES 里的一条
 * @param {{ seq?:number }} options
 */
export const buildAutoRecipeOutput = (recipe, { seq = 1 } = {}) => {
  if (!recipe) return null
  if (CONSUMABLE_CATEGORIES.includes(recipe.output?.kind)) {
    return buildConsumableItem(recipe, { seq, tier: recipe.tier })
  }
  if (recipe.output?.kind === '灵器' && recipe.output.baseId) {
    const base = itemById(recipe.output.baseId)
    if (!base) return null
    const instance = createItemInstance(base, { quality: '中', withTraits: false })
    return instance ? { ...instance, craftedClone: true } : null
  }
  return buildCraftedItem(recipe, { seq })
}

/**
 * 生成一件**凡俗**炼器产物 —— 必须是 `Inventory.vue` 认识的形状。
 *
 * `qualityInfo` **不能缺**：Inventory 的装备列表与详情都是直接读
 * `equipment.qualityInfo.color`（没有可选链），缺了整页渲染会抛错。
 *
 * @param {object} recipe  RECIPES 里的一条
 * @param {{ seq?:number, quality?:string, level?:number }} options
 *   `seq` 用来保证同一次 stepDay 连续完成多轮时的 id 唯一。
 */
export const buildCraftedItem = (recipe, { seq = 1, quality = 'common', level = 1 } = {}) => {
  if (!recipe) return null
  const info = EQUIPMENT_QUALITIES[quality] || EQUIPMENT_QUALITIES.common
  return {
    // 字符串 id：Date.now() 可能在同一毫秒内被多次调用，必须加序号
    id: `craft_${Date.now()}_${seq}`,
    /**
     * P62：固定配方产物是**模板复制**（成色写死、无词条、无主副属性 roll），
     * 所以它能按 `baseId + 成色 + 等级` 合并成一条带 `count` 的堆。
     * 判定与合并键在 `plugins/stacks.js` 的 `isCraftedClone` / `stackKeyOf`。
     */
    baseId: recipe.id,
    category: 'crafted',
    name: recipe.name,
    type: recipe.slot,
    slot: recipe.slot,
    /**
     * 数值阶位（1~5）—— 老配方写的是 `'1下'` 这种「阶 + 成色」串（P53 #3），
     * 现在直接写数字。**0 是有效值**（B2 落地后会用到），不能用 `|| 1` 兜底。
     */
    tier: (() => {
      const found = String(recipe.tier ?? '1').match(/\d+/)
      return found ? Number(found[0]) : 1
    })(),
    quality,
    level,
    requiredRealm: level,
    stats: { ...(recipe.stats || {}) },
    equipType: recipe.slot,
    qualityInfo: info
  }
}

/**
 * 从「已学 + 属于本艺」的配方里随机抽一条（v1 行为，家族工作仍在用）。
 * @returns 配方对象或 null（没学任何配方）
 */
export const rollRecipe = (knownRecipes = [], art = 'forge', rng = Math.random) => {
  const known = new Set(knownRecipes || [])
  const pool = RECIPES.filter(r => r.art === art && known.has(r.id))
  if (!pool.length) return null
  return pool[Math.min(Math.floor(rng() * pool.length), pool.length - 1)]
}
