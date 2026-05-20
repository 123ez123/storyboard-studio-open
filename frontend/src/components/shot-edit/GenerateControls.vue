<template>
  <div class="space-y-3">
    <div class="label">图像生成</div>

    <div>
      <label class="label">生成模型</label>
      <div class="grid grid-cols-2 gap-1.5">
        <button
          v-for="m in MODELS"
          :key="m.value"
          class="text-left px-2.5 py-2 rounded-lg border transition-all"
          :class="model === m.value
            ? 'border-brand-500/60 text-brand-400 bg-brand-50'
            : 'border-line text-ink-muted hover:border-line-hover hover:text-ink-secondary'"
          :disabled="readonly"
          @click="selectModel(m.value)"
        >
          <div class="text-xs font-medium">{{ m.label }}</div>
          <div class="text-[10px] text-ink-muted">{{ m.desc }}</div>
        </button>
      </div>
    </div>

    <div>
      <label class="label">分辨率</label>
      <template v-if="usesAspectResolution">
        <div class="space-y-2">
          <select v-model="selectedImageSize" class="input text-sm w-full" :disabled="readonly">
            <option v-for="opt in NANO_RESOLUTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
          <select v-model="selectedAspectRatio" class="input text-sm w-full" :disabled="readonly">
            <option v-for="opt in ASPECT_RATIOS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </div>
      </template>
      <template v-else-if="usesGptSize">
        <select v-model="selectedSize" class="input text-sm w-full" :disabled="readonly">
          <option v-for="opt in GPT_SIZES" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </template>
      <template v-else-if="usesRunningHubG15Size">
        <select v-model="selectedRhG15Size" class="input text-sm w-full" :disabled="readonly">
          <option v-for="opt in RH_G15_SIZES" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </template>
      <template v-else>
        <select v-model="selectedAspectRatio" class="input text-sm w-full" :disabled="readonly">
          <option v-for="opt in ASPECT_RATIOS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </template>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between text-xs text-ink-muted">
        <span>图生图素材</span>
        <button
          class="text-brand-400 hover:text-brand-300"
          :disabled="readonly || !materials.length"
          @click="clearMaterials"
        >
          清空
        </button>
      </div>

      <div
        class="rounded-xl border border-dashed p-3 transition-all"
        :class="readonly ? 'border-line bg-bg-elevated opacity-70' : isDropActive ? 'border-brand-500 bg-brand-50' : 'border-line bg-bg-elevated'"
        @click="activateImageSlot"
        @dragover.prevent="handleDragOver"
        @dragleave="isDropActive = false"
        @drop.prevent="handleDrop"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs text-ink-muted">{{ readonly ? '只读模式，不能投放素材' : activeSlot === 'image-materials' ? '已激活，点击左侧资产即可投放' : '点击激活后，可从左侧或版本历史投放' }}</span>
          <span v-if="activeSlot === 'image-materials'" class="px-2 py-0.5 rounded-full bg-brand-500/15 text-[10px] text-brand-300">当前槽位</span>
        </div>

        <div v-if="materials.length > 0" class="space-y-2">
          <div
            v-for="(material, index) in materials"
            :key="buildMaterialKey(material, index)"
            class="flex items-center gap-3 rounded-lg border border-line bg-bg-base p-2"
          >
            <img :src="getMaterialPreview(material) || ''" alt="material" class="w-14 h-14 rounded object-cover bg-bg-elevated" />
            <div class="min-w-0 flex-1">
              <div class="text-sm text-ink-primary truncate">{{ getMaterialTitle(material) }}</div>
              <div class="text-xs text-ink-muted">{{ getMaterialMeta(material) }}</div>
            </div>
            <button class="text-xs text-ink-muted hover:text-danger disabled:opacity-40 disabled:hover:text-ink-muted" :disabled="readonly" @click.stop="removeMaterial(index)">移除</button>
          </div>
        </div>
        <div v-else class="py-4 text-center text-sm text-ink-muted">
          暂无素材，支持项目资产和当前镜头图片版本
        </div>
      </div>
    </div>

    <button
      class="w-full btn-primary flex items-center justify-center gap-2"
      :disabled="readonly || loading"
      @click="handleGenerate"
    >
      <svg v-if="loading" class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
      </svg>
      <span>{{ readonly ? '只读不可生成' : loading ? '生成中...' : '重新生成' }}</span>
    </button>

    <div v-if="error" class="text-xs text-danger bg-danger-bg border border-danger/20 px-3 py-2 rounded-lg">
      {{ error }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import type { AssetCatalogEntity, MaterialSource, RefAsset, Shot } from '@/types'

type SupportedModel =
  | 'nano-banana'
  | 'gpt-image-2'
  | 'rh-image-x'
  | 'rh-image-x-official'
  | 'rh-image-v2'
  | 'rh-image-v2-official'
  | 'rh-image-pro'
  | 'rh-image-pro-official'
  | 'rh-image-g-2'
  | 'rh-image-g-1.5-official'
type ActiveSlot = 'image-materials' | 'video-start' | 'video-end' | 'video-materials' | null

const MODELS: Array<{ value: SupportedModel; label: string; desc: string }> = [
  { value: 'nano-banana', label: 'Plato Nano', desc: '当前中转·图生图' },
  { value: 'gpt-image-2', label: 'Plato GP2', desc: '当前中转·固定尺寸' },
  { value: 'rh-image-x-official', label: 'RH X 官方', desc: '文生图·稳定' },
  { value: 'rh-image-x', label: 'RH X 低价', desc: '文生图·备用' },
  { value: 'rh-image-v2-official', label: 'RH V2 官方', desc: '图生图·稳定' },
  { value: 'rh-image-v2', label: 'RH V2 低价', desc: '图生图·备用' },
  { value: 'rh-image-pro-official', label: 'RH PRO 官方', desc: '图生图·高质' },
  { value: 'rh-image-pro', label: 'RH PRO 低价', desc: '图生图·备用' },
  { value: 'rh-image-g-2', label: 'RH G-2', desc: '图生图·低价' },
  { value: 'rh-image-g-1.5-official', label: 'RH G-1.5', desc: '图生图·官方' },
]

const ASPECT_RATIOS = [
  { value: '1:1', label: '1:1 方形' },
  { value: '3:2', label: '3:2 横屏' },
  { value: '2:3', label: '2:3 竖屏' },
  { value: '4:3', label: '4:3 横屏' },
  { value: '3:4', label: '3:4 竖屏' },
  { value: '5:4', label: '5:4 横屏' },
  { value: '4:5', label: '4:5 竖屏' },
  { value: '16:9', label: '16:9 横屏' },
  { value: '9:16', label: '9:16 竖屏' },
  { value: '21:9', label: '21:9 宽银幕' },
]

const NANO_RESOLUTIONS = [
  { value: '1K', label: '1K 标清' },
  { value: '2K', label: '2K 高清' },
  { value: '4K', label: '4K 超清' },
]

const GPT_SIZES = [
  { value: '1024x1024', label: '1024 × 1024 方形 1:1' },
  { value: '1536x1024', label: '1536 × 1024 横屏 3:2' },
  { value: '1024x1536', label: '1024 × 1536 竖屏 2:3' },
  { value: '2048x2048', label: '2048 × 2048 2K 方形' },
  { value: '2048x1152', label: '2048 × 1152 2K 横屏' },
  { value: '3840x2160', label: '3840 × 2160 4K 横屏' },
  { value: '2160x3840', label: '2160 × 3840 4K 竖屏' },
]

const RH_G15_SIZES = [
  { value: '1024*1024', label: '1024 × 1024 方形' },
  { value: '1536*1024', label: '1536 × 1024 横屏' },
  { value: '1024*1536', label: '1024 × 1536 竖屏' },
]

const props = defineProps<{
  shot: Shot
  assets: RefAsset[]
  catalogAssets: AssetCatalogEntity[]
  activeSlot: ActiveSlot
  readonly?: boolean
}>()

const emit = defineEmits<{
  'activate-slot': [slot: ActiveSlot]
  'update-context': [materials: MaterialSource[]]
}>()

const store = useProjectStore()
const taskStore = useTaskStore()
const model = ref<SupportedModel>('nano-banana')
const submitting = ref(false)
const error = ref('')
const isDropActive = ref(false)

const activeTask = computed(() => taskStore.getTaskByShotId(props.shot.id))
const loading = computed(() => submitting.value || (activeTask.value !== null && (activeTask.value.status === 'pending' || activeTask.value.status === 'running')))

watch(() => activeTask.value?.status, (status) => {
  if (status === 'failed') {
    error.value = activeTask.value?.error || '生成失败'
  } else if (status === 'done') {
    error.value = ''
  }
})

const selectedImageSize = ref<string>('1K')
const selectedAspectRatio = ref<string>('16:9')
const selectedSize = ref<string>('1024x1024')
const selectedRhG15Size = ref<string>('1024*1024')

const materials = computed(() => props.shot.generation_context?.image.materials ?? [])
const usesAspectResolution = computed(() => model.value === 'nano-banana' || [
  'rh-image-v2',
  'rh-image-v2-official',
  'rh-image-pro',
  'rh-image-pro-official',
  'rh-image-g-2',
].includes(model.value))
const usesGptSize = computed(() => model.value === 'gpt-image-2')
const usesRunningHubG15Size = computed(() => model.value === 'rh-image-g-1.5-official')

function selectModel(val: SupportedModel) {
  if (props.readonly) return
  model.value = val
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
  if (material.kind === 'asset') {
    return getAsset(material)?.name ?? '项目资产'
  }
  if (material.kind === 'asset-catalog-file') {
    const item = getCatalogFile(material)
    return item ? `${item.entity.display_name} · ${item.file.display_name}` : '资产库文件'
  }
  return `镜头版本 v${material.version}`
}

function getMaterialMeta(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `资产 · ${asset.type === 'character' ? '人物' : asset.type === 'scene' ? '场景' : '道具'}` : '资产'
  }
  if (material.kind === 'asset-catalog-file') return '资产库绑定'
  return '历史版本图片'
}

