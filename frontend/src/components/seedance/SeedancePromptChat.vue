<template>
  <Teleport :to="popupTarget || 'body'">
  <div
    class="fixed left-0 top-0 z-[190] will-change-transform"
    :style="panelStyle"
  >
    <button
      v-if="!open"
      type="button"
      class="flex items-center gap-2 rounded-full border border-brand-500/30 bg-bg-panel px-4 py-3 text-sm font-medium text-ink-primary shadow-2xl transition-colors hover:border-brand-500/60 hover:text-brand-400"
      title="打开 DeepSeek 提示词助手"
      @pointerdown="startDrag"
      @click="openFromCollapsed"
    >
      <span class="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500 text-white">D</span>
      <span>DeepSeek 提示词助手</span>
    </button>

    <section
      v-else
      class="flex flex-col overflow-hidden bg-bg-panel shadow-2xl"
      :class="detached
        ? 'h-screen w-screen border-0'
        : 'h-[min(72vh,620px)] w-[min(92vw,420px)] rounded-xl border border-line'"
    >
      <header
        class="flex select-none items-center justify-between gap-3 border-b border-line px-4 py-3"
        :class="detached ? 'cursor-default' : 'cursor-move'"
        :title="detached ? '' : '拖拽移动窗口'"
        @pointerdown="handleHeaderPointerDown"
      >
        <div class="min-w-0">
          <p class="truncate text-sm font-semibold text-ink-primary">DeepSeek · Seedance 2.0 专家</p>
          <p class="truncate text-xs text-ink-muted">{{ currentCard?.title || '请选择卡片' }}</p>
        </div>
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted hover:border-brand-500/40 hover:text-brand-400"
            :title="detached ? '返回页面' : '在独立窗口打开，可拖到另一块屏幕'"
            @pointerdown.stop
            @click="toggleDetachedWindow"
          >
            <svg v-if="!detached" class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 5h5v5m0-5-7 7M10 7H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4"/>
            </svg>
            <svg v-else class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 15 4 20m0 0v-5m0 5h5M15 9l5-5m0 0h-5m5 0v5"/>
            </svg>
          </button>
          <button
            type="button"
            class="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted hover:border-warning/50 hover:text-warning disabled:cursor-not-allowed disabled:opacity-50"
            title="清空当前项目对话"
            :disabled="loading || sending || !messages.length"
            @pointerdown.stop
            @click="clearChat"
          >
            <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7h16m-2 0-.7 12.2A2 2 0 0 1 15.3 21H8.7a2 2 0 0 1-2-1.8L6 7m3 0V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
          <button
            type="button"
            class="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted hover:border-brand-500/40 hover:text-brand-400"
            title="折叠"
            @pointerdown.stop
            @click="open = false"
          >
            <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 12H6"/>
            </svg>
          </button>
        </div>
      </header>

      <div ref="scrollRef" class="min-h-0 flex-1 space-y-3 overflow-y-auto bg-bg-elevated/45 px-3 py-3">
        <div v-if="loading" class="rounded-lg border border-line bg-bg-panel px-3 py-3 text-sm text-ink-muted">
          正在读取当前项目的对话...
        </div>
        <div v-else-if="!messages.length" class="flex min-h-24 items-center justify-center text-sm text-ink-muted">
          问我任何关于当前卡片的问题
        </div>
        <article
          v-for="message in messages"
          :key="message.id"
          class="rounded-lg border px-3 py-2 text-sm leading-6"
          :class="message.role === 'user'
            ? 'ml-8 border-brand-500/25 bg-brand-50 text-ink-primary'
            : assistantMessageClass(message.content)"
        >
          <div class="mb-1 flex items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>{{ message.role === 'user' ? '你' : assistantLabel(message.content) }}</span>
            <button
              v-if="message.role === 'assistant' && suggestedPrompt(message.content)"
              type="button"
              class="rounded-md border border-line px-2 py-0.5 text-[11px] text-ink-secondary hover:border-brand-500/40 hover:text-brand-400"
              title="把这条回复里的优化版提示词写入当前卡片"
              :disabled="!currentCard"
              @click="applyAssistantMessage(message.content)"
            >
              采用
            </button>
          </div>
          <p class="whitespace-pre-wrap">{{ message.content }}</p>
        </article>
        <article
          v-if="sending"
          class="mr-8 rounded-lg border border-brand-500/25 bg-brand-50 px-3 py-2 text-sm leading-6 text-ink-secondary"
        >
          <div class="mb-1 text-[11px] font-medium text-brand-400">Seedance 2.0 专家</div>
          <div class="flex items-center gap-2 text-ink-muted">
            <span class="flex gap-1">
              <i class="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-400" />
              <i class="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-400 [animation-delay:120ms]" />
              <i class="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-400 [animation-delay:240ms]" />
            </span>
            <span>正在审片...</span>
          </div>
        </article>
      </div>

      <div v-if="error" class="border-t border-danger/20 bg-danger-bg px-4 py-2 text-xs leading-5 text-danger">
        {{ error }}
      </div>

      <form class="border-t border-line p-3" @submit.prevent="sendMessage">
        <textarea
          v-model="draft"
          class="input min-h-[82px] w-full resize-none text-sm leading-6"
          placeholder="问 DeepSeek：这条提示词有什么问题？帮我改成更适合 Seedance2.0 的版本。"
          :disabled="sending || !currentCard"
          @keydown="handleDraftKeydown"
        />
        <div class="mt-2">
          <button class="btn-primary w-full px-4 py-2 text-sm" type="submit" :disabled="sending || !draft.trim() || !currentCard">
            发送
          </button>
        </div>
      </form>
    </section>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { seedanceApi, type SeedancePromptChatMessage, type SeedancePromptChatCardContext } from '@/api/seedance'
