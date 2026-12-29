import Expense from '../models/Expense.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { byCategory, currentMonth, dayRange, groupByDay, monthRange, periodRange } from '../utils/moneyDates.js'
import { breakdown, tree } from '../utils/expenseSummary.js'
import { todayInIndia } from '../utils/passRules.js'
import { showExpense } from '../utils/expenseRules.js'
import { accessiblePropertyIds, createError } from './access.js'
import { payerFilter } from './expensePayerService.js'

// The entries a person may see, for one period and the chosen filters.
const scopeOf = async ({ user, propertyId, category, payer }) => {
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_EXPENSES)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not authorized to view expenses for this property.', 403)
  if (!allowed.length && user.role !== 'BUSINESS_OWNER') throw createError('You are not authorized to view expenses.', 403)

  return {
    organization: user.organization,
    property: propertyId || { $in: allowed },
    status: 'ACTIVE',
    ...(category ? { category } : {}),
    ...payerFilter(payer),
  }
}
const within = (base, { start, end }) => ({ ...base, expenseDate: { $gte: start, $lt: end } })
const rangeOf = ({ month, from, to }) => (from && to ? periodRange(from, to) : monthRange(month))

// Expenses of one month, or of any two days, with where the money went and who added it, plus what has been
// spent today.
export const getExpenseSummary = async ({ user, month = currentMonth(), from, to, ...filters }) => {
  const base = await scopeOf({ user, ...filters })
  const between = (range) => within(base, range)
  const range = rangeOf({ month, from, to })

  const [found, todays] = await Promise.all([
    Expense.find(between(range))
      .select('amount category otherType paymentMethod description paidTo paidBy transactionNumber bills receiptUrl expenseDate property recordedBy updatedBy')
      .populate('property', 'name')
      .populate('recordedBy', 'name role')
      .populate('updatedBy', 'name role')
      .sort({ expenseDate: -1, createdAt: -1 })
      .lean(),
    Expense.find(between(dayRange())).select('amount').lean(),
  ])
  const expenses = found.map(showExpense)
  const sum = (rows) => rows.reduce((t, e) => t + e.amount, 0)

  return {
    ...(from && to ? { from, to } : { month }),
    total: sum(expenses),
    count: expenses.length,
    today: { date: todayInIndia(), total: sum(todays), count: todays.length },
    byCategory: byCategory(expenses),
    ...breakdown(expenses),
    days: groupByDay(expenses),
  }
}

// Any expense total opened up. The entries are the same ones the total was added from, so the parts always
// make up the whole.
export const getExpenseBreakdown = async ({ user, month = currentMonth(), from, to, ...filters }) => {
  const expenses = await Expense.find(within(await scopeOf({ user, ...filters }), rangeOf({ month, from, to })))
    .select('amount category otherType paymentMethod description paidTo expenseDate property')
    .populate('property', 'name')
    .sort({ expenseDate: -1, createdAt: -1 })
    .lean()
  return { ...(from && to ? { from, to } : { month }), ...tree(expenses) }
}
