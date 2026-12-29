// Month end: the accountant sends a month, the owner approves it or sends it back. Sent or closed is locked.
import AccountQuestion from '../models/AccountQuestion.js'
import CashBook from '../models/CashBook.js'
import CashCount from '../models/CashCount.js'
import Employee from '../models/Employee.js'
import MonthClose, { LOCKED } from '../models/MonthClose.js'
import Payment from '../models/Payment.js'
import Payroll from '../models/Payroll.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import RentDue from '../models/RentDue.js'
import User from '../models/User.js'
import { accountsFrom } from '../utils/accountRules.js'
import { currentMonth, monthRange } from '../utils/moneyDates.js'
import { TOKEN_NOTE } from '../utils/moneyFacts.js'
import { todayInIndia } from '../utils/passRules.js'
import { writeSheet } from '../utils/sheetFile.js'
import { createError, notifyStaff } from './access.js'
import { accountsProperties } from './accountantService.js'
import { listForCheck } from './accountsService.js'
import { bankState } from './bankService.js'
import { recordChange } from './changeLogService.js'
import { differences, lastDayOf, monthFigures } from './monthFigures.js'
import { round2 } from './moneyMoves.js'
import { createNotifications } from './notificationService.js'

const words = (month) => new Date(`${month}-15T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const nextMonth = (month, step = 1) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + step, 1)).toISOString().slice(0, 7)
const dmy = (day) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`
// Whatever people typed in a note: phone and ID numbers do not go to the CA.
const tidy = (text) => String(text || '').replace(/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)|(?<!\d)\d{4}[\s-]\d{4}[\s-]\d{4}(?!\d)/g, '…')
const word = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())

const placeFor = async (user, propertyId) => {
  const mine = (await accountsProperties(user)).map(String)
  const property = mine.includes(String(propertyId)) ? await Property.findById(propertyId).select('name createdAt').lean() : null
  if (!property) throw createError('You cannot see the accounts of this property.', 403)
  return property
}
// Months go in order from the month of the start date, or from when the property was added.
const firstMonth = (property) => {
  const from = accountsFrom()?.slice(0, 7)
  if (!from) return null
  const added = property.createdAt ? currentMonth(new Date(property.createdAt)) : from
  return added > from && added <= currentMonth() ? added : from
}

export const listMonths = async ({ user, propertyId }) => {
  const property = await placeFor(user, propertyId)
  const saved = await MonthClose.find({ property: property._id }).select('month status updatedAt').lean()
  const first = [firstMonth(property), ...saved.map((s) => s.month)].filter(Boolean).sort()[0]
  const months = []
  for (let month = currentMonth(); first && month >= first && months.length < 120; month = nextMonth(month, -1)) months.push({ month, status: saved.find((s) => s.month === month)?.status || 'OPEN', running: month === currentMonth() })
  return { property: { _id: property._id, name: property.name }, from: accountsFrom(), months }
}

// What must be done before a month can be sent.
const blockersOf = async ({ user, property, month }) => {
  const { start, end } = monthRange(month)
  const [left, waiting, before] = await Promise.all([
    listForCheck({ user, month, propertyId: property._id, filter: 'left' }),
    Payment.countDocuments({ property: property._id, status: 'PENDING', $or: [{ paymentDate: { $gte: start, $lt: end } }, { notes: TOKEN_NOTE, createdAt: { $gte: start, $lt: end } }] }),
    MonthClose.findOne({ property: property._id, month: nextMonth(month, -1) }).select('status').lean(),
  ])
  const first = firstMonth(property)
  return [
    !first && { key: 'NO_START', text: 'The start date for checks is not set yet.' },
    first && month < first && { key: 'TOO_EARLY', text: `Accounts are kept from ${words(first)}.` },
    month >= currentMonth() && { key: 'RUNNING', text: `${words(month)} is not over yet.` },
    first && month > first && before?.status !== 'CLOSED' && { key: 'ORDER', text: `${words(nextMonth(month, -1))} must be closed first.` },
    left.total > 0 && { key: 'EXPENSES', count: left.total, text: `${left.total} ${left.total === 1 ? 'expense is' : 'expenses are'} not checked.` },
    waiting > 0 && { key: 'PAYMENTS', count: waiting, text: `${waiting} ${waiting === 1 ? 'payment is' : 'payments are'} waiting to be verified.` },
  ].filter(Boolean)
}

