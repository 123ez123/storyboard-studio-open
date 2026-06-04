import OpenAI from 'openai'
import { config } from '../config.js'
import { getParseScriptSystemPrompt, getAnalyzeScriptSystemPrompt, getUserPrompt } from './promptLoader.js'
import type { Shot, ShotType, Character, Scene, Prop, ShotTableRow, CharacterBinding } from '../types/index.js'

const client = new OpenAI({
  apiKey: config.llm.apiKey,
  baseURL: config.llm.baseUrl,
})

const COMMUNICATION_CARD_WORLD_RULES = [
  '【星卡梦少女世界观补充：精灵通讯卡】',
  '1. 精灵世界里的通讯器不是手机，而是一张悬浮通讯卡。通讯卡大小约等于精灵一只手掌，通常漂浮在精灵胸前或手掌前方。',
  '2. 精灵输入文字时，不是手打字、按键或触摸屏幕，而是用手指引出细小闪电状灵力，把信息传送到面前漂浮的通讯卡中。prompt 必须写清“指尖闪电状灵力连接悬浮通讯卡”。',
  '3. 精灵阅读或输入信息时，画面重点应放在精灵表情、眼神、手指动作、身体姿态和情绪外化上；不要把镜头重点放在通讯卡屏幕内部的文字细节。',
  '4. 需要展示消息内容时，用画面上方或旁侧的屏幕对话泡泡/悬浮消息框显示中文文字，例如“寒香归处，自有相逢”。不要要求卡牌屏幕里出现密集小字。',
  '5. 通讯卡画面应像魔法卡片与轻量 UI 的结合：卡片悬浮、边缘有微弱灵光，消息泡泡清楚但不抢走角色表演。',
].join('\n')

interface ParsedShot {
  id: string
  description: string
  shot_type: ShotType
  prompt: string
  dialogue: string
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
	    video_prompt?: string
	  }>
	}


