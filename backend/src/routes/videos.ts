import type { FastifyInstance } from 'fastify'
import fs from 'fs/promises'
import path from 'path'
import { config } from '../config.js'
import * as fsService from '../services/fileSystem.js'
import { generateVideo, type VideoAspectRatio, type VideoGenerateMode, type VideoModel } from '../services/videoGenerator.js'
import { broadcast } from '../services/sse.js'
import type { MaterialSource } from '../types/index.js'

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

async function loadShotVersionImage(projectId: string, shotId: string, version: number) {
  const shot = await fsService.readShot(projectId, shotId)
  const target = shot.versions.find((item) => item.version === version)
  if (!target) {
    throw new Error(`未找到版本 v${version}`)
  }
  if ((target.media_type ?? 'image') !== 'image') {
    throw new Error(`版本 v${version} 不是图片，不能作为视频输入`)
  }

  const filePath = fsService.getMediaPath(projectId, shotId, target.filename)
  const buffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = target.mime ?? IMAGE_MIME_BY_EXT[ext] ?? 'image/png'

  return {
    filename: target.filename,
    mime,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadReferenceAssetImage(projectId: string, assetId: string) {
  const refsDir = path.join(config.projectsDir.replace(/\//g, path.sep), projectId, 'references')
  const refsIndex = path.join(refsDir, 'index.json')
  const raw = await fs.readFile(refsIndex, 'utf-8')
  const refs = JSON.parse(raw) as Array<{ id: string; filename: string }>
  const target = refs.find((item) => item.id === assetId)
  if (!target) {
    throw new Error('未找到项目资产')
  }

  const filePath = path.join(refsDir, target.filename)
  const buffer = await fs.readFile(filePath)
  const ext = path.extname(target.filename).toLowerCase()
  const mime = IMAGE_MIME_BY_EXT[ext] ?? 'image/png'

  return {
    filename: target.filename,
    mime,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadMaterialImage(projectId: string, shotId: string, material: MaterialSource) {
  if (material.kind === 'asset') {
    return loadReferenceAssetImage(projectId, material.asset_id)
  }
  return loadShotVersionImage(projectId, shotId, material.version)
}

export async function videosRoutes(fastify: FastifyInstance) {
  fastify.post<{
    Params: { id: string; shotId: string }
    Body: {
      model: VideoModel
      mode: VideoGenerateMode
      prompt?: string
      start_version?: number
      end_version?: number
      start_material?: MaterialSource
      end_material?: MaterialSource
      materials?: MaterialSource[]
      duration?: number
      aspect_ratio?: VideoAspectRatio
      seed?: number
    }
  }>(
    '/projects/:id/shots/:shotId/videos/generate',
    async (request, reply) => {
      if (!config.video.enabled) {
        return reply.code(503).send({ error: 'VIDEO_DISABLED', message: '视频生成功能未启用' })
      }

      try {
        const shot = await fsService.readShot(request.params.id, request.params.shotId)
        const startSource = request.body.start_material
          ?? (request.body.start_version ? { kind: 'shot-version', version: request.body.start_version } as MaterialSource : undefined)
        const endSource = request.body.end_material
          ?? (request.body.end_version ? { kind: 'shot-version', version: request.body.end_version } as MaterialSource : undefined)

        if (!startSource) {
          return reply.code(400).send({ error: 'START_REQUIRED', message: '请选择起始素材' })
        }

        const startImage = await loadMaterialImage(request.params.id, request.params.shotId, startSource)
        const endImage = request.body.mode === 'first-last-frame' && endSource
          ? await loadMaterialImage(request.params.id, request.params.shotId, endSource)
          : undefined

        if (request.body.mode === 'first-last-frame' && !endImage) {
          return reply.code(400).send({ error: 'END_VERSION_REQUIRED', message: '首尾帧模式需要选择尾帧' })
        }

        const extraImages = request.body.materials?.length
          ? await Promise.all(request.body.materials.map((item) => loadMaterialImage(request.params.id, request.params.shotId, item)))
          : undefined

        const result = await generateVideo({
          model: request.body.model,
          mode: request.body.mode,
          prompt: request.body.prompt ?? shot.prompt,
          startImage,
          endImage,
          referenceImages: extraImages,
          duration: request.body.duration,
          aspectRatio: request.body.aspect_ratio,
          seed: request.body.seed,
        })

        await fsService.updateShot(request.params.id, request.params.shotId, {
          generation_context: {
            image: {
              materials: shot.generation_context?.image.materials ?? [],
            },
            video: {
              start: startSource,
              end: request.body.mode === 'first-last-frame' ? endSource : undefined,
              materials: request.body.materials ?? shot.generation_context?.video.materials ?? [],
            },
          },
        })

        const version = await fsService.saveMediaVersion(
          request.params.id,
          request.params.shotId,
          result.buffer,
          {
            extension: result.extension,
            model: result.model,
            media_type: 'video',
            mime: result.mime,
            posterBuffer: result.posterBuffer,
            posterExtension: result.posterExtension,
            duration_ms: result.durationMs,
            provider: result.provider,
            provider_job_id: result.providerJobId,
            status: 'completed',
            source: 'generated',
            seed: request.body.seed,
            width: result.width,
            height: result.height,
          }
        )

        const updatedShot = await fsService.readShot(request.params.id, request.params.shotId)
        broadcast('shot:updated', { project_id: request.params.id, shot_id: request.params.shotId })
        return { version, shot: updatedShot, video_enabled: config.video.enabled }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '视频生成失败'
        return reply.code(500).send({ error: 'VIDEO_GENERATE_FAILED', message: msg })
      }
    }
  )
}
