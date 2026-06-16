import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type {
  ArtDesignBoard,
  ArtDesignDecision,
  ArtDesignItem,
  ArtDesignReferenceImage,
  ArtDesignReferenceMode,
  ArtDesignStatus,
  ArtDesignType,
  ArtDesignVersion,
} from '../types/index.js'
import { withWriteLock } from './writeQueue.js'

const PROJECTS_DIR = config.projectsDir.replace(/\//g, path.sep)

function artRoot(projectId: string) {
  return path.join(PROJECTS_DIR, projectId, '_art_design')
}

function boardPath(projectId: string) {
  return path.join(artRoot(projectId), 'board.json')
}

function itemDir(projectId: string, itemId: string) {
  return path.join(artRoot(projectId), itemId)
}

async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true })
}

async function atomicWriteJson(filePath: string, data: unknown) {
  await ensureDir(path.dirname(filePath))
  const temporary = `${filePath}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), 'utf-8')
    await fs.rename(temporary, filePath)
  } catch (error) {
    try { await fs.rm(temporary, { force: true }) } catch {}
    throw error
  }
}

function emptyBoard(projectId: string): ArtDesignBoard {
  return {
    project_id: projectId,
    source_script: '',
    items: [],
    updated_at: new Date().toISOString(),
  }
}

export async function readArtDesignBoard(projectId: string) {
  try {
    const raw = await fs.readFile(boardPath(projectId), 'utf-8')
    return normalizeArtDesignBoard(JSON.parse(raw) as ArtDesignBoard)
  } catch {
    return emptyBoard(projectId)
  }
}

async function mutateArtDesignBoard<T>(projectId: string, action: (board: ArtDesignBoard) => Promise<T> | T) {
  return withWriteLock(boardPath(projectId), async () => {
    const board = await readArtDesignBoard(projectId)
    const result = await action(board)
    board.updated_at = new Date().toISOString()
    await atomicWriteJson(boardPath(projectId), board)
    return result
  })
}

export async function writeArtDesignBoard(board: ArtDesignBoard) {
  board.updated_at = new Date().toISOString()
  await withWriteLock(boardPath(board.project_id), () => atomicWriteJson(boardPath(board.project_id), board))
  return board
}

function normalizeName(value: string) {
  return value.toLowerCase().replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '').trim()
}

interface ArtStoryRow {
  description: string
  dialogue?: string
  scene_name?: string
  character_names?: string[]
  prop_names?: string[]
}

interface ArtStoryContext {
  story_context?: string
  characters?: string[]
  props?: string[]
}

function compactText(value: string, maxLength: number) {
  const normalized = value.replace(/\s+/g, ' ').trim()
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}...` : normalized
}

function uniqueNonEmpty(values: Array<string | undefined>) {
  return Array.from(new Set(values.map((value) => value?.trim()).filter(Boolean) as string[]))
}

function sceneStoryContext(name: string, description: string, rows: ArtStoryRow[] = []): ArtStoryContext {
  const sceneKey = normalizeName(name)
  const matchedRows = rows.filter((row) => normalizeName(row.scene_name ?? '') === sceneKey).slice(0, 8)
  if (!matchedRows.length) return {}
  const characters = uniqueNonEmpty(matchedRows.flatMap((row) => row.character_names ?? [])).slice(0, 8)
  const props = uniqueNonEmpty(matchedRows.flatMap((row) => row.prop_names ?? [])).slice(0, 8)
  const actions = matchedRows
    .map((row, index) => {
      const dialogue = row.dialogue?.trim() ? `；台词/旁白：${compactText(row.dialogue, 36)}` : ''
      return `${index + 1}. ${compactText(row.description, 56)}${dialogue}`
    })
    .join('\n')
  return {
    characters,
    props,
    story_context: [
      `这个场景在故事中承载以下镜头和表演：\n${actions}`,
      characters.length ? `主要出场角色：${characters.join('、')}。` : '',
      props.length ? `剧情会使用的道具（只用于预留表演位置，不要直接画出道具本体）：${props.join('、')}。` : '',
      description.trim() ? `原始场景描述：${description.trim()}。` : '',
    ].filter(Boolean).join('\n'),
  }
}