export async function parseScript(
  script: string,
  stylePreset = '3d_animation'
): Promise<ParsedShot[]> {
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    return getFallbackShots(script)
  }

  try {
    const systemPrompt = `${getParseScriptSystemPrompt()}\n\n${COMMUNICATION_CARD_WORLD_RULES}`
    const userPrompt = getUserPrompt(stylePreset, script)
    const response = await client.chat.completions.create({
      model: config.llm.model,
      messages: [
        { role: 'system', content: systemPrompt },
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
    const systemPrompt = `${getAnalyzeScriptSystemPrompt()}\n\n${COMMUNICATION_CARD_WORLD_RULES}`
    const userPrompt = getUserPrompt(stylePreset, script)
    const response = await client.chat.completions.create({
      model: config.llm.model,
      messages: [
        { role: 'system', content: systemPrompt },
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
	          prompt: '黑白手绘故事版，全景定场镜头，优先表现故事情绪、画面构图、主体位置、前中后景关系和明暗层次',
	          video_prompt: '镜头从稳定的全景首帧开始，缓慢推进展示场景空间，环境光线轻微变化，保持电影感节奏。',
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
	      prompt: `黑白手绘故事版，画面内容：${p.slice(0, 100)}，优先表现故事情绪、构图关系、主体位置、景别、视线引导和明暗层次`,
	      video_prompt: `基于首帧画面，保持角色、场景和构图一致。镜头轻微推进或平移，人物保持自然细微动作，环境元素轻微运动，节奏稳定。`,
	    })),
  }
}

export function buildShotTableRow(
  analysisRow: ScriptAnalysis['rows'][0],
  projectCharacters: Character[],
  projectScenes: Scene[],
  projectProps: Prop[],
  validReferenceIds?: Set<string>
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
  const sceneAssetId = firstUsableAssetId(scene?.asset_ids, validReferenceIds)
  if (sceneAssetId) referenceAssetIds.push(sceneAssetId)
  characterBindings.forEach((b) => {
    const char = projectCharacters.find((c) => c.id === b.character_id)
    const variant = char?.variants.find((v) => v.id === b.variant_id)
    const assetId = firstUsableAssetId(variant?.asset_ids, validReferenceIds)
    if (assetId) referenceAssetIds.push(assetId)
  })
  propIds.forEach((id) => {
    const prop = projectProps.find((p) => p.id === id)
    const assetId = firstUsableAssetId(prop?.asset_ids, validReferenceIds)
    if (assetId) referenceAssetIds.push(assetId)
  })

  const charCount = analysisRow.character_names.length
  let level = ''
  if (charCount >= 5) level = 'S'
  else if (charCount === 4) level = 'A'
  else if (charCount === 3) level = 'B'
  else if (charCount === 0) level = 'C'

	  const mentionPrefix = buildMentionPrefix([
	    sceneAssetId ? scene?.name ?? '' : '',
	    ...characterBindings.map((binding) => {
	      const char = projectCharacters.find((item) => item.id === binding.character_id)
	      const variant = char?.variants.find((item) => item.id === binding.variant_id)
	      return firstUsableAssetId(variant?.asset_ids, validReferenceIds) ? char?.name ?? '' : ''
	    }),
	    ...propIds.map((id) => {
	      const prop = projectProps.find((item) => item.id === id)
	      return firstUsableAssetId(prop?.asset_ids, validReferenceIds) ? prop?.name ?? '' : ''
	    }),
	  ])
	
	  return {
	    id: `row_${Date.now()}_${analysisRow.index}`,
    index: analysisRow.index,
    description: analysisRow.description,
    dialogue: analysisRow.dialogue ?? '',
    shot_type: analysisRow.shot_type,
    scene_id: scene?.id,
    character_bindings: characterBindings,
    prop_ids: propIds,
	    prompt: mentionPrefix ? `${mentionPrefix}${analysisRow.prompt}` : analysisRow.prompt,
	    video_prompt: analysisRow.video_prompt ?? buildFallbackVideoPrompt(analysisRow),
	    reference_asset_ids: referenceAssetIds,
    level,
    confirmed: false,
	  }
	}

function firstUsableAssetId(assetIds: string[] | undefined, validReferenceIds?: Set<string>) {
  if (!assetIds?.length) return undefined
  // 中文说明：历史实体里可能残留已经删除或迁移失败的 ref_id。这里跳过坏 ID，
  // 避免分镜提交后视频生成拿到失效参考图，最终报“未找到项目资产”。
  return assetIds.find((id) => !validReferenceIds || validReferenceIds.has(id))
}

function buildMentionPrefix(names: string[]) {
  const unique = Array.from(new Set(names.map((name) => name.trim()).filter(Boolean)))
  if (unique.length === 0) return ''
  return `参考${unique.map((name) => `@${name}`).join(' ')}。`
}

function buildFallbackVideoPrompt(row: ScriptAnalysis['rows'][0]) {
  const shotMotion = row.shot_type === 'tracking'
    ? '镜头跟随主体运动，保持主体稳定在画面中心'
    : row.shot_type === 'close' || row.shot_type === 'extreme-close'
      ? '镜头保持近景稳定，加入轻微呼吸感和细微表情变化'
      : '镜头轻微推进或平移，保持构图稳定'
  return `基于首帧画面，保持角色、服装、场景和道具一致。${shotMotion}，人物动作自然连贯，环境元素轻微运动，节奏符合“${row.description}”的情绪。`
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
        dialogue: '',
        prompt: '动画分镜，全景定场镜头，电影感构图，专业灯光氛围',
      },
    ]
  }

  return paragraphs.map((p, i) => ({
    id: `shot_${String(i + 1).padStart(3, '0')}`,
    description: p.slice(0, 20),
    shot_type: 'wide' as ShotType,
    dialogue: '',
    prompt: `动画分镜，画面内容：${p.slice(0, 100)}，电影感构图，专业灯光氛围`,
  }))
}
