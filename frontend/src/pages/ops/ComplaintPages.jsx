import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Plus, Send, X } from 'lucide-react'
import { complaintApi } from '../../services/apis'
import { Badge, Button, Card, ErrorState, Field, FilterPills, Input, PageHeader, Select, Skeleton, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { LoadMore } from '../../components/tables/LoadMore'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { formatDateTime, nameOf } from '../../utils/format'
import { useKept } from '../../utils/useKept'
import { usePages } from '../../utils/usePages'

export const COMPLAINT_CATS = ['ELECTRICAL', 'PLUMBING', 'CLEANING', 'FURNITURE', 'AC', 'WIFI', 'SECURITY', 'MAINTENANCE', 'OTHER']
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT']
const SHORT = { AC: 'AC', WIFI: 'Wi-Fi' }
export const say = (value) => SHORT[value] || String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
const TONES = { OPEN: 'info', ASSIGNED: 'info', IN_PROGRESS: 'info', RESOLVED: 'warning', CLOSED: 'success', CANCELLED: 'neutral' }
const HOURS = { URGENT: 'fix in 4 hours', HIGH: 'fix in 24 hours', MEDIUM: 'fix in 48 hours', LOW: 'fix in 72 hours' }
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

// Where it stands, and how much time is left or how late it is.
function State({ complaint: c }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone={TONES[c.status]}>{c.status === 'RESOLVED' ? 'Fixed? Waiting' : say(c.status)}</Badge>
      {c.late ? <Badge tone="danger">Late by {c.late}</Badge> : null}
    </span>
  )
}

/* ------------------------------------------------------------ the team's list */

const TABS = [['OPEN', 'Open'], ['LATE', 'Late'], ['WAITING', 'Waiting for the resident'], ['ALL', 'All']]
const EMPTY = { OPEN: 'No open complaints', LATE: 'Nothing is late', WAITING: 'Nobody has to answer', ALL: 'No complaints yet' }

export function ComplaintListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [tab, setTab] = useKept('tab', 'OPEN')
  const { query, rows, total, first } = usePages(['complaints', 'page', { tab, propertyId }], (page) => complaintApi.page({ tab, page, ...(propertyId ? { propertyId } : {}) }))
  return (
    <div>
      <PageHeader title="Complaints" actions={can(user, PERMISSIONS.MANAGE_COMPLAINTS) ? <Link to="/complaints/new"><Button><Plus size={16} aria-hidden="true" /> New complaint</Button></Link> : null} />
      <FilterPills className="mb-4" label="Complaints" options={TABS.map(([value, label]) => ({ value, label: first ? `${label} (${first.counts[value]})` : label }))} value={tab} onChange={setTab} />
      <DataTable
        loading={query.isLoading}
        error={rows.length ? null : query.error}
        onRetry={query.refetch}
        rows={rows}
        rowTo={(c) => `/complaints/${c._id}`}
        emptyTitle={EMPTY[tab]}
        emptyDescription={tab === 'WAITING' ? 'When you mark a complaint as fixed, the resident says here if it really is.' : 'Complaints from residents and your team appear here.'}
        columns={[
          { key: 'title', header: 'Complaint', render: (c) => <span>{c.title}{c.late ? <span className="block text-xs font-semibold text-danger">Late by {c.late}</span> : null}{c.reopened ? <span className="block text-xs font-normal text-danger">Opened again {c.reopened === 1 ? 'once' : `${c.reopened} times`}</span> : null}</span> },
          { key: 'tenant', header: 'Who', render: (c) => (c.tenant ? `${c.tenant.name}${c.room ? ` · Room ${c.room.roomNumber}` : ''}` : c.room ? `Room ${c.room.roomNumber}` : 'Building') },
          { key: 'property', header: 'Property', render: (c) => nameOf(c.property) },
          { key: 'category', header: 'Type', render: (c) => `${say(c.category)} · ${say(c.priority)}` },
          { key: 'assignedTo', header: 'With', render: (c) => nameOf(c.assignedTo, 'Nobody yet') },
          { key: 'createdAt', header: 'Since', render: (c) => formatDateTime(c.createdAt) },
          { key: 'status', header: 'Status', render: (c) => <State complaint={{ ...c, late: null }} /> },
        ]}
      />
      <LoadMore query={query} shown={rows.length} total={total} />
    </div>
  )
}

