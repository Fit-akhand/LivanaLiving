import { usePropertyStore } from '../../store/propertyStore'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { depositApi, rentApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, PageHeader, Select, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { PhotoButton } from '../../components/camera/PhotoButton'
import { useSaveKey } from '../../utils/saveKey'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { todayText } from '../../utils/dates'
import { DateInput } from '../../components/ui/DateInput'
import { CollectSecurityModal } from '../../components/money/CollectSecurity'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'
import { compressImage } from '../../utils/imageCompress'

const METHODS = [['CASH', 'Cash'], ['UPI', 'UPI'], ['BANK_TRANSFER', 'Bank transfer'], ['OTHER', 'Other']]
const label = (m) => (METHODS.find(([k]) => k === m) || [])[1] || m

const Line = ({ label: text, value, strong, tone }) => (
  <div className={`flex justify-between gap-6 py-2.5 text-sm ${strong ? 'border-t border-ink-300 text-base font-bold' : ''}`}>
    <span className={strong ? '' : 'text-ink-600'}>{text}</span>
    <span className={tone}>{value}</span>
  </div>
)

// ------------------------------------------------- deposit tab on the tenant page

export function DepositPanel({ tenant }) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['deposit', tenant._id], queryFn: () => depositApi.forTenant(tenant._id) })
  const user = useAuthStore((s) => s.user)
  // The full security and what is still to come, from the same sum as everywhere else.
  const pending = useQuery({ queryKey: ['pending', tenant._id], queryFn: () => rentApi.pending(tenant._id), retry: false })
  const [open, setOpen] = useState(false)
  const [taking, setTaking] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [form, setForm] = useState({ agreed: '', amount: '', receivedOn: todayText(), method: 'CASH', notes: '' })
  const deposit = query.data

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['deposit', tenant._id] })
    ;['deposits', 'pending', 'collectable', 'dashboard', 'rent-dues', 'tenants', 'room-map', 'onboarding'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
  }

  const [saveKey, renewKey] = useSaveKey()
  const save = useMutation({
    mutationFn: () => depositApi.save(tenant._id, { amount: Number(form.amount || 0), ...(Number(form.agreed) > 0 ? { agreedAmount: Number(form.agreed) } : {}), receivedOn: form.receivedOn, method: form.method, notes: form.notes || null }, saveKey),
    onSuccess: () => { renewKey(); toast.success('Deposit saved.'); setOpen(false); refresh() },
    onError: (e) => toast.error(e.message),
  })

  const sendProof = async (file) => {
    if (!deposit?._id) return
    setUploading(true)
    try {
      const ready = await compressImage(file)
      await depositApi.addProof(deposit._id, ready)
      toast.success('Security receipt photo saved.')
      refresh()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setUploading(false)
    }
  }

  const startEdit = () => {
    setForm({ agreed: String(deposit?.agreedAmount || pending.data?.agreed || deposit?.amount || ''), amount: deposit ? String(deposit.amount) : '', receivedOn: deposit?.receivedOn || todayText(), method: deposit?.method || 'CASH', notes: deposit?.notes || '' })
    setOpen(true)
  }

  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (query.error) return <p className="text-sm text-danger">{query.error.message}</p>

  const s = deposit?.settlement
  const toCome = pending.data?.security || 0
  const collects = toCome > 0 && tenant.status !== 'LEFT' && can(user, PERMISSIONS.COLLECT_RENT)
  const typed = { agreed: Number(form.agreed || 0), amount: Number(form.amount || 0) }
  const wrong = typed.agreed < typed.amount
  const remaining = deposit ? Math.max(0, deposit.amount - (deposit.adjusted || 0)) : 0
  return (
    <Card className="p-6">
      {!deposit ? (
        <div className="text-center">
          <p className="font-display text-xl">No security deposit recorded</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-600">Record what {tenant.name} paid when moving in, so it can be returned or adjusted when they leave.</p>
          {toCome ? <p className="mt-3 text-sm font-semibold text-danger">Security still to come: {formatINR(toCome)}</p> : null}
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {collects ? <Button className="min-h-11" onClick={() => setTaking(true)}>Collect security</Button> : null}
            <Button className="min-h-11" variant={collects ? 'secondary' : 'primary'} onClick={startEdit}>Record deposit</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.14em] text-ink-400">Security deposit</p>
              <p className="font-display text-3xl">{formatINR(remaining)}</p>
              {deposit.adjusted > 0 ? (
                <p className="text-xs text-ink-500">Original {formatINR(deposit.amount)} · {formatINR(deposit.adjusted)} adjusted towards rent</p>
              ) : null}
              {deposit.amount > 0 ? <p className="text-sm text-ink-600">Received {formatDate(deposit.receivedOn)} by {label(deposit.method).toLowerCase()}{deposit.notes ? ` · ${deposit.notes}` : ''}</p> : <p className="text-sm text-ink-600">Nothing received yet{deposit.notes ? ` · ${deposit.notes}` : ''}</p>}
              {toCome ? <p className="mt-1 text-sm font-semibold text-danger">Security still to come: {formatINR(toCome)} of {formatINR(pending.data.agreed)}</p> : null}
              {deposit.hasProof ? (
                <a href={depositApi.proofUrl(deposit._id)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs font-semibold text-brand hover:underline">
                  View receipt photo
                </a>
              ) : null}
            </div>
            <Badge tone={deposit.status === 'HELD' ? 'warning' : 'success'}>{deposit.status === 'HELD' ? 'Held' : 'Settled'}</Badge>
          </div>

          {deposit.status === 'HELD' ? (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {collects ? <Button className="min-h-11" onClick={() => setTaking(true)}>Collect security</Button> : null}
              <Button variant="secondary" className="min-h-11" onClick={startEdit}>Edit</Button>
              <PhotoButton title="Security proof" disabled={uploading} label="Take receipt photo" onPhoto={sendProof} />
              <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm font-medium text-ink-700 hover:border-brand ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
                <Upload size={15} /> {uploading ? 'Uploading…' : deposit.hasProof ? 'Replace photo' : 'Upload photo'}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) sendProof(f) }} />
              </label>
              {tenant.status === 'ACTIVE'
                ? <p className="text-sm text-ink-600">To settle the deposit, first start the notice period or move the tenant out.</p>
                : <Link to={`/tenants/${tenant._id}/settlement`}><Button>Settle and refund</Button></Link>}
            </div>
          ) : (
            <div className="mt-5 divide-y divide-line rounded-xl border border-line px-4">
              <Line label="Settled on" value={formatDate(s.settledOn)} />
              <Line label="Unpaid rent taken from deposit" value={formatINR(s.rentAdjusted)} />
              {s.forfeited > 0 ? <Line label="Forfeited (short notice)" value={`− ${formatINR(s.forfeited)}`} tone="text-danger" /> : null}
              {asArray(s.deductions).map((d, i) => <Line key={i} label={d.reason} value={`− ${formatINR(d.amount)}`} />)}
              <Line label={`Refunded${s.refundMethod ? ` (${label(s.refundMethod).toLowerCase()})` : ''}`} value={formatINR(s.refundAmount)} strong tone="text-success" />
              {s.stillOwed > 0 ? <Line label="Still owed by tenant" value={formatINR(s.stillOwed)} tone="text-danger" /> : null}
            </div>
          )}
        </>
      )}

      {asArray(deposit?.receipts).length > 1 ? (
        <ul className="mt-5 divide-y divide-line border-t border-line text-sm" aria-label="Security received">
          {deposit.receipts.map((r) => <li key={r._id} className="flex flex-wrap justify-between gap-2 py-2"><span>{formatINR(r.amount)} · {label(r.method)}{r.reference ? ` · ${r.reference}` : ''}</span><span className="text-ink-600">{formatDate(r.receivedOn)}{r.recordedByName ? ` · ${r.recordedByName}` : ''}</span></li>)}
        </ul>
      ) : null}

      {taking ? <CollectSecurityModal tenantId={tenant._id} name={tenant.name} left={toCome} onClose={() => setTaking(false)} /> : null}

      <Modal open={open} onClose={() => setOpen(false)} title="Security deposit">
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full security (₹)" required><Input type="number" inputMode="numeric" min="1" value={form.agreed} onChange={(e) => setForm({ ...form, agreed: e.target.value })} /></Field>
            <Field label="Received till now (₹)" hint="0 if nothing is received yet"><Input type="number" inputMode="numeric" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          </div>
          {wrong ? <p className="text-sm text-danger" role="alert">The full security cannot be less than what was received.</p> : typed.agreed > typed.amount ? <p className="text-sm text-ink-700">Security still to come: <strong>{formatINR(typed.agreed - typed.amount)}</strong></p> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Received on"><DateInput value={form.receivedOn} max={todayText()} onChange={(e) => setForm({ ...form, receivedOn: e.target.value })} /></Field>
            <Field label="Paid by"><Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          </div>
          <Field label="Note"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button loading={save.isPending} disabled={!typed.agreed || wrong} onClick={() => save.mutate()}>Save</Button>
          </div>
        </div>
      </Modal>
    </Card>
  )
}

