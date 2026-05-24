<template>
  <div class="space-y-4">
    <div>
      <div class="mb-2 flex items-center justify-between gap-3">
        <label class="label">视频参考图</label>
        <span class="text-xs text-ink-muted">先放首帧，再写运动提示词</span>
      </div>

      <div class="grid gap-3 md:grid-cols-2">
        <div
          class="rounded-xl border border-dashed p-3 transition-all"
          :class="slotClass('video-start', startDropActive)"
          @click="activateSlot('video-start')"
          @dragover.prevent="handleSlotDragOver('video-start')"
          @dragleave="startDropActive = false"
          @drop.prevent="handleSlotDrop($event, 'video-start')"
        >
          <div class="mb-2 flex items-center justify-between gap-2 text-xs">
            <span class="font-medium text-ink-secondary">首帧参考图</span>
            <span v-if="activeSlot === 'video-start'" class="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] text-brand-300">当前槽位</span>
            <button
              v-else-if="startMaterial"
              type="button"
              class="text-ink-muted hover:text-danger disabled:opacity-40"
              :disabled="readonly"
              @click.stop="updateStart(undefined)"
            >
              移除
            </button>
          </div>
          <MaterialPreview
            v-if="startMaterial"
            :preview="getMaterialPreview(startMaterial) ?? ''"
            :title="getMaterialTitle(startMaterial)"
            :meta="getMaterialMeta(startMaterial)"
          />
          <div v-else class="flex min-h-[5.5rem] items-center justify-center rounded-lg bg-bg-elevated px-3 text-center text-sm text-ink-muted">
            点击后从资产库投放，或从左侧版本拖入图片
          </div>
        </div>

        <div
          class="rounded-xl border border-dashed p-3 transition-all"
          :class="slotClass('video-end', endDropActive, !endFrameEnabled)"
          @click="endFrameEnabled && activateSlot('video-end')"
          @dragover.prevent="endFrameEnabled && handleSlotDragOver('video-end')"
          @dragleave="endDropActive = false"
          @drop.prevent="endFrameEnabled && handleSlotDrop($event, 'video-end')"
        >
          <div class="mb-2 flex items-center justify-between gap-2 text-xs">
            <span class="font-medium text-ink-secondary">尾帧参考图</span>
            <span v-if="!endFrameEnabled" class="rounded-full border border-line px-2 py-0.5 text-[10px] text-ink-muted">当前模型不需要</span>
            <span v-else-if="activeSlot === 'video-end'" class="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] text-brand-300">当前槽位</span>
            <button
              v-else-if="endMaterial"
              type="button"
              class="text-ink-muted hover:text-danger disabled:opacity-40"
              :disabled="readonly"
              @click.stop="updateEnd(undefined)"
            >
              移除
            </button>
          </div>
          <MaterialPreview
            v-if="endMaterial"
            :preview="getMaterialPreview(endMaterial) ?? ''"
            :title="getMaterialTitle(endMaterial)"
            :meta="getMaterialMeta(endMaterial)"
          />
          <div v-else class="flex min-h-[5.5rem] items-center justify-center rounded-lg bg-bg-elevated px-3 text-center text-sm text-ink-muted">
            Seedance 可选；LTX 只用首帧
          </div>
        </div>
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

    <div class="grid grid-cols-2 gap-3">
      <label class="space-y-1.5">
        <span class="label">视频模型</span>
        <select v-model="model" class="input h-11" :disabled="readonly" @change="syncModelLimits">
          <option v-for="item in modelOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="space-y-1.5">
        <span class="label">分辨率</span>
        <select v-model="resolution" class="input h-11" :disabled="readonly">
          <option v-for="item in resolutionOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="space-y-1.5">
        <span class="label">画面比例</span>
        <select v-model="aspectRatio" class="input h-11" :disabled="readonly">
          <option v-for="item in aspectRatioOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="space-y-1.5">
        <span class="label">时长</span>
        <select v-model.number="duration" class="input h-11" :disabled="readonly">
          <option v-for="item in durationOptions" :key="item" :value="item">
            {{ item }} 秒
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

    <div v-if="!startMaterial" class="rounded-lg border border-warning/25 bg-warning-bg px-3 py-2 text-xs text-warning">
      请选择首帧参考图后再生成视频。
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
import { computed, defineComponent, h, nextTick, onUnmounted, ref, watch } from 'vue'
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

const MaterialPreview = defineComponent({
  props: {
    preview: { type: String, default: '' },
    title: { type: String, required: true },
    meta: { type: String, required: true },
  },
  setup(props) {
    return () => h('div', { class: 'flex min-h-[5.5rem] items-center gap-3 rounded-lg border border-line bg-bg-base p-2' }, [
      props.preview
        ? h('img', { src: props.preview, alt: props.title, class: 'h-16 w-16 rounded object-cover bg-bg-elevated' })
        : h('div', { class: 'flex h-16 w-16 items-center justify-center rounded bg-bg-elevated text-xs text-ink-muted' }, '图'),
      h('div', { class: 'min-w-0 flex-1' }, [
        h('div', { class: 'truncate text-sm text-ink-primary' }, props.title),
        h('div', { class: 'text-xs text-ink-muted' }, props.meta),
      ]),
    ])
  },
})

const modelOptions: Array<{ value: VideoGenerateModel; label: string }> = [
  { value: 'runninghub_seedance_15_fast', label: 'RH Seedance 1.5 Pro Fast' },
  { value: 'runninghub_ltx_23', label: 'RH LTX 2.3' },
]