function storyContextFromDescription(description: string) {
  const match = description.match(/这个场景在故事中承载以下镜头和表演：[\s\S]+$/)
  return match?.[0]?.trim() ?? ''
}

function sceneStoryPromptAppend(description: string) {
  const story = storyContextFromDescription(description)
  if (!story) return ''
  return [
    '【故事上下文补充】',
    story,
    '',
    '【故事表达设计要求】',
    '场景设计必须服务剧情表演，不是单纯风景图。请根据上面的故事镜头和角色行动，设计可供角色进入、停留、交流、观察、移动或使用道具的空场景；前景、中景、远景要能支持后续分镜切换。必须预留角色行动路线、停留点、视线方向、道具使用位置、悬挂点、摆放区或取景角度，但不要直接生成独立道具本体。画面里只能出现场景固定结构和环境自带陈设，禁止把角色手持道具、可单独生成的道具资产、剧情动作画进场景图。',
  ].join('\n')
}

function normalizeScenePromptForEmptyStage(prompt: string) {
  return prompt
    .replace(
      '场景设计必须服务剧情表演，不是单纯风景图。请根据上面的故事镜头和角色行动，设计可供角色进入、停留、交流、观察、移动或使用道具的空间；前景、中景、远景要能支持后续分镜切换。必须把剧情需要的关键道具、行动路线、角色停留点、视线方向和情绪氛围纳入场景设计。',
      '场景设计必须服务剧情表演，不是单纯风景图。请根据上面的故事镜头和角色行动，设计可供角色进入、停留、交流、观察、移动或使用道具的空场景；前景、中景、远景要能支持后续分镜切换。必须预留角色行动路线、停留点、视线方向、道具使用位置、悬挂点、摆放区或取景角度，但不要直接生成独立道具本体。画面里只能出现场景固定结构和环境自带陈设，禁止把角色手持道具、可单独生成的道具资产、剧情动作画进场景图。',
    )
    .replace(
      '必须是3D动画场景设定图，物体边缘干净，形体略微卡通化，材质柔和，色彩明亮，空间像动画电影里的可制作场景；禁止真实照片、实拍风景、摄影级写实、自然风光照片、旅游宣传图、写实产品摄影。',
      '必须是3D动画空场景设定图，物体边缘干净，形体略微卡通化，材质柔和，色彩明亮，空间像动画电影里的可制作场景；禁止真实照片、实拍风景、摄影级写实、自然风光照片、旅游宣传图、写实产品摄影；禁止出现人物、角色、手持道具、拍立得相机、通讯卡、剧情专属道具或可独立生成的道具资产。',
    )
    .replace(
      /需要支持的关键道具：(.+?)。/g,
      '剧情会使用的道具（只用于预留表演位置，不要直接画出道具本体）：$1。',
    )
}

function normalizeArtDesignBoard(board: ArtDesignBoard): ArtDesignBoard {
  return {
    ...board,
    items: board.items.map((item) => {
      const normalizedItem: ArtDesignItem = {
        ...item,
        reference_images: Array.isArray(item.reference_images) ? item.reference_images : [],
      }
      if (normalizedItem.type !== 'scene') return normalizedItem
      const prompt = normalizeScenePromptForEmptyStage(normalizedItem.prompt)
      const description = normalizeScenePromptForEmptyStage(normalizedItem.description)
      if (prompt === normalizedItem.prompt && description === normalizedItem.description) return normalizedItem
      return { ...normalizedItem, prompt, description }
    }),
  }
}

