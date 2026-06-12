<template>
  <div class="space-y-3">
    <!-- 分类是资产库最高频操作，放在最上面，打开抽屉后可以马上切换资产类型。 -->
    <div class="grid grid-cols-4 gap-1 p-1 bg-bg-elevated rounded-xl border border-line">
      <button
        v-for="tab in tabs"
        :key="tab.value"
        class="px-2 py-1.5 text-xs rounded-lg transition-all"
        :class="activeType === tab.value
          ? 'bg-brand-50 text-brand-400 border border-brand-500/40'
          : 'text-ink-secondary hover:text-ink-primary hover:bg-bg-overlay border border-transparent'"
        @click="activeType = tab.value"
      >
        {{ tab.label }}
      </button>
    </div>

    <div v-if="filteredEntities.length === 0" class="rounded-xl border border-dashed border-line p-4 text-sm text-ink-muted text-center">
      当前分类还没有生产资产
    </div>

    <div v-else-if="visibleFileCards.length === 0" class="rounded-xl border border-dashed border-line p-4 text-sm text-ink-muted text-center">
      当前分类还没有可投放图片文件
    </div>

    <div v-else class="grid grid-cols-3 gap-2 max-h-[calc(100vh-12rem)] overflow-y-auto pr-1">
      <button
        v-for="item in pagedVisibleFileCards"
        :key="item.file.id"
        class="group relative overflow-hidden rounded-lg border bg-bg-base text-left transition-all"
        :class="canAssignFile(item.file)
          ? 'border-line hover:border-brand-500/60 cursor-pointer'
          : 'border-line opacity-60 cursor-not-allowed'"
        style="aspect-ratio: 1 / 1;"
        :draggable="canAssignFile(item.file) && !readonly"
        :title="canAssignFile(item.file) ? `${assetCardTitle(item)} · 单击或拖拽投放` : '当前只支持图片/参考图作为生成素材'"
        @click="assignFile(item.file)"
        @dragstart="handleDragStart($event, item.file)"
      >
        <img
          v-if="item.file.public_url && canPreviewFile(item.file)"
          :src="filePreviewUrl(item.file)"
          :alt="item.file.display_name"
          class="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
        />
        <div v-else class="w-full h-full flex items-center justify-center px-2 text-center text-[11px] text-ink-muted">
          {{ fileTypeLabel(item.file.file_type) }}
        </div>
        <div class="absolute inset-x-0 bottom-0 bg-black/70 px-1.5 py-1">
          <span class="block truncate text-[10px] text-white/90">{{ assetCardTitle(item) }}</span>
          <span v-if="assetCardSubtitle(item)" class="block truncate text-[9px] text-white/60">{{ assetCardSubtitle(item) }}</span>
        </div>
        <div
          v-if="canAssignFile(item.file)"
          class="absolute inset-0 opacity-0 group-hover:opacity-100 bg-black/45 transition-opacity flex items-center justify-center"
        >
          <span class="px-2 py-1 rounded-full bg-white/10 text-[10px] text-white/90">投放</span>
        </div>
      </button>
      <button
        v-if="visibleFileCards.length > visibleLimit"
        type="button"
        class="col-span-3 rounded-lg border border-line bg-bg-elevated px-3 py-2 text-xs text-ink-secondary transition-colors hover:border-brand-500/40 hover:text-brand-400"
        @click="visibleLimit += PAGE_SIZE"
      >
        加载更多（{{ Math.min(PAGE_SIZE, visibleFileCards.length - visibleLimit) }}）
      </button>
    </div>

    <details class="rounded-xl border border-line bg-bg-elevated/50 px-3 py-2">
      <summary class="cursor-pointer text-xs text-ink-muted hover:text-ink-primary">
        搜索和上传（{{ assignableFiles.length }} 个可用文件）
      </summary>
      <div class="mt-3 space-y-3">
        <input
          v-model="keyword"
          class="input text-sm"
          placeholder="搜索资产、别名、变体、文件名"
        />

        <button
          v-if="canManageAssets"
          class="w-full rounded-xl border border-dashed border-line bg-bg-elevated px-3 py-2 text-left hover:border-line-hover transition-colors"
          @click="uploadOpen = !uploadOpen"
        >
          <span class="flex items-center justify-between gap-3">
            <span>
              <span class="block text-xs font-medium text-ink-primary">上传到生产资产库</span>
              <span class="mt-0.5 block text-[11px] text-ink-muted">低频维护操作，展开后支持拖拽上传</span>
            </span>
            <span class="text-xs text-brand-400">{{ uploadOpen ? '收起' : '展开' }}</span>
          </span>
        </button>

        <div
          v-if="canManageAssets && uploadOpen"
          class="rounded-xl border border-dashed p-3 transition-all space-y-3"
          :class="dragOver ? 'border-brand-500 bg-brand-50' : 'border-line hover:border-line-hover bg-bg-elevated'"
          @dragover.prevent="dragOver = true"
          @dragleave="dragOver = false"
          @drop.prevent="handleDrop"
        >
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-xs font-medium text-ink-primary">上传到生产资产库</p>
              <p class="mt-1 text-[11px] text-ink-muted">选择已有资产，或输入新资产名后拖拽/选择文件</p>
            </div>
            <button
              class="w-7 h-7 rounded-full flex items-center justify-center text-white disabled:opacity-50"
              style="background: linear-gradient(135deg, #b44fff, #7b2fff);"
              :disabled="uploading"
              title="选择文件上传"
              @click="fileInput?.click()"
            >
              <svg v-if="uploading" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
              </svg>
              <svg v-else class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
              </svg>
            </button>
          </div>

          <input ref="fileInput" type="file" multiple class="hidden" @change="handleFileSelect" />

          <select v-model="uploadEntityId" class="input text-xs py-1.5">
            <option value="">新建资产或先选择资产</option>
            <option v-for="entity in entitiesByActiveType" :key="entity.id" :value="entity.id">
              {{ entity.display_name }}
            </option>
          </select>
          <input
            v-model="newEntityName"
            class="input text-xs py-1.5"
            placeholder="新资产名，例如：小明 / 破坏后城门"
          />
          <p v-if="uploadError" class="text-xs text-danger">{{ uploadError }}</p>
          <p v-else-if="uploadMessage" class="text-xs text-success">{{ uploadMessage }}</p>
        </div>
      </div>
    </details>

    <details v-if="filteredEntities.length > 0" class="rounded-xl border border-line bg-bg-elevated/50 px-3 py-2">
      <summary class="cursor-pointer text-xs text-ink-muted hover:text-ink-primary">
        查看资产实体明细（{{ filteredEntities.length }}）
      </summary>
      <div class="mt-2 space-y-2">
        <section
          v-for="entity in filteredEntities"
          :key="entity.id"
          class="rounded-lg border border-line bg-bg-base/60 p-2"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-xs font-medium text-ink-primary truncate">{{ entity.display_name }}</p>
              <p class="mt-0.5 text-[11px] text-ink-muted">
                {{ typeLabel(entity.type) }} · {{ entity.variants.length }} 变体 · {{ visibleFiles(entity).length }} 文件
              </p>
            </div>
            <span v-if="entity.aliases.length" class="shrink-0 rounded-full bg-bg-panel px-2 py-0.5 text-[10px] text-ink-muted">
              {{ entity.aliases.length }} 别名
            </span>
          </div>
        </section>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { assetCatalogApi } from '@/api/assetCatalog'
