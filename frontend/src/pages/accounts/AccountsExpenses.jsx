// Expenses to check: open one to see everything about it, or tick many and say "This is right".
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, FilterPills, Select, TableSkeleton } from '../../components/ui'
import { LoadMore } from '../../components/tables/LoadMore'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { monthLabel } from '../../utils/dates'
import { categoryLabel, payerName, words } from '../../utils/expenses'
import { formatDate, formatDateTime, formatINR } from '../../utils/format'
import { usePages } from '../../utils/usePages'
import { AskModal, FLAGS, ScopePicker, useAccountant, useRefreshAccounts, useScope } from './shared'

const FILTERS = [['left', 'Left to check'], ['checked', 'Checked'], ['question', 'With a question'], ['flagged', 'Flagged'], ['all', 'All']]
const EMPTY = {
  left: ['Nothing left to check', 'Every entry of this month is checked.'], checked: ['Nothing checked yet', 'Entries you mark as right will be here.'],
  question: ['No open questions', 'Entries with an open question will be here.'], flagged: ['Nothing stands out', 'Entries with something missing will be here.'], all: ['No expenses', 'Nothing was spent in this month.'],
}
const FIELDS = { paymentMethod: 'paid by', expenseDate: 'date', otherType: 'type', paidBy: 'who paid', paidTo: 'paid to', transactionNumber: 'transaction number', salaryOf: 'salary for' }
const valueOf = (field, value) => (value == null || value === '' ? 'nothing' : field === 'amount' ? formatINR(value) : field === 'expenseDate' ? formatDate(value) : ['category', 'paymentMethod'].includes(field) ? words(value) : String(value))

function Marks({ e }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {e.state === 'CHECKED' ? <Badge tone="success">Checked</Badge> : null}
      {e.status === 'VOIDED' ? <Badge tone="danger">Cancelled</Badge> : null}
      {e.flags.map((f) => <Badge key={f} tone={f === 'CHANGED' ? 'danger' : 'warning'}>{FLAGS[f]}</Badge>)}
      {e.questions ? <Badge tone="info">Question open</Badge> : null}
      {!e.checkable ? <Badge>Before the start date</Badge> : null}
    </span>
  )
}

const Line = ({ label, children }) => <div className="flex justify-between gap-4 py-2 text-sm"><dt className="shrink-0 text-ink-600">{label}</dt><dd className="min-w-0 break-words text-right font-medium text-ink-950">{children}</dd></div>

