<template>
  <div class="min-h-screen pt-11 dot-grid">
    <AppHeader :title="pageTitle">
      <template #actions>
        <button
          class="btn-secondary text-xs px-3 py-1.5"
          :disabled="loading"
          :title="immersiveMode ? '显示卡片信息和编辑区' : '隐藏文字信息，只看视频画面'"
          @click="immersiveMode = !immersiveMode"
        >
          {{ immersiveMode ? '退出沉浸' : '沉浸看画面' }}
        </button>
        <button class="btn-secondary text-xs px-3 py-1.5" :disabled="loading" @click="loadData()">刷新</button>
        <button
          v-if="canOperateSeedance"
          class="btn-secondary text-xs px-3 py-1.5"
          :disabled="creatingCard || loading"
          title="复制最后一张 Seedance 视频卡片并追加"
          @click="addCard()"
        >
          {{ creatingCard ? '复制中...' : '复制新增卡片' }}
        </button>
        <button
          v-if="canOperateSeedance"
          class="btn-secondary text-xs px-3 py-1.5"
          :disabled="exportingPackage || !videoCount"
          :title="videoCount ? '导出所有 Seedance 视频卡片到达芬奇剪辑包' : '请先生成至少一个视频，再导出剪辑包'"
          @click="downloadEditingPackage"
        >
          {{ exportingPackage ? '导出中...' : '导出剪辑包' }}
        </button>
        <button
          v-if="canOperateSeedance"
          class="btn-primary text-xs px-3 py-1.5"
          :disabled="extracting || Boolean(extractDisabledReason)"
          :title="extractDisabledReason || '从当前剧本生成 Seedance 视频卡片'"
          @click="extractCards"
        >
          {{ extracting ? '处理中...' : '生成视频卡片' }}
        </button>
      </template>
    </AppHeader>

    <main class="max-w-[1680px] mx-auto px-6 py-6 space-y-5">
      <section v-if="!immersiveMode" class="card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-lg font-semibold text-ink-primary">Seedance 视频工作台</h1>
          <p class="mt-1 text-sm text-ink-muted">从当前剧本拆出视频卡片，自动绑定资产库图片，先看图片预览，再逐条生成视频。</p>
          <p class="mt-2 text-xs text-ink-secondary">
            默认参数：16:9 · 480p · RunningHub Seedance2.0 全局参考
          </p>
        </div>
        <div class="flex gap-3 text-sm">
          <div class="rounded-lg bg-bg-elevated border border-line px-4 py-2">
            <div class="text-[11px] text-ink-muted">视频卡片</div>
            <div class="text-lg font-semibold text-ink-primary">{{ cards.length }}</div>
          </div>
          <div class="rounded-lg bg-success-bg border border-success/15 px-4 py-2">
            <div class="text-[11px] text-ink-muted">已有预览</div>
            <div class="text-lg font-semibold text-success">{{ previewCount }}</div>
          </div>
          <div class="rounded-lg bg-brand-50 border border-brand-500/15 px-4 py-2">
            <div class="text-[11px] text-ink-muted">已生成视频</div>
            <div class="text-lg font-semibold text-brand-400">{{ videoCount }}</div>
          </div>
        </div>
      </section>

      <section v-if="extracting" class="card p-6 overflow-hidden relative">
        <div class="seedance-processing-bg" />
        <div class="relative flex flex-wrap items-center gap-5">
          <div class="seedance-spinner">
            <span />
            <span />
            <span />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-ink-primary">{{ extractStage }}</p>
            <div class="mt-3 h-2 rounded-full bg-bg-elevated overflow-hidden">
              <div class="h-full rounded-full bg-brand-400 transition-all duration-500" :style="{ width: `${extractProgress}%` }" />
            </div>
            <p class="mt-2 text-xs text-ink-muted">剧本处理需要一点时间，页面可以保持打开，任务完成后会自动刷新卡片。</p>
          </div>
        </div>
      </section>

      <div v-if="message" class="rounded-lg border border-success/25 bg-success-bg px-4 py-3 text-sm text-success">{{ message }}</div>
      <div v-if="error" class="rounded-lg border border-danger/25 bg-danger-bg px-4 py-3">
        <div class="flex items-start justify-between gap-3">
          <p class="text-sm text-danger whitespace-pre-wrap">{{ error }}</p>
          <button v-if="extractError" class="btn-ghost text-xs text-ink-muted shrink-0 whitespace-nowrap hover:text-brand-500" @click="viewFailedReport">
            {{ viewingReport ? '收起报告' : '查看失败详情' }}
          </button>
        </div>
        <pre v-if="viewingReport && failedReportText" class="mt-3 max-h-72 overflow-auto rounded border border-line bg-bg-page p-3 text-xs text-ink-secondary whitespace-pre-wrap">{{ failedReportText }}</pre>
        <p v-if="viewingReport && !failedReportText" class="mt-2 text-xs text-ink-muted">加载中...</p>
      </div>
      <div v-if="canOperateSeedance && extractDisabledReason && !loading" class="rounded-lg border border-warning/25 bg-warning-bg px-4 py-3 text-sm text-warning">
        {{ extractDisabledReason }}
      </div>

      <section v-if="cards.length && !immersiveMode && canOperateSeedance" class="card p-4 flex flex-wrap items-center gap-3">
        <button class="btn-primary text-sm px-5" :disabled="batchPreviewing || !cards.length" @click="generatePreviewBatch">
          {{ batchPreviewing ? '提交中...' : '批量生成图片预览' }}
        </button>
        <span class="text-sm text-ink-secondary">先看静态预览，确认画面方向后再逐条生成视频。</span>
        <div class="ml-auto rounded-lg border border-line bg-bg-elevated px-3 py-2 text-xs text-ink-secondary">
          图片预览：RH G-2 · 2K · 16:9
        </div>
      </section>

      <section v-if="loading" class="card p-14 text-center text-ink-muted">读取中...</section>
      <section v-else-if="!cards.length" class="card p-14 text-center">
        <p class="text-lg font-medium text-ink-primary">还没有 Seedance 视频卡片</p>
        <p class="mt-2 text-sm text-ink-muted">
          {{ canOperateSeedance ? '点击“生成视频卡片”，系统会按当前项目剧本拆分视频段落。' : '当前项目还没有可查看的视频卡片。' }}
        </p>
      </section>

      <section
        v-else
        class="grid gap-4"
        :class="immersiveMode ? 'sm:grid-cols-2 xl:grid-cols-3' : 'sm:grid-cols-2 2xl:grid-cols-3'"
      >
        <div v-for="card in cards" :key="card.id" class="group/seedance-card relative">
          <article
            class="card-hover overflow-hidden"
            :class="immersiveMode ? 'bg-black border-line/70' : ''"
            @pointerdown.capture="selectPromptChatCard(card.id)"
            @pointerenter="playCardVideo(card.id)"
            @mouseenter="playCardVideo(card.id)"
            @mouseleave="pauseCardVideo(card.id)"
          >
          <div class="relative bg-bg-elevated">
            <div class="aspect-video bg-bg-panel">
              <video
                v-if="visibleVideo(card)"
                :ref="(el) => setCardVideoRef(card.id, el)"
                class="w-full h-full object-cover"
                muted
                loop
                playsinline
                preload="metadata"
                :src="visibleVideo(card)?.public_url"
                @click="openViewer(card.id)"
                @error="markVideoBroken(card)"
                @pointerenter="playCardVideo(card.id)"
                @mouseenter="playCardVideo(card.id)"
              />
              <button
                v-else-if="visiblePreview(card)"
                class="group relative h-full w-full"
                type="button"
                title="点击放大查看预览图"
                @click="openViewer(card.id)"
              >
                <img
                  class="h-full w-full object-cover"
                  :src="visiblePreview(card)?.public_url"
                  :alt="card.title"
                  loading="lazy"
                  decoding="async"
                />
                <span class="absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100">
                  放大查看
                </span>
              </button>
              <div v-else class="h-full flex items-center justify-center text-sm text-ink-muted">等待图片预览</div>
            </div>

            <div
              v-if="selectedVideo(card)?.public_url && selectedPreview(card)?.public_url"
              class="absolute bottom-2 left-2 z-20 flex rounded-full bg-black/55 p-0.5 text-[11px] text-white shadow-sm backdrop-blur"
            >
              <button
                type="button"
                class="rounded-full px-2 py-1 transition-colors"
                :class="cardMediaMode(card) === 'preview' ? 'bg-white text-ink-primary' : 'hover:bg-white/15'"
                @click.stop="setCardMediaMode(card.id, 'preview')"
              >
                分镜
              </button>
              <button
                type="button"
                class="rounded-full px-2 py-1 transition-colors"
                :class="cardMediaMode(card) === 'video' ? 'bg-white text-ink-primary' : 'hover:bg-white/15'"
                @click.stop="setCardMediaMode(card.id, 'video')"
              >
                视频
              </button>
            </div>

            <div v-if="isBusy(card)" class="seedance-glass-generating absolute inset-0 z-10 flex flex-col items-center justify-center gap-2">
              <div class="seedance-spinner scale-75">
                <span />
                <span />
                <span />
              </div>
              <span class="text-xs text-ink-secondary">{{ statusLabel(card) }}</span>
            </div>

            <div class="absolute left-2 top-2 z-20 flex flex-wrap items-center gap-1.5">
              <span class="rounded-full bg-black/45 px-2 py-0.5 text-xs font-semibold text-white">#{{ card.index }}</span>
              <span v-if="!immersiveMode" class="rounded-full border px-2 py-0.5 text-[11px] shadow-sm" :class="statusClass(card)">{{ statusLabel(card) }}</span>
            </div>
            <button
              v-if="visibleVideo(card) || visiblePreview(card)"
              class="absolute right-2 top-2 z-20 rounded-full bg-black/45 px-2 py-1 text-[11px] text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/seedance-card:opacity-100"
              type="button"
              :title="visibleVideo(card) ? '放大播放' : '放大查看'"
              @click="openViewer(card.id)"
            >
              {{ visibleVideo(card) ? '播放' : '查看' }}
            </button>
          </div>

          <div v-if="!immersiveMode" class="p-3 space-y-3">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <h2 class="font-semibold text-ink-primary truncate">{{ card.title }}</h2>
                <p class="mt-1 text-xs text-ink-muted line-clamp-2">{{ card.description || '暂无描述' }}</p>
              </div>
              <select
                v-if="card.video_versions.length > 1"
                class="input h-8 w-20 text-xs"
                :value="selectedVideo(card)?.version"
                @change="selectVideoVersion(card, Number(($event.target as HTMLSelectElement).value))"
              >
                <option v-for="version in card.video_versions" :key="version.version" :value="version.version">v{{ version.version }}</option>
              </select>
            </div>

            <div class="flex flex-wrap gap-1.5 text-[11px] text-ink-secondary">
              <span class="rounded-full border border-line bg-bg-elevated px-2 py-0.5">{{ card.duration }} 秒</span>
              <span class="rounded-full border border-line bg-bg-elevated px-2 py-0.5">{{ card.aspect_ratio }}</span>
              <span class="rounded-full border border-line bg-bg-elevated px-2 py-0.5">{{ card.resolution }}</span>
              <span class="rounded-full border border-line bg-bg-elevated px-2 py-0.5">视频 v{{ selectedVideo(card)?.version || 0 }}</span>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0 flex flex-wrap items-center gap-1.5 overflow-hidden">
                <div class="flex -space-x-2 overflow-hidden">
                  <img
                    v-for="asset in visualAssetBindings(card).slice(0, 6)"
                    :key="asset.file_id"
                    class="w-8 h-8 rounded-full border border-bg-panel object-cover bg-bg-elevated"
                    :src="asset.public_url"
                    :title="`@${asset.name}`"
                    :alt="asset.name"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <span
                  v-if="audioAssetBindings(card).length"
                  class="rounded-full border border-line bg-bg-elevated px-2 py-1 text-[11px] text-ink-secondary"
                  :title="audioAssetBindings(card).map((asset) => asset.name).join('、')"
                >
                  声音 {{ audioAssetBindings(card).length }}
                </span>
                <span v-if="!canGenerateVideo(card)" class="rounded-full border border-warning/25 bg-warning-bg px-2 py-1 text-[11px] text-warning">
                  未绑定 @资产
                </span>
              </div>
              <button v-if="canOperateSeedance" class="btn-secondary text-xs px-3 py-1.5" @click="toggleEdit(card.id)">
                {{ editingCardId === card.id ? '收起' : '编辑' }}
              </button>
            </div>
            <p
              v-if="assetReviewText(card)"
              class="rounded-lg border border-warning/25 bg-warning-bg px-2.5 py-2 text-xs leading-5 text-warning"
            >
              {{ assetReviewText(card) }}
            </p>

            <div v-if="canOperateSeedance" class="flex gap-2">
              <button class="btn-secondary text-sm flex-1" :disabled="isBusy(card)" @click="generatePreview(card)">
                {{ card.preview_versions.length ? '重做预览' : '生成预览' }}
              </button>
              <button class="btn-primary text-sm flex-1" :disabled="isBusy(card) || !canGenerateVideo(card)" @click="generateVideo(card)">
                {{ card.video_versions.length ? '重做视频' : '生成视频' }}
              </button>
            </div>

            <div
              v-if="editingCardId === card.id"
              class="fixed inset-0 z-[160] bg-black/80 p-5 backdrop-blur-sm"
              @wheel.stop
            >
              <div class="mx-auto flex h-full max-w-[min(96vw,1760px)] flex-col rounded-2xl border border-line bg-bg-panel shadow-2xl" @wheel.stop>
                <div class="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                  <div class="min-w-0">
                    <p class="truncate text-sm font-medium text-ink-primary">{{ card.title }}</p>
                    <p class="text-xs text-ink-muted">左侧参考当前画面，右侧编辑卡片内容、提示词、资产和连续性参考帧。</p>
                  </div>
                  <button
                    class="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted transition-colors hover:border-brand-500/40 hover:text-brand-400"
                    title="关闭编辑"
                    @click="toggleEdit(card.id)"
                  >
                    <svg class="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                  </button>
                </div>
                <div class="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(28rem,52%)_minmax(0,1fr)]">
                  <aside class="flex min-h-0 flex-col border-r border-line bg-bg-elevated/60">
                    <div class="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
                      <p class="truncate text-xs font-medium text-ink-secondary">当前画面</p>
                      <span class="rounded-full border px-2 py-0.5 text-[11px]" :class="statusClass(card)">
                        {{ statusLabel(card) }}
                      </span>
                    </div>
                    <div class="relative flex min-h-0 flex-1">
                      <button
                        v-if="visibleVideo(card)"
                        type="button"
                        class="group flex min-h-0 flex-1 items-center justify-center bg-black/80"
                        title="放大播放视频"
                        @click="openViewer(card.id)"
                      >
                        <video
                          class="max-h-full max-w-full object-contain"
                          muted
                          loop
                          playsinline
                          preload="metadata"
                          :src="visibleVideo(card)?.public_url"
                          @error="markVideoBroken(card)"
                          @pointerenter="playInlineVideo"
                          @mouseenter="playInlineVideo"
                          @mouseleave="pauseInlineVideo"
                        />
                      </button>
                      <button
                        v-else-if="visiblePreview(card)"
                        type="button"
                        class="group flex min-h-0 flex-1 items-center justify-center bg-black/80"
                        title="放大查看预览图"
                        @click="openViewer(card.id)"
                      >
                        <img
                          class="max-h-full max-w-full object-contain"
                          :src="selectedPreview(card)?.public_url"
                          :alt="card.title"
                          draggable="false"
                          loading="lazy"
                          decoding="async"
                        />
                      </button>
                      <div v-else class="flex min-h-[18rem] flex-1 items-center justify-center px-6 text-center text-sm text-ink-muted">
                        这张卡片还没有图片预览，先生成图片预览后再对图修改。
                      </div>
                      <div v-if="isBusy(card)" class="seedance-glass-generating absolute inset-0 z-10 flex flex-col items-center justify-center gap-2">
                        <div class="seedance-spinner scale-75">
                          <span />
                          <span />
                          <span />
                        </div>
                        <span class="text-xs text-ink-secondary">{{ statusLabel(card) }}</span>
                      </div>
                    </div>
                    <div class="border-t border-line px-4 py-3">
                      <p class="line-clamp-3 text-xs leading-5 text-ink-secondary">{{ card.description || '暂无描述' }}</p>
                    </div>
                  </aside>
                  <div class="min-h-0 overflow-y-auto p-4 space-y-3" @wheel.stop>
              <div
                v-if="card.quality_warnings?.length"
                class="rounded-lg border border-warning/35 bg-warning-bg px-3 py-2 text-xs leading-5 text-warning"
              >
                <div class="font-medium">需要检查</div>
                <div v-for="warning in card.quality_warnings" :key="warning">{{ warning }}</div>
              </div>
              <div class="grid grid-cols-[1fr_5rem_5.5rem] gap-2">
                <input v-model="card.title" class="input text-sm" placeholder="标题" @input="scheduleAutoSave(card)" />
                <input v-model.number="card.duration" type="number" min="4" max="15" class="input text-sm" @input="scheduleAutoSave(card)" />
                <select v-model="card.resolution" class="input text-sm" @change="scheduleAutoSave(card)">
                  <option value="480p">480p</option>
                  <option value="720p">720p</option>
                  <option value="1080p">1080p</option>
                </select>
              </div>
              <textarea v-model="card.description" class="input min-h-[58px] text-sm" placeholder="描述" @input="scheduleAutoSave(card)" />
              <div class="relative">
                <textarea
                  :ref="(el) => setPromptInputRef(card.id, el)"
                  v-model="card.prompt"
                  class="input min-h-[360px] pr-12 text-sm leading-relaxed"
                  placeholder="Seedance2.0 提示词。输入 @ 选择资产图片或已引用参考帧。"
                  @input="handlePromptInput($event, card)"
                  @keydown="handlePromptKeydown($event, card)"
                  @blur="handlePromptBlur"
                />
                <button
                  type="button"
                  class="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-bg-panel text-ink-muted transition-colors hover:border-brand-500/40 hover:text-brand-400"
                  title="全屏编辑提示词"
                  @click="openPromptFullscreen(card.id)"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 3H3v5m13-5h5v5M8 21H3v-5m18 0v5h-5M3 3l6 6m12-6-6 6M3 21l6-6m12 6-6-6"/>
                  </svg>
                </button>
              </div>
              <div class="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-bg-panel px-3 py-2">
                <button class="btn-secondary text-sm px-4 py-2" :disabled="isBusy(card)" @click="generatePreview(card)">
                  {{ card.preview_versions.length ? '重新生成预览图' : '生成预览图' }}
                </button>
                <button class="btn-primary text-sm px-4 py-2" :disabled="isBusy(card) || !canGenerateVideo(card)" @click="generateVideo(card)">
                  {{ card.video_versions.length ? '重做视频' : '生成视频' }}
                </button>
                <span v-if="isBusy(card)" class="text-xs text-ink-muted">当前任务处理中</span>
              </div>
              <div
                v-if="mentionState.open && mentionState.cardId === card.id && mentionOptions.length"
                class="fixed z-[180] max-h-80 w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-line bg-bg-panel shadow-2xl"
                :style="{ left: `${mentionState.left}px`, top: `${mentionState.top}px` }"
                @wheel.stop
              >
                <button
                  v-for="option in mentionOptions"
                  :key="option.id"
                  type="button"
                  class="w-full grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-bg-elevated"
                  @mousedown.prevent="insertMention(card, option)"
                  @click.prevent="insertMention(card, option)"
                >
                  <img :src="option.public_url" class="w-11 h-11 rounded-lg object-cover bg-bg-elevated border border-line" :alt="option.title" />
                  <div class="min-w-0">
                    <div class="text-sm text-ink-primary truncate">{{ option.alias }} · {{ option.title }}</div>
                    <div class="text-xs text-ink-muted truncate">{{ option.subtitle }}</div>
                  </div>
                  <span
                    v-if="option.kind === 'asset'"
                    class="rounded-full bg-success-bg px-2 py-0.5 text-[10px] text-success border border-success/25"
                  >
                    已加入
                  </span>
                  <span
                    v-else-if="option.kind === 'local'"
                    class="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] text-brand-300 border border-brand-500/25"
                  >
                    本卡图片
                  </span>
                </button>
              </div>

              <div>
                <p class="mb-2 text-xs text-ink-muted">提示词里的 @图片 / @参考帧 对应关系</p>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="(binding, index) in visualAssetBindings(card)"
                    :key="binding.file_id"
                    type="button"
                    class="rounded-full border border-brand-500/20 bg-brand-50 px-2 py-1 text-xs text-brand-300"
                    :title="`查看 ${binding.name}`"
                    @click="openAssetBindingPreview(binding, seedanceBindingAlias(card, binding, index))"
                  >
                    {{ seedanceBindingAlias(card, binding, index) }} = {{ binding.name }}
                  </button>
                  <button
                    v-for="(binding, index) in visualAssetBindings(card)"
                    :key="`crop-map-${binding.file_id}`"
                    type="button"
                    class="rounded-full border border-brand-500/20 bg-bg-panel px-2 py-1 text-xs text-ink-secondary hover:border-brand-500/40 hover:text-brand-400"
                    :title="`裁切 ${binding.name}`"
                    @click="openAssetBindingCropper(card, binding)"
                  >
                    裁切{{ seedanceBindingAlias(card, binding, index) }}
                  </button>
                  <button
                    v-for="(reference, index) in card.continuity_references"
                    :key="`continuity-map-${reference.id}`"
                    type="button"
                    class="rounded-full border border-warning/25 bg-warning-bg px-2 py-1 text-xs text-warning disabled:cursor-not-allowed disabled:opacity-60"
                    :disabled="!continuityReferenceFrame(card, reference.id)?.public_url"
                    :title="`查看 ${continuityReferenceSourceLabel(card, reference.id)}`"
                    @click="openContinuityReferencePreview(card, reference.id, index)"
                  >
                    {{ continuityAlias(reference.mode, index) }} = {{ continuityReferenceSourceLabel(card, reference.id) }}
                  </button>
                  <span
                    v-for="reference in card.local_references"
                    :key="`local-map-${reference.id}`"
                    class="inline-flex overflow-hidden rounded-full border border-brand-500/20 bg-brand-50 text-xs text-brand-300"
                  >
                    <button
                      type="button"
                      class="px-2 py-1 hover:bg-brand-500/10"
                      :title="`查看 ${reference.name}`"
                      @click="openLocalReferencePreview(reference.public_url, reference.name)"
                    >
                      @{{ reference.name }} = {{ reference.original_name || '本卡图片' }}
                    </button>
                    <button
                      type="button"
                      class="border-l border-brand-500/20 px-2 py-1 text-danger hover:bg-danger-bg"
                      title="删除这张本卡图片"
                      @click="removeLocalReference(card, reference.id)"
                    >
                      删除
                    </button>
                  </span>
                  <span v-if="!visualAssetBindings(card).length && !card.continuity_references.length && !card.local_references?.length" class="text-xs text-ink-muted">在提示词里输入 @ 选择资产图或已引用参考帧，系统会自动插入对应编号。</span>
                </div>
              </div>

              <details class="rounded-lg border border-line bg-bg-panel px-3 py-2">
                <summary class="cursor-pointer text-xs text-ink-secondary">当前卡片资产卡槽</summary>
                <div
                  v-if="assetReviewText(card)"
                  class="mt-2 rounded-lg border border-warning/25 bg-warning-bg px-2.5 py-2 text-[11px] leading-5 text-warning"
                >
                  {{ assetReviewText(card) }}
                </div>
                <div class="mt-3">
                  <div class="flex gap-1 rounded-lg border border-line bg-bg-elevated/45 p-1">
                    <button
                      v-for="group in slotAssetGroups"
                      :key="group.type"
                      type="button"
                      class="flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs transition-colors"
                      :class="activeSlotType === group.type ? 'bg-brand-500 text-white shadow-sm' : 'text-ink-secondary hover:bg-bg-panel hover:text-ink-primary'"
                      @click="activeSlotType = group.type"
                    >
                      <span>{{ group.label }}</span>
                      <span class="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px]">
                        {{ selectedAssetCount(card, group.type) }}/{{ group.assets.length }}
                      </span>
                    </button>
                  </div>
                  <input
                    v-model="slotSearch"
                    type="search"
                    class="mt-2 w-full rounded-lg border border-line bg-bg-elevated/55 px-3 py-2 text-xs text-ink-primary outline-none transition-colors placeholder:text-ink-muted focus:border-brand-500/50"
                    :placeholder="`搜索${activeSlotGroup.label}资产`"
                  />
                  <div class="mt-2 max-h-44 overflow-y-auto rounded-lg border border-line/70 bg-bg-elevated/35 p-2">
                    <div v-if="filteredActiveSlotAssets.length" class="grid gap-2 sm:grid-cols-2">
                    <label
                      v-for="asset in visibleActiveSlotAssets"
                      :key="asset.file.id"
                      class="flex min-w-0 items-center gap-2 rounded border border-transparent px-1.5 py-1 text-xs text-ink-secondary transition-colors hover:border-line hover:bg-bg-panel"
                    >
                      <input
                        type="checkbox"
                        class="accent-brand-500"
                        :checked="card.asset_catalog_file_ids.includes(asset.file.id)"
                        @change="toggleAsset(card, asset.file.id)"
                      />
                      <img
                        v-if="asset.file.file_type === 'image' || asset.file.file_type === 'reference'"
                        :src="assetFilePreviewUrl(asset.file)"
                        class="w-8 h-8 rounded object-cover border border-line"
                        loading="lazy"
                        decoding="async"
                        :alt="asset.entity.display_name"
                      />
                      <span
                        v-else
                        class="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-line bg-bg-panel text-[10px] text-ink-muted"
                      >
                        声音
                      </span>
                      <span class="min-w-0 flex-1 truncate">@{{ asset.entity.display_name }}</span>
                      <button
                        v-if="asset.file.file_type === 'image' || asset.file.file_type === 'reference'"
                        type="button"
                        class="rounded border border-line bg-bg-panel px-2 py-1 text-[11px] text-ink-secondary hover:border-brand-500/40 hover:text-brand-400"
                        title="裁切出当前卡片专用参考图，不修改原资产"
                        @click.prevent.stop="openAssetCropper(card, asset)"
                      >
                        裁切
                      </button>
                    </label>
                    <button
                      v-if="filteredActiveSlotAssets.length > slotVisibleLimit"
                      type="button"
                      class="sm:col-span-2 rounded border border-line bg-bg-panel px-2 py-1.5 text-xs text-ink-secondary hover:border-brand-500/40 hover:text-brand-400"
                      @click="slotVisibleLimit += SLOT_PAGE_SIZE"
                    >
                      加载更多（{{ Math.min(SLOT_PAGE_SIZE, filteredActiveSlotAssets.length - slotVisibleLimit) }}）
                    </button>
                    </div>
                    <p v-else-if="activeSlotGroup.assets.length" class="text-[11px] text-ink-muted">
                      没有找到匹配的资产，换个关键词试试。
                    </p>
                    <p v-else class="text-[11px] text-ink-muted">
                      {{ activeSlotGroup.emptyText }}
                    </p>
                  </div>
                </div>
                <div
                  class="mt-3 rounded-lg border border-dashed border-line bg-bg-elevated/30 p-3 text-xs transition-colors"
                  :class="localReferenceUploadingByCard[card.id] ? 'opacity-70' : 'hover:border-brand-500/40'"
                  @dragover.prevent
                  @drop.prevent="handleLocalReferenceDrop(card, $event)"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p class="font-medium text-ink-secondary">本卡手动图片</p>
                      <p class="mt-1 text-[11px] text-ink-muted">拖拽电脑图片到这里，保存到当前项目文件夹；提示词里用 @图片名 调用。</p>
                    </div>
                    <button
                      type="button"
                      class="btn-secondary px-2.5 py-1 text-xs"
                      :disabled="localReferenceUploadingByCard[card.id]"
                      @click="pickLocalReferenceFile(card)"
                    >
                      {{ localReferenceUploadingByCard[card.id] ? '上传中...' : '选择图片' }}
                    </button>
                  </div>
                  <div v-if="card.local_references?.length" class="mt-3 flex flex-wrap gap-2">
                    <div
                      v-for="reference in card.local_references"
                      :key="reference.id"
                      class="group flex max-w-full items-center gap-2 rounded-lg border border-line bg-bg-panel px-2 py-1.5"
                    >
                      <img :src="reference.public_url" class="h-9 w-9 rounded object-cover border border-line" :alt="reference.name" />
                      <div class="min-w-0">
                        <div class="truncate text-xs text-ink-primary">@{{ reference.name }}</div>
                        <div class="truncate text-[10px] text-ink-muted">{{ reference.original_name || '项目内图片' }}</div>
                      </div>
                      <button
                        type="button"
                        class="rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-danger-bg hover:text-danger"
                        title="删除本卡图片"
                        @click="removeLocalReference(card, reference.id)"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </div>
                <p class="mt-2 text-[11px] leading-5 text-ink-muted">
                  @ 只会弹出这里已勾选的图片；声音资产会作为 Seedance 视频生成的声音参考，不参与图片预览参考图。
                </p>
              </details>

              <div v-if="card.video_versions.length" class="rounded-lg border border-line bg-bg-panel p-2">
                <p class="mb-2 text-xs text-ink-muted">视频版本</p>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="version in card.video_versions"
                    :key="version.version"
                    class="rounded-full border px-3 py-1 text-xs"
                    :class="version.version === selectedVideo(card)?.version ? 'border-brand-500/40 bg-brand-50 text-brand-300' : 'border-line text-ink-secondary'"
                    :title="videoCostTitle(version)"
                    @click="selectVideoVersion(card, version.version)"
                  >
                    v{{ version.version }}<span v-if="videoCostLabel(version)"> · {{ videoCostLabel(version) }}</span>
                  </button>
                </div>
              </div>

              <div class="rounded-lg border border-line bg-bg-panel p-3 space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-medium text-ink-secondary">连续性参考帧</p>
                  <span v-if="card.reference_frames.length" class="text-[11px] text-ink-muted">
                    本卡已截取 {{ card.reference_frames.length }} 帧
                  </span>
                </div>

                <div v-if="card.reference_frames.length" class="flex gap-2 overflow-x-auto pb-1">
                  <img
                    v-for="frame in card.reference_frames"
                    :key="frame.id"
                    :src="frame.public_url"
                    class="h-16 w-28 shrink-0 rounded border border-line object-cover"
                    :title="`当前卡片参考帧 ${frame.source_time_seconds?.toFixed?.(2) ?? ''}s`"
                    :alt="`${card.title} 参考帧`"
                  />
                </div>

                <div v-if="availableContinuityFrames(card).length" class="space-y-2">
                  <div class="grid gap-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
                    <select
                      class="input text-xs"
                      :value="continuityModeForCard(card)"
                      @change="continuityModeByCard[card.id] = (($event.target as HTMLSelectElement).value as SeedanceContinuityReferenceMode)"
                    >
                      <option v-for="option in continuityModeOptions" :key="option.value" :value="option.value">
                        {{ option.label }}
                      </option>
                    </select>
                    <input
                      v-if="continuityModeForCard(card) !== 'custom'"
                      class="input text-xs"
                      :value="continuityNoteForCard(card)"
                      readonly
                    />
                    <input
                      v-else
                      v-model="continuityNoteByCard[card.id]"
                      class="input text-xs"
                      placeholder="自定义这张参考帧在下一段里的用途"
                    />
                  </div>
                  <div class="flex gap-2 overflow-x-auto pb-1">
                    <button
                      v-for="item in availableContinuityFrames(card)"
                      :key="item.frame.id"
                      type="button"
                      class="group relative h-20 w-36 shrink-0 overflow-hidden rounded border border-line bg-bg-elevated disabled:cursor-not-allowed disabled:opacity-60"
                      :disabled="addingContinuityCardId === card.id"
                      @click="addContinuityReference(card, item.source.id, item.frame.id)"
                    >
                      <img :src="item.frame.public_url" class="h-full w-full object-cover" :alt="`${item.source.title} 参考帧`" />
                      <span class="absolute left-1 top-1 max-w-[8rem] truncate rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/90">
                        {{ item.source.title }}
                      </span>
                      <span class="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100">
                        引用到本卡
                      </span>
                    </button>
                  </div>
                </div>
                <p v-else class="text-[11px] leading-5 text-ink-muted">
                  当前项目还没有其他镜头可引用的截图。先放大任意已生成视频，暂停到合适画面后点击“截取当前帧”。
                </p>

                <div v-if="card.continuity_references.length" class="space-y-2">
                  <p class="text-[11px] text-ink-muted">本卡已引用</p>
                  <div class="grid gap-2">
                    <div
                      v-for="reference in card.continuity_references"
                      :key="reference.id"
                      class="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-2 rounded border border-line bg-bg-elevated/45 p-2"
                    >
                      <img
                        v-if="continuityReferenceFrame(card, reference.id)"
                        :src="continuityReferenceFrame(card, reference.id)?.public_url"
                        class="h-12 w-20 rounded object-cover"
                        alt="已引用参考帧"
                      />
                      <div v-else class="h-12 w-20 rounded bg-bg-panel" />
                      <p class="min-w-0 text-[11px] leading-5 text-ink-secondary">{{ reference.note }}</p>
                      <button class="btn-ghost text-xs text-danger" @click="removeContinuityReference(card, reference.id)">
                        取消
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <button class="btn-secondary text-sm" :disabled="savingIds.has(card.id)" @click="saveCard(card)">
                {{ savingIds.has(card.id) ? '保存中...' : '保存修改' }}
                </button>
                <span class="text-xs text-ink-muted">{{ autoSaveStatusText(card.id) }}</span>
              </div>
              <div class="grid gap-2 sm:grid-cols-2">
                <button
                  v-if="canOperateSeedance && isBusy(card)"
                  class="btn-secondary text-sm border-warning/30 text-warning hover:bg-warning-bg"
                  :disabled="!card.task_id || cancellingTaskIds.has(card.task_id)"
                  @click="cancelCardTask(card)"
                >
                  {{ card.task_id && cancellingTaskIds.has(card.task_id) ? '取消中...' : '取消生成' }}
                </button>
                <button
                  v-if="canDeleteCards"
                  class="btn-secondary text-sm border-danger/30 text-danger hover:bg-danger-bg"
                  :disabled="deletingCardId === card.id || isBusy(card)"
                  @click="deleteCard(card)"
                >
                  {{ deletingCardId === card.id ? '删除中...' : '删除卡片' }}
                </button>
              </div>
            </div>
                </div>
              </div>
            </div>
          </div>
          </article>
          <button
            v-if="!immersiveMode && canOperateSeedance"
            class="absolute -right-3 top-24 z-20 flex h-7 w-7 items-center justify-center rounded-full border border-brand-500 bg-bg-panel text-brand-400 opacity-0 shadow-sm transition-all duration-150 hover:bg-brand-500 hover:text-white hover:shadow-glow-sm group-hover/seedance-card:opacity-100"
            :disabled="creatingCard"
            title="复制当前卡片并插入到后面"
            @click="addCard(card.id)"
          >
            <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 4v16m-8-8h16"/>
            </svg>
          </button>
        </div>
      </section>
    </main>
    <SeedancePromptChat
      v-if="canOperateSeedance"
      :project-id="projectId"
      :current-card="promptChatCard"
      @apply-prompt="applyPromptChatSuggestion"
    />
    <ImagePreviewModal
      v-if="previewModal.url"
      :image-url="previewModal.url"
      :title="previewModal.title"
      @close="previewModal.url = ''"
    />
    <Teleport to="body">
      <div
        v-if="cropModal.open"
        class="fixed inset-0 z-[168] bg-black/82 p-5 backdrop-blur-sm"
        @click.self="closeAssetCropper"
      >
        <div class="mx-auto flex h-full max-w-[min(96vw,1280px)] flex-col rounded-2xl border border-line bg-bg-panel shadow-2xl">
          <div class="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-ink-primary">裁切当前卡片资产图</p>
              <p class="text-xs text-ink-muted">只生成本卡片专用参考图，不修改资产库原图。</p>
            </div>
            <button
              class="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted transition-colors hover:border-brand-500/40 hover:text-brand-400"
              title="关闭"
              @click="closeAssetCropper"
            >
              <svg class="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>

          <div class="grid min-h-0 flex-1 gap-4 overflow-hidden p-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div class="flex min-h-0 items-center justify-center overflow-auto rounded-xl border border-line bg-black/80 p-4">
              <div class="relative inline-block max-h-full max-w-full select-none">
                <img
                  ref="cropImageRef"
                  :src="cropModal.url"
                  :alt="cropModal.assetName"
                  class="block max-h-[calc(100vh-13rem)] max-w-full rounded-lg object-contain"
                  draggable="false"
                  @load="ensureDefaultCrop"
                  @pointerdown.prevent="startCropDrag"
                />
                <div class="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-white/20" />
                <div
                  v-if="cropModal.crop.width > 0 && cropModal.crop.height > 0"
                  class="pointer-events-none absolute border-2 border-brand-400 bg-brand-500/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
                  :style="cropBoxStyle"
                />
              </div>
            </div>

            <aside class="flex min-h-0 flex-col rounded-xl border border-line bg-bg-elevated/50 p-3">
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-ink-primary">{{ cropModal.assetName }}</p>
                <p class="mt-1 text-xs leading-5 text-ink-muted">在左侧图片上拖拽矩形区域，保存后会出现在“本卡手动图片”里，提示词输入 @ 即可选择。</p>
              </div>
              <label class="mt-4 block text-xs text-ink-secondary">
                本卡图片名称
                <input
                  v-model="cropModal.name"
                  class="input mt-1 h-9 text-sm"
                  placeholder="例如：角色正视图"
                />
              </label>
              <div class="mt-4 rounded-lg border border-line bg-bg-panel px-3 py-2 text-xs text-ink-muted">
                当前裁切：{{ cropPercentLabel }}
              </div>
              <div class="mt-auto flex flex-wrap gap-2 pt-4">
                <button class="btn-secondary flex-1 text-sm" type="button" @click="resetCropSelection">重置</button>
                <button
                  class="btn-primary flex-1 text-sm"
                  type="button"
                  :disabled="cropModal.saving || !canSaveCrop"
                  @click="saveAssetCrop"
                >
                  {{ cropModal.saving ? '保存中...' : '保存裁切图' }}
                </button>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </Teleport>
    <Teleport to="body">
      <div
        v-if="promptFullscreenCard"
        class="fixed inset-0 z-[165] bg-black/80 p-5 backdrop-blur-sm"
        @wheel.stop
      >
        <div class="mx-auto flex h-full max-w-[min(96vw,1760px)] flex-col rounded-2xl border border-line bg-bg-panel shadow-2xl" @wheel.stop>
          <div class="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div class="min-w-0">
              <p class="text-sm font-medium text-ink-primary truncate">{{ promptFullscreenCard.title }}</p>
              <p class="text-xs text-ink-muted">全屏编辑 Seedance2.0 提示词，内容会同步回当前卡片。</p>
            </div>
            <button
              class="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-muted transition-colors hover:border-brand-500/40 hover:text-brand-400"
              title="关闭"
              @click="closePromptFullscreen"
            >
              <svg class="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>
          <div class="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(30rem,60%)_minmax(0,1fr)]">
            <aside class="flex min-h-0 flex-col border-r border-line bg-bg-elevated/60">
              <div class="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
                <p class="truncate text-xs font-medium text-ink-secondary">最新图片预览</p>
                <span v-if="promptFullscreenPreview" class="rounded-full border border-success/25 bg-success-bg px-2 py-0.5 text-[11px] text-success">
                  v{{ promptFullscreenPreview.version }}
                </span>
              </div>
              <button
                v-if="promptFullscreenPreview?.public_url"
                type="button"
                class="group flex min-h-0 flex-1 items-center justify-center bg-black/80"
                title="放大查看图片预览"
                @click="openLatestPreviewModal(promptFullscreenCard)"
              >
                <img
                  :src="promptFullscreenPreview.public_url"
                  :alt="`${promptFullscreenCard.title} 最新图片预览`"
                  class="max-h-full max-w-full object-contain"
                  draggable="false"
                />
              </button>
              <div v-else class="flex min-h-[18rem] flex-1 items-center justify-center px-6 text-center text-sm text-ink-muted">
                这张卡片还没有图片预览，先生成图片预览后再对图修改提示词。
              </div>
            </aside>
            <div class="flex min-h-0 flex-col p-4">
              <textarea
                ref="fullscreenPromptRef"
                v-model="promptFullscreenCard.prompt"
                class="input min-h-0 flex-1 resize-none text-sm leading-7"
                placeholder="Seedance2.0 提示词。输入 @ 选择当前卡槽里已勾选的资产图片或已引用参考帧。"
                @input="handlePromptInput($event, promptFullscreenCard)"
                @keydown="handlePromptKeydown($event, promptFullscreenCard)"
                @blur="handlePromptBlur"
                @wheel.stop
              />
              <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span>@ 会选择当前卡片已勾选的资产图片，以及本卡已引用的参考帧。</span>
                <button class="btn-primary text-xs px-4 py-1.5" @click="closePromptFullscreen">完成</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
    <Teleport to="body">
      <div
        v-if="viewerOpen && activeViewerCard && activeViewerUrl"
        class="fixed inset-0 z-[170] bg-black/92 backdrop-blur-sm"
        @click.self="closeViewer"
      >
        <button
          class="absolute right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
          title="关闭"
          @click="closeViewer"
        >
          <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>

        <button
          class="absolute left-5 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full transition-colors"
          :class="canViewerPrev ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canViewerPrev"
          title="上一张"
          @click="viewerPrev"
        >
          <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>

        <button
          class="absolute right-5 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full transition-colors"
          :class="canViewerNext ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canViewerNext"
          title="下一张"
          @click="viewerNext"
        >
          <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
          </svg>
        </button>

        <div class="absolute left-1/2 top-5 z-10 max-w-[min(90vw,760px)] -translate-x-1/2 rounded-full border border-white/10 bg-black/45 px-4 py-2 text-center text-sm text-white/90 backdrop-blur">
          <div class="mb-0.5 font-mono text-xs text-white/55">
            {{ String(activeViewerIndex + 1).padStart(3, '0') }} / {{ viewableCards.length }}
            <span class="ml-2">{{ activeViewerIsVideo ? '视频' : '图片预览' }}</span>
          </div>
          <div class="truncate">{{ activeViewerCard.title }}</div>
        </div>

        <div
          v-if="activeViewerIsVideo && canOperateSeedance"
          class="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-black/55 px-3 py-2 text-xs text-white/85 backdrop-blur"
        >
          <button
            class="rounded-full px-3 py-1.5 font-medium shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            :class="viewerVideoPaused
              ? 'bg-brand-500 text-white shadow-brand-500/30 hover:bg-brand-400'
              : 'bg-white/10 text-white/85 hover:bg-white/20'"
            :disabled="capturingFrameCardId === activeViewerCard.id"
            @click.stop="captureViewerFrame"
          >
            {{ capturingFrameCardId === activeViewerCard.id ? '截取中...' : '截取当前帧' }}
          </button>
          <span :class="viewerVideoPaused ? 'text-white/80' : 'text-white/45'">
            {{ viewerVideoPaused ? '已暂停，可以截取当前画面' : '暂停到想要的画面后截取' }}
          </span>
        </div>

        <div class="flex h-full w-full items-center justify-center px-16 py-20">
          <video
            v-if="activeViewerIsVideo"
            ref="viewerVideoRef"
            data-seedance-viewer-video="true"
            :key="activeViewerCard.id"
            class="max-h-full max-w-full rounded-xl bg-black shadow-2xl"
            :src="activeViewerUrl"
            crossorigin="anonymous"
            controls
            autoplay
            playsinline
            @loadedmetadata="syncViewerVideoState"
            @pause="syncViewerVideoState"
            @play="syncViewerVideoState"
            @ended="syncViewerVideoState"
            @error="activeViewerCard && markVideoBroken(activeViewerCard)"
          />
          <img
            v-else
            class="max-h-full max-w-full select-none rounded-xl object-contain shadow-2xl"
            :src="activeViewerUrl"
            :alt="activeViewerCard.title"
            draggable="false"
          />
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppHeader from '@/components/layout/AppHeader.vue'
import ImagePreviewModal from '@/components/common/ImagePreviewModal.vue'
import SeedancePromptChat from '@/components/seedance/SeedancePromptChat.vue'
import { assetCatalogApi } from '@/api/assetCatalog'
import { projectsApi } from '@/api/projects'
import { seedanceApi } from '@/api/seedance'
import { tasksApi } from '@/api/tasks'
import { useAuthStore } from '@/stores/authStore'
import type {
  AssetCatalogEntity,
  AssetCatalogFile,
  Project,
  SeedanceAssetBinding,
  SeedanceBoard,
  SeedanceCard,
  SeedanceContinuityReferenceMode,
  SeedanceVideoVersion,
  TaskEventPayload,
} from '@/types'

