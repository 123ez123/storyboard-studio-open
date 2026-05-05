import fs from 'fs/promises'
import path from 'path'
import * as fsService from '../../services/fileSystem.js'
import { generateImage, inpaintImage } from '../../services/imageGenerator.js'
import { config } from '../../config.js'
import type { GenerateImageBody, MaterialSource } from '../../types/index.js'
import type { TaskWorkerHandler } from '../worker.js'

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

function deriveReferenceIdsFromShot(
  shot: Awaited<ReturnType<typeof fsService.readShot>>,
  project: Awaited<ReturnType<typeof fsService.readProject>>
): string[] | undefined {
  const ids: string[] = []

  if (shot.scene_id) {
    const scene = project.scenes?.find((s) => s.id === shot.scene_id)
    if (scene?.asset_ids?.length) ids.push(scene.asset_ids[0])
  }

  if (shot.character_bindings?.length) {
    for (const binding of shot.character_bindings) {
      const char = project.characters?.find((c) => c.id === binding.character_id)
      const variant = char?.variants?.find((v) => v.id === binding.variant_id) ?? char?.variants?.[0]
      if (variant?.asset_ids?.length) ids.push(variant.asset_ids[0])
    }
  }

  if (shot.prop_ids?.length) {
    for (const propId of shot.prop_ids) {
      const prop = project.props?.find((p) => p.id === propId)
      if (prop?.asset_ids?.length) ids.push(prop.asset_ids[0])
    }
  }

  return ids.length > 0 ? ids : undefined
}

function deriveMaterialsFromShot(
  shot: Awaited<ReturnType<typeof fsService.readShot>>,
  project: Awaited<ReturnType<typeof fsService.readProject>>
): MaterialSource[] | undefined {
  const materials: MaterialSource[] = []

  if (shot.scene_id) {
    const scene = project.scenes?.find((s) => s.id === shot.scene_id)
    if (scene?.asset_ids?.length) {
      materials.push({ kind: 'asset', asset_id: scene.asset_ids[0] })
    }
  }

  if (shot.character_bindings?.length) {
    for (const binding of shot.character_bindings) {
      const char = project.characters?.find((c) => c.id === binding.character_id)
      const variant = char?.variants?.find((v) => v.id === binding.variant_id) ?? char?.variants?.[0]
      if (variant?.asset_ids?.length) {
        materials.push({ kind: 'asset', asset_id: variant.asset_ids[0] })
      }
    }
  }

  if (shot.prop_ids?.length) {
    for (const propId of shot.prop_ids) {
      const prop = project.props?.find((p) => p.id === propId)
      if (prop?.asset_ids?.length) {
        materials.push({ kind: 'asset', asset_id: prop.asset_ids[0] })
      }
    }
  }

  return materials.length > 0 ? materials : undefined
}

interface ImageGenerateTaskPayload {
  projectId: string
  shotId: string
  body: GenerateImageBody
}

interface ImageInpaintTaskPayload {
  projectId: string
  shotId: string
  prompt?: string
  imageBufferBase64: string
  maskBufferBase64: string
}

export const handleImageGenerateTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as ImageGenerateTaskPayload
  if (!payload?.projectId || !payload?.shotId) {
    throw new Error('无效的图片生成任务参数')
  }

  const shot = await fsService.readShot(payload.projectId, payload.shotId)
  const project = await fsService.readProject(payload.projectId)
  await reportProgress(10)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const derivedRefIds = deriveReferenceIdsFromShot(shot, project)
  const derivedMaterials = deriveMaterialsFromShot(shot, project)
  const effectiveRefIds = payload.body.reference_ids ?? derivedRefIds
  const effectiveMaterials = payload.body.materials ?? derivedMaterials

  const referenceImages = await loadReferenceImages(payload.projectId, effectiveRefIds)
  const materialImages = await loadMaterialImages(payload.projectId, payload.shotId, effectiveMaterials)
  const inlineImages = (payload.body.reference_images ?? []).map((data_url, i) => ({
    id: `inline_${i}`,
    name: '修稿标记',
    type: 'mark' as const,
    mime: data_url.match(/data:([^;]+);/)?.[1] ?? 'image/png',
    data_url,
  }))

  await reportProgress(35)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const result = await generateImage(
    {
      prompt: payload.body.prompt ?? shot.prompt,
      width: payload.body.width ?? project.settings.image_width,
      height: payload.body.height ?? project.settings.image_height,
      size: payload.body.size,
      seed: payload.body.seed,
      steps: payload.body.steps,
      cfg_scale: payload.body.cfg_scale,
      model: payload.body.model,
      imageSize: payload.body.imageSize,
      aspectRatio: payload.body.aspectRatio,
      reference_images: [...referenceImages, ...materialImages, ...inlineImages],
    },
    `镜头 ${payload.shotId}`
  )

  await reportProgress(75)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  await fsService.updateShot(payload.projectId, payload.shotId, {
    reference_ids: effectiveRefIds ?? shot.reference_ids ?? [],
    generation_context: {
      image: {
        materials: effectiveMaterials ?? shot.generation_context?.image.materials ?? [],
      },
      video: {
        start: shot.generation_context?.video.start,
        end: shot.generation_context?.video.end,
        materials: shot.generation_context?.video.materials ?? [],
      },
    },
  })

  const version = await fsService.saveImageVersion(payload.projectId, payload.shotId, result.buffer, {
    model: result.model as any,
    seed: result.seed,
    source: 'generated',
    width: result.width,
    height: result.height,
    steps: result.steps,
  })

  const updatedShot = await fsService.readShot(payload.projectId, payload.shotId)
  await reportProgress(100, { version, shot: updatedShot })
  return { version, shot: updatedShot }
}

export const handleImageInpaintTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as ImageInpaintTaskPayload
  if (!payload?.projectId || !payload?.shotId || !payload.imageBufferBase64 || !payload.maskBufferBase64) {
    throw new Error('无效的局部重绘任务参数')
  }

  const shot = await fsService.readShot(payload.projectId, payload.shotId)
  await reportProgress(15)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const result = await inpaintImage(
    Buffer.from(payload.imageBufferBase64, 'base64'),
    Buffer.from(payload.maskBufferBase64, 'base64'),
    { prompt: payload.prompt || shot.prompt }
  )

  await reportProgress(75)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const version = await fsService.saveImageVersion(payload.projectId, payload.shotId, result.buffer, {
    model: result.model as any,
    seed: result.seed,
    source: 'generated',
  })

  const updatedShot = await fsService.readShot(payload.projectId, payload.shotId)
  await reportProgress(100, { version, shot: updatedShot })
  return { version, shot: updatedShot }
}