function mergeArtItemWithStoryContext(existing: ArtDesignItem, extracted: ArtDesignItem) {
  if (existing.type !== 'scene' || extracted.type !== 'scene' || existing.status === 'submitted') return existing
  const story = storyContextFromDescription(extracted.description)
  const normalizedPrompt = normalizeScenePromptForEmptyStage(existing.prompt)
  if (!story || existing.description.includes(story)) {
    return normalizedPrompt === existing.prompt ? existing : { ...existing, prompt: normalizedPrompt, updated_at: new Date().toISOString() }
  }
  const append = sceneStoryPromptAppend(extracted.description)
  return {
    ...existing,
    description: [existing.description.trim(), story].filter(Boolean).join('\n\n'),
    prompt: append && !existing.prompt.includes('【故事上下文补充】') && !existing.prompt.includes('【故事表达设计要求】')
      ? [normalizedPrompt.trim(), append].filter(Boolean).join('\n\n')
      : normalizedPrompt,
    updated_at: new Date().toISOString(),
  }
}

function assetPrompt(type: ArtDesignType, name: string, description: string) {
  const subject = description.trim() || `${name}的造型与关键特征`
  const styleKeywords = '3D数字渲染艺术, 超高清, 8k, 3D动画，电影级渲染, 高分辨率, 极致细节'
  if (type === 'character') {
    return `生成国产少儿3D动画风格的角色概念设定页，非写实摄影，非真人照片，卡通化3D角色建模，动画电影渲染，柔和全局光照，明亮梦幻色彩，干净材质，适合3D动画制作参考。3D国漫风格，CG风格，${styleKeywords}。

【角色描述】
角色“${name}”，${subject}。

生成角色概念白底图，21:9横向画面，多视图设定页布局：近景大头照 + 服饰细节图 + 全身三视图，三视图必须包含角色正面、侧面、背面。白底或浅色中性背景，角色造型稳定，脸型、发型、服装、比例和身份特征清晰统一。不出现任何LOGO、文字、水印，不加入其他人物、环境叙事或剧情动作，便于后续分镜保持角色一致性。

【风格硬约束】
必须是3D动画角色设定图，角色形体略微卡通化，表情和比例适合动画表演，材质柔和，轮廓清晰；禁止真人照片、摄影级写实、真人cosplay、写实肖像、商业写真、皮肤毛孔级真实摄影。`
  }
  if (type === 'scene') {
    return `生成国产少儿3D动画风格的场景概念设定页，非写实摄影，非真实照片，卡通化3D建模，动画电影渲染，柔和全局光照，明亮梦幻色彩，干净材质，适合3D动画制作参考。${styleKeywords}。

【画面内容描述】
场景“${name}”，${subject}。

【故事表达设计要求】
场景设计必须服务剧情表演，不是单纯风景图。请根据上面的故事镜头和角色行动，设计可供角色进入、停留、交流、观察、移动或使用道具的空场景；前景、中景、远景要能支持后续分镜切换。必须预留角色行动路线、停留点、视线方向、道具使用位置、悬挂点、摆放区或取景角度，但不要直接生成独立道具本体。画面里只能出现场景固定结构和环境自带陈设，禁止把角色手持道具、可单独生成的道具资产、剧情动作画进场景图。

21:9横向画面，广角视野，不出现任何LOGO、文字、水印。左侧是主图，展示完整场景空间、主要出入口、关键陈设、空间动线和光线氛围；右侧需要展示鸟瞰图、特写细节图、侧向结构图。整体是场景概念设定页，禁止人物、剧情动作和分镜格漫画感，便于后续分镜统一环境。

【风格硬约束】
必须是3D动画空场景设定图，物体边缘干净，形体略微卡通化，材质柔和，色彩明亮，空间像动画电影里的可制作场景；禁止真实照片、实拍风景、摄影级写实、自然风光照片、旅游宣传图、写实产品摄影；禁止出现人物、角色、手持道具、拍立得相机、通讯卡、剧情专属道具或可独立生成的道具资产。`
  }
  return `生成国产少儿3D动画风格的道具概念设定页，非真实产品摄影，非写实商品图，卡通化3D道具建模，动画电影渲染，柔和全局光照，明亮清晰色彩，干净材质，适合3D动画制作参考。东方玄幻美学风格，CG风格，${styleKeywords}。

【道具描述】
道具“${name}”，${subject}。

生成道具概念白底图，21:9横向画面，近景大头道具照 + 道具细节图 + 道具三视图，三视图必须包含道具正面、侧面、背面。白底或浅色中性背景，轮廓、材质、颜色、结构和关键细节清晰，细腻肌理，超细节，超丰富。不出现任何LOGO、文字、水印，禁止附带人物、无关器械或环境叙事。

【风格硬约束】
必须是3D动画道具设定图，形体略微卡通化，材质柔和，边缘干净，适合动画角色使用；禁止真实照片、产品摄影、电商白底商品图、摄影级写实、真实工业产品渲染、过度金属写实。`
}

