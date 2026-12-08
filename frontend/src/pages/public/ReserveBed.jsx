import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { publicApi } from '../../services/apis'
import { fieldErrors } from '../../services/apiClient'
import { Button, Card, Field, Input, Select, Skeleton } from '../../components/ui'
import { CopyRow } from '../../components/money/CopyRow'
import { UpiPhoto } from '../../components/money/UpiPhoto'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'
import { todayIndia } from '../../utils/dates'
import { ROOM_LABELS } from '../leads/ListingPage'
import { DateInput } from '../../components/ui/DateInput'

const MAX_DAYS_AHEAD = 60
const lastDay = () => new Date(Date.parse(`${todayIndia()}T00:00:00Z`) + MAX_DAYS_AHEAD * 86400000).toISOString().slice(0, 10)
const upiQuery = ({ upiId, name, amount, note }) => new URLSearchParams({ pa: upiId, pn: name || 'Livana Living', am: String(amount), cu: 'INR', tn: note.slice(0, 60) }).toString()
const APPS = [['Google Pay', 'tez://upi/pay?'], ['PhonePe', 'phonepe://pay?'], ['Paytm', 'paytmmp://pay?'], ['Any UPI app', 'upi://pay?']]

const Steps = ({ now }) => (
  <ol className="flex gap-2 text-xs font-semibold" aria-label="Steps">
    {['Your details', 'Pay the token', 'We check and confirm'].map((label, i) => (
      <li key={label} aria-current={i === now ? 'step' : undefined} className={`flex-1 border-t-2 pt-1.5 ${i <= now ? 'border-brand text-ink-950' : 'border-line text-ink-500'}`}>{i + 1}. {label}</li>
    ))}
  </ol>
)

