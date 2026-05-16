<template>
  <div class="min-h-screen pt-11 dot-grid">
    <AppHeader :title="headerTitle" :backTo="`/project/${id}`">
      <template #actions>
        <button
          class="btn-secondary text-sm flex items-center gap-1.5"
          :class="showAssets ? 'border-brand-500/50 text-brand-400 bg-brand-50' : ''"
          @click="showAssets = !showAssets"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.8"/>
            <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
            <path stroke-linecap="round" stroke-width="1.8" d="M21 15l-5-5L5 21"/>
          </svg>
          资产库
        </button>

        <div class="flex items-center gap-1">
          <router-link
            v-if="prevShotId"
            :to="`/project/${id}/shot/${prevShotId}`"
            class="btn-ghost text-sm"
            title="上一个镜头"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>
            </svg>
          </router-link>
          <router-link
            v-if="nextShotId"
            :to="`/project/${id}/shot/${nextShotId}`"
            class="btn-ghost text-sm"
            title="下一个镜头"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
            </svg>
          </router-link>
        </div>

        <div class="w-px h-5 bg-line"/>

        <button
          class="btn-primary text-sm flex items-center gap-1.5"
          :disabled="!shot || shot.current_version === 0 || submittingReview"
          @click="handleSubmitReview"
        >
          <svg v-if="submittingReview" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          {{ submittingReview ? '提交中...' : '提交导演审核' }}
        </button>
      </template>
    </AppHeader>

    <div class="flex min-h-[calc(100vh-2.75rem)]">
      <!-- 左侧资产库抽屉：默认隐藏，需要时再打开，避免遮住单镜头精修主流程 -->
      <div
        class="shrink-0 border-r border-line bg-bg-panel/50 backdrop-blur transition-all duration-300 overflow-hidden"
        :class="showAssets ? 'w-80' : 'w-0'"
      >
        <div v-show="showAssets" class="sticky top-14 w-80 p-4 space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-sm font-medium text-ink-primary">资产库</p>
              <p class="text-xs text-ink-muted mt-0.5">点击素材投放到当前镜头</p>
            </div>
            <button
              class="w-7 h-7 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-bg-elevated transition-colors"
              title="收起资产库"
              @click="showAssets = false"
            >
              <svg class="w-4 h-4 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>
              </svg>
            </button>
          </div>
          <AssetLibrary @assign="handleAssignMaterial" />
          <TaskTray />
          <LogPanel />
        </div>
      </div>

    <main class="flex-1 min-w-0 px-6 py-5">
      <div class="max-w-[1800px] mx-auto">
      <div v-if="loading" class="flex justify-center py-24">
        <div class="w-8 h-8 rounded-full border-2 border-brand-500 border-t-transparent animate-spin"/>
      </div>

      <div v-else-if="shot" class="space-y-5">
        <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
          <div class="space-y-4 min-w-0">
            <div class="card p-3">
              <FabricCanvas :shot="shot" />
            </div>

            <div class="card p-4">
              <VersionHistory :shot="shot" @selectVersion="handleSelectVersion"/>
            </div>
          </div>

          <div class="space-y-4 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto pr-0.5">
            <div class="card p-4 space-y-3">
              <div class="grid grid-cols-2 gap-1 p-1 bg-bg-elevated rounded-xl border border-line w-full">
                <button
                  class="w-full px-4 py-2.5 text-sm font-medium rounded-lg transition-all duration-150"
                  :class="generationPanel === 'image'
                    ? 'bg-brand-50 text-brand-400 border border-brand-500/40 shadow-sm'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-bg-overlay border border-transparent'"
                  @click="generationPanel = 'image'"
                >
                  生成图片
                </button>
                <button
                  class="w-full px-4 py-2.5 text-sm font-medium rounded-lg transition-all duration-150"
                  :class="generationPanel === 'video'
                    ? 'bg-brand-50 text-brand-400 border border-brand-500/40 shadow-sm'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-bg-overlay border border-transparent'"
                  @click="generationPanel = 'video'"
                >
                  生成视频
                </button>
              </div>

              <template v-if="generationPanel === 'image'">
                <PromptEditor :shot="shot"/>
                <GenerateControls
                  :shot="shot"
                  :assets="projectAssets"
                  :active-slot="activeSlot"
                  @activate-slot="setActiveSlot"
                  @update-context="updateImageMaterials"
                />
              </template>
              <VideoGenerateControls
                v-else
                :shot="shot"
                :assets="projectAssets"
                :active-slot="activeSlot"
                @activate-slot="setActiveSlot"
                @update-start="updateVideoStart"
                @update-end="updateVideoEnd"
                @update-materials="updateVideoMaterials"
              />
            </div>

            <div class="card p-4">
              <div class="label mb-3">手动上传图片</div>
              <UploadZone :shot="shot"/>
            </div>
          </div>
        </div>

        <div
          v-if="error"
          class="px-4 py-3 bg-danger-bg border border-danger/30 rounded-lg text-sm text-danger"
        >
          {{ error }}
          <button class="ml-2 underline opacity-70 hover:opacity-100" @click="error = ''">关闭</button>
        </div>
      </div>

      <div v-else class="flex flex-col items-center justify-center py-24 text-center">
        <p class="text-ink-secondary mb-4">镜头不存在</p>
        <router-link :to="`/project/${id}`" class="btn-primary">返回故事板</router-link>
      </div>
      </div>
    </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import FabricCanvas from '@/components/shot-edit/FabricCanvas.vue'
