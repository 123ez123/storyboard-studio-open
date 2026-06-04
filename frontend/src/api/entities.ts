import client from './client'
import type { Character, Scene, Prop } from '@/types'

export interface GlobalEntitiesResponse {
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
}

export const entitiesApi = {
  list: () =>
    client.get<GlobalEntitiesResponse>('/entities').then(r => r.data),

  create: (type: 'character' | 'scene' | 'prop', name: string, description?: string) =>
    client.post('/entities', { type, name, description }).then(r => r.data),

  update: (entityType: string, entityId: string, data: Record<string, unknown>) =>
    client.patch(`/entities/${entityType}/${entityId}`, data).then(r => r.data),

  delete: (entityType: string, entityId: string) =>
    client.delete(`/entities/${entityType}/${entityId}`),
}
