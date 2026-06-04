<template>
  <div class="space-y-4">
    <div>
      <div class="mb-2 flex items-center justify-between gap-3">
        <label class="label">全局参考图</label>
        <span class="text-xs text-ink-muted">{{ referenceHint }}</span>
      </div>

      <div
        class="rounded-xl border border-dashed p-3 transition-all"
        :class="slotClass('video-materials', materialsDropActive)"
        @click="activateSlot('video-materials')"
        @dragover.prevent="handleSlotDragOver('video-materials')"
        @dragleave="materialsDropActive = false"
        @drop.prevent="handleSlotDrop($event, 'video-materials')"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs text-ink-muted">
            {{ activeSlot === 'video-materials' ? '已激活，点击左侧资产或下方版本即可投放' : '点击激活后，从左侧资产库或下方版本投放' }}
          </span>
          <button
            v-if="globalMaterials.length"
            type="button"
            class="text-xs text-brand-400 hover:text-brand-300 disabled:opacity-40"
            :disabled="readonly"
            @click.stop="clearGlobalMaterials"
          >
            清空
          </button>
        </div>

        <div v-if="globalMaterials.length > 0" class="flex flex-wrap gap-2">
          <div
            v-for="(material, index) in globalMaterials"
            :key="buildMaterialKey(material, index)"
            class="group relative h-16 w-16 rounded-lg border border-line bg-bg-base p-0.5 transition-colors hover:border-brand-500"
            :title="getMaterialTitle(material)"
          >
            <img
              v-if="getMaterialPreview(material)"
              :src="getMaterialPreview(material) || ''"
              :alt="getMaterialTitle(material)"
              class="h-full w-full rounded-md object-cover bg-bg-elevated"
            />
            <div v-else class="flex h-full w-full items-center justify-center rounded-md bg-bg-elevated text-xs text-ink-muted">
              图
            </div>
            <span class="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] text-white/90">{{ index + 1 }}</span>
            <button
              type="button"
              class="absolute -right-1.5 -top-1.5 hidden h-5 w-5 rounded-full bg-bg-panel text-xs text-ink-muted shadow-card hover:text-danger disabled:opacity-40 group-hover:block"
              :disabled="readonly"
              @click.stop="removeGlobalMaterial(index)"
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
          <div
            v-if="globalMaterials.length < referenceLimit"
            class="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-line bg-bg-elevated px-2 text-center text-[10px] text-ink-muted"
          >
            可继续添加
          </div>
        </div>

        <div v-else class="flex min-h-20 items-center justify-center rounded-lg bg-bg-elevated px-3 text-center text-sm text-ink-muted">
          先投放参考图，再写视频提示词
        </div>
      </div>

      <div v-if="overflowMaterials.length" class="mt-2 rounded-lg border border-warning/25 bg-warning-bg px-3 py-2 text-xs text-warning">
        当前模型最多使用 {{ referenceLimit }} 张参考图，已自动只提交前 {{ referenceLimit }} 张。
      </div>

    </div>

    <div>
      <label class="label">视频提示词</label>
      <div class="relative">
        <textarea
          ref="promptInput"
          v-model="prompt"
          rows="5"
          class="textarea"
          placeholder="描述镜头运动、角色动作、节奏、音效。输入 @ 可引用上方参考图"
          :disabled="readonly"
          @input="handlePromptInput"
          @keydown="handlePromptKeydown"
          @scroll="handlePromptScroll"
          @blur="closeMentionLater"
        />
        <div
          v-if="mentionOpen && mentionOptions.length > 0"
          ref="mentionMenu"
          class="fixed z-[160] max-h-80 w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-line bg-bg-panel shadow-2xl"
          :style="mentionMenuStyle"
          @wheel.stop
          @touchmove.stop
        >
          <button
            v-for="option in mentionOptions"
            :key="option.key"
            type="button"
            class="grid w-full grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-3 px-3 py-2 text-left transition-colors"
            :class="option.key === activeMentionKey ? 'bg-brand-50' : 'hover:bg-bg-elevated'"
            @mousedown.prevent="insertMention(option)"
            @click.prevent="insertMention(option)"
          >
            <img
              v-if="option.preview"
              :src="option.preview"
              :alt="option.label"
              class="h-11 w-11 rounded-lg border border-line bg-bg-elevated object-cover"
            />
            <div v-else class="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-bg-elevated text-xs text-ink-muted">
              图
            </div>
            <div class="min-w-0">
              <div class="truncate text-sm text-ink-primary">@{{ option.label }}</div>
              <div class="truncate text-xs text-ink-muted">{{ option.meta }}</div>
            </div>
          </button>
        </div>
      </div>
    </div>

    <div class="grid grid-cols-[1.35fr_0.9fr_0.9fr_0.75fr] gap-1.5">
      <label class="min-w-0">
        <span class="sr-only">视频模型</span>
        <select v-model="model" class="input h-10 min-w-0 px-2 text-xs" :disabled="readonly" @change="syncModelLimits">
          <option v-for="item in modelOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="min-w-0">
        <span class="sr-only">分辨率</span>
        <select v-model="resolution" class="input h-10 min-w-0 px-2 text-xs" :disabled="readonly">
          <option v-for="item in resolutionOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="min-w-0">
        <span class="sr-only">画面比例</span>
        <select v-model="aspectRatio" class="input h-10 min-w-0 px-2 text-xs" :disabled="readonly">
          <option v-for="item in aspectRatioOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="min-w-0">
        <span class="sr-only">时长</span>
        <select v-model.number="duration" class="input h-10 min-w-0 px-2 text-xs" :disabled="readonly">
          <option v-for="item in durationOptions" :key="item" :value="item">
            {{ item }}秒
          </option>
        </select>
      </label>
    </div>

    <button
      class="w-full btn-primary flex items-center justify-center gap-2"
      :disabled="readonly || loading || !canGenerate"
      @click="handleGenerate"
    >
      <svg v-if="loading" class="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
      </svg>
      <span>{{ readonly ? '只读不可生成' : loading ? '已入队...' : `生成 ${duration} 秒视频` }}</span>
    </button>

    <div v-if="globalMaterials.length === 0" class="rounded-lg border border-warning/25 bg-warning-bg px-3 py-2 text-xs text-warning">
      请先选择全局参考图后再生成视频。
    </div>
    <div v-else-if="promptTooShort" class="rounded-lg border border-warning/25 bg-warning-bg px-3 py-2 text-xs text-warning">
      视频提示词至少需要 5 个字。
    </div>
    <div v-if="error" class="rounded-lg border border-danger/20 bg-danger-bg px-3 py-2 text-xs text-danger">
      {{ error }}
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between text-xs text-ink-muted">
        <span>当前镜头图片版本</span>
        <span>{{ imageVersions.length }} 个</span>
      </div>
      <div v-if="imageVersions.length > 0" class="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto">
        <button
          v-for="ver in imageVersions"
          :key="ver.version"
          type="button"
          class="relative aspect-square overflow-hidden rounded-lg border border-line transition-all"
          :class="readonly ? 'cursor-default opacity-70' : 'hover:border-line-hover'"
          :disabled="readonly"
          @click="assignVersionByClick(ver.version)"
        >
          <img :src="store.getVersionAssetUrl(props.shot, ver.version) || ''" :alt="`v${ver.version}`" class="h-full w-full object-cover" />
          <div class="absolute bottom-0 left-0 right-0 bg-black/60 px-1 py-0.5 font-mono text-[10px] text-white/80">
            v{{ ver.version }}
          </div>
        </button>
      </div>
      <p v-else class="text-xs text-ink-muted">请先生成或上传图片版本</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import type { AssetCatalogEntity, MaterialSource, RefAsset, Shot } from '@/types'
