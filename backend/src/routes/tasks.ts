import type { FastifyInstance, FastifyReply } from 'fastify'
import { dismissAllTasks, dismissTask, getTask, listTasks, markTaskCancelRequested, retryTask } from '../queue/queue.js'
import type { TaskStatus } from '../queue/types.js'
import { recordSystemLog } from '../services/systemLog.js'
import { requireAuthUser } from '../services/authRequest.js'
import type { AuthUser } from '../services/authDb.js'
import { readShot } from '../services/fileSystem.js'
import { updateSeedanceCard } from '../services/seedanceStore.js'
import { broadcast } from '../services/sse.js'

async function canOperateTask(user: AuthUser, task: { projectId: string; shotId?: string }) {
  if (user.role === 'admin') return true
  // 中文说明：美术生成任务没有 shotId；美术和导演都能直接生成资产，所以都能查看自己的工作台任务结果。
  if (!task.shotId && (user.role === 'asset_artist' || user.role === 'director')) return true
  if (!task.shotId) return false
  try {
    const shot = await readShot(task.projectId, task.shotId)
    // 中文说明：制作人员只能管理自己负责镜头的任务，避免误取消别人正在生成的结果。
    return user.role === 'artist' && shot.assignee_id === user.id
  } catch {
    return false
  }
}

async function requireTaskOperator(user: AuthUser, task: { projectId: string; shotId?: string }, reply: FastifyReply) {
  if (await canOperateTask(user, task)) return true
  reply.code(403).send({ error: 'FORBIDDEN', message: '只能管理自己负责镜头的任务，或由管理员处理' })
  return false
}

async function syncSeedanceCardAfterCancel(task: {
  type: string
  projectId: string
  id: string
  error?: string
  payload?: unknown
}) {
  if (task.type !== 'seedance.preview.generate' && task.type !== 'seedance.video.generate') return
  const payload = task.payload as { cardId?: string } | undefined
  if (!payload?.cardId) return
  const message = task.type === 'seedance.video.generate'
    ? '视频生成任务已取消，可重新生成。'
    : '图片预览任务已取消，可重新生成。'
  await updateSeedanceCard(task.projectId, payload.cardId, {
    status: 'failed',
    task_id: task.id,
    error: task.error || message,
  })
  broadcast('seedance:updated', { project_id: task.projectId, card_id: payload.cardId })
}

export async function tasksRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { projectId?: string; status?: TaskStatus; shotId?: string } }>(
    '/tasks',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      const tasks = await listTasks({
        projectId: request.query.projectId,
        status: request.query.status,
        shotId: request.query.shotId,
      })
      if (user.role === 'admin' || user.role === 'director') return tasks
      const visible = []
      for (const task of tasks) {
        if (await canOperateTask(user, task)) visible.push(task)
      }
      return visible
    }
  )

  fastify.get<{ Params: { taskId: string } }>('/tasks/:taskId', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    const task = await getTask(request.params.taskId)
    if (!task) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    if (!(await requireTaskOperator(user, task, reply))) return reply
    return task
  })

  fastify.post<{ Params: { taskId: string } }>('/tasks/:taskId/cancel', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    const current = await getTask(request.params.taskId)
    if (!current) return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    if (!(await requireTaskOperator(user, current, reply))) return reply
    const task = await markTaskCancelRequested(request.params.taskId)
    if (!task) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    await syncSeedanceCardAfterCancel(task)
    recordSystemLog({
      request,
      user,
      level: 'warn',
      category: 'task',
      action: 'cancel_task',
      result: 'success',
      project_id: task.projectId,
      shot_id: task.shotId,
      task_id: task.id,
      message: '取消任务',
      cn_message: '用户取消了一个正在排队或运行中的任务。',
    })
    return task
  })

  fastify.post<{ Params: { taskId: string } }>('/tasks/:taskId/retry', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    const current = await getTask(request.params.taskId)
    if (!current) return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    if (!(await requireTaskOperator(user, current, reply))) return reply
    const task = await retryTask(request.params.taskId)
    if (!task) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'task',
      action: 'retry_task',
      result: 'running',
      project_id: task.projectId,
      shot_id: task.shotId,
      task_id: task.id,
      message: '重试任务',
      cn_message: '用户重新提交了失败或取消的任务。',
    })
    return task
  })

  fastify.post<{ Params: { taskId: string } }>('/tasks/:taskId/dismiss', async (request, reply) => {
    const user = requireAuthUser(request, reply)
    if (!user) return reply
    const current = await getTask(request.params.taskId)
    if (!current) return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    if (!(await requireTaskOperator(user, current, reply))) return reply
    const ok = await dismissTask(request.params.taskId)
    if (!ok) {
      return reply.code(409).send({ error: 'TASK_RUNNING', message: '运行中的任务不能直接移除，请先取消' })
    }
    recordSystemLog({
      request,
      user,
      level: 'info',
      category: 'task',
      action: 'dismiss_task',
      result: 'success',
      task_id: request.params.taskId,
      message: '移除任务记录',
      cn_message: '用户从任务列表中移除了一条非运行中的任务记录。',
    })
    return { ok: true }
  })

  // 批量清理队列：移除非运行中任务，并取消运行中的任务
  fastify.delete<{ Querystring: { projectId?: string } }>(
    '/tasks',
    async (request, reply) => {
      const user = requireAuthUser(request, reply)
      if (!user) return reply
      if (user.role !== 'admin') {
        return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以批量清理任务队列' })
      }
      const result = await dismissAllTasks({ projectId: request.query.projectId })
      recordSystemLog({
        request,
        user,
        level: 'warn',
        category: 'task',
        action: 'dismiss_all_tasks',
        result: 'success',
        project_id: request.query.projectId,
        message: '批量清理任务队列',
        cn_message: '用户批量清理任务队列；运行中的任务会被标记取消。',
        detail: result,
      })
      return { ok: true, ...result }
    }
  )
}
