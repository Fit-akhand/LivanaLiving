// Every time money really came in or went out, from what is already saved. Used by Cash and End of day.
// Left out, because no new money moved: rent paid from an advance or from security, and a booking token that
// became rent or security at move-in (it counts on the day the token was taken).
import Advance from '../models/Advance.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Expense from '../models/Expense.js'
import Payment from '../models/Payment.js'
import '../models/RentDue.js'
import '../models/Tenant.js'
import User from '../models/User.js'
import { periodRange } from '../utils/moneyDates.js'
import { round2, TOKEN_NOTE } from '../utils/moneyFacts.js'
import { todayInIndia } from '../utils/passRules.js'
import { DEPOSIT_ADJUSTED_NOTE } from './monthlyCollection.js'

export { round2, TOKEN_NOTE }
export const sumOf = (rows) => round2(rows.reduce((t, r) => t + r.amount, 0))
export const wayOf = (method) => (method === 'CASH' ? 'CASH' : method === 'OTHER' ? 'OTHER' : 'ONLINE')
const id = (value) => (value ? String(value._id || value) : null)

const newMoney = { advance: null, notes: { $nin: [TOKEN_NOTE], $not: new RegExp(`^${DEPOSIT_ADJUSTED_NOTE}`) } }

// Rows of { key, day, at, kind, out, method, amount, holder, property, name, note, link }, oldest first.
// `ref` is the transaction number, when one was written. `holder` is the user whose hands the money was in. `userIds` narrows it to money these people handled.
export const moneyMoves = async ({ organization, propertyIds = null, userIds = null, from, to, cashOnly = false }) => {
  const { start, end } = periodRange(from, to)
  const scope = { organization, ...(propertyIds ? { property: { $in: propertyIds } } : {}) }
  const cash = cashOnly ? { method: 'CASH' } : {}
  const within = (day) => day >= from && day <= to
  const span = { $gte: from, $lte: to }
  const mine = userIds ? { $in: userIds } : null

  const [payments, deposits, advances, bookings, expenses] = await Promise.all([
    Payment.find({ ...scope, ...cash, ...newMoney, status: 'VERIFIED', paymentDate: { $gte: start, $lt: end }, ...(mine ? { $or: [{ recordedBy: mine }, { verifiedBy: mine }] } : {}) })
      .select('tenant property rentDue amount method paymentDate transactionReference createdAt recordedBy verifiedBy').populate('tenant', 'name').populate('rentDue', 'billingMonth').lean(),
    Deposit.find({ ...scope, $or: [{ receivedOn: span }, { 'receipts.receivedOn': span }, { 'settlement.settledOn': span }] })
      .select('tenant property amount method receivedOn recordedBy receipts settlement createdAt updatedAt').populate('tenant', 'name').lean(),
    Advance.find({ ...scope, status: 'ACTIVE', $or: [{ receivedOn: span }, { 'returns.returnedOn': span }] })
      .select('tenant property amount method reference receivedOn takenBy returns createdAt').populate('tenant', 'name').lean(),
    Booking.find({ ...scope, $or: [{ 'receipts.receivedOn': span }, { 'refund.on': span }] })
      .select('guest tenant property receipts refund cancelledBy cancelledAt').populate('tenant', 'name').lean(),
    Expense.find({ ...scope, status: 'ACTIVE', expenseDate: { $gte: start, $lt: end }, ...(cashOnly ? { paymentMethod: 'CASH' } : {}), ...(mine ? { 'paidBy.user': mine } : {}) })
      .select('property category otherType amount paymentMethod transactionNumber expenseDate createdAt paidBy paidTo description').lean(),
  ])

  // Cash a resident says they paid is with whoever confirmed it.
  const residents = new Set((await User.find({ _id: { $in: [...new Set(payments.map((p) => id(p.recordedBy)).filter(Boolean))] }, role: 'TENANT' }).select('_id').lean()).map((u) => String(u._id)))
  const rows = []
  const add = (row) => { if (row.amount > 0 && within(row.day) && (!cashOnly || row.method === 'CASH') && (!userIds || userIds.some((u) => String(u) === row.holder))) rows.push({ out: false, note: null, ref: null, ...row }) }

  for (const p of payments) {
    add({
      key: `payment:${p._id}`, day: todayInIndia(new Date(p.paymentDate)), at: p.createdAt, kind: 'RENT', ref: p.transactionReference, method: p.method, amount: p.amount,
      holder: residents.has(id(p.recordedBy)) ? id(p.verifiedBy) : id(p.recordedBy), property: id(p.property), name: p.tenant?.name || null, note: p.rentDue?.billingMonth || null, link: `/tenants/${id(p.tenant)}`,
    })
  }
  for (const d of deposits) {
    const base = { property: id(d.property), name: d.tenant?.name || null, link: `/tenants/${id(d.tenant)}` }
    // Older records have one amount and no parts.
    const parts = d.receipts?.length ? d.receipts : [{ _id: d._id, amount: d.amount, method: d.method, receivedOn: d.receivedOn, recordedBy: d.recordedBy }]
    for (const r of parts) if (r.note !== TOKEN_NOTE) add({ ...base, key: `security:${r._id}`, day: r.receivedOn, at: d.createdAt, kind: 'SECURITY', ref: r.reference, method: r.method, amount: r.amount, holder: id(r.recordedBy) || id(d.recordedBy) })
    const s = d.settlement
    if (s?.refundAmount && s.settledOn) add({ ...base, key: `security-back:${d._id}`, day: s.settledOn, at: d.updatedAt, kind: 'SECURITY_BACK', out: true, method: s.refundMethod || 'CASH', amount: s.refundAmount, holder: id(s.settledBy) })
  }
  for (const a of advances) {
    const base = { property: id(a.property), name: a.tenant?.name || null, link: `/tenants/${id(a.tenant)}` }
    add({ ...base, key: `advance:${a._id}`, day: a.receivedOn, at: a.createdAt, kind: 'ADVANCE', ref: a.reference, method: a.method, amount: a.amount, holder: id(a.takenBy?.by) })
    for (const r of a.returns || []) add({ ...base, key: `advance-back:${r._id}`, day: r.returnedOn, at: a.createdAt, kind: 'ADVANCE_BACK', out: true, method: r.method, amount: r.amount, holder: id(r.by) })
  }
  for (const b of bookings) {
    const base = { property: id(b.property), name: b.tenant?.name || b.guest?.name || null, link: `/bookings/${b._id}` }
    for (const r of b.receipts || []) add({ ...base, key: `booking:${r._id}`, day: r.receivedOn, at: r.at, kind: 'BOOKING', ref: r.reference, method: r.method, amount: r.amount, holder: id(r.recordedBy) })
    if (b.refund?.amount && b.refund.on) add({ ...base, key: `booking-back:${b._id}`, day: b.refund.on, at: b.cancelledAt, kind: 'BOOKING_BACK', out: true, method: b.refund.method || 'CASH', amount: b.refund.amount, holder: id(b.cancelledBy) })
  }
  for (const e of expenses) {
    add({
      key: `expense:${e._id}`, day: todayInIndia(new Date(e.expenseDate)), at: e.createdAt, kind: 'EXPENSE', out: true, ref: e.transactionNumber, method: e.paymentMethod, amount: e.amount, holder: id(e.paidBy?.user),
      property: id(e.property), name: e.paidTo || null, note: e.description || null, category: e.category, otherType: e.otherType || null, paidByName: e.paidBy?.name || null, link: `/expenses/${e._id}`,
    })
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day) || new Date(a.at || 0) - new Date(b.at || 0))
}

// Payments of a day that nobody has verified yet: shown apart, never in a total.
export const waitingPayments = async ({ organization, propertyIds, day }) => {
  const { start, end } = periodRange(day, day)
  const rows = await Payment.find({ organization, property: { $in: propertyIds }, ...newMoney, status: 'PENDING', paymentDate: { $gte: start, $lt: end } })
    .select('tenant amount method').populate('tenant', 'name').sort({ createdAt: 1 }).lean()
  return rows.map((p) => ({ key: `payment:${p._id}`, name: p.tenant?.name || null, amount: p.amount, method: p.method, link: `/payments/${p._id}` }))
}