import type { VideoAspectRatio, VideoGenerateModel, VideoGenerateMode, VideoResolution } from '@/api/shots'

type ActiveSlot = 'image-materials' | 'video-start' | 'video-end' | 'video-materials' | null

interface SelectOption<T extends string> {
  value: T
  label: string
}

interface MentionOption {
  key: string
  label: string
  meta: string
  preview: string | null
}

const MAX_GLOBAL_REFERENCES = 7

const modelOptions: Array<{ value: VideoGenerateModel; label: string }> = [
  { value: 'runninghub_video_x', label: '全能 X' },
  { value: 'runninghub_seedance_20', label: 'Seedance 2.0' },
  { value: 'runninghub_veo_31_fast', label: 'Veo 3.1' },
  { value: 'runninghub_seedance_15_fast', label: 'Seedance 1.5' },
  { value: 'runninghub_ltx_23', label: 'LTX 2.3' },
]

const seedance20Ratios: Array<SelectOption<VideoAspectRatio>> = [
  { value: 'adaptive', label: '自动' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '21:9', label: '21:9' },
]

const veoRatios: Array<SelectOption<VideoAspectRatio>> = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
]

const videoXRatios: Array<SelectOption<VideoAspectRatio>> = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
  { value: '2:3', label: '2:3' },
  { value: '3:2', label: '3:2' },
]

