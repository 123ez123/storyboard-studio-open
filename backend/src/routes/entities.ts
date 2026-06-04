import type { FastifyInstance } from 'fastify'
import * as fsService from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import type { AssetType } from '../types/index.js'
import { requireAuthUser } from '../services/authRequest.js'
import { recordSystemLog } from '../services/systemLog.js'

function canManageEntities(user: { role: string }) {
  return user.role === 'admin' || user.role === 'asset_artist'
}

export async function entitiesRoutes(fastify: FastifyInstance) {
  // 获取全局实体
  fastify.get('/entities', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
    return fsService.readGlobalEntities()
  })

  // 创建实体
  fastify.post<{ Body: { type: AssetType; name: string; description?: string } }>(
    '/entities',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (!canManageEntities(user)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以维护角色、场景和道具' })
      }
      const { type, name, description } = request.body
      if (!type || !name?.trim()) {
        return reply.code(400).send({ error: 'INVALID_INPUT', message: '缺少 type 或 name' })
      }
      if (!['character', 'scene', 'prop'].includes(type)) {
        return reply.code(400).send({ error: 'INVALID_TYPE', message: 'type 必须为 character / scene / prop' })
      }

      const result = await fsService.updateGlobalEntities((entities) => {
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

        return { id, type, name: name.trim() }
      })
      broadcast('entities:updated', {})
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'asset',
        action: 'create_legacy_entity',
        result: 'success',
        message: '创建旧版资产实体成功',
        cn_message: `${user.name} 创建了${type}：${name.trim()}。`,
        detail: result,
      })
      return reply.code(201).send(result)
    }
  )

  // 更新实体
  fastify.patch<{ Params: { entityType: string; entityId: string }; Body: Record<string, unknown> }>(
    '/entities/:entityType/:entityId',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (!canManageEntities(user)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以维护角色、场景和道具' })
      }
      const { entityType, entityId } = request.params
      if (!['character', 'scene', 'prop'].includes(entityType)) {
        return reply.code(400).send({ error: 'INVALID_TYPE' })
      }

      const target = await fsService.updateGlobalEntities((entities) => {
        const list: any[] = entityType === 'character'
          ? entities.characters
          : entityType === 'scene'
            ? entities.scenes
            : entities.props

        const idx = list.findIndex((e: any) => e.id === entityId)
        if (idx < 0) return null

        const body = request.body
        const target = list[idx]
        if (typeof body.name === 'string') target.name = body.name
        if (typeof body.description === 'string') target.description = body.description
        if (body.variants !== undefined) target.variants = body.variants
        if (body.default_variant_id !== undefined) target.default_variant_id = body.default_variant_id
        if (body.asset_ids !== undefined) target.asset_ids = body.asset_ids

        list[idx] = target
        return target
      })
      if (!target) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '实体不存在' })
      }
      broadcast('entities:updated', {})
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'asset',
        action: 'update_legacy_entity',
        result: 'success',
        message: '更新旧版资产实体成功',
        cn_message: `${user.name} 更新了${entityType}：${entityId}。`,
        detail: { entityType, entityId, fields: Object.keys(request.body ?? {}) },
      })
      return target
    }
  )

  // 删除实体
  fastify.delete<{ Params: { entityType: string; entityId: string } }>(
    '/entities/:entityType/:entityId',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (!canManageEntities(user)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以维护角色、场景和道具' })
      }
      const { entityType, entityId } = request.params
      if (!['character', 'scene', 'prop'].includes(entityType)) {
        return reply.code(400).send({ error: 'INVALID_TYPE' })
      }

      const deleted = await fsService.updateGlobalEntities((entities) => {
        const list: any[] = entityType === 'character'
          ? entities.characters
          : entityType === 'scene'
            ? entities.scenes
            : entities.props

        const idx = list.findIndex((e: any) => e.id === entityId)
        if (idx < 0) return null
        const [deleted] = list.splice(idx, 1)
        return deleted
      })

      if (!deleted) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '实体不存在' })
      }
      broadcast('entities:updated', {})
      recordSystemLog({
        request,
        user,
        level: 'warn',
        category: 'asset',
        action: 'delete_legacy_entity',
        result: 'success',
        message: '删除旧版资产实体成功',
        cn_message: `${user.name} 删除了${entityType}：${deleted.name ?? entityId}。`,
        detail: { entityType, entityId },
      })
      return { ok: true }
    }
  )
}
