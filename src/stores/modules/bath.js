// 【炼体药浴】运行时层（B4a，2026-10-27）
//
// 纯函数在 `plugins/bath.js`；这里只做四件事：
//   ① 组装 opts（预览与结算共用同一份，别各拼一次）；
//   ② 一轮炼体结算一次：先补料到 cap → 吸一次 → 把「体魄」交给 `cultivateBody`；
//   ③ 派生 UI 用的药力条 / 预览；
//   ④ 落盘（`cultivateBody` 自己会存，只吃料没吸收时要自己补一次）。
//
// ⚠ 药浴**不烧灵力**（B4a）：body 轮次不再调 `meditateInSlice`，灵力全归内功打坐。
//   体力照旧 15/h —— 白天体力预算的取舍没变（《炼体药浴》§八）。
// ⚠ 老档没有 `bath` 字段：靠 `persistence.deepMerge` 按默认值补齐，
//   **不写 migrate、不动 `SAVE_VERSION`**。

import { addUnits, nextInstanceIdOf, planFromUnits, takeUnits } from '../../plugins/stacks.js'
import {
  BATH_ELEMENTS,
  BATH_POOL_UNLOCK_MANOR_LEVEL,
  bathParamsOf,
  bathPoolCapMultiplierOf,
  bathPoolLevelOf,
  bathPoolStockLimitOf,
  canAbsorb,
  convertBathPool,
  createBathPoolState,
  diagnoseBathShortageOf,
  emptyMedicine,
  medicinePctOf,
  normalizeBathPool,
  planBathRound,
  planBathRounds,
  planPoolFill
} from '../../plugins/bath.js'
import { REALM_MAX_LEVEL } from '../../plugins/realm.js'
// P62 阶段 D1：离线材料账本（在线不激活，行为不变）
import {
  offlineMaterialBagActive,
  offlineMaterialBagItems,
  takeOfflineMaterialUnits
} from '../../plugins/arts.js'

export const state = () => ({
  // 五系药力池：{ metal, wood, water, fire, earth }
  // pool = 药浴池的独立仓（B4b）：建池后材料从背包搬到这里全天候转换
  bath: { medicine: emptyMedicine(), pool: createBathPoolState() }
})

