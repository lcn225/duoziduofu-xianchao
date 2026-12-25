// 一键升版本号 + 日志转正（2026-12-25，配合《版本管理与发版》v2「两轻一重」）
//
// 用法：
//   node scripts/bump-version.mjs                          # 默认升 PATCH：0.11.0 -> 0.11.1
//   npm run version:patch                                  # 同上
//   node scripts/bump-version.mjs --minor                  # 升 MINOR：0.11.0 -> 0.12.0（里程碑用）
//   node scripts/bump-version.mjs --to=0.11.2              # 指定版本号（或直接跟位置参数 0.11.2）
//   node scripts/bump-version.mjs --title="一句话主题"      # 指定游戏内更新日志标题
//   node scripts/bump-version.mjs --date=2026-12-26        # 指定日期（默认今天，本地时区 YYYY-MM-DD）
//   node scripts/bump-version.mjs --dry-run                # 只预演打印，不改任何文件
//   node scripts/bump-version.mjs --self-test              # 在系统临时目录用真实 verify-changelog 自检，不碰项目文件
//
// 安全设计：
//   · 只改五处版本/日志文件，绝不自动 git add / commit / tag / push / build / 部署；
//   · 版本号必须严格递增；CHANGELOG / PLAYER_CHANGELOG 已有同版本号直接报错；
//   · 默认改完立即跑真实的 scripts/verify-changelog.mjs，失败自动把五个文件恢复原样；
//   · 从 CHANGELOG「[未发布]」提炼游戏内日志时，含内部路径 / R 编号 / verify 字样或过长的条目
//     会替换成带 TODO_PLAYER_ 前缀的安全占位句并提醒人工润色（占位句也能通过 verify-changelog，
//     所以上线前必须确认已把 TODO_PLAYER_ 全部改掉）。

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SELF_PATH = fileURLToPath(import.meta.url)
const DEFAULT_ROOT = path.resolve(path.dirname(SELF_PATH), '..')
const SECTION_WHITELIST = ['新增', '变更', '修复', '已知边界']
// 与 scripts/verify-changelog.mjs 中的禁词正则保持一致
const FORBIDDEN_IN_PLAYER = /verify(?:\.js|:run|:quiet|-)|check:docs|src\/|\.vue|\.mjs|CHANGELOG\.md/
const PLACEHOLDER_PREFIX = 'TODO_PLAYER_'

const EOL = raw => (raw.includes('\r\n') ? '\r\n' : '\n')
const normalizeLf = text => text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
const withEol = (text, eol) => (eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text)

const parseSemver = value => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(value || '').trim().replace(/^v/, ''))
  if (!m) throw new Error(`版本号格式非法：「${value}」，应为 x.y.z（例如 0.11.1）`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

const compareSemver = (a, b) => {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]
  return 0
}

