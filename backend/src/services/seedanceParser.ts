import fs from 'fs'
import path from 'path'
import OpenAI from 'openai'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import { listAssetEntities, type AssetEntityDetail } from './assetCatalogDb.js'
import type { SeedanceAssetBinding, SeedanceBoard, SeedanceCard } from '../types/index.js'

const client = new OpenAI({
  apiKey: config.llm.apiKey,
  baseURL: config.llm.baseUrl,
})

const SKILL_ROOT = path.resolve(process.cwd(), 'skills/seedance-workflow')
const MAIN_SKILL_PATH = path.join(SKILL_ROOT, 'script-to-seedance-storyboard/SKILL.md')
const SEEDANCE_SKILL_PATH = path.join(SKILL_ROOT, 'reference-skills/seedance2-skill/zh/SKILL.md')

const COMMUNICATION_CARD_WORLD_RULES = [
  '【星卡梦少女基础世界观补充】',
  '1. 精灵角色默认悬浮、漂浮、滑行、绕飞，不像人类一样走路。',
  '2. 每个精灵角色的身体外轮廓都有轻微外发光，像柔和灵力包裹角色边缘；发光应自然、克制，不要变成强烈霓虹描边。',
  '',
  '【星卡梦少女世界观补充：精灵通讯卡】',
  '1. 精灵世界里的通讯器不是手机，而是一张悬浮通讯卡。通讯卡尺寸必须固定为“精灵单只手掌大小”，宽高比例接近小卡牌，只能被一只手轻松托住或悬浮在一只手前方；同一角色前后镜头里通讯卡比例必须一致，禁止忽大忽小，禁止画成手机、平板、书本、大屏幕或比脸还大的面板。',
  '2. 精灵输入文字时，不是手打字、按键或触摸屏幕，而是用手指引出细小闪电状灵力，把信息传送到面前漂浮的通讯卡中。seedance_prompt 必须写清“指尖闪电状灵力连接悬浮通讯卡”。',
  '3. 精灵阅读或输入信息时，画面重点应放在精灵表情、眼神、手指动作、身体姿态和情绪外化上；不要把镜头重点放在通讯卡屏幕内部的文字细节。',
  '4. 需要表达消息内容时，画面里不要出现对话泡泡、悬浮文字框、字幕、卡牌屏幕文字或任何可读文字；只拍阅读者的面部表情、眼神停顿、呼吸变化和身体反应，并用旁白 OS 把消息内容念出来。',
  '5. 通讯卡画面应像魔法卡片与轻量 UI 的结合：卡片悬浮、边缘有微弱灵光，可以有抽象光点、流光、符号化能量反应，但不允许出现对话泡泡、文字框、字幕或任何文字内容。',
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
  prompt_format?: string
  seedance_prompt?: string
}

interface SeedanceWorkflowResult {
  story_understanding?: unknown
  scene_breakdown?: unknown[]
  beats?: unknown[]
  director_beats?: unknown[]
  shot_table?: unknown[]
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
}

function normalizeName(value: string | undefined) {
  return (value ?? '')
    .toLowerCase()
    .replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '')
    .trim()
}

