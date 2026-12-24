// 词条系统 v2 —— 纯数据表（一级 64 / 有用二级 157 / 凑数 192 / 17 tag / 品质档 / 通道数值）
//
// 设计真源（本机 design/new，不进公开仓库）：
//   · Step 2《一级词条池-64-定稿草案》 —— 64 一级名与来源
//   · Step 3《一级二级配对与tag表》表 A / 表 C —— 主 tag、核心配对、二级打 tag
//   · Step 1《二级词条池-候选总表》 —— 对象 / 成本
//   · 《凑数池-属性式-192-2026-12-23》 —— 64 一级 × 固定 3 条属性式凑数
//   · Step 4《Step4-数值定标》 §2 表 —— 通道 cap / 单条 m
//
// 本文件**零 import**（同 innerCourtData.js）—— 纯字面量，node 可直接加载。
// 旧 `t_*` 词条（`TRAIT_CATALOG` / `TRAIT_POOL` / `MORTAL_TRAIT_POOL` / `SPECIALTY_POOL` / `FLAVOR_TRAITS`）
// **完全不在此文件、不删不改**：老档子嗣的 `traits` 与 `legacyTraits` 仍靠它们渲染/结算。
//
// 命名空间：`p_*` 一级 / `u_*` 有用二级 / `k_*` 凑数二级。
// 数值单位：`pct` = 百分比（0.02 = +2%）；`pp` = 百分点（0.005 = +0.5pp）；`specialty` = 专精系数（取最高不叠乘）。
// `dir: -1` 表示减向（省时 / 降需求）：数值按 `cap × (1 − e^(−raw/cap))` 取正幅度，再以负号生效。
// `softCap: true` → 统一软上限 `cap × (1 − e^(−raw/cap))`，`raw = 条数 × m`。
// `softCap: false` → 不走软上限：专精取最高、岗位同岗 3 条封顶（`maxStacks`）。

/** 17 个 tag（与 Step 3 表 B 同序） */
export const TRAIT_TAGS = ["体魄", "力量", "身法", "悟性", "心境", "胆气", "暴躁", "惰性", "贪婪", "偷盗", "嗜酒", "药道", "器道", "才艺", "气运", "情色", "狠辣"]

/**
 * 品质六档（金字塔权重 40/30/15/10/4/1），`useful` = 该品质的**有用二级**条数（1~6；其中核心 1 条必出）。
 * 凑数条数恒 = `TRAIT_ROLL_V2.fillerCount`（3 条，随一级固定绑定，非随机）。
 */
export const QUALITY_BANDS = [
  { key: 'gray', name: '灰', weight: 40, useful: 1 },
  { key: 'white', name: '白', weight: 30, useful: 2 },
  { key: 'green', name: '绿', weight: 15, useful: 3 },
  { key: 'blue', name: '蓝', weight: 10, useful: 4 },
  { key: 'purple', name: '紫', weight: 4, useful: 5 },
  { key: 'gold', name: '金', weight: 1, useful: 6 }
]

/**
 * v2 抽取口：全员（凡人与修士同池）`chance` 过门 → 品质 → 一级 → 核心 + 按主 tag 抽 → 该一级固定 3 条凑数。
 * **与灵根完全脱钩**（不再判 `hasRoot`、不再按灵根品质定条数）。
 */
export const TRAIT_ROLL_V2 = {
  chance: 0.1,
  fillerCount: 3,
  qualityBands: QUALITY_BANDS
}

