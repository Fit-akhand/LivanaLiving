import { Info } from 'lucide-react'
import { useAuthStore } from '../../store/authStore'

export function DemoBanner() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  if (!user?.isDemo) return null

  return (
    <div className="flex items-center justify-center gap-x-3 border-b border-line bg-brand-soft px-3 py-1.5 text-center text-xs text-ink-800 sm:flex-wrap sm:px-4 sm:py-2">
      <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-brand">
        <Info size={14} /> Live demo
      </span>
      <span className="min-w-0 truncate sm:hidden">Made-up data, nothing is real.</span>
      <span className="hidden sm:inline">
        You are exploring sample data as a guest <strong className="capitalize">{String(user.role).replace('_', ' ').toLowerCase()}</strong>. Feel free to try adding rooms, residents, payments and complaints — external messages and account settings stay off.
      </span>
      <button type="button" onClick={logout} className="shrink-0 font-semibold text-brand underline-offset-4 hover:underline">
        Exit demo
      </button>
    </div>
  )
}
