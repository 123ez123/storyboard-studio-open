import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import * as fsService from '../../services/fileSystem.js'
import { generateImage, inpaintImage, type GenerateReferenceImage } from '../../services/imageGenerator.js'
import { config } from '../../config.js'
import type { CharacterBinding, GenerateImageBody, MaterialSource, RefAsset } from '../../types/index.js'
import type { TaskWorkerHandler } from '../worker.js'
import { getAssetFile } from '../../services/assetCatalogDb.js'

const REF_MAX_PX = 1536

async function resizeReferenceImage(buffer: Buffer): Promise<{ buffer: Buffer; mime: string }> {
  try {
    const image = sharp(buffer)
    const metadata = await image.metadata()
    const width = metadata.width ?? REF_MAX_PX * 2
    const height = metadata.height ?? REF_MAX_PX * 2
    if (width <= REF_MAX_PX && height <= REF_MAX_PX) {
      return { buffer, mime: 'image/png' }
    }
    const resized = await image
      .resize(REF_MAX_PX, REF_MAX_PX, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer()
    return { buffer: resized, mime: 'image/jpeg' }
  } catch {
    return { buffer, mime: 'image/png' }
  }
}

async function readGlobalRefIndex() {
  const refsDir = fsService.globalRefsDir()
  const refs = await fsService.readGlobalRefs()
  return { refsDir, refs }
}

async function loadReferenceImages(_projectId: string, referenceIds: string[] | undefined): Promise<GenerateReferenceImage[]> {
  if (!referenceIds?.length) return []

  const { refsDir, refs } = await readGlobalRefIndex()
  const selected = refs.filter((item) => referenceIds.includes(item.id))

  return Promise.all(selected.map(async (item) => {
    const filePath = path.join(refsDir, item.filename)
    const rawBuffer = await fs.readFile(filePath)
    const { buffer, mime } = await resizeReferenceImage(rawBuffer)
    return {
      id: item.id,
      name: item.name,
      type: item.type,
      mime,
      filename: item.filename,
      buffer,
      data_url: `data:${mime};base64,${buffer.toString('base64')}`,
    }
  }))
}

async function loadReferenceAssetImage(_projectId: string, assetId: string): Promise<GenerateReferenceImage> {
  const { refsDir, refs } = await readGlobalRefIndex()
  const target = refs.find((item) => item.id === assetId)
  if (!target) {
    throw new Error('未找到项目资产')
  }

  const filePath = path.join(refsDir, target.filename)
  const rawBuffer = await fs.readFile(filePath)
  const { buffer, mime } = await resizeReferenceImage(rawBuffer)

  return {
    id: target.id,
    name: target.name,
    type: target.type,
    mime,
    filename: target.filename,
    buffer,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadAssetCatalogFileImage(fileId: string): Promise<GenerateReferenceImage> {
  const target = getAssetFile(fileId)
  if (!target) {
    throw new Error('未找到资产库文件')
  }

  const rawBuffer = await fs.readFile(target.file_path)
  const { buffer, mime } = await resizeReferenceImage(rawBuffer)

  return {
    id: target.id,
    name: target.display_name || target.original_name,
    type: 'asset-catalog-file',
    mime,
    filename: target.original_name,
    buffer,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadShotVersionMaterial(projectId: string, shotId: string, version: number): Promise<GenerateReferenceImage> {
  const shot = await fsService.readShot(projectId, shotId)
  const target = shot.versions.find((item) => item.version === version)
  if (!target) {
    throw new Error(`未找到版本 v${version}`)
  }
  if ((target.media_type ?? 'image') !== 'image') {
    throw new Error(`版本 v${version} 不是图片，不能作为参考素材`)
  }

  const filePath = fsService.getMediaPath(projectId, shotId, target.filename)
  const rawBuffer = await fs.readFile(filePath)
  const { buffer, mime } = await resizeReferenceImage(rawBuffer)

  return {
    id: `version_${version}`,
    name: `镜头版本 v${version}`,
    type: 'shot-version',
    mime,
    filename: target.filename,
    buffer,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
  }
}

async function loadMaterialImages(projectId: string, shotId: string, materials: MaterialSource[] | undefined) {
  if (!materials?.length) return []

  return Promise.all(materials.map((material) => {
    if (material.kind === 'asset') {
      return loadReferenceAssetImage(projectId, material.asset_id)
    }
    if (material.kind === 'asset-catalog-file') {
      return loadAssetCatalogFileImage(material.file_id)
    }
    return loadShotVersionMaterial(projectId, shotId, material.version)
  }))
}

function uniqueAssetIds(ids: string[]) {
  return Array.from(new Set(ids))
}

function uniqueMaterials(materials: MaterialSource[]) {
  const seen = new Set<string>()
  return materials.filter((item) => {
    const key = item.kind === 'asset'
      ? `asset:${item.asset_id}`
      : item.kind === 'asset-catalog-file'
        ? `catalog:${item.file_id}`
        : `version:${item.version}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function findFallbackRefsByEntity(refs: RefAsset[], type: RefAsset['type'], entityKeys: string[]) {
  if (!entityKeys.length) return []
  const keySet = new Set(entityKeys.filter(Boolean).map((key) => key.trim().toLowerCase()))
  return refs.filter((ref) => ref.type === type && ref.entity_id && keySet.has(ref.entity_id.trim().toLowerCase()))
}

function resolveSceneAssetIds(
  shot: Awaited<ReturnType<typeof fsService.readShot>>,
  globalEntities: Awaited<ReturnType<typeof fsService.readGlobalEntities>>,
  refs: RefAsset[]
): string[] {
  if (!shot.scene_id) return []
  const scene = globalEntities.scenes.find((item) => item.id === shot.scene_id)
  if (scene?.asset_ids?.length) return uniqueAssetIds(scene.asset_ids)
  if (!scene) return []
  return uniqueAssetIds(findFallbackRefsByEntity(refs, 'scene', [scene.id, scene.name]).map((item) => item.id))
}

function resolveCharacterAssetIds(
  binding: CharacterBinding,
  globalEntities: Awaited<ReturnType<typeof fsService.readGlobalEntities>>,
  refs: RefAsset[]
): string[] {
  const character = globalEntities.characters.find((item) => item.id === binding.character_id)
  const variant = character?.variants.find((item) => item.id === binding.variant_id)
    ?? character?.variants.find((item) => item.id === character.default_variant_id)
    ?? character?.variants[0]

  if (variant?.asset_ids?.length) return uniqueAssetIds(variant.asset_ids)
  if (!character) return []

  const fallbackRefs = findFallbackRefsByEntity(refs, 'character', [character.id, character.name])
  if (!fallbackRefs.length) return []

  if (variant?.code) {
    const matchedVariantRefs = fallbackRefs.filter((item) => item.variant_code === variant.code)
    if (matchedVariantRefs.length) return uniqueAssetIds(matchedVariantRefs.map((item) => item.id))
  }

  return uniqueAssetIds(fallbackRefs.map((item) => item.id))
}

function resolvePropAssetIds(
  propId: string,
  globalEntities: Awaited<ReturnType<typeof fsService.readGlobalEntities>>,
  refs: RefAsset[]
): string[] {
  const prop = globalEntities.props.find((item) => item.id === propId)
  if (prop?.asset_ids?.length) return uniqueAssetIds(prop.asset_ids)
  if (!prop) return []
  return uniqueAssetIds(findFallbackRefsByEntity(refs, 'prop', [prop.id, prop.name]).map((item) => item.id))
}

function deriveReferenceIdsFromShot(
  shot: Awaited<ReturnType<typeof fsService.readShot>>,
  globalEntities: Awaited<ReturnType<typeof fsService.readGlobalEntities>>,
  refs: RefAsset[]
): string[] | undefined {
  const ids: string[] = []

  ids.push(...resolveSceneAssetIds(shot, globalEntities, refs))

  if (shot.character_bindings?.length) {
    for (const binding of shot.character_bindings) {
      ids.push(...resolveCharacterAssetIds(binding, globalEntities, refs))
    }
  }

  if (shot.prop_ids?.length) {
    for (const propId of shot.prop_ids) {
      ids.push(...resolvePropAssetIds(propId, globalEntities, refs))
    }
  }

  const uniqueIds = uniqueAssetIds(ids)
  return uniqueIds.length > 0 ? uniqueIds : undefined
}

function deriveMaterialsFromShot(
  shot: Awaited<ReturnType<typeof fsService.readShot>>,
  globalEntities: Awaited<ReturnType<typeof fsService.readGlobalEntities>>,
  refs: RefAsset[]
): MaterialSource[] | undefined {
  const materials: MaterialSource[] = []

  for (const fileId of shot.asset_catalog_file_ids ?? []) {
    materials.push({ kind: 'asset-catalog-file', file_id: fileId })
  }

  for (const assetId of resolveSceneAssetIds(shot, globalEntities, refs)) {
    materials.push({ kind: 'asset', asset_id: assetId })
  }

  if (shot.character_bindings?.length) {
    for (const binding of shot.character_bindings) {
      for (const assetId of resolveCharacterAssetIds(binding, globalEntities, refs)) {
        materials.push({ kind: 'asset', asset_id: assetId })
      }
    }
  }

  if (shot.prop_ids?.length) {
    for (const propId of shot.prop_ids) {
      for (const assetId of resolvePropAssetIds(propId, globalEntities, refs)) {
        materials.push({ kind: 'asset', asset_id: assetId })
      }
    }
  }

  const unique = uniqueMaterials(materials)
  return unique.length > 0 ? unique : undefined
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

function isPlatoReferenceRequiredModel(model?: string) {
  const resolvedModel = (model ?? config.image.model).trim().toLowerCase()
  if (resolvedModel === 'plato_ai') {
    const platoDefaultModel = (config.platoAI.model ?? '').trim().toLowerCase()
    return isPlatoReferenceRequiredModel(platoDefaultModel)
  }
  return resolvedModel === 'h'
    || resolvedModel === 'nano-banana'
    || resolvedModel === 'nano-banana-pro'
    || resolvedModel === 'nano-banana-pro-2k'
    || resolvedModel === 'nano-banana-pro-4k'
    || resolvedModel === 'nano-banana-2'
    || resolvedModel === 'nano-banana-2-2k'
    || resolvedModel === 'nano-banana-2-4k'
}

function resolveTextOnlyFallbackModel(model?: string) {
  const resolvedModel = (model ?? config.image.model).trim().toLowerCase()
  if (resolvedModel === 'plato_ai') {
    return 'gpt-image-2'
  }
  if (isPlatoReferenceRequiredModel(resolvedModel)) {
    return 'gpt-image-2'
  }
  return model
}

async function loadFallbackShotImage(projectId: string, shot: Awaited<ReturnType<typeof fsService.readShot>>) {
  const candidate = [...shot.versions]
    .filter((item) => (item.media_type ?? 'image') === 'image')
    .sort((a, b) => b.version - a.version)[0]

  if (!candidate) return null

  const filePath = fsService.getMediaPath(projectId, shot.id, candidate.filename)
  const rawBuffer = await fs.readFile(filePath)
  const { buffer, mime } = await resizeReferenceImage(rawBuffer)

  return {
    id: `fallback_version_${candidate.version}`,
    name: `镜头已有版本 v${candidate.version}`,
    type: 'shot-version',
    mime,
    filename: candidate.filename,
    buffer,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
  } satisfies GenerateReferenceImage
}

export const handleImageGenerateTask: TaskWorkerHandler = async ({ task, reportProgress, signal }) => {
  const payload = task.payload as ImageGenerateTaskPayload
  if (!payload?.projectId || !payload?.shotId) {
    throw new Error('无效的图片生成任务参数')
  }

  const shot = await fsService.readShot(payload.projectId, payload.shotId)
  const project = await fsService.readProject(payload.projectId)
  const globalEntities = await fsService.readGlobalEntities()
  const { refs } = await readGlobalRefIndex()
  await reportProgress(10)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const derivedRefIds = deriveReferenceIdsFromShot(shot, globalEntities, refs)
  const derivedMaterials = deriveMaterialsFromShot(shot, globalEntities, refs)
  const effectiveRefIds = payload.body.reference_ids ?? derivedRefIds
  let effectiveMaterials = payload.body.materials ?? derivedMaterials
  const referenceMode = payload.body.reference_mode
    ?? (effectiveMaterials && effectiveMaterials.length > 3 ? 'light' : 'full')

  const referenceImages = await loadReferenceImages(payload.projectId, effectiveRefIds)
  if ((!effectiveMaterials || effectiveMaterials.length === 0) && shot.generation_context?.image.materials?.length) {
    effectiveMaterials = shot.generation_context.image.materials
  }
  const materialImages = await loadMaterialImages(payload.projectId, payload.shotId, effectiveMaterials)
  const inlineImages: GenerateReferenceImage[] = (payload.body.reference_images ?? []).map((data_url, i) => ({
    id: `inline_${i}`,
    name: '修稿标记',
    type: 'mark' as const,
    mime: data_url.match(/data:([^;]+);/)?.[1] ?? 'image/png',
    filename: `inline_${i}.png`,
    buffer: Buffer.from(data_url.split(',')[1] ?? '', 'base64'),
    data_url,
  }))

  await reportProgress(35)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const seenIds = new Set<string>()
  let allRefs = [...referenceImages, ...materialImages, ...inlineImages].filter((r) => {
    if (seenIds.has(r.id)) return false
    seenIds.add(r.id)
    return true
  })

  let usedFallbackShotImage = false
  let usedTextOnlyFallbackModel = false
  let resolvedModel = payload.body.model
  if (allRefs.length === 0 && isPlatoReferenceRequiredModel(payload.body.model)) {
    const fallbackShotImage = await loadFallbackShotImage(payload.projectId, shot)
    if (fallbackShotImage) {
      allRefs = [fallbackShotImage]
      usedFallbackShotImage = true
    } else {
      resolvedModel = resolveTextOnlyFallbackModel(payload.body.model)
      usedTextOnlyFallbackModel = resolvedModel !== payload.body.model
    }
  }

  const hasCharacterRefs = allRefs.some((r) => r.type === 'character')
  console.log('[image.generate.refs]', {
    shotId: payload.shotId,
    derivedRefIds,
    effectiveRefIds,
    effectiveMaterials,
    allRefs: allRefs.map((item) => ({ id: item.id, type: item.type, name: item.name, filename: item.filename })),
    localFiles: allRefs.map((item) => ({ id: item.id, filename: item.filename, mime: item.mime })),
    referenceMode,
    usedFallbackShotImage,
    usedTextOnlyFallbackModel,
    resolvedModel,
  })
  let effectivePrompt = payload.body.prompt ?? shot.prompt
  if (allRefs.length > 0) {
    const consistencyNote = hasCharacterRefs
      ? '【重要：请严格参考提供的人物参考图，保持人物外貌、服装、发型、特征完全一致。同时参考场景和道具图的风格。】'
      : '【重要：请严格参考提供的参考图，保持场景、道具的风格和细节一致。】'
    effectivePrompt = `${consistencyNote} ${effectivePrompt}`
  }

  const result = await generateImage(
    {
      prompt: effectivePrompt,
      width: payload.body.width ?? project.settings.image_width,
      height: payload.body.height ?? project.settings.image_height,
      size: payload.body.size,
      seed: payload.body.seed,
      steps: payload.body.steps,
      cfg_scale: payload.body.cfg_scale,
      model: resolvedModel,
      imageSize: payload.body.imageSize,
      aspectRatio: payload.body.aspectRatio,
      reference_mode: referenceMode,
      reference_images: allRefs,
      signal,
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
