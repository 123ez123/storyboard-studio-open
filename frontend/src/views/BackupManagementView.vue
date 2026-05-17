<template>
  <div class="min-h-screen pt-11">
    <AppHeader title="数据备份" />

    <main class="px-6 py-6 max-w-7xl mx-auto space-y-5">
      <section class="card p-5">
        <div class="flex flex-wrap items-start justify-between gap-4 mb-5">
          <div>
            <h2 class="font-semibold text-ink-primary">恢复点</h2>
            <p class="text-sm text-ink-muted mt-1">自动保存项目结构数据和用户数据库，恢复前会再保存一次当前状态。</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button class="btn-secondary text-sm" :disabled="loading" @click="loadBackups">
              {{ loading ? '刷新中...' : '刷新' }}
            </button>
            <button class="btn-primary text-sm" :disabled="creating" @click="createManualBackup">
              {{ creating ? '创建中...' : '手动创建恢复点' }}
            </button>
          </div>
        </div>

        <div class="grid gap-3 md:grid-cols-[1fr_180px]">
          <div>
            <label class="label">项目 ID 筛选</label>
            <input
              v-model="filters.projectId"
              class="input"
              placeholder="不填则显示全部项目和用户数据库备份"
              @keyup.enter="loadBackups"
            >
          </div>
          <div class="flex items-end">
            <button class="btn-secondary w-full" @click="loadBackups">查询</button>
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-4 mt-5">
          <div class="rounded-lg border border-line bg-bg-elevated p-3">
            <div class="text-xs text-ink-muted">当前显示</div>
            <div class="mt-1 text-xl font-semibold text-ink-primary">{{ backups.length }}</div>
          </div>
          <div class="rounded-lg border border-line bg-bg-elevated p-3">
            <div class="text-xs text-ink-muted">项目恢复点</div>
            <div class="mt-1 text-xl font-semibold text-ink-primary">{{ projectBackupCount }}</div>
          </div>
          <div class="rounded-lg border border-line bg-bg-elevated p-3">
            <div class="text-xs text-ink-muted">用户库备份</div>
            <div class="mt-1 text-xl font-semibold text-ink-primary">{{ authBackupCount }}</div>
          </div>
          <div class="rounded-lg border border-warning/25 bg-warning-bg p-3">
            <div class="text-xs text-warning/80">恢复前保护</div>
            <div class="mt-1 text-xl font-semibold text-warning">{{ safetyBackupCount }}</div>
          </div>
        </div>
      </section>

      <section class="card overflow-hidden">
        <div v-if="loading" class="py-16 flex justify-center">
          <div class="w-7 h-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
        </div>

        <div v-else-if="backups.length === 0" class="py-16 text-center">
          <p class="text-ink-secondary font-medium">暂无恢复点</p>
          <p class="text-sm text-ink-muted mt-1">执行删除、审核、分配、提交分镜表格等关键操作后会自动生成。</p>
        </div>

        <div v-else class="divide-y divide-line">
          <article
            v-for="backup in backups"
            :key="backup.id"
            class="p-4 hover:bg-bg-elevated/60 transition-colors"
          >
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2 mb-2">
                  <span class="rounded-full px-2 py-0.5 text-xs border border-line bg-bg-elevated text-ink-secondary">
                    {{ reasonLabel(backup.reason) }}
                  </span>
                  <span v-if="backup.includes_project" class="rounded-full px-2 py-0.5 text-xs border border-brand-500/20 bg-brand-50 text-brand-400">
                    项目数据
                  </span>
                  <span v-if="backup.includes_auth" class="rounded-full px-2 py-0.5 text-xs border border-warning/20 bg-warning/10 text-warning">
                    用户库
                  </span>
                  <span class="text-xs text-ink-muted">{{ formatTime(backup.created_at) }}</span>
                </div>
                <h3 class="text-sm font-medium text-ink-primary">{{ backup.note }}</h3>
                <p class="mt-1 text-xs text-ink-muted font-mono break-all">{{ backup.id }}</p>
              </div>

              <button
                class="btn-secondary text-xs px-3 py-1.5"
                :disabled="restoringId === backup.id || !backup.restorable"
                @click="restoreBackup(backup)"
              >
                {{ restoringId === backup.id ? '恢复中...' : '恢复' }}
              </button>
            </div>

            <div class="mt-3 grid gap-2 md:grid-cols-4 text-xs text-ink-muted">
              <div class="rounded-lg border border-line bg-bg-elevated p-2">
                <span>项目</span>
                <p class="mt-1 text-ink-secondary truncate">{{ backup.project_title || backup.project_id || '全局' }}</p>
              </div>
              <div class="rounded-lg border border-line bg-bg-elevated p-2">
                <span>操作人</span>
                <p class="mt-1 text-ink-secondary truncate">{{ backup.user_name || '系统' }}</p>
              </div>
              <div class="rounded-lg border border-line bg-bg-elevated p-2">
                <span>项目 ID</span>
                <p class="mt-1 font-mono text-ink-secondary truncate">{{ backup.project_id || '-' }}</p>
              </div>
              <div class="rounded-lg border border-line bg-bg-elevated p-2">
                <span>可恢复</span>
                <p class="mt-1" :class="backup.restorable ? 'text-success' : 'text-danger'">
                  {{ backup.restorable ? '是' : '否' }}
                </p>
              </div>
            </div>
          </article>
        </div>

        <div v-if="message" class="px-5 py-3 border-t border-line text-sm text-success">{{ message }}</div>
        <div v-if="error" class="px-5 py-3 border-t border-line text-sm text-danger">{{ error }}</div>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import { backupsApi } from '@/api/backups'
