import type { FastifyInstance } from 'fastify'
import { dismissAllTasks, dismissTask, getTask, listTasks, markTaskCancelRequested, retryTask } from '../queue/queue.js'
import type { TaskStatus } from '../queue/types.js'
import { recordSystemLog } from '../services/systemLog.js'

export async function tasksRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { projectId?: string; status?: TaskStatus; shotId?: string } }>(
    '/tasks',
    async (request) => {
      return listTasks({
        projectId: request.query.projectId,
        status: request.query.status,
        shotId: request.query.shotId,
      })
    }
  )

  fastify.get<{ Params: { taskId: string } }>('/tasks/:taskId', async (request, reply) => {
    const task = await getTask(request.params.taskId)
    if (!task) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    return task
  })

  fastify.post<{ Params: { taskId: string } }>('/tasks/:taskId/cancel', async (request, reply) => {
    const task = await markTaskCancelRequested(request.params.taskId)
    if (!task) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    recordSystemLog({
      request,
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
    const task = await retryTask(request.params.taskId)
    if (!task) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    recordSystemLog({
      request,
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
    const ok = await dismissTask(request.params.taskId)
    if (!ok) {
      return reply.code(409).send({ error: 'TASK_RUNNING', message: '运行中的任务不能直接移除，请先取消' })
    }
    recordSystemLog({
      request,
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
    async (request) => {
      const result = await dismissAllTasks({ projectId: request.query.projectId })
      recordSystemLog({
        request,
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
