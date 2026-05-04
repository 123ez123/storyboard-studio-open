<template>
  <div class="flex items-center gap-3 px-4 py-2 bg-surface-0 border border-surface-2 rounded-full shadow-sm">
    <span class="text-sm text-ink-secondary">提示词</span>
    <button
      class="relative w-10 h-5 rounded-full transition-colors duration-200"
      :class="promptsVisible ? 'bg-brand-500' : 'bg-surface-3'"
      @click="uiStore.togglePrompts()"
      :title="promptsVisible ? '隐藏提示词' : '显示提示词'"
    >
      <span
        class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200"
        :class="promptsVisible ? 'translate-x-5' : 'translate-x-0.5'"
      />
    </button>
    <span class="text-xs text-ink-muted">{{ promptsVisible ? '显示中' : '已隐藏' }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useUIStore } from '@/stores/uiStore'

const uiStore = useUIStore()
const promptsVisible = computed(() => uiStore.promptsVisible)
</script>
