import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import { readProject } from './fileSystem.js'
import { withWriteLock } from './writeQueue.js'
import type {
  SeedanceBoard,
  SeedanceCard,
  SeedanceContinuityReference,
  SeedanceLocalReference,
  SeedancePreviewVersion,
  SeedanceReferenceFrame,
  SeedanceVideoVersion,
} from '../types/index.js'

const BOARD_FILENAME = 'board.json'

function nowIso() {
  return new Date().toISOString()
}

function seedanceRoot(projectId: string) {
  return path.join(config.projectsDir, projectId, '_seedance')
}

function cardDir(projectId: string, cardId: string) {
  return path.join(seedanceRoot(projectId), cardId)
}

function boardPath(projectId: string) {
  return path.join(seedanceRoot(projectId), BOARD_FILENAME)
}

async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true })
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isWindowsRenameBusy(error: unknown) {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY'
}

async function writeJsonAtomic(filePath: string, data: unknown) {
  await ensureDir(path.dirname(filePath))
  const tmpPath = `${filePath}.${nanoid(6)}.tmp`
  try {
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        await fs.rename(tmpPath, filePath)
        return
      } catch (error) {
        if (!isWindowsRenameBusy(error) || attempt === 7) throw error
        await sleep(50 * (attempt + 1))
      }
    }
  } catch (error) {
    try { await fs.rm(tmpPath, { force: true }) } catch {}
    throw error
  }
}

function boardLockKey(projectId: string) {
  return `seedance-board:${projectId}`
}

function detectImageExtension(buffer: Buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg'
  if (buffer.subarray(0, 12).toString('ascii').startsWith('RIFF') && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp'
  return 'png'
}

function detectVideoExtension(mime: string) {
  if (mime.includes('webm')) return 'webm'
  return 'mp4'
}

function detectFrameExtension(mime: string) {
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg'
  if (mime.includes('webp')) return 'webp'
  return 'png'
}

function sanitizeFileName(value: string, fallback: string) {
  const cleaned = value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80)
  return cleaned || fallback
}

function cleanVisibleSeedancePrompt(prompt: string) {
  const withoutGuards = String(prompt ?? '')
    .replace(/\n*【Seedance2\.0 最终生成守门规则】[\s\S]*$/u, '')
    .replace(/\n*【星卡梦少女基础世界观补充】[\s\S]*$/u, '')
    .replace(/\n*【通讯卡专项执行】[\s\S]*$/u, '')
    .trim()
  return withoutGuards
    .replace(/角色对白（口型同步）：([^「\n]+?)（OS）/g, '旁白OS（画外音，不要求角色张嘴）：$1')
    .replace(/角色对白（口型同步）：([^「\n]+?)（VO）/g, '画外音VO（不要求角色张嘴）：$1')
    .replace(/角色对白（口型同步）([^「\n]+?)（OS）：/g, '旁白OS（画外音，不要求角色张嘴）：$1：')
    .replace(/角色对白（口型同步）([^「\n]+?)（VO）：/g, '画外音VO（不要求角色张嘴）：$1：')
    .replace(/角色对白（口型同步）([^「\n]+?)（OS）/g, '旁白OS（画外音，不要求角色张嘴）：$1')
    .replace(/角色对白（口型同步）([^「\n]+?)（VO）/g, '画外音VO（不要求角色张嘴）：$1')
}

function normalizeReferenceFrames(frames: unknown): SeedanceReferenceFrame[] {
  if (!Array.isArray(frames)) return []
  return frames
    .map((item) => item && typeof item === 'object' ? item as Partial<SeedanceReferenceFrame> : null)
    .filter((item): item is Partial<SeedanceReferenceFrame> => Boolean(item?.id && item.filename && item.public_url))
    .map((item) => ({
      id: String(item.id),
      filename: String(item.filename),
      public_url: String(item.public_url),
      captured_at: item.captured_at ?? nowIso(),
      source_video_version: Number.isFinite(Number(item.source_video_version)) ? Number(item.source_video_version) : undefined,
      source_time_seconds: Number.isFinite(Number(item.source_time_seconds)) ? Number(item.source_time_seconds) : undefined,
      width: Number.isFinite(Number(item.width)) ? Number(item.width) : undefined,
      height: Number.isFinite(Number(item.height)) ? Number(item.height) : undefined,
    }))
}

