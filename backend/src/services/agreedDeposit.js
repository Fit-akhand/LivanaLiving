import Booking from '../models/Booking.js'

// The deposit this resident agreed to: from the deposit record, otherwise from the booking they moved in on,
// or, for older records, what was received. null = not known.
export const agreedDepositOf = async (tenantId, record) => {
  if (record?.agreedAmount) return record.agreedAmount
  const booking = await Booking.findOne({ tenant: tenantId, status: 'COMPLETED' }).sort({ checkedInAt: -1 }).select('depositAmount').lean()
  return booking?.depositAmount || record?.amount || (booking ? 0 : null)
}
