<template>
  <!--
    「迅风鸦 · 鸦报」—— 回看已送达的鸦书（第 3 档居中弹窗，不暂停时钟）。
    队列弹窗错过也没关系：飞鹰阁上新 / 老九到货 / 月度俸禄簿都留在这里可回看。
    归档留在 ravenPost 模块闭包，最多 10 封（含已读未读），不进存档。
  -->
  <n-modal
    :show="show"
    preset="card"
    title="迅风鸦 · 鸦报"
    :closable="true"
    :mask-closable="true"
    :close-on-esc="true"
    :style="{ maxWidth: '92vw', width: '460px' }"
    class="raven-archive-modal"
    @update:show="$emit('update:show', $event)"
  >
    <div v-if="!letters.length" class="ra-empty">
      尚无鸦书。建起迅风鸦巢舍后，飞鹰阁上新、老九到货与月俸簿都会由迅风鸦送来。
    </div>
    <template v-else>
      <div class="ra-summary">
        最近 {{ letters.length }} / 10 封 · 未读 {{ unreadCount }} 封 · 点信件可标为已读
      </div>
      <div class="ra-list">
        <div
          v-for="letter in letters"
          :key="letter.id"
          class="ra-item"
          :class="{ 'is-unread': !letter.read }"
          @click="markRead(letter)"
        >
          <div class="ra-head">
            <span class="ra-title">{{ letter.title }}</span>
            <span class="ra-state">{{ letter.read ? '已读' : '未读' }}</span>
            <span class="ra-time">{{ timeOf(letter.at) }}</span>
          </div>
          <p class="ra-text">{{ letter.message }}</p>
          <div class="ra-foot">
            <n-button text type="primary" size="small" @click.stop="go(letter)">
              {{ letter.buttonText || '查看' }} →
            </n-button>
          </div>
        </div>
      </div>
    </template>
  </n-modal>
</template>

<script setup>
  import { computed, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useUiStore } from '../stores/ui'
  import { markRavenRead, ravenArchive } from '../plugins/ravenPost.js'

  const props = defineProps({ show: { type: Boolean, default: false } })
  const emit = defineEmits(['update:show'])

  const router = useRouter()
  const route = useRoute()
  const uiStore = useUiStore()
  const letters = ref([])
  const unreadCount = computed(() => letters.value.filter(letter => !letter.read).length)

  watch(
    () => props.show,
    open => {
      if (!open) return
      letters.value = ravenArchive()
    },
    { immediate: true }
  )

  const markRead = letter => {
    if (!letter || letter.read) return
    markRavenRead(letter.id)
    letters.value = ravenArchive()
  }

  const timeOf = at => {
    const d = new Date(Number(at) || Date.now())
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }

  const go = letter => {
    markRead(letter)
    if (letter?.subTab) uiStore.setSubTab('faction', letter.subTab)
    emit('update:show', false)
    if (route.path !== '/faction') router.push('/faction')
  }
</script>

<style scoped>
  .raven-archive-modal {
    background: var(--ui-surface);
  }

  .ra-empty {
    font-size: 13px;
    line-height: 1.8;
    color: var(--ui-ink-sub);
  }

  .ra-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 55vh;
    overflow-y: auto;
  }

  .ra-summary {
    margin-bottom: 8px;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }

  .ra-item {
    padding: 10px 12px;
    border: 1px solid var(--ui-line);
    border-radius: 6px;
    background: var(--ui-paper);
    cursor: pointer;
  }

  .ra-item.is-unread {
    border-color: var(--ui-gold);
    background: var(--ui-surface);
  }

  .ra-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  .ra-state {
    margin-left: auto;
    font-size: 11px;
    color: var(--ui-ink-sub);
  }

  .ra-item.is-unread .ra-state {
    color: var(--ui-cinnabar);
    font-weight: 700;
  }

  .ra-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--ui-jade);
  }

  .ra-time {
    font-size: 11px;
    color: var(--ui-ink-sub);
  }

  .ra-text {
    margin: 6px 0 0;
    font-size: 12px;
    line-height: 1.7;
    color: var(--ui-ink);
  }

  .ra-foot {
    margin-top: 4px;
    text-align: right;
  }
</style>
