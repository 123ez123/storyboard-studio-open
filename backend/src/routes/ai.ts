import type { FastifyInstance } from 'fastify'
import { parseScript, analyzeScript, buildShotTableRow, convertAnalysisToEntities } from '../services/scriptParser.js'
import * as fsService from '../services/fileSystem.js'
import { broadcast } from '../services/sse.js'
import {
  readRefs,
  writeRefs,
  matchAssetNameToEntity,
  updateCharacterEntity,
  updateSceneEntity,
  updatePropEntity,
} from '../routes/references.js'
import type { ParseScriptBody, AnalyzeScriptBody, CommitShotTableBody, ShotTableRow } from '../types/index.js'
import { currentAuthUser } from '../services/authRequest.js'
import { createBackup } from '../services/backupService.js'
import { bindShotRowsToAssetCatalog } from '../services/assetBindingMatcher.js'
import { requireAdmin } from '../services/shotLockGuard.js'

export async function aiRoutes(fastify: FastifyInstance) {
  // 剧本解析 → 自动创建镜头（兼容旧接口）
  fastify.post<{ Body: ParseScriptBody }>('/ai/parse-script', async (request, reply) => {
    // 剧本解析会覆盖项目镜头，必须先确认是管理员，再进入任何项目读写。
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    const { project_id, script, style_preset } = request.body
    if (!project_id || !script?.trim()) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '缺少 project_id 或 script' })
    }

    try {
      const project = await fsService.readProject(project_id)
      await createBackup({
        reason: 'shot_table_commit',
        projectId: project_id,
        user: currentAuthUser(request),
        note: '旧版剧本解析覆盖镜头前自动创建恢复点',
      })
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
          dialogue: parsed.dialogue,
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
    // 分析结果会写入项目草稿和全局实体，非管理员不能绕过前端直接调用。
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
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

      // 从全局实体读取，与 LLM 生成的实体合并
      const globalEntities = await fsService.readGlobalEntities()
      const mergedCharacters = mergeEntities(globalEntities.characters, characters, (a, b) => a.name === b.name)
      const mergedScenes = mergeEntities(globalEntities.scenes, scenes, (a, b) => a.name === b.name)
      const mergedProps = mergeEntities(globalEntities.props, props, (a, b) => a.name === b.name)

      // 自动补绑定：全局 references 按名称匹配到新合并的 entities
      const refs = await readRefs(project_id)
      let boundCount = 0
      for (const ref of refs) {
        if (ref.entity_id) continue
        if (ref.type === 'character') {
          const char = mergedCharacters.find((c) => matchAssetNameToEntity(ref.name, c.name))
          if (char) {
            const variantMatch = ref.name.match(/^(\d+)\s*[._\-]\s*(.+)$/)
            updateCharacterEntity(
              { characters: mergedCharacters },
              {
                entityId: char.name,
                variantCode: variantMatch?.[1],
                variantName: variantMatch?.[2] ?? ref.name,
              },
              ref.id
            )
            ref.entity_id = char.name
            boundCount++
          }
        } else if (ref.type === 'scene') {
          const scene = mergedScenes.find((s) => matchAssetNameToEntity(ref.name, s.name))
          if (scene) {
            updateSceneEntity({ scenes: mergedScenes }, { entityId: scene.name }, ref.id)
            ref.entity_id = scene.name
            boundCount++
          }
        } else if (ref.type === 'prop') {
          const prop = mergedProps.find((p) => matchAssetNameToEntity(ref.name, p.name))
          if (prop) {
            updatePropEntity({ props: mergedProps }, { entityId: prop.name }, ref.id)
            ref.entity_id = prop.name
            boundCount++
          }
        }
      }
      if (boundCount > 0) {
        await writeRefs(project_id, refs)
      }

      const rawRows = analysis.rows.map((row) =>
        buildShotTableRow(row, mergedCharacters, mergedScenes, mergedProps)
      )
      const assetBinding = bindShotRowsToAssetCatalog(rawRows, {
        characters: mergedCharacters,
        scenes: mergedScenes,
        props: mergedProps,
      })
      const rows = assetBinding.rows

      // 写入全局实体
      await fsService.writeGlobalEntities({
        characters: mergedCharacters,
        scenes: mergedScenes,
        props: mergedProps,
      })

      // 项目仅保存剧本和草稿表格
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
        bound_count: boundCount + assetBinding.boundCount,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '分析失败'
      return reply.code(500).send({ error: 'ANALYZE_FAILED', message: msg })
    }
  })

  // 提交分镜表格 → 生成正式镜头卡片
  fastify.post<{ Body: CommitShotTableBody }>('/ai/commit-shot-table', async (request, reply) => {
    // 提交分镜表会重建正式镜头列表，权限要在读取项目文件前完成。
    const admin = requireAdmin(request, reply)
    if (!admin) return reply
    const { project_id, rows } = request.body
    if (!project_id || !Array.isArray(rows)) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: '缺少 project_id 或 rows' })
    }

    try {
      const project = await fsService.readProject(project_id)
      await createBackup({
        reason: 'shot_table_commit',
        projectId: project_id,
        user: currentAuthUser(request),
        note: '提交分镜表格并生成故事版卡片前自动创建恢复点',
      })
      const oldShotOrder = [...project.shot_order]

      // 从全局实体获取角色/场景/道具（用于 buildShotTableRow 兜底）
      const globalEntities = await fsService.readGlobalEntities()

      const now = new Date().toISOString()
      const createdShots = []
      const createdShotIds: string[] = []

      for (const [index, row] of rows.entries()) {
        // 如果行的 scene_id/character_bindings/prop_ids 未能解析，用全局实体补一下
        const rowWithFallback = {
          ...row,
        }
        if (!rowWithFallback.scene_id && row.scene_id) {
          // 保留已有 scene_id，否则从全局实体按名称查找
        }

        const shot = await fsService.writeNewShot(project_id, {
          shot_code: String((index + 1) * 10).padStart(4, '0'),
          description: row.description,
          shot_type: row.shot_type,
          prompt: row.prompt,
          dialogue: row.dialogue,
          scene_id: row.scene_id,
          scene_asset_entity_id: row.scene_asset_entity_id,
          scene_asset_variant_id: row.scene_asset_variant_id,
          character_bindings: row.character_bindings,
          prop_ids: row.prop_ids,
          prop_asset_bindings: row.prop_asset_bindings,
          reference_ids: row.reference_asset_ids,
          asset_catalog_file_ids: row.asset_catalog_file_ids,
          asset_binding_status: row.asset_binding_status,
          asset_binding_note: row.asset_binding_note,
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

      // 删除旧镜头文件夹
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
