import client from './client'
import type { AuthUser, UserRole } from '@/types'

export const authApi = {
  me: () =>
    client.get<{ user: AuthUser | null; dev_bypass: boolean }>('/auth/me').then((res) => res.data),

  login: (username: string, password: string) =>
    client.post<{ user: AuthUser; token: string; expires_at: string }>('/auth/login', { username, password }).then((res) => res.data),

  logout: () =>
    client.post<{ ok: boolean }>('/auth/logout').then((res) => res.data),

  listUsers: () =>
    client.get<{ users: AuthUser[] }>('/users').then((res) => res.data.users),

  createUser: (data: {
    name: string
    username: string
    password: string
    role: UserRole
    active?: boolean
  }) =>
    client.post<{ user: AuthUser }>('/users', data).then((res) => res.data.user),

  updateUser: (id: string, data: {
    name?: string
    username?: string
    password?: string
    role?: UserRole
    active?: boolean
  }) =>
    client.patch<{ user: AuthUser }>(`/users/${id}`, data).then((res) => res.data.user),
}
