import { ITEM_POOL } from './items.data.js'

// 灵草品质等级
export const herbQualities = {
  common: { name: '普通', value: 1 },
  uncommon: { name: '优质', value: 1.5 },
  rare: { name: '稀有', value: 2 },
  epic: { name: '极品', value: 3 },
  legendary: { name: '仙品', value: 5 }
}

// 灵草种类配置
// ⚠ 2026-12-25 R111：`getRandomHerb` 按**累计权重**抽（rand ∈ [0,1) 碰到 cumulative 就停），
//   所以全表 `chance` 之和必须 ≤ 1.00 —— 多了的排在后面永远抽不到。
//   R111 之前 16 味合计 1.73，后 10 味（含玄阴草 / 九叶灵芝 / 紫金参 / 月华兰 / 日精花 五味水系）从未出过；
//   现重排为合计正好 1.00，水（玄阴草→玄阴草 / 月华兰·日精花→玄冰莲）与火（龙息草 / 五行草→龙息草）才真正有产出。
export const herbs = [
  {
    // 2026-12-24（R110）：补一条一阶藤 —— 此前草药池只出草 / 花（佃农 30 人产 30 件里藤为 0），
    // 8 条符箓配方全吃藤、练气段日供仅 0.87 严重卡死。权重必须落在累计到 1.0 之前
    // （`getRandomHerb` 累计到 1.0 后的条目永远抽不到），从灵精草 0.4 让出 0.05。
    // `baseValue 15` → 1 阶；名字带「藤」→ 折算到一阶藤底材沙棘草。
    id: 'green_vine',
    name: '青灵藤',
    description: '藤心柔韧、蕴含木灵气的灵藤，制符与入药皆宜',
    baseValue: 15,
    category: 'spirit', // 灵力类
    chance: 0.05
  },
  {
    id: 'spirit_grass',
    name: '灵精草',
    description: '最常见的灵草，蕴含少量灵气',
    baseValue: 10,
    category: 'spirit', // 灵力类
    chance: 0.15 // 2026-12-25 R111：0.35 → 0.15（把权重让给原本抽不到的水 / 火草，池子总权重回到 1.00）
  },
  {
    id: 'cloud_flower',
    name: '云雾花',
    description: '生长在云雾缭绕处的灵花，有助于修炼',
    baseValue: 15,
    category: 'cultivation', // 修炼类
    chance: 0.15 // 2026-12-25 R111：0.3 → 0.15（同上，让给水 / 火草）
  },
  {
    id: 'thunder_root',
    name: '雷击根',
    description: '经过雷霆淬炼的灵根，蕴含强大能量',
    baseValue: 25,
    category: 'attribute', // 属性类
    chance: 0.08 // 2026-12-25 R111：0.15 → 0.08
  },
  {
    id: 'dragon_breath_herb',
    name: '龙息草',
    description: '吸收龙气孕育的灵草，极为珍贵',
    baseValue: 40,
    category: 'special', // 特殊类
    chance: 0.1
  },
  {
    id: 'immortal_jade_grass',
    name: '仙玉草',
    description: '传说中生长在仙境的灵草，可遇不可求',
    baseValue: 60,
    category: 'special',
    chance: 0.03 // 2026-12-25 R111：0.05 → 0.03（五阶草药力 400/件，压一点给水 / 火）
  },
  {
    id: 'dark_yin_grass',
    name: '玄阴草',
    description: '生长在阴暗处的奇特灵草，具有独特的灵气属性',
    baseValue: 30,
    category: 'spirit',
    chance: 0.12 // 2026-12-25 R111：0.2 → 0.12；此前排在累计 1.0 之后永远抽不到，现为水系的 T3 主源
  },
  {
    id: 'nine_leaf_lingzhi',
    name: '九叶灵芝',
    description: '传说中的灵芝，拥有九片叶子，蕴含强大的生命力',
    baseValue: 45,
    category: 'cultivation',
    chance: 0.06 // 2026-12-25 R111：0.12 → 0.06；纳入累计 1.0（折算落三阶水系灵植玄阴草）
  },
  {
    id: 'purple_ginseng',
    name: '紫金参',
    description: '千年紫参，散发着淡淡的黄金，大补元气',
    baseValue: 50,
    category: 'attribute',
    chance: 0.04 // 2026-12-25 R111：0.08 → 0.04；纳入累计 1.0（折算落三阶水系灵植玄阴草）
  },
  {
    id: 'frost_lotus',
    name: '寒霜莲',
    description: '生长在极寒之地的莲花，可以提升修炼者的灵力纯度',
    baseValue: 55,
    category: 'spirit',
    chance: 0.04 // 2026-12-25 R111：0.07 → 0.04；纳入累计 1.0
  },
  {
    id: 'fire_heart_flower',
    name: '火心花',
    description: '生长在火山口的奇花，花心似火焰跳动',
    baseValue: 35,
    category: 'attribute',
    chance: 0.055 // 2026-12-25 R111：0.15 → 0.055；纳入累计 1.0
  },
  {
    id: 'moonlight_orchid',
    name: '月华兰',
    description: '只在月圆之夜绽放的神秘兰花，能吸收月华精华',
    baseValue: 70,
    category: 'spirit',
    chance: 0.04 // 2026-12-25 R111：纳入累计 1.0（折算落四阶水系灵植玄冰莲）
  },
  {
    id: 'sun_essence_flower',
    name: '日精花',
    description: '吸收太阳精华的奇花，蕴含纯阳之力',
    baseValue: 75,
    category: 'cultivation',
    chance: 0.04 // 2026-12-25 R111：0.03 → 0.04；纳入累计 1.0（折算落四阶水系灵植玄冰莲）
  },
  {
    id: 'five_elements_grass',
    name: '五行草',
    description: '一株草同时具备金木水火土五种属性的奇珍',
    baseValue: 80,
    category: 'attribute',
    chance: 0.03 // 2026-12-25 R111：0.02 → 0.03；纳入累计 1.0（折算落四阶火系灵植龙息草）
  },
  {
    id: 'phoenix_feather_herb',
    name: '凤羽草',
    description: '传说生长在不死火凤栖息地的神草，具有涅槃之力',
    baseValue: 85,
    category: 'special',
    chance: 0.01 // 2026-12-25 R111：0.015 → 0.01；纳入累计 1.0
  },
  {
    id: 'celestial_dew_grass',
    name: '天露草',
    description: '凝聚天地精华的仙草，千年一遇',
    baseValue: 90,
    category: 'special',
    chance: 0.005 // 2026-12-25 R111：0.01 → 0.005；纳入累计 1.0（16 味权重合计 = 1.00，全部可抽到）
  }
]