const seedance20Resolutions: Array<SelectOption<VideoResolution>> = [
  { value: '480p', label: '480p' },
  { value: '720p', label: '720p' },
  { value: 'native1080p', label: '原生1080' },
  { value: '1080p', label: '1080p' },
  { value: '2k', label: '2K' },
  { value: '4k', label: '4K' },
]

const veoResolutions: Array<SelectOption<VideoResolution>> = [
  { value: '720p', label: '720p' },
  { value: '1080p', label: '1080p' },
  { value: '4k', label: '4K' },
]

const videoXResolutions: Array<SelectOption<VideoResolution>> = [
  { value: '480p', label: '480p' },
  { value: '720p', label: '720p' },
]

const seedance15Resolutions: Array<SelectOption<VideoResolution>> = [
  { value: '720p', label: '720p' },
  { value: '1080p', label: '1080p' },
]

const ltxResolutions: Array<SelectOption<VideoResolution>> = [
  { value: '480p', label: '480p' },
  { value: '720p', label: '720p' },
  { value: '1080p', label: '1080p' },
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
  'update-prompt': [prompt: string]
  'update-start': [material: MaterialSource | undefined]
  'update-end': [material: MaterialSource | undefined]
  'update-materials': [materials: MaterialSource[]]
}>()

const store = useProjectStore()
const taskStore = useTaskStore()
const model = ref<VideoGenerateModel>('runninghub_video_x')
const mode = ref<VideoGenerateMode>('single-frame')
const aspectRatio = ref<VideoAspectRatio>('16:9')
const resolution = ref<VideoResolution>('480p')
const duration = ref(6)
const prompt = ref('')
let promptSaveTimer: number | null = null
const submitting = ref(false)
const error = ref('')
const promptInput = ref<HTMLTextAreaElement | null>(null)
const mentionMenu = ref<HTMLDivElement | null>(null)
const mentionOpen = ref(false)
const mentionStart = ref(-1)
const mentionQuery = ref('')
const mentionPosition = ref({ left: 0, top: 0 })
const startDropActive = ref(false)
const endDropActive = ref(false)
const materialsDropActive = ref(false)

const imageVersions = computed(() =>
  [...props.shot.versions]
    .filter((item) => (item.media_type ?? 'image') === 'image')
    .reverse()
)