export const getters = {
  /** 五系药力（老档 / 脏档缺字段时补 0，写回不做，读的地方统一走这里） */
  bathMedicine() {
    const raw = this.bath?.medicine || {}
    const out = emptyMedicine()
    for (const el of BATH_ELEMENTS) {
      const v = Number(raw[el])
      out[el] = Number.isFinite(v) ? v : 0
    }
    return out
  },

  /**
   * 药力上限倍率（真值表 §5.11b）：建了药浴池就按池子等级 ×1 / 1.5 / 2 / 3 / 4，
   * 没建池 = 浴桶口径 ×1。
   */
  bathCapMultiplier() {
    return bathPoolCapMultiplierOf(this.bathPoolLevel)
  },

  bathParams() {
    return bathParamsOf(this.bodyLevel, { capMultiplier: this.bathCapMultiplier })
  },

  /** 五系药力百分比（UI 药力条） */
  bathMedicinePct() {
    return medicinePctOf(this.bathMedicine, this.bathParams.cap)
  },

  bathCanAbsorb() {
    return canAbsorb(this.bathMedicine, this.bathParams)
  },

  /** 药浴池等级；0 = 没建 */
  bathPoolLevel() {
    return bathPoolLevelOf(this.estate?.buildings?.bathhouse)
  },

  /** 药浴池解锁了没有（乡侯府 Lv.2，§9.1） */
  bathPoolUnlocked() {
    return (Number(this.estate?.buildings?.manor) || 0) >= BATH_POOL_UNLOCK_MANOR_LEVEL
  },

  /**
   * 药浴池建成了没有。
   * **A4（2026-10-26）：浴桶与药浴池不并存 —— 建池后浴桶关闭**，只吸不补，
   * 材料由池子全天候转换。
   */
  bathPoolBuilt() {
    return this.bathPoolLevel > 0
  },

  /** 池子独立仓里的材料（脏档兜底：非数组 / 缺 id 的直接扔掉） */
  bathPoolStock() {
    return normalizeBathPool(this.bath?.pool).stock
  },

  /**
   * 封地页「药浴池」卡片要的全部展示值。
   * ⚠ 存量上限 / 药力上限倍率都**只按池子等级算**，转换速率恒定 1 件/小时（§9.2）。
   */
  bathPoolView() {
    const level = this.bathPoolLevel
    const pool = normalizeBathPool(this.bath?.pool)
    const params = this.bathParams
    return {
      level,
      built: level > 0,
      unlocked: this.bathPoolUnlocked,
      stockCount: pool.stock.length,
      stockLimit: bathPoolStockLimitOf(level),
      capMultiplier: bathPoolCapMultiplierOf(level),
      convertedTotal: pool.convertedTotal,
      /** 每小时恒定 1 件（§9.2） */
      perHour: 1,
      /** 转完现货需要多久（游戏小时）；用于文案提示 */
      hoursToConvert: pool.stock.length,
      medicine: this.bathMedicine,
      medicinePct: this.bathMedicinePct,
      cap: params.cap,
      floor: params.floor,
      /** #38：短板系诊断（药力 / 池内该系存量 / 背包可投件数），供页内补料提示 */
      shortage: diagnoseBathShortageOf({
        medicine: this.bathMedicine,
        params,
        stock: pool.stock,
        items: this.items || [],
        ...this.bathExcludeOptions
      }),
      /** 离下一次转换还有多少游戏秒 */
      secondsToNext: Math.max(
        3600 - (Math.max(Number(this.clockGameTime) || 0, 0) - pool.lastConvertSeconds) % 3600,
        0
      )
    }
  },

  /** 外功已到顶（18 级 + 体魄满）—— 再吃药浴没有意义，直接停嘴 */
  bathMaxed() {
    return (
      Number(this.bodyLevel) >= REALM_MAX_LEVEL &&
      Number(this.bodyCultivation) >= Number(this.maxBodyCultivation)
    )
  },

  /**
   * 药浴的排除项 —— **浴桶与池子共用同一套防呆漏斗**（《炼体药浴》§四 / §9.3）。
   * 2026-11-07 B11-a1：并入**百艺配方锁** —— 排班配方要用的品种，药浴不许吃
   * （优先级：配方锁 > 药浴，《模块七》§一）。
   */
  bathExcludeOptions() {
    const own = Array.isArray(this.lockedSpecies) ? this.lockedSpecies : []
    const recipe = Array.isArray(this.recipeLockedSpecies) ? this.recipeLockedSpecies : []
    return {
      lockedSpecies: [...new Set([...own, ...recipe])],
      activeFateItemId: this.practice?.fateItems?.active || null,
      activePetId: this.activePet?.id || null,
      equippedIds: []
    }
  },

  /** 结算 / 预览共用的 opts（改一处两边同时生效，断言里比对 deep equal） */
  bathPlanOptions() {
    return {
      items: this.items || [],
      medicine: this.bathMedicine,
      bodyLevel: this.bodyLevel,
      capMultiplier: this.bathCapMultiplier,
      maxed: this.bathMaxed,
      instantTopUp: !this.bathPoolBuilt,
      // 词条 v2 · M4 第 10 批 D：桂冈抢来的「药浴效率」（无词条恒 0，旧行为不变）
      absorbBonus: Math.max(Number(this.gangTraitBonusOf?.('u_bath')) || 0, 0),
      ...this.bathExcludeOptions
    }
  },

  /**
   * 下一轮会吃哪些材料（只读预览，《炼体药浴》§六.2 明确要求给玩家看）。
   * 纯函数、不落地 —— 拿完就丢，别把 `medicine` 写回 state。
   */
  bathPreview() {
    const plan = planBathRound(this.bathPlanOptions)
    return {
      picks: plan.consumed,
      absorbed: plan.absorbed,
      gained: plan.gained,
      medicine: plan.medicine,
      params: plan.params
    }
  }
}

