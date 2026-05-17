import type { FastifyReply, FastifyRequest } from 'fastify'
import * as authDb from './authDb.js'

function bearerToken(request: FastifyRequest) {
  const header = request.headers.authorization
  if (!header?.startsWith('Bearer ')) return undefined
  return header.slice('Bearer '.length).trim()
}

export function currentAuthUser(request: FastifyRequest) {
  return authDb.getUserByToken(bearerToken(request)) ?? authDb.getDevUser()
}

export function requireAuthUser(request: FastifyRequest, reply: FastifyReply) {
  const user = currentAuthUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  return user
}