const startMaterial = computed(() => props.shot.generation_context?.video.start)
const endMaterial = computed(() => props.shot.generation_context?.video.end)
const videoMaterials = computed(() => props.shot.generation_context?.video.materials ?? [])
const globalMaterials = computed(() => {
  const saved = videoMaterials.value
  if (saved.length > 0) return saved
  return [startMaterial.value, endMaterial.value].filter((item): item is MaterialSource => !!item)
})
const referenceLimit = computed(() => {
  if (model.value === 'runninghub_veo_31_fast') return 3
  if (model.value === 'runninghub_video_x') return 7
  return 1
})
const activeGlobalMaterials = computed(() => globalMaterials.value.slice(0, referenceLimit.value))
const overflowMaterials = computed(() => globalMaterials.value.slice(referenceLimit.value))
const referenceHint = computed(() => {
  if (model.value === 'runninghub_seedance_20' || model.value === 'runninghub_seedance_15_fast' || model.value === 'runninghub_ltx_23') return '该模型使用第 1 张参考图'
  if (model.value === 'runninghub_veo_31_fast') return '最多 3 张'
  return '最多 7 张'
})
const endFrameEnabled = computed(() => false)
const latestFinishedVideoTask = computed(() =>
  taskStore.taskList.find((task) =>
    task.shotId === props.shot.id &&
    task.type === 'video.generate' &&
    (task.status === 'done' || task.status === 'failed')
  ) ?? null
)
const activeTask = computed(() => {
  const active = taskStore.taskList.find((task) =>
    task.shotId === props.shot.id &&
    task.type === 'video.generate' &&
    (task.status === 'pending' || task.status === 'running')
  )
  if (active) return active
  return latestFinishedVideoTask.value?.status === 'failed' ? latestFinishedVideoTask.value : null
})
const loading = computed(() =>
  submitting.value || (activeTask.value !== null && (activeTask.value.status === 'pending' || activeTask.value.status === 'running'))
)

const aspectRatioOptions = computed(() => {
  if (model.value === 'runninghub_veo_31_fast' || model.value === 'runninghub_ltx_23') return veoRatios
  if (model.value === 'runninghub_video_x') return videoXRatios
  return seedance20Ratios
})
const resolutionOptions = computed(() => {
  if (model.value === 'runninghub_veo_31_fast') return veoResolutions
  if (model.value === 'runninghub_video_x') return videoXResolutions
  if (model.value === 'runninghub_seedance_15_fast') return seedance15Resolutions
  if (model.value === 'runninghub_ltx_23') return ltxResolutions
  return seedance20Resolutions
})
const durationOptions = computed(() => {
  if (model.value === 'runninghub_veo_31_fast') return [8]
  if (model.value === 'runninghub_video_x') return Array.from({ length: 25 }, (_, index) => index + 6)
  if (model.value === 'runninghub_ltx_23') return [5, 8, 10, 15, 20]
  if (model.value === 'runninghub_seedance_15_fast') return [4, 5, 6, 8, 10, 12]
  return Array.from({ length: 12 }, (_, index) => index + 4)
})

watch(() => activeTask.value?.status, (status) => {
  if (status === 'failed') {
    error.value = activeTask.value?.error || '视频生成失败'
  } else if (status === 'done') {
    error.value = ''
  }
})

const mentionSources = computed<MentionOption[]>(() => {
  const materials = activeGlobalMaterials.value
  const seen = new Set<string>()
  const options: MentionOption[] = []

  for (const material of materials) {
    const key = materialKey(material)
    if (seen.has(key)) continue
    seen.add(key)
    options.push({
      key,
      label: getMaterialTitle(material),
      meta: getMaterialMeta(material),
      preview: getMaterialPreview(material),
    })
  }

  // 中文说明：视频 @ 只展示当前视频槽里的图片，避免用户以为没放进槽的图片也会上传到模型。
  return options
})

const mentionOptions = computed(() => {
  const query = mentionQuery.value.trim().toLowerCase()
  const list = query
    ? mentionSources.value.filter((item) => `${item.label} ${item.meta}`.toLowerCase().includes(query))
    : mentionSources.value
  return list
})

