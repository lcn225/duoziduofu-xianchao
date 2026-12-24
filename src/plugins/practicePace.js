// 功法熟练度路由（2026-12-01 #20 ④⑤）
//
// 主修（`qiArts.active`）练满后，多出来的熟练度不再往那本里灌（层数已封顶，
// 灌进去等于静默丢弃），而是按「主修 → 备选」的顺序转给还有余量的那本；
// 都满了 / 没设备选 ⇒ **丢弃**（设计原文：溢出直接彻底丢弃，不给任何补偿）。
//
// 三个调用点共用这一份：
//   1. `core.gainSpirit` → `practice.accumulatePractice`（在线，每 tick）；
//   2. `dayLoop.applyOfflineDayTemplate`（离线块内批量，⑤ 补的缺口）；
//   3. `practice.setQiArtBackup` 只改 `backup` id，不在这里。
//
// ⚠ **不 clamp 老档已超过上限的 `practiceSeconds`**：老档不迁移（与迁移纪律一致）。
//   剩余容量按 0 算 —— 再练不会让它继续膨胀，但已有的存量原样保留（散功 ×0.5 仍可用）。
// ⚠ 备选**不限心法**（2026-12-01 拍板）：法术 / 身法 / 器诀 / 炼体每级都给战斗属性，
//   满级后继续练同样是白练，转给备选更划算。

import { QI_ART_MAP, artGradeOf } from './cultivationData.js'
import { qiArtCumulativeHoursOf, qiArtLevelOf, isUniversalArt } from './harmony.js'

/**
 * 通用心法红点判据（2026-12-24 拍板「安排上就消」，当晚补「安排任意一本即全消」）：
 * ① 主修或备选里**已有一本通用心法**（不分是否满级）⇒ 视为已处理，红点全消；
 * ② 否则，只要有**已习得且未满级**的通用心法 ⇒ 亮。
 *
 * 为什么不是「每本都要各自安排」：通用心法有 2 本（黄庭经 / 通明经），而主修/备选位
 * 各只有 1 个。逐本判定时把一本设成备选顶掉另一本，红点只会在两本之间转移、永远消不掉。
 * 纯函数便于 node 断言直接加载；`practice.hasUnassignedUniversalQiArt` 转发它。
 */
export const hasUnassignedUniversalArtOf = qiArts => {
  const known = qiArts?.known || {}
  const arrangedUniversal = [qiArts?.active, qiArts?.backup].some(id => {
    const art = QI_ART_MAP[id]
    return !!art && isUniversalArt(art)
  })
  if (arrangedUniversal) return false
  return Object.entries(known).some(([id, entry]) => {
    const art = QI_ART_MAP[id]
    return !!art && isUniversalArt(art) && qiArtLevelOf(entry, art) < artGradeOf(art).maxLevel
  })
}

const HOUR = 3600

/** 练满一本的累计游戏秒（T1 满级 7,488.67h = 26,959,218.75s） */
export const maxPracticeSecondsOf = art => qiArtCumulativeHoursOf(artGradeOf(art).maxLevel) * HOUR

/** 该本还能吸收多少秒（已超上限 = 0，不回写） */
export const practiceRoomOf = (entry, art) =>
  Math.max(maxPracticeSecondsOf(art) - (Number(entry?.practiceSeconds) || 0), 0)

/**
 * 把 `seconds` 熟练度按「主修 → 备选」路由，**就地**写 `arts.known[*].practiceSeconds`。
 *
 * 主修吸收完还有剩余、且备选还有余量时，**当场把 `active` 切成备选并清空 `backup`**
 * —— 旧主修已满级、没有当备选的价值（留着它只会让 UI 显示一本废书）。
 *
 * @param {object} arts `practice.qiArts`（`{ active, backup, known }`）
 * @param {number} seconds 本次获得的熟练度秒数（已乘过传承词条倍率）
 * @param {(art:object)=>number} [rateOf] 按功法类别给的额外倍率（M4 第 3 批：桂冈 `u_art_<kind>`，
 *   缺省 / 非正数按 1）。语义：**每 1 原始秒产出 `rate` 熟练度秒**；主修填满消耗的原始秒数
 *   按 `take / rate` 结算，剩余原始秒结转给备选并按备选自己的倍率放大。
 * @returns {{ applied:number, discarded:number, switchedTo:string|null }}
 */
export const routePracticeSecondsOf = (arts, seconds, rateOf) => {
  const out = { applied: 0, discarded: 0, switchedTo: null }
  let left = Math.max(Number(seconds) || 0, 0)
  if (left <= 0) return out
  if (!arts) {
    out.discarded = left
    return out
  }
  const known = arts.known && typeof arts.known === 'object' ? arts.known : {}

  // 最多两轮：主修 →（自动切替）→ 备选。第二轮结束后仍是剩多少丢多少。
  for (let round = 0; round < 2 && left > 0; round += 1) {
    const id = arts.active
    const entry = id ? known[id] : null
    const art = id ? QI_ART_MAP[id] : null
    if (!entry || !art) break

    const rawRate = typeof rateOf === 'function' ? Number(rateOf(art)) : 1
    const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1
    const take = Math.min(left * rate, practiceRoomOf(entry, art))
    if (take > 0) {
      entry.practiceSeconds = (Number(entry.practiceSeconds) || 0) + take
      left = Math.max(left - take / rate, 0)
      out.applied += take
    }
    if (left <= 0) break

    // 主修已满：备选有余量就接替，否则剩余直接丢弃
    const backupId = arts.backup
    const hasBackup = backupId && backupId !== arts.active
    const backupEntry = hasBackup ? known[backupId] : null
    const backupArt = hasBackup ? QI_ART_MAP[backupId] : null
    if (!backupEntry || !backupArt || practiceRoomOf(backupEntry, backupArt) <= 0) break

    arts.active = backupId
    arts.backup = null
    out.switchedTo = backupId
  }

  out.discarded = left
  return out
}