const route = useRoute()
const auth = useAuthStore()
const projectId = computed(() => String(route.params.id ?? ''))
const currentProject = ref<Project | null>(null)
const board = ref<SeedanceBoard | null>(null)
const catalog = ref<AssetCatalogEntity[]>([])
const loading = ref(false)
const extracting = ref(false)
const batchPreviewing = ref(false)
const creatingCard = ref(false)
const exportingPackage = ref(false)
const deletingCardId = ref('')
const cancellingTaskIds = ref(new Set<string>())
const capturingFrameCardId = ref('')
const addingContinuityCardId = ref('')
const extractStage = ref('正在准备')
const extractProgress = ref(0)
const savingIds = ref(new Set<string>())
const trackedTasks = ref(new Map<string, string>())
const dirtyCardIds = ref(new Set<string>())
const autoSaveStatusByCard = reactive<Record<string, 'dirty' | 'saving' | 'saved' | 'error'>>({})
const editingCardId = ref('')
const promptChatCardId = ref('')
const message = ref('')
const error = ref('')
const extractError = ref(false)
const viewingReport = ref(false)
const failedReportText = ref('')
const previewModal = reactive({ url: '', title: '' })
const immersiveMode = ref(false)
const viewerOpen = ref(false)
const activeViewerCardId = ref('')
const promptFullscreenCardId = ref('')
const activeSlotType = ref<SeedanceSlotType>('character')
const localReferenceUploadingByCard = reactive<Record<string, boolean>>({})
const cropImageRef = ref<HTMLImageElement | null>(null)
const promptInputRefs = new Map<string, HTMLTextAreaElement>()
const cardVideoRefs = new Map<string, HTMLVideoElement>()
const activeInlineVideoIds = ref(new Set<string>())
const brokenVideoKeys = ref(new Set<string>())
const mediaModeByCard = reactive<Record<string, 'preview' | 'video'>>({})
const fullscreenPromptRef = ref<HTMLTextAreaElement | null>(null)
const viewerVideoRef = ref<HTMLVideoElement | null>(null)
const viewerVideoPaused = ref(false)
const slotSearch = ref('')
const continuityModeByCard = reactive<Record<string, SeedanceContinuityReferenceMode>>({})
const continuityNoteByCard = reactive<Record<string, string>>({})
const mentionState = reactive({
  open: false,
  cardId: '',
  query: '',
  start: -1,
  left: 0,
  top: 0,
})
let fallbackSyncTimer: ReturnType<typeof setInterval> | null = null
let events: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let pollingTasks = false
let silentRefreshTimer: number | null = null
const autoSaveTimers = new Map<string, number>()

