import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import OpenAI from 'openai'
import { config } from '../config.js'
import { getUserPrompt } from './promptLoader.js'
import { listAssetEntities } from './assetCatalogDb.js'
import type { AssetBindingStatus, NineGridBoard, NineGridGroup } from '../types/index.js'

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
        prompt: `黑白动画故事版，第 ${cellIndex + 1} 格，独立画面，表现“${text.slice(0, 80)}”，写清主体站位、景别、视线方向、前中后景和具体动作表演。`,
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
        grid_prompt: `一张单独的黑白故事版图片，严格3行3列九宫格，9个等大画格，清晰分隔线，从左到右、从上到下阅读。禁止多于9格、少于9格、彩色、文字对白气泡、标题、水印。内容：${cells.map((cell) => `${cell.index}. ${cell.description}`).join(' ')}`,
      }
    }),
  }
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
  const fileIds = Array.from(new Set(orderedMatches.map((item) => item.fileId))).slice(0, 8)
  const boundNames = Array.from(new Set(orderedMatches.filter((item) => fileIds.includes(item.fileId)).map((item) => item.name)))
  let status: AssetBindingStatus = 'unbound'
  let note = '未匹配到可用资产，生成时只使用文字提示词。'
  if (fileIds.length > 0) {
    status = 'auto'
    note = `已自动匹配 ${fileIds.length} 个资产参考：${boundNames.join('、')}。缺少的角色/道具请先在资产库补实体或别名。`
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
    return {
      ...normalized,
      ...bindNineGridAssets(normalized),
    }
  })
  return {
    project_id: projectId,
    source_script: sourceScript,
    groups,
    updated_at: timestamp,
  }
}

function buildGridPromptFallback(cells: NineGridGroup['cells']) {
  return `一张单独的黑白故事版图片，严格3行3列九宫格，9个等大画格，清晰分隔线，从左到右、从上到下阅读。禁止多于9格、少于9格、彩色、文字对白气泡、标题、水印。${cells.map((cell) => `${cell.index}. ${cell.description || cell.prompt}`).join(' ')}`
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
