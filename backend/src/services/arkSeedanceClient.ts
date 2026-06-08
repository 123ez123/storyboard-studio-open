import { config } from '../config.js'

type ArkSeedanceStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | string

interface ArkSeedanceImageContent {
  type: 'image_url'
  image_url: { url: string }
  role: 'reference_image'
}

interface ArkSeedanceAudioContent {
  type: 'audio_url'
  audio_url: { url: string }
  role: 'reference_audio'
}

type ArkSeedanceContent =
  | { type: 'text'; text: string }
  | ArkSeedanceImageContent
  | ArkSeedanceAudioContent

interface ArkSeedanceTaskResponse {
  id?: string
  task_id?: string
  status?: ArkSeedanceStatus
  error?: unknown
  last_error?: unknown
  output?: unknown
  result?: unknown
  content?: unknown
  usage?: {
    completion_tokens?: number
    total_tokens?: number
  }
}

export interface ArkSeedanceMediaInput {
  mime: string
  buffer: Buffer
}

export interface SubmitArkSeedanceInput {
  prompt: string
  images: ArkSeedanceMediaInput[]
  audios: ArkSeedanceMediaInput[]
  duration: number
  resolution?: string
  ratio?: string
  signal?: AbortSignal
  seed?: number
}

export interface ArkSeedanceDownloadResult {
  buffer: Buffer
  mime: string
}

const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504])

class ArkSeedanceRequestError extends Error {
  retryable: boolean

  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'ArkSeedanceRequestError'
    this.retryable = retryable
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function assertApiKey() {
  if (!config.arkSeedance.apiKey) {
    throw new Error('未配置火山方舟 Ark API Key，请在 backend/.env 中设置 ARK_API_KEY')
  }
}

function arkUrl(pathname: string) {
  return `${config.arkSeedance.baseUrl.replace(/\/$/, '')}${pathname.startsWith('/') ? pathname : `/${pathname}`}`
}

function mergeAbortSignals(signal: AbortSignal | undefined, timeoutMs: number) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  if (!signal) return timeoutSignal
  return AbortSignal.any([signal, timeoutSignal])
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function extractErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== 'object') return fallback
  const record = payload as Record<string, unknown>
  const error = record.error || record.last_error
  if (error && typeof error === 'object') {
    const errorRecord = error as Record<string, unknown>
    return String(errorRecord.message || errorRecord.code || fallback)
  }
  return String(record.message || record.msg || record.error || fallback)
}

async function parseJsonResponse<T>(response: Response, fallbackMessage: string): Promise<T> {
  const text = await response.text()
  let payload: unknown = null
  try {
    payload = text ? JSON.parse(text) : null
  } catch {
    payload = text
  }

  if (!response.ok) {
    const retryable = RETRYABLE_HTTP_STATUS.has(response.status)
    const detail = typeof payload === 'string' ? payload : extractErrorMessage(payload, response.statusText)
    throw new ArkSeedanceRequestError(`火山方舟请求失败: ${response.status} ${detail}`, retryable)
  }

  return payload as T
}

function mediaDataUrl(input: ArkSeedanceMediaInput) {
  return `data:${input.mime};base64,${input.buffer.toString('base64')}`
}

function buildContent(input: SubmitArkSeedanceInput): ArkSeedanceContent[] {
  return [
    { type: 'text', text: input.prompt },
    ...input.images.slice(0, 9).map((image): ArkSeedanceImageContent => ({
      type: 'image_url',
      image_url: { url: mediaDataUrl(image) },
      // 中文说明：当前按用户要求固定多模态参考模式，不把外部图强塞成首帧/尾帧。
      role: 'reference_image',
    })),
    ...input.audios.slice(0, 3).map((audio): ArkSeedanceAudioContent => ({
      type: 'audio_url',
      audio_url: { url: mediaDataUrl(audio) },
      role: 'reference_audio',
    })),
  ]
}

