<template>
  <div class="min-h-screen pt-11 dot-grid">
    <AppHeader title="美术制作">
      <template #actions>
        <button class="btn-secondary text-xs px-3 py-1.5" :disabled="loading || extracting" @click="loadData">
          刷新
        </button>
        <button v-if="canEditArt" class="btn-primary text-xs px-3 py-1.5" :disabled="extracting" @click="extractFromScript">
          {{ extracting ? '提取中...' : '从当前剧本提取' }}
        </button>
      </template>
    </AppHeader>

    <main class="max-w-[1700px] mx-auto px-6 py-6 space-y-5">
      <section class="card p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">{{ canEditArt ? '美术资产草稿工作台' : '导演美术审核台' }}</h2>
          <p class="mt-1 text-xs text-ink-muted">美术提交审核后由导演确认；只有导演通过的正式资产，后续分镜生产才可使用。</p>
        </div>
        <div class="flex flex-wrap gap-2 text-xs">
          <span class="rounded-full bg-bg-elevated border border-line px-3 py-1">总计 {{ items.length }}</span>
          <span class="rounded-full bg-warning-bg text-warning border border-warning/20 px-3 py-1">待核对 {{ countStatus('pending') }}</span>
          <span class="rounded-full bg-brand-50 text-brand-400 border border-brand-500/20 px-3 py-1">待生成 {{ eligibleItems.length }}</span>
          <span class="rounded-full bg-warning-bg text-warning border border-warning/20 px-3 py-1">待导演审核 {{ countInReview }}</span>
          <span class="rounded-full bg-success-bg text-success border border-success/20 px-3 py-1">已发布 {{ countSubmitted }}</span>
        </div>
      </section>

      <section v-if="items.length && canEditArt" class="card p-4 flex flex-wrap items-end gap-3">
        <div>
          <label class="label">资产类型</label>
          <select v-model="filterType" class="input text-sm min-w-28">
            <option value="">全部</option>
            <option value="character">人物</option>
            <option value="scene">场景</option>
            <option value="prop">道具</option>
          </select>
        </div>
        <div>
          <label class="label">生成模型</label>
          <select v-model="generateOptions.model" class="input text-sm min-w-48">
            <option v-for="model in ART_IMAGE_MODELS" :key="model.value" :value="model.value">
              {{ model.label }}
            </option>
          </select>
        </div>
        <div v-if="usesResolution">
          <label class="label">清晰度</label>
          <select v-model="generateOptions.imageSize" class="input text-sm min-w-24">
            <option value="1k">1K</option>
            <option value="2k">2K</option>
            <option value="4k">4K</option>
          </select>
        </div>
        <div>
          <label class="label">画幅</label>
          <select v-model="generateOptions.aspectRatio" class="input text-sm min-w-32">
            <option value="1:1">1:1 设定图</option>
            <option value="3:2">3:2 横图</option>
            <option value="2:3">2:3 竖图</option>
            <option value="16:9">16:9 横屏</option>
          </select>
        </div>
        <div class="flex-1" />
        <label class="flex items-center gap-2 text-xs text-ink-secondary pb-2">
          <input type="checkbox" :checked="allEligibleSelected" class="accent-brand-500" @change="toggleAllEligible" />
          选择全部待生成
        </label>
        <button class="btn-primary text-sm" :disabled="batchSubmitting || selectedEligibleIds.length === 0" @click="batchGenerate">
          {{ batchSubmitting ? '提交中...' : `确认批量生成 (${selectedEligibleIds.length})` }}
        </button>
        <p class="basis-full text-xs text-ink-muted">{{ selectedModelDesc }}</p>
        <p v-if="selectedEligibleIds.length" class="basis-full text-xs text-warning">
          本次会真实生成 {{ selectedEligibleIds.length }} 张图片（全新资产 {{ selectedNewAssetCount }} 张，新变体 {{ selectedVariantCount }} 张），会消耗生图额度。请先删除重复项，并确认可复用资产已改为复用。
        </p>
        <p v-if="modelNeedsReference" class="basis-full text-xs text-warning">
          该模型需要参考图：制作已有资产的新变体会沿用此模型；制作全新资产首图时，系统会自动改用文生图模型起稿。
        </p>
      </section>

      <div v-if="message" class="rounded-lg border border-success/25 bg-success-bg px-4 py-3 text-sm text-success">{{ message }}</div>
      <div v-if="error" class="rounded-lg border border-danger/25 bg-danger-bg px-4 py-3 text-sm text-danger">{{ error }}</div>

      <div v-if="loading" class="flex justify-center py-24">
        <div class="h-7 w-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
      </div>
      <section v-else-if="items.length === 0" class="card p-12 text-center">
        <p class="text-ink-primary font-medium">还没有美术清单</p>
        <p class="text-sm text-ink-muted mt-2">点击“从当前剧本提取”，系统会先建立可编辑草稿，不会改动现有分镜卡片。</p>
      </section>

      <section v-else class="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <article v-for="item in visibleItems" :key="item.id" class="card p-4 space-y-4" :class="item.status === 'removed' ? 'opacity-60' : ''">
          <div class="flex items-start gap-3">
            <input
              v-if="canEditArt"
              type="checkbox"
              class="mt-1 accent-brand-500"
              :checked="selectedIds.has(item.id)"
              :disabled="!canGenerate(item)"
              title="只允许勾选已确认需要生成的卡片"
              @change="toggleSelected(item)"
            />
            <div class="flex-1 grid grid-cols-[7rem_1fr] gap-2">
              <select v-model="item.type" class="input text-sm" :disabled="itemReadOnly(item)">
                <option value="character">人物</option>
                <option value="scene">场景</option>
                <option value="prop">道具</option>
              </select>
              <input v-model="item.name" class="input text-sm font-medium" :disabled="itemReadOnly(item)" placeholder="资产名称" />
            </div>
            <span class="rounded-full border px-2.5 py-1 text-xs shrink-0" :class="statusClass(item)">
              {{ statusLabel(item) }}
            </span>
          </div>

          <div class="grid sm:grid-cols-[1fr_9rem] gap-3">
            <div>
              <label class="label">剧本提取描述，可修改</label>
              <textarea v-model="item.description" class="input min-h-[68px] text-sm" :disabled="itemReadOnly(item)" placeholder="人物外形、场景结构或道具特点" />
            </div>
            <div>
              <label class="label">状态/变体</label>
              <input v-model="item.variant_name" class="input text-sm" :disabled="itemReadOnly(item)" placeholder="默认 / 夜晚 / 战斗服" />
            </div>
          </div>

          <div class="rounded-lg border border-line bg-bg-elevated/50 p-3 space-y-3">
            <label class="label">生成前人工确认</label>
            <div class="grid md:grid-cols-[10.5rem_1fr] gap-2">
              <select v-model="item.decision" class="input text-sm" :disabled="itemReadOnly(item)" @change="decisionChanged(item)">
                <option value="pending">待核对</option>
                <option value="reuse">使用已有资产</option>
                <option value="new_variant">为已有资产做新变体</option>
                <option value="new_asset">制作全新资产</option>
                <option value="removed">本次不需要</option>
              </select>
              <select
                v-if="item.decision === 'reuse' || item.decision === 'new_variant'"
                v-model="item.existing_entity_id"
                class="input text-sm"
                :disabled="itemReadOnly(item)"
                @change="existingEntityChanged(item)"
              >
                <option value="">选择资产库中的资产...</option>
                <option v-for="asset in catalogByType(item.type)" :key="asset.id" :value="asset.id">
                  {{ asset.display_name }}{{ likelySame(item, asset) ? '（名称可能重复）' : '' }}
                </option>
              </select>
              <p v-else class="px-3 py-2 text-xs text-ink-muted">
                {{ matchingAssets(item).length ? `发现 ${matchingAssets(item).length} 个名称接近的已有资产，请确认是否确实需要新制。` : '资产库未发现同名项。' }}
              </p>
            </div>

            <div v-if="selectedExistingEntity(item)" class="rounded-lg border border-line bg-bg-panel p-3 space-y-3">
              <div class="flex items-center justify-between gap-3">
                <p class="text-xs text-ink-secondary">已选资产：{{ selectedExistingEntity(item)?.display_name }}</p>
                <span class="text-[11px] text-ink-muted">请看图确认是否重复</span>
              </div>
              <div v-if="previewFiles(selectedExistingEntity(item)!).length" class="flex gap-2 overflow-x-auto">
                <figure
                  v-for="file in previewFiles(selectedExistingEntity(item)!)"
                  :key="file.id"
                  class="w-20 shrink-0"
                >
                  <img :src="file.public_url" class="w-20 h-20 rounded-lg border border-line object-cover bg-bg-elevated" :alt="file.display_name" />
                  <figcaption class="mt-1 text-[10px] text-ink-muted truncate">{{ fileVariantLabel(selectedExistingEntity(item)!, file) }}</figcaption>
                </figure>
              </div>
              <p v-else class="text-xs text-ink-muted">该资产暂时没有可预览的已审核图片。</p>
              <div v-if="item.decision === 'new_variant' && referenceVariants(selectedExistingEntity(item)!).length">
                <label class="label">选择本次生成参考的已有变体</label>
                <select v-model="item.existing_variant_id" class="input text-sm" :disabled="itemReadOnly(item)">
                  <option value="">自动选择默认/最新可用图</option>
                  <option v-for="variant in referenceVariants(selectedExistingEntity(item)!)" :key="variant.id" :value="variant.id">
                    {{ variant.name }}{{ variant.is_default ? '（默认）' : '' }}
                  </option>
                </select>
              </div>
            </div>

            <div v-else-if="matchingAssets(item).length" class="rounded-lg border border-warning/25 bg-warning-bg/30 p-3 space-y-3">
              <p class="text-xs text-warning">发现名称相近资产，请先看已有图再决定是否重新生成：</p>
              <div v-for="asset in matchingAssets(item).slice(0, 3)" :key="asset.id" class="flex items-center gap-3">
                <img
                  v-if="previewFiles(asset)[0]?.public_url"
                  :src="previewFiles(asset)[0].public_url"
                  class="w-14 h-14 rounded-lg border border-line object-cover bg-bg-elevated"
                  :alt="asset.display_name"
                />
                <div v-else class="w-14 h-14 rounded-lg border border-line bg-bg-elevated" />
                <div class="flex-1 min-w-0">
                  <p class="text-sm text-ink-primary truncate">{{ asset.display_name }}</p>
                  <div class="mt-1.5 flex gap-2">
                    <button v-if="canEditArt" class="btn-secondary text-xs px-2 py-1" @click="chooseExisting(item, asset, 'reuse')">直接使用</button>
                    <button v-if="canEditArt" class="btn-secondary text-xs px-2 py-1" @click="chooseExisting(item, asset, 'new_variant')">做新变体</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div>
            <label class="label">美术生成提示词，可修改后测试</label>
            <textarea v-model="item.prompt" class="input min-h-[108px] text-sm leading-relaxed" :disabled="itemReadOnly(item)" />
          </div>

          <div v-if="canEditArt" class="flex flex-wrap gap-2">
            <button class="btn-secondary text-sm" :disabled="savingIds.has(item.id) || itemReadOnly(item)" @click="saveItem(item)">
              {{ savingIds.has(item.id) ? '保存中...' : '保存修改' }}
            </button>
            <button
              class="btn-primary text-sm"
              :disabled="generatingIds.has(item.id) || !canGenerate(item)"
              @click="testGenerate(item)"
            >
              {{ generatingIds.has(item.id) || item.status === 'generating' ? '生成中...' : '测试生成' }}
            </button>
            <button
              v-if="item.decision === 'reuse' && !itemReadOnly(item)"
              class="btn-primary text-sm"
              :disabled="!item.existing_entity_id"
              @click="submitForReview(item)"
            >
              提交导演确认
            </button>
          </div>

          <div v-if="item.versions.length" class="border-t border-line pt-3">
            <div class="flex items-center justify-between mb-2">
              <span class="text-xs text-ink-muted">测试/生成结果，选择满意图后入库</span>
              <button
                v-if="canEditArt && !itemReadOnly(item)"
                class="btn-primary text-xs px-3 py-1.5"
                :disabled="!item.selected_version || submittingIds.has(item.id)"
                @click="submitForReview(item)"
              >
                {{ submittingIds.has(item.id) ? '提交中...' : '提交导演审核' }}
              </button>
            </div>
            <div class="grid grid-cols-3 sm:grid-cols-4 gap-2">
              <button
                v-for="version in item.versions"
                :key="version.version"
                class="relative overflow-hidden rounded-lg border bg-bg-elevated aspect-video"
                :class="item.selected_version === version.version ? 'border-brand-500 ring-1 ring-brand-500/50' : 'border-line'"
                :disabled="itemReadOnly(item)"
                @click="selectVersion(item, version.version)"
              >
                <img :src="version.public_url" class="w-full h-full object-cover" :alt="`${item.name} v${version.version}`" />
                <span class="absolute left-1 bottom-1 rounded bg-black/60 text-white text-[10px] px-1.5 py-0.5">v{{ version.version }}</span>
                <span v-if="item.selected_version === version.version" class="absolute right-1 top-1 rounded bg-brand-500 text-white text-[10px] px-1.5 py-0.5">已选</span>
              </button>
            </div>
          </div>

          <div v-if="item.status === 'review' || item.status === 'changes_requested' || item.status === 'submitted'" class="rounded-lg border border-line bg-bg-elevated/50 p-3 space-y-3">
            <div class="flex items-center justify-between gap-3">
              <span class="text-sm font-medium text-ink-primary">导演审核</span>
              <span class="text-xs text-ink-muted">{{ item.reviewer_name ? `审核人：${item.reviewer_name}` : '等待导演处理' }}</span>
            </div>
            <p v-if="item.review_note" class="text-sm text-ink-secondary whitespace-pre-wrap">意见：{{ item.review_note }}</p>
            <div v-if="item.status === 'review' && canReviewArt" class="space-y-2">
              <textarea v-model="reviewNotes[item.id]" class="input min-h-[64px] text-sm" placeholder="通过可选填备注；退回修改时必须填写意见" />
              <div class="flex gap-2">
                <button class="btn-primary text-sm" :disabled="reviewingIds.has(item.id)" @click="reviewItem(item, 'approve')">导演通过并发布</button>
                <button class="btn-secondary text-sm" :disabled="reviewingIds.has(item.id)" @click="reviewItem(item, 'changes_requested')">退回修改</button>
              </div>
            </div>
            <p v-else-if="item.status === 'review'" class="text-xs text-warning">已提交导演审核，审核期间不可继续修改。</p>
          </div>
        </article>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import AppHeader from '@/components/layout/AppHeader.vue'
