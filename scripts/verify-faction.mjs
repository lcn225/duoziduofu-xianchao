// 飞鹰门（贡献点 / 周任务）纯函数 + store 断言（2026-10-30 筑基功法批）。
//
// 覆盖：
//   · 常量与模板池（普通 3 类各 1 / 困难 4 抽 3、奖励固定 30 / 100）
//   · 时间键（周 = 7 游戏天、月 = 30 游戏天，两者不对齐）
//   · 抽任务（数量、种类、排除、id 自增）
//   · 交物品件数（堆叠条目按件算）
//   · store：接取 / 结算 / 放弃 / 周月刷新 / 读档归一化
//   · 解锁门槛（内政 练气六层 + 乡侯府 Lv.1；飞鹰阁 练气八层）
//   · 飞鹰阁（B8-b：功法 2 + 物资 6 = 8 库位、只收贡献点、不限购、
//     法器价 117/347/1,300/4,680/14,976、灵材 ×10%、老九预扣 500 多退少补）
//   · 职位与俸禄（B8-b：833/1,500/2,500 二阶、累计 17,000/240,000 升职、
//     90% 贡献点 / 10% 累积提现、练气按月 / 筑基按年）
//
// 风格与 verify-shop.mjs 一致：全部常量断言，不做统计。
import {
  FACTION_SECONDS_PER_DAY,
  FACTION_TUNING,
  HARD_TEMPLATES,
  NORMAL_TEMPLATES_BY_KIND,
  STORY_QUESTS,
  TASK_TEMPLATES,
  artPriceOf,
  artTierOf,
  artTiersOf,
  brokerDrawOf,
  brokerPriceOf,
  brokerTagsOf,
  collectRequirementOf,
  countCollectMatches,
  goodBasePriceOf,
  goodPriceOf,
  goodsTiersOf,
  hasGarrisonReadyChildOf,
  isGarrisonCandidate,
  isTaskExpired,
  keyOfTask,
  manualRefreshCostOf,
  monthIndexOf,
  nextMonthStartOf,
  nextWeekStartOf,
  realmSectionOf,
  refreshRemainingOf,
  rollBrokerPool,
  rollTasksOf,
  rollVaultArts,
  rollVaultGoods,
  storyLevelOkOf,
  collectStockViewOf,
  taskDueAtOf,
  taskRemainingSecondsOf,
  vaultArtPoolOf,
  weekIndexOf
} from '../src/plugins/faction.js'
import {
  actions as factionActions,
  defaultFactionState,
  getters as factionGetters
} from '../src/stores/modules/faction.js'
import { makeUnit, runSegment, timeCostDaysOf } from '../src/plugins/secretRealm.js'
import { calibrationParty } from './lib/sim-party.mjs'
import {
  SALARY_POINTS_RATIO,
  SALARY_RANKS,
  SALARY_WITHDRAW_RATIO,
  STARTING_GIFT,
  monthIndexOf as salaryMonthIndexOf,
  nextRankGapOf,
  rankOfContributionTotal,
  salaryDueMonths,
  salarySplitOf
} from '../src/plugins/salary.js'
import { actions as salaryActions, getters as salaryGetters } from '../src/stores/modules/salary.js'
import { TUNING as SHOP_TUNING } from '../src/plugins/shop.js'
import { unitsOf } from '../src/plugins/stacks.js'
import { ITEM_POOL, itemById } from '../src/plugins/items.js'
import { bestHarmonyOf, itemTagsOf } from '../src/plugins/tagHarmony.js'
import { onDing } from '../src/plugins/notice.js'
import { PLAYER_FATES, QI_ARTS, QI_ART_MAP, SPIRIT_LAND_MAP } from '../src/plugins/cultivationData.js'
import { isTierAtLeast } from '../src/plugins/tiers.js'
import {
  clearRavenLetterListeners,
  onRavenArchiveOpen,
  onRavenLetter,
  onRavenReadChange,
  onVaultRestock,
  openRavenArchiveModal,
  ravenLetterOf,
  shouldNotifyVaultRestockOf,
  shouldSendDeliveryRavenLetterOf,
  shouldSendRavenLetterOf,
  shouldSendStoryRavenLetterOf,
  vaultRestockMessageOf
} from '../src/plugins/ravenPost.js'
import {
  actions as ravenActions,
  getters as ravenGetters,
  state as ravenState
} from '../src/stores/modules/raven.js'

let passed = 0
let failed = 0
let skipped = 0
const labels = []
const FILTER = (process.env.VERIFY_FILTER || '').toLowerCase()
const LIST = process.argv.includes('--list')
const check = (name, actual, expected) => {
  if (FILTER && !name.toLowerCase().includes(FILTER)) {
    skipped += 1
    return
  }
  labels.push(name)
  if (LIST) return
  const ok = Object.is(actual, expected)
  if (ok) passed += 1
  else failed += 1
  console.log(`[${ok ? '  ok  ' : ' FAIL '}] ${name}`.padEnd(64), actual)
}
const checkTrue = (name, actual) => check(name, !!actual, true)

// ⚠ 飞鹰门的时间轴是**现实秒**（96 秒 = 一游戏天），不是游戏秒 86400。
// 见 `plugins/faction.js` 顶部：筑基后 24× 世界时钟不能让飞鹰门跟着 24 倍速。
const DAY = FACTION_SECONDS_PER_DAY
const WEEK = DAY * 7
const MONTH = DAY * 30
const zero = () => 0

// ================= 一、常量与模板池 =================
check('普通任务奖励 30', FACTION_TUNING.contribution.normal, 30)
check('困难任务奖励 100', FACTION_TUNING.contribution.hard, 100)
check('同时最多接 3 个', FACTION_TUNING.maxAccepted, 3)
check('普通任务每周 3 个', FACTION_TUNING.normalPerWeek, 3)
check('困难任务每月 3 个', FACTION_TUNING.hardPerMonth, 3)
check('驻扎子嗣门槛 = 练气二层', FACTION_TUNING.garrisonMinRealmLevel, 2)
check('内政解锁 = 练气三层', FACTION_TUNING.unlock.innerLevel, 3)
check('秘库解锁 = 练气四层', FACTION_TUNING.vaultUnlockInnerLevel, 4)
check('模板总数 13', TASK_TEMPLATES.length, 13)
check('普通·交物品 3 个', NORMAL_TEMPLATES_BY_KIND.collect.length, 3)
check('普通·杀怪 3 个', NORMAL_TEMPLATES_BY_KIND.combat.length, 3)
check('普通·驻扎 3 个', NORMAL_TEMPLATES_BY_KIND.garrison.length, 3)
check('困难·杀怪 4 个', HARD_TEMPLATES.length, 4)
check('模板 id 不重复', new Set(TASK_TEMPLATES.map(t => t.id)).size, 13)

// ================= 二、时间键 =================
check('第 0 周', weekIndexOf(0), 0)
check('第 6 天仍是第 0 周', weekIndexOf(DAY * 6), 0)
check('第 7 天进第 1 周', weekIndexOf(WEEK), 1)
check('第 0 月', monthIndexOf(0), 0)
check('第 29 天仍是第 0 月', monthIndexOf(DAY * 29), 0)
check('第 30 天进第 1 月', monthIndexOf(MONTH), 1)
check('周与月不对齐：第 30 天 = 第 4 周', weekIndexOf(MONTH), 4)
check('普通任务挂周键', keyOfTask('normal', WEEK), 1)
check('困难任务挂月键', keyOfTask('hard', WEEK), 0)

// ================= 二·补、刷新倒计时 =================
check('第 0 秒的下一个周刷新点 = 1 周', nextWeekStartOf(0), WEEK)
check('周中：下一个刷新点仍是本周末尾', nextWeekStartOf(100), WEEK)
check('刚跨周：下一个刷新点 = 2 周', nextWeekStartOf(WEEK), WEEK * 2)
check('第 0 秒的下一个月刷新点 = 1 月', nextMonthStartOf(0), MONTH)
check('普通任务倒计时 = 周内剩余', refreshRemainingOf('normal', 100), WEEK - 100)
check('困难任务倒计时 = 月内剩余', refreshRemainingOf('hard', 100), MONTH - 100)
check('秘库月刷倒计时与困难任务同一条线', refreshRemainingOf('hard', 500), MONTH - 500)
check('刚好在刷新点：倒计时 = 一整周', refreshRemainingOf('normal', WEEK), WEEK)

// ================= 三、抽任务 =================
const normals = rollTasksOf('normal', { rng: zero, nowSeconds: 0, startId: 1 })
check('普通池一次 3 条', normals.length, 3)
check('普通池三种类各 1', new Set(normals.map(t => t.kind)).size, 3)
check('普通池奖励全是 30', normals.every(t => t.reward === 30), true)
check('普通池 id 连续', normals.map(t => t.id).join(','), 'task-1,task-2,task-3')
check('普通池起始 key = 0', normals.every(t => t.key === 0), true)
const hards = rollTasksOf('hard', { rng: zero, nowSeconds: 0, startId: 10 })
check('困难池一次 3 条', hards.length, 3)
check('困难池模板不重复', new Set(hards.map(t => t.templateId)).size, 3)
check('困难池奖励全是 100', hards.every(t => t.reward === 100), true)
check('困难池 id 接着自增', hards[0].id, 'task-10')
const excluded = rollTasksOf('hard', {
  rng: zero,
  startId: 1,
  exclude: HARD_TEMPLATES.slice(0, 3).map(t => t.id)
})
check('排除后只剩 1 个模板可选', excluded.length, 1)
check('排除后抽到的是没排除的那本', excluded[0].templateId, HARD_TEMPLATES[3].id)
const combatTask = normals.find(t => t.kind === 'combat')
check('杀怪任务耗时 1 游戏天', combatTask.days, 1)
const collectTask = normals.find(t => t.kind === 'collect')
check('交物品任务不占时间', collectTask.days, 0)
const garrisonTask = normals.find(t => t.kind === 'garrison')
check('驻扎任务 3~10 天', garrisonTask.days >= 3 && garrisonTask.days <= 10, true)

// ---- 前期任务池闸门（2026-11-22 S1）：只留交物品，驻扎 / 杀怪等子嗣练气二层 ----
const earlyNormals = rollTasksOf('normal', { rng: zero, nowSeconds: 0, allowGarrisonCombat: false })
check('前期普通池只剩交物品 1 条', earlyNormals.length, 1)
check('前期普通池种类 = collect', earlyNormals[0].kind, 'collect')
const earlyHards = rollTasksOf('hard', { rng: zero, nowSeconds: 0, allowGarrisonCombat: false })
check('前期困难池（全是杀怪）为空', earlyHards.length, 0)
check('前期闸门：无子嗣 = 关闭', hasGarrisonReadyChildOf([]), false)
check(
  '前期闸门：练气一层子嗣不算',
  hasGarrisonReadyChildOf([{ realmLevel: 1, status: 'alive' }]),
  false
)
check(
  '前期闸门：练气二层子嗣算',
  hasGarrisonReadyChildOf([{ realmLevel: 2, status: 'alive' }]),
  true
)
check(
  '前期闸门：已故子嗣不算',
  hasGarrisonReadyChildOf([{ realmLevel: 5, status: 'passed_away' }]),
  false
)

// ================= 四、境界段与交物品 =================
check('练气段 = 1', realmSectionOf(1), 1)
check('练气十层仍是 1 段', realmSectionOf(10), 1)
check('筑基一层 = 2 段', realmSectionOf(11), 2)
check('金丹一层 = 3 段', realmSectionOf(21), 3)
check('元婴一层 = 4 段', realmSectionOf(31), 4)
const reqQi = collectRequirementOf({ category: '灵植', countMin: 3, countMax: 8 }, 8, zero)
check('练气段交物品要一阶', reqQi.tierMin, 1)
check('练气段交物品封顶二阶', reqQi.tierMax, 2)
const reqFoundation = collectRequirementOf({ category: '灵植', countMin: 3, countMax: 8 }, 12, zero)
check('筑基段交物品要二阶', reqFoundation.tierMin, 2)
check('筑基段交物品封顶三阶', reqFoundation.tierMax, 3)