const AUTO_SAVE_DELAY_MS = 1200
const FALLBACK_TASK_SYNC_MS = 30000

const SEEDANCE_PREVIEW_OPTIONS = {
  model: 'rh-image-g-2',
  imageSize: '2k',
} as const

const cards = computed(() => board.value?.cards ?? [])
const pageTitle = computed(() => currentProject.value ? `${currentProject.value.title} · Seedance 视频` : 'Seedance 视频')
const previewCount = computed(() => cards.value.filter((card) => card.preview_versions.length).length)
const videoCount = computed(() => cards.value.filter((card) => card.video_versions.length).length)
const canDeleteCards = computed(() => auth.isAdmin || auth.isDirector)
const canOperateSeedance = computed(() => (
  auth.isAdmin
  || auth.isDirector
  || auth.isAssetArtist
  || auth.user?.role === 'artist'
))
const continuityModeOptions: Array<{ value: SeedanceContinuityReferenceMode; label: string; note: string }> = [
  { value: 'lighting', label: '光影参考', note: '参考上一段选定帧：只作为光影、色调和氛围参考，不要求完全复刻画面。' },
  { value: 'composition', label: '构图连续', note: '参考上一段选定帧：保持镜头方向、空间关系、构图比例和角色站位连续。' },
  { value: 'first_frame', label: '首帧参考', note: '参考上一段选定帧：作为本段首帧构图参考，保持角色位置、镜头方向和光影连续。' },
  { value: 'custom', label: '自定义', note: '参考上一段选定帧：按导演补充说明保持视觉连续。' },
]
const viewableCards = computed(() => cards.value.filter((card) => selectedVideo(card)?.public_url || selectedPreview(card)?.public_url))
const activeViewerIndex = computed(() => {
  if (!activeViewerCardId.value) return -1
  return viewableCards.value.findIndex((card) => card.id === activeViewerCardId.value)
})
const activeViewerCard = computed(() => activeViewerIndex.value >= 0 ? viewableCards.value[activeViewerIndex.value] : null)
const activeViewerVideo = computed(() => activeViewerCard.value ? visibleVideo(activeViewerCard.value) : undefined)
const activeViewerPreview = computed(() => activeViewerCard.value ? visiblePreview(activeViewerCard.value) : undefined)
const activeViewerIsVideo = computed(() => Boolean(activeViewerVideo.value?.public_url))
const activeViewerUrl = computed(() => activeViewerVideo.value?.public_url || activeViewerPreview.value?.public_url || '')
const activeViewerPosterUrl = computed(() => activeViewerVideo.value?.poster_url || activeViewerPreview.value?.public_url || '')
const canViewerPrev = computed(() => activeViewerIndex.value > 0)
const canViewerNext = computed(() => activeViewerIndex.value >= 0 && activeViewerIndex.value < viewableCards.value.length - 1)
const promptFullscreenCard = computed(() => cards.value.find((card) => card.id === promptFullscreenCardId.value) ?? null)
const promptFullscreenPreview = computed(() => promptFullscreenCard.value ? latestPreview(promptFullscreenCard.value) : undefined)
const promptChatCard = computed(() => (
  promptFullscreenCard.value
  ?? cards.value.find((card) => card.id === editingCardId.value)
  ?? activeViewerCard.value
  ?? cards.value.find((card) => card.id === promptChatCardId.value)
  ?? cards.value[0]
  ?? null
))
const cropBoxStyle = computed(() => ({
  left: `${cropModal.crop.x * 100}%`,
  top: `${cropModal.crop.y * 100}%`,
  width: `${cropModal.crop.width * 100}%`,
  height: `${cropModal.crop.height * 100}%`,
}))
const canSaveCrop = computed(() => cropModal.crop.width >= 0.02 && cropModal.crop.height >= 0.02)
const cropPercentLabel = computed(() => {
  if (!canSaveCrop.value) return '请拖拽选择区域'
  return `${Math.round(cropModal.crop.width * 100)}% x ${Math.round(cropModal.crop.height * 100)}%`
})
const extractDisabledReason = computed(() => {
  if (loading.value || extracting.value) return ''
  if (!currentProject.value) return ''
  if (!currentProject.value.script?.trim()) return '当前项目还没有剧本，请先回到故事板页录入剧本，再生成 Seedance 视频卡片。'
  return ''
})
type SeedanceSlotType = 'character' | 'scene' | 'prop' | 'reference' | 'audio'
type SeedanceSlotAsset = { entity: AssetCatalogEntity; file: AssetCatalogFile }
type CropRect = { x: number; y: number; width: number; height: number }
type MentionOption = {
  id: string
  kind: 'asset' | 'continuity' | 'local'
  alias: string
  title: string
  subtitle: string
  public_url: string
  file?: AssetCatalogFile
  entity?: AssetCatalogEntity
}

