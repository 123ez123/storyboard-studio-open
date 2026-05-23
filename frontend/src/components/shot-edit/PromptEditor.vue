<template>
  <div class="space-y-4" @keydown.capture="handleUndoRedoShortcut">
    <div>
      <label class="label">正向提示词</label>
      <div
        v-if="draftAvailable"
        class="mb-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-xs text-warning"
      >
        <div class="font-medium">检测到未提交草稿</div>
        <div class="mt-1 leading-5">
          这个草稿保存在本机，可能来自浏览器崩溃、断电或上次保存失败。
        </div>
        <div class="mt-2 flex gap-2">
          <button class="btn-secondary px-2.5 py-1 text-[11px]" type="button" @click="restoreDraft">
            恢复草稿
          </button>
          <button class="px-2.5 py-1 text-[11px] text-ink-muted hover:text-ink-primary" type="button" @click="discardDraft">
            丢弃
          </button>
        </div>
      </div>
      <div class="relative">
        <textarea
          ref="promptInput"
          v-model="localPrompt"
          class="textarea"
          rows="5"
          placeholder="描述图像内容：人物动作、场景、光线、画风、镜头感... 输入 @ 可引用图片"
          :disabled="readonly"
          @beforeinput="rememberHistoryPoint"
          @input="handlePromptInput"
          @keydown="handlePromptKeydown"
          @blur="handlePromptBlur"
        />
        <div
          v-if="mentionOpen && mentionOptions.length > 0"
          class="absolute left-0 right-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-xl border border-line bg-bg-panel shadow-2xl"
        >
          <button
            v-for="option in mentionOptions"
            :key="option.key"
            type="button"
            class="w-full grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left transition-colors"
            :class="option.key === activeMentionKey ? 'bg-brand-50' : 'hover:bg-bg-elevated'"
            @mousedown.prevent="insertMention(option)"
            @click.prevent="insertMention(option)"
          >
            <img
              v-if="option.preview"
              :src="option.preview"
              :alt="option.label"
              class="w-11 h-11 rounded-lg object-cover bg-bg-elevated border border-line"
            />
            <div v-else class="w-11 h-11 rounded-lg bg-bg-elevated border border-line flex items-center justify-center text-xs text-ink-muted">
              图
            </div>
            <div class="min-w-0">
              <div class="text-sm text-ink-primary truncate">@{{ option.label }}</div>
              <div class="text-xs text-ink-muted truncate">{{ option.meta }}</div>
            </div>
            <span
              v-if="isMaterialSelected(option.material)"
              class="rounded-full bg-success-bg px-2 py-0.5 text-[10px] text-success border border-success/25"
            >
              已加入
            </span>
          </button>
        </div>
      </div>
    </div>
    <slot name="after-prompt" />
    <div>
      <label class="label">备注</label>
      <textarea
        v-model="localNotes"
        class="textarea"
        rows="2"
        placeholder="导演备注、风格指引..."
        :disabled="readonly"
        @beforeinput="rememberHistoryPoint"
        @input="scheduleSave"
        @blur="flushSave"
      />
    </div>
    <div class="text-xs text-ink-muted flex items-center gap-1 h-4">
      <template v-if="saving">
        <svg class="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        保存中...
      </template>
      <template v-else-if="readonly">
        只读模式，提示词不会自动保存
      </template>
      <template v-else-if="historyNotice">
        {{ historyNotice }}
      </template>
      <template v-else-if="savedAt">
        已自动保存 {{ savedAt }}
      </template>
      <template v-else>
        本机草稿保护已开启 · 支持 Ctrl/Cmd+Z 撤销
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch, onUnmounted } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { MODEL_LABELS, type AssetCatalogEntity, type MaterialSource, type RefAsset, type Shot, type ShotType, type ShotVersion } from '@/types'

const props = withDefaults(defineProps<{
  shot: Shot
  assets?: RefAsset[]
  catalogAssets?: AssetCatalogEntity[]
  imageMaterials?: MaterialSource[]
  readonly?: boolean
}>(), {
  assets: () => [],
  catalogAssets: () => [],
  imageMaterials: () => [],
  readonly: false,
})

const emit = defineEmits<{
  'update-image-materials': [materials: MaterialSource[]]
}>()

const store = useProjectStore()
const saving = ref(false)
const savedAt = ref('')
const promptInput = ref<HTMLTextAreaElement | null>(null)
const mentionQuery = ref('')
const mentionStart = ref(-1)
const mentionOpen = ref(false)

