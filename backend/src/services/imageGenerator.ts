import { config } from '../config.js'
import {
  downloadRunningHubFile,
  submitRunningHubTask,
  uploadRunningHubFile,
  waitRunningHubTask,
} from './runningHubClient.js'

type PlatoAspectRatio = '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'
type PlatoReferenceField = 'referenceImages' | 'image'
type PlatoModelKind = 'nano' | 'high' | 'gpt'
type RunningHubImageKind = 'text-x-low' | 'text-x-official' | 'image-resolution' | 'image-g15'

const PLATO_REQUEST_TIMEOUT_MS = 180000
const PLATO_MAX_RETRIES = 2
const PLATO_IMAGE_DOWNLOAD_MAX_RETRIES = 2
const PLATO_REFERENCE_IMAGE_LIMIT = 3
const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504])

export interface GenerateReferenceImage {
  id: string
  name: string
  type: string
  mime: string
  filename: string
  buffer: Buffer
  data_url?: string
}

export interface GenerateOptions {
  prompt: string
  width?: number
  height?: number
  size?: string
  imageSize?: string
  aspectRatio?: PlatoAspectRatio
  seed?: number
  steps?: number
  cfg_scale?: number
  model?: string
  reference_mode?: 'full' | 'light' | 'none'
  reference_images?: GenerateReferenceImage[]
  signal?: AbortSignal
}

export interface GenerateResult {
  buffer: Buffer
  seed: number
  model: string
  width: number
  height: number
  steps: number
}

interface NormalizedPlatoModel {
  requestedModel: string
  apiModel: string
  kind: PlatoModelKind
  referenceField: PlatoReferenceField
  supportsQuality: boolean
}

interface NormalizedRunningHubImageModel {
  requestedModel: string
  apiModel: string
  endpoint: string
  textEndpoint?: string
  kind: RunningHubImageKind
  maxReferenceImages: number
  requiresReference: boolean
}

interface PlatoErrorMeta {
  source: 'plato'
  retryable: boolean
  httpStatus?: number
  attempt?: number
}

class PlatoRequestError extends Error {
  source = 'plato' as const
  retryable: boolean
  httpStatus?: number
  attempt?: number

  constructor(message: string, meta: PlatoErrorMeta, options?: ErrorOptions) {
    super(message, options)
    this.name = 'PlatoRequestError'
    this.retryable = meta.retryable
    this.httpStatus = meta.httpStatus
    this.attempt = meta.attempt
  }
}

const GPT_SIZE_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '1024x1024': { width: 1024, height: 1024 },
  '1536x1024': { width: 1536, height: 1024 },
  '1024x1536': { width: 1024, height: 1536 },
  '2048x2048': { width: 2048, height: 2048 },
  '2048x1152': { width: 2048, height: 1152 },
  '3840x2160': { width: 3840, height: 2160 },
  '2160x3840': { width: 2160, height: 3840 },
}

const RUNNINGHUB_IMAGE_MODELS: Record<string, Omit<NormalizedRunningHubImageModel, 'requestedModel'>> = {
  'rh-image-x': {
    apiModel: 'rh-image-x',
    endpoint: '/openapi/v2/rhart-image-g/text-to-image',
    kind: 'text-x-low',
    maxReferenceImages: 0,
    requiresReference: false,
  },
  'rh-image-x-official': {
    apiModel: 'rh-image-x-official',
    endpoint: '/openapi/v2/rhart-image-x-official/text-to-image',
    kind: 'text-x-official',
    maxReferenceImages: 0,
    requiresReference: false,
  },
  'rh-image-v2': {
    apiModel: 'rh-image-v2',
    endpoint: '/openapi/v2/rhart-image-n-g31-flash/image-to-image',
    kind: 'image-resolution',
    maxReferenceImages: 10,
    requiresReference: true,
  },
  'rh-image-v2-official': {
    apiModel: 'rh-image-v2-official',
    endpoint: '/openapi/v2/rhart-image-n-g31-flash-official/image-to-image',
    kind: 'image-resolution',
    maxReferenceImages: 14,
    requiresReference: true,
  },
  'rh-image-pro': {
    apiModel: 'rh-image-pro',
    endpoint: '/openapi/v2/rhart-image-n-pro/edit',
    kind: 'image-resolution',
    maxReferenceImages: 10,
    requiresReference: true,
  },
  'rh-image-pro-official': {
    apiModel: 'rh-image-pro-official',
    endpoint: '/openapi/v2/rhart-image-n-pro-official/edit',
    kind: 'image-resolution',
    maxReferenceImages: 10,
    requiresReference: true,
  },
  'rh-image-g-2': {
    apiModel: 'rh-image-g-2',
    endpoint: '/openapi/v2/rhart-image-g-2/image-to-image',
    textEndpoint: '/openapi/v2/rhart-image-g-2/text-to-image',
    kind: 'image-resolution',
    maxReferenceImages: 10,
    requiresReference: false,
  },
  'rh-image-g-1.5-official': {
    apiModel: 'rh-image-g-1.5-official',
    endpoint: '/openapi/v2/rhart-image-g-1.5-official/image-to-image',
    kind: 'image-g15',
    maxReferenceImages: 10,
    requiresReference: true,
  },
}

