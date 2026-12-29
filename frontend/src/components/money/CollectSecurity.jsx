import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { onboardingApi } from '../../services/apis'
import { Button, Field } from '../ui'
import { DateInput } from '../ui/DateInput'
import { Modal } from '../modals/Modal'
import { MoneyFields, moneyBody, noMoney } from './MoneyFields'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'
import { todayIndia } from '../../utils/dates'
import { useSaveKey } from '../../utils/saveKey'

const CHANGED = ['deposit', 'deposits', 'pending', 'collectable', 'dashboard', 'rent-dues', 'tenants', 'room-map', 'onboarding', 'incomplete', 'report']

// Take the security a resident still has to give, all of it or a part.
export function CollectSecurityForm({ tenantId, name, place, left, back = 'Cancel', onBack, onDone }) {
  const qc = useQueryClient()
  const [money, setMoney] = useState(() => ({ ...noMoney(), amount: left || '' }))
  const [date, setDate] = useState(todayIndia())
  const [saveKey] = useSaveKey()
  const amount = Number(money.amount) || 0
  const save = useMutation({
    mutationFn: () => onboardingApi.collectDeposit(tenantId, { ...moneyBody(money), receivedOn: date }, saveKey),
    onSuccess: () => {
      const rest = Math.max(0, left - amount)
      toast.success(`${formatINR(amount)} security received from ${name}.${rest ? ` ${formatINR(rest)} still to come.` : ''}`)
      CHANGED.forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      onDone()
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const noReference = money.method === 'UPI' && !money.reference.trim()

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="rounded-xl bg-ink-50 p-3">
        <p className="font-bold text-ink-950">{name}</p>
        {place ? <p className="text-sm text-ink-600">{place}</p> : null}
        <p className="text-sm text-ink-700">Security still to come: <strong>{formatINR(left)}</strong></p>
      </div>
      <MoneyFields value={money} onChange={setMoney} expected={left} required />
      <Field label="Received on" required><DateInput max={todayIndia()} value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
      {amount > left ? <p className="text-sm text-danger" role="alert">Only {formatINR(left)} is still to come.</p> : null}
      {noReference && amount ? <p className="text-sm text-ink-600">Enter the transaction ID (UTR) of the UPI payment.</p> : null}
      <p className="text-sm text-ink-600">Security is kept for the resident. It is not rent and not income.</p>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" className="min-h-11" onClick={onBack}>{back}</Button>
        <Button type="submit" className="min-h-11" loading={save.isPending} disabled={!amount || amount > left || noReference || !date}>Save security</Button>
      </div>
    </form>
  )
}

export function CollectSecurityModal({ onClose, ...props }) {
  return <Modal open title="Collect security" onClose={onClose}><CollectSecurityForm {...props} onBack={onClose} onDone={onClose} /></Modal>
}
