// What each saved entry says about money on a day: used to lock a closed month, and to know which month the
// money belongs to. Pure rules, no database.
import { payerKey } from './expenseRules.js'
import { todayInIndia } from './passRules.js'

export const TOKEN_NOTE = 'Booking token'
export const FROM_SECURITY_NOTE = 'Adjusted from security deposit'

const id = (value) => (value ? String(value._id || value) : '')
const dayOf = (value) => (value ? todayInIndia(new Date(value)) : null)
export const round2 = (n) => Math.round(n * 100) / 100

// A booking token is the resident's money until they move in: as rent it counts on the day of the move-in,
// when this payment was made, and not on the day the token was taken.
export const rentDayOf = (payment) => dayOf(payment.notes === TOKEN_NOTE ? payment.createdAt || new Date() : payment.paymentDate)

// Where the money of a rent payment came from.
export const rentSourceOf = (payment) => {
  if (payment.advance) return 'ADVANCE'
  if (payment.notes === TOKEN_NOTE) return 'BOOKING'
  return String(payment.notes || '').startsWith(FROM_SECURITY_NOTE) ? 'SECURITY' : 'NEW'
}

// The parts a security came in. Older records have one amount and no parts. A part taken over from the
// booking token is dated by the move-in.
export const securityParts = (deposit) => {
  const parts = deposit.receipts?.length ? deposit.receipts : deposit.amount > 0 ? [{ _id: deposit._id, amount: deposit.amount, method: deposit.method, receivedOn: deposit.receivedOn }] : []
  return parts.map((p) => ({ id: id(p._id), amount: p.amount, method: p.method, reference: p.reference || null, token: p.note === TOKEN_NOTE, day: p.note === TOKEN_NOTE ? dayOf(deposit.createdAt || new Date()) : p.receivedOn }))
}

// Security the resident did not get back when it was settled: damages and what was forfeited.
export const securityKept = (deposit) => {
  const s = deposit.settlement
  if (deposit.status !== 'SETTLED' || !s?.settledOn) return 0
  return Math.max(0, round2(deposit.amount - (deposit.adjusted || 0) - (s.rentAdjusted || 0) - (s.refundAmount || 0)))
}
export const tokenKept = (booking) =>
  (booking.status !== 'CANCELLED' ? 0 : Math.max(0, round2((booking.receipts || []).reduce((t, r) => t + r.amount, 0) - (booking.refund?.amount || 0))))

const fact = (property, day, ...words) => ({ property: id(property), day, text: words.map((w) => (w == null ? '' : String(w))).join('|') })

// One line for every sum of money an entry stands for. Two versions of an entry with the same lines say the
// same about money, whatever else changed (a photo, a receipt number, a check).
export const FACTS = {
  Payment: (p) => (['PENDING', 'VERIFIED'].includes(p.status || 'PENDING') ? [fact(p.property, rentDayOf(p), 'rent', p.amount, p.method, p.status || 'PENDING', id(p.rentDue), p.transactionReference)] : []),
  Deposit: (d) => [
    ...securityParts(d).map((part) => fact(d.property, part.day, 'security', part.amount, part.method, part.reference)),
    ...(d.settlement?.settledOn ? [fact(d.property, d.settlement.settledOn, 'settled', securityKept(d), d.settlement.refundAmount || 0, d.settlement.refundMethod)] : []),
  ],
  Advance: (a) => (a.status === 'CANCELLED' ? [] : [
    fact(a.property, a.receivedOn, 'advance', a.amount, a.method, a.reference),
    ...(a.returns || []).map((r) => fact(a.property, r.returnedOn, 'advance back', r.amount, r.method)),
  ]),
  Booking: (b) => [
    ...(b.receipts || []).map((r) => fact(b.property, r.receivedOn, 'booking', r.amount, r.method, r.reference)),
    ...(b.status === 'CANCELLED' && b.receipts?.length ? [fact(b.property, b.refund?.on || dayOf(b.cancelledAt), 'cancelled', tokenKept(b), b.refund?.amount || 0, b.refund?.method)] : []),
  ],
  Expense: (e) => (e.status === 'VOIDED' ? [] : [
    fact(e.property, dayOf(e.expenseDate), 'expense', e.amount, e.paymentMethod, e.category, e.otherType, e.paidTo, e.description, e.transactionNumber, payerKey(e.paidBy), e.paidBy?.name, id(e.salaryOf?.employee), e.salaryOf?.month),
  ]),
}

// The lines that are in one version and not in the other.
export const changedFacts = (before, after) => {
  const key = (f) => [f.property, f.day, f.text].join('~')
  const left = new Map()
  for (const f of before) left.set(key(f), [...(left.get(key(f)) || []), f])
  const added = []
  for (const f of after) if (left.get(key(f))?.length) left.get(key(f)).pop(); else added.push(f)
  return [...[...left.values()].flat(), ...added]
}

const at = (doc, path) => path.split('.').reduce((o, k) => o?.[k], doc)
const put = (doc, path, value) => {
  const keys = path.split('.')
  const last = keys.pop()
  let o = doc
  for (const k of keys) o = o[k] ??= {}
  o[last] = value
}
// What a stored record looks like after an update, for the few operators the app uses. Anything else is
// refused, so that an update nobody thought about cannot slip past a closed month.
export const afterUpdate = (doc, update) => {
  if (Array.isArray(update)) throw new Error('Money records cannot be changed with a pipeline.')
  const next = { ...doc }
  const own = (path) => { const [top] = path.split('.'); if (next[top] === doc[top] && next[top] && typeof next[top] === 'object' && !(next[top] instanceof Date) && !next[top]._bsontype) next[top] = structuredClonePlain(next[top]) }
  for (const [key, change] of Object.entries(update || {})) {
    if (!key.startsWith('$')) { next[key] = change; continue }
    if (key === '$setOnInsert') continue
    for (const [path, value] of Object.entries(change)) {
      if (path.includes('$')) continue // a part of a list of bills
      own(path)
      if (key === '$set') put(next, path, value)
      else if (key === '$unset') put(next, path, undefined)
      else if (key === '$inc') put(next, path, (at(next, path) || 0) + value)
      else if (key === '$push' || key === '$addToSet') put(next, path, [...(at(next, path) || []), ...(value?.$each || [value])])
      else throw new Error(`Money records cannot be changed with ${key}.`)
    }
  }
  return next
}
const structuredClonePlain = (value) => (Array.isArray(value) ? [...value] : { ...value })
