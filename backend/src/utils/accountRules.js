// Pure rules for checking expenses.
import { billMissing, isOnline, payerKey } from './expenseRules.js'
import { todayInIndia } from './passRules.js'

const plain = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()
const dayOf = (expense) => todayInIndia(new Date(expense.expenseDate))

// The day from which entries are checked, or null while the server setting is missing or not a date.
export const accountsFrom = () => {
  const value = String(process.env.ACCOUNTS_FROM || '').trim()
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value) ? value : null
}
export const mayCheck = (expense, from = accountsFrom()) => Boolean(from) && dayOf(expense) >= from

// Everything a check stands for. When any of it changes, the check falls away. A bill or a transaction number
// added later is not part of it.
export const checkMark = (expense) =>
  [expense.amount, expense.paymentMethod, dayOf(expense), expense.category, plain(expense.otherType), payerKey(expense.paidBy), expense.status].join('|')

export const checkState = (expense) => (!expense.check?.of ? 'LEFT' : expense.check.of === checkMark(expense) ? 'CHECKED' : 'CHANGED')

const twinKey = (expense) => [expense.property?._id || expense.property, dayOf(expense), expense.category, expense.amount].join('|')

// The ids of entries that look like the same money written twice.
export const maybeTwice = (expenses) => {
  const groups = new Map()
  for (const e of expenses.filter((x) => x.status === 'ACTIVE')) groups.set(twinKey(e), [...(groups.get(twinKey(e)) || []), String(e._id)])
  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat())
}

export const flagsOf = (expense, twins) => {
  const active = expense.status === 'ACTIVE'
  return [
    checkState(expense) === 'CHANGED' && 'CHANGED',
    active && twins.has(String(expense._id)) && 'TWICE',
    active && billMissing(expense) && 'NO_BILL',
    active && isOnline(expense.paymentMethod) && !expense.transactionNumber && 'NO_NUMBER',
    active && !expense.paidBy?.kind && 'NO_PAYER',
  ].filter(Boolean)
}

// Cash is counted once a week, and on the last day of the month.
export const countDue = (lastDay, today = todayInIndia()) => {
  if (lastDay === today) return false
  const days = lastDay ? Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${lastDay}T00:00:00Z`)) / 86400000) : Infinity
  const tomorrow = new Date(new Date(`${today}T00:00:00Z`).getTime() + 86400000)
  return days >= 7 || tomorrow.getUTCDate() === 1
}