const cropModal = reactive({
  open: false,
  cardId: '',
  fileId: '',
  assetName: '',
  url: '',
  name: '',
  saving: false,
  crop: { x: 0.05, y: 0.05, width: 0.45, height: 0.9 } as CropRect,
  dragStart: null as null | { x: number; y: number },
})

const imageAssets = computed<SeedanceSlotAsset[]>(() => catalog.value
  .filter((entity) => ['character', 'scene', 'prop', 'reference'].includes(entity.type))
  .flatMap((entity) => (
    entity.files
      .filter((file) => (file.file_type === 'image' || file.file_type === 'reference') && file.status !== 'deprecated' && Boolean(file.public_url))
      .slice(0, entity.type === 'reference' ? 8 : 2)
      .map((file) => ({ entity, file: file as AssetCatalogFile }))
  )))
const audioAssets = computed<SeedanceSlotAsset[]>(() => catalog.value
  .filter((entity) => entity.type === 'audio')
  .flatMap((entity) => (
    entity.files
      .filter((file) => file.file_type === 'audio' && file.status !== 'deprecated' && Boolean(file.public_url))
      .slice(0, 3)
      .map((file) => ({ entity, file: file as AssetCatalogFile }))
  )))
const seedanceSlotAssets = computed<SeedanceSlotAsset[]>(() => [...imageAssets.value, ...audioAssets.value])
const slotAssetGroups = computed(() => [
  {
    type: 'character' as const,
    label: '人物',
    assets: seedanceSlotAssets.value.filter((asset) => asset.entity.type === 'character'),
    emptyText: '资产库还没有人物图片，先到全局资产库补人物资产。',
  },
  {
    type: 'scene' as const,
    label: '场景',
    assets: seedanceSlotAssets.value.filter((asset) => asset.entity.type === 'scene'),
    emptyText: '资产库还没有场景图片，先到全局资产库补场景资产。',
  },
  {
    type: 'prop' as const,
    label: '道具',
    assets: seedanceSlotAssets.value.filter((asset) => asset.entity.type === 'prop'),
    emptyText: '资产库还没有道具图片，先到全局资产库补道具资产。',
  },
  {
    type: 'reference' as const,
    label: '参考图',
    assets: seedanceSlotAssets.value.filter((asset) => asset.entity.type === 'reference' || asset.file.file_type === 'reference'),
    emptyText: '资产库还没有参考图；关键帧、风格参考、构图参考可以先上传到参考图资产。',
  },
  {
    type: 'audio' as const,
    label: '声音',
    assets: seedanceSlotAssets.value.filter((asset) => asset.entity.type === 'audio' || asset.file.file_type === 'audio'),
    emptyText: '资产库还没有声音资产；需要声音参考时，可以先上传音频。',
  },
])
const activeSlotGroup = computed(() => slotAssetGroups.value.find((group) => group.type === activeSlotType.value) ?? slotAssetGroups.value[0])
const SLOT_PAGE_SIZE = 40
const slotVisibleLimit = ref(SLOT_PAGE_SIZE)
const filteredActiveSlotAssets = computed(() => {
  const query = slotSearch.value.trim().toLowerCase()
  if (!query) return activeSlotGroup.value.assets
  return activeSlotGroup.value.assets.filter((asset) => {
    const haystack = [
      asset.entity.display_name,
      asset.entity.description,
      ...asset.entity.aliases.map((alias) => alias.alias),
      asset.file.display_name,
      asset.file.original_name,
      asset.file.note,
      typeLabel(asset.entity.type),
      asset.file.file_type,
    ].join(' ').toLowerCase()
    return haystack.includes(query)
  })
})
const visibleActiveSlotAssets = computed(() => filteredActiveSlotAssets.value.slice(0, slotVisibleLimit.value))

