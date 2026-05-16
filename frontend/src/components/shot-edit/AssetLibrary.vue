<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between">
      <div>
        <div class="label mb-0">项目资产库</div>
        <p class="mt-1 text-xs text-ink-muted">按分类管理素材，点击或拖拽投放到右侧激活槽位</p>
      </div>
      <span class="text-xs text-ink-muted">{{ filteredRefs.length }} / {{ refs.length }}</span>
    </div>

    <div class="grid grid-cols-3 gap-1 p-1 bg-bg-elevated rounded-xl border border-line">
      <button
        v-for="tab in tabs"
        :key="tab.value"
        class="px-3 py-2 text-sm rounded-lg transition-all"
        :class="activeType === tab.value
          ? 'bg-brand-50 text-brand-400 border border-brand-500/40'
          : 'text-ink-secondary hover:text-ink-primary hover:bg-bg-overlay border border-transparent'"
        @click="activeType = tab.value"
      >
        {{ tab.label }}
      </button>
    </div>

    <div v-if="refs.length === 0" class="rounded-xl border border-dashed border-brand-500/40 bg-brand-50/60 p-4 text-center space-y-2">
      <p class="text-sm text-brand-400 font-medium">全局资产库为空</p>
      <p class="text-xs text-ink-muted">
        将角色/场景/道具的参考图放入
        <code class="bg-bg-base px-1 rounded text-brand-400">assets/characters/</code>、
        <code class="bg-bg-base px-1 rounded text-brand-400">scenes/</code>、
        <code class="bg-bg-base px-1 rounded text-brand-400">props/</code>
        目录，然后点击右上角"同步资产"即可导入。
      </p>
    </div>

    <div v-if="filteredRefs.length > 0" class="grid grid-cols-3 gap-2 max-h-[28rem] overflow-y-auto">
      <div
        v-for="ref in filteredRefs"
        :key="ref.id"
        class="group relative rounded-lg overflow-hidden bg-bg-base border border-line hover:border-line-hover transition-all text-left cursor-pointer"
        style="aspect-ratio:1/1;"
        draggable="true"
        @click="emit('assign', { kind: 'asset', asset_id: ref.id })"
        @dragstart="handleDragStart($event, ref)"
      >
        <img
          :src="`/images/refs/${ref.filename}`"
          :alt="ref.name"
          class="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
        />
        <div class="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/60 text-[10px] text-white/85">
          {{ TYPE_LABELS[ref.type] }}
        </div>
        <div class="absolute inset-x-0 bottom-0 bg-black/60 px-1.5 py-1">
          <span class="text-[10px] text-white/80 truncate block">{{ ref.name }}</span>
        </div>
        <div class="absolute inset-0 opacity-0 group-hover:opacity-100 bg-black/45 transition-opacity flex items-center justify-center">
          <span class="px-2 py-1 rounded-full bg-white/10 text-[10px] text-white/90">点击投放</span>
        </div>
        <button
          class="absolute top-1 right-1 z-10 w-6 h-6 rounded-full bg-black/50 hover:bg-danger/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
          title="删除资产"
          @click.stop="deleteRef(ref.id)"
        >
          <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>
      </div>
    </div>
    <div v-else class="rounded-xl border border-dashed border-line p-4 text-sm text-ink-muted text-center">
      当前分类还没有素材
    </div>

    <div class="flex items-center gap-2">
      <div class="flex-1 border-t border-line"/>
      <span class="text-xs text-ink-disabled">或直接拖拽 / 粘贴上传</span>
      <div class="flex-1 border-t border-line"/>
    </div>

    <div
      class="relative rounded-xl border border-dashed transition-all duration-150 p-3"
      :class="dragOver ? 'border-brand-500 bg-brand-50' : 'border-line hover:border-line-hover bg-bg-elevated'"
      @dragover.prevent="dragOver = true"
      @dragleave="dragOver = false"
      @drop.prevent="handleDrop"
    >
      <input ref="fileInput" type="file" accept="image/*" multiple class="hidden" @change="handleFileSelect"/>
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs text-ink-muted">上传后自动归入当前分类</p>
        <div class="flex items-center gap-2">
          <select v-model="uploadType" class="input text-xs py-1 px-2 w-24" :disabled="uploading">
            <option value="character">人物</option>
            <option value="scene">场景</option>
            <option value="prop">道具</option>
          </select>
          <button
            class="w-7 h-7 rounded-full flex items-center justify-center text-white"
            :class="uploading ? 'opacity-50' : 'hover:shadow-glow-brand'"
            style="background: linear-gradient(135deg, #b44fff, #7b2fff);"
            :disabled="uploading"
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
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { refsApi } from '@/api/references'
import type { AssetType, MaterialSource, RefAsset } from '@/types'

const TYPE_LABELS: Record<AssetType, string> = {
  character: '人物',
  scene: '场景',
  prop: '道具',
}

const tabs: Array<{ value: AssetType; label: string }> = [
  { value: 'character', label: '人物' },
  { value: 'scene', label: '场景' },
  { value: 'prop', label: '道具' },
]

const emit = defineEmits<{ assign: [material: MaterialSource] }>()

const refs = ref<RefAsset[]>([])
const activeType = ref<AssetType>('character')
const uploading = ref(false)
const dragOver = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const uploadType = ref<AssetType>('character')

const filteredRefs = computed(() => refs.value.filter((item) => item.type === activeType.value))

function onRefUpdated() {
  void loadRefs()
}

function buildDragPayload(refAsset: RefAsset) {
  return JSON.stringify({
    kind: 'asset',
    asset_id: refAsset.id,
    asset_type: refAsset.type,
  })
}

function handleDragStart(event: DragEvent, refAsset: RefAsset) {
  event.dataTransfer?.setData('application/storyboard-material', buildDragPayload(refAsset))
  event.dataTransfer?.setData('text/plain', buildDragPayload(refAsset))
  event.dataTransfer!.effectAllowed = 'copy'
}

async function loadRefs() {
  refs.value = await refsApi.list()
}

onMounted(() => {
  void loadRefs()
  window.addEventListener('ref-updated', onRefUpdated)
  window.addEventListener('paste', onPaste)
})

async function uploadFiles(files: FileList | File[]) {
  uploading.value = true
  try {
    const imported: RefAsset[] = []
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue
      imported.push(await refsApi.upload(file, uploadType.value))
    }
    if (imported.length > 0) {
      refs.value.push(...imported)
      activeType.value = uploadType.value
      window.dispatchEvent(new CustomEvent('ref-updated'))
    }
  } finally {
    uploading.value = false
    dragOver.value = false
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

async function deleteRef(id: string) {
  await refsApi.delete(id)
  refs.value = refs.value.filter((item) => item.id !== id)
  window.dispatchEvent(new CustomEvent('ref-updated'))
}

function onPaste(event: ClipboardEvent) {
  const items = event.clipboardData?.items
  if (!items) return
  for (const item of Array.from(items)) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) {
        void uploadFiles([file])
      }
    }
  }
}
</script>
