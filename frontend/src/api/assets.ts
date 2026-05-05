import client from './client'

export interface SyncAssetsResult {
  success: boolean
  imported: number
  matchedEntities: string[]
  unmatchedFiles: string[]
}

export const assetsApi = {
  sync: (projectId: string) =>
    client.post<SyncAssetsResult>(`/projects/${projectId}/assets/sync`).then(r => r.data),
}
