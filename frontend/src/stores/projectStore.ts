import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { projectsApi } from '@/api/projects'
import { shotsApi, type VideoAspectRatio, type VideoGenerateMode, type VideoGenerateModel, type VideoResolution } from '@/api/shots'
import { aiApi } from '@/api/ai'
import { entitiesApi } from '@/api/entities'
import { useTaskStore } from '@/stores/taskStore'
import type { MaterialSource, Project, ProjectKind, Shot, ProjectSummary, ShotType, ShotTableRow, Character, Scene, Prop, ReferenceMode } from '@/types'

function uniqueMaterialSources(materials: MaterialSource[]) {
  const seen = new Set<string>()
  return materials.filter((item) => {
    const key = item.kind === 'asset'
      ? `asset:${item.asset_id}`
      : item.kind === 'asset-catalog-file'
        ? `catalog:${item.file_id}`
        : `version:${item.version}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export const useProjectStore = defineStore('project', () => {
  const taskStore = useTaskStore()
  const projects = ref<ProjectSummary[]>([])
  const currentProject = ref<Project | null>(null)
  const shots = ref<Shot[]>([])

  // 分镜表格阶段
  const shotTableDraft = ref<ShotTableRow[] | null>(null)
  const tableCommitted = ref(false)
  const storyboardViewMode = ref<'cards' | 'table'>('cards')
  const analyzingScript = ref(false)
  const committingShotTable = ref(false)

  const globalCharacters = ref<Character[]>([])
  const globalScenes = ref<Scene[]>([])
  const globalProps = ref<Prop[]>([])

  const effectiveCharacters = computed(() =>
    currentProject.value?.characters?.length ? currentProject.value.characters : globalCharacters.value
  )
  const effectiveScenes = computed(() =>
    currentProject.value?.scenes?.length ? currentProject.value.scenes : globalScenes.value
  )
  const effectiveProps = computed(() =>
    currentProject.value?.props?.length ? currentProject.value.props : globalProps.value
  )

  const loadingProject = ref(false)
  const savingShot = ref<string | null>(null)
  const parsingScript = ref(false)
  const generatingShot = ref<string | null>(null)
  const batchGenerating = ref(false)

  const orderedShots = computed(() => {
    if (!currentProject.value) return []
    return currentProject.value.shot_order
      .map((id) => shots.value.find((s) => s.id === id))
      .filter((s): s is Shot => !!s)
  })

  const activeBatchTasks = computed(() =>
    taskStore.taskList.filter((task) => task.type === 'image.generate' && task.status !== 'done' && task.status !== 'cancelled')
  )

  const batchProgress = computed(() => {
    const tasks = activeBatchTasks.value
    if (tasks.length === 0) return 0
    return tasks.filter((task) => task.status === 'done' || task.status === 'failed').length
  })

  const batchTotal = computed(() => activeBatchTasks.value.length)

  const batchErrors = computed(() =>
    activeBatchTasks.value.filter((task) => task.status === 'failed' && task.error).map((task) => {
      const shot = shots.value.find((item) => item.id === task.shotId)
      const label = shot?.description || task.shotId || task.id
      return `${label}：${task.error}`
    })
  )

  const hasShotTableDraft = computed(() => {
    return shotTableDraft.value !== null && shotTableDraft.value.length > 0
  })

  async function fetchProjects() {
    projects.value = await projectsApi.list()
  }

  async function fetchGlobalEntities() {
    const data = await entitiesApi.list()
    globalCharacters.value = data.characters
    globalScenes.value = data.scenes
    globalProps.value = data.props
  }

  async function fetchProject(id: string) {
    // 仅在首次加载或切换项目时显示全局 loading，刷新已有项目走静默更新避免闪烁
    const isInitial = !currentProject.value || currentProject.value.id !== id
    if (isInitial) loadingProject.value = true
    try {
      const [project] = await Promise.all([
        projectsApi.get(id),
        isInitial ? fetchGlobalEntities() : Promise.resolve(),
      ])
      currentProject.value = project
      shots.value = project.shots ?? []
      // 中文说明：刷新页面后也要恢复草稿表格，否则用户校对到一半会看不到未提交内容。
      const draft = project.shot_table_draft
      if ((draft?.rows?.length ?? 0) > 0) {
        shotTableDraft.value = draft?.rows ?? []
        tableCommitted.value = draft?.status === 'ready'
        storyboardViewMode.value = draft?.status === 'draft' ? 'table' : storyboardViewMode.value
      } else {
        shotTableDraft.value = null
        tableCommitted.value = false
      }
    } finally {
      if (isInitial) loadingProject.value = false
    }
  }

  async function createProject(title: string, description = '', kind: ProjectKind = 'production') {
    const project = await projectsApi.create(title, description, kind)
    projects.value.unshift({
      id: project.id,
      kind: project.kind,
      lifecycle: project.lifecycle,
      title: project.title,
      description: project.description,
      shot_count: 0,
      updated_at: project.updated_at,
      created_at: project.created_at,
    })
    return project
  }

  async function deleteProject(id: string, confirmationTitle?: string) {
    await projectsApi.delete(id, confirmationTitle)
    projects.value = projects.value.filter((p) => p.id !== id)
    if (currentProject.value?.id === id) {
      currentProject.value = null
      shots.value = []
    }
  }

  async function parseScript(script: string) {
    if (!currentProject.value) return
    parsingScript.value = true
    try {
      await aiApi.parseScript(
        currentProject.value.id,
        script,
        currentProject.value.settings.style_preset
      )
      await fetchProject(currentProject.value.id)
    } finally {
      parsingScript.value = false
    }
  }

  async function analyzeScript(script: string) {
    if (!currentProject.value) return null
    analyzingScript.value = true
    try {
      const result = await aiApi.analyzeScript(
        currentProject.value.id,
        script,
        currentProject.value.settings.style_preset
      )
      await fetchProject(currentProject.value.id)
      shotTableDraft.value = result.rows
      tableCommitted.value = false
      return { rows: result.rows, boundCount: result.bound_count ?? 0 }
    } finally {
      analyzingScript.value = false
    }
  }

  async function commitShotTable(rows: ShotTableRow[]) {
    if (!currentProject.value) return null
    committingShotTable.value = true
    try {
      const result = await aiApi.commitShotTable(currentProject.value.id, rows)
      // 直接用返回值更新本地状态，避免触发 fetchProject 的全局 loading 闪烁
      if (currentProject.value) {
        currentProject.value.shot_order = result.shots.map((s) => s.id)
        currentProject.value.shot_table_draft = {
          status: 'ready',
          rows,
          updated_at: new Date().toISOString(),
        }
      }
      shots.value = result.shots
      // 不清空 shotTableDraft，保留表格数据供侧边栏折叠查阅
      tableCommitted.value = true
      return result
    } finally {
      committingShotTable.value = false
    }
  }

  function setShotTableDraft(rows: ShotTableRow[] | null) {
    shotTableDraft.value = rows
    if (!rows) tableCommitted.value = false
  }

  async function addShot(afterShotId: string | null = null, shotCode?: string, assignment?: {
    assignee_id?: string
    assignee_name?: string
    task_status?: Shot['task_status']
  }) {
    if (!currentProject.value) return null
    const shot = await shotsApi.create(currentProject.value.id, {
      after_shot_id: afterShotId,
      shot_code: shotCode,
      ...assignment,
    })
    shots.value.push(shot)
    await fetchProject(currentProject.value.id)
    return shot
  }

  async function deleteShot(shotId: string) {
    if (!currentProject.value) return
    await shotsApi.delete(currentProject.value.id, shotId)
    shots.value = shots.value.filter((s) => s.id !== shotId)
    if (currentProject.value) {
      currentProject.value.shot_order = currentProject.value.shot_order.filter((id) => id !== shotId)
    }
  }

  async function updateShot(
    shotId: string,
    data: Partial<{
      description: string
      shot_type: ShotType
      shot_code: string
      prompt: string
      notes: string
      current_version: number
      approved_version: number
      review_status: Shot['review_status']
      assignee_id: string
      assignee_name: string
      task_status: Shot['task_status']
      reference_ids: string[]
      generation_context: Shot['generation_context']
    }>
  ) {
    if (!currentProject.value) return
    savingShot.value = shotId
    try {
      const updated = await shotsApi.update(currentProject.value.id, shotId, data)
      replaceShotLocally(updated)
      return updated
    } finally {
      savingShot.value = null
    }
  }

  function replaceShotLocally(updated: Shot) {
    const idx = shots.value.findIndex((s) => s.id === updated.id)
    if (idx >= 0) {
      const next = [...shots.value]
      next[idx] = updated
      shots.value = next
    } else {
      shots.value = [...shots.value, updated]
    }
  }

  async function refreshShot(projectId: string, shotId: string) {
    try {
      const updated = await shotsApi.get(projectId, shotId)
      replaceShotLocally(updated)
    } catch {
    }
  }

  function buildShotGenerateParams(shot: Shot): {
    referenceIds?: string[]
    materials?: MaterialSource[]
    referenceMode?: ReferenceMode
  } {
    const chars = effectiveCharacters.value
    const scenes = effectiveScenes.value
    const props = effectiveProps.value

    const ids: string[] = []
    const materials: MaterialSource[] = []

    for (const fileId of shot.asset_catalog_file_ids ?? []) {
      materials.push({ kind: 'asset-catalog-file', file_id: fileId })
    }

    if (shot.scene_id) {
      const scene = scenes.find((s) => s.id === shot.scene_id)
      if (scene?.asset_ids?.length) {
        for (const assetId of scene.asset_ids) {
          ids.push(assetId)
          materials.push({ kind: 'asset', asset_id: assetId })
        }
      }
    }

    if (shot.character_bindings?.length) {
      for (const binding of shot.character_bindings) {
        const char = chars.find((c) => c.id === binding.character_id)
        const variant = char?.variants?.find((v) => v.id === binding.variant_id) ?? char?.variants?.[0]
        if (variant?.asset_ids?.length) {
          for (const assetId of variant.asset_ids) {
            ids.push(assetId)
            materials.push({ kind: 'asset', asset_id: assetId })
          }
        }
      }
    }

    if (shot.prop_ids?.length) {
      for (const propId of shot.prop_ids) {
        const prop = props.find((p) => p.id === propId)
        if (prop?.asset_ids?.length) {
          for (const assetId of prop.asset_ids) {
            ids.push(assetId)
            materials.push({ kind: 'asset', asset_id: assetId })
          }
        }
      }
    }

    const uniqueMaterials = uniqueMaterialSources(materials)
    // 中文说明：批量生成优先保证角色不串图；多角色镜头默认传完整参考图，不再因为数量超过 3 自动丢图。
    const referenceMode: ReferenceMode = 'full'

    return {
      referenceIds: ids.length > 0 ? ids : undefined,
      materials: uniqueMaterials.length > 0 ? uniqueMaterials : undefined,
      referenceMode,
    }
  }

  function removeShotLocally(shotId: string) {
    shots.value = shots.value.filter((s) => s.id !== shotId)
    if (currentProject.value) {
      currentProject.value.shot_order = currentProject.value.shot_order.filter((id) => id !== shotId)
    }
  }

  function checkShotBindings(shot: Shot) {
    const details: string[] = []
    if (shot.scene_id) details.push('场景')
    if (shot.character_bindings?.length) details.push(`人物×${shot.character_bindings.length}`)
    if (shot.prop_ids?.length) details.push(`道具×${shot.prop_ids.length}`)
    return { hasBindings: details.length > 0, details }
  }

  function shotText(shot: Shot) {
    return `${shot.description ?? ''} ${shot.dialogue ?? ''} ${shot.prompt ?? ''}`.toLowerCase()
  }

  function checkShotGenerationIssues(shot: Shot) {
    const issues: string[] = []
    const text = shotText(shot)
    const mentionedCharacters = effectiveCharacters.value.filter((character) =>
      character.name.trim() && text.includes(character.name.trim().toLowerCase())
    )
    const boundCharacterIds = new Set(shot.character_bindings?.map((binding) => binding.character_id) ?? [])
    const missingCharacters = mentionedCharacters.filter((character) => !boundCharacterIds.has(character.id))
    const hasCatalogBinding = Boolean(
      shot.asset_catalog_file_ids?.length ||
      shot.scene_asset_entity_id ||
      shot.character_bindings?.some((binding) => binding.asset_entity_id) ||
      shot.prop_ids?.some((propId) => shot.prop_asset_bindings?.[propId]?.asset_entity_id)
    )

    if (!shot.prompt.trim() || shot.prompt.trim().length < 12) issues.push('提示词过短')
    if (!shot.scene_id) issues.push('缺场景')
    if (mentionedCharacters.length > 0 && missingCharacters.length > 0) {
      issues.push(`漏角色：${missingCharacters.map((item) => item.name).join('、')}`)
    }
    if ((shot.character_bindings?.length ?? 0) > 4) issues.push('单镜头角色较多')
    if (!hasCatalogBinding) issues.push('缺资产绑定')
    return issues
  }

  function precheckBatchGenerate() {
    if (!currentProject.value) return { total: 0, bound: [] as Shot[], unbound: [] as Shot[], risky: [] as Array<{ shot: Shot; issues: string[] }> }
    const pending = orderedShots.value.filter((s) => s.current_version === 0)
    const bound: Shot[] = []
    const unbound: Shot[] = []
    const risky: Array<{ shot: Shot; issues: string[] }> = []
    for (const shot of pending) {
      if (checkShotBindings(shot).hasBindings) {
        bound.push(shot)
      } else {
        unbound.push(shot)
      }
      const issues = checkShotGenerationIssues(shot)
      if (issues.length > 0) risky.push({ shot, issues })
    }
    return { total: pending.length, bound, unbound, risky }
  }

  async function batchGenerateImages(options: {
    model?: string
    imageSize?: string
    aspectRatio?: '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'
    size?: string
  } = {}) {
    if (!currentProject.value || batchGenerating.value) return []
    const pending = orderedShots.value.filter((s) => s.current_version === 0)
    if (pending.length === 0) return []

    // 清理旧任务队列，避免新任务被旧任务堵塞
    await taskStore.clearAllTasks(currentProject.value.id)

    batchGenerating.value = true
    try {
      const errors: string[] = []
      const taskIds: string[] = []
      const maxConcurrent = 20
      let cursor = 0

      async function runNext() {
        const shot = pending[cursor]
        cursor += 1
        if (!shot) return

        try {
          const { referenceIds, materials, referenceMode } = buildShotGenerateParams(shot)
          const task = await generateShotImage(shot.id, {
            model: options.model || undefined,
            imageSize: options.imageSize,
            aspectRatio: options.aspectRatio,
            size: options.size,
            reference_ids: referenceIds,
            materials,
            reference_mode: referenceMode,
            generation_source: 'batch',
          })
          if (task?.taskId) taskIds.push(task.taskId)
        } catch (error) {
          const label = shot.description || shot.id
          const message = error instanceof Error ? error.message : '生成失败'
          errors.push(`${label}：${message}`)
        }

        await runNext()
      }

      await Promise.all(
        Array.from({ length: Math.min(maxConcurrent, pending.length) }, () => runNext())
      )

      return errors.length > 0 ? errors : taskIds
    } finally {
      batchGenerating.value = false
      generatingShot.value = null
    }
  }

  async function generateShotImage(shotId: string, options: {
    prompt?: string
    seed?: number
    steps?: number
    model?: string
    width?: number
    height?: number
    size?: string
    imageSize?: string
    aspectRatio?: '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'
    reference_ids?: string[]
    reference_images?: string[]
    materials?: MaterialSource[]
    reference_mode?: ReferenceMode
    generation_source?: 'batch' | 'manual'
  } = {}) {
    if (!currentProject.value) return
    generatingShot.value = shotId
    try {
      const task = await shotsApi.generate(currentProject.value.id, shotId, options)
      taskStore.upsertTask({
        id: task.taskId,
        type: 'image.generate',
        projectId: currentProject.value.id,
        shotId,
        payload: null,
        status: task.status,
        attempts: 0,
        maxAttempts: 3,
        progress: 0,
        createdAt: Date.now(),
        cancelRequested: false,
      })
      return task
    } finally {
      generatingShot.value = null
    }
  }

  async function generateShotVideo(shotId: string, options: {
    model: VideoGenerateModel
    mode: VideoGenerateMode
    prompt?: string
    start_version?: number
    end_version?: number
    start_material?: MaterialSource
    end_material?: MaterialSource
    materials?: MaterialSource[]
    duration?: number
    aspect_ratio?: VideoAspectRatio
    resolution?: VideoResolution
    seed?: number
  }) {
    if (!currentProject.value) return
    generatingShot.value = shotId
    try {
      const task = await shotsApi.generateVideo(currentProject.value.id, shotId, options)
      taskStore.upsertTask({
        id: task.taskId,
        type: 'video.generate',
        projectId: currentProject.value.id,
        shotId,
        payload: null,
        status: task.status,
        attempts: 0,
        maxAttempts: 3,
        progress: 0,
        createdAt: Date.now(),
        cancelRequested: false,
      })
      return task
    } finally {
      generatingShot.value = null
    }
  }

  async function uploadShotImage(shotId: string, file: File) {
    if (!currentProject.value) return
    const { shot } = await shotsApi.upload(currentProject.value.id, shotId, file)
    replaceShotLocally(shot)
    return shot
  }

  async function saveShotSketch(shotId: string, blob: Blob) {
    if (!currentProject.value) return
    const { shot } = await shotsApi.saveSketch(currentProject.value.id, shotId, blob)
    replaceShotLocally(shot)
    return shot
  }

  async function inpaintShot(shotId: string, imageBlob: Blob, maskBlob: Blob, prompt: string) {
    if (!currentProject.value) return
    generatingShot.value = shotId
    try {
      const task = await shotsApi.inpaint(
        currentProject.value.id,
        shotId,
        imageBlob,
        maskBlob,
        prompt
      )
      taskStore.upsertTask({
        id: task.taskId,
        type: 'image.inpaint',
        projectId: currentProject.value.id,
        shotId,
        payload: null,
        status: task.status,
        attempts: 0,
        maxAttempts: 3,
        progress: 0,
        createdAt: Date.now(),
        cancelRequested: false,
      })
      return task
    } finally {
      generatingShot.value = null
    }
  }

  async function approveVersion(shotId: string, version: number) {
    if (!currentProject.value) return
    const shot = await shotsApi.approve(currentProject.value.id, shotId, version)
    replaceShotLocally(shot)
    return shot
  }

  async function deleteShotVersion(shotId: string, version: number) {
    if (!currentProject.value) return
    const { shot } = await shotsApi.deleteVersion(currentProject.value.id, shotId, version)
    replaceShotLocally(shot)
    return shot
  }

  async function reorderShots(newOrder: string[]) {
    if (!currentProject.value) return
    await projectsApi.reorder(currentProject.value.id, newOrder)
    currentProject.value.shot_order = newOrder
  }

  function getVersionByNumber(shot: Shot, version: number) {
    return shot.versions.find((item) => item.version === version) ?? null
  }

  function getCurrentVersion(shot: Shot) {
    const version = shot.current_version || shot.approved_version
    return version > 0 ? getVersionByNumber(shot, version) : null
  }

  function getVersionAssetUrl(shot: Shot, version: number) {
    const target = getVersionByNumber(shot, version)
    if (!target) return null
    return `/images/${shot.project_id}/${shot.id}/${target.filename}`
  }

  function getVersionPosterUrl(shot: Shot, version: number) {
    const target = getVersionByNumber(shot, version)
    if (!target?.poster_filename) return null
    return `/images/${shot.project_id}/${shot.id}/${target.poster_filename}`
  }

  function mediaVersionCacheKey(shot: Shot, filename: string) {
    const version = shot.versions.find((item) => item.filename === filename || item.poster_filename === filename)
    return encodeURIComponent(`${version?.version ?? 0}:${filename}:${version?.generated_at ?? ''}`)
  }

  function getCurrentMediaUrl(shot: Shot) {
    const current = getCurrentVersion(shot)
    if (!current) return null
    // 中文说明：提示词自动保存会更新 shot.updated_at；图片 URL 只跟媒体版本走，避免右侧分镜缩略图反复闪烁。
    return `/images/${shot.project_id}/${shot.id}/${current.filename}?v=${mediaVersionCacheKey(shot, current.filename)}`
  }

  function getCurrentImageUrl(shot: Shot) {
    const current = getCurrentVersion(shot)
    if (!current || (current.media_type ?? 'image') !== 'image') return null
    return `/images/${shot.project_id}/${shot.id}/${current.filename}?v=${mediaVersionCacheKey(shot, current.filename)}`
  }

  return {
    projects,
    currentProject,
    shots,
    orderedShots,
    globalCharacters,
    globalScenes,
    globalProps,
    effectiveCharacters,
    effectiveScenes,
    effectiveProps,
    shotTableDraft,
    tableCommitted,
    storyboardViewMode,
    hasShotTableDraft,
    analyzingScript,
    committingShotTable,
    loadingProject,
    savingShot,
    parsingScript,
    generatingShot,
    batchGenerating,
    batchProgress,
    batchTotal,
    batchErrors,
    fetchProjects,
    fetchGlobalEntities,
    fetchProject,
    createProject,
    deleteProject,
    parseScript,
    analyzeScript,
    commitShotTable,
    setShotTableDraft,
    addShot,
    deleteShot,
    updateShot,
    generateShotImage,
    batchGenerateImages,
    generateShotVideo,
    uploadShotImage,
    saveShotSketch,
    inpaintShot,
    approveVersion,
    deleteShotVersion,
    reorderShots,
    getVersionByNumber,
    getCurrentVersion,
    getVersionAssetUrl,
    getVersionPosterUrl,
    getCurrentMediaUrl,
    getCurrentImageUrl,
    refreshShot,
    removeShotLocally,
    buildShotGenerateParams,
    checkShotBindings,
    checkShotGenerationIssues,
    precheckBatchGenerate,
  }
})
