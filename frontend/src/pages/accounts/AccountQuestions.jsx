// Questions about the accounts: asked by the accountant, answered by managers, staff or the owner.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, FilterPills, PageHeader, TableSkeleton, Textarea } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { useKept } from '../../utils/useKept'
import { formatDateTime } from '../../utils/format'
import { AskModal, useAccountant, useRefreshAccounts } from './shared'

const STATUS = { WAITING: ['warning', 'Waiting for an answer'], ANSWERED: ['info', 'Answered'], SETTLED: ['success', 'Settled'] }

function Question({ q, accountant }) {
  const refresh = useRefreshAccounts()
  const [text, setText] = useState('')
  const [writing, setWriting] = useState(false)
  const onError = (e) => { toast.error(e.message); refresh() }
  const write = useMutation({ mutationFn: () => accountsApi.write(q._id, text), onSuccess: () => { toast.success('Sent.'); setText(''); setWriting(false); refresh() }, onError })
  const settle = useMutation({ mutationFn: () => accountsApi.settle(q._id), onSuccess: () => { toast.success('Settled.'); refresh() }, onError })
  const mayWrite = q.mayAnswer || q.mayAskMore
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h2 className="break-words font-semibold text-ink-950">{q.subject}</h2><p className="text-xs text-ink-600">{[q.property?.name, `asked to ${q.toName}`].filter(Boolean).join(' · ')}</p></div>
        <Badge tone={STATUS[q.status][0]}>{STATUS[q.status][1]}</Badge>
      </div>
      <ul className="mt-3 grid gap-2">
        {q.messages.map((m, i) => <li key={i} className={`rounded-xl border border-line p-3 text-sm ${m.mine ? 'bg-brand-soft' : 'bg-ink-50'}`}><p className="whitespace-pre-line break-words text-ink-950">{m.text}</p><p className="mt-1 text-xs text-ink-600">{m.byName} · {formatDateTime(m.at)}</p></li>)}
      </ul>
      {q.expense && !accountant ? <Link to={`/expenses/${q.expense}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand">Open the expense</Link> : null}
      {q.settledAt ? <p className="mt-2 text-xs text-ink-600">Settled by {q.settledByName} · {formatDateTime(q.settledAt)}</p> : null}
      {writing ? (
        <form className="stay-put mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); write.mutate() }}>
          <Field label={q.mayAnswer ? 'Your answer' : 'Ask again'}><Textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex gap-2"><Button type="submit" loading={write.isPending} disabled={text.trim().length < 2}>Send</Button><Button type="button" variant="secondary" onClick={() => setWriting(false)}>Cancel</Button></div>
        </form>
      ) : mayWrite || q.maySettle ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {mayWrite ? <Button variant={q.mayAnswer ? 'primary' : 'secondary'} onClick={() => setWriting(true)}>{q.mayAnswer ? 'Answer' : 'Ask again'}</Button> : null}
          {q.maySettle ? <Button variant={q.status === 'ANSWERED' && accountant ? 'primary' : 'secondary'} loading={settle.isPending} onClick={() => settle.mutate()}>Settle</Button> : null}
        </div>
      ) : null}
    </Card>
  )
}

export function QuestionList() {
  const accountant = useAccountant()
  const [filter, setFilter] = useKept('filter', 'open')
  const [asking, setAsking] = useState(false)
  const query = useQuery({ queryKey: ['account-questions'], queryFn: accountsApi.questions })
  const all = query.data || []
  const shown = all.filter((q) => (filter === 'open' ? q.status !== 'SETTLED' : q.status === 'SETTLED'))
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterPills value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Open' }, { value: 'settled', label: 'Settled' }]} />
        {accountant ? <Button onClick={() => setAsking(true)}><Plus size={16} aria-hidden="true" /> Ask the owner</Button> : null}
      </div>
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !shown.length ? <EmptyState title={filter === 'open' ? 'No open questions' : 'Nothing settled yet'} description={accountant ? 'Ask about an expense from its page, about cash from the Cash page, or anything else here.' : 'When the accountant asks something, it will be here.'} /> : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">{shown.map((q) => <Question key={q._id} q={q} accountant={accountant} />)}</div>
      {asking ? <AskModal about={{ about: 'OTHER' }} onClose={() => setAsking(false)} /> : null}
    </div>
  )
}

export function AccountQuestionsPage() {
  return <div><PageHeader title="Account questions" description="The accountant’s questions about expenses, cash and other money." /><QuestionList /></div>
}
