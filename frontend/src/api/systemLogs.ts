import client from './client'
import type { SystemLogCategory, SystemLogLevel, SystemLogRecord } from '@/types'

export const systemLogsApi = {
  list: (params: {
    limit?: number
    level?: SystemLogLevel | 'all'
    category?: SystemLogCategory | 'all'
    q?: string
  } = {}) =>
    client.get<{ logs: SystemLogRecord[] }>('/admin/logs', { params }).then((res) => res.data.logs),
}
