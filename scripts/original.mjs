#!/usr/bin/env node
// 原作检索（2026-12-25）
//
// 目的：核对原作（文案 / 顺序 / 定义）时**不要整读** 1.3MB 的原文 txt——
//   先 find 定位到「章 + 行号 + 小窗口」，再 show 取指定窗口，成本从几十万 token 降到 2~3k。
//
// 纪律：
//   - find 有硬上限（约 2.6KB 输出），不会把整段书倒进上下文；
//   - 行号只出现在本脚本的输出/内部；落到文档、表格、网页里的出处只写章号
//     （产物不写行号 —— 用户口径）。
//
// 用法：
//   npm run original -- list [章节标题关键词 | 47 | 40-60]
//   npm run original -- find "短语" [词2 ...] [--chapter 47|40-60] [--top 8] [--ctx 28] [--any] [--regex]
//   npm run original -- show 47 [--around 词] [--lines 30] [--offset N]
//   npm run original -- show L12345 [--lines 30]
//   npm run original -- exact "整句文案" [--chapter N] [--loose]
// 选项：--file <path> 指定 txt；--no-ln 不打印行号
//
// 读法：find 多个词默认是「同一段里都要出现」（AND）；--any 改成任一出现。
//       --regex 把每个词当正则。exact 是逐字核对，--loose 忽略空白与引号/省略号差异。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..')
const ORIGINAL_DIR = path.join(REPO, 'design', '原作')
const MAX_FIND_BYTES = 2600
const MAX_EXACT_LINES = 20

function die(msg) {
  console.error(msg)
  process.exit(1)
}

function resolveTxt(fileArg) {
  if (fileArg) {
    const p = path.resolve(REPO, fileArg)
    if (!fs.existsSync(p)) die(`找不到文件：${p}`)
    return p
  }
  if (!fs.existsSync(ORIGINAL_DIR)) die('设计文档未就位：找不到 design/原作/（design/ 不入库，公开克隆里没有原作原文）')
  const txts = fs
    .readdirSync(ORIGINAL_DIR)
    .filter(n => n.endsWith('.txt'))
    .map(n => {
      const p = path.join(ORIGINAL_DIR, n)
      const st = fs.statSync(p)
      return { p, size: st.isFile() ? st.size : 0 }
    })
    .filter(x => x.size > 0)
    .sort((a, b) => b.size - a.size)
  if (!txts.length) die('design/原作/ 下没有 .txt 原文')
  return txts[0].p
}

function load(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  const lines = raw.split(/\r?\n/)
  const chapters = []
  for (let i = 0; i < lines.length; i++) {
    // 章节标题独占一行且顶格（正文段首是全角缩进），^ 锚定不会误伤正文
    const m = /^第\s*(\d+)\s*章[\s　:：]*(.*)$/.exec(lines[i])
    if (m) chapters.push({ no: Number(m[1]), title: m[2].trim(), start: i + 1, end: 0 })
  }
  for (let i = 0; i < chapters.length; i++) {
    chapters[i].end = i + 1 < chapters.length ? chapters[i + 1].start - 1 : lines.length
  }
  return { lines, chapters }
}

const cleanLine = s => String(s).replace(/^[\s　]+/, '').replace(/[\s　]+$/, '')

function chapterOfLine(book, lineNo) {
  for (let i = book.chapters.length - 1; i >= 0; i--) {
    if (lineNo >= book.chapters[i].start) return book.chapters[i]
  }
  return null
}

function parseChapterRange(str) {
  const m = /^(\d+)(?:\s*[-~]\s*(\d+))?$/.exec(String(str).trim())
  if (!m) die(`--chapter 要写 47 或 40-60，收到：${str}`)
  const lo = Number(m[1])
  const hi = Number(m[2] ?? m[1])
  return lo <= hi ? [lo, hi] : [hi, lo]
}

