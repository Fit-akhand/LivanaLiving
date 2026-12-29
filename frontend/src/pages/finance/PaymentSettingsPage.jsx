import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { paymentSettingsApi, propertyApi } from '../../services/apis'
import { fieldErrors } from '../../services/apiClient'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, TableSkeleton, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { BankDetails, CopyRow } from '../../components/money/CopyRow'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatDate } from '../../utils/format'
import { ROLES } from '../../config/permissions'
import { compressImage } from '../../utils/imageCompress'

const QR_MAX = 400 * 1024
const toDataUrl = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('The picture could not be read.')); r.readAsDataURL(file) })

const EMPTY = { upiId: '', accountName: '', accountHolderName: '', accountNumber: '', accountNumberAgain: '', ifsc: '', bankName: '', qrImageUrl: '', qrImageData: '', paymentInstructions: '', isEnabled: true }
const toForm = (s) =>
  s
    ? { ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, s[k] ?? ''])), accountNumberAgain: s.accountNumber || '', isEnabled: s.isEnabled !== false }
    : EMPTY
const digits = (v) => String(v || '').replace(/[\s-]/g, '')

// For managers: the details as residents see them.
function ReadOnly({ settings }) {
  if (!settings) return <Card className="p-6 text-sm text-ink-600">The owner has not added payment details for this property yet.</Card>
  const bank = settings.accountNumber ? settings : null
  return (
    <Card className="grid gap-3 p-6">
      <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold text-ink-950">Payment details</h2><Badge tone={settings.isEnabled ? 'success' : 'neutral'}>{settings.isEnabled ? 'Shown to residents' : 'Hidden'}</Badge></div>
      <div className="divide-y divide-line"><CopyRow label="UPI ID" value={settings.upiId} /></div>
      {settings.qrImageData ? <img src={settings.qrImageData} alt="Payment QR code" className="mx-auto w-44 rounded-lg bg-white p-2" /> : null}
      <BankDetails bank={bank} />
      <p className="text-xs text-ink-600">Only the owner can change these.</p>
    </Card>
  )
}

