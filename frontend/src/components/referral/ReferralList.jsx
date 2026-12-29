import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enquiryApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Select, TableSkeleton } from '../ui'
import { METHODS } from '../money/MoneyFields'
import { SpentBy } from '../money/SpentBy'
import { isOnline } from '../../utils/expenses'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR, nameOf } from '../../utils/format'
import { asArray } from '../../utils/collections'

export const REFERRAL_STATE = {
  NO_REWARD: ['No reward', 'neutral'],
  WAITING: ['Waiting for move-in', 'info'],
  DUE: ['Reward to give', 'warning'],
  GIVEN: ['Reward given', 'success'],
  LOST: ['Did not join', 'neutral'],
}

function ReferralCard({ item, onDone }) {
  const [method, setMethod] = useState('CASH')
  const [spentBy, setSpentBy] = useState('')
  const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
  const apply = useMutation({
    mutationFn: () => enquiryApi.applyReferral(item._id),
    onSuccess: (r) => { toast.success(`${formatINR(r.applied)} taken off the rent.${r.remaining ? ` ${formatINR(r.remaining)} is left for later.` : ''}`); onDone() },
    onError: fail,
  })
  const pay = useMutation({ mutationFn: () => enquiryApi.payReferral(item._id, { method, spentBy: isOnline(method) ? null : spentBy || null }), onSuccess: () => { toast.success('Marked as paid and added to expenses.'); onDone() }, onError: fail })
  const left = item.reward - item.applied
  const [label, tone] = REFERRAL_STATE[item.state] || [item.state, 'neutral']

  return (
    <Card className="grid gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-ink-950">
            {item.referrer.tenantId ? <Link className="hover:text-brand" to={`/tenants/${item.referrer.tenantId}`}>{item.referrer.name}</Link> : item.referrer.name}
            <span className="font-normal text-ink-600"> · {item.referrer.phone} · {item.referrer.tenantId ? 'resident' : 'not a resident'}</span>
          </p>
          <p className="text-sm text-ink-600">Referred {item.lead.name} · {item.lead.phone} · {nameOf(item.property)}</p>
          <p className="text-sm text-ink-600">Reward {formatINR(item.reward)}{item.applied ? ` · given ${formatINR(item.applied)}` : ''}{item.state === 'DUE' && item.applied ? ` · ${formatINR(left)} left` : ''}</p>
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      {item.history?.map((h) => (
        <p key={h._id} className="text-xs text-ink-500">
          {formatDate(h.at)} · {formatINR(h.amount)} {h.kind === 'RENT_CREDIT' ? `taken off ${h.billingMonth} rent` : `paid by ${METHODS[h.method] || h.method}`} · {h.byName}
        </p>
      ))}
      {item.canGive && item.referrer.tenantId ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" loading={apply.isPending} disabled={!item.pendingRent} onClick={() => apply.mutate()}>
            Take {formatINR(Math.min(left, item.pendingRent || 0) || left)} off pending rent
          </Button>
          <span className="text-sm text-ink-600">{item.pendingRent ? `Pending rent ${formatINR(item.pendingRent)}` : 'No unpaid rent now. Apply it when the next rent is due.'}</span>
        </div>
      ) : null}
      {item.canGive && !item.referrer.tenantId ? (
        <div className="flex flex-wrap items-center gap-3">
          <Select className="w-auto" aria-label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <div className="w-full sm:w-72"><SpentBy propertyId={item.property?._id || item.property} method={method} value={spentBy} onChange={setSpentBy} /></div>
          <Button size="sm" loading={pay.isPending} disabled={method === 'CASH' && !spentBy} onClick={() => { if (window.confirm(`Have you paid ${formatINR(left)} to ${item.referrer.name}?`)) pay.mutate() }}>Mark {formatINR(left)} as paid</Button>
        </div>
      ) : null}
      {item.state === 'DUE' && !item.canGive ? <p className="text-sm text-ink-600">The owner or a manager gives this reward.</p> : null}
    </Card>
  )
}

export function ReferralList({ propertyId }) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['referrals', propertyId], queryFn: () => enquiryApi.referrals(propertyId ? { propertyId } : {}) })
  const done = () => ['referrals', 'enquiry', 'onboarding', 'rent-dues', 'expense-summary'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))

  if (query.isLoading) return <TableSkeleton rows={3} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const items = asArray(query.data?.items)
  if (!items.length) return <EmptyState title="No referrals yet" description="Choose “Referral” when you add a lead or a booking." />
  return items.map((item) => <ReferralCard key={item._id} item={item} onDone={done} />)
}
