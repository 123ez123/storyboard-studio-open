<template>
  <div class="space-y-2">
    <div class="label">版本历史（{{ shot.versions.length }} 个版本）</div>

    <div v-if="shot.versions.length === 0" class="text-sm text-ink-muted py-2">
      还没有任何版本
    </div>

    <div v-else class="flex gap-2 overflow-x-auto pb-2 scrollbar-thin">
      <button
        v-for="ver in [...shot.versions].reverse()"
        :key="ver.version"
        class="relative flex-shrink-0 rounded-lg overflow-hidden border-2 transition-all duration-150"
        :class="{
          'border-brand-500': ver.version === shot.current_version,
          'border-transparent hover:border-line-hover': ver.version !== shot.current_version,
        }"
        :draggable="!readonly && !isVideo(ver)"
        :disabled="readonly"
        style="width: 96px; aspect-ratio: 16/9;"
        @click="selectVersion(ver.version)"
        @dragstart="handleDragStart($event, ver)"
        :title="`版本 ${ver.version}：${MODEL_LABELS[ver.model] || ver.model}`"
      >
        <video
          v-if="isVideo(ver)"
          :src="store.getVersionAssetUrl(props.shot, ver.version) || undefined"
          :poster="store.getVersionPosterUrl(props.shot, ver.version) || undefined"
          class="w-full h-full object-cover bg-surface-2"
          muted
          playsinline
          preload="metadata"
        />
        <img
          v-else
          :src="store.getVersionAssetUrl(props.shot, ver.version) || ''"
          :alt="`v${ver.version}`"
          class="w-full h-full object-cover bg-surface-2"
          loading="lazy"
          decoding="async"
        />

        <div class="absolute bottom-0 left-0 right-0 bg-black/50 px-1.5 py-0.5 flex items-center justify-between">
          <span class="text-white text-xs font-mono">v{{ ver.version }}</span>
          <span v-if="ver.version === shot.approved_version" class="text-green-400 text-xs" title="已确认版本">★</span>
          <span class="text-white/70 text-xs">
            {{ isVideo(ver) ? '▶' : ver.source === 'sketch' ? '✏' : ver.model === 'uploaded' ? '↑' : '⚡' }}
          </span>
        </div>

        <div
          v-if="ver.version === shot.current_version"
          class="absolute inset-0 ring-2 ring-brand-500 ring-inset rounded-lg pointer-events-none"
        />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { MODEL_LABELS } from '@/types'
import type { Shot, ShotVersion } from '@/types'
import { useProjectStore } from '@/stores/projectStore'

const props = withDefaults(defineProps<{
  shot: Shot
  readonly?: boolean
}>(), {
  readonly: false,
})
const emit = defineEmits<{ selectVersion: [version: number] }>()
const store = useProjectStore()

function isVideo(ver: ShotVersion) {
  return (ver.media_type ?? 'image') === 'video'
}

function handleDragStart(event: DragEvent, ver: ShotVersion) {
  if (props.readonly || isVideo(ver)) return
  const payload = JSON.stringify({
    kind: 'shot-version',
    version: ver.version,
    media_type: ver.media_type ?? 'image',
  })
  event.dataTransfer?.setData('application/storyboard-material', payload)
  event.dataTransfer?.setData('text/plain', payload)
  event.dataTransfer!.effectAllowed = 'copy'
}

function selectVersion(version: number) {
  if (props.readonly) return
  emit('selectVersion', version)
}
</script>
