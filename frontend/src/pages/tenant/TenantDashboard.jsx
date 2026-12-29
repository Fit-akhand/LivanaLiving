import { ResidentOffer } from '../../components/pricing/ResidentOffer'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle, BedDouble, Building2, CalendarClock, CheckCircle2, Coffee, CreditCard, Download, FileText, Layers, Lock, Megaphone,
  MessageSquareWarning, Moon, Phone, QrCode, ShieldCheck, Soup, Sun, Users,
} from 'lucide-react'
import { myGuestApi, residentApi, residentDocsApi } from '../../services/apis'
import { Badge, Button, Card, ErrorState, Skeleton } from '../../components/ui'
import { DocumentThumbs } from '../../components/docs/DocumentThumbs'
import { ContactsModal } from '../../components/tenant/ContactsModal'
import { Empty, Greeting, IconCircle, Line, Panel, QuickActions, Stat } from '../../components/dashboard/parts'
import { floorName } from '../inventory/RoomMapForms'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel } from '../../utils/dates'
import { asArray } from '../../utils/collections'

const METHOD = { CASH: 'Cash', UPI: 'UPI', ONLINE: 'Bank transfer' }
const ROOM_TYPE = { SINGLE: 'Single room', DOUBLE: 'Twin sharing', TRIPLE: 'Triple sharing', DORMITORY: 'Dormitory' }
const PAYMENT_STATE = { VERIFIED: ['Paid', 'success'], PENDING: ['Checking', 'warning'], REJECTED: ['Rejected', 'danger'] }
const MEALS = { BREAKFAST: ['Breakfast', Sun, 'orange'], LUNCH: ['Lunch', Soup, 'green'], SNACKS: ['Evening snacks', Coffee, 'purple'], DINNER: ['Dinner', Moon, 'blue'] }
const AGREEMENT = { ACTIVE: ['Active', 'success'], TO_SIGN: ['To be signed', 'warning'], AWAITING_MANAGEMENT: ['Awaiting management', 'warning'], NONE: ['Not made yet', 'neutral'] }
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`

function Fact({ icon: Icon, label, children }) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      <Icon size={16} className="shrink-0 text-ink-500" aria-hidden="true" />
      <span className="min-w-0 break-words"><span className="text-ink-600">{label}:</span> <span className="font-semibold text-ink-950">{children}</span></span>
    </li>
  )
}

// What the resident has to do first: sign or finish their form, or answer a guest.
function Notices() {
  const guests = useQuery({ queryKey: ['my-guests'], queryFn: myGuestApi.list, refetchInterval: 30000 })
  const docs = useQuery({ queryKey: ['resident-docs', '/me'], queryFn: residentDocsApi('/me').profile })
  const waiting = asArray(guests.data?.passes).filter((p) => p.status === 'PENDING')
  const toSign = asArray(docs.data?.documents).filter((d) => d.status === 'SENT').length
  const formOpen = ['NOT_STARTED', 'REJECTED'].includes(docs.data?.kyc.status)
  // Photo and ID may already be on file, taken when the bed was booked.
  const files = docs.data?.kyc.documents || []
  const hasPapers = files.some((d) => d.kind === 'PHOTO') && files.some((d) => d.kind === 'ID_FRONT')
  const banner = (title, text, to, action) => (
    <Card className="flex flex-wrap items-center justify-between gap-3 border-brand p-4">
      <div><p className="font-bold text-ink-950">{title}</p><p className="text-sm text-ink-600">{text}</p></div>
      <Link to={to}><Button>{action}</Button></Link>
    </Card>
  )

  return (
    <>
      {toSign || formOpen ? banner(
        toSign ? 'Your agreement is ready to sign' : docs.data.kyc.status === 'REJECTED' ? 'Your resident form needs a fix' : 'Complete your resident form',
        toSign ? 'Read it and sign it on your phone.' : hasPapers ? 'Your photo and ID are saved. Check your details and sign.' : 'Fill in your details and sign.',
        '/tenant/documents', 'Open documents'
      ) : null}
      {waiting.length ? banner(waiting.length === 1 ? `${waiting[0].visitorName} wants to visit you` : `${waiting.length} guests are waiting`, 'Approve or decline so the gate knows.', '/tenant/guests', 'Answer now') : null}
      {files.length ? (
        <Panel title="Your photo and ID" to="/tenant/documents" linkLabel="Open documents" className="order-last">
          <DocumentThumbs documents={files} fileUrl={residentDocsApi('/me').fileUrl} />
        </Panel>
      ) : null}
    </>
  )
}

export function TenantDashboardPage() {
  const [calling, setCalling] = useState(false)
  const home = useQuery({ queryKey: ['resident-home'], queryFn: residentApi.dashboard, refetchOnMount: 'always' })

  if (home.isLoading) {
    return (
      <div className="grid gap-4" aria-busy="true">
        <Skeleton className="h-14 w-64 max-w-full" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    )
  }
  if (home.isError) return <ErrorState message={home.error.message} onRetry={() => home.refetch()} />

  const data = home.data
  const { stay, agreement, nextDue, dues, lastPayment, deposit, rent, contact } = data
  const contacts = data.contacts || (contact ? [contact] : [])
  const [agreementLabel, agreementTone] = AGREEMENT[agreement.state]
  const payTo = nextDue ? `/tenant/payments?due=${nextDue._id}` : '/tenant/payments'
  const receipt = lastPayment ? `/tenant/receipts/${lastPayment._id}` : null

  const actions = [
    { label: 'Pay rent', icon: CreditCard, tone: 'brand', to: payTo },
    nextDue && { label: 'View QR', icon: QrCode, tone: 'green', to: payTo },
    { label: 'Raise complaint', icon: MessageSquareWarning, tone: 'purple', to: '/tenant/complaints' },
    { label: 'My documents', icon: FileText, tone: 'orange', to: '/tenant/documents' },
    receipt && { label: 'Last receipt', icon: Download, tone: 'blue', to: receipt },
    contacts.length && { label: 'Call manager', icon: Phone, tone: 'green', onClick: () => setCalling(true) },
  ].filter(Boolean)

  return (
    <div className="grid grid-cols-1 gap-4">
      <ContactsModal open={calling} onClose={() => setCalling(false)} contacts={contacts} />
      <Greeting name={data.name.split(' ')[0]} subtitle="Here’s your account summary.">
        <span className="rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink-800">
          {new Date(`${data.today}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
      </Greeting>

      {/* A phone's own look: a resident pass with the rent on it. */}
      <section aria-label="Resident pass" className="hero-gradient relative overflow-hidden rounded-3xl border border-[#d9bc6a]/30 p-5 text-white shadow-[0_18px_42px_-8px_rgba(16,27,69,.46)] sm:hidden">
        <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#7aa0ff]/25 blur-2xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-10 -left-10 h-32 w-32 rounded-full bg-[#e5c976]/15 blur-2xl" aria-hidden="true" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/65">Resident pass</p>
        <p className="mt-1 truncate font-display text-2xl font-semibold text-white">{data.property || 'Your home'}</p>
        <p className="text-sm text-white/80">{stay ? `Room ${stay.roomNumber} · Bed ${stay.bedNumber}` : 'Bed not given yet'}</p>
        <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/10 pt-4">
          <div className="min-w-0">
            <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${dues.total ? 'bg-amber-400/20 text-amber-200' : 'bg-emerald-400/20 text-emerald-200'}`}>{dues.total ? (nextDue?.overdue ? 'Overdue' : 'Due') : 'Paid up'}</span>
            <p className="mt-1.5 font-display text-3xl font-semibold tabular text-white">{formatINR(dues.total)}</p>
            <p className="text-xs text-white/70">{dues.total ? (nextDue ? `Next due ${formatDate(nextDue.dueDate)}` : 'Pending') : 'Nothing to pay now'}</p>
          </div>
          {dues.total ? <Link to={payTo} className="inline-flex h-11 shrink-0 items-center rounded-full bg-white px-5 text-sm font-bold text-navy-900 transition active:scale-95">Pay now</Link> : null}
        </div>
      </section>

      <Notices />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={CalendarClock} tone={nextDue?.overdue ? 'red' : 'brand'} label={nextDue?.overdue ? 'Rent overdue' : 'Next rent due'} value={nextDue ? formatINR(nextDue.amount) : rent ? formatINR(rent.monthly) : '—'} colorValue={Boolean(nextDue)}
          hint={nextDue ? `Due on ${formatDate(nextDue.dueDate)}` : 'Nothing due now'} footer={rent ? `Rent day: ${ordinal(rent.dueDay)} of every month` : null} to={payTo} />
        <Stat icon={AlertCircle} tone={dues.total ? 'red' : 'green'} label="Total dues" value={formatINR(dues.total)} colorValue hint={dues.count ? `${dues.count} month${dues.count === 1 ? '' : 's'} pending` : 'You are all paid up'} footer="View dues" to="/tenant/rent" />
        <Stat icon={CheckCircle2} tone="green" label="Last payment" value={lastPayment ? formatINR(lastPayment.amount) : '—'} colorValue={Boolean(lastPayment)} hint={lastPayment ? `Paid on ${formatDate(lastPayment.date)}` : 'No verified payment yet'} footer={lastPayment ? `Paid by ${METHOD[lastPayment.method] || lastPayment.method}` : null} to={receipt || '/tenant/payments'} />
        <Stat icon={ShieldCheck} tone="blue" label="Security deposit" value={deposit ? formatINR(deposit.received) : '—'} colorValue={Boolean(deposit)} hint={deposit ? (deposit.settled ? 'Settled' : 'Refundable') : 'Not recorded'}
          footer={deposit ? (deposit.settled ? 'Settled' : deposit.received < deposit.agreed ? `${formatINR(deposit.agreed - deposit.received)} still to pay` : 'Paid') : null} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* The columns follow the width of this card, not of the screen: beside the menu and the quick actions it
            can be narrow on a wide screen. */}
        <Card className="@container p-4 sm:p-5 xl:col-span-8">
          <div className="grid grid-cols-1 gap-4 @lg:grid-cols-[150px_minmax(0,1fr)] @3xl:grid-cols-[180px_minmax(0,1fr)_230px]">
          <div className="flex min-h-36 flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-brand/15 via-gold/10 to-brand/5 text-center">
            <BedDouble size={48} strokeWidth={1.5} className="text-brand" aria-hidden="true" />
            <p className="mt-2 text-3xl font-bold text-ink-950">{stay?.roomNumber || '—'}</p>
            <p className="text-sm text-ink-700">{stay ? `Bed ${stay.bedNumber}` : 'No bed yet'}</p>
          </div>
          <div className="min-w-0">
            <h2 className="mb-3 text-xl font-bold text-ink-950">{stay ? `Room ${stay.roomNumber} · Bed ${stay.bedNumber}` : 'Your bed is not given yet'}</h2>
            <ul className="grid gap-2">
              {data.property ? <Fact icon={Building2} label="Property">{data.property}</Fact> : null}
              {stay ? <Fact icon={Users} label="Room type">{ROOM_TYPE[stay.type] || stay.type}</Fact> : null}
              {stay ? <Fact icon={Layers} label="Floor">{floorName(stay.floor)}</Fact> : null}
              {agreement.lockInMonths != null ? <Fact icon={Lock} label="Lock-in">{agreement.lockInMonths} months</Fact> : null}
              <Fact icon={CalendarClock} label="Notice period">{agreement.noticePeriodDays} days</Fact>
            </ul>
            <Link to="/tenant/stay" className="mt-3 inline-block max-w-full"><Button variant="secondary" size="sm" className="h-auto min-h-11 max-w-full !whitespace-normal py-2">Room details and move-out</Button></Link>
          </div>
          <div className="flex flex-col gap-3 rounded-xl border border-line p-4 @lg:col-span-2 @3xl:col-span-1">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-ink-950">Agreement</h3><Badge tone={agreementTone}>{agreementLabel}</Badge></div>
            <dl className="grid gap-2 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-ink-600">Moved in</dt><dd className="font-semibold text-ink-950">{formatDate(agreement.start)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-600">Agreement ends</dt><dd className="font-semibold text-ink-950">{agreement.end ? formatDate(agreement.end) : 'Not set'}</dd></div>
            </dl>
            <Link to="/tenant/documents" className="mt-auto"><Button variant="secondary" size="sm" className="w-full">View agreement</Button></Link>
          </div>
          </div>
        </Card>
        <QuickActions items={actions} className="xl:col-span-4" />
      </div>

      <ResidentOffer rent={rent} deposit={data.agreedDeposit} offer={data.offer} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-12">
        <Panel title="Payment history" to="/tenant/payments" className="xl:col-span-4">
          {data.payments.length ? (
            <ul>
              {data.payments.map((p) => {
                const [label, tone] = PAYMENT_STATE[p.status] || [p.status, 'neutral']
                return <Line key={p._id} to={p.status === 'VERIFIED' ? `/tenant/receipts/${p._id}` : undefined} icon={p.status === 'VERIFIED' ? Download : CreditCard} tone={p.status === 'VERIFIED' ? 'blue' : 'orange'} title={p.billingMonth ? monthLabel(p.billingMonth) : formatDate(p.date)} sub={`${formatDate(p.date)} · ${METHOD[p.method] || p.method}`} value={formatINR(p.amount)} badge={label} badgeTone={tone} />
              })}
            </ul>
          ) : <Empty>No payments yet.</Empty>}
        </Panel>
        <Panel title="Due details" to="/tenant/rent" className="xl:col-span-4">
          {dues.items.length ? (
            <>
              <ul>{dues.items.map((d) => <Line key={d._id} to={`/tenant/payments?due=${d._id}`} icon={AlertCircle} tone={d.overdue ? 'red' : 'orange'} title={`Rent for ${monthLabel(d.billingMonth)}`} sub={`Due ${formatDate(d.dueDate)}${d.lateFee ? ` · late fee ${formatINR(d.lateFee)}` : ''}`} value={formatINR(d.amount)} badge={d.overdue ? 'Overdue' : 'Due'} badgeTone={d.overdue ? 'danger' : 'warning'} />)}</ul>
              <div className="mt-auto pt-3">
                <p className="mb-2 flex justify-between text-sm font-bold text-ink-950"><span>Total due</span><span className="tabular text-danger">{formatINR(dues.total)}</span></p>
                <Link to={payTo}><Button className="w-full">Pay dues</Button></Link>
              </div>
            </>
          ) : <Empty>Nothing to pay. Thank you!</Empty>}
        </Panel>
        <Panel title="Announcements" to="/tenant/announcements" className="lg:col-span-2 xl:col-span-4">
          {data.announcements.length ? (
            <ul>{data.announcements.map((a) => <Line key={a._id} to="/tenant/announcements" icon={Megaphone} tone="blue" title={a.title} sub={`${formatDate(a.date)} · ${a.message}`} />)}</ul>
          ) : <Empty>No announcements.</Empty>}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel title="Food menu · today" to="/tenant/food" linkLabel="Full week" className="xl:col-span-9">
          {data.food.meals.some((m) => m.items) ? (
            <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {data.food.meals.map(({ meal, time, items }) => {
                const [label, icon, tone] = MEALS[meal] || [meal, Soup, 'orange']
                return (
                  <li key={meal} className="flex gap-3 rounded-xl border border-line p-3">
                    <IconCircle icon={icon} tone={tone} className="!h-10 !w-10" />
                    <div className="min-w-0"><p className="text-sm font-bold text-ink-950">{label}</p>{time ? <p className="text-xs text-ink-500">{time}</p> : null}<p className="text-sm text-ink-700">{items || 'Not listed'}</p></div>
                  </li>
                )
              })}
            </ul>
          ) : <Empty>The food menu for today has not been added.</Empty>}
        </Panel>
        <Panel title="Need help?" className="xl:col-span-3">
          <p className="text-sm text-ink-600">{contacts.length > 1 ? `${contacts.length} managers look after your property.` : contact ? `${contact.role}: ${contact.name}` : 'Please speak to the staff at your property.'}</p>
          {contacts.length ? (
            <div className="mt-3 grid gap-2">
              <Button className="w-full" onClick={() => setCalling(true)}><Phone size={16} /> Call manager</Button>
              <Link to="/tenant/complaints"><Button variant="secondary" className="w-full">Raise a complaint{data.openComplaints ? ` (${data.openComplaints} open)` : ''}</Button></Link>
            </div>
          ) : null}
        </Panel>
      </div>
    </div>
  )
}
