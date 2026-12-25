<template>
  <n-layout>
    <!-- 2026-11-19 零散 #7b：页标题取消（旧标题「修行」与导航项「功法·同参」还对不上）。 -->
    <n-layout-content>
      <!-- B5.5（2026-10-31）：外层 n-card + n-divider → page-stack + 分区框。
           只改结构与样式，内容一字未动。 -->
      <div class="page-stack">
      <n-alert type="info" show-icon>
        <template #icon>
          <n-icon><book-outline /></n-icon>
        </template>
        <b>修炼在「镇守」的练功环节自动进行（自动打坐、自动突破）；本页只做配置与数据查看。</b>
        <br />
        综合契合度 = 功法 × 同参（连乘；灵地自 2026-12-17 起恒 100%，已退化为进度标记），它决定门槛能否达标；
        速度由灵地基础产出驱动。普通小境界积满修为即可突破，门槛节点（练气三/六/九层、
        筑基一/四/七/十层、金丹一/四/七/九层）还需契合度达标，筑基起还要求灵地品阶。
        本命决定灵根，也决定同参该找什么标签，灵气共 7 类
        （金木水火土 + 兽 + 器）。
      </n-alert>

      <!-- 2026-12-24：导航「功法·同参」红点的页内指引（点名未安排的书 + 消除方法） -->
      <n-alert v-if="unassignedUniversalArts.length" type="warning" show-icon class="universal-guide">
        <b>导航「功法·同参」的红点来自{{ unassignedUniversalNames }}</b>：通用心法不参与「取最高」，
        只按阶数 × 等级另加全局契合（多本叠加封顶 +5%），现在还没安排去练。
        <br />
        消除方法：在下方「功法」列表把它设为<strong>主修</strong>或<strong>备选</strong>，红点即消
        （任意一本通用心法安排上就全消，不必两本都排）；
        之后在「镇守」练功中慢慢涨级（主修练满后熟练度才转给备选，卡门也不影响熟练度）。
        <template #action>
          <n-button
            v-if="pendingUniversalBackupTarget"
            size="small"
            type="primary"
            @click="onQuickUniversalBackup"
          >
            一键设为备选
          </n-button>
          <n-button v-else size="small" @click="router.push('/')">去镇守练功 →</n-button>
        </template>
      </n-alert>

      <section class="zone">
        <div class="zone-head">
          <span class="zone-title">当前境界</span>
        </div>
        <div class="zone-body">
          <div class="realm-line">
            <span class="realm-name">{{ playerStore.realmDisplayName }}</span>
            <n-progress
              type="line"
              :percentage="pctOf(playerStore.cultivation, playerStore.maxCultivation)"
              :height="10"
            />
            <span class="realm-num">{{ Math.round(playerStore.cultivation) }} / {{ Math.round(playerStore.maxCultivation) }}</span>
          </div>
          <div class="realm-line">
            <span class="realm-name">{{ playerStore.bodyRealm }}</span>
            <n-progress
              type="line"
              color="var(--ui-gold)"
              rail-color="var(--ui-track)"
              :percentage="pctOf(playerStore.bodyCultivation, playerStore.maxBodyCultivation)"
              :height="10"
            />
            <span class="realm-num">{{ Math.round(playerStore.bodyCultivation) }} / {{ Math.round(playerStore.maxBodyCultivation) }}</span>
          </div>
          <!-- #47 炼体引导（2026-12-22）：外功进度条旁直接说清入口与备料去向 -->
          <div class="body-guide">
            <span class="hint">
              炼体（外功）在「镇守」勾选<strong>炼体排进小循环</strong>后自动进行：吃灵材攒齐五系药力，
              五系都过线才吸一次、自动突破，不耗灵力；一轮 1 小时、体力 −15。{{ bathGuideText }}
            </span>
            <span class="body-guide-links">
              <n-button text size="tiny" type="primary" @click="router.push('/')">去镇守勾选炼体 →</n-button>
              <n-button text size="tiny" type="primary" @click="router.push('/estate')">去乡间建设 →</n-button>
            </span>
          </div>
          <!-- 丹论（2026-11-06）：结丹时立的那条「道」。老档金丹但没立过论的显示「未立论」 -->
          <div v-if="playerStore.danLun" class="realm-line danlun-line">
            <span class="realm-name">丹论</span>
            <span class="danlun-name" @click="showDanLun = true">{{ playerStore.danLun.name }}</span>
            <n-button text size="tiny" @click="showDanLun = true">观其论</n-button>
          </div>
          <div v-else-if="playerStore.level >= 21" class="realm-line danlun-line">
            <span class="realm-name">丹论</span>
            <span class="danlun-empty">未立论</span>
          </div>

      <n-alert v-if="blockedByGate" type="warning" show-icon>
        <template v-if="!playerStore.isLandTierSufficient">
          灵地品阶不足，无法冲击{{ nextRealmName }}：需
          <b>{{ landTierName(playerStore.nextLandRequirement) }}</b>
          灵地，当前在「{{ playerStore.currentSpiritLand?.name }}」（{{ landTierName(playerStore.currentSpiritLand?.tier) }}）。
          <br />
        </template>
        契合度不足，无法冲击{{ nextRealmName }}：需 {{ pct(playerStore.nextGateRequirement) }}，当前
        {{ pct(playerStore.overallHarmony) }}，还差 {{ pct(playerStore.nextGateGap) }}。
        <template v-if="gateHintDimension">
          提升空间最大的是
          <b>{{ gateHintDimension.name }}（这一维拉满，综合最多还能提升 {{ pct(gateHintDimension.potential) }}）</b>
          —— 试试改修更匹配的功法，或换个更接近本命的同参（灵地契合已恒为 100%）。
        </template>
        <!-- 2026-11-22 S1：门槛不认书名 —— 别让玩家以为「必须《双根御兽篇》」 -->
        <template v-if="gateHintDimension?.key === 'qiArt'">
          <br />
          <n-text depth="3" style="font-size: 12px">
            功法不指定某一本：任意兽/器系心法（如《双根御兽篇》）或通用心法都算，练到门槛即可。
          </n-text>
        </template>
        <!-- 2026-11-23：修为满格卡门时灵力停产，免得玩家以为「攒着等松门」 -->
        <template v-if="playerStore.cultivation >= playerStore.maxCultivation">
          <br />
          <n-text depth="3" style="font-size: 12px">
            修为已满，此时练功只涨功法熟练度、不再产灵力（脱困靠练心法抬契合度 / 换同参）。
          </n-text>
        </template>
      </n-alert>
        </div>
      </section>

      <section class="zone">
        <div class="zone-head">
          <span class="zone-title">契合度</span>
        </div>
        <div class="zone-body">
      <div class="harmony-row">
        <div class="harmony-cell harmony-radar-cell">
          <!-- gate 传 0：门槛看的是**连乘综合**，画「每维一条参考线」会暗示
               「每维都要单独过线」，是错的。达标与否由右侧数字表达。 -->
          <HarmonyRadar :dims="dims" :gate="0" />
        </div>
        <div class="harmony-cell harmony-desc-cell">
          <n-descriptions bordered :column="1">
            <n-descriptions-item label="综合契合度">
              <b>{{ pct(playerStore.overallHarmony) }}</b>
              <span class="hint">
                ＝ 功法 {{ pct(playerStore.harmony.qiArt) }} × 同参
                {{ pct(playerStore.harmony.fateItem) }} × 灵地
                {{ pct(playerStore.harmony.spiritLand) }}
                （门槛与修炼速度同源）
              </span>
            </n-descriptions-item>
            <n-descriptions-item label="功法契合来源">
              <template v-if="effectiveQiArt">
                <n-tag size="small" :bordered="false" type="success">生效</n-tag>
                {{ effectiveQiArt.name }} · {{ artGradeOf(effectiveQiArt).name }}
                {{ qiArtLevelOf(playerStore.practice.qiArts.known[effectiveQiArt.id], effectiveQiArt) }} /
                {{ artGradeOf(effectiveQiArt).maxLevel }} 层
                <span class="hint">· {{ nextQiArtLevelHint }}</span>
              </template>
              <template v-else><span class="hint">还没有练过任何心法</span></template>
              <span class="hint">已修心法取最高；通用心法另行叠加（封顶 +5%）</span>
            </n-descriptions-item>
            <n-descriptions-item label="本命灵根">
              <n-tag v-for="f in fateList" :key="f.id" size="small" :bordered="false" style="margin-right: 6px">
                {{ f.name }}（{{ elementName(f.element) }} · {{ tierName(f.tier) }}）
              </n-tag>
              <span class="hint">决定灵气属性，也决定同参的标签重合度</span>
            </n-descriptions-item>
            <n-descriptions-item label="下一门槛">
              <template v-if="playerStore.nextGateRequirement > 0">
                {{ pct(playerStore.nextGateRequirement) }}
                <n-tag :type="blockedByGate ? 'error' : 'success'" size="small" :bordered="false">
                  {{ blockedByGate ? '未达标' : '已达标' }}
                </n-tag>
                <n-tag
                  v-if="playerStore.nextLandRequirement"
                  :type="playerStore.isLandTierSufficient ? 'success' : 'error'"
                  size="small"
                  :bordered="false"
                  style="margin-left: 6px"
                >
                  需 {{ landTierName(playerStore.nextLandRequirement) }}
                </n-tag>
              </template>
              <template v-else>
                <span class="hint">普通小境界，无需契合度</span>
              </template>
            </n-descriptions-item>
            <n-descriptions-item label="炼体加成">
              <span class="hint">生命 +{{ Math.round(playerStore.bodyBonus.health) }} · 防御 +{{ Math.round(playerStore.bodyBonus.defense) }}</span>
            </n-descriptions-item>
          </n-descriptions>
        </div>
      </div>
        </div>
      </section>

      <section class="zone">
        <div class="zone-head">
          <span class="zone-title">修行配置</span>
        </div>
        <div class="zone-body">
      <!-- 当前主修进度（2026-11-13 设计定稿备忘录 §二.2，2026-11-30 落地）：
           顶部常驻，显示「当前主修那本」的层内熟练度 done / cost 游戏小时；
           满级金色「已圆满」。主修 = 哪本在涨层数，与「生效心法取最高」是两回事。 -->
      <div v-if="activeArtProgress" class="art-progress">
        <span class="realm-name">当前主修</span>
        <span class="art-progress-book">
          {{ activeArtProgress.art.name }}
          <span class="hint">· {{ artGradeOf(activeArtProgress.art).name }}</span>
        </span>
        <n-progress
          type="line"
          :color="activeArtProgress.maxed ? 'var(--ui-gold)' : 'var(--ui-jade)'"
          rail-color="var(--ui-track)"
          :percentage="activeArtProgress.percent"
          :height="10"
        />
        <span class="realm-num" :class="{ 'art-maxed': activeArtProgress.maxed }">
          <template v-if="activeArtProgress.maxed">已圆满</template>
          <template v-else>
            Lv.{{ activeArtProgress.level }} · {{ activeArtProgress.doneText }} /
            {{ activeArtProgress.costText }} 游戏小时
          </template>
        </span>
        <!-- 2026-12-01 #20 ④：备选功法 + 自动接替说明 -->
        <span v-if="backupQiArt" class="hint art-progress-backup">
          备选《{{ backupQiArt.name }}》· 主修圆满后自动接替
        </span>
      </div>
      <n-tabs type="line">
        <n-tab-pane name="qiArt" tab="功法">
          <template v-for="group in qiArtGroups" :key="group.category">
            <div class="art-group-head">
              <span>{{ group.category }}</span>
              <!-- 2026-12-01 #20 ③：心法子筛选。[主修] = 参与「取最高」的非通用心法 -->
              <n-radio-group
                v-if="group.category === '心法'"
                v-model:value="qiArtFilter"
                size="small"
                class="art-filter"
              >
                <n-radio-button v-for="opt in QI_ART_FILTERS" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </n-radio-button>
              </n-radio-group>
            </div>
            <n-empty v-if="!group.items.length" size="small" :description="artFilterEmptyText" />
            <SwitchList
              v-else
              :items="group.items"
              :active-key="playerStore.practice.qiArts.active"
              :item-class="qiArtItemClassOf"
              @switch="onSwitchQiArt"
            >
              <template #meta="{ item }">
                <div class="meta-line">
                  <!-- 通用心法打亮色 [通用]（不参与取最高，只加全局契合） -->
                  <n-tag v-if="isUniversalArt(item)" size="small" :bordered="false" class="tag-universal">
                    通用
                  </n-tag>
                  <n-tag v-else size="small" :bordered="false">{{ elementListText(item.elements) }}灵气</n-tag>
                  <n-tag size="small" :bordered="false">{{ artGradeOf(item).name }}</n-tag>
                  <n-tag v-if="item.id === playerStore.effectiveQiArtId" size="small" type="success" :bordered="false">
                    生效
                  </n-tag>
                  <span class="hint" title="升级曲线 100 × 1.5^(层−1) 游戏小时；每级 +0.25% 加成进契合度">
                    {{ item.level }} / {{ artGradeOf(item).maxLevel }} 层
                  </span>
                  <n-tag
                    v-if="item.id === playerStore.practice.qiArts.backup"
                    size="small"
                    type="warning"
                    :bordered="false"
                  >
                    备选
                  </n-tag>
                  <!-- 2026-12-01 #20 ④：任意已习得功法都能设备选（主修除外）。@click.stop 防止触发切主修 -->
                  <n-button
                    v-if="item.id !== playerStore.practice.qiArts.active"
                    text
                    size="tiny"
                    class="backup-btn"
                    @click.stop="onToggleQiArtBackup(item)"
                  >
                    {{ item.id === playerStore.practice.qiArts.backup ? '取消备选' : '设为备选' }}
                  </n-button>
                </div>
                <div class="meta-line">
                  <!-- #45：通用心法（黄庭经 / 通明经）说明「如何生效」——它不参与取最高，按阶×等级加全局契合 -->
                  <span v-if="isUniversalArt(item)">通用心法 · 按阶数 × 等级加全局契合，多本叠加封顶 +5%</span>
                  <span v-else-if="item.category === '心法'">此本契合 {{ pct(item.preview) }}</span>
                  <span v-else>{{ item.effectText }}</span>
                  <span class="hint">{{ item.feature }}</span>
                </div>
              </template>
            </SwitchList>
          </template>
          <n-empty v-if="!qiArtItems.length" description="尚未习得任何功法" />
          <n-alert type="default" style="margin-top: 12px">
            心法<strong>取最高</strong>：已练过（或正在主修）的心法里，契合度最高的那本生效，
            <strong>不叠加</strong>；通用心法不参与取最高，另按 <strong>每阶 1%</strong> 折等级加全局契合（总额封顶 +5%）。
            主修只决定<strong>哪本在涨层数</strong>（每层成本 100 × 1.5^(层−1) 游戏小时，每级 +0.25% 进契合度），
            不再直接决定契合度高低。<strong>练过的不会掉</strong>，换书只是让它开始涨。
            主修<strong>练满</strong>后，多余熟练度自动转给<strong>备选</strong>（上限 1 本）；都满了就丢弃、不补偿。
            法术 / 身法 / 炼体 / 器诀<strong>不进契合度</strong>，每本按等级各自给
            攻击 / 速度 / 气血与防御 / 装备百分比，叠加后走软上限。
          </n-alert>
        </n-tab-pane>

        <n-tab-pane name="fateItem" tab="同参">
          <SwitchList :items="fateItemItems" :active-key="playerStore.practice.fateItems.active" @switch="onSwitchFateItem">
            <template #meta="{ item }">
              <div class="meta-line">
                <n-tag size="small" :bordered="false">{{ tierName(item.tier) }}</n-tag>
                <span class="hint">{{ item.kind }} · 灵气 {{ elementName(item.element) }}（只影响能否使用）</span>
              </div>
              <div class="meta-line">
                <span>契合 {{ pct(item.preview) }}</span>
                <span class="hint">{{ item.description }}</span>
              </div>
            </template>
          </SwitchList>
          <n-alert type="default" style="margin-top: 12px">
            同参<strong>不能升级，只能更换</strong>，切换无代价。列表 = <strong>已拥有的物品</strong>
            （背包 / 已装备 / 出战中的灵宠）+ 开局五件，灵器 / 灵兽 / 灵植 / 灵材都能当同参。
            契合度 = <strong>标签重合度</strong>
            （交集权重 ÷ 本命总权重：顶层 1.0 / 中层 0.4 / 底层 0.25）。
            撞不上本命的核心意象就是 <strong>0</strong>，没有保底。
          </n-alert>
        </n-tab-pane>

        <n-tab-pane name="spiritLand" tab="灵地">
          <SwitchList
            :items="spiritLandItems"
            :active-key="playerStore.practice.spiritLand.current"
            :disabled-keys="lockedLandIds"
            @switch="onSwitchSpiritLand"
          >
            <template #meta="{ item }">
              <div class="meta-line">
                <n-tag size="small" :bordered="false">{{ landTierName(item.tier) }}</n-tag>
                <span class="hint">{{ landElementText(item.elements) }} · 基础产出 {{ landNominalOutput(item) }}</span>
              </div>
              <div class="meta-line">
                <span class="hint">契合恒定 100% · {{ item.description }}</span>
              </div>
            </template>
          </SwitchList>
        </n-tab-pane>
      </n-tabs>
        </div>
      </section>

      <section v-if="hasNonArtEffects" class="zone">
        <div class="zone-head">
          <span class="zone-title">非心法加成</span>
        </div>
        <div class="zone-body">
          <n-space vertical :size="6">
            <n-space :size="8">
              <n-tag v-for="row in nonArtRows" :key="row.key" size="small" :bordered="false">
                {{ row.label }} +{{ pct(row.value) }}
              </n-tag>
            </n-space>
            <span v-if="anyDecaying" class="hint">
              已有通道进入<strong>收益递减</strong>区：再往上叠仍会涨，但每一点越来越少。
            </span>
            <span class="hint">
              法术 → 攻击、身法 → 速度、炼体 → 气血 + 防御、器诀 → 对应器型的装备百分比。
              <strong>每本都叠加</strong>，同一条通道加总后统一走软上限；只给桂冈，
              <strong>不进契合度、不进门槛</strong>，子嗣也吃不到。
            </span>
          </n-space>
        </div>
      </section>

      <!-- 词条 v2 · M3：桂冈词条面板入口（抢夺来的二级按通道生效；单开弹窗，条目会攒到几百条） -->
      <section class="zone">
        <div class="zone-head">
          <span class="zone-title">桂冈词条</span>
          <n-button size="small" type="primary" secondary @click="showGangTraits = true">
            打开词条面板（{{ robbedCount }} 条）
          </n-button>
        </div>
        <div class="zone-body">
          <span class="hint">
            从在世子嗣身上夺取的二级词条在此生效（按桂冈当前大境界走各通道软上限，与子嗣侧互不挤占）；
            每个子嗣限夺一条，入口在子嗣详情卡的词条列表里。
          </span>
        </div>
      </section>

      <section v-if="legacyTraits.length" class="zone">
        <div class="zone-head">
          <span class="zone-title">传承词条</span>
        </div>
        <div class="zone-body">
          <n-space vertical :size="4">
            <n-space :size="6">
              <n-tag
                v-for="(t, i) in legacyTraits"
                :key="`${t.id}-${i}`"
                size="small"
                :bordered="false"
                type="warning"
              >
                {{ legacyTraitLabel(t) }} · 得自 {{ t.fromChildName }}
              </n-tag>
            </n-space>
            <span class="hint">
              旧制传承：子嗣陨落 / 寿终时曾把自身词条交给桂冈（可叠加，与子嗣加成共用同一条软上限）；
              词条新制已改为从在世子嗣身上夺取，此处不再新增，仅保留既往获得的词条。
            </span>
          </n-space>
        </div>
      </section>

      <section class="zone">
        <div class="zone-head">
          <span class="zone-title">修炼详情</span>
        </div>
        <div class="zone-body">
      <n-descriptions bordered>
        <n-descriptions-item label="灵力获取速率">
          {{ Math.round(playerStore.spiritPerGameHour) }} / 游戏小时
          <span class="hint">（只在「镇守」的练功环节产出）</span>
        </n-descriptions-item>
        <n-descriptions-item label="灵地基础产出">
          {{ Math.round(playerStore.spiritLandOutput) }}
          <span class="hint">（由灵地品阶决定，等级不进契合度）</span>
        </n-descriptions-item>
        <n-descriptions-item label="契合度项">
          {{ Math.round(playerStore.fitFactor) }} ×
          <span class="hint">（0% 契合 0.98×，100% 契合 1.30× —— 契合度是门票，不是收益引擎）</span>
        </n-descriptions-item>
        <n-descriptions-item label="本命数量系数">
          {{ Math.round(playerStore.fateSpeedCoef) }} ×
          <span class="hint">（本命越多修炼越慢，纯惩罚）</span>
        </n-descriptions-item>
        <n-descriptions-item label="内功修为上限">{{ Math.round(playerStore.maxCultivation) }}</n-descriptions-item>
        <n-descriptions-item label="外功修为上限">{{ Math.round(playerStore.maxBodyCultivation) }}</n-descriptions-item>
      </n-descriptions>

      <log-panel ref="logRef" title="配置日志" />
        </div>
      </section>

      <section class="zone">
        <div class="zone-head">
          <span class="zone-title">散功重修</span>
        </div>
        <div class="zone-body">
          <n-popconfirm @positive-click="onScatter">
            <template #trigger>
              <n-button type="error" block :disabled="playerStore.level <= 3">
                散功重修{{ playerStore.practice.scatterCount ? `（已重修 ${playerStore.practice.scatterCount} 次）` : '' }}
              </n-button>
            </template>
            将清空灵力与内功修为、境界回到练气一层，契合度保留 50%，<br />
            换取永久加成：重修后修炼速度 ×{{ playerStore.rebirthCultivationMultiplier }}、灵力获取
            +{{ Math.round((playerStore.rebirthSpiritMultiplier - 1) * 100) }}%。<br />
            <b>外功等级与炼体加成都不会倒退</b>（加成按外功自己的境界算）。确定要散功重修吗？
          </n-popconfirm>
        </div>
      </section>
      </div>
    </n-layout-content>

    <!-- 丹论全文（2026-11-06）：修炼页只显示论名，点开看论辞与释义 -->
    <n-modal
      v-model:show="showDanLun"
      preset="card"
      title="丹论"
      :style="{ maxWidth: '92vw', width: '420px' }"
    >
      <div v-if="playerStore.danLun" class="danlun-detail">
        <div class="danlun-detail-name">{{ playerStore.danLun.name }}</div>
        <div class="danlun-detail-verse">论曰：{{ playerStore.danLun.verse }}</div>
        <p v-for="(line, index) in playerStore.danLun.lines" :key="index">{{ line }}</p>
        <div class="danlun-detail-source">· {{ playerStore.danLun.source }}</div>
      </div>
    </n-modal>

    <!-- 通用心法说明（2026-12-24）：拿到通用心法后首次进本页弹一次，可关、不暂停时钟 -->
    <n-modal
      :show="universalIntroOpen"
      preset="card"
      title="通用心法说明"
      :closable="true"
      :mask-closable="true"
      :close-on-esc="true"
      :style="{ maxWidth: '92vw', width: '460px' }"
      @update:show="universalIntroOpen = $event"
    >
      <div class="universal-intro">
        <p>
          你已获得{{ universalKnownNames }}，{{
            universalArts.length > 1 ? '它们都是通用心法。' : '这是一门通用心法。'
          }}
        </p>
        <p>
          通用心法不参与「取最高」，而是按<strong>阶数 × 等级</strong>另加全局契合
          （多本叠加封顶 +5%）。
        </p>
        <div class="universal-example">
          <b>举例（按 1 层计）：</b>已修心法（含主修）只取契合最高的那本，不叠加——
          如《吕氏练气次第论》38%、《桂氏气血经练气篇》21%，功法契合取 38%，不是 59%；
          把《黄庭经》练满，另加 +1% 全局契合，功法契合 = 38% + 1% = <b>39%</b>；
          若《通明经》也练满，再 +3% = <b>42%</b>（通用叠加封顶 +5%）。
        </div>
        <p>通用心法修行速度较慢，可以设为备选。在主修功法修满时自动切换修炼。</p>
      </div>
      <template #footer>
        <n-space justify="end">
          <n-button @click="universalIntroOpen = false">知道了</n-button>
          <n-button
            v-if="pendingUniversalBackupTarget"
            type="primary"
            @click="onQuickUniversalBackup(); universalIntroOpen = false"
          >
            设为备选并关闭
          </n-button>
        </n-space>
      </template>
    </n-modal>

    <!-- 词条 v2 · M3：桂冈词条面板（抢夺来的二级列表 + 通道汇总） -->
    <GangTraitsPanel v-model:show="showGangTraits" />
  </n-layout>
