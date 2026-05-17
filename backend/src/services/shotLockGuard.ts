import type { FastifyReply, FastifyRequest } from 'fastify'
import type { AuthUser } from './authDb.js'
import { currentAuthUser } from './authRequest.js'
import { getEditLock } from './collabDb.js'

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

export function hasEditPayload(body: Record<string, unknown> | undefined) {
  if (!body) return false
  return Object.keys(body).some((key) => editFields.has(key))
}

export function ensureShotEditLock(
  request: FastifyRequest,
  reply: FastifyReply,
  projectId: string,
  shotId: string
): AuthUser | null {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }

  const lock = getEditLock(projectId, shotId)
  // 管理员没有锁时允许维护；如果别人正在编辑，仍然要先强制释放，避免覆盖制作人员。
  if (!lock && user.role === 'admin') return user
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
