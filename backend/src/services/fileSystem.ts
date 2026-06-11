import fs from 'fs/promises'
import path from 'path'
import { config } from '../config.js'
import type { Project, Shot, ProjectSummary, ProjectSettings, ShotGenerationContext, Character, Scene, Prop, CharacterBinding, ShotTableDraft, RefAsset, GlobalEntities } from '../types/index.js'
import { withWriteLock } from './writeQueue.js'

const PROJECTS_DIR = config.projectsDir
const ASSETS_DIR = config.assetsDir.replace(/\//g, path.sep)
const GLOBAL_DATA_DIR = path.join(ASSETS_DIR, '_global')
const GLOBAL_REFS_DIR = path.join(GLOBAL_DATA_DIR, 'references')

async function ensureDir(dirPath: string) {
  await fs.mkdir(dirPath, { recursive: true })
}

async function atomicWriteJson(filePath: string, data: unknown) {
  await ensureDir(path.dirname(filePath))
  const tempPath = `${filePath}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf-8')
    await fs.rename(tempPath, filePath)
  } catch (err) {
    try { await fs.unlink(tempPath) } catch {}
    throw err
  }
}

function projectDir(projectId: string) {
  return path.join(PROJECTS_DIR, projectId)
}

function shotDir(projectId: string, shotId: string) {
  return path.join(PROJECTS_DIR, projectId, shotId)
}

function projectJsonPath(projectId: string) {
  return path.join(projectDir(projectId), 'project.json')
}

function shotJsonPath(projectId: string, shotId: string) {
  return path.join(shotDir(projectId, shotId), 'shot.json')
}

function sanitizeCode(value: string | undefined, fallback: string) {
  const cleaned = (value ?? '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return cleaned || fallback
}

function formatShotCode(value: number) {
  return String(value).padStart(4, '0')
}

function parseNumericShotCode(code: string | undefined) {
  return code && /^\d+$/.test(code) ? Number(code) : null
}

function defaultShotCode(index: number) {
  return formatShotCode((index + 1) * 10)
}

function chooseInsertedShotCode(prev?: Shot, next?: Shot) {
  const prevNum = parseNumericShotCode(prev?.shot_code)
  const nextNum = parseNumericShotCode(next?.shot_code)
  if (prevNum !== null && nextNum !== null) {
    const candidate = Math.floor((prevNum + nextNum) / 2)
    if (candidate > prevNum && candidate < nextNum) return formatShotCode(candidate)
    return null
  }
  if (prevNum !== null) return formatShotCode(prevNum + 10)
  if (nextNum !== null && nextNum > 1) return formatShotCode(Math.max(1, nextNum - 10))
  return undefined
}

function projectCode(project: Project) {
  return sanitizeCode(project.settings.project_code ?? project.title, 'project')
}

function normalizeCustomShotCode(value: string | undefined) {
  if (!value?.trim()) return ''
  return sanitizeCode(value, '')
}

function createDefaultGenerationContext(): ShotGenerationContext {
  return {
    image: { materials: [] },
    video: { prompt: '', materials: [] },
  }
}

function normalizeGenerationContext(value: Shot['generation_context'] | undefined): ShotGenerationContext {
  return {
    image: {
      materials: value?.image?.materials ?? [],
    },
    video: {
      prompt: value?.video?.prompt ?? '',
      start: value?.video?.start,
      end: value?.video?.end,
      materials: value?.video?.materials ?? [],
    },
  }
}

function normalizeProject(raw: unknown): Project {
  const p = raw as Partial<Project>
  return {
    id: p.id ?? '',
    kind: p.kind === 'test' ? 'test' : 'production',
    lifecycle: p.lifecycle === 'archived' ? 'archived' : 'active',
    title: p.title ?? '',
    description: p.description ?? '',
    script: p.script ?? '',
    shot_order: p.shot_order ?? [],
    settings: { ...defaultSettings, ...(p.settings ?? {}) },
    characters: p.characters ?? [],
    scenes: p.scenes ?? [],
    props: p.props ?? [],
    shot_table_draft: p.shot_table_draft,
    created_at: p.created_at ?? new Date().toISOString(),
    updated_at: p.updated_at ?? new Date().toISOString(),
  }
}

function normalizeShot(raw: unknown): Shot {
  const s = raw as Partial<Shot>
  return {
    id: s.id ?? '',
    project_id: s.project_id ?? '',
    shot_code: s.shot_code,
    description: s.description ?? '',
    shot_type: s.shot_type ?? 'wide',
    prompt: s.prompt ?? '',
    current_version: s.current_version ?? 0,
    approved_version: s.approved_version ?? 0,
    review_status: s.review_status ?? 'todo',
    assignee_id: s.assignee_id,
    assignee_name: s.assignee_name,
    task_status: s.task_status ?? 'todo',
    versions: s.versions ?? [],
    notes: s.notes ?? '',
    dialogue: s.dialogue ?? '',
    reference_ids: s.reference_ids ?? [],
    generation_context: normalizeGenerationContext(s.generation_context),
    scene_id: s.scene_id,
    scene_asset_entity_id: s.scene_asset_entity_id,
    scene_asset_variant_id: s.scene_asset_variant_id,
    character_bindings: s.character_bindings ?? [],
    prop_ids: s.prop_ids ?? [],
    prop_asset_bindings: s.prop_asset_bindings ?? {},
    asset_catalog_file_ids: s.asset_catalog_file_ids ?? [],
    asset_binding_status: s.asset_binding_status ?? 'unbound',
    asset_binding_note: s.asset_binding_note ?? '',
    created_at: s.created_at ?? new Date().toISOString(),
    updated_at: s.updated_at ?? new Date().toISOString(),
  }
}

export function generateShotId(): string {
  return `shot_${Date.now()}${Math.floor(Math.random() * 900 + 100)}`
}

export function generateProjectId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9一-鿿]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  const ts = Date.now()
  return `${slug}-${ts}`
}

const defaultSettings: ProjectSettings = {
  aspect_ratio: '16:9',
  style_preset: '3d_animation',
  default_image_model: 'placeholder',
  image_width: 1024,
  image_height: 576,
  project_code: 'project',
}

function projectThumbnailFromShot(projectId: string, shotId: string, shot: Shot) {
  if (shot.current_version <= 0) return undefined
  const current = shot.versions.find((item) => item.version === shot.current_version)
  if (!current) return undefined

  // 中文说明：首页项目封面只能显示图片。当前版本如果是视频，就优先用视频海报；没有海报再回退到最近一张图片版本。
  if ((current.media_type ?? 'image') === 'video') {
    if (current.poster_filename) return `/images/${projectId}/${shotId}/${current.poster_filename}`
    const latestImage = [...shot.versions]
      .filter((item) => (item.media_type ?? 'image') === 'image' && item.status !== 'failed')
      .sort((left, right) => right.version - left.version)[0]
    return latestImage ? `/images/${projectId}/${shotId}/${latestImage.filename}` : undefined
  }

  return `/images/${projectId}/${shotId}/${current.filename}`
}

async function projectThumbnailFromSeedance(projectId: string) {
  try {
    const raw = await fs.readFile(path.join(PROJECTS_DIR, projectId, '_seedance', 'board.json'), 'utf-8')
    const board = JSON.parse(raw) as {
      cards?: Array<{
        id?: string
        selected_preview_version?: number
        selected_video_version?: number
        preview_versions?: Array<{ version: number; public_url?: string }>
        video_versions?: Array<{ version: number; poster_url?: string }>
      }>
    }
    for (const card of board.cards ?? []) {
      const selectedVideo = card.video_versions?.find((version) => version.version === card.selected_video_version)
        ?? card.video_versions?.[card.video_versions.length - 1]
      if (selectedVideo?.poster_url) return selectedVideo.poster_url
      const selectedPreview = card.preview_versions?.find((version) => version.version === card.selected_preview_version)
        ?? card.preview_versions?.[card.preview_versions.length - 1]
      if (selectedPreview?.public_url) return selectedPreview.public_url
    }
  } catch {
    // 没有 Seedance 数据时保持普通项目封面逻辑。
  }
  return undefined
}

async function seedanceCardCount(projectId: string) {
  try {
    const raw = await fs.readFile(path.join(PROJECTS_DIR, projectId, '_seedance', 'board.json'), 'utf-8')
    const board = JSON.parse(raw) as { cards?: unknown[] }
    return Array.isArray(board.cards) ? board.cards.length : 0
  } catch {
    return 0
  }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  await ensureDir(PROJECTS_DIR)
  const entries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true })
  const summaries: ProjectSummary[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    try {
      const proj = await readProject(entry.name)
      let thumbnail: string | undefined
      const firstShotId = proj.shot_order[0]
      if (firstShotId) {
        try {
          const shot = await readShot(entry.name, firstShotId)
          thumbnail = projectThumbnailFromShot(proj.id, firstShotId, shot)
        } catch {
          // ignore missing shot
        }
      }
      if (!thumbnail) {
        // 中文说明：有些项目只做 Seedance 视频卡片，还没有普通分镜图；首页封面用 Seedance 预览图兜底。
        thumbnail = await projectThumbnailFromSeedance(proj.id)
      }
      const seedanceCount = await seedanceCardCount(proj.id)
      summaries.push({
        id: proj.id,
        kind: proj.kind,
        lifecycle: proj.lifecycle,
        title: proj.title,
        description: proj.description,
        shot_count: proj.shot_order.length,
        seedance_card_count: seedanceCount,
        thumbnail,
        updated_at: proj.updated_at,
        created_at: proj.created_at,
      })
    } catch {
    }
  }

  return summaries.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

export async function readProject(projectId: string): Promise<Project> {
  const raw = await fs.readFile(projectJsonPath(projectId), 'utf-8')
  return normalizeProject(JSON.parse(raw))
}

export async function writeProject(project: Project): Promise<void> {
  const filePath = projectJsonPath(project.id)
  await withWriteLock(filePath, () => atomicWriteJson(filePath, project))
}

export async function createProject(title: string, description = '', kind: Project['kind'] = 'production'): Promise<Project> {
  const id = generateProjectId(title)
  const now = new Date().toISOString()
  const project: Project = {
    id,
    kind,
    lifecycle: 'active',
    title,
    description,
    script: '',
    shot_order: [],
    settings: { ...defaultSettings, project_code: sanitizeCode(title, 'project') },
    created_at: now,
    updated_at: now,
  }
  await writeProject(project)
  return project
}

export async function deleteProject(projectId: string): Promise<void> {
  await fs.rm(projectDir(projectId), { recursive: true, force: true })
}

export async function readShot(projectId: string, shotId: string): Promise<Shot> {
  const raw = await fs.readFile(shotJsonPath(projectId, shotId), 'utf-8')
  return normalizeShot(JSON.parse(raw))
}

export async function writeShot(projectId: string, shot: Shot): Promise<void> {
  const normalized: Shot = normalizeShot(shot)
  const filePath = shotJsonPath(projectId, shot.id)
  await withWriteLock(filePath, () => atomicWriteJson(filePath, normalized))
}

export async function readAllShots(projectId: string): Promise<Shot[]> {
  const project = await readProject(projectId)
  const shots: Shot[] = []
  for (const [index, shotId] of project.shot_order.entries()) {
    try {
      const shot = await readShot(projectId, shotId)
      if (!shot.shot_code) {
        shot.shot_code = defaultShotCode(index)
        await writeShot(projectId, shot)
      }
      shots.push(shot)
    } catch {
    }
  }
  return shots
}

export async function createShot(
  projectId: string,
  afterShotId: string | null | undefined,
  overrides: Partial<Shot> = {}
): Promise<Shot> {
  const project = await readProject(projectId)
  const existingShots = await readAllShots(projectId)
  const usedCodes = new Set(existingShots.map((item) => item.shot_code).filter(Boolean))
  const customCode = normalizeCustomShotCode(overrides.shot_code)
  let shotCode = customCode

  if (customCode && usedCodes.has(customCode)) {
    throw new Error('SHOT_CODE_EXISTS')
  }

  if (!shotCode) {
    if (afterShotId) {
      const idx = project.shot_order.indexOf(afterShotId)
      const prev = idx >= 0 ? existingShots.find((item) => item.id === project.shot_order[idx]) : undefined
      const next = idx >= 0 ? existingShots.find((item) => item.id === project.shot_order[idx + 1]) : undefined
      shotCode = chooseInsertedShotCode(prev, next) ?? ''
      if (!shotCode) throw new Error('NO_SHOT_CODE_GAP')
    } else {
      const maxCode = existingShots.reduce((max, item) => {
        const num = parseNumericShotCode(item.shot_code)
        return num === null ? max : Math.max(max, num)
      }, 0)
      shotCode = formatShotCode(maxCode + 10)
    }
  }

  const shot = await writeNewShot(projectId, { ...overrides, shot_code: shotCode })

  if (afterShotId) {
    const idx = project.shot_order.indexOf(afterShotId)
    if (idx >= 0) {
      project.shot_order.splice(idx + 1, 0, shot.id)
    } else {
      project.shot_order.push(shot.id)
    }
  } else {
    project.shot_order.push(shot.id)
  }
  project.updated_at = new Date().toISOString()
  await writeProject(project)

  return shot
}

// ----------------------------------------------------------------
// 仅创建 shot 文件夹与 shot.json，不读写 project.json
// 用于批量 commit 场景，由调用方在最后一次性写入 project.shot_order
// ----------------------------------------------------------------
export async function writeNewShot(
  projectId: string,
  overrides: Partial<Shot> = {}
): Promise<Shot> {
  const id = generateShotId()
  const now = new Date().toISOString()
  const shot: Shot = {
    id,
    project_id: projectId,
    shot_code: overrides.shot_code,
    description: overrides.description ?? '',
    shot_type: overrides.shot_type ?? 'wide',
    prompt: overrides.prompt ?? '',
    current_version: 0,
    approved_version: 0,
    review_status: 'todo',
    assignee_id: overrides.assignee_id,
    assignee_name: overrides.assignee_name,
    task_status: overrides.task_status ?? 'todo',
    versions: [],
    notes: '',
    reference_ids: overrides.reference_ids ?? [],
    dialogue: overrides.dialogue ?? '',
    generation_context: normalizeGenerationContext(overrides.generation_context ?? createDefaultGenerationContext()),
    scene_id: overrides.scene_id,
    scene_asset_entity_id: overrides.scene_asset_entity_id,
    scene_asset_variant_id: overrides.scene_asset_variant_id,
    character_bindings: overrides.character_bindings ?? [],
    prop_ids: overrides.prop_ids ?? [],
    prop_asset_bindings: overrides.prop_asset_bindings ?? {},
    asset_catalog_file_ids: overrides.asset_catalog_file_ids ?? [],
    asset_binding_status: overrides.asset_binding_status ?? 'unbound',
    asset_binding_note: overrides.asset_binding_note ?? '',
    created_at: now,
    updated_at: now,
  }

  await ensureDir(shotDir(projectId, id))
  await writeShot(projectId, shot)
  return shot
}

// 仅删除 shot 文件夹，不修改 project.json
export async function removeShotDir(projectId: string, shotId: string): Promise<void> {
  await fs.rm(shotDir(projectId, shotId), { recursive: true, force: true })
}

export async function deleteShot(projectId: string, shotId: string): Promise<void> {
  await fs.rm(shotDir(projectId, shotId), { recursive: true, force: true })
  const project = await readProject(projectId)
  project.shot_order = project.shot_order.filter((id) => id !== shotId)
  project.updated_at = new Date().toISOString()
  await writeProject(project)
}

export async function updateShot(
  projectId: string,
  shotId: string,
  updates: Partial<Shot>
): Promise<Shot> {
  const filePath = shotJsonPath(projectId, shotId)
  return withWriteLock(filePath, async () => {
    const shot = await readShot(projectId, shotId)
    const updated: Shot = {
      ...shot,
      ...updates,
      id: shot.id,
      project_id: shot.project_id,
      created_at: shot.created_at,
      reference_ids: updates.reference_ids ?? shot.reference_ids ?? [],
      generation_context: normalizeGenerationContext(updates.generation_context ?? shot.generation_context),
      updated_at: new Date().toISOString(),
    }
    await atomicWriteJson(filePath, normalizeShot(updated))
    return updated
  })
}

function buildVersionFilename(project: Project, shot: Shot, version: number, extension: string) {
  const ext = extension.replace(/^\./, '')
  const shotCode = shot.shot_code || '0000'
  return `${projectCode(project)}__${shotCode}__v${String(version).padStart(3, '0')}.${ext}`
}

function buildPosterFilename(project: Project, shot: Shot, version: number, extension: string) {
  const ext = extension.replace(/^\./, '')
  const shotCode = shot.shot_code || '0000'
  return `${projectCode(project)}__${shotCode}__v${String(version).padStart(3, '0')}__poster.${ext}`
}

function detectImageFileType(buffer: Buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { extension: 'png', mime: 'image/png' }
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: 'jpg', mime: 'image/jpeg' }
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { extension: 'webp', mime: 'image/webp' }
  }
  return { extension: 'png', mime: 'image/png' }
}

export async function saveMediaVersion(
  projectId: string,
  shotId: string,
  mediaBuffer: Buffer,
  meta: {
    extension: string
    model: Shot['versions'][0]['model']
    media_type?: Shot['versions'][0]['media_type']
    mime?: string
    posterBuffer?: Buffer
    posterExtension?: string
    duration_ms?: number
    provider?: Shot['versions'][0]['provider']
    provider_job_id?: string
    status?: Shot['versions'][0]['status']
    seed?: number | null
    source?: Shot['versions'][0]['source']
    steps?: number
    width?: number
    height?: number
  }
): Promise<number> {
  const shotJson = shotJsonPath(projectId, shotId)
  return withWriteLock(shotJson, async () => {
    const project = await readProject(projectId)
    const shot = await readShot(projectId, shotId)
    const nextVersion = shot.versions.length > 0 ? Math.max(...shot.versions.map((v) => v.version)) + 1 : 1
    const filename = buildVersionFilename(project, shot, nextVersion, meta.extension)
    const filePath = path.join(shotDir(projectId, shotId), filename)

    await fs.writeFile(filePath, mediaBuffer)

    let posterFilename: string | undefined
    if (meta.posterBuffer && meta.posterExtension) {
      posterFilename = buildPosterFilename(project, shot, nextVersion, meta.posterExtension)
      await fs.writeFile(path.join(shotDir(projectId, shotId), posterFilename), meta.posterBuffer)
    }

    const versionEntry: Shot['versions'][0] = {
      version: nextVersion,
      filename,
      generated_at: new Date().toISOString(),
      model: meta.model,
      media_type: meta.media_type ?? 'image',
      mime: meta.mime,
      poster_filename: posterFilename,
      duration_ms: meta.duration_ms,
      provider: meta.provider,
      provider_job_id: meta.provider_job_id,
      status: meta.status ?? 'completed',
      seed: meta.seed ?? null,
      source: meta.source ?? 'generated',
      width: meta.width,
      height: meta.height,
      steps: meta.steps,
    }

    shot.versions.push(versionEntry)
    shot.current_version = nextVersion
    shot.updated_at = new Date().toISOString()
    await atomicWriteJson(shotJson, normalizeShot(shot))

    return nextVersion
  })
}

export async function saveImageVersion(
  projectId: string,
  shotId: string,
  imageBuffer: Buffer,
  meta: {
    model: Shot['versions'][0]['model']
    seed?: number | null
    source?: Shot['versions'][0]['source']
    steps?: number
    width?: number
    height?: number
  }
): Promise<number> {
  const imageType = detectImageFileType(imageBuffer)
  return saveMediaVersion(projectId, shotId, imageBuffer, {
    // 中文说明：外部生图服务有时返回 JPEG，但文件名如果固定写 png，会影响后续下载和视频工具识别。
    extension: imageType.extension,
    model: meta.model,
    media_type: 'image',
    mime: imageType.mime,
    seed: meta.seed,
    source: meta.source,
    steps: meta.steps,
    width: meta.width,
    height: meta.height,
  })
}

export async function deleteShotVersion(
  projectId: string,
  shotId: string,
  version: number
): Promise<Shot> {
  const shotJson = shotJsonPath(projectId, shotId)
  return withWriteLock(shotJson, async () => {
    const shot = await readShot(projectId, shotId)
    const target = shot.versions.find((item) => item.version === version)
    if (!target) throw new Error('VERSION_NOT_FOUND')

    const baseDir = path.resolve(shotDir(projectId, shotId))
    const removeManagedFile = async (filename: string | undefined) => {
      if (!filename) return
      const filePath = path.resolve(path.join(baseDir, filename))
      const relative = path.relative(baseDir, filePath)
      // 中文说明：版本记录里的文件名也要做目录限制，防止异常数据删除镜头目录之外的文件。
      if (relative.startsWith('..') || path.isAbsolute(relative)) return
      await fs.rm(filePath, { force: true })
    }

    await removeManagedFile(target.filename)
    await removeManagedFile(target.poster_filename)

    const remaining = shot.versions.filter((item) => item.version !== version)
    const latestVersion = remaining.length > 0
      ? Math.max(...remaining.map((item) => item.version))
      : 0

    shot.versions = remaining
    if (shot.current_version === version) {
      shot.current_version = latestVersion
    }
    if (shot.approved_version === version) {
      shot.approved_version = 0
      if (shot.review_status === 'approved') shot.review_status = latestVersion > 0 ? 'review' : 'todo'
      if (shot.task_status === 'done') shot.task_status = latestVersion > 0 ? 'submitted' : 'todo'
    }
    if (shot.current_version > 0 && !remaining.some((item) => item.version === shot.current_version)) {
      shot.current_version = latestVersion
    }
    shot.updated_at = new Date().toISOString()
    await atomicWriteJson(shotJson, normalizeShot(shot))
    return normalizeShot(shot)
  })
}

export function getMediaPath(projectId: string, shotId: string, filename: string): string {
  return path.join(PROJECTS_DIR, projectId, shotId, filename)
}

export function getImagePath(projectId: string, shotId: string, filename: string): string {
  return getMediaPath(projectId, shotId, filename)
}

export async function resolveShotVersionFilePath(projectId: string, shotId: string, version: number): Promise<string> {
  const shot = await readShot(projectId, shotId)
  const target = shot.versions.find((item) => item.version === version)
  if (!target) throw new Error(`未找到版本 v${version}`)

  const baseDir = path.resolve(shotDir(projectId, shotId))
  const filePath = path.resolve(getMediaPath(projectId, shotId, target.filename))
  const relative = path.relative(baseDir, filePath)
  // 中文说明：只允许打开当前镜头目录里的版本文件，避免前端借接口打开任意系统路径。
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('文件路径不在项目镜头目录内')
  }
  await fs.access(filePath)
  return filePath
}

// ============================================================
// 全局资产池
// ============================================================

export function globalEntitiesPath(): string {
  return path.join(GLOBAL_DATA_DIR, 'entities.json')
}

export function globalRefsDir(): string {
  return GLOBAL_REFS_DIR
}

export function globalRefsJson(): string {
  return path.join(GLOBAL_REFS_DIR, 'index.json')
}

export async function readGlobalEntities(): Promise<GlobalEntities> {
  try {
    const raw = await fs.readFile(globalEntitiesPath(), 'utf-8')
    return JSON.parse(raw) as GlobalEntities
  } catch {
    return { characters: [], scenes: [], props: [] }
  }
}

export async function writeGlobalEntities(data: GlobalEntities): Promise<void> {
  const filePath = globalEntitiesPath()
  await withWriteLock(filePath, () => atomicWriteJson(filePath, data))
}

export async function updateGlobalEntities<T>(action: (entities: GlobalEntities) => Promise<T> | T): Promise<T> {
  const filePath = globalEntitiesPath()
  return withWriteLock(filePath, async () => {
    const entities = await readGlobalEntities()
    const result = await action(entities)
    await atomicWriteJson(filePath, entities)
    return result
  })
}

export async function readGlobalRefs(): Promise<RefAsset[]> {
  try {
    const raw = await fs.readFile(globalRefsJson(), 'utf-8')
    return JSON.parse(raw) as RefAsset[]
  } catch {
    return []
  }
}

export async function writeGlobalRefs(refs: RefAsset[]): Promise<void> {
  const filePath = globalRefsJson()
  await withWriteLock(filePath, () => atomicWriteJson(filePath, refs))
}

export async function updateGlobalRefs<T>(action: (refs: RefAsset[]) => Promise<T> | T): Promise<T> {
  const filePath = globalRefsJson()
  return withWriteLock(filePath, async () => {
    const refs = await readGlobalRefs()
    const result = await action(refs)
    await atomicWriteJson(filePath, refs)
    return result
  })
}

export async function withProjectWriteLock<T>(projectId: string, action: () => Promise<T>) {
  return withWriteLock(projectJsonPath(projectId), action)
}

export async function withGlobalEntitiesWriteLock<T>(action: () => Promise<T>) {
  return withWriteLock(globalEntitiesPath(), action)
}

export async function withGlobalRefsWriteLock<T>(action: () => Promise<T>) {
  return withWriteLock(globalRefsJson(), action)
}