const stacks = [
  { id: 'a', category: '灵植', tier: 1, count: 5 },
  { id: 'b', category: '灵植', tier: 3, count: 4 },
  { id: 'c', category: '灵材', tier: 1, count: 9 }
]
check(
  '交物品按件算（一阶灵植 5 件）',
  countCollectMatches(stacks, { category: '灵植', tierMin: 1, tierMax: 2 }, unitsOf),
  5
)
check(
  '高阶不在要求范围内',
  countCollectMatches(stacks, { category: '灵植', tierMin: 3, tierMax: 3 }, unitsOf),
  4
)
check(
  '品类不同不计入',
  countCollectMatches(stacks, { category: '灵器', tierMin: 1, tierMax: 5 }, unitsOf),
  0
)
// #38 交物品就地应答（2026-12-23）：卡片直接报「已有 / 所需」，缺料时附补料路径
{
  const req = { category: '灵植', tierMin: 1, tierMax: 2, count: 8 }
  const short = collectStockViewOf(stacks, req, unitsOf)
  check('★交物品卡片：已有 5 / 需 8 / 差 3', `${short.have}/${short.count}/${short.short}`, '5/8/3')
  check('★交物品卡片：缺料时附补料路径（点封地仓与探索）', /封地仓/.test(short.hint) && /探索/.test(short.hint), true)
  const enough = collectStockViewOf(stacks, { ...req, count: 4 }, unitsOf)
  check('★交物品卡片：够数时 short=0、不带补料路径', `${enough.short}/${enough.hint}`, '0/')
  const artReq = { category: '灵器', tierMin: 1, tierMax: 2, count: 1 }
  const artShort = collectStockViewOf(stacks, artReq, unitsOf)
  check('★交物品卡片：灵器缺料指百艺', /百艺/.test(artShort.hint), true)
}

// ================= 五、飞鹰阁货架阶位与刷新价（B8-b）=================
check('练气段物资栏 = 一阶+二阶', goodsTiersOf(8).join(','), '1,2')
check('筑基段物资栏卖二阶+三阶', goodsTiersOf(12).join(','), '2,3')
check('金丹段物资栏卖三阶+四阶', goodsTiersOf(22).join(','), '3,4')
check('元婴段物资栏卖四阶+五阶', goodsTiersOf(31).join(','), '4,5')
check('练气段功法栏 = 一阶+二阶', artTiersOf(8).join(','), '1,2')
check('元婴段功法栏只挂四阶', artTiersOf(31).join(','), '4')
check('物资栏与功法栏同一条「本段+下一段」线', goodsTiersOf(8).join(','), artTiersOf(8).join(','))
check('手动刷新第 1 次 50', manualRefreshCostOf(0), 50)
check('手动刷新第 2 次 100', manualRefreshCostOf(1), 100)
check('手动刷新第 3 次 200', manualRefreshCostOf(2), 200)
check('手动刷新第 4 次 400', manualRefreshCostOf(3), 400)
check('超出序列按最后一档', manualRefreshCostOf(9), 400)
// 飞鹰阁 8 库位与定价表（2026-11-06 定稿；2026-12-02 功法栏 3→2、灵材下架）
check('飞鹰阁：功法栏 2 库位（2026-12-02 从 3 减）', FACTION_TUNING.eaglePavilion.artSlots, 2)
check('飞鹰阁：物资栏 6 库位', FACTION_TUNING.eaglePavilion.goodsSlots, 6)
check('法器价 · 一阶 = 117', goodBasePriceOf(1), 117)
check('法器价 · 二阶 = 347', goodBasePriceOf(2), 347)
check('法器价 · 三阶 = 1,300', goodBasePriceOf(3), 1300)
check('法器价 · 四阶 = 4,680', goodBasePriceOf(4), 4680)
check('法器价 · 五阶 = 14,976', goodBasePriceOf(5), 14976)
check('灵材 = 同阶法器 × 10%（一阶 12）', goodPriceOf({ tier: 1, category: '灵材' }), 12)
check('灵材 = 同阶法器 × 10%（二阶 35）', goodPriceOf({ tier: 2, category: '灵材' }), 35)
check('灵植按灵材同价', goodPriceOf({ tier: 2, category: '灵植' }), goodPriceOf({ tier: 2, category: '灵材' }))
check('灵兽 = 同阶法器价', goodPriceOf({ tier: 3, category: '灵兽' }), 1300)
check('灵器 = 同阶法器价', goodPriceOf({ tier: 4, category: '灵器' }), 4680)

// ================= 六、store：接取 / 结算 / 放弃 =================
// 2026-12-24（C 定案）：鸦书邮箱落盘在 store（`raven.letters`）。mock 只需挂上同一份
// state / actions / getters，即可在裸对象上跑 `pushRavenLetter` / `markRavenLetterRead` /
// `normalizeRavenOnLoad`（真正存档读写由 `persistSnapshot` / `initializePlayer` 负责）。
const bindRaven = mock => {
  mock.raven = ravenState().raven
  for (const [key, fn] of Object.entries(ravenActions)) {
    if (typeof fn === 'function') mock[key] = fn
  }
  for (const [key, fn] of Object.entries(ravenGetters)) {
    Object.defineProperty(mock, key, {
      get() {
        return fn.call(this)
      },
      configurable: true
    })
  }
  return mock
}
const makeRavenMock = () => bindRaven({ saveCount: 0, saveData() { this.saveCount += 1 } })
const makeMock = (overrides = {}) => {
  const mock = {
    faction: defaultFactionState(),
    level: 8,
    estate: { buildings: { manor: 1 } },
    items: [],
    offspring: { list: [] },
    secretRealm: { run: null },
    clockGameTime: 0,
    saveCount: 0,
    saveData() {
      this.saveCount += 1
    }
  }
  for (const [key, fn] of Object.entries(factionActions)) {
    if (typeof fn === 'function') mock[key] = fn
  }
  // ⚠ overrides 必须在绑定 action **之后**覆盖 —— 否则打桩的 `resolveFactionCombat`
  //   会被真实 action 顶掉，杀怪断言就会真的去建队伍打 Boss。
  Object.assign(mock, overrides)
  // getter 之间有依赖（factionCanAccept → factionAcceptedCount → factionActiveTasks），
  // 只挂最外层那个会让内层返回 undefined（`undefined < 3` 恒为 false，接取全被挡）。
  // 所以**全部** getter 都要挂上。
  for (const [key, fn] of Object.entries(factionGetters)) {
    Object.defineProperty(mock, key, {
      get() {
        return fn.call(this)
      },
      configurable: true
    })
  }
  bindRaven(mock)
  return mock
}

// —— 交物品：材料不足 ——
const collectMock = makeMock()
collectMock.faction.tasks = [
  {
    id: 't1',
    templateId: 'gather_herb',
    kind: 'collect',
    difficulty: 'normal',
    name: '收药',
    reward: 30,
    days: 0,
    key: 0,
    status: 'open',
    requirements: { category: '灵植', tierMin: 1, tierMax: 2, count: 3 }
  }
]
collectMock.items = [{ id: 'a', category: '灵植', tier: 1, count: 2 }]
const insufficient = collectMock.acceptFactionTask('t1')
check('材料不足：接取失败', insufficient.ok, false)
check('材料不足：背包不动', unitsOf(collectMock.items[0]), 2)
check('材料不足：任务仍在货架', collectMock.faction.tasks[0].status, 'open')
// #38 材料横幅细化（2026-12-23）：失败结果带四维缺料上下文（品类 / 阶段 / 现有 / 差额）
check('材料不足：带 shortage 场景', insufficient.shortage?.scene, 'collect')
check('材料不足：shortage 品类与阶段', `${insufficient.shortage?.category}:${insufficient.shortage?.tierMin}~${insufficient.shortage?.tierMax}`, '灵植:1~2')
check('材料不足：shortage 现有 2 件、还差 1 件', `${insufficient.shortage?.have}/${insufficient.shortage?.need}`, '2/1')

// —— 交物品：足够则当场结算 ——
collectMock.items = [{ id: 'a', category: '灵植', tier: 1, count: 5 }]
const collected = collectMock.acceptFactionTask('t1')
check('交物品：成功', collected.ok, true)
check('交物品：当场完成', collected.completed, true)
check('交物品：奖励 30', collected.reward, 30)
check('交物品：扣掉 3 件、剩 2 件', unitsOf(collectMock.items[0]), 2)
check('交物品：贡献点入账', collectMock.faction.contribution, 30)
check('交物品：累计也加', collectMock.faction.contributionTotal, 30)
check('交物品：任务转 done', collectMock.faction.tasks[0].status, 'done')

// —— 驻扎：门槛 / 占用 / 结算 ——
const garrisonMock = makeMock()
const child = { id: 'c1', name: '甲', status: 'alive', realmLevel: 2, job: null, expeditionMode: 'cultivate' }
garrisonMock.offspring.list = [child]
garrisonMock.faction.tasks = [
  {
    id: 't2',
    templateId: 'guard_gate',
    kind: 'garrison',
    difficulty: 'normal',
    name: '驻守山门',
    reward: 30,
    days: 5,
    key: 0,
    status: 'open',
    requirements: { count: 1, minRealmLevel: 2 }
  }
]
const weakChild = { id: 'c0', name: '乙', status: 'alive', realmLevel: 1 }
garrisonMock.offspring.list = [child, weakChild]
const tooWeak = garrisonMock.acceptFactionTask('t2', { assignees: ['c0'] })
check('驻扎：练气一层不够格', tooWeak.ok, false)
const accepted = garrisonMock.acceptFactionTask('t2', { assignees: ['c1'] })
check('驻扎：接取成功', accepted.ok, true)
check('驻扎：子嗣被占用', child.factionTaskId, 't2')
check('驻扎：任务在跑', garrisonMock.faction.tasks[0].status, 'accepted')
check('驻扎：到期时刻 = 5 天', garrisonMock.faction.tasks[0].dueAt, 5 * DAY)
check(
  '驻扎：占一个名额',
  garrisonMock.faction.tasks.filter(t => t.status === 'accepted').length,
  1
)

// 同一个子嗣不能再被另一个任务占用
garrisonMock.faction.tasks.push({
  id: 't3',
  templateId: 'escort_caravan',
  kind: 'garrison',
  difficulty: 'normal',
  name: '护送商队',
  reward: 30,
  days: 3,
  key: 0,
  status: 'open',
  requirements: { count: 1, minRealmLevel: 2 }
})
const doubleBooked = garrisonMock.acceptFactionTask('t3', { assignees: ['c1'] })
check('驻扎：已占用的子嗣不能再派', doubleBooked.ok, false)

// 到点结算
const settled = garrisonMock.settleFactionTasks(5 * DAY)
check('驻扎：到点结算', settled, true)
check('驻扎：任务完成', garrisonMock.faction.tasks[0].status, 'done')
check('驻扎：子嗣放出来', child.factionTaskId, null)
check('驻扎：贡献点 +30', garrisonMock.faction.contribution, 30)
check('驻扎：没到点的不结算', garrisonMock.faction.tasks[1].status, 'open')

// —— 放弃 ——
const abandonMock = makeMock()
const child2 = { id: 'c2', name: '丙', status: 'alive', realmLevel: 3, job: null, expeditionMode: 'cultivate' }
abandonMock.offspring.list = [child2]
abandonMock.faction.tasks = [
  {
    id: 't4',
    templateId: 'guard_gate',
    kind: 'garrison',
    difficulty: 'normal',
    name: '驻守山门',
    reward: 30,
    days: 5,
    key: 0,
    status: 'open',
    requirements: { count: 1, minRealmLevel: 2 }
  }
]
abandonMock.acceptFactionTask('t4', { assignees: ['c2'] })
check('放弃：任务在跑', abandonMock.faction.tasks[0].status, 'accepted')
check('放弃：成功', abandonMock.abandonFactionTask('t4').ok, true)
check('放弃：任务转 abandoned', abandonMock.faction.tasks[0].status, 'abandoned')
check('放弃：子嗣放出来', child2.factionTaskId, null)

