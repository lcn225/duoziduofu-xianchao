import {
  buildInitialPractice,
  QI_ART_MAP,
  FATE_ITEM_MAP,
  SPIRIT_LAND_MAP,
  ART_FRAGMENT_NEEDED,
  artGradeOf,
  artTierOf,
  fateItemViewOf
} from '../../plugins/cultivationData'
import { itemById } from '../../plugins/items'
import {
  TUNING,
  calcHarmony,
  fitFactorOf,
  fateSpeedCoef,
  spiritLandOutputOf,
  spiritPerSecondOf,
  qiArtLevelOf,
  qiArtLevelBonusOf,
  bestQiArtOf,
  qiArtPoolOf,
  isUniversalArt
} from '../../plugins/harmony'
import { routePracticeSecondsOf, hasUnassignedUniversalArtOf } from '../../plugins/practicePace'
import {
  nonArtEffectsOf,
  nonArtRawEffectsOf,
  nonArtEffectPartsOf,
  vesselArtBonusMapOf
} from '../../plugins/artEffects'
import { isTierAtLeast } from '../../plugins/tiers'
import {
  getRealmName,
  getBreakthroughRequirement,
  getLandTierRequirement,
  INITIAL_REALM_NAME
} from '../../plugins/realm'
import { bodyBonusOf } from '../../plugins/stats'
// 词条新制 M4 第 3 批（2026-12-24）：功法类别 → 桂冈词条通道（u_art_<kind>）
import { ART_CATEGORY_CHANNEL_MAP } from '../../plugins/traitSystemData.js'

// 修行路径：功法 / 同参 / 灵地 / 本命
//
// 命名说明：不能叫 `cultivation` —— core.js 已有同名的 state 字段（修为值），
// 而 index.js 的 Object.assign 合并会让同名键**静默覆盖**且 assertUnique 不检查 state。
// 这里用单个顶层键 `practice`，与既有 9 个模块的 state 零碰撞可能。
export const state = () => ({
  practice: buildInitialPractice()
})

