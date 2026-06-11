import type { FastifyInstance } from 'fastify'
import * as fs from '../services/fileSystem.js'
import type { CreateProjectBody, UpdateProjectBody, ReorderBody } from '../types/index.js'
import { requireAuthUser } from '../services/authRequest.js'
import { createBackup } from '../services/backupService.js'
import { requireAdmin } from '../services/shotLockGuard.js'
import { recordSystemLog } from '../services/systemLog.js'

export async function projectsRoutes(fastify: FastifyInstance) {
  // 获取项目列表
  fastify.get('/projects', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
    return fs.listProjects()
  })

  // 新建项目
  fastify.post<{ Body: CreateProjectBody }>('/projects', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    const { title, description, kind } = request.body
    if (!title?.trim()) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '项目名称不能为空' })
    }
    if (kind !== undefined && kind !== 'production' && kind !== 'test') {
      return reply.code(400).send({ error: 'INVALID_PROJECT_KIND', message: '项目类型不正确' })
    }
    const project = await fs.createProject(title.trim(), description?.trim() ?? '', kind ?? 'production')
    recordSystemLog({
      request,
      user: admin,
      level: 'info',
      category: 'system',
      action: 'create_project',
      result: 'success',
      project_id: project.id,
      message: '创建项目成功',
      cn_message: `管理员创建了${project.kind === 'test' ? '测试' : '正式'}项目 ${project.title}。`,
    })
    return reply.code(201).send(project)
  })

  // 获取项目详情（注入全局实体）
  fastify.get<{ Params: { id: string } }>('/projects/:id', async (request, reply) => {
    if (!requireAuthUser(request, reply)) return reply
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
        const admin = requireAdmin(request, reply)
        if (!admin) return reply
        const project = await fs.readProject(request.params.id)
        await createBackup({
          reason: 'project_update',
          projectId: request.params.id,
          user: admin,
          note: '更新项目信息前自动创建恢复点',
        })
        const { title, description, script, kind, lifecycle, settings } = request.body
        if (kind !== undefined && kind !== 'production' && kind !== 'test') {
          return reply.code(400).send({ error: 'INVALID_PROJECT_KIND', message: '项目类型不正确' })
        }
        if (lifecycle !== undefined && lifecycle !== 'active' && lifecycle !== 'archived') {
          return reply.code(400).send({ error: 'INVALID_PROJECT_LIFECYCLE', message: '项目状态不正确' })
        }
        const updated = {
          ...project,
          ...(title !== undefined && { title }),
          ...(description !== undefined && { description }),
          ...(script !== undefined && { script }),
          ...(kind !== undefined && { kind }),
          ...(lifecycle !== undefined && { lifecycle }),
          ...(settings !== undefined && { settings: { ...project.settings, ...settings } }),
          updated_at: new Date().toISOString(),
        }
        await fs.writeProject(updated)
        recordSystemLog({
          request,
          user: admin,
          level: 'info',
          category: 'system',
          action: 'update_project',
          result: 'success',
          project_id: request.params.id,
          message: '更新项目信息成功',
          cn_message: kind !== undefined && kind !== project.kind
            ? `管理员将项目 ${updated.title} 转为${kind === 'test' ? '测试项目' : '正式项目'}。`
            : lifecycle !== undefined && lifecycle !== project.lifecycle
              ? `管理员将项目 ${updated.title} 标记为${lifecycle === 'archived' ? '已归档' : '进行中'}。`
              : `管理员更新了项目 ${updated.title}。`,
          detail: { fields: Object.keys(request.body ?? {}) },
        })
        return updated
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )

  // 删除项目
  fastify.delete<{ Params: { id: string }; Body: { confirmation_title?: string } }>('/projects/:id', async (request, reply) => {
    try {
      const admin = requireAdmin(request, reply)
      if (!admin) return reply
      const project = await fs.readProject(request.params.id)
      if (project.kind === 'production' && request.body?.confirmation_title?.trim() !== project.title) {
        return reply.code(400).send({ error: 'PROJECT_CONFIRMATION_REQUIRED', message: '删除正式项目需要输入完整项目名称确认' })
      }
      await createBackup({
        reason: 'project_delete',
        projectId: request.params.id,
        user: admin,
        note: '删除项目前自动创建恢复点',
      })
      await fs.deleteProject(request.params.id)
      recordSystemLog({
        request,
        user: admin,
        level: 'warn',
        category: 'system',
        action: 'delete_project',
        result: 'success',
        project_id: request.params.id,
        message: '删除项目成功',
        cn_message: `管理员删除了${project.kind === 'test' ? '测试' : '正式'}项目 ${project.title}，删除前已自动创建恢复点。`,
      })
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
        const admin = requireAdmin(request, reply)
        if (!admin) return reply
        const project = await fs.readProject(request.params.id)
        await createBackup({
          reason: 'shot_reorder',
          projectId: request.params.id,
          user: admin,
          note: '调整镜头顺序前自动创建恢复点',
        })
        project.shot_order = request.body.shot_order
        project.updated_at = new Date().toISOString()
        await fs.writeProject(project)
        recordSystemLog({
          request,
          user: admin,
          level: 'info',
          category: 'shot',
          action: 'reorder_shots',
          result: 'success',
          project_id: request.params.id,
          message: '调整镜头顺序成功',
          cn_message: '管理员调整了故事板镜头顺序。',
          detail: { shot_count: project.shot_order.length },
        })
        return { shot_order: project.shot_order }
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )
}
