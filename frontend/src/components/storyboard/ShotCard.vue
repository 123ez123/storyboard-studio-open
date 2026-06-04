<template>
  <div
    class="card-hover group relative overflow-hidden cursor-default"
    :class="reviewFrameClass"
    @pointerenter="playVideo"
    @mouseover="playVideo"
    @mouseleave="pauseVideo"
  >
    <!-- 图片区 -->
    <div
      class="relative overflow-hidden bg-bg-base"
      style="aspect-ratio:16/9;"
      @pointerenter="playVideo"
      @mouseenter="playVideo"
      @mouseover="playVideo"
      @mouseleave="pauseVideo"
    >
      <!-- 生成中遮罩 -->
      <div v-if="isGenerating"
           class="glass-generating-overlay absolute inset-0 z-10 flex flex-col items-center justify-center gap-2">
        <div class="glass-generating-panel" aria-hidden="true">
          <span />
        </div>
        <span class="text-xs text-ink-muted">{{ taskLabel || '生成中...' }}</span>
      </div>

      <video v-if="currentVersion && isVideo(currentVersion)"
             ref="videoEl"
             :src="mediaUrl || undefined"
             :poster="posterUrl || undefined"
             class="w-full h-full object-cover"
             muted
             loop
             playsinline
             preload="metadata"
             @pointerenter="playVideo"
             @mouseenter="playVideo"/>
      <img v-else-if="imageUrl && !imgError"
           :src="imageUrl" :alt="`镜头 ${index+1}`"
           class="w-full h-full object-cover"
           loading="lazy"
           decoding="async"
           @error="imgError = true"/>

      <!-- 空占位 -->
      <div v-else class="w-full h-full dot-grid flex flex-col items-center justify-center gap-1.5">
        <svg class="w-6 h-6 text-ink-disabled" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.5"/>
          <circle cx="8.5" cy="8.5" r="1.5" stroke-width="1.5"/>
          <path stroke-linecap="round" stroke-width="1.5" d="M21 15l-5-5L5 21"/>
        </svg>
        <span class="text-xs text-ink-disabled">待生成</span>
      </div>

      <!-- 卡片级制作状态：导演和组员不用进详情页，也能先判断这个镜头处在哪一步 -->
      <div
        v-if="promptsVisible"
        class="pointer-events-none absolute inset-0 z-20 rounded-[inherit] border-2 transition-colors"
        :class="reviewOverlayClass"
      />

      <div
        v-if="promptsVisible"
        class="absolute left-2 top-2 z-30 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1.5"
      >
        <!-- 镜头号常驻显示，导演不用 hover 也能确认当前看到的是第几个镜头。 -->
        <span class="font-mono text-xs font-semibold text-white/55 drop-shadow">
          {{ shotLabel }}
        </span>
        <span
          v-if="promptsVisible"
          class="rounded-full px-2 py-0.5 text-[10px] font-medium shadow-sm"
          :class="reviewBadgeClass"
        >
          {{ reviewLabel }}
        </span>
      </div>

      <div
        v-if="editLock"
        class="absolute right-2 top-2 z-30 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium shadow-sm"
        :class="ownsLock ? 'bg-brand-500 text-white' : 'bg-warning text-bg-base'"
        :title="lockBadgeTitle"
      >
        <span class="w-1.5 h-1.5 rounded-full bg-current opacity-80"></span>
        {{ lockBadgeText }}
      </div>

      <!-- hover 操作层 -->
      <div class="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent
                  opacity-0 group-hover:opacity-100 transition-opacity duration-200
                  flex flex-col justify-between p-2.5">
        <!-- 顶部：操作按钮；镜头号已经常驻显示在图片左上角，避免 hover 时重复。 -->
        <div class="flex items-center justify-between">
          <span></span>
          <div class="flex items-center gap-1.5">
            <button
              v-if="canForceRelease && editLock && !ownsLock"
              class="w-5 h-5 rounded-full bg-warning/90 flex items-center justify-center
                     text-bg-base hover:bg-warning transition-colors"
              title="强制释放占用"
              @click.stop="$emit('forceRelease')"
            >
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4"/>
              </svg>
            </button>
            <button
              v-if="canReassign"
              class="w-5 h-5 rounded-full bg-black/40 flex items-center justify-center
                     text-white/70 hover:text-brand-300 hover:bg-black/60 transition-colors"
              title="重新分配"
              @click.stop="$emit('reassign')"
            >
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h8M8 12h5m-8 8h10a2 2 0 002-2v-1M5 20a2 2 0 01-2-2V6a2 2 0 012-2h8l5 5v3"/>
              </svg>
            </button>
            <button
              v-if="canPreviewMedia"
              class="w-5 h-5 rounded-full bg-black/40 flex items-center justify-center
                     text-white/70 hover:text-white hover:bg-black/60 transition-colors"
              :title="isCurrentVideo ? '放大播放' : '放大查看'"
              @click.stop="$emit('preview')"
            >
              <svg v-if="isCurrentVideo" class="w-3 h-3 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z"/>
              </svg>
              <svg v-else class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 3h6m0 0v6m0-6l-7 7M9 21H3m0 0v-6m0 6l7-7"/>
              </svg>
            </button>
            <span
              v-if="task"
              class="rounded-full px-2 py-0.5 text-[10px]"
              :class="task.status === 'failed' ? 'bg-danger/80 text-white' : 'bg-brand-500/80 text-white'"
            >
              {{ taskLabel }}
            </span>
            <button
              v-if="canDelete"
              class="w-5 h-5 rounded-full bg-black/40 flex items-center justify-center
                     text-white/60 hover:text-danger hover:bg-black/60 transition-colors"
              @click.stop="$emit('delete')"
            >
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>
        </div>

        <!-- 底部：编辑按钮 -->
        <div class="flex items-center justify-between gap-2">
          <router-link
            :to="`/project/${shot.project_id}/shot/${shot.id}`"
            class="px-3 py-1 bg-white/90 hover:bg-white text-bg-base text-xs font-medium
                   rounded-pill transition-colors shadow-sm"
          >
            {{ canEdit ? '进入编辑' : '查看' }}
          </router-link>
          <span v-if="isApproved"
                class="text-xs text-success bg-success-bg px-2 py-0.5 rounded-pill whitespace-nowrap">
            ✓ 已确认
          </span>
          <button
            v-if="promptsVisible && canReview && isApproved"
            class="px-2 py-1 rounded-pill bg-warning text-bg-base text-xs font-medium hover:brightness-110 transition"
            @click.stop="$emit('requestChanges')"
          >
            撤回确认
          </button>
          <button
            v-else-if="promptsVisible && canReview && canDirectorApprove"
            class="px-2 py-1 rounded-pill bg-success text-bg-base text-xs font-medium hover:brightness-110 transition"
            @click.stop="$emit('approve')"
          >
            导演通过
          </button>
        </div>
      </div>

    </div>

    <!-- 提示词区 -->
    <Transition name="fold">
      <div v-if="promptsVisible" class="px-3 pt-2 pb-3 border-t border-line">
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="rounded-full px-2 py-0.5 text-[10px] bg-bg-elevated text-ink-secondary border border-line truncate">
            负责人：{{ shot.assignee_name || '未分配' }}
          </span>
          <span class="rounded-full px-2 py-0.5 text-[10px] bg-bg-elevated text-ink-muted border border-line">
            {{ taskStatusLabel }}
          </span>
        </div>
        <div
          v-if="editLock"
          class="mb-2 rounded-lg border px-2 py-1 text-[10px]"
          :class="ownsLock ? 'border-brand-500/25 bg-brand-50 text-brand-300' : 'border-warning/30 bg-warning-bg text-warning'"
        >
          {{ lockPanelText }}
        </div>
        <p v-if="shot.dialogue" class="text-xs text-ink-secondary leading-relaxed line-clamp-2">
          <span class="text-ink-muted">台词：</span>{{ shot.dialogue }}
        </p>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useAuthStore } from '@/stores/authStore'
