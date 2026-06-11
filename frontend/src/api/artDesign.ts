import client from './client'
import type { ArtDesignBoard, ArtDesignItem, ArtDesignType, AssetCatalogEntity } from '@/types'

type GenerateOptions = {
  model?: string
  imageSize?: string
  aspectRatio?: '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'
}

export const artDesignApi = {
  getBoard: (projectId: string) =>
    client.get<ArtDesignBoard>(`/projects/${projectId}/art-design`).then((response) => response.data),

  extract: (projectId: string, script?: string) =>
    client.post<ArtDesignBoard>(`/projects/${projectId}/art-design/extract`, { script }).then((response) => response.data),

  createItem: (projectId: string, input: {
    type: ArtDesignType
    name: string
    description?: string
    insert_after_item_id?: string
  }) =>
    client.post<{ item: ArtDesignItem }>(`/projects/${projectId}/art-design/items`, input).then((response) => response.data.item),

  updateItem: (projectId: string, itemId: string, patch: Partial<{
    type: ArtDesignType
    name: string
    description: string
    variant_name: string
    prompt: string
    decision: ArtDesignItem['decision']
    status: ArtDesignItem['status']
    existing_entity_id: string
    existing_variant_id: string
    selected_version: number
  }>) =>
    client.patch<{ item: ArtDesignItem }>(`/projects/${projectId}/art-design/items/${itemId}`, patch).then((response) => response.data.item),

  generate: (projectId: string, itemId: string, options?: GenerateOptions) =>
    client.post<{ taskId: string; status: string }>(`/projects/${projectId}/art-design/items/${itemId}/generate`, options ?? {}).then((response) => response.data),

  generateBatch: (projectId: string, itemIds: string[], options?: GenerateOptions) =>
    client.post<{ tasks: Array<{ taskId: string; status: string }> }>(`/projects/${projectId}/art-design/generate-batch`, {
      item_ids: itemIds,
      ...(options ?? {}),
    }).then((response) => response.data),

  publish: (projectId: string, itemId: string) =>
    client.post<{ entity?: AssetCatalogEntity; item: ArtDesignItem }>(`/projects/${projectId}/art-design/items/${itemId}/publish`).then((response) => response.data),

  submitReview: (projectId: string, itemId: string) =>
    client.post<{ item: ArtDesignItem }>(`/projects/${projectId}/art-design/items/${itemId}/submit-review`).then((response) => response.data),

  review: (projectId: string, itemId: string, action: 'approve' | 'changes_requested', note?: string) =>
    client.post<{ entity?: AssetCatalogEntity; item: ArtDesignItem }>(`/projects/${projectId}/art-design/items/${itemId}/review`, { action, note }).then((response) => response.data),
}