/** 一级词条 64 条：`core` = 必出的核心二级（必对桂冈可用），`tag` = 主 tag，`source` = legacy 旧名 / original 原作 / new 新补 */
export const PRIMARY_TRAITS = [
  {"id": "p_f01", "code": "F01", "name": "皮糙肉厚", "tag": "体魄", "core": "u_final_damage_reduce", "source": "legacy", "fillers": ["k_001", "k_002", "k_003"]},
  {"id": "p_f02", "code": "F02", "name": "筋骨结实", "tag": "体魄", "core": "u_defense", "source": "legacy", "fillers": ["k_004", "k_005", "k_006"]},
  {"id": "p_f03", "code": "F03", "name": "铜皮铁骨", "tag": "体魄", "core": "u_crit_damage_reduce", "source": "legacy", "fillers": ["k_007", "k_008", "k_009"]},
  {"id": "p_f04", "code": "F04", "name": "筋骨天成", "tag": "体魄", "core": "u_max_health", "source": "legacy", "fillers": ["k_010", "k_011", "k_012"]},
  {"id": "p_f05", "code": "F05", "name": "体健", "tag": "体魄", "core": "u_stamina_cap", "source": "legacy", "fillers": ["k_013", "k_014", "k_015"]},
  {"id": "p_f06", "code": "F06", "name": "呼吸绵长", "tag": "体魄", "core": "u_sleep_restore", "source": "legacy", "fillers": ["k_016", "k_017", "k_018"]},
  {"id": "p_f07", "code": "F07", "name": "天生神力", "tag": "力量", "core": "u_damage", "source": "legacy", "fillers": ["k_019", "k_020", "k_021"]},
  {"id": "p_f08", "code": "F08", "name": "武曲临身", "tag": "力量", "core": "u_combat", "source": "legacy", "fillers": ["k_022", "k_023", "k_024"]},
  {"id": "p_f09", "code": "F09", "name": "超雄", "tag": "力量", "core": "u_combat_boost", "source": "original", "fillers": ["k_025", "k_026", "k_027"]},
  {"id": "p_f10", "code": "F10", "name": "眼疾手快", "tag": "身法", "core": "u_combo_rate", "source": "legacy", "fillers": ["k_028", "k_029", "k_030"]},
  {"id": "p_f11", "code": "F11", "name": "身法轻灵", "tag": "身法", "core": "u_art_movement", "source": "legacy", "fillers": ["k_031", "k_032", "k_033"]},
  {"id": "p_f12", "code": "F12", "name": "身轻如燕", "tag": "身法", "core": "u_speed", "source": "legacy", "fillers": ["k_034", "k_035", "k_036"]},
  {"id": "p_f13", "code": "F13", "name": "机敏", "tag": "身法", "core": "u_explore_speed", "source": "legacy", "fillers": ["k_037", "k_038", "k_039"]},
  {"id": "p_f14", "code": "F14", "name": "灵窍早开", "tag": "悟性", "core": "u_cultivation", "source": "legacy", "fillers": ["k_040", "k_041", "k_042"]},
  {"id": "p_f15", "code": "F15", "name": "一点就通", "tag": "悟性", "core": "u_art_mind", "source": "legacy", "fillers": ["k_043", "k_044", "k_045"]},
  {"id": "p_f16", "code": "F16", "name": "顿悟之资", "tag": "悟性", "core": "u_meditate", "source": "legacy", "fillers": ["k_046", "k_047", "k_048"]},
  {"id": "p_f17", "code": "F17", "name": "书呆子", "tag": "悟性", "core": "u_art_fragment", "source": "legacy", "fillers": ["k_049", "k_050", "k_051"]},
  {"id": "p_f18", "code": "F18", "name": "持之以恒", "tag": "悟性", "core": "u_cultivation", "source": "legacy", "fillers": ["k_052", "k_053", "k_054"]},
  {"id": "p_f19", "code": "F19", "name": "虚心受教", "tag": "悟性", "core": "u_art_spell", "source": "legacy", "fillers": ["k_055", "k_056", "k_057"]},
  {"id": "p_f20", "code": "F20", "name": "好问", "tag": "悟性", "core": "u_explore_art", "source": "legacy", "fillers": ["k_058", "k_059", "k_060"]},
  {"id": "p_f21", "code": "F21", "name": "晨修成习", "tag": "悟性", "core": "u_cultivation", "source": "legacy", "fillers": ["k_061", "k_062", "k_063"]},
  {"id": "p_f22", "code": "F22", "name": "晨昏诵经", "tag": "悟性", "core": "u_art_mind", "source": "legacy", "fillers": ["k_064", "k_065", "k_066"]},
  {"id": "p_f23", "code": "F23", "name": "勤勉", "tag": "悟性", "core": "u_art_focus", "source": "legacy", "fillers": ["k_067", "k_068", "k_069"]},
  {"id": "p_f24", "code": "F24", "name": "坐忘半日", "tag": "心境", "core": "u_meditate", "source": "legacy", "fillers": ["k_070", "k_071", "k_072"]},
  {"id": "p_f25", "code": "F25", "name": "灵台清明", "tag": "心境", "core": "u_art_mind", "source": "legacy", "fillers": ["k_073", "k_074", "k_075"]},
  {"id": "p_f26", "code": "F26", "name": "心如止水", "tag": "心境", "core": "u_stun_resist", "source": "legacy", "fillers": ["k_076", "k_077", "k_078"]},
  {"id": "p_f27", "code": "F27", "name": "敦厚", "tag": "心境", "core": "u_resistance_boost", "source": "legacy", "fillers": ["k_079", "k_080", "k_081"]},
  {"id": "p_f28", "code": "F28", "name": "过目不忘", "tag": "心境", "core": "u_art_fragment", "source": "legacy", "fillers": ["k_082", "k_083", "k_084"]},
  {"id": "p_f29", "code": "F29", "name": "先天灵脉", "tag": "心境", "core": "u_cultivation", "source": "legacy", "fillers": ["k_085", "k_086", "k_087"]},
  {"id": "p_f30", "code": "F30", "name": "气感敏锐", "tag": "心境", "core": "u_art_spell", "source": "legacy", "fillers": ["k_088", "k_089", "k_090"]},
  {"id": "p_f31", "code": "F31", "name": "天生道体", "tag": "心境", "core": "u_art_body", "source": "legacy", "fillers": ["k_091", "k_092", "k_093"]},
  {"id": "p_f32", "code": "F32", "name": "胆气过人", "tag": "胆气", "core": "u_explore_win", "source": "legacy", "fillers": ["k_094", "k_095", "k_096"]},
  {"id": "p_f33", "code": "F33", "name": "好勇斗狠", "tag": "胆气", "core": "u_counter_rate", "source": "legacy", "fillers": ["k_097", "k_098", "k_099"]},
  {"id": "p_f34", "code": "F34", "name": "杀伐果断", "tag": "狠辣", "core": "u_crit_rate", "source": "legacy", "fillers": ["k_100", "k_101", "k_102"]},
  {"id": "p_f35", "code": "F35", "name": "爱说大话", "tag": "暴躁", "core": "u_stun_rate", "source": "legacy", "fillers": ["k_103", "k_104", "k_105"]},
  {"id": "p_f36", "code": "F36", "name": "爱管闲事", "tag": "暴躁", "core": "u_estate_patrol", "source": "legacy", "fillers": ["k_106", "k_107", "k_108"]},
  {"id": "p_f37", "code": "F37", "name": "爱凑热闹", "tag": "暴躁", "core": "u_explore_rare", "source": "legacy", "fillers": ["k_109", "k_110", "k_111"]},
  {"id": "p_f38", "code": "F38", "name": "嗜睡如命", "tag": "惰性", "core": "u_sleep_restore", "source": "legacy", "fillers": ["k_112", "k_113", "k_114"]},
  {"id": "p_f39", "code": "F39", "name": "铁公鸡", "tag": "贪婪", "core": "u_shop_sell", "source": "legacy", "fillers": ["k_115", "k_116", "k_117"]},
  {"id": "p_f40", "code": "F40", "name": "性瘾", "tag": "情色", "core": "u_fertility", "source": "original", "fillers": ["k_118", "k_119", "k_120"]},
  {"id": "p_f41", "code": "F41", "name": "盗窃癖", "tag": "偷盗", "core": "u_explore_chest", "source": "original", "fillers": ["k_121", "k_122", "k_118"]},
  {"id": "p_f42", "code": "F42", "name": "好酒贪杯", "tag": "嗜酒", "core": "u_heal_boost", "source": "legacy", "fillers": ["k_123", "k_124", "k_125"]},
  {"id": "p_f43", "code": "F43", "name": "嘴馋", "tag": "嗜酒", "core": "u_estate_market", "source": "legacy", "fillers": ["k_126", "k_127", "k_128"]},
  {"id": "p_f44", "code": "F44", "name": "丹心妙手", "tag": "药道", "core": "u_art_feedback_alchemy", "source": "legacy", "fillers": ["k_129", "k_130", "k_131"]},
  {"id": "p_f45", "code": "F45", "name": "器心通明", "tag": "器道", "core": "u_art_feedback_forge", "source": "legacy", "fillers": ["k_132", "k_133", "k_134"]},
  {"id": "p_f46", "code": "F46", "name": "手巧", "tag": "器道", "core": "u_art_feedback_talisman", "source": "legacy", "fillers": ["k_135", "k_136", "k_137"]},
  {"id": "p_f47", "code": "F47", "name": "方寸棋圣", "tag": "才艺", "core": "u_meditate", "source": "legacy", "fillers": ["k_138", "k_139", "k_140"]},
  {"id": "p_f48", "code": "F48", "name": "牌桌常客", "tag": "才艺", "core": "u_shop_exchange", "source": "legacy", "fillers": ["k_141", "k_142", "k_143"]},
  {"id": "p_f49", "code": "F49", "name": "养鸟成痴", "tag": "才艺", "core": "u_pet_xp", "source": "legacy", "fillers": ["k_144", "k_145", "k_146"]},
  {"id": "p_f50", "code": "F50", "name": "种花成癖", "tag": "才艺", "core": "u_art_experience_alchemy", "source": "legacy", "fillers": ["k_147", "k_148", "k_149"]},
  {"id": "p_f51", "code": "F51", "name": "一手好菜", "tag": "才艺", "core": "u_heal_boost", "source": "legacy", "fillers": ["k_150", "k_151", "k_152"]},
  {"id": "p_f52", "code": "F52", "name": "猫狗成群", "tag": "才艺", "core": "u_pet_xp", "source": "legacy", "fillers": ["k_153", "k_154", "k_155"]},
  {"id": "p_f53", "code": "F53", "name": "琴心天成", "tag": "才艺", "core": "u_art_mind", "source": "legacy", "fillers": ["k_156", "k_157", "k_158"]},
  {"id": "p_f54", "code": "F54", "name": "经商奇才", "tag": "贪婪", "core": "u_shop_faction", "source": "legacy", "fillers": ["k_159", "k_160", "k_161"]},
  {"id": "p_f55", "code": "F55", "name": "术法灵性", "tag": "才艺", "core": "u_art_spell", "source": "legacy", "fillers": ["k_162", "k_163", "k_164"]},
  {"id": "p_f56", "code": "F56", "name": "福缘深厚", "tag": "气运", "core": "u_rogue_quality", "source": "legacy", "fillers": ["k_165", "k_166", "k_167"]},
  {"id": "p_f57", "code": "F57", "name": "受虐狂", "tag": "体魄", "core": "u_final_damage_reduce", "source": "new", "fillers": ["k_168", "k_169", "k_170"]},
  {"id": "p_f58", "code": "F58", "name": "嗜杀症", "tag": "狠辣", "core": "u_crit_damage", "source": "new", "fillers": ["k_171", "k_172", "k_173"]},
  {"id": "p_f59", "code": "F59", "name": "好色之徒", "tag": "情色", "core": "u_fertility", "source": "new", "fillers": ["k_174", "k_175", "k_176"]},
  {"id": "p_f60", "code": "F60", "name": "窥私癖", "tag": "偷盗", "core": "u_realm_chest", "source": "new", "fillers": ["k_177", "k_178", "k_179"]},
  {"id": "p_f61", "code": "F61", "name": "懒癌", "tag": "惰性", "core": "u_estate_autoart", "source": "new", "fillers": ["k_180", "k_181", "k_182"]},
  {"id": "p_f62", "code": "F62", "name": "财迷", "tag": "贪婪", "core": "u_estate_tax", "source": "new", "fillers": ["k_183", "k_184", "k_185"]},
  {"id": "p_f63", "code": "F63", "name": "醋坛子", "tag": "情色", "core": "u_shop_maiden", "source": "new", "fillers": ["k_186", "k_187", "k_188"]},
  {"id": "p_f64", "code": "F64", "name": "话痨", "tag": "暴躁", "core": "u_income_contribution", "source": "new", "fillers": ["k_189", "k_190", "k_191"]},
]