const localToday = () => {
  const d = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const isValidDate = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const jsSingleQuote = s => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
const escapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 精确替换 package-lock.json 的顶层 version 与 packages[""].version，不动其他依赖包的 version */
const bumpLockJson = (raw, oldVersion, newVersion) => {
  const parsed = JSON.parse(raw)
  if (parsed.version !== oldVersion || parsed.packages?.['']?.version !== oldVersion) {
    throw new Error(
      `package-lock.json 当前版本与 package.json 不一致（顶层 ${parsed.version} / packages[""] ${parsed.packages?.['']?.version}，package.json ${oldVersion}）`
    )
  }
  const needle = `"version": "${oldVersion}"`
  const idxTop = raw.indexOf(needle)
  if (idxTop < 0) throw new Error('package-lock.json 未找到顶层 version 字段文本，已中止')
  let out = raw.slice(0, idxTop) + `"version": "${newVersion}"` + raw.slice(idxTop + needle.length)

  const packagesPos = out.indexOf('"packages"')
  const rootPkgPos = packagesPos >= 0 ? out.indexOf('"":', packagesPos) : -1
  const versionPos = rootPkgPos >= 0 ? out.indexOf(needle, rootPkgPos) : -1
  if (versionPos < 0) throw new Error('package-lock.json 未找到 packages[""].version 字段文本，已中止')
  out = out.slice(0, versionPos) + `"version": "${newVersion}"` + out.slice(versionPos + needle.length)

  const after = JSON.parse(out)
  if (after.version !== newVersion || after.packages?.['']?.version !== newVersion) {
    throw new Error('package-lock.json 版本替换后校验失败')
  }
  return out
}

/** 把「[未发布]」段落转正为正式版本段，保留空的 [未发布] 供后续小修继续积累 */
const promoteChangelog = (rawChangelog, version, date) => {
  const eol = EOL(rawChangelog)
  const text = normalizeLf(rawChangelog)
  const linkBaseMatch = text.match(/^\[\d+\.\d+\.\d+\]:\s*(\S+?)\/releases\/tag\/[^\s]+$/m)
  const linkBase = linkBaseMatch ? linkBaseMatch[1] : 'https://github.com/lcn225/duoziduofu-xianchao'
  const newLinkLine = `[${version}]: ${linkBase}/releases/tag/duoziduofu-v${version}`

  const lines = text.split('\n')
  let unIdx = lines.findIndex(l => /^## \[未发布\]\s*$/.test(l))
  let unBodyLines = []
  let afterLines = []

  if (unIdx >= 0) {
    let end = lines.length
    for (let i = unIdx + 1; i < lines.length; i++) {
      if (/^## \[/.test(lines[i]) || /^\[\d+\.\d+\.\d+\]:/.test(lines[i])) {
        end = i
        break
      }
    }
    unBodyLines = lines.slice(unIdx + 1, end)
    afterLines = lines.slice(end)
  } else {
    const firstVersionIdx = lines.findIndex(l => /^## \[/.test(l) || /^\[\d+\.\d+\.\d+\]:/.test(l))
    unIdx = firstVersionIdx >= 0 ? firstVersionIdx : lines.length
    afterLines = lines.slice(unIdx)
  }

  while (unBodyLines.length && !unBodyLines[0].trim()) unBodyLines.shift()
  while (unBodyLines.length && !unBodyLines[unBodyLines.length - 1].trim()) unBodyLines.pop()

  const hasItems = unBodyLines.some(l => /^\s*-\s+\S/.test(l))
  const releaseBody = hasItems
    ? unBodyLines
    : ['### 变更', `- ${PLACEHOLDER_PREFIX}：请补充本次版本的一句话改动说明（或改成 CHANGELOG 条目）`]

  const headLines = lines.slice(0, unIdx)
  while (headLines.length && !headLines[headLines.length - 1].trim()) headLines.pop()

  const nextAfter = afterLines.slice()
  while (nextAfter.length && !nextAfter[0].trim()) nextAfter.shift()

  const merged = [
    ...headLines,
    '',
    '## [未发布]',
    '',
    `## [${version}] - ${date}`,
    '',
    ...releaseBody,
    ''
  ]

  if (nextAfter.length && !/^\[\d+\.\d+\.\d+\]:/.test(nextAfter[0])) merged.push('')
  merged.push(...nextAfter)

  let outLines = merged.join('\n').replace(/\n{3,}/g, '\n\n').split('\n')

  // 插入 release 链接定义（放在现有链接定义块的最前面，保持新→旧）
  if (!new RegExp(`^\\[${escapeRe(version)}\\]:`, 'm').test(outLines.join('\n'))) {
    const firstLinkIdx = outLines.findIndex(l => /^\[\d+\.\d+\.\d+\]:/.test(l))
    if (firstLinkIdx >= 0) outLines.splice(firstLinkIdx, 0, newLinkLine)
    else outLines.push('', newLinkLine)
  }

  outLines = outLines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
  return {
    content: withEol(outLines, eol),
    unBodyLines,
    hasItems,
    linkBase
  }
}

const cleanInline = s => s.replace(/\*\*/g, '').replace(/`([^`]*)`/g, '$1').replace(/\s+/g, ' ').trim()

/** 从 [未发布] 的 markdown 小节提取游戏内玩家版 sections（自动过滤内部小节「校验」） */
const buildPlayerSections = (unBodyLines, hasItems) => {
  const sections = []
  let current = null
  let firstBoldTitle = ''

  for (const rawLine of unBodyLines) {
    const heading = /^###\s+(.+?)\s*$/.exec(rawLine)
    if (heading) {
      const name = heading[1].replace(/\[|\]/g, '').trim()
      current = SECTION_WHITELIST.includes(name) ? { name, rawItems: [] } : null
      if (current) sections.push(current)
      continue
    }
    if (!current) continue
    const bullet = /^\s*-\s+(.+)$/.exec(rawLine)
    if (bullet) {
      current.rawItems.push(bullet[1].trim())
    } else if (rawLine.trim() && current.rawItems.length) {
      current.rawItems[current.rawItems.length - 1] += ' ' + rawLine.trim()
    }
  }

  let placeholderCount = 0
  const outSections = []
  for (const sec of sections) {
    const items = []
    for (const rawItem of sec.rawItems) {
      if (!firstBoldTitle) {
        const bm = rawItem.match(/\*\*(.+?)\*\*/)
        if (bm) firstBoldTitle = cleanInline(bm[1])
      }
      const cleaned = cleanInline(rawItem)
      const unsafe =
        !cleaned ||
        cleaned.length > 280 ||
        FORBIDDEN_IN_PLAYER.test(cleaned) ||
        /\bR\d{2,3}\b/.test(rawItem)
      if (unsafe) {
        placeholderCount += 1
        items.push(`${PLACEHOLDER_PREFIX}${placeholderCount}：请把这条改写成玩家能懂的一句话（原条目含内部编号/路径或过长，润色后删掉此前缀）`)
      } else {
        items.push(cleaned)
      }
    }
    if (items.length) outSections.push({ name: sec.name, items })
  }

  if (!hasItems || !outSections.length) {
    placeholderCount += 1
    return {
      sections: [
        {
          name: '变更',
          items: [`${PLACEHOLDER_PREFIX}${placeholderCount}：请用一句玩家能懂的话概括本次小修内容（润色后删掉 TODO_PLAYER 前缀）`]
        }
      ],
      firstBoldTitle,
      placeholderCount
    }
  }
  return { sections: outSections, firstBoldTitle, placeholderCount }
}

const serializePlayerEntry = ({ version, date, title, sections }) => {
  const lines = ['  {']
  lines.push(`    version: ${jsSingleQuote(version)},`)
  lines.push(`    date: ${jsSingleQuote(date)},`)
  lines.push(`    title: ${jsSingleQuote(title)},`)
  lines.push('    sections: [')
  sections.forEach((sec, i) => {
    lines.push('      {')
    lines.push(`        name: ${jsSingleQuote(sec.name)},`)
    lines.push('        items: [')
    sec.items.forEach((item, j) =>
      lines.push(`          ${jsSingleQuote(item)}${j < sec.items.length - 1 ? ',' : ''}`)
    )
    lines.push('        ]')
    lines.push(`      }${i < sections.length - 1 ? ',' : ''}`)
  })
  lines.push('    ]')
  lines.push('  },')
  return lines.join('\n') + '\n'
}

const prependPlayerChangelog = (raw, entry) => {
  const eol = EOL(raw)
  const anchor = 'export const PLAYER_CHANGELOG = ['
  if (!raw.includes(anchor)) throw new Error('src/plugins/changelog.js 未找到 export const PLAYER_CHANGELOG = [ 锚点')
  if (new RegExp(`version:\\s*['"]${escapeRe(entry.version)}['"]`).test(raw)) {
    throw new Error(`PLAYER_CHANGELOG 已存在版本 ${entry.version}，拒绝重复插入`)
  }
  const snippet = serializePlayerEntry(entry).replace(/\n/g, eol)
  const idx = raw.indexOf(anchor) + anchor.length
  return raw.slice(0, idx) + eol + snippet.replace(/\r?\n$/, '') + raw.slice(idx)
}

