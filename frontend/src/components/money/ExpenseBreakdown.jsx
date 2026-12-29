// Any expense total opened up: by type, then who was paid, then each payment with its date.
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { expenseApi } from '../../services/apis'
import { EmptyState, ErrorState, TableSkeleton } from '../ui'
import { Modal } from '../modals/Modal'
import { categoryLabel, words } from '../../utils/expenses'
import { formatDate, formatINR } from '../../utils/format'

const entries = (n) => `${n} ${n === 1 ? 'payment' : 'payments'}`

function Fold({ label, count, total, strong, children }) {
  return (
    <details className="group/fold">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight size={16} className="shrink-0 text-ink-400 transition-transform [details[open]>summary>&]:rotate-90" aria-hidden="true" />
        <span className={`min-w-0 flex-1 break-words text-sm text-ink-950 ${strong ? 'font-semibold' : ''}`}>{label}<span className="block text-xs font-normal text-ink-500">{entries(count)}</span></span>
        <span className="tabular shrink-0 text-sm font-semibold text-ink-950">{formatINR(total)}</span>
      </summary>
      {children}
    </details>
  )
}

// `opened` is { title, params }: the period and the filters of the total that was tapped. Null is closed.
export function ExpenseBreakdown({ opened, onClose }) {
  const query = useQuery({ queryKey: ['expense-breakdown', opened?.params], queryFn: () => expenseApi.breakdown(opened.params), enabled: Boolean(opened), staleTime: 0 })
  const data = opened ? query.data : null
  return (
    <Modal open={Boolean(opened)} title={opened?.title || ''} onClose={onClose}>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {data ? (
        <div className="grid gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm text-ink-600">{entries(data.count)}</p>
            <p className="tabular font-display text-2xl font-semibold text-ink-950">{formatINR(data.total)}</p>
          </div>
          {data.types.length ? (
            <>
              <p className="text-xs text-ink-600">Tap a type to see who was paid, then a name to see each payment.</p>
              <div className="divide-y divide-line border-y border-line">
                {data.types.map((type) => (
                  <Fold key={type.key} strong label={categoryLabel(type)} count={type.count} total={type.total}>
                    <div className="mb-2 ml-2 divide-y divide-line border-l-2 border-line pl-3">
                      {type.people.map((person) => (
                        <Fold key={person.key} label={person.name || 'Name not written'} count={person.count} total={person.total}>
                          <ul className="mb-2 grid gap-1 pl-6">
                            {person.payments.map((p) => (
                              <li key={p._id}>
                                <Link to={`/expenses/${p._id}`} className="flex min-h-11 items-start justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-ink-50">
                                  <span className="min-w-0 break-words text-ink-950">{formatDate(p.date)}<span className="block text-xs text-ink-500">{[words(p.method), p.description, p.property].filter(Boolean).join(' · ')}</span></span>
                                  <span className="tabular shrink-0 text-ink-950">{formatINR(p.amount)}</span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </Fold>
                      ))}
                    </div>
                  </Fold>
                ))}
              </div>
            </>
          ) : <EmptyState title="Nothing spent" description="There is no expense in this total." />}
        </div>
      ) : null}
    </Modal>
  )
}
