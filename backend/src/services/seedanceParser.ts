import fs from 'fs'
import path from 'path'
import OpenAI from 'openai'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import { getAssetEntity, getAssetFile, listAssetEntities, type AssetEntityDetail } from './assetCatalogDb.js'
import type { SeedanceAssetBinding, SeedanceBoard, SeedanceCard } from '../types/index.js'

const client = new OpenAI({
  apiKey: config.llm.apiKey,
  baseURL: config.llm.baseUrl,
})

const SKILL_ROOT = path.resolve(process.cwd(), 'skills/seedance-workflow')
const MAIN_SKILL_PATH = path.join(SKILL_ROOT, 'script-to-seedance-storyboard/SKILL.md')
const SEEDANCE_SKILL_PATH = path.join(SKILL_ROOT, 'reference-skills/seedance2-skill/zh/SKILL.md')

const BASE_FAIRY_WORLD_RULES = [
  '【星卡梦少女基础世界观补充】',
  '1. 精灵角色默认悬浮、漂浮、滑行、绕飞，不像人类一样走路。',
  '2. 每个精灵角色的身体外轮廓都有轻微外发光，像柔和灵力包裹角色边缘；发光应自然、克制，不要变成强烈霓虹描边。',
].join('\n')

const COMMUNICATION_CARD_WORLD_RULES = [
  '【星卡梦少女世界观补充：精灵通讯卡】',
  '1. 精灵世界里的通讯器不是手机，而是一张悬浮通讯卡。通讯卡尺寸必须固定为“精灵单只手掌大小”，宽高比例接近小卡牌，只能悬浮在角色单手前方约 10-20cm；同一角色前后镜头里通讯卡比例必须一致，禁止忽大忽小，禁止画成手机、平板、书本、大屏幕或比脸还大的面板。',
  '2. 精灵输入文字时，不是手打字、按键、点按、滑动或触摸屏幕，而是用手指引出细小闪电状灵力，把信息传送到面前漂浮的通讯卡中。手指灵力连接只用于输入或发送信息，手掌和手指都不能接触卡片，seedance_prompt 必须写清“指尖闪电状灵力连接悬浮通讯卡”。',
  '3. 精灵阅读或输入信息时，画面重点应放在精灵表情、眼神、手指动作、身体姿态和情绪外化上；不要把镜头重点放在通讯卡屏幕内部的文字细节。',
  '4. 需要表达消息内容时，画面里不要出现对话泡泡、悬浮文字框、字幕、卡牌屏幕文字或任何可读文字；只拍阅读者的面部表情、眼神停顿、呼吸变化和身体反应，并用旁白 OS 把消息内容念出来。',
  '5. 通讯卡画面应像魔法卡片与轻量 UI 的结合：卡片悬浮、边缘有微弱灵光，可以有抽象光点、流光、符号化能量反应，但不允许出现对话泡泡、文字框、字幕或任何文字内容。',
].join('\n')

const PROJECT_SEEDANCE_WORKFLOW_RULES = [
  '【项目内置 Seedance 2.0 工作流规则】',
  '1. 每条 seedance_prompt 必须按六模块输出：【视觉风格】、【资产引用】、【镜头列表】、【声音总设计】、【禁止项】、【强制声明】。',
  '2. 镜头设计先服务剧情情绪，再选择景别；不要把所有镜头写成中景、平视、固定和中心构图。',
  '3. 景别选择规则：建立空间用远景/全景；动作推进用中景/中近景；犹豫、紧张、震惊、决心、伤心等情绪节点优先使用近景、特写、眼睛大特写、嘴角/指尖/呼吸细节特写；但表演描写必须只写当前景别能看到的内容，脸部特写不强行写手部动作，远景不强行写眼神细节。道具特写只用于推进动作，不展示可读文字。',
  '4. 构图和机位要有变化：可使用三分构图、前景遮挡、过肩视角、低角度、高角度、侧逆光轮廓、慢推到眼神、轻微环绕、跟拍后稳定停住。不要平均分布机位，不要所有主体都居中站定。',
  '5. 场景稳定规则：同一 Sequence 内背景空间结构必须锁定，门窗、柜台、花架、道路、光源和主要陈设的位置不改变；角色只在同一场景前中景内表演，不把背景变成另一个地点。',
  '6. 资产引用规则：@图片 角色只作为角色外观、服装、比例和身份参考；@图片 场景只作为空间布局、背景光影和陈设参考；@图片 道具只作为外形比例参考。不得因为资产图重新设计剧情、背景或角色关系。',
  '7. 所有对白、旁白 OS、音效必须进入【镜头列表】对应时间段；【声音总设计】只总结环境音、动作音、魔法音、呼吸节奏和整体声音策略，不重复逐句对白原文。对白写“角色对白（口型同步）”，内心信息或通讯消息写“旁白OS（不要求角色张嘴）”。',
  '8. 剧本中任何屏幕文字、输入栏文字、收到的消息内容，因为画面禁止可读文字，必须完整转写为旁白OS或画外音VO，不能省略、概括或吞掉。画面只表现角色看到消息后的表情和动作。',
  '9. 每条对白、旁白OS、画外音VO 都必须写清说话人，格式如“角色对白（口型同步）：冰麒麟「……」”“画外音VO（不要求角色张嘴）：桃子「……」”；不能只写 cue 编号或省略说话人。',
  '10. 原文事实锁定：严格保持“角色主体、动作对象、道具来源、持有/佩戴/递交关系、所在场景”。不得因角色或道具相似、资产缺失或画面更好看而替换人物、转移道具来源或改变动作关系；缺失资产不能用已有资产顶替。',
  '11. 只有原文明确说出口的文字才能标记为角色对白、OS 或 VO；括号动作、舞台说明、展示道具、哭笑、停顿和神态必须写成画面动作，禁止伪造成口型同步对白。',
  '',
  BASE_FAIRY_WORLD_RULES,
].join('\n')

const CINEMATIC_EMOTION_SHOT_RULES = [
  '【情绪驱动镜头语言规则】',
  '1. 每条 Sequence 原则上要有服务情绪的近景、特写或大特写，除非该段只有纯场景空镜或动作/空间信息明显更重要；特写优先给角色眼神、嘴角、呼吸、指尖、身体僵住、冰碴冒出等画面能看到的表演细节，不要只给通讯卡道具。',
  '2. 情绪和景别匹配时不要套固定公式：脸部特写重点写眼神游移、嘴角抿住、呼吸停顿、瞳孔放大、脸颊变化；中近景可以写肩膀、上身重心、手指停顿或道具互动；全身/动作镜头重点写姿态、移动方向、节奏和剪影；远景只写位置、运动趋势和氛围反应。',
  '3. 表演示例只能作为观察方向，严禁原句照搬、严禁每次同一情绪都套同一组动作：难过可参考眼神失焦、嘴角压下、肩膀塌下、手指松开道具、角色与空间拉开距离；害羞可参考视线移开、嘴角想笑又压住、眨眼变多、身体侧开，精灵可改成悬浮高度下降、绕飞轨迹变小、外轮廓光变柔和；紧张可参考嘴唇轻抿、呼吸卡住、肩膀微抬、手指停在半空、道具被攥紧；克制生气可参考眉心收紧、嘴角绷直、视线锁住对方、手指收紧后又松开；惊讶/被发现可参考瞳孔放大、嘴唇微张、身体僵住半拍、手中动作停在半空。',
  '3a. 使用表演信息预算：每个镜头只选一个主表演信息，必要时最多增加一个辅助反应；不要固定堆叠眼神、眉毛、嘴角、呼吸、肩膀、手指、悬浮高度和外轮廓光，相邻镜头也不要重复同一组微表情。灵力光效不是每次情绪变化的固定尾句。',
  '3b. 不得擅自补写心理动机。只有台词、动作、上下文或明确角色设定支持时，才可写犹豫、坚定、骄傲、痛苦、怀疑等；证据不足时只写中性可见动作。',
  '4. 构图必须服务情绪：不要所有主体都居中；可以使用前景花枝遮挡、过肩、侧脸、低角度、俯拍指尖、逆光轮廓、慢推、突然停住、跟随绕飞后定格。',
  '5. 同一 Sequence 内如果有 3 个镜头，避免“中景-中景-中景”；应形成节奏，例如 建立/近景/特写，或 中景动作/大特写反应/过肩揭示。',
].join('\n')

const SEEDANCE_FINAL_PROMPT_GUARD = [
  '【Seedance2.0 最终生成守门规则】',
  '1. 镜头语言要根据情绪自然变化：中景不能占满全部镜头；关键情绪节点优先考虑近景、脸部特写、眼睛大特写、指尖动作特写或浅景深反应镜头，但只描写该景别真正能看到的表演内容。',
  '2. 构图避免机械中心构图，可使用三分构图、前景遮挡、过肩视角、低/高角度、侧逆光轮廓、慢推、跟拍、轻微环绕，但同一镜头内运镜不要互相矛盾。',
  '3. 背景空间必须稳定：沿用场景参考图的空间布局和光源方向，门窗、柜台、花架、道路、主要陈设不要漂移、变老、换地点或变成无关背景。',
  '',
  CINEMATIC_EMOTION_SHOT_RULES,
].join('\n')

const SEEDANCE_COMMUNICATION_CARD_GUARD = [
  '【Seedance2.0 通讯卡守门规则】',
  '1. 通讯卡必须悬浮在角色单手前方约 10-20cm，尺寸等于角色单只手掌大小；角色只能用指尖闪电状灵力连接卡片输入或发送信息，手掌和手指不得接触卡片，不手持、不双手捧、不贴胸、不点按、不滑动、不像手机或平板操作。',
  '2. 通讯卡表面只能有抽象光纹、流光、能量反应和微弱灵光；画面中禁止任何可读文字、输入框、对话框、消息泡泡、字幕、Logo 或水印。',
  '3. 通讯消息内容只通过旁白OS念出，画面拍阅读者的表情、眼神停顿、呼吸变化、身体姿态和灵力反应；原剧本里出现的消息文字、输入栏文字、收到的消息内容一句都不能漏。',
].join('\n')

const CROSS_SEQUENCE_CONTINUITY_RULES = [
  '【跨 Sequence 角色与表演连续性硬规则】',
  '1. 必须以物理场景为单位维护“角色在场状态”。角色正式入场后，只要剧本没有明确写离开、飞走、走出画面、留在另一地点或场景转换，后续 Sequence 必须继续把该角色记为在场。',
  '2. 大全景、全景、中景、中近景和双人/多人关系镜头，原则上要显示所有未离场角色，或在镜头正文明确说明某角色位于画外哪个方向。近景、特写、大特写、POV 可以只拍当前主体，但不得因此将其他角色从在场状态和后续资产引用中删除。',
  '3. 每条物理场景 Sequence 必须输出 continuity_state，包含 characters_present、characters_enter、characters_exit、characters_offscreen、character_states。character_states 中每个在场角色必须写 opening_pose、opening_position、opening_facing、opening_props、closing_pose、closing_position、closing_facing、closing_props、transition_from_previous。opening_props 和 closing_props 必须是字符串数组（JSON 数组），无道具时输出 []，有多个道具时输出 ["道具A","道具B"]；禁止写成单个字符串、空串、null、undefined 或数字。',
  '4. 同场景相邻 Sequence 中，上一段 closing_* 必须成为下一段 opening_* 的起点。姿态、位置、朝向或道具状态如果改变，transition_from_previous 和下一段开场镜头必须写出可见的承接动作，例如“保持坐姿”、“从凳子上站起”、“从床边漂浮到房间中央”、“放下道具后转身”。禁止无过渡的坐→站、躺→悬浮、位置瞬移、朝向突变和道具凭空消失。',
  '5. 每条 seedance_prompt 在【镜头列表】前必须写【连续性承接】，用可直接执行的一段文字说明本段开始时所有在场角色的姿态、位置、朝向、所持道具，以及如何承接上一段末尾。',
  '6. reference_pack 必须包含当前画面实际可见、且已有图片资产的角色。角色因近景/特写暂时位于画外时，仍保留在 characters_present 和 characters_offscreen 中，但本条 Sequence 不强制占用角色参考图卡槽；角色重新出现在画面时必须恢复其角色资产引用。',
  '7. 图鉴卡、特殊 UI、闪回或明确切换到新物理场景时，可以重置在场状态，但必须在 continuity_state 中说明是转场/非物理场景。characters_exit 只记录在本条 Sequence 画面中实际完成离场的角色；已经在上一条结束后离开、或因切换到新物理地点而不再出现的角色，不得写入下一条的 characters_exit。',
  '8. 同一场次内如果切换到小桥、店门口、室内、广场等不同实体地点，必须使用不同的 scene_continuity_id；只有同一实体地点内的普通切镜才沿用同一个 scene_continuity_id。',
].join('\n')

interface SeedanceAnalysisCard {
  title: string
  description: string
  prompt: string
  duration: number
  character_names?: string[]
  scene_names?: string[]
  prop_names?: string[]
}

interface SeedanceAnalysis {
  cards: SeedanceAnalysisCard[]
}

function replaceDeclaredPromptDuration(prompt: string, duration: number) {
  return prompt.replace(/总时长\s*\d+\s*秒/g, `总时长 ${duration} 秒`)
}

function stretchSegmentDurationsToTarget(
  cards: SeedanceAnalysisCard[],
  sequences: SeedanceWorkflowSequence[],
  targetDuration: number
) {
  const target = Math.ceil(Number(targetDuration || 0))
  if (!target || !cards.length) return
  let currentTotal = cards.reduce((sum, card) => sum + Number(card.duration || 0), 0)
  let deficit = target - currentTotal
  if (deficit <= 0) return

  const order = cards
    .map((card, index) => ({ index, duration: Number(card.duration || 0) }))
    .sort((a, b) => a.duration - b.duration)
    .map((item) => item.index)

  for (const index of order) {
    if (deficit <= 0) break
    const current = Math.min(15, Math.max(4, Math.round(Number(cards[index].duration || 0))))
    const room = 15 - current
    if (room <= 0) continue
    const add = Math.min(room, deficit)
    const nextDuration = current + add
    cards[index] = {
      ...cards[index],
      duration: nextDuration,
      prompt: replaceDeclaredPromptDuration(cards[index].prompt, nextDuration),
    }
    sequences[index] = {
      ...sequences[index],
      duration_seconds: nextDuration,
      seedance_prompt: replaceDeclaredPromptDuration(String(sequences[index]?.seedance_prompt ?? ''), nextDuration),
    }
    currentTotal += add
    deficit -= add
  }
}

interface ScriptCue {
  id: string
  type: 'dialogue' | 'os' | 'vo' | 'message'
  speaker?: string
  text: string
  index: number
  speaker_note?: string
  stage_directions?: string[]
}

function requiredCueActions(cue: ScriptCue) {
  const physicalNote = cue.speaker_note && /握|鞠躬|展示|拿|递|戴|佩|指|抱|哭|泪|笑|凑近|转|看|抬|低|跪|坐|站|跑|飞|悬浮|眼睛|眼眶|嘴|手|头|身体/u.test(cue.speaker_note)
    ? [cue.speaker_note]
    : []
  return [...physicalNote, ...(cue.stage_directions ?? [])].filter(Boolean)
}

interface SeedanceWorkflowShot {
  shot_id?: string
  scene_id?: string
  beat_id?: string
  duration_seconds?: number
  shot_function?: string
  characters?: string[]
  location?: string
  shot_type?: string
  camera_angle?: string
  camera_movement?: string
  action?: string
  performance?: string
  emotion?: string
  audio?: string
  transition?: string
  required_assets?: Record<string, string> | string[]
  seedance_prompt?: string
}

interface SeedanceWorkflowSequence {
  sequence_id?: string
  included_shots?: string[]
  duration_seconds?: number
  scene_id?: string
  reference_pack?: Record<string, string>
  sequence_function?: string
  source_cues?: Array<Record<string, unknown> | string>
  prompt_format?: string
  seedance_prompt?: string
  continuity_state?: {
    scene_continuity_id?: string
    is_non_physical_scene?: boolean
    characters_present?: string[]
    characters_enter?: string[]
    characters_exit?: string[]
    characters_offscreen?: string[]
    character_states?: Array<{
      character?: string
      opening_pose?: string
      opening_position?: string
      opening_facing?: string
      opening_props?: string[]
      closing_pose?: string
      closing_position?: string
      closing_facing?: string
      closing_props?: string[]
      transition_from_previous?: string
    }>
  }
}

interface SeedanceWorkflowResult {
  story_understanding?: unknown
  scene_breakdown?: unknown[]
  beats?: unknown[]
  director_beats?: unknown[]
  shot_table?: unknown[]
  source_cues?: Array<Record<string, unknown>>
  required_special_sections?: string[]
  sequence_grouping?: unknown[]
  estimated_total_duration_seconds?: number
  duration_style?: string
  duration_reason?: string
  sequence_count?: number
  average_sequence_duration?: number
  reference_pack?: Record<string, string>
  shots?: SeedanceWorkflowShot[]
  sequences?: SeedanceWorkflowSequence[]
  prompt_list?: string[]
  target_duration_seconds?: number
  actual_total_duration_seconds?: number
  duration_check_result?: string
  cards?: SeedanceAnalysisCard[]
  workflow_steps?: Record<string, unknown>
  coverage_audit?: {
    total_cues: number
    missing_before_patch: ScriptCue[]
    patched_count: number
  }
  quality_warnings?: string[]
}

function normalizeName(value: string | undefined) {
  return (value ?? '')
    .toLowerCase()
    .replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '')
    .trim()
}

function normalizeAssetReferenceLabel(value: string | undefined) {
  return normalizeName(value)
    .replace(/角色资产图|人物资产图|场景资产图|道具资产图|群像构图资产图|声音资产|音频资产|角色形象|场景空间|道具外观|角色|人物|场景|道具|声音|参考图|资产图|资产/gu, '')
    .trim()
}

function assetReferenceLabelMatches(referenceLabel: string, bindingName: string) {
  const left = normalizeAssetReferenceLabel(referenceLabel)
  const right = normalizeAssetReferenceLabel(bindingName)
  if (!left || !right) return false
  return left === right || left.includes(right) || right.includes(left)
}

function promptImageReferenceEntries(prompt: string) {
  const refs = new Map<number, string>()
  const patterns = [
    /@图片\s*(\d+)\s*[=＝]\s*([^\n。；;]+)/g,
    /@Image\s*(\d+)\s*[=＝]\s*([^\n。；;]+)/gi,
  ]
  for (const pattern of patterns) {
    for (const match of prompt.matchAll(pattern)) {
      const index = Number(match[1])
      const label = match[2]?.trim()
      if (Number.isFinite(index) && index > 0 && label && !refs.has(index)) refs.set(index, label)
    }
  }
  return [...refs.entries()].sort((a, b) => a[0] - b[0])
}

function promptImageReferenceLabels(prompt: string) {
  return promptImageReferenceEntries(prompt).map(([, label]) => label)
}

// 中文说明：按 prompt 里的 @图片N = 标签 重排 bindings；buildSeedanceReferencePrompt 和提交参考图顺序必须共用此函数，保证 @Image N 编号与 RunningHub 收到的图片数组一致。
export function sortImageBindingsByPromptReferences(prompt: string, bindings: SeedanceAssetBinding[]) {
  const labels = promptImageReferenceLabels(prompt)
  if (!labels.length || bindings.length < 2) return bindings
  const remaining = [...bindings]
  const ordered: SeedanceAssetBinding[] = []
  for (const label of labels) {
    const index = remaining.findIndex((binding) => assetReferenceLabelMatches(label, binding.name))
    if (index < 0) continue
    ordered.push(remaining.splice(index, 1)[0])
  }
  return [...ordered, ...remaining]
}

export function referencedImageBindingsByPrompt(prompt: string, bindings: SeedanceAssetBinding[]) {
  const labels = promptImageReferenceLabels(prompt)
  const remaining = [...bindings]
  const ordered: SeedanceAssetBinding[] = []
  for (const label of labels) {
    const index = remaining.findIndex((binding) => assetReferenceLabelMatches(label, binding.name))
    if (index < 0) continue
    ordered.push(remaining.splice(index, 1)[0])
  }
  const canonicalOrder = [...ordered, ...remaining]
  const usedIndexes = new Set<number>()
  for (const pattern of [/@图片\s*(\d+)/g, /@Image\s*(\d+)/gi]) {
    for (const match of prompt.matchAll(pattern)) {
      const index = Number(match[1])
      if (Number.isFinite(index) && index > 0) usedIndexes.add(index)
    }
  }
  for (const index of [...usedIndexes].sort((a, b) => a - b)) {
    const binding = canonicalOrder[index - 1]
    if (binding && !ordered.some((item) => item.file_id === binding.file_id)) ordered.push(binding)
  }
  for (const binding of bindings) {
    if (ordered.some((item) => item.file_id === binding.file_id)) continue
    const escaped = binding.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`@${escaped}(?=$|[\\s，。；;、：:\\n])`, 'u').test(prompt)) ordered.push(binding)
  }
  if (!ordered.length && !labels.length && !usedIndexes.size) return bindings
  return ordered
}

function promptImageReferenceIndexes(prompt: string) {
  const indexes = new Set<number>()
  for (const pattern of [/@图片\s*(\d+)/g, /@Image\s*(\d+)/gi]) {
    for (const match of prompt.matchAll(pattern)) {
      const index = Number(match[1])
      if (Number.isFinite(index) && index > 0) indexes.add(index)
    }
  }
  return [...indexes].sort((a, b) => a - b)
}

