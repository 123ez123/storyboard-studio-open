<template>
  <div class="space-y-3">
    <div v-if="showMaterials" class="space-y-2">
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

        <div v-if="materials.length > 0" class="flex flex-wrap gap-2">
          <div
            v-for="(material, index) in materials"
            :key="buildMaterialKey(material, index)"
            class="group relative h-12 w-12 rounded-lg border border-line bg-bg-base p-0.5 text-left transition-colors hover:border-brand-500"
            :title="getMaterialTitle(material)"
          >
            <img
              v-if="getMaterialPreview(material)"
              :src="getMaterialPreview(material) || ''"
              alt="material"
              class="h-full w-full rounded-md object-cover bg-bg-elevated"
            />
            <div v-else class="flex h-full w-full items-center justify-center rounded-md bg-bg-elevated text-xs text-ink-muted">
              图
            </div>
            <button
              type="button"
              class="absolute -right-1.5 -top-1.5 hidden h-5 w-5 rounded-full bg-bg-panel text-xs text-ink-muted shadow-card hover:text-danger disabled:opacity-40 group-hover:block"
              :disabled="readonly"
              @click.stop="removeMaterial(index)"
            >
              ×
            </button>
            <div class="pointer-events-none absolute left-0 top-full z-40 mt-2 hidden w-56 rounded-xl border border-line bg-bg-panel p-2 shadow-2xl group-hover:block">
              <img
                v-if="getMaterialPreview(material)"
                :src="getMaterialPreview(material) || ''"
                alt=""
                class="h-28 w-full rounded-lg object-cover bg-bg-elevated"
              />
              <div v-else class="flex h-28 w-full items-center justify-center rounded-lg bg-bg-elevated text-sm text-ink-muted">
                暂无预览
              </div>
              <div class="mt-2 truncate text-sm font-medium text-ink-primary">{{ getMaterialTitle(material) }}</div>
              <div class="truncate text-xs text-ink-muted">{{ getMaterialMeta(material) }}</div>
            </div>
          </div>
        </div>
        <div v-else class="py-2 text-center text-xs text-ink-muted">
          暂无素材，可点击激活后从左侧资产库投放。
        </div>
      </div>
    </div>

    <template v-if="showGeneration">
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="label">生成模型</label>
          <select v-model="model" class="input text-sm w-full" :disabled="readonly">
            <option v-for="m in MODELS" :key="m.value" :value="m.value">
              {{ m.label }} · {{ m.desc }}
            </option>
          </select>
        </div>
        <div>
          <label class="label">分辨率</label>
          <select v-model="selectedResolutionValue" class="input text-sm w-full" :disabled="readonly">
            <option v-for="opt in resolutionOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </div>
      </div>

      <button
        class="w-full btn-primary flex items-center justify-center gap-2"
        :disabled="readonly || loading"
        @click="handleGenerate"
      >
        <span v-if="loading" class="edit-glass-busy-dot" aria-hidden="true">
          <span />
        </span>
        <span>{{ readonly ? '只读不可生成' : loading ? '生成中...' : '重新生成' }}</span>
      </button>
    </template>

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

const props = withDefaults(defineProps<{
  shot: Shot
  assets: RefAsset[]
  catalogAssets: AssetCatalogEntity[]
  activeSlot: ActiveSlot
  controlsOnly?: 'materials' | 'generation' | 'all'
  readonly?: boolean
}>(), {
  controlsOnly: 'all',
})

const emit = defineEmits<{
  'activate-slot': [slot: ActiveSlot]
  'update-context': [materials: MaterialSource[]]
}>()

const store = useProjectStore()
const taskStore = useTaskStore()
const model = ref<SupportedModel>('rh-image-v2')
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

const selectedImageSize = ref<string>('2K')
const selectedAspectRatio = ref<string>('16:9')
const selectedSize = ref<string>('1024x1024')
const selectedRhG15Size = ref<string>('1024*1024')

const materials = computed(() => props.shot.generation_context?.image.materials ?? [])
const showMaterials = computed(() => props.controlsOnly === 'all' || props.controlsOnly === 'materials')
const showGeneration = computed(() => props.controlsOnly === 'all' || props.controlsOnly === 'generation')
const usesAspectResolution = computed(() => model.value === 'nano-banana' || [
  'rh-image-v2',
  'rh-image-v2-official',
  'rh-image-pro',
  'rh-image-pro-official',
  'rh-image-g-2',
].includes(model.value))
const usesGptSize = computed(() => model.value === 'gpt-image-2')
const usesRunningHubG15Size = computed(() => model.value === 'rh-image-g-1.5-official')

