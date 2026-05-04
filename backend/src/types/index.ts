export type AssetType = 'character' | 'scene' | 'prop'

export interface RefAsset {
  id: string
  filename: string
  name: string
  type: AssetType
  uploaded_at: string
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
    | 'seedance'
    | 'kling'
    | 'vidu'
    | 'hailuo'
    | 'ltx_studio'
  media_type?: 'image' | 'video'
  mime?: string
  poster_filename?: string
  duration_ms?: number
  provider?: 'seedance' | 'kling' | 'vidu' | 'hailuo' | 'ltx_studio'
  provider_job_id?: string
  status?: 'completed' | 'processing' | 'failed'
  seed?: number | null
  source?: 'generated' | 'uploaded' | 'sketch'
  width?: number
  height?: number
  steps?: number
}

export type MaterialSource =
  | { kind: 'asset'; asset_id: string }
  | { kind: 'shot-version'; version: number }

export interface ShotGenerationContext {
  image: {
    materials: MaterialSource[]
  }
  video: {
    start?: MaterialSource
    end?: MaterialSource
    materials: MaterialSource[]
  }
}

export interface Shot {
  id: string
  project_id: string
  description: string
  shot_type: ShotType
  prompt: string
  current_version: number
  approved_version: number
  versions: ShotVersion[]
  notes: string
  reference_ids?: string[]
  generation_context?: ShotGenerationContext
  created_at: string
  updated_at: string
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

export interface ProjectSettings {
  aspect_ratio: '16:9' | '1:1' | '4:3' | '9:16'
  style_preset: string
  default_image_model: string
  image_width: number
  image_height: number
}

export interface Project {
  id: string
  title: string
  description: string
  script: string
  shot_order: string[]
  settings: ProjectSettings
  created_at: string
  updated_at: string
}

export interface ProjectSummary {
  id: string
  title: string
  description: string
  shot_count: number
  updated_at: string
  created_at: string
}

export interface CreateProjectBody {
  title: string
  description?: string
}

export interface UpdateProjectBody {
  title?: string
  description?: string
  script?: string
  settings?: Partial<ProjectSettings>
}

export interface CreateShotBody {
  after_shot_id?: string | null
  description?: string
  shot_type?: ShotType
  prompt?: string
}

export interface UpdateShotBody {
  description?: string
  shot_type?: ShotType
  prompt?: string
  notes?: string
  current_version?: number
  approved_version?: number
  reference_ids?: string[]
  generation_context?: ShotGenerationContext
}

export interface ReorderBody {
  shot_order: string[]
}

export interface ParseScriptBody {
  project_id: string
  script: string
  style_preset?: string
}

export interface GenerateImageBody {
  prompt?: string
  seed?: number
  steps?: number
  cfg_scale?: number
  model?: string
  width?: number
  height?: number
  size?: string
  imageSize?: string
  aspectRatio?: '16:9' | '1:1' | '9:16' | '4:3' | '3:4'
  reference_ids?: string[]
  reference_images?: string[]
  materials?: MaterialSource[]
}

export interface ApiError {
  error: string
  message: string
}
