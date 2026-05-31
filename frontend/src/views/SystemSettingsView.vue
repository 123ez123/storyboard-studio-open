<template>
  <div class="min-h-screen pt-11">
    <AppHeader title="系统设置" />

    <main class="mx-auto max-w-7xl space-y-5 px-6 py-6">
      <section class="card p-5">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 class="font-semibold text-ink-primary">运行控制台</h2>
            <p class="mt-1 text-sm text-ink-muted">控制生成任务、视频开关和并发数。暂停队列只会阻止新任务开始，不会打断正在生成的任务。</p>
          </div>
          <button class="btn-secondary text-sm" :disabled="loading" @click="loadSettings">
            {{ loading ? '刷新中...' : '刷新状态' }}
          </button>
        </div>

        <div class="mt-5 grid gap-4 lg:grid-cols-4">
          <div class="rounded-lg border border-line bg-bg-elevated p-4">
            <div class="text-xs text-ink-muted">队列状态</div>
            <div class="mt-2 text-lg font-semibold" :class="runtime.task_queue_paused ? 'text-warning' : 'text-success'">
              {{ runtime.task_queue_paused ? '已暂停' : '运行中' }}
            </div>
          </div>
          <div class="rounded-lg border border-line bg-bg-elevated p-4">
            <div class="text-xs text-ink-muted">当前并发</div>
            <div class="mt-2 text-lg font-semibold text-ink-primary">{{ worker?.concurrency ?? runtime.task_queue_concurrency }}</div>
          </div>
          <div class="rounded-lg border border-line bg-bg-elevated p-4">
            <div class="text-xs text-ink-muted">正在执行</div>
            <div class="mt-2 text-lg font-semibold text-ink-primary">{{ worker?.running_count ?? 0 }}</div>
          </div>
          <div class="rounded-lg border border-line bg-bg-elevated p-4">
            <div class="text-xs text-ink-muted">视频生成</div>
            <div class="mt-2 text-lg font-semibold" :class="runtime.video_enabled ? 'text-success' : 'text-warning'">
              {{ runtime.video_enabled ? '已开启' : '已关闭' }}
            </div>
          </div>
        </div>

        <div class="mt-4 rounded-lg border border-line bg-bg-elevated p-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div class="text-sm font-medium text-ink-primary">平台启动器</div>
              <p class="mt-1 text-xs text-ink-muted">
                {{ launcher?.online ? '已检测到启动器，重启按钮可以安全执行。' : '未检测到启动器，请用 start.bat 启动平台后再使用重启按钮。' }}
              </p>
            </div>
            <span
              class="rounded-full border px-3 py-1 text-xs"
              :class="launcher?.online ? 'border-success/25 bg-success-bg text-success' : 'border-warning/25 bg-warning-bg text-warning'"
            >
              {{ launcher?.online ? '在线' : '未连接' }}
            </span>
          </div>
        </div>

        <div class="mt-5 grid gap-4 lg:grid-cols-[220px_1fr_1fr]">
          <div>
            <label class="label">生成并发数</label>
            <input v-model.number="runtime.task_queue_concurrency" type="number" min="1" max="100" class="input">
          </div>
          <label class="flex items-center gap-3 rounded-lg border border-line bg-bg-elevated px-4 py-3 text-sm text-ink-secondary">
            <input v-model="runtime.task_queue_paused" type="checkbox" class="h-4 w-4 accent-brand-500">
            暂停任务队列
          </label>
          <label class="flex items-center gap-3 rounded-lg border border-line bg-bg-elevated px-4 py-3 text-sm text-ink-secondary">
            <input v-model="runtime.video_enabled" type="checkbox" class="h-4 w-4 accent-brand-500">
            开启视频生成
          </label>
        </div>

        <div class="mt-4 flex flex-wrap gap-3">
          <button class="btn-primary" :disabled="saving" @click="saveRuntime">
            {{ saving ? '保存中...' : '保存运行设置' }}
          </button>
          <button class="btn-secondary" :disabled="saving" @click="toggleQueue">
            {{ runtime.task_queue_paused ? '恢复队列' : '暂停队列' }}
          </button>
          <button class="btn-secondary text-warning" :disabled="saving" @click="requestRestart">
            请求重启后端
          </button>
        </div>
      </section>

      <section class="card p-5">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 class="font-semibold text-ink-primary">剧本拆分提示词</h2>
            <p class="mt-1 text-sm text-ink-muted">这里改的是后台真正使用的拆分规则。保存后下一次剧本分析会立刻使用新提示词。</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button class="btn-secondary text-sm" @click="openPromptFullscreen('analyze_script_system', '剧本拆分 system prompt')">
              全屏编辑
            </button>
            <button class="btn-secondary text-sm text-warning" :disabled="saving" @click="resetPrompts">
              恢复默认提示词
            </button>
          </div>
        </div>

        <div class="mt-5 grid gap-4">
          <div>
            <div class="mb-1 flex items-center justify-between gap-2">
              <label class="label mb-0">剧本拆分 system prompt</label>
              <button class="text-xs text-brand-400 hover:text-brand-300" @click="openPromptFullscreen('analyze_script_system', '剧本拆分 system prompt')">
                放大
              </button>
            </div>
            <textarea v-model="prompts.analyze_script_system" class="input min-h-[260px] font-mono text-sm leading-6" />
          </div>
          <div>
            <div class="mb-1 flex items-center justify-between gap-2">
              <label class="label mb-0">用户 prompt 模板</label>
              <button class="text-xs text-brand-400 hover:text-brand-300" @click="openPromptFullscreen('user_prompt_template', '用户 prompt 模板')">
                放大
              </button>
            </div>
            <textarea v-model="prompts.user_prompt_template" class="input min-h-[130px] font-mono text-sm leading-6" />
            <p class="mt-1 text-xs text-ink-muted">可使用 <code class="font-mono">{{ stylePresetToken }}</code> 和 <code class="font-mono">{{ scriptToken }}</code>，系统会自动替换成风格和剧本文本。</p>
          </div>
          <details class="rounded-lg border border-line bg-bg-elevated p-4">
            <summary class="cursor-pointer text-sm font-medium text-ink-secondary">旧版简单拆分 prompt</summary>
            <div class="mt-3 flex justify-end">
              <button class="text-xs text-brand-400 hover:text-brand-300" @click="openPromptFullscreen('parse_script_system', '旧版简单拆分 prompt')">
                放大
              </button>
            </div>
            <textarea v-model="prompts.parse_script_system" class="input mt-2 min-h-[180px] font-mono text-sm leading-6" />
          </details>
        </div>

        <div class="mt-4 flex flex-wrap items-center gap-3">
          <button class="btn-primary" :disabled="saving" @click="savePrompts">
            {{ saving ? '保存中...' : '保存提示词' }}
          </button>
          <span v-if="updatedAt" class="text-xs text-ink-muted">上次保存：{{ updatedAt }}</span>
        </div>
      </section>

      <section class="card p-5">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 class="font-semibold text-ink-primary">提示词测试</h2>
            <p class="mt-1 text-sm text-ink-muted">测试不会写入项目，只用来观察角色、场景、分镜和视频提示词是否拆得合理。</p>
          </div>
          <button class="btn-secondary text-sm" :disabled="testing" @click="runPromptTest">
            {{ testing ? '测试中...' : '测试拆分' }}
          </button>
        </div>

        <div class="mt-5 grid gap-4 lg:grid-cols-[420px_1fr]">
          <div>
            <label class="label">测试剧本</label>
            <textarea v-model="testScript" class="input min-h-[320px] leading-6" placeholder="输入一小段剧本，用来验证提示词效果" />
          </div>
          <div class="min-h-[320px] rounded-lg border border-line bg-bg-elevated p-4">
            <div v-if="!testResult" class="flex h-full items-center justify-center text-sm text-ink-muted">
              点击测试后，这里会显示拆分结果。
            </div>
            <div v-else class="space-y-4">
              <div class="grid gap-3 sm:grid-cols-3">
                <div class="rounded-lg border border-line bg-bg-base p-3">
                  <div class="text-xs text-ink-muted">人物</div>
                  <div class="mt-1 text-lg font-semibold text-ink-primary">{{ testResult.characters.length }}</div>
                </div>
                <div class="rounded-lg border border-line bg-bg-base p-3">
                  <div class="text-xs text-ink-muted">场景</div>
                  <div class="mt-1 text-lg font-semibold text-ink-primary">{{ testResult.scenes.length }}</div>
                </div>
                <div class="rounded-lg border border-line bg-bg-base p-3">
                  <div class="text-xs text-ink-muted">镜头</div>
                  <div class="mt-1 text-lg font-semibold text-ink-primary">{{ testResult.rows.length }}</div>
                </div>
              </div>

              <div class="max-h-[430px] space-y-3 overflow-auto pr-1">
                <article v-for="row in testResult.rows" :key="row.id || row.index" class="rounded-lg border border-line bg-bg-base p-3">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="rounded-full bg-brand-500/15 px-2 py-0.5 text-xs text-brand-300">#{{ row.index }}</span>
                    <h3 class="text-sm font-semibold text-ink-primary">{{ row.description }}</h3>
                  </div>
                  <p v-if="row.dialogue" class="mt-2 text-sm text-ink-secondary">台词：{{ row.dialogue }}</p>
                  <p class="mt-2 text-sm text-ink-secondary">图像：{{ row.prompt }}</p>
                  <p class="mt-2 text-sm text-ink-muted">视频：{{ row.video_prompt || '未生成视频提示词' }}</p>
                </article>
              </div>
            </div>
          </div>
        </div>
      </section>

      <p v-if="message" class="rounded-lg border border-success/20 bg-success-bg px-4 py-3 text-sm text-success">{{ message }}</p>
      <p v-if="error" class="rounded-lg border border-danger/20 bg-danger-bg px-4 py-3 text-sm text-danger">{{ error }}</p>
    </main>

    <Transition name="fade">
      <div
        v-if="fullscreenPrompt"
        class="fixed inset-0 z-[80] flex flex-col bg-bg-base/95 backdrop-blur"
      >
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-bg-panel px-5 py-3">
          <div>
            <h3 class="font-semibold text-ink-primary">{{ fullscreenPrompt.title }}</h3>
            <p class="mt-0.5 text-xs text-ink-muted">全屏编辑，关闭后内容会保留在当前表单里，点击保存提示词才会写入后台。</p>
          </div>
          <div class="flex gap-2">
            <button class="btn-primary text-sm" :disabled="saving" @click="savePrompts">
              {{ saving ? '保存中...' : '保存提示词' }}
            </button>
            <button class="btn-secondary text-sm" @click="fullscreenPrompt = null">
              关闭
            </button>
          </div>
        </div>
        <div class="min-h-0 flex-1 p-5">
          <textarea
            :value="fullscreenPromptValue"
            class="input h-full min-h-0 w-full resize-none font-mono text-sm leading-6"
            spellcheck="false"
            @input="updateFullscreenPrompt"
          />
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import { systemSettingsApi, type LauncherStatus, type PromptSettings, type RuntimeSettings, type TaskWorkerStatus } from '@/api/systemSettings'
import type { Character, Prop, Scene, ShotTableRow } from '@/types'

