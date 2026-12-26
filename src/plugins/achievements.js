// 成就系统（#55 重写：数据驱动进度 + 按项目现状扩充）
//
// 口径（别改错）：
//   1. **一律无奖励**（2026-10-21 拍板，只记录完成，成就本身就是目的）。别偷偷加回 `reward`。
//   2. 每条成就声明 `target`（1 个正数）+ `current(player)`（从存档现值派生的只读数值），
//      `condition` = `current >= target` 派生 —— 不再用描述里的正则猜目标，也不再按 id 前缀硬分支。
//   3. 本文件是**纯函数层**：不 import Vue / Pinia / store，不写 `saveData()`、不弹通知。
//      落盘与通知由 store 的 `checkAchievementsNow()` 统一做（一次落盘）。
//   4. 不改既有 id 语义；`deprecated` 条目（化神及以上压缩境界）继续跳过；
//      老档 `completedAchievements` 只读不迁移。
//   5. 扩充约束：纯展示 ⇒ 不登 R、不动门槛；新 id 不追溯老档；不删既有 id。
//
// 扩充分组（2026-12-26 用户拍板「按推荐来」）：
//   · 四艺另三艺（制符 / 炼阵 / 炼器）：与炼丹组对齐的阶梯
//   · 词条 v2：桂冈抢夺条数 + 子嗣双词条 / 金档（传说）词条
//   · 子嗣 / 家族：累计出生 / 孙辈 / 在世子嗣
//   · 外功炼体：炼体 / 锻骨 / 洗髓阶梯（药浴池等批次 25 定稿后再补）
//   · 飞鹰门：累计贡献点阶梯（任务历史只留 10 条，不拿它做计数）
//   · 乡间建设：建成建筑数 / 乡侯府等级 / 村民
//   · 灵地：已解锁灵地数
//   · 桂八郎 4 条原作成就仍待拍板，本批不加。
import { RECIPES } from './arts.js'
import { unitsOf } from './stacks.js'
import { EQUIP_SLOT_KEYS, equipSlotOfType } from './equipment.js'
import { SALARY_RANKS } from './salary.js'
import { SPIRIT_LANDS } from './cultivationData.js'
import { buildBirthCountersOf } from './offspringAchievements.js'
import { isUsefulSecondaryOf } from './traitRoll.js'

// ---------- 小工具 ----------
const num = value => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}
const arr = value => (Array.isArray(value) ? value : [])

// ---------- 灵植（收集成就 · 2026-11-08 灵草退役后改读 `items` 灵植） ----------
const plantsOf = player => arr(player?.items).filter(item => item?.category === '灵植')
const plantTotalUnitsOf = player => plantsOf(player).reduce((sum, item) => sum + unitsOf(item), 0)
const plantKindsOf = player =>
  new Set(plantsOf(player).map(item => item?.baseId || item?.id).filter(Boolean)).size
const plantUnitsOfQuality = (quality, player) =>
  plantsOf(player).reduce((sum, item) => (item?.quality === quality ? sum + unitsOf(item) : sum), 0)

// ---------- 灵器（装备成就 · 2026-12-26 重写：旧 `player.equipment` 全项目无写入） ----------
// 灵器在存档里的三个去处互不相交：背包 `items`（堆按 `unitsOf` 计件）、
// 桂冈已穿 `equippedArtifacts`（5 槽）、子嗣身上 `offspring.list[].equipment`（攻 / 防两槽）。
const equipSlotKeyOf = item => {
  const direct = item?.equipSlot || item?.slot || item?.equipType
  if (EQUIP_SLOT_KEYS.includes(direct)) return direct
  if (EQUIP_SLOT_KEYS.includes(item?.type)) return item.type
  return item?.type ? equipSlotOfType(item.type) : ''
}
// ⚠ 2026-12-26 紧急修（0.12.1 线上卡顿）：原先 `artifactsOf` 把背包里每摞按 `count`
//   逐件展开成数组再 filter/reduce —— 真档灵器合计 **898,923 件**（9,161 条里多摞高 count），
//   每次检查要铺 90 万项，且 9 条装备成就各铺一遍；日钩子（金丹 0.57 秒一游戏天）跑
//   `checkAchievementsNow` ⇒ 单次 ~350ms、天天卡死。现在**不展开**：按条目直接 visit
//   （带 `units` 供「件数」类用；「部位 / 强化上限」类与件数无关，每条看一次即可）。
const scanArtifactsOf = player => {
  const acc = {
    count: 0,
    extremeCount: 0,
    slots: new Set(),
    extremeSlots: new Set(),
    maxEnhance: 0,
    enhanceBySlot: new Map()
  }
  const visit = (item, units) => {
    acc.count += units
    if (item.quality === '极') acc.extremeCount += units
    const slot = equipSlotKeyOf(item)
    if (slot) {
      acc.slots.add(slot)
      if (item.quality === '极') acc.extremeSlots.add(slot)
    }
    const level = num(item.enhanceLevel)
    if (level > acc.maxEnhance) acc.maxEnhance = level
    if (slot && level > 0) {
      const prev = acc.enhanceBySlot.get(slot) || 0
      if (level > prev) acc.enhanceBySlot.set(slot, level)
    }
  }
  for (const entry of arr(player?.items)) {
    if (entry?.category === '灵器') visit(entry, unitsOf(entry))
  }
  for (const item of Object.values(player?.equippedArtifacts || {})) {
    if (item) visit(item, 1)
  }
  for (const child of arr(player?.offspring?.list)) {
    const equipment = child?.equipment
    if (!equipment) continue
    for (const item of Object.values(equipment)) {
      if (item && item.category === '灵器') visit(item, 1)
    }
  }
  return acc
}

