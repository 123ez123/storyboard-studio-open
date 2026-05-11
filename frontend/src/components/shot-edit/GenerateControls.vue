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
          @click="selectModel(m.value)"
        >
          <div class="text-xs font-medium">{{ m.label }}</div>
          <div class="text-[10px] text-ink-muted">{{ m.desc }}</div>
        </button>
      </div>
    </div>

    <div>
      <label class="label">分辨率</label>
      <div class="grid grid-cols-2 gap-1.5">
        <button
          v-for="res in currentResolutions"
          :key="res.key"
          class="text-left px-2.5 py-1.5 rounded-lg border transition-all"
          :class="selectedRes.key === res.key
            ? 'border-brand-500/60 text-brand-400 bg-brand-50'
            : 'border-line text-ink-muted hover:border-line-hover hover:text-ink-secondary'"
          @click="selectedRes = res"
        >
          <div class="text-xs font-medium">{{ res.label }}</div>
          <div class="text-[10px] text-ink-muted font-mono">{{ res.desc }}</div>
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between text-xs text-ink-muted">
        <span>图生图素材</span>
        <button
          class="text-brand-400 hover:text-brand-300"
          :disabled="!materials.length"
          @click="clearMaterials"
        >
          清空
        </button>
      </div>

      <div
        class="rounded-xl border border-dashed p-3 transition-all"
        :class="isDropActive ? 'border-brand-500 bg-brand-50' : 'border-line bg-bg-elevated'"
        @click="emit('activate-slot', 'image-materials')"
        @dragover.prevent="handleDragOver"
        @dragleave="isDropActive = false"
        @drop.prevent="handleDrop"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs text-ink-muted">{{ activeSlot === 'image-materials' ? '已激活，点击左侧资产即可投放' : '点击激活后，可从左侧或版本历史投放' }}</span>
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
            <button class="text-xs text-ink-muted hover:text-danger" @click.stop="removeMaterial(index)">移除</button>
          </div>
        </div>
        <div v-else class="py-4 text-center text-sm text-ink-muted">
          暂无素材，支持项目资产和当前镜头图片版本
        </div>
      </div>
    </div>

    <button
      class="w-full btn-primary flex items-center justify-center gap-2"
      :disabled="loading"
      @click="handleGenerate"
    >
      <svg v-if="loading" class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
      </svg>
      <span>{{ loading ? '生成中...' : '重新生成' }}</span>
    </button>

    <div v-if="error" class="text-xs text-danger bg-danger-bg border border-danger/20 px-3 py-2 rounded-lg">
      {{ error }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import type { MaterialSource, RefAsset, Shot } from '@/types'

type SupportedModel = 'nano-banana' | 'gpt-image-2'
type AspectRatio = '16:9' | '1:1' | '9:16'
type ActiveSlot = 'image-materials' | 'video-start' | 'video-end' | 'video-materials' | null

interface ResOption {
  key: string
  label: string
  desc: string
  width?: number
  height?: number
  size?: string
  imageSize?: string
  aspectRatio?: AspectRatio
}

const MODELS: Array<{ value: SupportedModel; label: string; desc: string }> = [
  { value: 'nano-banana', label: 'Nano Banana', desc: '速度快·适合分镜草图' },
  { value: 'gpt-image-2', label: 'GP Image 2', desc: '细节强·支持固定尺寸' },
]

const GPT_RESOLUTIONS: ResOption[] = [
  { key: 'gpt-1:1', size: '1024x1024', width: 1024, height: 1024, label: '方形 1:1', desc: '1024 × 1024' },
  { key: 'gpt-16:9', size: '1792x1024', width: 1792, height: 1024, label: '横屏 16:9', desc: '1792 × 1024' },
  { key: 'gpt-9:16', size: '1024x1792', width: 1024, height: 1792, label: '竖屏 9:16', desc: '1024 × 1792' },
]

const NANO_RESOLUTIONS: ResOption[] = [
  { key: 'nano-1k-16:9', imageSize: '1K', aspectRatio: '16:9', width: 1536, height: 1024, label: '横屏 1K', desc: '1536 × 1024 · 16:9' },
  { key: 'nano-1k-1:1', imageSize: '1K', aspectRatio: '1:1', width: 1024, height: 1024, label: '方形 1K', desc: '1024 × 1024 · 1:1' },
  { key: 'nano-1k-9:16', imageSize: '1K', aspectRatio: '9:16', width: 1024, height: 1536, label: '竖屏 1K', desc: '1024 × 1536 · 9:16' },
  { key: 'nano-2k-16:9', imageSize: '2K', aspectRatio: '16:9', width: 3072, height: 2048, label: '横屏 2K', desc: '3072 × 2048 · 16:9' },
  { key: 'nano-2k-1:1', imageSize: '2K', aspectRatio: '1:1', width: 2048, height: 2048, label: '方形 2K', desc: '2048 × 2048 · 1:1' },
  { key: 'nano-2k-9:16', imageSize: '2K', aspectRatio: '9:16', width: 2048, height: 3072, label: '竖屏 2K', desc: '2048 × 3072 · 9:16' },
]

const props = defineProps<{
  shot: Shot
  assets: RefAsset[]
  activeSlot: ActiveSlot
}>()

const emit = defineEmits<{
  'activate-slot': [slot: ActiveSlot]
  'update-context': [materials: MaterialSource[]]
}>()

const store = useProjectStore()
const model = ref<SupportedModel>('nano-banana')
const loading = ref(false)
const error = ref('')
const isDropActive = ref(false)

const currentResolutions = computed(() =>
  model.value === 'gpt-image-2' ? GPT_RESOLUTIONS : NANO_RESOLUTIONS
)

const selectedRes = ref<ResOption>(NANO_RESOLUTIONS[0])

const materials = computed(() => props.shot.generation_context?.image.materials ?? [])

watch(currentResolutions, (value) => {
  if (!value.some((item) => item.key === selectedRes.value.key)) {
    selectedRes.value = value[0]
  }
})

function selectModel(val: SupportedModel) {
  model.value = val
  selectedRes.value = currentResolutions.value[0]
}

function buildMaterialKey(material: MaterialSource, index: number) {
  return material.kind === 'asset' ? `asset-${material.asset_id}-${index}` : `version-${material.version}-${index}`
}

function getAsset(material: MaterialSource) {
  return material.kind === 'asset' ? props.assets.find((item) => item.id === material.asset_id) ?? null : null
}

function getMaterialPreview(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `/images/refs/${asset.filename}` : null
  }
  return store.getVersionAssetUrl(props.shot, material.version)
}

