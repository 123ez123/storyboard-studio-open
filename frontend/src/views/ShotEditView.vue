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

        <button
          class="btn-secondary text-sm flex items-center gap-1.5"
          :class="showShotNavigator ? 'border-brand-500/50 text-brand-400 bg-brand-50' : ''"
          @click="showShotNavigator = !showShotNavigator"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 6h16M4 12h16M4 18h10"/>
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M17 16l2 2 3-4"/>
          </svg>
          镜头列表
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

        <div v-if="shot" class="relative">
          <button
            class="btn-secondary text-sm"
            :class="lockError ? 'border-warning/40 text-warning bg-warning-bg/70' : ''"
            title="查看镜头权限和协作状态"
            @click="permissionDetailsOpen = !permissionDetailsOpen"
          >
            状态
          </button>
          <div
            v-if="permissionDetailsOpen"
            class="absolute right-0 top-full mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-xl border p-3 shadow-2xl z-50"
            :class="permissionBannerClass"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="rounded-full px-2 py-0.5 text-xs font-medium"
                :class="canEditShot ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'"
              >
                {{ canEditShot ? '可编辑' : '只读' }}
              </span>
              <span class="text-xs text-ink-muted">负责人：{{ shot.assignee_name || '未分配' }}</span>
              <span class="text-xs text-ink-muted">{{ shotTaskStatusLabel }}</span>
              <span class="text-xs text-ink-muted">{{ shotReviewStatusLabel }}</span>
              <span v-if="activeEditLock" class="text-xs text-brand-300">编辑中：{{ activeEditLock.user_name }}</span>
              <span v-if="lockError" class="text-xs text-warning">{{ lockError }}</span>
            </div>
            <p class="mt-2 text-xs text-ink-muted leading-5">
              {{ editPermissionMessage }}
            </p>
            <button
              v-if="canForceReleaseLock"
              class="btn-secondary mt-3 text-xs px-3 py-1.5 border-warning/40 text-warning hover:bg-warning-bg"
              :disabled="lockLoading"
              @click="forceReleaseLock"
            >
              {{ lockLoading ? '处理中...' : '强制释放并接管' }}
            </button>
          </div>
        </div>

        <button
          class="btn-primary text-sm flex items-center gap-1.5"
          :disabled="!canEditShot || !shot || shot.current_version === 0 || submittingReview"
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
      <div
        class="shrink-0 border-r border-line bg-bg-panel/50 backdrop-blur transition-all duration-200 overflow-hidden"
        :class="showAssets ? 'w-72' : 'w-0'"
      >
        <div v-show="showAssets" class="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto p-2 w-72 space-y-3">
          <div class="flex justify-end">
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
          <AssetLibrary
            :catalog-assets="catalogAssets"
            :readonly="!canEditShot"
            :can-manage-assets="auth.canManageAssets"
            @assign="handleAssignMaterial"
            @refresh="loadAssets"
          />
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
        <div class="shot-edit-resizable-layout" :style="editLayoutStyle">
          <div class="shot-edit-left-stack min-w-0">
            <div class="card p-3 min-h-0 overflow-hidden">
              <FabricCanvas :shot="previewShot || shot" :readonly="!canEditShot" fill-parent />
            </div>

            <button
              class="shot-edit-resize-row"
              title="拖拽调整分镜展示和版本历史高度，双击恢复默认"
              @pointerdown="startVerticalResize"
              @dblclick="resetEditLayout"
            />

            <div class="card p-4 min-h-0 overflow-hidden">
              <VersionHistory :shot="previewShot || shot" :readonly="!canEditShot" @selectVersion="handleSelectVersion"/>
            </div>
          </div>

          <button
            class="shot-edit-resize-col"
            title="拖拽调整生成面板宽度，双击恢复默认"
            @pointerdown="startHorizontalResize"
            @dblclick="resetEditLayout"
          />

          <div class="shot-edit-right-panel space-y-4 pr-0.5">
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
                <GenerateControls
                  :shot="shot"
                  :assets="projectAssets"
                  :catalog-assets="catalogAssets"
                  :active-slot="activeSlot"
                  :readonly="!canEditShot"
                  controls-only="materials"
                  @activate-slot="setActiveSlot"
                  @update-context="updateImageMaterials"
                />
                <PromptEditor
                  :shot="shot"
                  :assets="projectAssets"
                  :catalog-assets="catalogAssets"
                  :image-materials="shot.generation_context?.image.materials ?? []"
                  :readonly="!canEditShot"
                  @update-image-materials="updateImageMaterials"
                >
                  <template #after-prompt>
                    <GenerateControls
                      :shot="shot"
                      :assets="projectAssets"
                      :catalog-assets="catalogAssets"
                      :active-slot="activeSlot"
                      :readonly="!canEditShot"
                      controls-only="generation"
                      @activate-slot="setActiveSlot"
                      @update-context="updateImageMaterials"
                    />
                  </template>
                </PromptEditor>
                <BoundShotAssets
                  compact
                  :shot="shot"
                  :catalog-assets="catalogAssets"
                  :readonly="!canEditShot"
                  @assign="handleAssignMaterial"
                />
                <NineGridReferencePanel
                  :project-id="id"
                  :readonly="!canEditShot"
                  @assign="handleAssignMaterial"
                />
              </template>
              <VideoGenerateControls
                v-else
                :shot="shot"
                :assets="projectAssets"
                :catalog-assets="catalogAssets"
                :active-slot="activeSlot"
                :readonly="!canEditShot"
                  @activate-slot="setActiveSlot"
                  @update-prompt="updateVideoPrompt"
                  @update-start="updateVideoStart"
                  @update-end="updateVideoEnd"
                  @update-materials="updateVideoMaterials"
              />
            </div>

            <div class="card p-4">
              <div class="label mb-3">手动上传图片</div>
              <UploadZone :shot="shot" :readonly="!canEditShot"/>
            </div>

            <div class="card p-4 space-y-3">
              <div class="flex items-center justify-between gap-3">
                <div>
                  <div class="label">Blender 预演</div>
                  <p class="mt-1 text-xs text-ink-muted">打开本机 Blender 制作构图或预演，再把 output 成果导入版本历史。</p>
                </div>
              </div>
              <div
                v-if="blenderStatus"
                class="rounded-lg border p-3 text-xs leading-5"
                :class="blenderStatus.configured ? 'border-success/25 bg-success-bg text-success' : 'border-warning/30 bg-warning-bg text-warning'"
              >
                <div class="font-medium">
                  {{ blenderStatus.configured ? '已检测到 Blender' : '未检测到 Blender' }}
                </div>
                <div class="mt-1">
                  {{ blenderStatus.message }}
                </div>
                <div v-if="blenderStatus.executable" class="mt-1 truncate opacity-80">
                  路径：{{ blenderStatus.executable }}
                </div>
                <div v-else class="mt-1 opacity-80">
                  可先用“只创建工作目录”或“打开文件夹”准备素材；需要直接打开 Blender 时，请安装 Blender，或在后端环境变量配置 BLENDER_EXECUTABLE。
                </div>
              </div>
              <div v-if="blenderWorkspace" class="rounded-lg border border-line bg-bg-elevated/70 p-3 text-xs text-ink-muted space-y-1">
                <div class="truncate">工作目录：{{ blenderWorkspace.workspacePath }}</div>
                <div class="truncate">成果目录：{{ blenderWorkspace.outputPath }}</div>
              </div>
              <div v-if="blenderLatestOutput" class="rounded-lg border border-line bg-bg-elevated/70 overflow-hidden">
                <div v-if="blenderLatestOutput.mediaType === 'image'" class="aspect-video bg-black">
                  <img :src="blenderLatestOutput.url" :alt="blenderLatestOutput.name" class="w-full h-full object-contain">
                </div>
                <div v-else class="aspect-video bg-black">
                  <video
                    :src="blenderLatestOutput.url"
                    class="w-full h-full object-contain"
                    controls
                    muted
                    playsinline
                    preload="metadata"
                  />
                </div>
                <div class="p-3 text-xs text-ink-muted space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="truncate text-ink-secondary">
                      {{ blenderLatestOutput.mediaType === 'video' ? '视频预演' : '图片成果' }}：{{ blenderLatestOutput.name }}
                    </span>
                    <span>{{ formatFileSize(blenderLatestOutput.size) }}</span>
                  </div>
                  <div>{{ formatDateTime(blenderLatestOutput.mtime) }}</div>
                </div>
              </div>
              <div v-else class="rounded-lg border border-dashed border-line bg-bg-elevated/40 p-3 text-xs text-ink-muted">
                还没检测到 output 成果。可在 Blender 右侧 Storyboard 面板保存，或把图片/视频放进 output 文件夹。
              </div>
              <div v-if="blenderMessage" class="text-xs leading-5" :class="blenderMessageIsError ? 'text-danger' : 'text-success'">
                {{ blenderMessage }}
              </div>
              <div class="grid grid-cols-3 gap-2">
                <button
                  class="btn-secondary text-sm"
                  :disabled="!canEditShot || blenderBusy"
                  @click="handleOpenBlender"
                >
                  {{ blenderBusy ? '处理中...' : '打开 Blender' }}
                </button>
                <button
                  class="btn-primary text-sm"
                  :disabled="!canEditShot || blenderBusy || !blenderLatestOutput"
                  @click="handleImportBlenderOutput"
                >
                  导入成果
                </button>
                <button
                  class="btn-secondary text-sm"
                  :disabled="!canEditShot || blenderBusy"
                  @click="handleOpenBlenderOutputFolder"
                >
                  打开文件夹
                </button>
              </div>
              <div class="grid grid-cols-3 gap-2">
                <button
                  class="btn-secondary text-xs"
                  :disabled="!canEditShot || blenderBusy"
                  @click="handlePrepareBlenderWorkspace"
                >
                  只创建工作目录
                </button>
                <button
                  class="btn-secondary text-xs"
                  :disabled="!canEditShot || blenderBusy"
                  @click="handleRebuildBlenderWorkspace"
                >
                  重建工程
                </button>
                <button
                  class="btn-secondary text-xs"
                  :disabled="!canEditShot || blenderBusy"
                  @click="refreshBlenderOutputStatus"
                >
                  刷新成果
                </button>
              </div>
            </div>
          </div>
        </div>

        <div
          v-if="error"
          class="px-4 py-3 bg-danger-bg border border-danger/30 rounded-lg text-sm text-danger"
        >
          <div class="font-medium mb-1">操作没有完成</div>
          <div class="leading-5">{{ error }}</div>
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

    <button
      v-if="showShotNavigator"
      class="fixed inset-0 top-11 z-30 bg-black/20 cursor-default"
      title="点击空白关闭镜头列表"
      aria-label="点击空白关闭镜头列表"
      @click="showShotNavigator = false"
    />

    <aside
      class="fixed right-0 top-11 bottom-0 z-40 w-[min(24rem,calc(100vw-1rem))] border-l border-line bg-bg-panel/95 backdrop-blur-xl shadow-2xl transition-transform duration-200"
      :class="showShotNavigator ? 'translate-x-0' : 'translate-x-full pointer-events-none'"
    >
      <div class="h-full flex flex-col">
        <div class="px-4 py-3 border-b border-line flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-ink-primary">镜头列表</p>
            <p class="text-xs text-ink-muted mt-0.5">在精修页内快速跳转其他镜头</p>
          </div>
          <button
            class="w-8 h-8 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-bg-elevated transition-colors"
            title="关闭镜头列表"
            aria-label="关闭镜头列表"
            @click="showShotNavigator = false"
          >
            <svg class="w-4 h-4 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-3 space-y-2">
          <router-link
            v-for="item in navigatorShots"
            :key="item.id"
            :to="`/project/${id}/shot/${item.id}`"
            class="group grid grid-cols-[88px_minmax(0,1fr)] gap-3 rounded-lg border p-2 transition-all duration-150"
            :class="item.id === props.shotId
              ? 'border-brand-500/60 bg-brand-50 shadow-sm'
              : 'border-line bg-bg-elevated/70 hover:border-line-hover hover:bg-bg-overlay'"
            @click="showShotNavigator = false"
          >
            <div class="relative overflow-hidden rounded-md bg-surface-2 border border-line" style="aspect-ratio: 16/9;">
              <img
                v-if="getNavigatorThumb(item)"
                :src="getNavigatorThumb(item) || ''"
                :alt="getNavigatorCode(item)"
                class="w-full h-full object-cover"
                loading="lazy"
                decoding="async"
              />
              <div v-else class="w-full h-full flex items-center justify-center text-xs text-ink-muted font-mono">
                {{ item.shot_code || '--' }}
              </div>
              <span
                class="absolute left-1.5 top-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-black/30"
                :class="getNavigatorStatus(item).dotClass"
              />
            </div>

            <div class="min-w-0 py-0.5">
              <div class="flex items-center justify-between gap-2">
                <p class="text-xs font-mono text-ink-secondary truncate">{{ getNavigatorCode(item) }}</p>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 text-[11px] leading-4"
                  :class="getNavigatorStatus(item).badgeClass"
                >
                  {{ getNavigatorStatus(item).label }}
                </span>
              </div>
              <p class="mt-1 text-sm text-ink-primary line-clamp-2">
                {{ item.description || '未填写镜头描述' }}
              </p>
              <div class="mt-2 flex items-center justify-between text-xs text-ink-muted">
                <span>v{{ String(item.current_version || 0).padStart(3, '0') }}</span>
                <span v-if="item.id === props.shotId" class="text-brand-400">当前镜头</span>
              </div>
            </div>
          </router-link>
        </div>
      </div>
    </aside>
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
import BoundShotAssets from '@/components/shot-edit/BoundShotAssets.vue'
import NineGridReferencePanel from '@/components/shot-edit/NineGridReferencePanel.vue'
import TaskTray from '@/components/common/TaskTray.vue'
import LogPanel from '@/components/common/LogPanel.vue'
import { useProjectStore } from '@/stores/projectStore'
import { useAuthStore } from '@/stores/authStore'
import { useProjectSync } from '@/composables/useProjectSync'
import { shotsApi, type BlenderOutputStatus, type BlenderStatusResult, type BlenderWorkspaceResult } from '@/api/shots'
import { refsApi } from '@/api/references'
import { collabApi } from '@/api/collab'
import { assetCatalogApi } from '@/api/assetCatalog'
import type { AssetCatalogEntity, MaterialSource, RefAsset, Shot, ShotEditLock, TaskEventPayload } from '@/types'

