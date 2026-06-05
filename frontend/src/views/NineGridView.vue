<template>
  <div class="h-full overflow-y-auto bg-bg-base">
    <main class="max-w-7xl mx-auto px-6 py-6 space-y-5">
      <section class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="text-xs text-ink-muted">项目工具</p>
          <h1 class="text-2xl font-semibold text-ink-primary">九宫格分镜</h1>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button class="btn-secondary text-sm" :disabled="loading" @click="loadBoard()">
            刷新
          </button>
          <button class="btn-secondary text-sm" :disabled="extracting || !project?.script?.trim()" @click="extractBoard">
            {{ extracting ? '拆分中...' : '生成九宫格草稿' }}
          </button>
          <button class="btn-secondary text-sm" :disabled="derivingFromSeedance" @click="extractFromSeedance">
            {{ derivingFromSeedance ? '转换中...' : '从 Seedance 生成九宫格草稿' }}
          </button>
          <button class="btn-primary text-sm" :disabled="batchGenerating || !board.groups.length" @click="generateBatch">
            {{ batchGenerating ? '提交中...' : '批量生成九宫格' }}
          </button>
        </div>
      </section>

      <section class="card p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div class="flex flex-wrap items-center gap-2">
          <span class="badge bg-bg-elevated text-ink-secondary border border-line">共 {{ board.groups.length }} 组</span>
          <span class="badge bg-bg-elevated text-ink-secondary border border-line">已生成 {{ generatedCount }} 组</span>
          <span class="badge bg-bg-elevated text-ink-secondary border border-line">自动绑定 {{ autoBoundCount }} 组</span>
        </div>
        <p class="text-xs text-ink-muted">
          这里是独立流程，只生成 3x3 九宫格图，不会改动普通分镜表和故事版卡片。
        </p>
      </section>

      <section v-if="error" class="rounded-lg border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger">
        {{ error }}
      </section>

      <section v-if="loading" class="card p-10 text-center text-ink-muted">
        正在读取九宫格数据...
      </section>

      <section v-else-if="!project?.script?.trim()" class="card p-10 text-center space-y-3">
        <p class="text-ink-primary font-medium">当前项目还没有剧本</p>
        <p class="text-sm text-ink-muted">先回到故事板页录入剧本，再生成九宫格草稿。</p>
        <router-link class="btn-primary" :to="`/project/${id}`">回到故事板</router-link>
      </section>

      <section v-else-if="!board.groups.length" class="card p-10 text-center space-y-3">
        <p class="text-ink-primary font-medium">还没有九宫格草稿</p>
        <p class="text-sm text-ink-muted">点击“生成九宫格草稿”，系统会按故事剪辑节拍拆出多组 3x3 分镜。</p>
      </section>

      <section v-else class="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <article v-for="group in board.groups" :key="group.id" class="card relative overflow-hidden">
          <div v-if="group.status === 'generating'" class="generation-glass">
            <div class="generation-pulse" />
            <p class="text-sm font-medium text-ink-primary">九宫格生成中</p>
            <p class="text-xs text-ink-muted">正在使用 RunningHub 生成图片，页面会静默刷新结果</p>
          </div>
          <div class="border-b border-line p-4 space-y-3">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="text-xs text-ink-muted">第 {{ group.index }} 组</p>
                <h2 class="text-lg font-semibold text-ink-primary truncate">{{ group.title }}</h2>
              </div>
              <span class="badge shrink-0" :class="statusClass(group.status)">
                {{ statusLabel(group.status) }}
              </span>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              <div>
                <p class="text-xs text-ink-muted mb-1">故事作用</p>
                <p class="text-ink-secondary leading-relaxed">{{ group.story_function || '未填写' }}</p>
              </div>
              <div>
                <p class="text-xs text-ink-muted mb-1">情绪推进</p>
                <p class="text-ink-secondary leading-relaxed">{{ group.emotion_arc || '未填写' }}</p>
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5 text-xs">
              <span v-for="name in mergedNames(group)" :key="name" class="rounded bg-bg-elevated border border-line px-2 py-1 text-ink-muted">
                {{ name }}
              </span>
              <span v-if="!mergedNames(group).length" class="text-ink-muted">暂无角色/场景/道具标签</span>
            </div>
          </div>

          <div v-if="latestImage(group)" class="group relative bg-bg-panel border-b border-line">
            <img :src="latestImage(group)?.public_url" class="w-full aspect-video object-contain bg-black" :alt="group.title">
            <button
              class="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white opacity-0 shadow-lg backdrop-blur transition hover:bg-black/75 group-hover:opacity-100"
              title="放大查看"
              @click="openPreview(latestImage(group)?.public_url, group.title)"
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M10.5 18a7.5 7.5 0 1 1 5.3-2.2L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                <path d="M10.5 7.5v6M7.5 10.5h6" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
            </button>
          </div>

          <div class="p-4 space-y-4">
            <div
              v-if="group.status !== 'generating'"
              class="rounded-lg border border-line bg-bg-panel/60"
            >
              <button
                class="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-ink-secondary hover:text-ink-primary"
                @click="toggleCells(group.id)"
              >
                <span>查看九宫格文字</span>
                <span class="text-xs text-ink-muted">{{ cellsOpenIds.has(group.id) ? '收起' : '展开' }}</span>
              </button>
              <div v-if="cellsOpenIds.has(group.id)" class="grid grid-cols-3 gap-2 border-t border-line p-3">
                <div
                  v-for="cell in group.cells"
                  :key="cell.index"
                  class="min-h-24 rounded-lg border border-line bg-bg-card p-2 text-xs leading-relaxed text-ink-secondary overflow-hidden"
                >
                  <p class="mb-1 font-medium text-ink-primary">{{ cell.index }}</p>
                  <p class="line-clamp-4">{{ cell.description || cell.prompt || '空格' }}</p>
                </div>
              </div>
            </div>

            <div
              v-if="group.status !== 'generating'"
              class="rounded-lg border border-line bg-bg-panel/60"
            >
              <button
                class="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-ink-secondary hover:text-ink-primary"
                @click="togglePrompt(group.id)"
              >
                <span>查看九宫格提示词</span>
                <span class="text-xs text-ink-muted">{{ promptOpenIds.has(group.id) ? '收起' : '展开' }}</span>
              </button>
              <textarea
                v-if="promptOpenIds.has(group.id)"
                class="textarea min-h-36 rounded-none border-x-0 border-b-0 bg-bg-card text-xs"
                :value="group.grid_prompt"
                @change="onPromptChange(group.id, $event)"
              />
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-xs" :class="group.asset_binding_status === 'auto' ? 'text-success' : 'text-ink-muted'">
                {{ group.asset_binding_note || '未检查资产绑定' }}
              </p>
              <div class="flex items-center gap-2">
                <a
                  v-if="latestImage(group)"
                  class="btn-secondary text-sm"
                  :href="latestImage(group)?.public_url"
                  :download="latestImage(group)?.filename"
                >
                  下载图片
                </a>
                <button class="btn-secondary text-sm" @click="copyPrompt(group.grid_prompt)">
                  复制提示词
                </button>
                <button class="btn-primary text-sm" :disabled="group.status === 'generating'" @click="generateOne(group.id)">
                  {{ group.status === 'generating' ? '生成中...' : '生成本组' }}
                </button>
              </div>
            </div>
            <p v-if="group.error" class="text-xs text-danger">{{ group.error }}</p>
          </div>
        </article>
      </section>
    </main>
    <ImagePreviewModal
      v-if="previewImage"
      :image-url="previewImage.url"
      :title="previewImage.title"
      @close="previewImage = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { projectsApi } from '@/api/projects'
