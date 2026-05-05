import type { FastifyInstance } from 'fastify'
import path from 'path'
import fs from 'fs/promises'
import { config } from '../config.js'
import * as fsService from '../services/fileSystem.js'
import type { AssetType, RefAsset, Character, CharacterVariant, Scene, Prop } from '../types/index.js'

const PROJECTS_DIR = config.projectsDir.replace(/\//g, path.sep)

export function parseAssetPath(filePath: string, assetType: AssetType): {
  name: string
  entityId?: string
  variantCode?: string
  variantName?: string
} {
  const parsed = path.parse(filePath)
  const segments = parsed.dir.split(path.sep).filter(Boolean)
  const parentDir = segments.length > 0 ? segments[segments.length - 1] : ''
  const fileName = parsed.name

  // 人物/人物名/状态编号_状态名.png
  // 场景/场景名.png
  // 道具/道具名.png
  if (assetType === 'character') {
    const variantMatch = fileName.match(/^(\d+)\s*[._\-]\s*(.+)$/)
    const variantCode = variantMatch ? variantMatch[1] : undefined
    const variantName = variantMatch ? variantMatch[2] : fileName
    const entityName = parentDir || fileName
    return {
      name: entityName,
      entityId: entityName,
      variantCode,
      variantName: variantName || fileName,
    }
  }

  // 场景和道具直接用父目录名或文件名
  const entityName = parentDir || fileName
  return {
    name: entityName,
    entityId: entityName,
  }
}

export function updateCharacterEntity(
  project: { characters?: Character[] },
  parsed: { entityId: string; variantCode?: string; variantName?: string },
  assetId: string
) {
  if (!project.characters) project.characters = []

  let char = project.characters.find((c) => c.name === parsed.entityId)
  if (!char) {
    char = {
      id: `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.entityId,
      description: '',
      variants: [],
    }
    project.characters.push(char)
  }

  const variantCode = parsed.variantCode || 'default'
  let variant = char.variants.find((v) => v.code === variantCode)
  if (!variant) {
    variant = {
      id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: variantCode,
      name: parsed.variantName || variantCode,
      description: '',
      asset_ids: [],
    }
    char.variants.push(variant)
  }

  if (!variant.asset_ids.includes(assetId)) {
    variant.asset_ids.push(assetId)
  }

  if (!char.default_variant_id) {
    char.default_variant_id = variant.id
  }
}

export function updateSceneEntity(
  project: { scenes?: Scene[] },
  parsed: { entityId: string },
  assetId: string
) {
  if (!project.scenes) project.scenes = []
  let scene = project.scenes.find((s) => s.name === parsed.entityId)
  if (!scene) {
    scene = {
      id: `scene_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.entityId,
      description: '',
      asset_ids: [],
    }
    project.scenes.push(scene)
  }
  if (!scene.asset_ids.includes(assetId)) {
    scene.asset_ids.push(assetId)
  }
}

export function updatePropEntity(
  project: { props?: Prop[] },
  parsed: { entityId: string },
  assetId: string
) {
  if (!project.props) project.props = []
  let prop = project.props.find((p) => p.name === parsed.entityId)
  if (!prop) {
    prop = {
      id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.entityId,
      description: '',
      asset_ids: [],
    }
    project.props.push(prop)
  }
  if (!prop.asset_ids.includes(assetId)) {
    prop.asset_ids.push(assetId)
  }
}

export function refsDir(projectId: string) {
  return path.join(PROJECTS_DIR, projectId, 'references')
}
export function refsJson(projectId: string) {
  return path.join(refsDir(projectId), 'index.json')
}

export function normalizeAssetType(type: string | undefined): AssetType {
  if (type === 'character' || type === 'scene' || type === 'prop') return type
  if (type === 'style') return 'scene'
  return 'prop'
}

export async function readRefs(projectId: string): Promise<RefAsset[]> {
  try {
    const raw = await fs.readFile(refsJson(projectId), 'utf-8')
    const parsed = JSON.parse(raw) as Array<RefAsset & { type?: string }>
    return parsed.map((item) => ({
      ...item,
      type: normalizeAssetType(item.type),
    }))
  } catch {
    return []
  }
}

export async function writeRefs(projectId: string, refs: RefAsset[]) {
  await fs.mkdir(refsDir(projectId), { recursive: true })
  await fs.writeFile(refsJson(projectId), JSON.stringify(refs, null, 2))
}

export async function referencesRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { id: string } }>(
    '/projects/:id/references',
    async (request, reply) => {
      try {
        return await readRefs(request.params.id)
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )

  fastify.post<{ Params: { id: string } }>(
    '/projects/:id/references',
    async (request, reply) => {
      const parts = request.parts()
      let fileBuffer: Buffer | null = null
      let originalName = 'reference.png'
      let refType: AssetType = 'prop'
      let refName = ''

      for await (const part of parts) {
        if (part.type === 'file') {
          const chunks: Buffer[] = []
          for await (const chunk of part.file) chunks.push(chunk)
          fileBuffer = Buffer.concat(chunks)
          originalName = part.filename || 'reference.png'
        } else {
          if (part.fieldname === 'type') refType = normalizeAssetType(String(part.value))
          if (part.fieldname === 'name') refName = part.value as string
        }
      }

      if (!fileBuffer) {
        return reply.code(400).send({ error: 'NO_FILE', message: '未找到文件' })
      }

      const id = `ref_${Date.now()}`
      const ext = path.extname(originalName) || '.png'
      const filename = `${id}${ext}`

      await fs.mkdir(refsDir(request.params.id), { recursive: true })
      await fs.writeFile(path.join(refsDir(request.params.id), filename), fileBuffer)

      const refs = await readRefs(request.params.id)
      const meta: RefAsset = {
        id,
        filename,
        name: refName || originalName,
        type: refType,
        uploaded_at: new Date().toISOString(),
      }
      refs.push(meta)
      await writeRefs(request.params.id, refs)

      return reply.code(201).send(meta)
    }
  )

  fastify.post<{ Params: { id: string }; Body: { paths: string[]; type?: AssetType | string } }>(
    '/projects/:id/references/import',
    async (request, reply) => {
      const { paths, type = 'prop' } = request.body
      if (!paths?.length) {
        return reply.code(400).send({ error: 'NO_PATHS', message: '未提供文件路径' })
      }

      const assetType = normalizeAssetType(type)
      const imported: RefAsset[] = []
      const refs = await readRefs(request.params.id)
      await fs.mkdir(refsDir(request.params.id), { recursive: true })

      const project = await fsService.readProject(request.params.id)
      if (!project.characters) project.characters = []
      if (!project.scenes) project.scenes = []
      if (!project.props) project.props = []

      for (const filePath of paths) {
        try {
          const ext = path.extname(filePath) || '.png'
          const id = `ref_${Date.now()}${Math.floor(Math.random() * 900 + 100)}`
          const filename = `${id}${ext}`
          await fs.copyFile(filePath, path.join(refsDir(request.params.id), filename))

          // 解析本地路径结构自动匹配实体
          const parsed = parseAssetPath(filePath, assetType)

          const meta: RefAsset = {
            id,
            filename,
            name: parsed.name || path.basename(filePath),
            type: assetType,
            uploaded_at: new Date().toISOString(),
            entity_id: parsed.entityId,
            variant_code: parsed.variantCode,
            source_path: filePath,
          }
          refs.push(meta)
          imported.push(meta)

          // 更新项目实体结构
          const entityId = parsed.entityId
          if (entityId) {
            if (assetType === 'character') {
              updateCharacterEntity(project, { ...parsed, entityId }, id)
            } else if (assetType === 'scene') {
              updateSceneEntity(project, { entityId }, id)
            } else if (assetType === 'prop') {
              updatePropEntity(project, { entityId }, id)
            }
          }
        } catch {
          // ignore individual file failures
        }
      }

      await writeRefs(request.params.id, refs)
      project.updated_at = new Date().toISOString()
      await fsService.writeProject(project)

      return reply.code(201).send(imported)
    }
  )

  fastify.delete<{ Params: { id: string; refId: string } }>(
    '/projects/:id/references/:refId',
    async (request, reply) => {
      const refs = await readRefs(request.params.id)
      const target = refs.find(r => r.id === request.params.refId)
      if (!target) return reply.code(404).send({ error: 'NOT_FOUND', message: '参考图不存在' })

      try {
        await fs.unlink(path.join(refsDir(request.params.id), target.filename))
      } catch {}

      const updated = refs.filter(r => r.id !== request.params.refId)
      await writeRefs(request.params.id, updated)
      return reply.code(204).send()
    }
  )
}
