<template>
  <div class="min-h-screen pt-11">
    <AppHeader title="资产管理" />
    <input
      ref="replaceFileInputRef"
      type="file"
      accept="image/*"
      class="hidden"
      @change="handleReplaceFileChange"
    />

    <main class="px-6 py-6 max-w-7xl mx-auto space-y-5">
      <section class="grid grid-cols-12 gap-4">
        <aside class="col-span-12 lg:col-span-2 card p-3">
          <div class="space-y-2">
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
          </div>

          <!-- 左侧分类是资产管理的固定操作区，新增和迁移放这里，主内容区只保留真正要维护的数据。 -->
          <div class="mt-5 space-y-2 border-t border-line pt-4">
            <button class="btn-primary w-full text-sm justify-center" @click="openCreateEntity">新增资产</button>
            <button
              class="btn-secondary w-full text-sm justify-center"
              :disabled="migratingLegacy"
              @click="migrateLegacyReferences"
            >
              {{ migratingLegacy ? '迁移中...' : '迁移旧素材' }}
            </button>
            <p v-if="migrationMessage" class="text-xs text-success leading-relaxed">{{ migrationMessage }}</p>
            <p v-if="migrationError" class="text-xs text-danger leading-relaxed">{{ migrationError }}</p>
          </div>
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
            <div
              v-for="entity in entities"
              :key="entity.id"
              class="w-full rounded-lg border p-3 transition-colors"
              :class="selectedEntity?.id === entity.id ? 'border-brand-500/50 bg-brand-50/60' : 'border-line bg-bg-panel hover:bg-bg-elevated'"
            >
              <div class="flex items-start justify-between gap-3">
                <button class="min-w-0 flex-1 text-left" @click="selectedEntityId = entity.id">
                  <div class="font-medium text-ink-primary truncate">{{ entity.display_name }}</div>
                </button>
                <div class="shrink-0 flex items-center gap-1.5">
                  <span class="rounded-full px-2 py-0.5 text-xs border border-line text-ink-secondary">{{ entity.aliases.length }} 别名</span>
                  <button
                    class="rounded-full border border-line px-2 py-0.5 text-xs text-ink-secondary hover:border-line-hover hover:text-ink-primary"
                    title="编辑资料"
                    @click="openEditEntity(entity)"
                  >
                    编辑
                  </button>
                  <button
                    class="rounded-full border border-danger/30 px-2 py-0.5 text-xs text-danger hover:border-danger/60"
                    title="删除资产"
                    :disabled="deletingEntityId === entity.id"
                    @click="deleteEntity(entity)"
                  >
                    {{ deletingEntityId === entity.id ? '删...' : '删' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="col-span-12 lg:col-span-6 card p-5 min-h-[520px]">
          <div v-if="!selectedEntity" class="h-full min-h-[420px] flex items-center justify-center text-sm text-ink-muted">
            选择一个资产后，可以维护别名、变体和上传文件。
          </div>

          <div v-else class="space-y-5">
            <div class="rounded-lg border border-line p-4">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <h4 class="font-medium text-ink-primary">{{ selectedEntity.display_name }}</h4>
                  <p class="mt-1 text-xs text-ink-muted">{{ typeLabel(selectedEntity.type) }}</p>
                </div>
                <button class="btn-secondary text-xs px-3 py-1.5 shrink-0" @click="openEditEntity(selectedEntity)">编辑资料</button>
              </div>
              <div class="mt-3 space-y-3 text-sm">
                <div>
                  <div class="text-xs text-ink-muted mb-1">资产描述</div>
                  <p class="text-ink-secondary whitespace-pre-wrap">{{ selectedBaseDescription || '暂无描述' }}</p>
                </div>
                <div>
                  <div class="text-xs text-ink-muted mb-1">Seedance参考规则</div>
                  <p class="text-ink-secondary whitespace-pre-wrap">{{ selectedSeedanceRule || '未填写，生成时不会额外追加场景布局说明。' }}</p>
                </div>
              </div>
            </div>

            <!-- 美术查看资产时最先关心图片/文件是否正确，所以文件版本放在详情顶部。 -->
            <div
              class="rounded-lg border p-4 transition-colors"
              :class="fileDragOver ? 'border-brand-500 bg-brand-50/30' : 'border-line'"
              @dragover.prevent="fileDragOver = true"
              @dragleave="fileDragOver = false"
              @drop.prevent="handleFileDrop"
            >
              <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h4 class="font-medium text-ink-primary">文件版本</h4>
                  <p class="text-xs text-ink-muted mt-1">点击上传，或把文件直接拖到这里。</p>
                </div>
                <button
                  class="btn-primary text-sm"
                  :disabled="saving"
                  title="点击选择文件，也可以把文件拖到文件版本区域"
                  @click="openUploadDialog"
                >
                  {{ saving ? '上传中...' : '上传文件' }}
                </button>
              </div>
              <p v-if="fileUploadError" class="mb-3 text-xs text-danger">{{ fileUploadError }}</p>

              <div v-if="selectedEntity.files.length === 0" class="rounded-lg bg-bg-elevated border border-line p-4 text-sm text-ink-muted">
                暂无文件。可以点击上传，或直接拖拽文件到这里。
              </div>

              <div v-else class="grid grid-cols-2 md:grid-cols-3 gap-3">
                <article
                  v-for="file in selectedEntity.files"
                  :key="file.id"
                  role="button"
                  tabindex="0"
                  class="group relative aspect-square overflow-hidden rounded-lg border border-line bg-bg-elevated text-left transition-colors hover:border-brand-500/60"
                  :title="file.public_url && file.file_type === 'image' ? '点击放大查看' : file.display_name"
                  @click="openFilePreview(file)"
                  @keydown.enter.prevent="openFilePreview(file)"
                >
                  <div v-if="file.public_url && file.file_type === 'image'" class="h-full w-full bg-bg-panel">
                    <img :src="fileThumbnailUrl(file)" class="w-full h-full object-cover" :alt="file.display_name" loading="lazy" decoding="async" />
                  </div>
                  <div v-else-if="file.public_url && file.file_type === 'audio'" class="flex h-full w-full flex-col items-center justify-center gap-2 bg-bg-panel p-3">
                    <span class="flex h-12 w-12 items-center justify-center rounded-full border border-brand-500/30 bg-brand-50 text-sm text-brand-400">声音</span>
                    <span class="line-clamp-2 text-center text-xs text-ink-secondary">{{ file.display_name }}</span>
                    <audio :src="file.public_url" controls class="w-full max-w-[10rem]" @click.stop />
                  </div>
                  <div v-else class="h-full w-full bg-bg-panel" />
                  <div
                    v-if="file.public_url && file.file_type === 'image'"
                    class="absolute inset-0 flex items-center justify-center gap-2 bg-black/35 opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <button
                      class="rounded-full bg-black/55 px-3 py-1 text-xs text-white transition-colors hover:bg-black/75"
                      type="button"
                      @click.stop="openFilePreview(file)"
                    >
                      放大
                    </button>
                    <button
                      class="rounded-full bg-brand-500 px-3 py-1 text-xs text-white transition-colors hover:bg-brand-400 disabled:cursor-not-allowed disabled:opacity-60"
                      type="button"
                      :disabled="saving || replacingFileId === file.id"
                      @click.stop="openReplaceFile(file)"
                    >
                      {{ replacingFileId === file.id ? '替换中' : '替换' }}
                    </button>
                  </div>
                </article>
              </div>
            </div>

            <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div class="rounded-lg border border-line p-4">
                <div class="flex items-center justify-between gap-3 mb-3">
                  <h4 class="font-medium text-ink-primary">别名</h4>
                  <button class="btn-secondary text-xs px-3 py-1.5" @click="openAliasDialog">添加</button>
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
              <textarea
                v-model="entityForm.description"
                class="input min-h-[88px]"
                placeholder="简单说明资产用途、状态或注意事项。"
              />
            </div>
            <div>
              <label class="label">Seedance参考规则</label>
              <textarea
                v-model="entityForm.seedance_reference_rule"
                class="input min-h-[92px]"
                placeholder="例如：上图是鸟瞰布局，只看整体空间；下图是表演区域。或：左图是全景空间，右图是角色表演区。"
              />
              <p class="mt-1 text-xs text-ink-muted">生成 Seedance 预览/视频时会自动追加到对应资产的参考说明里。</p>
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
        v-if="previewFile"
        class="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-5"
        @click.self="previewFile = null"
      >
        <button
          class="absolute right-5 top-5 h-9 w-9 rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20"
          title="关闭"
          @click="previewFile = null"
        >
          ×
        </button>
        <img
          :src="previewFile.public_url"
          :alt="previewFile.display_name"
          class="max-h-[88vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
        />
      </div>
    </Transition>

    <Transition name="fade">
      <div
        v-if="aliasDialogOpen"
        class="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        @click.self="aliasDialogOpen = false"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-sm p-6">
          <h3 class="font-semibold text-ink-primary mb-4">新增别名</h3>
          <label class="label">别名</label>
          <input
            v-model="aliasForm.alias"
            class="input"
            placeholder="例如：小名、花名、旧称"
            @keyup.enter="saveAlias"
          />
          <div v-if="dialogError" class="mt-3 text-xs text-danger">{{ dialogError }}</div>
          <div class="flex justify-end gap-3 mt-5">
            <button class="btn-secondary" @click="aliasDialogOpen = false">取消</button>
            <button class="btn-primary" :disabled="saving" @click="saveAlias">{{ saving ? '保存中...' : '保存' }}</button>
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
                <option value="audio">声音</option>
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
              <textarea
                v-model="uploadForm.note"
                class="input min-h-[76px]"
                placeholder="例如：正面参考图 / 破坏后版本 / 局部细节。"
              />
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
  { value: 'audio', label: '声音' },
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
const selectedEntityDetail = ref<AssetCatalogEntity | null>(null)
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
const aliasDialogOpen = ref(false)
const variantDialogOpen = ref(false)
const uploadDialogOpen = ref(false)
const editingEntity = ref<AssetCatalogEntity | null>(null)
const deletingEntityId = ref('')
const uploadFileRef = ref<File | null>(null)
const replaceFileInputRef = ref<HTMLInputElement | null>(null)
const replaceFileTarget = ref<AssetCatalogEntity['files'][number] | null>(null)
const replacingFileId = ref('')
const fileDragOver = ref(false)
const fileUploadError = ref('')
const previewFile = ref<AssetCatalogEntity['files'][number] | null>(null)

const entityForm = reactive({
  type: 'character' as AssetCatalogType,
  display_name: '',
  description: '',
  seedance_reference_rule: '',
})

const aliasForm = reactive({
  alias: '',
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

const selectedEntity = computed(() => {
  if (selectedEntityDetail.value?.id === selectedEntityId.value) return selectedEntityDetail.value
  return entities.value.find((entity) => entity.id === selectedEntityId.value) ?? entities.value[0] ?? null
})
const selectedDescriptionParts = computed(() => splitSeedanceReferenceRule(selectedEntity.value?.description ?? ''))
const selectedBaseDescription = computed(() => selectedDescriptionParts.value.description)
const selectedSeedanceRule = computed(() => selectedDescriptionParts.value.seedance_reference_rule)

watch(selectedType, async () => {
  selectedEntityId.value = ''
  selectedEntityDetail.value = null
  await loadEntities()
})

watch(selectedEntity, (entity) => {
  if (entity && selectedEntityId.value !== entity.id) selectedEntityId.value = entity.id
})

watch(selectedEntityId, async (entityId) => {
  selectedEntityDetail.value = null
  if (!entityId) return
  await loadSelectedEntity(entityId)
})

function splitSeedanceReferenceRule(value: string) {
  const markerPattern = /(?:\n\s*)?【Seedance参考规则】([\s\S]*?)(?=\n【|$)/u
  const match = value.match(markerPattern)
  return {
    description: value.replace(markerPattern, '').trim(),
    seedance_reference_rule: match?.[1]?.trim() ?? '',
  }
}

function joinSeedanceReferenceRule(description: string, rule: string) {
  const base = description.trim()
  const normalizedRule = rule.trim()
  if (!normalizedRule) return base
  return [base, `【Seedance参考规则】${normalizedRule}`].filter(Boolean).join('\n')
}

function typeLabel(type: AssetCatalogType) {
  return assetTypes.find((item) => item.value === type)?.label ?? type
}

function variantTypeLabel(type: AssetVariantType) {
  return variantTypes.find((item) => item.value === type)?.label ?? type
}

function typeCount(type: AssetCatalogType) {
  return entities.value.filter((entity) => entity.type === type).length
}

async function loadEntities() {
  loading.value = true
  try {
    entities.value = await assetCatalogApi.listEntities({
      type: selectedType.value,
      q: keyword.value.trim() || undefined,
      summary: true,
    })
    if (!entities.value.some((entity) => entity.id === selectedEntityId.value)) {
      selectedEntityId.value = entities.value[0]?.id ?? ''
    } else if (selectedEntityId.value) {
      await loadSelectedEntity(selectedEntityId.value)
    }
  } finally {
    loading.value = false
  }
}

async function loadSelectedEntity(entityId = selectedEntityId.value) {
  if (!entityId) return
  selectedEntityDetail.value = await assetCatalogApi.getEntity(entityId)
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
  entityForm.seedance_reference_rule = ''
  dialogError.value = ''
  entityDialogOpen.value = true
}

function openEditEntity(entity = selectedEntity.value) {
  if (!entity) return
  selectedEntityId.value = entity.id
  editingEntity.value = entity
  entityForm.type = entity.type
  entityForm.display_name = entity.display_name
  const descriptionParts = splitSeedanceReferenceRule(entity.description)
  entityForm.description = descriptionParts.description
  entityForm.seedance_reference_rule = descriptionParts.seedance_reference_rule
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
          description: joinSeedanceReferenceRule(entityForm.description, entityForm.seedance_reference_rule),
        })
      : await assetCatalogApi.createEntity({
          type: entityForm.type,
          display_name: entityForm.display_name.trim(),
          description: joinSeedanceReferenceRule(entityForm.description, entityForm.seedance_reference_rule),
        })
    selectedType.value = saved.type
    await loadEntities()
    selectedEntityId.value = saved.id
    await loadSelectedEntity(saved.id)
    closeEntityDialog()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '保存失败'
  } finally {
    saving.value = false
  }
}

async function deleteEntity(entity: AssetCatalogEntity) {
  const ok = window.confirm(`确定删除资产「${entity.display_name}」吗？删除后会同时移除它的别名、变体和文件记录。`)
  if (!ok) return
  deletingEntityId.value = entity.id
  dialogError.value = ''
  try {
    await assetCatalogApi.deleteEntity(entity.id)
    if (selectedEntityId.value === entity.id) selectedEntityId.value = ''
    await loadEntities()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '删除资产失败'
  } finally {
    deletingEntityId.value = ''
  }
}

function openAliasDialog() {
  if (!selectedEntity.value) return
  aliasForm.alias = ''
  dialogError.value = ''
  aliasDialogOpen.value = true
}

async function saveAlias() {
  if (!selectedEntity.value) return
  if (!aliasForm.alias.trim()) {
    dialogError.value = '别名不能为空'
    return
  }
  saving.value = true
  dialogError.value = ''
  try {
    await assetCatalogApi.createAlias(selectedEntity.value.id, aliasForm.alias.trim())
    aliasDialogOpen.value = false
    await loadEntities()
    await loadSelectedEntity()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '新增别名失败'
  } finally {
    saving.value = false
  }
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
    await loadSelectedEntity()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '保存变体失败'
  } finally {
    saving.value = false
  }
}

