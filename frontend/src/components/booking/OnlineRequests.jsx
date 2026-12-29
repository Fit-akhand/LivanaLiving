import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle, Phone } from 'lucide-react'
import { reservationApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, Textarea } from '../ui'
import { Modal } from '../modals/Modal'
import { BedPicker } from '../money/BedPicker'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatDate, formatINR } from '../../utils/format'
import { todayIndia } from '../../utils/dates'
import { DateInput } from '../ui/DateInput'

const TYPE = { SINGLE: 'Single', DOUBLE: 'Twin', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

function Approve({ request, onClose, onDone }) {
  const today = todayIndia()
  const [form, setForm] = useState({ moveInDate: request.moveInDay < today ? today : request.moveInDay, roomId: '', bedId: '' })
  const [received, setReceived] = useState(false)
  const [listed, setListed] = useState(null)
  const approve = useMutation({
    mutationFn: () => reservationApi.approve(request._id, { received, bedId: form.bedId, moveInDate: form.moveInDate }),
    onSuccess: (data) => { toast.success('Approved. The bed is now held.'); onDone(); onClose(data) },
    onError: fail,
  })

  return (
    <Modal open wide title={`Approve ${request.name}`} onClose={() => onClose()} footer={<><Button variant="secondary" onClick={() => onClose()}>Close</Button><Button type="submit" form="approve-request" loading={approve.isPending} disabled={!received || !form.bedId}>Approve and hold the bed</Button></>}>
      <form id="approve-request" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); approve.mutate() }}>
        <div className="rounded-xl border border-line p-4 text-sm">
          <p>Look for <strong className="text-ink-950">{formatINR(request.amount)}</strong> with transaction number</p>
          <p className="tabular break-all text-lg font-bold text-ink-950">{request.utr}</p>
          <p className="mt-1 text-xs text-ink-600">Check your own bank statement or UPI app. A screenshot or this number alone does not prove the money arrived.</p>
        </div>
        {request.hasProof ? (
          <a href={reservationApi.proofUrl(request._id)} target="_blank" rel="noreferrer" className="justify-self-start">
            <img src={reservationApi.proofUrl(request._id)} alt="Payment photo sent with the request" className="max-h-56 rounded-xl border border-line" />
          </a>
        ) : <p className="text-sm text-ink-500">No payment photo was added.</p>}
        <Field label="Move-in date" required><DateInput min={today} value={form.moveInDate} onChange={(e) => setForm({ moveInDate: e.target.value, roomId: '', bedId: '' })} required /></Field>
        <p className="-mb-2 text-sm text-ink-600">They asked for a {TYPE[request.sharing]?.toLowerCase()} room.</p>
        <BedPicker propertyId={request.property?._id} moveInDate={form.moveInDate} roomId={form.roomId} bedId={form.bedId} bedRequired onChange={(v) => setForm({ ...form, ...v })} onListed={setListed} />
        {listed ? <p className="text-xs text-ink-600">The booking takes the listed rent{listed.monthlyPrice ? ` (${formatINR(listed.monthlyPrice)})` : ' (none listed: add it on the booking)'} and deposit{listed.deposit !== null ? ` (${formatINR(listed.deposit)})` : ' (none listed)'}. You can change them on the booking.</p> : null}
        <label className="flex items-start gap-2.5 text-sm font-semibold text-ink-950">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={received} onChange={(e) => setReceived(e.target.checked)} />
          <span>I have seen {formatINR(request.amount)} in our bank account</span>
        </label>
      </form>
    </Modal>
  )
}

