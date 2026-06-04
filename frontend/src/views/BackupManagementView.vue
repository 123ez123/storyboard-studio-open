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
                @click="openRestoreDialog(backup)"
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

    <Transition name="fade">
      <div
        v-if="restoreTarget"
        class="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="closeRestoreDialog"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-xl p-6">
          <div class="flex items-start justify-between gap-4 mb-5">
            <div>
              <h3 class="font-semibold text-ink-primary">确认恢复数据</h3>
              <p class="text-sm text-ink-muted mt-1">恢复会覆盖结构数据，请确认这是你想要回到的恢复点。</p>
            </div>
            <button class="modal-close" title="关闭" @click="closeRestoreDialog">×</button>
          </div>

          <div class="rounded-lg border border-warning/25 bg-warning-bg p-4 text-sm text-warning mb-4">
            恢复前系统会自动保存当前状态，生成一个新的“恢复前保护”恢复点。
          </div>

          <div class="grid gap-3 text-sm">
            <div class="rounded-lg border border-line bg-bg-elevated p-3">
              <div class="text-xs text-ink-muted">恢复项目</div>
              <div class="mt-1 text-ink-primary">{{ restoreTarget.project_title || restoreTarget.project_id || '全局用户数据' }}</div>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <div class="rounded-lg border border-line bg-bg-elevated p-3">
                <div class="text-xs text-ink-muted">恢复点时间</div>
                <div class="mt-1 text-ink-primary">{{ formatTime(restoreTarget.created_at) }}</div>
              </div>
              <div class="rounded-lg border border-line bg-bg-elevated p-3">
                <div class="text-xs text-ink-muted">恢复原因</div>
                <div class="mt-1 text-ink-primary">{{ reasonLabel(restoreTarget.reason) }}</div>
              </div>
            </div>
            <div class="rounded-lg border border-line bg-bg-elevated p-3">
              <div class="text-xs text-ink-muted">恢复说明</div>
              <div class="mt-1 text-ink-primary">{{ restoreTarget.note }}</div>
            </div>
          </div>

          <div class="grid gap-3 sm:grid-cols-2 mt-4">
            <div class="rounded-lg border border-success/25 bg-success/10 p-3">
              <div class="text-xs font-medium text-success mb-2">会覆盖</div>
              <ul class="space-y-1 text-sm text-ink-secondary">
                <li v-if="restoreTarget.includes_project">项目结构数据</li>
                <li v-if="restoreTarget.includes_project">镜头信息和审核状态</li>
                <li v-if="restoreTarget.includes_auth">用户账号数据库</li>
              </ul>
            </div>
            <div class="rounded-lg border border-line bg-bg-elevated p-3">
              <div class="text-xs font-medium text-ink-muted mb-2">不会覆盖</div>
              <ul class="space-y-1 text-sm text-ink-secondary">
                <li>图片文件本体</li>
                <li>视频文件本体</li>
                <li>素材库原始文件</li>
              </ul>
            </div>
          </div>

          <div class="mt-5">
            <label class="label">请输入“确认恢复”</label>
            <input
              v-model="restoreConfirmText"
              class="input"
              placeholder="确认恢复"
              @keyup.enter="confirmRestore"
            >
          </div>

          <div v-if="restoreError" class="mt-3 text-xs text-danger">{{ restoreError }}</div>

          <div class="flex justify-end gap-3 mt-5">
            <button class="btn-secondary" :disabled="Boolean(restoringId)" @click="closeRestoreDialog">取消</button>
            <button
              class="btn-primary"
              :disabled="restoreConfirmText.trim() !== RESTORE_CONFIRM_TEXT || Boolean(restoringId)"
              @click="confirmRestore"
            >
              {{ restoringId ? '恢复中...' : '确认恢复' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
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
const restoreTarget = ref<BackupMeta | null>(null)
const restoreConfirmText = ref('')
const restoreError = ref('')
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
  shot_version_delete: '删除镜头版本',
  shot_reorder: '镜头排序',
  shot_table_commit: '提交分镜表格',
  shot_assignment: '任务分配',
  shot_review: '导演审核',
  user_management: '用户管理',
}
const RESTORE_CONFIRM_TEXT = '确认恢复'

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

function openRestoreDialog(backup: BackupMeta) {
  restoreTarget.value = backup
  restoreConfirmText.value = ''
  restoreError.value = ''
  error.value = ''
  message.value = ''
}

function closeRestoreDialog() {
  if (restoringId.value) return
  restoreTarget.value = null
  restoreConfirmText.value = ''
  restoreError.value = ''
}

async function confirmRestore() {
  if (!restoreTarget.value) return
  if (restoreConfirmText.value.trim() !== RESTORE_CONFIRM_TEXT) {
    restoreError.value = '请输入“确认恢复”后再继续'
    return
  }
  const backup = restoreTarget.value
  restoringId.value = backup.id
  error.value = ''
  message.value = ''
  restoreError.value = ''
  try {
    const result = await backupsApi.restore(backup.id)
    message.value = `恢复完成，恢复前状态已保存为：${result.safety_backup.id}`
    restoreTarget.value = null
    restoreConfirmText.value = ''
    await loadBackups()
  } catch (err) {
    restoreError.value = err instanceof Error ? err.message : '恢复失败'
  } finally {
    restoringId.value = ''
  }
}

onMounted(loadBackups)
</script>

<style scoped>
.modal-close {
  @apply w-8 h-8 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink-primary hover:bg-bg-elevated transition-colors;
}
</style>
