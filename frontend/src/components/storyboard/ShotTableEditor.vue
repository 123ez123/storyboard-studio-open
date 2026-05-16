<template>
  <div class="space-y-4">
    <!-- 头部操作栏 -->
    <div class="flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-ink-primary">分镜表格</h2>
        <p class="text-xs text-ink-muted mt-0.5">
          <template v-if="readonly">已提交确认，以下为只读查阅</template>
          <template v-else>确认人物、场景、道具绑定关系后生成正式分镜卡片</template>
        </p>
      </div>
      <div v-if="!readonly" class="flex items-center gap-2">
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

    <!-- 批量操作栏 -->
    <div
      v-if="!readonly && selectedIds.size > 0"
      class="flex items-center gap-3 px-4 py-2.5 rounded-lg border border-brand-500/30 bg-brand-50/50"
    >
      <span class="text-xs text-brand-400 font-medium">已选 {{ selectedIds.size }} 行</span>
      <div class="w-px h-4 bg-brand-500/20" />

      <!-- 批量设场景 -->
      <select
        class="input text-xs py-1 px-2"
        @change="(e) => batchSetScene((e.target as HTMLSelectElement).value)"
      >
        <option value="">设场景...</option>
        <option v-for="scene in scenes" :key="scene.id" :value="scene.id">{{ scene.name }}</option>
      </select>

      <!-- 批量加人物 -->
      <select
        class="input text-xs py-1 px-2"
        @change="(e) => batchAddCharacter((e.target as HTMLSelectElement).value)"
      >
        <option value="">加人物...</option>
        <option v-for="char in characters" :key="char.id" :value="char.id">{{ char.name }}</option>
      </select>

      <!-- 批量加道具 -->
      <select
        class="input text-xs py-1 px-2"
        @change="(e) => batchAddProp((e.target as HTMLSelectElement).value)"
      >
        <option value="">加道具...</option>
        <option v-for="prop in props" :key="prop.id" :value="prop.id">{{ prop.name }}</option>
      </select>

      <div class="w-px h-4 bg-brand-500/20" />
      <button class="text-xs text-ink-muted hover:text-ink-primary transition-colors" @click="selectedIds.clear()">
        取消选择
      </button>
    </div>

    <!-- 表格 -->
    <div class="overflow-x-auto rounded-card border border-line bg-bg-panel">
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-line bg-bg-elevated text-ink-muted text-xs">
            <th v-if="!readonly" class="px-3 py-2 w-10">
              <input
                type="checkbox"
                :checked="allSelected"
                :indeterminate="indeterminate"
                class="w-3.5 h-3.5 rounded accent-brand-500"
                @change="toggleSelectAll"
              />
            </th>
            <th class="px-3 py-2 text-left font-medium w-12">序号</th>
            <th class="px-3 py-2 text-left font-medium w-36">镜头描述</th>
            <th class="px-3 py-2 text-left font-medium w-36">台词</th>
            <th class="px-3 py-2 text-left font-medium w-28">场景</th>
            <th class="px-3 py-2 text-left font-medium w-36">人物</th>
            <th class="px-3 py-2 text-left font-medium w-20">状态</th>
            <th class="px-3 py-2 text-left font-medium w-28">道具</th>
            <th class="px-3 py-2 text-left font-medium w-14">分级</th>
            <th class="px-3 py-2 text-left font-medium">提示词</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, i) in localRows"
            :key="row.id"
            class="border-b border-line/50 hover:bg-bg-elevated/50 transition-colors"
          >
            <!-- 勾选 -->
            <td v-if="!readonly" class="px-3 py-2">
              <input
                type="checkbox"
                :checked="selectedIds.has(row.id)"
                class="w-3.5 h-3.5 rounded accent-brand-500"
                @change="(e) => toggleSelect(row.id, (e.target as HTMLInputElement).checked)"
              />
            </td>

            <!-- 序号 -->
            <td class="px-3 py-2">
              <span class="font-mono text-xs text-ink-muted">
                {{ String(row.index).padStart(3, '0') }}
              </span>
            </td>

            <!-- 镜头描述 -->
            <td class="px-3 py-2">
              <input
                v-if="!readonly"
                v-model="row.description"
                class="input text-xs w-full"
                placeholder="镜头描述"
              />
              <span v-else class="text-xs text-ink-primary">{{ row.description }}</span>
            </td>

            <!-- 台词 -->
            <td class="px-3 py-2">
              <input
                v-if="!readonly"
                v-model="row.dialogue"
                class="input text-xs w-full"
                placeholder="台词"
              />
              <span v-else class="text-xs text-ink-primary">{{ row.dialogue || '-' }}</span>
            </td>

            <!-- 场景 -->
            <td class="px-3 py-2">
              <template v-if="!readonly">
                <select v-model="row.scene_id" class="input text-xs w-full" @change="recalcReferenceIds(row)">
                  <option :value="undefined">-- 选择场景 --</option>
                  <option v-for="scene in scenes" :key="scene.id" :value="scene.id">
                    {{ scene.name }}
                  </option>
                </select>
              </template>
              <span v-else class="text-xs text-ink-secondary">{{ getSceneName(row.scene_id) }}</span>
            </td>

            <!-- 人物 -->
            <td class="px-3 py-2">
              <template v-if="!readonly">
                <div class="flex flex-wrap gap-1">
                  <select
                    v-if="row.character_bindings.length === 0 || row.character_bindings[row.character_bindings.length - 1].character_id"
                    class="input text-xs w-full"
                    @change="(e) => addCharacterToRow(row, (e.target as HTMLSelectElement).value)"
                  >
                    <option value="">+ 添加人物</option>
                    <option v-for="char in availableCharacters(row)" :key="char.id" :value="char.id">
                      {{ char.name }}
                    </option>
                  </select>
                  <div
                    v-for="(binding, bi) in row.character_bindings"
                    :key="bi"
                    class="flex items-center gap-1 bg-brand-50 border border-brand-500/30 rounded px-1.5 py-0.5 text-xs"
                  >
                    <span class="text-brand-400">{{ getCharacterName(binding.character_id) }}</span>
                    <button class="text-ink-muted hover:text-danger" @click="removeCharacterFromRow(row, bi)">
                      <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                      </svg>
                    </button>
                  </div>
                </div>
              </template>
              <span v-else class="text-xs text-ink-secondary">
                {{ row.character_bindings.map((b) => getCharacterName(b.character_id)).join('、') || '-' }}
              </span>
            </td>

            <!-- 人物状态 -->
            <td class="px-3 py-2">
              <template v-if="!readonly">
                <div class="space-y-1">
                  <select
                    v-for="(binding, bi) in row.character_bindings"
                    :key="bi"
                    v-model="binding.variant_id"
                    class="input text-xs w-full"
                    @change="recalcReferenceIds(row)"
                  >
                    <option :value="undefined">默认</option>
                    <option v-for="variant in getCharacterVariants(binding.character_id)" :key="variant.id" :value="variant.id">
                      {{ variant.name }}
                    </option>
                  </select>
                </div>
              </template>
              <span v-else class="text-xs text-ink-muted">
                {{ row.character_bindings.map((b) => b.variant_id ? getVariantName(b.character_id, b.variant_id) : '默认').join('、') || '-' }}
              </span>
            </td>

            <!-- 道具 -->
            <td class="px-3 py-2">
              <template v-if="!readonly">
                <div class="flex flex-wrap gap-1">
                  <select class="input text-xs w-full" @change="(e) => addPropToRow(row, (e.target as HTMLSelectElement).value)">
                    <option value="">+ 添加道具</option>
                    <option v-for="prop in availableProps(row)" :key="prop.id" :value="prop.id">
                      {{ prop.name }}
                    </option>
                  </select>
                  <div
                    v-for="(propId, pi) in row.prop_ids"
                    :key="pi"
                    class="flex items-center gap-1 bg-bg-elevated border border-line rounded px-1.5 py-0.5 text-xs"
                  >
                    <span class="text-ink-secondary">{{ getPropName(propId) }}</span>
                    <button class="text-ink-muted hover:text-danger" @click="removePropFromRow(row, pi)">
                      <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                      </svg>
                    </button>
                  </div>
                </div>
              </template>
              <span v-else class="text-xs text-ink-secondary">
                {{ row.prop_ids.map((id) => getPropName(id)).join('、') || '-' }}
              </span>
            </td>

            <!-- 分级 -->
            <td class="px-3 py-2 text-center">
              <span
                v-if="row.level"
                class="inline-flex items-center justify-center w-6 h-6 rounded text-xs font-bold"
                :class="levelClass(row.level)"
              >{{ row.level }}</span>
              <span v-else class="text-xs text-ink-disabled">-</span>
            </td>

            <!-- 提示词 -->
            <td class="px-3 py-2">
              <textarea
                v-if="!readonly"
                v-model="row.prompt"
                class="textarea text-xs w-full"
                rows="2"
                placeholder="提示词"
              />
              <span v-else class="text-xs text-ink-muted font-mono">{{ row.prompt }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 底部操作栏 -->
    <div v-if="!readonly" class="flex items-center justify-end gap-2">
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
import { ref, watch, computed, reactive } from 'vue'
import type { ShotTableRow, Character, Scene, Prop } from '@/types'

const props = defineProps<{
  rows: ShotTableRow[]
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
  readonly?: boolean
}>()

const emit = defineEmits<{
  commit: [rows: ShotTableRow[]]
  discard: []
}>()

const localRows = ref<ShotTableRow[]>(props.rows.map((r) => ({ ...r, dialogue: r.dialogue ?? '', level: r.level ?? '' })))
const committing = ref(false)
const selectedIds = reactive(new Set<string>())

const allSelected = computed(() => {
  if (localRows.value.length === 0) return false
  return localRows.value.every((r) => selectedIds.has(r.id))
})

const indeterminate = computed(() => {
  return selectedIds.size > 0 && !allSelected.value
})

function toggleSelectAll() {
  if (allSelected.value) {
    selectedIds.clear()
  } else {
    localRows.value.forEach((r) => selectedIds.add(r.id))
  }
}

function toggleSelect(id: string, checked: boolean) {
  if (checked) {
    selectedIds.add(id)
  } else {
    selectedIds.delete(id)
  }
}

function forSelected(fn: (row: ShotTableRow) => void) {
  localRows.value.filter((r) => selectedIds.has(r.id)).forEach(fn)
}

function batchSetScene(sceneId: string) {
  if (!sceneId) return
  forSelected((row) => {
    row.scene_id = sceneId
    recalcReferenceIds(row)
  })
}

function batchAddCharacter(characterId: string) {
  if (!characterId) return
  forSelected((row) => {
    if (!row.character_bindings.some((b) => b.character_id === characterId)) {
      addCharacterToRow(row, characterId)
    }
  })
}

function batchAddProp(propId: string) {
  if (!propId) return
  forSelected((row) => {
    if (!row.prop_ids.includes(propId)) {
      addPropToRow(row, propId)
    }
  })
}

watch(() => props.rows, (newRows) => {
  localRows.value = newRows.map((r) => ({ ...r, dialogue: r.dialogue ?? '', level: r.level ?? '' }))
}, { deep: true })

function getSceneName(sceneId?: string): string {
  if (!sceneId) return '-'
  return props.scenes.find((s) => s.id === sceneId)?.name || '未知'
}

function getCharacterName(characterId: string): string {
  return props.characters.find((c) => c.id === characterId)?.name || '未知'
}

function getCharacterVariants(characterId: string) {
  return props.characters.find((c) => c.id === characterId)?.variants ?? []
}

function getVariantName(characterId: string, variantId: string): string {
  const variants = getCharacterVariants(characterId)
  return variants.find((v) => v.id === variantId)?.name || '未知'
}

function getPropName(propId: string): string {
  return props.props.find((p) => p.id === propId)?.name || '未知'
}

function levelClass(level: string) {
  switch (level) {
    case 'S': return 'bg-red-500 text-white'
    case 'A': return 'bg-orange-500 text-white'
    case 'B': return 'bg-yellow-500 text-white'
    case 'C': return 'bg-gray-400 text-white'
    default: return ''
  }
}

function availableCharacters(row: ShotTableRow): Character[] {
  const boundIds = new Set(row.character_bindings.map((b) => b.character_id))
  return props.characters.filter((c) => !boundIds.has(c.id))
}

function availableProps(row: ShotTableRow): Prop[] {
  const boundIds = new Set(row.prop_ids)
  return props.props.filter((p) => !boundIds.has(p.id))
}

function recalcReferenceIds(row: ShotTableRow) {
  const ids: string[] = []
  if (row.scene_id) {
    const scene = props.scenes.find((s) => s.id === row.scene_id)
    if (scene?.asset_ids?.length) ids.push(scene.asset_ids[0])
  }
  for (const binding of row.character_bindings) {
    const char = props.characters.find((c) => c.id === binding.character_id)
    const variant = char?.variants.find((v) => v.id === binding.variant_id) ?? char?.variants?.[0]
    if (variant?.asset_ids?.length) ids.push(variant.asset_ids[0])
  }
  for (const propId of row.prop_ids) {
    const prop = props.props.find((p) => p.id === propId)
    if (prop?.asset_ids?.length) ids.push(prop.asset_ids[0])
  }
  row.reference_asset_ids = ids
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
  recalcReferenceIds(row)
}

function removeCharacterFromRow(row: ShotTableRow, index: number) {
  row.character_bindings.splice(index, 1)
  recalcReferenceIds(row)
}

function addPropToRow(row: ShotTableRow, propId: string) {
  if (!propId) return
  if (!row.prop_ids.includes(propId)) {
    row.prop_ids.push(propId)
    recalcReferenceIds(row)
  }
}

function removePropFromRow(row: ShotTableRow, index: number) {
  row.prop_ids.splice(index, 1)
  recalcReferenceIds(row)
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
