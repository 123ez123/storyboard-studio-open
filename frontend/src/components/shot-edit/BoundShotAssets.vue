<template>
  <div v-if="compact" class="rounded-xl border border-line bg-bg-elevated/70 px-3 py-2">
    <div class="flex items-center justify-between gap-3">
      <div class="flex items-center gap-2 min-w-0">
        <span class="text-xs font-medium text-ink-primary">本镜头资产</span>
        <span class="rounded-full px-2 py-0.5 text-[10px]" :class="assetBindingStatusClass(shot.asset_binding_status)">
          {{ assetBindingStatusLabel(shot.asset_binding_status) }}
        </span>
        <span class="text-[11px] text-ink-muted">{{ boundItems.length }} 个</span>
      </div>
      <span class="text-[11px] text-ink-muted">单击投放</span>
    </div>

    <div v-if="boundItems.length" class="mt-2 flex gap-2 overflow-x-auto pb-1">
      <button
        v-for="item in boundItems"
        :key="item.file.id"
        class="group shrink-0 w-24 rounded-lg border border-line bg-bg-base p-1.5 text-left transition-colors"
        :class="readonly ? 'opacity-70 cursor-default' : 'hover:border-brand-500/50 hover:bg-brand-50/50'"
        :disabled="readonly"
        draggable="true"
        :title="`${item.entity.display_name} · ${item.variantName}`"
        @click="assign(item.file.id)"
        @dragstart="handleDragStart($event, item.file.id)"
      >
        <div class="overflow-hidden rounded-md border border-line bg-bg-elevated" style="aspect-ratio: 1/1;">
          <img
            v-if="item.file.public_url && item.file.file_type === 'image'"
            :src="item.file.public_url"
            :alt="item.file.display_name"
            class="w-full h-full object-cover"
            loading="lazy"
            decoding="async"
          />
          <div v-else class="w-full h-full flex items-center justify-center text-[10px] text-ink-muted">
            {{ fileTypeLabel(item.file.file_type) }}
          </div>
        </div>
        <div class="mt-1 text-[11px] text-ink-primary truncate">{{ item.entity.display_name }}</div>
      </button>
    </div>

    <div v-else class="mt-2 text-xs text-ink-muted">
      当前镜头暂无绑定资产，可直接从左侧生产资产库投放。
    </div>
  </div>

  <div v-else class="card p-4 space-y-3">
    <div class="flex items-center justify-between gap-3">
      <div>
        <div class="label mb-0">本镜头资产</div>
        <p class="mt-1 text-xs text-ink-muted">来自分镜表格的资产库绑定，可一键加入当前生成槽位</p>
      </div>
      <div class="flex items-center gap-2">
        <span class="rounded-full px-2 py-0.5 text-[10px]" :class="assetBindingStatusClass(shot.asset_binding_status)">
          {{ assetBindingStatusLabel(shot.asset_binding_status) }}
        </span>
        <span class="text-xs text-ink-muted">{{ boundItems.length }} 个</span>
      </div>
    </div>
    <p v-if="shot.asset_binding_note" class="text-xs text-ink-muted">{{ shot.asset_binding_note }}</p>

    <div v-if="boundItems.length" class="space-y-2">
      <button
        v-for="item in boundItems"
        :key="item.file.id"
        class="w-full grid grid-cols-[3.5rem_minmax(0,1fr)_auto] gap-3 items-center rounded-lg border border-line bg-bg-elevated/70 p-2 text-left transition-colors"
        :class="readonly ? 'opacity-70 cursor-default' : 'hover:border-brand-500/50 hover:bg-brand-50/50'"
        :disabled="readonly"
        draggable="true"
        @click="assign(item.file.id)"
        @dragstart="handleDragStart($event, item.file.id)"
      >
        <div class="overflow-hidden rounded-md border border-line bg-bg-base" style="aspect-ratio: 1/1;">
          <img
            v-if="item.file.public_url && item.file.file_type === 'image'"
            :src="item.file.public_url"
            :alt="item.file.display_name"
            class="w-full h-full object-cover"
            loading="lazy"
            decoding="async"
          />
          <div v-else class="w-full h-full flex items-center justify-center text-[10px] text-ink-muted">
            {{ fileTypeLabel(item.file.file_type) }}
          </div>
        </div>
        <div class="min-w-0">
          <div class="text-sm text-ink-primary truncate">{{ item.entity.display_name }}</div>
          <div class="mt-0.5 text-xs text-ink-muted truncate">
            {{ typeLabel(item.entity.type) }} · {{ item.variantName }} · v{{ item.file.version }}
          </div>
        </div>
        <span class="rounded-full px-2 py-0.5 text-[10px] text-brand-300 bg-brand-500/15">
          投放
        </span>
      </button>
    </div>

    <div v-else class="rounded-xl border border-dashed border-line p-4 text-center text-sm text-ink-muted">
      当前镜头还没有绑定资产库文件，请先在分镜表格里绑定资产和变体
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { AssetCatalogEntity, AssetCatalogFile, AssetCatalogType, AssetFileType, MaterialSource, Shot } from '@/types'

const TYPE_LABELS: Partial<Record<AssetCatalogType, string>> = {
  character: '人物',
  scene: '场景',
  prop: '道具',
}

const FILE_TYPE_LABELS: Record<AssetFileType, string> = {
  image: '图片',
  video: '视频',
  audio: '声音',
  model: '模型',
  texture: '贴图',
  reference: '参考',
  other: '文件',
}

const props = defineProps<{
  shot: Shot
  catalogAssets: AssetCatalogEntity[]
  readonly?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{
  assign: [material: MaterialSource]
}>()

const boundItems = computed(() => {
  const ids = new Set(props.shot.asset_catalog_file_ids ?? [])
  const items: Array<{ entity: AssetCatalogEntity; file: AssetCatalogFile; variantName: string }> = []
  for (const entity of props.catalogAssets) {
    for (const file of entity.files) {
      if (!ids.has(file.id) || file.status === 'deprecated') continue
      const variant = entity.variants.find((item) => item.id === file.variant_id)
      items.push({
        entity,
        file,
        variantName: variant?.name ?? '默认变体',
      })
    }
  }
  return items
})

function typeLabel(type: AssetCatalogType) {
  return TYPE_LABELS[type] ?? '资产'
}

function fileTypeLabel(type: AssetFileType) {
  return FILE_TYPE_LABELS[type]
}

function assetBindingStatusLabel(status?: Shot['asset_binding_status']) {
  if (status === 'confirmed') return '人工确认'
  if (status === 'auto') return '自动匹配'
  if (status === 'needs_review') return '需要检查'
  return '未绑定'
}

function assetBindingStatusClass(status?: Shot['asset_binding_status']) {
  if (status === 'confirmed') return 'bg-success-bg text-success border border-success/25'
  if (status === 'auto') return 'bg-brand-50 text-brand-300 border border-brand-500/25'
  if (status === 'needs_review') return 'bg-warning-bg text-warning border border-warning/25'
  return 'bg-bg-elevated text-ink-muted border border-line'
}

function toMaterial(fileId: string): MaterialSource {
  return { kind: 'asset-catalog-file', file_id: fileId }
}

function assign(fileId: string) {
  if (props.readonly) return
  emit('assign', toMaterial(fileId))
}

function handleDragStart(event: DragEvent, fileId: string) {
  if (props.readonly) return
  const payload = JSON.stringify(toMaterial(fileId))
  event.dataTransfer?.setData('application/storyboard-material', payload)
  event.dataTransfer?.setData('text/plain', payload)
  event.dataTransfer!.effectAllowed = 'copy'
}
</script>
