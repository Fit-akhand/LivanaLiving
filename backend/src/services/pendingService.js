// What residents still have to pay: rent + security still to come. The one place this is worked out, so the
// dashboard, the Rent page, Collect rent, the resident cards and the property cards always agree.
//
// Rent counts bills up to `month` (this month unless another is chosen), not later ones. Security still to come is
// what was agreed minus what was received. Residents who have left are not counted.
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { currentMonth } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'

const id = (value) => String(value?._id || value)
export const UNPAID = ['PENDING', 'PARTIAL', 'OVERDUE']

// The full security: from the record, else the booking they moved in on, else what was received.
export const agreedSecurity = (deposit, bookedAmount = null) => deposit?.agreedAmount || bookedAmount || deposit?.amount || 0
export const securityLeft = (deposit, bookedAmount = null) =>
  deposit?.status === 'SETTLED' ? 0 : Math.max(0, agreedSecurity(deposit, bookedAmount) - (deposit?.amount || 0))
export const isOverdue = (due, today = todayInIndia()) => due.status === 'OVERDUE' || todayInIndia(new Date(due.dueDate)) < today

const staying = ({ organization, propertyIds, tenantIds }) =>
  Tenant.find({ organization, status: { $ne: 'LEFT' }, ...(propertyIds ? { property: { $in: propertyIds } } : {}), ...(tenantIds ? { _id: { $in: tenantIds } } : {}) })
    .select('name phone property moveInDate').lean()

const securityOf = async (tenants) => {
  const ids = tenants.map((t) => t._id)
  const deposits = new Map((await Deposit.find({ tenant: { $in: ids } }).select('tenant amount agreedAmount status').lean()).map((d) => [id(d.tenant), d]))
  const unknown = ids.filter((t) => !deposits.get(id(t))?.agreedAmount)
  const bookings = unknown.length ? await Booking.find({ tenant: { $in: unknown }, status: 'COMPLETED' }).sort({ checkedInAt: 1 }).select('tenant depositAmount').lean() : []
  // The latest move-in counts.
  const booked = new Map(bookings.map((b) => [id(b.tenant), b.depositAmount]))
  return new Map(tenants.map((t) => {
    const deposit = deposits.get(id(t))
    const agreed = agreedSecurity(deposit, booked.get(id(t)))
    return [id(t), { agreed, received: deposit?.amount || 0, left: securityLeft(deposit, booked.get(id(t))), settled: deposit?.status === 'SETTLED' }]
  }))
}

// Give the properties, or the residents. The answer: the open bills, and one row per resident who owes something.
export const pendingOf = async ({ organization, propertyIds = null, tenantIds = null, month = currentMonth() }) => {
  const tenants = await staying({ organization, propertyIds, tenantIds })
  const [security, dues] = await Promise.all([
    securityOf(tenants),
    RentDue.find({ organization, tenant: { $in: tenants.map((t) => t._id) }, status: { $in: UNPAID }, billingMonth: { $lte: month } })
      .select('property tenant amount paidAmount dueDate billingMonth status').sort({ dueDate: 1 }).lean(),
  ])
  const today = todayInIndia()
  const bills = dues.map((d) => ({ ...d, left: d.amount - d.paidAmount, overdue: isOverdue(d, today) })).filter((d) => d.left > 0)

  const residents = new Map(tenants.map((t) => [id(t), {
    tenant: t._id, name: t.name, phone: t.phone, property: t.property, rent: 0, security: security.get(id(t)).left,
    agreed: security.get(id(t)).agreed, received: security.get(id(t)).received, total: security.get(id(t)).left, overdue: false, since: null, movedIn: t.moveInDate,
  }]))
  for (const bill of bills) {
    const row = residents.get(id(bill.tenant))
    row.rent += bill.left
    row.total += bill.left
    row.overdue ||= bill.overdue
    row.since ||= bill.dueDate
  }
  return { bills, residents }
}

export const pendingTotals = (residents, property = null) => {
  const totals = { rent: 0, security: 0, total: 0 }
  for (const row of residents.values()) {
    if (property && id(row.property) !== id(property)) continue
    for (const key of Object.keys(totals)) totals[key] += row[key]
  }
  return totals
}
