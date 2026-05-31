import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import { findUserById } from './authDb.js'

export type UserRole = 'director' | 'artist' | 'admin' | 'asset_artist' | 'producer' | 'boss'
export type ReviewStatus = 'todo' | 'in_progress' | 'review' | 'changes_requested' | 'approved' | 'locked'

export interface CollabUser {
  id: string
  name: string
  role: UserRole
  created_at: string
  updated_at: string
}

export interface ShotCollabState {
  project_id: string
  shot_id: string
  status: ReviewStatus
  assignee_id?: string
  reviewer_id?: string
  updated_by?: string
  updated_at: string
}

export interface ShotComment {
  id: string
  project_id: string
  shot_id: string
  user_id: string
  user_name: string
  user_role: UserRole
  body: string
  node_id?: string
  x?: number
  y?: number
  resolved: boolean
  created_at: string
  updated_at: string
}

export interface ShotEditLock {
  project_id: string
  shot_id: string
  user_id: string
  user_name: string
  user_role: UserRole
  locked_at: string
  heartbeat_at: string
  expires_at: string
}

const dbDir = path.join(config.projectsDir.replace(/\//g, path.sep), '.collab')
const dbPath = path.join(dbDir, 'storyboard-collab.sqlite')

let db: Database.Database | null = null

function nowIso() {
  return new Date().toISOString()
}

function futureIso(ms: number) {
  return new Date(Date.now() + ms).toISOString()
}

function getDb() {
  if (db) return db
  fs.mkdirSync(dbDir, { recursive: true })
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  return db
}

function migrate(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('director', 'artist', 'admin', 'asset_artist')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(name, role)
    );

    CREATE TABLE IF NOT EXISTS shot_states (
      project_id TEXT NOT NULL,
      shot_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('todo', 'in_progress', 'review', 'changes_requested', 'approved', 'locked')),
      assignee_id TEXT,
      reviewer_id TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY(project_id, shot_id)
    );

    CREATE TABLE IF NOT EXISTS shot_comments (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      shot_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      body TEXT NOT NULL,
      node_id TEXT,
      x REAL,
      y REAL,
      resolved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_shot_comments_lookup
      ON shot_comments(project_id, shot_id, created_at);

    CREATE TABLE IF NOT EXISTS shot_edit_locks (
      project_id TEXT NOT NULL,
      shot_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL CHECK(user_role IN ('director', 'artist', 'admin', 'asset_artist')),
      locked_at TEXT NOT NULL,
      heartbeat_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      PRIMARY KEY(project_id, shot_id)
    );

    CREATE INDEX IF NOT EXISTS idx_shot_edit_locks_project
      ON shot_edit_locks(project_id, expires_at);
  `)

  const usersSchema = database
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined
  if (usersSchema?.sql && !usersSchema.sql.includes('asset_artist')) {
    // 中文说明：协作本地身份后来新增了“美术”，旧数据库需要重建 CHECK 约束才能保存该角色。
    database.pragma('foreign_keys = OFF')
    const migrateUsers = database.transaction(() => {
      database.exec(`
        ALTER TABLE users RENAME TO users_role_migration_old;
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('director', 'artist', 'admin', 'asset_artist')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(name, role)
        );
        INSERT INTO users (id, name, role, created_at, updated_at)
        SELECT id, name, role, created_at, updated_at
        FROM users_role_migration_old;
        DROP TABLE users_role_migration_old;
      `)
    })
    migrateUsers()
    database.pragma('foreign_keys = ON')
  }

  const locksSchema = database
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'shot_edit_locks'")
    .get() as { sql?: string } | undefined
  if (locksSchema?.sql && !locksSchema.sql.includes('asset_artist')) {
    database.pragma('foreign_keys = OFF')
    const migrateLocks = database.transaction(() => {
      database.exec(`
        ALTER TABLE shot_edit_locks RENAME TO shot_edit_locks_role_migration_old;
        CREATE TABLE shot_edit_locks (
          project_id TEXT NOT NULL,
          shot_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          user_name TEXT NOT NULL,
          user_role TEXT NOT NULL CHECK(user_role IN ('director', 'artist', 'admin', 'asset_artist')),
          locked_at TEXT NOT NULL,
          heartbeat_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          PRIMARY KEY(project_id, shot_id)
        );
        INSERT INTO shot_edit_locks (project_id, shot_id, user_id, user_name, user_role, locked_at, heartbeat_at, expires_at)
        SELECT project_id, shot_id, user_id, user_name, user_role, locked_at, heartbeat_at, expires_at
        FROM shot_edit_locks_role_migration_old;
        DROP TABLE shot_edit_locks_role_migration_old;
      `)
    })
    migrateLocks()
    database.pragma('foreign_keys = ON')
    database.exec(`
      CREATE INDEX IF NOT EXISTS idx_shot_edit_locks_project
        ON shot_edit_locks(project_id, expires_at);
    `)
  }
}

function cleanupExpiredLocks() {
  getDb().prepare('DELETE FROM shot_edit_locks WHERE expires_at <= ?').run(nowIso())
}

export function listUsers(): CollabUser[] {
  return getDb()
    .prepare('SELECT id, name, role, created_at, updated_at FROM users ORDER BY updated_at DESC')
    .all() as CollabUser[]
}

export function findUser(userId: string | undefined): CollabUser | null {
  if (!userId) return null
  return (getDb()
    .prepare('SELECT id, name, role, created_at, updated_at FROM users WHERE id = ?')
    .get(userId) as CollabUser | undefined) ?? null
}

export function loginUser(name: string, role: UserRole): CollabUser {
  const database = getDb()
  const trimmed = name.trim()
  const existing = database
    .prepare('SELECT id, name, role, created_at, updated_at FROM users WHERE name = ? AND role = ?')
    .get(trimmed, role) as CollabUser | undefined
  const timestamp = nowIso()

  if (existing) {
    database.prepare('UPDATE users SET updated_at = ? WHERE id = ?').run(timestamp, existing.id)
    return { ...existing, updated_at: timestamp }
  }

  const user: CollabUser = {
    id: `user_${nanoid(10)}`,
    name: trimmed,
    role,
    created_at: timestamp,
    updated_at: timestamp,
  }
  database
    .prepare('INSERT INTO users (id, name, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, user.name, user.role, user.created_at, user.updated_at)
  return user
}

export function getShotState(projectId: string, shotId: string): ShotCollabState {
  const existing = getDb()
    .prepare('SELECT project_id, shot_id, status, assignee_id, reviewer_id, updated_by, updated_at FROM shot_states WHERE project_id = ? AND shot_id = ?')
    .get(projectId, shotId) as ShotCollabState | undefined
  if (existing) return existing

  const state: ShotCollabState = {
    project_id: projectId,
    shot_id: shotId,
    status: 'todo',
    updated_at: nowIso(),
  }
  getDb()
    .prepare('INSERT INTO shot_states (project_id, shot_id, status, updated_at) VALUES (?, ?, ?, ?)')
    .run(state.project_id, state.shot_id, state.status, state.updated_at)
  return state
}

export function updateShotState(projectId: string, shotId: string, patch: {
  status?: ReviewStatus
  assignee_id?: string | null
  reviewer_id?: string | null
  updated_by?: string
}): ShotCollabState {
  const current = getShotState(projectId, shotId)
  const next: ShotCollabState = {
    ...current,
    status: patch.status ?? current.status,
    assignee_id: patch.assignee_id === null ? undefined : patch.assignee_id ?? current.assignee_id,
    reviewer_id: patch.reviewer_id === null ? undefined : patch.reviewer_id ?? current.reviewer_id,
    updated_by: patch.updated_by ?? current.updated_by,
    updated_at: nowIso(),
  }

  getDb()
    .prepare(`
      INSERT INTO shot_states (project_id, shot_id, status, assignee_id, reviewer_id, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, shot_id) DO UPDATE SET
        status = excluded.status,
        assignee_id = excluded.assignee_id,
        reviewer_id = excluded.reviewer_id,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `)
    .run(next.project_id, next.shot_id, next.status, next.assignee_id, next.reviewer_id, next.updated_by, next.updated_at)
  return next
}

export function listComments(projectId: string, shotId: string): ShotComment[] {
  return getDb()
    .prepare(`
      SELECT
        c.id, c.project_id, c.shot_id, c.user_id, u.name AS user_name, u.role AS user_role,
        c.body, c.node_id, c.x, c.y, c.resolved, c.created_at, c.updated_at
      FROM shot_comments c
      LEFT JOIN users u ON u.id = c.user_id
      WHERE c.project_id = ? AND c.shot_id = ?
      ORDER BY c.created_at ASC
    `)
    .all(projectId, shotId)
    .map((row) => {
      const comment = row as Omit<ShotComment, 'resolved'> & { resolved: number; user_name?: string; user_role?: UserRole }
      const authUser = findUserById(comment.user_id)
      return {
        ...comment,
        user_name: authUser?.name ?? comment.user_name ?? '未知用户',
        user_role: authUser?.role ?? comment.user_role ?? 'artist',
        resolved: Boolean(comment.resolved),
      }
    })
}

export function createComment(input: {
  projectId: string
  shotId: string
  user: CollabUser
  body: string
  nodeId?: string
  x?: number
  y?: number
}): ShotComment {
  const timestamp = nowIso()
  const id = `comment_${nanoid(12)}`
  getDb()
    .prepare(`
      INSERT INTO shot_comments (id, project_id, shot_id, user_id, body, node_id, x, y, resolved, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `)
    .run(id, input.projectId, input.shotId, input.user.id, input.body.trim(), input.nodeId, input.x, input.y, timestamp, timestamp)

  return {
    id,
    project_id: input.projectId,
    shot_id: input.shotId,
    user_id: input.user.id,
    user_name: input.user.name,
    user_role: input.user.role,
    body: input.body.trim(),
    node_id: input.nodeId,
    x: input.x,
    y: input.y,
    resolved: false,
    created_at: timestamp,
    updated_at: timestamp,
  }
}

export function listEditLocks(projectId: string): ShotEditLock[] {
  cleanupExpiredLocks()
  return getDb()
    .prepare(`
      SELECT project_id, shot_id, user_id, user_name, user_role, locked_at, heartbeat_at, expires_at
      FROM shot_edit_locks
      WHERE project_id = ?
      ORDER BY locked_at ASC
    `)
    .all(projectId) as ShotEditLock[]
}

export function getEditLock(projectId: string, shotId: string): ShotEditLock | null {
  cleanupExpiredLocks()
  return (getDb()
    .prepare(`
      SELECT project_id, shot_id, user_id, user_name, user_role, locked_at, heartbeat_at, expires_at
      FROM shot_edit_locks
      WHERE project_id = ? AND shot_id = ?
    `)
    .get(projectId, shotId) as ShotEditLock | undefined) ?? null
}

export function acquireEditLock(input: {
  projectId: string
  shotId: string
  user: { id: string; name: string; role: UserRole }
  ttlMs?: number
}): { ok: true; lock: ShotEditLock } | { ok: false; lock: ShotEditLock } {
  cleanupExpiredLocks()
  const current = getEditLock(input.projectId, input.shotId)
  if (current && current.user_id !== input.user.id) {
    return { ok: false, lock: current }
  }

  const timestamp = nowIso()
  const ttl = Math.max(15000, input.ttlMs ?? 45000)
  const lock: ShotEditLock = {
    project_id: input.projectId,
    shot_id: input.shotId,
    user_id: input.user.id,
    user_name: input.user.name,
    user_role: input.user.role,
    locked_at: current?.locked_at ?? timestamp,
    heartbeat_at: timestamp,
    expires_at: futureIso(ttl),
  }
  getDb()
    .prepare(`
      INSERT INTO shot_edit_locks (project_id, shot_id, user_id, user_name, user_role, locked_at, heartbeat_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, shot_id) DO UPDATE SET
        user_id = excluded.user_id,
        user_name = excluded.user_name,
        user_role = excluded.user_role,
        heartbeat_at = excluded.heartbeat_at,
        expires_at = excluded.expires_at
    `)
    .run(lock.project_id, lock.shot_id, lock.user_id, lock.user_name, lock.user_role, lock.locked_at, lock.heartbeat_at, lock.expires_at)
  return { ok: true, lock }
}

export function refreshEditLock(input: {
  projectId: string
  shotId: string
  userId: string
  ttlMs?: number
}): ShotEditLock | null {
  cleanupExpiredLocks()
  const current = getEditLock(input.projectId, input.shotId)
  if (!current || current.user_id !== input.userId) return null
  const timestamp = nowIso()
  const expiresAt = futureIso(Math.max(15000, input.ttlMs ?? 45000))
  getDb()
    .prepare(`
      UPDATE shot_edit_locks
      SET heartbeat_at = ?, expires_at = ?
      WHERE project_id = ? AND shot_id = ? AND user_id = ?
    `)
    .run(timestamp, expiresAt, input.projectId, input.shotId, input.userId)
  return { ...current, heartbeat_at: timestamp, expires_at: expiresAt }
}

export function releaseEditLock(projectId: string, shotId: string, userId: string, force = false) {
  cleanupExpiredLocks()
  const current = getEditLock(projectId, shotId)
  if (!current) return null
  if (!force && current.user_id !== userId) return current
  getDb()
    .prepare('DELETE FROM shot_edit_locks WHERE project_id = ? AND shot_id = ?')
    .run(projectId, shotId)
  return null
}

export function forceReleaseShotEditLock(projectId: string, shotId: string) {
  cleanupExpiredLocks()
  getDb()
    .prepare('DELETE FROM shot_edit_locks WHERE project_id = ? AND shot_id = ?')
    .run(projectId, shotId)
}

export function getCollabDbPath() {
  return dbPath
}