export function buildExtractedArtItems(input: {
  characters: Array<{ name: string; description: string }>
  scenes: Array<{ name: string; description: string }>
  props: Array<{ name: string; description?: string }>
  rows?: ArtStoryRow[]
}) {
  const create = (type: ArtDesignType, name: string, description: string): ArtDesignItem => {
    const timestamp = new Date().toISOString()
    const story = type === 'scene' ? sceneStoryContext(name, description, input.rows) : {}
    const enrichedDescription = type === 'scene' && story.story_context
      ? [description.trim(), story.story_context].filter(Boolean).join('\n\n')
      : description
    return {
      id: `art_${nanoid(12)}`,
      source: 'script',
      type,
      name: name.trim(),
      description: enrichedDescription?.trim() ?? '',
      variant_name: '默认',
      prompt: assetPrompt(type, name.trim(), enrichedDescription?.trim() ?? ''),
      decision: 'pending',
      status: 'pending_review',
      reference_images: [],
      versions: [],
      created_at: timestamp,
      updated_at: timestamp,
    }
  }
  return [
    ...input.characters.map((item) => create('character', item.name, item.description)),
    ...input.scenes.map((item) => create('scene', item.name, item.description)),
    ...input.props.map((item) => create('prop', item.name, item.description ?? '')),
  ]
}

export function mergeExtractedArtItems(board: ArtDesignBoard, extracted: ArtDesignItem[], script: string) {
  const existing = new Map(
    board.items.map((item) => [`${item.type}:${normalizeName(item.name)}`, item])
  )
  const merged = extracted.map((item) => {
    const current = existing.get(`${item.type}:${normalizeName(item.name)}`)
    return current ? mergeArtItemWithStoryContext(current, item) : item
  })
  return {
    ...board,
    source_script: script,
    // 中文说明：重新提取时保留用户已编辑的同名卡片；手动创建和已入库的卡片不受剧本变化影响。
    items: [
      ...merged,
      ...board.items.filter((item) =>
        (item.source === 'manual' || item.status === 'submitted') &&
        !merged.some((candidate) => candidate.id === item.id)
      ),
    ],
  }
}

export async function createArtDesignItem(projectId: string, input: {
  type: ArtDesignType
  name: string
  description?: string
  insertAfterItemId?: string
}) {
  return mutateArtDesignBoard(projectId, (board) => {
    const timestamp = new Date().toISOString()
    const name = input.name.trim()
    const description = input.description?.trim() ?? ''
    const item: ArtDesignItem = {
      id: `art_${nanoid(12)}`,
      source: 'manual',
      type: input.type,
      name,
      description,
      variant_name: '默认',
      prompt: assetPrompt(input.type, name, description),
      decision: 'new_asset',
      status: 'ready_to_generate',
      reference_images: [],
      versions: [],
      created_at: timestamp,
      updated_at: timestamp,
    }
    const afterIndex = input.insertAfterItemId
      ? board.items.findIndex((candidate) => candidate.id === input.insertAfterItemId)
      : -1
    board.items.splice(afterIndex >= 0 ? afterIndex + 1 : board.items.length, 0, item)
    return item
  })
}

