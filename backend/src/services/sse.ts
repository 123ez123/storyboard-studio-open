import type { FastifyReply } from 'fastify'

interface SseClient {
  reply: FastifyReply
  projectId: string | null
}

const clients = new Set<SseClient>()

export function addSseClient(reply: FastifyReply, projectId: string | null) {
  const client: SseClient = { reply, projectId }
  clients.add(client)
  reply.raw.on('close', () => clients.delete(client))
}

export function broadcast(event: string, data: Record<string, unknown>) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const client of clients) {
    if (client.projectId && client.projectId !== data['project_id']) continue
    try {
      client.reply.raw.write(payload)
    } catch {
      clients.delete(client)
    }
  }
}
