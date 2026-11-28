// 《百艺配方设计方针》v0.3 的 39 条配方表（**校准用的设计影子，不是运行时真源**）
//
// 为什么单独放一份：三个校准工具（sim:buff / audit:materials / audit:income）都要读同一张
// 「设计中的配方表」，但配方还没并入 `src/plugins/arts.js`。这里只做**镜像**：
//   · 数值改了先改 `design/20-系统设计/百艺配方设计方针.md` §五，再同步这里；
//   · 施工落地（并入 arts.js）后，本文件应删掉、工具改读生产 `RECIPES`。
//
// 字段与 `arts.js` 的 RECIPES 对齐（tier / rounds / inputs / output / effect），
// 方便日后逐条比对。`tier` = 配方阶 = 境界段（1 练气 / 2 筑基 / 3 金丹），
// **产出阶 = tier + 1**（乡间产本段阶、桂冈亲手高一阶，见《模块七》§11.3）。
//
// **`outputCount` = 一批出几件**（2026-11-28 用户拍板「增加符箓/丹药每次产量」）。
// 缺省 1；只给**消耗品**加产量，炼器 / 阵法 / 凡俗仍 1 件/批。
// 它同时压两样东西：占用的**轮数**（做一趟要几批）和**每趟的料耗**（料按批扣，不按件扣）。

