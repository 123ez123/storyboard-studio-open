import 'dotenv/config'
import path from 'path'

const rawProjectsDir = process.env.PROJECTS_DIR ?? 'f:/claude/0430/projects'

function readNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export const config = {
  port: parseInt(process.env.PORT ?? '3001', 10),
  host: process.env.HOST ?? '0.0.0.0',
  projectsDir: rawProjectsDir.replace(/\\/g, '/'),
  assetsDir: (process.env.ASSETS_DIR ?? 'f:/claude/0430/assets').replace(/\\/g, '/'),

  auth: {
    dbPath: (process.env.AUTH_DB_PATH ?? path.join(rawProjectsDir.replace(/\\/g, '/'), '.auth', 'storyboard-auth.sqlite')).replace(/\\/g, '/'),
    devBypass: process.env.AUTH_DEV_BYPASS !== 'false',
    devUser: process.env.AUTH_DEV_USER ?? 'admin',
    sessionDays: readNumber(process.env.AUTH_SESSION_DAYS, 7),
  },

  llm: {
    baseUrl: process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey: process.env.LLM_API_KEY ?? '',
    model: process.env.LLM_MODEL ?? 'gpt-4o',
    seedanceModel: process.env.SEEDANCE_LLM_MODEL ?? process.env.LLM_MODEL ?? 'gpt-4o',
  },

  image: {
    model: (process.env.IMAGE_MODEL ?? 'placeholder') as 'sd_webui' | 'comfyui' | 'placeholder' | 'plato_ai' | 'runninghub',
    sdWebUIUrl: process.env.SD_WEBUI_URL ?? 'http://127.0.0.1:7860',
    comfyUIUrl: process.env.COMFYUI_URL ?? 'http://127.0.0.1:8188',
  },

  platoAI: {
    baseUrl: process.env.PLATO_BASE_URL ?? 'https://api.platodata.ai/openai/v1',
    apiKey: process.env.PLATO_AI_API_KEY ?? '',
    model: process.env.PLATO_AI_MODEL ?? 'nano-banana-pro',
  },

  runningHub: {
    baseUrl: process.env.RUNNINGHUB_BASE_URL ?? 'https://www.runninghub.cn',
    apiKey: process.env.RUNNINGHUB_API_KEY ?? '',
    imageModel: process.env.RUNNINGHUB_IMAGE_MODEL ?? 'rh-image-x-official',
    pollIntervalMs: readNumber(process.env.RUNNINGHUB_POLL_INTERVAL_MS, 5000),
    resolveTimeoutMs: readNumber(process.env.RUNNINGHUB_RESOLVE_TIMEOUT_MS, 600000),
    videoResolution: process.env.RUNNINGHUB_VIDEO_RESOLUTION ?? '480p',
    videoGenerateAudio: process.env.RUNNINGHUB_VIDEO_GENERATE_AUDIO === 'true',
    videoRealPersonMode: process.env.RUNNINGHUB_VIDEO_REAL_PERSON_MODE === 'true',
  },

  arkSeedance: {
    provider: (process.env.SEEDANCE_VIDEO_PROVIDER ?? 'ark') as 'ark' | 'runninghub',
    baseUrl: process.env.ARK_BASE_URL ?? 'https://ark.cn-beijing.volces.com/api/v3',
    apiKey: process.env.ARK_API_KEY ?? '',
    model: process.env.ARK_SEEDANCE_MODEL ?? 'doubao-seedance-2-0-260128',
    pollIntervalMs: readNumber(process.env.ARK_SEEDANCE_POLL_INTERVAL_MS, 5000),
    resolveTimeoutMs: readNumber(process.env.ARK_SEEDANCE_RESOLVE_TIMEOUT_MS, 600000),
    resolution: process.env.ARK_SEEDANCE_RESOLUTION ?? '480p',
    ratio: process.env.ARK_SEEDANCE_RATIO ?? '16:9',
    generateAudio: process.env.ARK_SEEDANCE_GENERATE_AUDIO !== 'false',
    watermark: process.env.ARK_SEEDANCE_WATERMARK === 'true',
  },

  blender: {
    executable: process.env.BLENDER_EXECUTABLE?.trim() || '',
  },

  video: {
    enabled: process.env.VIDEO_ENABLED === 'true',
    placeholder: process.env.VIDEO_PLACEHOLDER === 'true',
    resolveTimeoutMs: readNumber(process.env.VIDEO_RESOLVE_TIMEOUT_MS, 300000),

    seedanceBaseUrl: process.env.SEEDANCE_BASE_URL ?? 'https://api.seedance.example/v1/videos',
    seedanceApiKey: process.env.SEEDANCE_API_KEY ?? '',
    seedancePollIntervalMs: readNumber(process.env.SEEDANCE_POLL_INTERVAL_MS, 5000),

    klingBaseUrl: process.env.KLING_BASE_URL ?? 'https://api.kling.example/v1/videos',
    klingApiKey: process.env.KLING_API_KEY ?? '',
    klingPollIntervalMs: readNumber(process.env.KLING_POLL_INTERVAL_MS, 5000),

    viduBaseUrl: process.env.VIDU_BASE_URL ?? 'https://api.vidu.example/v1/videos',
    viduApiKey: process.env.VIDU_API_KEY ?? '',
    viduPollIntervalMs: readNumber(process.env.VIDU_POLL_INTERVAL_MS, 5000),

    hailuoBaseUrl: process.env.HAILUO_BASE_URL ?? 'https://api.hailuo.example/v1/videos',
    hailuoApiKey: process.env.HAILUO_API_KEY ?? '',
    hailuoPollIntervalMs: readNumber(process.env.HAILUO_POLL_INTERVAL_MS, 5000),

    ltxStudioBaseUrl: process.env.LTX_STUDIO_BASE_URL ?? 'https://api.ltxstudio.example/v1/videos',
    ltxStudioApiKey: process.env.LTX_STUDIO_API_KEY ?? '',
    ltxStudioPollIntervalMs: readNumber(process.env.LTX_STUDIO_POLL_INTERVAL_MS, 5000),
  },
}
