import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import { readProject } from './fileSystem.js'
import type {
  SeedanceBoard,
  SeedanceCard,
  SeedancePreviewVersion,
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

async function writeJsonAtomic(filePath: string, data: unknown) {
  await ensureDir(path.dirname(filePath))
  const tmpPath = `${filePath}.${nanoid(6)}.tmp`
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
  await fs.rename(tmpPath, filePath)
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

async function videoBaseName(projectId: string, card: SeedanceCard, versionNumber: number) {
  const project = await readProject(projectId).catch(() => null)
  const projectName = sanitizeFileName(project?.title ?? projectId, projectId)
  const sequenceName = sanitizeFileName(card.title || `SEQ${String(card.index).padStart(2, '0')}`, `SEQ${String(card.index).padStart(2, '0')}`)
  return `${projectName}_${sequenceName}_video_v${versionNumber}`
}

function normalizeCard(card: Partial<SeedanceCard>, index: number): SeedanceCard {
  const timestamp = nowIso()
  const resolution = card.resolution === '480p' || card.resolution === '720p' || card.resolution === '1080p' || card.resolution === '4k'
    ? card.resolution
    : '720p'
  const aspectRatio = card.aspect_ratio === '16:9' || card.aspect_ratio === '9:16' || card.aspect_ratio === '1:1'
    ? card.aspect_ratio
    : '16:9'
  return {
    id: card.id?.trim() || `seedance_${nanoid(10)}`,
    index,
    title: String(card.title ?? `视频片段 ${index}`).trim() || `视频片段 ${index}`,
    description: String(card.description ?? '').trim(),
    prompt: String(card.prompt ?? '').trim(),
    duration: Math.min(15, Math.max(4, Math.round(Number(card.duration ?? 5)))),
    aspect_ratio: aspectRatio,
    resolution,
    character_names: Array.isArray(card.character_names) ? card.character_names.map(String).filter(Boolean) : [],
    scene_names: Array.isArray(card.scene_names) ? card.scene_names.map(String).filter(Boolean) : [],
    prop_names: Array.isArray(card.prop_names) ? card.prop_names.map(String).filter(Boolean) : [],
    asset_catalog_file_ids: Array.isArray(card.asset_catalog_file_ids)
      ? Array.from(new Set(card.asset_catalog_file_ids.map(String).filter(Boolean)))
      : [],
    asset_bindings: Array.isArray(card.asset_bindings) ? card.asset_bindings : [],
    status: card.status ?? 'draft',
    task_id: card.task_id,
    error: card.error,
    preview_versions: Array.isArray(card.preview_versions) ? card.preview_versions : [],
    video_versions: Array.isArray(card.video_versions) ? card.video_versions : [],
    selected_preview_version: card.selected_preview_version,
    selected_video_version: card.selected_video_version,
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

export async function writeSeedanceBoard(board: SeedanceBoard) {
  const next = normalizeSeedanceBoard({ ...board, updated_at: nowIso() }, board.project_id)
  await writeJsonAtomic(boardPath(next.project_id), next)
  return next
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
  const board = await readSeedanceBoard(projectId)
  const index = board.cards.findIndex((card) => card.id === cardId)
  if (index < 0) return null
  board.cards[index] = normalizeCard({
    ...board.cards[index],
    ...patch,
    updated_at: nowIso(),
  }, board.cards[index].index)
  await writeSeedanceBoard(board)
  return board.cards[index]
}

export async function createSeedanceCard(projectId: string, patch: Partial<SeedanceCard> = {}, options: { insertAfterCardId?: string } = {}) {
  const board = await readSeedanceBoard(projectId)
  const insertAfterIndex = options.insertAfterCardId
    ? board.cards.findIndex((candidate) => candidate.id === options.insertAfterCardId)
    : -1
  const insertIndex = insertAfterIndex >= 0 ? insertAfterIndex + 1 : board.cards.length
  const index = insertIndex + 1
  const sequenceId = `SEQ${String(index).padStart(2, '0')}`
  const card = normalizeCard({
    id: `seedance_${nanoid(10)}`,
    title: sequenceId,
    description: '导演新增的视频片段',
    duration: 8,
    aspect_ratio: '16:9',
    resolution: '720p',
    status: 'draft',
    // 中文说明：新增卡片先给一个完整的 Seedance 六段式骨架，导演只需要补镜头内容。
    prompt: '【视觉风格】\n- 类型：三维动画风格，国产少儿奇幻冒险动画质感，明亮梦幻，魔法少女卡牌精灵冒险氛围。\n\n【资产引用】\n- @图片1 = 当前卡片资产卡槽中的主参考图\n\n【镜头列表】（共 1 个镜头，总时长 8 秒）\n镜头1（0–8秒） 中景 平视·固定镜头 — 参考 @图片1，描述主体动作、表情、运镜和场景连续性。\n        音效：环境音自然延续。\n\n【声音总设计】\n无背景音乐，以环境音、动作音、轻微魔法音效为主。\n\n【禁止项】\n禁止非剧情需要的文字、字幕、水印、Logo、角标；画面不新增剧情、不改变角色关系。\n\n【强制声明】\n无背景音乐，仅保留环境音与人声；画面仅包含剧情所需内容。',
    ...patch,
  }, index)
  const cards = [...board.cards]
  cards.splice(insertIndex, 0, card)
  const next = await writeSeedanceBoard({ ...board, cards })
  return next.cards.find((candidate) => candidate.id === card.id) ?? next.cards[insertIndex]
}

export async function deleteSeedanceCard(projectId: string, cardId: string, options: { deleteFiles?: boolean } = {}) {
  const board = await readSeedanceBoard(projectId)
  const card = board.cards.find((candidate) => candidate.id === cardId)
  if (!card) return null
  const nextCards = board.cards.filter((candidate) => candidate.id !== cardId)
  const next = await writeSeedanceBoard({ ...board, cards: nextCards })
  if (options.deleteFiles ?? true) {
    // 中文说明：用户删除视频卡片时，同步清理该卡片的本地预览图和视频文件夹，避免磁盘里留下孤儿文件。
    await fs.rm(cardDir(projectId, cardId), { recursive: true, force: true })
  }
  return { deleted: card, board: next }
}

export function getSeedanceCardDir(projectId: string, cardId: string) {
  return cardDir(projectId, cardId)
}

export async function saveSeedancePreview(
  projectId: string,
  cardId: string,
  buffer: Buffer,
  meta: Pick<SeedancePreviewVersion, 'prompt' | 'width' | 'height'>
) {
  const board = await readSeedanceBoard(projectId)
  const card = board.cards.find((candidate) => candidate.id === cardId)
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
  await updateSeedanceCard(projectId, cardId, {
    status: 'preview_ready',
    error: undefined,
    preview_versions: [...card.preview_versions, version],
    selected_preview_version: version.version,
  })
  return version
}

export async function saveSeedanceVideo(
  projectId: string,
  cardId: string,
  buffer: Buffer,
  meta: Pick<SeedanceVideoVersion, 'prompt' | 'provider_job_id' | 'duration_ms' | 'width' | 'height'> & {
    mime: string
    posterBuffer?: Buffer
  }
) {
  const board = await readSeedanceBoard(projectId)
  const card = board.cards.find((candidate) => candidate.id === cardId)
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
  }
  await updateSeedanceCard(projectId, cardId, {
    status: 'video_ready',
    error: undefined,
    video_versions: [...card.video_versions, version],
    selected_video_version: version.version,
  })
  return version
}