/** 设计稿 v0.3 的 39 条（炼丹 9 / 制符 9 / 炼阵 9 / 炼器 12） */
export const DESIGN_RECIPES = [
  // ==================== 炼丹 ====================
  { id: 'alchemy_huixue', name: '回血丹', art: 'alchemy', tier: 1, rounds: 1, inputs: [{ type: '草', count: 1 }], output: { kind: '丹药' }, effect: { type: 'recover', value: 0.3, scope: 'floor' } },
  { id: 'alchemy_juqi', name: '聚气丹', art: 'alchemy', tier: 1, rounds: 1, inputs: [{ type: '草', count: 2 }, { type: '果', count: 1 }], output: { kind: '丹药' }, effect: { type: 'attack', value: 0.1, scope: 'segment' } },
  { id: 'alchemy_ningshen', name: '凝神丹', art: 'alchemy', tier: 1, rounds: 2, inputs: [{ type: '花', count: 2 }, { type: '树', count: 1 }], output: { kind: '丹药' }, effect: { type: 'defense', value: 0.1, scope: 'segment' } },
  { id: 'alchemy_yusui', name: '玉髓丹', art: 'alchemy', tier: 2, rounds: 2, inputs: [{ type: '花', count: 3 }, { type: '果', count: 2 }], output: { kind: '丹药' }, effect: { type: 'health', value: 0.25, scope: 'segment' } },
  { id: 'alchemy_xuanyuan', name: '玄元丹', art: 'alchemy', tier: 2, rounds: 3, inputs: [{ type: '草', count: 3 }, { type: '花', count: 2 }], output: { kind: '丹药' }, effect: { type: 'attack', value: 0.2, scope: 'segment' } },
  { id: 'alchemy_yangyuan', name: '养元丹', art: 'alchemy', tier: 2, rounds: 2, inputs: [{ type: '草', count: 2 }, { type: '花', count: 1 }], output: { kind: '丹药' }, effect: { type: 'recover', value: 0.35, scope: 'floor' } },
  { id: 'alchemy_xuling', name: '续灵丹', art: 'alchemy', tier: 3, rounds: 3, inputs: [{ type: '草', count: 3 }, { type: '花', count: 2 }, { type: '果', count: 1 }], output: { kind: '丹药' }, effect: { type: 'recover', value: 0.4, scope: 'floor' } },
  { id: 'alchemy_jiuzhuan', name: '九转丹', art: 'alchemy', tier: 3, rounds: 4, inputs: [{ type: '草', count: 4 }, { type: '花', count: 3 }, { type: '果', count: 2 }], output: { kind: '丹药' }, effect: { type: 'attack', value: 0.3, scope: 'segment' } },
  { id: 'alchemy_taiqing', name: '太清丹', art: 'alchemy', tier: 3, rounds: 4, inputs: [{ type: '花', count: 4 }, { type: '树', count: 3 }, { type: '果', count: 2 }], output: { kind: '丹药' }, effect: { type: 'defense', value: 0.25, scope: 'segment' } },

  // ==================== 制符 ====================
  { id: 'talisman_jifeng', name: '疾风符', art: 'talisman', tier: 1, rounds: 1, inputs: [{ type: '叶', count: 2 }], output: { kind: '符箓' }, effect: { type: 'speed', value: 0.1, scope: 'floor' } },
  { id: 'talisman_jingang', name: '金刚符', art: 'talisman', tier: 1, rounds: 1, inputs: [{ type: '叶', count: 1 }, { type: '藤', count: 2 }], output: { kind: '符箓' }, effect: { type: 'defense', value: 0.15, scope: 'floor' } },
  { id: 'talisman_pofeng', name: '破锋符', art: 'talisman', tier: 1, rounds: 2, inputs: [{ type: '叶', count: 2 }, { type: '藤', count: 1 }], output: { kind: '符箓' }, effect: { type: 'attack', value: 0.15, scope: 'floor' } },
  { id: 'talisman_shenxing', name: '神行符', art: 'talisman', tier: 2, rounds: 2, inputs: [{ type: '叶', count: 3 }, { type: '藤', count: 2 }], output: { kind: '符箓' }, effect: { type: 'speed', value: 0.2, scope: 'floor' } },
  { id: 'talisman_pojun', name: '破军符', art: 'talisman', tier: 2, rounds: 3, inputs: [{ type: '叶', count: 2 }, { type: '藤', count: 3 }], output: { kind: '符箓' }, effect: { type: 'attack', value: 0.25, scope: 'floor' } },
  { id: 'talisman_luanshen', name: '乱神符', art: 'talisman', tier: 2, rounds: 2, inputs: [{ type: '叶', count: 3 }, { type: '藤', count: 2 }], output: { kind: '符箓' }, effect: { type: 'enemyAttack', value: -0.15, scope: 'floor' } },
  { id: 'talisman_tianfeng', name: '天风速符', art: 'talisman', tier: 3, rounds: 3, inputs: [{ type: '叶', count: 4 }, { type: '藤', count: 3 }], output: { kind: '符箓' }, effect: { type: 'speed', value: 0.3, scope: 'floor' } },
  { id: 'talisman_potian', name: '破天符', art: 'talisman', tier: 3, rounds: 4, inputs: [{ type: '叶', count: 3 }, { type: '藤', count: 4 }], output: { kind: '符箓' }, effect: { type: 'attack', value: 0.35, scope: 'floor' } },
  { id: 'talisman_zhenmo', name: '镇魔符', art: 'talisman', tier: 3, rounds: 4, inputs: [{ type: '叶', count: 4 }, { type: '藤', count: 3 }], output: { kind: '符箓' }, effect: { type: 'enemyAttack', value: -0.25, scope: 'floor' } },

  // ==================== 炼阵 ====================
  { id: 'array_xiaojuling', name: '小聚灵阵', art: 'array', tier: 1, rounds: 1, inputs: [{ type: '灵土', count: 2 }], output: { kind: '阵法' }, effect: { type: 'attack', value: 0.1, scope: 'run' } },
  { id: 'array_xiaohushan', name: '小护山阵', art: 'array', tier: 1, rounds: 1, inputs: [{ type: '灵土', count: 2 }], output: { kind: '阵法' }, effect: { type: 'defense', value: 0.1, scope: 'run' } },
  { id: 'array_jixing', name: '疾行阵', art: 'array', tier: 1, rounds: 2, inputs: [{ type: '灵土', count: 1 }, { type: '宝晶', count: 1 }], output: { kind: '阵法' }, effect: { type: 'speed', value: 0.1, scope: 'run' } },
  { id: 'array_juling', name: '聚灵阵', art: 'array', tier: 2, rounds: 2, inputs: [{ type: '灵土', count: 2 }, { type: '骨材', count: 1 }], output: { kind: '阵法' }, effect: { type: 'attack', value: 0.2, scope: 'run' } },
  { id: 'array_hushan', name: '护山阵', art: 'array', tier: 2, rounds: 2, inputs: [{ type: '骨材', count: 2 }, { type: '灵土', count: 1 }], output: { kind: '阵法' }, effect: { type: 'defense', value: 0.25, scope: 'run' } },
  { id: 'array_fuling', name: '缚灵阵', art: 'array', tier: 2, rounds: 3, inputs: [{ type: '骨材', count: 2 }, { type: '灵土', count: 2 }], output: { kind: '阵法' }, effect: { type: 'enemyAttack', value: -0.15, scope: 'run' } },
  { id: 'array_dajuling', name: '大聚灵阵', art: 'array', tier: 3, rounds: 3, inputs: [{ type: '骨材', count: 3 }, { type: '灵土', count: 3 }], output: { kind: '阵法' }, effect: { type: 'attack', value: 0.3, scope: 'run' } },
  { id: 'array_dahushan', name: '大护山阵', art: 'array', tier: 3, rounds: 4, inputs: [{ type: '骨材', count: 4 }, { type: '灵土', count: 3 }], output: { kind: '阵法' }, effect: { type: 'defense', value: 0.35, scope: 'run' } },
  { id: 'array_suotian', name: '锁天阵', art: 'array', tier: 3, rounds: 4, inputs: [{ type: '骨材', count: 4 }, { type: '灵土', count: 4 }], output: { kind: '阵法' }, effect: { type: 'enemyAttack', value: -0.25, scope: 'run' } },

  // ==================== 炼器（凡俗 3 + 核心 9） ====================
  // `output.baseId` 只对灵器有意义（走同系列高一阶）；凡俗写 `crafted`，价按 tier 1 回收。
  { id: 'forge_sujin_ring', name: '素金戒指', art: 'forge', tier: 1, rounds: 1, inputs: [{ type: '金属', count: 2 }], output: { kind: 'crafted' }, stats: { attack: 3 } },
  { id: 'forge_jinzan', name: '金簪', art: 'forge', tier: 1, rounds: 1, inputs: [{ type: '金属', count: 2 }], output: { kind: 'crafted' }, stats: { defense: 2, health: 20 } },
  { id: 'forge_jinchai', name: '金钗', art: 'forge', tier: 1, rounds: 1, inputs: [{ type: '金属', count: 2 }], output: { kind: 'crafted' }, stats: { defense: 2, health: 20, speed: 1 } },
  { id: 'forge_huiguang', name: '辉光剑', art: 'forge', tier: 1, rounds: 1, inputs: [{ type: '金属', count: 2 }, { type: '宝晶', count: 1 }], output: { kind: '灵器', baseId: 'huiguang_1', role: 'attack' } },
  { id: 'forge_lingteng', name: '灵藤木盾', art: 'forge', tier: 1, rounds: 1, inputs: [{ type: '金属', count: 1 }, { type: '宝晶', count: 2 }], output: { kind: '灵器', baseId: 'lingteng_shield', role: 'defense' } },
  { id: 'forge_crown', name: '青玉冠', art: 'forge', tier: 1, rounds: 1, inputs: [{ type: '金属', count: 1 }, { type: '宝晶', count: 2 }], output: { kind: '灵器', baseId: 'crown_qingyu', role: 'health' } },
  { id: 'forge_xuanbing_2', name: '月影玄冰剑', art: 'forge', tier: 2, rounds: 2, inputs: [{ type: '金属', count: 3 }, { type: '宝晶', count: 2 }], output: { kind: '灵器', baseId: 'xuanbing_2', role: 'attack' } },
  { id: 'forge_taotie_2', name: '饕餮纹白玉牌', art: 'forge', tier: 2, rounds: 2, inputs: [{ type: '金属', count: 2 }, { type: '宝晶', count: 3 }], output: { kind: '灵器', baseId: 'taotie_white_2', role: 'defense' } },
  { id: 'forge_crown_zixia', name: '紫霞冠', art: 'forge', tier: 2, rounds: 3, inputs: [{ type: '金属', count: 2 }, { type: '宝晶', count: 3 }], output: { kind: '灵器', baseId: 'crown_zixia', role: 'health' } },
  { id: 'forge_xuanbing_3', name: '极寒玄冰剑', art: 'forge', tier: 3, rounds: 3, inputs: [{ type: '金属', count: 4 }, { type: '宝晶', count: 3 }], output: { kind: '灵器', baseId: 'xuanbing_3', role: 'attack' } },
  { id: 'forge_houtu_3', name: '厚土镜', art: 'forge', tier: 3, rounds: 4, inputs: [{ type: '金属', count: 3 }, { type: '宝晶', count: 4 }], output: { kind: '灵器', baseId: 'houtu_3', role: 'defense' } },
  { id: 'forge_crown_taotie', name: '饕餮纹金冠', art: 'forge', tier: 3, rounds: 4, inputs: [{ type: '金属', count: 4 }, { type: '宝晶', count: 3 }], output: { kind: '灵器', baseId: 'crown_taotie', role: 'health' } }
]

