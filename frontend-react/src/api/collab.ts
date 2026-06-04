import { api } from './client'
import type { Comment, ReviewStatus, ShotCollabState, User } from './types'

export async function listUsers() {
  const res = await api.get<User[]>('/collab/users')
  return res.data
}

export async function login(name: string, role: User['role']) {
  const res = await api.post<User>('/collab/login', { name, role })
  return res.data
}

export async function getShotState(projectId: string, shotId: string) {
  const res = await api.get<ShotCollabState>(`/collab/projects/${projectId}/shots/${shotId}/state`)
  return res.data
}

export async function updateShotState(projectId: string, shotId: string, status: ReviewStatus) {
  const res = await api.patch<ShotCollabState>(`/collab/projects/${projectId}/shots/${shotId}/state`, { status })
  return res.data
}

export async function listComments(projectId: string, shotId: string) {
  const res = await api.get<Comment[]>(`/collab/projects/${projectId}/shots/${shotId}/comments`)
  return res.data
}

export async function createComment(projectId: string, shotId: string, input: {
  body: string
  node_id?: string
  x?: number
  y?: number
}) {
  const res = await api.post<Comment>(`/collab/projects/${projectId}/shots/${shotId}/comments`, input)
  return res.data
}
