<template>
  <div class="min-h-screen pt-11 dot-grid flex ml-12">
    <!-- 左侧可折叠资产抽屉 -->
    <div
      class="shrink-0 border-r border-line bg-bg-panel/50 backdrop-blur transition-all duration-300 overflow-hidden"
      :class="showAssets ? 'w-72' : 'w-0'"
    >
      <div v-show="showAssets" class="sticky top-14 p-2 w-72 space-y-3">
        <AssetLibrary />
        <TaskTray />
        <LogPanel />
      </div>
    </div>

    <!-- 右侧主内容 -->
    <div class="flex-1 min-w-0">
      <AppHeader :title="store.currentProject?.title">
      <template #actions>
        <TogglePromptBar />
        <button
          class="btn-secondary flex items-center gap-1.5 text-xs px-3 py-1.5"
          :disabled="syncingAssets || store.parsingScript"
          @click="handleSyncAssets"
        >
          <svg v-if="syncingAssets" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          <svg v-else class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
          </svg>
          <span>{{ syncingAssets ? '同步中...' : '同步资产' }}</span>
        </button>
        <button
          v-if="store.orderedShots.length > 0"
          class="btn-primary flex items-center gap-1.5 text-xs px-3 py-1.5"
          :disabled="store.batchGenerating || store.parsingScript"
          @click="handleBatchGenerate"
        >
          <svg v-if="store.batchGenerating" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          <svg v-else class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>
          </svg>
          <span v-if="store.batchGenerating">提交中...</span>
          <span v-else-if="store.batchTotal > 0">{{ store.batchProgress }}/{{ store.batchTotal }}</span>
          <span v-else>批量生成分镜</span>
        </button>
        <button class="btn-secondary text-xs px-3 py-1.5" @click="handleAddShot(null)" :disabled="!!addingAfter">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 4v16m-8-8h16"/>
          </svg>
          新建镜头
        </button>
      </template>
    </AppHeader>

    <main class="max-w-[1800px] mx-auto px-6 py-5 space-y-5">
      <!-- 加载 -->
      <div v-if="store.loadingProject" class="flex justify-center py-20">
        <div class="w-6 h-6 rounded-full border-2 border-brand-500 border-t-transparent animate-spin"/>
      </div>

      <template v-else-if="store.currentProject">
        <!-- 剧本输入 -->
        <ScriptInput />

        <!-- 解析中 -->
        <div v-if="store.parsingScript"
             class="flex items-center gap-2.5 px-4 py-2.5 bg-brand-50 border border-brand-500/30 rounded-lg text-sm text-brand-400">
          <div class="w-4 h-4 rounded-full border-2 border-brand-400 border-t-transparent animate-spin flex-shrink-0"/>
          正在解析剧本并生成分镜，请稍候...
        </div>

        <!-- 提交分镜表中 -->
        <div v-if="store.committingShotTable"
             class="flex items-center gap-2.5 px-4 py-2.5 bg-brand-50 border border-brand-500/30 rounded-lg text-sm text-brand-400">
          <div class="w-4 h-4 rounded-full border-2 border-brand-400 border-t-transparent animate-spin flex-shrink-0"/>
          正在生成分镜卡片，请稍候...
        </div>

        <div v-if="error"
             class="px-4 py-2.5 bg-danger-bg border border-danger/30 rounded-lg text-sm text-danger whitespace-pre-line">
          {{ error }}
          <button class="ml-2 underline opacity-70 hover:opacity-100" @click="error=''">关闭</button>
        </div>

        <!-- 分镜表格（草稿模式 - 强制显示，不可切换） -->
        <div v-if="store.hasShotTableDraft && !store.tableCommitted" class="mb-6">
          <ShotTableEditor
            :rows="store.shotTableDraft ?? []"
            :characters="store.effectiveCharacters"
            :scenes="store.effectiveScenes"
            :props="store.effectiveProps"
            @commit="handleCommitTable"
            @discard="store.setShotTableDraft(null)"
          />
        </div>

        <!-- 分镜表格视图（已提交，侧边栏切换） -->
        <div v-else-if="store.storyboardViewMode === 'table' && store.hasShotTableDraft" class="space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-base font-semibold text-ink-primary">分镜表格</h2>
              <p class="text-xs text-ink-muted mt-0.5">已提交确认，只读查阅</p>
            </div>
          </div>
          <ShotTableEditor
            :rows="store.shotTableDraft ?? []"
            :characters="store.effectiveCharacters"
            :scenes="store.effectiveScenes"
            :props="store.effectiveProps"
            readonly
          />
        </div>

        <!-- 分镜表格视图（已提交但无表格数据） -->
        <div v-else-if="store.storyboardViewMode === 'table'"
             class="flex flex-col items-center justify-center py-24 text-center">
          <div class="w-16 h-16 rounded-2xl bg-bg-card border border-line flex items-center justify-center mb-4">
            <svg class="w-7 h-7 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"
                d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/>
            </svg>
          </div>
          <p class="text-ink-secondary font-medium mb-1">暂无分镜表格</p>
          <p class="text-sm text-ink-muted">展开上方剧本面板解析生成分镜表格</p>
        </div>

        <!-- 故事板视图 -->
        <template v-else>
          <div v-if="store.orderedShots.length === 0"
               class="flex flex-col items-center justify-center py-24 text-center">
            <div class="w-16 h-16 rounded-2xl bg-bg-card border border-line flex items-center justify-center mb-4">
              <svg class="w-7 h-7 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.5"/>
                <path stroke-linecap="round" stroke-width="1.5" d="M3 9h18M9 21V9"/>
              </svg>
            </div>
            <p class="text-ink-secondary font-medium mb-1">还没有分镜</p>
            <p class="text-sm text-ink-muted mb-4">展开上方剧本面板解析，或手动添加</p>
            <button class="btn-primary" @click="handleAddShot(null)">添加第一个镜头</button>
          </div>

          <div v-else
               class="grid gap-5"
               style="grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));">
            <div
              v-for="(shot, i) in store.orderedShots"
              :key="shot.id"
              class="relative group/wrap"
            >
              <ShotCard
                :shot="shot"
                :index="i"
                @delete="deletingShot = shot.id"
                @preview="openPreview(shot.id)"
                @approve="handleDirectorApprove(shot)"
                @requestChanges="handleRequestChanges(shot)"
              />
              <!-- "+" 按钮在卡片外层，不受 overflow-hidden 裁剪 -->
              <button
                class="absolute -right-3 top-1/4 z-20
                       w-6 h-6 rounded-full bg-bg-panel border border-brand-500 text-brand-400
                       flex items-center justify-center
                       opacity-0 group-hover/wrap:opacity-100
                       hover:bg-brand-500 hover:text-white hover:shadow-glow-sm
                       transition-all duration-150"
                @click="handleAddShot(shot.id)"
                title="在此之后插入镜头"
              >
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 4v16m-8-8h16"/>
                </svg>
              </button>
            </div>
          </div>
        </template>
      </template>

      <div v-else class="flex flex-col items-center justify-center py-24">
        <p class="text-ink-secondary mb-4">项目不存在</p>
        <router-link to="/" class="btn-primary">返回列表</router-link>
      </div>
    </main>

    </div>

    <Transition name="fade">
      <div
        v-if="viewerOpen && activePreviewShot && activePreviewUrl"
        class="fixed inset-0 z-[120] bg-black/90 backdrop-blur-sm"
        @click.self="closePreview"
      >
        <button
          class="absolute top-5 right-5 z-10 w-10 h-10 rounded-full bg-white/10 text-white/80 flex items-center justify-center hover:bg-white/20 hover:text-white transition-colors"
          @click="closePreview"
          title="关闭"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>

        <button
          class="absolute left-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center transition-colors"
          :class="canPreviewPrev ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canPreviewPrev"
          @click="previewPrev"
          title="上一张"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>

        <button
          class="absolute right-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center transition-colors"
          :class="canPreviewNext ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canPreviewNext"
          @click="previewNext"
          title="下一张"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
          </svg>
        </button>

        <div class="absolute left-1/2 top-5 -translate-x-1/2 z-10 px-4 py-2 rounded-full bg-black/40 text-white/90 text-sm backdrop-blur-sm border border-white/10 max-w-[min(90vw,720px)]">
          <div class="font-mono text-xs text-white/60 mb-0.5">
            {{ String(activePreviewIndex + 1).padStart(3, '0') }} / {{ previewShots.length }}
          </div>
          <div class="truncate">
            {{ activePreviewShot.description || '未命名镜头' }}
          </div>
        </div>

        <div class="h-full w-full flex items-center justify-center px-16 py-20">
          <img
            :src="activePreviewUrl"
            :alt="activePreviewShot.description || `镜头 ${activePreviewIndex + 1}`"
            class="max-w-full max-h-full object-contain rounded-xl shadow-2xl"
          >
        </div>
      </div>
    </Transition>

    <!-- 批量生成资产预检弹窗 -->
    <Transition name="fade">
      <div
        v-if="precheckDialog"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="precheckDialog = null"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-lg p-6">
          <h3 class="font-semibold text-ink-primary mb-2">批量生成确认</h3>
          <p class="text-sm text-ink-secondary mb-4">
            共 <span class="font-medium text-ink-primary">{{ precheckDialog.total }}</span> 个待生成镜头
          </p>

          <div v-if="precheckDialog.bound.length > 0" class="mb-3">
            <div class="flex items-center gap-1.5 mb-2">
              <span class="w-2 h-2 rounded-full bg-success" />
              <span class="text-xs font-medium text-ink-primary">
                已绑定资产 · {{ precheckDialog.bound.length }} 个镜头
              </span>
            </div>
            <div class="max-h-32 overflow-y-auto space-y-1 rounded bg-bg-elevated border border-line p-2">
              <div v-for="shot in precheckDialog.bound" :key="shot.id" class="text-xs text-ink-secondary flex items-center gap-2">
                <span class="text-ink-muted font-mono flex-shrink-0">#{{ orderedShotIndex(shot.id) }}</span>
                <span class="truncate">{{ shot.description || '未命名镜头' }}</span>
                <span class="text-[10px] text-ink-muted flex-shrink-0">{{ store.checkShotBindings(shot).details.join('、') }}</span>
              </div>
            </div>
          </div>

          <div v-if="precheckDialog.unbound.length > 0" class="mb-4">
            <div class="flex items-center gap-1.5 mb-2">
              <span class="w-2 h-2 rounded-full bg-warning" />
              <span class="text-xs font-medium text-ink-primary">
                未绑定资产 · {{ precheckDialog.unbound.length }} 个镜头
              </span>
            </div>
            <div class="max-h-32 overflow-y-auto space-y-1 rounded bg-warning-bg border border-warning/30 p-2">
              <div v-for="shot in precheckDialog.unbound" :key="shot.id" class="text-xs text-ink-secondary flex items-center gap-2">
                <span class="text-ink-muted font-mono flex-shrink-0">#{{ orderedShotIndex(shot.id) }}</span>
                <span class="truncate">{{ shot.description || '未命名镜头' }}</span>
                <span class="text-[10px] text-warning flex-shrink-0">无资产绑定</span>
              </div>
            </div>
            <p class="mt-2 text-xs text-warning">未绑定资产的镜头生成效果可能偏离预期，建议先为镜头关联场景、人物或道具。</p>
          </div>

          <div class="flex gap-3 justify-end">
            <button class="btn-secondary" @click="precheckDialog = null">返回修改</button>
            <button class="btn-primary" @click="confirmBatchGenerate">继续生成</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 删除确认 -->
    <Transition name="fade">
      <div v-if="deletingShot"
           class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
           @click.self="deletingShot = null">
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-sm">
          <h3 class="font-semibold text-ink-primary mb-2">删除镜头</h3>
          <p class="text-sm text-ink-secondary mb-5">确认删除？文件夹中的图片仍会保留。</p>
          <div class="flex gap-3 justify-end">
            <button class="btn-secondary" @click="deletingShot = null">取消</button>
            <button class="btn-danger" @click="confirmDelete">确认删除</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 自定义镜头号：当前后两个镜头编号之间没有空位时使用 -->
    <Transition name="fade">
      <div
        v-if="customCodeDialog"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="customCodeDialog = null"
      >
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-sm">
          <h3 class="font-semibold text-ink-primary mb-2">自定义镜头号</h3>
          <p class="text-sm text-ink-secondary mb-4">
            当前两个镜头编号之间没有可用编号，请输入一个不重复的镜头号。
          </p>
          <div class="space-y-2">
            <label class="label">镜头号</label>
            <input
              v-model="customShotCode"
              class="input"
              placeholder="例如 0010_1"
              autofocus
              @keyup.enter="confirmCustomShotCode"
            >
            <p class="text-xs text-ink-muted">建议使用数字、英文、下划线或短横线。</p>
          </div>
          <div class="flex gap-3 justify-end mt-5">
            <button class="btn-secondary" @click="customCodeDialog = null">取消</button>
            <button class="btn-primary" :disabled="!customShotCode.trim() || !!addingAfter" @click="confirmCustomShotCode">
              创建镜头
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppHeader from '@/components/layout/AppHeader.vue'
import AssetLibrary from '@/components/shot-edit/AssetLibrary.vue'
import TaskTray from '@/components/common/TaskTray.vue'
import LogPanel from '@/components/common/LogPanel.vue'
import ScriptInput from '@/components/storyboard/ScriptInput.vue'
import ShotTableEditor from '@/components/storyboard/ShotTableEditor.vue'
import ShotCard from '@/components/storyboard/ShotCard.vue'
import TogglePromptBar from '@/components/storyboard/TogglePromptBar.vue'
import { useProjectStore } from '@/stores/projectStore'
import { useProjectSync } from '@/composables/useProjectSync'
import { assetsApi } from '@/api/assets'
import type { Shot, ShotTableRow } from '@/types'