// —— 杀怪：占 1 天，到点逐层推（战斗本身打桩） ——
/** 打桩：B10 起 `resolveFactionCombat` 返回 `{ win, report }`，不再是布尔值 */
const winStub = () => ({
  win: true,
  report: Array.from({ length: 5 }, (_, i) => ({
    floor: i + 1,
    enemyName: `打桩敌·第${i + 1}层`,
    win: true,
    hpPct: 90 - i * 10,
    rounds: 3
  }))
})
const loseStub = () => ({
  win: false,
  report: [{ floor: 1, enemyName: '打桩敌·第1层', win: false, hpPct: 0, rounds: 2 }]
})

const combatMock = makeMock()
combatMock.resolveFactionCombat = winStub
combatMock.faction.tasks = [
  {
    id: 't5',
    templateId: 'hunt_beast',
    kind: 'combat',
    difficulty: 'normal',
    name: '清剿兽群',
    reward: 30,
    days: 1,
    key: 0,
    status: 'open',
    requirements: { dungeonDifficulty: 1 }
  }
]
combatMock.acceptFactionTask('t5')
check('杀怪：接取后进入进行中', combatMock.faction.tasks[0].status, 'accepted')
check('杀怪：到期 = now + 1 天', combatMock.faction.tasks[0].dueAt, DAY)
combatMock.settleFactionTasks(DAY)
check('杀怪：赢了算完成', combatMock.faction.tasks[0].status, 'done')
check('杀怪：贡献点 +30', combatMock.faction.contribution, 30)
check('杀怪：战报挂到任务上', combatMock.faction.tasks[0].report.length, 5)

const loseMock = makeMock()
loseMock.resolveFactionCombat = loseStub
loseMock.faction.tasks = [
  {
    id: 't6',
    templateId: 'hunt_beast',
    kind: 'combat',
    difficulty: 'normal',
    name: '清剿兽群',
    reward: 30,
    days: 1,
    key: 0,
    status: 'accepted',
    acceptedAt: 0,
    dueAt: DAY,
    requirements: { dungeonDifficulty: 1 }
  }
]
loseMock.settleFactionTasks(DAY)
check('杀怪：输了算失败', loseMock.faction.tasks[0].status, 'failed')
check('杀怪：输了不给贡献点', loseMock.faction.contribution, 0)
check('杀怪：战败战报也保留（止于失败层）', loseMock.faction.tasks[0].report.length, 1)
checkTrue(
  '杀怪：流水写明第几层失手',
  String(loseMock.faction.log[0]?.text || '').includes('第 1 层')
)

// —— B10：逐层推真打（不打桩）——
// 队伍用校准队（`scripts/lib/sim-party.mjs`，和 sim:realm / verify-idle 同一份），
// 这样「练气六层能不能过 D1」与秘境锚点是同一口径，不会各写一套。
const seeded = seed => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const combatTaskOf = dungeonDifficulty => ({ id: 'b10', kind: 'combat', requirements: { dungeonDifficulty } })

check('B10：层数 = 5', FACTION_TUNING.combatFloors, 5)
check('战斗模型：回血丹开关（层间不再免费回满）', FACTION_TUNING.combatHealPills, true)

/** 回血丹库存（战斗模型批 2026-11-17）：与秘境同一条自动服用函数 */
const healPillEntry = count => ({
  id: 'pill_huixue',
  baseId: 'alchemy_huixue',
  category: '丹药',
  name: '回血丹',
  tier: 1,
  count,
  effect: { type: 'recover', value: 0.3, scope: 'floor' }
})

const strongMock = makeMock()
strongMock.buildFactionPartyUnits = () => calibrationParty({ level: 10 })
const strong = strongMock.resolveFactionCombat(combatTaskOf(1), { rng: seeded(7) })
check('B10：五层全胜算通关', strong.win, true)
check('B10：战报 5 条', strong.report.length, FACTION_TUNING.combatFloors)
check('B10：层号顺序 1..5', strong.report.map(r => r.floor).join(), '1,2,3,4,5')
checkTrue('B10：敌人取自秘境同层', strong.report.every(r => /第\d+层$/.test(r.enemyName)))
checkTrue('B10：每层都有回合数与余血', strong.report.every(r => r.rounds > 0 && r.hpPct >= 0 && r.hpPct <= 100))

// 层间回血验证（2026-11-17 战斗模型批）：同一个种子、同一支练气六层队，
// **带回血丹能通关，不带药死在半路**（层间不再免费回满）。
const healMock = makeMock()
healMock.buildFactionPartyUnits = () => calibrationParty({ level: 6 })
healMock.items = [healPillEntry(50)]
const withPills = healMock.resolveFactionCombat(combatTaskOf(3), { rng: seeded(11) })
check('战斗模型：练气六层带药能通关 D3', withPills.win, true)
checkTrue('战斗模型：确实吃了回血丹', withPills.consumed.length > 0)
checkTrue('战斗模型：背包实扣回血丹', unitsOf(healMock.items[0]) < 50)
const noPillMock = makeMock()
noPillMock.buildFactionPartyUnits = () => calibrationParty({ level: 6 })
const noPills = noPillMock.resolveFactionCombat(combatTaskOf(3), { rng: seeded(11) })
check('战斗模型：不带药会死在半路（证明药真的生效）', noPills.win, false)
check('战斗模型：不带药不产生消耗账', noPills.consumed.length, 0)

// 低战力队伍：任一层战败即整趟失败，战报止于失败层
const weakMock = makeMock()
weakMock.buildFactionPartyUnits = () => calibrationParty({ level: 2 })
const weak = weakMock.resolveFactionCombat(combatTaskOf(5), { rng: seeded(7) })
check('B10：战败算失败', weak.win, false)
checkTrue(
  'B10：战报止于失败层',
  weak.report.length < FACTION_TUNING.combatFloors && weak.report[weak.report.length - 1].win === false
)

// —— 同时最多 3 个 ——
const capMock = makeMock()
capMock.resolveFactionCombat = winStub
capMock.faction.tasks = [0, 1, 2, 3].map(i => ({
  id: `cap-${i}`,
  templateId: 'hunt_beast',
  kind: 'combat',
  difficulty: 'normal',
  name: '清剿兽群',
  reward: 30,
  days: 1,
  key: 0,
  status: 'open',
  requirements: { dungeonDifficulty: 1 }
}))
capMock.acceptFactionTask('cap-0')
capMock.acceptFactionTask('cap-1')
capMock.acceptFactionTask('cap-2')
const capped = capMock.acceptFactionTask('cap-3')
check('同时接取上限 = 3', capped.ok, false)
check('第 4 个被挡下', capMock.faction.tasks[3].status, 'open')

// ================= 七、周 / 月刷新 =================
// 2026-11-22 S1：任务池闸门 —— 没有练气二层子嗣时只刷交物品，
// 「3 普通 + 3 困难」的老口径需要一个合格子嗣在册。
const refreshChild = { id: 'c-refresh', realmLevel: 2, status: 'alive', name: '桂一郎' }
const refreshMock = makeMock()
refreshMock.offspring = { list: [refreshChild] }
refreshMock.faction = defaultFactionState()
const firstRefresh = refreshMock.refreshFactionTasks(0, { rng: zero })
check('首次刷新：有变化', firstRefresh, true)
check('首次刷新：3 普通 + 3 困难', refreshMock.faction.tasks.length, 6)
check('首次刷新：周键写成 0', refreshMock.faction.weekKey, 0)
check('首次刷新：月键写成 0', refreshMock.faction.monthKey, 0)
check('同一时刻不重复刷', refreshMock.refreshFactionTasks(DAY, { rng: zero }), false)
check('同一周内数量不变', refreshMock.faction.tasks.length, 6)

const weekTwo = refreshMock.refreshFactionTasks(WEEK, { rng: zero })
check('跨周：有变化', weekTwo, true)
const openNormals = refreshMock.faction.tasks.filter(t => t.status === 'open' && t.difficulty === 'normal')
check('跨周：上周末接的普通任务被换掉', openNormals.every(t => t.key === 1), true)
check('跨周：普通仍是 3 条', openNormals.length, 3)
const openHards = refreshMock.faction.tasks.filter(t => t.status === 'open' && t.difficulty === 'hard')
check('跨周：困难任务不受影响', openHards.length, 3)

const monthTwo = refreshMock.refreshFactionTasks(MONTH, { rng: zero })
check('跨月：有变化', monthTwo, true)
const hardAfterMonth = refreshMock.faction.tasks.filter(t => t.difficulty === 'hard' && t.status === 'open')
check('跨月：困难任务换成第 1 月', hardAfterMonth.every(t => t.key === 1), true)

// 前期闸门（store 侧）：一个练气二层子嗣都没有 → 只刷交物品，困难池（全是杀怪）不刷
const earlyRefreshMock = makeMock()
earlyRefreshMock.faction = defaultFactionState()
earlyRefreshMock.refreshFactionTasks(0, { rng: zero })
check(
  '前期刷新：只刷交物品 1 条',
  earlyRefreshMock.faction.tasks.filter(t => t.status === 'open').length,
  1
)
check(
  '前期刷新：不刷困难杀怪',
  earlyRefreshMock.faction.tasks.filter(t => t.difficulty === 'hard').length,
  0
)

// 已接的任务跨周不会被清掉
const keepMock = makeMock()
keepMock.offspring = { list: [refreshChild] }
keepMock.resolveFactionCombat = winStub
keepMock.faction = defaultFactionState()
keepMock.refreshFactionTasks(0, { rng: zero })
const firstCombat = keepMock.faction.tasks.find(t => t.kind === 'combat' && t.difficulty === 'normal')
keepMock.acceptFactionTask(firstCombat.id)
keepMock.refreshFactionTasks(WEEK, { rng: zero })
const kept = keepMock.faction.tasks.find(t => t.id === firstCombat.id)
check('跨周：已接的任务保留', kept?.status, 'accepted')

// ================= 八、过期与倒计时 =================
check('未接且跨周 = 过期', isTaskExpired({ status: 'open', difficulty: 'normal', key: 0 }, WEEK), true)
check('已接的不算过期', isTaskExpired({ status: 'accepted', difficulty: 'normal', key: 0 }, WEEK), false)
check('同周内不过期', isTaskExpired({ status: 'open', difficulty: 'normal', key: 0 }, DAY), false)
check('到期时刻 = 起点 + 5 天', taskDueAtOf(100, 5), 100 + 5 * DAY)
check('剩余时间', taskRemainingSecondsOf({ dueAt: DAY }, 0), DAY)
check('已过点按 0', taskRemainingSecondsOf({ dueAt: DAY }, DAY * 2), 0)

// ================= 九、驻扎人选资格 =================
const alive = c => c.status !== 'fallen' && c.status !== 'passed_away'
checkTrue('合格：活着 / 境界够 / 没在忙', isGarrisonCandidate(child, { requirements: { minRealmLevel: 2 } }, { isAlive: alive }))
check(
  '不合格：死了',
  isGarrisonCandidate({ ...child, status: 'passed_away' }, { requirements: { minRealmLevel: 2 } }, { isAlive: alive }),
  false
)
check(
  '不合格：在家族工作',
  isGarrisonCandidate({ ...child, job: 'farm' }, { requirements: { minRealmLevel: 2 } }, { isAlive: alive }),
  false
)
check(
  '不合格：已派给别人',
  isGarrisonCandidate({ ...child, factionTaskId: 'x' }, { requirements: { minRealmLevel: 2 } }, { isAlive: alive }),
  false
)
check(
  '不合格：正在历练',
  isGarrisonCandidate(
    { ...child, expeditionMode: 'explore' },
    { requirements: { minRealmLevel: 2 } },
    { isAlive: alive }
  ),
  false
)
check(
  '合格：历练模式 = cultivate 不算占用',
  isGarrisonCandidate(
    { ...child, expeditionMode: 'cultivate' },
    { requirements: { minRealmLevel: 2 } },
    { isAlive: alive }
  ),
  true
)

// ================= 十、解锁门槛 =================
const unlockAt = (level, manor) =>
  factionGetters.factionUnlocked.call({ level, estate: { buildings: { manor } } })
