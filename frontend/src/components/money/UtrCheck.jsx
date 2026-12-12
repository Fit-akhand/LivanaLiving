import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Button, Field, Input } from '../ui'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel } from '../../utils/dates'

const KIND = { RENT: 'Rent', ADVANCE: 'Advance rent', SECURITY: 'Security' }

// Compare one transaction number with what the bank statement shows.
export function UtrCheck() {
  const [reference, setReference] = useState('')
  const [bank, setBank] = useState('')
  const check = useMutation({ mutationFn: () => paymentApi.utr(reference.trim()), onError: (e) => toast.error(e.errors?.[0]?.message || e.message) })
  const data = check.data
  const diff = data ? Math.round((Number(bank) - data.total) * 100) / 100 : 0
  return (
    <details className="rounded-xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-semibold text-ink-950">Check a UTR against the bank statement</summary>
      <form className="mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); check.mutate() }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="UTR"><Input value={reference} onChange={(e) => { setReference(e.target.value); check.reset() }} required autoComplete="off" /></Field>
          <Field label="Amount in the bank (₹)"><Input type="number" inputMode="decimal" min="1" value={bank} onChange={(e) => setBank(e.target.value)} required /></Field>
        </div>
        <div><Button type="submit" variant="secondary" loading={check.isPending}>Check</Button></div>
      </form>
      {data ? (
        <div className="mt-3 text-sm" role="status">
          <p className={`font-semibold ${diff === 0 ? 'text-success' : 'text-danger'}`}>
            {diff === 0 ? 'Matches.' : diff > 0 ? `The bank shows ${formatINR(diff)} more than the app.` : `The app has ${formatINR(-diff)} more than the bank.`}
          </p>
          <ul className="mt-1 divide-y divide-line">
            {data.parts.map((p, i) => (
              <li key={i} className="flex justify-between gap-3 py-1.5">
                <span>{p.tenantName} · {KIND[p.kind]}{p.billingMonth ? ` ${monthLabel(p.billingMonth)}` : ''} · {formatDate(p.date)}{p.status === 'PENDING' ? ' · waiting to verify' : ''}</span>
                <strong className="tabular">{formatINR(p.amount)}</strong>
              </li>
            ))}
          </ul>
          {data.parts.length ? null : <p className="text-ink-600">Nothing is recorded under this number.</p>}
        </div>
      ) : null}
    </details>
  )
}
