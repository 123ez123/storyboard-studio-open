import fs from 'fs/promises'
import path from 'path'
import { config } from '../config.js'
import * as fsService from './fileSystem.js'
import {
  readRefs,
  writeRefs,
  refsDir,
  updateCharacterEntity,
  updateSceneEntity,
  updatePropEntity,
} from '../routes/references.js'
import type { AssetType, RefAsset } from '../types/index.js'

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

interface SyncResult {
  imported: number
  matchedEntities: string[]
  unmatchedFiles: string[]
}

function isImageFile(filePath: string): boolean {
  return IMAGE_EXTS.has(path.extname(filePath).toLowerCase())
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[_\s\-]+/g, '')
}

function matchFileToEntity(fileStem: string, entityName: string): boolean {
  const a = normalizeName(fileStem)
  const b = normalizeName(entityName)
  return a === b || a.startsWith(b) || b.startsWith(a)
}

async function scanDirectory(dirPath: string): Promise<string[]> {
  const files: string[] = []
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name)
      if (entry.isFile() && isImageFile(entry.name)) {
        files.push(fullPath)
      } else if (entry.isDirectory()) {
        const nested = await scanDirectory(fullPath)
        files.push(...nested)
      }
    }
  } catch {
    // 目录不存在或无权访问时静默返回空数组
  }
  return files
}

export async function syncAssetsForProject(projectId: string): Promise<SyncResult> {
  const project = await fsService.readProject(projectId)
  const assetsBaseDir = config.assetsDir.replace(/\//g, path.sep)

  const refs = await readRefs(projectId)
  const importedAssets: RefAsset[] = []
  const matchedEntities = new Set<string>()
  const unmatchedFiles: string[] = []

  const categories: Array<{ type: AssetType; dirName: string }> = [
    { type: 'character', dirName: 'characters' },
    { type: 'scene', dirName: 'scenes' },
    { type: 'prop', dirName: 'props' },
  ]

  for (const { type, dirName } of categories) {
    const categoryDir = path.join(assetsBaseDir, dirName)
    const files = await scanDirectory(categoryDir)

    // 收集当前项目已存在的实体名称
    const existingNames = new Set<string>()
    if (type === 'character') {
      project.characters?.forEach((c) => existingNames.add(c.name))
    } else if (type === 'scene') {
      project.scenes?.forEach((s) => existingNames.add(s.name))
    } else if (type === 'prop') {
      project.props?.forEach((p) => existingNames.add(p.name))
    }

    for (const filePath of files) {
      const fileName = path.basename(filePath)
      const fileStem = path.parse(filePath).name
      const relativeToCategory = path.relative(categoryDir, filePath)
      const pathParts = relativeToCategory.split(path.sep)

      // 去重：已通过相同 source_path 导入则跳过
      const alreadyImported = refs.some((r) => r.source_path === filePath)
      if (alreadyImported) continue

      // 匹配实体名称
      let matchedEntity: string | undefined
      for (const name of existingNames) {
        if (matchFileToEntity(fileStem, name)) {
          matchedEntity = name
          break
        }
      }

      // 若未匹配到现有实体，尝试从目录结构推断
      if (!matchedEntity && pathParts.length > 1) {
        const parentDirName = pathParts[0]
        for (const name of existingNames) {
          if (matchFileToEntity(parentDirName, name)) {
            matchedEntity = name
            break
          }
        }
        if (!matchedEntity) {
          matchedEntity = parentDirName
        }
      }

      if (!matchedEntity) {
        matchedEntity = fileStem
      }

      if (!matchedEntity) {
        unmatchedFiles.push(filePath)
        continue
      }

      matchedEntities.add(matchedEntity)

      // 复制到项目 references/
      const ext = path.extname(filePath) || '.png'
      const id = `ref_${Date.now()}${Math.floor(Math.random() * 900 + 100)}`
      const filename = `${id}${ext}`
      const targetDir = refsDir(projectId)
      await fs.mkdir(targetDir, { recursive: true })
      await fs.copyFile(filePath, path.join(targetDir, filename))

      // 解析角色变体（编号_名称）
      let variantCode: string | undefined
      let variantName: string | undefined
      if (type === 'character') {
        const variantMatch = fileStem.match(/^(\d+)\s*[._\-]\s*(.+)$/)
        if (variantMatch) {
          variantCode = variantMatch[1]
          variantName = variantMatch[2]
        }
      }

      const meta: RefAsset = {
        id,
        filename,
        name: fileStem,
        type,
        uploaded_at: new Date().toISOString(),
        entity_id: matchedEntity,
        variant_code: variantCode,
        source_path: filePath,
      }
      refs.push(meta)
      importedAssets.push(meta)

      // 更新项目实体
      if (type === 'character') {
        updateCharacterEntity(
          project,
          { entityId: matchedEntity, variantCode, variantName: variantName || variantCode || fileStem },
          id
        )
      } else if (type === 'scene') {
        updateSceneEntity(project, { entityId: matchedEntity }, id)
      } else if (type === 'prop') {
        updatePropEntity(project, { entityId: matchedEntity }, id)
      }
    }
  }

  if (importedAssets.length > 0) {
    await writeRefs(projectId, refs)
    project.updated_at = new Date().toISOString()
    await fsService.writeProject(project)
  }

  return {
    imported: importedAssets.length,
    matchedEntities: Array.from(matchedEntities),
    unmatchedFiles,
  }
}
