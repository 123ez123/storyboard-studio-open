import type { FastifyInstance } from 'fastify'
import path from 'path'
import fs from 'fs/promises'
import * as fsService from '../services/fileSystem.js'
import type { AssetType, RefAsset, Character, CharacterVariant, Scene, Prop } from '../types/index.js'
import { requireAuthUser } from '../services/authRequest.js'
import { recordSystemLog } from '../services/systemLog.js'

function canManageReferences(user: { role: string }) {
  return user.role === 'admin' || user.role === 'asset_artist'
}

export function normalizeEntityName(value: string): string {
  return value.toLowerCase().replace(/[_\s\-]+/g, '')
}

export function matchAssetNameToEntity(assetName: string, entityName: string): boolean {
  const a = normalizeEntityName(assetName)
  const b = normalizeEntityName(entityName)
  if (!a || !b) return false
  if (a === b) return true
  if (a.startsWith(b) || b.startsWith(a)) return true
  if (a.includes(b) || b.includes(a)) return true
  // 按字母/数字边界分词后匹配（处理 "Hero_Front" ↔ "Hero" 这类情况）
  const aWords = a.split(/(?<=\D)(?=\d)|(?<=\d)(?=\D)/).filter(Boolean)
  const bWords = b.split(/(?<=\D)(?=\d)|(?<=\d)(?=\D)/).filter(Boolean)
  return aWords.some(aw => bWords.some(bw => aw === bw || aw.startsWith(bw) || bw.startsWith(aw)))
}

function parseUploadName(name: string): string {
  return path.parse(name).name.trim()
}

function resolveEntityIdByName(
  entities: { characters: Character[]; scenes: Scene[]; props: Prop[] },
  assetType: AssetType,
  rawName: string
): string | undefined {
  const targetName = parseUploadName(rawName)
  if (!targetName) return undefined

  const list = assetType === 'character'
    ? entities.characters
    : assetType === 'scene'
      ? entities.scenes
      : entities.props

  for (const entity of list) {
    if (matchAssetNameToEntity(targetName, entity.name)) {
      return entity.name
    }
  }
  return undefined
}

export function parseAssetPath(filePath: string, assetType: AssetType): {
  name: string
  entityId?: string
  variantCode?: string
  variantName?: string
} {
  const parsed = path.parse(filePath)
  const segments = parsed.dir.split(path.sep).filter(Boolean)
  const parentDir = segments.length > 0 ? segments[segments.length - 1] : ''
  const fileName = parsed.name

  if (assetType === 'character') {
    const variantMatch = fileName.match(/^(\d+)\s*[._\-]\s*(.+)$/)
    const variantCode = variantMatch ? variantMatch[1] : undefined
    const variantName = variantMatch ? variantMatch[2] : fileName
    const entityName = parentDir || fileName
    return {
      name: entityName,
      entityId: entityName,
      variantCode,
      variantName: variantName || fileName,
    }
  }

  const entityName = parentDir || fileName
  return { name: entityName, entityId: entityName }
}

export function updateCharacterEntity(
  entities: { characters?: Character[] },
  parsed: { entityId: string; variantCode?: string; variantName?: string },
  assetId: string
) {
  if (!entities.characters) entities.characters = []

  let char = entities.characters.find((c) => c.name === parsed.entityId)
  if (!char) {
    char = {
      id: `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.entityId,
      description: '',
      variants: [],
    }
    entities.characters.push(char)
  }

  const variantCode = parsed.variantCode || 'default'
  let variant = char.variants.find((v) => v.code === variantCode)
  if (!variant) {
    variant = {
      id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: variantCode,
      name: parsed.variantName || variantCode,
      description: '',
      asset_ids: [],
    }
    char.variants.push(variant)
  }

  if (!variant.asset_ids.includes(assetId)) {
    variant.asset_ids.push(assetId)
  }
  if (!char.default_variant_id) {
    char.default_variant_id = variant.id
  }
}

export function updateSceneEntity(
  entities: { scenes?: Scene[] },
  parsed: { entityId: string },
  assetId: string
) {
  if (!entities.scenes) entities.scenes = []
  let scene = entities.scenes.find((s) => s.name === parsed.entityId)
  if (!scene) {
    scene = {
      id: `scene_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.entityId,
      description: '',
      asset_ids: [],
    }
    entities.scenes.push(scene)
  }
  if (!scene.asset_ids.includes(assetId)) {
    scene.asset_ids.push(assetId)
  }
}

