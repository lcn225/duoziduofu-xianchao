// 背包与资源
//
// items 是混装数组：装备、丹药（type: 'pill'）、灵宠（type: 'pet'）都放在一起，
// 按 type 区分。多个模块会读写它，改动时注意别破坏其他类型的元素。
import {
  DENOMINATION,
  addCurrency,
  createCurrency,
  foldLegacyCurrency,
  hasLegacyCurrencyFields,
  hasTieredCurrencyFields,
  isCurrencyKey,
  mergeTieredCurrency,
  normalizeCurrency,
  secularToSpiritual as secularToSpiritualPure,
  spiritualToSecular as spiritualToSecularPure,
  splitLegacyStones,
  spendCurrencyFrom
} from '../../plugins/currency.js'
import {
  chestOpenPlanOf,
  clampBonusPicks,
  isMaterialBoxId,
  isMaterialBoxOf,
  normalizeChestBonusMap,
  openChest,
  openMaterialBoxesOf
} from '../../plugins/chest.js'
import {
  chestPriceOf,
  chestUnlockLabelOf,
  isChestUnlockedAt,
  isSellable,
  sellPriceOf,
  sumRecycle
} from '../../plugins/shop.js'
import {
  createItemInstance,
  displayNameOf,
  generatePetAttributes,
  itemById,
  PET_RARITY_BY_QUALITY,
  withFixedMaterialQualityOf
} from '../../plugins/items.js'
import {
  EQUIPMENT_QUALITIES,
  equipQualityKeyOf,
  equipSlotOfType,
  generateEquipment,
  LEGACY_SLOT_TO_SLOT
} from '../../plugins/equipment.js'
import { petInitialLevelOf } from '../../plugins/petUnit.js'
import { QI_ARTS, artTierOf } from '../../plugins/cultivationData.js'
import {
  RECIPES,
  STARTER_ARTS,
  adoptLegacyCraftedItems,
  fragmentsNeededOf,
  recipeFragmentChestTierOf,
  recipeFragmentNameOf,
  refreshConsumableNames
} from '../../plugins/arts.js'
import { emptyOffspringEquipment } from '../../plugins/offspringEquipment.js'
import { planAutoEquip } from '../../plugins/autoEquip.js'
import { HERB_MERGE_VERSION, herbToPlantOf } from '../../plugins/herbs.js'
import {
  gainHerbInto,
  gainInto,
  instanceOf,
  isStackable,
  nextInstanceIdOf,
  normalizeHerbStacks,
  normalizeStacks,
  planFromUnits,
  takeUnits,
  unitsOf
} from '../../plugins/stacks.js'
// 2026-11-01：灵材定向兑换（三换二），真源 plugins/materialExchange.js
import { planExchange, rollExchangeOutput } from '../../plugins/materialExchange.js'

/**
 * 2026-10-28 同参标签资料包拍板、2026-12-22 补落地的 4 件灵兽展示修正。
 * 老档实例存的是创建时的 name / description / displayName 快照，读档时按 baseId
 * 幂等刷新展示字段；**不动 tier / level / 战力**，老档不凭空变强。
 */
const LEGACY_PET_DISPLAY_FIX_IDS = [
  'x_lingshou_0035',
  'x_lingshou_0032',
  'x_lingshou_0059',
  'x_lingshou_0074'
]

/**
 * 堆叠迁移版本（P57 起）。
 *   2 = 炼器产物也合并；3 = 给缺 id 的堆补 id；
 *   4 = **灵材 / 灵植成色改成底材固有值**（#8，2026-11-26），同名不同成色的堆会合并。
 */
export const STACK_VERSION = 4

export const state = () => ({
  /**
   * 货币 v4（2026-10-31 回滚 A1）：`{ secular, spiritual, strategic }`。
   * 最小单位：大子 / 一阶灵石 / 四阶灵石；同层面额由显示层自动拆、**自动进位**。
   * v3 的 `spiritual1/2/3` 三档独立记账已作废，读档由 `migrateCurrencyV4` 合并。
   * 真源与说明见 `plugins/currency.js`；**两层不折算**。
   */
  currency: createCurrency(),
  /** 货币结构版本：4 = 单字段（v1 四字段→v2、v3 三档→v4 都由读档迁移处理） */
  currencyVersion: 4,
  /**
   * ⚠ **旧版「灵石」，只作老档迁移来源**（1 旧 = 10 大子，P17 决议 3）。
   * `migrateLegacyCurrency()` 读档时把它搬进 `currency.spiritual` / `currency.secular` 并清零；
   * 新代码**一律不再读写这个字段**。留着键是为了让老档能通过 `deepMerge`。
   */
  spiritStones: 0,
  /**
   * 旧灵石迁移修复标记（2026-10-19）。
   * 老档先按 1 旧 = 10 大子迁移过；用户改口径为「1 旧 = 1 一阶 + 90/10 拆分」，
   * 这里记录一次性补偿是否已应用，防止重复发钱。
   */
  legacyStoneFix: null,
  reinforceStones: 0, // 强化石数量
  refinementStones: 0, // 洗练石数量
  /**
   * 洗命符：子嗣诞生时可消耗 1 张，重抽灵根/本命/词条。
   * 开局送 **5 张、不可购买**（P17 决议 4）；后续只从四阶以上宝箱 /
   * 秘境大 Boss 首杀极低概率掉落。**缺省值会通过 deepMerge 补给老档**
   * （老档里已有的张数保持不变，不没收）。
   */
  fateCharms: 5,
  /**
   * 灵草库存 —— **已退役**（2026-11-08）。
   * 旧炼丹体系删除后它只剩产出没有消费口，用户拍板迁并进灵植：
   * 老档由 `migrateHerbsToPlants()` 一次性折算，之后家族工作 / 秘境直接产灵植。
   * 字段保留为空数组只为兼容老档形状，**不要再往里写**。
   */
  herbs: [],
  /** 灵草 → 灵植迁并版本（0 = 老档未迁；1 = 已迁，见 `plugins/herbs.js`） */
  herbMergeVersion: 0,
  items: [], // 物品库存（装备/丹药/灵宠/灵植/灵材混存）
  /**
   * 品种锁（2026-10-22 P28.3）：`baseId` 数组。
   * 锁住一个品种 = 该底材的**所有实例**都不进回收口（灵植/灵材按品种卖，
   * 逐件锁会变成体力活）。与将来的炼体药浴共用这套锁。
   */
  lockedSpecies: [],
  /**
   * 堆叠版本（2026-10-29 P57）。
   * 0 = 老档（灵植/灵材一物一条）；1 = 已合并成「一条带 count」。
   * ⚠ 默认值必须是 0：`$reset()`（导入存档 / GM 重置）会打回默认，
   *   导入一份老档时若默认是 1 就会跳过迁移，存档继续一地碎片。
   */
  stackVersion: 0,
  /**
   * 宝匣库存：按阶级计数（1~7 阶）。
   * 用计数对象而不是实例数组 —— 626 人口下子嗣诞生会发大量宝匣，
   * 实例数组会把 items 撑爆。开箱 UI 读 `chests[tier]`，扣 1 后走 chest.js。
   * 来源：探索古修洞府 1%（当前已接）；子嗣诞生/秘境/坊市后续接。
   */
  chests: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 },
  /**
   * 宝匣的开箱 pick 加成分布（P44 #8，2026-11-08）：`{ [tier]: { [bonus]: 件数 } }`。
   * `chests[tier]` 仍是该阶**总件数**，这里只拆「其中几件带加成」——
   * 秘境高难度给 +1 / +2，坊市 / 探索 / 首破是 0（不进这个表）。
   * 只存非零项；**老档没有这个字段 = 全部 +0，不迁移**。
   */
  chestBonus: {},
  /**
   * 特殊道具（2026-10-21）：`{ [id]: 数量 }`，10 种占位，用途未开放。
   * **不进 `items` 数组** —— 没有 tier/成色，塞进去会被装备/分解逻辑扫到。
   * 不可出售/分解（见《宝箱系统》§6.3）。
   */
  specialItems: {}
})

