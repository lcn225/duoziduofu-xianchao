// 子嗣页的两套表格列定义（2026-10-22 P28.5 从 InnerCourt.vue 抽出）
//
// 为什么抽出来：P27 #3「子嗣页太杂乱」要求「列定义抽文件」。视图本身 1200 行，
// 两套列定义占 170 行，改布局要先翻过它们。
//
// 依赖约定：本文件只 import 跨页可复用的纯函数与 Naive UI 组件；
// **视图本地的闭包（读时钟 ref、弹提示、调 store）由调用方从 deps 传进来**，
// 这样列定义不会反过来抓视图状态。
import { h } from 'vue'
import { NButton, NSelect, NTag } from 'naive-ui'
import {
  OFFSPRING_EQUIP_SLOTS,
  offspringEquippedCountOf
} from '../plugins/offspringEquipment'
import {
  rankName,
  rootCountName,
  fateLabelOf,
  offspringRealmNameOf,
  offspringDisplayNameOf,
  offspringRootElementsOf
} from '../plugins/innerCourt'
import { formatAmount } from '../plugins/currency'
import { traitSetSummaryTextOf } from '../plugins/traitRoll'

/**
 * 子嗣历练日结明细（原 InnerCourt.vue 876-920）。纯行数据，无视图闭包。
 * `onOpenDetail(id)` 可选：传了就把姓名做成可点的（弹 P41 #4 的共用详情卡）。
 */
export function createExpeditionColumns(deps = {}) {
  const { onOpenDetail } = deps
  return [
    {
      title: '姓名',
      key: 'name',
      width: 110,
      render: row =>
        onOpenDetail
          ? h(
              NButton,
              { text: true, type: 'primary', size: 'small', onClick: () => onOpenDetail(row.id) },
              { default: () => row.name }
            )
          : row.name
    },
    { title: '地图', key: 'mapName', width: 110 },
    { title: '档位', key: 'modeName', width: 110 },
    { title: '事件', key: 'events', width: 64, align: 'right' },
    {
      title: '战斗',
      key: 'battles',
      width: 90,
      render: row => (row.battles ? `${row.wins} 胜 ${row.losses} 负` : '—')
    },
    {
      title: '采集/拾遗',
      key: 'gathers',
      width: 100,
      render: row => `${row.gathers}/${row.pickups}`
    },
    { title: '灵石', key: 'stones', width: 80, align: 'right', render: row => row.stones || '—' },
    { title: '材料', key: 'items', width: 70, align: 'right', render: row => row.items || '—' },
    {
      title: '残页',
      key: 'fragments',
      width: 70,
      align: 'right',
      render: row => row.fragments || '—'
    },
    {
      title: '修为',
      key: 'cultivationGain',
      width: 82,
      align: 'right',
      render: row => (row.cultivationGain > 0 ? `+${formatAmount(row.cultivationGain)}` : '—')
    },
    {
      title: '状态',
      key: 'status',
      width: 100,
      render: row => {
        if (row.leveled) return h('span', { style: 'color:#18a058' }, `晋 ${offspringRealmNameOf(row.level)}`)
        // 封顶文案跟着境界表走（旧版写死「九层圆满」，30 级表下满级是金丹十层）
        return h('span', { style: 'color:#999' }, row.maxed ? `${offspringRealmNameOf(row.level)}圆满` : '在外')
      }
    }
  ]
}

/**
 * 子嗣主表（原 InnerCourt.vue 956-1125）。
 * 渲染函数直接读 `growthText`，时钟走动时阶段/仙龄会跟着更新 ——
 * 所以这里收的是闭包本身，不是快照值。
 */
