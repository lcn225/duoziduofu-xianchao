// 成就系统断言（#55 · 2026-12-26 数据驱动重写 + 按项目现状扩充）
//
// 覆盖：
//   · 配置完整性（分类 / 显示名 / id 唯一 / target 正数 / 无 reward / deprecated 5 条跳过）
//   · 数据化进度：condition = (current >= target)，空档全 0，progress 有限且在 0~100，无除零
//   · 检查时机纯函数化：不落盘、一次调用可解锁多条、幂等、保留历史 completedAchievements
//   · 5 处已核硬伤回归：装备组读灵器 / 进度分支按条目声明 / 收藏组阈值 / cultivation_1 除零 / 击杀口径
//   · 扩充分组：四艺另三艺 / 词条 v2 / 家族 / 外功 / 飞鹰门 / 乡间建设 / 灵地
//   · 接通：日结 / 读档 / 突破 / 秘境 / 百艺 / 探索 / 渡劫统一入口 + 第 2 档横幅文案
//   · 静态扫描：纯函数层不 import Vue/Pinia/store、不写 saveData、不弹通知
//
//   node scripts/verify-achievements.mjs
//   node scripts/verify-achievements.mjs --list
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  achievements,
  ACHIEVEMENT_CATEGORY_NAMES,
  checkAchievements,
  getAchievementProgress
} from '../src/plugins/achievements.js'
import { formatNoticeText, formatAchievementText } from '../src/plugins/notice.js'
import { RECIPES } from '../src/plugins/arts.js'
import { SALARY_RANKS } from '../src/plugins/salary.js'
import { SPIRIT_LANDS } from '../src/plugins/cultivationData.js'
import { killCountsOf } from '../src/plugins/secretRealm.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0
let skipped = 0
const results = []
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')

const eq = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => eq(v, b[i]))
  return a === b
}
const check = (label, actual, expected) => {
  if (FILTER && !label.toLowerCase().includes(FILTER)) {
    skipped += 1
    return
  }
  labels.push(label)
  if (LIST) return
  const ok = eq(actual, expected)
  if (!ok) failures += 1
  results.push({ ok, label, actual, expected })
}

const read = file => readFileSync(join(root, file), 'utf8')
const byIdOf = id => {
  for (const list of Object.values(achievements)) {
    const hit = list.find(item => item.id === id)
    if (hit) return hit
  }
  return null
}
const allEntries = Object.values(achievements).flat()
const visibleEntries = allEntries.filter(item => !item.deprecated)
const progressOf = (player, id) => getAchievementProgress(player, byIdOf(id))

// ================= 一、配置完整性 =================
check('配置：18 个分类', Object.keys(achievements).length, 18)
check('配置：每个分类都有非空显示名', Object.keys(achievements).every(key => {
  const name = ACHIEVEMENT_CATEGORY_NAMES[key]
  return typeof name === 'string' && name.trim().length > 0
}), true)
check('配置：显示名互不重复', new Set(Object.values(ACHIEVEMENT_CATEGORY_NAMES)).size, 18)
check('配置：条目总数 155（含 5 条 deprecated）', allEntries.length, 155)
check('配置：可见条目 150', visibleEntries.length, 150)
check('配置：id 全局唯一', new Set(allEntries.map(item => item.id)).size, allEntries.length)
check('配置：deprecated 5 条（化神及以上压缩境界）', allEntries.filter(item => item.deprecated).length, 5)
check('配置：每条都有 id / name / description', allEntries.every(item =>
  typeof item.id === 'string' && item.id && typeof item.name === 'string' && item.name && typeof item.description === 'string' && item.description
), true)
check('配置：每条 target 为正有限数', allEntries.every(item => Number.isFinite(item.target) && item.target > 0), true)
check('配置：每条都有 current / condition 函数', allEntries.every(item =>
  typeof item.current === 'function' && typeof item.condition === 'function'
), true)
check('配置：没有任何 reward 字段（一律无奖励）', allEntries.every(item => !Object.prototype.hasOwnProperty.call(item, 'reward')), true)
check('配置：tribulation_victory 仍在突破组', achievements.breakthrough.some(item => item.id === 'tribulation_victory'), true)