function History({ propertyId }) {
  const query = useQuery({ queryKey: ['payment-settings-history', propertyId], queryFn: () => paymentSettingsApi.history(propertyId), retry: false })
  const rows = asArray(query.data)
  if (!rows.length) return null
  const show = (v) => (v === true ? 'Yes' : v === false ? 'No' : v || 'empty')
  return (
    <Card className="p-5">
      <h2 className="text-xl font-semibold text-ink-950">Change record</h2>
      <p className="text-xs text-ink-600">Account numbers are recorded by their last four digits.</p>
      <ul className="mt-2 max-h-80 divide-y divide-line overflow-y-auto text-sm">
        {rows.map((row) => (
          <li key={row._id} className="py-2.5">
            <p className="text-xs text-ink-500">{formatDate(row.createdAt)} {new Date(row.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · {row.changedByName}</p>
            {row.changes.map((c) => <p key={c.field} className="break-all text-ink-800"><span className="font-semibold">{c.label}:</span> {show(c.from)} → {show(c.to)}</p>)}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Editor({ propertyId, settings, manyProperties }) {
  const qc = useQueryClient()
  const [form, setForm] = useState(() => toForm(settings))
  const [errors, setErrors] = useState({})
  const [applyToAll, setApplyToAll] = useState(false)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => { setForm(toForm(settings)) }, [settings?.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const pickQr = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG or WEBP picture.')
      // A QR needs its sharp edges, so it is made smaller only when it is too big.
      const ready = file.size > QR_MAX ? await compressImage(file, { maxSide: 800, quality: 0.9 }) : file
      if (ready.size > QR_MAX) throw new Error('The picture is larger than 400 KB. Choose a smaller one.')
      setForm((f) => ({ ...f, qrImageData: '' }))
      const url = await toDataUrl(ready)
      setForm((f) => ({ ...f, qrImageData: url }))
    } catch (error) {
      toast.error(error.message)
    }
  }
  const retype = digits(form.accountNumber) !== digits(settings?.accountNumber)
  const mismatch = retype && digits(form.accountNumber) !== digits(form.accountNumberAgain)

  const save = useMutation({
    mutationFn: () => {
      const { accountNumberAgain, ...body } = form
      const clean = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === '' ? null : v]))
      const send = { ...clean, ...(applyToAll ? { applyToAll: true } : {}) }
      // The picture is sent only when it was added, changed or removed.
      if (form.qrImageData === (settings?.qrImageData || '')) delete send.qrImageData
      return settings ? paymentSettingsApi.update(propertyId, send) : paymentSettingsApi.create(propertyId, send)
    },
    onSuccess: () => {
      toast.success(applyToAll ? 'Saved for all properties.' : 'Payment settings saved.')
      setErrors({}); setConfirming(false); setApplyToAll(false)
      qc.invalidateQueries({ queryKey: ['payment-settings'] })
      qc.invalidateQueries({ queryKey: ['payment-settings-history'] })
    },
    onError: (e) => { setConfirming(false); setErrors(fieldErrors(e)); toast.error(e.errors?.[0]?.message || e.message) },
  })

  return (
    <>
      <Card className="p-5 sm:p-6">
        <form className="grid gap-5" autoComplete="off" onSubmit={(e) => { e.preventDefault(); if (mismatch) { toast.error('The two account numbers are different.'); return } setConfirming(true) }}>
          <fieldset className="grid gap-3">
            <legend className="mb-2 font-display text-xl font-semibold text-ink-950">UPI</legend>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <Field label="UPI ID" error={errors.upiId} hint="The QR code is made from this."><Input value={form.upiId} onChange={set('upiId')} placeholder="name@bank" autoCapitalize="none" spellCheck={false} /></Field>
              <Field label="UPI account name" error={errors.accountName}><Input value={form.accountName} onChange={set('accountName')} maxLength={150} /></Field>
            </div>
            <Field label="Your UPI QR picture (optional)" error={errors.qrImageData} hint="Upload the QR from your UPI app. A PNG, JPG or WEBP up to 400 KB. Residents and staff see it when paying.">
              <div className="flex flex-wrap items-center gap-3">
                {form.qrImageData ? <img src={form.qrImageData} alt="Your QR code" className="h-28 w-28 rounded-lg border border-line bg-white object-contain p-1" /> : null}
                <label className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-ink-200 px-3 py-2.5 text-sm font-medium text-ink-700 hover:border-brand hover:text-ink-950 focus-within:ring-4 focus-within:ring-brand/20">
                  {form.qrImageData ? 'Change picture' : 'Upload QR picture'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pickQr} />
                </label>
                {form.qrImageData ? <button type="button" className="min-h-11 px-2 text-sm text-ink-600 hover:text-danger" onClick={() => setForm({ ...form, qrImageData: '' })}>Remove</button> : null}
              </div>
            </Field>
            <Field label="QR picture link (optional)" error={errors.qrImageUrl} hint="Used only when there is no UPI ID and no uploaded picture."><Input type="url" value={form.qrImageUrl} onChange={set('qrImageUrl')} placeholder="https://…" /></Field>
          </fieldset>

          <fieldset className="grid gap-3 border-t border-line pt-4">
            <legend className="mb-2 font-display text-xl font-semibold text-ink-950">Bank account</legend>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <Field label="Account holder name" error={errors.accountHolderName}><Input value={form.accountHolderName} onChange={set('accountHolderName')} maxLength={100} /></Field>
              <Field label="Bank name" error={errors.bankName}><Input value={form.bankName} onChange={set('bankName')} maxLength={100} /></Field>
              <Field label="Account number" error={errors.accountNumber} hint="9 to 18 digits"><Input value={form.accountNumber} onChange={set('accountNumber')} inputMode="numeric" maxLength={22} autoComplete="off" /></Field>
              {retype && form.accountNumber ? <Field label="Type the account number again" error={mismatch && form.accountNumberAgain ? 'The two numbers are different.' : ''}><Input value={form.accountNumberAgain} onChange={set('accountNumberAgain')} inputMode="numeric" maxLength={22} autoComplete="off" onPaste={(e) => e.preventDefault()} /></Field> : null}
              <Field label="IFSC" error={errors.ifsc} hint="11 characters, the fifth is a zero"><Input value={form.ifsc} onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })} maxLength={11} autoCapitalize="characters" spellCheck={false} /></Field>
            </div>
          </fieldset>

          <div className="grid gap-3 border-t border-line pt-4">
            <Field label="Instructions for residents" error={errors.paymentInstructions}><Textarea rows={3} value={form.paymentInstructions} onChange={set('paymentInstructions')} maxLength={500} /></Field>
            <label className="flex items-center gap-2.5 text-sm text-ink-800"><input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} /> Show these details to residents</label>
            {manyProperties ? <label className="flex items-center gap-2.5 text-sm text-ink-800"><input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={applyToAll} onChange={(e) => setApplyToAll(e.target.checked)} /> Use the same details for all properties</label> : null}
          </div>
          <div><Button type="submit" loading={save.isPending} disabled={mismatch}>Review and save</Button></div>
        </form>
      </Card>
      <Modal open={confirming} title="Check before saving" onClose={() => setConfirming(false)} footer={<><Button variant="secondary" onClick={() => setConfirming(false)}>Go back</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
        <p className="text-sm text-ink-700">Residents will send money to these details. Compare them with your bank passbook or cheque book.</p>
        <dl className="mt-3 divide-y divide-line text-sm">
          {[['UPI ID', form.upiId], ['Account holder name', form.accountHolderName], ['Account number', digits(form.accountNumber)], ['IFSC', form.ifsc], ['Bank name', form.bankName]].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 py-2"><dt className="text-ink-600">{label}</dt><dd className="tabular break-all text-right font-semibold text-ink-950">{value || 'empty'}</dd></div>
          ))}
        </dl>
        {applyToAll ? <p className="mt-3 text-sm text-warning">This replaces the payment details of every property.</p> : null}
      </Modal>
      <History propertyId={propertyId} />
    </>
  )
}