const activeMentionKey = computed(() => mentionOptions.value[0]?.key ?? '')
const mentionMenuStyle = computed(() => ({
  left: `${mentionPosition.value.left}px`,
  top: `${mentionPosition.value.top}px`,
}))

const effectivePrompt = computed(() => (prompt.value || props.shot.generation_context?.video.prompt || props.shot.prompt || '').trim())
const promptTooShort = computed(() => effectivePrompt.value.length < 5)
const canGenerate = computed(() => activeGlobalMaterials.value.length > 0 && !promptTooShort.value)
const requestMode = computed<VideoGenerateMode>(() => 'single-frame')

watch(model, syncModelLimits)

watch(
  () => props.shot.id,
  () => {
    prompt.value = props.shot.generation_context?.video.prompt ?? ''
  },
  { immediate: true }
)

watch(
  () => props.shot.generation_context?.video.prompt,
  (next) => {
    if (next !== undefined && next !== prompt.value) prompt.value = next
  }
)

function syncModelLimits() {
  mode.value = 'single-frame'
  if (model.value === 'runninghub_veo_31_fast') {
    if (!['16:9', '9:16'].includes(aspectRatio.value)) aspectRatio.value = '16:9'
    if (!['720p', '1080p', '4k'].includes(resolution.value)) resolution.value = '720p'
    duration.value = 8
    return
  }
  if (model.value === 'runninghub_ltx_23') {
    if (!['16:9', '9:16'].includes(aspectRatio.value)) aspectRatio.value = '16:9'
    if (!['480p', '720p', '1080p'].includes(resolution.value)) resolution.value = '480p'
    if (![5, 8, 10, 15, 20].includes(duration.value)) duration.value = 5
    return
  }
  if (model.value === 'runninghub_seedance_15_fast') {
    if (!['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'].includes(aspectRatio.value)) aspectRatio.value = 'adaptive'
    if (!['720p', '1080p'].includes(resolution.value)) resolution.value = '720p'
    if (![4, 5, 6, 8, 10, 12].includes(duration.value)) duration.value = 5
    return
  }
  if (model.value === 'runninghub_video_x') {
    if (!['2:3', '3:2', '1:1', '16:9', '9:16'].includes(aspectRatio.value)) aspectRatio.value = '16:9'
    if (!['480p', '720p'].includes(resolution.value)) resolution.value = '480p'
    duration.value = Math.min(30, Math.max(6, Math.round(duration.value || 6)))
    return
  }
  if (!['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'].includes(aspectRatio.value)) aspectRatio.value = 'adaptive'
  if (!['480p', '720p', 'native1080p', '1080p', '2k', '4k'].includes(resolution.value)) resolution.value = '720p'
  duration.value = Math.min(15, Math.max(4, Math.round(duration.value || 5)))
}

function slotClass(slot: Exclude<ActiveSlot, null>, active: boolean, disabled = false) {
  if (props.readonly || disabled) return 'border-line bg-bg-elevated opacity-70'
  if (active || props.activeSlot === slot) return 'border-brand-500 bg-brand-50'
  return 'border-line bg-bg-elevated hover:border-line-hover'
}

function materialKey(material: MaterialSource) {
  if (material.kind === 'asset') return `asset:${material.asset_id}`
  if (material.kind === 'asset-catalog-file') return `catalog:${material.file_id}`
  if (material.kind === 'nine-grid-version') return `nine-grid:${material.group_id}:${material.version}`
  return `version:${material.version}`
}

function buildMaterialKey(material: MaterialSource, index: number) {
  return `${materialKey(material)}:${index}`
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
    return item ? (item.entity.display_name || item.file.display_name || '资产库文件') : '资产库文件'
  }
  return `镜头版本 v${material.version}`
}

