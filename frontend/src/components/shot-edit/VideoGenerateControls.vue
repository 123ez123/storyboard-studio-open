<template>
  <div class="space-y-3">
    <div class="label">视频生成</div>

    <div>
      <label class="label">描述词（可留空沿用当前镜头）</label>
      <textarea v-model="prompt" rows="3" class="textarea" placeholder="补充视频动作、镜头运动、节奏变化" :disabled="readonly" />
    </div>

    <div>
      <label class="label">生成模式</label>
      <div class="grid grid-cols-2 gap-1.5">
        <button
          v-for="item in MODES"
          :key="item.value"
          class="text-left px-2.5 py-2 rounded-lg border transition-all"
          :class="mode === item.value
            ? 'border-brand-500/60 text-brand-400 bg-brand-50'
            : 'border-line text-ink-muted hover:border-line-hover hover:text-ink-secondary'"
          :disabled="readonly"
          @click="setMode(item.value)"
        >
          <div class="text-xs font-medium">{{ item.label }}</div>
          <div class="text-[10px] text-ink-muted">{{ item.desc }}</div>
        </button>
      </div>
    </div>

    <div>
      <label class="label">视频模型</label>
      <div class="grid grid-cols-2 gap-1.5">
        <button
          v-for="item in MODELS"
          :key="item.value"
          class="text-left px-2.5 py-2 rounded-lg border transition-all"
          :class="model === item.value
            ? 'border-brand-500/60 text-brand-400 bg-brand-50'
            : 'border-line text-ink-muted hover:border-line-hover hover:text-ink-secondary'"
          :disabled="readonly"
          @click="setModel(item.value)"
        >
          <div class="text-xs font-medium">{{ item.label }}</div>
          <div class="text-[10px] text-ink-muted">{{ item.desc }}</div>
        </button>
      </div>
    </div>

    <div>
      <label class="label">画面比例</label>
      <div class="grid grid-cols-3 gap-1.5">
        <button
          v-for="item in ASPECT_RATIOS"
          :key="item.value"
          class="text-center px-2 py-2 rounded-lg border text-xs transition-all"
          :class="aspectRatio === item.value
            ? 'border-brand-500/60 text-brand-400 bg-brand-50'
            : 'border-line text-ink-muted hover:border-line-hover hover:text-ink-secondary'"
          :disabled="readonly"
          @click="setAspectRatio(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>

    <div>
      <label class="label">时长（秒）</label>
      <div class="grid grid-cols-4 gap-1.5">
        <button
          v-for="item in DURATIONS"
          :key="item"
          class="text-center px-2 py-2 rounded-lg border text-xs transition-all"
          :class="duration === item
            ? 'border-brand-500/60 text-brand-400 bg-brand-50'
            : 'border-line text-ink-muted hover:border-line-hover hover:text-ink-secondary'"
          :disabled="readonly"
          @click="setDuration(item)"
        >
          {{ item }}s
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between text-xs text-ink-muted">
        <span>起始素材</span>
        <span>{{ startLabel }}</span>
      </div>
      <div
        class="rounded-xl border border-dashed p-3 transition-all"
        :class="readonly ? 'border-line bg-bg-elevated opacity-70' : startDropActive ? 'border-brand-500 bg-brand-50' : 'border-line bg-bg-elevated'"
        @click="activateSlot('video-start')"
        @dragover.prevent="handleSlotDragOver('video-start')"
        @dragleave="startDropActive = false"
        @drop.prevent="handleSlotDrop($event, 'video-start')"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs text-ink-muted">{{ readonly ? '只读模式，不能选择素材' : activeSlot === 'video-start' ? '已激活，可点击资产或拖拽图片版本' : '点击激活，支持资产或图片版本' }}</span>
          <span v-if="activeSlot === 'video-start'" class="px-2 py-0.5 rounded-full bg-brand-500/15 text-[10px] text-brand-300">当前槽位</span>
        </div>
        <div v-if="startMaterial" class="flex items-center gap-3 rounded-lg border border-line bg-bg-base p-2">
          <img :src="getMaterialPreview(startMaterial) || ''" alt="start" class="w-16 h-16 rounded object-cover bg-bg-elevated" />
          <div class="min-w-0 flex-1">
            <div class="text-sm text-ink-primary truncate">{{ getMaterialTitle(startMaterial) }}</div>
            <div class="text-xs text-ink-muted">{{ getMaterialMeta(startMaterial) }}</div>
          </div>
          <button class="text-xs text-ink-muted hover:text-danger disabled:opacity-40 disabled:hover:text-ink-muted" :disabled="readonly" @click.stop="updateStart(undefined)">移除</button>
        </div>
        <div v-else class="py-4 text-center text-sm text-ink-muted">拖入项目资产，或从下方版本历史拖入图片版本</div>
      </div>
    </div>

    <div v-if="mode === 'first-last-frame'" class="space-y-2">
      <div class="flex items-center justify-between text-xs text-ink-muted">
        <span>尾帧素材</span>
        <span>{{ endLabel }}</span>
      </div>
      <div
        class="rounded-xl border border-dashed p-3 transition-all"
        :class="readonly ? 'border-line bg-bg-elevated opacity-70' : endDropActive ? 'border-brand-500 bg-brand-50' : 'border-line bg-bg-elevated'"
        @click="activateSlot('video-end')"
        @dragover.prevent="handleSlotDragOver('video-end')"
        @dragleave="endDropActive = false"
        @drop.prevent="handleSlotDrop($event, 'video-end')"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs text-ink-muted">{{ readonly ? '只读模式，不能选择素材' : activeSlot === 'video-end' ? '已激活，可点击资产或拖拽图片版本' : '点击激活，支持资产或图片版本' }}</span>
          <span v-if="activeSlot === 'video-end'" class="px-2 py-0.5 rounded-full bg-brand-500/15 text-[10px] text-brand-300">当前槽位</span>
        </div>
        <div v-if="endMaterial" class="flex items-center gap-3 rounded-lg border border-line bg-bg-base p-2">
          <img :src="getMaterialPreview(endMaterial) || ''" alt="end" class="w-16 h-16 rounded object-cover bg-bg-elevated" />
          <div class="min-w-0 flex-1">
            <div class="text-sm text-ink-primary truncate">{{ getMaterialTitle(endMaterial) }}</div>
            <div class="text-xs text-ink-muted">{{ getMaterialMeta(endMaterial) }}</div>
          </div>
          <button class="text-xs text-ink-muted hover:text-danger disabled:opacity-40 disabled:hover:text-ink-muted" :disabled="readonly" @click.stop="updateEnd(undefined)">移除</button>
        </div>
        <div v-else class="py-4 text-center text-sm text-ink-muted">首尾帧模式下需要第二张素材</div>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between text-xs text-ink-muted">
        <span>附加参考素材</span>
        <button class="text-brand-400 hover:text-brand-300 disabled:opacity-40" :disabled="readonly || !extraMaterials.length" @click="clearExtraMaterials">清空</button>
      </div>
      <div
        class="rounded-xl border border-dashed p-3 transition-all"
        :class="readonly ? 'border-line bg-bg-elevated opacity-70' : extraDropActive ? 'border-brand-500 bg-brand-50' : 'border-line bg-bg-elevated'"
        @click="activateSlot('video-materials')"
        @dragover.prevent="handleSlotDragOver('video-materials')"
        @dragleave="extraDropActive = false"
        @drop.prevent="handleSlotDrop($event, 'video-materials')"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs text-ink-muted">{{ readonly ? '只读模式，不能投放素材' : activeSlot === 'video-materials' ? '已激活，可继续投放多张素材' : '点击激活后，可连续投放资产和图片版本' }}</span>
          <span v-if="activeSlot === 'video-materials'" class="px-2 py-0.5 rounded-full bg-brand-500/15 text-[10px] text-brand-300">当前槽位</span>
        </div>
        <div v-if="extraMaterials.length > 0" class="space-y-2">
          <div
            v-for="(material, index) in extraMaterials"
            :key="buildMaterialKey(material, index)"
            class="flex items-center gap-3 rounded-lg border border-line bg-bg-base p-2"
          >
            <img :src="getMaterialPreview(material) || ''" alt="extra" class="w-14 h-14 rounded object-cover bg-bg-elevated" />
            <div class="min-w-0 flex-1">
              <div class="text-sm text-ink-primary truncate">{{ getMaterialTitle(material) }}</div>
              <div class="text-xs text-ink-muted">{{ getMaterialMeta(material) }}</div>
            </div>
            <button class="text-xs text-ink-muted hover:text-danger disabled:opacity-40 disabled:hover:text-ink-muted" :disabled="readonly" @click.stop="removeExtraMaterial(index)">移除</button>
          </div>
        </div>
        <div v-else class="py-4 text-center text-sm text-ink-muted">可选，用于补充风格或构图参考</div>
      </div>
    </div>

    <div class="space-y-2">
      <div class="text-xs text-ink-muted flex items-center justify-between">
        <span>当前镜头图片版本</span>
        <span>{{ imageVersions.length }} 个</span>
      </div>
      <div v-if="imageVersions.length > 0" class="grid grid-cols-3 gap-2 max-h-48 overflow-y-auto">
        <button
          v-for="ver in imageVersions"
          :key="ver.version"
          class="relative rounded-lg overflow-hidden border border-line transition-all aspect-square"
          :class="readonly ? 'opacity-70 cursor-default' : 'hover:border-line-hover'"
          :disabled="readonly"
          @click="assignVersionByClick(ver.version)"
        >
          <img :src="store.getVersionAssetUrl(props.shot, ver.version) || ''" :alt="`v${ver.version}`" class="w-full h-full object-cover" />
          <div class="absolute bottom-0 left-0 right-0 bg-black/60 px-1 py-0.5 text-[10px] text-white/80 font-mono">
            v{{ ver.version }}
          </div>
        </button>
      </div>
      <p v-else class="text-xs text-ink-muted">请先生成或上传图片版本</p>
    </div>

    <button
      class="w-full btn-primary flex items-center justify-center gap-2"
      :disabled="readonly || loading || !canGenerate"
      @click="handleGenerate"
    >
      <svg v-if="loading" class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
      </svg>
      <span>{{ readonly ? '只读不可生成' : loading ? '已入队...' : '生成视频' }}</span>
    </button>

    <div v-if="error" class="text-xs text-danger bg-danger-bg border border-danger/20 px-3 py-2 rounded-lg">
      {{ error }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import type { AssetCatalogEntity, MaterialSource, RefAsset, Shot } from '@/types'
import type { VideoAspectRatio, VideoGenerateMode, VideoGenerateModel } from '@/api/shots'

type ActiveSlot = 'image-materials' | 'video-start' | 'video-end' | 'video-materials' | null

const MODES: Array<{ value: VideoGenerateMode; label: string; desc: string }> = [
  { value: 'single-frame', label: '单帧生成', desc: '从一张图延展成视频' },
  { value: 'first-last-frame', label: '首尾帧生成', desc: '指定开头和结尾过渡' },
]

const MODELS: Array<{ value: VideoGenerateModel; label: string; desc: string }> = [
  { value: 'runninghub_seedance_fast', label: 'RH Seedance Fast', desc: 'RunningHub·速度优先' },
  { value: 'runninghub_seedance', label: 'RH Seedance 2.0', desc: 'RunningHub·质量优先' },
  { value: 'seedance', label: 'Seedance 2.0', desc: '动势自然·首版默认' },
  { value: 'kling', label: '可灵', desc: '镜头语言成熟' },
  { value: 'vidu', label: 'Vidu', desc: '速度较快' },
  { value: 'hailuo', label: '海螺', desc: '适合表演感' },
  { value: 'ltx_studio', label: 'LTX Studio', desc: '更适合可控实验' },
]

const ASPECT_RATIOS: Array<{ value: VideoAspectRatio; label: string }> = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '21:9', label: '21:9' },
]

