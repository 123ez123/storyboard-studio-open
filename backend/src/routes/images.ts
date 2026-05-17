import type { FastifyInstance } from 'fastify'
import * as fsService from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import type { GenerateImageBody } from '../types/index.js'
import { enqueueTask } from '../queue/queue.js'
import { ensureShotEditLock, requireReviewer } from '../services/shotLockGuard.js'

export async function imagesRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string; shotId: string }; Body: GenerateImageBody }>(
    '/projects/:id/shots/:shotId/generate',
    async (request, reply) => {
      try {
        const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
        if (!user) return reply
        const task = await enqueueTask({
          type: 'image.generate',
          projectId: request.params.id,
          shotId: request.params.shotId,
          payload: {
            projectId: request.params.id,
            shotId: request.params.shotId,
            body: request.body,
          },
        })

        return reply.code(202).send({ taskId: task.id, status: task.status })
      } catch (err) {
        const msg = err instanceof Error ? err.message : '生成失败'
        return reply.code(500).send({ error: 'GENERATE_FAILED', message: msg })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/upload',
    async (request, reply) => {
      try {
        const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
        if (!user) return reply
        const data = await request.file()
        if (!data) {
          return reply.code(400).send({ error: 'NO_FILE', message: '未找到上传文件' })
        }

        const chunks: Buffer[] = []
        for await (const chunk of data.file) {
          chunks.push(chunk)
        }
        const buffer = Buffer.concat(chunks)

        const version = await fsService.saveImageVersion(
          request.params.id,
          request.params.shotId,
          buffer,
          { model: 'uploaded', source: 'uploaded' }
        )

        const updatedShot = await fsService.readShot(request.params.id, request.params.shotId)
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '上传失败'
        return reply.code(500).send({ error: 'UPLOAD_FAILED', message: msg })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/inpaint',
    async (request, reply) => {
      try {
        const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
        if (!user) return reply
        const parts = request.parts()
        let imageBuffer: Buffer | null = null
        let maskBuffer: Buffer | null = null
        let prompt = ''

        for await (const part of parts) {
          if (part.type === 'file') {
            const chunks: Buffer[] = []
            for await (const chunk of part.file) {
              chunks.push(chunk)
            }
            if (part.fieldname === 'image') imageBuffer = Buffer.concat(chunks)
            if (part.fieldname === 'mask') maskBuffer = Buffer.concat(chunks)
          } else {
            if (part.fieldname === 'prompt') prompt = part.value as string
          }
        }

        if (!imageBuffer || !maskBuffer) {
          return reply.code(400).send({ error: 'MISSING_FILES', message: '需要同时上传 image 和 mask' })
        }

        const task = await enqueueTask({
          type: 'image.inpaint',
          projectId: request.params.id,
          shotId: request.params.shotId,
          payload: {
            projectId: request.params.id,
            shotId: request.params.shotId,
            prompt,
            imageBufferBase64: imageBuffer.toString('base64'),
            maskBufferBase64: maskBuffer.toString('base64'),
          },
        })

        return reply.code(202).send({ taskId: task.id, status: task.status })
      } catch (err) {
        const msg = err instanceof Error ? err.message : '局部重绘失败'
        return reply.code(500).send({ error: 'INPAINT_FAILED', message: msg })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/sketch',
    async (request, reply) => {
      try {
        const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
        if (!user) return reply
        const data = await request.file()
        if (!data) {
          return reply.code(400).send({ error: 'NO_FILE', message: '未找到草图文件' })
        }

        const chunks: Buffer[] = []
        for await (const chunk of data.file) {
          chunks.push(chunk)
        }
        const buffer = Buffer.concat(chunks)

        const version = await fsService.saveImageVersion(
          request.params.id,
          request.params.shotId,
          buffer,
          { model: 'sketch', source: 'sketch' }
        )

        const updatedShot = await fsService.readShot(request.params.id, request.params.shotId)
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '草图保存失败'
        return reply.code(500).send({ error: 'SKETCH_FAILED', message: msg })
      }
    }
  )

  fastify.patch<{ Params: { id: string; shotId: string; version: string } }>(
    '/projects/:id/shots/:shotId/approve/:version',
    async (request, reply) => {
      try {
        const reviewer = requireReviewer(request, reply)
        if (!reviewer) return reply
        const version = parseInt(request.params.version, 10)
        const shot = await fsService.updateShot(request.params.id, request.params.shotId, {
          approved_version: version,
          current_version: version,
          review_status: 'approved',
          task_status: 'done',
        })
        broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        return shot
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )
}