import { useUIStore } from '@/stores/uiStore'
import { useTaskBadge } from '@/composables/useTaskBadge'
import { SHOT_TYPE_LABELS } from '@/types'
import type { Shot, ShotEditLock, ShotVersion } from '@/types'

const props = withDefaults(defineProps<{
  shot: Shot
  index: number
  canReview?: boolean
  canDelete?: boolean
  canEdit?: boolean
  canReassign?: boolean
  canForceRelease?: boolean
  editLock?: ShotEditLock
}>(), {
  canReview: true,
  canDelete: true,
  canEdit: true,
  canReassign: false,
  canForceRelease: false,
  editLock: undefined,
})
defineEmits<{ delete: []; preview: []; approve: []; requestChanges: []; reassign: []; forceRelease: [] }>()

const store = useProjectStore()
const auth = useAuthStore()
const uiStore = useUIStore()
const { task, label: taskLabel } = useTaskBadge(props.shot.id)
const promptsVisible = computed(() => uiStore.promptsVisible)
const isGenerating = computed(() => task.value?.status === 'pending' || task.value?.status === 'running' || store.generatingShot === props.shot.id)
const currentVersion = computed(() => store.getCurrentVersion(props.shot))
const mediaUrl = computed(() => store.getCurrentMediaUrl(props.shot))
const posterUrl = computed(() => {
  const current = currentVersion.value
  return current ? store.getVersionPosterUrl(props.shot, current.version) : null
})
const imageUrl = computed(() => store.getCurrentImageUrl(props.shot))
const isCurrentVideo = computed(() => !!currentVersion.value && isVideo(currentVersion.value))
const canPreviewMedia = computed(() => {
  if (!currentVersion.value) return false
  if (isCurrentVideo.value) return !!mediaUrl.value
  return !!imageUrl.value && !imgError.value
})
const imgError = ref(false)
const videoEl = ref<HTMLVideoElement | null>(null)
const shotLabel = computed(() => props.shot.shot_code || String(props.index + 1).padStart(3, '0'))
const ownsLock = computed(() => !!props.editLock && props.editLock.user_id === auth.user?.id)
const lockBadgeText = computed(() => ownsLock.value ? '你正在编辑' : `${props.editLock?.user_name ?? '其他人'} 编辑中`)
const lockBadgeTitle = computed(() => ownsLock.value
  ? '你已经占用这个镜头，可以继续保存。'
  : `这个镜头正在由 ${props.editLock?.user_name ?? '其他人'} 编辑，其他人不能覆盖保存。`
)
const lockPanelText = computed(() => ownsLock.value
  ? '你正在编辑这个镜头，离开精修页会释放占用。'
  : `编辑中：${props.editLock?.user_name ?? '其他人'}。如需紧急处理，请管理员先强制释放占用。`
)
const isApproved = computed(() => props.shot.approved_version > 0 && props.shot.approved_version === props.shot.current_version)
const isFailed = computed(() => task.value?.status === 'failed')
const canDirectorApprove = computed(() => props.shot.current_version > 0 && !isApproved.value && !isGenerating.value && !isFailed.value)
const isChangesRequested = computed(() => props.shot.review_status === 'changes_requested')
const taskStatusLabel = computed(() => {
  if (props.shot.task_status === 'doing') return '制作中'
  if (props.shot.task_status === 'submitted') return '已提交'
  if (props.shot.task_status === 'done') return '已完成'
  return '待制作'
})
const reviewLabel = computed(() => {
  if (isFailed.value) return '生成失败'
  if (isGenerating.value) return '生成中'
  if (isApproved.value) return '导演已通过'
  if (isChangesRequested.value) return '待修改'
  if (props.shot.current_version > 0) return '待导演审核'
  return '待精修'
})
const reviewFrameClass = computed(() => {
  if (!promptsVisible.value) return ''
  if (isFailed.value) return 'ring-2 ring-danger/80'
  if (isGenerating.value) return 'ring-2 ring-brand-500/70'
  if (isApproved.value) return 'ring-2 ring-success/80 shadow-[0_0_0_1px_rgba(52,211,153,0.28)]'
  if (isChangesRequested.value || props.shot.current_version > 0) return 'ring-1 ring-warning/70'
  return ''
})
const reviewOverlayClass = computed(() => {
  if (isFailed.value) return 'border-danger/90'
  if (isGenerating.value) return 'border-brand-500/70'
  if (isApproved.value) return 'border-success/90'
  if (isChangesRequested.value || props.shot.current_version > 0) return 'border-warning/80'
  return 'border-white/10'
})
const reviewBadgeClass = computed(() => {
  if (isFailed.value) return 'bg-danger text-white'
  if (isGenerating.value) return 'bg-brand-500 text-white'
  if (isApproved.value) return 'bg-success text-bg-base'
  if (isChangesRequested.value || props.shot.current_version > 0) return 'bg-warning text-bg-base'
  return 'bg-black/55 text-white/75'
})

