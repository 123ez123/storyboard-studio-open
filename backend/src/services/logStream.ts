import { EventEmitter } from 'events'
import fs from 'fs'
import path from 'path'

const clients = new Set<(data: string) => void>()

export const logEmitter = new EventEmitter()

export function broadcastLog(entry: LogEntry) {
  const line = formatLogEntry(entry)
  // Push to SSE clients
  for (const send of clients) {
    try { send(line) } catch {}
  }
  // Write to daily log file
  writeToFile(line)
}

export function addLogClient(send: (data: string) => void) {
  clients.add(send)
  return () => clients.delete(send)
}

export interface LogEntry {
  time: string
  level: 'info' | 'warn' | 'error'
  message: string
  detail?: string
}

function formatLogEntry(entry: LogEntry): string {
  const detail = entry.detail ? `  ${entry.detail}` : ''
  return `[${entry.time}] ${entry.level.toUpperCase().padEnd(5)} ${entry.message}${detail}`
}

let currentLogFile = ''
let logStream: fs.WriteStream | null = null

function getLogFilePath(): string {
  const now = new Date()
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return path.join(process.cwd(), 'logs', `${date}.log`)
}

function writeToFile(line: string) {
  try {
    const filePath = getLogFilePath()
    if (filePath !== currentLogFile) {
      if (logStream) logStream.end()
      const dir = path.dirname(filePath)
      fs.mkdirSync(dir, { recursive: true })
      logStream = fs.createWriteStream(filePath, { flags: 'a' })
      currentLogFile = filePath
    }
    if (logStream) logStream.write(line + '\n')
  } catch {}
}
