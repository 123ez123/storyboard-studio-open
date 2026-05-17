import type { FastifyInstance } from 'fastify'
import * as fs from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import { requireAdmin, validateShotPatch } from '../services/shotLockGuard.js'
import type { CreateShotBody, UpdateShotBody } from '../types/index.js'

export async function shotsRoutes(fastify: FastifyInstance) {
  // 获取项目所有镜头
  fastify.get<{ Params: { id: string } }>('/projects/:id/shots', async (request, reply) => {
    try {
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
        const shot = await fs.createShot(request.params.id, after_shot_id, overrides)
        broadcast('shot:created', { project_id: request.params.id, shot_id: shot.id })
        return reply.code(201).send(shot)
      } catch (err) {
        const msg = err instanceof Error ? err.message : '创建失败'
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
        const shot = await fs.updateShot(request.params.id, request.params.shotId, request.body)
        broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        return shot
      } catch {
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
        await fs.deleteShot(request.params.id, request.params.shotId)
        broadcast('shot:deleted', { project_id: request.params.id, shot_id: request.params.shotId })
        return reply.code(204).send()
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )
}
