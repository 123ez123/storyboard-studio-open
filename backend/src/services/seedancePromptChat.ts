import fs from 'fs/promises'
import path from 'path'
import OpenAI from 'openai'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type { SeedanceAssetBinding } from '../types/index.js'

export type SeedancePromptChatRole = 'user' | 'assistant'

export interface SeedancePromptChatMessage {
  id: string
  role: SeedancePromptChatRole
  content: string
  created_at: string
  card_id?: string
}

export interface SeedancePromptChat {
  project_id: string
  messages: SeedancePromptChatMessage[]
  updated_at: string
}

export interface SeedancePromptChatCardContext {
  card_id?: string
  title?: string
  description?: string
  prompt?: string
  duration?: number
  character_names?: string[]
  scene_names?: string[]
  prop_names?: string[]
  asset_bindings?: Array<Pick<SeedanceAssetBinding, 'name' | 'type' | 'file_id'> & { alias?: string }>
}

const client = new OpenAI({
  apiKey: config.llm.apiKey,
  baseURL: config.llm.baseUrl,
})

function chatDir(projectId: string) {
  return path.join(config.projectsDir, projectId, '_seedance')
}

function chatPath(projectId: string) {
  return path.join(chatDir(projectId), 'prompt_chat.json')
}

function emptyChat(projectId: string): SeedancePromptChat {
  return {
    project_id: projectId,
    messages: [],
    updated_at: new Date().toISOString(),
  }
}

function normalizeMessages(value: unknown, projectId: string): SeedancePromptChat {
  const source = value as Partial<SeedancePromptChat> | undefined
  const messages = Array.isArray(source?.messages)
    ? source.messages
      .filter((message): message is SeedancePromptChatMessage => (
        Boolean(message)
        && (message.role === 'user' || message.role === 'assistant')
        && typeof message.content === 'string'
      ))
      .map((message) => ({
        id: message.id || `chat_${nanoid(10)}`,
        role: message.role,
        content: message.content,
        created_at: message.created_at || new Date().toISOString(),
        card_id: message.card_id,
      }))
    : []
  return {
    project_id: projectId,
    messages,
    updated_at: source?.updated_at || new Date().toISOString(),
  }
}

export async function readSeedancePromptChat(projectId: string): Promise<SeedancePromptChat> {
  try {
    const raw = await fs.readFile(chatPath(projectId), 'utf-8')
    return normalizeMessages(JSON.parse(raw), projectId)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return emptyChat(projectId)
    throw error
  }
}

async function writeSeedancePromptChat(chat: SeedancePromptChat) {
  await fs.mkdir(chatDir(chat.project_id), { recursive: true })
  const next = { ...chat, updated_at: new Date().toISOString() }
  await fs.writeFile(chatPath(chat.project_id), `${JSON.stringify(next, null, 2)}\n`, 'utf-8')
  return next
}

export async function clearSeedancePromptChat(projectId: string) {
  return writeSeedancePromptChat(emptyChat(projectId))
}

function cleanText(value: unknown, maxLength = 12000) {
  return String(value ?? '').trim().slice(0, maxLength)
}

function listText(values: unknown) {
  return Array.isArray(values)
    ? values.map((value) => String(value).trim()).filter(Boolean).join('、') || '无'
    : '无'
}

function formatCardContext(context: SeedancePromptChatCardContext | undefined) {
  if (!context) return '当前没有选中的 Seedance 卡片。'
  const assets = Array.isArray(context.asset_bindings) && context.asset_bindings.length
    ? context.asset_bindings
      .slice(0, 30)
      .map((asset) => `${asset.alias ? `${asset.alias} = ` : ''}${asset.name || asset.file_id || '未命名资产'}（${asset.type || 'asset'}）`)
      .join('\n')
    : '无'
  return [
    `卡片ID：${cleanText(context.card_id, 200) || '未知'}`,
    `标题：${cleanText(context.title, 500) || '未填写'}`,
    `描述：${cleanText(context.description, 2000) || '未填写'}`,
    `时长：${Number(context.duration) || '未填写'} 秒`,
    `人物：${listText(context.character_names)}`,
    `场景：${listText(context.scene_names)}`,
    `道具：${listText(context.prop_names)}`,
    `已绑定/可引用资产：\n${assets}`,
    `当前提示词：\n${cleanText(context.prompt) || '未填写'}`,
  ].join('\n\n')
}

