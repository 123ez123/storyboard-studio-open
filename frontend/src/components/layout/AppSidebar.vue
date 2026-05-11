<!-- 左侧窄边导航栏，宽 48px，仿 oiioii 风格 -->
<template>
  <aside class="fixed left-0 top-0 h-full w-12 bg-bg-panel border-r border-line z-50 flex flex-col items-center py-3 gap-2">
    <!-- Logo -->
    <router-link to="/" class="w-8 h-8 flex items-center justify-center mb-1" title="星卡分镜台">
      <div class="w-7 h-7 rounded-lg bg-brand-gradient flex items-center justify-center">
        <span class="text-white font-bold text-xs leading-none">星</span>
      </div>
    </router-link>

    <div class="w-5 h-px bg-line mx-auto" />

    <!-- 主页 -->
    <router-link
      to="/"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.path === '/' }"
      title="项目列表"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"
          d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
      </svg>
    </router-link>

    <!-- 当前项目故事板（有项目时显示） -->
    <button
      v-if="currentProjectId"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': isInProject && store.storyboardViewMode === 'cards' }"
      title="故事板"
      @click="switchToCards"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.8"/>
        <path stroke-linecap="round" stroke-width="1.8" d="M3 9h18M9 21V9"/>
      </svg>
    </button>

    <!-- 分镜表格（有项目且有表格数据时显示） -->
    <button
      v-if="currentProjectId"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': isInProject && store.storyboardViewMode === 'table' }"
      title="分镜表格"
      @click="switchToTable"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"
          d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/>
      </svg>
    </button>

    <!-- 资产库（在项目页面显示） -->
    <button
      v-if="currentProjectId"
      class="sidebar-btn"
      title="资产库"
      @click="toggleAssetPanel"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.8"/>
        <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
        <path stroke-linecap="round" stroke-width="1.8" d="M21 15l-5-5L5 21"/>
      </svg>
    </button>

    <!-- 弹性空间 -->
    <div class="flex-1" />

    <!-- 新建项目 -->
    <button
      class="sidebar-btn text-brand-400 hover:text-brand-300"
      title="新建项目"
      @click="$emit('newProject')"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m-8-8h16"/>
      </svg>
    </button>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useProjectStore } from '@/stores/projectStore'

defineEmits<{ newProject: [] }>()

const route = useRoute()
const store = useProjectStore()
const currentProjectId = computed(() => store.currentProject?.id)
const isInProject = computed(() => route.path.includes('/project/') && !route.path.includes('/shot/'))

function switchToCards() {
  store.storyboardViewMode = 'cards'
}
function switchToTable() {
  store.storyboardViewMode = 'table'
}
function toggleAssetPanel() {
  window.dispatchEvent(new CustomEvent('toggle-asset-panel'))
}
</script>

<style scoped>
.sidebar-btn {
  @apply w-8 h-8 rounded-lg flex items-center justify-center
         text-ink-muted hover:text-ink-primary hover:bg-bg-elevated
         transition-all duration-150 cursor-pointer;
}
.sidebar-btn-active {
  @apply text-brand-400 bg-brand-50;
}
</style>
