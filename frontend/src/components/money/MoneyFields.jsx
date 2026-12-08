import { Field, Input, Select } from '../ui'
import { UpiPhoto } from './UpiPhoto'

export const METHODS = { CASH: 'Cash', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', OTHER: 'Other' }
export const noMoney = () => ({ amount: '', method: 'CASH', reference: '' })

// The body the server expects, or undefined when no amount was typed.
export const moneyBody = (money) =>
  Number(money.amount) > 0
    ? { amount: Number(money.amount), method: money.method, ...(money.reference.trim() ? { reference: money.reference.trim() } : {}) }
    : undefined

export function MoneyFields({ label = 'Amount received (₹)', value, onChange, methods = Object.keys(METHODS), required, expected, photo = true }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  const read = (result) => {
    if (!result.amount && !result.utr) return
    onChange({ ...value, method: 'UPI', amount: result.amount ?? value.amount, reference: result.utr ?? value.reference })
  }
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={label} required={required}><Input type="number" inputMode="numeric" min={required ? 1 : 0} step="1" value={value.amount} onChange={set('amount')} required={required} /></Field>
        <Field label="Paid by"><Select value={value.method} onChange={set('method')}>{methods.map((m) => <option key={m} value={m}>{METHODS[m]}</option>)}</Select></Field>
        <Field label={value.method === 'CASH' ? 'Note / slip no.' : 'Transaction ID'}><Input value={value.reference} onChange={set('reference')} maxLength={100} /></Field>
      </div>
      {photo && methods.includes('UPI') ? <UpiPhoto expected={expected} onRead={read} /> : null}
    </div>
  )
}
