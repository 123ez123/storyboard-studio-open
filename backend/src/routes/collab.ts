import type { FastifyInstance, FastifyRequest } from 'fastify'
import { broadcast } from '../services/sse.js'
import { requireAuthUser } from '../services/authRequest.js'
import { ensureCanAcquireEditLock } from '../services/shotLockGuard.js'
import {
  acquireEditLock,
  createComment,
  findUser,
  getEditLock,
  getShotState,
  listEditLocks,
  listComments,
  listUsers,
  loginUser,
  refreshEditLock,
  releaseEditLock,
  updateShotState,
  type ReviewStatus,
  type UserRole,
} from '../services/collabDb.js'

const userRoles = new Set<UserRole>(['director', 'artist', 'admin', 'asset_artist'])
const reviewStatuses = new Set<ReviewStatus>(['todo', 'in_progress', 'review', 'changes_requested', 'approved', 'locked'])

function requireUser(request: FastifyRequest) {
  const userId = request.headers['x-user-id']
  const user = findUser(Array.isArray(userId) ? userId[0] : userId)
  return user
}

export async function collabRoutes(fastify: FastifyInstance) {
  fastify.get('/collab/users', async () => {
    return listUsers()
  })

  fastify.post<{ Body: { name?: string; role?: UserRole } }>('/collab/login', async (request, reply) => {
    const name = request.body.name?.trim()
    const role = request.body.role
    if (!name || !role || !userRoles.has(role)) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '请输入姓名并选择有效角色' })
    }
    return loginUser(name, role)
  })

  fastify.get<{ Params: { projectId: string } }>(
    '/collab/projects/:projectId/locks',
    async (request) => {
      return { locks: listEditLocks(request.params.projectId) }
    }
  )

  fastify.get<{ Params: { projectId: string; shotId: string } }>(
    '/collab/projects/:projectId/shots/:shotId/lock',
    async (request) => {
      return { lock: getEditLock(request.params.projectId, request.params.shotId) }
    }
  )

  fastify.post<{ Params: { projectId: string; shotId: string }; Body: { ttl_ms?: number } }>(
    '/collab/projects/:projectId/shots/:shotId/lock',
    async (request, reply) => {
      const user = await ensureCanAcquireEditLock(request, reply, request.params.projectId, request.params.shotId)
      if (!user) return reply

      const result = acquireEditLock({
        projectId: request.params.projectId,
        shotId: request.params.shotId,
        user,
        ttlMs: request.body.ttl_ms,
      })
      broadcast('shot:lock-updated', {
        project_id: request.params.projectId,
        shot_id: request.params.shotId,
        lock: result.lock,
      })
      if (!result.ok) {
        return reply.code(409).send({
          error: 'SHOT_LOCKED',
          message: `这个镜头正在由 ${result.lock.user_name} 编辑`,
          lock: result.lock,
        })
      }
      return { lock: result.lock }
    }
  )

  fastify.patch<{ Params: { projectId: string; shotId: string }; Body: { ttl_ms?: number } }>(
    '/collab/projects/:projectId/shots/:shotId/lock',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      const lock = refreshEditLock({
        projectId: request.params.projectId,
        shotId: request.params.shotId,
        userId: user.id,
        ttlMs: request.body.ttl_ms,
      })
      if (!lock) {
        return reply.code(409).send({ error: 'LOCK_LOST', message: '编辑锁已失效，请刷新页面后重试' })
      }
      broadcast('shot:lock-updated', {
        project_id: request.params.projectId,
        shot_id: request.params.shotId,
        lock,
      })
      return { lock }
    }
  )

  fastify.delete<{ Params: { projectId: string; shotId: string }; Querystring: { force?: string } }>(
    '/collab/projects/:projectId/shots/:shotId/lock',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      const force = user.role === 'admin' && request.query.force === 'true'
      const lock = releaseEditLock(request.params.projectId, request.params.shotId, user.id, force)
      if (lock) {
        return reply.code(403).send({ error: 'LOCK_OWNED_BY_OTHER', message: `这个镜头正在由 ${lock.user_name} 编辑`, lock })
      }
      broadcast('shot:lock-updated', {
        project_id: request.params.projectId,
        shot_id: request.params.shotId,
        lock: null,
      })
      return { ok: true }
    }
  )

  fastify.get<{ Params: { projectId: string; shotId: string } }>(
    '/collab/projects/:projectId/shots/:shotId/state',
    async (request) => {
      return getShotState(request.params.projectId, request.params.shotId)
    }
  )

  fastify.patch<{ Params: { projectId: string; shotId: string }; Body: { status?: ReviewStatus } }>(
    '/collab/projects/:projectId/shots/:shotId/state',
    async (request, reply) => {
      const user = requireUser(request)
      if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先选择本地用户身份' })
      const status = request.body.status
      if (!status || !reviewStatuses.has(status)) {
        return reply.code(400).send({ error: 'INVALID_STATUS', message: '镜头状态无效' })
      }
      const state = updateShotState(request.params.projectId, request.params.shotId, {
        status,
        updated_by: user.id,
        reviewer_id: status === 'approved' || status === 'changes_requested' ? user.id : undefined,
      })
      broadcast('shot:state-updated', {
        project_id: request.params.projectId,
        shot_id: request.params.shotId,
        state,
      })
      return state
    }
  )

  fastify.get<{ Params: { projectId: string; shotId: string } }>(
    '/collab/projects/:projectId/shots/:shotId/comments',
    async (request) => {
      return listComments(request.params.projectId, request.params.shotId)
    }
  )

  fastify.post<{ Params: { projectId: string; shotId: string }; Body: { body?: string; node_id?: string; x?: number; y?: number } }>(
    '/collab/projects/:projectId/shots/:shotId/comments',
    async (request, reply) => {
      const user = requireUser(request)
      if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先选择本地用户身份' })
      const body = request.body.body?.trim()
      if (!body) return reply.code(400).send({ error: 'INVALID_INPUT', message: '批注内容不能为空' })

      const comment = createComment({
        projectId: request.params.projectId,
        shotId: request.params.shotId,
        user,
        body,
        nodeId: request.body.node_id,
        x: request.body.x,
        y: request.body.y,
      })
      broadcast('shot:comment-created', {
        project_id: request.params.projectId,
        shot_id: request.params.shotId,
        comment,
      })
      return reply.code(201).send(comment)
    }
  )
}