import { nineGridApi } from '@/api/nineGrid'
import ImagePreviewModal from '@/components/common/ImagePreviewModal.vue'
import type { NineGridBoard, NineGridGroup, NineGridStatus, Project } from '@/types'

const props = defineProps<{ id: string }>()

const project = ref<Project | null>(null)
const board = ref<NineGridBoard>({
  project_id: props.id,
  source_script: '',
  groups: [],
  updated_at: '',
})
const loading = ref(false)
const extracting = ref(false)
const derivingFromSeedance = ref(false)
const batchGenerating = ref(false)
const error = ref('')
const previewImage = ref<{ url: string; title: string } | null>(null)
let refreshTimer: number | undefined

const generatedCount = computed(() => board.value.groups.filter((group) => group.versions.length > 0).length)
const autoBoundCount = computed(() => board.value.groups.filter((group) => group.asset_binding_status === 'auto').length)

function latestImage(group: NineGridGroup) {
  return group.versions[group.versions.length - 1]
}

function openPreview(url: string | undefined, title: string) {
  if (!url) return
  previewImage.value = { url, title }
}

function mergedNames(group: NineGridGroup) {
  return [...group.scene_names, ...group.character_names, ...group.prop_names].filter(Boolean).slice(0, 8)
}

function statusLabel(status: NineGridStatus) {
  if (status === 'generating') return '生成中'
  if (status === 'generated') return '已生成'
  if (status === 'failed') return '失败'
  return '草稿'
}

function statusClass(status: NineGridStatus) {
  if (status === 'generating') return 'bg-brand-50 text-brand-400'
  if (status === 'generated') return 'bg-success-bg text-success'
  if (status === 'failed') return 'bg-danger-bg text-danger'
  return 'bg-bg-elevated text-ink-secondary border border-line'
}

