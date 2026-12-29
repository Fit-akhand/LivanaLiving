import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, TableSkeleton } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { SumLines } from '../../components/money/MoneyRow'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { AskModal, ScopePicker, useAccountant, useRefreshAccounts, useScope } from './shared'

const gapWords = (n) => (n ? `${formatINR(Math.abs(n))} ${n < 0 ? 'short' : 'extra'}` : 'Matches')

function CountModal({ manager, onClose }) {
  const refresh = useRefreshAccounts()
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const gap = counted === '' ? 0 : Math.round((Number(counted) - manager.expected) * 100) / 100
  const save = useMutation({
    mutationFn: () => accountsApi.count(manager._id, { counted: Number(counted), seen: manager.expected, note }),
    onSuccess: () => { toast.success(gap ? 'Saved. The manager and the owner were told.' : 'Saved. The cash matches.'); refresh(); onClose() },
    onError: (e) => { toast.error(e.message); refresh(); onClose() },
  })
  return (
    <Modal open onClose={onClose} title={`Count the cash of ${manager.name}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={counted === '' || Number(counted) < 0} onClick={() => save.mutate()}>Save the count</Button></>}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">There should be <strong className="text-ink-950">{formatINR(manager.expected)}</strong>.</p>
        <Field label="Counted (₹)" required><Input type="number" min="0" step="any" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
        {counted !== '' ? <p className={`text-sm font-semibold ${gap ? 'text-danger' : 'text-success'}`}>{gapWords(gap)}</p> : null}
        <Field label="Note"><Input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <p className="text-xs text-ink-600">It is only written down. The cash book does not change.</p>
      </div>
    </Modal>
  )
}

export function AccountsCash() {
  const accountant = useAccountant()
  const { propertyId } = useScope()
  const [counting, setCounting] = useState(null)
  const [asking, setAsking] = useState(null)
  const query = useQuery({ queryKey: ['accounts', 'cash', propertyId], queryFn: () => accountsApi.cash(propertyId ? { propertyId } : {}) })
  const managers = query.data?.managers || []
  return (
    <div>
      <ScopePicker withMonth={false} />
      <p className="mb-4 text-sm text-ink-600">Count each manager’s cash once a week, and on the last day of the month.</p>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !managers.length ? <EmptyState title="No managers here" description="Managers of these properties will be listed here with the cash they hold." /> : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {managers.map((m) => (
          <Card key={m._id} className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-xl text-ink-950">{m.name}</h2>{m.left ? <Badge tone="danger">Left, still holds cash</Badge> : m.due ? <Badge tone="warning">Count now</Badge> : m.started ? <Badge tone="success">Counted</Badge> : null}</div>
            {m.started ? (
              <>
                <SumLines lines={[
                  ['When today began', m.today.began], ['Taken today', m.today.taken], ['Spent today', m.today.spent, 'minus'], m.today.givenBack ? ['Given back to residents', m.today.givenBack, 'minus'] : null,
                  ['Handed over today', m.today.handedOver, 'minus'], ['Should be there now', m.expected, 'total'],
                ]} />
                {accountant ? <div className="mt-3 flex flex-wrap gap-2"><Button onClick={() => setCounting(m)}>Count the cash</Button><Button variant="secondary" onClick={() => setAsking(m)}>Ask</Button></div> : null}
                {m.counts.length ? (
                  <>
                    <h3 className="mb-1 mt-4 text-sm font-semibold text-ink-950">Last counts</h3>
                    <ul className="divide-y divide-line text-sm">{m.counts.map((c) => (
                      <li key={c._id} className="flex justify-between gap-3 py-2"><span className="min-w-0 break-words text-ink-600">{formatDate(c.day)} · {formatINR(c.counted)}{c.note ? <span className="block text-xs">{c.note}</span> : null}</span><strong className={`shrink-0 ${c.difference ? 'text-danger' : 'text-success'}`}>{gapWords(c.difference)}</strong></li>
                    ))}</ul>
                  </>
                ) : <p className="mt-3 text-sm text-ink-600">Not counted yet.</p>}
              </>
            ) : <p className="mt-2 text-sm text-ink-600">The owner has not started counting this manager’s cash.</p>}
          </Card>
        ))}
      </div>
      {counting ? <CountModal manager={counting} onClose={() => setCounting(null)} /> : null}
      {asking ? <AskModal about={{ about: 'CASH', managerId: asking._id }} subject={`Cash with ${asking.name}`} personLabel={asking.left ? null : asking.name} onClose={() => setAsking(null)} /> : null}
    </div>
  )
}