/** 计算五个文件的新内容（纯内存计算，不落盘） */
export const planBump = ({
  root = DEFAULT_ROOT,
  to = '',
  minor = false,
  date = localToday(),
  title = ''
} = {}) => {
  const pkgPath = path.join(root, 'package.json')
  const pkgRaw = fs.readFileSync(pkgPath, 'utf8')
  const pkg = JSON.parse(pkgRaw)
  const current = pkg.version

  if (!isValidDate(date)) throw new Error(`日期格式非法：「${date}」，应为 YYYY-MM-DD`)

  let newVersion
  if (to) {
    newVersion = parseSemver(to).join('.')
  } else if (minor) {
    const [maj, min] = parseSemver(current)
    newVersion = `${maj}.${min + 1}.0`
  } else {
    const [maj, min, patch] = parseSemver(current)
    newVersion = `${maj}.${min}.${patch + 1}`
  }
  if (compareSemver(newVersion, current) <= 0) {
    throw new Error(`新版本号 ${newVersion} 必须大于当前版本 ${current}`)
  }

  const lockRaw = fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')
  const readmeRaw = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  const changelogRaw = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')
  const playerRaw = fs.readFileSync(path.join(root, 'src', 'plugins', 'changelog.js'), 'utf8')

  if (changelogRaw.includes(`## [${newVersion}] - `)) {
    throw new Error(`CHANGELOG.md 已存在版本段落 ## [${newVersion}]`)
  }

  const pkgNew = pkgRaw.replace(/"version":\s*"[^"]+"/, `"version": "${newVersion}"`)
  if (JSON.parse(pkgNew).version !== newVersion) throw new Error('package.json 版本字段替换失败')
  const lockNew = bumpLockJson(lockRaw, current, newVersion)

  const [newMaj, newMin] = parseSemver(newVersion)
  const readmePattern = /当前版本 v\d+\.\d+（\d{4}-\d{2}-\d{2}）/
  if (!readmePattern.test(readmeRaw)) throw new Error('README.md 首屏未找到「当前版本 vX.Y（YYYY-MM-DD）」行')
  const readmeNew = readmeRaw.replace(readmePattern, `当前版本 v${newMaj}.${newMin}（${date}）`)

  const cl = promoteChangelog(changelogRaw, newVersion, date)
  const playerBuilt = buildPlayerSections(cl.unBodyLines, cl.hasItems)
  const resolvedTitle = (title || '').trim() || playerBuilt.firstBoldTitle || '小修与体验优化'
  const playerNew = prependPlayerChangelog(playerRaw, {
    version: newVersion,
    date,
    title: resolvedTitle,
    sections: playerBuilt.sections
  })

  const warnings = []
  if (!cl.hasItems) warnings.push('CHANGELOG「[未发布]」原本没有条目，已生成占位说明，请补充 CHANGELOG 对应段落。')
  if (playerBuilt.placeholderCount > 0) {
    warnings.push(
      `游戏内更新日志有 ${playerBuilt.placeholderCount} 条占位句（文件里搜 ${PLACEHOLDER_PREFIX} 即可定位）。占位句虽能通过版本一致性自检，但上线前务必改成玩家口吻并删掉前缀。`
    )
  }
  if (!title) warnings.push(`游戏内更新日志标题暂定为「${resolvedTitle}」，如需调整主题句可改 src/plugins/changelog.js 的 title。`)
  warnings.push('README 首屏版本号下的一句话主题摘要若涉及大功能变化，请顺手人工更新一句。')

  return {
    current,
    version: newVersion,
    date,
    linkBase: cl.linkBase,
    placeholderCount: playerBuilt.placeholderCount,
    warnings,
    files: {
      'package.json': pkgNew,
      'package-lock.json': lockNew,
      'README.md': readmeNew,
      'CHANGELOG.md': cl.content,
      'src/plugins/changelog.js': playerNew
    }
  }
}

