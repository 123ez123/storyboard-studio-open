import OpenAI from 'openai'
import { config } from '../config.js'
import type { Shot, ShotType, Character, Scene, Prop, ShotTableRow, CharacterBinding } from '../types/index.js'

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

interface ScriptAnalysis {
  characters: Array<{ name: string; description: string }>
  scenes: Array<{ name: string; description: string }>
  props: Array<{ name: string; description?: string }>
  rows: Array<{
    index: number
    description: string
    dialogue: string
    shot_type: ShotType
    scene_name: string
    character_names: string[]
    prop_names: string[]
    prompt: string
  }>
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
    "prompt": "详细中文图像生成提示词，覆盖：构图、人物动作与表情、光线氛围、动画风格（如 皮克斯3D / 日式动画 / 定格动画 等）、镜头语言。全部使用中文，不得夹杂英文。"
  }
]`

const ANALYSIS_PROMPT = `你是专业的动画分镜导演。请先分析剧本中的角色、场景、道具，然后拆分出分镜表格。

分析要求：
1. 人物：提取所有有名字或有显著特征的角色
2. 场景：提取所有明确场景名称
3. 道具：提取对剧情或画面有影响的物品
4. 每个分镜对应一行，包含它所属的场景、出场人物、可能需要的道具

仅输出合法 JSON，不要任何 markdown 围栏或注释。
所有文本字段（包括 prompt）一律使用中文，不得夹杂英文。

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
      "prompt": "详细中文图像生成提示词，覆盖构图、动作、光线、动画风格、镜头语言"
    }
  ]
}`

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

export async function analyzeScript(script: string, stylePreset = '3d_animation'): Promise<ScriptAnalysis> {
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    return getFallbackAnalysis(script)
  }

  try {
    const userPrompt = `动画风格：${stylePreset}\n\n剧本内容：\n${script}`
    const response = await client.chat.completions.create({
      model: config.llm.model,
      messages: [
        { role: 'system', content: ANALYSIS_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.3,
      max_tokens: 12000,
    })

    const content = response.choices[0]?.message?.content ?? ''
    const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()
    const parsed = JSON.parse(cleaned) as ScriptAnalysis
    return parsed
  } catch (err) {
    console.error('LLM 剧本分析失败，使用回退方案：', err)
    return getFallbackAnalysis(script)
  }
}

function getFallbackAnalysis(script: string): ScriptAnalysis {
  const paragraphs = script
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 10)
    .slice(0, 20)

  if (paragraphs.length === 0) {
    return {
      characters: [],
      scenes: [{ name: '未知场景', description: '' }],
      props: [],
      rows: [
        {
          index: 1,
          description: '待填写场景描述',
          dialogue: '',
          shot_type: 'wide',
          scene_name: '未知场景',
          character_names: [],
          prop_names: [],
          prompt: '动画分镜，全景定场镜头，电影感构图，专业灯光氛围',
        },
      ],
    }
  }

  const sceneName = '场景一'
  return {
    characters: [],
    scenes: [{ name: sceneName, description: '' }],
    props: [],
    rows: paragraphs.map((p, i) => ({
      index: i + 1,
      description: p.slice(0, 20),
      dialogue: '',
      shot_type: 'wide' as ShotType,
      scene_name: sceneName,
      character_names: [],
      prop_names: [],
      prompt: `动画分镜，画面内容：${p.slice(0, 100)}，电影感构图，专业灯光氛围`,
    })),
  }
}

export function buildShotTableRow(
  analysisRow: ScriptAnalysis['rows'][0],
  projectCharacters: Character[],
  projectScenes: Scene[],
  projectProps: Prop[]
): ShotTableRow {
  const scene = projectScenes.find((s) => s.name === analysisRow.scene_name)
  const characterBindings: CharacterBinding[] = analysisRow.character_names
    .map((name) => {
      const char = projectCharacters.find((c) => c.name === name)
      if (!char) return null
      const variant = char.default_variant_id
        ? char.variants.find((v) => v.id === char.default_variant_id)
        : char.variants[0]
      const binding: CharacterBinding = {
        character_id: char.id,
        variant_id: variant?.id,
      }
      return binding
    })
    .filter((b): b is NonNullable<typeof b> => b !== null)

  const propIds = analysisRow.prop_names
    .map((name) => {
      const prop = projectProps.find((p) => p.name === name)
      return prop?.id
    })
    .filter((id): id is string => id !== undefined)

  const referenceAssetIds: string[] = []
  if (scene?.asset_ids?.length) referenceAssetIds.push(scene.asset_ids[0])
  characterBindings.forEach((b) => {
    const char = projectCharacters.find((c) => c.id === b.character_id)
    const variant = char?.variants.find((v) => v.id === b.variant_id)
    if (variant?.asset_ids?.length) referenceAssetIds.push(variant.asset_ids[0])
  })
  propIds.forEach((id) => {
    const prop = projectProps.find((p) => p.id === id)
    if (prop?.asset_ids?.length) referenceAssetIds.push(prop.asset_ids[0])
  })

  const charCount = analysisRow.character_names.length
  let level = ''
  if (charCount >= 5) level = 'S'
  else if (charCount === 4) level = 'A'
  else if (charCount === 3) level = 'B'
  else if (charCount === 0) level = 'C'

  return {
    id: `row_${Date.now()}_${analysisRow.index}`,
    index: analysisRow.index,
    description: analysisRow.description,
    dialogue: analysisRow.dialogue ?? '',
    shot_type: analysisRow.shot_type,
    scene_id: scene?.id,
    character_bindings: characterBindings,
    prop_ids: propIds,
    prompt: analysisRow.prompt,
    reference_asset_ids: referenceAssetIds,
    level,
    confirmed: false,
  }
}

export function convertAnalysisToEntities(analysis: ScriptAnalysis): {
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
} {
  const characters: Character[] = analysis.characters.map((c) => ({
    id: `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: c.name,
    description: c.description,
    variants: [],
  }))

  const scenes: Scene[] = analysis.scenes.map((s) => ({
    id: `scene_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: s.name,
    description: s.description,
    asset_ids: [],
  }))

  const props: Prop[] = analysis.props.map((p) => ({
    id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: p.name,
    description: p.description,
    asset_ids: [],
  }))

  return { characters, scenes, props }
}

function getFallbackShots(script: string): ParsedShot[] {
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
        prompt: '动画分镜，全景定场镜头，电影感构图，专业灯光氛围',
      },
    ]
  }

  return paragraphs.map((p, i) => ({
    id: `shot_${String(i + 1).padStart(3, '0')}`,
    description: p.slice(0, 20),
    shot_type: 'wide' as ShotType,
    prompt: `动画分镜，画面内容：${p.slice(0, 100)}，电影感构图，专业灯光氛围`,
  }))
}

