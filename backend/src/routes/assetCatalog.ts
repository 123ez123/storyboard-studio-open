import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import { config } from '../config.js'
import * as fsService from '../services/fileSystem.js'
import { requireAuthUser } from '../services/authRequest.js'
import type { AuthUser } from '../services/authDb.js'
import { recordSystemLog } from '../services/systemLog.js'
import {
  createAssetAlias,
  createAssetEntity,
  createAssetFileRecord,
  createAssetVariant,
  deleteAssetEntity,
  getAssetFile,
  getAssetEntity,
  listAssetEntities,
  replaceAssetFileContent,
  updateAssetFileThumbnail,
  updateAssetEntity,
  type AssetEntityDetail,
  type AssetFile,
  type AssetCatalogType,
  type AssetFileType,
  type AssetVariantType,
} from '../services/assetCatalogDb.js'
import type { RefAsset } from '../types/index.js'

function canManageAssetCatalog(user: AuthUser) {
  // 中文说明：新增美术资产走“美术资产”页直接确认入库；这里保留给管理员维护历史数据。
  return user.role === 'admin'
}

function requireAssetManager(request: FastifyRequest, reply: FastifyReply) {
  const user = requireAuthUser(request, reply)
  if (!user) return null
  if (!canManageAssetCatalog(user)) {
    reply.code(403).send({ error: 'FORBIDDEN', message: '新增资产请在美术资产页生成后确认入库；只有管理员可以直接维护资产库数据' })
    return null
  }
  return user
}

function normalizeAssetType(value: unknown): AssetCatalogType | null {
  return value === 'character' || value === 'scene' || value === 'prop' || value === 'costume' ||
    value === 'effect' || value === 'reference' || value === 'video' || value === 'audio'
    ? value
    : null
}

function normalizeVariantType(value: unknown): AssetVariantType {
  return value === 'costume' || value === 'state' || value === 'time' || value === 'damage' ||
    value === 'transformation' || value === 'weather' || value === 'style' || value === 'default'
    ? value
    : 'default'
}

function normalizeFileType(value: unknown): AssetFileType {
  return value === 'image' || value === 'video' || value === 'audio' || value === 'model' || value === 'texture' ||
    value === 'reference' || value === 'other'
    ? value
    : 'other'
}

function safeFileName(name: string) {
  const parsed = path.parse(name || 'asset.bin')
  const base = parsed.name.replace(/[^\w.-]+/g, '_').slice(0, 60) || 'asset'
  const ext = (parsed.ext || '').replace(/[^\w.]+/g, '').slice(0, 12)
  return `${base}${ext}`
}