const runVerifyChangelog = root => {
  const script = path.join(root, 'scripts', 'verify-changelog.mjs')
  if (!fs.existsSync(script)) return { ok: false, skipped: true, output: `未找到 ${script}` }
  const r = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' })
  return {
    ok: !r.error && r.status === 0,
    skipped: false,
    output: `${r.stdout || ''}${r.stderr || ''}${r.error ? `\n启动失败: ${r.error.message}` : ''}`
  }
}

/** 落盘并跑真实 verify-changelog，失败自动回滚五个文件 */
export const bumpVersions = (options = {}) => {
  const root = path.resolve(options.root || DEFAULT_ROOT)
  const plan = planBump({ ...options, root })
  const originals = {}
  for (const rel of Object.keys(plan.files)) originals[rel] = fs.readFileSync(path.join(root, rel), 'utf8')

  if (options.dryRun) return { ...plan, dryRun: true, verifyOk: null, verifyOutput: '' }

  for (const [rel, content] of Object.entries(plan.files)) fs.writeFileSync(path.join(root, rel), content, 'utf8')

  if (options.runVerify !== false) {
    const v = runVerifyChangelog(root)
    if (!v.ok) {
      for (const [rel, content] of Object.entries(originals)) fs.writeFileSync(path.join(root, rel), content, 'utf8')
      const tail = v.output.trim().split(/\r?\n/).slice(-25).join('\n')
      throw new Error(`verify-changelog 未通过，五个文件已自动恢复原样。\n--- verify 输出 ---\n${tail}`)
    }
    return { ...plan, dryRun: false, verifyOk: true, verifyOutput: v.output }
  }
  return { ...plan, dryRun: false, verifyOk: null, verifyOutput: '（按参数跳过 verify-changelog）' }
}

