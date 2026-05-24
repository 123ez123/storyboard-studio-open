import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const promptsDir = path.resolve(__dirname, '../../prompts')

const FALLBACKS: Record<string, string> = {
  'parse-script-system.md': `你是专业的动画分镜导演。将用户提供的剧本拆分为独立分镜。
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

  'analyze-script-system.md': `你是专业的动画分镜导演。请先分析剧本中的角色、场景、道具，然后拆分出分镜表格。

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

  'user-prompt.md': `动画风格：{{stylePreset}}

剧本内容：
{{script}}`,
}

function readPrompt(filename: string): string {
  const filePath = path.join(promptsDir, filename)
  try {
    return fs.readFileSync(filePath, 'utf-8').trim()
  } catch {
    return FALLBACKS[filename] ?? ''
  }
}

export function getParseScriptSystemPrompt(): string {
  return readPrompt('parse-script-system.md')
}

export function getAnalyzeScriptSystemPrompt(): string {
  return readPrompt('analyze-script-system.md')
}

export function getUserPrompt(stylePreset: string, script: string): string {
  const template = readPrompt('user-prompt.md')
  return template.replace(/\{\{stylePreset\}\}/g, stylePreset).replace(/\{\{script\}\}/g, script)
}