const NANO_IMAGE_SIZE_DIMENSIONS: Record<string, Record<PlatoAspectRatio, { width: number; height: number }>> = {
  '1K': {
    '1:1':  { width: 1024, height: 1024 },
    '2:3':  { width: 1024, height: 1536 },
    '3:2':  { width: 1536, height: 1024 },
    '3:4':  { width: 1152, height: 1536 },
    '4:3':  { width: 1408, height: 1024 },
    '4:5':  { width: 1232, height: 1536 },
    '5:4':  { width: 1536, height: 1232 },
    '9:16': { width: 864,  height: 1536 },
    '16:9': { width: 1536, height: 1024 },
    '21:9': { width: 1536, height: 656  },
  },
  '2K': {
    '1:1':  { width: 2048, height: 2048 },
    '2:3':  { width: 2048, height: 3072 },
    '3:2':  { width: 3072, height: 2048 },
    '3:4':  { width: 2304, height: 3072 },
    '4:3':  { width: 2816, height: 2048 },
    '4:5':  { width: 2464, height: 3072 },
    '5:4':  { width: 3072, height: 2464 },
    '9:16': { width: 1728, height: 3072 },
    '16:9': { width: 3072, height: 2048 },
    '21:9': { width: 3072, height: 1312 },
  },
  '4K': {
    '1:1':  { width: 4096, height: 4096 },
    '2:3':  { width: 4096, height: 6144 },
    '3:2':  { width: 6144, height: 4096 },
    '3:4':  { width: 4608, height: 6144 },
    '4:3':  { width: 5632, height: 4096 },
    '4:5':  { width: 4928, height: 6144 },
    '5:4':  { width: 6144, height: 4928 },
    '9:16': { width: 3456, height: 6144 },
    '16:9': { width: 6144, height: 4096 },
    '21:9': { width: 6144, height: 2624 },
  },
}

export async function generateImage(
  options: GenerateOptions,
  shotLabel = ''
): Promise<GenerateResult> {
  const model = options.model ?? config.image.model

  if (model === 'sd_webui') return generateWithSDWebUI(options, options.signal)
  if (model === 'comfyui') return generateWithComfyUI(options)

  if (isRunningHubImageModel(model)) {
    const requestedModel = model === 'runninghub' ? config.runningHub.imageModel : model
    return generateWithRunningHub(options, normalizeRunningHubImageModel(requestedModel), shotLabel)
  }

  if (isPlatoModel(model)) {
    const requestedModel = model === 'plato_ai' ? config.platoAI.model : model
    return generateWithPlatoAI(options, normalizePlatoModel(requestedModel), shotLabel)
  }

  throw new Error('placeholder')
}

function isRunningHubImageModel(model: string): boolean {
  const normalized = model.trim().toLowerCase()
  return normalized === 'runninghub' || Object.prototype.hasOwnProperty.call(RUNNINGHUB_IMAGE_MODELS, normalized)
}

function normalizeRunningHubImageModel(model: string): NormalizedRunningHubImageModel {
  const normalized = model.trim().toLowerCase()
  const definition = RUNNINGHUB_IMAGE_MODELS[normalized]
  if (!definition) {
    throw new Error(`不支持的 RunningHub 图片模型: ${model}`)
  }
  return {
    requestedModel: model,
    ...definition,
  }
}

function isPlatoModel(model: string): boolean {
  return [
    'plato_ai',
    'nano-banana',
    'nano-banana-pro',
    'nano-banana-pro-2k',
    'nano-banana-pro-4k',
    'nano-banana-2',
    'nano-banana-2-2k',
    'nano-banana-2-4k',
    'h',
    'gpt-image-2',
    'gp-image-2',
    'gp image-2',
    'GP image-2',
    'GPT Image 2',
  ].includes(model)
}

