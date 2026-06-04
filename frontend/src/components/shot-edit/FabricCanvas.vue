<template>
  <div :class="props.fillParent ? 'h-full min-h-0 flex flex-col gap-2' : 'space-y-2'">
    <!-- 模式切换 -->
    <div class="flex items-center gap-1 p-1 bg-bg-elevated rounded-lg w-fit border border-line">
      <button
        v-for="m in MODES"
        :key="m.value"
        class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors duration-150"
        :class="mode === m.value
          ? 'bg-bg-overlay text-ink-primary shadow-sm'
          : 'text-ink-secondary hover:text-ink-primary'"
        :disabled="readonly && m.value !== 'view'"
        @click="setMode(m.value)"
      >
        {{ m.label }}
      </button>
    </div>

    <!-- 画笔设置（手绘/修稿模式显示） -->
    <div v-if="mode === 'draw' || mode === 'mark'" class="flex items-center gap-3 flex-wrap">
      <div v-if="mode === 'draw'" class="flex items-center gap-1 p-1 rounded-lg border border-line bg-bg-elevated">
        <button
          v-for="tool in SKETCH_TOOLS"
          :key="tool.value"
          class="px-2.5 py-1 text-xs rounded-md transition-colors"
          :class="sketchTool === tool.value
            ? 'bg-brand-50 text-brand-400'
            : 'text-ink-secondary hover:text-ink-primary hover:bg-bg-overlay'"
          :disabled="readonly"
          :title="tool.title"
          @click="setSketchTool(tool.value)"
        >
          {{ tool.label }}
        </button>
      </div>

      <div v-if="mode !== 'draw' || sketchTool !== 'text'" class="flex items-center gap-1.5">
        <span class="text-xs text-ink-muted">粗细</span>
        <input
          v-model.number="brushSize"
          type="range" min="2" max="40"
          class="w-20 h-1.5 accent-brand-500"
          :disabled="readonly"
          @input="updateBrush"
        />
        <span class="text-xs text-ink-muted font-mono w-6">{{ brushSize }}</span>
      </div>

      <div v-if="mode === 'draw' && sketchTool === 'text'" class="flex items-center gap-1.5">
        <span class="text-xs text-ink-muted">字号</span>
        <input
          v-model.number="textSize"
          type="range" min="14" max="64"
          class="w-20 h-1.5 accent-brand-500"
          :disabled="readonly"
        />
        <span class="text-xs text-ink-muted font-mono w-6">{{ textSize }}</span>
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
            :disabled="readonly"
            @click="brushColor = c; updateBrush()"
          />
        </div>
      </div>

      <div v-if="mode === 'mark'" class="flex items-center gap-1.5">
        <span class="text-xs text-ink-muted">标记色</span>
        <span class="w-5 h-5 rounded-full bg-red-500 border-2 border-brand-500" />
      </div>

      <button class="text-xs text-ink-muted hover:text-red-500 transition-colors disabled:opacity-40 disabled:hover:text-ink-muted" :disabled="readonly" @click="clearCanvas">
        清除画布
      </button>
    </div>

    <!-- 视频预览 -->
    <div
      v-show="isVideoCurrent && currentMediaUrl"
      class="relative rounded-lg overflow-hidden bg-black"
      :class="props.fillParent ? 'min-h-0 flex-1' : ''"
      :style="containerStyle"
      @contextmenu.prevent="openCurrentContextMenu"
    >
      <video
        :src="currentMediaUrl || undefined"
        :poster="currentPosterUrl || undefined"
        class="w-full h-full object-contain"
        controls
        playsinline
        preload="metadata"
      />
      <div v-if="isGenerating" class="edit-canvas-glass-overlay">
        <div class="edit-canvas-glass-panel" aria-hidden="true">
          <span />
        </div>
        <span class="relative text-xs text-ink-muted">{{ taskLabel || '生成中...' }}</span>
      </div>
    </div>

    <!-- 画布容器 -->
    <div
      v-show="!isVideoCurrent || !currentMediaUrl"
      ref="canvasContainer"
      class="relative rounded-lg overflow-hidden bg-black"
      :class="props.fillParent ? 'min-h-0 flex-1' : ''"
      :style="containerStyle"
      @contextmenu.prevent="openCurrentContextMenu"
    >
      <canvas ref="canvasEl" />
      <input
        v-if="textEditor.open"
        ref="textInputEl"
        v-model="textEditor.value"
        class="absolute z-30 rounded-md border border-brand-500 bg-bg-panel/95 px-2 py-1 text-sm text-ink-primary shadow-xl outline-none"
        :style="{ left: `${textEditor.x}px`, top: `${textEditor.y}px`, width: '220px' }"
        placeholder="输入文字，回车确认"
        @pointerdown.stop
        @keydown.enter.prevent="commitTextAnnotation"
        @keydown.esc.prevent="cancelTextEditor"
        @blur="commitTextAnnotation"
      />
      <div v-if="isGenerating" class="edit-canvas-glass-overlay">
        <div class="edit-canvas-glass-panel" aria-hidden="true">
          <span />
        </div>
        <span class="relative text-xs text-ink-muted">{{ taskLabel || '生成中...' }}</span>
      </div>
      <button
        v-if="canPreviewImage"
        class="absolute right-3 top-3 z-20 w-8 h-8 rounded-full bg-black/45 flex items-center justify-center
               text-white/75 hover:text-white hover:bg-black/70 transition-colors shadow-sm"
        title="放大查看"
        @click="openViewer"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 3h6m0 0v6m0-6l-7 7M9 21H3m0 0v-6m0 6l7-7"/>
        </svg>
      </button>
    </div>

    <!-- 操作按钮 -->
    <div class="flex gap-2 flex-wrap" v-if="mode === 'draw' || mode === 'mark'">
      <button
        v-if="mode === 'draw' && !isVideoCurrent"
        class="btn-secondary text-sm flex items-center gap-1.5"
        :disabled="readonly || savingSketch"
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
        :disabled="readonly || markSaving"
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

    <div
      v-if="contextMenu.open"
      class="fixed z-[140] min-w-44 rounded-lg border border-line bg-bg-panel p-1 shadow-2xl"
      :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
      @click.stop
    >
      <button
        class="w-full rounded-md px-3 py-2 text-left text-xs text-ink-secondary hover:bg-bg-elevated hover:text-ink-primary"
        @click="handleOpenVersionFolder"
      >
        打开当前图片所在文件夹
      </button>
    </div>

    <Transition name="fade">
      <div
        v-if="viewerOpen && activeViewerUrl"
        class="fixed inset-0 z-[120] bg-black/90 backdrop-blur-sm"
        @click.self="closeViewer"
      >
        <button
          class="absolute top-5 right-5 z-10 w-10 h-10 rounded-full bg-white/10 text-white/80 flex items-center justify-center hover:bg-white/20 hover:text-white transition-colors"
          title="关闭"
          @click="closeViewer"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>

        <button
          class="absolute left-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center transition-colors"
          :class="canViewerPrev ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canViewerPrev"
          title="上一张"
          @click="viewerPrev"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>

        <button
          class="absolute right-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center transition-colors"
          :class="canViewerNext ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canViewerNext"
          title="下一张"
          @click="viewerNext"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
          </svg>
        </button>

        <div class="absolute left-1/2 top-5 -translate-x-1/2 z-10 px-4 py-2 rounded-full bg-black/40 text-white/90 text-sm backdrop-blur-sm border border-white/10 max-w-[min(90vw,720px)]">
          <div class="font-mono text-xs text-white/60 mb-0.5">
            v{{ activeViewerVersion?.version ?? '-' }} · {{ activeViewerIndex + 1 }} / {{ imageVersions.length }} · {{ Math.round(viewerZoom * 100) }}%
          </div>
          <div class="truncate">
            {{ props.shot.description || '未命名镜头' }}
          </div>
        </div>

        <button
          class="absolute right-5 bottom-5 z-10 rounded-full px-3 py-2 bg-white/10 text-white/80 text-xs hover:bg-white/20 hover:text-white transition-colors"
          title="重置缩放"
          @click="resetViewerZoom"
        >
          重置 {{ Math.round(viewerZoom * 100) }}%
        </button>

        <div
          class="h-full w-full overflow-hidden flex items-center justify-center px-14 py-16"
          :class="viewerZoom > 1 ? (viewerDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'"
          @wheel.prevent="handleViewerWheel"
          @mousedown="startViewerDrag"
          @mousemove="dragViewer"
          @mouseup="stopViewerDrag"
          @mouseleave="stopViewerDrag"
        >
          <img
            :src="activeViewerUrl"
            :alt="`${props.shot.description || '镜头图片'} v${activeViewerVersion?.version ?? ''}`"
            class="w-full h-full object-contain rounded-xl shadow-2xl select-none"
            :class="viewerDragging ? '' : 'transition-transform duration-100'"
            :style="{ transform: `translate3d(${viewerPanX}px, ${viewerPanY}px, 0) scale(${viewerZoom})` }"
            draggable="false"
          >
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskBadge } from '@/composables/useTaskBadge'
import { shotsApi } from '@/api/shots'
import type { Shot, ShotVersion } from '@/types'