function getMaterialTitle(material: MaterialSource) {
  if (material.kind === 'asset') {
    return getAsset(material)?.name ?? '项目资产'
  }
  return `镜头版本 v${material.version}`
}

function getMaterialMeta(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `资产 · ${asset.type === 'character' ? '人物' : asset.type === 'scene' ? '场景' : '道具'}` : '资产'
  }
  return '历史版本图片'
}

function updateMaterials(next: MaterialSource[]) {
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
    if (parsed.kind === 'shot-version' && 'version' in parsed && parsed.media_type !== 'video') {
      return { kind: 'shot-version', version: parsed.version }
    }
  } catch {
  }
  return null
}

function handleDragOver() {
  emit('activate-slot', 'image-materials')
  isDropActive.value = true
}

function handleDrop(event: DragEvent) {
  isDropActive.value = false
  const raw = event.dataTransfer?.getData('application/storyboard-material') || event.dataTransfer?.getData('text/plain')
  if (!raw) return
  const material = normalizeMaterial(raw)
  if (!material) return
  updateMaterials([...materials.value, material])
}

async function handleGenerate() {
  loading.value = true
  error.value = ''
  try {
    const { referenceIds } = store.buildShotGenerateParams(props.shot)
    await store.generateShotImage(props.shot.id, {
      model: model.value,
      width: selectedRes.value.width,
      height: selectedRes.value.height,
      size: selectedRes.value.size,
      imageSize: selectedRes.value.imageSize,
      aspectRatio: selectedRes.value.aspectRatio,
      reference_ids: referenceIds,
      materials: materials.value,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '生成失败'
  } finally {
    loading.value = false
  }
}
</script>