const route = useRoute()
const store = useProjectStore()
const projectId = computed(() => String(route.params.id ?? ''))

useProjectSync(projectId.value)

const showAssets = ref(false)
const syncingAssets = ref(false)
const error = ref('')
const deletingShot = ref<string | null>(null)
const addingAfter = ref<string | null | false>(false)
const customCodeDialog = ref<{ afterShotId: string | null } | null>(null)
const customShotCode = ref('')
const precheckDialog = ref<{ total: number; bound: Shot[]; unbound: Shot[] } | null>(null)
const viewerOpen = ref(false)
const activePreviewShotId = ref<string | null>(null)

const previewShots = computed(() => store.orderedShots.filter((shot) => {
  const current = store.getCurrentVersion(shot)
  if (!current) return false
  if ((current.media_type ?? 'image') !== 'image') return false
  return !!store.getCurrentImageUrl(shot)
}))

const activePreviewIndex = computed(() => {
  if (!activePreviewShotId.value) return -1
  return previewShots.value.findIndex((shot) => shot.id === activePreviewShotId.value)
})

const activePreviewShot = computed(() => {
  const index = activePreviewIndex.value
  return index >= 0 ? previewShots.value[index] : null
})

const activePreviewUrl = computed(() => (
  activePreviewShot.value ? store.getCurrentImageUrl(activePreviewShot.value) : null
))