type CanvasMode = 'view' | 'draw' | 'mark'
type SketchTool = 'pen' | 'rect' | 'ellipse' | 'arrow' | 'text'

const MODES = [
  { value: 'view' as CanvasMode, label: '查看' },
  { value: 'draw' as CanvasMode, label: '手绘草图' },
  // 中文说明：修稿标记流程尚未与导演退回意见打通，先隐藏入口，保留底层能力供后续升级。
]

const SKETCH_TOOLS = [
  { value: 'pen' as SketchTool, label: '画笔', title: '自由绘画' },
  { value: 'rect' as SketchTool, label: '方框', title: '拖拽框选区域' },
  { value: 'ellipse' as SketchTool, label: '圆圈', title: '拖拽圈选区域' },
  { value: 'arrow' as SketchTool, label: '箭头', title: '拖拽指向问题位置' },
  { value: 'text' as SketchTool, label: '文字', title: '点击画面输入文字标注' },
]

const SKETCH_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6', '#ffffff', '#000000']

const props = withDefaults(defineProps<{
  shot: Shot
  readonly?: boolean
  fillParent?: boolean
}>(), {
  readonly: false,
  fillParent: false,
})

const store = useProjectStore()
const { task, label: taskLabel } = useTaskBadge(props.shot.id)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const canvasContainer = ref<HTMLDivElement | null>(null)
const mode = ref<CanvasMode>('view')
const sketchTool = ref<SketchTool>('pen')
const brushSize = ref(10)
const textSize = ref(28)
const brushColor = ref('#ef4444')
const savingSketch = ref(false)
const markSaving = ref(false)
const error = ref('')
const viewerOpen = ref(false)
const activeViewerVersionNumber = ref<number | null>(null)
const viewerZoom = ref(1)
const viewerPanX = ref(0)
const viewerPanY = ref(0)
const viewerDragging = ref(false)
const viewerDragStart = ref({ x: 0, y: 0, panX: 0, panY: 0 })
const contextMenu = ref({ open: false, x: 0, y: 0 })
const textInputEl = ref<HTMLInputElement | null>(null)
const textEditor = ref({
  open: false,
  x: 0,
  y: 0,
  canvasX: 0,
  canvasY: 0,
  value: '',
})