const localPrompt = ref(props.shot.prompt)
const localShotType = ref<ShotType>(props.shot.shot_type)
const localDescription = ref(props.shot.description)
const localNotes = ref(props.shot.notes)
const draftAvailable = ref(false)
const draftPayload = ref<PromptDraft | null>(null)
const historyNotice = ref('')
const undoStack = ref<EditorSnapshot[]>([])
const redoStack = ref<EditorSnapshot[]>([])
let historyNoticeTimer: ReturnType<typeof setTimeout> | null = null
let currentShotId = props.shot.id

const MAX_HISTORY = 80

interface PromptDraft {
  shotId: string
  prompt: string
  shotType: ShotType
  description: string
  notes: string
  savedAt: number
  shotUpdatedAt?: string
}

interface EditorSnapshot {
  prompt: string
  shotType: ShotType
  description: string
  notes: string
}

interface MentionOption {
  key: string
  label: string
  meta: string
  preview: string | null
  material: MaterialSource
}

const mentionSources = computed<MentionOption[]>(() => {
  const boundIds = new Set(props.shot.asset_catalog_file_ids ?? [])
  const options: MentionOption[] = []

  const imageVersions = [...props.shot.versions]
    .filter((version) => (version.media_type ?? 'image') === 'image' && version.status !== 'failed')
    .sort((left, right) => right.version - left.version)

  for (const version of imageVersions) {
    options.push({
      key: `shot-version-${version.version}`,
      label: `v${version.version}`,
      meta: `当前镜头版本 · ${versionModelLabel(version)}`,
      preview: store.getVersionAssetUrl(props.shot, version.version),
      material: { kind: 'shot-version', version: version.version },
    })
  }

  for (const entity of props.catalogAssets) {
    for (const file of entity.files) {
      if (file.file_type !== 'image' || file.status === 'deprecated' || !file.public_url) continue
      options.push({
        key: `catalog-${file.id}`,
        label: entity.display_name,
        meta: `${typeLabel(entity.type)} · ${file.display_name}`,
        preview: file.public_url,
        material: { kind: 'asset-catalog-file', file_id: file.id },
      })
    }
  }

  for (const asset of props.assets) {
    options.push({
      key: `asset-${asset.id}`,
      label: asset.name,
      meta: `项目资产 · ${asset.type === 'character' ? '人物' : asset.type === 'scene' ? '场景' : '道具'}`,
      preview: `/images/refs/${asset.filename}`,
      material: { kind: 'asset', asset_id: asset.id },
    })
  }

  return options.sort((left, right) => {
    if (left.material.kind === 'shot-version' && right.material.kind !== 'shot-version') return -1
    if (left.material.kind !== 'shot-version' && right.material.kind === 'shot-version') return 1
    const leftBound = left.material.kind === 'asset-catalog-file' && boundIds.has(left.material.file_id) ? 0 : 1
    const rightBound = right.material.kind === 'asset-catalog-file' && boundIds.has(right.material.file_id) ? 0 : 1
    return leftBound - rightBound || left.label.localeCompare(right.label, 'zh-CN')
  })
})

const mentionOptions = computed(() => {
  const query = mentionQuery.value.trim().toLowerCase()
  const filtered = query
    ? mentionSources.value.filter((option) => `${option.label} ${option.meta}`.toLowerCase().includes(query))
    : mentionSources.value
  return filtered.slice(0, 10)
})

const activeMentionKey = computed(() => mentionOptions.value[0]?.key ?? '')

watch(() => props.shot, (s) => {
  const shotChanged = s.id !== currentShotId
  currentShotId = s.id
  localPrompt.value = s.prompt
  localShotType.value = s.shot_type
  localDescription.value = s.description
  localNotes.value = s.notes
  if (shotChanged) resetHistory()
  checkLocalDraft()
})

let timer: ReturnType<typeof setTimeout> | null = null

function typeLabel(type: AssetCatalogEntity['type']) {
  if (type === 'character') return '角色'
  if (type === 'scene') return '场景'
  if (type === 'prop') return '道具'
  return '资产'
}

function versionModelLabel(version: ShotVersion) {
  const label = MODEL_LABELS[version.model] ?? version.model
  if (version.model === 'blender') return `Blender · v${version.version}`
  if (version.source === 'sketch') return `手绘草图 · v${version.version}`
  if (version.source === 'uploaded') return `上传图片 · v${version.version}`
  return `${label} · v${version.version}`
}

