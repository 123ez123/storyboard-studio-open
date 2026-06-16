import {
  getTask,
  nextRunnableTask,
  onTaskChanged,
  updateTask,
} from './queue.js'
import { broadcast, broadcastTask } from '../services/sse.js'
import type { TaskRecord } from './types.js'
import { recordSystemLog } from '../services/systemLog.js'

export interface TaskWorkerHandlerContext {
  task: TaskRecord
  signal: AbortSignal
  reportProgress: (progress: number, result?: unknown) => Promise<void>
}

export type TaskWorkerHandler = (context: TaskWorkerHandlerContext) => Promise<unknown>

interface RetryableTaskError {
  retryable?: boolean
}

const DEFAULT_CONCURRENCY = Math.max(1, Number(process.env.TASK_QUEUE_CONCURRENCY ?? 3))
const RETRY_DELAYS_MS = [1000, 4000, 16000]

const handlers = new Map<TaskRecord['type'], TaskWorkerHandler>()
const runningControllers = new Map<string, AbortController>()

let started = false
let paused = false
let currentConcurrency = DEFAULT_CONCURRENCY
let loopPromise: Promise<void> | null = null
let stopSyncCancelledTasks: (() => void) | null = null

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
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

function emitTaskEvent(task: TaskRecord) {
  broadcastTask(`task:${task.status}`, toTaskBroadcastPayload(task))
}

function shouldRetryTask(error: unknown) {
  if (!(error instanceof Error)) return true
  const retryable = (error as Error & RetryableTaskError).retryable
  if (typeof retryable === 'boolean') return retryable
  return true
}

async function waitForRetry(attempt: number) {
  const delay = RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)] ?? 16000
  await sleep(delay)
}

async function runTask(task: TaskRecord) {
  const controller = new AbortController()
  runningControllers.set(task.id, controller)

  try {
    // 防止竞态：在设为 running 之前再次检查是否已被取消
    const latestBeforeRun = await getTask(task.id)
    if (!latestBeforeRun || latestBeforeRun.status === 'cancelled' || latestBeforeRun.cancelRequested) {
      if (latestBeforeRun && latestBeforeRun.status !== 'cancelled') {
        await updateTask(task.id, { status: 'cancelled', error: '任务已取消', finishedAt: Date.now() })
      }
      return
    }

    const runningTask = await updateTask(task.id, {
      status: 'running',
      attempts: task.attempts + 1,
      startedAt: Date.now(),
      finishedAt: undefined,
      error: undefined,
      progress: task.progress || 0,
    })
    if (!runningTask) {
      return
    }
    emitTaskEvent(runningTask)
    recordSystemLog({
      level: 'info',
      category: runningTask.type.startsWith('video') ? 'generation' : 'task',
      action: 'task_started',
      result: 'running',
      project_id: runningTask.projectId,
      shot_id: runningTask.shotId,
      task_id: runningTask.id,
      message: `任务开始执行：${runningTask.type}`,
      cn_message: '任务队列开始执行这个任务。',
    })

    const handler = handlers.get(task.type)
    if (!handler) {
      throw new Error(`未注册任务处理器: ${task.type}`)
    }

    const result = await handler({
      task: runningTask,
      signal: controller.signal,
      reportProgress: async (progress, partialResult) => {
        const latest = await getTask(task.id)
        if (!latest) return
        if (latest.cancelRequested && !controller.signal.aborted) {
          controller.abort(new Error('TASK_CANCELLED'))
        }
        const updated = await updateTask(task.id, {
          progress,
          result: partialResult ?? latest.result,
        }, {
          persist: 'deferred',
        })
        if (updated) {
          broadcastTask('task:progress', toTaskBroadcastPayload(updated))
        }
      },
    })

    const finishedTask = await updateTask(task.id, {
      status: 'done',
      progress: 100,
      result,
      finishedAt: Date.now(),
      cancelRequested: false,
    })
    if (finishedTask) {
      emitTaskEvent(finishedTask)
      recordSystemLog({
        level: 'info',
        category: finishedTask.type.startsWith('video') || finishedTask.type.startsWith('image') ? 'generation' : 'task',
        action: 'task_done',
        result: 'success',
        project_id: finishedTask.projectId,
        shot_id: finishedTask.shotId,
        task_id: finishedTask.id,
        message: `任务执行完成：${finishedTask.type}`,
        cn_message: '任务已经成功完成，相关镜头结果已保存。',
      })
      if (finishedTask.shotId) {
        broadcast('shot:updated', { project_id: finishedTask.projectId, shot_id: finishedTask.shotId })
      }
    }
  } catch (error) {
    const latest = await getTask(task.id)
    const message = error instanceof Error ? error.message : String(error)

    if (controller.signal.aborted || latest?.cancelRequested) {
      const cancelledTask = await updateTask(task.id, {
        status: 'cancelled',
        error: message === 'TASK_CANCELLED' ? '任务已取消' : message,
        finishedAt: Date.now(),
      })
      if (cancelledTask) {
        emitTaskEvent(cancelledTask)
        recordSystemLog({
          level: 'warn',
          category: 'task',
          action: 'task_cancelled',
          result: 'blocked',
          project_id: cancelledTask.projectId,
          shot_id: cancelledTask.shotId,
          task_id: cancelledTask.id,
          message: `任务已取消：${cancelledTask.type}`,
          raw_error: message,
        })
      }
      return
    }

    const attempts = latest?.attempts ?? task.attempts + 1
    const maxAttempts = latest?.maxAttempts ?? task.maxAttempts
    if (attempts < maxAttempts && shouldRetryTask(error)) {
      await waitForRetry(attempts)
      const retriedTask = await updateTask(task.id, {
        status: 'pending',
        error: message,
      })
      if (retriedTask) {
        emitTaskEvent(retriedTask)
        recordSystemLog({
          level: 'warn',
          category: 'task',
          action: 'task_retry_wait',
          result: 'running',
          project_id: retriedTask.projectId,
          shot_id: retriedTask.shotId,
          task_id: retriedTask.id,
          message: `任务失败，准备重试：${retriedTask.type}`,
          raw_error: message,
        })
      }
      return
    }

    const failedTask = await updateTask(task.id, {
      status: 'failed',
      error: message,
      finishedAt: Date.now(),
    })
    if (failedTask) {
      emitTaskEvent(failedTask)
      recordSystemLog({
        level: 'error',
        category: failedTask.type.startsWith('video') || failedTask.type.startsWith('image') ? 'generation' : 'task',
        action: 'task_failed',
        result: 'failed',
        project_id: failedTask.projectId,
        shot_id: failedTask.shotId,
        task_id: failedTask.id,
        message: `任务执行失败：${failedTask.type}`,
        raw_error: message,
      })
    }
  } finally {
    runningControllers.delete(task.id)
  }
}

