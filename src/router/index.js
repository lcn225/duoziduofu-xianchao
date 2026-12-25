import { createRouter, createWebHashHistory } from 'vue-router'
import { usePlayerStore } from '../stores/player'
import Day from '../views/Day.vue'
import Cultivation from '../views/Cultivation.vue'
import Inventory from '../views/Inventory.vue'
import Exploration from '../views/Exploration.vue'
import Achievements from '../views/Achievements.vue'
import Settings from '../views/Settings.vue'
import GM from '../views/GM.vue'
import Arts from '../views/Arts.vue'
import Dungeon from '../views/Dungeon.vue'
import Shop from '../views/Shop.vue'
import InnerCourt from '../views/InnerCourt.vue'
import Estate from '../views/Estate.vue'
import Faction from '../views/Faction.vue'
import Endgame from '../views/Endgame.vue'

const routes = [
  {
    // 「桂冈的一天」是主界面（P10），观战页。时间在所有页面都持续走；
    // 玩家需要时点顶栏小标签手动暂停（2026-12-24 起不再按路由自动暂停）。
    path: '/',
    name: 'Day',
    component: Day
  },
  {
    path: '/cultivation',
    name: 'Cultivation',
    component: Cultivation
  },
  {
    path: '/inventory',
    name: 'Inventory',
    component: Inventory
  },
  {
    path: '/exploration',
    name: 'Exploration',
    component: Exploration
  },
  {
    path: '/achievements',
    name: 'Achievements',
    component: Achievements
  },
  {
    path: '/settings',
    name: 'Settings',
    component: Settings
  },
  {
    path: '/gm',
    name: 'gm',
    component: GM,
    beforeEnter: (to, from, next) => {
      const playerStore = usePlayerStore()
      if (!playerStore.isGMMode) {
        next('/cultivation')
      } else {
        next()
      }
    }
  },
  {
    // 百艺（B11-a2，2026-11-07）：四艺配方图鉴 / 排班 / 材料锁。
    // 观战页，时间照常推进（2026-12-24 起所有页面都不再自动暂停）。
    path: '/arts',
    name: 'Arts',
    component: Arts
  },
  {
    // 旧「炼丹」页已并入百艺（B11-a2）；老书签 / 旧入口跳过去，别留 404
    path: '/alchemy',
    redirect: '/arts'
  },
  {
    path: '/dungeon',
    name: 'Dungeon',
    component: Dungeon
  },
  {
    // 郑家宝阁（P17）：替代已删除的抽奖页。抽奖池作废，改「宝箱 + 商店」。
    path: '/shop',
    name: 'Shop',
    component: Shop
  },
  {
    // 路径首段 'innercourt'（路由键；观战页，时间照常推进）
    path: '/innercourt',
    name: 'InnerCourt',
    component: InnerCourt
  },
  {
    // 模块四 · 封地（B3）：「乡间建设」。观战页，时间照常推进。
    path: '/estate',
    name: 'Estate',
    component: Estate
  },
  {
    // 模块五 · 飞鹰门（2026-10-30 筑基功法批）：贡献点周任务 + 秘库。
    path: '/faction',
    name: 'Faction',
    component: Faction
  },
  {
    // 渡劫终局 · 结局页（批次 26 段 3 建路由 + 败者整档锁；页面内容段 6 落地）
    path: '/endgame',
    name: 'Endgame',
    component: Endgame
  }
]

// 探索动画 spike 的临时测试页（P28.2），只在开发期注册。
// import.meta.env.DEV 是静态替换，构建时整段被摇掉，产物里没有这条路由。
if (import.meta.env.DEV) {
  routes.push({
    path: '/animtest',
    name: 'AnimTest',
    component: () => import('../views/AnimTest.vue')
  })
  // 气运轮盘模拟台（2026-11-25）：手测抽奖分布 / 队列 / 成就档位，不碰存档
  routes.push({
    path: '/lottery-lab',
    name: 'LotteryLab',
    component: () => import('../views/LotteryLab.vue')
  })
  // 老虎机 M0 验收台（2026-11-28）：九行转轴 + 拉杆 + 停格光效
  routes.push({
    path: '/slot-lab',
    name: 'SlotLab',
    component: () => import('../views/SlotLab.vue')
  })
}

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

// 2026-12-24：不再按路由自动暂停时钟（原 router.afterEach 的 syncClockPause 已删）。
// 时间在所有页面持续走；玩家需要时点顶栏小标签手动暂停。

// 2026-12-25（批次 26 段 3 / 段 6）：败者终局锁 —— 整档只放行 `/endgame`；
// 胜者（`endgame.result === 'victory'`，不锁档）也允许进 `/endgame` 回看完整结局总结；未终局不展示结局页。
// 读档完成前（`sessionHydrated` 为假）一律放行，由 `App.vue` 读档回调统一 `replace('/endgame')`。
router.beforeEach((to, from, next) => {
  const playerStore = usePlayerStore()
  if (!playerStore.sessionHydrated) return next()
  if (playerStore.endgameLocked) return to.path === '/endgame' ? next() : next('/endgame')
  if (to.path === '/endgame') return playerStore.endgame?.result === 'victory' ? next() : next('/')
  next()
})

export default router
