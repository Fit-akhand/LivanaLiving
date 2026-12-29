import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rentApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, TableSkeleton } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { usePropertyStore } from '../../store/propertyStore'
import { formatDate, formatINR } from '../../utils/format'

const RESULT = {
  SENT: ['success', 'Sent'], IN_APP: ['info', 'In the app only'], FAILED: ['danger', 'Failed'],
  ALREADY: ['neutral', 'Already reminded today'], PAYMENT_WAITING: ['warning', 'Payment waits to be verified'], NOTHING_OWED: ['neutral', 'Nothing to pay'],
}

export function RemindersPage() {
  const qc = useQueryClient()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({ queryKey: ['rent-reminders', propertyId], queryFn: () => rentApi.toRemind(propertyId ? { propertyId } : undefined) })
  const [chosen, setChosen] = useState([])
  const [answers, setAnswers] = useState({})
  const most = query.data?.most || 25
  const people = query.data?.residents || []
  const free = people.filter((p) => !p.blocked && !['SENT', 'IN_APP'].includes(answers[p._id]?.result))
  // Only who is on the screen: the property may have been changed at the top.
  const picked = chosen.filter((id) => free.some((p) => p._id === id))
  const flip = (id) => setChosen(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])

  const send = useMutation({
    mutationFn: () => rentApi.remind(picked),
    onSuccess: ({ results }) => {
      setAnswers((old) => ({ ...old, ...Object.fromEntries(results.map((r) => [r._id, r])) }))
      setChosen([])
      const count = (name) => results.filter((r) => r.result === name).length
      toast.info(`${count('SENT')} sent, ${count('IN_APP')} in the app only, ${count('FAILED')} failed.`)
      qc.invalidateQueries({ queryKey: ['rent-reminders'] })
      qc.invalidateQueries({ queryKey: ['message-logs'] })
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="mx-auto max-w-3xl pb-24">
      <PageHeader title="Send reminders" description={`Choose up to ${most} residents. Each person gets at most one reminder a day, automatic ones included.`} />
      {query.isLoading ? <TableSkeleton /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !people.length ? <EmptyState title="Nobody owes rent" description="When a rent bill is not paid, the resident appears here." /> : null}
      {people.length ? (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-600">{people.length} owe {formatINR(people.reduce((sum, p) => sum + p.owed, 0))}</p>
            <Button variant="secondary" disabled={!free.length} onClick={() => setChosen(picked.length ? [] : free.slice(0, most).map((p) => p._id))}>{picked.length ? 'Choose none' : `Choose the first ${Math.min(most, free.length)}`}</Button>
          </div>
          <Card className="divide-y divide-line px-4">
            {people.map((p) => {
              const answer = answers[p._id]
              const [tone, text] = RESULT[answer?.result || p.blocked] || []
              const on = picked.includes(p._id)
              const able = free.some((f) => f._id === p._id)
              return (
                <div key={p._id} className="flex items-center gap-3 py-3">
                  <label className="-m-2 grid h-11 w-11 shrink-0 cursor-pointer place-items-center">
                    <input type="checkbox" className="h-5 w-5 accent-[var(--color-brand)]" aria-label={`Remind ${p.name}`} checked={on} disabled={!able || (!on && picked.length >= most)} onChange={() => flip(p._id)} />
                  </label>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link to={`/tenants/${p._id}`} className="min-w-0 break-words font-semibold text-ink-950 hover:text-brand">{p.name}</Link>
                      <strong className="tabular shrink-0 text-ink-950">{formatINR(p.owed)}</strong>
                    </div>
                    <p className="text-sm text-ink-600">
                      {p.property} · {p.daysLate ? <span className="font-medium text-danger">{p.daysLate} day{p.daysLate === 1 ? '' : 's'} late</span> : `due ${formatDate(p.dueDate)}`}{p.bills > 1 ? ` · ${p.bills} bills` : ''}
                    </p>
                    {text ? <div className="mt-1.5"><Badge tone={tone}>{text}</Badge>{answer?.reason ? <p className="mt-1 text-xs text-ink-600">{answer.reason}</p> : null}</div> : null}
                  </div>
                </div>
              )
            })}
          </Card>
          <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 mt-4 lg:bottom-4">
            {picked.length ? <Button size="lg" className="w-full" loading={send.isPending} onClick={() => send.mutate()}>Send {picked.length} reminder{picked.length === 1 ? '' : 's'}</Button> : null}
          </div>
        </>
      ) : null}
    </div>
  )
}
