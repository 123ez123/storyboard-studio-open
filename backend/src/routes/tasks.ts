import type { FastifyInstance } from 'fastify'
import { dismissTask, getTask, listTasks, markTaskCancelRequested, retryTask } from '../queue/queue.js'
import type { TaskStatus } from '../queue/types.js'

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
    return task
  })

  fastify.post<{ Params: { taskId: string } }>('/tasks/:taskId/retry', async (request, reply) => {
    const task = await retryTask(request.params.taskId)
    if (!task) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    return task
  })

  fastify.post<{ Params: { taskId: string } }>('/tasks/:taskId/dismiss', async (request, reply) => {
    const ok = await dismissTask(request.params.taskId)
    if (!ok) {
      return reply.code(404).send({ error: 'TASK_NOT_FOUND', message: '任务不存在' })
    }
    return { ok: true }
  })
}
