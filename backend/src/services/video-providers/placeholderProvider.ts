import type {
  GenerateVideoOptions,
  VideoProvider,
  VideoProviderResolvedResult,
  VideoProviderSubmitResult,
} from './types.js'

interface PlaceholderProviderOptions {
  provider: GenerateVideoOptions['model']
}

function toVideoDataUrl(options: GenerateVideoOptions) {
  return `data:video/mp4;base64,${Buffer.concat([
    Buffer.from(
      `FAKE_MP4\nmodel=${options.model}\nmode=${options.mode}\nprompt=${options.prompt}\nduration=${options.duration ?? 5}\naspect=${options.aspectRatio ?? '16:9'}\nseed=${options.seed ?? 0}\n`,
      'utf-8'
    ),
    Buffer.from(options.startImage.dataUrl.split(',')[1] ?? '', 'base64'),
    options.endImage ? Buffer.from(options.endImage.dataUrl.split(',')[1] ?? '', 'base64') : Buffer.alloc(0),
  ]).toString('base64')}`
}

export function createPlaceholderProvider({ provider }: PlaceholderProviderOptions): VideoProvider {
  return {
    async submit(options: GenerateVideoOptions): Promise<VideoProviderSubmitResult> {
      return {
        provider,
        jobId: `local-${Date.now()}`,
        status: 'completed',
        videoUrl: toVideoDataUrl(options),
        mime: 'video/mp4',
        extension: 'mp4',
        durationMs: (options.duration ?? 5) * 1000,
      }
    },

    async resolve(submission: VideoProviderSubmitResult): Promise<VideoProviderResolvedResult> {
      if (!submission.videoUrl || !submission.mime || !submission.extension) {
        throw new Error('占位视频结果不完整')
      }
      return {
        provider,
        jobId: submission.jobId,
        videoUrl: submission.videoUrl,
        mime: submission.mime,
        extension: submission.extension,
        durationMs: submission.durationMs,
      }
    },
  }
}
