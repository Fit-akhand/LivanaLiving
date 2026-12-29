import { BRAND } from '../config/brand'
import { Navigate, Outlet, useLocation, Link } from 'react-router-dom'

import { useAuthStore } from '../store/authStore'
import { can, hasRole, homePath } from '../config/authz'
import { ROLES } from '../config/permissions'
import { Button, Card } from '../components/ui'

export function PublicOnly() {
  const user = useAuthStore((s) => s.user)

  if (user) {
    return <Navigate to={homePath(user.role)} replace />
  }

  return <Outlet />
}

export function ProtectedRoute() {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  const location = useLocation()

  if (status === 'loading' || status === 'idle') {
    return <Boot />
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return <Outlet />
}

export function StaffAppGate() {
  const user = useAuthStore((s) => s.user)

  // Residents, accountants and the admin have pages of their own.
  if ([ROLES.TENANT, ROLES.ACCOUNTANT, ROLES.PLATFORM_ADMIN].includes(user?.role)) {
    return <Navigate to={homePath(user.role)} replace />
  }

  return <Outlet />
}

export function AppGate({ role }) {
  const user = useAuthStore((s) => s.user)

  if (user?.role !== role) {
    return <Navigate to={homePath(user?.role)} replace />
  }

  return <Outlet />
}

export function OnlyFor({ role, other, children }) {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  if (status === 'loading' || status === 'idle') return <Boot />
  return user?.role === role ? children : other
}

export function RoleRoute({ roles, permission }) {
  const user = useAuthStore((s) => s.user)

  const allowed = roles ? hasRole(user, ...roles) : true
  const permitted = permission ? can(user, permission) : true

  if (!allowed || !permitted) {
    return (
      <div className="min-h-[calc(100vh-2rem)] bg-transparent px-4 py-8 sm:px-6 lg:px-8">
        <div className="mx-auto flex min-h-[70vh] max-w-xl items-center justify-center">
          <Card className="w-full overflow-hidden border border-line bg-card p-0 shadow-[0_20px_60px_rgba(17,24,39,0.07)]">
            {/* Top accent */}
            <div className="h-1 w-full bg-brand" />

            <div className="p-8 text-center sm:p-10">
              {/* Icon */}
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-soft ring-1 ring-brand/20">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className="h-7 w-7 text-brand"
                  aria-hidden="true"
                >
                  <path
                    d="M12 8.5v4.25"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                  <path
                    d="M12 16.25h.01"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M10.45 4.95 2.95 17.5a2 2 0 0 0 1.72 3h14.66a2 2 0 0 0 1.72-3L13.55 4.95a1.8 1.8 0 0 0-3.1 0Z"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              {/* Heading */}
              <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">
                Access control
              </p>

              <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-0.025em] text-ink-950 sm:text-[34px]">
                Access restricted
              </h1>

              <p className="mx-auto mt-3 max-w-md text-[14px] leading-6 text-ink-600">
                You don’t have permission to access this module for your
                current role or assignment.
              </p>

              {/* Divider */}
              <div className="mx-auto mt-7 h-px w-full max-w-sm bg-line" />

              {/* Action */}
              <Link to={homePath(user?.role)} className="inline-block">
                <Button className="mt-7 min-w-[132px] bg-brand px-5 text-white shadow-[0_8px_20px_rgba(58,98,216,0.2)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-dark hover:shadow-[0_10px_24px_rgba(30,58,138,0.26)]">
                  Go back
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </div>
    )
  }

  return <Outlet />
}

function Boot() {
  return (
    <div className="grid min-h-screen place-items-center bg-transparent px-6">
      <div className="w-full max-w-sm text-center">
        {/* Brand mark */}
        <div className="mx-auto flex h-[84px] w-[84px] items-center justify-center rounded-[24px] border border-line bg-card shadow-[var(--ll-shadow)]">
          <img src="/livana-mark-sm.png" alt="" className="h-14 w-14 object-contain" />
        </div>

        {/* Brand */}
        <p className="mt-6 font-display text-2xl font-semibold text-ink-950">{BRAND.name}</p>

        <p className="mt-2 text-sm text-ink-400">
          Preparing your workspace
        </p>

        {/* Loading indicator */}
        <div
          className="mx-auto mt-6 h-1 w-28 overflow-hidden rounded-full bg-brand/15"
          aria-hidden="true"
        >
          <div className="h-full w-1/2 animate-pulse rounded-full bg-brand" />
        </div>

        <p className="mt-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ink-400">
          Please wait
        </p>
      </div>
    </div>
  )
}