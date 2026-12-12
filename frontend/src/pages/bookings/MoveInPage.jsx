import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { bookingApi } from '../../services/apis'
import { Button, Card, ErrorState, Field, Input, PageHeader, Select, Skeleton } from '../../components/ui'
import { StepBar } from '../../components/ui/StepBar'
import { papersBody, PapersFields, papersForm } from '../../components/booking/BookingPapers'
import { missingPersonDetails } from '../../utils/licence'
import { IdCheck } from '../../components/booking/IdCheck'
import { AgreementTerms, termsBody, termsFrom } from '../../components/booking/AgreementTerms'
import { rentCycleFor } from '../../utils/agreement'
import { BedPicker } from '../../components/money/BedPicker'
import { ListedPrice } from '../../components/pricing/ListedPrice'
import { MoneyFields, moneyBody, noMoney } from '../../components/money/MoneyFields'
import { UpiQr } from '../../components/money/PaymentSummary'
import { toast } from '../../store/toastStore'
import { formatINR, nameOf, toInputDate } from '../../utils/format'
import { todayIndia } from '../../utils/dates'
import { DateInput } from '../../components/ui/DateInput'

const Line = ({ label, value, strong }) => (
  <div className={`flex justify-between gap-3 py-1.5 ${strong ? 'font-semibold text-ink-950' : 'text-ink-700'}`}><span>{label}</span><span>{value}</span></div>
)