function updateMaterials(next: MaterialSource[]) {
  if (props.readonly) return
  emit('update-context', next)
}

function removeMaterial(index: number) {
  updateMaterials(materials.value.filter((_, itemIndex) => itemIndex !== index))
}

function clearMaterials() {
  updateMaterials([])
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

function handleDragOver() {
  if (props.readonly) return
  activateImageSlot()
  isDropActive.value = true
}

function activateImageSlot() {
  if (props.readonly) return
  emit('activate-slot', 'image-materials')
}

function handleDrop(event: DragEvent) {
  isDropActive.value = false
  if (props.readonly) return
  const raw = event.dataTransfer?.getData('application/storyboard-material') || event.dataTransfer?.getData('text/plain')
  if (!raw) return
  const material = normalizeMaterial(raw)
  if (!material) return
  updateMaterials([...materials.value, material])
}

async function handleGenerate() {
  if (props.readonly) return
  error.value = ''
  submitting.value = true
  try {
    const { referenceIds } = store.buildShotGenerateParams(props.shot)
    await store.generateShotImage(props.shot.id, {
      model: model.value,
      imageSize: usesAspectResolution.value ? selectedImageSize.value : undefined,
      aspectRatio: usesAspectResolution.value || model.value.startsWith('rh-image-x')
        ? (selectedAspectRatio.value as '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9')
        : undefined,
      size: usesGptSize.value ? selectedSize.value : usesRunningHubG15Size.value ? selectedRhG15Size.value : undefined,
      reference_ids: referenceIds,
      materials: materials.value,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '生成失败'
  } finally {
    submitting.value = false
  }
}
</script>
