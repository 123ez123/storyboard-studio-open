import client from './client'
import type { Character, Scene, Prop, ShotTableRow, Shot } from '@/types'

export const aiApi = {
  parseScript: (projectId: string, script: string, stylePreset?: string) =>
    client
      .post<{ shots: Shot[]; count: number }>('/ai/parse-script', {
        project_id: projectId,
        script,
        style_preset: stylePreset,
      })
      .then((r) => r.data),

  analyzeScript: (projectId: string, script: string, stylePreset?: string) =>
    client
      .post<{
        characters: Character[]
        scenes: Scene[]
        props: Prop[]
        rows: ShotTableRow[]
        count: number
        bound_count?: number
      }>('/ai/analyze-script', {
        project_id: projectId,
        script,
        style_preset: stylePreset,
      })
      .then((r) => r.data),

  commitShotTable: (projectId: string, rows: ShotTableRow[]) =>
    client
      .post<{ shots: Shot[]; count: number }>('/ai/commit-shot-table', {
        project_id: projectId,
        rows,
      })
      .then((r) => r.data),
}
