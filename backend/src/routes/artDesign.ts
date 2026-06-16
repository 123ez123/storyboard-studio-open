import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { analyzeScript } from '../services/scriptParser.js'
import * as fsService from '../services/fileSystem.js'
import {
  buildExtractedArtItems,
  createArtDesignItem,
  decisionStatus,
  isGeneratableDecision,
  mergeExtractedArtItems,
  readArtDesignBoard,
  removeArtDesignReferenceImage,
  resolveArtDesignVersionPath,
  saveArtDesignReferenceImage,
  updateArtDesignReferenceImage,
  updateArtDesignItem,
  writeArtDesignBoard,
} from '../services/artDesignStore.js'
import { readSeedanceBoard } from '../services/seedanceStore.js'
import {
  createAssetEntity,
  createAssetFileRecord,
  createAssetVariant,
  getAssetEntity,
  listAssetEntities,
} from '../services/assetCatalogDb.js'
import { managedAssetPublicRoot } from './assetCatalog.js'
import { requireAuthUser } from '../services/authRequest.js'
import type { AuthUser } from '../services/authDb.js'
import type { ArtDesignDecision, ArtDesignReferenceMode, ArtDesignStatus, ArtDesignType, GenerateImageBody } from '../types/index.js'
import { enqueueTask } from '../queue/queue.js'
import { recordSystemLog } from '../services/systemLog.js'
import { broadcast } from '../services/sse.js'

function requireArtOperator(request: FastifyRequest, reply: FastifyReply) {
  const user = requireAuthUser(request, reply)
  if (!user) return null
  if (user.role !== 'admin' && user.role !== 'asset_artist' && user.role !== 'director') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员、美术或导演可以制作美术资产' })
    return null
  }
  return user
}

function requireArtViewer(request: FastifyRequest, reply: FastifyReply) {
  const user = requireAuthUser(request, reply)
  if (!user) return null
  if (user.role !== 'admin' && user.role !== 'asset_artist' && user.role !== 'director') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员、美术或导演可以查看美术流程' })
    return null
  }
  return user
}

function requireArtReviewer(request: FastifyRequest, reply: FastifyReply) {
  const user = requireAuthUser(request, reply)
  if (!user) return null
  if (user.role !== 'admin' && user.role !== 'director') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '只有导演可以审核美术资产' })
    return null
  }
  return user
}

function artType(value: unknown): ArtDesignType | undefined {
  return value === 'character' || value === 'scene' || value === 'prop' ? value : undefined
}

function decision(value: unknown): ArtDesignDecision | undefined {
  return value === 'pending' || value === 'reuse' || value === 'new_asset' ||
    value === 'new_variant' || value === 'removed' ? value : undefined
}

function status(value: unknown): ArtDesignStatus | undefined {
  return value === 'pending_review' || value === 'ready_to_generate' || value === 'generating' ||
    value === 'generated' || value === 'selected' || value === 'review' || value === 'changes_requested' ||
    value === 'submitted' || value === 'removed'
    ? value
    : undefined
}

function referenceMode(value: unknown): ArtDesignReferenceMode | undefined {
  return value === 'style' || value === 'composition' || value === 'general' ? value : undefined
}

async function seedanceRowsForArtContext(projectId: string) {
  const board = await readSeedanceBoard(projectId)
  return board.cards.flatMap((card) => {
    const scenes = card.scene_names.length ? card.scene_names : ['']
    return scenes.map((sceneName) => ({
      scene_name: sceneName,
      description: [card.title, card.description, card.prompt].filter(Boolean).join('｜'),
      dialogue: '',
      character_names: card.character_names,
      prop_names: card.prop_names,
    }))
  })
}

function normalizedAssetName(value: string) {
  return value.toLowerCase().replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '').trim()
}

function matchingAvailableAsset(type: ArtDesignType, name: string) {
  const expected = normalizedAssetName(name)
  if (!expected) return null
  return listAssetEntities({ type }).find((entity) => {
    const names = [entity.display_name, ...entity.aliases.map((alias) => alias.alias)]
    const exactName = names.some((candidate) => normalizedAssetName(candidate) === expected)
    const hasApprovedImage = entity.files.some((file) => file.file_type === 'image' && file.status === 'approved')
    return exactName && hasApprovedImage
  }) ?? null
}

