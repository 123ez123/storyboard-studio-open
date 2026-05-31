<template>
  <div class="border border-surface-2 rounded-card overflow-hidden">
    <!-- 折叠头部 -->
    <button
      class="w-full flex items-center justify-between px-5 py-3 bg-surface-1 hover:bg-surface-2 transition-colors"
      @click="expanded = !expanded"
    >
      <span class="text-sm font-medium text-ink-secondary">输入剧本 / 自动拆分分镜</span>
      <svg
        class="w-4 h-4 text-ink-muted transition-transform duration-200"
        :class="{ 'rotate-180': expanded }"
        fill="none" stroke="currentColor" viewBox="0 0 24 24"
      >
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
      </svg>
    </button>

    <!-- 内容 -->
    <div v-if="expanded" class="p-5 bg-surface-0 space-y-4">
      <div>
        <label class="label">剧本内容</label>
        <textarea
          v-model="scriptText"
          class="textarea"
          rows="10"
          placeholder="将剧本粘贴到此处...&#10;&#10;例：&#10;INT. 实验室 - 夜&#10;机器人 ARIA 独自坐在空旷的工坊里，蓝色的灯光透过雨滴斑斑的玻璃窗洒进来..."
        />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-xs text-ink-muted">
          解析剧本会生成分镜表；Seedance 会直接用当前文本生成视频 Sequence 卡片
        </p>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <button
            class="btn-secondary flex items-center gap-2"
            :disabled="!scriptText.trim() || loading || seedanceLoading"
            @click="handleSeedanceExtract"
          >
            <svg v-if="seedanceLoading" class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
            <span>{{ seedanceLoading ? '提交中...' : '生成 Seedance 视频卡片' }}</span>
          </button>
          <button
            class="btn-primary flex items-center gap-2"
            :disabled="!scriptText.trim() || loading || seedanceLoading"
            @click="handleParse"
          >
            <svg v-if="loading" class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
            <span>{{ loading ? '解析中...' : '解析剧本' }}</span>
          </button>
        </div>
      </div>

      <div v-if="boundInfo" class="text-sm text-success bg-success-bg px-3 py-2 rounded-lg">
        {{ boundInfo }}
      </div>
      <div v-if="error" class="text-sm text-red-500 bg-red-50 px-3 py-2 rounded-lg">
        {{ error }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { seedanceApi } from '@/api/seedance'
import { useProjectStore } from '@/stores/projectStore'

const store = useProjectStore()
const router = useRouter()
const expanded = ref(false)
const scriptText = ref('')
const loading = ref(false)
const seedanceLoading = ref(false)
const error = ref('')
const boundInfo = ref('')

async function handleParse() {
  if (!scriptText.value.trim()) return
  loading.value = true
  error.value = ''
  boundInfo.value = ''
  try {
    const result = await store.analyzeScript(scriptText.value)
    expanded.value = false
    if (result && result.boundCount > 0) {
      boundInfo.value = `已自动匹配 ${result.boundCount} 个资产到对应实体`
      setTimeout(() => { boundInfo.value = '' }, 6000)
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '解析失败，请重试'
  } finally {
    loading.value = false
  }
}

async function handleSeedanceExtract() {
  if (!scriptText.value.trim() || !store.currentProject) return
  seedanceLoading.value = true
  error.value = ''
  boundInfo.value = ''
  try {
    await seedanceApi.extract(store.currentProject.id, scriptText.value)
    await store.fetchProject(store.currentProject.id)
    await router.push({ name: 'Seedance', params: { id: store.currentProject.id } })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '提交 Seedance 视频卡片失败，请重试'
  } finally {
    seedanceLoading.value = false
  }
}
</script>
