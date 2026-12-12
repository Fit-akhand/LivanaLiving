// One definition of "collected in a month", used by the dashboard and the reports so they always agree:
//   rent paid for that month's bills (whenever the money actually came)
//   + security deposit received in that month.
// Rent paid out of a deposit at move-out is not counted again: the deposit was counted when it was received.
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { dayRange } from '../utils/moneyDates.js'

export const DEPOSIT_ADJUSTED_NOTE = 'Adjusted from security deposit'
// Rent taken from a deposit: the note is exactly this, or this followed by the reason.
export const isDepositAdjusted = (notes) => String(notes || '').startsWith(DEPOSIT_ADJUSTED_NOTE)

const monthOfDay = (day) => String(day).slice(0, 7)

// Rows of { month, property, rent, security } for the given months (YYYY-MM).
export const collectionRows = async ({ organization, propertyIds, months }) => {
  if (!propertyIds.length || !months.length) return []
  const rows = new Map()
  const add = (month, property, field, amount) => {
    const key = `${month}|${property}`
    if (!rows.has(key)) rows.set(key, { month, property: String(property), rent: 0, security: 0 })
    rows.get(key)[field] += amount
  }

  const rent = await Payment.aggregate([
    { $match: { organization, property: { $in: propertyIds }, status: 'VERIFIED', notes: { $not: new RegExp(`^${DEPOSIT_ADJUSTED_NOTE}`) } } },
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
    for (const [day, amount] of parts) if (wanted.has(monthOfDay(day))) add(monthOfDay(day), d.property, 'security', amount)
  }
  return [...rows.values()]
}

export const collectedIn = (rows, month, property = null) =>
  rows.filter((r) => r.month === month && (!property || r.property === String(property))).reduce((sum, r) => sum + r.rent + r.security, 0)

export const monthDayRange = (month) => ({ from: dayRange(`${month}-01`).start })
