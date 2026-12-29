import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, BedDouble, Phone, Plus } from 'lucide-react'
import { bookingApi, enquiryApi, onboardingApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, TableSkeleton, Tabs, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { BedPicker } from '../../components/money/BedPicker'
import { OnlineRequests } from '../../components/booking/OnlineRequests'
import { ListedPrice } from '../../components/pricing/ListedPrice'
import { BookingPapers, hasPapers, papersBody, PapersFields, papersForm, PhotoPicker } from '../../components/booking/BookingPapers'
import { missingPersonDetails } from '../../utils/licence'
import { IdCheck } from '../../components/booking/IdCheck'
import { AgreementTerms, termsBody, termsFrom } from '../../components/booking/AgreementTerms'
import { PaymentSummary } from '../../components/money/PaymentSummary'
import { noReferral, referralBody, ReferralFields } from '../../components/referral/ReferralFields'
import { METHODS, MoneyFields, moneyBody, noMoney } from '../../components/money/MoneyFields'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { toast } from '../../store/toastStore'
import { formatDate, formatDateTime, formatINR, nameOf, toInputDate } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { useSaveKey } from '../../utils/saveKey'
import { todayIndia } from '../../utils/dates'
import { DateInput } from '../../components/ui/DateInput'
import { useKept } from '../../utils/useKept'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
const STATUS = { PENDING: ['Token pending', 'warning'], CONFIRMED: ['Confirmed', 'success'], COMPLETED: ['Moved in', 'info'], CANCELLED: ['Cancelled', 'danger'], EXPIRED: ['Expired', 'danger'] }
const isOpen = (b) => ['PENDING', 'CONFIRMED'].includes(b?.status)
const BookingBadge = ({ status }) => <Badge tone={STATUS[status]?.[1]}>{STATUS[status]?.[0] || status}</Badge>

const SOURCES = { WALK_IN: 'Walk-in', PHONE: 'Phone call', WHATSAPP: 'WhatsApp', REFERRAL: 'Referral', OTHER: 'Other' }

// People who have moved in but still have something missing.
function IncompleteList({ query }) {
  if (query.isLoading) return <TableSkeleton rows={3} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const items = asArray(query.data?.items)
  if (!items.length) return <EmptyState title="Every move-in is complete" description="ID, agreement and payments are all in for people who moved in through a booking." />
  return items.map((item) => (
    <Card key={item.tenant._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-950">{item.tenant.name} <span className="font-normal text-ink-600">· {item.tenant.phone}</span></p>
        <p className="text-sm text-ink-600">{nameOf(item.property)} · moved in {formatDate(item.movedInOn)}{item.movedInBy ? ` by ${item.movedInBy}` : ''}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">{item.missing.map((m) => <Badge key={m.key} tone="warning">{m.label}</Badge>)}</div>
      </div>
      <Link to={`/tenants/${item.tenant._id}/onboarding`}><Button size="sm">Complete</Button></Link>
    </Card>
  ))
}

// Everything a booking, bed or lead change can affect.
const useRefreshBookings = () => {
  const qc = useQueryClient()
  return () => ['bookings', 'booking', 'bed-options', 'enquiries', 'enquiry', 'tenants', 'beds', 'incomplete'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
}

function When({ booking }) {
  if (!isOpen(booking)) return <>{formatDate(booking.expectedMoveInDate)}</>
  const day = toInputDate(booking.expectedMoveInDate)
  const today = todayIndia()
  return (
    <>
      {formatDate(booking.expectedMoveInDate)}
      {day === today ? <strong className="ml-1 text-warning">· today</strong> : day < today ? <strong className="ml-1 text-danger">· overdue</strong> : null}
    </>
  )
}

const place = (b) => (b.bed ? `Room ${b.room?.roomNumber} · Bed ${b.bed.bedNumber}` : b.room ? `Room ${b.room.roomNumber} · bed to be chosen` : 'Bed to be chosen')

export function BookingListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [tab, setTab] = useKept('tab', 'OPEN')
  const [search, setSearch] = useKept('search', '')
  const [page, setPage] = useState(1)
  const params = { status: tab, page, ...(propertyId ? { propertyId } : {}), ...(search.trim() ? { search: search.trim() } : {}) }
  const showIncomplete = tab === 'INCOMPLETE'
  const query = useQuery({ queryKey: ['bookings', params], queryFn: () => bookingApi.list({ ...params, status: showIncomplete ? 'OPEN' : tab }), placeholderData: (previous) => previous })
  const seesTenants = can(user, PERMISSIONS.VIEW_TENANTS)
  const incomplete = useQuery({ queryKey: ['incomplete', propertyId], queryFn: () => onboardingApi.incomplete(propertyId ? { propertyId } : {}), enabled: seesTenants, retry: false })
  const counts = query.data?.counts || {}
  const rows = asArray(query.data?.bookings)
  const pages = query.data?.pagination?.totalPages || 1

  return (
    <div>
      <PageHeader
        title="Bookings"
        description="People who have booked and are yet to move in. Take the token, then allocate the bed when they arrive."
        actions={can(user, PERMISSIONS.MANAGE_BOOKINGS) ? <Link to="/bookings/new"><Button><Plus size={16} /> New booking</Button></Link> : null}
      />
      <OnlineRequests propertyId={propertyId} />
      <Tabs
        value={tab}
        onChange={(v) => { setTab(v); setPage(1) }}
        tabs={[
          { id: 'OPEN', label: `To move in (${(counts.PENDING || 0) + (counts.CONFIRMED || 0)})` },
          ...(seesTenants ? [{ id: 'INCOMPLETE', label: `Incomplete move-ins (${incomplete.data?.total ?? '…'})` }] : []),
          { id: 'COMPLETED', label: `Moved in (${counts.COMPLETED || 0})` },
          { id: 'CANCELLED', label: `Cancelled (${counts.CANCELLED || 0})` },
          { id: 'ALL', label: 'All' },
        ]}
      />
      {showIncomplete ? <div className="mt-4 grid gap-3"><IncompleteList query={incomplete} /></div> : null}
      <div className={showIncomplete ? 'hidden' : 'contents'}>
      <div className="mt-4 max-w-sm"><Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} placeholder="Search name or phone" aria-label="Search bookings" /></div>
      <div className="mt-4 grid gap-3">
        {query.isLoading ? <TableSkeleton rows={3} /> : null}
        {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
        {rows.map((b) => (
          <Card key={b._id} className="grid gap-3 p-4 sm:flex sm:items-center sm:justify-between">
            <Link to={`/bookings/${b._id}`} className="min-w-0 hover:text-brand sm:flex-1">
              <p className="font-semibold text-ink-950">{b.person.name || '—'} <span className="font-normal text-ink-600">· {b.person.phone}</span></p>
              <p className="text-sm text-ink-600">{nameOf(b.property)} · {place(b)}</p>
              <p className="text-sm text-ink-600">Move in <When booking={b} /> · Token {formatINR(b.tokenPaid)}{b.amount ? ` of ${formatINR(b.amount)}` : ''}</p>
            </Link>
            {/* The state on the left, the button on the right. */}
            <div className="flex min-h-11 items-center justify-between gap-3">
              <BookingBadge status={b.status} />
              {isOpen(b) && b.can.moveIn ? <Link to={`/bookings/${b._id}/move-in`}><Button size="sm"><BedDouble size={15} /> Allocate bed</Button></Link> : null}
              {b.status === 'COMPLETED' && b.tenant ? <Link to={`/tenants/${b.tenant._id}/onboarding`}><Button size="sm" variant="secondary">Checklist</Button></Link> : null}
            </div>
          </Card>
        ))}
        {query.data && !rows.length ? (
          <EmptyState
            title="No bookings here"
            description="Open a lead in Enquiries and press “Book a room”, or add a booking for a walk-in."
            action={can(user, PERMISSIONS.MANAGE_BOOKINGS) ? <Link to="/bookings/new"><Button><Plus size={16} /> New booking</Button></Link> : null}
          />
        ) : null}
      </div>
      {pages > 1 ? (
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <Button variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      ) : null}
      </div>
    </div>
  )
}

function BookingForm({ lead, properties, access, defaultProperty, preset = {} }) {
  const navigate = useNavigate()
  const refresh = useRefreshBookings()
  const leadProperty = lead?.property?._id
  const lastSeen = [...(lead?.visits || [])].reverse().find((v) => v.outcome === 'LIKED' && v.room && (!v.property || v.property === leadProperty))
  const [form, setForm] = useState(() => ({
    propertyId: preset.propertyId || leadProperty || (access[defaultProperty]?.manage ? defaultProperty : ''),
    source: 'WALK_IN',
    name: lead?.name || '',
    phone: String(lead?.phone || '').replace(/\D/g, '').slice(-10),
    email: lead?.email || '',
    gender: lead?.gender || '',
    expectedMoveInDate: preset.date && preset.date >= todayIndia() ? preset.date : lead?.moveInDate && toInputDate(lead.moveInDate) >= todayIndia() ? toInputDate(lead.moveInDate) : todayIndia(),
    roomId: preset.roomId || lastSeen?.room || '',
    bedId: preset.bedId || '',
    monthlyRent: '',
    depositAmount: '',
    notes: '',
  }))
  const [token, setToken] = useState(noMoney)
  const [referral, setReferral] = useState(noReferral)
  const [papers, setPapers] = useState(() => papersForm())
  const [terms, setTerms] = useState({ agreementMonths: 11, lockInMonths: 11, moveOutDate: '' })
  const [photos, setPhotos] = useState({})
  // Quick add: only the basics. ID, photos and agreement details come later.
  const [mode, setMode] = useState(null) // null = choose, 'quick' or 'full'
  const [step, setStep] = useState(1)
  const quick = mode === 'quick'
  const needsReferral = !lead && form.source === 'REFERRAL'
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const propertyId = form.propertyId || properties[0]?._id || ''
  const collects = Boolean(access[propertyId]?.collect)

  // The listed price fills the boxes. A figure typed by hand is left alone (and recorded as a change).
  const [roomListed, setRoomListed] = useState(null)
  const propertyOffer = properties.find((p) => p._id === propertyId)?.offer
  const listed = roomListed || { monthlyPrice: propertyOffer?.monthlyPrice ?? null, deposit: propertyOffer?.deposit ?? null }
  const filled = useRef({ monthlyRent: '', depositAmount: '' })
  useEffect(() => {
    const next = { monthlyRent: String(listed.monthlyPrice ?? ''), depositAmount: String(listed.deposit ?? '') }
    const before = filled.current
    filled.current = next
    setForm((f) => ({
      ...f,
      ...Object.fromEntries(Object.keys(next).filter((k) => f[k] === '' || f[k] === before[k]).map((k) => [k, next[k]])),
    }))
  }, [propertyId, listed.monthlyPrice, listed.deposit])

  const create = useMutation({
    mutationFn: async () => {
      const receipt = moneyBody(token)
      const booking = await bookingApi.create({
        propertyId,
        ...(lead ? { enquiryId: lead._id } : { source: form.source }),
        ...(needsReferral ? { referral: referralBody(referral) } : {}),
        name: form.name,
        phone: form.phone,
        email: form.email,
        gender: form.gender || null,
        expectedMoveInDate: form.expectedMoveInDate,
        roomId: form.roomId || null,
        bedId: form.bedId || null,
        ...termsBody(terms),
        monthlyRent: Number(form.monthlyRent || 0),
        depositAmount: Number(form.depositAmount || 0),
        ...(receipt ? { receipt } : {}),
        notes: form.notes,
      })
      // The booking is saved; if a detail or photo fails, say which and keep going.
      const failed = []
      if (hasPapers(papers)) await bookingApi.saveDetails(booking._id, papersBody(papers)).catch(() => failed.push('agreement details'))
      for (const [kind, file] of Object.entries(photos)) await bookingApi.upload(booking._id, kind, file).catch(() => failed.push(kind === 'PHOTO' ? 'their photo' : 'ID photo'))
      return { booking, failed }
    },
    onSuccess: ({ booking, failed }) => {
      toast.success('Booking saved.')
      if (failed.length) toast.error(`Could not save: ${[...new Set(failed)].join(', ')}. Add them on this booking.`)
      refresh()
      navigate(`/bookings/${booking._id}`, { replace: true })
    },
    onError: fail,
  })

  const stepNames = ['Person', 'Room and date', 'Amounts', 'Complete']
  const last = stepNames.length
  const summary = [
    ['Name', form.name], ['Mobile', form.phone],
    ['Property', properties.find((p) => p._id === propertyId)?.name],
    ['Move-in date', formatDate(form.expectedMoveInDate)], ['Monthly rent', formatINR(Number(form.monthlyRent || 0))],
    ['Security deposit', formatINR(Number(form.depositAmount || 0))],
    ...(Number(token.amount || 0) > 0 ? [['Token', formatINR(Number(token.amount))]] : []),
  ]

  // First screen: how much to fill in.
  if (mode === null) {
    return (
      <div className="grid gap-3" role="group" aria-label="How much to fill in">
        <p className="text-sm text-ink-600">How do you want to add this booking?</p>
        <button type="button" onClick={() => { setMode('quick'); setStep(1) }} className="rounded-2xl border border-line p-4 text-left active:bg-brand-soft/50">
          <span className="block font-display text-lg text-ink-950">Quick add</span>
          <span className="block text-sm text-ink-600">Only the basics now: name, mobile, bed and amounts. Add the ID, photos and agreement details later.</span>
        </button>
        <button type="button" onClick={() => { setMode('full'); setStep(1) }} className="rounded-2xl border border-line p-4 text-left active:bg-brand-soft/50">
          <span className="block font-display text-lg text-ink-950">Full details</span>
          <span className="block text-sm text-ink-600">Step by step, with ID, photos and agreement details, ready for the licence.</span>
        </button>
      </div>
    )
  }

  const showPerson = quick || step === 1
  const showRoom = quick || step === 2
  const showMoney = quick || step === 3
  const showReview = !quick && step === last
  const finalPage = quick || showReview
  const goBack = () => (quick || step === 1 ? setMode(null) : setStep(step - 1))

  return (
    <form className="grid gap-5" onSubmit={(e) => {
      e.preventDefault()
      if (needsReferral && !referralBody(referral)) { toast.error('Say who referred them.'); return }
      if (!finalPage) {
        if (step === 1) {
          const missing = missingPersonDetails({ name: form.name, gender: form.gender, details: papers })
          if (missing.length) { toast.error(`Needed for the licence: ${missing.join(', ')}.`); return }
        }
        setStep(step + 1)
        window.scrollTo({ top: 0 })
        return
      }
      create.mutate()
    }}>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-ink-500">{quick ? 'Quick add' : `Step ${step} of ${last}: ${stepNames[step - 1]}`}</p>
        {quick ? null : <div className="mt-2 flex gap-1.5" aria-hidden="true">{stepNames.map((n, i) => <span key={n} className={`h-1.5 flex-1 rounded-full ${i < step ? 'bg-brand' : 'bg-line'}`} />)}</div>}
      </div>

      {showPerson ? <section className="grid gap-4">
        <h2 className="font-display text-xl text-ink-950">Person</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" required hint="First and last name, as on the ID"><Input value={form.name} onChange={set('name')} required minLength={2} maxLength={100} /></Field>
          <Field label="Mobile number" required><Input type="tel" value={form.phone} onChange={set('phone')} required maxLength={16} /></Field>
          <Field label="Gender" required={!quick}><Select value={form.gender} onChange={set('gender')} required={!quick}><option value="">Choose</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></Select></Field>
          {quick ? null : <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} maxLength={120} /></Field>}
          {!lead && !quick ? <Field label="How did they reach you?"><Select value={form.source} onChange={set('source')}>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field> : null}
        </div>
        {needsReferral ? <ReferralFields value={referral} onChange={setReferral} /> : null}
        {lead?.referral ? <p className="text-sm text-ink-700">Referred by <strong>{lead.referral.name}</strong> · {lead.referral.phone}{lead.referral.reward ? ` · reward ${formatINR(lead.referral.reward)}` : ''}</p> : null}
        {quick ? null : <>
          <div>
            <h2 className="font-display text-xl text-ink-950">Photos and agreement details</h2>
            <p className="text-sm text-ink-600">All the details marked * are needed for the licence agreement. Photos can be added later, before signing.</p>
          </div>
          <PhotoPicker files={photos} onChange={setPhotos} />
          <IdCheck propertyId={propertyId} onFill={({ name, gender, papers: found }) => {
            setForm((f) => ({ ...f, ...(name ? { name } : {}), ...(gender ? { gender } : {}) }))
            setPapers((p) => ({ ...p, ...found }))
          }} />
          <PapersFields value={papers} onChange={setPapers} required />
        </>}
      </section> : null}

      {showRoom ? <section className="grid gap-4">
        <h2 className="font-display text-xl text-ink-950">Room and date</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Property" required>
            <Select value={propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value, roomId: '', bedId: '' })} required>
              {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Move-in date" required><DateInput min={todayIndia()} value={form.expectedMoveInDate} onChange={(e) => setForm({ ...form, expectedMoveInDate: e.target.value, bedId: '' })} required /></Field>
        </div>
        <BedPicker propertyId={propertyId} moveInDate={form.expectedMoveInDate} roomId={form.roomId} bedId={form.bedId} onChange={(v) => setForm({ ...form, ...v })} onPickDate={(date, roomId, bedId) => setForm({ ...form, expectedMoveInDate: date, roomId, bedId })} onListed={setRoomListed} />
        <p className="text-xs text-ink-500">A chosen bed is held for this person and cannot be given to anyone else.</p>
        {quick ? null : <>
          <h2 className="font-display text-xl text-ink-950">Agreement period</h2>
          <AgreementTerms moveInDate={form.expectedMoveInDate} value={terms} onChange={setTerms} />
        </>}
      </section> : null}

      {showMoney ? <section className="grid gap-4">
        <h2 className="font-display text-xl text-ink-950">Agreed amounts</h2>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <div>
            <Field label="Monthly rent (₹)" required><Input type="number" min="1" value={form.monthlyRent} onChange={set('monthlyRent')} required /></Field>
            <ListedPrice listed={listed.monthlyPrice} value={form.monthlyRent} onUse={(amount) => setForm({ ...form, monthlyRent: String(amount) })} />
          </div>
          <div>
            <Field label="Security deposit (₹)" required hint="Enter 0 if there is none"><Input type="number" min="0" value={form.depositAmount} onChange={set('depositAmount')} required /></Field>
            <ListedPrice kind="deposit" listed={listed.deposit} value={form.depositAmount} onUse={(amount) => setForm({ ...form, depositAmount: String(amount) })} />
          </div>
        </div>
        <p className="-mt-2 text-xs text-ink-500">The security deposit is refundable: it is returned at move-out, after any unpaid rent or damage is taken from it.</p>
        {collects ? <MoneyFields label="Token amount (₹)" value={token} onChange={setToken} /> : <p className="text-sm text-ink-600">You are not allowed to record money. Ask a manager to add the token.</p>}
        <p className="-mt-2 text-xs text-ink-500">The token amount is taken off the first month’s rent.</p>
        <Field label="Notes"><Textarea rows={2} value={form.notes} onChange={set('notes')} maxLength={2000} /></Field>
      </section> : null}

      {showReview ? <section className="grid gap-4">
        <h2 className="font-display text-xl text-ink-950">Check and complete</h2>
        <dl className="divide-y divide-line text-sm">
          {summary.map(([k, v]) => <div key={k} className="flex justify-between gap-3 py-2"><dt className="text-ink-600">{k}</dt><dd className="text-right font-medium text-ink-950">{v || '-'}</dd></div>)}
        </dl>
      </section> : null}

      {finalPage ? <PaymentSummary propertyId={propertyId} rent={Number(form.monthlyRent || 0)} deposit={Number(form.depositAmount || 0)} token={Number(token.amount || 0)} note={`Booking ${form.name}`.trim()} /> : null}

      <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 -mx-1 flex gap-3 border-t border-line bg-card/95 p-3 backdrop-blur lg:bottom-0">
        <Button type="button" variant="secondary" onClick={goBack}>Back</Button>
        <Button type="submit" size="lg" className="flex-1" loading={create.isPending}>{finalPage ? 'Save booking' : 'Next'}</Button>
      </div>
    </form>
  )
}

