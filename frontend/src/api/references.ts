import client from './client'
import type { AssetType, RefAsset } from '@/types'

export interface BrowseFile {
  name: string
  path: string
}

export const refsApi = {
  list: (projectId: string) =>
    client.get<RefAsset[]>(`/projects/${projectId}/references`).then(r => r.data),

  upload: (projectId: string, file: File, type: AssetType, name?: string) => {
    const form = new FormData()
    form.append('file', file)
    form.append('type', type)
    form.append('name', name || file.name)
    return client.post<RefAsset>(`/projects/${projectId}/references`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data)
  },

  importPaths: (projectId: string, paths: string[], type: AssetType = 'prop') =>
    client.post<RefAsset[]>(`/projects/${projectId}/references/import`, { paths, type }).then(r => r.data),

  delete: (projectId: string, refId: string) =>
    client.delete(`/projects/${projectId}/references/${refId}`),

  browseFolder: (folderPath: string) =>
    client.get<BrowseFile[]>('/files/browse', { params: { path: folderPath } }).then(r => r.data),

  imageSrc: (filePath: string) =>
    `/api/files/image?path=${encodeURIComponent(filePath)}`,
}