// Worth a look: none of these stops the month.
const worthOf = async ({ organization, property, month }) => {
  const last = lastDayOf(month)
  const managers = await PropertyManagerAssignment.find({ property: property._id, status: 'ACTIVE' }).distinct('manager')
  const [books, counts, bank, payrolls, employees, questions] = await Promise.all([
    CashBook.find({ manager: { $in: managers }, startDay: { $lte: last } }).select('manager').lean(),
    CashCount.find({ manager: { $in: managers }, day: { $gte: last } }).distinct('manager'),
    bankState({ organization, month }),
    Payroll.find({ property: property._id, month }).select('employee status').lean(),
    Employee.find({ property: property._id, joinDate: { $lte: last }, $or: [{ leftDate: null }, { leftDate: { $gte: `${month}-01` } }] }).select('_id').lean(),
    AccountQuestion.countDocuments({ organization, status: { $ne: 'SETTLED' }, $or: [{ property: property._id }, { about: 'BANK_LINE' }] }),
  ])
  const counted = new Set(counts.map(String))
  const uncounted = books.filter((b) => !counted.has(String(b.manager))).map((b) => b.manager)
  const names = await User.find({ _id: { $in: uncounted } }).distinct('name')
  const made = new Map(payrolls.map((p) => [String(p.employee), p.status]))
  const [notMade, notPaid] = [employees.filter((e) => !made.has(String(e._id))).length, payrolls.filter((p) => p.status !== 'PAID').length]
  return [
    names.length && { key: 'CASH', text: `Cash not counted at the month end: ${names.join(', ')}.` },
    !bank.accounts && { key: 'STATEMENT', text: 'No bank account is added.' },
    bank.uncovered.length && { key: 'STATEMENT', text: `No bank statement for the whole month: ${bank.uncovered.join(', ')}.` },
    bank.open && { key: 'LINES', count: bank.open, text: `${bank.open} bank ${bank.open === 1 ? 'line is' : 'lines are'} still open.` },
    notMade && { key: 'SALARIES', text: `Salary not made for ${notMade} ${notMade === 1 ? 'person' : 'people'}.` },
    notPaid && { key: 'SALARIES', text: `${notPaid} ${notPaid === 1 ? 'salary is' : 'salaries are'} not paid.` },
    questions && { key: 'QUESTIONS', count: questions, text: `${questions} ${questions === 1 ? 'question is' : 'questions are'} open.` },
  ].filter(Boolean)
}

export const getMonth = async ({ user, propertyId, month }) => {
  const property = await placeFor(user, propertyId)
  const { organization } = user
  const [{ figures }, saved, blockers, worth, later] = await Promise.all([
    monthFigures({ organization, propertyId: property._id, month }), MonthClose.findOne({ property: property._id, month }).lean(),
    blockersOf({ user, property, month }), worthOf({ organization, property, month }), MonthClose.exists({ property: property._id, month: { $gt: month }, status: { $in: LOCKED } }),
  ])
  const status = saved?.status || 'OPEN'
  const locked = LOCKED.includes(status)
  const accountant = user.role === 'ACCOUNTANT'
  const owner = user.role === 'BUSINESS_OWNER'
  return {
    property: { _id: property._id, name: property.name }, month, status, figures, blockers: locked ? [] : blockers, worth,
    sent: saved?.figures || null, changed: locked && saved.figures ? differences(saved.figures, figures) : [],
    history: (saved?.history || []).map(({ action, byName, note, at }) => ({ action, byName, note, at })).reverse(),
    maySend: accountant && status === 'OPEN' && !blockers.length, mayTakeBack: accountant && status === 'SENT',
    mayApprove: owner && status === 'SENT', mayOpen: owner && status === 'CLOSED' && !later,
  }
}

