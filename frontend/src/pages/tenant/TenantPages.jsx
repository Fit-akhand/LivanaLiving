import { ResidentOffer } from '../../components/pricing/ResidentOffer'
import { Link, useSearchParams } from 'react-router-dom'
import { UpiPhoto } from '../../components/money/UpiPhoto'
import { BankDetails, CopyRow } from '../../components/money/CopyRow'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { announcementApi, complaintApi, gatewayApi, notificationApi, paymentApi, rentApi, residentApi } from '../../services/apis'
import { Button, Card, Field, Input, PageHeader, Select, StatusBadge, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR, nameOf, toInputDate } from '../../utils/format'
import { MoveOutCard } from './MoveOutCard'
import { useSaveKey } from '../../utils/saveKey'
import { asArray } from '../../utils/collections'
import { MyAdvance } from '../../components/money/MyAdvance'
import { ExtendCard } from '../../components/docs/ExtendCard'
import { ProfilePage } from '../properties/PropertyPages'
import { useEffect, useState } from 'react'

export function TenantStayPage() {
  // The resident's own record: the general allocation list is for staff only.
  const tenancy = useQuery({ queryKey: ['my-tenancy'], queryFn: residentApi.tenancy })
  const active = tenancy.data?.allocation
  return (
    <div>
      <PageHeader title="My stay" />
      {active ? (
        <Card className="p-6">
          <p className="font-display text-3xl">Room {active.room?.roomNumber}</p>
          <p className="mt-1 text-ink-600">Bed {active.bed?.bedNumber} · {nameOf(tenancy.data.tenant.property)}</p>
          <p className="mt-4 text-sm">Since {formatDate(active.startDate)}</p>
        </Card>
      ) : (
        <Card className="p-10 text-center text-sm text-ink-600">{tenancy.isLoading ? 'Loading…' : tenancy.isError ? tenancy.error.message : 'No bed is allocated to you yet.'}</Card>
      )}
      {tenancy.data?.offer ? <ResidentOffer className="mt-5" rent={tenancy.data.rent} deposit={tenancy.data.deposit} offer={tenancy.data.offer} /> : null}
      <ExtendCard className="mt-5" />
      <MoveOutCard />
    </div>
  )
}

export function TenantRentPage() {
  const dues = useQuery({ queryKey: ['rent-dues'], queryFn: () => rentApi.dues() })
  return (
    <div>
      <PageHeader title="My rent" />
      <MyAdvance />
      <DataTable
        loading={dues.isLoading}
        rows={dues.data || []}
        emptyTitle="No rent dues"
        columns={[
          { key: 'billingMonth', header: 'Month' },
          { key: 'amount', header: 'Amount', render: (d) => <span>{formatINR(d.amount)}{d.lateFee ? <span className="block text-xs text-warning">incl. late fee {formatINR(d.lateFee)}</span> : null}</span> },
          { key: 'paidAmount', header: 'Paid', render: (d) => formatINR(d.paidAmount) },
          { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
          { key: 'dueDate', header: 'Due', render: (d) => formatDate(d.dueDate) },
          { key: 'pay', header: '', render: (d) => (d.status !== 'PAID' && d.amount - d.paidAmount > 0 ? <Link to={`/tenant/payments?due=${d._id}`}><Button size="sm">Pay now</Button></Link> : null) },
        ]}
      />
    </div>
  )
}

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = resolve
    script.onerror = () => reject(new Error('Could not load the payment window. Check your connection.'))
    document.body.appendChild(script)
  })
}

// A UPI link that opens any UPI app with the amount and note filled in. The QR code encodes the same link.
const upiQuery = ({ upiId, name, amount, note }) =>
  new URLSearchParams({ pa: upiId, pn: name || 'Rent', am: String(amount), cu: 'INR', tn: note }).toString()
const upiLink = (details) => `upi://pay?${upiQuery(details)}`

// Each app has its own link scheme, so one tap opens that app with the amount already filled in.
const APP_LINKS = [
  ['Google Pay', 'tez://upi/pay?'],
  ['PhonePe', 'phonepe://pay?'],
  ['Paytm', 'paytmmp://pay?'],
  ['Any UPI app', 'upi://pay?'],
]

