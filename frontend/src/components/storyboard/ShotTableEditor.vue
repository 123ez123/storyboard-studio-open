<template>
  <div v-if="compact" class="w-full min-w-0 space-y-4">
    <div v-if="!readonly" class="rounded-2xl border border-brand-500/30 bg-gradient-to-r from-brand-50/90 to-bg-panel px-5 py-4">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p class="text-xs text-brand-300">下一步</p>
          <h2 class="mt-1 text-lg font-semibold text-ink-primary">生成分镜卡片</h2>
          <p class="mt-1 text-sm text-ink-secondary">
            共 {{ localRows.length }} 个镜头，资产会自动带入。生成卡片后即可批量生成分镜图。
          </p>
        </div>
        <button
          class="btn-primary flex items-center gap-2 px-5 py-2.5 text-sm"
          :disabled="committing"
          @click="handleCommit"
        >
          <svg v-if="committing" class="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          <span>{{ committing ? '正在生成...' : '生成分镜卡片' }}</span>
        </button>
      </div>
    </div>

    <div v-else class="rounded-xl border border-line bg-bg-panel/70 px-4 py-3">
      <h2 class="text-base font-semibold text-ink-primary">文字分镜脚本</h2>
      <p class="mt-1 text-xs text-ink-muted">共 {{ localRows.length }} 个镜头。点击单条的“查看详情”可查看资产绑定和完整提示词。</p>
    </div>

    <div v-if="!readonly" class="rounded-xl border border-line bg-bg-panel/70 px-4 py-3">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="font-medium text-ink-primary">镜头检查</span>
          <span class="rounded-full border border-success/25 bg-success-bg px-2.5 py-1 text-xs text-success">
            已就绪 {{ qualitySummary.clean }}
          </span>
          <span class="rounded-full border border-warning/25 bg-warning-bg px-2.5 py-1 text-xs text-warning">
            需检查 {{ qualitySummary.warning }}
          </span>
          <span v-if="qualitySummary.blocking > 0" class="rounded-full border border-danger/25 bg-danger-bg px-2.5 py-1 text-xs text-danger">
            信息缺失 {{ qualitySummary.blocking }}
          </span>
        </div>
        <div class="flex flex-wrap gap-2">
          <button class="btn-secondary px-3 py-1.5 text-xs" @click="showIssuesOnly = !showIssuesOnly">
            {{ showIssuesOnly ? '查看全部镜头' : '只看需检查' }}
          </button>
          <button class="btn-secondary px-3 py-1.5 text-xs" :disabled="assetLoading" @click="autoBindCatalogForAll">
            重新匹配资产
          </button>
        </div>
      </div>
      <p
        v-if="assetCatalogReady"
        class="mt-3 text-xs"
        :class="rowsNeedingAssetReview > 0 ? 'text-warning' : 'text-success'"
      >
        {{ assetBindingNotice }}
      </p>
    </div>

    <div
      v-if="!readonly && selectedIds.size > 0"
      class="flex flex-wrap items-center gap-2 rounded-xl border border-brand-500/25 bg-brand-50/40 px-4 py-3"
    >
      <span class="mr-2 text-xs font-medium text-brand-300">已选 {{ selectedIds.size }} 条</span>
      <select class="input text-xs" @change="(e) => batchSetScene((e.target as HTMLSelectElement).value)">
        <option value="">批量设场景</option>
        <option v-for="scene in scenes" :key="scene.id" :value="scene.id">{{ scene.name }}</option>
      </select>
      <select class="input text-xs" @change="(e) => batchAddCharacter((e.target as HTMLSelectElement).value)">
        <option value="">批量加人物</option>
        <option v-for="character in characters" :key="character.id" :value="character.id">{{ character.name }}</option>
      </select>
      <select class="input text-xs" @change="(e) => batchAddProp((e.target as HTMLSelectElement).value)">
        <option value="">批量加道具</option>
        <option v-for="propItem in propOptions" :key="propItem.id" :value="propItem.id">{{ propItem.name }}</option>
      </select>
      <button class="text-xs text-ink-muted hover:text-ink-primary" @click="selectedIds.clear()">取消选择</button>
    </div>

    <div class="space-y-2">
      <div
        v-for="row in compactVisibleRows"
        :key="row.id"
        class="rounded-xl border bg-bg-panel/75 transition-colors"
        :class="getRowQuality(row).level === 'clean' ? 'border-line' : 'border-warning/30'"
      >
        <div class="flex flex-wrap items-start gap-3 px-4 py-3">
          <input
            v-if="!readonly"
            type="checkbox"
            :checked="selectedIds.has(row.id)"
            class="mt-1 h-3.5 w-3.5 shrink-0 rounded accent-brand-500"
            @change="(e) => toggleSelect(row.id, (e.target as HTMLInputElement).checked)"
          />
          <div class="w-10 shrink-0 pt-0.5 font-mono text-xs text-ink-muted">
            {{ String(row.index).padStart(3, '0') }}
          </div>
          <div class="min-w-[220px] flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <p class="text-sm font-medium text-ink-primary">{{ row.description || '未填写镜头描述' }}</p>
              <span
                class="rounded-full px-2 py-0.5 text-[11px]"
                :class="missingCatalogAssetLabels(row).length === 0
                  ? 'border border-success/25 bg-success-bg text-success'
                  : 'border border-warning/25 bg-warning-bg text-warning'"
              >
                {{ missingCatalogAssetLabels(row).length === 0 ? '资产已就绪' : '缺部分资产' }}
              </span>
            </div>
            <p v-if="row.dialogue" class="mt-1 truncate text-xs text-ink-muted">台词：{{ row.dialogue }}</p>
            <div class="mt-2 flex flex-wrap gap-1.5 text-xs text-ink-secondary">
              <span class="rounded bg-bg-elevated px-2 py-1">场景：{{ getSceneName(row.scene_id) }}</span>
              <span class="rounded bg-bg-elevated px-2 py-1">
                人物：{{ row.character_bindings.map((binding) => getCharacterName(binding.character_id)).join('、') || '-' }}
              </span>
              <span class="rounded bg-bg-elevated px-2 py-1">
                道具：{{ row.prop_ids.map((propId) => getPropName(propId)).join('、') || '-' }}
              </span>
            </div>
            <p v-if="getRowQuality(row).issues.length > 0" class="mt-2 text-xs text-warning">
              {{ getRowQuality(row).issues.map((issue) => issue.message).join('；') }}
            </p>
          </div>
          <button class="btn-secondary shrink-0 px-3 py-1.5 text-xs" @click="toggleCompactEditor(row.id)">
            {{ expandedRowIds.has(row.id) ? (readonly ? '收起详情' : '收起编辑') : (readonly ? '查看详情' : '展开编辑') }}
          </button>
        </div>

        <div v-if="expandedRowIds.has(row.id) && !readonly" class="grid gap-4 border-t border-line px-4 py-4 lg:grid-cols-3">
          <div class="space-y-3">
            <p class="text-xs font-medium text-ink-secondary">镜头内容</p>
            <input v-model="row.description" class="input w-full text-xs" placeholder="镜头描述" />
            <input v-model="row.dialogue" class="input w-full text-xs" placeholder="台词" />
            <select v-model="row.scene_id" class="input w-full text-xs" @change="recalcReferenceIds(row)">
              <option :value="undefined">选择场景</option>
              <option v-for="scene in scenes" :key="scene.id" :value="scene.id">{{ scene.name }}</option>
            </select>
            <div class="flex flex-wrap gap-1">
              <span
                v-for="(binding, bi) in row.character_bindings"
                :key="binding.character_id"
                class="flex items-center gap-1 rounded border border-brand-500/30 bg-brand-50 px-2 py-1 text-xs text-brand-400"
              >
                {{ getCharacterName(binding.character_id) }}
                <button class="text-ink-muted hover:text-danger" @click="removeCharacterFromRow(row, bi)">x</button>
              </span>
              <select class="input text-xs" @change="(e) => addCharacterToRow(row, (e.target as HTMLSelectElement).value)">
                <option value="">+ 人物</option>
                <option v-for="character in availableCharacters(row)" :key="character.id" :value="character.id">{{ character.name }}</option>
              </select>
            </div>
            <div class="flex flex-wrap gap-1">
              <span
                v-for="(propId, pi) in row.prop_ids"
                :key="propId"
                class="flex items-center gap-1 rounded border border-line bg-bg-elevated px-2 py-1 text-xs text-ink-secondary"
              >
                {{ getPropName(propId) }}
                <button class="text-ink-muted hover:text-danger" @click="removePropFromRow(row, pi)">x</button>
              </span>
              <select class="input text-xs" @change="(e) => addPropToRow(row, (e.target as HTMLSelectElement).value)">
                <option value="">+ 道具</option>
                <option v-for="propItem in availableProps(row)" :key="propItem.id" :value="propItem.id">{{ propItem.name }}</option>
              </select>
            </div>
            <div v-if="row.character_bindings.length" class="space-y-1">
              <label
                v-for="binding in row.character_bindings"
                :key="`state-${binding.character_id}`"
                class="grid grid-cols-[5rem_1fr] items-center gap-2 text-[11px] text-ink-muted"
              >
                状态：{{ getCharacterName(binding.character_id) }}
                <select v-model="binding.variant_id" class="input text-xs" @change="recalcReferenceIds(row)">
                  <option :value="undefined">默认</option>
                  <option v-for="variant in getCharacterVariants(binding.character_id)" :key="variant.id" :value="variant.id">{{ variant.name }}</option>
                </select>
              </label>
            </div>
          </div>

          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <p class="text-xs font-medium text-ink-secondary">资产绑定</p>
              <button class="text-xs text-brand-400 hover:text-brand-300" @click="autoBindCatalogForRow(row)">自动补齐</button>
            </div>
            <label class="block text-[11px] text-ink-muted">
              场景资产
              <div class="mt-1 grid grid-cols-2 gap-2">
                <select v-model="row.scene_asset_entity_id" class="input w-full text-xs" @change="handleSceneAssetChange(row)">
                  <option :value="undefined">未绑定</option>
                  <option v-for="asset in sceneAssets" :key="asset.id" :value="asset.id">{{ asset.display_name }}</option>
                </select>
                <select v-model="row.scene_asset_variant_id" class="input w-full text-xs" :disabled="!row.scene_asset_entity_id" @change="syncAssetCatalogFileIds(row)">
                  <option :value="undefined">默认变体</option>
                  <option v-for="variant in getAssetVariants(row.scene_asset_entity_id)" :key="variant.id" :value="variant.id">{{ variant.name }}</option>
                </select>
              </div>
            </label>
            <label v-for="binding in row.character_bindings" :key="`asset-${binding.character_id}`" class="block text-[11px] text-ink-muted">
              人物资产：{{ getCharacterName(binding.character_id) }}
              <div class="mt-1 grid grid-cols-2 gap-2">
                <select v-model="binding.asset_entity_id" class="input w-full text-xs" @change="handleCharacterAssetChange(row, binding)">
                  <option :value="undefined">未绑定</option>
                  <option v-for="asset in characterAssets" :key="asset.id" :value="asset.id">{{ asset.display_name }}</option>
                </select>
                <select v-model="binding.asset_variant_id" class="input w-full text-xs" :disabled="!binding.asset_entity_id" @change="syncAssetCatalogFileIds(row)">
                  <option :value="undefined">默认变体</option>
                  <option v-for="variant in getAssetVariants(binding.asset_entity_id)" :key="variant.id" :value="variant.id">{{ variant.name }}</option>
                </select>
              </div>
            </label>
            <label v-for="propId in row.prop_ids" :key="`asset-${propId}`" class="block text-[11px] text-ink-muted">
              道具资产：{{ getPropName(propId) }}
              <div class="mt-1 grid grid-cols-2 gap-2">
                <select
                  :value="readPropAssetBinding(row, propId).asset_entity_id"
                  class="input w-full text-xs"
                  @change="(e) => handlePropAssetChange(row, propId, (e.target as HTMLSelectElement).value)"
                >
                  <option value="">未绑定</option>
                  <option v-for="asset in propAssets" :key="asset.id" :value="asset.id">{{ asset.display_name }}</option>
                </select>
                <select
                  :value="readPropAssetBinding(row, propId).asset_variant_id"
                  class="input w-full text-xs"
                  :disabled="!readPropAssetBinding(row, propId).asset_entity_id"
                  @change="(e) => handlePropVariantChange(row, propId, (e.target as HTMLSelectElement).value)"
                >
                  <option value="">默认变体</option>
                  <option v-for="variant in getAssetVariants(readPropAssetBinding(row, propId).asset_entity_id)" :key="variant.id" :value="variant.id">{{ variant.name }}</option>
                </select>
              </div>
            </label>
          </div>

          <div class="space-y-3">
            <p class="text-xs font-medium text-ink-secondary">生成提示词</p>
            <textarea v-model="row.prompt" class="textarea w-full text-xs" rows="6" placeholder="图片提示词" />
            <textarea v-model="row.video_prompt" class="textarea w-full text-xs" rows="4" placeholder="视频提示词" />
          </div>
        </div>
        <div v-else-if="expandedRowIds.has(row.id)" class="grid gap-4 border-t border-line px-4 py-4 lg:grid-cols-3">
          <div class="space-y-2">
            <p class="text-xs font-medium text-ink-secondary">镜头内容</p>
            <p class="text-sm text-ink-primary">{{ row.description || '-' }}</p>
            <p class="text-xs text-ink-secondary">台词：{{ row.dialogue || '-' }}</p>
            <p class="text-xs text-ink-secondary">场景：{{ getSceneName(row.scene_id) }}</p>
            <p class="text-xs text-ink-secondary">人物：{{ row.character_bindings.map((binding) => getCharacterName(binding.character_id)).join('、') || '-' }}</p>
            <p class="text-xs text-ink-secondary">道具：{{ row.prop_ids.map((propId) => getPropName(propId)).join('、') || '-' }}</p>
          </div>
          <div class="space-y-2">
            <p class="text-xs font-medium text-ink-secondary">使用资产</p>
            <p class="text-xs text-ink-secondary">场景：{{ getAssetEntityName(row.scene_asset_entity_id) }}</p>
            <p v-for="binding in row.character_bindings" :key="`read-${binding.character_id}`" class="text-xs text-ink-secondary">
              人物 {{ getCharacterName(binding.character_id) }}：{{ getAssetEntityName(binding.asset_entity_id) }}
            </p>
            <p v-for="propId in row.prop_ids" :key="`read-${propId}`" class="text-xs text-ink-secondary">
              道具 {{ getPropName(propId) }}：{{ getAssetEntityName(row.prop_asset_bindings?.[propId]?.asset_entity_id) }}
            </p>
          </div>
          <div class="space-y-3">
            <p class="text-xs font-medium text-ink-secondary">生成提示词</p>
            <p class="whitespace-pre-wrap rounded-lg border border-line bg-bg-elevated px-3 py-2 text-xs leading-5 text-ink-secondary">{{ row.prompt || '-' }}</p>
            <p v-if="row.video_prompt" class="whitespace-pre-wrap rounded-lg border border-line bg-bg-elevated px-3 py-2 text-xs leading-5 text-ink-muted">
              视频：{{ row.video_prompt }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <p v-if="!readonly && compactVisibleRows.length === 0" class="rounded-xl border border-line bg-bg-panel/70 px-4 py-8 text-center text-sm text-ink-muted">
      当前没有需要检查的镜头，可以直接生成分镜卡片。
    </p>
  </div>

  <div v-else class="space-y-4">
    <!-- 头部操作栏 -->
    <div class="flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-ink-primary">分镜表格</h2>
        <p class="text-xs text-ink-muted mt-0.5">
          <template v-if="readonly">已提交确认，以下为只读查阅</template>
          <template v-else>系统会优先匹配已入库资产；检查异常项后生成分镜卡片，再批量生图</template>
        </p>
      </div>
      <div v-if="!readonly" class="flex items-center gap-2">
        <button
          class="btn-secondary text-xs px-3 py-1.5"
          @click="$emit('discard')"
        >
          放弃
        </button>
        <button
          class="btn-primary text-xs px-3 py-1.5 flex items-center gap-1.5"
          :disabled="committing"
          @click="handleCommit"
        >
          <svg v-if="committing" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          <span>生成分镜卡片 → 批量生图</span>
        </button>
      </div>
    </div>

    <!-- 批量操作栏 -->
    <div
      v-if="!readonly && selectedIds.size > 0"
      class="flex items-center gap-3 px-4 py-2.5 rounded-lg border border-brand-500/30 bg-brand-50/50"
    >
      <span class="text-xs text-brand-400 font-medium">已选 {{ selectedIds.size }} 行</span>
      <div class="w-px h-4 bg-brand-500/20" />

      <!-- 批量设场景 -->
      <select
        class="input text-xs py-1 px-2"
        @change="(e) => batchSetScene((e.target as HTMLSelectElement).value)"
      >
        <option value="">设场景...</option>
        <option v-for="scene in scenes" :key="scene.id" :value="scene.id">{{ scene.name }}</option>
      </select>

      <!-- 批量加人物 -->
      <select
        class="input text-xs py-1 px-2"
        @change="(e) => batchAddCharacter((e.target as HTMLSelectElement).value)"
      >
        <option value="">加人物...</option>
        <option v-for="char in characters" :key="char.id" :value="char.id">{{ char.name }}</option>
      </select>

      <!-- 批量加道具 -->
      <select
        class="input text-xs py-1 px-2"
        @change="(e) => batchAddProp((e.target as HTMLSelectElement).value)"
      >
        <option value="">加道具...</option>
        <option v-for="propItem in propOptions" :key="propItem.id" :value="propItem.id">{{ propItem.name }}</option>
      </select>

      <div class="w-px h-4 bg-brand-500/20" />
      <button class="text-xs text-ink-muted hover:text-ink-primary transition-colors" @click="selectedIds.clear()">
        取消选择
      </button>
    </div>

    <!-- 生成前校对：只提示会影响后续生成和返工的关键问题，不把表格做成复杂后台。 -->
    <div
      v-if="!readonly && qualitySummary.total > 0"
      class="rounded-xl border border-line bg-bg-panel/70 px-4 py-3 space-y-3"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-sm font-semibold text-ink-primary">生成前校对</div>
          <p class="mt-0.5 text-xs text-ink-muted">
            {{ qualitySummary.clean }} 行可直接生成，{{ qualitySummary.warning }} 行建议检查，{{ qualitySummary.blocking }} 行缺少关键信息。
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button class="btn-secondary text-xs px-3 py-1.5" @click="autoAddMentionedCharactersForAll">
            从文本补角色
          </button>
          <button class="btn-secondary text-xs px-3 py-1.5" :disabled="assetLoading" @click="autoBindCatalogForAll">
            重新自动匹配资产
          </button>
        </div>
      </div>

      <div class="grid gap-2 sm:grid-cols-3">
        <div class="rounded-lg border border-success/20 bg-success-bg px-3 py-2">
          <div class="text-[11px] text-success/80">可直接生成</div>
          <div class="mt-1 text-lg font-semibold text-success">{{ qualitySummary.clean }}</div>
        </div>
        <div class="rounded-lg border border-warning/25 bg-warning-bg px-3 py-2">
          <div class="text-[11px] text-warning/80">建议检查</div>
          <div class="mt-1 text-lg font-semibold text-warning">{{ qualitySummary.warning }}</div>
        </div>
        <div class="rounded-lg border border-danger/25 bg-danger-bg px-3 py-2">
          <div class="text-[11px] text-danger/80">缺关键信息</div>
          <div class="mt-1 text-lg font-semibold text-danger">{{ qualitySummary.blocking }}</div>
        </div>
      </div>
    </div>

    <div
      v-if="!readonly && assetCatalogReady"
      class="rounded-xl border px-4 py-3 text-sm"
      :class="rowsNeedingAssetReview > 0 ? 'border-warning/25 bg-warning-bg/40 text-warning' : 'border-success/25 bg-success-bg text-success'"
    >
      <p class="font-medium">{{ assetBindingNotice }}</p>
      <p class="mt-1 text-xs text-ink-secondary">
        自动匹配只是把已入库图片带入对应镜头；无需逐张确认，发现匹配错误时再在表格中手动调整。
      </p>
    </div>

    <!-- 表格 -->
    <div class="overflow-x-auto rounded-card border border-line bg-bg-panel">
      <!-- 表格内容很多时不能强行压缩列宽，否则中文会被挤成竖排；用最小宽度换横向滚动。 -->
      <table class="min-w-[1680px] table-fixed text-xs">
        <thead>
          <tr class="border-b border-line bg-bg-elevated text-ink-muted text-xs">
            <th v-if="!readonly" class="px-2 py-2 w-10">
              <input
                type="checkbox"
                :checked="allSelected"
                :indeterminate="indeterminate"
                class="w-3.5 h-3.5 rounded accent-brand-500"
                @change="toggleSelectAll"
              />
            </th>
            <th class="px-2 py-2 text-left font-medium w-14">序号</th>
            <th class="px-2 py-2 text-left font-medium w-52">镜头描述</th>
            <th class="px-2 py-2 text-left font-medium w-44">台词</th>
            <th class="px-2 py-2 text-left font-medium w-32">场景</th>
            <th class="px-2 py-2 text-left font-medium w-40">人物</th>
            <th class="px-2 py-2 text-left font-medium w-28">状态</th>
            <th class="px-2 py-2 text-left font-medium w-36">道具</th>
            <th class="px-2 py-2 text-left font-medium w-72">资产库绑定</th>
            <th class="px-2 py-2 text-center font-medium w-14">分级</th>
            <th class="px-2 py-2 text-left font-medium w-[28rem]">提示词</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, i) in localRows"
            :key="row.id"
            class="border-b border-line/50 hover:bg-bg-elevated/50 transition-colors"
          >
            <!-- 勾选 -->
            <td v-if="!readonly" class="px-2 py-1.5 align-top">
              <input
                type="checkbox"
                :checked="selectedIds.has(row.id)"
                class="w-3.5 h-3.5 rounded accent-brand-500"
                @change="(e) => toggleSelect(row.id, (e.target as HTMLInputElement).checked)"
              />
            </td>

            <!-- 序号 -->
            <td class="px-2 py-1.5 align-top">
              <span class="font-mono text-xs text-ink-muted">
                {{ String(row.index).padStart(3, '0') }}
              </span>
              <div
                v-if="getRowQuality(row).issues.length > 0"
                class="mt-1 flex flex-col gap-1"
              >
                <span
                  v-for="issue in getRowQuality(row).issues.slice(0, 3)"
                  :key="issue.code"
                  class="rounded px-1.5 py-0.5 text-[10px] leading-tight"
                  :class="issue.level === 'blocking'
                    ? 'bg-danger-bg text-danger border border-danger/20'
                    : 'bg-warning-bg text-warning border border-warning/20'"
                  :title="issue.message"
                >
                  {{ issue.label }}
                </span>
              </div>
            </td>

            <!-- 镜头描述 -->
            <td class="px-2 py-1.5 align-top">
              <input
                v-if="!readonly"
                v-model="row.description"
                class="input text-xs w-full"
                placeholder="镜头描述"
              />
              <span v-else class="compact-table-cell text-ink-primary" :title="row.description">{{ row.description }}</span>
            </td>

            <!-- 台词 -->
            <td class="px-2 py-1.5 align-top">
              <input
                v-if="!readonly"
                v-model="row.dialogue"
                class="input text-xs w-full"
                placeholder="台词"
              />
              <span v-else class="compact-table-cell text-ink-primary" :title="row.dialogue || '-'">{{ row.dialogue || '-' }}</span>
            </td>

            <!-- 场景 -->
            <td class="px-2 py-1.5 align-top">
              <template v-if="!readonly">
                <select v-model="row.scene_id" class="input text-xs w-full" @change="recalcReferenceIds(row)">
                  <option :value="undefined">-- 选择场景 --</option>
                  <option v-for="scene in scenes" :key="scene.id" :value="scene.id">
                    {{ scene.name }}
                  </option>
                </select>
              </template>
              <span v-else class="compact-table-cell text-ink-secondary" :title="getSceneName(row.scene_id)">{{ getSceneName(row.scene_id) }}</span>
            </td>

            <!-- 人物 -->
            <td class="px-2 py-1.5 align-top">
              <template v-if="!readonly">
                <div class="flex flex-wrap gap-1">
                  <select
                    v-if="row.character_bindings.length === 0 || row.character_bindings[row.character_bindings.length - 1].character_id"
                    class="input text-xs w-full"
                    @change="(e) => addCharacterToRow(row, (e.target as HTMLSelectElement).value)"
                  >
                    <option value="">+ 添加人物</option>
                    <option v-for="char in availableCharacters(row)" :key="char.id" :value="char.id">
                      {{ char.name }}
                    </option>
                  </select>
                  <div
                    v-for="(binding, bi) in row.character_bindings"
                    :key="bi"
                    class="flex items-center gap-1 bg-brand-50 border border-brand-500/30 rounded px-1.5 py-0.5 text-xs"
                  >
                    <span class="text-brand-400">{{ getCharacterName(binding.character_id) }}</span>
                    <button class="text-ink-muted hover:text-danger" @click="removeCharacterFromRow(row, bi)">
                      <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                      </svg>
                    </button>
                  </div>
                </div>
              </template>
              <span v-else class="compact-table-cell text-ink-secondary" :title="row.character_bindings.map((b) => getCharacterName(b.character_id)).join('、') || '-'">
                {{ row.character_bindings.map((b) => getCharacterName(b.character_id)).join('、') || '-' }}
              </span>
            </td>

            <!-- 人物状态 -->
            <td class="px-2 py-1.5 align-top">
              <template v-if="!readonly">
                <div class="space-y-1">
                  <select
                    v-for="(binding, bi) in row.character_bindings"
                    :key="bi"
                    v-model="binding.variant_id"
                    class="input text-xs w-full"
                    @change="recalcReferenceIds(row)"
                  >
                    <option :value="undefined">默认</option>
                    <option v-for="variant in getCharacterVariants(binding.character_id)" :key="variant.id" :value="variant.id">
                      {{ variant.name }}
                    </option>
                  </select>
                </div>
              </template>
              <span v-else class="compact-table-cell text-ink-muted" :title="row.character_bindings.map((b) => b.variant_id ? getVariantName(b.character_id, b.variant_id) : '默认').join('、') || '-'">
                {{ row.character_bindings.map((b) => b.variant_id ? getVariantName(b.character_id, b.variant_id) : '默认').join('、') || '-' }}
              </span>
            </td>

            <!-- 道具 -->
            <td class="px-2 py-1.5 align-top">
              <template v-if="!readonly">
                <div class="flex flex-wrap gap-1">
                  <select class="input text-xs w-full" @change="(e) => addPropToRow(row, (e.target as HTMLSelectElement).value)">
                    <option value="">+ 添加道具</option>
                    <option v-for="prop in availableProps(row)" :key="prop.id" :value="prop.id">
                      {{ prop.name }}
                    </option>
                  </select>
                  <div
                    v-for="(propId, pi) in row.prop_ids"
                    :key="pi"
                    class="flex items-center gap-1 bg-bg-elevated border border-line rounded px-1.5 py-0.5 text-xs"
                  >
                    <span class="text-ink-secondary">{{ getPropName(propId) }}</span>
                    <button class="text-ink-muted hover:text-danger" @click="removePropFromRow(row, pi)">
                      <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                      </svg>
                    </button>
                  </div>
                </div>
              </template>
              <span v-else class="compact-table-cell text-ink-secondary" :title="row.prop_ids.map((id) => getPropName(id)).join('、') || '-'">
                {{ row.prop_ids.map((id) => getPropName(id)).join('、') || '-' }}
              </span>
            </td>

            <!-- 资产库绑定 -->
            <td class="px-2 py-1.5 align-top">
              <template v-if="!readonly">
                <div class="space-y-2 min-w-64">
                  <div class="rounded border border-line/70 bg-bg-card/60 p-2">
                    <div class="mb-1 flex items-center justify-between gap-2">
                      <span class="text-[11px] text-ink-muted">场景资产</span>
                      <span class="rounded-full px-2 py-0.5 text-[10px]" :class="assetBindingStatusClass(row.asset_binding_status)">
                        {{ assetBindingStatusLabel(row.asset_binding_status) }}
                      </span>
                    </div>
                    <div class="grid grid-cols-2 gap-1.5">
                      <select
                        v-model="row.scene_asset_entity_id"
                        class="input text-xs w-full"
                        @change="handleSceneAssetChange(row)"
                      >
                        <option :value="undefined">未绑定</option>
                        <option v-for="asset in sceneAssets" :key="asset.id" :value="asset.id">
                          {{ asset.display_name }}
                        </option>
                      </select>
                      <select
                        v-model="row.scene_asset_variant_id"
                        class="input text-xs w-full"
                        :disabled="!row.scene_asset_entity_id"
                        @change="syncAssetCatalogFileIds(row)"
                      >
                        <option :value="undefined">默认变体</option>
                        <option v-for="variant in getAssetVariants(row.scene_asset_entity_id)" :key="variant.id" :value="variant.id">
                          {{ variant.name }}
                        </option>
                      </select>
                    </div>
                  </div>

                  <div v-if="row.character_bindings.length" class="rounded border border-line/70 bg-bg-card/60 p-2">
                    <div class="mb-1 text-[11px] text-ink-muted">人物资产</div>
                    <div
                      v-for="(binding, bi) in row.character_bindings"
                      :key="`${binding.character_id}-${bi}`"
                      class="grid grid-cols-[4.5rem_1fr_1fr] items-center gap-1.5 mb-1 last:mb-0"
                    >
                      <span class="truncate text-[11px] text-ink-secondary">{{ getCharacterName(binding.character_id) }}</span>
                      <select
                        v-model="binding.asset_entity_id"
                        class="input text-xs w-full"
                        @change="handleCharacterAssetChange(row, binding)"
                      >
                        <option :value="undefined">未绑定</option>
                        <option v-for="asset in characterAssets" :key="asset.id" :value="asset.id">
                          {{ asset.display_name }}
                        </option>
                      </select>
                      <select
                        v-model="binding.asset_variant_id"
                        class="input text-xs w-full"
                        :disabled="!binding.asset_entity_id"
                        @change="syncAssetCatalogFileIds(row)"
                      >
                        <option :value="undefined">默认变体</option>
                        <option v-for="variant in getAssetVariants(binding.asset_entity_id)" :key="variant.id" :value="variant.id">
                          {{ variant.name }}
                        </option>
                      </select>
                    </div>
                  </div>

                  <div v-if="row.prop_ids.length" class="rounded border border-line/70 bg-bg-card/60 p-2">
                    <div class="mb-1 text-[11px] text-ink-muted">道具资产</div>
                    <div
                      v-for="propId in row.prop_ids"
                      :key="propId"
                      class="grid grid-cols-[4.5rem_1fr_1fr] items-center gap-1.5 mb-1 last:mb-0"
                    >
                      <span class="truncate text-[11px] text-ink-secondary">{{ getPropName(propId) }}</span>
                      <select
                        :value="readPropAssetBinding(row, propId).asset_entity_id"
                        class="input text-xs w-full"
                        @change="(e) => handlePropAssetChange(row, propId, (e.target as HTMLSelectElement).value)"
                      >
                        <option value="">未绑定</option>
                        <option v-for="asset in propAssets" :key="asset.id" :value="asset.id">
                          {{ asset.display_name }}
                        </option>
                      </select>
                      <select
                        :value="readPropAssetBinding(row, propId).asset_variant_id"
                        class="input text-xs w-full"
                        :disabled="!readPropAssetBinding(row, propId).asset_entity_id"
                        @change="(e) => handlePropVariantChange(row, propId, (e.target as HTMLSelectElement).value)"
                      >
                        <option value="">默认变体</option>
                        <option v-for="variant in getAssetVariants(readPropAssetBinding(row, propId).asset_entity_id)" :key="variant.id" :value="variant.id">
                          {{ variant.name }}
                        </option>
                      </select>
                    </div>
                  </div>

                  <div v-if="assetLoadError" class="text-[11px] text-danger">{{ assetLoadError }}</div>
                  <div v-else-if="assetLoading" class="text-[11px] text-ink-muted">正在读取资产库...</div>
                  <div v-if="row.asset_binding_note" class="text-[11px] text-ink-muted">
                    {{ row.asset_binding_note }}
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    <button
                      class="btn-secondary text-xs px-2.5 py-1.5"
                      @click="autoBindCatalogForRow(row)"
                    >
                      自动补资产
                    </button>
                    <button
                      class="btn-secondary text-xs px-2.5 py-1.5"
                      :disabled="!hasCatalogBinding(row)"
                      @click="confirmAssetBinding(row)"
                    >
                      确认绑定
                    </button>
                  </div>
                </div>
              </template>
              <div v-else class="compact-asset-cell space-y-0.5 text-xs text-ink-secondary">
                <div>
                  状态：
                  <span class="rounded-full px-2 py-0.5 text-[10px]" :class="assetBindingStatusClass(row.asset_binding_status)">
                    {{ assetBindingStatusLabel(row.asset_binding_status) }}
                  </span>
                </div>
                <div>场景：{{ getAssetEntityName(row.scene_asset_entity_id) }}</div>
                <div v-if="row.character_bindings.length">
                  人物：{{ row.character_bindings.map((b) => `${getCharacterName(b.character_id)}=${getAssetEntityName(b.asset_entity_id)}`).join('、') }}
                </div>
                <div v-if="row.prop_ids.length">
                  道具：{{ row.prop_ids.map((id) => `${getPropName(id)}=${getAssetEntityName(row.prop_asset_bindings?.[id]?.asset_entity_id)}`).join('、') }}
                </div>
              </div>
            </td>

            <!-- 分级 -->
            <td class="px-2 py-1.5 text-center align-top">
              <span
                v-if="row.level"
                class="inline-flex items-center justify-center w-6 h-6 rounded text-xs font-bold"
                :class="levelClass(row.level)"
              >{{ row.level }}</span>
              <span v-else class="text-xs text-ink-disabled">-</span>
            </td>

	            <!-- 提示词 -->
	            <td class="px-2 py-1.5 align-top">
	              <div v-if="!readonly" class="space-y-1.5">
	                <textarea
	                  v-model="row.prompt"
	                  class="textarea text-xs w-full"
	                  rows="2"
	                  placeholder="图片提示词"
	                />
	                <textarea
	                  v-model="row.video_prompt"
	                  class="textarea text-xs w-full"
	                  rows="2"
	                  placeholder="视频提示词"
	                />
	              </div>
	              <div v-else class="space-y-1.5">
	                <div class="compact-prompt-cell text-ink-muted font-mono" :title="row.prompt">{{ row.prompt }}</div>
	                <div class="compact-prompt-cell text-ink-disabled font-mono" :title="row.video_prompt">视频：{{ row.video_prompt || '-' }}</div>
	              </div>
	            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 底部操作栏 -->
    <div v-if="!readonly" class="flex items-center justify-end gap-2">
      <button
        class="btn-secondary text-xs px-3 py-1.5"
        @click="$emit('discard')"
      >
        放弃
      </button>
      <button
        class="btn-primary text-xs px-3 py-1.5 flex items-center gap-1.5"
        :disabled="committing"
        @click="handleCommit"
      >
        <svg v-if="committing" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        <span>生成分镜卡片 → 批量生图</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, computed, reactive, onMounted } from 'vue'
