import fs from 'fs/promises'
import path from 'path'
import { config } from '../../config.js'
import * as fsService from '../../services/fileSystem.js'
import {
  createHttpVideoProvider,
  createPlaceholderProvider,
  createRunningHubVideoProvider,
  type GenerateVideoOptions,
  type VideoAspectRatio,
  type VideoGenerateMode,
  type VideoModel,
  type VideoProvider,
} from '../../services/video-providers/index.js'
import type { MaterialSource } from '../../types/index.js'
import type { VideoProviderImageInput } from '../../services/video-providers/types.js'
import type { TaskWorkerHandler } from '../worker.js'
import { getAssetFile } from '../../services/assetCatalogDb.js'

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

function inferVideoDimensions(aspectRatio: VideoAspectRatio | undefined) {
  if (aspectRatio === '9:16') return { width: 720, height: 1280 }
  if (aspectRatio === '1:1') return { width: 1024, height: 1024 }
  if (aspectRatio === '4:3') return { width: 1024, height: 768 }
  if (aspectRatio === '3:4') return { width: 768, height: 1024 }
  if (aspectRatio === '21:9') return { width: 1280, height: 548 }
  return { width: 1280, height: 720 }
}

function decodeDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
  if (!match) throw new Error('无效的视频输入图片格式')
  return {
    mime: match[1],
    buffer: Buffer.from(match[2], 'base64'),
  }
}

function createProviderMap(): Record<VideoModel, VideoProvider> {
  return {
    seedance: createHttpVideoProvider({
      provider: 'seedance',
      baseUrl: config.video.seedanceBaseUrl,
      apiKey: config.video.seedanceApiKey,
      pollIntervalMs: config.video.seedancePollIntervalMs,
    }),
    kling: createHttpVideoProvider({
      provider: 'kling',
      baseUrl: config.video.klingBaseUrl,
      apiKey: config.video.klingApiKey,
      pollIntervalMs: config.video.klingPollIntervalMs,
    }),
    vidu: createHttpVideoProvider({
      provider: 'vidu',
      baseUrl: config.video.viduBaseUrl,
      apiKey: config.video.viduApiKey,
      pollIntervalMs: config.video.viduPollIntervalMs,
    }),
    hailuo: createHttpVideoProvider({
      provider: 'hailuo',
      baseUrl: config.video.hailuoBaseUrl,
      apiKey: config.video.hailuoApiKey,
      pollIntervalMs: config.video.hailuoPollIntervalMs,
    }),
    ltx_studio: createHttpVideoProvider({
      provider: 'ltx_studio',
      baseUrl: config.video.ltxStudioBaseUrl,
      apiKey: config.video.ltxStudioApiKey,
      pollIntervalMs: config.video.ltxStudioPollIntervalMs,
    }),
    runninghub_seedance: createRunningHubVideoProvider('runninghub_seedance'),
    runninghub_seedance_fast: createRunningHubVideoProvider('runninghub_seedance_fast'),
  }
}

async function fetchBinary(url: string, signal: AbortSignal) {
  if (url.startsWith('data:')) {
    const { mime, buffer } = decodeDataUrl(url)
    return { mime, buffer }
  }

  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`下载视频资源失败: ${response.status}`)
  }
  const mime = response.headers.get('content-type') ?? 'application/octet-stream'
  const buffer = Buffer.from(await response.arrayBuffer())
  return { mime, buffer }
}

function inferExtension(mime: string, fallback: 'mp4' | 'webm' = 'mp4') {
  if (mime.includes('webm')) return 'webm'
  if (mime.includes('mp4')) return 'mp4'
  return fallback
}

function inferPosterExtension(mime: string, fallback: 'png' | 'jpg' = 'png') {
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg'
  if (mime.includes('png')) return 'png'
  return fallback
}

