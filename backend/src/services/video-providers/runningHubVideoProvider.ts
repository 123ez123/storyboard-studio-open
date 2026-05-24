import { config } from '../../config.js'
import {
  submitRunningHubTask,
  uploadRunningHubFile,
  waitRunningHubTask,
} from '../runningHubClient.js'
import type { GenerateVideoOptions, VideoProvider, VideoProviderResolvedResult, VideoProviderSubmitResult } from './types.js'

const RUNNINGHUB_VIDEO_ENDPOINTS: Partial<Record<GenerateVideoOptions['model'], string>> = {
  runninghub_ltx_23: '/openapi/v2/rhart-video/ltx-2.3/image-to-video',
  runninghub_seedance_15_fast: '/openapi/v2/seedance-v1.5-pro/image-to-video-fast',
  runninghub_seedance_20: '/openapi/v2/rhart-video/sparkvideo-2.0/image-to-video',
  runninghub_veo_31_fast: '/openapi/v2/rhart-video-v3.1-fast/image-to-video',
  runninghub_video_x: '/openapi/v2/rhart-video-g/image-to-video',
}

function decodeDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
  if (!match) throw new Error('无效的视频输入图片格式')
  return {
    mime: match[1],
    buffer: Buffer.from(match[2], 'base64'),
  }
}

function clampDuration(duration: number | undefined, min: number, max: number) {
  const value = Math.round(duration ?? 5)
  return Math.min(max, Math.max(min, value))
}

function normalizeSeedanceRatio(ratio?: GenerateVideoOptions['aspectRatio']) {
  if (ratio === 'adaptive' || ratio === '16:9' || ratio === '4:3' || ratio === '1:1' || ratio === '3:4' || ratio === '9:16' || ratio === '21:9') {
    return ratio
  }
  return 'adaptive'
}

function normalizeSeedanceResolution(resolution?: GenerateVideoOptions['resolution']) {
  return resolution === '1080p' ? '1080p' : '720p'
}

function normalizeSeedance20Resolution(resolution?: GenerateVideoOptions['resolution']) {
  if (resolution === '480p' || resolution === '720p' || resolution === 'native1080p' || resolution === '1080p' || resolution === '2k' || resolution === '4k') {
    return resolution
  }
  return '720p'
}

function normalizeLtxResolutionLabel(resolution?: GenerateVideoOptions['resolution']) {
  if (resolution === '1080p') return '1080p'
  if (resolution === '720p') return '720p'
  return '480p'
}

function normalizeLtxRatioLabel(ratio?: GenerateVideoOptions['aspectRatio']) {
  return ratio === '9:16' ? '9:16' : '16:9'
}

function normalizeVeoRatio(ratio?: GenerateVideoOptions['aspectRatio']) {
  return ratio === '9:16' ? '9:16' : '16:9'
}

function normalizeVeoResolution(resolution?: GenerateVideoOptions['resolution']) {
  if (resolution === '1080p' || resolution === '4k') return resolution
  return '720p'
}

function normalizeVideoXRatio(ratio?: GenerateVideoOptions['aspectRatio']) {
  if (ratio === '2:3' || ratio === '3:2' || ratio === '1:1' || ratio === '16:9' || ratio === '9:16') return ratio
  return '16:9'
}

function normalizeVideoXResolution(resolution?: GenerateVideoOptions['resolution']) {
  return resolution === '720p' ? '720p' : '480p'
}