export async function updateArtDesignItem(
  projectId: string,
  itemId: string,
  patch: Partial<Pick<ArtDesignItem,
    'type' | 'name' | 'description' | 'variant_name' | 'prompt' | 'decision' |
    'status' | 'existing_entity_id' | 'existing_variant_id' | 'selected_version' |
    'submitted_entity_id' | 'submitted_file_id' | 'review_submitted_at' | 'reviewer_id' |
    'reviewer_name' | 'review_note' | 'reviewed_at'
  >>
) {
  return mutateArtDesignBoard(projectId, (board) => {
    const index = board.items.findIndex((item) => item.id === itemId)
    if (index < 0) return null
    const current = board.items[index]
    const next: ArtDesignItem = {
      ...current,
      ...patch,
      // 中文说明：接口可能只保存选图或状态；没有传资产类型时必须保留原类型，避免发布时数据变空。
      type: patch.type ?? current.type,
      name: patch.name?.trim() || current.name,
      prompt: patch.prompt?.trim() || current.prompt,
      description: patch.description === undefined ? current.description : patch.description.trim(),
      variant_name: patch.variant_name === undefined ? current.variant_name : patch.variant_name.trim(),
      updated_at: new Date().toISOString(),
    }
    board.items[index] = next
    return next
  })
}

function detectImageExtension(buffer: Buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg'
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp'
  return 'png'
}

function referenceMimeByFilename(filename: string) {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  return 'image/png'
}

function normalizeReferenceMode(value: unknown): ArtDesignReferenceMode {
  return value === 'composition' || value === 'general' ? value : 'style'
}