const DURATIONS = [4, 5, 8, 10]

const props = defineProps<{
  shot: Shot
  assets: RefAsset[]
  catalogAssets: AssetCatalogEntity[]
  activeSlot: ActiveSlot
  readonly?: boolean
}>()

const emit = defineEmits<{
  'activate-slot': [slot: ActiveSlot]
  'update-start': [material: MaterialSource | undefined]
  'update-end': [material: MaterialSource | undefined]
  'update-materials': [materials: MaterialSource[]]
}>()

const store = useProjectStore()
const mode = ref<VideoGenerateMode>('single-frame')
const model = ref<VideoGenerateModel>('runninghub_seedance_fast')
const aspectRatio = ref<VideoAspectRatio>('16:9')
const duration = ref(5)
const prompt = ref('')
const loading = ref(false)
const error = ref('')
const startDropActive = ref(false)
const endDropActive = ref(false)
const extraDropActive = ref(false)

const imageVersions = computed(() =>
  [...props.shot.versions]
    .filter((item) => (item.media_type ?? 'image') === 'image')
    .reverse()
)

const startMaterial = computed(() => props.shot.generation_context?.video.start)
const endMaterial = computed(() => props.shot.generation_context?.video.end)
const extraMaterials = computed(() => props.shot.generation_context?.video.materials ?? [])

