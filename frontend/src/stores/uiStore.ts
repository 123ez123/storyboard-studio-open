import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useUIStore = defineStore('ui', () => {
  const promptsVisible = ref(true)
  const sidebarOpen = ref(false)

  function togglePrompts() {
    promptsVisible.value = !promptsVisible.value
  }

  return { promptsVisible, sidebarOpen, togglePrompts }
})