function ExpenseSheet({ e, accountant, busy, onCheck, onUncheck, onAsk, onClose }) {
  const footer = accountant ? (
    <>
      <Button variant="secondary" onClick={onAsk}>Ask</Button>
      {e.state === 'CHECKED' ? <Button variant="secondary" loading={busy} onClick={onUncheck}>Take back</Button> : <Button loading={busy} disabled={!e.checkable} onClick={onCheck}>This is right</Button>}
    </>
  ) : null
  return (
    <Modal open onClose={onClose} title={formatINR(e.amount)} footer={footer}>
      <Marks e={e} />
      <dl className="mt-3 divide-y divide-line">
        <Line label="For">{categoryLabel(e)}</Line>
        <Line label="Date">{formatDate(e.expenseDate)}</Line>
        <Line label="Property">{e.property?.name}</Line>
        <Line label="Paid to">{e.paidTo || '—'}</Line>
        {e.salaryMonth ? <Line label="Salary of">{monthLabel(e.salaryMonth)}</Line> : null}
        <Line label="Paid by">{words(e.paymentMethod)}</Line>
        {e.paymentMethod !== 'CASH' ? <Line label="Transaction number">{e.transactionNumber || 'Not written'}</Line> : null}
        <Line label="Who paid">{payerName(e)}</Line>
        <Line label="Entered by">{e.enteredBy}</Line>
        {e.description ? <Line label="Note">{e.description}</Line> : null}
        {e.voidReason ? <Line label="Why cancelled">{e.voidReason}</Line> : null}
        {e.checkedAt ? <Line label={e.state === 'CHECKED' ? 'Checked by' : 'Was checked by'}>{e.checkedBy} · {formatDateTime(e.checkedAt)}</Line> : null}
      </dl>
      <h3 className="mb-2 mt-4 text-sm font-semibold text-ink-950">Bill</h3>
      {e.bills.length ? (
        <div className="grid gap-2">{e.bills.map((b) => (
          <a key={b._id} href={accountsApi.billUrl(e._id, b._id)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-line p-2 text-sm font-semibold text-brand">
            {b.mimeType === 'application/pdf' ? <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-brand-soft"><FileText size={22} aria-hidden="true" /></span> : <img src={accountsApi.billUrl(e._id, b._id)} alt="Bill" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover" />}
            Open the bill
          </a>
        ))}</div>
      ) : <p className="text-sm text-ink-600">No bill added.</p>}
      {e.changes.length ? (
        <>
          <h3 className="mb-1 mt-4 text-sm font-semibold text-ink-950">Changes</h3>
          <ul className="grid gap-2 text-sm text-ink-600">{[...e.changes].reverse().map((h, i) => (
            <li key={i}><span className="text-xs">{h.byName || '—'} · {formatDateTime(h.at)}</span>{h.changes.map((c) => <span key={c.field} className="block break-words">{(FIELDS[c.field] || c.field).replace(/^./, (x) => x.toUpperCase())}: {valueOf(c.field, c.from)} → {valueOf(c.field, c.to)}</span>)}</li>
          ))}</ul>
        </>
      ) : null}
    </Modal>
  )
}

export function AccountsExpenses() {
  const accountant = useAccountant()
  const refresh = useRefreshAccounts()
  const { params, query: scope, set } = useScope()
  const filter = EMPTY[params.get('filter')] ? params.get('filter') : 'left'
  const flag = filter === 'flagged' && FLAGS[params.get('flag')] ? params.get('flag') : ''
  const [picked, setPicked] = useState([])
  const [opened, setOpened] = useState(null)
  const [asking, setAsking] = useState(null)
  const { query, rows, total, totals } = usePages(['accounts', 'expenses', scope, filter, flag], (page) => accountsApi.expenses({ ...scope, filter, ...(flag ? { flag } : {}), page }))
  const change = (next) => { setPicked([]); set(next) }

  const check = useMutation({
    mutationFn: (list) => accountsApi.check(list.map((e) => ({ id: e._id, mark: e.mark }))),
    onSuccess: ({ checked, changed }) => { toast.success(`${checked} marked as right.${changed ? ` ${changed} changed just now: look again.` : ''}`); setPicked([]); setOpened(null); refresh() },
    onError: (e) => { toast.error(e.message); setOpened(null); refresh() },
  })
  const uncheck = useMutation({
    mutationFn: (id) => accountsApi.uncheck(id),
    onSuccess: () => { toast.success('The check was taken back.'); setOpened(null); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const ready = rows.filter((e) => e.checkable && e.state !== 'CHECKED')
  const chosen = ready.filter((e) => picked.includes(e._id))
  const allIn = ready.length > 0 && chosen.length === ready.length
  const toggle = (id) => setPicked((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]))

  return (
    <div>
      <ScopePicker />
      <FilterPills className="mb-4" value={filter} onChange={(next) => change({ filter: next, flag: '' })} options={FILTERS.map(([value, label]) => ({ value, label: totals.counts ? `${label} (${totals.counts[value]})` : label }))} />
      {filter === 'flagged' ? <div className="mb-4 sm:max-w-xs"><Select aria-label="What stands out" value={flag} onChange={(e) => change({ flag: e.target.value })}><option value="">Everything flagged</option>{Object.entries(FLAGS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></div> : null}
      {query.isLoading ? <TableSkeleton rows={6} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !rows.length ? <EmptyState title={EMPTY[filter][0]} description={EMPTY[filter][1]} /> : null}
      {rows.length ? (
        <>
          <div className="mb-2 flex min-h-11 flex-wrap items-center justify-between gap-3 text-sm">
            {accountant && ready.length ? <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold text-ink-950"><input type="checkbox" className="h-5 w-5 accent-[var(--color-brand)]" checked={allIn} onChange={() => setPicked(allIn ? [] : ready.map((e) => e._id))} />Choose all shown</label> : <span />}
            <span className="text-ink-600">Total <strong className="tabular text-ink-950">{formatINR(totals.amount)}</strong></span>
          </div>
          <Card className="divide-y divide-line">
            {rows.map((e) => (
              <div key={e._id} className="flex items-start gap-1 pr-4">
                {accountant && ready.includes(e) ? <label className="grid h-14 w-12 shrink-0 cursor-pointer place-items-center"><input type="checkbox" aria-label={`Choose ${categoryLabel(e)} ${formatINR(e.amount)}`} className="h-5 w-5 accent-[var(--color-brand)]" checked={picked.includes(e._id)} onChange={() => toggle(e._id)} /></label> : <span className="w-4 shrink-0" />}
                <button type="button" onClick={() => setOpened(e)} className="min-w-0 flex-1 py-3 text-left">
                  <span className="flex items-start justify-between gap-3"><span className="min-w-0 break-words font-medium text-ink-950">{categoryLabel(e)}{e.paidTo ? ` · ${e.paidTo}` : ''}</span><strong className={`tabular shrink-0 text-ink-950 ${e.status === 'VOIDED' ? 'line-through' : ''}`}>{formatINR(e.amount)}</strong></span>
                  <span className="mb-1.5 mt-0.5 block text-xs text-ink-600">{formatDate(e.expenseDate)} · {words(e.paymentMethod)} · {payerName(e)} · {e.property?.name}</span>
                  <Marks e={e} />
                </button>
              </div>
            ))}
          </Card>
          <LoadMore query={query} shown={rows.length} total={total} />
        </>
      ) : null}
      {chosen.length ? (
        <div className="sticky bottom-24 z-10 mt-4 flex items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-3 shadow-lg lg:bottom-4">
          <p className="text-sm font-semibold text-ink-950">{chosen.length} chosen</p>
          <Button loading={check.isPending} onClick={() => check.mutate(chosen)}>These are right</Button>
        </div>
      ) : null}
      {opened ? <ExpenseSheet e={opened} accountant={accountant} busy={check.isPending || uncheck.isPending} onCheck={() => check.mutate([opened])} onUncheck={() => uncheck.mutate(opened._id)} onAsk={() => { setAsking(opened); setOpened(null) }} onClose={() => setOpened(null)} /> : null}
      {asking ? <AskModal about={{ about: 'EXPENSE', expenseId: asking._id }} subject={`${categoryLabel(asking)}, ${formatINR(asking.amount)}, ${formatDate(asking.expenseDate)}`} personLabel={`${asking.enteredBy} (entered it)`} onClose={() => setAsking(null)} /> : null}
    </div>
  )
}