watch(activeSlotType, () => {
  slotSearch.value = ''
  slotVisibleLimit.value = SLOT_PAGE_SIZE
})

watch(slotSearch, () => {
  slotVisibleLimit.value = SLOT_PAGE_SIZE
})
const mentionOptions = computed(() => {
  const card = cards.value.find((item) => item.id === mentionState.cardId)
  if (!card) return []
  const query = mentionState.query.trim().toLowerCase()
  // 中文说明：已有【资产引用】编号优先沿用；额外卡槽图用 @资产名，避免强占 @图片N 造成编号串位。
  const bindings = visualAssetBindings(card)
  const aliasByFileId = imageAliasesByFileId(card, bindings)
  const assetOptions: MentionOption[] = bindings
    .map((binding, index) => ({
      binding,
      index,
      asset: imageAssets.value.find((candidate) => candidate.file.id === binding.file_id),
    }))
    .filter((item) => Boolean(item.asset))
    .map(({ binding, index, asset }) => {
      const item = asset as SeedanceSlotAsset
      return {
        id: `asset:${item.file.id}`,
        kind: 'asset',
        alias: aliasByFileId.get(binding.file_id) ?? `@${binding.name || item.entity.display_name}`,
        title: binding.name || item.entity.display_name,
        subtitle: `${typeLabel(item.entity.type)} · ${item.file.display_name || item.file.original_name}`,
        public_url: item.file.public_url ?? '',
        file: item.file,
        entity: item.entity,
      }
    })
  const continuityOptions = card.continuity_references
    .map((reference, index) => {
      const frame = continuityReferenceFrame(card, reference.id)
      const source = cards.value.find((item) => item.id === reference.source_card_id)
      if (!frame?.public_url) return null
      const alias = continuityAlias(reference.mode, index)
      return {
        id: `continuity:${reference.id}`,
        kind: 'continuity' as const,
        alias,
        title: alias.replace('@', ''),
        subtitle: `${source?.title ?? '上一段'} · ${reference.mode === 'first_frame' ? '首帧参考' : '连续性参考'}${frame.source_time_seconds !== undefined ? ` · ${frame.source_time_seconds.toFixed(2)}s` : ''}`,
        public_url: frame.public_url,
      }
    })
    .filter(Boolean) as MentionOption[]
  const localOptions: MentionOption[] = (card.local_references ?? []).map((reference) => ({
    id: `local:${reference.id}`,
    kind: 'local',
    alias: `@${reference.name}`,
    title: reference.name,
    subtitle: reference.original_name ? `本卡图片 · ${reference.original_name}` : '本卡图片',
    public_url: reference.public_url,
  }))
  const source = [...localOptions, ...continuityOptions, ...assetOptions]
  return (query
    ? source.filter((option) => `${option.alias} ${option.title} ${option.subtitle}`.toLowerCase().includes(query))
    : source
  ).slice(0, 30)
})

function typeLabel(type: AssetCatalogEntity['type']) {
  if (type === 'character') return '角色'
  if (type === 'scene') return '场景'
  if (type === 'prop') return '道具'
  if (type === 'reference') return '参考图'
  if (type === 'audio') return '声音'
  return '资产'
}

function assetFilePreviewUrl(file: AssetCatalogFile) {
  return file.thumbnail_url || file.public_url || ''
}

function clampPercent(value: number) {
  return Math.min(1, Math.max(0, value))
}

function normalizeCropFromPoints(start: { x: number; y: number }, end: { x: number; y: number }): CropRect {
  const left = clampPercent(Math.min(start.x, end.x))
  const top = clampPercent(Math.min(start.y, end.y))
  const right = clampPercent(Math.max(start.x, end.x))
  const bottom = clampPercent(Math.max(start.y, end.y))
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  }
}

function pointerPercent(event: PointerEvent) {
  const image = cropImageRef.value
  if (!image) return null
  const rect = image.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  return {
    x: clampPercent((event.clientX - rect.left) / rect.width),
    y: clampPercent((event.clientY - rect.top) / rect.height),
  }
}

function resetCropSelection() {
  cropModal.crop = { x: 0.05, y: 0.05, width: 0.45, height: 0.9 }
}

function ensureDefaultCrop() {
  if (!canSaveCrop.value) resetCropSelection()
}

function stopCropDrag() {
  cropModal.dragStart = null
  window.removeEventListener('pointermove', moveCropDrag)
  window.removeEventListener('pointerup', stopCropDrag)
}

function moveCropDrag(event: PointerEvent) {
  if (!cropModal.dragStart) return
  const current = pointerPercent(event)
  if (!current) return
  cropModal.crop = normalizeCropFromPoints(cropModal.dragStart, current)
}

function startCropDrag(event: PointerEvent) {
  const point = pointerPercent(event)
  if (!point) return
  cropModal.dragStart = point
  cropModal.crop = { x: point.x, y: point.y, width: 0, height: 0 }
  window.addEventListener('pointermove', moveCropDrag)
  window.addEventListener('pointerup', stopCropDrag)
}

function openAssetCropper(card: SeedanceCard, asset: SeedanceSlotAsset) {
  const url = asset.file.public_url || ''
  if (!url) {
    error.value = '该资产图没有可用原图地址，不能裁切。'
    return
  }
  cropModal.open = true
  cropModal.cardId = card.id
  cropModal.fileId = asset.file.id
  cropModal.assetName = asset.entity.display_name
  cropModal.url = url
  cropModal.name = `${asset.entity.display_name}_正视图`
  cropModal.saving = false
  resetCropSelection()
  mentionState.open = false
}

function openAssetBindingCropper(card: SeedanceCard, binding: SeedanceAssetBinding) {
  const asset = imageAssets.value.find((candidate) => candidate.file.id === binding.file_id)
  if (!asset) {
    error.value = '没有找到这张已绑定资产图，可能资产库已更新，请刷新后再试。'
    return
  }
  openAssetCropper(card, asset)
}

function closeAssetCropper() {
  stopCropDrag()
  cropModal.open = false
  cropModal.cardId = ''
  cropModal.fileId = ''
  cropModal.url = ''
}

function bindingFromSlotAsset(asset: SeedanceSlotAsset): SeedanceAssetBinding | null {
  if (asset.entity.type === 'audio' || asset.file.file_type === 'audio') return null
  if (!asset.file.public_url) return null
  if (!['character', 'scene', 'prop', 'reference'].includes(asset.entity.type)) return null
  return {
    file_id: asset.file.id,
    entity_id: asset.entity.id,
    name: asset.entity.display_name,
    type: asset.entity.type === 'reference' || asset.file.file_type === 'reference'
      ? 'reference'
      : asset.entity.type as SeedanceAssetBinding['type'],
    public_url: asset.file.public_url,
  }
}

function visualAssetBindings(card: SeedanceCard) {
  const excludedIds = new Set(card.asset_catalog_excluded_file_ids ?? [])
  const bindings = card.asset_bindings
    .filter((asset) => asset.type !== 'audio' && Boolean(asset.public_url) && !excludedIds.has(asset.file_id))
    .map((asset) => ({ ...asset }))
  const bindingIds = new Set(bindings.map((asset) => asset.file_id))
  // 中文说明：卡槽刚勾选但还没保存时，后端尚未重算 asset_bindings；这里按勾选顺序实时补齐，保证 @图片 弹窗立刻可用。
  for (const fileId of card.asset_catalog_file_ids) {
    if (excludedIds.has(fileId)) continue
    if (bindingIds.has(fileId)) continue
    const asset = imageAssets.value.find((candidate) => candidate.file.id === fileId)
    if (!asset) continue
    const binding = bindingFromSlotAsset(asset)
    if (!binding) continue
    bindings.push(binding)
    bindingIds.add(binding.file_id)
  }
  return sortBindingsByPromptReferences(card, bindings)
}

function audioAssetBindings(card: SeedanceCard) {
  return card.asset_bindings.filter((asset) => asset.type === 'audio' && Boolean(asset.public_url))
}

function selectedAssetCount(card: SeedanceCard, type: SeedanceSlotType) {
  return slotAssetGroups.value
    .find((group) => group.type === type)
    ?.assets.filter((asset) => card.asset_catalog_file_ids.includes(asset.file.id)).length ?? 0
}

