// One property, one day: what came in, what went out, who booked, and the cash. A manager closes the day here.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { endOfDayApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, TableSkeleton, Textarea } from '../../components/ui'
import { DateInput } from '../../components/ui/DateInput'
import { MoneyRow, SumLines } from '../../components/money/MoneyRow'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { plusDays, todayIndia } from '../../utils/dates'
import { formatDate, formatDateTime, formatINR } from '../../utils/format'
import { kindLabel, rowNote } from '../../utils/cash'
import { payerName, words } from '../../utils/expenses'
import { useSaveKey } from '../../utils/saveKey'

const signed = (n) => `${n < 0 ? '−' : '+'}${formatINR(Math.abs(n))}`
const gapWords = (n) => (n ? `${formatINR(Math.abs(n))} ${n < 0 ? 'short' : 'extra'}` : 'Matches')

function DayPicker({ day, onChange }) {
  const today = todayIndia()
  const arrow = 'grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-ink-700 disabled:opacity-40'
  return (
    <div className="flex w-full items-center sm:max-w-xs gap-2">
      <button type="button" className={arrow} aria-label="The day before" onClick={() => onChange(plusDays(day, -1))}><ChevronLeft size={18} /></button>
      <div className="min-w-0 flex-1"><DateInput aria-label="Day" value={day} max={today} onChange={(e) => e.target.value && onChange(e.target.value)} /></div>
      <button type="button" className={arrow} aria-label="The day after" disabled={day >= today} onClick={() => onChange(plusDays(day, 1))}><ChevronRight size={18} /></button>
    </div>
  )
}

function MoneyCard({ title, part, empty, detail, out = false, children }) {
  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-3"><h2 className="font-display text-xl text-ink-950">{title}</h2><p className="tabular text-xl font-semibold text-ink-950">{formatINR(part.total)}</p></div>
      <p className="mt-1 text-sm text-ink-600">Cash {formatINR(part.cash)} · Online {formatINR(part.online)}{part.other ? ` · Other ${formatINR(part.other)}` : ''}</p>
      <div className="mt-2 divide-y divide-line">
        {part.entries.map((e) => <MoneyRow key={e.key} title={`${kindLabel(e)}${e.name ? ` · ${e.name}` : ''}`} detail={detail(e)} amount={e.amount} out={out} link={e.link} />)}
        {!part.entries.length ? <p className="py-2 text-sm text-ink-600">{empty}</p> : null}
      </div>
      {children}
    </Card>
  )
}

function CloseForm({ data, onDone }) {
  const qc = useQueryClient()
  const [saveKey, renew] = useSaveKey()
  const [form, setForm] = useState({ counted: '', reason: '', note: '' })
  const mine = data.cash[0]
  const gap = mine && form.counted !== '' ? Math.round((Number(form.counted) - mine.expected) * 100) / 100 : 0
  const close = useMutation({
    mutationFn: () => endOfDayApi.close(data.property._id, { day: data.day, note: form.note, ...(mine ? { counted: Number(form.counted), seen: mine.expected, reason: gap ? form.reason : null } : {}) }, saveKey),
    onSuccess: () => { toast.success('The day is closed. The owner was told.'); renew(); setForm({ counted: '', reason: '', note: '' }); qc.invalidateQueries({ queryKey: ['end-of-day'] }); onDone?.() },
    // Something may have been added meanwhile: show the new sum.
    onError: (e) => { toast.error(e.message); renew(); qc.invalidateQueries({ queryKey: ['end-of-day'] }) },
  })
  return (
    <Card className="p-5">
      <h2 className="font-display text-xl text-ink-950">{data.closings.length ? 'Close the day again' : 'Close the day'}</h2>
      <form className="stay-put mt-3 grid gap-4" onSubmit={(e) => { e.preventDefault(); close.mutate() }}>
        {mine ? (
          <>
            <Field label="Count your cash and write it (₹)" required hint={`${formatINR(mine.expected)} should be in hand${mine.places > 1 ? ', from all your properties together' : ''}.`}><Input type="number" min="0" step="any" inputMode="decimal" value={form.counted} onChange={(e) => setForm({ ...form, counted: e.target.value })} /></Field>
            {gap ? <Field label={`${gapWords(gap)}. Why?`} required><Input maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field> : null}
          </>
        ) : <p className="text-sm text-ink-600">Your cash is not being counted on this day, so nothing has to be written about it. The owner starts it on the Cash page.</p>}
        <Field label="Note"><Textarea rows={2} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        <Button type="submit" loading={close.isPending} disabled={Boolean(mine) && (form.counted === '' || (Boolean(gap) && !form.reason.trim()))}>Close the day</Button>
        <p className="text-xs text-ink-600">Closing locks nothing. Later changes show as “Changed after closing”.</p>
      </form>
    </Card>
  )
}

