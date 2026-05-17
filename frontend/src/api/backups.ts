import client from './client'
import type { BackupMeta } from '@/types'

export const backupsApi = {
  list: (params: { projectId?: string; limit?: number } = {}) =>
    client.get<{ backups: BackupMeta[] }>('/admin/backups', { params }).then((res) => res.data.backups),

  create: (body: { project_id?: string; note?: string } = {}) =>
    client.post<{ backup: BackupMeta }>('/admin/backups', body).then((res) => res.data.backup),

  restore: (backupId: string) =>
    client.post<{ restored: BackupMeta; safety_backup: BackupMeta }>(`/admin/backups/${backupId}/restore`).then((res) => res.data),
}
