<template>
  <div class="space-y-2">
    <!-- 模式切换 -->
    <div class="flex items-center gap-1 p-1 bg-bg-elevated rounded-lg w-fit border border-line">
      <button
        v-for="m in MODES"
        :key="m.value"
        class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors duration-150"
        :class="mode === m.value
          ? 'bg-bg-overlay text-ink-primary shadow-sm'
          : 'text-ink-secondary hover:text-ink-primary'"
        @click="setMode(m.value)"
      >
        {{ m.label }}
      </button>
    </div>

    <!-- 画笔设置（手绘/修稿模式显示） -->
    <div v-if="mode === 'draw' || mode === 'mark'" class="flex items-center gap-3 flex-wrap">
      <div class="flex items-center gap-1.5">
        <span class="text-xs text-ink-muted">粗细</span>
        <input
          v-model.number="brushSize"
          type="range" min="2" max="40"
          class="w-20 h-1.5 accent-brand-500"
          @input="updateBrush"
        />
        <span class="text-xs text-ink-muted font-mono w-6">{{ brushSize }}</span>
      </div>

      <div v-if="mode === 'draw'" class="flex items-center gap-1.5">
        <span class="text-xs text-ink-muted">颜色</span>
        <div class="flex gap-1">
          <button
            v-for="c in SKETCH_COLORS"
            :key="c"
            class="w-5 h-5 rounded-full border-2 transition-transform hover:scale-110"
            :class="brushColor === c ? 'border-brand-500 scale-110' : 'border-transparent'"
            :style="{ background: c }"
            @click="brushColor = c; updateBrush()"
          />
        </div>
      </div>

      <div v-if="mode === 'mark'" class="flex items-center gap-1.5">
        <span class="text-xs text-ink-muted">标记色</span>
        <span class="w-5 h-5 rounded-full bg-red-500 border-2 border-brand-500" />
      </div>

      <button class="text-xs text-ink-muted hover:text-red-500 transition-colors" @click="clearCanvas">
        清除画布
      </button>
    </div>

    <!-- 视频预览 -->
    <div
      v-if="isVideoCurrent && currentMediaUrl"
      class="relative rounded-lg overflow-hidden bg-black"
      :style="containerStyle"
    >
      <video
        :src="currentMediaUrl"
        :poster="currentPosterUrl || undefined"
        class="w-full h-full object-contain"
        controls
        playsinline
        preload="metadata"
      />
    </div>

    <!-- 画布容器 -->
    <div
      v-else
      ref="canvasContainer"
      class="relative rounded-lg overflow-hidden bg-black"
      :style="containerStyle"
    >
      <canvas ref="canvasEl" />
    </div>

    <!-- 操作按钮 -->
    <div class="flex gap-2 flex-wrap" v-if="mode === 'draw' || mode === 'mark'">
      <button
        v-if="mode === 'draw' && !isVideoCurrent"
        class="btn-secondary text-sm flex items-center gap-1.5"
        :disabled="savingSketch"
        @click="saveSketch"
      >
        <svg v-if="savingSketch" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        {{ savingSketch ? '保存中...' : '保存草图' }}
      </button>

      <button
        v-if="mode === 'mark' && !isVideoCurrent"
        class="btn-primary text-sm flex items-center gap-1.5"
        :disabled="markSaving"
        @click="handleMarkSave"
      >
        <svg v-if="markSaving" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        <span>{{ markSaving ? '保存中...' : '确认修稿' }}</span>
      </button>
    </div>

    <div v-if="error" class="text-xs text-danger">{{ error }}</div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import type { Shot } from '@/types'

type CanvasMode = 'view' | 'draw' | 'mark'

const MODES = [
  { value: 'view' as CanvasMode, label: '查看' },
  { value: 'draw' as CanvasMode, label: '手绘草图' },
  { value: 'mark' as CanvasMode, label: '修稿标记' },
]

const SKETCH_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6', '#ffffff', '#000000']

const props = defineProps<{ shot: Shot }>()

const store = useProjectStore()
const canvasEl = ref<HTMLCanvasElement | null>(null)
const canvasContainer = ref<HTMLDivElement | null>(null)
const mode = ref<CanvasMode>('view')
const brushSize = ref(10)
const brushColor = ref('#ef4444')
const savingSketch = ref(false)
const markSaving = ref(false)
const error = ref('')

let fabricCanvas: any = null
let Fabric: any = null

const containerStyle = computed(() => ({
  aspectRatio: '16/9',
  width: '100%',
}))

