<template>
  <div
    class="card-hover group relative overflow-hidden cursor-default"
    :class="{ 'ring-1 ring-brand-500/40': isGenerating }"
  >
    <!-- 图片区 -->
    <div class="relative overflow-hidden bg-bg-base" style="aspect-ratio:16/9;">
      <!-- 生成中遮罩 -->
      <div v-if="isGenerating"
           class="absolute inset-0 flex flex-col items-center justify-center bg-bg-base/80 z-10 gap-2">
        <div class="w-5 h-5 rounded-full border-2 border-brand-500 border-t-transparent animate-spin"/>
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
             preload="none"
             @mouseenter="playVideo"
             @mouseleave="pauseVideo"/>
      <img v-else-if="imageUrl && !imgError"
           :src="imageUrl" :alt="`镜头 ${index+1}`"
           class="w-full h-full object-cover"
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

      <!-- hover 操作层 -->
      <div class="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent
                  opacity-0 group-hover:opacity-100 transition-opacity duration-200
                  flex flex-col justify-between p-2.5">
        <!-- 顶部：镜号 + 删除 -->
        <div class="flex items-center justify-between">
          <span class="font-mono text-xs text-white/70 bg-black/40 px-1.5 py-0.5 rounded">
            {{ String(index+1).padStart(3,'0') }}
          </span>
          <div class="flex items-center gap-1.5">
            <button
              v-if="canPreviewImage"
              class="w-5 h-5 rounded-full bg-black/40 flex items-center justify-center
                     text-white/70 hover:text-white hover:bg-black/60 transition-colors"
              title="放大查看"
              @click.stop="$emit('preview')"
            >
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
            编辑图片
          </router-link>
          <span v-if="shot.approved_version > 0"
                class="text-xs text-success bg-success-bg px-2 py-0.5 rounded-pill whitespace-nowrap">
            ✓ 已确认
          </span>
        </div>
      </div>

    </div>

    <!-- 提示词区 -->
    <Transition name="fold">
      <div v-if="promptsVisible" class="px-3 pt-2 pb-3 border-t border-line">
        <p class="text-xs text-ink-muted mb-0.5">
          {{ SHOT_TYPE_LABELS[shot.shot_type] || shot.shot_type }}
          <span v-if="shot.description" class="text-ink-secondary"> — {{ shot.description }}</span>
        </p>
        <p v-if="shot.prompt" class="text-xs text-ink-secondary leading-relaxed line-clamp-2">
          {{ shot.prompt }}
        </p>
        <p v-else class="text-xs text-ink-disabled italic">暂无提示词</p>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useUIStore } from '@/stores/uiStore'
import { useTaskBadge } from '@/composables/useTaskBadge'
import { SHOT_TYPE_LABELS } from '@/types'
import type { Shot, ShotVersion } from '@/types'

const props = defineProps<{ shot: Shot; index: number }>()
defineEmits<{ delete: []; preview: [] }>()

const store = useProjectStore()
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
const canPreviewImage = computed(() => !!imageUrl.value && !imgError.value && !!currentVersion.value && !isVideo(currentVersion.value))
const imgError = ref(false)
const videoEl = ref<HTMLVideoElement | null>(null)

function isVideo(ver: ShotVersion) {
  return (ver.media_type ?? 'image') === 'video'
}

async function playVideo() {
  if (!videoEl.value) return
  try {
    videoEl.value.currentTime = 0
    await videoEl.value.play()
  } catch {}
}

function pauseVideo() {
  videoEl.value?.pause()
}
</script>