function promptMentionsNamedReference(prompt: string, alias: string) {
  if (!prompt || !alias) return false
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[\\s\\n，。；;、：:\\[])(@${escaped})(?=$|[\\s\\n，。；;、：:\\],.!?！？])`, 'u').test(prompt)
}

function continuityAliasForPreflight(mode: string, index: number) {
  return mode === 'first_frame' ? `@首帧参考${index + 1}` : `@参考帧${index + 1}`
}

function normalizePromptPreservingLocalReferences(card: SeedanceCard) {
  const replacements = card.local_references.map((reference, index) => ({
    alias: `@${reference.name}`,
    placeholder: `__SEEDANCE_LOCAL_REFERENCE_${index}__`,
  }))
  let protectedPrompt = card.prompt
  for (const item of replacements) protectedPrompt = protectedPrompt.replaceAll(item.alias, item.placeholder)
  let normalizedPrompt = normalizeSeedancePromptAssetReferences(protectedPrompt)
  for (const item of replacements) normalizedPrompt = normalizedPrompt.replaceAll(item.placeholder, item.alias)
  return normalizedPrompt
}

export interface SeedanceGenerationPreflightIssue {
  level: 'error' | 'warning'
  message: string
}

export function validateSeedanceGenerationPreflight(card: SeedanceCard, options: { requireReferenceImage?: boolean } = {}): SeedanceGenerationPreflightIssue[] {
  const issues: SeedanceGenerationPreflightIssue[] = []
  const requireReferenceImage = options.requireReferenceImage ?? true
  const normalizedPrompt = normalizePromptPreservingLocalReferences(card)
  const imageBindings = card.asset_bindings.filter((binding) => binding.type !== 'audio')
  const referenceEntries = promptImageReferenceEntries(normalizedPrompt)
  const declaredIndexes = referenceEntries.map(([index]) => index)
  const usedIndexes = promptImageReferenceIndexes(normalizedPrompt)

  if (referenceEntries.length) {
    const expectedIndexes = Array.from({ length: referenceEntries.length }, (_, index) => index + 1)
    if (declaredIndexes.some((index, position) => index !== expectedIndexes[position])) {
      issues.push({
        level: 'error',
        message: `资产引用编号不连续：当前是 ${declaredIndexes.join('、')}，请从 @图片1 开始连续编号。`,
      })
    }

    const declaredIndexSet = new Set(declaredIndexes)
    const outOfRange = usedIndexes.filter((index) => !declaredIndexSet.has(index))
    if (outOfRange.length) {
      issues.push({
        level: 'error',
        message: `提示词正文引用了不存在的 ${outOfRange.map((index) => `@图片${index}`).join('、')}，请重新 @ 资产或删除该引用。`,
      })
    }

    for (const [index, label] of referenceEntries) {
      const matched = imageBindings.some((binding) => assetReferenceLabelMatches(label, binding.name))
      if (!matched) {
        issues.push({
          level: 'error',
          message: `提示词引用了 @图片${index}（${label}），但这个资产没有勾选在当前卡槽。请勾选该资产，或删除这条引用。`,
        })
        continue
      }
    }
  }

  const referencedAssetBindings = referencedImageBindingsByPrompt(normalizedPrompt, imageBindings)
  const hasLocalReference = card.local_references.some((reference) => promptMentionsNamedReference(normalizedPrompt, reference.name))
  const hasContinuityReference = card.continuity_references.some((reference, index) => normalizedPrompt.includes(continuityAliasForPreflight(reference.mode, index)))
  if (requireReferenceImage && !referencedAssetBindings.length && !hasLocalReference && !hasContinuityReference) {
    issues.push({
      level: 'error',
      message: '没有检测到可上传的参考图，请在卡槽加入图片资产，或在提示词里 @ 图片/参考帧后再生成。',
    })
  }

  return issues
}

function normalizeCueText(value: string | undefined) {
  return (value ?? '')
    .toLowerCase()
    .replace(/[「」"“”'‘’（）()【】\[\]\s:：,，.。!！?？;；、\-—…·]/g, '')
    .trim()
}

function normalizeRoleName(value: string | undefined) {
  return normalizeName(value)
    .replace(/(?:精灵|花神)$/u, '')
    .trim()
}

function isSpeakerLine(line: string) {
  if (!line || line.startsWith('△')) return false
  if (/^(人物|地点|时间|场景|切|片头|第.+集|\d+\s*)[:：]?/.test(line)) return false
  return /^([\p{L}\p{N}·]{1,12})(?:（([^）]+)）)?\s*[:：]?$/u.test(line)
}

function extractSpeaker(line: string) {
  const match = line.match(/^([\p{L}\p{N}·]{1,12})(?:（([^）]+)）)?\s*[:：]?$/u)
  if (!match) return undefined
  const note = match[2] ?? ''
  return {
    name: match[1],
    mode: note.includes('OS') ? 'os' as const : note.includes('VO') ? 'vo' as const : 'dialogue' as const,
    note: note.replace(/(?:OS|VO)/giu, '').trim(),
  }
}

function addCue(cues: ScriptCue[], cue: Omit<ScriptCue, 'id'>) {
  const trailingDirections: string[] = []
  let sourceText = cue.text.trim()
  while (/[（(][^）)]+[）)]\s*$/u.test(sourceText)) {
    const match = sourceText.match(/[（(]([^）)]+)[）)]\s*$/u)
    if (!match) break
    trailingDirections.unshift(match[1].trim())
    sourceText = sourceText.slice(0, match.index).trim()
  }
  const text = sourceText
    .replace(/^（?OS）?/i, '')
    .replace(/^（?VO）?/i, '')
    .replace(/^（[^）]+）/, '')
    .replace(/[。；;]+$/g, '')
    .trim()
  if (!text || normalizeCueText(text).length < 2) return
  if (cues.some((item) => normalizeCueText(item.text) === normalizeCueText(text) && item.speaker === cue.speaker)) return
  cues.push({
    ...cue,
    text,
    stage_directions: [...(cue.stage_directions ?? []), ...trailingDirections].filter(Boolean),
    id: `cue_${cues.length + 1}`,
  })
}

function extractMessageCue(line: string) {
  const patterns = [
    /只剩(?:两个字|[^：:]*?)[:：]\s*(.+)$/u,
    /慢慢打出(?:了)?(?:一行字)?[:：]\s*(.+)$/u,
    /内容[:：]\s*(.+)$/u,
    /输入栏里?[^：:]*?[:：]\s*(.+)$/u,
  ]
  for (const pattern of patterns) {
    const match = line.match(pattern)
    if (match?.[1]) return match[1].trim()
  }
  return undefined
}

export function extractScriptCues(script: string): ScriptCue[] {
  const cues: ScriptCue[] = []
  const lines = script.split(/\r?\n/)
  let offset = 0
  let currentSpeaker: { name: string; mode: ScriptCue['type']; note?: string } | undefined
  for (const rawLine of lines) {
    const line = rawLine.trim()
    const index = offset
    offset += rawLine.length + 1
    if (!line) continue
    if (/^(?:\d+|[０-９]|人物[:：]|切$)/u.test(line)) {
      currentSpeaker = undefined
      continue
    }

    const screenMessage = extractMessageCue(line)
    if (screenMessage) {
      addCue(cues, { type: 'message', speaker: currentSpeaker?.name, text: screenMessage, index })
    }

    const inlineOs = line.match(/^（OS）\s*(.+)$/u)
    const inlineVo = line.match(/^（VO）\s*(.+)$/u)
    if (inlineOs?.[1]) {
      addCue(cues, { type: 'os', speaker: currentSpeaker?.name, text: inlineOs[1], index })
      continue
    }
    if (inlineVo?.[1]) {
      addCue(cues, { type: 'vo', speaker: currentSpeaker?.name, text: inlineVo[1], index })
      continue
    }

    // 中文说明：正式剧本最常见的是“角色（动作/VO/OS）：台词”同行格式。
    // 旧逻辑只识别角色名独占一行，导致整集对白覆盖检查形同虚设。
    const dialogueCandidate = line.replace(/^△\s*/u, '')
    const inlineSpeaker = dialogueCandidate.match(/^([^△\d\s][\p{L}\p{N}·]{0,15})(?:（([^）]+)）)?\s*[:：]\s*(.+)$/u)
    const speakerName = inlineSpeaker?.[1] ?? ''
    const actionLineDialogue = line.startsWith('△')
      ? /^(?:[\p{L}\p{N}·]{1,8}精灵|萤石|黑曜石|贝壳|冬眠|琥珀|水晶|手机|桃子)$/u.test(speakerName)
      : true
    if (inlineSpeaker?.[3] && actionLineDialogue && !/^(人物|地点|时间|场景|精灵图鉴)$/u.test(speakerName)) {
      const note = inlineSpeaker[2] ?? ''
      const type = note.includes('OS') ? 'os' : note.includes('VO') ? 'vo' : 'dialogue'
      addCue(cues, {
        type,
        speaker: speakerName,
        text: inlineSpeaker[3],
        index,
        speaker_note: note.replace(/(?:OS|VO)/giu, '').trim(),
      })
      currentSpeaker = undefined
      continue
    }

    if (isSpeakerLine(line)) {
      currentSpeaker = extractSpeaker(line)
      continue
    }
    if (line.startsWith('△')) continue
    if (!currentSpeaker) continue
    if (/^（[^）]+）$/.test(line)) continue
    addCue(cues, {
      type: currentSpeaker.mode,
      speaker: currentSpeaker.name,
      text: line,
      index,
      speaker_note: currentSpeaker.note,
    })
  }
  return cues
}

function cardPromptText(card: SeedanceAnalysisCard) {
  return normalizeCueText([card.title, card.description, card.prompt].join('\n'))
}

function cueCovered(cue: ScriptCue, cards: SeedanceAnalysisCard[]) {
  const needle = normalizeCueText(cue.text)
  if (!needle) return true
  return cards.some((card) => {
    const text = cardPromptText(card)
    if (!text.includes(needle)) return false
    if (!cue.speaker || cue.type === 'message') return true
    return text.includes(normalizeCueText(cue.speaker))
  })
}

function cueAudioLine(cue: ScriptCue) {
  const speaker = cue.speaker ? `${cue.speaker}` : ''
  if (cue.type === 'dialogue') return `角色对白（口型同步）：${speaker}「${cue.text}」`
  if (cue.type === 'vo') return `画外音VO（不要求角色张嘴）：${speaker}「${cue.text}」`
  return `旁白OS（画外音，不要求角色张嘴）：${speaker}「${cue.text}」`
}

function cueMinimumDurationSeconds(cue: Pick<ScriptCue, 'text' | 'type'>) {
  const text = String(cue.text ?? '').trim()
  const spokenCharacters = (text.match(/[\p{L}\p{N}]/gu) ?? []).length
  const pauseCount = (text.match(/[，。！？；…—]/gu) ?? []).length
  // 中文动画对白按约 4 字/秒估算，并给停顿、口型起落和剪辑各留少量余量。
  const speechSeconds = spokenCharacters / 4 + pauseCount * 0.18
  return Math.max(cue.type === 'message' ? 1.5 : 2, speechSeconds + 0.8)
}

function deterministicScriptDuration(script: string, cues = extractScriptCues(script)) {
  const spoken = cues.reduce((sum, cue) => sum + cueMinimumDurationSeconds(cue), 0)
  const actionLines = script.split(/\r?\n/).filter((line) => line.trim().startsWith('△')).length
  const sceneChanges = script.split(/\r?\n/).filter((line) => /^\s*\d{1,3}\s*[^\n]+/u.test(line)).length
  return Math.ceil(spoken + actionLines * 1.35 + Math.max(0, sceneChanges - 1) * 1.5)
}

function splitScriptPlanningSections(script: string) {
  const lines = script.split(/\r?\n/)
  const sections: Array<{ title: string; text: string; start: number }> = []
  let current: { title: string; lines: string[]; start: number } | undefined
  let offset = 0
  for (const rawLine of lines) {
    const line = rawLine.trim()
    const isSceneHeading = /^\d{1,3}\s*[^\n]*(?:日|夜|晨|清晨|黄昏|傍晚|午后)\s*(?:内|外|内\/外|外\/内)?(?:\s|$)/u.test(line)
    const isSpecialHeading = /^(?:精灵|人物|角色)图鉴[:：]?$/u.test(line)
    if (isSceneHeading || isSpecialHeading) {
      if (current?.lines.some((item) => item.trim())) {
        sections.push({ title: current.title, text: current.lines.join('\n').trim(), start: current.start })
      }
      current = { title: line, lines: [rawLine], start: offset }
    } else if (current) {
      current.lines.push(rawLine)
    }
    offset += rawLine.length + 1
  }
  if (current?.lines.some((item) => item.trim())) {
    sections.push({ title: current.title, text: current.lines.join('\n').trim(), start: current.start })
  }
  return sections.length ? sections : [{ title: '完整剧本', text: script, start: 0 }]
}

function shouldBreakCueGroup(sectionText: string, previous: ScriptCue | undefined, cue: ScriptCue, sectionStart = 0) {
  if (!previous) return false
  const from = Math.max(0, previous.index - sectionStart)
  const to = Math.max(0, cue.index - sectionStart)
  const between = sectionText.slice(from, to)
  if (/^\s*切\s*$/mu.test(between)) return true
  if (/^\s*\d{1,3}\s*[^\n]*(?:日|夜|晨|清晨|黄昏|傍晚|午后)\s*(?:内|外|内\/外|外\/内)?\s*$/mu.test(between)) return true
  if (/精灵图鉴[:：]?/u.test(between)) return true
  return false
}

function groupSectionCues(sectionText: string, cues: ScriptCue[], sectionStart = 0) {
  if (!cues.length) return [[] as ScriptCue[]]
  const groups: ScriptCue[][] = []
  let current: ScriptCue[] = []
  const flush = () => {
    if (current.length) groups.push(current)
    current = []
  }
  for (const cue of cues) {
    const previous = current[current.length - 1]
    const currentMinimum = current.reduce((sum, item) => sum + cueMinimumDurationSeconds(item), 0)
    const nextMinimum = currentMinimum + cueMinimumDurationSeconds(cue)
    const wouldExceed = Math.ceil(nextMinimum + 3) > 15
    const tooMany = current.length >= 3
    if (current.length && (wouldExceed || tooMany || shouldBreakCueGroup(sectionText, previous, cue, sectionStart))) flush()
    current.push(cue)
  }
  flush()
  return groups
}

function inferSectionSceneName(title: string, text: string) {
  const source = `${title}\n${text}`
  if (/广场/u.test(title)) return '宝石村广场'
  if (/小桥|村口/u.test(title)) return '宝石村小桥'
  if (/茶饮店/u.test(title)) return '茶饮店门口'
  if (/花店/u.test(title)) return '花店门口'
  if (/图鉴|卡牌/u.test(source)) return '图鉴空间'
  if (/茶饮店/u.test(source)) return '茶饮店门口'
  if (/花店|贝壳手串|贝壳皇冠|贝壳精灵/u.test(source)) return '花店门口'
  if (/小桥|村口/u.test(source)) return '宝石村小桥'
  if (/广场|摊位/u.test(source)) return '宝石村广场'
  return title.replace(/^\d+\s*/u, '').replace(/\s*(日|夜|内|外).*$/u, '').trim() || '场景'
}

function inferPropsFromText(text: string) {
  const props = ['手机', '琉璃珠', '荧光石胸针', '水晶球', '贝壳手串', '碎钻发绳', '木牌', '凳子', '枯叶', '奶茶', '贝壳皇冠', '碎钻项链', '手绘招牌', '故事小卡片', '珍珠耳环']
  return props.filter((prop) => text.includes(prop))
}

function nearbyActionText(sectionText: string, cue: ScriptCue, sectionStart = 0) {
  const relativeIndex = Math.max(0, cue.index - sectionStart)
  const before = sectionText.slice(0, relativeIndex).split(/\r?\n/).reverse()
  const line = before.find((item) => item.trim().startsWith('△'))
  return line?.replace(/^△/u, '').trim() || ''
}

interface CueFactAnchor {
  visible_characters: string[]
  voice_only_speakers: string[]
  required_actions: string[]
  source_action: string
}

function sectionDeclaredCharacters(sectionText: string) {
  const declared = sectionText.match(/人物\s*[:：]\s*([^\n]+)/u)?.[1] ?? ''
  return Array.from(new Set([
    ...declared.split(/[、，,和及\s]+/u),
    ...(sectionText.match(/[\p{L}\p{N}·]+精灵/gu) ?? []),
  ].map((name) => name.trim()).filter(Boolean)))
}

function canonicalSectionRole(name: string | undefined, declaredCharacters: string[]) {
  const normalized = normalizeRoleName(name)
  if (!normalized) return ''
  return declaredCharacters.find((candidate) => normalizeRoleName(candidate) === normalized) || name?.trim() || ''
}

function rolesMentionedInText(text: string, declaredCharacters: string[]) {
  const normalizedText = normalizeName(text)
  return declaredCharacters.filter((name) => {
    const full = normalizeName(name)
    const role = normalizeRoleName(name)
    return (full && normalizedText.includes(full)) || (role.length >= 2 && normalizedText.includes(role))
  })
}

function cueFactAnchor(sectionText: string, group: ScriptCue[], sectionStart = 0, isSpecial = false): CueFactAnchor {
  const declaredCharacters = sectionDeclaredCharacters(sectionText)
  const sourceActions = group.map((cue) => nearbyActionText(sectionText, cue, sectionStart)).filter(Boolean)
  const requiredActions = group.flatMap(requiredCueActions)
  const factText = [...sourceActions, ...requiredActions].join('\n')
  const voiceOnlySpeakers = group
    .filter((cue) => cue.type !== 'dialogue')
    .map((cue) => canonicalSectionRole(cue.speaker, declaredCharacters))
    .filter(Boolean)
  const visibleSpeakers = group
    .filter((cue) => cue.type === 'dialogue')
    .map((cue) => canonicalSectionRole(cue.speaker, declaredCharacters))
    .filter(Boolean)
  const visibleCharacters = Array.from(new Set([
    ...visibleSpeakers,
    ...rolesMentionedInText(factText, declaredCharacters),
    ...(isSpecial ? rolesMentionedInText(sectionText.split(/\r?\n/).filter((line) => line.trim().startsWith('△')).join('\n'), declaredCharacters) : []),
  ])).filter((name) => !voiceOnlySpeakers.some((speaker) => normalizeRoleName(speaker) === normalizeRoleName(name)))
  return {
    visible_characters: visibleCharacters,
    voice_only_speakers: Array.from(new Set(voiceOnlySpeakers)),
    required_actions: Array.from(new Set(requiredActions)),
    source_action: sourceActions[0] || '',
  }
}

function deterministicSeedanceAnalysis(script: string): { analysis: SeedanceAnalysis; workflow: SeedanceWorkflowResult } {
  const cues = extractScriptCues(script)
  const sections = splitScriptPlanningSections(script)
  const cards: SeedanceAnalysisCard[] = []
  const sequences: SeedanceWorkflowSequence[] = []
  let cueCursor = 0
  for (const [sectionIndex, section] of sections.entries()) {
    const nextStart = sections[sectionIndex + 1]?.start ?? script.length + 1
    const sectionCues = cues.filter((cue) => cue.index >= section.start && cue.index < nextStart)
    const sceneName = inferSectionSceneName(section.title, section.text)
    const props = inferPropsFromText(section.text)
    const isSpecial = /图鉴|卡牌/u.test(section.title + section.text)
    const actionLines = section.text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith('△'))
    const cueGroups = groupSectionCues(section.text, sectionCues, section.start)
    for (const group of cueGroups) {
      const cue = group[0]
      const id = `SEQ${String(cards.length + 1).padStart(2, '0')}`
      const action = cue ? nearbyActionText(section.text, cue, section.start) : (actionLines[0]?.replace(/^△/u, '').trim() || section.title)
      const factAnchor = cueFactAnchor(section.text, group, section.start, isSpecial)
      const localSceneName = inferSectionSceneName(section.title, [action, cue?.text].filter(Boolean).join('\n'))
      const duration = Math.min(15, Math.max(5, Math.ceil((group.reduce((sum, item) => sum + cueMinimumDurationSeconds(item), 0) || 4) + 2)))
      const speaker = cue?.speaker ?? ''
      const speakers = Array.from(new Set(group.map((item) => item.speaker).filter(Boolean))) as string[]
      const characters = factAnchor.visible_characters
      const dialogueLines = group.map(cueAudioLine)
      const prompt = cleanSeedanceVisiblePrompt([
        '【视觉风格】',
        '- 类型：三维动画风格，国产少儿奇幻冒险动画质感，明亮梦幻，角色有体积感，柔和全局光照。',
        '- 世界观：精灵角色默认悬浮、漂浮、滑行、绕飞，身体外轮廓带自然克制的轻微灵力外发光。',
        '',
        '【资产引用】',
        '- 根据卡槽自动绑定本段需要的人物、场景和道具资产。',
        '',
        '【连续性承接】',
        `本段发生在${localSceneName}。${action || '承接剧本当前段落的表演状态。'}`,
        factAnchor.required_actions.length ? `原文规定动作：${factAnchor.required_actions.join('；')}。` : '',
        '',
        `【镜头列表】（共 2 个镜头，总时长 ${duration} 秒）`,
        `镜头1（0-${Math.max(2, Math.floor(duration / 2))}秒） 中景 平视·轻微推进 — 在${localSceneName}建立当前表演关系。${action || '角色按剧本行动，表情和身体节奏清楚。'}`,
        `镜头2（${Math.max(2, Math.floor(duration / 2))}-${duration}秒） 近景/特写 平视·固定 — 聚焦${speaker || '主要角色'}的表情变化和关键动作，保留情绪停顿。`,
        ...dialogueLines.map((line) => `        ${line}`),
        '',
        '【声音总设计】',
        '无背景音乐，以环境音、动作音、轻微魔法音效为主。对白与旁白按镜头分项保留，不在此重复。',
        '',
        '【禁止项】',
        '禁止非剧情需要的文字、字幕、水印、Logo、角标；画面不新增剧情、不改变角色关系。',
        '',
        '【强制声明】',
        '画面仅包含剧情所需内容；所有对白/OS/VO 按剧本原文保留。',
      ].join('\n'))
      cards.push({
        title: id,
        description: `${isSpecial ? '精灵图鉴' : action || section.title}${group.length ? `｜${speakers.join('、') || '声音'}${group.length > 1 ? `等${group.length}句` : (cue?.type === 'dialogue' ? '对白' : cue?.type.toUpperCase())}` : ''}`,
        prompt,
        duration,
        character_names: characters,
        scene_names: isSpecial ? [] : [localSceneName],
        prop_names: props,
      })
      sequences.push({
        sequence_id: id,
        included_shots: [`SH${String(++cueCursor).padStart(2, '0')}`],
        duration_seconds: duration,
        scene_id: `S${sectionIndex + 1}`,
        sequence_function: action || section.title,
        seedance_prompt: prompt,
        source_cues: group.map((cue) => cue.id),
        reference_pack: {},
        continuity_state: isSpecial
          ? { scene_continuity_id: `${id}_ui`, is_non_physical_scene: true, characters_present: [], characters_enter: [], characters_exit: [], characters_offscreen: [], character_states: [] }
          : undefined,
      })
    }
  }
  const workflow: SeedanceWorkflowResult = {
    sequences,
    sequence_count: sequences.length,
    source_cues: cues.map((cue, index) => ({
      cue_id: cue.id,
      speaker: cue.speaker,
      type: cue.type,
      text: cue.text,
      speaker_note: cue.speaker_note,
      stage_directions: cue.stage_directions,
      source_order: index + 1,
      source_index: cue.index,
    })),
    estimated_total_duration_seconds: cards.reduce((sum, card) => sum + card.duration, 0),
    duration_style: 'deterministic_planning',
    duration_reason: '由本地剧本解析器按对白自然时长、场次和图鉴段落确定性拆分。',
    required_special_sections: /精灵图鉴[:：]/u.test(script) ? ['精灵图鉴'] : [],
  }
  return { analysis: { cards }, workflow }
}

function chooseCueCardIndex(cue: ScriptCue, scriptLength: number, cards: SeedanceAnalysisCard[]) {
  const needle = normalizeCueText(cue.text)
  if (needle.length >= 4) {
    const found = cards.findIndex((card) => cardPromptText(card).includes(needle))
    if (found >= 0) return found
  }
  const baseNeedle = normalizeCueText(cue.text.replace(/[（(].*$/, ''))
  if (baseNeedle.length >= 4 && baseNeedle.length <= 8) {
    const found = cards.findIndex((card) => cardPromptText(card).includes(baseNeedle))
    if (found >= 0) return found
  }
  const cardCount = cards.length
  if (cardCount <= 1 || scriptLength <= 0) return 0
  const ratio = Math.min(0.999, Math.max(0, cue.index / scriptLength))
  return Math.min(cardCount - 1, Math.max(0, Math.floor(ratio * cardCount)))
}

export function applyCueCoveragePatch(script: string, analysis: SeedanceAnalysis) {
  const cues = extractScriptCues(script)
  const cards = analysis.cards.map((card) => ({
    ...card,
    prompt: cleanSeedanceVisiblePrompt(card.prompt),
  }))
  const missing = cues.filter((cue) => !cueCovered(cue, cards))
  if (!missing.length) {
    return {
      analysis: { cards },
      audit: { total_cues: cues.length, missing_before_patch: [], patched_count: 0 },
    }
  }

  const byCard = new Map<number, ScriptCue[]>()
  for (const cue of missing) {
    const index = chooseCueCardIndex(cue, script.length, cards)
    byCard.set(index, [...(byCard.get(index) ?? []), cue])
  }
  for (const [index, cardCues] of byCard.entries()) {
    const lines = [
      '',
      '【剧情信息补充】',
      '以下内容来自剧本原文，因为画面禁止出现可读文字，必须通过声音完整保留：',
      ...cardCues.map((cue) => `- ${cueAudioLine(cue)}`),
    ]
    cards[index].prompt = cleanSeedanceVisiblePrompt([cards[index].prompt, ...lines].join('\n'))
  }
  return {
    analysis: { cards },
    audit: {
      total_cues: cues.length,
      missing_before_patch: missing,
      patched_count: missing.length,
    },
  }
}

function entityNames(entity: AssetEntityDetail) {
  return [
    entity.display_name,
    ...entity.aliases.map((alias) => alias.alias),
  ].map(normalizeName).filter(Boolean)
}

function entityExplicitNames(entity: AssetEntityDetail) {
  return [
    entity.display_name,
    ...entity.aliases.map((alias) => alias.alias),
  ].flatMap((name) => [normalizeName(name), normalizeRoleName(name)]).filter(Boolean)
}

function extractAssetMentions(prompt: string) {
  const mentions = new Set<string>()
  const regex = /@([\p{L}\p{N}_\-·]+(?:[\p{L}\p{N}_\-·]*)?)/gu
  let match: RegExpExecArray | null
  while ((match = regex.exec(prompt)) !== null) {
    const value = match[1]?.trim()
    if (value && !value.toLowerCase().startsWith('image') && !/^图片\d+$/u.test(value)) mentions.add(value)
  }
  return Array.from(mentions)
}

function textBeforeFirstQuote(value: string) {
  const quoteCodes = new Set([0x300c, 0x300d, 0x201c, 0x201d, 0x22])
  const chars = Array.from(value)
  const index = chars.findIndex((char) => quoteCodes.has(char.codePointAt(0) ?? 0))
  return index >= 0 ? value.slice(0, index) : value
}

function hasQuoteContent(value: string) {
  return Array.from(value).some((char) => {
    const code = char.codePointAt(0)
    return code === 0x300c || code === 0x201c || code === 0x22
  })
}

function extractAudioSpeakers(prompt: string, availableNames: string[]) {
  const speakers = new Set<string>()
  const sortedNames = availableNames
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  let hasAmbiguousCue = false
  let hasAudioCue = false

  for (const rawLine of String(prompt ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!/角色对白|旁白OS|画外音VO|内心独白|的声音/.test(line)) continue
    hasAudioCue = true
    const speakerZone = textBeforeFirstQuote(line)
    const beforeCount = speakers.size
    for (const name of sortedNames) {
      if (speakerZone.includes(name)) speakers.add(name)
    }
    if (/角色对白|旁白OS|画外音VO/.test(line) && hasQuoteContent(line) && speakers.size === beforeCount) {
      hasAmbiguousCue = true
    }
  }

  return { speakers: Array.from(speakers), hasAmbiguousCue, hasAudioCue }
}

function contextText(card: Pick<SeedanceCard, 'title' | 'description' | 'prompt' | 'character_names' | 'scene_names' | 'prop_names'>) {
  return normalizeName([
    card.title,
    card.description,
    card.prompt,
    ...card.character_names,
    ...card.scene_names,
    ...card.prop_names,
  ].join(' '))
}

function scoreEntity(entity: AssetEntityDetail, context: string, explicitNames: string[], allowContextMatch = true) {
  const explicit = explicitNames.flatMap((name) => [normalizeName(name), normalizeRoleName(name)]).filter(Boolean)
  let score = 0
  for (const name of entityExplicitNames(entity)) {
    if (!name || name.length < 2) continue
    if (explicit.some((item) => item === name)) score = Math.max(score, 100)
  }
  if (allowContextMatch) {
    for (const name of entityNames(entity)) {
      if (!name || name.length < 2) continue
      else if (context.includes(name)) score = Math.max(score, 72)
    }
  }
  return score
}

function scoreAudioEntity(entity: AssetEntityDetail, speakerNames: string[]) {
  const explicit = speakerNames.map(normalizeName).filter(Boolean)
  for (const name of entityNames(entity)) {
    if (!name || name.length < 2) continue
    if (explicit.some((item) => item === name || item.includes(name) || name.includes(item))) return 100
  }
  return 0
}

function preferredImageFile(entity: AssetEntityDetail) {
  const usable = entity.files.filter((file) => file.file_type === 'image' && file.status !== 'deprecated')
  return usable.find((file) => file.status === 'approved' && file.variant_id === entity.default_variant_id)
    ?? usable.find((file) => file.status === 'approved')
    ?? usable[0]
}

function preferredAudioFile(entity: AssetEntityDetail) {
  const usable = entity.files.filter((file) => file.file_type === 'audio' && file.status !== 'deprecated')
  return usable.find((file) => file.status === 'approved' && file.variant_id === entity.default_variant_id)
    ?? usable.find((file) => file.status === 'approved')
    ?? usable[0]
}

function bindingForEntity(entity: AssetEntityDetail): SeedanceAssetBinding | undefined {
  const file = entity.type === 'audio' ? preferredAudioFile(entity) : preferredImageFile(entity)
  if (!file) return undefined
  if (entity.type !== 'character' && entity.type !== 'scene' && entity.type !== 'prop' && entity.type !== 'audio') return undefined
  return {
    file_id: file.id,
    entity_id: entity.id,
    name: entity.display_name,
    type: entity.type,
    public_url: file.public_url,
  }
}

function hasCommunicationCard(prompt: string) {
  return /通讯卡|精灵通讯器/.test(prompt)
}

function communicationDeviceDirective(script: string) {
  const hasExplicitCommunicationCard = /通讯卡|精灵通讯器/.test(script)
  const hasExplicitPhone = /手机|智能手机/.test(script)
  if (hasExplicitCommunicationCard && hasExplicitPhone) {
    return '【通讯道具判定：原句逐处保留】原剧本同时出现“手机”和“通讯卡/精灵通讯器”。必须按原剧本每一处的具体道具名称分别保留：手机仍是手机，通讯卡仍是通讯卡，二者不得互相替换或共用资产。通讯卡世界观和表现规则只适用于原剧本明确写通讯卡/精灵通讯器的镜头。'
  }
  if (hasExplicitCommunicationCard) {
    return '【通讯道具判定】原剧本明确出现“通讯卡/精灵通讯器”，本次启用通讯卡世界观和表现规则。'
  }
  if (hasExplicitPhone) {
    return '【通讯道具判定：原剧本优先】原剧本明确写的是“手机”。必须保留手机及其操作，不得替换、改写或资产映射为通讯卡/精灵通讯器；不得因为资产库存在通讯卡就选用通讯卡。'
  }
  return '【通讯道具判定：不得新增】原剧本没有明确出现通讯卡/精灵通讯器，不得自行新增、推断或绑定通讯卡资产。'
}

function extractSeedanceReferenceRule(text: string | undefined) {
  const value = text?.trim()
  if (!value) return ''
  const markerMatch = value.match(/【Seedance参考规则】([\s\S]*?)(?=\n【|$)/u)
  if (!markerMatch?.[1]) return ''
  return markerMatch[1]
    .split(/\r?\n/u)
    .map((line) => line.replace(/^[-*•\d.、\s]+/u, '').trim())
    .filter(Boolean)
    .join('；')
}

function assetReferenceRule(binding: SeedanceAssetBinding) {
  const entity = getAssetEntity(binding.entity_id)
  const file = getAssetFile(binding.file_id)
  const explicitRule = [
    extractSeedanceReferenceRule(entity?.description),
    extractSeedanceReferenceRule(file?.note),
  ].filter(Boolean).join('；')
  if (explicitRule) return explicitRule
  return ''
}

function buildAssetReferenceLine(binding: SeedanceAssetBinding, index: number) {
  const rule = assetReferenceRule(binding)
  const ruleText = rule ? ` 资产参考规则：${rule}` : ''
  if (binding.type === 'character') {
    return `@Image ${index + 1} 作为“${binding.name}”的人物形象参考：锁定角色身份、发型、服装、身体比例、外轮廓轻微灵力发光，不改变角色设计。${ruleText}`
  }
  if (binding.type === 'scene') {
    return `@Image ${index + 1} 作为“${binding.name}”的场景空间参考：锁定空间布局、主要陈设、背景光影和光源方向，生成视频时背景不得漂移、变老、换地点。${ruleText}`
  }
  if (binding.type === 'reference') {
    return `@Image ${index + 1} 作为“${binding.name}”的参考图/关键帧：只参考画面连续性、构图、光影或首帧关系，不新增无关背景。${ruleText}`
  }
  const cardRule = binding.name.includes('通讯卡')
    ? '；生成时必须表现为悬浮在角色单手前方约 10-20cm 的手掌大小魔法卡片，角色只能用指尖灵力连接输入信息，手掌和手指不得接触卡片，不手持、不双手捧、不贴胸、不点按、不滑动、不显示任何文字'
    : ''
  return `@Image ${index + 1} 作为“${binding.name}”的道具外观参考：锁定外形、比例和材质，不改变用途${cardRule}。${ruleText}`
}

function assetReferenceTypeLabel(type: SeedanceAssetBinding['type']) {
  if (type === 'character') return '角色资产图'
  if (type === 'scene') return '场景资产图'
  if (type === 'prop') return '道具资产图'
  if (type === 'reference') return '参考图'
  return '资产图'
}

function writeVisibleAssetReferencesToPrompt(prompt: string, bindings: SeedanceAssetBinding[]) {
  const imageBindings = bindings.filter((binding) => binding.type !== 'audio' && binding.public_url)
  if (!imageBindings.length) return prompt
  const ordered = referencedImageBindingsByPrompt(prompt, imageBindings)
  const lines = ordered.map((binding, index) => (
    `- @图片${index + 1} = ${binding.name}${assetReferenceTypeLabel(binding.type)}`
  ))
  const section = `【资产引用】\n${lines.join('\n')}`
  if (/【资产引用】[\s\S]*?(?=\n【|$)/u.test(prompt)) {
    return cleanSeedanceVisiblePrompt(prompt.replace(/【资产引用】[\s\S]*?(?=\n【|$)/u, section))
  }
  return cleanSeedanceVisiblePrompt(`${section}\n\n${prompt}`)
}

function normalizeCommunicationCardPrompt(prompt: string) {
  if (!hasCommunicationCard(prompt)) return prompt
  return prompt
    .replace(/(?:双手|两手)?捧着(?:参考\s*)?(@(?:Image|图片)\s*\d+\s*的)?通讯卡/g, '让通讯卡悬浮在单手前方')
    .replace(/(?:手里)?拿着(?:参考\s*)?(@(?:Image|图片)\s*\d+\s*的)?通讯卡/g, '让通讯卡悬浮在单手前方')
    .replace(/(?:手里|手上|手中|手)?拿着(?:参考\s*)?(@(?:Image|图片)\s*\d+\s*的)?卡片/g, '让通讯卡悬浮在单手前方')
    .replace(/(?:双手|两手)?捧着(?:参考\s*)?(@(?:Image|图片)\s*\d+\s*的)?卡片/g, '让通讯卡悬浮在单手前方')
    .replace(/把通讯卡(?:（[^）]*）)?贴在胸前/g, '让通讯卡悬浮在胸前与单手之间')
    .replace(/把通讯卡[^。\n]*?拉近到胸前约?\d+\s*cm处?/g, '让通讯卡悬浮在单手前方约15cm处')
    .replace(/通讯卡悬浮在([^，。\n]*?)胸前/g, '通讯卡悬浮在$1单手前方约15cm处')
    .replace(/悬浮在冰麒麟胸前/g, '悬浮在冰麒麟单手前方约15cm处')
    .replace(/通讯卡在冰麒麟怀里震动/g, '通讯卡悬浮在冰麒麟胸前与单手之间震动')
    .replace(/把通讯卡捂进怀里/g, '让通讯卡贴近胸前悬浮')
    .replace(/通讯卡[^，。\n]*与单手之间/g, '通讯卡悬浮在单手前方约15cm处')
    .replace(/从胸前一点点挪开/g, '在指尖灵力牵引下从身体前方缓缓移到单手前方约15cm处')
    .replace(/盯着通讯卡屏幕/g, '望向面前悬浮通讯卡的抽象光纹')
    .replace(/通讯卡屏幕/g, '悬浮通讯卡表面')
    .replace(/(?:通讯卡|卡片)(?:的)?屏幕显示[^。\n]*(?:。|$)/g, '卡片表面泛起抽象光纹，不出现任何文字。')
    .replace(/(?:通讯卡|卡片)(?:的)?对话框显示[^。\n]*(?:。|$)/g, '卡片边缘泛起轻微灵光，不出现对话框或文字。')
    .replace(/(?:通讯卡|卡片)(?:的)?输入栏里?[^。\n]*(?:。|$)/g, '卡片表面只有流光和能量反应，不出现输入栏或文字。')
    .replace(/慢慢打出一行字[「“][^」”]+[」”]/g, '用指尖灵力完成最后一条邀请消息')
    .replace(/(?:屏幕|卡片|通讯卡)[^。\n]{0,24}[「“][^」”]+[」”]/g, '悬浮通讯卡表面只有抽象光纹，具体消息内容通过旁白OS念出')
    .replace(/(?:屏幕|卡片表面)?亮着，一条新消息静静躺在对话框里[^。\n]*(?:。|$)/g, '悬浮通讯卡表面泛起梅花形灵光，表示收到新消息，但不出现对话框或文字。')
    .replace(/发送人[:：][^。；;\n]+/g, '发送者身份用梅花形灵光暗示')
    .replace(/文字清晰可读/g, '没有任何可读文字')
    .replace(/(?:通讯卡|卡片)(?:的)?(?:发送按钮|确认按钮|输入按钮)/g, '悬浮卡片的灵力光点')
    .replace(/(?:用)?手指(?:点击|点按|按下|滑动|触摸)(?:通讯卡|卡片)(?:屏幕)?/g, '用指尖闪电状灵力连接悬浮通讯卡输入')
    .replace(/(?:通讯卡|卡片)(?:屏幕)?(?:被)?(?:触摸|点按|点击|滑动|按键|打字)/g, '悬浮通讯卡通过指尖闪电状灵力输入')
}

function normalizeAudioCuePrompt(prompt: string) {
  return prompt
    .replace(/通讯消息旁白OS\s*([A-Za-z0-9_-]+)?（画外音念出风铃草说的话）：/g, '角色对白（口型同步）：风铃草')
    .replace(/通讯消息旁白OS\s*([A-Za-z0-9_-]+)?（画外音念出[^）]*说的话）：/g, '角色对白（口型同步）：')
    .replace(/通讯消息旁白OS\s*([A-Za-z0-9_-]+)?（画外音[^）]*）：/g, '旁白OS（画外音，不要求角色张嘴）：')
    .replace(/角色对白（口型同步）：([^「\n]+?)（OS）/g, '旁白OS（画外音，不要求角色张嘴）：$1')
    .replace(/角色对白（口型同步）：([^「\n]+?)（VO）/g, '画外音VO（不要求角色张嘴）：$1')
    .replace(/角色对白（口型同步）([^「\n]+?)（OS）：/g, '旁白OS（画外音，不要求角色张嘴）：$1：')
    .replace(/角色对白（口型同步）([^「\n]+?)（VO）：/g, '画外音VO（不要求角色张嘴）：$1：')
    .replace(/角色对白（口型同步）([^「\n]+?)（OS）/g, '旁白OS（画外音，不要求角色张嘴）：$1')
    .replace(/角色对白（口型同步）([^「\n]+?)（VO）/g, '画外音VO（不要求角色张嘴）：$1')
    .replace(/角色对白\s*([^「\n]+?)（OS，不要求角色张嘴）/g, '旁白OS（画外音，不要求角色张嘴）：$1')
    .replace(/角色对白\s*([^「\n]+?)（VO，不要求角色张嘴）/g, '画外音VO（不要求角色张嘴）：$1')
    .replace(/角色对白（口型同步）：([^「\n]+?)（画外音）/g, '画外音VO（不要求角色张嘴）：$1')
}

export function stripSeedancePromptGuards(prompt: string) {
  return prompt
    .replace(/\n*【Seedance2\.0 最终生成守门规则】[\s\S]*$/u, '')
    .replace(/\n*【Seedance2\.0 通讯卡守门规则】[\s\S]*$/u, '')
    .replace(/\n*【星卡梦少女基础世界观补充】[\s\S]*$/u, '')
    .replace(/\n*【星卡梦少女世界观补充：精灵通讯卡】[\s\S]*$/u, '')
    .replace(/\n*【通讯卡专项执行】[\s\S]*$/u, '')
    .trim()
}

export function cleanSeedanceVisiblePrompt(prompt: string) {
  return stripInternalCueCoverageLines(normalizeAudioCuePrompt(normalizeCommunicationCardPrompt(stripSeedancePromptGuards(prompt))))
}

function stripInternalCueCoverageLines(prompt: string) {
  return prompt
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim()
      if (/^cue_coverage\s*:/i.test(trimmed)) return false
      if (/^cue_\d+(?:_part\d+)?(?:\s*,\s*cue_\d+(?:_part\d+)?)*$/i.test(trimmed)) return false
      return true
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function normalizeSoundDesignSection(prompt: string) {
  const match = prompt.match(/【声音总设计】([\s\S]*?)(?=\n【|$)/u)
  if (!match) return prompt
  const body = match[1]?.trim() ?? ''
  if (!body || !/角色对白|旁白OS|通讯消息旁白OS|画外音VO/u.test(body)) return prompt

  const hasMagicCue = /灵力|魔法|电流|冰晶|能量|悬浮|发光/u.test(prompt)
  const hasBreathCue = /呼吸|叹气|停顿|抽泣/u.test(prompt)
  const summary = [
    '无背景音乐，以环境音、动作音为主。',
    hasMagicCue ? '保留轻微魔法与灵力音效，声音服务情绪变化。' : '保留必要环境氛围与动作细节，声音服务情绪变化。',
    hasBreathCue ? '呼吸、停顿、叹气等细节要清晰，但不要抢对白。' : '整体声音层次轻一点，不要抢对白和表演。',
  ].join('')
  return cleanSeedanceVisiblePrompt(
    prompt.replace(/【声音总设计】[\s\S]*?(?=\n【|$)/u, `【声音总设计】\n${summary}`)
  )
}

export function strengthenSeedancePrompt(prompt: string) {
  const normalizedPrompt = normalizeSoundDesignSection(cleanSeedanceVisiblePrompt(prompt))
  const sections = [normalizedPrompt]
  if (!normalizedPrompt.includes('【Seedance2.0 最终生成守门规则】')) {
    sections.push(SEEDANCE_FINAL_PROMPT_GUARD)
  }
  if (!normalizedPrompt.includes('【星卡梦少女基础世界观补充】')) {
    sections.push(BASE_FAIRY_WORLD_RULES)
  }
  if (hasCommunicationCard(normalizedPrompt)) {
    if (!normalizedPrompt.includes('【Seedance2.0 通讯卡守门规则】')) {
      sections.push(SEEDANCE_COMMUNICATION_CARD_GUARD)
    }
    if (!normalizedPrompt.includes('【星卡梦少女世界观补充：精灵通讯卡】')) {
      sections.push(COMMUNICATION_CARD_WORLD_RULES)
    }
  }
  if (hasCommunicationCard(normalizedPrompt) && !normalizedPrompt.includes('【通讯卡专项执行】')) {
    sections.push([
      '【通讯卡专项执行】',
      '凡是镜头中出现通讯卡：通讯卡始终悬浮在角色单手前方约 10-20cm，大小等于角色单只手掌；角色只能用指尖闪电状灵力连接卡片输入或发送消息。',
      '手指灵力连接只表示输入信息或发送信息，手掌和手指不得接触卡片；禁止写成拿着、捧着、托住、贴在胸前、低头玩手机、触摸屏幕、点按、滑动、按键、按钮输入、输入框、对话框、屏幕文字、字幕或任何可读文字。',
      '消息内容只在声音里用旁白OS表达，画面只展示角色面部表情、眼神停顿、呼吸、手指动作和灵力反应。',
    ].join('\n'))
  }
  return sections.filter(Boolean).join('\n\n')
}

function sequenceCueIds(sequence: SeedanceWorkflowSequence) {
  return (sequence.source_cues ?? [])
    .map((item) => typeof item === 'string' ? item : String(item?.cue_id ?? item?.id ?? ''))
    .filter(Boolean)
}

function sequenceCuesFromIds(sequence: SeedanceWorkflowSequence, cueMap: Map<string, ScriptCue>) {
  return sequenceCueIds(sequence)
    .map((id) => cueMap.get(id))
    .filter((cue): cue is ScriptCue => Boolean(cue))
}

function appendMandatoryCueLines(prompt: string, cues: ScriptCue[]) {
  const missingLines = cues
    .filter((cue) => !normalizeCueText(prompt).includes(normalizeCueText(cue.text)))
    .map((cue) => `- ${cue.id}: ${cueAudioLine(cue)}`)
  const parts = [
    prompt.trim(),
    '',
    missingLines.length ? '【原文声音保留】' : '',
    ...missingLines,
  ].filter(Boolean)
  return cleanSeedanceVisiblePrompt(parts.join('\n'))
}

function splitCueTextForSeedance(cue: ScriptCue) {
  const text = cue.text.trim()
  if (cueMinimumDurationSeconds(cue) <= 14.5) return [text]
  const pieces = text
    .split(/(?<=[。！？!?……])/u)
    .map((item) => item.trim())
    .filter(Boolean)
  const chunks: string[] = []
  let current = ''
  for (const piece of pieces.length ? pieces : Array.from(text.match(/.{1,32}/gu) ?? [text])) {
    const next = `${current}${piece}`.trim()
    if (current && next.length > 34) {
      chunks.push(current)
      current = piece
    } else {
      current = next
    }
  }
  if (current) chunks.push(current)
  return chunks.length ? chunks : [text]
}

function rebuildSegmentIds(cards: SeedanceAnalysisCard[], sequences: SeedanceWorkflowSequence[]) {
  for (let index = 0; index < cards.length; index += 1) {
    const id = `SEQ${String(index + 1).padStart(2, '0')}`
    cards[index].title = id
    sequences[index].sequence_id = id
    sequences[index].included_shots = [`SH${String(index + 1).padStart(2, '0')}`]
  }
}

function expandLongCueSkeleton(skeleton: { analysis: SeedanceAnalysis; workflow: SeedanceWorkflowResult }) {
  const cueRecords = workflowCueRecords(skeleton.workflow) as ScriptCue[]
  const cueMap = new Map(cueRecords.map((cue) => [cue.id, cue]))
  const cards: SeedanceAnalysisCard[] = []
  const sequences: SeedanceWorkflowSequence[] = []
  const expandedCues: ScriptCue[] = []

  for (const [index, card] of skeleton.analysis.cards.entries()) {
    const sequence = skeleton.workflow.sequences?.[index]
    const sequenceCues = sequence ? sequenceCuesFromIds(sequence, cueMap) : []
    if (sequence && sequenceCues.length === 1) {
      const cue = sequenceCues[0]
      const chunks = splitCueTextForSeedance(cue)
      if (chunks.length > 1) {
        chunks.forEach((chunk, chunkIndex) => {
          const partCue: ScriptCue = {
            ...cue,
            id: `${cue.id}_part${chunkIndex + 1}`,
            text: chunk,
            speaker_note: chunkIndex === 0 ? cue.speaker_note : undefined,
            stage_directions: chunkIndex === chunks.length - 1 ? cue.stage_directions : [],
          }
          const duration = Math.min(15, Math.max(5, Math.ceil(cueMinimumDurationSeconds(partCue) + 2)))
          expandedCues.push(partCue)
          cards.push({
            ...card,
            description: `${card.description}（${chunkIndex + 1}/${chunks.length}）`,
            duration,
            prompt: appendMandatoryCueLines(card.prompt, [partCue]),
          })
          sequences.push({
            ...sequence,
            duration_seconds: duration,
            source_cues: [partCue.id],
            seedance_prompt: appendMandatoryCueLines(String(sequence.seedance_prompt ?? card.prompt), [partCue]),
          })
        })
        continue
      }
    }
    cards.push({ ...card })
    sequences.push(sequence ? { ...sequence } : {})
    expandedCues.push(...sequenceCues)
  }

  rebuildSegmentIds(cards, sequences)
  return {
    analysis: { cards },
    workflow: {
      ...skeleton.workflow,
      sequences,
      sequence_count: sequences.length,
      source_cues: expandedCues.map((cue, index) => ({
        cue_id: cue.id,
        speaker: cue.speaker,
        type: cue.type,
        text: cue.text,
        speaker_note: cue.speaker_note,
        stage_directions: cue.stage_directions,
        source_order: index + 1,
        source_index: cue.index,
      })),
    },
  }
}

function ensureSegmentContinuityStates(sequences: SeedanceWorkflowSequence[], cards: SeedanceAnalysisCard[], cueMap: Map<string, ScriptCue>) {
  const genericRoles = new Set(['几个', '众', '游客', '村民', '人物', '精灵'])
  const concreteRoleNames = (names: string[]) => Array.from(new Set(
    names
      .map(normalizeRoleName)
      .filter((name) => name && !genericRoles.has(name) && name.length > 1)
  ))
  const sceneCharacters = new Map<string, Set<string>>()
  for (const [index, sequence] of sequences.entries()) {
    const prompt = String(sequence.seedance_prompt ?? '')
    if (sequence.continuity_state?.is_non_physical_scene || isNonPhysicalSceneSequence(sequence, prompt)) continue
    const sceneKey = String(sequence.scene_id || cards[index]?.scene_names?.[0] || `scene_${index + 1}`)
    const current = concreteRoleNames(cards[index]?.character_names ?? [])
    sceneCharacters.set(sceneKey, new Set([...(sceneCharacters.get(sceneKey) ?? []), ...current]))
  }
  const seenByScene = new Map<string, Set<string>>()
  return sequences.map((sequence, index) => {
    const prompt = String(sequence.seedance_prompt ?? '')
    if (sequence.continuity_state?.is_non_physical_scene || isNonPhysicalSceneSequence(sequence, prompt)) return sequence
    const sceneKey = String(sequence.scene_id || cards[index]?.scene_names?.[0] || `scene_${index + 1}`)
    const characters = Array.from(sceneCharacters.get(sceneKey) ?? new Set(concreteRoleNames(cards[index]?.character_names ?? [])))
    const shotsText = shotListSection(prompt)
    const cueSpeakers = sequenceCuesFromIds(sequence, cueMap).map((cue) => normalizeRoleName(cue.speaker ?? '')).filter(Boolean)
    const explicitCharacters = new Set(concreteRoleNames([
      ...cueSpeakers,
      ...(cards[index]?.character_names ?? []).filter((name) => shotsText.includes(name) || shotsText.includes(normalizeRoleName(name))),
    ]))
    const offscreen = characters.filter((character) => !explicitCharacters.has(character))
    const previousSeen = seenByScene.get(sceneKey) ?? new Set<string>()
    const entering = characters.filter((character) => !previousSeen.has(character))
    seenByScene.set(sceneKey, new Set([...previousSeen, ...characters]))
    return {
      ...sequence,
      continuity_state: {
        scene_continuity_id: sceneKey,
        characters_present: characters,
        characters_enter: entering,
        characters_exit: [],
        characters_offscreen: offscreen,
        character_states: characters.map((character) => ({
          character,
          opening_pose: '悬浮表演姿态',
          opening_position: '当前场景表演区',
          opening_facing: '面向主要对手或镜头',
          opening_props: [],
          closing_pose: '悬浮表演姿态',
          closing_position: '当前场景表演区',
          closing_facing: '面向主要对手或镜头',
          closing_props: [],
          transition_from_previous: previousSeen.has(character) ? '承接上一段末尾的悬浮位置和表演姿态继续动作。' : '本段按剧本进入当前表演关系。',
        })),
      },
    }
  })
}

function normalizeSegmentModelCards(value: unknown) {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  if (Array.isArray(source.cards)) return source.cards as Array<Record<string, unknown>>
  if (Array.isArray(source.sequences)) return source.sequences as Array<Record<string, unknown>>
  return numericKeyWorkflowItems(source)
}

function cardValueString(value: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const item = value[key]
    if (typeof item === 'string' && item.trim()) return item.trim()
  }
  return ''
}

function cardValueStringArray(value: Record<string, unknown>, keys: string[], fallback: string[] = []) {
  for (const key of keys) {
    const item = value[key]
    if (Array.isArray(item)) return item.map(String).map((text) => text.trim()).filter(Boolean)
  }
  return fallback
}

function stripAssetReferenceSection(prompt: string) {
  return prompt.replace(/【资产引用】[\s\S]*?(?=\n【|$)/u, '').trim()
}

function generatedPromptMentionsName(prompt: string, name: string) {
  const text = normalizeName(stripAssetReferenceSection(prompt))
  const normalized = normalizeName(name)
  if (normalized && text.includes(normalized)) return true
  const role = normalizeRoleName(name)
  if (!role || role.length < 2) return false
  const rawText = stripAssetReferenceSection(prompt)
  const escaped = role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`${escaped}(?:精灵|面前|身后|从|在|正|站|悬|飘|说|问|看|眼|脸|嘴|身体|手|握|抬|转|停|向|继续|忽然|维持|满意|自豪|凑近|侧脸|瞳孔)`, 'u').test(rawText)
}

function cleanGeneratedCardAssetNames(card: SeedanceAnalysisCard): SeedanceAnalysisCard {
  const promptText = stripAssetReferenceSection(`${card.description}\n${card.prompt}`)
  const isGuidebook = /精灵图鉴|图鉴空间|卡牌/.test(promptText)
  const genericCharacters = new Set(['几个精灵', '众精灵', '众', '游客', '村民', '人物'])
  return {
    ...card,
    character_names: (card.character_names ?? [])
      .filter((name) => !genericCharacters.has(name))
      .filter((name) => generatedPromptMentionsName(promptText, name)),
    scene_names: isGuidebook
      ? []
      : (card.scene_names ?? []).filter((name) => generatedPromptMentionsName(promptText, name)),
    prop_names: (card.prop_names ?? []).filter((name) => generatedPromptMentionsName(promptText, name)),
  }
}

function promptVisualBody(prompt: string) {
  return shotListSection(prompt)
    .split(/\r?\n/)
    .filter((line) => !/角色对白|旁白OS|画外音VO|通讯消息旁白OS/u.test(line))
    .join('\n')
}

function cardFactIssues(card: SeedanceAnalysisCard, cues: ScriptCue[], expectedCharacters: string[]) {
  const issues: string[] = []
  const visualBody = promptVisualBody(card.prompt)
  const normalizedVisual = normalizeCueText(visualBody)
  for (const character of expectedCharacters) {
    if (!generatedPromptMentionsName(visualBody, character)) issues.push(`缺少原文可见角色“${character}”`)
  }
  for (const cue of cues.filter((item) => item.type !== 'dialogue' && item.speaker)) {
    const speaker = String(cue.speaker)
    if (generatedPromptMentionsName(visualBody, speaker)) issues.push(`仅声音角色“${speaker}”被错误实体化`)
  }
  for (const action of cues.flatMap(requiredCueActions)) {
    const normalizedAction = normalizeCueText(action)
    if (normalizedAction && !normalizedVisual.includes(normalizedAction)) issues.push(`缺少原文规定动作“${action}”`)
    const spokenLines = card.prompt.split(/\r?\n/).filter((line) => /角色对白|旁白OS|画外音VO/u.test(line)).join('\n')
    if (normalizedAction && normalizeCueText(spokenLines).includes(normalizedAction)) issues.push(`原文动作“${action}”被错误写入声音内容`)
  }
  return Array.from(new Set(issues))
}

async function repairCardPromptFacts(input: {
  card: SeedanceAnalysisCard
  cues: ScriptCue[]
  expectedCharacters: string[]
  issues: string[]
}) {
  const response = await client.chat.completions.create({
    model: config.llm.seedanceModel,
    messages: [
      {
        role: 'system',
        content: [
          '你是动画分镜事实校对员。只修正输入提示词与剧本事实冲突的部分，不重新拆卡，不增加剧情。',
          '人物、动作对象、道具归属、声音来源优先级高于镜头美化。',
          '只返回 JSON：{"prompt":"修正后的完整六模块提示词"}。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          '【发现的问题】',
          ...input.issues.map((issue) => `- ${issue}`),
          '',
          `【必须可见角色】${input.expectedCharacters.join('、') || '无'}`,
          '【原文声音与动作事实】',
          JSON.stringify(input.cues.map((cue) => ({
            speaker: cue.speaker,
            type: cue.type,
            spoken_text: cue.text,
            speaker_note: cue.speaker_note,
            stage_directions: cue.stage_directions ?? [],
          })), null, 2),
          '',
          '【待修正提示词】',
          input.card.prompt,
          '',
          '修正规则：原文动作必须出现在画面描述中，不能进入引号或口型同步对白；VO/OS 说话人默认不实体出镜；保留原台词、时长、六模块和已有正确镜头内容。',
        ].join('\n'),
      },
    ],
    temperature: 0.1,
    max_tokens: 5000,
    thinking: { type: 'disabled' },
  } as any) as Awaited<ReturnType<typeof client.chat.completions.create>> & { choices: Array<{ message?: { content?: string | null } }> }
  const parsed = await parseSeedanceStepJson('Card fact repair', response.choices[0]?.message?.content ?? '') as Record<string, unknown>
  return typeof parsed.prompt === 'string' ? cleanSeedanceVisiblePrompt(parsed.prompt) : input.card.prompt
}

async function requestSegmentCardsWithLlm(input: {
  script: string
  sectionId: string
  sectionCards: SeedanceAnalysisCard[]
  sectionSequences: SeedanceWorkflowSequence[]
  sectionCues: ScriptCue[]
  assetList: string
}) {
  const response = await client.chat.completions.create({
    model: config.llm.seedanceModel,
    messages: [
      {
        role: 'system',
        content: [
          '你是动画导演和 Seedance 2.0 提示词设计师。',
          '你的任务不是重新拆剧本，而是在程序已经拆好的卡片骨架上做导演级提示词润色。',
          '必须保持输入里的卡片数量、顺序、title、duration、cue_id 覆盖关系，不允许删除、合并或新增卡片。',
          '输出只能是合法 JSON，不要 markdown。',
          PROJECT_SEEDANCE_WORKFLOW_RULES,
          SEEDANCE_FINAL_PROMPT_GUARD,
          communicationDeviceDirective(input.script),
        ].join('\n\n'),
      },
      {
        role: 'user',
        content: [
          `当前分段：${input.sectionId}`,
          '',
          '【可用资产名称】',
          input.assetList || '暂无资产',
          '',
          '【本分段原文 cue】',
          JSON.stringify(input.sectionCues.map((cue) => ({
            cue_id: cue.id,
            speaker: cue.speaker,
            type: cue.type,
            text: cue.text,
            speaker_note: cue.speaker_note,
            stage_directions: cue.stage_directions ?? [],
            visibility: cue.type === 'dialogue' ? '说话人可见或按原文动作安排' : '仅声音，除非原文动作明确要求出镜，否则不得实体化',
          })), null, 2),
          '',
          '【程序拆好的卡片骨架】',
          JSON.stringify(input.sectionCards.map((card, index) => ({
            title: card.title,
            description: card.description,
            duration: card.duration,
            character_names: card.character_names ?? [],
            scene_names: card.scene_names ?? [],
            prop_names: card.prop_names ?? [],
            source_cues: sequenceCueIds(input.sectionSequences[index]),
            base_prompt: card.prompt,
          })), null, 2),
          '',
          '请返回 JSON：',
          '{ "cards": [ { "title": "...", "description": "...", "prompt": "...", "duration": 8, "character_names": [], "scene_names": [], "prop_names": [] } ] }',
          '',
          '硬规则：',
          '1. cards 数量必须和输入完全一致，顺序必须完全一致。',
          '2. 每张卡 prompt 必须包含六模块：【视觉风格】【资产引用】【连续性承接】【镜头列表】【声音总设计】【禁止项】【强制声明】；至少包含前面六类核心信息。',
          '3. 【镜头列表】必须写清镜头1、镜头2，并带 0-? 秒时间码，总时长不得超过本卡 duration，duration 不得超过 15 秒。',
          '4. 每张卡必须保留对应 source_cues 的原文台词/OS/VO，不得改写、漏写或概括。',
          '4a. speaker_note 和 stage_directions 是原文硬事实，必须转成镜头中的画面动作，禁止删除、转移给别人或写进口型同步对白。',
          '4b. 输入卡片的 character_names 是程序根据原文确定的可见角色集合。不得用相似角色替换；VO/OS/message 的说话人默认只提供声音，不得因为其说话而实体出镜。',
          '5. 精灵角色默认悬浮、漂浮、滑行、绕飞，身体外轮廓有自然克制的轻微灵力边缘发光。',
          '6. 画面风格是国产少儿 3D 动画、电影级渲染、柔和全局光照、明亮梦幻，不要写实摄影。',
          '7. 资产引用只写本卡实际需要的角色/场景/道具名称，不要编造 @图片 编号；程序会自动绑定真实资产。',
        ].join('\n'),
      },
    ],
    temperature: 0.35,
    max_tokens: 9000,
    thinking: { type: 'disabled' },
  } as any) as Awaited<ReturnType<typeof client.chat.completions.create>> & { choices: Array<{ message?: { content?: string | null } }> }
  return normalizeSegmentModelCards(await parseSeedanceStepJson(`Segment prompt polish ${input.sectionId}`, response.choices[0]?.message?.content ?? ''))
}

async function analyzeSeedanceScriptSegmentedLlm(
  script: string,
  assetList: string,
  onProgress?: (progress: number, stage: string) => void
): Promise<{ analysis: SeedanceAnalysis; workflow: SeedanceWorkflowResult }> {
  const skeleton = expandLongCueSkeleton(deterministicSeedanceAnalysis(script))
  const cues = workflowCueRecords(skeleton.workflow) as ScriptCue[]
  const cueMap = new Map(cues.map((cue) => [cue.id, cue]))
  const cards = skeleton.analysis.cards.map((card) => ({ ...card }))
  const expectedCharactersByCard = skeleton.analysis.cards.map((card) => [...(card.character_names ?? [])])
  const sequences = (skeleton.workflow.sequences ?? []).map((sequence) => ({ ...sequence }))
  const sectionIds = Array.from(new Set(sequences.map((sequence) => String(sequence.scene_id ?? 'S1'))))

  for (const [sectionIndex, sectionId] of sectionIds.entries()) {
    const indexes = sequences
      .map((sequence, index) => String(sequence.scene_id ?? 'S1') === sectionId ? index : -1)
      .filter((index) => index >= 0)
    const sectionCues = indexes.flatMap((index) => sequenceCuesFromIds(sequences[index], cueMap))
    onProgress?.(
      18 + Math.round((sectionIndex / Math.max(sectionIds.length, 1)) * 54),
      `正在用 ${config.llm.seedanceModel} 分段分析 ${sectionIndex + 1}/${sectionIds.length}`
    )
    const modelCards = await requestSegmentCardsWithLlm({
      script,
      sectionId,
      sectionCards: indexes.map((index) => cards[index]),
      sectionSequences: indexes.map((index) => sequences[index]),
      sectionCues,
      assetList,
    })

    for (const [localIndex, cardIndex] of indexes.entries()) {
      const raw = modelCards[localIndex] ?? {}
      const sequenceCues = sequenceCuesFromIds(sequences[cardIndex], cueMap)
      const skeletonDuration = cards[cardIndex].duration
      const modelDuration = Math.round(Number(raw.duration ?? raw.duration_seconds ?? skeletonDuration))
      const nextPrompt = appendMandatoryCueLines(
        cardValueString(raw, ['prompt', 'seedance_prompt']) || cards[cardIndex].prompt,
        sequenceCues
      )
      cards[cardIndex] = cleanGeneratedCardAssetNames({
        ...cards[cardIndex],
        title: cardValueString(raw, ['title', 'sequence_id']) || cards[cardIndex].title,
        description: cardValueString(raw, ['description', 'sequence_function']) || cards[cardIndex].description,
        prompt: nextPrompt,
        duration: Math.min(15, Math.max(4, skeletonDuration, Number.isFinite(modelDuration) ? modelDuration : skeletonDuration)),
        // 原文可见角色由确定性骨架负责，模型只能润色镜头，不能改演员表。
        character_names: expectedCharactersByCard[cardIndex],
        scene_names: cardValueStringArray(raw, ['scene_names', 'scenes'], cards[cardIndex].scene_names ?? []),
        prop_names: cardValueStringArray(raw, ['prop_names', 'props'], cards[cardIndex].prop_names ?? []),
      })
      sequences[cardIndex] = {
        ...sequences[cardIndex],
        duration_seconds: cards[cardIndex].duration,
        sequence_function: cards[cardIndex].description,
        seedance_prompt: nextPrompt,
      }
    }
  }

  const qualityWarnings: string[] = []
  for (const [index, card] of cards.entries()) {
    const sequenceCues = sequenceCuesFromIds(sequences[index], cueMap)
    const expectedCharacters = expectedCharactersByCard[index]
    const initialIssues = cardFactIssues(card, sequenceCues, expectedCharacters)
    if (!initialIssues.length) continue
    try {
      const repairedPrompt = await repairCardPromptFacts({ card, cues: sequenceCues, expectedCharacters, issues: initialIssues })
      cards[index] = cleanGeneratedCardAssetNames({ ...card, prompt: appendMandatoryCueLines(repairedPrompt, sequenceCues), character_names: expectedCharacters })
      sequences[index] = { ...sequences[index], seedance_prompt: cards[index].prompt }
    } catch (error) {
      qualityWarnings.push(`${card.title} 自动纠正失败：${error instanceof Error ? error.message : String(error)}`)
    }
    const remainingIssues = cardFactIssues(cards[index], sequenceCues, expectedCharacters)
    qualityWarnings.push(...remainingIssues.map((issue) => `${card.title} 需要检查：${issue}`))
  }

  stretchSegmentDurationsToTarget(cards, sequences, deterministicScriptDuration(script, cues))
  const finalSequences = ensureSegmentContinuityStates(sequences, cards, cueMap)
  const workflow: SeedanceWorkflowResult = {
    ...skeleton.workflow,
    sequences: finalSequences,
    sequence_count: finalSequences.length,
    estimated_total_duration_seconds: Math.max(
      deterministicScriptDuration(script, cues),
      cards.reduce((sum, card) => sum + card.duration, 0)
    ),
    duration_style: `${config.llm.seedanceModel} segmented_prompt_polish`,
    duration_reason: '程序先按剧本原文稳定拆出 cue 和卡片骨架，再由模型按分段做导演级提示词分析，避免一次性长 JSON 卡死。',
    quality_warnings: qualityWarnings,
  }
  const issues = validateWorkflowStructure(workflow)
  if (issues.length) {
    throw new Error(`分段 LLM 拆分后的质量门未通过：${issues.join('；')}`)
  }
  return {
    analysis: { cards },
    workflow,
  }
}

export function bindSeedanceCardAssets(card: SeedanceCard): Pick<SeedanceCard, 'asset_catalog_file_ids' | 'asset_bindings'> {
  const catalog = listAssetEntities({ includeArchived: false })
  const excludedFileIds = new Set(card.asset_catalog_excluded_file_ids ?? [])
  const requirements = inferSeedanceCardAssetRequirements(card)
  const context = contextText({ ...card, ...requirements })
  const mentionNames = extractAssetMentions(card.prompt)
  const audioNames = catalog.filter((entity) => entity.type === 'audio').map((entity) => entity.display_name)
  const audioSpeakers = extractAudioSpeakers(card.prompt, audioNames)
  const audioBindingNames = Array.from(new Set([
    ...audioSpeakers.speakers,
    ...(audioSpeakers.hasAudioCue && audioSpeakers.hasAmbiguousCue ? requirements.character_names : []),
  ]))
  const desiredAudioNames = new Set(audioBindingNames.map(normalizeName).filter(Boolean))
  const groups: Array<{ type: 'character' | 'scene' | 'prop' | 'audio'; names: string[] }> = [
    { type: 'character', names: [...requirements.character_names, ...mentionNames] },
    { type: 'scene', names: [...requirements.scene_names, ...mentionNames] },
    { type: 'prop', names: [...requirements.prop_names, ...mentionNames] },
    { type: 'audio', names: audioBindingNames },
  ]
  const bindings: SeedanceAssetBinding[] = []

  for (const group of groups) {
    const matches = catalog
      .filter((entity) => entity.type === group.type)
      .map((entity) => ({
        entity,
        score: group.type === 'audio'
          ? scoreAudioEntity(entity, group.names)
          : scoreEntity(entity, context, group.names, group.type === 'scene' && group.names.length > 0),
      }))
      .filter((item) => item.score >= 72)
      .sort((a, b) => b.score - a.score)
      .slice(0, group.type === 'character' ? 5 : 3)

    for (const match of matches) {
      const binding = bindingForEntity(match.entity)
      if (binding && !excludedFileIds.has(binding.file_id) && !bindings.some((item) => item.file_id === binding.file_id || item.entity_id === binding.entity_id || (item.type === binding.type && item.name === binding.name))) {
        bindings.push(binding)
      }
    }
  }

  const existingIds = new Set(card.asset_catalog_file_ids.filter((fileId) => {
    if (excludedFileIds.has(fileId)) return false
    const entity = catalog.find((candidate) => candidate.files.some((file) => file.id === fileId))
    if (entity?.type !== 'audio') return true
    return desiredAudioNames.has(normalizeName(entity.display_name))
  }))
  for (const fileId of card.asset_catalog_file_ids) {
    const entity = catalog.find((candidate) => candidate.files.some((file) => file.id === fileId))
    const file = entity?.files.find((candidate) => candidate.id === fileId)
    if (excludedFileIds.has(fileId)) continue
    if (!entity || !file || entity.type === 'costume' || entity.type === 'effect' || entity.type === 'video') continue
    if (entity.type === 'audio' && !desiredAudioNames.has(normalizeName(entity.display_name))) continue
    if (entity.type === 'reference' && file.file_type !== 'image' && file.file_type !== 'reference') continue
    if (!bindings.some((item) => item.file_id === file.id || item.entity_id === entity.id || (item.type === entity.type && item.name === entity.display_name))) {
      bindings.push({
        file_id: file.id,
        entity_id: entity.id,
        name: entity.display_name,
        type: entity.type === 'reference' ? 'reference' : entity.type,
        public_url: file.public_url,
      })
    }
  }

  for (const binding of bindings) {
    if (!excludedFileIds.has(binding.file_id)) existingIds.add(binding.file_id)
  }

  return {
    asset_catalog_file_ids: Array.from(existingIds),
    asset_bindings: bindings,
  }
}

export function seedanceCardWithSelectedSlotBindings(card: SeedanceCard): SeedanceCard {
  const catalog = listAssetEntities({ includeArchived: false })
  const excludedFileIds = new Set(card.asset_catalog_excluded_file_ids ?? [])
  const selectedIds = card.asset_catalog_file_ids
    .filter((fileId) => fileId && !excludedFileIds.has(fileId))
    .filter((fileId, index, source) => source.indexOf(fileId) === index)
  const bindings: SeedanceAssetBinding[] = []

  for (const fileId of selectedIds) {
    const entity = catalog.find((candidate) => candidate.files.some((file) => file.id === fileId))
    const file = entity?.files.find((candidate) => candidate.id === fileId)
    if (!entity || !file || !file.public_url) continue
    if (entity.type === 'audio') {
      if (file.file_type !== 'audio') continue
      bindings.push({
        file_id: file.id,
        entity_id: entity.id,
        name: entity.display_name,
        type: 'audio',
        public_url: file.public_url,
      })
      continue
    }
    if (!['character', 'scene', 'prop', 'reference'].includes(entity.type)) continue
    if (file.file_type !== 'image' && file.file_type !== 'reference') continue
    bindings.push({
      file_id: file.id,
      entity_id: entity.id,
      name: entity.display_name,
      type: entity.type === 'reference' || file.file_type === 'reference'
        ? 'reference'
        : entity.type as SeedanceAssetBinding['type'],
      public_url: file.public_url,
    })
  }

  return {
    ...card,
    asset_catalog_file_ids: selectedIds,
    asset_bindings: bindings,
  }
}

export function inferSeedanceCardAssetRequirements(card: Pick<SeedanceCard, 'prompt' | 'character_names' | 'scene_names' | 'prop_names'>): Pick<SeedanceCard, 'character_names' | 'scene_names' | 'prop_names'> {
  const catalog = listAssetEntities({ includeArchived: false })
    .filter((entity) => entity.type === 'character' || entity.type === 'scene' || entity.type === 'prop')
  const characterNames: string[] = []
  const sceneNames: string[] = []
  const propNames: string[] = []
  for (const name of card.character_names) pushUniqueName(characterNames, name)
  for (const name of card.scene_names) pushUniqueName(sceneNames, name)
  for (const name of card.prop_names) pushUniqueName(propNames, name)

  for (const label of extractPromptReferenceLabels(card.prompt)) {
    const type = assetTypeFromLabel(label, catalog)
    if (type === 'character') pushUniqueName(characterNames, label)
    else if (type === 'scene') pushUniqueName(sceneNames, label)
    else if (type === 'prop') pushUniqueName(propNames, label)
  }

  for (const entity of catalog.filter((item) => item.type === 'character')) {
    if (generatedPromptMentionsName(card.prompt, entity.display_name)) pushUniqueName(characterNames, entity.display_name)
  }

  for (const name of namesFromPromptConcreteProps(card.prompt, catalog)) {
    const type = assetCatalogTypeForName(name, catalog)
    if (!type || type === 'prop') pushUniqueName(propNames, name)
  }

  return {
    character_names: characterNames,
    scene_names: sceneNames,
    prop_names: propNames,
  }
}

export function buildSeedanceReferencePrompt(card: SeedanceCard) {
  if (!card.asset_bindings.length) return strengthenSeedancePrompt(card.prompt)
  const normalizedAssetPrompt = normalizePromptPreservingLocalReferences(card)
  const imageBindings = referencedImageBindingsByPrompt(
    normalizedAssetPrompt,
    card.asset_bindings.filter((binding) => binding.type !== 'audio')
  )
  const audioBindings = card.asset_bindings.filter((binding) => binding.type === 'audio')
  const lines = imageBindings.map(buildAssetReferenceLine)
  const audioLines = audioBindings.map((binding, index) => {
    const label = `@音频${index + 1}`
    return `${label} 作为“${binding.name}”的声音参考；当镜头中出现“${binding.name}”的角色对白时，优先参考 ${label} 的音色、语气和情绪质感。`
  })
  let convertedPrompt = normalizedAssetPrompt
  for (const [index, binding] of imageBindings.entries()) {
    // 中文说明：用户在卡片里写 @资产名，真正提交给 RunningHub 前转换成 @Image 编号。
    const escaped = binding.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    convertedPrompt = convertedPrompt.replace(new RegExp(`@${escaped}(?=$|[\\s，,。；;、：:\\n])`, 'g'), `@Image ${index + 1}`)
  }
  convertedPrompt = convertedPrompt.replace(/@图片(\d+)/g, (_match, numberText: string) => `@Image ${numberText}`)
  const convertedAssetSection = [
    '【资产引用】',
    ...imageBindings.map((binding, index) => (
      `- @Image ${index + 1} = ${binding.name}${assetReferenceTypeLabel(binding.type)}`
    )),
  ].join('\n')
  convertedPrompt = /【资产引用】[\s\S]*?(?=\n【|$)/u.test(convertedPrompt)
    ? convertedPrompt.replace(/【资产引用】[\s\S]*?(?=\n【|$)/u, `${convertedAssetSection}\n`)
    : `${convertedAssetSection}\n\n${convertedPrompt}`
  return strengthenSeedancePrompt([
    '全局参考素材：',
    ...lines,
    ...audioLines,
    '',
    convertedPrompt,
    '',
    '请保持所有参考素材的身份、造型、场景和道具一致，不出现水印、LOGO。',
  ].join('\n'))
}

function seedanceSystemPrompt(script: string) {
  return [
    '你是 Seedance 2.0 动画剧本分镜工作流引擎。只执行当前用户消息指定的步骤，输出合法 JSON。',
    '核心优先级：剧情完整性 > 对白可说完 > 表演与剪辑节奏 > 连续性 > 资产引用 > 时长紧凑。',
    '不得新增剧情、删除原文信息、跨地点串动作，或为了减少 Sequence 把无法在 15 秒内完成的内容硬塞在一起。',
    '',
    PROJECT_SEEDANCE_WORKFLOW_RULES,
    '',
    SEEDANCE_FINAL_PROMPT_GUARD,
    '',
    communicationDeviceDirective(script),
    '',
    CROSS_SEQUENCE_CONTINUITY_RULES,
    '',
    '每条 Sequence 必须小于等于 15 秒；不同实体地点、图鉴/卡牌、闪回必须独立分段。',
    '所有对白、OS、VO 必须原文保留并明确说话人；中文对白按约 4 字/秒估算，另留表演停顿。',
    '资产引用统一使用本条 Sequence 内从 @图片1 开始的连续编号，只引用真实可用资产。',
    '只输出合法 JSON，不输出解释或 markdown。',
  ].join('\n')
}

function promptModuleCount(prompt: string) {
  return ['【视觉风格】', '【资产引用】', '【镜头列表】', '【声音总设计】', '【禁止项】', '【强制声明】']
    .filter((module) => prompt.includes(module)).length
}

function extractDeclaredDuration(prompt: string) {
  // 从 【镜头列表】（共 N 个镜头，总时长 X 秒） 中提取 X
  const match = prompt.match(/总时长\s*(\d+)\s*秒/)
  return match ? Number(match[1]) : 0
}

function sequenceContinuityKey(sequence: SeedanceWorkflowSequence) {
  return String(sequence.continuity_state?.scene_continuity_id || sequence.scene_id || '').trim()
}

function sequencePhysicalSceneReferences(sequence: SeedanceWorkflowSequence) {
  return Object.values(sequence.reference_pack ?? {})
    .filter((label) => /场景(?:资产)?图|场景参考图/.test(String(label)))
    .map((label) => normalizeName(cleanReferenceAssetName(label)))
    .filter(Boolean)
}

// 中文说明：同一场次可能包含“小桥/茶饮店门口/花店门口”等组接地点。
// 当相邻 Sequence 都明确引用了场景资产时，以场景资产判断实体空间；任一侧缺少场景资产时，
// 仍回退到 scene_continuity_id/scene_id，避免因为模型偶尔漏写场景引用而放松连续性检查。
function isSamePhysicalScene(previous: SeedanceWorkflowSequence | undefined, current: SeedanceWorkflowSequence) {
  if (!previous) return false
  const previousKey = sequenceContinuityKey(previous)
  const currentKey = sequenceContinuityKey(current)
  if (!previousKey || !currentKey || previousKey !== currentKey) return false

  const previousScenes = sequencePhysicalSceneReferences(previous)
  const currentScenes = sequencePhysicalSceneReferences(current)
  if (!previousScenes.length || !currentScenes.length) return true
  return previousScenes.some((scene) => currentScenes.includes(scene))
}

function normalizedRoleSet(values: string[] | undefined) {
  return new Set((values ?? []).map(normalizeRoleName).filter(Boolean))
}

function poseCategory(value: string | undefined) {
  const text = String(value ?? '')
  if (/坐|抱膝/.test(text)) return 'sitting'
  if (/站|直立/.test(text)) return 'standing'
  if (/躺|卧|趴/.test(text)) return 'lying'
  if (/蹲|跪/.test(text)) return 'crouching'
  if (/悬浮|漂浮|绕飞|飞行/.test(text)) return 'floating'
  return ''
}

function hasVisiblePoseChangeTransition(value: string | undefined) {
  return /起身|站起|坐下|躺下|翻身|悬浮|漂浮|飞|移动|走|转身|放下|拿起|收起|递出|交给|取出|进入|离开|深呼吸|吸气|呼气|变为|变成|伸|收|转|飘|落|坐|起|躺|立|举|握|抱|松|出|进|跨|踏|踩|点|推|拉|扔|抛|接|握|抓|碰|从.+(?:到|向)|从.+(?:姿态|状态|动作)/.test(String(value ?? ''))
}

function referencePackCharacterNames(referencePack: Record<string, string> | undefined) {
  return Object.values(referencePack ?? {})
    .filter((label) => /角色|人物|精灵|花神/.test(label))
    .map((label) => normalizeRoleName(cleanReferenceAssetName(label)))
    .filter(Boolean)
}

function shotListSection(prompt: string) {
  const match = prompt.match(/【镜头列表】[\s\S]*?(?=\n【声音总设计】|$)/u)
  return match?.[0] ?? ''
}

function shotListMentionsCharacter(shotList: string, character: string) {
  const normalizedShotList = normalizeRoleName(shotList)
  return normalizedShotList.includes(character)
}

// 中文说明：LLM 偶尔会把 character_states 写成对象（{角色名: {...}}）或字符串（被二次 stringify），
// 之前直接 (state.character_states ?? []).map 会抛 "not a function"。这里统一归一化为数组。
function toCharacterStatesArray(value: unknown): Array<Record<string, unknown> & { character?: string }> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown> & { character?: string }>
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return []
    try {
      const parsed = JSON.parse(trimmed)
      return toCharacterStatesArray(parsed)
    } catch {
      return []
    }
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).map(([character, data]) => ({
      character,
      ...(data && typeof data === 'object' ? (data as object) : {}),
    }))
  }
  return []
}

function validateSequenceContinuity(sequences: SeedanceWorkflowSequence[], knownAssetNames: string[] = []) {
  const issues: string[] = []
  const knownCharacters = new Set(knownAssetNames.map(normalizeRoleName).filter(Boolean))
  let previousPhysical: SeedanceWorkflowSequence | undefined
  for (const sequence of sequences) {
    const prompt = String(sequence.seedance_prompt ?? '')
    const sequenceId = String(sequence.sequence_id || '?')
    const state = sequence.continuity_state
    const nonPhysical = state?.is_non_physical_scene === true || isNonPhysicalSceneSequence(sequence, prompt)
    if (nonPhysical) {
      continue
    }
    if (!state) {
      issues.push(`${sequenceId} 缺少 continuity_state，无法检查跨段角色在场和表演状态。`)
      previousPhysical = sequence
      continue
    }
    if (!prompt.includes('【连续性承接】')) {
      issues.push(`${sequenceId} 的 seedance_prompt 缺少【连续性承接】。`)
    }
    if (!sequenceContinuityKey(sequence)) {
      issues.push(`${sequenceId} 缺少 scene_continuity_id/scene_id，无法判断是否与上一段同场景。`)
    }
    const present = normalizedRoleSet(state.characters_present)
    const entering = normalizedRoleSet(state.characters_enter)
    const exiting = normalizedRoleSet(state.characters_exit)
    const offscreen = normalizedRoleSet(state.characters_offscreen)
    const invalidEntering = [...entering].filter((character) => !present.has(character))
    const samePhysicalScene = isSamePhysicalScene(previousPhysical, sequence)
    // 新物理场景开头偶尔会继承上一场的 characters_exit。它不影响当前画面，也不应阻断整次拆分；
    // 同一实体空间内的无效离场仍保持严格报错，防止真正的角色连续性丢失被掩盖。
    const invalidExiting = [...exiting].filter((character) => !present.has(character) && (!previousPhysical || samePhysicalScene))
    const invalidOffscreen = [...offscreen].filter((character) => !present.has(character))
    if (invalidEntering.length) issues.push(`${sequenceId} 的入场角色 ${invalidEntering.join('、')} 未列入 characters_present。`)
    if (invalidExiting.length) issues.push(`${sequenceId} 的离场角色 ${invalidExiting.join('、')} 未列入 characters_present。`)
    if (invalidOffscreen.length) issues.push(`${sequenceId} 的画外角色 ${invalidOffscreen.join('、')} 未列入 characters_present。`)
    const characterStates = new Map(
      toCharacterStatesArray(state.character_states)
        .map((item) => [normalizeRoleName(item.character), item] as const)
        .filter(([name]) => Boolean(name))
    )
    const referencedCharacters = new Set(referencePackCharacterNames(sequence.reference_pack))
    const shotsText = shotListSection(prompt)
    const hasRelationshipScaleShot = /大全景|全景|中景|中近景|双人|多人|过肩/.test(shotsText)
    for (const character of present) {
      const item = characterStates.get(character)
      if (!item) {
        issues.push(`${sequenceId} 的在场角色“${character}”缺少 character_states。`)
        continue
      }
      const requiredStateFields = [
        item.opening_pose,
        item.opening_position,
        item.opening_facing,
        item.closing_pose,
        item.closing_position,
        item.closing_facing,
      ]
      if (requiredStateFields.some((value) => !String(value ?? '').trim())) {
        issues.push(`${sequenceId} 的角色“${character}”首尾姿态/位置/朝向状态不完整。`)
      }
      if (!Array.isArray(item.opening_props) || !Array.isArray(item.closing_props)) {
        issues.push(`${sequenceId} 的角色“${character}”缺少 opening_props/closing_props 数组（无道具时也要输出 []）。`)
      }
      if (knownCharacters.has(character) && !offscreen.has(character) && !referencedCharacters.has(character)) {
        issues.push(`${sequenceId} 的在场角色“${character}”有可用资产，但 reference_pack 没有引用该角色。`)
      }
      if (hasRelationshipScaleShot && !offscreen.has(character) && !shotListMentionsCharacter(shotsText, character)) {
        issues.push(`${sequenceId} 包含中近景/中景/全景等关系镜头，但在场角色“${character}”未在【镜头列表】中出现，也未声明为画外角色。`)
      }
    }

    if (samePhysicalScene && previousPhysical?.continuity_state) {
      const previousState = previousPhysical.continuity_state
      const previousPresent = normalizedRoleSet(previousState.characters_present)
      const previousExit = normalizedRoleSet(previousState.characters_exit)
      const previousCharacterStates = new Map(
        toCharacterStatesArray(previousState.character_states)
          .map((item) => [normalizeRoleName(item.character), item] as const)
          .filter(([name]) => Boolean(name))
      )
      const expectedCarry = [...previousPresent].filter((character) => !previousExit.has(character))
      const missingCharacters = expectedCarry.filter((character) => !present.has(character))
      if (missingCharacters.length) {
        issues.push(
          `${sequenceId} 与上一段同场景，但未离场角色 ${missingCharacters.join('、')} 从 characters_present 中无故消失。`
        )
      }
      for (const character of expectedCarry.filter((name) => present.has(name) && !entering.has(name))) {
        const item = characterStates.get(character)
        const transition = String(item?.transition_from_previous ?? '').trim()
        if (!transition) {
          issues.push(`${sequenceId} 的角色“${character}”缺少 transition_from_previous，无法证明姿态、位置和道具状态承接。`)
          continue
        }
        const previousItem = previousCharacterStates.get(character)
        const previousPose = poseCategory(previousItem?.closing_pose as string | undefined)
        const openingPose = poseCategory(item?.opening_pose as string | undefined)
        if (previousPose && openingPose && previousPose !== openingPose && !hasVisiblePoseChangeTransition(transition)) {
          issues.push(
            `${sequenceId} 的角色“${character}”从上一段 ${previousItem?.closing_pose} 变为 ${item?.opening_pose}，但 transition_from_previous 没有可见的过渡动作。`
          )
        }
      }
    }
    previousPhysical = sequence
  }
  return issues
}

function workflowCueRecords(workflow: SeedanceWorkflowResult) {
  return (workflow.source_cues ?? []).map((item, index) => ({
    id: String(item.cue_id ?? item.id ?? `cue_${index + 1}`),
    speaker: item.speaker ? String(item.speaker) : undefined,
    type: String(item.type ?? 'dialogue') as ScriptCue['type'],
    text: String(item.text ?? '').trim(),
    speaker_note: item.speaker_note ? String(item.speaker_note) : undefined,
    stage_directions: Array.isArray(item.stage_directions) ? item.stage_directions.map(String).filter(Boolean) : [],
    index: Number(item.source_index ?? index),
  })).filter((item) => item.text)
}

function sequenceResolvedCues(sequence: SeedanceWorkflowSequence, cueMap: Map<string, ReturnType<typeof workflowCueRecords>[number]>) {
  const resolved: ReturnType<typeof workflowCueRecords> = []
  for (const raw of sequence.source_cues ?? []) {
    if (typeof raw === 'string') {
      const mapped = cueMap.get(raw)
      if (mapped) resolved.push(mapped)
      continue
    }
    const id = String(raw.cue_id ?? raw.id ?? '')
    const mapped = id ? cueMap.get(id) : undefined
    if (mapped) resolved.push(mapped)
    else if (raw.text) {
      resolved.push({
        id: id || `inline_${resolved.length + 1}`,
        speaker: raw.speaker ? String(raw.speaker) : undefined,
        type: String(raw.type ?? 'dialogue') as ScriptCue['type'],
        text: String(raw.text),
        speaker_note: raw.speaker_note ? String(raw.speaker_note) : undefined,
        stage_directions: Array.isArray(raw.stage_directions) ? raw.stage_directions.map(String).filter(Boolean) : [],
        index: Number(raw.source_index ?? resolved.length),
      })
    }
  }
  return resolved
}

export function validateWorkflowStructure(workflow: SeedanceWorkflowResult, knownAssetNames: string[] = []) {
  const sequences = Array.isArray(workflow.sequences) ? workflow.sequences : []
  const prompts = sequences.map((item) => String(item.seedance_prompt ?? ''))
  const missingModules = prompts.filter((prompt) => promptModuleCount(prompt) < 6)
  const missingShotList = prompts.filter((prompt) => !prompt.includes('【镜头列表】') || !/镜头\d+[（(]\s*\d+/.test(prompt))
  const estimatedTotal = Number(workflow.estimated_total_duration_seconds ?? 0)
  const sequenceCount = Number(workflow.sequence_count ?? sequences.length)
  const issues: string[] = []
  if (!sequences.length) issues.push('缺少最终 sequences 数组')
  if (missingModules.length) issues.push(`${missingModules.length} 条 seedance_prompt 缺少六模块格式`)
  if (missingShotList.length) issues.push(`${missingShotList.length} 条 seedance_prompt 缺少带时间码的镜头列表`)
  // 15 秒是 Seedance 单条硬上限；14 秒只用于给模型留剪辑余量，不能作为阻断保存的容量门槛。
  if (estimatedTotal > 0 && sequenceCount > 0 && sequenceCount * 15 < estimatedTotal) {
    issues.push(
      `Sequence 段数不足：${sequenceCount} 段 × 15s/段 = ${sequenceCount * 15}s，无法覆盖预估总时长 ${estimatedTotal}s。` +
      `至少需要 ${Math.ceil(estimatedTotal / 15)} 段（15s 为平台单条硬上限；正常规划仍建议平均约 14s/段）。` +
      `请回到第 8 步拆分长 Sequence，确保硬容量满足：sequence_count × 15 ≥ estimated_total_duration_seconds。`
    )
  }
  const sequenceDurationTotal = sequences.reduce((sum, sequence) => sum + Number(sequence.duration_seconds ?? extractDeclaredDuration(String(sequence.seedance_prompt ?? '')) ?? 0), 0)
  if (estimatedTotal > 0 && sequenceDurationTotal + 1 < estimatedTotal) {
    issues.push(`Sequence 总时长不足：当前 ${sequenceDurationTotal}s，低于剧本自然时长下限 ${estimatedTotal}s。请增加卡片或重新分配对白与表演时长。`)
  }

  const shotIds = (workflow.shot_table ?? [])
    .map((shot) => String((shot as Record<string, unknown>)?.shot_id ?? '').trim())
    .filter(Boolean)
  if (shotIds.length) {
    const included = new Set(sequences.flatMap((sequence) => sequence.included_shots ?? []).map(String))
    const missingShots = shotIds.filter((id) => !included.has(id))
    if (missingShots.length) issues.push(`最终 Sequence 漏掉镜头：${missingShots.join('、')}。`)
  }

  const cues = workflowCueRecords(workflow)
  if (cues.length) {
    const cueMap = new Map(cues.map((cue) => [cue.id, cue]))
    const allPromptText = normalizeCueText(prompts.join('\n'))
    const missingCues = cues.filter((cue) => !allPromptText.includes(normalizeCueText(cue.text)))
    if (missingCues.length) {
      issues.push(`最终 Prompt 漏掉声音 cue：${missingCues.map((cue) => `${cue.id}${cue.speaker ? `(${cue.speaker})` : ''}`).join('、')}。`)
    }
    for (const sequence of sequences) {
      const sequenceCues = sequenceResolvedCues(sequence, cueMap)
      if (!sequenceCues.length) continue
      const minimum = sequenceCues.reduce((sum, cue) => sum + cueMinimumDurationSeconds(cue), 0)
      const duration = Number(sequence.duration_seconds ?? extractDeclaredDuration(String(sequence.seedance_prompt ?? '')) ?? 0)
      if (duration > 0 && duration + 0.5 < minimum) {
        issues.push(`${sequence.sequence_id || '?'} 对白/旁白至少需要 ${Math.ceil(minimum)}s，当前仅 ${duration}s，无法自然说完。`)
      }
    }
  }

  for (const section of workflow.required_special_sections ?? []) {
    const matchingSequences = sequences.filter((sequence) => [sequence.sequence_function, sequence.seedance_prompt].some((value) => String(value ?? '').includes(section)))
    if (!matchingSequences.length) issues.push(`缺少独立“${section}”Sequence。`)
  }
  // 检查每条 Sequence 的 prompt 内声明时长是否超过 Seedance 2.0 的 15s 硬上限
  const over15sSeqs = sequences.filter((seq, idx) => {
    const prompt = String(seq.seedance_prompt ?? '')
    const declared = extractDeclaredDuration(prompt)
    return declared > 15
  })
  if (over15sSeqs.length) {
    const ids = over15sSeqs.map((seq) => {
      const declared = extractDeclaredDuration(String(seq.seedance_prompt ?? ''))
      return `${seq.sequence_id || '?'}（声明 ${declared}s）`
    }).join('、')
    issues.push(
      `${over15sSeqs.length} 条 Sequence 的【镜头列表】声明时长超过 Seedance 2.0 的 15s 硬上限：${ids}。` +
      `请把这些 Sequence 拆成 2 段，确保每条 prompt 声明的总时长 ≤ 15s。`
    )
  }
  issues.push(...validateSequenceContinuity(sequences, knownAssetNames))
  return issues
}

async function writeSeedanceFailedWorkflowReport(projectId: string, script: string, workflow: SeedanceWorkflowResult | undefined, issues: string[]) {
  const root = path.join(config.projectsDir, projectId, '_seedance')
  await fs.promises.mkdir(root, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const content = [
    '# Seedance 拆解失败报告',
    '',
    `- 项目 ID：${projectId}`,
    `- 失败时间：${new Date().toISOString()}`,
    '',
    '## 失败原因',
    '',
    ...issues.map((issue) => `- ${issue}`),
    '',
    '## 剧本原文',
    '',
    '```text',
    script,
    '```',
    '',
    '## 模型已返回的 workflow_result',
    '',
    '```json',
    JSON.stringify(workflow ?? null, null, 2),
    '```',
    '',
  ].join('\n')
  await fs.promises.writeFile(path.join(root, 'seedance_failed_workflow_report.md'), content, 'utf-8')
  await fs.promises.writeFile(path.join(root, `seedance_failed_workflow_report_${stamp}.md`), content, 'utf-8')
}