export const getters = {
  // ---------- 当前选中项 ----------
  activeQiArt() {
    return QI_ART_MAP[this.practice.qiArts.active] || null
  },
  activeQiArtEntry() {
    return this.practice.qiArts.known[this.practice.qiArts.active] || null
  },
  activeFateItem() {
    return fateItemViewOf(this.practice.fateItems.active)
  },
  /**
   * 背包里**可当同参**的底材 id（2026-10-22）。
   *
   * 同一件物品可以有多个身份（《模块一》§9.1）：在背包、在身上、在出战，
   * 都算拥有。灵器/灵兽/灵植/灵材全收 —— 判定只看底材的 category/series/type。
   */
  ownedFateItemIds() {
    const seen = new Set()
    const push = raw => {
      const id = raw?.baseId || raw?.id
      if (id && itemById(id)) seen.add(id)
    }
    for (const item of this.items || []) push(item)
    for (const item of Object.values(this.equippedArtifacts || {})) if (item) push(item)
    if (this.activePet) push(this.activePet)
    return [...seen]
  },
  activeFateItemEntry() {
    return this.practice.fateItems.known[this.practice.fateItems.active] || null
  },
  currentSpiritLand() {
    return SPIRIT_LAND_MAP[this.practice.spiritLand.current] || null
  },

  // ---------- 功法层数 / 等级加成（均由原始秒数现算） ----------
  activeQiArtMaxLevel() {
    return artGradeOf(this.activeQiArt).maxLevel
  },
  /** 主修功法层数：由修炼时长派生（100 游戏小时一层） */
  qiArtLevel() {
    return qiArtLevelOf(this.activeQiArtEntry, this.activeQiArt)
  },
  /** 主修功法当前的等级加成（每级 +0.25%，进契合度） */
  qiArtLevelBonus() {
    return qiArtLevelBonusOf(this.activeQiArt, this.activeQiArtEntry)
  },
  /**
   * 心法**池**（`{ id, art, entry }[]`）与「当前生效」那本 —— 门槛与速度都读池里的最大值。
   * 「已练过 + 当前主修」的判定在 `harmony.qiArtPoolOf`，这里只做转发。
   */
  qiArtPool() {
    return qiArtPoolOf(this.practice)
  },
  effectiveQiArtId() {
    return bestQiArtOf(this.practice).id
  },
  /**
   * 是否有**已习得、未满级、且尚未安排过任何一本通用心法**的红点
   * （2026-12-01 #20 ③；2026-12-24 拍板：主修/备选里只要有一本通用心法就全消）。
   *
   * 导航「功法·同参」的红点判据。通用心法不参与「取最高」、只按等级加全局契合
   * （`harmony.universalBonusOf`，总额封顶 +0.05），且练满需 7,489 / 443,167 游戏小时；
   * 旧「未满级就一直亮」会让玩家设好主修/备选后仍被红点困住，甚至误以为卡门停了熟练度。
   * 现在红点 = 「拿到了通用心法但一本都还没安排」；把任意一本设为主修或备选即全消
   * （2 本通用心法只有主修/备选各 1 个位，逐本判定会互相顶掉、永远消不掉）。
   * 通用心法本身仍在背后慢慢涨级，不因红点消失而停。
   * 判定只认「已习得」—— 没学过的书不亮点（红点 = 可处理，不是「世上还有这本书」）。
   */
  hasUnassignedUniversalQiArt() {
    return hasUnassignedUniversalArtOf(this.practice?.qiArts)
  },

  // ---------- 非心法效果（P56-c，`plugins/artEffects.js` 是唯一真源） ----------
  /**
   * 法术 → 攻击 / 身法 → 速度 / 炼体 → 气血 + 防御，**已套软上限**。
   * `combatPanel` 直接乘这个；`equip` 通道（器诀）不在这里，见 `vesselArtBonusMap`。
   */
  nonArtEffects() {
    return nonArtEffectsOf(this.practice)
  },
  /** 同上但**未套软上限** —— UI 判断「是否已进收益递减区」用 */
  nonArtRawEffects() {
    return nonArtRawEffectsOf(this.practice)
  },
  /** 已修非心法逐本效果清单（修炼页列表用） */
  nonArtEffectParts() {
    return nonArtEffectPartsOf(this.practice)
  },
  /** 器诀 → 装备百分比，按器型分摊；`'*'` = 通吃所有灵器（`equipType` 缺失） */
  vesselArtBonusMap() {
    return vesselArtBonusMapOf(this.practice)
  },

  // ---------- 契合度 ----------
  /**
   * 三维**连乘** + 综合。**只有一套口径** —— 门槛与修炼速度同源
   * （GateFit = SpeedFit，2026-10-31 P56-a 合并，见 harmony.js 顶部）。
   */
  harmony() {
    return calcHarmony(this.practice)
  },
  /** 综合契合度 —— 突破判定、修炼速度、UI 的「差多少」都读它 */
  overallHarmony() {
    return this.harmony.total
  },
  /** 速度公式里的契合度项：0% → 0.98，100% → 1.30 */
  fitFactor() {
    return fitFactorOf(this.overallHarmony)
  },
  /** 三维明细（连乘，没有权重），供 UI 展示「功法 × 同参 × 灵地」 */
  dimensionBreakdown() {
    const h = this.harmony
    return [
      { key: 'fateItem', name: '同参契合', value: h.fateItem },
      { key: 'spiritLand', name: '灵地契合', value: h.spiritLand },
      { key: 'qiArt', name: '功法契合', value: h.qiArt }
    ]
  },

  // ---------- 速度 ----------
  /** 本命数量系数：本命越多修炼越慢（桂冈双本命双灵根 = 0.8×） */
  fateSpeedCoef() {
    return fateSpeedCoef(this.practice)
  },
  /** 当前灵地的基础产出（由灵地品阶决定，不进契合度） */
  spiritLandOutput() {
    return spiritLandOutputOf(this.practice)
  },
  /** 行功带宽占位：五种散功 + 边际衰减 + 上限尚未实现，恒 1.0 */
  actionBandwidth() {
    return TUNING.bandwidth
  },
  /**
   * 子嗣修炼加成 —— 模块二接入完成，由有灵根子嗣现算（按大境界软上限，§9.1）。
   * 真源在 innerCourt 模块的 `offspringCultivationBonus`，这里只做跨模块转发，
   * 好让下面的 spiritPerGameHour 继续只认这一个名字。
   */
  childrenCultivationBonus() {
    return this.offspringCultivationBonus
  },
  /**
   * 桂冈抢来的词条 ·「修行加速」通道（`u_cultivation`，M4 第 1 批，2026-12-24）。
   * 已按桂冈大境界套过软上限（真源 `innerCourt.gangTraitBonusOf`），无词条时为 0。
   * 与子嗣加成分属两个乘区：`× (1 + 子嗣) × (1 + 词条)`（《二级词条池》修行加速落点）。
   */
  gangCultivationTraitBonus() {
    return Number(this.gangTraitBonusOf?.('u_cultivation')) || 0
  },
  /**
   * **灵力 / 游戏小时** —— 唯一真源。UI 显示与实得都走它，物理上不可能分叉。
   *
   * ⚠ 单位是**游戏小时**，不是现实秒（2026-10-16 改，原名 spiritPerSecond）。
   *   灵力若按现实秒结算，时钟一放慢，一个游戏天的 tick 数变多、每游戏天的灵力就白送 ——
   *   详见 `core.gainSpirit`。门控练功后的补偿系数见 `harmony.js` 的 `TUNING.speed`。
   *
   * 散功重修的补偿倍率已折进来（沿用现有实现），所以这就是玩家实际拿到的速率。
   */
  spiritPerGameHour() {
    return (
      spiritPerSecondOf({
        landOutput: this.spiritLandOutput,
        fitFactor: this.fitFactor,
        spiritRate: this.spiritRate,
        fateCoef: this.fateSpeedCoef,
        bandwidth: this.actionBandwidth,
        childrenBonus: this.childrenCultivationBonus,
        gangBonus: this.gangCultivationTraitBonus
      }) * this.rebirthSpiritMultiplier
    )
  },

  // ---------- 突破门槛 ----------
  /** 突破到下一级所需综合契合度（普通小境界为 0） */
  nextGateRequirement() {
    return getBreakthroughRequirement(this.level + 1)
  },
  /** 突破到下一级所需的灵地品阶（无要求为 null） */
  nextLandRequirement() {
    return getLandTierRequirement(this.level + 1)
  },
  /** 当前灵地是否满足下一级的品阶要求 —— 灵地是硬条件 */
  isLandTierSufficient() {
    return isTierAtLeast(this.currentSpiritLand?.tier, this.nextLandRequirement)
  },
  /** 还差多少综合契合度才够下一道门槛 */
  nextGateGap() {
    return Math.max(0, this.nextGateRequirement - this.overallHarmony)
  },
  /**
   * 是否被门槛拦住（契合度不足 **或** 灵地品阶不够）。
   * 刻意做成 getter 而非 state：状态一切换就自动翻转，
   * 不会因为「切了功法却忘了清除标记」而留下脏状态，也不进存档。
   */
  isBreakthroughBlocked() {
    if (!this.isLandTierSufficient) return true
    return this.nextGateRequirement > 0 && this.overallHarmony < this.nextGateRequirement
  },
  /**
   * 提升空间最大的一维（用于 UI 提示「该练什么」）。
   *
   * 连乘下不存在「别的维度补上来」—— 最小的那一维就是瓶颈。
   * `potential` 用**相对增幅**表示：把一维从 v 抬到 1，综合会乘 1/v，
   * 即最多 +（1/v − 1）。v 越小，收益越大。
   */
  bestImprovement() {
    // ⚠ `dimensionBreakdown` 是 **getter（computed 属性）**，不是方法 ——
    //   写成 `this.dimensionBreakdown()` 会去调用那个**数组**，抛
    //   `this.dimensionBreakdown is not a function`。
    //   而这一行只在**被门槛拦住时**才求值（Cultivation.vue 的 `v-if="blockedByGate"`），
    //   所以它一直没被发现：练气一层→二层是普通小境界、没有门槛，
    //   **第一次触发是「练气二层圆满冲击练气三层」** —— 那一刻修炼页整页白屏
    //   （渲染函数抛错 → 路由视图挂不上、菜单高亮也停在原处）。
    return this.dimensionBreakdown
      .map(d => ({ ...d, potential: d.value > 0 ? 1 / d.value - 1 : Infinity }))
      .sort((a, b) => b.potential - a.potential)[0] || null
  },

  // ---------- 炼体加成（派生值，不写 state） ----------
  /**
   * 炼体加成 = **本体生命/防御的百分比 × 外功进度**（2026-11-25 百分比化）。
   *
   * 旧口径是绝对值 `20 × L' × (1 + L'/18)`：P25（2026-11-16）把本体 ×10、大境界基数
   * 改成 1/4/16 之后，它只剩金丹本体生命的 2.25% —— 外功全段 84 小时打不过内功 6 小时，
   * 用户反馈「完全不成正比」。现在练气段几乎不变（十层 +310/+30 vs 旧 +311/+31），
   * 筑基/金丹随本体自动放大：锻骨十层 +1,600/+120、洗髓十层 **+6,400/+480**。
   *
   * **本体按外功自己的层号算**（2026-11-26 #14 候选②）：散功重修把内功归 1 时加成不变
   * （内功一层 + 洗髓十层仍是 +6,400/+480）。外功领先内功时加成可超内功本体的 40%
   * （散功后 6,400 / 1,000 = 640%），**这是拍板过的预期行为，不加软 cap**。
   *
   * 真源 `stats.bodyBonusOf`，数值在 `harmony.TUNING.body`。外功不进门槛/契合度，
   * 所以这次改动**不触发宪法第二章重算**。
   */
  bodyBonus() {
    return bodyBonusOf({
      bodyLevel: this.bodyLevel,
      innate: this.innateAttributes
    })
  },
  /**
   * 生命/防御的**全量真值** = 本体 × 境界乘区 + 装备 + 灵宠 + 炼体。
   * UI 与战斗都应读这两个（2026-10-23 P36 第 2 步：改用 `combatPanel`，别再手拼）。
   */
  totalHealth() {
    return this.combatPanel.health
  },
  totalDefense() {
    return this.combatPanel.defense
  },

  // ---------- 散功重修补偿（派生值，不写 state） ----------
  rebirthCultivationMultiplier() {
    return 1 + this.practice.scatterCount
  },
  rebirthSpiritMultiplier() {
    return 1 + 0.1 * this.practice.scatterCount
  }
}

