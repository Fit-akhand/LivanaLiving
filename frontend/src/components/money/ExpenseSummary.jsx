// "Where did the money go?": the expenses of a period added up by place, kind, payee and person.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { advanceApi, expenseApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, Field, Input, Select, StatCard, TableSkeleton } from '../ui'
import { ExpenseBreakdown } from './ExpenseBreakdown'
import { canSeeAdvances } from './Advances'
import { useAuthStore } from '../../store/authStore'
import { asArray } from '../../utils/collections'
import { downloadCsv } from '../../utils/csv'
import { formatDate, formatINR, nameOf } from '../../utils/format'
import { todayIndia } from '../../utils/dates'
import { printArea } from '../../utils/print'
import { categoryLabel, payerName, person, roleWord, words } from '../../utils/expenses'
import { DateInput } from '../ui/DateInput'

const lastDay = (month) => {
  const [year, number] = month.split('-').map(Number)
  return `${month}-${String(new Date(Date.UTC(year, number, 0)).getUTCDate()).padStart(2, '0')}`
}

const periodFor = (choice, today = todayIndia()) => {
  const [year, month] = today.split('-').map(Number)
  if (choice === 'LAST_MONTH') {
    const previous = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`
    return { from: `${previous}-01`, to: lastDay(previous) }
  }
  // April to March.
  if (choice === 'YEAR') return { from: `${month >= 4 ? year : year - 1}-04-01`, to: today }
  return { from: `${today.slice(0, 7)}-01`, to: today.slice(0, 7) === today ? today : lastDay(today.slice(0, 7)) }
}

// One question answered: each line with its amount and a bar for its share.
function Breakdown({ title, rows, total, onOpen }) {
  return (
    <Card className="p-4">
      <h2 className="border-b border-line pb-2 font-semibold text-ink-950">{title}</h2>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.key} className={`py-2.5 text-sm ${onOpen ? 'relative hover:bg-ink-50' : ''}`}>
            {onOpen ? <button type="button" className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30" aria-label={`See what is in ${row.label}`} onClick={() => onOpen(row)} /> : null}
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words text-ink-950">{row.label}<span className="ml-2 text-xs text-ink-500">{row.count} {row.count === 1 ? 'entry' : 'entries'}</span></span>
              <span className="shrink-0 font-semibold tabular text-ink-950">{formatINR(row.total)}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-50" aria-hidden="true"><div className="h-full rounded-full bg-brand" style={{ width: `${total ? Math.max(2, (row.total / total) * 100) : 0}%` }} /></div>
            {row.detail ? <p className="mt-1.5 text-xs text-ink-600">{row.detail}</p> : null}
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function ExpenseSummary({ propertyId, category, payer }) {
  const [opened, setOpened] = useState(null)
  const user = useAuthStore((s) => s.user)
  const [choice, setChoice] = useState('THIS_MONTH')
  const [dates, setDates] = useState(() => periodFor('THIS_MONTH'))
  const period = choice === 'CUSTOM' ? dates : periodFor(choice)
  const valid = Boolean(period.from && period.to && period.from <= period.to)
  const scope = propertyId ? { propertyId } : {}
  const params = { ...period, ...scope, ...(category ? { category } : {}), ...(payer ? { payer } : {}) }
  const open = (title, extra = {}) => setOpened({ title, params: { ...params, ...extra } })
  const query = useQuery({ queryKey: ['expense-summary', params], queryFn: () => expenseApi.summary(params), enabled: valid, placeholderData: (previous) => previous })
  const showAdvances = canSeeAdvances(user)
  const advances = useQuery({ queryKey: ['advance-summary', { ...period, ...scope }], queryFn: () => advanceApi.summary({ ...period, ...scope }), enabled: valid && showAdvances })
  const data = query.data
  const taken = advances.data

  const download = () => {
    const rows = asArray(data.days).flatMap((day) => day.items.map((e) => ({
      date: day.date, property: nameOf(e.property), category: categoryLabel(e), paidTo: e.paidTo || '', description: e.description || '',
      method: words(e.paymentMethod), payer: payerName(e), transactionNumber: e.transactionNumber || '', bill: e.noBill ? 'No bill' : e.bills?.length ? 'Yes' : '', amount: e.amount, addedBy: person(e.recordedBy?.name, e.recordedBy?.role),
      changedBy: e.updatedBy ? person(e.updatedBy.name, e.updatedBy.role) : '',
    })))
    downloadCsv(`expenses-${period.from}-to-${period.to}`, [
      ['date', 'Date'], ['property', 'Property'], ['category', 'Category'], ['paidTo', 'Paid to / where'], ['description', 'Description'],
      ['method', 'How'], ['payer', 'Who paid'], ['transactionNumber', 'Transaction number'], ['bill', 'Bill'], ['amount', 'Amount'], ['addedBy', 'Added by'], ['changedBy', 'Last changed by'],
    ], rows)
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Period">
          <Select className="min-w-40" value={choice} onChange={(e) => { if (e.target.value === 'CUSTOM') setDates(period); setChoice(e.target.value) }}>
            <option value="THIS_MONTH">This month</option>
            <option value="LAST_MONTH">Last month</option>
            <option value="YEAR">This financial year</option>
            <option value="CUSTOM">Choose dates</option>
          </Select>
        </Field>
        {choice === 'CUSTOM' ? (
          <>
            <Field label="From"><DateInput value={dates.from} onChange={(e) => setDates({ ...dates, from: e.target.value })} /></Field>
            <Field label="To"><DateInput value={dates.to} onChange={(e) => setDates({ ...dates, to: e.target.value })} /></Field>
          </>
        ) : null}
        {data?.count ? (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={download}><Download size={16} /> Excel file</Button>
            <Button variant="secondary" onClick={printArea}><Printer size={16} /> Print or save</Button>
          </div>
        ) : null}
      </div>
      {!valid ? <p className="text-sm text-danger">Choose a first date that is not after the last one.</p> : null}
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {data && valid ? (
        <div className="print-area print-flow grid gap-4">
          <p className="text-sm font-semibold text-ink-800">{formatDate(period.from)} to {formatDate(period.to)}{category ? ` · ${words(category)} only` : ''}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="Total spent" value={formatINR(data.total)} hint={`${data.count} ${data.count === 1 ? 'entry' : 'entries'} · tap to see them`} onClick={() => open('Total spent')} />
            {taken ? <StatCard label="Advance taken from residents" value={formatINR(taken.taken)} hint={`${taken.count} ${taken.count === 1 ? 'entry' : 'entries'}`} /> : null}
          </div>
          {data.count ? (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Breakdown title="Where: by property" total={data.total} onOpen={(r) => open(r.name, { propertyId: r._id })} rows={data.byProperty.map((r) => ({ ...r, key: r._id, label: r.name, detail: r.categories.map((c) => `${words(c.category)} ${formatINR(c.total)}`).join(' · ') }))} />
              <Breakdown title="On what: by category" total={data.total} onOpen={(r) => open(r.label, { category: r.category })} rows={data.byCategory.map((r) => ({ ...r, key: r.category, label: words(r.category), count: asArray(data.days).flatMap((d) => d.items).filter((e) => e.category === r.category).length }))} />
              <Breakdown title="Paid to" total={data.total} rows={data.byPaidTo.map((r) => ({ ...r, key: r.name || '-', label: r.name || 'Not written' }))} />
              <Breakdown title="Who paid" total={data.total} onOpen={(r) => open(`Paid by: ${r.label}`, { payer: r.id })} rows={data.bySpender.map((r) => ({ ...r, key: r.id, label: r.name || 'Not written', detail: r.kind === 'ONLINE' ? 'Online payments' : '' }))} />
              <Breakdown title="Added by" total={data.total} rows={data.byPerson.map((r) => ({ ...r, key: `${r.name}-${r.role}`, label: r.name, detail: roleWord(r.role) }))} />
            </div>
          ) : <EmptyState title="No expenses in these dates" description="Choose other dates, or record an expense." />}
          {taken ? (
            <>
              <h2 className="mt-2 font-display text-xl text-ink-950">Advance rent from residents</h2>
              <p className="-mt-2 text-sm text-ink-600">In these dates: {formatINR(taken.used)} was used for rent and {formatINR(taken.returned)} was returned. Held today: {formatINR(taken.heldNow)}.</p>
              {taken.count ? (
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  <Breakdown title="Taken by" total={taken.taken} rows={taken.byPerson.map((r) => ({ ...r, key: `${r.name}-${r.role}`, label: r.name, detail: roleWord(r.role) }))} />
                  <Breakdown title="Taken at" total={taken.taken} rows={taken.byProperty.map((r) => ({ ...r, key: r.name, label: r.name }))} />
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      <ExpenseBreakdown opened={opened} onClose={() => setOpened(null)} />
    </div>
  )
}