const seedanceRatios: Array<SelectOption<VideoAspectRatio>> = [
  { value: 'adaptive', label: '自动匹配' },
  { value: '16:9', label: '16:9 横屏' },
  { value: '9:16', label: '9:16 竖屏' },
  { value: '1:1', label: '1:1 方图' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '21:9', label: '21:9 宽银幕' },
]

const ltxRatios: Array<SelectOption<VideoAspectRatio>> = [
  { value: '16:9', label: '16:9 横屏' },
  { value: '9:16', label: '9:16 竖屏' },
]

const seedanceResolutions: Array<SelectOption<VideoResolution>> = [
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
const model = ref<VideoGenerateModel>('runninghub_seedance_15_fast')
const mode = ref<VideoGenerateMode>('single-frame')
const aspectRatio = ref<VideoAspectRatio>('adaptive')
const resolution = ref<VideoResolution>('720p')
const duration = ref(5)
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

const imageVersions = computed(() =>
  [...props.shot.versions]
    .filter((item) => (item.media_type ?? 'image') === 'image')
    .reverse()
)

const startMaterial = computed(() => props.shot.generation_context?.video.start)
const endMaterial = computed(() => props.shot.generation_context?.video.end)
const videoMaterials = computed(() => props.shot.generation_context?.video.materials ?? [])
const endFrameEnabled = computed(() => model.value === 'runninghub_seedance_15_fast')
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

const aspectRatioOptions = computed(() => model.value === 'runninghub_ltx_23' ? ltxRatios : seedanceRatios)
const resolutionOptions = computed(() => model.value === 'runninghub_ltx_23' ? ltxResolutions : seedanceResolutions)
const durationOptions = computed(() => model.value === 'runninghub_ltx_23' ? [5, 8, 10, 15, 20] : [4, 5, 6, 8, 10, 12])

watch(() => activeTask.value?.status, (status) => {
  if (status === 'failed') {
    error.value = activeTask.value?.error || '视频生成失败'
  } else if (status === 'done') {
    error.value = ''
  }
})

const mentionSources = computed<MentionOption[]>(() => {
  const materials = [startMaterial.value, endFrameEnabled.value ? endMaterial.value : undefined, ...videoMaterials.value]
    .filter((item): item is MaterialSource => !!item)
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

const canGenerate = computed(() => !!startMaterial.value)
const requestMode = computed<VideoGenerateMode>(() =>
  endFrameEnabled.value && endMaterial.value ? 'first-last-frame' : 'single-frame'
)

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
  if (model.value === 'runninghub_ltx_23') {
    mode.value = 'single-frame'
    if (!['16:9', '9:16'].includes(aspectRatio.value)) aspectRatio.value = '16:9'
    if (![5, 8, 10, 15, 20].includes(duration.value)) duration.value = 5
    return
  }
  if (resolution.value === '480p') resolution.value = '720p'
  if (![4, 5, 6, 8, 10, 12].includes(duration.value)) duration.value = 5
}

function slotClass(slot: Exclude<ActiveSlot, null>, active: boolean, disabled = false) {
  if (props.readonly || disabled) return 'border-line bg-bg-elevated opacity-70'
  if (active || props.activeSlot === slot) return 'border-brand-500 bg-brand-50'
  return 'border-line bg-bg-elevated hover:border-line-hover'
}

function materialKey(material: MaterialSource) {
  if (material.kind === 'asset') return `asset:${material.asset_id}`
  if (material.kind === 'asset-catalog-file') return `catalog:${material.file_id}`
  return `version:${material.version}`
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

function getMaterialMeta(material: MaterialSource) {
  if (material.kind === 'asset') {
    const asset = getAsset(material)
    return asset ? `视频参考 · ${asset.type === 'character' ? '人物' : asset.type === 'scene' ? '场景' : '道具'}` : '视频参考 · 项目资产'
  }
  if (material.kind === 'asset-catalog-file') return '视频参考 · 资产库图片'
  return '视频参考 · 历史版本图片'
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

function handleSlotDragOver(slot: Exclude<ActiveSlot, null>) {
  if (props.readonly) return
  activateSlot(slot)
  if (slot === 'video-start') startDropActive.value = true
  if (slot === 'video-end') endDropActive.value = true
}

function handleSlotDrop(event: DragEvent, slot: Exclude<ActiveSlot, null>) {
  startDropActive.value = false
  endDropActive.value = false
  if (props.readonly) return
  const raw = event.dataTransfer?.getData('application/storyboard-material') || event.dataTransfer?.getData('text/plain')
  if (!raw) return
  const material = normalizeMaterial(raw)
  if (!material) return
  if (slot === 'video-start') updateStart(material)
  if (slot === 'video-end') updateEnd(material)
}

function assignVersionByClick(version: number) {
  if (props.readonly) return
  const material: MaterialSource = { kind: 'shot-version', version }
  if (props.activeSlot === 'video-end' && endFrameEnabled.value) {
    updateEnd(material)
    return
  }
  updateStart(material)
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
  if (props.readonly || !startMaterial.value) return

  submitting.value = true
  error.value = ''
  try {
    await store.generateShotVideo(props.shot.id, {
      model: model.value,
      mode: requestMode.value,
      prompt: prompt.value || props.shot.generation_context?.video.prompt || props.shot.prompt,
      start_material: startMaterial.value,
      end_material: endFrameEnabled.value ? endMaterial.value : undefined,
      materials: videoMaterials.value,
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