function getMaterialMeta(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `视频参考 · ${asset.type === 'character' ? '人物' : asset.type === 'scene' ? '场景' : '道具'}` : '视频参考 · 项目资产'
  }
  if (material.kind === 'asset-catalog-file') {
    const item = getCatalogFile(material)
    const fileName = item?.file.display_name?.trim()
    const entityName = item?.entity.display_name?.trim()
    if (fileName && fileName.toLowerCase() !== (entityName ?? '').toLowerCase()) return `视频参考 · 资产库图片 · ${fileName}`
    return '视频参考 · 资产库图片'
  }
  return '视频参考 · 历史版本图片'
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

function activateSlot(slot: Exclude<ActiveSlot, null>) {
  if (props.readonly) return
  emit('activate-slot', slot)
}

function updateStart(material: MaterialSource | undefined) {
  if (props.readonly) return
  emit('update-start', material)
}

function updateEnd(material: MaterialSource | undefined) {
  if (props.readonly) return
  emit('update-end', material)
}

function updateMaterials(materials: MaterialSource[]) {
  if (props.readonly) return
  emit('update-materials', materials)
}

function addGlobalMaterial(material: MaterialSource) {
  const current = globalMaterials.value
  if (current.some((item) => materialKey(item) === materialKey(material))) return
  updateMaterials([...current, material].slice(0, MAX_GLOBAL_REFERENCES))
}

function removeGlobalMaterial(index: number) {
  if (videoMaterials.value.length === 0) {
    if (index === 0) updateStart(undefined)
    if (index === 1) updateEnd(undefined)
  }
  updateMaterials(globalMaterials.value.filter((_, itemIndex) => itemIndex !== index))
}

function clearGlobalMaterials() {
  updateStart(undefined)
  updateEnd(undefined)
  updateMaterials([])
}

function handleSlotDragOver(slot: Exclude<ActiveSlot, null>) {
  if (props.readonly) return
  activateSlot(slot)
  if (slot === 'video-start') startDropActive.value = true
  if (slot === 'video-end') endDropActive.value = true
  if (slot === 'video-materials') materialsDropActive.value = true
}

function handleSlotDrop(event: DragEvent, slot: Exclude<ActiveSlot, null>) {
  startDropActive.value = false
  endDropActive.value = false
  materialsDropActive.value = false
  if (props.readonly) return
  const raw = event.dataTransfer?.getData('application/storyboard-material') || event.dataTransfer?.getData('text/plain')
  if (!raw) return
  const material = normalizeMaterial(raw)
  if (!material) return
  if (slot === 'video-materials') {
    addGlobalMaterial(material)
    return
  }
  if (slot === 'video-start') updateStart(material)
  if (slot === 'video-end') updateEnd(material)
}

function assignVersionByClick(version: number) {
  if (props.readonly) return
  const material: MaterialSource = { kind: 'shot-version', version }
  if (props.activeSlot === 'video-materials') {
    addGlobalMaterial(material)
    return
  }
  if (props.activeSlot === 'video-end' && endFrameEnabled.value) {
    updateEnd(material)
    return
  }
  addGlobalMaterial(material)
}

function handlePromptInput(event: Event) {
  const input = event.target as HTMLTextAreaElement
  schedulePromptSave()
  const cursor = input.selectionStart ?? prompt.value.length
  const before = prompt.value.slice(0, cursor)
  const match = before.match(/(^|\s)@([^\s@]*)$/)
  if (!match) {
    mentionOpen.value = false
    mentionStart.value = -1
    mentionQuery.value = ''
    return
  }
  mentionStart.value = cursor - match[2].length - 1
  mentionQuery.value = match[2]
  updateMentionPosition(input, cursor)
  mentionOpen.value = true
  nextTick(() => updateMentionPosition(input, cursor))
}

function handlePromptScroll() {
  if (!mentionOpen.value || !promptInput.value) return
  const cursor = promptInput.value.selectionStart ?? prompt.value.length
  updateMentionPosition(promptInput.value, cursor)
}