let fabricCanvas: any = null
let Fabric: any = null
let resizeObserver: ResizeObserver | null = null
let activeShape: any = null
let shapeStart = { x: 0, y: 0 }
let shapeDrawing = false

const containerStyle = computed(() => ({
  width: '100%',
  ...(props.fillParent
    ? { height: '100%', minHeight: '12rem' }
    : { aspectRatio: '16/9' }),
}))

const imageUrl = computed(() => store.getCurrentImageUrl(props.shot))
const isGenerating = computed(() => task.value?.status === 'pending' || task.value?.status === 'running')
const currentVersion = computed(() => store.getCurrentVersion(props.shot))
const currentMediaUrl = computed(() => store.getCurrentMediaUrl(props.shot))
const currentPosterUrl = computed(() => {
  const current = currentVersion.value
  return current ? store.getVersionPosterUrl(props.shot, current.version) : null
})
const isVideoCurrent = computed(() => (currentVersion.value?.media_type ?? 'image') === 'video')
const imageVersions = computed(() => props.shot.versions.filter((version) => (version.media_type ?? 'image') === 'image'))
const canPreviewImage = computed(() => !!imageUrl.value && !!currentVersion.value && !isVideoCurrent.value)
const activeViewerIndex = computed(() => {
  if (!activeViewerVersionNumber.value) return -1
  return imageVersions.value.findIndex((version) => version.version === activeViewerVersionNumber.value)
})
const activeViewerVersion = computed<ShotVersion | null>(() => {
  const index = activeViewerIndex.value
  return index >= 0 ? imageVersions.value[index] : null
})
const activeViewerUrl = computed(() => (
  activeViewerVersion.value ? store.getVersionAssetUrl(props.shot, activeViewerVersion.value.version) : null
))
const canViewerPrev = computed(() => activeViewerIndex.value > 0)
const canViewerNext = computed(() => activeViewerIndex.value >= 0 && activeViewerIndex.value < imageVersions.value.length - 1)

