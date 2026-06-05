import type { FastifyInstance } from 'fastify'
import { requireAuthUser } from '../services/authRequest.js'
import { requireAdmin } from '../services/shotLockGuard.js'
import { readProject } from '../services/fileSystem.js'
import { analyzeNineGridFromSeedance, analyzeNineGridScript, bindNineGridAssets } from '../services/nineGridParser.js'
import { readNineGridBoard, updateNineGridGroup, writeNineGridBoard } from '../services/nineGridStore.js'
import { enqueueTask } from '../queue/queue.js'
import { broadcast } from '../services/sse.js'
import { recordSystemLog } from '../services/systemLog.js'
import type { GenerateImageBody, NineGridCell } from '../types/index.js'

function withNineGridDefaults(body: GenerateImageBody = {}): GenerateImageBody {
  return {
    ...body,
    // 中文说明：九宫格默认跟普通分镜批量生成保持一致，避免未传模型时掉回 .env 的柏拉图默认模型。
    model: body.model?.trim() || 'rh-image-g-2',
    imageSize: body.imageSize || '2k',
    aspectRatio: body.aspectRatio || '16:9',
    reference_mode: body.reference_mode || 'full',
  }
}

async function enqueueNineGridGeneration(projectId: string, groupId: string, body: GenerateImageBody) {
  const board = await readNineGridBoard(projectId)
  const group = board.groups.find((candidate) => candidate.id === groupId)
  if (!group) throw new Error('NINE_GRID_GROUP_NOT_FOUND')
  if (!group.grid_prompt.trim()) throw new Error('NINE_GRID_PROMPT_REQUIRED')
  const task = await enqueueTask({
    type: 'nine-grid.generate',
    projectId,
    payload: {
      projectId,
      groupId,
      body: withNineGridDefaults(body),
    },
  })
  await updateNineGridGroup(projectId, groupId, {
    status: 'generating',
    task_id: task.id,
    error: undefined,
  })
  broadcast('nine-grid:updated', { project_id: projectId, group_id: groupId })
  return task
}

function normalizeCellsInput(value: unknown): NineGridCell[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.map((item, index) => ({
    index: Number((item as NineGridCell).index) || index + 1,
    description: String((item as NineGridCell).description ?? ''),
    prompt: String((item as NineGridCell).prompt ?? ''),
  }))
}

