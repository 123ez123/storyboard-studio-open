import client from './client'
import type {
  AssetCatalogAlias,
  AssetCatalogEntity,
  AssetCatalogFile,
  AssetCatalogType,
  AssetCatalogVariant,
  AssetFileType,
  AssetVariantType,
} from '@/types'

export const assetCatalogApi = {
  listEntities: (params?: { type?: AssetCatalogType; q?: string; summary?: boolean; limit?: number; offset?: number }) =>
    client.get<{ entities: AssetCatalogEntity[] }>('/asset-catalog/entities', { params }).then((res) => res.data.entities),

  getEntity: (id: string) =>
    client.get<{ entity: AssetCatalogEntity }>(`/asset-catalog/entities/${id}`).then((res) => res.data.entity),

  createEntity: (data: { type: AssetCatalogType; display_name: string; description?: string }) =>
    client.post<{ entity: AssetCatalogEntity }>('/asset-catalog/entities', data).then((res) => res.data.entity),

  updateEntity: (id: string, data: { type?: AssetCatalogType; display_name?: string; description?: string; archived?: boolean }) =>
    client.patch<{ entity: AssetCatalogEntity }>(`/asset-catalog/entities/${id}`, data).then((res) => res.data.entity),

  deleteEntity: (id: string) =>
    client.delete<{ ok: boolean }>(`/asset-catalog/entities/${id}`).then((res) => res.data),

  createAlias: (entityId: string, alias: string) =>
    client.post<{ alias: AssetCatalogAlias }>(`/asset-catalog/entities/${entityId}/aliases`, { alias }).then((res) => res.data.alias),

  createVariant: (entityId: string, data: {
    name: string
    variant_type?: AssetVariantType
    tags?: string[]
    description?: string
    is_default?: boolean
  }) =>
    client.post<{ variant: AssetCatalogVariant }>(`/asset-catalog/entities/${entityId}/variants`, data).then((res) => res.data.variant),

  uploadFile: (data: {
    entity_id: string
    variant_id?: string
    file_type: AssetFileType
    file: File
    display_name?: string
    note?: string
  }) => {
    const form = new FormData()
    form.append('entity_id', data.entity_id)
    if (data.variant_id) form.append('variant_id', data.variant_id)
    form.append('file_type', data.file_type)
    if (data.display_name) form.append('display_name', data.display_name)
    if (data.note) form.append('note', data.note)
    form.append('file', data.file)
    return client.post<{ file: AssetCatalogFile }>('/asset-catalog/files', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((res) => res.data.file)
  },

  replaceFile: (fileId: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return client.patch<{ file: AssetCatalogFile }>(`/asset-catalog/files/${fileId}`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((res) => res.data.file)
  },

  migrateLegacyReferences: () =>
    client.post<{ result: { total: number; migrated: number; skipped: number; failed: number } }>('/asset-catalog/migrate-references')
      .then((res) => res.data.result),
}
