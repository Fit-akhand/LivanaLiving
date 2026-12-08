// The resident's own view of rent they paid early. Shown only once there is something to show.
import { useQuery } from '@tanstack/react-query'
import { advanceApi } from '../../services/apis'
import { Card } from '../ui'
import { asArray } from '../../utils/collections'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel } from '../../utils/dates'
import { words } from '../../utils/expenses'

export function MyAdvance() {
  const query = useQuery({ queryKey: ['my-advances'], queryFn: advanceApi.mine, refetchOnMount: 'always' })
  const advances = asArray(query.data?.advances)
  if (!advances.length) return null

  return (
    <Card className="mb-5 grid max-w-2xl gap-3 p-4">
      <div>
        <p className="text-sm text-ink-600">Your advance with us</p>
        <p className="font-display text-3xl text-ink-950">{formatINR(query.data.balance)}</p>
        <p className="text-sm text-ink-600">It pays your coming rent by itself.</p>
      </div>
      <ul className="divide-y divide-line border-t border-line text-sm">
        {advances.map((a) => (
          <li key={a._id} className="py-2.5">
            <p className="text-ink-950"><strong>{formatINR(a.amount)}</strong> on {formatDate(a.receivedOn)} · {words(a.method)}</p>
            <p className="text-ink-600">Taken by {a.takenByName} · Receipt {a.receiptNumber}</p>
            {a.applied.map((x, i) => <p key={i} className="text-ink-600">{formatINR(x.amount)} paid rent for {monthLabel(x.billingMonth)}</p>)}
            {a.returns.map((x, i) => <p key={i} className="text-ink-600">{formatINR(x.amount)} returned to you on {formatDate(x.returnedOn)}</p>)}
          </li>
        ))}
      </ul>
    </Card>
  )
}