import { artDesignApi } from '@/api/artDesign'
import { assetCatalogApi } from '@/api/assetCatalog'
import { tasksApi } from '@/api/tasks'
import { useAuthStore } from '@/stores/authStore'
import type { ArtDesignBoard, ArtDesignItem, ArtDesignType, AssetCatalogEntity, AssetCatalogFile } from '@/types'

const route = useRoute()
const auth = useAuthStore()
const projectId = computed(() => String(route.params.id ?? ''))
const board = ref<ArtDesignBoard | null>(null)
const catalog = ref<AssetCatalogEntity[]>([])
const loading = ref(false)
const extracting = ref(false)
const batchSubmitting = ref(false)
const filterType = ref<'' | ArtDesignType>('')
const selectedIds = ref(new Set<string>())
const savingIds = ref(new Set<string>())
const generatingIds = ref(new Set<string>())
const submittingIds = ref(new Set<string>())
const reviewingIds = ref(new Set<string>())
const reviewNotes = reactive<Record<string, string>>({})
const trackedTasks = ref(new Map<string, string>())
const message = ref('')
const error = ref('')
let pollTimer: ReturnType<typeof setInterval> | null = null

const generateOptions = reactive({
  // 中文说明：与当前分镜批量生成的默认选择保持一致，资产变体可以直接复用同一套模型效果。
  model: 'rh-image-g-2',
  imageSize: '2k',
  // 中文说明：资产设定图默认使用横屏，便于导演在审核和后续分镜阶段统一查看。
  aspectRatio: '16:9' as '1:1' | '2:3' | '3:2' | '16:9',
})

