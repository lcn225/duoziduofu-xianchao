// 【郑家宝阁】—— 回收口与货币兑换的数值真源（纯数据 + 纯函数）
//
// 真源：
//   侍妾池 20 金页子/位 —— 《模块六》§九 · 《原作物价表》§四.2（P17 决议 2）
//   宝匣七阶定价 —— 《模块六》§九 · 《宝箱系统》§一
//   宝匣坊市按境界解锁 —— 《宝箱系统》§一（P41 #2，2026-10-25）
//   跨层兑换 3.8 / 3.2 金页子 —— 《模块六》§十（货币 v2，2026-10-20）
//   物品回收价 = 基础价 × 30%（成色不计）—— 《模块六》§9.2（P36 第 7 步，2026-10-23）
//
// ⚠ 货币 v2：价格一律换算成账本最小单位再存 ——
//   金页子 → 大子（×100），二阶 → 一阶（×100）。**经济数值一个都没改**，
//   只是换了个记账单位。

import { DENOMINATION, formatSecular, formatSpiritual } from './currency.js'
import { REALM_MAX_LEVEL, getRealmName } from './realm.js'
import { unitsOf } from './stacks.js'

export const TUNING = {
  /**
   * 侍妾池 —— **按境界换池**（P55-b，《时间刻度修订方案》§二 #5）。
   *
   * | 境界 | 池子 | 价位 | 为什么 |
   * |---|---|---|---|
   * | 练气期 | P1–P3 凡女 | 20 金页子 = 2,000 大子 | 《模块六》§九 ·《原作物价表》§四.2 |
   * | **筑基后** | **P9 练气女修** | **6 二阶 = 600 一阶** | 筑基后没有稳定生育窗口，凡人妻妾也快老死了 |
   *
   * 定价规则（同一条公式，两档都能复现）：
   *   **随机侍妾 = 该位阶 20 个月月饷**
   *   · 凡女按 P4（1 金页子/月）× 20 = 20 金页子 ✅ 与既有价格一致
   *   · 女修按 P9（30 一阶/月，《数值真值表》§5.3）× 20 = 600 一阶 = **6 二阶**
   * ⚠ B8（俸禄二阶 + 二阶重定价）会整表重来一次，这里只保证「练气期口径不变」。
   */
  maiden: {
    mortal: {
      /** 20 金页子 = 2,000 大子 */
      price: 20 * DENOMINATION.daZiPerJinYeZi,
      currency: 'secular',
      name: '凡女侍妾',
      pool: 'mortal'
    },
    cultivator: {
      /** 6 二阶 = 600 一阶（记账单位仍是一阶，与宝匣同一套换算） */
      price: 6 * DENOMINATION.stone1PerStone2,
      currency: 'spiritual',
      name: '练气女修',
      pool: 'cultivator'
    }
  },
  /**
   * 跨层手动兑换（《模块六》§十）。
   * 价差即手续费：买 3.8 / 卖 3.2 金页子 = 1 一阶。
   */
  exchange: {
    from: 'secular',
    to: 'spiritual',
    /** 买 1 一阶要 380 大子（3.8 金页子） */
    buyRate: DENOMINATION.secularPerSpiritualBuy,
    /** 卖 1 一阶得 320 大子（3.2 金页子） */
    sellRate: DENOMINATION.secularPerSpiritualSell,
    /** 不设限额（旧 10/30/100/300 金页子/天 作废） */
    dailyLimit: null
  },
  /** 洗命符不可购买（P17 决议 4） */
  fateCharmPurchasable: false
}

/**
 * 七阶宝匣。`price` 的单位仍是**二阶灵石**（模块六 §九，设计口径），
 * 结账时用 `chestPriceOf` 换算成 `spiritual`（一阶）。
 * `status: 'open'` = 坊市可买入；`'unavailable'` = 暂不流通（6/7 阶置灰）。
 *
 * **2026-11-01 B8/A2 试运行价（现行口径，取代 2026-10-21 Q4 的「TC 期望 × 3」）**：
 * 锚点 = **筑基九层实测存款 124 三阶 ÷ 50 个 = 2.5 三阶/个**（「买满 50 个武装到牙齿」）。
 * 由此得三阶匣 = 2.5 三阶 = 200,000 一阶 = **2,000 二阶**，
 * 一/二阶按旧表倍率 ÷4.5、÷3 往下推，四/五阶按倍率递减 ×3.6、×3.2 往上推。
 * ⚠ 这是**试运行值**：俸禄（10% 兑现）尚未上线，上线后筑基段现金收入会翻几倍，
 *   届时本表要整体再标一次（见《下一步》B8）。
 * ⚠ 宝匣价 ≫ 开出物品的基础价（`ITEM_BASE_PRICE`）是**预期行为**：宝匣不是「花钱买物品」，
 *   是「花钱换时间和抽卡机会」——嫌贵去秘境打（2 个/游戏天白送），打不过才交钱。
 * **6/7 阶不定价**（`price: null`）—— 它们不新增物品基阶、特殊道具又是占位。
 * 只从突破/终局获得，坊市不卖。
 * 2026-10-22 Q3（P28.3）：买入已接 `inventory.buyChest`；**宝匣仍不可回卖**。
 *
 * 2026-10-25（P41 #2）：坊市买入改成**按境界解锁**（`unlockLevel` = 内功等级）：
 *   一/二阶 练气一层、三阶 筑基一层（11）、四阶 金丹一层（21）、五阶 元婴一层（31）。
 *   ⚠ **31 级（元婴）目前不存在** —— `realm.js` 止于 30 级（金丹十层），所以**五阶坊市在
 *     元婴落地前一直灰着**。这是拍板过的预期行为（2026-10-25 / 2026-10-30 改层号），不是 bug：
 *     五阶金匣当前只能从秘境难度 41+ / 50 层首杀拿。
 */