function fitImageToCanvas(img: any, canvasWidth: number, canvasHeight: number) {
  const imgWidth = img.width || canvasWidth
  const imgHeight = img.height || canvasHeight
  const scale = Math.min(canvasWidth / imgWidth, canvasHeight / imgHeight)
  img.set({
    scaleX: scale,
    scaleY: scale,
    left: (canvasWidth - imgWidth * scale) / 2,
    top: (canvasHeight - imgHeight * scale) / 2,
    selectable: false,
    evented: false,
  })
}

async function addCurrentImageToCanvas() {
  if (!fabricCanvas || !Fabric || !imageUrl.value) return
  const img = await Fabric.FabricImage.fromURL(imageUrl.value, { crossOrigin: 'anonymous' })
  fitImageToCanvas(img, fabricCanvas.width, fabricCanvas.height)
  fabricCanvas.add(img)
  fabricCanvas.sendObjectToBack(img)
}

function resizeFabricCanvas() {
  if (!fabricCanvas || !canvasContainer.value) return
  const w = canvasContainer.value.clientWidth
  const h = props.fillParent
    ? canvasContainer.value.clientHeight
    : Math.round(w * 9 / 16)
  if (!w || !h) return
  fabricCanvas.setDimensions({ width: w, height: h })
  const objects = fabricCanvas.getObjects()
  const bg = objects.find((object: any) => !object.selectable && !object.evented && object.type === 'image')
  if (bg) fitImageToCanvas(bg, w, h)
  fabricCanvas.renderAll()
}

function closeContextMenu() {
  contextMenu.value.open = false
}

function openCurrentContextMenu(event: MouseEvent) {
  if (!currentVersion.value) return
  contextMenu.value = { open: true, x: event.clientX, y: event.clientY }
}

async function handleOpenVersionFolder() {
  const version = currentVersion.value?.version
  closeContextMenu()
  if (!version) return
  try {
    await shotsApi.openVersionFolder(props.shot.project_id, props.shot.id, version)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '打开文件夹失败'
  }
}

async function initFabric() {
  try {
    Fabric = await import('fabric')
    const { Canvas, FabricImage, PencilBrush } = Fabric

    if (!canvasEl.value || !canvasContainer.value) return

    const w = canvasContainer.value.clientWidth
    const h = props.fillParent
      ? canvasContainer.value.clientHeight
      : Math.round(w * 9 / 16)

    fabricCanvas = new Canvas(canvasEl.value, {
      width: w,
      height: h,
      isDrawingMode: false,
      selection: false,
    })

    if (imageUrl.value) {
      const img = await FabricImage.fromURL(imageUrl.value, { crossOrigin: 'anonymous' })
      fitImageToCanvas(img, w, h)
      fabricCanvas.add(img)
      fabricCanvas.sendObjectToBack(img)
    }

    fabricCanvas.freeDrawingBrush = new PencilBrush(fabricCanvas)
    fabricCanvas.on('mouse:down', startShapeDrawing)
    fabricCanvas.on('mouse:move', continueShapeDrawing)
    fabricCanvas.on('mouse:up', finishShapeDrawing)
    updateBrush()
    applyMode()
    resizeObserver = new ResizeObserver(() => resizeFabricCanvas())
    resizeObserver.observe(canvasContainer.value)
  } catch (e) {
    error.value = 'Fabric.js 加载失败：' + (e instanceof Error ? e.message : String(e))
  }
}