check('内政：练气三层 + 乡侯府 Lv.1 解锁', unlockAt(3, 1), true)
check('内政：二层不够', unlockAt(2, 1), false)
check('内政：没乡侯府不行', unlockAt(3, 0), false)
check('秘库：练气四层解锁', factionGetters.vaultUnlocked.call({ level: 4 }), true)
check('秘库：三层不够', factionGetters.vaultUnlocked.call({ level: 3 }), false)
const checklist = factionGetters.factionChecklist.call({ level: 2, estate: { buildings: { manor: 0 } } })
check('Checklist 两条条件', checklist.length, 2)
check('Checklist：境界未达成', checklist[0].done, false)
check('Checklist：建筑未达成', checklist[1].done, false)

// ================= 十一、读档归一化 =================
const defaults = defaultFactionState()
check('默认贡献点 = 0', defaults.contribution, 0)
check('默认累计 = 0', defaults.contributionTotal, 0)
check('默认任务池为空', defaults.tasks.length, 0)
check('默认周键 = -1', defaults.weekKey, -1)
check('默认月键 = -1', defaults.monthKey, -1)
const loadMock = { faction: null, saveData() {} }
check('老档：归一化有变化', factionActions.normalizeFactionOnLoad.call(loadMock), true)
check('老档：补齐贡献点', loadMock.faction.contribution, 0)
check('老档：补齐任务数组', Array.isArray(loadMock.faction.tasks), true)
const freshMock = { faction: defaultFactionState(), saveData() {} }
check('新档：归一化 no-op', factionActions.normalizeFactionOnLoad.call(freshMock), false)

// —— 2026-11-06 B8-b 老档迁移 ——
// ① `credit` 是一阶总账，迁贡献点**必须 ÷100**（1 点 = 1 二阶）
const creditMock = {
  faction: { ...defaultFactionState(), credit: 123456, contribution: 50, contributionTotal: 80 },
  saveData() {}
}
factionActions.normalizeFactionOnLoad.call(creditMock)
check('迁移：12.3456 万 一阶挂账 → 1,234 点', creditMock.faction.contribution, 50 + 1234)
check('迁移：同时计入累计贡献', creditMock.faction.contributionTotal, 80 + 1234)
check('迁移：credit 字段删除', creditMock.faction.credit, undefined)
factionActions.normalizeFactionOnLoad.call(creditMock)
check('迁移：幂等（再跑一次不重复加）', creditMock.faction.contribution, 50 + 1234)
// ② 旧 vault.materials → goods，并强制重摆（monthKey = -1）
const vaultOldMock = {
  faction: {
    ...defaultFactionState(),
    vault: { monthKey: 7, seq: 3, manualRefreshUsed: 2, arts: [], materials: [{ id: 'old' }] }
  },
  saveData() {}
}
factionActions.normalizeFactionOnLoad.call(vaultOldMock)
check('迁移：旧 materials 删除', vaultOldMock.faction.vault.materials, undefined)
check('迁移：新 goods 数组补齐', Array.isArray(vaultOldMock.faction.vault.goods), true)
check('迁移：强制下月重摆', vaultOldMock.faction.vault.monthKey, -1)

// ================= 十一·补、剧情任务线（P56-b，2026-11-01）=================
// 灵地解锁的唯一途径：四步剧情任务，完成即 `unlocked.push(lands)`，**不做地契道具**。
check('剧情任务四步', STORY_QUESTS.length, 4)
check('剧情任务 id 不重复', new Set(STORY_QUESTS.map(q => q.id)).size, 4)
check('剧情任务 step 递增 1~4', STORY_QUESTS.map(q => q.step).join(','), '1,2,3,4')
const storyLandIds = STORY_QUESTS.flatMap(q => q.lands)
check('剧情任务共发 9 块灵地', storyLandIds.length, 9)
check('九块灵地互不重复', new Set(storyLandIds).size, 9)
check(
  '一阶地不在剧情任务里（开局就有）',
  storyLandIds.some(id => SPIRIT_LAND_MAP[id]?.tier === '1'),
  false
)
// 2026-12-25 批次 22-B：贡献点门槛删除（只留境界 6/9/13/17），每步改为一场剧情 BOSS 战
check('剧情任务不再收贡献点（cost 已删）', STORY_QUESTS.every(q => q.cost === undefined), true)
check(
  '四步剧情各有 BOSS 配置（难度 ≥1 + 5 的倍数层 ≤50）',
  STORY_QUESTS.every(q => {
    const d = q.boss?.difficulty
    const f = q.boss?.floor
    return Number.isInteger(d) && d >= 1 && Number.isInteger(f) && f >= 1 && f <= 50 && f % 5 === 0
  }),
  true
)
check(
  'BOSS 随境界段递进（难度不降，同难度层数更深）',
  STORY_QUESTS.every((q, i, arr) => {
    if (i === 0) return true
    const prev = arr[i - 1].boss
    return (
      q.boss.difficulty > prev.difficulty ||
      (q.boss.difficulty === prev.difficulty && q.boss.floor > prev.floor)
    )
  }),
  true
)
check('境界门槛递进 6/9/13/17', STORY_QUESTS.map(q => q.minInnerLevel).join(','), '6,9,13,17')
check('storyLevelOkOf：练气五层进不了第一步', storyLevelOkOf(STORY_QUESTS[0], 5), false)
check('storyLevelOkOf：练气六层可进第一步', storyLevelOkOf(STORY_QUESTS[0], 6), true)
check('默认剧情进度为空', defaults.story.done.length, 0)
check('默认传讯记录为空', defaults.story.sent.length, 0)

const storyLandState = () => ({
  current: 'kuaizi_hut',
  unlocked: ['feiying_village', 'kuaizi_hut', 'xiaojiashan_waist']
})
const storyMock = makeMock({ level: 6, practice: { spiritLand: storyLandState() } })
check('剧情：零贡献点也能完成第一步（门槛已删）', storyMock.faction.contribution, 0)
const storyView6 = storyMock.storyQuestView
check('剧情视图：练气六层第一步 = ready / 可接取', `${storyView6[0].status}|${storyView6[0].canStart}`, 'ready|true')
check('剧情视图：第二步还锁着（练气九层）', storyView6[1].status, 'locked')
check('剧情视图：第二步差 3 层', storyView6[1].levelGap, 3)
check('剧情视图：第三步差 7 层', storyView6[2].levelGap, 7)
const s1 = storyMock.completeStoryQuest('story_cave')
check('剧情：第一步胜利结算成功', s1.ok, true)
check('剧情：不扣贡献点（仍为 0）', storyMock.faction.contribution, 0)
check('剧情：解锁 3 块二阶地', s1.lands.length, 3)
check('剧情：unlocked 3 → 6 块', storyMock.practice.spiritLand.unlocked.length, 6)
check(
  '剧情：二阶已解锁 / 三阶还没',
  `${storyMock.practice.spiritLand.unlocked.includes('feiying_cave')}|${storyMock.practice.spiritLand.unlocked.includes('wanshou_valley')}`,
  'true|false'
)
check('剧情：第二步境界不够（练气九层）', storyMock.completeStoryQuest('story_valley').ok, false)
check('剧情视图：完成后第一步 = done / 不可再开打', `${storyMock.storyQuestView[0].status}|${storyMock.storyQuestView[0].canStart}`, 'done|false')

// 2026-12-17 批次22「换地图」：解锁新 tier → 自动迁往该批代表地（只升不降）
check('★换地图：第一步完成后自动迁往二阶地', s1.switchedTo, 'feiying_cave')
check('★换地图：current 已切到二阶地', storyMock.practice.spiritLand.current, 'feiying_cave')
check('幂等返回不带 switchedTo（老档不补切）', storyMock.completeStoryQuest('story_cave').switchedTo, undefined)
check('幂等不改变 current', storyMock.practice.spiritLand.current, 'feiying_cave')

// 2026-12-25 批次 22-B：剧情战进行中 → 视图显示 fighting（这步不可再接取）
const storyBattleMock = makeMock({ level: 6, practice: { spiritLand: storyLandState() } })
storyBattleMock.secretRealm.run = { storyQuestId: 'story_cave', status: 'fighting' }
const battleView = storyBattleMock.storyQuestView[0]
check('剧情视图：战斗中 = fighting / 不可再接取', `${battleView.status}|${battleView.canStart}`, 'fighting|false')
storyBattleMock.secretRealm.run.status = 'finished'
check('剧情视图：战斗结束未胜 → 回到 ready 可重试', storyBattleMock.storyQuestView[0].status, 'ready')

// 只升不降：已手动切到更高 tier 后，完成低 tier 任务不回退
const storyMock3 = makeMock({ level: 9, practice: { spiritLand: { current: 'feiying_secret', unlocked: ['feiying_secret'] } } })
const s3 = storyMock3.completeStoryQuest('story_valley')
check('★换地图：已手动在五阶，完成二阶任务不回退', s3.switchedTo, null)
check('★换地图：current 保持五阶', storyMock3.practice.spiritLand.current, 'feiying_secret')

const storyMock2 = makeMock({ level: 9, practice: { spiritLand: storyLandState() } })
const s2 = storyMock2.completeStoryQuest('story_valley')
check('剧情：第二步解锁三阶 2 块', s2.lands.length, 2)
check('★换地图：第二步自动迁往三阶代表地', s2.switchedTo, 'zhengjia_core')
check('★换地图：第二步 current = 三阶地', storyMock2.practice.spiritLand.current, 'zhengjia_core')
check(
  '剧情：三阶兽器地可用于金丹门槛',
  isTierAtLeast(SPIRIT_LAND_MAP.wanshou_valley.tier, '3'),
  true
)

// —— 2026-12-25 批次 22-B：剧情任务接取 / 放弃 / 状态机（pending）——
const acceptMock = makeMock({ level: 6, practice: { spiritLand: storyLandState() } })
check('默认剧情接取为空', defaults.story.pending, null)
const acc1 = acceptMock.acceptStoryQuest('story_cave')
check('接取：第一步成功', acc1.ok, true)
check('接取：pending 写入', acceptMock.faction.story.pending, 'story_cave')
check('接取：视图变 accepted / 仍可开打', `${acceptMock.storyQuestView[0].status}|${acceptMock.storyQuestView[0].canStart}`, 'accepted|true')
check('接取：pendingStoryQuestId getter', acceptMock.pendingStoryQuestId, 'story_cave')
check('接取：同一步重复接取幂等', acceptMock.acceptStoryQuest('story_cave').ok, true)
check('接取：境界不够的步被拒', acceptMock.acceptStoryQuest('story_valley').ok, false)
const accMock2 = makeMock({ level: 9, practice: { spiritLand: storyLandState() } })
// 飞鹰门单测 mock 没挂 secretRealm 的 action；放弃时会清已结束的剧情 run，这里给个同口径桩
accMock2.clearSecretRealmRun = function () {
  this.secretRealm.run = null
  this.saveData()
}
accMock2.acceptStoryQuest('story_cave')
check('接取：手上已有一步 → 不能换接', accMock2.acceptStoryQuest('story_valley').ok, false)
check('放弃：返回 ok', accMock2.abandonStoryQuest().ok, true)
check('放弃：pending = null', accMock2.faction.story.pending, null)
check('放弃：视图回到 ready', accMock2.storyQuestView[0].status, 'ready')
accMock2.acceptStoryQuest('story_cave')
accMock2.secretRealm.run = { mode: 'story', storyQuestId: 'story_cave', status: 'fighting' }
check('放弃：战斗进行中被拒', accMock2.abandonStoryQuest().ok, false)
check('接取：战斗进行中不能换接', accMock2.acceptStoryQuest('story_valley').ok, false)
accMock2.secretRealm.run.status = 'finished'
check('放弃：战斗结束后可放弃', accMock2.abandonStoryQuest().ok, true)
const autoClearMock = makeMock({ level: 6, practice: { spiritLand: storyLandState() } })
autoClearMock.acceptStoryQuest('story_cave')
autoClearMock.completeStoryQuest('story_cave')
check('胜利结算：自动清掉 pending', autoClearMock.faction.story.pending, null)
const pendingHealMock = makeMock({ level: 6, practice: { spiritLand: storyLandState() } })
pendingHealMock.faction.story.pending = 'not_a_quest'
const pendingHealChanged = factionActions.normalizeFactionOnLoad.call(pendingHealMock)
check('归一化：脏 pending 被清掉', pendingHealMock.faction.story.pending, null)
check('归一化：记一次 changed', pendingHealChanged, true)
const pendingHealMock2 = makeMock({ level: 6, practice: { spiritLand: storyLandState() } })
pendingHealMock2.faction.story.done = ['story_cave']
pendingHealMock2.faction.story.pending = 'story_cave'
factionActions.normalizeFactionOnLoad.call(pendingHealMock2)
check('归一化：已打完的 pending 被清掉', pendingHealMock2.faction.story.pending, null)

