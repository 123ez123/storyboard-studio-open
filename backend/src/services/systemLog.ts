import fs from 'fs'
import path from 'path'
import type { FastifyRequest } from 'fastify'
import { currentAuthUser } from './authRequest.js'
import { broadcastLog } from './logStream.js'
import type { AuthUser } from './authDb.js'

export type SystemLogLevel = 'info' | 'warn' | 'error'
export type SystemLogCategory = 'auth' | 'user' | 'shot' | 'task' | 'generation' | 'review' | 'permission' | 'backup' | 'asset' | 'system'
export type SystemLogResult = 'success' | 'failed' | 'blocked' | 'running'

export interface SystemLogRecord {
  id: string
  created_at: string
  level: SystemLogLevel
  category: SystemLogCategory
  action: string
  result: SystemLogResult
  message: string
  cn_message: string
  raw_error?: string
  user_id?: string
  user_name?: string
  user_role?: AuthUser['role']
  project_id?: string
  shot_id?: string
  task_id?: string
  method?: string
  url?: string
  status_code?: number
  detail?: Record<string, unknown>
}

type CreateSystemLogInput = Omit<SystemLogRecord, 'id' | 'created_at' | 'cn_message' | 'raw_error'> & {
  cn_message?: string
  raw_error?: unknown
  request?: FastifyRequest
  user?: AuthUser | null
}

export interface ListSystemLogsQuery {
  limit?: number
  level?: SystemLogLevel | 'all'
  category?: SystemLogCategory | 'all'
  q?: string
}

const MAX_LOG_FILE_LINES = 5000

function logDir() {
  return path.join(process.cwd(), 'logs')
}

function logFilePath() {
  return path.join(logDir(), 'system-events.jsonl')
}

function compactWhitespace(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}

function safeString(value: unknown) {
  if (value instanceof Error) return compactWhitespace(`${value.name}: ${value.message}\n${value.stack ?? ''}`)
  if (typeof value === 'string') return compactWhitespace(value)
  try {
    return compactWhitespace(JSON.stringify(value))
  } catch {
    return String(value)
  }
}

export function explainError(raw: unknown, fallback = '操作失败，请查看原始错误和发生时间') {
  const text = safeString(raw)
  const lower = text.toLowerCase()
  if (!text) return fallback
  if (text.includes('ECONNREFUSED') || lower.includes('connection refused')) return '连接被拒绝：通常是目标服务没有启动，或端口/地址配置不正确。'
  if (text.includes('ETIMEDOUT') || lower.includes('timeout')) return '请求超时：可能是网络不稳定、外部模型服务响应太慢，或任务耗时过长。'
  if (text.includes('ENOSPC')) return '磁盘空间不足：请清理硬盘，或检查项目/素材目录所在磁盘。'
  if (text.includes('EACCES') || text.includes('EPERM')) return '没有文件权限：请检查项目目录、素材目录或日志目录是否允许读写。'
  if (text.includes('ENOENT')) return '文件或目录不存在：可能是项目路径、素材路径、图片文件名丢失或迁移后路径不正确。'
  if (text.includes('401') || lower.includes('unauthorized')) return '登录或授权失败：请检查账号状态、登录信息或 API Key 是否有效。'
  if (text.includes('403') || lower.includes('forbidden')) return '权限不足：当前账号角色不能执行这个操作。'
  if (text.includes('404') || lower.includes('not found')) return '没有找到目标资源：可能是项目、镜头、文件或外部接口地址不存在。'
  if (text.includes('429') || lower.includes('rate limit')) return '请求太频繁或额度受限：请稍后重试，或检查模型服务额度。'
  if (text.includes('500') || lower.includes('internal server error')) return '服务端内部错误：需要查看原始错误和对应操作链路。'
  if (text.includes('API Key') || lower.includes('api key')) return 'API Key 配置异常：请检查后端 .env 里的密钥是否填写、是否过期。'
  if (text.includes('TASK_CANCELLED')) return '任务已被取消：通常是用户主动取消，或服务重启导致任务中断。'
  if (text.includes('SHOT_LOCKED')) return '镜头被别人占用：需要等待对方退出，或由管理员/导演重新分配。'
  if (text.includes('SHOT_LOCK_REQUIRED')) return '镜头没有编辑占用：请先进入精修页获得编辑权限，再执行保存或生成。'
  return fallback
}

function pickUser(input: CreateSystemLogInput) {
  if (input.user !== undefined) return input.user ?? undefined
  if (!input.request) return undefined
  return currentAuthUser(input.request) ?? undefined
}

function formatTime(date = new Date()) {
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}

function normalizeRecord(input: CreateSystemLogInput): SystemLogRecord {
  const user = pickUser(input)
  const rawError = input.raw_error ? safeString(input.raw_error) : undefined
  const cnMessage = input.cn_message ?? (rawError ? explainError(rawError) : input.message)
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created_at: new Date().toISOString(),
    level: input.level,
    category: input.category,
    action: input.action,
    result: input.result,
    message: input.message,
    cn_message: cnMessage,
    raw_error: rawError,
    user_id: user?.id,
    user_name: user?.name,
    user_role: user?.role,
    project_id: input.project_id,
    shot_id: input.shot_id,
    task_id: input.task_id,
    method: input.method ?? input.request?.method,
    url: input.url ?? input.request?.url,
    status_code: input.status_code,
    detail: input.detail,
  }
}

function appendJsonLine(record: SystemLogRecord) {
  try {
    fs.mkdirSync(logDir(), { recursive: true })
    fs.appendFileSync(logFilePath(), `${JSON.stringify(record)}\n`, 'utf-8')
  } catch {
    // 日志不能影响主业务，写入失败时只静默跳过。
  }
}

export function recordSystemLog(input: CreateSystemLogInput) {
  const record = normalizeRecord(input)
  appendJsonLine(record)
  broadcastLog({
    time: formatTime(new Date(record.created_at)),
    level: record.level,
    message: `${record.category}/${record.action} · ${record.message}`,
    detail: record.cn_message,
  })
  return record
}

function parseLogLine(line: string): SystemLogRecord | null {
  try {
    return JSON.parse(line) as SystemLogRecord
  } catch {
    return null
  }
}

export function listSystemLogs(query: ListSystemLogsQuery = {}) {
  try {
    if (!fs.existsSync(logFilePath())) return []
    const limit = Math.min(Math.max(Number(query.limit ?? 300), 1), 1000)
    const lines = fs.readFileSync(logFilePath(), 'utf-8').split('\n').filter(Boolean)
    const records = lines.slice(-MAX_LOG_FILE_LINES).map(parseLogLine).filter((item): item is SystemLogRecord => !!item)
    const q = query.q?.trim().toLowerCase()
    return records
      .reverse()
      .filter((item) => !query.level || query.level === 'all' || item.level === query.level)
      .filter((item) => !query.category || query.category === 'all' || item.category === query.category)
      .filter((item) => {
        if (!q) return true
        return [
          item.message,
          item.cn_message,
          item.raw_error,
          item.user_name,
          item.project_id,
          item.shot_id,
          item.task_id,
          item.url,
        ].some((value) => String(value ?? '').toLowerCase().includes(q))
      })
      .slice(0, limit)
  } catch {
    return []
  }
}