// ================= 二、空档与进度口径 =================
const empty = {}
check('空档：无任何解锁', checkAchievements(empty).length, 0)
check('空档：completedAchievements 初始化为空数组', Array.isArray(empty.completedAchievements) && empty.completedAchievements.length === 0, true)
check('空档：所有 current 都是 0', allEntries.every(item => item.current({}) === 0), true)
check('空档：所有可见进度都是有限 0~100', visibleEntries.every(item => {
  const p = getAchievementProgress({}, item)
  return Number.isFinite(p) && p >= 0 && p <= 100
}), true)
check('进度：target 非法返回 0（不除零）', getAchievementProgress({}, { id: 'x', target: 0, current: () => 5 }), 0)
check('进度：current 返回 NaN 时兜底 0', progressOf({ cultivation: { level: 'bad' } }, 'cultivation_1'), 0)
check('进度：已完成恒 100', progressOf({ completedAchievements: ['resources_1'], currency: { secular: 0 } }, 'resources_1'), 100)
check('进度：未完成按 current / target', progressOf({ currency: { secular: 5000 } }, 'resources_2'), 50)

// 纯函数：不落盘、不全量重置、幂等、保留历史
const unlockProbe = {
  level: 30,
  breakthroughCount: 17,
  totalCultivationTime: 3600,
  completedAchievements: ['legacy_keep_me']
}
let saveCalled = 0
unlockProbe.saveData = () => {
  saveCalled += 1
}
const firstUnlock = checkAchievements(unlockProbe)
const secondUnlock = checkAchievements(unlockProbe)
check('检查：纯函数不调 saveData', saveCalled, 0)
check('检查：一次检查可解锁多条（境界 / 突破 / 修炼）', firstUnlock.some(a => a.id === 'breakthrough_13') && firstUnlock.some(a => a.id === 'breakthrough_5') && firstUnlock.some(a => a.id === 'cultivation_3'), true)
check('检查：第二次检查幂等返回空', secondUnlock.length, 0)
check('检查：历史 completedAchievements 原样保留', unlockProbe.completedAchievements.includes('legacy_keep_me'), true)
check('检查：新解锁 id 已追加且不重复', unlockProbe.completedAchievements.filter(id => id === 'breakthrough_13').length, 1)
check('检查：不会解锁 deprecated 条目', unlockProbe.completedAchievements.some(id => ['breakthrough_6', 'breakthrough_7', 'breakthrough_8', 'breakthrough_9', 'breakthrough_10'].includes(id)), false)

// conditional 与 current 同源：每条都满足 condition === (current >= target)
check('同源：condition 与 current>=target 全表一致（空档 / 典型档）',
  allEntries.every(item => {
    const probe = { level: 30, breakthroughCount: 17, bodyLevel: 30, currency: { secular: 5000000 } }
    return item.condition(probe) === (item.current(probe) >= item.target)
  }), true)

