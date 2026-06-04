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
          <span class="rounded-full px-1.5 py-0.5 text-[9px] flex-shrink-0" :class="getStatusClass(task)">
            {{ getStatusLabel(task) }}
          </span>
        </div>

        <div class="h-1 overflow-hidden rounded-full bg-bg-elevated">
          <div class="h-full rounded-full bg-brand-500 transition-all duration-200" :style="{ width: `${Math.min(100, Math.max(4, task.progress || (task.status === 'pending' ? 4 : 100)))}%` }" />
        </div>

        <div v-if="isPossiblyStuck(task)" class="rounded-md border border-warning/25 bg-warning-bg px-2 py-1 text-[10px] text-warning leading-relaxed">
          这个任务已经运行较久，可能卡住。可以先取消；如果取消完成后仍需要结果，再点重试。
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
            @click="confirmCancelTask(task)"
          >
            取消
          </button>
          <button
            v-if="isPossiblyStuck(task) && !task.cancelRequested"
            class="btn-primary px-2 py-0.5 text-[10px]"
            @click="confirmCancelThenRetry(task)"
          >
            取消后重试
          </button>
          <button
            v-if="task.status === 'failed'"
            class="btn-primary px-2 py-0.5 text-[10px]"
            @click="confirmRetryTask(task)"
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
import { onMounted, onUnmounted, ref } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import type { TaskRecord } from '@/types'

const expanded = ref(false)
const nowTick = ref(Date.now())
const projectStore = useProjectStore()
const taskStore = useTaskStore()
let clockTimer: ReturnType<typeof setInterval> | null = null

const STUCK_TASK_MS = 10 * 60 * 1000

function getTaskTitle(task: TaskRecord) {
  const shot = task.shotId ? projectStore.shots.find((item) => item.id === task.shotId) : null
  const shotLabel = shot?.description || task.shotId || '未命名镜头'
  if (task.type === 'image.generate') return `出图 · ${shotLabel}`
  if (task.type === 'image.inpaint') return `局部重绘 · ${shotLabel}`
  if (task.type === 'art.image.generate') return '美术资产生成'
  if (task.type === 'seedance.extract') return 'Seedance 剧本拆分'
  if (task.type === 'seedance.preview.generate') return 'Seedance 图片预览'
  if (task.type === 'seedance.video.generate') return 'Seedance 视频生成'
  return `视频生成 · ${shotLabel}`
}

function getTaskMeta(task: TaskRecord) {
  const progress = Math.round(task.progress || 0)
  const attempt = `${task.attempts}/${task.maxAttempts}`
  const stage = getTaskStage(task)
  if (task.status === 'pending') return `等待执行 · 第 ${attempt} 次`
  if (task.status === 'running') {
    const runtime = task.startedAt ? formatDuration(nowTick.value - task.startedAt) : ''
    return `${stage || '执行中'} · ${progress}% · 第 ${attempt} 次${runtime ? ` · ${runtime}` : ''}`
  }
  return `执行失败 · 第 ${attempt} 次`
}

function getTaskStage(task: TaskRecord) {
  const result = task.result as { stage?: unknown } | null | undefined
  return typeof result?.stage === 'string' ? result.stage : ''
}

function getStatusLabel(task: TaskRecord) {
  if (task.cancelRequested && (task.status === 'pending' || task.status === 'running')) return '取消中...'
  if (task.status === 'pending') return '排队中'
  if (isPossiblyStuck(task)) return '可能卡住'
  if (task.status === 'running') return '进行中'
  if (task.status === 'failed') return '失败'
  if (task.status === 'cancelled') return '已取消'
  return '完成'
}

function getStatusClass(task: TaskRecord) {
  const status = task.status
  if (status === 'pending') return 'bg-bg-elevated text-ink-muted'
  if (isPossiblyStuck(task)) return 'bg-warning-bg text-warning'
  if (status === 'running') return 'bg-brand-50 text-brand-400'
  if (status === 'failed') return 'bg-danger-bg text-danger'
  if (status === 'cancelled') return 'bg-bg-elevated text-ink-muted'
  return 'bg-success-bg text-success'
}

function isPossiblyStuck(task: TaskRecord) {
  return task.status === 'running' && !!task.startedAt && nowTick.value - task.startedAt > STUCK_TASK_MS
}

function formatDuration(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes <= 0) return `${seconds} 秒`
  return `${minutes} 分 ${seconds.toString().padStart(2, '0')} 秒`
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function cancelThenRetry(taskId: string) {
  await taskStore.cancelTask(taskId)
  for (let i = 0; i < 6; i += 1) {
    await sleep(700)
    await taskStore.syncProjectTasks()
    const latest = taskStore.tasks[taskId]
    if (!latest || latest.status === 'cancelled' || latest.status === 'failed') {
      await taskStore.retryTask(taskId)
      return
    }
  }
}

async function confirmCancelTask(task: TaskRecord) {
  const ok = window.confirm(`确认取消任务“${getTaskTitle(task)}”吗？运行中的外部生成可能已经消耗额度。`)
  if (!ok) return
  await taskStore.cancelTask(task.id)
}

async function confirmRetryTask(task: TaskRecord) {
  const ok = window.confirm(`确认重试任务“${getTaskTitle(task)}”吗？重试可能再次调用外部模型并消耗额度。`)
  if (!ok) return
  await taskStore.retryTask(task.id)
}

async function confirmCancelThenRetry(task: TaskRecord) {
  const ok = window.confirm(`确认取消并重试“${getTaskTitle(task)}”吗？这会停止当前任务并重新排队。`)
  if (!ok) return
  await cancelThenRetry(task.id)
}

onMounted(() => {
  clockTimer = setInterval(() => {
    nowTick.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer)
})
</script>
