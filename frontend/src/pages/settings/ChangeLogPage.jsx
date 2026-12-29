import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { changeLogApi, propertyApi } from '../../services/apis'
import { Card, EmptyState, ErrorState, FilterPills, PageHeader, Select, TableSkeleton, Tabs } from '../../components/ui'
import { formatDateTime } from '../../utils/format'
import { useKept } from '../../utils/useKept'

// The filters match the server's groups. "Everything" is no filter.
const FILTERS = [
  { value: '', label: 'Everything' },
  { value: 'RESIDENTS', label: 'Residents' },
  { value: 'RENT', label: 'Rent' },
  { value: 'PRICES', label: 'Prices' },
  { value: 'PAYMENT_DETAILS', label: 'Payment details' },
  { value: 'ACCESS', label: 'Maintenance access' },
  { value: 'SALARY', label: 'Employees & salary' },
]
const BADGES = {
  TENANT: 'Resident', ROOM: 'Room', RENT: 'Rent', SECURITY: 'Security', PRICE: 'Price',
  PAYMENT_DETAILS: 'Payment details', ACCESS: 'Maintenance access', SALARY: 'Employees & salary', OTHER: 'Other',
}
const LABELS = {
  name: 'Name', phone: 'Mobile', email: 'Email', gender: 'Gender', address: 'Address', monthlyRent: 'Monthly rent', dueDay: 'Due day',
  roomNumber: 'Room number', floor: 'Floor', type: 'Type', capacity: 'Capacity', status: 'Status',
  rentAdjusted: 'Adjusted against rent', forfeited: 'Forfeited', refundAmount: 'Refunded',
}
const MONEY = new Set(['monthlyRent', 'rentAdjusted', 'forfeited', 'refundAmount'])
const show = (field, v) => (v === null || v === undefined || v === '' ? 'empty' : MONEY.has(field) ? `₹${Math.round(Number(v)).toLocaleString('en-IN')}` : String(v))

// Failures on the server in the last 30 days. The person saw the code; the owner finds it here.
function Problems() {
  const query = useQuery({ queryKey: ['problems'], queryFn: changeLogApi.problems })
  const rows = Array.isArray(query.data) ? query.data : []
  if (query.isLoading) return <TableSkeleton rows={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />
  if (!rows.length) return <EmptyState title="No problems" description="When something goes wrong, the person sees a 6-letter code. It is listed here for 30 days." />
  return (
    <>
      <p className="mb-3 text-sm text-ink-600">Kept for 30 days. Send the code to whoever looks after the app. Phone numbers, e-mails and links are removed.</p>
      <Card className="divide-y divide-line">
        {rows.map((p) => (
          <div key={p._id} className="grid gap-1 p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <p className="font-mono text-base font-semibold tracking-wider text-ink-950">{p.code}</p>
              <p className="shrink-0 text-xs text-ink-600">{formatDateTime(p.createdAt)}</p>
            </div>
            <p className="break-words text-ink-800">{p.message}</p>
            <p className="break-all text-xs text-ink-600">{p.method} {p.path} · {p.role ? p.role.replaceAll('_', ' ').toLowerCase() : 'not signed in'}</p>
          </div>
        ))}
      </Card>
    </>
  )
}

// The owner's record of who changed what. Newest first.
export function ChangeLogPage() {
  const [tab, setTab] = useKept('tab', 'changes')
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Change log" description="Who changed what, newest first." />
      <div className="mb-4"><Tabs tabs={[{ id: 'changes', label: 'Changes' }, { id: 'problems', label: 'Problems in the app' }]} value={tab} onChange={setTab} /></div>
      {tab === 'changes' ? <Changes /> : <Problems />}
    </div>
  )
}

function Changes() {
  const [area, setArea] = useState('')
  const [propertyId, setPropertyId] = useState('')
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const query = useQuery({
    queryKey: ['change-log', area, propertyId],
    queryFn: () => changeLogApi.list({ ...(area ? { area } : {}), ...(propertyId ? { propertyId } : {}), limit: 200 }),
  })
  const rows = Array.isArray(query.data) ? query.data : []
  const propertyList = Array.isArray(properties.data) ? properties.data : []

  return (
    <div>
      <div className="mb-4 grid gap-3">
        <FilterPills label="Show" options={FILTERS} value={area} onChange={setArea} />
        {propertyList.length > 1 ? (
          <Select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} aria-label="Property" className="sm:max-w-xs">
            <option value="">All properties</option>
            {propertyList.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </Select>
        ) : null}
      </div>
      {query.isError ? <ErrorState message={query.error.message} onRetry={() => query.refetch()} /> : null}
      {query.isLoading ? <TableSkeleton rows={6} /> : null}
      {query.isSuccess && !rows.length ? <EmptyState title="Nothing here yet" description="Changes will show here as soon as someone makes one." /> : null}
      {rows.length ? (
        <Card className="divide-y divide-line">
          {rows.map((c) => (
            <div key={c._id} className="grid gap-1 p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 font-medium text-ink-950">{c.action}</p>
                <span className="shrink-0 rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-medium text-ink-700">{BADGES[c.area] || c.area}</span>
              </div>
              <p className="text-xs text-ink-500">
                {[c.property?.name, c.room ? `Room ${c.room}` : null, c.byName || 'Someone', formatDateTime(c.createdAt)].filter(Boolean).join(' · ')}
              </p>
              {c.fields?.length ? (
                <ul className="mt-1 grid gap-0.5 text-ink-700">
                  {c.fields.map((f) => (
                    <li key={f.field}>{LABELS[f.field] || f.field}: {c.area === 'SECURITY' ? show(f.field, f.to) : `${show(f.field, f.from)} → ${show(f.field, f.to)}`}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </Card>
      ) : null}
    </div>
  )
}
