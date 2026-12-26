// 家族树（《模块二》§15.6.1 / §15.6.2，2026-10-23 定稿）
//
// 树本质是**父系树**：子嗣按 Y 染判定，只有男系往下传。
//   · 第一代（桂冈亲生）：fatherId 为 null，按 motherId 挂到侍妾节点下
//   · 孙辈及以下：按 fatherId 挂到生父节点下，motherId 是空的，只有 motherName
//
// ⚠ 儿媳**不上树**（§15.6.1）：spouse 是子嗣对象里的内嵌对象，没有全局 id，
//   强行上树会逼出一套假 id，还会让「同一人」在树里出现两次。孙辈行旁注
//   `[母：张氏]` 就够了。
//
// ⚠ 本文件是**纯函数**，不读 store、不碰 DOM —— 游戏内渲染和 JSON 导出共用同一棵树。
//
// 批次 21 第 4 节 4-2（2026-12-23）：人口层接入
//   · 孙辈起无灵根凡人折叠进人口层，家族树按 `(支脉, 代)` 生成**聚合节点**
//     （「长房 · 孙辈 · 男 120 / 女 110 · 已故 37」），挂在本支脉房祖 / 上一代聚合节点下；
//   · 灵根出生物化时生父可能不在 `offspring.list`（`a_<seq>` 临时凡人父亲）——
//     按孩子的 `fatherName / branchNo / generation` 合成**虚拟凡人节点**，挂在该支脉对应代的
//     聚合节点下（虚拟父母是展示节点，不额外计入人口 / 不参与统计）；
//   · 已故数来自 `population.deadByCohort`（折叠已故 + 引擎寿终，按 `支脉|代` 归属）。

import { ELEMENTS } from './wuxing.js'
import { branchLabelOf, childFatesOf, offspringRealmNameOf, offspringRootElementsOf } from './innerCourt.js'

/** 老档兜底节点：既没有 fatherId 也没有 motherId 的子嗣挂这里，不丢人、不猜母 */
export const LOST_BRANCH_ID = '__lost__'
/** 聚合节点 id 前缀（`agg_<支脉>_<代>`） */
export const AGGREGATE_ID_PREFIX = 'agg_'
/** 虚拟凡人父亲节点 id 前缀（`virtual_<fatherId>`） */
export const VIRTUAL_ID_PREFIX = 'virtual_'

/** 代际称呼（设计代：桂冈 = 1 / 子辈 = 2 / 孙辈 = 3；代码 generation：子辈 = 1 / 孙辈 = 2） */
const GENERATION_LABELS = {
  1: '子辈',
  2: '孙辈',
  3: '曾孙辈',
  4: '玄孙辈',
  5: '来孙辈',
  6: '晜孙辈',
  7: '仍孙辈',
  8: '云孙辈',
  9: '耳孙辈'
}

/** 代际称呼：1 子辈 / 2 孙辈 / 3 曾孙辈 … 超出表用「第 N 代」 */
export const generationLabelOf = generation => {
  const g = Math.max(Math.floor(Number(generation) || 1), 1)
  return GENERATION_LABELS[g] || `第${g}代`
}

/** 聚合节点 id：`agg_<支脉>_<代>` */
export const aggregateNodeIdOf = (branchNo, generation) =>
  `${AGGREGATE_ID_PREFIX}${Math.max(Math.floor(Number(branchNo) || 0), 0)}_${Math.max(
    Math.floor(Number(generation) || 0),
    0
  )}`

const isAliveOf = node => node?.status !== 'fallen' && node?.status !== 'passed_away'

// B③（2026-12-26）：已故子嗣读档会清 `roots`，统一走 offspringRootElementsOf 从本命反推
const rootsOf = child => {
  const list = offspringRootElementsOf(child)
  return list.map(element => ELEMENTS[element] || element).filter(Boolean)
}

const fatesOf = child =>
  childFatesOf(child).map(fate => ({
    name: fate?.name || '未名',
    tier: Number(fate?.tier) || 0
  }))

/** 排序：出生早的在前，同秒按 id，保证刷新不跳行 */
const byBirth = (a, b) =>
  (Number(a?.birthTime) || 0) - (Number(b?.birthTime) || 0) ||
  String(a?.id || '').localeCompare(String(b?.id || ''))