type PromptKey = keyof PromptSettings

const loading = ref(false)
const saving = ref(false)
const testing = ref(false)
const message = ref('')
const error = ref('')
const updatedRaw = ref('')
const worker = ref<TaskWorkerStatus | null>(null)
const launcher = ref<LauncherStatus | null>(null)
const fullscreenPrompt = ref<{ key: PromptKey; title: string } | null>(null)

const prompts = reactive<PromptSettings>({
  parse_script_system: '',
  analyze_script_system: '',
  user_prompt_template: '',
})

const runtime = reactive<RuntimeSettings>({
  task_queue_concurrency: 3,
  task_queue_paused: false,
  video_enabled: false,
  video_placeholder: false,
})

const testScript = ref(`夜晚，学校天台边。
严诺一站在栏杆旁，看着远处城市的灯光。
贵影从楼梯口走上来，手里拿着一把黑色纸伞。
严诺一：你为什么还要回来？
贵影：因为我不想让你一个人留在这里。`)
const stylePresetToken = '{{stylePreset}}'
const scriptToken = '{{script}}'

const testResult = ref<{
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
  rows: ShotTableRow[]
} | null>(null)

const updatedAt = computed(() => updatedRaw.value ? new Date(updatedRaw.value).toLocaleString('zh-CN', { hour12: false }) : '')
const fullscreenPromptValue = computed(() => fullscreenPrompt.value ? prompts[fullscreenPrompt.value.key] : '')

