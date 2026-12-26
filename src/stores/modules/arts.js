// 模块七 · 百艺的 store 侧
//
// v2（B11-a1，2026-11-07）：配方 = 真实扣料 + 按轮推进进度条 + 完成后出成品。
// 纯函数（配方 / 额度 / 扣料 / 产物形状）全在 `plugins/arts.js`，这里只做状态与落盘。
//
// ⚠ **功法/配方绝不能 push 进 this.items**：`batchSellEquipments` 会把任何
//   带 truthy `type` 且不是 pill/pet 的条目当成装备卖掉（1 强化石）。
// ⚠ 不要再定义名为 `focus` 的 getter —— `stores/modules/dayLoop.js` 已经有同名 getter，
//   DEV 下会报重名，且后声明的会静默覆盖先声明的。

import {
  ARTS,
  ART_LABELS,
  TUNING as ARTS_TUNING,
  STARTER_ARTS,
  STARTER_MANUALS,
  STARTER_RECIPE_IDS,
  RECIPES,
  recipesOfArt,
  recipeById,
  proficiencyOf,
  proficiencyIndexOf,
  recipeGateIndexOf,
  proficiencyViewOf,
  proficiencyCoefOf,
  rollQualityOf,
  fragmentsNeededOf,
  recipeAvailableAtOf,
  recipeRealmLabelOf,
  recipeFragmentNameOf,
  pickFragmentRecipeOf,
  entryManualOf,
  advanceProgress,
  planMaterialsOf,
  lockedBaseIdsOf,
  requiredSecondsOf,
  buildRecipeOutput,
  // B17-b W2：金丹周批结纯函数（每艺每周一次事务）
  settleArtWeek as settleArtWeekPure,
  // P62 阶段 D1：离线材料账本（在线不激活，行为不变）
  takeOfflineMaterialUnits,
  offlineMaterialBagActive
} from '../../plugins/arts.js'
import { emitArtUnlock } from '../../plugins/artUnlockNotice.js'
// 道法万物（反哺，2026-11-20）：基准打坐速率 = 本段第一块灵地 × Fit(1.0) × 门控补偿
import { fitFactorOf, spiritPerSecondOf } from '../../plugins/harmony.js'
import { landOutputOf } from '../../plugins/tiers.js'
import { AUTO_ART_LINES } from '../../plugins/estate.js'
import { takeUnits } from '../../plugins/stacks.js'
// 巡视时长的默认值只有一份（`plugins/dayLoop.js` 的 TUNING），这里不抄数字
import { TUNING as DAY_TUNING } from '../../plugins/dayLoop.js'
// B17-b W2b：周批结反哺的周封顶（21h）与周键 —— 与周引擎同一把尺子，不另写数字
import { FEEDBACK_WEEKLY_CAP_HOURS, weekIndexOf } from '../../plugins/weekLoop.js'
// 词条 v2 · M4 第 4/7 批：四艺反哺 / 熟练经验 / 成色上移 / 心得残页通道（桂冈抢夺侧）
import {
  ART_FEEDBACK_CHANNEL_MAP,
  ART_EXPERIENCE_CHANNEL_MAP,
  ART_QUALITY_CHANNEL_MAP,
  ART_FRAGMENT_CHANNEL
} from '../../plugins/traitSystemData.js'

export const state = () => ({
  arts: {
    /**
     * 当前存档的百艺数据版本。
     * 0/缺失 = v1（凭空产出），2 = B11-a1 扣料式，3 = B11-a2 三艺 + 残页解锁。
     * ⚠ 默认值**必须是 0** —— `deepMerge` 会用默认值补老档缺的字段，
     *   写成 3 就等于「老档已经是新格式」，迁移永远不会跑（同 realmScaleVersion 的坑）。
     */
    artsVersion: 0,
    manuals: STARTER_MANUALS.map(m => ({ ...m })),
    /** 已解锁的艺（`forge` 开局即送；另三艺靠**入门心得**解锁，#4 批次 2） */
    unlockedArts: [...STARTER_ARTS],
    /** 学到的配方（可做，但没做过） */
    knownRecipes: [...STARTER_RECIPE_IDS],
    /** **亲手做过一次**的配方（B11-b 乡间自动的准入条件） */
    craftedRecipes: [],
    /**
     * 已勾选的百艺。
     * **默认不勾**（2026-10-30 B2 翻案；《模块七》§11.8 沿用）—— 百艺是玩家主动开的产线。
     */
    selected: [],
    /**
     * 精力的**跨 resetDayLoop 存档**。
     * 真正的实时值在 `dayLoop.focus`；这个字段只在读档/重置前后做搬运，
     * 否则每次刷新精力都会回到 100（见 stores/modules/dayLoop.js 的 resetDayLoop）。
     */
    focus: 100,
    /**
     * 「炼体」勾选的**跨 resetDayLoop 存档**（2026-10-21 用户反馈：勾上刷新就丢）。
     */
    bodyEnabled: false,
    /** 巡视时长（1~5 小时）的**跨 resetDayLoop 存档**（P51 #9，2026-10-26） */
    patrolHours: DAY_TUNING.patrol.defaultHours,
    /** 每艺的累计产出件数 */
    crafted: { forge: 0 },
    /**
     * 每艺按**产物阶**的累计件数：`{ alchemy: { 2: 12, 3: 4 } }`。
     * 成就「炼制 N 颗三阶丹药」用它 —— 产出阶 = 配方阶 + 1，成色已固定为「中」。
     */
    craftedByTier: {},
    /**
     * 进度条：`recipeId → 已累积的有效秒数`。
     * 换配方**不清零**（《模块七》§三：支持跨多天、随时中断）。
     */
    progress: {},
    /**
     * 熟练度**经验**：`art → 累计经验`（乡间自动不涨，B11-b）。
     *
     * 2026-11-20 起存的是**按配方阶加权后的经验**（1 阶 +1 / 2 阶 +3 / 3 阶 +9），
     * 不再是完成次数。老档由 `migrateArtsV4` 按旧档位映射，见《模块七》§四。
     */
    skill: {},
    /**
     * 道法万物的**当日已用额度**（反哺，2026-11-20）：`{ day, hours }`。
     * 每日 3 游戏小时等效、四艺合计；跨日自动重置（读 `gameDay`）。
     * 只是记账，丢了大不了多给一天的量，不进迁移。
     */
    feedback: null,
    /** 每艺当前在排班的配方：`art → recipeId` */
    activeRecipe: {},
    /** 配方残页：`recipeId → 已收集张数`（二阶起才用，B11-a2 拼图入口） */
    recipeFragments: {},
    /**
     * **在研配方**（#4 批次 2，2026-11-30）：`art → recipeId`，每艺最多 1 条。
     * 残页掉落 50% 落在它；没标时按该艺当前段未完成配方随机。
     * ⚠ 别复用 `activeRecipe` —— 那个同时驱动排产 / 乡间，且只收「已学 + 本段可做」。
     * ⚠ 也别叫 `focus`：上面那个 `focus: 100` 是**精力**的跨 resetDayLoop 存档，
     *   2026-11-30 ~ 12-08 撞过一次键名，把精力覆盖成对象 ⇒ 新档显示 `NaN / 100`。
     */
    focusRecipe: {},
    /** 在研硬保底：`art → 连续没落中在研的次数`（10 ⇒ 第 11 次必出） */
    focusPity: {},
    /** 制作心得进度：`art → 距上一张残页的完成批数`（20 批 = 1 张） */
    craftInsight: {},
    /**
     * #38 A 口径：最近一次「缺料自动停止排班」的记录 `[{ art, recipeName, shortageText }]`。
     * 只给页内提示用，玩家换配方 / 补料后重新勾选即清；不参与任何产出计算。
     */
    shortageStops: []
  }
})

