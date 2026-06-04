import client from './client'
import type { AssetType, RefAsset } from '@/types'

export interface BrowseFile {
  name: string
  path: string
}

export const refsApi = {
  list: (filters?: { type?: AssetType }) =>
    client.get<RefAsset[]>('/references', { params: filters }).then(r => r.data),

  upload: (file: File, type: AssetType, name?: string) => {
    const form = new FormData()
    form.append('file', file)
    form.append('type', type)
    form.append('name', name || file.name)
    return client.post<RefAsset>('/references', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data)
  },

  importPaths: (paths: string[], type: AssetType = 'prop') =>
    client.post<RefAsset[]>('/references/import', { paths, type }).then(r => r.data),

  delete: (refId: string) =>
    client.delete(`/references/${refId}`),

  browseFolder: (folderPath: string) =>
    client.get<BrowseFile[]>('/files/browse', { params: { path: folderPath } }).then(r => r.data),

  imageSrc: (filePath: string) =>
    `/api/files/image?path=${encodeURIComponent(filePath)}`,
}