/**
 * **一批出几件**（2026-11-28 拍板的方向：符箓 / 丹药 / 回血丹加产量）。
 *
 * 首版取值按「一趟 50 层要在 ~7 游戏天内攒齐」反推（见 audit:materials 的每趟视图）：
 *   · 丹药（每 5 层 1 粒，一趟 10 粒）→ **5 粒/批**（2 批/趟）；
 *   · 符箓（每层 1 张，一趟 50 张）→ **10 张/批**（5 批/趟）；
 *   · 回血丹（每段 6~14 粒，一趟约 100 粒）→ **10 粒/批**（10 批/趟，草够）；
 *   · 阵法 / 炼器 / 凡俗 → 1 件/批（不动）。
 * 数值落进 `arts.js` 前以本表为准；并入后应改读 `recipe.outputCount`。
 */
export const RECIPE_OUTPUT_COUNT = {
  alchemy_huixue: 10,
  alchemy_juqi: 5,
  alchemy_ningshen: 5,
  alchemy_yusui: 5,
  alchemy_xuanyuan: 5,
  alchemy_yangyuan: 10,
  alchemy_xuling: 10,
  alchemy_jiuzhuan: 5,
  alchemy_taiqing: 5,
  talisman_jifeng: 10,
  talisman_jingang: 10,
  talisman_pofeng: 10,
  talisman_shenxing: 10,
  talisman_pojun: 10,
  talisman_luanshen: 10,
  talisman_tianfeng: 10,
  talisman_potian: 10,
  talisman_zhenmo: 10
}

