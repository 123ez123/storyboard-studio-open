import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { config } from '../config.js'
import { enqueueTask } from '../queue/queue.js'
import { requireAuthUser } from '../services/authRequest.js'
import type { AuthUser } from '../services/authDb.js'
import { getAssetFile } from '../services/assetCatalogDb.js'
import { readProject, writeProject } from '../services/fileSystem.js'
import { buildSeedanceEditingPackage } from '../services/seedanceEditingPackage.js'
import { bindSeedanceCardAssets, inferSeedanceCardAssetRequirements, seedanceCardWithSelectedSlotBindings, validateSeedanceGenerationPreflight } from '../services/seedanceParser.js'
import {
  appendSeedancePromptChatMessage,
  clearSeedancePromptChat,
  readSeedancePromptChat,
  type SeedancePromptChatCardContext,
} from '../services/seedancePromptChat.js'
import {
  addSeedanceContinuityReference,
  createSeedanceCard,
  deleteSeedanceCard,
  getSeedanceCardDir,
  readSeedanceBoard,
  removeSeedanceContinuityReference,
  removeSeedanceLocalReference,
  saveSeedanceReferenceFrame,
  saveSeedanceLocalReference,
  updateSeedanceCard,
  writeSeedanceBoard,
} from '../services/seedanceStore.js'
import { broadcast } from '../services/sse.js'
import { recordSystemLog } from '../services/systemLog.js'
import type { GenerateImageBody, SeedanceCard, SeedanceContinuityReferenceMode } from '../types/index.js'

function canOperateSeedance(user: AuthUser) {
  return user.role === 'admin' || user.role === 'director' || user.role === 'artist' || user.role === 'asset_artist'
}

function canDeleteSeedanceCard(user: AuthUser) {
  return user.role === 'admin' || user.role === 'director'
}

function requireSeedanceOperator(request: FastifyRequest, reply: FastifyReply) {
  const user = requireAuthUser(request, reply)
  if (!user) return null
  if (!canOperateSeedance(user)) {
    reply.code(403).send({ error: 'FORBIDDEN', message: '没有 Seedance 视频工作台操作权限' })
    return null
  }
  return user
}

