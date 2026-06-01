import Database from 'better-sqlite3'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'

export type UserRole = 'admin' | 'director' | 'artist' | 'asset_artist' | 'producer' | 'boss'

export interface AuthUser {
  id: string
  name: string
  username: string
  role: UserRole
  active: boolean
  created_at: string
  updated_at: string
}

interface UserRow {
  id: string
  name: string
  username: string
  password_hash: string
  role: UserRole
  active: 0 | 1
  created_at: string
  updated_at: string
}

interface SessionRow {
  token: string
  user_id: string
  expires_at: string
  created_at: string
}

const dbPath = config.auth.dbPath.replace(/\//g, path.sep)
let db: Database.Database | null = null

function nowIso() {
  return new Date().toISOString()
}

function toPublicUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    active: Boolean(row.active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

function verifyPassword(password: string, stored: string) {
  const [method, salt, expected] = stored.split(':')
  if (method !== 'scrypt' || !salt || !expected) return false
  const actual = crypto.scryptSync(password, salt, 64)
  const expectedBuffer = Buffer.from(expected, 'hex')
  return expectedBuffer.length === actual.length && crypto.timingSafeEqual(actual, expectedBuffer)
}

function getDb() {
  if (db) return db
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  seedAdmin(db)
  return db
}

function migrate(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'director', 'artist', 'asset_artist', 'producer', 'boss')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `)

  const usersSchema = database
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined
  if (usersSchema?.sql && (!usersSchema.sql.includes('asset_artist') || !usersSchema.sql.includes('producer') || !usersSchema.sql.includes('boss'))) {
    // SQLite 不能直接修改 CHECK 约束，这里用重建表的方式加入新角色。
    database.pragma('foreign_keys = OFF')
    const migrateUsers = database.transaction(() => {
      database.exec(`
        ALTER TABLE sessions RENAME TO sessions_role_migration_old;
        ALTER TABLE users RENAME TO users_role_migration_old;
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'director', 'artist', 'asset_artist', 'producer', 'boss')),
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO users (id, name, username, password_hash, role, active, created_at, updated_at)
        SELECT id, name, username, password_hash, role, active, created_at, updated_at
        FROM users_role_migration_old;
        CREATE TABLE sessions (
          token TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        INSERT INTO sessions (token, user_id, expires_at, created_at)
        SELECT token, user_id, expires_at, created_at
        FROM sessions_role_migration_old;
        DROP TABLE users_role_migration_old;
        DROP TABLE sessions_role_migration_old;
      `)
    })
    migrateUsers()
    database.pragma('foreign_keys = ON')
    database.exec(`
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    `)
  }

  const sessionForeignKeys = database.prepare('PRAGMA foreign_key_list(sessions)').all() as Array<{ table?: string }>
  if (sessionForeignKeys.some((item) => item.table && item.table !== 'users')) {
    // 中文说明：旧版本重建用户表时，sessions 外键可能还指向临时表 users_role_migration_old。
    // 这里把 sessions 表再重建一次，避免新用户登录时 SQLite 去找已经删除的临时表。
    database.pragma('foreign_keys = OFF')
    const migrateSessions = database.transaction(() => {
      database.exec(`
        ALTER TABLE sessions RENAME TO sessions_fk_migration_old;
        CREATE TABLE sessions (
          token TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        INSERT INTO sessions (token, user_id, expires_at, created_at)
        SELECT old.token, old.user_id, old.expires_at, old.created_at
        FROM sessions_fk_migration_old old
        JOIN users u ON u.id = old.user_id;
        DROP TABLE sessions_fk_migration_old;
      `)
    })
    migrateSessions()
    database.pragma('foreign_keys = ON')
    database.exec(`
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    `)
  }
}

function seedAdmin(database: Database.Database) {
  const count = database.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
  if (count.count > 0) return
  const timestamp = nowIso()
  database.prepare(`
    INSERT INTO users (id, name, username, password_hash, role, active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'user_admin',
    '管理员',
    'admin',
    hashPassword('admin123'),
    'admin',
    1,
    timestamp,
    timestamp
  )
}

function cleanExpiredSessions() {
  getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso())
}

