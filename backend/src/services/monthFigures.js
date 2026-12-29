// The accounts of one property for one month, worked out from what is saved. Every rupee belongs to the month
// of the day it came in or went out. Security, advances and booking tokens are the residents' money: they are
// income only when they pay rent or are kept. So, always:
//   money in - money out = what is left + what is held more than at the beginning.
import Advance from '../models/Advance.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Expense from '../models/Expense.js'
import Payment from '../models/Payment.js'
import '../models/RentDue.js'
import '../models/Tenant.js'
import { monthRange } from '../utils/moneyDates.js'
import { FROM_SECURITY_NOTE, rentDayOf, rentSourceOf, securityKept, securityParts, TOKEN_NOTE, tokenKept } from '../utils/moneyFacts.js'
import { todayInIndia } from '../utils/passRules.js'
import { moneyMoves, round2, sumOf, wayOf } from './moneyMoves.js'

const id = (value) => (value ? String(value._id || value) : null)
export const lastDayOf = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)

// Everything that happened to residents' money kept for them, up to the end of the month.
const heldEvents = async ({ organization, propertyId, month }) => {
  const last = lastDayOf(month)
  const { end } = monthRange(month)
  const here = { organization, property: propertyId }
  const [deposits, advances, bookings] = await Promise.all([
    Deposit.find(here).select('tenant amount adjusted receipts receivedOn method status settlement createdAt').populate('tenant', 'name').lean(),
    Advance.find({ ...here, status: 'ACTIVE', receivedOn: { $lte: last } }).select('tenant amount method receivedOn returns').populate('tenant', 'name').lean(),
    Booking.find({ ...here, 'receipts.0': { $exists: true } }).select('guest tenant receipts refund status cancelledAt').populate('tenant', 'name').lean(),
  ])
  const [fromSecurity, fromAdvance, fromToken] = await Promise.all([
    Payment.find({ organization, status: 'VERIFIED', tenant: { $in: deposits.map((d) => id(d.tenant)).filter(Boolean) }, notes: new RegExp(`^${FROM_SECURITY_NOTE}`), advance: null, paymentDate: { $lt: end } }).lean(),
    Payment.find({ organization, status: 'VERIFIED', advance: { $in: advances.map((a) => a._id) }, paymentDate: { $lt: end } }).lean(),
    Payment.find({ ...here, status: 'VERIFIED', notes: TOKEN_NOTE, advance: null, createdAt: { $lt: end } }).lean(),
  ])
  const names = new Map([...deposits, ...advances, ...bookings].filter((r) => r.tenant).map((r) => [id(r.tenant), r.tenant.name]))
  const events = []
  const add = (pot, what, day, amount, who, name, method = null) => { if (amount > 0 && day && day <= last) events.push({ pot, what, day, amount, who, name, method }) }
  for (const d of deposits) {
    const [who, name] = [id(d.tenant), d.tenant?.name || 'Removed resident']
    for (const part of securityParts(d)) {
      add('SECURITY', part.token ? 'FROM_BOOKING' : 'IN', part.day, part.amount, who, name, part.method)
      if (part.token) add('BOOKING', 'TO_SECURITY', part.day, part.amount, who, name)
    }
    const s = d.settlement
    if (d.status === 'SETTLED' && s?.settledOn) {
      add('SECURITY', 'BACK', s.settledOn, s.refundAmount || 0, who, name, s.refundMethod || 'CASH')
      add('SECURITY', 'KEPT', s.settledOn, securityKept(d), who, name)
    }
  }
  for (const a of advances) {
    const [who, name] = [id(a.tenant), a.tenant?.name || 'Removed resident']
    add('ADVANCE', 'IN', a.receivedOn, a.amount, who, name, a.method)
    for (const r of a.returns || []) add('ADVANCE', 'BACK', r.returnedOn, r.amount, who, name, r.method)
  }
  for (const b of bookings) {
    // Before the move-in there is no resident yet, only the booking.
    const [who, name] = [id(b.tenant) || id(b), b.tenant?.name || b.guest?.name || 'Booking']
    for (const r of b.receipts) add('BOOKING', 'IN', r.receivedOn, r.amount, who, name, r.method)
    if (b.status === 'CANCELLED') {
      const day = b.refund?.on || todayInIndia(new Date(b.cancelledAt))
      add('BOOKING', 'BACK', day, b.refund?.amount || 0, who, name, b.refund?.method || 'CASH')
      add('BOOKING', 'KEPT', day, tokenKept(b), who, name)
    }
  }
  for (const [pot, rows] of [['SECURITY', fromSecurity], ['ADVANCE', fromAdvance], ['BOOKING', fromToken]]) {
    for (const p of rows) add(pot, 'RENT', rentDayOf(p), p.amount, id(p.tenant), names.get(id(p.tenant)) || 'Resident')
  }
  return events.sort((a, b) => a.day.localeCompare(b.day))
}
const ADDS = new Set(['IN', 'FROM_BOOKING'])
const signed = (e) => (ADDS.has(e.what) ? e.amount : -e.amount)
const net = (events) => round2(events.reduce((t, e) => t + signed(e), 0))