function normalizeAssetLabel(label: string) {
  return label
    .replace(/角色资产图|人物资产图|场景资产图|道具资产图|声音资产|音频资产|角色|人物|场景|道具|声音|参考图|资产图|资产/g, '')
    .replace(/[《》「」“”"'：:，,。.\s]/g, '')
    .trim()
    .toLowerCase()
}

function namesMatch(required: string, actual: string) {
  const left = normalizeAssetLabel(required)
  const right = normalizeAssetLabel(actual)
  if (!left || !right) return false
  return left === right || left.includes(right) || right.includes(left)
}

function promptImageReferenceLabels(prompt: string) {
  return promptImageReferenceEntries(prompt).map(([, label]) => label)
}

function promptImageReferenceEntries(prompt: string) {
  const refs = new Map<number, string>()
  const patterns = [
    /@图片\s*(\d+)\s*[=＝]\s*([^\n。；;]+)/g,
    /@Image\s*(\d+)\s*[=＝]\s*([^\n。；;]+)/gi,
  ]
  for (const pattern of patterns) {
    for (const match of prompt.matchAll(pattern)) {
      const index = Number(match[1])
      const label = match[2]?.trim()
      if (Number.isFinite(index) && index > 0 && label && !refs.has(index)) refs.set(index, label)
    }
  }
  return [...refs.entries()].sort((a, b) => a[0] - b[0])
}

function sortBindingsByPromptReferences(card: SeedanceCard, bindings: SeedanceAssetBinding[]) {
  const labels = promptImageReferenceLabels(card.prompt)
  if (!labels.length || bindings.length < 2) return bindings
  const remaining = [...bindings]
  const ordered: SeedanceAssetBinding[] = []
  for (const label of labels) {
    const index = remaining.findIndex((binding) => namesMatch(label, binding.name))
    if (index < 0) continue
    ordered.push(remaining.splice(index, 1)[0])
  }
  return [...ordered, ...remaining]
}

function imageAliasesByFileId(card: SeedanceCard, bindings: SeedanceAssetBinding[]) {
  const entries = promptImageReferenceEntries(card.prompt)
  const remaining = [...bindings]
  const aliases = new Map<string, string>()
  for (const [declaredIndex, label] of entries) {
    const matchIndex = remaining.findIndex((binding) => namesMatch(label, binding.name))
    if (matchIndex < 0) continue
    const [binding] = remaining.splice(matchIndex, 1)
    aliases.set(binding.file_id, `@图片${declaredIndex}`)
  }
  return aliases
}

function seedanceBindingAlias(card: SeedanceCard, binding: SeedanceAssetBinding, index: number) {
  const aliases = imageAliasesByFileId(card, visualAssetBindings(card))
  return aliases.get(binding.file_id) ?? `@${binding.name || assetNameByFileId(binding.file_id) || `图片${index + 1}`}`
}

function selectedAssetsByType(card: SeedanceCard, type: SeedanceSlotType) {
  return card.asset_catalog_file_ids
    .map((fileId) => seedanceSlotAssets.value.find((asset) => asset.file.id === fileId))
    .filter((asset): asset is SeedanceSlotAsset => Boolean(asset))
    .filter((asset) => (
      type === 'audio'
        ? asset.file.file_type === 'audio' || asset.entity.type === 'audio'
        : type === 'reference'
          ? asset.file.file_type === 'reference' || asset.entity.type === 'reference'
          : asset.entity.type === type
    ))
}

function missingRequiredNames(card: SeedanceCard, type: 'character' | 'scene' | 'prop') {
  const source = type === 'character' ? card.character_names : type === 'scene' ? card.scene_names : card.prop_names
  const required = Array.from(new Set((source ?? []).map((item) => item.trim()).filter(Boolean)))
  if (!required.length) return []
  const selected = selectedAssetsByType(card, type)
  // 中文说明：Skill 会给出本卡需要的人物/场景/道具名，这里只做轻量校验，提醒用户补卡槽，不强行阻断生成。
  return required.filter((name) => !selected.some((asset) => namesMatch(name, asset.entity.display_name)))
}

function assetReviewText(card: SeedanceCard) {
  const parts: string[] = []
  const missingCharacters = missingRequiredNames(card, 'character')
  const missingScenes = missingRequiredNames(card, 'scene')
  const missingProps = missingRequiredNames(card, 'prop')
  if (missingCharacters.length) parts.push(`人物缺：${missingCharacters.join('、')}`)
  if (missingScenes.length) parts.push(`场景缺：${missingScenes.join('、')}`)
  if (missingProps.length) parts.push(`道具缺：${missingProps.join('、')}`)
  return parts.length ? `资产提示：${parts.join('；')}` : ''
}

function setPromptInputRef(cardId: string, el: unknown) {
  if (el instanceof HTMLTextAreaElement) promptInputRefs.set(cardId, el)
  else promptInputRefs.delete(cardId)
}

function setCardVideoRef(cardId: string, el: unknown) {
  if (el instanceof HTMLVideoElement) cardVideoRefs.set(cardId, el)
  else cardVideoRefs.delete(cardId)
}

function getPromptInputElement(cardId: string) {
  if (promptFullscreenCardId.value === cardId && fullscreenPromptRef.value) return fullscreenPromptRef.value
  return promptInputRefs.get(cardId)
}

async function openPromptFullscreen(cardId: string) {
  promptChatCardId.value = cardId
  promptFullscreenCardId.value = cardId
  mentionState.open = false
  await nextTick()
  fullscreenPromptRef.value?.focus()
}

async function closePromptFullscreen() {
  if (promptFullscreenCardId.value) await flushAutoSave(promptFullscreenCardId.value)
  promptFullscreenCardId.value = ''
  mentionState.open = false
}

function assetNameByFileId(fileId: string) {
  const found = seedanceSlotAssets.value.find((asset) => asset.file.id === fileId)
  return found?.entity.display_name ?? '已选资产'
}

function nextImageAlias(card: SeedanceCard, fileId?: string) {
  const imageBindings = visualAssetBindings(card)
  const existingIndex = fileId ? imageBindings.findIndex((binding) => binding.file_id === fileId) : -1
  const index = existingIndex >= 0 ? existingIndex : imageBindings.length
  return `@图片${index + 1}`
}

function continuityAlias(mode: SeedanceContinuityReferenceMode, index: number) {
  return mode === 'first_frame' ? `@首帧参考${index + 1}` : `@参考帧${index + 1}`
}

function continuityReferenceSourceLabel(card: SeedanceCard, referenceId: string) {
  const reference = card.continuity_references.find((item) => item.id === referenceId)
  if (!reference) return '参考帧'
  const source = cards.value.find((item) => item.id === reference.source_card_id)
  const frame = source?.reference_frames.find((item) => item.id === reference.frame_id)
  const timeText = frame?.source_time_seconds === undefined ? '' : ` ${frame.source_time_seconds.toFixed(2)}s`
  return `${source?.title ?? '上一段'}${timeText}`
}

function selectedPreview(card: SeedanceCard) {
  return card.preview_versions.find((version) => version.version === card.selected_preview_version)
    ?? card.preview_versions[card.preview_versions.length - 1]
}

function latestPreview(card: SeedanceCard) {
  return card.preview_versions[card.preview_versions.length - 1]
}

function selectedVideo(card: SeedanceCard) {
  const usableVersions = card.video_versions.filter((version) => !brokenVideoKeys.value.has(videoVersionKey(card.id, version.version)))
  return usableVersions.find((version) => version.version === card.selected_video_version)
    ?? usableVersions[usableVersions.length - 1]
}

function videoCostLabel(version: SeedanceVideoVersion) {
  if (version.estimated_cost_cny === undefined) return ''
  return `¥${Number(version.estimated_cost_cny).toFixed(2)}`
}

function videoCostTitle(version: SeedanceVideoVersion) {
  const parts = [`v${version.version}`]
  if (version.provider_resolution) parts.push(version.provider_resolution)
  if (version.duration_ms) parts.push(`${Math.round(version.duration_ms / 1000)}秒`)
  if (version.usage_tokens !== undefined) parts.push(`${version.usage_tokens.toLocaleString()} tokens`)
  const cost = videoCostLabel(version)
  if (cost) parts.push(`预估 ${cost}`)
  if (version.cost_note) parts.push(version.cost_note)
  return parts.join(' · ')
}

function cardMediaMode(card: SeedanceCard): 'preview' | 'video' {
  const requested = mediaModeByCard[card.id]
  if (requested === 'preview' && selectedPreview(card)?.public_url) return 'preview'
  if (selectedVideo(card)?.public_url) return 'video'
  return 'preview'
}

function setCardMediaMode(cardId: string, mode: 'preview' | 'video') {
  mediaModeByCard[cardId] = mode
  if (mode === 'video') {
    activeInlineVideoIds.value = new Set([...activeInlineVideoIds.value, cardId])
  }
}

function shouldLoadCardVideo(cardId: string) {
  return activeInlineVideoIds.value.has(cardId) || (viewerOpen.value && activeViewerCardId.value === cardId)
}

function visibleVideo(card: SeedanceCard) {
  return cardMediaMode(card) === 'video' && shouldLoadCardVideo(card.id) ? selectedVideo(card) : undefined
}

function visiblePreview(card: SeedanceCard) {
  return cardMediaMode(card) === 'preview' || !selectedVideo(card)?.public_url || !shouldLoadCardVideo(card.id)
    ? selectedPreview(card)
    : undefined
}

function videoVersionKey(cardId: string, version: number) {
  return `${cardId}:${version}`
}

function markVideoBroken(card: SeedanceCard) {
  const video = card.video_versions.find((version) => version.version === card.selected_video_version)
    ?? card.video_versions[card.video_versions.length - 1]
  if (!video) return
  brokenVideoKeys.value = new Set([...brokenVideoKeys.value, videoVersionKey(card.id, video.version)])
}

function previousCard(card: SeedanceCard) {
  const index = cards.value.findIndex((item) => item.id === card.id)
  return index > 0 ? cards.value[index - 1] : undefined
}

function availableContinuityFrames(card: SeedanceCard) {
  return cards.value
    .filter((source) => source.id !== card.id)
    .flatMap((source) => source.reference_frames.map((frame) => ({ source, frame })))
}

function continuityModeForCard(card: SeedanceCard) {
  return continuityModeByCard[card.id] ?? 'lighting'
}

function continuityNoteForCard(card: SeedanceCard) {
  const mode = continuityModeForCard(card)
  if (mode === 'custom') return continuityNoteByCard[card.id]?.trim() || continuityModeOptions.find((item) => item.value === 'custom')!.note
  return continuityModeOptions.find((item) => item.value === mode)?.note ?? continuityModeOptions[0].note
}

function continuityReferenceFrame(card: SeedanceCard, referenceId: string) {
  const reference = card.continuity_references.find((item) => item.id === referenceId)
  if (!reference) return undefined
  return cards.value
    .find((item) => item.id === reference.source_card_id)
    ?.reference_frames.find((frame) => frame.id === reference.frame_id)
}

function openPreviewModal(card: SeedanceCard) {
  const preview = selectedPreview(card)
  if (!preview?.public_url) return
  previewModal.url = preview.public_url
  previewModal.title = `${card.title} · 图片预览 v${preview.version}`
}

function openLatestPreviewModal(card: SeedanceCard) {
  const preview = latestPreview(card)
  if (!preview?.public_url) return
  previewModal.url = preview.public_url
  previewModal.title = `${card.title} · 最新图片预览 v${preview.version}`
}

function openAssetBindingPreview(binding: SeedanceAssetBinding, alias: string) {
  if (!binding.public_url) return
  previewModal.url = binding.public_url
  previewModal.title = `${alias} = ${binding.name}`
}

function openContinuityReferencePreview(card: SeedanceCard, referenceId: string, index: number) {
  const frame = continuityReferenceFrame(card, referenceId)
  if (!frame?.public_url) return
  previewModal.url = frame.public_url
  previewModal.title = `${continuityAlias(card.continuity_references.find((item) => item.id === referenceId)?.mode ?? 'lighting', index)} = ${continuityReferenceSourceLabel(card, referenceId)}`
}

function openLocalReferencePreview(publicUrl: string, name: string) {
  if (!publicUrl) return
  previewModal.url = publicUrl
  previewModal.title = `@${name}`
}

function openViewer(cardId: string) {
  if (!viewableCards.value.some((card) => card.id === cardId)) return
  promptChatCardId.value = cardId
  pauseCardVideo(cardId)
  activeViewerCardId.value = cardId
  viewerVideoPaused.value = false
  viewerOpen.value = true
}

function closeViewer() {
  viewerOpen.value = false
  activeViewerCardId.value = ''
  viewerVideoPaused.value = false
}

function viewerPrev() {
  if (!canViewerPrev.value) return
  activeViewerCardId.value = viewableCards.value[activeViewerIndex.value - 1]?.id ?? ''
  viewerVideoPaused.value = false
}

function viewerNext() {
  if (!canViewerNext.value) return
  activeViewerCardId.value = viewableCards.value[activeViewerIndex.value + 1]?.id ?? ''
  viewerVideoPaused.value = false
}

function syncViewerVideoState() {
  const video = viewerVideoRef.value ?? document.querySelector<HTMLVideoElement>('[data-seedance-viewer-video="true"]')
  viewerVideoPaused.value = Boolean(video && activeViewerIsVideo.value && (video.paused || video.ended) && video.readyState >= 2)
}

function handleViewerKeydown(event: KeyboardEvent) {
  if (!viewerOpen.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeViewer()
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    viewerPrev()
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    viewerNext()
  }
}

async function playCardVideo(cardId: string) {
  activeInlineVideoIds.value = new Set([...activeInlineVideoIds.value, cardId])
  await nextTick()
  const el = cardVideoRefs.get(cardId)
  if (!el) return
  try {
    // 中文说明：卡片区只做静音预览，避免鼠标扫过列表时突然出声。
    el.muted = true
    if (el.paused) el.currentTime = 0
    await el.play()
  } catch {
    // 浏览器可能拦截自动播放，失败时保留封面即可。
  }
}

async function playInlineVideo(event: Event) {
  const el = event.currentTarget
  if (!(el instanceof HTMLVideoElement)) return
  try {
    el.muted = true
    if (el.paused) el.currentTime = 0
    await el.play()
  } catch {
    // 浏览器可能拦截自动播放，保持静帧即可。
  }
}

function pauseInlineVideo(event: Event) {
  const el = event.currentTarget
  if (!(el instanceof HTMLVideoElement)) return
  el.pause()
  el.currentTime = 0
}

function pauseCardVideo(cardId: string) {
  const el = cardVideoRefs.get(cardId)
  if (!el) return
  el.pause()
  el.currentTime = 0
}

function isBusy(card: SeedanceCard) {
  return card.status === 'preview_generating' || card.status === 'video_generating'
}

function canGenerateVideo(card: SeedanceCard) {
  return Boolean(
    visualAssetBindings(card).length
    || card.continuity_references.length
    || card.local_references?.length
  )
}

function statusLabel(card: SeedanceCard) {
  if (card.status === 'preview_generating') return '预览中'
  if (card.status === 'video_generating') return '视频中'
  if (card.status === 'video_ready') return '视频完成'
  if (card.status === 'preview_ready') return '可生成视频'
  if (card.status === 'failed') return '失败'
  return '草稿'
}

function statusClass(card: SeedanceCard) {
  if (card.status === 'failed') return 'border-danger/30 bg-danger-bg text-danger'
  if (card.status === 'video_ready') return 'border-brand-500/30 bg-brand-50 text-brand-400'
  if (card.status === 'preview_ready') return 'border-success/30 bg-success-bg text-success'
  if (isBusy(card)) return 'border-warning/30 bg-warning-bg text-warning'
  return 'border-line bg-bg-elevated text-ink-secondary'
}

function editableCardSnapshot(card: SeedanceCard) {
  return {
    title: card.title,
    description: card.description,
    prompt: card.prompt,
    duration: card.duration,
    resolution: card.resolution,
    aspect_ratio: card.aspect_ratio,
    asset_catalog_file_ids: [...card.asset_catalog_file_ids],
    asset_catalog_excluded_file_ids: [...(card.asset_catalog_excluded_file_ids ?? [])],
    character_names: [...card.character_names],
    scene_names: [...card.scene_names],
    prop_names: [...card.prop_names],
  }
}

function editableSnapshotsMatch(left: ReturnType<typeof editableCardSnapshot>, right: ReturnType<typeof editableCardSnapshot>) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function mergeEditableFields<T extends SeedanceCard>(target: T, source: SeedanceCard): T {
  return {
    ...target,
    title: source.title,
    description: source.description,
    prompt: source.prompt,
    duration: source.duration,
    resolution: source.resolution,
    aspect_ratio: source.aspect_ratio,
    asset_catalog_file_ids: [...source.asset_catalog_file_ids],
    asset_catalog_excluded_file_ids: [...(source.asset_catalog_excluded_file_ids ?? [])],
    character_names: [...source.character_names],
    scene_names: [...source.scene_names],
    prop_names: [...source.prop_names],
  }
}

function setCardDirty(cardId: string, dirty: boolean) {
  const next = new Set(dirtyCardIds.value)
  if (dirty) next.add(cardId)
  else next.delete(cardId)
  dirtyCardIds.value = next
}

function clearAutoSaveTimer(cardId: string) {
  const timer = autoSaveTimers.get(cardId)
  if (timer) window.clearTimeout(timer)
  autoSaveTimers.delete(cardId)
}

function scheduleAutoSave(card: SeedanceCard) {
  setCardDirty(card.id, true)
  autoSaveStatusByCard[card.id] = 'dirty'
  clearAutoSaveTimer(card.id)
  const timer = window.setTimeout(() => {
    autoSaveTimers.delete(card.id)
    void flushAutoSave(card.id)
  }, AUTO_SAVE_DELAY_MS)
  autoSaveTimers.set(card.id, timer)
}

function applyPromptChatSuggestion(prompt: string) {
  const card = promptChatCard.value
  if (!card || !prompt.trim()) return
  card.prompt = prompt.trim()
  if (!editingCardId.value) editingCardId.value = card.id
  scheduleAutoSave(card)
  message.value = '已把 DeepSeek 优化版提示词写入当前卡片，正在自动保存。'
}

async function flushAutoSave(cardId: string) {
  const card = cards.value.find((item) => item.id === cardId)
  if (savingIds.value.has(cardId)) return
  if (!card || !dirtyCardIds.value.has(cardId)) return
  await saveCard(card)
}

function autoSaveStatusText(cardId: string) {
  if (savingIds.value.has(cardId) || autoSaveStatusByCard[cardId] === 'saving') return '自动保存中'
  if (autoSaveStatusByCard[cardId] === 'dirty') return '有未保存修改'
  if (autoSaveStatusByCard[cardId] === 'error') return '自动保存失败，请手动保存'
  if (autoSaveStatusByCard[cardId] === 'saved') return '已自动保存'
  return '修改会自动保存'
}

async function toggleEdit(cardId: string) {
  promptChatCardId.value = cardId
  if (editingCardId.value === cardId) {
    await flushAutoSave(cardId)
    editingCardId.value = ''
    return
  }
  editingCardId.value = cardId
}

function selectPromptChatCard(cardId: string) {
  promptChatCardId.value = cardId
}

function updateMentionState(event: Event | undefined, card: SeedanceCard) {
  const el = getPromptInputElement(card.id)
  if (!el) {
    mentionState.open = false
    return
  }
  const inputEvent = event instanceof InputEvent ? event : undefined
  const cursor = el.selectionStart ?? card.prompt.length
  const beforeCursor = card.prompt.slice(0, cursor)
  const atIndex = beforeCursor.lastIndexOf('@')
  if (atIndex < 0) {
    mentionState.open = false
    return
  }
  const shouldContinueMention = mentionState.open && mentionState.cardId === card.id && mentionState.start === atIndex
  const shouldStartMention = (inputEvent?.data ?? '').includes('@') || beforeCursor.endsWith('@')
  if (!shouldContinueMention && !shouldStartMention) {
    mentionState.open = false
    return
  }
  const query = beforeCursor.slice(atIndex + 1)
  if (query.includes('@')) {
    mentionState.open = false
    return
  }
  if (/[\s，。；;：:、（）()[\]{}"'“”‘’]/.test(query)) {
    mentionState.open = false
    return
  }
  const rect = el.getBoundingClientRect()
  mentionState.cardId = card.id
  mentionState.query = query
  mentionState.start = atIndex
  mentionState.left = Math.max(12, Math.min(rect.left + 12, window.innerWidth - 332))
  mentionState.top = Math.max(12, Math.min(rect.top + 36, window.innerHeight - 340))
  mentionState.open = true
}

function handlePromptInput(event: Event, card: SeedanceCard) {
  updateMentionState(event, card)
  scheduleAutoSave(card)
}

function handlePromptKeydown(event: KeyboardEvent, card: SeedanceCard) {
  if (!mentionState.open || mentionState.cardId !== card.id) return
  if (event.key === 'Escape') {
    mentionState.open = false
    return
  }
  if (event.key === 'Enter' && mentionOptions.value[0]) {
    event.preventDefault()
    insertMention(card, mentionOptions.value[0])
  }
}

function handlePromptBlur() {
  window.setTimeout(() => {
    mentionState.open = false
  }, 120)
}

function insertMention(card: SeedanceCard, option: MentionOption) {
  const el = getPromptInputElement(card.id)
  const cursor = el?.selectionStart ?? card.prompt.length
  const start = mentionState.start >= 0 && card.prompt[mentionState.start] === '@' ? mentionState.start : cursor
  if (option.kind === 'asset' && (!option.file || !visualAssetBindings(card).some((binding) => binding.file_id === option.file?.id))) return
  const alias = option.alias
  const before = card.prompt.slice(0, start)
  const after = card.prompt.slice(cursor)
  const separator = after.startsWith(' ') || after.startsWith('\n') ? '' : ' '
  card.prompt = `${before}${alias}${separator}${after}`
  scheduleAutoSave(card)
  mentionState.open = false
  window.setTimeout(() => {
    const nextCursor = before.length + alias.length + separator.length
    const nextEl = getPromptInputElement(card.id)
    nextEl?.focus()
    nextEl?.setSelectionRange(nextCursor, nextCursor)
  })
}

function latestVideoVersion(card: SeedanceCard) {
  return card.video_versions[card.video_versions.length - 1]
}

function shouldShowFreshVideo(previous: SeedanceCard | undefined, next: SeedanceCard) {
  if (!previous) return false
  const latest = latestVideoVersion(next)
  if (!latest) return false
  const previousLatestVersion = latestVideoVersion(previous)?.version ?? 0
  return latest.version > previousLatestVersion
}

function applyFreshBoard(nextBoard: SeedanceBoard) {
  const previousCards = new Map(cards.value.map((card) => [card.id, card]))
  const nextCards = nextBoard.cards.map((card) => {
    const previous = previousCards.get(card.id)
    let nextCard = previous && (dirtyCardIds.value.has(card.id) || savingIds.value.has(card.id))
      ? mergeEditableFields(card, previous)
      : card
    if (!shouldShowFreshVideo(previous, card)) return nextCard
    const latest = latestVideoVersion(card)
    if (!latest) return nextCard
    mediaModeByCard[card.id] = 'video'
    nextCard = { ...nextCard, selected_video_version: latest.version }
    return nextCard
  })
  board.value = { ...nextBoard, cards: nextCards }
}

async function loadData(options: { silent?: boolean } = {}) {
  if (!options.silent) {
    loading.value = true
    error.value = ''
  }
  try {
    const [project, nextBoard, assets] = await Promise.all([
      projectsApi.get(projectId.value),
      seedanceApi.getBoard(projectId.value),
      assetCatalogApi.listEntities(),
    ])
    currentProject.value = project
    applyFreshBoard(nextBoard)
    catalog.value = assets
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '读取 Seedance 工作台失败'
  } finally {
    if (!options.silent) loading.value = false
  }
}

function scheduleSilentBoardRefresh() {
  if (silentRefreshTimer) window.clearTimeout(silentRefreshTimer)
  silentRefreshTimer = window.setTimeout(() => {
    silentRefreshTimer = null
    void loadData({ silent: true })
  }, 500)
}

async function recoverRunningTasks() {
  try {
    const tasks = await tasksApi.list({ projectId: projectId.value })
    const running = tasks.filter((task) => (
      (task.status === 'pending' || task.status === 'running')
      && task.type.startsWith('seedance.')
    ))
    for (const task of running) {
      if (task.type === 'seedance.extract') {
        extracting.value = true
        trackedTasks.value.set(task.id, 'extract')
        extractProgress.value = Math.max(extractProgress.value, Math.round(task.progress || 3))
        const stage = (task.result as any)?.stage
        extractStage.value = stage || '正在继续处理剧本'
      } else {
        const payload = task.payload as { cardId?: string }
        if (payload.cardId) {
          trackedTasks.value.set(task.id, payload.cardId)
          const card = cards.value.find((item) => item.id === payload.cardId)
          if (card) {
            const status = task.type === 'seedance.preview.generate' ? 'preview_generating' : 'video_generating'
            replaceCard({ ...card, status, task_id: task.id, error: undefined })
          }
        }
      }
    }
  } catch {
    // 只影响任务状态恢复，不阻断页面读取。
  }
}

function buildEventsUrl() {
  const url = new URL('/api/events', window.location.origin)
  url.searchParams.set('project', projectId.value)
  return url.toString()
}

function applyTrackedTaskUpdate(taskId: string, target: string, task: {
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  progress?: number
  error?: string
  result?: unknown
}) {
  if (target === 'extract') {
    extractProgress.value = Math.max(extractProgress.value, Math.round(task.progress || 0))
    const stage = (task.result as any)?.stage
    if (stage) extractStage.value = stage
  }

  if (task.status === 'done') {
    trackedTasks.value.delete(taskId)
    if (target === 'extract') {
      extracting.value = false
      message.value = 'Seedance 视频卡片已生成，可以先批量生成图片预览。'
    }
    scheduleSilentBoardRefresh()
  } else if (task.status === 'failed' || task.status === 'cancelled') {
    trackedTasks.value.delete(taskId)
    if (target === 'extract') {
      extracting.value = false
      extractError.value = true
    }
    error.value = task.error || '任务失败'
    scheduleSilentBoardRefresh()
  }
}

function handleTaskEvent(event: MessageEvent) {
  const payload = JSON.parse(event.data) as TaskEventPayload
  if (payload.project_id !== projectId.value || !payload.type.startsWith('seedance.')) return
  const target = trackedTasks.value.get(payload.task_id)
  if (!target && payload.type !== 'seedance.extract') return
  applyTrackedTaskUpdate(payload.task_id, target ?? 'extract', {
    status: payload.status,
    progress: payload.progress,
    error: payload.error,
    result: payload.result,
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
    for (const [taskId, target] of [...trackedTasks.value.entries()]) {
      const task = byId.get(taskId)
      if (!task) {
        trackedTasks.value.delete(taskId)
        continue
      }
      applyTrackedTaskUpdate(taskId, target, task)
    }
  } catch {
    // 兜底同步失败时保留 SSE 结果，下一轮再试，避免影响用户操作。
  }
}

async function extractCards() {
  if (!currentProject.value?.script?.trim()) return
  extracting.value = true
  extractProgress.value = 3
  extractStage.value = '正在提交剧本处理任务'
  error.value = ''
  extractError.value = false
  viewingReport.value = false
  failedReportText.value = ''
  try {
    const task = await seedanceApi.extract(projectId.value)
    trackedTasks.value.set(task.taskId, 'extract')
  } catch (reason) {
    extracting.value = false
    error.value = reason instanceof Error ? reason.message : '提交 Seedance 拆分失败'
  }
}

async function addCard(afterCardId?: string) {
  creatingCard.value = true
  error.value = ''
  try {
    const card = await seedanceApi.createCard(projectId.value, afterCardId ? { insert_after_card_id: afterCardId } : undefined)
    if (board.value) {
      const index = afterCardId ? board.value.cards.findIndex((item) => item.id === afterCardId) : -1
      if (index >= 0) board.value.cards.splice(index + 1, 0, card)
      else board.value.cards.push(card)
      board.value.cards = board.value.cards.map((item, itemIndex) => ({ ...item, index: itemIndex + 1 }))
    }
    editingCardId.value = card.id
    message.value = afterCardId
      ? '已复制当前 Seedance 视频卡片，可以直接微调新卡片。'
      : '已复制最后一张 Seedance 视频卡片，可以直接微调新卡片。'
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '新增视频卡片失败'
  } finally {
    creatingCard.value = false
  }
}

async function saveCard(card: SeedanceCard) {
  clearAutoSaveTimer(card.id)
  const snapshot = editableCardSnapshot(card)
  savingIds.value.add(card.id)
  autoSaveStatusByCard[card.id] = 'saving'
  error.value = ''
  try {
    const updated = await seedanceApi.updateCard(projectId.value, card.id, {
      title: snapshot.title,
      description: snapshot.description,
      prompt: snapshot.prompt,
      duration: snapshot.duration,
      resolution: snapshot.resolution,
      aspect_ratio: snapshot.aspect_ratio,
      asset_catalog_file_ids: snapshot.asset_catalog_file_ids,
      asset_catalog_excluded_file_ids: snapshot.asset_catalog_excluded_file_ids,
      character_names: snapshot.character_names,
      scene_names: snapshot.scene_names,
      prop_names: snapshot.prop_names,
      selected_preview_version: card.selected_preview_version,
      selected_video_version: card.selected_video_version,
    })
    const current = cards.value.find((item) => item.id === card.id)
    const changedDuringSave = Boolean(current && !editableSnapshotsMatch(editableCardSnapshot(current), snapshot))
    replaceCard(changedDuringSave && current ? mergeEditableFields(updated, current) : updated)
    if (changedDuringSave && current) {
      setCardDirty(card.id, true)
      autoSaveStatusByCard[card.id] = 'dirty'
      scheduleAutoSave(current)
    } else {
      setCardDirty(card.id, false)
      autoSaveStatusByCard[card.id] = 'saved'
    }
  } catch (reason) {
    autoSaveStatusByCard[card.id] = 'error'
    error.value = reason instanceof Error ? reason.message : '保存视频卡片失败'
  } finally {
    savingIds.value.delete(card.id)
  }
}

async function captureViewerFrame() {
  const card = activeViewerCard.value
  const currentVideo = activeViewerVideo.value
  if (!card || !currentVideo) {
    error.value = '当前打开的不是可截取的视频，请先放大查看已生成的视频。'
    return
  }
  capturingFrameCardId.value = card.id
  error.value = ''
  message.value = ''
  await nextTick()
  const video = viewerVideoRef.value ?? document.querySelector<HTMLVideoElement>('[data-seedance-viewer-video="true"]')
  if (!video) {
    error.value = '没有找到正在预览的视频，请关闭放大预览后重新打开视频再截取。'
    capturingFrameCardId.value = ''
    return
  }
  if (!video.videoWidth || !video.videoHeight) {
    error.value = '当前视频还没有可截取的画面，请播放或等待视频加载后再试。'
    capturingFrameCardId.value = ''
    return
  }
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1280 / video.videoWidth)
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前浏览器无法创建截图画布')
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const imageDataUrl = canvas.toDataURL('image/jpeg', 0.9)
    const result = await seedanceApi.captureReferenceFrame(projectId.value, card.id, {
      image_data_url: imageDataUrl,
      source_video_version: currentVideo.version,
      source_time_seconds: Number(video.currentTime.toFixed(3)),
      width: canvas.width,
      height: canvas.height,
    })
    replaceCard(result.card)
    await loadData({ silent: true })
    message.value = `已从「${card.title}」截取当前帧，可在当前项目的其他 Seedance 卡片里引用。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '截取当前帧失败，请确认视频已加载完成'
  } finally {
    capturingFrameCardId.value = ''
  }
}

async function addContinuityReference(card: SeedanceCard, sourceCardId: string, frameId: string) {
  const source = cards.value.find((item) => item.id === sourceCardId)
  if (!source || source.id === card.id) return
  const mode = continuityModeForCard(card)
  const note = continuityNoteForCard(card)
  addingContinuityCardId.value = card.id
  error.value = ''
  try {
    const updated = await seedanceApi.addContinuityReference(projectId.value, card.id, {
      source_card_id: source.id,
      frame_id: frameId,
      mode,
      note,
    })
    replaceCard(updated)
    message.value = `已把「${source.title}」的选定帧加入「${card.title}」引用池；需要生效时请在提示词里 @ 对应参考帧。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '引用参考帧失败'
  } finally {
    addingContinuityCardId.value = ''
  }
}

async function removeContinuityReference(card: SeedanceCard, referenceId: string) {
  error.value = ''
  try {
    const updated = await seedanceApi.removeContinuityReference(projectId.value, card.id, referenceId)
    replaceCard(updated)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '取消引用参考帧失败'
  }
}

async function cancelCardTask(card: SeedanceCard) {
  if (!card.task_id) return
  const taskId = card.task_id
  cancellingTaskIds.value.add(taskId)
  error.value = ''
  try {
    const task = await tasksApi.cancel(taskId)
    trackedTasks.value.delete(taskId)
    replaceCard({
      ...card,
      status: 'failed',
      task_id: task.id,
      error: task.error || '生成任务已取消，可重新生成。',
    })
    message.value = `已取消「${card.title}」的生成任务。`
    scheduleSilentBoardRefresh()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '取消生成任务失败'
  } finally {
    cancellingTaskIds.value.delete(taskId)
  }
}

async function deleteCard(card: SeedanceCard) {
  const confirmed = window.confirm(`确认删除「${card.title}」吗？\n\n会同时删除这张卡片本地文件夹里的预览图和视频文件，此操作不可恢复。`)
  if (!confirmed) return
  deletingCardId.value = card.id
  error.value = ''
  try {
    const result = await seedanceApi.deleteCard(projectId.value, card.id)
    if (board.value) board.value = result.board
    if (editingCardId.value === card.id) editingCardId.value = ''
    message.value = '视频卡片已删除，本地预览图和视频文件也已清理。'
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '删除视频卡片失败'
  } finally {
    deletingCardId.value = ''
  }
}

async function selectVideoVersion(card: SeedanceCard, version: number) {
  card.selected_video_version = version
  setCardMediaMode(card.id, 'video')
  await saveCard(card)
}

function replaceCard(updated: SeedanceCard) {
  if (!board.value) return
  const index = board.value.cards.findIndex((card) => card.id === updated.id)
  if (index >= 0) {
    const previous = board.value.cards[index]
    const latest = latestVideoVersion(updated)
    if (latest && shouldShowFreshVideo(previous, updated)) {
      mediaModeByCard[updated.id] = 'video'
      board.value.cards[index] = { ...updated, selected_video_version: latest.version }
      return
    }
    board.value.cards[index] = updated
  }
}

async function generatePreview(card: SeedanceCard) {
  await saveCard(card)
  const task = await seedanceApi.generatePreview(projectId.value, card.id, SEEDANCE_PREVIEW_OPTIONS)
  trackedTasks.value.set(task.taskId, card.id)
  replaceCard({ ...card, status: 'preview_generating', task_id: task.taskId })
}

async function generatePreviewBatch() {
  if (!cards.value.length) return
  batchPreviewing.value = true
  error.value = ''
  try {
    for (const card of cards.value) await saveCard(card)
    const result = await seedanceApi.generatePreviewBatch(projectId.value, cards.value.map((card) => card.id), SEEDANCE_PREVIEW_OPTIONS)
    result.tasks.forEach((task, index) => {
      trackedTasks.value.set(task.taskId, cards.value[index]?.id ?? '')
    })
    message.value = `已提交 ${result.tasks.length} 张图片预览任务。`
    scheduleSilentBoardRefresh()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '批量生成图片预览失败'
  } finally {
    batchPreviewing.value = false
  }
}

async function generateVideo(card: SeedanceCard) {
  error.value = ''
  message.value = ''
  try {
    await saveCard(card)
    if (autoSaveStatusByCard[card.id] === 'error') return
    const task = await seedanceApi.generateVideo(projectId.value, card.id)
    trackedTasks.value.set(task.taskId, card.id)
    replaceCard({ ...card, status: 'video_generating', task_id: task.taskId })
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '提交视频生成任务失败'
  }
}

async function downloadEditingPackage() {
  exportingPackage.value = true
  error.value = ''
  try {
    const fileName = await seedanceApi.downloadEditingPackage(projectId.value)
    message.value = `已导出 Seedance 达芬奇剪辑包：${fileName}`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '导出 Seedance 剪辑包失败'
  } finally {
    exportingPackage.value = false
  }
}

function toggleAsset(card: SeedanceCard, fileId: string) {
  const ids = new Set(card.asset_catalog_file_ids)
  const excludedIds = new Set(card.asset_catalog_excluded_file_ids ?? [])
  if (ids.has(fileId)) {
    ids.delete(fileId)
    excludedIds.add(fileId)
  } else {
    ids.add(fileId)
    excludedIds.delete(fileId)
  }
  card.asset_catalog_file_ids = Array.from(ids)
  card.asset_catalog_excluded_file_ids = Array.from(excludedIds)
  scheduleAutoSave(card)
}

function pickLocalReferenceFile(card: SeedanceCard) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = () => {
    const file = input.files?.[0]
    if (file) uploadLocalReference(card, file)
  }
  input.click()
}

function handleLocalReferenceDrop(card: SeedanceCard, event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith('image/'))
  if (!files.length) {
    error.value = '请拖入图片文件'
    return
  }
  uploadLocalReference(card, files[0])
}

