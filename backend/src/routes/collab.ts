import type { FastifyInstance, FastifyRequest } from 'fastify'
import { broadcast } from '../services/sse.js'
import {
  createComment,
  findUser,
  getShotState,
  listComments,
  listUsers,
  loginUser,
  updateShotState,
  type ReviewStatus,
  type UserRole,
} from '../services/collabDb.js'

const userRoles = new Set<UserRole>(['director', 'artist', 'admin'])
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
