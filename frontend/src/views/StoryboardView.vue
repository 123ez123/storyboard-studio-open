<template>
  <div class="min-h-screen pt-11 dot-grid flex ml-12">
    <!-- 左侧可折叠资产抽屉 -->
    <div
      class="shrink-0 border-r border-line bg-bg-panel/50 backdrop-blur transition-all duration-300 overflow-hidden"
      :class="showAssets ? 'w-72' : 'w-0'"
    >
      <div v-show="showAssets" class="sticky top-14 p-2 w-72 space-y-3">
        <AssetLibrary
          :catalog-assets="catalogAssets"
          :can-manage-assets="auth.canManageAssets"
          @refresh="loadCatalogAssets"
        />
        <TaskTray />
        <LogPanel />
      </div>
    </div>

    <!-- 右侧主内容 -->
    <div class="flex-1 min-w-0">
      <AppHeader :title="store.currentProject?.title">
      <template #actions>
        <TogglePromptBar />
        <button
          v-if="store.orderedShots.length > 0"
          class="btn-secondary flex items-center gap-1.5 text-xs px-3 py-1.5"
          @click="openTaskOverview"
        >
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 5h16M4 12h10M4 19h7"/>
          </svg>
          任务概览
        </button>
        <button
          v-if="canManageShots"
          class="btn-secondary flex items-center gap-1.5 text-xs px-3 py-1.5"
          @click="openAssignmentDialog"
        >
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 7h8M8 12h8m-8 5h5M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z"/>
          </svg>
          任务分配
        </button>
        <button
          v-if="canReviewShots && store.orderedShots.length > 0"
          class="btn-secondary flex items-center gap-1.5 text-xs px-3 py-1.5"
          @click="openEditingExportDialog"
        >
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 6h16M4 12h10M4 18h7"/>
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M17 13l3 3m0 0l-3 3m3-3h-8"/>
          </svg>
          导出剪辑包
        </button>
        <button
          v-if="canManageShots"
          class="btn-secondary flex items-center gap-1.5 text-xs px-3 py-1.5"
          :disabled="syncingAssets || store.parsingScript"
          @click="handleSyncAssets"
        >
          <svg v-if="syncingAssets" class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          <svg v-else class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
          </svg>
          <span>{{ syncingAssets ? '同步中...' : '同步资产' }}</span>
        </button>
        <button
          v-if="canManageShots && store.orderedShots.length > 0"
          class="btn-primary flex items-center gap-1.5 text-xs px-3 py-1.5"
          :disabled="store.batchGenerating || store.parsingScript"
          @click="handleBatchGenerate"
        >
          <span v-if="store.batchGenerating" class="glass-busy-dot" aria-hidden="true">
            <span />
          </span>
          <svg v-else class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>
          </svg>
          <span v-if="store.batchGenerating">提交中...</span>
          <span v-else-if="store.batchTotal > 0">{{ store.batchProgress }}/{{ store.batchTotal }}</span>
          <span v-else>批量生成黑白故事版</span>
        </button>
        <button
          v-if="canManageShots"
          class="btn-secondary text-xs px-3 py-1.5"
          @click="handleAddShot(null)"
          :disabled="!!addingAfter"
        >
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 4v16m-8-8h16"/>
          </svg>
          新建镜头
        </button>
      </template>
    </AppHeader>

    <main class="max-w-[1800px] mx-auto px-6 py-5 space-y-5">
      <!-- 加载 -->
      <div v-if="store.loadingProject" class="flex justify-center py-20">
        <div class="w-6 h-6 rounded-full border-2 border-brand-500 border-t-transparent animate-spin"/>
      </div>

      <template v-else-if="store.currentProject">
        <!-- 已经生成故事版后，剧本拆分入口就不是高频操作，避免继续占用审核第一屏。 -->
        <ScriptInput v-if="canManageShots && store.orderedShots.length === 0" />

        <!-- 解析中 -->
        <div v-if="store.parsingScript"
             class="flex items-center gap-2.5 px-4 py-2.5 bg-brand-50 border border-brand-500/30 rounded-lg text-sm text-brand-400">
          <div class="w-4 h-4 rounded-full border-2 border-brand-400 border-t-transparent animate-spin flex-shrink-0"/>
          正在解析剧本并生成分镜，请稍候...
        </div>

        <!-- 提交分镜表中 -->
        <div v-if="store.committingShotTable"
             class="flex items-center gap-2.5 px-4 py-2.5 bg-brand-50 border border-brand-500/30 rounded-lg text-sm text-brand-400">
          <div class="w-4 h-4 rounded-full border-2 border-brand-400 border-t-transparent animate-spin flex-shrink-0"/>
          正在生成分镜卡片，请稍候...
        </div>

        <div v-if="error"
             class="px-4 py-2.5 bg-danger-bg border border-danger/30 rounded-lg text-sm text-danger whitespace-pre-line">
          {{ error }}
          <button class="ml-2 underline opacity-70 hover:opacity-100" @click="error=''">关闭</button>
        </div>

        <div
          v-if="assetBindingTotal > 0 && (store.tableCommitted || !store.hasShotTableDraft)"
          class="rounded-xl border border-line bg-bg-panel/70 px-3 py-2 space-y-2"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <div class="text-sm font-semibold text-ink-primary">资产绑定检查</div>
              <button
                v-for="item in assetBindingSummaryCards"
                :key="`mini-${item.value}`"
                class="rounded-full border px-2.5 py-1 text-[11px] transition-colors"
                :class="assetBindingFilter === item.value
                  ? 'border-brand-500/50 bg-brand-50 text-brand-300'
                  : 'border-line bg-bg-elevated/70 text-ink-secondary hover:border-line-hover hover:text-ink-primary'"
                :title="item.hint"
                @click="applyAssetBindingFilter(item.value)"
              >
                {{ item.label }} {{ item.count }}
              </button>
            </div>
            <div class="flex items-center gap-2">
              <button
                v-if="assetBindingFilter !== 'all'"
                class="text-xs text-brand-400 hover:text-brand-300"
                @click="applyAssetBindingFilter('all')"
              >
                查看全部
              </button>
              <button
                class="btn-secondary text-xs px-2.5 py-1"
                @click="assetBindingExpanded = !assetBindingExpanded"
              >
                {{ assetBindingExpanded ? '收起' : '展开' }}
              </button>
            </div>
          </div>

          <div v-if="assetBindingExpanded" class="grid grid-cols-2 md:grid-cols-5 gap-2">
            <button
              v-for="item in assetBindingSummaryCards"
              :key="item.value"
              class="rounded-lg border px-3 py-2 text-left transition-colors"
              :class="assetBindingFilter === item.value
                ? 'border-brand-500/50 bg-brand-50 text-brand-300'
                : 'border-line bg-bg-elevated/70 text-ink-secondary hover:border-line-hover hover:text-ink-primary'"
              @click="applyAssetBindingFilter(item.value)"
            >
              <div class="text-[11px]">{{ item.label }}</div>
              <div class="mt-1 text-lg font-semibold">{{ item.count }}</div>
              <div class="mt-0.5 text-[10px] text-ink-muted">{{ item.hint }}</div>
            </button>
          </div>
        </div>

        <!-- 分镜表格（草稿模式 - 强制显示，不可切换） -->
        <div v-if="store.hasShotTableDraft && !store.tableCommitted" class="mb-6 min-w-0">
          <ShotTableEditor
            :rows="store.shotTableDraft ?? []"
            :characters="store.effectiveCharacters"
            :scenes="store.effectiveScenes"
            :props="store.effectiveProps"
            compact
            @commit="handleCommitTable"
            @discard="store.setShotTableDraft(null)"
          />
        </div>

        <!-- 分镜表格视图（已提交，侧边栏切换） -->
        <div v-else-if="store.storyboardViewMode === 'table' && store.hasShotTableDraft" class="space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-base font-semibold text-ink-primary">分镜表格</h2>
              <p class="text-xs text-ink-muted mt-0.5">已提交确认，只读查阅</p>
            </div>
          </div>
          <ShotTableEditor
            :rows="visibleShotTableRows"
            :characters="store.effectiveCharacters"
            :scenes="store.effectiveScenes"
            :props="store.effectiveProps"
            readonly
          />
        </div>

        <!-- 分镜表格视图（已提交但无表格数据） -->
        <div v-else-if="store.storyboardViewMode === 'table'"
             class="flex flex-col items-center justify-center py-24 text-center">
          <div class="w-16 h-16 rounded-2xl bg-bg-card border border-line flex items-center justify-center mb-4">
            <svg class="w-7 h-7 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"
                d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/>
            </svg>
          </div>
          <p class="text-ink-secondary font-medium mb-1">暂无分镜表格</p>
          <p class="text-sm text-ink-muted">展开上方剧本面板解析生成分镜表格</p>
        </div>

        <!-- 故事板视图 -->
        <template v-else>
          <div
            v-if="store.orderedShots.length > 0"
            class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-bg-panel/70 px-4 py-3"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs text-ink-muted">筛选</span>
              <button
                v-for="option in filterOptions"
                :key="option.value"
                class="px-3 py-1.5 rounded-full text-xs border transition-colors"
                :class="!focusedAssigneeId && shotFilter === option.value
                  ? 'bg-brand-50 text-brand-400 border-brand-500/30'
                  : 'bg-bg-elevated text-ink-secondary border-line hover:text-ink-primary hover:border-line-hover'"
                @click="applyShotFilter(option.value)"
              >
                {{ option.label }}
              </button>
              <button
                v-if="focusedAssigneeName"
                class="px-3 py-1.5 rounded-full text-xs border border-warning/30 bg-warning-bg text-warning hover:border-warning/60 transition-colors"
                title="清除负责人筛选"
                @click="clearAssigneeFocus"
              >
                负责人：{{ focusedAssigneeName }} ×
              </button>
            </div>
            <div class="text-xs text-ink-muted">
              {{ visibleShots.length }} / {{ store.orderedShots.length }} 个镜头
            </div>
          </div>

          <div v-if="store.orderedShots.length === 0"
               class="flex flex-col items-center justify-center py-24 text-center">
            <div class="w-16 h-16 rounded-2xl bg-bg-card border border-line flex items-center justify-center mb-4">
              <svg class="w-7 h-7 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="1.5"/>
                <path stroke-linecap="round" stroke-width="1.5" d="M3 9h18M9 21V9"/>
              </svg>
            </div>
            <p class="text-ink-secondary font-medium mb-1">还没有分镜</p>
            <p class="text-sm text-ink-muted mb-4">展开上方剧本面板解析，或手动添加</p>
            <button v-if="canManageShots" class="btn-primary" @click="handleAddShot(null)">添加第一个镜头</button>
          </div>

          <div v-else
               class="grid gap-5"
               style="grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));">
            <div
              v-for="shot in visibleShots"
              :key="shot.id"
              class="relative group/wrap"
            >
              <ShotCard
                :shot="shot"
                :index="shotDisplayIndex(shot.id)"
                :can-review="canReviewShots"
                :can-delete="canManageShots"
                :can-edit="canEditShot(shot)"
                :can-reassign="canReassignShot(shot)"
                :can-force-release="canManageShots"
                :edit-lock="editLockMap.get(shot.id)"
                @delete="deletingShot = shot.id"
                @preview="openPreview(shot.id)"
                @approve="handleDirectorApprove(shot)"
                @requestChanges="handleRequestChanges(shot)"
                @reassign="openReassignDialog(shot)"
                @forceRelease="handleForceReleaseLock(shot)"
              />
              <!-- "+" 按钮在卡片外层，不受 overflow-hidden 裁剪 -->
              <button
                v-if="canManageShots"
                class="absolute -right-3 top-1/4 z-20
                       w-6 h-6 rounded-full bg-bg-panel border border-brand-500 text-brand-400
                       flex items-center justify-center
                       opacity-0 group-hover/wrap:opacity-100
                       hover:bg-brand-500 hover:text-white hover:shadow-glow-sm
                       transition-all duration-150"
                @click="handleAddShot(shot.id)"
                title="在此之后插入镜头"
              >
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 4v16m-8-8h16"/>
                </svg>
              </button>
            </div>
          </div>

          <div
            v-if="store.orderedShots.length > 0 && visibleShots.length === 0"
            class="flex flex-col items-center justify-center py-16 text-center"
          >
            <p class="text-ink-secondary font-medium mb-1">当前筛选没有镜头</p>
            <p class="text-sm text-ink-muted">可以切回“全部”查看完整故事板。</p>
          </div>
        </template>
      </template>

      <div v-else class="flex flex-col items-center justify-center py-24">
        <p class="text-ink-secondary mb-4">项目不存在</p>
        <router-link to="/" class="btn-primary">返回列表</router-link>
      </div>
    </main>

    </div>

    <Transition name="fade">
      <div
        v-if="viewerOpen && activePreviewShot && activePreviewUrl"
        class="fixed inset-0 z-[120] bg-black/90 backdrop-blur-sm"
        @click.self="closePreview"
      >
        <button
          class="absolute top-5 right-5 z-10 w-10 h-10 rounded-full bg-white/10 text-white/80 flex items-center justify-center hover:bg-white/20 hover:text-white transition-colors"
          @click="closePreview"
          title="关闭"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>

        <button
          class="absolute left-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center transition-colors"
          :class="canPreviewPrev ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canPreviewPrev"
          @click="previewPrev"
          title="上一张"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>

        <button
          class="absolute right-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center transition-colors"
          :class="canPreviewNext ? 'bg-white/10 text-white/90 hover:bg-white/20' : 'bg-white/5 text-white/30 cursor-not-allowed'"
          :disabled="!canPreviewNext"
          @click="previewNext"
          title="下一张"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
          </svg>
        </button>

        <div class="absolute left-1/2 top-5 -translate-x-1/2 z-10 px-4 py-2 rounded-full bg-black/40 text-white/90 text-sm backdrop-blur-sm border border-white/10 max-w-[min(90vw,720px)]">
          <div class="font-mono text-xs text-white/60 mb-0.5">
            {{ String(activePreviewIndex + 1).padStart(3, '0') }} / {{ previewShots.length }}
            <span class="ml-2">{{ activePreviewIsVideo ? '视频' : '图片' }}</span>
            <span v-if="!activePreviewIsVideo" class="ml-2">{{ Math.round(viewerZoom * 100) }}%</span>
          </div>
          <div class="truncate">
            {{ activePreviewShot.description || '未命名镜头' }}
          </div>
        </div>

        <button
          v-if="!activePreviewIsVideo"
          class="absolute right-5 bottom-5 z-10 rounded-full px-3 py-2 bg-white/10 text-white/80 text-xs hover:bg-white/20 hover:text-white transition-colors"
          title="重置缩放"
          @click="resetViewerZoom"
        >
          重置 {{ Math.round(viewerZoom * 100) }}%
        </button>

        <div
          class="h-full w-full overflow-hidden flex items-center justify-center px-16 py-20"
          :class="!activePreviewIsVideo && viewerZoom > 1 ? (viewerDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'"
          @wheel.prevent="handlePreviewWheel"
          @mousedown="startPreviewDrag"
          @mousemove="dragPreview"
          @mouseup="stopPreviewDrag"
          @mouseleave="stopPreviewDrag"
        >
          <video
            v-if="activePreviewIsVideo"
            :key="activePreviewShot.id"
            :src="activePreviewUrl"
            :poster="activePreviewPosterUrl || undefined"
            class="max-w-full max-h-full rounded-xl shadow-2xl bg-black"
            controls
            autoplay
            playsinline
          />
          <img
            v-else
            :src="activePreviewUrl"
            :alt="activePreviewShot.description || `镜头 ${activePreviewIndex + 1}`"
            class="w-full h-full object-contain rounded-xl shadow-2xl select-none"
            :class="viewerDragging ? '' : 'transition-transform duration-100'"
            :style="{ transform: `translate3d(${viewerPanX}px, ${viewerPanY}px, 0) scale(${viewerZoom})` }"
            draggable="false"
          />
        </div>
      </div>
    </Transition>

    <!-- 任务概览：只读取现有镜头、负责人和占用状态，不额外写入数据 -->
    <Transition name="fade">
      <div
        v-if="taskOverviewOpen"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="taskOverviewOpen = false"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-5xl max-h-[86vh] overflow-hidden flex flex-col">
          <div class="flex items-start justify-between gap-4 px-6 py-5 border-b border-line">
            <div>
              <h3 class="font-semibold text-ink-primary">任务概览</h3>
              <p class="text-sm text-ink-muted mt-1">快速查看镜头状态、人员工作量和当前编辑占用。</p>
            </div>
            <button
              class="w-8 h-8 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-bg-elevated transition-colors"
              title="关闭"
              @click="taskOverviewOpen = false"
            >
              <svg class="w-4 h-4 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>

          <div class="overflow-y-auto px-6 py-5 space-y-5">
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                v-for="item in taskSummaryCards"
                :key="item.key"
                class="rounded-lg border border-line bg-bg-elevated p-4 text-left hover:border-brand-500/40 hover:bg-brand-50/20 transition-colors"
                @click="applyOverviewFilter(item.filter)"
              >
                <div class="text-xs text-ink-muted">{{ item.label }}</div>
                <div class="mt-2 text-2xl font-semibold text-ink-primary">{{ item.count }}</div>
                <div class="mt-1 text-xs text-ink-muted">{{ item.hint }}</div>
              </button>
            </div>

            <div class="rounded-lg border border-line bg-bg-elevated overflow-hidden">
              <div class="flex items-center justify-between gap-3 px-4 py-3 border-b border-line">
                <div>
                  <h4 class="text-sm font-medium text-ink-primary">人员工作量</h4>
                  <p class="text-xs text-ink-muted mt-0.5">点击负责人可以只看他的镜头。</p>
                </div>
                <button class="text-xs text-brand-400 hover:text-brand-300" @click="applyOverviewFilter('all')">
                  查看全部
                </button>
              </div>

              <div class="overflow-x-auto">
                <table class="w-full text-sm">
                  <thead class="bg-bg-panel/80 text-xs text-ink-muted">
                    <tr>
                      <th class="text-left font-medium px-4 py-3">负责人</th>
                      <th class="text-right font-medium px-3 py-3">总数</th>
                      <th class="text-right font-medium px-3 py-3">待制作</th>
                      <th class="text-right font-medium px-3 py-3">制作中</th>
                      <th class="text-right font-medium px-3 py-3">已提交</th>
                      <th class="text-right font-medium px-3 py-3">待审核</th>
                      <th class="text-right font-medium px-3 py-3">待修改</th>
                      <th class="text-right font-medium px-3 py-3">已完成</th>
                      <th class="text-right font-medium px-3 py-3">编辑中</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in assigneeOverviewRows"
                      :key="row.id"
                      class="border-t border-line hover:bg-bg-panel/70 transition-colors cursor-pointer"
                      @click="focusAssignee(row.id)"
                    >
                      <td class="px-4 py-3">
                        <div class="font-medium text-ink-primary">{{ row.name }}</div>
                        <div class="text-xs text-ink-muted font-mono">{{ row.username }}</div>
                      </td>
                      <td class="px-3 py-3 text-right text-ink-primary font-medium">{{ row.total }}</td>
                      <td class="px-3 py-3 text-right text-ink-secondary">{{ row.todo }}</td>
                      <td class="px-3 py-3 text-right text-ink-secondary">{{ row.doing }}</td>
                      <td class="px-3 py-3 text-right text-ink-secondary">{{ row.submitted }}</td>
                      <td class="px-3 py-3 text-right text-ink-secondary">{{ row.review }}</td>
                      <td class="px-3 py-3 text-right text-warning">{{ row.changesRequested }}</td>
                      <td class="px-3 py-3 text-right text-success">{{ row.done }}</td>
                      <td class="px-3 py-3 text-right text-brand-400">{{ row.locked }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 达芬奇剪辑交接包 -->
    <Transition name="fade">
      <div
        v-if="exportDialogOpen"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="exportDialogOpen = false"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-xl p-6">
          <div class="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 class="font-semibold text-ink-primary">导出达芬奇剪辑包</h3>
              <p class="text-sm text-ink-muted mt-1">按镜头顺序导出故事卡片、时间线、镜头表和台词字幕。</p>
            </div>
            <button
              class="w-8 h-8 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-bg-elevated transition-colors"
              title="关闭"
              @click="exportDialogOpen = false"
            >
              <svg class="w-4 h-4 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>

          <div class="grid gap-3 sm:grid-cols-3 mb-4">
            <div class="rounded-lg border border-line bg-bg-elevated p-3">
              <div class="text-xs text-ink-muted">镜头时长</div>
              <div class="mt-1 flex items-center gap-2">
                <input v-model.number="exportDurationSeconds" type="number" min="1" max="60" class="input h-9 w-20 text-sm">
                <span class="text-sm text-ink-secondary">秒</span>
              </div>
            </div>
            <div class="rounded-lg border border-line bg-bg-elevated p-3">
              <div class="text-xs text-ink-muted">镜头数量</div>
              <div class="mt-1 text-xl font-semibold text-ink-primary">{{ store.orderedShots.length }}</div>
            </div>
            <div class="rounded-lg border border-line bg-bg-elevated p-3">
              <div class="text-xs text-ink-muted">图片规则</div>
              <div class="mt-1 text-xs text-ink-secondary">通过版本优先</div>
            </div>
          </div>

          <div class="space-y-2 mb-4">
            <label class="label">共享盘保存路径</label>
            <input
              v-model="exportSavePath"
              class="input text-sm"
              placeholder="例如 Z:/剪辑交接/项目A 或 /Volumes/剪辑共享/项目A"
            >
            <p class="text-xs text-ink-muted">这个路径必须是运行后端的电脑能访问的路径。留空时可以直接下载 zip。</p>
          </div>

          <div v-if="exportPackageError" class="mb-4 rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm text-danger">
            {{ exportPackageError }}
          </div>

          <div v-if="exportPackageResult" class="mb-4 rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success space-y-1">
            <div>已保存交接文件夹：{{ exportPackageResult.directoryPath }}</div>
            <div class="text-xs opacity-80">zip 备份：{{ exportPackageResult.filePath }}</div>
          </div>

          <div class="flex flex-wrap gap-3 justify-end">
            <button class="btn-secondary" :disabled="exportingPackage" @click="exportDialogOpen = false">取消</button>
            <button class="btn-secondary" :disabled="exportingPackage" @click="downloadEditingPackage">
              {{ exportingPackage ? '处理中...' : '下载到本机' }}
            </button>
            <button class="btn-primary" :disabled="exportingPackage || !exportSavePath.trim()" @click="saveEditingPackage">
              {{ exportingPackage ? '处理中...' : '保存到共享盘' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 批量生成资产预检弹窗 -->
    <Transition name="fade">
      <div
        v-if="precheckDialog"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="precheckDialog = null"
      >
        <div class="bg-bg-panel border border-line rounded-card shadow-card w-full max-w-lg p-6">
	          <h3 class="font-semibold text-ink-primary mb-2">批量生成黑白故事版</h3>
	          <p class="text-sm text-ink-secondary mb-4">
	            共 <span class="font-medium text-ink-primary">{{ precheckDialog.total }}</span> 个待生成镜头。此阶段会生成黑白手绘故事版，优先检查情绪、构图和镜头关系。
	          </p>

          <div class="mb-4 space-y-2">
            <label class="label">批量生成模型</label>
            <select v-model="batchGenerateModel" class="input text-sm w-full">
              <option v-for="item in BATCH_IMAGE_MODELS" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select>
            <p class="text-xs text-ink-muted">{{ selectedBatchModelDesc }}</p>
          </div>

          <div v-if="batchRatioOptions.length > 0 || batchSizeOptions.length > 0 || batchResolutionOptions.length > 0" class="mb-4 grid gap-3 sm:grid-cols-2">
            <div v-if="batchResolutionOptions.length > 0" class="space-y-2">
              <label class="label">分辨率</label>
              <select v-model="batchImageSize" class="input text-sm w-full">
                <option v-for="item in batchResolutionOptions" :key="item.value" :value="item.value">
                  {{ item.label }}
                </option>
              </select>
            </div>
            <div v-if="batchRatioOptions.length > 0" class="space-y-2">
              <label class="label">画面比例</label>
              <select v-model="batchAspectRatio" class="input text-sm w-full">
                <option v-for="item in batchRatioOptions" :key="item.value" :value="item.value">
                  {{ item.label }}
                </option>
              </select>
            </div>
            <div v-if="batchSizeOptions.length > 0" class="space-y-2 sm:col-span-2">
              <label class="label">尺寸</label>
              <select v-model="batchFixedSize" class="input text-sm w-full">
                <option v-for="item in batchSizeOptions" :key="item.value" :value="item.value">
                  {{ item.label }}
                </option>
              </select>
            </div>
          </div>

          <div v-if="precheckDialog.risky.length > 0" class="mb-4">
            <div class="flex items-center gap-1.5 mb-2">
              <span class="w-2 h-2 rounded-full bg-warning" />
              <span class="text-xs font-medium text-ink-primary">
                建议先校对 · {{ precheckDialog.risky.length }} 个镜头
              </span>
            </div>
            <div class="max-h-36 overflow-y-auto space-y-1 rounded bg-warning-bg border border-warning/30 p-2">
              <div v-for="item in precheckDialog.risky" :key="item.shot.id" class="text-xs text-ink-secondary grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5">
                <span class="text-ink-muted font-mono">#{{ orderedShotIndex(item.shot.id) }}</span>
                <span class="truncate">{{ item.shot.description || '未命名镜头' }}</span>
                <span></span>
                <span class="text-[10px] text-warning truncate">{{ item.issues.join('、') }}</span>
              </div>
            </div>
            <p class="mt-2 text-xs text-warning">这些问题不一定阻止生成，但容易造成返工，建议先回分镜表格或镜头详情修正。</p>
          </div>

          <div v-if="precheckDialog.bound.length > 0" class="mb-3">
            <div class="flex items-center gap-1.5 mb-2">
              <span class="w-2 h-2 rounded-full bg-success" />
              <span class="text-xs font-medium text-ink-primary">
                已绑定资产 · {{ precheckDialog.bound.length }} 个镜头
              </span>
            </div>
            <div class="max-h-32 overflow-y-auto space-y-1 rounded bg-bg-elevated border border-line p-2">
              <div v-for="shot in precheckDialog.bound" :key="shot.id" class="text-xs text-ink-secondary flex items-center gap-2">
                <span class="text-ink-muted font-mono flex-shrink-0">#{{ orderedShotIndex(shot.id) }}</span>
                <span class="truncate">{{ shot.description || '未命名镜头' }}</span>
                <span class="text-[10px] text-ink-muted flex-shrink-0">{{ store.checkShotBindings(shot).details.join('、') }}</span>
              </div>
            </div>
          </div>

          <div v-if="precheckDialog.unbound.length > 0" class="mb-4">
            <div class="flex items-center gap-1.5 mb-2">
              <span class="w-2 h-2 rounded-full bg-warning" />
              <span class="text-xs font-medium text-ink-primary">
                未绑定资产 · {{ precheckDialog.unbound.length }} 个镜头
              </span>
            </div>
            <div class="max-h-32 overflow-y-auto space-y-1 rounded bg-warning-bg border border-warning/30 p-2">
              <div v-for="shot in precheckDialog.unbound" :key="shot.id" class="text-xs text-ink-secondary flex items-center gap-2">
                <span class="text-ink-muted font-mono flex-shrink-0">#{{ orderedShotIndex(shot.id) }}</span>
                <span class="truncate">{{ shot.description || '未命名镜头' }}</span>
                <span class="text-[10px] text-warning flex-shrink-0">无资产绑定</span>
              </div>
            </div>
            <p class="mt-2 text-xs text-warning">未绑定资产的镜头生成效果可能偏离预期，建议先为镜头关联场景、人物或道具。</p>
          </div>

          <div class="flex gap-3 justify-end">
            <button class="btn-secondary" @click="precheckDialog = null">返回修改</button>
            <button class="btn-primary" @click="confirmBatchGenerate">继续生成</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 删除确认 -->
    <Transition name="fade">
      <div v-if="deletingShot"
           class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
           @click.self="deletingShot = null">
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-sm">
          <h3 class="font-semibold text-ink-primary mb-2">删除镜头</h3>
          <p class="text-sm text-ink-secondary mb-5">确认删除？文件夹中的图片仍会保留。</p>
          <div class="flex gap-3 justify-end">
            <button class="btn-secondary" @click="deletingShot = null">取消</button>
            <button class="btn-danger" @click="confirmDelete">确认删除</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 自定义镜头号：当前后两个镜头编号之间没有空位时使用 -->
    <Transition name="fade">
      <div
        v-if="customCodeDialog"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="customCodeDialog = null"
      >
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-sm">
          <h3 class="font-semibold text-ink-primary mb-2">自定义镜头号</h3>
          <p class="text-sm text-ink-secondary mb-4">
            当前两个镜头编号之间没有可用编号，请输入一个不重复的镜头号。
          </p>
          <div class="space-y-2">
            <label class="label">镜头号</label>
            <input
              v-model="customShotCode"
              class="input"
              placeholder="例如 0010_1"
              autofocus
              @keyup.enter="confirmCustomShotCode"
            >
            <p class="text-xs text-ink-muted">建议使用数字、英文、下划线或短横线。</p>
          </div>
          <div class="flex gap-3 justify-end mt-5">
            <button class="btn-secondary" @click="customCodeDialog = null">取消</button>
            <button class="btn-primary" :disabled="!customShotCode.trim() || !!addingAfter" @click="confirmCustomShotCode">
              创建镜头
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 任务分配 -->
    <Transition name="fade">
      <div
        v-if="assignmentDialogOpen"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="assignmentDialogOpen = false"
      >
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-3xl max-h-[86vh] overflow-y-auto">
          <div class="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 class="font-semibold text-ink-primary">任务分配</h3>
              <p class="text-sm text-ink-muted mt-1">按当前镜头顺序，把所有镜头连续分段平均分给制作人员。</p>
            </div>
            <button
              class="w-8 h-8 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-bg-elevated transition-colors"
              title="关闭"
              @click="assignmentDialogOpen = false"
            >
              <svg class="w-4 h-4 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>

          <div v-if="artists.length === 0" class="rounded-lg border border-warning/30 bg-warning-bg p-4 text-sm text-warning">
            还没有制作人员账号。请先到用户管理里新增角色为“制作人员”的用户。
          </div>

          <div v-else class="space-y-4">
            <div class="grid gap-3 sm:grid-cols-3">
              <div class="rounded-lg border border-line bg-bg-elevated p-3">
                <div class="text-xs text-ink-muted">本次参与</div>
                <div class="mt-1 text-xl font-semibold text-ink-primary">{{ selectedArtists.length }} 人</div>
              </div>
              <div class="rounded-lg border border-warning/25 bg-warning-bg p-3">
                <div class="text-xs text-warning/80">已排除</div>
                <div class="mt-1 text-xl font-semibold text-warning">{{ excludedArtists.length }} 人</div>
              </div>
              <div class="rounded-lg border border-line bg-bg-elevated p-3">
                <div class="text-xs text-ink-muted">待分配镜头</div>
                <div class="mt-1 text-xl font-semibold text-ink-primary">{{ store.orderedShots.length }} 个</div>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-xs text-ink-muted">取消勾选请假或暂不参与制作的人员，他们不会参与本次平均分配。</p>
              <div class="flex gap-2">
                <button class="btn-secondary text-xs px-3 py-1.5" @click="selectAllArtists">全选</button>
                <button class="btn-secondary text-xs px-3 py-1.5" @click="clearSelectedArtists">清空</button>
              </div>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <label
                v-for="artist in artists"
                :key="artist.id"
                class="flex items-center gap-3 rounded-lg border border-line bg-bg-elevated p-3 text-sm"
                :class="selectedArtistIds.includes(artist.id)
                  ? 'border-brand-500/40 bg-brand-50/30'
                  : 'opacity-70'"
              >
                <input
                  v-model="selectedArtistIds"
                  type="checkbox"
                  class="accent-brand-500"
                  :value="artist.id"
                >
                <span class="min-w-0">
                  <span class="block text-ink-primary truncate">{{ artist.name }}</span>
                  <span class="block text-xs text-ink-muted font-mono truncate">{{ artist.username }}</span>
                </span>
                <span
                  class="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px]"
                  :class="selectedArtistIds.includes(artist.id)
                    ? 'bg-success/10 text-success border border-success/20'
                    : 'bg-warning-bg text-warning border border-warning/20'"
                >
                  {{ selectedArtistIds.includes(artist.id) ? '参与' : '排除' }}
                </span>
              </label>
            </div>

            <div
              v-if="excludedArtists.length > 0"
              class="rounded-lg border border-warning/25 bg-warning-bg px-3 py-2 text-xs text-warning"
            >
              已排除：{{ excludedArtists.map((artist) => artist.name).join('、') }}
            </div>

            <div class="rounded-lg border border-line bg-bg-elevated p-3">
              <div class="flex items-center justify-between gap-3 mb-2">
                <div class="text-xs text-ink-muted">分配预览</div>
                <div class="text-xs text-ink-muted">按当前故事板顺序连续分段</div>
              </div>
              <div v-if="assignmentPreview.length === 0" class="text-sm text-warning">
                请至少选择 1 位制作人员。
              </div>
              <div v-else class="space-y-2">
                <div
                  v-for="item in assignmentPreview"
                  :key="item.user.id"
                  class="rounded-lg border border-line bg-bg-panel/70 px-3 py-2"
                >
                  <div class="flex items-center justify-between gap-3 text-sm">
                    <span class="text-ink-primary">{{ item.user.name }}</span>
                    <span class="text-ink-muted">{{ item.count }} 个镜头</span>
                  </div>
                  <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span v-if="item.count > 0" class="font-mono text-ink-secondary">
                      {{ item.rangeLabel }}
                    </span>
                    <span v-else>本次不会分到镜头</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div v-if="assignmentError" class="mt-3 text-xs text-danger">{{ assignmentError }}</div>

          <div class="flex justify-end gap-3 mt-5">
            <button class="btn-secondary" @click="assignmentDialogOpen = false">取消</button>
            <button
              class="btn-primary"
              :disabled="assigning || selectedArtistIds.length === 0 || store.orderedShots.length === 0"
              @click="autoAssignShots"
            >
              {{ assigning ? '分配中...' : '自动平均分配' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 单镜头重新分配 -->
    <Transition name="fade">
      <div
        v-if="reassignDialogShot"
        class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        @click.self="reassignDialogShot = null"
      >
        <div class="bg-bg-panel border border-line rounded-card p-6 w-full max-w-md">
          <h3 class="font-semibold text-ink-primary mb-2">重新分配镜头</h3>
          <p class="text-sm text-ink-muted mb-4">
            {{ reassignDialogShot.shot_code || '当前镜头' }} · 当前负责人：{{ reassignDialogShot.assignee_name || '未分配' }}
          </p>
          <div v-if="editLockMap.get(reassignDialogShot.id)" class="mb-4 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-xs text-warning">
            这个镜头正在由 {{ editLockMap.get(reassignDialogShot.id)?.user_name }} 编辑，重新分配会释放他的编辑占用。
          </div>
          <label class="label">新的制作人员</label>
          <select v-model="reassignArtistId" class="input w-full">
            <option value="">请选择制作人员</option>
            <option v-for="artist in artists" :key="artist.id" :value="artist.id">
              {{ artist.name }}（{{ artist.username }}）
            </option>
          </select>
          <div v-if="assignmentError" class="mt-3 text-xs text-danger">{{ assignmentError }}</div>
          <div class="flex justify-end gap-3 mt-5">
            <button class="btn-secondary" @click="reassignDialogShot = null">取消</button>
            <button class="btn-primary" :disabled="assigning || !reassignArtistId" @click="confirmReassignShot">
              {{ assigning ? '分配中...' : '确认分配' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppHeader from '@/components/layout/AppHeader.vue'
import AssetLibrary from '@/components/shot-edit/AssetLibrary.vue'
import TaskTray from '@/components/common/TaskTray.vue'
import LogPanel from '@/components/common/LogPanel.vue'
import ScriptInput from '@/components/storyboard/ScriptInput.vue'
import ShotTableEditor from '@/components/storyboard/ShotTableEditor.vue'
import ShotCard from '@/components/storyboard/ShotCard.vue'
import TogglePromptBar from '@/components/storyboard/TogglePromptBar.vue'
import { useProjectStore } from '@/stores/projectStore'
import { useAuthStore } from '@/stores/authStore'
import { useProjectSync } from '@/composables/useProjectSync'
import { assetsApi } from '@/api/assets'
import { authApi } from '@/api/auth'
import { collabApi } from '@/api/collab'
import { assetCatalogApi } from '@/api/assetCatalog'
import { projectsApi, type SavedEditingPackageResult } from '@/api/projects'
import type { AssetCatalogEntity, AuthUser, Shot, ShotEditLock, ShotTableRow, TaskEventPayload } from '@/types'

const route = useRoute()
const store = useProjectStore()
const auth = useAuthStore()
const projectId = computed(() => String(route.params.id ?? ''))
const canReviewShots = computed(() => auth.canReviewShots)
const canManageShots = computed(() => auth.canManageShots)
type ShotFilter = 'all' | 'mine' | 'unassigned' | 'doing' | 'submitted' | 'done' | 'review' | 'changes_requested' | 'locked'
type AssetBindingFilter = 'all' | 'unbound' | 'auto' | 'confirmed' | 'needs_review'
const shotFilter = ref<ShotFilter>('all')
const assetBindingFilter = ref<AssetBindingFilter>('all')
const assetBindingExpanded = ref(false)
const filterOptions = computed(() => [
  { value: 'all' as ShotFilter, label: '全部' },
  { value: 'mine' as ShotFilter, label: '我的镜头' },
  { value: 'unassigned' as ShotFilter, label: '未分配' },
  { value: 'doing' as ShotFilter, label: '制作中' },
  { value: 'submitted' as ShotFilter, label: '已提交' },
  { value: 'done' as ShotFilter, label: '已完成' },
  { value: 'review' as ShotFilter, label: '待审核' },
  { value: 'changes_requested' as ShotFilter, label: '待修改' },
  { value: 'locked' as ShotFilter, label: '编辑中' },
])

useProjectSync(projectId.value)

const showAssets = ref(false)
const catalogAssets = ref<AssetCatalogEntity[]>([])
const syncingAssets = ref(false)
const error = ref('')
const deletingShot = ref<string | null>(null)
const addingAfter = ref<string | null | false>(false)
const customCodeDialog = ref<{ afterShotId: string | null } | null>(null)
const customShotCode = ref('')
const precheckDialog = ref<{
  total: number
  bound: Shot[]
  unbound: Shot[]
  risky: Array<{ shot: Shot; issues: string[] }>
} | null>(null)
const batchGenerateModel = ref('rh-image-v2')
const batchImageSize = ref('2k')
const batchAspectRatio = ref<'1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9'>('16:9')
const batchFixedSize = ref('1024x1024')
const BATCH_IMAGE_MODELS = [
  { value: '', label: '使用后端默认模型', desc: '当前默认读取 backend/.env：IMAGE_MODEL=plato_ai，PLATO_AI_MODEL=nano-banana-2-2k。' },
  { value: 'nano-banana', label: 'Plato Nano', desc: '原中转站，适合有参考图的批量分镜。' },
  { value: 'gpt-image-2', label: 'Plato GP2', desc: '原中转站，固定尺寸，细节更强。' },
  { value: 'rh-image-x-official', label: 'RH X 官方', desc: 'RunningHub 文生图官方稳定版，需要企业级共享 API Key。' },
  { value: 'rh-image-x', label: 'RH X 低价', desc: 'RunningHub 文生图低价版，需要企业级共享 API Key。' },
  { value: 'rh-image-v2-official', label: 'RH V2 官方', desc: 'RunningHub 图生图官方稳定版，需要已绑定素材和企业级共享 API Key。' },
  { value: 'rh-image-v2', label: 'RH V2 低价', desc: 'RunningHub 图生图低价版，需要已绑定素材和企业级共享 API Key。' },
  { value: 'rh-image-pro-official', label: 'RH PRO 官方', desc: 'RunningHub PRO 图生图官方稳定版，需要企业级共享 API Key。' },
  { value: 'rh-image-pro', label: 'RH PRO 低价', desc: 'RunningHub PRO 图生图低价版，需要企业级共享 API Key。' },
  { value: 'rh-image-g-2', label: 'RH G-2', desc: 'RunningHub G-2 图生图低价版，需要企业级共享 API Key。' },
  { value: 'rh-image-g-1.5-official', label: 'RH G-1.5 官方', desc: 'RunningHub G-1.5 图生图官方版，需要企业级共享 API Key。' },
]
const selectedBatchModelDesc = computed(() =>
  BATCH_IMAGE_MODELS.find((item) => item.value === batchGenerateModel.value)?.desc ?? ''
)
const COMMON_RATIO_OPTIONS = [
  { value: '1:1' as const, label: '1:1 方形' },
  { value: '3:2' as const, label: '3:2 横屏' },
  { value: '2:3' as const, label: '2:3 竖屏' },
  { value: '4:3' as const, label: '4:3 横屏' },
  { value: '3:4' as const, label: '3:4 竖屏' },
  { value: '5:4' as const, label: '5:4 横屏' },
  { value: '4:5' as const, label: '4:5 竖屏' },
  { value: '16:9' as const, label: '16:9 横屏' },
  { value: '9:16' as const, label: '9:16 竖屏' },
  { value: '21:9' as const, label: '21:9 宽银幕' },
]
const RH_X_LOW_RATIO_OPTIONS = [
  { value: '1:1' as const, label: '960 × 960' },
  { value: '16:9' as const, label: '1280 × 720' },
  { value: '9:16' as const, label: '720 × 1280' },
]
const RH_X_OFFICIAL_RATIO_OPTIONS = [
  { value: '1:1' as const, label: '1:1 方形' },
  { value: '16:9' as const, label: '16:9 横屏' },
  { value: '9:16' as const, label: '9:16 竖屏' },
  { value: '4:3' as const, label: '4:3 横屏' },
  { value: '3:4' as const, label: '3:4 竖屏' },
  { value: '3:2' as const, label: '3:2 横屏' },
  { value: '2:3' as const, label: '2:3 竖屏' },
]
const BATCH_RESOLUTION_OPTIONS = [
  { value: '1K', label: '1K' },
  { value: '2K', label: '2K' },
  { value: '4K', label: '4K' },
]
const GPT_SIZE_OPTIONS = [
  { value: '1024x1024', label: '1024 × 1024' },
  { value: '1536x1024', label: '1536 × 1024' },
  { value: '1024x1536', label: '1024 × 1536' },
  { value: '2048x2048', label: '2048 × 2048' },
  { value: '2048x1152', label: '2048 × 1152' },
  { value: '3840x2160', label: '3840 × 2160' },
  { value: '2160x3840', label: '2160 × 3840' },
]
const RH_G15_SIZE_OPTIONS = [
  { value: '1024*1024', label: '1024 × 1024' },
  { value: '1536*1024', label: '1536 × 1024' },
  { value: '1024*1536', label: '1024 × 1536' },
]
const batchResolutionOptions = computed(() => {
  if (batchGenerateModel.value === 'nano-banana') return BATCH_RESOLUTION_OPTIONS
  if (['rh-image-v2', 'rh-image-v2-official', 'rh-image-pro', 'rh-image-pro-official', 'rh-image-g-2'].includes(batchGenerateModel.value)) {
    return BATCH_RESOLUTION_OPTIONS.map((item) => ({ ...item, value: item.value.toLowerCase() }))
  }
  return []
})
const batchRatioOptions = computed(() => {
  if (batchGenerateModel.value === 'rh-image-x') return RH_X_LOW_RATIO_OPTIONS
  if (batchGenerateModel.value === 'rh-image-x-official') return RH_X_OFFICIAL_RATIO_OPTIONS
  if (batchGenerateModel.value === 'nano-banana') return COMMON_RATIO_OPTIONS
  if (['rh-image-v2', 'rh-image-v2-official', 'rh-image-pro', 'rh-image-pro-official', 'rh-image-g-2'].includes(batchGenerateModel.value)) {
    return COMMON_RATIO_OPTIONS
  }
  return []
})
const batchSizeOptions = computed(() => {
  if (batchGenerateModel.value === 'gpt-image-2') return GPT_SIZE_OPTIONS
  if (batchGenerateModel.value === 'rh-image-g-1.5-official') return RH_G15_SIZE_OPTIONS
  return []
})
watch(batchGenerateModel, (model) => {
  if (model === 'nano-banana') batchImageSize.value = '1K'
  if (['rh-image-v2', 'rh-image-v2-official', 'rh-image-pro', 'rh-image-pro-official', 'rh-image-g-2'].includes(model)) {
    batchImageSize.value = '2k'
  }
  if (model === 'gpt-image-2') batchFixedSize.value = '1024x1024'
  if (model === 'rh-image-g-1.5-official') batchFixedSize.value = '1024*1024'
  const ratios = batchRatioOptions.value
  if (ratios.length > 0 && !ratios.some((item) => item.value === batchAspectRatio.value)) {
    batchAspectRatio.value = ratios[0].value
  }
})
const viewerOpen = ref(false)
const activePreviewShotId = ref<string | null>(null)
const viewerZoom = ref(1)
const viewerPanX = ref(0)
const viewerPanY = ref(0)
const viewerDragging = ref(false)
const viewerDragStart = ref({ x: 0, y: 0, panX: 0, panY: 0 })
const assignmentDialogOpen = ref(false)
const taskOverviewOpen = ref(false)
const assigning = ref(false)
const assignmentError = ref('')
const artists = ref<AuthUser[]>([])
const selectedArtistIds = ref<string[]>([])
const editLocks = ref<ShotEditLock[]>([])
const reassignDialogShot = ref<Shot | null>(null)
const reassignArtistId = ref('')
const focusedAssigneeId = ref<string | null>(null)
const exportDialogOpen = ref(false)
const exportingPackage = ref(false)
const exportDurationSeconds = ref(3)
const exportSavePath = ref('')
const exportPackageError = ref('')
const exportPackageResult = ref<SavedEditingPackageResult | null>(null)
let lockPollTimer: ReturnType<typeof setInterval> | null = null

const selectedArtists = computed(() => (
  selectedArtistIds.value
    .map((id) => artists.value.find((artist) => artist.id === id))
    .filter((artist): artist is AuthUser => !!artist)
))

const excludedArtists = computed(() => (
  artists.value.filter((artist) => !selectedArtistIds.value.includes(artist.id))
))

const assignmentPreview = computed(() => {
  const users = selectedArtists.value
  if (users.length === 0) return []
  const total = store.orderedShots.length
  const base = Math.floor(total / users.length)
  const extra = total % users.length
  let cursor = 0
  return users.map((user, index) => {
    const count = base + (index < extra ? 1 : 0)
    const segment = store.orderedShots.slice(cursor, cursor + count)
    cursor += count
    const first = segment[0]
    const last = segment[segment.length - 1]
    const rangeLabel = first && last
      ? `${formatShotCode(first)} - ${formatShotCode(last)}`
      : ''
    return { user, count, segment, rangeLabel }
  })
})

const previewShots = computed(() => store.orderedShots.filter((shot) => {
  const current = store.getCurrentVersion(shot)
  if (!current) return false
  if ((current.media_type ?? 'image') === 'image') {
    return !!store.getCurrentImageUrl(shot)
  }
  return !!store.getCurrentMediaUrl(shot)
}))

const activePreviewIndex = computed(() => {
  if (!activePreviewShotId.value) return -1
  return previewShots.value.findIndex((shot) => shot.id === activePreviewShotId.value)
})

const activePreviewShot = computed(() => {
  const index = activePreviewIndex.value
  return index >= 0 ? previewShots.value[index] : null
})

const activePreviewUrl = computed(() => (
  activePreviewShot.value ? store.getCurrentMediaUrl(activePreviewShot.value) : null
))

const activePreviewVersion = computed(() => (
  activePreviewShot.value ? store.getCurrentVersion(activePreviewShot.value) : null
))

const activePreviewIsVideo = computed(() => (activePreviewVersion.value?.media_type ?? 'image') === 'video')

const activePreviewPosterUrl = computed(() => (
  activePreviewShot.value && activePreviewVersion.value
    ? store.getVersionPosterUrl(activePreviewShot.value, activePreviewVersion.value.version)
    : null
))

const canPreviewPrev = computed(() => activePreviewIndex.value > 0)
const canPreviewNext = computed(() => activePreviewIndex.value >= 0 && activePreviewIndex.value < previewShots.value.length - 1)

const editLockMap = computed(() => new Map(editLocks.value.map((lock) => [lock.shot_id, lock])))

const focusedAssigneeName = computed(() => {
  if (!focusedAssigneeId.value) return ''
  if (focusedAssigneeId.value === 'unassigned') return '未分配'
  const shot = store.orderedShots.find((item) => item.assignee_id === focusedAssigneeId.value)
  return shot?.assignee_name ?? artists.value.find((artist) => artist.id === focusedAssigneeId.value)?.name ?? '未知人员'
})

const taskOverview = computed(() => {
  const shots = store.orderedShots
  return {
    total: shots.length,
    unassigned: shots.filter((shot) => !shot.assignee_id).length,
    todo: shots.filter((shot) => (shot.task_status ?? 'todo') === 'todo').length,
    doing: shots.filter((shot) => shot.task_status === 'doing').length,
    submitted: shots.filter((shot) => shot.task_status === 'submitted').length,
    done: shots.filter((shot) => shot.task_status === 'done').length,
    review: shots.filter((shot) => shot.review_status === 'review').length,
    changesRequested: shots.filter((shot) => shot.review_status === 'changes_requested').length,
    locked: shots.filter((shot) => editLockMap.value.has(shot.id)).length,
  }
})

const taskSummaryCards = computed(() => [
  { key: 'total', label: '总镜头', count: taskOverview.value.total, hint: '查看全部镜头', filter: 'all' as ShotFilter },
  { key: 'unassigned', label: '未分配', count: taskOverview.value.unassigned, hint: '还没有负责人', filter: 'unassigned' as ShotFilter },
  { key: 'doing', label: '制作中', count: taskOverview.value.doing, hint: '正在精修的镜头', filter: 'doing' as ShotFilter },
  { key: 'submitted', label: '已提交', count: taskOverview.value.submitted, hint: '等待导演确认', filter: 'submitted' as ShotFilter },
  { key: 'review', label: '待审核', count: taskOverview.value.review, hint: '导演需要处理', filter: 'review' as ShotFilter },
  { key: 'changes', label: '待修改', count: taskOverview.value.changesRequested, hint: '导演退回返修', filter: 'changes_requested' as ShotFilter },
  { key: 'done', label: '已完成', count: taskOverview.value.done, hint: '制作流程完成', filter: 'done' as ShotFilter },
  { key: 'locked', label: '编辑中', count: taskOverview.value.locked, hint: '当前被占用', filter: 'locked' as ShotFilter },
])

function getAssetBindingStatus(item: Shot | ShotTableRow): AssetBindingFilter {
  const status = item.asset_binding_status
  if (status === 'confirmed' || status === 'auto' || status === 'needs_review') return status
  const hasCatalogFile = (item.asset_catalog_file_ids?.length ?? 0) > 0
  const hasCatalogBinding = Boolean(
    item.scene_asset_entity_id
      || item.character_bindings?.some((binding) => binding.asset_entity_id)
      || item.prop_ids?.some((propId) => item.prop_asset_bindings?.[propId]?.asset_entity_id)
  )
  return hasCatalogFile || hasCatalogBinding ? 'auto' : 'unbound'
}

function matchesAssetBindingFilter(item: Shot | ShotTableRow) {
  if (assetBindingFilter.value === 'all') return true
  return getAssetBindingStatus(item) === assetBindingFilter.value
}

const assetBindingSourceItems = computed<Array<Shot | ShotTableRow>>(() => (
  store.orderedShots.length > 0 ? store.orderedShots : store.shotTableDraft ?? []
))

const assetBindingOverview = computed(() => {
  const items = assetBindingSourceItems.value
  return {
    total: items.length,
    unbound: items.filter((item) => getAssetBindingStatus(item) === 'unbound').length,
    auto: items.filter((item) => getAssetBindingStatus(item) === 'auto').length,
    confirmed: items.filter((item) => getAssetBindingStatus(item) === 'confirmed').length,
    needsReview: items.filter((item) => getAssetBindingStatus(item) === 'needs_review').length,
  }
})

const assetBindingTotal = computed(() => assetBindingOverview.value.total)

const assetBindingSummaryCards = computed(() => [
  { value: 'all' as AssetBindingFilter, label: '全部', count: assetBindingOverview.value.total, hint: '查看所有镜头' },
  { value: 'unbound' as AssetBindingFilter, label: '未绑定', count: assetBindingOverview.value.unbound, hint: '需要补资产' },
  { value: 'auto' as AssetBindingFilter, label: '自动匹配', count: assetBindingOverview.value.auto, hint: '等待人工确认' },
  { value: 'confirmed' as AssetBindingFilter, label: '人工确认', count: assetBindingOverview.value.confirmed, hint: '可放心制作' },
  { value: 'needs_review' as AssetBindingFilter, label: '需要检查', count: assetBindingOverview.value.needsReview, hint: '疑似错绑' },
])

const visibleShotTableRows = computed(() => {
  const rows = store.shotTableDraft ?? []
  if (!store.tableCommitted) return rows
  return rows.filter(matchesAssetBindingFilter)
})

const assigneeOverviewRows = computed(() => {
  const rows = new Map<string, {
    id: string
    name: string
    username: string
    total: number
    todo: number
    doing: number
    submitted: number
    done: number
    review: number
    changesRequested: number
    locked: number
  }>()

  function ensureRow(id: string, name: string, username = '') {
    if (!rows.has(id)) {
      rows.set(id, {
        id,
        name,
        username,
        total: 0,
        todo: 0,
        doing: 0,
        submitted: 0,
        done: 0,
        review: 0,
        changesRequested: 0,
        locked: 0,
      })
    }
    return rows.get(id)!
  }

  artists.value.forEach((artist) => ensureRow(artist.id, artist.name, artist.username))

  store.orderedShots.forEach((shot) => {
    const id = shot.assignee_id || 'unassigned'
    const row = ensureRow(id, shot.assignee_name || '未分配', id === 'unassigned' ? 'unassigned' : '')
    row.total += 1
    const taskStatus = shot.task_status ?? 'todo'
    if (taskStatus === 'todo') row.todo += 1
    if (taskStatus === 'doing') row.doing += 1
    if (taskStatus === 'submitted') row.submitted += 1
    if (taskStatus === 'done') row.done += 1
    if (shot.review_status === 'review') row.review += 1
    if (shot.review_status === 'changes_requested') row.changesRequested += 1
    if (editLockMap.value.has(shot.id)) row.locked += 1
  })

  // 有任务的人排在前面，未分配行也保留，方便快速发现漏分配的镜头。
  return Array.from(rows.values()).sort((a, b) => {
    if (a.id === 'unassigned') return -1
    if (b.id === 'unassigned') return 1
    return b.total - a.total || a.name.localeCompare(b.name)
  })
})

const visibleShots = computed(() => {
  let shots = store.orderedShots
  if (focusedAssigneeId.value) {
    if (focusedAssigneeId.value === 'unassigned') {
      shots = store.orderedShots.filter((shot) => !shot.assignee_id)
      return shots.filter(matchesAssetBindingFilter)
    }
    shots = store.orderedShots.filter((shot) => shot.assignee_id === focusedAssigneeId.value)
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'mine') {
    shots = store.orderedShots.filter((shot) => shot.assignee_id && shot.assignee_id === auth.user?.id)
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'unassigned') {
    shots = store.orderedShots.filter((shot) => !shot.assignee_id)
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'doing') {
    shots = store.orderedShots.filter((shot) => shot.task_status === 'doing')
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'submitted') {
    shots = store.orderedShots.filter((shot) => shot.task_status === 'submitted')
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'done') {
    shots = store.orderedShots.filter((shot) => shot.task_status === 'done')
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'review') {
    shots = store.orderedShots.filter((shot) => shot.review_status === 'review')
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'changes_requested') {
    shots = store.orderedShots.filter((shot) => shot.review_status === 'changes_requested')
    return shots.filter(matchesAssetBindingFilter)
  }
  if (shotFilter.value === 'locked') {
    shots = store.orderedShots.filter((shot) => editLockMap.value.has(shot.id))
    return shots.filter(matchesAssetBindingFilter)
  }
  return shots.filter(matchesAssetBindingFilter)
})

watch(
  () => auth.user?.role,
  (role) => {
    if (role === 'artist') {
      shotFilter.value = 'mine'
    } else if (shotFilter.value === 'mine') {
      shotFilter.value = 'all'
    }
  },
  { immediate: true }
)

function applyShotFilter(filter: ShotFilter) {
  focusedAssigneeId.value = null
  shotFilter.value = filter
}

function applyAssetBindingFilter(filter: AssetBindingFilter) {
  assetBindingFilter.value = filter
}

function applyOverviewFilter(filter: ShotFilter) {
  applyShotFilter(filter)
  taskOverviewOpen.value = false
}

async function openTaskOverview() {
  taskOverviewOpen.value = true
  if (artists.value.length > 0 || (!canManageShots.value && !auth.isDirector)) return
  try {
    await loadArtists()
  } catch {
    // 概览不依赖完整用户表；加载失败时仍然用镜头里保存的负责人姓名展示。
  }
}

function focusAssignee(assigneeId: string) {
  focusedAssigneeId.value = assigneeId
  shotFilter.value = 'all'
  taskOverviewOpen.value = false
}

function clearAssigneeFocus() {
  focusedAssigneeId.value = null
  shotFilter.value = 'all'
}

function isShotApproved(shot: Shot) {
  return shot.approved_version > 0 && shot.approved_version === shot.current_version
}

function canEditShot(shot: Shot) {
  const lock = editLockMap.value.get(shot.id)
  if (lock && lock.user_id !== auth.user?.id) return false
  if (auth.canManageShots) return true
  if (auth.canReviewShots) return false
  if (isShotApproved(shot)) return false
  return !!auth.user?.id && shot.assignee_id === auth.user.id
}

function canReassignShot(shot: Shot) {
  if (auth.canManageShots) return true
  return auth.isDirector && !isShotApproved(shot)
}

async function refreshEditLocks() {
  if (!projectId.value) return
  try {
    editLocks.value = await collabApi.listLocks(projectId.value)
  } catch {
    editLocks.value = []
  }
}

watch(previewShots, (shots) => {
  if (!viewerOpen.value) return
  if (!shots.length) {
    closePreview()
    return
  }
  if (activePreviewShotId.value && shots.some((shot) => shot.id === activePreviewShotId.value)) {
    return
  }
  activePreviewShotId.value = shots[0]?.id ?? null
})

watch(viewerOpen, (open) => {
  if (open) {
    window.addEventListener('keydown', handleViewerKeydown)
  } else {
    window.removeEventListener('keydown', handleViewerKeydown)
  }
})

function orderedShotIndex(shotId: string) {
  const shot = store.shots.find((item) => item.id === shotId)
  if (shot?.shot_code) return shot.shot_code
  if (!store.currentProject) return '-'
  const idx = store.currentProject.shot_order.indexOf(shotId)
  return idx >= 0 ? String(idx + 1).padStart(3, '0') : '-'
}

function onTaskFailed(event: Event) {
  const task = (event as CustomEvent<TaskEventPayload>).detail
  const shot = task.shot_id ? store.shots.find((item) => item.id === task.shot_id) : null
  const label = shot?.description || task.shot_id || '生成任务'
  error.value = `${label} 生成失败：${task.error || '请检查模型配置、API Key、余额或网络状态。'}`
  showAssets.value = true
}

function formatShotCode(shot: Shot) {
  const projectCode = store.currentProject?.settings.project_code
  if (projectCode && shot.shot_code) return `${projectCode}__${shot.shot_code}`
  return shot.shot_code || orderedShotIndex(shot.id)
}

function shotDisplayIndex(shotId: string) {
  if (!store.currentProject) return 0
  const index = store.currentProject.shot_order.indexOf(shotId)
  return index >= 0 ? index : 0
}

async function loadArtists() {
  if (!canManageShots.value && !auth.isDirector) return
  const users = await authApi.listUsers()
  artists.value = users.filter((user) => user.role === 'artist' && user.active)
  selectedArtistIds.value = artists.value.map((artist) => artist.id)
}

function selectAllArtists() {
  selectedArtistIds.value = artists.value.map((artist) => artist.id)
}

function clearSelectedArtists() {
  selectedArtistIds.value = []
}

async function openReassignDialog(shot: Shot) {
  if (!canReassignShot(shot)) return
  assignmentError.value = ''
  reassignDialogShot.value = shot
  reassignArtistId.value = shot.assignee_id ?? ''
  try {
    await loadArtists()
  } catch (err) {
    assignmentError.value = err instanceof Error ? err.message : '加载制作人员失败'
  }
}

async function openAssignmentDialog() {
  assignmentError.value = ''
  assignmentDialogOpen.value = true
  try {
    await loadArtists()
  } catch (err) {
    assignmentError.value = err instanceof Error ? err.message : '加载制作人员失败'
  }
}

function normalizeExportDuration() {
  const value = Number(exportDurationSeconds.value)
  const safeValue = Number.isFinite(value) ? Math.round(value) : 3
  return Math.max(1, Math.min(60, safeValue))
}

function exportErrorMessage(err: unknown, fallback: string) {
  const maybeApiError = err as { response?: { data?: { message?: unknown } } }
  const apiMessage = maybeApiError.response?.data?.message
  if (typeof apiMessage === 'string' && apiMessage.trim()) return apiMessage
  return err instanceof Error ? err.message : fallback
}

function openEditingExportDialog() {
  if (!canReviewShots.value) return
  exportDialogOpen.value = true
  exportPackageError.value = ''
  exportPackageResult.value = null
  exportDurationSeconds.value = normalizeExportDuration()
}

async function downloadEditingPackage() {
  if (!canReviewShots.value || exportingPackage.value) return
  exportingPackage.value = true
  exportPackageError.value = ''
  exportPackageResult.value = null
  try {
    // 这里不改项目数据，只把当前分镜按规则打包成剪辑软件能导入的 zip。
    await projectsApi.downloadEditingPackage(projectId.value, normalizeExportDuration())
  } catch (err) {
    exportPackageError.value = exportErrorMessage(err, '下载剪辑包失败')
  } finally {
    exportingPackage.value = false
  }
}

async function saveEditingPackage() {
  if (!canReviewShots.value || exportingPackage.value) return
  const savePath = exportSavePath.value.trim()
  if (!savePath) {
    exportPackageError.value = '请先填写共享盘保存路径'
    return
  }
  exportingPackage.value = true
  exportPackageError.value = ''
  exportPackageResult.value = null
  try {
    // 保存到共享盘时，路径必须是后端所在电脑能访问到的位置。
    exportPackageResult.value = await projectsApi.saveEditingPackage(projectId.value, savePath, normalizeExportDuration())
  } catch (err) {
    exportPackageError.value = exportErrorMessage(err, '保存剪辑包失败')
  } finally {
    exportingPackage.value = false
  }
}

function inheritedAssignment(afterShotId: string | null) {
  const previous = store.shots.find((shot) => shot.id === afterShotId)
  if (!previous?.assignee_id) return undefined
  return {
    assignee_id: previous.assignee_id,
    assignee_name: previous.assignee_name,
    task_status: 'todo' as Shot['task_status'],
  }
}

async function autoAssignShots() {
  if (!canManageShots.value || selectedArtists.value.length === 0) return
  assigning.value = true
  assignmentError.value = ''
  try {
    let cursor = 0
    for (const item of assignmentPreview.value) {
      const segment = store.orderedShots.slice(cursor, cursor + item.count)
      cursor += item.count
      await Promise.all(segment.map((shot) => store.updateShot(shot.id, {
        assignee_id: item.user.id,
        assignee_name: item.user.name,
        task_status: shot.task_status ?? 'todo',
      })))
    }
    assignmentDialogOpen.value = false
  } catch (err) {
    assignmentError.value = err instanceof Error ? err.message : '任务分配失败'
  } finally {
    assigning.value = false
  }
}

async function confirmReassignShot() {
  if (!reassignDialogShot.value || !canReassignShot(reassignDialogShot.value)) return
  const artist = artists.value.find((item) => item.id === reassignArtistId.value)
  if (!artist) return
  assigning.value = true
  assignmentError.value = ''
  try {
    await store.updateShot(reassignDialogShot.value.id, {
      assignee_id: artist.id,
      assignee_name: artist.name,
      task_status: 'todo',
      review_status: reassignDialogShot.value.review_status === 'approved' ? 'todo' : reassignDialogShot.value.review_status,
    })
    await refreshEditLocks()
    reassignDialogShot.value = null
    reassignArtistId.value = ''
  } catch (err) {
    assignmentError.value = err instanceof Error ? err.message : '重新分配失败'
  } finally {
    assigning.value = false
  }
}

async function handleForceReleaseLock(shot: Shot) {
  const lock = editLockMap.value.get(shot.id)
  if (!lock || !canManageShots.value) return
  const ok = window.confirm(`这个镜头正在由 ${lock.user_name} 编辑。强制释放后，对方当前占用会失效。确认继续吗？`)
  if (!ok) return
  assignmentError.value = ''
  try {
    await collabApi.releaseLock(projectId.value, shot.id, true)
    await refreshEditLocks()
  } catch (err) {
    assignmentError.value = err instanceof Error ? err.message : '强制释放占用失败'
  }
}

function openPreview(shotId: string) {
  const exists = previewShots.value.find((shot) => shot.id === shotId)
  if (!exists) return
  activePreviewShotId.value = shotId
  resetViewerZoom()
  viewerOpen.value = true
}

function closePreview() {
  viewerOpen.value = false
  activePreviewShotId.value = null
  resetViewerZoom()
}

function previewPrev() {
  if (!canPreviewPrev.value) return
  activePreviewShotId.value = previewShots.value[activePreviewIndex.value - 1]?.id ?? null
  resetViewerZoom()
}

function previewNext() {
  if (!canPreviewNext.value) return
  activePreviewShotId.value = previewShots.value[activePreviewIndex.value + 1]?.id ?? null
  resetViewerZoom()
}

function resetViewerZoom() {
  viewerZoom.value = 1
  resetViewerPan()
}

function resetViewerPan() {
  viewerPanX.value = 0
  viewerPanY.value = 0
  viewerDragging.value = false
}

function clampViewerZoom(value: number) {
  return Math.min(4, Math.max(1, value))
}

function handlePreviewWheel(event: WheelEvent) {
  if (activePreviewIsVideo.value) return
  const direction = event.deltaY < 0 ? 1 : -1
  viewerZoom.value = clampViewerZoom(Number((viewerZoom.value + direction * 0.18).toFixed(2)))
  if (viewerZoom.value === 1) resetViewerPan()
}

function startPreviewDrag(event: MouseEvent) {
  if (activePreviewIsVideo.value || event.button !== 0 || viewerZoom.value <= 1) return
  event.preventDefault()
  viewerDragging.value = true
  viewerDragStart.value = {
    x: event.clientX,
    y: event.clientY,
    panX: viewerPanX.value,
    panY: viewerPanY.value,
  }
}

function dragPreview(event: MouseEvent) {
  if (!viewerDragging.value) return
  event.preventDefault()
  viewerPanX.value = viewerDragStart.value.panX + event.clientX - viewerDragStart.value.x
  viewerPanY.value = viewerDragStart.value.panY + event.clientY - viewerDragStart.value.y
}

function stopPreviewDrag() {
  viewerDragging.value = false
}

function handleViewerKeydown(event: KeyboardEvent) {
  if (!viewerOpen.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closePreview()
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    previewPrev()
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    previewNext()
  }
}

function onToggleAssetPanel() {
  showAssets.value = !showAssets.value
}

async function loadCatalogAssets() {
  catalogAssets.value = await assetCatalogApi.listEntities()
}

onMounted(async () => {
  // 先监听侧边栏事件，再加载项目数据；否则从首页跳转后立刻打开资产库时，事件可能会被错过。
  window.addEventListener('toggle-asset-panel', onToggleAssetPanel)
  window.addEventListener('storyboard-task-failed', onTaskFailed)
  await Promise.all([
    store.fetchProject(projectId.value),
    loadCatalogAssets(),
  ])
  await refreshEditLocks()
  lockPollTimer = setInterval(refreshEditLocks, 15000)
})

onBeforeUnmount(() => {
  window.removeEventListener('toggle-asset-panel', onToggleAssetPanel)
  window.removeEventListener('storyboard-task-failed', onTaskFailed)
  window.removeEventListener('keydown', handleViewerKeydown)
  if (lockPollTimer) clearInterval(lockPollTimer)
})

async function handleSyncAssets() {
  if (!canManageShots.value) return
  syncingAssets.value = true
  error.value = ''
  try {
    const result = await assetsApi.sync()
    await store.fetchProject(projectId.value)
    if (result.imported > 0) {
      error.value = `同步完成：导入 ${result.imported} 个资产，匹配到 ${result.matchedEntities.length} 个实体。`
    } else {
      error.value = '未找到新的匹配资产。'
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '同步资产失败'
  } finally {
    syncingAssets.value = false
  }
}

async function doBatchGenerate() {
  const hasResolution = batchResolutionOptions.value.length > 0
  const hasRatio = batchRatioOptions.value.length > 0
  const hasSize = batchSizeOptions.value.length > 0
  const result = await store.batchGenerateImages({
    model: batchGenerateModel.value || undefined,
    imageSize: hasResolution ? batchImageSize.value : undefined,
    aspectRatio: hasRatio ? batchAspectRatio.value : undefined,
    size: hasSize ? batchFixedSize.value : undefined,
  })
  if (result.length > 0 && result[0]?.includes('：')) {
    error.value = `以下镜头提交失败：\n${result.join('\n')}`
  }
}

async function handleBatchGenerate() {
  if (!canManageShots.value) return
  error.value = ''
  const result = store.precheckBatchGenerate()
  if (result.total === 0) {
    error.value = '没有待生成的镜头'
    return
  }
  precheckDialog.value = result
}

async function confirmBatchGenerate() {
  precheckDialog.value = null
  await doBatchGenerate()
}

async function handleAddShot(afterShotId: string | null) {
  if (!canManageShots.value) return
  addingAfter.value = afterShotId
  try {
    await store.addShot(afterShotId, undefined, inheritedAssignment(afterShotId))
  } catch (err) {
    const apiError = err as { response?: { data?: { error?: string; message?: string } } }
    if (apiError.response?.data?.error === 'NO_SHOT_CODE_GAP') {
      customCodeDialog.value = { afterShotId }
      customShotCode.value = suggestCustomShotCode(afterShotId)
      return
    }
    error.value = apiError.response?.data?.message ?? (err instanceof Error ? err.message : '添加失败')
  } finally {
    addingAfter.value = false
  }
}

function suggestCustomShotCode(afterShotId: string | null) {
  const shot = store.shots.find((item) => item.id === afterShotId)
  return shot?.shot_code ? `${shot.shot_code}_1` : '0010_1'
}

async function confirmCustomShotCode() {
  if (!canManageShots.value) return
  if (!customCodeDialog.value || !customShotCode.value.trim()) return
  addingAfter.value = customCodeDialog.value.afterShotId
  try {
    await store.addShot(
      customCodeDialog.value.afterShotId,
      customShotCode.value.trim(),
      inheritedAssignment(customCodeDialog.value.afterShotId)
    )
    customCodeDialog.value = null
    customShotCode.value = ''
  } catch (err) {
    const apiError = err as { response?: { data?: { message?: string } } }
    error.value = apiError.response?.data?.message ?? (err instanceof Error ? err.message : '添加失败')
  } finally {
    addingAfter.value = false
  }
}

async function confirmDelete() {
  if (!canManageShots.value) return
  if (!deletingShot.value) return
  try {
    await store.deleteShot(deletingShot.value)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败'
  } finally {
    deletingShot.value = null
  }
}

async function handleCommitTable(rows: ShotTableRow[]) {
  if (!canManageShots.value) return
  error.value = ''
  try {
    await store.commitShotTable(rows)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '提交失败'
  }
}

async function handleDirectorApprove(shot: Shot) {
  if (!canReviewShots.value) return
  error.value = ''
  if (shot.current_version <= 0) {
    error.value = '这个镜头还没有可审核的版本'
    return
  }
  try {
    await store.approveVersion(shot.id, shot.current_version)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导演确认失败'
  }
}

async function handleRequestChanges(shot: Shot) {
  if (!canReviewShots.value) return
  error.value = ''
  try {
    await store.updateShot(shot.id, {
      approved_version: 0,
      review_status: 'changes_requested',
      task_status: 'doing',
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '退回修改失败'
  }
}
</script>

<style scoped>
.glass-busy-dot {
  position: relative;
  display: inline-flex;
  width: 1.25rem;
  height: 0.875rem;
  overflow: hidden;
  border: 1px solid currentColor;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  box-shadow: inset 0 0 10px rgba(255, 255, 255, 0.16);
}

.glass-busy-dot span {
  position: absolute;
  inset: -40% auto -40% -45%;
  width: 70%;
  background: linear-gradient(90deg, transparent, currentColor, transparent);
  opacity: 0.7;
  animation: glass-sweep 1.15s ease-in-out infinite;
}

@keyframes glass-sweep {
  from {
    transform: translateX(0) skewX(-18deg);
  }
  to {
    transform: translateX(210%) skewX(-18deg);
  }
}
</style>
