// One definition of "rent collected in a month", used by the dashboard and the reports so they always agree:
// rent paid for that month's bills, whenever the money actually came. Security received in the month is kept
// apart: it is held for the resident and given back, so it is never income.
// Rent paid out of a deposit at move-out is not counted as rent collected: that money came in as security.
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { dayRange } from '../utils/moneyDates.js'
import { FROM_SECURITY_NOTE } from '../utils/moneyFacts.js'

export const DEPOSIT_ADJUSTED_NOTE = FROM_SECURITY_NOTE
// Rent taken from a deposit: the note is exactly this, or this followed by the reason.
export const isDepositAdjusted = (notes) => String(notes || '').startsWith(DEPOSIT_ADJUSTED_NOTE)

const monthOfDay = (day) => String(day).slice(0, 7)

// Rows of { month, property, rent, security } for the given months (YYYY-MM).
// `until` (YYYY-MM-DD, optional) counts only money that came in up to that day, to compare a running month
// with the same days of an earlier one.
export const collectionRows = async ({ organization, propertyIds, months, until = null }) => {
  if (!propertyIds.length || !months.length) return []
  const rows = new Map()
  const add = (month, property, field, amount) => {
    const key = `${month}|${property}`
    if (!rows.has(key)) rows.set(key, { month, property: String(property), rent: 0, security: 0 })
    rows.get(key)[field] += amount
  }

  const rent = await Payment.aggregate([
    { $match: { organization, property: { $in: propertyIds }, status: 'VERIFIED', notes: { $not: new RegExp(`^${DEPOSIT_ADJUSTED_NOTE}`) }, ...(until ? { paymentDate: { $lt: dayRange(until).end } } : {}) } },
    { $lookup: { from: RentDue.collection.name, localField: 'rentDue', foreignField: '_id', as: 'due' } },
    { $unwind: '$due' },
    { $match: { 'due.billingMonth': { $in: months } } },
    { $group: { _id: { month: '$due.billingMonth', property: '$property' }, amount: { $sum: '$amount' } } },
  ])
  for (const r of rent) add(r._id.month, r._id.property, 'rent', r.amount)

  const first = `${[...months].sort()[0]}-01`
  const last = `${[...months].sort().at(-1)}-31`
  const deposits = await Deposit.find({
    organization, property: { $in: propertyIds },
    $or: [{ 'receipts.receivedOn': { $gte: first, $lte: last } }, { receivedOn: { $gte: first, $lte: last } }],
  }).select('property amount receivedOn receipts').lean()
  const wanted = new Set(months)
  for (const d of deposits) {
    // A deposit kept before parts were recorded has one date and one amount.
    const parts = d.receipts?.length ? d.receipts.map((r) => [r.receivedOn, r.amount]) : [[d.receivedOn, d.amount]]
    for (const [day, amount] of parts) if (wanted.has(monthOfDay(day)) && (!until || String(day) <= until)) add(monthOfDay(day), d.property, 'security', amount)
  }
  return [...rows.values()]
}

const pick = (rows, month, property) => rows.filter((r) => r.month === month && (!property || r.property === String(property)))
// Rent collected for a month's bills: the money that counts as earned.
export const rentCollectedIn = (rows, month, property = null) => pick(rows, month, property).reduce((sum, r) => sum + r.rent, 0)
// Security received in a month: held for residents, shown apart and never counted as income.
export const securityReceivedIn = (rows, month, property = null) => pick(rows, month, property).reduce((sum, r) => sum + r.security, 0)

export const monthDayRange = (month) => ({ from: dayRange(`${month}-01`).start })