export const getters = {
  /** 已勾选的百艺（给 Day.vue 与 dayLoop 建队列入参） */
  selectedArts() {
    return this.arts?.selected || []
  },
  /** 已学的配方（UI 展示用） */
  knownRecipes() {
    return (this.arts?.knownRecipes || []).map(id => recipeById(id)).filter(Boolean)
  },
  /** 炼器累计产出 */
  forgedCount() {
    return this.arts?.crafted?.forge || 0
  },

  /**
   * **配方锁**：当前排班配方会用到的材料品种（baseId 数组）。
   * 药浴 / 回收 / 三换二都要把它并进 `lockedSpecies`，否则排好的料会被吃掉。
   */
  recipeLockedSpecies() {
    const out = new Set()
    for (const art of this.arts?.selected || []) {
      const recipe = this.activeRecipeOf(art)
      if (!recipe) continue
      for (const baseId of lockedBaseIdsOf(recipe, this.items || [])) out.add(baseId)
    }
    // 乡间自动百艺（B11-b）：**料吃背包**的建筑（符坊 / 阵堂）也在消耗同一份料，
    // 不锁的话药浴 / 回收 / 三换二会把乡间排好的叶 / 藤 / 骨材 / 灵土吃掉。
    // 丹炉 / 工坊吃封地仓，与背包无关，不在这里锁。
    for (const line of AUTO_ART_LINES) {
      if (line.source !== 'bag') continue
      const recipe = this.activeRecipeOf(line.art)
      if (!recipe) continue
      for (const baseId of lockedBaseIdsOf(recipe, this.items || [])) out.add(baseId)
    }
    return [...out]
  }
}