const LEAD_STATE = { NEW: 'New', CONTACTED: 'Contacted', VISIT_SCHEDULED: 'Visit planned', VISITED: 'Visited', LOST: 'Said no earlier' }

// Start a booking from someone who is already a lead, so their details are not typed twice.
function LeadSearch({ onPick }) {
  const [text, setText] = useState('')
  const typed = text.trim()
  // Phone numbers are matched on digits alone: "90000 22233" finds +919000022233.
  const search = /^[+\d\s-]+$/.test(typed) ? typed.replace(/\D/g, '').slice(-10) : typed
  const ready = search.length >= 2
  const query = useQuery({ queryKey: ['enquiries', { status: 'ALL', search }], queryFn: () => enquiryApi.list({ status: 'ALL', search }), enabled: ready })
  // Leads that are already booked or moved in cannot be booked again.
  const leads = asArray(query.data?.enquiries).filter((e) => LEAD_STATE[e.status]).slice(0, 8)

  return (
    <Card className="mb-5 grid gap-3 p-5">
      <div>
        <h2 className="font-display text-xl text-ink-950">Already a lead?</h2>
        <p className="text-sm text-ink-600">Search and choose them. For a new walk-in, skip this and fill in the form below.</p>
      </div>
      <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or mobile number" aria-label="Find a lead" maxLength={50} />
      {query.isError ? <p className="text-sm text-danger">{query.error.message}</p> : null}
      {ready && query.isLoading ? <p className="text-sm text-ink-500">Searching…</p> : null}
      {ready && leads.length ? (
        <ul className="divide-y divide-line">
          {leads.map((e) => (
            <li key={e._id}>
              <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 py-2.5 text-left text-sm hover:text-brand" onClick={() => onPick(e._id)}>
                <span><strong>{e.name}</strong> · {e.phone}<span className="block text-xs text-ink-500">{nameOf(e.property)}</span></span>
                <span className="text-xs text-ink-500">{LEAD_STATE[e.status]}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {ready && query.data && !leads.length ? <p className="text-sm text-ink-500">No lead found. Fill in the form below and one will be created.</p> : null}
    </Card>
  )
}

export function BookingFormPage() {
  const [search, setSearch] = useSearchParams()
  const enquiryId = search.get('enquiryId')
  // A bed picked on the room map arrives in the address.
  const preset = Object.fromEntries(['propertyId', 'roomId', 'bedId', 'date'].map((key) => [key, search.get(key)]).filter(([, value]) => value))
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const lead = useQuery({ queryKey: ['enquiry', enquiryId], queryFn: () => enquiryApi.get(enquiryId), enabled: Boolean(enquiryId) })
  const access = useQuery({ queryKey: ['booking-access'], queryFn: bookingApi.access })

  if (lead.isError) return <ErrorState message={lead.error.message} onRetry={lead.refetch} />
  if (properties.isError) return <ErrorState message={properties.error.message} onRetry={properties.refetch} />
  if (access.isError) return <ErrorState message={access.error.message} onRetry={access.refetch} />
  const loading = properties.isLoading || access.isLoading || (enquiryId && lead.isLoading)
  const mine = loading ? [] : asArray(properties.data).filter((p) => access.data?.[p._id]?.manage)
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="New booking" description={lead.data ? `From the lead ${lead.data.name}. Their details are filled in.` : 'For someone who has decided to take a bed.'} />
      {!loading && mine.length ? (
        lead.data
          ? <button type="button" className="mb-4 text-sm text-brand hover:underline" onClick={() => setSearch(preset, { replace: true })}>Not {lead.data.name}? Choose someone else</button>
          : <LeadSearch onPick={(id) => setSearch({ ...preset, enquiryId: id }, { replace: true })} />
      ) : null}
      {loading ? <TableSkeleton rows={4} /> : mine.length ? <BookingForm key={lead.data?._id || 'walk-in'} lead={lead.data} properties={mine} access={access.data} defaultProperty={currentPropertyId} preset={preset} /> : <EmptyState title="You cannot add bookings" description="Ask the owner to give you the “Manage bookings” permission for your property." />}
    </div>
  )
}

function EditModal({ booking, onClose, onDone }) {
  const [form, setForm] = useState({
    expectedMoveInDate: toInputDate(booking.expectedMoveInDate),
    roomId: booking.room?._id || '',
    bedId: booking.bed?._id || '',
    monthlyRent: booking.monthlyRent || 0,
    depositAmount: booking.depositAmount || 0,
    notes: booking.notes || '',
  })
  const [listed, setListed] = useState(null)
  const [terms, setTerms] = useState(() => termsFrom(booking, toInputDate(booking.expectedMoveInDate), toInputDate))
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => {
      const dateChanged = form.expectedMoveInDate !== toInputDate(booking.expectedMoveInDate)
      return bookingApi.update(booking._id, {
        ...(dateChanged ? { expectedMoveInDate: form.expectedMoveInDate } : {}),
        ...termsBody(terms),
        roomId: form.roomId || null,
        bedId: form.bedId || null,
        monthlyRent: Number(form.monthlyRent),
        depositAmount: Number(form.depositAmount),
        notes: form.notes,
      })
    },
    onSuccess: () => { toast.success('Booking updated.'); onDone(); onClose() },
    onError: fail,
  })

  return (
    <Modal open wide title="Change booking" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button type="submit" form="edit-booking" loading={save.isPending}>Save</Button></>}>
      <form id="edit-booking" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Move-in date"><DateInput value={form.expectedMoveInDate} onChange={set('expectedMoveInDate')} required /></Field>
        <AgreementTerms moveInDate={form.expectedMoveInDate} value={terms} onChange={setTerms} />
        <BedPicker propertyId={booking.property?._id} moveInDate={form.expectedMoveInDate} bookingId={booking._id} roomId={form.roomId} bedId={form.bedId} onChange={(v) => setForm({ ...form, ...v })} onPickDate={(date, roomId, bedId) => setForm({ ...form, expectedMoveInDate: date, roomId, bedId })} onListed={setListed} />
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <div>
            <Field label="Monthly rent (₹)"><Input type="number" min="0" value={form.monthlyRent} onChange={set('monthlyRent')} /></Field>
            <ListedPrice listed={listed ? listed.monthlyPrice : undefined} value={form.monthlyRent} onUse={(amount) => setForm({ ...form, monthlyRent: amount })} />
          </div>
          <div>
            <Field label="Security deposit (₹)"><Input type="number" min="0" value={form.depositAmount} onChange={set('depositAmount')} /></Field>
            <ListedPrice kind="deposit" listed={listed ? listed.deposit : undefined} value={form.depositAmount} onUse={(amount) => setForm({ ...form, depositAmount: amount })} />
          </div>
        </div>
        <Field label="Notes"><Textarea rows={2} value={form.notes} onChange={set('notes')} maxLength={2000} /></Field>
      </form>
    </Modal>
  )
}

function ReceiptModal({ booking, onClose, onDone }) {
  const [money, setMoney] = useState(() => ({ ...noMoney(), amount: booking.amount > booking.tokenPaid ? booking.amount - booking.tokenPaid : '' }))
  const [saveKey] = useSaveKey()
  const save = useMutation({ mutationFn: () => bookingApi.addReceipt(booking._id, moneyBody(money), saveKey), onSuccess: () => { toast.success('Payment recorded.'); onDone(); onClose() }, onError: fail })
  return (
    <Modal open wide title="Record token payment" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button type="submit" form="add-receipt" loading={save.isPending} disabled={!moneyBody(money)}>Record</Button></>}>
      <form id="add-receipt" onSubmit={(e) => { e.preventDefault(); save.mutate() }}><MoneyFields value={money} onChange={setMoney} required /></form>
    </Modal>
  )
}

