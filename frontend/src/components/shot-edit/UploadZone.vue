<template>
  <div
    class="relative border-2 border-dashed rounded-lg transition-colors duration-150 p-4"
    :class="dragOver ? 'border-brand-500 bg-brand-500/10' : 'border-line hover:border-brand-500/50'"
    @dragover.prevent="handleDragOver"
    @dragleave="dragOver = false"
    @drop.prevent="handleDrop"
  >
    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      class="hidden"
      :disabled="readonly"
      @change="handleFileSelect"
    />

    <div class="flex flex-col items-center gap-2 py-2">
      <svg class="w-6 h-6 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
      </svg>
      <p class="text-sm text-ink-secondary">{{ readonly ? '只读模式不能上传图片' : '拖拽图片到此处' }}</p>
      <p v-if="!readonly" class="text-xs text-ink-muted">或</p>
      <button class="btn-secondary text-xs px-3 py-1.5" :disabled="readonly" @click="fileInput?.click()">
        浏览文件
      </button>
    </div>

    <div v-if="loading" class="absolute inset-0 bg-bg-panel/80 flex items-center justify-center rounded-lg">
      <svg class="w-5 h-5 animate-spin text-brand-500" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
      </svg>
    </div>

    <div v-if="error" class="mt-2 text-xs text-danger">{{ error }}</div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import type { Shot } from '@/types'

const props = withDefaults(defineProps<{
  shot: Shot
  readonly?: boolean
}>(), {
  readonly: false,
})
const store = useProjectStore()

const fileInput = ref<HTMLInputElement | null>(null)
const dragOver = ref(false)
const loading = ref(false)
const error = ref('')

async function uploadFile(file: File) {
  if (props.readonly) return
  if (!file.type.startsWith('image/')) {
    error.value = '请上传图片文件'
    return
  }
  loading.value = true
  error.value = ''
  try {
    await store.uploadShotImage(props.shot.id, file)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '上传失败'
  } finally {
    loading.value = false
    dragOver.value = false
  }
}

function handleDrop(e: DragEvent) {
  dragOver.value = false
  if (props.readonly) return
  const file = e.dataTransfer?.files[0]
  if (file) uploadFile(file)
}

function handleDragOver() {
  if (props.readonly) return
  dragOver.value = true
}

function handleFileSelect(e: Event) {
  if (props.readonly) return
  const file = (e.target as HTMLInputElement).files?.[0]
  if (file) uploadFile(file)
}
</script>
