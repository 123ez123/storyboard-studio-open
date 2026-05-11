import type { FastifyInstance } from 'fastify'
import { syncGlobalAssets } from '../services/assetImporter.js'

export async function assetsRoutes(fastify: FastifyInstance) {
  fastify.post(
    '/assets/sync',
    async (request, reply) => {
      try {
        const result = await syncGlobalAssets()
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
      try {
        const result = await syncGlobalAssets()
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
