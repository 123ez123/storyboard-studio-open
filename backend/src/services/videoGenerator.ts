import { config } from '../config.js'
import {
  createHttpVideoProvider,
  createPlaceholderProvider,
  createRunningHubVideoProvider,
  type GenerateVideoOptions,
  type GenerateVideoResult,
  type VideoAspectRatio,
  type VideoGenerateMode,
  type VideoModel,
  type VideoProvider,
} from './video-providers/index.js'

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

async function fetchBinary(url: string) {
  if (url.startsWith('data:')) {
    const { mime, buffer } = decodeDataUrl(url)
    return { mime, buffer }
  }

  const response = await fetch(url)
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
  const video = await fetchBinary(resolved.videoUrl)

  const posterSource = resolved.posterUrl
    ? await fetchBinary(resolved.posterUrl)
    : decodeDataUrl(options.startImage.dataUrl)

  const fallbackSize = inferVideoDimensions(options.aspectRatio)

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

export type { GenerateVideoOptions, VideoAspectRatio, VideoGenerateMode, VideoModel } from './video-providers/index.js'
