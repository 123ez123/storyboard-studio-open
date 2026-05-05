import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { projectsApi } from '@/api/projects'
import { shotsApi, type VideoAspectRatio, type VideoGenerateMode, type VideoGenerateModel } from '@/api/shots'
import { aiApi } from '@/api/ai'
import { useTaskStore } from '@/stores/taskStore'
import type { MaterialSource, Project, Shot, ProjectSummary, ShotType, ShotTableRow, Character, Scene, Prop } from '@/types'

export const useProjectStore = defineStore('project', () => {
  const taskStore = useTaskStore()
  const projects = ref<ProjectSummary[]>([])
  const currentProject = ref<Project | null>(null)
  const shots = ref<Shot[]>([])

  // 分镜表格阶段
  const shotTableDraft = ref<ShotTableRow[] | null>(null)
  const analyzingScript = ref(false)
  const committingShotTable = ref(false)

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

  async function fetchProject(id: string) {
    // 仅在首次加载或切换项目时显示全局 loading，刷新已有项目走静默更新避免闪烁
    const isInitial = !currentProject.value || currentProject.value.id !== id
    if (isInitial) loadingProject.value = true
    try {
      const project = await projectsApi.get(id)
      currentProject.value = project
      shots.value = project.shots ?? []
    } finally {
      if (isInitial) loadingProject.value = false
    }
  }

  async function createProject(title: string, description = '') {
    const project = await projectsApi.create(title, description)
    projects.value.unshift({
      id: project.id,
      title: project.title,
      description: project.description,
      shot_count: 0,
      updated_at: project.updated_at,
      created_at: project.created_at,
    })
    return project
  }

  async function deleteProject(id: string) {
    await projectsApi.delete(id)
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
      return result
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
      shotTableDraft.value = null
      return result
    } finally {
      committingShotTable.value = false
    }
  }

  function setShotTableDraft(rows: ShotTableRow[] | null) {
    shotTableDraft.value = rows
  }

  async function addShot(afterShotId: string | null = null) {
    if (!currentProject.value) return null
    const shot = await shotsApi.create(currentProject.value.id, {
      after_shot_id: afterShotId,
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
      prompt: string
      notes: string
      current_version: number
      approved_version: number
      reference_ids: string[]
      generation_context: Shot['generation_context']
    }>
  ) {
    if (!currentProject.value) return
    savingShot.value = shotId
    try {
      const updated = await shotsApi.update(currentProject.value.id, shotId, data)
      const idx = shots.value.findIndex((s) => s.id === shotId)
      if (idx >= 0) shots.value[idx] = updated
      return updated
    } finally {
      savingShot.value = null
    }
  }

  async function refreshShot(projectId: string, shotId: string) {
    try {
      const updated = await shotsApi.get(projectId, shotId)
      const idx = shots.value.findIndex((s) => s.id === shotId)
      if (idx >= 0) shots.value[idx] = updated
      else shots.value.push(updated)
    } catch {
    }
  }

  function buildShotGenerateParams(shot: Shot): {
    referenceIds?: string[]
    materials?: MaterialSource[]
  } {
    const project = currentProject.value
    if (!project) return {}

    const ids: string[] = []
    const materials: MaterialSource[] = []

    if (shot.scene_id) {
      const scene = project.scenes?.find((s) => s.id === shot.scene_id)
      if (scene?.asset_ids?.length) {
        ids.push(scene.asset_ids[0])
        materials.push({ kind: 'asset', asset_id: scene.asset_ids[0] })
      }
    }

    if (shot.character_bindings?.length) {
      for (const binding of shot.character_bindings) {
        const char = project.characters?.find((c) => c.id === binding.character_id)
        const variant = char?.variants?.find((v) => v.id === binding.variant_id) ?? char?.variants?.[0]
        if (variant?.asset_ids?.length) {
          ids.push(variant.asset_ids[0])
          materials.push({ kind: 'asset', asset_id: variant.asset_ids[0] })
        }
      }
    }

    if (shot.prop_ids?.length) {
      for (const propId of shot.prop_ids) {
        const prop = project.props?.find((p) => p.id === propId)
        if (prop?.asset_ids?.length) {
          ids.push(prop.asset_ids[0])
          materials.push({ kind: 'asset', asset_id: prop.asset_ids[0] })
        }
      }
    }

    return {
      referenceIds: ids.length > 0 ? ids : undefined,
      materials: materials.length > 0 ? materials : undefined,
    }
  }

  function removeShotLocally(shotId: string) {
    shots.value = shots.value.filter((s) => s.id !== shotId)
    if (currentProject.value) {
      currentProject.value.shot_order = currentProject.value.shot_order.filter((id) => id !== shotId)
    }
  }

  async function batchGenerateImages() {
    if (!currentProject.value || batchGenerating.value) return []
    const pending = orderedShots.value.filter((s) => s.current_version === 0)
    if (pending.length === 0) return []

    batchGenerating.value = true
    try {
      const errors: string[] = []
      const taskIds: string[] = []
      const maxConcurrent = 2
      let cursor = 0

      async function runNext() {
        const shot = pending[cursor]
        cursor += 1
        if (!shot) return

        try {
          const { referenceIds, materials } = buildShotGenerateParams(shot)
          const task = await generateShotImage(shot.id, {
            reference_ids: referenceIds,
            materials,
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
    aspectRatio?: '16:9' | '1:1' | '9:16' | '4:3' | '3:4'
    reference_ids?: string[]
    reference_images?: string[]
    materials?: MaterialSource[]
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
    const idx = shots.value.findIndex((s) => s.id === shotId)
    if (idx >= 0) shots.value[idx] = shot
    return shot
  }

  async function saveShotSketch(shotId: string, blob: Blob) {
    if (!currentProject.value) return
    const { shot } = await shotsApi.saveSketch(currentProject.value.id, shotId, blob)
    const idx = shots.value.findIndex((s) => s.id === shotId)
    if (idx >= 0) shots.value[idx] = shot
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
    const idx = shots.value.findIndex((s) => s.id === shotId)
    if (idx >= 0) shots.value[idx] = shot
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
    const version = shot.approved_version || shot.current_version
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

  function getCurrentMediaUrl(shot: Shot) {
    const current = getCurrentVersion(shot)
    return current ? `/images/${shot.project_id}/${shot.id}/${current.filename}` : null
  }

  function getCurrentImageUrl(shot: Shot) {
    const current = getCurrentVersion(shot)
    if (!current || (current.media_type ?? 'image') !== 'image') return null
    return `/images/${shot.project_id}/${shot.id}/${current.filename}`
  }

  return {
    projects,
    currentProject,
    shots,
    orderedShots,
    shotTableDraft,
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
    reorderShots,
    getVersionByNumber,
    getCurrentVersion,
    getVersionAssetUrl,
    getVersionPosterUrl,
    getCurrentMediaUrl,
    getCurrentImageUrl,
    refreshShot,
    removeShotLocally,
  }
})