async function runLoop() {
  while (started) {
    if (paused) {
      await sleep(500)
      continue
    }

    const activeCount = runningControllers.size
    if (activeCount >= currentConcurrency) {
      await sleep(200)
      continue
    }

    const task = await nextRunnableTask()
    if (!task) {
      await sleep(400)
      continue
    }

    void runTask(task).catch((error) => {
      console.error('[task-worker] 未捕获任务异常', error)
    })

    // 立刻进入下一轮，把并发槽位尽快填满，避免事件循环卡住时队列长期 pending
    await sleep(0)
  }
}

export function registerTaskHandler(type: TaskRecord['type'], handler: TaskWorkerHandler) {
  handlers.set(type, handler)
}

export function startTaskWorker() {
  if (started) return
  started = true
  console.log(`[task-worker] started with concurrency=${currentConcurrency}`)
  stopSyncCancelledTasks = syncCancelledTasks()
  loopPromise = runLoop()
}

export async function stopTaskWorker() {
  started = false
  stopSyncCancelledTasks?.()
  stopSyncCancelledTasks = null
  for (const controller of runningControllers.values()) {
    controller.abort(new Error('TASK_CANCELLED'))
  }
  await loopPromise
  loopPromise = null
}

export function configureTaskWorker(options: { concurrency?: number; paused?: boolean }) {
  if (options.concurrency !== undefined) {
    const next = Math.floor(Number(options.concurrency))
    if (Number.isFinite(next) && next > 0) {
      currentConcurrency = Math.min(100, next)
    }
  }
  if (options.paused !== undefined) {
    paused = options.paused
  }
  // 中文说明：这里调整的是“接下来新任务”的调度；已经 running 的任务不会被强行中断。
  console.log(`[task-worker] configured concurrency=${currentConcurrency} paused=${paused}`)
}

export function getTaskWorkerStatus() {
  return {
    started,
    paused,
    concurrency: currentConcurrency,
    running_count: runningControllers.size,
  }
}

export function syncCancelledTasks() {
  const unsub = onTaskChanged((task) => {
    if (!task.cancelRequested) return
    const controller = runningControllers.get(task.id)
    if (controller && !controller.signal.aborted) {
      controller.abort(new Error('TASK_CANCELLED'))
    }
  })
  return unsub
}
