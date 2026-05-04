import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { projectsApi } from '@/api/projects'
import { shotsApi, type VideoAspectRatio, type VideoGenerateMode, type VideoGenerateModel } from '@/api/shots'
import { aiApi } from '@/api/ai'
import type { MaterialSource, Project, Shot, ProjectSummary, ShotType } from '@/types'

export const useProjectStore = defineStore('project', () => {
  const projects = ref<ProjectSummary[]>([])
  const currentProject = ref<Project | null>(null)
  const shots = ref<Shot[]>([])

  const loadingProject = ref(false)
  const savingShot = ref<string | null>(null)
  const parsingScript = ref(false)
  const generatingShot = ref<string | null>(null)
  const batchGenerating = ref(false)
  const batchProgress = ref(0)
  const batchTotal = ref(0)
  const batchErrors = ref<string[]>([])

  const orderedShots = computed(() => {
    if (!currentProject.value) return []
    return currentProject.value.shot_order
      .map((id) => shots.value.find((s) => s.id === id))
      .filter((s): s is Shot => !!s)
  })

  async function fetchProjects() {
    projects.value = await projectsApi.list()
  }

  async function fetchProject(id: string) {
    loadingProject.value = true
    try {
      const project = await projectsApi.get(id)
      currentProject.value = project
      shots.value = project.shots ?? []
    } finally {
      loadingProject.value = false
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
    batchProgress.value = 0
    batchTotal.value = pending.length
    batchErrors.value = []
    try {
      for (const shot of pending) {
        generatingShot.value = shot.id
        try {
          const { shot: updated } = await shotsApi.generate(currentProject.value.id, shot.id, {})
          const idx = shots.value.findIndex((s) => s.id === shot.id)
          if (idx >= 0) shots.value[idx] = updated
        } catch (error) {
          const label = shot.description || shot.id
          const message = error instanceof Error ? error.message : '生成失败'
          batchErrors.value.push(`${label}：${message}`)
        } finally {
          batchProgress.value++
          generatingShot.value = null
        }
      }
      return [...batchErrors.value]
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
      const { shot } = await shotsApi.generate(currentProject.value.id, shotId, options)
      const idx = shots.value.findIndex((s) => s.id === shotId)
      if (idx >= 0) shots.value[idx] = shot
      return shot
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
      const { shot } = await shotsApi.generateVideo(currentProject.value.id, shotId, options)
      const idx = shots.value.findIndex((s) => s.id === shotId)
      if (idx >= 0) shots.value[idx] = shot
      return shot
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
      const { shot } = await shotsApi.inpaint(
        currentProject.value.id,
        shotId,
        imageBlob,
        maskBlob,
        prompt
      )
      const idx = shots.value.findIndex((s) => s.id === shotId)
      if (idx >= 0) shots.value[idx] = shot
      return shot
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