async function uploadLocalReference(card: SeedanceCard, file: File) {
  if (!file.type.startsWith('image/')) {
    error.value = '只支持上传图片文件'
    return
  }
  localReferenceUploadingByCard[card.id] = true
  error.value = ''
  message.value = ''
  try {
    const updated = await seedanceApi.uploadLocalReference(projectId.value, card.id, file)
    replaceCard(updated)
    message.value = `已上传本卡图片，提示词里输入 @ 可以选择 @${updated.local_references.at(-1)?.name ?? file.name}。`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '上传本卡图片失败'
  } finally {
    localReferenceUploadingByCard[card.id] = false
  }
}

async function saveAssetCrop() {
  if (!cropModal.cardId || !cropModal.fileId || !canSaveCrop.value) return
  cropModal.saving = true
  error.value = ''
  message.value = ''
  try {
    const updated = await seedanceApi.cropAssetReference(projectId.value, cropModal.cardId, {
      file_id: cropModal.fileId,
      name: cropModal.name,
      crop: { ...cropModal.crop },
    })
    replaceCard(updated)
    const latest = updated.local_references.at(-1)
    message.value = `已保存裁切图${latest?.name ? ` @${latest.name}` : ''}，提示词里输入 @ 可以选择它。`
    closeAssetCropper()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '保存裁切图失败'
  } finally {
    cropModal.saving = false
  }
}

