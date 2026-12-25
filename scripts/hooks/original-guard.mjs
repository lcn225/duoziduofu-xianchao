// 防「查原作时顺手整读 1.34MB 原文 txt」。
// 由 .claude/settings.json 的 PreToolUse（matcher: Read|Bash）调起，别手动跑。
//
// 规则：
//   1. Read 指向 design/原作/*.txt：limit 必须是 ≤ 80 的有限窗口（推荐给 offset+limit），
//      否则拒绝，提示改用 `npm run original -- find / show / exact`；
//   2. Bash 命令里出现原文 txt（含目录通配）且带读取/扫描类动词（cat/sed/head/tail/grep/
//      awk/python -c/node -e…）→ 拒绝；`wc` / `ls` / `stat` / `grep -c|-l` 这类只统计的放行；
//      `npm run original` / `node scripts/original.mjs` 直接放行。
//
// 放行：和 verify-guard 共用一次性开关——Write 往 .claude/.state/override 写任意内容，
// 下一条被拦的调用放行一次并自动删除该文件。
// 原则：hook 永远不弄崩会话；拿不准就放行（没匹配到 = 不输出，等于 allow）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ORIGINAL_DIR = path.join(REPO, 'design', '原作')
const OVERRIDE = path.join(REPO, '.claude', '.state', 'override')
const MAX_WINDOW = 80 // Read 的 limit 上限；超过就算「整读」

const toPosix = p => String(p).replace(/\\/g, '/')
const DIR_POSIX = toPosix(ORIGINAL_DIR) + '/'

function out(obj) {
  process.stdout.write(JSON.stringify(obj))
}
function deny(reason) {
  out({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    systemMessage: reason,
  })
}
function warn(msg) {
  out({ systemMessage: msg, hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: msg } })
}
// 一次性放行：有 override 就吃掉它并允许
function consumeOverride() {
  if (!fs.existsSync(OVERRIDE)) return false
  try { fs.unlinkSync(OVERRIDE) } catch { /* 忽略 */ }
  return true
}

// ---- Read ----
function isOriginalTxt(filePath, baseDir) {
  if (typeof filePath !== 'string' || !filePath.trim()) return false
  let p = filePath.trim()
  if (!path.isAbsolute(p)) p = path.resolve(baseDir || REPO, p)
  const s = toPosix(p)
  return /\.txt$/i.test(s) && s.startsWith(DIR_POSIX)
}

function checkRead(input) {
  const ti = input.tool_input || {}
  const fp = ti.file_path
  if (!isOriginalTxt(fp, input.cwd)) return

  const lim = Number(ti.limit)
  const hasOffset = ti.offset !== undefined && ti.offset !== null && ti.offset !== ''
  if (Number.isFinite(lim) && lim > 0 && lim <= MAX_WINDOW) return // 明确的小窗口，放行

  if (consumeOverride()) {
    warn('已按一次性放行读原文（guard 本次跳过）。整读很贵，下次用 npm run original。')
    return
  }
  deny(
    `拦住整读：${toPosix(fp)} 是 1.34MB / 12,638 行原文（约 30 万+ token）。` +
      `改用 npm run original：find "词" [--chapter N] 定位 → show <章号> --around 词 --lines 20 取窗口 → exact "整句" 逐字核对；` +
      `SOP 在 design/原作/README.md。真要读窗口：Read 带 limit ≤ ${MAX_WINDOW}` + (hasOffset ? '。' : ' 和 offset。') +
      `（破例一次：往 .claude/.state/override 写任意内容。）`
  )
}

// ---- Bash ----
const DUMP_VERB = /(^|[\s;&|(])(cat|tac|sed|head|tail|awk|gawk|mawk|grep|egrep|fgrep|rg|less|more|strings|base64|base32|xxd|od|hexdump|nl|cut|sort|uniq|tr|rev|paste|join|python3?|py|node|perl|ruby|php|bat|type|Get-Content)(\s|$)/i
const COUNT_ONLY_GREP = /\s-[A-Za-z]*[clL][A-Za-z]*(\s|$)/

function bashRefsTxt(cmd) {
  const c = toPosix(cmd)
  if (/原作\/[^\s'"`;|&]*(\*|\.txt)/.test(c)) return true
  if (/开创仙朝[^\s'"`;|&]*\.txt/.test(c)) return true
  // design/ 在公开克隆里可能不存在：有目录就按真实文件名再兜一层
  try {
    for (const n of fs.readdirSync(ORIGINAL_DIR)) {
      if (n.toLowerCase().endsWith('.txt') && cmd.includes(n)) return true
    }
  } catch { /* 没有 design/ 或读不了，就只靠上面的正则 */ }
  return false
}

function checkBash(input) {
  const cmd = input.tool_input?.command
  if (typeof cmd !== 'string' || !cmd.trim()) return
  // 走脚本的一律放行（--file 指定原文也允许）
  if (/npm run original\b/.test(cmd) || /scripts\/original\.mjs\b/.test(cmd)) return
  if (!bashRefsTxt(cmd)) return
  if (!DUMP_VERB.test(cmd)) return // ls / wc -l / stat / git check-ignore 之类不拦
  if (/\b(grep|egrep|fgrep|rg)\b/.test(cmd) && COUNT_ONLY_GREP.test(cmd)) return // 只计数/只列文件

  if (consumeOverride()) {
    warn('已按一次性放行读原文（guard 本次跳过）。整读很贵，下次用 npm run original。')
    return
  }
  deny(
    `拦住整读：命令碰的是 design/原作 下的原文 txt（1.34MB）。` +
      `用 npm run original -- find "词" / show <章号> --around 词 / exact "整句"；` +
      `只统计数量可以 wc -l 或 grep -c（这些放行）。SOP 见 design/原作/README.md。`
  )
}

const mode = process.argv[2]
let raw = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', d => { raw += d })
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}')
    const name = input.tool_name
    if (mode === 'pre' || !mode) {
      if (name === 'Read') checkRead(input)
      else if (name === 'Bash') checkBash(input)
    }
  } catch { /* hook 永远不要弄崩会话 */ }
  process.exit(0)
})
