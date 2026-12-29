import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle, Phone, Plus } from 'lucide-react'
import { enquiryApi, propertyApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, StatCard, StatusBadge, TableSkeleton, Tabs, Textarea } from '../../components/ui'
import { ALL_BEDS, BedPicker } from '../../components/money/BedPicker'
import { noReferral, referralBody, referralFrom, ReferralFields } from '../../components/referral/ReferralFields'
import { ReferralList } from '../../components/referral/ReferralList'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { toast } from '../../store/toastStore'
import { formatDate, formatDateTime, formatINR, nameOf, toInputDate } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { todayIndia } from '../../utils/dates'
import { DateInput } from '../../components/ui/DateInput'
import { useKept } from '../../utils/useKept'

const STATUS = { NEW: 'New', CONTACTED: 'Contacted', VISIT_SCHEDULED: 'Visit planned', VISITED: 'Visited', BOOKED: 'Booked', CONVERTED: 'Moved in', LOST: 'Not joining' }
// Booked and moved in happen through the booking, not by hand.
const BY_HAND = ['NEW', 'CONTACTED', 'VISIT_SCHEDULED', 'VISITED', 'LOST']
const LOST_REASONS = ['Rent too high', 'Location does not suit', 'Did not like the room', 'No bed when needed', 'Took another place', 'Stopped answering', 'Other']
const OUTCOMES = { PLANNED: 'Planned', LIKED: 'Liked it', THINKING: 'Thinking', NOT_LIKED: 'Did not like', NO_SHOW: 'Did not come' }
const SHARING = { SINGLE: 'Single', DOUBLE: 'Twin', TRIPLE: 'Triple', DORMITORY: 'Dormitory', ANY: 'Any' }
const SOURCES = { WALK_IN: 'Walk-in', PHONE: 'Phone call', WHATSAPP: 'WhatsApp', REFERRAL: 'Referral', WEBSITE: 'Public page', OTHER: 'Other' }

const blank = (propertyId) => ({ propertyId, name: '', phone: '', gender: '', sharing: '', moveInDate: '', source: 'PHONE', message: '' })

