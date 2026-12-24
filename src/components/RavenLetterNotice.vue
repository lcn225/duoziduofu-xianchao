<template>
  <!--
    「迅风鸦传书」—— 第 3 档居中弹窗。
    ⚠ **不暂停时钟**（不进 clock.js 的 PAUSE_ROUTES）；遮罩 / ESC 都可以关。
    ⚠ 队列留在组件里，不进存档；已发的鸦书另入落盘邮箱（`stores/modules/raven.js`）供鸦书清单回看。
    ⚠ `meta.silent` = 只进邮箱清单、不弹本窗（筑基及以上到货）。
  -->
  <n-modal
    :show="!!current"
    preset="card"
    :title="current?.title || '迅风鸦传书'"
    :closable="true"
    :mask-closable="true"
    :close-on-esc="true"
    :style="{ maxWidth: '92vw', width: '400px' }"
    class="raven-letter-notice"
    @update:show="onShowChange"
  >
    <div v-if="current" class="rl-body">
      <p class="rl-text">{{ current.message }}</p>
    </div>
    <template #footer>
      <n-space justify="end">
        <n-button @click="next">稍后</n-button>
        <n-button type="primary" @click="go">{{ current?.buttonText || '知道了' }}</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup>
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useUiStore } from '../stores/ui'
  import { onRavenLetter } from '../plugins/ravenPost.js'

  const queue = ref([])
  const current = computed(() => queue.value[0] || null)
  const router = useRouter()
  const route = useRoute()
  const uiStore = useUiStore()
  let off = null

  onMounted(() => {
    off = onRavenLetter((letter, meta) => {
      if (meta?.silent) return
      queue.value = [...queue.value, letter]
    })
  })

  onBeforeUnmount(() => {
    if (off) off()
  })

  const next = () => {
    queue.value = queue.value.slice(1)
  }

  const onShowChange = show => {
    if (!show) next()
  }

  const go = () => {
    const letter = current.value
    if (letter?.subTab) uiStore.setSubTab('faction', letter.subTab)
    next()
    if (route.path !== '/faction') router.push('/faction')
  }
</script>

<style scoped>
  .raven-letter-notice {
    background: var(--ui-surface);
  }

  .rl-text {
    margin: 0;
    font-size: 13px;
    line-height: 1.8;
    color: var(--ui-ink);
  }
</style>
