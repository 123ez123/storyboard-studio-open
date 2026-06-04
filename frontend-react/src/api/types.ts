export interface ProjectSummary {
  id: string
  title: string
  description: string
  shot_count: number
  thumbnail?: string
  updated_at: string
  created_at: string
}

export interface TaskRecord {
  id: string
  type: 'image.generate' | 'image.inpaint' | 'video.generate'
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

export type MaterialSource =
  | { kind: 'asset'; asset_id: string }
  | { kind: 'shot-version'; version: number }

export type ReferenceMode = 'full' | 'light' | 'none'

export interface ShotVersion {
  version: number
  filename: string
  generated_at: string
  model: string
  media_type?: 'image' | 'video'
}

export interface Shot {
  id: string
  project_id: string
  description: string
  shot_type: string
  prompt: string
  dialogue: string
  notes: string
  current_version: number
  approved_version: number
  versions: ShotVersion[]
  created_at: string
  updated_at: string
}

export interface User {
  id: string
  name: string
  role: 'director' | 'artist' | 'admin'
}

export type ReviewStatus = 'todo' | 'in_progress' | 'review' | 'changes_requested' | 'approved' | 'locked'

export interface ShotCollabState {
  project_id: string
  shot_id: string
  status: ReviewStatus
  assignee_id?: string
  reviewer_id?: string
  updated_by?: string
  updated_at: string
}

export interface Comment {
  id: string
  project_id: string
  shot_id: string
  user_id: string
  user_name: string
  user_role: User['role']
  body: string
  node_id?: string
  x?: number
  y?: number
  resolved: boolean
  created_at: string
  updated_at: string
}
