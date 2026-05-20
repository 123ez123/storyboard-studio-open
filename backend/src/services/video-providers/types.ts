export interface VideoProviderImageInput {
  filename: string
  mime: string
  dataUrl: string
}

export type VideoModel =
  | 'seedance'
  | 'kling'
  | 'vidu'
  | 'hailuo'
  | 'ltx_studio'
  | 'runninghub_seedance'
  | 'runninghub_seedance_fast'
export type VideoGenerateMode = 'single-frame' | 'first-last-frame'
export type VideoAspectRatio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '21:9' | 'adaptive'

export interface GenerateVideoOptions {
  model: VideoModel
  mode: VideoGenerateMode
  prompt: string
  startImage: VideoProviderImageInput
  endImage?: VideoProviderImageInput
  referenceImages?: VideoProviderImageInput[]
  duration?: number
  aspectRatio?: VideoAspectRatio
  seed?: number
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
