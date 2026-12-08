// Renewing an agreement: the only thing asked is how many months. Everything else is filled from the old one.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { kycApi } from '../../services/apis'
import { Button, Field, Input, TableSkeleton } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'

const CHANGED = { monthlyRent: 'Monthly rent', dueDay: 'Rent day', roomNumber: 'Room', bedNumber: 'Bed' }
const DEFAULT_MONTHS = '11'

function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 text-sm">
      <dt className="text-ink-500">{label}</dt>
      <dd className="text-right font-medium text-ink-950">{children}</dd>
    </div>
  )
}

function Renewal({ tenantId, tenantName, initialMonths, onClose, onDone }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  // Filled with what the resident asked for, when they did.
  const [text, setText] = useState(String(initialMonths || DEFAULT_MONTHS))
  const months = Number(text)
  const valid = Number.isInteger(months) && months >= 1 && months <= 60
  const preview = useQuery({ queryKey: ['renewal-preview', tenantId, months], queryFn: () => kycApi.previewRenewal(tenantId, months), enabled: valid, retry: false, gcTime: 0, placeholderData: (previous) => previous })
  const data = valid ? preview.data : null
  const signing = `/tenants/${tenantId}/sign`

  const renew = useMutation({
    mutationFn: () => kycApi.renewAgreement(tenantId, months),
    onSuccess: () => {
      toast.success('Renewal is ready for signing.')
      ;['onboarding', 'document', 'documents', 'agreements-ending'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      onDone?.()
      onClose()
      navigate(signing)
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const ready = data && !preview.isFetching && !data.waiting && !data.gaps.length

  return (
    <Modal open title={tenantName ? `Renew agreement: ${tenantName}` : 'Renew agreement'} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="renew-agreement" disabled={!ready} loading={renew.isPending}>Renew and sign</Button></>}>
      <form id="renew-agreement" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (ready) renew.mutate() }}>
        <Field label="How many months do you want to extend your agreement?" required>
          <Input type="number" min="1" max="60" step="1" inputMode="numeric" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {!valid ? <p className="text-sm text-danger">Enter a number of months from 1 to 60.</p> : null}
        {valid && preview.isLoading ? <TableSkeleton rows={3} /> : null}
        {valid && preview.isError ? (
          <p className="text-sm text-danger">{preview.error.message} <Link to={signing} className="underline" onClick={onClose}>Open the agreement page</Link></p>
        ) : null}
        {data && !preview.isError ? (
          <>
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-[0.12em] text-ink-500">Filled from the old agreement</p>
              <dl>
                <Row label="Old agreement ends">{formatDate(data.previousEndDate)}</Row>
                <Row label="New agreement">{formatDate(data.terms.startDate)} to {formatDate(data.endDate)}</Row>
                <Row label="Monthly rent">{formatINR(data.terms.monthlyRent)}</Row>
                <Row label="Security deposit">{formatINR(data.terms.deposit)}</Row>
                <Row label="Room · bed">{data.terms.roomNumber || '—'} · {data.terms.bedNumber || '—'}</Row>
                <Row label="Rent day">{data.terms.dueDay} of the month</Row>
                <Row label="Lock-in">{data.terms.lockInMonths} months</Row>
                <Row label="Notice period">{data.terms.noticePeriodDays} days</Row>
              </dl>
            </div>
            {data.changes.length ? (
              <div className="rounded-xl border border-warning/40 p-3 text-sm text-warning" role="alert">
                <p className="font-semibold">Changed since the old agreement. Today’s value is used:</p>
                {data.changes.map((c) => <p key={c.field}>{CHANGED[c.field]}: {c.field === 'monthlyRent' ? formatINR(c.from) : c.from || '—'} → {c.field === 'monthlyRent' ? formatINR(c.to) : c.to || '—'}</p>)}
              </div>
            ) : null}
            {data.waiting ? <p className="text-sm text-warning">An agreement is already waiting for signatures. <Link to={signing} className="underline" onClick={onClose}>Open it</Link></p> : null}
            {data.gaps.length ? <p className="text-sm text-warning">Fill these in first: {data.gaps.map((g) => g.label).join(', ')}.</p> : null}
          </>
        ) : null}
      </form>
    </Modal>
  )
}

export function RenewModal({ open, ...rest }) {
  return open ? <Renewal {...rest} /> : null
}
