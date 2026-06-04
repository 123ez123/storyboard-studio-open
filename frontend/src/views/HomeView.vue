<template>
  <div class="min-h-screen pt-11 dot-grid">
    <!-- Header -->
    <AppHeader title="我的项目" />

    <main class="max-w-5xl mx-auto px-6 py-8">

      <!-- 加载中 -->
      <div v-if="loading" class="flex justify-center py-24">
        <div class="w-6 h-6 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
      </div>

      <!-- 空状态 -->
      <div v-else-if="store.projects.length === 0"
           class="flex flex-col items-center justify-center py-32 text-center">
        <div class="w-20 h-20 rounded-2xl bg-bg-card border border-line flex items-center justify-center mb-5">
          <svg class="w-9 h-9 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
              d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4"/>
          </svg>
        </div>
        <p class="text-ink-primary font-medium text-lg mb-2">还没有项目</p>
        <p class="text-ink-muted text-sm mb-6">创建第一个动画项目，开始分镜创作</p>
        <button v-if="auth.isAdmin" class="btn-primary px-6" @click="showCreate = true">
          创建项目
        </button>
      </div>

      <!-- 项目网格 -->
      <div v-else class="space-y-5">
        <div class="flex items-center justify-between">
          <h1 class="text-ink-secondary text-sm font-medium">全部项目（{{ store.projects.length }}）</h1>
          <button v-if="auth.isAdmin" class="btn-primary text-sm px-3 py-1.5" @click="showCreate = true">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 4v16m-8-8h16"/>
            </svg>
            新建
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          <div
            v-for="project in store.projects"
            :key="project.id"
            class="card-hover p-0 overflow-hidden block group relative cursor-pointer"
            role="button"
            tabindex="0"
            @click="openProject(project)"
            @keydown.enter.prevent="openProject(project)"
            @keydown.space.prevent="openProject(project)"
          >
            <!-- 封面 -->
            <div
              class="w-full bg-bg-base border-b border-line overflow-hidden relative"
              style="aspect-ratio:16/9;"
            >
              <img
                v-if="project.thumbnail"
                :src="project.thumbnail"
                class="w-full h-full object-cover"
                alt="项目封面"
                loading="lazy"
                decoding="async"
              />
              <div v-else class="w-full h-full dot-grid flex items-center justify-center">
                <svg class="w-8 h-8 text-ink-disabled" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.5"/>
                  <path stroke-linecap="round" stroke-width="1.5" d="M3 9h18M9 21V9"/>
                </svg>
              </div>
            </div>

            <!-- 悬停操作 -->
            <div class="absolute top-2 right-2 flex items-center gap-1.5
                        opacity-0 group-hover:opacity-100 transition-all duration-150"
                 v-if="auth.isAdmin"
            >
              <button
                class="w-6 h-6 rounded-full bg-bg-overlay/80 backdrop-blur
                       flex items-center justify-center text-ink-muted hover:text-brand-400"
                @click="startRename(project, $event)"
              >
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                </svg>
              </button>
              <button
                class="w-6 h-6 rounded-full bg-bg-overlay/80 backdrop-blur
                       flex items-center justify-center text-ink-muted hover:text-danger"
                @click.stop="deletingId = project.id"
              >
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                </svg>
              </button>
            </div>

            <div class="p-3">
              <div v-if="editingId === project.id" class="flex items-center gap-1">
                <input
                  :id="'rename-input-' + project.id"
                  v-model="editingTitle"
                  type="text"
                  class="input text-sm py-1 px-2 flex-1"
                  @click.stop
                  @blur="saveRename(project)"
                  @keyup.enter="saveRename(project)"
                />
              </div>
              <p
                v-else
                class="text-ink-primary text-sm font-medium truncate group-hover:text-brand-400 transition-colors select-none"
                @dblclick.prevent="startRename(project, $event)"
              >
                {{ project.title }}
              </p>
              <div class="flex items-center gap-2 mt-1.5">
                <span class="badge bg-bg-elevated text-ink-muted text-xs">{{ project.shot_count }} 镜头</span>
                <span class="text-ink-disabled text-xs">{{ formatDate(project.updated_at) }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>

    <!-- 本页新建对话框（备用） -->
    <Transition name="fade">
      <div v-if="showCreate"
           class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
           @click.self="showCreate = false">
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-md">
          <h3 class="font-semibold text-ink-primary mb-4">新建项目</h3>
          <div class="space-y-3">
            <div>
              <label class="label">项目名称</label>
              <input v-model="newTitle" type="text" class="input" placeholder="例：机器人奥德赛" autofocus @keyup.enter="handleCreate"/>
            </div>
            <div>
              <label class="label">描述（可选）</label>
              <input v-model="newDesc" type="text" class="input" placeholder="简短说明..."/>
            </div>
          </div>
          <div v-if="createError" class="mt-2 text-xs text-danger">{{ createError }}</div>
          <div class="flex gap-3 justify-end mt-5">
            <button class="btn-secondary" @click="showCreate = false">取消</button>
            <button class="btn-primary" :disabled="!newTitle.trim() || creating" @click="handleCreate">
              {{ creating ? '创建中...' : '创建' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 删除确认 -->
    <Transition name="fade">
      <div v-if="deletingId"
           class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
           @click.self="deletingId = null">
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-sm">
          <h3 class="font-semibold text-ink-primary mb-2">删除项目</h3>
          <p class="text-sm text-ink-secondary mb-5">此操作将删除项目及其所有文件，无法撤销。</p>
          <div class="flex gap-3 justify-end">
            <button class="btn-secondary" @click="deletingId = null">取消</button>
            <button class="btn-danger" @click="doDelete">确认删除</button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import AppHeader from '@/components/layout/AppHeader.vue'
import { useProjectStore } from '@/stores/projectStore'
import { useAuthStore } from '@/stores/authStore'
import { projectsApi } from '@/api/projects'
import type { ProjectSummary } from '@/types'

const store = useProjectStore()
const auth = useAuthStore()
const router = useRouter()
const loading = ref(false)
const showCreate = ref(false)
const newTitle = ref('')
const newDesc = ref('')
const creating = ref(false)
const createError = ref('')
const deletingId = ref<string | null>(null)
const editingId = ref<string | null>(null)
const editingTitle = ref('')

function openProject(project: ProjectSummary) {
  // 中文说明：只有 Seedance 卡片、没有普通分镜的项目，点击封面时直接进入 Seedance 工作台。
  if (project.shot_count === 0 && (project.seedance_card_count ?? 0) > 0) {
    router.push({ name: 'Seedance', params: { id: project.id } })
    return
  }
  // 中文说明：普通项目仍然保持原来的分镜入口，避免改变已有主流程。
  router.push({ name: 'Storyboard', params: { id: project.id } })
}

onMounted(async () => {
  loading.value = true
  try { await store.fetchProjects() } finally { loading.value = false }
})

async function handleCreate() {
  if (!newTitle.value.trim()) return
  creating.value = true; createError.value = ''
  try {
    const p = await store.createProject(newTitle.value.trim(), newDesc.value.trim())
    showCreate.value = false; newTitle.value = ''; newDesc.value = ''
    router.push(`/project/${p.id}`)
  } catch (e) {
    createError.value = e instanceof Error ? e.message : '创建失败'
  } finally { creating.value = false }
}

async function doDelete() {
  if (!deletingId.value) return
  try {
    await store.deleteProject(deletingId.value)
    deletingId.value = null
  } catch (err) {
    createError.value = err instanceof Error ? err.message : '删除失败'
  }
}

function startRename(project: typeof store.projects[0], event?: Event) {
  event?.stopPropagation()
  editingId.value = project.id
  editingTitle.value = project.title
  nextTick(() => {
    const el = document.getElementById('rename-input-' + project.id) as HTMLInputElement | null
    el?.focus()
    el?.select()
  })
}

async function saveRename(project: typeof store.projects[0]) {
  if (!editingId.value) return
  const trimmed = editingTitle.value.trim()
  if (trimmed && trimmed !== project.title) {
    try {
      await projectsApi.update(project.id, { title: trimmed })
      project.title = trimmed
    } catch {
      // silently fail, user can retry
    }
  }
  editingId.value = null
}

function formatDate(iso: string) {
  const d = new Date(iso)
  return `${d.getMonth()+1}/${d.getDate()}`
}
</script>