async function loadBoard(options: { silent?: boolean; project?: boolean } = {}) {
  const silent = options.silent ?? false
  const shouldLoadProject = options.project ?? !project.value
  if (!silent) {
    loading.value = true
    error.value = ''
  }
  try {
    if (shouldLoadProject) {
      const [projectData, boardData] = await Promise.all([
        projectsApi.get(props.id),
        nineGridApi.get(props.id),
      ])
      project.value = projectData
      board.value = boardData
    } else {
      board.value = await nineGridApi.get(props.id)
    }
  } catch (err) {
    if (!silent) {
      error.value = err instanceof Error ? err.message : '读取九宫格失败'
    } else {
      console.warn('九宫格后台刷新失败：', err)
    }
  } finally {
    if (!silent) loading.value = false
  }
}

async function extractBoard() {
  if (!project.value?.script?.trim()) return
  extracting.value = true
  error.value = ''
  try {
    board.value = await nineGridApi.extract(props.id, project.value.script)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '生成九宫格草稿失败'
  } finally {
    extracting.value = false
  }
}

async function extractFromSeedance() {
  derivingFromSeedance.value = true
  error.value = ''
  try {
    board.value = await nineGridApi.fromSeedance(props.id)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '从 Seedance 生成九宫格草稿失败'
  } finally {
    derivingFromSeedance.value = false
  }
}

async function generateOne(groupId: string) {
  error.value = ''
  try {
    closePrompt(groupId)
    closeCells(groupId)
    await nineGridApi.generateGroup(props.id, groupId, defaultGenerateOptions())
    await loadBoard({ silent: true, project: false })
    startPolling()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '提交九宫格生成失败'
  }
}

async function generateBatch() {
  batchGenerating.value = true
  error.value = ''
  try {
    promptOpenIds.value = new Set()
    cellsOpenIds.value = new Set()
    await nineGridApi.generateBatch(props.id, defaultGenerateOptions())
    await loadBoard({ silent: true, project: false })
    startPolling()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '批量生成九宫格失败'
  } finally {
    batchGenerating.value = false
  }
}

function defaultGenerateOptions() {
  return {
    model: 'rh-image-g-2',
    imageSize: '2k',
    aspectRatio: '16:9' as const,
    reference_mode: 'full' as const,
  }
}

async function updatePrompt(groupId: string, gridPrompt: string) {
  try {
    const group = await nineGridApi.updateGroup(props.id, groupId, { grid_prompt: gridPrompt })
    board.value.groups = board.value.groups.map((item) => item.id === group.id ? group : item)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存提示词失败'
  }
}

function onPromptChange(groupId: string, event: Event) {
  const target = event.target as HTMLTextAreaElement | null
  updatePrompt(groupId, target?.value ?? '')
}

const promptOpenIds = ref(new Set<string>())
const cellsOpenIds = ref(new Set<string>())

function togglePrompt(groupId: string) {
  const next = new Set(promptOpenIds.value)
  if (next.has(groupId)) next.delete(groupId)
  else next.add(groupId)
  promptOpenIds.value = next
}

function closePrompt(groupId: string) {
  const next = new Set(promptOpenIds.value)
  next.delete(groupId)
  promptOpenIds.value = next
}

function toggleCells(groupId: string) {
  const next = new Set(cellsOpenIds.value)
  if (next.has(groupId)) next.delete(groupId)
  else next.add(groupId)
  cellsOpenIds.value = next
}

function closeCells(groupId: string) {
  const next = new Set(cellsOpenIds.value)
  next.delete(groupId)
  cellsOpenIds.value = next
}

async function copyPrompt(prompt: string) {
  await navigator.clipboard.writeText(prompt)
}

function startPolling() {
  window.clearInterval(refreshTimer)
  refreshTimer = window.setInterval(async () => {
    await loadBoard({ silent: true, project: false })
    if (!board.value.groups.some((group) => group.status === 'generating')) {
      window.clearInterval(refreshTimer)
      refreshTimer = undefined
    }
  }, 3000)
}

onMounted(loadBoard)
onBeforeUnmount(() => window.clearInterval(refreshTimer))
</script>

<style scoped>
.generation-glass {
  @apply absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 border border-white/10 bg-bg-panel/55 text-center backdrop-blur-md;
}

.generation-pulse {
  @apply h-12 w-12 rounded-lg border border-brand-500/40 bg-brand-50/40;
  animation: nine-grid-pulse 1.4s ease-in-out infinite;
}

@keyframes nine-grid-pulse {
  0%, 100% {
    transform: scale(0.92);
    opacity: 0.45;
  }
  50% {
    transform: scale(1.06);
    opacity: 1;
  }
}
</style>
