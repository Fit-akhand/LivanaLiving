// Money given before the salary: how much, how much came back from salaries, and what is still to come back.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { employeeApi, payrollApi } from '../../services/apis'
import { Button, Field, PageHeader, Select } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Totals } from '../../components/tables/LoadMore'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { AdvanceFields, advanceBody, advanceReady, emptyAdvance } from '../../components/employees/AdvanceFields'
import { usePropertyStore } from '../../store/propertyStore'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { monthLabel, monthOptions, todayIndia } from '../../utils/dates'
import { formatDate, formatINR } from '../../utils/format'
import { words } from '../../utils/expenses'
import { roleOf } from '../../utils/employees'
import { useKept } from '../../utils/useKept'

export function SalaryAdvancesPage() {
  const qc = useQueryClient()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [month, setMonth] = useKept('month', '')
  const [open, setOpen] = useState(false)
  const [employeeId, setEmployeeId] = useState('')
  const [form, setForm] = useState(emptyAdvance)
  const [removing, setRemoving] = useState(null)
  const params = { ...(propertyId ? { propertyId } : {}), ...(month ? { month } : {}) }
  const query = useQuery({ queryKey: ['salary-advances', params], queryFn: () => payrollApi.advances(params) })
  const people = useQuery({ queryKey: ['employees', { current: propertyId, status: 'ACTIVE' }], queryFn: () => employeeApi.list({ status: 'ACTIVE', ...(propertyId ? { propertyId } : {}) }), enabled: open })
  // Only those whose pay this person looks after.
  const choices = asArray(people.data).filter((e) => e.mayPay)
  const employee = choices.find((e) => e._id === employeeId)

  const refresh = () => { for (const key of ['salary-advances', 'adjustments', 'payroll', 'payroll-due', 'expenses', 'expense-summary']) qc.invalidateQueries({ queryKey: [key] }) }
  const give = useMutation({
    mutationFn: () => payrollApi.addAdjustment(advanceBody(form, employeeId)),
    onSuccess: () => { toast.success('Advance saved and added to expenses.'); setOpen(false); setForm(emptyAdvance()); setEmployeeId(''); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const remove = useMutation({
    mutationFn: () => payrollApi.removeAdjustment(removing._id),
    onSuccess: () => { toast.success('Advance removed. Its expense is cancelled too.'); setRemoving(null); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const totals = query.data?.totals

  return (
    <div>
      <PageHeader title="Salary advances" description="Money given before the salary. It is taken back from the salary of its month, and what is left from the next." actions={<Button onClick={() => setOpen(true)}><Plus size={16} aria-hidden="true" /> Give advance</Button>} />
      <div className="mb-4 max-w-xs">
        <Field label="Month">
          <Select value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">All months</option>
            {monthOptions({ center: todayIndia().slice(0, 7), before: 12, after: 3, include: [month] }).reverse().map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </Select>
        </Field>
      </div>
      {totals ? <Totals items={[['Given', formatINR(totals.given)], ['Taken back', formatINR(totals.takenBack)], ['Still to take back', formatINR(totals.left)]]} /> : null}
      <DataTable
        loading={query.isLoading} error={query.error} onRetry={query.refetch} rows={asArray(query.data?.advances)}
        emptyTitle={month ? `No advances of ${monthLabel(month)}` : 'No advances yet'} emptyDescription="Press “Give advance” when you give someone money before their salary."
        columns={[
          { key: 'employee', header: 'Employee', render: (a) => <div><p className="font-medium">{a.employee?.name || '—'}</p>{!propertyId ? <p className="text-xs font-normal text-ink-600">{a.property?.name}</p> : null}</div> },
          { key: 'amount', header: 'Given', render: (a) => <strong>{formatINR(a.amount)}</strong> },
          { key: 'back', header: 'Taken back', render: (a) => formatINR(a.recoveredAmount) },
          { key: 'left', header: 'Still to take back', render: (a) => formatINR(a.left) },
          { key: 'month', header: 'Month', render: (a) => monthLabel(a.month) },
          { key: 'date', header: 'Given on', render: (a) => formatDate(a.date) },
          { key: 'method', header: 'How', render: (a) => `${a.method ? words(a.method) : '—'}${a.paidByName ? ` · ${a.paidByName}` : ''}` },
          { key: 'reason', header: 'Reason', render: (a) => a.reason || '—' },
          { key: 'x', header: '', render: (a) => (a.recoveredAmount ? null : <button type="button" className="min-h-11 px-1 text-sm font-semibold text-danger hover:underline" onClick={() => setRemoving(a)}>Remove</button>) },
        ]}
      />
      <Modal
        open={open} onClose={() => setOpen(false)} title="Give advance"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={give.isPending} disabled={!employee || !advanceReady(form)} onClick={() => give.mutate()}>Save advance</Button></>}
      >
        <div className="grid gap-4">
          {people.isError ? <p className="text-sm text-danger" role="alert">{people.error.message} <button type="button" className="min-h-11 font-semibold underline" onClick={() => people.refetch()}>Retry</button></p> : null}
          <Field label="Employee" required>
            <Select value={employeeId} onChange={(e) => { setEmployeeId(e.target.value); setForm({ ...form, spentBy: '' }) }}>
              <option value="">{people.isLoading ? 'Loading…' : choices.length ? 'Choose the employee…' : 'No employees yet'}</option>
              {choices.map((e) => <option key={e._id} value={e._id}>{e.name} ({roleOf(e)}{!propertyId ? `, ${e.property?.name}` : ''})</option>)}
            </Select>
          </Field>
          <AdvanceFields value={form} onChange={setForm} propertyId={employee?.property?._id || propertyId} />
        </div>
      </Modal>
      <ConfirmDialog
        open={Boolean(removing)} danger title="Remove this advance?" confirmLabel="Remove" cancelLabel="Keep it" loading={remove.isPending}
        description={removing ? `${formatINR(removing.amount)} given to ${removing.employee?.name}. Its Salary expense is cancelled too.` : ''}
        onClose={() => setRemoving(null)} onConfirm={() => remove.mutate()}
      />
    </div>
  )
}