// ================= 三、旧硬伤回归 =================
// 1) dungeon_1 不再吃 dungeon_10（旧 startsWith('dungeon_1') 错位）
const floorOnly = { dungeonTotalRuns: 0, dungeonHighestFloor: 200 }
check('回归：dungeon_1 不再吃 dungeon_10（totalRuns=0 → 0%）', progressOf(floorOnly, 'dungeon_1'), 0)
check('回归：dungeon_10 按最高层 200 判完成', progressOf(floorOnly, 'dungeon_10'), 100)
// 2) 战斗组不再落进楼层分支（dungeon_ 抢在 dungeon_combat_ 前）
const combatProbe = { dungeonTotalKills: 50, dungeonEliteKills: 25, dungeonBossKills: 5, dungeonHighestFloor: 0 }
check('回归：dungeon_combat_2 读击杀总数（50/50 → 100%）', progressOf(combatProbe, 'dungeon_combat_2'), 100)
check('回归：dungeon_combat_5 读精英击杀（25/50 → 50%）', progressOf(combatProbe, 'dungeon_combat_5'), 50)
check('回归：dungeon_combat_6 读 BOSS 击杀（5/10 → 50%）', progressOf(combatProbe, 'dungeon_combat_6'), 50)
check('回归：战斗组不被楼层 0 拖成 0%', progressOf(combatProbe, 'dungeon_combat_4'), 10)
// 3) 收藏组 collection_6~10 阈值不再一律除 100
const plantProbe = {
  items: [
    { category: '灵植', baseId: 'p1', quality: '上', count: 100 },
    { category: '灵植', baseId: 'p2', quality: '极', count: 100 }
  ]
}
check('回归：collection_6 200 株 → 100%', progressOf(plantProbe, 'collection_6'), 100)
check('回归：collection_7 上品 100 株 → 100%', progressOf(plantProbe, 'collection_7'), 100)
check('回归：collection_8 极品 100 株 → 100%', progressOf(plantProbe, 'collection_8'), 100)
check('回归：collection_9 极品 500 株 → 20%', progressOf(plantProbe, 'collection_9'), 20)
const kindsProbe = { items: Array.from({ length: 15 }, (_, i) => ({ category: '灵植', baseId: `k${i}`, quality: '中', count: 1 })) }
check('回归：collection_10 15 种 → 100%', progressOf(kindsProbe, 'collection_10'), 100)
// 4) cultivation_1 不再除零（旧正则抓到目标 0）
check('回归：cultivation_1 未修炼时进度 0（有限数）', progressOf({ totalCultivationTime: 0 }, 'cultivation_1'), 0)
check('回归：cultivation_1 正数 → 100%', progressOf({ totalCultivationTime: 1 }, 'cultivation_1'), 100)
// 5) 装备组改读 items 灵器（旧 player.equipment 恒空）
const legacyEquipProbe = { equipment: [{ quality: 'legendary', enhanceLevel: 99, type: 'weapon' }] }
check('回归：旧 player.equipment 不再被当装备来源', progressOf(legacyEquipProbe, 'equipment_1'), 0)
const oneArtifactProbe = { items: [{ category: '灵器', baseId: 'a1', type: '飞剑', equipSlot: 'weapon', quality: '中', count: 1 }] }
check('回归：背包里 1 件灵器 → equipment_1 完成', byIdOf('equipment_1').condition(oneArtifactProbe), true)
check('回归：背包里 1 件灵器 → equipment_7 进度 20%（1/5 部位）', progressOf(oneArtifactProbe, 'equipment_7'), 20)

// ================= 四、装备组新口径 =================
const equipSet = {
  items: [{ category: '灵器', baseId: 'stack', type: '飞剑', equipSlot: 'weapon', quality: '中', count: 10 }],
  equippedArtifacts: {
    weapon: { category: '灵器', type: '飞剑', equipSlot: 'weapon', quality: '极', enhanceLevel: 15 },
    body: { category: '灵器', type: '袍', equipSlot: 'body', quality: '极', enhanceLevel: 0 },
    head: { category: '灵器', type: '冠', equipSlot: 'head', quality: '极', enhanceLevel: 0 },
    accessory: { category: '灵器', type: '牌', equipSlot: 'accessory', quality: '中', enhanceLevel: 0 },
    artifact: { category: '灵器', type: '塔', equipSlot: 'artifact', quality: '中', enhanceLevel: 0 }
  },
  offspring: {
    list: [
      {
        id: 'c1',
        status: 'alive',
        equipment: {
          weapon: { category: '灵器', type: '刀', equipSlot: 'weapon', quality: '极', enhanceLevel: 10 },
          body: { category: '灵器', type: '甲', equipSlot: 'body', quality: '极', enhanceLevel: 10 }
        }
      }
    ]
  }
}
check('装备：总计件数 = 背包 10 件 + 已穿 5 件 + 子嗣 2 件 = 17', byIdOf('equipment_2').current(equipSet), 17)
check('装备：强化上限取最大值 +15 → equipment_9 完成', byIdOf('equipment_9').condition(equipSet), true)
check('装备：极成色 5 件 → equipment_8 完成', byIdOf('equipment_8').condition(equipSet), true)
check('装备：极成色分布在武器/防具/头饰 3 个部位 → equipment_5 进度 60%', progressOf(equipSet, 'equipment_5'), 60)
check('装备：五部位齐（任意成色）→ equipment_7 完成', byIdOf('equipment_7').condition(equipSet), true)
check('装备：强化到 +10 的部位 = 武器 / 防具 2 个 → equipment_10 进度 40%', progressOf(equipSet, 'equipment_10'), 40)