function currentSnapshot(): EditorSnapshot {
  return {
    prompt: localPrompt.value,
    shotType: localShotType.value,
    description: localDescription.value,
    notes: localNotes.value,
  }
}

function snapshotsEqual(left: EditorSnapshot, right: EditorSnapshot) {
  return left.prompt === right.prompt &&
    left.shotType === right.shotType &&
    left.description === right.description &&
    left.notes === right.notes
}

function resetHistory() {
  undoStack.value = []
  redoStack.value = []
}

function showHistoryNotice(message: string) {
  historyNotice.value = message
  if (historyNoticeTimer) clearTimeout(historyNoticeTimer)
  historyNoticeTimer = setTimeout(() => {
    historyNotice.value = ''
  }, 1600)
}

function rememberHistoryPoint() {
  if (props.readonly) return
  const snapshot = currentSnapshot()
  const last = undoStack.value[undoStack.value.length - 1]
  if (last && snapshotsEqual(last, snapshot)) return
  undoStack.value = [...undoStack.value.slice(-(MAX_HISTORY - 1)), snapshot]
  redoStack.value = []
}

function applySnapshot(snapshot: EditorSnapshot) {
  localPrompt.value = snapshot.prompt
  localShotType.value = snapshot.shotType
  localDescription.value = snapshot.description
  localNotes.value = snapshot.notes
  mentionOpen.value = false
  scheduleSave()
}

function undoEdit() {
  if (props.readonly || undoStack.value.length === 0) {
    showHistoryNotice('没有可撤销的操作')
    return
  }
  const previous = undoStack.value[undoStack.value.length - 1]
  undoStack.value = undoStack.value.slice(0, -1)
  redoStack.value = [...redoStack.value, currentSnapshot()].slice(-MAX_HISTORY)
  applySnapshot(previous)
  showHistoryNotice('已撤销上一步')
}

function redoEdit() {
  if (props.readonly || redoStack.value.length === 0) {
    showHistoryNotice('没有可重做的操作')
    return
  }
  const next = redoStack.value[redoStack.value.length - 1]
  redoStack.value = redoStack.value.slice(0, -1)
  undoStack.value = [...undoStack.value, currentSnapshot()].slice(-MAX_HISTORY)
  applySnapshot(next)
  showHistoryNotice('已重做')
}

function handleUndoRedoShortcut(event: KeyboardEvent) {
  const isModifier = event.metaKey || event.ctrlKey
  if (!isModifier) return
  const key = event.key.toLowerCase()
  if (key !== 'z' && key !== 'y') return
  event.preventDefault()
  if (key === 'y' || (key === 'z' && event.shiftKey)) {
    redoEdit()
    return
  }
  undoEdit()
}

function draftKey() {
  return `storyboard_shot_draft:${props.shot.project_id}:${props.shot.id}`
}

function readDraft() {
  try {
    const raw = window.localStorage.getItem(draftKey())
    if (!raw) return null
    const parsed = JSON.parse(raw) as PromptDraft
    return parsed.shotId === props.shot.id ? parsed : null
  } catch {
    return null
  }
}

function draftDiffersFromShot(draft: PromptDraft) {
  return draft.prompt !== props.shot.prompt ||
    draft.shotType !== props.shot.shot_type ||
    draft.description !== props.shot.description ||
    draft.notes !== props.shot.notes
}

function checkLocalDraft() {
  const draft = readDraft()
  const shouldShow = !!draft && draftDiffersFromShot(draft)
  draftPayload.value = shouldShow ? draft : null
  draftAvailable.value = shouldShow
}

function saveLocalDraft() {
  if (props.readonly) return
  const draft: PromptDraft = {
    shotId: props.shot.id,
    prompt: localPrompt.value,
    shotType: localShotType.value,
    description: localDescription.value,
    notes: localNotes.value,
    savedAt: Date.now(),
    shotUpdatedAt: props.shot.updated_at,
  }
  try {
    window.localStorage.setItem(draftKey(), JSON.stringify(draft))
  } catch {
    // 本地空间满了也不能影响正常编辑；后端自动保存仍会继续。
  }
}

function clearLocalDraft() {
  try {
    window.localStorage.removeItem(draftKey())
  } catch {
  }
  draftPayload.value = null
  draftAvailable.value = false
}

