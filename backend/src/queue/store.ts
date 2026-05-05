import fs from 'fs/promises'
import path from 'path'
import { config } from '../config.js'
import type { TaskRecord, TaskStoreState } from './types.js'

const QUEUE_DIRNAME = '.queue'
const TASKS_FILENAME = 'tasks.json'

function queueDir() {
  return path.join(config.projectsDir.replace(/\//g, path.sep), QUEUE_DIRNAME)
}

function tasksFilePath() {
  return path.join(queueDir(), TASKS_FILENAME)
}

async function ensureQueueDir() {
  await fs.mkdir(queueDir(), { recursive: true })
}

async function atomicWrite(filePath: string, content: string) {
  // 用 PID + 随机后缀避免多次并发写共享同一 .tmp 文件名
  const tempPath = `${filePath}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await fs.writeFile(tempPath, content, 'utf-8')
    await fs.rename(tempPath, filePath)
  } catch (err) {
    // 失败时尽力清理临时文件
    try { await fs.unlink(tempPath) } catch {}
    throw err
  }
}

// ============================================================
// 写入串行化：所有 saveTaskStore 走单一 promise 链
// 防止并发 enqueue 时多个 atomicWrite 互相覆盖临时文件
// ============================================================
let writeChain: Promise<void> = Promise.resolve()

function normalizeTask(raw: unknown): TaskRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const task = raw as Partial<TaskRecord>
  if (!task.id || !task.type || !task.projectId) return null

  const status = task.status ?? 'pending'
  return {
    id: task.id,
    type: task.type,
    projectId: task.projectId,
    shotId: task.shotId,
    payload: task.payload,
    status: status === 'running' ? 'pending' : status,
    attempts: task.attempts ?? 0,
    maxAttempts: task.maxAttempts ?? 3,
    progress: typeof task.progress === 'number' ? task.progress : 0,
    error: task.error,
    result: task.result,
    createdAt: task.createdAt ?? Date.now(),
    startedAt: undefined,
    finishedAt: task.finishedAt,
    cancelRequested: task.cancelRequested ?? false,
  }
}

export async function loadTaskStore(): Promise<TaskStoreState> {
  await ensureQueueDir()

  try {
    const raw = await fs.readFile(tasksFilePath(), 'utf-8')
    const parsed = JSON.parse(raw) as Partial<TaskStoreState>
    const tasks = Array.isArray(parsed.tasks)
      ? parsed.tasks.map(normalizeTask).filter((task): task is TaskRecord => task !== null)
      : []
    return { tasks }
  } catch {
    return { tasks: [] }
  }
}

export async function saveTaskStore(state: TaskStoreState): Promise<void> {
  const next = writeChain.then(async () => {
    await ensureQueueDir()
    await atomicWrite(tasksFilePath(), JSON.stringify(state, null, 2))
  })
  // 链上失败不能阻塞后续写入，吞掉错误以保持链路活��；调用方仍能拿到本次错误
  writeChain = next.catch(() => undefined)
  return next
}

export async function readTasks(): Promise<TaskRecord[]> {
  const state = await loadTaskStore()
  return state.tasks.sort((a, b) => a.createdAt - b.createdAt)
}

export async function writeTasks(tasks: TaskRecord[]): Promise<void> {
  await saveTaskStore({ tasks })
}

export function getTasksFilePath() {
  return tasksFilePath()
}
