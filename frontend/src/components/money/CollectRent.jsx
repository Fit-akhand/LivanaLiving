import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Input } from '../ui'
import { Modal } from '../modals/Modal'
import { AdvanceQuick } from './AdvanceQuick'
import { Empty, Line } from '../dashboard/parts'
import { usePropertyStore } from '../../store/propertyStore'
import { formatINR } from '../../utils/format'
import { monthLabel } from '../../utils/dates'
import { asArray } from '../../utils/collections'
import { DueActions } from './DueActions'
import { PayPanel } from './PayPanel'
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
    setAdvance(false)
    setSearch('')
    onClose()
  }
  const done = (keepOpen) => {
    ;['collectable', 'dashboard', 'payments', 'rent-dues', 'tenants', 'report', 'deposit', 'deposits'].forEach((key) =>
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
            bills={asArray(query.data?.dues).filter((d) => d.tenantId === due.tenantId)}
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
            <p className="text-sm text-danger" role="alert">
              {query.error.message}
            </p>
          ) : null}
          {query.data && !rows.length ? <Empty>{q ? 'Nobody with pending rent matches.' : 'No rent is pending.'}</Empty> : null}
          {rows.length ? <p className="text-xs text-ink-600">Tap a name to take the payment.</p> : null}
          <ul className="max-h-[45vh] overflow-auto overscroll-contain">
            {rows.slice(0, 40).map((d) => (
              <li key={d.rentDueId} className="list-none">
                <button type="button" onClick={() => setDue(d)} className="pressable block w-full rounded-xl text-left hover:bg-ink-50/70">
                  <ul>
                    <Line
                      avatar={d.name}
                      tone={d.overdue ? 'red' : 'orange'}
                      title={d.name}
                      sub={[monthLabel(d.billingMonth), d.place || d.property].filter(Boolean).join(' · ')}
                      value={formatINR(d.balance)}
                      badge={d.waiting ? 'Waiting to verify' : d.overdue ? 'Overdue' : 'Due'}
                      badgeTone={d.waiting ? 'warning' : d.overdue ? 'danger' : 'warning'}
                    />
                  </ul>
                </button>
              </li>
            ))}
          </ul>
          <UtrCheck />
          {rows.length > 40 ? <p className="text-xs text-ink-600">Showing 40 of {rows.length}. Search to find someone.</p> : null}
        </div>
      )}
    </Modal>
  )
}
