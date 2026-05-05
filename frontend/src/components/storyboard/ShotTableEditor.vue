<template>
  <div class="space-y-4">
    <!-- 头部操作栏 -->
    <div class="flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-ink-primary">分镜表格</h2>
        <p class="text-xs text-ink-muted mt-0.5">
          确认人物、场景、道具绑定关系后生成正式分镜卡片
        </p>
      </div>
      <div class="flex items-center gap-2">
        <button
          class="btn-secondary text-xs px-3 py-1.5"
          @click="$emit('discard')"
        >
          放弃
        </button>
        <button
          class="btn-primary text-xs px-3 py-1.5 flex items-center gap-1.5"
          :disabled="committing"
          @click="handleCommit"
        >
          <svg v-if="committing" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          <span>确认生成卡片</span>
        </button>
      </div>
    </div>

    <!-- 表格 -->
    <div class="overflow-x-auto rounded-card border border-line bg-bg-panel">
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-line bg-bg-elevated text-ink-muted text-xs">
            <th class="px-3 py-2 text-left font-medium w-12">序号</th>
            <th class="px-3 py-2 text-left font-medium w-48">镜头描述</th>
            <th class="px-3 py-2 text-left font-medium w-32">场景</th>
            <th class="px-3 py-2 text-left font-medium w-40">人物</th>
            <th class="px-3 py-2 text-left font-medium w-24">状态</th>
            <th class="px-3 py-2 text-left font-medium w-32">道具</th>
            <th class="px-3 py-2 text-left font-medium">提示词</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, i) in localRows"
            :key="row.id"
            class="border-b border-line/50 hover:bg-bg-elevated/50 transition-colors"
          >
            <!-- 序号 -->
            <td class="px-3 py-2">
              <span class="font-mono text-xs text-ink-muted">
                {{ String(row.index).padStart(3, '0') }}
              </span>
            </td>

            <!-- 镜头描述 -->
            <td class="px-3 py-2">
              <input
                v-model="row.description"
                class="input text-xs w-full"
                placeholder="镜头描述"
              />
            </td>

            <!-- 场景 -->
            <td class="px-3 py-2">
              <select
                v-model="row.scene_id"
                class="input text-xs w-full"
              >
                <option :value="undefined">-- 选择场景 --</option>
                <option
                  v-for="scene in scenes"
                  :key="scene.id"
                  :value="scene.id"
                >
                  {{ scene.name }}
                </option>
              </select>
            </td>

            <!-- 人物 -->
            <td class="px-3 py-2">
              <div class="flex flex-wrap gap-1">
                <select
                  v-if="row.character_bindings.length === 0 || row.character_bindings[row.character_bindings.length - 1].character_id"
                  class="input text-xs w-full"
                  @change="(e) => addCharacterToRow(row, (e.target as HTMLSelectElement).value)"
                >
                  <option value="">+ 添加人物</option>
                  <option
                    v-for="char in availableCharacters(row)"
                    :key="char.id"
                    :value="char.id"
                  >
                    {{ char.name }}
                  </option>
                </select>
                <div
                  v-for="(binding, bi) in row.character_bindings"
                  :key="bi"
                  class="flex items-center gap-1 bg-brand-50 border border-brand-500/30 rounded px-1.5 py-0.5 text-xs"
                >
                  <span class="text-brand-400">{{ getCharacterName(binding.character_id) }}</span>
                  <button
                    class="text-ink-muted hover:text-danger"
                    @click="removeCharacterFromRow(row, bi)"
                  >
                    <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                  </button>
                </div>
              </div>
            </td>

            <!-- 人物状态 -->
            <td class="px-3 py-2">
              <div class="space-y-1">
                <select
                  v-for="(binding, bi) in row.character_bindings"
                  :key="bi"
                  v-model="binding.variant_id"
                  class="input text-xs w-full"
                >
                  <option :value="undefined">默认</option>
                  <option
                    v-for="variant in getCharacterVariants(binding.character_id)"
                    :key="variant.id"
                    :value="variant.id"
                  >
                    {{ variant.name }}
                  </option>
                </select>
              </div>
            </td>

            <!-- 道具 -->
            <td class="px-3 py-2">
              <div class="flex flex-wrap gap-1">
                <select
                  class="input text-xs w-full"
                  @change="(e) => addPropToRow(row, (e.target as HTMLSelectElement).value)"
                >
                  <option value="">+ 添加道具</option>
                  <option
                    v-for="prop in availableProps(row)"
                    :key="prop.id"
                    :value="prop.id"
                  >
                    {{ prop.name }}
                  </option>
                </select>
                <div
                  v-for="(propId, pi) in row.prop_ids"
                  :key="pi"
                  class="flex items-center gap-1 bg-bg-elevated border border-line rounded px-1.5 py-0.5 text-xs"
                >
                  <span class="text-ink-secondary">{{ getPropName(propId) }}</span>
                  <button
                    class="text-ink-muted hover:text-danger"
                    @click="removePropFromRow(row, pi)"
                  >
                    <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                  </button>
                </div>
              </div>
            </td>

            <!-- 提示词 -->
            <td class="px-3 py-2">
              <textarea
                v-model="row.prompt"
                class="textarea text-xs w-full"
                rows="2"
                placeholder="提示词"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 底部操作栏 -->
    <div class="flex items-center justify-end gap-2">
      <button
        class="btn-secondary text-xs px-3 py-1.5"
        @click="$emit('discard')"
      >
        放弃
      </button>
      <button
        class="btn-primary text-xs px-3 py-1.5 flex items-center gap-1.5"
        :disabled="committing"
        @click="handleCommit"
      >
        <svg v-if="committing" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        <span>确认生成卡片</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ShotTableRow, Character, Scene, Prop } from '@/types'