export const actions = {
  /**
   * **药浴池的懒结算**：把「上次结算 → nowSeconds」之间的整小时数一次转完（1 件/小时）。
   *
   * 调用点有三处（都幂等，重复调只是空转）：
   *   · `clock.js` 的 tick —— 探索 / 秘境时 dayLoop 冻结，但池子照样全天候转；
   *   · `advanceDayLoop` —— 离线重放不走 tick，靠这一处补上；
   *   · `runOfflineSimulation` 收尾 —— 探索 / 秘境那条线连 dayLoop 都不走。
   *
   * ⚠ 这里**不落盘**：tick 每 15 游戏分跑一次，自己存会把 IndexedDB 打爆；
   *   在线由 tick 末尾的 `saveData`、离线由批次吞掉，两边都已经有落盘点。
   */
  settleBathPool(nowSeconds) {
    if (!this.bathPoolBuilt) return null
    // 快路径：没到整小时就直接走 —— tick 每 15 游戏分（≈0.25 现实秒）一次，
    // 每次都去 normalize 上万件存量会把主线程拖死
    const raw = this.bath?.pool
    const last = Number(raw?.lastConvertSeconds) || 0
    if ((Number(nowSeconds) || 0) - last < 3600) return null
    // 直接把原始池交给 convertBathPool —— 它内部已经 `normalizeBathPool`，
    // 这里再 normalize 一次就是整池一万件的第二遍过滤（P62 第二刀，2026-11-15）
    const result = convertBathPool(raw, {
      nowSeconds,
      medicine: this.bathMedicine,
      params: this.bathParams,
      // 外功满级 = 再吞就是白扔材料（与浴桶「满级停嘴」同规则）
      maxed: this.bathMaxed
    })
    if (result.hours <= 0) return result
    this.bath = { ...(this.bath || {}), medicine: result.medicine, pool: result.pool }
    return result
  },

  /**
   * **一键投入**：按「先低阶 → 同阶先低成色」把背包里的五系灵材搬进池子，填到存量上限。
   * 装备中 / 品种锁 / 同参 / 出战灵宠占用的材料自动跳过（与浴桶同一套漏斗）。
   */
  fillBathPool() {
    if (!this.bathPoolBuilt) return { ok: false, message: '药浴池还没建' }
    const pool = normalizeBathPool(this.bath?.pool)
    const limit = bathPoolStockLimitOf(this.bathPoolLevel)
    if (pool.stock.length >= limit) return { ok: false, message: '池子已经装满' }
    const picks = planPoolFill({
      items: this.items || [],
      stock: pool.stock,
      stockLimit: limit,
      // 2026-11-07：抓料改成「五系缺口优先」，必须把当前药力和 cap/floor 传进去
      medicine: this.bathMedicine,
      opts: { ...this.bathExcludeOptions, params: this.bathParams }
    })
    if (!picks.length) {
      return { ok: false, message: '没有需要补的灵材（五系药力都不缺，或背包里没有可用料）' }
    }

    // P57：一条现在可能是整摞，`picks` 是「一件一个」的清单 —— 按 id 汇总扣数量
    this.items = takeUnits(this.items, planFromUnits(picks))
    // `location:'estate'` = 不占背包容量；取出时再改回 'inventory'。
    // 池子库存仍是「一件一条」（`count: 1`），转换/取出逻辑不变。
    // ⚠ **每件必须发一个新的唯一 `id`**（2026-11-30 修）：`picks` 里同一摞的每一件
    //   都是同一个对象、共用同一个 `id`；直接铺成 N 条会让池内出现 N 条同 id 的条目。
    //   转换层虽然已改成按对象引用删，但「一件一条」的 id 唯一是池子的原始契约，
    //   留着重复 id 迟早再坑一次（2026-11-30 真档：一摞 500 件投进去、转 6 件就整摞消失）。
    const moved = picks.map(item => ({
      ...item,
      id: nextInstanceIdOf(item),
      count: 1,
      location: 'estate'
    }))
    this.bath = { ...this.bath, pool: { ...pool, stock: [...pool.stock, ...moved] } }
    this.saveData()
    return { ok: true, count: moved.length }
  },

  /**
   * **全部取出**：把池子里**还没转换**的材料退回背包（已转化的药力不可逆，见 §9.2）。
   */
  emptyBathPool() {
    const pool = normalizeBathPool(this.bath?.pool)
    if (!pool.stock.length) return { ok: false, message: '池子里没有材料' }
    const back = pool.stock.map(item => ({ ...item, count: 1, location: 'inventory' }))
    // 退回时要合并回原摞，不能一件一条 append（那等于又把碎片塞回去）
    this.items = back.reduce((list, item) => addUnits(list, item), this.items || [])
    this.bath = { ...this.bath, pool: { ...pool, stock: [] } }
    this.saveData()
    return { ok: true, count: back.length }
  },

  /**
   * **一轮炼体**（1 游戏小时）结算一次 —— 由 `dayLoop` 的 `completions` 调用。
   *
   * ⚠ 不能按切片结算：一个 body 轮 = 4 个 tick，按切片会吸 4 次、日修为翻四倍。
   *
   * @returns {object} `planBathRound` 的结果（`consumed` / `absorbed` / `gained` 给流水账用）
   */
  settleBodyRound({ offline = false } = {}) {
    // P62 阶段 D1：离线块内只认账本里的剩余材料（块内背包材料只减不增）。
    // ⚠ 建了药浴池后浴桶关闭（`instantTopUp:false`），`items` 根本不会被读 —— 别白建视图
    const useLedger = offlineMaterialBagActive() && !this.bathPoolBuilt
    const opts = useLedger
      ? { ...this.bathPlanOptions, items: offlineMaterialBagItems() }
      : this.bathPlanOptions
    const plan = planBathRound(opts)
    // 没吃也没吸 —— 药力不足或已满级。不动 state，也不落盘。
    if (!plan.consumed.length && !plan.absorbed) return plan

    if (plan.consumed.length) {
      // `consumed` 里同一条可能出现多次（一摞吃了好几件），按 id 汇总扣数量
      // 离线账本生效时只累计，块末由 `offline.js` 一次性写回背包
      const taken = planFromUnits(plan.consumed)
      if (!takeOfflineMaterialUnits(taken)) this.items = takeUnits(this.items, taken)
    }
    this.bath = { ...this.bath, medicine: plan.medicine }

    if (plan.absorbed) {
      // cultivateBody 内部会 clamp / 突破 / saveData —— 这里不要重复存
      this.cultivateBody(plan.gained, { countTime: !offline })
    } else {
      // 只吃了料、没吸收到：`dayLoop` 末尾那条 save 条件在有练功切片时会跳过，
      // 所以这一笔必须自己落盘，否则刷新就丢了吃掉的材料
      this.saveData()
    }
    return plan
  },

  /**
   * **一周炼体批量结算**（金丹周引擎 B17-b W2b，2026-12-23）：
   * 一次配平 + `rounds` 轮吸收（`planBathRounds`，等价连续调 `rounds` 次 `settleBodyRound`），
   * 扣料 / 写药力 / `cultivateBody` / 落盘各只做一次（逐轮是 35 次）。
   *
   * ⚠ 周粒度近似（同离线块）：`bathParams` 取结算时的外功等级，周内突破后的新 `floor / gain`
   *   从下一周生效。
   */
  settleBodyWeek(rounds = 0, { offline = false } = {}) {
    // 离线账本激活时只累计扣料（块末一次性写回背包），口径同 settleBodyRound
    const useLedger = offlineMaterialBagActive() && !this.bathPoolBuilt
    const opts = useLedger
      ? { ...this.bathPlanOptions, items: offlineMaterialBagItems() }
      : this.bathPlanOptions
    const plan = planBathRounds(opts, rounds)
    // 没吃也没吸 —— 不动 state，也不落盘
    if (!plan.consumed.length && !plan.absorbedCount) return plan

    if (plan.consumed.length) {
      const taken = planFromUnits(plan.consumed)
      if (!takeOfflineMaterialUnits(taken)) this.items = takeUnits(this.items || [], taken)
    }
    this.bath = { ...(this.bath || {}), medicine: plan.medicine }

    if (plan.absorbedCount > 0) {
      // cultivateBody 内部会 clamp / 突破 / saveData —— 这里不要重复存
      this.cultivateBody(plan.gained, { countTime: !offline })
    } else {
      // 只吃了料、没吸收到：必须自己落盘，否则刷新就丢了吃掉的材料
      this.saveData()
    }
    return plan
  }
}