// ---------- 内置自测（全部在系统临时目录进行，绝不碰项目文件） ----------

const makeFixture = (root, { emptyUnreleased = false } = {}) => {
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  fs.mkdirSync(path.join(root, 'src', 'plugins'), { recursive: true })
  fs.copyFileSync(path.join(DEFAULT_ROOT, 'scripts', 'verify-changelog.mjs'), path.join(root, 'scripts', 'verify-changelog.mjs'))

  const pkg = { name: 'fixture', private: true, type: 'module', version: '0.11.0' }
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  fs.writeFileSync(
    path.join(root, 'package-lock.json'),
    JSON.stringify(
      {
        name: 'fixture',
        version: '0.11.0',
        lockfileVersion: 3,
        packages: {
          '': { name: 'fixture', version: '0.11.0' },
          'node_modules/dep-same-version': { version: '0.11.0' }
        }
      },
      null,
      2
    ) + '\n'
  )
  fs.writeFileSync(path.join(root, 'README.md'), `# 测试\n\n> **当前版本 v0.11（2026-12-25）· 可玩终局测试。**\n`)

  const unreleased = emptyUnreleased
    ? ['## [未发布]', '']
    : [
        '## [未发布]',
        '',
        '### 新增',
        '- **鸦书图标换乌鸦剪影**：顶栏信封改成乌鸦剪影，玩家一眼能认出。',
        '- **门主议事只在任务页显示**：切到其它页签时不再顶在页首。',
        '',
        '### 修复',
        '- 修复 `src/views/Shop.vue` 价格显示（R114）。',
        '',
        '### 校验',
        '- `verify:quiet` 6072 条通过，内部指标不写进游戏。'
      ]
  const changelogLines = [
    '# 更新日志',
    '',
    ...unreleased,
    '## [0.11.0] - 2026-12-25',
    '',
    '### 新增',
    '- 初始版本。',
    '',
    '[0.11.0]: https://github.com/example/duoziduofu/releases/tag/duoziduofu-v0.11.0',
    ''
  ]
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), changelogLines.join('\n'))
  fs.writeFileSync(
    path.join(root, 'src', 'plugins', 'changelog.js'),
    [
      'export const PLAYER_CHANGELOG = [',
      '  {',
      "    version: '0.11.0',",
      "    date: '2026-12-25',",
      "    title: '初始版本',",
      "    sections: [{ name: '新增', items: ['初始版本内容。'] }]",
      '  }',
      ']',
      ''
    ].join('\n')
  )
}

