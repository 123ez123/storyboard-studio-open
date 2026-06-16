export interface TaskRecord {
  id: string
  type: 'image.generate' | 'image.inpaint' | 'video.generate' | 'art.image.generate' | 'nine-grid.generate' | 'seedance.extract' | 'seedance.preview.generate' | 'seedance.video.generate'
  projectId: string
  shotId?: string
  payload: unknown
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  attempts: number
  maxAttempts: number
  progress: number
  error?: string
  result?: unknown
  createdAt: number
  startedAt?: number
  finishedAt?: number
  cancelRequested: boolean
}

export type UserRole = 'admin' | 'director' | 'artist' | 'asset_artist' | 'producer' | 'boss'
export type SystemLogLevel = 'info' | 'warn' | 'error'
export type SystemLogCategory = 'auth' | 'user' | 'shot' | 'task' | 'generation' | 'review' | 'permission' | 'backup' | 'asset' | 'system'
export type SystemLogResult = 'success' | 'failed' | 'blocked' | 'running'

export interface SystemLogRecord {
  id: string
  created_at: string
  level: SystemLogLevel
  category: SystemLogCategory
  action: string
  result: SystemLogResult
  message: string
  cn_message: string
  raw_error?: string
  user_id?: string
  user_name?: string
  user_role?: UserRole
  project_id?: string
  shot_id?: string
  task_id?: string
  method?: string
  url?: string
  status_code?: number
  detail?: Record<string, unknown>
}

export type BackupReason =
  | 'manual'
  | 'before_restore'
  | 'project_update'
  | 'project_delete'
  | 'shot_create'
  | 'shot_delete'
  | 'shot_version_delete'
  | 'shot_reorder'
  | 'shot_table_commit'
  | 'shot_assignment'
  | 'shot_review'
  | 'user_management'

export interface BackupMeta {
  id: string
  created_at: string
  reason: BackupReason
  project_id?: string
  project_title?: string
  user_id?: string
  user_name?: string
  user_role?: UserRole
  note: string
  includes_project: boolean
  includes_auth: boolean
  restorable: boolean
}

export interface AuthUser {
  id: string
  name: string
  username: string
  role: UserRole
  active: boolean
  created_at: string
  updated_at: string
}

export type AssetCatalogType = 'character' | 'scene' | 'prop' | 'costume' | 'effect' | 'reference' | 'video' | 'audio'
export type AssetVariantType = 'costume' | 'state' | 'time' | 'damage' | 'transformation' | 'weather' | 'style' | 'default'
export type AssetFileType = 'image' | 'video' | 'audio' | 'model' | 'texture' | 'reference' | 'other'
export type AssetFileStatus = 'draft' | 'approved' | 'deprecated'
export type AssetBindingStatus = 'unbound' | 'auto' | 'confirmed' | 'needs_review'

export interface AssetCatalogAlias {
  id: string
  entity_id: string
  alias: string
  source: 'manual' | 'script' | 'ai_suggested'
  confidence: number
  created_by?: string
  created_at: string
}

export interface AssetCatalogVariant {
  id: string
  entity_id: string
  name: string
  variant_type: AssetVariantType
  tags: string[]
  description: string
  is_default: boolean
  created_by?: string
  created_at: string
  updated_at: string
}

export interface AssetCatalogFile {
  id: string
  entity_id: string
  variant_id?: string
  file_type: AssetFileType
  file_path: string
  public_url?: string
  thumbnail_url?: string
  original_name: string
  display_name: string
  version: number
  status: AssetFileStatus
  uploaded_by?: string
  uploaded_at: string
  note: string
}

export interface AssetCatalogEntity {
  id: string
  type: AssetCatalogType
  display_name: string
  description: string
  default_variant_id?: string
  created_by?: string
  created_at: string
  updated_at: string
  archived: boolean
  aliases: AssetCatalogAlias[]
  variants: AssetCatalogVariant[]
  files: AssetCatalogFile[]
}

export type ArtDesignType = 'character' | 'scene' | 'prop'
export type ArtDesignDecision = 'pending' | 'reuse' | 'new_asset' | 'new_variant' | 'removed'
export type ArtDesignStatus = 'pending_review' | 'ready_to_generate' | 'generating' | 'generated' | 'selected' | 'review' | 'changes_requested' | 'submitted' | 'removed'