/** 一次 `checkAchievements` 调用内的装备扫描缓存（WeakMap 只在这次调用期间存在，不留脏缓存） */
let artifactScanMemo = null
const artifactScanOf = player => {
  if (!artifactScanMemo) return scanArtifactsOf(player)
  let acc = artifactScanMemo.get(player)
  if (!acc) {
    acc = scanArtifactsOf(player)
    artifactScanMemo.set(player, acc)
  }
  return acc
}
const artifactCountOf = player => artifactScanOf(player).count
const extremeArtifactCountOf = player => artifactScanOf(player).extremeCount
const artifactSlotCountOf = player => artifactScanOf(player).slots.size
const extremeArtifactSlotCountOf = player => artifactScanOf(player).extremeSlots.size
const maxEnhanceLevelOf = player => artifactScanOf(player).maxEnhance
const enhancedSlotCountOf = (level, player) => {
  let n = 0
  for (const slotMax of artifactScanOf(player).enhanceBySlot.values()) {
    if (slotMax >= level) n += 1
  }
  return n
}

// ---------- 百艺（炼丹 / 制符 / 炼阵 / 炼器共用一套口径） ----------
// `arts.crafted[art]` = 累计**完成批数**（一批 = 丹药 5 / 符箓 10 / 阵法 1 / 灵器 1）；
// `arts.craftedByTier[art][tier]` = 按**产出阶**（桂冈亲手 = 配方阶 + 1）分账的批数；
// `arts.knownRecipes` = 已学会配方的 id 列表。
const craftedBatchesOf = (art, player) => num(player?.arts?.crafted?.[art])
const craftedTierBatchesOf = (art, tier, player) => num(player?.arts?.craftedByTier?.[art]?.[tier])
const knownRecipeCountOf = (art, player) => {
  const known = new Set(arr(player?.arts?.knownRecipes))
  return RECIPES.filter(recipe => recipe.art === art && known.has(recipe.id)).length
}
const recipeTotalOf = art => RECIPES.filter(recipe => recipe.art === art).length
const ALCHEMY_RECIPE_TOTAL = recipeTotalOf('alchemy')

// ---------- 词条 v2（2026-12-23 M1~M5：子嗣 `traitSet` + 桂冈 `practice.robbedTraits`） ----------
// 子嗣侧词条信号与子嗣成就不变量一致：旧制看 `traits.length` / `grade === 'legend'`；
// 新制看 `traitSet` 里**有用二级**条数（凑数不算）/ 品质档 `gold`（金档 = 原传说位）。
const childTraitSignalOf = child => {
  const legacy = arr(child?.traits)
  const legacyCount = legacy.length
  const legacyLegend = legacy.some(trait => trait?.grade === 'legend')
  const set = child?.traitSet && typeof child.traitSet === 'object' ? child.traitSet : null
  if (!set) return { count: legacyCount, legend: legacyLegend }
  const useful = arr(set.secondaries).filter(secondary => isUsefulSecondaryOf(secondary)).length
  return { count: legacyCount + useful, legend: legacyLegend || set.quality === 'gold' }
}
const gangRobbedTraitCountOf = player => arr(player?.practice?.robbedTraits).length
const childHasDualTraitOf = player =>
  arr(player?.offspring?.list).some(child => childTraitSignalOf(child).count >= 2) ||
  !!player?.offspring?.population?.counters?.anyDualTrait
const childHasLegendTraitOf = player =>
  arr(player?.offspring?.list).some(child => childTraitSignalOf(child).legend) ||
  !!player?.offspring?.population?.counters?.anyLegendTrait