const runSelfTest = async () => {
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`自测断言失败：${msg}`)
  }
  const tmpA = fs.mkdtempSync(path.join(os.tmpdir(), 'dzdf-bump-a-'))
  const tmpB = fs.mkdtempSync(path.join(os.tmpdir(), 'dzdf-bump-b-'))
  try {
    makeFixture(tmpA)
    const r1 = bumpVersions({ root: tmpA, date: '2026-12-25', title: '小修体验包' })
    assert(r1.version === '0.11.1' && r1.verifyOk === true, '场景 1 升 PATCH 并通过真实 verify-changelog')
    const lock1 = JSON.parse(fs.readFileSync(path.join(tmpA, 'package-lock.json'), 'utf8'))
    assert(lock1.version === '0.11.1' && lock1.packages[''].version === '0.11.1', '场景 1 lock 两处版本已升')
    assert(lock1.packages['node_modules/dep-same-version'].version === '0.11.0', '场景 1 不误伤同名第三方依赖 version')
    const playerMod1 = await import(pathToFileURL(path.join(tmpA, 'src', 'plugins', 'changelog.js')).href + '?t=1')
    const entry1 = playerMod1.PLAYER_CHANGELOG[0]
    assert(entry1.version === '0.11.1' && entry1.title === '小修体验包', '场景 1 PLAYER_CHANGELOG 顶部插入新版本')
    assert(entry1.sections.some(s => s.items.some(t => t.includes('鸦书图标换乌鸦剪影') && !t.includes('**'))), '场景 1 干净条目去掉 markdown 符号后保留')
    assert(entry1.sections.some(s => s.items.some(t => t.startsWith('TODO_PLAYER_'))), '场景 1 含路径/R 编号的条目转安全占位句')
    assert(entry1.sections.find(s => s.name === '新增')?.items.length === 2, '场景 1 同一小节多条目带逗号可正常解析')
    assert(!entry1.sections.some(s => s.name === '校验'), '场景 1 内部「校验」小节不进游戏内更新日志')
    const clText1 = fs.readFileSync(path.join(tmpA, 'CHANGELOG.md'), 'utf8')
    assert(clText1.includes('## [未发布]') && clText1.includes('## [0.11.1] - 2026-12-25'), '场景 1 CHANGELOG 保留空未发布段并新增正式段')
    assert(clText1.indexOf('## [0.11.1] - 2026-12-25') < clText1.indexOf('## [0.11.0] - 2026-12-25'), '场景 1 CHANGELOG 新版本段在旧版本之前')
    assert(clText1.includes('[0.11.1]: https://github.com/example/duoziduofu/releases/tag/duoziduofu-v0.11.1'), '场景 1 CHANGELOG release 链接已补且沿用原仓库地址')

    const dry = bumpVersions({ root: tmpA, minor: true, dryRun: true })
    assert(dry.version === '0.12.0' && JSON.parse(fs.readFileSync(path.join(tmpA, 'package.json'), 'utf8')).version === '0.11.1', '场景 2 --dry-run 只预演不落盘')

    const r2 = bumpVersions({ root: tmpA, to: '0.12.0', date: '2026-12-26' })
    assert(r2.version === '0.12.0' && r2.verifyOk === true, '场景 3 升 MINOR 到 0.12.0 并通过 verify')
    const readme2 = fs.readFileSync(path.join(tmpA, 'README.md'), 'utf8')
    assert(readme2.includes('当前版本 v0.12（2026-12-26）') && !readme2.includes('v0.12.0（'), '场景 3 README 只写 major.minor 且日期同步')

    makeFixture(tmpB, { emptyUnreleased: true })
    const beforePkg = fs.readFileSync(path.join(tmpB, 'package.json'), 'utf8')
    let rejected = false
    try {
      bumpVersions({ root: tmpB, to: '0.11.0' })
    } catch {
      rejected = true
    }
    assert(rejected && fs.readFileSync(path.join(tmpB, 'package.json'), 'utf8') === beforePkg, '场景 4 拒绝非递增版本号且不改文件')

    const r3 = bumpVersions({ root: tmpB, date: '2026-12-26' })
    assert(r3.version === '0.11.1' && r3.verifyOk === true && r3.placeholderCount > 0, '场景 5 空的 [未发布] 也能生成占位并过 verify')

    console.log('bump-version 自测全部通过（5 个场景，均在系统临时目录跑真实 verify-changelog，项目文件零改动）')
  } finally {
    fs.rmSync(tmpA, { recursive: true, force: true })
    fs.rmSync(tmpB, { recursive: true, force: true })
  }
}