import { assetCatalogApi } from '@/api/assetCatalog'
import type { ShotTableRow, Character, Scene, Prop, AssetCatalogEntity, CharacterBinding } from '@/types'

const props = defineProps<{
  rows: ShotTableRow[]
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
  readonly?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{
  commit: [rows: ShotTableRow[]]
  discard: []
}>()

const localRows = ref<ShotTableRow[]>(cloneRows(props.rows))
const committing = ref(false)
const selectedIds = reactive(new Set<string>())
const expandedRowIds = reactive(new Set<string>())
const showIssuesOnly = ref(false)
const propOptions = computed(() => props.props)
const assetEntities = ref<AssetCatalogEntity[]>([])
const assetLoading = ref(false)
const assetLoadError = ref('')
const assetCatalogReady = ref(false)

const sceneAssets = computed(() => assetEntities.value.filter((asset) => asset.type === 'scene'))
const characterAssets = computed(() => assetEntities.value.filter((asset) => asset.type === 'character'))
const propAssets = computed(() => assetEntities.value.filter((asset) => asset.type === 'prop'))

type QualityIssueLevel = 'warning' | 'blocking'
interface QualityIssue {
  code: string
  label: string
  message: string
  level: QualityIssueLevel
}

const allSelected = computed(() => {
  if (localRows.value.length === 0) return false
  return localRows.value.every((r) => selectedIds.has(r.id))
})

const indeterminate = computed(() => {
  return selectedIds.size > 0 && !allSelected.value
})

const rowQualityMap = computed(() => {
  const map = new Map<string, { issues: QualityIssue[]; level: 'clean' | QualityIssueLevel }>()
  for (const row of localRows.value) {
    const issues = collectRowIssues(row)
    map.set(row.id, {
      issues,
      level: issues.some((issue) => issue.level === 'blocking')
        ? 'blocking'
        : issues.length > 0 ? 'warning' : 'clean',
    })
  }
  return map
})

const qualitySummary = computed(() => {
  let clean = 0
  let warning = 0
  let blocking = 0
  for (const item of rowQualityMap.value.values()) {
    if (item.level === 'blocking') blocking += 1
    else if (item.level === 'warning') warning += 1
    else clean += 1
  }
  return {
    total: localRows.value.length,
    clean,
    warning,
    blocking,
  }
})

const rowsNeedingAssetReview = computed(() =>
  localRows.value.filter((row) => missingCatalogAssetLabels(row).length > 0).length
)

const fullyBoundRows = computed(() => localRows.value.length - rowsNeedingAssetReview.value)

const assetBindingNotice = computed(() => {
  if (rowsNeedingAssetReview.value === 0) {
    return `已完整匹配 ${fullyBoundRows.value} 条镜头中的资产，可以进入下一步生成分镜卡片。`
  }
  if (fullyBoundRows.value > 0) {
    return `已完整匹配 ${fullyBoundRows.value} 条镜头；仍有 ${rowsNeedingAssetReview.value} 条缺少部分资产，请只检查这些异常项。`
  }
  return `已自动填入能够识别的资产，但 ${rowsNeedingAssetReview.value} 条镜头仍缺少部分绑定，请检查黄色异常项。`
})

const compactVisibleRows = computed(() => (
  showIssuesOnly.value
    ? localRows.value.filter((row) => getRowQuality(row).level !== 'clean')
    : localRows.value
))

function toggleCompactEditor(rowId: string) {
  if (expandedRowIds.has(rowId)) {
    expandedRowIds.delete(rowId)
  } else {
    expandedRowIds.add(rowId)
  }
}

function getRowQuality(row: ShotTableRow) {
  return rowQualityMap.value.get(row.id) ?? { issues: [], level: 'clean' as const }
}

function rowText(row: ShotTableRow) {
  return `${row.description ?? ''} ${row.dialogue ?? ''} ${row.prompt ?? ''}`
}

function hasTextName(text: string, name: string) {
  const source = text.toLowerCase()
  const target = name.trim().toLowerCase()
  return target.length > 0 && source.includes(target)
}

function mentionedCharacters(row: ShotTableRow) {
  const text = rowText(row)
  return props.characters.filter((character) => hasTextName(text, character.name))
}

function collectRowIssues(row: ShotTableRow): QualityIssue[] {
  const issues: QualityIssue[] = []
  const prompt = row.prompt.trim()
  const textMentionedCharacters = mentionedCharacters(row)
  const boundCharacterIds = new Set(row.character_bindings.map((binding) => binding.character_id))
  const missingCharacters = textMentionedCharacters.filter((character) => !boundCharacterIds.has(character.id))

  if (!row.description.trim()) {
    issues.push({ code: 'missing_description', label: '缺描述', message: '镜头描述为空，后续检索和审核会不清楚。', level: 'warning' })
  }
  if (!prompt || prompt.length < 12) {
    issues.push({ code: 'short_prompt', label: '提示词短', message: '提示词太短，生成结果容易不稳定。', level: 'blocking' })
  }
  if (!row.scene_id) {
    issues.push({ code: 'missing_scene', label: '缺场景', message: '没有选择场景，画面环境容易漂移。', level: 'warning' })
  }
  if (row.character_bindings.length === 0 && textMentionedCharacters.length > 0) {
    issues.push({ code: 'characters_unbound', label: '角色未填', message: '文本里提到角色，但人物列还没有绑定。', level: 'blocking' })
  } else if (missingCharacters.length > 0) {
    issues.push({ code: 'mentioned_character_missing', label: '漏角色', message: `文本提到 ${missingCharacters.map((item) => item.name).join('、')}，但人物列未绑定。`, level: 'blocking' })
  }
  if (row.character_bindings.length > 4) {
    issues.push({ code: 'too_many_characters', label: '角色多', message: '单镜头角色较多，建议确认每个角色都有清晰位置和参考图。', level: 'warning' })
  }
  const missingCatalogAssets = missingCatalogAssetLabels(row)
  if (missingCatalogAssets.length > 0) {
    issues.push({
      code: 'asset_unbound',
      label: '缺资产',
      message: `仍未匹配：${missingCatalogAssets.join('、')}。批量生成前建议补上。`,
      level: 'warning',
    })
  }
  return issues
}

function toggleSelectAll() {
  if (allSelected.value) {
    selectedIds.clear()
  } else {
    localRows.value.forEach((r) => selectedIds.add(r.id))
  }
}

function toggleSelect(id: string, checked: boolean) {
  if (checked) {
    selectedIds.add(id)
  } else {
    selectedIds.delete(id)
  }
}

function forSelected(fn: (row: ShotTableRow) => void) {
  localRows.value.filter((r) => selectedIds.has(r.id)).forEach(fn)
}

function batchSetScene(sceneId: string) {
  if (!sceneId) return
  forSelected((row) => {
    row.scene_id = sceneId
    recalcReferenceIds(row)
  })
}

function batchAddCharacter(characterId: string) {
  if (!characterId) return
  forSelected((row) => {
    if (!row.character_bindings.some((b) => b.character_id === characterId)) {
      addCharacterToRow(row, characterId)
    }
  })
}

function batchAddProp(propId: string) {
  if (!propId) return
  forSelected((row) => {
    if (!row.prop_ids.includes(propId)) {
      addPropToRow(row, propId)
    }
  })
}

watch(() => props.rows, (newRows) => {
  localRows.value = cloneRows(newRows)
  // 中文说明：项目同步刷新会重新送入草稿数据，需再次把资产库中已有的图片补回当前表格。
  if (assetCatalogReady.value && !props.readonly) {
    autoBindNewlyAvailableAssets()
  }
}, { deep: true })

onMounted(() => {
  loadAssetCatalog()
})

function cloneRows(rows: ShotTableRow[]): ShotTableRow[] {
  return rows.map((row) => ({
    ...row,
    dialogue: row.dialogue ?? '',
    level: row.level ?? '',
    character_bindings: (row.character_bindings ?? []).map((binding) => ({ ...binding })),
    prop_ids: [...(row.prop_ids ?? [])],
    prop_asset_bindings: { ...(row.prop_asset_bindings ?? {}) },
	    reference_asset_ids: [...(row.reference_asset_ids ?? [])],
	    video_prompt: row.video_prompt ?? '',
	    asset_catalog_file_ids: [...(row.asset_catalog_file_ids ?? [])],
    asset_binding_status: row.asset_binding_status ?? inferAssetBindingStatus(row),
    asset_binding_note: row.asset_binding_note ?? '',
  }))
}

async function loadAssetCatalog() {
  assetLoading.value = true
  assetLoadError.value = ''
  try {
    assetEntities.value = await assetCatalogApi.listEntities()
    localRows.value.forEach((row) => syncAssetCatalogFileIds(row, false))
    autoBindNewlyAvailableAssets()
    assetCatalogReady.value = true
  } catch {
    assetLoadError.value = '资产库读取失败，稍后再试'
  } finally {
    assetLoading.value = false
  }
}

function getSceneName(sceneId?: string): string {
  if (!sceneId) return '-'
  return props.scenes.find((s) => s.id === sceneId)?.name || '未知'
}

function getCharacterName(characterId: string): string {
  return props.characters.find((c) => c.id === characterId)?.name || '未知'
}

function getCharacterVariants(characterId: string) {
  return props.characters.find((c) => c.id === characterId)?.variants ?? []
}

function getVariantName(characterId: string, variantId: string): string {
  const variants = getCharacterVariants(characterId)
  return variants.find((v) => v.id === variantId)?.name || '未知'
}

function getPropName(propId: string): string {
  return props.props.find((p) => p.id === propId)?.name || '未知'
}

function getAssetEntity(assetId?: string): AssetCatalogEntity | undefined {
  if (!assetId) return undefined
  return assetEntities.value.find((asset) => asset.id === assetId)
}

function getAssetEntityName(assetId?: string): string {
  return getAssetEntity(assetId)?.display_name || '未绑定'
}

function getAssetVariants(assetId?: string) {
  return getAssetEntity(assetId)?.variants ?? []
}

function getDefaultAssetVariantId(assetId?: string): string | undefined {
  const asset = getAssetEntity(assetId)
  if (!asset) return undefined
  return asset.default_variant_id ?? asset.variants.find((variant) => variant.is_default)?.id ?? asset.variants[0]?.id
}

function namesForAsset(asset: AssetCatalogEntity) {
  return [asset.display_name, ...(asset.aliases ?? []).map((alias) => alias.alias)]
}

function findAssetByName(text: string, assets: AssetCatalogEntity[]) {
  return assets.find((asset) => namesForAsset(asset).some((name) => hasTextName(text, name)))
}

function collectAssetFileIds(row: ShotTableRow): string[] {
  const ids = new Set<string>()

  // 资产库文件 ID 和旧 reference_asset_ids 不是同一套数据，先单独保存，后面生图链路再正式使用。
  addAssetFiles(ids, row.scene_asset_entity_id, row.scene_asset_variant_id)
  for (const binding of row.character_bindings) {
    addAssetFiles(ids, binding.asset_entity_id, binding.asset_variant_id)
  }
  for (const propId of row.prop_ids) {
    const binding = row.prop_asset_bindings?.[propId]
    addAssetFiles(ids, binding?.asset_entity_id, binding?.asset_variant_id)
  }
  return Array.from(ids)
}

function addAssetFiles(ids: Set<string>, entityId?: string, variantId?: string) {
  const entity = getAssetEntity(entityId)
  if (!entity) return
  const files = entity.files.filter((file) => {
    if (file.status === 'deprecated') return false
    if (!variantId) return !file.variant_id || file.variant_id === entity.default_variant_id
    return file.variant_id === variantId || (!file.variant_id && variantId === entity.default_variant_id)
  })
  const preferred = files.find((file) => file.status === 'approved') ?? files[0]
  if (preferred) ids.add(preferred.id)
}

function syncAssetCatalogFileIds(row: ShotTableRow, markDirty = true) {
  row.asset_catalog_file_ids = collectAssetFileIds(row)
  if (markDirty) refreshAssetBindingStatus(row)
}

function handleSceneAssetChange(row: ShotTableRow) {
  row.scene_asset_variant_id = getDefaultAssetVariantId(row.scene_asset_entity_id)
  syncAssetCatalogFileIds(row)
}

function handleCharacterAssetChange(row: ShotTableRow, binding: CharacterBinding) {
  binding.asset_variant_id = getDefaultAssetVariantId(binding.asset_entity_id)
  syncAssetCatalogFileIds(row)
}

function getPropAssetBinding(row: ShotTableRow, propId: string) {
  if (!row.prop_asset_bindings) row.prop_asset_bindings = {}
  if (!row.prop_asset_bindings[propId]) {
    row.prop_asset_bindings[propId] = {}
  }
  return row.prop_asset_bindings[propId]
}

function readPropAssetBinding(row: ShotTableRow, propId: string) {
  return row.prop_asset_bindings?.[propId] ?? {}
}

function handlePropAssetChange(row: ShotTableRow, propId: string, assetId: string) {
  const binding = getPropAssetBinding(row, propId)
  binding.asset_entity_id = assetId || undefined
  binding.asset_variant_id = getDefaultAssetVariantId(binding.asset_entity_id)
  syncAssetCatalogFileIds(row)
}

function handlePropVariantChange(row: ShotTableRow, propId: string, variantId: string) {
  const binding = getPropAssetBinding(row, propId)
  binding.asset_variant_id = variantId || undefined
  syncAssetCatalogFileIds(row)
}

function hasCatalogBinding(row: ShotTableRow) {
  return Boolean(
    row.scene_asset_entity_id
      || row.character_bindings.some((binding) => binding.asset_entity_id)
      || row.prop_ids.some((propId) => row.prop_asset_bindings?.[propId]?.asset_entity_id)
  )
}

function missingCatalogAssetLabels(row: ShotTableRow) {
  const missing: string[] = []
  if (row.scene_id && !row.scene_asset_entity_id) missing.push(`场景 ${getSceneName(row.scene_id)}`)
  for (const binding of row.character_bindings) {
    if (!binding.asset_entity_id) missing.push(`人物 ${getCharacterName(binding.character_id)}`)
  }
  for (const propId of row.prop_ids) {
    if (!row.prop_asset_bindings?.[propId]?.asset_entity_id) missing.push(`道具 ${getPropName(propId)}`)
  }
  return missing
}

function inferAssetBindingStatus(row: ShotTableRow) {
  return hasCatalogBinding(row) || (row.asset_catalog_file_ids?.length ?? 0) > 0 ? 'auto' : 'unbound'
}

function getAssetBindingStatusForRow(row: ShotTableRow) {
  if (row.asset_binding_status === 'confirmed' || row.asset_binding_status === 'auto' || row.asset_binding_status === 'needs_review') {
    return row.asset_binding_status
  }
  return inferAssetBindingStatus(row)
}

function refreshAssetBindingStatus(row: ShotTableRow) {
  if (!hasCatalogBinding(row)) {
    row.asset_binding_status = 'unbound'
    row.asset_binding_note = '当前镜头还没有绑定资产库。'
    return
  }
  if (missingCatalogAssetLabels(row).length > 0) {
    row.asset_binding_status = 'needs_review'
    row.asset_binding_note = '已自动补入部分资产，请检查仍为空的绑定。'
    return
  }
  row.asset_binding_status = 'auto'
  row.asset_binding_note = '已自动匹配当前镜头所需资产。'
}

function confirmAssetBinding(row: ShotTableRow) {
  if (!hasCatalogBinding(row)) return
  row.asset_binding_status = 'confirmed'
  row.asset_binding_note = '已人工确认资产绑定。'
}

function autoAddMentionedCharacters(row: ShotTableRow) {
  for (const character of mentionedCharacters(row)) {
    if (!row.character_bindings.some((binding) => binding.character_id === character.id)) {
      addCharacterToRow(row, character.id)
    }
  }
}

function autoAddMentionedCharactersForAll() {
  localRows.value.forEach(autoAddMentionedCharacters)
}

function autoBindCatalogForRow(row: ShotTableRow) {
  const text = rowText(row)
  if (!row.scene_asset_entity_id) {
    const sceneAsset = findAssetByName(`${text} ${getSceneName(row.scene_id)}`, sceneAssets.value)
    if (sceneAsset) {
      row.scene_asset_entity_id = sceneAsset.id
      row.scene_asset_variant_id = getDefaultAssetVariantId(sceneAsset.id)
    }
  }

  for (const binding of row.character_bindings) {
    if (binding.asset_entity_id) continue
    const characterName = getCharacterName(binding.character_id)
    const characterAsset = characterAssets.value.find((asset) =>
      namesForAsset(asset).some((name) => hasTextName(characterName, name) || hasTextName(name, characterName))
    )
    if (characterAsset) {
      binding.asset_entity_id = characterAsset.id
      binding.asset_variant_id = getDefaultAssetVariantId(characterAsset.id)
    }
  }

  for (const propId of row.prop_ids) {
    const binding = getPropAssetBinding(row, propId)
    if (binding.asset_entity_id) continue
    const propName = getPropName(propId)
    const propAsset = propAssets.value.find((asset) =>
      namesForAsset(asset).some((name) => hasTextName(propName, name) || hasTextName(name, propName))
    )
    if (propAsset) {
      binding.asset_entity_id = propAsset.id
      binding.asset_variant_id = getDefaultAssetVariantId(propAsset.id)
    }
  }

  syncAssetCatalogFileIds(row)
}

function autoBindCatalogForAll() {
  localRows.value.forEach((row) => {
    autoAddMentionedCharacters(row)
    autoBindCatalogForRow(row)
  })
}

function autoBindNewlyAvailableAssets() {
  for (const row of localRows.value) {
    // 中文说明：一条镜头可能先匹配到人物、后入库场景或道具；每次进入表格都继续补齐空缺项。
    autoAddMentionedCharacters(row)
    autoBindCatalogForRow(row)
  }
}

function assetBindingStatusLabel(status?: ShotTableRow['asset_binding_status']) {
  if (status === 'confirmed') return '人工确认'
  if (status === 'auto') return '自动匹配'
  if (status === 'needs_review') return '需要检查'
  return '未绑定'
}

function assetBindingStatusClass(status?: ShotTableRow['asset_binding_status']) {
  if (status === 'confirmed') return 'bg-success-bg text-success border border-success/25'
  if (status === 'auto') return 'bg-brand-50 text-brand-300 border border-brand-500/25'
  if (status === 'needs_review') return 'bg-warning-bg text-warning border border-warning/25'
  return 'bg-bg-elevated text-ink-muted border border-line'
}

function levelClass(level: string) {
  switch (level) {
    case 'S': return 'bg-red-500 text-white'
    case 'A': return 'bg-orange-500 text-white'
    case 'B': return 'bg-yellow-500 text-white'
    case 'C': return 'bg-gray-400 text-white'
    default: return ''
  }
}

function availableCharacters(row: ShotTableRow): Character[] {
  const boundIds = new Set(row.character_bindings.map((b) => b.character_id))
  return props.characters.filter((c) => !boundIds.has(c.id))
}

function availableProps(row: ShotTableRow): Prop[] {
  const boundIds = new Set(row.prop_ids)
  return props.props.filter((p) => !boundIds.has(p.id))
}

function recalcReferenceIds(row: ShotTableRow) {
  const ids: string[] = []
  if (row.scene_id) {
    const scene = props.scenes.find((s) => s.id === row.scene_id)
    if (scene?.asset_ids?.length) ids.push(scene.asset_ids[0])
  }
  for (const binding of row.character_bindings) {
    const char = props.characters.find((c) => c.id === binding.character_id)
    const variant = char?.variants.find((v) => v.id === binding.variant_id) ?? char?.variants?.[0]
    if (variant?.asset_ids?.length) ids.push(variant.asset_ids[0])
  }
  for (const propId of row.prop_ids) {
    const prop = props.props.find((p) => p.id === propId)
    if (prop?.asset_ids?.length) ids.push(prop.asset_ids[0])
  }
  row.reference_asset_ids = ids
}

function addCharacterToRow(row: ShotTableRow, characterId: string) {
  if (!characterId) return
  const char = props.characters.find((c) => c.id === characterId)
  if (!char) return
  const defaultVariant = char.default_variant_id
    ? char.variants.find((v) => v.id === char.default_variant_id)
    : char.variants[0]
  row.character_bindings.push({
    character_id: characterId,
    variant_id: defaultVariant?.id,
  })
  recalcReferenceIds(row)
}

function removeCharacterFromRow(row: ShotTableRow, index: number) {
  row.character_bindings.splice(index, 1)
  syncAssetCatalogFileIds(row)
  recalcReferenceIds(row)
}

function addPropToRow(row: ShotTableRow, propId: string) {
  if (!propId) return
  if (!row.prop_ids.includes(propId)) {
    row.prop_ids.push(propId)
    recalcReferenceIds(row)
  }
}

function removePropFromRow(row: ShotTableRow, index: number) {
  const propId = row.prop_ids[index]
  row.prop_ids.splice(index, 1)
  if (propId && row.prop_asset_bindings) {
    delete row.prop_asset_bindings[propId]
  }
  syncAssetCatalogFileIds(row)
  recalcReferenceIds(row)
}

async function handleCommit() {
  committing.value = true
  try {
    emit('commit', localRows.value)
  } finally {
    committing.value = false
  }
}
</script>

<style scoped>
.compact-table-cell,
.compact-prompt-cell {
  display: -webkit-box;
  overflow: hidden;
  line-height: 1.45;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
}

.compact-table-cell {
  -webkit-line-clamp: 2;
}

.compact-prompt-cell,
.compact-asset-cell {
  display: -webkit-box;
  overflow: hidden;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
</style>
