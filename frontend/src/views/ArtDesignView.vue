<template>
  <div class="min-h-screen pt-11 dot-grid">
    <AppHeader :title="pageTitle">
      <template #actions>
        <button class="btn-secondary text-xs px-3 py-1.5" :disabled="loading || extracting" @click="loadData">
          刷新
        </button>
        <button v-if="canOperateArt" class="btn-primary text-xs px-3 py-1.5" :disabled="extracting" @click="extractFromScript">
          {{ extracting ? '提取中...' : '提取本项目剧本资产' }}
        </button>
      </template>
    </AppHeader>

    <main class="max-w-[1700px] mx-auto px-6 py-6 space-y-5">
      <section class="card overflow-hidden">
        <div class="p-5 flex flex-wrap items-center justify-between gap-5">
          <div>
            <h2 class="text-lg font-semibold text-ink-primary">缺少的资产，直接生成</h2>
            <p class="mt-1 text-sm text-ink-muted">资产库里已有的内容会自动跳过；新图满意后确认入库，分镜即可使用。</p>
            <p class="mt-2 text-xs text-ink-secondary">
              当前项目：<span class="font-medium text-ink-primary">{{ currentProject?.title ?? '读取中...' }}</span>
              <span class="mx-2 text-line">|</span>{{ scriptSourceLabel }}
            </p>
          </div>
          <div class="flex gap-3 text-sm">
            <div class="rounded-xl bg-brand-50 border border-brand-500/15 px-4 py-2">
              <div class="text-[11px] text-ink-muted">待处理</div>
              <div class="text-lg font-semibold text-brand-400">{{ workItems.length }}</div>
            </div>
            <div class="rounded-xl bg-success-bg border border-success/15 px-4 py-2">
              <div class="text-[11px] text-ink-muted">自动跳过</div>
              <div class="text-lg font-semibold text-success">{{ skippedItems.length }}</div>
            </div>
            <div class="rounded-xl bg-bg-elevated border border-line px-4 py-2">
              <div class="text-[11px] text-ink-muted">已入库</div>
              <div class="text-lg font-semibold text-ink-primary">{{ publishedItems.length }}</div>
            </div>
          </div>
        </div>
      </section>

      <section v-if="items.length && canOperateArt" class="card p-4 space-y-4">
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-for="type in FILTER_TYPES"
            :key="type.value"
            class="rounded-full border px-4 py-2 text-sm transition-colors"
            :class="filterType === type.value ? 'border-brand-500 bg-brand-50 text-brand-400' : 'border-line text-ink-secondary hover:text-ink-primary'"
            @click="filterType = type.value"
          >
            {{ type.label }} <span class="ml-1 text-xs opacity-70">{{ countWorkType(type.value) }}</span>
          </button>
          <div class="flex-1" />
          <button class="btn-secondary text-sm" :disabled="!visibleGeneratableItems.length" @click="selectAllVisible">
            {{ allVisibleSelected ? '取消全选' : '全选当前列表' }}
          </button>
          <button class="btn-secondary text-sm" :disabled="!selectedEligibleIds.length" @click="ignoreSelected">
            忽略选中
          </button>
          <button class="btn-primary text-sm px-5" :disabled="batchSubmitting || !selectedEligibleIds.length" @click="batchGenerate">
            {{ batchSubmitting ? '提交中...' : `批量生成 (${selectedEligibleIds.length})` }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-3 text-sm">
          <span v-if="selectedEligibleIds.length" class="text-ink-secondary">
            已选 {{ selectedEligibleIds.length }} 张，将消耗生图额度
          </span>
          <span v-else class="text-ink-muted">待生成资产会自动选中，也可以手动排除不需要的项目。</span>
          <details class="ml-auto rounded-lg border border-line bg-bg-elevated px-3 py-2">
            <summary class="cursor-pointer text-sm text-ink-secondary">生成设置</summary>
            <div class="pt-3 flex flex-wrap gap-3 sm:min-w-[460px]">
              <div class="flex-1">
                <label class="label">模型</label>
                <select v-model="generateOptions.model" class="input text-sm">
                  <option v-for="model in ART_IMAGE_MODELS" :key="model.value" :value="model.value">{{ model.label }}</option>
                </select>
              </div>
              <div v-if="usesResolution" class="w-24">
                <label class="label">清晰度</label>
                <select v-model="generateOptions.imageSize" class="input text-sm">
                  <option value="1k">1K</option>
                  <option value="2k">2K</option>
                  <option value="4k">4K</option>
                </select>
              </div>
              <div class="w-32">
                <label class="label">画幅</label>
                <select v-model="generateOptions.aspectRatio" class="input text-sm">
                  <option value="21:9">21:9 资产设定页</option>
                  <option value="16:9">16:9 横屏</option>
                  <option value="1:1">1:1</option>
                  <option value="3:2">3:2</option>
                  <option value="2:3">2:3</option>
                </select>
              </div>
              <p class="basis-full text-xs text-ink-muted">{{ selectedModelDesc }}</p>
            </div>
          </details>
        </div>
      </section>

      <div v-if="message" class="rounded-lg border border-success/25 bg-success-bg px-4 py-3 text-sm text-success">{{ message }}</div>
      <div v-if="error" class="rounded-lg border border-danger/25 bg-danger-bg px-4 py-3 text-sm text-danger">{{ error }}</div>

      <div v-if="loading" class="flex justify-center py-24">
        <div class="h-7 w-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
      </div>
      <section v-else-if="items.length === 0" class="card p-14 text-center">
        <p class="text-lg text-ink-primary font-medium">还没有资产清单</p>
        <p class="text-sm text-ink-muted mt-2">可以从剧本提取资产，也可以手动新增一张资产卡片。</p>
        <button v-if="canOperateArt" class="btn-primary mt-5 text-sm" @click="openCreateItem()">新增资产卡片</button>
      </section>

      <section v-else-if="visibleWorkItems.length" class="space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-ink-primary">待生成 / 待入库</h3>
          <div class="flex items-center gap-3">
            <span class="text-xs text-ink-muted">{{ visibleWorkItems.length }} 项</span>
            <button v-if="canOperateArt" class="btn-secondary text-sm" @click="openCreateItem()">新增资产</button>
          </div>
        </div>
        <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <div v-for="item in visibleWorkItems" :key="item.id" class="relative min-w-0">
            <article class="card relative h-full overflow-hidden">
            <div v-if="generatingIds.has(item.id)" class="art-generation-glass">
              <div class="art-generation-pulse" />
              <p class="text-sm font-medium text-ink-primary">美术资产生成中</p>
              <p class="text-xs text-ink-muted">完成后会自动刷新结果，可继续处理其他资产</p>
            </div>
            <div class="p-4 flex items-center gap-3">
              <input
                v-if="canOperateArt && canGenerate(item)"
                type="checkbox"
                class="accent-brand-500"
                :checked="selectedIds.has(item.id)"
                @change="toggleSelected(item)"
              />
              <span class="rounded-full bg-bg-elevated border border-line px-2 py-1 text-[11px] text-ink-secondary">{{ typeLabel(item.type) }}</span>
              <h4 class="flex-1 truncate font-medium text-ink-primary">{{ item.name }}</h4>
              <span class="rounded-full border px-2.5 py-1 text-[11px]" :class="statusClass(item)">{{ statusLabel(item) }}</span>
            </div>

            <div class="group/preview relative mx-4 rounded-xl overflow-hidden border border-line bg-bg-elevated aspect-[21/9]">
              <img
                v-if="selectedVersion(item)"
                :src="selectedVersion(item)?.public_url"
                class="w-full h-full object-cover"
                :alt="item.name"
              />
              <button
                v-if="selectedVersion(item)"
                class="absolute right-2 top-2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white opacity-0 transition-opacity hover:bg-black/75 group-hover/preview:opacity-100"
                title="放大查看"
                aria-label="放大查看"
                @click="openImagePreview(item)"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 3h6m0 0v6m0-6-7 7M9 21H3m0 0v-6m0 6 7-7" />
                </svg>
              </button>
              <div v-else class="h-full flex flex-col items-center justify-center text-ink-muted gap-2">
                <svg class="w-7 h-7 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" d="M4 16l4-4 4 4 3-3 5 5M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>
                </svg>
                <span class="text-xs">等待生成</span>
              </div>
            </div>

            <p class="px-4 pt-3 text-xs text-ink-muted truncate">{{ item.description || '暂无描述' }}</p>

            <div
              v-if="canOperateArt || item.reference_images?.length"
              class="mx-4 mt-3 rounded-xl border border-dashed p-3 transition-colors"
              :class="referenceDragIds.has(item.id) ? 'border-brand-500 bg-brand-50/40' : 'border-line bg-bg-elevated/40'"
              @dragenter.prevent="onReferenceDragEnter(item)"
              @dragover.prevent="onReferenceDragEnter(item)"
              @dragleave="onReferenceDragLeave(item, $event)"
              @drop.prevent="onReferenceDrop(item, $event)"
            >
              <div class="flex items-center justify-between gap-3">
                <div>
                  <p class="text-xs font-medium text-ink-primary">风格 / 构图参考图</p>
                  <p class="mt-0.5 text-[11px] text-ink-muted">可一次拖入多张图，生成时会按用途写入提示词并传给模型。</p>
                </div>
                <label
                  v-if="canOperateArt && item.status !== 'submitted'"
                  class="shrink-0 cursor-pointer rounded-full border border-line px-3 py-1 text-xs text-ink-secondary transition-colors hover:border-brand-500/50 hover:text-brand-400"
                >
                  {{ referenceUploadingIds.has(item.id) ? '上传中...' : '添加' }}
                  <input class="hidden" type="file" accept="image/*" multiple :disabled="referenceUploadingIds.has(item.id)" @change="onReferenceInputChange(item, $event)" />
                </label>
              </div>
              <div v-if="item.reference_images?.length" class="mt-3 flex gap-2 overflow-x-auto pb-1">
                <div
                  v-for="reference in item.reference_images"
                  :key="reference.id"
                  class="group/reference relative w-24 shrink-0 overflow-hidden rounded-lg border border-line bg-bg-panel"
                >
                  <img :src="reference.public_url" class="h-14 w-full object-cover" :alt="reference.original_name || reference.id" />
                  <select
                    v-if="canOperateArt && item.status !== 'submitted'"
                    class="w-full border-t border-line bg-bg-elevated px-1 py-1 text-[11px] text-ink-primary outline-none"
                    :value="reference.mode"
                    @change="updateReferenceMode(item, reference.id, ($event.target as HTMLSelectElement).value as ArtDesignReferenceMode)"
                  >
                    <option value="style">风格</option>
                    <option value="composition">构图</option>
                    <option value="general">通用</option>
                  </select>
                  <div v-else class="border-t border-line px-1 py-1 text-center text-[11px] text-ink-muted">
                    {{ referenceModeLabel(reference.mode) }}
                  </div>
                  <button
                    v-if="canOperateArt && item.status !== 'submitted'"
                    type="button"
                    class="absolute right-1 top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-black/65 text-xs text-white group-hover/reference:flex"
                    title="删除参考图"
                    aria-label="删除参考图"
                    @click="removeReference(item, reference.id)"
                  >
                    ×
                  </button>
                </div>
              </div>
              <div v-if="item.reference_images?.length" class="mt-3 rounded-lg border border-brand-500/15 bg-brand-50/20 px-3 py-2 text-[11px] leading-5 text-ink-secondary">
                <p class="font-medium text-ink-primary">生成时会自动追加到提示词：</p>
                <p
                  v-for="(reference, referenceIndex) in item.reference_images"
                  :key="`${reference.id}-instruction`"
                  class="mt-1"
                >
                  参考图{{ referenceIndex + 1 }}（{{ reference.original_name || `图片${referenceIndex + 1}` }}）作为{{ referenceModeFullLabel(reference.mode) }}，{{ referenceModeInstruction(reference.mode) }}
                </p>
              </div>
              <div v-else class="mt-3 rounded-lg border border-line/70 bg-bg-panel/45 px-3 py-2 text-center text-[11px] text-ink-muted">
                拖入图片后，第一张默认风格参考，第二张默认构图参考。
              </div>
            </div>

            <div v-if="canOperateArt" class="p-4 flex gap-2">
              <button class="btn-secondary text-sm flex-1" :disabled="generatingIds.has(item.id) || !canGenerate(item)" @click="testGenerate(item)">
                {{ generatingIds.has(item.id) ? '生成中...' : item.versions.length ? '重新生成' : '生成图片' }}
              </button>
              <button
                v-if="item.versions.length"
                class="btn-primary text-sm flex-1"
                :disabled="publishingIds.has(item.id)"
                @click="publishItem(item)"
              >
                {{ publishingIds.has(item.id) ? '入库中...' : '确认入库' }}
              </button>
            </div>

            <details class="border-t border-line px-4 py-3">
              <summary class="cursor-pointer text-sm text-ink-secondary">编辑描述与提示词</summary>
              <div class="mt-3 space-y-3">
                <div class="grid grid-cols-[7rem_1fr] gap-2">
                  <select v-model="item.type" class="input text-sm">
                    <option value="character">人物</option>
                    <option value="scene">场景</option>
                    <option value="prop">道具</option>
                  </select>
                  <input v-model="item.name" class="input text-sm" placeholder="资产名称" />
                </div>
                <textarea v-model="item.description" class="input min-h-[64px] text-sm" placeholder="外形、空间或道具特点" />
                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs text-ink-muted">生成提示词</span>
                    <button
                      type="button"
                      class="rounded-full border border-line px-3 py-1 text-xs text-ink-secondary transition-colors hover:border-brand-500/50 hover:text-brand-400"
                      title="全屏编辑提示词"
                      @click="openPromptFullscreen(item.id)"
                    >
                      全屏编辑
                    </button>
                  </div>
                  <textarea v-model="item.prompt" class="input min-h-[104px] text-sm leading-relaxed" placeholder="生成提示词" />
                </div>
                <div v-if="item.versions.length > 1" class="flex gap-2 overflow-x-auto">
                  <button
                    v-for="version in item.versions"
                    :key="version.version"
                    class="w-24 aspect-[21/9] rounded-lg overflow-hidden border shrink-0"
                    :class="item.selected_version === version.version ? 'border-brand-500' : 'border-line'"
                    @click="selectVersion(item, version.version)"
                  >
                    <img :src="version.public_url" class="w-full h-full object-cover" :alt="`${item.name} v${version.version}`" />
                  </button>
                </div>
                <div v-if="possibleMatches(item).length" class="rounded-lg border border-warning/20 bg-warning-bg/30 p-3">
                  <p class="text-xs text-warning">发现相近名称的旧资产，确认不是同一个再生成：</p>
                  <p class="mt-1 text-xs text-ink-secondary">{{ possibleMatches(item).map((asset) => asset.display_name).join('、') }}</p>
                </div>
                <button class="btn-secondary text-sm" :disabled="savingIds.has(item.id)" @click="saveItem(item)">
                  {{ savingIds.has(item.id) ? '保存中...' : '保存编辑' }}
                </button>
              </div>
            </details>
            </article>
            <button
              v-if="canOperateArt"
              type="button"
              class="absolute -bottom-3 left-1/2 z-30 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-brand-500/45 bg-bg-panel text-brand-400 shadow-lg transition-colors hover:border-brand-500 hover:bg-brand-50 md:-right-3 md:bottom-auto md:left-auto md:top-1/2 md:-translate-x-0 md:-translate-y-1/2"
              :title="`在“${item.name}”后新增资产卡片`"
              :aria-label="`在“${item.name}”后新增资产卡片`"
              @click="openCreateItem(item)"
            >
              <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </div>
        </div>
      </section>

      <section v-else class="card p-10 text-center">
        <p class="text-ink-primary font-medium">当前筛选下没有待生成资产</p>
        <p class="mt-2 text-sm text-ink-muted">已有资产已自动跳过；切换分类可查看其他内容。</p>
        <button v-if="canOperateArt" class="btn-primary mt-5 text-sm" @click="openCreateItem()">新增{{ filterType ? typeLabel(filterType) : '资产' }}卡片</button>
      </section>

      <details v-if="skippedItems.length" class="card p-4">
        <summary class="cursor-pointer text-sm font-medium text-success">已在资产库，自动跳过生成（{{ skippedItems.length }}）</summary>
        <div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div v-for="item in skippedItems" :key="item.id" class="rounded-xl border border-line bg-bg-elevated/50 p-3 flex items-center gap-3">
            <img
              v-if="previewFiles(selectedExistingEntity(item))[0]?.public_url"
              :src="previewFiles(selectedExistingEntity(item))[0]?.public_url"
              class="w-16 h-12 rounded-lg object-cover border border-line"
              :alt="item.name"
            />
            <div v-else class="w-16 h-12 rounded-lg bg-bg-elevated border border-line" />
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-ink-primary truncate">{{ item.name }}</p>
              <p class="text-xs text-success">已匹配正式资产</p>
            </div>
            <button v-if="canOperateArt" class="text-xs text-brand-400" @click="remakeExisting(item)">重新制作</button>
          </div>
        </div>
      </details>

      <details v-if="publishedItems.length" class="card p-4">
        <summary class="cursor-pointer text-sm font-medium text-ink-secondary">本项目已加入资产库（{{ publishedItems.length }}）</summary>
        <div class="mt-4 grid gap-3 md:grid-cols-3 xl:grid-cols-4">
          <div v-for="item in publishedItems" :key="item.id" class="rounded-xl border border-line bg-bg-elevated/50 p-3">
            <div v-if="selectedVersion(item)" class="group/preview relative overflow-hidden rounded-lg">
              <img :src="selectedVersion(item)?.public_url" class="w-full aspect-[21/9] object-cover" :alt="item.name" />
              <button
                class="absolute right-2 top-2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white opacity-0 transition-opacity hover:bg-black/75 group-hover/preview:opacity-100"
                title="放大查看"
                aria-label="放大查看"
                @click="openImagePreview(item)"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 3h6m0 0v6m0-6-7 7M9 21H3m0 0v-6m0 6 7-7" />
                </svg>
              </button>
            </div>
            <p class="mt-2 text-sm text-ink-primary truncate">{{ item.name }}</p>
          </div>
        </div>
      </details>

      <details v-if="ignoredItems.length" class="card p-4">
        <summary class="cursor-pointer text-sm font-medium text-ink-muted">已忽略（{{ ignoredItems.length }}）</summary>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            v-for="item in ignoredItems"
            :key="item.id"
            class="rounded-lg border border-line bg-bg-elevated px-3 py-2 text-sm text-ink-secondary hover:text-ink-primary"
            @click="restoreIgnored(item)"
          >
            {{ item.name }} · 恢复
          </button>
        </div>
      </details>
    </main>

    <Teleport to="body">
      <div
        v-if="createItemOpen"
        class="fixed inset-0 z-[155] flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm"
        @click.self="closeCreateItem"
      >
        <form class="w-[min(520px,94vw)] rounded-lg border border-line bg-bg-panel shadow-2xl" @submit.prevent="createItem">
          <div class="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <h3 class="text-base font-semibold text-ink-primary">新增资产卡片</h3>
              <p class="mt-1 text-xs text-ink-muted">创建后会自动生成对应类型的 3D 动画资产提示词</p>
            </div>
            <button type="button" class="flex h-8 w-8 items-center justify-center text-ink-muted hover:text-ink-primary" title="关闭" aria-label="关闭" @click="closeCreateItem">
              <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <div class="space-y-4 p-5">
            <div>
              <label class="label">资产类型</label>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="option in FILTER_TYPES.slice(1)"
                  :key="option.value"
                  type="button"
                  class="border px-3 py-2 text-sm transition-colors"
                  :class="createItemForm.type === option.value ? 'border-brand-500 bg-brand-50 text-brand-400' : 'border-line bg-bg-elevated text-ink-secondary hover:text-ink-primary'"
                  @click="setCreateItemType(option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
            <div>
              <label class="label" for="new-art-item-name">资产名称</label>
              <input id="new-art-item-name" ref="createItemNameRef" v-model="createItemForm.name" class="input" maxlength="80" placeholder="例如：琥珀精灵、山城老街、拍立得相机" />
            </div>
            <div>
              <label class="label" for="new-art-item-description">画面描述</label>
              <textarea id="new-art-item-description" v-model="createItemForm.description" class="input min-h-[112px] text-sm leading-relaxed" placeholder="填写外形、空间、材质、色彩或故事用途；创建后仍可继续编辑" />
            </div>
          </div>
          <div class="flex justify-end gap-2 border-t border-line px-5 py-4">
            <button type="button" class="btn-secondary text-sm" @click="closeCreateItem">取消</button>
            <button type="submit" class="btn-primary text-sm" :disabled="creatingItem || !createItemForm.name.trim()">
              {{ creatingItem ? '创建中...' : '创建卡片' }}
            </button>
          </div>
        </form>
      </div>
    </Teleport>

    <ImagePreviewModal
      :image-url="previewImageUrl"
      :title="previewImageTitle"
      @close="closeImagePreview"
    />

    <Teleport to="body">
      <div
        v-if="promptFullscreenItem"
        class="fixed inset-0 z-[160] flex items-center justify-center bg-black/82 p-5 backdrop-blur-sm"
        @click.self="closePromptFullscreen"
      >
        <div class="flex h-[88vh] w-[min(1180px,96vw)] flex-col overflow-hidden rounded-xl border border-line bg-bg-panel shadow-2xl">
          <div class="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div class="min-w-0">
              <p class="truncate text-sm font-semibold text-ink-primary">{{ promptFullscreenItem.name }}</p>
              <p class="mt-1 text-xs text-ink-muted">{{ typeLabel(promptFullscreenItem.type) }} · 提示词全屏编辑</p>
            </div>
            <button
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-full border border-line text-ink-secondary transition-colors hover:border-brand-500/50 hover:text-brand-400"
              title="关闭"
              @click="closePromptFullscreen"
            >
              <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div class="flex min-h-0 flex-1 flex-col p-5">
            <textarea
              ref="fullscreenPromptRef"
              v-model="promptFullscreenItem.prompt"
              class="input min-h-0 flex-1 resize-none text-sm leading-7"
              placeholder="生成提示词"
              @wheel.stop
            />
            <div class="mt-4 flex items-center justify-end gap-2">
              <button type="button" class="btn-secondary text-sm" @click="closePromptFullscreen">完成</button>
              <button type="button" class="btn-primary text-sm" :disabled="savingIds.has(promptFullscreenItem.id)" @click="savePromptFullscreen">
                {{ savingIds.has(promptFullscreenItem.id) ? '保存中...' : '保存编辑' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import AppHeader from '@/components/layout/AppHeader.vue'
import ImagePreviewModal from '@/components/common/ImagePreviewModal.vue'
import { artDesignApi } from '@/api/artDesign'
import { assetCatalogApi } from '@/api/assetCatalog'
import { projectsApi } from '@/api/projects'
import { tasksApi } from '@/api/tasks'
import { useAuthStore } from '@/stores/authStore'
import type { ArtDesignBoard, ArtDesignItem, ArtDesignReferenceMode, ArtDesignType, AssetCatalogEntity, Project, TaskEventPayload } from '@/types'

const route = useRoute()
const auth = useAuthStore()
const projectId = computed(() => String(route.params.id ?? ''))
const currentProject = ref<Project | null>(null)
const board = ref<ArtDesignBoard | null>(null)
const catalog = ref<AssetCatalogEntity[]>([])
const loading = ref(false)
const extracting = ref(false)
const batchSubmitting = ref(false)
const filterType = ref<'' | ArtDesignType>('')
const selectedIds = ref(new Set<string>())
const savingIds = ref(new Set<string>())
const generatingIds = ref(new Set<string>())
const publishingIds = ref(new Set<string>())
const referenceUploadingIds = ref(new Set<string>())
const referenceDragIds = ref(new Set<string>())
const trackedTasks = ref(new Map<string, string>())
const message = ref('')
const error = ref('')
const previewImageUrl = ref('')
const previewImageTitle = ref('')
const promptFullscreenItemId = ref('')
const fullscreenPromptRef = ref<HTMLTextAreaElement | null>(null)
const createItemNameRef = ref<HTMLInputElement | null>(null)
const createItemOpen = ref(false)
const creatingItem = ref(false)
const createItemForm = reactive({
  type: 'character' as ArtDesignType,
  name: '',
  description: '',
  insertAfterItemId: '',
})
let fallbackSyncTimer: ReturnType<typeof setInterval> | null = null
let events: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let boardRefreshTimer: ReturnType<typeof setTimeout> | null = null

const FALLBACK_TASK_SYNC_MS = 30000

const FILTER_TYPES: Array<{ value: '' | ArtDesignType; label: string }> = [
  { value: '', label: '全部' },
  { value: 'character', label: '人物' },
  { value: 'scene', label: '场景' },
  { value: 'prop', label: '道具' },
]

const generateOptions = reactive({
  model: 'rh-image-g-2',
  imageSize: '2k',
  aspectRatio: '21:9' as '1:1' | '2:3' | '3:2' | '16:9' | '21:9',
})

const ART_IMAGE_MODELS = [
  { value: 'rh-image-g-2', label: 'RH G-2 低价', desc: '默认模型，支持全新资产和参考图变体。' },
  { value: 'rh-image-x-official', label: 'RH X 官方', desc: 'RunningHub 文生图稳定版。' },
  { value: 'rh-image-x', label: 'RH X 低价', desc: 'RunningHub 文生图低价版。' },
  { value: 'gpt-image-2', label: 'Plato GP2', desc: '支持文字生成首张设定图。' },
  { value: 'nano-banana', label: 'Plato Nano', desc: '适合参考图变体。' },
  { value: 'rh-image-v2-official', label: 'RH V2 官方', desc: '图生图模型，需要参考图。' },
  { value: 'rh-image-pro-official', label: 'RH PRO 官方', desc: '图生图模型，需要参考图。' },
]
const RESOLUTION_MODEL_VALUES = new Set(['nano-banana', 'rh-image-v2-official', 'rh-image-pro-official', 'rh-image-g-2'])
const MAX_ART_REFERENCE_IMAGES = 6

const items = computed(() => board.value?.items ?? [])
const canOperateArt = computed(() => auth.canAccessArtWorkflow)
const workItems = computed(() => items.value.filter((item) => item.decision !== 'reuse' && item.decision !== 'removed' && item.status !== 'submitted'))
const skippedItems = computed(() => items.value.filter((item) => item.decision === 'reuse' && Boolean(item.existing_entity_id)))
const publishedItems = computed(() => items.value.filter((item) => item.status === 'submitted' && item.decision !== 'reuse'))
const ignoredItems = computed(() => items.value.filter((item) => item.decision === 'removed'))
const visibleWorkItems = computed(() => filterType.value ? workItems.value.filter((item) => item.type === filterType.value) : workItems.value)
const visibleGeneratableItems = computed(() => visibleWorkItems.value.filter(canGenerate))
const selectedEligibleIds = computed(() => visibleGeneratableItems.value.filter((item) => selectedIds.value.has(item.id)).map((item) => item.id))
const allVisibleSelected = computed(() => visibleGeneratableItems.value.length > 0 && selectedEligibleIds.value.length === visibleGeneratableItems.value.length)
const usesResolution = computed(() => RESOLUTION_MODEL_VALUES.has(generateOptions.model))
const selectedModelDesc = computed(() => ART_IMAGE_MODELS.find((item) => item.value === generateOptions.model)?.desc ?? '')
const pageTitle = computed(() => currentProject.value ? `${currentProject.value.title} · 美术资产` : '美术资产')
const promptFullscreenItem = computed(() => items.value.find((item) => item.id === promptFullscreenItemId.value) ?? null)
const scriptSourceLabel = computed(() => {
  const count = currentProject.value?.script?.trim().length ?? 0
  return count ? `使用本项目已保存剧本（${count} 字）` : '本项目尚未保存剧本'
})

function typeLabel(type: ArtDesignType) {
  return type === 'character' ? '人物' : type === 'scene' ? '场景' : '道具'
}

function referenceModeLabel(mode: ArtDesignReferenceMode) {
  if (mode === 'style') return '风格'
  if (mode === 'composition') return '构图'
  return '通用'
}

function referenceModeFullLabel(mode: ArtDesignReferenceMode) {
  if (mode === 'style') return '风格参考'
  if (mode === 'composition') return '构图参考'
  return '通用参考'
}

function referenceModeInstruction(mode: ArtDesignReferenceMode) {
  if (mode === 'style') return '参考色彩、材质、光影和整体3D动画美术气质，不复制具体角色或场景。'
  if (mode === 'composition') return '参考主体位置、镜头角度、前中后景关系和画面比例，不改变当前资产设定。'
  return '辅助统一美术感觉和设计方向，当前资产名称、类型和描述优先。'
}

function defaultReferenceModeByIndex(index: number): ArtDesignReferenceMode {
  if (index === 0) return 'style'
  if (index === 1) return 'composition'
  return 'general'
}

function pickImageFiles(fileList: FileList | null | undefined) {
  return Array.from(fileList ?? []).filter((file) => file.type.startsWith('image/'))
}

async function uploadReferenceFiles(item: ArtDesignItem, files: File[]) {
  if (!canOperateArt.value || item.status === 'submitted' || referenceUploadingIds.value.has(item.id)) return
  const currentCount = item.reference_images?.length ?? 0
  const remaining = MAX_ART_REFERENCE_IMAGES - currentCount
  if (remaining <= 0) {
    error.value = `每张美术卡片最多支持 ${MAX_ART_REFERENCE_IMAGES} 张参考图`
    return
  }
  const targets = files.slice(0, remaining)
  if (!targets.length) {
    error.value = '请拖入图片文件'
    return
  }
  referenceUploadingIds.value.add(item.id)
  error.value = ''
  try {
    for (let index = 0; index < targets.length; index += 1) {
      const updated = await artDesignApi.uploadReferences(
        projectId.value,
        item.id,
        [targets[index]],
        defaultReferenceModeByIndex(currentCount + index)
      )
      replaceItem(updated)
    }
    if (files.length > targets.length) {
      message.value = `已上传 ${targets.length} 张参考图，超过上限的图片已自动忽略。`
    }
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '上传参考图失败'
  } finally {
    referenceUploadingIds.value.delete(item.id)
    referenceDragIds.value.delete(item.id)
  }
}

function onReferenceDragEnter(item: ArtDesignItem) {
  if (!canOperateArt.value || item.status === 'submitted') return
  referenceDragIds.value.add(item.id)
}

function onReferenceDragLeave(item: ArtDesignItem, event: DragEvent) {
  const current = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (current && related && current.contains(related)) return
  referenceDragIds.value.delete(item.id)
}

async function onReferenceDrop(item: ArtDesignItem, event: DragEvent) {
  referenceDragIds.value.delete(item.id)
  await uploadReferenceFiles(item, pickImageFiles(event.dataTransfer?.files))
}

async function onReferenceInputChange(item: ArtDesignItem, event: Event) {
  const input = event.target as HTMLInputElement
  await uploadReferenceFiles(item, pickImageFiles(input.files))
  input.value = ''
}

async function updateReferenceMode(item: ArtDesignItem, referenceId: string, mode: ArtDesignReferenceMode) {
  try {
    const updated = await artDesignApi.updateReference(projectId.value, item.id, referenceId, { mode })
    replaceItem(updated)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '更新参考图用途失败'
  }
}

async function removeReference(item: ArtDesignItem, referenceId: string) {
  try {
    const updated = await artDesignApi.removeReference(projectId.value, item.id, referenceId)
    replaceItem(updated)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '删除参考图失败'
  }
}

function countWorkType(type: '' | ArtDesignType) {
  return type ? workItems.value.filter((item) => item.type === type).length : workItems.value.length
}

function setCreateItemType(type: '' | ArtDesignType) {
  if (type) createItemForm.type = type
}

async function openCreateItem(afterItem?: ArtDesignItem) {
  createItemForm.type = filterType.value || afterItem?.type || 'character'
  createItemForm.name = ''
  createItemForm.description = ''
  createItemForm.insertAfterItemId = afterItem?.id ?? ''
  createItemOpen.value = true
  await nextTick()
  createItemNameRef.value?.focus()
}

function closeCreateItem() {
  if (creatingItem.value) return
  createItemOpen.value = false
}

async function createItem() {
  const name = createItemForm.name.trim()
  if (!name || creatingItem.value) return
  creatingItem.value = true
  error.value = ''
  try {
    const item = await artDesignApi.createItem(projectId.value, {
      type: createItemForm.type,
      name,
      description: createItemForm.description.trim(),
      insert_after_item_id: createItemForm.insertAfterItemId || undefined,
    })
    if (board.value) {
      const afterIndex = createItemForm.insertAfterItemId
        ? board.value.items.findIndex((candidate) => candidate.id === createItemForm.insertAfterItemId)
        : -1
      board.value.items.splice(afterIndex >= 0 ? afterIndex + 1 : board.value.items.length, 0, item)
    }
    selectedIds.value.add(item.id)
    createItemOpen.value = false
    message.value = `已新增“${item.name}”，可以继续编辑提示词或直接生成。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '新增资产卡片失败'
  } finally {
    creatingItem.value = false
  }
}

async function openPromptFullscreen(itemId: string) {
  promptFullscreenItemId.value = itemId
  await nextTick()
  fullscreenPromptRef.value?.focus()
}

function closePromptFullscreen() {
  promptFullscreenItemId.value = ''
}

async function savePromptFullscreen() {
  if (!promptFullscreenItem.value) return
  await saveItem(promptFullscreenItem.value)
  closePromptFullscreen()
}

function requestGenerateOptions() {
  return {
    model: generateOptions.model,
    imageSize: usesResolution.value ? generateOptions.imageSize : undefined,
    aspectRatio: generateOptions.aspectRatio,
  }
}

function canGenerate(item: ArtDesignItem) {
  return canOperateArt.value && item.status !== 'submitted' && item.decision !== 'reuse' && item.decision !== 'removed'
}

function selectedVersion(item: ArtDesignItem) {
  const selected = item.versions.find((version) => version.version === item.selected_version)
  return selected ?? item.versions[item.versions.length - 1]
}

function openImagePreview(item: ArtDesignItem) {
  const version = selectedVersion(item)
  if (!version?.public_url) return
  previewImageUrl.value = version.public_url
  previewImageTitle.value = `${item.name} v${version.version}`
}

function closeImagePreview() {
  previewImageUrl.value = ''
  previewImageTitle.value = ''
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '').trim()
}

function possibleMatches(item: ArtDesignItem) {
  const current = normalize(item.name)
  return catalog.value.filter((asset) => asset.type === item.type && asset.id !== item.existing_entity_id).filter((asset) => {
    const name = normalize(asset.display_name)
    return current && name && current !== name && (current.includes(name) || name.includes(current))
  }).slice(0, 3)
}

function selectedExistingEntity(item: ArtDesignItem) {
  return catalog.value.find((asset) => asset.id === item.existing_entity_id)
}

function previewFiles(asset?: AssetCatalogEntity) {
  return asset?.files.filter((file) => file.file_type === 'image' && file.status === 'approved' && Boolean(file.public_url)).slice(0, 1) ?? []
}

function statusLabel(item: ArtDesignItem) {
  if (generatingIds.value.has(item.id)) return '生成中'
  if (item.versions.length) return '可入库'
  return '待生成'
}

function statusClass(item: ArtDesignItem) {
  if (generatingIds.value.has(item.id)) return 'border-brand-500/30 bg-brand-50 text-brand-400'
  if (item.versions.length) return 'border-success/30 bg-success-bg text-success'
  return 'border-line bg-bg-elevated text-ink-secondary'
}

function replaceItem(updated: ArtDesignItem) {
  if (!board.value) return
  const index = board.value.items.findIndex((item) => item.id === updated.id)
  if (index >= 0) board.value.items[index] = updated
}

function preselectNewAssets() {
  selectedIds.value = new Set(workItems.value.filter((item) => canGenerate(item) && item.versions.length === 0).map((item) => item.id))
}

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    const [project, nextBoard, assets] = await Promise.all([
      projectsApi.get(projectId.value),
      artDesignApi.getBoard(projectId.value),
      assetCatalogApi.listEntities(),
    ])
    currentProject.value = project
    board.value = nextBoard
    catalog.value = assets
    preselectNewAssets()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '读取美术资产失败'
  } finally {
    loading.value = false
  }
}

async function extractFromScript() {
  extracting.value = true
  error.value = ''
  try {
    board.value = await artDesignApi.extract(projectId.value)
    catalog.value = await assetCatalogApi.listEntities()
    preselectNewAssets()
    message.value = `${currentProject.value?.title ?? '当前项目'} 提取完成：${workItems.value.length} 项等待生成，${skippedItems.value.length} 项已在资产库并自动跳过。`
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
    })
    replaceItem(updated)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '保存失败'
  } finally {
    savingIds.value.delete(item.id)
  }
}

function toggleSelected(item: ArtDesignItem) {
  if (!canGenerate(item)) return
  if (selectedIds.value.has(item.id)) selectedIds.value.delete(item.id)
  else selectedIds.value.add(item.id)
}

function selectAllVisible() {
  if (allVisibleSelected.value) visibleGeneratableItems.value.forEach((item) => selectedIds.value.delete(item.id))
  else visibleGeneratableItems.value.forEach((item) => selectedIds.value.add(item.id))
}

async function ignoreSelected() {
  const targets = visibleGeneratableItems.value.filter((item) => selectedIds.value.has(item.id))
  error.value = ''
  try {
    for (const item of targets) {
      const updated = await artDesignApi.updateItem(projectId.value, item.id, { decision: 'removed' })
      replaceItem(updated)
      selectedIds.value.delete(item.id)
    }
    message.value = `已忽略 ${targets.length} 项，不会参与批量生成。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '忽略资产失败'
  }
}

async function testGenerate(item: ArtDesignItem) {
  if (!canGenerate(item)) return
  generatingIds.value.add(item.id)
  error.value = ''
  try {
    await saveItem(item)
    const task = await artDesignApi.generate(projectId.value, item.id, requestGenerateOptions())
    trackedTasks.value.set(task.taskId, item.id)
    selectedIds.value.delete(item.id)
  } catch (reason) {
    generatingIds.value.delete(item.id)
    error.value = reason instanceof Error ? reason.message : '提交生成失败'
  }
}

async function batchGenerate() {
  if (!selectedEligibleIds.value.length) return
  if (!window.confirm(`确认批量生成 ${selectedEligibleIds.value.length} 项资产？生成会消耗额度。`)) return
  batchSubmitting.value = true
  error.value = ''
  try {
    const targets = visibleGeneratableItems.value.filter((item) => selectedIds.value.has(item.id))
    for (const item of targets) await saveItem(item)
    const result = await artDesignApi.generateBatch(projectId.value, targets.map((item) => item.id), requestGenerateOptions())
    result.tasks.forEach((task, index) => {
      trackedTasks.value.set(task.taskId, targets[index].id)
      generatingIds.value.add(targets[index].id)
      selectedIds.value.delete(targets[index].id)
    })
    message.value = `已提交 ${result.tasks.length} 项资产生成，完成后可直接确认入库。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '批量生成失败'
  } finally {
    batchSubmitting.value = false
  }
}

async function selectVersion(item: ArtDesignItem, version: number) {
  const updated = await artDesignApi.updateItem(projectId.value, item.id, { selected_version: version, status: 'selected' })
  replaceItem(updated)
}

async function publishItem(item: ArtDesignItem) {
  publishingIds.value.add(item.id)
  error.value = ''
  try {
    const result = await artDesignApi.publish(projectId.value, item.id)
    if (result.item) replaceItem(result.item)
    catalog.value = await assetCatalogApi.listEntities()
    message.value = `${item.name} 已加入资产库，分镜现在可以使用这项资产。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '加入资产库失败'
  } finally {
    publishingIds.value.delete(item.id)
  }
}

async function remakeExisting(item: ArtDesignItem) {
  const updated = await artDesignApi.updateItem(projectId.value, item.id, { decision: 'new_asset' })
  replaceItem(updated)
  selectedIds.value.add(item.id)
  message.value = `${item.name} 已移入待生成列表。`
}

async function restoreIgnored(item: ArtDesignItem) {
  const updated = await artDesignApi.updateItem(projectId.value, item.id, { decision: 'new_asset' })
  replaceItem(updated)
  selectedIds.value.add(item.id)
  message.value = `${item.name} 已恢复并选中，可参与批量生成。`
}

function buildEventsUrl() {
  const url = new URL('/api/events', window.location.origin)
  url.searchParams.set('project', projectId.value)
  return url.toString()
}

function scheduleBoardRefresh() {
  if (boardRefreshTimer) clearTimeout(boardRefreshTimer)
  boardRefreshTimer = setTimeout(async () => {
    boardRefreshTimer = null
    try {
      board.value = await artDesignApi.getBoard(projectId.value)
    } catch {
      // 下一次任务事件或兜底同步会继续刷新，避免临时网络错误打断页面操作。
    }
  }, 500)
}

function applyTrackedTaskUpdate(taskId: string, itemId: string, task: {
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  error?: string
}) {
  if (task.status === 'done') {
    trackedTasks.value.delete(taskId)
    generatingIds.value.delete(itemId)
    scheduleBoardRefresh()
  } else if (task.status === 'failed' || task.status === 'cancelled') {
    trackedTasks.value.delete(taskId)
    generatingIds.value.delete(itemId)
    error.value = `图片生成失败：${task.error || '请检查模型配置和余额。'}`
  }
}

function handleTaskEvent(event: MessageEvent) {
  const payload = JSON.parse(event.data) as TaskEventPayload
  if (payload.project_id !== projectId.value || payload.type !== 'art.image.generate') return
  const itemId = trackedTasks.value.get(payload.task_id)
  if (!itemId) return
  applyTrackedTaskUpdate(payload.task_id, itemId, {
    status: payload.status,
    error: payload.error,
  })
}

function connectTaskEvents() {
  events?.close()
  events = new EventSource(buildEventsUrl())
  events.addEventListener('task:queued', handleTaskEvent)
  events.addEventListener('task:running', handleTaskEvent)
  events.addEventListener('task:progress', handleTaskEvent)
  events.addEventListener('task:done', handleTaskEvent)
  events.addEventListener('task:failed', handleTaskEvent)
  events.addEventListener('task:cancelled', handleTaskEvent)
  events.onerror = () => {
    events?.close()
    void syncTrackedTasks()
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(connectTaskEvents, 3000)
  }
}

async function syncTrackedTasks() {
  if (!trackedTasks.value.size) return
  try {
    const tasks = await tasksApi.list({ projectId: projectId.value })
    const byId = new Map(tasks.map((task) => [task.id, task]))
    for (const [taskId, itemId] of [...trackedTasks.value.entries()]) {
      const task = byId.get(taskId)
      if (!task) {
        trackedTasks.value.delete(taskId)
        generatingIds.value.delete(itemId)
        continue
      }
      applyTrackedTaskUpdate(taskId, itemId, task)
    }
  } catch {
    // 兜底同步失败不阻塞页面，SSE 仍会继续接收任务状态。
  }
}

async function recoverRunningTasks() {
  try {
    const tasks = await tasksApi.list({ projectId: projectId.value })
    for (const task of tasks) {
      if (task.type !== 'art.image.generate' || (task.status !== 'pending' && task.status !== 'running')) continue
      const payload = task.payload as { itemId?: string } | undefined
      if (!payload?.itemId) continue
      trackedTasks.value.set(task.id, payload.itemId)
      generatingIds.value.add(payload.itemId)
    }
  } catch {
    // 只影响刷新后恢复生成中标记，不阻塞页面读取。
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
        error.value = `图片生成失败：${task.error || '请检查模型配置和余额。'}`
      }
    } catch {
      trackedTasks.value.delete(taskId)
      generatingIds.value.delete(itemId)
    }
  }
}

onMounted(async () => {
  await loadData()
  await recoverRunningTasks()
  connectTaskEvents()
  fallbackSyncTimer = setInterval(syncTrackedTasks, FALLBACK_TASK_SYNC_MS)
})

onBeforeUnmount(() => {
  if (fallbackSyncTimer) clearInterval(fallbackSyncTimer)
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (boardRefreshTimer) clearTimeout(boardRefreshTimer)
  events?.close()
})
</script>

<style scoped>
.art-generation-glass {
  @apply absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 border border-white/10 bg-bg-panel/55 text-center backdrop-blur-md;
}

.art-generation-pulse {
  @apply h-12 w-12 rounded-xl border border-brand-500/40 bg-brand-50/40;
  animation: art-generation-pulse 1.4s ease-in-out infinite;
}

@keyframes art-generation-pulse {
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