function normalizePlatoModel(model: string): NormalizedPlatoModel {
  const normalized = model.trim().toLowerCase()

  if (
    normalized === 'nano-banana' ||
    normalized === 'nano-banana-pro' ||
    normalized === 'nano-banana-pro-2k' ||
    normalized === 'nano-banana-pro-4k' ||
    normalized === 'nano-banana-2' ||
    normalized === 'nano-banana-2-2k' ||
    normalized === 'nano-banana-2-4k'
  ) {
    return {
      requestedModel: model,
      apiModel: normalized,
      kind: 'nano',
      referenceField: 'referenceImages',
      supportsQuality: false,
    }
  }

  if (normalized === 'h') {
    return {
      requestedModel: model,
      apiModel: 'h',
      kind: 'high',
      referenceField: 'referenceImages',
      supportsQuality: false,
    }
  }

  if (normalized === 'gp-image-2' || normalized === 'gp image-2' || normalized === 'gpt image 2' || normalized === 'gpt-image-2') {
    return {
      requestedModel: model,
      apiModel: 'gpt-image-2',
      kind: 'gpt',
      referenceField: 'image',
      supportsQuality: true,
    }
  }

  throw new Error(`不支持的柏拉图模型: ${model}`)
}

function inferDefaultImageSize(model: NormalizedPlatoModel): string {
  if (model.apiModel.endsWith('-4k')) return '4K'
  if (model.apiModel.endsWith('-2k')) return '2K'
  return '1K'
}

function inferAspectRatio(width: number, height: number): PlatoAspectRatio {
  if (width === height) return '1:1'
  const ratio = width / height
  const candidates: Array<{ value: PlatoAspectRatio; ratio: number }> = [
    { value: '1:1',  ratio: 1 / 1 },
    { value: '2:3',  ratio: 2 / 3 },
    { value: '3:2',  ratio: 3 / 2 },
    { value: '3:4',  ratio: 3 / 4 },
    { value: '4:3',  ratio: 4 / 3 },
    { value: '4:5',  ratio: 4 / 5 },
    { value: '5:4',  ratio: 5 / 4 },
    { value: '9:16', ratio: 9 / 16 },
    { value: '16:9', ratio: 16 / 9 },
    { value: '21:9', ratio: 21 / 9 },
  ]

  return candidates.reduce((best, current) => (
    Math.abs(current.ratio - ratio) < Math.abs(best.ratio - ratio) ? current : best
  )).value
}

function resolveNanoDimensions(imageSize: string, aspectRatio: PlatoAspectRatio) {
  return NANO_IMAGE_SIZE_DIMENSIONS[imageSize]?.[aspectRatio] ?? NANO_IMAGE_SIZE_DIMENSIONS['1K']['16:9']
}

function resolveGptDimensions(size: string, fallbackWidth: number, fallbackHeight: number) {
  return GPT_SIZE_DIMENSIONS[size] ?? { width: fallbackWidth, height: fallbackHeight }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizeErrorDetails(error: unknown) {
  if (!(error instanceof Error)) {
    return { name: 'UnknownError', message: String(error), code: undefined, cause: undefined }
  }

  const cause = error.cause instanceof Error
    ? `${error.cause.name}: ${error.cause.message}`
    : error.cause
      ? String(error.cause)
      : undefined

  return {
    name: error.name,
    message: error.message,
    code: typeof (error as Error & { code?: unknown }).code === 'string'
      ? (error as Error & { code?: string }).code
      : undefined,
    cause,
  }
}

function parseRetryAfterMs(value: string | null) {
  if (!value) return null
  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000
  }
  const retryAt = Date.parse(value)
  if (Number.isNaN(retryAt)) return null
  return Math.max(0, retryAt - Date.now())
}

function computeRetryDelayMs(attempt: number, retryAfterMs?: number) {
  if (typeof retryAfterMs === 'number') {
    return Math.min(retryAfterMs, 30000)
  }
  const base = 1000 * 2 ** (attempt - 1)
  const jitter = Math.floor(Math.random() * 300)
  return Math.min(base + jitter, 10000)
}

function isRetryableFetchError(error: unknown) {
  if (!(error instanceof Error)) return false
  if (error.name === 'AbortError') return false
  const details = normalizeErrorDetails(error)
  return [
    'fetch failed',
    'ECONNRESET',
    'ETIMEDOUT',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_HEADERS_TIMEOUT',
    'UND_ERR_SOCKET',
  ].some((part) => details.message.includes(part) || details.code === part || details.cause?.includes(part))
}

function logPlatoEvent(event: string, payload: Record<string, unknown>) {
  console.log(`[plato.${event}]`, payload)
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, externalSignal?: AbortSignal) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  function onExternalAbort() {
    controller.abort()
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort()
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timeoutId)
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
}

