import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { publicApi } from '../../services/apis'
import { Badge, Card, Skeleton } from '../../components/ui'
import { formatDate, formatINR } from '../../utils/format'
import { UpiPhoto } from '../../components/money/UpiPhoto'
import { toast } from '../../store/toastStore'
import { PublicMessage, PublicShell } from './PublicShell'

const STATE = {
  PENDING: ['Checking your payment', 'warning', 'Your bed is not held yet. We are checking that the money has reached our bank.'],
  APPROVED: ['Confirmed', 'success', 'We received your payment.'],
  REJECTED: ['Not accepted', 'danger', 'We could not accept this request. If you paid, please call us.'],
}

const Row = ({ label, children }) => <div className="flex justify-between gap-3 py-2"><dt className="text-ink-600">{label}</dt><dd className="text-right font-semibold text-ink-950">{children}</dd></div>

// The optional photo can still be added while the payment is being checked.
function AddPhoto({ token }) {
  const qc = useQueryClient()
  const upload = useMutation({
    mutationFn: (file) => publicApi.addReservationProof(token, file),
    onSuccess: () => { toast.success('Photo sent.'); qc.invalidateQueries({ queryKey: ['reservation', token] }) },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  return (
    <div className="grid gap-1.5 border-t border-line pt-3">
      <p className="text-sm font-semibold text-ink-950">Payment photo <span className="font-normal text-ink-600">(optional)</span></p>
      <UpiPhoto label="Add payment photo" read={false} onFile={(file) => { if (file) upload.mutate(file) }} />
      <p className="text-xs text-ink-600">{upload.isPending ? 'Uploading…' : 'A screenshot helps us check faster.'}</p>
    </div>
  )
}

export function ReservationStatusPage() {
  const { token } = useParams()
  const query = useQuery({ queryKey: ['reservation', token], queryFn: () => publicApi.reservation(token), retry: false, refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 30000 : false) })
  if (query.isLoading) return <PublicShell><Skeleton className="h-64 w-full" /></PublicShell>
  if (query.isError) return <PublicShell><PublicMessage title="Page not found">{query.error.message}</PublicMessage></PublicShell>
  const r = query.data
  const [label, tone, text] = STATE[r.status]

  return (
    <PublicShell subtitle="Your reservation">
      <Card className="grid gap-3 p-5">
        <div><Badge tone={tone}>{label}</Badge></div>
        <h1 className="font-display text-2xl text-ink-950">Hello {r.firstName}</h1>
        <p className="text-sm text-ink-700">{r.status === 'APPROVED' && !r.bed ? 'This booking is no longer open. Please call us.' : text}</p>
        {r.reason ? <p className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger">Reason: {r.reason}</p> : null}
        <dl className="divide-y divide-line text-sm">
          <Row label="Property">{r.property}</Row>
          {r.bed ? <Row label="Your bed">Room {r.bed.roomNumber} · Bed {r.bed.bedNumber}</Row> : null}
          <Row label="Move-in">{formatDate(r.bed?.moveInDate || r.moveInDay)}</Row>
          <Row label="Token">{formatINR(r.amount)}</Row>
          <Row label="Transaction number">ends {r.utrEnding}</Row>
          <Row label="Sent on">{formatDate(r.sentOn)}</Row>
          {r.hasProof ? <Row label="Payment photo">Received</Row> : null}
        </dl>
        {r.status === 'PENDING' && !r.hasProof ? <AddPhoto token={token} /> : null}
      </Card>
    </PublicShell>
  )
}
