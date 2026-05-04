import type { FastifyInstance } from 'fastify'
import * as fsService from '../services/fileSystem.js'
import { generateImage, inpaintImage } from '../services/imageGenerator.js'
import { broadcast } from '../services/sse.js'
import type { GenerateImageBody, MaterialSource } from '../types/index.js'
import { config } from '../config.js'
import fs from 'fs/promises'
import path from 'path'

const REFERENCES_DIRNAME = 'references'

async function readReferenceIndex(projectId: string) {
  const refsDir = path.join(config.projectsDir.replace(/\//g, path.sep), projectId, REFERENCES_DIRNAME)
  const refsIndex = path.join(refsDir, 'index.json')

  let refs: Array<{ id: string; filename: string; type: string; name: string }> = []
  try {
    const raw = await fs.readFile(refsIndex, 'utf-8')
    refs = JSON.parse(raw)
  } catch {
    return { refsDir, refs: [] }
  }

  return { refsDir, refs }
}

async function loadReferenceImages(projectId: string, referenceIds: string[] | undefined) {
  if (!referenceIds?.length) return []

  const { refsDir, refs } = await readReferenceIndex(projectId)
  const selected = refs.filter((item) => referenceIds.includes(item.id))

  return Promise.all(selected.map(async (item) => {
    const filePath = path.join(refsDir, item.filename)
    const buffer = await fs.readFile(filePath)
    const ext = path.extname(item.filename).toLowerCase()
    const mime = ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
          ? 'image/gif'
          : 'image/png'
    return {
      id: item.id,
      name: item.name,
      type: item.type,
      mime,
      data_url: `data:${mime};base64,${buffer.toString('base64')}`,
    }
  }))
}

async function loadReferenceAssetImage(projectId: string, assetId: string) {
  const { refsDir, refs } = await readReferenceIndex(projectId)
  const target = refs.find((item) => item.id === assetId)
  if (!target) {
    throw new Error('未找到项目资产')
  }

  const filePath = path.join(refsDir, target.filename)
  const buffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = ext === '.jpg' || ext === '.jpeg'
    ? 'image/jpeg'
    : ext === '.webp'
      ? 'image/webp'
      : ext === '.gif'
        ? 'image/gif'
        : 'image/png'

  return {
    id: target.id,
    name: target.name,
    type: target.type,
    mime,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadShotVersionMaterial(projectId: string, shotId: string, version: number) {
  const shot = await fsService.readShot(projectId, shotId)
  const target = shot.versions.find((item) => item.version === version)
  if (!target) {
    throw new Error(`未找到版本 v${version}`)
  }
  if ((target.media_type ?? 'image') !== 'image') {
    throw new Error(`版本 v${version} 不是图片，不能作为参考素材`)
  }

  const filePath = fsService.getMediaPath(projectId, shotId, target.filename)
  const buffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = target.mime ?? (
    ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
          ? 'image/gif'
          : 'image/png'
  )

  return {
    id: `version_${version}`,
    name: `镜头版本 v${version}`,
    type: 'shot-version',
    mime,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadMaterialImages(projectId: string, shotId: string, materials: MaterialSource[] | undefined) {
  if (!materials?.length) return []

  return Promise.all(materials.map((material) => {
    if (material.kind === 'asset') {
      return loadReferenceAssetImage(projectId, material.asset_id)
    }
    return loadShotVersionMaterial(projectId, shotId, material.version)
  }))
}

export async function imagesRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string; shotId: string }; Body: GenerateImageBody }>(
    '/projects/:id/shots/:shotId/generate',
    async (request, reply) => {
      try {
        const shot = await fsService.readShot(request.params.id, request.params.shotId)
        const project = await fsService.readProject(request.params.id)

        const referenceImages = await loadReferenceImages(request.params.id, request.body.reference_ids)
        const materialImages = await loadMaterialImages(request.params.id, request.params.shotId, request.body.materials)

        const inlineImages = (request.body.reference_images ?? []).map((data_url, i) => ({
          id: `inline_${i}`,
          name: '修稿标记',
          type: 'mark' as const,
          mime: data_url.match(/data:([^;]+);/)?.[1] ?? 'image/png',
          data_url,
        }))

        const result = await generateImage(
          {
            prompt: request.body.prompt ?? shot.prompt,
            width: request.body.width ?? project.settings.image_width,
            height: request.body.height ?? project.settings.image_height,
            size: request.body.size,
            seed: request.body.seed,
            steps: request.body.steps,
            cfg_scale: request.body.cfg_scale,
            model: request.body.model,
            imageSize: request.body.imageSize,
            aspectRatio: request.body.aspectRatio,
            reference_images: [...referenceImages, ...materialImages, ...inlineImages],
          },
          `镜头 ${request.params.shotId}`
        )

        if (request.body.reference_ids || request.body.materials) {
          await fsService.updateShot(request.params.id, request.params.shotId, {
            reference_ids: request.body.reference_ids ?? shot.reference_ids ?? [],
            generation_context: {
              image: {
                materials: request.body.materials ?? shot.generation_context?.image.materials ?? [],
              },
              video: {
                start: shot.generation_context?.video.start,
                end: shot.generation_context?.video.end,
                materials: shot.generation_context?.video.materials ?? [],
              },
            },
          })
        }

        const version = await fsService.saveImageVersion(
          request.params.id,
          request.params.shotId,
          result.buffer,
          {
            model: result.model as any,
            seed: result.seed,
            source: 'generated',
            width: result.width,
            height: result.height,
            steps: result.steps,
          }
        )

        const updatedShot = await fsService.readShot(request.params.id, request.params.shotId)
        broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '生成失败'
        return reply.code(500).send({ error: 'GENERATE_FAILED', message: msg })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/upload',
    async (request, reply) => {
      try {
        const data = await request.file()
        if (!data) {
          return reply.code(400).send({ error: 'NO_FILE', message: '未找到上传文件' })
        }

        const chunks: Buffer[] = []
        for await (const chunk of data.file) {
          chunks.push(chunk)
        }
        const buffer = Buffer.concat(chunks)

        const version = await fsService.saveImageVersion(
          request.params.id,
          request.params.shotId,
          buffer,
          { model: 'uploaded', source: 'uploaded' }
        )

        const updatedShot = await fsService.readShot(request.params.id, request.params.shotId)
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '上传失败'
        return reply.code(500).send({ error: 'UPLOAD_FAILED', message: msg })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/inpaint',
    async (request, reply) => {
      try {
        const parts = request.parts()
        let imageBuffer: Buffer | null = null
        let maskBuffer: Buffer | null = null
        let prompt = ''

        for await (const part of parts) {
          if (part.type === 'file') {
            const chunks: Buffer[] = []
            for await (const chunk of part.file) {
              chunks.push(chunk)
            }
            if (part.fieldname === 'image') imageBuffer = Buffer.concat(chunks)
            if (part.fieldname === 'mask') maskBuffer = Buffer.concat(chunks)
          } else {
            if (part.fieldname === 'prompt') prompt = part.value as string
          }
        }

        if (!imageBuffer || !maskBuffer) {
          return reply.code(400).send({ error: 'MISSING_FILES', message: '需要同时上传 image 和 mask' })
        }

        const shot = await fsService.readShot(request.params.id, request.params.shotId)
        const result = await inpaintImage(imageBuffer, maskBuffer, {
          prompt: prompt || shot.prompt,
        })

        const version = await fsService.saveImageVersion(
          request.params.id,
          request.params.shotId,
          result.buffer,
          { model: result.model as any, seed: result.seed, source: 'generated' }
        )

        const updatedShot = await fsService.readShot(request.params.id, request.params.shotId)
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '局部重绘失败'
        return reply.code(500).send({ error: 'INPAINT_FAILED', message: msg })
      }
    }
  )

  fastify.post<{ Params: { id: string; shotId: string } }>(
    '/projects/:id/shots/:shotId/sketch',
    async (request, reply) => {
      try {
        const data = await request.file()
        if (!data) {
          return reply.code(400).send({ error: 'NO_FILE', message: '未找到草图文件' })
        }

        const chunks: Buffer[] = []
        for await (const chunk of data.file) {
          chunks.push(chunk)
        }
        const buffer = Buffer.concat(chunks)

        const version = await fsService.saveImageVersion(
          request.params.id,
          request.params.shotId,
          buffer,
          { model: 'sketch', source: 'sketch' }
        )

        const updatedShot = await fsService.readShot(request.params.id, request.params.shotId)
        return { version, shot: updatedShot }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '草图保存失败'
        return reply.code(500).send({ error: 'SKETCH_FAILED', message: msg })
      }
    }
  )

  fastify.patch<{ Params: { id: string; shotId: string; version: string } }>(
    '/projects/:id/shots/:shotId/approve/:version',
    async (request, reply) => {
      try {
        const version = parseInt(request.params.version, 10)
        const shot = await fsService.updateShot(request.params.id, request.params.shotId, {
          approved_version: version,
          current_version: version,
        })
        return shot
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )
}