type ActiveSlot = 'image-materials' | 'video-start' | 'video-end' | 'video-materials' | null

const props = defineProps<{ id: string; shotId: string }>()

const store = useProjectStore()
const auth = useAuthStore()
useProjectSync(props.id)
const loading = ref(false)
const submittingReview = ref(false)
const error = ref('')
const localShot = ref<Shot | null>(null)
const previewVersion = ref<number | null>(null)
const generationPanel = ref<'image' | 'video'>('image')
const activeSlot = ref<ActiveSlot>('image-materials')
const projectAssets = ref<RefAsset[]>([])
const catalogAssets = ref<AssetCatalogEntity[]>([])
const showAssets = ref(false)
const showShotNavigator = ref(false)
const permissionDetailsOpen = ref(false)
const activeEditLock = ref<ShotEditLock | null>(null)
const lockError = ref('')
const lockLoading = ref(false)
const blenderBusy = ref(false)
const blenderMessage = ref('')
const blenderMessageIsError = ref(false)
const blenderWorkspace = ref<BlenderWorkspaceResult | null>(null)
const blenderOutput = ref<BlenderOutputStatus | null>(null)
const blenderStatus = ref<BlenderStatusResult | null>(null)
let lockHeartbeatTimer: ReturnType<typeof setInterval> | null = null