async function writeSeedanceRawStepFailureReport(projectId: string, script: string, input: {
  stepName: string
  issues: string[]
  rawContent: string
  extractedJson?: string
  repairedJson?: string
}) {
  const root = path.join(config.projectsDir, projectId, '_seedance')
  await fs.promises.mkdir(root, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const content = [
    '# Seedance 拆解失败报告',
    '',
    `- 项目 ID：${projectId}`,
    `- 失败时间：${new Date().toISOString()}`,
    `- 失败步骤：${input.stepName}`,
    '',
    '## 失败原因',
    '',
    ...input.issues.map((issue) => `- ${issue}`),
    '',
    '## 剧本原文',
    '',
    '```text',
    script,
    '```',
    '',
    '## 模型原始响应',
    '',
    '```text',
    input.rawContent,
    '```',
    '',
    '## 提取出的 JSON',
    '',
    '```json',
    input.extractedJson ?? '',
    '```',
    '',
    '## 修复后的 JSON',
    '',
    '```json',
    input.repairedJson ?? '',
    '```',
    '',
  ].join('\n')
  await fs.promises.writeFile(path.join(root, 'seedance_failed_workflow_report.md'), content, 'utf-8')
  await fs.promises.writeFile(path.join(root, `seedance_failed_workflow_report_${stamp}.md`), content, 'utf-8')
}

function fallbackCards(script: string): SeedanceAnalysis {
  const parts = script
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part.length > 8)
    .slice(0, 12)
  const source = parts.length ? parts : [script.slice(0, 300) || '待填写剧情']
  return {
    cards: source.map((part, index) => ({
      title: `视频片段 ${index + 1}`,
      description: part.slice(0, 80),
      duration: Math.min(8, Math.max(5, Math.ceil(part.length / 80))),
      character_names: [],
      scene_names: [],
      prop_names: [],
      prompt: `0-3秒：16:9电影感动画画面，表现“${part.slice(0, 80)}”，镜头平稳建立场景和主体关系。3-6秒：角色动作自然推进，情绪逐步清楚，镜头轻微推进或跟随。6-8秒：停留在关键表情、道具或场景变化上，形成可剪辑的收尾。如使用资产库素材，请在提示词中写 @资产名。环境声音自然，3D国漫风格，画面清晰。`,
    })),
  }
}