const canPreviewPrev = computed(() => activePreviewIndex.value > 0)
const canPreviewNext = computed(() => activePreviewIndex.value >= 0 && activePreviewIndex.value < previewShots.value.length - 1)

watch(previewShots, (shots) => {
  if (!viewerOpen.value) return
  if (!shots.length) {
    closePreview()
    return
  }
  if (activePreviewShotId.value && shots.some((shot) => shot.id === activePreviewShotId.value)) {
    return
  }
  activePreviewShotId.value = shots[0]?.id ?? null
})

watch(viewerOpen, (open) => {
  if (open) {
    window.addEventListener('keydown', handleViewerKeydown)
  } else {
    window.removeEventListener('keydown', handleViewerKeydown)
  }
})

function orderedShotIndex(shotId: string) {
  const shot = store.shots.find((item) => item.id === shotId)
  if (shot?.shot_code) return shot.shot_code
  if (!store.currentProject) return '-'
  const idx = store.currentProject.shot_order.indexOf(shotId)
  return idx >= 0 ? String(idx + 1).padStart(3, '0') : '-'
}

function openPreview(shotId: string) {
  const exists = previewShots.value.find((shot) => shot.id === shotId)
  if (!exists) return
  activePreviewShotId.value = shotId
  viewerOpen.value = true
}

