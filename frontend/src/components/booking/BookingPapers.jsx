import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Upload, X } from 'lucide-react'
import { bookingApi } from '../../services/apis'
import { Button, Card, Field, Input, Select, Textarea } from '../ui'
import { ID_TYPES } from '../docs/KycFields'
import { KycUploads } from '../docs/KycUploads'
import { PhotoButton } from '../camera/PhotoButton'
import { IdCheck } from './IdCheck'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'
import { isFullName, missingPersonDetails } from '../../utils/licence'

export const PAPER_PHOTOS = { PHOTO: 'Their photo', ID_FRONT: 'ID card (front)', ID_BACK: 'ID card (back)' }

export const papersForm = (details = {}) => ({
  fatherName: details.fatherName || '',
  motherName: details.motherName || '',
  singleNameOk: Boolean(details.singleNameOk),
  permanentAddress: details.permanentAddress || '',
  idType: details.idType || '',
  idNumber: '',
})

// Only what was typed is sent, so saving again does not wipe the stored last 4 digits. Date of birth is not
// asked here, even if an ID check returns one.
export const papersBody = (form) => Object.fromEntries(Object.entries(form).filter(([key, value]) => key !== 'dateOfBirth' && (value !== '' || !['idNumber', 'idType'].includes(key))))
export const hasPapers = (form) => Object.values(form).some((v) => v !== false && String(v).trim() !== '')

// With `required`, every detail the licence agreement needs must be filled in.
export function PapersFields({ value, onChange, idLast4, required }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  const half = (name) => (name.trim() && !value.singleNameOk && !isFullName(name) ? 'Write the first and last name, as on the ID.' : undefined)
  return (
    <div className="grid items-start gap-3 sm:grid-cols-2">
      <Field label="Father’s full name" required={required} error={half(value.fatherName)}><Input value={value.fatherName} onChange={set('fatherName')} required={required} maxLength={100} autoComplete="off" /></Field>
      <Field label="Mother’s full name" required={required} error={half(value.motherName)}><Input value={value.motherName} onChange={set('motherName')} required={required} maxLength={100} autoComplete="off" /></Field>
      <label className="flex items-start gap-2 text-sm text-ink-700 sm:col-span-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={value.singleNameOk} onChange={(e) => onChange({ ...value, singleNameOk: e.target.checked })} />
        A person here has only one name on their ID
      </label>
      <Field label="ID type" required={required}><Select value={value.idType} onChange={set('idType')} required={required}><option value="">Choose…</option>{Object.entries(ID_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <Field label="ID number" required={required && !idLast4} hint={idLast4 ? `Saved: ending ${idLast4}. Type again only to change it.` : 'Only the last 4 characters are stored.'}><Input value={value.idNumber} onChange={set('idNumber')} required={required && !idLast4} minLength={4} maxLength={30} autoComplete="off" /></Field>
      <div className="sm:col-span-2"><Field label="Permanent address" required={required}><Textarea rows={2} value={value.permanentAddress} onChange={set('permanentAddress')} required={required} maxLength={400} /></Field></div>
    </div>
  )
}

function Picked({ file, label, onRemove }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return (
    <div className="flex items-center gap-3">
      {file.type.startsWith('image/') ? <img src={url} alt={label} className="h-16 w-16 rounded-lg border border-line object-cover" /> : <span className="flex h-16 w-16 items-center justify-center rounded-lg border border-line text-xs font-bold text-ink-500">PDF</span>}
      <span className="flex-1 text-xs text-ink-600">Ready to save</span>
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="rounded-lg p-2 text-ink-500 hover:text-danger"><X size={16} /></button>
    </div>
  )
}

// Photos taken before the booking exists. They are uploaded when the booking is saved.
export function PhotoPicker({ files, onChange }) {
  const add = async (kind, file) => {
    const ready = await compressImage(file)
    if (ready.size > 4 * 1024 * 1024) { toast.error('The file is larger than 4 MB.'); return }
    onChange((current) => ({ ...current, [kind]: ready }))
  }
  const remove = (kind) => onChange((current) => { const next = { ...current }; delete next[kind]; return next })

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {Object.entries(PAPER_PHOTOS).map(([kind, label]) => (
        <div key={kind} className="grid content-start gap-3 rounded-xl border border-line p-4">
          <p className="text-sm font-semibold text-ink-950">{label}</p>
          {files[kind] ? <Picked file={files[kind]} label={label} onRemove={() => remove(kind)} /> : null}
          <div className="flex flex-wrap gap-2">
            <PhotoButton title={label} label={files[kind] ? 'Retake' : 'Take photo'} onPhoto={(file) => add(kind, file)} />
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 text-sm text-ink-700 hover:border-brand focus-within:ring-4 focus-within:ring-brand/20">
              <Upload size={14} /> File
              <input type="file" accept={kind === 'PHOTO' ? 'image/*' : 'image/*,application/pdf'} className="sr-only" aria-label={`Choose a file for ${label}`} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) add(kind, file) }} />
            </label>
          </div>
        </div>
      ))}
    </div>
  )
}

// ID details and photos of an existing booking.
export function BookingPapers({ booking, editable, onDone }) {
  const [form, setForm] = useState(() => papersForm(booking.kyc?.details))
  const missing = missingPersonDetails({ name: booking.person?.name, gender: booking.guest?.gender || booking.tenant?.gender, details: booking.kyc?.details || {} })
  const save = useMutation({
    mutationFn: () => bookingApi.saveDetails(booking._id, papersBody(form)),
    onSuccess: () => { toast.success('Details saved.'); setForm((f) => ({ ...f, idNumber: '' })); onDone() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  return (
    <Card className="grid gap-4 p-5">
      <div>
        <h2 className="font-display text-xl text-ink-950">ID, photos and agreement details</h2>
        <p className="text-sm text-ink-600">These move to their tenant profile at move-in and fill the agreement.</p>
      </div>
      {missing.length ? <p className="rounded-xl border border-warning/40 p-3 text-sm text-warning" role="status">Needed before move-in: {missing.join(', ')}.</p> : null}
      <KycUploads
        kinds={Object.keys(PAPER_PHOTOS)}
        documents={booking.kyc?.documents || []}
        fileUrl={(docId) => bookingApi.fileUrl(booking._id, docId)}
        editable={editable}
        staff
        onUpload={async (kind, file) => { await bookingApi.upload(booking._id, kind, file); onDone() }}
        onRemove={async (docId) => { await bookingApi.removeDocument(booking._id, docId); onDone() }}
      />
      {editable ? (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <IdCheck propertyId={booking.property?._id} bookedName={booking.person?.name} onFill={({ papers }) => setForm((f) => ({ ...f, ...papers }))} />
          <PapersFields value={form} onChange={setForm} idLast4={booking.kyc?.details?.idLast4} />
          <div><Button type="submit" variant="secondary" loading={save.isPending}>Save details</Button></div>
        </form>
      ) : null}
    </Card>
  )
}