function extractJsonValue(content: string) {
  const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()
  const objectStart = cleaned.indexOf('{')
  const arrayStart = cleaned.indexOf('[')
  const start = arrayStart >= 0 && (objectStart < 0 || arrayStart < objectStart) ? arrayStart : objectStart
  const end = start === arrayStart ? cleaned.lastIndexOf(']') : cleaned.lastIndexOf('}')
  if (start >= 0 && end > start) return cleaned.slice(start, end + 1)
  return cleaned
}

class SeedanceStepJsonError extends Error {
  constructor(
    message: string,
    readonly stepName: string,
    readonly rawContent: string,
    readonly extractedJson: string,
    readonly repairedJson?: string
  ) {
    super(message)
    this.name = 'SeedanceStepJsonError'
  }
}

function repairCommonSeedanceJsonIssues(value: string) {
  let next = value
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

  // 中文说明：模型偶尔把 `"shot_S08": "说明；shot_S09": "说明"` 写成一个字符串，
  // 这里把分号后的裸 key 拆回独立字段，避免整份 JSON 因一个检查项报废。
  for (let i = 0; i < 4; i += 1) {
    const repaired = next.replace(
      /("[^"]+"\s*:\s*"[^"\n\r{}[\]]*?)；([A-Za-z_][A-Za-z0-9_-]*")\s*:/g,
      '$1", "$2:'
    )
    if (repaired === next) break
    next = repaired
  }

  return next
}

