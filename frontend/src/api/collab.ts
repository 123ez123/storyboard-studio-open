import client from './client'
import type { ShotEditLock } from '@/types'

export const collabApi = {
  listLocks: (projectId: string) =>
    client.get<{ locks: ShotEditLock[] }>(`/collab/projects/${projectId}/locks`).then((res) => res.data.locks),

  getLock: (projectId: string, shotId: string) =>
    client.get<{ lock: ShotEditLock | null }>(`/collab/projects/${projectId}/shots/${shotId}/lock`).then((res) => res.data.lock),

  acquireLock: (projectId: string, shotId: string, ttlMs = 45000) =>
    client
      .post<{ lock: ShotEditLock }>(`/collab/projects/${projectId}/shots/${shotId}/lock`, { ttl_ms: ttlMs })
      .then((res) => res.data.lock),

  refreshLock: (projectId: string, shotId: string, ttlMs = 45000) =>
    client
      .patch<{ lock: ShotEditLock }>(`/collab/projects/${projectId}/shots/${shotId}/lock`, { ttl_ms: ttlMs })
      .then((res) => res.data.lock),

  releaseLock: (projectId: string, shotId: string, force = false) =>
    client.delete<{ ok: boolean }>(`/collab/projects/${projectId}/shots/${shotId}/lock${force ? '?force=true' : ''}`).then((res) => res.data),
}
