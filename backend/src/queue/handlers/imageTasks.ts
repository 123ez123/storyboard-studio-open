import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import * as fsService from '../../services/fileSystem.js'
import {
  generateImage,
  inpaintImage,
  selectReferenceImages,
  type GenerateReferenceImage,
} from '../../services/imageGenerator.js'
import { config } from '../../config.js'
import type { CharacterBinding, GenerateImageBody, MaterialSource, RefAsset } from '../../types/index.js'
import type { TaskWorkerHandler } from '../worker.js'
import { getAssetEntity, getAssetFile } from '../../services/assetCatalogDb.js'
import { resolveNineGridVersionPath } from '../../services/nineGridStore.js'

const REF_MAX_PX = 1536

interface ReferenceIdentity {
  label: string
  role: 'character' | 'scene' | 'prop' | 'reference' | 'shot-version' | 'unknown'
  usage: string
  source: 'legacy-reference' | 'asset-catalog' | 'shot-version' | 'inline'
}

type IdentifiedReferenceImage = GenerateReferenceImage & {
  identity?: ReferenceIdentity
}

function roleLabel(role: ReferenceIdentity['role']) {
  if (role === 'character') return '角色参考'
  if (role === 'scene') return '场景参考'
  if (role === 'prop') return '道具参考'
  if (role === 'shot-version') return '镜头版本参考'
  return '参考图'
}

function usageForRole(role: ReferenceIdentity['role'], label: string) {
  if (role === 'character') return `只用于角色“${label}”的外貌、脸型、发型、服装和身份特征。`
  if (role === 'scene') return `只用于场景“${label}”的环境、空间结构、光线和氛围。`
  if (role === 'prop') return `只用于道具“${label}”的造型、材质、颜色和细节。`
  if (role === 'shot-version') return `优先作为当前镜头的主要画面参考，保留它的构图、空间关系、主体元素和视觉连续性。`
  return `用于参考“${label}”的视觉特征。`
}

function refTypeToIdentityRole(type: string): ReferenceIdentity['role'] {
  if (type === 'character') return 'character'
  if (type === 'scene') return 'scene'
  if (type === 'prop') return 'prop'
  if (type === 'shot-version') return 'shot-version'
  if (type === 'asset-catalog-file') return 'reference'
  return 'reference'
}

function makeIdentity(input: {
  label: string
  role: ReferenceIdentity['role']
  source: ReferenceIdentity['source']
  usage?: string
}): ReferenceIdentity {
  return {
    label: input.label,
    role: input.role,
    source: input.source,
    usage: input.usage ?? usageForRole(input.role, input.label),
  }
}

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

async function readImageSize(buffer: Buffer) {
  try {
    const metadata = await sharp(buffer).metadata()
    return {
      width: metadata.width,
      height: metadata.height,
    }
  } catch {
    return {}
  }
}

async function readGlobalRefIndex() {
  const refsDir = fsService.globalRefsDir()
  const refs = await fsService.readGlobalRefs()
  return { refsDir, refs }
}

async function loadReferenceImages(_projectId: string, referenceIds: string[] | undefined): Promise<IdentifiedReferenceImage[]> {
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
      identity: makeIdentity({
        label: item.name,
        role: refTypeToIdentityRole(item.type),
        source: 'legacy-reference',
      }),
    }
  }))
}

async function loadReferenceAssetImage(_projectId: string, assetId: string): Promise<IdentifiedReferenceImage> {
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
    identity: makeIdentity({
      label: target.name,
      role: refTypeToIdentityRole(target.type),
      source: 'legacy-reference',
    }),
  }
}

async function loadAssetCatalogFileImage(fileId: string): Promise<IdentifiedReferenceImage> {
  const target = getAssetFile(fileId)
  if (!target) {
    throw new Error('未找到资产库文件')
  }
  const entity = getAssetEntity(target.entity_id)
  const identityRole = entity ? refTypeToIdentityRole(entity.type) : 'reference'
  const label = entity?.display_name || target.display_name || target.original_name

  const rawBuffer = await fs.readFile(target.file_path)
  const { buffer, mime } = await resizeReferenceImage(rawBuffer)

  return {
    id: target.id,
    name: label,
    type: identityRole === 'reference' ? 'asset-catalog-file' : identityRole,
    mime,
    filename: target.original_name,
    buffer,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
    identity: makeIdentity({
      label,
      role: identityRole,
      source: 'asset-catalog',
    }),
  }
}

async function loadShotVersionMaterial(projectId: string, shotId: string, version: number): Promise<IdentifiedReferenceImage> {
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
    identity: makeIdentity({
      label: `镜头版本 v${version}`,
      role: 'shot-version',
      source: 'shot-version',
    }),
  }
}