// ---------- 子嗣 / 家族（批次 21 人口层：个体层 `offspring.list` + 折叠层 `offspring.population`） ----------
const totalBornOf = player =>
  buildBirthCountersOf(arr(player?.offspring?.list)).born +
  num(player?.offspring?.population?.counters?.born)
const grandchildrenOf = player => {
  const list = arr(player?.offspring?.list)
  const population = player?.offspring?.population || {}
  const inList = list.filter(child => (Math.floor(num(child?.generation)) || 1) >= 2).length
  return inList + num(population.totalAlive) + num(population.totalDead)
}
const aliveOffspringCountOf = player => {
  const list = arr(player?.offspring?.list)
  const population = player?.offspring?.population || {}
  const inList = list.filter(
    child => child && child.status !== 'fallen' && child.status !== 'passed_away'
  ).length
  return inList + num(population.totalAlive)
}

// ---------- 外功 / 飞鹰门 / 乡间建设 / 灵地 ----------
const bodyLevelOf = player => Math.max(Math.floor(num(player?.bodyLevel)), 0)
const contributionTotalOf = player => num(player?.faction?.contributionTotal)
const builtBuildingCountOf = player =>
  Object.values(player?.estate?.buildings || {}).filter(level => num(level) > 0).length
const manorLevelOf = player => num(player?.estate?.buildings?.manor)
const villagersOf = player => num(player?.estate?.villagers)
const unlockedSpiritLandCountOf = player => arr(player?.practice?.spiritLand?.unlocked).length

// ---------- 四艺阶梯（炼丹 / 制符 / 炼阵 / 炼器共用工厂） ----------
const artLadderOf = (art, { product, recipeWord, names }) => {
  const total = recipeTotalOf(art)
  const crafted = player => craftedBatchesOf(art, player)
  const known = player => knownRecipeCountOf(art, player)
  const tier3 = player => craftedTierBatchesOf(art, 3, player)
  return [
    { id: `${art}_1`, name: names[0], description: `首次成功制作${product}`, target: 1, current: crafted },
    { id: `${art}_2`, name: names[1], description: `累计制作 5 批${product}`, target: 5, current: crafted },
    { id: `${art}_3`, name: names[2], description: `累计制作 10 批${product}`, target: 10, current: crafted },
    { id: `${art}_4`, name: names[3], description: `累计制作 50 批${product}`, target: 50, current: crafted },
    { id: `${art}_5`, name: names[4], description: `累计制作 100 批${product}`, target: 100, current: crafted },
    { id: `${art}_6`, name: names[5], description: `累计制作 500 批${product}`, target: 500, current: crafted },
    { id: `${art}_7`, name: names[6], description: `累计制作 1,000 批${product}`, target: 1000, current: crafted },
    { id: `${art}_8`, name: names[7], description: `累计制作 10,000 批${product}`, target: 10000, current: crafted },
    { id: `${art}_9`, name: names[8], description: `学会所有${recipeWord}配方`, target: total, current: known },
    { id: `${art}_10`, name: names[9], description: `累计制作 100 批三阶${product}`, target: 100, current: tier3 }
  ]
}

/** 成就分类显示名（页签顺序 = `achievements` 对象的键顺序） */
export const ACHIEVEMENT_CATEGORY_NAMES = {
  equipment: '装备成就',
  dungeon_explore: '秘境探索',
  dungeon_combat: '秘境战斗',
  cultivation: '修炼成就',
  breakthrough: '突破成就',
  exploration: '探索成就',
  collection: '收集成就',
  resources: '资源成就',
  alchemy: '炼丹成就',
  talisman: '制符成就',
  array: '炼阵成就',
  forge: '炼器成就',
  traits: '词条成就',
  family: '家族成就',
  body: '外功成就',
  faction: '飞鹰门成就',
  estate: '乡间成就',
  spiritland: '灵地成就'
}