async function repairJsonWithModel(stepName: string, content: string) {
  const response = await client.chat.completions.create({
    model: config.llm.seedanceModel,
    messages: [
      {
        role: 'system',
        content: '你是 JSON 修复器。只修复语法错误，保留所有字段和中文内容，不新增解释，不输出 markdown，只输出合法 JSON。',
      },
      {
        role: 'user',
        content: [
          `下面是步骤“${stepName}”返回的 JSON/类 JSON 文本。`,
          '请只返回修复后的合法 JSON。不要概括，不要删字段，不要输出 markdown。',
          '',
          content,
        ].join('\n'),
      },
    ],
    temperature: 0,
    max_tokens: 32000,
    thinking: { type: 'disabled' },
  } as any) as Awaited<ReturnType<typeof client.chat.completions.create>> & { choices: Array<{ message?: { content?: string | null } }> }
  return extractJsonValue(response.choices[0]?.message?.content ?? '')
}

async function parseSeedanceStepJson(stepName: string, rawContent: string) {
  const extractedJson = extractJsonValue(rawContent)
  try {
    return JSON.parse(extractedJson) as Record<string, unknown>
  } catch (firstError) {
    const locallyRepaired = repairCommonSeedanceJsonIssues(extractedJson)
    if (locallyRepaired !== extractedJson) {
      try {
        return JSON.parse(locallyRepaired) as Record<string, unknown>
      } catch {
        // 继续尝试模型修复。
      }
    }

    let modelRepaired = ''
    try {
      modelRepaired = await repairJsonWithModel(stepName, extractedJson)
      return JSON.parse(modelRepaired) as Record<string, unknown>
    } catch (secondError) {
      const reason = secondError instanceof Error ? secondError.message : String(secondError)
      throw new SeedanceStepJsonError(
        `模型返回 JSON 无法解析，自动修复失败：${reason}`,
        stepName,
        rawContent,
        extractedJson,
        modelRepaired || locallyRepaired
      )
    }
  }
}

