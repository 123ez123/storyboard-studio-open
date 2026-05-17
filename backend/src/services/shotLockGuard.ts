import type { FastifyReply, FastifyRequest } from 'fastify'
import { findUserById, type AuthUser } from './authDb.js'
import { currentAuthUser } from './authRequest.js'
import { forceReleaseShotEditLock, getEditLock } from './collabDb.js'
import { readShot } from './fileSystem.js'
import type { Shot, UpdateShotBody } from '../types/index.js'

const editFields = new Set([
  'description',
  'shot_type',
  'shot_code',
  'prompt',
  'notes',
  'current_version',
  'reference_ids',
  'generation_context',
])

const managementFields = new Set([
  'assignee_id',
  'assignee_name',
  'shot_code',
])

const reviewFields = new Set([
  'approved_version',
  'review_status',
])

export function hasEditPayload(body: Record<string, unknown> | undefined) {
  if (!body) return false
  return Object.keys(body).some((key) => editFields.has(key))
}

export function hasManagementPayload(body: Record<string, unknown> | undefined) {
  if (!body) return false
  return Object.keys(body).some((key) => managementFields.has(key))
}

export function hasReviewPayload(body: Record<string, unknown> | undefined) {
  if (!body) return false
  return Object.keys(body).some((key) => reviewFields.has(key))
}

export function requireAdmin(request: FastifyRequest, reply: FastifyReply): AuthUser | null {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  if (user.role !== 'admin') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以执行这个操作' })
    return null
  }
  return user
}

export function requireReviewer(request: FastifyRequest, reply: FastifyReply): AuthUser | null {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  if (user.role !== 'admin' && user.role !== 'director') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有导演或管理员可以审核镜头' })
    return null
  }
  return user
}

function isApproved(shot: Shot) {
  return shot.approved_version > 0 && shot.approved_version === shot.current_version
}

export async function ensureCanAcquireEditLock(
  request: FastifyRequest,
  reply: FastifyReply,
  projectId: string,
  shotId: string
): Promise<AuthUser | null> {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  const shot = await readShot(projectId, shotId)
  if (user.role === 'director') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '导演只在故事板审核，不占用编辑权限' })
    return null
  }
  if (isApproved(shot) && user.role !== 'admin') {
    reply.code(403).send({ error: 'SHOT_APPROVED_LOCKED', message: '这个镜头已经通过，制作人员不能继续修改' })
    return null
  }
  if (user.role === 'artist' && shot.assignee_id !== user.id) {
    reply.code(403).send({ error: 'NOT_ASSIGNEE', message: '只有当前负责人可以占用这个镜头' })
    return null
  }
  return user
}

export async function ensureShotEditLock(
  request: FastifyRequest,
  reply: FastifyReply,
  projectId: string,
  shotId: string
): Promise<AuthUser | null> {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }

  const shot = await readShot(projectId, shotId)
  const lock = getEditLock(projectId, shotId)
  // 管理员没有锁时允许维护；如果别人正在编辑，仍然要先强制释放，避免覆盖制作人员。
  if (!lock && user.role === 'admin') return user
  if (user.role === 'director') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '导演只在故事板审核，不直接编辑镜头' })
    return null
  }
  if (isApproved(shot) && user.role !== 'admin') {
    reply.code(403).send({ error: 'SHOT_APPROVED_LOCKED', message: '这个镜头已经通过，制作人员不能继续修改' })
    return null
  }
  if (user.role === 'artist' && shot.assignee_id !== user.id) {
    reply.code(403).send({ error: 'NOT_ASSIGNEE', message: '只有当前负责人可以编辑这个镜头' })
    return null
  }
  if (!lock) {
    reply.code(423).send({ error: 'SHOT_LOCK_REQUIRED', message: '请先进入精修页占用这个镜头' })
    return null
  }
  if (lock.user_id !== user.id) {
    reply.code(423).send({
      error: 'SHOT_LOCKED',
      message: `这个镜头正在由 ${lock.user_name} 编辑`,
      lock,
    })
    return null
  }
  return user
}

export async function validateShotPatch(
  request: FastifyRequest,
  reply: FastifyReply,
  projectId: string,
  shotId: string,
  patch: UpdateShotBody
): Promise<AuthUser | null> {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }

  // 分配负责人允许管理员处理；导演也可以调整未通过镜头的负责人。
  const patchRecord = patch as Record<string, unknown>

  if (hasManagementPayload(patchRecord)) {
    const changesAssignee = patch.assignee_id !== undefined || patch.assignee_name !== undefined
    const changesShotCode = patch.shot_code !== undefined
    if (changesShotCode && user.role !== 'admin') {
      reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以修改镜头号' })
      return null
    }
    if (changesAssignee) {
      const shot = await readShot(projectId, shotId)
      if (patch.assignee_id) {
        const assignee = findUserById(patch.assignee_id)
        if (!assignee || !assignee.active || assignee.role !== 'artist') {
          reply.code(400).send({ error: 'INVALID_ASSIGNEE', message: '新的负责人必须是启用中的制作人员账号' })
          return null
        }
        patch.assignee_name = assignee.name
      }
      if (user.role === 'admin') {
        forceReleaseShotEditLock(projectId, shotId)
        return user
      }
      if (user.role === 'director' && !isApproved(shot)) {
        forceReleaseShotEditLock(projectId, shotId)
        return user
      }
      reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员，或导演在未通过镜头中，可以重新分配任务' })
      return null
    }
  }

  // 导演审核类状态不能被制作人员绕过前端直接改。
  if (hasReviewPayload(patchRecord)) {
    if (patch.review_status === 'review') {
      const editor = await ensureShotEditLock(request, reply, projectId, shotId)
      if (!editor) return null
      if (patch.task_status && patch.task_status !== 'submitted') {
        reply.code(400).send({ error: 'INVALID_TASK_FLOW', message: '提交审核时任务状态只能变为已提交' })
        return null
      }
      return editor
    }

    const reviewer = requireReviewer(request, reply)
    if (!reviewer) return null
    if (patch.review_status === 'approved' && patch.task_status && patch.task_status !== 'done') {
      reply.code(400).send({ error: 'INVALID_TASK_FLOW', message: '导演通过后任务状态只能变为已完成' })
      return null
    }
    if (patch.review_status === 'changes_requested' && patch.task_status && patch.task_status !== 'doing') {
      reply.code(400).send({ error: 'INVALID_TASK_FLOW', message: '退回修改后任务状态只能回到制作中' })
      return null
    }
    return reviewer
  }

  if (patch.task_status !== undefined) {
    if (user.role === 'admin') return user
    const editor = await ensureShotEditLock(request, reply, projectId, shotId)
    if (!editor) return null
    if (patch.task_status !== 'doing') {
      reply.code(400).send({ error: 'INVALID_TASK_FLOW', message: '制作人员只能把任务推进到制作中，提交审核请使用提交导演审核' })
      return null
    }
    return editor
  }

  if (hasEditPayload(patchRecord)) {
    return ensureShotEditLock(request, reply, projectId, shotId)
  }

  return user
}
