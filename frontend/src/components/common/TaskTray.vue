<template>
  <div class="fixed right-4 bottom-4 z-[90] w-[360px] max-w-[calc(100vw-2rem)]">
    <div class="overflow-hidden rounded-2xl border border-line bg-bg-panel shadow-card">
      <button
        class="flex w-full items-center justify-between px-4 py-3 text-left"
        @click="expanded = !expanded"
      >
        <div class="min-w-0">
          <div class="text-sm font-medium text-ink-primary">任务队列</div>
          <div class="text-xs text-ink-muted">
            {{ taskStore.runningTasks.length }} 进行中 / {{ taskStore.queuedTasks.length }} 排队 / {{ taskStore.failedTasks.length }} 失败
          </div>
        </div>
        <svg
          class="h-4 w-4 text-ink-muted transition-transform duration-200"
          :class="{ 'rotate-180': expanded }"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      <div v-if="expanded" class="max-h-[420px] overflow-y-auto border-t border-line">
        <div v-if="taskStore.visibleTasks.length === 0" class="px-4 py-6 text-center text-sm text-ink-muted">
          暂无进行中的任务
        </div>

        <div v-else class="divide-y divide-line">
          <div v-for="task in taskStore.visibleTasks" :key="task.id" class="space-y-3 px-4 py-3">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <div class="truncate text-sm font-medium text-ink-primary">{{ getTaskTitle(task) }}</div>
                <div class="mt-1 text-xs text-ink-muted">{{ getTaskMeta(task) }}</div>
              </div>
              <span class="rounded-full px-2 py-0.5 text-[10px]" :class="getStatusClass(task.status)">
                {{ getStatusLabel(task) }}
              </span>
            </div>

            <div class="h-1.5 overflow-hidden rounded-full bg-bg-elevated">
              <div class="h-full rounded-full bg-brand-500 transition-all duration-200" :style="{ width: `${Math.min(100, Math.max(6, task.progress || (task.status === 'pending' ? 6 : 100)))}%` }" />
            </div>

            <div v-if="task.error" class="text-xs text-danger">{{ task.error }}</div>

            <div class="flex items-center justify-end gap-2">
              <button
                v-if="task.status === 'pending' || task.status === 'running'"
                class="btn-secondary px-2.5 py-1 text-xs"
                @click="taskStore.cancelTask(task.id)"
              >
                取消
              </button>
              <button
                v-if="task.status === 'failed'"
                class="btn-primary px-2.5 py-1 text-xs"
                @click="taskStore.retryTask(task.id)"
              >
                重试
              </button>
              <button
                v-if="task.status === 'failed'"
                class="btn-secondary px-2.5 py-1 text-xs"
                @click="taskStore.dismissTask(task.id)"
              >
                关闭
              </button>
            </div>
          </div>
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

const expanded = ref(true)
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
  return 'bg-success-bg text-success'
}
</script>