function normalizeContinuityReferences(references: unknown): SeedanceContinuityReference[] {
  if (!Array.isArray(references)) return []
  return references
    .map((item) => item && typeof item === 'object' ? item as Partial<SeedanceContinuityReference> : null)
    .filter((item): item is Partial<SeedanceContinuityReference> => Boolean(item?.id && item.source_card_id && item.frame_id))
    .map((item) => ({
      id: String(item.id),
      source_card_id: String(item.source_card_id),
      frame_id: String(item.frame_id),
      mode: item.mode === 'composition' || item.mode === 'first_frame' || item.mode === 'custom' ? item.mode : 'lighting',
      note: String(item.note ?? ''),
      added_at: item.added_at ?? nowIso(),
    }))
}

function normalizeLocalReferences(references: unknown): SeedanceLocalReference[] {
  if (!Array.isArray(references)) return []
  return references
    .map((item) => item && typeof item === 'object' ? item as Partial<SeedanceLocalReference> : null)
    .filter((item): item is Partial<SeedanceLocalReference> => Boolean(item?.id && item.name && item.filename && item.public_url))
    .map((item) => ({
      id: String(item.id),
      name: String(item.name).trim(),
      filename: String(item.filename),
      original_name: item.original_name ? String(item.original_name) : undefined,
      public_url: String(item.public_url),
      uploaded_at: item.uploaded_at ?? nowIso(),
      width: item.width,
      height: item.height,
    }))
}

function seedanceCardDraftFromSource(source: SeedanceCard | undefined): Partial<SeedanceCard> {
  if (!source) return {}
  return {
    title: `${source.title || `SEQ${String(source.index).padStart(2, '0')}`} 复制`,
    description: source.description,
    duration: source.duration,
    aspect_ratio: source.aspect_ratio,
    resolution: source.resolution,
    prompt: source.prompt,
    character_names: [...source.character_names],
    scene_names: [...source.scene_names],
    prop_names: [...source.prop_names],
    asset_catalog_file_ids: [...source.asset_catalog_file_ids],
    asset_catalog_excluded_file_ids: [...source.asset_catalog_excluded_file_ids],
    asset_bindings: source.asset_bindings.map((binding) => ({ ...binding })),
    continuity_references: source.continuity_references.map((reference) => ({ ...reference })),
  }
}

async function videoBaseName(projectId: string, card: SeedanceCard, versionNumber: number) {
  const project = await readProject(projectId).catch(() => null)
  const projectName = sanitizeFileName(project?.title ?? projectId, projectId)
  const sequenceName = sanitizeFileName(card.title || `SEQ${String(card.index).padStart(2, '0')}`, `SEQ${String(card.index).padStart(2, '0')}`)
  return `${projectName}_${sequenceName}_v${versionNumber}`
}