function managedAssetDir() {
  return path.join(config.assetsDir.replace(/\//g, path.sep), '_managed')
}

export function managedAssetPublicRoot() {
  return managedAssetDir()
}

function assetTypeFromLegacy(type: RefAsset['type']): AssetCatalogType {
  if (type === 'character' || type === 'scene' || type === 'prop') return type
  return 'reference'
}

function cleanDisplayName(value: string | undefined, fallback: string) {
  const parsed = path.parse(value || fallback)
  return (parsed.name || value || fallback).trim()
}

function findEntityByName(type: AssetCatalogType, displayName: string) {
  const normalized = displayName.trim().toLowerCase()
  return listAssetEntities({ type }).find((item) => item.display_name.trim().toLowerCase() === normalized) ?? null
}

function findMigratedLegacyRef(refId: string) {
  return listAssetEntities({ includeArchived: true })
    .flatMap((entity) => entity.files)
    .find((file) => file.note.includes(`legacy_ref:${refId}`))
}

function inferFileType(filename: string): AssetFileType {
  const ext = path.extname(filename).toLowerCase()
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) return 'image'
  if (['.mp4', '.mov', '.webm'].includes(ext)) return 'video'
  if (['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'].includes(ext)) return 'audio'
  return 'reference'
}

function managedPublicUrl(entityType: AssetCatalogType, entityId: string, fileName: string) {
  return `/managed-assets/${entityType}/${entityId}/${fileName}`
}

function managedThumbnailPublicUrl(entityType: AssetCatalogType, entityId: string, fileName: string) {
  return `/managed-assets/_thumbs/${entityType}/${entityId}/${fileName}`
}

function canCreateThumbnail(fileType: AssetFileType) {
  return fileType === 'image' || fileType === 'reference'
}

async function createManagedThumbnail(input: {
  buffer: Buffer
  entityType: AssetCatalogType
  entityId: string
  fileId: string
}) {
  const fileName = `${input.fileId}.webp`
  const targetDir = path.join(managedAssetDir(), '_thumbs', input.entityType, input.entityId)
  await fs.mkdir(targetDir, { recursive: true })
  const targetPath = path.join(targetDir, fileName)
  await sharp(input.buffer)
    .rotate()
    .resize({ width: 360, height: 360, fit: 'cover', withoutEnlargement: true })
    .webp({ quality: 76 })
    .toFile(targetPath)
  return managedThumbnailPublicUrl(input.entityType, input.entityId, fileName)
}

async function ensureAssetFileThumbnail(entity: AssetEntityDetail, file: AssetFile) {
  if (!file.public_url || !canCreateThumbnail(file.file_type)) return file
  if (file.thumbnail_url) return file
  try {
    const buffer = await fs.readFile(file.file_path)
    const thumbnailUrl = await createManagedThumbnail({
      buffer,
      entityType: entity.type,
      entityId: entity.id,
      fileId: file.id,
    })
    updateAssetFileThumbnail(file.id, thumbnailUrl)
    return { ...file, thumbnail_url: thumbnailUrl }
  } catch {
    return file
  }
}

async function withAssetThumbnails(entity: AssetEntityDetail) {
  const files = await Promise.all(entity.files.map((file) => ensureAssetFileThumbnail(entity, file)))
  return { ...entity, files }
}

async function removeManagedFileIfSafe(filePath: string | undefined, nextFilePath: string) {
  if (!filePath) return
  const root = path.resolve(managedAssetDir())
  const target = path.resolve(filePath)
  if (target === path.resolve(nextFilePath)) return
  if (!target.startsWith(root + path.sep)) return
  try {
    await fs.unlink(target)
  } catch {
    // 中文说明：旧文件清理失败不影响替换结果；数据库已经指向新文件。
  }
}

async function copyLegacyRefToManaged(ref: RefAsset, entityId: string, entityType: AssetCatalogType) {
  const sourcePath = path.join(fsService.globalRefsDir(), ref.filename)
  const fileId = `legacy_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const targetFileName = `${fileId}_${safeFileName(ref.filename)}`
  const targetDir = path.join(managedAssetDir(), entityType, entityId)
  await fs.mkdir(targetDir, { recursive: true })
  const targetPath = path.join(targetDir, targetFileName)
  await fs.copyFile(sourcePath, targetPath)
  return {
    filePath: targetPath,
    publicUrl: `/managed-assets/${entityType}/${entityId}/${targetFileName}`,
  }
}

export async function assetCatalogRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { type?: string; q?: string; summary?: string; limit?: string; offset?: string } }>('/asset-catalog/entities', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    const type = request.query.type ? normalizeAssetType(request.query.type) : undefined
    if (request.query.type && !type) {
      return reply.code(400).send({ error: 'INVALID_ASSET_TYPE', message: '资产类型不正确' })
    }
    const summary = request.query.summary === '1' || request.query.summary === 'true'
    const entities = listAssetEntities({
      type: type ?? undefined,
      q: request.query.q,
      includeFiles: !summary,
      limit: request.query.limit ? Number(request.query.limit) : undefined,
      offset: request.query.offset ? Number(request.query.offset) : undefined,
    })
    return { entities: summary ? entities : await Promise.all(entities.map(withAssetThumbnails)) }
  })

  fastify.get<{ Params: { id: string } }>('/asset-catalog/entities/:id', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    const entity = getAssetEntity(request.params.id)
    if (!entity) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
    return { entity: await withAssetThumbnails(entity) }
  })

  fastify.post<{
    Body: { type?: string; display_name?: string; description?: string }
  }>('/asset-catalog/entities', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply
    const type = normalizeAssetType(request.body?.type)
    const displayName = request.body?.display_name?.trim()
    if (!type || !displayName) {
      return reply.code(400).send({ error: 'INVALID_ASSET_ENTITY', message: '资产类型和名称必须填写' })
    }
    try {
      const entity = createAssetEntity({
        type,
        display_name: displayName,
        description: request.body.description,
        created_by: user.id,
      })
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'asset',
        action: 'create_asset_entity',
        result: 'success',
        message: '创建资产实体成功',
        cn_message: `${user.name} 创建了资产实体 ${entity.display_name}。`,
        detail: { entity_id: entity.id, type: entity.type },
      })
      return reply.code(201).send({ entity })
    } catch (err) {
      recordSystemLog({
        request,
        user,
        level: 'error',
        category: 'asset',
        action: 'create_asset_entity',
        result: 'failed',
        message: '创建资产实体失败',
        raw_error: err,
      })
      return reply.code(400).send({ error: 'CREATE_ASSET_ENTITY_FAILED', message: err instanceof Error ? err.message : '创建资产失败' })
    }
  })

  fastify.patch<{
    Params: { id: string }
    Body: { type?: string; display_name?: string; description?: string; archived?: boolean }
  }>('/asset-catalog/entities/:id', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply
    const type = request.body.type === undefined ? undefined : normalizeAssetType(request.body.type)
    if (request.body.type !== undefined && !type) {
      return reply.code(400).send({ error: 'INVALID_ASSET_TYPE', message: '资产类型不正确' })
    }
    const entity = updateAssetEntity(request.params.id, {
      type: type ?? undefined,
      display_name: request.body.display_name,
      description: request.body.description,
      archived: request.body.archived,
    })
    if (!entity) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'update_asset_entity',
      result: 'success',
      message: '更新资产实体成功',
      cn_message: `${user.name} 更新了资产实体 ${entity.display_name}。`,
      detail: { entity_id: entity.id, type: entity.type },
    })
    return { entity }
  })

  fastify.delete<{
    Params: { id: string }
  }>('/asset-catalog/entities/:id', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply
    const deleted = deleteAssetEntity(request.params.id)
    if (!deleted) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'delete_asset_entity',
      result: 'success',
      message: '删除资产实体成功',
      cn_message: `${user.name} 删除了资产实体 ${deleted.display_name}。`,
      detail: { entity_id: deleted.id, type: deleted.type },
    })
    return { ok: true }
  })

  fastify.post<{
    Params: { id: string }
    Body: { alias?: string }
  }>('/asset-catalog/entities/:id/aliases', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply
    if (!getAssetEntity(request.params.id)) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
    const alias = request.body.alias?.trim()
    if (!alias) return reply.code(400).send({ error: 'INVALID_ALIAS', message: '别名不能为空' })
    const created = createAssetAlias({ entity_id: request.params.id, alias, created_by: user.id })
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'create_asset_alias',
      result: 'success',
      message: '新增资产别名成功',
      cn_message: `${user.name} 给资产添加了别名 ${alias}。`,
      detail: { entity_id: request.params.id, alias_id: created.id },
    })
    return reply.code(201).send({ alias: created })
  })

  fastify.post<{
    Params: { id: string }
    Body: { name?: string; variant_type?: string; tags?: string[]; description?: string; is_default?: boolean }
  }>('/asset-catalog/entities/:id/variants', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply
    if (!getAssetEntity(request.params.id)) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
    const name = request.body.name?.trim()
    if (!name) return reply.code(400).send({ error: 'INVALID_VARIANT', message: '变体名称不能为空' })
    const variant = createAssetVariant({
      entity_id: request.params.id,
      name,
      variant_type: normalizeVariantType(request.body.variant_type),
      tags: Array.isArray(request.body.tags) ? request.body.tags.map(String).filter(Boolean) : [],
      description: request.body.description,
      is_default: request.body.is_default,
      created_by: user.id,
    })
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'create_asset_variant',
      result: 'success',
      message: '新增资产变体成功',
      cn_message: `${user.name} 新增了资产变体 ${variant.name}。`,
      detail: { entity_id: request.params.id, variant_id: variant.id },
    })
    return reply.code(201).send({ variant })
  })

  fastify.post('/asset-catalog/files', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply

    const parts = request.parts()
    let fileBuffer: Buffer | null = null
    let originalName = 'asset.bin'
    const fields: Record<string, string> = {}

    for await (const part of parts) {
      if (part.type === 'file') {
        const chunks: Buffer[] = []
        for await (const chunk of part.file) chunks.push(chunk)
        fileBuffer = Buffer.concat(chunks)
        originalName = part.filename || originalName
      } else {
        fields[part.fieldname] = String(part.value ?? '')
      }
    }

    const entityId = fields.entity_id?.trim()
    if (!fileBuffer || !entityId) {
      return reply.code(400).send({ error: 'INVALID_ASSET_FILE', message: '必须选择文件和资产实体' })
    }
    const entity = getAssetEntity(entityId)
    if (!entity) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })

    const fileId = `upload_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const fileName = `${fileId}_${safeFileName(originalName)}`
    const targetDir = path.join(managedAssetDir(), entity.type, entity.id)
    await fs.mkdir(targetDir, { recursive: true })
    const filePath = path.join(targetDir, fileName)
    await fs.writeFile(filePath, fileBuffer)

    const relativeUrl = managedPublicUrl(entity.type, entity.id, fileName)
    const fileType = normalizeFileType(fields.file_type)
    const thumbnailUrl = canCreateThumbnail(fileType)
      ? await createManagedThumbnail({ buffer: fileBuffer, entityType: entity.type, entityId: entity.id, fileId }).catch(() => undefined)
      : undefined
    const file = createAssetFileRecord({
      entity_id: entity.id,
      variant_id: fields.variant_id?.trim() || undefined,
      file_type: fileType,
      file_path: filePath,
      public_url: relativeUrl,
      thumbnail_url: thumbnailUrl,
      original_name: originalName,
      display_name: fields.display_name,
      note: fields.note,
      uploaded_by: user.id,
    })
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'upload_asset_file',
      result: 'success',
      message: '上传资产文件成功',
      cn_message: `${user.name} 给资产 ${entity.display_name} 上传了文件 ${file.display_name}。`,
      detail: { entity_id: entity.id, file_id: file.id, file_type: file.file_type },
    })
    return reply.code(201).send({ file })
  })

  fastify.patch<{ Params: { id: string } }>('/asset-catalog/files/:id', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply

    const existing = getAssetFile(request.params.id)
    if (!existing) return reply.code(404).send({ error: 'ASSET_FILE_NOT_FOUND', message: '资产文件不存在' })
    const entity = getAssetEntity(existing.entity_id)
    if (!entity) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
    if (existing.file_type !== 'image' && existing.file_type !== 'reference') {
      return reply.code(400).send({ error: 'UNSUPPORTED_ASSET_FILE', message: '当前只支持替换图片类资产文件' })
    }

    const parts = request.parts()
    let fileBuffer: Buffer | null = null
    let originalName = 'asset.bin'

    for await (const part of parts) {
      if (part.type !== 'file') continue
      const chunks: Buffer[] = []
      for await (const chunk of part.file) chunks.push(chunk)
      fileBuffer = Buffer.concat(chunks)
      originalName = part.filename || originalName
      break
    }

    if (!fileBuffer) {
      return reply.code(400).send({ error: 'INVALID_ASSET_FILE', message: '请选择要替换的新图片' })
    }
    const fileType = inferFileType(originalName)
    if (fileType !== 'image') {
      return reply.code(400).send({ error: 'UNSUPPORTED_ASSET_FILE', message: '只能用图片文件替换图片资产' })
    }

    const fileName = `${existing.id}_replace_${Date.now()}_${safeFileName(originalName)}`
    const targetDir = path.join(managedAssetDir(), entity.type, entity.id)
    await fs.mkdir(targetDir, { recursive: true })
    const filePath = path.join(targetDir, fileName)
    await fs.writeFile(filePath, fileBuffer)
    const thumbnailUrl = await createManagedThumbnail({
      buffer: fileBuffer,
      entityType: entity.type,
      entityId: entity.id,
      fileId: existing.id,
    }).catch(() => existing.thumbnail_url)

    const file = replaceAssetFileContent({
      id: existing.id,
      file_type: 'image',
      file_path: filePath,
      public_url: managedPublicUrl(entity.type, entity.id, fileName),
      thumbnail_url: thumbnailUrl,
      original_name: originalName,
      uploaded_by: user.id,
    })
    await removeManagedFileIfSafe(existing.file_path, filePath)

    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'replace_asset_file',
      result: 'success',
      message: '替换资产文件成功',
      cn_message: `${user.name} 替换了资产 ${entity.display_name} 的文件 ${existing.display_name}。`,
      detail: { entity_id: entity.id, file_id: existing.id, file_type: file?.file_type },
    })
    return { file }
  })

  fastify.post('/asset-catalog/migrate-references', async (request, reply) => {
    const user = requireAssetManager(request, reply)
    if (!user) return reply

    const refs = await fsService.readGlobalRefs()
    const result = {
      total: refs.length,
      migrated: 0,
      skipped: 0,
      failed: 0,
    }

    for (const ref of refs) {
      try {
        if (findMigratedLegacyRef(ref.id)) {
          result.skipped += 1
          continue
        }

        const type = assetTypeFromLegacy(ref.type)
        const displayName = cleanDisplayName(ref.entity_id || ref.name, ref.filename)
        const entity = findEntityByName(type, displayName) ?? createAssetEntity({
          type,
          display_name: displayName,
          description: '由旧项目资产库迁移到生产资产库。',
          created_by: user.id,
        })

        const copied = await copyLegacyRefToManaged(ref, entity.id, entity.type)
        const fileType = inferFileType(ref.filename)
        const fileId = `legacy_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
        const thumbnailUrl = canCreateThumbnail(fileType)
          ? await fs.readFile(copied.filePath)
            .then((buffer) => createManagedThumbnail({ buffer, entityType: entity.type, entityId: entity.id, fileId }))
            .catch(() => undefined)
          : undefined
        createAssetFileRecord({
          id: fileId,
          entity_id: entity.id,
          file_type: fileType,
          file_path: copied.filePath,
          public_url: copied.publicUrl,
          thumbnail_url: thumbnailUrl,
          original_name: ref.name || ref.filename,
          display_name: cleanDisplayName(ref.name, ref.filename),
          note: `由旧项目资产库迁移。legacy_ref:${ref.id}`,
          uploaded_by: user.id,
        })
        result.migrated += 1
      } catch {
        result.failed += 1
      }
    }

    recordSystemLog({
      request,
      user,
      level: result.failed > 0 ? 'warn' : 'info',
      category: 'asset',
      action: 'migrate_legacy_references',
      result: result.failed > 0 ? 'blocked' : 'success',
      message: '旧素材迁移完成',
      cn_message: `${user.name} 将旧项目素材迁移到生产资产库：成功 ${result.migrated} 个，跳过 ${result.skipped} 个，失败 ${result.failed} 个。`,
      detail: result,
    })
    return { result }
  })
}
