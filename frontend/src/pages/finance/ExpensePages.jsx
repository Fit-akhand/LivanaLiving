import { Plus } from 'lucide-react'
import { StepActions, StepProgress } from '../../components/ui/Steps'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { expenseApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, FilterPills, Input, PageHeader, Select, StatCard, StatusBadge, TableSkeleton, Tabs, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { ExpenseSummary } from '../../components/money/ExpenseSummary'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { asArray } from '../../utils/collections'
import { formatDate, formatDateTime, formatINR, nameOf, toInputDate } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { ALL_EXPENSE_CATEGORIES, categoryLabel, EXPENSE_CATEGORIES, MONEY_METHODS, person, words } from '../../utils/expenses'
import { DateInput } from '../../components/ui/DateInput'
import { useKept } from '../../utils/useKept'

const message = (error) => error.errors?.[0]?.message || error.message

// A month of expenses, one block per day with that day's total.
function DailyExpenses({ propertyId, category }) {
  const [month, setMonth] = useState(todayIndia().slice(0, 7))
  const params = { month, ...(propertyId ? { propertyId } : {}), ...(category ? { category } : {}) }
  const query = useQuery({ queryKey: ['expense-summary', params], queryFn: () => expenseApi.summary(params), placeholderData: (previous) => previous })
  const data = query.data

  return (
    <div className="grid gap-4">
      <div className="max-w-xs"><Field label="Month"><Input type="month" value={month} max={todayIndia().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field></div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {data?.days ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="Spent today" value={formatINR(data.today.total)} hint={`${data.today.count} ${data.today.count === 1 ? 'entry' : 'entries'} · ${formatDate(data.today.date)}`} />
            <StatCard label={`Spent in ${monthLabel(month)}`} value={formatINR(data.total)} hint={`${data.count} ${data.count === 1 ? 'entry' : 'entries'}`} />
          </div>
          {data.byCategory.length ? <div className="flex flex-wrap gap-2">{data.byCategory.map((c) => <Badge key={c.category}>{words(c.category)} {formatINR(c.total)}</Badge>)}</div> : null}
          {data.days.map((day) => (
            <Card key={day.date} className="p-4">
              <div className="flex items-center justify-between gap-3 border-b border-line pb-2">
                <h2 className="font-semibold text-ink-950">{formatDate(day.date)}</h2>
                <p className="font-semibold text-ink-950">{formatINR(day.total)}</p>
              </div>
              <ul className="divide-y divide-line">
                {day.items.map((e) => (
                  <li key={e._id}>
                    <Link to={`/expenses/${e._id}`} className="flex items-start justify-between gap-3 py-2.5 text-sm hover:text-brand">
                      <span className="min-w-0 break-words">
                        {categoryLabel(e)}{e.description ? ` · ${e.description}` : ''}
                        <span className="block text-xs text-ink-500">{nameOf(e.property)}{e.paidTo ? ` · Paid to ${e.paidTo}` : ''} · {words(e.paymentMethod)}</span>
                        <span className="block text-xs text-ink-500">Added by {person(e.recordedBy?.name, e.recordedBy?.role)}{e.updatedBy ? ` · Changed by ${person(e.updatedBy.name, e.updatedBy.role)}` : ''}</span>
                      </span>
                      <span className="shrink-0">{formatINR(e.amount)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
          {!data.days.length ? <EmptyState title="No expenses in this month" description="Press “Record expense” to add the first one." /> : null}
        </>
      ) : null}
    </div>
  )
}

export function ExpenseListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [category, setCategory] = useKept('category', '')
  const [view, setView] = useKept('view', 'DAILY')
  const query = useQuery({
    enabled: view === 'ALL',
    queryKey: ['expenses', { propertyId, category }],
    queryFn: () => expenseApi.list({ ...(propertyId ? { propertyId } : {}), ...(category ? { category } : {}) }),
  })
  return (
    <div>
      <PageHeader
        title="Expenses"
        actions={can(user, PERMISSIONS.ADD_EXPENSES) ? <Link to="/expenses/new"><Button><Plus size={16} aria-hidden="true" /> Record expense</Button></Link> : null}
      />
      <div className="mb-4"><Tabs value={view} onChange={setView} tabs={[{ id: 'DAILY', label: 'Day by day' }, { id: 'SUMMARY', label: 'Summary' }, { id: 'ALL', label: 'All entries' }]} /></div>
      <Select className="mb-4 max-w-xs" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">All categories</option>
        {ALL_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{words(c)}</option>)}
      </Select>
      {view === 'DAILY' ? <DailyExpenses propertyId={propertyId} category={category} /> : null}
      {view === 'SUMMARY' ? <ExpenseSummary propertyId={propertyId} category={category} /> : null}
      {view === 'ALL' ? <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={query.data || []}
        rowTo={(e) => `/expenses/${e._id}`}
        emptyTitle="No expenses"
        columns={[
          { key: 'amount', header: 'Amount', render: (e) => formatINR(e.amount) },
          { key: 'category', header: 'Category', render: (e) => categoryLabel(e) },
          { key: 'property', header: 'Property', render: (e) => nameOf(e.property) },
          { key: 'paidTo', header: 'Paid to', render: (e) => e.paidTo || '—' },
          { key: 'recordedBy', header: 'Added by', render: (e) => person(e.recordedBy?.name, e.recordedBy?.role) },
          { key: 'expenseDate', header: 'Date', render: (e) => formatDate(e.expenseDate) },
          { key: 'status', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
        ]}
      /> : null}
    </div>
  )
}

// New expense, or a change to one (/expenses/:expenseId/edit).
export function ExpenseFormPage() {
  const { expenseId } = useParams()
  const user = useAuthStore((s) => s.user)
  const existing = useQuery({ queryKey: ['expense', expenseId], queryFn: () => expenseApi.get(expenseId), enabled: Boolean(expenseId) })

  if (!expenseId) return <ExpenseForm />
  if (!can(user, PERMISSIONS.EDIT_EXPENSES)) return <ErrorState message="You do not have permission to change expenses." />
  if (existing.isError) return <ErrorState message={existing.error.message} onRetry={existing.refetch} />
  if (!existing.data) return <TableSkeleton rows={4} />
  return <ExpenseForm key={existing.data._id} expense={existing.data} />
}

function ExpenseForm({ expense }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list, enabled: !expense })
  const propertyList = asArray(properties.data)
  const autoPropertyId = currentPropertyId || (propertyList.length === 1 ? propertyList[0]._id : '')
  const [form, setForm] = useState(() => ({
    propertyId: '',
    category: expense?.category || 'MAINTENANCE',
    otherType: expense?.otherType || '',
    amount: expense ? String(expense.amount) : '',
    paymentMethod: expense?.paymentMethod || 'UPI',
    expenseDate: toInputDate(expense?.expenseDate || new Date()),
    paidTo: expense?.paidTo || '',
    description: expense?.description || '',
  }))
  const effectivePropertyId = form.propertyId || autoPropertyId
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: () => {
      const { propertyId: _ignored, ...fields } = { ...form, amount: Number(form.amount), otherType: form.category === 'OTHER' ? form.otherType.trim() : null }
      return expense ? expenseApi.update(expense._id, fields) : expenseApi.create({ propertyId: effectivePropertyId, ...fields })
    },
    onSuccess: (saved) => {
      toast.success(expense ? 'Changes saved.' : 'Expense recorded successfully.')
      qc.invalidateQueries({ queryKey: ['expense', saved._id] })
      qc.invalidateQueries({ queryKey: ['expenses'] })
      qc.invalidateQueries({ queryKey: ['expense-summary'] })
      navigate(`/expenses/${saved._id}`)
    },
    onError: (e) => setError(message(e)),
  })
  // A new expense is taken in steps: what it was, how and when, then a last check. A change is one page.
  const stepNames = ['What was it', 'How and when', 'Last check']
  const [step, setStep] = useState(1)
  const stepped = !expense
  const checkWhat = () => {
    if (!expense && !effectivePropertyId) return 'Choose the property.'
    if (!(Number(form.amount) > 0)) return 'Enter the amount.'
    if (form.category === 'OTHER' && !form.otherType.trim()) return 'Say what type of expense this is.'
    return ''
  }
  const submit = (e) => {
    e.preventDefault()
    setError('')
    const problem = checkWhat()
    if (problem) {
      if (stepped) setStep(1)
      return setError(problem)
    }
    if (stepped && step < stepNames.length) {
      setStep(step + 1)
      return window.scrollTo({ top: 0 })
    }
    return mutation.mutate()
  }
  const showWhat = !stepped || step === 1
  const showHow = !stepped || step === 2
  const showCheck = stepped && step === 3
  const propertyName = propertyList.find((p) => p._id === effectivePropertyId)?.name
  const categoryOptions = [...EXPENSE_CATEGORIES, ...(expense && !EXPENSE_CATEGORIES.includes(expense.category) ? [expense.category] : [])].map((c) => ({ value: c, label: words(c) }))
  const methodOptions = MONEY_METHODS.map((m) => ({ value: m, label: words(m) }))
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={expense ? 'Change expense' : 'Record expense'} description={expense ? 'Your name and what you change are saved with the expense.' : 'Your name is saved with the expense.'} />
      <Card className="p-5 sm:p-6">
        <form className="grid gap-4" onSubmit={submit}>
          {stepped ? <StepProgress names={stepNames} step={step} /> : null}
          {showWhat ? <>
            {expense ? <p className="text-sm text-ink-600">Property: <strong className="text-ink-950">{nameOf(expense.property)}</strong></p> : (
              <Field label="Property" required>
                <Select value={effectivePropertyId} onChange={set('propertyId')}>
                  <option value="">Select property…</option>
                  {propertyList.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Category">
              <FilterPills label="Expense category" options={categoryOptions} value={form.category} onChange={(v) => setForm({ ...form, category: v })} />
            </Field>
            {form.category === 'OTHER' ? <Field label="What type" required hint="For example: pooja items, pest control."><Input maxLength={60} value={form.otherType} onChange={set('otherType')} required /></Field> : null}
            <Field label="Amount (₹)" required><Input type="number" min="1" step="any" inputMode="decimal" placeholder="0" value={form.amount} onChange={set('amount')} /></Field>
          </> : null}
          {showHow ? <>
            <Field label="Paid by">
              <FilterPills label="Payment method" options={methodOptions} value={form.paymentMethod} onChange={(v) => setForm({ ...form, paymentMethod: v })} />
            </Field>
            <Field label="Date" hint="Money already spent: today or an earlier day."><DateInput value={form.expenseDate} max={todayIndia()} onChange={set('expenseDate')} /></Field>
            <Field label="Paid to / where" hint="Shop, person or place. For example: Sharma Electricals, Kitchen, Room 101."><Input maxLength={120} value={form.paidTo} onChange={set('paidTo')} /></Field>
            <Field label="What was it for"><Textarea maxLength={500} placeholder="Short note about this expense…" value={form.description} onChange={set('description')} /></Field>
          </> : null}
          {showCheck ? (
            <dl className="divide-y divide-line text-sm">
              {[
                ['Property', propertyName], ['Category', form.category === 'OTHER' ? form.otherType : words(form.category)],
                ['Amount', formatINR(Number(form.amount || 0))], ['Paid by', words(form.paymentMethod)], ['Date', formatDate(form.expenseDate)],
                ['Paid to', form.paidTo], ['Note', form.description],
              ].map(([k, v]) => <div key={k} className="flex justify-between gap-3 py-2"><dt className="text-ink-600">{k}</dt><dd className="text-right font-medium text-ink-950">{v || '-'}</dd></div>)}
            </dl>
          ) : null}
          {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
          {stepped
            ? <StepActions onBack={() => (step === 1 ? navigate(-1) : setStep(step - 1))} last={step === stepNames.length} finalLabel="Save expense" loading={mutation.isPending} />
            : <Button type="submit" size="lg" loading={mutation.isPending}>Save expense</Button>}
        </form>
      </Card>
    </div>
  )
}

const FIELD_WORDS = { otherType: 'What type', category: 'Category', amount: 'Amount', paymentMethod: 'Paid by', expenseDate: 'Date', description: 'What it was for', paidTo: 'Paid to / where', receiptUrl: 'Receipt link' }
const shown = (field, value) => {
  if (value === null || value === undefined || value === '') return 'empty'
  if (field === 'amount') return formatINR(value)
  if (field === 'expenseDate') return formatDate(value)
  if (field === 'category' || field === 'paymentMethod') return words(value)
  return `“${value}”`
}

function Row({ label, children }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-3 border-t border-line py-2 text-sm">
      <dt className="text-ink-500">{label}</dt>
      <dd className="min-w-0 break-words text-ink-950">{children}</dd>
    </div>
  )
}

export function ExpenseDetailPage() {
  const { expenseId } = useParams()
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [voidOpen, setVoidOpen] = useState(false)
  const query = useQuery({ queryKey: ['expense', expenseId], queryFn: () => expenseApi.get(expenseId) })
  const e = query.data
  const voidExp = useMutation({
    mutationFn: () => expenseApi.void(expenseId, { reason }),
    onSuccess: () => {
      toast.success('Expense voided.')
      setVoidOpen(false)
      qc.invalidateQueries({ queryKey: ['expense', expenseId] })
      qc.invalidateQueries({ queryKey: ['expenses'] })
      qc.invalidateQueries({ queryKey: ['expense-summary'] })
    },
    onError: (err) => toast.error(message(err)),
  })

  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  if (!e) return <TableSkeleton rows={4} />
  const active = e.status === 'ACTIVE'

  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader
        title="Expense"
        actions={active ? (
          <>
            {can(user, PERMISSIONS.EDIT_EXPENSES) ? <Link to={`/expenses/${expenseId}/edit`}><Button variant="secondary">Edit</Button></Link> : null}
            {can(user, PERMISSIONS.REMOVE_EXPENSES) ? <Button variant="danger" onClick={() => setVoidOpen(true)}>Void</Button> : null}
          </>
        ) : null}
      />
      <Card className="p-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="font-display text-3xl text-ink-950">{formatINR(e.amount)}</p>
          <StatusBadge status={e.status} />
        </div>
        <dl>
          <Row label="Property">{nameOf(e.property)}</Row>
          <Row label="Paid to / where">{e.paidTo || '—'}</Row>
          <Row label="Category">{words(e.category)}</Row>
          {e.category === 'OTHER' ? <Row label="What type">{e.otherType || '—'}</Row> : null}
          <Row label="What it was for">{e.description || '—'}</Row>
          <Row label="Paid by">{words(e.paymentMethod)}</Row>
          <Row label="Date">{formatDate(e.expenseDate)}</Row>
          <Row label="Added by">{person(e.recordedBy?.name, e.recordedBy?.role)}<span className="block text-xs text-ink-500">{formatDateTime(e.createdAt)}</span></Row>
          {e.status === 'VOIDED' ? <Row label="Voided by">{person(e.voidedBy?.name, e.voidedBy?.role)}<span className="block text-xs text-ink-500">{formatDateTime(e.voidedAt)} · {e.voidReason}</span></Row> : null}
        </dl>
      </Card>
      {e.history?.length ? (
        <Card className="p-6">
          <h2 className="font-semibold text-ink-950">Changes</h2>
          <ol className="mt-1 divide-y divide-line">
            {[...e.history].reverse().map((entry) => (
              <li key={entry.at} className="py-2.5 text-sm">
                <p className="text-ink-950">{person(entry.byName, entry.byRole)}<span className="ml-2 text-xs text-ink-500">{formatDateTime(entry.at)}</span></p>
                {entry.changes.map((c) => <p key={c.field} className="break-words text-ink-600">{FIELD_WORDS[c.field] || c.field}: {shown(c.field, c.from)} → {shown(c.field, c.to)}</p>)}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
      <Modal open={voidOpen} title="Void expense" onClose={() => setVoidOpen(false)} footer={
        <>
          <Button variant="secondary" onClick={() => setVoidOpen(false)}>Cancel</Button>
          <Button variant="danger" loading={voidExp.isPending} onClick={() => voidExp.mutate()}>Void</Button>
        </>
      }>
        <Field label="Reason" required><Textarea value={reason} onChange={(ev) => setReason(ev.target.value)} /></Field>
      </Modal>
    </div>
  )
}