export function createOffspringColumns(deps) {
  const {
    genderOf,
    growthText,
    growthShortText,
    realmText,
    cultivationTip,
    expeditionOptions,
    onSetExpeditionMode,
    workable,
    workBlockedText,
    jobOptions,
    onAssignJob,
    isMarriedOut,
    elementNames,
    onOpenEquipment,
    onOpenDetail
  } = deps

  return [
    {
      title: '姓名',
      key: 'name',
      width: 120,
      render: row =>
        h('span', { style: 'display:inline-flex;align-items:center;gap:6px' }, [
          h(
            NTag,
            {
              size: 'small',
              type: row.gender === 'female' ? 'error' : 'info',
              bordered: false
            },
            { default: () => genderOf(row).label }
          ),
          // P41 #4：点名字弹共用详情卡（秘境整备 / 家族树 / 历练流水用的是同一张）
          onOpenDetail
            ? h(
                NButton,
                { text: true, type: 'primary', size: 'small', onClick: () => onOpenDetail(row.id) },
                { default: () => offspringDisplayNameOf(row) }
              )
            : offspringDisplayNameOf(row)
        ])
    },
    {
      title: '阶段 / 仙龄',
      key: 'birthTime',
      width: 150,
      sorter: (a, b) => (a.birthTime || 0) - (b.birthTime || 0),
      // 名册只留 `启蒙 · 9 岁`；阶段内天数在详情卡 / 窄屏卡片里看（2026-12-02）
      render: row => (growthShortText ? growthShortText(row) : growthText(row))
    },
    {
      title: '境界',
      key: 'realmLevel',
      width: 132,
      sorter: (a, b) => (a.realmLevel || 0) - (b.realmLevel || 0),
      render: row =>
        row.hasRoot
          ? h('span', { title: cultivationTip(row) }, realmText(row))
          : h('span', { style: 'color:#999' }, '凡人')
    },
    // B14-c #7 传功阁：子嗣学到的功法（只 1 门，不可替换）。
    // 百分比显示 `b − 1`（0%~21%），**不显示含全局 k 的净值**。
    {
      title: '功法',
      key: 'libraryArtId',
      width: 130,
      render: row => {
        if (!row.hasRoot) return h('span', { style: 'color:#999' }, '—')
        // E（2026-12-26）：已故归档骨架不留功法字段
        if (row.libraryArtId === undefined) return h('span', { style: 'color:#999' }, '—')
        if (!row.libraryArtName) return h('span', { style: 'color:#999' }, '未习得')
        return h('span', { title: '传功阁功法：只加修炼速度' }, `${row.libraryArtName}（+${row.libraryArtBonusPct.toFixed(1)}%）`)
      }
    },
    // 2026-10-20 按用户反馈重排：境界、岗位/历练、状态先看；
    // 灵根 / 本命 / 词条平时不查，挪到后半段。
    {
      title: '历练 / 岗位',
      key: 'job',
      width: 160,
      render: row => {
        if (row.status === 'fallen' || row.status === 'passed_away') {
          return h('span', { style: 'color:#999' }, '—')
        }
        if (row.hasRoot) {
          // 有灵根：练气二层起可派历练；不满二层继续后台打坐
          if (!row.expeditionEligible) {
            return h(
              'span',
              {
                style: 'color:#999',
                title: '有灵根子嗣自动修炼；练气二层后可历练'
              },
              '修炼中'
            )
          }
          return h(NSelect, {
            size: 'small',
            value: row.expeditionMode || 'cultivate',
            options: expeditionOptions,
            onUpdateValue: value => onSetExpeditionMode(row.id, value)
          })
        }
        if (!workable(row)) return h('span', { style: 'color:#999' }, workBlockedText(row))
        return h(NSelect, {
          size: 'small',
          value: row.job || null,
          clearable: true,
          placeholder: '安排',
          options: jobOptions,
          onUpdateValue: value => onAssignJob(row.id, value)
        })
      }
    },
    {
      title: '状态',
      key: 'status',
      width: 92,
      render: row => {
        if (row.status === 'fallen') {
          return h(NTag, { size: 'small', bordered: false, type: 'error' }, { default: () => '陨落' })
        }
        if (row.status === 'passed_away') {
          return h(NTag, { size: 'small', bordered: false }, { default: () => '已故' })
        }
        // 2026-11-26 #2：子嗣「养伤」已删除，状态不再有这一档
        // B1：寿元 90% 起第 1 档红点（《模块解锁方针》§四）
        if (row.lifespanWarn) {
          return h(
            NTag,
            {
              size: 'small',
              bordered: false,
              type: 'warning',
              title: `寿元 ${Math.floor(row.lifespanYears || 0)} 岁，当前 ${Math.floor(row.lifelongAge || 0)} 岁`
            },
            { default: () => '寿元将尽' }
          )
        }
        return h(NTag, { size: 'small', bordered: false, type: 'success' }, { default: () => '存活' })
      }
    },
    // P36 第 3 步子嗣装备：4 槽里只开 攻 / 防（同参走课题 B、灵兽未做）。
    // 陨落 / 已故的子嗣离世时装备已自动回背包（方案 A）；仍留按钮只作老档遗留装备的兜底出口。
    {
      title: '装备',
      key: 'equipment',
      width: 92,
      render: row => {
        const dead = row.status === 'fallen' || row.status === 'passed_away'
        const count = offspringEquippedCountOf(row)
        if (dead) {
          return count
            ? h(
                NButton,
                {
                  size: 'tiny',
                  quaternary: true,
                  onClick: () => onOpenEquipment(row)
                },
                { default: () => '卸装备' }
              )
            : h('span', { style: 'color:#999' }, '—')
        }
        return h(
          NButton,
          {
            size: 'tiny',
            quaternary: true,
            type: count ? 'primary' : 'default',
            onClick: () => onOpenEquipment(row)
          },
          { default: () => `装备 ${count}/${OFFSPRING_EQUIP_SLOTS.length}` }
        )
      }
    },
    {
      title: '加成',
      key: 'bonus',
      width: 92,
      align: 'right',
      sorter: (a, b) => a.bonus - b.bonus,
      render: row =>
        row.status === 'fallen' || row.status === 'passed_away'
          ? h('span', { style: 'color:#999' }, '—')
          : h(
              'span',
              { style: 'color:#18a058;font-weight:600' },
              `+${(row.bonus * 100).toFixed(1)}%`
            )
    },
    {
      title: '子女',
      key: 'childrenIds',
      width: 76,
      align: 'right',
      sorter: (a, b) => (a.childrenIds?.length || 0) - (b.childrenIds?.length || 0),
      render: row => {
        const n = row.childrenIds?.length || 0
        if (!n) return h('span', { style: 'color:#999' }, '—')
        // B17-a（2026-11-10）：每对 6 胎上限删除，只报人数
        return `${n} 人`
      }
    },
    {
      title: '配偶',
      key: 'spouse',
      width: 170,
      ellipsis: { tooltip: true },
      render: row => {
        if (row.status === 'fallen' || row.status === 'passed_away') {
          return h('span', { style: 'color:#999' }, '—')
        }
        if (row.gender === 'female') return isMarriedOut(row) ? '已外嫁' : '—'
        if (!row.spouse) return h('span', { style: 'color:#999' }, '未婚')
        const state =
          row.spouseStatus === 'pregnant' ? '（孕）' : row.spouseStatus === 'recovering' ? '（休养）' : ''
        const roots = rootCountName(row.spouse.rootCount)
        return `${row.spouse.name} · ${rankName(row.spouse.rank)} · ${roots}${state}`
      }
    },
    {
      title: '灵根',
      key: 'rootCount',
      width: 170,
      ellipsis: { tooltip: true },
      sorter: (a, b) => (a.rootCount || 0) - (b.rootCount || 0),
      render: row => (row.hasRoot ? `${row.rootCount} 系 · ${elementNames(offspringRootElementsOf(row))}` : '—')
    },
    {
      title: '本命',
      key: 'fate',
      width: 140,
      ellipsis: { tooltip: true },
      render: row => fateLabelOf(row)
    },
    {
      title: '词条',
      key: 'traits',
      width: 200,
      ellipsis: { tooltip: true },
      // 词条 v2（2026-12-23）：新制 `traitSet` 只列一级名 + 品质；老档仍列旧 traits 名。
      // M3：在世 + 未被夺过的子嗣标「可夺」；已夺标「已夺」；已故置灰不可夺。
      render: row => {
        if (row.traitSet) {
          const summary = traitSetSummaryTextOf(row.traitSet)
          if (row.status === 'fallen' || row.status === 'passed_away') {
            return h('span', { style: 'color:#999' }, summary)
          }
          if (row.traitsRobbed) {
            return h('span', { style: 'display:inline-flex;align-items:center;gap:4px' }, [
              summary,
              h(NTag, { size: 'tiny', bordered: false }, { default: () => '已夺' })
            ])
          }
          if (row.robbable) {
            return h('span', { style: 'display:inline-flex;align-items:center;gap:4px' }, [
              summary,
              h(NTag, { size: 'tiny', bordered: false, type: 'warning' }, { default: () => '可夺' })
            ])
          }
          return summary
        }
        return (row.traits || []).map(t => t.name).join('、') || '无'
      }
    },
    {
      title: '生母',
      key: 'motherName',
      width: 150,
      ellipsis: { tooltip: true },
      render: row => {
        const name = row.motherName || '—'
        // E（2026-12-26）：已故归档骨架不保留母亲位阶（不显示成「凡女」）
        return row.motherRankAtBirth === undefined
          ? name
          : `${name}（${rankName(row.motherRankAtBirth)}）`
      }
    }
  ]
}
