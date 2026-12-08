import Expense from '../models/Expense.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { byCategory, currentMonth, dayRange, groupByDay, monthRange, periodRange } from '../utils/moneyDates.js'
import { breakdown } from '../utils/expenseSummary.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError } from './access.js'

// Expenses of one month, or of any two days, with where the money went and who added it, plus what has been
// spent today.
export const getExpenseSummary = async ({ user, month = currentMonth(), from, to, propertyId, category }) => {
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_EXPENSES)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not authorized to view expenses for this property.', 403)
  if (!allowed.length && user.role !== 'BUSINESS_OWNER') throw createError('You are not authorized to view expenses.', 403)

  const base = {
    organization: user.organization,
    property: propertyId || { $in: allowed },
    status: 'ACTIVE',
    ...(category ? { category } : {}),
  }
  const between = ({ start, end }) => ({ ...base, expenseDate: { $gte: start, $lt: end } })
  const range = from && to ? periodRange(from, to) : monthRange(month)

  const [expenses, todays] = await Promise.all([
    Expense.find(between(range))
      .select('amount category otherType paymentMethod description paidTo expenseDate property recordedBy updatedBy')
      .populate('property', 'name')
      .populate('recordedBy', 'name role')
      .populate('updatedBy', 'name role')
      .sort({ expenseDate: -1, createdAt: -1 })
      .lean(),
    Expense.find(between(dayRange())).select('amount').lean(),
  ])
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