// ================= 五、四艺阶梯 =================
check('四艺：配方总数（炼丹 9 / 制符 9 / 炼阵 9 / 炼器 12）', [
  RECIPES.filter(r => r.art === 'alchemy').length,
  RECIPES.filter(r => r.art === 'talisman').length,
  RECIPES.filter(r => r.art === 'array').length,
  RECIPES.filter(r => r.art === 'forge').length
], [9, 9, 9, 12])
const allTalismanIds = RECIPES.filter(r => r.art === 'talisman').map(r => r.id)
const artProbe = {
  arts: {
    crafted: { alchemy: 5, talisman: 5, array: 10, forge: 100 },
    craftedByTier: { alchemy: { 3: 100 }, forge: { 3: 3 } },
    knownRecipes: allTalismanIds
  }
}
check('四艺：炼丹按批数 5 → alchemy_2 完成', byIdOf('alchemy_2').condition(artProbe), true)
check('四艺：炼丹 100 批三阶 → alchemy_10 完成', byIdOf('alchemy_10').condition(artProbe), true)
check('四艺：制符 5 批 → talisman_2 完成 / talisman_3 未完成', [byIdOf('talisman_2').condition(artProbe), byIdOf('talisman_3').condition(artProbe)], [true, false])
check('四艺：学会全部符箓配方 → talisman_9 完成', byIdOf('talisman_9').condition(artProbe), true)
check('四艺：炼阵 10 批 → array_3 完成', byIdOf('array_3').condition(artProbe), true)
check('四艺：炼器 100 批 → forge_5 完成', byIdOf('forge_5').condition(artProbe), true)
check('四艺：炼器三阶仅 3 批 → forge_10 进度 3%', progressOf(artProbe, 'forge_10'), 3)
check('四艺：alchemy_9 目标 = 全部丹方数', byIdOf('alchemy_9').target, 9)

// ================= 六、词条 / 家族 / 外功 / 飞鹰门 / 乡间 / 灵地 =================
check('词条：桂冈抢夺 5 条 → traits_2 完成 / traits_3 未完成', [
  byIdOf('traits_2').condition({ practice: { robbedTraits: [{ id: 'u_a' }, { id: 'u_b' }, { id: 'u_c' }, { id: 'u_d' }, { id: 'u_e' }] } }),
  byIdOf('traits_3').condition({ practice: { robbedTraits: Array.from({ length: 5 }, (_, i) => ({ id: `u_${i}` })) } })
], [true, false])
const goldenChild = {
  offspring: {
    list: [{
      id: 'c1',
      traitSet: {
        v: 2,
        quality: 'gold',
        primary: { id: 'p_1', name: '测试' },
        secondaries: [
          { id: 'u_cultivation', kind: 'useful' },
          { id: 'u_combat', kind: 'useful' },
          { id: 'k_001', kind: 'filler' }
        ]
      }
    }]
  }
}
check('词条：金档子嗣有用二级 ≥2 → traits_5 / traits_6 完成', [byIdOf('traits_5').condition(goldenChild), byIdOf('traits_6').condition(goldenChild)], [true, true])
const singleTraitChild = {
  offspring: {
    list: [{
      id: 'c1',
      traitSet: { v: 2, quality: 'white', primary: { id: 'p_1' }, secondaries: [{ id: 'u_cultivation', kind: 'useful' }, { id: 'k_001', kind: 'filler' }] }
    }]
  }
}
check('词条：只有 1 条有用二级 → traits_5 / traits_6 均未完成', [byIdOf('traits_5').condition(singleTraitChild), byIdOf('traits_6').condition(singleTraitChild)], [false, false])
const legacyLegendChild = { offspring: { list: [{ id: 'old', traits: [{ grade: 'legend' }] }] } }
check('词条：老制 legend 词条 → traits_6 完成', byIdOf('traits_6').condition(legacyLegendChild), true)
const foldedTraitProbe = { offspring: { list: [], population: { counters: { born: 0, anyDualTrait: true, anyLegendTrait: false } } } }
check('词条：折叠出生计数快照 anyDualTrait → traits_5 完成', byIdOf('traits_5').condition(foldedTraitProbe), true)

