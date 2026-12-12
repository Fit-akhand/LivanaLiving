import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { residentApi } from '../../services/apis'
import { Badge, Button, Card, Field, Textarea } from '../../components/ui'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { addMonthsToDay } from '../../utils/agreement'
import { todayIndia } from '../../utils/dates'
import { DateInput } from '../../components/ui/DateInput'

const gmailComposeUrl = ({ to, subject, body }) =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`

// Resident self-service card to apply for security deposit adjustment while in the notice period.
export function SecurityAdjustCard() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-security-adjust'], queryFn: residentApi.securityAdjust })
  const [note, setNote] = useState('')
  const refresh = () => ['my-security-adjust', 'my-tenancy'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
  const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

  const apply = useMutation({
    mutationFn: () => residentApi.applySecurityAdjust(note.trim() ? { note: note.trim() } : {}),
    onSuccess: () => { toast.success('Security adjustment request sent.'); setNote(''); refresh() },
    onError: fail,
  })
  const withdraw = useMutation({
    mutationFn: (id) => residentApi.withdrawSecurityAdjust(id),
    onSuccess: () => { toast.success('Request withdrawn.'); refresh() },
    onError: fail,
  })

  const data = query.data
  if (!data || !data.deposit) return null
  if (data.tenantStatus !== 'NOTICE_PERIOD' && !data.request && data.deposit.status !== 'SETTLED') return null

  const { deposit, preview, request, canApply } = data
  const settled = deposit.status === 'SETTLED' && deposit.settlement

  return (
    <Card className="mt-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl text-ink-950">Adjust security deposit</h2>
        {request ? (
          <Badge tone={request.status === 'APPROVED' ? 'success' : request.status === 'DECLINED' ? 'danger' : request.status === 'WAITING' ? 'warning' : 'neutral'}>
            {request.status === 'WAITING' ? 'Waiting for approval' : request.status}
          </Badge>
        ) : null}
      </div>

      {settled ? (
        <div className="mt-3 grid gap-1.5 text-sm text-ink-700">
          <p>Your security deposit was settled on <strong>{formatDate(settled.settledOn)}</strong>.</p>
          {settled.rentAdjusted > 0 ? <p>Adjusted towards unpaid rent: <strong>{formatINR(settled.rentAdjusted)}</strong></p> : null}
          {settled.forfeited > 0 ? <p className="text-danger">Forfeited (short notice): <strong>{formatINR(settled.forfeited)}</strong></p> : null}
          <p className="text-success">Refundable amount: <strong>{formatINR(settled.refundAmount || 0)}</strong></p>
          {settled.stillOwed > 0 ? <p className="text-danger">Balance still owed: <strong>{formatINR(settled.stillOwed)}</strong></p> : null}
        </div>
      ) : preview ? (
        <div className="mt-3 divide-y divide-line rounded-xl border border-line px-4 text-sm">
          <div className="flex justify-between py-2.5"><span className="text-ink-600">Held security remaining</span><span className="font-semibold">{formatINR(preview.depositAmount)}</span></div>
          <div className="flex justify-between py-2.5"><span className="text-ink-600">Unpaid rent</span><span>{preview.unpaidRent ? `− ${formatINR(preview.unpaidRent)}` : 'None'}</span></div>
          {preview.forfeited > 0 ? (
            <div className="flex justify-between py-2.5 text-danger">
              <span>Forfeited (notice short by {preview.shortNoticeDays} days)</span>
              <span>− {formatINR(preview.forfeited)}</span>
            </div>
          ) : null}
          <div className="flex justify-between py-2.5 font-bold">
            <span>Estimated amount back</span>
            <span className="text-success">{formatINR(preview.refundAmount)}</span>
          </div>
          {preview.stillOwed > 0 ? (
            <div className="flex justify-between py-2.5 text-danger">
              <span>Still owed</span>
              <span className="font-semibold">{formatINR(preview.stillOwed)}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {request?.status === 'WAITING' && request.open ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-600">Requested on {formatDate(request.askedAt)}. The management will review and adjust it.</p>
          <Button size="sm" variant="secondary" loading={withdraw.isPending} onClick={() => withdraw.mutate(request._id)}>Withdraw request</Button>
        </div>
      ) : null}

      {request?.status === 'DECLINED' && request.reason ? (
        <p className="mt-3 rounded-xl border border-danger/25 bg-danger-bg px-3.5 py-2.5 text-sm text-danger">
          Declined by management: {request.reason}
        </p>
      ) : null}

      {canApply ? (
        <div className="mt-4 grid gap-3">
          <Field label="Optional note for management">
            <Textarea rows={2} maxLength={300} placeholder="Any details about handover or refund…" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div>
            <Button loading={apply.isPending} onClick={() => apply.mutate()}>Apply to adjust security</Button>
          </div>
        </div>
      ) : null}
    </Card>
  )
}

// Lets a resident give (or withdraw) their move-out notice, and apply to adjust their security.
export function MoveOutCard() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-tenancy'], queryFn: residentApi.tenancy })
  const [open, setOpen] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const refresh = () => ['my-tenancy', 'my-extension', 'my-security-adjust'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
  const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

  const give = useMutation({
    mutationFn: () => residentApi.giveNotice({ expectedMoveOutDate: date, reason: reason.trim() }),
    onSuccess: () => { toast.success('Your notice has been sent.'); setOpen(false); refresh() },
    onError: fail,
  })
  const withdraw = useMutation({
    mutationFn: residentApi.withdrawNotice,
    onSuccess: () => { toast.success('Notice withdrawn.'); setWithdrawOpen(false); refresh() },
    onError: fail,
  })

  if (!query.data) return null
  const { tenant, allocation, noticePeriodDays, earliestMoveOut, contactEmail, agreementEndDate } = query.data
  if (tenant.status === 'LEFT') return null

  const today = todayIndia()
  const earliest = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(earliestMoveOut))
  const short = Boolean(date && date < earliest)
  const endDay = agreementEndDate ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(agreementEndDate)) : ''
  const endingWithinMonth = Boolean(endDay && endDay >= today && endDay <= addMonthsToDay(today, 1))

  const placeText = [
    tenant.property?.name,
    allocation?.room?.roomNumber ? `Room ${allocation.room.roomNumber}` : null,
    allocation?.bed?.bedNumber ? `Bed ${allocation.bed.bedNumber}` : null,
  ].filter(Boolean).join(', ')

  const activeDate = tenant.status === 'NOTICE_PERIOD' ? tenant.expectedMoveOutDate : date
  const activeReason = tenant.status === 'NOTICE_PERIOD' ? tenant.moveOutReason : reason.trim()
  const gmailUrl = contactEmail
    ? gmailComposeUrl({
        to: contactEmail,
        subject: `Move-out notice — ${tenant.name}${placeText ? ` (${placeText})` : ''}`,
        body: [
          'Hello,',
          '',
          `I am writing to share my move-out notice${placeText ? ` for ${placeText}` : ''}.`,
          activeDate ? `Planned move-out date: ${formatDate(activeDate)}` : null,
          activeReason ? `Reason: ${activeReason}` : null,
          '',
          'Thank you,',
          tenant.name,
        ].filter((line) => line !== null).join('\n'),
      })
    : null

  return (
    <>
      <Card className="mt-5 p-6">
        <h2 className="font-display text-xl text-ink-950">Moving out</h2>
        <p className="mt-1.5 text-sm text-ink-600">
          Your security is returned only if you give notice at least one month before you leave.
        </p>
        {endingWithinMonth ? (
          <p className="mt-2 rounded-xl border border-warning/35 bg-warning-bg px-3.5 py-2 text-xs font-medium text-warning">
            Your agreement ends on {formatDate(endDay)}. Please also e-mail your move-out reason to the management.
          </p>
        ) : null}

        {tenant.status === 'NOTICE_PERIOD' ? (
          <>
            <p className="mt-3 text-sm text-ink-700">
              You are on notice. Move-out date: <strong className="text-ink-950">{formatDate(tenant.expectedMoveOutDate)}</strong> (notice given {formatDate(tenant.noticeDate)}).
            </p>
            {tenant.moveOutReason ? <p className="mt-1 text-sm text-ink-600">Reason: {tenant.moveOutReason}</p> : null}
            {tenant.noticeShortDays > 0 ? (
              <p className="mt-2 text-sm font-medium text-danger">
                Notice was {tenant.noticeShortDays} day{tenant.noticeShortDays === 1 ? '' : 's'} short of one month — security deposit is non-refundable unless waived by management.
              </p>
            ) : null}
            {gmailUrl ? (
              <a
                href={gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
              >
                Also send this as an e-mail to the management (opens Gmail) <ExternalLink size={14} aria-hidden="true" />
              </a>
            ) : null}
            <div className="mt-4">
              {tenant.noticeGivenBy === 'TENANT'
                ? <Button variant="secondary" onClick={() => setWithdrawOpen(true)}>I want to stay</Button>
                : <p className="text-xs text-ink-500">The management recorded this notice. Ask them to change it.</p>}
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-xs text-ink-500">Notice period: {noticePeriodDays} days (earliest full-notice date: {formatDate(earliest)}).</p>
            <Button className="mt-4" variant="secondary" onClick={() => { setDate(earliest); setOpen(true) }}>Give notice</Button>
          </>
        )}

        <Modal
          open={open}
          title="Give move-out notice"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button loading={give.isPending} disabled={!date || reason.trim().length < 5} onClick={() => give.mutate()}>
                Send notice
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <p className="text-sm text-ink-600">
              Your security is returned only if you give notice at least one month before you leave.
            </p>
            <Field label="The day you will move out" required>
              <DateInput min={today} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            {short ? (
              <p className="rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm font-medium text-danger" role="alert">
                This date is earlier than the {noticePeriodDays}-day notice period (earliest full-notice date: {formatDate(earliest)}). Your security deposit will not be refunded on short notice.
              </p>
            ) : null}
            <Field label="Reason for moving out" required hint="At least 5 characters">
              <Textarea rows={3} minLength={5} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} required />
            </Field>
            {endingWithinMonth ? (
              <p className="text-xs font-medium text-warning">
                Because your agreement ends within a month ({formatDate(endDay)}), please also e-mail your reason to the management.
              </p>
            ) : null}
            {gmailUrl ? (
              <a
                href={gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
              >
                Also send this as an e-mail to the management (opens Gmail) <ExternalLink size={14} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </Modal>
        <ConfirmDialog open={withdrawOpen} title="Withdraw your notice?" description="You will keep your bed and rent continues as before." confirmLabel="Withdraw notice" loading={withdraw.isPending} onClose={() => setWithdrawOpen(false)} onConfirm={() => withdraw.mutate()} />
      </Card>

      <SecurityAdjustCard />
    </>
  )
}
