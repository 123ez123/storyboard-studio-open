import type { FastifyInstance } from 'fastify'
import { parseScript } from '../services/scriptParser.js'
import * as fsService from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import type { ParseScriptBody } from '../types/index.js'

export async function aiRoutes(fastify: FastifyInstance) {
  // 剧本解析 → 自动创建镜头
  fastify.post<{ Body: ParseScriptBody }>('/ai/parse-script', async (request, reply) => {
    const { project_id, script, style_preset } = request.body
    if (!project_id || !script?.trim()) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '缺少 project_id 或 script' })
    }

    try {
      const project = await fsService.readProject(project_id)
      project.script = script
      project.updated_at = new Date().toISOString()
      await fsService.writeProject(project)

      const parsedShots = await parseScript(script, style_preset ?? project.settings.style_preset)

      const newProject = await fsService.readProject(project_id)
      newProject.shot_order = []
      newProject.updated_at = new Date().toISOString()
      await fsService.writeProject(newProject)

      const createdShots = []
      for (const parsed of parsedShots) {
        const shot = await fsService.createShot(project_id, null, {
          description: parsed.description,
          shot_type: parsed.shot_type,
          prompt: parsed.prompt,
        })
        createdShots.push(await fsService.readShot(project_id, shot.id))
      }

      broadcast('project:reloaded', { project_id })
      return { shots: createdShots, count: createdShots.length }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '解析失败'
      return reply.code(500).send({ error: 'PARSE_FAILED', message: msg })
    }
  })
}