const parseArgs = argv => {
  const opts = {}
  for (const a of argv) {
    if (a === '--minor') opts.minor = true
    else if (a === '--dry-run') opts.dryRun = true
    else if (a === '--self-test') opts.selfTest = true
    else if (a === '--no-verify') opts.runVerify = false
    else if (a.startsWith('--to=')) opts.to = a.slice('--to='.length)
    else if (a.startsWith('--date=')) opts.date = a.slice('--date='.length)
    else if (a.startsWith('--title=')) opts.title = a.slice('--title='.length)
    else if (!a.startsWith('--') && !opts.to) opts.to = a
    else throw new Error(`不认识的参数：${a}`)
  }
  return opts
}

const main = async () => {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.selfTest) {
    await runSelfTest()
    return
  }
  const res = bumpVersions({ ...opts, root: DEFAULT_ROOT })
  console.log(`\n版本号${res.dryRun ? '预演' : '定版'}：${res.current} → ${res.version}（日期 ${res.date}）`)
  console.log('涉及文件：package.json / package-lock.json / README.md / CHANGELOG.md / src/plugins/changelog.js')
  console.log(res.dryRun ? '模式：--dry-run，未写入任何文件' : res.verifyOk ? 'verify-changelog：通过（已写盘）' : res.verifyOutput)
  if (res.warnings.length) {
    console.log('\n请注意：')
    for (const w of res.warnings) console.log(`- ${w}`)
  }
  if (!res.dryRun) {
    console.log('\n下一步（按《版本管理与发版》v2）：')
    console.log('1. 打开 src/plugins/changelog.js 与 CHANGELOG.md 顶部核对文案（有 TODO_PLAYER_ 先润色掉）。')
    console.log(`2. 只提交明确文件：git add package.json package-lock.json README.md CHANGELOG.md src/plugins/changelog.js && git commit -m "chore(release): v${res.version}"`)
    console.log(`3. 本地 tag：git tag duoziduofu-v${res.version}（不推 tag）`)
    console.log('4. 在 <TAG> 干净树里跑门禁与 npm run build，再备份替换主仓 docs/ 并部署。')
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === SELF_PATH
if (isMain) {
  main().catch(err => {
    console.error(`\nbump-version 失败：${err.message}\n`)
    process.exit(1)
  })
}
