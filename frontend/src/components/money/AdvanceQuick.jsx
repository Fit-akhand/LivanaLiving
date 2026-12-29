// The short way to take an advance while collecting rent: how much, from which month, how paid.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { advanceApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { MonthSelect, refreshMoney } from './AdvanceForm'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'
import { thisMonth, todayIndia } from '../../utils/dates'
import { useSaveKey } from '../../utils/saveKey'
import { words } from '../../utils/expenses'

export function AdvanceQuick({ tenantId, name, defaultMonth = thisMonth(), onBack, onDone }) {
  const qc = useQueryClient()
  const [form, setForm] = useState({ amount: '', method: 'CASH', forMonth: defaultMonth, reference: '' })
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const [saveKey, renewKey] = useSaveKey()
  const save = useMutation({
    mutationFn: () => advanceApi.take({ tenantId, amount: Number(form.amount), method: form.method, forMonth: form.forMonth, receivedOn: todayIndia(), ...(form.reference.trim() ? { reference: form.reference.trim() } : {}) }, saveKey),
    onSuccess: (result) => { renewKey(); toast.success(`${formatINR(result.advance.amount)} advance taken from ${name}. Receipt ${result.advance.receiptNumber}.`); refreshMoney(qc); onDone() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!Number.isInteger(Number(form.amount)) || Number(form.amount) < 1) return toast.error('Enter the amount in whole rupees.')
    return save.mutate()
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="rounded-xl bg-ink-50 p-3"><p className="font-bold text-ink-950">{name}</p><p className="text-sm text-ink-600">Money paid early, for rent that is not due yet.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount received (₹)" required><Input type="number" inputMode="numeric" min="1" step="1" value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="For rent from"><MonthSelect value={form.forMonth} onChange={set('forMonth')} /></Field>
        <Field label="How"><Select value={form.method} onChange={set('method')}>{['CASH', 'UPI', 'BANK_TRANSFER'].map((m) => <option key={m} value={m}>{words(m)}</option>)}</Select></Field>
        {form.method !== 'CASH' ? <Field label="Transaction number"><Input maxLength={100} value={form.reference} onChange={set('reference')} /></Field> : null}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={onBack}>Back</Button>
        <Button type="submit" loading={save.isPending}>Take advance</Button>
      </div>
    </form>
  )
}