// ---------- 成就表（每条：id / name / description / target / current） ----------
const RAW_ACHIEVEMENTS = {
  // 装备成就（2026-12-26 重写：读 `items` / 已穿槽 / 子嗣身上的灵器；成色 = 下/中/上/极）
  equipment: [
    { id: 'equipment_1', name: '初获装备', description: '获得第一件灵器', target: 1, current: artifactCountOf },
    { id: 'equipment_2', name: '装备收藏', description: '拥有 10 件灵器', target: 10, current: artifactCountOf },
    {
      id: 'equipment_3',
      name: '装备大师',
      description: '拥有一件极成色灵器',
      target: 1,
      current: extremeArtifactCountOf
    },
    { id: 'equipment_4', name: '炼器宗师', description: '将任意灵器强化到 +10', target: 10, current: maxEnhanceLevelOf },
    {
      id: 'equipment_5',
      name: '装备之王',
      description: '集齐五个部位的极成色灵器',
      target: 5,
      current: extremeArtifactSlotCountOf
    },
    { id: 'equipment_6', name: '炼器新秀', description: '初次强化灵器', target: 1, current: maxEnhanceLevelOf },
    {
      id: 'equipment_7',
      name: '装备鉴赏家',
      description: '集齐五个部位的灵器',
      target: 5,
      current: artifactSlotCountOf
    },
    {
      id: 'equipment_8',
      name: '神装收集者',
      description: '拥有 5 件极成色灵器',
      target: 5,
      current: extremeArtifactCountOf
    },
    { id: 'equipment_9', name: '强化大师', description: '将一件灵器强化到 +15', target: 15, current: maxEnhanceLevelOf },
    {
      id: 'equipment_10',
      name: '全能装备师',
      description: '五个部位各有一件强化到 +10 的灵器',
      target: 5,
      current: player => enhancedSlotCountOf(10, player)
    }
  ],

  // 秘境探索成就
  dungeon_explore: [
    { id: 'dungeon_1', name: '初探秘境', description: '首次进入秘境', target: 1, current: player => num(player?.dungeonTotalRuns) },
    { id: 'dungeon_2', name: '秘境先驱者', description: '通过第5层秘境', target: 5, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_3', name: '秘境探索者', description: '通过第10层秘境', target: 10, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_4', name: '秘境探险家', description: '通过第20层秘境', target: 20, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_5', name: '秘境猎手', description: '通过第30层秘境', target: 30, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_6', name: '秘境征服者', description: '通过第50层秘境', target: 50, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_7', name: '秘境征服者', description: '通过第75层秘境', target: 75, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_8', name: '秘境王者', description: '通过第100层秘境', target: 100, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_9', name: '秘境传奇', description: '通过第150层秘境', target: 150, current: player => num(player?.dungeonHighestFloor) },
    { id: 'dungeon_10', name: '秘境之主', description: '通过第200层秘境', target: 200, current: player => num(player?.dungeonHighestFloor) }
  ],

  // 秘境战斗成就（2026-12-26 修口径：击杀总数读 `dungeonTotalKills`；
  // 精英 = 每 5 层守关者读 `dungeonEliteKills`；BOSS = 每 50 层大 Boss 读 `dungeonBossKills`）
  dungeon_combat: [
    { id: 'dungeon_combat_1', name: '初战告捷', description: '击杀 10 个敌人', target: 10, current: player => num(player?.dungeonTotalKills) },
    { id: 'dungeon_combat_2', name: '战无不胜', description: '击杀 50 个敌人', target: 50, current: player => num(player?.dungeonTotalKills) },
    { id: 'dungeon_combat_3', name: '百战不殆', description: '击杀 100 个敌人', target: 100, current: player => num(player?.dungeonTotalKills) },
    { id: 'dungeon_combat_4', name: '收割者', description: '击杀 500 个敌人', target: 500, current: player => num(player?.dungeonTotalKills) },
    { id: 'dungeon_combat_5', name: '精英猎手', description: '击杀 50 个精英敌人（每 5 层守关者）', target: 50, current: player => num(player?.dungeonEliteKills) },
    { id: 'dungeon_combat_6', name: 'BOSS终结者', description: '击杀 10 个 BOSS（每 50 层首领）', target: 10, current: player => num(player?.dungeonBossKills) },
    { id: 'dungeon_combat_7', name: 'BOSS猎人', description: '击杀 50 个 BOSS（每 50 层首领）', target: 50, current: player => num(player?.dungeonBossKills) },
    { id: 'dungeon_combat_8', name: '秘境终结者', description: '击杀 100 个 BOSS（每 50 层首领）', target: 100, current: player => num(player?.dungeonBossKills) },
    { id: 'dungeon_combat_9', name: '无敌战神', description: '总击杀数达到 1000', target: 1000, current: player => num(player?.dungeonTotalKills) },
    { id: 'dungeon_combat_10', name: '无尽战神', description: '总击杀数达到 10000', target: 10000, current: player => num(player?.dungeonTotalKills) }
  ],

  // 修为成就（totalCultivationTime 单位：现实秒）
  cultivation: [
    { id: 'cultivation_1', name: '初入修仙', description: '开始踏上修仙之路', target: 1, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_2', name: '修炼入门', description: '累计修炼时间达到30分钟', target: 1800, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_3', name: '勤修苦练', description: '累计修炼时间达到1小时', target: 3600, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_4', name: '修炼小有所成', description: '累计修炼时间达到12小时', target: 43200, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_5', name: '修炼狂人', description: '累计修炼时间达到48小时', target: 172800, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_6', name: '修炼成痴', description: '累计修炼时间达到24小时', target: 86400, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_7', name: '道心稳固', description: '累计修炼时间达到7天', target: 604800, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_8', name: '修炼大成', description: '累计修炼时间达到15天', target: 1296000, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_9', name: '修仙百年', description: '累计修炼时间达到30天', target: 2592000, current: player => num(player?.totalCultivationTime) },
    { id: 'cultivation_10', name: '修炼至尊', description: '累计修炼时间达到100天', target: 8640000, current: player => num(player?.totalCultivationTime) }
  ],

  // 突破成就（含渡劫成功；deprecated 五条对应压缩掉的高境界，不参与判定与展示）
  breakthrough: [
    { id: 'breakthrough_1', name: '初窥门径', description: '首次突破', target: 1, current: player => num(player?.breakthroughCount) },
    { id: 'breakthrough_2', name: '突破新秀', description: '突破次数达到 5 次', target: 5, current: player => num(player?.breakthroughCount) },
    { id: 'breakthrough_3', name: '修炼有成', description: '突破次数达到10次', target: 10, current: player => num(player?.breakthroughCount) },
    { id: 'breakthrough_4', name: '道法自然', description: '突破次数达到14次', target: 14, current: player => num(player?.breakthroughCount) },
    { id: 'breakthrough_5', name: '登峰造极', description: '突破次数达到17次', target: 17, current: player => num(player?.breakthroughCount) },
    { id: 'breakthrough_11', name: '筑基大修', description: '达到筑基境界', target: 11, current: player => num(player?.level) },
    { id: 'breakthrough_12', name: '金丹传说', description: '达到金丹境界', target: 21, current: player => num(player?.level) },
    { id: 'breakthrough_13', name: '圆满之境', description: '达成金丹十层（金丹圆满）', target: 30, current: player => num(player?.level) },
    // 批次 26 段 6：只记录、不发奖励（成就系统全局已无奖励）；独立 id 避免走 breakthrough_ 进度口径
    {
      id: 'tribulation_victory',
      name: '渡劫成功',
      description: '渡过天劫，元婴初成',
      target: 1,
      current: player => (player?.endgame?.result === 'victory' ? 1 : 0)
    },
    { id: 'breakthrough_6', name: '问鼎巅峰', description: '达到化神境界', target: 37, current: player => num(player?.level), deprecated: true },
    { id: 'breakthrough_7', name: '突破达人', description: '达到返虚境界', target: 46, current: player => num(player?.level), deprecated: true },
    { id: 'breakthrough_8', name: '突破宗师', description: '达到大乘境界', target: 64, current: player => num(player?.level), deprecated: true },
    { id: 'breakthrough_9', name: '突破至尊', description: '达到仙人境界', target: 82, current: player => num(player?.level), deprecated: true },
    { id: 'breakthrough_10', name: '突破之神', description: '达到大罗境界', target: 126, current: player => num(player?.level), deprecated: true }
  ],

  // 探索成就
  exploration: [
    { id: 'exploration_1', name: '初探世界', description: '首次进行探索', target: 1, current: player => num(player?.explorationCount) },
    { id: 'exploration_2', name: '探索新秀', description: '探索次数达到10次', target: 10, current: player => num(player?.explorationCount) },
    { id: 'exploration_3', name: '探索达人', description: '探索次数达到50次', target: 50, current: player => num(player?.explorationCount) },
    { id: 'exploration_4', name: '四处游历', description: '探索次数达到100次', target: 100, current: player => num(player?.explorationCount) },
    { id: 'exploration_5', name: '探索大师', description: '探索次数达到200次', target: 200, current: player => num(player?.explorationCount) },
    { id: 'exploration_6', name: '探索传奇', description: '探索次数达到500次', target: 500, current: player => num(player?.explorationCount) },
    { id: 'exploration_7', name: '游历天下', description: '探索次数达到1000次', target: 1000, current: player => num(player?.explorationCount) },
    { id: 'exploration_8', name: '寻宝达人', description: '获得100件物品', target: 100, current: player => num(player?.itemsFound) },
    { id: 'exploration_9', name: '机缘深厚', description: '触发100次随机事件', target: 100, current: player => num(player?.eventTriggered) },
    { id: 'exploration_10', name: '探索之神', description: '触发500次随机事件', target: 500, current: player => num(player?.eventTriggered) }
  ],

  // 收集成就（2026-11-08 灵草退役 → 改读灵植，阈值不变）
  collection: [
    { id: 'collection_1', name: '初识灵植', description: '收集首株灵植', target: 1, current: plantTotalUnitsOf },
    { id: 'collection_2', name: '灵植学徒', description: '收集5种不同灵植', target: 5, current: plantKindsOf },
    { id: 'collection_3', name: '灵植收藏家', description: '收集10种不同灵植', target: 10, current: plantKindsOf },
    { id: 'collection_4', name: '灵植猎人', description: '收集50株灵植', target: 50, current: plantTotalUnitsOf },
    { id: 'collection_5', name: '灵植园主', description: '拥有100株灵植', target: 100, current: plantTotalUnitsOf },
    { id: 'collection_6', name: '灵植之巅', description: '收集200株灵植', target: 200, current: plantTotalUnitsOf },
    { id: 'collection_7', name: '上品收藏', description: '收集100株上品灵植', target: 100, current: player => plantUnitsOfQuality('上', player) },
    { id: 'collection_8', name: '灵植大师', description: '收集100株极品灵植', target: 100, current: player => plantUnitsOfQuality('极', player) },
    { id: 'collection_9', name: '仙草收集者', description: '收集500株极品灵植', target: 500, current: player => plantUnitsOfQuality('极', player) },
    { id: 'collection_10', name: '灵植大师', description: '收集所有种类的灵植（15 种）', target: 15, current: plantKindsOf }
  ],

  // 资源成就（大子）
  resources: [
    { id: 'resources_1', name: '初获大子', description: '获得首枚大子', target: 10, current: player => num(player?.currency?.secular) },
    { id: 'resources_2', name: '小有积蓄', description: '大子数量达到10000', target: 10000, current: player => num(player?.currency?.secular) },
    { id: 'resources_3', name: '大子新人', description: '大子数量达到50000', target: 50000, current: player => num(player?.currency?.secular) },
    { id: 'resources_4', name: '富甲一方', description: '大子数量达到100000', target: 100000, current: player => num(player?.currency?.secular) },
    { id: 'resources_5', name: '大子达人', description: '大子数量达到500000', target: 500000, current: player => num(player?.currency?.secular) },
    { id: 'resources_6', name: '富可敌国', description: '大子数量达到1000000', target: 1000000, current: player => num(player?.currency?.secular) },
    { id: 'resources_7', name: '大子大师', description: '大子数量达到5000000', target: 5000000, current: player => num(player?.currency?.secular) },
    { id: 'resources_8', name: '坐拥灵山', description: '大子数量达到10000000', target: 10000000, current: player => num(player?.currency?.secular) },
    { id: 'resources_9', name: '大子传奇', description: '大子数量达到50000000', target: 50000000, current: player => num(player?.currency?.secular) },
    { id: 'resources_10', name: '大子之神', description: '大子数量达到100000000', target: 100000000, current: player => num(player?.currency?.secular) }
  ],

  // 炼丹成就（2026-12-26 口径对齐：`crafted` 记的是完成**批数**，描述同步写「批」）
  alchemy: [
    { id: 'alchemy_1', name: '初识丹道', description: '首次成功炼制丹药', target: 1, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_2', name: '炼丹学徒', description: '累计炼制 5 批丹药', target: 5, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_3', name: '丹道小成', description: '累计炼制 10 批丹药', target: 10, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_4', name: '炼丹达人', description: '累计炼制 50 批丹药', target: 50, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_5', name: '丹道精通', description: '累计炼制 100 批丹药', target: 100, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_6', name: '炼丹大师', description: '累计炼制 500 批丹药', target: 500, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_7', name: '丹道宗师', description: '累计炼制 1,000 批丹药', target: 1000, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_8', name: '丹道之神', description: '累计炼制 10,000 批丹药', target: 10000, current: player => craftedBatchesOf('alchemy', player) },
    { id: 'alchemy_9', name: '丹道大师', description: '学会所有丹方', target: ALCHEMY_RECIPE_TOTAL, current: player => knownRecipeCountOf('alchemy', player) },
    { id: 'alchemy_10', name: '仙丹炼师', description: '累计炼制 100 批三阶丹药', target: 100, current: player => craftedTierBatchesOf('alchemy', 3, player) }
  ],

  // 制符 / 炼阵 / 炼器成就（2026-12-26 扩充：与炼丹组同阶梯）
  talisman: artLadderOf('talisman', {
    product: '符箓',
    recipeWord: '符箓',
    names: ['初识符道', '制符学徒', '符道小成', '制符达人', '符道精通', '制符大师', '符道宗师', '符道之神', '符法大成', '神符天师']
  }),
  array: artLadderOf('array', {
    product: '阵法',
    recipeWord: '阵法',
    names: ['初识阵道', '炼阵学徒', '阵道小成', '炼阵达人', '阵道精通', '炼阵大师', '阵道宗师', '阵道之神', '阵法大成', '神阵天师']
  }),
  forge: artLadderOf('forge', {
    product: '灵器',
    recipeWord: '炼器',
    names: ['初识器道', '炼器学徒', '器道小成', '炼器达人', '器道精通', '炼器大师', '器道宗师', '器道之神', '器道大成', '神匠天工']
  }),

  // 词条成就（2026-12-26 扩充：词条 v2 桂冈抢夺 + 子嗣双词条 / 金档）
  traits: [
    { id: 'traits_1', name: '初夺词条', description: '首次从子嗣身上夺走词条', target: 1, current: gangRobbedTraitCountOf },
    { id: 'traits_2', name: '小有所得', description: '桂冈累计夺走 5 条词条', target: 5, current: gangRobbedTraitCountOf },
    { id: 'traits_3', name: '博采众长', description: '桂冈累计夺走 20 条词条', target: 20, current: gangRobbedTraitCountOf },
    { id: 'traits_4', name: '夺尽百家', description: '桂冈累计夺走 50 条词条', target: 50, current: gangRobbedTraitCountOf },
    { id: 'traits_5', name: '天资过人', description: '拥有带双词条的子嗣', target: 1, current: player => (childHasDualTraitOf(player) ? 1 : 0) },
    { id: 'traits_6', name: '金档天资', description: '拥有金档（传说）词条的子嗣', target: 1, current: player => (childHasLegendTraitOf(player) ? 1 : 0) }
  ],

  // 家族成就（2026-12-26 扩充：累计出生 / 孙辈 / 在世子嗣；含人口层折叠快照）
  family: [
    { id: 'family_1', name: '开枝散叶', description: '全族累计诞生 10 名子嗣', target: 10, current: totalBornOf },
    { id: 'family_2', name: '百子盈门', description: '全族累计诞生 100 名子嗣', target: 100, current: totalBornOf },
    { id: 'family_3', name: '千子万孙', description: '全族累计诞生 1,000 名子嗣', target: 1000, current: totalBornOf },
    { id: 'family_4', name: '三代同堂', description: '家族迎来孙辈', target: 1, current: grandchildrenOf },
    { id: 'family_5', name: '人丁兴旺', description: '在世子嗣达到 100 人', target: 100, current: aliveOffspringCountOf },
    { id: 'family_6', name: '族盛人和', description: '在世子嗣达到 500 人', target: 500, current: aliveOffspringCountOf }
  ],

  // 外功成就（2026-12-26 扩充：炼体 1~10 / 锻骨 11~20 / 洗髓 21~30；药浴池等批次 25 定稿后再补）
  body: [
    { id: 'body_1', name: '初入炼体', description: '外功达到炼体五层', target: 5, current: bodyLevelOf },
    { id: 'body_2', name: '炼体小成', description: '外功达到炼体十层', target: 10, current: bodyLevelOf },
    { id: 'body_3', name: '锻骨初成', description: '外功达到锻骨一层', target: 11, current: bodyLevelOf },
    { id: 'body_4', name: '锻骨大成', description: '外功达到锻骨十层', target: 20, current: bodyLevelOf },
    { id: 'body_5', name: '洗髓圆满', description: '外功达到洗髓十层', target: 30, current: bodyLevelOf }
  ],

  // 飞鹰门成就（2026-12-26 扩充：累计贡献点走 `contributionTotal`，任务历史只留 10 条不作为计数）
  faction: [
    { id: 'faction_1', name: '初入飞鹰门', description: '累计获得 100 贡献点', target: 100, current: contributionTotalOf },
    { id: 'faction_2', name: '崭露头角', description: '累计获得 1,000 贡献点', target: 1000, current: contributionTotalOf },
    {
      id: 'faction_3',
      name: '荣升中柱',
      description: `累计贡献点达到 ${SALARY_RANKS.find(rank => rank.id === 'zhong')?.minContributionTotal ?? 17000}`,
      target: SALARY_RANKS.find(rank => rank.id === 'zhong')?.minContributionTotal ?? 17000,
      current: contributionTotalOf
    },
    {
      id: 'faction_4',
      name: '荣登上柱',
      description: `累计贡献点达到 ${SALARY_RANKS.find(rank => rank.id === 'shang')?.minContributionTotal ?? 240000}`,
      target: SALARY_RANKS.find(rank => rank.id === 'shang')?.minContributionTotal ?? 240000,
      current: contributionTotalOf
    }
  ],

  // 乡间建设成就（2026-12-26 扩充：建成建筑数 / 乡侯府等级 / 村民）
  estate: [
    { id: 'estate_1', name: '初建家园', description: '建成第一栋附属建筑', target: 2, current: builtBuildingCountOf },
    { id: 'estate_2', name: '小有规模', description: '建成 6 栋建筑', target: 6, current: builtBuildingCountOf },
    { id: 'estate_3', name: '百业俱兴', description: '建成 12 栋建筑', target: 12, current: builtBuildingCountOf },
    { id: 'estate_4', name: '乡侯之府', description: '乡侯府达到 Lv.3', target: 3, current: manorLevelOf },
    { id: 'estate_5', name: '雄镇一方', description: '乡侯府达到 Lv.5', target: 5, current: manorLevelOf },
    { id: 'estate_6', name: '户口殷实', description: '封地村民达到 10,000 人', target: 10000, current: villagersOf }
  ],

  // 灵地成就（2026-12-26 扩充：已解锁灵地数；开启 3 处，随四步剧情各 +3/+2/+2/+2）
  spiritland: [
    { id: 'spiritland_1', name: '初辟洞天', description: '拥有 6 处灵地', target: 6, current: unlockedSpiritLandCountOf },
    { id: 'spiritland_2', name: '灵地渐广', description: '拥有 8 处灵地', target: 8, current: unlockedSpiritLandCountOf },
    { id: 'spiritland_3', name: '灵脉在望', description: '拥有 10 处灵地', target: 10, current: unlockedSpiritLandCountOf },
    { id: 'spiritland_4', name: '灵地尽归', description: `拥有全部 ${SPIRIT_LANDS.length} 处灵地`, target: SPIRIT_LANDS.length, current: unlockedSpiritLandCountOf }
  ]
}

/**
 * 收口成统一形状：补 `current` 的安全包装（数值非法 → 0）与派生的 `condition`。
 * 每条成就只声明一份 `current` + `target`，进度与判定同源，不会再各写一套。
 */
const finalizeAchievements = raw => {
  const out = {}
  for (const [category, list] of Object.entries(raw)) {
    out[category] = list.map(item => {
      const target = num(item.target)
      const rawCurrent = item.current
      const safeCurrent = player => {
        try {
          const value = num(rawCurrent(player))
          return value > 0 ? value : 0
        } catch {
          return 0
        }
      }
      const entry = {
        id: item.id,
        name: item.name,
        description: item.description,
        target,
        current: safeCurrent,
        condition: player => safeCurrent(player) >= target
      }
      if (item.deprecated) entry.deprecated = true
      return entry
    })
  }
  return out
}

// 成就系统配置（对外仍是 `{ 分类键: [成就...] }`，视图与校验脚本直接消费）
export const achievements = finalizeAchievements(RAW_ACHIEVEMENTS)

/**
 * 检查成就完成情况（纯函数：只往 `player.completedAchievements` 追加新 id，不落盘、不弹通知）。
 *
 * 2026-10-21 用户拍板：**成就不再发奖励**（只记录完成，成就本身就是目的）。
 * 曾经 93 个 `reward:` 字段与灵力 / 速率 / 爆率发放块已整行删除，以后不要偷偷加回来。
 *
 * @returns {Array<object>} 本次新完成的成就条目（已排序：按分类与表内顺序）
 */
export const checkAchievements = player => {
  if (!player || typeof player !== 'object') return []
  if (!Array.isArray(player.completedAchievements)) player.completedAchievements = []
  const done = new Set(player.completedAchievements)
  const newly = []
  // 一次检查内共享同一次装备扫描（装备类成就共用 `artifactScanOf`）；调用结束即弃，不跨调用缓存
  const prevScanMemo = artifactScanMemo
  artifactScanMemo = new WeakMap()
  try {
    for (const list of Object.values(achievements)) {
      for (const achievement of list) {
        if (achievement.deprecated || done.has(achievement.id)) continue
        if (!achievement.condition(player)) continue
        player.completedAchievements.push(achievement.id)
        done.add(achievement.id)
        newly.push(achievement)
      }
    }
  } finally {
    artifactScanMemo = prevScanMemo
  }
  return newly
}

/**
 * 计算成就进度（0~100，有限数值；已完成恒 100）。
 * 直接读每条自己的 `current(player) / target`，无字符串 / 正则猜目标，无除零。
 */
export const getAchievementProgress = (player, achievement) => {
  try {
    if (!achievement || !(num(achievement.target) > 0)) return 0
    if (player?.completedAchievements?.includes(achievement.id)) return 100
    if (typeof achievement.current !== 'function') return 0
    const current = achievement.current(player)
    if (!Number.isFinite(current)) return 0
    return Math.min(100, Math.max(0, (current / achievement.target) * 100))
  } catch {
    return 0
  }
}
