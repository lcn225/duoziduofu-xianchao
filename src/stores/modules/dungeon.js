// 秘境（Dungeon）统计与设置
export const state = () => ({
  dungeonDifficulty: 1, // 难度选择
  dungeonHighestFloor: 0, // 最高通关层数
  dungeonHighestFloor_2: 0, // 难度2最高层
  dungeonHighestFloor_5: 0, // 难度5最高层
  dungeonHighestFloor_10: 0, // 难度10最高层
  dungeonHighestFloor_100: 0, // 难度100最高层
  dungeonLastFailedFloor: 0, // 最后失败层数
  dungeonTotalRuns: 0, // 总探索次数
  dungeonBossKills: 0, // 大 Boss（每 50 层首领）击杀数（2026-12-26 #55 起只计 bigBoss）
  dungeonEliteKills: 0, // 精英（每 5 层守关者）击杀数（2026-12-26 #55 起只计 boss 层）
  dungeonTotalKills: 0, // 总击杀数（含精英 / 首领）
  dungeonDeathCount: 0, // 死亡次数
  dungeonTotalRewards: 0, // 获得奖励次数
  dungeonStreakKills: 0 // 连续通关次数（#55 起成就不再引用；字段保留给老档）
})

export const getters = {}

export const actions = {}
