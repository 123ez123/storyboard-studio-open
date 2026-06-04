import client from './client'

export interface SyncAssetsResult {
  success: boolean
  imported: number
  matchedEntities: string[]
  unmatchedFiles: string[]
}

export const assetsApi = {
  sync: () =>
    client.post<SyncAssetsResult>('/assets/sync').then(r => r.data),
}
