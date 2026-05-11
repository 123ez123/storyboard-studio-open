import fs from 'fs/promises'
import path from 'path'
import { config } from '../config.js'
import * as fsService from './fileSystem.js'
import {
  updateCharacterEntity,
  updateSceneEntity,
  updatePropEntity,
  matchAssetNameToEntity,
} from '../routes/references.js'
import type { AssetType, RefAsset } from '../types/index.js'

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

export interface SyncResult {
  imported: number
  matchedEntities: string[]
  unmatchedFiles: string[]
}

function isImageFile(filePath: string): boolean {
  return IMAGE_EXTS.has(path.extname(filePath).toLowerCase())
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

export async function syncGlobalAssets(): Promise<SyncResult> {
  const globalEntities = await fsService.readGlobalEntities()
  const assetsBaseDir = config.assetsDir.replace(/\//g, path.sep)

  const refs = await fsService.readGlobalRefs()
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

    // 收集全局已有实体名称
    const existingNames = new Set<string>()
    if (type === 'character') {
      globalEntities.characters.forEach((c) => existingNames.add(c.name))
    } else if (type === 'scene') {
      globalEntities.scenes.forEach((s) => existingNames.add(s.name))
    } else if (type === 'prop') {
      globalEntities.props.forEach((p) => existingNames.add(p.name))
    }

    for (const filePath of files) {
      const fileStem = path.parse(filePath).name
      const relativeToCategory = path.relative(categoryDir, filePath)
      const pathParts = relativeToCategory.split(path.sep)

      // 去重：已通过相同 source_path 导入则跳过
      if (refs.some((r) => r.source_path === filePath)) continue

      // 匹配实体名称
      let matchedEntity: string | undefined
      for (const name of existingNames) {
        if (matchAssetNameToEntity(fileStem, name)) {
          matchedEntity = name
          break
        }
      }

      // 若未匹配到现有实体，尝试从目录结构推断
      if (!matchedEntity && pathParts.length > 1) {
        const parentDirName = pathParts[0]
        for (const name of existingNames) {
          if (matchAssetNameToEntity(parentDirName, name)) {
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

      // 复制到全局 references/
      const ext = path.extname(filePath) || '.png'
      const id = `ref_${Date.now()}${Math.floor(Math.random() * 900 + 100)}`
      const filename = `${id}${ext}`
      const targetDir = fsService.globalRefsDir()
      await fs.mkdir(targetDir, { recursive: true })
      await fs.copyFile(filePath, path.join(targetDir, filename))

      // 解析角色变体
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

      // 更新全局实体
      if (type === 'character') {
        updateCharacterEntity(
          globalEntities,
          { entityId: matchedEntity, variantCode, variantName: variantName || variantCode || fileStem },
          id
        )
      } else if (type === 'scene') {
        updateSceneEntity(globalEntities, { entityId: matchedEntity }, id)
      } else if (type === 'prop') {
        updatePropEntity(globalEntities, { entityId: matchedEntity }, id)
      }
    }
  }

  if (importedAssets.length > 0) {
    await fsService.writeGlobalRefs(refs)
    await fsService.writeGlobalEntities(globalEntities)
  }

  return {
    imported: importedAssets.length,
    matchedEntities: Array.from(matchedEntities),
    unmatchedFiles,
  }
}