/** 有用二级 157 条（每级固定 1 条核心；`target`: gang 仅桂冈 / child 仅子嗣 / both 双；`cost`: A 现成字段 / B 需开乘区 / C 需改结构） */
export const SECONDARY_USEFUL = [
  {"id": "u_cultivation", "name": "修行加速", "channel": "u_cultivation", "tags": ["悟性", "心境"], "target": "both", "cost": "A", "capByRealm": {"qi": 2, "foundation": 4, "core": 7, "nascent": 10}, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_combat", "name": "战力加成", "channel": "u_combat", "tags": ["力量", "胆气"], "target": "both", "cost": "A", "capByRealm": {"qi": 2, "foundation": 4, "core": 7, "nascent": 10}, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_job_miner", "name": "矿工产出", "channel": "u_job_miner", "tags": ["体魄"], "target": "child", "cost": "A", "cap": 0.3, "m": 0.1, "unit": "pct", "dir": 1, "softCap": false, "maxStacks": 3, "jobId": "miner"},
  {"id": "u_job_caravan", "name": "商队产出", "channel": "u_job_caravan", "tags": ["贪婪"], "target": "child", "cost": "A", "cap": 0.3, "m": 0.1, "unit": "pct", "dir": 1, "softCap": false, "maxStacks": 3, "jobId": "caravan"},
  {"id": "u_job_farm", "name": "农事产出", "channel": "u_job_farm", "tags": ["体魄"], "target": "child", "cost": "A", "cap": 0.3, "m": 0.1, "unit": "pct", "dir": 1, "softCap": false, "maxStacks": 3, "jobId": "farmer"},
  {"id": "u_job_account", "name": "账房产出", "channel": "u_job_account", "tags": ["贪婪"], "target": "child", "cost": "A", "cap": 0.3, "m": 0.1, "unit": "pct", "dir": 1, "softCap": false, "maxStacks": 3, "jobId": "accountant"},
  {"id": "u_job_artisan", "name": "工匠产出", "channel": "u_job_artisan", "tags": ["器道", "才艺"], "target": "child", "cost": "A", "cap": 0.3, "m": 0.1, "unit": "pct", "dir": 1, "softCap": false, "maxStacks": 3, "jobId": "artisan"},
  {"id": "u_job_steward", "name": "管事产出", "channel": "u_job_steward", "tags": ["才艺"], "target": "child", "cost": "A", "cap": 0.3, "m": 0.1, "unit": "pct", "dir": 1, "softCap": false, "maxStacks": 3, "jobId": "steward"},
  {"id": "u_art_mind", "name": "心法熟练", "channel": "u_art_mind", "tags": ["悟性", "心境"], "target": "gang", "cost": "A", "cap": 1.0, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_spell", "name": "法术熟练", "channel": "u_art_spell", "tags": ["悟性", "才艺"], "target": "gang", "cost": "A", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_movement", "name": "身法熟练", "channel": "u_art_movement", "tags": ["身法"], "target": "gang", "cost": "A", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_vessel", "name": "器诀熟练", "channel": "u_art_vessel", "tags": ["器道", "悟性"], "target": "gang", "cost": "A", "cap": 1.0, "m": 0.04, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_body", "name": "炼体熟练", "channel": "u_art_body", "tags": ["体魄", "力量"], "target": "gang", "cost": "A", "cap": 1.0, "m": 0.04, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_spec_剑", "name": "剑专精", "channel": "u_spec_剑", "tags": ["力量", "狠辣"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "剑", "coef": 1.2}},
  {"id": "u_spec_刀", "name": "刀专精", "channel": "u_spec_刀", "tags": ["力量", "狠辣"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "刀", "coef": 1.2}},
  {"id": "u_spec_刺", "name": "刺专精", "channel": "u_spec_刺", "tags": ["力量"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "刺", "coef": 1.2}},
  {"id": "u_spec_匕", "name": "匕专精", "channel": "u_spec_匕", "tags": ["偷盗", "狠辣"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "匕", "coef": 1.2}},
  {"id": "u_spec_锤", "name": "锤专精", "channel": "u_spec_锤", "tags": ["力量", "体魄", "狠辣"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "锤", "coef": 1.2}},
  {"id": "u_spec_鞭", "name": "鞭专精", "channel": "u_spec_鞭", "tags": ["力量", "狠辣"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "鞭", "coef": 1.2}},
  {"id": "u_spec_矛", "name": "矛专精", "channel": "u_spec_矛", "tags": ["力量"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "矛", "coef": 1.2}},
  {"id": "u_spec_枪", "name": "枪专精", "channel": "u_spec_枪", "tags": ["力量", "狠辣"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "枪", "coef": 1.2}},
  {"id": "u_spec_棍", "name": "棍专精", "channel": "u_spec_棍", "tags": ["力量", "体魄"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "棍", "coef": 1.2}},
  {"id": "u_spec_戈", "name": "戈专精", "channel": "u_spec_戈", "tags": ["力量", "胆气"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "戈", "coef": 1.2}},
  {"id": "u_spec_盾", "name": "盾专精", "channel": "u_spec_盾", "tags": ["体魄"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "盾", "coef": 1.2}},
  {"id": "u_spec_牌", "name": "牌专精", "channel": "u_spec_牌", "tags": ["体魄", "胆气"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "牌", "coef": 1.2}},
  {"id": "u_spec_袍", "name": "袍专精", "channel": "u_spec_袍", "tags": ["体魄", "器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "袍", "coef": 1.2}},
  {"id": "u_spec_冠", "name": "冠专精", "channel": "u_spec_冠", "tags": ["体魄", "才艺"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "冠", "coef": 1.2}},
  {"id": "u_spec_簪", "name": "簪专精", "channel": "u_spec_簪", "tags": ["情色", "才艺"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "簪", "coef": 1.2}},
  {"id": "u_spec_伞", "name": "伞专精", "channel": "u_spec_伞", "tags": ["身法", "才艺"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "伞", "coef": 1.2}},
  {"id": "u_spec_弓", "name": "弓专精", "channel": "u_spec_弓", "tags": ["身法"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "弓", "coef": 1.2}},
  {"id": "u_spec_弩", "name": "弩专精", "channel": "u_spec_弩", "tags": ["身法"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "弩", "coef": 1.2}},
  {"id": "u_spec_镖", "name": "镖专精", "channel": "u_spec_镖", "tags": ["偷盗", "身法"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "镖", "coef": 1.2}},
  {"id": "u_spec_梭", "name": "梭专精", "channel": "u_spec_梭", "tags": ["身法"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "梭", "coef": 1.2}},
  {"id": "u_spec_索", "name": "索专精", "channel": "u_spec_索", "tags": ["身法", "偷盗"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "索", "coef": 1.2}},
  {"id": "u_spec_纸鸢", "name": "纸鸢专精", "channel": "u_spec_纸鸢", "tags": ["才艺", "气运"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "纸鸢", "coef": 1.2}},
  {"id": "u_spec_幡", "name": "幡专精", "channel": "u_spec_幡", "tags": ["器道", "胆气"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "幡", "coef": 1.2}},
  {"id": "u_spec_塔", "name": "塔专精", "channel": "u_spec_塔", "tags": ["器道", "体魄"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "塔", "coef": 1.2}},
  {"id": "u_spec_戒", "name": "戒专精", "channel": "u_spec_戒", "tags": ["器道", "悟性"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "戒", "coef": 1.2}},
  {"id": "u_spec_铃", "name": "铃专精", "channel": "u_spec_铃", "tags": ["器道", "才艺"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "铃", "coef": 1.2}},
  {"id": "u_spec_杖", "name": "杖专精", "channel": "u_spec_杖", "tags": ["器道", "力量"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "杖", "coef": 1.2}},
  {"id": "u_spec_镜", "name": "镜专精", "channel": "u_spec_镜", "tags": ["器道", "悟性"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "镜", "coef": 1.2}},
  {"id": "u_spec_舟", "name": "舟专精", "channel": "u_spec_舟", "tags": ["器道", "身法"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "舟", "coef": 1.2}},
  {"id": "u_spec_器", "name": "器专精", "channel": "u_spec_器", "tags": ["器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "器", "coef": 1.2}},
  {"id": "u_spec_袋", "name": "袋专精", "channel": "u_spec_袋", "tags": ["器道", "贪婪"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "袋", "coef": 1.2}},
  {"id": "u_spec_盘", "name": "盘专精", "channel": "u_spec_盘", "tags": ["才艺", "气运"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "盘", "coef": 1.2}},
  {"id": "u_spec_印", "name": "印专精", "channel": "u_spec_印", "tags": ["胆气", "器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "印", "coef": 1.2}},
  {"id": "u_spec_网", "name": "网专精", "channel": "u_spec_网", "tags": ["器道", "偷盗"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "网", "coef": 1.2}},
  {"id": "u_spec_简", "name": "简专精", "channel": "u_spec_简", "tags": ["悟性", "才艺"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "简", "coef": 1.2}},
  {"id": "u_spec_砚", "name": "砚专精", "channel": "u_spec_砚", "tags": ["才艺", "悟性"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "砚", "coef": 1.2}},
  {"id": "u_spec_丹炉", "name": "丹炉专精", "channel": "u_spec_丹炉", "tags": ["药道", "器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "丹炉", "coef": 1.2}},
  {"id": "u_spec_轮", "name": "轮专精", "channel": "u_spec_轮", "tags": ["力量", "器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "轮", "coef": 1.2}},
  {"id": "u_spec_环", "name": "环专精", "channel": "u_spec_环", "tags": ["才艺", "情色"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "环", "coef": 1.2}},
  {"id": "u_spec_钹", "name": "钹专精", "channel": "u_spec_钹", "tags": ["才艺"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "钹", "coef": 1.2}},
  {"id": "u_spec_棺", "name": "棺专精", "channel": "u_spec_棺", "tags": ["惰性", "气运"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "棺", "coef": 1.2}},
  {"id": "u_spec_拂尘", "name": "拂尘专精", "channel": "u_spec_拂尘", "tags": ["心境", "器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "拂尘", "coef": 1.2}},
  {"id": "u_spec_钵", "name": "钵专精", "channel": "u_spec_钵", "tags": ["药道", "器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "type", "key": "钵", "coef": 1.2}},
  {"id": "u_spec_group_melee", "name": "近战专精", "channel": "u_spec_group_melee", "tags": ["力量"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "group", "key": "近战", "coef": 1.1}},
  {"id": "u_spec_group_defense", "name": "防御专精", "channel": "u_spec_group_defense", "tags": ["体魄"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "group", "key": "防御", "coef": 1.1}},
  {"id": "u_spec_group_ranged", "name": "远程专精", "channel": "u_spec_group_ranged", "tags": ["身法"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "group", "key": "远程", "coef": 1.1}},
  {"id": "u_spec_group_treasure", "name": "法宝专精", "channel": "u_spec_group_treasure", "tags": ["器道"], "target": "both", "cost": "A", "unit": "specialty", "softCap": false, "cap": null, "m": null, "dir": 1, "specialty": {"kind": "group", "key": "法宝", "coef": 1.1}},
  {"id": "u_crit_rate", "name": "暴击率", "channel": "u_crit_rate", "tags": ["狠辣", "力量", "暴躁"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_crit_damage", "name": "暴击伤害", "channel": "u_crit_damage", "tags": ["狠辣", "暴躁", "胆气"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_combo_rate", "name": "连击率", "channel": "u_combo_rate", "tags": ["身法", "暴躁"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_counter_rate", "name": "反击率", "channel": "u_counter_rate", "tags": ["胆气", "力量", "暴躁"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_stun_rate", "name": "眩晕率", "channel": "u_stun_rate", "tags": ["暴躁", "胆气"], "target": "gang", "cost": "A", "cap": 0.1, "m": 0.003, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_dodge_rate", "name": "闪避率", "channel": "u_dodge_rate", "tags": ["身法", "偷盗"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_vampire_rate", "name": "吸血率", "channel": "u_vampire_rate", "tags": ["狠辣", "情色"], "target": "gang", "cost": "A", "cap": 0.15, "m": 0.003, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_crit_resist", "name": "抗暴击", "channel": "u_crit_resist", "tags": ["心境", "体魄"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_combo_resist", "name": "抗连击", "channel": "u_combo_resist", "tags": ["心境", "体魄"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_counter_resist", "name": "抗反击", "channel": "u_counter_resist", "tags": ["心境", "体魄"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_stun_resist", "name": "抗眩晕", "channel": "u_stun_resist", "tags": ["心境"], "target": "gang", "cost": "A", "cap": 0.15, "m": 0.003, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_dodge_resist", "name": "抗闪避", "channel": "u_dodge_resist", "tags": ["悟性"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_vampire_resist", "name": "抗吸血", "channel": "u_vampire_resist", "tags": ["体魄", "心境"], "target": "gang", "cost": "A", "cap": 0.15, "m": 0.003, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_heal_boost", "name": "治疗增强", "channel": "u_heal_boost", "tags": ["药道", "嗜酒", "情色"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_crit_damage_reduce", "name": "暴击减伤", "channel": "u_crit_damage_reduce", "tags": ["体魄"], "target": "gang", "cost": "A", "cap": 0.3, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_final_damage_boost", "name": "最终增伤", "channel": "u_final_damage_boost", "tags": ["力量", "狠辣", "暴躁"], "target": "gang", "cost": "A", "cap": 0.3, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_final_damage_reduce", "name": "最终减伤", "channel": "u_final_damage_reduce", "tags": ["体魄"], "target": "gang", "cost": "A", "cap": 0.3, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_combat_boost", "name": "战斗强化", "channel": "u_combat_boost", "tags": ["暴躁", "力量", "胆气"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_resistance_boost", "name": "抗性强化", "channel": "u_resistance_boost", "tags": ["体魄", "心境"], "target": "gang", "cost": "A", "cap": 0.2, "m": 0.005, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_max_health", "name": "生命上限", "channel": "u_max_health", "tags": ["体魄"], "target": "both", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_damage", "name": "攻击", "channel": "u_damage", "tags": ["力量", "暴躁"], "target": "both", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_defense", "name": "防御", "channel": "u_defense", "tags": ["体魄"], "target": "both", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_speed", "name": "速度", "channel": "u_speed", "tags": ["身法"], "target": "both", "cost": "A", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_potion_effect", "name": "丹药效果", "channel": "u_potion_effect", "tags": ["药道", "嗜酒"], "target": "both", "cost": "B", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_talisman_effect", "name": "符箓效果", "channel": "u_talisman_effect", "tags": ["器道", "才艺"], "target": "both", "cost": "B", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_array_effect", "name": "阵法效果", "channel": "u_array_effect", "tags": ["器道", "悟性"], "target": "both", "cost": "B", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_heal_pill_ratio", "name": "回血丹回复量", "channel": "u_heal_pill_ratio", "tags": ["药道", "嗜酒"], "target": "both", "cost": "B", "cap": 0.15, "m": 0.003, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_heal_pill_threshold", "name": "回血丹阈值", "channel": "u_heal_pill_threshold", "tags": ["药道", "嗜酒"], "target": "both", "cost": "A", "cap": 0.15, "m": 0.003, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_realm_spiritual", "name": "秘境灵石", "channel": "u_realm_spiritual", "tags": ["气运", "贪婪", "偷盗"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_realm_plants", "name": "秘境灵草", "channel": "u_realm_plants", "tags": ["药道", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_realm_refine", "name": "秘境炼器石", "channel": "u_realm_refine", "tags": ["器道", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_realm_fragment", "name": "秘境残页", "channel": "u_realm_fragment", "tags": ["悟性", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_realm_chest", "name": "秘境宝匣", "channel": "u_realm_chest", "tags": ["气运", "偷盗"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_realm_first_clear", "name": "首破奖励", "channel": "u_realm_first_clear", "tags": ["胆气", "气运", "暴躁"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_realm_sweep", "name": "扫荡收益", "channel": "u_realm_sweep", "tags": ["惰性", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_rogue_quality", "name": "肉鸽品质上移", "channel": "u_rogue_quality", "tags": ["气运"], "target": "gang", "cost": "B", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_rogue_extra_option", "name": "肉鸽多选一", "channel": "u_rogue_extra_option", "tags": ["气运", "悟性"], "target": "gang", "cost": "C", "cap": 0.2, "m": 0.004, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_explore_speed", "name": "探索效率", "channel": "u_explore_speed", "tags": ["身法", "偷盗"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": -1, "softCap": true},
  {"id": "u_explore_rare", "name": "稀有事件触发率", "channel": "u_explore_rare", "tags": ["气运", "偷盗"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_explore_high_tier", "name": "段内高阶概率", "channel": "u_explore_high_tier", "tags": ["气运", "悟性"], "target": "gang", "cost": "B", "cap": 0.1, "m": 0.002, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_explore_win", "name": "探索胜率", "channel": "u_explore_win", "tags": ["胆气", "力量", "暴躁"], "target": "gang", "cost": "B", "cap": 0.15, "m": 0.003, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_explore_reward", "name": "探索产出", "channel": "u_explore_reward", "tags": ["贪婪", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_explore_fragment", "name": "探索残页", "channel": "u_explore_fragment", "tags": ["悟性", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_explore_art", "name": "探索功法", "channel": "u_explore_art", "tags": ["悟性", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_explore_chest", "name": "探索宝匣", "channel": "u_explore_chest", "tags": ["偷盗", "气运"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_feedback_alchemy", "name": "炼丹反哺", "channel": "u_art_feedback_alchemy", "tags": ["药道", "悟性", "嗜酒"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_art_feedback_talisman", "name": "制符反哺", "channel": "u_art_feedback_talisman", "tags": ["器道", "悟性"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_art_feedback_array", "name": "炼阵反哺", "channel": "u_art_feedback_array", "tags": ["器道", "悟性"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_art_feedback_forge", "name": "炼器反哺", "channel": "u_art_feedback_forge", "tags": ["器道", "悟性"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_art_experience_alchemy", "name": "炼丹熟练经验", "channel": "u_art_experience_alchemy", "tags": ["药道", "悟性", "嗜酒"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_experience_talisman", "name": "制符熟练经验", "channel": "u_art_experience_talisman", "tags": ["器道", "悟性"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_experience_array", "name": "炼阵熟练经验", "channel": "u_art_experience_array", "tags": ["器道", "悟性"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_experience_forge", "name": "炼器熟练经验", "channel": "u_art_experience_forge", "tags": ["器道", "悟性"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_quality_alchemy", "name": "炼丹成色上移", "channel": "u_art_quality_alchemy", "tags": ["药道", "才艺"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_quality_talisman", "name": "制符成色上移", "channel": "u_art_quality_talisman", "tags": ["器道", "才艺"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_quality_array", "name": "炼阵成色上移", "channel": "u_art_quality_array", "tags": ["器道", "才艺"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_quality_forge", "name": "炼器成色上移", "channel": "u_art_quality_forge", "tags": ["器道", "才艺"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_save_alchemy", "name": "炼丹省料", "channel": "u_art_save_alchemy", "tags": ["药道", "贪婪"], "target": "gang", "cost": "C", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_save_talisman", "name": "制符省料", "channel": "u_art_save_talisman", "tags": ["器道", "贪婪"], "target": "gang", "cost": "C", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_save_array", "name": "炼阵省料", "channel": "u_art_save_array", "tags": ["器道", "贪婪"], "target": "gang", "cost": "C", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_save_forge", "name": "炼器省料", "channel": "u_art_save_forge", "tags": ["器道", "贪婪"], "target": "gang", "cost": "C", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_speedup_alchemy", "name": "炼丹耗时", "channel": "u_art_speedup_alchemy", "tags": ["药道", "惰性"], "target": "gang", "cost": "C", "cap": 0.4, "m": 0.008, "unit": "pct", "dir": -1, "softCap": true},
  {"id": "u_art_speedup_talisman", "name": "制符耗时", "channel": "u_art_speedup_talisman", "tags": ["器道", "惰性"], "target": "gang", "cost": "C", "cap": 0.4, "m": 0.008, "unit": "pct", "dir": -1, "softCap": true},
  {"id": "u_art_speedup_array", "name": "炼阵耗时", "channel": "u_art_speedup_array", "tags": ["器道", "惰性"], "target": "gang", "cost": "C", "cap": 0.4, "m": 0.008, "unit": "pct", "dir": -1, "softCap": true},
  {"id": "u_art_speedup_forge", "name": "炼器耗时", "channel": "u_art_speedup_forge", "tags": ["器道", "惰性"], "target": "gang", "cost": "C", "cap": 0.4, "m": 0.008, "unit": "pct", "dir": -1, "softCap": true},
  {"id": "u_art_yield_alchemy", "name": "炼丹单批产量", "channel": "u_art_yield_alchemy", "tags": ["药道", "贪婪"], "target": "gang", "cost": "C", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_yield_talisman", "name": "制符单批产量", "channel": "u_art_yield_talisman", "tags": ["器道", "贪婪"], "target": "gang", "cost": "C", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_yield_array", "name": "炼阵单批产量", "channel": "u_art_yield_array", "tags": ["器道", "贪婪"], "target": "gang", "cost": "C", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_yield_forge", "name": "炼器单批产量", "channel": "u_art_yield_forge", "tags": ["器道", "贪婪"], "target": "gang", "cost": "C", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_fragment", "name": "心得残页", "channel": "u_art_fragment", "tags": ["悟性", "才艺"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_focus", "name": "百艺精力", "channel": "u_art_focus", "tags": ["体魄"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_art_stamina", "name": "百艺体力", "channel": "u_art_stamina", "tags": ["体魄", "惰性", "情色"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_build", "name": "乡间建设进度", "channel": "u_estate_build", "tags": ["才艺", "体魄"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_produce", "name": "乡间生产效率", "channel": "u_estate_produce", "tags": ["贪婪", "才艺"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_autoart", "name": "自动百艺产量", "channel": "u_estate_autoart", "tags": ["惰性", "才艺"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_tax", "name": "封地税收", "channel": "u_estate_tax", "tags": ["贪婪"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_market", "name": "市集售价", "channel": "u_estate_market", "tags": ["贪婪", "才艺", "嗜酒"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_growth", "name": "村民增长", "channel": "u_estate_growth", "tags": ["情色", "贪婪"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_patrol", "name": "巡视效果", "channel": "u_estate_patrol", "tags": ["胆气"], "target": "gang", "cost": "B", "cap": 0.1, "m": 0.002, "unit": "pp", "dir": 1, "softCap": true},
  {"id": "u_estate_overflow", "name": "溢出回收价", "channel": "u_estate_overflow", "tags": ["贪婪", "偷盗"], "target": "gang", "cost": "A", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_estate_labor", "name": "徭役需求", "channel": "u_estate_labor", "tags": ["体魄", "胆气"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": -1, "softCap": true},
  {"id": "u_estate_storage", "name": "封地仓容", "channel": "u_estate_storage", "tags": ["贪婪"], "target": "gang", "cost": "A", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_shop_chest", "name": "宝匣折扣", "channel": "u_shop_chest", "tags": ["贪婪", "偷盗"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_shop_maiden", "name": "侍妾折扣", "channel": "u_shop_maiden", "tags": ["情色", "贪婪"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_shop_sell", "name": "回收价", "channel": "u_shop_sell", "tags": ["贪婪", "偷盗"], "target": "gang", "cost": "B", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_shop_exchange", "name": "换汇优惠", "channel": "u_shop_exchange", "tags": ["贪婪", "才艺", "偷盗"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_shop_faction", "name": "飞鹰阁价格", "channel": "u_shop_faction", "tags": ["贪婪", "才艺"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_income_salary", "name": "月俸", "channel": "u_income_salary", "tags": ["贪婪", "才艺", "嗜酒"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_income_contribution", "name": "贡献点获取", "channel": "u_income_contribution", "tags": ["胆气", "才艺"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_fertility", "name": "受孕率", "channel": "u_fertility", "tags": ["情色", "嗜酒"], "target": "gang", "cost": "B", "cap": 0.3, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_child_lifespan", "name": "子嗣寿元", "channel": "u_child_lifespan", "tags": ["体魄", "药道", "情色"], "target": "child", "cost": "B", "cap": 0.2, "m": 0.005, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_child_grow", "name": "子嗣成年提前", "channel": "u_child_grow", "tags": ["悟性", "情色"], "target": "child", "cost": "B", "cap": 0.2, "m": 0.003, "unit": "pct", "dir": -1, "softCap": true},
  {"id": "u_pet_xp", "name": "灵宠经验", "channel": "u_pet_xp", "tags": ["才艺"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_bath", "name": "药浴效率", "channel": "u_bath", "tags": ["药道", "嗜酒", "惰性"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_stamina_cap", "name": "体力上限", "channel": "u_stamina_cap", "tags": ["体魄", "嗜酒", "情色"], "target": "gang", "cost": "B", "cap": 0.5, "m": 0.01, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_sleep_restore", "name": "睡眠恢复", "channel": "u_sleep_restore", "tags": ["惰性", "嗜酒", "心境"], "target": "gang", "cost": "A", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
  {"id": "u_meditate", "name": "打坐效率", "channel": "u_meditate", "tags": ["心境", "悟性"], "target": "gang", "cost": "B", "cap": 1.0, "m": 0.02, "unit": "pct", "dir": 1, "softCap": true},
]

/** 凑数二级 160 条（纯展示；可被抢，抢来只入桂冈面板「仅展示」区） */
/** 凑数二级 192 条（64 一级 × 固定 3 条；属性式伪属性：属性 ± 整数（注脚）；纯展示、抢来只入「仅展示」区） */
export const SECONDARY_FILLER = [
  {"id": "k_001", "stat": "耐痛", "value": 20, "note": "此人极能忍痛", "name": "耐痛 +20（此人极能忍痛）"},
  {"id": "k_002", "stat": "抗打", "value": 10, "note": "此人经得起摔打", "name": "抗打 +10（此人经得起摔打）"},
  {"id": "k_003", "stat": "娇气", "value": -10, "note": "此人不惯受疼", "name": "娇气 −10（此人不惯受疼）"},
  {"id": "k_004", "stat": "筋骨", "value": 20, "note": "此人身骨强健", "name": "筋骨 +20（此人身骨强健）"},
  {"id": "k_005", "stat": "耐力", "value": 10, "note": "此人耐力颇佳", "name": "耐力 +10（此人耐力颇佳）"},
  {"id": "k_006", "stat": "灵敏", "value": -10, "note": "此人动作略笨", "name": "灵敏 −10（此人动作略笨）"},
  {"id": "k_007", "stat": "皮膜", "value": 20, "note": "此人皮膜坚韧", "name": "皮膜 +20（此人皮膜坚韧）"},
  {"id": "k_008", "stat": "关节", "value": 10, "note": "此人生得硬实", "name": "关节 +10（此人生得硬实）"},
  {"id": "k_009", "stat": "柔韧", "value": -10, "note": "此人筋骨偏僵", "name": "柔韧 −10（此人筋骨偏僵）"},
  {"id": "k_010", "stat": "根骨", "value": 20, "note": "此人根骨奇佳", "name": "根骨 +20（此人根骨奇佳）"},
  {"id": "k_011", "stat": "身量", "value": 10, "note": "此人身量高大", "name": "身量 +10（此人身量高大）"},
  {"id": "k_012", "stat": "灵巧", "value": -10, "note": "此人身形略板", "name": "灵巧 −10（此人身形略板）"},
  {"id": "k_013", "stat": "体质", "value": 10, "note": "此人体质颇健", "name": "体质 +10（此人体质颇健）"},
  {"id": "k_014", "stat": "气色", "value": 10, "note": "此人气色红润", "name": "气色 +10（此人气色红润）"},
  {"id": "k_015", "stat": "虚损", "value": -10, "note": "此人少有虚损", "name": "虚损 −10（此人少有虚损）"},
  {"id": "k_016", "stat": "气息", "value": 20, "note": "此人气息绵长", "name": "气息 +20（此人气息绵长）"},
  {"id": "k_017", "stat": "肺气", "value": 10, "note": "此人肺气充沛", "name": "肺气 +10（此人肺气充沛）"},
  {"id": "k_018", "stat": "气短", "value": -10, "note": "此人从无气短", "name": "气短 −10（此人从无气短）"},
  {"id": "k_019", "stat": "臂力", "value": 20, "note": "此人臂力惊人", "name": "臂力 +20（此人臂力惊人）"},
  {"id": "k_020", "stat": "蛮劲", "value": 10, "note": "此人一身蛮劲", "name": "蛮劲 +10（此人一身蛮劲）"},
  {"id": "k_021", "stat": "巧劲", "value": -10, "note": "此人拙于巧劲", "name": "巧劲 −10（此人拙于巧劲）"},
  {"id": "k_022", "stat": "武运", "value": 20, "note": "此人武运昌隆", "name": "武运 +20（此人武运昌隆）"},
  {"id": "k_023", "stat": "战意", "value": 10, "note": "此人战意昂扬", "name": "战意 +10（此人战意昂扬）"},
  {"id": "k_024", "stat": "谋略", "value": -10, "note": "此人不善谋划", "name": "谋略 −10（此人不善谋划）"},
  {"id": "k_025", "stat": "暴躁", "value": 50, "note": "有严重暴力倾向", "name": "暴躁 +50（有严重暴力倾向）"},
  {"id": "k_026", "stat": "自制", "value": -20, "note": "自制力较低", "name": "自制 −20（自制力较低）"},
  {"id": "k_027", "stat": "专注", "value": -20, "note": "专注能力较低", "name": "专注 −20（专注能力较低）"},
  {"id": "k_028", "stat": "眼力", "value": 20, "note": "此人目力极佳", "name": "眼力 +20（此人目力极佳）"},
  {"id": "k_029", "stat": "手速", "value": 10, "note": "此人手上极快", "name": "手速 +10（此人手上极快）"},
  {"id": "k_030", "stat": "耐性", "value": -10, "note": "此人耐不住性子", "name": "耐性 −10（此人耐不住性子）"},
  {"id": "k_031", "stat": "身手", "value": 20, "note": "此人身手轻灵", "name": "身手 +20（此人身手轻灵）"},
  {"id": "k_032", "stat": "平衡", "value": 10, "note": "此人下盘极稳", "name": "平衡 +10（此人下盘极稳）"},
  {"id": "k_033", "stat": "定力", "value": -10, "note": "此人闲不住", "name": "定力 −10（此人闲不住）"},
  {"id": "k_034", "stat": "轻盈", "value": 20, "note": "此人举止轻盈", "name": "轻盈 +20（此人举止轻盈）"},
  {"id": "k_035", "stat": "纵跃", "value": 10, "note": "此人纵跃如飞", "name": "纵跃 +10（此人纵跃如飞）"},
  {"id": "k_036", "stat": "沉稳", "value": -10, "note": "此人略显轻浮", "name": "沉稳 −10（此人略显轻浮）"},
  {"id": "k_037", "stat": "反应", "value": 20, "note": "此人反应极快", "name": "反应 +20（此人反应极快）"},
  {"id": "k_038", "stat": "机变", "value": 10, "note": "此人临机善变", "name": "机变 +10（此人临机善变）"},
  {"id": "k_039", "stat": "稳重", "value": -10, "note": "此人稍欠稳重", "name": "稳重 −10（此人稍欠稳重）"},
  {"id": "k_040", "stat": "灵觉", "value": 20, "note": "此人灵觉早开", "name": "灵觉 +20（此人灵觉早开）"},
  {"id": "k_041", "stat": "悟心", "value": 10, "note": "此人一点即透", "name": "悟心 +10（此人一点即透）"},
  {"id": "k_042", "stat": "懵懂", "value": -10, "note": "此人于人情世故懵懂", "name": "懵懂 −10（此人于人情世故懵懂）"},
  {"id": "k_043", "stat": "慧根", "value": 20, "note": "此人慧根深种", "name": "慧根 +20（此人慧根深种）"},
  {"id": "k_044", "stat": "领悟", "value": 10, "note": "此人闻一知十", "name": "领悟 +10（此人闻一知十）"},
  {"id": "k_045", "stat": "固执", "value": -10, "note": "此人想通便不肯改", "name": "固执 −10（此人想通便不肯改）"},
  {"id": "k_046", "stat": "灵光", "value": 20, "note": "此人常有灵光", "name": "灵光 +20（此人常有灵光）"},
  {"id": "k_047", "stat": "静气", "value": 10, "note": "此人能沉下心", "name": "静气 +10（此人能沉下心）"},
  {"id": "k_048", "stat": "躁气", "value": -10, "note": "此人易生浮躁", "name": "躁气 −10（此人易生浮躁）"},
  {"id": "k_049", "stat": "书卷", "value": 20, "note": "此人满腹书卷气", "name": "书卷 +20（此人满腹书卷气）"},
  {"id": "k_050", "stat": "记诵", "value": 10, "note": "此人记诵极强", "name": "记诵 +10（此人记诵极强）"},
  {"id": "k_051", "stat": "变通", "value": -10, "note": "此人不知变通", "name": "变通 −10（此人不知变通）"},
  {"id": "k_052", "stat": "耐心", "value": 10, "note": "此人颇有耐心", "name": "耐心 +10（此人颇有耐心）"},
  {"id": "k_053", "stat": "专注", "value": 10, "note": "此人做事专注", "name": "专注 +10（此人做事专注）"},
  {"id": "k_054", "stat": "毅力", "value": 10, "note": "此人持之以恒", "name": "毅力 +10（此人持之以恒）"},
  {"id": "k_055", "stat": "谦虚", "value": 10, "note": "此人谦逊好学", "name": "谦虚 +10（此人谦逊好学）"},
  {"id": "k_056", "stat": "胸襟", "value": 10, "note": "此人能容人言", "name": "胸襟 +10（此人能容人言）"},
  {"id": "k_057", "stat": "矜傲", "value": -10, "note": "此人偶有傲气", "name": "矜傲 −10（此人偶有傲气）"},
  {"id": "k_058", "stat": "求知", "value": 20, "note": "此人遇事好问", "name": "求知 +20（此人遇事好问）"},
  {"id": "k_059", "stat": "寻根", "value": 10, "note": "此人不弄明白不罢休", "name": "寻根 +10（此人不弄明白不罢休）"},
  {"id": "k_060", "stat": "面子", "value": -10, "note": "此人不顾脸面也要问清", "name": "面子 −10（此人不顾脸面也要问清）"},
  {"id": "k_061", "stat": "早起", "value": 20, "note": "此人天不亮就起", "name": "早起 +20（此人天不亮就起）"},
  {"id": "k_062", "stat": "自律", "value": 10, "note": "此人作息极准", "name": "自律 +10（此人作息极准）"},
  {"id": "k_063", "stat": "懒散", "value": -10, "note": "此人与懒散无缘", "name": "懒散 −10（此人与懒散无缘）"},
  {"id": "k_064", "stat": "恒心", "value": 20, "note": "此人日课不辍", "name": "恒心 +20（此人日课不辍）"},
  {"id": "k_065", "stat": "诵记", "value": 10, "note": "此人经文烂熟", "name": "诵记 +10（此人经文烂熟）"},
  {"id": "k_066", "stat": "玩心", "value": -10, "note": "此人少有余暇玩乐", "name": "玩心 −10（此人少有余暇玩乐）"},
  {"id": "k_067", "stat": "勤力", "value": 20, "note": "此人手脚不闲", "name": "勤力 +20（此人手脚不闲）"},
  {"id": "k_068", "stat": "耐劳", "value": 10, "note": "此人吃得起苦", "name": "耐劳 +10（此人吃得起苦）"},
  {"id": "k_069", "stat": "惰意", "value": -10, "note": "此人少有惰意", "name": "惰意 −10（此人少有惰意）"},
  {"id": "k_070", "stat": "静坐", "value": 20, "note": "此人一坐半日不动", "name": "静坐 +20（此人一坐半日不动）"},
  {"id": "k_071", "stat": "定力", "value": 10, "note": "此人心定如山", "name": "定力 +10（此人心定如山）"},
  {"id": "k_072", "stat": "浮念", "value": -10, "note": "此人心头少有浮念", "name": "浮念 −10（此人心头少有浮念）"},
  {"id": "k_073", "stat": "心境", "value": 20, "note": "此人灵台常清", "name": "心境 +20（此人灵台常清）"},
  {"id": "k_074", "stat": "灵明", "value": 10, "note": "此人灵明通透", "name": "灵明 +10（此人灵明通透）"},
  {"id": "k_075", "stat": "杂念", "value": -10, "note": "此人少有杂念", "name": "杂念 −10（此人少有杂念）"},
  {"id": "k_076", "stat": "心性", "value": 20, "note": "此人波澜不惊", "name": "心性 +20（此人波澜不惊）"},
  {"id": "k_077", "stat": "忍让", "value": 10, "note": "此人极能忍让", "name": "忍让 +10（此人极能忍让）"},
  {"id": "k_078", "stat": "争心", "value": -10, "note": "此人不喜与人争", "name": "争心 −10（此人不喜与人争）"},
  {"id": "k_079", "stat": "厚道", "value": 20, "note": "此人待人厚道", "name": "厚道 +20（此人待人厚道）"},
  {"id": "k_080", "stat": "实诚", "value": 10, "note": "此人从不说谎", "name": "实诚 +10（此人从不说谎）"},
  {"id": "k_081", "stat": "心机", "value": -10, "note": "此人没什么心眼", "name": "心机 −10（此人没什么心眼）"},
  {"id": "k_082", "stat": "记性", "value": 20, "note": "此人过目不忘", "name": "记性 +20（此人过目不忘）"},
  {"id": "k_083", "stat": "辨识", "value": 10, "note": "此人辨物极准", "name": "辨识 +10（此人辨物极准）"},
  {"id": "k_084", "stat": "糊涂", "value": -10, "note": "此人难得糊涂", "name": "糊涂 −10（此人难得糊涂）"},
  {"id": "k_085", "stat": "灵脉", "value": 20, "note": "此人天生灵脉", "name": "灵脉 +20（此人天生灵脉）"},
  {"id": "k_086", "stat": "气感", "value": 10, "note": "此人气感通透", "name": "气感 +10（此人气感通透）"},
  {"id": "k_087", "stat": "浊气", "value": -10, "note": "此人体内少浊气", "name": "浊气 −10（此人体内少浊气）"},
  {"id": "k_088", "stat": "感知", "value": 20, "note": "此人感知极灵", "name": "感知 +20（此人感知极灵）"},
  {"id": "k_089", "stat": "机觉", "value": 10, "note": "此人对气机极敏", "name": "机觉 +10（此人对气机极敏）"},
  {"id": "k_090", "stat": "迟钝", "value": -10, "note": "此人于气机不敏", "name": "迟钝 −10（此人于气机不敏）"},
  {"id": "k_091", "stat": "道骨", "value": 20, "note": "此人生具道骨", "name": "道骨 +20（此人生具道骨）"},
  {"id": "k_092", "stat": "清灵", "value": 10, "note": "此人体内清灵", "name": "清灵 +10（此人体内清灵）"},
  {"id": "k_093", "stat": "烟火", "value": -10, "note": "此人不近烟火", "name": "烟火 −10（此人不近烟火）"},
  {"id": "k_094", "stat": "胆量", "value": 20, "note": "此人胆大过人", "name": "胆量 +20（此人胆大过人）"},
  {"id": "k_095", "stat": "血性", "value": 10, "note": "此人一身血性", "name": "血性 +10（此人一身血性）"},
  {"id": "k_096", "stat": "畏怯", "value": -10, "note": "此人不知畏惧", "name": "畏怯 −10（此人不知畏惧）"},
  {"id": "k_097", "stat": "斗性", "value": 20, "note": "此人好勇斗狠", "name": "斗性 +20（此人好勇斗狠）"},
  {"id": "k_098", "stat": "狠劲", "value": 10, "note": "此人下手极狠", "name": "狠劲 +10（此人下手极狠）"},
  {"id": "k_099", "stat": "退让", "value": -10, "note": "此人从不肯退让", "name": "退让 −10（此人从不肯退让）"},
  {"id": "k_100", "stat": "决断", "value": 20, "note": "此人杀伐果断", "name": "决断 +20（此人杀伐果断）"},
  {"id": "k_101", "stat": "冷厉", "value": 10, "note": "此人神色冷厉", "name": "冷厉 +10（此人神色冷厉）"},
  {"id": "k_102", "stat": "犹豫", "value": -10, "note": "此人从不犹豫", "name": "犹豫 −10（此人从不犹豫）"},
  {"id": "k_103", "stat": "吹嘘", "value": 20, "note": "此人惯会夸口", "name": "吹嘘 +20（此人惯会夸口）"},
  {"id": "k_104", "stat": "自负", "value": 10, "note": "此人自信过头", "name": "自负 +10（此人自信过头）"},
  {"id": "k_105", "stat": "沉着", "value": -10, "note": "此人性子偏飘", "name": "沉着 −10（此人性子偏飘）"},
  {"id": "k_106", "stat": "热心", "value": 20, "note": "此人最爱张罗", "name": "热心 +20（此人最爱张罗）"},
  {"id": "k_107", "stat": "耳目", "value": 10, "note": "此人消息灵通", "name": "耳目 +10（此人消息灵通）"},
  {"id": "k_108", "stat": "分寸", "value": -10, "note": "此人不太懂分寸", "name": "分寸 −10（此人不太懂分寸）"},
  {"id": "k_109", "stat": "热闹", "value": 20, "note": "此人哪热闹往哪钻", "name": "热闹 +20（此人哪热闹往哪钻）"},
  {"id": "k_110", "stat": "好奇", "value": 10, "note": "此人见事就想看", "name": "好奇 +10（此人见事就想看）"},
  {"id": "k_111", "stat": "清静", "value": -10, "note": "此人耐不住清静", "name": "清静 −10（此人耐不住清静）"},
  {"id": "k_112", "stat": "睡意", "value": 20, "note": "此人沾枕即睡", "name": "睡意 +20（此人沾枕即睡）"},
  {"id": "k_113", "stat": "酣眠", "value": 10, "note": "此人睡相极沉", "name": "酣眠 +10（此人睡相极沉）"},
  {"id": "k_114", "stat": "清醒", "value": -10, "note": "此人常日上三竿", "name": "清醒 −10（此人常日上三竿）"},
  {"id": "k_115", "stat": "抠门", "value": 20, "note": "此人一毛不拔", "name": "抠门 +20（此人一毛不拔）"},
  {"id": "k_116", "stat": "节俭", "value": 10, "note": "此人节俭成性", "name": "节俭 +10（此人节俭成性）"},
  {"id": "k_117", "stat": "慷慨", "value": -10, "note": "此人最不慷慨", "name": "慷慨 −10（此人最不慷慨）"},
  {"id": "k_118", "stat": "自制", "value": -10, "note": "此人缺乏自制力", "name": "自制 −10（此人缺乏自制力）"},
  {"id": "k_119", "stat": "贪婪", "value": 10, "note": "此人颇为贪婪", "name": "贪婪 +10（此人颇为贪婪）"},
  {"id": "k_120", "stat": "专注", "value": -10, "note": "此人常走神", "name": "专注 −10（此人常走神）"},
  {"id": "k_121", "stat": "偷盗倾向", "value": 10, "note": "天生的小偷", "name": "偷盗倾向 +10（天生的小偷）"},
  {"id": "k_122", "stat": "被侦测范围", "value": -10, "note": "此人更难被人察觉", "name": "被侦测范围 −10（此人更难被人察觉）"},
  {"id": "k_123", "stat": "酒量", "value": 20, "note": "此人千杯不醉", "name": "酒量 +20（此人千杯不醉）"},
  {"id": "k_124", "stat": "酒瘾", "value": 10, "note": "此人无酒不欢", "name": "酒瘾 +10（此人无酒不欢）"},
  {"id": "k_125", "stat": "酒品", "value": -10, "note": "此人喝多就闹", "name": "酒品 −10（此人喝多就闹）"},
  {"id": "k_126", "stat": "食欲", "value": 20, "note": "此人见吃就走不动", "name": "食欲 +20（此人见吃就走不动）"},
  {"id": "k_127", "stat": "口舌", "value": 10, "note": "此人极会品吃", "name": "口舌 +10（此人极会品吃）"},
  {"id": "k_128", "stat": "克制", "value": -10, "note": "此人嘴上没个把门", "name": "克制 −10（此人嘴上没个把门）"},
  {"id": "k_129", "stat": "药感", "value": 20, "note": "此人辨药极准", "name": "药感 +20（此人辨药极准）"},
  {"id": "k_130", "stat": "手稳", "value": 10, "note": "此人手上极稳", "name": "手稳 +10（此人手上极稳）"},
  {"id": "k_131", "stat": "粗心", "value": -10, "note": "此人偶尔粗心", "name": "粗心 −10（此人偶尔粗心）"},
  {"id": "k_132", "stat": "器感", "value": 20, "note": "此人通晓器物", "name": "器感 +20（此人通晓器物）"},
  {"id": "k_133", "stat": "巧思", "value": 10, "note": "此人多有巧思", "name": "巧思 +10（此人多有巧思）"},
  {"id": "k_134", "stat": "急躁", "value": -10, "note": "此人成器心切", "name": "急躁 −10（此人成器心切）"},
  {"id": "k_135", "stat": "手技", "value": 20, "note": "此人十指极巧", "name": "手技 +20（此人十指极巧）"},
  {"id": "k_136", "stat": "细工", "value": 10, "note": "此人耐得住细活", "name": "细工 +10（此人耐得住细活）"},
  {"id": "k_137", "stat": "蛮力", "value": -10, "note": "此人不擅粗活", "name": "蛮力 −10（此人不擅粗活）"},
  {"id": "k_138", "stat": "棋力", "value": 20, "note": "此人棋艺超群", "name": "棋力 +20（此人棋艺超群）"},
  {"id": "k_139", "stat": "算路", "value": 10, "note": "此人算路深远", "name": "算路 +10（此人算路深远）"},
  {"id": "k_140", "stat": "棋品", "value": -10, "note": "此人输了容易摔子", "name": "棋品 −10（此人输了容易摔子）"},
  {"id": "k_141", "stat": "牌运", "value": 20, "note": "此人手气常旺", "name": "牌运 +20（此人手气常旺）"},
  {"id": "k_142", "stat": "赌性", "value": 10, "note": "此人一上桌就收不住", "name": "赌性 +10（此人一上桌就收不住）"},
  {"id": "k_143", "stat": "收手", "value": -10, "note": "此人总不肯收手", "name": "收手 −10（此人总不肯收手）"},
  {"id": "k_144", "stat": "鸟缘", "value": 20, "note": "此人养鸟极有灵性", "name": "鸟缘 +20（此人养鸟极有灵性）"},
  {"id": "k_145", "stat": "鸟性", "value": 10, "note": "此人深谙鸟性", "name": "鸟性 +10（此人深谙鸟性）"},
  {"id": "k_146", "stat": "正事", "value": -10, "note": "此人一逗鸟就忘了正事", "name": "正事 −10（此人一逗鸟就忘了正事）"},
  {"id": "k_147", "stat": "花缘", "value": 20, "note": "此人侍花极有心得", "name": "花缘 +20（此人侍花极有心得）"},
  {"id": "k_148", "stat": "园艺", "value": 10, "note": "此人莳弄花草有心得", "name": "园艺 +10（此人莳弄花草有心得）"},
  {"id": "k_149", "stat": "洁净", "value": -10, "note": "此人不怕衣裳沾泥", "name": "洁净 −10（此人不怕衣裳沾泥）"},
  {"id": "k_150", "stat": "厨艺", "value": 20, "note": "此人做得一手好菜", "name": "厨艺 +20（此人做得一手好菜）"},
  {"id": "k_151", "stat": "刀工", "value": 10, "note": "此人刀工利落", "name": "刀工 +10（此人刀工利落）"},
  {"id": "k_152", "stat": "清淡", "value": -10, "note": "此人做菜重油重盐", "name": "清淡 −10（此人做菜重油重盐）"},
  {"id": "k_153", "stat": "兽缘", "value": 20, "note": "此人天生招猫狗亲近", "name": "兽缘 +20（此人天生招猫狗亲近）"},
  {"id": "k_154", "stat": "驯养", "value": 10, "note": "此人照看猫狗极有耐性", "name": "驯养 +10（此人照看猫狗极有耐性）"},
  {"id": "k_155", "stat": "安宁", "value": -10, "note": "此人屋中难有安宁", "name": "安宁 −10（此人屋中难有安宁）"},
  {"id": "k_156", "stat": "音律", "value": 20, "note": "此人天生通音律", "name": "音律 +20（此人天生通音律）"},
  {"id": "k_157", "stat": "琴艺", "value": 10, "note": "此人琴艺出众", "name": "琴艺 +10（此人琴艺出众）"},
  {"id": "k_158", "stat": "俗务", "value": -10, "note": "此人于俗务不甚上心", "name": "俗务 −10（此人于俗务不甚上心）"},
  {"id": "k_159", "stat": "商感", "value": 20, "note": "此人天生会做生意", "name": "商感 +20（此人天生会做生意）"},
  {"id": "k_160", "stat": "算盘", "value": 10, "note": "此人账算得极清", "name": "算盘 +10（此人账算得极清）"},
  {"id": "k_161", "stat": "情面", "value": -10, "note": "此人做生意不太讲情面", "name": "情面 −10（此人做生意不太讲情面）"},
  {"id": "k_162", "stat": "术感", "value": 20, "note": "此人于术法一通百通", "name": "术感 +20（此人于术法一通百通）"},
  {"id": "k_163", "stat": "灵性", "value": 10, "note": "此人性灵通透", "name": "灵性 +10（此人性灵通透）"},
  {"id": "k_164", "stat": "拘泥", "value": -10, "note": "此人不肯拘泥旧法", "name": "拘泥 −10（此人不肯拘泥旧法）"},
  {"id": "k_165", "stat": "福缘", "value": 20, "note": "此人福缘深厚", "name": "福缘 +20（此人福缘深厚）"},
  {"id": "k_166", "stat": "运气", "value": 10, "note": "此人运气向来不差", "name": "运气 +10（此人运气向来不差）"},
  {"id": "k_167", "stat": "灾劫", "value": -10, "note": "此人少有灾劫近身", "name": "灾劫 −10（此人少有灾劫近身）"},
  {"id": "k_168", "stat": "痛感", "value": 20, "note": "此人越痛越痛快", "name": "痛感 +20（此人越痛越痛快）"},
  {"id": "k_169", "stat": "受气", "value": 10, "note": "此人挨骂反觉舒坦", "name": "受气 +10（此人挨骂反觉舒坦）"},
  {"id": "k_170", "stat": "反抗", "value": -10, "note": "此人挨打从不还手", "name": "反抗 −10（此人挨打从不还手）"},
  {"id": "k_171", "stat": "凶性", "value": 50, "note": "此人有严重杀性", "name": "凶性 +50（此人有严重杀性）"},
  {"id": "k_172", "stat": "克制", "value": -20, "note": "此人杀性一起便压不住", "name": "克制 −20（此人杀性一起便压不住）"},
  {"id": "k_173", "stat": "恻隐", "value": -20, "note": "此人毫无恻隐之心", "name": "恻隐 −20（此人毫无恻隐之心）"},
  {"id": "k_174", "stat": "色欲", "value": 20, "note": "此人见色就走不动", "name": "色欲 +20（此人见色就走不动）"},
  {"id": "k_175", "stat": "定心", "value": -10, "note": "此人定不住心", "name": "定心 −10（此人定不住心）"},
  {"id": "k_176", "stat": "风评", "value": -10, "note": "此人风评不佳", "name": "风评 −10（此人风评不佳）"},
  {"id": "k_177", "stat": "窥探", "value": 20, "note": "此人最爱打听别家私事", "name": "窥探 +20（此人最爱打听别家私事）"},
  {"id": "k_178", "stat": "隐蔽", "value": 10, "note": "此人窥探时极难被察觉", "name": "隐蔽 +10（此人窥探时极难被察觉）"},
  {"id": "k_179", "stat": "体面", "value": -10, "note": "此人惯做不体面的事", "name": "体面 −10（此人惯做不体面的事）"},
  {"id": "k_180", "stat": "惰性", "value": 20, "note": "此人能躺着绝不坐着", "name": "惰性 +20（此人能躺着绝不坐着）"},
  {"id": "k_181", "stat": "安逸", "value": 20, "note": "此人最贪安逸", "name": "安逸 +20（此人最贪安逸）"},
  {"id": "k_182", "stat": "勤快", "value": -20, "note": "此人四体不勤", "name": "勤快 −20（此人四体不勤）"},
  {"id": "k_183", "stat": "守财", "value": 20, "note": "此人见钱眼开", "name": "守财 +20（此人见钱眼开）"},
  {"id": "k_184", "stat": "盘算", "value": 10, "note": "此人钱账算得精细", "name": "盘算 +10（此人钱账算得精细）"},
  {"id": "k_185", "stat": "大方", "value": -10, "note": "此人一文钱都嫌多", "name": "大方 −10（此人一文钱都嫌多）"},
  {"id": "k_186", "stat": "占有欲", "value": 20, "note": "此人最见不得亲近别人", "name": "占有欲 +20（此人最见不得亲近别人）"},
  {"id": "k_187", "stat": "疑心", "value": 10, "note": "此人爱猜疑", "name": "疑心 +10（此人爱猜疑）"},
  {"id": "k_188", "stat": "大度", "value": -10, "note": "此人心眼不宽", "name": "大度 −10（此人心眼不宽）"},
  {"id": "k_189", "stat": "话多", "value": 20, "note": "此人一张嘴停不下来", "name": "话多 +20（此人一张嘴停不下来）"},
  {"id": "k_190", "stat": "八卦", "value": 10, "note": "此人最爱打听闲话", "name": "八卦 +10（此人最爱打听闲话）"},
  {"id": "k_191", "stat": "沉默", "value": -10, "note": "此人最不耐沉默", "name": "沉默 −10（此人最不耐沉默）"},
]

// ---------- 派生索引（只读） ----------

export const PRIMARY_BY_ID = Object.fromEntries(PRIMARY_TRAITS.map(t => [t.id, t]))
export const USEFUL_BY_ID = Object.fromEntries(SECONDARY_USEFUL.map(t => [t.id, t]))
export const FILLER_BY_ID = Object.fromEntries(SECONDARY_FILLER.map(t => [t.id, t]))
export const FILLERS_BY_PRIMARY = Object.fromEntries(PRIMARY_TRAITS.map(p => [p.id, p.fillers.map(id => FILLER_BY_ID[id])]))
export const QUALITY_BAND_BY_KEY = Object.fromEntries(QUALITY_BANDS.map(b => [b.key, b]))

/** tag → 含该 tag 的有用二级 id 列表（供按主 tag 抽池；排除核心在抽取时做） */
export const USEFUL_BY_TAG = Object.fromEntries(
  TRAIT_TAGS.map(tag => [tag, SECONDARY_USEFUL.filter(s => s.tags.includes(tag)).map(s => s.id)])
)

/** 通道注册表：channel → { unit, softCap, cap, capByRealm, m, dir, maxStacks } */
export const TRAIT_CHANNELS = Object.fromEntries(
  SECONDARY_USEFUL.map(({ id, channel, unit, softCap, cap, capByRealm, m, dir, maxStacks }) => [
    channel,
    { id, unit, softCap, cap, capByRealm, m, dir, ...(maxStacks ? { maxStacks } : {}) }
  ])
)

/**
 * 战斗百分比通道 → 战斗属性字段（M4 第 2 批，2026-12-24）。
 * 19 条 `u_*`（`unit: 'pp'`，A 级）与 `secretRealm.js` 的 `PERCENT_FIELDS` 一一对应；
 * 数值已是小数（0.005 = +0.5pp），直接与 `combatAttributes` / `combatResistance` /
 * `specialAttributes` 同名字段相加（不另起单位换算）。
 */
export const COMBAT_RATE_CHANNEL_MAP = {
  critRate: 'u_crit_rate',
  critDamageBoost: 'u_crit_damage',
  comboRate: 'u_combo_rate',
  counterRate: 'u_counter_rate',
  stunRate: 'u_stun_rate',
  dodgeRate: 'u_dodge_rate',
  vampireRate: 'u_vampire_rate',
  critResist: 'u_crit_resist',
  comboResist: 'u_combo_resist',
  counterResist: 'u_counter_resist',
  stunResist: 'u_stun_resist',
  dodgeResist: 'u_dodge_resist',
  vampireResist: 'u_vampire_resist',
  healBoost: 'u_heal_boost',
  critDamageReduce: 'u_crit_damage_reduce',
  finalDamageBoost: 'u_final_damage_boost',
  finalDamageReduce: 'u_final_damage_reduce',
  combatBoost: 'u_combat_boost',
  resistanceBoost: 'u_resistance_boost'
}

/**
 * 功法类别 → 桂冈词条通道（M4 第 3 批，2026-12-24）。
 * 键 = `cultivationData` 功法数据的 `category` 字段；5 条通道均为 A 级
 * （`softCap: true`、cap +100%、单条 1%/2%/4%），按桂冈大境界取 cap 后乘在对应类别的熟练度获取上。
 */
export const ART_CATEGORY_CHANNEL_MAP = {
  心法: 'u_art_mind',
  法术: 'u_art_spell',
  身法: 'u_art_movement',
  器诀: 'u_art_vessel',
  炼体: 'u_art_body'
}

/**
 * 四艺 → 「道法万物」反哺通道（M4 第 4 批，2026-12-24）。
 * 键 = `plugins/arts.js` 的 `ARTS`；4 条均为 A 级 pp（单条 +1pp、cap +50pp，按桂冈大境界取 cap），
 * 直接加在 `proficiencyOf().feedback` 档位上，逐轮 / 周批结 / 离线日模板三处同口径。
 */
export const ART_FEEDBACK_CHANNEL_MAP = {
  alchemy: 'u_art_feedback_alchemy',
  talisman: 'u_art_feedback_talisman',
  array: 'u_art_feedback_array',
  forge: 'u_art_feedback_forge'
}

/**
 * 词条 v2 · M4 第 7 批：四艺 B 级两组通道（熟练经验 / 成色上移），各 4 条；
 * 均为 B 级 pct 软上限（经验 cap +100% / m +2%，成色 cap +30% / m +0.5%），
 * 按桂冈大境界取 cap；心得残页 `u_art_fragment` 为公共 B 级（cap +100% / m +2%）。
 * 键 = `plugins/arts.js` 的 `ARTS`。
 */
export const ART_EXPERIENCE_CHANNEL_MAP = {
  alchemy: 'u_art_experience_alchemy',
  talisman: 'u_art_experience_talisman',
  array: 'u_art_experience_array',
  forge: 'u_art_experience_forge'
}

export const ART_QUALITY_CHANNEL_MAP = {
  alchemy: 'u_art_quality_alchemy',
  talisman: 'u_art_quality_talisman',
  array: 'u_art_quality_array',
  forge: 'u_art_quality_forge'
}

export const ART_FRAGMENT_CHANNEL = 'u_art_fragment'