async function requestPlatoJson(body: Record<string, unknown>, meta: {
  model: NormalizedPlatoModel
  shotLabel: string
  referenceCount: number
  signal?: AbortSignal
}) {
  let lastError: Error | null = null

  for (let attempt = 1; attempt <= PLATO_MAX_RETRIES + 1; attempt += 1) {
    if (meta.signal?.aborted) {
      throw new PlatoRequestError('任务已取消', { source: 'plato', retryable: false })
    }

    const startedAt = Date.now()
    try {
      const res = await fetchWithTimeout(`${config.platoAI.baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.platoAI.apiKey}`,
        },
        body: JSON.stringify(body),
      }, PLATO_REQUEST_TIMEOUT_MS, meta.signal)

      const durationMs = Date.now() - startedAt
      if (!res.ok) {
        const errText = await res.text()
        const retryable = RETRYABLE_HTTP_STATUS.has(res.status)
        logPlatoEvent('request_error', {
          attempt,
          durationMs,
          status: res.status,
          retryable,
          model: meta.model.apiModel,
          shotLabel: meta.shotLabel,
          referenceCount: meta.referenceCount,
        })

        const error = new PlatoRequestError(
          `柏拉图AI 请求失败: ${res.status} ${errText}`,
          { source: 'plato', retryable, httpStatus: res.status, attempt }
        )

        if (!retryable || attempt > PLATO_MAX_RETRIES) {
          throw error
        }

        await sleep(computeRetryDelayMs(attempt, parseRetryAfterMs(res.headers.get('retry-after')) ?? undefined))
        lastError = error
        continue
      }

      logPlatoEvent('request_ok', {
        attempt,
        durationMs,
        status: res.status,
        model: meta.model.apiModel,
        shotLabel: meta.shotLabel,
        referenceCount: meta.referenceCount,
      })

      return await res.json() as { data: Array<{ url?: string; b64_json?: string }> }
    } catch (error) {
      const durationMs = Date.now() - startedAt
      if (error instanceof PlatoRequestError) {
        lastError = error
        throw error
      }

      if (error instanceof Error && error.name === 'AbortError') {
        const timeoutError = new PlatoRequestError(
          '柏拉图AI 请求超时（3分钟），请稍后重试',
          { source: 'plato', retryable: true, attempt },
          { cause: error }
        )
        logPlatoEvent('request_timeout', {
          attempt,
          durationMs,
          model: meta.model.apiModel,
          shotLabel: meta.shotLabel,
          referenceCount: meta.referenceCount,
        })
        if (attempt > PLATO_MAX_RETRIES) throw timeoutError
        await sleep(computeRetryDelayMs(attempt))
        lastError = timeoutError
        continue
      }

      const retryable = isRetryableFetchError(error)
      const details = normalizeErrorDetails(error)
      logPlatoEvent('request_fetch_error', {
        attempt,
        durationMs,
        retryable,
        model: meta.model.apiModel,
        shotLabel: meta.shotLabel,
        referenceCount: meta.referenceCount,
        ...details,
      })

      const wrapped = new PlatoRequestError(
        `柏拉图AI 网络错误: ${details.message}`,
        { source: 'plato', retryable, attempt },
        error instanceof Error ? { cause: error } : undefined
      )

      if (!retryable || attempt > PLATO_MAX_RETRIES) {
        throw wrapped
      }

      await sleep(computeRetryDelayMs(attempt))
      lastError = wrapped
    }
  }

  throw lastError ?? new PlatoRequestError('柏拉图AI 请求失败', { source: 'plato', retryable: true })
}