export function TenantPaymentsPage() {
  const qc = useQueryClient()
  const history = useQuery({ queryKey: ['tenant-pay-history'], queryFn: () => paymentApi.tenantHistory() })
  const dues = useQuery({ queryKey: ['rent-dues'], queryFn: () => rentApi.dues() })
  const gateway = useQuery({ queryKey: ['gateway-config'], queryFn: gatewayApi.config })
  const [params] = useSearchParams()
  const [form, setForm] = useState({ rentDueId: params.get('due') || '', transactionReference: '' })
  const [paidBy, setPaidBy] = useState('UPI')
  // The optional photo, and a counter that clears the picker after sending.
  const [photo, setPhoto] = useState(null)
  const [round, setRound] = useState(0)
  const addPhoto = useMutation({
    mutationFn: ({ id, file }) => paymentApi.addProof(id, file),
    onSuccess: () => { toast.success('Photo added.'); qc.invalidateQueries({ queryKey: ['tenant-pay-history'] }) },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const [paying, setPaying] = useState(false)
  const rows = asArray(history.data, 'payments')
  const openDues = asArray(dues.data).filter((d) => d.status !== 'PAID' && d.amount - d.paidAmount > 0)
  // With only one rent to pay there is nothing to choose: select it.
  useEffect(() => {
    if (!form.rentDueId && openDues.length === 1) setForm((f) => ({ ...f, rentDueId: openDues[0]._id }))
  }, [openDues.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const due = openDues.find((d) => d._id === form.rentDueId)
  const remaining = due ? due.amount - due.paidAmount : 0
  const info = useQuery({ queryKey: ['rent-pay-info', form.rentDueId], queryFn: () => rentApi.paymentInfo(form.rentDueId), enabled: Boolean(form.rentDueId) })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['tenant-pay-history'] })
    qc.invalidateQueries({ queryKey: ['rent-dues'] })
    qc.invalidateQueries({ queryKey: ['tenant-dashboard'] })
  }

  const [saveKey, renewKey] = useSaveKey()
  const submit = useMutation({
    mutationFn: async () => {
      const payment = await paymentApi.tenantCreate({ rentDueId: form.rentDueId, amount: remaining, method: paidBy, transactionReference: form.transactionReference, paymentDate: toInputDate(new Date()) }, saveKey)
      // The payment is saved first: a photo that fails to upload never loses it.
      const photoFailed = photo ? await paymentApi.addProof(payment._id, photo).then(() => false, () => true) : false
      return { photoFailed }
    },
    onSuccess: ({ photoFailed }) => {
      renewKey()
      toast.success('Payment submitted. It will show as paid once the owner verifies it.')
      if (photoFailed) toast.error('The photo could not be uploaded. You can add it from the list below.')
      setForm({ ...form, transactionReference: '' }); setPhoto(null); setRound((n) => n + 1); refresh()
    },
    onError: (e) => toast.error(e.message),
  })

  async function payOnline() {
    setPaying(true)
    try {
      const [order] = await Promise.all([gatewayApi.createOrder(form.rentDueId), loadCheckout()])
      await new Promise((resolve, reject) => {
        const checkout = new window.Razorpay({
          key: order.keyId, order_id: order.orderId, amount: order.amountPaise, currency: order.currency,
          name: order.name, description: order.description, prefill: order.prefill, theme: { color: '#3a62d8' },
          handler: async (r) => {
            try {
              await gatewayApi.confirm({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature })
              toast.success('Payment received. Thank you!')
              refresh()
              resolve()
            } catch (e) { reject(e) }
          },
          modal: { ondismiss: resolve },
        })
        checkout.on('payment.failed', (r) => reject(new Error(r.error?.description || 'The payment failed.')))
        checkout.open()
      })
    } catch (e) {
      toast.error(e.message)
    } finally {
      setPaying(false)
    }
  }

  const ps = info.data?.paymentSettings || info.data || {}
  const canQr = ps.upiId && remaining > 0
  const details = canQr ? { upiId: ps.upiId, name: ps.accountName, amount: remaining, note: `Rent ${due.billingMonth}` } : null
  const link = canQr ? upiLink(details) : ''

  return (
    <div>
      <PageHeader title="Payments" description="Pay your rent by UPI or bank transfer straight to the company, then see it here." />
      <Card className="mb-6 grid gap-4 p-6">
        <h2 className="font-display text-xl">Pay rent</h2>
        {!openDues.length && !dues.isLoading ? <p className="text-sm text-ink-600">You have no rent to pay right now. 🎉</p> : null}
        <Field label="Which rent?">
          <Select value={form.rentDueId} onChange={(e) => setForm({ ...form, rentDueId: e.target.value })}>
            <option value="">Select</option>
            {openDues.map((d) => (
              <option key={d._id} value={d._id}>{d.billingMonth} · {formatINR(d.amount - d.paidAmount)} due{d.lateFee ? ` (incl. late fee ${formatINR(d.lateFee)})` : ''}</option>
            ))}
          </Select>
        </Field>

        {due ? (
          <div className="grid gap-5 md:grid-cols-2">
            {gateway.data?.enabled ? (
              <div className="rounded-xl border border-line p-4">
                <p className="font-medium">Pay online</p>
                <p className="mt-1 text-sm text-ink-600">UPI, card or net banking. Your rent is marked paid right away.</p>
                <Button className="mt-4 w-full" loading={paying} onClick={payOnline}>Pay {formatINR(remaining)}</Button>
              </div>
            ) : null}

            <div className="rounded-xl border border-line p-4">
              <p className="font-semibold text-ink-950">Pay with a UPI app</p>
              {canQr ? (
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <div className="rounded-xl bg-white p-3"><QRCodeSVG value={link} size={132} /></div>
                  <div className="min-w-0 text-sm">
                    <p className="text-ink-600">Scan with any UPI app</p>
                    <p className="mt-2 text-ink-600">Amount: <strong className="text-ink-950">{formatINR(remaining)}</strong></p>
                    {ps.accountName ? <p className="break-all text-ink-600">To: <strong className="text-ink-950">{ps.accountName}</strong></p> : null}
                  </div>
                </div>
              ) : null}
              {ps.upiId ? <div className="mt-2"><CopyRow label="UPI ID" value={ps.upiId} /></div> : null}
              {canQr ? (
                <div className="mt-2 grid grid-cols-2 gap-2 md:hidden">
                  {APP_LINKS.map(([label, scheme]) => (
                    <a key={label} href={`${scheme}${upiQuery(details)}`} className="rounded-xl border border-line px-3 py-2.5 text-center text-sm font-semibold text-ink-950 transition hover:border-brand hover:text-brand">
                      {label}
                    </a>
                  ))}
                </div>
              ) : null}
              {ps.qrImageUrl ? <img src={ps.qrImageUrl} alt={canQr ? 'The business QR code' : 'Payment QR code'} className="mx-auto mt-3 w-48 rounded-xl bg-white p-2" /> : null}
              {ps.qrImageUrl ? <p className="mt-2 text-center text-xs text-ink-600">{canQr ? 'Or scan the business QR. ' : ''}This QR does not include the amount. Enter {formatINR(remaining)} in your app.</p> : null}
              {!ps.upiId && !ps.qrImageUrl && !info.isLoading ? <p className="mt-2 text-sm text-ink-600">{info.isError ? info.error.message : 'UPI details have not been added. Ask the management.'}</p> : null}
            </div>

            {ps.bank ? (
              <div className="rounded-xl border border-line p-4">
                <p className="font-semibold text-ink-950">Pay by bank transfer</p>
                <p className="mt-1 text-sm text-ink-600">Send <strong className="text-ink-950">{formatINR(remaining)}</strong> by NEFT, IMPS or RTGS to this account.</p>
                <div className="mt-2"><BankDetails bank={ps.bank} /></div>
              </div>
            ) : null}

            <div className="grid content-start gap-3 rounded-xl border border-line p-4 md:col-span-2">
              <p className="font-semibold text-ink-950">After paying, tell us</p>
              {ps.paymentInstructions ? <p className="text-sm text-ink-600">{ps.paymentInstructions}</p> : null}
              {ps.bank ? (
                <Field label="How did you pay?">
                  <Select value={paidBy} onChange={(e) => { setPaidBy(e.target.value); setForm({ ...form, transactionReference: '' }) }}>
                    <option value="UPI">UPI app</option>
                    <option value="ONLINE">Bank transfer</option>
                  </Select>
                </Field>
              ) : null}
              <div className="grid gap-1.5">
                <p className="text-[13px] font-semibold text-ink-800">Payment photo <span className="font-normal text-ink-600">(optional)</span></p>
                <UpiPhoto key={`${form.rentDueId}-${paidBy}-${round}`} label="Add payment photo" read={paidBy === 'UPI'} expected={remaining} onFile={setPhoto} onRead={(r) => { if (r.utr) setForm((f) => ({ ...f, transactionReference: r.utr })) }} />
                <p className="text-xs text-ink-600">A screenshot helps the owner check faster. You can send your payment without it.</p>
              </div>
              <Field label={paidBy === 'UPI' ? 'The 12 digit UPI reference number (UTR)' : 'The reference number (UTR) of your transfer'} required>
                <Input
                  value={form.transactionReference}
                  inputMode={paidBy === 'UPI' ? 'numeric' : 'text'}
                  maxLength={paidBy === 'UPI' ? 12 : 22}
                  placeholder={paidBy === 'UPI' ? '12 digits' : '8 to 22 letters and digits'}
                  onChange={(e) => setForm({ ...form, transactionReference: paidBy === 'UPI' ? e.target.value.replace(/\D/g, '').slice(0, 12) : e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 22) })}
                />
              </Field>
              <p className="-mt-1 text-xs text-ink-600">Find it in your payment or bank app. The owner checks it against the bank and your rent is marked paid.</p>
              <div><Button variant="secondary" loading={submit.isPending} disabled={paidBy === 'UPI' ? form.transactionReference.length !== 12 : form.transactionReference.length < 8} onClick={() => submit.mutate()}>I have paid</Button></div>
            </div>
          </div>
        ) : null}
      </Card>

      <DataTable
        rows={Array.isArray(rows) ? rows : []}
        emptyTitle="No payment history"
        columns={[
          { key: 'amount', header: 'Amount', render: (p) => formatINR(p.amount) },
          { key: 'method', header: 'Method', render: (p) => (p.method === 'ONLINE' ? 'Bank transfer' : p.method) },
          { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          { key: 'paymentDate', header: 'Date', render: (p) => formatDate(p.paymentDate) },
          {
            key: 'photo', header: 'Photo',
            render: (p) => (
              p.hasProof ? <a href={paymentApi.proofUrl(p._id)} target="_blank" rel="noreferrer" className="text-sm text-brand hover:underline">View</a>
                : p.status === 'PENDING' ? (
                  <label className="cursor-pointer text-sm text-brand hover:underline">
                    Add (optional)
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={addPhoto.isPending} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) addPhoto.mutate({ id: p._id, file }) }} />
                  </label>
                ) : <span className="text-sm text-ink-500">—</span>
            ),
          },
          { key: 'receipt', header: '', render: (p) => (p.status === 'VERIFIED' ? <Link to={`/tenant/receipts/${p._id}`} className="text-sm text-brand hover:underline">Receipt</Link> : null) },
        ]}
      />
    </div>
  )
}

