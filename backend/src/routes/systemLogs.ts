import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { currentAuthUser } from '../services/authRequest.js'
import { listSystemLogs, type SystemLogCategory, type SystemLogLevel } from '../services/systemLog.js'

function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  if (user.role !== 'admin') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以查看运行日志' })
    return null
  }
  return user
}

export async function systemLogsRoutes(fastify: FastifyInstance) {
  fastify.get<{
    Querystring: {
      limit?: string
      level?: SystemLogLevel | 'all'
      category?: SystemLogCategory | 'all'
      q?: string
    }
  }>('/admin/logs', async (request, reply) => {
    if (!requireAdmin(request, reply)) return reply
    return {
      logs: listSystemLogs({
        limit: request.query.limit ? Number(request.query.limit) : undefined,
        level: request.query.level,
        category: request.query.category,
        q: request.query.q,
      }),
    }
  })
}
