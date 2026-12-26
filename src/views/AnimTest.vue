<template>
  <n-layout>
    <n-layout-header bordered>
      <n-page-header>
        <template #title>探索动画测试</template>
        <template #subtitle>
          <n-space align="center" :size="8">
            <n-tag size="small" type="warning">开发期临时页</n-tag>
            <n-text depth="3">P28.2 横版卷轴 / 长岭乡 · 地址 #/animtest</n-text>
          </n-space>
        </template>
      </n-page-header>
    </n-layout-header>

    <n-layout-content>
      <div class="test-wrap">
        <n-card title="场景" :bordered="false">
          <div ref="stageBox" class="stage">
            <ExploreScene
              :skin="skin"
              :scene-height="shown.scene"
              :far-speed="shown.far"
              :near-speed="shown.near"
              :far-scale="farScale"
              :near-scale="nearScale"
              :hero-height="shown.hero"
              :hero-x="heroX"
              :hero-ground="heroGround"
              :hero-flip="heroFlip"
              :far-mirror="farMirror"
              :float-bob-amp="floatBobAmp"
              :float-bob-dur="floatBobDur"
              :float-sway-amp="floatSwayAmp"
              :float-sway-dur="floatSwayDur"
              :paused="paused"
              :checker="checker"
            />
          </div>
          <template #footer>
            <n-text depth="3" class="hint">
              远景（裁掉左边缘白边，直接拼接）→ 近景（树 + 地面，更快）→ 人物（真 alpha，原地走）。
              滑杆的值会存到浏览器本地，刷新不丢；三套皮肤各存一套（切皮肤自动换成该皮肤的滑杆值，
              「恢复默认」只回当前皮肤的预设）。
              ⚠ 默认开「等比缩放」：舞台宽基准 {{ TUNED_STAGE_WIDTH }}px（就是之前调好时的舞台），
              滑杆填基准值，探索页会按实际卡片宽度乘同一个系数 k —— 你现在看到的画面 = 探索页同宽下的画面。
              选「金丹 · 御盾飞行」后，可再调上下浮动 / 前后微摆的幅度与周期（实际像素）。
            </n-text>
          </template>
        </n-card>

        <n-card title="调试面板" :bordered="false">
          <n-grid :cols="controlCols" :x-gap="20" :y-gap="16">
            <n-grid-item>
              <div class="field">
                <span class="label">远景速度 <b>{{ farSpeed }}</b> px/s<template v-if="autoScale">（基准）</template></span>
                <n-slider v-model:value="farSpeed" :min="2" :max="60" :step="1" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">近景速度 <b>{{ nearSpeed }}</b> px/s<template v-if="autoScale">（基准）</template></span>
                <n-slider v-model:value="nearSpeed" :min="10" :max="480" :step="2" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">场景高度 <b>{{ sceneHeight }}</b> px<template v-if="autoScale">（基准）</template></span>
                <n-slider v-model:value="sceneHeight" :min="140" :max="360" :step="10" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">人物高度 <b>{{ heroHeight }}</b> px<template v-if="autoScale">（基准）</template></span>
                <n-slider v-model:value="heroHeight" :min="40" :max="180" :step="2" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">脚底离地 <b>{{ heroGround }}</b> %（场景高）</span>
                <n-slider v-model:value="heroGround" :min="4" :max="30" :step="1" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">人物横向 <b>{{ heroX }}</b> %（场景宽）</span>
                <n-slider v-model:value="heroX" :min="20" :max="80" :step="1" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">远景放大 <b>{{ farScale.toFixed(2) }}</b> ×</span>
                <n-slider v-model:value="farScale" :min="0.8" :max="1.6" :step="0.02" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">近景放大 <b>{{ nearScale.toFixed(2) }}</b> ×</span>
                <n-slider v-model:value="nearScale" :min="1" :max="2.2" :step="0.02" />
              </div>
            </n-grid-item>

            <!-- 御盾浮空专属（2026-12-25 参数化）：实际像素，不随等比缩放乘 k -->
            <n-grid-item>
              <div class="field">
                <span class="label">
                  御盾上下浮动 <b>{{ floatBobAmp }}</b> px
                  <em v-if="skin !== 'float'" class="off-tag">仅御盾飞行皮肤</em>
                </span>
                <n-slider v-model:value="floatBobAmp" :min="0" :max="8" :step="1" :disabled="skin !== 'float'" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">
                  御盾浮动周期 <b>{{ floatBobDur.toFixed(1) }}</b> s
                  <em v-if="skin !== 'float'" class="off-tag">仅御盾飞行皮肤</em>
                </span>
                <n-slider v-model:value="floatBobDur" :min="2" :max="10" :step="0.2" :disabled="skin !== 'float'" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">
                  御盾前后微摆 <b>±{{ floatSwayAmp }}</b> px
                  <em v-if="skin !== 'float'" class="off-tag">仅御盾飞行皮肤</em>
                </span>
                <n-slider v-model:value="floatSwayAmp" :min="0" :max="10" :step="1" :disabled="skin !== 'float'" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field">
                <span class="label">
                  御盾微摆周期 <b>{{ floatSwayDur.toFixed(1) }}</b> s
                  <em v-if="skin !== 'float'" class="off-tag">仅御盾飞行皮肤</em>
                </span>
                <n-slider v-model:value="floatSwayDur" :min="3" :max="12" :step="0.2" :disabled="skin !== 'float'" />
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field toggles">
                <span class="label">人物皮肤（探索页按境界自动切：练气走路 / 筑基骑猪 / 金丹御盾）</span>
                <n-radio-group v-model:value="skin" size="small">
                  <n-radio-button value="walk">练气 · 走路</n-radio-button>
                  <n-radio-button value="pig">筑基 · 骑黑猪</n-radio-button>
                  <n-radio-button value="float">金丹 · 御盾飞行</n-radio-button>
                </n-radio-group>
              </div>
            </n-grid-item>

            <n-grid-item>
              <div class="field toggles">
                <span class="label">开关</span>
                <n-space :size="16">
                  <n-checkbox v-model:checked="autoScale">等比缩放（探索页同款）</n-checkbox>
                  <n-checkbox v-model:checked="paused">暂停背景</n-checkbox>
                  <n-checkbox v-model:checked="checker">棋盘格（验 alpha）</n-checkbox>
                  <n-checkbox v-model:checked="farMirror">远景镜像拼接</n-checkbox>
                  <n-checkbox v-model:checked="heroFlip">人物左右翻转</n-checkbox>
                </n-space>
              </div>
            </n-grid-item>
          </n-grid>

          <n-alert type="info" class="tip">
            当前舞台宽 <b>{{ Math.round(stageWidth) }}</b> px → 缩放系数 k = <b>{{ k.toFixed(3) }}</b>；
            实际渲染：场景高 <b>{{ shown.scene }}</b> / 人物高 <b>{{ shown.hero }}</b> /
            远景 <b>{{ shown.far }}</b> · 近景 <b>{{ shown.near }}</b> px/s。
            <template v-if="autoScale">（滑杆填的是 1028 宽基准值）</template>
            <template v-else>（等比缩放已关：滑杆就是实际像素）</template>
          </n-alert>

          <n-alert v-if="checker" type="info" class="tip">
            棋盘格模式下背景被藏起来了。人物周围如果是一整块黑色方块 → 没有真透明；
            只有人物轮廓、能看到黑白格 → alpha 正常。
          </n-alert>

          <div class="json-row">
            <span class="label">当前参数（发我这份就行）</span>
            <div class="json-line">
              <n-input
                ref="jsonInput"
                :value="paramsJson"
                type="textarea"
                :autosize="{ minRows: 2, maxRows: 4 }"
                readonly
                size="small"
                class="json-box"
              />
              <n-button size="small" @click="copyParams">{{ copyState || '复制' }}</n-button>
              <n-button size="small" secondary @click="resetDefaults">恢复默认</n-button>
            </div>
            <span class="json-tip">复制按钮不可用时可点上面文本框全选后 Ctrl+C（全文自动换行，不用横向拖）。</span>
          </div>
        </n-card>
      </div>
    </n-layout-content>
  </n-layout>
