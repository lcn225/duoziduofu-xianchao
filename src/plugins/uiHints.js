/**
 * 引导弹窗「已看过」的键（2026-12-03 A2 阶段 4）。
 *
 * 存放位置 = 存档顶层 `ui.hintsSeen`（`stores/modules/persistence.js` 的 state），
 * 照 `innerCourt.introShown` 的先例：
 *   · 新档首次进入对应页面 → 弹一次；
 *   · 老档读档 → 统一静默置 true，**不补弹历史玩家**；
 *   · 关掉之后不常驻、不再弹（「收进『？』或摘要条」是后续可选项，本批不做）。
 *
 * ⚠ 新增键要**追加**到这张表 —— 读档归一化按它给老档补 true。
 * ⚠ 判「老档」看的是「存档里有没有 `ui.hintsSeen` 字段」，
 *   不是 `isNewPlayer`：新玩家领完开局红包（`isNewPlayer` 翻 false）之后
 *   可能过很久才第一次进飞鹰阁，用后者会把新档误判成老档、从此看不到这批描写。
 */
/** 飞鹰阁开张（老九）：首次进入已解锁的飞鹰阁 */
export const HINT_FACTION_VAULT = 'factionVaultIntro'
/** 封地建设（洪晃）：首次进入建设页 */
export const HINT_ESTATE_BUILD = 'estateBuildIntro'
/**
 * 通用心法红点说明：拿到《黄庭经》/《通明经》后首次进「功法·同参」弹一次。
 * **刻意不进 HINT_KEYS**：这批玩家（含老档）已经持有通用心法却被红点困住，
 * 正是本次要解释的对象；老档静默置已看会让他们永远看不到说明。
 */
export const HINT_UNIVERSAL_ART = 'universalArtIntro'

export const HINT_KEYS = [HINT_FACTION_VAULT, HINT_ESTATE_BUILD]
