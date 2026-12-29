// What is asked when an advance is given. Used on the Salary advances page and on an employee.
import { Field, Input, Select } from '../ui'
import { DateInput } from '../ui/DateInput'
import { SpentBy } from '../money/SpentBy'
import { monthOptions, todayIndia } from '../../utils/dates'
import { isOnline } from '../../utils/expenses'
import { PAY_METHODS } from '../../utils/employees'

export const emptyAdvance = () => ({ amount: '', reason: '', date: todayIndia(), month: todayIndia().slice(0, 7), method: 'CASH', spentBy: '' })
export const advanceReady = (a) => Number(a.amount) > 0 && Boolean(a.date) && !(a.method === 'CASH' && !a.spentBy)
export const advanceBody = (a, employeeId) => ({
  employeeId, type: 'ADVANCE', amount: Number(a.amount), reason: a.reason.trim() || null, date: a.date, month: a.month,
  method: a.method, spentBy: isOnline(a.method) ? null : a.spentBy || null,
})

export function AdvanceFields({ value, onChange, propertyId }) {
  const set = (key) => (e) => onChange({ ...value, [key]: e.target.value })
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (₹)" required><Input type="number" min="1" step="1" inputMode="numeric" value={value.amount} onChange={set('amount')} /></Field>
        <Field label="Given on"><DateInput value={value.date} max={todayIndia()} onChange={set('date')} /></Field>
      </div>
      <Field label="Which month is it of" hint="It is taken back from this month's salary. What is left goes to the next month.">
        <Select value={value.month} onChange={set('month')}>
          {monthOptions({ center: todayIndia().slice(0, 7), before: 2, after: 3, include: [value.month] }).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </Select>
      </Field>
      <Field label="How was it given">
        <Select value={value.method} onChange={set('method')}>{PAY_METHODS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</Select>
      </Field>
      <SpentBy propertyId={propertyId} method={value.method} value={value.spentBy} onChange={(spentBy) => onChange({ ...value, spentBy })} />
      <Field label="Reason"><Input maxLength={200} value={value.reason} onChange={set('reason')} /></Field>
      <p className="text-xs text-ink-600">It is saved now as a Salary expense, so the salary paid later is only the rest.</p>
    </>
  )
}