// 根据品质获取灵草实际价值
export const getHerbValue = (herb, quality) => {
  return Math.floor(herb.baseValue * herbQualities[quality].value)
}

// ==================== 灵草退役 → 灵植迁并（2026-11-08） ====================
//
// 为什么要退役：旧炼丹体系在 B11-a2（2026-11-07）整批删除后，灵草（`player.herbs`）
// 只剩产出、没有消费口 —— 家族工作 / 秘境还在往里堆，但百艺只吃 `items` 里的灵植 / 灵材，
// 坊市回收口也不收。用户拍板 **迁并进灵植**：老档一次性折算，之后产出口直接产灵植。
//
// 折算口径（用户 2026-11-08 拍板）：
//   · **同名优先** —— 池里已有同名灵植的直接用它（阶跟同名灵植走，不按 baseValue 改）；
//   · 其余按 **baseValue 定阶**：≤20 一阶 / ≤40 二阶 / ≤60 三阶 / ≤80 四阶 / ≥81 五阶；
//   · 器型：名字带「花 / 兰 / 莲」→ 灵植·花，带「藤」→ 灵植·藤（2026-12-24 R110 补），其余 → 灵植·草；
//   · 成色按品质：普通下 / 优质中 / 稀有上 / 极品极 / **仙品也记极**（物品只有四档）；
//   · 数量 **1:1**（一株灵草 = 一件灵植）。
//
// ⚠ 迁移必须**确定性**：同一份老档跑两次结果一致，**不许在这里用 rng**。
export const HERB_MERGE_VERSION = 1

/** 池里已有同名灵植的 5 种（其余 10 种走规则） */
const HERB_PLANT_SAME_NAME = {
  spirit_grass: 'cao_lingjing_1', // 灵精草 → 灵精草（1 阶草）
  cloud_flower: 'hua_yunwu_1', // 云雾花 → 云雾花（1 阶花）
  dark_yin_grass: 'cao_xuanyin_3', // 玄阴草 → 玄阴草（3 阶草）
  dragon_breath_herb: 'cao_longxi_4', // 龙息草 → 龙息草（4 阶草）
  immortal_jade_grass: 'cao_xianyu_5' // 仙玉草 → 仙玉草（5 阶草）
}

/** 灵草品质 → 物品成色（仙品并进「极」，物品没有第五档） */
const HERB_QUALITY_TO_ITEM = {
  common: '下',
  uncommon: '中',
  rare: '上',
  epic: '极',
  legendary: '极'
}

