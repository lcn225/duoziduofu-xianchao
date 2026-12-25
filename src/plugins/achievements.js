import { REALM_MAX_LEVEL } from './realm'
import { RECIPES } from './arts.js'
import { unitsOf } from './stacks.js'

// 收集成就的计数口径（2026-11-08 灵草退役）：改读 `items` 里的**灵植**。
// 老档的灵草由 `inventory.migrateHerbsToPlants()` 1:1 折成灵植，进度不会倒退。
const plantsOf = player => (player?.items || []).filter(item => item?.category === '灵植')
const plantTotalUnitsOf = player => plantsOf(player).reduce((sum, item) => sum + unitsOf(item), 0)
const plantKindsOf = player =>
  new Set(plantsOf(player).map(item => item.baseId || item.id)).size
const plantUnitsOfQuality = (quality, player) =>
  plantsOf(player).reduce((sum, item) => (item?.quality === quality ? sum + unitsOf(item) : sum), 0)

// 炼丹成就的计数口径（B11-a2，2026-11-07）：旧 `pillsCrafted` / `unlockedPillRecipes`
// 随旧炼丹体系一起删了，改成读百艺账本。产出成色固定「中」，所以「仙品丹药」
// 那条改成「三阶丹药」（产出阶 = 配方阶 + 1）。
const alchemyCraftedOf = player => Number(player?.arts?.crafted?.alchemy) || 0
const alchemyTier3Of = player => Number(player?.arts?.craftedByTier?.alchemy?.[3]) || 0
const alchemyKnownOf = player => {
  const known = new Set(player?.arts?.knownRecipes || [])
  return RECIPES.filter(recipe => recipe.art === 'alchemy' && known.has(recipe.id)).length
}
const ALCHEMY_RECIPE_TOTAL = RECIPES.filter(recipe => recipe.art === 'alchemy').length

// 5 槽（P36，2026-10-23）：旧 13 槽已废，成就文案同步
const equipmentTypes = {
  weapon: '武器',
  body: '防具',
  head: '头饰',
  accessory: '饰品',
  artifact: '法宝'
}

