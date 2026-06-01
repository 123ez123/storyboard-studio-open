import type { FastifyInstance } from 'fastify'
import { readSystemSettings } from '../services/systemSettings.js'
import { enqueueTask, listTasks } from '../queue/queue.js'
import type { MaterialSource } from '../types/index.js'
import type { VideoAspectRatio, VideoGenerateMode, VideoModel, VideoResolution } from '../services/videoGenerator.js'
import { ensureShotEditLock } from '../services/shotLockGuard.js'
import { recordSystemLog } from '../services/systemLog.js'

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
      resolution?: VideoResolution
      seed?: number
    }
  }>(
    '/projects/:id/shots/:shotId/videos/generate',
    async (request, reply) => {
      const videoEnabled = readSystemSettings().runtime.video_enabled
      if (!videoEnabled) {
        recordSystemLog({
          request,
          level: 'warn',
          category: 'generation',
          action: 'enqueue_video',
          result: 'blocked',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '视频生成被阻止',
          cn_message: '视频生成功能当前未启用，需要管理员在系统设置中打开。',
        })
        return reply.code(503).send({ error: 'VIDEO_DISABLED', message: '视频生成功能未启用' })
      }

      try {
        const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
        if (!user) return reply
        const activeVideoTask = (await listTasks({
          projectId: request.params.id,
          shotId: request.params.shotId,
        })).find((task) => task.type === 'video.generate' && (task.status === 'pending' || task.status === 'running'))
        if (activeVideoTask) {
          return reply.code(409).send({
            error: 'VIDEO_TASK_ACTIVE',
            message: '这个镜头已有视频任务在排队或生成中，请先等待完成或取消后再生成。',
            taskId: activeVideoTask.id,
            status: activeVideoTask.status,
          })
        }
        const task = await enqueueTask({
          type: 'video.generate',
          projectId: request.params.id,
          shotId: request.params.shotId,
          payload: {
            projectId: request.params.id,
            shotId: request.params.shotId,
            body: request.body,
          },
          maxAttempts: 1,
        })

        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'generation',
          action: 'enqueue_video',
          result: 'running',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          task_id: task.id,
          message: '视频生成任务已提交',
          cn_message: '制作人员提交了视频生成任务，任务已进入队列。',
          detail: { model: request.body.model, mode: request.body.mode },
        })
        return reply.code(202).send({ taskId: task.id, status: task.status, video_enabled: videoEnabled })
      } catch (err) {
        const msg = err instanceof Error ? err.message : '视频生成失败'
        recordSystemLog({
          request,
          level: 'error',
          category: 'generation',
          action: 'enqueue_video',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '视频生成任务提交失败',
          raw_error: err,
        })
        return reply.code(500).send({ error: 'VIDEO_GENERATE_FAILED', message: msg })
      }
    }
  )
}
