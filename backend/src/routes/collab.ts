import type { FastifyInstance } from 'fastify'
import { broadcast } from '../services/sse.js'
import { requireAuthUser } from '../services/authRequest.js'
import type { AuthUser } from '../services/authDb.js'
import { ensureCanAcquireEditLock } from '../services/shotLockGuard.js'
import {
  acquireEditLock,
  createComment,
  getEditLock,
  getShotState,
  listEditLocks,
  listComments,
  refreshEditLock,
  releaseEditLock,
  updateShotState,
  type CollabUser,
  type ReviewStatus,
  type UserRole,
} from '../services/collabDb.js'
import { recordSystemLog } from '../services/systemLog.js'

const reviewStatuses = new Set<ReviewStatus>(['todo', 'in_progress', 'review', 'changes_requested', 'approved', 'locked'])

function toCollabUser(user: AuthUser): CollabUser {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    created_at: user.created_at,
    updated_at: user.updated_at,
  }
}

function canPatchState(user: AuthUser, status: ReviewStatus) {
  if (user.role === 'admin') return true
  if (status === 'approved' || status === 'changes_requested' || status === 'locked') {
    return user.role === 'director'
  }
  return user.role === 'artist' || user.role === 'director'
}

function isReadOnlyRole(user: AuthUser) {
  return user.role === 'producer' || user.role === 'boss'
}

export async function collabRoutes(fastify: FastifyInstance) {
  fastify.get('/collab/users', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
    return { users: [] }
  })

  fastify.post<{ Body: { name?: string; role?: UserRole } }>('/collab/login', async (request, reply) => {
    return reply.code(410).send({
      error: 'COLLAB_LOGIN_REMOVED',
      message: '协作身份已统一为正式登录账号，请使用账号登录',
    })
  })

  fastify.get<{ Params: { projectId: string } }>(
    '/collab/projects/:projectId/locks',
    async (request, reply) => {
      if (!requireAuthUser(request, reply)) return reply
      return { locks: listEditLocks(request.params.projectId) }
    }
  )

  fastify.get<{ Params: { projectId: string; shotId: string } }>(
    '/collab/projects/:projectId/shots/:shotId/lock',
    async (request, reply) => {
      if (!requireAuthUser(request, reply)) return reply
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
    async (request, reply) => {
      if (!requireAuthUser(request, reply)) return reply
      return getShotState(request.params.projectId, request.params.shotId)
    }
  )

  fastify.patch<{ Params: { projectId: string; shotId: string }; Body: { status?: ReviewStatus } }>(
    '/collab/projects/:projectId/shots/:shotId/state',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      const status = request.body.status
      if (!status || !reviewStatuses.has(status)) {
        return reply.code(400).send({ error: 'INVALID_STATUS', message: '镜头状态无效' })
      }
      if (!canPatchState(user, status)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '当前账号不能修改到这个协作状态' })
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
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'shot',
        action: 'update_collab_state',
        result: 'success',
        project_id: request.params.projectId,
        shot_id: request.params.shotId,
        message: '更新协作状态',
        cn_message: `${user.name} 把镜头协作状态改为 ${status}。`,
      })
      return state
    }
  )

  fastify.get<{ Params: { projectId: string; shotId: string } }>(
    '/collab/projects/:projectId/shots/:shotId/comments',
    async (request, reply) => {
      if (!requireAuthUser(request, reply)) return reply
      return listComments(request.params.projectId, request.params.shotId)
    }
  )

  fastify.post<{ Params: { projectId: string; shotId: string }; Body: { body?: string; node_id?: string; x?: number; y?: number } }>(
    '/collab/projects/:projectId/shots/:shotId/comments',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (isReadOnlyRole(user)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '当前账号只有查看权限，不能新增批注' })
      }
      const body = request.body.body?.trim()
      if (!body) return reply.code(400).send({ error: 'INVALID_INPUT', message: '批注内容不能为空' })

      const comment = createComment({
        projectId: request.params.projectId,
        shotId: request.params.shotId,
        user: toCollabUser(user),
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
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'shot',
        action: 'create_comment',
        result: 'success',
        project_id: request.params.projectId,
        shot_id: request.params.shotId,
        message: '新增镜头批注',
        cn_message: `${user.name} 给镜头添加了批注。`,
        detail: { comment_id: comment.id },
      })
      return reply.code(201).send(comment)
    }
  )
}