/**
 * 子嗣 → 树节点。
 * `realm` 对无灵根子嗣是「凡人」——§15.6.1 要求无灵根只显示姓名，由渲染层决定不打印。
 */
const offspringNodeOf = child => {
  const isFemale = child?.gender === 'female'
  return {
    id: child?.id || '',
    name: child?.name || '无名',
    type: 'offspring',
    gender: child?.gender || 'male',
    generation: Number(child?.generation) || 1,
    /** 支脉房号（2026-11-19 姓名系统；仅家族树聚合节点标题用，不再附在个人名字后） */
    branchNo: Number(child?.branchNo) || 0,
    status: child?.status || 'alive',
    alive: isAliveOf(child),
    realm: child?.hasRoot ? offspringRealmNameOf(child?.realmLevel) : '凡人',
    hasRoot: !!child?.hasRoot,
    rootCount: Number(child?.rootCount) || 0,
    roots: rootsOf(child),
    fates: fatesOf(child),
    motherName: child?.motherName || '',
    /** 女儿一律当外嫁：没有建模后代，💍 叶子节点（§15.6.1） */
    marriedOut: isFemale,
    children: []
  }
}

/** 侍妾 → 树节点。寿终节点保留并变灰，子嗣分支不因她死亡而断 */
const wifeNodeOf = wife => ({
  id: wife?.id || '',
  name: wife?.name || '无名',
  type: 'wife',
  rank: Number(wife?.rank) || 1,
  status: wife?.status || 'idle',
  alive: isAliveOf(wife),
  /** 该侍妾的亲生子女数（不含孙辈；孙辈挂在儿子名下） */
  childCount: 0,
  children: []
})

/**
 * 人口层 → 「支脉 × 代」聚合节点表（key = `支脉|代`）。
 * 只数代码代 ≥ 2（子辈是第 1 代，永远在个体层）；已故数读 `population.deadByCohort`，
 * 老档 layer 没这个键时按 0 处理（不崩、不猜）。
 */
const aggregateNodesOf = population => {
  const map = new Map()
  const layer = population && typeof population === 'object' ? population : null
  if (!layer) return map

  const ensure = (branchNo, generation) => {
    const branch = Math.max(Math.floor(Number(branchNo) || 0), 0)
    const gen = Math.max(Math.floor(Number(generation) || 0), 0)
    if (gen < 2) return null
    const key = `${branch}|${gen}`
    let node = map.get(key)
    if (!node) {
      node = {
        id: aggregateNodeIdOf(branch, gen),
        name: `${branchLabelOf(branch) || '本家'} · ${generationLabelOf(gen)}`,
        type: 'aggregate',
        branchNo: branch,
        generation: gen,
        /** 存活男 / 女 / 已故人数 + 存活合计 */
        male: 0,
        female: 0,
        dead: 0,
        aliveCount: 0,
        count: 0,
        status: 'alive',
        alive: true,
        children: []
      }
      map.set(key, node)
    }
    return node
  }

  for (const cohort of layer.cohorts || []) {
    const node = ensure(cohort?.branchNo, cohort?.generation)
    if (!node) continue
    let count = 0
    for (const n of Object.values(cohort?.ages || {})) count += Math.max(Number(n) || 0, 0)
    if (cohort?.gender === 'female') node.female += count
    else node.male += count
  }

  const deadByCohort =
    layer.deadByCohort && typeof layer.deadByCohort === 'object' ? layer.deadByCohort : {}
  for (const key of Object.keys(deadByCohort)) {
    const [branchNo, generation] = String(key).split('|')
    const node = ensure(branchNo, generation)
    if (node) node.dead += Math.max(Number(deadByCohort[key]) || 0, 0)
  }

  for (const [key, node] of [...map.entries()]) {
    node.aliveCount = node.male + node.female
    node.count = node.aliveCount + node.dead
    if (node.count <= 0) {
      map.delete(key)
      continue
    }
    node.alive = node.aliveCount > 0
    node.status = node.alive ? 'alive' : 'passed_away'
  }
  return map
}

