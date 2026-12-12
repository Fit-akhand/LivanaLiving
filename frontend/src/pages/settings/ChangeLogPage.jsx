import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { changeLogApi } from '../../services/apis'
import { PageHeader, Select } from '../../components/ui'
import { formatDateTime } from '../../utils/format'

const AREAS = { '': 'Everything', RESIDENT: 'Residents', ROOM: 'Rooms', RENT: 'Rent', SECURITY: 'Security deposit' }
const LABELS = {
  name: 'Name', phone: 'Mobile', email: 'Email', gender: 'Gender', address: 'Address', monthlyRent: 'Monthly rent', dueDay: 'Due day',
  roomNumber: 'Room number', floor: 'Floor', type: 'Type', capacity: 'Capacity', status: 'Status',
  rentAdjusted: 'Taken for rent', forfeited: 'Forfeited', refundAmount: 'Refundable',
}
const show = (v) => (v === null || v === undefined || v === '' ? 'empty' : String(v))

// The owner's list of who changed what. Newest first.
export function ChangeLogPage() {
  const [area, setArea] = useState('')
  const query = useQuery({ queryKey: ['change-log', area], queryFn: () => changeLogApi.list({ ...(area ? { area } : {}), limit: 100 }) })
  const rows = Array.isArray(query.data) ? query.data : []

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Change log" description="Who changed what, newest first." />
      <div className="mb-4 max-w-xs">
        <Select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Show">
          {Object.entries(AREAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>
      {query.isError ? <p className="text-sm text-danger">{query.error.message}</p> : null}
      {query.isLoading ? <p className="text-sm text-ink-500">Loading…</p> : null}
      {query.data && !rows.length ? <p className="text-sm text-ink-500">Nothing has been changed yet.</p> : null}
      <ul className="divide-y divide-line">
        {rows.map((c) => (
          <li key={c._id} className="py-3 text-sm">
            <p className="font-medium text-ink-950">{c.action}{c.subject ? ` · ${c.subject}` : ''}</p>
            <p className="text-xs text-ink-500">{c.byName || 'Someone'} · {formatDateTime(c.createdAt)}{c.property?.name ? ` · ${c.property.name}` : ''}</p>
            <ul className="mt-1 grid gap-0.5 text-ink-700">
              {c.fields.map((f) => <li key={f.field}>{LABELS[f.field] || f.field}: {c.area === 'SECURITY' ? `₹${Number(f.to).toLocaleString('en-IN')}` : `${show(f.from)} → ${show(f.to)}`}</li>)}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}