async function removeLocalReference(card: SeedanceCard, referenceId: string) {
  const reference = card.local_references.find((item) => item.id === referenceId)
  const referenceName = reference?.name ? `@${reference.name}` : '这张本卡图片'
  const confirmed = window.confirm(`确认删除 ${referenceName} 吗？\n\n如果提示词里还写着 ${referenceName}，删除后需要手动替换，否则生成时不会再引用这张图。`)
  if (!confirmed) return
  error.value = ''
  try {
    const updated = await seedanceApi.removeLocalReference(projectId.value, card.id, referenceId)
    replaceCard(updated)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '删除本卡图片失败'
  }
}

async function viewFailedReport() {
  if (viewingReport.value) {
    viewingReport.value = false
    return
  }
  viewingReport.value = true
  failedReportText.value = ''
  try {
    failedReportText.value = await seedanceApi.getFailedReport(projectId.value)
  } catch {
    failedReportText.value = '无法加载失败报告，可能已被清除。'
  }
}

async function pollTasks() {
  if (!trackedTasks.value.size) return
  if (pollingTasks) return
  pollingTasks = true
  for (const [taskId, target] of [...trackedTasks.value.entries()]) {
    try {
      const task = await tasksApi.get(taskId)
      if (target === 'extract') {
        extractProgress.value = Math.max(extractProgress.value, Math.round(task.progress || 0))
        const stage = (task.result as any)?.stage
        if (stage) extractStage.value = stage
      }
      if (task.status === 'done') {
        trackedTasks.value.delete(taskId)
        if (target === 'extract') {
          extracting.value = false
          message.value = 'Seedance 视频卡片已生成，可以先批量生成图片预览。'
        }
        scheduleSilentBoardRefresh()
      } else if (task.status === 'failed' || task.status === 'cancelled') {
        trackedTasks.value.delete(taskId)
        if (target === 'extract') {
          extracting.value = false
          extractError.value = true
        }
        error.value = task.error || '任务失败'
        scheduleSilentBoardRefresh()
      }
    } catch {
      trackedTasks.value.delete(taskId)
    }
  }
  pollingTasks = false
}

watch(viewerOpen, (open) => {
  // 中文说明：只在全屏查看时接管方向键，避免影响编辑提示词里的光标移动。
  if (open) window.addEventListener('keydown', handleViewerKeydown)
  else window.removeEventListener('keydown', handleViewerKeydown)
})

watch(viewableCards, (nextCards) => {
  if (!viewerOpen.value) return
  if (!nextCards.length) {
    closeViewer()
    return
  }
  if (!nextCards.some((card) => card.id === activeViewerCardId.value)) {
    activeViewerCardId.value = nextCards[0]?.id ?? ''
  }
})

onMounted(async () => {
  await loadData()
  await recoverRunningTasks()
  connectTaskEvents()
  fallbackSyncTimer = setInterval(syncTrackedTasks, FALLBACK_TASK_SYNC_MS)
})

onBeforeUnmount(() => {
  if (fallbackSyncTimer) clearInterval(fallbackSyncTimer)
  if (reconnectTimer) clearTimeout(reconnectTimer)
  events?.close()
  if (silentRefreshTimer) window.clearTimeout(silentRefreshTimer)
  autoSaveTimers.forEach((timer) => window.clearTimeout(timer))
  autoSaveTimers.clear()
  window.removeEventListener('keydown', handleViewerKeydown)
  stopCropDrag()
})
</script>

<style scoped>
.seedance-processing-bg {
  @apply absolute inset-0 bg-brand-50/40;
  animation: seedance-sweep 2.4s ease-in-out infinite;
}

.seedance-glass-generating {
  overflow: hidden;
  border: 1px solid rgba(143, 115, 255, 0.22);
  background: rgba(10, 12, 18, 0.44);
  backdrop-filter: blur(14px) saturate(130%);
  -webkit-backdrop-filter: blur(14px) saturate(130%);
}

.seedance-glass-generating::before {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(115deg, transparent 14%, rgba(255, 255, 255, 0.18) 38%, transparent 62%),
    radial-gradient(circle at 30% 20%, rgba(167, 139, 250, 0.18), transparent 36%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.08), transparent);
  transform: translateX(-120%);
  animation: seedance-glass-sweep 1.8s ease-in-out infinite;
}

.seedance-glass-generating > * {
  position: relative;
  z-index: 1;
}

.seedance-spinner {
  @apply flex h-14 w-14 items-center justify-center gap-1 rounded-xl border border-brand-500/20 bg-bg-panel;
}

.seedance-spinner span {
  @apply block h-7 w-1.5 rounded-full bg-brand-400;
  animation: seedance-bars 0.9s ease-in-out infinite;
}

.seedance-spinner span:nth-child(2) {
  animation-delay: 0.12s;
}

.seedance-spinner span:nth-child(3) {
  animation-delay: 0.24s;
}

@keyframes seedance-bars {
  0%, 100% {
    transform: scaleY(0.45);
    opacity: 0.45;
  }
  50% {
    transform: scaleY(1);
    opacity: 1;
  }
}

@keyframes seedance-sweep {
  0%, 100% {
    opacity: 0.35;
  }
  50% {
    opacity: 0.7;
  }
}

@keyframes seedance-glass-sweep {
  0% {
    transform: translateX(-120%);
  }
  62%, 100% {
    transform: translateX(120%);
  }
}
</style>
