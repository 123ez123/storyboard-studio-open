import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'Home',
    component: () => import('@/views/HomeView.vue'),
  },
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/LoginView.vue'),
    meta: { public: true },
  },
  {
    path: '/admin/users',
    name: 'UserManagement',
    component: () => import('@/views/UserManagementView.vue'),
    meta: { admin: true },
  },
  {
    path: '/admin/logs',
    name: 'SystemLogs',
    component: () => import('@/views/SystemLogsView.vue'),
    meta: { admin: true },
  },
  {
    path: '/admin/settings',
    name: 'SystemSettings',
    component: () => import('@/views/SystemSettingsView.vue'),
    meta: { admin: true },
  },
  {
    path: '/admin/backups',
    name: 'BackupManagement',
    component: () => import('@/views/BackupManagementView.vue'),
    meta: { admin: true },
  },
  {
    path: '/admin/assets',
    name: 'AssetManagement',
    component: () => import('@/views/AssetManagementView.vue'),
    meta: { admin: true },
  },
  {
    path: '/project/:id',
    name: 'Storyboard',
    component: () => import('@/views/StoryboardView.vue'),
    props: true,
  },
  {
    path: '/project/:id/shot/:shotId',
    name: 'ShotEdit',
    component: () => import('@/views/ShotEditView.vue'),
    props: true,
  },
  {
    path: '/project/:id/art-design',
    name: 'ArtDesign',
    component: () => import('@/views/ArtDesignView.vue'),
    props: true,
    meta: { artWorkflow: true },
  },
  {
    path: '/project/:id/nine-grid',
    name: 'NineGrid',
    component: () => import('@/views/NineGridView.vue'),
    props: true,
  },
  {
    path: '/project/:id/seedance',
    name: 'Seedance',
    component: () => import('@/views/SeedanceView.vue'),
    props: true,
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (!auth.initialized) {
    await auth.fetchMe()
  }

  if (to.meta.public) {
    return auth.isLoggedIn && to.path === '/login' ? '/' : true
  }

  if (!auth.isLoggedIn) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }

  if (to.meta.admin && !auth.isAdmin) {
    return '/'
  }

  if (to.meta.assetManager && !auth.canManageAssets) {
    return '/'
  }

  if (to.meta.artWorkflow && !auth.canAccessArtWorkflow) {
    return '/'
  }

  return true
})

export default router
