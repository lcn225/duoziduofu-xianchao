// 落盘失败的**会话态**（L07 §3.11，2026-12-10）。
//
// 为什么放在模块闭包里、不进 Pinia：
//   · 它只对**当前会话**有意义（刷新后重试一次才知道还坏不坏），进 state 就会被
//     `persistSnapshot` 写进存档，反而多一个要迁移的字段；
//   · 读它的只有 App.vue 顶部那条横幅，一个 reactive 对象足够。
//
// 用法：`persistSnapshot` 写盘抛错时 `markSaveFailed()`；成功落盘时 `clearSaveFailed()`。
// 横幅是**第 2 档**（横幅），不弹窗、不暂停时钟 —— 写盘失败时游戏本身还能继续玩，
// 只是这一段进度没落地，玩家需要知道去清理空间 / 导出存档。
import { reactive } from 'vue'

export const saveStatus = reactive({
  failed: false,
  /** 最近一次失败原因（只用于文案兜底，不展示堆栈） */
  reason: ''
})

export const markSaveFailed = reason => {
  saveStatus.failed = true
  saveStatus.reason = String(reason || '').slice(0, 120)
}

export const clearSaveFailed = () => {
  saveStatus.failed = false
  saveStatus.reason = ''
}