const herbTierOf = herb => {
  const value = Number(herb?.baseValue) || 0
  if (value <= 20) return 1
  if (value <= 40) return 2
  if (value <= 60) return 3
  if (value <= 80) return 4
  return 5
}

const herbPlantTypeOf = name => {
  const text = String(name || '')
  if (/[花兰莲]/.test(text)) return '花'
  if (/藤/.test(text)) return '藤' // 2026-12-24 R110：藤类灵草（青灵藤）→ 灵植·藤
  return '草'
}

/**
 * 一株灵草 → 一件灵植：`{ base, quality }`。
 *
 * `base` 是 `ITEM_POOL` 里的底材对象；找不到就返回 `null`（调用方跳过，别造空条目）。
 * 老档里的灵草条目可能只有 `{ id, name, quality }`，所以先按 id 回查权威表补 baseValue。
 */
// P62 第三刀（2026-11-15）：折算原来每次都在 `herbs` / `ITEM_POOL`（数百条）里 `find` 三遍，
//   真档 20 万次 ≈0.8 秒（家族工作每天每人一次、探索/秘境每次掉落一次）。但其实结果
//   **只由「灵草 id + 成色」决定** ⇒ 建两张表：① 权威灵草 id → 灵草；② 灵植池的三种兜底查找。
//   ⚠ 表按 `ITEM_POOL` 的**源顺序**取第一条，与原 `find` 的语义一致；`ITEM_POOL` 是静态数据，
//     运行期不改，所以建表放在首次调用时懒加载即可。
const herbById = new Map(herbs.map(one => [one.id, one]))
let plantTables = null
const plantTablesOf = () => {
  if (plantTables) return plantTables
  const byId = new Map(ITEM_POOL.map(one => [one.id, one]))
  const sameName = new Map()
  for (const [herbId, itemId] of Object.entries(HERB_PLANT_SAME_NAME)) {
    const found = byId.get(itemId)
    if (found) sameName.set(herbId, found)
  }
  const byTierType = new Map()
  const byTier = new Map()
  let anyPlant = null
  for (const one of ITEM_POOL) {
    if (one.category !== '灵植') continue
    if (!anyPlant) anyPlant = one
    const tk = `${one.tier}|${one.type}`
    if (!byTierType.has(tk)) byTierType.set(tk, one)
    if (!byTier.has(one.tier)) byTier.set(one.tier, one)
  }
  plantTables = { sameName, byTierType, byTier, anyPlant }
  return plantTables
}

/** `灵草 id|成色` → `{ base, quality }`（键只覆盖权威表里的灵草，老档野 id 现算不缓存） */
const PLANT_CACHE = new Map()

/**
 * 返回**新对象**（`base` 是 `ITEM_POOL` 的共享条目，只读）：调用方会把它交给 `gainHerb` /
 * `gainItem`，别让谁改到缓存里的那份。
 */
export const herbToPlantOf = herb => {
  if (!herb) return null
  const canonical = herbById.get(herb.id)
  const cacheKey = canonical ? `${canonical.id}|${herb.quality}` : null
  if (cacheKey) {
    const hit = PLANT_CACHE.get(cacheKey)
    if (hit) return { base: hit.base, quality: hit.quality }
  }
  const source = canonical || herb
  const tables = plantTablesOf()
  const quality = HERB_QUALITY_TO_ITEM[herb.quality] || '下'
  const picked = (() => {
    const sameName = tables.sameName.get(source.id)
    if (sameName) return sameName
    const tier = herbTierOf(source)
    const type = herbPlantTypeOf(source.name)
    return (
      tables.byTierType.get(`${tier}|${type}`) ||
      tables.byTier.get(tier) ||
      tables.anyPlant
    )
  })()
  if (!picked) return null
  if (cacheKey) PLANT_CACHE.set(cacheKey, { base: picked, quality })
  return { base: picked, quality }
}

// 随机获取灵草
export const getRandomHerb = () => {
  const rand = Math.random()
  let cumulative = 0
  for (const herb of herbs) {
    cumulative += herb.chance
    if (rand <= cumulative) {
      // 随机决定品质
      const qualities = Object.keys(herbQualities)
      const qualityRand = Math.random()
      let quality
      if (qualityRand < 0.5) quality = qualities[0] // 50% 普通
      else if (qualityRand < 0.8) quality = qualities[1] // 30% 优质
      else if (qualityRand < 0.95) quality = qualities[2] // 15% 稀有
      else if (qualityRand < 0.99) quality = qualities[3] // 4% 极品
      else quality = qualities[4] // 1% 仙品
      return {
        ...herb,
        quality,
        value: getHerbValue(herb, quality)
      }
    }
  }
  return null
}
