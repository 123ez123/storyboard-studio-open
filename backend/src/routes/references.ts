import type { FastifyInstance } from 'fastify'
import path from 'path'
import fs from 'fs/promises'
import { config } from '../config.js'
import type { AssetType, RefAsset } from '../types/index.js'

const PROJECTS_DIR = config.projectsDir.replace(/\//g, path.sep)

function refsDir(projectId: string) {
  return path.join(PROJECTS_DIR, projectId, 'references')
}
function refsJson(projectId: string) {
  return path.join(refsDir(projectId), 'index.json')
}

function normalizeAssetType(type: string | undefined): AssetType {
  if (type === 'character' || type === 'scene' || type === 'prop') return type
  if (type === 'style') return 'scene'
  return 'prop'
}

async function readRefs(projectId: string): Promise<RefAsset[]> {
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

async function writeRefs(projectId: string, refs: RefAsset[]) {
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

      for (const filePath of paths) {
        try {
          const ext = path.extname(filePath) || '.png'
          const id = `ref_${Date.now()}${Math.floor(Math.random() * 900 + 100)}`
          const filename = `${id}${ext}`
          await fs.copyFile(filePath, path.join(refsDir(request.params.id), filename))
          const meta: RefAsset = {
            id,
            filename,
            name: path.basename(filePath),
            type: assetType,
            uploaded_at: new Date().toISOString(),
          }
          refs.push(meta)
          imported.push(meta)
        } catch {
        }
      }

      await writeRefs(request.params.id, refs)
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