function closePreview() {
  viewerOpen.value = false
  activePreviewShotId.value = null
}

function previewPrev() {
  if (!canPreviewPrev.value) return
  activePreviewShotId.value = previewShots.value[activePreviewIndex.value - 1]?.id ?? null
}

function previewNext() {
  if (!canPreviewNext.value) return
  activePreviewShotId.value = previewShots.value[activePreviewIndex.value + 1]?.id ?? null
}

function handleViewerKeydown(event: KeyboardEvent) {
  if (!viewerOpen.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closePreview()
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    previewPrev()
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    previewNext()
  }
}

function onToggleAssetPanel() {
  showAssets.value = !showAssets.value
}

onMounted(async () => {
  await store.fetchProject(projectId.value)
  window.addEventListener('toggle-asset-panel', onToggleAssetPanel)
})

onBeforeUnmount(() => {
  window.removeEventListener('toggle-asset-panel', onToggleAssetPanel)
  window.removeEventListener('keydown', handleViewerKeydown)
})

async function handleSyncAssets() {
  syncingAssets.value = true
  error.value = ''
  try {
    const result = await assetsApi.sync()
    await store.fetchProject(projectId.value)
    if (result.imported > 0) {
      error.value = `同步完成：导入 ${result.imported} 个资产，匹配到 ${result.matchedEntities.length} 个实体。`
    } else {
      error.value = '未找到新的匹配资产。'
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '同步资产失败'
  } finally {
    syncingAssets.value = false
  }
}

async function doBatchGenerate() {
  const result = await store.batchGenerateImages()
  if (result.length > 0 && result[0]?.includes('：')) {
    error.value = `以下镜头提交失败：\n${result.join('\n')}`
  }
}

async function handleBatchGenerate() {
  error.value = ''
  const result = store.precheckBatchGenerate()
  if (result.total === 0) {
    error.value = '没有待生成的镜头'
    return
  }
  if (result.unbound.length > 0) {
    precheckDialog.value = result
    return
  }
  await doBatchGenerate()
}

async function confirmBatchGenerate() {
  precheckDialog.value = null
  await doBatchGenerate()
}

async function handleAddShot(afterShotId: string | null) {
  addingAfter.value = afterShotId
  try {
    await store.addShot(afterShotId)
  } catch (err) {
    const apiError = err as { response?: { data?: { error?: string; message?: string } } }
    if (apiError.response?.data?.error === 'NO_SHOT_CODE_GAP') {
      customCodeDialog.value = { afterShotId }
      customShotCode.value = suggestCustomShotCode(afterShotId)
      return
    }
    error.value = apiError.response?.data?.message ?? (err instanceof Error ? err.message : '添加失败')
  } finally {
    addingAfter.value = false
  }
}

function suggestCustomShotCode(afterShotId: string | null) {
  const shot = store.shots.find((item) => item.id === afterShotId)
  return shot?.shot_code ? `${shot.shot_code}_1` : '0010_1'
}

async function confirmCustomShotCode() {
  if (!customCodeDialog.value || !customShotCode.value.trim()) return
  addingAfter.value = customCodeDialog.value.afterShotId
  try {
    await store.addShot(customCodeDialog.value.afterShotId, customShotCode.value.trim())
    customCodeDialog.value = null
    customShotCode.value = ''
  } catch (err) {
    const apiError = err as { response?: { data?: { message?: string } } }
    error.value = apiError.response?.data?.message ?? (err instanceof Error ? err.message : '添加失败')
  } finally {
    addingAfter.value = false
  }
}

async function confirmDelete() {
  if (!deletingShot.value) return
  try {
    await store.deleteShot(deletingShot.value)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败'
  } finally {
    deletingShot.value = null
  }
}

async function handleCommitTable(rows: ShotTableRow[]) {
  error.value = ''
  try {
    await store.commitShotTable(rows)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '提交失败'
  }
}

async function handleDirectorApprove(shot: Shot) {
  error.value = ''
  if (shot.current_version <= 0) {
    error.value = '这个镜头还没有可审核的版本'
    return
  }
  try {
    await store.approveVersion(shot.id, shot.current_version)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导演确认失败'
  }
}

async function handleRequestChanges(shot: Shot) {
  error.value = ''
  try {
    await store.updateShot(shot.id, {
      approved_version: 0,
      review_status: 'changes_requested',
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '退回修改失败'
  }
}
</script>
