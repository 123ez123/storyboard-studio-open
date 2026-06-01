import type { FastifyInstance } from 'fastify'
import { analyzeScript } from '../services/scriptParser.js'
import { readSystemSettings, resetSystemPrompts, writeSystemSettings } from '../services/systemSettings.js'
import { configureTaskWorker, getTaskWorkerStatus } from '../queue/worker.js'
import { requireAdmin } from './auth.js'
import { recordSystemLog } from '../services/systemLog.js'
import { readLauncherStatus, readRestartRequest, requestBackendRestart } from '../services/serviceControl.js'

export async function systemSettingsRoutes(fastify: FastifyInstance) {
  fastify.get('/admin/settings', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    return {
      settings: readSystemSettings(),
      worker: getTaskWorkerStatus(),
      launcher: readLauncherStatus(),
      restart_request: readRestartRequest(),
    }
  })

  fastify.patch<{
    Body: {
      prompts?: {
        parse_script_system?: string
        analyze_script_system?: string
        user_prompt_template?: string
      }
      runtime?: {
        task_queue_concurrency?: number
        task_queue_paused?: boolean
        video_enabled?: boolean
        video_placeholder?: boolean
      }
    }
  }>('/admin/settings', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply

    const settings = writeSystemSettings(request.body ?? {}, admin.id)
    configureTaskWorker({
      concurrency: settings.runtime.task_queue_concurrency,
      paused: settings.runtime.task_queue_paused,
    })

    recordSystemLog({
      request,
      user: admin,
      level: 'info',
      category: 'system',
      action: 'update_system_settings',
      result: 'success',
      message: '管理员更新系统设置',
      cn_message: '管理员修改了提示词、生成开关或任务队列设置。',
      detail: {
        concurrency: settings.runtime.task_queue_concurrency,
        task_queue_paused: settings.runtime.task_queue_paused,
        video_enabled: settings.runtime.video_enabled,
      },
    })

    return {
      settings,
      worker: getTaskWorkerStatus(),
      launcher: readLauncherStatus(),
      restart_request: readRestartRequest(),
    }
  })

  fastify.post('/admin/settings/prompts/reset', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply

    const settings = resetSystemPrompts(admin.id)
    recordSystemLog({
      request,
      user: admin,
      level: 'warn',
      category: 'system',
      action: 'reset_prompts',
      result: 'success',
      message: '管理员恢复默认提示词',
      cn_message: '剧本拆分提示词已经恢复为系统默认版本。',
    })
    return { settings, worker: getTaskWorkerStatus(), launcher: readLauncherStatus(), restart_request: readRestartRequest() }
  })

  fastify.post<{
    Body: { script?: string; style_preset?: string }
  }>('/admin/settings/prompts/test', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply

    const script = request.body?.script?.trim()
    if (!script) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '请先输入测试剧本' })
    }

    const analysis = await analyzeScript(script, request.body?.style_preset ?? 'black_white_storyboard')
    recordSystemLog({
      request,
      user: admin,
      level: 'info',
      category: 'system',
      action: 'test_script_prompt',
      result: 'success',
      message: '管理员测试剧本拆分提示词',
      cn_message: '管理员在系统设置中运行了一次提示词测试，没有写入正式项目。',
      detail: { rows: analysis.rows.length },
    })
    return {
      ...analysis,
      count: analysis.rows.length,
    }
  })

  fastify.post('/admin/settings/restart', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return reply

    const result = requestBackendRestart(admin.id)
    if (!result.ok) {
      recordSystemLog({
        request,
        user: admin,
        level: 'warn',
        category: 'system',
        action: 'restart_requested',
        result: 'blocked',
        message: '管理员请求重启服务',
        cn_message: '当前不是由平台启动器启动，已阻止直接重启，避免后台退出后无法自动恢复。',
      })
      return reply.code(409).send({
        error: 'RESTART_MANAGER_REQUIRED',
        message: '当前没有检测到平台启动器。请用项目根目录的 start.bat 启动平台后，再使用这个按钮重启后端。',
        launcher: result.launcher,
      })
    }

    recordSystemLog({
      request,
      user: admin,
      level: 'warn',
      category: 'system',
      action: 'restart_requested',
      result: 'running',
      message: '管理员请求重启服务',
      cn_message: '管理员已请求启动器重启后端服务。',
      detail: { request_id: result.request.request_id },
    })
    return reply.code(202).send({
      request: result.request,
      launcher: result.launcher,
      message: '已发送后端重启请求，启动器会在几秒内执行。',
    })
  })
}
