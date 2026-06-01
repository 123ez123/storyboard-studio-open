import type { FastifyReply, FastifyRequest } from 'fastify'
import { findUserById, type AuthUser } from './authDb.js'
import { currentAuthUser } from './authRequest.js'
import { forceReleaseShotEditLock, getEditLock } from './collabDb.js'
import { readShot } from './fileSystem.js'
import type { Shot, UpdateShotBody } from '../types/index.js'
import { recordSystemLog } from './systemLog.js'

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

function recordPermissionBlock(
  request: FastifyRequest,
  user: AuthUser | null,
  projectId: string | undefined,
  shotId: string | undefined,
  message: string,
  detail?: Record<string, unknown>
) {
  recordSystemLog({
    request,
    user,
    level: 'warn',
    category: 'permission',
    action: 'blocked_operation',
    result: 'blocked',
    project_id: projectId,
    shot_id: shotId,
    message: '权限拦截',
    cn_message: message,
    detail,
  })
}

export async function ensureCanAcquireEditLock(
  request: FastifyRequest,
  reply: FastifyReply,
  projectId: string,
  shotId: string
): Promise<AuthUser | null> {
  const user = currentAuthUser(request)
  if (!user) {
    recordPermissionBlock(request, null, projectId, shotId, '未登录用户尝试占用镜头编辑权限。')
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  const shot = await readShot(projectId, shotId)
  if (user.role === 'director') {
    recordPermissionBlock(request, user, projectId, shotId, '导演尝试进入镜头编辑占用；导演应在故事板卡片里审核。')
    reply.code(403).send({ error: 'FORBIDDEN', message: '导演只在故事板审核，不占用编辑权限' })
    return null
  }
  if (user.role === 'asset_artist') {
    recordPermissionBlock(request, user, projectId, shotId, '美术尝试占用镜头编辑权限；美术只维护资产库，不直接编辑镜头。')
    reply.code(403).send({ error: 'FORBIDDEN', message: '美术只维护资产库，不直接编辑镜头' })
    return null
  }
  if (isApproved(shot) && user.role !== 'admin') {
    recordPermissionBlock(request, user, projectId, shotId, '制作人员尝试修改已通过镜头，系统已阻止。')
    reply.code(403).send({ error: 'SHOT_APPROVED_LOCKED', message: '这个镜头已经通过，制作人员不能继续修改' })
    return null
  }
  if (user.role === 'artist' && shot.assignee_id !== user.id) {
    recordPermissionBlock(request, user, projectId, shotId, '制作人员尝试占用不属于自己的镜头，系统已阻止。')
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
    recordPermissionBlock(request, null, projectId, shotId, '未登录用户尝试编辑镜头。')
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }

  const shot = await readShot(projectId, shotId)
  const lock = getEditLock(projectId, shotId)
  // 管理员没有锁时允许维护；如果别人正在编辑，仍然要先强制释放，避免覆盖制作人员。
  if (!lock && user.role === 'admin') return user
  if (user.role === 'director') {
    recordPermissionBlock(request, user, projectId, shotId, '导演尝试直接编辑镜头，系统已阻止。')
    reply.code(403).send({ error: 'FORBIDDEN', message: '导演只在故事板审核，不直接编辑镜头' })
    return null
  }
  if (user.role === 'asset_artist') {
    recordPermissionBlock(request, user, projectId, shotId, '美术尝试直接编辑镜头，系统已阻止。')
    reply.code(403).send({ error: 'FORBIDDEN', message: '美术只维护资产库，不直接编辑镜头' })
    return null
  }
  if (isApproved(shot) && user.role !== 'admin') {
    recordPermissionBlock(request, user, projectId, shotId, '制作人员尝试编辑已通过镜头，系统已阻止。')
    reply.code(403).send({ error: 'SHOT_APPROVED_LOCKED', message: '这个镜头已经通过，制作人员不能继续修改' })
    return null
  }
  if (user.role === 'artist' && shot.assignee_id !== user.id) {
    recordPermissionBlock(request, user, projectId, shotId, '制作人员尝试编辑不属于自己的镜头，系统已阻止。')
    reply.code(403).send({ error: 'NOT_ASSIGNEE', message: '只有当前负责人可以编辑这个镜头' })
    return null
  }
  if (!lock) {
    recordPermissionBlock(request, user, projectId, shotId, '用户没有先获得镜头编辑占用，就尝试保存或生成。')
    reply.code(423).send({ error: 'SHOT_LOCK_REQUIRED', message: '请先进入精修页占用这个镜头' })
    return null
  }
  if (lock.user_id !== user.id) {
    recordPermissionBlock(request, user, projectId, shotId, `镜头正在由 ${lock.user_name} 编辑，其他人不能覆盖保存。`, {
      lock_user_id: lock.user_id,
      lock_user_name: lock.user_name,
    })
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
    recordPermissionBlock(request, null, projectId, shotId, '未登录用户尝试修改镜头。')
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }

  // 分配负责人允许管理员处理；导演也可以调整未通过镜头的负责人。
  const patchRecord = patch as Record<string, unknown>

  if (hasManagementPayload(patchRecord)) {
    const changesAssignee = patch.assignee_id !== undefined || patch.assignee_name !== undefined
    const changesShotCode = patch.shot_code !== undefined
    if (changesShotCode && user.role !== 'admin') {
      recordPermissionBlock(request, user, projectId, shotId, '非管理员尝试修改镜头号，系统已阻止。')
      reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以修改镜头号' })
      return null
    }
    if (changesAssignee) {
      const shot = await readShot(projectId, shotId)
      if (patch.assignee_id) {
        const assignee = findUserById(patch.assignee_id)
        if (!assignee || !assignee.active || assignee.role !== 'artist') {
          recordPermissionBlock(request, user, projectId, shotId, '重新分配失败：新的负责人不是启用中的制作人员账号。', {
            assignee_id: patch.assignee_id,
          })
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
      recordPermissionBlock(request, user, projectId, shotId, '当前用户没有权限重新分配这个镜头。')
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
        recordPermissionBlock(request, editor, projectId, shotId, '提交审核时任务状态不合法，系统已阻止。', {
          task_status: patch.task_status,
        })
        reply.code(400).send({ error: 'INVALID_TASK_FLOW', message: '提交审核时任务状态只能变为已提交' })
        return null
      }
      return editor
    }

    const reviewer = requireReviewer(request, reply)
    if (!reviewer) return null
    if (patch.review_status === 'approved' && patch.task_status && patch.task_status !== 'done') {
      recordPermissionBlock(request, reviewer, projectId, shotId, '导演通过时任务状态不合法，系统已阻止。', {
        task_status: patch.task_status,
      })
      reply.code(400).send({ error: 'INVALID_TASK_FLOW', message: '导演通过后任务状态只能变为已完成' })
      return null
    }
    if (patch.review_status === 'changes_requested' && patch.task_status && patch.task_status !== 'doing') {
      recordPermissionBlock(request, reviewer, projectId, shotId, '退回修改时任务状态不合法，系统已阻止。', {
        task_status: patch.task_status,
      })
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
      recordPermissionBlock(request, editor, projectId, shotId, '制作人员尝试把任务状态改到不允许的阶段，系统已阻止。', {
        task_status: patch.task_status,
      })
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
