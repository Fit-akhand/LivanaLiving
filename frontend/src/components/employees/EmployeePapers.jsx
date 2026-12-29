// An employee's photo and documents. The files are private: they open only for those who keep them.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileText, Trash2, Upload } from 'lucide-react'
import { employeeApi } from '../../services/apis'
import { Button, Field, Select } from '../ui'
import { Avatar } from '../profile/Avatar'
import { PhotoButton } from '../camera/PhotoButton'
import { toast } from '../../store/toastStore'
import { formatDate } from '../../utils/format'
import { DOCUMENT_KINDS } from '../../utils/employees'

export const photoOf = (e) => (e?.photoAt ? employeeApi.photoUrl(e._id, e.photoAt) : null)

function usePapers(id, run, done) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: (employee) => { qc.setQueryData(['employee', id], employee); qc.invalidateQueries({ queryKey: ['employees'] }); toast.success(done) },
    onError: (e) => toast.error(e.message),
  })
}

function FileButton({ accept, label, disabled, onPick }) {
  return (
    <label className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-ink-200 px-3 text-sm font-medium text-ink-700 focus-within:ring-4 focus-within:ring-brand/20 hover:border-brand ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
      <Upload size={16} aria-hidden="true" /> {disabled ? 'Saving…' : label}
      <input type="file" accept={accept} className="sr-only" disabled={disabled} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPick(file) }} />
    </label>
  )
}

export function EmployeePhoto({ employee }) {
  const save = usePapers(employee._id, (file) => employeeApi.savePhoto(employee._id, file), 'Photo saved.')
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={employee.name} src={photoOf(employee)} size={72} />
      <div className="flex min-w-0 flex-1 flex-wrap gap-2">
        <PhotoButton title="Employee photo" label="Take photo" disabled={save.isPending} onPhoto={(file) => save.mutate(file)} />
        <FileButton accept="image/jpeg,image/png,image/webp" label={employee.photoAt ? 'Change photo' : 'Choose photo'} disabled={save.isPending} onPick={(file) => save.mutate(file)} />
      </div>
    </div>
  )
}

export function EmployeeDocuments({ employee }) {
  const id = employee._id
  const [kind, setKind] = useState('AADHAAR_FRONT')
  const add = usePapers(id, (file) => employeeApi.addDocument(id, kind, file), 'Document saved.')
  const remove = usePapers(id, (docId) => employeeApi.removeDocument(id, docId), 'Document removed.')
  const documents = employee.documents || []
  const replaces = kind !== 'OTHER' && documents.some((d) => d.kind === kind)
  return (
    <div className="grid gap-3">
      {documents.map((d) => (
        <div key={d._id} className="flex items-center gap-3 rounded-xl border border-line p-2">
          <a href={employeeApi.documentUrl(id, d._id)} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-3 text-sm font-semibold text-brand">
            {d.mimeType === 'application/pdf'
              ? <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-brand-soft"><FileText size={22} aria-hidden="true" /></span>
              : <img src={employeeApi.documentUrl(id, d._id)} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover" />}
            <span className="min-w-0 break-words">{DOCUMENT_KINDS[d.kind]}<span className="block text-xs font-normal text-ink-500">Added by {d.uploadedByName || '—'} · {formatDate(d.uploadedAt)}</span></span>
          </a>
          <Button variant="ghost" size="sm" className="h-11 w-11 shrink-0 px-0" aria-label={`Remove ${DOCUMENT_KINDS[d.kind]}`} disabled={remove.isPending} onClick={() => { if (window.confirm(`Remove this document (${DOCUMENT_KINDS[d.kind]})?`)) remove.mutate(d._id) }}><Trash2 size={16} /></Button>
        </div>
      ))}
      {!documents.length ? <p className="text-sm text-ink-600">No documents yet.</p> : null}
      <Field label="Add a document" hint={replaces ? 'The new one replaces the one above.' : `${documents.length} of 15 documents.`}>
        <Select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(DOCUMENT_KINDS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</Select>
      </Field>
      <div className="flex flex-wrap gap-2">
        <PhotoButton title={DOCUMENT_KINDS[kind]} label="Take photo" disabled={add.isPending} onPhoto={(file) => add.mutate(file)} />
        <FileButton accept="image/jpeg,image/png,image/webp,application/pdf" label="Choose photo or PDF" disabled={add.isPending} onPick={(file) => add.mutate(file)} />
      </div>
    </div>
  )
}