export const actions = {
  /**
   * 某艺当前排班的配方（没设过就取该艺第一条已学配方）。
   *
   * ⚠ **故意做成 action 而不是 getter**：getter 不能带参数，
   *   写成「返回函数」的 getter 再当方法调，拿到的是函数本身而不是配方
   *   —— B11-a1 第一次落地就踩过，产物变成一条空名字的凡俗杂物。
   */
  activeRecipeOf(art) {
    const known = new Set(this.arts?.knownRecipes || [])
    const realmTier = this.realmTier || 'qi'
    // 已学 **且** 当前境界段能做（tier 2 的配方筑基前是灰的，B11-a2）
    const usable = recipe => !!recipe && known.has(recipe.id) && recipeAvailableAtOf(recipe, realmTier)
    const picked = recipeById(this.arts?.activeRecipe?.[art])
    if (picked && picked.art === art && usable(picked)) return picked
    const pool = recipesOfArt(art).filter(usable)
    // 没设过就默认落在**灵器配方**上（凡俗是 v1 留下的低价值三件）
    return pool.find(r => r.output?.kind === '灵器') || pool[0] || null
  },

  /** 某艺解锁了没有（炼器开局即送；其余靠残页） */
  artUnlockedOf(art) {
    return (this.arts?.unlockedArts || STARTER_ARTS).includes(art)
  },

  /**
   * 解锁一个艺（B11-a2）。
   *
   * 触发点只有一处：`learnEntryManual` 拿到该艺的**入门心得**（#4 批次 2，2026-11-30）。
   * 解锁时把该艺**一阶配方**全部塞进 `knownRecipes` —— 低阶配方免残页（§11.5），
   * 玩家「做一次」只是为了手感，不是为了授权。炼阵没有一阶配方，所以什么也不加。
   */
  unlockArt(art, { notify = true, save = true } = {}) {
    if (!ARTS.includes(art)) return false
    if (!this.arts) this.arts = {}
    if (!Array.isArray(this.arts.unlockedArts)) this.arts.unlockedArts = [...STARTER_ARTS]
    if (this.arts.unlockedArts.includes(art)) return false

    this.arts.unlockedArts.push(art)
    if (!Array.isArray(this.arts.knownRecipes)) this.arts.knownRecipes = []
    for (const recipe of RECIPES) {
      if (recipe.art !== art || Number(recipe.tier) !== 1) continue
      if (!this.arts.knownRecipes.includes(recipe.id)) this.arts.knownRecipes.push(recipe.id)
    }
    // 第 3 档「模块解锁」弹窗（《模块解锁方针》§四）；离线重放期间由组件侧自行排队，不暂停时钟
    if (notify) emitArtUnlock({ art, name: ART_LABELS[art] || art })
    if (save) this.saveData()
    return true
  },

  /**
   * **拿到入门心得 → 解锁该艺**（#4 批次 2，2026-11-30 A2 拍板）。
   *
   * 入门心得**直接解锁、不入包**：写 `arts.manuals`（展示字段）+ 置 `unlockedArts`。
   * 两个入口：
   *   · 探索累计（该图累计结算 30 个事件槽，`source:'exploration_threshold'`）；
   *     老档不追溯补发；
   *   · 飞鹰阁兜底（`buyEntryManual`，每周限 1 本）。
   *
   * @returns {{ ok:boolean, reason?:string, manual?:object }}
   */
  learnEntryManual(art, { source = 'explore', notify = true, save = true } = {}) {
    const manual = entryManualOf(art)
    if (!manual) return { ok: false, reason: 'unknown_art' }
    if (this.artUnlockedOf(art)) return { ok: false, reason: 'already_unlocked' }
    if (!this.arts) this.arts = {}
    if (!Array.isArray(this.arts.manuals)) this.arts.manuals = [...STARTER_MANUALS]
    if (!this.arts.manuals.some(entry => entry.id === manual.id)) {
      this.arts.manuals.push({ ...manual, tier: '入门' })
    }
    this.unlockArt(art, { notify, save: false })
    if (save) this.saveData()
    return { ok: true, manual, source }
  },

  /**
   * 获得一张百艺残页（B11-a2 / #4 批次 2）。
   *
   * 规则：
   *   ① **艺没解锁就不收它的残页**（解锁只走入门心得，`learnEntryManual`）；
   *   ② 集齐 **二阶 5 / 三阶 8** 张自动学会该配方（`TUNING.fragmentsByTier`）。
   * 一阶配方不吃残页（`fragmentsNeededOf = 0`），已学会的也不再收。
   *
   * @returns {{ success:boolean, learned:boolean, artUnlocked:boolean, recipe:object|null, reason?:string }}
   */
  gainRecipeFragment(recipeId, { save = true } = {}) {
    const recipe = recipeById(recipeId)
    if (!recipe) return { success: false, learned: false, artUnlocked: false, recipe: null }
    const need = fragmentsNeededOf(recipe)
    if (need <= 0) return { success: false, learned: false, artUnlocked: false, recipe }
    if (!this.arts) this.arts = {}
    if (!Array.isArray(this.arts.knownRecipes)) this.arts.knownRecipes = []
    if (this.arts.knownRecipes.includes(recipe.id)) {
      return { success: false, learned: false, artUnlocked: false, recipe }
    }
    // 门口检查：残页池已按已解锁艺过滤，这里再兜一次脏档 / 旧事件
    if (!this.artUnlockedOf(recipe.art)) {
      return { success: false, learned: false, artUnlocked: false, recipe, reason: 'locked' }
    }
    if (!this.arts.recipeFragments || typeof this.arts.recipeFragments !== 'object') {
      this.arts.recipeFragments = {}
    }

    const have = Number(this.arts.recipeFragments[recipe.id]) || 0
    this.arts.recipeFragments[recipe.id] = have + 1
    let learned = false
    if (have + 1 >= need) {
      this.arts.knownRecipes.push(recipe.id)
      learned = true
    }
    if (save) this.saveData()
    return { success: true, learned, artUnlocked: false, recipe }
  },

  /**
   * 随机一条「该掉残页的配方」id（探索 / 秘境 / 制作心得用）。
   *
   * 路由（#4 批次 2）：按 `source` + 玩家境界段 + 宝匣阶过滤候选池，
   * 再套在研 50% / 10 次保底，**顺手记保底计数**（`focusPity`）。
   * 池空（该段已全学 / 艺没解锁）返回 null，调用方把这条奖励丢掉。
   */
  pickRecipeFragmentId({
    source = 'exploration',
    realmTier = null,
    chestTier = 0,
    art = ''
  } = {}) {
    const result = pickFragmentRecipeOf({
      knownRecipes: this.arts?.knownRecipes || [],
      source,
      realmTier: realmTier || this.realmTier || 'qi',
      chestTier,
      art,
      unlockedArts: this.arts?.unlockedArts || STARTER_ARTS,
      focusByArt: this.arts?.focusRecipe || {},
      pityByArt: this.arts?.focusPity || {}
    })
    if (!result) return null
    if (result.hasFocus) {
      if (!this.arts.focusPity || typeof this.arts.focusPity !== 'object') this.arts.focusPity = {}
      this.arts.focusPity[result.art] = result.focusHit
        ? 0
        : (Number(this.arts.focusPity[result.art]) || 0) + 1
    }
    return result.recipe.id
  },

  /**
   * 制作心得**按批批量结算**（B17-b W2，2026-12-23）：一次加 `count` 批，
   * 每跨过 `craftInsightEvery`（20）批补 1 张该艺残页（与逐批 `noteCraftCompletion` 同口径）。
   * @returns {string[]} 本次触发的残页配方 id（无触发 = 空数组）
   */
  noteCraftCompletions(art, count = 1) {
    if (!ARTS.includes(art)) return []
    const n = Math.max(Math.floor(Number(count) || 0), 0)
    if (!n) return []
    const every = Math.max(1, Number(ARTS_TUNING.craftInsightEvery) || 20)
    if (!this.arts.craftInsight || typeof this.arts.craftInsight !== 'object') {
      this.arts.craftInsight = {}
    }
    // 词条 v2 `u_art_fragment`：每完成批的贡献由 1 提为 (1 + bonus)，无偏累加、不掷 rng
    const fragmentBonus = Math.max(Number(this.artFragmentBonus()) || 0, 0)
    const total = (Number(this.arts.craftInsight[art]) || 0) + n * (1 + fragmentBonus)
    const hits = Math.floor(total / every)
    this.arts.craftInsight[art] = total % every
    if (!hits) return []
    const ids = []
    for (let i = 0; i < hits; i += 1) {
      const recipeId = this.pickRecipeFragmentId({ source: 'insight', art })
      if (recipeId) {
        this.gainRecipeFragment(recipeId, { save: false })
        ids.push(recipeId)
      }
    }
    return ids
  },

  /**
   * **制作心得**（#4 批次 2，§6.3）：桂冈亲手完成一批 → 进度 +1；
   * 每 `craftInsightEvery`（20）批 → 该艺 1 张残页。
   *
   * 只在 `advanceArtRound` / `advanceArtDays` 的**完成**分支调用 ——
   * 缺料空转、乡间自动都不算（乡间走的是 `buildAutoRecipeOutput`，不经过这里）。
   */
  noteCraftCompletion(art) {
    if (!ARTS.includes(art)) return null
    const ids = this.noteCraftCompletions(art, 1)
    return ids.length ? ids[0] : null
  },

  /** 在研配方（没标 / 已学会 / 艺没解锁 → null） */
  focusRecipeOf(art) {
    const id = this.arts?.focusRecipe?.[art]
    if (!id) return null
    const recipe = recipeById(id)
    if (!recipe || recipe.art !== art) return null
    if ((this.arts?.knownRecipes || []).includes(id)) return null
    return recipe
  },

  /**
   * 设置 / 清除在研配方（每艺 1 条）。
   * 只接受**该艺、未学会**的配方；设新值时保底计数归零。
   */
  setArtFocus(art, recipeId = '') {
    if (!ARTS.includes(art)) return false
    if (!this.artUnlockedOf(art)) return false
    if (!this.arts.focusRecipe || typeof this.arts.focusRecipe !== 'object') {
      this.arts.focusRecipe = {}
    }
    if (!this.arts.focusPity || typeof this.arts.focusPity !== 'object') {
      this.arts.focusPity = {}
    }
    if (!recipeId) {
      delete this.arts.focusRecipe[art]
      this.arts.focusPity[art] = 0
      this.saveData()
      return true
    }
    const recipe = recipeById(recipeId)
    if (!recipe || recipe.art !== art) return false
    if ((this.arts.knownRecipes || []).includes(recipeId)) return false
    this.arts.focusRecipe[art] = recipeId
    this.arts.focusPity[art] = 0
    this.saveData()
    return true
  },

  /**
   * 某艺的**配方图鉴**（`views/Arts.vue` 用，顺序 = RECIPES 源顺序）。
   *
   * `state` 五态：`known` 可做 / `fragment` 残页未齐 / `realm` 境界未到 / `art` 艺未解锁 /
   * `skill` 熟练度未到（2026-11-28 改口：**二阶以下不设门**；三阶 = 大师）。
   * 一阶配方在艺解锁时就是 `known`，不会出现 `fragment`。
   */
  artRecipeViewOf(art) {
    const known = new Set(this.arts?.knownRecipes || [])
    const realmTier = this.realmTier || 'qi'
    const artUnlocked = this.artUnlockedOf(art)
    const exp = Number(this.arts?.skill?.[art]) || 0
    const gateIndex = recipeGateIndexOf(exp)
    return recipesOfArt(art).map(recipe => {
      const isKnown = known.has(recipe.id)
      const need = fragmentsNeededOf(recipe)
      const have = Number(this.arts?.recipeFragments?.[recipe.id]) || 0
      const realmOk = recipeAvailableAtOf(recipe, realmTier)
      let state = 'known'
      if (!artUnlocked) state = 'art'
      else if (!isKnown) state = realmOk || need > 0 ? 'fragment' : 'realm'
      else if (!realmOk) state = 'realm'
      else if (gateIndex < (Number(recipe.skill) || 0)) state = 'skill'
      const fragmentName = recipeFragmentNameOf(recipe)
      return {
        recipe,
        state,
        known: isKnown,
        realmOk,
        realmLabel: recipeRealmLabelOf(recipe),
        fragmentsNeed: need,
        fragmentsHave: have,
        fragmentName,
        // 图纸门槛的档位名（UI 文案「需 精通」），没有门槛时为空串
        skillNeed: Number(recipe.skill) || 0,
        skillLabel: Number(recipe.skill) ? ARTS_TUNING.proficiency[Number(recipe.skill)]?.name : '',
        // 已排班（选中）也标出来，图鉴里能看出当前在做什么
        active: this.arts?.activeRecipe?.[art] === recipe.id,
        /** 在研标记（#4 批次 2）：残页 50% 落在它 */
        focus: this.arts?.focusRecipe?.[art] === recipe.id,
        /** 在研保底计数（10 ⇒ 下一张必中） */
        focusPity: this.arts?.focusRecipe?.[art] === recipe.id ? Number(this.arts?.focusPity?.[art]) || 0 : 0
      }
    })
  },

  /**
   * 某艺熟练度用**哪个阶**查表（2026-11-20）。
   *
   * 口径 = **正在炼的配方的阶**（《模块七》§四「等级怎么查」）；没排班就取该艺
   * 已学配方里的最高阶。刚解锁高阶配方、切过去时显示回落一档 = 预期行为。
   */
  artProficiencyTierOf(art) {
    const current = this.activeRecipeOf(art)
    if (current) return Math.max(1, Number(current.tier) || 1)
    const known = new Set(this.arts?.knownRecipes || [])
    let max = 1
    for (const recipe of recipesOfArt(art)) {
      if (known.has(recipe.id)) max = Math.max(max, Number(recipe.tier) || 1)
    }
    return max
  },

  /** 某艺的熟练度视图（经验 / 下标 / 档位 / 下一档 / 本阶门槛） */
  proficiencyOf(art) {
    return proficiencyViewOf(Number(this.arts?.skill?.[art]) || 0, this.artProficiencyTierOf(art))
  },

  /**
   * 某条配方的进度视图（给 UI 与战报）。
   * @returns {{ progress:number, required:number, ratio:number, done:boolean }}
   */
  recipeProgressOf(recipe, art = recipe?.art) {
    if (!recipe) return { progress: 0, required: 1, ratio: 0, done: false }
    const exp = Number(this.arts?.skill?.[art]) || 0
    const progress = Number(this.arts?.progress?.[recipe.id]) || 0
    const required = requiredSecondsOf(recipe, exp)
    return {
      progress,
      required,
      ratio: required > 0 ? Math.min(1, progress / required) : 0,
      done: progress >= required - 1e-6
    }
  },

  /**
   * 老档迁移（B11-a1，2026-11-07）。幂等靠 `artsVersion`；>= 2 直接 no-op。
   *
   * 做三件事，别的一律不动：
   *   1. **补字段**（progress / skill / activeRecipe / craftedRecipes / recipeFragments）；
   *   2. **补学开局配方** —— 老档 `knownRecipes` 只有 v1 的凡俗三件；
   *   3. **默认不勾**（`《数据定案》§7.1` 翻案：炼器默认不勾）。
   *      ⚠ 这会关掉老档正在跑的炼器 —— 是**预期行为**，不是丢设置。
   */
  migrateArtsV2() {
    if (Number(this.arts?.artsVersion) >= 2) return false
    if (!this.arts) this.arts = {}
    const arts = this.arts
    arts.artsVersion = 2

    const known = new Set(Array.isArray(arts.knownRecipes) ? arts.knownRecipes : [])
    for (const id of STARTER_RECIPE_IDS) known.add(id)
    arts.knownRecipes = [...known]

    arts.selected = []
    if (!Array.isArray(arts.craftedRecipes)) arts.craftedRecipes = []
    if (!arts.progress || typeof arts.progress !== 'object') arts.progress = {}
    if (!arts.skill || typeof arts.skill !== 'object') arts.skill = {}
    if (!arts.activeRecipe || typeof arts.activeRecipe !== 'object') arts.activeRecipe = {}
    if (!arts.recipeFragments || typeof arts.recipeFragments !== 'object') arts.recipeFragments = {}
    return true
  },

  /**
   * B11-a2 迁移（2026-11-07）。幂等靠 `artsVersion`；>= 3 直接 no-op。
   *
   * 做四件事：
   *   1. 补 `unlockedArts`（老档只有炼器）；
   *   2. 补炼器一阶配方（与 v2 迁移同口径，防脏档）；
   *   3. **旧丹方残页 → 炼丹残页**，1:1 轮转进未学的二阶配方。
   *      旧 12 条丹方绑的是已绝产的灵草（探索早就不再掉），残页留着也是死资产；
   *      折算成新体系的残页，属于「不静默砍收益」；
   *   4. 清空 `pillFragments` / `pillRecipes`（旧炼丹页与旧丹方随本批删除）。
   */
  migrateArtsV3() {
    if (Number(this.arts?.artsVersion) >= 3) return false
    if (!this.arts) this.arts = {}
    const arts = this.arts
    arts.artsVersion = 3

    if (!Array.isArray(arts.unlockedArts)) arts.unlockedArts = [...STARTER_ARTS]
    if (!arts.unlockedArts.includes('forge')) arts.unlockedArts.push('forge')
    if (!Array.isArray(arts.knownRecipes)) arts.knownRecipes = []
    for (const recipe of RECIPES) {
      if (recipe.art !== 'forge' || Number(recipe.tier) !== 1) continue
      if (!arts.knownRecipes.includes(recipe.id)) arts.knownRecipes.push(recipe.id)
    }
    if (!arts.recipeFragments || typeof arts.recipeFragments !== 'object') arts.recipeFragments = {}

    // 旧丹方残页 → 炼丹残页（1:1，轮转填进未学的二阶配方；填满还有剩余就丢弃）
    const legacy =
      this.pillFragments && typeof this.pillFragments === 'object' ? this.pillFragments : {}
    let pool = 0
    for (const value of Object.values(legacy)) pool += Math.max(0, Math.floor(Number(value) || 0))
    if (pool > 0) {
      const targets = RECIPES.filter(
        recipe => recipe.art === 'alchemy' && fragmentsNeededOf(recipe) > 0
      )
      let cursor = 0
      while (pool > 0 && targets.length && cursor < targets.length * 20) {
        const recipe = targets[cursor % targets.length]
        const have = Number(arts.recipeFragments[recipe.id]) || 0
        if (have < fragmentsNeededOf(recipe)) {
          arts.recipeFragments[recipe.id] = have + 1
          pool -= 1
        }
        cursor += 1
      }
      this.pillFragments = {}
      this.pillRecipes = []
    }
    return true
  },

  /**
   * 熟练度五档迁移（P15.8，2026-11-20）。幂等靠 `artsVersion`；>= 4 直接 no-op。
   *
   * `arts.skill[art]` 从「完成次数」改成「**加权经验**」（1 阶 +1 / 2 阶 +3 / 3 阶 +9）。
   * 老档按《模块七》§四的映射：**旧档位 → 新档位同名的门槛 × 该阶系数，档位不降**。
   *
   *   · 系数按**最高已解锁配方的阶**定 —— v3 刚补完 `knownRecipes`，必须排在它后面；
   *   · 0 次的艺保持 0（旧表把 0 次算「熟练」，新表 0 = 新手，不白送经验）；
   *   · 幂等标记用 `artsVersion = 4`，与 v2/v3 同一把尺子。
   */
  migrateArtsV4() {
    if (Number(this.arts?.artsVersion) >= 4) return false
    if (!this.arts) this.arts = {}
    const arts = this.arts
    arts.artsVersion = 4
    if (!arts.skill || typeof arts.skill !== 'object') arts.skill = {}

    // 旧四档阈值（新表没有它们了，只在这里留一份迁移用）
    const OLD_THRESHOLDS = [0, 30, 100, 300]
    // 已解锁配方的最高阶 = 老档熟练度未来的主战场
    const known = new Set(arts.knownRecipes || [])
    let tier = 1
    for (const recipe of RECIPES) {
      if (!known.has(recipe.id)) continue
      tier = Math.max(tier, Number(recipe.tier) || 1)
    }
    const coef = proficiencyCoefOf(tier)

    for (const art of ARTS) {
      const done = Math.max(0, Math.floor(Number(arts.skill[art]) || 0))
      if (done <= 0) {
        arts.skill[art] = 0
        continue
      }
      // 旧档位下标 0 = 熟练 … 3 = 宗师 → 新表同名档在下标 +1（新表下标 0 = 新手）
      let oldIndex = 0
      for (let i = 0; i < OLD_THRESHOLDS.length; i += 1) {
        if (done >= OLD_THRESHOLDS[i]) oldIndex = i
      }
      const rank = ARTS_TUNING.proficiency[Math.min(oldIndex + 1, ARTS_TUNING.proficiency.length - 1)]
      // 旧熟练（0~29 次）也映射到新「熟练」的门槛 —— 档位不降，符合 §四
      arts.skill[art] = rank.threshold * coef
    }
    return true
  },

  /**
   * 在研字段改名迁移（2026-12-08）。幂等靠 `artsVersion`；>= 5 直接 no-op。
   *
   * 2026-11-30 ~ 12-08 的档里，`arts.focus` 被「在研配方」占成了**对象**，
   * 把精力的跨天存档字段覆盖掉了（新档 Day 页显示 `NaN / 100`）。
   * 本迁移把对象搬去 `focusRecipe`，精力按当天实时值恢复成数字。
   */
  migrateArtsV5() {
    if (Number(this.arts?.artsVersion) >= 5) return false
    if (!this.arts) this.arts = {}
    const arts = this.arts
    arts.artsVersion = 5

    const legacyFocus = arts.focus
    if (legacyFocus && typeof legacyFocus === 'object' && !Array.isArray(legacyFocus)) {
      // 旧档里真值在 legacyFocus，新字段优先（防重跑覆盖）
      arts.focusRecipe = { ...legacyFocus, ...(arts.focusRecipe || {}) }
    }
    // 精力恢复：优先当天实时值，没有就回满；夹在 [0, 上限]
    const live = Number(this.dayLoop?.focus)
    arts.focus = Number.isFinite(live)
      ? Math.min(Math.max(live, 0), DAY_TUNING.focusMax)
      : DAY_TUNING.focusMax
    return true
  },

  /**
   * 推进**一轮**某艺（45 分钟）。dayLoop 每跑完一个百艺轮次调一次。
   *
   * 三种结局：
   *   · 没排班 / 没勾选 / 熟练度不够 → 什么都不做；
   *   · 材料不足 → 本轮空转，返回 `{ blocked: 'materials', missing }`（时间照跑，进度不涨）；
   *   · 材料够 → 推进度；满则扣料 + 出成品 + 熟练度 +1。
   *
   * @param {string} art
   * @param {{ roundSeconds?:number }} opts 默认一轮 45 分钟
   * @returns {{ completed:boolean, product:object|null, blocked?:string,
   *            missing?:Array, progress?:object, recipe?:object } | null}
   */
  advanceArtRound(art, { roundSeconds } = {}) {
    if (!ARTS.includes(art)) return null
    if (!this.artUnlockedOf(art)) return null
    if (!(this.arts?.selected || []).includes(art)) return null

    const recipe = this.activeRecipeOf(art)
    if (!recipe) return null

    // 熟练度：成色 / 降耗时用**这条配方的阶**查档，**图纸门槛一律按一阶表**
    //（§11.5 的 500 / 2000 轮是一阶等价轮数，按自身阶查会死锁）。
    const exp = Number(this.arts?.skill?.[art]) || 0
    const expIndex = proficiencyIndexOf(exp, recipe.tier)
    if (recipeGateIndexOf(exp) < (Number(recipe.skill) || 0)) {
      return { completed: false, product: null, blocked: 'skill', recipe }
    }

    // 材料不足：本轮照跑（已经花掉的时间和体力不退回），但不涨进度。
    // 这是预期行为：百艺产量受**料源**限制，不是 bug（《模块七》§11.6）。
    const plan = planMaterialsOf(recipe, this.items || [])
    if (!plan.ok) {
      return { completed: false, product: null, blocked: 'materials', missing: plan.missing, recipe }
    }

    const seconds = Number(roundSeconds) > 0 ? Number(roundSeconds) : 45 * 60
    if (!this.arts.progress) this.arts.progress = {}
    const before = Number(this.arts.progress[recipe.id]) || 0
    const step = advanceProgress(recipe, before, seconds, exp)

    if (!step.done) {
      this.arts.progress[recipe.id] = step.progress
      this.saveData()
      return { completed: false, product: null, progress: step, recipe }
    }

    // 完成：真扣料（`plan` 是 `[{id, units}]`，`takeUnits` 才会拆堆）
    // P62 阶段 D1：离线块内先问账本 —— 账本已扣就不再逐次写 `items`（块末一次落账）
    if (!takeOfflineMaterialUnits(plan.plan)) {
      this.items = takeUnits(this.items || [], plan.plan)
    }
    // 成色：按**出货这一刻**的档位 roll（宗师的 60/32/8 只对有落点的产物有意义）
    // 词条 v2 `u_art_quality_<art>` 上移非「中」权重，缺省 0 逐位不变
    const product = buildRecipeOutput(recipe, {
      seq: (this.arts.crafted?.[art] || 0) + 1,
      quality: rollQualityOf(expIndex, Math.random, this.artQualityBonusOf(art) || 0)
    })
    if (product) this.gainItem(product, { save: false })

    delete this.arts.progress[recipe.id]
    if (!this.arts.crafted) this.arts.crafted = {}
    this.arts.crafted[art] = (this.arts.crafted[art] || 0) + 1
    if (!this.arts.craftedByTier) this.arts.craftedByTier = {}
    if (!this.arts.craftedByTier[art]) this.arts.craftedByTier[art] = {}
    const outTier = Number(product?.tier) || Math.max(1, Number(recipe.tier) || 1) + 1
    this.arts.craftedByTier[art][outTier] = (Number(this.arts.craftedByTier[art][outTier]) || 0) + 1
    if (!this.arts.skill) this.arts.skill = {}
    // 经验按配方阶加权（1 / 3 / 9），门槛同系数 ⇒ 每阶内都是 5,000 轮；
    // 词条 v2 `u_art_experience_<art>` 再乘 (1 + bonus)，缺省 0 逐位不变
    this.arts.skill[art] =
      exp + proficiencyCoefOf(recipe.tier) * (1 + Math.max(this.artExpBonusOf(art) || 0, 0))
    if (!Array.isArray(this.arts.craftedRecipes)) this.arts.craftedRecipes = []
    if (!this.arts.craftedRecipes.includes(recipe.id)) this.arts.craftedRecipes.push(recipe.id)
    // 制作心得（#4 批次 2）：20 个完成批 = 1 张该艺残页
    this.noteCraftCompletion(art)
    // 成就关键事件检查（2026-12-26 #55）：百艺每完成一批即时判一次（离线批处理期间自动静默）
    this.checkAchievementsNow?.()

    this.saveData()
    return { completed: true, product, recipe, progress: step }
  },

  /**
   * **金丹周批结**（B17-b W2，2026-12-23）：一周对当前排班配方**一次事务**。
   *
   * 与逐轮 `advanceArtRound` 逐位等价（固定 rng 下出货 / 成色 / 熟练度 / 余料 / 余进度），
   * 但只做 1 次配平（`planMaterialsOf({ times: 批数 })`）、1 次扣料、每产出键 1 次
   * `gainItemCount`、1 次写状态与落盘。断料按料封顶，多出来的轮次由
   * `roundsToCultivation` 交回修炼（时间不浪费）；余进度留在 `arts.progress` 跨周结转。
   *
   * @param {string} art
   * @param {{rounds?:number}} opts 本站分给该艺的轮数（0~224）
   * @returns {{art:string, completions:number, outputs:Array, keys:number,
   *            roundsToCultivation:number, progressCarry:number, blocked:null|string,
   *            plan:Array, exp:number, qualities:string[]}}
   */
  settleArtWeek(art, { rounds = 0 } = {}) {
    const out = {
      art,
      completions: 0,
      outputs: [],
      keys: 0,
      roundsToCultivation: 0,
      progressCarry: 0,
      blocked: null,
      plan: [],
      exp: 0,
      qualities: []
    }
    if (!ARTS.includes(art)) return out
    if (!this.artUnlockedOf(art)) return out
    if (!(this.arts?.selected || []).includes(art)) return out
    const recipe = this.activeRecipeOf(art)
    if (!recipe) return out

    const exp = Number(this.arts?.skill?.[art]) || 0
    const progress = Number(this.arts?.progress?.[recipe.id]) || 0
    const seq = Number(this.arts?.crafted?.[art]) || 0
    const res = settleArtWeekPure(recipe, this.items || [], {
      rounds,
      exp,
      progress,
      seq,
      expBonus: this.artExpBonusOf(art) || 0,
      qualityBonus: this.artQualityBonusOf(art) || 0
    })
    out.blocked = res.blocked
    out.roundsToCultivation = res.roundsToCultivation
    out.progressCarry = res.progress
    out.exp = res.exp

    // 余进度（含未满一批的本周进度）跨周结转；0 时清掉该配方进度条目（同 advanceArtRound）
    if (!this.arts.progress) this.arts.progress = {}
    if (res.progress > 0) this.arts.progress[recipe.id] = res.progress
    else delete this.arts.progress[recipe.id]

    if (res.completions > 0) {
      // 一次扣料：离线账本激活时只记账（块末一次性写回背包），否则一次 takeUnits
      if (res.plan.length && !takeOfflineMaterialUnits(res.plan)) {
        this.items = takeUnits(this.items || [], res.plan)
      }
      // 产物按堆叠键聚合入包：每个产出键 1 次 gainItemCount
      for (const group of res.outputs) {
        this.gainItemCount(group.item, group.count, { save: false })
      }
      if (!this.arts.crafted) this.arts.crafted = {}
      this.arts.crafted[art] = (Number(this.arts.crafted[art]) || 0) + res.completions
      if (!this.arts.craftedByTier) this.arts.craftedByTier = {}
      if (!this.arts.craftedByTier[art]) this.arts.craftedByTier[art] = {}
      const outTier =
        Number(res.outputs[0]?.item?.tier) || Math.max(1, Number(recipe.tier) || 1) + 1
      this.arts.craftedByTier[art][outTier] =
        (Number(this.arts.craftedByTier[art][outTier]) || 0) + res.completions
      if (!this.arts.skill) this.arts.skill = {}
      this.arts.skill[art] = res.exp
      if (!Array.isArray(this.arts.craftedRecipes)) this.arts.craftedRecipes = []
      if (!this.arts.craftedRecipes.includes(recipe.id)) this.arts.craftedRecipes.push(recipe.id)
      // 制作心得按批一次结算（每 20 批 1 张该艺残页）
      this.noteCraftCompletions(art, res.completions)
      // 成就关键事件检查（2026-12-26 #55）：周批结出货后即时判一次
      this.checkAchievementsNow?.()
    }

    this.saveData()
    out.completions = res.completions
    out.outputs = res.outputs.map(group => ({
      key: group.key,
      name: group.item?.name || '',
      count: group.count
    }))
    out.keys = res.outputs.length
    out.plan = res.plan
    out.qualities = res.qualities
    return out
  },

  /**
   * **离线批量百艺**（P62 阶段 D2）：按「每天工时 × 天数」一次推进。
   *
   * 与「逐日调 `advanceArtRound` n 次」等价（`verify-arts` 有逐位比对断言）：
   * 每天结算一次进度，进度满了才扣料出货；缺料 / 熟练度不足的那一天照跑但不涨进度。
   * 区别只有一处：进度与成品累计**在本地变量里走完**，块末才写回 state 并落盘一次 ——
   * 离线重放 179 天 × 4 门艺的 Proxy 写开销归零。
   *
   * ⚠ 只在离线块化路径调用（`stores/modules/dayLoop.js` 的 `applyOfflineDayTemplate`）；
   *   在线仍走 `advanceArtRound`，一行不改。
   *
   * @returns {{completions:number, products:string[]}} 出货次数与产品名（报告 / 断言用）
   */
  advanceArtDays(art, { hoursPerDay = 0, days = 0 } = {}) {
    const out = { completions: 0, products: [] }
    if (!ARTS.includes(art)) return out
    if (!this.artUnlockedOf(art)) return out
    if (!(this.arts?.selected || []).includes(art)) return out

    const recipe = this.activeRecipeOf(art)
    if (!recipe) return out

    const n = Math.max(Math.floor(Number(days) || 0), 0)
    const seconds = Math.max(Number(hoursPerDay) || 0, 0) * 3600
    if (n <= 0 || seconds <= 0) return out

    if (!this.arts.progress) this.arts.progress = {}
    let progress = Number(this.arts.progress[recipe.id]) || 0
    let exp = Number(this.arts.skill?.[art]) || 0
    let progressDirty = false
    /**
     * 材料配平的缓存：块内（账本生效）材料**只减不增** ⇒
     *   · 配平一次成功、中间没出货（没扣料）→ 结果一直有效；
     *   · 配平失败 → 后面更缺，直接跳过整段，不必逐天重扫。
     * 没有账本（回滚 / 非离线）时不做这个缓存，每次重新配平。
     */
    let plan = null
    let starved = false
    const cacheMaterials = offlineMaterialBagActive()

    for (let day = 0; day < n; day += 1) {
      // 熟练度门槛：**一阶表**查档（与在线 `advanceArtRound` 同口径）
      const expIndex = proficiencyIndexOf(exp, recipe.tier)
      if (recipeGateIndexOf(exp) < (Number(recipe.skill) || 0)) break
      if (starved) continue
      // 缺料：这一天白跑，进度不涨（与在线 `advanceArtRound` 的头两段注释同口径）
      if (!plan) plan = planMaterialsOf(recipe, this.items || [])
      if (!plan.ok) {
        if (cacheMaterials) starved = true
        else plan = null
        continue
      }
      const step = advanceProgress(recipe, progress, seconds, exp)
      if (!step.done) {
        progress = step.progress
        progressDirty = true
        continue
      }
      // 出货：先扣料（离线走账本），再入成品；扣完材质变了，下一轮重新配平
      if (!takeOfflineMaterialUnits(plan.plan)) {
        this.items = takeUnits(this.items || [], plan.plan)
      }
      plan = null
      // 成色按出货这一刻的档位 roll（只对灵器面板 / 消耗品效果有落点）
      const product = buildRecipeOutput(recipe, {
        seq: (this.arts.crafted?.[art] || 0) + 1,
        quality: rollQualityOf(expIndex, Math.random, this.artQualityBonusOf(art) || 0)
      })
      if (product) this.gainItem(product, { save: false })

      progress = 0
      progressDirty = true
      exp += proficiencyCoefOf(recipe.tier) * (1 + Math.max(this.artExpBonusOf(art) || 0, 0))
      if (!this.arts.crafted) this.arts.crafted = {}
      this.arts.crafted[art] = (this.arts.crafted[art] || 0) + 1
      if (!this.arts.craftedByTier) this.arts.craftedByTier = {}
      if (!this.arts.craftedByTier[art]) this.arts.craftedByTier[art] = {}
      const outTier = Number(product?.tier) || Math.max(1, Number(recipe.tier) || 1) + 1
      this.arts.craftedByTier[art][outTier] = (Number(this.arts.craftedByTier[art][outTier]) || 0) + 1
      if (!this.arts.skill) this.arts.skill = {}
      this.arts.skill[art] = exp
      if (!Array.isArray(this.arts.craftedRecipes)) this.arts.craftedRecipes = []
      if (!this.arts.craftedRecipes.includes(recipe.id)) this.arts.craftedRecipes.push(recipe.id)
      // 制作心得（#4 批次 2）：与在线 `advanceArtRound` 同一挂点，每完成一批 +1
      this.noteCraftCompletion(art)

      out.completions += 1
      if (product?.name) out.products.push(product.name)
    }

    if (progressDirty) {
      if (progress > 0) this.arts.progress[recipe.id] = progress
      else delete this.arts.progress[recipe.id]
    }
    this.saveData()
    return out
  },

  /**
   * 道法万物的**基准打坐速率**（灵力 / 游戏小时，《模块七》§五）。
   *
   * = **本段第一块灵地**的基础产出 × Fit(1.0) × 门控补偿；
   * 不随你换更好的灵地、不吃心法 / 灵根 / 词条 / 子嗣 / 转世加成。
   * 故意做成 action（与 `activeRecipeOf` 同理由）：纯函数层测试可直接调。
   */
  artFeedbackBaselineOf() {
    const firstLandTier = { qi: '1', foundation: '2', core: '3' }[this.realmTier] || '1'
    return spiritPerSecondOf({
      landOutput: landOutputOf(firstLandTier),
      fitFactor: fitFactorOf(1)
    })
  },

  /**
   * 某艺「道法万物」反哺率（词条 v2 · M4 第 4 批）：
   * 熟练度档位 `rank.feedback`（0 / 0.1 / 0.25 / 0.5）+ 桂冈抢来的 `u_art_feedback_<art>`
   * （pp 通道，单条 +1pp、按桂冈大境界 cap 50pp）。无词条时等于旧值，日 / 周额度上限不变。
   */
  artFeedbackRateOf(art, rank) {
    const base = Number(rank?.feedback) || 0
    const channel = ART_FEEDBACK_CHANNEL_MAP[art]
    const bonus = channel ? Number(this.gangTraitBonusOf?.(channel)) || 0 : 0
    return base + bonus
  },

  /**
   * 词条 v2 · M4 第 7 批：某艺的熟练经验加成（桂冈 `u_art_experience_<art>`，
   * 单条 +2%、cap +100%），乘在每完成批的经验 `proficiencyCoefOf(recipe.tier)` 上。
   */
  artExpBonusOf(art) {
    const channel = ART_EXPERIENCE_CHANNEL_MAP[art]
    return channel ? Math.max(Number(this.gangTraitBonusOf?.(channel)) || 0, 0) : 0
  },

  /** 同上：某艺的成色上移加成（`u_art_quality_<art>`，单条 +0.5%、cap +30%） */
  artQualityBonusOf(art) {
    const channel = ART_QUALITY_CHANNEL_MAP[art]
    return channel ? Math.max(Number(this.gangTraitBonusOf?.(channel)) || 0, 0) : 0
  },

  /** 同上：制作心得残页加成（`u_art_fragment`，单条 +2%、cap +100%，四艺公共） */
  artFragmentBonus() {
    return Math.max(Number(this.gangTraitBonusOf?.(ART_FRAGMENT_CHANNEL)) || 0, 0)
  },

  /**
   * **道法万物**（反哺，2026-11-20 定稿）：本轮百艺时长按档位折算桂冈修为。
   *
   * · 只给桂冈内功修为（走 `cultivate`），不喂灵兽、不进子嗣、不涉乡间自动；
   * · 每日 **3 游戏小时等效、四艺合计**封顶，跨日按 `gameDay` 自动归零；
   * · 空转（缺料 / 熟练度不足）的轮**照算** —— 反哺折的是练功时长，不是产出奖励。
   *
   * @returns {number} 本次实际入账的修为（0 = 档位未到 / 额度用完 / 没排班）
   */
  grantArtFeedback(art, hours) {
    const h = Number(hours) || 0
    if (h <= 0) return 0
    const recipe = this.activeRecipeOf(art)
    if (!recipe) return 0
    const rank = proficiencyOf(Number(this.arts?.skill?.[art]) || 0, recipe.tier)
    const rate = this.artFeedbackRateOf(art, rank)
    if (rate <= 0) return 0

    const day = this.gameDay
    const cap = Number(ARTS_TUNING.feedbackDailyCapHours) || 3
    const record =
      this.arts.feedback && this.arts.feedback.day === day
        ? this.arts.feedback
        : { day, hours: 0, gained: 0 }
    const take = Math.min(h, Math.max(0, cap - (Number(record.hours) || 0)))
    if (take <= 0) return 0
    const gained = this.artFeedbackBaselineOf() * rate * take
    record.hours = (Number(record.hours) || 0) + take
    record.gained = (Number(record.gained) || 0) + gained
    this.arts.feedback = record
    this.cultivate(gained, { countTime: false })
    return gained
  },

  /**
   * **周批结版「道法万物」反哺**（B17-b W2b，2026-12-23）：
   * 与 `grantArtFeedback` 同算式，但额度按**周封顶 21h**（`FEEDBACK_WEEKLY_CAP_HOURS = 3h × 7`，
   * 四艺合计），记录放 `arts.feedbackWeek = { week, hours, gained }`（不与日版 `feedback` 混用）。
   *
   * 为什么另开一份：金丹周引擎一周只结算一次，日版记录按 `gameDay` 归零 ——
   * 一周只会吃掉第 1 天的 3h，后面 6 天全被吞。日版留给练气/筑基（逐轮）继续用，行为不变。
   */
  grantArtFeedbackWeek(art, hours, { week = null } = {}) {
    const h = Number(hours) || 0
    if (h <= 0) return 0
    const recipe = this.activeRecipeOf(art)
    if (!recipe) return 0
    const rank = proficiencyOf(Number(this.arts?.skill?.[art]) || 0, recipe.tier)
    const rate = this.artFeedbackRateOf(art, rank)
    if (rate <= 0) return 0
    const weekKey = Number(week) || weekIndexOf(this.clockGameTime)
    const record =
      this.arts.feedbackWeek && Number(this.arts.feedbackWeek.week) === weekKey
        ? this.arts.feedbackWeek
        : { week: weekKey, hours: 0, gained: 0 }
    const cap = Number(FEEDBACK_WEEKLY_CAP_HOURS) || 21
    const take = Math.min(h, Math.max(0, cap - (Number(record.hours) || 0)))
    if (take <= 0) return 0
    const gained = this.artFeedbackBaselineOf() * rate * take
    record.hours = (Number(record.hours) || 0) + take
    record.gained = (Number(record.gained) || 0) + gained
    this.arts.feedbackWeek = record
    this.cultivate(gained, { countTime: false })
    return gained
  },

  /**
   * 离线块模板：**一天**的四艺反哺合计（按 ARTS 顺序吃 3 小时额度）。
   *
   * 块内多天由 `applyOfflineDayTemplate` × 天数。档位取调用时的值 ——
   * 块内经验会涨，这里是**块粒度近似**（P62 同口径），别当逐日精确值。
   */
  artFeedbackPerDayOf(artHours = {}) {
    const cap = Number(ARTS_TUNING.feedbackDailyCapHours) || 3
    let used = 0
    let gained = 0
    for (const art of ARTS) {
      const h = Number(artHours?.[art]) || 0
      if (h <= 0) continue
      const recipe = this.activeRecipeOf(art)
      if (!recipe) continue
      const rank = proficiencyOf(Number(this.arts?.skill?.[art]) || 0, recipe.tier)
      const rate = this.artFeedbackRateOf(art, rank)
      if (rate <= 0) continue
      const take = Math.min(h, Math.max(0, cap - used))
      used += take
      gained += this.artFeedbackBaselineOf() * rate * take
    }
    return gained
  },

  /** 选一条配方排班（换配方保留进度） */
  setArtRecipe(art, recipeId) {
    if (!ARTS.includes(art)) return false
    if (!this.artUnlockedOf(art)) return false
    const recipe = recipeById(recipeId)
    if (!recipe || recipe.art !== art) return false
    if (!(this.arts?.knownRecipes || []).includes(recipeId)) return false
    // 境界段不到的配方不能排班（tier 2 的配方筑基前是灰的）
    if (!recipeAvailableAtOf(recipe, this.realmTier || 'qi')) return false
    if (!this.arts.activeRecipe) this.arts.activeRecipe = {}
    this.arts.activeRecipe[art] = recipeId
    // 换配方后该艺的「已停止排班」提示失效
    this.arts.shortageStops = (this.arts.shortageStops || []).filter(s => s.art !== art)
    this.saveData()
    return true
  },

  /** 某条配方还差几张残页（0 = 已可学；UI 图鉴用） */
  fragmentsMissingOf(recipeId) {
    const recipe = recipeById(recipeId)
    if (!recipe) return 0
    const need = fragmentsNeededOf(recipe)
    const have = Number(this.arts?.recipeFragments?.[recipeId]) || 0
    return Math.max(0, need - have)
  },

  /**
   * 勾选 / 取消一个百艺。
   * 只允许勾**有已学配方**的艺 —— 没有配方时勾上等于空转。
   */
  /**
   * #38 A 口径（2026-12-23）：缺料自动停止进入小循环 = 取消勾选 + 同步队列 + 存档。
   *
   * 由 `dayLoop.advanceDayLoop` 在 `stepDay` **之前**调用，因此缺料那一艺不会进入本 tick 的
   * 切片：不跑 45 分钟、不扣体力/精力、不推进度、不给「道法万物」反哺；已攒的配方进度保留。
   * `planMaterialsOf` 在离线材料账本激活时自动改读账本，在线 / 离线同一把尺子。
   * @returns {Array<{art:string, recipeId:string, recipeName:string, shortageText:string}>} 本次被停的艺
   */
  stopShortageArtsOf({ offline = false } = {}) {
    const selected = this.arts?.selected || []
    if (!selected.length) return []
    const stopped = []
    for (const art of selected) {
      const recipe = this.activeRecipeOf(art)
      if (!recipe) continue
      const plan = planMaterialsOf(recipe, this.items || [])
      if (plan.ok) continue
      const shortageText = (plan.missing || [])
        .map(m => `${m.type} ${m.have}/${m.need}`)
        .join('、')
      stopped.push({ art, recipeId: recipe.id, recipeName: recipe.name, shortageText })
    }
    if (!stopped.length) return []
    const stopSet = new Set(stopped.map(s => s.art))
    this.arts.selected = ARTS.filter(a => selected.includes(a) && !stopSet.has(a))
    this.arts.shortageStops = stopped
    this.setDayArtsSelected(this.arts.selected)
    if (!offline) {
      for (const s of stopped) {
        this.pushDayLog?.(
          `已停止排班：${ART_LABELS[s.art] || s.art}（${s.recipeName}）缺 ${s.shortageText}，请换配方或补料`
        )
      }
      this.saveData({ force: true })
    }
    return stopped
  },

  setArtEnabled(art, enabled) {
    if (!ARTS.includes(art)) return
    if (!this.artUnlockedOf(art)) return
    // 要有**当前境界段能做的**配方才能勾 —— 炼阵在练气期能靠残页学会二阶阵，
    // 但排班会一直空转（`activeRecipeOf` 返回 null），这里直接不让勾。
    if (
      enabled &&
      !recipesOfArt(art).some(
        recipe =>
          (this.arts?.knownRecipes || []).includes(recipe.id) &&
          recipeAvailableAtOf(recipe, this.realmTier || 'qi')
      )
    ) {
      return
    }

    const set = new Set(this.arts?.selected || [])
    if (enabled) set.add(art)
    else set.delete(art)
    // 保持固定顺序，避免 UI 与队列随点击顺序抖动
    this.arts.selected = ARTS.filter(a => set.has(a))
    // 玩家手动重新勾选（或自行取消）后，该艺的停止提示就过时了
    if (this.arts.shortageStops) {
      this.arts.shortageStops = this.arts.shortageStops.filter(s => s.art !== art)
    }

    // 当天即生效：重建 dayLoop 的队列（见 dayLoop.js 的同名 action）
    this.setDayArtsSelected(this.arts.selected)
    this.saveData()
  }
}