function openPromptFullscreen(key: PromptKey, title: string) {
  fullscreenPrompt.value = { key, title }
}

function updateFullscreenPrompt(event: Event) {
  if (!fullscreenPrompt.value) return
  prompts[fullscreenPrompt.value.key] = (event.target as HTMLTextAreaElement).value
}

function applySettings(payload: Awaited<ReturnType<typeof systemSettingsApi.get>>) {
  Object.assign(prompts, payload.settings.prompts)
  Object.assign(runtime, payload.settings.runtime)
  updatedRaw.value = payload.settings.updated_at
  worker.value = payload.worker
  launcher.value = payload.launcher
}

async function loadSettings() {
  loading.value = true
  error.value = ''
  try {
    applySettings(await systemSettingsApi.get())
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载系统设置失败'
  } finally {
    loading.value = false
  }
}

async function saveRuntime() {
  saving.value = true
  message.value = ''
  error.value = ''
  try {
    const payload = await systemSettingsApi.update({ runtime: { ...runtime } })
    applySettings(payload)
    message.value = '运行设置已保存，新任务会按新的队列状态执行。'
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存运行设置失败'
  } finally {
    saving.value = false
  }
}

async function toggleQueue() {
  runtime.task_queue_paused = !runtime.task_queue_paused
  await saveRuntime()
}