import type { SeedanceCard } from '@/types'

const props = defineProps<{
  projectId: string
  currentCard: SeedanceCard | null
}>()

const emit = defineEmits<{
  'apply-prompt': [prompt: string]
}>()

const open = ref(false)
const loading = ref(false)
const sending = ref(false)
const draft = ref('')
const error = ref('')
const messages = ref<SeedancePromptChatMessage[]>([])
const scrollRef = ref<HTMLElement | null>(null)
const popupTarget = shallowRef<HTMLElement | null>(null)
const position = reactive({ left: 0, top: 0 })
const dragging = reactive({ active: false, offsetX: 0, offsetY: 0, startX: 0, startY: 0, moved: false })

const PANEL_WIDTH = 420
const PANEL_HEIGHT = 620
const COLLAPSED_WIDTH = 230
const COLLAPSED_HEIGHT = 56
const POSITION_KEY = 'seedance_prompt_chat_position'

const currentCard = computed(() => props.currentCard)
const detached = computed(() => Boolean(popupTarget.value))
const panelStyle = computed(() => ({
  transform: detached.value ? 'translate3d(0, 0, 0)' : `translate3d(${position.left}px, ${position.top}px, 0)`,
}))

let dragFrame: number | null = null
let pendingLeft = 0
let pendingTop = 0
let popupWindow: Window | null = null

function panelSize() {
  return open.value
    ? { width: Math.min(window.innerWidth * 0.92, PANEL_WIDTH), height: Math.min(window.innerHeight * 0.72, PANEL_HEIGHT) }
    : { width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT }
}

function boundedPosition(left = position.left, top = position.top) {
  if (typeof window === 'undefined') return { left, top }
  const size = panelSize()
  return {
    left: Math.max(8, Math.min(left, window.innerWidth - size.width - 8)),
    top: Math.max(8, Math.min(top, window.innerHeight - size.height - 8)),
  }
}

function clampPosition(left = position.left, top = position.top) {
  const bounded = boundedPosition(left, top)
  position.left = bounded.left
  position.top = bounded.top
}

function scheduleDragPosition(left: number, top: number) {
  const bounded = boundedPosition(left, top)
  pendingLeft = bounded.left
  pendingTop = bounded.top
  if (dragFrame !== null) return
  dragFrame = window.requestAnimationFrame(() => {
    dragFrame = null
    position.left = pendingLeft
    position.top = pendingTop
  })
}

function savePosition() {
  localStorage.setItem(POSITION_KEY, JSON.stringify({ left: position.left, top: position.top }))
}