import type { AssetCatalogEntity, AssetCatalogFile, AssetCatalogType, AssetFileType, MaterialSource } from '@/types'

const TYPE_LABELS: Record<AssetCatalogType, string> = {
  character: '角色',
  scene: '场景',
  prop: '道具',
  costume: '服装',
  effect: '特效',
  reference: '参考',
  video: '视频',
  audio: '声音',
}

const FILE_TYPE_LABELS: Record<AssetFileType, string> = {
  image: '图片',
  video: '视频',
  audio: '声音',
  model: '模型',
  texture: '贴图',
  reference: '参考',
  other: '其他',
}

const tabs: Array<{ value: AssetCatalogType; label: string }> = [
  { value: 'character', label: '角色' },
  { value: 'scene', label: '场景' },
  { value: 'prop', label: '道具' },
  { value: 'reference', label: '参考' },
  { value: 'costume', label: '服装' },
  { value: 'effect', label: '特效' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '声音' },
]

const props = defineProps<{
  catalogAssets: AssetCatalogEntity[]
  readonly?: boolean
  canManageAssets?: boolean
}>()

const emit = defineEmits<{
  assign: [material: MaterialSource]
  refresh: []
}>()

const activeType = ref<AssetCatalogType>('character')
const keyword = ref('')
const PAGE_SIZE = 36
const visibleLimit = ref(PAGE_SIZE)
const uploadEntityId = ref('')
const newEntityName = ref('')
const uploadError = ref('')
const uploadMessage = ref('')
const uploading = ref(false)
const dragOver = ref(false)
const uploadOpen = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const entitiesByActiveType = computed(() => props.catalogAssets.filter((entity) => entity.type === activeType.value))

const filteredEntities = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return props.catalogAssets
    .filter((entity) => entity.type === activeType.value)
    .filter((entity) => {
      if (!q) return true
      return [
        entity.display_name,
        entity.description,
        ...entity.aliases.map((item) => item.alias),
        ...entity.variants.flatMap((item) => [item.name, item.description, ...item.tags]),
        ...entity.files.map((item) => item.display_name),
      ].some((value) => value.toLowerCase().includes(q))
    })
})

