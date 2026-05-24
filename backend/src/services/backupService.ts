import fs from 'fs/promises'
import fsSync from 'fs'
import path from 'path'
import { config } from '../config.js'
import { readProject, readAllShots } from './fileSystem.js'
import { getAuthDbPath, replaceAuthDbFromBackup } from './authDb.js'
import type { AuthUser } from './authDb.js'

export type BackupReason =
  | 'manual'
  | 'before_restore'
  | 'project_update'
  | 'project_delete'
  | 'shot_create'
  | 'shot_delete'
  | 'shot_version_delete'
  | 'shot_reorder'
  | 'shot_table_commit'
  | 'shot_assignment'
  | 'shot_review'
  | 'user_management'

export interface BackupMeta {
  id: string
  created_at: string
  reason: BackupReason
  project_id?: string
  project_title?: string
  user_id?: string
  user_name?: string
  user_role?: AuthUser['role']
  note: string
  includes_project: boolean
  includes_auth: boolean
  restorable: boolean
}

const BACKUP_LIMIT_PER_PROJECT = 50

function projectsDir() {
  return config.projectsDir.replace(/\//g, path.sep)
}

function backupsRoot() {
  return path.join(projectsDir(), '.backups')
}

function safePart(value: string | undefined, fallback: string) {
  const cleaned = (value ?? '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9一-鿿_-]/g, '')
    .slice(0, 48)
  return cleaned || fallback
}

function stamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join('-') + '_' + [
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('')
}

async function ensureDir(dirPath: string) {
  await fs.mkdir(dirPath, { recursive: true })
}

function backupDir(id: string) {
  return path.join(backupsRoot(), id)
}

function metaPath(id: string) {
  return path.join(backupDir(id), 'meta.json')
}

function projectBackupDir(id: string, projectId: string) {
  return path.join(backupDir(id), `project-${projectId}`)
}

function authBackupDir(id: string) {
  return path.join(backupDir(id), 'auth')
}

async function pathExists(filePath: string) {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

async function copyIfExists(source: string, target: string) {
  if (!(await pathExists(source))) return false
  await ensureDir(path.dirname(target))
  await fs.copyFile(source, target)
  return true
}

async function writeMeta(meta: BackupMeta) {
  await ensureDir(backupDir(meta.id))
  await fs.writeFile(metaPath(meta.id), JSON.stringify(meta, null, 2), 'utf-8')
}

async function readMeta(id: string): Promise<BackupMeta | null> {
  try {
    return JSON.parse(await fs.readFile(metaPath(id), 'utf-8')) as BackupMeta
  } catch {
    return null
  }
}

async function pruneOldBackups(projectId?: string) {
  if (!projectId) return
  const backups = await listBackups({ projectId, limit: 1000 })
  const overflow = backups.filter((item) => item.reason !== 'before_restore').slice(BACKUP_LIMIT_PER_PROJECT)
  for (const item of overflow) {
    await fs.rm(backupDir(item.id), { recursive: true, force: true })
  }
}

export async function createBackup(input: {
  reason: BackupReason
  projectId?: string
  user?: AuthUser | null
  note?: string
  includeAuth?: boolean
}) {
  await ensureDir(backupsRoot())

  let projectTitle: string | undefined
  const time = new Date()
  const id = `${stamp(time)}__${safePart(input.reason, 'backup')}__${Math.random().toString(36).slice(2, 7)}`

  if (input.projectId) {
    const project = await readProject(input.projectId)
    projectTitle = project.title
    const targetDir = projectBackupDir(id, input.projectId)
    await ensureDir(path.join(targetDir, 'shots'))
    await fs.writeFile(path.join(targetDir, 'project.json'), JSON.stringify(project, null, 2), 'utf-8')

    const shots = await readAllShots(input.projectId)
    for (const shot of shots) {
      await fs.writeFile(path.join(targetDir, 'shots', `${shot.id}.json`), JSON.stringify(shot, null, 2), 'utf-8')
    }
  }

  const includeAuth = input.includeAuth !== false
  if (includeAuth) {
    const authPath = getAuthDbPath()
    const authDir = authBackupDir(id)
    await copyIfExists(authPath, path.join(authDir, path.basename(authPath)))
    await copyIfExists(`${authPath}-wal`, path.join(authDir, `${path.basename(authPath)}-wal`))
    await copyIfExists(`${authPath}-shm`, path.join(authDir, `${path.basename(authPath)}-shm`))
  }

  const meta: BackupMeta = {
    id,
    created_at: time.toISOString(),
    reason: input.reason,
    project_id: input.projectId,
    project_title: projectTitle,
    user_id: input.user?.id,
    user_name: input.user?.name,
    user_role: input.user?.role,
    note: input.note ?? '自动恢复点',
    includes_project: Boolean(input.projectId),
    includes_auth: includeAuth,
    restorable: true,
  }

  await writeMeta(meta)
  await pruneOldBackups(input.projectId)
  return meta
}

export async function listBackups(query: { projectId?: string; limit?: number } = {}) {
  await ensureDir(backupsRoot())
  const entries = await fs.readdir(backupsRoot(), { withFileTypes: true })
  const metas: BackupMeta[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const meta = await readMeta(entry.name)
    if (!meta) continue
    if (query.projectId && meta.project_id !== query.projectId) continue
    metas.push(meta)
  }
  return metas
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, Math.min(Math.max(Number(query.limit ?? 200), 1), 1000))
}

export async function restoreBackup(input: { backupId: string; user?: AuthUser | null }) {
  const meta = await readMeta(input.backupId)
  if (!meta || !meta.restorable) {
    throw new Error('BACKUP_NOT_FOUND')
  }

  // 恢复本身也是高风险操作，所以先把当前状态存成“恢复前备份”，方便用户反悔。
  const safetyBackup = await createBackup({
    reason: 'before_restore',
    projectId: meta.project_id,
    user: input.user,
    note: `恢复 ${meta.id} 前的当前状态`,
    includeAuth: meta.includes_auth,
  })

  if (meta.project_id && meta.includes_project) {
    const sourceProjectDir = projectBackupDir(meta.id, meta.project_id)
    const targetProjectDir = path.join(projectsDir(), meta.project_id)
    await ensureDir(targetProjectDir)
    await copyIfExists(path.join(sourceProjectDir, 'project.json'), path.join(targetProjectDir, 'project.json'))

    const shotsDir = path.join(sourceProjectDir, 'shots')
    if (await pathExists(shotsDir)) {
      const shotFiles = await fs.readdir(shotsDir)
      for (const filename of shotFiles) {
        if (!filename.endsWith('.json')) continue
        const shotId = filename.replace(/\.json$/, '')
        await copyIfExists(path.join(shotsDir, filename), path.join(targetProjectDir, shotId, 'shot.json'))
      }
    }
  }

  if (meta.includes_auth) {
    const authPath = getAuthDbPath()
    const sourceAuthPath = path.join(authBackupDir(meta.id), path.basename(authPath))
    if (fsSync.existsSync(sourceAuthPath)) {
      replaceAuthDbFromBackup(sourceAuthPath)
    }
  }

  return { restored: meta, safety_backup: safetyBackup }
}
