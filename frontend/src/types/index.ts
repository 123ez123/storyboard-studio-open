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
  shots?: Shot[]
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
}
