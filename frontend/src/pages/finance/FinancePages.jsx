import { BellRing, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  allocationApi,
  paymentApi,
  propertyApi,
  rentApi,
  tenantApi,
} from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, FilterPills, Input, PageHeader, Select, StatCard, StatusBadge, TableSkeleton, Tabs, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { UpiPhoto } from '../../components/money/UpiPhoto'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR, nameOf, toInputDate } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'
import { LoadMore, Totals } from '../../components/tables/LoadMore'
import { usePages } from '../../utils/usePages'
import { monthLabel } from '../../utils/dates'
import { useLater } from '../../utils/useLater'
import { useSaveKey } from '../../utils/saveKey'
import { CollectSecurityModal } from '../../components/money/CollectSecurity'
import { DateInput } from '../../components/ui/DateInput'
import { useKept } from '../../utils/useKept'

// Residents who still have to give all or part of their security. Each one is here once.
function SecurityToCome({ rows, collect }) {
  const [all, setAll] = useState(false)
  const [taking, setTaking] = useState(null)
  if (!rows?.length) return null
  return (
    <section className="mt-8" aria-labelledby="security-to-come">
      <h2 id="security-to-come" className="mb-1 font-display text-2xl">Security still to come</h2>
      <p className="mb-3 text-sm text-ink-600">{rows.length} resident{rows.length === 1 ? '' : 's'} · {formatINR(rows.reduce((sum, r) => sum + r.left, 0))}</p>
      <Card className="divide-y divide-line px-4">
        {(all ? rows : rows.slice(0, 10)).map((r) => (
          <div key={r.tenantId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <Link to={`/tenants/${r.tenantId}`} className="font-semibold text-ink-950 hover:text-brand">{r.name}</Link>
              <p className="text-sm text-ink-600">{r.property} · received {formatINR(r.received)} of {formatINR(r.agreed)}</p>
            </div>
            <div className="flex items-center gap-3">
              <strong className="tabular text-danger">{formatINR(r.left)}</strong>
              {collect ? <Button variant="secondary" className="min-h-11" onClick={() => setTaking(r)}>Collect</Button> : null}
            </div>
          </div>
        ))}
      </Card>
      {rows.length > 10 && !all ? <Button variant="ghost" className="mt-2 min-h-11" onClick={() => setAll(true)}>Show all {rows.length}</Button> : null}
      {taking ? <CollectSecurityModal tenantId={taking.tenantId} name={taking.name} place={taking.property} left={taking.left} onClose={() => setTaking(null)} /> : null}
    </section>
  )
}

export function RentPage() {
  const user = useAuthStore((s) => s.user)
  const [status, setStatus] = useKept('status', '')
  const [text, setText] = useKept('text', '')
  const search = useLater(text.trim())
  const plans = useQuery({ queryKey: ['rent-plans'], queryFn: () => rentApi.plans() })
  const qc = useQueryClient()
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const inProperty = (row) =>
    !currentPropertyId || (row.property?._id || row.property) === currentPropertyId
  const { query: dues, rows, total, totals, first } = usePages(['rent-dues', 'page', { status, search, currentPropertyId }], (page) =>
    rentApi.duesPage({ page, ...(status ? { status } : {}), ...(search ? { search } : {}), ...(currentPropertyId ? { propertyId: currentPropertyId } : {}) }))
  const visiblePlans = asArray(plans.data).filter(inProperty)
  const [genOpen, setGenOpen] = useState(false)
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [scope, setScope] = useState('property')
  const generate = useMutation({
    mutationFn: () =>
      rentApi.generateMonthly({
        billingMonth: month,
        propertyId: scope === 'property' && currentPropertyId ? currentPropertyId : undefined,
      }),
    onSuccess: (r) => {
      toast.success(
        r.created
          ? `Created ${r.created} rent due(s) for ${r.billingMonth}.` + (r.skipped ? ` ${r.skipped} already existed.` : '')
          : `All dues for ${r.billingMonth} already exist.`
      )
      setGenOpen(false)
      qc.invalidateQueries({ queryKey: ['rent-dues'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div>
      <PageHeader
        title="Rent"
        actions={<>
          {can(user, PERMISSIONS.COLLECT_RENT) ? <Link to="/rent/reminders"><Button variant="secondary"><BellRing size={16} aria-hidden="true" /> Send reminders</Button></Link> : null}
          {can(user, PERMISSIONS.ADD_DUES) ? (
            <>
              <Button variant="secondary" onClick={() => setGenOpen(true)}>Generate monthly dues</Button>
              <Link to="/rent/plans/new"><Button><Plus size={16} aria-hidden="true" /> New rent plan</Button></Link>
            </>
          ) : null}
        </>}
      />
      <Modal open={genOpen} onClose={() => setGenOpen(false)} title="Generate monthly dues">
        <div className="grid gap-4">
          <p className="text-sm text-ink-600">
            Creates one rent due from every active rent plan for the chosen month. Plans that already have a due for that month are skipped.
          </p>
          <Field label="Billing month" required>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </Field>
          {currentPropertyId ? (
            <Field label="For">
              <Select value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="property">Selected property only</option>
                <option value="all">All properties</option>
              </Select>
            </Field>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setGenOpen(false)}>Cancel</Button>
            <Button loading={generate.isPending} disabled={!month} onClick={() => generate.mutate()}>Generate dues</Button>
          </div>
        </div>
      </Modal>
      {first?.pending ? <Totals items={[['Pending', formatINR(first.pending.total)], ['Rent', formatINR(first.pending.rent)], ['Security', formatINR(first.pending.security)]]} /> : null}
      <FilterPills
        className="mb-4"
        label="Rent status"
        options={[
          { value: '', label: 'All dues' },
          { value: 'PENDING', label: 'Pending' },
          { value: 'PARTIAL', label: 'Partial' },
          { value: 'OVERDUE', label: 'Overdue' },
          { value: 'PAID', label: 'Paid' },
          { value: 'CANCELLED', label: 'Cancelled' },
        ]}
        value={status}
        onChange={setStatus}
      />
      <div className="mb-4 max-w-sm"><Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or mobile number" aria-label="Find a resident" maxLength={60} /></div>
      {total ? <Totals items={[['Bills listed', formatINR(totals.amount)], ['Paid', formatINR(totals.paid)], ['Left on them', formatINR(totals.left)]]} /> : null}
      <DataTable
        loading={dues.isLoading}
        error={rows.length ? null : dues.error}
        onRetry={dues.refetch}
        rows={rows}
        rowTo={(d) => `/rent/${d._id}`}
        emptyTitle={search || status ? 'Nothing found' : 'No rent dues'}
        emptyDescription={search || status ? 'No bill matches. Try another name or filter.' : 'Create rent plans for your tenants, then use Generate monthly dues.'}
        columns={[
          { key: 'tenant', header: 'Tenant', render: (d) => nameOf(d.tenant) },
          { key: 'billingMonth', header: 'Month', render: (d) => monthLabel(d.billingMonth) },
          { key: 'amount', header: 'Amount', render: (d) => <span>{formatINR(d.amount)}{d.lateFee ? <span className="block text-xs text-warning">incl. late fee {formatINR(d.lateFee)}</span> : null}</span> },
          { key: 'paidAmount', header: 'Paid', render: (d) => formatINR(d.paidAmount) },
          { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
          { key: 'dueDate', header: 'Due', render: (d) => formatDate(d.dueDate) },
        ]}
      />
      <LoadMore query={dues} shown={rows.length} total={total} />
      <SecurityToCome rows={first?.security} collect={can(user, PERMISSIONS.COLLECT_RENT)} />
      <h2 className="mb-3 mt-10 font-display text-2xl">Rent plans</h2>
      <DataTable
        loading={plans.isLoading}
        error={plans.error}
        onRetry={plans.refetch}
        rows={visiblePlans}
        emptyTitle="No rent plans"
        columns={[
          { key: 'tenant', header: 'Tenant', render: (p) => nameOf(p.tenant) },
          { key: 'monthlyRent', header: 'Monthly rent', render: (p) => formatINR(p.monthlyRent) },
          { key: 'dueDay', header: 'Due day' },
          { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
        ]}
      />
    </div>
  )
}

export function RentPlanCreatePage() {
  const navigate = useNavigate()
  const tenants = useQuery({ queryKey: ['tenants', { status: 'ACTIVE' }], queryFn: () => tenantApi.list({ status: 'ACTIVE' }) })
  const allocations = useQuery({ queryKey: ['allocations'], queryFn: () => allocationApi.list() })
  const [params] = useSearchParams()
  const [form, setForm] = useState({
    tenantId: params.get('tenantId') || '',
    allocationId: params.get('allocationId') || '',
    monthlyRent: '',
    dueDay: 5,
    startDate: toInputDate(new Date()),
    notes: '',
  })
  const [error, setError] = useState('')
  const tenantAllocations = asArray(allocations.data).filter(
    (a) => a.status === 'ACTIVE' && (a.tenant?._id || a.tenant) === form.tenantId
  )
  const mutation = useMutation({
    mutationFn: () =>
      rentApi.createPlan({
        ...form,
        monthlyRent: Number(form.monthlyRent),
        dueDay: Number(form.dueDay),
      }),
    onSuccess: () => {
      toast.success('Rent plan created successfully.')
      navigate('/rent')
    },
    onError: (e) => setError(e.message),
  })
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Create rent plan" />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); mutation.mutate() }}>
          <Field label="Tenant" required>
            <Select value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value, allocationId: '' })}>
              <option value="">Select</option>
              {asArray(tenants.data).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Active allocation" required>
            <Select value={form.allocationId} onChange={(e) => setForm({ ...form, allocationId: e.target.value })}>
              <option value="">Select</option>
              {tenantAllocations.map((a) => (
                <option key={a._id} value={a._id}>{a.room?.roomNumber} / {a.bed?.bedNumber}</option>
              ))}
            </Select>
          </Field>
          <Field label="Monthly rent (INR)" required>
            <Input type="number" value={form.monthlyRent} onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })} />
          </Field>
          <Field label="Due day (1–28)">
            <Input type="number" min={1} max={28} value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: e.target.value })} />
          </Field>
          <Field label="Start date">
            <DateInput value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending}>Create plan</Button>
        </form>
      </Card>
    </div>
  )
}

