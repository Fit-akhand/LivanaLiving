// A resident's payments, with a way for the owner (or a manager who verifies payments) to fix a wrong one.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Badge, Button, Field, Input, Select, StatusBadge } from '../ui'
import { DateInput } from '../ui/DateInput'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { asArray } from '../../utils/collections'
import { formatDate, formatINR, toInputDate } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { DataTable } from '../tables/DataTable'

// Why a payment cannot be fixed here (the same rules as the server).
export const cannotFix = (p) => {
  if (p.advance) return 'Paid from an advance: change the advance.'
  if (p.method === 'ONLINE') return 'Bank transfer: reject it and record it again.'
  if (p.notes?.startsWith('Adjusted from security deposit')) return 'Taken from the deposit.'
  if (p.status === 'REJECTED') return 'Rejected.'
  return null
}

const monthOf = (p, dues) => p.rentDue?.billingMonth || asArray(dues).find((d) => d._id === (p.rentDue?._id || p.rentDue))?.billingMonth || null

function FixModal({ payment: p, dues, onClose }) {
  const qc = useQueryClient()
  const [form, setForm] = useState({ amount: String(p.amount), method: p.method, date: toInputDate(p.paymentDate), rentDueId: p.rentDue?._id || p.rentDue, reference: p.transactionReference || '' })
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const open = asArray(dues).filter((d) => d.status !== 'CANCELLED')
  const save = useMutation({
    mutationFn: () => paymentApi.correct(p._id, {
      ...(Number(form.amount) !== p.amount ? { amount: Number(form.amount) } : {}),
      ...(form.method !== p.method ? { method: form.method } : {}),
      ...(form.date !== toInputDate(p.paymentDate) ? { paymentDate: form.date } : {}),
      ...(form.rentDueId !== (p.rentDue?._id || p.rentDue) ? { rentDueId: form.rentDueId } : {}),
      ...(form.method === 'UPI' && form.reference.trim() !== (p.transactionReference || '') ? { transactionReference: form.reference.trim() || null } : {}),
    }),
    onSuccess: () => { toast.success('Payment fixed. What it was before is kept.'); ['payments', 'rent-dues', 'collectable', 'dashboard', 'report', 'expense-summary'].forEach((key) => qc.invalidateQueries({ queryKey: [key] })); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!(Number(form.amount) > 0)) return toast.error('Enter the amount.')
    return save.mutate()
  }
  return (
    <Modal open title="Fix this payment" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="fix-payment" loading={save.isPending}>Save the fix</Button></>}>
      <form id="fix-payment" className="grid gap-4" onSubmit={submit}>
        <p className="text-sm text-ink-600">Receipt {p.receiptNumber || '—'}. Your name and what it was before are kept on the payment.</p>
        <Field label="Amount (₹)" required><Input type="number" min="1" step="any" value={form.amount} onChange={set('amount')} /></Field>
        <Field label="How it was paid"><Select value={form.method} onChange={set('method')}><option value="CASH">Cash</option><option value="UPI">UPI</option></Select></Field>
        {form.method === 'UPI' ? <Field label="UPI reference"><Input maxLength={100} value={form.reference} onChange={set('reference')} /></Field> : null}
        <Field label="Date received"><DateInput max={todayIndia()} value={form.date} onChange={set('date')} /></Field>
        <Field label="This money is for" hint="Move it to another month's bill if it was put on the wrong one.">
          <Select value={form.rentDueId} onChange={set('rentDueId')}>
            {open.map((d) => <option key={d._id} value={d._id}>{monthLabel(d.billingMonth)} · bill {formatINR(d.amount)}, paid {formatINR(d.paidAmount)}</option>)}
          </Select>
        </Field>
      </form>
    </Modal>
  )
}

export function PaymentRows({ payments, dues, loading, error }) {
  const user = useAuthStore((s) => s.user)
  const [fixing, setFixing] = useState(null)
  const mayFix = Boolean(user) && (user.role === 'BUSINESS_OWNER' || (user.role === 'PROPERTY_MANAGER' && can(user, PERMISSIONS.VERIFY_PAYMENTS)))

  return (
    <>
      <DataTable
        loading={loading}
        error={error}
        rows={asArray(payments)}
        emptyTitle="No payments"
        columns={[
          { key: 'amount', header: 'Amount', render: (p) => <span className="tabular font-medium">{formatINR(p.amount)}</span> },
          { key: 'month', header: 'For', render: (p) => (monthOf(p, dues) ? monthLabel(monthOf(p, dues)) : '—') },
          { key: 'method', header: 'Method', render: (p) => <>{p.advance ? <Badge tone="info">From advance</Badge> : p.method === 'ONLINE' ? 'Bank transfer' : p.method}{p.corrections?.length ? <span className="ml-1.5 text-xs text-ink-500">· fixed {p.corrections.length}×</span> : null}</> },
          { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          { key: 'paymentDate', header: 'Date', render: (p) => formatDate(p.paymentDate) },
          { key: 'actions', header: '', render: (p) => (
            <span className="flex flex-wrap items-center gap-2">
              <Link to={`/payments/${p._id}`} className="text-sm text-brand hover:underline">Open</Link>
              {mayFix && !cannotFix(p) ? <Button size="sm" variant="secondary" onClick={() => setFixing(p)}>Fix</Button> : null}
            </span>
          ) },
        ]}
      />
      {fixing ? <FixModal payment={fixing} dues={dues} onClose={() => setFixing(null)} /> : null}
    </>
  )
}
