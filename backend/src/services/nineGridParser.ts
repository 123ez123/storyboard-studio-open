import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import OpenAI from 'openai'
import { config } from '../config.js'
import { getUserPrompt } from './promptLoader.js'
import { getAssetFile, listAssetEntities } from './assetCatalogDb.js'
import { readSeedanceBoard } from './seedanceStore.js'
import type { AssetBindingStatus, NineGridBoard, NineGridGroup, SeedanceCard } from '../types/index.js'

const client = new OpenAI({
  apiKey: config.llm.apiKey,
  baseURL: config.llm.baseUrl,
})

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const promptsDir = path.resolve(__dirname, '../../prompts')

interface NineGridAnalysis {
  groups: Array<Partial<NineGridGroup>>
}

const SEEDANCE_TO_NINE_GRID_SYSTEM = `
你是3D动画分镜九宫格导演。你的任务是把已经拆分好的 Seedance 视频卡片，转成可直接生图的多组 3x3 九宫格故事板。

硬性规则：
1. 每张 Seedance 卡片必须输出 1 组九宫格，顺序不能改变，不能合并或跳过。
2. 九宫格必须是彩色 3D 渲染风格，使用 cinematic 3D animation、global illumination、clean production storyboard sheet，不要黑白线稿。
3. 世界观、角色外观、场景风格、时代设定、镜头情绪和画面质感必须从 Seedance prompt 继承，不要另起新风格。
4. 《星卡梦少女》精灵世界观硬规则：名字或角色类型包含“精灵”的角色，默认必须悬浮、漂浮、滑行、绕飞；不要站在地上、不要像人类一样走路或站立。只有剧本明确写“人类/普通人类状态”时才允许落地行走。
5. 冰麒麟精灵、风铃草精灵、梅花精灵、梅花花神等精灵角色出现在九宫格里时，每个相关 cell prompt 都要写清“悬浮在空中/漂浮/绕飞/滑行”，并避开“站在地上/站立/走路”等词。
6. 每组必须严格 9 个 cell，按左到右、上到下推进故事节奏，每格都要写清主体、动作、表情、景别、机位、光线、前中后景。
7. 禁止文字、字幕、对白气泡、水印、logo、海报拼贴；不要把九宫格融合成一张大场景。
8. 如果 Seedance prompt 中有资产引用编号，只把它当作“已有参考图”的线索，不要虚构新的 @图片 编号。

只返回 JSON：
{
  "groups": [
    {
      "index": 1,
      "title": "...",
      "story_function": "...",
      "emotion_arc": "...",
      "scene_names": ["..."],
      "character_names": ["..."],
      "prop_names": ["..."],
      "cells": [{"index": 1, "description": "...", "prompt": "..."}],
      "grid_prompt": "..."
    }
  ]
}
`.trim()

const FAIRY_WORLD_RULES = [
  '《星卡梦少女》精灵世界观硬规则：精灵角色默认悬浮、漂浮、滑行、绕飞，不像人类一样走路或站在地上。',
  '冰麒麟精灵、风铃草精灵、梅花精灵、梅花花神等精灵角色出现时，画面必须明确表现其离地漂浮姿态、轻微悬浮高度、飘动衣摆/发梢和魔法气流。',
  '禁止把精灵画成双脚站地、普通走路、普通站姿；只有剧本明确写人类状态时才允许落地。',
].join('\n')

function readNineGridPrompt() {
  return fs.readFileSync(path.join(promptsDir, 'nine-grid-system.md'), 'utf-8').trim()
}

function cleanJson(content: string) {
  return content
    .replace(/```json\n?/g, '')
    .replace(/```\n?/g, '')
    .trim()
}

