<!-- 左侧窄边导航栏，宽 48px，仿 oiioii 风格 -->
<template>
  <aside class="fixed left-0 top-0 h-full w-12 bg-bg-panel border-r border-line z-50 flex flex-col items-center py-3 gap-2">
    <!-- Logo -->
    <router-link
      to="/"
      class="sidebar-btn sidebar-logo mb-1"
      aria-label="星卡分镜台"
      data-tooltip="星卡分镜台"
    >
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
      aria-label="项目列表"
      data-tooltip="项目列表"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"
          d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
      </svg>
    </router-link>

    <!-- 当前项目故事板（有项目时显示） -->
    <button
      v-if="navigationProjectId"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': isInProject && store.storyboardViewMode === 'cards' }"
      aria-label="故事板"
      data-tooltip="故事板"
      @click="switchToCards"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.8"/>
        <path stroke-linecap="round" stroke-width="1.8" d="M3 9h18M9 21V9"/>
      </svg>
    </button>

    <!-- 分镜表格（有项目且有表格数据时显示） -->
    <button
      v-if="navigationProjectId"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': isInProject && store.storyboardViewMode === 'table' }"
      aria-label="分镜表格"
      data-tooltip="分镜表格"
      @click="switchToTable"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"
          d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/>
      </svg>
    </button>

    <!-- 资产库抽屉只在支持打开抽屉的页面显示；独立工具页没有抽屉监听，避免出现无效按钮。 -->
    <button
      v-if="navigationProjectId && route.name !== 'ArtDesign' && route.name !== 'NineGrid' && route.name !== 'Seedance'"
      class="sidebar-btn"
      aria-label="项目资产库"
      data-tooltip="项目资产库"
      @click="toggleAssetPanel"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.8"/>
        <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
        <path stroke-linecap="round" stroke-width="1.8" d="M21 15l-5-5L5 21"/>
      </svg>
    </button>

    <!-- 美术资产页：缺少的资产直接生成入库，已有资产自动跳过。 -->
    <router-link
      v-if="navigationProjectId && auth.canAccessArtWorkflow"
      :to="`/project/${navigationProjectId}/art-design`"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.name === 'ArtDesign' }"
      aria-label="美术资产"
      data-tooltip="美术资产"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 20a8 8 0 100-16 7 7 0 00-1 13.93c.8.16 1.5-.45 1.5-1.27v-.31c0-.75.6-1.35 1.35-1.35H15a5 5 0 005-5c0-3.31-3.58-6-8-6"/>
        <circle cx="7.5" cy="10" r="1" fill="currentColor"/>
        <circle cx="10" cy="7" r="1" fill="currentColor"/>
      </svg>
    </router-link>

    <!-- Seedance 视频：独立视频卡片工作台，不写入普通分镜和九宫格流程。 -->
    <router-link
      v-if="navigationProjectId"
      :to="`/project/${navigationProjectId}/seedance`"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.name === 'Seedance' }"
      aria-label="Seedance 视频"
      data-tooltip="Seedance 视频"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="4" y="5" width="16" height="14" rx="2" stroke-width="1.8"/>
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M10 9l5 3-5 3V9z"/>
      </svg>
    </router-link>

    <!-- 九宫格分镜：独立生成多张 3x3 故事节拍图，不影响普通分镜卡片。 -->
    <router-link
      v-if="navigationProjectId && !auth.isReadOnlyViewer"
      :to="`/project/${navigationProjectId}/nine-grid`"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.name === 'NineGrid' }"
      aria-label="九宫格分镜"
      data-tooltip="九宫格分镜"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="4" y="4" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="10" y="4" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="16" y="4" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="4" y="10" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="10" y="10" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="16" y="10" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="4" y="16" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="10" y="16" width="4" height="4" rx="0.8" stroke-width="1.8"/>
        <rect x="16" y="16" width="4" height="4" rx="0.8" stroke-width="1.8"/>
      </svg>
    </router-link>

    <!-- 弹性空间 -->
    <div class="flex-1" />

    <!-- 用户管理（管理员） -->
    <router-link
      v-if="auth.isAdmin"
      to="/admin/users"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.path === '/admin/users' }"
      aria-label="用户管理"
      data-tooltip="用户管理"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M17 20h5v-2a4 4 0 00-4-4h-1M9 20H4v-2a4 4 0 014-4h1m4-5a4 4 0 11-8 0 4 4 0 018 0zm8 0a3 3 0 11-6 0 3 3 0 016 0z"/>
      </svg>
    </router-link>

    <!-- 运行日志（管理员） -->
    <router-link
      v-if="auth.isAdmin"
      to="/admin/logs"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.path === '/admin/logs' }"
      aria-label="运行日志"
      data-tooltip="运行日志"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 5h16M4 12h16M4 19h10"/>
      </svg>
    </router-link>

    <!-- 系统设置（管理员） -->
    <router-link
      v-if="auth.isAdmin"
      to="/admin/settings"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.path === '/admin/settings' }"
      aria-label="系统设置"
      data-tooltip="系统设置"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 8.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z"/>
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M19.4 15a1.7 1.7 0 00.34 1.88l.05.05a2 2 0 01-2.83 2.83l-.05-.05A1.7 1.7 0 0015 19.4a1.7 1.7 0 00-1 .6l-.04.05a2 2 0 01-3.92 0L10 20a1.7 1.7 0 00-1-.6 1.7 1.7 0 00-1.88.34l-.05.05a2 2 0 01-2.83-2.83l.05-.05A1.7 1.7 0 004.6 15a1.7 1.7 0 00-.6-1l-.05-.04a2 2 0 010-3.92L4 10a1.7 1.7 0 00.6-1 1.7 1.7 0 00-.34-1.88l-.05-.05a2 2 0 012.83-2.83l.05.05A1.7 1.7 0 009 4.6a1.7 1.7 0 001-.6l.04-.05a2 2 0 013.92 0L14 4a1.7 1.7 0 001 .6 1.7 1.7 0 001.88-.34l.05-.05a2 2 0 012.83 2.83l-.05.05A1.7 1.7 0 0019.4 9c.2.37.4.7.6 1l.05.04a2 2 0 010 3.92L20 14c-.2.3-.4.63-.6 1z"/>
      </svg>
    </router-link>

    <!-- 数据备份（管理员） -->
    <router-link
      v-if="auth.isAdmin"
      to="/admin/backups"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.path === '/admin/backups' }"
      aria-label="数据备份"
      data-tooltip="数据备份"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 3v10m0 0l-4-4m4 4l4-4"/>
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M5 15v3a2 2 0 002 2h10a2 2 0 002-2v-3"/>
      </svg>
    </router-link>

    <!-- 正式资产库直接维护仅供管理员修复数据；新增内容在美术资产页确认入库。 -->
    <router-link
      v-if="auth.isAdmin"
      to="/admin/assets"
      class="sidebar-btn"
      :class="{ 'sidebar-btn-active': route.path === '/admin/assets' }"
      aria-label="资产管理"
      data-tooltip="资产管理"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 7.5l8-4 8 4-8 4-8-4z"/>
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 12l8 4 8-4M4 16.5l8 4 8-4"/>
      </svg>
    </router-link>

    <div class="relative">
      <button
        class="sidebar-btn"
        :class="{ 'sidebar-btn-active': userMenuOpen }"
        :aria-label="auth.user ? `${auth.user.name} · 用户菜单` : '用户菜单'"
        :data-tooltip="auth.user ? `${auth.user.name} · 用户菜单` : '用户菜单'"
        @click="userMenuOpen = !userMenuOpen"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15.75 7.5a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.5 20.25a7.5 7.5 0 0115 0"/>
        </svg>
      </button>

      <Transition name="fade">
        <div
          v-if="userMenuOpen"
          class="absolute left-11 bottom-0 w-64 rounded-card border border-line bg-bg-panel shadow-card p-3 text-sm"
        >
          <div class="flex items-center gap-3 pb-3 border-b border-line">
            <div class="w-9 h-9 rounded-full bg-brand-50 text-brand-400 flex items-center justify-center font-semibold">
              {{ auth.user?.name?.slice(0, 1) || '登' }}
            </div>
            <div class="min-w-0">
              <p class="font-medium text-ink-primary truncate">{{ auth.user?.name || '未登录' }}</p>
              <p class="text-xs text-ink-muted truncate">{{ auth.user?.username || '请先登录' }}</p>
            </div>
          </div>

          <div class="py-3 space-y-2 text-xs">
            <div class="flex items-center justify-between gap-3">
              <span class="text-ink-muted">角色</span>
              <span class="text-ink-primary">{{ roleLabel }}</span>
            </div>
            <div class="flex items-center justify-between gap-3">
              <span class="text-ink-muted">测试免登录</span>
              <span :class="auth.devBypass ? 'text-success' : 'text-ink-muted'">
                {{ auth.devBypass ? '已开启' : '已关闭' }}
              </span>
            </div>
          </div>

          <button
            class="w-full px-3 py-2 rounded-lg text-left text-ink-secondary hover:text-ink-primary hover:bg-bg-elevated transition-colors"
            @click="handleLogout"
          >
            退出登录
          </button>
        </div>
      </Transition>
    </div>

    <!-- 新建项目 -->
    <button
      v-if="auth.canManageShots"
      class="sidebar-btn text-brand-400 hover:text-brand-300"
      aria-label="新建项目"
      data-tooltip="新建项目"
      @click="$emit('newProject')"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m-8-8h16"/>
      </svg>
    </button>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useProjectStore } from '@/stores/projectStore'
