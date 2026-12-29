// Taking an advance, or changing one: how much, for which month's rent, how it was paid.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { advanceApi, tenantApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { DateInput } from '../ui/DateInput'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatINR, nameOf } from '../../utils/format'
import { monthOptions, thisMonth, todayIndia } from '../../utils/dates'
import { ADVANCE_METHODS, words } from '../../utils/expenses'
import { useSaveKey } from '../../utils/saveKey'

const message = (error) => error.errors?.[0]?.message || error.message
export const refreshMoney = (qc) => ['advances', 'advance-summary', 'rent-dues', 'payments', 'collectable', 'expense-summary'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))

export function MonthSelect({ value, onChange, include = [] }) {
  return (
    <Select value={value} onChange={onChange}>
      {monthOptions({ include: [value, ...include] }).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
    </Select>
  )
}

// `advance` given: change it. Otherwise take a new one, from `tenant` or from a resident chosen here.
export function AdvanceForm({ open, onClose, tenant, propertyId, advance }) {
  const qc = useQueryClient()
  const editing = Boolean(advance)
  const blank = () => ({
    amount: advance ? String(advance.amount) : '', method: advance?.method || 'CASH', forMonth: advance?.forMonth || thisMonth(),
    receivedOn: advance?.receivedOn || todayIndia(), reference: advance?.reference || '', note: advance?.note || '',
  })
  const [form, setForm] = useState(blank)
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState('')
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const tenants = useQuery({ queryKey: ['tenants', 'advance', propertyId], queryFn: () => tenantApi.list(propertyId ? { propertyId } : undefined), enabled: open && !tenant && !editing })
  const matches = asArray(tenants.data).filter((t) => t.status !== 'LEFT' && `${t.name} ${t.phone}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 50)
  const tenantId = tenant?._id || chosen

  const close = () => { setForm(blank()); setSearch(''); setChosen(''); onClose() }
  const body = () => ({
    amount: Number(form.amount), method: form.method, forMonth: form.forMonth, receivedOn: form.receivedOn,
    ...(editing ? { reference: form.reference.trim() || null, note: form.note.trim() || null } : { ...(form.reference.trim() ? { reference: form.reference.trim() } : {}), ...(form.note.trim() ? { note: form.note.trim() } : {}) }),
  })
  const [saveKey, renewKey] = useSaveKey()
  const save = useMutation({
    mutationFn: () => (editing ? advanceApi.change(advance._id, body()) : advanceApi.take({ tenantId, ...body() }, saveKey)),
    onSuccess: (result) => {
      renewKey()
      if (editing) toast.success('Advance changed. What it had paid was taken back and paid again.')
      else toast.success(result.usedNow ? `Advance recorded. ${formatINR(result.usedNow)} paid rent, ${formatINR(result.advance.balance)} is kept for later months.` : `Advance recorded. Receipt ${result.advance.receiptNumber}.`)
      refreshMoney(qc)
      close()
    },
    onError: (e) => toast.error(message(e)),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!editing && !tenantId) return toast.error('Choose the resident.')
    if (!Number.isInteger(Number(form.amount)) || Number(form.amount) < 1) return toast.error('Enter the amount in whole rupees.')
    return save.mutate()
  }

  return (
    <Modal open={open} wide title={editing ? `Change advance ${advance.receiptNumber}` : tenant ? `Take advance from ${tenant.name}` : 'Take advance'} onClose={close} footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="advance-form" loading={save.isPending}>{editing ? 'Save changes' : 'Record money received'}</Button></>}>
      <form id="advance-form" className="grid gap-4" onSubmit={submit}>
        {!tenant && !editing ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Find the resident"><Input value={search} onChange={(e) => { setSearch(e.target.value); setChosen('') }} placeholder="Name or phone" /></Field>
            <Field label="Resident" required>
              <Select value={chosen} onChange={(e) => setChosen(e.target.value)}>
                <option value="">{tenants.isLoading ? 'Loading…' : `Choose (${matches.length})`}</option>
                {matches.map((t) => <option key={t._id} value={t._id}>{t.name} · {nameOf(t.property)}</option>)}
              </Select>
            </Field>
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount received (₹)" required><Input type="number" min="1" step="1" inputMode="numeric" value={form.amount} onChange={set('amount')} /></Field>
          <Field label="For rent from" hint="It pays this month and the months after it, never an older one."><MonthSelect value={form.forMonth} onChange={set('forMonth')} /></Field>
          <Field label="Paid by"><Select value={form.method} onChange={set('method')}>{ADVANCE_METHODS.map((m) => <option key={m} value={m}>{words(m)}</option>)}</Select></Field>
          <Field label="Date received"><DateInput max={todayIndia()} value={form.receivedOn} onChange={set('receivedOn')} /></Field>
          <Field label="Transaction number" hint="For UPI or bank transfer"><Input maxLength={100} value={form.reference} onChange={set('reference')} /></Field>
          <Field label="Note"><Input maxLength={200} value={form.note} onChange={set('note')} placeholder="For example: two months ahead" /></Field>
        </div>
        <p className="text-sm text-ink-600">{editing ? 'Changing an advance takes back what it paid, then it pays again from the new details. Your name is saved with the change.' : 'The bills from that month on are paid from this money by themselves. Your name is saved as the person who took it.'}</p>
      </form>
    </Modal>
  )
}
