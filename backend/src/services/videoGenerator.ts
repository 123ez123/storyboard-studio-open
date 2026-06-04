import { config } from '../config.js'
import {
  createPlaceholderProvider,
  createRunningHubVideoProvider,
  type GenerateVideoOptions,
  type GenerateVideoResult,
  type VideoAspectRatio,
  type VideoGenerateMode,
  type VideoModel,
  type VideoResolution,
  type VideoProvider,
} from './video-providers/index.js'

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

async function fetchBinary(url: string, signal?: AbortSignal) {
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

export async function generateVideo(options: GenerateVideoOptions): Promise<GenerateVideoResult> {
  if (options.mode === 'first-last-frame' && !options.endImage) {
    throw new Error('首尾帧模式需要尾帧图片')
  }

  const provider = config.video.placeholder
    ? createPlaceholderProvider({ provider: options.model })
    : createProviderMap()[options.model]

  const submission = await provider.submit(options)
  const resolved = await provider.resolve(submission, options)
  const video = await fetchBinary(resolved.videoUrl, options.signal)

  const posterSource = resolved.posterUrl
    ? await fetchBinary(resolved.posterUrl, options.signal)
    : decodeDataUrl(options.startImage.dataUrl)

  const fallbackSize = inferVideoDimensions(options.aspectRatio, options.resolution)

  return {
    buffer: video.buffer,
    mime: video.mime,
    extension: inferExtension(video.mime, resolved.extension),
    posterBuffer: posterSource.buffer,
    posterExtension: inferPosterExtension(posterSource.mime),
    model: options.model,
    provider: resolved.provider,
    providerJobId: resolved.jobId,
    durationMs: resolved.durationMs ?? (options.duration ?? 5) * 1000,
    width: resolved.width ?? fallbackSize.width,
    height: resolved.height ?? fallbackSize.height,
  }
}

export type { GenerateVideoOptions, VideoAspectRatio, VideoGenerateMode, VideoModel, VideoResolution } from './video-providers/index.js'