export function updatePropEntity(
  entities: { props?: Prop[] },
  parsed: { entityId: string },
  assetId: string
) {
  if (!entities.props) entities.props = []
  let prop = entities.props.find((p) => p.name === parsed.entityId)
  if (!prop) {
    prop = {
      id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.entityId,
      description: '',
      asset_ids: [],
    }
    entities.props.push(prop)
  }
  if (!prop.asset_ids.includes(assetId)) {
    prop.asset_ids.push(assetId)
  }
}

export function normalizeAssetType(type: string | undefined): AssetType {
  if (type === 'character' || type === 'scene' || type === 'prop') return type
  if (type === 'style') return 'scene'
  return 'prop'
}

// ============================================================
// 向后兼容：保留旧的 per-project 读取函数（AI 分析中的自动绑定仍然需要）
// ============================================================
export async function readRefs(_projectId: string): Promise<RefAsset[]> {
  return fsService.readGlobalRefs()
}

export async function writeRefs(_projectId: string, refs: RefAsset[]) {
  return fsService.writeGlobalRefs(refs)
}

// ============================================================
// 全局参考图 API 路由
// ============================================================
export async function referencesRoutes(fastify: FastifyInstance) {
  // 列出全局参考图（支持 ?type= 过滤）
  fastify.get<{ Querystring: { type?: string } }>(
    '/references',
    async (request, reply) => {
      if (!requireAuthUser(request, reply)) return reply
      const refs = await fsService.readGlobalRefs()
      const filterType = request.query.type
      if (filterType && ['character', 'scene', 'prop'].includes(filterType)) {
        return refs.filter((r) => r.type === filterType)
      }
      return refs
    }
  )

  // 上传参考图到全局池
  fastify.post('/references', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    if (!canManageReferences(user)) {
      return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以上传参考图' })
    }
    const parts = request.parts()
    let fileBuffer: Buffer | null = null
    let originalName = 'reference.png'
    let refType: AssetType = 'prop'
    let refName = ''

    for await (const part of parts) {
      if (part.type === 'file') {
        const chunks: Buffer[] = []
        for await (const chunk of part.file) chunks.push(chunk)
        fileBuffer = Buffer.concat(chunks)
        originalName = part.filename || 'reference.png'
      } else {
        if (part.fieldname === 'type') refType = normalizeAssetType(String(part.value))
        if (part.fieldname === 'name') refName = part.value as string
      }
    }

    if (!fileBuffer) {
      return reply.code(400).send({ error: 'NO_FILE', message: '未找到文件' })
    }

    const id = `ref_${Date.now()}`
    const ext = path.extname(originalName) || '.png'
    const filename = `${id}${ext}`

    const refsDir = fsService.globalRefsDir()
    await fs.mkdir(refsDir, { recursive: true })
    await fs.writeFile(path.join(refsDir, filename), fileBuffer)

    const entities = await fsService.readGlobalEntities()
    const normalizedName = parseUploadName(refName || originalName)
    const matchedEntityId = resolveEntityIdByName(entities, refType, normalizedName)
    const variantMatch = refType === 'character'
      ? normalizedName.match(/^(\d+)\s*[._\-]\s*(.+)$/)
      : null
    const meta: RefAsset = {
      id,
      filename,
      name: refName || originalName,
      type: refType,
      uploaded_at: new Date().toISOString(),
      entity_id: matchedEntityId,
      variant_code: variantMatch?.[1],
    }
    await fsService.updateGlobalRefs((refs) => {
      refs.push(meta)
    })

    if (matchedEntityId) {
      await fsService.updateGlobalEntities((entities) => {
        if (refType === 'character') {
          updateCharacterEntity(entities, {
            entityId: matchedEntityId,
            variantCode: variantMatch?.[1],
            variantName: variantMatch?.[2] || normalizedName,
          }, id)
        } else if (refType === 'scene') {
          updateSceneEntity(entities, { entityId: matchedEntityId }, id)
        } else {
          updatePropEntity(entities, { entityId: matchedEntityId }, id)
        }
      })
    }

    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'upload_reference',
      result: 'success',
      message: '上传参考图成功',
      cn_message: `${user.name} 上传了参考图 ${meta.name}。`,
      detail: { ref_id: meta.id, type: meta.type },
    })
    return reply.code(201).send(meta)
  })

  // 从路径导入参考图
  fastify.post<{ Body: { paths: string[]; type?: AssetType | string } }>(
    '/references/import',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (!canManageReferences(user)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以导入参考图' })
      }
      const { paths, type = 'prop' } = request.body
      if (!paths?.length) {
        return reply.code(400).send({ error: 'NO_PATHS', message: '未提供文件路径' })
      }

      const assetType = normalizeAssetType(type)
      const imported: RefAsset[] = []
      const entities = await fsService.readGlobalEntities()
      const refsDir = fsService.globalRefsDir()
      await fs.mkdir(refsDir, { recursive: true })
      const nextRefs: RefAsset[] = []
      const nextEntities = entities

      for (const filePath of paths) {
        try {
          const ext = path.extname(filePath) || '.png'
          const id = `ref_${Date.now()}${Math.floor(Math.random() * 900 + 100)}`
          const filename = `${id}${ext}`
          await fs.copyFile(filePath, path.join(refsDir, filename))

          const parsed = parseAssetPath(filePath, assetType)

          const meta: RefAsset = {
            id,
            filename,
            name: parsed.name || path.basename(filePath),
            type: assetType,
            uploaded_at: new Date().toISOString(),
            entity_id: parsed.entityId,
            variant_code: parsed.variantCode,
            source_path: filePath,
          }
          nextRefs.push(meta)
          imported.push(meta)

          const entityId = parsed.entityId
          if (entityId) {
            if (assetType === 'character') {
              updateCharacterEntity(nextEntities, { ...parsed, entityId }, id)
            } else if (assetType === 'scene') {
              updateSceneEntity(nextEntities, { entityId }, id)
            } else if (assetType === 'prop') {
              updatePropEntity(nextEntities, { entityId }, id)
            }
          }
        } catch {
          // ignore individual file failures
        }
      }

      await fsService.updateGlobalRefs((refs) => {
        refs.push(...nextRefs)
      })
      await fsService.writeGlobalEntities(nextEntities)
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'asset',
        action: 'import_references',
        result: 'success',
        message: '导入参考图成功',
        cn_message: `${user.name} 从本地路径导入了 ${imported.length} 张参考图。`,
        detail: { imported: imported.length, type: assetType },
      })
      return reply.code(201).send(imported)
    }
  )

  // 删除参考图
  fastify.delete<{ Params: { refId: string } }>(
    '/references/:refId',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (!canManageReferences(user)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员或美术可以删除参考图' })
      }
      const refs = await fsService.readGlobalRefs()
      const target = refs.find((r) => r.id === request.params.refId)
      if (!target) return reply.code(404).send({ error: 'NOT_FOUND', message: '参考图不存在' })

      try {
        await fs.unlink(path.join(fsService.globalRefsDir(), target.filename))
      } catch {}

      await fsService.updateGlobalRefs((refs) => {
        const idx = refs.findIndex((r) => r.id === request.params.refId)
        if (idx >= 0) refs.splice(idx, 1)
      })
      recordSystemLog({
        request,
        user,
        level: 'warn',
        category: 'asset',
        action: 'delete_reference',
        result: 'success',
        message: '删除参考图成功',
        cn_message: `${user.name} 删除了参考图 ${target.name}。`,
        detail: { ref_id: target.id, type: target.type },
      })
      return reply.code(204).send()
    }
  )

  // 向后兼容：项目级参考图端点重定向到全局
  fastify.get<{ Params: { id: string } }>(
    '/projects/:id/references',
    async (request, reply) => {
      if (!requireAuthUser(request, reply)) return reply
      return fsService.readGlobalRefs()
    }
  )
}