/** 虚拟凡人父亲节点（人口层物化灵根出生时的 `a_<seq>` 临时父亲；展示节点，不计人口） */
const virtualFatherNodeOf = (fatherId, child) => ({
  id: `${VIRTUAL_ID_PREFIX}${fatherId}`,
  /** 原 fatherId（`a_<seq>`），用于分组 / 导出 */
  virtualId: String(fatherId),
  name: child?.fatherName || '氏凡人',
  type: 'virtual',
  gender: 'male',
  generation: Math.max((Number(child?.generation) || 2) - 1, 1),
  branchNo: Math.max(Math.floor(Number(child?.branchNo) || 0), 0),
  status: 'alive',
  alive: true,
  marriedOut: false,
  children: []
})

/**
 * 把平铺的妻妾 + 子嗣组装成嵌套树。
 *
 * @param {object}   opts
 * @param {string}   opts.playerName  桂冈
 * @param {string}   opts.playerRealm 桂冈当前境界文案
 * @param {Array}    opts.wives       **全量**妻妾（含已故）
 * @param {Array}    opts.offspring   子嗣全量
 * @param {object}   [opts.population] 人口层（`offspring.population`；可空 = 未启用人口层）
 * @returns {object} 根节点（type: 'player'）
 */
export const buildFamilyTree = ({
  playerName = '桂冈',
  playerRealm = '',
  wives = [],
  offspring = [],
  population = null
} = {}) => {
  const root = {
    id: 'root_player',
    name: playerName,
    type: 'player',
    status: 'alive',
    alive: true,
    realm: playerRealm,
    children: []
  }
  const lost = {
    id: LOST_BRANCH_ID,
    name: '旁系 / 失传',
    type: 'lost',
    status: 'alive',
    alive: true,
    children: []
  }

  const wifeById = new Map()
  for (const wife of wives) {
    const node = wifeNodeOf(wife)
    if (node.id) wifeById.set(node.id, node)
    root.children.push(node)
  }

  const list = [...offspring].sort(byBirth)
  const offspringById = new Map()
  for (const child of list) if (child?.id) offspringById.set(child.id, child)

  const nodeById = new Map()

  // 两轮：先按出生序把所有节点建出来，再挂父子关系 ——
  // 老档的数组顺序不保证父在前，一轮挂载会丢分支。
  for (const child of list) {
    const node = offspringNodeOf(child)
    node.id = node.id || `off_${nodeById.size}`
    nodeById.set(node.id, node)
  }

  // 不在表里的生父（人口层物化的灵根出生：`a_<seq>` 临时凡人父亲）→ 按 fatherId 合成虚拟节点
  const virtualByFatherId = new Map()
  const virtualFatherFor = child => {
    const fatherId = String(child?.fatherId || '')
    let node = virtualByFatherId.get(fatherId)
    if (!node) {
      node = virtualFatherNodeOf(fatherId, child)
      virtualByFatherId.set(fatherId, node)
    }
    return node
  }

  for (const child of list) {
    const node = nodeById.get(child.id)
    if (!node) continue
    const fatherId = child?.fatherId
    if (fatherId) {
      const father = nodeById.get(fatherId)
      if (father) {
        // 生父是外嫁女儿的脏档：照样不展开，移到兜底节点，别挂在 💍 叶子下面。
        // ⚠ 女儿**自己**照常挂到生母名下（她是叶子，不是隐形人）—— 别写成「跳过 marriedOut 节点」。
        if (!father.marriedOut) father.children.push(node)
        else lost.children.push(node)
        continue
      }
      // 生父不在个体层：老档若生母可用先挂生母；否则合成虚拟凡人父亲（人口层灵根出生走这条）
      const motherId = child?.motherId
      if (motherId && wifeById.has(motherId)) {
        wifeById.get(motherId).children.push(node)
        continue
      }
      virtualFatherFor(child).children.push(node)
      continue
    }
    const motherId = child?.motherId
    if (motherId && wifeById.has(motherId)) {
      wifeById.get(motherId).children.push(node)
      continue
    }
    // fatherId 指向不存在的生父（老档/脏档）且没有可用母亲 → 兜底
    lost.children.push(node)
  }

  // 支脉房祖：第一代节点（branchNo ≥ 1）各自立一房；聚合节点 / 虚拟父母按房号挂回本房
  const branchRootByNo = new Map()
  for (const node of nodeById.values()) {
    if (node.generation !== 1 || node.marriedOut) continue
    const branchNo = Math.max(Math.floor(Number(node.branchNo) || 0), 0)
    if (branchNo > 0 && !branchRootByNo.has(branchNo)) branchRootByNo.set(branchNo, node)
  }
  const aggregates = aggregateNodesOf(population)
  /** 同支脉里 ≤generation 的最近锚点：先找聚合节点（代从高到低），再退到房祖 */
  const ancestorOf = (branchNo, generation) => {
    const branch = Math.max(Math.floor(Number(branchNo) || 0), 0)
    const top = Math.floor(Number(generation) || 0)
    for (let g = Math.min(top, 99); g >= 2; g -= 1) {
      const hit = aggregates.get(`${branch}|${g}`)
      if (hit) return hit
    }
    return branchRootByNo.get(branch) || null
  }

  // 聚合节点：按代升序挂（第 2 代挂房祖，第 3 代挂第 2 代聚合节点 …）
  const aggregateList = [...aggregates.values()].sort(
    (a, b) => a.branchNo - b.branchNo || a.generation - b.generation
  )
  for (const agg of aggregateList) {
    const parent = ancestorOf(agg.branchNo, agg.generation - 1)
    if (parent) parent.children.push(agg)
    else lost.children.push(agg)
  }

  // 虚拟凡人父亲：挂在自己所属（支脉, 代）的聚合节点下；该代没有聚合节点退房祖，再退兜底
  const virtualList = [...virtualByFatherId.values()].sort((a, b) =>
    String(a.virtualId).localeCompare(String(b.virtualId))
  )
  for (const virtualNode of virtualList) {
    const own = aggregates.get(`${virtualNode.branchNo}|${virtualNode.generation}`) || null
    const parent = own || branchRootByNo.get(virtualNode.branchNo) || null
    if (parent) parent.children.push(virtualNode)
    else lost.children.push(virtualNode)
  }

  if (lost.children.length) root.children.push(lost)

  for (const wife of root.children) {
    if (wife.type !== 'wife') continue
    // 亲生子女数 = 挂在本人名下的第一代（老档 childrenIds 可能缺，所以数树而不是读字段）
    wife.childCount = wife.children.length
  }

  return root
}

