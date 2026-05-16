import fs from 'fs/promises'
import path from 'path'
import { config } from '../config.js'
import type { Project, Shot, ProjectSummary, ProjectSettings, ShotGenerationContext, Character, Scene, Prop, CharacterBinding, ShotTableDraft, RefAsset, GlobalEntities } from '../types/index.js'

const PROJECTS_DIR = config.projectsDir
const ASSETS_DIR = config.assetsDir.replace(/\//g, path.sep)
const GLOBAL_DATA_DIR = path.join(ASSETS_DIR, '_global')
const GLOBAL_REFS_DIR = path.join(GLOBAL_DATA_DIR, 'references')

async function ensureDir(dirPath: string) {
  await fs.mkdir(dirPath, { recursive: true })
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

function createDefaultGenerationContext(): ShotGenerationContext {
  return {
    image: { materials: [] },
    video: { materials: [] },
  }
}

function normalizeGenerationContext(value: Shot['generation_context'] | undefined): ShotGenerationContext {
  return {
    image: {
      materials: value?.image?.materials ?? [],
    },
    video: {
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
    title: p.title ?? '',
    description: p.description ?? '',
    script: p.script ?? '',
    shot_order: p.shot_order ?? [],
    settings: p.settings ?? { ...defaultSettings },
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
    description: s.description ?? '',
    shot_type: s.shot_type ?? 'wide',
    prompt: s.prompt ?? '',
    current_version: s.current_version ?? 0,
    approved_version: s.approved_version ?? 0,
    review_status: s.review_status ?? 'todo',
    versions: s.versions ?? [],
    notes: s.notes ?? '',
    dialogue: s.dialogue ?? '',
    reference_ids: s.reference_ids ?? [],
    generation_context: normalizeGenerationContext(s.generation_context),
    scene_id: s.scene_id,
    character_bindings: s.character_bindings ?? [],
    prop_ids: s.prop_ids ?? [],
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
          if (shot.current_version > 0) {
            thumbnail = `/images/${proj.id}/${firstShotId}/v${shot.current_version}.png`
          }
        } catch {
          // ignore missing shot
        }
      }
      summaries.push({
        id: proj.id,
        title: proj.title,
        description: proj.description,
        shot_count: proj.shot_order.length,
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
  await ensureDir(projectDir(project.id))
  await fs.writeFile(projectJsonPath(project.id), JSON.stringify(project, null, 2), 'utf-8')
}

export async function createProject(title: string, description = ''): Promise<Project> {
  const id = generateProjectId(title)
  const now = new Date().toISOString()
  const project: Project = {
    id,
    title,
    description,
    script: '',
    shot_order: [],
    settings: { ...defaultSettings },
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
  await ensureDir(shotDir(projectId, shot.id))
  const normalized: Shot = normalizeShot(shot)
  await fs.writeFile(shotJsonPath(projectId, shot.id), JSON.stringify(normalized, null, 2), 'utf-8')
}

export async function readAllShots(projectId: string): Promise<Shot[]> {
  const project = await readProject(projectId)
  const shots: Shot[] = []
  for (const shotId of project.shot_order) {
    try {
      shots.push(await readShot(projectId, shotId))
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
  const shot = await writeNewShot(projectId, overrides)

  const project = await readProject(projectId)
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
    description: overrides.description ?? '',
    shot_type: overrides.shot_type ?? 'wide',
    prompt: overrides.prompt ?? '',
    current_version: 0,
    approved_version: 0,
    review_status: 'todo',
    versions: [],
    notes: '',
    reference_ids: overrides.reference_ids ?? [],
    dialogue: overrides.dialogue ?? '',
    generation_context: normalizeGenerationContext(overrides.generation_context ?? createDefaultGenerationContext()),
    scene_id: overrides.scene_id,
    character_bindings: overrides.character_bindings ?? [],
    prop_ids: overrides.prop_ids ?? [],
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
  await writeShot(projectId, updated)
  return updated
}

function buildVersionFilename(version: number, extension: string) {
  return `v${version}.${extension.replace(/^\./, '')}`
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
  const shot = await readShot(projectId, shotId)
  const nextVersion = shot.versions.length > 0 ? Math.max(...shot.versions.map((v) => v.version)) + 1 : 1
  const filename = buildVersionFilename(nextVersion, meta.extension)
  const filePath = path.join(shotDir(projectId, shotId), filename)

  await fs.writeFile(filePath, mediaBuffer)

  let posterFilename: string | undefined
  if (meta.posterBuffer && meta.posterExtension) {
    posterFilename = `v${nextVersion}-poster.${meta.posterExtension.replace(/^\./, '')}`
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
  await writeShot(projectId, shot)

  return nextVersion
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
  return saveMediaVersion(projectId, shotId, imageBuffer, {
    extension: 'png',
    model: meta.model,
    media_type: 'image',
    mime: 'image/png',
    seed: meta.seed,
    source: meta.source,
    steps: meta.steps,
    width: meta.width,
    height: meta.height,
  })
}

export function getMediaPath(projectId: string, shotId: string, filename: string): string {
  return path.join(PROJECTS_DIR, projectId, shotId, filename)
}

export function getImagePath(projectId: string, shotId: string, filename: string): string {
  return getMediaPath(projectId, shotId, filename)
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
  await fs.mkdir(path.dirname(globalEntitiesPath()), { recursive: true })
  await fs.writeFile(globalEntitiesPath(), JSON.stringify(data, null, 2), 'utf-8')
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
  await fs.mkdir(globalRefsDir(), { recursive: true })
  await fs.writeFile(globalRefsJson(), JSON.stringify(refs, null, 2), 'utf-8')
}