function fallbackNineGrid(script: string): NineGridAnalysis {
  const chunks = script
    .split(/\n{2,}/)
    .map((item) => item.trim())
    .filter(Boolean)
  const source = chunks.length ? chunks : [script.trim() || '待填写剧本段落']
  return {
    groups: source.slice(0, 6).map((text, index) => {
      const title = `故事节拍 ${index + 1}`
      const cells = Array.from({ length: 9 }, (_, cellIndex) => ({
        index: cellIndex + 1,
        description: `${title}：第 ${cellIndex + 1} 格，围绕“${text.slice(0, 24)}”推进画面表演和构图。`,
        prompt: `彩色3D动画故事版，第 ${cellIndex + 1} 格，cinematic 3D animation render，global illumination，独立画面，表现“${text.slice(0, 80)}”，写清主体站位、景别、视线方向、前中后景和具体动作表演。`,
      }))
      return {
        index: index + 1,
        title,
        story_function: '根据剧本段落建立连续九宫格故事节拍',
        emotion_arc: '从事件发生到角色反应逐步推进',
        scene_names: [],
        character_names: [],
        prop_names: [],
        cells,
        grid_prompt: `一张单独的彩色3D动画故事版九宫格图片，cinematic 3D animation render，global illumination，严格3行3列九宫格，9个等大画格，清晰分隔线，从左到右、从上到下阅读。禁止多于9格、少于9格、黑白线稿、文字对白气泡、标题、水印、logo。内容：${cells.map((cell) => `${cell.index}. ${cell.description}`).join(' ')}`,
      }
    }),
  }
}

function truncateText(value: string, maxLength: number) {
  const text = String(value ?? '').trim()
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
}

function compactSeedanceCard(card: SeedanceCard) {
  return {
    index: card.index,
    title: card.title,
    description: card.description,
    duration: card.duration,
    character_names: card.character_names,
    scene_names: card.scene_names,
    prop_names: card.prop_names,
    world_rules: FAIRY_WORLD_RULES,
    prompt: truncateText(card.prompt, 3600),
  }
}

function seedanceVisualFileIds(card: SeedanceCard) {
  const fromBindings = card.asset_bindings
    .filter((binding) => binding.type !== 'audio')
    .map((binding) => binding.file_id)
    .filter((fileId) => getAssetFile(fileId)?.file_type === 'image')
  const fallbackIds = card.asset_catalog_file_ids
    .filter((fileId) => getAssetFile(fileId)?.file_type === 'image')
  return Array.from(new Set([...fromBindings, ...fallbackIds])).slice(0, 8)
}

function buildSeedanceUserPrompt(cards: SeedanceCard[], batchStart: number, total: number) {
  return [
    `请把下面 Seedance 视频卡片转换为九宫格草稿。本批从全片第 ${batchStart} 张开始，共 ${cards.length} 张；全片共有 ${total} 张。`,
    '每张输入卡片必须输出一组 groups，groups 的 index 使用原始 Seedance index。',
    'grid_prompt 必须是一张彩色 3D 渲染九宫格图的完整生图提示词，明确包含：3x3 equal panels, cinematic 3D animation render, global illumination, color, consistent character design, clean panel gutters。',
    'cells 的 prompt 也必须保持 3D 渲染、全局光照和 Seedance 原始情绪，不要写黑白、线稿、漫画、草图。',
    '',
    JSON.stringify(cards.map(compactSeedanceCard), null, 2),
  ].join('\n')
}