// —— 2026-12-25 批次 22-B：飞鹰门传讯鸦书（有鸦巢才发 · 全境界弹第 3 档 · sent 幂等）——
check('传讯鸦书：无鸦巢不发', shouldSendStoryRavenLetterOf({ rookeryLevel: 0 }), false)
check('传讯鸦书：有鸦巢即发（练气）', shouldSendStoryRavenLetterOf({ rookeryLevel: 1, level: 6 }), true)
check('传讯鸦书：筑基后照发（与上新不同）', shouldSendStoryRavenLetterOf({ rookeryLevel: 1, level: 21 }), true)
const storyLetter = ravenLetterOf('faction_story', { name: '洞府余烬' })
check(
  '传讯鸦书文案：标题 / 跳内政 / 带任务名',
  `${storyLetter.title}|${storyLetter.subTab}|${storyLetter.buttonText.includes('飞鹰门')}|${storyLetter.message.includes('洞府余烬')}`,
  '飞鹰门传讯|affairs|true|true'
)

const storyRaven = makeMock({
  level: 6,
  estate: { buildings: { manor: 1 } },
  practice: { spiritLand: storyLandState() }
})
check('传讯：未建鸦巢 → 不发', storyRaven.checkStoryRavenLetters(), 0)
check('传讯：未建鸦巢 → sent 仍空', storyRaven.faction.story.sent.length, 0)
check('传讯：未建鸦巢 → 邮箱空', storyRaven.raven.letters.length, 0)

const storyRavenBuilt = makeMock({
  level: 6,
  estate: { buildings: { manor: 1, rookery: 1 } },
  practice: { spiritLand: storyLandState() }
})
const heardStoryRaven = []
const offStoryRaven = onRavenLetter((letter, meta) =>
  heardStoryRaven.push({ kind: letter.kind, silent: !!meta?.silent })
)
check('传讯：建鸦巢 + 到境界 → 送达 1 封', storyRavenBuilt.checkStoryRavenLetters(), 1)
check('传讯：记 sent', storyRavenBuilt.faction.story.sent.join(','), 'story_cave')
check(
  '传讯：入邮箱且为 faction_story',
  `${storyRavenBuilt.raven.letters.length}|${storyRavenBuilt.raven.letters[0].kind}`,
  '1|faction_story'
)
check(
  '传讯：弹第 3 档（非静默）',
  heardStoryRaven.length === 1 && heardStoryRaven[0].silent === false,
  true
)
check('传讯：幂等（再查不重发）', storyRavenBuilt.checkStoryRavenLetters(), 0)
check('传讯：幂等后邮箱仍 1 封', storyRavenBuilt.raven.letters.length, 1)
check('传讯：境界不够的步不发', storyRavenBuilt.faction.story.sent.includes('story_valley'), false)
storyRavenBuilt.level = 9
check('传讯：升到境界再送第二步', storyRavenBuilt.checkStoryRavenLetters(), 1)
check('传讯：第二步记 sent', storyRavenBuilt.faction.story.sent.join(','), 'story_cave,story_valley')

// 后建鸦巢补发一次：前期没鸦巢（不发不记），建完把攒下的步一次补齐；已打完的步不补
const storyRavenLate = makeMock({
  level: 9,
  estate: { buildings: { manor: 1 } },
  practice: { spiritLand: storyLandState() }
})
storyRavenLate.faction.story.done = ['story_cave']
check('传讯：未建鸦巢前送不到', storyRavenLate.checkStoryRavenLetters(), 0)
storyRavenLate.estate.buildings.rookery = 1
check('传讯：后建鸦巢补发一次（已完成的步不补）', storyRavenLate.checkStoryRavenLetters(), 1)
check('传讯：补发记 story_valley', storyRavenLate.faction.story.sent.join(','), 'story_valley')
check('传讯：补发后幂等', storyRavenLate.checkStoryRavenLetters(), 0)

// 筑基后（第 3 档照弹）：与上新 / 月俸簿的「筑基后停用」不同
const storyRavenAsc = makeMock({
  level: 21,
  estate: { buildings: { manor: 1, rookery: 1 } },
  practice: { spiritLand: storyLandState() }
})
storyRavenAsc.faction.story.done = ['story_cave', 'story_valley', 'story_core']
check('传讯：筑基后仍送达未完成步', storyRavenAsc.checkStoryRavenLetters(), 1)
check('传讯：筑基后无静默标记', heardStoryRaven[heardStoryRaven.length - 1]?.silent, false)
offStoryRaven()

// —— 2026-12-25 批次 22-B：剧情战引擎（runSegment story 分支 + store 结算）——
const storyUnit = stats =>
  makeUnit({ uid: 'player', source: 'player', refId: 'player', name: '桂冈', level: 6, realm: '练气六层', stats })
const storyRunShape = floor => ({
  mode: 'story',
  storyQuestId: 'story_cave',
  floor,
  startFloor: floor,
  highestFloorReached: floor - 1,
  difficulty: 3,
  buffs: [],
  withdrawn: [],
  permadeath: true,
  autoRetreatPct: 0
})
const winSeg = runSegment({
  run: storyRunShape(25),
  partyBase: [storyUnit({ health: 1e9, maxHealth: 1e9, damage: 1e9, defense: 1e9, speed: 99999 })],
  rng: () => 0.5
})
check('剧情战引擎：胜利收尾', `${winSeg.run.status}|${winSeg.result?.outcome}`, 'finished|victory')
check('剧情战引擎：不进 Buff 门', winSeg.pendingBuff, null)
check('剧情战引擎：只打一层（floor 25 / 最高层 25）', `${winSeg.run.floor}|${winSeg.run.highestFloorReached}`, '25|25')
check(
  '剧情战引擎：零掉落（灵石/宝匣/符/石/灵植/残页）',
  `${winSeg.loot.spiritual}|${winSeg.loot.chests}|${winSeg.loot.fateCharms}|${winSeg.loot.refinementStones}|${winSeg.loot.plants}|${winSeg.loot.craftFragments}`,
  '0|0|0|0|0|0'
)
check('剧情战引擎：不写首破', Object.keys(winSeg.firstClears).length, 0)
check('剧情战引擎：带出 BOSS 名', String(winSeg.result?.enemyName || '').length > 0, true)
check('剧情战引擎：胜利时间成本 1 天', timeCostDaysOf(winSeg.run.highestFloorReached, 25), 1)
const loseSeg = runSegment({
  run: storyRunShape(25),
  partyBase: [storyUnit({ health: 1, maxHealth: 1, damage: 0, defense: 0, speed: 0 })],
  rng: () => 0.5
})
check('剧情战引擎：败者收尾', `${loseSeg.run.status}|${loseSeg.result?.outcome}`, 'finished|defeat')
check(
  '剧情战引擎：败时最高层仍是 24（时间 0 天）',
  `${loseSeg.run.highestFloorReached}|${timeCostDaysOf(loseSeg.run.highestFloorReached, 25)}`,
  '24|0'
)
check(
  '剧情战引擎：败时也无掉落 / 不写首破',
  `${loseSeg.loot.spiritual}|${Object.keys(loseSeg.firstClears).length}`,
  '0|0'
)

// store 级剧情战（startStorySecretRealmRun → 结算 → 解锁 / 失败保留 pending）要 import
// `stores/modules/secretRealm.js`，该文件有省略扩展名的 import（`../../plugins/gameClock` 等），
// 裸 Node 解析不了 —— 与 `scripts/lib/offline-cap-entry.mjs` 一样需 esbuild 打包后跑；
// 本文件只留纯函数级断言，store 级走一次性打包探针 + 实机手测。

// ================= 十二、飞鹰阁货架（B8-b）=================
check('功法阶：练气篇 = 1', artTierOf(QI_ARTS.find(a => a.grade.startsWith('qi_'))), 1)
check('功法阶：筑基级 = 2', artTierOf(QI_ARTS.find(a => a.grade.startsWith('foundation_'))), 2)
check('功法阶：金丹级 = 3', artTierOf(QI_ARTS.find(a => a.grade.startsWith('core_'))), 3)
const qiArtsPool = rollVaultArts({ arts: QI_ARTS, knownIds: [], innerLevel: 8, count: 9, rng: zero, startId: 1 })
check('练气段按 count 取满（池子已扩到 90 本）', qiArtsPool.length, 9)
checkTrue(
  '飞鹰阁功法栏只卖心法',
  qiArtsPool.every(entry => QI_ART_MAP[entry.artId]?.category === '心法')
)
checkTrue(
  '练气段只刷一阶 / 二阶',
  qiArtsPool.every(entry => QI_ART_MAP[entry.artId]?.tier <= 2)
)
const knownPool = rollVaultArts({
  arts: QI_ARTS,
  knownIds: ['beast_vessel_found'],
  innerLevel: 8,
  count: 9,
  rng: zero,
  startId: 1
})
check('排除已学会的功法', knownPool.some(entry => entry.artId === 'beast_vessel_found'), false)
check('练气段刷不到金丹功法', qiArtsPool.some(entry => entry.artId === 'beast_vessel_core'), false)

// ---- 上线锁定已解除（2026-12-24 批次 24 第 4 步）：《同源归一真经》回池、金丹重新可达 ----
check('《同源归一真经》已解锁（无 vaultLocked 标记）', !!QI_ART_MAP.beast_vessel_core?.vaultLocked, false)
for (const lv of [12, 20, 22]) {
  const pool = rollVaultArts({ arts: QI_ARTS, knownIds: [], innerLevel: lv, count: 999, rng: zero, startId: 1 })
  check(
    `筑基/金丹段（${lv} 级）刷到《同源归一真经》`,
    pool.filter(entry => entry.artId === 'beast_vessel_core').length,
    1
  )
}
const foundationVaultRoll = rollVaultArts({ arts: QI_ARTS, knownIds: [], innerLevel: 12, count: 999, rng: zero, startId: 1 })
check('筑基段池 = 13 T2 + 9 T3 = 22（已解锁）', foundationVaultRoll.length, 22)
check(
  '功法价格落在 200~300',
  qiArtsPool.every(entry => entry.price >= 200 && entry.price <= 300),
  true
)

// ---- 3~5 层功法栏保底（2026-11-22 S1）：固定刷《双根御兽篇》 ----
const earlyVault = rollVaultArts({
  arts: QI_ARTS,
  knownIds: [],
  innerLevel: 4,
  count: 2,
  rng: zero,
  startId: 1,
  focusArtId: 'beast_vessel_dual'
})
check('四层保底：第一位 = 双根御兽篇', earlyVault[0]?.artId, 'beast_vessel_dual')
check('四层保底：带 focus 标记', earlyVault[0]?.focus, true)
check('四层保底：库位仍 2 个', earlyVault.length, 2)
const learnedVault = rollVaultArts({
  arts: QI_ARTS,
  knownIds: ['beast_vessel_dual'],
  innerLevel: 4,
  count: 2,
  rng: zero,
  startId: 1,
  focusArtId: 'beast_vessel_dual'
})
check('学会后保底位消失', learnedVault.some(entry => entry.artId === 'beast_vessel_dual'), false)
const sixVault = rollVaultArts({ arts: QI_ARTS, knownIds: [], innerLevel: 6, count: 2, rng: zero, startId: 1 })
check('不给 focusArtId 时没有保底位', sixVault.every(entry => entry.focus !== true), true)
const goodsPool = [
  { id: 'm1', name: '甲', category: '灵植', tier: 2 },
  { id: 'm2', name: '乙', category: '灵器', tier: 2 },
  { id: 'm3', name: '丙', category: '灵兽', tier: 3 },
  { id: 'm4', name: '丁', category: '灵植', tier: 1 },
  { id: 'm5', name: '戊', category: '灵材', tier: 2 }
]
const goodsShelf = rollVaultGoods({ pool: goodsPool, innerLevel: 8, count: 6, rng: zero, startId: 1 })
check('练气段物资栏：一阶 + 二阶都出', goodsShelf.length, 3)
check('练气段不出三阶货', goodsShelf.some(entry => entry.baseId === 'm3'), false)
check('物资栏：二阶灵器 = 347', goodsShelf.find(e => e.baseId === 'm2')?.price, 347)
check('物资栏：二阶灵植 = 35', goodsShelf.find(e => e.baseId === 'm1')?.price, 35)
check('物资栏：灵材不进池（2026-12-02 删除灵材购买）', goodsShelf.some(e => e.baseId === 'm5'), false)
const goodsFoundation = rollVaultGoods({ pool: goodsPool, innerLevel: 12, count: 6, rng: zero })
check('筑基段物资栏挂二阶+三阶', goodsFoundation.length, 3)
check('功法价格随机区间', artPriceOf({}, zero), 200)

