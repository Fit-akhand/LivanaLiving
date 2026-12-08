import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { Modal } from '../modals/Modal'
import { AdvanceQuick } from './AdvanceQuick'
import { Empty, Line } from '../dashboard/parts'
import { usePropertyStore } from '../../store/propertyStore'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { asArray } from '../../utils/collections'
import { DateInput } from '../ui/DateInput'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

const dueAmount = (d) => String(d.balance - d.waiting > 0 ? d.balance - d.waiting : d.balance)

function Record({ due: first, bills, onBack, onDone, onAdvance }) {
  // The month this money pays: any open bill of this resident, not only the oldest.
  const [dueId, setDueId] = useState(first.rentDueId)
  const due = bills.find((b) => b.rentDueId === dueId) || first
  const [form, setForm] = useState({ amount: dueAmount(first), method: 'CASH', reference: '', date: todayIndia() })
  const [verify, setVerify] = useState(first.canVerify)
  const pickMonth = (e) => {
    const next = bills.find((b) => b.rentDueId === e.target.value) || first
    setDueId(next.rentDueId)
    setForm((f) => ({ ...f, amount: dueAmount(next) }))
    setVerify(next.canVerify)
  }
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: async () => {
      const payment = await paymentApi.create({ rentDueId: due.rentDueId, amount: Number(form.amount), method: form.method, ...(form.method === 'UPI' ? { transactionReference: form.reference.trim() } : {}), paymentDate: form.date })
      if (!verify) return false
      // The payment is saved even if verifying it fails; say which happened.
      await paymentApi.verify(payment._id).catch((e) => { throw new Error(`Payment saved but not verified: ${e.message}`) })
      return true
    },
    onSuccess: (verified) => { toast.success(verified ? `${formatINR(Number(form.amount))} received from ${due.name}. Receipt is ready.` : 'Payment saved. It still has to be verified.'); onDone() },
    onError: (e) => { fail(e); onDone(true) },
  })

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="rounded-xl bg-ink-50 p-3">
        <p className="font-bold text-ink-950">{due.name}</p>
        <p className="text-sm text-ink-600">{[due.place, due.property].filter(Boolean).join(' · ')}</p>
        <p className="text-sm text-ink-700">{monthLabel(due.billingMonth)} · <strong>{formatINR(due.balance)}</strong> pending</p>
      </div>
      <Field label="This money is for" hint={bills.length > 1 ? 'Choose which month’s bill it pays.' : 'This is the only open bill.'}>
        <Select value={dueId} onChange={pickMonth} disabled={bills.length < 2}>
          {bills.map((b) => <option key={b.rentDueId} value={b.rentDueId}>{monthLabel(b.billingMonth)} · {formatINR(b.balance)} pending{b.overdue ? ' · overdue' : ''}</option>)}
        </Select>
      </Field>
      {due.waiting ? <p className="rounded-xl border border-warning/50 p-3 text-sm text-warning" role="alert">{formatINR(due.waiting)} for this month is already recorded and waiting to be verified. Check that before taking money again.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount received (₹)" required><Input type="number" inputMode="numeric" min="1" max={due.balance} value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="How" required><Select value={form.method} onChange={set('method')}><option value="CASH">Cash</option><option value="UPI">UPI</option></Select></Field>
        {form.method === 'UPI' ? <Field label="UPI reference (UTR)" required><Input value={form.reference} onChange={set('reference')} required minLength={6} maxLength={100} autoComplete="off" /></Field> : null}
        <Field label="Received on" required><DateInput max={todayIndia()} value={form.date} onChange={set('date')} required /></Field>
      </div>
      {due.canVerify ? (
        <label className="flex items-start gap-2 text-sm text-ink-800"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]" checked={verify} onChange={(e) => setVerify(e.target.checked)} />{form.method === 'UPI' ? 'I have seen this money in the bank. Verify it now.' : 'I have the cash. Verify it now.'}</label>
      ) : <p className="text-sm text-ink-600">The owner or a manager will verify this payment.</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={onBack}>Choose someone else</Button>
        <Button variant="ghost" onClick={onAdvance}>It is an advance</Button>
        <Button type="submit" loading={save.isPending}>Save payment</Button>
      </div>
    </form>
  )
}

// Take rent at the desk in three taps: who, how much, save.
export function CollectRent({ open, onClose }) {
  const qc = useQueryClient()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [search, setSearch] = useState('')
  const [due, setDue] = useState(null)
  const [advance, setAdvance] = useState(false)
  const query = useQuery({ queryKey: ['collectable', propertyId], queryFn: () => paymentApi.collectable(propertyId ? { propertyId } : {}), enabled: open, refetchOnMount: 'always' })
  if (!open) return null
  const q = search.trim().toLowerCase()
  const rows = asArray(query.data?.dues).filter((d) => !q || [d.name, d.phone, d.place, d.property].join(' ').toLowerCase().includes(q))
  const close = () => { setDue(null); setAdvance(false); setSearch(''); onClose() }
  const done = (keepOpen) => {
    ;['collectable', 'dashboard', 'payments', 'rent-dues', 'tenants', 'report'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
    if (!keepOpen) close()
    else { setDue(null); setAdvance(false) }
  }

  return (
    <Modal open title="Collect rent" onClose={close}>
      {due && advance ? <AdvanceQuick tenantId={due.tenantId} name={due.name} onBack={() => setAdvance(false)} onDone={() => done()} /> : due ? <Record key={due.rentDueId} due={due} bills={asArray(query.data?.dues).filter((d) => d.tenantId === due.tenantId)} onBack={() => setDue(null)} onDone={done} onAdvance={() => setAdvance(true)} /> : (
        <div className="grid gap-3">
          <Input type="search" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone or room…" aria-label="Search who is paying" />
          {query.isLoading ? <p className="text-sm text-ink-600">Loading…</p> : null}
          {query.isError ? <p className="text-sm text-danger" role="alert">{query.error.message}</p> : null}
          {query.data && !rows.length ? <Empty>{q ? 'Nobody with pending rent matches.' : 'No rent is pending.'}</Empty> : null}
          <ul className="max-h-[50vh] overflow-auto">
            {rows.slice(0, 40).map((d) => (
              <li key={d.rentDueId} className="list-none">
                <button type="button" onClick={() => setDue(d)} className="block w-full text-left">
                  <ul><Line avatar={d.name} tone={d.overdue ? 'red' : 'orange'} title={d.name} sub={[monthLabel(d.billingMonth), d.place || d.property].filter(Boolean).join(' · ')} value={formatINR(d.balance)} badge={d.waiting ? 'Waiting to verify' : d.overdue ? 'Overdue' : 'Due'} badgeTone={d.waiting ? 'warning' : d.overdue ? 'danger' : 'warning'} /></ul>
                </button>
              </li>
            ))}
          </ul>
          {rows.length > 40 ? <p className="text-xs text-ink-600">Showing 40 of {rows.length}. Search to find someone.</p> : null}
        </div>
      )}
    </Modal>
  )
}
