import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Button, Field, Input, Select, Textarea } from '../ui'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'
import { useSaveKey } from '../../utils/saveKey'
import { monthLabel } from '../../utils/dates'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

// A discount or correction on one month's rent, or paying it out of the held security. Always with a note.
export function DueActions({ mode, due, onBack, onDone }) {
  const [kind, setKind] = useState('DISCOUNT')
  const [direction, setDirection] = useState('LESS')
  const security = mode === 'security'
  // From the security: start with the smaller of what is left on the bill and what security is left.
  const [amount, setAmount] = useState(() => (security ? String(Math.max(0, Math.min(Number(due.balance) || 0, Number(due.securityLeft) || 0))) : ''))
  const [note, setNote] = useState('')
  const [saveKey, renewKey] = useSaveKey()
  const save = useMutation({
    mutationFn: () => security
      ? paymentApi.fromSecurity(due.rentDueId, { amount: Number(amount), note: note.trim() }, saveKey)
      : paymentApi.adjustDue(due.rentDueId, { kind, change: (kind === 'ADJUSTMENT' && direction === 'MORE' ? 1 : -1) * Number(amount), note: note.trim() }, saveKey),
    onSuccess: () => { renewKey(); toast.success(security ? `${formatINR(Number(amount))} taken from the security.` : 'Rent changed.'); onDone() },
    onError: fail,
  })
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-800"><strong>{due.name}</strong> · {monthLabel(due.billingMonth)} · {formatINR(due.balance)} pending</p>
      <h3 className="font-semibold text-ink-950">{security ? 'Adjust from security' : 'Adjustment or discount'}</h3>
      {security ? <p className="text-sm text-ink-700">{formatINR(Number(due.securityLeft) || 0)} security in hand</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {security ? null : (
          <Field label="What"><Select value={kind} onChange={(e) => setKind(e.target.value)}><option value="DISCOUNT">Discount</option><option value="ADJUSTMENT">Adjustment</option></Select></Field>
        )}
        {!security && kind === 'ADJUSTMENT' ? (
          <Field label="Rent goes"><Select value={direction} onChange={(e) => setDirection(e.target.value)}><option value="LESS">Down</option><option value="MORE">Up</option></Select></Field>
        ) : null}
        <Field label="Amount (₹)" required><Input type="number" inputMode="numeric" min="1" max={security ? due.balance : undefined} value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
      </div>
      <Field label="Note (why)" required><Textarea value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} maxLength={300} /></Field>
      <div className="flex justify-between gap-2">
        <Button variant="secondary" onClick={onBack}>Back</Button>
        <Button type="submit" loading={save.isPending}>Save</Button>
      </div>
    </form>
  )
}
