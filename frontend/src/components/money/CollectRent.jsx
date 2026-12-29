import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Button, Input } from '../ui'
import { Modal } from '../modals/Modal'
import { AdvanceQuick } from './AdvanceQuick'
import { Empty, Line } from '../dashboard/parts'
import { usePropertyStore } from '../../store/propertyStore'
import { formatINR } from '../../utils/format'
import { monthLabel } from '../../utils/dates'
import { asArray } from '../../utils/collections'
import { DueActions } from './DueActions'
import { PayPanel } from './PayPanel'
import { CollectSecurityForm } from './CollectSecurity'
import { UtrCheck } from './UtrCheck'
import { StepBar } from '../ui/StepBar'

// Take rent at the desk in three taps: who, how much, save.
export function CollectRent({ open, onClose }) {
  const qc = useQueryClient()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [search, setSearch] = useState('')
  const [due, setDue] = useState(null)
  const [advance, setAdvance] = useState(false)
  const [action, setAction] = useState(null)
  const [security, setSecurity] = useState(null)
  const [limit, setLimit] = useState(40)
  const query = useQuery({
    queryKey: ['collectable', propertyId],
    queryFn: () => paymentApi.collectable(propertyId ? { propertyId } : {}),
    enabled: open,
    refetchOnMount: 'always',
  })
  if (!open) return null
  const q = search.trim().toLowerCase()
  const rows = asArray(query.data?.dues).filter(
    (d) => !q || [d.name, d.phone, d.place, d.property].join(' ').toLowerCase().includes(q)
  )
  const close = () => {
    setAction(null)
    setDue(null)
    setSecurity(null)
    setAdvance(false)
    setSearch('')
    onClose()
  }
  const done = (keepOpen) => {
    ;['collectable', 'dashboard', 'payments', 'rent-dues', 'tenants', 'report', 'deposit', 'deposits', 'pending', 'room-map'].forEach((key) =>
      qc.invalidateQueries({ queryKey: [key] })
    )
    if (!keepOpen) close()
    else {
      setAction(null)
      setDue(null)
      setAdvance(false)
    }
  }

  return (
    <Modal open title="Collect rent" onClose={close}>
      {action ? (
        <div key="collect-action" className="step-enter grid gap-4">
          <DueActions mode={action.mode} due={action.due} onBack={() => setAction(null)} onDone={() => done(true)} />
        </div>
      ) : security ? (
        <div key="collect-security" className="step-enter grid gap-4">
          <CollectSecurityForm tenantId={security.tenantId} name={security.name} place={[security.place, security.property].filter(Boolean).join(' · ')} left={security.security} back="Back" onBack={() => setSecurity(null)} onDone={close} />
        </div>
      ) : due && advance ? (
        <div key="collect-advance" className="step-enter grid gap-4">
          <AdvanceQuick tenantId={due.tenantId} name={due.name} onBack={() => setAdvance(false)} onDone={() => done()} />
        </div>
      ) : due ? (
        <div key="collect-pay" className="step-enter grid gap-4">
          <StepBar steps={['Choose resident', 'Enter payment']} current={2} onStep={() => setDue(null)} />
          <PayPanel
            key={due.rentDueId}
            due={due}
            bills={asArray(query.data?.dues).filter((d) => d.rentDueId && d.tenantId === due.tenantId)}
            onSecurity={setSecurity}
            onBack={() => setDue(null)}
            onDone={done}
            onAdvance={() => setAdvance(true)}
            onAction={(mode, d) => setAction({ mode, due: d })}
          />
        </div>
      ) : (
        <div key="collect-pick" className="step-enter grid gap-3">
          <StepBar steps={['Choose resident', 'Enter payment']} current={1} />
          <Input
            type="search"
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone or room…"
            aria-label="Search who is paying"
          />
          {query.isLoading ? <p className="text-sm text-ink-600">Loading…</p> : null}
          {query.isError ? (
            <div className="flex flex-wrap items-center gap-3" role="alert">
              <p className="text-sm text-danger">{query.error.message}</p>
              <Button size="sm" variant="secondary" onClick={() => query.refetch()}>Retry</Button>
            </div>
          ) : null}
          {query.data?.pending?.total ? (
            <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-700">
              Pending <strong className="text-ink-950">{formatINR(query.data.pending.total)}</strong>: rent {formatINR(query.data.pending.rent)}, security still to come {formatINR(query.data.pending.security)}
            </p>
          ) : null}
          {query.data && !rows.length ? <Empty>{q ? 'Nobody who still has to pay matches.' : 'No rent or security is pending.'}</Empty> : null}
          {rows.length ? <p className="text-xs text-ink-600">Tap a name to take the payment.</p> : null}
          <ul className="max-h-[45vh] overflow-auto overscroll-contain">
            {rows.slice(0, limit).map((d) => (
              <li key={d.rentDueId || `security-${d.tenantId}`} className="list-none">
                <button type="button" onClick={() => (d.rentDueId ? setDue(d) : setSecurity(d))} className="pressable block w-full rounded-xl text-left hover:bg-ink-50/70">
                  <ul>
                    <Line
                      avatar={d.name}
                      tone={d.overdue ? 'red' : 'orange'}
                      title={d.name}
                      sub={[d.rentDueId ? monthLabel(d.billingMonth) : 'Security still to come', d.rentDueId && d.security ? `+ ${formatINR(d.security)} security` : null, d.place || d.property, d.movedOut ? 'moved out' : null].filter(Boolean).join(' · ')}
                      value={formatINR(d.rentDueId ? d.balance : d.security)}
                      badge={!d.rentDueId ? 'Security' : d.waiting ? 'Waiting to verify' : d.overdue ? 'Overdue' : 'Due'}
                      badgeTone={d.waiting ? 'warning' : d.overdue ? 'danger' : 'warning'}
                    />
                  </ul>
                </button>
              </li>
            ))}
          </ul>
          <UtrCheck />
          {rows.length > limit ? <Button variant="secondary" className="min-h-11" onClick={() => setLimit(limit + 40)}>Show more ({rows.length - limit} left)</Button> : null}
        </div>
      )}
    </Modal>
  )
}