const visibleFileCards = computed(() => (
  filteredEntities.value.flatMap((entity) => (
    visibleFiles(entity).map((file) => ({ entity, file }))
  ))
))

const pagedVisibleFileCards = computed(() => visibleFileCards.value.slice(0, visibleLimit.value))

const assignableFiles = computed(() => props.catalogAssets.flatMap((entity) => entity.files).filter(canAssignFile))

watch(activeType, () => {
  uploadEntityId.value = ''
  uploadError.value = ''
  uploadMessage.value = ''
  visibleLimit.value = PAGE_SIZE
})

watch(keyword, () => {
  visibleLimit.value = PAGE_SIZE
})

function typeLabel(type: AssetCatalogType) {
  return TYPE_LABELS[type] ?? type
}

function fileTypeLabel(type: AssetFileType) {
  return FILE_TYPE_LABELS[type] ?? type
}

function normalizeName(value?: string) {
  return (value ?? '').trim().toLowerCase()
}

function assetCardTitle(item: { entity: AssetCatalogEntity; file: AssetCatalogFile }) {
  return item.entity.display_name || item.file.display_name || '未命名资产'
}

function assetCardSubtitle(item: { entity: AssetCatalogEntity; file: AssetCatalogFile }) {
  const fileName = item.file.display_name?.trim()
  // 中文说明：文件名和资产名一样时不重复展示，避免卡片上看起来像两个名字。
  if (!fileName || normalizeName(fileName) === normalizeName(item.entity.display_name)) return ''
  return fileName
}

function visibleFiles(entity: AssetCatalogEntity) {
  return entity.files.filter((file) => {
    const q = keyword.value.trim().toLowerCase()
    if (!q) return true
    return `${file.display_name} ${file.original_name} ${file.note}`.toLowerCase().includes(q) ||
      entity.display_name.toLowerCase().includes(q)
  })
}

function canPreviewFile(file: AssetCatalogFile) {
  return file.file_type === 'image' || file.file_type === 'reference'
}

function canAssignFile(file: AssetCatalogFile) {
  return canPreviewFile(file) && Boolean(file.public_url)
}

function filePreviewUrl(file: AssetCatalogFile) {
  return file.thumbnail_url || file.public_url || ''
}

function buildMaterial(fileId: string): MaterialSource {
  return { kind: 'asset-catalog-file', file_id: fileId }
}

function buildDragPayload(fileId: string) {
  return JSON.stringify(buildMaterial(fileId))
}

function assignFile(file: AssetCatalogFile) {
  if (props.readonly || !canAssignFile(file)) return
  emit('assign', buildMaterial(file.id))
}

function handleDragStart(event: DragEvent, file: AssetCatalogFile) {
  if (props.readonly || !canAssignFile(file)) return
  const payload = buildDragPayload(file.id)
  event.dataTransfer?.setData('application/storyboard-material', payload)
  event.dataTransfer?.setData('text/plain', payload)
  event.dataTransfer!.effectAllowed = 'copy'
}

function inferFileType(file: File): AssetFileType {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  return 'reference'
}

async function ensureUploadEntity() {
  if (uploadEntityId.value) {
    const existing = props.catalogAssets.find((entity) => entity.id === uploadEntityId.value)
    if (existing) return existing
  }
  const displayName = newEntityName.value.trim()
  if (!displayName) {
    throw new Error('请选择已有资产，或输入新资产名')
  }
  return assetCatalogApi.createEntity({
    type: activeType.value,
    display_name: displayName,
    description: '从单镜头精修页上传到生产资产库。',
  })
}

async function uploadFiles(files: FileList | File[]) {
  if (!props.canManageAssets) return
  uploadError.value = ''
  uploadMessage.value = ''
  uploading.value = true
  try {
    const entity = await ensureUploadEntity()
    let count = 0
    for (const file of Array.from(files)) {
      await assetCatalogApi.uploadFile({
        entity_id: entity.id,
        file_type: inferFileType(file),
        file,
        display_name: file.name,
        note: '从单镜头精修页上传。',
      })
      count += 1
    }
    uploadMessage.value = `已上传 ${count} 个文件到 ${entity.display_name}`
    newEntityName.value = ''
    uploadEntityId.value = entity.id
    emit('refresh')
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : '上传失败'
  } finally {
    uploading.value = false
    dragOver.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

function handleDrop(event: DragEvent) {
  const files = event.dataTransfer?.files
  if (files?.length) void uploadFiles(files)
}

function handleFileSelect(event: Event) {
  const files = (event.target as HTMLInputElement).files
  if (files?.length) void uploadFiles(files)
}
</script>