export function listUsers(): AuthUser[] {
  return (getDb()
    .prepare('SELECT * FROM users ORDER BY created_at ASC')
    .all() as UserRow[])
    .map(toPublicUser)
}

export function findUserById(userId: string | undefined): AuthUser | null {
  if (!userId) return null
  const row = getDb().prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
  return row ? toPublicUser(row) : null
}

export function findUserByUsername(username: string | undefined): AuthUser | null {
  if (!username) return null
  const row = getDb().prepare('SELECT * FROM users WHERE username = ?').get(username.trim()) as UserRow | undefined
  return row ? toPublicUser(row) : null
}

export function getUserByToken(token: string | undefined): AuthUser | null {
  if (!token) return null
  cleanExpiredSessions()
  const row = getDb()
    .prepare(`
      SELECT u.*
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ? AND s.expires_at > ? AND u.active = 1
    `)
    .get(token, nowIso()) as UserRow | undefined
  return row ? toPublicUser(row) : null
}

export function login(username: string, password: string): { user: AuthUser; token: string; expires_at: string } | null {
  const row = getDb().prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username.trim()) as UserRow | undefined
  if (!row || !verifyPassword(password, row.password_hash)) return null

  const token = `sess_${nanoid(32)}`
  const expiresAt = new Date(Date.now() + config.auth.sessionDays * 24 * 60 * 60 * 1000).toISOString()
  getDb()
    .prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(token, row.id, expiresAt, nowIso())
  return { user: toPublicUser(row), token, expires_at: expiresAt }
}

export function logout(token: string | undefined) {
  if (!token) return
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token)
}

export function createUser(input: {
  name: string
  username: string
  password: string
  role: UserRole
  active?: boolean
}): AuthUser {
  const timestamp = nowIso()
  const row: UserRow = {
    id: `user_${nanoid(10)}`,
    name: input.name.trim(),
    username: input.username.trim(),
    password_hash: hashPassword(input.password),
    role: input.role,
    active: input.active === false ? 0 : 1,
    created_at: timestamp,
    updated_at: timestamp,
  }
  getDb()
    .prepare(`
      INSERT INTO users (id, name, username, password_hash, role, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(row.id, row.name, row.username, row.password_hash, row.role, row.active, row.created_at, row.updated_at)
  return toPublicUser(row)
}

export function updateUser(userId: string, patch: {
  name?: string
  username?: string
  password?: string
  role?: UserRole
  active?: boolean
}): AuthUser | null {
  const database = getDb()
  const current = database.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
  if (!current) return null

  const next: UserRow = {
    ...current,
    name: patch.name?.trim() || current.name,
    username: patch.username?.trim() || current.username,
    password_hash: patch.password ? hashPassword(patch.password) : current.password_hash,
    role: patch.role ?? current.role,
    active: patch.active === undefined ? current.active : patch.active ? 1 : 0,
    updated_at: nowIso(),
  }
  database.prepare(`
    UPDATE users
    SET name = ?, username = ?, password_hash = ?, role = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(next.name, next.username, next.password_hash, next.role, next.active, next.updated_at, next.id)
  return toPublicUser(next)
}

export function getDevUser(): AuthUser | null {
  if (!config.auth.devBypass) return null
  const user = findUserByUsername(config.auth.devUser) ?? findUserByUsername('admin')
  return user?.active ? user : null
}

export function initializeAuthDb() {
  getDb()
}

export function getAuthDbPath() {
  return dbPath
}

export function getAppDatabase() {
  return getDb()
}

export function replaceAuthDbFromBackup(sourcePath: string) {
  if (db) {
    db.close()
    db = null
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  fs.copyFileSync(sourcePath, dbPath)
  for (const suffix of ['-wal', '-shm']) {
    const sourceSidecar = `${sourcePath}${suffix}`
    const targetSidecar = `${dbPath}${suffix}`
    if (fs.existsSync(sourceSidecar)) {
      fs.copyFileSync(sourceSidecar, targetSidecar)
    } else if (fs.existsSync(targetSidecar)) {
      fs.rmSync(targetSidecar, { force: true })
    }
  }
  getDb()
}
