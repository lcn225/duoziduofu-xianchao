// 战斗属性四件套 + 装备栏位 + 装备加成汇总
//
// 注意：baseAttributes / combatAttributes / combatResistance / specialAttributes 是
// 角色当前生效的属性（含装备与灵宠加成），artifactBonuses 记录其中来自装备的部分。
// 穿脱装备与灵宠出战都会同时改这两处，二者必须保持同步。
//
// 2026-10-23（P36）：装备栏位从 13 个收敛到 **5 个**（武器/防具/头饰/饰品/法宝）。
// 老档按 `equipVersion: 2` 迁移：能映射的槽位保留、其余卸回背包；**不自动卖**。
// 迁移时旧装备的面板按新公式重生成 —— 玩家会发现数值变了，这是预期行为。

import {
  EQUIP_SLOT_KEYS,
  LEGACY_SLOT_TO_SLOT,
  equipSlotOfType,
  generateEquipment
} from '../../plugins/equipment.js'
import {
  COMBAT_PANEL_SINGLE_CHANNELS,
  combatPanelStagesOf,
  innateAttributesOf,
  realmPanelMultiplierOf
} from '../../plugins/stats.js'
// #49 人物详情纯函数拆解（属性来历 / 战斗属性来源 / 词条汇总 / 丹论）
import { buildCharacterDetailOf } from '../../plugins/characterDetail.js'
import { specialtyCoefForType } from '../../plugins/innerCourt.js'
// 词条新制 M4 第 2 批（2026-12-24）：桂冈战斗百分比 19 条通道 → 战斗属性字段
import { mergeGangCombatRatesOf } from '../../plugins/traitRoll.js'
// P62：炼器产物是一条带 count 的堆，穿/脱要按「拆一件 / 还一件」处理
import { gainInto, instanceOf, isStackable, nextInstanceIdOf, unitsOf } from '../../plugins/stacks.js'
// P56-c：器诀的装备百分比（与专精词条**同一加区**，见 `artifactPanel`）
import { vesselArtBonusForTypeOf } from '../../plugins/artEffects.js'
// P25（2026-11-16）：老档属性迁移要按新公式重算出战灵宠面板
import { petPanelOf } from '../../plugins/petUnit.js'

/** 新装备槽的默认值（迁移与 reset 都用它，避免两处写两份） */
const EMPTY_EQUIPPED = () => ({
  weapon: null, // 武器
  body: null, // 防具
  head: null, // 头饰
  accessory: null, // 饰品
  artifact: null // 法宝
})

export const state = () => ({
  /**
   * 基础战斗属性（**本体 + 装备 + 灵宠**，穿脱时原地加减 —— 见 `innateAttributes()`）。
   *
   * 2026-11-16（P25）：攻击 / 生命 / 防御整体 ×10（10/100/5 → 100/1000/50），
   * 配合新的「大境界基数 1/4/16」让装备占比从 77~94% 降到 25~65%。
   * **速度不 ×10**（不吃大境界乘区，仍是 10 起步）。
   */
  baseAttributes: {
    attack: 100, // 攻击
    health: 1000, // 生命
    defense: 50, // 防御
    speed: 10 // 速度
  },
  // 战斗属性
  combatAttributes: {
    critRate: 0, // 暴击率
    comboRate: 0, // 连击率
    counterRate: 0, // 反击率
    stunRate: 0, // 眩晕率
    dodgeRate: 0, // 闪避率
    vampireRate: 0 // 吸血率
  },
  // 战斗抗性
  combatResistance: {
    critResist: 0, // 抗暴击
    comboResist: 0, // 抗连击
    counterResist: 0, // 抗反击
    stunResist: 0, // 抗眩晕
    dodgeResist: 0, // 抗闪避
    vampireResist: 0 // 抗吸血
  },
  // 特殊属性
  specialAttributes: {
    healBoost: 0, // 强化治疗
    critDamageBoost: 0, // 强化爆伤
    critDamageReduce: 0, // 弱化爆伤
    finalDamageBoost: 0, // 最终增伤
    finalDamageReduce: 0, // 最终减伤
    combatBoost: 0, // 战斗属性提升
    resistanceBoost: 0 // 战斗抗性提升
  },
  // 装备栏位（5 槽，P36）
  equippedArtifacts: EMPTY_EQUIPPED(),
  /** 装备结构版本；2 = 5 槽 + 新面板公式。老档为 0，迁移后置 2（幂等） */
  equipVersion: 0,
  /**
   * 本体属性刻度版本（2026-11-16，P25）。
   *
   * 1 = 基础值已 ×10（攻击 100 / 生命 1000 / 防御 50）；0 = 老档（10 / 100 / 5）。
   * ⚠ 默认值**必须是 0** —— 导入老档后必须真的跑一遍 `migrateAttributeScale`。
   */
  attributeScaleVersion: 0,
  // 装备加成属性
  artifactBonuses: {
    // 基础属性加成
    attack: 0,
    health: 0,
    defense: 0,
    speed: 0,
    // 战斗属性加成
    critRate: 0,
    comboRate: 0,
    counterRate: 0,
    stunRate: 0,
    dodgeRate: 0,
    vampireRate: 0,
    // 抗性加成
    critResist: 0,
    comboResist: 0,
    counterResist: 0,
    stunResist: 0,
    dodgeResist: 0,
    vampireResist: 0,
    // 特殊属性加成
    healBoost: 0,
    critDamageBoost: 0,
    critDamageReduce: 0,
    finalDamageBoost: 0,
    finalDamageReduce: 0,
    combatBoost: 0,
    resistanceBoost: 0,
    // 修炼相关加成
    cultivationRate: 1,
    spiritRate: 1
  }
})