const ART_IMAGE_MODELS = [
  { value: '', label: '使用后端默认模型', desc: '读取后端 .env 中配置的生图模型。' },
  { value: 'nano-banana', label: 'Plato Nano', desc: '适合已有参考图的美术变体制作。' },
  { value: 'gpt-image-2', label: 'Plato GP2', desc: '支持文字直接生成首张设定图。' },
  { value: 'rh-image-x-official', label: 'RH X 官方', desc: 'RunningHub 文生图官方稳定版。' },
  { value: 'rh-image-x', label: 'RH X 低价', desc: 'RunningHub 文生图低价版。' },
  { value: 'rh-image-v2-official', label: 'RH V2 官方', desc: 'RunningHub 图生图官方稳定版，需要参考图。' },
  { value: 'rh-image-v2', label: 'RH V2 低价', desc: 'RunningHub 图生图低价版，需要参考图。' },
  { value: 'rh-image-pro-official', label: 'RH PRO 官方', desc: 'RunningHub PRO 图生图官方稳定版，需要参考图。' },
  { value: 'rh-image-pro', label: 'RH PRO 低价', desc: 'RunningHub PRO 图生图低价版，需要参考图。' },
  { value: 'rh-image-g-2', label: 'RH G-2 低价', desc: '当前分镜默认模型，支持文字起稿和参考图变体。' },
  { value: 'rh-image-g-1.5-official', label: 'RH G-1.5 官方', desc: 'RunningHub G-1.5 图生图官方版，需要参考图。' },
]
const REFERENCE_MODEL_VALUES = new Set([
  'nano-banana',
  'rh-image-v2-official',
  'rh-image-v2',
  'rh-image-pro-official',
  'rh-image-pro',
  'rh-image-g-1.5-official',
])
const RESOLUTION_MODEL_VALUES = new Set([
  'nano-banana',
  'rh-image-v2-official',
  'rh-image-v2',
  'rh-image-pro-official',
  'rh-image-pro',
  'rh-image-g-2',
])

