import { config } from '../../config.js'
import fs from 'fs/promises'
import sharp from 'sharp'
import { generateImage, type GenerateReferenceImage } from '../../services/imageGenerator.js'
import { readProject } from '../../services/fileSystem.js'
import { readArtDesignBoard, saveArtDesignVersion } from '../../services/artDesignStore.js'
import { getAssetEntity } from '../../services/assetCatalogDb.js'
import type { GenerateImageBody } from '../../types/index.js'
import type { TaskWorkerHandler } from '../worker.js'

interface ArtImageTaskPayload {
  projectId: string
  itemId: string
  body: GenerateImageBody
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

function appendViewLabelInstruction(prompt: string, type: string) {
  if (type === 'character') {
    return [
      prompt,
      '',
      '【视图文字标注要求】',
      '这是一张角色多视图设定页。每个独立视图下方必须有清晰中文小标题，至少包含：正视图、侧视图、背视图、近景头像、服饰细节。文字要放在对应视图正下方，像设定图标签一样清楚可读，避免模型把多视图混成同一个姿势。',
    ].join('\n')
  }
  if (type === 'scene') {
    return [
      prompt,
      '',
      '【视图文字标注要求】',
      '这是一张场景多视图设定页。每个独立视图下方必须有清晰中文小标题，至少包含：场景图、鸟瞰图、细节展示、侧向结构图。文字要放在对应视图正下方，像设定图标签一样清楚可读，避免模型把不同角度理解成同一个画面。',
    ].join('\n')
  }
  return [
    prompt,
    '',
    '【视图文字标注要求】',
    '这是一张道具多视图设定页。每个独立视图下方必须有清晰中文小标题，至少包含：正视图、侧视图、背视图、细节展示。文字要放在对应视图正下方，像设定图标签一样清楚可读，避免模型把三视图混在一起。',
  ].join('\n')
}

export const handleArtImageGenerateTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as ArtImageTaskPayload
  if (!payload?.projectId || !payload?.itemId) throw new Error('无效的美术生成任务参数')

  const board = await readArtDesignBoard(payload.projectId)
  const item = board.items.find((candidate) => candidate.id === payload.itemId)
  if (!item) throw new Error('美术卡片不存在')
  const project = await readProject(payload.projectId)
  const prompt = appendViewLabelInstruction(payload.body.prompt?.trim() || item.prompt, item.type)
  if (!prompt) throw new Error('美术提示词不能为空')
  const references: GenerateReferenceImage[] = []
  if (item.decision === 'new_variant' && item.existing_entity_id) {
    const existing = getAssetEntity(item.existing_entity_id)
    // 中文说明：美术选了具体旧变体时，优先用该变体的图作为身份参考；没有选择时再回退到默认图片。
    const sourceFile = existing?.files.find((file) => file.variant_id === item.existing_variant_id && file.status === 'approved' && file.file_type === 'image')
      ?? existing?.files.find((file) => file.variant_id === existing.default_variant_id && file.status === 'approved' && file.file_type === 'image')
      ?? existing?.files.find((file) => file.status === 'approved' && file.file_type === 'image')
      ?? existing?.files.find((file) => file.file_type === 'image')
    if (sourceFile) {
      const buffer = await fs.readFile(sourceFile.file_path)
      const mime = sourceFile.original_name.toLowerCase().endsWith('.jpg') || sourceFile.original_name.toLowerCase().endsWith('.jpeg')
        ? 'image/jpeg'
        : 'image/png'
      references.push({
        id: sourceFile.id,
        name: existing?.display_name ?? item.name,
        type: item.type,
        mime,
        filename: sourceFile.original_name,
        buffer,
        data_url: `data:${mime};base64,${buffer.toString('base64')}`,
      })
    }
  }

  await reportProgress(20)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  // 中文说明：资产图统一做成 21:9 设定页，方便人物/场景/道具都容纳主图和细节视图。
  const artAssetAspectRatio = '21:9' as const

  // 中文说明：制作现有资产的新变体时自动携带旧图，避免角色换装后脸型和造型完全漂移。
  // 全新资产第一张通常没有参考图。G-2 本身支持文生图首图，只有真正仅支持图生图的模型才需要回退。
  const result = await generateImage({
    prompt,
    width: payload.body.width ?? project.settings.image_width,
    height: payload.body.height ?? project.settings.image_height,
    size: payload.body.size,
    imageSize: payload.body.imageSize,
    aspectRatio: artAssetAspectRatio,
    seed: payload.body.seed,
    steps: payload.body.steps,
    cfg_scale: payload.body.cfg_scale,
    model: references.length > 0 ? payload.body.model : textCapableModel(payload.body.model),
    reference_mode: 'full',
    reference_images: references,
    signal,
  }, `美术资产 ${item.name}`)

  await reportProgress(78)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  // 中文说明：第三方服务的实际像素可能和预估表不同，入库前读取真实宽高，避免审核页显示错误比例。
  const actualImageSize = await sharp(result.buffer).metadata()
    .then((metadata) => ({ width: metadata.width, height: metadata.height }))
    .catch((): { width?: number; height?: number } => ({}))
  const saved = await saveArtDesignVersion(payload.projectId, payload.itemId, result.buffer, {
    model: result.model,
    prompt,
    width: actualImageSize.width ?? result.width,
    height: actualImageSize.height ?? result.height,
  })
  await reportProgress(100, { item_id: item.id, version: saved.version.version })
  return { item_id: item.id, version: saved.version.version }
}