const canGenerate = computed(() => {
  if (!startMaterial.value) return false
  if (mode.value === 'first-last-frame') {
    return !!endMaterial.value && !isSameMaterial(startMaterial.value, endMaterial.value)
  }
  return true
})

const startLabel = computed(() => startMaterial.value ? getMaterialShortLabel(startMaterial.value) : '未选择')
const endLabel = computed(() => endMaterial.value ? getMaterialShortLabel(endMaterial.value) : '未选择')

function setMode(value: VideoGenerateMode) {
  if (props.readonly) return
  mode.value = value
}

function setModel(value: VideoGenerateModel) {
  if (props.readonly) return
  model.value = value
}

function setAspectRatio(value: VideoAspectRatio) {
  if (props.readonly) return
  aspectRatio.value = value
}

function setDuration(value: number) {
  if (props.readonly) return
  duration.value = value
}

function buildMaterialKey(material: MaterialSource, index: number) {
  if (material.kind === 'asset') return `asset-${material.asset_id}-${index}`
  if (material.kind === 'asset-catalog-file') return `catalog-${material.file_id}-${index}`
  return `version-${material.version}-${index}`
}

function getAsset(material: MaterialSource) {
  return material.kind === 'asset' ? props.assets.find((item) => item.id === material.asset_id) ?? null : null
}