export interface ArtDesignVersion {
  version: number
  filename: string
  public_url: string
  generated_at: string
  model: string
  prompt: string
  width?: number
  height?: number
}

export type ArtDesignReferenceMode = 'style' | 'composition' | 'general'

export interface ArtDesignReferenceImage {
  id: string
  mode: ArtDesignReferenceMode
  filename: string
  original_name?: string
  public_url: string
  note?: string
  uploaded_at: string
}

export interface ArtDesignItem {
  id: string
  source?: 'script' | 'manual'
  type: ArtDesignType
  name: string
  description: string
  variant_name: string
  prompt: string
  decision: ArtDesignDecision
  status: ArtDesignStatus
  existing_entity_id?: string
  existing_variant_id?: string
  selected_version?: number
  submitted_entity_id?: string
  submitted_file_id?: string
  review_submitted_at?: string
  reviewer_id?: string
  reviewer_name?: string
  review_note?: string
  reviewed_at?: string
  reference_images: ArtDesignReferenceImage[]
  versions: ArtDesignVersion[]
  created_at: string
  updated_at: string
}

export interface ArtDesignBoard {
  project_id: string
  source_script: string
  items: ArtDesignItem[]
  updated_at: string
}

export type NineGridStatus = 'draft' | 'generating' | 'generated' | 'failed'

export interface NineGridCell {
  index: number
  description: string
  prompt: string
}

export interface NineGridVersion {
  version: number
  filename: string
  public_url: string
  generated_at: string
  model: string
  prompt: string
  width?: number
  height?: number
}

export interface NineGridGroup {
  id: string
  index: number
  title: string
  story_function: string
  emotion_arc: string
  scene_names: string[]
  character_names: string[]
  prop_names: string[]
  cells: NineGridCell[]
  grid_prompt: string
  asset_catalog_file_ids?: string[]
  asset_binding_status?: AssetBindingStatus
  asset_binding_note?: string
  status: NineGridStatus
  task_id?: string
  error?: string
  versions: NineGridVersion[]
  created_at: string
  updated_at: string
}

export interface NineGridBoard {
  project_id: string
  source_script: string
  groups: NineGridGroup[]
  updated_at: string
}

export type SeedanceCardStatus =
  | 'draft'
  | 'extracting'
  | 'preview_generating'
  | 'preview_ready'
  | 'video_generating'
  | 'video_ready'
  | 'failed'

export interface SeedancePreviewVersion {
  version: number
  filename: string
  public_url: string
  generated_at: string
  prompt: string
  width?: number
  height?: number
}

export interface SeedanceVideoVersion {
  version: number
  filename: string
  public_url: string
  poster_url?: string
  generated_at: string
  prompt: string
  provider_job_id?: string
  duration_ms?: number
  width?: number
  height?: number
  usage_tokens?: number
  estimated_cost_cny?: number
  cost_note?: string
  provider_model?: string
  provider_resolution?: string
}

export type SeedanceContinuityReferenceMode = 'lighting' | 'composition' | 'first_frame' | 'custom'

export interface SeedanceReferenceFrame {
  id: string
  filename: string
  public_url: string
  captured_at: string
  source_video_version?: number
  source_time_seconds?: number
  width?: number
  height?: number
}

export interface SeedanceContinuityReference {
  id: string
  source_card_id: string
  frame_id: string
  mode: SeedanceContinuityReferenceMode
  note: string
  added_at: string
}

export interface SeedanceAssetBinding {
  file_id: string
  entity_id: string
  name: string
  type: AssetType | 'reference' | 'audio'
  public_url?: string
}

export interface SeedanceLocalReference {
  id: string
  name: string
  filename: string
  original_name?: string
  public_url: string
  uploaded_at: string
  width?: number
  height?: number
}

