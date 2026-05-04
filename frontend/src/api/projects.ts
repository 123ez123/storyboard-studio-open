import client from './client'
import type { Project, ProjectSummary } from '@/types'

export const projectsApi = {
  list: () => client.get<ProjectSummary[]>('/projects').then((r) => r.data),

  get: (id: string) => client.get<Project>(`/projects/${id}`).then((r) => r.data),

  create: (title: string, description = '') =>
    client.post<Project>('/projects', { title, description }).then((r) => r.data),

  update: (id: string, data: Partial<{ title: string; description: string; script: string }>) =>
    client.patch<Project>(`/projects/${id}`, data).then((r) => r.data),

  delete: (id: string) => client.delete(`/projects/${id}`),

  reorder: (id: string, shot_order: string[]) =>
    client.patch(`/projects/${id}/reorder`, { shot_order }).then((r) => r.data),
}