function getCatalogFile(material: MaterialSource) {
  if (material.kind !== 'asset-catalog-file') return null
  for (const entity of props.catalogAssets) {
    const file = entity.files.find((item) => item.id === material.file_id)
    if (file) return { entity, file }
  }
  return null
}

function getMaterialPreview(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `/images/refs/${asset.filename}` : null
  }
  if (material.kind === 'asset-catalog-file') {
    return getCatalogFile(material)?.file.public_url ?? null
  }
  return store.getVersionAssetUrl(props.shot, material.version)
}

function getMaterialTitle(material: MaterialSource) {
  if (material.kind === 'asset') return getAsset(material)?.name ?? '项目资产'
  if (material.kind === 'asset-catalog-file') {
    const item = getCatalogFile(material)
    return item ? `${item.entity.display_name} · ${item.file.display_name}` : '资产库文件'
  }
  return `镜头版本 v${material.version}`
}

function getMaterialShortLabel(material: MaterialSource) {
  if (material.kind === 'asset') return `资产 · ${getAsset(material)?.name ?? material.asset_id}`
  if (material.kind === 'asset-catalog-file') return `资产库 · ${getCatalogFile(material)?.entity.display_name ?? material.file_id}`
  return `版本 · v${material.version}`
}

function getMaterialMeta(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `资产 · ${asset.type === 'character' ? '人物' : asset.type === 'scene' ? '场景' : '道具'}` : '资产'
  }
  if (material.kind === 'asset-catalog-file') return '资产库绑定'
  return '历史版本图片'
}