const did = (user, action, note = null) => ({ action, by: user._id, byName: user.name || null, note, at: new Date() })
const tellOwner = (user, property, month, title, message) => notifyStaff({ organization: user.organization, property: null, type: 'GENERAL', external: false, title, message, data: { link: `/accounts-check?tab=months&property=${property._id}&month=${month}` } })
const tellSender = (user, saved, title, message) => {
  if (!saved.sentBy) return null
  return createNotifications({ recipients: [saved.sentBy], organization: user.organization, type: 'GENERAL', title, message, data: { link: `/accounts/months?property=${saved.property}&month=${saved.month}` } })
    .catch((e) => console.error('[months] notice failed:', e.message))
}

export const sendMonth = async ({ user, propertyId, month }) => {
  if (user.role !== 'ACCOUNTANT') throw createError('Only the accountant sends a month.', 403)
  const property = await placeFor(user, propertyId)
  const refuse = async () => {
    const blockers = await blockersOf({ user, property, month })
    if (blockers.length) throw createError(blockers.map((b) => b.text).join(' '), 409)
  }
  await refuse()
  // The month is locked first and worked out after, so nothing can slip in between. Of two people sending at
  // once only one gets it: the other finds it locked, or meets the unique index.
  const taken = 'This month was already sent.'
  const mine = await MonthClose.findOneAndUpdate(
    { property: property._id, month, status: 'OPEN' }, { $set: { status: 'SENT', sentBy: user._id }, $setOnInsert: { organization: user.organization } }, { upsert: true, returnDocument: 'after' }
  ).catch((error) => { throw error?.code === 11000 ? createError(taken, 409) : error })
  try {
    await refuse()
    const { figures } = await monthFigures({ organization: user.organization, propertyId: property._id, month })
    mine.figures = figures
    mine.history.push(did(user, 'SENT'))
    await mine.save()
  } catch (error) {
    await MonthClose.updateOne({ _id: mine._id, status: 'SENT' }, { $set: { status: 'OPEN' } })
    throw error
  }
  tellOwner(user, property, month, 'Accounts sent', `${user.name} sent the accounts of ${property.name} for ${words(month)}. Look at them and approve.`)
  return { status: 'SENT' }
}

const move = async ({ user, property, month, from, to, action, note = null }) => {
  const saved = await MonthClose.findOneAndUpdate({ property: property._id, month, status: from }, { $set: { status: to }, $push: { history: did(user, action, note) } }, { returnDocument: 'after' }).lean()
  if (!saved) throw createError('This month was changed just now. Look at it again.', 409)
  return saved
}
const ownerOnly = (user) => { if (user.role !== 'BUSINESS_OWNER') throw createError('Only the owner can do this.', 403) }

export const takeBackMonth = async ({ user, propertyId, month }) => {
  if (user.role !== 'ACCOUNTANT') throw createError('Only the accountant can take it back.', 403)
  const property = await placeFor(user, propertyId)
  await move({ user, property, month, from: 'SENT', to: 'OPEN', action: 'TAKEN_BACK' })
  tellOwner(user, property, month, 'Accounts taken back', `${user.name} took back the accounts of ${property.name} for ${words(month)}.`)
  return { status: 'OPEN' }
}
export const approveMonth = async ({ user, propertyId, month }) => {
  ownerOnly(user)
  const property = await placeFor(user, propertyId)
  const saved = await move({ user, property, month, from: 'SENT', to: 'CLOSED', action: 'APPROVED' })
  await recordChange({ user, area: 'OTHER', property: property._id, action: `Accounts of ${words(month)} approved and closed.` })
  await tellSender(user, saved, 'Accounts approved', `${words(month)} of ${property.name} is approved and closed.`)
  return { status: 'CLOSED' }
}
export const sendBackMonth = async ({ user, propertyId, month, note }) => {
  ownerOnly(user)
  const property = await placeFor(user, propertyId)
  const saved = await move({ user, property, month, from: 'SENT', to: 'OPEN', action: 'SENT_BACK', note })
  await tellSender(user, saved, 'Accounts sent back', `${words(month)} of ${property.name}: ${note}`.slice(0, 480))
  return { status: 'OPEN' }
}
export const openMonth = async ({ user, propertyId, month, note }) => {
  ownerOnly(user)
  const property = await placeFor(user, propertyId)
  const later = await MonthClose.findOne({ property: property._id, month: { $gt: month }, status: { $in: LOCKED } }).sort({ month: -1 }).lean()
  if (later) throw createError(`Open ${words(later.month)} first: the latest month goes first.`, 409)
  const saved = await move({ user, property, month, from: 'CLOSED', to: 'OPEN', action: 'OPENED', note })
  await recordChange({ user, area: 'OTHER', property: property._id, action: `Accounts of ${words(month)} opened again. Reason: ${note}`.slice(0, 200) })
  await tellSender(user, saved, 'A closed month was opened', `${words(month)} of ${property.name}: ${note}`.slice(0, 480))
  return { status: 'OPEN' }
}

