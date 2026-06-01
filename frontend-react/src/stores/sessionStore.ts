import { create } from 'zustand'
import type { User } from '../api/types'

interface SessionState {
  user: User | null
  setUser: (user: User) => void
  clearUser: () => void
}

function loadUser(): User | null {
  const raw = localStorage.getItem('storyboard_user')
  if (!raw) return null
  try {
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

export const useSessionStore = create<SessionState>((set) => ({
  user: loadUser(),
  setUser: (user) => {
    localStorage.setItem('storyboard_user', JSON.stringify(user))
    localStorage.setItem('storyboard_user_id', user.id)
    set({ user })
  },
  clearUser: () => {
    localStorage.removeItem('storyboard_user')
    localStorage.removeItem('storyboard_user_id')
    set({ user: null })
  },
}))
