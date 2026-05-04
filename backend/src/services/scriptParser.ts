import OpenAI from 'openai'
import { config } from '../config.js'
import type { Shot, ShotType } from '../types/index.js'

const client = new OpenAI({
  apiKey: config.llm.apiKey,
  baseURL: config.llm.baseUrl,
})

interface ParsedShot {
  id: string
  description: string
  shot_type: ShotType
  prompt: string
}

const SYSTEM_PROMPT = `你是专业的动画分镜导演。将用户提供的剧本拆分为独立分镜。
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
    "prompt": "详细英文图像生成提示词：描述构图、人物动作、光线、动画风格（Pixar 3D/anime/stop-motion等）、镜头感、氛围"
  }
]`

export async function parseScript(
  script: string,
  stylePreset = '3d_animation'
): Promise<ParsedShot[]> {
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    return getFallbackShots(script)
  }

  try {
    const userPrompt = `动画风格：${stylePreset}\n\n剧本内容：\n${script}`
    const response = await client.chat.completions.create({
      model: config.llm.model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.3,
      max_tokens: 8000,
    })

    const content = response.choices[0]?.message?.content ?? ''
    // 去除可能存在的 markdown 围栏
    const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()
    const parsed = JSON.parse(cleaned) as ParsedShot[]

    return parsed.map((s, i) => ({
      ...s,
      id: `shot_${String(i + 1).padStart(3, '0')}`,
    }))
  } catch (err) {
    console.error('LLM 解析失败，使用回退方案：', err)
    return getFallbackShots(script)
  }
}

function getFallbackShots(script: string): ParsedShot[] {
  // 按段落简单拆分，每段作为一个镜头
  const paragraphs = script
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 10)
    .slice(0, 20)

  if (paragraphs.length === 0) {
    return [
      {
        id: 'shot_001',
        description: '待填写场景描述',
        shot_type: 'wide',
        prompt: 'Animation storyboard shot, wide establishing shot, cinematic composition',
      },
    ]
  }

  return paragraphs.map((p, i) => ({
    id: `shot_${String(i + 1).padStart(3, '0')}`,
    description: p.slice(0, 20),
    shot_type: 'wide' as ShotType,
    prompt: `Animation storyboard, ${p.slice(0, 100)}, cinematic composition, professional lighting`,
  }))
}