function restoreDraft() {
  const draft = draftPayload.value ?? readDraft()
  if (!draft || props.readonly) return
  rememberHistoryPoint()
  localPrompt.value = draft.prompt
  localShotType.value = draft.shotType
  localDescription.value = draft.description
  localNotes.value = draft.notes
  draftAvailable.value = false
  scheduleSave()
}

function discardDraft() {
  clearLocalDraft()
}

function isSameMaterial(left: MaterialSource, right: MaterialSource) {
  if (left.kind !== right.kind) return false
  if (left.kind === 'asset' && right.kind === 'asset') return left.asset_id === right.asset_id
  if (left.kind === 'asset-catalog-file' && right.kind === 'asset-catalog-file') return left.file_id === right.file_id
  if (left.kind === 'shot-version' && right.kind === 'shot-version') return left.version === right.version
  return false
}

function isMaterialSelected(material: MaterialSource) {
  return props.imageMaterials.some((item) => isSameMaterial(item, material))
}

function addImageMaterial(material: MaterialSource) {
  if (props.readonly || isMaterialSelected(material)) return
  // 中文说明：@ 的图片是用户当前最明确的参考意图，放在最前面，后端传给模型时也会优先使用。
  emit('update-image-materials', [material, ...props.imageMaterials])
}

function updateMentionState() {
  const el = promptInput.value
  if (!el || props.readonly) {
    mentionOpen.value = false
    return
  }
  const cursor = el.selectionStart ?? localPrompt.value.length
  const beforeCursor = localPrompt.value.slice(0, cursor)
  const atIndex = beforeCursor.lastIndexOf('@')
  if (atIndex < 0) {
    mentionOpen.value = false
    return
  }

  const query = beforeCursor.slice(atIndex + 1)
  if (/[\s，。；;：:、（）()[\]{}"'“”‘’]/.test(query)) {
    mentionOpen.value = false
    return
  }

  mentionStart.value = atIndex
  mentionQuery.value = query
  mentionOpen.value = true
}

function handlePromptInput() {
  scheduleSave()
  updateMentionState()
}

function handlePromptKeydown(event: KeyboardEvent) {
  if (!mentionOpen.value) return
  if (event.key === 'Escape') {
    mentionOpen.value = false
    return
  }
  if (event.key === 'Enter' && mentionOptions.value[0]) {
    event.preventDefault()
    insertMention(mentionOptions.value[0])
  }
}

function handlePromptBlur() {
  window.setTimeout(() => {
    mentionOpen.value = false
  }, 120)
  flushSave()
}

async function insertMention(option: MentionOption) {
  if (props.readonly) return
  rememberHistoryPoint()
  const el = promptInput.value
  const cursor = el?.selectionStart ?? localPrompt.value.length
  const start = mentionStart.value >= 0 ? mentionStart.value : cursor
  const mentionText = `@${option.label}`
  const before = localPrompt.value.slice(0, start)
  const after = localPrompt.value.slice(cursor)
  const separator = after.startsWith(' ') || after.length === 0 ? '' : ' '
  localPrompt.value = `${before}${mentionText}${separator}${after}`
  mentionOpen.value = false
  // 先保存提示词，再保存素材。否则素材保存返回旧镜头数据时，可能把刚插入的 @文字覆盖掉。
  await flushSave()
  addImageMaterial(option.material)

  await nextTick()
  if (el) {
    const nextCursor = before.length + mentionText.length + separator.length
    el.focus()
    el.setSelectionRange(nextCursor, nextCursor)
  }
}

function scheduleSave() {
  if (props.readonly) return
  saveLocalDraft()
  if (timer) clearTimeout(timer)
  timer = setTimeout(flushSave, 1000)
}

async function flushSave() {
  if (timer) { clearTimeout(timer); timer = null }
  if (props.readonly) return
  saveLocalDraft()
  saving.value = true
  try {
    await store.updateShot(props.shot.id, {
      prompt: localPrompt.value,
      shot_type: localShotType.value,
      description: localDescription.value,
      notes: localNotes.value,
    })
    clearLocalDraft()
    const now = new Date()
    savedAt.value = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}:${now.getSeconds().toString().padStart(2,'0')}`
  } finally {
    saving.value = false
  }
}

onUnmounted(() => {
  if (!props.readonly && timer) { clearTimeout(timer); flushSave() }
  if (historyNoticeTimer) clearTimeout(historyNoticeTimer)
})

checkLocalDraft()
</script>
