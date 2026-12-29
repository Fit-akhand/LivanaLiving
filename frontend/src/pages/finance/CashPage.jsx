// Cash with managers. The owner sees everyone; a manager sees only their own cash.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { cashApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, StatCard, TableSkeleton, Textarea } from '../../components/ui'
import { DateInput } from '../../components/ui/DateInput'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { MoneyRow, SumLines } from '../../components/money/MoneyRow'
import { useAuthStore } from '../../store/authStore'
import { isOwnerRole } from '../../config/authz'
import { toast } from '../../store/toastStore'
import { todayIndia } from '../../utils/dates'
import { formatDate, formatINR } from '../../utils/format'
import { kindLabel, rowNote } from '../../utils/cash'
import { useSaveKey } from '../../utils/saveKey'

const STATUS = { WAITING: ['warning', 'Waiting for the owner'], RECEIVED: ['success', 'Received'], REFUSED: ['danger', 'Not received'] }
const refreshCash = (qc) => { for (const key of ['cash', 'end-of-day', 'change-log']) qc.invalidateQueries({ queryKey: [key] }) }

function StartModal({ person, onClose }) {
  const qc = useQueryClient()
  const [form, setForm] = useState({ day: person.startDay || todayIndia(), amount: person.start != null ? String(person.start) : '' })
  const save = useMutation({
    mutationFn: () => cashApi.start(person._id, { day: form.day, amount: Number(form.amount) }),
    onSuccess: () => { toast.success(`Cash of ${person.name} is being counted.`); refreshCash(qc); onClose() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Modal open onClose={onClose} title={person.started ? 'Change the start' : `Start counting for ${person.name}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!form.day || form.amount === '' || Number(form.amount) < 0} onClick={() => save.mutate()}>{person.started ? 'Save' : 'Start counting'}</Button></>}>
      <div className="grid gap-4">
        <Field label="Count from" required><DateInput value={form.day} max={todayIndia()} onChange={(e) => setForm({ ...form, day: e.target.value })} /></Field>
        <Field label="Cash they held when that day began (₹)" required hint="Write 0 if they held nothing."><Input type="number" min="0" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        <p className="text-sm text-ink-600">From that day the app adds the cash they take and takes off the cash they spend, from what is already entered. Nothing before that day is counted.</p>
      </div>
    </Modal>
  )
}

function HandoverModal({ person, owner, onClose }) {
  const qc = useQueryClient()
  const [saveKey] = useSaveKey()
  const [form, setForm] = useState({ amount: '', day: todayIndia(), note: '' })
  const free = Math.max(0, person.inHand - person.waiting)
  const save = useMutation({
    mutationFn: () => cashApi.handOver({ ...(owner ? { managerId: person._id } : {}), amount: Number(form.amount), day: form.day, note: form.note }, saveKey),
    onSuccess: () => { toast.success(owner ? 'Saved as received.' : 'Saved. The owner will confirm it.'); refreshCash(qc); onClose() },
    onError: (e) => toast.error(e.message),
  })
  const tooMuch = Number(form.amount) > free
  return (
    <Modal open onClose={onClose} title={owner ? `Cash received from ${person.name}` : 'Give cash to the owner'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!(Number(form.amount) > 0) || tooMuch || !form.day} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-4">
        <Field label="Amount (₹)" required error={tooMuch ? `Only ${formatINR(free)} can be handed over.` : undefined} hint={`${formatINR(free)} can be handed over.`}><Input type="number" min="1" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        <Field label="Day"><DateInput value={form.day} min={person.startDay} max={todayIndia()} onChange={(e) => setForm({ ...form, day: e.target.value })} /></Field>
        <Field label="Note"><Input maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        {!owner ? <p className="text-sm text-ink-600">It stays in your cash until the owner presses “I received it”.</p> : null}
      </div>
    </Modal>
  )
}

function RefuseModal({ handover, onClose }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: () => cashApi.answer(handover._id, { received: false, reason }),
    onSuccess: () => { toast.success('Saved. The cash is still with the manager.'); refreshCash(qc); onClose() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Modal open onClose={onClose} title="Not received" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={save.isPending} disabled={!reason.trim()} onClick={() => save.mutate()}>Not received</Button></>}>
      <p className="mb-3 text-sm text-ink-600">{formatINR(handover.amount)} of {formatDate(handover.day)} stays with the manager.</p>
      <Field label="Reason" required><Textarea maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  )
}

function Answer({ handover }) {
  const qc = useQueryClient()
  const [refusing, setRefusing] = useState(false)
  const accept = useMutation({
    mutationFn: () => cashApi.answer(handover._id, { received: true }),
    onSuccess: () => { toast.success('Saved as received.'); refreshCash(qc) },
    onError: (e) => { toast.error(e.message); refreshCash(qc) },
  })
  return (
    <div className="flex flex-wrap gap-2">
      <Button loading={accept.isPending} onClick={() => accept.mutate()}>I received it</Button>
      <Button variant="secondary" disabled={accept.isPending} onClick={() => setRefusing(true)}>Not received</Button>
      {refusing ? <RefuseModal handover={handover} onClose={() => setRefusing(false)} /> : null}
    </div>
  )
}

function Everyone({ onOpen }) {
  const [starting, setStarting] = useState(null)
  const query = useQuery({ queryKey: ['cash', 'everyone'], queryFn: cashApi.everyone })
  if (query.isLoading) return <TableSkeleton rows={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const { people, waiting, totalInHand } = query.data
  return (
    <div className="grid gap-5">
      {waiting.length ? (
        <Card className="p-5">
          <h2 className="font-semibold text-ink-950">Did you receive this cash?</h2>
          <ul className="mt-2 divide-y divide-line">
            {waiting.map((h) => (
              <li key={h._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <p className="min-w-0 text-sm text-ink-600"><strong className="text-base text-ink-950">{formatINR(h.amount)}</strong> from {h.name}<span className="block text-xs">{formatDate(h.day)}{h.note ? ` · ${h.note}` : ''}</span></p>
                <Answer handover={h} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <div className="max-w-sm"><StatCard label="Cash with managers" value={formatINR(totalInHand)} hint="What they should be holding now" /></div>
      <DataTable
        rows={people} emptyTitle="No managers yet" emptyDescription="Add a manager first. Then you can count the cash they hold."
        onRowClick={(p) => (p.started ? onOpen(p._id) : setStarting(p))}
        columns={[
          { key: 'name', header: 'Manager', render: (p) => p.name },
          { key: 'inHand', header: 'In hand', render: (p) => (p.started ? <strong>{formatINR(p.inHand)}</strong> : '—') },
          { key: 'waiting', header: 'Waiting for you', render: (p) => (p.started ? formatINR(p.waiting) : '—') },
          { key: 'since', header: 'Counted from', render: (p) => (p.started ? formatDate(p.startDay) : 'Not started') },
          { key: 'status', header: 'Status', render: (p) => (p.left ? <Badge tone="danger">Left, still holds cash</Badge> : p.started ? <Badge tone="success">Counting</Badge> : <Badge>Start counting</Badge>) },
        ]}
      />
      {starting ? <StartModal person={starting} onClose={() => setStarting(null)} /> : null}
    </div>
  )
}

function Book({ managerId, owner }) {
  const [month, setMonth] = useState(todayIndia().slice(0, 7))
  const [open, setOpen] = useState('')
  const [refusing, setRefusing] = useState(null)
  const query = useQuery({ queryKey: ['cash', 'book', managerId || 'me', month], queryFn: () => cashApi.book({ month, ...(managerId ? { managerId } : {}) }), placeholderData: (old) => old })
  if (query.isLoading) return <TableSkeleton rows={5} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const b = query.data
  const person = { ...b, _id: b.manager._id, name: b.manager.name }
  if (!b.started) return <EmptyState title="Counting has not started" description={owner ? 'Say from which day to count and how much they held.' : 'The owner starts it, with the day and the cash you held then.'} action={owner ? <><Button onClick={() => setOpen('start')}>Start counting</Button>{open ? <StartModal person={person} onClose={() => setOpen('')} /> : null}</> : null} />
  const days = [...new Set(b.entries.map((e) => e.day))]
  return (
    <div className="grid gap-5">
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <p className="text-sm text-ink-600">{owner ? `${person.name} should have in hand now` : 'You should have in hand now'}</p>
          <p className="tabular mt-1 font-display text-4xl font-semibold text-ink-950">{formatINR(b.inHand)}</p>
          {b.waiting ? <p className="mt-2 text-sm text-warning">{formatINR(b.waiting)} of it was handed over and waits for {owner ? 'your answer' : 'the owner'}.</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => setOpen('give')}>{owner ? 'I received cash' : 'Give cash to the owner'}</Button>
            {owner ? <Button variant="secondary" onClick={() => setOpen('start')}>Change the start</Button> : null}
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="mb-1 font-semibold text-ink-950">How it is worked out</h2>
          <SumLines lines={[
            [`Held on ${formatDate(b.startDay)}`, b.start], ['Cash taken', b.taken], ['Cash spent', b.spent, 'minus'], ['Given back to residents', b.givenBack, 'minus'],
            ['Given to the owner', b.handedOver, 'minus'], ['In hand', b.inHand, 'total'],
          ]} />
        </Card>
      </div>
      <div className="sm:max-w-xs"><Field label="Month"><Input type="month" value={month} max={todayIndia().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field></div>
      {b.handovers.length ? (
        <Card className="p-5">
          <h2 className="font-semibold text-ink-950">Handovers to the owner</h2>
          <ul className="mt-1 divide-y divide-line">
            {b.handovers.map((h) => (
              <li key={h._id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0"><p className="font-semibold text-ink-950">{formatINR(h.amount)} <span className="font-normal text-ink-600">· {formatDate(h.day)}</span></p><p className="break-words text-xs text-ink-600">{h.reason ? `Reason: ${h.reason}` : h.note || (h.decidedByName ? `Confirmed by ${h.decidedByName}` : `Written by ${h.byName}`)}</p></div>
                {h.status === 'WAITING' && owner ? <Answer handover={h} /> : (
                  <span className="flex flex-wrap items-center gap-2"><Badge tone={STATUS[h.status][0]}>{STATUS[h.status][1]}</Badge>
                    {h.status === 'RECEIVED' && owner ? <button type="button" className="min-h-11 px-1 text-sm font-semibold text-danger hover:underline" onClick={() => setRefusing(h)}>Not received</button> : null}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {days.length ? days.map((day) => (
        <Card key={day} className="px-5 py-3">
          <h2 className="pt-1 text-sm font-semibold text-ink-600">{formatDate(day)}</h2>
          <div className="divide-y divide-line">{b.entries.filter((e) => e.day === day).map((e) => <MoneyRow key={e.key} title={`${kindLabel(e)}${e.name ? ` · ${e.name}` : ''}`} detail={[rowNote(e), e.propertyName].filter(Boolean).join(' · ')} amount={e.amount} out={e.out} link={e.link} />)}</div>
        </Card>
      )) : <EmptyState title="No cash in this month" description="Cash taken, spent and handed over will be listed here by itself." />}
      {open === 'start' ? <StartModal person={person} onClose={() => setOpen('')} /> : null}
      {open === 'give' ? <HandoverModal person={person} owner={owner} onClose={() => setOpen('')} /> : null}
      {refusing ? <RefuseModal handover={refusing} onClose={() => setRefusing(null)} /> : null}
    </div>
  )
}

export function CashPage() {
  const owner = isOwnerRole(useAuthStore((s) => s.user)?.role)
  const [params, setParams] = useSearchParams()
  const managerId = params.get('manager')
  return (
    <div>
      {owner && managerId ? <button type="button" className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand" onClick={() => setParams({})}><ArrowLeft size={16} aria-hidden="true" /> Everyone</button> : null}
      <PageHeader title={owner ? 'Cash with managers' : 'My cash'} description="Worked out from the payments and expenses already entered. Nothing is written twice." />
      {owner && !managerId ? <Everyone onOpen={(id) => setParams({ manager: id })} /> : <Book managerId={owner ? managerId : null} owner={owner} />}
    </div>
  )
}
