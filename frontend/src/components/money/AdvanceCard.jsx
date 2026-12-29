// One advance as a card: who took it, what it paid, and what can be done with it.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { advanceApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, Select, Textarea } from '../ui'
import { DateInput } from '../ui/DateInput'
import { Modal } from '../modals/Modal'
import { AdvanceForm, refreshMoney } from './AdvanceForm'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { formatDate, formatINR, nameOf } from '../../utils/format'
import { useSaveKey } from '../../utils/saveKey'
import { monthLabel, todayIndia } from '../../utils/dates'
import { ADVANCE_METHODS, person, words } from '../../utils/expenses'

const message = (error) => error.errors?.[0]?.message || error.message
const mayChange = (user) => Boolean(user) && can(user, PERMISSIONS.VERIFY_PAYMENTS) && user.role !== 'STAFF'

function ReturnModal({ advance, onClose }) {
  const qc = useQueryClient()
  const [form, setForm] = useState(() => ({ amount: String(advance.balance), method: 'CASH', returnedOn: todayIndia(), note: '' }))
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const [saveKey] = useSaveKey()
  const give = useMutation({
    mutationFn: () => advanceApi.giveBack(advance._id, { amount: Number(form.amount), method: form.method, returnedOn: form.returnedOn, ...(form.note.trim() ? { note: form.note.trim() } : {}) }, saveKey),
    onSuccess: () => { toast.success('Return recorded.'); refreshMoney(qc); onClose() },
    onError: (e) => toast.error(message(e)),
  })
  return (
    <Modal open title="Give advance back" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="return-advance" loading={give.isPending}>Record money returned</Button></>}>
      <form id="return-advance" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); give.mutate() }}>
        <p className="text-sm text-ink-600">{formatINR(advance.balance)} is left from receipt {advance.receiptNumber}. Record this after you have paid the resident.</p>
        <Field label="Amount returned (₹)" required><Input type="number" min="1" max={advance.balance} step="1" value={form.amount} onChange={set('amount')} /></Field>
        <Field label="Paid by"><Select value={form.method} onChange={set('method')}>{ADVANCE_METHODS.map((m) => <option key={m} value={m}>{words(m)}</option>)}</Select></Field>
        <Field label="Date returned"><DateInput min={advance.receivedOn} max={todayIndia()} value={form.returnedOn} onChange={set('returnedOn')} /></Field>
        <Field label="Note"><Input maxLength={200} value={form.note} onChange={set('note')} /></Field>
      </form>
    </Modal>
  )
}

function DeleteModal({ advance, onClose }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const cancel = useMutation({
    mutationFn: () => advanceApi.cancel(advance._id, { reason: reason.trim() }),
    onSuccess: () => { toast.success('Advance deleted. Rent it had paid is open again.'); refreshMoney(qc); onClose() },
    onError: (e) => toast.error(message(e)),
  })
  return (
    <Modal open title="Delete this advance" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Keep it</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={cancel.isPending} onClick={() => cancel.mutate()}>Delete advance</Button></>}>
      <p className="mb-3 text-sm text-ink-600">{formatINR(advance.amount)} (receipt {advance.receiptNumber}) is removed.{advance.used ? ` The ${formatINR(advance.used)} it paid is taken back, so those months show as unpaid again.` : ''} The resident is told, and the reason is kept.</p>
      <Field label="Reason" required><Textarea maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  )
}

// Edit and delete, for the rent row an advance paid.
export function AdvanceActions({ advance }) {
  const user = useAuthStore((s) => s.user)
  const [dialog, setDialog] = useState(null)
  if (advance.status === 'CANCELLED' || !mayChange(user)) return null
  return (
    <span className="inline-flex gap-2">
      <Button size="sm" variant="secondary" onClick={() => setDialog('edit')}>Edit advance</Button>
      {!advance.returned ? <Button size="sm" variant="ghost" onClick={() => setDialog('delete')}>Delete</Button> : null}
      {dialog === 'edit' ? <AdvanceForm open advance={advance} onClose={() => setDialog(null)} /> : null}
      {dialog === 'delete' ? <DeleteModal advance={advance} onClose={() => setDialog(null)} /> : null}
    </span>
  )
}

export function AdvanceCard({ advance: a, showResident }) {
  const user = useAuthStore((s) => s.user)
  const [dialog, setDialog] = useState(null)
  const cancelled = a.status === 'CANCELLED'
  const change = !cancelled && mayChange(user)

  return (
    <Card className="grid gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {showResident ? <Link to={`/tenants/${a.tenant?._id}?tab=advance`} className="font-semibold text-ink-950 hover:text-brand">{nameOf(a.tenant)}</Link> : null}
          <p className="text-sm text-ink-600">{showResident ? `${nameOf(a.property)} · ` : ''}{formatDate(a.receivedOn)} · {words(a.method)}{a.reference ? ` · ${a.reference}` : ''}</p>
          <p className="text-sm text-ink-600">Taken by <strong className="text-ink-950">{person(a.takenBy?.byName, a.takenBy?.byRole)}</strong> · Receipt {a.receiptNumber}</p>
          {a.forMonth ? <p className="text-sm text-ink-600">For rent from {monthLabel(a.forMonth)}</p> : null}
          {a.note ? <p className="text-sm text-ink-600">{a.note}</p> : null}
        </div>
        <div className="sm:text-right">
          <p className={`font-display text-2xl text-ink-950 ${cancelled ? 'line-through' : ''}`}>{formatINR(a.amount)}</p>
          {cancelled ? <Badge tone="danger">Cancelled</Badge> : a.balance ? <Badge tone="info">{formatINR(a.balance)} left</Badge> : <Badge>All used or returned</Badge>}
        </div>
      </div>
      {a.applied?.length || a.returns?.length ? (
        <ul className="grid gap-1 border-t border-line pt-2 text-sm text-ink-600">
          {a.applied?.map((x) => <li key={x._id || `${x.billingMonth}-${x.amount}`}>{formatINR(x.amount)} paid rent for {monthLabel(x.billingMonth)}</li>)}
          {a.returns?.map((x) => <li key={x._id || x.returnedOn}>{formatINR(x.amount)} returned on {formatDate(x.returnedOn)} by {person(x.byName, x.byRole)}{x.note ? ` · ${x.note}` : ''}</li>)}
        </ul>
      ) : null}
      {a.history?.length ? <p className="text-xs text-ink-500">Changed {a.history.length} time{a.history.length === 1 ? '' : 's'}; last by {person(a.history.at(-1).byName, a.history.at(-1).byRole)} on {formatDate(a.history.at(-1).at)}.</p> : null}
      {cancelled ? <p className="text-sm text-ink-600">Cancelled by {person(a.cancelled?.byName, a.cancelled?.byRole)}: {a.cancelled?.reason}</p> : null}
      {change ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDialog('edit')}>Edit</Button>
          {a.balance ? <Button size="sm" variant="secondary" onClick={() => setDialog('return')}>Give back</Button> : null}
          {!a.returned ? <Button size="sm" variant="ghost" onClick={() => setDialog('delete')}>Delete</Button> : null}
        </div>
      ) : null}
      {dialog === 'edit' ? <AdvanceForm open advance={a} onClose={() => setDialog(null)} /> : null}
      {dialog === 'return' ? <ReturnModal advance={a} onClose={() => setDialog(null)} /> : null}
      {dialog === 'delete' ? <DeleteModal advance={a} onClose={() => setDialog(null)} /> : null}
    </Card>
  )
}