const items = computed(() => board.value?.items ?? [])
const visibleItems = computed(() => filterType.value ? items.value.filter((item) => item.type === filterType.value) : items.value)
const eligibleItems = computed(() => items.value.filter(canGenerate))
const selectedEligibleIds = computed(() => eligibleItems.value.filter((item) => selectedIds.value.has(item.id)).map((item) => item.id))
const selectedNewAssetCount = computed(() => eligibleItems.value.filter((item) => selectedIds.value.has(item.id) && item.decision === 'new_asset').length)
const selectedVariantCount = computed(() => eligibleItems.value.filter((item) => selectedIds.value.has(item.id) && item.decision === 'new_variant').length)
const allEligibleSelected = computed(() => eligibleItems.value.length > 0 && selectedEligibleIds.value.length === eligibleItems.value.length)
const countSubmitted = computed(() => items.value.filter((item) => item.status === 'submitted').length)
const countInReview = computed(() => items.value.filter((item) => item.status === 'review').length)
const canEditArt = computed(() => auth.canManageAssets)
const canReviewArt = computed(() => auth.canReviewShots)
const selectedModelDesc = computed(() => ART_IMAGE_MODELS.find((item) => item.value === generateOptions.model)?.desc ?? '')
const modelNeedsReference = computed(() => REFERENCE_MODEL_VALUES.has(generateOptions.model))
const usesResolution = computed(() => RESOLUTION_MODEL_VALUES.has(generateOptions.model))

