// Transaction numbers of money the app has already recorded as received. Bank matching uses them so that such
// money is not listed as unclaimed. Only the numbers are returned: no names or amounts.
import Advance from '../models/Advance.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, createError } from './access.js'

export const listRecordedReferences = async ({ user }) => {
  const allowed = await accessiblePropertyIds(user, PERMISSIONS.VERIFY_PAYMENTS)
  if (!allowed.length) throw createError('You are not authorized to verify payments.', 403)

  // The whole business, not only this user's properties: one bank account may receive money for several.
  const organization = user.organization
  const lists = await Promise.all([
    Payment.distinct('transactionReference', { organization, status: 'VERIFIED' }),
    Booking.distinct('receipts.reference', { organization }),
    Deposit.distinct('receipts.reference', { organization }),
    Advance.distinct('reference', { organization, status: 'ACTIVE' }),
  ])
  return { references: [...new Set(lists.flat().filter(Boolean))] }
}
