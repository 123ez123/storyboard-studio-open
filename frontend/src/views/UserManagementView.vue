<template>
  <div class="min-h-screen pt-11">
    <AppHeader title="用户管理" />

    <main class="px-6 py-6 max-w-6xl mx-auto space-y-5">
      <section class="card p-5">
        <div class="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 class="font-semibold text-ink-primary">人员账号</h2>
            <p class="text-sm text-ink-muted mt-1">管理员维护账号、角色和启用状态。测试阶段后端默认免登录。</p>
          </div>
          <button type="button" class="btn-primary text-sm" @click="openCreateDialog">新增用户</button>
        </div>

        <div v-if="loading" class="py-12 flex justify-center">
          <div class="w-7 h-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
        </div>

        <div v-else class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-ink-muted border-b border-line">
                <th class="py-3 pr-4 font-medium">姓名</th>
                <th class="py-3 pr-4 font-medium">账号</th>
                <th class="py-3 pr-4 font-medium">角色</th>
                <th class="py-3 pr-4 font-medium">状态</th>
                <th class="py-3 pr-4 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in users" :key="user.id" class="border-b border-line/70">
                <td class="py-3 pr-4 text-ink-primary">{{ user.name }}</td>
                <td class="py-3 pr-4 font-mono text-xs text-ink-secondary">{{ user.username }}</td>
                <td class="py-3 pr-4">
                  <span class="rounded-full px-2 py-1 text-xs" :class="roleClass(user.role)">
                    {{ ROLE_LABELS[user.role] }}
                  </span>
                </td>
                <td class="py-3 pr-4">
                  <span :class="user.active ? 'text-success' : 'text-ink-muted'">
                    {{ user.active ? '启用' : '停用' }}
                  </span>
                </td>
                <td class="py-3 pr-4">
                  <button class="btn-secondary text-xs px-3 py-1.5" @click="startEdit(user)">编辑</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="error" class="mt-3 text-xs text-danger">{{ error }}</div>
      </section>
    </main>

    <Transition name="fade">
      <div
        v-if="showCreate || editing"
        class="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="closeDialog"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-md p-6" @click.stop>
          <h3 class="font-semibold text-ink-primary mb-4">{{ editing ? '编辑用户' : '新增用户' }}</h3>
          <div class="space-y-3">
            <div>
              <label class="label">姓名</label>
              <input v-model="form.name" class="input" placeholder="张三" autocomplete="name" />
            </div>
            <div>
              <label class="label">账号</label>
              <input v-model="form.username" class="input" placeholder="zhangsan" autocomplete="username" />
            </div>
            <div>
              <label class="label">{{ editing ? '重置密码（不填则不改）' : '密码' }}</label>
              <input v-model="form.password" type="password" class="input" placeholder="至少 6 位更稳妥" autocomplete="new-password" />
            </div>
            <div>
              <label class="label">角色</label>
              <select v-model="form.role" class="input">
                <option value="admin">管理员</option>
                <option value="director">导演</option>
                <option value="artist">制作人员</option>
                <option value="asset_artist">美术</option>
                <option value="producer">制片人（只读）</option>
                <option value="boss">老板（只读）</option>
              </select>
            </div>
            <label class="flex items-center gap-2 text-sm text-ink-secondary">
              <input v-model="form.active" type="checkbox" class="accent-brand-500" />
              启用账号
            </label>
          </div>

          <div v-if="dialogError" class="mt-3 text-xs text-danger">{{ dialogError }}</div>

          <div class="flex justify-end gap-3 mt-5">
            <button type="button" class="btn-secondary" @click="closeDialog">取消</button>
            <button type="button" class="btn-primary" :disabled="saving" @click="saveUser">
              {{ saving ? '保存中...' : '保存' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import { authApi } from '@/api/auth'
import type { AuthUser, UserRole } from '@/types'

const ROLE_LABELS: Record<UserRole, string> = {
  admin: '管理员',
  director: '导演',
  artist: '制作人员',
  asset_artist: '美术',
  producer: '制片人',
  boss: '老板',
}

const users = ref<AuthUser[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const dialogError = ref('')
const showCreate = ref(false)
const editing = ref<AuthUser | null>(null)
const form = reactive({
  name: '',
  username: '',
  password: '',
  role: 'artist' as UserRole,
  active: true,
})

function roleClass(role: UserRole) {
  if (role === 'admin') return 'bg-brand-50 text-brand-400 border border-brand-500/20'
  if (role === 'director') return 'bg-warning/10 text-warning border border-warning/20'
  if (role === 'asset_artist') return 'bg-success/10 text-success border border-success/20'
  if (role === 'producer' || role === 'boss') return 'bg-bg-elevated text-ink-primary border border-line'
  return 'bg-bg-elevated text-ink-secondary border border-line'
}

function resetForm() {
  form.name = ''
  form.username = ''
  form.password = ''
  form.role = 'artist'
  form.active = true
  dialogError.value = ''
}

function openCreateDialog() {
  editing.value = null
  resetForm()
  showCreate.value = true
}

async function loadUsers() {
  loading.value = true
  error.value = ''
  try {
    users.value = await authApi.listUsers()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载用户失败'
  } finally {
    loading.value = false
  }
}

function startEdit(user: AuthUser) {
  editing.value = user
  form.name = user.name
  form.username = user.username
  form.password = ''
  form.role = user.role
  form.active = user.active
}

function closeDialog() {
  showCreate.value = false
  editing.value = null
  resetForm()
}

async function saveUser() {
  if (!form.name.trim() || !form.username.trim()) {
    dialogError.value = '姓名和账号必须填写'
    return
  }
  if (!editing.value && !form.password) {
    dialogError.value = '新增用户必须填写密码'
    return
  }
  saving.value = true
  dialogError.value = ''
  try {
    if (editing.value) {
      await authApi.updateUser(editing.value.id, {
        name: form.name.trim(),
        username: form.username.trim(),
        password: form.password || undefined,
        role: form.role,
        active: form.active,
      })
    } else {
      await authApi.createUser({
        name: form.name.trim(),
        username: form.username.trim(),
        password: form.password,
        role: form.role,
        active: form.active,
      })
    }
    closeDialog()
    await loadUsers()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '保存失败'
  } finally {
    saving.value = false
  }
}

onMounted(loadUsers)
</script>
