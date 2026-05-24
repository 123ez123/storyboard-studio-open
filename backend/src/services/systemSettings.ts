import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { config } from '../config.js'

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

export interface SystemSettingsPatch {
  prompts?: Partial<PromptSettings>
  runtime?: Partial<RuntimeSettings>
}

const settingsDir = path.join(config.projectsDir.replace(/\//g, path.sep), '.system')
const settingsPath = path.join(settingsDir, 'settings.json')
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const promptsDir = path.resolve(__dirname, '../../prompts')

let cachedSettings: SystemSettings | null = null

const FALLBACK_PROMPTS: PromptSettings = {
  parse_script_system: `你是专业的动画分镜导演。将用户提供的剧本拆分为独立分镜。
每个分镜代表一个镜头设置、摄影机运动或场景节拍。

拆分规则：
- 场景标题（INT./EXT.）开始新镜头
- 明显的摄影机移动开始新镜头
- 意义重大的时间切换开始新镜头
- 改变构图的重要动作开始新镜头
- 每页剧本约 8-20 个镜头
- 不要把两个完全不同的构图合并为一个镜头

仅输出合法 JSON 数组，不要任何 markdown 围栏或注释。

输出格式：
[
  {
    "id": "shot_001",
    "description": "简短中文场景描述（20字以内）",
    "shot_type": "wide|medium|close|extreme-close|over-shoulder|pov|aerial|tracking|establishing|dutch-angle",
    "prompt": "详细中文图像生成提示词，覆盖：构图、人物动作与表情、光线氛围、动画风格（如 皮克斯3D / 日式动画 / 定格动画 等）、镜头语言。全部使用中文，不得夹杂英文。"
  }
]`,

  analyze_script_system: `你是专业的动画分镜导演。请先分析剧本中的角色、场景、道具，然后拆分出分镜表格。

分析要求：
1. 人物：提取所有有名字或有显著特征的角色
2. 场景：提取所有明确场景名称
3. 道具：提取对剧情或画面有影响的物品
4. 每个分镜对应一行，包含它所属的场景、出场人物、可能需要的道具

仅输出合法 JSON，不要任何 markdown 围栏或注释。
所有文本字段（包括 prompt 和 video_prompt）一律使用中文，不得夹杂英文。

输出格式：
{
  "characters": [
    { "name": "角色名", "description": "角色简要描述" }
  ],
  "scenes": [
    { "name": "场景名", "description": "场景简要描述" }
  ],
  "props": [
    { "name": "道具名", "description": "道具简要描述" }
  ],
  "rows": [
    {
      "index": 1,
      "description": "简短中文描述（20字以内）",
      "dialogue": "该镜头的台词或对白，无台词则为空字符串",
      "shot_type": "wide|medium|close|extreme-close|over-shoulder|pov|aerial|tracking|establishing|dutch-angle",
      "scene_name": "场景名",
      "character_names": ["人物名1", "人物名2"],
      "prop_names": ["道具名1"],
      "prompt": "详细中文图像生成提示词，优先描述故事情绪、角色关系、画面构图、景别、镜头角度、前中后景、视线引导、明暗层次和叙事重点；少写材质炫技和成片渲染词",
      "video_prompt": "详细中文视频生成提示词，覆盖镜头运动、人物动作、环境动态、节奏、情绪变化；不要描述重新设计角色外观，只描述如何从首帧自然运动起来"
    }
  ]
}`,

  user_prompt_template: `动画风格：{{stylePreset}}

剧本内容：
{{script}}`,
}

function readPromptFile(filename: string, fallback: string) {
  try {
    return fs.readFileSync(path.join(promptsDir, filename), 'utf-8').trim()
  } catch {
    return fallback
  }
}

export function getDefaultPrompts(): PromptSettings {
  return {
    parse_script_system: readPromptFile('parse-script-system.md', FALLBACK_PROMPTS.parse_script_system),
    analyze_script_system: readPromptFile('analyze-script-system.md', FALLBACK_PROMPTS.analyze_script_system),
    user_prompt_template: readPromptFile('user-prompt.md', FALLBACK_PROMPTS.user_prompt_template),
  }
}

export const DEFAULT_PROMPTS: PromptSettings = getDefaultPrompts()

function envConcurrency() {
  const parsed = Number(process.env.TASK_QUEUE_CONCURRENCY ?? 3)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 3
}

function defaultSettings(): SystemSettings {
  return {
    prompts: getDefaultPrompts(),
    runtime: {
      task_queue_concurrency: envConcurrency(),
      task_queue_paused: false,
      video_enabled: config.video.enabled,
      video_placeholder: config.video.placeholder,
    },
    updated_at: new Date().toISOString(),
  }
}

function normalizeSettings(value: Partial<SystemSettings> | null | undefined): SystemSettings {
  const fallback = defaultSettings()
  const concurrency = Number(value?.runtime?.task_queue_concurrency ?? fallback.runtime.task_queue_concurrency)
  return {
    prompts: {
      parse_script_system: value?.prompts?.parse_script_system?.trim() || fallback.prompts.parse_script_system,
      analyze_script_system: value?.prompts?.analyze_script_system?.trim() || fallback.prompts.analyze_script_system,
      user_prompt_template: value?.prompts?.user_prompt_template?.trim() || fallback.prompts.user_prompt_template,
    },
    runtime: {
      task_queue_concurrency: Number.isFinite(concurrency) && concurrency > 0 ? Math.min(100, Math.floor(concurrency)) : fallback.runtime.task_queue_concurrency,
      task_queue_paused: value?.runtime?.task_queue_paused ?? fallback.runtime.task_queue_paused,
      video_enabled: value?.runtime?.video_enabled ?? fallback.runtime.video_enabled,
      video_placeholder: value?.runtime?.video_placeholder ?? fallback.runtime.video_placeholder,
    },
    updated_at: value?.updated_at ?? fallback.updated_at,
    updated_by: value?.updated_by,
  }
}

export function readSystemSettings(): SystemSettings {
  if (cachedSettings) return cachedSettings
  try {
    const raw = fs.readFileSync(settingsPath, 'utf-8')
    cachedSettings = normalizeSettings(JSON.parse(raw) as Partial<SystemSettings>)
  } catch {
    cachedSettings = defaultSettings()
  }
  return cachedSettings
}

export function writeSystemSettings(patch: SystemSettingsPatch, updatedBy?: string): SystemSettings {
  const current = readSystemSettings()
  const next = normalizeSettings({
    ...current,
    ...patch,
    prompts: { ...current.prompts, ...(patch.prompts ?? {}) },
    runtime: { ...current.runtime, ...(patch.runtime ?? {}) },
    updated_at: new Date().toISOString(),
    updated_by: updatedBy,
  })

  fs.mkdirSync(settingsDir, { recursive: true })
  if (fs.existsSync(settingsPath)) {
    const backupPath = path.join(settingsDir, `settings.${Date.now()}.bak.json`)
    fs.copyFileSync(settingsPath, backupPath)
  }
  // 中文说明：系统设置会影响生成链路，先写临时文件再替换，避免写到一半断电导致 JSON 损坏。
  const tmpPath = `${settingsPath}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8')
  fs.renameSync(tmpPath, settingsPath)
  cachedSettings = next
  return next
}

export function resetSystemPrompts(updatedBy?: string): SystemSettings {
  return writeSystemSettings({ prompts: getDefaultPrompts() }, updatedBy)
}