// 成就系统配置
export const achievements = {
  // 装备成就
  equipment: [
    {
      id: 'equipment_1',
      name: '初获装备',
      description: '获得第一件装备',
      condition: player => {
        const equippedCount = Object.values(player.equippedArtifacts).filter(e => e !== null).length
        const inventoryCount = player.equipment?.length || 0
        return equippedCount + inventoryCount >= 1
      },
    },
    {
      id: 'equipment_2',
      name: '装备收藏',
      description: '拥有10件装备',
      condition: player => {
        const equippedCount = Object.values(player.equippedArtifacts).filter(e => e !== null).length
        const inventoryCount = player.equipment?.length || 0
        return equippedCount + inventoryCount >= 10
      },
    },
    {
      id: 'equipment_3',
      name: '装备大师',
      description: '拥有一件极品品质装备',
      condition: player => {
        const equippedLegendary = Object.values(player.equippedArtifacts).some(e => e?.quality === 'legendary')
        const inventoryLegendary = player.equipment?.some(e => e.quality === 'legendary')
        return equippedLegendary || inventoryLegendary
      },
    },
    {
      id: 'equipment_4',
      name: '炼器宗师',
      description: '强化任意装备到+10',
      condition: player => {
        const equippedEnhanced = Object.values(player.equippedArtifacts).some(e => e?.enhanceLevel >= 10)
        const inventoryEnhanced = player.equipment?.some(e => e.enhanceLevel >= 10)
        return equippedEnhanced || inventoryEnhanced
      },
    },
    {
      id: 'equipment_5',
      name: '装备之王',
      description: '拥有一套完整的极品装备',
      condition: player => {
        const allEquipment = [
          ...Object.values(player.equippedArtifacts).filter(e => e !== null),
          ...(player.equipment || [])
        ]
        const legendaryTypes = new Set(allEquipment.filter(e => e.quality === 'legendary').map(e => e.type))
        return legendaryTypes.size >= 4
      },
    },
    {
      id: 'equipment_6',
      name: '炼器新秀',
      description: '初次强化装备',
      condition: player => {
        const equippedEnhanced = Object.values(player.equippedArtifacts).some(e => e?.enhanceLevel > 0)
        const inventoryEnhanced = player.equipment?.some(e => e.enhanceLevel > 0)
        return equippedEnhanced || inventoryEnhanced
      },
    },
    {
      id: 'equipment_7',
      name: '装备鉴赏家',
      description: '拥有20件不同部位的装备',
      condition: player => {
        const allEquipment = [
          ...Object.values(player.equippedArtifacts).filter(e => e !== null),
          ...(player.equipment || [])
        ]
        return new Set(allEquipment.map(e => e.type)).size >= 10
      },
    },
    {
      id: 'equipment_8',
      name: '神装收集者',
      description: '拥有5件仙品装备',
      condition: player => {
        const equippedMythic = Object.values(player.equippedArtifacts).filter(e => e?.quality === 'mythic').length
        const inventoryMythic = (player.equipment || []).filter(e => e.quality === 'mythic').length
        return equippedMythic + inventoryMythic >= 5
      },
    },
    {
      id: 'equipment_9',
      name: '强化大师',
      description: '将一件装备强化到+15',
      condition: player => {
        const equippedEnhanced = Object.values(player.equippedArtifacts).some(e => e?.enhanceLevel >= 15)
        const inventoryEnhanced = player.equipment?.some(e => e.enhanceLevel >= 15)
        return equippedEnhanced || inventoryEnhanced
      },
    },
    {
      id: 'equipment_10',
      name: '全能装备师',
      description: '拥有每部位一件仙品装备',
      condition: player => {
        const allEquipment = [
          ...Object.values(player.equippedArtifacts).filter(e => e !== null),
          ...(player.equipment || [])
        ]
        const mythicTypes = new Set(allEquipment.filter(e => e.quality === 'mythic').map(e => e.type))
        return mythicTypes.size >= Object.keys(equipmentTypes).length
      },
    }
  ],

  // 秘境探索成就
  dungeon_explore: [
    {
      id: 'dungeon_1',
      name: '初探秘境',
      description: '首次进入秘境',
      condition: player => player.dungeonTotalRuns >= 1,
    },
    {
      id: 'dungeon_2',
      name: '秘境先驱者',
      description: '通过第5层秘境',
      condition: player => player.dungeonHighestFloor >= 5,
    },
    {
      id: 'dungeon_3',
      name: '秘境探索者',
      description: '通过第10层秘境',
      condition: player => player.dungeonHighestFloor >= 10,
    },
    {
      id: 'dungeon_4',
      name: '秘境探险家',
      description: '通过第20层秘境',
      condition: player => player.dungeonHighestFloor >= 20,
    },
    {
      id: 'dungeon_5',
      name: '秘境猎手',
      description: '通过第30层秘境',
      condition: player => player.dungeonHighestFloor >= 30,
    },
    {
      id: 'dungeon_6',
      name: '秘境征服者',
      description: '通过第50层秘境',
      condition: player => player.dungeonHighestFloor >= 50,
    },
    {
      id: 'dungeon_7',
      name: '秘境征服者',
      description: '通过第75层秘境',
      condition: player => player.dungeonHighestFloor >= 75,
    },
    {
      id: 'dungeon_8',
      name: '秘境王者',
      description: '通过第100层秘境',
      condition: player => player.dungeonHighestFloor >= 100,
    },
    {
      id: 'dungeon_9',
      name: '秘境传奇',
      description: '通过第150层秘境',
      condition: player => player.dungeonHighestFloor >= 150,
    },
    {
      id: 'dungeon_10',
      name: '秘境之主',
      description: '通过第200层秘境',
      condition: player => player.dungeonHighestFloor >= 200,
    }
  ],

  // 秘境战斗成就
  dungeon_combat: [
    {
      id: 'dungeon_combat_1',
      name: '初战告捷',
      description: '击杀10个普通敌人',
      condition: player => player.dungeonTotalKills >= 10,
    },
    {
      id: 'dungeon_combat_2',
      name: '战无不胜',
      description: '击杀50个普通敌人',
      condition: player => player.dungeonStreakKills >= 50,
    },
    {
      id: 'dungeon_combat_3',
      name: '百战不殆',
      description: '击杀100个普通敌人',
      condition: player => player.dungeonTotalKills >= 100,
    },
    {
      id: 'dungeon_combat_4',
      name: '收割者',
      description: '击杀500个普通敌人',
      condition: player => player.dungeonTotalKills >= 500,
    },
    {
      id: 'dungeon_combat_5',
      name: '精英猎手',
      description: '击杀50个精英敌人',
      condition: player => player.dungeonEliteKills >= 50,
    },
    {
      id: 'dungeon_combat_6',
      name: 'BOSS终结者',
      description: '击杀10个BOSS',
      condition: player => player.dungeonBossKills >= 10,
    },
    {
      id: 'dungeon_combat_7',
      name: 'BOSS猎人',
      description: '击杀50个BOSS',
      condition: player => player.dungeonBossKills >= 50,
    },
    {
      id: 'dungeon_combat_8',
      name: '秘境终结者',
      description: '击杀100个BOSS',
      condition: player => player.dungeonBossKills >= 100,
    },
    {
      id: 'dungeon_combat_9',
      name: '无敌战神',
      description: '总击杀数达到1000',
      condition: player => player.dungeonTotalKills >= 1000,
    },
    {
      id: 'dungeon_combat_10',
      name: '无尽战神',
      description: '总击杀数达到10000',
      condition: player => player.dungeonTotalKills >= 10000,
    }
  ],

  // 修为成就
  cultivation: [
    {
      id: 'cultivation_1',
      name: '初入修仙',
      description: '开始踏上修仙之路',
      condition: player => player.totalCultivationTime > 0,
    },
    {
      id: 'cultivation_2',
      name: '修炼入门',
      description: '累计修炼时间达到30分钟',
      condition: player => player.totalCultivationTime >= 1800,
    },
    {
      id: 'cultivation_3',
      name: '勤修苦练',
      description: '累计修炼时间达到1小时',
      condition: player => player.totalCultivationTime >= 3600,
    },
    {
      id: 'cultivation_4',
      name: '修炼小有所成',
      description: '累计修炼时间达到12小时',
      condition: player => player.totalCultivationTime >= 43200,
    },
    {
      id: 'cultivation_5',
      name: '修炼狂人',
      description: '累计修炼时间达到48小时',
      condition: player => player.totalCultivationTime >= 172800,
    },
    {
      id: 'cultivation_6',
      name: '修炼成痴',
      description: '累计修炼时间达到24小时',
      condition: player => player.totalCultivationTime >= 86400,
    },
    {
      id: 'cultivation_7',
      name: '道心稳固',
      description: '累计修炼时间达到7天',
      condition: player => player.totalCultivationTime >= 604800,
    },
    {
      id: 'cultivation_8',
      name: '修炼大成',
      description: '累计修炼时间达到15天',
      condition: player => player.totalCultivationTime >= 1296000,
    },
    {
      id: 'cultivation_9',
      name: '修仙百年',
      description: '累计修炼时间达到30天',
      condition: player => player.totalCultivationTime >= 2592000,
    },
    {
      id: 'cultivation_10',
      name: '修炼至尊',
      description: '累计修炼时间达到100天',
      condition: player => player.totalCultivationTime >= 8640000,
    }
  ],

  // 突破成就
  breakthrough: [
    {
      id: 'breakthrough_1',
      name: '初窥门径',
      description: '首次突破',
      condition: player => player.breakthroughCount >= 1,
    },
    {
      id: 'breakthrough_2',
      name: '突破新秀',
      description: '突破次数达到 5 次', // 原文案「首次突破成功」与条件（>=5）不符，一并修正
      condition: player => player.breakthroughCount >= 5,
    },
    {
      id: 'breakthrough_3',
      name: '修炼有成',
      description: '突破次数达到10次',
      condition: player => player.breakthroughCount >= 10,
    },
    {
      id: 'breakthrough_4',
      name: '道法自然',
      description: '突破次数达到14次', // 境界表压至 18 级后最多只能突破 17 次，原 50 次不可达
      condition: player => player.breakthroughCount >= 14,
    },
    {
      id: 'breakthrough_5',
      name: '登峰造极',
      description: '突破次数达到17次', // 同上，原 100 次不可达
      condition: player => player.breakthroughCount >= 17,
    },
    {
      id: 'breakthrough_11',
      name: '筑基大修',
      description: '达到筑基境界',
      condition: player => player.level >= 11,
    },
    {
      id: 'breakthrough_12',
      name: '金丹传说',
      description: '达到金丹境界',
      condition: player => player.level >= 21,
    },
    {
      id: 'breakthrough_13',
      name: '圆满之境',
      description: '达成金丹十层（金丹圆满）',
      condition: player => player.level >= 30,
    },
    // 批次 26 段 6：只记录、不发奖励（成就系统全局已无奖励）；用独立 id 避免走 breakthrough_ 进度口径
    {
      id: 'tribulation_victory',
      name: '渡劫成功',
      description: '渡过天劫，元婴初成',
      condition: player => player.endgame?.result === 'victory',
    },
    // 以下五条对应化神/返虚/大乘/仙人/大罗，境界表压缩后已不可达。
    // 标记为 deprecated 而非删除，便于后续需要时恢复（视图侧统一过滤不显示）。
    {
      id: 'breakthrough_6',
      name: '问鼎巅峰',
      description: '达到化神境界',
      condition: player => player.level >= 37,
      deprecated: true
    },
    {
      id: 'breakthrough_7',
      name: '突破达人',
      description: '达到返虚境界',
      condition: player => player.level >= 46,
      deprecated: true
    },
    {
      id: 'breakthrough_8',
      name: '突破宗师',
      description: '达到大乘境界',
      condition: player => player.level >= 64,
      deprecated: true
    },
    {
      id: 'breakthrough_9',
      name: '突破至尊',
      description: '达到仙人境界',
      condition: player => player.level >= 82,
      deprecated: true
    },
    {
      id: 'breakthrough_10',
      name: '突破之神',
      description: '达到大罗境界',
      condition: player => player.level >= 126,
      deprecated: true
    }
  ],

  // 探索成就
  exploration: [
    {
      id: 'exploration_1',
      name: '初探世界',
      description: '首次进行探索',
      condition: player => player.explorationCount >= 1,
    },
    {
      id: 'exploration_2',
      name: '探索新秀',
      description: '探索次数达到10次',
      condition: player => player.explorationCount >= 10,
    },
    {
      id: 'exploration_3',
      name: '探索达人',
      description: '探索次数达到50次',
      condition: player => player.explorationCount >= 50,
    },
    {
      id: 'exploration_4',
      name: '四处游历',
      description: '探索次数达到100次',
      condition: player => player.explorationCount >= 100,
    },
    {
      id: 'exploration_5',
      name: '探索大师',
      description: '探索次数达到200次',
      condition: player => player.explorationCount >= 200,
    },
    {
      id: 'exploration_6',
      name: '探索传奇',
      description: '探索次数达到500次',
      condition: player => player.explorationCount >= 500,
    },
    {
      id: 'exploration_7',
      name: '游历天下',
      description: '探索次数达到1000次',
      condition: player => player.explorationCount >= 1000,
    },
    {
      id: 'exploration_8',
      name: '寻宝达人',
      description: '获得100件物品',
      condition: player => player.itemsFound >= 100,
    },
    {
      id: 'exploration_9',
      name: '机缘深厚',
      description: '触发100次随机事件',
      condition: player => player.eventTriggered >= 100,
    },
    {
      id: 'exploration_10',
      name: '探索之神',
      description: '触发500次随机事件',
      condition: player => player.eventTriggered >= 500,
    }
  ],

  // 收集成就（2026-11-08 灵草退役 → 改读灵植，阈值不变）
  collection: [
    {
      id: 'collection_1',
      name: '初识灵植',
      description: '收集首株灵植',
      condition: player => plantTotalUnitsOf(player) >= 1,
    },
    {
      id: 'collection_2',
      name: '灵植学徒',
      description: '收集5种不同灵植',
      condition: player => plantKindsOf(player) >= 5,
    },
    {
      id: 'collection_3',
      name: '灵植收藏家',
      description: '收集10种不同灵植',
      condition: player => plantKindsOf(player) >= 10,
    },
    {
      id: 'collection_4',
      name: '灵植猎人',
      description: '收集50株灵植',
      // P57：灵植合并成「一条带 count」后，条数 ≠ 株数，成就必须按株数求和
      condition: player => plantTotalUnitsOf(player) >= 50,
    },
    {
      id: 'collection_5',
      name: '灵植园主',
      description: '拥有100株灵植',
      condition: player => plantTotalUnitsOf(player) >= 100,
    },
    {
      id: 'collection_6',
      name: '灵植之巅',
      description: '收集200株灵植',
      condition: player => plantTotalUnitsOf(player) >= 200,
    },
    {
      id: 'collection_7',
      name: '上品收藏',
      description: '收集100株上品灵植',
      condition: player => plantUnitsOfQuality('上', player) >= 100,
    },
    {
      id: 'collection_8',
      name: '灵植大师',
      description: '收集100株极品灵植',
      condition: player => plantUnitsOfQuality('极', player) >= 100,
    },
    {
      id: 'collection_9',
      name: '仙草收集者',
      // 原「仙品灵草」在物品只有四档成色，仙品并入「极」⇒ 这里抬阈值区分开
      description: '收集500株极品灵植',
      condition: player => plantUnitsOfQuality('极', player) >= 500,
    },
    {
      id: 'collection_10',
      name: '灵植大师',
      description: '收集所有种类的灵植（15 种）',
      condition: player => plantKindsOf(player) >= 15,
    }
  ],

  // 资源成就
  resources: [
    {
      id: 'resources_1',
      name: '初获大子',
      description: '获得首枚大子',
      condition: player => (player.currency?.secular || 0) >= 10,
    },
    {
      id: 'resources_2',
      name: '小有积蓄',
      description: '大子数量达到10000',
      condition: player => (player.currency?.secular || 0) >= 10000,
    },
    {
      id: 'resources_3',
      name: '大子新人',
      description: '大子数量达到50000',
      condition: player => (player.currency?.secular || 0) >= 50000,
    },
    {
      id: 'resources_4',
      name: '富甲一方',
      description: '大子数量达到100000',
      condition: player => (player.currency?.secular || 0) >= 100000,
    },
    {
      id: 'resources_5',
      name: '大子达人',
      description: '大子数量达到500000',
      condition: player => (player.currency?.secular || 0) >= 500000,
    },
    {
      id: 'resources_6',
      name: '富可敌国',
      description: '大子数量达到1000000',
      condition: player => (player.currency?.secular || 0) >= 1000000,
    },
    {
      id: 'resources_7',
      name: '大子大师',
      description: '大子数量达到5000000',
      condition: player => (player.currency?.secular || 0) >= 5000000,
    },
    {
      id: 'resources_8',
      name: '坐拥灵山',
      description: '大子数量达到10000000',
      condition: player => (player.currency?.secular || 0) >= 10000000,
    },
    {
      id: 'resources_9',
      name: '大子传奇',
      description: '大子数量达到50000000',
      condition: player => (player.currency?.secular || 0) >= 50000000,
    },
    {
      id: 'resources_10',
      name: '大子之神',
      description: '大子数量达到100000000',
      condition: player => (player.currency?.secular || 0) >= 100000000,
    }
  ],

  // 炼丹成就
  alchemy: [
    {
      id: 'alchemy_1',
      name: '初识丹道',
      description: '首次成功炼制丹药',
      condition: player => alchemyCraftedOf(player) >=1,
    },
    {
      id: 'alchemy_2',
      name: '炼丹学徒',
      description: '成功炼制5颗丹药',
      condition: player => alchemyCraftedOf(player) >=5,
    },
    {
      id: 'alchemy_3',
      name: '丹道小成',
      description: '成功炼制10颗丹药',
      condition: player => alchemyCraftedOf(player) >=10,
    },
    {
      id: 'alchemy_4',
      name: '炼丹达人',
      description: '成功炼制50颗丹药',
      condition: player => alchemyCraftedOf(player) >=50,
    },
    {
      id: 'alchemy_5',
      name: '丹道精通',
      description: '成功炼制100颗丹药',
      condition: player => alchemyCraftedOf(player) >=100,
    },
    {
      id: 'alchemy_6',
      name: '炼丹大师',
      description: '成功炼制500颗丹药',
      condition: player => alchemyCraftedOf(player) >=500,
    },
    {
      id: 'alchemy_7',
      name: '丹道宗师',
      description: '炼制1000颗丹药',
      condition: player => alchemyCraftedOf(player) >=1000,
    },
    {
      id: 'alchemy_8',
      name: '丹道之神',
      description: '炼制10000颗丹药',
      condition: player => alchemyCraftedOf(player) >=10000,
    },
    {
      id: 'alchemy_9',
      name: '丹道大师',
      description: '学会所有丹方',
      condition: player => alchemyKnownOf(player) >= ALCHEMY_RECIPE_TOTAL,
    },
    {
      id: 'alchemy_10',
      name: '仙丹炼师',
      description: '炼制100颗三阶丹药',
      condition: player => alchemyTier3Of(player) >= 100,
    }
  ]
}

