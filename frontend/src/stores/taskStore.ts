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
    taskList.value.filter((task) => task.status === 'pending' || task.status === 'running' || task.status === 'failed')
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
    return taskList.value.find(
      (task) => task.shotId === shotId && (task.status === 'pending' || task.status === 'running' || task.status === 'failed')
    ) ?? null
  }

  async function cancelTask(taskId: string) {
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
    upsertTask,
  }
})
