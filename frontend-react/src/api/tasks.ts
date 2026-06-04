import { api } from './client'
import type { TaskRecord } from './types'

export async function listTasks(params?: { projectId?: string; shotId?: string; status?: TaskRecord['status'] }) {
  const res = await api.get<TaskRecord[]>('/tasks', { params })
  return res.data
}

export async function cancelTask(taskId: string) {
  const res = await api.post<TaskRecord>(`/tasks/${taskId}/cancel`)
  return res.data
}

export async function retryTask(taskId: string) {
  const res = await api.post<TaskRecord>(`/tasks/${taskId}/retry`)
  return res.data
}