function fallbackSeedanceNineGrid(cards: SeedanceCard[]): NineGridAnalysis {
  return {
    groups: cards.map((card) => {
      const title = card.title || `Seedance ${card.index}`
      const scene = card.scene_names.join('、') || '原 Seedance 场景'
      const characters = card.character_names.join('、') || '原 Seedance 角色'
      const hasFairy = hasFairyCharacter(card.character_names)
      const base = `${title}：${card.description || truncateText(card.prompt, 120)}`
      const cells = Array.from({ length: 9 }, (_, cellIndex) => {
        const step = cellIndex + 1
        return {
          index: step,
          description: `${base}，第 ${step} 格，延续 Seedance 原镜头情绪，在 ${scene} 中推进 ${characters} 的动作、表情和空间关系${hasFairy ? '；精灵角色保持离地悬浮、漂浮或绕飞状态' : ''}。`,
          prompt: `彩色 cinematic 3D animation render，global illumination，3x3 九宫格中的第 ${step} 格，延续 Seedance 片段「${title}」的世界观、角色外观、场景风格和情绪；${hasFairy ? '精灵角色必须悬浮在空中、漂浮或绕飞，禁止双脚站地或像人类一样走路；' : ''}清晰表现主体动作、表情、景别、机位、前中后景和光线层次；禁止文字、字幕、对白气泡、水印、logo。`,
        }
      })
      return {
        index: card.index,
        title,
        story_function: card.description || '从 Seedance 视频片段转换为九宫格故事节奏。',
        emotion_arc: '保持 Seedance 原片段的情绪递进，从建立情境到动作反应再到镜头落点。',
        scene_names: card.scene_names,
        character_names: card.character_names,
        prop_names: card.prop_names,
        cells,
        grid_prompt: buildColorGridPrompt(cells, card),
      }
    }),
  }
}

function hasFairyCharacter(names: string[]) {
  return names.some((name) => /精灵|花神/.test(name))
}

function withFairyWorldRules(prompt: string, group: Pick<NineGridGroup, 'character_names' | 'title'>) {
  if (!hasFairyCharacter(group.character_names) && !/精灵|花神/.test(group.title)) return prompt
  if (prompt.includes('精灵世界观硬规则') || prompt.includes('精灵角色默认悬浮')) return prompt
  return `${FAIRY_WORLD_RULES}\n${prompt}`
}

function normalizedName(value: string) {
  return value.toLowerCase().replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '').trim()
}

function collectPreferredFileId(entity: ReturnType<typeof listAssetEntities>[number]) {
  const defaultVariantFile = entity.default_variant_id
    ? entity.files.find((file) => file.variant_id === entity.default_variant_id && file.file_type === 'image' && file.status === 'approved')
    : undefined
  return defaultVariantFile
    ?? entity.files.find((file) => file.file_type === 'image' && file.status === 'approved')
    ?? entity.files.find((file) => file.file_type === 'image' && file.status !== 'deprecated')
}

function matchAssetFiles(type: 'character' | 'scene' | 'prop', names: string[]) {
  const expected = names.map(normalizedName).filter(Boolean)
  if (!expected.length) return []
  const matches: Array<{ fileId: string; name: string }> = []
  for (const entity of listAssetEntities({ type })) {
    const aliases = [entity.display_name, ...entity.aliases.map((alias) => alias.alias)]
    const matched = aliases.some((alias) => {
      const candidate = normalizedName(alias)
      return expected.some((name) => (
        candidate.length >= 2 &&
        (name === candidate || name.includes(candidate) || candidate.includes(name))
      ))
    })
    if (!matched) continue
    const image = collectPreferredFileId(entity)
    if (image) matches.push({ fileId: image.id, name: entity.display_name })
  }
  return matches
}