// —— 飞鹰阁购买（store） ——
const vaultMock = makeMock({ level: 8, contribution: 0 })
vaultMock.faction.contribution = 300
vaultMock.practice = { qiArts: { known: {} } }
vaultMock.learnQiArt = function (id) {
  this.learned = id
  return { success: true, artId: id }
}
vaultMock.faction.vault.arts = [
  { id: 'va1', artId: 'beast_vessel_found', price: 250, sold: false }
]
const boughtArt = vaultMock.buyVaultArt('va1')
check('换功法：成功', boughtArt.ok, true)
check('换功法：扣 250 贡献点', vaultMock.faction.contribution, 50)
check('换功法：学会该功法', vaultMock.learned, 'beast_vessel_found')
check('换功法：货架标记已换走', vaultMock.faction.vault.arts[0].sold, true)
check('换功法：不能换第二次', vaultMock.buyVaultArt('va1').ok, false)

const poorMock = makeMock({ level: 8 })
poorMock.faction.contribution = 100
poorMock.practice = { qiArts: { known: {} } }
poorMock.learnQiArt = () => ({ success: true })
poorMock.faction.vault.arts = [{ id: 'va2', artId: 'beast_roar', price: 250, sold: false }]
check('贡献点不够换不了', poorMock.buyVaultArt('va2').ok, false)
check('换不了就不扣点', poorMock.faction.contribution, 100)

const goodsMock = makeMock({ level: 8 })
goodsMock.faction.contribution = 1000
goodsMock.practice = { qiArts: { known: {} } }
goodsMock.items = []
goodsMock.gainItem = function (item) {
  this.items = [...this.items, item]
}
goodsMock.faction.vault.goods = [
  { id: 'vg1', baseId: 'x_lingzhi_0021', category: '灵植', tier: 2, price: 35, sold: false }
]
const boughtGoods = goodsMock.buyVaultGoods('vg1')
check('换物资：成功', boughtGoods.ok, true)
check('换物资：进背包', goodsMock.items.length, 1)
check('换物资：扣点', goodsMock.faction.contribution, 965)
check('换物资：库位空掉', goodsMock.faction.vault.goods[0].sold, true)
goodsMock.faction.vault.goods.push({
  id: 'vg2',
  baseId: 'x_lingzhi_0021',
  category: '灵植',
  tier: 2,
  price: 35,
  sold: false
})
check('换物资：不限购，另一位还能买', goodsMock.buyVaultGoods('vg2').ok, true)
check('换物资：买完扣到 930', goodsMock.faction.contribution, 930)

// —— 手动刷新：50 → 100 → 200 → 400 ——
const refreshVaultMock = makeMock({ level: 8 })
refreshVaultMock.faction.contribution = 1000
refreshVaultMock.practice = { qiArts: { known: {} } }
refreshVaultMock.faction.vault.monthKey = monthIndexOf(0)
const refresh1 = refreshVaultMock.manualRefreshVault({ rng: zero })
check('手动刷新第 1 次 50', refresh1.cost, 50)
check('手动刷新后余额', refreshVaultMock.faction.contribution, 950)
const refresh2 = refreshVaultMock.manualRefreshVault({ rng: zero })
check('手动刷新第 2 次 100', refresh2.cost, 100)
check('手动刷新计数', refreshVaultMock.faction.vault.manualRefreshUsed, 2)

// —— 池空禁用刷新（2026-12-24）：本段心法全学完 → 不扣点、不刷、计数不动 ——
const exhaustedIds = vaultArtPoolOf({ arts: QI_ARTS, knownIds: [], innerLevel: 20 }).map(a => a.id)
check('筑基段心法池 22 本（夹具）', exhaustedIds.length, 22)
const exhaustedMock = makeMock({ level: 20 })
exhaustedMock.practice = {
  qiArts: { known: Object.fromEntries(exhaustedIds.map(id => [id, { level: 1 }])) }
}
exhaustedMock.faction.contribution = 5000
exhaustedMock.faction.vault.monthKey = monthIndexOf(0)
check('池空：getter 命中', exhaustedMock.vaultArtPoolEmpty, true)
const blockedRefresh = exhaustedMock.manualRefreshVault({ rng: zero })
check('池空：刷新被拦', blockedRefresh.ok, false)
check('池空：拦截文案提示已学完', /已全部学完/.test(blockedRefresh.message || ''), true)
check('池空：不扣贡献点', exhaustedMock.faction.contribution, 5000)
check('池空：不累加刷新次数', exhaustedMock.faction.vault.manualRefreshUsed, 0)
const partialMock = makeMock({ level: 20 })
partialMock.practice = {
  qiArts: { known: Object.fromEntries(exhaustedIds.slice(1).map(id => [id, { level: 1 }])) }
}
partialMock.faction.contribution = 5000
partialMock.faction.vault.monthKey = monthIndexOf(0)
check('池剩 1 本：getter 未命中', partialMock.vaultArtPoolEmpty, false)
check('池剩 1 本：仍可刷', partialMock.manualRefreshVault({ rng: zero }).ok, true)
check('池剩 1 本：扣首档 50', partialMock.faction.contribution, 4950)
check('池剩 1 本：刷出的就是剩下那本', partialMock.faction.vault.arts.map(e => e.artId).join(','), exhaustedIds[0])

// —— 月刷重置 ——
const monthResetMock = makeMock({ level: 8 })
monthResetMock.practice = { qiArts: { known: {} } }
monthResetMock.faction.vault.manualRefreshUsed = 3
monthResetMock.faction.vault.monthKey = 0
check('同月不重刷', monthResetMock.refreshVault(DAY), false)
check('下月重刷', monthResetMock.refreshVault(MONTH, { rng: zero }), true)
check('月刷重置手动刷新价', monthResetMock.faction.vault.manualRefreshUsed, 0)
check('月刷后功法栏非空', monthResetMock.faction.vault.arts.length > 0, true)
check('月刷后物资栏 6 位', monthResetMock.faction.vault.goods.length, 6)

// —— 飞鹰阁上新传书：鸦巢 + 飞鹰阁已开 + 未筑基，只随自动月刷弹 ——
check('上新：无鸦巢不弹', shouldNotifyVaultRestockOf({ rookeryLevel: 0, level: 4, vaultUnlocked: true }), false)
check('上新：飞鹰阁未开不弹', shouldNotifyVaultRestockOf({ rookeryLevel: 1, level: 3, vaultUnlocked: false }), false)
check('上新：鸦巢 + 飞鹰阁 + 练气四层弹', shouldNotifyVaultRestockOf({ rookeryLevel: 1, level: 4, vaultUnlocked: true }), true)
check('上新：筑基后取消', shouldNotifyVaultRestockOf({ rookeryLevel: 1, level: 21, vaultUnlocked: true }), false)
const restockText = vaultRestockMessageOf()
check('上新：文案含迅风鸦 / 老九 / 飞鹰阁上新', /迅风鸦/.test(restockText) && /老九/.test(restockText) && /飞鹰阁上新/.test(restockText), true)

let restockEvents = 0
const offRestock = onVaultRestock(() => { restockEvents += 1 })
const restockMock = makeMock({ level: 4 })
restockMock.estate.buildings.rookery = 1
restockMock.practice = { qiArts: { known: {} } }
restockMock.faction.lastRealMs = 1000
restockMock.faction.realSeconds = 0
const restockStep = (opts = {}) => {
  restockMock.faction.lastRealMs += MONTH * 1000
  factionActions.advanceFactionReal.call(restockMock, restockMock.faction.lastRealMs, { rng: zero, ...opts })
}
restockStep()
check('上新：自动月刷弹 1 次', restockEvents, 1)
restockStep({ silent: true })
check('上新：离线静默不弹', restockEvents, 1)
restockMock.level = 21
restockStep()
check('上新：筑基后不弹', restockEvents, 1)
restockMock.level = 4
restockMock.estate.buildings.rookery = 0
restockStep()
check('上新：拆了鸦巢不弹', restockEvents, 1)

// —— 老九到货（2026-12-24 C 定案）：鸦巢已建即入落盘鸦书邮箱（全境界）；
//    练气弹第 3 档，筑基及以上静默入邮箱不弹窗；未建鸦巢仍走第 2 档横幅 ——
check('传书条件：无鸦巢不启用', shouldSendRavenLetterOf({ rookeryLevel: 0, level: 8 }), false)
check('传书条件：筑基后停用（上新 / 月俸簿）', shouldSendRavenLetterOf({ rookeryLevel: 1, level: 21 }), false)
check('传书条件：鸦巢已建 + 未筑基启用', shouldSendRavenLetterOf({ rookeryLevel: 1, level: 8 }), true)
check('到货鸦书：无鸦巢不启用', shouldSendDeliveryRavenLetterOf({ rookeryLevel: 0 }), false)
check('到货鸦书：鸦巢已建 + 练气启用', shouldSendDeliveryRavenLetterOf({ rookeryLevel: 1 }), true)
check(
  '到货鸦书：鸦巢已建 + 筑基后仍启用（全境界）',
  shouldSendDeliveryRavenLetterOf({ rookeryLevel: 1, level: 21 }),
  true
)
const deliveryLetter = ravenLetterOf('delivery', { name: '青玉符', price: 694, gap: 194 })
check(
  '到货鸦书：文案含迅风鸦 / 货名 / 补款 / 飞鹰阁',
  /迅风鸦/.test(deliveryLetter.message) &&
    /青玉符/.test(deliveryLetter.message) &&
    /补 194 点/.test(deliveryLetter.message) &&
    /飞鹰阁/.test(deliveryLetter.message),
  true
)

const deliveryLetters = []
const deliveryMetas = []
const offDeliveryLetter = onRavenLetter((letter, meta) => {
  if (letter.kind === 'delivery') {
    deliveryLetters.push(letter)
    deliveryMetas.push(meta)
  }
})
let brokerBanners = 0
const offBrokerBanner = onDing(payload => {
  if (payload.kind === 'broker') brokerBanners += 1
})
const makeDeliveryMock = (rookery, level) => {
  const m = makeMock({ level })
  m.estate.buildings.rookery = rookery
  m.faction.vault.broker = {
    chosenTag: 'test',
    deliverBaseId: ITEM_POOL[0].id,
    price: 100,
    gap: 0,
    readyAt: 0
  }
  return m
}
const bannerMock = makeDeliveryMock(0, 8)
check('到货：无鸦巢仍交货', bannerMock.settleBroker({ rng: zero }), true)
check('到货：无鸦巢不发鸦书', deliveryLetters.length, 0)
check('到货：无鸦巢仍发横幅', brokerBanners, 1)

const letterMock = makeDeliveryMock(1, 8)
check('到货：鸦巢已建照常交货', letterMock.settleBroker({ rng: zero }), true)
check('到货：鸦巢已建发鸦书 1 封', deliveryLetters.length, 1)
check('到货：鸦巢已建不再发横幅', brokerBanners, 1)
check('到货：练气段到货弹窗（非静默）', deliveryMetas[0]?.silent, false)
check('到货：鸦书进落盘邮箱', letterMock.raven.letters.some(l => l.kind === 'delivery'), true)
check('到货：鸦书未读计数增加', letterMock.ravenUnreadCount > 0, true)

