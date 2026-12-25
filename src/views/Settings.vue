<template>
  <div class="settings-container">
    <n-card title="游戏设置">
      <template #header-extra>
        <n-space align="center" :size="8" :wrap="false">
          <span>游戏版本{{ version }}</span>
          <n-button size="tiny" secondary type="primary" @click="showChangelog = true">更新日志</n-button>
        </n-space>
      </template>
      <n-space vertical>
        <n-input-group>
          <n-input v-model:value="newName" placeholder="输入新的道号" clearable :maxlength="maxLength" show-count />
          <n-button type="primary" @click="handleChangeName" :disabled="!newName">修改道号</n-button>
        </n-input-group>
        <n-alert title="必看说明" type="warning">
          本游戏为开源项目，如果您在任何地方通过付费方式购买了本游戏，请及时退款并投诉举报。
          <br />
          基于 <a href="https://github.com/setube/vue-idle-xiuxian" target="_blank" rel="noopener">setube/vue-idle-xiuxian</a>（MIT）二次开发。
        </n-alert>
        <n-space>
          <n-button type="warning" @click="handleReincarnation">转世重修</n-button>
          <n-button @click="handleExportSave" type="info">导出存档</n-button>
          <n-upload :show-file-list="false" @change="handleImportSave">
            <n-button>导入存档</n-button>
          </n-upload>
          <n-button target="_blank" href="https://github.com/lcn225/duoziduofu-xianchao" tag="a" type="primary">
            源码
          </n-button>
          <n-button target="_blank" href="https://github.com/lcn225/duoziduofu-xianchao/issues" tag="a" type="default">
            反馈建议
          </n-button>
          <n-button type="error" @click="qq = true">官方群聊</n-button>
        </n-space>
        <n-text depth="3" style="font-size: 12px">
          浏览器无痕 / 隐私窗口关闭后会清空本地存档；需要保留请用「导出存档」备份，回到普通窗口再导入。
        </n-text>
      </n-space>
    </n-card>
    <n-modal preset="dialog" title="玩家交流群" v-model:show="qq">
      <n-card :bordered="false" size="huge" role="dialog" aria-modal="true">
        <n-space vertical>
          <n-input value="920930589" readonly type="text" />
        </n-space>
      </n-card>
    </n-modal>
    <!--
      更新日志（玩家版）：数据源 src/plugins/changelog.js，只放玩家可见内容；
      最新版本默认展开，旧版本点标题展开 / 收起。
    -->
    <n-modal
      v-model:show="showChangelog"
      preset="card"
      title="更新日志"
      :bordered="false"
      :style="{ maxWidth: '92vw', width: '640px' }"
      class="changelog-modal"
    >
      <div class="cl-list">
        <details v-for="(entry, idx) in changelog" :key="entry.version" class="cl-entry" :open="idx === 0">
          <summary class="cl-summary">
            <span class="cl-meta">
              <span class="cl-version">v{{ entry.version }}</span>
              <span class="cl-date">{{ entry.date }}</span>
              <span v-if="idx === 0" class="cl-badge">当前版本</span>
            </span>
            <span class="cl-title">{{ entry.title }}</span>
          </summary>
          <div v-for="section in entry.sections" :key="section.name" class="cl-section">
            <div class="cl-section-name">{{ section.name }}</div>
            <ul class="cl-items">
              <li v-for="(item, i) in section.items" :key="i">{{ item }}</li>
            </ul>
          </div>
        </details>
      </div>
    </n-modal>
  </div>
</template>