function applyMode() {
  if (!fabricCanvas || isVideoCurrent.value) return
  const useFreeDrawing = mode.value === 'mark' || (mode.value === 'draw' && sketchTool.value === 'pen')
  fabricCanvas.isDrawingMode = !props.readonly && useFreeDrawing
  fabricCanvas.defaultCursor = !props.readonly && mode.value === 'draw' && sketchTool.value !== 'pen'
    ? 'crosshair'
    : 'default'
  if (mode.value === 'draw' || mode.value === 'mark') updateBrush()
}

function setSketchTool(tool: SketchTool) {
  if (props.readonly) return
  cancelTextEditor()
  sketchTool.value = tool
  applyMode()
}

function setMode(m: CanvasMode) {
  if (props.readonly && m !== 'view') return
  cancelTextEditor()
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

function getCanvasPoint(event: any) {
  return fabricCanvas.getScenePoint
    ? fabricCanvas.getScenePoint(event.e)
    : fabricCanvas.getPointer(event.e)
}

function annotationStyle() {
  return {
    fill: 'transparent',
    stroke: brushColor.value,
    strokeWidth: brushSize.value,
    selectable: false,
    evented: false,
    objectCaching: false,
    // 中文说明：标识草图图形，切换背景图时保留，清空草图时可以准确移除。
    isSketchAnnotation: true,
  }
}

function createArrow(start: { x: number; y: number }, end: { x: number; y: number }) {
  const angle = Math.atan2(end.y - start.y, end.x - start.x)
  const headLength = Math.max(12, brushSize.value * 2.2)
  const left = {
    x: end.x - headLength * Math.cos(angle - Math.PI / 6),
    y: end.y - headLength * Math.sin(angle - Math.PI / 6),
  }
  const right = {
    x: end.x - headLength * Math.cos(angle + Math.PI / 6),
    y: end.y - headLength * Math.sin(angle + Math.PI / 6),
  }
  return new Fabric.Polyline([start, end, left, end, right], annotationStyle())
}

function createShape(end: { x: number; y: number }) {
  const left = Math.min(shapeStart.x, end.x)
  const top = Math.min(shapeStart.y, end.y)
  const width = Math.abs(end.x - shapeStart.x)
  const height = Math.abs(end.y - shapeStart.y)
  if (sketchTool.value === 'rect') {
    return new Fabric.Rect({ left, top, width, height, ...annotationStyle() })
  }
  if (sketchTool.value === 'ellipse') {
    return new Fabric.Ellipse({ left, top, rx: width / 2, ry: height / 2, ...annotationStyle() })
  }
  return createArrow(shapeStart, end)
}

function cancelTextEditor() {
  textEditor.value.open = false
  textEditor.value.value = ''
}

function openTextEditor(point: { x: number; y: number }) {
  if (textEditor.value.open) {
    commitTextAnnotation()
    return
  }
  const maxX = Math.max(8, (canvasContainer.value?.clientWidth ?? 228) - 228)
  const maxY = Math.max(8, (canvasContainer.value?.clientHeight ?? 42) - 42)
  textEditor.value = {
    open: true,
    x: Math.max(8, Math.min(point.x, maxX)),
    y: Math.max(8, Math.min(point.y, maxY)),
    canvasX: point.x,
    canvasY: point.y,
    value: '',
  }
  void nextTick(() => textInputEl.value?.focus())
}

function commitTextAnnotation() {
  if (!textEditor.value.open) return
  const text = textEditor.value.value.trim()
  if (text && fabricCanvas && Fabric) {
    // 中文说明：文字也作为草图批注对象保存，和方框、箭头共用同一套清除与版本逻辑。
    const label = new Fabric.Textbox(text, {
      left: textEditor.value.canvasX,
      top: textEditor.value.canvasY,
      width: Math.max(100, Math.min(280, fabricCanvas.width - textEditor.value.canvasX - 12)),
      fontSize: textSize.value,
      fontFamily: 'sans-serif',
      fontWeight: 500,
      fill: brushColor.value,
      selectable: false,
      evented: false,
      objectCaching: false,
      isSketchAnnotation: true,
    })
    fabricCanvas.add(label)
    fabricCanvas.renderAll()
  }
  cancelTextEditor()
}

function startShapeDrawing(event: any) {
  if (
    props.readonly ||
    isVideoCurrent.value ||
    mode.value !== 'draw' ||
    sketchTool.value === 'pen'
  ) return
  const point = getCanvasPoint(event)
  if (sketchTool.value === 'text') {
    openTextEditor({ x: point.x, y: point.y })
    return
  }
  shapeStart = { x: point.x, y: point.y }
  shapeDrawing = true
  activeShape = createShape(shapeStart)
  fabricCanvas.add(activeShape)
}

function continueShapeDrawing(event: any) {
  if (!shapeDrawing || !activeShape) return
  const point = getCanvasPoint(event)
  fabricCanvas.remove(activeShape)
  activeShape = createShape({ x: point.x, y: point.y })
  fabricCanvas.add(activeShape)
  fabricCanvas.renderAll()
}

function finishShapeDrawing(event: any) {
  if (!shapeDrawing) return
  const point = getCanvasPoint(event)
  const distance = Math.hypot(point.x - shapeStart.x, point.y - shapeStart.y)
  if (distance < 4 && activeShape) {
    fabricCanvas.remove(activeShape)
  }
  activeShape = null
  shapeDrawing = false
  fabricCanvas.renderAll()
}

function clearCanvas() {
  if (props.readonly) return
  if (!fabricCanvas) return
  cancelTextEditor()
  const objects = fabricCanvas.getObjects()
  const bgObjs = objects.filter((o: any) => o.type === 'image' && !o.selectable && !o.evented)
  fabricCanvas.clear()
  bgObjs.forEach((o: any) => fabricCanvas.add(o))
  fabricCanvas.renderAll()
}

function openViewer() {
  if (!canPreviewImage.value || !currentVersion.value) return
  activeViewerVersionNumber.value = currentVersion.value.version
  resetViewerZoom()
  viewerOpen.value = true
}

function closeViewer() {
  viewerOpen.value = false
  activeViewerVersionNumber.value = null
  resetViewerZoom()
}

function viewerPrev() {
  if (!canViewerPrev.value) return
  activeViewerVersionNumber.value = imageVersions.value[activeViewerIndex.value - 1]?.version ?? null
  resetViewerZoom()
}

function viewerNext() {
  if (!canViewerNext.value) return
  activeViewerVersionNumber.value = imageVersions.value[activeViewerIndex.value + 1]?.version ?? null
  resetViewerZoom()
}

function resetViewerZoom() {
  viewerZoom.value = 1
  resetViewerPan()
}

function resetViewerPan() {
  viewerPanX.value = 0
  viewerPanY.value = 0
  viewerDragging.value = false
}

function clampZoom(value: number) {
  return Math.min(4, Math.max(1, value))
}

function handleViewerWheel(event: WheelEvent) {
  const direction = event.deltaY < 0 ? 1 : -1
  viewerZoom.value = clampZoom(Number((viewerZoom.value + direction * 0.18).toFixed(2)))
  if (viewerZoom.value === 1) resetViewerPan()
}

function startViewerDrag(event: MouseEvent) {
  if (event.button !== 0 || viewerZoom.value <= 1) return
  event.preventDefault()
  viewerDragging.value = true
  viewerDragStart.value = {
    x: event.clientX,
    y: event.clientY,
    panX: viewerPanX.value,
    panY: viewerPanY.value,
  }
}

function dragViewer(event: MouseEvent) {
  if (!viewerDragging.value) return
  event.preventDefault()
  // 放大后允许像看图软件一样拖拽图片，方便检查非中心区域的细节。
  viewerPanX.value = viewerDragStart.value.panX + event.clientX - viewerDragStart.value.x
  viewerPanY.value = viewerDragStart.value.panY + event.clientY - viewerDragStart.value.y
}

function stopViewerDrag() {
  viewerDragging.value = false
}

function handleViewerKeydown(event: KeyboardEvent) {
  if (!viewerOpen.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeViewer()
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    viewerPrev()
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    viewerNext()
  }
}

async function saveSketch() {
  if (props.readonly) return
  if (!fabricCanvas) return
  commitTextAnnotation()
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
  if (props.readonly) return
  if (!fabricCanvas) return
  markSaving.value = true
  error.value = ''
  try {
    const dataUrl = fabricCanvas.toDataURL({ format: 'png', quality: 1 })
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    const file = new File([blob], '修稿标记.png', { type: 'image/png' })
    const { refsApi } = await import('@/api/references')
    await refsApi.upload(file, 'prop', '修稿标记')
    window.dispatchEvent(new CustomEvent('ref-updated'))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '修稿标记保存失败'
  } finally {
    markSaving.value = false
  }
}

watch([imageUrl, isVideoCurrent], async () => {
  if (!fabricCanvas || !Fabric || isVideoCurrent.value) return
  // 中文说明：视频和图片版本切换时保留同一个画布，切回图片后先恢复尺寸再装载图片。
  await nextTick()
  resizeFabricCanvas()
  const objects = fabricCanvas.getObjects()
  const drawPaths = objects.filter((o: any) => o.selectable || o.evented || o.type === 'path' || o.isSketchAnnotation)
  fabricCanvas.clear()
  await addCurrentImageToCanvas()
  drawPaths.forEach((p: any) => fabricCanvas.add(p))
  fabricCanvas.renderAll()
})

watch(isVideoCurrent, (value) => {
  if (!fabricCanvas) return
  if (value) {
    cancelTextEditor()
    fabricCanvas.isDrawingMode = false
  } else {
    applyMode()
  }
})

watch(() => props.readonly, (readonly) => {
  if (readonly) {
    cancelTextEditor()
    mode.value = 'view'
  }
  applyMode()
})

watch(viewerOpen, (open) => {
  if (open) {
    window.addEventListener('keydown', handleViewerKeydown)
  } else {
    window.removeEventListener('keydown', handleViewerKeydown)
  }
})

watch(imageVersions, (versions) => {
  if (!viewerOpen.value) return
  if (!versions.length) {
    closeViewer()
    return
  }
  if (activeViewerVersionNumber.value && versions.some((version) => version.version === activeViewerVersionNumber.value)) {
    return
  }
  activeViewerVersionNumber.value = versions[0]?.version ?? null
})

onMounted(() => {
  nextTick(initFabric)
  window.addEventListener('click', closeContextMenu)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  fabricCanvas?.dispose()
  window.removeEventListener('keydown', handleViewerKeydown)
  window.removeEventListener('click', closeContextMenu)
})
</script>

<style scoped>
.edit-canvas-glass-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  overflow: hidden;
  border: 1px solid rgba(143, 115, 255, 0.22);
  background: rgba(10, 12, 18, 0.42);
  backdrop-filter: blur(14px) saturate(130%);
  -webkit-backdrop-filter: blur(14px) saturate(130%);
}

.edit-canvas-glass-overlay::before {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(115deg, transparent 15%, rgba(255, 255, 255, 0.16) 38%, transparent 62%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.08), transparent);
  transform: translateX(-120%);
  animation: edit-canvas-glass-sweep 1.8s ease-in-out infinite;
}

.edit-canvas-glass-panel {
  position: relative;
  width: 4.75rem;
  height: 0.5rem;
  overflow: hidden;
  border: 1px solid rgba(180, 160, 255, 0.34);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  box-shadow:
    inset 0 0 12px rgba(255, 255, 255, 0.16),
    0 8px 26px rgba(0, 0, 0, 0.22);
}

.edit-canvas-glass-panel span {
  position: absolute;
  inset: 0 auto 0 -35%;
  width: 42%;
  border-radius: inherit;
  background: linear-gradient(90deg, transparent, rgba(180, 140, 255, 0.95), transparent);
  animation: edit-canvas-glass-progress 1.25s ease-in-out infinite;
}

@keyframes edit-canvas-glass-sweep {
  0% {
    transform: translateX(-120%);
  }
  55%,
  100% {
    transform: translateX(120%);
  }
}

@keyframes edit-canvas-glass-progress {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(320%);
  }
}
</style>
