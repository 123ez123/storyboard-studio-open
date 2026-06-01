import { api } from './client'
import type { AssetType, RefAsset } from './types'

export async function listReferences(filters?: { type?: AssetType }) {
  const res = await api.get<RefAsset[]>('/references', { params: filters })
  return res.data
}
