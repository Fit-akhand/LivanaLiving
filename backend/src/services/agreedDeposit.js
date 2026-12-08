import Booking from '../models/Booking.js'

// The deposit this resident agreed to: from the deposit record, otherwise from the booking they moved in on
// (no record exists until some money is received). null = not known.
export const agreedDepositOf = async (tenantId, record) => {
  const recorded = record?.agreedAmount || record?.amount
  if (recorded) return recorded
  const booking = await Booking.findOne({ tenant: tenantId, status: 'COMPLETED' }).sort({ checkedInAt: -1 }).select('depositAmount').lean()
  return booking?.depositAmount ?? null
}