/* --------------------------------------------------------- the resident's list */

export function TenantComplaintsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { query, rows, total } = usePages(['complaints', 'mine'], (page) => complaintApi.page({ tab: 'ALL', page }))
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ title: '', description: '', category: 'MAINTENANCE', priority: 'MEDIUM' })
  const create = useMutation({
    mutationFn: () => complaintApi.create(form),
    onSuccess: (c) => { toast.success('Complaint sent. You can add a photo now.'); qc.invalidateQueries({ queryKey: ['complaints'] }); navigate(`/tenant/complaints/${c._id}`) },
    onError: fail,
  })
  return (
    <div>
      <PageHeader title="Complaints" description="Tell us what is not working. You see here what happens with it." actions={<Button onClick={() => setOpen(true)}><Plus size={16} aria-hidden="true" /> New complaint</Button>} />
      <DataTable
        loading={query.isLoading}
        error={rows.length ? null : query.error}
        onRetry={query.refetch}
        rows={rows}
        rowTo={(c) => `/tenant/complaints/${c._id}`}
        emptyTitle="No complaints"
        emptyDescription="If something is broken or not clean, press “New complaint”."
        columns={[
          { key: 'title', header: 'Complaint' },
          { key: 'category', header: 'Type', render: (c) => say(c.category) },
          { key: 'createdAt', header: 'Sent', render: (c) => formatDateTime(c.createdAt) },
          { key: 'status', header: 'Status', render: (c) => (c.status === 'RESOLVED' ? <Badge tone="warning">Is it fixed?</Badge> : <Badge tone={TONES[c.status]}>{say(c.status)}</Badge>) },
        ]}
      />
      <LoadMore query={query} shown={rows.length} total={total} />
      <Modal open={open} title="New complaint" onClose={() => setOpen(false)} footer={<Button type="submit" form="complaint" loading={create.isPending}>Send</Button>}>
        <form id="complaint" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <Field label="What is wrong?" required htmlFor="c-title"><Input id="c-title" required minLength={3} maxLength={150} placeholder="e.g. Fan is not working" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Tell us more" required htmlFor="c-text"><Textarea id="c-text" required minLength={5} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type" htmlFor="c-type"><Select id="c-type" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{COMPLAINT_CATS.map((c) => <option key={c} value={c}>{say(c)}</option>)}</Select></Field>
            <Field label="How urgent?" htmlFor="c-urgent"><Select id="c-urgent" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{PRIORITIES.map((c) => <option key={c} value={c}>{say(c)}</option>)}</Select></Field>
          </div>
        </form>
      </Modal>
    </div>
  )
}

/* ------------------------------------------------------------- one complaint */

const eventTitle = (e) => ({
  CREATED: 'Complaint made', ASSIGNED: `Given to ${e.text}`, CHANGED: `Changed: ${e.text}`,
  STATUS: `Marked ${e.text}`, FIXED_YES: 'Yes, it is fixed', FIXED_NO: 'No, not fixed',
}[e.kind])

