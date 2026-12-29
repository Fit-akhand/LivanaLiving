import { useLocation } from 'react-router-dom'
import { Eye, PauseCircle } from 'lucide-react'
import { BRAND } from '../../config/brand'
import { useAuthStore } from '../../store/authStore'
import { useAppStatus } from '../../utils/appStatus'
import { Button } from './index'

// Paused: nobody gets in but the admin. The sign-in page stays open, so that the admin can.
export function PauseGate({ children }) {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const { pathname } = useLocation()
  const mode = useAppStatus()?.mode
  if (mode !== 'PAUSED' || user?.role === 'PLATFORM_ADMIN' || (!user && pathname === '/login')) return children
  return (
    <main className="grid min-h-[100dvh] place-items-center px-6 py-10">
      <div className="w-full max-w-sm text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-brand-soft text-brand"><PauseCircle size={30} aria-hidden="true" /></span>
        <p className="mt-5 text-sm text-ink-600">{BRAND.name}</p>
        <h1 className="mt-1 font-display text-3xl text-ink-950">The service is paused</h1>
        <p className="mt-3 text-ink-600">Please try again later. Nothing you saved is lost.</p>
        {user ? <Button className="mt-6" variant="secondary" onClick={logout}>Sign out</Button> : null}
      </div>
    </main>
  )
}

export function ViewOnlyBar() {
  if (useAppStatus()?.mode !== 'VIEW') return null
  return <div role="status" className="no-print flex items-center justify-center gap-2 border-b border-gold/50 bg-gold-soft px-4 py-2 text-center text-sm text-ink-950"><Eye size={16} className="shrink-0" aria-hidden="true" />View only for now. You can see everything, but nothing can be changed.</div>
}