const rentOf = async ({ organization, propertyId, month }) => {
  const { start, end } = monthRange(month)
  const span = { $gte: start, $lt: end }
  const rows = await Payment.find({ organization, property: propertyId, status: 'VERIFIED', $or: [{ paymentDate: span }, { notes: TOKEN_NOTE, createdAt: span }] })
    .select('tenant rentDue amount method paymentDate createdAt notes advance transactionReference receiptNumber').populate('tenant', 'name').populate('rentDue', 'billingMonth').lean()
  return rows.map((p) => {
    const billMonth = p.rentDue?.billingMonth || month
    return { day: rentDayOf(p), name: p.tenant?.name || 'Removed resident', amount: p.amount, billMonth, source: rentSourceOf(p), method: p.method, reference: p.transactionReference, receiptNumber: p.receiptNumber, part: billMonth === month ? 'thisMonth' : billMonth < month ? 'older' : 'coming' }
  }).filter((p) => p.day.slice(0, 7) === month).sort((a, b) => a.day.localeCompare(b.day))
}

const POTS = ['SECURITY', 'ADVANCE', 'BOOKING']

export const monthFigures = async ({ organization, propertyId, month }) => {
  const [first, last] = [`${month}-01`, lastDayOf(month)]
  const { start, end } = monthRange(month)
  const [rent, events, expenses, moves] = await Promise.all([
    rentOf({ organization, propertyId, month }), heldEvents({ organization, propertyId, month }),
    Expense.find({ organization, property: propertyId, status: 'ACTIVE', expenseDate: { $gte: start, $lt: end } }).sort({ expenseDate: 1 }).lean(),
    moneyMoves({ organization, propertyIds: [propertyId], from: first, to: last }),
  ])
  const now = events.filter((e) => e.day >= first)
  const sum = (pot, what) => sumOf(now.filter((e) => e.pot === pot && e.what === what))
  const held = Object.fromEntries(POTS.map((pot) => {
    const mine = events.filter((e) => e.pot === pot)
    return [pot, {
      begin: net(mine.filter((e) => e.day < first)), received: sum(pot, 'IN'), fromBooking: sum(pot, 'FROM_BOOKING'), toSecurity: sum(pot, 'TO_SECURITY'),
      used: sum(pot, 'RENT'), back: sum(pot, 'BACK'), kept: sum(pot, 'KEPT'), end: net(mine),
    }]
  }))
  const part = (key) => sumOf(rent.filter((r) => r.part === key))
  const [salaries, others] = [expenses.filter((e) => e.category === 'SALARY'), expenses.filter((e) => e.category !== 'SALARY')]
  const byType = {}
  for (const e of others) byType[e.category] = round2((byType[e.category] || 0) + e.amount)
  const total = (rows) => sumOf(rows)
  const kept = { security: held.SECURITY.kept, booking: held.BOOKING.kept }
  const income = round2(total(rent) + kept.security + kept.booking)
  const flow = Object.fromEntries(['CASH', 'ONLINE', 'OTHER'].map((way) => {
    const rows = moves.filter((m) => wayOf(m.method) === way)
    return [way, { in: sumOf(rows.filter((m) => !m.out)), out: sumOf(rows.filter((m) => m.out)) }]
  }))
  const figures = {
    rent: { thisMonth: part('thisMonth'), older: part('older'), coming: part('coming'), total: total(rent) },
    kept, income, expenses: byType, expensesTotal: total(others), salaries: total(salaries),
    left: round2(income - total(others) - total(salaries)),
    held, flow,
    // Rent here that was paid from money held at another property, or the other way round. Nearly always 0.
    elsewhere: round2(sumOf(rent.filter((r) => r.source !== 'NEW')) - POTS.reduce((t, pot) => t + held[pot].used, 0)),
  }
  const holding = new Map()
  for (const e of events) {
    const row = holding.get(e.who) || { name: e.name, SECURITY: 0, ADVANCE: 0, BOOKING: 0 }
    row[e.pot] = round2(row[e.pot] + signed(e))
    holding.set(e.who, row)
  }
  return {
    figures,
    lists: { rent, expenses: others, salaries, held: now, holding: [...holding.values()].filter((r) => POTS.some((pot) => r[pot])).sort((a, b) => a.name.localeCompare(b.name)) },
  }
}

const flat = (value, path = '') => (value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => flat(v, path ? `${path}.${k}` : k)) : [[path, value || 0]])
// Figures that are not the same any more: [{ path, from, to }].
export const differences = (before, after) => {
  const [a, b] = [new Map(flat(before)), new Map(flat(after))]
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => (a.get(k) || 0) !== (b.get(k) || 0)).map((path) => ({ path, from: a.get(path) || 0, to: b.get(path) || 0 }))
}