import { useAuthStore } from '@/stores/authStore'

defineEmits<{ newProject: [] }>()

const route = useRoute()
const router = useRouter()
const store = useProjectStore()
const auth = useAuthStore()
const userMenuOpen = ref(false)
const routeProjectId = computed(() => typeof route.params.id === 'string' ? route.params.id : undefined)
const currentProjectId = computed(() => store.currentProject?.id)
// 优先读取地址栏里的项目 ID。直接刷新镜头页时，项目数据可能还没加载完，但路由参数已经可靠。
const navigationProjectId = computed(() => routeProjectId.value ?? currentProjectId.value ?? store.projects[0]?.id)
const isInProject = computed(() => route.name === 'Storyboard')
const roleLabel = computed(() => {
  if (auth.user?.role === 'admin') return '管理员'
  if (auth.user?.role === 'director') return '导演'
  if (auth.user?.role === 'artist') return '制作人员'
  if (auth.user?.role === 'asset_artist') return '美术'
  if (auth.user?.role === 'producer') return '制片人'
  if (auth.user?.role === 'boss') return '老板'
  return '未登录'
})

watch(() => route.fullPath, () => {
  userMenuOpen.value = false
})

async function openProjectHome() {
  const projectId = navigationProjectId.value
  if (!projectId) return false
  const target = `/project/${projectId}`
  if (route.name !== 'Storyboard' || routeProjectId.value !== projectId) {
    await router.push(target)
  }
  return true
}