function AddModal({ open, onClose, properties, defaultProperty, onDone }) {
  const [form, setForm] = useState(() => blank(defaultProperty))
  const [referral, setReferral] = useState(noReferral)
  const needsReferral = form.source === 'REFERRAL'
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const create = useMutation({
    mutationFn: () => enquiryApi.create({ ...form, ...(needsReferral ? { referral: referralBody(referral) } : {}), propertyId: form.propertyId || defaultProperty || properties[0]?._id, gender: form.gender || null, sharing: form.sharing || null, moveInDate: form.moveInDate || null }),
    onSuccess: () => { toast.success('Enquiry added.'); setForm(blank(defaultProperty)); setReferral(noReferral()); onDone(); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  return (
    <Modal open={open} wide title="Add an enquiry" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="add-enquiry" loading={create.isPending}>Add</Button></>}>
      <form id="add-enquiry" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (needsReferral && !referralBody(referral)) { toast.error('Say who referred them.'); return } create.mutate() }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required><Input value={form.name} onChange={set('name')} required minLength={2} maxLength={100} /></Field>
          <Field label="Mobile number" required><Input type="tel" value={form.phone} onChange={set('phone')} required maxLength={16} /></Field>
          <Field label="Property" required>
            <Select value={form.propertyId || defaultProperty || properties[0]?._id || ''} onChange={set('propertyId')}>
              {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="How did they reach you?"><Select value={form.source} onChange={set('source')}>{Object.entries(SOURCES).filter(([k]) => k !== 'WEBSITE').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Sharing wanted"><Select value={form.sharing} onChange={set('sharing')}><option value="">—</option>{Object.entries(SHARING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Wants to move in on"><DateInput value={form.moveInDate} onChange={set('moveInDate')} /></Field>
          <Field label="Gender"><Select value={form.gender} onChange={set('gender')}><option value="">—</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></Select></Field>
        </div>
        {needsReferral ? <ReferralFields value={referral} onChange={setReferral} /> : null}
        <Field label="What they asked"><Textarea rows={2} value={form.message} onChange={set('message')} maxLength={1000} /></Field>
      </form>
    </Modal>
  )
}

// Why someone is not joining. Needed before a lead is closed.
function LostReason({ saving, onSave, onCancel }) {
  const [reason, setReason] = useState('')
  const [detail, setDetail] = useState('')
  const text = [reason === 'Other' ? '' : reason, detail.trim()].filter(Boolean).join(': ')
  return (
    <form className="grid gap-3 rounded-xl border border-danger/40 p-3" onSubmit={(e) => { e.preventDefault(); if (text) onSave(text) }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Why are they not joining?" required><Select value={reason} onChange={(e) => setReason(e.target.value)} required><option value="">Choose a reason</option>{LOST_REASONS.map((r) => <option key={r}>{r}</option>)}</Select></Field>
        <Field label="Details" required={reason === 'Other'}><Input value={detail} onChange={(e) => setDetail(e.target.value)} required={reason === 'Other'} maxLength={150} /></Field>
      </div>
      <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit" size="sm" variant="danger" loading={saving} disabled={!text}>Mark not joining</Button></div>
    </form>
  )
}

// Who referred this lead, with a way to add or correct it.
function LeadReferral({ enquiry, editable, saving, onSave }) {
  const [form, setForm] = useState(null)
  const r = enquiry.referral
  if (form) {
    return (
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); const body = referralBody(form); if (!body) { toast.error('Say who referred them.'); return } onSave(body, () => setForm(null)) }}>
        <ReferralFields value={form} onChange={setForm} />
        <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="secondary" onClick={() => setForm(null)}>Cancel</Button><Button type="submit" size="sm" loading={saving}>Save referral</Button></div>
      </form>
    )
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-ink-700">
        {r ? <><strong>Referred by {r.tenant?.name || r.name}</strong> · {r.tenant?.phone || r.phone} · {r.tenant ? 'resident' : 'not a resident'}{r.reward ? ` · reward ${formatINR(r.reward)}` : ' · no reward'}{r.applied ? ` (${formatINR(r.applied)} given)` : ''}</> : 'Not a referral.'}
      </p>
      {editable ? <Button size="sm" variant="secondary" onClick={() => setForm(referralFrom(r))}>{r ? 'Change referral' : 'Add referral'}</Button> : null}
    </div>
  )
}

// The rooms this person was shown and what they thought.
function Visits({ enquiry, editable, onSaved }) {
  const blankVisit = { on: todayIndia(), roomId: '', bedId: '', outcome: 'LIKED', note: '' }
  const [form, setForm] = useState(blankVisit)
  const [open, setOpen] = useState(false)
  const done = (data) => { onSaved(data); setOpen(false); setForm(blankVisit); toast.success('Visit saved.') }
  const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
  const add = useMutation({
    mutationFn: () => enquiryApi.addVisit(enquiry._id, { on: form.on, outcome: form.outcome, note: form.note, ...(form.roomId ? { roomId: form.roomId } : {}), ...(form.bedId ? { bedId: form.bedId } : {}) }),
    onSuccess: done,
    onError: fail,
  })
  const change = useMutation({ mutationFn: ({ visitId, outcome }) => enquiryApi.updateVisit(enquiry._id, visitId, { outcome }), onSuccess: done, onError: fail })
  // A date in the future can only be planned.
  const future = form.on > todayIndia()

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-ink-950">Room visits</h3>
        {editable && !open ? <Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Plus size={15} /> Add visit</Button> : null}
      </div>
      {enquiry.visits?.map((v) => (
        <div key={v._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-ink-50 p-3 text-sm">
          <div>
            <p className="font-medium text-ink-950">{formatDate(v.on)} · {v.roomNumber ? `Room ${v.roomNumber}${v.bedNumber ? ` · Bed ${v.bedNumber}` : ''}` : 'Room not noted'}</p>
            <p className="text-xs text-ink-500">Shown by {v.byName || '—'}{v.note ? ` · ${v.note}` : ''}</p>
          </div>
          {editable ? <Select className="w-auto" aria-label="Visit result" value={v.outcome} onChange={(e) => change.mutate({ visitId: v._id, outcome: e.target.value })}>{Object.entries(OUTCOMES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select> : <span>{OUTCOMES[v.outcome]}</span>}
        </div>
      ))}
      {!enquiry.visits?.length && !open ? <p className="text-sm text-ink-500">No visit recorded.</p> : null}
      {open ? (
        <form className="grid gap-3 rounded-xl border border-line p-3" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Visit date" required><DateInput value={form.on} onChange={(e) => setForm({ ...form, on: e.target.value, outcome: e.target.value > todayIndia() ? 'PLANNED' : form.outcome })} required /></Field>
            <Field label="Result"><Select value={future ? 'PLANNED' : form.outcome} disabled={future} onChange={(e) => setForm({ ...form, outcome: e.target.value })}>{Object.entries(OUTCOMES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select></Field>
          </div>
          <BedPicker emptyLabel="Not noted" propertyId={enquiry.property?._id} roomId={form.roomId} bedId={form.bedId} show={ALL_BEDS} allow={ALL_BEDS} onChange={(v) => setForm({ ...form, ...v })} />
          <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={500} placeholder="e.g. Wants a window bed" /></Field>
          <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" size="sm" loading={add.isPending}>Save visit</Button></div>
        </form>
      ) : null}
    </div>
  )
}

function DetailModal({ id, onClose, onDone, editable }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['enquiry', id], queryFn: () => enquiryApi.get(id), enabled: Boolean(id) })
  const [note, setNote] = useState('')
  const [closing, setClosing] = useState(false)
  const update = useMutation({
    mutationFn: (body) => enquiryApi.update(id, body),
    onSuccess: (data) => { qc.setQueryData(['enquiry', id], data); setNote(''); setClosing(false); onDone(); toast.success('Saved.') },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const remove = useMutation({
    mutationFn: () => enquiryApi.remove(id),
    onSuccess: () => { qc.removeQueries({ queryKey: ['enquiry', id] }); setRemoving(false); onDone(); onClose(); toast.success('Enquiry removed.') },
    onError: (err) => toast.error(err.message),
  })
  const canRemove = can(useAuthStore.getState().user, PERMISSIONS.MANAGE_BOOKINGS)
  const [removing, setRemoving] = useState(false)
  const e = query.data
  const digits = String(e?.phone || '').replace(/\D/g, '')
  const openBooking = e?.booking && ['PENDING', 'CONFIRMED'].includes(e.booking.status)
  const saved = (data) => { qc.setQueryData(['enquiry', id], data); onDone() }

  return (
    <Modal open={Boolean(id)} wide title={e?.name || 'Enquiry'} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {query.isError ? <p className="text-sm text-danger">{query.error.message}</p> : null}
      {e ? (
        <div className="grid gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-600">{nameOf(e.property)} · {SOURCES[e.source]} · {formatDateTime(e.createdAt)}</p>
            <StatusBadge status={e.status} />
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`tel:${e.phone}`}><Button size="sm" variant="secondary"><Phone size={15} /> {e.phone}</Button></a>
            <a href={`https://wa.me/${digits}?text=${encodeURIComponent(`Hi ${e.name}, thank you for asking about ${nameOf(e.property)}.`)}`} target="_blank" rel="noreferrer"><Button size="sm" variant="secondary"><MessageCircle size={15} /> WhatsApp</Button></a>
            {editable && e.status !== 'CONVERTED' && !openBooking ? <Button size="sm" onClick={() => navigate(`/bookings/new?enquiryId=${e._id}`)}>Book a room</Button> : null}
            {openBooking ? <Button size="sm" onClick={() => navigate(`/bookings/${e.booking._id}`)}>Open booking</Button> : null}
            {e.tenant ? <Link to={`/tenants/${e.tenant._id}`} className="self-center text-sm text-brand hover:underline">Open tenant: {e.tenant.name}</Link> : null}
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-ink-500">Sharing</dt><dd>{SHARING[e.sharing] || '—'}</dd></div>
            <div><dt className="text-ink-500">Move in</dt><dd>{e.moveInDate ? formatDate(e.moveInDate) : '—'}</dd></div>
            {e.message ? <div className="sm:col-span-2"><dt className="text-ink-500">Message</dt><dd>{e.message}</dd></div> : null}
          </dl>
          {editable ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Status">
                <Select value={closing ? 'LOST' : e.status} disabled={openBooking || e.status === 'CONVERTED'} onChange={(ev) => { if (ev.target.value === 'LOST') { setClosing(true); return } setClosing(false); update.mutate({ status: ev.target.value }) }}>{Object.entries(STATUS).filter(([k]) => BY_HAND.includes(k) || k === e.status).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              </Field>
              <Field label="Call again on"><DateInput value={e.followUpOn ? toInputDate(e.followUpOn) : ''} onChange={(ev) => update.mutate({ followUpOn: ev.target.value || null })} /></Field>
            </div>
          ) : null}
          {closing ? <LostReason saving={update.isPending} onCancel={() => setClosing(false)} onSave={(lostReason) => update.mutate({ status: 'LOST', lostReason })} /> : null}
          {e.status === 'LOST' && e.lostReason ? <p className="text-sm text-ink-700"><strong>Not joining:</strong> {e.lostReason}</p> : null}
          <LeadReferral enquiry={e} editable={editable} saving={update.isPending} onSave={(referral, close) => update.mutate({ referral }, { onSuccess: close })} />
          {canRemove && !openBooking && !e.tenant && !['BOOKED', 'CONVERTED'].includes(e.status) ? (
            <div className="flex justify-end"><Button type="button" size="sm" variant="danger" onClick={() => setRemoving(true)}>Remove</Button></div>
          ) : null}
          <ConfirmDialog
            open={removing}
            title="Remove this enquiry?"
            description={`${e.name} will no longer show in enquiries, counts or reports.`}
            cancelLabel="No"
            confirmLabel="Yes, remove"
            danger
            loading={remove.isPending}
            onClose={() => setRemoving(false)}
            onConfirm={() => remove.mutate()}
          />
          <Visits enquiry={e} editable={editable} onSaved={saved} />
          <div className="grid gap-2">
            <h3 className="font-semibold text-ink-950">Notes</h3>
            {e.notes.map((n) => <p key={n._id} className="rounded-lg bg-ink-50 p-3 text-sm">{n.text}<span className="mt-1 block text-xs text-ink-500">{n.byName || 'Note'} · {formatDateTime(n.at)}</span></p>)}
            {!e.notes.length ? <p className="text-sm text-ink-500">No notes yet.</p> : null}
            {editable ? (
              <form className="flex gap-2" onSubmit={(ev) => { ev.preventDefault(); if (note.trim()) update.mutate({ note: note.trim() }) }}>
                <Input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Add a note" maxLength={1000} />
                <Button type="submit" variant="secondary" loading={update.isPending} disabled={!note.trim()}>Add</Button>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}
    </Modal>
  )
}

export function EnquiryPage() {
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const [tab, setTab] = useKept('tab', 'OPEN')
  const [search, setSearch] = useKept('search', '')
  const [addOpen, setAddOpen] = useState(false)
  const [openId, setOpenId] = useState(null)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list, retry: false })
  const params = { status: tab === 'REFERRALS' ? 'OPEN' : tab, ...(currentPropertyId ? { propertyId: currentPropertyId } : {}), ...(search.trim() ? { search: search.trim() } : {}) }
  const query = useQuery({ queryKey: ['enquiries', params], queryFn: () => enquiryApi.list(params), placeholderData: (previous) => previous })
  const refresh = () => qc.invalidateQueries({ queryKey: ['enquiries'] })
  const editable = can(user, PERMISSIONS.MANAGE_BOOKINGS)
  const counts = query.data?.counts || {}
  const openCount = (counts.NEW || 0) + (counts.CONTACTED || 0) + (counts.VISIT_SCHEDULED || 0) + (counts.VISITED || 0)
  const funnel = query.data?.funnel
  const rows = asArray(query.data?.enquiries)
  const today = todayIndia()

  return (
    <div>
      <PageHeader
        title="Enquiries"
        description="People asking about a bed, from your public page, calls and visits."
        actions={editable ? <Button onClick={() => setAddOpen(true)}><Plus size={16} /> Add enquiry</Button> : null}
      />
      {funnel ? (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[['Leads', funnel.total], ['Saw a room', funnel.visited], ['Booked', funnel.booked], ['Moved in', funnel.movedIn]].map(([label, n]) => <StatCard key={label} label={label} value={n} hint={funnel.total && label !== 'Leads' ? `${Math.round((n / funnel.total) * 100)}% of leads` : ''} />)}
        </div>
      ) : null}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'OPEN', label: `Open (${openCount})` },
          ...Object.entries(STATUS).map(([id, label]) => ({ id, label: `${label} (${counts[id] || 0})` })),
          { id: 'ALL', label: 'All' },
          { id: 'REFERRALS', label: 'Referral rewards' },
        ]}
      />
      {tab === 'REFERRALS' ? <div className="mt-4 grid gap-3"><ReferralList propertyId={currentPropertyId} /></div> : null}
      <div className={tab === 'REFERRALS' ? 'hidden' : 'contents'}>
      <div className="mt-4 max-w-sm"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or phone" aria-label="Search enquiries" /></div>
      <div className="mt-4 grid gap-3">
        {query.isLoading ? <TableSkeleton rows={3} /> : null}
        {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
        {rows.map((e) => {
          const due = e.followUpOn && toInputDate(e.followUpOn) <= today && !['CONVERTED', 'LOST'].includes(e.status)
          return (
            <button key={e._id} type="button" className="text-left" onClick={() => setOpenId(e._id)}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4 transition hover:border-brand">
                <div>
                  <p className="font-semibold text-ink-950">{e.name} <span className="font-normal text-ink-600">· {e.phone}</span></p>
                  <p className="text-sm text-ink-600">{nameOf(e.property)}{e.sharing ? ` · ${SHARING[e.sharing]} sharing` : ''}{e.moveInDate ? ` · from ${formatDate(e.moveInDate)}` : ''} · {SOURCES[e.source]} · {formatDate(e.createdAt)}</p>
                  {due ? <p className="text-xs font-semibold text-warning">Call again today</p> : null}
                  {e.status === 'LOST' && e.lostReason ? <p className="text-xs text-ink-500">Reason: {e.lostReason}</p> : null}
                </div>
                <StatusBadge status={e.status} />
              </Card>
            </button>
          )
        })}
        {query.data && !rows.length ? <EmptyState title="No enquiries here" description="Add a lead when someone calls or walks in, or publish your public page so people can send enquiries." action={editable ? <Button onClick={() => setAddOpen(true)}><Plus size={16} /> Add enquiry</Button> : null} /> : null}
      </div>
      </div>
      <AddModal open={addOpen} onClose={() => setAddOpen(false)} properties={asArray(properties.data)} defaultProperty={currentPropertyId} onDone={refresh} />
      <DetailModal key={openId || 'none'} id={openId} onClose={() => setOpenId(null)} onDone={refresh} editable={editable} />
    </div>
  )
}
