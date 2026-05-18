<template>
  <div class="min-h-screen pt-11">
    <AppHeader title="运行日志" />

    <main class="px-6 py-6 max-w-7xl mx-auto space-y-5">
      <section class="card p-5">
        <div class="flex flex-wrap items-start justify-between gap-4 mb-5">
          <div>
            <h2 class="font-semibold text-ink-primary">管理员运行日志</h2>
            <p class="text-sm text-ink-muted mt-1">记录登录、用户管理、镜头操作、生成任务、审核和错误信息。</p>
          </div>
          <button class="btn-secondary text-sm" :disabled="loading" @click="loadLogs">
            {{ loading ? '刷新中...' : '刷新日志' }}
          </button>
        </div>

        <div class="grid gap-3 md:grid-cols-[160px_180px_1fr]">
          <div>
            <label class="label">级别</label>
            <select v-model="filters.level" class="input" @change="loadLogs">
              <option value="all">全部级别</option>
              <option value="error">错误</option>
              <option value="warn">警告</option>
              <option value="info">信息</option>
            </select>
          </div>
          <div>
            <label class="label">类型</label>
            <select v-model="filters.category" class="input" @change="loadLogs">
              <option value="all">全部类型</option>
              <option v-for="item in categoryOptions" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select>
          </div>
          <div>
            <label class="label">搜索</label>
            <div class="flex gap-2">
              <input
                v-model="filters.q"
                class="input"
                placeholder="搜索用户、镜头、任务、错误关键词"
                @keyup.enter="loadLogs"
              >
              <button class="btn-secondary px-4" @click="loadLogs">查询</button>
            </div>
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-4 mt-5">
          <div class="rounded-lg border border-line bg-bg-elevated p-3">
            <div class="text-xs text-ink-muted">当前显示</div>
            <div class="mt-1 text-xl font-semibold text-ink-primary">{{ logs.length }}</div>
          </div>
          <div class="rounded-lg border border-danger/25 bg-danger-bg p-3">
            <div class="text-xs text-danger/80">错误</div>
            <div class="mt-1 text-xl font-semibold text-danger">{{ levelCounts.error }}</div>
          </div>
          <div class="rounded-lg border border-warning/25 bg-warning-bg p-3">
            <div class="text-xs text-warning/80">警告</div>
            <div class="mt-1 text-xl font-semibold text-warning">{{ levelCounts.warn }}</div>
          </div>
          <div class="rounded-lg border border-line bg-bg-elevated p-3">
            <div class="text-xs text-ink-muted">信息</div>
            <div class="mt-1 text-xl font-semibold text-ink-primary">{{ levelCounts.info }}</div>
          </div>
        </div>
      </section>

      <section class="card overflow-hidden">
        <div v-if="loading" class="py-16 flex justify-center">
          <div class="w-7 h-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
        </div>

        <div v-else-if="logs.length === 0" class="py-16 text-center">
          <p class="text-ink-secondary font-medium">暂无日志</p>
          <p class="text-sm text-ink-muted mt-1">当有人登录、生成、审核或报错后，这里会出现记录。</p>
        </div>

        <div v-else class="divide-y divide-line">
          <article
            v-for="log in logs"
            :key="log.id"
            class="p-4 hover:bg-bg-elevated/60 transition-colors"
          >
            <div class="flex flex-wrap items-center gap-2 mb-2">
              <span class="rounded-full px-2 py-0.5 text-xs border" :class="levelClass(log.level)">
                {{ levelLabel(log.level) }}
              </span>
              <span class="rounded-full px-2 py-0.5 text-xs border border-line bg-bg-elevated text-ink-secondary">
                {{ categoryLabel(log.category) }}
              </span>
              <span class="text-xs text-ink-muted">{{ formatTime(log.created_at) }}</span>
              <span v-if="log.user_name" class="text-xs text-ink-muted">
                {{ log.user_name }} · {{ roleLabel(log.user_role) }}
              </span>
            </div>

            <div class="grid gap-3 lg:grid-cols-[1fr_320px]">
              <div class="min-w-0">
                <h3 class="text-sm font-medium text-ink-primary">{{ log.message }}</h3>
                <p class="mt-1 text-sm text-ink-secondary">{{ log.cn_message }}</p>
                <pre
                  v-if="log.raw_error"
                  class="mt-2 max-h-28 overflow-auto rounded-lg border border-danger/20 bg-danger-bg p-2 text-xs text-danger whitespace-pre-wrap break-all"
                >{{ log.raw_error }}</pre>
              </div>

              <div class="rounded-lg border border-line bg-bg-elevated p-3 text-xs text-ink-muted space-y-1">
                <div class="flex justify-between gap-3">
                  <span>动作</span>
                  <span class="font-mono text-ink-secondary">{{ log.action }}</span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>结果</span>
                  <span :class="resultClass(log.result)">{{ resultLabel(log.result) }}</span>
                </div>
                <div v-if="log.project_id" class="flex justify-between gap-3">
                  <span>项目</span>
                  <span class="font-mono text-ink-secondary truncate">{{ log.project_id }}</span>
                </div>
                <div v-if="log.shot_id" class="flex justify-between gap-3">
                  <span>镜头</span>
                  <span class="font-mono text-ink-secondary truncate">{{ log.shot_id }}</span>
                </div>
                <div v-if="log.task_id" class="flex justify-between gap-3">
                  <span>任务</span>
                  <span class="font-mono text-ink-secondary truncate">{{ log.task_id }}</span>
                </div>
                <div v-if="log.url" class="flex justify-between gap-3">
                  <span>接口</span>
                  <span class="font-mono text-ink-secondary truncate">{{ log.method }} {{ log.url }}</span>
                </div>
              </div>
            </div>
          </article>
        </div>

        <div v-if="error" class="px-5 py-3 border-t border-line text-sm text-danger">{{ error }}</div>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import { systemLogsApi } from '@/api/systemLogs'