function isWorkflowSequence(value: unknown): value is SeedanceWorkflowSequence {
  if (!value || typeof value !== 'object') return false
  const item = value as SeedanceWorkflowSequence
  return Boolean(item.seedance_prompt || item.sequence_id || item.sequence_function)
}

function numericKeySequences(value: Record<string, unknown>) {
  return Object.entries(value)
    .filter(([key, item]) => /^\d+$/.test(key) && isWorkflowSequence(item))
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([, item]) => item as SeedanceWorkflowSequence)
    .filter((item) => String(item.seedance_prompt ?? '').trim())
}

function numericKeyWorkflowItems(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(value as Record<string, unknown>)
    .filter(([key, item]) => /^\d+$/.test(key) && item && typeof item === 'object')
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([, item]) => item as Record<string, unknown>)
}

function normalizeStepOneResult(value: unknown): SeedanceWorkflowResult {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const modules = numericKeyWorkflowItems(source)
  const merged: Record<string, unknown> = { ...source }
  for (const module of modules) {
    for (const [key, item] of Object.entries(module)) {
      if (key !== 'step') merged[key] = item
    }
  }
  return {
    ...merged,
    story_understanding: merged.story_understanding ?? merged.script_understanding,
    beats: (merged.beats ?? merged.key_beat_analysis) as unknown[] | undefined,
    director_beats: (merged.director_beats ?? merged.director_beat_breakdown) as unknown[] | undefined,
    shot_table: (merged.shot_table ?? merged.shots) as unknown[] | undefined,
    source_cues: Array.isArray(merged.source_cues) ? merged.source_cues as Array<Record<string, unknown>> : undefined,
  }
}

function sequencesFromStep(value: unknown) {
  if (Array.isArray(value)) return value.filter(isWorkflowSequence)
  if (!value || typeof value !== 'object') return []
  const source = value as Record<string, unknown>
  if (Array.isArray(source.sequences)) return source.sequences.filter(isWorkflowSequence)
  return numericKeyWorkflowItems(source).filter(isWorkflowSequence) as SeedanceWorkflowSequence[]
}

function normalizeSequenceStep(value: unknown): SeedanceWorkflowResult {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  return normalizeWorkflowResult({
    ...source,
    sequences: sequencesFromStep(value),
  })
}

function shotDurationSeconds(shot: unknown) {
  const value = Number((shot as Record<string, unknown>)?.duration_seconds ?? (shot as Record<string, unknown>)?.duration ?? 5)
  return Number.isFinite(value) && value > 0 ? Math.max(4, Math.round(value)) : 5
}

function shotLocation(shot: unknown) {
  const item = shot as Record<string, unknown>
  return String(item.physical_location ?? item.location ?? item.scene_id ?? '').trim()
}

function autoGroupSequencesFromShots(step1: SeedanceWorkflowResult): SeedanceWorkflowSequence[] {
  const shots = (step1.shot_table ?? []).filter((shot) => shot && typeof shot === 'object') as Array<Record<string, unknown>>
  const sequences: SeedanceWorkflowSequence[] = []
  let current: Array<Record<string, unknown>> = []
  let currentLocation = ''
  let currentDuration = 0
  const flush = () => {
    if (!current.length) return
    const first = current[0]
    const id = `SEQ${String(sequences.length + 1).padStart(2, '0')}`
    const location = currentLocation || String(first.scene_id ?? '')
    const cueIds = current.flatMap((shot) => Array.isArray(shot.source_cue_ids) ? shot.source_cue_ids.map(String) : [])
    const functionText = current.map((shot) => String(shot.shot_function ?? shot.description ?? '')).filter(Boolean).join('；')
    sequences.push({
      sequence_id: id,
      included_shots: current.map((shot, index) => String(shot.shot_id ?? `SH${String(index + 1).padStart(2, '0')}`)),
      duration_seconds: Math.min(15, Math.max(4, currentDuration)),
      scene_id: String(first.scene_id ?? id),
      sequence_function: functionText.slice(0, 180),
      source_cues: cueIds,
      reference_pack: {},
      continuity_state: /图鉴|卡牌|UI|非物理/u.test(location + functionText)
        ? { scene_continuity_id: `${id}_ui`, is_non_physical_scene: true, characters_present: [], characters_enter: [], characters_exit: [], characters_offscreen: [], character_states: [] }
        : undefined,
    })
    current = []
    currentLocation = ''
    currentDuration = 0
  }
  for (const shot of shots) {
    const duration = shotDurationSeconds(shot)
    const location = shotLocation(shot)
    if (current.length && ((location && currentLocation && normalizeName(location) !== normalizeName(currentLocation)) || currentDuration + duration > 15)) {
      flush()
    }
    if (!current.length) currentLocation = location
    current.push(shot)
    currentDuration += duration
  }
  flush()
  return sequences
}

// 中文说明：LLM 经常把 opening_props / closing_props 写成单个字符串
// （如 "手机"、"笔、作业"）甚至空串，校验器要求严格的 string[]。
// 这里统一归一：null/undefined → []，非空字符串按中文/英文枚举分隔符拆成数组，已是数组则清洗去空。
function normalizePropsField(value: unknown): string[] {
  if (value === null || value === undefined) return []
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== null && item !== undefined)
      .map((item) => String(item).trim())
      .filter(Boolean)
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? [String(value)] : []
  }
  if (typeof value === 'boolean') {
    return value ? ['true'] : []
  }
  const text = String(value).trim()
  if (!text) return []
  return text
    .split(/[、,，;；\/／|｜]+/u)
    .map((item) => item.trim())
    .filter(Boolean)
}

function normalizeSequenceProps(sequence: SeedanceWorkflowSequence): SeedanceWorkflowSequence {
  if (!sequence.continuity_state) return sequence
  const states = toCharacterStatesArray(sequence.continuity_state.character_states)
  if (!states.length) return sequence
  const normalizedStates = states.map((state) => ({
    character: typeof state.character === 'string' ? state.character : undefined,
    opening_pose: typeof state.opening_pose === 'string' ? state.opening_pose : undefined,
    opening_position: typeof state.opening_position === 'string' ? state.opening_position : undefined,
    opening_facing: typeof state.opening_facing === 'string' ? state.opening_facing : undefined,
    opening_props: normalizePropsField(state.opening_props),
    closing_pose: typeof state.closing_pose === 'string' ? state.closing_pose : undefined,
    closing_position: typeof state.closing_position === 'string' ? state.closing_position : undefined,
    closing_facing: typeof state.closing_facing === 'string' ? state.closing_facing : undefined,
    closing_props: normalizePropsField(state.closing_props),
    transition_from_previous: typeof state.transition_from_previous === 'string' ? state.transition_from_previous : undefined,
  }))
  return {
    ...sequence,
    continuity_state: {
      ...sequence.continuity_state,
      character_states: normalizedStates,
    },
  }
}

function normalizeWorkflowResult(raw: unknown): SeedanceWorkflowResult {
  const normalizeSequences = (workflow: SeedanceWorkflowResult): SeedanceWorkflowResult => {
    if (!Array.isArray(workflow.sequences) || !workflow.sequences.length) return workflow
    return { ...workflow, sequences: workflow.sequences.map(normalizeSequenceProps) }
  }
  if (Array.isArray(raw)) {
    return normalizeSequences({ sequences: raw as SeedanceWorkflowSequence[] })
  }
  const value = raw as Record<string, unknown>
  const candidates = [
    value,
    value.seedance_prompt_json,
    value.sequence_prompt_json,
    value.sequence_prompts,
    value.sequences,
    value.seedance_prompt_json,
    value.result,
    value.data,
    value.output,
  ].filter(Boolean) as Record<string, unknown>[]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return normalizeSequences({ sequences: candidate as unknown as SeedanceWorkflowSequence[] })
    }
    if (Array.isArray(candidate.sequences) || Array.isArray(candidate.shots) || Array.isArray(candidate.cards)) {
      return normalizeSequences(candidate as SeedanceWorkflowResult)
    }
    const sequences = numericKeySequences(candidate)
    if (sequences.length) {
      return normalizeSequences({
        ...(candidate as SeedanceWorkflowResult),
        sequences,
        sequence_count: Number((candidate as SeedanceWorkflowResult).sequence_count ?? sequences.length),
      })
    }
  }
  const sequences = numericKeySequences(value)
  if (sequences.length) {
    return normalizeSequences({
      ...(value as SeedanceWorkflowResult),
      sequences,
      sequence_count: Number((value as SeedanceWorkflowResult).sequence_count ?? sequences.length),
    })
  }
  return normalizeSequences(value as SeedanceWorkflowResult)
}

// 中文说明：4 步 LLM 管线在最终 step3/step4 重新生成 sequences 时，经常会丢失 step2 已经写好的
// continuity_state 字段，导致 validateSequenceContinuity 直接判失败。
// 这里的兜底：从所有 step（包括 retryStep2）的 sequences 中按 sequence_id 抽取 continuity_state，
// 回填到最终 sequences 的对应项上。优先保留 LLM 已写入的 continuity_state，仅在缺失时回填。
function extractSequencesFromStep(step: unknown): SeedanceWorkflowSequence[] {
  if (Array.isArray(step)) {
    return step.filter(isSeedanceWorkflowSequenceLike)
  }
  if (step && typeof step === 'object') {
    const obj = step as Record<string, unknown>
    if (Array.isArray(obj.sequences)) return obj.sequences.filter(isSeedanceWorkflowSequenceLike)
  }
  return []
}

function isSeedanceWorkflowSequenceLike(value: unknown): value is SeedanceWorkflowSequence {
  if (!value || typeof value !== 'object') return false
  const id = (value as { sequence_id?: unknown }).sequence_id
  return typeof id === 'string' && id.trim().length > 0
}

function mergeContinuityStateFromSteps(
  workflow: SeedanceWorkflowResult,
  ...stepSources: Array<unknown>
): SeedanceWorkflowResult {
  if (!Array.isArray(workflow.sequences) || !workflow.sequences.length) return workflow
  if (!stepSources.length) return workflow

  const continuityMap = new Map<string, NonNullable<SeedanceWorkflowSequence['continuity_state']>>()
  for (const source of stepSources) {
    for (const seq of extractSequencesFromStep(source)) {
      const id = String(seq.sequence_id || '').trim()
      const state = seq.continuity_state
      if (!id || !state) continue
      if (!continuityMap.has(id)) continuityMap.set(id, state)
    }
  }

  if (!continuityMap.size) return workflow

  let patched = 0
  const merged = workflow.sequences.map((seq) => {
    if (seq.continuity_state) return seq
    const id = String(seq.sequence_id || '').trim()
    const state = id ? continuityMap.get(id) : undefined
    if (!state) return seq
    patched += 1
    return { ...seq, continuity_state: state }
  })

  if (patched > 0) {
    console.warn(`[Seedance] 自动从分组步骤回填 ${patched} 条 continuity_state`)
  }
  return { ...workflow, sequences: merged }
}

function cleanReferenceAssetName(value: string) {
  return String(value)
    .replace(/【[^】]*】/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/用户已提供|占位|缺失|建议补充/g, '')
    .replace(/人物资产图|角色资产图|场景资产图|道具资产图|群像构图资产图|资产图|参考图|角色形象|人物形象|场景空间|道具外观/g, '')
    .replace(/^(?:人物|角色|场景|道具)[：:]/g, '')
    .replace(/[：:，,。；;\s]+$/g, '')
    .trim()
}

function pushUniqueName(target: string[], value: string) {
  const name = cleanReferenceAssetName(value)
  if (!name) return
  const normalized = normalizeName(name)
  if (!normalized) return
  if (!target.some((item) => normalizeName(cleanReferenceAssetName(item)) === normalized)) target.push(name)
}

function assetCatalogTypeForName(name: string, catalog: AssetEntityDetail[]) {
  const normalized = normalizeName(cleanReferenceAssetName(name))
  if (!normalized) return undefined
  const candidates = catalog.filter((entity) => entity.type === 'character' || entity.type === 'scene' || entity.type === 'prop')
  return candidates.find((entity) => entityNames(entity).some((candidate) => {
    if (!candidate || candidate.length < 2) return false
    return candidate === normalized || candidate.includes(normalized) || normalized.includes(candidate)
  }))?.type as 'character' | 'scene' | 'prop' | undefined
}

function assetTypeFromLabel(label: string, catalog: AssetEntityDetail[]) {
  const value = String(label ?? '')
  if (/场景|地点|空间|环境/.test(value)) return 'scene'
  if (/道具|物件|物品|装备|卡片|手机|通讯器|通讯卡/.test(value)) return 'prop'
  if (/人物|角色|精灵|少女|少年|男孩|女孩/.test(value)) return 'character'
  return assetCatalogTypeForName(value, catalog)
}

function extractPromptReferenceLabels(prompt: string) {
  const labels: string[] = []
  const regex = /^\s*[-*]?\s*@图片\d+\s*[=＝]\s*([^\n]+)/gmu
  let match: RegExpExecArray | null
  while ((match = regex.exec(prompt)) !== null) {
    pushUniqueName(labels, match[1] ?? '')
  }
  return labels
}

function namesFromReferencePackByType(
  referencePack: Record<string, string> | undefined,
  prompt: string,
  type: 'character' | 'scene' | 'prop',
  catalog: AssetEntityDetail[]
) {
  const names: string[] = []
  const labels = [
    ...Object.values(referencePack ?? {}),
    ...extractPromptReferenceLabels(prompt),
  ]
  for (const label of labels) {
    if (assetTypeFromLabel(label, catalog) === type) pushUniqueName(names, label)
  }
  return names
}

function namesFromContinuityProps(sequence: SeedanceWorkflowSequence) {
  const names: string[] = []
  const states = Array.isArray(sequence.continuity_state?.character_states)
    ? sequence.continuity_state.character_states
    : []
  for (const state of states) {
    for (const value of [...normalizePropsField(state.opening_props), ...normalizePropsField(state.closing_props)]) {
      pushUniqueName(names, value)
    }
  }
  return names
}

function cleanPromptPropName(value: string) {
  return cleanReferenceAssetName(value)
    .replace(/^(?:参考|手持|拿着|拿起|放下|关掉|点燃|合上|打开|重新拿起|抱着|举着|使用|刷|操作|盯着|面向|靠近|剩下|出现|飘满|几只|一只|两只|三只|数)+/g, '')
    .replace(/^半透明的?/g, '')
    .replace(/^的+/g, '')
    .trim()
}

function namesFromPromptConcreteProps(prompt: string, catalog: AssetEntityDetail[]) {
  const names: string[] = []
  for (const entity of catalog.filter((item) => item.type === 'prop')) {
    const displayName = cleanReferenceAssetName(entity.display_name)
    if (displayName && prompt.includes(displayName)) pushUniqueName(names, displayName)
    for (const alias of entity.aliases ?? []) {
      const aliasName = cleanReferenceAssetName(alias.alias)
      if (aliasName && prompt.includes(aliasName)) pushUniqueName(names, entity.display_name)
    }
  }
  const squidRegex = /((?:半透明的?)?鱿鱼床|小鱿鱼)/gu
  let squidMatch: RegExpExecArray | null
  while ((squidMatch = squidRegex.exec(prompt)) !== null) pushUniqueName(names, cleanPromptPropName(squidMatch[1] ?? ''))
  return names
}

function sequencePropNames(
  sequence: SeedanceWorkflowSequence,
  referencePack: Record<string, string> | undefined,
  prompt: string,
  catalog: AssetEntityDetail[]
) {
  const names = namesFromReferencePackByType(referencePack, prompt, 'prop', catalog)
  for (const name of namesFromContinuityProps(sequence)) pushUniqueName(names, name)
  for (const name of namesFromPromptConcreteProps(prompt, catalog)) {
    const type = assetCatalogTypeForName(name, catalog)
    if (!type || type === 'prop') pushUniqueName(names, name)
  }
  return names
}

function replaceReferenceAliases(prompt: string, referencePack?: Record<string, string>) {
  let next = prompt
  if (!referencePack) return next
  for (const [alias, label] of Object.entries(referencePack)) {
    const name = cleanReferenceAssetName(label)
    if (!alias || !name) continue
    // 中文说明：主 Skill 可能输出 @图片1；这里转成 @资产名，方便前端展示和资产库自动绑定。
    next = next.replaceAll(alias, `@${name}`)
  }
  return next
}

function namesFromRequiredAssets(requiredAssets: SeedanceWorkflowShot['required_assets'], typeText: string) {
  const source = Array.isArray(requiredAssets)
    ? requiredAssets.join('\n')
    : Object.values(requiredAssets ?? {}).join('\n')
  return source
    .split(/[\n,，、;；]+/)
    .map(cleanReferenceAssetName)
    .filter((name) => name && source.includes(typeText))
}

function hasTimeSegmentPrompt(prompt: string) {
  return /(?:画面)?[（(]?\s*\d+\s*[-–—至]\s*\d+\s*秒\s*[）)]?\s*[：:]/.test(prompt)
}

function splitDuration(duration: number) {
  const total = Math.min(15, Math.max(4, Math.round(Number(duration || 5))))
  if (total <= 5) return [0, Math.max(2, Math.floor(total / 2)), total]
  if (total <= 8) return [0, 3, total]
  if (total <= 12) return [0, 4, 8, total]
  return [0, 3, 8, 12, total]
}