export const CHEST_TIERS = [
  { tier: 1, name: '一阶木匣', material: '木匣', price: 148, status: 'open', unlockLevel: 1 },
  { tier: 2, name: '二阶铁匣', material: '铁匣', price: 444, status: 'open', unlockLevel: 1 },
  { tier: 3, name: '三阶铜匣', material: '铜匣', price: 2000, status: 'open', unlockLevel: 11 },
  { tier: 4, name: '四阶银匣', material: '银匣', price: 7200, status: 'open', unlockLevel: 21 },
  { tier: 5, name: '五阶金匣', material: '金匣', price: 23040, status: 'open', unlockLevel: 31 },
  { tier: 6, name: '六阶玉匣', material: '玉匣', price: null, status: 'unavailable', unlockLevel: null },
  { tier: 7, name: '七阶仙匣', material: '仙匣', price: null, status: 'unavailable', unlockLevel: null }
]

/** 某阶宝匣的解锁内功等级；不定价/未知阶级返回 null */
export const chestUnlockLevelOf = tier => {
  const found = CHEST_TIERS.find(chest => chest.tier === Number(tier))
  return found?.unlockLevel ?? null
}

/**
 * 该境界能不能在坊市买这一阶宝匣。
 * 解锁线以**内功等级**算（`practice.level`，1~30）；超过表顶的等级按表顶处理，
 * 所以 31 级那条现在恒为 false —— 见 CHEST_TIERS 上方的 ⚠。
 */
export const isChestUnlockedAt = (tier, realmLevel = 1) => {
  const need = chestUnlockLevelOf(tier)
  if (need == null) return false
  const level = Math.floor(Number(realmLevel)) || 1
  return level >= need
}

/** 解锁境界的可读文案（表外返回 null，UI 显示「暂不流通」） */
export const chestUnlockLabelOf = tier => {
  const need = chestUnlockLevelOf(tier)
  if (need == null) return null
  // ⚠ `getRealmName` 返回的是整条境界对象，取 `.name`
  return need > REALM_MAX_LEVEL ? '结婴' : getRealmName(need).name
}

/** 折扣系数夹取：词条折扣（`u_shop_chest` / `u_shop_maiden`）为 0~0.9（最多减 90%，不会归零） */
const discountOf = discount => Math.min(Math.max(Number(discount) || 0, 0), 0.9)

/**
 * 某阶宝匣的单价，单位**一阶灵石**（结账用）；未知阶级或不定价返回 null。
 * 第二参 `discount` = 桂冈宝匣折扣（`u_shop_chest`，0.085 = 打 91.5 折），缺省 0 与旧行为逐位一致。
 */
export const chestPriceOf = (tier, discount = 0) => {
  const found = CHEST_TIERS.find(chest => chest.tier === Number(tier))
  if (!found || found.price == null) return null
  const base = found.price * DENOMINATION.stone1PerStone2
  return Math.max(1, Math.round(base * (1 - discountOf(discount))))
}

/** 宝匣价格文案：`4.5 二阶` → `4 二阶 50 一阶`（带折扣时按折后价显示） */
export const formatChestPrice = (tier, discount = 0) => {
  const price = chestPriceOf(tier, discount)
  return price == null ? '—' : formatSpiritual(price)
}

/**
 * 当前该用哪个侍妾池：**筑基后换女修**（P55-b）。分界点由调用方按
 * `realm.isAscendedLevelOf` 传进来 —— 本文件不读境界。
 */
export const maidenPoolOf = ascended => (ascended ? TUNING.maiden.cultivator : TUNING.maiden.mortal)

/**
 * 侍妾折后单价（同池币种）：`pool.price × (1 − discount)`，至少 1。
 * 第二参 `discount` = 桂冈侍妾折扣（`u_shop_maiden`），缺省 0 与旧价一致。
 */
export const maidenPriceOf = (ascended = false, discount = 0) => {
  const pool = maidenPoolOf(ascended)
  return Math.max(1, Math.round(pool.price * (1 - discountOf(discount))))
}

/** 侍妾价格文案：凡女 `20 金页子 0 大子`；女修 `6 二阶 0 一阶`（带折扣按折后价显示） */
export const formatMaidenPrice = (ascended = false, discount = 0) => {
  const pool = maidenPoolOf(ascended)
  const price = maidenPriceOf(ascended, discount)
  return pool.currency === 'spiritual' ? formatSpiritual(price) : formatSecular(price)
}

