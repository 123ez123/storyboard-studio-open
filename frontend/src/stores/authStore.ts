import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { authApi } from '@/api/auth'
import type { AuthUser } from '@/types'

const TOKEN_KEY = 'storyboard_auth_token'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null)
  const token = ref(localStorage.getItem(TOKEN_KEY) ?? '')
  const devBypass = ref(false)
  const loading = ref(false)
  const initialized = ref(false)

  const isLoggedIn = computed(() => !!user.value)
  const isAdmin = computed(() => user.value?.role === 'admin')
  const isDirector = computed(() => user.value?.role === 'director')
  const isAssetArtist = computed(() => user.value?.role === 'asset_artist')
  const isReadOnlyViewer = computed(() => user.value?.role === 'producer' || user.value?.role === 'boss')
  const canReviewShots = computed(() => isAdmin.value || isDirector.value)
  const canManageShots = computed(() => isAdmin.value)
  const canManageAssets = computed(() => isAdmin.value || isAssetArtist.value)
  const canAccessArtWorkflow = computed(() => canManageAssets.value || canReviewShots.value)

  function saveToken(nextToken: string) {
    token.value = nextToken
    if (nextToken) {
      localStorage.setItem(TOKEN_KEY, nextToken)
    } else {
      localStorage.removeItem(TOKEN_KEY)
    }
  }

  async function fetchMe() {
    loading.value = true
    try {
      const data = await authApi.me()
      user.value = data.user
      devBypass.value = data.dev_bypass
      initialized.value = true
      return data.user
    } catch {
      user.value = null
      initialized.value = true
      return null
    } finally {
      loading.value = false
    }
  }

  async function login(username: string, password: string) {
    const data = await authApi.login(username, password)
    saveToken(data.token)
    user.value = data.user
    initialized.value = true
    return data.user
  }

  async function logout() {
    try {
      await authApi.logout()
    } finally {
      saveToken('')
      user.value = null
      initialized.value = false
    }
  }

  return {
    user,
    token,
    devBypass,
    loading,
    initialized,
    isLoggedIn,
    isAdmin,
    isDirector,
    isAssetArtist,
    isReadOnlyViewer,
    canReviewShots,
    canManageShots,
    canManageAssets,
    canAccessArtWorkflow,
    fetchMe,
    login,
    logout,
  }
})