</template>

<script setup>
  import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
  import { useRoute } from 'vue-router'
  import ExploreScene from '../components/ExploreScene.vue'

  /**
   * 开发期调参页（P28.2）。刻意不接到导航里，路由也只在 DEV 注册。
   * 支持 URL 参数，让 shot.mjs 能截到确定的形态（无头浏览器不能点按）：
   *   #/animtest?scene=260&hero=110&ground=13&far=18&near=60&x=46&checker=1
   */
  /**
   * 2026-12-26 v3（#50）：三套皮肤各自一套参数（用户分别调定）。
   *   walk  练气步行：far 9 / near 20 / scene 220 / hero 94 / ground 8 / x 46 / farScale 1.06 / nearScale 2.14
   *   pig   筑基骑猪：far 28 / near 108 / scene 220 / hero 104 / ground 10 / x 46 / farScale 1.06 / nearScale 2.14
   *   float 金丹御盾：far 60 / near 480 / scene 220 / hero 78 / ground 30 / x 46 / farScale 1.06 / nearScale 1.42
   *   浮空四参三皮肤相同（bob 4px·5.2s / sway ±9px·8.4s = ExploreScene 默认，即线上值）。
   * 换键 v2 → v3：v2 只存单套全局滑杆（最后一次存的是御盾那套），继续读会把三皮肤都盖成同一套。
   */
  const STORE_KEY = 'animtest:v3'
  const SKIN_PRESETS = {
    walk: { far: 9, near: 20, scene: 220, hero: 94, ground: 8, x: 46, farScale: 1.06, nearScale: 2.14, floatBob: 4, floatBobDur: 5.2, floatSway: 9, floatSwayDur: 8.4 },
    pig: { far: 28, near: 108, scene: 220, hero: 104, ground: 10, x: 46, farScale: 1.06, nearScale: 2.14, floatBob: 4, floatBobDur: 5.2, floatSway: 9, floatSwayDur: 8.4 },
    float: { far: 60, near: 480, scene: 220, hero: 78, ground: 30, x: 46, farScale: 1.06, nearScale: 1.42, floatBob: 4, floatBobDur: 5.2, floatSway: 9, floatSwayDur: 8.4 }
  }
  const SKIN_VALUES = ['walk', 'pig', 'float']
  const DEFAULTS = {
    paused: false,
    checker: false,
    farMirror: false,
    heroFlip: false,
    autoScale: true
  }

  const q = useRoute().query
  let saved = {}
  try {
    saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}
  } catch {
    saved = {}
  }
  // 优先级：URL 参数 > 本地存的值 > 皮肤预设值
  const pickFlag = (key, queryKey = key) => {
    if (q[queryKey] !== undefined) return q[queryKey] === '1'
    return Boolean(saved[key] ?? DEFAULTS[key])
  }
  // 人物皮肤：URL ?skin=float / pig 可直达，默认走路
  const skin = ref(SKIN_VALUES.includes(q.skin) ? q.skin : SKIN_VALUES.includes(saved.skin) ? saved.skin : 'walk')
  // 三皮肤各存一份参数（本地存的那份优先于预设值）；切皮肤时滑杆自动换成该皮肤那套
  const params = reactive(
    Object.fromEntries(SKIN_VALUES.map(s => [s, { ...SKIN_PRESETS[s], ...(saved.params?.[s] || {}) }]))
  )
  // URL 数值参数只覆盖当前皮肤（让 shot.mjs 能截到确定的形态）：
  //   #/animtest?skin=float&scene=220&hero=78&ground=30&far=60&near=480&bob=4&bobDur=5.2&sway=9&swayDur=8.4
  {
    const curSkinParams = params[skin.value]
    const num = (key, queryKey = key) => {
      const v = q[queryKey]
      if (v !== undefined && v !== '' && !Number.isNaN(Number(v))) curSkinParams[key] = Number(v)
    }
    num('far')
    num('near')
    num('scene')
    num('hero')
    num('ground')
    num('x')
    num('farScale')
    num('nearScale')
    num('floatBob', 'bob')
    num('floatBobDur', 'bobDur')
    num('floatSway', 'sway')
    num('floatSwayDur', 'swayDur')
  }
  const cur = computed(() => params[skin.value])

  const paused = ref(pickFlag('paused'))
  const checker = ref(pickFlag('checker'))
  const farMirror = ref(pickFlag('farMirror'))
  const heroFlip = ref(pickFlag('heroFlip'))

  // 当前皮肤的滑杆值（模板沿用旧 ref 名；读写落在 params[当前皮肤] 上）
  const makeSlider = key =>
    computed({
      get: () => cur.value[key],
      set: v => (cur.value[key] = v)
    })
  const farSpeed = makeSlider('far')
  const nearSpeed = makeSlider('near')
  const sceneHeight = makeSlider('scene')
  const heroHeight = makeSlider('hero')
  const heroGround = makeSlider('ground')
  const heroX = makeSlider('x')
  const farScale = makeSlider('farScale')
  const nearScale = makeSlider('nearScale')
  // 御盾浮空（float 皮肤）：URL ?bob=4&bobDur=5.2&sway=9&swayDur=8.4
  const floatBobAmp = makeSlider('floatBob')
  const floatBobDur = makeSlider('floatBobDur')
  const floatSwayAmp = makeSlider('floatSway')
  const floatSwayDur = makeSlider('floatSwayDur')

  /**
   * 2026-12-25：等比缩放（与探索页 `Exploration.vue` 同一套公式）。
   * 之前调好的舞台是 1280 视口下的 1028px 宽（1100 容器 − 测试页内边距 24 − 卡片内边距 48）。
   * 探索页在窄卡片里若固定 260 高会显得人巨大、画面挤；现在两处都按实际舞台宽算
   * k = clamp(宽/1028, 0.35, 1.35)，场景高 / 人物高 / 两层速度同乘。
   * 滑杆改的是**基准值**；关掉「等比缩放」则滑杆直接是实际像素（看绝对尺寸时用）。
   */
  const TUNED_STAGE_WIDTH = 1028
  const stageBox = ref(null)
  const stageWidth = ref(TUNED_STAGE_WIDTH)
  let stageRo = null
  onMounted(() => {
    if (!stageBox.value || typeof ResizeObserver === 'undefined') return
    stageRo = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width
      if (w > 0) stageWidth.value = w
    })
    stageRo.observe(stageBox.value)
  })
  onBeforeUnmount(() => stageRo?.disconnect())
  const autoScale = ref(pickFlag('autoScale', 'auto'))
  const k = computed(() =>
    autoScale.value ? Math.min(Math.max(stageWidth.value / TUNED_STAGE_WIDTH, 0.35), 1.35) : 1
  )
  const shown = computed(() => ({
    scene: +(sceneHeight.value * k.value).toFixed(1),
    hero: +(heroHeight.value * k.value).toFixed(1),
    far: +(farSpeed.value * k.value).toFixed(2),
    near: +(nearSpeed.value * k.value).toFixed(2)
  }))
  const paramsJson = computed(() =>
    JSON.stringify({
      far: farSpeed.value,
      near: nearSpeed.value,
      scene: sceneHeight.value,
      hero: heroHeight.value,
      ground: heroGround.value,
      x: heroX.value,
      farScale: farScale.value,
      nearScale: nearScale.value,
      floatBob: floatBobAmp.value,
      floatBobDur: +floatBobDur.value.toFixed(1),
      floatSway: floatSwayAmp.value,
      floatSwayDur: +floatSwayDur.value.toFixed(1),
      autoScale: autoScale.value
    })
  )

  // 调参页工具：复制参数 / 恢复默认（恢复不会改当前皮肤）
  // 2026-12-25：预览内嵌页里 navigator.clipboard 被权限策略拒绝（用户反馈「复制不了」），
  // 所以先试 Clipboard API，再退 textarea + execCommand，最后兜底选中输入框提示手动 Ctrl+C。
  const jsonInput = ref(null)
  const copyState = ref('')
  let copyTimer = null
  const flashCopy = text => {
    copyState.value = text
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => (copyState.value = ''), 1800)
  }
  const legacyCopy = text => {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    document.body.removeChild(ta)
    return ok
  }
  const copyParams = async () => {
    const text = paramsJson.value
    try {
      if (window.isSecureContext && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        flashCopy('已复制')
        return
      }
    } catch {
      /* 被拒就走下面的退路 */
    }
    if (legacyCopy(text)) {
      flashCopy('已复制')
      return
    }
    jsonInput.value?.focus?.()
    jsonInput.value?.select?.()
    flashCopy('已全选，按 Ctrl+C')
  }
  onBeforeUnmount(() => clearTimeout(copyTimer))
  // 恢复默认 = 当前皮肤回该皮肤的调定预设（不会改当前皮肤）
  const resetDefaults = () => {
    Object.assign(cur.value, SKIN_PRESETS[skin.value])
    paused.value = DEFAULTS.paused
    checker.value = DEFAULTS.checker
    farMirror.value = DEFAULTS.farMirror
    heroFlip.value = DEFAULTS.heroFlip
    autoScale.value = DEFAULTS.autoScale
  }

  // 调完刷页不丢：三皮肤参数各自回写本地
  const persist = () => {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          skin: skin.value,
          params: {
            walk: { ...params.walk },
            pig: { ...params.pig },
            float: { ...params.float }
          },
          paused: paused.value,
          checker: checker.value,
          farMirror: farMirror.value,
          heroFlip: heroFlip.value,
          autoScale: autoScale.value
        })
      )
    } catch {
      /* 隐私模式写不进去就算了，不影响调参 */
    }
  }
  watch([params, skin, paused, checker, farMirror, heroFlip, autoScale], persist, { deep: true })

  // 跟探索页一样按窗口宽切列数
  const winWidth = ref(window.innerWidth)
  const onResize = () => (winWidth.value = window.innerWidth)
  onMounted(() => window.addEventListener('resize', onResize))
  onBeforeUnmount(() => window.removeEventListener('resize', onResize))
  const controlCols = computed(() => (winWidth.value < 720 ? 1 : 2))
</script>

<style scoped>
  .test-wrap {
    display: flex;
    flex-direction: column;
    gap: 12px;
    /* 与探索页同宽：外层内容区最大 1200、内边距 16 → 卡片内容区最宽 1120（基准 1028 是旧的调参页宽） */
    max-width: 1200px;
    margin: 0 auto;
    /* 左右不留内边距：舞台宽度与探索页卡片内容区完全一致（同宽下画面逐像素对得上） */
    padding: 12px 0 24px;
  }
  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field .label {
    font-size: 13px;
    opacity: 0.85;
  }
  .toggles {
    justify-content: space-between;
  }
  .off-tag {
    margin-left: 6px;
    font-style: normal;
    font-size: 11px;
    color: #b98a3c;
  }
  .hint {
    font-size: 12px;
  }
  .tip {
    margin-top: 12px;
  }
  .json-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 12px;
  }
  .json-row .label {
    font-size: 13px;
    opacity: 0.85;
  }
  .json-line {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .json-box {
    flex: 1;
    min-width: 0;
  }
  .json-tip {
    font-size: 11px;
    opacity: 0.65;
  }
</style>