function normalizeCard(card: Partial<SeedanceCard>, index: number): SeedanceCard {
  const timestamp = nowIso()
  const resolution = card.resolution === '480p' || card.resolution === '720p' || card.resolution === '1080p' || card.resolution === '4k'
    ? card.resolution
    : '480p'
  const aspectRatio = card.aspect_ratio === '16:9' || card.aspect_ratio === '9:16' || card.aspect_ratio === '1:1'
    ? card.aspect_ratio
    : '16:9'
  return {
    id: card.id?.trim() || `seedance_${nanoid(10)}`,
    index,
    title: String(card.title ?? `视频片段 ${index}`).trim() || `视频片段 ${index}`,
    description: String(card.description ?? '').trim(),
    prompt: cleanVisibleSeedancePrompt(String(card.prompt ?? '').trim()),
    duration: Math.min(15, Math.max(4, Math.round(Number(card.duration ?? 5)))),
    aspect_ratio: aspectRatio,
    resolution,
    character_names: Array.isArray(card.character_names) ? card.character_names.map(String).filter(Boolean) : [],
    scene_names: Array.isArray(card.scene_names) ? card.scene_names.map(String).filter(Boolean) : [],
    prop_names: Array.isArray(card.prop_names) ? card.prop_names.map(String).filter(Boolean) : [],
    asset_catalog_file_ids: Array.isArray(card.asset_catalog_file_ids)
      ? Array.from(new Set(card.asset_catalog_file_ids.map(String).filter(Boolean)))
      : [],
    asset_catalog_excluded_file_ids: Array.isArray(card.asset_catalog_excluded_file_ids)
      ? Array.from(new Set(card.asset_catalog_excluded_file_ids.map(String).filter(Boolean)))
      : [],
    asset_bindings: Array.isArray(card.asset_bindings) ? card.asset_bindings : [],
    status: card.status ?? 'draft',
    task_id: card.task_id,
    error: card.error,
    quality_warnings: Array.isArray(card.quality_warnings) ? card.quality_warnings.map(String).filter(Boolean) : [],
    preview_versions: Array.isArray(card.preview_versions) ? card.preview_versions : [],
    video_versions: Array.isArray(card.video_versions) ? card.video_versions : [],
    selected_preview_version: card.selected_preview_version,
    selected_video_version: card.selected_video_version,
    reference_frames: normalizeReferenceFrames(card.reference_frames),
    continuity_references: normalizeContinuityReferences(card.continuity_references),
    local_references: normalizeLocalReferences(card.local_references),
    created_at: card.created_at ?? timestamp,
    updated_at: card.updated_at ?? timestamp,
  }
}

export function emptySeedanceBoard(projectId: string, sourceScript = ''): SeedanceBoard {
  return {
    project_id: projectId,
    source_script: sourceScript,
    workflow_result: undefined,
    cards: [],
    updated_at: nowIso(),
  }
}

export function normalizeSeedanceBoard(board: Partial<SeedanceBoard>, projectId: string): SeedanceBoard {
  return {
    project_id: projectId,
    source_script: String(board.source_script ?? ''),
    workflow_result: board.workflow_result,
    cards: Array.isArray(board.cards)
      ? board.cards.map((card, index) => normalizeCard(card, index + 1))
      : [],
    updated_at: board.updated_at ?? nowIso(),
  }
}

export async function readSeedanceBoard(projectId: string) {
  try {
    const raw = await fs.readFile(boardPath(projectId), 'utf-8')
    return normalizeSeedanceBoard(JSON.parse(raw) as Partial<SeedanceBoard>, projectId)
  } catch {
    return emptySeedanceBoard(projectId)
  }
}

async function writeSeedanceBoardUnlocked(board: SeedanceBoard) {
  const next = normalizeSeedanceBoard({ ...board, updated_at: nowIso() }, board.project_id)
  await writeJsonAtomic(boardPath(next.project_id), next)
  return next
}

export async function writeSeedanceBoard(board: SeedanceBoard) {
  return withWriteLock(boardLockKey(board.project_id), () => writeSeedanceBoardUnlocked(board))
}

function markdownFence(value: unknown, language = 'json') {
  return `\`\`\`${language}\n${typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2)}\n\`\`\``
}

function seedanceReportPath(projectId: string) {
  return path.join(seedanceRoot(projectId), 'seedance_workflow_report.md')
}

function seedanceReportHistoryPath(projectId: string) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return path.join(seedanceRoot(projectId), `seedance_workflow_report_${stamp}.md`)
}

