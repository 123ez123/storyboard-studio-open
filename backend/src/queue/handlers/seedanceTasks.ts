import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import { config } from '../../config.js'
import { generateImage, type GenerateReferenceImage } from '../../services/imageGenerator.js'
import { getAssetFile } from '../../services/assetCatalogDb.js'
import { readProject } from '../../services/fileSystem.js'
import { analyzeSeedanceScript, buildSeedanceReferencePrompt, normalizeSeedancePromptAssetReferences, referencedImageBindingsByPrompt, seedanceCardWithSelectedSlotBindings, validateSeedanceGenerationPreflight } from '../../services/seedanceParser.js'
import {
  readSeedanceBoard,
  loadSeedanceContinuityReferenceImages,
  loadSeedanceLocalReferenceImages,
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
import {
  downloadArkSeedanceFile,
  submitArkSeedanceTask,
  waitArkSeedanceTask,
} from '../../services/arkSeedanceClient.js'
import type { GenerateImageBody, SeedanceCard } from '../../types/index.js'
import type { TaskWorkerHandler, TaskWorkerHandlerContext } from '../worker.js'

const REF_MAX_PX = 1536
const SEEDANCE_GLOBAL_ENDPOINT = '/openapi/v2/rhart-video/sparkvideo-2.0/multimodal-video'
const ARK_SEEDANCE_CNY_PER_1K_TOKENS = 0.028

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

interface ContinuityReferenceImage extends GenerateReferenceImage {
  continuityAlias: string
  continuityMode: string
  continuityNote: string
  sourceTitle: string
  sourceTimeSeconds?: number
}

interface LocalReferenceImage extends GenerateReferenceImage {
  localAlias: string
  localName: string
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

function continuityAlias(mode: string, index: number) {
  return mode === 'first_frame' ? `@首帧参考${index + 1}` : `@参考帧${index + 1}`
}

async function loadContinuityReferenceImages(projectId: string, card: SeedanceCard, prompt = ''): Promise<ContinuityReferenceImage[]> {
  const frames = await loadSeedanceContinuityReferenceImages(projectId, card, (reference, index) => {
    const alias = continuityAlias(reference.mode, index)
    return !prompt || prompt.includes(alias)
  })
  const images: ContinuityReferenceImage[] = []
  for (const item of frames) {
    const alias = continuityAlias(item.reference.mode, item.referenceIndex)
    const normalized = await normalizeImage(item.buffer, item.mime, item.filename)
    images.push({
      id: item.reference.id,
      name: `${item.sourceCard.title} 选定参考帧`,
      type: 'inline',
      mime: normalized.mime,
      filename: normalized.filename,
      buffer: normalized.buffer,
      data_url: `data:${normalized.mime};base64,${normalized.buffer.toString('base64')}`,
      continuityAlias: alias,
      continuityMode: item.reference.mode,
      continuityNote: item.reference.note,
      sourceTitle: item.sourceCard.title,
      sourceTimeSeconds: item.frame.source_time_seconds,
    })
  }
  return images
}

async function loadLocalReferenceImages(projectId: string, card: SeedanceCard, prompt = ''): Promise<LocalReferenceImage[]> {
  const references = await loadSeedanceLocalReferenceImages(projectId, card, prompt)
  const images: LocalReferenceImage[] = []
  for (const reference of references) {
    const normalized = await normalizeImage(reference.buffer, reference.mime, reference.filename)
    images.push({
      id: reference.id,
      name: reference.localName,
      type: 'inline',
      mime: normalized.mime,
      filename: normalized.filename,
      buffer: normalized.buffer,
      data_url: `data:${normalized.mime};base64,${normalized.buffer.toString('base64')}`,
      localAlias: reference.localAlias,
      localName: reference.localName,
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
  const selectedIds = new Set((card.asset_catalog_file_ids ?? []).filter((fileId) => !(card.asset_catalog_excluded_file_ids ?? []).includes(fileId)))
  const imageBindings = card.asset_bindings.filter((binding) => binding.type !== 'audio' && selectedIds.has(binding.file_id))
  const sourceBindings = imageBindings.length
    ? imageBindings
    : card.asset_catalog_file_ids.map((fileId) => ({ file_id: fileId, entity_id: '', name: '', type: 'character' as const, public_url: '' }))
  // 参考图提交顺序必须和 buildSeedanceReferencePrompt 里的 @Image 编号完全一致，否则视频里 @Image N 指向的图片会和 prompt 文字串位。
  const orderedBindings = referencedImageBindingsByPrompt(normalizeSeedancePromptAssetReferences(card.prompt), sourceBindings)
  return orderedBindings
    .map((binding) => binding.file_id)
    .filter((fileId) => {
      const fileType = getAssetFile(fileId)?.file_type
      return fileType === 'image' || fileType === 'reference'
    })
    .filter((fileId, index, source) => source.indexOf(fileId) === index)
    .slice(0, 9)
}

function selectedAudioFileIds(card: SeedanceCard) {
  const selectedIds = new Set((card.asset_catalog_file_ids ?? []).filter((fileId) => !(card.asset_catalog_excluded_file_ids ?? []).includes(fileId)))
  return card.asset_bindings
    .filter((binding) => binding.type === 'audio' && selectedIds.has(binding.file_id))
    .map((binding) => binding.file_id)
    .filter((fileId) => getAssetFile(fileId)?.file_type === 'audio')
    .filter((fileId, index, source) => source.indexOf(fileId) === index)
    .slice(0, 3)
}

async function selectedCard(projectId: string, cardId: string) {
  const board = await readSeedanceBoard(projectId)
  const card = board.cards.find((candidate) => candidate.id === cardId)
  if (!card) throw new Error('SEEDANCE_CARD_NOT_FOUND')
  return card
}

function buildPreviewPrompt(card: SeedanceCard) {
  const seedancePrompt = buildSeedanceReferencePrompt(card)
  return [
    '白色故事板，黑白线稿，红色方向箭头，蓝色中文分镜批注。',
    '画面是专业分镜板预览，不要生成彩色电影成片，不要标题、LOGO、水印。',
    '每个分镜画格下方必须有蓝色中文手写批注：镜头编号、时间段、景别/机位/运镜、动作要点；如果该镜头有角色对白、旁白OS或画外音VO，也要在同一批注区写出“台词/OS/VO：原文”。',
    '台词只作为分镜板下方批注显示，不要做成画面内部字幕、对白气泡或屏幕文字。',
    '如果一个镜头没有台词，只写动作与运镜批注，不要编造台词。',
    '',
    '【Seedance2.0 正式提示词】',
    seedancePrompt,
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

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function shiftImageAliases(prompt: string, offset: number) {
  if (offset <= 0) return prompt
  return prompt.replace(/@Image\s*(\d+)/g, (_match, numberText: string) => `@Image ${Number(numberText) + offset}`)
}

function replaceContinuityAliases(prompt: string, aliasToImage: Map<string, number>) {
  let next = prompt
  for (const [alias, imageIndex] of aliasToImage.entries()) {
    next = next.replace(new RegExp(escapeRegExp(alias), 'g'), `@Image ${imageIndex}`)
  }
  return next
}

function replaceLocalReferenceAliases(prompt: string, aliasToImage: Map<string, number>) {
  let next = prompt
  for (const [alias, imageIndex] of aliasToImage.entries()) {
    const pattern = new RegExp(`(^|[\\s\\n，。；;、：:（(\\[])(` + escapeRegExp(alias) + `)(?=$|[\\s\\n，。；;、：:）)\\],.!?！？])`, 'g')
    next = next.replace(pattern, (_match, prefix: string) => `${prefix}@Image ${imageIndex}`)
  }
  return next
}

function referencedContinuityImages(prompt: string, images: ContinuityReferenceImage[]) {
  return images.filter((image) => prompt.includes(image.continuityAlias))
}

function referencedLocalImages(prompt: string, images: LocalReferenceImage[]) {
  return images.filter((image) => prompt.includes(image.localAlias))
}

function continuityReferenceLines(images: ContinuityReferenceImage[], aliasToImage: Map<string, number>) {
  return images
    .map((image) => {
      const imageIndex = aliasToImage.get(image.continuityAlias)
      if (!imageIndex) return ''
      const timeText = image.sourceTimeSeconds === undefined ? '' : `，截取时间 ${image.sourceTimeSeconds.toFixed(2)}s`
      if (image.continuityMode === 'first_frame') {
        return `@Image ${imageIndex} = ${image.continuityAlias.replace('@', '')}，来自“${image.sourceTitle}”选定截图${timeText}；仅在提示词明确提到该参考图的位置使用。若作为首帧参考，只约束视频第一帧的构图、角色位置、镜头方向、光影和背景空间，不要把该画面套用到整段视频。`
      }
      return `@Image ${imageIndex} = ${image.continuityAlias.replace('@', '')}，来自“${image.sourceTitle}”选定截图${timeText}；仅在提示词明确提到该参考图的镜头中作为${image.continuityMode === 'composition' ? '构图和空间关系' : '光影、色调和氛围'}参考，不要影响整段视频。`
    })
    .filter(Boolean)
}

function localReferenceLines(images: LocalReferenceImage[], aliasToImage: Map<string, number>) {
  return images
    .map((image) => {
      const imageIndex = aliasToImage.get(image.localAlias)
      if (!imageIndex) return ''
      return `@Image ${imageIndex} = ${image.localAlias.replace('@', '')}，来自当前卡片手动拖拽图片；只在提示词明确提到该图片的位置使用，不要自动扩散到整段视频。`
    })
    .filter(Boolean)
}

function orderSeedanceReferenceImages(
  assetReferences: GenerateReferenceImage[],
  localImages: LocalReferenceImage[],
  continuityImages: ContinuityReferenceImage[]
) {
  const firstFrameImages = continuityImages.filter((image) => image.continuityMode === 'first_frame')
  const otherContinuityImages = continuityImages.filter((image) => image.continuityMode !== 'first_frame')
  return [...firstFrameImages, ...assetReferences, ...localImages, ...otherContinuityImages].slice(0, 9)
}

function isContinuityReferenceImage(image: GenerateReferenceImage | ContinuityReferenceImage | LocalReferenceImage): image is ContinuityReferenceImage {
  return 'continuityAlias' in image
}

function isLocalReferenceImage(image: GenerateReferenceImage | ContinuityReferenceImage | LocalReferenceImage): image is LocalReferenceImage {
  return 'localAlias' in image
}

async function generateSeedanceGlobalVideo(
  card: SeedanceCard,
  assetReferences: GenerateReferenceImage[],
  localImages: LocalReferenceImage[],
  continuityImages: ContinuityReferenceImage[],
  audioFileIds: string[],
  signal: AbortSignal,
  reportProgress: TaskWorkerHandlerContext['reportProgress'],
  seed = -1
) {
  const rawBasePrompt = buildSeedanceReferencePrompt(card)
  const usedContinuityImages = referencedContinuityImages(rawBasePrompt, continuityImages)
  const usedLocalImages = referencedLocalImages(rawBasePrompt, localImages)
  const references = orderSeedanceReferenceImages(assetReferences, usedLocalImages, usedContinuityImages)
  const firstFrameOffset = references.filter((image) => 'continuityMode' in image && image.continuityMode === 'first_frame').length
  const aliasToImage = new Map<string, number>()
  const localAliasToImage = new Map<string, number>()
  for (const [index, image] of references.entries()) {
    if (isContinuityReferenceImage(image)) aliasToImage.set(image.continuityAlias, index + 1)
    if (isLocalReferenceImage(image)) localAliasToImage.set(image.localAlias, index + 1)
  }
  const basePrompt = shiftImageAliases(rawBasePrompt, firstFrameOffset)
  const continuityLines = continuityReferenceLines(usedContinuityImages, aliasToImage)
  const localLines = localReferenceLines(usedLocalImages, localAliasToImage)
  const prompt = replaceContinuityAliases(replaceLocalReferenceAliases([
    continuityLines.length ? ['【连续性参考图】', ...continuityLines].join('\n') : '',
    localLines.length ? ['【本卡手动图片】', ...localLines].join('\n') : '',
    basePrompt,
  ].filter(Boolean).join('\n\n'), localAliasToImage), aliasToImage)

  if (config.arkSeedance.provider === 'ark') {
    const audios = await Promise.all(audioFileIds.map(loadAssetAudio))
    await reportProgress(45, { stage: '正在提交官方 Seedance2.0 多模态视频任务' })
    const submitted = await submitArkSeedanceTask({
      prompt,
      images: references.map((image) => ({ mime: image.mime, buffer: image.buffer })),
      audios: audios.map((audio) => ({ mime: audio.mime, buffer: audio.buffer })),
      duration: card.duration,
      resolution: card.resolution,
      ratio: card.aspect_ratio || '16:9',
      seed,
      signal,
    })
    const resolved = await waitArkSeedanceTask(submitted.taskId, {
      signal,
      pollIntervalMs: config.arkSeedance.pollIntervalMs,
      timeoutMs: config.arkSeedance.resolveTimeoutMs,
    })
    await reportProgress(74, { stage: '正在下载官方 Seedance 视频结果', providerTaskId: submitted.taskId })
    const video = await downloadArkSeedanceFile(resolved.resultUrl, signal)
    return {
      buffer: video.buffer,
      mime: video.mime,
      providerJobId: submitted.taskId,
      prompt,
      usageTokens: resolved.usage?.total_tokens,
      estimatedCostCny: estimateArkSeedanceCost(resolved.usage?.total_tokens),
      costNote: `按 ${ARK_SEEDANCE_CNY_PER_1K_TOKENS} 元/千 tokens 估算，实际费用以火山方舟账单为准。`,
      providerModel: config.arkSeedance.model,
      providerResolution: card.resolution,
    }
  }

  const uploaded = await uploadSeedanceReferences(references, signal, reportProgress)
  const uploadedAudio = await uploadSeedanceAudioReferences(audioFileIds, signal, reportProgress)
  const imageUrls = uploaded.map((item) => item.downloadUrl)
  const audioUrls = uploadedAudio.map((item) => item.downloadUrl)
  await reportProgress(45, { stage: '正在提交 Seedance2.0 视频任务' })
  const submitted = await submitRunningHubTask(SEEDANCE_GLOBAL_ENDPOINT, {
    prompt,
    imageUrls,
    videoUrls: [],
    audioUrls,
    resolution: card.resolution,
    ratio: card.aspect_ratio || '16:9',
    duration: String(card.duration),
    realPersonMode: config.runningHub.videoRealPersonMode,
    conversionSlots: ['all'],
    returnLastFrame: false,
    generateAudio: config.runningHub.videoGenerateAudio,
    seed,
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

function estimateArkSeedanceCost(tokens: number | undefined) {
  if (!tokens || !Number.isFinite(tokens)) return undefined
  return Number(((tokens / 1000) * ARK_SEEDANCE_CNY_PER_1K_TOKENS).toFixed(4))
}

export const handleSeedanceExtractTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as SeedanceExtractPayload
  if (!payload?.projectId) throw new Error('无效的 Seedance 拆分任务参数')
  const project = await readProject(payload.projectId)
  const script = payload.script?.trim() || project.script.trim()
  if (!script) throw new Error('当前项目还没有剧本，请先在分镜页录入剧本')

  await reportProgress(12, { stage: '正在提交剧本给 LLM 进行 Seedance 拆分' })
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const board = await analyzeSeedanceScript(project.id, script, async (progress, stage) => {
    await reportProgress(progress, { stage })
  })

  if (signal.aborted) throw new Error('TASK_CANCELLED')
  await reportProgress(84, { stage: '正在保存 Seedance 视频卡片和资产绑定' })
  await writeSeedanceBoard(board)
  await reportProgress(90, { stage: '正在保存 Seedance 工作流报告' })
  await writeSeedanceWorkflowReport(board)
  await reportProgress(100, { stage: '视频卡片已生成', cards: board.cards.length })
  return { cards: board.cards.length }
}

export const handleSeedancePreviewTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as SeedancePreviewPayload
  if (!payload?.projectId || !payload?.cardId) throw new Error('无效的 Seedance 预览任务参数')
  try {
    const card = seedanceCardWithSelectedSlotBindings(await selectedCard(payload.projectId, payload.cardId))
    const preflightIssues = validateSeedanceGenerationPreflight(card, { requireReferenceImage: false })
    const blockingIssues = preflightIssues.filter((issue) => issue.level === 'error')
    if (blockingIssues.length) throw new Error(blockingIssues.slice(0, 3).map((issue) => issue.message).join('\n'))
    const visiblePrompt = buildSeedanceReferencePrompt(card)
    const assetReferences = await Promise.all(selectedImageFileIds(card).map(loadAssetImage))
    const localReferences = await loadLocalReferenceImages(payload.projectId, card, visiblePrompt)
    const references = [...assetReferences, ...localReferences].slice(0, 9)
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
    const card = seedanceCardWithSelectedSlotBindings(await selectedCard(payload.projectId, payload.cardId))
    const preflightIssues = validateSeedanceGenerationPreflight(card)
    const blockingIssues = preflightIssues.filter((issue) => issue.level === 'error')
    if (blockingIssues.length) throw new Error(blockingIssues.slice(0, 3).map((issue) => issue.message).join('\n'))
    const assetReferences = await Promise.all(selectedImageFileIds(card).map(loadAssetImage))
    const visiblePrompt = buildSeedanceReferencePrompt(card)
    const localReferences = await loadLocalReferenceImages(payload.projectId, card, visiblePrompt)
    const continuityImages = await loadContinuityReferenceImages(payload.projectId, card, visiblePrompt)
    const audioFileIds = selectedAudioFileIds(card)
    const references = orderSeedanceReferenceImages(assetReferences, referencedLocalImages(visiblePrompt, localReferences), referencedContinuityImages(visiblePrompt, continuityImages))
    if (!references.length) throw new Error('请至少绑定或 @ 一张可用图片作为 Seedance 参考图')
    await reportProgress(18, {
      stage: `准备上传 ${references.length} 张全局参考图${audioFileIds.length ? `和 ${audioFileIds.length} 个声音参考` : ''}`,
    })
    if (signal.aborted) throw new Error('TASK_CANCELLED')
    const result = await generateSeedanceGlobalVideo(card, assetReferences, localReferences, continuityImages, audioFileIds, signal, reportProgress, payload.seed ?? -1)
    await reportProgress(82, { stage: '正在保存视频结果' })
    const size = inferVideoSize()
    const version = await saveSeedanceVideo(payload.projectId, payload.cardId, result.buffer, {
      mime: result.mime,
      prompt: result.prompt,
      provider_job_id: result.providerJobId,
      duration_ms: card.duration * 1000,
      width: size.width,
      height: size.height,
      usage_tokens: result.usageTokens,
      estimated_cost_cny: result.estimatedCostCny,
      cost_note: result.costNote,
      provider_model: result.providerModel,
      provider_resolution: result.providerResolution,
    })
    await reportProgress(100, { stage: 'Seedance 视频已完成', version })
    return { card_id: card.id, version: version.version }
  } catch (error) {
    const latest = await selectedCard(payload.projectId, payload.cardId).catch(() => null)
    await updateSeedanceCard(payload.projectId, payload.cardId, {
      status: latest?.video_versions.length ? 'video_ready' : 'failed',
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}