function isSameMaterial(left: MaterialSource, right: MaterialSource) {
  if (left.kind !== right.kind) return false
  if (left.kind === 'asset' && right.kind === 'asset') {
    return left.asset_id === right.asset_id
  }
  if (left.kind === 'shot-version' && right.kind === 'shot-version') {
    return left.version === right.version
  }
  if (left.kind === 'asset-catalog-file' && right.kind === 'asset-catalog-file') {
    return left.file_id === right.file_id
  }
  return false
}

function normalizeMaterial(raw: string): MaterialSource | null {
  try {
    const parsed = JSON.parse(raw) as MaterialSource & { media_type?: string }
    if (parsed.kind === 'asset' && 'asset_id' in parsed) return { kind: 'asset', asset_id: parsed.asset_id }
    if (parsed.kind === 'asset-catalog-file' && 'file_id' in parsed) return { kind: 'asset-catalog-file', file_id: parsed.file_id }
    if (parsed.kind === 'shot-version' && 'version' in parsed && parsed.media_type !== 'video') {
      return { kind: 'shot-version', version: parsed.version }
    }
  } catch {
  }
  return null
}

function updateStart(material: MaterialSource | undefined) {
  if (props.readonly) return
  emit('update-start', material)
}

function updateEnd(material: MaterialSource | undefined) {
  if (props.readonly) return
  emit('update-end', material)
}

function updateExtraMaterials(materials: MaterialSource[]) {
  if (props.readonly) return
  emit('update-materials', materials)
}

function removeExtraMaterial(index: number) {
  updateExtraMaterials(extraMaterials.value.filter((_, itemIndex) => itemIndex !== index))
}

function clearExtraMaterials() {
  updateExtraMaterials([])
}

function activateSlot(slot: Exclude<ActiveSlot, null>) {
  if (props.readonly) return
  emit('activate-slot', slot)
}

function handleSlotDragOver(slot: Exclude<ActiveSlot, null>) {
  if (props.readonly) return
  activateSlot(slot)
  if (slot === 'video-start') startDropActive.value = true
  if (slot === 'video-end') endDropActive.value = true
  if (slot === 'video-materials') extraDropActive.value = true
}

function handleSlotDrop(event: DragEvent, slot: Exclude<ActiveSlot, null>) {
  startDropActive.value = false
  endDropActive.value = false
  extraDropActive.value = false
  if (props.readonly) return
  const raw = event.dataTransfer?.getData('application/storyboard-material') || event.dataTransfer?.getData('text/plain')
  if (!raw) return
  const material = normalizeMaterial(raw)
  if (!material) return
  if (slot === 'video-start') updateStart(material)
  if (slot === 'video-end') updateEnd(material)
  if (slot === 'video-materials') updateExtraMaterials([...extraMaterials.value, material])
}

function assignVersionByClick(version: number) {
  if (props.readonly) return
  const material: MaterialSource = { kind: 'shot-version', version }
  if (props.activeSlot === 'video-start') {
    updateStart(material)
    return
  }
  if (props.activeSlot === 'video-end') {
    updateEnd(material)
    return
  }
  updateExtraMaterials([...extraMaterials.value, material])
}

async function handleGenerate() {
  if (props.readonly) return
  if (!startMaterial.value) return
  if (mode.value === 'first-last-frame' && !endMaterial.value) return

  loading.value = true
  error.value = ''
  try {
    await store.generateShotVideo(props.shot.id, {
      model: model.value,
      mode: mode.value,
      prompt: prompt.value || undefined,
      start_material: startMaterial.value,
      end_material: mode.value === 'first-last-frame' ? endMaterial.value : undefined,
      materials: extraMaterials.value,
      duration: duration.value,
      aspect_ratio: aspectRatio.value,
    })
    prompt.value = ''
  } catch (err) {
    error.value = err instanceof Error ? err.message : '视频生成失败'
  } finally {
    loading.value = false
  }
}
</script>