export async function writeSeedanceWorkflowReport(board: SeedanceBoard) {
  await ensureDir(seedanceRoot(board.project_id))
  const workflow = board.workflow_result as Record<string, unknown> | undefined
  const totalDuration = board.cards.reduce((sum, card) => sum + Math.round(Number(card.duration || 0)), 0)
  const lines = [
    '# Seedance 剧本拆解工作流报告',
    '',
    `- 项目 ID：${board.project_id}`,
    `- 生成时间：${nowIso()}`,
    `- 视频卡片数：${board.cards.length}`,
    `- 卡片总时长：${totalDuration} 秒`,
    '',
    '## 剧本原文',
    '',
    markdownFence(board.source_script || '无', 'text'),
    '',
    '## 时长与 Sequence 概览',
    '',
    markdownFence({
      estimated_total_duration_seconds: workflow?.estimated_total_duration_seconds,
      duration_style: workflow?.duration_style,
      duration_reason: workflow?.duration_reason,
      sequence_count: workflow?.sequence_count ?? board.cards.length,
      average_sequence_duration: workflow?.average_sequence_duration,
      duration_check_result: workflow?.duration_check_result,
      actual_cards_total_duration_seconds: totalDuration,
    }),
    '',
    '## 剧本理解',
    '',
    markdownFence(workflow?.story_understanding ?? '模型未返回 story_understanding'),
    '',
    '## 场次拆分',
    '',
    markdownFence(workflow?.scene_breakdown ?? '模型未返回 scene_breakdown'),
    '',
    '## 关键节拍',
    '',
    markdownFence(workflow?.beats ?? '模型未返回 beats'),
    '',
    '## 导演节拍',
    '',
    markdownFence(workflow?.director_beats ?? '模型未返回 director_beats'),
    '',
    '## 镜头表',
    '',
    markdownFence(workflow?.shot_table ?? workflow?.shots ?? '模型未返回 shot_table'),
    '',
    '## 资产映射与逐镜头引用',
    '',
    markdownFence({
      asset_mapping: workflow?.asset_mapping,
      per_shot_asset_plan: workflow?.per_shot_asset_plan,
      reference_pack: workflow?.reference_pack,
    }),
    '',
    '## Sequence 分组',
    '',
    markdownFence(workflow?.sequence_grouping ?? workflow?.sequences ?? '模型未返回 sequence_grouping'),
    '',
    '## 质量门检查',
    '',
    markdownFence({
      prompt_executability_check: workflow?.prompt_executability_check,
      editing_continuity_check: workflow?.editing_continuity_check,
      duration_check_result: workflow?.duration_check_result,
      quality_warnings: workflow?.quality_warnings ?? [],
    }),
    '',
    '## 最终视频卡片 Prompt',
    '',
    ...board.cards.flatMap((card) => [
      `### ${card.title}（${card.duration}s）`,
      '',
      `描述：${card.description || '无'}`,
      '',
      `资产卡槽：${card.asset_bindings.map((asset, index) => `@图片${index + 1}=${asset.name}`).join('；') || '无'}`,
      '',
      markdownFence(card.prompt, 'text'),
      '',
    ]),
    '## 原始 workflow_result',
    '',
    markdownFence(board.workflow_result ?? '无 workflow_result'),
    '',
  ]
  const content = lines.join('\n')
  const latestPath = seedanceReportPath(board.project_id)
  const historyPath = seedanceReportHistoryPath(board.project_id)
  await fs.writeFile(latestPath, content, 'utf-8')
  await fs.writeFile(historyPath, content, 'utf-8')
  return { latestPath, historyPath }
}

export async function updateSeedanceCard(projectId: string, cardId: string, patch: Partial<SeedanceCard>) {
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const index = board.cards.findIndex((card) => card.id === cardId)
    if (index < 0) return null
    board.cards[index] = normalizeCard({
      ...board.cards[index],
      ...patch,
      updated_at: nowIso(),
    }, board.cards[index].index)
    await writeSeedanceBoardUnlocked(board)
    return board.cards[index]
  })
}