function contentDispositionFileName(fileName: string) {
  return `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

async function readBoardWithFreshBindings(projectId: string) {
  const board = await readSeedanceBoard(projectId)
  let changed = false
  const cards: SeedanceCard[] = []
  for (const card of board.cards) {
    const requirements = inferSeedanceCardAssetRequirements(card)
    const enriched = { ...card, ...requirements }
    const binding = bindSeedanceCardAssets(enriched)
    const media = await pruneMissingSeedanceMedia(projectId, { ...enriched, ...binding })
    const before = JSON.stringify(card)
    const after = JSON.stringify(media)
    if (before !== after) {
      changed = true
    }
    cards.push(media)
  }
  if (!changed) return board
  return writeSeedanceBoard({ ...board, cards })
}

async function localMediaExists(projectId: string, cardId: string, filename: string) {
  try {
    await fs.access(path.join(getSeedanceCardDir(projectId, cardId), filename))
    return true
  } catch {
    return false
  }
}

async function pruneMissingSeedanceMedia(projectId: string, card: SeedanceCard): Promise<SeedanceCard> {
  const preview_versions = []
  for (const version of card.preview_versions) {
    if (await localMediaExists(projectId, card.id, version.filename)) preview_versions.push(version)
  }
  const video_versions = []
  for (const version of card.video_versions) {
    if (await localMediaExists(projectId, card.id, version.filename)) video_versions.push(version)
  }
  const selected_preview_version = preview_versions.some((version) => version.version === card.selected_preview_version)
    ? card.selected_preview_version
    : preview_versions[preview_versions.length - 1]?.version
  const selected_video_version = video_versions.some((version) => version.version === card.selected_video_version)
    ? card.selected_video_version
    : video_versions[video_versions.length - 1]?.version
  let status = card.status
  if (!video_versions.length && status === 'video_ready') {
    status = preview_versions.length ? 'preview_ready' : 'draft'
  }
  if (!preview_versions.length && status === 'preview_ready') status = 'draft'
  return {
    ...card,
    preview_versions,
    video_versions,
    selected_preview_version,
    selected_video_version,
    status,
  }
}

function cardPatch(body: Partial<SeedanceCard>): Partial<SeedanceCard> {
  const patch: Partial<SeedanceCard> = {
    title: body.title,
    description: body.description,
    prompt: body.prompt,
    duration: body.duration,
    character_names: body.character_names,
    scene_names: body.scene_names,
    prop_names: body.prop_names,
    asset_catalog_file_ids: body.asset_catalog_file_ids,
    asset_catalog_excluded_file_ids: body.asset_catalog_excluded_file_ids,
    selected_preview_version: body.selected_preview_version,
    selected_video_version: body.selected_video_version,
    // 中文说明：默认仍是 720p，但保留接口入口，方便测试或后续单卡片改成 480p/其他规格。
    resolution: body.resolution,
    aspect_ratio: body.aspect_ratio,
  }
  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined)
  ) as Partial<SeedanceCard>
}

function seedancePreflightFailure(card: SeedanceCard, options: { requireReferenceImage?: boolean } = {}) {
  const issues = validateSeedanceGenerationPreflight(seedanceCardWithSelectedSlotBindings(card), options)
  const blockingIssues = issues.filter((issue) => issue.level === 'error')
  if (!blockingIssues.length) return null
  return {
    error: 'SEEDANCE_PREFLIGHT_FAILED',
    message: blockingIssues.slice(0, 3).map((issue) => issue.message).join('\n'),
    issues: blockingIssues,
  }
}

function normalizeContinuityMode(value: unknown): SeedanceContinuityReferenceMode {
  if (value === 'composition' || value === 'first_frame' || value === 'custom') return value
  return 'lighting'
}

function normalizeCropNumber(value: unknown) {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : NaN
}

async function cropAssetImageToBuffer(fileId: string, crop: { x?: unknown; y?: unknown; width?: unknown; height?: unknown }) {
  const file = getAssetFile(fileId)
  if (!file) throw new Error('ASSET_FILE_NOT_FOUND')
  if (file.file_type !== 'image' && file.file_type !== 'reference') throw new Error('ASSET_FILE_NOT_IMAGE')
  const rawBuffer = await fs.readFile(file.file_path)
  const image = sharp(rawBuffer).rotate()
  const metadata = await image.metadata()
  const sourceWidth = metadata.width ?? 0
  const sourceHeight = metadata.height ?? 0
  if (!sourceWidth || !sourceHeight) throw new Error('INVALID_ASSET_IMAGE')

  const x = normalizeCropNumber(crop.x)
  const y = normalizeCropNumber(crop.y)
  const width = normalizeCropNumber(crop.width)
  const height = normalizeCropNumber(crop.height)
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    throw new Error('INVALID_CROP_RECT')
  }

  // 中文说明：前端传 0-1 的比例坐标，后端按真实图片尺寸裁切，避免显示尺寸影响最终上传给模型的图片。
  const left = Math.max(0, Math.min(sourceWidth - 1, Math.floor(x * sourceWidth)))
  const top = Math.max(0, Math.min(sourceHeight - 1, Math.floor(y * sourceHeight)))
  const extractWidth = Math.max(1, Math.min(sourceWidth - left, Math.round(width * sourceWidth)))
  const extractHeight = Math.max(1, Math.min(sourceHeight - top, Math.round(height * sourceHeight)))
  if (extractWidth < 8 || extractHeight < 8) throw new Error('CROP_RECT_TOO_SMALL')

  const buffer = await sharp(rawBuffer)
    .rotate()
    .extract({ left, top, width: extractWidth, height: extractHeight })
    .png()
    .toBuffer()
  return {
    buffer,
    mime: 'image/png',
    originalName: file.display_name || file.original_name,
    sourceName: file.display_name || file.original_name,
    width: extractWidth,
    height: extractHeight,
  }
}

export async function seedanceRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { id: string } }>('/projects/:id/seedance', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
    try {
      await readProject(request.params.id)
      return readBoardWithFreshBindings(request.params.id)
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.get<{ Params: { id: string } }>('/projects/:id/seedance/prompt-chat', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
    try {
      await readProject(request.params.id)
      return readSeedancePromptChat(request.params.id)
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.post<{
    Params: { id: string }
    Body: { content?: string; card_context?: SeedancePromptChatCardContext }
  }>('/projects/:id/seedance/prompt-chat/messages', async (request, reply) => {
    const user = requireSeedanceOperator(request, reply)
    if (!user) return reply
    try {
      await readProject(request.params.id)
      const result = await appendSeedancePromptChatMessage(
        request.params.id,
        request.body?.content ?? '',
        request.body?.card_context
      )
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'generation',
        action: 'seedance_prompt_chat',
        result: 'success',
        project_id: request.params.id,
        message: 'Seedance prompt chat completed',
        cn_message: `${user.name} 使用 DeepSeek 优化 Seedance 提示词。`,
        detail: { card_id: request.body?.card_context?.card_id },
      })
      return result
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'DeepSeek 提示词助手请求失败'
      const status = message === 'MESSAGE_REQUIRED' ? 400 : 500
      return reply.code(status).send({ error: 'SEEDANCE_PROMPT_CHAT_FAILED', message })
    }
  })

  fastify.delete<{ Params: { id: string } }>('/projects/:id/seedance/prompt-chat', async (request, reply) => {
    const user = requireSeedanceOperator(request, reply)
    if (!user) return reply
    try {
      await readProject(request.params.id)
      const chat = await clearSeedancePromptChat(request.params.id)
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'system',
        action: 'clear_seedance_prompt_chat',
        result: 'success',
        project_id: request.params.id,
        message: 'Seedance prompt chat cleared',
        cn_message: `${user.name} 清空了当前项目的 Seedance DeepSeek 对话。`,
      })
      return chat
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.get<{ Params: { id: string } }>('/projects/:id/seedance/failed-report', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
    try {
      await readProject(request.params.id)
      const reportPath = path.join(config.projectsDir, request.params.id, '_seedance', 'seedance_failed_workflow_report.md')
      const content = await fs.readFile(reportPath, 'utf-8')
      return reply.header('Content-Type', 'text/markdown; charset=utf-8').send(content)
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '暂无失败报告' })
    }
  })

  fastify.post<{ Params: { id: string }; Body: { script?: string } }>('/projects/:id/seedance/extract', async (request, reply) => {
    const user = requireSeedanceOperator(request, reply)
    if (!user) return reply
    const project = await readProject(request.params.id)
    const script = request.body?.script?.trim() || project.script.trim()
    if (!script) return reply.code(400).send({ error: 'SCRIPT_REQUIRED', message: '当前项目还没有剧本，请先在分镜页录入剧本' })
    if (request.body?.script?.trim() && request.body.script.trim() !== project.script.trim()) {
      // 中文说明：Seedance 可以直接使用剧本输入框里的新内容，同时同步写回项目，避免用户误以为还要单独“保存剧本”。
      project.script = request.body.script.trim()
      project.updated_at = new Date().toISOString()
      await writeProject(project)
    }
    const task = await enqueueTask({
      type: 'seedance.extract',
      projectId: project.id,
      payload: { projectId: project.id, script },
      maxAttempts: 1,
    })
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'generation',
      action: 'enqueue_seedance_extract',
      result: 'running',
      project_id: project.id,
      task_id: task.id,
      message: 'Seedance 视频卡片拆分任务已提交',
      cn_message: `${user.name} 开始从剧本生成 Seedance 视频卡片。`,
    })
    broadcast('seedance:updated', { project_id: project.id })
    return reply.code(202).send({ taskId: task.id, status: task.status })
  })

  fastify.post<{ Params: { id: string }; Body: Partial<SeedanceCard> & { insert_after_card_id?: string } }>(
    '/projects/:id/seedance/cards',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      await readProject(request.params.id)
      const card = await createSeedanceCard(request.params.id, cardPatch(request.body ?? {}), {
        insertAfterCardId: request.body?.insert_after_card_id,
      })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: card.id })
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'system',
        action: 'create_seedance_card',
        result: 'success',
        project_id: request.params.id,
        message: '新增 Seedance 视频卡片',
        cn_message: `${user.name} 新增了 Seedance 视频卡片。`,
        detail: { card_id: card.id },
      })
      return reply.code(201).send({ card })
    }
  )

  fastify.patch<{ Params: { id: string; cardId: string }; Body: Partial<SeedanceCard> }>(
    '/projects/:id/seedance/cards/:cardId',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      const updated = await updateSeedanceCard(request.params.id, request.params.cardId, cardPatch(request.body))
      if (!updated) return reply.code(404).send({ error: 'SEEDANCE_CARD_NOT_FOUND', message: '视频卡片不存在' })
      const requirements = inferSeedanceCardAssetRequirements(updated)
      const rebound = await updateSeedanceCard(request.params.id, request.params.cardId, {
        ...requirements,
        ...bindSeedanceCardAssets({ ...updated, ...requirements }),
      })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      return { card: rebound ?? updated }
    }
  )

  fastify.delete<{ Params: { id: string; cardId: string } }>(
    '/projects/:id/seedance/cards/:cardId',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      if (!canDeleteSeedanceCard(user)) {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有导演或管理员可以删除 Seedance 视频卡片' })
      }
      const result = await deleteSeedanceCard(request.params.id, request.params.cardId, { deleteFiles: true })
      if (!result) return reply.code(404).send({ error: 'SEEDANCE_CARD_NOT_FOUND', message: '视频卡片不存在' })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'system',
        action: 'delete_seedance_card',
        result: 'success',
        project_id: request.params.id,
        message: '删除 Seedance 视频卡片',
        cn_message: `${user.name} 删除了 Seedance 视频卡片，并清理了本地文件。`,
        detail: { card_id: request.params.cardId, title: result.deleted.title },
      })
      return { ok: true, board: result.board }
    }
  )

  fastify.post<{ Params: { id: string; cardId: string } }>(
    '/projects/:id/seedance/cards/:cardId/local-references',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      await readProject(request.params.id)
      const parts = request.parts()
      let fileBuffer: Buffer | null = null
      let mime = ''
      let originalName = ''
      const fields: Record<string, string> = {}
      for await (const part of parts) {
        if (part.type === 'file') {
          if (!part.mimetype?.startsWith('image/')) {
            return reply.code(400).send({ error: 'INVALID_IMAGE', message: '只支持上传图片文件' })
          }
          const chunks: Buffer[] = []
          for await (const chunk of part.file) chunks.push(chunk)
          fileBuffer = Buffer.concat(chunks)
          mime = part.mimetype
          originalName = part.filename || 'reference.png'
        } else {
          fields[part.fieldname] = String(part.value ?? '')
        }
      }
      if (!fileBuffer) return reply.code(400).send({ error: 'IMAGE_REQUIRED', message: '请先选择或拖入一张图片' })
      const result = await saveSeedanceLocalReference(request.params.id, request.params.cardId, {
        buffer: fileBuffer,
        mime,
        originalName,
        name: fields.name,
      })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'system',
        action: 'upload_seedance_local_reference',
        result: 'success',
        project_id: request.params.id,
        message: '上传 Seedance 卡片内图片',
        cn_message: `${user.name} 给 Seedance 卡片上传了一张项目内图片。`,
        detail: { card_id: request.params.cardId, reference_id: result.reference.id, name: result.reference.name },
      })
      return reply.code(201).send(result)
    }
  )

  fastify.post<{
    Params: { id: string; cardId: string }
    Body: {
      file_id?: string
      name?: string
      crop?: {
        x?: number
        y?: number
        width?: number
        height?: number
      }
    }
  }>(
    '/projects/:id/seedance/cards/:cardId/local-references/crop-asset',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      await readProject(request.params.id)
      const fileId = request.body?.file_id
      if (!fileId) return reply.code(400).send({ error: 'ASSET_FILE_REQUIRED', message: '请选择要裁切的资产图' })
      if (!request.body?.crop) return reply.code(400).send({ error: 'CROP_REQUIRED', message: '请先框选要裁切的区域' })
      try {
        const cropped = await cropAssetImageToBuffer(fileId, request.body.crop)
        const result = await saveSeedanceLocalReference(request.params.id, request.params.cardId, {
          buffer: cropped.buffer,
          mime: cropped.mime,
          originalName: cropped.originalName,
          name: request.body.name || `${cropped.sourceName}_裁切`,
        })
        broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'system',
          action: 'crop_seedance_asset_reference',
          result: 'success',
          project_id: request.params.id,
          message: '裁切 Seedance 卡片资产图',
          cn_message: `${user.name} 给 Seedance 卡片裁切了一张当前卡片专用资产图。`,
          detail: {
            card_id: request.params.cardId,
            source_file_id: fileId,
            reference_id: result.reference.id,
            name: result.reference.name,
            width: cropped.width,
            height: cropped.height,
          },
        })
        return reply.code(201).send(result)
      } catch (reason) {
        const code = reason instanceof Error ? reason.message : 'CROP_ASSET_FAILED'
        if (code === 'ASSET_FILE_NOT_FOUND') {
          return reply.code(404).send({ error: code, message: '未找到资产图' })
        }
        if (code === 'ASSET_FILE_NOT_IMAGE') {
          return reply.code(400).send({ error: code, message: '该资产不是图片，不能裁切' })
        }
        if (code === 'INVALID_CROP_RECT' || code === 'CROP_RECT_TOO_SMALL') {
          return reply.code(400).send({ error: code, message: '裁切区域太小或无效，请重新框选' })
        }
        request.log.error({ err: reason }, 'crop seedance asset reference failed')
        return reply.code(500).send({ error: 'CROP_ASSET_FAILED', message: '裁切资产图失败' })
      }
    }
  )

  fastify.delete<{ Params: { id: string; cardId: string; referenceId: string } }>(
    '/projects/:id/seedance/cards/:cardId/local-references/:referenceId',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      const card = await removeSeedanceLocalReference(request.params.id, request.params.cardId, request.params.referenceId)
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      return { ok: true, card }
    }
  )

  fastify.post<{
    Params: { id: string; cardId: string }
    Body: {
      image_data_url?: string
      source_video_version?: number
      source_time_seconds?: number
      width?: number
      height?: number
    }
  }>(
    '/projects/:id/seedance/cards/:cardId/reference-frames',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      const imageDataUrl = request.body?.image_data_url
      if (!imageDataUrl) return reply.code(400).send({ error: 'IMAGE_REQUIRED', message: '请先截取一帧画面' })
      const result = await saveSeedanceReferenceFrame(request.params.id, request.params.cardId, {
        imageDataUrl,
        sourceVideoVersion: request.body.source_video_version,
        sourceTimeSeconds: request.body.source_time_seconds,
        width: request.body.width,
        height: request.body.height,
      })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'generation',
        action: 'capture_seedance_reference_frame',
        result: 'success',
        project_id: request.params.id,
        message: '保存 Seedance 视频参考帧',
        cn_message: `${user.name} 从 Seedance 视频中截取了一张项目内参考帧。`,
        detail: { card_id: request.params.cardId, frame_id: result.frame.id },
      })
      return reply.code(201).send(result)
    }
  )

  fastify.post<{
    Params: { id: string; cardId: string }
    Body: {
      source_card_id?: string
      frame_id?: string
      mode?: SeedanceContinuityReferenceMode
      note?: string
    }
  }>(
    '/projects/:id/seedance/cards/:cardId/continuity-references',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      if (!request.body?.source_card_id || !request.body?.frame_id) {
        return reply.code(400).send({ error: 'REFERENCE_FRAME_REQUIRED', message: '请选择上一段参考帧' })
      }
      const result = await addSeedanceContinuityReference(request.params.id, request.params.cardId, {
        sourceCardId: request.body.source_card_id,
        frameId: request.body.frame_id,
        mode: normalizeContinuityMode(request.body.mode),
        note: request.body.note,
      })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      return reply.code(201).send(result)
    }
  )

  fastify.delete<{ Params: { id: string; cardId: string; referenceId: string } }>(
    '/projects/:id/seedance/cards/:cardId/continuity-references/:referenceId',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      const card = await removeSeedanceContinuityReference(request.params.id, request.params.cardId, request.params.referenceId)
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      return { ok: true, card }
    }
  )

  fastify.post<{ Params: { id: string; cardId: string }; Body: GenerateImageBody }>(
    '/projects/:id/seedance/cards/:cardId/preview',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      const board = await readSeedanceBoard(request.params.id)
      const card = board.cards.find((candidate) => candidate.id === request.params.cardId)
      if (!card) return reply.code(404).send({ error: 'SEEDANCE_CARD_NOT_FOUND', message: '视频卡片不存在' })
      const preflightFailure = seedancePreflightFailure(card, { requireReferenceImage: false })
      if (preflightFailure) return reply.code(400).send(preflightFailure)
      const task = await enqueueTask({
        type: 'seedance.preview.generate',
        projectId: request.params.id,
        payload: { projectId: request.params.id, cardId: request.params.cardId, body: request.body ?? {} },
      })
      await updateSeedanceCard(request.params.id, request.params.cardId, { status: 'preview_generating', task_id: task.id, error: undefined })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      return reply.code(202).send({ taskId: task.id, status: task.status })
    }
  )

  fastify.post<{ Params: { id: string }; Body: { card_ids?: string[] } & GenerateImageBody }>(
    '/projects/:id/seedance/preview-batch',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      const board = await readSeedanceBoard(request.params.id)
      const ids = request.body?.card_ids?.length
        ? Array.from(new Set(request.body.card_ids))
        : board.cards.map((card) => card.id)
      const targets = board.cards.filter((card) => ids.includes(card.id))
      if (!targets.length) return reply.code(400).send({ error: 'NO_CARDS', message: '请先生成视频卡片' })
      const preflightFailures = targets
        .map((card) => ({ card, failure: seedancePreflightFailure(card, { requireReferenceImage: false }) }))
        .filter((item): item is { card: SeedanceCard; failure: NonNullable<ReturnType<typeof seedancePreflightFailure>> } => Boolean(item.failure))
      if (preflightFailures.length) {
        return reply.code(400).send({
          error: 'SEEDANCE_PREFLIGHT_FAILED',
          message: preflightFailures.slice(0, 3).map(({ card, failure }) => `${card.title}：${failure.message}`).join('\n'),
          issues: preflightFailures.flatMap(({ card, failure }) => failure.issues.map((issue) => ({ ...issue, card_id: card.id, card_title: card.title }))),
        })
      }
      const tasks = []
      for (const card of targets) {
        const task = await enqueueTask({
          type: 'seedance.preview.generate',
          projectId: request.params.id,
          payload: { projectId: request.params.id, cardId: card.id, body: request.body ?? {} },
        })
        await updateSeedanceCard(request.params.id, card.id, { status: 'preview_generating', task_id: task.id, error: undefined })
        tasks.push(task)
      }
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'generation',
        action: 'enqueue_seedance_preview_batch',
        result: 'running',
        project_id: request.params.id,
        message: 'Seedance 图片预览批量任务已提交',
        cn_message: `${user.name} 提交了 ${tasks.length} 个 Seedance 图片预览任务。`,
      })
      broadcast('seedance:updated', { project_id: request.params.id })
      return reply.code(202).send({ tasks: tasks.map((task) => ({ taskId: task.id, status: task.status })) })
    }
  )

  fastify.post<{ Params: { id: string; cardId: string }; Body: { seed?: number } }>(
    '/projects/:id/seedance/cards/:cardId/video',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      const board = await readSeedanceBoard(request.params.id)
      const card = board.cards.find((candidate) => candidate.id === request.params.cardId)
      if (!card) return reply.code(404).send({ error: 'SEEDANCE_CARD_NOT_FOUND', message: '视频卡片不存在' })
      const preflightFailure = seedancePreflightFailure(card)
      if (preflightFailure) return reply.code(400).send(preflightFailure)
      const task = await enqueueTask({
        type: 'seedance.video.generate',
        projectId: request.params.id,
        payload: { projectId: request.params.id, cardId: request.params.cardId, seed: request.body?.seed },
        maxAttempts: 1,
      })
      await updateSeedanceCard(request.params.id, request.params.cardId, { status: 'video_generating', task_id: task.id, error: undefined })
      recordSystemLog({
        request,
        user,
        level: 'info',
        category: 'generation',
        action: 'enqueue_seedance_video',
        result: 'running',
        project_id: request.params.id,
        task_id: task.id,
        message: 'Seedance 视频生成任务已提交',
        cn_message: `${user.name} 提交了 Seedance 视频生成任务。`,
      })
      broadcast('seedance:updated', { project_id: request.params.id, card_id: request.params.cardId })
      return reply.code(202).send({ taskId: task.id, status: task.status })
    }
  )

  fastify.post<{ Params: { id: string }; Body: { mode?: 'download' } }>(
    '/projects/:id/seedance/export/editing-package',
    async (request, reply) => {
      const user = requireSeedanceOperator(request, reply)
      if (!user) return reply
      try {
        const built = await buildSeedanceEditingPackage(request.params.id)
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'system',
          action: 'export_seedance_editing_package',
          result: 'success',
          project_id: request.params.id,
          message: '下载 Seedance 达芬奇剪辑包成功',
          cn_message: `${user.name} 下载了 Seedance 达芬奇剪辑包。`,
          detail: { ...built.summary },
        })
        return reply
          .header('Content-Type', 'application/zip')
          .header('Content-Disposition', contentDispositionFileName(built.fileName))
          .send(built.zip)
      } catch (err) {
        const message = err instanceof Error ? err.message : '导出 Seedance 剪辑包失败'
        recordSystemLog({
          request,
          user,
          level: 'error',
          category: 'system',
          action: 'export_seedance_editing_package',
          result: 'failed',
          project_id: request.params.id,
          message: '导出 Seedance 达芬奇剪辑包失败',
          raw_error: err,
        })
        return reply.code(400).send({ error: 'EXPORT_SEEDANCE_EDITING_PACKAGE_FAILED', message })
      }
    }
  )
}
