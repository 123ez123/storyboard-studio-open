import type { FastifyInstance } from 'fastify'
import * as fsService from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import type { AssetType } from '../types/index.js'

export async function entitiesRoutes(fastify: FastifyInstance) {
  // 获取全局实体
  fastify.get('/entities', async () => {
    return fsService.readGlobalEntities()
  })

  // 创建实体
  fastify.post<{ Body: { type: AssetType; name: string; description?: string } }>(
    '/entities',
    async (request, reply) => {
      const { type, name, description } = request.body
      if (!type || !name?.trim()) {
        return reply.code(400).send({ error: 'INVALID_INPUT', message: '缺少 type 或 name' })
      }
      if (!['character', 'scene', 'prop'].includes(type)) {
        return reply.code(400).send({ error: 'INVALID_TYPE', message: 'type 必须为 character / scene / prop' })
      }

      const entities = await fsService.readGlobalEntities()
      const id = `${type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

      if (type === 'character') {
        entities.characters.push({
          id,
          name: name.trim(),
          description: description ?? '',
          variants: [],
        })
      } else if (type === 'scene') {
        entities.scenes.push({
          id,
          name: name.trim(),
          description: description ?? '',
          asset_ids: [],
        })
      } else {
        entities.props.push({
          id,
          name: name.trim(),
          description: description ?? '',
          asset_ids: [],
        })
      }

      await fsService.writeGlobalEntities(entities)
      broadcast('entities:updated', {})
      return reply.code(201).send({ id, type, name: name.trim() })
    }
  )

  // 更新实体
  fastify.patch<{ Params: { entityType: string; entityId: string }; Body: Record<string, unknown> }>(
    '/entities/:entityType/:entityId',
    async (request, reply) => {
      const { entityType, entityId } = request.params
      if (!['character', 'scene', 'prop'].includes(entityType)) {
        return reply.code(400).send({ error: 'INVALID_TYPE' })
      }

      const entities = await fsService.readGlobalEntities()
      const list: any[] = entityType === 'character'
        ? entities.characters
        : entityType === 'scene'
          ? entities.scenes
          : entities.props

      const idx = list.findIndex((e: any) => e.id === entityId)
      if (idx < 0) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '实体不存在' })
      }

      const body = request.body
      const target = list[idx]
      if (typeof body.name === 'string') target.name = body.name
      if (typeof body.description === 'string') target.description = body.description
      if (body.variants !== undefined) target.variants = body.variants
      if (body.default_variant_id !== undefined) target.default_variant_id = body.default_variant_id
      if (body.asset_ids !== undefined) target.asset_ids = body.asset_ids

      list[idx] = target
      await fsService.writeGlobalEntities(entities)
      broadcast('entities:updated', {})
      return target
    }
  )

  // 删除实体
  fastify.delete<{ Params: { entityType: string; entityId: string } }>(
    '/entities/:entityType/:entityId',
    async (request, reply) => {
      const { entityType, entityId } = request.params
      if (!['character', 'scene', 'prop'].includes(entityType)) {
        return reply.code(400).send({ error: 'INVALID_TYPE' })
      }

      const entities = await fsService.readGlobalEntities()
      const list: any[] = entityType === 'character'
        ? entities.characters
        : entityType === 'scene'
          ? entities.scenes
          : entities.props

      const idx = list.findIndex((e: any) => e.id === entityId)
      if (idx < 0) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '实体不存在' })
      }

      list.splice(idx, 1)
      await fsService.writeGlobalEntities(entities)
      broadcast('entities:updated', {})
      return { ok: true }
    }
  )
}