/** 一批出几件（缺省 1） */
export const outputCountOf = recipe => RECIPE_OUTPUT_COUNT[recipe?.id] || 1

/** 按 id 取一条 */
export const designRecipeById = id => DESIGN_RECIPES.find(recipe => recipe.id === id) || null

export const recipesOfTier = tier => DESIGN_RECIPES.filter(recipe => recipe.tier === Number(tier))

/**
 * `sim:buff` 的默认「本阶三槽」装载：每阶取三艺的**攻击向**首版配方 + 本阶回血丹。
 * 三槽 = 丹药（每 5 层）/ 符箓（每层）/ 阵法（整趟），各自取该阶的攻击配方；
 * 回血丹走 `recover`（每层自动服），按设计 §1.5 = 30 / 35 / 40%。
 */
export const DEFAULT_LOADOUT = {
  1: {
    potion: { recipeId: 'alchemy_juqi', effect: { type: 'attack', value: 0.1 } },
    talisman: { recipeId: 'talisman_pofeng', effect: { type: 'attack', value: 0.15 } },
    array: { recipeId: 'array_xiaojuling', effect: { type: 'attack', value: 0.1 } },
    heal: { recipeId: 'alchemy_huixue', ratio: 0.3 }
  },
  2: {
    potion: { recipeId: 'alchemy_xuanyuan', effect: { type: 'attack', value: 0.2 } },
    talisman: { recipeId: 'talisman_pojun', effect: { type: 'attack', value: 0.25 } },
    array: { recipeId: 'array_juling', effect: { type: 'attack', value: 0.2 } },
    heal: { recipeId: 'alchemy_yangyuan', ratio: 0.35 }
  },
  3: {
    potion: { recipeId: 'alchemy_jiuzhuan', effect: { type: 'attack', value: 0.3 } },
    talisman: { recipeId: 'talisman_potian', effect: { type: 'attack', value: 0.35 } },
    array: { recipeId: 'array_dajuling', effect: { type: 'attack', value: 0.3 } },
    heal: { recipeId: 'alchemy_xuling', ratio: 0.4 }
  }
}
