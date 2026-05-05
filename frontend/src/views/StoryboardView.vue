<template>
  <div class="min-h-screen pt-11 dot-grid flex ml-12">
    <!-- 左侧可折叠资产抽屉 -->
    <div
      class="shrink-0 border-r border-line bg-bg-panel/50 backdrop-blur transition-all duration-300 overflow-hidden"
      :class="showAssets ? 'w-72' : 'w-0'"
    >
      <div v-show="showAssets" class="sticky top-14 p-2 w-72">
        <AssetLibrary :projectId="id" />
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

        <!-- 分镜表格 -->
        <ShotTableEditor
          v-if="store.hasShotTableDraft"
          :rows="store.shotTableDraft ?? []"
          :characters="store.currentProject?.characters ?? []"
          :scenes="store.currentProject?.scenes ?? []"
          :props="store.currentProject?.props ?? []"
          @commit="handleCommitTable"
          @discard="store.setShotTableDraft(null)"
        />

        <!-- 故事板网格 -->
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
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import ScriptInput from '@/components/storyboard/ScriptInput.vue'
import ShotCard from '@/components/storyboard/ShotCard.vue'
import ShotTableEditor from '@/components/storyboard/ShotTableEditor.vue'
import TogglePromptBar from '@/components/storyboard/TogglePromptBar.vue'
import { useProjectStore } from '@/stores/projectStore'
import { useProjectSync } from '@/composables/useProjectSync'
import { assetsApi } from '@/api/assets'
import AssetLibrary from '@/components/shot-edit/AssetLibrary.vue'
import type { ShotTableRow } from '@/types'

const props = defineProps<{ id: string }>()
const store = useProjectStore()
const error = ref('')
const addingAfter = ref<string | null | false>(false)
const deletingShot = ref<string | null>(null)
const syncingAssets = ref(false)
const showAssets = ref(false)

useProjectSync(props.id)

function onToggleAssetPanel() {
  showAssets.value = !showAssets.value
}

onMounted(() => {
  store.fetchProject(props.id)
  window.addEventListener('toggle-asset-panel', onToggleAssetPanel)
})

onUnmounted(() => {
  window.removeEventListener('toggle-asset-panel', onToggleAssetPanel)
})

async function handleBatchGenerate() {
  error.value = ''
  const result = await store.batchGenerateImages()
  if (result.length > 0 && result[0]?.includes('：')) {
    error.value = `以下镜头提交失败：\n${result.join('\n')}`
  }
}

async function handleCommitTable(rows: ShotTableRow[]) {
  error.value = ''
  try {
    await store.commitShotTable(rows)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '提交失败'
  }
}

async function handleAddShot(afterShotId: string | null) {
  addingAfter.value = afterShotId
  try { await store.addShot(afterShotId) }
  catch (e) { error.value = e instanceof Error ? e.message : '添加失败' }
  finally { addingAfter.value = false }
}

async function handleSyncAssets() {
  syncingAssets.value = true
  error.value = ''
  try {
    const result = await assetsApi.sync(props.id)
    await store.fetchProject(props.id)
    if (result.imported > 0) {
      error.value = `同步完成：导入 ${result.imported} 个资产，匹配到 ${result.matchedEntities.length} 个实体。`
    } else {
      error.value = '未找到新的匹配资产。'
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '资产同步失败'
  } finally {
    syncingAssets.value = false
  }
}

async function confirmDelete() {
  if (!deletingShot.value) return
  try { await store.deleteShot(deletingShot.value) }
  catch (e) { error.value = e instanceof Error ? e.message : '删除失败' }
  finally { deletingShot.value = null }
}
</script>
