import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import { config } from '../../config.js'
import { generateImage, type GenerateReferenceImage } from '../../services/imageGenerator.js'
import { getAssetFile } from '../../services/assetCatalogDb.js'
import { readProject } from '../../services/fileSystem.js'
import { analyzeSeedanceScript, bindSeedanceCardAssets, buildSeedanceReferencePrompt } from '../../services/seedanceParser.js'
import {
  readSeedanceBoard,
  loadSeedanceContinuityReferenceImages,
  saveSeedancePreview,
  saveSeedanceVideo,
  updateSeedanceCard,
  writeSeedanceBoard,
  writeSeedanceWorkflowReport,
} from '../../services/seedanceStore.js'
import {
  downloadRunningHubFile,
  submitRunningHubTask,
  uploadRunningHubFile,
  waitRunningHubTask,
} from '../../services/runningHubClient.js'
import type { GenerateImageBody, SeedanceCard } from '../../types/index.js'
import type { TaskWorkerHandler, TaskWorkerHandlerContext } from '../worker.js'

const REF_MAX_PX = 1536
const SEEDANCE_GLOBAL_ENDPOINT = '/openapi/v2/rhart-video/sparkvideo-2.0/multimodal-video'

interface SeedanceExtractPayload {
  projectId: string
  script?: string
}

interface SeedancePreviewPayload {
  projectId: string
  cardId: string
  body?: GenerateImageBody
}

interface SeedanceVideoPayload {
  projectId: string
  cardId: string
  seed?: number
}

function imageMimeByExt(filename: string) {
  const ext = path.extname(filename).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  return 'image/png'
}

function audioMimeByExt(filename: string) {
  const ext = path.extname(filename).toLowerCase()
  if (ext === '.wav') return 'audio/wav'
  if (ext === '.m4a') return 'audio/mp4'
  if (ext === '.aac') return 'audio/aac'
  if (ext === '.ogg') return 'audio/ogg'
  if (ext === '.flac') return 'audio/flac'
  return 'audio/mpeg'
}

