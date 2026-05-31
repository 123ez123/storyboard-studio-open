<template>
  <div class="flex min-h-screen bg-bg-base justify-center">
    <router-view v-if="isLoginPage" />

    <template v-else>
    <!-- 左侧边栏 -->
    <AppSidebar @newProject="showCreate = true" />

    <!-- 主内容区（左移 48px） -->
    <div class="flex-1 ml-12">
      <router-view />
    </div>
    </template>

    <!-- 全局新建项目对话框 -->
    <Transition name="fade">
      <div
        v-if="showCreate"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4"
        @click.self="showCreate = false"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-md p-6">
          <h3 class="font-semibold text-ink-primary mb-4">新建项目</h3>
          <div class="space-y-3">
            <div>
              <label class="label">项目名称</label>
              <input v-model="newTitle" type="text" class="input" placeholder="例：机器人奥德赛" autofocus @keyup.enter="handleCreate" />
            </div>
            <div>
              <label class="label">描述（可选）</label>
              <input v-model="newDesc" type="text" class="input" placeholder="简短说明..." />
            </div>
          </div>
          <div v-if="createError" class="mt-3 text-xs text-danger">{{ createError }}</div>
          <div class="flex gap-3 justify-end mt-5">
            <button class="btn-secondary" @click="showCreate = false; newTitle = ''">取消</button>
            <button class="btn-primary" :disabled="!newTitle.trim() || creating" @click="handleCreate">
              {{ creating ? '创建中...' : '创建' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppSidebar from '@/components/layout/AppSidebar.vue'
import { useProjectStore } from '@/stores/projectStore'

const router = useRouter()
const route = useRoute()
const store = useProjectStore()
const isLoginPage = computed(() => route.path === '/login')
const showCreate = ref(false)
const newTitle = ref('')
const newDesc = ref('')
const creating = ref(false)
const createError = ref('')

async function handleCreate() {
  if (!newTitle.value.trim()) return
  creating.value = true
  createError.value = ''
  try {
    const p = await store.createProject(newTitle.value.trim(), newDesc.value.trim())
    showCreate.value = false
    newTitle.value = ''
    newDesc.value = ''
    router.push(`/project/${p.id}`)
  } catch (e) {
    createError.value = e instanceof Error ? e.message : '创建失败'
  } finally {
    creating.value = false
  }
}
</script>