// 检查成就完成情况
//
// 2026-10-21 用户拍板：**成就不再发奖励**（只记录完成，成就本身就是目的）。
// 93 个 `reward:` 字段已整行删除；这里也删掉了曾经的 spirit / spiritRate /
// herbRate / alchemyRate / luck 发放块。以后不要偷偷加回来。
export const checkAchievements = player => {
  const completedAchievements = []

  // 遍历所有成就类别
  Object.values(achievements).forEach(category => {
    category.forEach(achievement => {
      // 已废弃的成就（对应被压缩掉的境界）不参与判定与发放
      if (achievement.deprecated) return
      // 检查成就是否已完成且未记录
      if (achievement.condition(player) && !player.completedAchievements?.includes(achievement.id)) {
        completedAchievements.push(achievement)
        // 添加到已完成成就列表
        if (!player.completedAchievements) {
          player.completedAchievements = []
        }
        player.completedAchievements.push(achievement.id)
        // 保存玩家数据
        player.saveData()
      }
    })
  })

  return completedAchievements
}

// 计算成就进度
export const getAchievementProgress = (player, achievement) => {
  try {
    // 如果已完成，返回100%
    if (player.completedAchievements?.includes(achievement.id)) {
      return 100
    }
    // 根据不同类型的成就计算进度
    if (achievement.id.startsWith('dungeon_1')) {
      return Math.min(100, ((player.dungeonTotalRuns || 0) / 1) * 100)
    } else if (achievement.id.startsWith('dungeon_')) {
      const matches = achievement.description.match(/\d+/)
      const targetFloor = matches ? parseInt(matches[0]) : 100
      return Math.min(100, ((player.dungeonHighestFloor || 0) / targetFloor) * 100)
    } else if (achievement.id.startsWith('dungeon_combat_')) {
      if (achievement.id === 'dungeon_combat_3') {
        return Math.min(100, ((player.dungeonEliteKills || 0) / 50) * 100)
      } else if (achievement.id === 'dungeon_combat_4') {
        return Math.min(100, ((player.dungeonBossKills || 0) / 10) * 100)
      } else {
        const matches = achievement.description.match(/\d+/)
        const targetKills = matches ? parseInt(matches[0]) : 100
        return Math.min(100, ((player.dungeonTotalKills || 0) / targetKills) * 100)
      }
    } else if (achievement.id.startsWith('cultivation_')) {
      const matches = achievement.condition.toString().match(/(\d+)/)
      const targetTime = matches ? parseInt(matches[0]) : 3600
      return Math.min(100, ((player.totalCultivationTime || 0) / targetTime) * 100)
    } else if (achievement.id.startsWith('breakthrough_')) {
      // 条件里引用 breakthroughCount 的是「突破次数」类，目标值写在描述里；
      // 其余是「境界」类，目标等级写在 condition 里。
      // （原实现把 breakthrough_5 特判成 level/37，与它「突破 100 次」的描述不符，已一并修正）
      if (achievement.condition.toString().includes('breakthroughCount')) {
        const matches = achievement.description.match(/\d+/)
        const targetCount = matches ? parseInt(matches[0]) : 1
        return Math.min(100, ((player.breakthroughCount || 0) / targetCount) * 100)
      }
      const matches = achievement.condition.toString().match(/(\d+)/)
      const targetLevel = matches ? parseInt(matches[0]) : REALM_MAX_LEVEL
      return Math.min(100, ((player.level || 0) / targetLevel) * 100)
    } else if (achievement.id.startsWith('exploration_')) {
      if (achievement.id === 'exploration_4') {
        return Math.min(100, ((player.itemsFound || 0) / 100) * 100)
      } else if (achievement.id === 'exploration_5') {
        return Math.min(100, ((player.eventTriggered || 0) / 100) * 100)
      } else {
        const matches = achievement.description.match(/\d+/)
        const targetCount = matches ? parseInt(matches[0]) : 100
        return Math.min(100, ((player.explorationCount || 0) / targetCount) * 100)
      }
    } else if (achievement.id.startsWith('collection_')) {
      // 2026-11-08 灵草退役：进度口径同步改成灵植，与上面的 condition 一一对应
      if (achievement.id === 'collection_1') {
        return plantTotalUnitsOf(player) >= 1 ? 100 : 0
      } else if (achievement.id === 'collection_2' || achievement.id === 'collection_3') {
        const matches = achievement.description.match(/\d+/)
        const targetTypes = matches ? parseInt(matches[0]) : 10
        return Math.min(100, (plantKindsOf(player) / targetTypes) * 100)
      } else if (achievement.id === 'collection_4') {
        const matches = achievement.description.match(/\d+/)
        const targetUnits = matches ? parseInt(matches[0]) : 50
        return Math.min(100, (plantTotalUnitsOf(player) / targetUnits) * 100)
      } else {
        const targetUnits = 100
        return Math.min(100, (plantTotalUnitsOf(player) / targetUnits) * 100)
      }
    } else if (achievement.id.startsWith('resources_')) {
      const matches = achievement.description.match(/\d+/)
      const targetStones = matches ? parseInt(matches[0]) : 1000
      return Math.min(100, ((player.currency?.secular || 0) / targetStones) * 100)
    } else if (achievement.id.startsWith('alchemy_')) {
      // 2026-11-07 B11-a2：口径改成百艺账本（旧 `pillsCrafted` / `unlockedPillRecipes` 已删）
      const matches = achievement.description.match(/\d+/)
      const target = matches ? parseInt(matches[0]) : 100
      if (achievement.id === 'alchemy_9') {
        return Math.min(100, (alchemyKnownOf(player) / ALCHEMY_RECIPE_TOTAL) * 100)
      }
      if (achievement.id === 'alchemy_10') {
        return Math.min(100, (alchemyTier3Of(player) / target) * 100)
      }
      return Math.min(100, (alchemyCraftedOf(player) / target) * 100)
    }
    return 0
  } catch (error) {
    console.error('成就进度报错:', error)
    return 0
  }
}
