import { config } from '../config.js'

type RunningHubStatus = 'QUEUED' | 'RUNNING' | 'SUCCESS' | 'FAILED'

interface RunningHubResultItem {
  url?: string | null
  outputType?: string | null
  text?: string | null
}

export interface RunningHubTaskResponse {
  taskId: string
  status: RunningHubStatus
  errorCode?: string
  errorMessage?: string
  results?: RunningHubResultItem[] | null
  failedReason?: unknown
  usage?: unknown
}

export interface RunningHubUploadResult {
  type: string
  downloadUrl: string
  fileName: string
  size?: string
}

export interface RunningHubDownloadResult {
  buffer: Buffer
  mime: string
}

interface RunningHubEnvelope<T> {
  code?: number
  message?: string
  msg?: string
  data?: T
}

const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504])

class RunningHubRequestError extends Error {
  retryable: boolean

  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'RunningHubRequestError'
    this.retryable = retryable
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function assertApiKey() {
  if (!config.runningHub.apiKey) {
    throw new Error('未配置 RunningHub API Key，请在 backend/.env 中设置 RUNNINGHUB_API_KEY')
  }
}

function runningHubUrl(pathname: string) {
  return `${config.runningHub.baseUrl.replace(/\/$/, '')}${pathname.startsWith('/') ? pathname : `/${pathname}`}`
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
  return String(record.errorMessage || record.message || record.msg || record.error || fallback)
}

function isNonRetryableRunningHubError(message: string) {
  const normalized = message.toLowerCase()
  return [
    'access denied',
    'api key',
    'apikey',
    'unauthorized',
    'forbidden',
    'insufficient',
    'balance',
    'quota',
    '余额',
    '额度',
    '权限',
    '无权',
    '拒绝',
    '密钥',
    '企业级',
  ].some((part) => normalized.includes(part.toLowerCase()))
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
    throw new RunningHubRequestError(`RunningHub 请求失败: ${response.status} ${detail}`, retryable)
  }

  return payload as T
}

async function requestJson<T>(pathname: string, body: unknown, signal?: AbortSignal, timeoutMs = 120000): Promise<T> {
  assertApiKey()
  const response = await withTimeout(fetch(runningHubUrl(pathname), {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${config.runningHub.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: mergeAbortSignals(signal, timeoutMs),
  }), timeoutMs + 1000, 'RunningHub 请求超时，请稍后重试或检查接口参数')
  return parseJsonResponse<T>(response, 'RunningHub 请求失败')
}

export async function uploadRunningHubFile(input: {
  filename: string
  mime: string
  buffer: Buffer
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<RunningHubUploadResult> {
  assertApiKey()
  const formData = new FormData()
  const blob = new Blob([new Uint8Array(input.buffer)], { type: input.mime })
  formData.append('file', blob, input.filename)

  // 中文说明：RunningHub 标准模型不能直接吃本地 Buffer，必须先上传拿到临时 download_url。
  const response = await withTimeout(fetch(runningHubUrl('/openapi/v2/media/upload/binary'), {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${config.runningHub.apiKey}`,
    },
    body: formData,
    signal: mergeAbortSignals(input.signal, input.timeoutMs ?? 120000),
  }), (input.timeoutMs ?? 120000) + 1000, 'RunningHub 文件上传超时，请稍后重试')

  const payload = await parseJsonResponse<RunningHubEnvelope<{
    type?: string
    download_url?: string
    downloadUrl?: string
    fileName?: string
    filename?: string
    size?: string
  }>>(response, 'RunningHub 文件上传失败')

  if (payload.code !== undefined && payload.code !== 0 && payload.code !== 200) {
    throw new Error(`RunningHub 文件上传失败: ${payload.message || payload.msg || payload.code}`)
  }

  const data = payload.data
  const downloadUrl = data?.download_url ?? data?.downloadUrl
  const fileName = data?.fileName ?? data?.filename
  if (!downloadUrl || !fileName) {
    throw new Error('RunningHub 文件上传成功但未返回 download_url 或 fileName')
  }

  return {
    type: data?.type ?? 'file',
    downloadUrl,
    fileName,
    size: data?.size,
  }
}

export async function submitRunningHubTask(
  endpoint: string,
  body: Record<string, unknown>,
  signal?: AbortSignal
) {
  const payload = await requestJson<RunningHubTaskResponse>(endpoint, body, signal)
  if (payload.errorCode || payload.status === 'FAILED') {
    const detail = payload.errorMessage || payload.errorCode || '未知错误'
    throw new RunningHubRequestError(`RunningHub 任务提交失败: ${detail}`, !isNonRetryableRunningHubError(detail))
  }
  if (!payload.taskId) {
    throw new Error('RunningHub 未返回 taskId')
  }
  return payload
}

export async function queryRunningHubTask(taskId: string, signal?: AbortSignal) {
  return requestJson<RunningHubTaskResponse>('/openapi/v2/query', { taskId }, signal)
}

export async function waitRunningHubTask(taskId: string, options: {
  signal?: AbortSignal
  pollIntervalMs?: number
  timeoutMs?: number
}) {
  const startedAt = Date.now()
  const pollIntervalMs = options.pollIntervalMs ?? config.runningHub.pollIntervalMs
  const timeoutMs = options.timeoutMs ?? config.runningHub.resolveTimeoutMs

  while (Date.now() - startedAt < timeoutMs) {
    if (options.signal?.aborted) throw new Error('TASK_CANCELLED')
    const payload = await queryRunningHubTask(taskId, options.signal)

    // 中文说明：标准模型是异步任务，这里统一把 QUEUED/RUNNING 轮询到 SUCCESS/FAILED。
    if (payload.status === 'FAILED') {
      const detail = payload.errorMessage || JSON.stringify(payload.failedReason ?? {})
      throw new RunningHubRequestError(`RunningHub 任务失败: ${detail}`, !isNonRetryableRunningHubError(detail))
    }

    if (payload.status === 'SUCCESS') {
      const resultUrl = payload.results?.find((item) => item.url)?.url
      if (!resultUrl) {
        throw new Error('RunningHub 任务已完成但没有返回结果 URL')
      }
      return { ...payload, resultUrl }
    }

    await sleep(pollIntervalMs)
  }

  throw new Error('RunningHub 任务超时，请稍后重试或到平台后台查看任务状态')
}

export async function downloadRunningHubFile(url: string, signal?: AbortSignal): Promise<RunningHubDownloadResult> {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`下载 RunningHub 结果失败: ${response.status}`)
  }
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    mime: response.headers.get('content-type') ?? 'application/octet-stream',
  }
}
