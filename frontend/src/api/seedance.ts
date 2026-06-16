import client from './client'
import type { SeedanceBoard, SeedanceCard, SeedanceContinuityReferenceMode, SeedanceReferenceFrame } from '@/types'

type GenerateImageOptions = {
  model?: string
  imageSize?: string
}

export type SeedancePromptChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
  card_id?: string
}

export type SeedancePromptChat = {
  project_id: string
  messages: SeedancePromptChatMessage[]
  updated_at: string
}

export type SeedancePromptChatCardContext = {
  card_id?: string
  title?: string
  description?: string
  prompt?: string
  duration?: number
  character_names?: string[]
  scene_names?: string[]
  prop_names?: string[]
  asset_bindings?: Array<{ name?: string; type?: string; file_id?: string; alias?: string }>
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
  const encoded = value?.match(/filename\*=UTF-8''([^;]+)/)?.[1]
  if (encoded) return decodeURIComponent(encoded)
  const plain = value?.match(/filename="([^"]+)"/)?.[1]
  return plain ? decodeURIComponent(plain) : fallback
}

export const seedanceApi = {
  getBoard: (projectId: string) =>
    client.get<SeedanceBoard>(`/projects/${projectId}/seedance`).then((response) => response.data),

  getPromptChat: (projectId: string) =>
    client.get<SeedancePromptChat>(`/projects/${projectId}/seedance/prompt-chat`).then((response) => response.data),

  sendPromptChatMessage: (projectId: string, body: { content: string; card_context?: SeedancePromptChatCardContext }) =>
    client.post<{ chat: SeedancePromptChat; message: SeedancePromptChatMessage }>(
      `/projects/${projectId}/seedance/prompt-chat/messages`,
      body
    ).then((response) => response.data),

  clearPromptChat: (projectId: string) =>
    client.delete<SeedancePromptChat>(`/projects/${projectId}/seedance/prompt-chat`).then((response) => response.data),

  extract: (projectId: string, script?: string) =>
    client.post<{ taskId: string; status: string }>(`/projects/${projectId}/seedance/extract`, { script }).then((response) => response.data),

  createCard: (projectId: string, patch?: Partial<SeedanceCard> & { insert_after_card_id?: string }) =>
    client.post<{ card: SeedanceCard }>(`/projects/${projectId}/seedance/cards`, patch ?? {}).then((response) => response.data.card),

  updateCard: (projectId: string, cardId: string, patch: Partial<SeedanceCard>) =>
    client.patch<{ card: SeedanceCard }>(`/projects/${projectId}/seedance/cards/${cardId}`, patch).then((response) => response.data.card),

  deleteCard: (projectId: string, cardId: string) =>
    client.delete<{ ok: boolean; board: SeedanceBoard }>(`/projects/${projectId}/seedance/cards/${cardId}`).then((response) => response.data),

  generatePreview: (projectId: string, cardId: string, options?: GenerateImageOptions) =>
    client.post<{ taskId: string; status: string }>(`/projects/${projectId}/seedance/cards/${cardId}/preview`, options ?? {}).then((response) => response.data),

  generatePreviewBatch: (projectId: string, cardIds: string[], options?: GenerateImageOptions) =>
    client.post<{ tasks: Array<{ taskId: string; status: string }> }>(`/projects/${projectId}/seedance/preview-batch`, {
      card_ids: cardIds,
      ...(options ?? {}),
    }).then((response) => response.data),

  generateVideo: (projectId: string, cardId: string) =>
    client.post<{ taskId: string; status: string }>(`/projects/${projectId}/seedance/cards/${cardId}/video`, {}).then((response) => response.data),

  captureReferenceFrame: (projectId: string, cardId: string, body: {
    image_data_url: string
    source_video_version?: number
    source_time_seconds?: number
    width?: number
    height?: number
  }) =>
    client.post<{ frame: SeedanceReferenceFrame; card: SeedanceCard }>(`/projects/${projectId}/seedance/cards/${cardId}/reference-frames`, body)
      .then((response) => response.data),

  addContinuityReference: (projectId: string, cardId: string, body: {
    source_card_id: string
    frame_id: string
    mode: SeedanceContinuityReferenceMode
    note?: string
  }) =>
    client.post<{ card: SeedanceCard }>(`/projects/${projectId}/seedance/cards/${cardId}/continuity-references`, body)
      .then((response) => response.data.card),

  removeContinuityReference: (projectId: string, cardId: string, referenceId: string) =>
    client.delete<{ ok: boolean; card: SeedanceCard }>(`/projects/${projectId}/seedance/cards/${cardId}/continuity-references/${referenceId}`)
      .then((response) => response.data.card),

  uploadLocalReference: (projectId: string, cardId: string, file: File, name?: string) => {
    const form = new FormData()
    form.append('file', file)
    if (name?.trim()) form.append('name', name.trim())
    return client.post<{ card: SeedanceCard }>(`/projects/${projectId}/seedance/cards/${cardId}/local-references`, form)
      .then((response) => response.data.card)
  },

  cropAssetReference: (projectId: string, cardId: string, body: {
    file_id: string
    name?: string
    crop: { x: number; y: number; width: number; height: number }
  }) =>
    client.post<{ card: SeedanceCard }>(`/projects/${projectId}/seedance/cards/${cardId}/local-references/crop-asset`, body)
      .then((response) => response.data.card),

  removeLocalReference: (projectId: string, cardId: string, referenceId: string) =>
    client.delete<{ ok: boolean; card: SeedanceCard }>(`/projects/${projectId}/seedance/cards/${cardId}/local-references/${referenceId}`)
      .then((response) => response.data.card),

  downloadEditingPackage: async (projectId: string) => {
    const res = await client.post<Blob>(
      `/projects/${projectId}/seedance/export/editing-package`,
      { mode: 'download' },
      { responseType: 'blob' }
    )
    const fileName = filenameFromDisposition(
      res.headers['content-disposition'],
      'seedance_davinci_package.zip'
    )
    downloadBlob(res.data, fileName)
    return fileName
  },

  getFailedReport: (projectId: string) =>
    client.get<string>(`/projects/${projectId}/seedance/failed-report`, {
      responseType: 'text',
      headers: { Accept: 'text/markdown' },
    }).then((response) => response.data),
}
