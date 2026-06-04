<template>
  <main class="min-h-screen flex items-center justify-center bg-bg-base dot-grid px-4">
    <div class="w-full max-w-sm card p-6">
      <div class="mb-5">
        <div class="w-10 h-10 rounded-xl bg-brand-gradient flex items-center justify-center mb-3">
          <span class="text-white font-bold text-sm">星</span>
        </div>
        <h1 class="text-xl font-semibold text-ink-primary">星卡梦AICG协作平台</h1>
        <p class="text-sm text-ink-muted mt-1">输入管理员分配的账号和密码</p>
      </div>

      <form class="space-y-4" @submit.prevent="handleLogin">
        <div>
          <label class="label">账号</label>
          <input v-model="username" class="input" autocomplete="username" autofocus placeholder="admin" />
        </div>
        <div>
          <label class="label">密码</label>
          <input v-model="password" type="password" class="input" autocomplete="current-password" placeholder="admin123" />
        </div>

        <div v-if="error" class="text-xs text-danger">{{ error }}</div>

        <button class="btn-primary w-full" :disabled="loading || !username.trim() || !password">
          {{ loading ? '登录中...' : '登录' }}
        </button>
      </form>

      <p class="mt-4 text-xs text-ink-muted leading-relaxed">
        测试阶段如果后端开启免登录，系统会自动以管理员身份进入，不需要停在这里。
      </p>
    </div>
  </main>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const username = ref('admin')
const password = ref('')
const loading = ref(false)
const error = ref('')

function redirectTarget() {
  const value = route.query.redirect
  return typeof value === 'string' && value.startsWith('/') ? value : '/'
}

async function handleLogin() {
  loading.value = true
  error.value = ''
  try {
    await auth.login(username.value.trim(), password.value)
    router.push(redirectTarget())
  } catch (err) {
    error.value = err instanceof Error ? err.message : '登录失败'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  const user = await auth.fetchMe()
  if (user) router.replace(redirectTarget())
})
</script>
