import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Circle, UserRound } from 'lucide-react'
import { onboardingApi, paymentApi } from '../../services/apis'
import { Badge, Button, Card, ErrorState, PageHeader, Skeleton, StatusBadge } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { METHODS, MoneyFields, moneyBody, noMoney } from '../../components/money/MoneyFields'
import { KycPanel } from '../kyc/KycPanel'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR, nameOf } from '../../utils/format'
import { useSaveKey } from '../../utils/saveKey'
import { todayIndia } from '../../utils/dates'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
const PAY_METHOD = { ...METHODS, ONLINE: 'Bank transfer' }

function CollectModal({ title, start, methods, onSave, onClose, onDone }) {
  const [money, setMoney] = useState(() => ({ ...noMoney(), amount: start || '' }))
  const [saveKey] = useSaveKey()
  const save = useMutation({ mutationFn: () => onSave(moneyBody(money), saveKey), onSuccess: () => { toast.success('Payment recorded.'); onDone(); onClose() }, onError: fail })
  return (
    <Modal open wide title={title} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button type="submit" form="collect" loading={save.isPending} disabled={!moneyBody(money)}>Record</Button></>}>
      <form id="collect" onSubmit={(e) => { e.preventDefault(); save.mutate() }}><MoneyFields value={money} onChange={setMoney} methods={methods} expected={Number(start) || 0} required /></form>
    </Modal>
  )
}