export function RentDueDetailPage() {
  const { rentDueId } = useParams()
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['rent-dues', 'one', rentDueId], queryFn: () => rentApi.due(rentDueId) })
  const due = query.data
  const plans = useQuery({ queryKey: ['rent-plans'], queryFn: () => rentApi.plans() })
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [planId, setPlanId] = useState('')
  const generate = useMutation({
    mutationFn: () => rentApi.generateDue(planId, { billingMonth: month }),
    onSuccess: () => { toast.success('Rent due generated.'); qc.invalidateQueries({ queryKey: ['rent-dues'] }) },
    onError: (e) => toast.error(e.message),
  })
  const [payOpen, setPayOpen] = useState(false)
  const [pay, setPay] = useState({ amount: '', method: 'CASH', transactionReference: '', paymentDate: toInputDate(new Date()), notes: '' })
  const [saveKey, renewKey] = useSaveKey()
  const collect = useMutation({
    mutationFn: () =>
      paymentApi.create({
        rentDueId,
        amount: Number(pay.amount),
        method: pay.method,
        transactionReference: pay.method === 'UPI' ? pay.transactionReference : undefined,
        paymentDate: pay.paymentDate,
        notes: pay.notes || undefined,
      }, saveKey),
    onSuccess: () => {
      renewKey()
      ;['rent-dues', 'payments', 'collectable', 'dashboard'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      toast.success('Payment recorded successfully.')
      setPayOpen(false)
      setPay((p) => ({ ...p, amount: '', transactionReference: '' }))
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="max-w-xl">
      <PageHeader
        title={due ? `Rent for ${monthLabel(due.billingMonth)}` : 'Rent due'}
        actions={
          due && can(user, PERMISSIONS.COLLECT_RENT) ? (
            <Button onClick={() => {
              if (due) setPay((p) => ({ ...p, amount: p.amount || String(Math.max(0, due.amount - due.paidAmount)) }))
              setPayOpen(true)
            }}>Collect payment</Button>
          ) : null
        }
      />
      {due ? (
        <Card className="grid gap-2 p-6">
          <p>{nameOf(due.tenant)}</p>
          <p className="tabular text-3xl font-display">{formatINR(due.amount)}</p>
          <p>Paid {formatINR(due.paidAmount)}</p>
          {due.credits?.map((c) => <p key={c._id} className="text-sm text-success">{formatINR(c.amount)} off · {c.reason}</p>)}
          <StatusBadge status={due.status} />
          <p>Due {formatDate(due.dueDate)}</p>
        </Card>
      ) : query.isLoading ? <TableSkeleton rows={3} /> : <ErrorState message={query.error?.message} onRetry={query.refetch} />}
      {can(user, PERMISSIONS.ADD_DUES) ? (
        <Card className="mt-6 grid gap-3 p-6">
          <h2 className="font-display text-xl">Generate monthly due</h2>
          <Select value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">Select plan</option>
            {asArray(plans.data).map((p) => (
              <option key={p._id} value={p._id}>{nameOf(p.tenant)} · {formatINR(p.monthlyRent)}</option>
            ))}
          </Select>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          <Button onClick={() => generate.mutate()} disabled={!planId} loading={generate.isPending}>Generate</Button>
        </Card>
      ) : null}
      <Modal open={payOpen} title="Collect rent" onClose={() => setPayOpen(false)} footer={
        <>
          <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
          <Button loading={collect.isPending} onClick={() => collect.mutate()}>Record payment</Button>
        </>
      }>
        <div className="grid gap-3">
          <Field label="Amount"><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Method">
            <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
              <option>CASH</option>
              <option>UPI</option>
            </Select>
          </Field>
          <UpiPhoto expected={due ? due.amount - due.paidAmount : 0} onRead={(r) => { if (r.amount || r.utr) setPay((p) => ({ ...p, method: 'UPI', amount: r.amount ?? p.amount, transactionReference: r.utr ?? p.transactionReference })) }} />
          {pay.method === 'UPI' ? (
            <Field label="UPI reference"><Input value={pay.transactionReference} onChange={(e) => setPay({ ...pay, transactionReference: e.target.value })} /></Field>
          ) : null}
          <Field label="Payment date"><DateInput value={pay.paymentDate} onChange={(e) => setPay({ ...pay, paymentDate: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  )
}

export function PaymentListPage() {
  const [status, setStatus] = useKept('status', '')
  const [method, setMethod] = useKept('method', '')
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [text, setText] = useKept('text', '')
  const search = useLater(text.trim())
  const { query, rows, total, totals } = usePages(['payments', 'page', { status, method, propertyId, search }], (page) =>
    paymentApi.page({ page, ...(status ? { status } : {}), ...(method ? { method } : {}), ...(propertyId ? { propertyId } : {}), ...(search ? { search } : {}) }))
  return (
    <div>
      <PageHeader title="Payments" />
      <div className="mb-4 grid gap-3">
        <FilterPills
          label="Payment status"
          options={[
            { value: '', label: 'All statuses' },
            { value: 'PENDING', label: 'Waiting to verify' },
            { value: 'VERIFIED', label: 'Verified' },
            { value: 'REJECTED', label: 'Rejected' },
          ]}
          value={status}
          onChange={setStatus}
        />
        <FilterPills
          label="Payment method"
          options={[
            { value: '', label: 'All methods' },
            { value: 'UPI', label: 'UPI' },
            { value: 'CASH', label: 'Cash' },
            { value: 'ONLINE', label: 'Bank transfer' },
          ]}
          value={method}
          onChange={setMethod}
        />
        <div className="max-w-sm"><Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, mobile, UPI or receipt number" aria-label="Find a payment" maxLength={60} /></div>
      </div>
      {total ? <Totals items={[['Verified', formatINR(totals.verified)], ['Waiting', formatINR(totals.pending)], ['Rejected', formatINR(totals.rejected)]]} /> : null}
      <DataTable
        loading={query.isLoading}
        error={rows.length ? null : query.error}
        onRetry={query.refetch}
        rows={rows}
        rowTo={(p) => `/payments/${p._id}`}
        emptyTitle={search || status || method ? 'Nothing found' : 'No payments'}
        emptyDescription={search || status || method ? 'No payment matches. Try another name or filter.' : 'Payments show here as soon as one is recorded.'}
        columns={[
          { key: 'amount', header: 'Amount', render: (p) => <span className="tabular font-medium">{formatINR(p.amount)}</span> },
          { key: 'tenant', header: 'Tenant', render: (p) => nameOf(p.tenant) },
          { key: 'method', header: 'Method', render: (p) => <>{p.method === 'ONLINE' ? 'Bank transfer' : p.method}{p.hasProof ? <span className="ml-1.5 text-xs text-ink-500">· photo</span> : null}</> },
          { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          { key: 'paymentDate', header: 'Date', render: (p) => formatDate(p.paymentDate) },
        ]}
      />
      <LoadMore query={query} shown={rows.length} total={total} />
    </div>
  )
}

export function PaymentDetailPage() {
  const { paymentId } = useParams()
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const [notes, setNotes] = useState('')
  const query = useQuery({ queryKey: ['payment', paymentId], queryFn: () => paymentApi.get(paymentId) })
  const p = query.data
  const verify = useMutation({
    mutationFn: () => paymentApi.verify(paymentId),
    onSuccess: () => { toast.success('Payment verified.'); ['payment', 'payments', 'rent-dues', 'dashboard'].forEach((key) => qc.invalidateQueries({ queryKey: [key] })) },
    onError: (e) => toast.error(e.message),
  })
  const reject = useMutation({
    mutationFn: () => paymentApi.reject(paymentId, { notes }),
    onSuccess: () => { toast.success('Payment rejected.'); ['payment', 'payments', 'rent-dues', 'dashboard'].forEach((key) => qc.invalidateQueries({ queryKey: [key] })) },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="max-w-xl">
      <PageHeader title="Payment" />
      <Card className="grid gap-3 p-6">
        <p className="font-display text-3xl tabular">{formatINR(p?.amount)}</p>
        <StatusBadge status={p?.status} />
        <p>{nameOf(p?.tenant)} · {p?.method === 'ONLINE' ? 'Bank transfer' : p?.method}</p>
        <p>{formatDate(p?.paymentDate)}</p>
        <p>Reference {p?.transactionReference || '—'}</p>
        {p?.hasProof ? (
          <div className="grid gap-1.5">
            <p className="text-sm font-semibold text-ink-950">Payment photo from the resident</p>
            <a href={paymentApi.proofUrl(paymentId)} target="_blank" rel="noreferrer" className="justify-self-start">
              <img src={paymentApi.proofUrl(paymentId)} alt="Payment photo sent by the resident" className="max-h-80 rounded-xl border border-line" />
            </a>
            <p className="text-xs text-ink-600">A screenshot does not prove the money arrived. Check your bank before you verify.</p>
          </div>
        ) : <p className="text-sm text-ink-500">No payment photo was added.</p>}
        <p>{p?.notes || ''}</p>
        {p?.status === 'VERIFIED' ? <Link to={`/receipts/${paymentId}`}><Button variant="secondary">View receipt {p.receiptNumber ? `(${p.receiptNumber})` : ''}</Button></Link> : null}
        {p?.status === 'PENDING' && can(user, PERMISSIONS.VERIFY_PAYMENTS) ? (
          <Button onClick={() => verify.mutate()} loading={verify.isPending}>Verify</Button>
        ) : null}
        {p?.status === 'PENDING' && can(user, PERMISSIONS.REJECT_PAYMENTS) ? (
          <div className="grid gap-2">
            <Textarea placeholder="Rejection notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <Button variant="danger" onClick={() => reject.mutate()} loading={reject.isPending}>Reject</Button>
          </div>
        ) : null}
      </Card>
    </div>
  )
}
