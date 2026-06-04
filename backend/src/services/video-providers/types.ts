export interface VideoProviderImageInput {
  filename: string
  mime: string
  dataUrl: string
}

export type VideoModel =
  | 'runninghub_ltx_23'
  | 'runninghub_seedance_15_fast'
  | 'runninghub_seedance_20'
  | 'runninghub_veo_31_fast'
  | 'runninghub_video_x'
export type VideoGenerateMode = 'single-frame' | 'first-last-frame'
export type VideoAspectRatio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '21:9' | '2:3' | '3:2' | 'adaptive'
export type VideoResolution = '480p' | '720p' | 'native1080p' | '1080p' | '2k' | '4k'

export interface GenerateVideoOptions {
  model: VideoModel
  mode: VideoGenerateMode
  prompt: string
  startImage: VideoProviderImageInput
  endImage?: VideoProviderImageInput
  referenceImages?: VideoProviderImageInput[]
  duration?: number
  aspectRatio?: VideoAspectRatio
  resolution?: VideoResolution
  seed?: number
  signal?: AbortSignal
}

export interface GenerateVideoResult {
  buffer: Buffer
  mime: string
  extension: 'mp4' | 'webm'
  posterBuffer?: Buffer
  posterExtension?: 'png' | 'jpg'
  model: VideoModel
  provider: VideoModel
  providerJobId?: string
  durationMs?: number
  width?: number
  height?: number
}

export interface VideoProviderSubmitResult {
  provider: VideoModel
  jobId?: string
  status: 'processing' | 'completed' | 'failed'
  videoUrl?: string
  mime?: string
  extension?: 'mp4' | 'webm'
  posterUrl?: string
  durationMs?: number
  width?: number
  height?: number
  errorMessage?: string
}

export interface VideoProviderResolvedResult {
  provider: VideoModel
  jobId?: string
  videoUrl: string
  mime: string
  extension: 'mp4' | 'webm'
  posterUrl?: string
  durationMs?: number
  width?: number
  height?: number
}

export interface VideoProvider {
  submit(options: GenerateVideoOptions): Promise<VideoProviderSubmitResult>
  resolve(submission: VideoProviderSubmitResult, options: GenerateVideoOptions): Promise<VideoProviderResolvedResult>
}
