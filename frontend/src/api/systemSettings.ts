import client from './client'
import type { Character, Prop, Scene, ShotTableRow } from '@/types'

export interface PromptSettings {
  parse_script_system: string
  analyze_script_system: string
  user_prompt_template: string
}

export interface RuntimeSettings {
  task_queue_concurrency: number
  task_queue_paused: boolean
  video_enabled: boolean
  video_placeholder: boolean
}

export interface SystemSettings {
  prompts: PromptSettings
  runtime: RuntimeSettings
  updated_at: string
  updated_by?: string
}

export interface TaskWorkerStatus {
  started: boolean
  paused: boolean
  concurrency: number
  running_count: number
}

export interface LauncherStatus {
  online: boolean
  status?: {
    launcher?: string
    running?: boolean
    backend_pid?: number | null
    frontend_pid?: number | null
    updated_at?: string
    last_restart_at?: string
    last_request_id?: string
  } | null
}

export interface RestartRequest {
  request_id: string
  action: 'restart-backend'
  target: 'backend'
  status: 'pending' | 'running' | 'done' | 'failed'
  requested_at: string
  requested_by?: string
  message?: string
}

export interface SystemSettingsPayload {
  settings: SystemSettings
  worker: TaskWorkerStatus
  launcher: LauncherStatus
  restart_request?: RestartRequest | null
}

export const systemSettingsApi = {
  get: () =>
    client
      .get<SystemSettingsPayload>('/admin/settings')
      .then((res) => res.data),

  update: (data: Partial<Pick<SystemSettings, 'prompts' | 'runtime'>>) =>
    client
      .patch<SystemSettingsPayload>('/admin/settings', data)
      .then((res) => res.data),

  resetPrompts: () =>
    client
      .post<SystemSettingsPayload>('/admin/settings/prompts/reset')
      .then((res) => res.data),

  testPrompt: (script: string, stylePreset = 'black_white_storyboard') =>
    client
      .post<{
        characters: Character[]
        scenes: Scene[]
        props: Prop[]
        rows: ShotTableRow[]
        count: number
      }>('/admin/settings/prompts/test', {
        script,
        style_preset: stylePreset,
      })
      .then((res) => res.data),

  restart: () =>
    client
      .post<{ request: RestartRequest; launcher: LauncherStatus; message: string }>('/admin/settings/restart')
      .then((res) => res.data),
}