function Reject({ request, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const reject = useMutation({
    mutationFn: () => reservationApi.reject(request._id, reason),
    onSuccess: () => { toast.success('Request rejected. Tell them on WhatsApp or by phone.'); onDone(); onClose() },
    onError: fail,
  })
  return (
    <Modal open title={`Reject ${request.name}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button variant="danger" loading={reject.isPending} disabled={reason.trim().length < 3} onClick={() => reject.mutate()}>Reject</Button></>}>
      <div className="grid gap-3">
        <p className="text-sm text-ink-700">If their money did arrive, return it from your bank. The app does not move money.</p>
        <Field label="Reason (they will see this)" required><Textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: we cannot find this payment" /></Field>
      </div>
    </Modal>
  )
}

// Reservations made on the public page, waiting for someone to check the money.
export function OnlineRequests({ propertyId }) {
  const qc = useQueryClient()
  const [status, setStatus] = useState('WAITING')
  const [action, setAction] = useState(null)
  const [approved, setApproved] = useState(null)
  const query = useQuery({ queryKey: ['reservations', propertyId, status], queryFn: () => reservationApi.list({ status, ...(propertyId ? { propertyId } : {}) }), refetchInterval: 60000, retry: false })
  const rows = asArray(query.data?.reservations)
  const refresh = () => ['reservations', 'bookings', 'bed-options'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
  if (query.isError || (status === 'WAITING' && !rows.length && !approved)) {
    return status === 'WAITING' && !query.isError && query.data
      ? <p className="mb-4 text-sm text-ink-600">No online reservation is waiting. <button type="button" className="min-h-11 font-semibold text-brand hover:underline" onClick={() => setStatus('ALL')}>See earlier ones</button></p>
      : null
  }

  return (
    <Card className="mb-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold text-ink-950">Online reservations{status === 'WAITING' ? ` to check (${rows.length})` : ''}</h2>
        <button type="button" className="min-h-11 text-sm font-semibold text-brand hover:underline" onClick={() => setStatus(status === 'WAITING' ? 'ALL' : 'WAITING')}>{status === 'WAITING' ? 'See earlier ones' : 'Show only waiting'}</button>
      </div>
      {approved ? <p className="mt-2 text-sm text-success" role="status">Bed held. <Link to={`/bookings/${approved}`} className="font-semibold underline">Open the booking</Link></p> : null}
      <ul className="mt-1 divide-y divide-line">
        {rows.map((r) => {
          const done = r.status === 'APPROVED' || r.status === 'REJECTED'
          return (
            <li key={r._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-semibold text-ink-950">{r.name} <span className="font-normal text-ink-600">· {r.phone}</span></p>
                <p className="text-sm text-ink-600">{r.property?.name} · {TYPE[r.sharing]} · move in {formatDate(r.moveInDay)}</p>
                <p className="tabular break-all text-sm text-ink-800">{formatINR(r.amount)} · UTR {r.utr}</p>
                {r.hasProof && r.canDecide ? <a href={reservationApi.proofUrl(r._id)} target="_blank" rel="noreferrer" className="inline-block py-0.5 text-sm font-semibold text-brand hover:underline">View payment photo</a> : null}
                {done ? <p className="text-xs text-ink-500">{r.status === 'APPROVED' ? 'Approved' : 'Rejected'} by {r.decidedByName} on {formatDate(r.decidedAt)}{r.rejectReason ? `: ${r.rejectReason}` : ''}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a href={`tel:${r.phone}`} aria-label={`Call ${r.name}`}><Button size="sm" variant="secondary"><Phone size={15} /></Button></a>
                <a href={`https://wa.me/91${r.phone}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${r.name}`}><Button size="sm" variant="secondary"><MessageCircle size={15} /></Button></a>
                {done ? (
                  <>
                    <Badge tone={r.status === 'APPROVED' ? 'success' : 'danger'}>{r.status === 'APPROVED' ? 'Approved' : 'Rejected'}</Badge>
                    {r.booking ? <Link to={`/bookings/${r.booking}`}><Button size="sm" variant="secondary">Booking</Button></Link> : null}
                  </>
                ) : r.canDecide ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => setAction({ kind: 'reject', request: r })}>Reject</Button>
                    <Button size="sm" onClick={() => setAction({ kind: 'approve', request: r })}>Check and approve</Button>
                  </>
                ) : <Badge tone="warning">Waiting for owner or manager</Badge>}
              </div>
            </li>
          )
        })}
      </ul>
      {!rows.length ? <p className="py-2 text-sm text-ink-600">Nothing here.</p> : null}
      {action?.kind === 'approve' ? <Approve request={action.request} onDone={refresh} onClose={(data) => { if (data?.bookingId) setApproved(data.bookingId); setAction(null) }} /> : null}
      {action?.kind === 'reject' ? <Reject request={action.request} onDone={refresh} onClose={() => setAction(null)} /> : null}
    </Card>
  )
}
