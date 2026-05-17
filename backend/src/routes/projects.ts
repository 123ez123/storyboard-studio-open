import type { FastifyInstance } from 'fastify'
import * as fs from '../services/fileSystem.js'
import type { CreateProjectBody, UpdateProjectBody, ReorderBody } from '../types/index.js'
import { currentAuthUser } from '../services/authRequest.js'
import { createBackup } from '../services/backupService.js'

export async function projectsRoutes(fastify: FastifyInstance) {
  // 获取项目列表
  fastify.get('/projects', async () => {
    return fs.listProjects()
  })

  // 新建项目
  fastify.post<{ Body: CreateProjectBody }>('/projects', async (request, reply) => {
    const { title, description } = request.body
    if (!title?.trim()) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '项目名称不能为空' })
    }
    const project = await fs.createProject(title.trim(), description?.trim() ?? '')
    return reply.code(201).send(project)
  })

  // 获取项目详情（注入全局实体）
  fastify.get<{ Params: { id: string } }>('/projects/:id', async (request, reply) => {
    try {
      const project = await fs.readProject(request.params.id)
      const shots = await fs.readAllShots(request.params.id)
      const globalEntities = await fs.readGlobalEntities()
      return {
        ...project,
        characters: globalEntities.characters,
        scenes: globalEntities.scenes,
        props: globalEntities.props,
        shots,
      }
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  // 更新项目
  fastify.patch<{ Params: { id: string }; Body: UpdateProjectBody }>(
    '/projects/:id',
    async (request, reply) => {
      try {
        const project = await fs.readProject(request.params.id)
        await createBackup({
          reason: 'project_update',
          projectId: request.params.id,
          user: currentAuthUser(request),
          note: '更新项目信息前自动创建恢复点',
        })
        const { title, description, script, settings } = request.body
        const updated = {
          ...project,
          ...(title !== undefined && { title }),
          ...(description !== undefined && { description }),
          ...(script !== undefined && { script }),
          ...(settings !== undefined && { settings: { ...project.settings, ...settings } }),
          updated_at: new Date().toISOString(),
        }
        await fs.writeProject(updated)
        return updated
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )

  // 删除项目
  fastify.delete<{ Params: { id: string } }>('/projects/:id', async (request, reply) => {
    try {
      await createBackup({
        reason: 'project_delete',
        projectId: request.params.id,
        user: currentAuthUser(request),
        note: '删除项目前自动创建恢复点',
      })
      await fs.deleteProject(request.params.id)
      return reply.code(204).send()
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  // 重排序
  fastify.patch<{ Params: { id: string }; Body: ReorderBody }>(
    '/projects/:id/reorder',
    async (request, reply) => {
      try {
        const project = await fs.readProject(request.params.id)
        await createBackup({
          reason: 'shot_reorder',
          projectId: request.params.id,
          user: currentAuthUser(request),
          note: '调整镜头顺序前自动创建恢复点',
        })
        project.shot_order = request.body.shot_order
        project.updated_at = new Date().toISOString()
        await fs.writeProject(project)
        return { shot_order: project.shot_order }
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )
}
