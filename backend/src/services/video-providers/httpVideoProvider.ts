import { config } from '../../config.js'
import type { GenerateVideoOptions, VideoProvider, VideoProviderResolvedResult, VideoProviderSubmitResult } from './types.js'

interface HttpVideoProviderOptions {
  provider: GenerateVideoOptions['model']
  baseUrl: string
  apiKey: string
  pollIntervalMs: number
}

interface VendorSubmitResponse {
  id?: string
  job_id?: string
  task_id?: string
  status?: string
  state?: string
  output?: {
    url?: string
    video_url?: string
    cover_url?: string
    poster_url?: string
    duration_ms?: number
    width?: number
    height?: number
    mime?: string
  }
  data?: {
    url?: string
    video_url?: string
    cover_url?: string
    poster_url?: string
    duration_ms?: number
    width?: number
    height?: number
    mime?: string
  }
  error?: string
  message?: string
}

function normalizeStatus(raw?: string): 'processing' | 'completed' | 'failed' {
  const value = (raw ?? '').toLowerCase()
  if (['succeeded', 'success', 'completed', 'done', 'finished'].includes(value)) return 'completed'
  if (['failed', 'error', 'cancelled', 'canceled'].includes(value)) return 'failed'
  return 'processing'
}

function extractOutput(payload: VendorSubmitResponse) {
  return payload.output ?? payload.data ?? {}
}

function getJobId(payload: VendorSubmitResponse) {
  return payload.id ?? payload.job_id ?? payload.task_id
}

function getVideoUrl(payload: VendorSubmitResponse) {
  const output = extractOutput(payload)
  return output.video_url ?? output.url
}

function getPosterUrl(payload: VendorSubmitResponse) {
  const output = extractOutput(payload)
  return output.cover_url ?? output.poster_url
}

function buildPayload(options: GenerateVideoOptions) {
  return {
    model: options.model,
    mode: options.mode,
    prompt: options.prompt,
    duration: options.duration ?? 5,
    aspect_ratio: options.aspectRatio ?? '16:9',
    seed: options.seed,
    start_image: options.startImage.dataUrl,
    end_image: options.endImage?.dataUrl,
  }
}

async function requestJson(url: string, apiKey: string, body?: unknown, method = 'GET') {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(`请求失败: ${response.status} ${text}`)
  }

  return response.json() as Promise<VendorSubmitResponse>
}

export function createHttpVideoProvider({ provider, baseUrl, apiKey, pollIntervalMs }: HttpVideoProviderOptions): VideoProvider {
  return {
    async submit(options: GenerateVideoOptions): Promise<VideoProviderSubmitResult> {
      if (!apiKey) {
        throw new Error(`未配置 ${provider} 的 API Key`)
      }

      const payload = await requestJson(`${baseUrl.replace(/\/$/, '')}/generate`, apiKey, buildPayload(options), 'POST')
      const status = normalizeStatus(payload.status ?? payload.state)
      const output = extractOutput(payload)

      return {
        provider,
        jobId: getJobId(payload),
        status,
        videoUrl: getVideoUrl(payload),
        posterUrl: getPosterUrl(payload),
        mime: output.mime ?? 'video/mp4',
        extension: 'mp4',
        durationMs: output.duration_ms,
        width: output.width,
        height: output.height,
        errorMessage: payload.error ?? payload.message,
      }
    },

    async resolve(submission: VideoProviderSubmitResult, _options: GenerateVideoOptions): Promise<VideoProviderResolvedResult> {
      if (submission.status === 'failed') {
        throw new Error(submission.errorMessage ?? `${provider} 视频任务失败`)
      }

      if (submission.status === 'completed' && submission.videoUrl) {
        return {
          provider,
          jobId: submission.jobId,
          videoUrl: submission.videoUrl,
          posterUrl: submission.posterUrl,
          mime: submission.mime ?? 'video/mp4',
          extension: submission.extension ?? 'mp4',
          durationMs: submission.durationMs,
          width: submission.width,
          height: submission.height,
        }
      }

      if (!submission.jobId) {
        throw new Error(`${provider} 未返回任务 ID`)
      }

      const startedAt = Date.now()
      while (Date.now() - startedAt < config.video.resolveTimeoutMs) {
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
        const payload = await requestJson(`${baseUrl.replace(/\/$/, '')}/tasks/${submission.jobId}`, apiKey)
        const status = normalizeStatus(payload.status ?? payload.state)
        if (status === 'failed') {
          throw new Error(payload.error ?? payload.message ?? `${provider} 视频任务失败`)
        }
        if (status === 'completed') {
          const videoUrl = getVideoUrl(payload)
          if (!videoUrl) {
            throw new Error(`${provider} 已完成但未返回视频地址`)
          }
          const output = extractOutput(payload)
          return {
            provider,
            jobId: submission.jobId,
            videoUrl,
            posterUrl: getPosterUrl(payload),
            mime: output.mime ?? submission.mime ?? 'video/mp4',
            extension: submission.extension ?? 'mp4',
            durationMs: output.duration_ms ?? submission.durationMs,
            width: output.width ?? submission.width,
            height: output.height ?? submission.height,
          }
        }
      }

      throw new Error(`${provider} 视频任务超时，请稍后重试`)
    },
  }
}
