import { Plus } from 'lucide-react'
import { StepActions, StepProgress } from '../../components/ui/Steps'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { expenseApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, FilterPills, Input, PageHeader, Select, StatCard, TableSkeleton, Tabs, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { ExpenseSummary } from '../../components/money/ExpenseSummary'
import { ExpenseBreakdown } from '../../components/money/ExpenseBreakdown'
import { BillPicker, ExpenseBills } from '../../components/money/Bills'
import { SalaryFor, useSalaryInPayroll, useSalaryPeople } from '../../components/money/SalaryFor'
import { SpentBy, usePayers } from '../../components/money/SpentBy'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { asArray } from '../../utils/collections'
import { formatDate, formatDateTime, formatINR, nameOf, toInputDate } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { ALL_EXPENSE_CATEGORIES, categoryLabel, EXPENSE_CATEGORIES, isOnline, MONEY_METHODS, payerName, person, words } from '../../utils/expenses'
import { DateInput } from '../../components/ui/DateInput'
import { useKept } from '../../utils/useKept'

const message = (error) => error.errors?.[0]?.message || error.message

// A month of expenses, one block per day with that day's total.
function DailyExpenses({ propertyId, category, payer }) {
  const [opened, setOpened] = useState(null)
  const [month, setMonth] = useState(todayIndia().slice(0, 7))
  const filters = { ...(propertyId ? { propertyId } : {}), ...(category ? { category } : {}), ...(payer ? { payer } : {}) }
  const params = { month, ...filters }
  const openDay = (day) => setOpened({ title: `Spent on ${formatDate(day)}`, params: { from: day, to: day, ...filters } })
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
            <StatCard label="Spent today" value={formatINR(data.today.total)} hint={`${data.today.count} ${data.today.count === 1 ? 'entry' : 'entries'} · ${formatDate(data.today.date)}`} onClick={() => openDay(data.today.date)} />
            <StatCard label={`Spent in ${monthLabel(month)}`} value={formatINR(data.total)} hint={`${data.count} ${data.count === 1 ? 'entry' : 'entries'} · tap to see them`} onClick={() => setOpened({ title: `Spent in ${monthLabel(month)}`, params })} />
          </div>
          {data.byCategory.length ? <div className="flex flex-wrap gap-2">{data.byCategory.map((c) => <button key={c.category} type="button" className="pressable min-h-11 rounded-full border border-line bg-card px-3.5 text-[13px] font-semibold text-ink-700 hover:border-brand" onClick={() => setOpened({ title: `${words(c.category)} in ${monthLabel(month)}`, params: { ...params, category: c.category } })}>{words(c.category)} {formatINR(c.total)}</button>)}</div> : null}
          {data.days.map((day) => (
            <Card key={day.date} className="p-4">
              <h2 className="border-b border-line">
                <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 text-left font-semibold text-ink-950 hover:text-brand" aria-label={`${formatDate(day.date)}, ${formatINR(day.total)}. See what is in it`} onClick={() => openDay(day.date)}>
                  <span>{formatDate(day.date)}</span><span className="tabular">{formatINR(day.total)}</span>
                </button>
              </h2>
              <ul className="divide-y divide-line">
                {day.items.map((e) => (
                  <li key={e._id}>
                    <Link to={`/expenses/${e._id}`} className="flex items-start justify-between gap-3 py-2.5 text-sm hover:text-brand">
                      <span className="min-w-0 break-words">
                        {categoryLabel(e)}{e.description ? ` · ${e.description}` : ''}
                        <span className="block text-xs text-ink-500">{nameOf(e.property)}{e.paidTo ? ` · Paid to ${e.paidTo}` : ''} · {words(e.paymentMethod)}</span>
                        <span className="block text-xs text-ink-500">Paid by {payerName(e)}{e.transactionNumber ? ` · No. ${e.transactionNumber}` : ''}</span>
                        <span className="block text-xs text-ink-500">Added by {person(e.recordedBy?.name, e.recordedBy?.role)}{e.updatedBy ? ` · Changed by ${person(e.updatedBy.name, e.updatedBy.role)}` : ''}</span>
                      </span>
                      <span className="tabular flex shrink-0 flex-col items-end gap-1">{formatINR(e.amount)}{e.noBill ? <Badge tone="warning">No bill</Badge> : null}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
          {!data.days.length ? <EmptyState title="No expenses in this month" description={category || payer ? 'Nothing matches what is chosen above.' : 'Press “Record expense” to add the first one.'} /> : null}
        </>
      ) : null}
      <ExpenseBreakdown opened={opened} onClose={() => setOpened(null)} />
    </div>
  )
}

export function ExpenseListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [category, setCategory] = useKept('category', '')
  const [payer, setPayer] = useKept('payer', '')
  const [view, setView] = useKept('view', 'DAILY')
  const payers = useQuery({ queryKey: ['expense-payers-used', propertyId], queryFn: () => expenseApi.payersUsed(propertyId ? { propertyId } : {}) })
  const payerChoices = asArray(payers.data?.payers)
  const query = useQuery({
    enabled: view === 'ALL',
    queryKey: ['expenses', { propertyId, category, payer }],
    queryFn: () => expenseApi.list({ ...(propertyId ? { propertyId } : {}), ...(category ? { category } : {}), ...(payer ? { payer } : {}) }),
  })
  return (
    <div>
      <PageHeader
        title="Expenses"
        actions={can(user, PERMISSIONS.ADD_EXPENSES) ? <Link to="/expenses/new"><Button><Plus size={16} aria-hidden="true" /> Record expense</Button></Link> : null}
      />
      <div className="mb-4"><Tabs value={view} onChange={setView} tabs={[{ id: 'DAILY', label: 'Day by day' }, { id: 'SUMMARY', label: 'Summary' }, { id: 'ALL', label: 'All entries' }]} /></div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-lg">
        <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {ALL_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{words(c)}</option>)}
        </Select>
        <Select aria-label="Who paid" value={payer} onChange={(e) => setPayer(e.target.value)}>
          <option value="">All payers</option>
          {payer && !payerChoices.some((p) => p.id === payer) ? <option value={payer}>Chosen person</option> : null}
          {payerChoices.map((p) => <option key={p.id} value={p.id}>{p.id === 'online' ? `Online: ${p.name}` : p.name || 'Not written'}</option>)}
        </Select>
      </div>
      {view === 'DAILY' ? <DailyExpenses propertyId={propertyId} category={category} payer={payer} /> : null}
      {view === 'SUMMARY' ? <ExpenseSummary propertyId={propertyId} category={category} payer={payer} /> : null}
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
          { key: 'payer', header: 'Paid by', render: (e) => payerName(e) },
          { key: 'recordedBy', header: 'Added by', render: (e) => person(e.recordedBy?.name, e.recordedBy?.role) },
          { key: 'expenseDate', header: 'Date', render: (e) => formatDate(e.expenseDate) },
          { key: 'status', header: 'Status', render: (e) => (e.status === 'VOIDED' ? <Badge tone="danger">Cancelled</Badge> : e.noBill ? <Badge tone="warning">No bill</Badge> : <Badge tone="success">Saved</Badge>) },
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
  // An employee's page opens this with ?property=…&salary=… to pay someone who left.
  const [asked] = useSearchParams()
  // "Record the expense" on a bank line brings its amount, day and transaction number along.
  const bank = useLocation().state?.bank
  const [form, setForm] = useState(() => ({
    propertyId: (!expense && asked.get('property')) || '',
    category: expense?.category || (asked.get('salary') ? 'SALARY' : 'MAINTENANCE'),
    salaryEmployee: expense?.salaryOf?.employee || (!expense && asked.get('salary')) || '',
    salaryMonth: expense?.salaryOf?.month || '',
    otherType: expense?.otherType || '',
    amount: expense ? String(expense.amount) : bank ? String(bank.amount) : '',
    paymentMethod: expense?.paymentMethod || 'UPI',
    expenseDate: toInputDate(expense?.expenseDate || bank?.day || new Date()),
    spentBy: expense && !['none', 'online'].includes(expense.payerKey) ? expense.payerKey : '',
    transactionNumber: expense?.transactionNumber || bank?.ref || '',
    paidTo: expense?.paidTo || '',
    description: expense?.description || '',
  }))
  const [bill, setBill] = useState(null)
  const effectivePropertyId = form.propertyId || autoPropertyId
  const payers = usePayers(expense ? expense.property?._id || expense.property : effectivePropertyId)
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  // Money that came from Payroll or Salary advances keeps its person and month.
  const fromPayroll = ['PAYROLL', 'ADVANCE'].includes(expense?.salaryOf?.source)
  const isSalary = form.category === 'SALARY'
  const asksSalary = isSalary && !fromPayroll
  const homeId = expense ? expense.property?._id || expense.property : effectivePropertyId
  const salaryPeople = useSalaryPeople(homeId, asksSalary)
  const salaryName = [...(salaryPeople.data?.working || []), ...(salaryPeople.data?.left || [])].find((p) => p._id === form.salaryEmployee)?.name
  const sameSalary = expense?.salaryOf && String(expense.salaryOf.employee) === form.salaryEmployee && expense.salaryOf.month === form.salaryMonth
  const inPayroll = useSalaryInPayroll(form.salaryEmployee, form.salaryMonth, asksSalary && !sameSalary).data
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: async () => {
      const { propertyId: _ignored, ...fields } = { ...form, amount: Number(form.amount), otherType: form.category === 'OTHER' ? form.otherType.trim() : null, transactionNumber: form.paymentMethod === 'CASH' ? null : form.transactionNumber.trim() || null }
      // Online money has one set name; "online" only asks for it on an old entry that has none.
      fields.spentBy = isOnline(form.paymentMethod) ? (expense && form.spentBy === 'online' ? 'online' : null) : form.spentBy && form.spentBy !== 'online' ? form.spentBy : null
      if (!asksSalary) { delete fields.salaryEmployee; delete fields.salaryMonth } else {
        fields.salaryEmployee = fields.salaryEmployee || null
        fields.salaryMonth = fields.salaryMonth || null
        if (fields.salaryEmployee) delete fields.paidTo
      }
      if (expense) return expenseApi.update(expense._id, fields)
      const saved = await expenseApi.create({ propertyId: effectivePropertyId, ...fields })
      // The expense is saved either way: a bill that does not go through is added later from its page.
      if (bill) await expenseApi.addBill(saved._id, bill).catch((e) => toast.error(`The expense is saved, but the bill was not added: ${e.message} Add it on this page.`))
      return saved
    },
    onSuccess: (saved) => {
      toast.success(expense ? 'Changes saved.' : 'Expense recorded successfully.')
      qc.invalidateQueries({ queryKey: ['expense', saved._id] })
      qc.invalidateQueries({ queryKey: ['expenses'] })
      qc.invalidateQueries({ queryKey: ['expense-summary'] })
      qc.invalidateQueries({ queryKey: ['expense-payers-used'] })
      if (isSalary) for (const key of ['salary-people', 'payroll', 'employee', 'employees']) qc.invalidateQueries({ queryKey: [key] })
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
    // An older salary that names nobody may stay so.
    if (asksSalary && !(expense?.category === 'SALARY' && !expense.salaryOf && !form.salaryEmployee && !form.salaryMonth)) {
      if (!form.salaryEmployee) return 'Choose whose salary this is.'
      if (!form.salaryMonth) return 'Choose the month this salary is for.'
      if (inPayroll) return 'This salary is in Payroll. Pay it there, so it is not paid twice.'
    }
    if (form.category === 'OTHER' && !form.otherType.trim()) return 'Say what type of expense this is.'
    return ''
  }
  // An old cash entry that names nobody may stay so.
  const wasUnwritten = expense?.payerKey === 'none' && expense.paymentMethod === 'CASH'
  const checkHow = () => (form.paymentMethod === 'CASH' && (!form.spentBy || form.spentBy === 'online') && !wasUnwritten ? 'Choose who spent the cash.' : '')
  const submit = (e) => {
    e.preventDefault()
    setError('')
    const problem = checkWhat()
    if (problem) {
      if (stepped) setStep(1)
      return setError(problem)
    }
    if (!stepped || step >= 2) {
      const missing = checkHow()
      if (missing) {
        toast.error(missing) // The message under a long form can be out of sight.
        return setError(missing)
      }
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
                <Select value={effectivePropertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value, spentBy: '', salaryEmployee: '' })}>
                  <option value="">Select property…</option>
                  {propertyList.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </Select>
              </Field>
            )}
            {fromPayroll ? <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-700">{expense.salaryOf.source === 'ADVANCE' ? 'Salary advance' : 'Salary'} of <strong className="text-ink-950">{expense.salaryOf.name}</strong>, {monthLabel(expense.salaryOf.month)}. The person, month and amount come from {expense.salaryOf.source === 'ADVANCE' ? 'Salary advances' : 'Payroll'}.</p> : <Field label="Category">
              <FilterPills label="Expense category" options={categoryOptions} value={form.category} onChange={(v) => setForm({ ...form, category: v })} />
            </Field>}
            {asksSalary ? <SalaryFor propertyId={homeId} employeeId={form.salaryEmployee} month={form.salaryMonth} inPayroll={inPayroll} onChange={(change) => setForm((f) => ({ ...f, ...change }))} /> : null}
            {form.category === 'OTHER' ? <Field label="What type" required hint="For example: pooja items, pest control."><Input maxLength={60} value={form.otherType} onChange={set('otherType')} required /></Field> : null}
            <Field label="Amount (₹)" required><Input type="number" min="1" step="any" inputMode="decimal" placeholder="0" value={form.amount} onChange={set('amount')} /></Field>
          </> : null}
          {showHow ? <>
            <Field label="How was it paid">
              <FilterPills label="Payment method" options={methodOptions} value={form.paymentMethod} onChange={(v) => setForm({ ...form, paymentMethod: v })} />
            </Field>
            <SpentBy propertyId={expense ? expense.property?._id || expense.property : effectivePropertyId} method={form.paymentMethod} value={form.spentBy} before={expense} onChange={(spentBy) => setForm({ ...form, spentBy })} />
            {isOnline(form.paymentMethod) ? <Field label="Transaction number" hint="UTR or reference number. You can save without it."><Input maxLength={60} autoComplete="off" value={form.transactionNumber} onChange={set('transactionNumber')} /></Field> : null}
            <Field label="Date" hint="Money already spent: today or an earlier day."><DateInput value={form.expenseDate} max={todayIndia()} onChange={set('expenseDate')} /></Field>
            {asksSalary && form.salaryEmployee ? null : <Field label="Paid to / where" hint="Shop, person or place. For example: Sharma Electricals, Kitchen, Room 101."><Input maxLength={120} value={form.paidTo} onChange={set('paidTo')} /></Field>}
            <Field label="What was it for"><Textarea maxLength={500} placeholder="Short note about this expense…" value={form.description} onChange={set('description')} /></Field>
            {!expense ? (
              <div className="grid gap-2">
                <p className="text-sm font-medium text-ink-800">Photo or PDF of the bill</p>
                {bill ? <p className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 text-sm text-ink-950"><span className="min-w-0 truncate">{bill.name || 'Photo of the bill'}</span><button type="button" className="min-h-11 shrink-0 font-semibold text-danger" onClick={() => setBill(null)}>Take off</button></p> : <BillPicker onPick={setBill} />}
                <p className="text-xs text-ink-600">You can save without it and add it later.{form.category !== 'SALARY' && Number(form.amount) >= 500 ? ' From ₹500, an expense without a bill is marked “No bill”.' : ''}</p>
              </div>
            ) : null}
          </> : null}
          {showCheck ? (
            <dl className="divide-y divide-line text-sm">
              {[
                ['Property', propertyName], ['Category', form.category === 'OTHER' ? form.otherType : words(form.category)],
                ...(isSalary ? [['Salary of', salaryName], ['Month', form.salaryMonth ? monthLabel(form.salaryMonth) : '']] : []),
                ['Amount', formatINR(Number(form.amount || 0))], ['How', words(form.paymentMethod)],
                [isOnline(form.paymentMethod) ? 'Money from' : 'Who paid', (isOnline(form.paymentMethod) ? payers.data?.online : payers.data?.people.find((p) => p.id === form.spentBy)?.name) || 'Not written'],
                ...(isOnline(form.paymentMethod) ? [['Transaction number', form.transactionNumber]] : []), ['Bill', bill ? 'Added' : 'Not added'], ['Date', formatDate(form.expenseDate)],
                ...(isSalary ? [] : [['Paid to', form.paidTo]]), ['Note', form.description],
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

const FIELD_WORDS = { salaryOf: 'Whose salary', otherType: 'What type', category: 'Category', amount: 'Amount', paymentMethod: 'How it was paid', expenseDate: 'Date', description: 'What it was for', paidTo: 'Paid to / where', receiptUrl: 'Receipt link', paidBy: 'Who paid', transactionNumber: 'Transaction number', bill: 'Bill' }
const shown = (field, value) => {
  if (field === 'bill') return value ? 'added' : 'none'
  if (value === null || value === undefined || value === '') return field === 'paidBy' ? 'not written' : 'empty'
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
      toast.success('Expense cancelled.')
      setVoidOpen(false)
      qc.invalidateQueries({ queryKey: ['expense', expenseId] })
      qc.invalidateQueries({ queryKey: ['expenses'] })
      qc.invalidateQueries({ queryKey: ['expense-summary'] })
      if (e.category === 'SALARY') for (const key of ['salary-people', 'payroll', 'payroll-due', 'employee', 'employees', 'adjustments']) qc.invalidateQueries({ queryKey: [key] })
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
            {can(user, PERMISSIONS.REMOVE_EXPENSES) ? <Button variant="danger" onClick={() => setVoidOpen(true)}>Cancel entry</Button> : null}
          </>
        ) : null}
      />
      <Card className="p-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="font-display text-3xl text-ink-950">{formatINR(e.amount)}</p>
          {active ? (e.noBill ? <Badge tone="warning">No bill</Badge> : null) : <Badge tone="danger">Cancelled</Badge>}
        </div>
        <dl>
          <Row label="Property">{nameOf(e.property)}</Row>
          <Row label="Paid to / where">{e.paidTo || '—'}</Row>
          <Row label="Category">{words(e.category)}</Row>
          {e.salaryOf ? <Row label={e.salaryOf.source === 'ADVANCE' ? 'Advance of' : 'Salary of'}>{e.salaryOf.name}, {monthLabel(e.salaryOf.month)}</Row> : null}
          {e.category === 'OTHER' ? <Row label="What type">{e.otherType || '—'}</Row> : null}
          <Row label="What it was for">{e.description || '—'}</Row>
          <Row label="How">{words(e.paymentMethod)}</Row>
          <Row label={isOnline(e.paymentMethod) ? 'Money from' : 'Who paid'}>{payerName(e)}</Row>
          {e.paymentMethod !== 'CASH' ? <Row label="Transaction no.">{e.transactionNumber || 'Not written'}</Row> : null}
          <Row label="Date">{formatDate(e.expenseDate)}</Row>
          <Row label="Added by">{person(e.recordedBy?.name, e.recordedBy?.role)}<span className="block text-xs text-ink-500">{formatDateTime(e.createdAt)}</span></Row>
          {e.status === 'VOIDED' ? <Row label="Cancelled by">{person(e.voidedBy?.name, e.voidedBy?.role)}<span className="block text-xs text-ink-500">{formatDateTime(e.voidedAt)} · {e.voidReason}</span></Row> : null}
        </dl>
      </Card>
      <Card className="p-6">
        <h2 className="mb-3 font-semibold text-ink-950">Bill</h2>
        <ExpenseBills expense={e} mayChange={active && (can(user, PERMISSIONS.EDIT_EXPENSES) || (can(user, PERMISSIONS.ADD_EXPENSES) && String(e.recordedBy?._id) === String(user?._id || user?.id)))} />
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
      <Modal open={voidOpen} title="Cancel this expense?" onClose={() => setVoidOpen(false)} footer={
        <>
          <Button variant="secondary" onClick={() => setVoidOpen(false)}>Keep it</Button>
          <Button variant="danger" loading={voidExp.isPending} disabled={!reason.trim()} onClick={() => voidExp.mutate()}>Cancel entry</Button>
        </>
      }>
        <p className="mb-3 text-sm text-ink-600">It stays in the list with your reason and is no longer counted.</p>
        <Field label="Reason" required><Textarea value={reason} onChange={(ev) => setReason(ev.target.value)} /></Field>
      </Modal>
    </div>
  )
}