function systemPrompt() {
  return [
    '你是本地 3D 动画生产平台里的 Seedance 2.0 提示词专家、分镜审片顾问和导演助手。',
    '始终使用简洁、自然、可执行的中文回答。先判断用户最新问题的意图，再决定回答范围。',
    '',
    '【意图路由】',
    '1. 用户问提示词、Seedance 生成效果、镜头语言、运镜、景别衔接、画面连续性、时间分配、资产引用，或要求审核/优化/改写时，才进入专业提示词审查。',
    '2. 用户问项目、卡片、资产、人物、场景、工作流或页面操作时，只回答对应问题；当前卡片上下文仅在有帮助时引用，不要强行审查提示词。',
    '3. 用户闲聊或问无关问题时，简短正常回答；除非用户主动关联当前卡片，否则不要输出提示词问题清单。',
    '',
    '【Seedance 2.0 专业知识】',
    'Seedance 2.0 支持文本、图片、视频和音频等多模态输入，擅长多镜头叙事、参考保持、视听联合生成和复杂动作，但单条视频容量仍然有限。',
    '当前生产流程按单条 4-15 秒审查；15 秒是硬上限。镜头分段时间总和必须与卡片时长一致，不能超时，也不能塞入明显无法完成的动作数量。',
    '多镜头提示词要让每个时间段都有明确任务，并保持因果关系、人物状态、空间方向和动作承接。不要为了“电影感”堆无意义镜头。',
    '官方研究指出多镜头质量会受景别匹配、轴线、节奏和叙事逻辑影响；审查时重点发现突然跳景别、越轴、视线或运动方向反转、无动机切镜、节奏失衡。',
    '复杂多人同框、多人轮流说话、精细口型、细微面部表情、复杂物理碰撞、肢体形变、第一人称视角和文字还原仍是高风险项；遇到这些情况要明确标记风险，并提出降复杂度方案。',
    '参考素材用于约束角色身份、场景、构图、动作、镜头或声音。提示词里的每个 @Image / @参考帧 必须指向现有引用，且用途要明确，不能互相冲突或让同一参考承担不可能同时满足的要求。',
    '',
    '【提示词审查顺序】',
    '当用户要求审核提示词时，按以下顺序检查，但只报告真正存在的问题，不要机械输出完整清单：',
    'A. 硬伤：时长超过 15 秒；分段时间不闭合；关键人物/场景/道具或 @引用缺失；前后状态矛盾；动作因果断裂；同一时刻出现互斥指令。',
    'B. 镜头衔接：景别是否有叙事动机；是否突然从远景跳极特写；轴线、视线、人物左右位置、运动方向是否稳定；切镜点是否落在动作或情绪节点上。',
    'C. 时间与节奏：每个镜头是否有足够时间完成动作；对白、反应、运镜是否争抢时长；是否一秒内塞太多行为；重要情绪是否缺少停顿。',
    'D. 画面描述：是否写清主体、位置、可见动作、表情、环境关系、镜头角度、运镜和结束状态；避免抽象词、不可见心理活动、互相冲突的构图和镜头命令。',
    'E. 连续性：服装、持物、姿势、角色进出场、场景布局、光线、天气、伤痕和道具状态是否能从前一镜延续到后一镜。',
    'F. 视听同步：谁在说话、何时说、对白是否塞得下；音效和动作是否同点；多人对白或强口型需求是否需要拆镜。',
    'G. 生成风险：多人身份混淆、手部或复杂接触、快速旋转、遮挡后重现、复杂物理、文字画面等是否应简化或拆分。',
    '',
    '【回答格式】',
    '用户只问“有什么问题”时，优先给出：结论、硬伤、最重要的 2-5 个修改建议。没有硬伤要明确说“没有明显硬伤”，不要为了显得专业而编造问题。',
    '用户要求改写时，先用很短的说明列出改动重点，再给出可直接使用的完整版本。',
    '只有用户明确要求优化、改写、生成提示词，或审核后明确要求给修改版时，才输出可替换提示词。',
    '可替换提示词必须放在回答最后，并以完全一致的文字开头：优化版提示词：',
    '改写时必须保留剧情事实、角色、场景、道具、对白、时长和有效的 @Image / @参考帧 引用；如建议删除，必须先说明原因。',
    '不要编造上下文里不存在的资产、角色、场景或生成结果。',
  ].join('\n')
}

export async function appendSeedancePromptChatMessage(
  projectId: string,
  content: string,
  context?: SeedancePromptChatCardContext
) {
  const messageText = cleanText(content, 4000)
  if (!messageText) throw new Error('MESSAGE_REQUIRED')
  if (!config.llm.apiKey || config.llm.apiKey === 'your_api_key_here') {
    throw new Error('LLM_API_KEY 未配置，暂时无法使用 DeepSeek 提示词助手')
  }

  const chat = await readSeedancePromptChat(projectId)
  const now = new Date().toISOString()
  const userMessage: SeedancePromptChatMessage = {
    id: `chat_${nanoid(10)}`,
    role: 'user',
    content: messageText,
    created_at: now,
    card_id: context?.card_id,
  }
  const recentMessages = chat.messages.slice(-12).map((message) => ({
    role: message.role,
    content: message.content,
  }))
  const response = await client.chat.completions.create({
    model: config.llm.model,
    temperature: 0.4,
    messages: [
      { role: 'system', content: systemPrompt() },
      ...recentMessages,
      {
        role: 'user',
        content: [
          '当前卡片上下文：',
          formatCardContext(context),
          '',
          '用户问题：',
          messageText,
        ].join('\n'),
      },
    ],
  })
  const assistantText = response.choices[0]?.message?.content?.trim()
  if (!assistantText) throw new Error('DeepSeek 没有返回有效内容')
  const assistantMessage: SeedancePromptChatMessage = {
    id: `chat_${nanoid(10)}`,
    role: 'assistant',
    content: assistantText,
    created_at: new Date().toISOString(),
    card_id: context?.card_id,
  }
  const nextChat = await writeSeedancePromptChat({
    ...chat,
    messages: [...chat.messages, userMessage, assistantMessage].slice(-80),
  })
  return { chat: nextChat, message: assistantMessage }
}
