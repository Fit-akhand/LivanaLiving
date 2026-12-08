// Rent paid early, as the owner and managers see it: take it, see how it was used, change it, give it back.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { advanceApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, TableSkeleton } from '../ui'
import { AdvanceCard } from './AdvanceCard'
import { AdvanceForm } from './AdvanceForm'
import { useAuthStore } from '../../store/authStore'
import { can, isOwnerRole } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { asArray } from '../../utils/collections'
import { formatINR } from '../../utils/format'

export const canSeeAdvances = (user) => Boolean(user) && (isOwnerRole(user.role) || user.role === ROLES.PROPERTY_MANAGER) && can(user, PERMISSIONS.VIEW_PAYMENTS)
export const canTakeAdvances = (user) => canSeeAdvances(user) && can(user, PERMISSIONS.VERIFY_PAYMENTS)

// The older names, kept so other screens keep working.
export { AdvanceForm as TakeAdvanceModal }

export function AdvanceList({ advances, showResident }) {
  return <div className="grid gap-3">{advances.map((a) => <AdvanceCard key={a._id} advance={a} showResident={showResident} />)}</div>
}

// The "Advance" tab on one resident's page.
export function AdvancePanel({ tenant }) {
  const user = useAuthStore((s) => s.user)
  const [open, setOpen] = useState(false)
  const query = useQuery({ queryKey: ['advances', { tenantId: tenant._id }], queryFn: () => advanceApi.list({ tenantId: tenant._id }) })
  if (query.isLoading) return <TableSkeleton rows={3} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const advances = asArray(query.data?.advances)

  return (
    <div className="grid max-w-2xl gap-3">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-sm text-ink-600">Advance with us now</p>
          <p className="font-display text-3xl text-ink-950">{formatINR(query.data?.balance)}</p>
        </div>
        {tenant.status !== 'LEFT' && canTakeAdvances(user) ? <Button onClick={() => setOpen(true)}>Take advance</Button> : null}
      </Card>
      {tenant.status === 'LEFT' && query.data?.balance ? <p className="text-sm text-warning">This resident has moved out. Give the remaining advance back.</p> : null}
      {advances.length ? <AdvanceList advances={advances} /> : <EmptyState title="No advance taken" description="Rent this resident pays early will show here." />}
      <AdvanceForm open={open} onClose={() => setOpen(false)} tenant={tenant} />
    </div>
  )
}