const BOOKING_PARTS = [['created', 'New bookings'], ['confirmed', 'Confirmed'], ['cancelled', 'Cancelled'], ['enquiries', 'Enquiries'], ['visits', 'Visits']]

function Day({ propertyId, day }) {
  const query = useQuery({ queryKey: ['end-of-day', propertyId, day], queryFn: () => endOfDayApi.get(propertyId, { day }) })
  if (query.isLoading) return <TableSkeleton rows={6} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const d = query.data
  const last = d.closings[0]
  return (
    <div className="grid gap-5">
      {last ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-2"><Badge tone="success">Closed</Badge><p className="text-sm text-ink-600">{last.byName} · {formatDateTime(last.at)}</p></div>
          {last.cash ? <p className="mt-2 text-sm text-ink-950">Counted {formatINR(last.cash.counted)} · <strong className={last.cash.difference ? 'text-danger' : 'text-success'}>{gapWords(last.cash.difference)}</strong>{last.cash.reason ? ` · ${last.cash.reason}` : ''}</p> : null}
          {last.note ? <p className="mt-1 whitespace-pre-line text-sm text-ink-600">{last.note}</p> : null}
          {d.changed.length ? (
            <div className="mt-3 rounded-xl bg-warning-bg p-3 text-sm text-warning">
              <p className="font-semibold">Changed after closing</p>
              {d.changed.map((c) => <p key={c.key}>{c.label}: {formatINR(c.then)} → {formatINR(c.now)} ({signed(c.change)})</p>)}
            </div>
          ) : null}
          {d.closings.length > 1 ? (
            <details className="mt-2 text-sm text-ink-600"><summary className="flex min-h-11 cursor-pointer items-center font-semibold text-brand">Earlier closings ({d.closings.length - 1})</summary>
              {d.closings.slice(1).map((c) => <p key={c._id} className="border-t border-line py-2">{c.byName} · {formatDateTime(c.at)}{c.cash ? ` · counted ${formatINR(c.cash.counted)} (${gapWords(c.cash.difference)})` : ''}{c.note ? ` · ${c.note}` : ''}</p>)}
            </details>
          ) : null}
        </Card>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {d.collection ? (
          <MoneyCard title="Collection" part={d.collection} empty="No money came in." detail={(e) => [words(e.method), rowNote(e)].filter(Boolean).join(' · ')}>
            {d.collection.waiting.length ? (
              <div className="mt-3 rounded-xl border border-line bg-ink-50 px-3 pt-3">
                <p className="text-sm font-semibold text-ink-950">Waiting to be verified (not in the total)</p>
                <div className="divide-y divide-line">{d.collection.waiting.map((e) => <MoneyRow key={e.key} title={e.name || 'Resident'} detail={words(e.method)} amount={e.amount} link={e.link} />)}</div>
              </div>
            ) : null}
          </MoneyCard>
        ) : null}
        {d.expenses ? <MoneyCard title="Expenses" part={d.expenses} empty="Nothing was spent." detail={(e) => [words(e.method), payerName({ paidBy: { name: e.paidByName } }), e.note].filter(Boolean).join(' · ')} /> : null}
        {d.givenBack?.entries.length ? <MoneyCard title="Money given back" part={d.givenBack} detail={(e) => words(e.method)} /> : null}
        {d.bookings ? (
          <Card className="p-5">
            <h2 className="font-display text-xl text-ink-950">Bookings</h2>
            <div className="mt-2 grid gap-3">
              {BOOKING_PARTS.map(([key, label]) => (
                <div key={key}>
                  <p className="flex justify-between text-sm text-ink-600"><span>{label}</span><strong className="text-ink-950">{d.bookings[key].length}</strong></p>
                  {d.bookings[key].map((b) => <MoneyRow key={b.key} title={b.name} detail={b.note ? words(b.note) : null} link={b.link} />)}
                </div>
              ))}
            </div>
          </Card>
        ) : null}
        {d.cash.map((c) => (
          <Card key={c.manager} className="p-5">
            <h2 className="font-display text-xl text-ink-950">{d.mayClose ? 'Your cash' : `Cash with ${c.name}`}</h2>
            {c.places > 1 ? <p className="text-sm text-ink-600">From all {c.places} properties together.</p> : null}
            <SumLines lines={[
              ['When the day began', c.began], ['Taken', c.taken], ['Spent', c.spent, 'minus'], c.givenBack ? ['Given back to residents', c.givenBack, 'minus'] : null,
              ['Handed over', c.handedOver, 'minus'], ['Should be in hand', c.expected, 'total'],
            ]} />
            {c.waiting ? <p className="text-sm text-warning">{formatINR(c.waiting)} of what was handed over waits for the owner to confirm. <Link className="font-semibold underline" to="/cash">Open Cash</Link></p> : null}
          </Card>
        ))}
      </div>
      {!d.collection && !d.expenses && !d.bookings && !d.cash.length ? <EmptyState title="Nothing to show" description="The owner has not given you payments, expenses or bookings here." /> : null}
      {d.mayClose ? <CloseForm key={`${propertyId}-${day}`} data={d} /> : null}
    </div>
  )
}

export function EndOfDayPage() {
  const manager = useAuthStore((s) => s.user)?.role === 'PROPERTY_MANAGER'
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [params, setParams] = useSearchParams()
  const day = params.get('day') && params.get('day') <= todayIndia() ? params.get('day') : todayIndia()
  const query = useQuery({ queryKey: ['end-of-day', 'list', day], queryFn: () => endOfDayApi.list({ day }) })
  const places = query.data?.properties || []
  const has = (id) => (places.some((p) => p._id === id) ? id : '')
  const chosen = has(params.get('property')) || (params.get('property') === 'all' ? '' : has(current)) || (places.length === 1 ? places[0]._id : '')
  const go = (next) => setParams({ day, ...(params.get('property') ? { property: params.get('property') } : {}), ...next }, { replace: true })
  const excel = useMutation({ mutationFn: () => endOfDayApi.excel(chosen, day), onError: (e) => toast.error(e.message) })

  return (
    <div>
      <PageHeader title="End of day" description={manager ? 'Check the day, count your cash and close it.' : 'What came in and went out on one day.'} actions={chosen ? <Button variant="secondary" loading={excel.isPending} onClick={() => excel.mutate()}><Download size={16} aria-hidden="true" /> Excel</Button> : null} />
      <div className="mb-5 grid gap-3 sm:flex sm:flex-wrap sm:items-center">
        <DayPicker day={day} onChange={(next) => go({ day: next })} />
        {places.length > 1 ? (
          <div className="w-full sm:max-w-xs">
            <Select aria-label="Property" value={chosen} onChange={(e) => go({ property: e.target.value || 'all' })}>
              <option value="">All properties</option>
              {places.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </div>
        ) : null}
      </div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !places.length ? <EmptyState title="No property yet" description="You are not assigned to a property." /> : null}
      {chosen ? <Day propertyId={chosen} day={day} /> : null}
      {!chosen && places.length ? (
        <Card className="p-5">
          <h2 className="font-semibold text-ink-950">{query.data.closed} of {places.length} closed on {formatDate(day)}</h2>
          <ul className="mt-2 divide-y divide-line">
            {places.map((p) => (
              <li key={p._id}>
                <button type="button" className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left" onClick={() => go({ property: p._id })}>
                  <span className="min-w-0"><span className="block break-words font-medium text-ink-950">{p.name}</span>{p.closed ? <span className="block text-xs text-ink-600">{p.closed.byName} · {formatDateTime(p.closed.at)}</span> : null}</span>
                  <span className="flex shrink-0 items-center gap-1"><Badge tone={p.closed ? 'success' : 'neutral'}>{p.closed ? 'Closed' : 'Not closed'}</Badge><ChevronRight size={16} className="text-ink-400" aria-hidden="true" /></span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}