import type { BackupMeta, BackupReason } from '@/types'

const backups = ref<BackupMeta[]>([])
const loading = ref(false)
const creating = ref(false)
const restoringId = ref('')
const error = ref('')
const message = ref('')
const filters = reactive({
  projectId: '',
})

const projectBackupCount = computed(() => backups.value.filter((item) => item.includes_project).length)
const authBackupCount = computed(() => backups.value.filter((item) => item.includes_auth).length)
const safetyBackupCount = computed(() => backups.value.filter((item) => item.reason === 'before_restore').length)

const REASON_LABELS: Record<BackupReason, string> = {
  manual: '手动备份',
  before_restore: '恢复前保护',
  project_update: '项目更新',
  project_delete: '项目删除',
  shot_create: '新建镜头',
  shot_delete: '删除镜头',
  shot_reorder: '镜头排序',
  shot_table_commit: '提交分镜表格',
  shot_assignment: '任务分配',
  shot_review: '导演审核',
  user_management: '用户管理',
}

function reasonLabel(reason: BackupReason) {
  return REASON_LABELS[reason] ?? reason
}

function formatTime(value: string) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

async function loadBackups() {
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    backups.value = await backupsApi.list({
      limit: 300,
      projectId: filters.projectId.trim() || undefined,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载恢复点失败'
  } finally {
    loading.value = false
  }
}

async function createManualBackup() {
  creating.value = true
  error.value = ''
  message.value = ''
  try {
    await backupsApi.create({
      project_id: filters.projectId.trim() || undefined,
      note: filters.projectId.trim() ? '管理员手动创建项目恢复点' : '管理员手动创建全局恢复点',
    })
    message.value = '恢复点已创建'
    await loadBackups()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '创建恢复点失败'
  } finally {
    creating.value = false
  }
}

async function restoreBackup(backup: BackupMeta) {
  const ok = window.confirm(`确定恢复这个恢复点吗？\n\n${backup.note}\n${formatTime(backup.created_at)}\n\n恢复前系统会自动保存当前状态。`)
  if (!ok) return
  restoringId.value = backup.id
  error.value = ''
  message.value = ''
  try {
    const result = await backupsApi.restore(backup.id)
    message.value = `恢复完成，恢复前状态已保存为：${result.safety_backup.id}`
    await loadBackups()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '恢复失败'
  } finally {
    restoringId.value = ''
  }
}

onMounted(loadBackups)
</script>
