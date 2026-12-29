import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { depositApi, paymentApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { DateInput } from '../ui/DateInput'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { useSaveKey } from '../../utils/saveKey'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

const dueAmount = (d) => String(d.balance - d.waiting > 0 ? d.balance - d.waiting : d.balance)

export function PayPanel({ due: first, bills, onBack, onDone, onAdvance, onAction, onSecurity }) {
  const user = useAuthStore((s) => s.user)
  const canEditDue = can(user, PERMISSIONS.EDIT_DUES)
  const mayUseSecurity = ['BUSINESS_OWNER', 'PROPERTY_MANAGER'].includes(user?.role)
  // "Adjust from security" only shows while the resident's security is held and some of it is left.
  const deposit = useQuery({
    queryKey: ['deposit', first.tenantId],
    queryFn: () => depositApi.forTenant(first.tenantId),
    enabled: mayUseSecurity && Boolean(first.tenantId),
    retry: false,
  })
  const securityLeft = deposit.data?.status === 'HELD' ? Math.max(0, Number(deposit.data.amount || 0) - Number(deposit.data.adjusted || 0)) : 0
  const canFromSecurity = mayUseSecurity && securityLeft > 0

  // The list puts the security on one bill of the resident only.
  const toCome = bills.find((b) => b.security > 0)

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

  // More than this month's rent is shared over the unpaid months, oldest first.
  const unpaid = bills
    .map((b) => ({ ...b, left: Math.max(0, b.balance - b.waiting) }))
    .filter((b) => b.left > 0)
    .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth))
  const total = unpaid.reduce((s, b) => s + b.left, 0)
  const many = Number(form.amount) > due.balance
  let rest = Number(form.amount) || 0
  const shares = many
    ? unpaid
        .map((b) => {
          const part = Math.min(b.left, rest)
          rest -= part
          return { ...b, part }
        })
        .filter((b) => b.part > 0)
    : []

  const [saveKey, renewKey] = useSaveKey()
  const save = useMutation({
    // Recorded and verified together, or not at all.
    mutationFn: async () => {
      if (many) {
        await paymentApi.collectMany({
          tenantId: due.tenantId,
          amount: Number(form.amount),
          method: form.method,
          ...(form.method === 'UPI' ? { transactionReference: form.reference.trim() } : {}),
          paymentDate: form.date,
          verify,
        }, saveKey)
        return verify
      }
      await paymentApi.create({
        rentDueId: due.rentDueId,
        amount: Number(form.amount),
        method: form.method,
        ...(form.method === 'UPI' ? { transactionReference: form.reference.trim() } : {}),
        paymentDate: form.date,
        ...(verify ? { verify: true } : {}),
      }, saveKey)
      return verify
    },
    onSuccess: (verified) => {
      renewKey()
      toast.success(
        verified
          ? `${formatINR(Number(form.amount))} received from ${due.name}. Receipt is ready.`
          : 'Payment saved. It still has to be verified.'
      )
      onDone()
    },
    onError: (e) => {
      fail(e)
      onDone(true)
    },
  })

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="rounded-xl bg-ink-50 p-3">
        <p className="font-bold text-ink-950">{due.name}</p>
        <p className="text-sm text-ink-600">{[due.place, due.property].filter(Boolean).join(' · ')}</p>
        <p className="text-sm text-ink-700">{monthLabel(due.billingMonth)} · <strong>{formatINR(due.balance)}</strong> pending</p>
        {toCome ? <p className="text-sm text-ink-700">Security still to come: <strong>{formatINR(toCome.security)}</strong></p> : null}
      </div>
      {toCome ? <Button variant="secondary" className="min-h-11" onClick={() => onSecurity(toCome)}>Collect security instead</Button> : null}
      <Field label="This money is for" hint={bills.length > 1 ? 'Choose which month’s bill it pays.' : 'This is the only open bill.'}>
        <Select value={dueId} onChange={pickMonth} disabled={bills.length < 2}>
          {bills.map((b) => (
            <option key={b.rentDueId} value={b.rentDueId}>
              {monthLabel(b.billingMonth)} · {formatINR(b.balance)} pending{b.overdue ? ' · overdue' : ''}
            </option>
          ))}
        </Select>
      </Field>
      {due.waiting ? (
        <p className="rounded-xl border border-warning/50 p-3 text-sm text-warning" role="alert">
          {formatINR(due.waiting)} for this month is already recorded and waiting to be verified. Check that before taking money again.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount received (₹)" required>
          <Input type="number" inputMode="numeric" min="1" max={Math.max(total, due.balance)} value={form.amount} onChange={set('amount')} required />
        </Field>
        <Field label="How" required>
          <Select value={form.method} onChange={set('method')}>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
          </Select>
        </Field>
        {form.method === 'UPI' ? (
          <Field label="UPI reference (UTR)" required>
            <Input value={form.reference} onChange={set('reference')} required minLength={6} maxLength={100} autoComplete="off" />
          </Field>
        ) : null}
        <Field label="Received on" required>
          <DateInput max={todayIndia()} value={form.date} onChange={set('date')} required />
        </Field>
      </div>
      {many ? (
        <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-800" role="status">
          Shared over: {shares.map((s) => `${monthLabel(s.billingMonth)} ${formatINR(s.part)}`).join(', ')}.
          {rest > 0 ? ` ${formatINR(rest)} is more than all unpaid rent: take it as advance rent.` : ''}
        </p>
      ) : null}
      {canEditDue || canFromSecurity ? (
        <div className="flex flex-wrap gap-2">
          {canEditDue ? (
            <Button size="sm" variant="secondary" onClick={() => onAction('due', due)}>
              Adjustment / discount
            </Button>
          ) : null}
          {canFromSecurity ? (
            <Button size="sm" variant="secondary" onClick={() => onAction('security', { ...due, securityLeft })}>
              Adjust from security
            </Button>
          ) : null}
        </div>
      ) : null}
      {due.canVerify ? (
        <label className="flex items-start gap-2 text-sm text-ink-800">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]" checked={verify} onChange={(e) => setVerify(e.target.checked)} />
          {form.method === 'UPI' ? 'I have seen this money in the bank. Verify it now.' : 'I have the cash. Verify it now.'}
        </label>
      ) : (
        <p className="text-sm text-ink-600">The owner or a manager will verify this payment.</p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={onBack}>Choose someone else</Button>
        <Button variant="ghost" onClick={onAdvance}>It is an advance</Button>
        <Button type="submit" loading={save.isPending}>Save payment</Button>
      </div>
    </form>
  )
}
