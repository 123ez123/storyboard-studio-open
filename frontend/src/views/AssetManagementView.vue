<template>
  <div class="min-h-screen pt-11">
    <AppHeader title="资产管理" />

    <main class="px-6 py-6 max-w-7xl mx-auto space-y-5">
      <section class="card p-5">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 class="font-semibold text-ink-primary">生产资产库</h2>
            <p class="text-sm text-ink-muted mt-1">美术维护角色、场景、道具的别名、变体和文件版本，后续用于分镜自动绑定。</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              class="btn-secondary text-sm"
              :disabled="migratingLegacy"
              @click="migrateLegacyReferences"
            >
              {{ migratingLegacy ? '迁移中...' : '迁移旧素材' }}
            </button>
            <button class="btn-primary text-sm" @click="openCreateEntity">新增资产</button>
          </div>
        </div>
        <p v-if="migrationMessage" class="mt-3 text-xs text-success">{{ migrationMessage }}</p>
        <p v-if="migrationError" class="mt-3 text-xs text-danger">{{ migrationError }}</p>
      </section>

      <section class="grid grid-cols-12 gap-4">
        <aside class="col-span-12 lg:col-span-2 card p-3 space-y-2">
          <button
            v-for="type in assetTypes"
            :key="type.value"
            class="w-full flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors"
            :class="selectedType === type.value ? 'bg-brand-50 text-brand-400' : 'text-ink-secondary hover:bg-bg-elevated hover:text-ink-primary'"
            @click="selectedType = type.value"
          >
            <span>{{ type.label }}</span>
            <span class="text-xs">{{ typeCount(type.value) }}</span>
          </button>
        </aside>

        <section class="col-span-12 lg:col-span-4 card p-4">
          <div class="flex items-center gap-3 mb-4">
            <input v-model="keyword" class="input" placeholder="搜索资产、别名、变体" @keyup.enter="loadEntities" />
            <button class="btn-secondary text-sm shrink-0" @click="loadEntities">搜索</button>
          </div>

          <div v-if="loading" class="py-12 flex justify-center">
            <div class="w-7 h-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
          </div>

          <div v-else-if="entities.length === 0" class="rounded-lg border border-line bg-bg-elevated p-5 text-sm text-ink-muted">
            还没有资产。可以先创建“小明”“城门”这类实体，再添加别名、变体和文件。
          </div>

          <div v-else class="space-y-2 max-h-[640px] overflow-y-auto pr-1">
            <button
              v-for="entity in entities"
              :key="entity.id"
              class="w-full text-left rounded-lg border p-3 transition-colors"
              :class="selectedEntity?.id === entity.id ? 'border-brand-500/50 bg-brand-50/60' : 'border-line bg-bg-panel hover:bg-bg-elevated'"
              @click="selectedEntityId = entity.id"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="font-medium text-ink-primary truncate">{{ entity.display_name }}</div>
                  <div class="mt-1 text-xs text-ink-muted">{{ typeLabel(entity.type) }} · {{ entity.variants.length }} 个变体 · {{ entity.files.length }} 个文件</div>
                </div>
                <span class="rounded-full px-2 py-0.5 text-xs border border-line text-ink-secondary">{{ entity.aliases.length }} 别名</span>
              </div>
              <p v-if="entity.description" class="mt-2 text-xs text-ink-secondary line-clamp-2">{{ entity.description }}</p>
            </button>
          </div>
        </section>

        <section class="col-span-12 lg:col-span-6 card p-5 min-h-[520px]">
          <div v-if="!selectedEntity" class="h-full min-h-[420px] flex items-center justify-center text-sm text-ink-muted">
            选择一个资产后，可以维护别名、变体和上传文件。
          </div>

          <div v-else class="space-y-5">
            <div class="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <h3 class="text-lg font-semibold text-ink-primary truncate">{{ selectedEntity.display_name }}</h3>
                  <span class="rounded-full px-2 py-0.5 text-xs bg-bg-elevated text-ink-secondary border border-line">{{ typeLabel(selectedEntity.type) }}</span>
                </div>
                <p class="mt-1 text-sm text-ink-muted">{{ selectedEntity.description || '暂无描述' }}</p>
              </div>
              <button class="btn-secondary text-sm" @click="openEditEntity">编辑资料</button>
            </div>

            <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div class="rounded-lg border border-line p-4">
                <div class="flex items-center justify-between gap-3 mb-3">
                  <h4 class="font-medium text-ink-primary">别名</h4>
                  <button class="btn-secondary text-xs px-3 py-1.5" @click="addAlias">添加</button>
                </div>
                <div class="flex flex-wrap gap-2">
                  <span
                    v-for="alias in selectedEntity.aliases"
                    :key="alias.id"
                    class="rounded-full border border-line bg-bg-elevated px-2.5 py-1 text-xs text-ink-secondary"
                  >
                    {{ alias.alias }}
                  </span>
                  <span v-if="selectedEntity.aliases.length === 0" class="text-xs text-ink-muted">暂无别名</span>
                </div>
              </div>

              <div class="rounded-lg border border-line p-4">
                <div class="flex items-center justify-between gap-3 mb-3">
                  <h4 class="font-medium text-ink-primary">变体</h4>
                  <button class="btn-secondary text-xs px-3 py-1.5" @click="openVariantDialog">添加</button>
                </div>
                <div class="space-y-2">
                  <div
                    v-for="variant in selectedEntity.variants"
                    :key="variant.id"
                    class="rounded-lg bg-bg-elevated border border-line px-3 py-2"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-sm text-ink-primary truncate">{{ variant.name }}</span>
                      <span v-if="variant.is_default" class="text-xs text-success">默认</span>
                    </div>
                    <div class="mt-1 text-xs text-ink-muted">{{ variantTypeLabel(variant.variant_type) }}</div>
                    <div v-if="variant.tags.length" class="mt-2 flex flex-wrap gap-1">
                      <span v-for="tag in variant.tags" :key="tag" class="rounded bg-bg-panel px-1.5 py-0.5 text-[11px] text-ink-muted">{{ tag }}</span>
                    </div>
                  </div>
                  <span v-if="selectedEntity.variants.length === 0" class="text-xs text-ink-muted">暂无变体</span>
                </div>
              </div>
            </div>

            <div class="rounded-lg border border-line p-4">
              <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h4 class="font-medium text-ink-primary">文件版本</h4>
                  <p class="text-xs text-ink-muted mt-1">这些文件可被分镜自动绑定，也可在精修页作为生成素材调用。</p>
                </div>
                <button class="btn-primary text-sm" @click="openUploadDialog">上传文件</button>
              </div>

              <div v-if="selectedEntity.files.length === 0" class="rounded-lg bg-bg-elevated border border-line p-4 text-sm text-ink-muted">
                暂无文件。可以上传角色参考图、场景图、道具图、视频或模型文件。
              </div>

              <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div
                  v-for="file in selectedEntity.files"
                  :key="file.id"
                  class="rounded-lg border border-line bg-bg-elevated p-3"
                >
                  <div v-if="file.public_url && file.file_type === 'image'" class="mb-3 aspect-video rounded-lg overflow-hidden bg-bg-panel">
                    <img :src="file.public_url" class="w-full h-full object-cover" :alt="file.display_name" />
                  </div>
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <div class="text-sm text-ink-primary truncate">{{ file.display_name }}</div>
                      <div class="mt-1 text-xs text-ink-muted">v{{ file.version }} · {{ fileTypeLabel(file.file_type) }}</div>
                    </div>
                    <span class="text-xs text-ink-muted">{{ formatDate(file.uploaded_at) }}</span>
                  </div>
                  <p v-if="file.note" class="mt-2 text-xs text-ink-secondary line-clamp-2">{{ file.note }}</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </section>
    </main>

    <Transition name="fade">
      <div
        v-if="entityDialogOpen"
        class="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="closeEntityDialog"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-md p-6">
          <h3 class="font-semibold text-ink-primary mb-4">{{ editingEntity ? '编辑资产' : '新增资产' }}</h3>
          <div class="space-y-3">
            <div>
              <label class="label">资产类型</label>
              <select v-model="entityForm.type" class="input">
                <option v-for="type in assetTypes" :key="type.value" :value="type.value">{{ type.label }}</option>
              </select>
            </div>
            <div>
              <label class="label">显示名称</label>
              <input v-model="entityForm.display_name" class="input" placeholder="小明 / 城门 / 魔法剑" />
            </div>
            <div>
              <label class="label">描述</label>
              <textarea v-model="entityForm.description" class="input min-h-[88px]" placeholder="简单说明资产用途、状态或注意事项" />
            </div>
          </div>
          <div v-if="dialogError" class="mt-3 text-xs text-danger">{{ dialogError }}</div>
          <div class="flex justify-end gap-3 mt-5">
            <button class="btn-secondary" @click="closeEntityDialog">取消</button>
            <button class="btn-primary" :disabled="saving" @click="saveEntity">{{ saving ? '保存中...' : '保存' }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="fade">
      <div
        v-if="variantDialogOpen"
        class="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="variantDialogOpen = false"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-md p-6">
          <h3 class="font-semibold text-ink-primary mb-4">新增变体</h3>
          <div class="space-y-3">
            <div>
              <label class="label">变体名称</label>
              <input v-model="variantForm.name" class="input" placeholder="校服 / 战斗服 / 破坏后" />
            </div>
            <div>
              <label class="label">变体类型</label>
              <select v-model="variantForm.variant_type" class="input">
                <option v-for="item in variantTypes" :key="item.value" :value="item.value">{{ item.label }}</option>
              </select>
            </div>
            <div>
              <label class="label">标签</label>
              <input v-model="variantForm.tagsText" class="input" placeholder="用逗号分隔：夜晚,破坏后,雨天" />
            </div>
            <label class="flex items-center gap-2 text-sm text-ink-secondary">
              <input v-model="variantForm.is_default" type="checkbox" class="accent-brand-500" />
              设为默认变体
            </label>
          </div>
          <div v-if="dialogError" class="mt-3 text-xs text-danger">{{ dialogError }}</div>
          <div class="flex justify-end gap-3 mt-5">
            <button class="btn-secondary" @click="variantDialogOpen = false">取消</button>
            <button class="btn-primary" :disabled="saving" @click="saveVariant">{{ saving ? '保存中...' : '保存' }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="fade">
      <div
        v-if="uploadDialogOpen"
        class="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="uploadDialogOpen = false"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-md p-6">
          <h3 class="font-semibold text-ink-primary mb-4">上传资产文件</h3>
          <div class="space-y-3">
            <div>
              <label class="label">文件</label>
              <input type="file" class="input" @change="handleFileChange" />
            </div>
            <div>
              <label class="label">文件类型</label>
              <select v-model="uploadForm.file_type" class="input">
                <option value="image">图片</option>
                <option value="video">视频</option>
                <option value="model">模型</option>
                <option value="texture">贴图</option>
                <option value="reference">参考</option>
                <option value="other">其他</option>
              </select>
            </div>
            <div>
              <label class="label">绑定变体</label>
              <select v-model="uploadForm.variant_id" class="input">
                <option value="">不指定</option>
                <option v-for="variant in selectedEntity?.variants ?? []" :key="variant.id" :value="variant.id">{{ variant.name }}</option>
              </select>
            </div>
            <div>
              <label class="label">显示名称</label>
              <input v-model="uploadForm.display_name" class="input" placeholder="不填则使用文件名" />
            </div>
            <div>
              <label class="label">备注</label>
              <textarea v-model="uploadForm.note" class="input min-h-[76px]" placeholder="例如：正面参考图 / 破坏后版本 / 第一次提交" />
            </div>
          </div>
          <div v-if="dialogError" class="mt-3 text-xs text-danger">{{ dialogError }}</div>
          <div class="flex justify-end gap-3 mt-5">
            <button class="btn-secondary" @click="uploadDialogOpen = false">取消</button>
            <button class="btn-primary" :disabled="saving" @click="uploadFile">{{ saving ? '上传中...' : '上传' }}</button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import { assetCatalogApi } from '@/api/assetCatalog'
import type {
  AssetCatalogEntity,
  AssetCatalogType,
  AssetFileType,
  AssetVariantType,
} from '@/types'

const assetTypes: { value: AssetCatalogType; label: string }[] = [
  { value: 'character', label: '角色' },
  { value: 'scene', label: '场景' },
  { value: 'prop', label: '道具' },
  { value: 'costume', label: '服装' },
  { value: 'effect', label: '特效' },
  { value: 'reference', label: '参考图' },
  { value: 'video', label: '视频' },
]

const variantTypes: { value: AssetVariantType; label: string }[] = [
  { value: 'default', label: '默认' },
  { value: 'costume', label: '服装' },
  { value: 'state', label: '状态' },
  { value: 'time', label: '时间' },
  { value: 'damage', label: '破损' },
  { value: 'transformation', label: '变身' },
  { value: 'weather', label: '天气' },
  { value: 'style', label: '风格' },
]

const entities = ref<AssetCatalogEntity[]>([])
const selectedEntityId = ref('')
const selectedType = ref<AssetCatalogType>('character')
const keyword = ref('')
const loading = ref(false)
const saving = ref(false)
const migratingLegacy = ref(false)
const dialogError = ref('')
const migrationMessage = ref('')
const migrationError = ref('')
const entityDialogOpen = ref(false)
const variantDialogOpen = ref(false)
const uploadDialogOpen = ref(false)
const editingEntity = ref<AssetCatalogEntity | null>(null)
const uploadFileRef = ref<File | null>(null)

const entityForm = reactive({
  type: 'character' as AssetCatalogType,
  display_name: '',
  description: '',
})

const variantForm = reactive({
  name: '',
  variant_type: 'default' as AssetVariantType,
  tagsText: '',
  is_default: false,
})

const uploadForm = reactive({
  file_type: 'image' as AssetFileType,
  variant_id: '',
  display_name: '',
  note: '',
})

const selectedEntity = computed(() => entities.value.find((entity) => entity.id === selectedEntityId.value) ?? entities.value[0] ?? null)

watch(selectedType, async () => {
  selectedEntityId.value = ''
  await loadEntities()
})

watch(selectedEntity, (entity) => {
  if (entity && selectedEntityId.value !== entity.id) selectedEntityId.value = entity.id
})

function typeLabel(type: AssetCatalogType) {
  return assetTypes.find((item) => item.value === type)?.label ?? type
}

function variantTypeLabel(type: AssetVariantType) {
  return variantTypes.find((item) => item.value === type)?.label ?? type
}

function fileTypeLabel(type: AssetFileType) {
  const labels: Record<AssetFileType, string> = {
    image: '图片',
    video: '视频',
    model: '模型',
    texture: '贴图',
    reference: '参考',
    other: '其他',
  }
  return labels[type]
}

function typeCount(type: AssetCatalogType) {
  return entities.value.filter((entity) => entity.type === type).length
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('zh-CN')
}

async function loadEntities() {
  loading.value = true
  try {
    entities.value = await assetCatalogApi.listEntities({ type: selectedType.value, q: keyword.value.trim() || undefined })
    if (!entities.value.some((entity) => entity.id === selectedEntityId.value)) {
      selectedEntityId.value = entities.value[0]?.id ?? ''
    }
  } finally {
    loading.value = false
  }
}

async function migrateLegacyReferences() {
  migratingLegacy.value = true
  migrationMessage.value = ''
  migrationError.value = ''
  try {
    const result = await assetCatalogApi.migrateLegacyReferences()
    migrationMessage.value = `迁移完成：共 ${result.total} 个，新增 ${result.migrated} 个，跳过 ${result.skipped} 个，失败 ${result.failed} 个。`
    await loadEntities()
  } catch (err) {
    migrationError.value = err instanceof Error ? err.message : '迁移旧素材失败'
  } finally {
    migratingLegacy.value = false
  }
}

function openCreateEntity() {
  editingEntity.value = null
  entityForm.type = selectedType.value
  entityForm.display_name = ''
  entityForm.description = ''
  dialogError.value = ''
  entityDialogOpen.value = true
}

function openEditEntity() {
  if (!selectedEntity.value) return
  editingEntity.value = selectedEntity.value
  entityForm.type = selectedEntity.value.type
  entityForm.display_name = selectedEntity.value.display_name
  entityForm.description = selectedEntity.value.description
  dialogError.value = ''
  entityDialogOpen.value = true
}

function closeEntityDialog() {
  entityDialogOpen.value = false
  editingEntity.value = null
  dialogError.value = ''
}

async function saveEntity() {
  if (!entityForm.display_name.trim()) {
    dialogError.value = '资产名称必须填写'
    return
  }
  saving.value = true
  dialogError.value = ''
  try {
    const saved = editingEntity.value
      ? await assetCatalogApi.updateEntity(editingEntity.value.id, {
          type: entityForm.type,
          display_name: entityForm.display_name.trim(),
          description: entityForm.description.trim(),
        })
      : await assetCatalogApi.createEntity({
          type: entityForm.type,
          display_name: entityForm.display_name.trim(),
          description: entityForm.description.trim(),
        })
    selectedType.value = saved.type
    await loadEntities()
    selectedEntityId.value = saved.id
    closeEntityDialog()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '保存失败'
  } finally {
    saving.value = false
  }
}

async function addAlias() {
  if (!selectedEntity.value) return
  const alias = window.prompt('请输入别名，例如：王小明、明明、北门')
  if (!alias?.trim()) return
  await assetCatalogApi.createAlias(selectedEntity.value.id, alias.trim())
  await loadEntities()
}

function openVariantDialog() {
  variantForm.name = ''
  variantForm.variant_type = 'default'
  variantForm.tagsText = ''
  variantForm.is_default = false
  dialogError.value = ''
  variantDialogOpen.value = true
}

async function saveVariant() {
  if (!selectedEntity.value) return
  if (!variantForm.name.trim()) {
    dialogError.value = '变体名称必须填写'
    return
  }
  saving.value = true
  dialogError.value = ''
  try {
    await assetCatalogApi.createVariant(selectedEntity.value.id, {
      name: variantForm.name.trim(),
      variant_type: variantForm.variant_type,
      tags: variantForm.tagsText.split(/[，,]/).map((item) => item.trim()).filter(Boolean),
      is_default: variantForm.is_default,
    })
    variantDialogOpen.value = false
    await loadEntities()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '保存变体失败'
  } finally {
    saving.value = false
  }
}

function openUploadDialog() {
  uploadFileRef.value = null
  uploadForm.file_type = 'image'
  uploadForm.variant_id = ''
  uploadForm.display_name = ''
  uploadForm.note = ''
  dialogError.value = ''
  uploadDialogOpen.value = true
}

function handleFileChange(event: Event) {
  const target = event.target as HTMLInputElement
  uploadFileRef.value = target.files?.[0] ?? null
}

async function uploadFile() {
  if (!selectedEntity.value || !uploadFileRef.value) {
    dialogError.value = '请选择要上传的文件'
    return
  }
  saving.value = true
  dialogError.value = ''
  try {
    await assetCatalogApi.uploadFile({
      entity_id: selectedEntity.value.id,
      variant_id: uploadForm.variant_id || undefined,
      file_type: uploadForm.file_type,
      file: uploadFileRef.value,
      display_name: uploadForm.display_name.trim() || undefined,
      note: uploadForm.note.trim() || undefined,
    })
    uploadDialogOpen.value = false
    await loadEntities()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '上传失败'
  } finally {
    saving.value = false
  }
}

onMounted(loadEntities)
</script>