function parseArgs(argv) {
  const o = {
    _: [],
    lines: 30,
    top: 8,
    ctx: 28,
    chapter: null,
    around: null,
    offset: 0,
    any: false,
    regex: false,
    loose: false,
    noLn: false,
    file: null
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) die(`选项 ${a} 缺少参数`)
      return argv[++i]
    }
    const num = () => {
      const v = Number(next())
      if (!Number.isFinite(v)) die(`选项 ${a} 需要数字`)
      return v
    }
    if (a === '--') {
      o._.push(...argv.slice(i + 1))
      break
    } else if (a === '--chapter') o.chapter = next()
    else if (a === '--since' || a === '--from') o.offset = num()
    else if (a === '--offset') o.offset = num()
    else if (a === '--around') o.around = next()
    else if (a === '--lines') o.lines = num()
    else if (a === '--top') o.top = num()
    else if (a === '--ctx') o.ctx = num()
    else if (a === '--any') o.any = true
    else if (a === '--regex') o.regex = true
    else if (a === '--loose') o.loose = true
    else if (a === '--no-ln') o.noLn = true
    else if (a === '--file') o.file = next()
    else if (a.startsWith('--')) die(`未知选项：${a}（--help 看用法）`)
    else o._.push(a)
  }
  return o
}

// ---------- list ----------

function cmdList(book, o) {
  const q = o._.join(' ').trim()
  let rows = book.chapters
  if (q) {
    if (/^\d+(?:\s*-\s*\d+)?$/.test(q)) {
      const [lo, hi] = parseChapterRange(q)
      rows = rows.filter(c => c.no >= lo && c.no <= hi)
    } else {
      rows = rows.filter(c => c.title.includes(q))
    }
    if (!rows.length) {
      const last = book.chapters.length ? book.chapters[book.chapters.length - 1].no : 0
      console.log(`没有匹配「${q}」的章节（本书 ${book.chapters.length ? `1-${last}` : '空'} 章）。找正文：npm run original -- find "${q}"`)
      return
    }
  }
  for (const c of rows) {
    console.log(`第${c.no}章 ${c.title} · L${c.start}-L${c.end}（${c.end - c.start + 1} 行）`)
  }
  console.log(`—— 共 ${rows.length} 章。标题没命中就 find；拿到章号后：show <章号> [--around 词]`)
}

// ---------- find ----------

function renderSnippet(line, spans, ctx) {
  const first = spans[0]
  const a = Math.max(0, first.s - ctx)
  const b = Math.min(line.length, first.e + ctx)
  let out = ''
  let cur = a
  for (const sp of spans) {
    const s = Math.max(sp.s, a)
    const e = Math.min(sp.e, b)
    if (e <= a || s >= b || s < cur) continue
    out += line.slice(cur, s) + '【' + line.slice(s, e) + '】'
    cur = e
  }
  out += line.slice(cur, b)
  return (a > 0 ? '…' : '') + out + (b < line.length ? '…' : '')
}

