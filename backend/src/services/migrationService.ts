import fs from 'fs/promises'
import fsSync from 'fs'
import path from 'path'
import { config } from '../config.js'
import type { Character, Scene, Prop, RefAsset, Project } from '../types/index.js'

const MIGRATION_VERSION = 1
const PROJECTS_DIR = config.projectsDir.replace(/\//g, path.sep)
const GLOBAL_DIR = path.join(config.assetsDir.replace(/\//g, path.sep), '_global')
const GLOBAL_REFS_DIR = path.join(GLOBAL_DIR, 'references')
const ENTITIES_PATH = path.join(GLOBAL_DIR, 'entities.json')
const REFS_INDEX_PATH = path.join(GLOBAL_REFS_DIR, 'index.json')
const VERSION_FILE = path.join(GLOBAL_DIR, '_migration_version')

function normalizeNameForDedup(value: string): string {
  return value.toLowerCase().replace(/[_\s\-]+/g, '')
}

interface GlobalEntities {
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
}

export async function migrateToGlobalPool(): Promise<void> {
  await fs.mkdir(GLOBAL_DIR, { recursive: true })

  try {
    const versionRaw = await fs.readFile(VERSION_FILE, 'utf-8')
    if (Number(versionRaw.trim()) >= MIGRATION_VERSION) {
      console.log('[migration] 全局资产池已是最新版本，跳过迁移')
      return
    }
  } catch {
    // 不存在则继续
  }

  console.log('[migration] 开始迁移项目资产到全局池...')

  const allCharacters: Character[] = []
  const allScenes: Scene[] = []
  const allProps: Prop[] = []
  const allRefs: Map<string, RefAsset> = new Map()

  // 扫描所有项目
  let projectEntries: fsSync.Dirent[] = []
  try {
    projectEntries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true }) as any
  } catch {
    projectEntries = []
  }

  for (const entry of projectEntries) {
    if (!entry.isDirectory()) continue
    const projectId = entry.name
    const projectJsonPath = path.join(PROJECTS_DIR, projectId, 'project.json')

    // 读取项目实体
    try {
      const raw = await fs.readFile(projectJsonPath, 'utf-8')
      const project = JSON.parse(raw) as Project
      if (project.characters?.length) allCharacters.push(...project.characters)
      if (project.scenes?.length) allScenes.push(...project.scenes)
      if (project.props?.length) allProps.push(...project.props)
    } catch {
      continue
    }

    // 收集该项目参考图
    const refsIndexPath = path.join(PROJECTS_DIR, projectId, 'references', 'index.json')
    try {
      const raw = await fs.readFile(refsIndexPath, 'utf-8')
      const refs: RefAsset[] = JSON.parse(raw)
      for (const ref of refs) {
        // 以 ID 去重，保留首次出现的
        if (!allRefs.has(ref.id)) {
          allRefs.set(ref.id, ref)
        }
      }
    } catch {
      // 无参考图则跳过
    }
  }

  // 去重合并实体
  const dedupedChars = deduplicateEntities(allCharacters, (c) => c.name)
  const dedupedScenes = deduplicateEntities(allScenes, (s) => s.name)
  const dedupedProps = deduplicateEntities(allProps, (p) => p.name)

  console.log(`[migration] 实体去重: 角色 ${allCharacters.length}→${dedupedChars.length}, 场景 ${allScenes.length}→${dedupedScenes.length}, 道具 ${allProps.length}→${dedupedProps.length}`)

  // 复制参考图文件到全局目录
  await fs.mkdir(GLOBAL_REFS_DIR, { recursive: true })
  let copiedRefs = 0

  for (const ref of allRefs.values()) {
    // 在各项目中查找源文件
    let copied = false
    for (const entry of projectEntries) {
      if (!entry.isDirectory()) continue
      const srcPath = path.join(PROJECTS_DIR, entry.name, 'references', ref.filename)
      const dstPath = path.join(GLOBAL_REFS_DIR, ref.filename)
      try {
        // 检查目标是否已存在
        await fs.access(dstPath)
        copied = true
        break
      } catch {
        // 不存在则尝试复制
      }
      try {
        await fs.copyFile(srcPath, dstPath)
        copied = true
        copiedRefs++
        break
      } catch {
        continue
      }
    }
    if (!copied) {
      console.warn(`[migration] 未找到参考图文件: ${ref.filename}`)
    }
  }

  // 写入实体
  const entities: GlobalEntities = {
    characters: dedupedChars,
    scenes: dedupedScenes,
    props: dedupedProps,
  }
  await fs.writeFile(ENTITIES_PATH, JSON.stringify(entities, null, 2), 'utf-8')

  // 写入参考图索引
  const refsArray = Array.from(allRefs.values())
  await fs.writeFile(REFS_INDEX_PATH, JSON.stringify(refsArray, null, 2), 'utf-8')

  // 标记迁移完成
  await fs.writeFile(VERSION_FILE, String(MIGRATION_VERSION), 'utf-8')

  console.log(`[migration] 迁移完成: ${dedupedChars.length} 角色, ${dedupedScenes.length} 场景, ${dedupedProps.length} 道具, ${refsArray.length} 参考图 (复制 ${copiedRefs} 个文件)`)
}

function deduplicateEntities<T extends { id: string; name: string; description?: string }>(
  entities: T[],
  getName: (e: T) => string
): T[] {
  const merged = new Map<string, T>()

  for (const entity of entities) {
    const key = normalizeNameForDedup(getName(entity))
    const existing = merged.get(key)
    if (!existing) {
      merged.set(key, entity)
      continue
    }
    // 同名实体：合并 variants 和 asset_ids（角色）
    const existingAny = existing as any
    const entityAny = entity as any
    if (entityAny.variants && existingAny.variants) {
      const variantMap = new Map<string, any>()
      for (const v of [...existingAny.variants, ...entityAny.variants]) {
        const vKey = v.code ?? v.name
        if (!variantMap.has(vKey) || (v.asset_ids?.length ?? 0) > (variantMap.get(vKey)?.asset_ids?.length ?? 0)) {
          variantMap.set(vKey, v)
        }
      }
      existingAny.variants = Array.from(variantMap.values())
    }
    if (existingAny.asset_ids && entityAny.asset_ids) {
      const idSet = new Set(existingAny.asset_ids)
      for (const aid of entityAny.asset_ids) {
        if (!idSet.has(aid)) {
          existingAny.asset_ids.push(aid)
          idSet.add(aid)
        }
      }
    }
    // 保留描述更长的
    if ((entity.description?.length ?? 0) > (existing.description?.length ?? 0)) {
      existing.description = entity.description
    }
  }

  return Array.from(merged.values())
}
