import client from './client'
import type { TaskRecord } from '@/types'

export const tasksApi = {
  list: (params?: { projectId?: string; status?: TaskRecord['status']; shotId?: string }) =>
    client
      .get<TaskRecord[]>('/tasks', {
        params: {
          projectId: params?.projectId,
          status: params?.status,
          shotId: params?.shotId,
        },
      })
      .then((r) => r.data),

  get: (taskId: string) =>
    client.get<TaskRecord>(`/tasks/${taskId}`).then((r) => r.data),

  cancel: (taskId: string) =>
    client.post<TaskRecord>(`/tasks/${taskId}/cancel`).then((r) => r.data),

  retry: (taskId: string) =>
    client.post<TaskRecord>(`/tasks/${taskId}/retry`).then((r) => r.data),

  dismiss: (taskId: string) =>
    client.post<{ ok: true }>(`/tasks/${taskId}/dismiss`).then((r) => r.data),

  clearAll: (projectId?: string) =>
    client.delete<{ ok: true; dismissed: number }>('/tasks', { params: { projectId } }).then((r) => r.data),
}
