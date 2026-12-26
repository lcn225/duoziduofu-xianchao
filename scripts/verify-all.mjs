// 串跑全部 verify 脚本。
//
//   node scripts/verify-all.mjs           完整输出（给人看）
//   node scripts/verify-all.mjs --quiet   只打印失败项 + 每个脚本的汇总（给 agent / CI 看）
//
// 各脚本自己会 `process.exit(1)`；这里只负责串行、汇总与退出码。
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPTS = [
  'verify-harmony.mjs',
  'verify-dayloop.mjs',
  'verify-idle.mjs',
  'verify-shop.mjs',
  'verify-items.mjs',
  'verify-offline.mjs',
  // P62 阶段 E（2026-11-14）：探索期望值 + 秘境离线扫荡
  'verify-offline-modes.mjs',
  'verify-estate.mjs',
  'verify-bath.mjs',
  'verify-persist.mjs',
  // 2026-12-08：多标签页存档锁（L04）
  'verify-tablock.mjs',
  'verify-faction.mjs',
  'verify-danlun.mjs',
  'verify-arts.mjs',
  // 2026-12-23：金丹周引擎 B17-b W1（周常量 / 计划 / 周界 / 分配 / 修炼秒数）
  'verify-weekloop.mjs',
  // 2026-11-24：气运轮盘（《模块二》§6.0.2 · 产出表 R74）
  'verify-lottery.mjs',
  // 2026-12-23：词条系统 v2（Step 5 · M1：数据表 / 抽取 / 软上限纯函数）
  'verify-trait-system.mjs',
  // 2026-12-23：子嗣人口层（批次 21 · 《模块二》§7.4.1）
  'verify-population.mjs',
  // 2026-11-27：练气期月报（《模块解锁方针》§四 · 待办 #3）
  'verify-monthly.mjs',
  // 2026-12-24：材料按类诊断（玩家反馈第 3 条 · 库存 / 参考日供 / 当前缺口 · 纯展示）
  'verify-material-diagnosis.mjs',
  // 2026-12-25：版本 / 更新日志一致性（package ↔ README ↔ CHANGELOG ↔ 游戏内玩家版）
  'verify-changelog.mjs',
  // 2026-12-25：渡劫终局（批次 26 · 段 2 纯函数层：资格 / 阵容 / 补给 / Boss / 渡劫战 / 合击帧 / 结局状态）
  'verify-tribulation.mjs',
  // 2026-12-26：#55 成就系统（数据驱动进度 / 旧硬伤回归 / 扩充分组 / 统一入口）
  'verify-achievements.mjs',
  // 2026-12-26：#49 人物详情纯函数拆解（属性来历 / 战斗百分比 / 词条汇总 / 丹论）
  'verify-character-detail.mjs',
  // 2026-11-26：verify-guard 拆槽（断言 / 文档门禁两个槽 + 成败判定）
  'verify-hooks.mjs'
]

const quiet = process.argv.includes('--quiet')
const list = process.argv.includes('--list')
const filterArg = process.argv.find(a => a.startsWith('--filter='))
const filter = filterArg ? filterArg.slice('--filter='.length) : ''
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let failed = false
let totalPassed = 0
let totalCount = 0

for (const name of SCRIPTS) {
  const childArgs = [join('scripts', name)]
  if (list) childArgs.push('--list')
  const env = { ...process.env }
  if (filter) env.VERIFY_FILTER = filter
  const result = spawnSync(process.execPath, childArgs, {
    cwd: root,
    encoding: 'utf8',
    env
  })

  if (result.error) {
    failed = true
    console.error(`[verify-all] ${name} 启动失败: ${result.error.message}`)
    continue
  }

  const output = `${result.stdout || ''}${result.stderr || ''}`

  if (list) {
    // 只打印断言标题，带上脚本名，方便 grep
    for (const line of output.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed.startsWith('[LIST]')) console.log(`${name}: ${trimmed.slice(6).trim()}`)
    }
  } else if (!quiet) {
    process.stdout.write(output)
  } else {
    // 只留失败项与「N/N 通过」「X 条断言失败」这类汇总
    const lines = output.split(/\r?\n/)
    for (const line of lines) {
      const trimmed = line.trim()
      if (/^0\/0 通过$/.test(trimmed)) continue
      if (trimmed.includes('[ FAIL ]') || /^\d+\/\d+ 通过$/.test(trimmed) || /^\d+ 条断言失败$/.test(trimmed)) {
        console.log(trimmed)
      }
    }
  }

  const match = output.match(/(\d+)\/(\d+) 通过/)
  if (match) {
    totalPassed += Number(match[1])
    totalCount += Number(match[2])
  }
  if (result.status !== 0) {
    failed = true
    // 退出码非 0 但汇总又全过时，得知道是哪一个脚本 —— 否则只能逐个手跑
    console.error(`[verify-all] ${name} 退出码 ${result.status}`)
  }
}

if (quiet && totalCount) {
  console.log(`\n总计 ${totalPassed}/${totalCount} 通过`)
}

if (failed) {
  console.error('verify 未通过')
  process.exit(1)
}
