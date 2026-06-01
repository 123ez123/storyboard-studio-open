import type { FastifyReply } from 'fastify'

interface SseClient {
  reply: FastifyReply
  projectId: string | null
}

const clients = new Set<SseClient>()

export interface TaskBroadcastPayload {
  task_id: string
  project_id: string
  shot_id?: string
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  type: 'image.generate' | 'image.inpaint' | 'video.generate' | 'art.image.generate' | 'nine-grid.generate' | 'seedance.extract' | 'seedance.preview.generate' | 'seedance.video.generate'
  progress: number
  attempts: number
  max_attempts: number
  error?: string
  result?: unknown
  cancel_requested: boolean
}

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

export function broadcastTask(event: string, task: TaskBroadcastPayload) {
  broadcast(event, task as unknown as Record<string, unknown>)
}
