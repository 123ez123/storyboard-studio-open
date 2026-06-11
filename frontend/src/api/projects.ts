import client from './client'
import type { Project, ProjectKind, ProjectLifecycle, ProjectSummary } from '@/types'

export interface EditingPackageSummary {
  projectId: string
  projectTitle: string
  shotCount: number
  exportedShotCount: number
  missingShotCount: number
  durationSeconds: number
}

export interface SavedEditingPackageResult {
  fileName: string
  filePath: string
  directoryPath: string
  summary: EditingPackageSummary
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
}

function filenameFromDisposition(value: string | undefined, fallback: string) {
  const encoded = value?.match(/filename\\*=UTF-8''([^;]+)/)?.[1]
  if (encoded) return decodeURIComponent(encoded)
  const plain = value?.match(/filename="([^"]+)"/)?.[1]
  return plain ? decodeURIComponent(plain) : fallback
}

export const projectsApi = {
  list: () => client.get<ProjectSummary[]>('/projects').then((r) => r.data),

  get: (id: string) => client.get<Project>(`/projects/${id}`).then((r) => r.data),

  create: (title: string, description = '', kind: ProjectKind = 'production') =>
    client.post<Project>('/projects', { title, description, kind }).then((r) => r.data),

  update: (id: string, data: Partial<{
    title: string
    description: string
    script: string
    kind: ProjectKind
    lifecycle: ProjectLifecycle
  }>) =>
    client.patch<Project>(`/projects/${id}`, data).then((r) => r.data),

  delete: (id: string, confirmationTitle?: string) => client.delete(`/projects/${id}`, {
    data: confirmationTitle ? { confirmation_title: confirmationTitle } : {},
  }),

  reorder: (id: string, shot_order: string[]) =>
    client.patch(`/projects/${id}/reorder`, { shot_order }).then((r) => r.data),

  downloadEditingPackage: async (id: string, durationSeconds = 3) => {
    const res = await client.post<Blob>(
      `/projects/${id}/export/editing-package`,
      { mode: 'download', duration_seconds: durationSeconds },
      { responseType: 'blob' }
    )
    const fileName = filenameFromDisposition(
      res.headers['content-disposition'],
      'davinci_editing_package.zip'
    )
    downloadBlob(res.data, fileName)
    return fileName
  },

  saveEditingPackage: (id: string, savePath: string, durationSeconds = 3) =>
    client.post<SavedEditingPackageResult>(`/projects/${id}/export/editing-package`, {
      mode: 'save',
      save_path: savePath,
      duration_seconds: durationSeconds,
    }).then((r) => r.data),
}