function requestGenerateOptions() {
  return {
    model: generateOptions.model || undefined,
    imageSize: usesResolution.value ? generateOptions.imageSize : undefined,
    aspectRatio: generateOptions.aspectRatio,
  }
}

function isSubmitted(item: ArtDesignItem) {
  return item.status === 'submitted'
}

function itemReadOnly(item: ArtDesignItem) {
  return !canEditArt.value || item.status === 'review' || isSubmitted(item)
}

function canGenerate(item: ArtDesignItem) {
  return canEditArt.value && !itemReadOnly(item) && (item.decision === 'new_asset' || item.decision === 'new_variant') &&
    (item.decision !== 'new_variant' || Boolean(item.existing_entity_id))
}

function countStatus(decision: ArtDesignItem['decision']) {
  return items.value.filter((item) => item.decision === decision).length
}

function catalogByType(type: ArtDesignType) {
  return catalog.value.filter((asset) => asset.type === type)
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '').trim()
}

function likelySame(item: ArtDesignItem, asset: AssetCatalogEntity) {
  const left = normalize(item.name)
  const right = normalize(asset.display_name)
  return Boolean(left && right && (left === right || left.includes(right) || right.includes(left)))
}

function matchingAssets(item: ArtDesignItem) {
  return catalogByType(item.type).filter((asset) => likelySame(item, asset))
}

function selectedExistingEntity(item: ArtDesignItem) {
  return catalog.value.find((asset) => asset.id === item.existing_entity_id)
}