const LOCK_TTL_MS = 45000
const LOCK_HEARTBEAT_MS = 20000
const EDIT_LAYOUT_STORAGE_KEY = 'storyboard:shot-edit-layout:v1'
const DEFAULT_RIGHT_PANEL_WIDTH = 360
const DEFAULT_PREVIEW_PANEL_HEIGHT = 320
const MIN_RIGHT_PANEL_WIDTH = 300
const MAX_RIGHT_PANEL_WIDTH = 720
const MIN_PREVIEW_PANEL_HEIGHT = 180
const MIN_VERSION_PANEL_HEIGHT = 80
const RESIZE_ROW_HEIGHT = 16

const rightPanelWidth = ref(DEFAULT_RIGHT_PANEL_WIDTH)
const previewPanelHeight = ref(DEFAULT_PREVIEW_PANEL_HEIGHT)
let activeResizeCleanup: (() => void) | null = null

const editLayoutStyle = computed(() => ({
  '--right-panel-width': `${rightPanelWidth.value}px`,
  '--preview-panel-height': `${previewPanelHeight.value}px`,
}))

const blenderLatestOutput = computed(() => blenderOutput.value?.latest ?? null)

const shot = computed(
  () => localShot.value ?? store.shots.find((s) => s.id === props.shotId) ?? null
)