// ---------------------------------------------------------- move-out settlement

export function SettlementPage() {
  const { tenantId } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [deductions, setDeductions] = useState([])
  const [draft, setDraft] = useState({ reason: '', amount: '' })
  const [refundMethod, setRefundMethod] = useState('CASH')
  const [settledOn, setSettledOn] = useState(todayText())
  const [keepSecurity, setKeepSecurity] = useState(false)

  const preview = useQuery({
    queryKey: ['settlement-preview', tenantId, JSON.stringify(deductions), keepSecurity],
    queryFn: () => depositApi.preview(tenantId, deductions, keepSecurity),
    placeholderData: (previous) => previous,
  })
  const [saveKey] = useSaveKey()
  const settle = useMutation({
    mutationFn: () => depositApi.settle(tenantId, { deductions, refundMethod, settledOn, keepSecurity }, saveKey),
    onSuccess: () => {
      toast.success('Deposit settled.')
      qc.invalidateQueries({ queryKey: ['deposit', tenantId] })
      qc.invalidateQueries({ queryKey: ['deposits'] })
      qc.invalidateQueries({ queryKey: ['deposit-adjust-requests'] })
      qc.invalidateQueries({ queryKey: ['rent-dues'] })
      qc.invalidateQueries({ queryKey: ['payments'] })
      navigate(`/tenants/${tenantId}`)
    },
    onError: (e) => toast.error(e.message),
  })

  if (preview.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (preview.error) return <p className="text-sm text-danger">{preview.error.message}</p>
  const p = preview.data
  const heldRemaining = p.depositAmount ?? Math.max(0, p.deposit.amount - (p.deposit.adjusted || 0))

  const addDeduction = () => {
    setDeductions([...deductions, { reason: draft.reason.trim(), amount: Number(draft.amount) }])
    setDraft({ reason: '', amount: '' })
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={`Settle deposit: ${p.tenant.name}`} description="Unpaid rent and any damages are taken from the deposit. The rest is returned." />
      <Card className="grid gap-5 p-6">
        {p.shortNotice ? (
          <div className="rounded-xl border border-danger/30 bg-danger-bg p-4 text-sm">
            <p className="font-semibold text-danger">
              Short move-out notice ({p.tenant.noticeShortDays} day{p.tenant.noticeShortDays === 1 ? '' : 's'} short of one month)
            </p>
            <p className="mt-1 text-ink-700">
              Security is non-refundable on short notice unless you choose to waive forfeiture below.
            </p>
            <label className="mt-3 flex items-center gap-2 font-medium text-ink-950">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--color-brand)]"
                checked={keepSecurity}
                onChange={(e) => setKeepSecurity(e.target.checked)}
              />
              Return the security anyway
            </label>
          </div>
        ) : null}

        <div className="divide-y divide-line rounded-xl border border-line px-4">
          <Line label="Security deposit held (remaining)" value={formatINR(heldRemaining)} />
          {p.deposit.adjusted > 0 ? <Line label="Already adjusted during stay" value={formatINR(p.deposit.adjusted)} /> : null}
          {p.forfeited > 0 ? <Line label="Forfeited (short notice)" value={`− ${formatINR(p.forfeited)}`} tone="text-danger" /> : null}
          {asArray(p.dues).map((d) => (
            <Line key={d._id} label={`Unpaid rent ${d.billingMonth}${d.lateFee ? ` (incl. late fee ${formatINR(d.lateFee)})` : ''}`} value={`− ${formatINR(d.amount - d.paidAmount)}`} />
          ))}
          {!asArray(p.dues).length ? <Line label="Unpaid rent" value="None" /> : null}
          {asArray(p.roomCharges).map((d, i) => <Line key={`room-${i}`} label={d.reason} value={`− ${formatINR(d.amount)}`} />)}
          {deductions.map((d, i) => (
            <div key={i} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="text-ink-600">{d.reason}</span>
              <span>− {formatINR(d.amount)} <button type="button" className="ml-2 text-xs text-danger hover:underline" onClick={() => setDeductions(deductions.filter((_, k) => k !== i))}>Remove</button></span>
            </div>
          ))}
          <Line label="Refund to tenant" value={formatINR(p.refundAmount)} strong tone="text-success" />
          {p.stillOwed > 0 ? <Line label="Still owed by tenant after the deposit" value={formatINR(p.stillOwed)} tone="text-danger" /> : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={`min-w-0 flex-1 basis-56 text-sm ${asArray(p.roomCharges).length && p.roomListStatus !== 'AGREED' ? 'text-danger' : 'text-ink-600'}`}>
            {!p.roomListStatus ? 'The room was not checked at leaving yet.' : p.roomListStatus === 'AGREED' ? 'The resident agreed to the room list.' : 'The resident has not agreed to the room list yet.'}
          </p>
          <Link to={`/tenants/${tenantId}/room-list/out`}><Button variant="secondary">Room list at leaving</Button></Link>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-ink-950">Other deductions (damages, lost keys…)</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
            <Input placeholder="Reason" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
            <Input type="number" min="1" placeholder="₹" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
            <Button variant="secondary" disabled={draft.reason.trim().length < 2 || !(Number(draft.amount) > 0)} onClick={addDeduction}>Add</Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Refund paid by"><Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Settled on"><DateInput value={settledOn} max={todayText()} onChange={(e) => setSettledOn(e.target.value)} /></Field>
        </div>

        <div className="flex justify-end gap-2">
          <Link to={`/tenants/${tenantId}`}><Button variant="secondary">Cancel</Button></Link>
          <Button loading={settle.isPending} onClick={() => settle.mutate()}>Confirm settlement</Button>
        </div>
        <p className="text-xs text-ink-600">Rent taken from the deposit is recorded as a payment, so the tenant's rent and your reports stay correct. This cannot be undone.</p>
      </Card>
    </div>
  )
}