import type { SystemLogCategory, SystemLogLevel, SystemLogRecord, SystemLogResult, UserRole } from '@/types'

const categoryOptions: { value: SystemLogCategory; label: string }[] = [
  { value: 'auth', label: '登录' },
  { value: 'user', label: '用户' },
  { value: 'shot', label: '镜头' },
  { value: 'task', label: '任务' },
  { value: 'generation', label: '生成' },
  { value: 'review', label: '审核' },
  { value: 'permission', label: '权限' },
  { value: 'backup', label: '备份' },
  { value: 'asset', label: '资产' },
  { value: 'system', label: '系统' },
]

const logs = ref<SystemLogRecord[]>([])
const loading = ref(false)
const error = ref('')
const filters = reactive({
  level: 'all' as SystemLogLevel | 'all',
  category: 'all' as SystemLogCategory | 'all',
  q: '',
})

const levelCounts = computed(() => ({
  error: logs.value.filter((item) => item.level === 'error').length,
  warn: logs.value.filter((item) => item.level === 'warn').length,
  info: logs.value.filter((item) => item.level === 'info').length,
}))

function levelLabel(level: SystemLogLevel) {
  return level === 'error' ? '错误' : level === 'warn' ? '警告' : '信息'
}

function categoryLabel(category: SystemLogCategory) {
  return categoryOptions.find((item) => item.value === category)?.label ?? category
}

function roleLabel(role?: UserRole) {
  if (role === 'admin') return '管理员'
  if (role === 'director') return '导演'
  if (role === 'artist') return '制作人员'
  if (role === 'asset_artist') return '美术'
  return '未知角色'
}

function resultLabel(result: SystemLogResult) {
  if (result === 'success') return '成功'
  if (result === 'failed') return '失败'
  if (result === 'blocked') return '被阻止'
  return '进行中'
}

function levelClass(level: SystemLogLevel) {
  if (level === 'error') return 'border-danger/30 bg-danger-bg text-danger'
  if (level === 'warn') return 'border-warning/30 bg-warning-bg text-warning'
  return 'border-line bg-bg-elevated text-ink-secondary'
}

function resultClass(result: SystemLogResult) {
  if (result === 'success') return 'text-success'
  if (result === 'failed') return 'text-danger'
  if (result === 'blocked') return 'text-warning'
  return 'text-brand-400'
}

function formatTime(value: string) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

async function loadLogs() {
  loading.value = true
  error.value = ''
  try {
    logs.value = await systemLogsApi.list({
      limit: 300,
      level: filters.level,
      category: filters.category,
      q: filters.q.trim() || undefined,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载运行日志失败'
  } finally {
    loading.value = false
  }
}

onMounted(loadLogs)
</script>
