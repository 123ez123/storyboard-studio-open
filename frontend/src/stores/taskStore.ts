import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { tasksApi } from '@/api/tasks'
import type { TaskEventPayload, TaskRecord } from '@/types'

function toTaskRecord(task: TaskEventPayload): TaskRecord {
  return {
    id: task.task_id,
    type: task.type,
    projectId: task.project_id,
    shotId: task.shot_id,
    payload: null,
    status: task.status,
    attempts: task.attempts,
    maxAttempts: task.max_attempts,
    progress: task.progress,
    error: task.error,
    result: task.result,
    createdAt: 0,
    cancelRequested: task.cancel_requested,
  }
}

export const useTaskStore = defineStore('task', () => {
  const tasks = ref<Record<string, TaskRecord>>({})
  const activeProjectId = ref<string | null>(null)
  const syncing = ref(false)

  const taskList = computed(() =>
    Object.values(tasks.value).sort((left, right) => {
      const leftTime = left.createdAt || 0
      const rightTime = right.createdAt || 0
      return rightTime - leftTime
    })
  )

  const queuedTasks = computed(() => taskList.value.filter((task) => task.status === 'pending'))
  const runningTasks = computed(() => taskList.value.filter((task) => task.status === 'running'))
  const failedTasks = computed(() => taskList.value.filter((task) => task.status === 'failed'))
  const visibleTasks = computed(() =>
    taskList.value.filter((task) => {
      if (task.status === 'cancelled' || task.status === 'done') return false
      // pending 且已请求取消的立即隐藏（后端会直接转为 cancelled）
      if (task.status === 'pending' && task.cancelRequested) return false
      return true
    })
  )

  function setProject(projectId: string | null) {
    activeProjectId.value = projectId
    if (!projectId) {
      tasks.value = {}
    }
  }

  function upsertTask(task: TaskRecord) {
    tasks.value = {
      ...tasks.value,
      [task.id]: {
        ...tasks.value[task.id],
        ...task,
      },
    }
  }

  async function syncProjectTasks(projectId = activeProjectId.value) {
    if (!projectId) return
    syncing.value = true
    try {
      const list = await tasksApi.list({ projectId })
      const next: Record<string, TaskRecord> = {}
      for (const task of list) next[task.id] = task
      tasks.value = next
    } finally {
      syncing.value = false
    }
  }

  function applyTaskEvent(event: TaskEventPayload) {
    if (activeProjectId.value && event.project_id !== activeProjectId.value) return
    upsertTask(toTaskRecord(event))
  }

  function getTaskByShotId(shotId: string) {
    const shotTasks = taskList.value.filter((task) => task.shotId === shotId)
    const activeTask = shotTasks.find((task) => task.status === 'pending' || task.status === 'running')
    if (activeTask) return activeTask

    // 中文说明：旧的失败任务不能盖住后面成功生成的新版本；只有最新结束状态仍是失败时，卡片才显示失败。
    const latestFinished = shotTasks.find((task) => task.status === 'done' || task.status === 'failed')
    return latestFinished?.status === 'failed' ? latestFinished : null
  }

  async function cancelTask(taskId: string) {
    const existing = tasks.value[taskId]
    if (existing?.cancelRequested) return existing
    if (existing?.status === 'done' || existing?.status === 'failed' || existing?.status === 'cancelled') return existing

    // 乐观更新：pending 立即隐藏，running 立即显示"取消中..."
    if (existing?.status === 'pending') {
      upsertTask({ ...existing, status: 'cancelled', cancelRequested: true, error: '任务已取消' })
    } else if (existing?.status === 'running') {
      upsertTask({ ...existing, cancelRequested: true })
    }

    const task = await tasksApi.cancel(taskId)
    upsertTask(task)
    return task
  }

  async function retryTask(taskId: string) {
    const task = await tasksApi.retry(taskId)
    upsertTask(task)
    return task
  }

  async function dismissTask(taskId: string) {
    await tasksApi.dismiss(taskId)
    const next = { ...tasks.value }
    delete next[taskId]
    tasks.value = next
  }

  async function clearAllTasks(projectId?: string) {
    const result = await tasksApi.clearAll(projectId)
    if (!projectId || projectId === activeProjectId.value) {
      const next = { ...tasks.value }
      for (const [id, task] of Object.entries(next)) {
        if (projectId && task.projectId !== projectId) continue
        if (task.status === 'running') {
          next[id] = { ...task, status: 'cancelled', cancelRequested: true, error: '任务已取消' }
        } else {
          delete next[id]
        }
      }
      tasks.value = next
    }
    return result
  }

  return {
    tasks,
    syncing,
    activeProjectId,
    taskList,
    visibleTasks,
    queuedTasks,
    runningTasks,
    failedTasks,
    setProject,
    syncProjectTasks,
    applyTaskEvent,
    getTaskByShotId,
    cancelTask,
    retryTask,
    dismissTask,
    clearAllTasks,
    upsertTask,
  }
})