export interface SeedanceCard {
  id: string
  index: number
  title: string
  description: string
  prompt: string
  duration: number
  aspect_ratio: '16:9'
  resolution: '480p' | '720p' | '1080p' | '4k'
  character_names: string[]
  scene_names: string[]
  prop_names: string[]
  asset_catalog_file_ids: string[]
  asset_catalog_excluded_file_ids: string[]
  asset_bindings: SeedanceAssetBinding[]
  status: SeedanceCardStatus
  task_id?: string
  error?: string
  quality_warnings?: string[]
  preview_versions: SeedancePreviewVersion[]
  video_versions: SeedanceVideoVersion[]
  selected_preview_version?: number
  selected_video_version?: number
  reference_frames: SeedanceReferenceFrame[]
  continuity_references: SeedanceContinuityReference[]
  local_references: SeedanceLocalReference[]
  created_at: string
  updated_at: string
}

export interface SeedanceBoard {
  project_id: string
  source_script: string
  workflow_result?: unknown
  cards: SeedanceCard[]
  updated_at: string
}

export interface ShotEditLock {
  project_id: string
  shot_id: string
  user_id: string
  user_name: string
  user_role: UserRole
  locked_at: string
  heartbeat_at: string
  expires_at: string
}

export interface TaskEventPayload {
  task_id: string
  project_id: string
  shot_id?: string
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  type: 'image.generate' | 'image.inpaint' | 'video.generate' | 'art.image.generate' | 'nine-grid.generate' | 'seedance.extract' | 'seedance.preview.generate' | 'seedance.video.generate'
  progress: number
  attempts: number
  max_attempts: number
  error?: string
  result?: unknown
  cancel_requested: boolean
}

export type AssetType = 'character' | 'scene' | 'prop'

export interface RefAsset {
  id: string
  filename: string
  name: string
  type: AssetType
  uploaded_at: string
  entity_id?: string
  variant_code?: string
  source_path?: string
}

export interface CharacterVariant {
  id: string
  code: string
  name: string
  description?: string
  asset_ids: string[]
}

export interface Character {
  id: string
  name: string
  description: string
  variants: CharacterVariant[]
  default_variant_id?: string
}

export interface Scene {
  id: string
  name: string
  description: string
  asset_ids: string[]
}

export interface Prop {
  id: string
  name: string
  description?: string
  asset_ids: string[]
}

export interface CharacterBinding {
  character_id: string
  variant_id?: string
  asset_entity_id?: string
  asset_variant_id?: string
}

export interface ShotTableRow {
  id: string
  index: number
  description: string
  dialogue: string
  shot_type: ShotType
  scene_id?: string
  scene_asset_entity_id?: string
  scene_asset_variant_id?: string
  character_bindings: CharacterBinding[]
  prop_ids: string[]
  prop_asset_bindings?: Record<string, {
    asset_entity_id?: string
    asset_variant_id?: string
  }>
  prompt: string
  video_prompt?: string
  reference_asset_ids: string[]
  asset_catalog_file_ids?: string[]
  asset_binding_status?: AssetBindingStatus
  asset_binding_note?: string
  level: string
  confirmed: boolean
}

export interface ShotTableDraft {
  status: 'draft' | 'ready'
  rows: ShotTableRow[]
  updated_at: string
}

export interface ShotVersion {
  version: number
  filename: string
  generated_at: string
  model:
    | 'sd_webui'
    | 'comfyui'
    | 'placeholder'
    | 'uploaded'
    | 'sketch'
    | 'plato_ai'
    | 'rh-image-x'
    | 'rh-image-x-official'
    | 'rh-image-v2'
    | 'rh-image-v2-official'
    | 'rh-image-pro'
    | 'rh-image-pro-official'
    | 'rh-image-g-2'
    | 'rh-image-g-1.5-official'
    | 'blender'
    | 'seedance'
    | 'kling'
    | 'vidu'
    | 'hailuo'
    | 'ltx_studio'
    | 'runninghub_seedance'
    | 'runninghub_seedance_fast'
    | 'runninghub_ltx_23'
    | 'runninghub_seedance_15_fast'
    | 'runninghub_seedance_20'
    | 'runninghub_veo_31_fast'
    | 'runninghub_video_x'
  media_type?: 'image' | 'video'
  mime?: string
  poster_filename?: string
  duration_ms?: number
  provider?: 'seedance' | 'kling' | 'vidu' | 'hailuo' | 'ltx_studio' | 'runninghub_seedance' | 'runninghub_seedance_fast' | 'runninghub_ltx_23' | 'runninghub_seedance_15_fast' | 'runninghub_seedance_20' | 'runninghub_veo_31_fast' | 'runninghub_video_x'
  provider_job_id?: string
  status?: 'completed' | 'processing' | 'failed'
  seed?: number | null
  source?: 'generated' | 'uploaded' | 'sketch'
  width?: number
  height?: number
  steps?: number
}

