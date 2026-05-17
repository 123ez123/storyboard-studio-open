import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { currentAuthUser } from '../services/authRequest.js'
import { createBackup, listBackups, restoreBackup } from '../services/backupService.js'
import { recordSystemLog } from '../services/systemLog.js'

function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  if (user.role !== 'admin') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以管理数据备份' })
    return null
  }
  return user
}

export async function backupsRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { projectId?: string; limit?: string } }>('/admin/backups', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    const backups = await listBackups({
      projectId: request.query.projectId,
      limit: Number(request.query.limit ?? 200),
    })
    return { backups }
  })

  fastify.post<{ Body: { project_id?: string; note?: string } }>('/admin/backups', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    try {
      const backup = await createBackup({
        reason: 'manual',
        projectId: request.body?.project_id,
        user: admin,
        note: request.body?.note?.trim() || '管理员手动创建恢复点',
      })
      recordSystemLog({
        request,
        user: admin,
        level: 'info',
        category: 'backup',
        action: 'create_backup',
        result: 'success',
        project_id: backup.project_id,
        message: '创建数据备份成功',
        cn_message: `管理员创建了恢复点：${backup.note}。`,
        detail: { backup_id: backup.id },
      })
      return reply.code(201).send({ backup })
    } catch (err) {
      recordSystemLog({
        request,
        user: admin,
        level: 'error',
        category: 'backup',
        action: 'create_backup',
        result: 'failed',
        project_id: request.body?.project_id,
        message: '创建数据备份失败',
        raw_error: err,
      })
      const message = err instanceof Error ? err.message : '创建备份失败'
      return reply.code(500).send({ error: 'CREATE_BACKUP_FAILED', message })
    }
  })

  fastify.post<{ Params: { backupId: string } }>('/admin/backups/:backupId/restore', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    try {
      const result = await restoreBackup({ backupId: request.params.backupId, user: admin })
      recordSystemLog({
        request,
        user: admin,
        level: 'warn',
        category: 'backup',
        action: 'restore_backup',
        result: 'success',
        project_id: result.restored.project_id,
        message: '恢复数据备份成功',
        cn_message: `管理员恢复了 ${result.restored.created_at} 的恢复点；恢复前状态已自动保存。`,
        detail: {
          restored_backup_id: result.restored.id,
          safety_backup_id: result.safety_backup.id,
        },
      })
      return result
    } catch (err) {
      recordSystemLog({
        request,
        user: admin,
        level: 'error',
        category: 'backup',
        action: 'restore_backup',
        result: 'failed',
        message: '恢复数据备份失败',
        raw_error: err,
        detail: { backup_id: request.params.backupId },
      })
      const message = err instanceof Error && err.message === 'BACKUP_NOT_FOUND' ? '恢复点不存在' : '恢复失败'
      return reply.code(404).send({ error: 'RESTORE_BACKUP_FAILED', message })
    }
  })
}