import PromptEditor from '@/components/shot-edit/PromptEditor.vue'
import GenerateControls from '@/components/shot-edit/GenerateControls.vue'
import VideoGenerateControls from '@/components/shot-edit/VideoGenerateControls.vue'
import UploadZone from '@/components/shot-edit/UploadZone.vue'
import VersionHistory from '@/components/shot-edit/VersionHistory.vue'
import AssetLibrary from '@/components/shot-edit/AssetLibrary.vue'
import TaskTray from '@/components/common/TaskTray.vue'
import LogPanel from '@/components/common/LogPanel.vue'
import { useProjectStore } from '@/stores/projectStore'
import { shotsApi } from '@/api/shots'
import { refsApi } from '@/api/references'
import type { MaterialSource, RefAsset, Shot } from '@/types'

type ActiveSlot = 'image-materials' | 'video-start' | 'video-end' | 'video-materials' | null

const props = defineProps<{ id: string; shotId: string }>()

const store = useProjectStore()
const loading = ref(false)
const submittingReview = ref(false)
const error = ref('')
const localShot = ref<Shot | null>(null)
const generationPanel = ref<'image' | 'video'>('image')
const activeSlot = ref<ActiveSlot>('image-materials')
const projectAssets = ref<RefAsset[]>([])
const showAssets = ref(false)

const shot = computed(
  () => localShot.value ?? store.shots.find((s) => s.id === props.shotId) ?? null
)

const shotIndex = computed(() =>
  store.currentProject ? store.currentProject.shot_order.indexOf(props.shotId) : -1
)

const prevShotId = computed(() => {
  if (!store.currentProject || shotIndex.value <= 0) return null
  return store.currentProject.shot_order[shotIndex.value - 1]
})

const nextShotId = computed(() => {
  if (!store.currentProject || shotIndex.value < 0) return null
  const order = store.currentProject.shot_order
  return shotIndex.value < order.length - 1 ? order[shotIndex.value + 1] : null
})

const headerTitle = computed(() => {
  if (!shot.value) return '编辑分镜'
  const num = shot.value.shot_code || (shotIndex.value >= 0 ? String(shotIndex.value + 1).padStart(3, '0') : '?')
  return `镜头 ${num}${shot.value.description ? '：' + shot.value.description : ''}`
})

watch(generationPanel, (value) => {
  activeSlot.value = value === 'image' ? 'image-materials' : 'video-start'
}, { immediate: true })

