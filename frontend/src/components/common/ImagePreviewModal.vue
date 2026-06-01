<template>
  <Teleport to="body">
    <div
      v-if="imageUrl"
      class="fixed inset-0 z-[160] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      @click.self="$emit('close')"
    >
      <div class="flex max-h-full w-full max-w-6xl flex-col gap-3">
        <div class="flex items-center justify-between gap-3 text-white">
          <p class="min-w-0 truncate text-sm font-medium">{{ title || '图片预览' }}</p>
          <button
            class="rounded-full bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20"
            title="关闭预览"
            @click="$emit('close')"
          >
            关闭
          </button>
        </div>
        <div class="flex min-h-0 items-center justify-center rounded-lg bg-black/40 p-2">
          <img
            :src="imageUrl"
            :alt="title || '图片预览'"
            class="max-h-[82vh] max-w-full object-contain"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
defineProps<{
  imageUrl: string
  title?: string
}>()

defineEmits<{
  close: []
}>()
</script>