export type ShotType =
  | 'wide'
  | 'medium'
  | 'close'
  | 'extreme-close'
  | 'over-shoulder'
  | 'pov'
  | 'aerial'
  | 'tracking'
  | 'establishing'
  | 'dutch-angle'

export type MaterialSource =
  | { kind: 'asset'; asset_id: string }
  | { kind: 'asset-catalog-file'; file_id: string }
  | { kind: 'shot-version'; version: number }
  | { kind: 'nine-grid-version'; group_id: string; version: number; public_url?: string; title?: string }

export type ReferenceMode = 'full' | 'light' | 'none'

export interface ShotGenerationContext {
  image: {
    materials: MaterialSource[]
  }
  video: {
    prompt?: string
    start?: MaterialSource
    end?: MaterialSource
    materials: MaterialSource[]
  }
}

export interface Shot {
  id: string
  project_id: string
  shot_code?: string
  description: string
  shot_type: ShotType
  prompt: string
  current_version: number
  approved_version: number
  review_status?: 'todo' | 'review' | 'changes_requested' | 'approved'
  assignee_id?: string
  assignee_name?: string
  task_status?: 'todo' | 'doing' | 'submitted' | 'done'
  versions: ShotVersion[]
  notes: string
  dialogue: string
  reference_ids?: string[]
  generation_context?: ShotGenerationContext
  scene_id?: string
  scene_asset_entity_id?: string
  scene_asset_variant_id?: string
  character_bindings?: CharacterBinding[]
  prop_ids?: string[]
  prop_asset_bindings?: Record<string, {
    asset_entity_id?: string
    asset_variant_id?: string
  }>
  asset_catalog_file_ids?: string[]
  asset_binding_status?: AssetBindingStatus
  asset_binding_note?: string
  created_at: string
  updated_at: string
}

export interface ProjectSettings {
  aspect_ratio: '16:9' | '1:1' | '4:3' | '9:16'
  style_preset: string
  default_image_model: string
  image_width: number
  image_height: number
  project_code?: string
}

export type ProjectKind = 'production' | 'test'
export type ProjectLifecycle = 'active' | 'archived'

export interface Project {
  id: string
  kind: ProjectKind
  lifecycle: ProjectLifecycle
  title: string
  description: string
  script: string
  shot_order: string[]
  settings: ProjectSettings
  shots?: Shot[]
  characters?: Character[]
  scenes?: Scene[]
  props?: Prop[]
  shot_table_draft?: ShotTableDraft
  created_at: string
  updated_at: string
}

export interface ProjectSummary {
  id: string
  kind: ProjectKind
  lifecycle: ProjectLifecycle
  title: string
  description: string
  shot_count: number
  seedance_card_count?: number
  thumbnail?: string
  updated_at: string
  created_at: string
}

export const SHOT_TYPE_LABELS: Record<ShotType, string> = {
  wide: '远景',
  medium: '中景',
  close: '近景',
  'extreme-close': '特写',
  'over-shoulder': '过肩',
  pov: '主观视角',
  aerial: '航拍',
  tracking: '跟拍',
  establishing: '建立镜',
  'dutch-angle': '斜角',
}

export const MODEL_LABELS: Record<string, string> = {
  placeholder: '占位图',
  uploaded: '手动上传',
  sketch: '手绘草图',
  plato_ai: '柏拉图AI',
  sd_webui: 'SD WebUI',
  comfyui: 'ComfyUI',
  ltx_studio: 'LTX Studio',
  seedance: 'Seedance 2.0',
  kling: '可灵',
  vidu: 'Vidu',
  hailuo: '海螺',
  blender: 'Blender',
  runninghub_ltx_23: 'RH LTX 2.3',
  runninghub_seedance_15_fast: 'RH Seedance 1.5 Fast',
  runninghub_seedance_20: 'RH Seedance 2.0',
  runninghub_veo_31_fast: 'RH Veo 3.1 Fast',
  runninghub_video_x: 'RH 全能视频 X',
}