function prepareAutomaticDecisions(board: Awaited<ReturnType<typeof readArtDesignBoard>>) {
  let changed = false
  const items = board.items.map((item) => {
    // 中文说明：只自动处理尚未操作的卡片，保护用户已生成、已忽略或已入库的结果。
    if (item.decision !== 'pending' || item.versions.length > 0 || item.status === 'submitted') return item
    changed = true
    const existing = matchingAvailableAsset(item.type, item.name)
    if (existing) {
      // 中文说明：名称或别名严格一致且已有可用图片时自动跳过生成，直接复用资产库内容。
      return {
        ...item,
        decision: 'reuse' as const,
        status: 'submitted' as const,
        existing_entity_id: existing.id,
        submitted_entity_id: existing.id,
        updated_at: new Date().toISOString(),
      }
    }
    return {
      ...item,
      decision: 'new_asset' as const,
      status: 'ready_to_generate' as const,
      updated_at: new Date().toISOString(),
    }
  })
  return { changed, board: { ...board, items } }
}

async function enqueueArtGeneration(projectId: string, itemId: string, body: GenerateImageBody) {
  const board = await readArtDesignBoard(projectId)
  const item = board.items.find((candidate) => candidate.id === itemId)
  if (!item) throw new Error('ART_ITEM_NOT_FOUND')
  if (!isGeneratableDecision(item.decision)) throw new Error('ART_ITEM_NOT_CONFIRMED')
  if (item.status === 'submitted') throw new Error('ART_ITEM_ALREADY_PUBLISHED')
  if (!item.prompt.trim()) throw new Error('ART_PROMPT_REQUIRED')
  // 中文说明：排队和执行中的状态由任务队列显示。不要提前把卡片永久写成“生成中”，
  // 否则外部模型失败后用户会看到一张无法恢复的卡片；只有成功产出图片才写回版本状态。
  return enqueueTask({
    type: 'art.image.generate',
    projectId,
    payload: {
      projectId,
      itemId,
      body: { ...body, prompt: body.prompt?.trim() || item.prompt },
    },
  })
}

function cleanFilename(name: string) {
  return name.replace(/[^\w.-]+/g, '_').slice(0, 90) || 'asset.png'
}

async function publishApprovedItem(projectId: string, itemId: string, user: AuthUser) {
  const board = await readArtDesignBoard(projectId)
  const item = board.items.find((candidate) => candidate.id === itemId)
  if (!item) throw new Error('ART_ITEM_NOT_FOUND')
  if (item.status === 'submitted' && item.submitted_entity_id) {
    return getAssetEntity(item.submitted_entity_id)
  }
  if (item.decision === 'reuse') {
    if (!item.existing_entity_id || !getAssetEntity(item.existing_entity_id)) throw new Error('EXISTING_ENTITY_REQUIRED')
    await updateArtDesignItem(projectId, item.id, {
      status: 'submitted',
      submitted_entity_id: item.existing_entity_id,
    })
    return getAssetEntity(item.existing_entity_id)
  }
  if (!isGeneratableDecision(item.decision)) throw new Error('ART_ITEM_NOT_CONFIRMED')
  // 中文说明：旧版本流程生成过图片但未默认选图；新流程直接把最新一张作为确认入库候选，避免用户多点一步。
  const selectedVersionNumber = item.selected_version ?? item.versions[item.versions.length - 1]?.version
  if (!selectedVersionNumber) throw new Error('SELECTED_VERSION_REQUIRED')

  let entity = item.decision === 'new_variant' && item.existing_entity_id
    ? getAssetEntity(item.existing_entity_id)
    : null
  if (item.decision === 'new_variant' && !entity) throw new Error('EXISTING_ENTITY_REQUIRED')
  if (!entity) {
    entity = createAssetEntity({
      type: item.type,
      display_name: item.name,
      description: item.description,
      created_by: user.id,
    })
  }

  const variantName = item.variant_name.trim() || '默认'
  const variant = item.decision === 'new_variant' || variantName
    ? createAssetVariant({
        entity_id: entity.id,
        name: variantName,
        variant_type: 'default',
        description: item.description,
        is_default: item.decision === 'new_asset',
        created_by: user.id,
      })
    : undefined

  const selected = await resolveArtDesignVersionPath(projectId, item.id, selectedVersionNumber)
  const targetDir = path.join(managedAssetPublicRoot(), entity.type, entity.id)
  await fs.mkdir(targetDir, { recursive: true })
  const filename = `art_${nanoid(8)}_${cleanFilename(selected.version.filename)}`
  const targetPath = path.join(targetDir, filename)
  await fs.copyFile(selected.filePath, targetPath)
  const file = createAssetFileRecord({
    entity_id: entity.id,
    variant_id: variant?.id,
    file_type: 'image',
    file_path: targetPath,
    public_url: `/managed-assets/${entity.type}/${entity.id}/${filename}`,
    original_name: selected.version.filename,
    display_name: `${item.name}_${variantName}`,
    note: `由项目美术设计单提交。project:${projectId};art_item:${item.id};art_version:${selected.version.version}`,
    uploaded_by: user.id,
  })
  await updateArtDesignItem(projectId, item.id, {
    status: 'submitted',
    submitted_entity_id: entity.id,
    submitted_file_id: file.id,
  })
  return getAssetEntity(entity.id)
}

