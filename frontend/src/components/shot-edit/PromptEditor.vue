<template>
  <div class="space-y-4">
    <div>
      <label class="label">正向提示词</label>
      <textarea
        v-model="localPrompt"
        class="textarea"
        rows="5"
        placeholder="描述图像内容：人物动作、场景、光线、画风、镜头感..."
        :disabled="readonly"
        @input="scheduleSave"
        @blur="flushSave"
      />
    </div>
    <div class="grid grid-cols-2 gap-3">
      <div>
        <label class="label">镜头类型</label>
        <select v-model="localShotType" class="input" :disabled="readonly" @change="flushSave">
          <option v-for="(label, value) in SHOT_TYPE_LABELS" :key="value" :value="value">
            {{ label }}
          </option>
        </select>
      </div>
      <div>
        <label class="label">场景描述</label>
        <input
          v-model="localDescription"
          type="text"
          class="input"
          placeholder="简短描述..."
          :disabled="readonly"
          @input="scheduleSave"
          @blur="flushSave"
        />
      </div>
    </div>
    <div>
      <label class="label">备注</label>
      <textarea
        v-model="localNotes"
        class="textarea"
        rows="2"
        placeholder="导演备注、风格指引..."
        :disabled="readonly"
        @input="scheduleSave"
        @blur="flushSave"
      />
    </div>
    <div class="text-xs text-ink-muted flex items-center gap-1 h-4">
      <template v-if="saving">
        <svg class="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        保存中...
      </template>
      <template v-else-if="readonly">
        只读模式，提示词不会自动保存
      </template>
      <template v-else-if="savedAt">
        已自动保存 {{ savedAt }}
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { SHOT_TYPE_LABELS } from '@/types'
import type { Shot, ShotType } from '@/types'

const props = withDefaults(defineProps<{
  shot: Shot
  readonly?: boolean
}>(), {
  readonly: false,
})
const store = useProjectStore()
const saving = ref(false)
const savedAt = ref('')

const localPrompt = ref(props.shot.prompt)
const localShotType = ref<ShotType>(props.shot.shot_type)
const localDescription = ref(props.shot.description)
const localNotes = ref(props.shot.notes)

watch(() => props.shot, (s) => {
  localPrompt.value = s.prompt
  localShotType.value = s.shot_type
  localDescription.value = s.description
  localNotes.value = s.notes
})

let timer: ReturnType<typeof setTimeout> | null = null

function scheduleSave() {
  if (props.readonly) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(flushSave, 1000)
}

async function flushSave() {
  if (timer) { clearTimeout(timer); timer = null }
  if (props.readonly) return
  saving.value = true
  try {
    await store.updateShot(props.shot.id, {
      prompt: localPrompt.value,
      shot_type: localShotType.value,
      description: localDescription.value,
      notes: localNotes.value,
    })
    const now = new Date()
    savedAt.value = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}:${now.getSeconds().toString().padStart(2,'0')}`
  } finally {
    saving.value = false
  }
}

onUnmounted(() => {
  if (!props.readonly && timer) { clearTimeout(timer); flushSave() }
})
</script>