const resolutionOptions = computed(() => {
  if (usesAspectResolution.value) {
    return NANO_RESOLUTIONS.flatMap((size) =>
      ASPECT_RATIOS.map((ratio) => ({
        value: `${size.value}|${ratio.value}`,
        label: `${size.label} · ${ratio.label}`,
      }))
    )
  }
  if (usesGptSize.value) return GPT_SIZES
  if (usesRunningHubG15Size.value) return RH_G15_SIZES
  return ASPECT_RATIOS
})

const selectedResolutionValue = computed({
  get() {
    if (usesAspectResolution.value) return `${selectedImageSize.value}|${selectedAspectRatio.value}`
    if (usesGptSize.value) return selectedSize.value
    if (usesRunningHubG15Size.value) return selectedRhG15Size.value
    return selectedAspectRatio.value
  },
  set(value: string) {
    if (usesAspectResolution.value) {
      const [size, ratio] = value.split('|')
      selectedImageSize.value = size || selectedImageSize.value
      selectedAspectRatio.value = ratio || selectedAspectRatio.value
      return
    }
    if (usesGptSize.value) {
      selectedSize.value = value
      return
    }
    if (usesRunningHubG15Size.value) {
      selectedRhG15Size.value = value
      return
    }
    selectedAspectRatio.value = value
  },
})

function buildMaterialKey(material: MaterialSource, index: number) {
  if (material.kind === 'asset') return `asset-${material.asset_id}-${index}`
  if (material.kind === 'asset-catalog-file') return `catalog-${material.file_id}-${index}`
  if (material.kind === 'nine-grid-version') return `nine-grid-${material.group_id}-${material.version}-${index}`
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
  if (material.kind === 'nine-grid-version') {
    return material.public_url ?? null
  }
  return store.getVersionAssetUrl(props.shot, material.version)
}

function getMaterialTitle(material: MaterialSource) {
  if (material.kind === 'asset') {
    return getAsset(material)?.name ?? '项目资产'
  }
  if (material.kind === 'asset-catalog-file') {
    const item = getCatalogFile(material)
    return item ? (item.entity.display_name || item.file.display_name || '资产库文件') : '资产库文件'
  }
  if (material.kind === 'nine-grid-version') return material.title ?? `九宫格 v${material.version}`
  return `镜头版本 v${material.version}`
}

function getMaterialMeta(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `资产 · ${asset.type === 'character' ? '人物' : asset.type === 'scene' ? '场景' : '道具'}` : '资产'
  }
  if (material.kind === 'asset-catalog-file') {
    const item = getCatalogFile(material)
    const fileName = item?.file.display_name?.trim()
    const entityName = item?.entity.display_name?.trim()
    if (fileName && fileName.toLowerCase() !== (entityName ?? '').toLowerCase()) return `资产库绑定 · ${fileName}`
    return '资产库绑定'
  }
  if (material.kind === 'nine-grid-version') return '九宫格参考'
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
    if (parsed.kind === 'nine-grid-version' && 'group_id' in parsed && 'version' in parsed) {
      return { kind: 'nine-grid-version', group_id: parsed.group_id, version: parsed.version, public_url: parsed.public_url, title: parsed.title }
    }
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
  // 中文说明：新拖入的素材代表当前生成意图，排在前面，避免被旧素材抢走优先级。
  updateMaterials([material, ...materials.value])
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
      generation_source: 'manual',
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '生成失败'
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.edit-glass-busy-dot {
  position: relative;
  display: inline-flex;
  width: 1.25rem;
  height: 0.875rem;
  overflow: hidden;
  border: 1px solid currentColor;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  box-shadow: inset 0 0 10px rgba(255, 255, 255, 0.16);
}

.edit-glass-busy-dot span {
  position: absolute;
  inset: -40% auto -40% -45%;
  width: 70%;
  background: linear-gradient(90deg, transparent, currentColor, transparent);
  opacity: 0.7;
  animation: edit-glass-sweep 1.15s ease-in-out infinite;
}

@keyframes edit-glass-sweep {
  from {
    transform: translateX(0) skewX(-18deg);
  }
  to {
    transform: translateX(210%) skewX(-18deg);
  }
}
</style>
