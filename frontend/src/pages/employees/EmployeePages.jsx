import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { attendanceApi, employeeApi, payrollApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, ErrorState, Field, Input, PageHeader, Select, TableSkeleton, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { AdvanceFields, advanceBody, advanceReady, emptyAdvance } from '../../components/employees/AdvanceFields'
import { EmployeeDocuments, EmployeePhoto, photoOf } from '../../components/employees/EmployeePapers'
import { Avatar } from '../../components/profile/Avatar'
import { ID_TYPES, payLabel, placesOf, roleOf } from '../../utils/employees'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { daysInMonth, monthLabel, monthOptions, thisMonth, todayIndia, todayText, WEEKDAYS } from '../../utils/dates'
import { downloadCsv } from '../../utils/csv'
import { registerColumns, registerRows } from '../../utils/salaryShare'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { DateInput } from '../../components/ui/DateInput'
import { useKept } from '../../utils/useKept'

const DESIGNATIONS = ['Cook', 'Cleaner', 'Security guard', 'Warden', 'Manager', 'Electrician', 'Plumber', 'Driver', 'Helper']
// Adding employees, salaries and advances: the owner, or a manager the owner allowed (checked per property by the server).
const canPay = (user) => can(user, PERMISSIONS.MANAGE_PAYROLL)

function usePropertyChoice() {
  const current = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [propertyId, setPropertyId] = useState(current || '')
  useEffect(() => {
    if (!propertyId && asArray(properties.data).length) setPropertyId(current || asArray(properties.data)[0]._id)
  }, [properties.data]) // eslint-disable-line react-hooks/exhaustive-deps
  return { properties: asArray(properties.data), propertyId, setPropertyId }
}

// ------------------------------------------------------------------ list

export function EmployeeListPage() {
  const user = useAuthStore((s) => s.user)
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [status, setStatus] = useKept('status', 'ACTIVE')
  const query = useQuery({
    queryKey: ['employees', { current, status }],
    queryFn: () => employeeApi.list({ status, ...(current ? { propertyId: current } : {}) }),
  })
  const showPay = canPay(user)

  return (
    <div>
      <PageHeader
        title="Employees"
        description="Everyone who works for you. Managers are here by themselves; the others do not sign in."
        actions={showPay ? <Link to="/employees/new"><Button><Plus size={16} aria-hidden="true" /> Add employee</Button></Link> : null}
      />
      <div className="mb-4 max-w-xs">
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="ACTIVE">Working</option>
          <option value="LEFT">Left</option>
        </Select>
      </div>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        onRetry={query.refetch}
        rows={asArray(query.data)}
        rowTo={(e) => `/employees/${e._id}`}
        emptyTitle="No employees yet"
        emptyDescription={showPay ? 'Add your first employee to start tracking attendance and salary.' : 'Ask the owner to add employees.'}
        columns={[
          { key: 'name', header: 'Name', render: (e) => <span className="flex items-center gap-3"><Avatar name={e.name} src={photoOf(e)} size={36} /><span className="min-w-0 break-words">{e.name}</span></span> },
          { key: 'designation', header: 'Role', render: roleOf },
          { key: 'property', header: 'Property', render: placesOf },
          ...(showPay ? [{ key: 'salary', header: 'Pay', render: (e) => (e.mayPay ? payLabel(e) : '—') }] : []),
          ...(showPay && status === 'LEFT' ? [{ key: 'owed', header: 'Still to pay', render: (e) => (e.stillToPay == null ? '—' : formatINR(e.stillToPay)) }] : []),
          { key: 'joinDate', header: 'Joined', render: (e) => formatDate(e.joinDate) },
          { key: 'status', header: 'Status', render: (e) => <Badge tone={e.status === 'ACTIVE' ? 'success' : 'neutral'}>{e.status === 'ACTIVE' ? 'Working' : 'Left'}</Badge> },
        ]}
      />
    </div>
  )
}

// ------------------------------------------------------------------ form

const NO_DETAILS = { address: '', dateOfBirth: '', familyName: '', familyPhone: '', familyRelation: '', idType: '', idLast4: '', notes: '' }

export function EmployeeFormPage({ mode }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { properties, propertyId, setPropertyId } = usePropertyChoice()
  const existing = useQuery({ queryKey: ['employee', id], queryFn: () => employeeApi.get(id), enabled: mode === 'edit' })
  const [form, setForm] = useState({ name: '', phone: '', designation: '', payType: 'MONTHLY', salary: '', weeklyOff: '0', joinDate: todayText(), ...NO_DETAILS })
  const [error, setError] = useState('')

  useEffect(() => {
    const e = existing.data
    if (!e) return
    setPropertyId(e.property?._id || e.property)
    setForm({ name: e.name, phone: e.phone || '', designation: e.designation, payType: e.payType, salary: e.salary == null ? '' : String(e.salary), weeklyOff: e.weeklyOff == null ? '' : String(e.weeklyOff), joinDate: e.joinDate,
      address: e.address || '', dateOfBirth: e.dateOfBirth || '', familyName: e.familyContact?.name || '', familyPhone: e.familyContact?.phone || '', familyRelation: e.familyContact?.relation || '',
      idType: e.idType || '', idLast4: e.idLast4 || '', notes: e.notes || '' })
  }, [existing.data?._id]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (ev) => setForm({ ...form, [k]: ev.target.value })
  const editing = mode === 'edit'
  const isManager = Boolean(existing.data?.isManager)
  // Pay is seen and changed only by those who handle salaries there; details by those who keep them.
  const mayPay = !editing || Boolean(existing.data?.mayPay)
  const mayKeep = !editing || Boolean(existing.data?.mayKeep)
  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...(isManager ? {} : { name: form.name, phone: form.phone || null, designation: form.designation }),
        ...(mayPay ? { propertyId, payType: form.payType, salary: form.salary === '' ? null : Number(form.salary), weeklyOff: form.weeklyOff === '' ? null : Number(form.weeklyOff), joinDate: form.joinDate } : {}),
        ...(mayKeep ? {
          address: form.address, dateOfBirth: form.dateOfBirth || null, idType: form.idType || null, idLast4: form.idLast4.trim() || null, notes: form.notes,
          familyContact: { name: form.familyName, phone: form.familyPhone, relation: form.familyRelation },
        } : {}),
      }
      return mode === 'edit' ? employeeApi.update(id, body) : employeeApi.create(body)
    },
    onSuccess: (e) => { qc.setQueryData(['employee', e._id], e); for (const key of ['employees', 'salary-people', 'change-log']) qc.invalidateQueries({ queryKey: [key] }); toast.success(mode === 'edit' ? 'Employee updated.' : 'Employee added.'); navigate(`/employees/${e._id || id}`) },
    onError: (e) => { setError(e.message); toast.error(e.message) },
  })
  if (editing && existing.isError) return <ErrorState message={existing.error.message} onRetry={existing.refetch} />
  if (editing && !existing.data) return <TableSkeleton rows={4} />

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={mode === 'edit' ? 'Edit employee' : 'Add employee'} />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate() }}>
          {editing && mayKeep ? <EmployeePhoto employee={existing.data} /> : null}
          {mayPay ? <Field label={isManager ? 'Property that pays the salary' : 'Property'} required>
            <Select value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field> : null}
          {isManager ? <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-700"><strong className="text-ink-950">{form.name}</strong> · Manager{form.phone ? ` · ${form.phone}` : ''}. The name and phone number are changed in Managers.</p> : <>
          <Field label="Full name" required><Input maxLength={100} value={form.name} onChange={set('name')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone"><Input value={form.phone} onChange={set('phone')} inputMode="tel" /></Field>
            <Field label="Role" required>
              <Input list="designations" value={form.designation} onChange={set('designation')} />
              <datalist id="designations">{DESIGNATIONS.map((d) => <option key={d} value={d} />)}</datalist>
            </Field>
          </div>
          </>}
          {mayPay ? <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Paid">
              <Select value={form.payType} onChange={set('payType')}>
                <option value="MONTHLY">Fixed monthly salary</option>
                <option value="DAILY">Per day worked</option>
              </Select>
            </Field>
            <Field label={form.payType === 'DAILY' ? 'Rate per day (₹)' : 'Monthly salary (₹)'} hint="Leave empty if it is not confirmed yet.">
              <Input type="number" min="0" value={form.salary} onChange={set('salary')} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Weekly off">
              <Select value={form.weeklyOff} onChange={set('weeklyOff')}>
                <option value="">None</option>
                {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </Select>
            </Field>
            <Field label="Joining date" required><DateInput value={form.joinDate} onChange={set('joinDate')} /></Field>
          </div>
          </> : null}
          {mayKeep ? <>
          <h2 className="border-t border-line pt-4 font-semibold text-ink-950">Personal details</h2>
          <Field label="Address"><Textarea rows={2} maxLength={300} value={form.address} onChange={set('address')} /></Field>
          <Field label="Date of birth"><DateInput value={form.dateOfBirth} max={todayIndia()} onChange={set('dateOfBirth')} /></Field>
          <Field label="Family contact"><Input maxLength={100} placeholder="Name" value={form.familyName} onChange={set('familyName')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Their phone"><Input maxLength={20} inputMode="tel" value={form.familyPhone} onChange={set('familyPhone')} /></Field>
            <Field label="Relation"><Input maxLength={40} placeholder="For example: Wife, Brother" value={form.familyRelation} onChange={set('familyRelation')} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ID type">
              <Select value={form.idType} onChange={set('idType')}>
                <option value="">Not given</option>
                {Object.entries(ID_TYPES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </Select>
            </Field>
            <Field label="Last 4 digits only" hint="Never the full number."><Input maxLength={4} autoComplete="off" value={form.idLast4} onChange={set('idLast4')} /></Field>
          </div>
          <Field label="Notes"><Textarea rows={2} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
          <p className="text-xs text-ink-600">{editing ? 'Documents are added on the employee’s page.' : 'The photo and documents are added after saving.'}</p>
          </> : null}
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={save.isPending} disabled={!form.name || !form.designation || !propertyId}>Save</Button>
        </form>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- detail

const STATUS_TONE = { PRESENT: 'bg-success-bg text-success', ABSENT: 'bg-danger-bg text-danger', HALF_DAY: 'bg-warning-bg text-warning', PAID_LEAVE: 'bg-info-bg text-info', WEEKLY_OFF: 'bg-ink-50 text-ink-600' }
const STATUS_SHORT = { PRESENT: 'P', ABSENT: 'A', HALF_DAY: 'H', PAID_LEAVE: 'L', WEEKLY_OFF: 'W' }

export function EmployeeDetailPage() {
  const { id } = useParams()
  const qc = useQueryClient()
  const month = thisMonth()
  const employee = useQuery({ queryKey: ['employee', id], queryFn: () => employeeApi.get(id) })
  // The server says what this person may see and do for this employee.
  const mayPay = Boolean(employee.data?.mayPay)
  const mayKeep = Boolean(employee.data?.mayKeep)
  const records = useQuery({ queryKey: ['attendance-month', id, month], queryFn: () => attendanceApi.month({ employeeId: id, month }) })
  const adjustments = useQuery({ queryKey: ['adjustments', id], queryFn: () => payrollApi.adjustments({ employeeId: id }), enabled: mayPay })
  const [adjOpen, setAdjOpen] = useState(false)
  const [adj, setAdj] = useState(() => ({ type: 'ADVANCE', ...emptyAdvance() }))
  const [leftOpen, setLeftOpen] = useState(false)
  const [leaving, setLeaving] = useState({ leftDate: todayIndia(), owed: '' })

  const addAdj = useMutation({
    mutationFn: () => payrollApi.addAdjustment(adj.type === 'ADVANCE'
      ? advanceBody(adj, id)
      : { employeeId: id, type: adj.type, amount: Number(adj.amount), reason: adj.reason || null, date: adj.date, month: adj.month }),
    onSuccess: () => {
      toast.success(adj.type === 'ADVANCE' ? 'Advance saved and added to expenses.' : 'Entry added.')
      setAdjOpen(false); setAdj({ type: adj.type, ...emptyAdvance() })
      qc.invalidateQueries({ queryKey: ['salary-advances'] }); qc.invalidateQueries({ queryKey: ['payroll'] }); qc.invalidateQueries({ queryKey: ['adjustments', id] }); qc.invalidateQueries({ queryKey: ['expenses'] })
    },
    onError: (e) => toast.error(e.message),
  })
  const removeAdj = useMutation({
    mutationFn: (adjId) => payrollApi.removeAdjustment(adjId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['salary-advances'] }); qc.invalidateQueries({ queryKey: ['payroll'] }); qc.invalidateQueries({ queryKey: ['adjustments', id] }); qc.invalidateQueries({ queryKey: ['expenses'] }) },
    onError: (e) => toast.error(e.message),
  })
  const setStatus = useMutation({
    mutationFn: (status) => employeeApi.setStatus(id, status === 'LEFT' ? { status, leftDate: leaving.leftDate, owedAtLeaving: Math.round(Number(leaving.owed) || 0) } : { status }),
    onSuccess: () => { toast.success('Updated.'); setLeftOpen(false); qc.invalidateQueries({ queryKey: ['salary-people'] }); qc.invalidateQueries({ queryKey: ['employee', id] }); qc.invalidateQueries({ queryKey: ['employees'] }) },
    onError: (e) => toast.error(e.message),
  })

  if (employee.isLoading) return <TableSkeleton rows={4} />
  if (employee.error) return <ErrorState message={employee.error.message} onRetry={employee.refetch} />
  const e = employee.data
  const byDate = new Map(asArray(records.data).map((r) => [r.date, r.status]))
  const dim = daysInMonth(month)
  const open = asArray(adjustments.data).filter((a) => a.type === 'ADVANCE' && a.status === 'OPEN')
  const advanceDue = open.reduce((t, a) => t + a.amount - a.recoveredAmount, 0)

  return (
    <div className="grid gap-5">
      <PageHeader
        title={<span className="flex items-center gap-3"><Avatar name={e.name} src={photoOf(e)} size={52} /><span className="min-w-0 break-words">{e.name}</span></span>}
        description={`${roleOf(e)} · ${placesOf(e)}`}
        actions={mayPay || mayKeep ? (
          <div className="flex gap-2">
            <Link to={`/employees/${id}/edit`}><Button variant="secondary">Edit</Button></Link>
            {mayPay ? <Button variant="secondary" onClick={() => (e.status === 'ACTIVE' ? setLeftOpen(true) : setStatus.mutate('ACTIVE'))}>
              {e.status === 'ACTIVE' ? 'Mark as left' : 'Rejoin'}
            </Button> : null}
          </div>
        ) : null}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5"><p className="text-xs uppercase tracking-[0.14em] text-ink-400">Pay</p><p className="mt-1 font-display text-2xl">{mayPay ? payLabel(e) : '—'}</p>{mayPay && e.worksAt?.length ? <p className="text-xs text-ink-600">Paid at {e.property?.name}</p> : null}{mayPay && e.salary == null ? <p className="text-xs text-ink-600">Payroll leaves them out until it is written.</p> : null}</Card>
        <Card className="p-5"><p className="text-xs uppercase tracking-[0.14em] text-ink-400">Joined</p><p className="mt-1 font-display text-2xl">{formatDate(e.joinDate)}</p><p className="text-xs text-ink-600">{e.phone || 'No phone saved'}</p></Card>
        <Card className="p-5"><p className="text-xs uppercase tracking-[0.14em] text-ink-400">Weekly off</p><p className="mt-1 font-display text-2xl">{e.weeklyOff == null ? 'None' : WEEKDAYS[e.weeklyOff]}</p><Badge tone={e.status === 'ACTIVE' ? 'success' : 'neutral'}>{e.status === 'ACTIVE' ? 'Working' : `Left ${e.leftDate ? formatDate(e.leftDate) : ''}`}</Badge></Card>
      </div>

      {mayPay && e.status === 'LEFT' ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-sm text-ink-600">Salary still to pay: <strong className="text-lg text-ink-950">{formatINR(e.stillToPay)}</strong></p>
          {e.stillToPay ? <Link to={`/expenses/new?property=${e.property?._id}&salary=${id}`}><Button variant="secondary">Record salary paid</Button></Link> : null}
        </Card>
      ) : null}

      {mayKeep ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="mb-3 font-display text-xl">Personal details</h2>
            <dl className="divide-y divide-line text-sm">
              {[
                ['Address', e.address], ['Date of birth', e.dateOfBirth ? formatDate(e.dateOfBirth) : ''],
                ['Family contact', [e.familyContact?.name, e.familyContact?.relation, e.familyContact?.phone].filter(Boolean).join(' · ')],
                ['ID', e.idType || e.idLast4 ? `${ID_TYPES[e.idType] || 'ID'}${e.idLast4 ? ` ending ${e.idLast4}` : ''}` : ''], ['Notes', e.notes],
              ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2"><dt className="shrink-0 text-ink-600">{label}</dt><dd className="min-w-0 whitespace-pre-line break-words text-right text-ink-950">{value || '—'}</dd></div>)}
            </dl>
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-display text-xl">Documents</h2>
            <EmployeeDocuments employee={e} />
          </Card>
        </div>
      ) : null}

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl">This month's attendance</h2>
          <Link to="/attendance" className="text-sm text-brand hover:underline">Open attendance sheet</Link>
        </div>
        <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10 lg:grid-cols-[repeat(15,minmax(0,1fr))]">
          {Array.from({ length: dim }, (_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, '0')}`
            const s = byDate.get(date)
            return (
              <div key={date} title={s || 'No entry'} className={`grid h-10 place-items-center rounded-lg border border-line text-xs ${s ? STATUS_TONE[s] : 'text-ink-400'}`}>
                <span className="leading-none">{i + 1}</span>
                <span className="text-[10px] font-bold leading-none">{s ? STATUS_SHORT[s] : ''}</span>
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-ink-600">P present · A absent · H half day · L paid leave · W weekly off. Days with no entry count as present for monthly salaries.</p>
      </Card>

      {mayPay ? (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl">Advances, deductions and bonuses</h2>
              <p className="text-sm text-ink-600">Advance still to recover: <strong className="text-ink-950">{formatINR(advanceDue)}</strong></p>
            </div>
            <Button size="sm" onClick={() => setAdjOpen(true)}>Add entry</Button>
          </div>
          <DataTable
            rows={asArray(adjustments.data)}
            emptyTitle="Nothing yet"
            columns={[
              { key: 'date', header: 'Date', render: (a) => formatDate(a.date) },
              { key: 'type', header: 'Type', render: (a) => <Badge tone={a.type === 'BONUS' ? 'success' : a.type === 'ADVANCE' ? 'warning' : 'danger'}>{{ ADVANCE: 'Advance', BONUS: 'Bonus', DEDUCTION: 'Deduction' }[a.type]}</Badge> },
              { key: 'amount', header: 'Amount', render: (a) => formatINR(a.amount) },
              { key: 'month', header: 'Month', render: (a) => monthLabel(a.month) },
              { key: 'reason', header: 'Reason', render: (a) => a.reason || '—' },
              { key: 'status', header: 'Status', render: (a) => (a.status === 'APPLIED' ? 'Settled' : a.type === 'ADVANCE' && a.recoveredAmount ? `${formatINR(a.recoveredAmount)} recovered` : 'Pending') },
              { key: 'x', header: '', render: (a) => (a.status === 'OPEN' && !a.recoveredAmount ? <button type="button" className="min-h-11 px-1 text-sm font-semibold text-danger hover:underline" onClick={() => window.confirm(a.type === 'ADVANCE' ? 'Remove this advance? Its expense is cancelled too.' : 'Remove this entry?') && removeAdj.mutate(a._id)}>Remove</button> : null) },
            ]}
          />
        </Card>
      ) : null}

      <Modal open={adjOpen} onClose={() => setAdjOpen(false)} title="Add entry">
        <div className="grid gap-4">
          <Field label="Type">
            <Select value={adj.type} onChange={(ev) => setAdj({ ...adj, type: ev.target.value })}>
              <option value="ADVANCE">Advance (taken back from salary)</option>
              <option value="DEDUCTION">Deduction (fine, damage)</option>
              <option value="BONUS">Bonus / incentive</option>
            </Select>
          </Field>
          {adj.type === 'ADVANCE' ? <AdvanceFields value={adj} onChange={setAdj} propertyId={e.property?._id || e.property} /> : (
            <>
              <Field label="Amount (₹)" required><Input type="number" min="1" value={adj.amount} onChange={(ev) => setAdj({ ...adj, amount: ev.target.value })} /></Field>
              <Field label="Date"><DateInput value={adj.date} max={todayText()} onChange={(ev) => setAdj({ ...adj, date: ev.target.value })} /></Field>
              <Field label="In which month's salary">
                <Select value={adj.month} onChange={(ev) => setAdj({ ...adj, month: ev.target.value })}>
                  {monthOptions({ center: todayIndia().slice(0, 7), before: 2, after: 3 }).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </Select>
              </Field>
              <Field label="Reason"><Input value={adj.reason} onChange={(ev) => setAdj({ ...adj, reason: ev.target.value })} /></Field>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdjOpen(false)}>Cancel</Button>
            <Button loading={addAdj.isPending} disabled={adj.type === 'ADVANCE' ? !advanceReady(adj) : !(Number(adj.amount) > 0)} onClick={() => addAdj.mutate()}>Add</Button>
          </div>
        </div>
      </Modal>

      <Modal open={leftOpen} onClose={() => setLeftOpen(false)} title="Mark as left">
        <div className="grid gap-4">
          <Field label="Last working day" required><DateInput value={leaving.leftDate} max={todayIndia()} onChange={(ev) => setLeaving({ ...leaving, leftDate: ev.target.value })} /></Field>
          <Field label="Salary still to pay (₹)" hint="It goes down as you save salary entries for them. Write 0 if nothing is left."><Input type="number" min="0" step="1" inputMode="numeric" placeholder="0" value={leaving.owed} onChange={(ev) => setLeaving({ ...leaving, owed: ev.target.value })} /></Field>
          <p className="text-sm text-ink-600">{e.name} is not on the attendance sheet after that day, and Payroll counts days only up to it.{e.isManager ? ' This does not stop them signing in: do that in Managers.' : ''}</p>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setLeftOpen(false)}>Cancel</Button>
          <Button variant="danger" loading={setStatus.isPending} disabled={!leaving.leftDate} onClick={() => setStatus.mutate('LEFT')}>Mark as left</Button>
        </div>
      </Modal>
    </div>
  )
}

// ------------------------------------------------------------ attendance

const MARKS = [['PRESENT', 'P', 'Present'], ['ABSENT', 'A', 'Absent'], ['HALF_DAY', 'H', 'Half day'], ['PAID_LEAVE', 'L', 'Paid leave'], ['WEEKLY_OFF', 'W', 'Weekly off']]

export function AttendancePage() {
  const qc = useQueryClient()
  const properties = asArray(useQuery({ queryKey: ['properties'], queryFn: propertyApi.list }).data)
  // Empty means "All properties": one sheet with everyone the user may see.
  const [propertyId, setPropertyId] = useState('')
  const [date, setDate] = useState(todayText())
  const [marks, setMarks] = useState({})
  const scope = propertyId ? { propertyId } : {}
  const sheet = useQuery({
    queryKey: ['attendance', propertyId, date],
    queryFn: () => attendanceApi.sheet({ ...scope, date }),
  })
  const rows = asArray(sheet.data)

  // On someone's weekly off, with nothing saved yet, W is already chosen (and is saved with the sheet).
  const weekday = new Date(`${date}T00:00:00`).getDay()
  const offToday = (r) => r.weeklyOff != null && r.weeklyOff === weekday
  useEffect(() => setMarks(Object.fromEntries(rows.map((r) => [r.employeeId, r.status || (offToday(r) ? 'WEEKLY_OFF' : null)]))), [sheet.data, date]) // eslint-disable-line react-hooks/exhaustive-deps

  const month = date.slice(0, 7)
  const download = useMutation({
    mutationFn: () => attendanceApi.register({ month, ...scope }),
    onSuccess: (register) => downloadCsv(`attendance-${month}`, registerColumns(register.last), registerRows(register)),
    onError: (e) => toast.error(e.message),
  })

  const save = useMutation({
    mutationFn: () => attendanceApi.save({ ...scope, date, entries: rows.map((r) => ({ employeeId: r.employeeId, status: marks[r.employeeId] || null })) }),
    onSuccess: () => { toast.success('Attendance saved.'); qc.invalidateQueries({ queryKey: ['attendance'] }); qc.invalidateQueries({ queryKey: ['attendance-month'] }) },
    onError: (e) => toast.error(e.message),
  })
  const count = (s) => rows.filter((r) => marks[r.employeeId] === s).length

  return (
    <div>
      <PageHeader title="Attendance" description="Mark who came today. Days left blank count as present for monthly salaries." actions={<Button loading={save.isPending} disabled={!rows.length} onClick={() => save.mutate()}>Save attendance</Button>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Select value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
          <option value="">All properties</option>
          {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </Select>
        <DateInput value={date} max={todayText()} onChange={(e) => setDate(e.target.value)} />
        <Button variant="secondary" disabled={!rows.length} onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r.employeeId, marks[r.employeeId] === 'WEEKLY_OFF' || offToday(r) ? 'WEEKLY_OFF' : 'PRESENT'])))}>Mark everyone present</Button>
      </div>
      {rows.length ? (
        <p className="mb-3 text-sm text-ink-600">
          {count('PRESENT')} present · {count('ABSENT')} absent · {count('HALF_DAY')} half day · {count('PAID_LEAVE')} on leave · {count('WEEKLY_OFF')} weekly off · {rows.length - MARKS.reduce((t, [s]) => t + count(s), 0)} not marked
        </p>
      ) : null}
      <div className="mb-3">
        <Button variant="secondary" size="sm" loading={download.isPending} onClick={() => download.mutate()}>Download {monthLabel(month)} (CSV)</Button>
      </div>
      <Card className="divide-y divide-line">
        {sheet.isLoading ? <p className="p-5 text-sm text-ink-600">Loading…</p> : null}
        {!sheet.isLoading && !rows.length ? <p className="p-8 text-center text-sm text-ink-400">No one worked on this day. <Link to="/employees" className="text-brand hover:underline">Add employees</Link></p> : null}
        {rows.map((r) => (
          <div key={r.employeeId} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-medium text-ink-950">{r.name}</p>
              <p className="text-xs text-ink-600">{r.designation}{r.left ? ' · has left since' : ''}{r.weeklyOff === new Date(`${date}T00:00:00`).getDay() ? ' · weekly off that day' : ''}</p>
              {!propertyId && r.propertyName ? <p className="text-xs text-ink-400">{r.propertyName}</p> : null}
            </div>
            <div className="flex gap-1.5" role="group" aria-label={`Attendance for ${r.name}`}>
              {MARKS.map(([s, short, label]) => (
                <button
                  key={s}
                  type="button"
                  title={label}
                  aria-pressed={marks[r.employeeId] === s}
                  onClick={() => setMarks({ ...marks, [r.employeeId]: marks[r.employeeId] === s ? null : s })}
                  className={`h-11 w-11 rounded-lg border text-sm font-semibold transition ${marks[r.employeeId] === s ? `${STATUS_TONE[s]} border-current` : 'border-line text-ink-400 hover:border-ink-300'}`}
                >
                  {short}
                </button>
              ))}
            </div>
          </div>
        ))}
      </Card>
      <p className="mt-3 text-xs text-ink-600">P present · A absent · H half day · L paid leave · W weekly off. Click a button again to clear it.</p>
    </div>
  )
}