export async function createSeedanceCard(projectId: string, patch: Partial<SeedanceCard> = {}, options: { insertAfterCardId?: string } = {}) {
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const insertAfterIndex = options.insertAfterCardId
      ? board.cards.findIndex((candidate) => candidate.id === options.insertAfterCardId)
      : -1
    const insertIndex = insertAfterIndex >= 0 ? insertAfterIndex + 1 : board.cards.length
    const index = insertIndex + 1
    const sequenceId = `SEQ${String(index).padStart(2, '0')}`
    const sourceCard = insertAfterIndex >= 0
      ? board.cards[insertAfterIndex]
      : board.cards[board.cards.length - 1]
    const card = normalizeCard({
      id: `seedance_${nanoid(10)}`,
      title: sequenceId,
      description: '导演新增的视频片段',
      duration: 8,
      aspect_ratio: '16:9',
      resolution: '480p',
      // 中文说明：新增卡片先给一个完整的 Seedance 六段式骨架，导演只需要补镜头内容。
      prompt: '【视觉风格】\n- 类型：三维动画风格，国产少儿奇幻冒险动画质感，明亮梦幻，魔法少女卡牌精灵冒险氛围。\n\n【资产引用】\n- @图片1 = 当前卡片资产卡槽中的主参考图\n\n【镜头列表】（共 1 个镜头，总时长 8 秒）\n镜头1（0–8秒） 中景 平视·固定镜头 — 参考 @图片1，描述主体动作、表情、运镜和场景连续性。\n        音效：环境音自然延续。\n\n【声音总设计】\n无背景音乐，以环境音、动作音、轻微魔法音效为主。\n\n【禁止项】\n禁止非剧情需要的文字、字幕、水印、Logo、角标；画面不新增剧情、不改变角色关系。\n\n【强制声明】\n无背景音乐，仅保留环境音与人声；画面仅包含剧情所需内容。',
      // 中文说明：导演插入新卡片时优先复制左侧卡片的生产参数和资产绑定，只清空生成结果，方便在连续镜头上微调。
      ...seedanceCardDraftFromSource(sourceCard),
      ...patch,
      status: 'draft',
      task_id: undefined,
      error: undefined,
      preview_versions: [],
      video_versions: [],
      selected_preview_version: undefined,
      selected_video_version: undefined,
      reference_frames: [],
      local_references: [],
      asset_catalog_excluded_file_ids: [],
    }, index)
    const cards = [...board.cards]
    cards.splice(insertIndex, 0, card)
    const next = await writeSeedanceBoardUnlocked({ ...board, cards })
    return next.cards.find((candidate) => candidate.id === card.id) ?? next.cards[insertIndex]
  })
}

export async function deleteSeedanceCard(projectId: string, cardId: string, options: { deleteFiles?: boolean } = {}) {
  const result = await withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const card = board.cards.find((candidate) => candidate.id === cardId)
    if (!card) return null
    const nextCards = board.cards.filter((candidate) => candidate.id !== cardId)
    const next = await writeSeedanceBoardUnlocked({ ...board, cards: nextCards })
    return { deleted: card, board: next }
  })
  if (!result) return null
  if (options.deleteFiles ?? true) {
    // 中文说明：用户删除视频卡片时，同步清理该卡片的本地预览图和视频文件夹，避免磁盘里留下孤儿文件。
    await fs.rm(cardDir(projectId, cardId), { recursive: true, force: true })
  }
  return result
}

export function getSeedanceCardDir(projectId: string, cardId: string) {
  return cardDir(projectId, cardId)
}

function parseDataUrlImage(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/)
  if (!match) throw new Error('INVALID_REFERENCE_FRAME_IMAGE')
  return {
    mime: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
    buffer: Buffer.from(match[2], 'base64'),
  }
}

function continuityNote(mode: SeedanceContinuityReference['mode'], customNote?: string) {
  if (mode === 'first_frame') return customNote?.trim() || '参考上一段选定帧：作为本段首帧构图参考，保持角色位置、镜头方向和光影连续。'
  if (mode === 'composition') return customNote?.trim() || '参考上一段选定帧：保持镜头方向、空间关系、构图比例和角色站位连续。'
  if (mode === 'custom') return customNote?.trim() || '参考上一段选定帧：按导演补充说明保持视觉连续。'
  return customNote?.trim() || '参考上一段选定帧：只作为光影、色调和氛围参考，不要求完全复刻画面。'
}

