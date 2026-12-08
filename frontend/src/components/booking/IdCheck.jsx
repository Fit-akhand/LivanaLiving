import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { idCheckApi } from '../../services/apis'
import { Button, Field, Input } from '../ui'

const message = (e) => e?.errors?.[0]?.message || e?.message

// The person signs in to DigiLocker (on their own phone, or here) and the form fills when they finish.
function Aadhaar({ propertyId, onDone }) {
  const [request, setRequest] = useState(null)
  const start = useMutation({ mutationFn: () => idCheckApi.startAadhaar({ propertyId }), onSuccess: setRequest })
  const result = useQuery({
    queryKey: ['id-check', request?.id],
    queryFn: () => idCheckApi.aadhaarResult(request.id),
    enabled: Boolean(request),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => (query.state.error || query.state.data?.state === 'DONE' ? false : 4000),
  })
  const person = result.data?.state === 'DONE' ? result.data.person : null

  useEffect(() => {
    if (!person) return
    onDone(person)
    setRequest(null)
  }, [person]) // eslint-disable-line react-hooks/exhaustive-deps

  const failed = message(start.error) || (request ? message(result.error) : null)

  return (
    <div className="grid gap-3">
      {!request || failed ? (
        <div><Button type="button" size="sm" loading={start.isPending} onClick={() => { setRequest(null); start.mutate() }}>{failed ? 'Start again' : 'Start Aadhaar check'}</Button></div>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <div className="rounded-xl bg-white p-3"><QRCodeSVG value={request.url} size={148} aria-label="DigiLocker sign-in code" /></div>
          <div className="grid max-w-sm gap-2 text-sm text-ink-700">
            <p>They scan this with their phone, enter their Aadhaar number and OTP in DigiLocker, and allow sharing.</p>
            <p className="font-semibold text-ink-950" role="status">Waiting for them to finish…</p>
            <div className="flex flex-wrap gap-2">
              <a href={request.url} target="_blank" rel="noreferrer"><Button type="button" size="sm" variant="secondary"><ExternalLink size={14} /> Open on this device</Button></a>
              <Button type="button" size="sm" variant="ghost" onClick={() => setRequest(null)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
      {failed ? <p className="text-sm text-danger" role="alert">{failed}</p> : null}
    </div>
  )
}

function Pan({ propertyId, onDone }) {
  const [pan, setPan] = useState('')
  const [consent, setConsent] = useState(false)
  const check = useMutation({ mutationFn: () => idCheckApi.pan({ propertyId, pan, consent }), onSuccess: onDone })
  const ready = /^[A-Z]{5}\d{4}[A-Z]$/.test(pan) && consent
  const run = () => { if (ready && !check.isPending) check.mutate() }

  return (
    <div className="grid gap-3">
      <div className="max-w-xs">
        <Field label="PAN number">
          <Input value={pan} maxLength={10} autoComplete="off" spellCheck={false} placeholder="ABCDE1234F" onChange={(e) => { setPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); check.reset() }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run() } }} />
        </Field>
      </div>
      <label className="flex items-start gap-2 text-sm text-ink-700">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        They agree to their PAN being checked
      </label>
      <div><Button type="button" size="sm" disabled={!ready} loading={check.isPending} onClick={run}>Check PAN</Button></div>
      {check.isError ? <p className="text-sm text-danger" role="alert">{message(check.error)}</p> : null}
    </div>
  )
}

const sameName = (a, b) => String(a).trim().replace(/\s+/g, ' ').toLowerCase() === String(b).trim().replace(/\s+/g, ' ').toLowerCase()

// Fills the ID form from Aadhaar or PAN. `onFill` receives { name, gender, papers }.
// `bookedName` is given where the name cannot be changed here, to point out a difference.
export function IdCheck({ propertyId, onFill, bookedName }) {
  const status = useQuery({ queryKey: ['id-check-status'], queryFn: idCheckApi.status, staleTime: 5 * 60 * 1000, retry: false })
  const [method, setMethod] = useState(null)
  const [found, setFound] = useState(null)
  if (!status.data) return null
  const { aadhaar, pan } = status.data

  const done = (person, from) => {
    onFill(person)
    setFound({ ...person, from })
    setMethod(null)
  }

  return (
    <div className="grid gap-3 rounded-xl border border-line p-4">
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold text-ink-950"><ShieldCheck size={17} /> Fill from Aadhaar or PAN</p>
        <p className="text-xs text-ink-600">
          {aadhaar || pan ? 'The details below fill in from official records, with their permission.' : 'Not switched on yet. It starts working when the Setu keys are added on the server. Type the details below meanwhile.'}
        </p>
      </div>
      {aadhaar || pan ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose an ID check">
          {aadhaar ? <Button type="button" size="sm" variant={method === 'AADHAAR' ? 'primary' : 'secondary'} aria-pressed={method === 'AADHAAR'} onClick={() => setMethod('AADHAAR')}>Aadhaar (DigiLocker)</Button> : null}
          {pan ? <Button type="button" size="sm" variant={method === 'PAN' ? 'primary' : 'secondary'} aria-pressed={method === 'PAN'} onClick={() => setMethod('PAN')}>PAN</Button> : null}
        </div>
      ) : null}
      {!propertyId && method ? <p className="text-sm text-warning">Choose the property first.</p> : null}
      {propertyId && method === 'AADHAAR' ? <Aadhaar propertyId={propertyId} onDone={(person) => done(person, 'Aadhaar')} /> : null}
      {propertyId && method === 'PAN' ? <Pan propertyId={propertyId} onDone={(person) => done(person, 'PAN')} /> : null}
      {found ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-success/40 p-3" role="status">
          {found.photo ? <img src={found.photo} alt="Photo on the Aadhaar record" className="h-16 w-14 rounded-md object-cover" /> : null}
          <div className="min-w-0 flex-1 text-sm text-ink-700">
            <p className="font-semibold text-ink-950">{found.from} checked: {found.name}</p>
            <p>{found.from === 'PAN' ? 'PAN gives the name only. Fill in the other details below.' : `Filled below. Add the mother’s name and check the rest before saving.${found.photo ? ' Compare this photo with the person.' : ''}`}</p>
            {bookedName && !sameName(bookedName, found.name) ? <p className="text-warning">The booking name is “{bookedName}”. Check which one is right.</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