function cmdFind(book, o) {
  const terms = o._.map(t => t.trim()).filter(Boolean)
  if (!terms.length) die('find 需要至少一个关键词。例：npm run original -- find "二阶灵石"')
  const [lo, hi] = o.chapter != null ? parseChapterRange(o.chapter) : [1, Infinity]
  const ctx = Math.max(4, Math.min(80, o.ctx))
  const top = Math.max(1, Math.min(30, o.top))
  const regexes = o.regex
    ? terms.map(t => {
        try {
          return new RegExp(t, 'gi')
        } catch {
          die(`正则写法不对：${t}`)
        }
      })
    : null
  const lowerTerms = terms.map(t => t.toLowerCase())

  const hits = []
  for (const c of book.chapters) {
    if (c.no < lo || c.no > hi) continue
    for (let li = c.start; li <= c.end; li++) {
      const line = cleanLine(book.lines[li - 1] || '')
      if (!line) continue
      const spans = []
      if (o.regex) {
        for (let r = 0; r < regexes.length; r++) {
          regexes[r].lastIndex = 0
          let m
          while ((m = regexes[r].exec(line))) {
            if (m[0] === '') {
              regexes[r].lastIndex++
              continue
            }
            spans.push({ s: m.index, e: m.index + m[0].length, t: r })
          }
        }
        const kinds = new Set(spans.map(x => x.t)).size
        if (o.any ? !spans.length : kinds < regexes.length) continue
      } else {
        const low = line.toLowerCase()
        let ok = true
        for (let t = 0; t < lowerTerms.length; t++) {
          const term = lowerTerms[t]
          let from = 0
          let found = false
          for (;;) {
            const idx = low.indexOf(term, from)
            if (idx < 0) break
            found = true
            spans.push({ s: idx, e: idx + term.length, t })
            from = idx + term.length
          }
          if (!found) ok = false
        }
        if (o.any ? !spans.length : !ok) continue
      }
      spans.sort((a, b) => a.s - b.s)
      hits.push({ ch: c.no, line: li, text: line, spans })
    }
  }

  if (!hits.length) {
    console.log(`没有命中：${terms.map(t => `「${t}」`).join(' ')}${o.chapter != null ? `（限定第 ${lo}${lo === hi ? '' : `~${hi}`} 章）` : ''}`)
    console.log('—— 换更短的词 / 去限定章 / 加 --any 放宽；准确文案用 exact。')
    return
  }

  const out = []
  let bytes = 0
  let shown = 0
  for (const h of hits) {
    const row = `第${h.ch}章 L${h.line} · ${renderSnippet(h.text, h.spans, ctx)}`
    const size = Buffer.byteLength(row + '\n', 'utf8')
    if (shown > 0 && (bytes + size > MAX_FIND_BYTES || shown >= top)) break
    out.push(row)
    bytes += size
    shown++
  }
  console.log(out.join('\n'))
  const rest = hits.length - shown
  const scope = o.chapter != null ? `（限定第 ${lo}${lo === hi ? '' : `~${hi}`} 章）` : ''
  console.log(
    `—— 命中 ${hits.length} 处${scope}，已显示 ${shown} 处` +
      (rest > 0 ? `（还有 ${rest} 处：加 --chapter / 换更准的词 / --top）` : '') +
      `；看上下文：show L${hits[0].line} 或 show ${hits[0].ch} --around <词>`
  )
}

// ---------- show ----------

function cmdShow(book, o) {
  const target = String(o._[0] ?? '').trim()
  if (!target) die('show 需要一个章号（如 47）或行号（如 L12345）')
  let center = null
  let ch = null
  if (/^[lL]\d+$/.test(target)) {
    center = Number(target.slice(1))
    if (center < 1 || center > book.lines.length) die(`行号超出范围：1~${book.lines.length}`)
    ch = chapterOfLine(book, center)
  } else {
    const m = /^第?\s*(\d+)\s*章?$/.exec(target)
    if (!m) die(`看不懂的目标：${target}（章号写 47，行号写 L12345）`)
    ch = book.chapters.find(c => c.no === Number(m[1]))
    if (!ch) die(`没有第 ${m[1]} 章（本书 ${book.chapters.length} 章）`)
  }
  const n = Math.max(2, Math.min(150, Math.floor(o.lines) || 30))
  const baseStart = ch ? ch.start : 1
  const baseEnd = ch ? ch.end : book.lines.length

  let aroundHits = 0
  if (o.around) {
    const hitLines = []
    for (let li = baseStart; li <= baseEnd; li++) {
      if (cleanLine(book.lines[li - 1] || '').includes(o.around)) hitLines.push(li)
    }
    if (!hitLines.length) {
      console.log(`第${ch ? ch.no : '?'}章没有「${o.around}」。全书找：npm run original -- find "${o.around}"`)
      return
    }
    aroundHits = hitLines.length
    center = center != null && hitLines.includes(center) ? center : hitLines[0]
  }

  let start
  let end
  if (center != null) {
    start = Math.max(baseStart, center - Math.floor((n - 1) / 2))
    end = Math.min(baseEnd, start + n - 1)
    start = Math.max(baseStart, end - n + 1)
  } else {
    start = Math.min(baseEnd, baseStart + Math.max(0, Math.floor(o.offset)))
    end = Math.min(baseEnd, start + n - 1)
  }

  const head = ch
    ? `第${ch.no}章 ${ch.title}（L${ch.start}-L${ch.end}，共 ${ch.end - ch.start + 1} 行）`
    : `L${baseStart}-L${baseEnd}`
  console.log(head)
  const bits = [`显示 L${start}-L${end}（${end - start + 1} 行）`]
  if (o.around) bits.push(`围绕「${o.around}」首次出现 L${center}（范围内共 ${aroundHits} 处）`)
  if (end < baseEnd) bits.push(`往后还有 ${baseEnd - end} 行：加 --offset ${end - baseStart + 1}`)
  console.log(bits.join('；'))

  for (let li = start; li <= end; li++) {
    const text = cleanLine(book.lines[li - 1] || '')
    console.log(o.noLn ? text : `L${li} ${text}`)
  }
}