export function TenantComplaintsPage() {
  const query = useQuery({ queryKey: ['complaints'], queryFn: () => complaintApi.list() })
  const [form, setForm] = useState({ title: '', description: '', category: 'MAINTENANCE', priority: 'MEDIUM' })
  const create = useMutation({
    mutationFn: () => complaintApi.create(form),
    onSuccess: () => { toast.success('Complaint submitted.'); query.refetch() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div>
      <PageHeader title="Complaints" />
      <Card className="mb-6 grid gap-3 p-6">
        <Field label="Title"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <Field label="Description"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <Field label="Category">
          <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {['ELECTRICAL','PLUMBING','CLEANING','FURNITURE','AC','WIFI','SECURITY','MAINTENANCE','OTHER'].map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Button onClick={() => create.mutate()} loading={create.isPending}>Submit</Button>
      </Card>
      <DataTable
        rows={query.data || []}
        emptyTitle="No complaints"
        columns={[
          { key: 'title', header: 'Title' },
          { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
          { key: 'createdAt', header: 'Created', render: (c) => formatDate(c.createdAt) },
        ]}
      />
    </div>
  )
}

export function TenantAnnouncementsPage() {
  const query = useQuery({ queryKey: ['announcements'], queryFn: () => announcementApi.list() })
  return (
    <div>
      <PageHeader title="Announcements" />
      <div className="grid gap-3">
        {asArray(query.data).map((a) => (
          <Card key={a._id} className="p-5">
            <div className="flex justify-between gap-2">
              <h2 className="font-medium">{a.title}</h2>
              <StatusBadge status={a.priority} />
            </div>
            <p className="mt-2 text-sm text-ink-600">{a.message}</p>
          </Card>
        ))}
        {!query.data?.length ? <Card className="p-10 text-center text-sm text-ink-400">No announcements.</Card> : null}
      </div>
    </div>
  )
}

export function TenantNotificationsPage() {
  const query = useQuery({ queryKey: ['notifications'], queryFn: () => notificationApi.list() })
  const items = asArray(query.data, 'notifications')
  return (
    <div>
      <PageHeader title="Notifications" />
      <div className="grid gap-3">
        {items.map((n) => (
          <Card key={n._id} className="p-4">
            <p className="font-medium">{n.title || n.type}</p>
            <p className="text-sm text-ink-600">{n.message || n.body}</p>
          </Card>
        ))}
      </div>
    </div>
  )
}

export { ProfilePage as TenantProfilePage }