function openUploadDialog() {
  uploadFileRef.value = null
  fileUploadError.value = ''
  uploadForm.file_type = selectedType.value === 'audio' ? 'audio' : 'image'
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

function openFilePreview(file: AssetCatalogEntity['files'][number]) {
  if (file.file_type !== 'image' || !file.public_url) return
  previewFile.value = file
}

function fileThumbnailUrl(file: AssetCatalogEntity['files'][number]) {
  return file.thumbnail_url || file.public_url || ''
}

function openReplaceFile(file: AssetCatalogEntity['files'][number]) {
  if (file.file_type !== 'image' && file.file_type !== 'reference') return
  replaceFileTarget.value = file
  fileUploadError.value = ''
  dialogError.value = ''
  if (replaceFileInputRef.value) replaceFileInputRef.value.value = ''
  replaceFileInputRef.value?.click()
}

async function handleReplaceFileChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  const targetFile = replaceFileTarget.value
  if (!file || !targetFile) return
  replacingFileId.value = targetFile.id
  saving.value = true
  fileUploadError.value = ''
  try {
    await assetCatalogApi.replaceFile(targetFile.id, file)
    if (previewFile.value?.id === targetFile.id) previewFile.value = null
    await loadEntities()
    await loadSelectedEntity()
  } catch (err) {
    fileUploadError.value = err instanceof Error ? err.message : '替换图片失败'
  } finally {
    saving.value = false
    replacingFileId.value = ''
    replaceFileTarget.value = null
    target.value = ''
  }
}

function inferUploadFileType(file: File): AssetFileType {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  if (file.type.startsWith('audio/')) return 'audio'
  return 'reference'
}

async function handleFileDrop(event: DragEvent) {
  fileDragOver.value = false
  if (!selectedEntity.value) return
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length === 0) return
  saving.value = true
  fileUploadError.value = ''
  try {
    for (const file of files) {
      await assetCatalogApi.uploadFile({
        entity_id: selectedEntity.value.id,
        file_type: inferUploadFileType(file),
        file,
        display_name: file.name,
        note: '拖拽上传到生产资产库。',
      })
    }
    await loadEntities()
    await loadSelectedEntity()
  } catch (err) {
    fileUploadError.value = err instanceof Error ? err.message : '拖拽上传失败'
  } finally {
    saving.value = false
  }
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
    await loadSelectedEntity()
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : '上传失败'
  } finally {
    saving.value = false
  }
}

onMounted(loadEntities)
</script>