async function normalizeImage(buffer: Buffer, mime: string, filename: string) {
  try {
    const metadata = await sharp(buffer).metadata()
    const width = metadata.width ?? REF_MAX_PX * 2
    const height = metadata.height ?? REF_MAX_PX * 2
    if (width <= REF_MAX_PX && height <= REF_MAX_PX && mime !== 'image/webp') {
      return { buffer, mime, filename }
    }
    const resized = await sharp(buffer)
      .resize(REF_MAX_PX, REF_MAX_PX, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer()
    return {
      buffer: resized,
      mime: 'image/jpeg',
      filename: filename.replace(/\.[^.]+$/, '') + '.jpg',
    }
  } catch {
    return { buffer, mime, filename }
  }
}

async function loadAssetImage(fileId: string): Promise<GenerateReferenceImage> {
  const file = getAssetFile(fileId)
  if (!file) throw new Error('未找到资产库图片')
  if (file.file_type !== 'image' && file.file_type !== 'reference') throw new Error('资产不是图片，不能作为画面参考')
  const rawBuffer = await fs.readFile(file.file_path)
  const normalized = await normalizeImage(rawBuffer, imageMimeByExt(file.original_name), file.original_name)
  return {
    id: file.id,
    name: file.display_name || file.original_name,
    type: 'asset-catalog-file',
    mime: normalized.mime,
    filename: normalized.filename,
    buffer: normalized.buffer,
    data_url: `data:${normalized.mime};base64,${normalized.buffer.toString('base64')}`,
  }
}

async function loadContinuityReferenceImages(projectId: string, card: SeedanceCard): Promise<GenerateReferenceImage[]> {
  const frames = await loadSeedanceContinuityReferenceImages(projectId, card)
  const images: GenerateReferenceImage[] = []
  for (const item of frames) {
    const normalized = await normalizeImage(item.buffer, item.mime, item.filename)
    images.push({
      id: item.reference.id,
      name: `${item.sourceCard.title} 选定参考帧`,
      type: 'inline',
      mime: normalized.mime,
      filename: normalized.filename,
      buffer: normalized.buffer,
      data_url: `data:${normalized.mime};base64,${normalized.buffer.toString('base64')}`,
    })
  }
  return images
}

async function loadAssetAudio(fileId: string) {
  const file = getAssetFile(fileId)
  if (!file) throw new Error('未找到声音资产')
  if (file.file_type !== 'audio') throw new Error('资产不是声音文件，不能作为声音参考')
  return {
    id: file.id,
    filename: file.original_name,
    mime: audioMimeByExt(file.original_name),
    buffer: await fs.readFile(file.file_path),
  }
}

function selectedImageFileIds(card: SeedanceCard) {
  return card.asset_catalog_file_ids
    // 中文说明：Seedance 的画面参考既包括正式资产图，也包括用户放进“参考图/关键帧”的图片。
    .filter((fileId) => {
      const fileType = getAssetFile(fileId)?.file_type
      return fileType === 'image' || fileType === 'reference'
    })
    .slice(0, 9)
}

function selectedAudioFileIds(card: SeedanceCard) {
  return card.asset_catalog_file_ids
    .filter((fileId) => getAssetFile(fileId)?.file_type === 'audio')
    .slice(0, 3)
}

async function selectedCard(projectId: string, cardId: string) {
  const board = await readSeedanceBoard(projectId)
  const card = board.cards.find((candidate) => candidate.id === cardId)
  if (!card) throw new Error('SEEDANCE_CARD_NOT_FOUND')
  return card
}

async function refreshCardBindings(projectId: string, card: SeedanceCard) {
  const binding = bindSeedanceCardAssets(card)
  return updateSeedanceCard(projectId, card.id, binding)
}

function buildPreviewPrompt(card: SeedanceCard) {
  const seedancePrompt = buildSeedanceReferencePrompt(card)
  // 中文说明：预览图只是给最终 Seedance 提示词套一层“黑白故事板”外观，里面的主提示词不改写。
  return [
    '白色故事板，线条极简，简笔画，黑边框、红墨方向箭头、蓝色中文运镜批注。文字只需要运镜描述，不需要其他内容。',
    '画面应该是一格一格的黑白故事板背景，像专业分镜板；每一个小分镜格都必须是标准16:9横向画幅，所有小格宽高比统一为16:9，禁止正方形小格、竖版小格、任意拉伸小格。',
    '整张预览图可以排成多行多列，但每个独立分镜框内部必须保持16:9比例，黑色边框清晰，格子之间留白均匀。',
    '不要生成彩色电影成片，不要对白、标题、LOGO、水印。',
    '',
    '【seedance2.0】提示词：',
    seedancePrompt,
    '',
    '风格：分镜故事板 —— 黑白线条、线条极简，简笔画，像素风格，红墨方向箭头、蓝色中文运镜批注。',
  ].join('\n')
}

async function readImageSize(buffer: Buffer) {
  try {
    const metadata = await sharp(buffer).metadata()
    return { width: metadata.width, height: metadata.height }
  } catch {
    return {}
  }
}

function inferVideoSize() {
  return { width: 1280, height: 720 }
}

async function uploadSeedanceReferences(
  references: GenerateReferenceImage[],
  signal: AbortSignal,
  reportProgress: TaskWorkerHandlerContext['reportProgress']
) {
  const uploaded = []
  const picked = references.slice(0, 9)
  for (let index = 0; index < picked.length; index += 1) {
    const image = picked[index]
    await reportProgress(18 + Math.round((index / Math.max(picked.length, 1)) * 22), {
      stage: `正在上传全局参考图 ${index + 1}/${picked.length}`,
    })
    uploaded.push(await uploadRunningHubFile({
      filename: image.filename,
      mime: image.mime,
      buffer: image.buffer,
      signal,
      timeoutMs: 120000,
    }))
  }
  return uploaded
}

async function uploadSeedanceAudioReferences(
  audioFileIds: string[],
  signal: AbortSignal,
  reportProgress: TaskWorkerHandlerContext['reportProgress']
) {
  const uploaded = []
  for (let index = 0; index < audioFileIds.length; index += 1) {
    const audio = await loadAssetAudio(audioFileIds[index])
    await reportProgress(40 + Math.round((index / Math.max(audioFileIds.length, 1)) * 5), {
      stage: `正在上传声音参考 ${index + 1}/${audioFileIds.length}`,
    })
    uploaded.push(await uploadRunningHubFile({
      filename: audio.filename,
      mime: audio.mime,
      buffer: audio.buffer,
      signal,
      timeoutMs: 120000,
    }))
  }
  return uploaded
}

function buildContinuityPrompt(card: SeedanceCard, existingPrompt = '') {
  if (!card.continuity_references.length) return ''
  const lines = card.continuity_references
    // 中文说明：前端引用参考帧时已经会把说明写进卡片提示词，这里只补充缺失的说明，避免提交给模型时重复强调。
    .map((reference) => reference.note)
    .filter((note) => !existingPrompt.includes(note))
    .map((note, index) => `${index + 1}. ${note}`)
    .filter(Boolean)
  if (!lines.length) return ''
  return ['【连续性参考】', ...lines].join('\n')
}

async function generateSeedanceGlobalVideo(
  card: SeedanceCard,
  references: GenerateReferenceImage[],
  audioFileIds: string[],
  signal: AbortSignal,
  reportProgress: TaskWorkerHandlerContext['reportProgress']
) {
  const uploaded = await uploadSeedanceReferences(references, signal, reportProgress)
  const uploadedAudio = await uploadSeedanceAudioReferences(audioFileIds, signal, reportProgress)
  const imageUrls = uploaded.map((item) => item.downloadUrl)
  const audioUrls = uploadedAudio.map((item) => item.downloadUrl)
  const basePrompt = buildSeedanceReferencePrompt(card)
  const continuityPrompt = buildContinuityPrompt(card, basePrompt)
  const prompt = [basePrompt, continuityPrompt].filter(Boolean).join('\n\n')
  await reportProgress(45, { stage: '正在提交 Seedance2.0 视频任务' })
  const submitted = await submitRunningHubTask(SEEDANCE_GLOBAL_ENDPOINT, {
    prompt,
    imageUrls,
    videoUrls: [],
    audioUrls,
    resolution: card.resolution,
    ratio: 'adaptive',
    duration: String(card.duration),
    realPersonMode: config.runningHub.videoRealPersonMode,
    conversionSlots: ['all'],
    returnLastFrame: false,
    generateAudio: config.runningHub.videoGenerateAudio,
    seed: -1,
  }, signal)

  const resolved = submitted.status === 'SUCCESS' && submitted.results?.find((item) => item.url)?.url
    ? { resultUrl: submitted.results.find((item) => item.url)!.url!, taskId: submitted.taskId }
    : await waitRunningHubTask(submitted.taskId, {
      signal,
      pollIntervalMs: config.runningHub.pollIntervalMs,
      timeoutMs: config.runningHub.resolveTimeoutMs,
    })
  await reportProgress(74, { stage: '正在下载 Seedance 视频结果', providerTaskId: submitted.taskId })
  const video = await downloadRunningHubFile(resolved.resultUrl, signal)
  return {
    buffer: video.buffer,
    mime: video.mime,
    providerJobId: submitted.taskId,
    prompt,
  }
}

export const handleSeedanceExtractTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as SeedanceExtractPayload
  if (!payload?.projectId) throw new Error('无效的 Seedance 拆分任务参数')
  const project = await readProject(payload.projectId)
  const script = payload.script?.trim() || project.script.trim()
  if (!script) throw new Error('当前项目还没有剧本，请先在分镜页录入剧本')

  await reportProgress(12, { stage: '正在提交剧本到 LLM 进行分析' })
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const board = await analyzeSeedanceScript(project.id, script, async (progress, stage) => {
    await reportProgress(progress, { stage })
  })

  if (signal.aborted) throw new Error('TASK_CANCELLED')
  await reportProgress(76, { stage: '正在把最终 Seedance 提示词封装成视频卡片' })
  await reportProgress(84, { stage: '正在匹配资产库图片和 @资产 引用' })
  await writeSeedanceBoard(board)
  await reportProgress(90, { stage: '正在保存 Seedance 工作流 Markdown 报告' })
  // 中文说明：把完整拆解过程落成 Markdown，方便导演核对每一步有没有漏掉。
  await writeSeedanceWorkflowReport(board)
  await reportProgress(100, { stage: '视频卡片已生成', cards: board.cards.length })
  return { cards: board.cards.length }
}

