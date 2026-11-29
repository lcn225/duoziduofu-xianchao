// G7 校准工具的「本阶三槽 + 回血丹」默认装载（只是工具参数，不是运行时真源）。
//
// 2026-11-28 #4 并入后：配方数值一律从生产 `arts.js` 的 `RECIPES` 读，
// 这里只保留**选哪几条配方**（每阶各取一艺的攻击向 + 本阶回血丹），别再抄一份数值。
// 旧镜像 `scripts/lib/design-recipes.mjs` 已删除。
import { recipeById } from '../../src/plugins/arts.js'

const SLOT_RECIPES = {
  1: { potion: 'alchemy_juqi', talisman: 'talisman_pofeng', array: 'array_xiaojuling', heal: 'alchemy_huixue' },
  2: { potion: 'alchemy_xuanyuan', talisman: 'talisman_pojun', array: 'array_juling', heal: 'alchemy_yangyuan' },
  3: { potion: 'alchemy_jiuzhuan', talisman: 'talisman_potian', array: 'array_dajuling', heal: 'alchemy_xuling' }
}

const pick = (tier, slot) => {
  const id = SLOT_RECIPES[tier][slot]
  const recipe = recipeById(id)
  if (!recipe?.effect) throw new Error(`buff-loadout: 配方 ${id}（${tier}/${slot}）不存在或缺 effect`)
  return recipe
}

/** `{ potion:{recipeId,effect}, talisman:{...}, array:{...}, heal:{recipeId,ratio} }`，按阶 */
export const DEFAULT_LOADOUT = Object.fromEntries(
  [1, 2, 3].map(tier => {
    const potion = pick(tier, 'potion')
    const talisman = pick(tier, 'talisman')
    const array = pick(tier, 'array')
    const heal = pick(tier, 'heal')
    return [
      tier,
      {
        potion: { recipeId: potion.id, effect: { type: potion.effect.type, value: potion.effect.value } },
        talisman: { recipeId: talisman.id, effect: { type: talisman.effect.type, value: talisman.effect.value } },
        array: { recipeId: array.id, effect: { type: array.effect.type, value: array.effect.value } },
        heal: { recipeId: heal.id, ratio: heal.effect.value }
      }
    ]
  })
)
