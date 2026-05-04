import client from './client'
import type { Shot } from '@/types'

export const aiApi = {
  parseScript: (projectId: string, script: string, stylePreset?: string) =>
    client
      .post<{ shots: Shot[]; count: number }>('/ai/parse-script', {
        project_id: projectId,
        script,
        style_preset: stylePreset,
      })
      .then((r) => r.data),
}