async function switchToCards() {
  store.storyboardViewMode = 'cards'
  await openProjectHome()
}
async function switchToTable() {
  store.storyboardViewMode = 'table'
  await openProjectHome()
}
async function toggleAssetPanel() {
  const projectId = navigationProjectId.value
  if (!projectId) return
  if (routeProjectId.value !== projectId || !route.path.includes('/project/')) {
    await router.push(`/project/${projectId}`)
  }
  // 等项目页组件挂载完成后再通知打开资产库，否则事件会先发出去但页面还没开始监听。
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent('toggle-asset-panel'))
  }, 0)
}
async function handleLogout() {
  userMenuOpen.value = false
  await auth.logout()
  router.push('/login')
}
</script>

<style scoped>
.sidebar-btn {
  @apply relative w-8 h-8 rounded-lg flex items-center justify-center
         text-ink-muted hover:text-ink-primary hover:bg-bg-elevated
         transition-all duration-150 cursor-pointer;
}
.sidebar-logo {
  @apply text-ink-primary hover:bg-transparent;
}
.sidebar-btn-active {
  @apply text-brand-400 bg-brand-50;
}
.sidebar-btn::before,
.sidebar-btn::after {
  @apply pointer-events-none absolute opacity-0 transition-all duration-150;
  content: '';
}
.sidebar-btn::before {
  @apply left-[38px] top-1/2 -translate-y-1/2 border-y-[5px] border-r-[6px] border-y-transparent border-r-bg-elevated;
}
.sidebar-btn::after {
  @apply left-[44px] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-md border border-line bg-bg-elevated px-2 py-1 text-xs font-medium text-ink-primary shadow-card;
  content: attr(data-tooltip);
}
.sidebar-btn:hover::before,
.sidebar-btn:focus-visible::before,
.sidebar-btn:hover::after,
.sidebar-btn:focus-visible::after {
  @apply opacity-100;
}
</style>