export function bindNineGridAssets(group: NineGridGroup): Pick<NineGridGroup, 'asset_catalog_file_ids' | 'asset_binding_status' | 'asset_binding_note'> {
  // 中文说明：九宫格是一张图里放九个小画格，角色一致性最重要，所以角色图优先于场景和道具。
  const characterMatches = matchAssetFiles('character', group.character_names)
  const sceneMatches = matchAssetFiles('scene', group.scene_names)
  const propMatches = matchAssetFiles('prop', group.prop_names)
  const orderedMatches = [...characterMatches, ...sceneMatches, ...propMatches]
  const preservedIds = (group.asset_catalog_file_ids ?? [])
    .filter((fileId) => getAssetFile(fileId)?.file_type === 'image')
  const fileIds = Array.from(new Set([...preservedIds, ...orderedMatches.map((item) => item.fileId)])).slice(0, 8)
  const boundNames = Array.from(new Set(orderedMatches.filter((item) => fileIds.includes(item.fileId)).map((item) => item.name)))
  let status: AssetBindingStatus = 'unbound'
  let note = '未匹配到可用资产，生成时只使用文字提示词。'
  if (fileIds.length > 0) {
    status = 'auto'
    const matchedNote = boundNames.length ? `，名称匹配：${boundNames.join('、')}` : ''
    note = `已绑定 ${fileIds.length} 个可用图片资产${preservedIds.length ? '，包含从 Seedance 继承的参考图' : ''}${matchedNote}。缺少的角色/道具请先在资产库补实体或别名。`
  }
  return {
    asset_catalog_file_ids: fileIds,
    asset_binding_status: status,
    asset_binding_note: note,
  }
}

function normalizeAnalysisGroups(analysis: NineGridAnalysis, projectId: string, sourceScript: string): NineGridBoard {
  const timestamp = new Date().toISOString()
  const groups: NineGridGroup[] = (analysis.groups ?? []).map((group, index) => {
    const cells = Array.from({ length: 9 }, (_, cellIndex) => {
      const cell: Partial<NineGridGroup['cells'][number]> = group.cells?.find((item) => Number(item.index) === cellIndex + 1) ?? group.cells?.[cellIndex] ?? {}
      return {
        index: cellIndex + 1,
        description: String(cell.description ?? '').trim(),
        prompt: String(cell.prompt ?? '').trim(),
      }
    })
      const normalized: NineGridGroup = {
      id: `nine_grid_${index + 1}_${Date.now()}`,
      index: index + 1,
      title: String(group.title ?? `九宫格段落 ${index + 1}`).trim(),
      story_function: String(group.story_function ?? '').trim(),
      emotion_arc: String(group.emotion_arc ?? '').trim(),
      scene_names: Array.isArray(group.scene_names) ? group.scene_names.map(String).filter(Boolean) : [],
      character_names: Array.isArray(group.character_names) ? group.character_names.map(String).filter(Boolean) : [],
      prop_names: Array.isArray(group.prop_names) ? group.prop_names.map(String).filter(Boolean) : [],
      cells,
      grid_prompt: String(group.grid_prompt ?? '').trim() || buildGridPromptFallback(cells),
      status: 'draft',
      versions: [],
      created_at: timestamp,
      updated_at: timestamp,
    }
    const worldAware = ensureNineGridWorldRules(normalized)
    return {
      ...worldAware,
      ...bindNineGridAssets(worldAware),
    }
  })
  return {
    project_id: projectId,
    source_script: sourceScript,
    groups,
    updated_at: timestamp,
  }
}

function ensureNineGridWorldRules(group: NineGridGroup): NineGridGroup {
  if (!hasFairyCharacter(group.character_names) && !/精灵|花神/.test(group.title)) return group
  return {
    ...group,
    cells: group.cells.map((cell) => ({
      ...cell,
      prompt: withFairyWorldRules(cell.prompt, group),
    })),
    grid_prompt: withFairyWorldRules(group.grid_prompt, group),
  }
}

function buildGridPromptFallback(cells: NineGridGroup['cells']) {
  return `一张单独的彩色3D动画故事版九宫格图片，cinematic 3D animation render，global illumination，严格3行3列，9个等大画格，清晰分隔线，从左到右、从上到下阅读。禁止多于9格、少于9格、黑白线稿、文字对白气泡、标题、水印、logo、海报拼贴。${cells.map((cell) => `${cell.index}. ${cell.description || cell.prompt}`).join(' ')}`
}

