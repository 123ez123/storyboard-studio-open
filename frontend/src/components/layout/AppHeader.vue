<template>
  <header class="fixed top-0 left-12 right-0 h-11 z-40 bg-bg-panel/90 backdrop-blur border-b border-line flex items-center px-4 gap-3">
    <!-- 面包屑 / 标题 -->
    <div class="flex items-center gap-1 min-w-0 flex-1">
      <!-- 返回按钮 -->
      <router-link
        v-if="backTo"
        :to="backTo"
        class="btn-ghost p-1.5 -ml-1.5 flex-shrink-0"
        title="返回"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>
        </svg>
      </router-link>
      <span v-if="title" class="text-ink-primary text-sm font-medium truncate">{{ title }}</span>
      <span v-else class="text-ink-muted text-sm">星卡分镜台</span>
    </div>

    <!-- 右侧操作区 -->
    <div class="flex items-center gap-2 flex-shrink-0">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup lang="ts">
defineProps<{ title?: string; backTo?: string }>()
</script>
