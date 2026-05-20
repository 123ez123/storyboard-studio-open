import { config } from '../../config.js'
import {
  submitRunningHubTask,
  uploadRunningHubFile,
  waitRunningHubTask,
} from '../runningHubClient.js'
import type { GenerateVideoOptions, VideoProvider, VideoProviderResolvedResult, VideoProviderSubmitResult } from './types.js'

const RUNNINGHUB_VIDEO_ENDPOINTS: Partial<Record<GenerateVideoOptions['model'], string>> = {
  runninghub_seedance: '/openapi/v2/rhart-video/sparkvideo-2.0/image-to-video',
  runninghub_seedance_fast: '/openapi/v2/rhart-video/sparkvideo-2.0-fast/image-to-video',
}

function decodeDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
  if (!match) throw new Error('无效的视频输入图片格式')
  return {
    mime: match[1],
    buffer: Buffer.from(match[2], 'base64'),
  }
}

function normalizeDuration(duration?: number) {
  const value = Math.round(duration ?? 5)
  return String(Math.min(15, Math.max(4, value)))
}

function normalizeRatio(ratio?: GenerateVideoOptions['aspectRatio']) {
  return ratio ?? 'adaptive'
}

function buildResolution() {
  const value = config.runningHub.videoResolution
  if (['480p', '720p', 'native1080p', '1080p', '2k', '4k'].includes(value)) return value
  return '720p'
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

export function createRunningHubVideoProvider(provider: GenerateVideoOptions['model']): VideoProvider {
  return {
    async submit(options: GenerateVideoOptions): Promise<VideoProviderSubmitResult> {
      const endpoint = RUNNINGHUB_VIDEO_ENDPOINTS[provider]
      if (!endpoint) {
        throw new Error(`不支持的 RunningHub 视频模型: ${provider}`)
      }

      const firstFrame = await uploadVideoInput(options.startImage)
      const lastFrame = options.mode === 'first-last-frame' && options.endImage
        ? await uploadVideoInput(options.endImage)
        : null

      // 中文说明：视频也走 RunningHub 异步任务，先上传首帧/尾帧，再提交标准模型任务。
      const payload: Record<string, unknown> = {
        prompt: options.prompt,
        resolution: buildResolution(),
        duration: normalizeDuration(options.duration),
        firstFrameUrl: firstFrame.downloadUrl,
        generateAudio: config.runningHub.videoGenerateAudio,
        ratio: normalizeRatio(options.aspectRatio),
        realPersonMode: config.runningHub.videoRealPersonMode,
        returnLastFrame: false,
        seed: options.seed ?? -1,
      }

      if (lastFrame) {
        payload.lastFrameUrl = lastFrame.downloadUrl
      }
      if (config.runningHub.videoRealPersonMode) {
        payload.conversionSlots = lastFrame ? ['all'] : ['firstFrameUrl']
      }

      const submitted = await submitRunningHubTask(endpoint, payload)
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