function previewFiles(asset: AssetCatalogEntity) {
  return asset.files.filter((file) => file.file_type === 'image' && file.status === 'approved' && Boolean(file.public_url)).slice(0, 4)
}

function fileVariantLabel(asset: AssetCatalogEntity, file: AssetCatalogFile) {
  return asset.variants.find((variant) => variant.id === file.variant_id)?.name ?? '默认图片'
}

function referenceVariants(asset: AssetCatalogEntity) {
  return asset.variants.filter((variant) => asset.files.some((file) =>
    file.variant_id === variant.id && file.file_type === 'image' && file.status === 'approved'
  ))
}

async function chooseExisting(item: ArtDesignItem, asset: AssetCatalogEntity, nextDecision: 'reuse' | 'new_variant') {
  item.decision = nextDecision
  item.existing_entity_id = asset.id
  item.existing_variant_id = undefined
  selectedIds.value.delete(item.id)
  await saveItem(item)
}

function statusLabel(item: ArtDesignItem) {
  if (item.status === 'submitted') return item.decision === 'reuse' ? '导演已确认' : '导演通过/已发布'
  if (item.status === 'review') return '待导演审核'
  if (item.status === 'changes_requested') return '导演退回修改'
  if (item.status === 'generating') return '生成中'
  if (item.status === 'selected') return '已选图'
  if (item.versions.length) return '待选图'
  if (item.decision === 'pending') return '待核对'
  if (item.decision === 'removed') return '已移除'
  if (item.decision === 'reuse') return '待关联'
  return '待生成'
}

function statusClass(item: ArtDesignItem) {
  if (item.status === 'submitted') return 'border-success/30 bg-success-bg text-success'
  if (item.status === 'review') return 'border-warning/30 bg-warning-bg text-warning'
  if (item.status === 'changes_requested') return 'border-danger/30 bg-danger-bg text-danger'
  if (item.status === 'generating') return 'border-brand-500/30 bg-brand-50 text-brand-400'
  if (item.versions.length || item.status === 'selected') return 'border-warning/30 bg-warning-bg text-warning'
  return 'border-line bg-bg-elevated text-ink-secondary'
}

function replaceItem(updated: ArtDesignItem) {
  if (!board.value) return
  const index = board.value.items.findIndex((item) => item.id === updated.id)
  if (index >= 0) board.value.items[index] = updated
}

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    const [nextBoard, assets] = await Promise.all([
      artDesignApi.getBoard(projectId.value),
      assetCatalogApi.listEntities(),
    ])
    board.value = nextBoard
    catalog.value = assets
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '读取美术工作台失败'
  } finally {
    loading.value = false
  }
}

async function extractFromScript() {
  extracting.value = true
  error.value = ''
  message.value = ''
  try {
    board.value = await artDesignApi.extract(projectId.value)
    catalog.value = await assetCatalogApi.listEntities()
    message.value = '已从当前剧本生成美术草稿。请逐张核对重复资产与提示词后再生成。'
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '从剧本提取失败'
  } finally {
    extracting.value = false
  }
}

async function saveItem(item: ArtDesignItem) {
  savingIds.value.add(item.id)
  error.value = ''
  try {
    const updated = await artDesignApi.updateItem(projectId.value, item.id, {
      type: item.type,
      name: item.name,
      description: item.description,
      variant_name: item.variant_name,
      prompt: item.prompt,
      decision: item.decision,
      existing_entity_id: item.existing_entity_id ?? '',
      existing_variant_id: item.existing_variant_id ?? '',
    })
    replaceItem(updated)
  } finally {
    savingIds.value.delete(item.id)
  }
}

async function decisionChanged(item: ArtDesignItem) {
  if (item.decision !== 'reuse' && item.decision !== 'new_variant') {
    item.existing_entity_id = undefined
    item.existing_variant_id = undefined
  }
  selectedIds.value.delete(item.id)
  await saveItem(item)
}

function existingEntityChanged(item: ArtDesignItem) {
  // 中文说明：换了资产实体后，旧实体的变体不能继续作为生成参考。
  item.existing_variant_id = undefined
}

function toggleSelected(item: ArtDesignItem) {
  if (!canGenerate(item)) return
  if (selectedIds.value.has(item.id)) selectedIds.value.delete(item.id)
  else selectedIds.value.add(item.id)
}

