import type { FastifyInstance } from 'fastify'
import { ensureShotEditLock } from '../services/shotLockGuard.js'
import { requireAuthUser } from '../services/authRequest.js'
import { broadcast } from '../services/sse.js'
import { recordSystemLog } from '../services/systemLog.js'
import {
  blenderStatus,
  blenderOutputStatus,
  importLatestBlenderOutput,
  openBlenderOutputFolder,
  openBlenderForShot,
  prepareBlenderWorkspace,
  rebuildBlenderWorkspace,
} from '../services/blenderBridge.js'

export async function blenderRoutes(fastify: FastifyInstance) {
  fastify.get('/tools/blender/status', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    return blenderStatus()
  })

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/blender/prepare',
    async (request, reply) => {
      const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
      if (!user) return reply
      try {
        const workspace = await prepareBlenderWorkspace(request.params.id, request.params.shotId)
        return { ...workspace, message: '已创建 Blender 工作目录。' }
      } catch (err) {
        const message = err instanceof Error ? err.message : '创建 Blender 工作目录失败'
        return reply.code(500).send({ error: 'BLENDER_PREPARE_FAILED', message })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/blender/rebuild',
    async (request, reply) => {
      const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
      if (!user) return reply
      try {
        const workspace = await rebuildBlenderWorkspace(request.params.id, request.params.shotId)
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'system',
          action: 'rebuild_blender_workspace',
          result: 'success',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '重建 Blender 工程准备完成',
          cn_message: workspace.message,
          detail: { workspace_path: workspace.workspacePath, backup_path: workspace.backupPath },
        })
        return workspace
      } catch (err) {
        const message = err instanceof Error ? err.message : '重建 Blender 工程失败'
        return reply.code(500).send({ error: 'BLENDER_REBUILD_FAILED', message })
      }
    }
  )

  fastify.get<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/blender/output',
    async (request, reply) => {
      const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
      if (!user) return reply
      try {
        return blenderOutputStatus(request.params.id, request.params.shotId)
      } catch (err) {
        const message = err instanceof Error ? err.message : '读取 Blender 成果失败'
        return reply.code(500).send({ error: 'BLENDER_OUTPUT_STATUS_FAILED', message })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/blender/output/open-folder',
    async (request, reply) => {
      const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
      if (!user) return reply
      try {
        return openBlenderOutputFolder(request.params.id, request.params.shotId)
      } catch (err) {
        const message = err instanceof Error ? err.message : '打开 output 文件夹失败'
        return reply.code(500).send({ error: 'BLENDER_OPEN_OUTPUT_FAILED', message })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/blender/open',
    async (request, reply) => {
      const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
      if (!user) return reply
      try {
        const result = await openBlenderForShot(request.params.id, request.params.shotId)
        recordSystemLog({
          request,
          user,
          level: result.opened ? 'info' : 'warn',
          category: 'system',
          action: 'open_blender',
          result: result.opened ? 'success' : 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: result.opened ? '打开 Blender 成功' : '未找到 Blender 可执行文件',
          cn_message: result.message,
          detail: { workspace_path: result.workspacePath, executable: result.executable },
        })
        return result.opened ? result : reply.code(409).send({ error: 'BLENDER_NOT_CONFIGURED', ...result })
      } catch (err) {
        const message = err instanceof Error ? err.message : '打开 Blender 失败'
        recordSystemLog({
          request,
          user,
          level: 'error',
          category: 'system',
          action: 'open_blender',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '打开 Blender 失败',
          raw_error: err,
        })
        return reply.code(500).send({ error: 'BLENDER_OPEN_FAILED', message })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/blender/import',
    async (request, reply) => {
      const user = await ensureShotEditLock(request, reply, request.params.id, request.params.shotId)
      if (!user) return reply
      try {
        const result = await importLatestBlenderOutput(request.params.id, request.params.shotId)
        if (result.imported) {
          broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        }
        recordSystemLog({
          request,
          user,
          level: result.imported ? 'info' : 'warn',
          category: 'generation',
          action: 'import_blender_output',
          result: result.imported ? 'success' : 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: result.imported ? '导入 Blender 成果成功' : '未找到 Blender 成果',
          cn_message: result.message,
          detail: {
            version: result.version,
            file_name: result.fileName,
            media_type: result.mediaType,
            output_path: result.outputPath,
          },
        })
        if (!result.imported) return reply.code(404).send({ error: 'NO_BLENDER_OUTPUT', ...result })
        return result
      } catch (err) {
        const message = err instanceof Error ? err.message : '导入 Blender 成果失败'
        recordSystemLog({
          request,
          user,
          level: 'error',
          category: 'generation',
          action: 'import_blender_output',
          result: 'failed',
          project_id: request.params.id,
          shot_id: request.params.shotId,
          message: '导入 Blender 成果失败',
          raw_error: err,
        })
        return reply.code(500).send({ error: 'BLENDER_IMPORT_FAILED', message })
      }
    }
  )
}