const tenChildren = { offspring: { list: Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, generation: 1, status: 'alive' })) } }
check('家族：10 名子嗣 → family_1 完成', byIdOf('family_1').condition(tenChildren), true)
const genProbe = { offspring: { list: [{ id: 'g2', generation: 2, status: 'alive' }] } }
check('家族：出现第 2 代 → family_4 完成', byIdOf('family_4').condition(genProbe), true)
const foldedFamily = { offspring: { list: [{ id: 'a1', generation: 1, status: 'alive' }], population: { counters: { born: 999 }, totalAlive: 499, totalDead: 200 } } }
check('家族：累计出生 = 个体层 1 + 折叠快照 999 = 1000 → family_3 完成', byIdOf('family_3').condition(foldedFamily), true)
check('家族：在世子嗣 = 1 + 499 = 500 → family_6 完成', byIdOf('family_6').condition(foldedFamily), true)

check('外功：外功 10 层 → body_2 完成 / body_3 未完成', [byIdOf('body_2').condition({ bodyLevel: 10 }), byIdOf('body_3').condition({ bodyLevel: 10 })], [true, false])
check('外功：外功 30 层 → body_5 完成', byIdOf('body_5').condition({ bodyLevel: 30 }), true)

const zhong = SALARY_RANKS.find(rank => rank.id === 'zhong').minContributionTotal
check('飞鹰门：中柱门槛取 SALARY_RANKS 真值 17000', byIdOf('faction_3').target, 17000)
check('飞鹰门：累计贡献 17000 → faction_3 完成', byIdOf('faction_3').condition({ faction: { contributionTotal: zhong } }), true)
check('飞鹰门：累计贡献 16999 → faction_3 未完成', byIdOf('faction_3').condition({ faction: { contributionTotal: zhong - 1 } }), false)

const estateProbe = {
  estate: {
    buildings: { manor: 5, farm: 3, herbGarden: 2, mine: 1, workshop: 1, market: 2, winery: 2, furnace: 1, talismanShop: 1, arrayHall: 1, library: 1, bathhouse: 1 },
    villagers: 10000
  }
}
check('乡间：建成 12 栋 → estate_3 完成', byIdOf('estate_3').condition(estateProbe), true)
check('乡间：乡侯府 Lv.5 → estate_5 完成', byIdOf('estate_5').condition(estateProbe), true)
check('乡间：村民 10000 → estate_6 完成', byIdOf('estate_6').condition(estateProbe), true)
check('乡间：只有乡侯府（1 栋）→ estate_1 未完成', byIdOf('estate_1').condition({ estate: { buildings: { manor: 1 } } }), false)

check('灵地：解锁 6 处 → spiritland_1 完成', byIdOf('spiritland_1').condition({ practice: { spiritLand: { unlocked: Array.from({ length: 6 }, (_, i) => `l${i}`) } } }), true)
check('灵地：全部目标 = SPIRIT_LANDS.length', byIdOf('spiritland_4').target, SPIRIT_LANDS.length)
check('灵地：解锁 11 处 → spiritland_3 完成 / spiritland_4 未完成', [
  byIdOf('spiritland_3').condition({ practice: { spiritLand: { unlocked: Array.from({ length: 11 }, (_, i) => `l${i}`) } } }),
  byIdOf('spiritland_4').condition({ practice: { spiritLand: { unlocked: Array.from({ length: 11 }, (_, i) => `l${i}`) } } })
], [true, false])

