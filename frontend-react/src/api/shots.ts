import { api } from './client'
import type { MaterialSource, ReferenceMode } from './types'

export type ImageAspectRatio = '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'

export async function generateShotImage(projectId: string, shotId: string, input: {
  prompt?: string
  model?: string
  imageSize?: string
  aspectRatio?: ImageAspectRatio
  size?: string
  reference_ids?: string[]
  materials?: MaterialSource[]
  reference_mode?: ReferenceMode
}) {
  const res = await api.post<{ taskId: string; status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled' }>(
    `/projects/${projectId}/shots/${shotId}/generate`,
    input,
  )
  return res.data
}