async function loadShotVersionImage(projectId: string, shotId: string, version: number): Promise<VideoProviderImageInput> {
  const shot = await fsService.readShot(projectId, shotId)
  const target = shot.versions.find((item) => item.version === version)
  if (!target) {
    throw new Error(`未找到版本 v${version}`)
  }
  if ((target.media_type ?? 'image') !== 'image') {
    throw new Error(`版本 v${version} 不是图片，不能作为视频输入`)
  }

  const filePath = fsService.getMediaPath(projectId, shotId, target.filename)
  const buffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = target.mime ?? IMAGE_MIME_BY_EXT[ext] ?? 'image/png'

  return {
    filename: target.filename,
    mime,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadReferenceAssetImage(_projectId: string, assetId: string): Promise<VideoProviderImageInput> {
  const refsDir = fsService.globalRefsDir()
  const refs = await fsService.readGlobalRefs()
  const target = refs.find((item) => item.id === assetId)
  if (!target) {
    throw new Error('未找到项目资产')
  }

  const filePath = path.join(refsDir, target.filename)
  const buffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = IMAGE_MIME_BY_EXT[ext] ?? 'image/png'

  return {
    filename: target.filename,
    mime,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadAssetCatalogFileImage(fileId: string): Promise<VideoProviderImageInput> {
  const target = getAssetFile(fileId)
  if (!target) {
    throw new Error('未找到资产库文件')
  }

  const buffer = await fs.readFile(target.file_path)
  const ext = path.extname(target.original_name || target.file_path).toLowerCase()
  const mime = IMAGE_MIME_BY_EXT[ext] ?? 'image/png'

  return {
    filename: target.original_name,
    mime,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadMaterialImage(projectId: string, shotId: string, material: MaterialSource) {
  if (material.kind === 'asset') {
    return loadReferenceAssetImage(projectId, material.asset_id)
  }
  if (material.kind === 'asset-catalog-file') {
    return loadAssetCatalogFileImage(material.file_id)
  }
  return loadShotVersionImage(projectId, shotId, material.version)
}

interface VideoGenerateTaskPayload {
  projectId: string
  shotId: string
  body: {
    model: VideoModel
    mode: VideoGenerateMode
    prompt?: string
    start_version?: number
    end_version?: number
    start_material?: MaterialSource
    end_material?: MaterialSource
    materials?: MaterialSource[]
    duration?: number
    aspect_ratio?: VideoAspectRatio
    seed?: number
  }
}

export const handleVideoGenerateTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as VideoGenerateTaskPayload
  if (!payload?.projectId || !payload?.shotId) {
    throw new Error('无效的视频生成任务参数')
  }
  if (!config.video.enabled) {
    throw new Error('视频生成功能未启用')
  }

  const shot = await fsService.readShot(payload.projectId, payload.shotId)
  const startSource = payload.body.start_material
    ?? (payload.body.start_version ? { kind: 'shot-version', version: payload.body.start_version } as MaterialSource : undefined)
  const endSource = payload.body.end_material
    ?? (payload.body.end_version ? { kind: 'shot-version', version: payload.body.end_version } as MaterialSource : undefined)

  if (!startSource) {
    throw new Error('请选择起始素材')
  }

  const startImage = await loadMaterialImage(payload.projectId, payload.shotId, startSource)
  const endImage = payload.body.mode === 'first-last-frame' && endSource
    ? await loadMaterialImage(payload.projectId, payload.shotId, endSource)
    : undefined

  if (payload.body.mode === 'first-last-frame' && !endImage) {
    throw new Error('首尾帧模式需要选择尾帧')
  }

  const extraImages = payload.body.materials?.length
    ? await Promise.all(payload.body.materials.map((item) => loadMaterialImage(payload.projectId, payload.shotId, item)))
    : undefined

  await reportProgress(20)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const provider = config.video.placeholder
    ? createPlaceholderProvider({ provider: payload.body.model })
    : createProviderMap()[payload.body.model]

  const options: GenerateVideoOptions = {
    model: payload.body.model,
    mode: payload.body.mode,
    prompt: payload.body.prompt ?? shot.prompt,
    startImage,
    endImage,
    referenceImages: extraImages,
    duration: payload.body.duration,
    aspectRatio: payload.body.aspect_ratio,
    seed: payload.body.seed,
  }

  const submission = await provider.submit(options)
  await reportProgress(45, { provider_job_id: submission.jobId, provider: submission.provider })
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const resolved = await provider.resolve(submission, options)
  await reportProgress(80, { provider_job_id: resolved.jobId, provider: resolved.provider })
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const video = await fetchBinary(resolved.videoUrl, signal)
  const posterSource = resolved.posterUrl
    ? await fetchBinary(resolved.posterUrl, signal)
    : decodeDataUrl(options.startImage.dataUrl)
  const fallbackSize = inferVideoDimensions(options.aspectRatio)

  await fsService.updateShot(payload.projectId, payload.shotId, {
    generation_context: {
      image: {
        materials: shot.generation_context?.image.materials ?? [],
      },
      video: {
        start: startSource,
        end: payload.body.mode === 'first-last-frame' ? endSource : undefined,
        materials: payload.body.materials ?? shot.generation_context?.video.materials ?? [],
      },
    },
  })

  const version = await fsService.saveMediaVersion(payload.projectId, payload.shotId, video.buffer, {
    extension: inferExtension(video.mime, resolved.extension),
    model: payload.body.model,
    media_type: 'video',
    mime: video.mime,
    posterBuffer: posterSource.buffer,
    posterExtension: inferPosterExtension(posterSource.mime),
    duration_ms: resolved.durationMs ?? (payload.body.duration ?? 5) * 1000,
    provider: resolved.provider,
    provider_job_id: resolved.jobId,
    status: 'completed',
    source: 'generated',
    seed: payload.body.seed,
    width: resolved.width ?? fallbackSize.width,
    height: resolved.height ?? fallbackSize.height,
  })

  const updatedShot = await fsService.readShot(payload.projectId, payload.shotId)
  await reportProgress(100, { version, shot: updatedShot })
  return { version, shot: updatedShot }
}