function toggleAllEligible() {
  if (allEligibleSelected.value) {
    eligibleItems.value.forEach((item) => selectedIds.value.delete(item.id))
  } else {
    eligibleItems.value.forEach((item) => selectedIds.value.add(item.id))
  }
}

async function testGenerate(item: ArtDesignItem) {
  if (!canGenerate(item)) return
  generatingIds.value.add(item.id)
  error.value = ''
  try {
    await saveItem(item)
    const result = await artDesignApi.generate(projectId.value, item.id, requestGenerateOptions())
    trackedTasks.value.set(result.taskId, item.id)
    message.value = `${item.name} 已提交测试生成，可继续修改提示词后再次测试。`
  } catch (reason) {
    generatingIds.value.delete(item.id)
    error.value = reason instanceof Error ? reason.message : '提交测试生成失败'
  }
}

async function batchGenerate() {
  if (!selectedEligibleIds.value.length) return
  // 中文说明：批量生图会真实消耗额度，送单前再次让美术确认已清除重复资产。
  if (!window.confirm(`将真实生成 ${selectedEligibleIds.value.length} 张图片，其中全新资产 ${selectedNewAssetCount.value} 张、新变体 ${selectedVariantCount.value} 张。\n\n请确认已删除重复项并检查可复用资产。继续后会消耗生图额度。`)) return
  batchSubmitting.value = true
  error.value = ''
  try {
    for (const item of eligibleItems.value.filter((candidate) => selectedIds.value.has(candidate.id))) {
      await saveItem(item)
      generatingIds.value.add(item.id)
    }
    const result = await artDesignApi.generateBatch(projectId.value, selectedEligibleIds.value, requestGenerateOptions())
    result.tasks.forEach((task, index) => trackedTasks.value.set(task.taskId, selectedEligibleIds.value[index]))
    message.value = `已提交 ${result.tasks.length} 张确认后的美术卡片进行批量生成。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '批量生成提交失败'
  } finally {
    batchSubmitting.value = false
  }
}

async function selectVersion(item: ArtDesignItem, version: number) {
  const updated = await artDesignApi.updateItem(projectId.value, item.id, {
    selected_version: version,
    status: 'selected',
  })
  replaceItem(updated)
}

async function submitForReview(item: ArtDesignItem) {
  submittingIds.value.add(item.id)
  error.value = ''
  try {
    await saveItem(item)
    const result = await artDesignApi.submitReview(projectId.value, item.id)
    replaceItem(result.item)
    message.value = item.decision === 'reuse'
      ? `${item.name} 已提交导演确认，导演通过后本项目才会采用该已有资产。`
      : `${item.name} 已提交导演审核，通过后才会发布到正式资产库。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '提交导演审核失败'
  } finally {
    submittingIds.value.delete(item.id)
  }
}

async function reviewItem(item: ArtDesignItem, action: 'approve' | 'changes_requested') {
  reviewingIds.value.add(item.id)
  error.value = ''
  try {
    const result = await artDesignApi.review(projectId.value, item.id, action, reviewNotes[item.id])
    replaceItem(result.item)
    if (action === 'approve') {
      catalog.value = await assetCatalogApi.listEntities()
      message.value = `${item.name} 已由导演审核通过，并发布到正式资产库。`
    } else {
      message.value = `${item.name} 已退回美术修改。`
    }
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '导演审核操作失败'
  } finally {
    reviewingIds.value.delete(item.id)
  }
}

async function pollGeneratingTasks() {
  if (!trackedTasks.value.size) return
  for (const [taskId, itemId] of [...trackedTasks.value.entries()]) {
    try {
      const task = await tasksApi.get(taskId)
      if (task.status === 'done') {
        trackedTasks.value.delete(taskId)
        generatingIds.value.delete(itemId)
        board.value = await artDesignApi.getBoard(projectId.value)
      } else if (task.status === 'failed' || task.status === 'cancelled') {
        trackedTasks.value.delete(taskId)
        generatingIds.value.delete(itemId)
        error.value = `美术图片生成失败：${task.error || '请检查模型配置和余额。'}`
      }
    } catch {
      trackedTasks.value.delete(taskId)
      generatingIds.value.delete(itemId)
    }
  }
}

onMounted(async () => {
  await loadData()
  pollTimer = setInterval(pollGeneratingTasks, 1800)
})

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer)
})
</script>
