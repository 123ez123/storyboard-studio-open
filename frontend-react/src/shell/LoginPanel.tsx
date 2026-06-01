import { useMutation } from '@tanstack/react-query'
import { LogIn, UserRound } from 'lucide-react'
import { useState } from 'react'
import { login } from '../api/collab'
import { useSessionStore } from '../stores/sessionStore'
import type { User } from '../api/types'

const roleLabels: Record<User['role'], string> = {
  director: '导演',
  artist: '制作员',
  admin: '管理员',
}

export function LoginPanel() {
  const { user, setUser, clearUser } = useSessionStore()
  const [name, setName] = useState('导演')
  const [role, setRole] = useState<User['role']>('director')
  const mutation = useMutation({
    mutationFn: () => login(name.trim(), role),
    onSuccess: setUser,
  })

  if (user) {
    return (
      <header className="topbar">
        <div>
          <strong>Storyboard Studio V2</strong>
          <span className="muted">内网协同制作台</span>
        </div>
        <div className="user-pill">
          <UserRound size={16} />
          <span>{user.name}</span>
          <span className="role-badge">{roleLabels[user.role]}</span>
          <button className="ghost-button" onClick={clearUser}>切换</button>
        </div>
      </header>
    )
  }

  return (
    <header className="topbar">
      <div>
        <strong>Storyboard Studio V2</strong>
        <span className="muted">先选择本地身份</span>
      </div>
      <div className="login-row">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="姓名" />
        <select value={role} onChange={(event) => setRole(event.target.value as User['role'])}>
          <option value="director">导演</option>
          <option value="artist">制作员</option>
          <option value="admin">管理员</option>
        </select>
        <button className="primary-button" disabled={!name.trim() || mutation.isPending} onClick={() => mutation.mutate()}>
          <LogIn size={16} />
          {mutation.isPending ? '进入中' : '进入'}
        </button>
      </div>
    </header>
  )
}