export const actions = {
  /** 切换主修功法（无代价：换功法本身就是靠散功重修来体现的） */
  switchQiArt(id) {
    const arts = this.practice.qiArts
    if (!QI_ART_MAP[id] || !arts.known[id]) {
      return { success: false, message: '尚未习得该功法' }
    }
    if (arts.active === id) return { success: false, message: '已在修习该功法' }
    arts.active = id
    // 2026-12-01 #20 ④：手动把主修切到备选那本 ⇒ 备选自动清空（同一本不能占两个位）
    if (arts.backup === id) arts.backup = null
    this.saveData()
    return { success: true, message: `改修《${QI_ART_MAP[id].name}》` }
  },

  /**
   * 设置 / 清除**备选功法**（2026-12-01 #20 ④，上限 1 本）。
   *
   * 主修练满后，溢出的熟练度自动转给备选并接替主修（`practicePace`）。
   * **不限心法**：法术 / 身法 / 器诀 / 炼体的等级直接给战斗属性，满级后继续练也是白练。
   * 允许选已满级的书（没有剩余容量 ⇒ 溢出会直接丢弃），不做硬拦 —— UI 自己提示。
   * 传 `null` 清除；不能选当前主修。
   */
  setQiArtBackup(id = null) {
    const arts = this.practice.qiArts
    if (id === null || id === '') {
      if (!arts.backup) return { success: false, message: '尚未设置备选功法' }
      const name = QI_ART_MAP[arts.backup]?.name || '该功法'
      arts.backup = null
      this.saveData()
      return { success: true, message: `已取消备选《${name}》` }
    }
    const art = QI_ART_MAP[id]
    if (!art || !arts.known[id]) return { success: false, message: '尚未习得该功法' }
    if (arts.active === id) return { success: false, message: '主修不能同时当备选' }
    if (arts.backup === id) return { success: false, message: '已是备选功法' }
    arts.backup = id
    this.saveData()
    return { success: true, message: `已设《${art.name}》为备选` }
  },

  /**
   * 习得一本功法（探索「无字石碑 / 传承印记」掉落用）。
   *
   * `known[id]` 必须是 `{ practiceSeconds: 0 }` —— 与 `buildInitialPractice` 同结构，
   * `switchQiArt` 读的就是这个对象。**不自动切换主修**。
   * 默认自己落盘；探索批量落账时传 `{ save: false }`。
   */
  learnQiArt(id, { save = true } = {}) {
    if (!QI_ART_MAP[id]) return { success: false, reason: '功法不存在' }
    const arts = this.practice.qiArts
    if (arts.known[id]) return { success: false, alreadyKnown: true }
    arts.known[id] = { practiceSeconds: 0 }
    // B14-c #7：桂冈学会新功法 → 传功阁给「已筑基、还没学」的子嗣再抽一次
    // （池子变大才有意义，《模块四》§13.6 #4）。没建传功阁时内部直接返回。
    this.grantLibraryArtsOnNewArt()
    if (save) this.saveData()
    return { success: true, artId: id }
  },

  /**
   * 获得一张功法残页（2026-10-21；2026-10-31 起**只有心法有残页**）。
   *
   * 集齐 `ART_FRAGMENT_NEEDED[tier]` 张（10 / 15 / 20 / 25）自动解锁整本。
   * 非心法（法术 / 器诀 / 身法 / 炼体）**不掉残页、只整本**（《功法系统》§7.1），
   * 调用方拿错就这里挡掉，别在掉落池里再各写一遍。
   * 与百艺残页同构；已习得的功法不再掉残页（开箱时会被过滤）。
   * 默认自己落盘；开箱批量落账时传 `{ save: false }`。
   */
  gainArtFragment(id, { save = true } = {}) {
    const art = QI_ART_MAP[id]
    if (!art) return { success: false, reason: '功法不存在' }
    if (art.category !== '心法') return { success: false, reason: '非心法没有残页' }
    const arts = this.practice.qiArts
    if (arts.known[id]) return { success: false, alreadyKnown: true }
    if (!this.practice.artFragments || typeof this.practice.artFragments !== 'object') {
      this.practice.artFragments = {}
    }
    const need = ART_FRAGMENT_NEEDED[artTierOf(art)] || ART_FRAGMENT_NEEDED[1]
    const count = (Number(this.practice.artFragments[id]) || 0) + 1
    if (count >= need) {
      delete this.practice.artFragments[id]
      arts.known[id] = { practiceSeconds: 0 }
      // B14-c #7：残页集齐解锁也算「学会新功法」，同 learnQiArt
      this.grantLibraryArtsOnNewArt()
      if (save) this.saveData()
      return { success: true, artId: id, unlocked: true }
    }
    this.practice.artFragments[id] = count
    if (save) this.saveData()
    return { success: true, artId: id, count, need }
  },

  /**
   * 切换主同参。
   *
   * 同参**不能升级，只能更换**，且没有「祭炼」机制 —— 契合度完全由
   * 「接近度 × 品阶系数」决定，所以切换没有任何代价，是纯粹的策略选择。
   */
  switchFateItem(id) {
    const items = this.practice.fateItems
    const view = fateItemViewOf(id)
    if (!view) return { success: false, message: '该物品不存在' }
    // 开局五件永远可选（不要求真的躺在背包里）；其余物品必须已拥有。
    const isOpening = !!FATE_ITEM_MAP[id]
    if (!isOpening && !this.ownedFateItemIds.includes(id)) {
      return { success: false, message: '尚未拥有该物品' }
    }
    if (items.active === id) return { success: false, message: '已以此物为同参' }
    items.active = id
    this.saveData()
    return { success: true, message: `改以「${view.name}」为同参` }
  },

  /** 迁往灵地（只能去已解锁的） */
  switchSpiritLand(id) {
    const land = this.practice.spiritLand
    if (!SPIRIT_LAND_MAP[id]) return { success: false, message: '灵地不存在' }
    if (!land.unlocked.includes(id)) return { success: false, message: '尚未获得该灵地' }
    if (land.current === id) return { success: false, message: '已在该灵地修行' }
    land.current = id
    this.saveData()
    return { success: true, message: `迁往「${SPIRIT_LAND_MAP[id].name}」` }
  },

  /**
   * 累积**功法**熟练度（同参已无「祭炼」，不再累积）。
   * 存**原始秒数**而非层数 —— 调 TUNING 立即生效，不需要迁移存档。
   * 时长决定功法层数（100 × 1.5^(层−1)）与心法等级加成（每级 +0.25%，进契合度）；
   * 「已练过」还是它进入已修心法池的唯一判据（`harmony.qiArtPoolOf`）。
   *
   * 2026-12-01 #20 ④：不再无条件灌给主修 —— 走 `practicePace.routePracticeSecondsOf`，
   * 主修满级后溢出自动转备选，都满 / 没备选直接丢弃。
   *
   * `bulk: true` 仅供离线块内批量（P62）：跳过「单 tick 最多 86,400 游戏秒」的钳制，
   * 否则块内 k 天会被截成 1 天。在线 tick 保持钳制不变。
   *
   * 注意：本 action **不自己 saveData**，由每秒 tick 末尾统一落盘，
   * 避免每秒写两次 IndexedDB。
   */
  accumulatePractice(seconds = 1, { bulk = false } = {}) {
    const raw = Math.max(Number(seconds) || 0, 0)
    const delta = bulk ? raw : Math.min(raw, TUNING.maxSecondsPerTick)
    if (delta <= 0) return
    // P60：功法类传承词条 —— 功法时长获取 ×(1 + Σ art.mind)。
    // 心法直接受益（等级加成进门槛）；非心法的效果消费点随 P56-c 接。
    const bonus = Math.max(Number(this.legacyArtBonusOf?.mind) || 0, 0)
    // M4 第 3 批（2026-12-24）：桂冈词条「功法五类熟练度」按所练功法的类别乘 `(1 + u_art_<kind>)`
    // （五类各走各的通道、各自按桂冈大境界 cap）；无词条时 rate 恒 1，与旧版逐位一致。
    const rateOf = art => {
      const channel = ART_CATEGORY_CHANNEL_MAP[art?.category]
      return 1 + (channel ? Number(this.gangTraitBonusOf?.(channel)) || 0 : 0)
    }
    routePracticeSecondsOf(this.practice.qiArts, delta * (1 + bonus), rateOf)
  },

  /**
   * 散功重修（最小可行版）：
   * 清空灵力与内功修为，契合度保留 50%，换取永久加成。
   * **外功不动** —— 内外两线独立进度是既定决策；`bodyBonus` 也按外功自己的层号取本体
   * （2026-11-26 #14 候选②），所以内功归 1 **不会**让炼体加成倒退。
   */
  scatterCultivation() {
    if (this.level <= 3) {
      return { success: false, message: '境界过低，散功重修毫无意义' }
    }
    this.practice.scatterCount += 1

    this.spirit = 0
    // 内功归零
    this.level = 1
    this.realm = INITIAL_REALM_NAME
    this.cultivation = 0
    this.maxCultivation = getRealmName(1).maxCultivation

    // 契合度保留 50%（等级与收集不清）
    for (const entry of Object.values(this.practice.qiArts.known)) entry.practiceSeconds *= 0.5

    this.saveData()
    return {
      success: true,
      message: `散功重修完成（第 ${this.practice.scatterCount} 次）—— 重修时将快 ${this.rebirthCultivationMultiplier} 倍`
    }
  }
}