function MoveInForm({ booking }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const today = todayIndia()
  const planned = toInputDate(booking.expectedMoveInDate)
  const [form, setForm] = useState({
    roomId: booking.room?._id || '',
    bedId: booking.bed?.status === 'AVAILABLE' ? booking.bed._id : '',
    moveInDate: planned < today ? planned : today,
    name: booking.person.name || '',
    phone: booking.person.phone || '',
    email: booking.guest?.email || '',
    gender: booking.guest?.gender || '',
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelation: '',
    monthlyRent: booking.monthlyRent || '',
    firstMonthRent: '',
    depositAmount: booking.depositAmount || '',
  })
  const [depositNow, setDepositNow] = useState(noMoney)
  const [listed, setListed] = useState(null)
  // A booking with no agreed amount takes the listed one of the chosen bed.
  const onListed = (offer) => {
    setListed(offer)
    if (offer) setForm((f) => ({ ...f, monthlyRent: f.monthlyRent || offer.monthlyPrice || '', depositAmount: f.depositAmount === '' ? offer.deposit ?? '' : f.depositAmount }))
  }
  const savedPapers = booking.kyc?.details || {}
  const [terms, setTerms] = useState(() => termsFrom(booking, planned, toInputDate))
  const [papers, setPapers] = useState(() => papersForm(savedPapers))
  const [rentNow, setRentNow] = useState(noMoney)
  // A quick move-in: the ID, licence and agreement details are added later from the checklist.
  const [later, setLater] = useState(false)
  const mayVerify = booking.can.verify
  const [markVerified, setMarkVerified] = useState(mayVerify)
  const [step, setStep] = useState(1)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const collects = booking.can.collect
  const steps = booking.tenant
    ? ['Bed & date', 'Resident', 'Rent & money']
    : ['Bed & date', 'Resident', 'Licence & ID', 'Rent & money']
  const totalSteps = steps.length
  const stepName = steps[step - 1]
  const goNext = () => {
    if (stepName === 'Bed & date' && (!form.bedId || !form.moveInDate)) {
      toast.error('Pick a free bed and move-in date first.')
      return
    }
    if (stepName === 'Resident') {
      if (form.name.trim().length < 2 || form.phone.replace(/\D/g, '').length < 10) {
        toast.error('Enter the resident’s full name and 10-digit mobile number.')
        return
      }
      if (!later && !form.gender) {
        toast.error('Choose the resident’s gender.')
        return
      }
    }
    if (stepName === 'Licence & ID' && missing.length > 0) {
      toast.error(`Still needed: ${missing.join(', ')} (or choose Quick move-in).`)
      return
    }
    setStep((s) => Math.min(totalSteps, s + 1))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const rent = Number(form.monthlyRent || 0)
  const firstRent = form.firstMonthRent === '' ? rent : Number(form.firstMonthRent)
  const deposit = Number(form.depositAmount || 0)
  const token = booking.tokenPaid
  // The token comes off the first month's rent; anything above it counts towards the deposit.
  const tokenToRent = Math.min(token, firstRent)
  const depositGot = token - tokenToRent + Number(depositNow.amount || 0)
  const rentGot = tokenToRent + Number(rentNow.amount || 0)
  // Rent above the first month is saved as advance rent for the next months (up to 12 months).
  const advanceGot = Math.max(0, rentGot - firstRent)
  const firstRentGot = rentGot - advanceGot
  const needsRef = advanceGot > 0 && rentNow.method !== 'CASH' && !String(rentNow.reference || '').trim()
  const problem =
    deposit > 0 && depositGot > deposit ? 'The deposit received is more than the agreed deposit.'
    : advanceGot > 0 && !mayVerify ? 'Only the owner or a manager who can verify payments can take advance rent. Take only the first month here.'
    : advanceGot > rent * 12 ? `Advance rent can be at most 12 months of rent (${formatINR(rent * 12)}).`
    : needsRef ? 'Enter the transaction number for the advance rent.'
    : ''

  const missing = booking.tenant || later ? [] : missingPersonDetails({ name: form.name, gender: form.gender, details: papers, idLast4: savedPapers.idLast4 })

  const save = useMutation({
    mutationFn: async () => {
      // The licence details are saved first; the server will not move anyone in without them.
      if (!booking.tenant && !later) await bookingApi.saveDetails(booking._id, papersBody(papers))
      const emergency = { name: form.emergencyName.trim(), phone: form.emergencyPhone.trim(), relationship: form.emergencyRelation.trim() }
      return bookingApi.moveIn(booking._id, {
        bedId: form.bedId,
        moveInDate: form.moveInDate,
        name: form.name,
        phone: form.phone,
        email: form.email,
        ...(form.gender ? { gender: form.gender } : {}),
        ...(later ? { skipDetails: true } : {}),
        ...(emergency.name || emergency.phone ? { emergencyContact: emergency } : {}),
        monthlyRent: rent,
        firstMonthRent: firstRent,
        depositAmount: deposit,
        ...termsBody(terms),
        tokenAppliesTo: 'RENT',
        ...(moneyBody(depositNow) ? { depositNow: moneyBody(depositNow) } : {}),
        ...(moneyBody(rentNow) ? { rentNow: moneyBody(rentNow) } : {}),
        markVerified: mayVerify && markVerified,
      })
    },
    onSuccess: (data) => {
      if (data.advanceNote) toast.error(data.advanceNote)
      toast.success(later ? 'Moved in. Add the ID and licence details from the checklist.' : 'Moved in. Now sign the agreement.')
      // Mark everything stale without refetching now: a fresh copy of this booking would send this page back to
      // the booking before the checklist could open.
      qc.invalidateQueries({ refetchType: 'none' })
      navigate(later ? `/tenants/${data.tenantId}/onboarding` : `/tenants/${data.tenantId}/sign`, { replace: true })
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (step < totalSteps) goNext(); else save.mutate() }}>
      <Card className="p-4 sm:p-5">
        <StepBar steps={steps} current={step} onStep={(n) => setStep(n)} hint={nameOf(booking.property)} />
      </Card>

      {stepName === 'Bed & date' ? (
        <Card key="step-bed" className="step-enter grid gap-4 p-5">
          <h2 className="font-display text-xl text-ink-950">1. Choose bed &amp; move-in date</h2>
          <BedPicker propertyId={booking.property?._id} moveInDate={form.moveInDate} bookingId={booking._id} roomId={form.roomId} bedId={form.bedId} show={['FREE', 'FREES_ON', 'MAINTENANCE']} allow={['FREE']} bedRequired onChange={(v) => setForm({ ...form, ...v })} onListed={onListed} />
          <p className="text-xs text-ink-500">A bed marked “vacant from” opens here once the leaving resident has been moved out.</p>
          <Field label="Moved in on" required><DateInput max={today} value={form.moveInDate} onChange={set('moveInDate')} required /></Field>
        </Card>
      ) : null}

      {stepName === 'Resident' ? (
        <Card key="step-resident" className="step-enter grid gap-4 p-5">
          <h2 className="font-display text-xl text-ink-950">2. Resident details</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name" required hint="First and last name, as on the ID"><Input value={form.name} onChange={set('name')} required minLength={2} maxLength={100} /></Field>
            <Field label="Mobile number" required><Input type="tel" value={form.phone} onChange={set('phone')} required maxLength={16} /></Field>
            <Field label="Gender" required={!later}><Select value={form.gender} onChange={set('gender')} required={!later}><option value="">Choose</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></Select></Field>
            <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} maxLength={120} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Emergency contact"><Input value={form.emergencyName} onChange={set('emergencyName')} maxLength={100} /></Field>
            <Field label="Their number"><Input type="tel" value={form.emergencyPhone} onChange={set('emergencyPhone')} maxLength={16} /></Field>
            <Field label="Relation"><Input value={form.emergencyRelation} onChange={set('emergencyRelation')} maxLength={50} /></Field>
          </div>
        </Card>
      ) : null}

      {stepName === 'Licence & ID' && !booking.tenant ? (
        <Card key="step-licence" className="step-enter grid gap-4 p-5">
          <div>
            <h2 className="font-display text-xl text-ink-950">3. Licence &amp; ID details</h2>
            <p className="text-sm text-ink-600">Everything marked * goes into the agreement.</p>
          </div>
          <label className="pressable flex items-start gap-2 rounded-xl border border-line p-3 text-sm text-ink-800">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]" checked={later} onChange={(e) => setLater(e.target.checked)} />
            <span>Quick move-in: add the ID and licence details later<span className="block text-xs text-ink-600">The resident moves in now. The move-in checklist shows what is still missing, and the agreement cannot be made until it is added.</span></span>
          </label>
          {later ? null : <>
          <IdCheck propertyId={booking.property?._id} onFill={({ name, gender, papers: found }) => {
            setForm((f) => ({ ...f, ...(name ? { name } : {}), ...(gender ? { gender } : {}) }))
            setPapers((p) => ({ ...p, ...found }))
          }} />
          <PapersFields value={papers} onChange={setPapers} idLast4={savedPapers.idLast4} required />
          {missing.length ? <p className="text-sm text-warning" role="status">Still needed: {missing.join(', ')}.</p> : null}
          </>}
        </Card>
      ) : null}

      {stepName === 'Rent & money' ? (
        <div key="step-money" className="step-enter grid gap-5">
          <Card className="grid gap-4 p-5">
            <h2 className="font-display text-xl text-ink-950">{booking.tenant ? '3' : '4'}. Rent and deposit</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Field label="Monthly rent (₹)" required><Input type="number" min="1" value={form.monthlyRent} onChange={set('monthlyRent')} required /></Field>
                <ListedPrice listed={listed ? listed.monthlyPrice : undefined} value={form.monthlyRent} onUse={(amount) => setForm({ ...form, monthlyRent: amount })} />
              </div>
              <Field label="Rent for this first month (₹)"><Input type="number" min="0" value={form.firstMonthRent} placeholder={String(rent || '')} onChange={set('firstMonthRent')} /></Field>
              <Field label="Rent cycle" hint="Follows the move-in date"><Input value={rentCycleFor(form.moveInDate).label} readOnly disabled /></Field>
              <div>
                <Field label="Security deposit agreed (₹)"><Input type="number" min="0" value={form.depositAmount} onChange={set('depositAmount')} /></Field>
                <ListedPrice kind="deposit" listed={listed ? listed.deposit : undefined} value={form.depositAmount} onUse={(amount) => setForm({ ...form, depositAmount: amount })} />
              </div>
            </div>
            <p className="text-xs text-ink-500">Change the first month’s rent if the person joins in the middle of a month.</p>
            <AgreementTerms moveInDate={form.moveInDate} value={terms} onChange={setTerms} />
          </Card>

          <Card className="grid gap-4 p-5">
            <h2 className="font-display text-xl text-ink-950">Money received now</h2>
            {token > 0 ? (
              <p className="rounded-xl border border-line p-3 text-sm text-ink-700">Token amount <strong>{formatINR(token)}</strong> is taken off the first month’s rent{token > tokenToRent ? `; the extra ${formatINR(token - tokenToRent)} goes to the deposit` : ''}. Rent left to pay: <strong>{formatINR(Math.max(0, firstRent - tokenToRent))}</strong>.</p>
            ) : null}
            {collects ? (
              <>
                <MoneyFields label="Deposit received now (₹)" value={depositNow} onChange={setDepositNow} />
                <MoneyFields label="Rent received now (₹)" value={rentNow} onChange={setRentNow} />
              </>
            ) : <p className="text-sm text-ink-600">You are not allowed to record money. A manager can add it afterwards.</p>}
            <div className="rounded-xl border border-line p-4 text-sm">
              <Line label="Deposit received" value={formatINR(depositGot)} />
              <Line label="Deposit still pending" value={formatINR(Math.max(0, deposit - depositGot))} strong />
              <Line label="First rent received" value={formatINR(firstRentGot)} />
              <Line label="First rent still pending" value={formatINR(Math.max(0, firstRent - rentGot))} strong />
              {advanceGot > 0 ? <Line label={`Advance rent for the next months (${rent > 0 ? (advanceGot / rent).toFixed(1).replace(/\.0$/, '') : 0} months)`} value={formatINR(advanceGot)} /> : null}
            </div>
            {mayVerify ? (
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={markVerified} onChange={(e) => setMarkVerified(e.target.checked)} /> I have received the rent money; mark it verified and issue the receipt</label>
            ) : <p className="text-xs text-ink-500">Rent you collect stays “pending” until a manager or the owner verifies it.</p>}
            {problem ? <p className="text-sm text-danger" role="alert">{problem}</p> : null}
          </Card>

          {collects ? <UpiQr propertyId={booking.property?._id} note={`Move-in ${form.name}`.trim()} options={[{ label: 'Everything pending', amount: Math.max(0, deposit - depositGot) + Math.max(0, firstRent - rentGot) }, { label: 'Rent pending', amount: Math.max(0, firstRent - rentGot) }, { label: 'Deposit pending', amount: Math.max(0, deposit - depositGot) }]} /> : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        {step > 1 ? (
          <Button variant="secondary" size="lg" onClick={() => { setStep((s) => s - 1); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
            <ArrowLeft size={16} /> Back
          </Button>
        ) : <span />}
        {step < totalSteps ? (
          <Button type="button" size="lg" onClick={goNext}>
            Next: {steps[step]} <ArrowRight size={16} />
          </Button>
        ) : (
          <Button type="submit" size="lg" loading={save.isPending} disabled={Boolean(problem) || !form.bedId || missing.length > 0}>
            Allocate bed &amp; move in
          </Button>
        )}
      </div>
    </form>
  )
}

export function MoveInPage() {
  const { bookingId } = useParams()
  const query = useQuery({ queryKey: ['booking', bookingId], queryFn: () => bookingApi.get(bookingId), refetchOnWindowFocus: false })

  if (query.isLoading) return <Skeleton className="h-96 w-full" />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const booking = query.data
  if (!['PENDING', 'CONFIRMED'].includes(booking.status) || !booking.can.moveIn) return <Navigate to={`/bookings/${bookingId}`} replace />

  return (
    <div className="mx-auto max-w-2xl">
      <Link to={`/bookings/${bookingId}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-950"><ArrowLeft size={16} /> Booking</Link>
      <PageHeader title={`Move in ${booking.person.name || ''}`} description={nameOf(booking.property)} />
      <MoveInForm booking={booking} />
    </div>
  )
}
