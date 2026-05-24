import client from './client'
import type { MaterialSource, ReferenceMode, Shot, ShotType } from '@/types'

export type VideoGenerateModel =
  | 'runninghub_ltx_23'
  | 'runninghub_seedance_15_fast'
  | 'runninghub_seedance_20'
  | 'runninghub_veo_31_fast'
  | 'runninghub_video_x'
export type VideoGenerateMode = 'single-frame' | 'first-last-frame'
export type VideoAspectRatio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '21:9' | '2:3' | '3:2' | 'adaptive'
export type VideoResolution = '480p' | '720p' | 'native1080p' | '1080p' | '2k' | '4k'

export interface BlenderWorkspaceResult {
  workspacePath: string
  sourcePath: string
  outputPath: string
  contextPath: string
  scriptPath: string
  blendPath: string
  backupPath?: string
  opened?: boolean
  executable?: string
  message: string
}

export interface BlenderStatusResult {
  configured: boolean
  executable?: string
  message: string
}

export interface BlenderImportResult {
  imported: boolean
  version?: number
  fileName?: string
  filePath?: string
  mediaType?: 'image' | 'video'
  workspacePath: string
  outputPath: string
  message: string
}

export interface BlenderOutputFile {
  name: string
  path: string
  url: string
  mediaType: 'image' | 'video'
  size: number
  mtimeMs: number
  mtime: string
}

export interface BlenderOutputStatus {
  workspacePath: string
  outputPath: string
  files: BlenderOutputFile[]
  latest: BlenderOutputFile | null
  message: string
}

export const shotsApi = {
  getBlenderStatus: () =>
    client
      .get<BlenderStatusResult>('/tools/blender/status')
      .then((r) => r.data),

  list: (projectId: string) =>
    client.get<Shot[]>(`/projects/${projectId}/shots`).then((r) => r.data),

  get: (projectId: string, shotId: string) =>
    client.get<Shot>(`/projects/${projectId}/shots/${shotId}`).then((r) => r.data),

  create: (
    projectId: string,
    payload: {
      after_shot_id?: string | null
      shot_code?: string
      description?: string
      shot_type?: ShotType
      assignee_id?: string
      assignee_name?: string
      task_status?: Shot['task_status']
    }
  ) => client.post<Shot>(`/projects/${projectId}/shots`, payload).then((r) => r.data),

  update: (
    projectId: string,
    shotId: string,
    data: Partial<{
      description: string
      shot_type: ShotType
      shot_code: string
      prompt: string
      notes: string
      current_version: number
      approved_version: number
      review_status: Shot['review_status']
      assignee_id: string
      assignee_name: string
      task_status: Shot['task_status']
      reference_ids: string[]
      generation_context: Shot['generation_context']
    }>
  ) => client.patch<Shot>(`/projects/${projectId}/shots/${shotId}`, data).then((r) => r.data),

  delete: (projectId: string, shotId: string) =>
    client.delete(`/projects/${projectId}/shots/${shotId}`),

  generate: (
    projectId: string,
    shotId: string,
    options: {
      prompt?: string
      seed?: number
      steps?: number
      model?: string
      width?: number
      height?: number
      size?: string
      imageSize?: string
      aspectRatio?: '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'
      reference_ids?: string[]
      reference_images?: string[]
      materials?: MaterialSource[]
      reference_mode?: ReferenceMode
      generation_source?: 'batch' | 'manual'
    }
  ) =>
    client
      .post<{ taskId: string; status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled' }>(`/projects/${projectId}/shots/${shotId}/generate`, options)
      .then((r) => r.data),

  upload: (projectId: string, shotId: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return client
      .post<{ version: number; shot: Shot }>(`/projects/${projectId}/shots/${shotId}/upload`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data)
  },

  saveSketch: (projectId: string, shotId: string, blob: Blob) => {
    const form = new FormData()
    form.append('file', blob, 'sketch.png')
    return client
      .post<{ version: number; shot: Shot }>(`/projects/${projectId}/shots/${shotId}/sketch`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data)
  },

  inpaint: (projectId: string, shotId: string, imageBlob: Blob, maskBlob: Blob, prompt: string) => {
    const form = new FormData()
    form.append('image', imageBlob, 'image.png')
    form.append('mask', maskBlob, 'mask.png')
    form.append('prompt', prompt)
    return client
      .post<{ taskId: string; status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled' }>(`/projects/${projectId}/shots/${shotId}/inpaint`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data)
  },

  generateVideo: (
    projectId: string,
    shotId: string,
    options: {
      model: VideoGenerateModel
      mode: VideoGenerateMode
      prompt?: string
      start_version?: number
      end_version?: number
      start_material?: MaterialSource
      end_material?: MaterialSource
      materials?: MaterialSource[]
      duration?: number
      aspect_ratio?: VideoAspectRatio
      resolution?: VideoResolution
      seed?: number
    }
  ) =>
    client
      .post<{ taskId: string; status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'; video_enabled: boolean }>(`/projects/${projectId}/shots/${shotId}/videos/generate`, options)
      .then((r) => r.data),

  approve: (projectId: string, shotId: string, version: number) =>
    client
      // 中文说明：Fastify 在 application/json 下不接受空 PATCH body；传空对象避免导演通过按钮被 400 拦截。
      .patch<Shot>(`/projects/${projectId}/shots/${shotId}/approve/${version}`, {})
      .then((r) => r.data),

  openVersionFolder: (projectId: string, shotId: string, version: number) =>
    client
      .post<{ ok: boolean }>(`/projects/${projectId}/shots/${shotId}/open-version-folder/${version}`)
      .then((r) => r.data),

  deleteVersion: (projectId: string, shotId: string, version: number) =>
    client
      .delete<{ shot: Shot }>(`/projects/${projectId}/shots/${shotId}/versions/${version}`)
      .then((r) => r.data),

  prepareBlender: (projectId: string, shotId: string) =>
    client
      .post<BlenderWorkspaceResult>(`/projects/${projectId}/shots/${shotId}/blender/prepare`)
      .then((r) => r.data),

  rebuildBlender: (projectId: string, shotId: string) =>
    client
      .post<BlenderWorkspaceResult>(`/projects/${projectId}/shots/${shotId}/blender/rebuild`)
      .then((r) => r.data),

  openBlender: (projectId: string, shotId: string) =>
    client
      .post<BlenderWorkspaceResult>(`/projects/${projectId}/shots/${shotId}/blender/open`)
      .then((r) => r.data),

  importBlenderOutput: (projectId: string, shotId: string) =>
    client
      .post<BlenderImportResult>(`/projects/${projectId}/shots/${shotId}/blender/import`)
      .then((r) => r.data),

  getBlenderOutput: (projectId: string, shotId: string) =>
    client
      .get<BlenderOutputStatus>(`/projects/${projectId}/shots/${shotId}/blender/output`)
      .then((r) => r.data),

  openBlenderOutputFolder: (projectId: string, shotId: string) =>
    client
      .post<{ workspacePath: string; outputPath: string; message: string }>(`/projects/${projectId}/shots/${shotId}/blender/output/open-folder`)
      .then((r) => r.data),
}
