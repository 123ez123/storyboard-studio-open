export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled'

export type TaskType =
  | 'image.generate'
  | 'image.inpaint'
  | 'video.generate'
  | 'art.image.generate'
  | 'nine-grid.generate'
  | 'seedance.extract'
  | 'seedance.preview.generate'
  | 'seedance.video.generate'

export interface TaskRecord {
  id: string
  type: TaskType
  projectId: string
  shotId?: string
  payload: unknown
  status: TaskStatus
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

export interface TaskStoreState {
  tasks: TaskRecord[]
}

export interface EnqueueTaskInput {
  type: TaskType
  projectId: string
  shotId?: string
  payload: unknown
  maxAttempts?: number
}

export interface RetryTaskOptions {
  resetProgress?: boolean
}
