import type { FastifyInstance } from 'fastify'
import { execFile } from 'child_process'
import path from 'path'
import * as fsService from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import type { GenerateImageBody } from '../types/index.js'
import { enqueueTask } from '../queue/queue.js'
import { ensureShotEditLock, requireReviewer } from '../services/shotLockGuard.js'
import { recordSystemLog } from '../services/systemLog.js'
import { createBackup } from '../services/backupService.js'

function openFileInFolder(filePath: string) {
  return new Promise<void>((resolve, reject) => {
    if (process.platform === 'darwin') {
      execFile('open', ['-R', filePath], (error) => error ? reject(error) : resolve())
      return
    }
    if (process.platform === 'win32') {
      execFile('explorer.exe', [`/select,${filePath}`], (error) => error ? reject(error) : resolve())
      return
    }
    execFile('xdg-open', [path.dirname(filePath)], (error) => error ? reject(error) : resolve())
  })
}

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

        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'generation',
          action: 'enqueue_image',
          result: 'running',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          task_id: task.id,
          message: '图片生成任务已提交',
          cn_message: '制作人员提交了图片生成任务，任务已进入队列。',
        })
        return reply.code(202).send({ taskId: task.id, status: task.status })
      } catch (err) {
        const msg = err instanceof Error ? err.message : '生成失败'
        recordSystemLog({
          request,
          level: 'error',
          category: 'generation',
          action: 'enqueue_image',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '图片生成任务提交失败',
          raw_error: err,
        })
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
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'generation',
          action: 'upload_image',
          result: 'success',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '上传图片版本成功',
          cn_message: `上传了镜头图片版本 v${version}。`,
        })
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '上传失败'
        recordSystemLog({
          request,
          level: 'error',
          category: 'generation',
          action: 'upload_image',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '上传图片版本失败',
          raw_error: err,
        })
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

        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'generation',
          action: 'enqueue_inpaint',
          result: 'running',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          task_id: task.id,
          message: '局部重绘任务已提交',
          cn_message: '制作人员提交了局部重绘任务，任务已进入队列。',
        })
        return reply.code(202).send({ taskId: task.id, status: task.status })
      } catch (err) {
        const msg = err instanceof Error ? err.message : '局部重绘失败'
        recordSystemLog({
          request,
          level: 'error',
          category: 'generation',
          action: 'enqueue_inpaint',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '局部重绘任务提交失败',
          raw_error: err,
        })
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
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'generation',
          action: 'save_sketch',
          result: 'success',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '保存草图版本成功',
          cn_message: `保存了草图版本 v${version}。`,
        })
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '草图保存失败'
        recordSystemLog({
          request,
          level: 'error',
          category: 'generation',
          action: 'save_sketch',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '保存草图版本失败',
          raw_error: err,
        })
        return reply.code(500).send({ error: 'SKETCH_FAILED', message: msg })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string; version: string } }>(
    '/projects/:id/shots/:shotId/open-version-folder/:version',
    async (request, reply) => {
      try {
        const version = parseInt(request.params.version, 10)
        if (!Number.isFinite(version) || version <= 0) {
          return reply.code(400).send({ error: 'INVALID_VERSION', message: '版本号不正确' })
        }
        const filePath = await fsService.resolveShotVersionFilePath(request.params.id, request.params.shotId, version)
        await openFileInFolder(filePath)
        return { ok: true }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '打开文件夹失败'
        return reply.code(500).send({ error: 'OPEN_FOLDER_FAILED', message: msg })
      }
    }
  )

  fastify.delete<{ Params: { id: string; shotId: string; version: string } }>(
    '/projects/:id/shots/:shotId/versions/:version',
    async (request, reply) => {
      try {
        const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
        if (!user) return reply
        const version = parseInt(request.params.version, 10)
        if (!Number.isFinite(version) || version <= 0) {
          return reply.code(400).send({ error: 'INVALID_VERSION', message: '版本号不正确' })
        }
        await createBackup({
          reason: 'shot_version_delete',
          projectId: request.params.id,
          user,
          note: `删除镜头版本 v${version} 前自动创建恢复点`,
        })
        const shot = await fsService.deleteShotVersion(request.params.id, request.params.shotId, version)
        broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        recordSystemLog({
          request,
          user,
          level: 'warn',
          category: 'shot',
          action: 'delete_shot_version',
          result: 'success',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '删除镜头版本成功',
          cn_message: `${user.name} 删除了镜头版本 v${version}。`,
          detail: {
            deleted_version: version,
            next_current_version: shot.current_version,
          },
        })
        return { shot }
      } catch (err) {
        const message = err instanceof Error && err.message === 'VERSION_NOT_FOUND'
          ? '版本不存在'
          : err instanceof Error ? err.message : '删除版本失败'
        recordSystemLog({
          request,
          level: 'error',
          category: 'shot',
          action: 'delete_shot_version',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '删除镜头版本失败',
          raw_error: err,
        })
        return reply.code(message === '版本不存在' ? 404 : 500).send({ error: 'DELETE_VERSION_FAILED', message })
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
        await createBackup({
          reason: 'shot_review',
          projectId: request.params.id,
          user: reviewer,
          note: '导演审核通过前自动创建恢复点',
        })
        const shot = await fsService.updateShot(request.params.id, request.params.shotId, {
          approved_version: version,
          current_version: version,
          review_status: 'approved',
          task_status: 'done',
        })
        broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        recordSystemLog({
          request,
          user: reviewer,
          level: 'info',
          category: 'review',
          action: 'approve_shot',
          result: 'success',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '导演审核通过',
          cn_message: `导演确认通过镜头版本 v${version}。`,
        })
        return shot
      } catch (err) {
        recordSystemLog({
          request,
          level: 'error',
          category: 'review',
          action: 'approve_shot',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '导演审核失败',
          raw_error: err,
        })
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )
}