function referenceLinesFromShot(shot: SeedanceWorkflowShot, prompt: string, referencePack?: Record<string, string>) {
  const lines: string[] = []
  const required = shot.required_assets && !Array.isArray(shot.required_assets)
    ? Object.entries(shot.required_assets)
    : []
  for (const [alias, label] of required) {
    const name = cleanReferenceAssetName(label)
    if (name) lines.push(`参考 @${name} 的${label.includes('场景') ? '场景空间' : label.includes('道具') ? '道具外观' : '角色形象'}。`)
    else lines.push(`参考 ${alias} 的素材。`)
  }
  if (!lines.length && referencePack) {
    for (const label of Object.values(referencePack).slice(0, 5)) {
      const name = cleanReferenceAssetName(label)
      if (name && prompt.includes(`@${name}`)) {
        lines.push(`参考 @${name} 的${label.includes('场景') ? '场景空间' : label.includes('道具') ? '道具外观' : '角色形象'}。`)
      }
    }
  }
  return Array.from(new Set(lines)).join('')
}

function formatTimeSegmentPrompt(shot: SeedanceWorkflowShot, prompt: string, referencePack?: Record<string, string>) {
  const converted = replaceReferenceAliases(prompt, referencePack)
  if (hasTimeSegmentPrompt(converted)) return converted

  const duration = Math.min(15, Math.max(4, Math.round(Number(shot.duration_seconds ?? 5))))
  const marks = splitDuration(duration)
  const camera = [shot.shot_type, shot.camera_angle, shot.camera_movement].filter(Boolean).join('，')
  const opening = [
    shot.action || converted,
    camera ? `镜头为${camera}` : '',
  ].filter(Boolean).join('。')
  const development = [
    shot.performance || shot.action || converted,
    shot.emotion ? `重点表现${shot.emotion}` : '',
    shot.transition ? `结尾${shot.transition}` : '',
  ].filter(Boolean).join('。')
  const refLine = referenceLinesFromShot(shot, converted, referencePack)
  const segmentLines: string[] = []
  for (let index = 0; index < marks.length - 1; index += 1) {
    const start = marks[index]
    const end = marks[index + 1]
    const content = index === 0
      ? opening
      : index === marks.length - 2
        ? development
        : [shot.action, shot.performance].filter(Boolean).join('。') || development
    segmentLines.push(`画面（${start}-${end}秒）：${content || converted}`)
  }
  // 中文说明：Seedance 原 skill 强调分时段描述，这里兜底整理格式，避免模型输出成一整段泛泛描述。
  return [
    refLine,
    `生成${duration}秒视频。`,
    ...segmentLines,
    shot.audio ? `音效：${shot.audio}` : '',
    '风格：画面清晰，动画电影质感，镜头语言明确，角色动作自然。',
    `时长：精准${duration}秒，每帧紧凑，无冗余。`,
  ].filter(Boolean).join('\n')
}

function sanitizeUnknownAssetMentions(prompt: string, knownAssetNames: string[]) {
  const known = new Set(knownAssetNames.map(normalizeName).filter(Boolean))
  return prompt.replace(/@([\p{L}\p{N}_\-·]+(?:[\p{L}\p{N}_\-·]*)?)/gu, (match, rawName: string) => {
    const normalized = normalizeName(rawName)
    if (normalized.toLowerCase().startsWith('image') || /^图片\d+$/u.test(rawName)) return match
    return known.has(normalized) ? match : rawName
  })
}

function namesFromReferencePack(referencePack?: Record<string, string>, typeText?: string) {
  return Object.values(referencePack ?? {})
    .filter((label) => !typeText || label.includes(typeText))
    .map(cleanReferenceAssetName)
    .filter(Boolean)
}

function isNonPhysicalSceneSequence(sequence: SeedanceWorkflowSequence, prompt: string) {
  const text = [
    sequence.sequence_id,
    sequence.sequence_function,
    prompt,
  ].filter(Boolean).join('\n')
  return /图鉴|星卡|卡牌UI|特殊UI|内心小剧场|UI展示|界面展示/.test(text)
}

function sequenceSceneNameFallbacks(sequences: SeedanceWorkflowSequence[], workflowReferencePack: Record<string, string> | undefined, catalog: AssetEntityDetail[]) {
  const sceneNamesBySceneId = new Map<string, string[]>()
  for (const sequence of sequences) {
    const normalized = normalizeSequencePromptAssets(String(sequence.seedance_prompt ?? '').trim(), sequence.reference_pack ?? workflowReferencePack)
    const sceneNames = namesFromReferencePackByType(normalized.referencePack, normalized.prompt, 'scene', catalog)
    const sceneId = String(sequence.scene_id ?? '').trim()
    if (sceneId && sceneNames.length && !isNonPhysicalSceneSequence(sequence, normalized.prompt)) {
      sceneNamesBySceneId.set(sceneId, sceneNames)
    }
  }
  return sceneNamesBySceneId
}

function inferReferencePackFromPrompt(prompt: string) {
  const pack: Record<string, string> = {}
  const lines = prompt.match(/^-\s*(?:@图片\d+\s*=\s*[^。\n]+|@(?!图片)[^\s=＝]+(?:\s*[=＝][^\n]+)?|@?(?:人物|角色|场景|道具|特效|UI)[：:][^\n=＝]+(?:[=＝][^\n]+)?)/gmu) ?? []
  let index = 1
  for (const line of lines) {
    const cleaned = line.replace(/^-\s*/, '').trim()
    const existingAlias = cleaned.match(/^(@图片\d+)\s*=\s*(.+)$/u)
    if (existingAlias) {
      pack[existingAlias[1]] = existingAlias[2].trim()
      const usedIndex = Number(existingAlias[1].replace('@图片', ''))
      if (Number.isFinite(usedIndex)) index = Math.max(index, usedIndex + 1)
      continue
    }
    const typed = cleaned.match(/^@?(人物|角色|场景|道具|特效|UI)[：:]([^=＝\n]+)(?:[=＝](.+))?$/u)
    const namedAlias = cleaned.match(/^@(?!图片)([^\s=＝]+)(?:\s*[=＝](.+))?$/u)
    const left = typed ? typed[2].trim() : cleaned
    const right = typed?.[3]?.trim() ?? namedAlias?.[2]?.trim()
    const alias = `@图片${index}`
    pack[alias] = right || namedAlias?.[1]?.trim() || left
    index += 1
  }
  return pack
}

function normalizeSequencePromptAssets(prompt: string, originalPack?: Record<string, string>) {
  const sourcePack = Object.keys(originalPack ?? {}).length ? originalPack! : inferReferencePackFromPrompt(prompt)
  if (!Object.keys(sourcePack).length) return { prompt, referencePack: originalPack }

  const inferredPack: Record<string, string> = {}
  const aliasMap: Record<string, string> = {}
  let aliasIndex = 1
  for (const [rawAlias, label] of Object.entries(sourcePack)) {
    // 中文说明：模型偶尔会继承全片编号，输出 @图片1、@图片3、@图片4 这类跳号。
    // 这里不信任原编号，按本条 Sequence 的真实引用顺序重新压实为 @图片1、@图片2、@图片3。
    const alias = `@图片${aliasIndex}`
    inferredPack[alias] = label
    aliasMap[rawAlias] = alias
    aliasIndex += 1
  }

  const replacementEntries = Object.entries(inferredPack).map(([alias, label]) => {
    const name = cleanReferenceAssetName(label)
    const typePrefix = label.includes('场景') ? '场景' : label.includes('道具') ? '道具' : label.includes('特效') ? '特效' : label.includes('UI') ? 'UI' : '人物'
    return { alias, label, name, typePrefix }
  })

  let next = prompt
  const aliasPlaceholders: Array<{ placeholder: string; alias: string }> = []
  for (const [rawAlias, alias] of Object.entries(aliasMap)) {
    if (rawAlias === alias || !rawAlias.startsWith('@')) continue
    const placeholder = `__SEEDANCE_ALIAS_${aliasPlaceholders.length}__`
    aliasPlaceholders.push({ placeholder, alias })
    next = next.replaceAll(rawAlias, placeholder)
  }
  for (const { placeholder, alias } of aliasPlaceholders) {
    next = next.replaceAll(placeholder, alias)
  }
  const originalAliasLines = prompt.match(/^-\s*@(?!图片)([^\s=＝]+)\s*[=＝]\s*([^\n]+)$/gmu) ?? []
  originalAliasLines
    .map((line) => {
      const match = line.match(/^-\s*(@(?!图片)[^\s=＝]+)\s*[=＝]\s*([^\n]+)$/u)
      if (!match) return undefined
      const aliasName = cleanReferenceAssetName(match[1].replace(/^@/u, ''))
      const labelName = cleanReferenceAssetName(match[2] ?? '')
      const found = replacementEntries.find((item) => (
        assetReferenceLabelMatches(labelName, item.name)
        || normalizeName(item.name) === normalizeName(aliasName)
        || normalizeName(item.name) === normalizeName(labelName)
      ))
      return found ? { rawAlias: match[1], targetAlias: found.alias } : undefined
    })
    .filter((item): item is { rawAlias: string; targetAlias: string } => Boolean(item))
    .sort((a, b) => b.rawAlias.length - a.rawAlias.length)
    .forEach(({ rawAlias, targetAlias }) => {
      next = next.replaceAll(rawAlias, targetAlias)
    })
  for (const item of replacementEntries) {
    if (!item.name) continue
    const escapedName = item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const typed = new RegExp(`@?(?:人物|角色|场景|道具|特效|UI)[：:]${escapedName}`, 'g')
    next = next.replace(typed, item.alias)
    next = next.replace(new RegExp(`参考\\s+${escapedName}\\s+的`, 'g'), `参考 ${item.alias} 的`)
  }

  next = next.replace(/^-\s*@?(?:人物|角色|场景|道具|特效|UI)[：:]([^\n=＝]+)[=＝]([^\n]+)$/gmu, (line, rawName: string, rawLabel: string) => {
    const name = cleanReferenceAssetName(rawName)
    const found = replacementEntries.find((item) => normalizeName(item.name) === normalizeName(name))
    return found ? `- ${found.alias} = ${rawLabel.trim()}` : line
  })

  return { prompt: next, referencePack: inferredPack }
}

export function normalizeSeedancePromptAssetReferences(prompt: string) {
  return normalizeSequencePromptAssets(prompt).prompt
}

function analysisFromWorkflow(workflow: SeedanceWorkflowResult, knownAssetNames: string[] = [], assetCatalog?: AssetEntityDetail[]): SeedanceAnalysis {
  const catalog = assetCatalog ?? listAssetEntities({ includeArchived: false })
    .filter((entity) => entity.type === 'character' || entity.type === 'scene' || entity.type === 'prop')
  if (Array.isArray(workflow.sequences) && workflow.sequences.length) {
    const sceneNamesBySceneId = sequenceSceneNameFallbacks(workflow.sequences, workflow.reference_pack, catalog)
    return {
      cards: workflow.sequences.map((sequence, index) => {
        const normalized = normalizeSequencePromptAssets(String(sequence.seedance_prompt ?? '').trim(), sequence.reference_pack ?? workflow.reference_pack)
        const prompt = sanitizeUnknownAssetMentions(normalized.prompt, knownAssetNames)
        const referencePack = normalized.referencePack
        const includedShots = Array.isArray(sequence.included_shots) ? sequence.included_shots.join('、') : ''
        const characterNames = namesFromReferencePackByType(referencePack, prompt, 'character', catalog)
        const sceneNames = namesFromReferencePackByType(referencePack, prompt, 'scene', catalog)
        const inheritedSceneNames = sceneNames.length || isNonPhysicalSceneSequence(sequence, prompt)
          ? sceneNames
          : sceneNamesBySceneId.get(String(sequence.scene_id ?? '').trim()) ?? []
        const propNames = sequencePropNames(sequence, referencePack, prompt, catalog)
        return {
          title: String(sequence.sequence_id || `SEQ${String(index + 1).padStart(2, '0')}`),
          description: [sequence.sequence_function, includedShots ? `包含镜头：${includedShots}` : ''].filter(Boolean).join('｜'),
          duration: Number(sequence.duration_seconds ?? 8),
          character_names: characterNames,
          scene_names: inheritedSceneNames,
          prop_names: propNames,
          prompt,
        }
      }),
    }
  }
  if (Array.isArray(workflow.shots) && workflow.shots.length) {
    return {
      cards: workflow.shots.map((shot, index) => {
        const prompt = sanitizeUnknownAssetMentions(
          formatTimeSegmentPrompt(shot, String(shot.seedance_prompt ?? '').trim(), workflow.reference_pack),
          knownAssetNames
        )
        const mentions = extractAssetMentions(prompt)
        return {
          title: String(shot.shot_id || `SH${String(index + 1).padStart(2, '0')}`),
          description: [shot.shot_function, shot.action, shot.emotion].filter(Boolean).join('｜'),
          duration: Number(shot.duration_seconds ?? 5),
          character_names: Array.isArray(shot.characters) ? shot.characters.map(String).filter(Boolean) : mentions,
          scene_names: shot.location ? [String(shot.location)] : namesFromRequiredAssets(shot.required_assets, '场景'),
          prop_names: namesFromRequiredAssets(shot.required_assets, '道具'),
          prompt,
        }
      }),
    }
  }
  return { cards: Array.isArray(workflow.cards) ? workflow.cards : [] }
}

