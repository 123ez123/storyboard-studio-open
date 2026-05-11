<template>
  <div v-if="taskStore.visibleTasks.length > 0 || expanded" class="space-y-2">
    <button
      class="flex w-full items-center justify-between px-3 py-2 rounded-lg border transition-colors text-left"
      :class="expanded ? 'border-brand-500/40 bg-brand-50' : 'border-line hover:border-line-hover bg-bg-elevated'"
      @click="expanded = !expanded"
    >
      <div class="min-w-0">
        <div class="text-xs font-medium text-ink-primary flex items-center gap-1.5">
          <span v-if="taskStore.runningTasks.length > 0" class="w-2 h-2 rounded-full bg-brand-500 animate-pulse" />
          <span>任务队列</span>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-[10px] text-ink-muted">
          {{ taskStore.runningTasks.length }} / {{ taskStore.visibleTasks.length }}
        </span>
        <svg
          class="w-3.5 h-3.5 text-ink-muted transition-transform duration-200"
          :class="{ 'rotate-180': expanded }"
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
        </svg>
      </div>
    </button>

    <div v-if="expanded" class="rounded-lg border border-line bg-bg-panel divide-y divide-line max-h-[360px] overflow-y-auto">
      <div v-for="task in taskStore.visibleTasks" :key="task.id" class="space-y-2 px-3 py-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-medium text-ink-primary">{{ getTaskTitle(task) }}</div>
            <div class="mt-0.5 text-[10px] text-ink-muted">{{ getTaskMeta(task) }}</div>
          </div>
          <span class="rounded-full px-1.5 py-0.5 text-[9px] flex-shrink-0" :class="getStatusClass(task.status)">
            {{ getStatusLabel(task) }}
          </span>
        </div>

        <div class="h-1 overflow-hidden rounded-full bg-bg-elevated">
          <div class="h-full rounded-full bg-brand-500 transition-all duration-200" :style="{ width: `${Math.min(100, Math.max(4, task.progress || (task.status === 'pending' ? 4 : 100)))}%` }" />
        </div>

        <div v-if="task.error" class="text-[10px] text-danger leading-relaxed">{{ task.error }}</div>

        <div class="flex items-center justify-end gap-1.5">
          <button
            v-if="(task.status === 'pending' || task.status === 'running') && task.cancelRequested"
            class="btn-secondary px-2 py-0.5 text-[10px] opacity-50 cursor-not-allowed"
            disabled
          >
            取消中...
          </button>
          <button
            v-else-if="task.status === 'pending' || task.status === 'running'"
            class="btn-secondary px-2 py-0.5 text-[10px]"
            @click="taskStore.cancelTask(task.id)"
          >
            取消
          </button>
          <button
            v-if="task.status === 'failed'"
            class="btn-primary px-2 py-0.5 text-[10px]"
            @click="taskStore.retryTask(task.id)"
          >
            重试
          </button>
          <button
            v-if="task.status === 'failed'"
            class="btn-secondary px-2 py-0.5 text-[10px]"
            @click="taskStore.dismissTask(task.id)"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import type { TaskRecord } from '@/types'

const expanded = ref(false)
const projectStore = useProjectStore()
const taskStore = useTaskStore()

function getTaskTitle(task: TaskRecord) {
  const shot = task.shotId ? projectStore.shots.find((item) => item.id === task.shotId) : null
  const shotLabel = shot?.description || task.shotId || '未命名镜头'
  if (task.type === 'image.generate') return `出图 · ${shotLabel}`
  if (task.type === 'image.inpaint') return `局部重绘 · ${shotLabel}`
  return `视频生成 · ${shotLabel}`
}

function getTaskMeta(task: TaskRecord) {
  const progress = Math.round(task.progress || 0)
  const attempt = `${task.attempts}/${task.maxAttempts}`
  if (task.status === 'pending') return `等待执行 · 第 ${attempt} 次`
  if (task.status === 'running') return `执行中 · ${progress}% · 第 ${attempt} 次`
  return `执行失败 · 第 ${attempt} 次`
}

function getStatusLabel(task: TaskRecord) {
  if (task.cancelRequested && (task.status === 'pending' || task.status === 'running')) return '取消中...'
  if (task.status === 'pending') return '排队中'
  if (task.status === 'running') return '进行中'
  if (task.status === 'failed') return '失败'
  if (task.status === 'cancelled') return '已取消'
  return '完成'
}

function getStatusClass(status: TaskRecord['status']) {
  if (status === 'pending') return 'bg-bg-elevated text-ink-muted'
  if (status === 'running') return 'bg-brand-50 text-brand-400'
  if (status === 'failed') return 'bg-danger-bg text-danger'
  if (status === 'cancelled') return 'bg-bg-elevated text-ink-muted'
  return 'bg-success-bg text-success'
}
</script>