export async function saveSeedanceReferenceFrame(
  projectId: string,
  cardId: string,
  input: {
    imageDataUrl: string
    sourceVideoVersion?: number
    sourceTimeSeconds?: number
    width?: number
    height?: number
  }
) {
  const parsed = parseDataUrlImage(input.imageDataUrl)
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const index = board.cards.findIndex((candidate) => candidate.id === cardId)
    if (index < 0) throw new Error('SEEDANCE_CARD_NOT_FOUND')
    const card = board.cards[index]
    const versionNumber = (card.reference_frames[card.reference_frames.length - 1]?.filename.match(/frame_v(\d+)/)?.[1]
      ? Number(card.reference_frames[card.reference_frames.length - 1].filename.match(/frame_v(\d+)/)?.[1])
      : card.reference_frames.length) + 1
    const frameId = `frame_${nanoid(10)}`
    const ext = detectFrameExtension(parsed.mime)
    const frameDir = path.join(cardDir(projectId, cardId), 'frames')
    await ensureDir(frameDir)
    const filename = `frames/frame_v${versionNumber}.${ext}`
    await fs.writeFile(path.join(cardDir(projectId, cardId), filename), parsed.buffer)
    const frame: SeedanceReferenceFrame = {
      id: frameId,
      filename,
      public_url: `/images/${projectId}/_seedance/${cardId}/${filename}`,
      captured_at: nowIso(),
      source_video_version: input.sourceVideoVersion,
      source_time_seconds: input.sourceTimeSeconds,
      width: input.width,
      height: input.height,
    }
    board.cards[index] = normalizeCard({
      ...card,
      reference_frames: [...card.reference_frames, frame],
      updated_at: nowIso(),
    }, card.index)
    const next = await writeSeedanceBoardUnlocked(board)
    return { frame, card: next.cards[index] ?? board.cards[index] }
  })
}

export async function addSeedanceContinuityReference(
  projectId: string,
  cardId: string,
  input: {
    sourceCardId: string
    frameId: string
    mode: SeedanceContinuityReference['mode']
    note?: string
  }
) {
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const targetIndex = board.cards.findIndex((candidate) => candidate.id === cardId)
    const target = board.cards[targetIndex]
    const source = board.cards.find((candidate) => candidate.id === input.sourceCardId)
    if (!target || !source) throw new Error('SEEDANCE_CARD_NOT_FOUND')
    if (!source.reference_frames.some((frame) => frame.id === input.frameId)) throw new Error('SEEDANCE_REFERENCE_FRAME_NOT_FOUND')
    const existing = target.continuity_references.filter((item) => !(item.source_card_id === input.sourceCardId && item.frame_id === input.frameId))
    const reference: SeedanceContinuityReference = {
      id: `continuity_${nanoid(10)}`,
      source_card_id: input.sourceCardId,
      frame_id: input.frameId,
      mode: input.mode,
      note: continuityNote(input.mode, input.note),
      added_at: nowIso(),
    }
    board.cards[targetIndex] = normalizeCard({
      ...target,
      continuity_references: [...existing, reference],
      updated_at: nowIso(),
    }, target.index)
    const next = await writeSeedanceBoardUnlocked(board)
    return { reference, card: next.cards[targetIndex] ?? board.cards[targetIndex] }
  })
}

export async function removeSeedanceContinuityReference(projectId: string, cardId: string, referenceId: string) {
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const index = board.cards.findIndex((candidate) => candidate.id === cardId)
    const card = board.cards[index]
    if (!card) throw new Error('SEEDANCE_CARD_NOT_FOUND')
    const nextReferences = card.continuity_references.filter((item) => item.id !== referenceId)
    board.cards[index] = normalizeCard({
      ...card,
      continuity_references: nextReferences,
      updated_at: nowIso(),
    }, card.index)
    const next = await writeSeedanceBoardUnlocked(board)
    return next.cards[index] ?? board.cards[index]
  })
}

