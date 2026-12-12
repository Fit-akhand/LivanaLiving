// A transaction number (UTR) may be used again by the same resident, because one transfer can pay rent,
// security and advance rent together. It is refused when somebody else already used it.
import Advance from '../models/Advance.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'

export const referenceUsedByOther = async ({ organization, reference, tenantId }) => {
  const value = reference?.trim()
  if (!value) return false
  // Without a resident, any use counts.
  const others = tenantId ? { tenant: { $ne: tenantId } } : {}
  const found = await Promise.all([
    Payment.exists({ organization, transactionReference: value, status: { $in: ['PENDING', 'VERIFIED'] }, ...others }),
    Advance.exists({ organization, reference: value, status: 'ACTIVE', ...others }),
    Deposit.exists({ organization, 'receipts.reference': value, ...others }),
    Booking.exists({ organization, 'receipts.reference': value, ...others }),
  ])
  return found.some(Boolean)
}