</template>

<script setup>
  import { usePlayerStore } from '../stores/player'
  import { ref, computed, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { NIcon } from 'naive-ui'
  import { BookOutline } from '@vicons/ionicons5'
  import LogPanel from '../components/LogPanel.vue'
  import HarmonyRadar from '../components/HarmonyRadar.vue'
  import SwitchList from '../components/SwitchList.vue'
  import GangTraitsPanel from '../components/GangTraitsPanel.vue'
  import {
    QI_ARTS,
    QI_ART_MAP,
    SPIRIT_LANDS,
    ART_CATEGORIES,
    ART_QUALITY_NAMES,
    artGradeOf,
    landNominalOutput,
    fateItemViewOf
  } from '../plugins/cultivationData'
  import {
    previewQiArtHarmony,
    previewFateItemHarmony,
    previewSpiritLandHarmony,
    qiArtLevelOf,
    qiArtCumulativeHoursOf,
    qiArtLevelCostOf,
    playerFates,
    isUniversalArt
  } from '../plugins/harmony'
  import { artEffectTextOf, artEffectDecayingOf } from '../plugins/artEffects'
  import { landTierName, tierName } from '../plugins/tiers'
  import { ART_KINDS } from '../plugins/innerCourtData'
  import { elementName } from '../plugins/wuxing'
  import { getRealmName } from '../plugins/realm'
  import { secondsPerGameHourOf } from '../plugins/gameClock'
  import { formatRealCountdown } from '../plugins/dayDate'
  import { HINT_UNIVERSAL_ART } from '../plugins/uiHints'

  const playerStore = usePlayerStore()
  const router = useRouter()
  const logRef = ref(null)
  /** 丹论全文弹窗（2026-11-06） */
  const showDanLun = ref(false)
  /** 桂冈词条面板（词条 v2 · M3，2026-12-23） */
  const showGangTraits = ref(false)
  const robbedCount = computed(() => (playerStore.practice?.robbedTraits || []).length)

  /** #47 炼体引导：按药浴池进度说明当前从哪吃料（纯展示，不参与判定） */
  const bathGuideText = computed(() => {
    const pool = playerStore.bathPoolView
    if (pool?.built) return `药浴池已建（Lv.${pool.level}），可在「乡间建设」一键投料，池子全天候转换。`
    if (playerStore.estateView?.bathhouseUnlocked) {
      return '乡侯府已达 Lv.2，可在「乡间建设」建造药浴池，之后由池子全天候转换灵材。'
    }
    return '乡侯府 Lv.2 解锁药浴池之前，先由浴桶直接消耗背包里的灵材。'
  })

  const pct = v => `${((Number(v) || 0) * 100).toFixed(1)}%`
  const pctOf = (a, b) => Number((((Number(a) || 0) / (Number(b) || 1)) * 100).toFixed(2))

  /** 灵气属性集合 → 展示文案：['兽'] → 兽；['beast','vessel'] → 兽·器 */
  const elementListText = elements => (elements || []).map(elementName).join('·')

  /** 灵地属性权重表 → 兽 60% · 器 40% */
  const landElementText = elements =>
    Object.entries(elements || {})
      .map(([el, w]) => `${elementName(el)} ${Math.round(w * 100)}%`)
      .join(' · ')

  /** 玩家本命的灵气属性（本命决定灵根） */
  const fateList = computed(() => playerFates(playerStore.practice))

  /** 传承词条（子嗣陨落 / 寿终返还的词条，§15.5.4） */
  const legacyTraits = computed(() => playerStore.practice?.legacyTraits || [])

  /** 传承词条的一句话（P60：按通道分流，闲趣标「无效果」） */
  const legacyTraitLabel = t => {
    const pct = value => `${Math.round((Number(value) || 0) * 100)}%`
    if (!t?.type || t.type === 'cultivation') return `${t?.name || '词条'}（修行 ${pct(t?.effect)}）`
    if (t.type === 'combat') return `${t?.name || '词条'}（战力 ${pct(t.effect)}）`
    if (t.type === 'art') return `${t?.name || '词条'}（${ART_KINDS[t.artKind] || '功法'}熟练 ${pct(t.effect)}）`
    if (t.type === 'specialty') {
      return `${t?.name || '词条'}（${t.specialty?.key || ''}装备 ×${Math.round(1 + (Number(t.effect) || 0))}）`
    }
    return `${t?.name || '词条'}（无效果）`
  }

  /** 门槛不达标时，把「还差多少」和「哪一维最值得练」说清楚 */
  const gateHintDimension = computed(() => playerStore.bestImprovement)

  // 阈值只针对内功；外功没有契合度门槛，但本页不再提供修炼/突破按钮
  const blockedByGate = computed(() => playerStore.isBreakthroughBlocked)
  const nextRealmName = computed(() => getRealmName(playerStore.level + 1).name)

  /** 当前生效的心法（已修心法里取最高那本）；池空时为 null */
  const effectiveQiArt = computed(
    () => QI_ARTS.find(art => art.id === playerStore.effectiveQiArtId) || null
  )

  /**
   * 备选功法（2026-12-01 #20 ④）：主修练满后溢出的熟练度自动转给它并接替主修。
   * 不限制品类（法术 / 身法 / 器诀 / 炼体的等级直接给战斗属性）。
   */
  const backupQiArt = computed(() => {
    const id = playerStore.practice.qiArts.backup
    return id ? QI_ART_MAP[id] || null : null
  })

  /**
   * 升级曲线 1.5 递增：告诉玩家「下一层还需多久」，否则只看到层数长期不动（B15-a）。
   *
   * 2026-12-02：单位从「游戏小时」改成**现实时长**。功法熟练度只在「练功」切片涨，
   * 所以这里显示的是「剩余练功时长的现实换算」，不是墙钟：
   *   练气 1 现实秒 = 0.25 游戏小时（1 游戏小时 = 4 秒）
   *   筑基 24× → 1 游戏小时 = 1/6 秒；金丹 168× → 1/42 秒。
   * 换算真源 = `secondsPerGameHourOf(tier)`（`realmTier` 由 store 实时给）。
   */
  const nextQiArtLevelHint = computed(() => {
    const art = effectiveQiArt.value
    if (!art) return ''
    const entry = playerStore.practice.qiArts.known[art.id]
    const level = qiArtLevelOf(entry, art)
    if (level >= artGradeOf(art).maxLevel) return '已满级'
    const hours = (Number(entry?.practiceSeconds) || 0) / 3600
    const cost = qiArtLevelCostOf(level)
    const done = hours - qiArtCumulativeHoursOf(level)
    const left = Math.min(Math.max(cost - done, 0), cost)
    const gameHoursPerRealSecond = secondsPerGameHourOf(playerStore.realmTier || 'qi')
    const realSeconds = Math.ceil(left / Math.max(gameHoursPerRealSecond, 1e-9))
    return `下一层还需练功 ${formatRealCountdown(realSeconds)}（现实）`
  })

  /**
   * 当前主修进度条（2026-11-13 设计定稿备忘录 §二.2，2026-11-30 落地）：
   * 顶部常驻，显示「当前主修那本」的**层内熟练度** done / cost 游戏小时。
   * 主修 = `qiArts.active`（决定哪本在涨层数），与「生效心法取最高」是两个概念。
   * 满级显示金色「已圆满」（比例锁 100%）。
   */
  const activeArtProgress = computed(() => {
    const id = playerStore.practice.qiArts.active
    if (!id) return null
    const art = QI_ARTS.find(a => a.id === id)
    if (!art) return null
    const entry = playerStore.practice.qiArts.known[id]
    const level = qiArtLevelOf(entry, art)
    const maxLevel = artGradeOf(art).maxLevel
    const maxed = level >= maxLevel
    const hours = (Number(entry?.practiceSeconds) || 0) / 3600
    const cost = qiArtLevelCostOf(level)
    const done = Math.min(Math.max(hours - qiArtCumulativeHoursOf(level), 0), cost)
    const ratio = maxed ? 1 : cost > 0 ? done / cost : 0
    return {
      art,
      level,
      maxLevel,
      maxed,
      percent: Math.round(ratio * 100),
      doneText: Math.floor(done),
      costText: Math.round(cost)
    }
  })

  // ---------- 契合度雷达图（三维）----------
  const dims = computed(() => [
    { key: 'fateItem', name: '同参', value: playerStore.harmony.fateItem },
    { key: 'spiritLand', name: '灵地', value: playerStore.harmony.spiritLand },
    { key: 'qiArt', name: '功法', value: playerStore.harmony.qiArt }
  ])

  // ---------- 修行配置列表（带「切过去会是多少」的预览） ----------
  /**
   * 功法排序（零散 #1，2026-11-16 拍板；2026-12-01 #20 ③ 补通用心法）：
   *   **在用置顶 → 未满级通用心法 → 品阶降序 → 等级降序 → 满级通用心法沉底**。
   * 通用心法不参与「取最高」、只加全局契合，不练满等于白放着，所以单独给一层权重。
   * 同档同时只按来源顺序兜底（`Array.prototype.sort` 稳定）。
   * 品阶 = 十六档（阶 × 品质），品质序取下品→极品。
   */
  const ART_QUALITY_ORDER = Object.keys(ART_QUALITY_NAMES)
  const artGradeRankOf = art => {
    const grade = artGradeOf(art)
    return grade.tier * 10 + ART_QUALITY_ORDER.indexOf(grade.quality)
  }
  /** 心法组内的特殊层：0 = 未满级通用（置顶）/ 1 = 普通 / 2 = 满级通用（沉底） */
  const artUniversalRankOf = item => {
    if (!isUniversalArt(item)) return 1
    return item.maxed ? 2 : 0
  }
  const compareQiArtOf = (a, b) => {
    const activeId = playerStore.practice.qiArts.active
    const aActive = a.id === activeId ? 1 : 0
    const bActive = b.id === activeId ? 1 : 0
    if (aActive !== bActive) return bActive - aActive
    const universalDiff = artUniversalRankOf(a) - artUniversalRankOf(b)
    if (universalDiff) return universalDiff
    const rankDiff = artGradeRankOf(b) - artGradeRankOf(a)
    if (rankDiff) return rankDiff
    return b.level - a.level
  }

  // 功法只列**已习得**的 —— 没学过的不展示。
  const qiArtItems = computed(() =>
    QI_ARTS.filter(art => playerStore.practice.qiArts.known[art.id]).map(art => {
      const entry = playerStore.practice.qiArts.known[art.id]
      const level = qiArtLevelOf(entry, art)
      return {
        ...art,
        level,
        maxed: level >= artGradeOf(art).maxLevel,
        preview: previewQiArtHarmony(playerStore.practice, art.id),
        // 非心法显示「当前等级给多少」（P56-c）；心法这里空着，上面那行走契合度
        effectText: artEffectTextOf(art, entry)
      }
    }).sort(compareQiArtOf)
  )

  // 2026-12-01 #20 ③：心法子筛选。[主修] = 参与「取最高」的非通用心法（拍板口径）
  const QI_ART_FILTERS = [
    { value: 'all', label: '全部' },
    { value: 'main', label: '主修' },
    { value: 'universal', label: '通用' }
  ]
  const qiArtFilter = ref('all')
  const matchesQiArtFilterOf = item => {
    if (item.category !== '心法' || qiArtFilter.value === 'all') return true
    return qiArtFilter.value === 'universal' ? isUniversalArt(item) : !isUniversalArt(item)
  }
  const artFilterEmptyText = computed(() =>
    qiArtFilter.value === 'universal' ? '尚未习得通用心法（黄庭经 / 通明经）' : '没有符合条件的心法'
  )
  /** 满级通用心法变暗（排序已沉底，这里再给一层视觉提示） */
  const qiArtItemClassOf = item =>
    item.category === '心法' && isUniversalArt(item) && item.maxed ? 'is-maxed-universal' : null

  // ---------- 通用心法红点指引（2026-12-24）----------
  // 红点判据在 practice.hasUnassignedUniversalQiArt：主修/备选里已有任意一本通用心法则全消；
  // 否则只要有已习得未满级的通用心法就亮。这里与判据同源，并做页内解释与一次性引导弹窗。
  const universalArts = computed(() =>
    QI_ARTS.filter(art => isUniversalArt(art) && playerStore.practice.qiArts.known[art.id]).map(art => {
      const maxLevel = artGradeOf(art).maxLevel
      const level = qiArtLevelOf(playerStore.practice.qiArts.known[art.id], art)
      return { art, level, maxLevel, maxed: level >= maxLevel }
    })
  )
  /** 与红点同源：仅当主修/备选里还没有任何一本通用心法时，列出未满级的通用心法 */
  const unassignedUniversalArts = computed(() => {
    const { active, backup } = playerStore.practice.qiArts
    const arrangedUniversal = universalArts.value.some(({ art }) => art.id === active || art.id === backup)
    if (arrangedUniversal) return []
    return universalArts.value.filter(({ maxed }) => !maxed)
  })
  const bookNamesOf = rows => rows.map(({ art }) => `《${art.name}》`).join('、')
  const unassignedUniversalNames = computed(() => bookNamesOf(unassignedUniversalArts.value))
  const universalKnownNames = computed(() => bookNamesOf(universalArts.value))
  /** 一键设备选的目标：第一本还没安排去练的通用心法 */
  const pendingUniversalBackupTarget = computed(() => unassignedUniversalArts.value[0]?.art || null)
  const onQuickUniversalBackup = () => {
    const art = pendingUniversalBackupTarget.value
    if (!art) return
    const r = playerStore.setQiArtBackup(art.id)
    showMessage(r.success ? 'success' : 'error', r.message)
  }
  /**
   * 首次已习得通用心法后进入本页弹一次（可关、不暂停时钟）：
   * 等 `sessionHydrated` 避免读档前默认 state 误判；已看标记走 `ui.hintsSeen`。
   */
  const universalIntroOpen = ref(false)
  watch(
    () => [playerStore.sessionHydrated, universalArts.value.length, playerStore.hasSeenHint(HINT_UNIVERSAL_ART)],
    ([hydrated, count, seen]) => {
      if (!hydrated || !count || seen || universalIntroOpen.value) return
      playerStore.markHintSeen(HINT_UNIVERSAL_ART)
      universalIntroOpen.value = true
    },
    { immediate: true }
  )

  // ---------- 非心法加成（P56-c）----------
  /** 四属性实际加成（已套软上限） */
  const nonArtEffects = computed(() => playerStore.nonArtEffects)
  /** 未套软上限的原始值 —— 只用来判断「是否已进收益递减区」 */
  const nonArtRaw = computed(() => playerStore.nonArtRawEffects)
  const NON_ART_STAT_LABELS = { attack: '攻击', speed: '速度', health: '气血', defense: '防御' }
  const nonArtRows = computed(() =>
    Object.keys(NON_ART_STAT_LABELS).map(key => ({
      key,
      label: NON_ART_STAT_LABELS[key],
      value: nonArtEffects.value[key] || 0,
      raw: nonArtRaw.value[key] || 0,
      decaying: artEffectDecayingOf(nonArtRaw.value[key] || 0, key)
    }))
  )
  /** 只有真的练过非心法才显示这一块 */
  const hasNonArtEffects = computed(() => nonArtRows.value.some(row => row.raw > 0))
  /** 有没有哪一维已经进了收益递减区（《功法系统》§4.4：只提示、不显示精确上限） */
  const anyDecaying = computed(() => nonArtRows.value.some(row => row.decaying))

  /**
   * 功法按**五大类**分组（《功法系统》§2.2：心法 / 法术 / 器诀 / 身法 / 炼体）。
   * 空组不渲染 —— 已学的往往只有两三本，五个空标题只会碍眼。
   * ⚠ 例外（2026-12-01 #20 ③）：心法组即使被筛空也要保留，
   *   否则 `[全部][主修][通用]` 控件会跟着空组一起消失、切不回来。
   */
  const qiArtGroups = computed(() => {
    const groups = ART_CATEGORIES.map(category => {
      const all = qiArtItems.value.filter(item => item.category === category)
      return {
        category,
        items: all.filter(matchesQiArtFilterOf),
        hasAny: all.length > 0
      }
    })
    return groups.filter(group => group.items.length || (group.category === '心法' && group.hasAny))
  })

  /**
   * 可选同参 = 已拥有的物品 + 开局五件 + 当前在用的那件（2026-10-22）。
   *
   * 以前这里只列 FATE_ITEMS 五件；宝匣/探索拿到的灵器灵兽灵植灵材全都
   * 进不了列表。现在按《模块一》§9.1「同一件物品可装备、可出战、可当同参」
   * 放开到所有已拥有物品，契合度按三层标签现算（B7，2026-10-28）。
   */
  const fateItemItems = computed(() => {
    const ids = new Set(playerStore.ownedFateItemIds || [])
    for (const id of Object.keys(playerStore.practice.fateItems.known || {})) ids.add(id)
    const active = playerStore.practice.fateItems.active
    if (active) ids.add(active)
    return [...ids]
      .map(id => fateItemViewOf(id))
      .filter(Boolean)
      .map(item => ({ ...item, preview: previewFateItemHarmony(playerStore.practice, item.id) }))
      .sort((a, b) => b.preview - a.preview || String(a.name).localeCompare(String(b.name)))
  })

  const spiritLandItems = computed(() =>
    SPIRIT_LANDS.map(land => ({ ...land, preview: previewSpiritLandHarmony(playerStore.practice, land.id) }))
  )

  const lockedLandIds = computed(() =>
    SPIRIT_LANDS.filter(l => !playerStore.practice.spiritLand.unlocked.includes(l.id)).map(l => l.id)
  )

  // ---------- 配置日志 ----------
  const showMessage = (type, content) => logRef.value?.addLog(type, content)

  // ---------- 切换修行配置 / 散功重修 ----------
  const onSwitchQiArt = id => {
    const r = playerStore.switchQiArt(id)
    showMessage(r.success ? 'success' : 'error', r.message)
  }
  /** 设为 / 取消备选（2026-12-01 #20 ④）：同一按钮切换 */
  const onToggleQiArtBackup = item => {
    const isBackup = playerStore.practice.qiArts.backup === item.id
    const r = playerStore.setQiArtBackup(isBackup ? null : item.id)
    showMessage(r.success ? 'success' : 'error', r.message)
  }
  const onSwitchFateItem = id => {
    const r = playerStore.switchFateItem(id)
    showMessage(r.success ? 'success' : 'error', r.message)
  }
  const onSwitchSpiritLand = id => {
    const r = playerStore.switchSpiritLand(id)
    showMessage(r.success ? 'success' : 'error', r.message)
  }

  const onScatter = () => {
    const r = playerStore.scatterCultivation()
    showMessage(r.success ? 'success' : 'error', r.message)
  }
</script>

<style scoped>
  .realm-line {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .realm-name {
    flex: 0 0 88px;
    font-weight: 500;
  }

  .realm-line :deep(.n-progress) {
    flex: 1 1 auto;
  }

  .realm-num {
    flex: 0 0 auto;
    font-size: 12px;
    opacity: 0.7;
  }

  /* 当前主修进度条（备忘录 §二.2）：与「当前境界」双条同款行式布局 */
  .art-progress {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 10px;
  }

  .art-progress :deep(.n-progress) {
    flex: 1 1 160px;
    min-width: 120px;
  }

  .art-progress-book {
    flex: 0 1 auto;
    font-weight: 500;
  }

  .art-maxed {
    color: var(--ui-gold);
    font-weight: 600;
    opacity: 1;
  }

  /* 备选功法说明（2026-12-01 #20 ④）：独占一行，不挤压进度条 */
  .art-progress-backup {
    flex: 0 0 100%;
    margin-top: 2px;
  }

  /* 「设为备选」小按钮靠右，避免和标签挤在一起 */
  .backup-btn {
    margin-left: auto;
  }

  .danlun-line {
    margin-top: 4px;
  }

  .danlun-name {
    color: var(--ui-gold);
    letter-spacing: 0.08em;
    cursor: pointer;
  }

  .danlun-empty {
    font-size: 13px;
    color: var(--ui-ink-sub);
  }

  .danlun-detail-name {
    font-size: 17px;
    letter-spacing: 0.12em;
    color: var(--ui-gold);
    margin-bottom: 10px;
  }

  .danlun-detail-verse {
    font-size: 14px;
    line-height: 1.8;
    margin-bottom: 12px;
  }

  .danlun-detail p {
    margin: 0;
    font-size: 14px;
    line-height: 1.9;
  }

  .danlun-detail-source {
    margin-top: 10px;
    font-size: 12px;
    color: var(--ui-ink-sub);
  }

  .art-group-head {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 12px 0 4px;
    font-size: 13px;
    font-weight: 600;
  }

  .art-group-head > span {
    opacity: 0.8;
  }

  .art-group-head:first-child {
    margin-top: 0;
  }

  /* 心法子筛选（2026-12-01 #20 ③）：字号跟随组标题，不加粗 */
  .art-filter {
    font-weight: 400;
  }

  /* 通用心法亮色标签：不参与「取最高」，只加全局契合 */
  .tag-universal {
    color: var(--ui-gold);
    background: color-mix(in srgb, var(--ui-gold) 16%, transparent);
  }

  /* 满级通用心法变暗（排序已沉底）：class 打在 SwitchList 的卡片上，需 deep */
  :deep(.is-maxed-universal) {
    opacity: 0.55;
  }

  .meta-line {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 4px;
    font-size: 13px;
  }

  .hint {
    /* V1.2 验收线：辅助字号 ≥13px */
    opacity: 0.75;
    font-size: 13px;
  }

  /* 通用心法红点指引条 */
  .universal-guide {
    margin-bottom: 12px;
  }

  .universal-intro p {
    margin: 0 0 10px;
    line-height: 1.6;
  }

  .universal-intro p:last-child {
    margin-bottom: 0;
  }

  .universal-example {
    margin: 0 0 10px;
    padding: 8px 10px;
    border-left: 3px solid var(--ui-gold);
    background: color-mix(in srgb, var(--ui-gold) 10%, transparent);
    border-radius: 4px;
    line-height: 1.6;
    font-size: 13px;
  }

  /* #47 炼体引导：紧跟外功进度条，窄屏自动换行 */
  .body-guide {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 6px;
  }

  .body-guide-links {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
  }

  /* 用 flex 而非响应式 grid：窄屏自动换行，且不会横向溢出 */
  .harmony-row {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    align-items: flex-start;
  }

  .harmony-cell {
    min-width: 0;
  }

  .harmony-radar-cell {
    flex: 1 1 260px;
  }

  .harmony-desc-cell {
    flex: 2 1 320px;
  }
</style>