function localReferenceBaseName(value: string, fallback = '图片') {
  const withoutExtension = value.replace(/\.[a-zA-Z0-9]{1,8}$/, '')
  const cleaned = withoutExtension
    .replace(/[@#]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
  return cleaned || fallback
}

function uniqueLocalReferenceName(baseName: string, card: SeedanceCard) {
  const used = new Set([
    ...card.local_references.map((item) => item.name.trim().toLowerCase()),
    ...card.asset_bindings.map((item) => item.name.trim().toLowerCase()),
  ].filter(Boolean))
  let name = baseName
  let index = 2
  while (used.has(name.toLowerCase())) {
    name = `${baseName}${index}`
    index += 1
  }
  return name
}

function promptMentionsLocalReference(prompt: string, name: string) {
  if (!prompt || !name) return false
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[\\s\\n，。；;、：:（(\\[])(@${escaped})(?=$|[\\s\\n，。；;、：:）)\\],.!?！？])`).test(prompt)
}

export async function saveSeedanceLocalReference(
  projectId: string,
  cardId: string,
  input: {
    buffer: Buffer
    mime: string
    originalName?: string
    name?: string
  }
) {
  if (!input.mime.startsWith('image/')) throw new Error('INVALID_LOCAL_REFERENCE_IMAGE')
  const ext = detectFrameExtension(input.mime || detectImageExtension(input.buffer))
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const index = board.cards.findIndex((candidate) => candidate.id === cardId)
    const card = board.cards[index]
    if (!card) throw new Error('SEEDANCE_CARD_NOT_FOUND')
    const referenceId = `local_ref_${nanoid(10)}`
    const displayBase = localReferenceBaseName(input.name?.trim() || input.originalName || referenceId)
    const name = uniqueLocalReferenceName(displayBase, card)
    const filename = `local_refs/${referenceId}.${ext}`
    await ensureDir(path.join(cardDir(projectId, cardId), 'local_refs'))
    await fs.writeFile(path.join(cardDir(projectId, cardId), filename), input.buffer)
    const reference: SeedanceLocalReference = {
      id: referenceId,
      name,
      filename,
      original_name: input.originalName,
      public_url: `/images/${projectId}/_seedance/${cardId}/${filename}`,
      uploaded_at: nowIso(),
    }
    board.cards[index] = normalizeCard({
      ...card,
      local_references: [...card.local_references, reference],
      updated_at: nowIso(),
    }, card.index)
    const next = await writeSeedanceBoardUnlocked(board)
    return { reference, card: next.cards[index] ?? board.cards[index] }
  })
}

export async function removeSeedanceLocalReference(projectId: string, cardId: string, referenceId: string) {
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const index = board.cards.findIndex((candidate) => candidate.id === cardId)
    const card = board.cards[index]
    if (!card) throw new Error('SEEDANCE_CARD_NOT_FOUND')
    const reference = card.local_references.find((item) => item.id === referenceId)
    if (reference) {
      await fs.rm(path.join(cardDir(projectId, cardId), reference.filename), { force: true })
    }
    board.cards[index] = normalizeCard({
      ...card,
      local_references: card.local_references.filter((item) => item.id !== referenceId),
      updated_at: nowIso(),
    }, card.index)
    const next = await writeSeedanceBoardUnlocked(board)
    return next.cards[index] ?? board.cards[index]
  })
}

export async function loadSeedanceLocalReferenceImages(projectId: string, card: SeedanceCard, prompt?: string) {
  const loaded = []
  for (const reference of card.local_references) {
    if (prompt !== undefined && !promptMentionsLocalReference(prompt, reference.name)) continue
    const filePath = path.join(cardDir(projectId, card.id), reference.filename)
    const buffer = await fs.readFile(filePath)
    loaded.push({
      id: reference.id,
      localAlias: `@${reference.name}`,
      localName: reference.name,
      filename: path.basename(reference.filename),
      mime: imageMimeByFrameFile(reference.filename),
      buffer,
    })
  }
  return loaded
}

export async function loadSeedanceContinuityReferenceImages(
  projectId: string,
  card: SeedanceCard,
  shouldLoad?: (reference: SeedanceContinuityReference, index: number) => boolean
) {
  const board = await readSeedanceBoard(projectId)
  const loaded = []
  for (const [index, reference] of card.continuity_references.entries()) {
    if (shouldLoad && !shouldLoad(reference, index)) continue
    const source = board.cards.find((candidate) => candidate.id === reference.source_card_id)
    const frame = source?.reference_frames.find((candidate) => candidate.id === reference.frame_id)
    if (!source || !frame) continue
    const filePath = path.join(cardDir(projectId, source.id), frame.filename)
    const buffer = await fs.readFile(filePath)
    loaded.push({
      reference,
      referenceIndex: index,
      frame,
      sourceCard: source,
      buffer,
      mime: imageMimeByFrameFile(frame.filename),
      filename: path.basename(frame.filename),
    })
  }
  return loaded
}

function imageMimeByFrameFile(filename: string) {
  const ext = path.extname(filename).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  return 'image/png'
}

export async function saveSeedancePreview(
  projectId: string,
  cardId: string,
  buffer: Buffer,
  meta: Pick<SeedancePreviewVersion, 'prompt' | 'width' | 'height'>
) {
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const index = board.cards.findIndex((candidate) => candidate.id === cardId)
    const card = board.cards[index]
    if (!card) throw new Error('SEEDANCE_CARD_NOT_FOUND')
    await ensureDir(cardDir(projectId, cardId))
    const versionNumber = (card.preview_versions[card.preview_versions.length - 1]?.version ?? 0) + 1
    const ext = detectImageExtension(buffer)
    const filename = `preview_v${versionNumber}.${ext}`
    await fs.writeFile(path.join(cardDir(projectId, cardId), filename), buffer)
    const version: SeedancePreviewVersion = {
      version: versionNumber,
      filename,
      public_url: `/images/${projectId}/_seedance/${cardId}/${filename}`,
      generated_at: nowIso(),
      prompt: meta.prompt,
      width: meta.width,
      height: meta.height,
    }
    board.cards[index] = normalizeCard({
      ...card,
      status: 'preview_ready',
      error: undefined,
      preview_versions: [...card.preview_versions, version],
      selected_preview_version: version.version,
      updated_at: nowIso(),
    }, card.index)
    await writeSeedanceBoardUnlocked(board)
    return version
  })
}

export async function saveSeedanceVideo(
  projectId: string,
  cardId: string,
  buffer: Buffer,
  meta: Pick<SeedanceVideoVersion, 'prompt' | 'provider_job_id' | 'duration_ms' | 'width' | 'height' | 'usage_tokens' | 'estimated_cost_cny' | 'cost_note' | 'provider_model' | 'provider_resolution'> & {
    mime: string
    posterBuffer?: Buffer
  }
) {
  return withWriteLock(boardLockKey(projectId), async () => {
    const board = await readSeedanceBoard(projectId)
    const index = board.cards.findIndex((candidate) => candidate.id === cardId)
    const card = board.cards[index]
    if (!card) throw new Error('SEEDANCE_CARD_NOT_FOUND')
    await ensureDir(cardDir(projectId, cardId))
    const versionNumber = (card.video_versions[card.video_versions.length - 1]?.version ?? 0) + 1
    const baseName = await videoBaseName(projectId, card, versionNumber)
    const filename = `${baseName}.${detectVideoExtension(meta.mime)}`
    await fs.writeFile(path.join(cardDir(projectId, cardId), filename), buffer)
    let posterUrl: string | undefined
    if (meta.posterBuffer) {
      const posterFilename = `${baseName}_poster.${detectImageExtension(meta.posterBuffer)}`
      await fs.writeFile(path.join(cardDir(projectId, cardId), posterFilename), meta.posterBuffer)
      posterUrl = `/images/${projectId}/_seedance/${cardId}/${posterFilename}`
    }
    const version: SeedanceVideoVersion = {
      version: versionNumber,
      filename,
      public_url: `/images/${projectId}/_seedance/${cardId}/${filename}`,
      poster_url: posterUrl,
      generated_at: nowIso(),
      prompt: meta.prompt,
      provider_job_id: meta.provider_job_id,
      duration_ms: meta.duration_ms,
      width: meta.width,
      height: meta.height,
      usage_tokens: meta.usage_tokens,
      estimated_cost_cny: meta.estimated_cost_cny,
      cost_note: meta.cost_note,
      provider_model: meta.provider_model,
      provider_resolution: meta.provider_resolution,
    }
    board.cards[index] = normalizeCard({
      ...card,
      status: 'video_ready',
      error: undefined,
      video_versions: [...card.video_versions, version],
      selected_video_version: version.version,
      updated_at: nowIso(),
    }, card.index)
    await writeSeedanceBoardUnlocked(board)
    return version
  })
}