function buildGenerationContext(nextShot: Shot, patch: {
  imageMaterials?: MaterialSource[]
  videoStart?: MaterialSource | undefined
  videoEnd?: MaterialSource | undefined
  videoMaterials?: MaterialSource[]
}) {
  return {
    image: {
      materials: patch.imageMaterials ?? nextShot.generation_context?.image.materials ?? [],
    },
    video: {
      start: patch.videoStart ?? nextShot.generation_context?.video.start,
      end: patch.videoEnd ?? nextShot.generation_context?.video.end,
      materials: patch.videoMaterials ?? nextShot.generation_context?.video.materials ?? [],
    },
  }
}

async function persistContext(patch: {
  imageMaterials?: MaterialSource[]
  videoStart?: MaterialSource | undefined
  videoEnd?: MaterialSource | undefined
  videoMaterials?: MaterialSource[]
}) {
  if (!shot.value) return
  try {
    await store.updateShot(shot.value.id, {
      generation_context: buildGenerationContext(shot.value, patch),
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存素材失败'
  }
}

function setActiveSlot(slot: ActiveSlot) {
  activeSlot.value = slot
}

function handleAssignMaterial(material: MaterialSource) {
  if (!shot.value || !activeSlot.value) return
  if (activeSlot.value === 'image-materials') {
    void updateImageMaterials([...(shot.value.generation_context?.image.materials ?? []), material])
    return
  }
  if (activeSlot.value === 'video-start') {
    void updateVideoStart(material)
    return
  }
  if (activeSlot.value === 'video-end') {
    void updateVideoEnd(material)
    return
  }
  void updateVideoMaterials([...(shot.value.generation_context?.video.materials ?? []), material])
}

async function updateImageMaterials(materials: MaterialSource[]) {
  await persistContext({ imageMaterials: materials })
}

async function updateVideoStart(material: MaterialSource | undefined) {
  await persistContext({ videoStart: material })
}

async function updateVideoEnd(material: MaterialSource | undefined) {
  await persistContext({ videoEnd: material })
}

async function updateVideoMaterials(materials: MaterialSource[]) {
  await persistContext({ videoMaterials: materials })
}

async function loadAssets() {
  projectAssets.value = await refsApi.list()
}

function onRefUpdated() {
  void loadAssets()
}

function onToggleAssetPanel() {
  showAssets.value = !showAssets.value
}

async function loadShot() {
  loading.value = true
  try {
    if (!store.currentProject || store.currentProject.id !== props.id) {
      await store.fetchProject(props.id)
    }
    const found = store.shots.find((s) => s.id === props.shotId)
    if (found) {
      localShot.value = found
    } else {
      localShot.value = await shotsApi.get(props.id, props.shotId)
    }
    await loadAssets()
  } catch {
    localShot.value = null
  } finally {
    loading.value = false
  }
}

watch(
  () => store.shots.find((s) => s.id === props.shotId),
  (updated) => { if (updated) localShot.value = updated }
)

watch(() => props.shotId, loadShot)

async function handleSubmitReview() {
  if (!shot.value) return
  submittingReview.value = true
  try {
    // 制作人员只提交当前选中的版本给导演审核，不在这里写“导演已通过”。
    await store.updateShot(props.shotId, {
      current_version: shot.value.current_version,
      review_status: 'review',
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : '提交审核失败'
  } finally {
    submittingReview.value = false
  }
}

async function handleSelectVersion(version: number) {
  if (!shot.value) return
  try {
    await store.updateShot(props.shotId, { current_version: version })
  } catch (e) {
    error.value = e instanceof Error ? e.message : '切换失败'
  }
}

onMounted(() => {
  void loadShot()
  window.addEventListener('ref-updated', onRefUpdated)
  window.addEventListener('toggle-asset-panel', onToggleAssetPanel)
})

onBeforeUnmount(() => {
  window.removeEventListener('ref-updated', onRefUpdated)
  window.removeEventListener('toggle-asset-panel', onToggleAssetPanel)
})
</script>