async function submitItemForReview(projectId: string, itemId: string) {
  const board = await readArtDesignBoard(projectId)
  const item = board.items.find((candidate) => candidate.id === itemId)
  if (!item) throw new Error('ART_ITEM_NOT_FOUND')
  if (item.status === 'submitted') throw new Error('ART_ITEM_ALREADY_SUBMITTED')
  if (item.status === 'review') throw new Error('ART_ITEM_ALREADY_IN_REVIEW')
  if (item.decision === 'reuse') {
    if (!item.existing_entity_id || !getAssetEntity(item.existing_entity_id)) throw new Error('EXISTING_ENTITY_REQUIRED')
  } else {
    if (!isGeneratableDecision(item.decision)) throw new Error('ART_ITEM_NOT_CONFIRMED')
    if (!item.selected_version) throw new Error('SELECTED_VERSION_REQUIRED')
  }
  // 中文说明：提交审核阶段只锁定美术选择结果，不复制到正式资产库；导演通过后才正式发布。
  return updateArtDesignItem(projectId, item.id, {
    status: 'review',
    review_submitted_at: new Date().toISOString(),
    reviewer_id: undefined,
    reviewer_name: undefined,
    review_note: undefined,
    reviewed_at: undefined,
  })
}

export async function artDesignRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { id: string } }>('/projects/:id/art-design', async (request, reply) => {
    if (!requireArtViewer(request, reply)) return reply
    try {
      await fsService.readProject(request.params.id)
      const prepared = prepareAutomaticDecisions(await readArtDesignBoard(request.params.id))
      if (prepared.changed) await writeArtDesignBoard(prepared.board)
      return prepared.board
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.post<{ Params: { id: string }; Body: { script?: string; style_preset?: string } }>(
    '/projects/:id/art-design/extract',
    async (request, reply) => {
      const user = requireArtOperator(request, reply)
      if (!user) return reply
      const project = await fsService.readProject(request.params.id)
      const script = request.body?.script?.trim() || project.script.trim()
      if (!script) return reply.code(400).send({ error: 'SCRIPT_REQUIRED', message: '当前项目还没有剧本，请先在分镜页录入剧本' })
      const analysis = await analyzeScript(script, request.body?.style_preset ?? project.settings.style_preset)
      const seedanceRows = await seedanceRowsForArtContext(project.id)
      const current = await readArtDesignBoard(project.id)
      const extracted = buildExtractedArtItems({
        ...analysis,
        rows: [...analysis.rows, ...seedanceRows],
      })
      const prepared = prepareAutomaticDecisions(mergeExtractedArtItems(current, extracted, script))
      const board = prepared.board
      await writeArtDesignBoard(board)
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'asset',
        action: 'extract_art_design',
        result: 'success',
        project_id: project.id,
        message: '提取美术设计清单成功',
        cn_message: `${user.name} 从剧本提取了 ${board.items.length} 个美术项目。`,
      })
      broadcast('art-design:updated', { project_id: project.id })
      return board
    }
  )

  fastify.post<{
    Params: { id: string }
    Body: { type?: string; name?: string; description?: string; insert_after_item_id?: string }
  }>('/projects/:id/art-design/items', async (request, reply) => {
    const user = requireArtOperator(request, reply)
    if (!user) return reply
    try {
      await fsService.readProject(request.params.id)
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
    const type = artType(request.body?.type)
    const name = request.body?.name?.trim()
    if (!type) return reply.code(400).send({ error: 'INVALID_TYPE', message: '请选择人物、场景或道具类型' })
    if (!name) return reply.code(400).send({ error: 'NAME_REQUIRED', message: '请填写资产名称' })
    if (name.length > 80) return reply.code(400).send({ error: 'NAME_TOO_LONG', message: '资产名称不能超过 80 个字' })
    const item = await createArtDesignItem(request.params.id, {
      type,
      name,
      description: request.body?.description,
      insertAfterItemId: request.body?.insert_after_item_id,
    })
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'asset',
      action: 'create_art_design_item',
      result: 'success',
      project_id: request.params.id,
      message: '创建美术资产卡片成功',
      cn_message: `${user.name} 手动新增了美术资产“${item.name}”。`,
    })
    broadcast('art-design:updated', { project_id: request.params.id, item_id: item.id })
    return { item }
  })

  fastify.patch<{
    Params: { id: string; itemId: string }
    Body: {
      type?: string
      name?: string
      description?: string
      variant_name?: string
      prompt?: string
      decision?: string
      status?: string
      existing_entity_id?: string
      existing_variant_id?: string
      selected_version?: number
    }
  }>('/projects/:id/art-design/items/:itemId', async (request, reply) => {
    if (!requireArtOperator(request, reply)) return reply
    const current = (await readArtDesignBoard(request.params.id)).items.find((item) => item.id === request.params.itemId)
    if (!current) return reply.code(404).send({ error: 'NOT_FOUND', message: '美术卡片不存在' })
    const nextDecision = request.body.decision === undefined ? current.decision : decision(request.body.decision)
    if (!nextDecision) return reply.code(400).send({ error: 'INVALID_DECISION', message: '处理方式不正确' })
    const selectedStatus = request.body.status === undefined ? undefined : status(request.body.status)
    if (request.body.status !== undefined && selectedStatus !== 'selected') {
      return reply.code(400).send({ error: 'INVALID_STATUS', message: '请选择一张已生成的图片作为入库候选' })
    }
    const recreatingMatchedAsset = current.status === 'submitted' && current.decision === 'reuse' &&
      (nextDecision === 'new_asset' || nextDecision === 'new_variant')
    if (current.status === 'submitted' && !recreatingMatchedAsset) {
      return reply.code(409).send({ error: 'ART_ITEM_ALREADY_PUBLISHED', message: '该卡片已加入资产库，不能继续修改' })
    }
    if (selectedStatus === 'selected' && !current.versions.some((version) => version.version === request.body.selected_version)) {
      return reply.code(400).send({ error: 'INVALID_SELECTED_VERSION', message: '请选择当前卡片已生成的图片版本' })
    }
    const nextType = request.body.type === undefined ? current.type : artType(request.body.type)
    if (request.body.type !== undefined && !nextType) {
      return reply.code(400).send({ error: 'INVALID_TYPE', message: '资产类型不正确' })
    }
    const nextExistingEntityId = request.body.existing_entity_id === undefined
      ? current.existing_entity_id
      : request.body.existing_entity_id.trim() || undefined
    const nextExistingVariantId = request.body.existing_variant_id === undefined
      ? current.existing_variant_id
      : request.body.existing_variant_id.trim() || undefined
    if (nextDecision === 'reuse' || nextDecision === 'new_variant') {
      const existing = nextExistingEntityId ? getAssetEntity(nextExistingEntityId) : null
      if (existing && existing.type !== (nextType ?? current.type)) {
        return reply.code(400).send({ error: 'INVALID_EXISTING_ENTITY', message: '选择的已有资产类型不一致' })
      }
      // 中文说明：参考变体必须来自同一个已有资产，不能把其他角色的旧图误带进生成。
      if (nextExistingVariantId && (!existing || !existing.variants.some((variant) => variant.id === nextExistingVariantId))) {
        return reply.code(400).send({ error: 'INVALID_EXISTING_VARIANT', message: '选择的参考变体不属于当前资产' })
      }
    }
    const item = await updateArtDesignItem(request.params.id, request.params.itemId, {
      type: nextType,
      name: request.body.name,
      description: request.body.description,
      variant_name: request.body.variant_name,
      prompt: request.body.prompt,
      decision: nextDecision,
      status: selectedStatus ?? decisionStatus(nextDecision, current.versions.length > 0),
      existing_entity_id: nextExistingEntityId,
      existing_variant_id: nextExistingVariantId,
      selected_version: request.body.selected_version,
    })
    broadcast('art-design:updated', { project_id: request.params.id, item_id: request.params.itemId })
    return { item }
  })

  fastify.post<{ Params: { id: string; itemId: string } }>(
    '/projects/:id/art-design/items/:itemId/references',
    async (request, reply) => {
      const user = requireArtOperator(request, reply)
      if (!user) return reply
      const current = (await readArtDesignBoard(request.params.id)).items.find((item) => item.id === request.params.itemId)
      if (!current) return reply.code(404).send({ error: 'NOT_FOUND', message: '美术卡片不存在' })
      if (current.status === 'submitted') {
        return reply.code(409).send({ error: 'ART_ITEM_ALREADY_PUBLISHED', message: '该卡片已加入资产库，不能继续修改参考图' })
      }

      const parts = request.parts()
      const fields: Record<string, string> = {}
      const files: Array<{ buffer: Buffer; mime: string; originalName: string }> = []
      for await (const part of parts) {
        if (part.type === 'file') {
          if (!part.mimetype?.startsWith('image/')) {
            return reply.code(400).send({ error: 'INVALID_IMAGE', message: '只支持上传图片文件' })
          }
          const chunks: Buffer[] = []
          for await (const chunk of part.file) chunks.push(chunk)
          files.push({
            buffer: Buffer.concat(chunks),
            mime: part.mimetype,
            originalName: part.filename || 'reference.png',
          })
        } else {
          fields[part.fieldname] = String(part.value ?? '')
        }
      }
      if (!files.length) return reply.code(400).send({ error: 'IMAGE_REQUIRED', message: '请先拖入至少一张图片' })
      const mode = referenceMode(fields.mode) ?? 'general'
      const saved = []
      for (const file of files) {
        saved.push(await saveArtDesignReferenceImage(request.params.id, request.params.itemId, {
          buffer: file.buffer,
          mime: file.mime,
          originalName: file.originalName,
          mode,
          note: fields.note,
        }))
      }
      const latest = saved[saved.length - 1]
      broadcast('art-design:updated', { project_id: request.params.id, item_id: request.params.itemId })
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'asset',
        action: 'upload_art_reference_images',
        result: 'success',
        project_id: request.params.id,
        message: '上传美术资产参考图',
        cn_message: `${user.name} 给美术资产 ${current.name} 上传了 ${saved.length} 张参考图。`,
        detail: { item_id: request.params.itemId, count: saved.length },
      })
      return reply.code(201).send({
        references: saved.map((item) => item.reference),
        item: latest.item,
      })
    }
  )

  fastify.patch<{
    Params: { id: string; itemId: string; referenceId: string }
    Body: { mode?: string; note?: string }
  }>(
    '/projects/:id/art-design/items/:itemId/references/:referenceId',
    async (request, reply) => {
      if (!requireArtOperator(request, reply)) return reply
      const mode = request.body.mode === undefined ? undefined : referenceMode(request.body.mode)
      if (request.body.mode !== undefined && !mode) {
        return reply.code(400).send({ error: 'INVALID_REFERENCE_MODE', message: '参考图用途不正确' })
      }
      try {
        const item = await updateArtDesignReferenceImage(request.params.id, request.params.itemId, request.params.referenceId, {
          mode,
          note: request.body.note,
        })
        broadcast('art-design:updated', { project_id: request.params.id, item_id: request.params.itemId })
        return { item }
      } catch (reason) {
        const code = reason instanceof Error ? reason.message : 'UPDATE_REFERENCE_FAILED'
        const statusCode = code === 'ART_REFERENCE_NOT_FOUND' || code === 'ART_ITEM_NOT_FOUND' ? 404 : 400
        return reply.code(statusCode).send({ error: code, message: code === 'ART_ITEM_ALREADY_PUBLISHED' ? '该卡片已加入资产库，不能继续修改参考图' : '更新参考图失败' })
      }
    }
  )

  fastify.delete<{ Params: { id: string; itemId: string; referenceId: string } }>(
    '/projects/:id/art-design/items/:itemId/references/:referenceId',
    async (request, reply) => {
      if (!requireArtOperator(request, reply)) return reply
      try {
        const item = await removeArtDesignReferenceImage(request.params.id, request.params.itemId, request.params.referenceId)
        broadcast('art-design:updated', { project_id: request.params.id, item_id: request.params.itemId })
        return { ok: true, item }
      } catch (reason) {
        const code = reason instanceof Error ? reason.message : 'REMOVE_REFERENCE_FAILED'
        const statusCode = code === 'ART_REFERENCE_NOT_FOUND' || code === 'ART_ITEM_NOT_FOUND' ? 404 : 400
        return reply.code(statusCode).send({ error: code, message: code === 'ART_ITEM_ALREADY_PUBLISHED' ? '该卡片已加入资产库，不能继续修改参考图' : '删除参考图失败' })
      }
    }
  )

  fastify.post<{ Params: { id: string; itemId: string }; Body: GenerateImageBody }>(
    '/projects/:id/art-design/items/:itemId/generate',
    async (request, reply) => {
      const user = requireArtOperator(request, reply)
      if (!user) return reply
      try {
        const task = await enqueueArtGeneration(request.params.id, request.params.itemId, request.body ?? {})
        return reply.code(202).send({ taskId: task.id, status: task.status })
      } catch (error) {
        const message = error instanceof Error ? error.message : '提交生成失败'
        return reply.code(400).send({ error: message, message: message === 'ART_ITEM_NOT_CONFIRMED' ? '请先确认该卡片需要新生成或制作新变体' : message })
      }
    }
  )

  fastify.post<{ Params: { id: string }; Body: { item_ids?: string[]; model?: string; imageSize?: string; aspectRatio?: GenerateImageBody['aspectRatio'] } }>(
    '/projects/:id/art-design/generate-batch',
    async (request, reply) => {
      const user = requireArtOperator(request, reply)
      if (!user) return reply
      const ids = Array.from(new Set(request.body?.item_ids ?? []))
      if (!ids.length) return reply.code(400).send({ error: 'NO_ITEMS', message: '请先勾选要生成的美术卡片' })
      const board = await readArtDesignBoard(request.params.id)
      const hasUnconfirmedItem = ids.some((itemId) => {
        const item = board.items.find((candidate) => candidate.id === itemId)
        return !item || !isGeneratableDecision(item.decision) || !item.prompt.trim()
      })
      // 中文说明：先整批检查，防止部分任务已经送出后才发现列表里混入了不可生成项。
      if (hasUnconfirmedItem) {
        return reply.code(400).send({ error: 'ITEM_NOT_READY', message: '批量生成中包含不能生成的卡片' })
      }
      const tasks = []
      for (const itemId of ids) {
        try {
          tasks.push(await enqueueArtGeneration(request.params.id, itemId, request.body ?? {}))
        } catch {
          return reply.code(400).send({ error: 'ITEM_NOT_READY', message: '批量生成中包含不能生成的卡片' })
        }
      }
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'generation',
        action: 'enqueue_art_batch',
        result: 'running',
        project_id: request.params.id,
        message: '美术批量生成任务已提交',
        cn_message: `${user.name} 提交了 ${tasks.length} 个美术资产生成任务。`,
      })
      return reply.code(202).send({ tasks: tasks.map((task) => ({ taskId: task.id, status: task.status })) })
    }
  )

  fastify.post<{ Params: { id: string; itemId: string } }>(
    '/projects/:id/art-design/items/:itemId/publish',
    async (request, reply) => {
      const user = requireArtOperator(request, reply)
      if (!user) return reply
      try {
        const entity = await publishApprovedItem(request.params.id, request.params.itemId, user)
        const item = (await readArtDesignBoard(request.params.id)).items.find((candidate) => candidate.id === request.params.itemId)
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'asset',
          action: 'publish_art_asset',
          result: 'success',
          project_id: request.params.id,
          message: '美术图片加入资产库成功',
          cn_message: `${user.name} 将美术资产 ${item?.name ?? ''} 加入正式资产库。`,
          detail: { item_id: request.params.itemId, entity_id: entity?.id },
        })
        broadcast('art-design:updated', { project_id: request.params.id, item_id: request.params.itemId })
        return { entity, item }
      } catch (error) {
        const code = error instanceof Error ? error.message : 'PUBLISH_FAILED'
        const messages: Record<string, string> = {
          ART_ITEM_NOT_FOUND: '美术卡片不存在',
          EXISTING_ENTITY_REQUIRED: '未找到可复用的已有资产',
          SELECTED_VERSION_REQUIRED: '请先生成并选择一张满意图片',
          ART_ITEM_NOT_CONFIRMED: '当前卡片不能加入资产库',
        }
        return reply.code(400).send({ error: code, message: messages[code] ?? '加入资产库失败' })
      }
    }
  )

  fastify.post<{ Params: { id: string; itemId: string } }>(
    '/projects/:id/art-design/items/:itemId/submit-review',
    async (request, reply) => {
      const user = requireArtOperator(request, reply)
      if (!user) return reply
      try {
        const item = await submitItemForReview(request.params.id, request.params.itemId)
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'review',
          action: 'submit_art_review',
          result: 'success',
          project_id: request.params.id,
          message: '美术设计提交导演审核成功',
          cn_message: `${user.name} 将美术设计结果提交给导演审核。`,
          detail: { item_id: request.params.itemId },
        })
        broadcast('art-design:updated', { project_id: request.params.id, item_id: request.params.itemId })
        return { item }
      } catch (error) {
        const code = error instanceof Error ? error.message : 'SUBMIT_FAILED'
        const messages: Record<string, string> = {
          ART_ITEM_NOT_FOUND: '美术卡片不存在',
          EXISTING_ENTITY_REQUIRED: '请选择要关联的现有资产',
          SELECTED_VERSION_REQUIRED: '请先选择一张满意的生成图片',
          ART_ITEM_NOT_CONFIRMED: '请先确认该卡片的处理方式',
          ART_ITEM_ALREADY_SUBMITTED: '该资产已发布，不能重复提交审核',
          ART_ITEM_ALREADY_IN_REVIEW: '该资产正在等待导演审核',
        }
        return reply.code(400).send({ error: code, message: messages[code] ?? '提交导演审核失败' })
      }
    }
  )

  fastify.post<{ Params: { id: string; itemId: string }; Body: { action?: string; note?: string } }>(
    '/projects/:id/art-design/items/:itemId/review',
    async (request, reply) => {
      const reviewer = requireArtReviewer(request, reply)
      if (!reviewer) return reply
      const board = await readArtDesignBoard(request.params.id)
      const item = board.items.find((candidate) => candidate.id === request.params.itemId)
      if (!item) return reply.code(404).send({ error: 'ART_ITEM_NOT_FOUND', message: '美术卡片不存在' })
      if (item.status !== 'review') {
        return reply.code(409).send({ error: 'ART_ITEM_NOT_IN_REVIEW', message: '只有待审核的美术卡片可以审批' })
      }
      const note = request.body?.note?.trim() ?? ''
      if (request.body?.action === 'changes_requested') {
        if (!note) return reply.code(400).send({ error: 'REVIEW_NOTE_REQUIRED', message: '退回修改时请填写修改意见' })
        const updated = await updateArtDesignItem(request.params.id, item.id, {
          status: 'changes_requested',
          reviewer_id: reviewer.id,
          reviewer_name: reviewer.name,
          review_note: note,
          reviewed_at: new Date().toISOString(),
        })
        recordSystemLog({
          request,
          user: reviewer,
          level: 'info',
          category: 'review',
          action: 'reject_art_review',
          result: 'success',
          project_id: request.params.id,
          message: '导演退回美术设计修改',
          cn_message: `${reviewer.name} 退回了美术资产 ${item.name}，需要修改。`,
          detail: { item_id: item.id, note },
        })
        broadcast('art-design:updated', { project_id: request.params.id, item_id: item.id })
        return { item: updated }
      }
      if (request.body?.action !== 'approve') {
        return reply.code(400).send({ error: 'INVALID_REVIEW_ACTION', message: '请选择通过或退回修改' })
      }
      const entity = await publishApprovedItem(request.params.id, item.id, reviewer)
      const updated = await updateArtDesignItem(request.params.id, item.id, {
        status: 'submitted',
        reviewer_id: reviewer.id,
        reviewer_name: reviewer.name,
        review_note: note || undefined,
        reviewed_at: new Date().toISOString(),
      })
      recordSystemLog({
        request,
        user: reviewer,
        level: 'info',
        category: 'review',
        action: 'approve_art_review',
        result: 'success',
        project_id: request.params.id,
        message: '导演审核通过并发布美术资产',
        cn_message: `${reviewer.name} 审核通过美术资产 ${item.name}，资产已正式发布。`,
        detail: { item_id: item.id, entity_id: entity?.id },
      })
      broadcast('art-design:updated', { project_id: request.params.id, item_id: item.id })
      return { entity, item: updated }
    }
  )
}