const previewShot = computed<Shot | null>(() => {
  if (!shot.value || previewVersion.value === null) return shot.value
  if (!shot.value.versions.some((version) => version.version === previewVersion.value)) return shot.value
  return { ...shot.value, current_version: previewVersion.value }
})

const isApproved = computed(() => {
  if (!shot.value) return false
  return shot.value.approved_version > 0 && shot.value.approved_version === shot.value.current_version
})

const baseCanEditShot = computed(() => {
  if (!shot.value) return false
  if (auth.canManageShots) return true
  if (auth.canReviewShots) return false
  if (isApproved.value) return false
  return !!auth.user?.id && shot.value.assignee_id === auth.user.id
})

const ownsEditLock = computed(() => !!activeEditLock.value && activeEditLock.value.user_id === auth.user?.id)

const canEditShot = computed(() => {
  if (!baseCanEditShot.value) return false
  if (activeEditLock.value && !ownsEditLock.value) return false
  if (auth.canManageShots) return true
  return ownsEditLock.value && !lockLoading.value
})

const canForceReleaseLock = computed(() => (
  auth.canManageShots && !!activeEditLock.value && !ownsEditLock.value
))

const permissionBannerClass = computed(() => {
  if (canForceReleaseLock.value) return 'border-warning/35 bg-warning-bg/70'
  return canEditShot.value ? 'border-success/25 bg-success-bg/60' : 'border-warning/25 bg-warning-bg/60'
})

const shotTaskStatusLabel = computed(() => {
  if (shot.value?.task_status === 'doing') return '制作中'
  if (shot.value?.task_status === 'submitted') return '已提交'
  if (shot.value?.task_status === 'done') return '已完成'
  return '待制作'
})

const shotReviewStatusLabel = computed(() => {
  if (isApproved.value || shot.value?.review_status === 'approved') return '导演已通过'
  if (shot.value?.review_status === 'review') return '待导演审核'
  if (shot.value?.review_status === 'changes_requested') return '待修改'
  return '待精修'
})

const editPermissionMessage = computed(() => {
  if (!shot.value) return ''
  if (activeEditLock.value && !ownsEditLock.value) {
    return auth.canManageShots
      ? `这个镜头正在由 ${activeEditLock.value.user_name} 编辑。管理员如需紧急维护，请先强制释放并接管，避免直接覆盖对方正在编辑的内容。`
      : `这个镜头正在由 ${activeEditLock.value.user_name} 编辑，你当前只能查看，不能覆盖保存。`
  }
  if (lockLoading.value) return '正在确认这个镜头是否可编辑...'
  if (auth.canManageShots) return ownsEditLock.value ? '管理员已占用这个镜头，可以维护或修正内容。' : '管理员可以处理所有镜头，用于测试、修正分配或紧急调整。'
  if (auth.canReviewShots) return '导演在故事板卡片审核镜头，这里只查看制作内容。'
  if (isApproved.value) return '这个镜头已经通过导演审核，制作人员不能继续修改。'
  if (!shot.value.assignee_id) return '这个镜头还没有分配负责人，请管理员先分配任务。'
  if (shot.value.assignee_id !== auth.user?.id) return `这个镜头由 ${shot.value.assignee_name || '其他制作人员'} 负责，你当前只能查看。`
  if (ownsEditLock.value) return '你已占用这个镜头，可以修改提示词、生成图片/视频并提交导演审核。'
  return '你是这个镜头的负责人，正在尝试占用编辑权限。'
})

function setActionError(err: unknown, fallback: string) {
  error.value = err instanceof Error ? err.message : fallback
}

