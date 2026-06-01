import { api } from './client'
import type { ProjectSummary, Shot } from './types'

export async function listProjects() {
  const res = await api.get<ProjectSummary[]>('/projects')
  return res.data
}

export async function listShots(projectId: string) {
  const res = await api.get<Shot[]>(`/projects/${projectId}/shots`)
  return res.data
}

export async function getShot(projectId: string, shotId: string) {
  const res = await api.get<Shot>(`/projects/${projectId}/shots/${shotId}`)
  return res.data
}
