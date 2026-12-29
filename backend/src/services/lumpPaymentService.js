// One amount for many months: shared over the resident's unpaid months, oldest first, with one payment
// (and so one receipt) per month.
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, createError } from './access.js'
import { notifyPaymentOutcome } from './eventMessaging.js'
import { createPaymentIn, verifyPaymentIn } from './paymentService.js'
import { saveOnce } from './saveOnce.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const round = (n) => Math.round(n * 100) / 100

// Money already waiting to be verified is left out of what is still unpaid.
export const unpaidMonths = async (organization, tenantId, session = null) => {
  const dues = await RentDue.find({ organization, tenant: tenantId, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }).sort({ billingMonth: 1 }).session(session).lean()
  const waiting = await Payment.find({ organization, rentDue: { $in: dues.map((d) => d._id) }, status: 'PENDING' }).select('rentDue amount').session(session).lean()
  return dues
    .map((due) => ({ due, left: round(due.amount - due.paidAmount - waiting.filter((p) => String(p.rentDue) === String(due._id)).reduce((s, p) => s + p.amount, 0)) }))
    .filter((row) => row.left > 0)
}

export const shareAmount = (rows, amount) => {
  let remaining = round(amount)
  const shares = []
  for (const row of rows) {
    if (remaining <= 0) break
    const part = Math.min(row.left, remaining)
    shares.push({ ...row, amount: part })
    remaining = round(remaining - part)
  }
  return { shares, extra: remaining }
}

// All the months are saved together or not at all, and once for one form.
export const collectMany = async ({ user, key = null, tenantId, amount, method, transactionReference, paymentDate, notes, verify }) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization }).select('property name')
  if (!tenant) throw createError('Resident not found.', 404)
  const may = async (permission) => (await accessiblePropertyIds(user, permission)).map(String).includes(String(tenant.property))
  if (!(await may(PERMISSIONS.COLLECT_RENT))) throw createError('You do not have permission to collect rent here.', 403)
  if (verify && (user.role === 'STAFF' || user.isSupport || !(await may(PERMISSIONS.VERIFY_PAYMENTS)))) {
    throw createError('You do not have permission to verify payments.', 403)
  }

  const { result, repeated } = await saveOnce({
    user, key, action: 'COLLECT_MANY', payload: { tenantId, amount, method, transactionReference, paymentDate, notes, verify },
    work: async (session) => {
      const rows = await unpaidMonths(user.organization, tenant._id, session)
      const { shares, extra } = shareAmount(rows, amount)
      if (!shares.length) throw createError('There is no unpaid rent. Take this money as advance rent.', 409)
      if (extra > 0) {
        throw createError(`The unpaid rent is only ${rupees(round(amount - extra))}. Take the extra ${rupees(extra)} as advance rent.`, 400)
      }
      const payments = []
      for (const share of shares) {
        const made = await createPaymentIn(session, {
          user,
          paymentData: { rentDueId: share.due._id, amount: share.amount, method, transactionReference, paymentDate, notes },
        })
        payments.push(verify ? await verifyPaymentIn(session, { user, paymentId: made._id }) : made)
      }
      return {
        payments: payments.map((p) => p.toObject()),
        shares: shares.map((s) => ({ billingMonth: s.due.billingMonth, amount: s.amount })),
      }
    },
  })
  if (verify && !repeated) for (const payment of result.payments) await notifyPaymentOutcome(payment, 'VERIFIED')
  return result
}