function getActionMessage(err: unknown, fallback: string) {
  const maybeApiError = err as { response?: { data?: { message?: unknown } } }
  const apiMessage = maybeApiError.response?.data?.message
  if (typeof apiMessage === 'string' && apiMessage.trim()) return apiMessage
  return err instanceof Error ? err.message : fallback
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function maxPreviewPanelHeight() {
  // 中文说明：上下拖拽要按当前窗口动态限制，否则旧的本地布局值可能把上方面板卡在最大值，看起来像拖不动。
  const stackHeight = window.innerHeight - 128
  return Math.max(
    MIN_PREVIEW_PANEL_HEIGHT,
    stackHeight - RESIZE_ROW_HEIGHT - MIN_VERSION_PANEL_HEIGHT,
  )
}

function persistEditLayout() {
  window.localStorage.setItem(EDIT_LAYOUT_STORAGE_KEY, JSON.stringify({
    rightPanelWidth: rightPanelWidth.value,
    previewPanelHeight: previewPanelHeight.value,
  }))
}

function restoreEditLayout() {
  try {
    const raw = window.localStorage.getItem(EDIT_LAYOUT_STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as { rightPanelWidth?: number; previewPanelHeight?: number }
    if (typeof parsed.rightPanelWidth === 'number') {
      rightPanelWidth.value = clampNumber(parsed.rightPanelWidth, MIN_RIGHT_PANEL_WIDTH, MAX_RIGHT_PANEL_WIDTH)
    }
    if (typeof parsed.previewPanelHeight === 'number') {
      const maxPreviewHeight = maxPreviewPanelHeight()
      previewPanelHeight.value = parsed.previewPanelHeight > maxPreviewHeight
        ? clampNumber(DEFAULT_PREVIEW_PANEL_HEIGHT, MIN_PREVIEW_PANEL_HEIGHT, maxPreviewHeight)
        : clampNumber(parsed.previewPanelHeight, MIN_PREVIEW_PANEL_HEIGHT, maxPreviewHeight)
    }
  } catch {
  }
}

function resetEditLayout() {
  rightPanelWidth.value = DEFAULT_RIGHT_PANEL_WIDTH
  previewPanelHeight.value = DEFAULT_PREVIEW_PANEL_HEIGHT
  persistEditLayout()
}

function stopActiveResize() {
  activeResizeCleanup?.()
  activeResizeCleanup = null
  document.body.classList.remove('shot-edit-resizing')
}

function startResize(event: PointerEvent, onMove: (moveEvent: PointerEvent) => void) {
  if (event.button !== 0) return
  event.preventDefault()
  stopActiveResize()
  document.body.classList.add('shot-edit-resizing')
  const handleMove = (moveEvent: PointerEvent) => onMove(moveEvent)
  const handleEnd = () => {
    persistEditLayout()
    stopActiveResize()
  }
  window.addEventListener('pointermove', handleMove)
  window.addEventListener('pointerup', handleEnd, { once: true })
  window.addEventListener('pointercancel', handleEnd, { once: true })
  activeResizeCleanup = () => {
    window.removeEventListener('pointermove', handleMove)
    window.removeEventListener('pointerup', handleEnd)
    window.removeEventListener('pointercancel', handleEnd)
  }
}

function startHorizontalResize(event: PointerEvent) {
  const startX = event.clientX
  const startWidth = rightPanelWidth.value
  // 中间竖线左拖会让右侧生成面板变宽，右拖会让左侧分镜展示区变宽。
  startResize(event, (moveEvent) => {
    rightPanelWidth.value = clampNumber(
      startWidth - (moveEvent.clientX - startX),
      MIN_RIGHT_PANEL_WIDTH,
      MAX_RIGHT_PANEL_WIDTH,
    )
  })
}

function startVerticalResize(event: PointerEvent) {
  const startY = event.clientY
  const startHeight = previewPanelHeight.value
  // 左侧横线控制上方分镜展示高度，下方版本历史自动吃剩余空间。
  startResize(event, (moveEvent) => {
    previewPanelHeight.value = clampNumber(
      startHeight + (moveEvent.clientY - startY),
      MIN_PREVIEW_PANEL_HEIGHT,
      maxPreviewPanelHeight(),
    )
  })
}

function onTaskFailed(event: Event) {
  const task = (event as CustomEvent<TaskEventPayload>).detail
  if (task.shot_id && task.shot_id !== props.shotId) return
  error.value = `生成失败：${task.error || '请检查模型配置、API Key、余额或网络状态。'}`
  showAssets.value = true
}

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

const navigatorShots = computed(() => store.orderedShots)

const headerTitle = computed(() => {
  if (!shot.value) return '编辑分镜'
  const num = shot.value.shot_code || (shotIndex.value >= 0 ? String(shotIndex.value + 1).padStart(3, '0') : '?')
  return `镜头 ${num}${shot.value.description ? '：' + shot.value.description : ''}`
})

watch(generationPanel, (value) => {
  activeSlot.value = value === 'image' ? 'image-materials' : 'video-materials'
}, { immediate: true })

function buildGenerationContext(nextShot: Shot, patch: {
	  imageMaterials?: MaterialSource[]
	  videoPrompt?: string
	  videoStart?: MaterialSource | undefined
	  videoEnd?: MaterialSource | undefined
	  videoMaterials?: MaterialSource[]
}) {
  const hasPatch = (key: keyof typeof patch) => Object.prototype.hasOwnProperty.call(patch, key)
  return {
    image: {
      materials: patch.imageMaterials ?? nextShot.generation_context?.image.materials ?? [],
    },
	    video: {
	      prompt: patch.videoPrompt ?? nextShot.generation_context?.video.prompt ?? '',
	      // 中文说明：这里必须区分“没有传这个字段”和“明确传 undefined 删除素材”。
	      // 否则用户点移除首帧/尾帧时，undefined 会被 ?? 合并回旧素材，导致删不掉。
	      start: hasPatch('videoStart') ? patch.videoStart : nextShot.generation_context?.video.start,
	      end: hasPatch('videoEnd') ? patch.videoEnd : nextShot.generation_context?.video.end,
	      materials: patch.videoMaterials ?? nextShot.generation_context?.video.materials ?? [],
    },
  }
}

async function persistContext(patch: {
	  imageMaterials?: MaterialSource[]
	  videoPrompt?: string
	  videoStart?: MaterialSource | undefined
	  videoEnd?: MaterialSource | undefined
	  videoMaterials?: MaterialSource[]
}) {
  if (!shot.value || !canEditShot.value) return
  const nextContext = buildGenerationContext(shot.value, patch)
  // 中文说明：先乐观更新本地镜头，让用户刚 @ 的图片马上进入生成参数。
  // 否则用户立刻点“生成”时，可能还拿到旧的素材列表。
  localShot.value = {
    ...shot.value,
    generation_context: nextContext,
  }
  try {
    await store.updateShot(shot.value.id, {
      generation_context: nextContext,
    })
  } catch (e) {
    setActionError(e, '保存素材失败')
  }
}

function setActiveSlot(slot: ActiveSlot) {
  if (!canEditShot.value) return
  activeSlot.value = slot
}

function materialKey(material: MaterialSource) {
  if (material.kind === 'asset') return `asset:${material.asset_id}`
  if (material.kind === 'asset-catalog-file') return `catalog:${material.file_id}`
  if (material.kind === 'nine-grid-version') return `nine-grid:${material.group_id}:${material.version}`
  return `version:${material.version}`
}

function getVideoGlobalMaterials() {
  const video = shot.value?.generation_context?.video
  if (!video) return []
  if (video.materials?.length) return video.materials
  return [video.start, video.end].filter((item): item is MaterialSource => !!item)
}

function handleAssignMaterial(material: MaterialSource) {
  if (!shot.value || !activeSlot.value || !canEditShot.value) return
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
  const current = getVideoGlobalMaterials()
  if (current.some((item) => materialKey(item) === materialKey(material))) return
  void updateVideoMaterials([...current, material].slice(0, 7))
}

async function updateImageMaterials(materials: MaterialSource[]) {
  await persistContext({ imageMaterials: materials })
}

async function updateVideoStart(material: MaterialSource | undefined) {
  await persistContext({ videoStart: material })
}

async function updateVideoPrompt(prompt: string) {
  await persistContext({ videoPrompt: prompt })
}

async function updateVideoEnd(material: MaterialSource | undefined) {
  await persistContext({ videoEnd: material })
}

async function updateVideoMaterials(materials: MaterialSource[]) {
  await persistContext({ videoMaterials: materials })
}

async function loadAssets() {
  const [refs, catalog] = await Promise.all([
    refsApi.list(),
    assetCatalogApi.listEntities(),
  ])
  projectAssets.value = refs
  catalogAssets.value = catalog
}

function onRefUpdated() {
  void loadAssets()
}

function onToggleAssetPanel() {
  showAssets.value = !showAssets.value
}

function stopLockHeartbeat() {
  if (lockHeartbeatTimer) {
    clearInterval(lockHeartbeatTimer)
    lockHeartbeatTimer = null
  }
}

function startLockHeartbeat() {
  stopLockHeartbeat()
  lockHeartbeatTimer = setInterval(async () => {
    if (!ownsEditLock.value) {
      stopLockHeartbeat()
      return
    }
    try {
      activeEditLock.value = await collabApi.refreshLock(props.id, props.shotId, LOCK_TTL_MS)
      lockError.value = ''
    } catch (err) {
      stopLockHeartbeat()
      activeEditLock.value = await collabApi.getLock(props.id, props.shotId).catch(() => null)
      lockError.value = err instanceof Error ? err.message : '编辑占用已失效'
    }
  }, LOCK_HEARTBEAT_MS)
}

async function refreshLockOnly() {
  activeEditLock.value = await collabApi.getLock(props.id, props.shotId).catch(() => null)
}

async function acquireEditLockIfNeeded() {
  stopLockHeartbeat()
  lockError.value = ''
  activeEditLock.value = null
  if (!baseCanEditShot.value) {
    await refreshLockOnly()
    return
  }

  lockLoading.value = true
  try {
    activeEditLock.value = await collabApi.acquireLock(props.id, props.shotId, LOCK_TTL_MS)
    lockError.value = ''
    startLockHeartbeat()
    // 第一次真正进入制作时，把任务从“待制作/待修改”推进到“制作中”。
    if (
      shot.value &&
      (shot.value.task_status === 'todo' || shot.value.review_status === 'changes_requested')
    ) {
      await store.updateShot(props.shotId, { task_status: 'doing' })
    }
  } catch (err) {
    activeEditLock.value = await collabApi.getLock(props.id, props.shotId).catch(() => null)
    lockError.value = err instanceof Error ? err.message : '这个镜头已被其他人占用'
  } finally {
    lockLoading.value = false
  }
}

async function releaseEditLock(shotId = props.shotId) {
  if (!activeEditLock.value || activeEditLock.value.shot_id !== shotId || !ownsEditLock.value) return
  const releasing = activeEditLock.value
  stopLockHeartbeat()
  activeEditLock.value = null
  await collabApi.releaseLock(releasing.project_id, releasing.shot_id).catch(() => {})
}

async function forceReleaseLock() {
  if (!canForceReleaseLock.value || !activeEditLock.value) return
  const lockOwner = activeEditLock.value.user_name
  const ok = window.confirm(`这个镜头正在由 ${lockOwner} 编辑。强制释放后，对方当前占用会失效，你会接管编辑。确认继续吗？`)
  if (!ok) return
  lockLoading.value = true
  try {
    await collabApi.releaseLock(props.id, props.shotId, true)
    activeEditLock.value = null
    await acquireEditLockIfNeeded()
  } catch (err) {
    lockError.value = err instanceof Error ? err.message : '强制释放失败'
  } finally {
    lockLoading.value = false
  }
}

function releaseLockOnUnload() {
  if (!activeEditLock.value || !ownsEditLock.value) return
  const token = auth.token
  const url = `/api/collab/projects/${activeEditLock.value.project_id}/shots/${activeEditLock.value.shot_id}/lock`
  try {
    fetch(url, {
      method: 'DELETE',
      keepalive: true,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
  } catch {
  }
}

function getNavigatorCode(target: Shot) {
  const projectCode = store.currentProject?.settings.project_code
  return projectCode && target.shot_code ? `${projectCode}__${target.shot_code}` : target.shot_code || target.id
}

function getNavigatorThumb(target: Shot) {
  const current = store.getCurrentVersion(target)
  if (!current) return null
  if ((current.media_type ?? 'image') === 'video') {
    return store.getVersionPosterUrl(target, current.version)
  }
  return store.getCurrentImageUrl(target)
}

function getNavigatorStatus(target: Shot) {
  const approved = target.approved_version > 0 && target.approved_version === target.current_version
  if (approved || target.review_status === 'approved') {
    return {
      label: '已通过',
      dotClass: 'bg-success',
      badgeClass: 'bg-success/10 text-success border border-success/20',
    }
  }
  if (target.review_status === 'review') {
    return {
      label: '待审核',
      dotClass: 'bg-warning',
      badgeClass: 'bg-warning/10 text-warning border border-warning/20',
    }
  }
  if (target.review_status === 'changes_requested') {
    return {
      label: '待修改',
      dotClass: 'bg-warning',
      badgeClass: 'bg-warning/10 text-warning border border-warning/20',
    }
  }
  if (target.current_version > 0) {
    return {
      label: '精修中',
      dotClass: 'bg-brand-400',
      badgeClass: 'bg-brand-50 text-brand-400 border border-brand-500/20',
    }
  }
  return {
    label: '未生成',
    dotClass: 'bg-ink-muted',
    badgeClass: 'bg-bg-elevated text-ink-muted border border-line',
  }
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
    await acquireEditLockIfNeeded()
    await refreshBlenderOutputStatus()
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

watch(() => props.shotId, async (_next, previous) => {
  previewVersion.value = null
  await releaseEditLock(previous)
  showShotNavigator.value = false
  blenderWorkspace.value = null
  blenderOutput.value = null
  blenderMessage.value = ''
  await loadShot()
})

watch(
  () => shot.value?.versions.length,
  (next, previous) => {
    if (previous !== undefined && next !== previous) {
      // 中文说明：产生新版本时展示系统最新成果，避免还停留在临时查看的旧版本。
      previewVersion.value = null
    }
  }
)

async function handleSubmitReview() {
  if (!shot.value || !canEditShot.value) return
  submittingReview.value = true
  try {
    // 制作人员只提交当前选中的版本给导演审核，不在这里写“导演已通过”。
    await store.updateShot(props.shotId, {
      current_version: shot.value.current_version,
      review_status: 'review',
      task_status: 'submitted',
    })
  } catch (e) {
    setActionError(e, '提交审核失败')
  } finally {
    submittingReview.value = false
  }
}

async function handleSelectVersion(version: number) {
  if (!shot.value) return
  // 中文说明：预览先立即生效；只读查看不会写入项目数据，也不会改变审核中的版本。
  previewVersion.value = version
  if (!canEditShot.value) return
  try {
    await store.updateShot(props.shotId, { current_version: version })
  } catch (e) {
    setActionError(e, '切换失败')
  }
}

function setBlenderMessage(message: string, isError = false) {
  blenderMessage.value = message
  blenderMessageIsError.value = isError
}

async function refreshBlenderStatus() {
  try {
    blenderStatus.value = await shotsApi.getBlenderStatus()
  } catch (err) {
    blenderStatus.value = {
      configured: false,
      message: getActionMessage(err, '检测 Blender 状态失败'),
    }
  }
}

async function handlePrepareBlenderWorkspace() {
  if (!shot.value || !canEditShot.value || blenderBusy.value) return
  blenderBusy.value = true
  try {
    blenderWorkspace.value = await shotsApi.prepareBlender(props.id, props.shotId)
    setBlenderMessage(blenderWorkspace.value.message)
    await refreshBlenderOutputStatus()
  } catch (err) {
    setBlenderMessage(getActionMessage(err, '创建 Blender 工作目录失败'), true)
  } finally {
    blenderBusy.value = false
  }
}

async function handleRebuildBlenderWorkspace() {
  if (!shot.value || !canEditShot.value || blenderBusy.value) return
  const confirmed = window.confirm('重建会备份当前 shot_preview.blend，然后下次打开 Blender 时创建新工程。确定继续吗？')
  if (!confirmed) return
  blenderBusy.value = true
  try {
    blenderWorkspace.value = await shotsApi.rebuildBlender(props.id, props.shotId)
    setBlenderMessage(blenderWorkspace.value.message)
    await refreshBlenderOutputStatus()
  } catch (err) {
    setBlenderMessage(getActionMessage(err, '重建 Blender 工程失败'), true)
  } finally {
    blenderBusy.value = false
  }
}

async function handleOpenBlender() {
  if (!shot.value || !canEditShot.value || blenderBusy.value) return
  blenderBusy.value = true
  try {
    blenderWorkspace.value = await shotsApi.openBlender(props.id, props.shotId)
    if (blenderWorkspace.value.executable) {
      blenderStatus.value = {
        configured: true,
        executable: blenderWorkspace.value.executable,
        message: '已找到 Blender，可以从平台打开。',
      }
    }
    setBlenderMessage(blenderWorkspace.value.message)
    await refreshBlenderOutputStatus()
  } catch (err) {
    const data = (err as { response?: { data?: BlenderWorkspaceResult } }).response?.data
    if (data?.workspacePath) blenderWorkspace.value = data
    if ((err as { response?: { data?: { error?: string; message?: string } } }).response?.data?.error === 'BLENDER_NOT_CONFIGURED') {
      blenderStatus.value = {
        configured: false,
        message: data?.message || '没有找到 Blender。请安装 Blender，或配置 BLENDER_EXECUTABLE。',
      }
    }
    setBlenderMessage(getActionMessage(err, '打开 Blender 失败'), true)
    await refreshBlenderOutputStatus()
  } finally {
    blenderBusy.value = false
  }
}

async function refreshBlenderOutputStatus() {
  if (!canEditShot.value) return
  try {
    blenderOutput.value = await shotsApi.getBlenderOutput(props.id, props.shotId)
    if (!blenderWorkspace.value) {
      blenderWorkspace.value = {
        workspacePath: blenderOutput.value.workspacePath,
        sourcePath: '',
        outputPath: blenderOutput.value.outputPath,
        contextPath: '',
        scriptPath: '',
        blendPath: '',
        message: blenderOutput.value.message,
      }
    }
  } catch {
  }
}

async function handleOpenBlenderOutputFolder() {
  if (!shot.value || !canEditShot.value || blenderBusy.value) return
  blenderBusy.value = true
  try {
    const result = await shotsApi.openBlenderOutputFolder(props.id, props.shotId)
    blenderWorkspace.value = {
      workspacePath: result.workspacePath,
      sourcePath: '',
      outputPath: result.outputPath,
      contextPath: '',
      scriptPath: '',
      blendPath: '',
      message: result.message,
    }
    setBlenderMessage(result.message)
    await refreshBlenderOutputStatus()
  } catch (err) {
    setBlenderMessage(getActionMessage(err, '打开 output 文件夹失败'), true)
  } finally {
    blenderBusy.value = false
  }
}

async function handleImportBlenderOutput() {
  if (!shot.value || !canEditShot.value || blenderBusy.value) return
  blenderBusy.value = true
  try {
    const result = await shotsApi.importBlenderOutput(props.id, props.shotId)
    blenderWorkspace.value = {
      workspacePath: result.workspacePath,
      sourcePath: '',
      outputPath: result.outputPath,
      contextPath: '',
      scriptPath: '',
      blendPath: '',
      message: result.message,
    }
    setBlenderMessage(result.message)
    await store.refreshShot(props.id, props.shotId)
    await refreshBlenderOutputStatus()
  } catch (err) {
    const data = (err as { response?: { data?: { outputPath?: string; workspacePath?: string } } }).response?.data
    if (data?.workspacePath && data?.outputPath) {
      blenderWorkspace.value = {
        workspacePath: data.workspacePath,
        sourcePath: '',
        outputPath: data.outputPath,
        contextPath: '',
        scriptPath: '',
        blendPath: '',
        message: getActionMessage(err, '导入 Blender 成果失败'),
      }
    }
    setBlenderMessage(getActionMessage(err, '导入 Blender 成果失败'), true)
    await refreshBlenderOutputStatus()
  } finally {
    blenderBusy.value = false
  }
}

onMounted(() => {
  restoreEditLayout()
  void refreshBlenderStatus()
  void loadShot()
  window.addEventListener('ref-updated', onRefUpdated)
  window.addEventListener('toggle-asset-panel', onToggleAssetPanel)
  window.addEventListener('storyboard-task-failed', onTaskFailed)
  window.addEventListener('beforeunload', releaseLockOnUnload)
})

onBeforeUnmount(() => {
  stopActiveResize()
  void releaseEditLock()
  stopLockHeartbeat()
  window.removeEventListener('ref-updated', onRefUpdated)
  window.removeEventListener('toggle-asset-panel', onToggleAssetPanel)
  window.removeEventListener('storyboard-task-failed', onTaskFailed)
  window.removeEventListener('beforeunload', releaseLockOnUnload)
})
</script>

<style scoped>
.shot-edit-resizable-layout {
  display: grid;
  grid-template-columns: minmax(18rem, 1fr) 0.75rem minmax(18rem, min(var(--right-panel-width), 45vw));
  align-items: start;
  min-height: calc(100vh - 8rem);
}

.shot-edit-left-stack {
  display: grid;
  grid-template-rows: minmax(11.25rem, var(--preview-panel-height)) 1rem minmax(5rem, 1fr);
  height: calc(100vh - 8rem);
  min-height: 24rem;
  max-height: calc(100vh - 8rem);
}

.shot-edit-right-panel {
  width: min(var(--right-panel-width), 45vw);
  min-width: 18rem;
  max-height: calc(100vh - 8rem);
  overflow-y: auto;
}

.shot-edit-resize-col,
.shot-edit-resize-row {
  position: relative;
  border: 0;
  background: transparent;
  padding: 0;
}

.shot-edit-resize-col {
  width: 0.75rem;
  align-self: stretch;
  cursor: col-resize;
}

.shot-edit-resize-row {
  z-index: 5;
  height: 1rem;
  width: 100%;
  cursor: row-resize;
}

.shot-edit-resize-col::before,
.shot-edit-resize-row::before {
  content: '';
  position: absolute;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  transition: background 0.15s ease, box-shadow 0.15s ease;
}

.shot-edit-resize-col::before {
  left: 50%;
  top: 0.75rem;
  bottom: 0.75rem;
  width: 2px;
  transform: translateX(-50%);
}

.shot-edit-resize-row::before {
  left: 0;
  right: 0;
  top: 50%;
  height: 3px;
  transform: translateY(-50%);
}

.shot-edit-resize-col:hover::before,
.shot-edit-resize-row:hover::before {
  background: rgba(180, 79, 255, 0.75);
  box-shadow: 0 0 14px rgba(180, 79, 255, 0.35);
}

:global(.shot-edit-resizing) {
  cursor: grabbing;
  user-select: none;
}

@media (max-width: 767px) {
  .shot-edit-resizable-layout,
  .shot-edit-left-stack {
    display: block;
    min-height: auto;
    max-height: none;
  }

  .shot-edit-left-stack > * + *,
  .shot-edit-right-panel {
    margin-top: 1rem;
  }

  .shot-edit-right-panel {
    width: auto;
    max-height: none;
    overflow: visible;
  }

  .shot-edit-resize-col,
  .shot-edit-resize-row {
    display: none;
  }
}
</style>
