import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import { config } from '../../config.js'
import { readSystemSettings } from '../../services/systemSettings.js'
import * as fsService from '../../services/fileSystem.js'
import {
  createPlaceholderProvider,
  createRunningHubVideoProvider,
  type GenerateVideoOptions,
  type VideoAspectRatio,
  type VideoGenerateMode,
  type VideoModel,
  type VideoResolution,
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

const VIDEO_INPUT_MAX_PX = 1536

function inferVideoDimensions(aspectRatio: VideoAspectRatio | undefined, resolution: VideoResolution | undefined) {
  const longEdge = resolution === '4k' ? 3840 : resolution === '2k' ? 2560 : resolution === '1080p' || resolution === 'native1080p' ? 1920 : resolution === '480p' ? 854 : 1280
  const shortEdge = resolution === '4k' ? 2160 : resolution === '2k' ? 1440 : resolution === '1080p' || resolution === 'native1080p' ? 1080 : resolution === '480p' ? 480 : 720
  if (aspectRatio === '9:16') return { width: shortEdge, height: longEdge }
  if (aspectRatio === '1:1') return { width: shortEdge, height: shortEdge }
  if (aspectRatio === '4:3') return { width: Math.round(shortEdge * 4 / 3), height: shortEdge }
  if (aspectRatio === '3:4') return { width: shortEdge, height: Math.round(shortEdge * 4 / 3) }
  if (aspectRatio === '2:3') return { width: Math.round(shortEdge * 2 / 3), height: shortEdge }
  if (aspectRatio === '3:2') return { width: longEdge, height: Math.round(longEdge * 2 / 3) }
  if (aspectRatio === '21:9') return { width: longEdge, height: Math.round(longEdge * 9 / 21) }
  return { width: longEdge, height: shortEdge }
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
    runninghub_ltx_23: createRunningHubVideoProvider('runninghub_ltx_23'),
    runninghub_seedance_15_fast: createRunningHubVideoProvider('runninghub_seedance_15_fast'),
    runninghub_seedance_20: createRunningHubVideoProvider('runninghub_seedance_20'),
    runninghub_veo_31_fast: createRunningHubVideoProvider('runninghub_veo_31_fast'),
    runninghub_video_x: createRunningHubVideoProvider('runninghub_video_x'),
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
  const rawBuffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = target.mime ?? IMAGE_MIME_BY_EXT[ext] ?? 'image/png'
  const image = await normalizeVideoInputImage(rawBuffer, mime, target.filename)

  return {
    filename: image.filename,
    mime: image.mime,
    dataUrl: `data:${image.mime};base64,${image.buffer.toString('base64')}`,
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
  const rawBuffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = IMAGE_MIME_BY_EXT[ext] ?? 'image/png'
  const image = await normalizeVideoInputImage(rawBuffer, mime, target.filename)

  return {
    filename: image.filename,
    mime: image.mime,
    dataUrl: `data:${image.mime};base64,${image.buffer.toString('base64')}`,
  }
}

async function loadAssetCatalogFileImage(fileId: string): Promise<VideoProviderImageInput> {
  const target = getAssetFile(fileId)
  if (!target) {
    throw new Error('未找到资产库文件')
  }

  const rawBuffer = await fs.readFile(target.file_path)
  const sourceName = target.original_name || path.basename(target.file_path)
  const ext = path.extname(sourceName).toLowerCase()
  const mime = IMAGE_MIME_BY_EXT[ext] ?? 'image/png'
  const image = await normalizeVideoInputImage(rawBuffer, mime, sourceName)

  return {
    filename: image.filename,
    mime: image.mime,
    dataUrl: `data:${image.mime};base64,${image.buffer.toString('base64')}`,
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

async function normalizeVideoInputImage(buffer: Buffer, mime: string, filename: string) {
  try {
    const metadata = await sharp(buffer).metadata()
    const width = metadata.width ?? VIDEO_INPUT_MAX_PX * 2
    const height = metadata.height ?? VIDEO_INPUT_MAX_PX * 2
    if (width <= VIDEO_INPUT_MAX_PX && height <= VIDEO_INPUT_MAX_PX && mime !== 'image/webp') {
      return { buffer, mime, filename }
    }

    // 中文说明：视频接口先要上传参考图；大图会拖慢上传甚至失败，所以统一压到适合图生视频的尺寸。
    const resized = await sharp(buffer)
      .resize(VIDEO_INPUT_MAX_PX, VIDEO_INPUT_MAX_PX, { fit: 'inside', withoutEnlargement: true })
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
    resolution?: VideoResolution
    seed?: number
  }
}

export const handleVideoGenerateTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as VideoGenerateTaskPayload
  if (!payload?.projectId || !payload?.shotId) {
    throw new Error('无效的视频生成任务参数')
  }
  const runtimeSettings = readSystemSettings().runtime
  if (!runtimeSettings.video_enabled) {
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
  const savedVideoMaterials = [startSource, ...(payload.body.materials ?? [])]

  await reportProgress(20)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const provider = runtimeSettings.video_placeholder
    ? createPlaceholderProvider({ provider: payload.body.model })
    : createProviderMap()[payload.body.model]
  if (!provider) {
    throw new Error(`不支持的视频模型：${payload.body.model}`)
  }

  const options: GenerateVideoOptions = {
    model: payload.body.model,
    mode: payload.body.mode,
    prompt: payload.body.prompt ?? shot.prompt,
    startImage,
    endImage,
    referenceImages: extraImages,
    duration: payload.body.duration,
    aspectRatio: payload.body.aspect_ratio,
    resolution: payload.body.resolution,
    seed: payload.body.seed,
    signal,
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
  // 中文说明：RunningHub 查询结果不一定带宽高，这里按用户选择的分辨率补齐版本元数据。
  const fallbackSize = inferVideoDimensions(options.aspectRatio, options.resolution)

  await fsService.updateShot(payload.projectId, payload.shotId, {
    generation_context: {
      image: {
        materials: shot.generation_context?.image.materials ?? [],
      },
      video: {
        prompt: payload.body.prompt ?? shot.generation_context?.video.prompt ?? '',
        start: startSource,
        end: payload.body.mode === 'first-last-frame' ? endSource : undefined,
        // 中文说明：新视频模型使用“全局参考图”，保存时把第一张主参考图也放回 materials，刷新页面后不会丢。
        materials: savedVideoMaterials,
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
