import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type { NineGridBoard, NineGridCell, NineGridGroup, NineGridVersion } from '../types/index.js'

const BOARD_FILENAME = 'board.json'

function nowIso() {
  return new Date().toISOString()
}

function projectNineGridDir(projectId: string) {
  return path.join(config.projectsDir, projectId, '_nine_grid')
}

function imagesDir(projectId: string) {
  return path.join(projectNineGridDir(projectId), 'images')
}

function boardPath(projectId: string) {
  return path.join(projectNineGridDir(projectId), BOARD_FILENAME)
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

function normalizeCells(cells: Partial<NineGridCell>[] | undefined): NineGridCell[] {
  const source = Array.isArray(cells) ? cells : []
  return Array.from({ length: 9 }, (_, index) => {
    const item = source.find((cell) => Number(cell.index) === index + 1) ?? source[index] ?? {}
    return {
      index: index + 1,
      description: String(item.description ?? '').trim(),
      prompt: String(item.prompt ?? '').trim(),
    }
  })
}

function normalizeGroup(group: Partial<NineGridGroup>, index: number): NineGridGroup {
  const timestamp = nowIso()
  return {
    id: group.id?.trim() || `nine_grid_${nanoid(10)}`,
    index,
    title: String(group.title ?? `九宫格段落 ${index}`).trim() || `九宫格段落 ${index}`,
    story_function: String(group.story_function ?? '').trim(),
    emotion_arc: String(group.emotion_arc ?? '').trim(),
    scene_names: Array.isArray(group.scene_names) ? group.scene_names.map(String).filter(Boolean) : [],
    character_names: Array.isArray(group.character_names) ? group.character_names.map(String).filter(Boolean) : [],
    prop_names: Array.isArray(group.prop_names) ? group.prop_names.map(String).filter(Boolean) : [],
    cells: normalizeCells(group.cells),
    grid_prompt: String(group.grid_prompt ?? '').trim(),
    asset_catalog_file_ids: Array.isArray(group.asset_catalog_file_ids)
      ? Array.from(new Set(group.asset_catalog_file_ids.map(String).filter(Boolean)))
      : [],
    asset_binding_status: group.asset_binding_status,
    asset_binding_note: group.asset_binding_note,
    status: group.status ?? 'draft',
    task_id: group.task_id,
    error: group.error,
    versions: Array.isArray(group.versions) ? group.versions : [],
    created_at: group.created_at ?? timestamp,
    updated_at: group.updated_at ?? timestamp,
  }
}

export function emptyNineGridBoard(projectId: string, sourceScript = ''): NineGridBoard {
  return {
    project_id: projectId,
    source_script: sourceScript,
    groups: [],
    updated_at: nowIso(),
  }
}

export function normalizeNineGridBoard(board: Partial<NineGridBoard>, projectId: string): NineGridBoard {
  return {
    project_id: projectId,
    source_script: String(board.source_script ?? ''),
    groups: Array.isArray(board.groups)
      ? board.groups.map((group, index) => normalizeGroup(group, index + 1))
      : [],
    updated_at: board.updated_at ?? nowIso(),
  }
}

export async function readNineGridBoard(projectId: string): Promise<NineGridBoard> {
  try {
    const raw = await fs.readFile(boardPath(projectId), 'utf-8')
    return normalizeNineGridBoard(JSON.parse(raw) as Partial<NineGridBoard>, projectId)
  } catch {
    return emptyNineGridBoard(projectId)
  }
}

export async function writeNineGridBoard(board: NineGridBoard) {
  const next = normalizeNineGridBoard({
    ...board,
    updated_at: nowIso(),
  }, board.project_id)
  await writeJsonAtomic(boardPath(next.project_id), next)
  return next
}

export async function updateNineGridGroup(projectId: string, groupId: string, patch: Partial<NineGridGroup>) {
  const board = await readNineGridBoard(projectId)
  const index = board.groups.findIndex((group) => group.id === groupId)
  if (index < 0) return null
  board.groups[index] = normalizeGroup({
    ...board.groups[index],
    ...patch,
    updated_at: nowIso(),
  }, board.groups[index].index)
  await writeNineGridBoard(board)
  return board.groups[index]
}

export async function saveNineGridVersion(
  projectId: string,
  groupId: string,
  buffer: Buffer,
  meta: Pick<NineGridVersion, 'model' | 'prompt' | 'width' | 'height'>
) {
  const board = await readNineGridBoard(projectId)
  const group = board.groups.find((candidate) => candidate.id === groupId)
  if (!group) throw new Error('NINE_GRID_GROUP_NOT_FOUND')
  await ensureDir(imagesDir(projectId))
  const versionNumber = (group.versions[group.versions.length - 1]?.version ?? 0) + 1
  const ext = detectImageExtension(buffer)
  const filename = `${groupId}_v${versionNumber}.${ext}`
  const filePath = path.join(imagesDir(projectId), filename)
  await fs.writeFile(filePath, buffer)
  const version: NineGridVersion = {
    version: versionNumber,
    filename,
    public_url: `/images/${projectId}/_nine_grid/images/${filename}`,
    generated_at: nowIso(),
    model: meta.model,
    prompt: meta.prompt,
    width: meta.width,
    height: meta.height,
  }
  await updateNineGridGroup(projectId, groupId, {
    status: 'generated',
    error: undefined,
    versions: [...group.versions, version],
  })
  return version
}

export async function resolveNineGridVersionPath(projectId: string, groupId: string, versionNumber: number) {
  const board = await readNineGridBoard(projectId)
  const group = board.groups.find((candidate) => candidate.id === groupId)
  if (!group) throw new Error('NINE_GRID_GROUP_NOT_FOUND')
  const version = group.versions.find((candidate) => candidate.version === versionNumber)
  if (!version) throw new Error('NINE_GRID_VERSION_NOT_FOUND')
  return {
    group,
    version,
    filePath: path.join(imagesDir(projectId), version.filename),
  }
}
