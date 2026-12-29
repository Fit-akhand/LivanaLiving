import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { financeSettingsApi } from '../../services/apis'
import { Button, Card, Field, Input, PageHeader, Select } from '../../components/ui'
import { toast } from '../../store/toastStore'

const MODES = {
  FLAT: ['One fixed fee', 'Charged once after the grace days.'],
  PER_DAY: ['Fee for every late day', 'Grows each day after the grace days.'],
  PERCENT: ['Percent of the rent', 'Charged once after the grace days.'],
}

export function RentRulesPage() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['finance-settings'], queryFn: financeSettingsApi.get })
  const [rule, setRule] = useState(null)
  const [noticeDays, setNoticeDays] = useState(30)
  const [payerName, setPayerName] = useState('')

  useEffect(() => {
    if (!query.data) return
    setRule({ ...query.data.lateFee, maxAmount: query.data.lateFee.maxAmount ?? '' })
    setNoticeDays(query.data.noticePeriodDays ?? 30)
    setPayerName(query.data.onlinePayerName || '')
  }, [query.data])

  const save = useMutation({
    mutationFn: () => financeSettingsApi.update({
      noticePeriodDays: Number(noticeDays),
      onlinePayerName: payerName.trim(),
      lateFee: { enabled: rule.enabled, mode: rule.mode, amount: Number(rule.amount), graceDays: Number(rule.graceDays), maxAmount: rule.maxAmount === '' ? null : Number(rule.maxAmount) },
    }),
    onSuccess: () => { toast.success('Rent rules saved.'); qc.invalidateQueries({ queryKey: ['finance-settings'] }); qc.invalidateQueries({ queryKey: ['expense-payers'] }) },
    onError: (e) => toast.error(e.message),
  })

  if (!rule) return <p className="text-sm text-ink-600">{query.isError ? query.error.message : 'Loading…'}</p>
  const set = (k) => (e) => setRule({ ...rule, [k]: e.target.value })
  const unit = rule.mode === 'PERCENT' ? '%' : '₹'
  const example = rule.mode === 'PER_DAY' ? `Rent due on the 5th, paid on the ${5 + Number(rule.graceDays) + 4}th: 4 late days → ₹${Math.min(4 * Number(rule.amount || 0), rule.maxAmount === '' ? Infinity : Number(rule.maxAmount))}.` : null

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Rent rules" description="Late fees, the move-out notice period and the name on online payments." actions={<Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>} />
      <Card className="grid gap-5 p-6">
        <label className="flex cursor-pointer items-start justify-between gap-4">
          <span>
            <span className="block font-medium text-ink-950">Charge a late fee</span>
            <span className="block text-sm text-ink-600">Added to the rent due by the daily task. Tenants see it in their rent and in reminders.</span>
          </span>
          <input type="checkbox" role="switch" className="mt-1 h-5 w-9 accent-[var(--color-brand)]" checked={rule.enabled} onChange={(e) => setRule({ ...rule, enabled: e.target.checked })} />
        </label>
        <div className={`grid gap-4 ${rule.enabled ? '' : 'pointer-events-none opacity-50'}`}>
          <Field label="How is it charged?">
            <Select value={rule.mode} onChange={set('mode')}>
              {Object.entries(MODES).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
            </Select>
          </Field>
          <p className="-mt-2 text-xs text-ink-600">{MODES[rule.mode][1]}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Fee (${unit})`}><Input type="number" min="0" value={rule.amount} onChange={set('amount')} /></Field>
            <Field label="Grace days after the due date"><Input type="number" min="0" max="30" value={rule.graceDays} onChange={set('graceDays')} /></Field>
          </div>
          <Field label="Never charge more than (₹, optional)"><Input type="number" min="0" value={rule.maxAmount} onChange={set('maxAmount')} placeholder="No limit" /></Field>
          {example ? <p className="text-xs text-ink-600">{example}</p> : null}
        </div>
      </Card>
      <Card className="mt-5 p-6">
        <Field label="Move-out notice period (days)" hint="Residents see this when they give notice in the app. It is also used in new agreements.">
          <Input type="number" min="0" max="120" value={noticeDays} onChange={(e) => setNoticeDays(e.target.value)} />
        </Field>
      </Card>
      <Card className="mt-5 p-6">
        <Field label="Name for online payments" hint="Written by itself on every expense paid by UPI, bank transfer or card. A new name is used from now on; older expenses keep theirs.">
          <Input maxLength={80} value={payerName} onChange={(e) => setPayerName(e.target.value)} placeholder="For example, your company’s name" />
        </Field>
      </Card>
    </div>
  )
}