export const handleSeedancePreviewTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as SeedancePreviewPayload
  if (!payload?.projectId || !payload?.cardId) throw new Error('无效的 Seedance 预览任务参数')
  try {
    let card = await selectedCard(payload.projectId, payload.cardId)
    card = await refreshCardBindings(payload.projectId, card) ?? card
    const references = await Promise.all(selectedImageFileIds(card).map(loadAssetImage))
    await reportProgress(25, { stage: '正在整理全局参考图' })
    if (signal.aborted) throw new Error('TASK_CANCELLED')
    const prompt = buildPreviewPrompt(card)
    const result = await generateImage({
      prompt,
      model: payload.body?.model ?? 'rh-image-g-2',
      imageSize: payload.body?.imageSize ?? '2k',
      aspectRatio: '16:9',
      reference_mode: references.length ? 'full' : 'none',
      reference_images: references,
      signal,
    }, `Seedance 预览 ${card.title}`)
    const size = await readImageSize(result.buffer)
    const version = await saveSeedancePreview(payload.projectId, payload.cardId, result.buffer, {
      prompt,
      width: size.width ?? result.width,
      height: size.height ?? result.height,
    })
    await reportProgress(100, { stage: '图片预览已完成', version })
    return { card_id: card.id, version: version.version }
  } catch (error) {
    const latest = await selectedCard(payload.projectId, payload.cardId).catch(() => null)
    await updateSeedanceCard(payload.projectId, payload.cardId, {
      // 中文说明：如果卡片已经有成功视频，后续重做失败不应该把已有成果从前端“抹掉”。
      status: latest?.video_versions.length ? 'video_ready' : 'failed',
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

export const handleSeedanceVideoTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as SeedanceVideoPayload
  if (!payload?.projectId || !payload?.cardId) throw new Error('无效的 Seedance 视频任务参数')
  try {
    let card = await selectedCard(payload.projectId, payload.cardId)
    card = await refreshCardBindings(payload.projectId, card) ?? card
    const continuityImages = await loadContinuityReferenceImages(payload.projectId, card)
    const imageFileIds = selectedImageFileIds(card).slice(0, Math.max(0, 9 - continuityImages.length))
    const audioFileIds = selectedAudioFileIds(card)
    const assetReferences = await Promise.all(imageFileIds.map(loadAssetImage))
    const references = [...continuityImages, ...assetReferences].slice(0, 9)
    if (!references.length) throw new Error('请至少绑定一张资产库图片作为全局参考')
    await reportProgress(18, { stage: `准备上传 ${references.length} 张全局参考图${audioFileIds.length ? `和 ${audioFileIds.length} 个声音参考` : ''}` })
    if (signal.aborted) throw new Error('TASK_CANCELLED')
    const result = await generateSeedanceGlobalVideo(card, references, audioFileIds, signal, reportProgress)
    await reportProgress(82, { stage: '正在保存视频结果' })
    const size = inferVideoSize()
    const version = await saveSeedanceVideo(payload.projectId, payload.cardId, result.buffer, {
      mime: result.mime,
      prompt: result.prompt,
      provider_job_id: result.providerJobId,
      duration_ms: card.duration * 1000,
      width: size.width,
      height: size.height,
    })
    await reportProgress(100, { stage: 'Seedance 视频已完成', version })
    return { card_id: card.id, version: version.version }
  } catch (error) {
    const latest = await selectedCard(payload.projectId, payload.cardId).catch(() => null)
    await updateSeedanceCard(payload.projectId, payload.cardId, {
      // 中文说明：如果卡片已经有成功视频，后续重做失败不应该把已有成果从前端“抹掉”。
      status: latest?.video_versions.length ? 'video_ready' : 'failed',
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}
