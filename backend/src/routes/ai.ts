import type { FastifyInstance } from 'fastify'
import { parseScript, analyzeScript, buildShotTableRow, convertAnalysisToEntities } from '../services/scriptParser.js'
import * as fsService from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import type { ParseScriptBody, AnalyzeScriptBody, CommitShotTableBody, ShotTableRow } from '../types/index.js'

export async function aiRoutes(fastify: FastifyInstance) {
  // 剧本解析 → 自动创建镜头（兼容旧接口）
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

  // 分析剧本 → 生成人物/场景/道具 + 分镜表格草稿
  fastify.post<{ Body: AnalyzeScriptBody }>('/ai/analyze-script', async (request, reply) => {
    const { project_id, script, style_preset } = request.body
    if (!project_id || !script?.trim()) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '缺少 project_id 或 script' })
    }

    try {
      const project = await fsService.readProject(project_id)
      project.script = script
      project.updated_at = new Date().toISOString()
      await fsService.writeProject(project)

      const analysis = await analyzeScript(script, style_preset ?? project.settings.style_preset)

      const { characters, scenes, props } = convertAnalysisToEntities(analysis)

      // 保留已有实体（避免覆盖用户已修正的资产绑定）
      const mergedCharacters = mergeEntities(project.characters ?? [], characters, (a, b) => a.name === b.name)
      const mergedScenes = mergeEntities(project.scenes ?? [], scenes, (a, b) => a.name === b.name)
      const mergedProps = mergeEntities(project.props ?? [], props, (a, b) => a.name === b.name)

      const rows = analysis.rows.map((row) =>
        buildShotTableRow(row, mergedCharacters, mergedScenes, mergedProps)
      )

      project.characters = mergedCharacters
      project.scenes = mergedScenes
      project.props = mergedProps
      project.shot_table_draft = {
        status: 'draft',
        rows,
        updated_at: new Date().toISOString(),
      }
      project.updated_at = new Date().toISOString()
      await fsService.writeProject(project)

      broadcast('project:reloaded', { project_id })
      return {
        characters: mergedCharacters,
        scenes: mergedScenes,
        props: mergedProps,
        rows,
        count: rows.length,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '分析失败'
      return reply.code(500).send({ error: 'ANALYZE_FAILED', message: msg })
    }
  })

  // 提交分镜表格 → 生成正式镜头卡片
  fastify.post<{ Body: CommitShotTableBody }>('/ai/commit-shot-table', async (request, reply) => {
    const { project_id, rows } = request.body
    if (!project_id || !Array.isArray(rows)) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '缺少 project_id 或 rows' })
    }

    try {
      const project = await fsService.readProject(project_id)
      const oldShotOrder = [...project.shot_order]

      // ============================================================
      // 单次原子写入：先建新 shot 文件，最后一次性更新 project.json
      // 避免与 createShot 内部的二次 readProject/writeProject 竞态
      // ============================================================
      const now = new Date().toISOString()
      const createdShots = []
      const createdShotIds: string[] = []

      for (const row of rows) {
        const shot = await fsService.writeNewShot(project_id, {
          description: row.description,
          shot_type: row.shot_type,
          prompt: row.prompt,
          scene_id: row.scene_id,
          character_bindings: row.character_bindings,
          prop_ids: row.prop_ids,
          reference_ids: row.reference_asset_ids,
        })
        createdShotIds.push(shot.id)
        createdShots.push(shot)
      }

      project.shot_order = createdShotIds
      project.shot_table_draft = {
        status: 'ready',
        rows,
        updated_at: now,
      }
      project.updated_at = now
      await fsService.writeProject(project)

      // 删除旧镜头文件夹（此时 project.json 已写入新 shot_order，安全）
      for (const shotId of oldShotOrder) {
        if (createdShotIds.includes(shotId)) continue
        try {
          await fsService.removeShotDir(project_id, shotId)
        } catch {
          // ignore
        }
      }

      broadcast('project:reloaded', { project_id })
      return { shots: createdShots, count: createdShots.length }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '提交失败'
      return reply.code(500).send({ error: 'COMMIT_FAILED', message: msg })
    }
  })
}

function mergeEntities<T>(existing: T[], incoming: T[], match: (a: T, b: T) => boolean): T[] {
  const result = [...existing]
  for (const item of incoming) {
    if (!result.some((r) => match(r, item))) {
      result.push(item)
    }
  }
  return result
}
