import { Outlet } from 'react-router-dom'
import { LoginPanel } from './LoginPanel'

export function AppShell() {
  return (
    <div className="app-shell">
      <LoginPanel />
      <Outlet />
    </div>
  )
}
