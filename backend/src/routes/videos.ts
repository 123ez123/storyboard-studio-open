import type { FastifyInstance } from 'fastify'
import { config } from '../config.js'
import { enqueueTask } from '../queue/queue.js'
import type { MaterialSource } from '../types/index.js'
import type { VideoAspectRatio, VideoGenerateMode, VideoModel } from '../services/videoGenerator.js'
import { ensureShotEditLock } from '../services/shotLockGuard.js'

export async function videosRoutes(fastify: FastifyInstance) {
  fastify.post<{
    Params: { id: string; shotId: string }
    Body: {
      model: VideoModel
      mode: VideoGenerateMode
      prompt?: string
      start_version?: number
      end_version?: number
      start_material?: MaterialSource
      end_material?: MaterialSource
      materials?: MaterialSource[]
      duration?: number
      aspect_ratio?: VideoAspectRatio
      seed?: number
    }
  }>(
    '/projects/:id/shots/:shotId/videos/generate',
    async (request, reply) => {
      if (!config.video.enabled) {
        return reply.code(503).send({ error: 'VIDEO_DISABLED', message: '视频生成功能未启用' })
      }

      try {
        const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
        if (!user) return reply
        const task = await enqueueTask({
          type: 'video.generate',
          projectId: request.params.id,
          shotId: request.params.shotId,
          payload: {
            projectId: request.params.id,
            shotId: request.params.shotId,
            body: request.body,
          },
        })

        return reply.code(202).send({ taskId: task.id, status: task.status, video_enabled: config.video.enabled })
      } catch (err) {
        const msg = err instanceof Error ? err.message : '视频生成失败'
        return reply.code(500).send({ error: 'VIDEO_GENERATE_FAILED', message: msg })
      }
    }
  )
}