/** 坊市宝匣是否已开放（1~5 阶已接买入，2026-10-22 P28.3） */
export const chestShopOpen = () => CHEST_TIERS.some(chest => chest.status === 'open')

// ==================== 物品回收（《模块六》§9.2，Q3 定稿） ====================

/**
 * 物品基础价（**一阶灵石**，下品口径）：1/2/3/4/5 阶 = 6/24/96/384/1536，每阶约 ×4。
 * 真源《数值真值表》§5.8 · 《宝匣定价计算表-2026-10-21》§一 #2。
 * 物品基阶只有 1~5；表外（老档脏数据 / 不入品）不给价，也就不能卖。
 */
export const ITEM_BASE_PRICE = { 1: 6, 2: 24, 3: 96, 4: 384, 5: 1536 }

/** 回收率：基础价 × 30% */
export const RECYCLE_RATE = 0.3

/**
 * 可回收的池子。
 *
 * 原四池 = 灵器 / 灵兽 / 灵植 / 灵材；**B11-b（2026-11-08）加入丹药 / 符箓 / 阵法** ——
 * 乡间自动百艺产的低阶耗材太多时要有出口，否则只能囤在背包里。
 * 回收价不分品类，统一走 `sellPriceOf`（基础价 × 30%：一阶 2 / 二阶 7 / 三阶 29 一阶）。
 * 残页、特殊道具、宝匣仍不在此列。
 */
export const SELLABLE_CATEGORIES = ['灵器', '灵兽', '灵植', '灵材', '丹药', '符箓', '阵法']

/** 某基阶的基础价；1~5 以外返回 null */
export const basePriceOfTier = tier => ITEM_BASE_PRICE[Math.trunc(Number(tier))] ?? null

/**
 * 单件回收价 = `max(1, round(基础价(tier) × 30%))`。
 *
 * ⚠ **成色、词条一律不影响回收价**（2026-10-23 P36 第 7 步）：
 *   旧的「折价 = 基础价 × 成色系数」整条删掉 —— 成色已经在装备面板里变过一次，
 *   再让它变成回收价就是同一份随机数卖两次。结果 **2 / 7 / 29 / 115 / 461**。
 *   这是**收益减少**，已登记《产出登记表》S02 / R20 变更记录。
 *
 * ⚠ **逐件四舍五入到整一阶**，并且单卖与一键售出走同一个函数 ——
 *   否则「一件件卖」和「一键卖」对同一件物品会给不同价格。
 *   例：1 阶 6 × 0.3 = 1.8 → 2；2 阶 24 × 0.3 = 7.2 → 7。
 *   取整后至少 1，避免出现「卖了但一分钱没有」。
 */
export const sellPriceOf = (item, bonus = 0) => {
  const base = basePriceOfTier(item?.tier)
  if (base == null) return null
  // 第二参 = 桂冈回收价加成（`u_shop_sell`，0.085 = +8.5%）；缺省 0 与旧价逐位一致
  const b = Math.min(Math.max(Number(bonus) || 0, 0), 5)
  return Math.max(1, Math.round(base * RECYCLE_RATE * (1 + b)))
}

/**
 * 一件物品能不能进回收口。
 *   · 只收四池（丹药/残页/特殊道具不在 `items` 或不在四池里）
 *   · 基阶表外（tier 0 / 空）不卖
 *   · **品种锁**：同一 `baseId` 被锁 → 整种不卖（炼体药浴等将来共用这套锁）
 *   · **出战中灵宠**不卖（灵宠实例还在 `items` 里，卖出会让出战位指空）
 *   · 装备中的灵器本来就不在 `items` 里（`equipArtifact` 已把它挪进 `equippedArtifacts`）
 */
export const isSellable = (item, { lockedSpecies = [], activePetId = null } = {}) => {
  if (!item) return false
  if (!SELLABLE_CATEGORIES.includes(item.category)) return false
  if (sellPriceOf(item) == null) return false
  if (item.baseId && (lockedSpecies || []).includes(item.baseId)) return false
  if (activePetId && item.id === activePetId) return false
  return true
}

/**
 * 可回收物品清单（带单价与单位数）。
 *
 * `units`：灵植/灵材是一个条目带 `count` 的堆（见 `plugins/stacks.js`），
 * 一个堆要按件计价，所以总价 = `price × units`。装备/灵宠恒为 1。
 */
export const recycleCandidates = (items = [], opts = {}) =>
  (items || [])
    .filter(item => isSellable(item, opts))
    .map(item => ({ item, price: sellPriceOf(item, opts.sellBonus || 0), units: unitsOf(item) }))

/** 一键售出的汇总：**件数**（不是条目数）+ 总价（确认框用） */
export const sumRecycle = (items = [], opts = {}) => {
  const entries = recycleCandidates(items, opts)
  return {
    entries,
    count: entries.reduce((sum, entry) => sum + entry.units, 0),
    total: entries.reduce((sum, entry) => sum + entry.price * entry.units, 0)
  }
}