// ----------------------------------------- pending security adjustment requests

function AdjustRequestsSection({ propertyId }) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: ['deposit-adjust-requests', { propertyId }],
    queryFn: () => depositApi.adjustRequests(propertyId ? { propertyId } : undefined),
  })
  const [declining, setDeclining] = useState(null)
  const [reason, setReason] = useState('')
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['deposit-adjust-requests'] })
    qc.invalidateQueries({ queryKey: ['deposits'] })
  }

  const approve = useMutation({
    mutationFn: ({ id, keepSecurity }) => depositApi.approveAdjust(id, { keepSecurity }),
    onSuccess: () => { toast.success('Security deposit adjusted and settled.'); refresh() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const decline = useMutation({
    mutationFn: () => depositApi.declineAdjust(declining._id, reason.trim()),
    onSuccess: () => { toast.success('Request declined.'); setDeclining(null); setReason(''); refresh() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  const items = asArray(query.data)
  if (!items.length) return null

  return (
    <Card className="mb-5 p-5">
      <h2 className="font-display text-lg font-semibold text-ink-950">
        Security adjustment requests ({items.length})
      </h2>
      <p className="mt-0.5 text-xs text-ink-600">Residents on notice asking to adjust and settle their security deposit.</p>
      <ul className="mt-4 grid gap-3">
        {items.map((r) => {
          const shortDays = r.tenant?.noticeShortDays || 0
          return (
            <li key={r._id} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link to={`/tenants/${r.tenant?._id}`} className="font-semibold text-ink-950 hover:text-brand">
                    {r.tenant?.name || 'Resident'}
                  </Link>
                  <span className="text-sm text-ink-600"> · {r.property?.name}</span>
                  {r.tenant?.expectedMoveOutDate ? (
                    <p className="text-xs text-ink-600">
                      Leaving {formatDate(r.tenant.expectedMoveOutDate)}
                      {shortDays > 0 ? <strong className="text-danger"> · {shortDays} days short notice</strong> : ''}
                    </p>
                  ) : null}
                  {r.note ? <p className="mt-1 text-xs text-ink-600">Note: {r.note}</p> : null}
                </div>
                {r.preview ? (
                  <div className="text-right text-xs text-ink-600">
                    <p>Held: <strong>{formatINR(r.preview.depositAmount)}</strong> · Unpaid rent: <strong>{formatINR(r.preview.unpaidRent)}</strong></p>
                    <p>
                      {r.preview.forfeited > 0 ? (
                        <span className="text-danger">Forfeited {formatINR(r.preview.forfeited)} (refund ₹0)</span>
                      ) : (
                        <span className="text-success">Refund {formatINR(r.preview.refundAmount)}</span>
                      )}
                    </p>
                  </div>
                ) : null}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate({ id: r._id, keepSecurity: false })}>
                  Accept and adjust
                </Button>
                {shortDays > 0 ? (
                  <Button size="sm" variant="secondary" loading={approve.isPending} onClick={() => approve.mutate({ id: r._id, keepSecurity: true })}>
                    Accept and return security anyway
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => { setDeclining(r); setReason('') }}>
                  Say no
                </Button>
              </div>
            </li>
          )
        })}
      </ul>

      <Modal
        open={Boolean(declining)}
        title={`Decline request: ${declining?.tenant?.name || ''}`}
        onClose={() => setDeclining(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeclining(null)}>Cancel</Button>
            <Button variant="danger" loading={decline.isPending} disabled={reason.trim().length < 3} onClick={() => decline.mutate()}>
              Decline request
            </Button>
          </>
        }
      >
        <Field label="Reason" required hint="Shown to the resident">
          <Textarea rows={3} minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Modal>
    </Card>
  )
}

// ------------------------------------------------------------------ all deposits

export function DepositListPage() {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({ queryKey: ['deposits', { propertyId }], queryFn: () => depositApi.list(propertyId ? { propertyId } : undefined) })
  const rows = asArray(query.data)
  const held = rows.filter((d) => d.status === 'HELD').reduce((t, d) => t + Math.max(0, d.amount - (d.adjusted || 0)), 0)

  return (
    <div>
      <PageHeader title="Security deposits" description={`${formatINR(held)} currently held for tenants.`} />
      <AdjustRequestsSection propertyId={propertyId} />
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={rows}
        rowTo={(d) => `/tenants/${d.tenant?._id}`}
        emptyTitle="No deposits recorded"
        emptyDescription="Open a tenant and use the Deposit tab to record one."
        columns={[
          { key: 'tenant', header: 'Tenant', render: (d) => d.tenant?.name },
          { key: 'property', header: 'Property', render: (d) => d.property?.name },
          {
            key: 'amount',
            header: 'Deposit',
            render: (d) => (
              <span>
                {formatINR(Math.max(0, d.amount - (d.adjusted || 0)))}
                {d.adjusted > 0 ? <span className="block text-xs text-ink-500">of {formatINR(d.amount)}</span> : null}
              </span>
            ),
          },
          { key: 'toCome', header: 'Still to come', render: (d) => (d.status === 'HELD' && d.agreedAmount > d.amount && d.tenant?.status !== 'LEFT' ? <strong className="text-danger">{formatINR(d.agreedAmount - d.amount)}</strong> : '—') },
          { key: 'receivedOn', header: 'Received', render: (d) => (d.amount > 0 ? formatDate(d.receivedOn) : 'Not yet') },
          {
            key: 'status',
            header: 'Status',
            render: (d) => (
              <Badge tone={d.status === 'HELD' ? 'warning' : d.settlement?.forfeited > 0 ? 'danger' : 'success'}>
                {d.status === 'HELD'
                  ? 'Held'
                  : d.settlement?.forfeited > 0
                    ? `Forfeited ${formatINR(d.settlement.forfeited)}`
                    : `Refunded ${formatINR(d.settlement?.refundAmount || 0)}`}
              </Badge>
            ),
          },
        ]}
      />
    </div>
  )
}