const silentMock = makeDeliveryMock(1, 8)
silentMock.settleBroker({ rng: zero, silent: true })
check('到货：离线静默不发鸦书', deliveryLetters.length, 1)

const ascMock = makeDeliveryMock(1, 21)
ascMock.settleBroker({ rng: zero })
check('到货：筑基后仍发鸦书（进邮箱）', deliveryLetters.length, 2)
check('到货：筑基后静默不弹窗', deliveryMetas[1]?.silent, true)
check('到货：筑基后不再发横幅', brokerBanners, 1)
const ascStored = ascMock.raven.letters.find(l => l.kind === 'delivery')
check('到货：筑基后鸦书落进邮箱 state 且未读', !!ascStored && ascStored.read === false, true)
offDeliveryLetter()
offBrokerBanner()
offRestock()

// —— 老九在途订单：月刷 / 手动刷新都不许丢（2026-11-10 需求）——
// 货架 8 个库位是月刷整体重随的（`rollVaultShelf` 覆盖 arts / goods），
// 但 `vault.broker` 不在它的覆盖范围里 —— 否则玩家一刷新就白丢 500 点。
const surviveMock = makeMock({ level: 8 })
surviveMock.faction.contribution = 500
surviveMock.practice = { qiArts: { known: {} } }
surviveMock.orderBroker({ rng: zero })
const surviveReadyAt = surviveMock.faction.vault.broker.readyAt
surviveMock.refreshVault(MONTH * 3, { rng: zero })
check('老九：月刷不丢在途订单', !!surviveMock.faction.vault.broker, true)
check('老九：月刷不改到货时刻', surviveMock.faction.vault.broker.readyAt, surviveReadyAt)
surviveMock.faction.contribution = 5000
surviveMock.manualRefreshVault({ rng: zero })
check('老九：手动刷新不丢在途订单', !!surviveMock.faction.vault.broker, true)

// 到货后**再刷两轮** —— 待领取的货同样不能被周期刷新刷掉（2026-11-10 核心需求）
surviveMock.chooseBrokerTag(surviveMock.faction.vault.broker.tags[0], { rng: zero })
surviveMock.faction.contribution = 5000
surviveMock.faction.realSeconds = surviveMock.faction.vault.broker.readyAt
surviveMock.settleBroker({ rng: zero, silent: true })
check('老九：到点进入待领取', !!surviveMock.faction.vault.delivery, true)
surviveMock.refreshVault(MONTH * 6, { rng: zero })
check('老九：月刷不丢待领取的货', !!surviveMock.faction.vault.delivery, true)
surviveMock.manualRefreshVault({ rng: zero })
check('老九：手动刷新不丢待领取的货', !!surviveMock.faction.vault.delivery, true)

// ================= 十三、老九订货（2026-11-06 改：预扣 500、实价 ×2 多退少补）=================
check('老九价 = 货架价 ×2（二阶灵材 35 → 70）', brokerPriceOf({ id: 'x', category: '灵材', tier: 2 }), 70)
check('老九价 = 货架价 ×2（二阶灵器 347 → 694）', brokerPriceOf({ id: 'y', category: '灵器', tier: 2 }), 694)

const brokerMock = makeMock({ level: 8 })
brokerMock.faction.contribution = 500
brokerMock.practice = { qiArts: { known: {} } }
brokerMock.items = []
brokerMock.gainItem = function (item) {
  this.items = [...this.items, item]
}
const ordered = brokerMock.orderBroker({ rng: zero })
check('老九：下单成功', ordered.ok, true)
check('老九：预扣 500 点', brokerMock.faction.contribution, 0)
check('老九：亮出 4~5 个标签', brokerMock.faction.vault.broker.tags.length <= 5, true)
check('老九：标签不为空', brokerMock.faction.vault.broker.tags.length > 0, true)
check('老九：到货时刻 = 一单一个月', brokerMock.faction.vault.broker.readyAt, 30 * FACTION_SECONDS_PER_DAY)
check('老九：一单未完不能下第二单', brokerMock.orderBroker({ rng: zero }).ok, false)
const firstTag = brokerMock.faction.vault.broker.tags[0]
const locked = brokerMock.chooseBrokerTag(firstTag, { rng: zero })
check('老九：锁标签时抽签', locked.ok, true)
check('老九：抽到 1 件货', !!brokerMock.faction.vault.broker.deliverBaseId, true)
check(
  '老九：到货价 = 该件货架价 ×2',
  brokerMock.faction.vault.broker.price,
  brokerPriceOf(itemById(brokerMock.faction.vault.broker.deliverBaseId))
)
check(
  '老九：gap = 到货价 − 预扣',
  brokerMock.faction.vault.broker.gap,
  brokerMock.faction.vault.broker.price - 500
)
check('老九：暗池抽完即删（省存档）', brokerMock.faction.vault.broker.pool, undefined)
check('老九：标签锁定后不能改', brokerMock.chooseBrokerTag(firstTag).ok, false)
check('老九：没到点不交货', brokerMock.settleBroker({ rng: zero }), false)
brokerMock.faction.realSeconds = brokerMock.faction.vault.broker.readyAt
const brokerGap = brokerMock.faction.vault.broker.gap
// gap > 0 且点数不够 → 挂起不吞货；攒够后下一拍自动交付
brokerMock.faction.contribution = 0
if (brokerGap > 0) {
  check('老九：点数不够补款时挂起', brokerMock.settleBroker({ rng: zero }), false)
  check('老九：挂起时订单还在', !!brokerMock.faction.vault.broker, true)
}
brokerMock.faction.contribution = 5000
const delivered = brokerMock.settleBroker({ rng: zero })
check('老九：到点交货', delivered, true)
check('老九：结算按 gap 多退少补', brokerMock.faction.contribution, 5000 - brokerGap)
check('老九：订单清空', brokerMock.faction.vault.broker, null)
// 到货 = **上架待领取**（2026-11-10）：先摆进 `vault.delivery`，玩家点「收货」才进背包
check('老九：到货先进待领取区', !!brokerMock.faction.vault.delivery, true)
check('老九：到货不自动进背包', brokerMock.items.length, 0)
// 不占 8 个库位 —— 库位每逢月刷 / 手动刷新整体重随，写进去就会被刷掉
check('老九：待领取不占物资栏库位', brokerMock.faction.vault.goods.length, 0)
check('老九：待领取不占功法栏库位', brokerMock.faction.vault.arts.length, 0)
check('老九：没收货不能下新单', brokerMock.orderBroker({ rng: zero }).ok, false)
const claimed = brokerMock.claimBrokerDelivery()
check('老九：收货成功', claimed.ok, true)
check('老九：收货后进背包', brokerMock.items.length, 1)
check('老九：收货后待领取清空', brokerMock.faction.vault.delivery, null)
check('老九：重复收货被拒', brokerMock.claimBrokerDelivery().ok, false)
check('老九：收货后可以再下单', brokerMock.orderBroker({ rng: zero }).ok, true)

const poorBroker = makeMock({ level: 8 })
poorBroker.faction.contribution = 100
check('老九：贡献点不够预扣下不了单', poorBroker.orderBroker({ rng: zero }).ok, false)

// ================= 十三之三、飞鹰阁入门心得下架（2026-12-24）=================
const manualMock = makeMock({ level: 8 })
const manualWeek = weekIndexOf(manualMock.factionLiveRealSeconds)
manualMock.faction.vault.manualWeekKey = manualWeek
manualMock.faction.vault.manualBought = 0
manualMock.arts = { unlockedArts: ['forge'] }
check('入门心得：三本未解锁艺全上架', manualMock.vaultEntryManualsView.length, 3)
manualMock.arts.unlockedArts = ['forge', 'alchemy']
check('入门心得：已解锁的下架不显示', manualMock.vaultEntryManualsView.map(m => m.art).includes('alchemy'), false)
check('入门心得：已解锁下架后剩 2 本', manualMock.vaultEntryManualsView.length, 2)
manualMock.faction.vault.manualBought = 1
check('入门心得：本周买满后全部下架', manualMock.vaultEntryManualsView.length, 0)
manualMock.faction.vault.manualWeekKey = manualWeek - 1
check('入门心得：下周周键一翻重新上架', manualMock.vaultEntryManualsView.length, 2)

// ================= 十三之四、老九货不对板修复（2026-12-24）=================
const brokerTagsFixture = {
  a: { top: ['锋锐'], mid: ['飞剑'], base: ['灵器'] },
  b: { top: ['镇邪'], mid: ['短柄'], base: ['灵器'] },
  c: { top: [], mid: ['草'], base: ['灵植', '木'] }
}
const fixtureTagsOf = id => brokerTagsFixture[id]
check('老九标签：顶层特征词优先于中层泛词', brokerTagsOf(['a', 'b', 'c'], fixtureTagsOf, 5).slice(0, 2).join(','), '锋锐,镇邪')
check('老九标签：中层补齐', brokerTagsOf(['a', 'b', 'c'], fixtureTagsOf, 5).includes('草'), true)
check('老九抽签：顶层命中 8 权重压过中层', brokerDrawOf(['a', 'b', 'c'], '锋锐', fixtureTagsOf, () => 0.999)[0], 'a')
check('老九抽签：底层命中 2 权重、无关货不入池', brokerDrawOf(['a', 'b', 'c'], '灵器', fixtureTagsOf, () => 0.999)[0], 'b')
const samplePool = rollBrokerPool({
  pool: ITEM_POOL,
  masters: PLAYER_FATES.map(f => f.id),
  innerLevel: 8,
  harmonyOf: bestHarmonyOf,
  rng: zero
})
const sampleTags = brokerTagsOf(samplePool, itemTagsOf)
check('老九：实池亮标签含顶层特征词', sampleTags.some(tag => samplePool.some(id => (itemTagsOf(id)?.top || []).includes(tag))), true)
const matchMock = makeMock({ level: 8 })
matchMock.faction.contribution = 50000
let brokerOrders = 0
let brokerMismatch = 0
for (let i = 0; i < 60; i += 1) {
  const order = matchMock.orderBroker({ rng: zero })
  if (!order.ok) break
  const tag = order.tags[(i * 7) % order.tags.length]
  const locked = matchMock.chooseBrokerTag(tag, { rng: () => (i % 10) / 10 })
  const delivered = itemById(matchMock.faction.vault.broker.deliverBaseId)
  const t = itemTagsOf(delivered?.id)
  const hasTag = [...(t?.top || []), ...(t?.mid || []), ...(t?.base || [])].includes(tag)
  if (!locked.ok || !hasTag) brokerMismatch += 1
  brokerOrders += 1
  matchMock.faction.vault.broker = null
}
check('老九：60 单实池全部成交', brokerOrders, 60)
check('老九：60 单实池抽签 100% 带所选标签', brokerMismatch, 0)

// ================= 十四、职位与俸禄（2026-11-06 B8-b 重标）=================
check('职位：下柱月俸 833 二阶', SALARY_RANKS[0].stone2PerMonth, 833)
check('职位：中柱月俸 1,500 二阶', SALARY_RANKS[1].stone2PerMonth, 1500)
check('职位：上柱月俸 2,500 二阶', SALARY_RANKS[2].stone2PerMonth, 2500)
check('职位：中柱门槛 = 17,000 累计', SALARY_RANKS[1].minContributionTotal, 17000)
check('职位：上柱门槛 = 240,000 累计', SALARY_RANKS[2].minContributionTotal, 240000)
check('职位：0 累计 = 下柱', rankOfContributionTotal(0).name, '下柱')
check('职位：16,999 累计 = 下柱', rankOfContributionTotal(16999).name, '下柱')
check('职位：17,000 累计 = 中柱', rankOfContributionTotal(17000).name, '中柱')
check('职位：239,999 累计 = 中柱', rankOfContributionTotal(239999).name, '中柱')
check('职位：240,000 累计 = 上柱', rankOfContributionTotal(240000).name, '上柱')
check('职位：升中柱还差 17,000', nextRankGapOf(0), 17000)
check('职位：上柱到顶后 gap = 0', nextRankGapOf(240000), 0)