function Money({ data, tenantId, onDone }) {
  const [modal, setModal] = useState(null)
  const { money, can } = data
  const verify = useMutation({ mutationFn: (id) => paymentApi.verify(id), onSuccess: () => { toast.success('Payment verified. Receipt issued.'); onDone() }, onError: fail })
  const held = money.deposit?.amount || 0
  const left = money.agreedDeposit > 0 ? Math.max(0, money.agreedDeposit - held) : 0
  const waiting = (dueId) => money.payments.filter((p) => p.status === 'PENDING' && String(p.rentDue) === String(dueId))

  return (
    <Card className="grid gap-5 p-5" >
      <h2 id="money" className="font-display text-xl text-ink-950">Money</h2>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-4">
        <div>
          <p className="font-semibold text-ink-950">Security deposit: {formatINR(held)}{money.agreedDeposit ? ` of ${formatINR(money.agreedDeposit)}` : ''}</p>
          <p className="text-sm text-ink-600">{left ? `${formatINR(left)} still to collect` : held ? 'Received in full' : 'Not received yet'}</p>
        </div>
        {can.collect && money.deposit?.status !== 'SETTLED' && (left > 0 || !money.agreedDeposit) ? <Button size="sm" onClick={() => setModal({ type: 'deposit' })}>Collect deposit</Button> : null}
        {money.deposit?.receipts?.length ? (
          <ul className="w-full divide-y divide-line text-sm">
            {money.deposit.receipts.map((r) => <li key={r._id} className="flex flex-wrap justify-between gap-2 py-2"><span>{formatINR(r.amount)} · {METHODS[r.method]}{r.reference ? ` · ${r.reference}` : ''}{r.note ? ` · ${r.note}` : ''}</span><span className="text-ink-500">{formatDate(r.receivedOn)} · {r.recordedByName || '—'}</span></li>)}
          </ul>
        ) : null}
      </div>

      {money.dues.map((due) => {
        const pending = waiting(due._id).reduce((t, p) => t + p.amount, 0)
        const open = Math.max(0, due.amount - due.paidAmount - pending)
        return (
          <div key={due._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-4">
            <div>
              <p className="font-semibold text-ink-950">Rent {due.billingMonth}: {formatINR(due.amount)}</p>
              <p className="text-sm text-ink-600">Paid {formatINR(due.paidAmount)}{pending ? ` · ${formatINR(pending)} waiting to be verified` : ''}{open ? ` · ${formatINR(open)} to collect` : ''}</p>
              {due.credits?.map((c) => <p key={c._id} className="text-xs text-success">{formatINR(c.amount)} off · {c.reason}</p>)}
            </div>
            {can.collect && open > 0 ? <Button size="sm" onClick={() => setModal({ type: 'rent', due, open })}>Collect rent</Button> : null}
          </div>
        )
      })}

      <div>
        <h3 className="mb-2 font-semibold text-ink-950">Rent payments</h3>
        {money.payments.length ? (
          <ul className="divide-y divide-line text-sm">
            {money.payments.map((p) => (
              <li key={p._id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div>
                  <p><strong>{formatINR(p.amount)}</strong> · {PAY_METHOD[p.method] || p.method}{p.reference ? ` · ${p.reference}` : ''}{p.notes ? ` · ${p.notes}` : ''}</p>
                  <p className="text-ink-500">{formatDate(p.paymentDate)} · taken by {p.recordedBy || '—'}{p.verifiedBy ? ` · verified by ${p.verifiedBy}` : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={p.status} />
                  {p.status === 'PENDING' && can.verify ? <Button size="sm" variant="secondary" loading={verify.isPending && verify.variables === p._id} onClick={() => verify.mutate(p._id)}>Verify</Button> : null}
                  {p.receiptNumber ? <Link to={`/receipts/${p._id}`} className="text-brand hover:underline">Receipt</Link> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-600">No rent payments yet.</p>}
      </div>

      {modal?.type === 'deposit' ? <CollectModal title="Collect security deposit" start={left || ''} onClose={() => setModal(null)} onDone={onDone} onSave={(body, key) => onboardingApi.collectDeposit(tenantId, body, key)} /> : null}
      {modal?.type === 'rent' ? (
        <CollectModal
          title={`Collect rent for ${modal.due.billingMonth}`}
          start={modal.open}
          methods={['CASH', 'UPI']}
          onClose={() => setModal(null)}
          onDone={onDone}
          onSave={(body, key) => paymentApi.create({ rentDueId: modal.due._id, amount: body.amount, method: body.method, transactionReference: body.reference || null, paymentDate: todayIndia() }, key)}
        />
      ) : null}
    </Card>
  )
}

export function OnboardingPage() {
  const { tenantId } = useParams()
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['onboarding', tenantId], queryFn: () => onboardingApi.get(tenantId) })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['onboarding', tenantId] }); qc.invalidateQueries({ queryKey: ['incomplete'] }) }

  if (query.isLoading) return <Skeleton className="h-96 w-full" />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const data = query.data
  const { tenant, steps, agreement, can } = data
  const required = steps.filter((s) => !s.optional)
  const done = required.filter((s) => s.done).length
  const scrollTo = (id) => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })

  const action = (step) => {
    if (step.done) return null
    if (['ID', 'DETAILS'].includes(step.key)) return <Button size="sm" variant="secondary" onClick={scrollTo('kyc')}>Open</Button>
    if (step.key === 'AGREEMENT') {
      return can.manageDocs ? <Link to={`/tenants/${tenantId}/sign`}><Button size="sm">{agreement?.status === 'TENANT_SIGNED' ? 'Countersign' : 'Sign now'}</Button></Link> : null
    }
    if (['DEPOSIT', 'FIRST_RENT'].includes(step.key) && data.money) return <Button size="sm" variant="secondary" onClick={scrollTo('money')}>{step.waiting ? (can.verify ? 'Verify' : 'View') : 'Collect'}</Button>
    if (step.key === 'APP') return <Link to={`/tenants/${tenantId}`}><Button size="sm" variant="ghost">Invite</Button></Link>
    return null
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-5">
      <PageHeader
        title={`Move-in checklist: ${tenant.name}`}
        description={`${nameOf(tenant.property)} · ${tenant.phone} · moved in ${formatDate(tenant.moveInDate)}${data.movedInBy ? ` by ${data.movedInBy}` : ''}`}
        actions={<Link to={`/tenants/${tenantId}`}><Button variant="secondary"><UserRound size={16} /> Tenant profile</Button></Link>}
      />
      <Card className="p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl text-ink-950">{done} of {required.length} done</h2>
          {done === required.length ? <Badge tone="success">Complete</Badge> : null}
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={required.length}>
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(done / required.length) * 100}%` }} />
        </div>
        <ul className="mt-3 divide-y divide-line">
          {steps.map((step) => (
            <li key={step.key} className="flex items-center justify-between gap-3 py-3">
              <div className="flex items-start gap-3">
                {step.done ? <Check size={20} className="mt-0.5 shrink-0 text-success" aria-label="Done" /> : <Circle size={20} className="mt-0.5 shrink-0 text-ink-300" aria-label="Pending" />}
                <div>
                  <p className="font-medium text-ink-950">{step.label}{step.optional ? <span className="font-normal text-ink-500"> (optional)</span> : null}</p>
                  <p className="text-sm text-ink-600">{step.detail}</p>
                </div>
              </div>
              {action(step)}
            </li>
          ))}
        </ul>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0 flex-1 basis-56"><h2 className="font-display text-xl text-ink-950">Things in the room</h2><p className="text-sm text-ink-600">Bed, fan, key and the rest, with condition and photo. The resident agrees to it.</p></div>
        <Link to={`/tenants/${tenantId}/room-list/in`}><Button variant="secondary">Room list</Button></Link>
      </Card>

      {data.money ? <Money data={data} tenantId={tenantId} onDone={refresh} /> : null}

      <div id="kyc">
        {can.editTenant || can.manageDocs ? <KycPanel tenant={tenant} hideLink /> : <Card className="p-5 text-sm text-ink-600">You are not allowed to change ID and documents. Ask a manager.</Card>}
      </div>
    </div>
  )
}