export async function analyzeSeedanceScript(
  projectId: string,
  script: string,
  onProgress?: (progress: number, stage: string) => void
): Promise<SeedanceBoard> {
  let analysis: SeedanceAnalysis
  let workflowResult: SeedanceWorkflowResult | undefined
  const catalog = listAssetEntities({ includeArchived: false })
    .filter((entity) => entity.type === 'character' || entity.type === 'scene' || entity.type === 'prop')
  const assetList = catalog
    .map((entity) => `${entity.type === 'character' ? '人物' : entity.type === 'scene' ? '场景' : '道具'}：${entity.display_name}`)
    .slice(0, 120)
    .join('\n')
  const deterministicCues = extractScriptCues(script)
  const deterministicCuePayload = deterministicCues.map((cue, index) => ({
    cue_id: cue.id,
    speaker: cue.speaker,
    type: cue.type,
    text: cue.text,
    source_order: index + 1,
    source_index: cue.index,
  }))
  const deterministicDuration = deterministicScriptDuration(script, deterministicCues)
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    analysis = fallbackCards(script)
  } else if (process.env.SEEDANCE_DETERMINISTIC_PLANNING === 'true') {
    const deterministic = deterministicSeedanceAnalysis(script)
    analysis = deterministic.analysis
    workflowResult = deterministic.workflow
  } else {
    try {
      const requestStep = async (stepName: string, instruction: string, input: unknown, temperature = 0.25) => {
        const response = await client.chat.completions.create({
          model: config.llm.seedanceModel,
          messages: [
            { role: 'system', content: seedanceSystemPrompt(script) },
            {
              role: 'user',
              content: [
                `当前执行步骤：${stepName}`,
                '',
                '请严格按照系统消息里的原始 Skill 执行本步骤，不要跳步，不要改写 Skill 规则。',
                '',
                communicationDeviceDirective(script),
                '',
                instruction,
                '',
                '可用资产库名称如下。最终 Prompt 必须继续使用 @图片 编号；但 @图片 只能指向下方资产库里真实存在的图片类人物/场景/道具资产：',
                assetList || '暂无资产',
                '',
                '【资产引用硬规则】',
                '1. 每条 Sequence 的 reference_pack 和 seedance_prompt【资产引用】必须只包含本条实际使用且资产库存在的图片资产。',
                '2. 每条 Sequence 都必须从 @图片1 重新连续编号，不允许跳号，不允许出现超过本条 reference_pack 数量的编号，例如只有 3 张图时禁止写 @图片4、@图片10。',
                '3. 缺失资产、抽象特效、UI 设想、文字说明不能占用 @图片 编号；只能在资产映射表中用文字标注缺失，不得进入 reference_pack 或 seedance_prompt。',
                '4. 物理场景 Sequence 必须引用当前场景资产；如果资产库中存在对应场景，reference_pack、【资产引用】和镜头正文都必须包含该场景 @图片。',
                '5. 最终质量门发现幽灵引用、跳号、场景漏引用时，必须直接修正 JSON 和 prompt，不允许只写 PASS。',
                `6. 程序已从原剧本确定性提取 ${deterministicCuePayload.length} 条声音 cue；不得删减、合并或改写原文。`,
                `7. 程序估算自然成片时长下限为 ${deterministicDuration} 秒。模型可以增加必要表演停顿，但不得低于此下限。`,
                '',
                '输入数据：',
                typeof input === 'string' ? input : JSON.stringify(input, null, 2),
                '',
                '只输出合法 JSON，不要输出 markdown。',
              ].join('\n'),
            },
          ],
          temperature,
          max_tokens: stepName.includes('场次镜头规划') ? 3000 : stepName.includes('第 1-7 步') ? 6000 : 18000,
          thinking: { type: 'disabled' },
        } as any) as Awaited<ReturnType<typeof client.chat.completions.create>> & { choices: Array<{ message?: { content?: string | null } }> }
        const content = response.choices[0]?.message?.content ?? ''
        return parseSeedanceStepJson(stepName, content)
      }

      if (process.env.SEEDANCE_SEGMENTED_LLM !== 'false') {
        const segmented = await analyzeSeedanceScriptSegmentedLlm(script, assetList, onProgress)
        analysis = segmented.analysis
        workflowResult = segmented.workflow
      } else {
      onProgress?.(18, '正在理解剧本、拆分场次和关键节拍')
      const planningSections = splitScriptPlanningSections(script)
      const plannedSections = await Promise.all(planningSections.map(async (section, sectionIndex) => {
        const nextStart = planningSections[sectionIndex + 1]?.start ?? script.length + 1
        const sectionCues = deterministicCuePayload.filter((cue) => Number(cue.source_index) >= section.start && Number(cue.source_index) < nextStart)
        const raw = await requestStep(
          `场次镜头规划 ${sectionIndex + 1}/${planningSections.length}：${section.title}`,
          [
            '只规划当前剧本段落，输出紧凑 JSON，不处理其他段落。',
            '顶层字段固定为：story_understanding、scene_breakdown、shot_table、estimated_total_duration_seconds、duration_reason。',
            'shot_table 每项只保留：physical_location、duration_seconds、shot_function、description、dialogue_os、source_cue_ids、characters、required_assets。',
            '中文对白按约 4 字/秒并增加至少 0.8 秒表演停顿；长对白需要拆镜头或增加时长。',
            '当前段落若含多个实体地点（例如小桥、茶饮店、花店），必须按地点分别建立镜头，动作不得串位。',
            '图鉴/卡牌介绍必须保留画面和完整 VO。',
          ].join('\n'),
          { script_section: section.text, source_cues: sectionCues }
        )
        return normalizeStepOneResult(raw)
      }))
      let globalShotIndex = 0
      const step1: SeedanceWorkflowResult = {
        story_understanding: plannedSections[0]?.story_understanding,
        scene_breakdown: plannedSections.flatMap((item) => item.scene_breakdown ?? []),
        shot_table: plannedSections.flatMap((item, sectionIndex) => (item.shot_table ?? []).map((shot) => ({
          ...(shot as Record<string, unknown>),
          shot_id: `SH${String(++globalShotIndex).padStart(2, '0')}`,
          scene_id: `S${sectionIndex + 1}`,
        }))),
        estimated_total_duration_seconds: plannedSections.reduce((sum, item) => sum + Number(item.estimated_total_duration_seconds ?? 0), 0),
        duration_style: '按场次与对白自然时长规划',
        duration_reason: plannedSections.map((item) => item.duration_reason).filter(Boolean).join('；'),
      }
      step1.source_cues = deterministicCuePayload
      step1.required_special_sections = [
        /精灵图鉴[:：]/u.test(script) ? '精灵图鉴' : '',
      ].filter(Boolean)
      step1.estimated_total_duration_seconds = Math.max(
        deterministicDuration,
        Number(step1.estimated_total_duration_seconds ?? 0)
      )

      onProgress?.(40, '正在合并 Sequence 分组')
      const rawStep2 = await requestStep(
        '第 8 步：Sequence 分组表',
        [
          '基于上一步的导演节拍表和镜头表，执行原 Skill 第 8 步。',
          '',
          '【段数硬约束】',
          '1. 硬容量底线：sequence_count × 15 ≥ estimated_total_duration_seconds。不满足才必须拆分；14s 仅作为推荐平均时长，用于保留剪辑余量。',
          '2. 每条 Sequence ≤ 15s（Seedance 2.0 硬上限）。普通 8-15s；强情绪/闪回/图鉴卡独立 5-8s；连续动作链 12-15s。',
          '3. 需要 > 15s 的内容必须拆成 2 段。',
          '4. 不为凑时长把无关镜头硬塞进同一 Sequence。',
          '5. 每个 source_cues 的 cue_id 必须分配到某个 Sequence，不允许遗漏；如果一条 Sequence 因包含太多 cue 导致信息拥挤，拆成更多 Sequence。',
          '6. 每条物理场景 Sequence 必须输出 continuity_state。分组跨过新角色入场、角色离场或重要姿态转换时，必须在相邻段的首尾状态和 transition_from_previous 中明确承接。',
          '7. 每条 Sequence 的 duration_seconds 必须不小于其全部对白/OS/VO 的自然朗读时长；无法在 15 秒内说完时必须拆分。',
          '8. 精灵图鉴、人物图鉴、卡牌介绍、闪回和不同实体地点必须独立分段，禁止仅把漏掉的 VO 追加到其他场景卡片末尾。',
          '',
          CROSS_SEQUENCE_CONTINUITY_RULES,
          '',
          'duration_check_result 必须验证：① sequence_count × 15 ≥ estimated_total_duration_seconds；② 每条 ≤ 15s。正常情况下仍尽量把平均时长控制在约 14s。',
        ].join('\n'),
        { script, previous_result: step1 }
      )
      let step2 = normalizeSequenceStep(rawStep2)
      if (!step2.sequences?.length) {
        const autoSequences = autoGroupSequencesFromShots(step1)
        if (autoSequences.length) {
          console.warn(`[Seedance] 模型未返回 Sequence 分组，已根据 shot_table 自动生成 ${autoSequences.length} 条 Sequence`)
          step2 = { ...step2, sequences: autoSequences, sequence_count: autoSequences.length }
        }
      }

      onProgress?.(56, '正在撰写导演执行版 Seedance Prompt')
      const rawStep3 = await requestStep(
        '第 9-10 步：Sequence Prompt 草稿与 Seedance 2.0 专项优化',
        [
          '基于前两步结果，执行原 Skill 第 9 步和第 10 步。',
          '',
          '【镜头改写规则】',
          '每个镜头用导演叙述式段落写，先判断景别、画面可见范围和角色形态，再选择表演细节。脸部特写重点写眼神、眉眼、嘴角、呼吸和停顿；中近景可写肩膀、手势、上身重心和道具互动；全身/动作镜头写姿态、运动方向、动作节奏和剪影；远景/大全景只写角色位置、移动趋势、群体关系和整体氛围。不要机械套用“面部、手部、身体、视线”四项，不要在画面看不到的地方补动作。精灵角色默认悬浮/漂浮/绕飞，身体外轮廓带自然克制的轻微灵力外发光。',
          '镜头景别必须根据情绪和动作自然变化：建立空间可用全景/远景，动作推进可用中景/中近景，犹豫、紧张、震惊、下定决心、难过等情绪节点优先考虑近景、脸部特写、眼睛大特写、嘴角/指尖/呼吸细节特写；不要机械平均，不要所有镜头都是中景、平视、固定、中心构图，也不要为了表演丰富而把不可见细节塞进当前镜头。',
          CINEMATIC_EMOTION_SHOT_RULES,
          '涉及精灵通讯卡时，通讯卡必须悬浮在角色单手前方约 10-20cm，保持精灵单只手掌大小，同一角色前后比例一致；角色只能用指尖闪电状灵力连接悬浮通讯卡输入或发送信息，手掌和手指不得接触卡片。禁止写“拿着、捧着、托住、贴在胸前、触摸屏幕、点按、滑动、按键、按钮输入、屏幕显示文字、输入框、对话框、字幕、消息泡泡、文字清晰可读”；消息内容只通过阅读者面部表情表演和旁白 OS 表达。',
          '同一 Sequence 内场景背景必须稳定，沿用场景资产的空间布局、光源方向和主要陈设；不要让背景变老、漂移、换地点或变成无关空间。',
          '【资产引用重建规则】每条 Sequence 的 reference_pack 必须按本条实际使用的真实图片资产从 @图片1 连续编号；禁止继承全片固定编号，禁止跳号，禁止为缺失资产、抽象冰霜特效、UI 设想创建 @图片。物理场景 Sequence 必须把当前场景资产写入 reference_pack、【资产引用】和镜头正文。',
          '【声音和信息保留规则】剧本中的每一句角色对白、OS、VO、屏幕/输入栏/收到消息文字都必须进入对应镜头，不能漏句、合并丢信息或只写成动作。角色真正开口说的话写“角色对白（口型同步）”；OS、VO、通讯卡消息、屏幕文字转述写“旁白OS/画外音VO（不要求角色张嘴）”；现场可见角色说话不能写成通讯消息旁白。',
          '【原文事实锁定规则】逐镜保持角色主体、动作对象、道具来源、持有/佩戴/递交关系和场景不变。不得把相似角色互换，不得把角色身上的道具改成橱窗或摊位商品，不得因缺少资产而用其他人物或道具顶替。括号动作和舞台说明只写入画面动作，绝不能标成角色对白、OS 或 VO。',
          '【表演克制规则】每个镜头选择一个主表演信息，必要时最多增加一个辅助反应；不得为了丰富而同时堆叠眼神、眉毛、嘴角、呼吸、肩膀、手指、悬浮高度和外轮廓光。不得写剧本、上下文或人物设定没有依据的心理动机；证据不足时使用中性可见动作。',
          '每条 seedance_prompt 必须包含 cue_coverage 字段或等效说明，列出本 Sequence 覆盖了哪些 cue_id；如果通讯卡画面不能显示文字，必须把该文字完整放入旁白OS。',
          '',
          CROSS_SEQUENCE_CONTINUITY_RULES,
          '',
          '【15s 硬上限】',
          '【镜头列表】声明的总时长必须 ≤ 15s。超过则回到 step2 拆成 2 段。',
          '',
          '每条 seedance_prompt 必须包含六模块格式。输出字段详见 Skill 定义。【资产引用】模块必须与本条 reference_pack 完全一致；镜头正文中出现的每个 @图片N 都必须在 reference_pack 中存在。',
        ].join('\n'),
        { script, step1, step2 },
        0.4
      )
      const step3 = normalizeSequenceStep(rawStep3)

      onProgress?.(72, '正在进行质量门检查和脑内预演')
      const rawStep4 = await requestStep(
        '第 11-13 步：质量门检查、最终 JSON、可复制 Prompt 列表',
        [
          '基于前三步结果，执行原 Skill 第 11 步到第 13 步。',
          '',
          '【脑内预演 — 每条 seedance_prompt 自检】',
          '1. 动作链是否按时间顺序描述？运镜是否有矛盾（如"固定"+"环绕"）？',
          '2. 每个时间段动作量是否在给定秒数内可完成（1拍≈2.5s）？',
          '3. 景别是否服务情绪，有没有全部变成中景/平视/固定/中心构图？情绪节点是否合理使用近景、特写或眼睛/指尖细节？',
          '4. 每条 Sequence 是否至少有一个服务情绪的近景/特写/大特写？特写是否给角色表演而不只是道具？',
          '5. 仅当原剧本明确涉及通讯卡/精灵通讯器时，检查通讯卡是否始终悬浮在单手前方且没有任何文字/对话框/字幕；原剧本写手机时必须保留手机，不得替换。',
          '6. 背景空间是否沿用场景资产且不漂移、不换地点？',
          '7. 资产引用是否真实且连续？reference_pack、【资产引用】、镜头正文三处是否完全一致？是否存在 @图片10、跳号、越界编号、缺失资产编号、抽象特效编号？如有必须删除或重排编号。',
          '8. 物理场景 Sequence 是否引用了当前场景资产？如果镜头发生在花店、街道、房间等真实场景，必须在 reference_pack、【资产引用】和镜头正文中引用场景 @图片。',
          '9. 剧本中的每一句对白、OS、VO、通讯消息和输入内容是否都保留？OS/VO 是否错误写成口型同步？如有错误必须修正。',
          '10. source_cues 里的 cue_id 是否全部被最终 sequences 覆盖？如果没有，必须把缺失 cue 补入最合适的 Sequence，必要时拆分 Sequence。',
          '11. 跨 Sequence 角色在场、姿态、位置、朝向和道具是否承接？是否出现未离场角色在中景/全景无故消失，或无过渡的坐→站、躺→悬浮、位置瞬移、道具消失？有问题必须修正 continuity_state、reference_pack、【连续性承接】和镜头正文。',
          '12. 所有"不要XX"改为正向描述。表演细节必须具体，但要符合景别和画面可见范围：特写写微表情和呼吸，中近景写身体语言或道具互动，远景写位置、运动趋势和氛围反应；不得机械凑满固定公式，不得原句照搬表演示例。',
          '12a. 逐镜回对剧本事实链：人物、动作对象、道具来源、持有/佩戴/递交关系和场景是否完全一致？是否因资产缺失或画面美化而发生替换？如有必须恢复原文。',
          '12b. 是否把括号动作、展示伤疤、哭笑、停顿或舞台说明写成了口型同步对白/OS/VO？是否加入了没有原文依据的犹豫、坚定、骄傲、痛苦等心理结论？如有必须改为画面动作或中性可见反应。',
          '12c. 每镜是否只保留一个主表演信息和最多一个辅助反应？是否重复堆叠眼神、嘴角、肩膀、呼吸、悬浮高度和外轮廓光？如有必须删减。',
          '13. 发现问题 → 直接给出修正后的 prompt，不只提意见。',
          '14. 【强制】opening_props / closing_props 必须是 JSON 字符串数组，例 ["手机"]、["笔","作业"]、[]；禁止写成单个字符串（如 "手机"）、空串、null 或数字；多道具用逗号/顿号分隔的字符串同样非法，必须展开为数组。',
          '',
          '执行 Skill 第 11 步的完整质量门检查（17 项）和第 11.1 步的剪辑连续性检查（8 项）。',
          '输出最终完整 JSON，保留前面步骤的核心字段。不要为迎合固定段数或时长改写 Skill 规则。',
        ].join('\n'),
        { script, step1, step2, step3 }
      )
      const step4 = normalizeSequenceStep(rawStep4)

      workflowResult = normalizeWorkflowResult({
        ...step1,
        ...step2,
        ...step3,
        ...step4,
        sequences: (step4.sequences ?? step3.sequences) as SeedanceWorkflowSequence[] | undefined,
        workflow_steps: { step1, step2, step3, step4 },
      })
      // 中文说明：4 步管线常在 step3/step4 重新组装 sequences 时丢失 step2 已写入的 continuity_state，
      // 这里从 step2/step3 回填到 final sequences，避免重试才有机会补齐。
      workflowResult = mergeContinuityStateFromSteps(workflowResult, step2, step3)

      // 结构校验 + 段数不足时自动重试（最多 2 次）
      let retry = 0
      while (retry < 2) {
        const issues = validateWorkflowStructure(workflowResult, catalog.map((entity) => entity.display_name))
        if (!issues.length) break

        const hasRetryableIssue = issues.some((i) => (
          i.includes('缺少最终 sequences 数组') ||
          i.includes('段数不足') ||
          i.includes('超过 Seedance 2.0 的 15s 硬上限') ||
          i.includes('continuity_state') ||
          i.includes('【连续性承接】') ||
          i.includes('characters_present') ||
          i.includes('character_states') ||
          i.includes('opening_props/closing_props') ||
          i.includes('transition_from_previous') ||
          i.includes('scene_continuity_id') ||
          i.includes('首尾姿态/位置/朝向') ||
          i.includes('无故消失') ||
          i.includes('在场角色') ||
          i.includes('关系镜头') ||
          i.includes('总时长不足') ||
          i.includes('无法自然说完') ||
          i.includes('漏掉镜头') ||
          i.includes('漏掉声音 cue') ||
          i.includes('缺少独立')
        ))
        if (!hasRetryableIssue) {
          // 非可重试问题（如缺六模块），直接报错
          await writeSeedanceFailedWorkflowReport(projectId, script, workflowResult, issues)
          throw new Error(`Seedance Skill 输出结构不完整：${issues.join('；')}`)
        }

        // 段数不足或单段超 15s → 重试 Step 2+3+4
        retry += 1
        const estimatedTotal = Number(workflowResult.estimated_total_duration_seconds ?? 0)
        const currentCount = Number(workflowResult.sequence_count ?? 0)
        const minRequired = Math.ceil(estimatedTotal / 15)
        const over15sCount = issues.filter((i) => i.includes('超过 Seedance 2.0 的 15s 硬上限')).length
        console.error(`Seedance 结构校验失败，自动重试 (${retry}/2)：${issues.join('；')}`)
        onProgress?.(40, `结构校验未通过，自动修正重试 (${retry}/2)`)
        const rawRetryStep2 = await requestStep(
          `第 8 步（修正重试 ${retry}）：Sequence 分组表 — 必须 ≥ ${minRequired} 段，每条 ≤ 15s`,
          [
            `上一次问题：${issues.join('；')}`,
            '',
            '重新执行分组，必须满足：',
            `1. Sequence 总数 ≥ ${minRequired} 段（${estimatedTotal}s ÷ 15s/段，按平台硬上限计算；平均时长仍建议约 14s）`,
            '2. 每条 Sequence ≤ 15s。超过则拆成 2 段。',
            '3. 强情绪/闪回/图鉴卡独立 5-8s；不合并不同场景的镜头。',
            '4. 每个 source_cues 的 cue_id 必须分配到某个 Sequence，不允许遗漏；如果一条 Sequence 信息太拥挤，继续拆分。',
            '5. 修正所有跨段连续性问题：每条物理场景 Sequence 输出完整 continuity_state，同场景未离场角色必须继续列入 characters_present，并保留首尾姿态、位置、朝向和道具状态。',
            '6. 按程序给出的自然时长下限重新分配时长；任何一条对白无法在 15 秒内自然说完时，拆成多个 Sequence。',
            '7. 精灵图鉴、人物图鉴、卡牌介绍以及不同实体地点必须独立分段，并覆盖镜头表中的全部 shot_id。',
            '',
            CROSS_SEQUENCE_CONTINUITY_RULES,
            '',
            'duration_check_result 必须验证段数底线和单条时长。',
          ].join('\n'),
          { script, previous_result: step1 }
        )
        const retryStep2 = normalizeSequenceStep(rawRetryStep2)

        onProgress?.(56, `正在重新撰写 Seedance Prompt（修正重试 ${retry}/2）`)
        const rawRetryStep3 = await requestStep(
          '第 9-10 步：Sequence Prompt 草稿与 Seedance 2.0 专项优化',
          [
            '基于新的分组结果，重新生成所有 Sequence Prompt。',
            '',
            '【镜头改写规则】',
            '每个镜头用导演叙述式段落写，先判断景别、画面可见范围和角色形态，再选择表演细节。脸部特写重点写眼神、眉眼、嘴角、呼吸和停顿；中近景可写肩膀、手势、上身重心和道具互动；全身/动作镜头写姿态、运动方向、动作节奏和剪影；远景/大全景只写角色位置、移动趋势、群体关系和整体氛围。不要机械套用“面部、手部、身体、视线”四项，不要在画面看不到的地方补动作。精灵角色默认悬浮/漂浮/绕飞，身体外轮廓带自然克制的轻微灵力外发光。',
            '镜头景别必须根据情绪和动作自然变化：建立空间可用全景/远景，动作推进可用中景/中近景，犹豫、紧张、震惊、下定决心、难过等情绪节点优先考虑近景、脸部特写、眼睛大特写、嘴角/指尖/呼吸细节特写；不要机械平均，不要所有镜头都是中景、平视、固定、中心构图，也不要为了表演丰富而把不可见细节塞进当前镜头。',
            CINEMATIC_EMOTION_SHOT_RULES,
            '涉及精灵通讯卡时，通讯卡必须悬浮在角色单手前方约 10-20cm，保持精灵单只手掌大小，同一角色前后比例一致；角色只能用指尖闪电状灵力连接悬浮通讯卡输入或发送信息，手掌和手指不得接触卡片。禁止写“拿着、捧着、托住、贴在胸前、触摸屏幕、点按、滑动、按键、按钮输入、屏幕显示文字、输入框、对话框、字幕、消息泡泡、文字清晰可读”；消息内容只通过阅读者面部表情表演和旁白 OS 表达。',
            '同一 Sequence 内场景背景必须稳定，沿用场景资产的空间布局、光源方向和主要陈设；不要让背景变老、漂移、换地点或变成无关空间。',
            '【资产引用重建规则】每条 Sequence 的 reference_pack 必须按本条实际使用的真实图片资产从 @图片1 连续编号；禁止继承全片固定编号，禁止跳号，禁止为缺失资产、抽象冰霜特效、UI 设想创建 @图片。物理场景 Sequence 必须把当前场景资产写入 reference_pack、【资产引用】和镜头正文。',
            '【声音和信息保留规则】剧本中的每一句角色对白、OS、VO、屏幕/输入栏/收到消息文字都必须进入对应镜头，不能漏句、合并丢信息或只写成动作。角色真正开口说的话写“角色对白（口型同步）”；OS、VO、通讯卡消息、屏幕文字转述写“旁白OS/画外音VO（不要求角色张嘴）”；现场可见角色说话不能写成通讯消息旁白。',
            '【原文事实锁定规则】逐镜保持角色主体、动作对象、道具来源、持有/佩戴/递交关系和场景不变。不得把相似角色互换，不得把角色身上的道具改成橱窗或摊位商品，不得因缺少资产而用其他人物或道具顶替。括号动作和舞台说明只写入画面动作，绝不能标成角色对白、OS 或 VO。',
            '【表演克制规则】每个镜头选择一个主表演信息，必要时最多增加一个辅助反应；不得堆叠固定微表情组合，不得写原文没有依据的心理动机。证据不足时使用中性可见动作，灵力光效只在剧情确实需要时变化。',
            '每条 seedance_prompt 必须包含 cue_coverage 字段或等效说明，列出本 Sequence 覆盖了哪些 cue_id；如果通讯卡画面不能显示文字，必须把该文字完整放入旁白OS。',
            '',
            CROSS_SEQUENCE_CONTINUITY_RULES,
            '',
            '每条 seedance_prompt 必须包含六模块格式。输出字段详见 Skill 定义。【资产引用】模块必须与本条 reference_pack 完全一致；镜头正文中出现的每个 @图片N 都必须在 reference_pack 中存在。',
            '【强制】每条 Sequence 输出必须保留从 retryStep2 传入的 continuity_state 字段（characters_present、characters_enter、characters_exit、characters_offscreen、character_states、transition_from_previous），不得在改写 seedance_prompt 时丢弃，否则后续校验会失败。',
            '【强制】opening_props / closing_props 必须是 JSON 字符串数组，例 ["手机"]、["笔","作业"]、[]；禁止写成单个字符串（如 "手机"）、空串、null 或数字；多道具用半角逗号或中文顿号分隔的字符串同样非法，必须展开为数组。',
          ].join('\n'),
          { script, step1, retryStep2 },
          0.4
        )
        const retryStep3 = normalizeSequenceStep(rawRetryStep3)

        onProgress?.(72, `正在进行质量门检查（修正重试 ${retry}/2）`)
        const rawRetryStep4 = await requestStep(
          '第 11-13 步：质量门检查、最终 JSON、可复制 Prompt 列表',
          [
            '基于前三步结果，执行原 Skill 第 11 步到第 13 步。',
            '',
            '【脑内预演】',
            '1. 动作链时间顺序是否正确？有无运镜矛盾？动作量是否在秒数内可完成（1拍≈2.5s）？',
            '2. 景别是否服务情绪，有没有全部变成中景/平视/固定/中心构图？情绪节点是否合理使用近景、特写或眼睛/指尖细节？',
            '3. 每条 Sequence 是否至少有一个服务情绪的近景/特写/大特写？特写是否给角色表演而不只是道具？',
            '4. 仅当原剧本明确涉及通讯卡/精灵通讯器时，检查通讯卡是否始终悬浮在单手前方且没有任何文字/对话框/字幕；原剧本写手机时必须保留手机，不得替换。',
            '5. 背景空间是否沿用场景资产且不漂移、不换地点？',
            '6. 资产引用是否真实且连续？reference_pack、【资产引用】、镜头正文三处是否完全一致？是否存在 @图片10、跳号、越界编号、缺失资产编号、抽象特效编号？如有必须删除或重排编号。',
            '7. 物理场景 Sequence 是否引用了当前场景资产？如果镜头发生在花店、街道、房间等真实场景，必须在 reference_pack、【资产引用】和镜头正文中引用场景 @图片。',
            '8. 剧本中的每一句对白、OS、VO、通讯消息和输入内容是否都保留？OS/VO 是否错误写成口型同步？如有错误必须修正。',
            '9. source_cues 里的 cue_id 是否全部被最终 sequences 覆盖？如果没有，必须把缺失 cue 补入最合适的 Sequence，必要时拆分 Sequence。',
            '10. 跨 Sequence 角色在场、姿态、位置、朝向和道具是否承接？修正未离场角色消失、坐站躺跳变、位置瞬移和道具凭空消失，同步更新 continuity_state、reference_pack、【连续性承接】和镜头正文。',
            '11. 否定句改正向描述。表演细节必须具体，并符合景别和画面可见范围，不得机械凑固定公式，不得原句照搬表演示例。',
            '11a. 回对原文事实链，修正任何人物互换、道具来源转移、持有/佩戴/递交关系变化和资产缺失导致的替换。',
            '11b. 修正任何把括号动作或舞台说明写成对白/OS/VO的情况；删除没有剧本依据的心理结论，并把每镜表演收敛到一个主信息和最多一个辅助反应。',
            `12. 验证 sequence_count × 15 ≥ ${estimatedTotal} 是否成立。不成立才进一步拆分；14s 仅为推荐平均值。`,
            '13. 发现问题 → 直接给出修正后的 prompt。',
            '14. 【强制】每条 Sequence 的最终输出必须保留 retryStep2/retryStep3 传入的 continuity_state 字段（characters_present、characters_enter、characters_exit、characters_offscreen、character_states、transition_from_previous），这是质量门之前的必填项，缺一即失败。',
            '15. 【强制】opening_props / closing_props 必须是 JSON 字符串数组，例 ["手机"]、["笔","作业"]、[]；禁止写成单个字符串（如 "手机"）、空串、null 或数字；多道具用逗号/顿号分隔的字符串同样非法，必须展开为数组。这是数据格式硬规则，不允许任何例外。',
            '',
            '执行完整质量门检查（17 项）和剪辑连续性检查（8 项）。输出最终完整 JSON。',
          ].join('\n'),
          { script, step1, retryStep2, retryStep3 }
        )
        const retryStep4 = normalizeSequenceStep(rawRetryStep4)

        workflowResult = normalizeWorkflowResult({
          ...step1,
          ...retryStep2,
          ...retryStep3,
          ...retryStep4,
          sequences: (retryStep4.sequences ?? retryStep3.sequences) as SeedanceWorkflowSequence[] | undefined,
          workflow_steps: {
            step1,
            step2,
            step3,
            step4,
            retry,
            retryStep2,
            retryStep3,
            retryStep4,
          },
        })
        // 中文说明：retry 阶段同样会把 step2 的 continuity_state 丢光，从 retryStep2（分组表）回填。
        workflowResult = mergeContinuityStateFromSteps(workflowResult, retryStep2)
      }

      // 最终校验（非段数问题仍会报错）
      const finalIssues = validateWorkflowStructure(workflowResult, catalog.map((entity) => entity.display_name))
      if (finalIssues.length) {
        await writeSeedanceFailedWorkflowReport(projectId, script, workflowResult, finalIssues)
        throw new Error(`Seedance Skill 输出结构不完整：${finalIssues.join('；')}`)
      }
      analysis = analysisFromWorkflow(workflowResult, catalog.map((entity) => entity.display_name), catalog)
      const coverage = applyCueCoveragePatch(script, analysis)
      analysis = coverage.analysis
      workflowResult.coverage_audit = coverage.audit
      }
    } catch (error) {
      if (error instanceof SeedanceStepJsonError) {
        await writeSeedanceRawStepFailureReport(projectId, script, {
          stepName: error.stepName,
          issues: [error.message],
          rawContent: error.rawContent,
          extractedJson: error.extractedJson,
          repairedJson: error.repairedJson,
        })
      }
      console.error('Seedance 剧本拆分失败：', error)
      throw error instanceof Error
        ? error
        : new Error('Seedance 剧本拆分失败，请检查模型输出或稍后重试')
    }
  }

  const now = new Date().toISOString()
  const cards = (analysis.cards ?? []).map((rawItem, index) => {
    const item = cleanGeneratedCardAssetNames(rawItem)
    const cardWarnings = (workflowResult?.quality_warnings ?? [])
      .filter((warning) => warning.startsWith(`${item.title} `))
      .map((warning) => warning.replace(`${item.title} `, '').trim())
    const card: SeedanceCard = {
      id: `seedance_${nanoid(10)}`,
      index: index + 1,
      title: String(item.title ?? `视频片段 ${index + 1}`).trim() || `视频片段 ${index + 1}`,
      description: String(item.description ?? '').trim(),
      prompt: normalizeSoundDesignSection(cleanSeedanceVisiblePrompt(String(item.prompt ?? '').trim())),
      duration: Math.min(15, Math.max(4, Math.round(Number(item.duration ?? 5)))),
      aspect_ratio: '16:9',
      resolution: '480p',
      character_names: Array.isArray(item.character_names) ? item.character_names.map(String).filter(Boolean) : [],
      scene_names: Array.isArray(item.scene_names) ? item.scene_names.map(String).filter(Boolean) : [],
      prop_names: Array.isArray(item.prop_names) ? item.prop_names.map(String).filter(Boolean) : [],
      asset_catalog_file_ids: [],
      asset_catalog_excluded_file_ids: [],
      asset_bindings: [],
      status: 'draft',
      quality_warnings: cardWarnings,
      preview_versions: [],
      video_versions: [],
      reference_frames: [],
      continuity_references: [],
      local_references: [],
      created_at: now,
      updated_at: now,
    }
    const boundCard = { ...card, ...bindSeedanceCardAssets(card) }
    return {
      ...boundCard,
      prompt: writeVisibleAssetReferencesToPrompt(boundCard.prompt, boundCard.asset_bindings),
    }
  })

  return {
    project_id: projectId,
    source_script: script,
    workflow_result: workflowResult,
    cards,
    updated_at: now,
  }
}