function ReserveForm({ orgSlug, slug }) {
  const info = useQuery({ queryKey: ['reserve-info', orgSlug, slug], queryFn: () => publicApi.reserveInfo(orgSlug, slug), retry: false })
  const [step, setStep] = useState(0)
  const [form, setForm] = useState({ name: '', phone: '', gender: '', sharing: '', moveInDate: todayIndia(), website: '' })
  const [utr, setUtr] = useState('')
  const [photo, setPhoto] = useState(null)
  const [errors, setErrors] = useState({})
  const [done, setDone] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const fail = (e) => { setErrors(fieldErrors(e)); toast.error(e.errors?.[0]?.message || e.message) }

  const types = (info.data?.types || []).filter((t) => t.open > 0)
  const sharing = form.sharing || (types.length === 1 ? types[0].type : '')
  const details = () => ({ ...form, sharing, amount: info.data.amount })
  // Anything that would be refused is found out here, before any money is paid.
  const check = useMutation({ mutationFn: () => publicApi.reserveCheck(orgSlug, slug, details()), onSuccess: () => { setErrors({}); setStep(1) }, onError: fail })
  const send = useMutation({
    mutationFn: async () => {
      const data = await publicApi.reserve(orgSlug, slug, { ...details(), utr })
      // The request is saved first: a photo that fails to upload never loses it.
      const photoFailed = photo && data.token ? await publicApi.addReservationProof(data.token, photo).then(() => false, () => true) : false
      return { ...data, photoFailed }
    },
    onSuccess: (data) => setDone(data),
    onError: fail,
  })

  if (info.isLoading) return <Skeleton className="h-40 w-full" />
  if (info.isError) return <p className="text-sm text-danger" role="alert">{info.error.message}</p>
  if (done) {
    const link = done.token ? `${window.location.origin}/reservation/${done.token}` : null
    return (
      <div className="grid gap-3">
        <Steps now={2} />
        <h3 className="text-xl font-semibold text-ink-950">Request sent. Your bed is not held yet.</h3>
        <p className="text-sm text-ink-700">We will check your payment in our bank. After that your bed is confirmed, or we tell you why not.</p>
        {done.photoFailed ? <p className="text-sm text-warning" role="alert">Your request is saved, but the photo could not be uploaded. You can add it from your request page.</p> : null}
        {link ? (
          <>
            <p className="text-sm font-semibold text-ink-950">Save this private link to see the answer:</p>
            <CopyRow label="Your reservation link" value={link} />
            <div><Link to={`/reservation/${done.token}`}><Button>See my request</Button></Link></div>
          </>
        ) : null}
      </div>
    )
  }
  if (!types.length) return <p className="text-sm text-ink-700">No bed is open for online reservation right now. Please send an enquiry below.</p>

  const { amount, upi, terms, property } = info.data
  const pay = { upiId: upi.upiId, name: upi.name, amount, note: `Bed token ${property}` }

  return (
    <div className="grid gap-4">
      <Steps now={step} />
      {step === 0 ? (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); check.mutate() }}>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Field label="Your full name" required error={errors.name}><Input value={form.name} onChange={set('name')} autoComplete="name" required minLength={2} maxLength={100} /></Field>
            <Field label="Mobile number" required error={errors.phone}><Input type="tel" inputMode="numeric" value={form.phone} onChange={set('phone')} autoComplete="tel" required maxLength={16} placeholder="10 digits" /></Field>
            <Field label="Gender" required error={errors.gender}><Select value={form.gender} onChange={set('gender')} required><option value="">Choose</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></Select></Field>
            <Field label="Room type" required error={errors.sharing}><Select value={sharing} onChange={set('sharing')} required><option value="">Choose</option>{types.map((t) => <option key={t.type} value={t.type}>{ROOM_LABELS[t.type]} ({t.open} open)</option>)}</Select></Field>
            <Field label="Move-in date" required error={errors.moveInDate}><DateInput value={form.moveInDate} min={todayIndia()} max={lastDay()} onChange={set('moveInDate')} required /></Field>
          </div>
          {/* Bots fill every field; people never see this one. */}
          <input type="text" name="website" value={form.website} onChange={set('website')} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
          <Button type="submit" size="lg" loading={check.isPending}>Continue to payment</Button>
        </form>
      ) : (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate() }}>
          <div className="rounded-xl bg-brand-soft p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-600">Token to pay now</p>
            <p className="tabular text-3xl font-bold text-ink-950">{formatINR(amount)}</p>
          </div>
          <div className="rounded-xl border border-line p-4 text-sm text-ink-700">
            <p className="font-semibold text-ink-950">Before you pay</p>
            <p className="mt-1 whitespace-pre-line">{terms || 'Ask us about the refund rules before you pay.'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="rounded-xl bg-white p-3"><QRCodeSVG value={`upi://pay?${upiQuery(pay)}`} size={148} title={`UPI QR code for ${formatINR(amount)}`} /></div>
            <div className="min-w-0 flex-1 basis-52">
              <p className="text-sm text-ink-600">Scan with any UPI app{upi.name ? <> · pays <strong className="text-ink-950">{upi.name}</strong></> : null}</p>
              <CopyRow label="UPI ID" value={upi.upiId} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 md:hidden">
            {APPS.map(([label, scheme]) => <a key={label} href={`${scheme}${upiQuery(pay)}`} className="rounded-xl border border-line px-3 py-2.5 text-center text-sm font-semibold text-ink-950">{label}</a>)}
          </div>
          <div className="grid gap-1.5">
            <p className="text-[13px] font-semibold text-ink-800">Payment photo <span className="font-normal text-ink-600">(optional)</span></p>
            <UpiPhoto label="Add payment photo" expected={amount} initialFile={photo} onFile={setPhoto} onRead={(r) => { if (r.utr) setUtr(r.utr) }} />
            <p className="text-xs text-ink-600">A screenshot helps us check faster. You can send your request without it.</p>
          </div>
          <Field label="After paying, enter the 12 digit UPI reference number (UTR)" required error={errors.utr}>
            <Input value={utr} inputMode="numeric" maxLength={12} placeholder="12 digits" onChange={(e) => setUtr(e.target.value.replace(/\D/g, '').slice(0, 12))} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(0)}>Back</Button>
            <Button type="submit" loading={send.isPending} disabled={utr.length !== 12}>I have paid: send my request</Button>
          </div>
        </form>
      )}
    </div>
  )
}

// "Reserve online" on a property's public page.
export function ReserveBed({ orgSlug, slug, amount }) {
  const [open, setOpen] = useState(false)
  return (
    <Card className="grid gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-ink-950">Reserve a bed online</h2>
          <p className="text-sm text-ink-600">Pay a token of {formatINR(amount)} by UPI. The bed is held after we check your payment.</p>
        </div>
        {!open ? <Button size="lg" onClick={() => setOpen(true)}>Reserve online</Button> : null}
      </div>
      {open ? <ReserveForm orgSlug={orgSlug} slug={slug} /> : null}
    </Card>
  )
}
