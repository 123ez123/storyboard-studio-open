import type { FastifyInstance } from 'fastify'
import { syncAssetsForProject } from '../services/assetImporter.js'

export async function assetsRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string } }>(
    '/projects/:id/assets/sync',
    async (request, reply) => {
      try {
        const result = await syncAssetsForProject(request.params.id)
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