function referenceBaseName(value: string, fallback = 'reference') {
  const withoutExtension = value.replace(/\.[a-zA-Z0-9]{1,8}$/, '')
  const cleaned = withoutExtension
    .replace(/[@#]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 36)
  return cleaned || fallback
}

export async function saveArtDesignReferenceImage(projectId: string, itemId: string, input: {
  buffer: Buffer
  mime: string
  originalName?: string
  mode?: ArtDesignReferenceMode
  note?: string
}) {
  if (!input.mime.startsWith('image/')) throw new Error('INVALID_ART_REFERENCE_IMAGE')
  const ext = detectImageExtension(input.buffer)
  return mutateArtDesignBoard(projectId, async (board) => {
    const index = board.items.findIndex((candidate) => candidate.id === itemId)
    const item = board.items[index]
    if (!item) throw new Error('ART_ITEM_NOT_FOUND')
    if (item.status === 'submitted') throw new Error('ART_ITEM_ALREADY_PUBLISHED')
    const referenceId = `art_ref_${nanoid(10)}`
    const filename = `references/${referenceId}.${ext}`
    await ensureDir(path.join(itemDir(projectId, itemId), 'references'))
    await fs.writeFile(path.join(itemDir(projectId, itemId), filename), input.buffer)
    const reference: ArtDesignReferenceImage = {
      id: referenceId,
      mode: normalizeReferenceMode(input.mode),
      filename,
      original_name: referenceBaseName(input.originalName || referenceId),
      public_url: `/images/${projectId}/_art_design/${itemId}/${filename}`,
      note: input.note?.trim() || undefined,
      uploaded_at: new Date().toISOString(),
    }
    item.reference_images = [...(item.reference_images ?? []), reference]
    item.updated_at = new Date().toISOString()
    return { reference, item }
  })
}

export async function updateArtDesignReferenceImage(projectId: string, itemId: string, referenceId: string, patch: {
  mode?: ArtDesignReferenceMode
  note?: string
}) {
  return mutateArtDesignBoard(projectId, (board) => {
    const item = board.items.find((candidate) => candidate.id === itemId)
    if (!item) throw new Error('ART_ITEM_NOT_FOUND')
    if (item.status === 'submitted') throw new Error('ART_ITEM_ALREADY_PUBLISHED')
    const index = (item.reference_images ?? []).findIndex((reference) => reference.id === referenceId)
    if (index < 0) throw new Error('ART_REFERENCE_NOT_FOUND')
    item.reference_images[index] = {
      ...item.reference_images[index],
      mode: patch.mode ? normalizeReferenceMode(patch.mode) : item.reference_images[index].mode,
      note: patch.note === undefined ? item.reference_images[index].note : patch.note.trim() || undefined,
    }
    item.updated_at = new Date().toISOString()
    return item
  })
}

export async function removeArtDesignReferenceImage(projectId: string, itemId: string, referenceId: string) {
  return mutateArtDesignBoard(projectId, async (board) => {
    const item = board.items.find((candidate) => candidate.id === itemId)
    if (!item) throw new Error('ART_ITEM_NOT_FOUND')
    if (item.status === 'submitted') throw new Error('ART_ITEM_ALREADY_PUBLISHED')
    const reference = (item.reference_images ?? []).find((candidate) => candidate.id === referenceId)
    if (!reference) throw new Error('ART_REFERENCE_NOT_FOUND')
    const baseDir = path.resolve(itemDir(projectId, itemId))
    const filePath = path.resolve(path.join(baseDir, reference.filename))
    const relative = path.relative(baseDir, filePath)
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      await fs.rm(filePath, { force: true })
    }
    item.reference_images = (item.reference_images ?? []).filter((candidate) => candidate.id !== referenceId)
    item.updated_at = new Date().toISOString()
    return item
  })
}

export async function loadArtDesignReferenceImages(projectId: string, item: ArtDesignItem) {
  const loaded = []
  for (const reference of item.reference_images ?? []) {
    const filePath = path.join(itemDir(projectId, item.id), reference.filename)
    const buffer = await fs.readFile(filePath)
    loaded.push({
      id: reference.id,
      name: reference.original_name || reference.id,
      mode: reference.mode,
      mime: referenceMimeByFilename(reference.filename),
      filename: path.basename(reference.filename),
      buffer,
      note: reference.note,
    })
  }
  return loaded
}

export async function saveArtDesignVersion(projectId: string, itemId: string, image: Buffer, meta: {
  model: string
  prompt: string
  width?: number
  height?: number
}) {
  return mutateArtDesignBoard(projectId, async (board) => {
    const item = board.items.find((candidate) => candidate.id === itemId)
    if (!item) throw new Error('美术卡片不存在')
    const nextVersion = item.versions.length ? Math.max(...item.versions.map((version) => version.version)) + 1 : 1
    const filename = `v${String(nextVersion).padStart(3, '0')}.${detectImageExtension(image)}`
    await ensureDir(itemDir(projectId, itemId))
    await fs.writeFile(path.join(itemDir(projectId, itemId), filename), image)
    const version: ArtDesignVersion = {
      version: nextVersion,
      filename,
      public_url: `/images/${projectId}/_art_design/${itemId}/${filename}`,
      generated_at: new Date().toISOString(),
      model: meta.model,
      prompt: meta.prompt,
      width: meta.width,
      height: meta.height,
    }
    item.versions.push(version)
    // 中文说明：新生成的图默认作为当前候选，用户满意时可以直接入库；不满意再改提示词重做。
    item.selected_version = version.version
    item.status = 'selected'
    item.updated_at = new Date().toISOString()
    return { item, version }
  })
}

export async function resolveArtDesignVersionPath(projectId: string, itemId: string, versionNumber: number) {
  const board = await readArtDesignBoard(projectId)
  const item = board.items.find((candidate) => candidate.id === itemId)
  const version = item?.versions.find((candidate) => candidate.version === versionNumber)
  if (!item || !version) throw new Error('未找到选中的美术版本')
  const baseDir = path.resolve(itemDir(projectId, itemId))
  const filePath = path.resolve(path.join(baseDir, version.filename))
  const relative = path.relative(baseDir, filePath)
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('美术文件路径不正确')
  await fs.access(filePath)
  return { item, version, filePath }
}

export function isGeneratableDecision(decision: ArtDesignDecision) {
  return decision === 'new_asset' || decision === 'new_variant'
}

export function decisionStatus(decision: ArtDesignDecision, hasVersions: boolean): ArtDesignStatus {
  if (decision === 'removed') return 'removed'
  // 中文说明：选择已有资产只是待确认，点击“确认使用已有资产”后才会真正提交。
  if (decision === 'reuse') return 'pending_review'
  if (hasVersions) return 'generated'
  return decision === 'pending' ? 'pending_review' : 'ready_to_generate'
}