async function loadNineGridVersionMaterial(projectId: string, groupId: string, versionNumber: number): Promise<IdentifiedReferenceImage> {
  const resolved = await resolveNineGridVersionPath(projectId, groupId, versionNumber)
  const rawBuffer = await fs.readFile(resolved.filePath)
  const { buffer, mime } = await resizeReferenceImage(rawBuffer)

  return {
    id: `nine_grid_${groupId}_${versionNumber}`,
    name: `九宫格 ${resolved.group.title} v${versionNumber}`,
    type: 'shot-version',
    mime,
    filename: resolved.version.filename,
    buffer,
    data_url: `data:${mime};base64,${buffer.toString('base64')}`,
    identity: makeIdentity({
      label: `九宫格 ${resolved.group.title} v${versionNumber}`,
      role: 'shot-version',
      source: 'shot-version',
      usage: '作为九宫格故事节拍和构图参考，保留整体分镜节奏、画格关系和角色站位方向。',
    }),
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
    if (material.kind === 'nine-grid-version') {
      return loadNineGridVersionMaterial(projectId, material.group_id, material.version)
    }
    return loadShotVersionMaterial(projectId, shotId, material.version)
  }))
}

function buildReferenceIdentityPrompt(refs: IdentifiedReferenceImage[]) {
  if (refs.length === 0) return ''

  const lines = refs.map((ref, index) => {
    const identity = ref.identity ?? makeIdentity({
      label: ref.name || ref.filename || `参考图${index + 1}`,
      role: refTypeToIdentityRole(ref.type),
      source: 'legacy-reference',
    })
    return `参考图${index + 1}：${roleLabel(identity.role)}，名称“${identity.label}”。${identity.usage}`
  })

  return [
    '【参考图身份表】',
    ...lines,
    '【使用规则】',
    '1. 每个角色只能使用自己对应参考图的脸型、发型、服装和身份特征。',
    '2. 不要把一个角色参考图的五官、服装或发色混用到另一个角色身上。',
    '3. 场景参考图只用于背景、空间、光线和氛围，不要当作角色外貌参考。',
    '4. 道具参考图只用于对应道具，不要改变角色身份。',
  ].join('\n')
}

function uniqueAssetIds(ids: string[]) {
  return Array.from(new Set(ids))
}

function existingRefIdSet(refs: RefAsset[]) {
  return new Set(refs.map((item) => item.id))
}

function filterExistingAssetIds(ids: string[] | undefined, refs: RefAsset[]) {
  if (!ids?.length) return []
  const existing = existingRefIdSet(refs)
  return uniqueAssetIds(ids.filter((id) => existing.has(id)))
}

