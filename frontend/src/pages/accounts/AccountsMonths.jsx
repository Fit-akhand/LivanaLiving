// Month end: the accountant sends a month, the owner approves it. Sent or closed is locked.
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ChevronRight, Download, Lock } from 'lucide-react'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Select, TableSkeleton, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { SumLines } from '../../components/money/MoneyRow'
import { toast } from '../../store/toastStore'
import { monthLabel } from '../../utils/dates'
import { words } from '../../utils/expenses'
import { formatDate, formatDateTime, formatINR } from '../../utils/format'
import { useRefreshAccounts, useScope, useSetup } from './shared'

const STATUS = { OPEN: ['neutral', 'Open'], SENT: ['warning', 'Sent to the owner'], CLOSED: ['success', 'Closed'] }
const DID = { SENT: 'Sent to the owner', TAKEN_BACK: 'Taken back', SENT_BACK: 'Sent back', APPROVED: 'Approved and closed', OPENED: 'Opened again' }
const POT = { SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money' }
// Where each blocker or note is looked at.
const PAGE = { EXPENSES: ['expenses', { filter: 'left' }], CASH: ['cash'], STATEMENT: ['bank'], LINES: ['bank', { filter: 'open' }], QUESTIONS: ['questions'] }
const FIGURE = {
  rent: 'Rent', 'rent.thisMonth': 'Rent of this month', 'rent.older': 'Rent of older months', 'rent.coming': 'Rent of coming months', 'rent.total': 'All rent', 'kept.security': 'Security kept', 'kept.booking': 'Booking money kept',
  income: 'Income', expensesTotal: 'Expenses', salaries: 'Salaries', left: 'What is left', elsewhere: 'Paid from money held at another property',
}
const PART = { begin: 'at the beginning', received: 'received', fromBooking: 'from booking money', toSecurity: 'became security', used: 'used for rent', back: 'given back', kept: 'kept', end: 'at the end' }
const FLOW = { CASH: 'Cash', ONLINE: 'Bank', OTHER: 'Other' }
const figureName = (path) => {
  const [group, a, b] = path.split('.')
  if (FIGURE[path]) return FIGURE[path]
  if (group === 'held') return `${POT[a]} ${PART[b]}`
  if (group === 'flow') return `${FLOW[a]} ${b}`
  return group === 'expenses' ? words(a) : path
}

const Block = ({ title, children, className = '' }) => <Card className={`p-5 ${className}`}><h2 className="mb-1 font-display text-xl text-ink-950">{title}</h2>{children}</Card>

function Todo({ rows, icon: Icon, tone }) {
  const { open } = useScope()
  return (
    <ul className="divide-y divide-line">{rows.map((r) => {
      const body = <><Icon size={18} className={`shrink-0 ${tone}`} aria-hidden="true" /><span className="min-w-0 flex-1 text-sm text-ink-950">{r.text}</span></>
      const to = PAGE[r.key]
      return <li key={r.text}>{to ? <button type="button" onClick={() => open(...to)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left hover:text-brand">{body}<ChevronRight size={16} className="shrink-0 text-ink-400" aria-hidden="true" /></button> : <div className="flex min-h-12 items-center gap-3 py-2">{body}</div>}</li>
    })}</ul>
  )
}

function Held({ held }) {
  const pots = Object.keys(POT)
  const rows = [['At the beginning', 'begin'], ['Received', 'received', '+'], ['From booking money', 'fromBooking', '+'], ['Used for rent', 'used', '−'], ['Became security', 'toSecurity', '−'], ['Given back', 'back', '−'], ['Kept', 'kept', '−'], ['At the end', 'end']]
    .filter(([, key]) => ['begin', 'end'].includes(key) || pots.some((p) => held[p][key]))
  return (
    <>
      <p className="text-sm text-ink-600">This money belongs to residents. It is income only when it pays rent or is kept.</p>
      <div className="mt-2 grid gap-x-8 gap-y-4 lg:grid-cols-3">{pots.map((pot) => (
        <div key={pot}>
          <h3 className="mt-2 text-sm font-semibold text-ink-950">{POT[pot]}</h3>
          <dl className="divide-y divide-line text-sm">{rows.filter(([, key]) => ['begin', 'end'].includes(key) || held[pot][key]).map(([label, key, sign]) => <div key={key} className={`flex justify-between gap-3 py-2 ${key === 'end' ? 'font-bold text-ink-950' : ''}`}><dt className={key === 'end' ? '' : 'text-ink-600'}>{label}</dt><dd className="tabular shrink-0 text-ink-950">{sign ? `${sign} ` : ''}{formatINR(held[pot][key])}</dd></div>)}</dl>
        </div>
      ))}</div>
    </>
  )
}

function NoteModal({ title, hint, label, action, onClose }) {
  const [note, setNote] = useState('')
  return (
    <Modal open onClose={onClose} title={title} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={action.isPending} disabled={note.trim().length < 2} onClick={() => action.mutate(note.trim())}>{label}</Button></>}>
      <p className="mb-4 text-sm text-ink-600">{hint}</p>
      <Field label="Reason" required><Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  )
}

function Month({ propertyId, month }) {
  const refresh = useRefreshAccounts()
  const [asking, setAsking] = useState('')
  const query = useQuery({ queryKey: ['accounts', 'month', propertyId, month], queryFn: () => accountsApi.month(propertyId, month) })
  const step = (action, said) => ({
    mutationFn: (note) => accountsApi.monthStep(propertyId, month, action, typeof note === 'string' ? { note } : {}),
    onSuccess: () => { toast.success(said); setAsking(''); refresh() },
    onError: (e) => { toast.error(e.message); setAsking(''); refresh() },
  })
  const send = useMutation(step('send', 'Sent to the owner.'))
  const takeBack = useMutation(step('take-back', 'Taken back. The month is open again.'))
  const approve = useMutation(step('approve', 'Approved. The month is closed.'))
  const sendBack = useMutation(step('send-back', 'Sent back to the accountant.'))
  const reopen = useMutation(step('open', 'The month is open again.'))
  const excel = useMutation({ mutationFn: () => accountsApi.monthExcel(propertyId, month), onError: () => toast.error('The Excel file could not be made. Please try again.') })
  if (query.isLoading) return <TableSkeleton rows={8} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const d = query.data
  const f = d.figures
  const [tone, label] = STATUS[d.status]
  const locked = d.status !== 'OPEN'
  return (
    <div className="grid min-w-0 gap-5">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-display text-2xl text-ink-950">{monthLabel(month)}</h2><p className="text-sm text-ink-600">{d.property.name}</p></div>
          <Badge tone={tone}>{label}</Badge>
        </div>
        {locked ? <p className="mt-3 flex gap-2 text-sm text-ink-600"><Lock size={16} className="mt-0.5 shrink-0" aria-hidden="true" />No money dated in this month can be added, changed or removed.</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {d.maySend ? <Button loading={send.isPending} onClick={() => send.mutate()}>Send to the owner</Button> : null}
          {d.mayApprove ? <><Button loading={approve.isPending} onClick={() => approve.mutate()}>Approve and close</Button><Button variant="secondary" onClick={() => setAsking('back')}>Send back</Button></> : null}
          {d.mayTakeBack ? <Button variant="secondary" loading={takeBack.isPending} onClick={() => takeBack.mutate()}>Take it back</Button> : null}
          <Button variant="secondary" loading={excel.isPending} onClick={() => excel.mutate()}><Download size={16} aria-hidden="true" />Excel for the CA</Button>
          {d.mayOpen ? <Button variant="secondary" onClick={() => setAsking('open')}>Open again</Button> : null}
        </div>
      </Card>
      {d.blockers.length ? <Block title="Do this first"><Todo rows={d.blockers} icon={AlertTriangle} tone="text-danger" /></Block> : null}
      {d.changed.length ? (
        <Block title="Different from what was sent">
          <ul className="divide-y divide-line text-sm">{d.changed.map((c) => <li key={c.path} className="flex flex-wrap justify-between gap-x-3 py-2"><span className="text-ink-950">{figureName(c.path)}</span><span className="tabular text-ink-600">{formatINR(c.from)} → <strong className="text-danger">{formatINR(c.to)}</strong></span></li>)}</ul>
        </Block>
      ) : null}
      {d.worth.length ? <Block title="Worth a look"><p className="text-sm text-ink-600">These do not stop the month.</p><Todo rows={d.worth} icon={AlertTriangle} tone="text-warning" /></Block> : !d.blockers.length ? <p className="flex items-center gap-2 text-sm font-medium text-success"><CheckCircle2 size={18} aria-hidden="true" />Everything is done for this month.</p> : null}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Block title="Income">
          <SumLines lines={[[`Rent for ${monthLabel(month)}`, f.rent.thisMonth], ['Rent for older months', f.rent.older], ['Rent for coming months', f.rent.coming], f.kept.security ? ['Security kept', f.kept.security] : null, f.kept.booking ? ['Booking money kept', f.kept.booking] : null, ['Total income', f.income, 'total']]} />
        </Block>
        <Block title="Expenses and salaries">
          <SumLines lines={[...Object.entries(f.expenses).sort((a, b) => b[1] - a[1]).map(([type, amount]) => [words(type), amount]), ['Total expenses', f.expensesTotal, 'total'], ['Salaries', f.salaries], ['What is left', f.left, 'total']]} />
        </Block>
      </div>
      <Block title="Money held for residents"><Held held={f.held} /></Block>
      <Block title="How the money moved">
        <table className="mt-1 w-full text-sm"><thead><tr className="text-left text-ink-600"><th className="py-2 font-medium" scope="col"><span className="sr-only">Way</span></th><th className="py-2 text-right font-medium" scope="col">In</th><th className="py-2 text-right font-medium" scope="col">Out</th></tr></thead>
          <tbody className="divide-y divide-line">{Object.entries(FLOW).map(([key, name]) => <tr key={key}><th scope="row" className="py-2 text-left font-medium text-ink-950">{name}</th><td className="tabular py-2 text-right text-ink-950">{formatINR(f.flow[key].in)}</td><td className="tabular py-2 text-right text-ink-950">{formatINR(f.flow[key].out)}</td></tr>)}</tbody></table>
      </Block>
      {d.history.length ? <Block title="History"><ul className="divide-y divide-line text-sm">{d.history.map((h, i) => <li key={i} className="py-2"><span className="font-medium text-ink-950">{DID[h.action]}</span><span className="block text-xs text-ink-600">{h.byName || '—'} · {formatDateTime(h.at)}</span>{h.note ? <span className="mt-0.5 block break-words text-ink-600">{h.note}</span> : null}</li>)}</ul></Block> : null}
      {asking === 'back' ? <NoteModal title="Send it back" hint="The month opens again, and the accountant reads your reason." label="Send back" action={sendBack} onClose={() => setAsking('')} /> : null}
      {asking === 'open' ? <NoteModal title={`Open ${monthLabel(month)} again`} hint="Money in this month can be changed again. The accountant has to send it once more." label="Open again" action={reopen} onClose={() => setAsking('')} /> : null}
    </div>
  )
}

export function AccountsMonths() {
  const { params, propertyId, set } = useScope()
  const setup = useSetup()
  const places = setup.data?.properties || []
  const place = places.some((p) => p._id === propertyId) ? propertyId : places[0]?._id
  const list = useQuery({ queryKey: ['accounts', 'months', place], queryFn: () => accountsApi.months(place), enabled: Boolean(place) })
  const months = list.data?.months || []
  // Without a chosen month: one that waits for the owner, then the oldest that is not closed.
  const past = months.filter((m) => !m.running)
  const month = months.find((m) => m.month === params.get('month'))?.month || (past.findLast((m) => m.status === 'SENT') || past.findLast((m) => m.status === 'OPEN') || months[0])?.month
  if (setup.isLoading || list.isLoading) return <TableSkeleton rows={6} />
  const failed = [setup, list].find((q) => q.isError)
  if (failed) return <ErrorState message={failed.error.message} onRetry={failed.refetch} />
  if (!place) return <EmptyState title="No property yet" description="The properties you look after will be here." />
  return (
    <div>
      <div className="mb-4 grid gap-3 sm:max-w-lg sm:grid-cols-2">
        {places.length > 1 ? <Field label="Property"><Select value={place} onChange={(e) => set({ property: e.target.value })}>{places.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select></Field> : null}
        {months.length ? <Field label="Month"><Select value={month} onChange={(e) => set({ month: e.target.value })}>{months.map((m) => <option key={m.month} value={m.month}>{monthLabel(m.month)}: {m.running ? 'running now' : STATUS[m.status][1].toLowerCase()}</option>)}</Select></Field> : null}
      </div>
      {month ? <Month key={`${place}|${month}`} propertyId={place} month={month} /> : <EmptyState title="Months cannot be closed yet" description="The start date for the accounts is not set yet." />}
      {list.data?.from ? <p className="mt-4 text-xs text-ink-600">Accounts are kept from {formatDate(list.data.from)}.</p> : null}
    </div>
  )
}
