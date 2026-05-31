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

function bindingForEntity(entity: AssetEntityDetail): SeedanceAssetBinding | undefined {
  const file = preferredImageFile(entity)
  if (!file) return undefined
  if (entity.type !== 'character' && entity.type !== 'scene' && entity.type !== 'prop') return undefined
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
  const groups: Array<{ type: 'character' | 'scene' | 'prop'; names: string[] }> = [
    { type: 'character', names: [...card.character_names, ...mentionNames] },
    { type: 'scene', names: [...card.scene_names, ...mentionNames] },
    { type: 'prop', names: [...card.prop_names, ...mentionNames] },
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
    if (!entity || !file || entity.type === 'costume' || entity.type === 'effect' || entity.type === 'reference' || entity.type === 'video') continue
    if (!bindings.some((item) => item.file_id === file.id)) {
      bindings.push({
        file_id: file.id,
        entity_id: entity.id,
        name: entity.display_name,
        type: entity.type,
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
  const lines = card.asset_bindings.map((binding, index) => {
    const role = binding.type === 'character' ? '人物形象' : binding.type === 'scene' ? '场景空间' : '道具外观'
    return `@Image ${index + 1} 作为“${binding.name}”的${role}参考`
  })
  let convertedPrompt = card.prompt
  for (const [index, binding] of card.asset_bindings.entries()) {
    // 中文说明：用户在卡片里写 @资产名，真正提交给 RunningHub 前转换成 @Image 编号。
    const escaped = binding.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    convertedPrompt = convertedPrompt.replace(new RegExp(`@${escaped}(?=$|[\\s，,。；;、：:\\n])`, 'g'), `@Image ${index + 1}`)
  }
  convertedPrompt = convertedPrompt.replace(/@图片(\d+)/g, (_match, numberText: string) => `@Image ${numberText}`)
  return [
    '全局参考素材：',
    ...lines,
    '',
    convertedPrompt,
    '',
    '请保持所有参考素材的身份、造型、场景和道具一致，不出现水印、LOGO。',
  ].join('\n')
}

function seedanceSystemPrompt() {
  const mainSkill = fs.existsSync(MAIN_SKILL_PATH)
    ? fs.readFileSync(MAIN_SKILL_PATH, 'utf-8')
    : ''
  const seedanceSkill = fs.existsSync(SEEDANCE_SKILL_PATH)
    ? fs.readFileSync(SEEDANCE_SKILL_PATH, 'utf-8')
    : ''
  return [
    '你是项目内的 Seedance2.0 视频 agent。请严格按下面的【主 Skill】执行，不要重新发明流程，不要跳步。',
    '',
    '【主 Skill：script-to-seedance-storyboard】',
    mainSkill,
    '',
    '【参考：Seedance2.0 提示词撰写指南】',
    seedanceSkill,
    '',
    '【本项目执行约束】',
    '- 最终视频卡片单位是 Sequence，不是单个 Shot。每个卡片对应一个 SEQ。',
    '- 资产引用使用 @图片 编号体系，不要改成 @资产名。',
    '- 不要把图片预览的黑白故事板风格写进 seedance_prompt。',
    '- 只输出合法 JSON，不要加解释、markdown、注释。',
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
          '执行原 Skill 第 1 步到第 7 步。请严格遵守以下拆分密度规则：',
          '',
          '【拆分粒度 — 必须遵守】',
          '1. 节拍密度底线：每个连续镜头内 1 拍 ≈ 2.5 秒。预估总时长为 T 秒的剧本，导演节拍数不得少于 T/3 个（即每 3 秒至少 1 个节拍）。不要合并不同叙事目的的节拍。',
          '2. 时长分配：每个镜头按内容密度独立分配时长 — 单动作/单表情 ≈ 5s，一组连贯动作 ≈ 8s，含镜头转换的叙事 ≈ 10s，多场景完整叙事 ≤ 15s。',
          '3. 反向检查（每个节拍拆分后必须自问）：',
          '   - "这个节拍内是否包含两个独立的叙事目的？" → 如果是，必须拆成两个节拍',
          '   - "这两个相邻节拍是否服务于同一叙事目的？" → 如果是，可以合并',
          '   - "当前总节拍数 × 平均时长是否能覆盖剧本内容？" → 如果不够，说明拆得太粗，继续拆',
          '4. 节拍计算依据（什么算 1 拍、什么算多拍、什么可以合并）：',
          '   | 类型 | 计算方式 |',
          '   |------|---------|',
          '   | 一个物理动作 | = 1 拍（"站起身"是 1 拍；"站起身→走到门前→推开门"是 3 拍） |',
          '   | 一次镜头运动 | = 1 拍（推、拉、摇、环绕各算 1 拍） |',
          '   | 一句短台词（≤10字） | = 1 拍；超过 10 字按 2 拍算 |',
          '   | 同时发生的事 | 合并为 1 拍（"猛然睁眼，额头渗汗"= 1 拍） |',
          '   用这个标准逐镜头计算节拍数，确保每个镜头内的节拍密度不超过 1拍/2.5s 上限。',
          '',
          '必须输出 JSON 对象，字段包含：story_understanding、scene_breakdown、beats、director_beats、shot_table、asset_mapping、per_shot_asset_plan、estimated_total_duration_seconds、duration_style、duration_reason、duration_check_result。',
          '不要生成最终 Seedance Prompt，不要生成视频卡片。',
        ].join('\n'),
        { script }
      )

      onProgress?.(40, '正在合并 Sequence 分组')
      const step2 = await requestStep(
        '第 8 步：Sequence 分组表',
        [
          '基于上一步的导演节拍表和镜头表，执行原 Skill 第 8 步。请严格遵守以下段数约束：',
          '',
          '【段数硬约束 — 必须遵守】',
          '1. 段数底线公式：sequence_count × 12 ≥ estimated_total_duration_seconds（确保平均每段不超过 12 秒，为 15s 上限留安全余量）。如果当前分组不满足，优先拆分超过 12 秒的长 Sequence。',
          '2. 每条 Sequence 的最终时长必须 ≤ 15s（Seedance 2.0 硬上限，绝对不可逾越）。普通 8-15s；强情绪停顿、闪回、图鉴卡独立 5-8s；连续动作链 12-15s。',
          '3. 如果任何 Sequence 需要超过 15s 的内容量，必须拆成 2 段，不能在 prompt 里声明 > 15s。',
          '4. 不要为了凑 10 秒底线把无关镜头硬塞进同一 Sequence——叙事断裂优先拆分。',
          '',
          '输出 JSON 对象，字段包含：sequence_grouping、sequence_count、average_sequence_duration、duration_check_result。',
          '在 duration_check_result 中明确验证：① sequence_count × 12 ≥ estimated_total_duration_seconds；② 每条 Sequence 时长 ≤ 15s。如不满足说明原因并修正。',
        ].join('\n'),
        { script, previous_result: step1 }
      )

      onProgress?.(56, '正在撰写导演执行版 Seedance Prompt')
      const step3 = await requestStep(
        '第 9-10 步：Sequence Prompt 草稿与 Seedance 2.0 专项优化',
        [
          '基于前两步结果，执行原 Skill 第 9 步和第 10 步。',
          '',
          '【镜头改写规则 — 每个镜头的描述必须包含以下维度，用导演叙述式段落写，不要一句话带过】',
          '1. 表情与微表情：不要写"表情凝重"、"表情烦躁"这类抽象标签。写具体变化——眉头怎么动、嘴唇怎么抿、瞳孔怎么扫、耳朵/脸颊有没有变色、呼吸节奏有没有变化。',
          '2. 身体语言：手指、肩膀、翅膀、尾巴等身体部位的具体动作。不是"紧张"而是"双手食指在身前轻轻对点，翅膀收拢贴在背后"。',
          '3. 环境反应：角色的情绪如何影响周围环境——冰霜从哪里开始蔓延、冰晶怎么漂浮、花瓣怎么飘落、光影怎么变化。精灵角色的情绪应该外化为视觉特效。',
          '4. 光影与氛围：光源方向、色调冷暖、有没有丁达尔光柱、阴影软硬。光不是背景，是和角色互动的——"她发消息的瞬间，色调从暖金向冷蓝偏移"。',
          '5. 动作链：用"→"思维串起连续动作（起身→走到门前→推开门），不要只写孤立的单个动作。',
          '6. 精灵世界观：角色默认悬浮/漂浮/绕飞，不要写"站"、"走"、"坐"等地面人类动作。',
          '',
          '每条 seedance_prompt 的【镜头列表】中，每个镜头必须是一段 ≥ 3 句话的导演叙述，不是一行摘要。',
          '',
          '【15s 硬上限 — 不可逾越】',
          '【镜头列表】标题行声明的总时长（"共 N 个镜头，总时长 X 秒"）必须 ≤ 15s。如果该 Sequence 的内容确实需要 > 15s，说明分组时没有拆开——请在 step2 层面拆成 2 段。不要在 prompt 里写 "总时长 19 秒"。',
          '',
          '每条 seedance_prompt 必须包含【视觉风格】【资产引用】【镜头列表】【声音总设计】【禁止项】【强制声明】六个模块。',
          '输出 JSON 对象，字段包含：sequences、optimization_overview。',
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
          '【脑内预演 — 每条 seedance_prompt 必须自检】',
          '对每条 Sequence Prompt，想象它被送进 Seedance 2.0 后生成的视频：',
          '1. 动作顺序：提示词中的动作链是否按时间顺序描述？Seedance 是否会理解反了？',
          '2. 运镜矛盾：同一段内是否同时要求了互斥的镜头（如"固定"+"环绕"）？',
          '3. 时间可行性：每个镜头时间段内的动作量是否能在给定秒数内完成？（1拍≈2.5s）',
          '4. 否定句检测：所有"不要XX"必须改为正向描述（"不要移动"→"保持固定"）。',
          '5. 表演细节：每个镜头描述是否有 ≥3 句具体描述？是否包含了表情微变化、身体语言、环境反应、光影变化？如果看到"表情凝重"、"表情烦躁"等抽象情绪标签而非具体动作，必须展开为具体描述。',
          '6. 发现任何问题 → 在输出中直接给出修正后的 prompt，不要只提意见。',
          '',
          '必须做 Prompt 可执行性检查、剪辑连续性检查；如发现问题，在输出中直接给出修正后的最终 sequences。',
          '输出最终完整 JSON 对象，必须保留前面步骤的核心字段，并包含：prompt_executability_check、editing_continuity_check、sequences、copyable_prompt_list。',
          '不要为了迎合固定段数或固定时长改写原 Skill 规则。',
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

        const hasRetryableIssue = issues.some((i) => i.includes('段数不足') || i.includes('超过 Seedance 2.0 的 15s 硬上限'))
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
            `上一次输出有 ${issues.length} 个问题：${issues.join('；')}`,
            '',
            '请重新执行分组，必须同时满足：',
            `1. Sequence 总数 ≥ ${minRequired} 段（预估总时长 ${estimatedTotal}s ÷ 12s/段）`,
            '2. 每条 Sequence 的【镜头列表】声明总时长 ≤ 15s（Seedance 2.0 硬上限，不可突破）',
            '3. 如果当前某个 Sequence 声明时长 > 15s，必须拆成 2 段，每段 ≤ 15s',
            '4. 强情绪停顿、闪回、图鉴卡独立成 5-8 秒的短 Sequence',
            '5. 不要合并场景不同的镜头',
            '',
            '输出 JSON 对象，字段包含：sequence_grouping、sequence_count、average_sequence_duration、duration_check_result。',
            '在 duration_check_result 中必须验证：① sequence_count × 12 ≥ estimated_total_duration_seconds；② 每条 Sequence 声明时长 ≤ 15s。',
          ].join('\n'),
          { script, previous_result: step1 }
        )

        onProgress?.(56, `正在重新撰写 Seedance Prompt（修正重试 ${retry}/2）`)
        const retryStep3 = await requestStep(
          '第 9-10 步：Sequence Prompt 草稿与 Seedance 2.0 专项优化',
          [
            '基于新的分组结果，重新生成所有 Sequence Prompt。',
            '',
            '【镜头改写规则 — 每个镜头的描述必须包含以下维度，用导演叙述式段落写，不要一句话带过】',
            '1. 表情与微表情：不要写"表情凝重"、"表情烦躁"这类抽象标签。写具体变化——眉头怎么动、嘴唇怎么抿、瞳孔怎么扫、耳朵/脸颊有没有变色、呼吸节奏有没有变化。',
            '2. 身体语言：手指、肩膀、翅膀、尾巴等身体部位的具体动作。不是"紧张"而是"双手食指在身前轻轻对点，翅膀收拢贴在背后"。',
            '3. 环境反应：角色的情绪如何影响周围环境——冰霜从哪里开始蔓延、冰晶怎么漂浮、花瓣怎么飘落、光影怎么变化。精灵角色的情绪应该外化为视觉特效。',
            '4. 光影与氛围：光源方向、色调冷暖、有没有丁达尔光柱、阴影软硬。光不是背景，是和角色互动的——"她发消息的瞬间，色调从暖金向冷蓝偏移"。',
            '5. 动作链：用"→"思维串起连续动作（起身→走到门前→推开门），不要只写孤立的单个动作。',
            '6. 精灵世界观：角色默认悬浮/漂浮/绕飞，不要写"站"、"走"、"坐"等地面人类动作。',
            '',
            '每条 seedance_prompt 的【镜头列表】中，每个镜头必须是一段 ≥ 3 句话的导演叙述，不是一行摘要。',
            '',
            '每条 seedance_prompt 必须包含【视觉风格】【资产引用】【镜头列表】【声音总设计】【禁止项】【强制声明】六个模块。',
            '输出 JSON 对象，字段包含：sequences、optimization_overview。',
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
            '【脑内预演 — 每条 seedance_prompt 必须自检】',
            '对每条 Sequence Prompt，想象它被送进 Seedance 2.0 后生成的视频：',
            '1. 动作顺序：提示词中的动作链是否按时间顺序描述？Seedance 是否会理解反了？',
            '2. 运镜矛盾：同一段内是否同时要求了互斥的镜头（如"固定"+"环绕"）？',
            '3. 时间可行性：每个镜头时间段内的动作量是否能在给定秒数内完成？（1拍≈2.5s）',
            '4. 否定句检测：所有"不要XX"必须改为正向描述（"不要移动"→"保持固定"）。',
            '5. 表演细节：每个镜头描述是否有 ≥3 句具体描述？是否包含了表情微变化、身体语言、环境反应、光影变化？',
            '6. 详细检查：sequence_count × 12 ≥ estimated_total_duration_seconds 是否仍成立？如果不成立，必须进一步拆分长 Sequence。',
            '7. 发现任何问题 → 在输出中直接给出修正后的 prompt，不要只提意见。',
            '',
            '输出最终完整 JSON 对象，必须保留前面步骤的核心字段，并包含：prompt_executability_check、editing_continuity_check、sequences、copyable_prompt_list。',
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