function buildRunningHubVideoPayload(
  provider: GenerateVideoOptions['model'],
  options: GenerateVideoOptions,
  referenceUrls: string[],
  lastFrameUrl?: string
) {
  const firstFrameUrl = referenceUrls[0]
  if (provider === 'runninghub_ltx_23') {
    // 中文说明：文档里写的是工作流节点字段“98##image”等，但接口实际校验要求标准字段名。
    // 这里按 RunningHub 返回的错误提示改为 imageUrl/prompt/resolution/aspectRatio/duration。
    return {
      imageUrl: firstFrameUrl,
      prompt: options.prompt,
      resolution: normalizeLtxResolutionLabel(options.resolution),
      aspectRatio: normalizeLtxRatioLabel(options.aspectRatio),
      duration: clampDuration(options.duration, 5, 20),
    }
  }

  if (provider === 'runninghub_seedance_20') {
    return {
      prompt: options.prompt,
      resolution: normalizeSeedance20Resolution(options.resolution),
      duration: String(clampDuration(options.duration, 4, 15)),
      firstFrameUrl,
      ...(lastFrameUrl ? { lastFrameUrl } : {}),
      generateAudio: config.runningHub.videoGenerateAudio,
      ratio: normalizeSeedanceRatio(options.aspectRatio),
      realPersonMode: config.runningHub.videoRealPersonMode,
      conversionSlots: ['all'],
      returnLastFrame: false,
      seed: options.seed ?? -1,
    }
  }

  if (provider === 'runninghub_veo_31_fast') {
    return {
      prompt: options.prompt,
      aspectRatio: normalizeVeoRatio(options.aspectRatio),
      imageUrls: referenceUrls.slice(0, 3),
      duration: '8',
      resolution: normalizeVeoResolution(options.resolution),
    }
  }

  if (provider === 'runninghub_video_x') {
    return {
      prompt: options.prompt,
      aspectRatio: normalizeVideoXRatio(options.aspectRatio),
      imageUrls: referenceUrls.slice(0, 7),
      resolution: normalizeVideoXResolution(options.resolution),
      duration: clampDuration(options.duration, 6, 30),
    }
  }

  // 中文说明：Seedance 1.5 Fast 支持首帧和可选尾帧，分辨率/比例/时长都按文档枚举收口。
  const payload: Record<string, unknown> = {
    prompt: options.prompt,
    firstImageUrl: firstFrameUrl,
    aspectRatio: normalizeSeedanceRatio(options.aspectRatio),
    duration: String(clampDuration(options.duration, 4, 12)),
    resolution: normalizeSeedanceResolution(options.resolution),
    generateAudio: config.runningHub.videoGenerateAudio ? 'true' : 'false',
    cameraFixed: 'false',
  }
  if (lastFrameUrl) {
    payload.lastImageUrl = lastFrameUrl
  }
  return payload
}

async function uploadVideoInput(image: GenerateVideoOptions['startImage'], signal?: AbortSignal) {
  const { mime, buffer } = decodeDataUrl(image.dataUrl)
  return uploadRunningHubFile({
    filename: image.filename,
    mime: image.mime || mime,
    buffer,
    signal,
  })
}

function getReferenceLimit(provider: GenerateVideoOptions['model']) {
  if (provider === 'runninghub_veo_31_fast') return 3
  if (provider === 'runninghub_video_x') return 7
  return 1
}

export function createRunningHubVideoProvider(provider: GenerateVideoOptions['model']): VideoProvider {
  return {
    async submit(options: GenerateVideoOptions): Promise<VideoProviderSubmitResult> {
      const endpoint = RUNNINGHUB_VIDEO_ENDPOINTS[provider]
      if (!endpoint) {
        throw new Error(`不支持的 RunningHub 视频模型: ${provider}`)
      }

      const referenceInputs = [options.startImage, ...(options.referenceImages ?? [])].slice(0, getReferenceLimit(provider))
      const uploadedReferences = await Promise.all(referenceInputs.map((image) => uploadVideoInput(image, options.signal)))
      const lastFrame = options.mode === 'first-last-frame' && options.endImage
        ? await uploadVideoInput(options.endImage, options.signal)
        : null

      // 中文说明：视频也走 RunningHub 异步任务。新模型是全局参考图，旧模型仍兼容首帧/尾帧字段。
      const payload = buildRunningHubVideoPayload(
        provider,
        options,
        uploadedReferences.map((item) => item.downloadUrl),
        lastFrame?.downloadUrl,
      )

      const submitted = await submitRunningHubTask(endpoint, payload, options.signal)
      return {
        provider,
        jobId: submitted.taskId,
        status: submitted.status === 'SUCCESS' ? 'completed' : 'processing',
        videoUrl: submitted.results?.find((item) => item.url)?.url ?? undefined,
        mime: 'video/mp4',
        extension: 'mp4',
      }
    },

    async resolve(submission: VideoProviderSubmitResult, _options: GenerateVideoOptions): Promise<VideoProviderResolvedResult> {
      if (submission.status === 'failed') {
        throw new Error(submission.errorMessage ?? 'RunningHub 视频任务失败')
      }
      if (submission.status === 'completed' && submission.videoUrl) {
        return {
          provider,
          jobId: submission.jobId,
          videoUrl: submission.videoUrl,
          mime: submission.mime ?? 'video/mp4',
          extension: submission.extension ?? 'mp4',
        }
      }
      if (!submission.jobId) {
        throw new Error('RunningHub 视频任务未返回 taskId')
      }

      const resolved = await waitRunningHubTask(submission.jobId, {
        signal: _options.signal,
        pollIntervalMs: config.runningHub.pollIntervalMs,
        timeoutMs: config.runningHub.resolveTimeoutMs,
      })

      return {
        provider,
        jobId: submission.jobId,
        videoUrl: resolved.resultUrl,
        mime: 'video/mp4',
        extension: resolved.resultUrl.includes('.webm') ? 'webm' : 'mp4',
      }
    },
  }
}