check('俸禄：可提现比例 10%', SALARY_WITHDRAW_RATIO, 0.1)
check('俸禄：贡献点比例 90%', SALARY_POINTS_RATIO, 0.9)
const xiaSplit = salarySplitOf(833)
check('俸禄：下柱 833 二阶总额', xiaSplit.totalStone2, 833)
check('俸禄：下柱贡献点 750', xiaSplit.points, 750)
check('俸禄：下柱可提现 83 二阶', xiaSplit.withdrawStone2, 83)
check('俸禄：贡献点 + 可提现 = 总额', xiaSplit.points + xiaSplit.withdrawStone2, xiaSplit.totalStone2)
const zhongSplit = salarySplitOf(1500)
check('俸禄：中柱贡献点 1,350', zhongSplit.points, 1350)
check('俸禄：中柱可提现 150 二阶', zhongSplit.withdrawStone2, 150)
const shangSplit = salarySplitOf(2500)
check('俸禄：上柱贡献点 2,250', shangSplit.points, 2250)
check('俸禄：上柱可提现 250 二阶', shangSplit.withdrawStone2, 250)
const multiSplit = salarySplitOf(833 * 3)
check('俸禄：多月拆分仍守恒', multiSplit.points + multiSplit.withdrawStone2, multiSplit.totalStone2)

check('俸禄：新档只发当月', salaryDueMonths({ lastPaidMonth: -1, currentMonth: 7 }), 1)
check('俸禄：练气按月，跨 3 月补 3 个月', salaryDueMonths({ lastPaidMonth: 4, currentMonth: 7 }), 3)
check('俸禄：练气当月已发 = 0', salaryDueMonths({ lastPaidMonth: 7, currentMonth: 7 }), 0)
check(
  '俸禄：筑基后未跨年不发（0→11）',
  salaryDueMonths({ lastPaidMonth: 0, currentMonth: 11, ascended: true }),
  0
)
check(
  '俸禄：筑基后跨年发全年（0→12）',
  salaryDueMonths({ lastPaidMonth: 0, currentMonth: 12, ascended: true }),
  12
)
check(
  '俸禄：筑基后同年不发（12→23）',
  salaryDueMonths({ lastPaidMonth: 12, currentMonth: 23, ascended: true }),
  0
)
check(
  '俸禄：筑基后跨年发 12 个月（12→24）',
  salaryDueMonths({ lastPaidMonth: 12, currentMonth: 24, ascended: true }),
  12
)
check(
  '俸禄：筑基中途升境按剩余月份补（37→48 = 11 个月）',
  salaryDueMonths({ lastPaidMonth: 37, currentMonth: 48, ascended: true }),
  11
)
check('俸禄：月序号 30 天一格', salaryMonthIndexOf(86400 * 30), 1)

// ================= 六之三、开局红包（2026-11-20 直接入账） =================
check('开局红包：83 二阶 = 8,300 一阶', STARTING_GIFT.stone1, 8300)
check('开局红包：20 金页子 = 2,000 大子', STARTING_GIFT.secular, 2000)
check('开局红包：二阶口径 = 首月可提现的 10%', STARTING_GIFT.stone2, xiaSplit.withdrawStone2)
check('开局红包：大子口径 = 郑家宝阁一位凡女', STARTING_GIFT.secular, SHOP_TUNING.maiden.mortal.price)

const makeSalaryMock = () => {
  const mock = {
    isNewPlayer: true,
    level: 1,
    clockGameTime: 0,
    lastSalaryMonth: -1,
    faction: { contribution: 0, contributionTotal: 0, withdrawable: 0 },
    currency: { secular: 0, spiritual: 0, strategic: 0 },
    saveCount: 0,
    saveData() {
      this.saveCount += 1
    },
    gainCurrency(key, amount) {
      this.currency[key] = (Number(this.currency[key]) || 0) + Number(amount)
    },
    pushFactionLog() {}
  }
  for (const [key, fn] of Object.entries(salaryActions)) {
    if (typeof fn === 'function') mock[key] = fn
  }
  for (const [key, fn] of Object.entries(salaryGetters)) {
    Object.defineProperty(mock, key, {
      get() {
        return fn.call(this)
      },
      configurable: true
    })
  }
  bindRaven(mock)
  return mock
}

const giftMock = makeSalaryMock()
const gift = salaryActions.claimStartingSalary.call(giftMock)
check('开局红包：领取成功', gift.ok, true)
check('开局红包：灵石入袋 8,300 一阶', giftMock.currency.spiritual, 8300)
check('开局红包：现银入袋 2,000 大子', giftMock.currency.secular, 2000)
check('开局红包：领取即不再是新玩家', giftMock.isNewPlayer, false)
check('开局红包：领取后 lastSalaryMonth 对齐当月', giftMock.lastSalaryMonth, 0)
check('开局红包：只能领一次', salaryActions.claimStartingSalary.call(giftMock).ok, false)
check('开局红包：重复领取不加钱', giftMock.currency.spiritual, 8300)

// 闸门：新档期间自动结算（月钩子 / 离线块末）一分不发
const gateMock = makeSalaryMock()
const blocked = salaryActions.paySalaryUpTo.call(gateMock, 86400 * 30)
check('开局红包：新档自动结算不发（首月归领取条）', blocked.points, 0)
check('开局红包：新档自动结算不动 lastSalaryMonth', gateMock.lastSalaryMonth, -1)
gateMock.isNewPlayer = false
gateMock.lastSalaryMonth = 0
const secondMonth = salaryActions.paySalaryUpTo.call(gateMock, 86400 * 30)
check('开局红包：领完红包后第 2 个月照常发', secondMonth.points, 750)

// —— 月度俸禄簿：鸦巢已建 + 未筑基 + 在线（announce）时由迅风鸦送来 ——
const stipendLetter = ravenLetterOf('stipend', {
  rank: '下柱',
  months: 1,
  points: 750,
  withdrawStone2: 83,
  withdrawable: 166
})
check(
  '俸禄鸦书：标题 / 文案 / 跳转内政',
  stipendLetter.title === '月度俸禄簿' &&
    /迅风鸦/.test(stipendLetter.message) &&
    /750/.test(stipendLetter.message) &&
    /83 二阶/.test(stipendLetter.message) &&
    stipendLetter.subTab === 'affairs',
  true
)
const stipendLetters = []
const offStipend = onRavenLetter(letter => {
  if (letter.kind === 'stipend') stipendLetters.push(letter)
})
const makeStipendMock = (rookery, level) => {
  const m = makeSalaryMock()
  m.isNewPlayer = false
  m.level = level
  m.lastSalaryMonth = 0
  m.estate = { buildings: { rookery } }
  return m
}
const noRookeryStipend = makeStipendMock(0, 8)
salaryActions.paySalaryUpTo.call(noRookeryStipend, 86400 * 30)
check('俸禄鸦书：无鸦巢不弹', stipendLetters.length, 0)

const rookeryStipend = makeStipendMock(1, 8)
salaryActions.paySalaryUpTo.call(rookeryStipend, 86400 * 30)
check('俸禄鸦书：鸦巢已建弹 1 封', stipendLetters.length, 1)
check('俸禄鸦书：带入职位与拆分', /下柱/.test(stipendLetters[0].message) && /750/.test(stipendLetters[0].message), true)
salaryActions.paySalaryUpTo.call(rookeryStipend, 86400 * 30)
check('俸禄鸦书：同月不重弹', stipendLetters.length, 1)
salaryActions.paySalaryUpTo.call(rookeryStipend, 86400 * 60, { announce: false })
check('俸禄鸦书：离线静默不弹', stipendLetters.length, 1)

const ascStipend = makeStipendMock(1, 21)
ascStipend.lastSalaryMonth = 11
const ascPay = salaryActions.paySalaryUpTo.call(ascStipend, 86400 * 30 * 12)
check('俸禄鸦书：筑基后跨年确实发了薪', ascPay.points > 0, true)
check('俸禄鸦书：筑基后跨年发薪但不弹', stipendLetters.length, 1)
offStipend()

// —— 鸦报归档与未读红点计数 ——
check(
  '鸦报：三类鸦书跳转页签',
  ravenLetterOf('restock').subTab === 'vault' &&
    ravenLetterOf('delivery').subTab === 'vault' &&
    ravenLetterOf('stipend').subTab === 'affairs',
  true
)
clearRavenLetterListeners()
const ravenMock = makeRavenMock()
check('鸦报：重置后邮箱为空', ravenMock.raven.letters.length, 0)
let archiveOpened = 0
let readChanged = 0
const offOpen = onRavenArchiveOpen(() => { archiveOpened += 1 })
const offRead = onRavenReadChange(() => { readChanged += 1 })
for (let i = 0; i < 35; i += 1) ravenMock.pushRavenLetter('restock')
check('鸦报：邮箱上限 10 封', ravenMock.raven.letters.length, 10)
check('鸦报：未读随邮箱上限封顶 10 封', ravenMock.ravenUnreadCount, 10)
check('鸦报：新到在前且逐封带 id / read', ravenMock.raven.letters[0].id > ravenMock.raven.letters[9].id && ravenMock.raven.letters.every(l => l.read === false), true)
check('鸦报：逐封带 kind / at / 文案 / 跳转', ravenMock.raven.letters.every(l => l.kind === 'restock' && Number.isFinite(l.at) && l.title && l.message && l.buttonText && l.subTab === 'vault'), true)
openRavenArchiveModal()
check('鸦报：顶栏与蓝图共用打开事件', archiveOpened, 1)
ravenMock.markRavenLetterRead(ravenMock.raven.letters[0].id)
check('鸦报：逐封标已读后未读 9 封', ravenMock.ravenUnreadCount, 9)
check('鸦报：已读未读并存于清单', ravenMock.raven.letters.some(l => l.read) && ravenMock.raven.letters.some(l => !l.read), true)
check('鸦报：已读变化广播一次', readChanged, 1)
ravenMock.markRavenLetterRead()
check('鸦报：全部标已读后未读清零', ravenMock.ravenUnreadCount, 0)
check('鸦报：已读变化广播两次', readChanged, 2)

// —— 落盘邮箱归一化（老档空表 / 脏条目 / 超上限截断；读写落盘由 persistence 负责）——
const ravenNorm = makeRavenMock()
check('鸦书邮箱：老档默认空表归一化无改动', ravenNorm.normalizeRavenOnLoad(), false)
ravenNorm.raven = { letters: [null, { id: 'x', kind: 3, read: 'yes' }, { id: 2, at: 'bad' }] }
check('鸦书邮箱：脏条目归一化返回有改动', ravenNorm.normalizeRavenOnLoad(), true)
check(
  '鸦书邮箱：脏条目被清理并补齐 id / kind / read',
  ravenNorm.raven.letters.length === 2 &&
    ravenNorm.raven.letters.every(
      l => Number.isFinite(l.id) && l.id > 0 && typeof l.kind === 'string' && typeof l.read === 'boolean' && typeof l.title === 'string'
    ),
  true
)
check('鸦书邮箱：补齐 id 不与已有 id 重复', new Set(ravenNorm.raven.letters.map(l => l.id)).size, 2)
const ravenOver = makeRavenMock()
ravenOver.raven = {
  letters: Array.from({ length: 15 }, (_, i) => ({
    id: i + 1,
    kind: 'restock',
    at: i,
    read: false,
    title: 't',
    message: 'm',
    buttonText: 'b',
    subTab: 'vault'
  }))
}
ravenOver.normalizeRavenOnLoad()
check('鸦书邮箱：超过 10 封归一化截断', ravenOver.raven.letters.length, 10)
offOpen()
offRead()

// ================= 汇总 =================
console.log('')
if (LIST) {
  console.log(`共 ${labels.length} 条断言`)
} else {
  const total = passed + failed
  console.log(`${passed}/${total} 通过${skipped ? `（跳过 ${skipped}）` : ''}${failed ? `，失败 ${failed}` : ''}`)
  if (failed) process.exitCode = 1
}
