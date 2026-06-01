import type { FastifyInstance } from 'fastify'
import { syncGlobalAssets } from '../services/assetImporter.js'
import { requireAuthUser } from '../services/authRequest.js'
import { recordSystemLog } from '../services/systemLog.js'

export async function assetsRoutes(fastify: FastifyInstance) {
  fastify.post(
    '/assets/sync',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (user.role !== 'admin' && user.role !== 'asset_artist') {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以同步资产' })
      }
      try {
        const result = await syncGlobalAssets()
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'asset',
          action: 'sync_assets',
          result: 'success',
          message: '同步资产成功',
          cn_message: `${user.name} 同步了全局素材目录。`,
          detail: { ...result },
        })
        return reply.code(200).send({
          success: true,
          imported: result.imported,
          matchedEntities: result.matchedEntities,
          unmatchedFiles: result.unmatchedFiles,
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : '资产同步失败'
        return reply.code(500).send({ error: 'SYNC_FAILED', message })
      }
    }
  )

  // 向后兼容旧端点
  fastify.post<{ Params: { id: string } }>(
    '/projects/:id/assets/sync',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (user.role !== 'admin' && user.role !== 'asset_artist') {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以同步资产' })
      }
      try {
        const result = await syncGlobalAssets()
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'asset',
          action: 'sync_project_assets',
          result: 'success',
          project_id: request.params.id,
          message: '同步项目资产成功',
          cn_message: `${user.name} 同步了项目可用素材。`,
          detail: { ...result },
        })
        return reply.code(200).send({
          success: true,
          imported: result.imported,
          matchedEntities: result.matchedEntities,
          unmatchedFiles: result.unmatchedFiles,
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : '资产同步失败'
        return reply.code(500).send({ error: 'SYNC_FAILED', message })
      }
    }
  )
}