export async function nineGridRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { id: string } }>('/projects/:id/nine-grid', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
    try {
      await readProject(request.params.id)
      const board = await readNineGridBoard(request.params.id)
      let changed = false
      const groups = board.groups.map((group) => {
        const binding = bindNineGridAssets(group)
        const currentIds = JSON.stringify(group.asset_catalog_file_ids ?? [])
        const nextIds = JSON.stringify(binding.asset_catalog_file_ids ?? [])
        if (
          currentIds !== nextIds ||
          group.asset_binding_status !== binding.asset_binding_status ||
          group.asset_binding_note !== binding.asset_binding_note
        ) {
          changed = true
          return { ...group, ...binding }
        }
        return group
      })
      if (!changed) return board
      // 中文说明：资产库可能在九宫格草稿生成后才补齐，所以读取页面时顺手刷新绑定，不要求用户重新拆剧本。
      return writeNineGridBoard({ ...board, groups })
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.post<{ Params: { id: string }; Body: { script?: string; style_preset?: string } }>(
    '/projects/:id/nine-grid/extract',
    async (request, reply) => {
      const admin = requireAdmin(request, reply)
      if (!admin) return reply
      const project = await readProject(request.params.id)
      const script = request.body?.script?.trim() || project.script.trim()
      if (!script) return reply.code(400).send({ error: 'SCRIPT_REQUIRED', message: '当前项目还没有剧本，请先在分镜页录入剧本' })
      const board = await analyzeNineGridScript(project.id, script, request.body?.style_preset ?? project.settings.style_preset)
      await writeNineGridBoard(board)
      recordSystemLog({
        request,
        user: admin,
        level: 'info',
        category: 'generation',
        action: 'extract_nine_grid',
        result: 'success',
        project_id: project.id,
        message: '九宫格分镜拆分成功',
        cn_message: `${admin.name} 从剧本拆分了 ${board.groups.length} 组九宫格分镜。`,
      })
      broadcast('nine-grid:updated', { project_id: project.id })
      return board
    }
  )

  fastify.post<{ Params: { id: string } }>(
    '/projects/:id/nine-grid/from-seedance',
    async (request, reply) => {
      const admin = requireAdmin(request, reply)
      if (!admin) return reply
      const project = await readProject(request.params.id)
      try {
        const board = await analyzeNineGridFromSeedance(project.id)
        await writeNineGridBoard(board)
        recordSystemLog({
          request,
          user: admin,
          level: 'info',
          category: 'generation',
          action: 'derive_nine_grid_from_seedance',
          result: 'success',
          project_id: project.id,
          message: '从 Seedance 分镜生成九宫格草稿成功',
          cn_message: `${admin.name} 从 Seedance 分镜生成了 ${board.groups.length} 组彩色3D九宫格草稿。`,
        })
        broadcast('nine-grid:updated', { project_id: project.id })
        return board
      } catch (error) {
        const code = error instanceof Error ? error.message : 'SEEDANCE_TO_NINE_GRID_FAILED'
        const messages: Record<string, string> = {
          SEEDANCE_BOARD_REQUIRED: '当前项目还没有 Seedance 分镜结果，请先在 Seedance 视频面板完成分析拆分。',
        }
        return reply.code(400).send({ error: code, message: messages[code] ?? '从 Seedance 生成九宫格草稿失败' })
      }
    }
  )

  fastify.patch<{
    Params: { id: string; groupId: string }
    Body: {
      title?: string
      story_function?: string
      emotion_arc?: string
      grid_prompt?: string
      cells?: unknown
    }
  }>('/projects/:id/nine-grid/groups/:groupId', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    const group = await updateNineGridGroup(request.params.id, request.params.groupId, {
      title: request.body.title,
      story_function: request.body.story_function,
      emotion_arc: request.body.emotion_arc,
      grid_prompt: request.body.grid_prompt,
      cells: normalizeCellsInput(request.body.cells),
    })
    if (!group) return reply.code(404).send({ error: 'NINE_GRID_GROUP_NOT_FOUND', message: '九宫格段落不存在' })
    broadcast('nine-grid:updated', { project_id: request.params.id, group_id: request.params.groupId })
    return { group }
  })

  fastify.post<{ Params: { id: string; groupId: string }; Body: GenerateImageBody }>(
    '/projects/:id/nine-grid/groups/:groupId/generate',
    async (request, reply) => {
      const admin = requireAdmin(request, reply)
      if (!admin) return reply
      try {
        const task = await enqueueNineGridGeneration(request.params.id, request.params.groupId, request.body ?? {})
        return reply.code(202).send({ taskId: task.id, status: task.status })
      } catch (error) {
        const code = error instanceof Error ? error.message : 'NINE_GRID_GENERATE_FAILED'
        const messages: Record<string, string> = {
          NINE_GRID_GROUP_NOT_FOUND: '九宫格段落不存在',
          NINE_GRID_PROMPT_REQUIRED: '九宫格提示词不能为空',
        }
        return reply.code(400).send({ error: code, message: messages[code] ?? '九宫格生成任务提交失败' })
      }
    }
  )

  fastify.post<{ Params: { id: string }; Body: { group_ids?: string[] } & GenerateImageBody }>(
    '/projects/:id/nine-grid/generate-batch',
    async (request, reply) => {
      const admin = requireAdmin(request, reply)
      if (!admin) return reply
      const board = await readNineGridBoard(request.params.id)
      const ids = request.body?.group_ids?.length
        ? Array.from(new Set(request.body.group_ids))
        : board.groups.filter((group) => group.grid_prompt.trim()).map((group) => group.id)
      if (!ids.length) return reply.code(400).send({ error: 'NO_GROUPS', message: '请先生成九宫格草稿' })
      const tasks = []
      for (const groupId of ids) {
        tasks.push(await enqueueNineGridGeneration(request.params.id, groupId, request.body ?? {}))
      }
      recordSystemLog({
        request,
        user: admin,
        level: 'info',
        category: 'generation',
        action: 'enqueue_nine_grid_batch',
        result: 'running',
        project_id: request.params.id,
        message: '九宫格批量生成任务已提交',
        cn_message: `${admin.name} 提交了 ${tasks.length} 个九宫格生成任务。`,
      })
      return reply.code(202).send({ tasks: tasks.map((task) => ({ taskId: task.id, status: task.status })) })
    }
  )
}
