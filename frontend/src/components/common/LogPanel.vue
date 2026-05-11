<template>
  <div v-if="lines.length > 0 || expanded" class="space-y-2">
    <button
      class="flex w-full items-center justify-between px-3 py-2 rounded-lg border transition-colors text-left"
      :class="expanded ? 'border-brand-500/40 bg-brand-50' : 'border-line hover:border-line-hover bg-bg-elevated'"
      @click="togglePanel"
    >
      <div class="min-w-0 flex items-center gap-1.5">
        <span class="text-xs font-medium text-ink-primary">运行日志</span>
        <span v-if="errorCount > 0" class="w-1.5 h-1.5 rounded-full bg-danger" />
      </div>
      <svg
        class="w-3.5 h-3.5 text-ink-muted transition-transform duration-200"
        :class="{ 'rotate-180': expanded }"
        fill="none" stroke="currentColor" viewBox="0 0 24 24"
      >
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
      </svg>
    </button>

    <div v-if="expanded" class="rounded-lg border border-line bg-bg-base overflow-hidden">
      <div class="flex items-center justify-between px-2 py-1 border-b border-line bg-bg-elevated">
        <span class="text-[10px] text-ink-muted">{{ lines.length }} 条日志</span>
        <button class="text-[10px] text-ink-muted hover:text-ink-primary" @click="lines = []">清空</button>
      </div>
      <div ref="scrollContainer" class="max-h-[280px] overflow-y-auto p-2 font-mono text-[10px] leading-relaxed space-y-0.5">
        <div v-for="(line, i) in lines" :key="i" :class="lineClass(line)" class="whitespace-pre-wrap break-all">{{ line }}</div>
        <div v-if="lines.length === 0" class="text-ink-disabled text-center py-4">等待日志...</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, nextTick, watch } from 'vue'

const MAX_LINES = 200
const lines = ref<string[]>([])
const expanded = ref(false)
const errorCount = ref(0)
const scrollContainer = ref<HTMLElement | null>(null)
let es: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

function lineClass(line: string) {
  if (line.includes('ERROR')) return 'text-danger'
  if (line.includes('WARN')) return 'text-orange-400'
  return 'text-ink-muted'
}

function togglePanel() {
  expanded.value = !expanded.value
  if (expanded.value) {
    nextTick(() => scrollToBottom())
  }
}

function scrollToBottom() {
  if (scrollContainer.value) {
    scrollContainer.value.scrollTop = scrollContainer.value.scrollHeight
  }
}

watch(lines, () => {
  if (expanded.value) {
    nextTick(() => scrollToBottom())
  }
})

function connect() {
  es = new EventSource('/api/logs/stream')

  es.addEventListener('connected', () => {
    lines.value.push('[连接成功]')
    if (lines.value.length > MAX_LINES) lines.value.splice(0, lines.value.length - MAX_LINES)
  })

  es.addEventListener('message', (e) => {
    try {
      const parsed = JSON.parse(e.data) as string
      lines.value.push(parsed)
      if (parsed.includes('ERROR')) errorCount.value++
      if (lines.value.length > MAX_LINES) lines.value.splice(0, lines.value.length - MAX_LINES)
    } catch {}
  })

  es.onerror = () => {
    es?.close()
    reconnectTimer = setTimeout(connect, 5000)
  }
}

onMounted(connect)

onUnmounted(() => {
  if (reconnectTimer) clearTimeout(reconnectTimer)
  es?.close()
})
</script>