/**
 * 树 → 扁平行列表，供渲染/虚拟滚动。
 *
 * @param {object}   root
 * @param {Function} isCollapsed  (node) => boolean，返回 true 则该节点的子节点不展开
 * @returns {Array<{node, depth, hasChildren, collapsed}>}
 */
export const flattenFamilyTree = (root, isCollapsed = () => false) => {
  const rows = []
  const walk = (node, depth) => {
    const hasChildren = !!node?.children?.length
    const collapsed = hasChildren && !!isCollapsed(node)
    rows.push({ node, depth, hasChildren, collapsed })
    if (hasChildren && !collapsed) for (const c of node.children) walk(c, depth + 1)
  }
  if (root) walk(root, 0)
  return rows
}

/**
 * 树 → 导出 JSON（§15.6.2）。只留外部生成器要的字段，不带内部状态。
 * `roots` / `fates` 是外部图「单灵根发光、极品本命专属边框」的数据源。
 */
export const familyTreeToExport = root => {
  if (!root) return null
  const pick = node => {
    const out = {
      id: node.id,
      name: node.name,
      type: node.type,
      status: node.status,
      children: (node.children || []).map(pick)
    }
    if (node.type === 'player') out.realm = node.realm
    if (node.type === 'wife') {
      out.rank = node.rank
      out.childCount = node.childCount
    }
    if (node.type === 'offspring') {
      out.generation = node.generation
      out.realm = node.realm
      out.rootCount = node.rootCount
      out.roots = [...node.roots]
      out.fates = node.fates.map(fate => ({ ...fate }))
      out.motherName = node.motherName
      out.branchNo = node.branchNo
      if (node.marriedOut) out.marriedOut = true
    }
    // 人口层聚合节点（支脉 × 代）：外部图按人数画块，不再展开个体
    if (node.type === 'aggregate') {
      out.branchNo = node.branchNo
      out.generation = node.generation
      out.male = node.male
      out.female = node.female
      out.aliveCount = node.aliveCount
      out.dead = node.dead
    }
    // 虚拟凡人父亲（人口层物化的灵根出生）：展示节点，不计人口
    if (node.type === 'virtual') {
      out.generation = node.generation
      out.branchNo = node.branchNo
      out.virtual = true
    }
    return out
  }
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    root: pick(root)
  }
}
