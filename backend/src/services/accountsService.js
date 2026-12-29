// The accountant's pages, and the owner's view of them: what was spent, what was checked, and the cash.
import { assertMonthOpen } from '../models/monthLock.js'
import AccountQuestion from '../models/AccountQuestion.js'
import CashBook from '../models/CashBook.js'
import CashCount from '../models/CashCount.js'
import Expense from '../models/Expense.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import User from '../models/User.js'
import { accountsFrom, checkMark, checkState, countDue, flagsOf, mayCheck, maybeTwice } from '../utils/accountRules.js'
import { showExpense } from '../utils/expenseRules.js'
import { currentMonth, monthRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { createError, notifyStaff } from './access.js'
import { accountsProperties } from './accountantService.js'
import { bankState } from './bankService.js'
import { cashOfDay } from './cashService.js'
import { round2, sumOf } from './moneyMoves.js'
import { createNotifications } from './notificationService.js'

const PAGE = 50
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`

const placesFor = async (user, propertyId) => {
  const mine = await accountsProperties(user)
  if (!propertyId) return mine
  if (!mine.some((id) => String(id) === String(propertyId))) throw createError('You cannot see the accounts of this property.', 403)
  return mine.filter((id) => String(id) === String(propertyId))
}
const accountantOnly = (user) => { if (user.role !== 'ACCOUNTANT') throw createError('Only the accountant can do this.', 403) }

export const accountsSetup = async (user) => {
  const properties = await Property.find({ _id: { $in: await accountsProperties(user) } }).select('name').sort({ name: 1 }).lean()
  return { properties, from: accountsFrom() }
}

// Every entry of a month with its check, its flags and its open questions. Cancelled entries stay out, unless
// they were checked before: then the accountant has to know.
const expensesOf = async (user, { month = currentMonth(), propertyId }) => {
  const places = await placesFor(user, propertyId)
  const { start, end } = monthRange(month)
  const rows = await Expense.find({
    organization: user.organization, property: { $in: places }, expenseDate: { $gte: start, $lt: end }, $or: [{ status: 'ACTIVE' }, { 'check.of': { $type: 'string' } }],
  }).populate('property', 'name').populate('recordedBy', 'name').sort({ expenseDate: -1, createdAt: -1 }).lean()
  const twins = maybeTwice(rows)
  const from = accountsFrom()
  const asked = new Map((await AccountQuestion.aggregate([
    { $match: { organization: user.organization, expense: { $in: rows.map((r) => r._id) }, status: { $ne: 'SETTLED' } } },
    { $group: { _id: '$expense', n: { $sum: 1 } } },
  ])).map((q) => [String(q._id), q.n]))
  return rows.map((row) => {
    const { _id, amount, paymentMethod, expenseDate, category, otherType, paidTo, paidBy, description, transactionNumber, bills, noBill, status, voidReason, history } = showExpense(row)
    return {
      _id, amount, paymentMethod, expenseDate, category, otherType, paidTo, description, transactionNumber, bills, noBill, status, voidReason,
      paidBy: paidBy ? { kind: paidBy.kind, name: paidBy.name } : null,
      salaryMonth: row.salaryOf?.month || null,
      property: row.property, enteredBy: row.recordedBy?.name || 'Removed account',
      changes: (history || []).map(({ at, byName, changes }) => ({ at, byName, changes })),
      state: checkState(row), mark: checkMark(row), checkable: mayCheck(row, from),
      checkedBy: row.check?.byName || null, checkedAt: row.check?.at || null,
      flags: flagsOf(row, twins), questions: asked.get(String(_id)) || 0,
    }
  })
}

const FILTERS = {
  all: () => true,
  left: (e) => e.checkable && e.state !== 'CHECKED',
  checked: (e) => e.state === 'CHECKED',
  question: (e) => e.questions > 0,
  flagged: (e) => e.flags.length > 0,
}
export const EXPENSE_FILTERS = Object.keys(FILTERS)

export const listForCheck = async ({ user, month, propertyId, filter = 'left', flag, page = 1 }) => {
  const all = await expensesOf(user, { month, propertyId })
  const wanted = all.filter((e) => FILTERS[filter](e) && (!flag || e.flags.includes(flag)))
  return {
    rows: wanted.slice((page - 1) * PAGE, page * PAGE), page, total: wanted.length, more: wanted.length > page * PAGE,
    totals: { amount: sumOf(wanted.filter((e) => e.status === 'ACTIVE')), counts: Object.fromEntries(EXPENSE_FILTERS.map((key) => [key, all.filter(FILTERS[key]).length])) },
  }
}

export const accountsHome = async ({ user, month = currentMonth(), propertyId }) => {
  const [expenses, cash, questions, bank] = await Promise.all([expensesOf(user, { month, propertyId }), cashOfManagers(user, propertyId), AccountQuestion.countDocuments({ ...(await questionsScope(user)), status: 'WAITING' }), bankState({ organization: user.organization, month })])
  const active = expenses.filter((e) => e.status === 'ACTIVE')
  const due = active.filter((e) => e.checkable)
  return {
    month, from: accountsFrom(),
    expenses: { total: sumOf(active), count: active.length },
    checked: { count: due.filter((e) => e.state === 'CHECKED').length, of: due.length },
    questions, bank: { accounts: bank.accounts, open: bank.open, uncovered: bank.uncovered },
    cash: { total: round2(cash.reduce((t, m) => t + (m.expected || 0), 0)), managers: cash.filter((m) => m.started).length, toCount: cash.filter((m) => m.due).length },
    look: Object.fromEntries(['TWICE', 'NO_BILL', 'NO_NUMBER', 'NO_PAYER', 'CHANGED'].map((flag) => [flag, expenses.filter((e) => e.flags.includes(flag)).length])),
  }
}

// "This is right", for one or many. `mark` is what the accountant saw: an entry that changed since is left out.
export const checkExpenses = async ({ user, items }) => {
  accountantOnly(user)
  const places = await placesFor(user)
  const found = await Expense.find({ _id: { $in: items.map((i) => i.id) }, organization: user.organization, property: { $in: places } }).lean()
  if (found.length !== new Set(items.map((i) => i.id)).size) throw createError('Expense not found.', 404)
  const from = accountsFrom()
  if (!from) throw createError('The start date for checks is not set yet. Ask the owner.', 409)
  if (found.some((e) => !mayCheck(e, from))) throw createError('Entries from before the start date can be looked at, but not checked.', 409)
  let checked = 0
  for (const { id, mark } of items) {
    const expense = found.find((e) => String(e._id) === id)
    if (checkMark(expense) !== mark) continue
    // Only the check is written; the entry and the time it was last changed stay as they are.
    const done = await Expense.updateOne({ _id: id, updatedAt: expense.updatedAt }, { $set: { check: { of: mark, at: new Date(), by: user._id, byName: user.name || null } } }, { timestamps: false })
    checked += done.matchedCount
  }
  if (!checked) throw createError('This entry was changed just now. Look at it again.', 409)
  return { checked, changed: items.length - checked }
}

export const uncheckExpense = async ({ user, id }) => {
  accountantOnly(user)
  const expense = await Expense.findOne({ _id: id, organization: user.organization }).select('property expenseDate').lean()
  if (expense) await assertMonthOpen({ property: expense.property, day: todayInIndia(new Date(expense.expenseDate)) })
  const done = await Expense.updateOne({ _id: id, organization: user.organization, property: { $in: await placesFor(user) } }, { $set: { check: null } }, { timestamps: false })
  if (!done.matchedCount) throw createError('Expense not found.', 404)
  return { checked: false }
}

export const billForCheck = async ({ user, expenseId, billId }) => {
  const expense = await Expense.findOne({ _id: expenseId, organization: user.organization, property: { $in: await placesFor(user) } }).select('+bills.file')
  const bill = expense?.bills.id(billId)
  if (!bill || bill.removedAt) throw createError('Bill not found.', 404)
  return bill.file.toObject()
}

/* ------------------------------------------------------------- cash */

// The managers of these properties. Someone who left stays while they still hold cash. A manager keeps one
// pocket for all their properties, so the sum is of all of them; the entries themselves are not shown.
const cashOfManagers = async (user, propertyId) => {
  const places = await placesFor(user, propertyId)
  const links = await PropertyManagerAssignment.find({ property: { $in: places } }).select('manager status').lean()
  const working = new Set(links.filter((l) => l.status === 'ACTIVE').map((l) => String(l.manager)))
  const [people, books] = await Promise.all([
    User.find({ _id: { $in: links.map((l) => l.manager) }, organization: user.organization, role: 'PROPERTY_MANAGER' }).select('name status').sort({ name: 1 }).lean(),
    CashBook.find({ organization: user.organization }).select('manager startDay').lean(),
  ])
  const day = todayInIndia()
  const rows = await Promise.all(people.map(async (person) => {
    const left = person.status !== 'ACTIVE' || !working.has(String(person._id))
    const book = books.find((b) => String(b.manager) === String(person._id))
    const [sums, counts] = await Promise.all([
      book ? cashOfDay({ organization: user.organization, managerId: person._id, day }) : null,
      CashCount.find({ manager: person._id }).sort({ createdAt: -1 }).limit(6).lean(),
    ])
    if (left && !sums?.expected) return null
    return {
      _id: person._id, name: person.name, left, started: Boolean(sums), expected: sums?.expected ?? null, waiting: sums?.waiting || 0, today: sums,
      due: Boolean(sums) && countDue(counts[0]?.day), counts: counts.map((c) => ({ _id: c._id, day: c.day, at: c.createdAt, expected: c.expected, counted: c.counted, difference: round2(c.counted - c.expected), note: c.note, byName: c.byName })),
    }
  }))
  return rows.filter(Boolean)
}
export const cashForCheck = async ({ user, propertyId }) => ({ managers: await cashOfManagers(user, propertyId) })

export const countCash = async ({ user, managerId, counted, seen, note = null }) => {
  accountantOnly(user)
  const manager = (await cashOfManagers(user)).find((m) => String(m._id) === String(managerId))
  if (!manager) throw createError('You cannot count the cash of this manager.', 403)
  if (!manager.started) throw createError('The owner has not started counting for this manager yet.', 409)
  if (seen !== manager.expected) throw createError(`Something changed while you were counting: ${rupees(manager.expected)} should be there now. Check it and save again.`, 409)
  const count = await CashCount.create({ organization: user.organization, manager: managerId, day: todayInIndia(), expected: manager.expected, counted, note, by: user._id, byName: user.name || null })
  const gap = round2(counted - manager.expected)
  if (gap) {
    const words = `${rupees(Math.abs(gap))} ${gap < 0 ? 'short' : 'extra'} (counted ${rupees(counted)}, should be ${rupees(manager.expected)})${note ? `. Note: ${note}` : ''}`
    await Promise.all([
      createNotifications({ recipients: [managerId], organization: user.organization, type: 'GENERAL', title: 'Cash count does not match', message: `${user.name} counted your cash: ${words}.`, data: { link: '/cash' } }).catch((e) => console.error('[accounts] notice failed:', e.message)),
      notifyStaff({ organization: user.organization, property: null, type: 'GENERAL', external: false, title: 'Cash count does not match', message: `${user.name} counted the cash of ${manager.name}: ${words}.`, data: { link: '/accounts-check?tab=cash' } }),
    ])
  }
  return { count: { _id: count._id, difference: gap } }
}

/* ------------------------------------------------------------- questions */

// An accountant sees questions of their properties, and their own that belong to no property. The owner sees
// all. Anyone else sees only what was asked to them.
export const questionsScope = async (user) => {
  const all = { organization: user.organization }
  if (user.role === 'BUSINESS_OWNER' || user.role === 'LANDLORD') return all
  if (user.role === 'ACCOUNTANT') return { ...all, $or: [{ property: { $in: await accountsProperties(user) } }, { property: null, askedBy: user._id }] }
  return { ...all, to: user._id }
}
