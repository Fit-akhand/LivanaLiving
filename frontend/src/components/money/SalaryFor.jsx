// A Salary entry: whose it is and for which month. People working now are listed; those who left come after the
// last choice. A salary that is already in Payroll is paid there, not here.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { expenseApi } from '../../services/apis'
import { Button, Field, Select } from '../ui'
import { QuickEmployee } from '../employees/QuickEmployee'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { monthLabel, monthOptions, todayIndia } from '../../utils/dates'
import { formatDate, formatINR } from '../../utils/format'

const LEFT = '__left'

export const useSalaryPeople = (propertyId, enabled = true) => useQuery({
  queryKey: ['salary-people', propertyId], queryFn: () => expenseApi.salaryPeople({ propertyId }), enabled: Boolean(propertyId) && enabled,
})
export const useSalaryInPayroll = (employeeId, month, enabled = true) => useQuery({
  queryKey: ['payroll', 'has', employeeId, month], queryFn: () => expenseApi.salaryInPayroll({ employeeId, month }), enabled: Boolean(employeeId && month) && enabled,
})

export function SalaryFor({ propertyId, employeeId, month, inPayroll, onChange }) {
  const user = useAuthStore((s) => s.user)
  const query = useSalaryPeople(propertyId)
  const [showLeft, setShowLeft] = useState(false)
  const [adding, setAdding] = useState(null) // 'now' or 'left'
  const working = query.data?.working || []
  const left = query.data?.left || []
  const isLeft = showLeft || left.some((p) => p._id === employeeId)
  const person = [...working, ...left].find((p) => p._id === employeeId)

  if (!propertyId) return <p className="text-sm text-ink-600">Choose the property first.</p>
  if (query.isError) return <p className="text-sm text-danger" role="alert">{query.error.message} <button type="button" className="min-h-11 font-semibold underline" onClick={() => query.refetch()}>Retry</button></p>
  const pick = (id) => {
    if (id === LEFT) { setShowLeft(true); return onChange({ salaryEmployee: '' }) }
    setShowLeft(false)
    return onChange({ salaryEmployee: id })
  }
  const addButton = (kind, label) => (query.data?.mayAddPeople ? <Button type="button" variant="secondary" size="sm" className="min-h-11 justify-self-start" onClick={() => setAdding(kind)}><UserPlus size={15} aria-hidden="true" /> {label}</Button> : null)

  return (
    <>
      <Field label="Whose salary" required>
        <Select value={isLeft ? LEFT : employeeId || ''} onChange={(e) => pick(e.target.value)}>
          <option value="">{query.isLoading ? 'Loading…' : working.length ? 'Choose the employee…' : 'No one is working here yet'}</option>
          {working.map((p) => <option key={p._id} value={p._id}>{p.name} ({p.designation})</option>)}
          <option value={LEFT}>Someone who left the job…</option>
        </Select>
      </Field>
      {isLeft ? (
        <>
          <Field label="Who left the job">
            <Select value={employeeId || ''} onChange={(e) => onChange({ salaryEmployee: e.target.value })}>
              <option value="">{left.length ? 'Choose…' : 'No one has been marked as left'}</option>
              {left.map((p) => <option key={p._id} value={p._id}>{p.name} · left {formatDate(p.leftDate)}{p.owed ? ` · ${formatINR(p.owed)} to pay` : ''}</option>)}
            </Select>
          </Field>
          {addButton('left', 'Add someone who left')}
        </>
      ) : addButton('now', 'Add new employee')}
      {isLeft && person?.owed != null ? <p className="text-sm text-ink-600">Salary still to pay: <strong className="text-ink-950">{formatINR(person.owed)}</strong></p> : null}
      <Field label="Salary of which month" required>
        <Select value={month || ''} onChange={(e) => onChange({ salaryMonth: e.target.value })}>
          <option value="">Choose the month…</option>
          {monthOptions({ center: todayIndia().slice(0, 7), before: 12, after: 0, include: [month] }).reverse().map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </Select>
      </Field>
      {inPayroll ? (
        <p className="rounded-xl bg-warning-bg p-3 text-sm text-warning" role="status">
          {inPayroll.status === 'PAID' ? `This ${monthLabel(month)} salary is already paid in Payroll.` : `This ${monthLabel(month)} salary is waiting in Payroll. Pay it there, so it is not paid twice.`}{' '}
          {can(user, PERMISSIONS.MANAGE_PAYROLL) ? <Link className="inline-flex min-h-11 items-center font-semibold underline" to={`/payroll?month=${month}`}>Open Payroll</Link> : null}
        </p>
      ) : (
        <p className="text-xs text-ink-600">
          For a month that has not begun, {can(user, PERMISSIONS.MANAGE_PAYROLL) ? <Link className="font-semibold text-brand underline" to="/salary-advances">give an advance</Link> : 'ask for an advance to be given'} instead.
        </p>
      )}
      <QuickEmployee
        open={Boolean(adding)} left={adding === 'left'} propertyId={propertyId} onClose={() => setAdding(null)}
        onAdded={(e) => { setShowLeft(adding === 'left'); setAdding(null); onChange({ salaryEmployee: e._id }) }}
      />
    </>
  )
}
