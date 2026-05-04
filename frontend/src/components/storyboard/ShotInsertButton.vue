<template>
  <!-- 格之间的插入按钮 -->
  <div class="flex justify-center items-center py-1 group/insert">
    <button
      class="w-7 h-7 rounded-full border-2 border-dashed border-surface-3 flex items-center justify-center
             text-ink-muted hover:border-brand-500 hover:text-brand-500 hover:bg-brand-50
             transition-all duration-150 opacity-0 group-hover/insert:opacity-100"
      :disabled="loading"
      @click="$emit('insert')"
      title="在此处插入镜头"
    >
      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 4v16m-8-8h16" />
      </svg>
    </button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ loading?: boolean }>()
defineEmits<{ insert: [] }>()
</script>