function CancelModal({ booking, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const [refund, setRefund] = useState(noMoney)
  const cancel = useMutation({
    mutationFn: () => bookingApi.cancel(booking._id, { reason, ...(Number(refund.amount) > 0 ? { refundAmount: Number(refund.amount), refundMethod: refund.method } : {}) }),
    onSuccess: () => { toast.success('Booking cancelled. The bed is free again.'); onDone(); onClose() },
    onError: fail,
  })
  return (
    <Modal open wide title="Cancel booking" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel booking</Button></>}>
      <div className="grid gap-4">
        <Field label="Reason"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} /></Field>
        {booking.tokenPaid > 0 ? (
          <>
            <p className="text-sm text-ink-600">{formatINR(booking.tokenPaid)} was received. Enter the amount you are returning, or leave it empty if nothing is returned.</p>
            <MoneyFields label="Amount returned (₹)" value={refund} onChange={setRefund} photo={false} />
          </>
        ) : null}
      </div>
    </Modal>
  )
}

const Row = ({ label, children }) => <div><dt className="text-ink-500">{label}</dt><dd className="text-ink-950">{children}</dd></div>

export function BookingDetailPage() {
  const { bookingId } = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const refresh = useRefreshBookings()
  const [modal, setModal] = useState(null)
  const query = useQuery({ queryKey: ['booking', bookingId], queryFn: () => bookingApi.get(bookingId) })
  const confirm = useMutation({ mutationFn: () => bookingApi.confirm(bookingId), onSuccess: () => { toast.success('Booking confirmed.'); refresh() }, onError: fail })
  const remove = useMutation({ mutationFn: () => bookingApi.remove(bookingId), onSuccess: () => { toast.success('Booking deleted.'); refresh(); navigate('/bookings') }, onError: fail })

  if (query.isLoading) return <Skeleton className="h-80 w-full" />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const b = query.data
  const manage = b.can.manage
  const open = isOpen(b)
  const phone = b.person.phone

  return (
    <div className="mx-auto grid max-w-3xl gap-5">
      <Link to="/bookings" className="inline-flex w-fit items-center gap-1.5 text-sm text-ink-600 hover:text-ink-950"><ArrowLeft size={16} /> Bookings</Link>
      <PageHeader title={b.person.name || 'Booking'} description={`${nameOf(b.property)} · ${place(b)}`} actions={<BookingBadge status={b.status} />} />

      {open && !b.can.moveIn && manage ? (
        <Card className="p-5 text-sm text-ink-700">To move this person in you also need: <strong>{b.can.missing.join(', ')}</strong>. Ask the owner to add this to your account, or ask a manager to do the move-in.</Card>
      ) : null}
      {open && b.can.moveIn ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-brand p-5">
          <div>
            <h2 className="font-display text-xl text-ink-950">Has this person arrived?</h2>
            <p className="text-sm text-ink-600">Allocate the bed and they become a resident, with rent and deposit recorded.</p>
          </div>
          <Link to={`/bookings/${b._id}/move-in`}><Button size="lg"><BedDouble size={18} /> Allocate bed &amp; move in</Button></Link>
        </Card>
      ) : null}
      {b.status === 'COMPLETED' && b.tenant ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-sm text-ink-700">Moved in {formatDateTime(b.checkedInAt)} by {b.checkedInBy?.name || '—'}.</p>
          <Link to={`/tenants/${b.tenant._id}/onboarding`}><Button>Open move-in checklist</Button></Link>
        </Card>
      ) : null}

      <Card className="grid gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl text-ink-950">Details</h2>
          <div className="flex flex-wrap gap-2">
            {phone ? <a href={`tel:${phone}`}><Button size="sm" variant="secondary"><Phone size={15} /> {phone}</Button></a> : null}
            {open && manage ? <Button size="sm" variant="secondary" onClick={() => setModal('edit')}>Change</Button> : null}
          </div>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <Row label="Move-in"><When booking={b} /></Row>
          <Row label="Expected move-out">{b.expectedMoveOutDate ? formatDate(b.expectedMoveOutDate) : '—'}</Row>
          <Row label="Agreement">{b.agreementMonths} months · lock-in {b.lockInMonths}</Row>
          <Row label="Monthly rent">{b.monthlyRent ? formatINR(b.monthlyRent) : '—'}</Row>
          <Row label="Security deposit">{b.depositAmount ? formatINR(b.depositAmount) : '—'}</Row>
          <Row label="Booked on">{formatDate(b.bookingDate)}</Row>
          <Row label="Booked by">{b.createdBy?.name || '—'}</Row>
          {b.enquiry ? <Row label="Came from"><Link to="/enquiries" className="text-brand hover:underline">An enquiry</Link></Row> : null}
        </dl>
        {b.priceChanges?.length ? (
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-sm font-semibold text-ink-950">Price changes on this booking</p>
            <ul className="mt-1 grid gap-1 text-sm text-ink-700">
              {b.priceChanges.map((c, i) => (
                <li key={i}>
                  {c.field === 'monthlyRent' ? 'Monthly rent' : 'Deposit'}: {formatINR(c.from)} → <strong>{formatINR(c.to)}</strong>
                  {c.listed !== null && c.listed !== undefined ? ` (listed ${formatINR(c.listed)})` : ''}
                  <span className="text-xs text-ink-500"> · {c.byName || 'Someone'}, {formatDate(c.at)}{c.stage === 'MOVE_IN' ? ', at move-in' : ''}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {b.notes ? <p className="text-sm text-ink-700">{b.notes}</p> : null}
        {b.status === 'CANCELLED' ? <p className="text-sm text-danger">Cancelled {formatDate(b.cancelledAt)} by {b.cancelledBy?.name || '—'}{b.cancellationReason ? `: ${b.cancellationReason}` : '.'}{b.refund?.amount ? ` Returned ${formatINR(b.refund.amount)} by ${METHODS[b.refund.method]}.` : ''}</p> : null}
      </Card>

      <Card className="grid gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl text-ink-950">Token received: {formatINR(b.tokenPaid)}{b.amount ? ` of ${formatINR(b.amount)}` : ''}</h2>
          {open && manage && b.can.collect && !(b.amount && b.tokenPaid >= b.amount) ? <Button size="sm" onClick={() => setModal('receipt')}>Record payment</Button> : null}
        </div>
        {b.receipts?.length ? (
          <ul className="divide-y divide-line text-sm">
            {b.receipts.map((r) => (
              <li key={r._id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span><strong>{formatINR(r.amount)}</strong> · {METHODS[r.method]}{r.reference ? ` · ${r.reference}` : ''}</span>
                <span className="text-ink-500">{formatDate(r.receivedOn)} · taken by {r.recordedByName || '—'}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-600">Nothing received yet.</p>}
      </Card>

      {open && manage ? <BookingPapers booking={b} editable onDone={refresh} /> : null}

      {open && manage ? <PaymentSummary propertyId={b.property?._id} rent={b.monthlyRent || 0} deposit={b.depositAmount || 0} token={b.tokenPaid} received note={`Booking ${b.person.name || ''}`.trim()} /> : null}

      <div className="flex flex-wrap gap-2">
        {b.status === 'PENDING' && manage ? <Button variant="secondary" loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirm without token</Button> : null}
        {open && manage ? <Button variant="ghost" onClick={() => setModal('cancel')}>Cancel booking</Button> : null}
        {['CANCELLED', 'EXPIRED'].includes(b.status) && !b.receipts?.length && (user?.role === ROLES.BUSINESS_OWNER || can(user, PERMISSIONS.REMOVE_BOOKINGS)) ? <Button variant="danger" loading={remove.isPending} onClick={() => { if (window.confirm('Delete this booking?')) remove.mutate() }}>Delete</Button> : null}
      </div>

      {modal === 'edit' ? <EditModal booking={b} onClose={() => setModal(null)} onDone={refresh} /> : null}
      {modal === 'receipt' ? <ReceiptModal booking={b} onClose={() => setModal(null)} onDone={refresh} /> : null}
      {modal === 'cancel' ? <CancelModal booking={b} onClose={() => setModal(null)} onDone={refresh} /> : null}
    </div>
  )
}