async function savePrompts() {
  saving.value = true
  message.value = ''
  error.value = ''
  try {
    const payload = await systemSettingsApi.update({ prompts: { ...prompts } })
    applySettings(payload)
    message.value = '提示词已保存，下一次剧本分析会使用新版本。'
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存提示词失败'
  } finally {
    saving.value = false
  }
}

async function resetPrompts() {
  if (!window.confirm('确定恢复默认提示词吗？当前提示词会先自动备份。')) return
  saving.value = true
  message.value = ''
  error.value = ''
  try {
    const payload = await systemSettingsApi.resetPrompts()
    applySettings(payload)
    message.value = '提示词已恢复默认。'
  } catch (err) {
    error.value = err instanceof Error ? err.message : '恢复默认提示词失败'
  } finally {
    saving.value = false
  }
}

async function runPromptTest() {
  testing.value = true
  message.value = ''
  error.value = ''
  try {
    testResult.value = await systemSettingsApi.testPrompt(testScript.value)
    message.value = `测试完成，共拆出 ${testResult.value.rows.length} 个镜头。`
  } catch (err) {
    error.value = err instanceof Error ? err.message : '测试拆分失败'
  } finally {
    testing.value = false
  }
}

async function requestRestart() {
  message.value = ''
  error.value = ''
  try {
    const payload = await systemSettingsApi.restart()
    message.value = payload.message || '已发送后端重启请求，启动器会在几秒内执行。'
    launcher.value = payload.launcher
  } catch (err) {
    error.value = err instanceof Error ? err.message : '当前没有检测到平台启动器，请用 start.bat 启动平台。'
  }
}

onMounted(loadSettings)
</script>
