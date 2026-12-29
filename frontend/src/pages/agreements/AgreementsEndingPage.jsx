import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { agreementApi } from '../../services/apis'
import { RenewModal } from '../../components/docs/RenewModal'
import { ExtensionRequest } from '../../components/docs/ExtensionRequest'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, StatCard, TableSkeleton, Tabs } from '../../components/ui'
import { usePropertyStore } from '../../store/propertyStore'
import { formatDate, nameOf } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { useKept } from '../../utils/useKept'

const GROUPS = { NEXT_MONTH: 'Ending next month', THIS_MONTH: 'Ending this month', ENDED: 'Already ended' }

export function AgreementsEndingPage() {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [tab, setTab] = useKept('tab', 'NEXT_MONTH')
  const [renewing, setRenewing] = useState(null)
  const query = useQuery({ queryKey: ['agreements-ending', propertyId], queryFn: () => agreementApi.ending(propertyId ? { propertyId } : {}) })
  const counts = query.data?.counts || {}
  const rows = asArray(query.data?.items).filter((i) => i.group === tab)

  return (
    <div>
      <PageHeader title="Agreements ending" description="Residents whose agreement ends soon, or has ended without being renewed." />
      {asArray(query.data?.requests).length ? (
        <section className="mb-5 grid gap-3" aria-label="Asked to extend">
          <h2 className="font-display text-xl text-ink-950">Asked to extend ({query.data.requests.length})</h2>
          {query.data.requests.map((r) => (
            <Card key={r.tenant._id} className="grid gap-3 border-brand p-4">
              <div>
                <p className="font-semibold text-ink-950"><Link className="hover:text-brand" to={`/tenants/${r.tenant._id}?tab=kyc`}>{r.tenant.name}</Link> <span className="font-normal text-ink-600">· {r.tenant.phone}</span></p>
                <p className="text-sm text-ink-600">{nameOf(r.property)}{r.endDay ? ` · agreement end ${formatDate(r.endDay)}` : ''}</p>
              </div>
              <ExtensionRequest tenantId={r.tenant._id} tenantName={r.tenant.name} months={r.months} note={r.note} askedAt={r.askedAt} />
            </Card>
          ))}
        </section>
      ) : null}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="Ending next month" value={counts.nextMonth ?? '—'} />
        <StatCard label="Ending this month" value={counts.thisMonth ?? '—'} />
        <StatCard label="Already ended" value={counts.ended ?? '—'} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={Object.entries(GROUPS).map(([id, label]) => ({ id, label }))} />
      <div className="mt-4 grid gap-3">
        {query.isLoading ? <TableSkeleton rows={3} /> : null}
        {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
        {rows.map((item) => (
          <Card key={item.tenant._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-semibold text-ink-950"><Link className="hover:text-brand" to={`/tenants/${item.tenant._id}`}>{item.tenant.name}</Link> <span className="font-normal text-ink-600">· {item.tenant.phone}</span></p>
              <p className="text-sm text-ink-600">{nameOf(item.property)} · {tab === 'ENDED' ? 'ended' : 'ends'} {formatDate(item.endDay)}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {item.leavingOn ? <Badge tone="warning">Leaving {formatDate(item.leavingOn)}</Badge> : null}
                {item.toldOn ? <Badge tone="success">Reminded {formatDate(item.toldOn)}</Badge> : <Badge>Not reminded yet</Badge>}
              </div>
            </div>
            {!item.leavingOn ? <Button size="sm" onClick={() => setRenewing(item.tenant)}>Renew agreement</Button> : null}
          </Card>
        ))}
        {query.data && !rows.length ? <EmptyState title="No one here" description={`No agreements in “${GROUPS[tab]}”.`} /> : null}
      </div>
      <RenewModal open={Boolean(renewing)} tenantId={renewing?._id} tenantName={renewing?.name} initialMonths={asArray(query.data?.requests).find((r) => r.tenant._id === renewing?._id)?.months} onClose={() => setRenewing(null)} />
      {counts.noDate ? <p className="mt-4 text-sm text-ink-600">{counts.noDate} current {counts.noDate === 1 ? 'resident has' : 'residents have'} no agreement date yet, so they are not counted. Signing an agreement adds it.</p> : null}
    </div>
  )
}