export function PaymentSettingsPage() {
  const isOwner = useAuthStore((s) => [ROLES.BUSINESS_OWNER, ROLES.LANDLORD].includes(s.user?.role))
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const list = asArray(properties.data).filter((p) => p.status !== 'INACTIVE')
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [chosen, setChosen] = useState('')
  const propertyId = [chosen, current].find((id) => list.some((p) => p._id === id)) || list[0]?._id || ''
  const settings = useQuery({
    queryKey: ['payment-settings', propertyId],
    // "Not configured yet" is a normal answer, not an error.
    queryFn: () => paymentSettingsApi.get(propertyId).catch((e) => { if (e.status === 404) return null; throw e }),
    enabled: Boolean(propertyId),
    retry: false,
    refetchOnWindowFocus: false,
  })

  return (
    <div className="max-w-2xl">
      <PageHeader title="Payment settings" description="Money goes straight to your own account. There is no payment gateway and no commission." />
      {properties.data && !list.length ? <EmptyState title="Add a property first" description="Go to Properties and add one, then add where money is paid." /> : null}
      {list.length ? (
        <div className="grid gap-4">
          <Field label="Property" htmlFor="pay-property">
            <Select id="pay-property" value={propertyId} onChange={(e) => setChosen(e.target.value)}>
              {list.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          {settings.isLoading ? <TableSkeleton rows={5} /> : null}
          {settings.isError ? <ErrorState message={settings.error.message} onRetry={settings.refetch} /> : null}
          {settings.isSuccess ? (isOwner ? <Editor key={propertyId} propertyId={propertyId} settings={settings.data} manyProperties={list.length > 1} /> : <ReadOnly settings={settings.data} />) : null}
        </div>
      ) : null}
    </div>
  )
}
