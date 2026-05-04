import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'Home',
    component: () => import('@/views/HomeView.vue'),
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
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

export default router
