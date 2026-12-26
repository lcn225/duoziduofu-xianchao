<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题取消；最外层无边框卡片去掉，页签与状态卡同缩进。 -->
    <n-layout-content>
        <n-tabs type="line" class="achievement-tabs">
          <n-tab-pane
            v-for="category in achievementCategories"
            :key="category.key"
            :name="category.key"
            :tab="category.name"
          >
            <n-space vertical>
              <n-grid :cols="2" :x-gap="12" :y-gap="8">
                <n-grid-item v-for="achievement in category.achievements" :key="achievement.id">
                  <n-card
                    :class="{ completed: isAchievementCompleted(achievement.id) }"
                    size="small"
                    hoverable
                    @click="showAchievementDetails(achievement)"
                  >
                    <template #header>
                      <n-space justify="space-between" align="center">
                        <span>{{ achievement.name }}</span>
                        <n-tag :type="isAchievementCompleted(achievement.id) ? 'success' : 'default'">
                          {{ isAchievementCompleted(achievement.id) ? '已完成' : '未完成' }}
                        </n-tag>
                      </n-space>
                    </template>
                    <p>{{ achievement.description }}</p>
                    <n-progress
                      type="line"
                      :percentage="getProgress(achievement)"
                      :color="isAchievementCompleted(achievement.id) ? '#18a058' : '#2080f0'"
                      :height="8"
                      :border-radius="4"
                      :show-indicator="true"
                    />
                  </n-card>
                </n-grid-item>
              </n-grid>
            </n-space>
          </n-tab-pane>
        </n-tabs>
    </n-layout-content>
  </n-layout>
</template>

<script setup>
  import { usePlayerStore } from '../stores/player'
  import {
    achievements,
    getAchievementProgress,
    ACHIEVEMENT_CATEGORY_NAMES
  } from '../plugins/achievements'
  import { onMounted } from 'vue'
  import { useMessage } from 'naive-ui'

  const playerStore = usePlayerStore()
  const message = useMessage()

  // 成就检查已改为日结 / 读档 / 关键事件后的统一入口（#55）；
  // 成就页挂载时只留兜底：调一次统一入口并提示本次新完成的条目（不再逐条写盘）。
  onMounted(() => {
    const newlyCompleted = playerStore.checkAchievementsNow?.({ notify: false }) || []
    newlyCompleted.forEach(achievement => {
      message.success(`恭喜解锁新成就：${achievement.name}！\n\n${achievement.description}`, { duration: 3000 })
    })
  })

  // 获取所有成就类别（显示名统一从 achievements.js 取；过滤已废弃成就）
  const achievementCategories = Object.entries(achievements).map(([key, value]) => ({
    key,
    name: ACHIEVEMENT_CATEGORY_NAMES[key] || '其他成就',
    achievements: value.filter(a => !a.deprecated)
  }))

  // 检查成就是否完成
  const isAchievementCompleted = achievementId => {
    return (playerStore.completedAchievements || []).includes(achievementId)
  }

  // 显示成就详情（2026-10-21 起成就不再发奖励，只展示名称与描述）
  const showAchievementDetails = achievement => {
    message.info(`${achievement.name}\n\n${achievement.description}`, { duration: 5000 })
  }

  // 获取成就进度
  const getProgress = achievement => {
    try {
      const progress = getAchievementProgress(playerStore, achievement)
      return Number.isFinite(progress) ? Math.min(100, Math.max(0, Math.round(progress))) : 0
    } catch (error) {
      console.error('成就进度报错:', error)
      return 0
    }
  }
</script>

<style scoped>
  /* 页签条与状态卡同缩进 16px（UI 视觉规范 §1.3） */
  .achievement-tabs :deep(.n-tabs-nav) {
    padding-left: 16px;
  }

  .completed {
    background-color: rgba(24, 160, 88, 0.1);
  }
</style>