<script setup>
  import { usePlayerStore } from '../stores/player'
  import { ref } from 'vue'
  import { useDialog, useMessage } from 'naive-ui'
  import { saveAs } from 'file-saver'
  import { emitResourceShortage } from '../plugins/notice'
  import { PLAYER_CHANGELOG } from '../plugins/changelog'

  const clickCount = ref(0)
  const newName = ref('')
  const message = useMessage()
  const maxLength = 6 // 定义道号最大长度常量
  const playerStore = usePlayerStore()
  const dialog = useDialog()
  const version = __APP_VERSION__

  // 导出文件名里的道号：过滤 Windows / macOS 非法字符与空白
  const sanitizeFilenamePart = value =>
    String(value ?? '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()

  // 导出存档：文件名 = 道号 + 境界 + 版本 + 日期（2026-11-25 #1）
  const handleExportSave = async () => {
    try {
      const saveData = await playerStore.exportData()
      if (!saveData) {
        message.error('没有可导出的存档数据！')
        return
      }
      const date = new Date().toISOString().slice(0, 10)
      const who = sanitizeFilenamePart(playerStore.name) || '无名'
      const realm = sanitizeFilenamePart(playerStore.realm) || `Lv${playerStore.level}`
      // 导出加密后的存档数据
      saveAs(
        new Blob([saveData], { type: 'application/json;charset=utf-8' }),
        `多子多福-开创仙朝-${who}-${realm}-${version}-${date}.json`
      )
      message.success('存档导出成功！')
    } catch (error) {
      message.error('导出失败：' + error.message)
    }
  }

  // 导入存档
  const handleImportSave = data => {
    const reader = new FileReader()
    reader.onload = async e => {
      try {
        const encryptedData = e.target.result
        await playerStore.importData(encryptedData)
        message.success('存档导入成功！')
      } catch (error) {
        message.error('导入失败：' + error.message)
      }
    }
    reader.readAsText(data.file.file)
  }

  // 转世重修确认
  const handleReincarnation = () => {
    clickCount.value++
    if (clickCount.value >= 10) {
      dialog.warning({
        title: '提示',
        content: 'GM模式已开启！',
        positiveText: '确定',
        negativeText: '取消',
        onPositiveClick: () => {
          playerStore.isGMMode = true
          playerStore.saveData()
        }
      })
      return
    }
    dialog.warning({
      title: '转世重修确认',
      content: '确定要转世重修吗？这将清空所有数据重新开始！',
      positiveText: '确定',
      negativeText: '取消',
      onPositiveClick: async () => {
        // 二次确认
        dialog.warning({
          title: '最终确认',
          content: '这是最后的确认，转世后将无法恢复！确定继续吗？',
          positiveText: '确定转世',
          negativeText: '再想想',
          onPositiveClick: async () => {
            await playerStore.clearData()
            location.href = location.origin
          }
        })
      }
    })
  }

  const qq = ref(false)
  const showChangelog = ref(false)
  const changelog = PLAYER_CHANGELOG

  // 修改道号
  const handleChangeName = () => {
    if (!newName.value.trim()) {
      message.warning('道号不能为空！')
      return
    }
    if (newName.value.trim().length > maxLength) {
      message.warning(`道号长度不能超过${maxLength}个字符！`)
      return
    }
    // 计算修改道号所需大子（凡俗层；P17 单位：旧 100 灵石 = 1000 大子）
    const daZiCost = playerStore.nameChangeCount === 0 ? 0 : Math.pow(2, playerStore.nameChangeCount) * 1000
    // 第一次修改免费，之后需要消耗大子
    if (playerStore.nameChangeCount > 0) {
      if ((playerStore.currency?.secular || 0) < daZiCost) {
        const detail = `大子不足！修改道号需要${daZiCost}大子`
        message.error(detail)
        emitResourceShortage({ resource: 'secular', detail })
        return
      }
      playerStore.spendCurrency('secular', daZiCost)
    }
    playerStore.name = newName.value.trim()
    playerStore.nameChangeCount++
    playerStore.saveData()
    message.success(
      playerStore.nameChangeCount === 1 ? '道号修改成功！首次修改免费' : `道号修改成功！消耗${daZiCost}大子`
    )
    newName.value = ''
  }
</script>

<style scoped>
  .changelog-modal {
    background: var(--ui-surface);
  }

  .cl-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 62vh;
    overflow-y: auto;
  }

  .cl-entry {
    padding: 10px 12px;
    border: 1px solid var(--ui-line);
    border-radius: 6px;
    background: var(--ui-paper);
  }

  .cl-summary {
    display: flex;
    flex-direction: column;
    gap: 4px;
    cursor: pointer;
    list-style: none;
  }

  .cl-summary::-webkit-details-marker {
    display: none;
  }

  .cl-meta {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .cl-version {
    font-size: 14px;
    font-weight: 600;
    color: var(--ui-ink);
  }

  .cl-date {
    font-size: 12px;
    color: var(--ui-ink-sub);
  }

  .cl-badge {
    padding: 0 6px;
    font-size: 11px;
    color: var(--ui-gold);
    border: 1px solid var(--ui-line-strong);
    border-radius: 999px;
  }

  .cl-title {
    font-size: 13px;
    color: var(--ui-ink-sub);
  }

  .cl-section {
    margin-top: 8px;
  }

  .cl-section-name {
    margin-bottom: 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-gold);
  }

  .cl-items {
    margin: 0;
    padding-left: 18px;
    font-size: 13px;
    line-height: 1.75;
    color: var(--ui-ink);
  }
</style>