function restorePosition() {
  const fallbackLeft = Math.max(8, window.innerWidth - COLLAPSED_WIDTH - 20)
  const fallbackTop = Math.max(8, window.innerHeight - COLLAPSED_HEIGHT - 20)
  try {
    const saved = JSON.parse(localStorage.getItem(POSITION_KEY) || '{}')
    position.left = Number.isFinite(saved.left) ? saved.left : fallbackLeft
    position.top = Number.isFinite(saved.top) ? saved.top : fallbackTop
  } catch {
    position.left = fallbackLeft
    position.top = fallbackTop
  }
  clampPosition()
}

function startDrag(event: PointerEvent) {
  if (event.button !== 0 || detached.value) return
  dragging.active = true
  dragging.offsetX = event.clientX - position.left
  dragging.offsetY = event.clientY - position.top
  dragging.startX = event.clientX
  dragging.startY = event.clientY
  dragging.moved = false
  window.addEventListener('pointermove', handleDrag)
  window.addEventListener('pointerup', stopDrag)
}

function handleDrag(event: PointerEvent) {
  if (!dragging.active) return
  if (Math.abs(event.clientX - dragging.startX) > 3 || Math.abs(event.clientY - dragging.startY) > 3) {
    dragging.moved = true
  }
  scheduleDragPosition(event.clientX - dragging.offsetX, event.clientY - dragging.offsetY)
}

function stopDrag() {
  if (!dragging.active) return
  dragging.active = false
  if (dragFrame !== null) {
    window.cancelAnimationFrame(dragFrame)
    dragFrame = null
    position.left = pendingLeft
    position.top = pendingTop
  }
  savePosition()
  window.removeEventListener('pointermove', handleDrag)
  window.removeEventListener('pointerup', stopDrag)
}

function handleHeaderPointerDown(event: PointerEvent) {
  if (!detached.value) startDrag(event)
}

function copyAppStyles(targetWindow: Window) {
  document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style').forEach((node) => {
    const clone = node.cloneNode(true) as HTMLLinkElement | HTMLStyleElement
    if (clone instanceof HTMLLinkElement && node instanceof HTMLLinkElement) clone.href = node.href
    targetWindow.document.head.appendChild(clone)
  })
}

function handlePopupClosed() {
  popupTarget.value = null
  popupWindow = null
  restorePosition()
}

function openDetachedWindow() {
  const popup = window.open('', 'seedance-prompt-chat', 'popup=yes,width=460,height=720,resizable=yes,scrollbars=no')
  if (!popup) {
    error.value = '浏览器阻止了独立窗口，请允许弹窗后重试。'
    return
  }
  popup.document.open()
  popup.document.write('<!doctype html><html><head><meta charset="UTF-8"><title>Seedance 2.0 提示词专家</title></head><body><div id="seedance-chat-popup"></div></body></html>')
  popup.document.close()
  copyAppStyles(popup)
  popup.document.documentElement.style.background = '#101114'
  popup.document.body.style.margin = '0'
  popup.document.body.style.overflow = 'hidden'
  const target = popup.document.getElementById('seedance-chat-popup')
  if (!target) {
    popup.close()
    error.value = '独立窗口初始化失败，请重试。'
    return
  }
  popupWindow = popup
  popupTarget.value = target
  popup.addEventListener('beforeunload', handlePopupClosed, { once: true })
  error.value = ''
}

function dockDetachedWindow() {
  const popup = popupWindow
  popupTarget.value = null
  popupWindow = null
  popup?.close()
  restorePosition()
}

function toggleDetachedWindow() {
  if (detached.value) dockDetachedWindow()
  else openDetachedWindow()
}

function handleResize() {
  clampPosition()
  savePosition()
}

function openFromCollapsed() {
  if (dragging.moved) return
  open.value = true
}

function scrollToBottom() {
  void nextTick(() => {
    if (scrollRef.value) scrollRef.value.scrollTop = scrollRef.value.scrollHeight
  })
}

async function loadChat() {
  if (!props.projectId) return
  loading.value = true
  error.value = ''
  try {
    const chat = await seedanceApi.getPromptChat(props.projectId)
    messages.value = chat.messages
    scrollToBottom()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '读取 DeepSeek 对话失败'
  } finally {
    loading.value = false
  }
}