function uniqueMaterials(materials: MaterialSource[]) {
  const seen = new Set<string>()
  return materials.filter((item) => {
    const key = item.kind === 'asset'
      ? `asset:${item.asset_id}`
      : item.kind === 'asset-catalog-file'
        ? `catalog:${item.file_id}`
        : item.kind === 'nine-grid-version'
          ? `nine-grid:${item.group_id}:${item.version}`
          : `version:${item.version}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function prioritizeMaterials(materials: MaterialSource[]) {
  // 中文说明：编辑页的卡槽顺序就是用户的参考图优先级，后端不要再擅自把版本图排到最前面。
  return [...materials]
}

function sanitizeMaterials(materials: MaterialSource[] | undefined, refs: RefAsset[]) {
  if (!materials?.length) return undefined
  const existing = existingRefIdSet(refs)
  const cleaned = uniqueMaterials(materials.filter((item) => (
    item.kind !== 'asset' || existing.has(item.asset_id)
  )))
  return cleaned.length > 0 ? cleaned : undefined
}

function deriveShotVersionMaterialsFromPrompt(prompt: string | undefined, shot: Awaited<ReturnType<typeof fsService.readShot>>) {
  if (!prompt) return []
  const versions = new Set<number>()
  for (const match of prompt.matchAll(/@v(\d+)/gi)) {
    const version = Number(match[1])
    if (!Number.isFinite(version)) continue
    const target = shot.versions.find((item) => item.version === version)
    if (target && (target.media_type ?? 'image') === 'image' && target.status !== 'failed') {
      versions.add(version)
    }
  }
  return Array.from(versions).map((version) => ({ kind: 'shot-version' as const, version }))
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
  if (!scene) return []
  const existingAssetIds = filterExistingAssetIds(scene.asset_ids, refs)
  if (existingAssetIds.length) return existingAssetIds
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

  if (!character) return []
  const existingVariantAssetIds = filterExistingAssetIds(variant?.asset_ids, refs)
  if (existingVariantAssetIds.length) return existingVariantAssetIds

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
  if (!prop) return []
  const existingAssetIds = filterExistingAssetIds(prop.asset_ids, refs)
  if (existingAssetIds.length) return existingAssetIds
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

function applyBatchStoryboardStyle(prompt: string) {
  return [
    '【批量视频关键帧风格】',
    '这是单个镜头的一张视频关键帧：只生成一幅横向16:9完整画面，可直接作为图生视频首帧或关键帧使用。',
    '不要生成故事版、分镜板、九宫格、多格画面、前后对比图、缩略图、画框边注、字幕、标注或任何文字。',
    '必须生成彩色3D动画渲染关键帧，cinematic 3D animation render，global illumination，明亮清晰，保持儿童/少女奇幻动画质感。',
    '参考资产图用于保持角色身份、造型、服装、道具和场景空间一致；如果参考图是线稿或写实图，也要统一转成彩色3D动画风格。',
    '必须优先服从当前镜头 prompt 里的景别：写了近景、特写、极致特写、手部特写或道具特写时，不要自动拉远成半身中景或多人中景。',
    '画面重点：故事情绪、镜头构图、角色站位、前景/中间层次/背景层次、全局光照、视线引导、动作节奏。',
    '视觉要求：彩色、3D动画渲染、柔和材质光泽、干净清楚的主体轮廓和空间关系，画面完成度接近视频成片首帧，而不是草稿预览。',
    '禁止：故事板样式、黑白线稿、灰阶草图、拼图排版、复杂纹理、过度精修、摄影级写实、商业海报质感、过多装饰细节。',
    prompt,
  ].join('\n')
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
  const requestedRefIds = filterExistingAssetIds(payload.body.reference_ids, refs)
  const hasRequestedMaterials = Array.isArray(payload.body.materials)
  const requestedMaterials = sanitizeMaterials(payload.body.materials, refs) ?? []
  const existingImageMaterials = sanitizeMaterials(shot.generation_context?.image.materials, refs) ?? []
  // 中文说明：编辑页手动生成时，@ 只能引用“图生图素材”卡槽里的图片。
  // 不能再靠 @v6 这类文字反推版本图，否则会绕过用户清空/重放卡槽的操作。
  const promptMaterials = payload.body.generation_source === 'manual'
    ? []
    : deriveShotVersionMaterialsFromPrompt(payload.body.prompt ?? shot.prompt, shot)
  const manualMaterials = prioritizeMaterials(uniqueMaterials([
    ...promptMaterials,
    ...(hasRequestedMaterials ? requestedMaterials : existingImageMaterials),
  ]))
  // 中文说明：编辑页精修时，只要用户手动 @/拖入了图片，就尊重用户选择，不再混入批量阶段自动绑定的旧资产。
  // 批量生成仍然使用自动绑定，保证角色、场景和道具能批量一致。
  const manualOnlyReferences = payload.body.generation_source === 'manual' && manualMaterials.length > 0
  // 中文说明：旧项目里可能残留已经迁移/删除的 ref_id。这里先清洗，再用镜头实体重新兜底，避免图生图因为坏引用直接失败。
  const mergedRefIds = manualOnlyReferences ? [] : uniqueAssetIds([...(derivedRefIds ?? []), ...requestedRefIds])
  const effectiveRefIds = mergedRefIds.length > 0 ? mergedRefIds : undefined
  // 中文说明：手动 @ / 拖入的素材必须排在自动绑定素材前面。RunningHub 有参考图数量上限，
  // 如果把自动素材放前面，用户明确 @ 的图可能被截掉，模型就看不到它。
  const mergedMaterials = manualOnlyReferences
    ? manualMaterials
    : prioritizeMaterials(uniqueMaterials([...manualMaterials, ...(derivedMaterials ?? [])]))
  let effectiveMaterials = mergedMaterials.length > 0 ? mergedMaterials : undefined
  // 中文说明：多角色镜头最怕漏传角色图，所以默认使用 full，把已绑定参考图尽量全部传给模型。
  const referenceMode = payload.body.reference_mode ?? 'full'

  const referenceImages = await loadReferenceImages(payload.projectId, effectiveRefIds)
  const materialImages = await loadMaterialImages(payload.projectId, payload.shotId, effectiveMaterials)
  const inlineImages: IdentifiedReferenceImage[] = (payload.body.reference_images ?? []).map((data_url, i) => ({
    id: `inline_${i}`,
    name: '修稿标记',
    type: 'mark' as const,
    mime: data_url.match(/data:([^;]+);/)?.[1] ?? 'image/png',
    filename: `inline_${i}.png`,
    buffer: Buffer.from(data_url.split(',')[1] ?? '', 'base64'),
    data_url,
    identity: makeIdentity({
      label: `修稿标记${i + 1}`,
      role: 'reference',
      source: 'inline',
      usage: '用于说明需要修改或强调的画面区域。',
    }),
  }))

  await reportProgress(35)
  if (signal.aborted) throw new Error('TASK_CANCELLED')

  const seenIds = new Set<string>()
  // 中文说明：图生图素材面板里的图是用户最明确的意图，所以排在普通自动参考图前面。
  let allRefs = [...materialImages, ...referenceImages, ...inlineImages].filter((r) => {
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

  const selectedRefs = selectReferenceImages(allRefs, referenceMode) as IdentifiedReferenceImage[]
  const hasCharacterRefs = selectedRefs.some((r) => r.identity?.role === 'character' || r.type === 'character')
  console.log('[image.generate.refs]', {
    shotId: payload.shotId,
    derivedRefIds,
    effectiveRefIds,
    manualMaterials,
    derivedMaterials,
    effectiveMaterials,
    allRefs: allRefs.map((item) => ({ id: item.id, type: item.type, name: item.name, filename: item.filename })),
    selectedRefs: selectedRefs.map((item) => ({ id: item.id, type: item.type, name: item.name, filename: item.filename })),
    localFiles: selectedRefs.map((item) => ({ id: item.id, filename: item.filename, mime: item.mime })),
    referenceMode,
    usedFallbackShotImage,
    usedTextOnlyFallbackModel,
    resolvedModel,
  })
	  let effectivePrompt = payload.body.prompt ?? shot.prompt
	  if (payload.body.generation_source === 'batch') {
	    // 中文说明：批量故事版阶段先服务导演看构图和情绪，不追求成片质感；单镜头精修仍可生成彩色高质量图。
	    effectivePrompt = applyBatchStoryboardStyle(effectivePrompt)
	  }
	  if (selectedRefs.length > 0) {
    const identityPrompt = buildReferenceIdentityPrompt(selectedRefs)
    const consistencyNote = hasCharacterRefs
      ? '【重要：请严格参考提供的人物参考图，保持人物外貌、服装、发型、特征完全一致。同时参考场景和道具图的风格。】'
      : '【重要：请严格参考提供的参考图，保持场景、道具的风格和细节一致。】'
    effectivePrompt = `${identityPrompt}\n${consistencyNote}\n${effectivePrompt}`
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
      reference_images: selectedRefs,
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
        // 中文说明：这里只保存“用户手动选择的素材”。自动绑定素材只参与本次生成，
        // 不写回面板，避免用户清空后生成完成又自动冒出来。
        materials: hasRequestedMaterials ? requestedMaterials : shot.generation_context?.image.materials ?? [],
      },
      video: {
        prompt: shot.generation_context?.video.prompt ?? '',
        start: shot.generation_context?.video.start,
        end: shot.generation_context?.video.end,
        materials: shot.generation_context?.video.materials ?? [],
      },
    },
  })

  const actualImageSize = await readImageSize(result.buffer)
  const version = await fsService.saveImageVersion(payload.projectId, payload.shotId, result.buffer, {
    model: result.model as any,
    seed: result.seed,
    source: 'generated',
    width: actualImageSize.width ?? result.width,
    height: actualImageSize.height ?? result.height,
    steps: result.steps,
  })

  const shotAfterImage = await fsService.readShot(payload.projectId, payload.shotId)
  let updatedShot = shotAfterImage
  if (!shotAfterImage.generation_context?.video.start) {
    // 中文说明：故事版图片生成成功后，自动把新图放进视频首帧槽位；用户进视频面板即可微调并生成视频。
    updatedShot = await fsService.updateShot(payload.projectId, payload.shotId, {
      generation_context: {
        image: {
          materials: shotAfterImage.generation_context?.image.materials ?? [],
        },
        video: {
          prompt: shotAfterImage.generation_context?.video.prompt ?? '',
          start: { kind: 'shot-version', version },
          end: shotAfterImage.generation_context?.video.end,
          materials: shotAfterImage.generation_context?.video.materials ?? [],
        },
      },
    })
  }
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

  const actualImageSize = await readImageSize(result.buffer)
  const version = await fsService.saveImageVersion(payload.projectId, payload.shotId, result.buffer, {
    model: result.model as any,
    seed: result.seed,
    source: 'generated',
    width: actualImageSize.width ?? result.width,
    height: actualImageSize.height ?? result.height,
  })

  const updatedShot = await fsService.readShot(payload.projectId, payload.shotId)
  await reportProgress(100, { version, shot: updatedShot })
  return { version, shot: updatedShot }
}
