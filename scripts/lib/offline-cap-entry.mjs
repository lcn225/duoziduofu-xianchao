// L05 离线上限对比探针的入口（被 esbuild 打包后跑在 Node 里）。
//
// 为什么要打包：`src/stores/modules/` 里有省略扩展名的 import（`../db`、
// `../../plugins/crypto` 等），Node 的 ESM 解析器直接 import 会 ENOENT；
// esbuild 一次打包就绕过去，且能在 Node 里跑**真实 store**（和 App 同一套 action/getter）。
//
// 用法只从 `scripts/sim-offline-cap.mjs` 进，别单独跑。
import * as persistence from '../../src/stores/modules/persistence.js'
import * as core from '../../src/stores/modules/core.js'
import * as attributes from '../../src/stores/modules/attributes.js'
import * as inventory from '../../src/stores/modules/inventory.js'
import * as pets from '../../src/stores/modules/pets.js'
import * as progress from '../../src/stores/modules/progress.js'
import * as dungeon from '../../src/stores/modules/dungeon.js'
import * as practice from '../../src/stores/modules/practice.js'
import * as clock from '../../src/stores/modules/clock.js'
import * as innerCourt from '../../src/stores/modules/innerCourt.js'
import * as lottery from '../../src/stores/modules/lottery.js'
import * as dayLoop from '../../src/stores/modules/dayLoop.js'
import * as monthlyReport from '../../src/stores/modules/monthlyReport.js'
import * as idle from '../../src/stores/modules/idle.js'
import * as exploration from '../../src/stores/modules/exploration.js'
import * as secretRealm from '../../src/stores/modules/secretRealm.js'
import * as salary from '../../src/stores/modules/salary.js'
import * as offline from '../../src/stores/modules/offline.js'
import * as arts from '../../src/stores/modules/arts.js'
import * as debug from '../../src/stores/modules/debug.js'
import * as estate from '../../src/stores/modules/estate.js'
import * as bath from '../../src/stores/modules/bath.js'
import * as faction from '../../src/stores/modules/faction.js'
import { createPlainStore } from '../../src/stores/modules/plainStore.js'
import {
  OFFLINE_TUNING,
  offlinePhaseOfLevel,
  offlineRealSecondsPerGameDayOf
} from '../../src/plugins/offlineSimulation.js'

// 顺序必须与 modules/index.js 一致：重名时后者覆盖前者，顺序变了行为就变了。
const modules = {
  persistence,
  core,
  attributes,
  inventory,
  pets,
  progress,
  dungeon,
  practice,
  clock,
  innerCourt,
  lottery,
  dayLoop,
  monthlyReport,
  idle,
  exploration,
  secretRealm,
  salary,
  offline,
  arts,
  debug,
  estate,
  bath,
  faction
}

const allGetters = Object.assign({}, ...Object.values(modules).map(m => m.getters || {}))
const allActions = Object.assign({}, ...Object.values(modules).map(m => m.actions || {}))

const bytesOf = value => {
  try {
    return JSON.stringify(value).length
  } catch {
    return -1
  }
}

/**
 * 跑一档离线结算。
 *
 * @param baseState  解密后的存档（**已剥掉 saveVersion / lastOnlineRealMs**）
 * @param hours      离线现实小时数
 */
export function runCase(baseState, hours, { production = false } = {}) {
  const state = structuredClone(baseState)
  const beforeBytes = bytesOf(state)
  const beforeItems = state.items?.length ?? 0
  const beforeOffspring = state.offspring?.list?.length ?? 0
  const beforeCurrency = { ...(state.currency || {}) }

  const store = createPlainStore(state, { getters: allGetters, actions: allActions })
  // 我们本身就是影子；删掉这两个 action，否则 runOfflineSimulation 会再套一层影子。
  delete store.makePlainReplayStore
  delete store.adoptPlainReplayStore

  const phase = offlinePhaseOfLevel(state.level)
  const rate = offlineRealSecondsPerGameDayOf(phase)
  const realSeconds = Math.round(hours * 3600)
  // ⚠ 不能走 `offlineGameDaysOf`：它自己就会先按当前配额截断（8/12/24h 全变 4,320），
  //   拿它算出来的值去抬配额等于没抬。这里直接除速率。
  const requestedDays = realSeconds / rate
  const savedCap = OFFLINE_TUNING.maxGameDays[phase]
  // `--production` = 不抬配额，按线上常量跑（验证「4.8h 现在只结 1,800 天」）。
  const gameDays = production ? Math.min(requestedDays, savedCap) : requestedDays
  // 把该相位的配额临时抬到这一档所需的天数（默认 4,320 会把 8/12/24h 全部截平）。
  if (!production) OFFLINE_TUNING.maxGameDays[phase] = Math.max(savedCap, Math.ceil(gameDays))
  let report = null
  let error = null
  const t0 = performance.now()
  try {
    report = store.runOfflineSimulation({
      realSeconds,
      fromGameSeconds: Number(state.clockGameTime) || 0
    })
  } catch (e) {
    error = String(e?.stack || e)
  } finally {
    OFFLINE_TUNING.maxGameDays[phase] = savedCap
  }
  const ms = performance.now() - t0

  // ⚠ 不能读 `state` 的顶层引用：addCurrency / gainItem 等 action 可能**替换**对象或数组，
  //   `state.currency` 还是旧引用（第一次跑就踩到：报表 1,304 万灵石、状态里一分没动）。
  //   影子 store 的 `$plainStateKeys` 才是结算后的真实状态。
  const after = {}
  for (const key of store.$plainStateKeys) after[key] = store[key]
  const afterBytes = bytesOf(after)
  const offspring = after.offspring?.list || []
  return {
    hours,
    phase,
    rate,
    gameDays: Math.round(gameDays),
    capped: report?.capped ?? null,
    daysSettled: report?.daysSettled ?? null,
    ms: Math.round(ms),
    error,
    gains: report?.gains || null,
    births: report?.births || null,
    obituary: report?.obituary
      ? { wives: report.obituary.wifeCount, offspring: report.obituary.offspringCount }
      : null,
    cultivation: report?.cultivation || null,
    events: report?.events?.length ?? 0,
    before: {
      bytes: beforeBytes,
      items: beforeItems,
      offspring: beforeOffspring,
      currency: beforeCurrency
    },
    after: {
      bytes: afterBytes,
      items: after.items?.length ?? 0,
      offspring: offspring.length,
      currency: { ...(after.currency || {}) }
    }
  }
}

export const tuningSnapshot = () => ({ ...OFFLINE_TUNING, maxGameDays: { ...OFFLINE_TUNING.maxGameDays } })
