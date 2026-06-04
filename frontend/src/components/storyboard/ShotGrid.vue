<template>
  <!-- 空状态 -->
  <div
    v-if="shots.length === 0"
    class="flex flex-col items-center justify-center py-24 text-center"
  >
    <div class="w-16 h-16 rounded-2xl bg-surface-2 flex items-center justify-center mb-4">
      <svg class="w-8 h-8 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.5"/>
        <path stroke-linecap="round" stroke-width="1.5" d="M3 9h18M9 21V9"/>
      </svg>
    </div>
    <p class="text-ink-secondary font-medium mb-1">还没有分镜</p>
    <p class="text-sm text-ink-muted mb-4">展开上方剧本面板解析，或手动添加</p>
    <button class="btn-primary" @click="$emit('addFirst')">添加第一个镜头</button>
  </div>

  <!-- 故事板网格 -->
  <div
    v-else
    class="grid gap-6"
    style="grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));"
  >
    <ShotCard
      v-for="(shot, index) in shots"
      :key="shot.id"
      :shot="shot"
      :index="index"
      @delete="$emit('deleteShot', shot.id)"
      @insertAfter="$emit('insertAfter', shot.id)"
    />
  </div>
</template>

<script setup lang="ts">
import ShotCard from './ShotCard.vue'
import type { Shot } from '@/types'

defineProps<{
  shots: Shot[]
}>()

defineEmits<{
  insertAfter: [afterShotId: string]
  deleteShot: [shotId: string]
  addFirst: []
}>()
</script>