function cardContext(): SeedancePromptChatCardContext | undefined {
  const card = currentCard.value
  if (!card) return undefined
  return {
    card_id: card.id,
    title: card.title,
    description: card.description,
    prompt: card.prompt,
    duration: card.duration,
    character_names: card.character_names,
    scene_names: card.scene_names,
    prop_names: card.prop_names,
    asset_bindings: card.asset_bindings.map((binding, index) => ({
      name: binding.name,
      type: binding.type,
      file_id: binding.file_id,
      alias: `@Image ${index + 1}`,
    })),
  }
}

async function sendMessage() {
  const content = draft.value.trim()
  if (!content || !currentCard.value || sending.value) return
  const optimisticId = `pending_${Date.now()}`
  const optimisticMessage: SeedancePromptChatMessage = {
    id: optimisticId,
    role: 'user',
    content,
    created_at: new Date().toISOString(),
    card_id: currentCard.value.id,
  }
  messages.value = [...messages.value, optimisticMessage]
  sending.value = true
  error.value = ''
  draft.value = ''
  scrollToBottom()
  try {
    const result = await seedanceApi.sendPromptChatMessage(props.projectId, {
      content,
      card_context: cardContext(),
    })
    messages.value = result.chat.messages
    scrollToBottom()
  } catch (reason) {
    messages.value = messages.value.filter((message) => message.id !== optimisticId)
    error.value = reason instanceof Error ? reason.message : 'DeepSeek 请求失败'
    draft.value = content
  } finally {
    sending.value = false
  }
}

function handleDraftKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey) return
  if (event.isComposing) return
  event.preventDefault()
  void sendMessage()
}

async function clearChat() {
  if (!props.projectId || loading.value || sending.value) return
  error.value = ''
  try {
    const chat = await seedanceApi.clearPromptChat(props.projectId)
    messages.value = chat.messages
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '清空对话失败'
  }
}

function suggestedPrompt(content: string) {
  return Boolean(content.match(/```(?:[\w-]+)?\s*([\s\S]*?)```/) || content.includes('优化版提示词：'))
}

function assistantTone(content: string) {
  if (/(没有明显硬伤|无明显硬伤|整体可用|可以直接使用|审查通过)/u.test(content)) return 'success'
  if (/(硬伤|严重|错误|超出.{0,6}15\s*秒|时长超|互斥|矛盾|缺失关键|无法完成)/u.test(content)) return 'danger'
  if (/(警告|风险|注意|可能|建议拆|高风险|不稳定|容易)/u.test(content)) return 'warning'
  return 'neutral'
}

function assistantMessageClass(content: string) {
  const tone = assistantTone(content)
  if (tone === 'danger') return 'mr-8 border-danger/35 bg-danger-bg text-ink-primary'
  if (tone === 'warning') return 'mr-8 border-warning/35 bg-warning-bg text-ink-primary'
  if (tone === 'success') return 'mr-8 border-success/30 bg-success-bg text-ink-primary'
  return 'mr-8 border-line bg-bg-panel text-ink-secondary'
}

function assistantLabel(content: string) {
  const tone = assistantTone(content)
  if (tone === 'danger') return 'Seedance 专家 · 硬伤'
  if (tone === 'warning') return 'Seedance 专家 · 风险'
  if (tone === 'success') return 'Seedance 专家 · 通过'
  return 'Seedance 2.0 专家'
}

function extractPrompt(content: string) {
  const marker = content.lastIndexOf('优化版提示词：')
  const marked = marker >= 0 ? content.slice(marker + '优化版提示词：'.length).trim() : content.trim()
  const fenced = marked.match(/```(?:[\w-]+)?\s*([\s\S]*?)```/)
  return (fenced?.[1] ?? marked).trim()
}

function applyAssistantMessage(content: string) {
  const prompt = extractPrompt(content)
  if (!prompt) return
  emit('apply-prompt', prompt)
}

watch(
  () => props.projectId,
  () => {
    messages.value = []
    if (open.value) void loadChat()
  }
)

watch(open, (next) => {
  clampPosition()
  savePosition()
  if (next && !messages.value.length) void loadChat()
})

onMounted(() => {
  restorePosition()
  window.addEventListener('resize', handleResize)
  if (open.value) void loadChat()
})

onBeforeUnmount(() => {
  stopDrag()
  if (dragFrame !== null) window.cancelAnimationFrame(dragFrame)
  popupTarget.value = null
  popupWindow?.close()
  popupWindow = null
  window.removeEventListener('resize', handleResize)
})
</script>
