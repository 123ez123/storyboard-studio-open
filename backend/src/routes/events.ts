import type { FastifyInstance } from 'fastify'
import { addSseClient } from '../services/sse.js'

export async function eventsRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { project?: string } }>('/events', async (request, reply) => {
    const projectId = request.query.project ?? null

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write(': connected\n\n')

    addSseClient(reply, projectId)

    // 保持连接，不调用 reply.send()
    await new Promise<void>((resolve) => {
      request.raw.on('close', resolve)
    })
  })
}