function isVideo(ver: ShotVersion) {
  return (ver.media_type ?? 'image') === 'video'
}

async function playVideo() {
  if (!videoEl.value || !isCurrentVideo.value) return
  try {
    const el = videoEl.value
    el.muted = true
    if (el.paused) el.currentTime = 0
    await el.play()
  } catch {}
}

function pauseVideo() {
  if (!videoEl.value) return
  videoEl.value.pause()
  videoEl.value.currentTime = 0
}
</script>

<style scoped>
.glass-generating-overlay {
  overflow: hidden;
  border: 1px solid rgba(143, 115, 255, 0.22);
  background: rgba(10, 12, 18, 0.42);
  backdrop-filter: blur(14px) saturate(130%);
  -webkit-backdrop-filter: blur(14px) saturate(130%);
}

.glass-generating-overlay::before {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(115deg, transparent 15%, rgba(255, 255, 255, 0.16) 38%, transparent 62%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.08), transparent);
  transform: translateX(-120%);
  animation: glass-card-sweep 1.8s ease-in-out infinite;
}

.glass-generating-panel {
  position: relative;
  width: 4.75rem;
  height: 0.5rem;
  overflow: hidden;
  border: 1px solid rgba(180, 160, 255, 0.34);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  box-shadow:
    inset 0 0 12px rgba(255, 255, 255, 0.16),
    0 8px 26px rgba(0, 0, 0, 0.22);
}

.glass-generating-panel span {
  position: absolute;
  inset: 0 auto 0 -35%;
  width: 42%;
  border-radius: inherit;
  background: linear-gradient(90deg, transparent, rgba(180, 140, 255, 0.95), transparent);
  animation: glass-progress 1.25s ease-in-out infinite;
}

@keyframes glass-card-sweep {
  0% {
    transform: translateX(-120%);
  }
  55%,
  100% {
    transform: translateX(120%);
  }
}

@keyframes glass-progress {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(320%);
  }
}
</style>