function Story({ complaint }) {
  return (
    <Card className="p-5">
      <h2 className="font-display text-xl text-ink-950">What happened</h2>
      <ol className="mt-3 divide-y divide-line">
        {complaint.history.map((e, i) => (
          <li key={e._id || i} className="py-3">
            {e.kind === 'MESSAGE' ? null : <p className={`font-medium ${e.kind === 'FIXED_NO' ? 'text-danger' : e.kind === 'FIXED_YES' ? 'text-success' : 'text-ink-950'}`}>{eventTitle(e)}</p>}
            {['MESSAGE', 'FIXED_YES', 'FIXED_NO'].includes(e.kind) && e.text ? <p className="whitespace-pre-wrap break-words text-ink-950">{e.text}</p> : null}
            {e.hasPhoto ? (
              <a href={complaintApi.photoUrl(complaint._id, e._id)} target="_blank" rel="noopener noreferrer" className="mt-2 block w-fit">
                <img src={complaintApi.photoUrl(complaint._id, e._id)} alt={`Photo from ${e.byName || 'this complaint'}`} loading="lazy" className="h-40 w-40 rounded-xl border border-line object-cover" />
              </a>
            ) : null}
            <p className="mt-1 text-xs text-ink-600">{e.byName ? `${e.byName}${e.byResident ? ' (resident)' : ''} · ` : ''}{formatDateTime(e.at)}</p>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function Write({ id, onDone }) {
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState(null)
  const send = useMutation({
    mutationFn: () => complaintApi.message(id, { text: text.trim(), photo }),
    onSuccess: () => { setText(''); setPhoto(null); onDone() },
    onError: fail,
  })
  return (
    <Card className="p-5">
      <form className="stay-put grid gap-3" onSubmit={(e) => { e.preventDefault(); send.mutate() }}>
        <Field label="Write a message" htmlFor="message"><Textarea id="message" className="min-h-20" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {photo ? (
            <Button variant="secondary" className="min-w-0 max-w-full" onClick={() => setPhoto(null)}><span className="min-w-0 max-w-40 truncate">{photo.name}</span> <X size={16} aria-label="Remove the photo" /></Button>
          ) : (
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm font-medium text-ink-950 focus-within:ring-4 focus-within:ring-brand/20">
              <ImagePlus size={16} aria-hidden="true" /> Add a photo
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { setPhoto(e.target.files?.[0] || null); e.target.value = '' }} />
            </label>
          )}
          <Button type="submit" loading={send.isPending} disabled={!text.trim() && !photo}><Send size={16} aria-hidden="true" /> Send</Button>
        </div>
      </form>
    </Card>
  )
}

function Answer({ id, onDone }) {
  const [no, setNo] = useState(false)
  const [note, setNote] = useState('')
  const answer = useMutation({
    mutationFn: (fixed) => complaintApi.answer(id, { fixed, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: (_, fixed) => { toast.success(fixed ? 'Thank you. The complaint is closed.' : 'Thank you. We will look at it again.'); setNo(false); onDone() },
    onError: fail,
  })
  return (
    <Card className="grid gap-3 border-brand p-5">
      <h2 className="font-display text-xl text-ink-950">Is it fixed now?</h2>
      {no ? (
        <>
          <Field label="What is still wrong?" htmlFor="still"><Textarea id="still" className="min-h-20" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setNo(false)}>Back</Button><Button loading={answer.isPending} onClick={() => answer.mutate(false)}>Send</Button></div>
        </>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <Button loading={answer.isPending} onClick={() => answer.mutate(true)}>Yes, it is fixed</Button>
          <Button variant="secondary" disabled={answer.isPending} onClick={() => setNo(true)}>No, not fixed</Button>
        </div>
      )}
    </Card>
  )
}

const ROLES = { BUSINESS_OWNER: 'Owner', PROPERTY_MANAGER: 'Manager', STAFF: 'Staff' }
const STEPS = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'], ASSIGNED: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'], IN_PROGRESS: ['RESOLVED', 'CANCELLED'], RESOLVED: ['CLOSED', 'IN_PROGRESS'],
}
const STEP_NAMES = { IN_PROGRESS: 'Work has started', RESOLVED: 'It is fixed', CANCELLED: 'Cancel it', CLOSED: 'Close without an answer' }

function Manage({ complaint: c, onDone }) {
  const [step, setStep] = useState('')
  const [notes, setNotes] = useState('')
  const working = ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(c.status)
  const people = useQuery({ queryKey: ['complaint-assignees', c._id], queryFn: () => complaintApi.assignees(c._id), enabled: working })
  const assign = useMutation({ mutationFn: (assignedTo) => complaintApi.assign(c._id, { assignedTo }), onSuccess: () => { toast.success('Saved.'); onDone() }, onError: fail })
  const change = useMutation({
    mutationFn: () => complaintApi.changeStatus(c._id, { status: step, ...(step === 'RESOLVED' && notes.trim() ? { resolutionNotes: notes.trim() } : {}) }),
    onSuccess: () => { toast.success(step === 'RESOLVED' && c.tenant ? 'Saved. The resident is asked if it is fixed.' : 'Saved.'); setStep(''); setNotes(''); onDone() },
    onError: fail,
  })
  return (
    <Card className="grid gap-4 p-5">
      {working ? (
        <Field label="Who does it" htmlFor="who" error={people.isError ? people.error.message : undefined}>
          <Select id="who" value={c.assignedTo?._id || ''} disabled={people.isLoading || assign.isPending} onChange={(e) => e.target.value && assign.mutate(e.target.value)}>
            <option value="">{people.isLoading ? 'Loading…' : 'Choose a person'}</option>
            {(people.data || []).map((p) => <option key={p._id} value={p._id}>{p.name} · {ROLES[p.role]}</option>)}
          </Select>
        </Field>
      ) : null}
      <Field label="Next step"><FilterPills label="Next step" options={STEPS[c.status].map((s) => ({ value: s, label: STEP_NAMES[s] }))} value={step} onChange={setStep} /></Field>
      {step === 'RESOLVED' ? <Field label="What was done" htmlFor="done"><Textarea id="done" className="min-h-20" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field> : null}
      {step ? <Button className="justify-self-end" loading={change.isPending} onClick={() => change.mutate()}>Save</Button> : null}
    </Card>
  )
}

export function ComplaintDetailPage() {
  const { complaintId } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const resident = user?.role === 'TENANT'
  const [del, setDel] = useState(false)
  const query = useQuery({ queryKey: ['complaint', complaintId], queryFn: () => complaintApi.get(complaintId), refetchInterval: 60000 })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['complaint', complaintId] }); qc.invalidateQueries({ queryKey: ['complaints'] }) }
  const home = resident ? '/tenant/complaints' : '/complaints'
  const remove = useMutation({
    mutationFn: () => complaintApi.remove(complaintId),
    onSuccess: () => { toast.success('Complaint deleted.'); qc.invalidateQueries({ queryKey: ['complaints'] }); navigate(home, { replace: true }) },
    onError: fail,
  })

  if (query.isLoading) return <Skeleton className="h-96 w-full" />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const c = query.data
  const manages = !resident && can(user, PERMISSIONS.MANAGE_COMPLAINTS)
  const closed = ['CLOSED', 'CANCELLED'].includes(c.status)
  const mayDelete = resident ? c.status === 'OPEN' : manages && user.role !== 'STAFF'

  return (
    <div className="mx-auto grid max-w-2xl grid-cols-1 gap-4">
      <PageHeader title={c.title} actions={mayDelete ? <Button variant="secondary" className="text-danger" onClick={() => setDel(true)}>Delete</Button> : null} />
      {resident && c.status === 'RESOLVED' ? <Answer id={c._id} onDone={refresh} /> : null}
      <Card className="p-5">
        <State complaint={c} />
        <p className="mt-3 whitespace-pre-wrap break-words text-ink-950">{c.description}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm [&_dd]:text-ink-950 [&_dt]:text-xs [&_dt]:text-ink-600">
          {resident ? null : <div><dt>Resident</dt><dd>{c.tenant ? <Link to={`/tenants/${c.tenant._id}`} className="text-brand hover:underline">{c.tenant.name}</Link> : 'Building'}</dd></div>}
          <div><dt>Place</dt><dd>{nameOf(c.property)}{c.room ? ` · Room ${c.room.roomNumber}` : ''}{c.bed ? ` · Bed ${c.bed.bedNumber}` : ''}</dd></div>
          <div><dt>Type</dt><dd>{say(c.category)}</dd></div>
          <div><dt>How urgent</dt><dd>{say(c.priority)}: {HOURS[c.priority]}</dd></div>
          {c.dueBy ? <div><dt>{c.late ? 'Late' : 'Time left'}</dt><dd className={c.late ? 'font-semibold !text-danger' : ''}>{c.late ? `Late by ${c.late}` : c.left}</dd></div> : null}
          <div><dt>With</dt><dd>{nameOf(c.assignedTo, 'Nobody yet')}</dd></div>
          {c.reopened ? <div><dt>Opened again</dt><dd>{c.reopened === 1 ? 'Once' : `${c.reopened} times`}</dd></div> : null}
        </dl>
      </Card>
      {manages && !closed ? <Manage complaint={c} onDone={refresh} /> : null}
      <Story complaint={c} />
      {closed ? <p className="text-center text-sm text-ink-600">This complaint is {c.status.toLowerCase()}.</p> : resident || manages ? <Write id={c._id} onDone={refresh} /> : null}
      <ConfirmDialog open={del} title="Delete this complaint?" description="Its messages and photos are deleted too. This cannot be undone." confirmLabel="Delete" danger loading={remove.isPending} onClose={() => setDel(false)} onConfirm={() => remove.mutate()} />
    </div>
  )
}
