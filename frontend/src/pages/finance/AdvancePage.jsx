import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { advanceApi } from '../../services/apis'
import { Button, EmptyState, ErrorState, PageHeader, StatCard, TableSkeleton } from '../../components/ui'
import { AdvanceList, canTakeAdvances } from '../../components/money/Advances'
import { AdvanceForm } from '../../components/money/AdvanceForm'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { asArray } from '../../utils/collections'
import { formatINR } from '../../utils/format'

export function AdvancePage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [open, setOpen] = useState(false)
  const params = propertyId ? { propertyId } : {}
  const query = useQuery({ queryKey: ['advances', params], queryFn: () => advanceApi.list(params) })
  const advances = asArray(query.data?.advances)

  return (
    <div>
      <PageHeader
        title="Advance rent"
        description="Rent that residents paid early. It pays their coming months by itself."
        actions={canTakeAdvances(user) ? <Button onClick={() => setOpen(true)}>Take advance</Button> : null}
      />
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data ? (
        <div className="grid max-w-3xl gap-4">
          <StatCard label="Held now" value={formatINR(query.data.balance)} hint="Received and not yet used or returned" />
          {advances.length ? <AdvanceList advances={advances} showResident /> : <EmptyState title="No advance taken yet" description="Rent that residents pay early will be listed here." />}
        </div>
      ) : null}
      <AdvanceForm open={open} onClose={() => setOpen(false)} propertyId={propertyId} />
    </div>
  )
}