export const getters = {
  /**
   * 本体乘区 `大境界基数 × 小境界乘数`（P25，2026-11-16）。
   * 练气一层 ×1.0、筑基一层 ×4.4、金丹一层 ×17.6、金丹十层 ×32.0。
   * ⚠ 速度不读它（速度只吃小境界乘数），需要时用 `speedMultiplierOf`。
   */
  realmPanelMultiplier() {
    return realmPanelMultiplierOf(this.level)
  },
  /**
   * 本体四属性 = `baseAttributes` 扣掉装备与灵宠加成。
   *
   * state 里的 `baseAttributes` 是**含加成**的现值（穿脱装备时原地加减），
   * 境界乘区只乘本体，所以这里按 `artifactBonuses` 与出战灵宠的面板反推。
   * 两者都必须与 `baseAttributes` 同步，否则面板会漂 —— 见本文件顶部注释。
   */
  innateAttributes() {
    return innateAttributesOf({
      base: this.baseAttributes,
      artifact: this.artifactBonuses,
      pet: this.activePet?.combatAttributes || {}
    })
  },
  /**
   * 装备加成（**已套传承专精 + 器诀**，P60 / P56-c）。
   *
   * 两样东西在**同一个加区**（《功法系统》§4.3「与词条加算」）：
   *   专精词条 → 细类命中器型 ×1.2 / 大类命中 ×1.1，取最高不叠乘；
   *   器诀功法 → 按等级的百分比（`artEffects.js`），只加对应器型，缺失器型 = 全部灵器。
   * 合计写法 = `1 + 专精增量 + 器诀百分比`，**先加总再乘装备白板**。
   *
   * 两样都没有时直接返回 `artifactBonuses`，行为与旧版完全一致。
   * 只影响**面板求和**，不改 `baseAttributes` / `artifactBonuses` 本身。
   */
  artifactPanel() {
    // M4 第 3 批（2026-12-24）：专精 = 老档传承 `legacySpecialties` ∪ 桂冈抢来的 `gangSpecialties`，
    // 共用 `specialtyCoefForType` 取最高（细类 ×1.2 / 大类 ×1.1，不叠乘）；两处都没有时走下方短路
    const specialties = [...(this.legacySpecialties || []), ...(this.gangSpecialties || [])]
    const vesselMap = this.vesselArtBonusMap || {}
    if (!specialties.length && !Object.keys(vesselMap).length) return this.artifactBonuses
    const out = {}
    for (const key of Object.keys(this.artifactBonuses)) out[key] = 0
    for (const slot of EQUIP_SLOT_KEYS) {
      const item = this.equippedArtifacts?.[slot]
      if (!item?.stats) continue
      const coef =
        specialtyCoefForType(specialties, item.type) + vesselArtBonusForTypeOf(vesselMap, item.type)
      for (const [key, value] of Object.entries(item.stats)) {
        if (out[key] === undefined) continue
        out[key] += (Number(value) || 0) * coef
      }
    }
    return out
  },
  /**
   * 桂冈四属性**真值**（战斗、顶栏、秘境快照都读它）。
   *
   * `= (本体 × 境界乘区 + 装备 + 灵宠 + 炼体) × (1 + 传承战力词条) × (1 + 桂冈词条战力) × (1 + 非心法功法) × (1 + 对应四维通道)`
   * —— 前四个是乘在四维上的**共同乘区**（《装备系统》§十 + §15.5.4 B 类 + 词条新制 `u_combat`；
   * 《功法系统》§5.4 第 2 条「跨系统乘算」）。非心法的四项已各自套过软上限（P56-c）。
   * 词条新制 M4 第 2 批（2026-12-24）：四维各自再乘 `(1 + u_max_health / u_damage / u_defense / u_speed)`，
   * 只影响对应那一维（生命 / 攻击 / 防御 / 速度）。
   */
  combatPanel() {
    // 公式唯一真源：stats.js 的 combatPanelStagesOf（#49 2026-12-26 抽出，拆解与终值共用）
    const bonusOf = channel => Number(this.gangTraitBonusOf?.(channel)) || 0
    const singleChannels = {}
    for (const [attr, channel] of Object.entries(COMBAT_PANEL_SINGLE_CHANNELS)) {
      singleChannels[attr] = bonusOf(channel)
    }
    return combatPanelStagesOf({
      level: this.level,
      innate: this.innateAttributes,
      artifact: this.artifactPanel,
      pet: this.activePet?.combatAttributes || {},
      body: this.bodyBonus,
      legacyCombatBonus: this.legacyCombatBonus,
      gangCombatBonus: bonusOf('u_combat'),
      nonArtEffects: this.nonArtEffects || {},
      singleChannels
    }).panel
  },

  /**
   * 人物详情拆解（#49，2026-12-26）：顶栏「详细信息」展开时按需读取，纯函数计算。
   * 不新增存档字段；不展开时不求值（视图侧用 `v-if="showDetail"` 闸住，护 168×）。
   */
  characterDetail() {
    const bonusOf = channel => Number(this.gangTraitBonusOf?.(channel)) || 0
    const singleChannels = {}
    for (const [attr, channel] of Object.entries(COMBAT_PANEL_SINGLE_CHANNELS)) {
      singleChannels[attr] = bonusOf(channel)
    }
    return buildCharacterDetailOf({
      level: this.level,
      baseAttributes: this.baseAttributes,
      artifactBonuses: this.artifactBonuses,
      artifactPanel: this.artifactPanel,
      petAttributes: this.activePet?.combatAttributes || {},
      bodyBonus: this.bodyBonus,
      legacyCombatBonus: this.legacyCombatBonus,
      gangCombatBonus: bonusOf('u_combat'),
      nonArtEffects: this.nonArtEffects || {},
      singleChannels,
      combatRateBase: {
        ...this.combatAttributes,
        ...this.combatResistance,
        ...this.specialAttributes
      },
      gangChannels: this.gangTraitRawByChannel || {},
      robbedTraits: this.practice?.robbedTraits || [],
      legacyTraits: this.practice?.legacyTraits || [],
      realmTier: this.realmTier,
      danLun: this.danLun
    })
  },

  /**
   * 战斗百分比真值（基础三组 + 桂冈词条 19 条通道，M4 第 2 批，2026-12-24）。
   * 基础值 = state 的 `combatAttributes` / `combatResistance` / `specialAttributes`（三组键互不重名）；
   * 词条按 `COMBAT_RATE_CHANNEL_MAP` 逐字段加算（pp 已是小数，直接相加）。
   * 秘境 / 飞鹰阁快照（`buildPlayerSnapshot`）与顶栏展示都读它 —— 别绕过它直读 state。
   */
  combatRateStats() {
    return mergeGangCombatRatesOf(
      { ...this.combatAttributes, ...this.combatResistance, ...this.specialAttributes },
      this.gangTraitRawByChannel
    )
  }
}