export const getters = {
  chestTotal() {
    return Object.values(this.chests || {}).reduce((sum, n) => sum + (Number(n) || 0), 0)
  },
  /**
   * 桂冈商店侧 4 条词条（M4 第 9 批，R102）：宝匣折扣 / 侍妾折扣 / 回收价 / 换汇优惠。
   * 纯读取转发 `gangTraitBonusOf`；UI 用它显示折后价，store 的结算走同一函数。
   */
  shopTraitBonuses() {
    return {
      chest: Number(this.gangTraitBonusOf?.('u_shop_chest')) || 0,
      maiden: Number(this.gangTraitBonusOf?.('u_shop_maiden')) || 0,
      sell: Number(this.gangTraitBonusOf?.('u_shop_sell')) || 0,
      exchange: Number(this.gangTraitBonusOf?.('u_shop_exchange')) || 0
    }
  }
}

export const actions = {
  // ---------- 货币 ----------

  /**
   * 获得货币。key 见 `plugins/currency.js` 的 CURRENCY_KEYS。
   * 未知键直接返回 false（不静默加到错误的位置）。
   */
  gainCurrency(key, amount = 0, { save = true } = {}) {
    if (!isCurrencyKey(key)) return false
    const next = addCurrency(this.currency, key, amount)
    if (next[key] === this.currency?.[key]) return false
    this.currency = next
    if (save) this.saveData()
    return true
  },

  /** 扣除货币。余额不足返回 false，不扣。 */
  spendCurrency(key, amount = 0) {
    const result = spendCurrencyFrom(this.currency, key, amount)
    if (!result.ok) return false
    this.currency = result.currency
    this.saveData()
    return true
  },

  /**
   * 凡俗 → 修仙：用大子买一阶灵石（3.8 金页子 = 380 大子 / 枚）。
   * 汇率真源在 `plugins/shop.js` 的 TUNING.exchange；本 action 只执行。
   *
   * @returns 纯函数 `secularToSpiritual` 的结果 { ok, currency, costSecular, gainedSpiritual }
   */
  exchangeSecularToSpiritual(count) {
    const bonus = this.gangTraitBonusOf?.('u_shop_exchange') || 0
    const result = secularToSpiritualPure(this.currency, count, bonus)
    if (!result.ok) return result
    this.currency = result.currency
    this.saveData()
    return result
  },

  /**
   * 修仙 → 凡俗：卖一阶灵石换大子（1 一阶 = 3.2 金页子 = 320 大子）。
   *
   * @returns 纯函数 `spiritualToSecular` 的结果 { ok, currency, costSpiritual, gainedSecular }
   */
  exchangeSpiritualToSecular(count) {
    const result = spiritualToSecularPure(this.currency, count)
    if (!result.ok) return result
    this.currency = result.currency
    this.saveData()
    return result
  },

  /**
   * **货币 v2 结构迁移（2026-10-20）**：四字段 → 三字段。
   *   daZi + jinYeZi × 100 → secular
   *   stone1 + stone2 × 100 → spiritual
   *   strategic = 0
   *
   * ⚠ 必须**早于**任何模块读钱（`persistence.initializePlayer` 里紧跟 deepMerge）。
   *   `deepMerge` 会把旧四键原样留下、同时补上新三键的默认 0，所以这里以旧键为准。
   *   迁完旧键消失，第二次调用 no-op。不 bump SAVE_VERSION：这是结构迁移，不是旧档作废。
   *
   * @returns {{secular,spiritual,strategic}|null} 折叠后的钱包；null 表示无需迁移
   */
  migrateCurrencyV2() {
    const folded = hasLegacyCurrencyFields(this.currency)
      ? foldLegacyCurrency(this.currency)
      : null
    if (folded) this.currency = folded
    if (Number(this.currencyVersion) < 2) this.currencyVersion = 2
    return folded
  },

  /**
   * **货币 v4（2026-10-31 回滚 A1）**：v3 的 `spiritual1/2/3` 三档合并回 `spiritual` 总一阶数。
   *   `spiritual = spiritual1 + spiritual2 × 100 + spiritual3 × 80,000`（**无损耗**）
   *
   * v3「三档独立、不自动进位」已作废：它让练气期所有产出一阶的玩家钱包堆成
   * 「752,040 一阶」。回滚后货币仍是一根总账、同层自动进位。
   *
   * ⚠ 必须**早于**任何模块读钱（`persistence.initializePlayer` 里紧跟 V2）。
   *   幂等：合并后三档键消失，第二次调用 no-op。不 bump `SAVE_VERSION`。
   *
   * @returns {{secular,spiritual,strategic}|null} 合并后的钱包；null 表示无需迁移
   */
  migrateCurrencyV4() {
    const merged = hasTieredCurrencyFields(this.currency)
      ? mergeTieredCurrency(this.currency)
      : null
    if (merged) this.currency = merged
    else this.currency = normalizeCurrency(this.currency)
    const version = Number(this.currencyVersion) || 0
    if (version < 4) this.currencyVersion = 4
    return merged
  },

  /**
   * 老档迁移（2026-10-19 口径）：旧 `spiritStones` **1:1 当一阶灵石**，
   * 其中 90% 留一阶、10% 拆成金页子/大子（见 `splitLegacyStones`）。
   * 迁完把旧字段清零。**幂等** —— 第二次调用返回 null。
   *
   * ⚠ 必须在 `migrateCurrencyV2()` **之后**调用（此时钱包已是三字段）。
   *   不 bump SAVE_VERSION：这是结构兼容迁移，不是「旧档作废」。
   *
   * @returns {{old,keepStone1,jinYeZi,daZi}|null} 本次迁移的拆分；null 表示无需迁移
   */
  migrateLegacyCurrency() {
    const legacy = Number(this.spiritStones) || 0
    if (legacy <= 0) {
      // 脏值（负数/NaN）也顺手清掉，免得下次又跑一遍
      if (this.spiritStones !== 0) this.spiritStones = 0
      return null
    }
    const split = splitLegacyStones(legacy)
    this.currency = addCurrency(this.currency, 'spiritual', split.keepStone1)
    this.currency = addCurrency(
      this.currency,
      'secular',
      split.jinYeZi * DENOMINATION.daZiPerJinYeZi + split.daZi
    )
    this.spiritStones = 0
    // 新迁移已经按新口径发过，不再触发下面的旧档修复
    this.legacyStoneFix = 'p17-90pct-v1'
    return split
  },

  /**
   * 一次性修复：把已经按 **旧 1:10** 迁移过的存档，补成新口径。
   *
   * 2026-10-18 那份存档：旧灵石 14,005 → 当时发了 140,050 大子。
   * 新口径应为 12,604 一阶 + 4,886 金页子 + 1,750 大子。
   * 做法：从当前凡俗层（`secular`）里扣回 140,050，再把新拆分加上去。
   *
   * ⚠ 只在 `secular >= 140,050` 时自动跑；如果玩家已经花掉一部分，
   *   自动条件不成立，需要用 GM 页手动改或导出存档后单独补。
   */
  applyLegacyStoneFix(oldStones = 14005) {
    if (this.legacyStoneFix) return { ok: false, message: '旧灵石补偿已应用过' }
    const split = splitLegacyStones(oldStones)
    const migratedDaZi = split.old * 10
    const currentSecular = Number(this.currency?.secular) || 0
    if (currentSecular < migratedDaZi) {
      return { ok: false, message: '当前大子不足以扣回旧迁移，请用 GM 页手动改' }
    }
    this.currency = {
      ...this.currency,
      secular:
        currentSecular -
        migratedDaZi +
        split.jinYeZi * DENOMINATION.daZiPerJinYeZi +
        split.daZi,
      spiritual: (Number(this.currency?.spiritual) || 0) + split.keepStone1,
      strategic: Number(this.currency?.strategic) || 0
    }
    this.legacyStoneFix = 'p17-90pct-v1'
    this.saveData()
    return { ok: true, split }
  },

  /**
   * 读档时自动识别「已被旧 1:10 迁移过、且还没花过新灵石」的存档，并补一次。
   * 条件刻意卡得很窄：凡俗层（secular）≥ 140,050、修仙层（spiritual）为 0、旧灵石已清零。
   */
  fixLegacyCurrencyRate() {
    if (this.legacyStoneFix) return false
    if ((Number(this.spiritStones) || 0) !== 0) return false
    const c = this.currency || {}
    if ((Number(c.spiritual) || 0) !== 0) return false
    if ((Number(c.secular) || 0) < 140050) return false
    return this.applyLegacyStoneFix(14005).ok
  },

  /**
   * 老档物品实例归一化（2026-10-22，P36 起含面板换代）。
   *
   * P29 之前开出的灵器 `stats = null`、没有装备部位，灵兽只是普通物品 ——
   * 玩家背包里可能已经躺着一堆「楚秦道袍」「玄龟」，不迁移的话新代码也救不回来。
   * P36（2026-10-23）起灵器还多一层：13 槽 → 5 槽、面板换成「白板 + 主属性 +
   * 副属性 + 词条」，老实例按 `statsVersion` 重生成（数值变了 = 预期行为）。
   *
   * 幂等：`statsVersion === 1` 且槽位已是 5 槽之一的实例原样返回。
   *
   * @returns {boolean} 有没有改动（改了就落盘）
   */
  migrateItemInstances() {
    let changed = false
    const items = this.items || []
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      if (!item) continue
      if (!item.baseId) {
        // 炼器产物没有底材：把旧 13 槽键（如 ring1）归一成 5 槽键；
        // P53 #3 起炼器产物带数值 `tier`，老档没有就补 1（现有三条配方全是「1 阶」）
        const legacy = item.equipSlot || item.slot || item.type
        const target = LEGACY_SLOT_TO_SLOT[legacy]
        const patch = {}
        if (target) Object.assign(patch, { equipSlot: target, slot: target, equipType: target })
        if (!Number.isFinite(Number(item.tier))) patch.tier = 1
        if (Object.keys(patch).length) {
          items[i] = { ...item, ...patch }
          changed = true
        }
        continue
      }
      const base = itemById(item.baseId)
      if (!base) continue

      if (base.category === '灵器') {
        const slot = equipSlotOfType(base.type)
        const qualityKey = equipQualityKeyOf(item.quality)
        const stale = item.statsVersion !== 1 || item.equipSlot !== slot
        if (!stale) continue
        const rolled = generateEquipment({
          slot,
          type: base.type,
          tier: base.tier,
          quality: item.quality,
          series: base.series
        })
        items[i] = {
          ...item,
          id: item.id || item.instanceId,
          equipSlot: slot,
          slot,
          equipType: slot,
          qualityKey,
          stats: rolled.stats,
          mainStats: rolled.mainStats,
          subStats: rolled.subStats,
          traits: rolled.traits,
          statsVersion: 1,
          qualityInfo: item.qualityInfo || EQUIPMENT_QUALITIES[qualityKey]
        }
        changed = true
      } else if (base.category === '灵兽' && item.type !== 'pet') {
        items[i] = {
          ...item,
          id: item.id || item.instanceId,
          type: 'pet',
          species: item.species || base.type,
          rarity: item.rarity || PET_RARITY_BY_QUALITY[item.quality] || 'mortal',
          // 灵兽的等级/面板由 `migratePetsV2` 统一归一（P43）
          level: 1,
          xp: 0,
          star: 0,
          stats: null
        }
        changed = true
      }
    }
    if (changed) this.items = items
    return changed
  },

  /**
   * 堆叠迁移（P57，2026-10-29）：灵植/灵材「一物一条」→「一条带 count」，
   * 灵草按 `id + 品质` 同样合并。
   *
   * 同时清掉**底材已从物品池删除**的可堆叠条目（`itemById` 查不到）。
   * 用户实测档共 53 种 / 812 件：45 种是 2026-10-28 物品池 575→474 删的 `n_lingcai_*`，
   * 8 种是更早删的 `g_lingzhi_*`（池里最小 0016、有断号）。判据是「查不到」，不是白名单 ——
   * **只删可堆叠项**，装备/灵宠哪怕查不到底材也留着让玩家自己卖。
   *
   * ⚠ 这一步会**删玩家背包里的东西**，所以严格幂等：`stackVersion >= STACK_VERSION` 直接跳过，
   *   且不管删了几件都会把版本置到最新 —— 否则每次读档都重跑一遍全量合并。
   *
   * **P62（2026-11-01）升到 2**：炼器产物（`category:'crafted'`）也进合并。
   * 用户真档 12.4 万条 `craft_` 金簪/金钗/素金戒指会一次塌成 3 条，
   * 存档 48MB → 1MB 以内。老档（`stackVersion: 1`）读档时会自动再跑一遍。
   *
   * **2026-11-07 升到 3**：给缺 `id` 的可堆叠条目补 id。用户真档 121 摞
   * （约 5 万件、占 21%）没有 `id`，药浴 / 一键投入 / 三换二按 `id` 找条目会**静默跳过**。
   * 合并本身幂等，重跑只是多走一遍；`normalizeStacks` 返回 `backfilledIds` 供断言。
   *
   * **2026-11-26 升到 4（#8 灵材固定成色）**：灵材 / 灵植的成色改写成底材固有值
   * （`items.withFixedMaterialQualityOf`），堆叠键因此退化为 `底材` —— **同名不同成色的堆
   * 会合并成一条、件数相加**，单堆药力（成色系数）随之变化：**预期行为、不补偿**。
   * 之后所有新产出都由 `createItemInstance` 收口，同一个 baseId 只会有一个成色。
   */
  migrateStacks() {
    if (Number(this.stackVersion) >= STACK_VERSION) return false
    // 老档的炼器产物没有 category/baseId —— 先打标，否则认不成可合并的克隆
    const adopted = adoptLegacyCraftedItems(this.items)
    // #8：先按底材重写成色，再合并 —— 顺序反了就合不到一起（键里带成色）
    const fixed = adopted.map(withFixedMaterialQualityOf)
    // 灵材箱的底材不在 `ITEM_POOL`（不能用掌门路选品表），但它们是合法条目，
    // 不能被「底材已删除」的清理顺手清掉。
    const items = normalizeStacks(fixed, id => !!itemById(id) || isMaterialBoxId(id))
    const herbs = normalizeHerbStacks(this.herbs)
    this.items = items.list
    this.herbs = herbs.list
    this.stackVersion = STACK_VERSION
    return true
  },

  /**
   * 2026-12-26（快办批-2）：老档消耗品堆的丹名快照刷新。
   *
   * 聚气丹 → 回气丹、凝神丹 → 清心丹：堆的 `name` 是出货时抄的配方名，老档不刷新会
   * 一直显示旧名。按 `baseId` 对回配方表只改 `name`，幂等（无变更返回 false ⇒ 不落盘）。
   */
  migrateConsumableNames() {
    const res = refreshConsumableNames(this.items)
    if (!res.changed) return false
    this.items = res.list
    return true
  },

  /**
   * 灵草 → 灵植迁并（2026-11-08）。
   *
   * 旧炼丹体系（B11-a2）删除后，灵草只剩产出没有消费口：家族工作 / 秘境还在往里堆，
   * 但百艺只吃 `items` 里的灵植 / 灵材，坊市回收口也不收。用户拍板**迁并进灵植**。
   *
   * 幂等靠 `herbMergeVersion`：≥1 直接跳过，迁完无论多少件都置 1。
   * **确定性**：映射只看灵草本身的 `id / name / baseValue / quality`，不掷骰子。
   * 数量 1:1，`gainInto` 会按 `stackKeyOf` 合并进已有堆（灵植本来就按「底材 + 成色」堆）。
   */
  migrateHerbsToPlants() {
    if (Number(this.herbMergeVersion) >= HERB_MERGE_VERSION) return false
    const legacy = Array.isArray(this.herbs) ? this.herbs.slice() : []
    for (const herb of legacy) {
      const units = unitsOf(herb)
      const target = herbToPlantOf(herb)
      if (!target) continue
      const item = createItemInstance(target.base, { quality: target.quality })
      gainInto(this.items, item, units)
    }
    this.herbs = []
    this.herbMergeVersion = HERB_MERGE_VERSION
    return true
  },

  /**
   * 宝匣加成分布归一（P44 #8，2026-11-08）。
   *
   * **老档不迁移**：没有 `chestBonus` 字段 = 手里所有宝匣都是 `bonusPicks = 0`，
   * 与改动前开箱完全一致（设计口径明确要求「老档默认 0、不迁移」）。
   * 这里只做形状收敛，保证 `openChestAt` 读得安全：
   *   · `chests` 必须是 1~7 的非负整数；
   *   · `chestBonus[tier]` 只留 1~2 的件数，且**带加成件数 ≤ 该阶总件数**。
   */
  normalizeChestBonus() {
    let changed = false
    const base = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 }
    if (!this.chests || typeof this.chests !== 'object' || Array.isArray(this.chests)) {
      this.chests = { ...base }
      changed = true
    } else {
      for (const tier of Object.keys(base)) {
        const n = Math.max(Math.floor(Number(this.chests[tier]) || 0), 0)
        if (this.chests[tier] !== n) {
          this.chests[tier] = n
          changed = true
        }
      }
    }
    const validShape =
      !!this.chestBonus && typeof this.chestBonus === 'object' && !Array.isArray(this.chestBonus)
    const raw = validShape ? this.chestBonus : {}
    const next = {}
    for (const tier of Object.keys(base)) {
      const map = normalizeChestBonusMap(raw[tier])
      let total = Object.values(map).reduce((sum, n) => sum + n, 0)
      const cap = Math.max(Number(this.chests[tier]) || 0, 0)
      // 超出总件数时从**低加成**开始截（高加成的留着）
      for (const bonus of Object.keys(map).map(Number).sort((a, b) => a - b)) {
        if (total <= cap) break
        const drop = Math.min(map[bonus], total - cap)
        map[bonus] -= drop
        total -= drop
        if (map[bonus] <= 0) delete map[bonus]
      }
      if (Object.keys(map).length) next[tier] = map
    }
    // 幂等：形状合法且内容一致时不写、不返回 true，否则每次读档都会白落一次盘
    if (!validShape || JSON.stringify(next) !== JSON.stringify(raw)) {
      this.chestBonus = next
      changed = true
    }
    return changed
  },

  /**
   * 灵兽迁移（P43，2026-10-25；幂等，标记 `petVersion: 1`）。
   *
   * 拍板口径（《日报 2026-10-25》§二 第 18 条）：**删 `petEssence`、不补偿**，
   * 老灵兽 `level` / `star` 归 1 / 0 —— 旧的「精华升级 + 升星」整条线作废，
   * 之后等级只靠同修。面板按新公式（白板 × 成色 × 境界系数）重算。
   *
   * 出战中的那只还要同步桂冈面板：老档 `baseAttributes` 里混着**旧面板**，
   * 必须先扣旧值、再写新值、再加回去，否则桂冈属性会永久漂移。
   */
  migratePetsV2() {
    let changed = false
    // 旧字段直接删（deepMerge 会把它从存档带进 state）
    if (Object.prototype.hasOwnProperty.call(this.$state, 'petEssence')) {
      delete this.petEssence
      changed = true
    }
    if (this.activePet && this.activePet.petVersion !== 1) {
      // 旧档：`baseAttributes` 里混着**旧面板**，先扣旧值再写新值
      this.resetPetBonuses()
      this.activePet = {
        ...this.activePet,
        level: 1,
        xp: 0,
        star: 0,
        petVersion: 1,
        combatAttributes: generatePetAttributes(this.activePet.tier, this.activePet.quality, 1)
      }
      this.applyPetBonuses()
      changed = true
    }
    const refreshDisplay = pet => {
      if (!pet || !LEGACY_PET_DISPLAY_FIX_IDS.includes(pet.baseId)) return
      const base = itemById(pet.baseId)
      if (!base || (pet.name === base.name && pet.description === base.description)) return
      pet.name = base.name
      pet.description = base.description
      pet.displayName = displayNameOf({ name: base.name, tier: pet.tier }, pet.quality)
      changed = true
    }
    refreshDisplay(this.activePet)
    const pets = (this.items || []).filter(item => item?.type === 'pet')
    for (const pet of pets) {
      refreshDisplay(pet)
      if (pet.petVersion === 1) continue
      pet.level = 1
      pet.xp = 0
      pet.star = 0
      pet.petVersion = 1
      pet.combatAttributes = generatePetAttributes(pet.tier, pet.quality, 1)
      changed = true
    }
    return changed
  },

  /** 获得洗命符（活动/补偿用；开局 5 张在 state 默认值里） */
  gainFateCharm(amount = 1) {
    const n = Math.max(Number(amount) || 0, 0)
    if (!n) return
    this.fateCharms += n
    this.saveData()
  },

  /** 消耗洗命符。数量不足返回 false，不扣 */
  spendFateCharm(amount = 1) {
    const n = Math.max(Number(amount) || 0, 0)
    if (!n) return true
    if ((Number(this.fateCharms) || 0) < n) return false
    this.fateCharms -= n
    this.saveData()
    return true
  },

  /**
   * 获得物品。
   *
   * 灵植/灵材走**堆叠加数量**（`plugins/stacks.js`）：同 `baseId + 成色` 合并成一条带 `count`，
   * 否则每掉一次就多一条 —— 实测用户真档 12,189 条 items 里有 7,510 条是这么堆出来的，
   * 存档 4.96MB、每秒加密一次把主线程打满（P57 / P58）。
   * 装备 / 灵宠仍是一条一件。
   */
  gainItem(item, { save = true, monthly = true } = {}) {
    this.gainItemCount(item, unitsOf(item), { save, monthly })
  },

  /**
   * **批量入包**：一次把同一底材 + 成色的 `count` 件并进堆里（P62 方向 7，2026-11-14）。
   *
   * 离线块结算里家族工作 / 历练掉落是「按人 × 按天」的件数，逐件 `gainItem` 会在
   * `gainInto` 里重复找合并堆 —— 真档测速里这一项单独占 8.5 秒。一次入 `count` 件
   * 与逐件入包**结果逐位相同**（`itemsFound` 也按件数计，不只加 1）。
   */
  gainItemCount(item, count = 1, { save = true, monthly = true } = {}) {
    const n = Math.max(Math.floor(Number(count) || 0), 0)
    if (!item || !n) return
    // 原地入栈，不整数组重建（离线重放里掉落很密，O(n) 拷贝会被放大）
    gainInto(this.items, item, n)
    this.itemsFound += n // 增加获得物品统计（按件数）
    // 练气期月报（2026-11-27 #3）：只数「灵材 / 灵植」的入包件数。
    // 封地取回、三换二这种「背包内部搬家」由调用方传 `monthly: false` 排除。
    if (monthly && (item.category === '灵材' || item.category === '灵植')) {
      this.noteMonthly?.({ materials: n })
    }
    if (save) this.saveData()
  },

  /** 获得灵草（同样按 `id + 品质` 叠加，口径见 `plugins/stacks.js`） */
  gainHerb(herb, units = 1, { save = true } = {}) {
    if (!herb) return
    gainHerbInto(this.herbs, herb, units)
    if (save) this.saveData()
  },

  /**
   * 获得宝匣。`tier` 是**宝匣阶级**（1~7），不是物品基阶。
   * 默认自己落盘；探索一次 tick 会连发多条，调用方传 `{ save: false }`。
   */
  gainChest(tier = 1, amount = 1, { save = true, bonus = 0, monthly = true } = {}) {
    const t = Math.min(Math.max(Math.floor(Number(tier) || 1), 1), 7)
    const n = Math.max(Math.floor(Number(amount) || 0), 0)
    if (!n) return false
    if (!this.chests || typeof this.chests !== 'object' || Array.isArray(this.chests)) {
      this.chests = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 }
    }
    this.chests[t] = (Number(this.chests[t]) || 0) + n
    // 练气期月报（2026-11-27 #3）：按「入匣个数」计数（含坊市买入）。
    if (monthly) this.noteMonthly?.({ chests: n })
    // P44 #8：只有秘境按难度给加成，其他来源 `bonus` 缺省 0，不进分布表
    const b = clampBonusPicks(bonus)
    if (b > 0) {
      if (!this.chestBonus || typeof this.chestBonus !== 'object' || Array.isArray(this.chestBonus)) {
        this.chestBonus = {}
      }
      const map = normalizeChestBonusMap(this.chestBonus[t])
      map[b] = (map[b] || 0) + n
      this.chestBonus[t] = map
    }
    if (save) this.saveData()
    return true
  },

  /** 获得特殊道具（10 种占位，按数量计数，不进 items） */
  gainSpecialItem(id, amount = 1, { save = true } = {}) {
    const key = String(id || '')
    if (!key) return false
    const n = Math.max(Math.floor(Number(amount) || 0), 0)
    if (!n) return false
    if (!this.specialItems || typeof this.specialItems !== 'object' || Array.isArray(this.specialItems)) {
      this.specialItems = {}
    }
    this.specialItems[key] = (Number(this.specialItems[key]) || 0) + n
    if (save) this.saveData()
    return true
  },

  /**
   * 宝匣残页池：还没学会的**百艺配方**（二阶及以上）+ 心法，按解锁所需物品阶过滤。
   *
   * 2026-11-07 B11-a2：旧「丹方残页」池（`plugins/pills.js`）已删 ——
   * 那 12 条丹方绑的是探索早就不再掉落的灵草，残页收进来也没有消费口。
   * 现在 `kind: 'recipe'` 专指百艺配方残页，阶映射见 `RECIPE_FRAGMENT_CHEST_TIER`。
   */
  buildFragmentPool() {
    const pool = []
    const knownRecipes = this.arts?.knownRecipes || []
    // #4 批次 2：残页池只收**已解锁艺**的配方（没入门的艺不掉它的残页）
    const unlockedArts = new Set(this.arts?.unlockedArts || STARTER_ARTS)
    for (const recipe of RECIPES) {
      // 一阶配方免残页（艺解锁即会），不进池子
      if (fragmentsNeededOf(recipe) <= 0) continue
      if (!unlockedArts.has(recipe.art)) continue
      if (knownRecipes.includes(recipe.id)) continue
      pool.push({
        kind: 'recipe',
        id: recipe.id,
        name: recipeFragmentNameOf(recipe),
        tier: recipeFragmentChestTierOf(recipe)
      })
    }
    const knownArts = this.practice?.qiArts?.known || {}
    // 功法阶 → 解锁所需物品阶（宝匣最多 7 阶，四阶功法挂在六阶）
    const ART_FRAGMENT_ITEM_TIER = { 1: 1, 2: 3, 3: 5, 4: 6 }
    for (const art of QI_ARTS) {
      // **只有心法有残页**（《功法系统》§7.1）：法术 / 器诀 / 身法 / 炼体只整本出
      if (art.category !== '心法') continue
      if (knownArts[art.id]) continue
      pool.push({
        kind: 'art',
        id: art.id,
        name: `${art.name}残页`,
        tier: ART_FRAGMENT_ITEM_TIER[artTierOf(art)] || 1
      })
    }
    return pool
  },

  /**
   * 开一个宝匣（**唯一落账点**）。扣 1 个、roll 掉落、分发到背包/货币/残页/特殊道具。
   * 宝匣纯函数层在 `plugins/chest.js`；这里只负责账。
   *
   * @returns {{ ok:boolean, message?:string, box?:object }}
   */
  openChestAt(tier, times = 1) {
    const t = Math.min(Math.max(Math.floor(Number(tier) || 1), 1), 7)
    const have = Number(this.chests?.[t]) || 0
    if (have <= 0) return { ok: false, message: '没有这个品阶的宝匣' }
    // 连开：一次最多开手里现有的数量，UI 传 10 时不会把箱子数开成负数
    const n = Math.min(Math.max(Math.floor(Number(times) || 1), 1), have)

    // P44 #8：带难度加成的宝匣先开（肥的先吃，玩家不亏）；老档没有分布 = 全部 +0
    const plan = chestOpenPlanOf(this.chestBonus?.[t], n)

    let lastBox = null
    const merged = { tier: t, entries: [], picks: 0, noDropCount: 0, opened: n, bonusPicks: 0 }
    for (let i = 0; i < n; i += 1) {
      const box = openChest(t, {
        fragmentPool: this.buildFragmentPool(),
        bonusPicks: plan.bonuses[i]
      })
      lastBox = box
      merged.picks += box.picks
      merged.bonusPicks += box.bonusPicks
      merged.noDropCount += box.noDropCount
      for (const entry of box.entries) merged.entries.push(entry)

      for (const entry of box.entries) {
        if (entry.kind === 'currency') {
          this.currency = addCurrency(this.currency, entry.currency, entry.amount)
        } else if (entry.kind === 'item') {
          // 走 gainInto：灵植/灵材按品种叠加，装备/灵宠仍是一条一件（P57）。
          // 原地入栈，不开箱 ×10 时反复重建整个数组。
          gainInto(
            this.items,
            createItemInstance(entry.base, {
              quality: entry.quality,
              // 零散 #3（2026-11-16）：新灵兽初始等级**按品阶**（1/5/10/15/20），
              // 高于主角当前层时夹到主角层，避免第一次同修被上限夹回去（等级倒退）
              petLevel: petInitialLevelOf(entry.base.tier, { playerLevel: this.level })
            })
          )
        } else if (entry.kind === 'special') {
          this.gainSpecialItem(entry.id, 1, { save: false })
        } else if (entry.kind === 'fragment') {
          if (entry.fragmentKind === 'recipe') {
            this.gainRecipeFragment(entry.id, { save: false })
          } else {
            this.gainArtFragment(entry.id, { save: false })
          }
        }
      }
    }

    this.chests[t] = have - n
    // 写回没开掉的加成分布；顺手夹一次「带加成件数 ≤ 该阶剩余件数」（脏档兜底）
    const remaining = have - n
    let left = 0
    for (const bonus of Object.keys(plan.rest).map(Number).sort((a, b) => b - a)) {
      const fit = Math.min(plan.rest[bonus], Math.max(remaining - left, 0))
      if (fit > 0) plan.rest[bonus] = fit
      else delete plan.rest[bonus]
      left += fit
    }
    if (this.chestBonus && typeof this.chestBonus === 'object' && !Array.isArray(this.chestBonus)) {
      if (Object.keys(plan.rest).length) this.chestBonus[t] = plan.rest
      else delete this.chestBonus[t]
    }

    this.saveData()
    return { ok: true, box: merged, lastBox }
  },

  /**
   * 一键全开灵材箱（B15-c #1，2026-11-08）。
   *
   * 宝匣的「灵材」大类现在掉的是灵材箱（`chest.MATERIAL_BOX_CATEGORY`），
   * 玩家在背包页一次开掉手里所有箱子：每箱 4 件同阶灵材、尽量不重样、成色独立。
   *
   * 为什么不是「拿到就自动开」：用户 2026-11-08 拍板走背包页手动一键全开 ——
   * 开箱本身要有一次「拆」的仪式感，但逐个点太烦（练气期一晚能攒一堆匣）。
   *
   * ⚠ 先摘箱子再入料：`gainInto` 按 `stackKeyOf` 找同键堆，箱子还在数组里不影响，
   *   但顺序反过来的话「箱子 → 材料」的数组变动会让 UI 闪烁两次。
   *
   * @returns {{ok:boolean, message?:string, boxes?:number, units?:number, gained?:Array}}
   */
  openAllMaterialBoxes() {
    const boxes = (this.items || []).filter(isMaterialBoxOf)
    if (!boxes.length) return { ok: false, message: '没有灵材箱' }
    const { units, gained } = openMaterialBoxesOf(boxes)
    this.items = (this.items || []).filter(item => !isMaterialBoxOf(item))
    for (const one of gained) {
      gainInto(this.items, createItemInstance(one.base, { quality: one.quality }))
    }
    this.saveData()
    return { ok: true, boxes: boxes.length, units, gained }
  },

  // ---------- 坊市：宝匣买入 / 物品回收（P28.3，2026-10-22） ----------

  /**
   * 坊市买宝匣（《模块六》§9.1）。价目在 `plugins/shop.js` 的 `CHEST_TIERS`，
   * **结账用一阶灵石**（`chestPriceOf` 把设计口径的二阶换算成一阶）。
   * 买入后进 `chests[tier]`，不自动开。
   *
   * 2026-10-25（P41 #2）：按境界解锁，**拦截放在 store 里**——
   * 只在按钮上置灰的话，任何新调用点（调试面板 / 将来的一键买）都能绕过去。
   * ⚠ 五阶要元婴（19 级），当前境界表止于 18 级 ⇒ **五阶永远买不到**，
   *   这是拍板过的预期行为，见 `plugins/shop.js` 的 `CHEST_TIERS` 注释。
   *
   * @returns {{ok:boolean, message?:string, count?:number, cost?:number}}
   */
  buyChest(tier, count = 1) {
    const unit = chestPriceOf(tier, this.gangTraitBonusOf?.('u_shop_chest') || 0)
    if (unit == null) return { ok: false, message: '该阶宝匣暂不流通' }
    if (!isChestUnlockedAt(tier, this.level)) {
      return { ok: false, message: `需 ${chestUnlockLabelOf(tier)} 才能在坊市买这一阶宝匣` }
    }
    const t = Math.trunc(Number(tier))
    const n = Math.max(Math.floor(Number(count) || 1), 1)
    const cost = unit * n
    if (!this.spendCurrency('spiritual', cost)) {
      return { ok: false, message: '修仙层灵石不足', cost }
    }
    // 兜底退款：扣钱后给不了匣子是不能接受的（正常走不到）
    if (!this.gainChest(t, n)) {
      this.gainCurrency('spiritual', cost)
      return { ok: false, message: '买入失败' }
    }
    return { ok: true, count: n, cost }
  },

  /**
   * 回收口公共选项：品种锁 + **百艺配方锁** + 出战灵宠（出战灵宠还在 items 里，不能卖）。
   *
   * 配方锁是 B11-a1 加的：排班配方要用到的品种自动锁定，
   * 否则玩家一键回收会把正在攒的料卖掉（《模块七》§六.3）。
   */
  recycleOptions() {
    const own = Array.isArray(this.lockedSpecies) ? this.lockedSpecies : []
    const recipe = Array.isArray(this.recipeLockedSpecies) ? this.recipeLockedSpecies : []
    return {
      lockedSpecies: [...new Set([...own, ...(recipe || [])])],
      activePetId: this.activePet?.id || null,
      // M4 第 9 批（R102）：桂冈回收价词条（`u_shop_sell`，0.085 = +8.5%）
      sellBonus: this.gangTraitBonusOf?.('u_shop_sell') || 0
    }
  },

  /** 切换品种锁。返回 true = 现在是锁定状态 */
  toggleSpeciesLock(baseId) {
    if (!baseId) return false
    const locks = Array.isArray(this.lockedSpecies) ? [...this.lockedSpecies] : []
    const index = locks.indexOf(baseId)
    if (index === -1) locks.push(baseId)
    else locks.splice(index, 1)
    this.lockedSpecies = locks
    this.saveData()
    return index === -1
  },

  /**
   * 卖出**一整条**（《模块六》§9.2）。回收价 = 折价 × 30%，**逐件取整**，
   * 与一键售出共用 `sellPriceOf`。
   *
   * ⚠ P57 起灵植/灵材是一条带 `count` 的堆：点一次卖掉**整堆**，
   *   总价 = 单价 × 单位数。装备/灵宠单位数恒为 1，行为与以前一致。
   *
   * @returns {{ok:boolean, message?:string, price?:number, units?:number, item?:object}}
   */
  sellItem(id) {
    const item = (this.items || []).find(entry => entry.id === id)
    if (!item) return { ok: false, message: '物品不存在' }
    const opts = this.recycleOptions()
    if (!isSellable(item, opts)) {
      return { ok: false, message: '该物品不可出售（装备中 / 已锁定 / 非回收品类）' }
    }
    const units = unitsOf(item)
    const price = sellPriceOf(item, opts.sellBonus || 0) * units
    this.items = this.items.filter(entry => entry.id !== id)
    this.currency = addCurrency(this.currency, 'spiritual', price)
    this.saveData()
    return { ok: true, price, units, item }
  },

  /**
   * 一键售出全部未锁定物品（灵器/灵兽/灵植/灵材）。
   * 装备中、品种锁定、出战中灵宠、特殊道具、残页、宝匣都自动排除。
   *
   * @returns {{ok:boolean, message?:string, count?:number, total?:number}}
   */
  sellAllUnlocked() {
    const { entries, count, total } = sumRecycle(this.items, this.recycleOptions())
    if (!count) return { ok: false, message: '没有可出售的物品' }
    const ids = new Set(entries.map(entry => entry.item.id))
    this.items = this.items.filter(item => !ids.has(item.id))
    this.currency = addCurrency(this.currency, 'spiritual', total)
    this.saveData()
    return { ok: true, count, total }
  },

  /**
   * 灵材定向兑换 —— **三换二**（2026-11-01，坊市「兑换」页）。
   *
   * `3 件同阶任意五系灵材/灵植 → 2 件同阶指定系`，无视成色、产物成色随机。
   * 源系自动取「该阶件数最多、且不是目标系」的那一系（玩家不用自己算哪一系堆成山）。
   * 真源 `plugins/materialExchange.js`；为什么需要它见日报 2026-11-01 §十三。
   *
   * @returns {{ok:boolean, message?:string, sourceElement?:string,
   *            targetElement?:string, consumed?:number, produced?:Array}}
   */
  exchangeMaterial({ tier, targetElement, sourceElement, rng = Math.random } = {}) {
    const plan = planExchange({
      items: this.items || [],
      tier,
      targetElement,
      // #38（2026-12-23）：兑换页可自选源系；不传则维持「自动取件数最多」
      ...(sourceElement ? { sourceElement } : {}),
      // `bathExcludeOptions` 是 **getter**（返回对象），展开的是它本身，不要加 `()`
      ...this.bathExcludeOptions
    })
    if (!plan.ok) return { ok: false, message: plan.reason }
    const produced = rollExchangeOutput(plan.bases, plan.gain, rng)
    // 先扣后入：扣料走 takeUnits（按件扣），入包走 gainItem（自动并堆）
    this.items = takeUnits(this.items || [], planFromUnits(plan.consumed))
    // 月报口径（2026-11-27 #3）：三换二是「3 件换 2 件」的转换，不算本月新获得
    for (const item of produced) this.gainItem(item, { save: false, monthly: false })
    this.saveData()
    return { ok: true, sourceElement: plan.sourceElement, targetElement, consumed: plan.consumed.length, produced }
  },

  /**
   * 一键装备（《装备系统》§12.1 + 《模块二》§15.4，P36）。
   *
   * 一次把桂冈 5 槽与**所有出战子嗣**的攻/防两槽穿到当前能穿的最好。
   * 分配与评分是纯函数 `planAutoEquip`；这里只负责搬物品、加减面板、落盘一次。
   *
   * ⚠ 不能复用 `equipArtifact` / `equipOffspringItem`：它们每件都 `saveData()`，
   *   一次换十几件就是十几次整档序列化 + 加密。所以走 `_applyArtifactStats` 手工加减。
   * ⚠ 换下来的旧件**回背包**，不会被卖掉 —— 与手动换装一致。
   *
   * `player` / `offspring` 是**换装明细**（旧件 → 新件），给背包页的结果弹窗用；
   * 子嗣那几条额外带 `childName`，免得视图层再查一遍名单。
   *
   * @returns {{ok:boolean, changed:number, playerCount:number, offspringCount:number,
   *   childCount:number, player:Array, offspring:Array}}
   */
  autoEquipAll() {
    const plan = planAutoEquip({
      items: this.items || [],
      level: this.level,
      equippedArtifacts: this.equippedArtifacts,
      lockedSpecies: Array.isArray(this.lockedSpecies) ? this.lockedSpecies : [],
      children: this.offspring?.list || [],
      nowGameSeconds: this.clockGameTime
    })

    const changed = plan.player.length + plan.offspring.length
    if (!changed) {
      return { ok: true, changed: 0, playerCount: 0, offspringCount: 0, childCount: 0, player: [], offspring: [] }
    }

    /**
     * P62：计划里挑中的可能是**一条带 count 的炼器堆** —— 穿上/给子嗣的必须是拆出来的实例，
     * 背包里那条只减 1。`planAutoEquip` 是纯函数、只知道 id，所以在这里补这一步：
     * 记下每个堆被用掉几件，最后按剩余数量把它塞回 `plan.items`。
     */
    const usedStacks = new Map()
    const splitOf = item => {
      if (!isStackable(item) || unitsOf(item) <= 1) return item
      usedStacks.set(item.id, (usedStacks.get(item.id) || 0) + 1)
      return instanceOf(item, nextInstanceIdOf(item))
    }

    // 桂冈：先扣旧件的加成，再补新件
    for (const move of plan.player) {
      if (move.previous) this._applyArtifactStats(move.previous, -1)
      move.item = splitOf(move.item)
      // 槽位字段归一，与 equipArtifact 保持同一份写法（详情弹窗按它判断）
      move.item.equipSlot = move.slot
      move.item.slot = move.slot
      move.item.equipType = move.slot
      this._applyArtifactStats(move.item, 1)
      this.equippedArtifacts[move.slot] = move.item
    }

    // 子嗣：整件实例挪过去（面板最后加算，不吃境界/灵根/本命，不需要增量记账）
    const list = this.offspring?.list || []
    for (const move of plan.offspring) {
      const child = list.find(c => c.id === move.childId)
      if (!child) continue
      if (!child.equipment || typeof child.equipment !== 'object') {
        child.equipment = emptyOffspringEquipment()
      }
      child.equipment[move.slot] = splitOf(move.item)
    }

    // 被拆过一件的堆：按剩余数量补回背包（planner 把它整条移走了）
    for (const [id, used] of usedStacks) {
      const entry = (this.items || []).find(item => item.id === id)
      if (!entry) continue
      const left = unitsOf(entry) - used
      if (left > 0) plan.items.push({ ...entry, count: left })
    }

    this.items = plan.items
    this.saveData()
    return {
      ok: true,
      changed,
      playerCount: plan.player.length,
      offspringCount: plan.offspring.length,
      childCount: plan.childCount,
      player: plan.player.map(move => ({
        slot: move.slot,
        item: move.item,
        previous: move.previous
      })),
      offspring: plan.offspring.map(move => ({
        childId: move.childId,
        childName: list.find(c => c.id === move.childId)?.name || '',
        slot: move.slot,
        item: move.item,
        previous: move.previous
      }))
    }
  },

  // 添加装备到背包
  addEquipment(equipment) {
    if (!this.items) {
      this.items = []
    }
    this.items.push(equipment)
    this.saveData()
  },
  // 卖出装备
  async sellEquipment(equipment) {
    const index = this.items.findIndex(i => i.id === equipment.id)
    if (index === -1) {
      return { success: false, message: '装备不存在' }
    }
    return new Promise(resolve => {
      const worker = new Worker(new URL('../../workers/equipment.js', import.meta.url))
      worker.onmessage = e => {
        const { stoneAmount, itemId } = e.data
        this.reinforceStones += stoneAmount
        // P62：点一次只卖**一件** —— 炼器产物是堆，扣 1 而不是整条删掉
        const index = this.items.findIndex(i => i.id === itemId)
        if (index > -1) {
          const have = unitsOf(this.items[index])
          if (have > 1) this.items[index] = { ...this.items[index], count: have - 1 }
          else this.items.splice(index, 1)
        }
        this.saveData()
        worker.terminate()
        resolve({ success: true, message: `成功卖出装备，获得${stoneAmount}个强化石` })
      }
      // 只传递必要的数据
      worker.postMessage({
        type: 'single',
        equipment: {
          id: equipment.id,
          quality: equipQualityKeyOf(equipment.quality)
        }
      })
    })
  },
  // 批量卖出装备
  async batchSellEquipments(quality = null, equipmentType = null) {
    return new Promise(resolve => {
      const worker = new Worker(new URL('../../workers/equipment.js', import.meta.url))
      worker.onmessage = e => {
        const { totalStones, itemsToRemove, count } = e.data
        this.reinforceStones += totalStones
        this.items = this.items.filter(item => !itemsToRemove.includes(item.id))
        this.saveData()
        worker.terminate()
        resolve({
          success: true,
          message: `成功卖出${count}件装备，获得${totalStones}个强化石`
        })
      }
      // 将数据转换为纯对象数组
      const itemsToSell = this.items
        .filter(item => {
          if (!item || !item.type || item.type === 'pill' || item.type === 'pet') return false
          // 宝匣灵器的部位在 equipSlot、成色是中文；与炼器产物统一后再比
          const slot = item.equipSlot || item.type
          if (equipmentType && slot !== equipmentType) return false
          if (quality && equipQualityKeyOf(item.quality) !== quality) return false
          return true
        })
        .map(item => ({
          id: item.id,
          type: item.equipSlot || item.type,
          quality: equipQualityKeyOf(item.quality),
          // P62：炼器产物是堆，一个条目代表 N 件 —— 矿石数量也要 ×N
          units: unitsOf(item)
        }))
      // 发送简化后的数据
      worker.postMessage({
        type: 'batch',
        items: JSON.parse(JSON.stringify(itemsToSell)),
        quality,
        equipmentType
      })
    })
  }
}