function buildColorGridPrompt(cells: NineGridGroup['cells'], card?: Pick<SeedanceCard, 'title' | 'description' | 'prompt'>) {
  const source = card
    ? `Seedance来源片段：${card.title}。${card.description || truncateText(card.prompt, 240)}`
    : ''
  return [
    '一张单独的彩色3D动画故事版九宫格图片。',
    '画面要求：strict 3x3 equal panels, cinematic 3D animation render, global illumination, color, consistent character design, clean production storyboard sheet, clear panel gutters。',
    '继承 Seedance 原片段的世界观、角色外观、场景风格、镜头情绪、光影质感和叙事节奏。',
    '禁止：黑白、线稿、漫画草图、文字、字幕、对白气泡、水印、logo、标题、海报拼贴、多于9格、少于9格、把九宫格融合成一张大场景。',
    source,
    `九格内容：${cells.map((cell) => `${cell.index}. ${cell.description || cell.prompt}`).join(' ')}`,
  ].filter(Boolean).join('\n')
}

export async function analyzeNineGridScript(projectId: string, script: string, stylePreset = '3d_animation') {
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    return normalizeAnalysisGroups(fallbackNineGrid(script), projectId, script)
  }

  try {
    const response = await client.chat.completions.create({
      model: config.llm.model,
      messages: [
        { role: 'system', content: readNineGridPrompt() },
        { role: 'user', content: getUserPrompt(stylePreset, script) },
      ],
      temperature: 0.35,
      max_tokens: 16000,
    })
    const parsed = JSON.parse(cleanJson(response.choices[0]?.message?.content ?? '')) as NineGridAnalysis
    return normalizeAnalysisGroups(parsed, projectId, script)
  } catch (error) {
    console.error('九宫格剧本分析失败，使用回退方案：', error)
    return normalizeAnalysisGroups(fallbackNineGrid(script), projectId, script)
  }
}

async function analyzeSeedanceBatch(cards: SeedanceCard[], batchStart: number, total: number): Promise<NineGridAnalysis> {
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    return fallbackSeedanceNineGrid(cards)
  }

  try {
    const response = await client.chat.completions.create({
      model: config.llm.model,
      messages: [
        { role: 'system', content: SEEDANCE_TO_NINE_GRID_SYSTEM },
        { role: 'user', content: buildSeedanceUserPrompt(cards, batchStart, total) },
      ],
      temperature: 0.32,
      max_tokens: 16000,
    })
    const parsed = JSON.parse(cleanJson(response.choices[0]?.message?.content ?? '')) as NineGridAnalysis
    if (!Array.isArray(parsed.groups) || parsed.groups.length !== cards.length) {
      return fallbackSeedanceNineGrid(cards)
    }
    return parsed
  } catch (error) {
    console.error('Seedance 转九宫格失败，使用回退方案：', error)
    return fallbackSeedanceNineGrid(cards)
  }
}

export async function analyzeNineGridFromSeedance(projectId: string) {
  const seedanceBoard = await readSeedanceBoard(projectId)
  const cards = seedanceBoard.cards
    .filter((card) => card.prompt.trim() || card.description.trim())
    .sort((a, b) => a.index - b.index)
  if (!cards.length) throw new Error('SEEDANCE_BOARD_REQUIRED')

  const batchSize = 4
  const groups: Array<Partial<NineGridGroup>> = []
  for (let offset = 0; offset < cards.length; offset += batchSize) {
    const batch = cards.slice(offset, offset + batchSize)
    const analysis = await analyzeSeedanceBatch(batch, offset + 1, cards.length)
    groups.push(...analysis.groups)
  }

  const board = normalizeAnalysisGroups(
    { groups },
    projectId,
    seedanceBoard.source_script || `Seedance storyboard (${cards.length} cards)`
  )
  board.groups = board.groups.map((group, index) => {
    const inheritedIds = seedanceVisualFileIds(cards[index])
    const withInheritedAssets = {
      ...group,
      asset_catalog_file_ids: inheritedIds,
    }
    return {
      ...withInheritedAssets,
      ...bindNineGridAssets(withInheritedAssets),
    }
  })
  return board
}
