import Database from 'better-sqlite3'
import { nanoid } from 'nanoid'
import { getAppDatabase } from './authDb.js'

export type AssetCatalogType = 'character' | 'scene' | 'prop' | 'costume' | 'effect' | 'reference' | 'video' | 'audio'
export type AssetVariantType = 'costume' | 'state' | 'time' | 'damage' | 'transformation' | 'weather' | 'style' | 'default'
export type AssetFileType = 'image' | 'video' | 'audio' | 'model' | 'texture' | 'reference' | 'other'
export type AssetFileStatus = 'draft' | 'approved' | 'deprecated'

export interface AssetEntity {
  id: string
  type: AssetCatalogType
  display_name: string
  description: string
  default_variant_id?: string
  created_by?: string
  created_at: string
  updated_at: string
  archived: boolean
}

export interface AssetAlias {
  id: string
  entity_id: string
  alias: string
  source: 'manual' | 'script' | 'ai_suggested'
  confidence: number
  created_by?: string
  created_at: string
}

export interface AssetVariant {
  id: string
  entity_id: string
  name: string
  variant_type: AssetVariantType
  tags: string[]
  description: string
  is_default: boolean
  created_by?: string
  created_at: string
  updated_at: string
}

export interface AssetFile {
  id: string
  entity_id: string
  variant_id?: string
  file_type: AssetFileType
  file_path: string
  public_url?: string
  thumbnail_url?: string
  original_name: string
  display_name: string
  version: number
  status: AssetFileStatus
  uploaded_by?: string
  uploaded_at: string
  note: string
}

export interface AssetEntityDetail extends AssetEntity {
  aliases: AssetAlias[]
  variants: AssetVariant[]
  files: AssetFile[]
}

interface AssetEntityRow extends Omit<AssetEntity, 'archived'> {
  archived: 0 | 1
}

interface AssetVariantRow extends Omit<AssetVariant, 'tags' | 'is_default'> {
  tags: string
  is_default: 0 | 1
}

type AssetAliasRow = AssetAlias
type AssetFileRow = AssetFile

function nowIso() {
  return new Date().toISOString()
}

function db() {
  const database = getAppDatabase()
  migrateAssetCatalog(database)
  return database
}

function parseTags(value: string | null | undefined) {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : []
  } catch {
    return value.split(',').map((item) => item.trim()).filter(Boolean)
  }
}

function toEntity(row: AssetEntityRow): AssetEntity {
  return { ...row, archived: Boolean(row.archived) }
}

function toVariant(row: AssetVariantRow): AssetVariant {
  return {
    ...row,
    tags: parseTags(row.tags),
    is_default: Boolean(row.is_default),
  }
}