export const actions = {
  /**
   * 装备面板的加减（穿 / 脱共用）：`sign = +1` 穿上、`-1` 卸下。
   *
   * 抽出来是为了「一键装备」能一口气换 N 件、**只在最后落盘一次** ——
   * 原来每穿一件都 `saveData()`，换成十几件就是十几次整档序列化 + 加密。
   *
   * ⚠ 只改记忆里那四组属性与 `artifactBonuses`，**不动 `items` / `equippedArtifacts`**，
   *   搬运物品由调用方负责。
   */
  _applyArtifactStats(item, sign = 1) {
    const stats = item?.stats
    if (!stats) return
    Object.entries(stats).forEach(([key, value]) => {
      if (this.artifactBonuses[key] === undefined) return
      const delta = (Number(value) || 0) * sign
      this.artifactBonuses[key] += delta
      // 根据属性类型应用到对应的属性组
      if (key in this.baseAttributes) {
        this.baseAttributes[key] += delta
      } else if (key in this.combatAttributes) {
        this.combatAttributes[key] = Math.min(1, Math.max(0, this.combatAttributes[key] + delta))
      } else if (key in this.combatResistance) {
        this.combatResistance[key] = Math.min(1, Math.max(0, this.combatResistance[key] + delta))
      } else if (key in this.specialAttributes) {
        this.specialAttributes[key] += delta
      }
    })
  },

  // 穿上装备
  equipArtifact(artifact, slot) {
    // 检查境界要求
    if (artifact.requiredRealm && this.level < artifact.requiredRealm) {
      return { success: false, message: '境界不足，无法装备此装备' }
    }
    // 槽位归一：可能是 5 槽键、旧 13 槽键、或灵器中文 type（炼器产物 type === slot）
    const target = EQUIP_SLOT_KEYS.includes(slot)
      ? slot
      : LEGACY_SLOT_TO_SLOT[slot] ||
        (EQUIP_SLOT_KEYS.includes(artifact.equipSlot)
          ? artifact.equipSlot
          : EQUIP_SLOT_KEYS.includes(artifact.type)
            ? artifact.type
            : equipSlotOfType(artifact.type))
    // 校验都过了才动背包：堆里扣 1（拆出实例），单件直接整条移走
    artifact = this._takeOneUnit(artifact)
    // 先卸下当前装备
    if (this.equippedArtifacts[target]) {
      this.unequipArtifact(target)
    }
    // 穿上新装备（顺手把实例上的槽位字段也归一，UI 与对比都用它）
    artifact.equipSlot = target
    artifact.slot = target
    artifact.equipType = target
    this.equippedArtifacts[target] = artifact
    // 应用装备加成
    this._applyArtifactStats(artifact, 1)
    this.saveData()
    return { success: true, message: '装备成功' }
  },
  /**
   * 从背包里「扣掉一件」，返回真正要穿上的那个实例（P62）。
   *
   * 炼器产物在背包里是一条带 `count` 的堆（`stacks.isCraftedClone`）：
   *   · 堆里还有多件 → 数量减 1，**拆出一个新实例**穿在身上（id 必须换，不能和堆共用）；
   *   · 只剩一件 / 普通掉落灵器 → 整条从背包移除，穿的就是它本身。
   * 找不到条目（老调用方直接传对象）时原样返回，不报错。
   */
  _takeOneUnit(artifact) {
    if (!artifact) return artifact
    const at = (this.items || []).findIndex(entry => entry.id === artifact.id)
    if (at === -1) return artifact
    const entry = this.items[at]
    const have = unitsOf(entry)
    if (isStackable(entry) && have > 1) {
      this.items[at] = { ...entry, count: have - 1 }
      return instanceOf(entry, nextInstanceIdOf(entry))
    }
    this.items.splice(at, 1)
    return entry
  },
  // 卸下装备
  unequipArtifact(slot) {
    const artifact = this.equippedArtifacts[slot]
    if (artifact) {
      // 移除装备加成
      this._applyArtifactStats(artifact, -1)
      // 将装备返回到背包（P62：炼器产物走 gainInto 才能并回堆里）
      gainInto(this.items, artifact)
      this.equippedArtifacts[slot] = null
      this.saveData()
      return true
    }
    return false
  },
  /**
   * 老档本体属性迁移（P25，2026-11-16）：基础值 ×10（**只放本体**）。
   *
   * 为什么不能整条 `baseAttributes × 10`：它混着装备与灵宠加成（穿脱时原地加减），
   * 整条乘会把玩家已经穿着的装备也放大 10 倍。所以按背面两份加成反推本体，
   * 本体 ×10 后把**新的**装备 / 灵宠加成加回去。
   *
   * 灵宠这一项同时换新口径（白板 ×10 + 大境界基数按等级），所以出战灵宠的
   * `combatAttributes` 缓存也要就地重算，否则 `innateAttributes` 扣错、面板永远漂。
   *
   * **速度不放大**（不吃大境界乘区）；**已烘死在装备实例上的 `stats` 不改**。
   *
   * @returns {boolean} 有没有改动
   */
  migrateAttributeScale() {
    if (Number(this.attributeScaleVersion) >= 1) return false
    const scale = { attack: 10, health: 10, defense: 10, speed: 1 }
    const artifact = this.artifactBonuses || {}
    const pet = this.activePet || null
    const oldPet = pet?.combatAttributes || {}
    const newPet = pet ? petPanelOf(pet) : {}
    for (const key of Object.keys(scale)) {
      const raw = Number(this.baseAttributes[key]) || 0
      const gear = Number(artifact[key]) || 0
      const innate = raw - gear - (Number(oldPet[key]) || 0)
      this.baseAttributes[key] =
        Math.round((innate * scale[key] + gear + (Number(newPet[key]) || 0)) * 10) / 10
    }
    if (pet && newPet.health != null) pet.combatAttributes = newPet
    this.attributeScaleVersion = 1
    this.saveData()
    return true
  },

  /**
   * 老档装备结构迁移：13 槽 → 5 槽（`equipVersion: 2`，幂等）。
   *
   * 规则（《装备系统》§十三）：
   *   · weapon→武器，body→防具，head→头饰，artifact→法宝，ring1→饰品；
   *   · 其余 8 个旧槽（裤子/鞋子/肩甲/手套/护腕/项链/戒指2/腰带）**强制卸回背包**，不自动卖；
   *   · 拔下来的灵器按新公式（白板 + 主属性 + 副属性 + 词条）**重生成面板**，
   *     玩家会发现数值变了 —— **这是预期行为**，UI 迁移后会提示一次。
   *
   * 面板不能直接重算：baseAttributes 里同时混着灵宠加成，只能「先扣旧、再重新穿上」。
   *
   * @returns {boolean} 有没有改动
   */
  migrateEquipSlotsV2() {
    if (Number(this.equipVersion) >= 2) return false
    const snapshot = Object.entries({ ...(this.equippedArtifacts || {}) })
    const next = EMPTY_EQUIPPED()

    for (const [oldSlot, item] of snapshot) {
      if (!item) continue
      // 扣掉旧面板 + 回背包（unequipArtifact 自己落盘）
      this.unequipArtifact(oldSlot)
      const target =
        LEGACY_SLOT_TO_SLOT[oldSlot] ||
        (EQUIP_SLOT_KEYS.includes(item.equipSlot) ? item.equipSlot : null)
      // 映射不到新槽，或者同槽已经占了一件 → 留在背包里，不自动卖
      if (!target || next[target]) continue
      next[target] = this.regenerateEquipmentPanel(item, target)
    }

    this.equippedArtifacts = next
    for (const [slot, item] of Object.entries(next)) {
      if (item) this.equipArtifact(item, slot)
    }
    this.equipVersion = 2
    this.saveData()
    return true
  },

  /**
   * 按 P36 新公式重生成一件灵器的面板（迁移 / 补数据用）。
   * 炼器产物没有 baseId（面板是配方写死的），只归一槽位，不重掷。
   */
  regenerateEquipmentPanel(item, slot) {
    const target = slot || (EQUIP_SLOT_KEYS.includes(item?.equipSlot) ? item.equipSlot : null)
    if (!item || !target) return item
    if (!item.baseId) {
      return { ...item, equipSlot: target, slot: target, equipType: target }
    }
    const rolled = generateEquipment({
      slot: target,
      type: item.type,
      tier: item.tier,
      quality: item.quality,
      series: item.series
    })
    return {
      ...item,
      equipSlot: target,
      slot: target,
      equipType: target,
      stats: rolled.stats,
      mainStats: rolled.mainStats,
      subStats: rolled.subStats,
      traits: rolled.traits,
      statsVersion: 1
    }
  },

  // 获取装备总加成
  getArtifactBonus(type) {
    // 不能用 `|| 1`：合法加成 0 会被误返回 1（乘法类字段才需要 1 作默认值）
    return this.artifactBonuses[type] ?? 0
  }
}
