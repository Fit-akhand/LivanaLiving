import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, FileCheck2, ShieldCheck, Upload, X } from 'lucide-react'
import { allocationApi, bookingApi, depositApi } from '../../services/apis'
import { Modal } from '../modals/Modal'
import { Button, Field, Input, Select } from '../ui'
import { DateInput } from '../ui/DateInput'
import { StepBar } from '../ui/StepBar'
import { PapersFields, papersForm } from '../booking/BookingPapers'
import { AgreementTerms, termsBody, termsFrom } from '../booking/AgreementTerms'
import { METHODS } from '../money/MoneyFields'
import { UpiPhoto } from '../money/UpiPhoto'
import { PhotoButton } from '../camera/PhotoButton'
import { rentCycleFor } from '../../utils/agreement'
import { missingPersonDetails } from '../../utils/licence'
import { compressImage } from '../../utils/imageCompress'
import { formatDate, formatINR } from '../../utils/format'
import { todayIndia } from '../../utils/dates'
import { toast } from '../../store/toastStore'

const pad = (n) => String(n).padStart(2, '0')
const STEPS = ['Person & stay', 'Agreement', 'Security', 'Rent & save']

function monthsBetween(fromMonth, toMonth) {
  if (!fromMonth || !toMonth || !/^\d{4}-\d{2}$/.test(fromMonth) || !/^\d{4}-\d{2}$/.test(toMonth)) return []
  const [fy, fm] = fromMonth.split('-').map(Number)
  const [ty, tm] = toMonth.split('-').map(Number)
  const total = (ty - fy) * 12 + (tm - fm)
  if (total < 0 || total > 36) return []
  const out = []
  let y = fy
  let m = fm
  for (let i = 0; i <= total; i += 1) {
    out.push(`${y}-${pad(m)}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

function shortMonth(ym) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' })
}

function shareAcrossMonths(amount, monthlyRent, months) {
  const num = Number(amount || 0)
  const rent = Number(monthlyRent || 0)
  if (num <= 0 || rent <= 0 || !months.length) return []
  let left = num
  const shares = []
  for (const ym of months) {
    if (left <= 0) break
    const take = Math.min(left, rent)
    shares.push({ month: ym, label: shortMonth(ym), amount: take })
    left -= take
  }
  return shares
}

function ProofAttachment({ label, file, onChange }) {
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!file) {
      setPreview('')
      return undefined
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const pick = async (raw) => {
    if (!raw) return
    const compressed = await compressImage(raw)
    if (compressed.size > 4 * 1024 * 1024) {
      toast.error('The photo is larger than 4 MB.')
      return
    }
    onChange(compressed)
  }

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-line bg-paper/50 p-2.5">
      {file && preview ? (
        <div className="flex items-center gap-2">
          <img src={preview} alt={label} className="h-11 w-11 rounded-lg border border-line object-cover" />
          <span className="text-xs font-medium text-ink-700">Photo attached</span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-md p-1 text-ink-500 hover:text-danger"
            aria-label={`Remove ${label}`}
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <span className="text-xs text-ink-600">{label} (optional)</span>
      )}
      <div className="ml-auto flex flex-wrap gap-2">
        <PhotoButton title={label} label={file ? 'Retake' : 'Take photo'} onPhoto={pick} />
        <label className="pressable inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:border-brand">
          <Upload size={13} /> Choose photo
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) pick(f)
            }}
          />
        </label>
      </div>
    </div>
  )
}

export function AddResidentModal({ open, property, room, bed, onClose }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const today = todayIndia()
  const currentMonth = today.slice(0, 7)

  const [step, setStep] = useState(1)
  const [form, setForm] = useState({
    name: '',
    phone: '',
    gender: '',
    email: '',
    moveInDate: today,
    monthlyRent: '',
    cycleOverride: '', // empty = follows date automatically
    makeAgreement: false,
  })
  const [papers, setPapers] = useState(() => papersForm({}))
  const [terms, setTerms] = useState(() => termsFrom({ agreementMonths: 11, lockInMonths: 11 }, today))

  const [security, setSecurity] = useState({
    full: '',
    amount: '',
    receivedOn: today,
    method: 'UPI',
    reference: '',
  })
  const [securityPhoto, setSecurityPhoto] = useState(null)

  const [rent, setRent] = useState({
    mode: 'PAID',
    fromMonth: currentMonth,
    amount: '',
    paymentDate: today,
    method: 'UPI',
    reference: '',
  })
  const [rentPhoto, setRentPhoto] = useState(null)
  const [rentAmountTouched, setRentAmountTouched] = useState(false)

  // Pre-fill listed monthly rent & deposit for this room if configured.
  const bedsOffer = useQuery({
    queryKey: ['booking-beds-offer', property?._id],
    queryFn: () => bookingApi.beds({ propertyId: property._id }),
    enabled: Boolean(open && property?._id),
  })

  useEffect(() => {
    if (!bedsOffer.data || !room?._id) return
    const match = (bedsOffer.data || []).find((r) => String(r._id) === String(room._id))
    const offer = match?.offer
    if (!offer) return
    setForm((f) => ({
      ...f,
      monthlyRent: f.monthlyRent === '' && offer.monthlyPrice ? String(offer.monthlyPrice) : f.monthlyRent,
    }))
    setSecurity((s) => ({
      ...s,
      full: s.full === '' && offer.deposit != null ? String(offer.deposit) : s.full,
      amount: s.amount === '' && offer.deposit != null ? String(offer.deposit) : s.amount,
    }))
    if (!rentAmountTouched && offer.monthlyPrice) {
      setRent((r) => ({ ...r, amount: r.amount === '' ? String(offer.monthlyPrice) : r.amount }))
    }
  }, [bedsOffer.data, room?._id, rentAmountTouched])

  const autoCycle = rentCycleFor(form.moveInDate)
  const activeCycle = form.cycleOverride || autoCycle.cycle
  const activeCycleLabel =
    activeCycle === '1 to 7' ? '1 to 7 (due on the 1st)' : '15 to 20 (due on the 15th)'

  const monthlyRentNum = Number(form.monthlyRent || 0)
  const months = monthsBetween(rent.fromMonth, currentMonth)
  const maxRentPayable = monthlyRentNum * months.length
  const rentAmountNum = Number(rent.amount || 0)
  const shares = rent.mode === 'PAID' ? shareAcrossMonths(rentAmountNum, monthlyRentNum, months) : []

  const onDateChange = (e) => {
    const nextDate = e.target.value
    const nextMonth = nextDate ? nextDate.slice(0, 7) : currentMonth
    setForm((f) => ({ ...f, moveInDate: nextDate }))
    if (nextMonth && nextMonth <= currentMonth) {
      setRent((r) => ({ ...r, fromMonth: nextMonth }))
    }
  }

  const onMonthlyRentChange = (e) => {
    const val = e.target.value
    setForm((f) => ({ ...f, monthlyRent: val }))
    if (!rentAmountTouched) {
      setRent((r) => ({ ...r, amount: val }))
    }
  }

  const missingAgreement = form.makeAgreement
    ? missingPersonDetails({ name: form.name, gender: form.gender, details: papers })
    : []

  const rentError =
    !months.length
      ? `Choose a month up to ${currentMonth} (at most 36 months back).`
      : rent.mode === 'PAID' && monthlyRentNum > 0 && rentAmountNum > maxRentPayable
        ? `Amount paid cannot exceed ${formatINR(maxRentPayable)} (${months.length} month${months.length === 1 ? '' : 's'} up to ${shortMonth(currentMonth)}).`
        : ''

  const step1Valid =
    form.name.trim().length >= 2 &&
    form.phone.replace(/\D/g, '').length >= 10 &&
    Boolean(form.gender) &&
    Boolean(form.moveInDate) &&
    monthlyRentNum >= 1

  const step2Valid = !form.makeAgreement || !missingAgreement.length
  const secAmt = Number(security.amount || 0)
  const fullSec = security.full === '' ? secAmt : Number(security.full)
  const secLeft = Math.max(0, fullSec - secAmt)
  const secWrong = fullSec < secAmt
  const step3Valid = !secWrong && (secAmt === 0 || security.method !== 'UPI' || Boolean(security.reference.trim()))
  const step4Valid =
    !rentError &&
    (rent.mode === 'UNPAID' || (rentAmountNum >= 1 && (rent.method !== 'UPI' || Boolean(rent.reference.trim()))))

  const nextStep = () => {
    if (step === 1 && !step1Valid) {
      toast.error('Fill in name, 10-digit mobile, gender, shifting date, and monthly rent.')
      return
    }
    if (step === 2 && !step2Valid) {
      toast.error(`Required for agreement: ${missingAgreement.join(', ')}.`)
      return
    }
    if (step === 3 && !step3Valid) {
      toast.error(secWrong ? 'The full security cannot be less than what was received.' : 'Enter the UPI transaction reference (UTR) for security, or change Paid by.')
      return
    }
    setStep((s) => Math.min(STEPS.length, s + 1))
  }

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        bedId: bed._id,
        name: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        gender: form.gender,
        moveInDate: form.moveInDate,
        monthlyRent: monthlyRentNum,
        cycle: activeCycle,
        makeAgreement: form.makeAgreement,
        ...(form.makeAgreement
          ? {
              agreement: {
                fatherName: papers.fatherName.trim(),
                motherName: papers.motherName.trim(),
                singleNameOk: Boolean(papers.singleNameOk),
                permanentAddress: papers.permanentAddress.trim(),
                idType: papers.idType,
                idNumber: papers.idNumber.trim(),
                ...termsBody(terms),
              },
            }
          : {}),
        ...(fullSec > 0
          ? {
              security: {
                amount: secAmt,
                agreed: fullSec,
                receivedOn: security.receivedOn || form.moveInDate,
                method: security.method,
                ...(security.reference.trim() ? { reference: security.reference.trim() } : {}),
              },
            }
          : {}),
        rent:
          rent.mode === 'PAID'
            ? {
                mode: 'PAID',
                fromMonth: rent.fromMonth,
                amount: rentAmountNum,
                paymentDate: rent.paymentDate || today,
                method: rent.method,
                ...(rent.reference.trim() ? { reference: rent.reference.trim() } : {}),
              }
            : {
                mode: 'UNPAID',
                fromMonth: rent.fromMonth,
              },
      }
      const created = await allocationApi.addExisting(body)

      if (securityPhoto && created.depositId) {
        await depositApi.addProof(created.depositId, securityPhoto).catch((e) => {
          toast.error(`Resident saved, but security photo upload failed: ${e.message}`)
        })
      }
      if (rentPhoto && created.paymentIds?.length) {
        await allocationApi.addExistingPaymentProof(created.paymentIds[0], rentPhoto).catch((e) => {
          toast.error(`Resident saved, but rent photo upload failed: ${e.message}`)
        })
      }
      return created
    },
    onSuccess: (data) => {
      toast.success(
        form.makeAgreement
          ? 'Resident added. Complete photo, ID and agreement signing next.'
          : 'Resident added. Opening onboarding checklist.'
      )
      qc.invalidateQueries({ refetchType: 'none' })
      onClose()
      navigate(
        data.nextPath || (form.makeAgreement ? `/tenants/${data.tenantId}/sign` : `/tenants/${data.tenantId}/onboarding`)
      )
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  if (!open || !bed || !room || !property) return null

  return (
    <Modal
      open={open}
      wide
      title={`Add resident · Room ${room.roomNumber}, Bed ${bed.bedNumber}`}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {step > 1 ? (
            <Button variant="secondary" onClick={() => setStep((s) => s - 1)}>
              <ArrowLeft size={15} /> Back
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          )}
          {step < STEPS.length ? (
            <Button onClick={nextStep}>
              Next: {STEPS[step]} <ArrowRight size={15} />
            </Button>
          ) : (
            <Button loading={save.isPending} disabled={!step4Valid} onClick={() => save.mutate()}>
              {form.makeAgreement ? 'Save & sign agreement' : 'Save & open checklist'}
            </Button>
          )}
        </div>
      }
    >
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (step < STEPS.length) nextStep()
          else if (step4Valid) save.mutate()
        }}
      >
        <StepBar
          steps={STEPS}
          current={step}
          onStep={(n) => setStep(n)}
          hint={property.name}
        />

        {/* Step 1: Person & stay */}
        {step === 1 ? (
          <section key="step-1" className="step-enter grid gap-4">
            <p className="rounded-xl bg-brand-soft/60 px-3.5 py-2.5 text-xs text-ink-700">
              Use this for someone who <strong>already lives here</strong>. We’ll set up their bed, rent cycle, security, and past rent in 4 quick steps.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name" required>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="First and last name"
                  required
                  minLength={2}
                  maxLength={100}
                />
              </Field>
              <Field label="Mobile number" required>
                <Input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="10-digit mobile"
                  required
                  maxLength={16}
                />
              </Field>
              <Field label="Gender" required>
                <Select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} required>
                  <option value="">Choose…</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </Select>
              </Field>
              <Field label="Date of shifting" required hint="When they started staying">
                <DateInput max={today} value={form.moveInDate} onChange={onDateChange} required />
              </Field>
              <Field label="Monthly rent (₹)" required>
                <Input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={form.monthlyRent}
                  onChange={onMonthlyRentChange}
                  required
                />
              </Field>
              <Field
                label="Rent cycle"
                hint={
                  form.cycleOverride
                    ? `Changed by hand (shifting date gives ${autoCycle.cycle}).`
                    : 'Auto-picked from shifting date; change if needed.'
                }
              >
                <Select
                  value={activeCycle}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cycleOverride: e.target.value === autoCycle.cycle ? '' : e.target.value,
                    })
                  }
                >
                  <option value="1 to 7">1 to 7 (due on the 1st)</option>
                  <option value="15 to 20">15 to 20 (due on the 15th)</option>
                </Select>
              </Field>
            </div>
            <p className="text-xs text-ink-500">Selected cycle: {activeCycleLabel}</p>
          </section>
        ) : null}

        {/* Step 2: Agreement */}
        {step === 2 ? (
          <section key="step-2" className="step-enter grid gap-4">
            <div>
              <h3 className="font-display text-lg text-ink-950">Do you want to make an agreement?</h3>
              <p className="mt-0.5 text-xs text-ink-600">
                Choose <strong>Yes</strong> if they need a signed licence agreement. Choose <strong>No</strong> to skip straight to security & rent.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Make agreement">
              <button
                type="button"
                aria-pressed={!form.makeAgreement}
                onClick={() => setForm({ ...form, makeAgreement: false })}
                className={`pressable flex items-start gap-3 rounded-2xl border p-4 text-left ${
                  !form.makeAgreement
                    ? 'border-brand bg-brand-soft/60 ring-2 ring-brand/20'
                    : 'border-line bg-paper/50 hover:border-ink-300'
                }`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-card text-ink-700 shadow-xs">
                  <ShieldCheck size={18} />
                </span>
                <span>
                  <span className="block text-sm font-bold text-ink-950">No agreement now</span>
                  <span className="mt-0.5 block text-xs text-ink-600">Skip ID & parents’ details. You can add them later from the checklist.</span>
                </span>
              </button>

              <button
                type="button"
                aria-pressed={form.makeAgreement}
                onClick={() => setForm({ ...form, makeAgreement: true })}
                className={`pressable flex items-start gap-3 rounded-2xl border p-4 text-left ${
                  form.makeAgreement
                    ? 'border-brand bg-brand-soft/60 ring-2 ring-brand/20'
                    : 'border-line bg-paper/50 hover:border-ink-300'
                }`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white shadow-xs">
                  <FileCheck2 size={18} />
                </span>
                <span>
                  <span className="block text-sm font-bold text-ink-950">Yes, make agreement</span>
                  <span className="mt-0.5 block text-xs text-ink-600">Fill in parents’ names, address, ID, and agreement months now.</span>
                </span>
              </button>
            </div>

            {form.makeAgreement ? (
              <div className="step-enter grid gap-4 border-t border-line pt-3">
                <PapersFields value={papers} onChange={setPapers} required />
                <AgreementTerms moveInDate={form.moveInDate} value={terms} onChange={setTerms} />
                {missingAgreement.length ? (
                  <p className="text-xs font-medium text-warning" role="status">
                    Required for agreement: {missingAgreement.join(', ')}.
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Step 3: Security deposit */}
        {step === 3 ? (
          <section key="step-3" className="step-enter grid gap-4">
            <div>
              <h3 className="font-display text-lg text-ink-950">Security deposit</h3>
              <p className="mt-0.5 text-xs text-ink-600">
                Enter the full security and how much of it you have received. Received can be 0: the rest is shown as “Security still to come”.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full security (₹)" hint="0 if no security is taken">
                <Input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={security.full}
                  onChange={(e) => setSecurity({ ...security, full: e.target.value })}
                />
              </Field>
              <Field label="Received now (₹)" hint="0 if nothing is received yet">
                <Input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={security.amount}
                  onChange={(e) => setSecurity({ ...security, amount: e.target.value })}
                />
              </Field>
              <Field label="Received on">
                <DateInput
                  max={today}
                  value={security.receivedOn}
                  onChange={(e) => setSecurity({ ...security, receivedOn: e.target.value })}
                />
              </Field>
              <Field label="Paid by">
                <Select
                  value={security.method}
                  onChange={(e) => setSecurity({ ...security, method: e.target.value })}
                >
                  {Object.entries(METHODS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={security.method === 'CASH' ? 'Receipt / slip note' : 'Transaction ID (UTR)'}
                required={secAmt > 0 && security.method === 'UPI'}
              >
                <Input
                  value={security.reference}
                  onChange={(e) => setSecurity({ ...security, reference: e.target.value })}
                  maxLength={100}
                />
              </Field>
            </div>
            {secWrong ? <p className="text-sm text-danger" role="alert">The full security cannot be less than what was received.</p> : secLeft ? <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-800">Security still to come: <strong>{formatINR(secLeft)}</strong></p> : null}
            {secAmt > 0 ? (
              <>
                <UpiPhoto
                  expected={secAmt}
                  onRead={(r) => {
                    if (r.amount || r.utr) {
                      setSecurity((s) => ({
                        ...s,
                        method: 'UPI',
                        amount: r.amount != null ? String(r.amount) : s.amount,
                        reference: r.utr ?? s.reference,
                      }))
                    }
                  }}
                />
                <ProofAttachment label="Security payment photo" file={securityPhoto} onChange={setSecurityPhoto} />
              </>
            ) : null}
          </section>
        ) : null}

        {/* Step 4: Rent & confirm */}
        {step === 4 ? (
          <section key="step-4" className="step-enter grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg text-ink-950">Rent status</h3>
                <p className="text-xs text-ink-600">Has the resident already paid rent, or is it pending?</p>
              </div>
              <div className="inline-flex rounded-xl border border-line bg-paper p-1" role="group" aria-label="Rent status">
                <button
                  type="button"
                  aria-pressed={rent.mode === 'PAID'}
                  onClick={() => setRent({ ...rent, mode: 'PAID' })}
                  className={`pressable rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    rent.mode === 'PAID' ? 'bg-brand text-white' : 'text-ink-700 hover:text-ink-950'
                  }`}
                >
                  Rent paid
                </button>
                <button
                  type="button"
                  aria-pressed={rent.mode === 'UNPAID'}
                  onClick={() => setRent({ ...rent, mode: 'UNPAID' })}
                  className={`pressable rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    rent.mode === 'UNPAID' ? 'bg-brand text-white' : 'text-ink-700 hover:text-ink-950'
                  }`}
                >
                  Rent not paid yet
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={rent.mode === 'PAID' ? 'Paid starting from month' : 'Due from month'}
                required
                hint={
                  months.length
                    ? `Creates ${months.length} monthly bill${months.length === 1 ? '' : 's'} (${shortMonth(months[0])} to ${shortMonth(months[months.length - 1])}).`
                    : undefined
                }
              >
                <Input
                  type="month"
                  max={currentMonth}
                  value={rent.fromMonth}
                  onChange={(e) => setRent({ ...rent, fromMonth: e.target.value })}
                  required
                />
              </Field>

              {rent.mode === 'PAID' ? (
                <Field
                  label="Amount received (₹)"
                  required
                  hint={maxRentPayable > 0 ? `Up to ${formatINR(maxRentPayable)} across ${months.length} month${months.length === 1 ? '' : 's'}` : undefined}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max={maxRentPayable || undefined}
                    step="1"
                    value={rent.amount}
                    onChange={(e) => {
                      setRentAmountTouched(true)
                      setRent({ ...rent, amount: e.target.value })
                    }}
                    required
                  />
                </Field>
              ) : null}
            </div>

            {rent.mode === 'PAID' ? (
              <>
                {shares.length > 1 || (shares.length === 1 && monthlyRentNum > 0 && rentAmountNum !== monthlyRentNum) ? (
                  <p className="rounded-xl border border-brand/25 bg-brand-soft/60 px-3.5 py-2 text-xs font-medium text-ink-800">
                    Shared over: {shares.map((s) => `${s.label} ${formatINR(s.amount)}`).join(', ')}
                  </p>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Payment date" required>
                    <DateInput
                      max={today}
                      value={rent.paymentDate}
                      onChange={(e) => setRent({ ...rent, paymentDate: e.target.value })}
                      required
                    />
                  </Field>
                  <Field label="Paid by" required>
                    <Select value={rent.method} onChange={(e) => setRent({ ...rent, method: e.target.value })}>
                      {Object.entries(METHODS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label={rent.method === 'CASH' ? 'Receipt / slip note' : 'Transaction ID (UTR)'}
                    required={rent.method === 'UPI'}
                  >
                    <Input
                      value={rent.reference}
                      onChange={(e) => setRent({ ...rent, reference: e.target.value })}
                      maxLength={100}
                    />
                  </Field>
                </div>
                <UpiPhoto
                  expected={rentAmountNum || monthlyRentNum}
                  onRead={(r) => {
                    if (r.amount || r.utr) {
                      if (r.amount != null) setRentAmountTouched(true)
                      setRent((prev) => ({
                        ...prev,
                        method: 'UPI',
                        amount: r.amount != null ? String(r.amount) : prev.amount,
                        reference: r.utr ?? prev.reference,
                      }))
                    }
                  }}
                />
                <ProofAttachment label="Rent payment photo" file={rentPhoto} onChange={setRentPhoto} />
              </>
            ) : (
              <p className="rounded-xl border border-warning/35 bg-warning-bg px-3.5 py-2 text-xs text-warning">
                {months.length
                  ? `${months.length} month${months.length === 1 ? '' : 's'} (${formatINR(maxRentPayable || 0)}) will be recorded as pending rent due.`
                  : 'Choose the month from which rent is due.'}
              </p>
            )}

            {rentError ? (
              <p className="text-xs font-medium text-danger" role="alert">
                {rentError}
              </p>
            ) : null}

            {/* Quick review summary */}
            <div className="rounded-2xl border border-line bg-paper/60 p-3.5 text-xs">
              <p className="mb-1.5 font-bold uppercase tracking-[0.12em] text-ink-500">Summary</p>
              <div className="grid gap-1 text-ink-700 sm:grid-cols-2">
                <span>Resident: <strong className="text-ink-950">{form.name}</strong></span>
                <span>Shifted: <strong className="text-ink-950">{formatDate(form.moveInDate)}</strong></span>
                <span>Monthly rent: <strong className="text-ink-950">{formatINR(monthlyRentNum)}</strong></span>
                <span>Security: <strong className="text-ink-950">{fullSec > 0 ? `${formatINR(secAmt)} of ${formatINR(fullSec)}` : 'None'}</strong></span>
                <span>Agreement: <strong className="text-ink-950">{form.makeAgreement ? 'Yes' : 'No'}</strong></span>
                <span>Rent: <strong className="text-ink-950">{rent.mode === 'PAID' ? `${formatINR(rentAmountNum)} paid` : `${months.length} mo unpaid`}</strong></span>
              </div>
            </div>
          </section>
        ) : null}
      </form>
    </Modal>
  )
}