const props = defineProps<{
  rows: ShotTableRow[]
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
}>()

const emit = defineEmits<{
  commit: [rows: ShotTableRow[]]
  discard: []
}>()

const localRows = ref<ShotTableRow[]>([...props.rows])
const committing = ref(false)

watch(() => props.rows, (newRows) => {
  localRows.value = [...newRows]
}, { deep: true })

function getCharacterName(characterId: string): string {
  return props.characters.find((c) => c.id === characterId)?.name || '未知'
}

function getCharacterVariants(characterId: string) {
  return props.characters.find((c) => c.id === characterId)?.variants ?? []
}

function getPropName(propId: string): string {
  return props.props.find((p) => p.id === propId)?.name || '未知'
}

function availableCharacters(row: ShotTableRow): Character[] {
  const boundIds = new Set(row.character_bindings.map((b) => b.character_id))
  return props.characters.filter((c) => !boundIds.has(c.id))
}

function availableProps(row: ShotTableRow): Prop[] {
  const boundIds = new Set(row.prop_ids)
  return props.props.filter((p) => !boundIds.has(p.id))
}

function addCharacterToRow(row: ShotTableRow, characterId: string) {
  if (!characterId) return
  const char = props.characters.find((c) => c.id === characterId)
  if (!char) return
  const defaultVariant = char.default_variant_id
    ? char.variants.find((v) => v.id === char.default_variant_id)
    : char.variants[0]
  row.character_bindings.push({
    character_id: characterId,
    variant_id: defaultVariant?.id,
  })
}

function removeCharacterFromRow(row: ShotTableRow, index: number) {
  row.character_bindings.splice(index, 1)
}

function addPropToRow(row: ShotTableRow, propId: string) {
  if (!propId) return
  if (!row.prop_ids.includes(propId)) {
    row.prop_ids.push(propId)
  }
}

function removePropFromRow(row: ShotTableRow, index: number) {
  row.prop_ids.splice(index, 1)
}

async function handleCommit() {
  committing.value = true
  try {
    emit('commit', localRows.value)
  } finally {
    committing.value = false
  }
}
</script>