function migrateAssetCatalog(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS asset_entities (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK(type IN ('character', 'scene', 'prop', 'costume', 'effect', 'reference', 'video', 'audio')),
      display_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      default_variant_id TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS asset_aliases (
      id TEXT PRIMARY KEY,
      entity_id TEXT NOT NULL,
      alias TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      confidence REAL NOT NULL DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(entity_id) REFERENCES asset_entities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS asset_variants (
      id TEXT PRIMARY KEY,
      entity_id TEXT NOT NULL,
      name TEXT NOT NULL,
      variant_type TEXT NOT NULL DEFAULT 'default',
      tags TEXT NOT NULL DEFAULT '[]',
      description TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(entity_id) REFERENCES asset_entities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS asset_files (
      id TEXT PRIMARY KEY,
      entity_id TEXT NOT NULL,
      variant_id TEXT,
      file_type TEXT NOT NULL DEFAULT 'image',
      file_path TEXT NOT NULL,
      public_url TEXT,
      thumbnail_url TEXT,
      original_name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft',
      uploaded_by TEXT,
      uploaded_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      FOREIGN KEY(entity_id) REFERENCES asset_entities(id) ON DELETE CASCADE,
      FOREIGN KEY(variant_id) REFERENCES asset_variants(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_asset_entities_type ON asset_entities(type);
    CREATE INDEX IF NOT EXISTS idx_asset_aliases_entity ON asset_aliases(entity_id);
    CREATE INDEX IF NOT EXISTS idx_asset_variants_entity ON asset_variants(entity_id);
    CREATE INDEX IF NOT EXISTS idx_asset_files_entity ON asset_files(entity_id);
    CREATE INDEX IF NOT EXISTS idx_asset_files_variant ON asset_files(variant_id);
  `)

  const fileColumns = database.prepare("PRAGMA table_info(asset_files)").all() as Array<{ name: string }>
  if (!fileColumns.some((column) => column.name === 'thumbnail_url')) {
    database.exec('ALTER TABLE asset_files ADD COLUMN thumbnail_url TEXT')
  }

  const entitiesSchema = database
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'asset_entities'")
    .get() as { sql?: string } | undefined
  if (entitiesSchema?.sql && !entitiesSchema.sql.includes("'audio'")) {
    // 中文说明：旧资产库的 CHECK 约束没有“声音”，SQLite 只能通过重建表来升级。
    database.pragma('foreign_keys = OFF')
    const migrateEntities = database.transaction(() => {
      database.exec(`
        ALTER TABLE asset_entities RENAME TO asset_entities_audio_migration_old;
        CREATE TABLE asset_entities (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL CHECK(type IN ('character', 'scene', 'prop', 'costume', 'effect', 'reference', 'video', 'audio')),
          display_name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          default_variant_id TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          archived INTEGER NOT NULL DEFAULT 0
        );
        INSERT INTO asset_entities (id, type, display_name, description, default_variant_id, created_by, created_at, updated_at, archived)
        SELECT id, type, display_name, description, default_variant_id, created_by, created_at, updated_at, archived
        FROM asset_entities_audio_migration_old;
        DROP TABLE asset_entities_audio_migration_old;
      `)
    })
    migrateEntities()
    database.pragma('foreign_keys = ON')
  }

}

function hydrateEntities(rows: AssetEntityRow[], options: { includeFiles?: boolean } = {}): AssetEntityDetail[] {
  if (rows.length === 0) return []
  const includeFiles = options.includeFiles !== false
  const ids = rows.map((row) => row.id)
  const placeholders = ids.map(() => '?').join(',')
  const aliases = db()
    .prepare(`SELECT * FROM asset_aliases WHERE entity_id IN (${placeholders}) ORDER BY created_at ASC`)
    .all(...ids) as AssetAliasRow[]
  const variants = db()
    .prepare(`SELECT * FROM asset_variants WHERE entity_id IN (${placeholders}) ORDER BY is_default DESC, created_at ASC`)
    .all(...ids) as AssetVariantRow[]
  const files = includeFiles
    ? db()
      .prepare(`SELECT * FROM asset_files WHERE entity_id IN (${placeholders}) ORDER BY uploaded_at DESC`)
      .all(...ids) as AssetFileRow[]
    : []

  return rows.map((row) => ({
    ...toEntity(row),
    aliases: aliases.filter((item) => item.entity_id === row.id),
    variants: variants.filter((item) => item.entity_id === row.id).map(toVariant),
    files: includeFiles ? files.filter((item) => item.entity_id === row.id) : [],
  }))
}

export function listAssetEntities(input: {
  type?: AssetCatalogType
  q?: string
  includeArchived?: boolean
  includeFiles?: boolean
  limit?: number
  offset?: number
} = {}) {
  const conditions = input.includeArchived ? ['1 = 1'] : ['archived = 0']
  const params: unknown[] = []
  if (input.type) {
    conditions.push('type = ?')
    params.push(input.type)
  }
  if (input.q?.trim()) {
    conditions.push(`(
      display_name LIKE ?
      OR id IN (SELECT entity_id FROM asset_aliases WHERE alias LIKE ?)
      OR id IN (SELECT entity_id FROM asset_variants WHERE name LIKE ?)
    )`)
    const keyword = `%${input.q.trim()}%`
    params.push(keyword, keyword, keyword)
  }
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(500, Math.round(Number(input.limit)))) : undefined
  const offset = Number.isFinite(input.offset) ? Math.max(0, Math.round(Number(input.offset))) : undefined
  const pageSql = limit ? ` LIMIT ${limit} OFFSET ${offset ?? 0}` : ''
  const rows = db()
    .prepare(`SELECT * FROM asset_entities WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC${pageSql}`)
    .all(...params) as AssetEntityRow[]
  return hydrateEntities(rows, { includeFiles: input.includeFiles })
}

export function getAssetEntity(entityId: string) {
  const row = db().prepare('SELECT * FROM asset_entities WHERE id = ?').get(entityId) as AssetEntityRow | undefined
  return row ? hydrateEntities([row])[0] : null
}

export function getAssetFile(fileId: string) {
  return db().prepare('SELECT * FROM asset_files WHERE id = ?').get(fileId) as AssetFileRow | undefined
}

export function createAssetEntity(input: {
  type: AssetCatalogType
  display_name: string
  description?: string
  created_by?: string
}) {
  const timestamp = nowIso()
  const entity: AssetEntityRow = {
    id: `asset_${nanoid(12)}`,
    type: input.type,
    display_name: input.display_name.trim(),
    description: input.description?.trim() ?? '',
    default_variant_id: undefined,
    created_by: input.created_by,
    created_at: timestamp,
    updated_at: timestamp,
    archived: 0,
  }
  db().prepare(`
    INSERT INTO asset_entities (id, type, display_name, description, default_variant_id, created_by, created_at, updated_at, archived)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(entity.id, entity.type, entity.display_name, entity.description, entity.default_variant_id, entity.created_by, entity.created_at, entity.updated_at, entity.archived)
  return getAssetEntity(entity.id)!
}

export function updateAssetEntity(entityId: string, patch: {
  type?: AssetCatalogType
  display_name?: string
  description?: string
  archived?: boolean
}) {
  const current = getAssetEntity(entityId)
  if (!current) return null
  const next = {
    type: patch.type ?? current.type,
    display_name: patch.display_name?.trim() || current.display_name,
    description: patch.description?.trim() ?? current.description,
    archived: patch.archived === undefined ? current.archived : patch.archived,
    updated_at: nowIso(),
  }
  db().prepare(`
    UPDATE asset_entities
    SET type = ?, display_name = ?, description = ?, archived = ?, updated_at = ?
    WHERE id = ?
  `).run(next.type, next.display_name, next.description, next.archived ? 1 : 0, next.updated_at, entityId)
  return getAssetEntity(entityId)
}

export function deleteAssetEntity(entityId: string) {
  const current = getAssetEntity(entityId)
  if (!current) return null
  const database = db()
  database.transaction(() => {
    database.prepare('DELETE FROM asset_aliases WHERE entity_id = ?').run(entityId)
    database.prepare('DELETE FROM asset_variants WHERE entity_id = ?').run(entityId)
    database.prepare('DELETE FROM asset_files WHERE entity_id = ?').run(entityId)
    database.prepare('DELETE FROM asset_entities WHERE id = ?').run(entityId)
  })()
  return current
}

export function createAssetAlias(input: { entity_id: string; alias: string; created_by?: string }) {
  const timestamp = nowIso()
  const row: AssetAlias = {
    id: `alias_${nanoid(10)}`,
    entity_id: input.entity_id,
    alias: input.alias.trim(),
    source: 'manual',
    confidence: 1,
    created_by: input.created_by,
    created_at: timestamp,
  }
  db().prepare(`
    INSERT INTO asset_aliases (id, entity_id, alias, source, confidence, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(row.id, row.entity_id, row.alias, row.source, row.confidence, row.created_by, row.created_at)
  return row
}

export function createAssetVariant(input: {
  entity_id: string
  name: string
  variant_type?: AssetVariantType
  tags?: string[]
  description?: string
  is_default?: boolean
  created_by?: string
}) {
  const timestamp = nowIso()
  const row: AssetVariantRow = {
    id: `variant_${nanoid(10)}`,
    entity_id: input.entity_id,
    name: input.name.trim(),
    variant_type: input.variant_type ?? 'default',
    tags: JSON.stringify(input.tags ?? []),
    description: input.description?.trim() ?? '',
    is_default: input.is_default ? 1 : 0,
    created_by: input.created_by,
    created_at: timestamp,
    updated_at: timestamp,
  }
  const database = db()
  const insert = database.transaction(() => {
    if (row.is_default) {
      database.prepare('UPDATE asset_variants SET is_default = 0 WHERE entity_id = ?').run(row.entity_id)
      database.prepare('UPDATE asset_entities SET default_variant_id = ?, updated_at = ? WHERE id = ?').run(row.id, timestamp, row.entity_id)
    }
    database.prepare(`
      INSERT INTO asset_variants (id, entity_id, name, variant_type, tags, description, is_default, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(row.id, row.entity_id, row.name, row.variant_type, row.tags, row.description, row.is_default, row.created_by, row.created_at, row.updated_at)
  })
  insert()
  return toVariant(row)
}

export function createAssetFileRecord(input: {
  id?: string
  entity_id: string
  variant_id?: string
  file_type: AssetFileType
  file_path: string
  public_url?: string
  thumbnail_url?: string
  original_name: string
  display_name?: string
  note?: string
  uploaded_by?: string
}) {
  const timestamp = nowIso()
  const version = ((db()
    .prepare("SELECT MAX(version) AS version FROM asset_files WHERE entity_id = ? AND COALESCE(variant_id, '') = COALESCE(?, '')")
    .get(input.entity_id, input.variant_id ?? '') as { version?: number | null }).version ?? 0) + 1
  const row: AssetFile = {
    id: input.id ?? `file_${nanoid(12)}`,
    entity_id: input.entity_id,
    variant_id: input.variant_id,
    file_type: input.file_type,
      file_path: input.file_path,
      public_url: input.public_url,
      thumbnail_url: input.thumbnail_url,
      original_name: input.original_name,
    display_name: input.display_name?.trim() || input.original_name,
    version,
    // 美术上传的是可直接用于生产的最终素材，所以新文件默认进入可用状态。
    status: 'approved',
    uploaded_by: input.uploaded_by,
    uploaded_at: timestamp,
    note: input.note?.trim() ?? '',
  }
  db().prepare(`
    INSERT INTO asset_files (id, entity_id, variant_id, file_type, file_path, public_url, thumbnail_url, original_name, display_name, version, status, uploaded_by, uploaded_at, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(row.id, row.entity_id, row.variant_id, row.file_type, row.file_path, row.public_url, row.thumbnail_url, row.original_name, row.display_name, row.version, row.status, row.uploaded_by, row.uploaded_at, row.note)
  db().prepare('UPDATE asset_entities SET updated_at = ? WHERE id = ?').run(timestamp, row.entity_id)
  return row
}

export function replaceAssetFileContent(input: {
  id: string
  file_type: AssetFileType
  file_path: string
  public_url?: string
  thumbnail_url?: string
  original_name: string
  uploaded_by?: string
}) {
  const existing = getAssetFile(input.id)
  if (!existing) return undefined
  const timestamp = nowIso()
  const row: AssetFile = {
    ...existing,
    file_type: input.file_type,
    file_path: input.file_path,
    public_url: input.public_url,
    thumbnail_url: input.thumbnail_url,
    original_name: input.original_name,
    // 中文说明：替换图片只换文件内容，不改资产文件显示名，避免用户重新录入模卡名称。
    version: existing.version + 1,
    status: 'approved',
    uploaded_by: input.uploaded_by,
    uploaded_at: timestamp,
  }
  db().prepare(`
    UPDATE asset_files
    SET file_type = ?, file_path = ?, public_url = ?, thumbnail_url = ?, original_name = ?, version = ?, status = ?, uploaded_by = ?, uploaded_at = ?
    WHERE id = ?
  `).run(row.file_type, row.file_path, row.public_url, row.thumbnail_url, row.original_name, row.version, row.status, row.uploaded_by, row.uploaded_at, row.id)
  db().prepare('UPDATE asset_entities SET updated_at = ? WHERE id = ?').run(timestamp, row.entity_id)
  return row
}

export function updateAssetFileThumbnail(fileId: string, thumbnailUrl: string) {
  db().prepare('UPDATE asset_files SET thumbnail_url = ? WHERE id = ?').run(thumbnailUrl, fileId)
}
