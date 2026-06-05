import fs from 'fs/promises'
import sharp from 'sharp'
import { config } from '../../config.js'
import { readProject } from '../../services/fileSystem.js'
import { generateImage, type GenerateReferenceImage } from '../../services/imageGenerator.js'
import { getAssetFile } from '../../services/assetCatalogDb.js'
import { readNineGridBoard, saveNineGridVersion, updateNineGridGroup } from '../../services/nineGridStore.js'
import { broadcast } from '../../services/sse.js'
import type { GenerateImageBody } from '../../types/index.js'
import type { TaskWorkerHandler } from '../worker.js'

interface NineGridTaskPayload {
  projectId: string
  groupId: string
  body: GenerateImageBody
}

function mimeFromFilename(filename: string) {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  return 'image/png'
}

async function loadAssetReferences(fileIds: string[]) {
  const references: GenerateReferenceImage[] = []
  for (const fileId of fileIds.slice(0, 8)) {
    const file = getAssetFile(fileId)
    if (!file || file.file_type !== 'image') continue
    try {
      const buffer = await fs.readFile(file.file_path)
      const mime = mimeFromFilename(file.original_name)
      references.push({
        id: file.id,
        name: file.display_name || file.original_name,
        type: 'asset-catalog-file',
        mime,
        filename: file.original_name,
        buffer,
        data_url: `data:${mime};base64,${buffer.toString('base64')}`,
      })
    } catch {
      // 中文说明：个别资产文件丢失时跳过它，不能让整组九宫格生成被一个坏引用拖死。
    }
  }
  return references
}

function buildReferenceNames(references: GenerateReferenceImage[]) {
  return references.map((item) => item.name).filter(Boolean)
}

function textCapableModel(requested?: string) {
  const model = (requested ?? config.image.model).trim().toLowerCase()
  const configuredPlato = config.platoAI.model.trim().toLowerCase()
  const needsImage = (value: string) => (
    value === 'h' ||
    value.startsWith('nano-banana') ||
    value === 'rh-image-v2' ||
    value === 'rh-image-v2-official' ||
    value === 'rh-image-pro' ||
    value === 'rh-image-pro-official' ||
    value === 'rh-image-g-1.5-official'
  )
  if (model === 'plato_ai' && needsImage(configuredPlato)) return 'gpt-image-2'
  if (needsImage(model)) return model.startsWith('rh-') ? 'rh-image-x-official' : 'gpt-image-2'
  return requested
}

function buildGenerationPrompt(prompt: string) {
  return [
    '生成一张单独的彩色3D动画故事版九宫格图片。',
    '必须严格3行3列，9个等大画格，清晰分隔线，按从左到右、从上到下阅读。',
    '画面风格必须是 cinematic 3D animation render，global illumination，彩色，全片角色外观和场景风格保持一致。',
    '《星卡梦少女》世界观硬规则：精灵角色默认悬浮、漂浮、滑行、绕飞，不像人类一样走路或站在地上；冰麒麟精灵、风铃草精灵、梅花精灵、梅花花神等精灵角色必须表现为离地悬浮姿态，禁止双脚站地或普通站姿。',
    '禁止多格、少格、黑白线稿、漫画草图、对白气泡、标题、字幕、水印、logo、海报拼贴、把九格融合成一张大场景。',
    '每格都要有清楚主体、景别、角度、角色站位、视线方向、前中后景层次和可画出来的表演。',
    prompt,
  ].join('\n')
}

function resolveNineGridModel(body: GenerateImageBody) {
  // 中文说明：九宫格属于分镜批量生成的旁路，默认模型必须和普通分镜卡片一致。
  return body.model?.trim() || 'rh-image-g-2'
}

export const handleNineGridGenerateTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as NineGridTaskPayload
  if (!payload?.projectId || !payload?.groupId) throw new Error('无效的九宫格生成任务参数')

  try {
    const board = await readNineGridBoard(payload.projectId)
    const group = board.groups.find((candidate) => candidate.id === payload.groupId)
    if (!group) throw new Error('九宫格段落不存在')
    const project = await readProject(payload.projectId)
    const prompt = buildGenerationPrompt(payload.body.prompt?.trim() || group.grid_prompt)
    const references = payload.body.reference_mode === 'none'
      ? []
      : await loadAssetReferences(group.asset_catalog_file_ids ?? [])

    await reportProgress(18)
    if (signal.aborted) throw new Error('TASK_CANCELLED')

    const referenceNames = buildReferenceNames(references)
    const effectivePrompt = referenceNames.length > 0
      ? `【重要：已提供九宫格资产参考图：${referenceNames.join('、')}。请优先保持这些角色/场景/道具的外观一致；没有提供参考图的角色按文字提示生成。】\n${prompt}`
      : prompt

    const result = await generateImage({
      prompt: effectivePrompt,
      width: payload.body.width ?? project.settings.image_width,
      height: payload.body.height ?? project.settings.image_height,
      size: payload.body.size,
      imageSize: payload.body.imageSize,
      aspectRatio: payload.body.aspectRatio ?? project.settings.aspect_ratio,
      seed: payload.body.seed,
      steps: payload.body.steps,
      cfg_scale: payload.body.cfg_scale,
      model: references.length > 0 ? resolveNineGridModel(payload.body) : textCapableModel(resolveNineGridModel(payload.body)),
      reference_mode: references.length > 0 ? 'full' : 'none',
      reference_images: references,
      signal,
    }, `九宫格分镜 ${group.title}`)

    await reportProgress(82)
    if (signal.aborted) throw new Error('TASK_CANCELLED')

    const actualImageSize = await sharp(result.buffer).metadata()
      .then((metadata) => ({ width: metadata.width, height: metadata.height }))
      .catch((): { width?: number; height?: number } => ({}))
    const version = await saveNineGridVersion(payload.projectId, payload.groupId, result.buffer, {
      model: result.model,
      prompt: effectivePrompt,
      width: actualImageSize.width ?? result.width,
      height: actualImageSize.height ?? result.height,
    })
    await reportProgress(100, { group_id: group.id, version: version.version })
    broadcast('nine-grid:updated', { project_id: payload.projectId, group_id: group.id })
    return { group_id: group.id, version: version.version }
  } catch (error) {
    const message = error instanceof Error ? error.message : '九宫格生成失败'
    await markNineGridTaskFailed(payload.projectId, payload.groupId, message)
    throw error
  }
}

export async function markNineGridTaskFailed(projectId: string, groupId: string, error: string) {
  await updateNineGridGroup(projectId, groupId, {
    status: 'failed',
    error,
  })
  broadcast('nine-grid:updated', { project_id: projectId, group_id: groupId })
}
