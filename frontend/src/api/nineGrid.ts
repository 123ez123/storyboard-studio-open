import client from './client'
import type { NineGridBoard, NineGridGroup } from '@/types'

export interface NineGridGenerateOptions {
  group_ids?: string[]
  model?: string
  imageSize?: string
  aspectRatio?: '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'
  reference_mode?: 'full' | 'light' | 'none'
}

export const nineGridApi = {
  get: (projectId: string) =>
    client.get<NineGridBoard>(`/projects/${projectId}/nine-grid`).then((r) => r.data),

  extract: (projectId: string, script?: string) =>
    client.post<NineGridBoard>(`/projects/${projectId}/nine-grid/extract`, { script }).then((r) => r.data),

  fromSeedance: (projectId: string) =>
    client.post<NineGridBoard>(`/projects/${projectId}/nine-grid/from-seedance`).then((r) => r.data),

  updateGroup: (projectId: string, groupId: string, data: Partial<Pick<NineGridGroup, 'title' | 'story_function' | 'emotion_arc' | 'grid_prompt' | 'cells'>>) =>
    client.patch<{ group: NineGridGroup }>(`/projects/${projectId}/nine-grid/groups/${groupId}`, data).then((r) => r.data.group),

  generateGroup: (projectId: string, groupId: string, options: NineGridGenerateOptions = {}) =>
    client.post<{ taskId: string; status: string }>(`/projects/${projectId}/nine-grid/groups/${groupId}/generate`, options).then((r) => r.data),

  generateBatch: (projectId: string, options: NineGridGenerateOptions = {}) =>
    client.post<{ tasks: Array<{ taskId: string; status: string }> }>(`/projects/${projectId}/nine-grid/generate-batch`, options).then((r) => r.data),
}
