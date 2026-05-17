import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { config } from '../config.js'
import * as authDb from '../services/authDb.js'
import type { AuthUser, UserRole } from '../services/authDb.js'

type AuthRequest = FastifyRequest & { currentUser?: AuthUser }

function bearerToken(request: FastifyRequest) {
  const header = request.headers.authorization
  if (!header?.startsWith('Bearer ')) return undefined
  return header.slice('Bearer '.length).trim()
}

function currentUser(request: FastifyRequest) {
  return authDb.getUserByToken(bearerToken(request)) ?? authDb.getDevUser()
}

function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  const user = currentUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  if (user.role !== 'admin') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以管理用户' })
    return null
  }
  return user
}

function requireAdminOrDirector(request: FastifyRequest, reply: FastifyReply) {
  const user = currentUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  if (user.role !== 'admin' && user.role !== 'director') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或导演可以查看用户列表' })
    return null
  }
  return user
}

function normalizeRole(value: unknown): UserRole | null {
  return value === 'admin' || value === 'director' || value === 'artist' ? value : null
}

export async function authRoutes(fastify: FastifyInstance) {
  fastify.get('/auth/me', async (request) => {
    const user = currentUser(request)
    return {
      user,
      dev_bypass: config.auth.devBypass,
    }
  })

  fastify.post<{ Body: { username?: string; password?: string } }>('/auth/login', async (request, reply) => {
    const username = request.body?.username?.trim()
    const password = request.body?.password ?? ''
    if (!username || !password) {
      return reply.code(400).send({ error: 'MISSING_LOGIN', message: '请输入账号和密码' })
    }

    const result = authDb.login(username, password)
    if (!result) {
      return reply.code(401).send({ error: 'LOGIN_FAILED', message: '账号或密码错误' })
    }
    return result
  })

  fastify.post('/auth/logout', async (request) => {
    authDb.logout(bearerToken(request))
    return { ok: true }
  })

  fastify.get('/users', async (request, reply) => {
    if (!requireAdminOrDirector(request, reply)) return reply
    return { users: authDb.listUsers() }
  })

  fastify.post<{
    Body: { name?: string; username?: string; password?: string; role?: string; active?: boolean }
  }>('/users', async (request, reply) => {
    if (!requireAdmin(request, reply)) return reply
    const name = request.body?.name?.trim()
    const username = request.body?.username?.trim()
    const password = request.body?.password ?? ''
    const role = normalizeRole(request.body?.role)

    if (!name || !username || !password || !role) {
      return reply.code(400).send({ error: 'INVALID_USER', message: '姓名、账号、密码和角色都必须填写' })
    }

    try {
      const user = authDb.createUser({ name, username, password, role, active: request.body.active })
      return { user }
    } catch (err) {
      const message = err instanceof Error && err.message.includes('UNIQUE')
        ? '账号已存在'
        : err instanceof Error ? err.message : '创建用户失败'
      return reply.code(400).send({ error: 'CREATE_USER_FAILED', message })
    }
  })

  fastify.patch<{
    Params: { id: string }
    Body: { name?: string; username?: string; password?: string; role?: string; active?: boolean }
  }>('/users/:id', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    const role = request.body.role === undefined ? undefined : normalizeRole(request.body.role) ?? undefined
    if (request.body.role !== undefined && !role) {
      return reply.code(400).send({ error: 'INVALID_ROLE', message: '角色不正确' })
    }
    if (admin.id === request.params.id && request.body.active === false) {
      return reply.code(400).send({ error: 'CANNOT_DISABLE_SELF', message: '不能停用当前登录的管理员账号' })
    }

    try {
      const user = authDb.updateUser(request.params.id, {
        name: request.body.name,
        username: request.body.username,
        password: request.body.password || undefined,
        role,
        active: request.body.active,
      })
      if (!user) return reply.code(404).send({ error: 'USER_NOT_FOUND', message: '用户不存在' })
      return { user }
    } catch (err) {
      const message = err instanceof Error && err.message.includes('UNIQUE')
        ? '账号已存在'
        : err instanceof Error ? err.message : '更新用户失败'
      return reply.code(400).send({ error: 'UPDATE_USER_FAILED', message })
    }
  })
}

export function getCurrentUser(request: FastifyRequest) {
  return currentUser(request)
}