// ---------- exact ----------

const normalizeLoose = s =>
  String(s)
    .replace(/[\s　]+/g, '')
    .replace(/[“”「」『』‘’"']/g, '"')
    .replace(/…+/g, '…')
    .replace(/—{2,}/g, '—')
    .replace(/～|~/g, '~')

function cmdExact(book, o) {
  const phrase = o._.join(' ').trim()
  if (!phrase) die('exact 需要一段要逐字核对的文案')
  const [lo, hi] = o.chapter != null ? parseChapterRange(o.chapter) : [1, Infinity]
  const needle = o.loose ? normalizeLoose(phrase) : phrase
  const hits = []
  let total = 0
  for (const c of book.chapters) {
    if (c.no < lo || c.no > hi) continue
    for (let li = c.start; li <= c.end; li++) {
      const line = cleanLine(book.lines[li - 1] || '')
      if (!line) continue
      const hay = o.loose ? normalizeLoose(line) : line
      let idx = hay.indexOf(needle)
      let count = 0
      while (idx >= 0) {
        count++
        idx = hay.indexOf(needle, idx + Math.max(1, needle.length))
      }
      if (count) {
        hits.push({ ch: c.no, line: li, text: line, count })
        total += count
      }
    }
  }
  const mode = o.loose ? '（宽松：忽略空白与引号/省略号差异）' : ''
  if (!hits.length) {
    console.log(`逐字命中 0 处${mode}：「${phrase}」`)
    if (!o.loose) console.log('—— 可能漏字或标点不同：加 --loose 再试，或用 find 查关键词。')
    return
  }
  console.log(`逐字命中 ${total} 处${mode}，分布在 ${hits.length} 行：`)
  for (const h of hits.slice(0, MAX_EXACT_LINES)) {
    console.log(`第${h.ch}章 L${h.line} · ${h.text}`)
  }
  if (hits.length > MAX_EXACT_LINES) {
    console.log(`……还有 ${hits.length - MAX_EXACT_LINES} 行未列出（加 --chapter N 收窄）`)
  }
  console.log('—— 上面是原文整句，可直接复制。要前后段：show L行号。')
}

// ---------- help ----------

function printHelp() {
  console.log(`原作检索（design/原作/*.txt，默认取最大的 .txt）

  npm run original -- list [标题关键词 | 47 | 40-60]
      章节目录：章号 + 标题 + 行号范围。标题找不到就用 find。

  npm run original -- find "短语" [词2 ...] [选项]
      正文定位：输出「章 + 行号 + 命中词前后小窗口」，默认同段 AND，输出硬上限约 2.6KB。
      选项：--chapter 47|40-60 限章；--top 8 条数；--ctx 28 前后字数；
            --any 任一命中；--regex 按正则。

  npm run original -- show 47 [--around 词] [--lines 30] [--offset N]
  npm run original -- show L12345 [--lines 30]
      取原文窗口：按章号（可围绕某词）或按行号居中。打印时去掉段首全角缩进。

  npm run original -- exact "整句文案" [--chapter N] [--loose]
      逐字核对：列出所有命中的原文整句；--loose 忽略空白与引号/省略号差异。

全局：--file <path> 指定 txt；--no-ln 不打印行号。

纪律：查原作只走这个脚本，不要整读原文。行号只用于内部定位；
落到文档 / 表格 / 网页里的出处只写「第N章」。`)
}

// ---------- main ----------

const argv = process.argv.slice(2)
if (!argv.length || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
  printHelp()
  process.exit(0)
}
const cmd = argv[0]
const opts = parseArgs(argv.slice(1))
const book = load(resolveTxt(opts.file))

switch (cmd) {
  case 'list':
    cmdList(book, opts)
    break
  case 'find':
    cmdFind(book, opts)
    break
  case 'show':
    cmdShow(book, opts)
    break
  case 'exact':
    cmdExact(book, opts)
    break
  default:
    console.error(`未知子命令：${cmd}\n`)
    printHelp()
    process.exit(1)
}
