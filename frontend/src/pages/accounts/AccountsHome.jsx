import { ChevronRight } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { accountsApi } from '../../services/apis'
import { Card, ErrorState, StatCard, TableSkeleton } from '../../components/ui'
import { monthLabel } from '../../utils/dates'
import { formatDate, formatINR } from '../../utils/format'
import { FLAGS, ScopePicker, useScope } from './shared'

export function AccountsHome() {
  const { month, query: scope, open } = useScope()
  const query = useQuery({ queryKey: ['accounts', 'home', scope], queryFn: () => accountsApi.home(scope) })
  const d = query.data
  const look = d ? Object.entries(d.look).filter(([, n]) => n) : []
  return (
    <div>
      <ScopePicker />
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {d ? (
        <div className="grid gap-5">
          {!d.from ? <Card className="p-4 text-sm text-warning">The start date for checks is not set yet, so entries can be looked at but not checked.</Card> : null}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard label="Expenses" value={formatINR(d.expenses.total)} hint={`${d.expenses.count} entries in ${monthLabel(month)}`} onClick={() => open('expenses', { filter: 'all' })} />
            <StatCard label="Checked" value={`${d.checked.count} of ${d.checked.of}`} hint={d.checked.of > d.checked.count ? `${d.checked.of - d.checked.count} left to check` : d.from ? 'All done' : 'Not started'} onClick={() => open('expenses', { filter: 'left' })} />
            <StatCard label="Questions waiting" value={d.questions} hint="No answer yet" onClick={() => open('questions')} />
            <StatCard label="Cash with managers" value={formatINR(d.cash.total)} hint={d.cash.toCount ? `${d.cash.toCount} to count now` : 'Counting is up to date'} onClick={() => open('cash')} />
            <StatCard label="Bank lines left" value={d.bank.accounts ? d.bank.open : '—'} hint={!d.bank.accounts ? 'No bank account added' : d.bank.uncovered.length ? 'Statement missing for some days' : d.bank.open ? 'Not matched or explained' : 'All matched or explained'} onClick={() => open('bank', { filter: 'open' })} />
            <StatCard label="Month end" value={monthLabel(month).slice(0, 3)} hint="Figures, sending and closing" onClick={() => open('months')} />
          </div>
          <Card className="p-5">
            <h2 className="font-display text-xl text-ink-950">To look at</h2>
            {look.length ? (
              <ul className="mt-1 divide-y divide-line">
                {look.map(([flag, n]) => (
                  <li key={flag}><button type="button" onClick={() => open('expenses', { filter: 'flagged', flag })} className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm font-medium text-ink-950 hover:text-brand">{FLAGS[flag]}<span className="flex items-center gap-1"><strong>{n}</strong><ChevronRight size={16} className="text-ink-400" aria-hidden="true" /></span></button></li>
                ))}
              </ul>
            ) : <p className="mt-1 text-sm text-ink-600">Nothing stands out in {monthLabel(month)}.</p>}
          </Card>
          {d.from ? <p className="text-xs text-ink-600">Checks start from {formatDate(d.from)}. Older entries can be looked at only.</p> : null}
        </div>
      ) : null}
    </div>
  )
}