function updateMentionPosition(el: HTMLTextAreaElement, cursor: number) {
  const position = getTextareaCaretOffset(el, cursor)
  const rect = el.getBoundingClientRect()
  const menuWidth = 320
  const menuHeight = mentionMenu.value?.offsetHeight || 320
  const viewportPadding = 12
  const rawLeft = rect.left + position.left
  const rawTop = rect.top + position.top - menuHeight - 10
  // 中文说明：视频 @ 面板和图片提示词一致，固定在光标上方；滚动候选图时不滚动整页。
  mentionPosition.value = {
    left: Math.max(viewportPadding, Math.min(rawLeft, window.innerWidth - menuWidth - viewportPadding)),
    top: Math.max(viewportPadding, rawTop),
  }
}

function getTextareaCaretOffset(el: HTMLTextAreaElement, cursor: number) {
  const style = window.getComputedStyle(el)
  const mirror = document.createElement('div')
  const properties = [
    'boxSizing',
    'width',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'letterSpacing',
    'textTransform',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'lineHeight',
  ] as const

  mirror.style.position = 'absolute'
  mirror.style.visibility = 'hidden'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.wordBreak = 'break-word'
  mirror.style.overflowWrap = 'break-word'
  mirror.style.top = '0'
  mirror.style.left = '-9999px'
  properties.forEach((name) => {
    mirror.style[name] = style[name]
  })
  mirror.textContent = el.value.slice(0, cursor)

  const marker = document.createElement('span')
  marker.textContent = '\u200b'
  mirror.appendChild(marker)
  document.body.appendChild(mirror)

  const lineHeight = Number.parseFloat(style.lineHeight) || 20
  const left = marker.offsetLeft - el.scrollLeft
  const top = marker.offsetTop - el.scrollTop
  mirror.remove()
  return { left, top, lineHeight }
}

function handlePromptKeydown(event: KeyboardEvent) {
  if (!mentionOpen.value || mentionOptions.value.length === 0) return
  if (event.key === 'Enter' || event.key === 'Tab') {
    event.preventDefault()
    insertMention(mentionOptions.value[0])
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    mentionOpen.value = false
  }
}

function closeMentionLater() {
  window.setTimeout(() => {
    mentionOpen.value = false
  }, 120)
}

function insertMention(option: MentionOption) {
  const input = promptInput.value
  const cursor = input?.selectionStart ?? prompt.value.length
  const start = mentionStart.value >= 0 ? mentionStart.value : cursor
  prompt.value = `${prompt.value.slice(0, start)}@${option.label} ${prompt.value.slice(cursor)}`
  schedulePromptSave()
  mentionOpen.value = false
  mentionStart.value = -1
  mentionQuery.value = ''
  window.setTimeout(() => {
    const next = start + option.label.length + 2
    input?.focus()
    input?.setSelectionRange(next, next)
  })
}

async function handleGenerate() {
  if (props.readonly || !canGenerate.value) return

  submitting.value = true
  error.value = ''
  try {
    const references = activeGlobalMaterials.value
    await store.generateShotVideo(props.shot.id, {
      model: model.value,
      mode: requestMode.value,
      prompt: effectivePrompt.value,
      start_material: references[0],
      end_material: undefined,
      materials: references.slice(1),
      duration: duration.value,
      aspect_ratio: aspectRatio.value,
      resolution: resolution.value,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '视频生成失败'
  } finally {
    submitting.value = false
  }
}

function schedulePromptSave() {
  if (props.readonly) return
  if (promptSaveTimer) window.clearTimeout(promptSaveTimer)
  promptSaveTimer = window.setTimeout(() => {
    emit('update-prompt', prompt.value)
  }, 450)
}

onUnmounted(() => {
  if (promptSaveTimer) {
    window.clearTimeout(promptSaveTimer)
    emit('update-prompt', prompt.value)
  }
})
</script>