async function requestPlatoMultipart(formData: FormData, meta: {
  model: NormalizedPlatoModel
  shotLabel: string
  referenceCount: number
  signal?: AbortSignal
}) {
  let lastError: Error | null = null

  for (let attempt = 1; attempt <= PLATO_MAX_RETRIES + 1; attempt += 1) {
    if (meta.signal?.aborted) {
      throw new PlatoRequestError('任务已取消', { source: 'plato', retryable: false })
    }

    const startedAt = Date.now()
    try {
      const res = await fetchWithTimeout(`${config.platoAI.baseUrl}/images/edits`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.platoAI.apiKey}`,
        },
        body: formData,
      }, PLATO_REQUEST_TIMEOUT_MS, meta.signal)

      const durationMs = Date.now() - startedAt
      if (!res.ok) {
        const errText = await res.text()
        const retryable = RETRYABLE_HTTP_STATUS.has(res.status)
        logPlatoEvent('request_error', {
          attempt,
          durationMs,
          status: res.status,
          retryable,
          model: meta.model.apiModel,
          shotLabel: meta.shotLabel,
          referenceCount: meta.referenceCount,
          endpoint: '/images/edits',
        })

        const error = new PlatoRequestError(
          `柏拉图AI 请求失败: ${res.status} ${errText}`,
          { source: 'plato', retryable, httpStatus: res.status, attempt }
        )

        if (!retryable || attempt > PLATO_MAX_RETRIES) {
          throw error
        }

        await sleep(computeRetryDelayMs(attempt, parseRetryAfterMs(res.headers.get('retry-after')) ?? undefined))
        lastError = error
        continue
      }

      logPlatoEvent('request_ok', {
        attempt,
        durationMs,
        status: res.status,
        model: meta.model.apiModel,
        shotLabel: meta.shotLabel,
        referenceCount: meta.referenceCount,
        endpoint: '/images/edits',
      })

      return await res.json() as { data: Array<{ url?: string; b64_json?: string }> }
    } catch (error) {
      const durationMs = Date.now() - startedAt
      if (error instanceof PlatoRequestError) {
        lastError = error
        throw error
      }

      if (error instanceof Error && error.name === 'AbortError') {
        const timeoutError = new PlatoRequestError(
          '柏拉图AI 请求超时（3分钟），请稍后重试',
          { source: 'plato', retryable: true, attempt },
          { cause: error }
        )
        logPlatoEvent('request_timeout', {
          attempt,
          durationMs,
          model: meta.model.apiModel,
          shotLabel: meta.shotLabel,
          referenceCount: meta.referenceCount,
          endpoint: '/images/edits',
        })
        if (attempt > PLATO_MAX_RETRIES) throw timeoutError
        await sleep(computeRetryDelayMs(attempt))
        lastError = timeoutError
        continue
      }

      const retryable = isRetryableFetchError(error)
      const details = normalizeErrorDetails(error)
      logPlatoEvent('request_fetch_error', {
        attempt,
        durationMs,
        retryable,
        model: meta.model.apiModel,
        shotLabel: meta.shotLabel,
        referenceCount: meta.referenceCount,
        endpoint: '/images/edits',
        ...details,
      })

      const wrapped = new PlatoRequestError(
        `柏拉图AI 网络错误: ${details.message}`,
        { source: 'plato', retryable, attempt },
        error instanceof Error ? { cause: error } : undefined
      )

      if (!retryable || attempt > PLATO_MAX_RETRIES) {
        throw wrapped
      }

      await sleep(computeRetryDelayMs(attempt))
      lastError = wrapped
    }
  }

  throw lastError ?? new PlatoRequestError('柏拉图AI 请求失败', { source: 'plato', retryable: true })
}

async function downloadGeneratedImage(url: string, meta: {
  model: NormalizedPlatoModel
  shotLabel: string
  signal?: AbortSignal
}) {
  let lastError: Error | null = null

  for (let attempt = 1; attempt <= PLATO_IMAGE_DOWNLOAD_MAX_RETRIES + 1; attempt += 1) {
    if (meta.signal?.aborted) {
      throw new PlatoRequestError('任务已取消', { source: 'plato', retryable: false })
    }

    const startedAt = Date.now()
    try {
      const res = await fetchWithTimeout(url, {}, 60000, meta.signal)
      const durationMs = Date.now() - startedAt
      if (!res.ok) {
        const retryable = RETRYABLE_HTTP_STATUS.has(res.status)
        logPlatoEvent('download_error', {
          attempt,
          durationMs,
          status: res.status,
          retryable,
          model: meta.model.apiModel,
          shotLabel: meta.shotLabel,
        })
        const error = new PlatoRequestError(
          `下载生成图片失败: ${res.status}`,
          { source: 'plato', retryable, httpStatus: res.status, attempt }
        )
        if (!retryable || attempt > PLATO_IMAGE_DOWNLOAD_MAX_RETRIES) {
          throw error
        }
        await sleep(computeRetryDelayMs(attempt, parseRetryAfterMs(res.headers.get('retry-after')) ?? undefined))
        lastError = error
        continue
      }

      logPlatoEvent('download_ok', {
        attempt,
        durationMs,
        status: res.status,
        model: meta.model.apiModel,
        shotLabel: meta.shotLabel,
      })
      return Buffer.from(await res.arrayBuffer())
    } catch (error) {
      if (error instanceof PlatoRequestError) {
        lastError = error
        throw error
      }
      const retryable = isRetryableFetchError(error)
      const details = normalizeErrorDetails(error)
      logPlatoEvent('download_fetch_error', {
        attempt,
        retryable,
        model: meta.model.apiModel,
        shotLabel: meta.shotLabel,
        ...details,
      })
      const wrapped = new PlatoRequestError(
        `下载生成图片失败: ${details.message}`,
        { source: 'plato', retryable, attempt },
        error instanceof Error ? { cause: error } : undefined
      )
      if (!retryable || attempt > PLATO_IMAGE_DOWNLOAD_MAX_RETRIES) {
        throw wrapped
      }
      await sleep(computeRetryDelayMs(attempt))
      lastError = wrapped
    }
  }

  throw lastError ?? new PlatoRequestError('下载生成图片失败', { source: 'plato', retryable: true })
}

export function selectReferenceImages(
  references: NonNullable<GenerateOptions['reference_images']>,
  mode: GenerateOptions['reference_mode']
) {
  if (mode === 'none') return []
  if (mode !== 'light') return references

  const picked: typeof references = []
  const characterRefs = references.filter((item) => item.type === 'character')

  // 中文说明：light 模式最多只传 3 张参考图。多角色镜头里，角色一致性比场景更容易出错，
  // 因此优先保留角色图，避免“提示词里有角色，但实际没有传角色参考图”。
  for (const item of characterRefs) {
    picked.push(item)
    if (picked.length >= PLATO_REFERENCE_IMAGE_LIMIT) return picked
  }

  const secondaryRefs = [
    ...references.filter((item) => item.type === 'scene'),
    ...references.filter((item) => item.type === 'prop'),
    ...references.filter((item) => item.type === 'mark'),
    ...references.filter((item) => item.type !== 'character' && item.type !== 'scene' && item.type !== 'prop' && item.type !== 'mark'),
  ]

  for (const item of secondaryRefs) {
    if (picked.some((existing) => existing.id === item.id)) continue
    picked.push(item)
    if (picked.length >= PLATO_REFERENCE_IMAGE_LIMIT) break
  }

  return picked
}

function buildDataUrlReference(item: GenerateReferenceImage) {
  if (item.data_url) return item.data_url
  return `data:${item.mime};base64,${item.buffer.toString('base64')}`
}

function assertPlatoReferences(model: NormalizedPlatoModel, references: GenerateReferenceImage[]) {
  if ((model.kind === 'nano' || model.kind === 'high') && references.length === 0) {
    throw new PlatoRequestError('缺少可用于参考的图片，无法调用当前柏拉图模型', {
      source: 'plato',
      retryable: false,
    })
  }
}

function normalizeRunningHubResolution(value?: string) {
  const normalized = (value ?? '1k').trim().toLowerCase()
  if (normalized === '2k' || normalized === '4k') return normalized
  return '1k'
}

function mapRunningHubXLowAspectRatio(aspectRatio: PlatoAspectRatio) {
  if (aspectRatio === '1:1') return '960x960'
  if (aspectRatio === '9:16' || aspectRatio === '2:3' || aspectRatio === '3:4' || aspectRatio === '4:5') return '720x1280'
  if (aspectRatio === '16:9' || aspectRatio === '3:2' || aspectRatio === '4:3' || aspectRatio === '5:4' || aspectRatio === '21:9') return '1280x720'
  return '1280x720'
}

function mapRunningHubG15Size(size: string | undefined, aspectRatio: PlatoAspectRatio) {
  if (size === '1024*1024' || size === '1024*1536' || size === '1536*1024') return size
  if (size === '1024x1024') return '1024*1024'
  if (size === '1024x1536') return '1024*1536'
  if (size === '1536x1024') return '1536*1024'
  if (aspectRatio === '9:16' || aspectRatio === '2:3' || aspectRatio === '3:4' || aspectRatio === '4:5') return '1024*1536'
  if (aspectRatio === '1:1') return '1024*1024'
  return '1536*1024'
}

function parseRunningHubSize(size: string, fallbackWidth: number, fallbackHeight: number) {
  const match = size.match(/^(\d+)[x*](\d+)$/)
  if (!match) return { width: fallbackWidth, height: fallbackHeight }
  return { width: Number(match[1]), height: Number(match[2]) }
}

async function uploadRunningHubReferences(
  references: GenerateReferenceImage[],
  model: NormalizedRunningHubImageModel,
  signal?: AbortSignal
) {
  const picked = references.slice(0, model.maxReferenceImages)
  const uploads = []
  for (const ref of picked) {
    uploads.push(await uploadRunningHubFile({
      filename: ref.filename,
      mime: ref.mime,
      buffer: ref.buffer,
      signal,
    }))
  }
  return uploads
}

function buildRunningHubImageBody(input: {
  options: GenerateOptions
  model: NormalizedRunningHubImageModel
  imageUrls: string[]
  aspectRatio: PlatoAspectRatio
}) {
  const prompt = input.options.prompt

  if (input.model.kind === 'text-x-low') {
    return {
      model: 'g-4.2',
      prompt,
      aspectRatio: mapRunningHubXLowAspectRatio(input.aspectRatio),
    }
  }

  if (input.model.kind === 'text-x-official') {
    return {
      prompt,
      aspectRatio: input.aspectRatio,
      outputFormat: 'jpeg',
    }
  }

  if (input.model.kind === 'image-g15') {
    const size = mapRunningHubG15Size(input.options.size, input.aspectRatio)
    return {
      prompt,
      imageUrls: input.imageUrls,
      size,
      quality: 'medium',
      background: 'auto',
    }
  }

  return {
    ...(input.imageUrls.length > 0 ? { imageUrls: input.imageUrls } : {}),
    prompt,
    aspectRatio: input.aspectRatio,
    resolution: normalizeRunningHubResolution(input.options.imageSize),
  }
}

async function generateWithRunningHub(
  options: GenerateOptions,
  model: NormalizedRunningHubImageModel,
  shotLabel: string
): Promise<GenerateResult> {
  const fallbackWidth = options.width ?? 1024
  const fallbackHeight = options.height ?? 576
  const aspectRatio = options.aspectRatio ?? inferAspectRatio(fallbackWidth, fallbackHeight)
  const references = selectReferenceImages(options.reference_images ?? [], options.reference_mode)

  if (model.requiresReference && references.length === 0) {
    throw new Error('缺少可用于 RunningHub 图生图的参考图片')
  }

  // 中文说明：G-2 同时支持文生图和图生图；全新资产不上传参考图，变体和分镜可继续携带资产参考图。
  const uploads = model.maxReferenceImages > 0 && references.length > 0
    ? await uploadRunningHubReferences(references, model, options.signal)
    : []
  const endpoint = uploads.length === 0 && model.textEndpoint
    ? model.textEndpoint
    : model.endpoint
  const body = buildRunningHubImageBody({
    options,
    model,
    imageUrls: uploads.map((item) => item.downloadUrl),
    aspectRatio,
  })

  console.log('[runninghub.image.generate]', {
    model: model.apiModel,
    requestedModel: model.requestedModel,
    shotLabel,
    endpoint,
    referenceCount: uploads.length,
    aspectRatio,
    imageSize: options.imageSize ?? null,
    size: options.size ?? null,
  })

  const submitted = await submitRunningHubTask(endpoint, body, options.signal)
  const resolved = await waitRunningHubTask(submitted.taskId, { signal: options.signal })
  const downloaded = await downloadRunningHubFile(resolved.resultUrl, options.signal)

  let dimensions = { width: fallbackWidth, height: fallbackHeight }
  if (model.kind === 'image-g15') {
    dimensions = parseRunningHubSize(mapRunningHubG15Size(options.size, aspectRatio), fallbackWidth, fallbackHeight)
  } else if (model.kind === 'text-x-low') {
    dimensions = parseRunningHubSize(mapRunningHubXLowAspectRatio(aspectRatio), fallbackWidth, fallbackHeight)
  } else if (model.kind === 'text-x-official') {
    dimensions = resolveNanoDimensions('1K', aspectRatio)
  } else {
    dimensions = resolveNanoDimensions(normalizeRunningHubResolution(options.imageSize).toUpperCase(), aspectRatio)
  }

  return {
    buffer: downloaded.buffer,
    seed: options.seed ?? 0,
    model: model.apiModel,
    width: dimensions.width,
    height: dimensions.height,
    steps: 0,
  }
}

async function generateWithPlatoAI(options: GenerateOptions, model: NormalizedPlatoModel, shotLabel: string): Promise<GenerateResult> {
  const fallbackWidth = options.width ?? 1024
  const fallbackHeight = options.height ?? 576
  const references = selectReferenceImages(options.reference_images ?? [], options.reference_mode)
  assertPlatoReferences(model, references)
  const prompt = options.prompt

  let outputWidth = fallbackWidth
  let outputHeight = fallbackHeight
  let data: { data: Array<{ url?: string; b64_json?: string }> }

  if (model.kind === 'nano') {
    const imageSize = options.imageSize ?? inferDefaultImageSize(model)
    const aspectRatio = options.aspectRatio ?? inferAspectRatio(fallbackWidth, fallbackHeight)
    const dimensions = resolveNanoDimensions(imageSize, aspectRatio)
    outputWidth = dimensions.width
    outputHeight = dimensions.height

    const formData = new FormData()
    formData.append('model', model.apiModel)
    formData.append('prompt', prompt)
    formData.append('response_format', 'url')
    formData.append('aspect_ratio', aspectRatio)
    formData.append('image_size', imageSize)

    for (const item of references) {
      const blob = new Blob([new Uint8Array(item.buffer)], { type: item.mime })
      formData.append('image', blob, item.filename)
    }

    logPlatoEvent('generate', {
      model: model.apiModel,
      requestedModel: model.requestedModel,
      shotLabel,
      endpoint: '/images/edits',
      requestType: 'multipart/form-data',
      referenceField: 'image',
      referenceCount: references.length,
      references: references.map((item) => ({ id: item.id, type: item.type, name: item.name, filename: item.filename })),
      imageSize,
      aspectRatio,
      size: null,
    })

    data = await requestPlatoMultipart(formData, {
      model,
      shotLabel,
      referenceCount: references.length,
      signal: options.signal,
    })
  } else if (model.kind === 'high') {
    const imageSize = options.imageSize ?? inferDefaultImageSize(model)
    const aspectRatio = options.aspectRatio ?? inferAspectRatio(fallbackWidth, fallbackHeight)
    const dimensions = resolveNanoDimensions(imageSize, aspectRatio)
    outputWidth = dimensions.width
    outputHeight = dimensions.height
    const body: Record<string, unknown> = {
      model: model.apiModel,
      prompt,
      imageSize,
      aspectRatio,
      n: 1,
    }
    if (references.length > 0) {
      body[model.referenceField] = references.map((item) => buildDataUrlReference(item))
    }

    logPlatoEvent('generate', {
      model: model.apiModel,
      requestedModel: model.requestedModel,
      shotLabel,
      endpoint: '/images/generations',
      requestType: 'application/json',
      referenceField: references.length > 0 ? model.referenceField : null,
      referenceCount: references.length,
      references: references.map((item) => ({ id: item.id, type: item.type, name: item.name, filename: item.filename })),
      imageSize: body.imageSize ?? null,
      aspectRatio: body.aspectRatio ?? null,
      size: body.size ?? null,
    })

    data = await requestPlatoJson(body, {
      model,
      shotLabel,
      referenceCount: references.length,
      signal: options.signal,
    })
  } else {
    const size = options.size ?? (options.width && options.height ? `${options.width}x${options.height}` : '1024x1024')
    const dimensions = resolveGptDimensions(size, fallbackWidth, fallbackHeight)
    outputWidth = dimensions.width
    outputHeight = dimensions.height

    const formData = new FormData()
    formData.append('model', model.apiModel)
    formData.append('prompt', prompt)
    formData.append('size', size)
    formData.append('response_format', 'url')

    for (const item of references) {
      const blob = new Blob([new Uint8Array(item.buffer)], { type: item.mime })
      formData.append('image', blob, item.filename)
    }

    logPlatoEvent('generate', {
      model: model.apiModel,
      requestedModel: model.requestedModel,
      shotLabel,
      endpoint: '/images/edits',
      requestType: 'multipart/form-data',
      referenceField: 'image',
      referenceCount: references.length,
      references: references.map((item) => ({ id: item.id, type: item.type, name: item.name, filename: item.filename })),
      size,
      aspectRatio: null,
    })

    data = await requestPlatoMultipart(formData, {
      model,
      shotLabel,
      referenceCount: references.length,
      signal: options.signal,
    })
  }

  const item = data.data?.[0]
  if (!item) throw new Error('柏拉图AI 未返回图片数据')

  let buffer: Buffer
  if (item.b64_json) {
    buffer = Buffer.from(item.b64_json, 'base64')
  } else if (item.url) {
    buffer = await downloadGeneratedImage(item.url, { model, shotLabel, signal: options.signal })
  } else {
    throw new Error('柏拉图AI 返回格式异常')
  }

  return { buffer, seed: 0, model: 'plato_ai', width: outputWidth, height: outputHeight, steps: 0 }
}

async function generateWithSDWebUI(options: GenerateOptions, signal?: AbortSignal): Promise<GenerateResult> {
  const width = options.width ?? 1024
  const height = options.height ?? 576
  const steps = options.steps ?? 20
  const seed = options.seed ?? Math.floor(Math.random() * 2 ** 32)

  const payload = {
    prompt: options.prompt,
    width,
    height,
    steps,
    cfg_scale: options.cfg_scale ?? 7,
    seed,
    sampler_name: 'DPM++ 2M Karras',
    reference_images: options.reference_images?.map((item) => buildDataUrlReference(item)) ?? [],
  }

  const res = await fetch(`${config.image.sdWebUIUrl}/sdapi/v1/txt2img`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })

  if (!res.ok) {
    throw new Error(`SD WebUI 请求失败: ${res.status} ${res.statusText}`)
  }

  const data = (await res.json()) as { images: string[]; info: string }
  const buffer = Buffer.from(data.images[0], 'base64')

  let actualSeed = seed
  try {
    const info = JSON.parse(data.info) as { seed: number }
    actualSeed = info.seed
  } catch {}

  return { buffer, seed: actualSeed, model: 'sd_webui', width, height, steps }
}

async function generateWithComfyUI(options: GenerateOptions): Promise<GenerateResult> {
  console.warn('ComfyUI 集成暂未实现')
  throw new Error('ComfyUI 接口暂未实现')
}

export async function inpaintImage(
  _imageBuffer: Buffer,
  _maskBuffer: Buffer,
  _options: GenerateOptions
): Promise<GenerateResult> {
  if (config.image.model !== 'sd_webui') {
    throw new Error('局部重绘需要配置 SD WebUI，请在 .env 中设置 IMAGE_MODEL=sd_webui 和 SD_WEBUI_URL')
  }
  throw new Error('局部重绘接口开发中，请配置 SD WebUI 后使用')
}
