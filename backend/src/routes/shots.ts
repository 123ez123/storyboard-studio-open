import type { FastifyInstance } from 'fastify'
import * as fs from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import { requireAdmin, validateShotPatch } from '../services/shotLockGuard.js'
import type { CreateShotBody, UpdateShotBody } from '../types/index.js'
import { recordSystemLog } from '../services/systemLog.js'
import { createBackup } from '../services/backupService.js'
import { requireAuthUser } from '../services/authRequest.js'

function backupReasonForPatch(body: UpdateShotBody) {
  if (body.review_status !== undefined || body.approved_version !== undefined) return 'shot_review' as const
  if (body.assignee_id !== undefined || body.assignee_name !== undefined || body.task_status !== undefined) return 'shot_assignment' as const
  return null
}

export async function shotsRoutes(fastify: FastifyInstance) {
  // 获取项目所有镜头
  fastify.get<{ Params: { id: string } }>('/projects/:id/shots', async (request, reply) => {
    try {
      // 故事板包含剧本内容、台词和生成图，必须登录后才能读取。
      if (!requireAuthUser(request, reply)) return reply
      const shots = await fs.readAllShots(request.params.id)
      return shots
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  // 新建镜头
  fastify.post<{ Params: { id: string }; Body: CreateShotBody }>(
    '/projects/:id/shots',
    async (request, reply) => {
      try {
        const admin = requireAdmin(request, reply)
        if (!admin) return reply
        const { after_shot_id, ...overrides } = request.body
        await createBackup({
          reason: 'shot_create',
          projectId: request.params.id,
          user: admin,
          note: '新建镜头前自动创建恢复点',
        })
        const shot = await fs.createShot(request.params.id, after_shot_id, overrides)
        broadcast('shot:created', { project_id: request.params.id, shot_id: shot.id })
        recordSystemLog({
          request,
          user: admin,
          level: 'info',
          category: 'shot',
          action: 'create_shot',
          result: 'success',
          project_id: request.params.id,
          shot_id: shot.id,
          message: '新建镜头成功',
          cn_message: `新建镜头 ${shot.shot_code || shot.id}。`,
        })
        return reply.code(201).send(shot)
      } catch (err) {
        const msg = err instanceof Error ? err.message : '创建失败'
        recordSystemLog({
          request,
          level: 'error',
          category: 'shot',
          action: 'create_shot',
          result: 'failed',
          project_id: request.params.id,
          message: '新建镜头失败',
          raw_error: err,
        })
        if (msg === 'NO_SHOT_CODE_GAP') {
          return reply.code(409).send({ error: 'NO_SHOT_CODE_GAP', message: '当前两个镜头编号之间没有可用编号，请自定义镜头号' })
        }
        if (msg === 'SHOT_CODE_EXISTS') {
          return reply.code(409).send({ error: 'SHOT_CODE_EXISTS', message: '这个镜头号已存在，请换一个' })
        }
        return reply.code(500).send({ error: 'CREATE_FAILED', message: msg })
      }
    }
  )

  // 获取单个镜头
  fastify.get<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId',
    async (request, reply) => {
      try {
        // 单镜头详情同样属于项目生产资料，避免匿名读取。
        if (!requireAuthUser(request, reply)) return reply
        const shot = await fs.readShot(request.params.id, request.params.shotId)
        return shot
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )

  // 更新镜头
  fastify.patch<{ Params: { id: string; shotId: string }; Body: UpdateShotBody }>(
    '/projects/:id/shots/:shotId',
    async (request, reply) => {
      try {
        const user = await validateShotPatch(request, reply, request.params.id, request.params.shotId, request.body)
        if (!user) return reply
        const reason = backupReasonForPatch(request.body)
        if (reason) {
          await createBackup({
            reason,
            projectId: request.params.id,
            user,
            note: reason === 'shot_review' ? '修改导演审核状态前自动创建恢复点' : '修改镜头任务分配前自动创建恢复点',
          })
        }
        const shot = await fs.updateShot(request.params.id, request.params.shotId, request.body)
        broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'shot',
          action: 'update_shot',
          result: 'success',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '更新镜头成功',
          cn_message: `更新镜头 ${shot.shot_code || shot.id}。`,
          detail: { fields: Object.keys(request.body ?? {}) },
        })
        return shot
      } catch (err) {
        recordSystemLog({
          request,
          level: 'error',
          category: 'shot',
          action: 'update_shot',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '更新镜头失败',
          raw_error: err,
        })
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )

  // 删除镜头
  fastify.delete<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId',
    async (request, reply) => {
      try {
        const admin = requireAdmin(request, reply)
        if (!admin) return reply
        await createBackup({
          reason: 'shot_delete',
          projectId: request.params.id,
          user: admin,
          note: '删除镜头前自动创建恢复点',
        })
        await fs.deleteShot(request.params.id, request.params.shotId)
        broadcast('shot:deleted', { project_id: request.params.id, shot_id: request.params.shotId })
        recordSystemLog({
          request,
          user: admin,
          level: 'warn',
          category: 'shot',
          action: 'delete_shot',
          result: 'success',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '删除镜头成功',
          cn_message: `删除镜头 ${request.params.shotId}。`,
        })
        return reply.code(204).send()
      } catch (err) {
        recordSystemLog({
          request,
          level: 'error',
          category: 'shot',
          action: 'delete_shot',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '删除镜头失败',
          raw_error: err,
        })
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )
}