function entityNames(entity: AssetEntityDetail) {
  return [
    entity.display_name,
    ...entity.aliases.map((alias) => alias.alias),
  ].map(normalizeName).filter(Boolean)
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

function scoreEntity(entity: AssetEntityDetail, context: string, explicitNames: string[]) {
  const explicit = explicitNames.map(normalizeName).filter(Boolean)
  let score = 0
  for (const name of entityNames(entity)) {
    if (!name || name.length < 2) continue
    if (explicit.some((item) => item === name || item.includes(name) || name.includes(item))) score = Math.max(score, 100)
    else if (context.includes(name)) score = Math.max(score, 72)
  }
  return score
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

export function bindSeedanceCardAssets(card: SeedanceCard): Pick<SeedanceCard, 'asset_catalog_file_ids' | 'asset_bindings'> {
  const catalog = listAssetEntities({ includeArchived: false })
  const context = contextText(card)
  const mentionNames = extractAssetMentions(card.prompt)
  const groups: Array<{ type: 'character' | 'scene' | 'prop' | 'audio'; names: string[] }> = [
    { type: 'character', names: [...card.character_names, ...mentionNames] },
    { type: 'scene', names: [...card.scene_names, ...mentionNames] },
    { type: 'prop', names: [...card.prop_names, ...mentionNames] },
    { type: 'audio', names: [...card.character_names, ...mentionNames] },
  ]
  const bindings: SeedanceAssetBinding[] = []

  for (const group of groups) {
    const matches = catalog
      .filter((entity) => entity.type === group.type)
      .map((entity) => ({ entity, score: scoreEntity(entity, context, group.names) }))
      .filter((item) => item.score >= 72)
      .sort((a, b) => b.score - a.score)
      .slice(0, group.type === 'character' ? 5 : 3)

    for (const match of matches) {
      const binding = bindingForEntity(match.entity)
      if (binding && !bindings.some((item) => item.file_id === binding.file_id)) {
        bindings.push(binding)
      }
    }
  }

  const existingIds = new Set(card.asset_catalog_file_ids)
  for (const fileId of card.asset_catalog_file_ids) {
    const entity = catalog.find((candidate) => candidate.files.some((file) => file.id === fileId))
    const file = entity?.files.find((candidate) => candidate.id === fileId)
    if (!entity || !file || entity.type === 'costume' || entity.type === 'effect' || entity.type === 'video') continue
    if (entity.type === 'reference' && file.file_type !== 'image' && file.file_type !== 'reference') continue
    if (!bindings.some((item) => item.file_id === file.id)) {
      bindings.push({
        file_id: file.id,
        entity_id: entity.id,
        name: entity.display_name,
        type: entity.type === 'reference' ? 'reference' : entity.type,
        public_url: file.public_url,
      })
    }
  }

  for (const binding of bindings) existingIds.add(binding.file_id)

  return {
    asset_catalog_file_ids: Array.from(existingIds),
    asset_bindings: bindings,
  }
}

export function buildSeedanceReferencePrompt(card: SeedanceCard) {
  if (!card.asset_bindings.length) return card.prompt
  const imageBindings = card.asset_bindings.filter((binding) => binding.type !== 'audio')
  const audioBindings = card.asset_bindings.filter((binding) => binding.type === 'audio')
  const lines = imageBindings.map((binding, index) => {
    const role = binding.type === 'character' ? '人物形象' : binding.type === 'scene' ? '场景空间' : binding.type === 'reference' ? '参考图/关键帧' : '道具外观'
    return `@Image ${index + 1} 作为“${binding.name}”的${role}参考`
  })
  const audioLines = audioBindings.map((binding, index) => {
    const label = `@音频${index + 1}`
    return `${label} 作为“${binding.name}”的声音参考；当镜头中出现“${binding.name}”的角色对白时，优先参考 ${label} 的音色、语气和情绪质感。`
  })
  let convertedPrompt = card.prompt
  for (const [index, binding] of imageBindings.entries()) {
    // 中文说明：用户在卡片里写 @资产名，真正提交给 RunningHub 前转换成 @Image 编号。
    const escaped = binding.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    convertedPrompt = convertedPrompt.replace(new RegExp(`@${escaped}(?=$|[\\s，,。；;、：:\\n])`, 'g'), `@Image ${index + 1}`)
  }
  convertedPrompt = convertedPrompt.replace(/@图片(\d+)/g, (_match, numberText: string) => `@Image ${numberText}`)
  return [
    '全局参考素材：',
    ...lines,
    ...audioLines,
    '',
    convertedPrompt,
    '',
    '请保持所有参考素材的身份、造型、场景和道具一致，不出现水印、LOGO。',
  ].join('\n') + '\n\n' + COMMUNICATION_CARD_WORLD_RULES
}

function seedanceSystemPrompt() {
  const mainSkill = fs.existsSync(MAIN_SKILL_PATH)
    ? fs.readFileSync(MAIN_SKILL_PATH, 'utf-8')
    : ''
  const seedanceSkill = fs.existsSync(SEEDANCE_SKILL_PATH)
    ? fs.readFileSync(SEEDANCE_SKILL_PATH, 'utf-8')
    : ''
  return [
    '你是 Seedance 2.0 分镜工作流引擎。严格按下附 Skill 执行，不跳步、不自创规则。',
    '',
    '【主 Skill】',
    mainSkill,
    '',
    '【参考：Seedance 2.0 提示词指南】',
    seedanceSkill,
    '',
    '【执行约束】',
    '- 资产引用统一使用 @图片 编号体系。',
    '- 只输出合法 JSON，不输出解释或 markdown。',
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

function validateWorkflowStructure(workflow: SeedanceWorkflowResult) {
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
  if (estimatedTotal > 0 && sequenceCount > 0 && sequenceCount * 12 < estimatedTotal) {
    issues.push(
      `Sequence 段数不足：${sequenceCount} 段 × 12s/段 = ${sequenceCount * 12}s，无法覆盖预估总时长 ${estimatedTotal}s。` +
      `至少需要 ${Math.ceil(estimatedTotal / 12)} 段（按平均 12s/段计算，为 15s 上限留安全余量）。` +
      `请回到第 8 步拆分长 Sequence，确保段数底线满足：sequence_count × 12 ≥ estimated_total_duration_seconds。`
    )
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

function normalizeWorkflowResult(raw: unknown): SeedanceWorkflowResult {
  if (Array.isArray(raw)) return { sequences: raw as SeedanceWorkflowSequence[] }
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
    if (Array.isArray(candidate)) return { sequences: candidate as unknown as SeedanceWorkflowSequence[] }
    if (Array.isArray(candidate.sequences) || Array.isArray(candidate.shots) || Array.isArray(candidate.cards)) return candidate as SeedanceWorkflowResult
    const sequences = numericKeySequences(candidate)
    if (sequences.length) {
      return {
        ...(candidate as SeedanceWorkflowResult),
        sequences,
        sequence_count: Number((candidate as SeedanceWorkflowResult).sequence_count ?? sequences.length),
      }
    }
  }
  const sequences = numericKeySequences(value)
  if (sequences.length) {
    return {
      ...(value as SeedanceWorkflowResult),
      sequences,
      sequence_count: Number((value as SeedanceWorkflowResult).sequence_count ?? sequences.length),
    }
  }
  return value as SeedanceWorkflowResult
}

function cleanReferenceAssetName(value: string) {
  return String(value)
    .replace(/【[^】]*】/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/用户已提供|占位|缺失|建议补充/g, '')
    .replace(/角色资产图|场景资产图|道具资产图|群像构图资产图|资产图|参考图|角色形象|场景空间|道具外观/g, '')
    .replace(/[：:，,。；;\s]+$/g, '')
    .trim()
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

function inferReferencePackFromPrompt(prompt: string) {
  const pack: Record<string, string> = {}
  const lines = prompt.match(/^-\s*(?:@图片\d+\s*=\s*[^。\n]+|@(?!图片)[^\s=＝]+(?:\s*[=＝][^\n]+)?|@?(?:人物|角色|场景|道具|特效|UI)[：:][^\n=＝]+(?:[=＝][^\n]+)?)/gmu) ?? []
  let index = 1
  for (const line of lines) {
    const cleaned = line.replace(/^-\s*/, '').trim()
    const existingAlias = cleaned.match(/^(@图片\d+)\s*=\s*(.+)$/u)
    if (existingAlias) {
      pack[existingAlias[1]] = existingAlias[2].trim()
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
    const alias = /^@图片\d+$/u.test(rawAlias) ? rawAlias : `@图片${aliasIndex}`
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
  for (const [rawAlias, alias] of Object.entries(aliasMap)) {
    if (rawAlias !== alias && rawAlias.startsWith('@')) next = next.replaceAll(rawAlias, alias)
  }
  const originalAliasLines = prompt.match(/^-\s*@(?!图片)([^\s=＝]+)\s*[=＝]\s*([^\n]+)$/gmu) ?? []
  originalAliasLines.forEach((line, index) => {
    const match = line.match(/^-\s*(@(?!图片)[^\s=＝]+)\s*[=＝]\s*([^\n]+)$/u)
    const targetAlias = Object.keys(inferredPack)[index]
    if (match && targetAlias) next = next.replaceAll(match[1], targetAlias)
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

function analysisFromWorkflow(workflow: SeedanceWorkflowResult, knownAssetNames: string[] = []): SeedanceAnalysis {
  if (Array.isArray(workflow.sequences) && workflow.sequences.length) {
    return {
      cards: workflow.sequences.map((sequence, index) => {
        const normalized = normalizeSequencePromptAssets(String(sequence.seedance_prompt ?? '').trim(), sequence.reference_pack ?? workflow.reference_pack)
        const prompt = sanitizeUnknownAssetMentions(normalized.prompt, knownAssetNames)
        const referencePack = normalized.referencePack
        const includedShots = Array.isArray(sequence.included_shots) ? sequence.included_shots.join('、') : ''
        return {
          title: String(sequence.sequence_id || `SEQ${String(index + 1).padStart(2, '0')}`),
          description: [sequence.sequence_function, includedShots ? `包含镜头：${includedShots}` : ''].filter(Boolean).join('｜'),
          duration: Number(sequence.duration_seconds ?? 8),
          character_names: namesFromReferencePack(referencePack, '角色'),
          scene_names: namesFromReferencePack(referencePack, '场景'),
          prop_names: namesFromReferencePack(referencePack, '道具'),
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
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    analysis = fallbackCards(script)
  } else {
    try {
      const requestStep = async (stepName: string, instruction: string, input: unknown, temperature = 0.25) => {
        const response = await client.chat.completions.create({
          model: config.llm.model,
          messages: [
            { role: 'system', content: seedanceSystemPrompt() },
            {
              role: 'user',
              content: [
                `当前执行步骤：${stepName}`,
                '',
                '请严格按照系统消息里的原始 Skill 执行本步骤，不要跳步，不要改写 Skill 规则。',
                '',
                instruction,
                '',
                '可用资产库名称如下。最终 Prompt 必须继续使用 @图片 编号；资产库名称只用于理解“@图片1 是谁/是什么”：',
                assetList || '暂无资产',
                '',
                '输入数据：',
                typeof input === 'string' ? input : JSON.stringify(input, null, 2),
                '',
                '只输出合法 JSON，不要输出 markdown。',
              ].join('\n'),
            },
          ],
          temperature,
          max_tokens: 32000,
        })
        const content = response.choices[0]?.message?.content ?? ''
        return JSON.parse(extractJsonValue(content)) as Record<string, unknown>
      }

      onProgress?.(18, '正在理解剧本、拆分场次和关键节拍')
      const step1 = await requestStep(
        '第 1-7 步：剧本理解、场次拆分、关键节拍、导演节拍、镜头表、资产映射、逐镜头资产引用',
        [
          '执行原 Skill 第 1 步到第 7 步。输出字段详见 Skill 定义。',
          '',
          '【拆分密度底线 — 必须遵守】',
          '1. 1 拍 ≈ 2.5 秒。预估总时长 T 秒的剧本，导演节拍数 ≥ T/3 个。不同叙事目的的节拍不要合并。',
          '2. 时长参考：单动作/单表情 ≈ 5s，连贯动作组 ≈ 8s，含镜头转换叙事 ≈ 10s，完整叙事 ≤ 15s。',
          '3. 节拍计算：一个物理动作 = 1 拍；一次镜头运动 = 1 拍；一句短台词(≤10字) = 1 拍；同时发生的事合并为 1 拍。',
          '4. 拆分后自问：节拍内是否包含两个独立叙事目的？（是→拆）相邻节拍是否服务同一目的？（是→合并）当前总节拍数×平均时长是否覆盖剧本内容？（否→继续拆）',
          '',
          '不要生成最终 Seedance Prompt 或视频卡片。',
        ].join('\n'),
        { script }
      )

      onProgress?.(40, '正在合并 Sequence 分组')
      const step2 = await requestStep(
        '第 8 步：Sequence 分组表',
        [
          '基于上一步的导演节拍表和镜头表，执行原 Skill 第 8 步。',
          '',
          '【段数硬约束】',
          '1. 段数底线：sequence_count × 12 ≥ estimated_total_duration_seconds。不满足则优先拆分超过 12s 的长 Sequence。',
          '2. 每条 Sequence ≤ 15s（Seedance 2.0 硬上限）。普通 8-15s；强情绪/闪回/图鉴卡独立 5-8s；连续动作链 12-15s。',
          '3. 需要 > 15s 的内容必须拆成 2 段。',
          '4. 不为凑时长把无关镜头硬塞进同一 Sequence。',
          '',
          'duration_check_result 必须验证：① sequence_count × 12 ≥ estimated_total_duration_seconds；② 每条 ≤ 15s。',
        ].join('\n'),
        { script, previous_result: step1 }
      )

      onProgress?.(56, '正在撰写导演执行版 Seedance Prompt')
      const step3 = await requestStep(
        '第 9-10 步：Sequence Prompt 草稿与 Seedance 2.0 专项优化',
        [
          '基于前两步结果，执行原 Skill 第 9 步和第 10 步。',
          '',
          '【镜头改写规则】',
          '每个镜头用导演叙述式段落写（≥3 句话），涵盖：表情与微表情的具体变化、身体语言的细节动作、情绪外化的环境反应、光影与氛围的互动变化、动作链的连续推进。精灵角色默认悬浮/漂浮/绕飞，身体外轮廓带自然克制的轻微灵力外发光。',
          '涉及精灵通讯卡时，通讯卡必须保持精灵单只手掌大小，同一角色前后比例一致，禁止画成手机、平板、大屏或比脸还大的面板；画面不允许出现对话泡泡、悬浮文字框、字幕或任何可读文字；消息内容只通过阅读者面部表情表演和旁白 OS 表达。',
          '',
          '【15s 硬上限】',
          '【镜头列表】声明的总时长必须 ≤ 15s。超过则回到 step2 拆成 2 段。',
          '',
          '每条 seedance_prompt 必须包含六模块格式。输出字段详见 Skill 定义。',
        ].join('\n'),
        { script, step1, step2 },
        0.4
      )

      onProgress?.(72, '正在进行质量门检查和脑内预演')
      const step4 = await requestStep(
        '第 11-13 步：质量门检查、最终 JSON、可复制 Prompt 列表',
        [
          '基于前三步结果，执行原 Skill 第 11 步到第 13 步。',
          '',
          '【脑内预演 — 每条 seedance_prompt 自检】',
          '1. 动作链是否按时间顺序描述？运镜是否有矛盾（如"固定"+"环绕"）？',
          '2. 每个时间段动作量是否在给定秒数内可完成（1拍≈2.5s）？',
          '3. 所有"不要XX"改为正向描述。表演细节 ≥3 句，包含微表情、身体语言、环境反应、光影变化。',
          '4. 发现问题 → 直接给出修正后的 prompt，不只提意见。',
          '',
          '执行 Skill 第 11 步的完整质量门检查（17 项）和第 11.1 步的剪辑连续性检查（8 项）。',
          '输出最终完整 JSON，保留前面步骤的核心字段。不要为迎合固定段数或时长改写 Skill 规则。',
        ].join('\n'),
        { script, step1, step2, step3 }
      )

      workflowResult = normalizeWorkflowResult({
        ...step1,
        ...step2,
        ...step3,
        ...step4,
        sequences: (step4.sequences ?? step3.sequences) as SeedanceWorkflowSequence[] | undefined,
      })

      // 结构校验 + 段数不足时自动重试（最多 2 次）
      let retry = 0
      while (retry < 2) {
        const issues = validateWorkflowStructure(workflowResult)
        if (!issues.length) break

        const hasRetryableIssue = issues.some((i) => (
          i.includes('缺少最终 sequences 数组') ||
          i.includes('段数不足') ||
          i.includes('超过 Seedance 2.0 的 15s 硬上限')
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
        const minRequired = Math.ceil(estimatedTotal / 12)
        const over15sCount = issues.filter((i) => i.includes('超过 Seedance 2.0 的 15s 硬上限')).length
        console.error(`Seedance 结构校验失败，自动重试 (${retry}/2)：${issues.join('；')}`)
        onProgress?.(40, `结构校验未通过，自动修正重试 (${retry}/2)`)
        const retryStep2 = await requestStep(
          `第 8 步（修正重试 ${retry}）：Sequence 分组表 — 必须 ≥ ${minRequired} 段，每条 ≤ 15s`,
          [
            `上一次问题：${issues.join('；')}`,
            '',
            '重新执行分组，必须满足：',
            `1. Sequence 总数 ≥ ${minRequired} 段（${estimatedTotal}s ÷ 12s/段）`,
            '2. 每条 Sequence ≤ 15s。超过则拆成 2 段。',
            '3. 强情绪/闪回/图鉴卡独立 5-8s；不合并不同场景的镜头。',
            '',
            'duration_check_result 必须验证段数底线和单条时长。',
          ].join('\n'),
          { script, previous_result: step1 }
        )

        onProgress?.(56, `正在重新撰写 Seedance Prompt（修正重试 ${retry}/2）`)
        const retryStep3 = await requestStep(
          '第 9-10 步：Sequence Prompt 草稿与 Seedance 2.0 专项优化',
          [
            '基于新的分组结果，重新生成所有 Sequence Prompt。',
            '',
            '【镜头改写规则】',
            '每个镜头用导演叙述式段落写（≥3 句话），涵盖：表情与微表情的具体变化、身体语言的细节动作、情绪外化的环境反应、光影与氛围的互动变化、动作链的连续推进。精灵角色默认悬浮/漂浮/绕飞，身体外轮廓带自然克制的轻微灵力外发光。',
            '涉及精灵通讯卡时，通讯卡必须保持精灵单只手掌大小，同一角色前后比例一致，禁止画成手机、平板、大屏或比脸还大的面板；画面不允许出现对话泡泡、悬浮文字框、字幕或任何可读文字；消息内容只通过阅读者面部表情表演和旁白 OS 表达。',
            '',
            '每条 seedance_prompt 必须包含六模块格式。输出字段详见 Skill 定义。',
          ].join('\n'),
          { script, step1, retryStep2 },
          0.4
        )

        onProgress?.(72, `正在进行质量门检查（修正重试 ${retry}/2）`)
        const retryStep4 = await requestStep(
          '第 11-13 步：质量门检查、最终 JSON、可复制 Prompt 列表',
          [
            '基于前三步结果，执行原 Skill 第 11 步到第 13 步。',
            '',
            '【脑内预演】',
            '1. 动作链时间顺序是否正确？有无运镜矛盾？动作量是否在秒数内可完成（1拍≈2.5s）？',
            '2. 否定句改正向描述。表演细节 ≥3 句。',
            `3. 验证 sequence_count × 12 ≥ ${estimatedTotal} 是否仍成立。不成立则进一步拆分。`,
            '4. 发现问题 → 直接给出修正后的 prompt。',
            '',
            '执行完整质量门检查（17 项）和剪辑连续性检查（8 项）。输出最终完整 JSON。',
          ].join('\n'),
          { script, step1, retryStep2, retryStep3 }
        )

        workflowResult = normalizeWorkflowResult({
          ...step1,
          ...retryStep2,
          ...retryStep3,
          ...retryStep4,
          sequences: (retryStep4.sequences ?? retryStep3.sequences) as SeedanceWorkflowSequence[] | undefined,
        })
      }

      // 最终校验（非段数问题仍会报错）
      const finalIssues = validateWorkflowStructure(workflowResult)
      if (finalIssues.length) {
        await writeSeedanceFailedWorkflowReport(projectId, script, workflowResult, finalIssues)
        throw new Error(`Seedance Skill 输出结构不完整：${finalIssues.join('；')}`)
      }
      analysis = analysisFromWorkflow(workflowResult, catalog.map((entity) => entity.display_name))
    } catch (error) {
      console.error('Seedance 剧本拆分失败：', error)
      throw error instanceof Error
        ? error
        : new Error('Seedance 剧本拆分失败，请检查模型输出或稍后重试')
    }
  }

  const now = new Date().toISOString()
  const cards = (analysis.cards ?? []).map((item, index) => {
    const card: SeedanceCard = {
      id: `seedance_${nanoid(10)}`,
      index: index + 1,
      title: String(item.title ?? `视频片段 ${index + 1}`).trim() || `视频片段 ${index + 1}`,
      description: String(item.description ?? '').trim(),
      prompt: String(item.prompt ?? '').trim(),
      duration: Math.min(15, Math.max(4, Math.round(Number(item.duration ?? 5)))),
      aspect_ratio: '16:9',
      resolution: '720p',
      character_names: Array.isArray(item.character_names) ? item.character_names.map(String).filter(Boolean) : [],
      scene_names: Array.isArray(item.scene_names) ? item.scene_names.map(String).filter(Boolean) : [],
      prop_names: Array.isArray(item.prop_names) ? item.prop_names.map(String).filter(Boolean) : [],
      asset_catalog_file_ids: [],
      asset_bindings: [],
      status: 'draft',
      preview_versions: [],
      video_versions: [],
      reference_frames: [],
      continuity_references: [],
      created_at: now,
      updated_at: now,
    }
    return { ...card, ...bindSeedanceCardAssets(card) }
  })

  return {
    project_id: projectId,
    source_script: script,
    workflow_result: workflowResult,
    cards,
    updated_at: now,
  }
}