// ================= 七、击杀口径（killCountsOf） =================
const killCounts = killCountsOf([
  { type: 'attack', lethal: true, target: 'enemy:3', floor: 3 },
  { type: 'attack', lethal: true, target: 'enemy:5', floor: 5 },
  { type: 'attack', lethal: true, target: 'enemy:10', floor: 10 },
  { type: 'attack', lethal: true, target: 'enemy:50', floor: 50 },
  { type: 'attack', lethal: false, target: 'enemy:6', floor: 6 },
  { type: 'attack', lethal: true, target: 'ally:1', floor: 7 }
])
check('击杀：总 4 / 精英 2（每 5 层）/ BOSS 1（每 50 层）', JSON.stringify(killCounts), JSON.stringify({ kills: 4, eliteKills: 2, bossKills: 1 }))
const secretRealmStoreSrc = read('src/stores/modules/secretRealm.js')
check('击杀：store 的 recordSecretRealmKills 走 killCountsOf 并分别累加三类',
  /recordSecretRealmKills\(frames = \[\]\) \{[\s\S]{0,260}killCountsOf\(frames\)[\s\S]{0,400}this\.dungeonEliteKills \+= eliteKills[\s\S]{0,120}this\.dungeonBossKills \+= bossKills/.test(secretRealmStoreSrc) &&
    !/dungeonEliteKills \+= bossKills/.test(secretRealmStoreSrc),
  true)

// ================= 八、通知文案（第 2 档横幅） =================
const single = formatNoticeText({ kind: 'achievement', items: [{ name: '初获大子', description: '获得首枚大子' }] })
check('横幅：单条成就 → 标题 + 描述', [single.title, single.message], ['成就达成 · 初获大子', '获得首枚大子'])
const multi = formatAchievementText({ items: [{ name: 'A', description: 'a' }, { name: 'B', description: 'b' }] })
check('横幅：多条合并为一条（N 项 + 名称列表）', [multi.title, multi.message], ['成就达成 · 2 项', 'A、B'])
check('横幅：空 payload 返回空文案', formatAchievementText({}).title, '')

// ================= 九、接通点与静态扫描 =================
const stripComments = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const achCode = stripComments(read('src/plugins/achievements.js'))
check('静态：纯函数层不 import Vue / Pinia / store', /from ['"](vue|pinia)/.test(achCode) || /from ['"][^'"]*stores\//.test(achCode), false)
check('静态：纯函数层不写 saveData', /saveData\s*\(/.test(achCode), false)
check('静态：纯函数层不弹通知（不 import notice）', /from ['"][^'"]*notice/.test(achCode), false)

const progressSrc = read('src/stores/modules/progress.js')
check('接通：store 提供 checkAchievementsNow（一次落盘 + 横幅）',
  /checkAchievementsNow\([^)]*\)\s*\{[\s\S]{0,800}emitNotice\(\{[\s\S]{0,120}kind:\s*'achievement'[\s\S]{0,400}this\.saveData\(\)/.test(progressSrc), true)
check('接通：日结钩子调用 checkAchievementsNow', /checkAchievementsNow\?\.\(\)/.test(read('src/stores/modules/clock.js')), true)
check('接通：读档完成后补判成就', /checkAchievementsNow\?\.\(\{ save: false, notify: false \}\)/.test(read('src/stores/modules/persistence.js')), true)
check('接通：突破 / 外功突破后调用', (read('src/stores/modules/core.js').match(/checkAchievementsNow\?\.\(\)/g) || []).length >= 2, true)
check('接通：秘境结算 / 百艺出货 / 探索结算 / 渡劫结算均调用',
  ['src/stores/modules/secretRealm.js', 'src/stores/modules/arts.js', 'src/stores/modules/exploration.js'].every(file => /checkAchievementsNow\?\.\(\)/.test(read(file))) &&
    /checkAchievementsNow\?\.\(\{ save: false, notify: false \}\)/.test(read('src/stores/modules/endgame.js')),
  true)
const viewSrc = read('src/views/Achievements.vue')
check('接通：成就页走统一入口且不再逐条写盘', viewSrc.includes('checkAchievementsNow?.({ notify: false })') && !viewSrc.includes('checkAchievements(playerStore)'), true)
check('接通：成就页分类名来自 ACHIEVEMENT_CATEGORY_NAMES', viewSrc.includes('ACHIEVEMENT_CATEGORY_NAMES'), true)

if (LIST) {
  for (const label of labels) console.log(`[LIST] ${label}`)
  console.log(`\n共 ${labels.length} 条断言`)
  process.exit(0)
}

const width = Math.max(...results.map(r => r.label.length), 10)
console.log('\n成就系统断言（配置 / 进度口径 / 旧硬伤回归 / 扩充分组 / 接通）\n')
for (const r of results) {
  const mark = r.ok ? '  ok  ' : ' FAIL '
  console.log(`[${mark}] ${r.label.padEnd(width)} ${JSON.stringify(r.actual)}${r.ok ? '' : ` ≠ ${JSON.stringify(r.expected)}`}`)
}
const passed = results.length - failures
console.log(`\n${passed}/${results.length} 通过`)
if (failures > 0) {
  console.error(`\n${failures} 条断言失败\n`)
  process.exit(1)
}
console.log('全部通过 ✅\n')
if (skipped) console.log(`（${skipped} 条被 VERIFY_FILTER 跳过）`)