async function requestJson<T>(pathname: string, options: {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
} = {}): Promise<T> {
  assertApiKey()
  const timeoutMs = options.timeoutMs ?? 120000
  const response = await withTimeout(fetch(arkUrl(pathname), {
    method: options.method ?? 'GET',
    headers: {
      'Authorization': `Bearer ${config.arkSeedance.apiKey}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: mergeAbortSignals(options.signal, timeoutMs),
  }), timeoutMs + 1000, '火山方舟请求超时，请稍后重试或检查接口参数')
  return parseJsonResponse<T>(response, '火山方舟请求失败')
}

function taskIdFromResponse(payload: ArkSeedanceTaskResponse) {
  return payload.id || payload.task_id
}

function taskFailed(payload: ArkSeedanceTaskResponse) {
  const status = String(payload.status ?? '').toLowerCase()
  return status === 'failed' || status === 'cancelled' || Boolean(payload.error || payload.last_error)
}

function taskSucceeded(payload: ArkSeedanceTaskResponse) {
  const status = String(payload.status ?? '').toLowerCase()
  return status === 'succeeded' || status === 'success' || status === 'completed'
}

function collectUrls(value: unknown, urls: string[] = []) {
  if (!value) return urls
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value)) urls.push(value)
    return urls
  }
  if (Array.isArray(value)) {
    for (const item of value) collectUrls(item, urls)
    return urls
  }
  if (typeof value !== 'object') return urls
  const record = value as Record<string, unknown>
  for (const key of ['url', 'video_url', 'videoUrl', 'output_url', 'outputUrl']) {
    collectUrls(record[key], urls)
  }
  for (const key of ['output', 'result', 'content', 'data', 'items', 'videos']) {
    collectUrls(record[key], urls)
  }
  return urls
}

function resultUrlFromResponse(payload: ArkSeedanceTaskResponse) {
  return collectUrls(payload).find((url) => /\.(mp4|mov|webm)(?:[?#].*)?$/i.test(url)) ?? collectUrls(payload)[0]
}

export async function submitArkSeedanceTask(input: SubmitArkSeedanceInput) {
  const payload = await requestJson<ArkSeedanceTaskResponse>('/contents/generations/tasks', {
    method: 'POST',
    signal: input.signal,
    body: {
      model: config.arkSeedance.model,
      content: buildContent(input),
      resolution: input.resolution || config.arkSeedance.resolution,
      ratio: input.ratio || config.arkSeedance.ratio,
      duration: Math.min(15, Math.max(4, Math.round(input.duration || 5))),
      generate_audio: config.arkSeedance.generateAudio,
      watermark: config.arkSeedance.watermark,
      seed: input.seed ?? -1,
    },
  })
  if (taskFailed(payload)) {
    throw new ArkSeedanceRequestError(`火山方舟任务提交失败: ${extractErrorMessage(payload, '未知错误')}`, false)
  }
  const taskId = taskIdFromResponse(payload)
  if (!taskId) throw new Error('火山方舟未返回任务 ID')
  return { ...payload, taskId }
}

export async function queryArkSeedanceTask(taskId: string, signal?: AbortSignal) {
  return requestJson<ArkSeedanceTaskResponse>(`/contents/generations/tasks/${encodeURIComponent(taskId)}`, {
    method: 'GET',
    signal,
  })
}

export async function waitArkSeedanceTask(taskId: string, options: {
  signal?: AbortSignal
  pollIntervalMs?: number
  timeoutMs?: number
}) {
  const startedAt = Date.now()
  const pollIntervalMs = options.pollIntervalMs ?? config.arkSeedance.pollIntervalMs
  const timeoutMs = options.timeoutMs ?? config.arkSeedance.resolveTimeoutMs

  while (Date.now() - startedAt < timeoutMs) {
    if (options.signal?.aborted) throw new Error('TASK_CANCELLED')
    const payload = await queryArkSeedanceTask(taskId, options.signal)

    if (taskFailed(payload)) {
      throw new ArkSeedanceRequestError(`火山方舟任务失败: ${extractErrorMessage(payload, '未知错误')}`, false)
    }

    if (taskSucceeded(payload)) {
      const resultUrl = resultUrlFromResponse(payload)
      if (!resultUrl) throw new Error('火山方舟任务已完成但没有返回视频 URL')
      return { ...payload, resultUrl }
    }

    await sleep(pollIntervalMs)
  }

  throw new Error('火山方舟任务超时，请稍后重试或到平台后台查看任务状态')
}

export async function downloadArkSeedanceFile(url: string, signal?: AbortSignal): Promise<ArkSeedanceDownloadResult> {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`下载火山方舟视频结果失败: ${response.status}`)
  }
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    mime: response.headers.get('content-type') ?? 'application/octet-stream',
  }
}
