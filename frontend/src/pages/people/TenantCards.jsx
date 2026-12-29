import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BedDouble, MessageCircle, Phone } from 'lucide-react'
import { kycApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, StatusBadge, TableSkeleton } from '../../components/ui'
import { formatDate, formatINR, nameOf } from '../../utils/format'
import { useKept } from '../../utils/useKept'

const PAGE = 24
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

function Photo({ tenant }) {
  const [broken, setBroken] = useState(false)
  if (tenant.photoId && !broken) {
    return <img src={kycApi.fileUrl(tenant._id, tenant.photoId)} alt={`Photo of ${tenant.name}`} loading="lazy" onError={() => setBroken(true)} className="h-20 w-20 shrink-0 rounded-2xl border border-line object-cover" />
  }
  return <span aria-hidden="true" className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-line bg-brand-soft font-display text-2xl font-semibold text-brand">{initials(tenant.name)}</span>
}

function Detail({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">{label}</dt>
      <dd className="truncate text-sm text-ink-950">{children}</dd>
    </div>
  )
}

function TenantCard({ tenant: t }) {
  const digits = String(t.phone || '').replace(/\D/g, '')
  const whatsapp = digits.length === 10 ? `91${digits}` : digits
  const room = t.stay ? `Room ${t.stay.roomNumber ?? '—'} · Bed ${t.stay.bedNumber ?? '—'}` : 'No bed given'
  const deposit = t.deposit
    ? t.deposit.settled ? 'Settled' : t.deposit.received < t.deposit.agreed ? `${formatINR(t.deposit.received)} of ${formatINR(t.deposit.agreed)}` : formatINR(t.deposit.received)
    : 'Not recorded'

  return (
    <Card className="flex flex-col transition hover:-translate-y-0.5 hover:shadow-lg">
      <Link to={`/tenants/${t._id}`} aria-label={`Open ${t.name}`} className="grid flex-1 content-start gap-4 p-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand/30">
        <div className="flex gap-3">
          <Photo tenant={t} />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-lg text-ink-950">{t.name}</h3>
            <p className="truncate text-sm text-ink-600">{t.phone}</p>
            <p className="truncate text-sm text-ink-600">{nameOf(t.property)}</p>
            <div className="mt-1"><StatusBadge status={t.status} /></div>
          </div>
        </div>
        {t.stay !== undefined && t.status !== 'LEFT' ? <p className="flex items-center gap-2 text-sm font-semibold text-ink-950"><BedDouble size={16} className="text-brand" /> {room}</p> : null}
        <dl className="grid grid-cols-2 gap-3">
          {t.rent !== undefined ? <Detail label="Monthly rent">{t.rent ? <>{formatINR(t.rent.monthly)} <span className="text-xs text-ink-500">· day {t.rent.dueDay}</span></> : 'Not set'}</Detail> : null}
          {t.pending !== undefined ? <Detail label="Pending">{t.pending.amount ? <strong className={t.pending.overdue ? 'text-danger' : 'text-warning'}>{formatINR(t.pending.amount)}{t.pending.overdue ? ' overdue' : ''}{t.pending.security ? <span className="block truncate text-xs font-normal text-ink-600">incl. {formatINR(t.pending.security)} security</span> : null}</strong> : <span className="text-success">Nothing due</span>}</Detail> : null}
          {t.deposit !== undefined ? <Detail label="Deposit">{deposit}</Detail> : null}
          <Detail label="Moved in">{formatDate(t.moveInDate)}</Detail>
          {t.expectedMoveOutDate ? <Detail label={t.status === 'LEFT' ? 'Planned move-out' : 'Moving out'}>{formatDate(t.expectedMoveOutDate)}</Detail> : null}
          {t.agreementEndDate ? <Detail label="Agreement ends">{formatDate(t.agreementEndDate)}</Detail> : null}
        </dl>
      </Link>
      {digits.length >= 10 ? (
        <div className="flex gap-2 border-t border-line p-3">
          <a href={`tel:${t.phone}`} className="flex-1"><Button type="button" size="sm" variant="secondary" className="w-full"><Phone size={14} /> Call</Button></a>
          <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="flex-1"><Button type="button" size="sm" variant="secondary" className="w-full"><MessageCircle size={14} /> WhatsApp</Button></a>
        </div>
      ) : null}
    </Card>
  )
}

export function TenantCards({ query, rows, emptyAction }) {
  const [shown, setShown] = useKept('shown', PAGE)
  if (query.isLoading) return <TableSkeleton rows={6} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  if (!rows.length) return <EmptyState title="No tenants found" description="Residents appear here when they move in from a booking." action={emptyAction} />

  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-600" role="status">{rows.length} tenant{rows.length === 1 ? '' : 's'}</p>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-4">
        {rows.slice(0, shown).map((t) => <li key={t._id} className="grid"><TenantCard tenant={t} /></li>)}
      </ul>
      {rows.length > shown ? <div className="flex justify-center"><Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>Show more ({rows.length - shown} left)</Button></div> : null}
    </div>
  )
}
