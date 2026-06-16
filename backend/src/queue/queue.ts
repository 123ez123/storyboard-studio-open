import { nanoid } from 'nanoid'
import { EventEmitter } from 'events'
import { readTasks, writeTasks } from './store.js'
import { broadcastTask } from '../services/sse.js'
import type { EnqueueTaskInput, RetryTaskOptions, TaskRecord, TaskStatus } from './types.js'

export interface TaskEvents {
  changed: (task: TaskRecord) => void
  removed: (taskId: string) => void
}

const taskEvents = new EventEmitter()
let tasksCache: TaskRecord[] = []
let loaded = false
let deferredPersistTimer: ReturnType<typeof setTimeout> | null = null

const DEFERRED_PROGRESS_PERSIST_MS = 3000

function sortTasks(tasks: TaskRecord[]) {
  tasks.sort((a, b) => a.createdAt - b.createdAt)
}

function toTaskBroadcastPayload(task: TaskRecord) {
  return {
    task_id: task.id,
    project_id: task.projectId,
    shot_id: task.shotId,
    status: task.status,
    type: task.type,
    progress: task.progress,
    attempts: task.attempts,
    max_attempts: task.maxAttempts,
    error: task.error,
    result: task.result,
    cancel_requested: task.cancelRequested,
  }
}

async function persist() {
  if (deferredPersistTimer) {
    clearTimeout(deferredPersistTimer)
    deferredPersistTimer = null
  }
  sortTasks(tasksCache)
  await writeTasks(tasksCache)
}

function persistDeferred() {
  if (deferredPersistTimer) return
  deferredPersistTimer = setTimeout(() => {
    deferredPersistTimer = null
    sortTasks(tasksCache)
    void writeTasks(tasksCache).catch(() => undefined)
  }, DEFERRED_PROGRESS_PERSIST_MS)
}

async function ensureLoaded() {
  if (loaded) return
  tasksCache = await readTasks()
  loaded = true
}

function emitChanged(task: TaskRecord) {
  taskEvents.emit('changed', task)
}

function emitRemoved(taskId: string) {
  taskEvents.emit('removed', taskId)
}

export async function bootstrapTaskQueue() {
  await ensureLoaded()
  const interruptedAt = Date.now()
  let recovered = 0
  tasksCache = tasksCache.map((task) => {
    if (task.status !== 'running') return task
    recovered += 1
    return {
      ...task,
      status: 'failed',
      progress: task.progress || 0,
      error: '服务曾经中断，这个任务已停止。请确认镜头结果后手动重试。',
      finishedAt: interruptedAt,
      cancelRequested: false,
    }
  })
  if (recovered > 0) {
    // 中文说明：电脑断电或服务崩溃后，旧的 running 任务不会再有真实 worker 执行。
    // 启动时把它们标记为失败，避免界面一直显示“进行中”。
    await persist()
  }
  return { recoveredInterruptedTasks: recovered }
}

export async function listTasks(filters?: {
  projectId?: string
  status?: TaskStatus
  shotId?: string
}) {
  await ensureLoaded()
  return tasksCache.filter((task) => {
    if (filters?.projectId && task.projectId !== filters.projectId) return false
    if (filters?.shotId && task.shotId !== filters.shotId) return false
    if (filters?.status && task.status !== filters.status) return false
    return true
  })
}

export async function getTask(taskId: string) {
  await ensureLoaded()
  return tasksCache.find((task) => task.id === taskId)
}

export async function enqueueTask(input: EnqueueTaskInput) {
  await ensureLoaded()
  const task: TaskRecord = {
    id: nanoid(12),
    type: input.type,
    projectId: input.projectId,
    shotId: input.shotId,
    payload: input.payload,
    status: 'pending',
    attempts: 0,
    maxAttempts: input.maxAttempts ?? 3,
    progress: 0,
    createdAt: Date.now(),
    cancelRequested: false,
  }
  tasksCache.push(task)
  await persist()
  emitChanged(task)
  broadcastTask('task:queued', toTaskBroadcastPayload(task))
  return task
}

export async function updateTask(
  taskId: string,
  patch: Partial<TaskRecord>,
  options: { persist?: 'immediate' | 'deferred' } = {}
) {
  await ensureLoaded()
  const index = tasksCache.findIndex((task) => task.id === taskId)
  if (index < 0) return null
  const updated: TaskRecord = {
    ...tasksCache[index],
    ...patch,
    id: tasksCache[index].id,
  }
  tasksCache[index] = updated
  if (options.persist === 'deferred') {
    persistDeferred()
  } else {
    await persist()
  }
  emitChanged(updated)
  return updated
}

export async function markTaskCancelRequested(taskId: string) {
  const task = await getTask(taskId)
  if (!task) return null
  if (task.status === 'done' || task.status === 'failed' || task.status === 'cancelled') {
    return task
  }
  // pending 任务直接标记为 cancelled，无需等待 worker 调度
  if (task.status === 'pending') {
    const cancelled = await updateTask(taskId, {
      status: 'cancelled',
      cancelRequested: true,
      error: '任务已取消',
      finishedAt: Date.now(),
    })
    if (cancelled) {
      broadcastTask('task:cancelled', toTaskBroadcastPayload(cancelled))
    }
    return cancelled
  }
  // running 任务设置 cancelRequested 标志，由 worker 的 syncCancelledTasks 处理
  return updateTask(taskId, { cancelRequested: true })
}

export async function retryTask(taskId: string, options?: RetryTaskOptions) {
  const task = await getTask(taskId)
  if (!task) return null
  return updateTask(taskId, {
    status: 'pending',
    error: undefined,
    result: undefined,
    finishedAt: undefined,
    startedAt: undefined,
    cancelRequested: false,
    progress: options?.resetProgress === false ? task.progress : 0,
  })
}

export async function dismissTask(taskId: string) {
  await ensureLoaded()
  const index = tasksCache.findIndex((task) => task.id === taskId)
  if (index < 0) return false
  const task = tasksCache[index]
  if (task.status === 'running') {
    return false
  }
  tasksCache.splice(index, 1)
  await persist()
  emitRemoved(taskId)
  return true
}

export async function dismissAllTasks(filter?: { projectId?: string }) {
  await ensureLoaded()
  const removed: string[] = []
  const cancelledRunning: TaskRecord[] = []

  tasksCache = tasksCache.map((task) => {
    const matches = !filter?.projectId || task.projectId === filter.projectId
    if (!matches) return task

    if (task.status === 'running') {
      const cancelled: TaskRecord = {
        ...task,
        status: 'cancelled',
        cancelRequested: true,
        error: '任务已取消',
        finishedAt: Date.now(),
      }
      cancelledRunning.push(cancelled)
      return cancelled
    }

    removed.push(task.id)
    return null
  }).filter((task): task is TaskRecord => !!task)

  await persist()

  for (const task of cancelledRunning) {
    emitChanged(task)
    broadcastTask('task:cancelled', toTaskBroadcastPayload(task))
  }

  for (const id of removed) {
    emitRemoved(id)
  }

  return {
    dismissed: removed.length,
    cancelledRunning: cancelledRunning.length,
  }
}

export async function nextRunnableTask() {
  await ensureLoaded()
  return tasksCache.find((task) => task.status === 'pending' && !task.cancelRequested)
}

export function onTaskChanged(listener: (task: TaskRecord) => void) {
  taskEvents.on('changed', listener)
  return () => taskEvents.off('changed', listener)
}

export function onTaskRemoved(listener: (taskId: string) => void) {
  taskEvents.on('removed', listener)
  return () => taskEvents.off('removed', listener)
}
