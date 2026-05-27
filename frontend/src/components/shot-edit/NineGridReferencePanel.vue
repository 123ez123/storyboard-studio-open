<template>
  <div class="rounded-xl border border-line bg-bg-elevated/70 px-3 py-2">
    <div class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <p class="text-xs font-medium text-ink-primary">九宫格参考</p>
        <p class="mt-0.5 text-[11px] text-ink-muted">单击或拖拽到图生图素材</p>
      </div>
      <button class="text-[11px] text-ink-muted hover:text-ink-primary" :disabled="loading" @click="loadBoard">
        {{ loading ? '读取中' : '刷新' }}
      </button>
    </div>

    <div v-if="items.length" class="mt-2 flex gap-2 overflow-x-auto pb-1">
      <div
        v-for="item in items"
        :key="`${item.group.id}-${item.version.version}`"
        class="group relative shrink-0 w-32 rounded-lg border border-line bg-bg-base p-1.5 transition-colors"
        :class="readonly ? 'opacity-70' : 'hover:border-brand-500/50 hover:bg-brand-50/50'"
        draggable="true"
        @dragstart="handleDragStart($event, item)"
      >
        <button
          class="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-0 shadow-md backdrop-blur transition hover:bg-black/75 group-hover:opacity-100"
          title="放大查看"
          @click.stop.prevent="openPreview(item.version.public_url, item.group.title)"
        >
          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M10.5 18a7.5 7.5 0 1 1 5.3-2.2L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            <path d="M10.5 7.5v6M7.5 10.5h6" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </button>
        <button
          class="block w-full text-left"
          :disabled="readonly"
          :title="item.group.title"
          @click="assign(item)"
        >
          <div class="overflow-hidden rounded-md border border-line bg-black" style="aspect-ratio: 16/9;">
            <img
              :src="item.version.public_url"
              :alt="item.group.title"
              class="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
          </div>
          <p class="mt-1 truncate text-[11px] text-ink-primary">{{ item.group.title }}</p>
          <p class="text-[10px] text-ink-muted">v{{ item.version.version }}</p>
        </button>
        <a
          class="mt-1 block rounded-md px-2 py-1 text-center text-[10px] text-ink-muted hover:bg-bg-elevated hover:text-ink-primary"
          :href="item.version.public_url"
          :download="item.version.filename"
          @click.stop
        >
          下载
        </a>
      </div>
    </div>

    <p v-else class="mt-2 text-xs text-ink-muted">
      暂无已生成九宫格。
    </p>

    <ImagePreviewModal
      v-if="previewImage"
      :image-url="previewImage.url"
      :title="previewImage.title"
      @close="previewImage = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { nineGridApi } from '@/api/nineGrid'
import ImagePreviewModal from '@/components/common/ImagePreviewModal.vue'
import type { MaterialSource, NineGridBoard, NineGridGroup, NineGridVersion } from '@/types'

const props = defineProps<{
  projectId: string
  readonly?: boolean
}>()

const emit = defineEmits<{
  assign: [material: MaterialSource]
}>()

const loading = ref(false)
const board = ref<NineGridBoard | null>(null)
const previewImage = ref<{ url: string; title: string } | null>(null)

const items = computed(() => {
  const result: Array<{ group: NineGridGroup; version: NineGridVersion }> = []
  for (const group of board.value?.groups ?? []) {
    const version = group.versions[group.versions.length - 1]
    if (!version?.public_url) continue
    result.push({ group, version })
  }
  return result
})

function toMaterial(item: { group: NineGridGroup; version: NineGridVersion }): MaterialSource {
  return {
    kind: 'nine-grid-version',
    group_id: item.group.id,
    version: item.version.version,
    public_url: item.version.public_url,
    title: item.group.title,
  }
}

function assign(item: { group: NineGridGroup; version: NineGridVersion }) {
  if (props.readonly) return
  emit('assign', toMaterial(item))
}

function openPreview(url: string | undefined, title: string) {
  if (!url) return
  previewImage.value = { url, title }
}

function handleDragStart(event: DragEvent, item: { group: NineGridGroup; version: NineGridVersion }) {
  if (props.readonly) return
  const payload = JSON.stringify(toMaterial(item))
  event.dataTransfer?.setData('application/storyboard-material', payload)
  event.dataTransfer?.setData('text/plain', payload)
  event.dataTransfer!.effectAllowed = 'copy'
}

async function loadBoard() {
  loading.value = true
  try {
    board.value = await nineGridApi.get(props.projectId)
  } finally {
    loading.value = false
  }
}

onMounted(loadBoard)
</script>