const imageUrl = computed(() => store.getCurrentImageUrl(props.shot))
const currentVersion = computed(() => store.getCurrentVersion(props.shot))
const currentMediaUrl = computed(() => store.getCurrentMediaUrl(props.shot))
const currentPosterUrl = computed(() => {
  const current = currentVersion.value
  return current ? store.getVersionPosterUrl(props.shot, current.version) : null
})
const isVideoCurrent = computed(() => (currentVersion.value?.media_type ?? 'image') === 'video')

async function initFabric() {
  try {
    Fabric = await import('fabric')
    const { Canvas, FabricImage, PencilBrush } = Fabric

    if (!canvasEl.value || !canvasContainer.value) return

    const w = canvasContainer.value.clientWidth
    const h = Math.round(w * 9 / 16)

    fabricCanvas = new Canvas(canvasEl.value, {
      width: w,
      height: h,
      isDrawingMode: false,
      selection: false,
    })

    if (imageUrl.value) {
      const img = await FabricImage.fromURL(imageUrl.value, { crossOrigin: 'anonymous' })
      img.scaleToWidth(w)
      img.scaleToHeight(h)
      img.set({ left: 0, top: 0, selectable: false, evented: false })
      fabricCanvas.add(img)
      fabricCanvas.sendObjectToBack(img)
    }

    fabricCanvas.freeDrawingBrush = new PencilBrush(fabricCanvas)
    updateBrush()
    applyMode()
  } catch (e) {
    error.value = 'Fabric.js 加载失败：' + (e instanceof Error ? e.message : String(e))
  }
}

function applyMode() {
  if (!fabricCanvas || isVideoCurrent.value) return
  fabricCanvas.isDrawingMode = mode.value === 'draw' || mode.value === 'mark'
  if (mode.value === 'draw' || mode.value === 'mark') updateBrush()
}

function setMode(m: CanvasMode) {
  mode.value = m
  if (m === 'mark') {
    brushColor.value = 'rgba(239,68,68,0.85)'
  } else if (m === 'draw') {
    brushColor.value = '#ef4444'
  }
  applyMode()
}

function updateBrush() {
  if (!fabricCanvas?.freeDrawingBrush) return
  fabricCanvas.freeDrawingBrush.color = brushColor.value
  fabricCanvas.freeDrawingBrush.width = brushSize.value
}

function clearCanvas() {
  if (!fabricCanvas) return
  const objects = fabricCanvas.getObjects()
  const bgObjs = objects.filter((o: any) => !o.selectable && !o.evented)
  fabricCanvas.clear()
  bgObjs.forEach((o: any) => fabricCanvas.add(o))
  fabricCanvas.renderAll()
}

async function saveSketch() {
  if (!fabricCanvas) return
  savingSketch.value = true
  error.value = ''
  try {
    const dataUrl = fabricCanvas.toDataURL({ format: 'png', quality: 1 })
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    await store.saveShotSketch(props.shot.id, blob)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    savingSketch.value = false
  }
}

async function handleMarkSave() {
  if (!fabricCanvas) return
  markSaving.value = true
  error.value = ''
  try {
    const dataUrl = fabricCanvas.toDataURL({ format: 'png', quality: 1 })
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    const file = new File([blob], '修稿标记.png', { type: 'image/png' })
    const { refsApi } = await import('@/api/references')
    await refsApi.upload(props.shot.project_id, file, 'prop', '修稿标记')
    window.dispatchEvent(new CustomEvent('ref-updated', { detail: props.shot.project_id }))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '修稿标记保存失败'
  } finally {
    markSaving.value = false
  }
}

watch([imageUrl, isVideoCurrent], async () => {
  if (!fabricCanvas || !Fabric || isVideoCurrent.value) return
  const objects = fabricCanvas.getObjects()
  const drawPaths = objects.filter((o: any) => o.selectable || o.evented || o.type === 'path')
  fabricCanvas.clear()
  if (imageUrl.value) {
    const img = await Fabric.FabricImage.fromURL(imageUrl.value, { crossOrigin: 'anonymous' })
    const w = fabricCanvas.width
    const h = fabricCanvas.height
    img.scaleToWidth(w)
    img.scaleToHeight(h)
    img.set({ left: 0, top: 0, selectable: false, evented: false })
    fabricCanvas.add(img)
    fabricCanvas.sendObjectToBack(img)
  }
  drawPaths.forEach((p: any) => fabricCanvas.add(p))
  fabricCanvas.renderAll()
})

watch(isVideoCurrent, (value) => {
  if (!fabricCanvas) return
  if (value) {
    fabricCanvas.isDrawingMode = false
  } else {
    applyMode()
  }
})

onMounted(() => {
  nextTick(initFabric)
})

onBeforeUnmount(() => {
  fabricCanvas?.dispose()
})
</script>