/* --------------------------------------------------------- Excel for the CA */

const POT = { SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money' }
const WHAT = { IN: 'Received', FROM_BOOKING: 'Taken over from booking money', TO_SECURITY: 'Became security', RENT: 'Used for rent', BACK: 'Given back', KEPT: 'Kept' }
const SOURCE = { NEW: '', ADVANCE: 'From advance rent', BOOKING: 'From booking money', SECURITY: 'From security' }

export const monthWorkbook = async ({ user, propertyId, month }) => {
  const property = await placeFor(user, propertyId)
  const { organization } = user
  const { end } = monthRange(month)
  const [{ figures: f, lists }, saved, dues] = await Promise.all([
    monthFigures({ organization, propertyId: property._id, month }), MonthClose.findOne({ property: property._id, month }).select('status').lean(),
    RentDue.find({ organization, property: property._id, billingMonth: month, status: { $ne: 'CANCELLED' } }).select('tenant amount lateFee dueDate').populate('tenant', 'name').lean(),
  ])
  const paid = new Map((await Payment.aggregate([
    { $match: { rentDue: { $in: dues.map((d) => d._id) }, status: 'VERIFIED', $expr: { $lt: [{ $cond: [{ $eq: ['$notes', TOKEN_NOTE] }, '$createdAt', '$paymentDate'] }, end] } } }, { $group: { _id: '$rentDue', amount: { $sum: '$amount' } } },
  ])).map((p) => [String(p._id), p.amount]))
  const byName = (a, b) => (a.tenant?.name || '').localeCompare(b.tenant?.name || '')
  const pay = (e) => [dmy(todayInIndia(new Date(e.expenseDate))), word(e.category) + (e.otherType ? `: ${e.otherType}` : ''), tidy(e.paidTo), tidy(e.description), word(e.paymentMethod), e.paidBy?.name || 'Not written', e.transactionNumber || '', e.amount]
  const total = (rows, width, amount) => [['', ...Array(width - 2).fill(''), ''], ['Total', ...Array(width - 2).fill(''), amount]].slice(rows.length ? 0 : 1)
  const held = (pot) => {
    const h = f.held[pot]
    return [[`${POT[pot]} held at the beginning`, h.begin], ['   received', h.received], ...(pot === 'SECURITY' ? [['   taken over from booking money', h.fromBooking]] : []), ['   used for rent', -h.used], ...(pot === 'BOOKING' ? [['   became security', -h.toSecurity]] : []), ['   given back', -h.back], ['   kept', -h.kept], [`${POT[pot]} held at the end`, h.end], ['', '']]
  }
  const status = { OPEN: 'Not closed yet', SENT: 'Sent, waiting for the owner', CLOSED: 'Closed' }[saved?.status || 'OPEN']
  const buffer = writeSheet([
    { name: 'Summary', numbers: true, widths: [46, 18], rows: [
      [`${property.name}, ${words(month)}`, 'Amount'], ['Status', status], ['', ''],
      [`Rent for ${words(month)}`, f.rent.thisMonth], ['Rent for older months', f.rent.older], ['Rent for coming months', f.rent.coming], ['Security kept', f.kept.security], ['Booking money kept', f.kept.booking], ['Total income', f.income], ['', ''],
      ...Object.entries(f.expenses).sort().map(([type, amount]) => [word(type), amount]), ['Total expenses', f.expensesTotal], ['Salaries', f.salaries], ['What is left', f.left], ['', ''],
      ...Object.keys(POT).flatMap(held),
      ...(f.elsewhere ? [['Rent paid from money held at another property', f.elsewhere], ['', '']] : []),
      ['Cash in', f.flow.CASH.in], ['Cash out', -f.flow.CASH.out], ['Bank in', f.flow.ONLINE.in], ['Bank out', -f.flow.ONLINE.out], ['Other in', f.flow.OTHER.in], ['Other out', -f.flow.OTHER.out],
    ] },
    { name: 'Rent received', numbers: true, widths: [12, 26, 14, 14, 24, 22, 16, 12], rows: [['Date', 'Resident', 'Rent for', 'Paid by', 'Paid from', 'Transaction number', 'Receipt', 'Amount'], ...lists.rent.map((r) => [dmy(r.day), r.name, words(r.billMonth), r.source === 'NEW' ? (r.method === 'ONLINE' ? 'Bank' : word(r.method)) : '', SOURCE[r.source], r.reference || '', r.receiptNumber || '', r.amount]), ...total(lists.rent, 8, f.rent.total)] },
    { name: 'Rent bills', numbers: true, widths: [26, 14, 12, 12, 18, 18], rows: [['Resident', 'Due date', 'Bill', 'Late fee in it', 'Paid by month end', 'Left at month end'], ...dues.sort(byName).map((d) => { const got = paid.get(String(d._id)) || 0; return [d.tenant?.name || 'Removed resident', dmy(todayInIndia(new Date(d.dueDate))), d.amount, d.lateFee || 0, got, round2(d.amount - got)] })] },
    { name: 'Expenses', numbers: true, widths: [12, 22, 26, 34, 14, 24, 22, 12], rows: [['Date', 'Type', 'Paid to', 'Note', 'Paid by', 'Who paid', 'Transaction number', 'Amount'], ...lists.expenses.map(pay), ...total(lists.expenses, 8, f.expensesTotal)] },
    { name: 'Salaries', numbers: true, widths: [12, 26, 14, 34, 14, 24, 22, 12], rows: [['Date', 'Employee', 'Salary of', 'Note', 'Paid by', 'Who paid', 'Transaction number', 'Amount'], ...lists.salaries.map((e) => { const row = pay(e); return [row[0], e.salaryOf?.name || row[2], e.salaryOf?.month ? words(e.salaryOf.month) : '', ...row.slice(3)] }), ...total(lists.salaries, 8, f.salaries)] },
    { name: 'Security and advance', numbers: true, widths: [12, 26, 16, 30, 14, 12, 12], rows: [['Date', 'Resident', 'Money', 'What happened', 'Paid by', 'In', 'Out'], ...lists.held.map((e) => { const plus = ['IN', 'FROM_BOOKING'].includes(e.what); return [dmy(e.day), e.name, POT[e.pot], WHAT[e.what], e.method ? word(e.method) : '', plus ? e.amount : '', plus ? '' : e.amount] })] },
    { name: 'Held at month end', numbers: true, widths: [28, 14, 14, 16, 14], rows: [['Resident', 'Security', 'Advance rent', 'Booking money', 'Total'], ...lists.holding.map((h) => [h.name, h.SECURITY, h.ADVANCE, h.BOOKING, round2(h.SECURITY + h.ADVANCE + h.BOOKING)]), ['', '', '', '', ''], ['Total', f.held.SECURITY.end, f.held.ADVANCE.end, f.held.BOOKING.end, round2(f.held.SECURITY.end + f.held.ADVANCE.end + f.held.BOOKING.end)]] },
  ])
  return { fileName: `accounts-${property.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'property'}-${month}.xlsx`, buffer }
}
