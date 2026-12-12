// Fixing a payment that was recorded wrongly: its amount, how it was paid, its date, or which month's bill it pays.
// Only the owner, or a manager who may verify payments. Everything it changes is kept on the payment.
import mongoose from 'mongoose'
import Advance from '../models/Advance.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { dueStatusFor } from '../utils/dueState.js'
import { todayInIndia } from '../utils/passRules.js'
import { isDepositAdjusted } from './monthlyCollection.js'
import { useAdvances } from './advanceService.js'
import { accessiblePropertyIds, createError } from './access.js'
import { referenceUsedByOther } from '../utils/transactionReferences.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`

// Why a payment cannot be fixed here, or null.
export const uncorrectable = (payment) => {
  if (payment.advance) return 'This rent was paid from an advance. Change the advance instead.'
  if (payment.method === 'ONLINE') return 'A bank transfer or online payment cannot be changed here. Reject it and record it again.'
  if (isDepositAdjusted(payment.notes)) return 'Rent taken from the security deposit cannot be changed here.'
  if (payment.status === 'REJECTED') return 'A rejected payment cannot be changed.'
  return null
}

export const correctPayment = async ({ user, paymentId, data }) => {
  const first = await Payment.findOne({ _id: paymentId, organization: user.organization })
  if (!first) throw createError('Payment not found.', 404)
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VERIFY_PAYMENTS)).map(String)
  if (!allowed.includes(String(first.property))) throw createError('You do not have permission to fix payments here.', 403)
  const blocked = uncorrectable(first)
  if (blocked) throw createError(blocked, 409)
  if (data.paymentDate && data.paymentDate > todayInIndia()) throw createError('The date cannot be in the future.', 400)

  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      const payment = await Payment.findOne({ _id: paymentId }).session(session)
      const oldDue = await RentDue.findById(payment.rentDue).session(session)
      const newDue = data.rentDueId && String(data.rentDueId) !== String(oldDue._id)
        ? await RentDue.findOne({ _id: data.rentDueId, organization: user.organization, tenant: payment.tenant, status: { $ne: 'CANCELLED' } }).session(session)
        : oldDue
      if (!newDue) throw createError('That month’s bill was not found for this resident.', 404)

      const amount = data.amount ?? payment.amount
      const method = data.method ?? payment.method
      const paymentDate = data.paymentDate ? new Date(`${data.paymentDate}T00:00:00+05:30`) : payment.paymentDate
      const reference = data.transactionReference === undefined ? payment.transactionReference : data.transactionReference || null
      if (method === 'UPI' && reference && reference !== payment.transactionReference
        && (await referenceUsedByOther({ organization: user.organization, reference, tenantId: payment.tenant }))) {
        throw createError('A payment with this transaction reference already exists.', 409)
      }

      // Take the old amount off its bill, then put the fixed amount on the right bill.
      const counted = payment.status === 'VERIFIED'
      if (counted) {
        oldDue.paidAmount = Math.max(0, oldDue.paidAmount - payment.amount)
        oldDue.status = dueStatusFor(oldDue)
        await oldDue.save({ session })
      }
      const target = String(newDue._id) === String(oldDue._id) ? oldDue : newDue
      const room = target.amount - target.paidAmount
      if (amount > room) throw createError(`That bill has only ${rupees(room)} left to pay.`, 409)
      if (counted) {
        target.paidAmount += amount
        target.status = dueStatusFor(target)
        await target.save({ session })
      }

      const before = { amount: payment.amount, method: payment.method, paymentDate: payment.paymentDate, rentDue: payment.rentDue, billingMonth: oldDue.billingMonth, transactionReference: payment.transactionReference }
      Object.assign(payment, { amount, method, paymentDate, transactionReference: reference, rentDue: target._id })
      payment.corrections.push({ by: user._id, byName: user.name, before, after: { amount, method, paymentDate, rentDue: target._id, billingMonth: target.billingMonth, transactionReference: reference } })
      await payment.save({ session })
      result = payment
    })
  } finally {
    await session.endSession()
  }
  // A smaller payment leaves rent open that an advance may now pay.
  await useAdvances(user.organization, [first.tenant])
  return result
}

// Used by screens that show an advance's payments as rent rows.
export const advanceOfPayment = (paymentId) => Advance.findOne({ 'applied.payment': paymentId }).select('_id receiptNumber').lean()
