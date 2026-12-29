// Two ways to change what a month's rent still needs, both with a note:
//   adjustDue          a discount (takes money off) or an adjustment (takes off or adds)
//   adjustFromSecurity the held security pays the rent while the resident still lives here
import { recordChange } from './changeLogService.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import PriceChange from '../models/PriceChange.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { dueStatusFor } from '../utils/dueState.js'
import { accessiblePropertyIds, createError } from './access.js'
import { DEPOSIT_ADJUSTED_NOTE } from './monthlyCollection.js'
import { nextReceiptNumber } from './receiptNumber.js'
import { saveOnce } from './saveOnce.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`

const dueFor = async (user, dueId, permission) => {
  const due = await RentDue.findOne({ _id: dueId, organization: user.organization, status: { $ne: 'CANCELLED' } })
  if (!due) throw createError('That month’s bill was not found.', 404)
  const allowed = (await accessiblePropertyIds(user, permission)).map(String)
  if (!allowed.includes(String(due.property))) throw createError('You do not have permission to do this here.', 403)
  return due
}

const waitingOn = async (due, session) =>
  (await Payment.find({ rentDue: due._id, status: 'PENDING' }).select('amount').session(session).lean()).reduce((s, p) => s + p.amount, 0)

export const adjustDue = async ({ user, key = null, dueId, kind, change, note }) => {
  await dueFor(user, dueId, PERMISSIONS.EDIT_DUES)
  // A discount always takes money off, whichever sign was typed.
  const delta = kind === 'DISCOUNT' ? -Math.abs(change) : change
  const { result: due, repeated } = await saveOnce({
    user, key, action: 'ADJUST_DUE', payload: { dueId, kind, change, note },
    work: async (session) => {
      const due = await RentDue.findOne({ _id: dueId, status: { $ne: 'CANCELLED' } }).session(session)
      if (!due) throw createError('That month’s bill was not found.', 404)
      const before = due.amount
      const after = Math.round((before + delta) * 100) / 100
      if (after < due.paidAmount) throw createError(`${rupees(due.paidAmount)} is already paid, so the rent cannot go below that.`, 409)

      due.amount = after
      due.status = dueStatusFor(due)
      due.adjustments.push({ kind, change: delta, note, by: user._id, byName: user.name })
      await due.save({ session })

      const tenant = await Tenant.findById(due.tenant).select('name').session(session).lean()
      await PriceChange.create([{
        organization: due.organization, property: due.property, kind: 'DUE_ADJUSTMENT', tenant: due.tenant, tenantName: tenant?.name,
        before: { billingMonth: due.billingMonth, amount: before }, after: { billingMonth: due.billingMonth, amount: after, type: kind, note },
        changedBy: user._id, changedByName: user.name,
      }], { session })
      return due
    },
  })
  if (repeated) return due
  const tenant = await Tenant.findById(due.tenant).select('name').lean()
  await recordChange({ user, area: 'RENT', property: due.property, action: `${kind === 'DISCOUNT' ? 'Discount' : 'Change'} of ₹${Math.abs(delta)} on ${due.billingMonth} rent for ${tenant?.name || 'a resident'}. Reason: ${note}` })
  return due
}

export const adjustFromSecurity = async ({ user, key = null, dueId, amount, note }) => {
  if (!['BUSINESS_OWNER', 'PROPERTY_MANAGER'].includes(user.role)) throw createError('Only the owner or a manager can use the security.', 403)
  await dueFor(user, dueId, PERMISSIONS.VERIFY_PAYMENTS)

  const { result, repeated } = await saveOnce({
    user, key, action: 'FROM_SECURITY', payload: { dueId, amount, note },
    work: async (session) => {
      const due = await RentDue.findById(dueId).session(session)
      const left = due.amount - due.paidAmount - (await waitingOn(due, session))
      if (amount > left) throw createError(`That month has only ${rupees(Math.max(0, left))} left to pay.`, 409)

      // The money leaves the security first, and only if enough is still held.
      const deposit = await Deposit.findOneAndUpdate(
        { organization: due.organization, tenant: due.tenant, status: 'HELD', $expr: { $gte: [{ $subtract: ['$amount', { $ifNull: ['$adjusted', 0] }] }, amount] } },
        { $inc: { adjusted: amount } },
        { returnDocument: 'after', session },
      )
      if (!deposit) {
        const held = await Deposit.findOne({ organization: due.organization, tenant: due.tenant, status: 'HELD' }).session(session).lean()
        const left = held ? Number(held.amount || 0) - Number(held.adjusted || 0) : 0
        if (left <= 0) throw createError('There is no security held for this resident.', 409)
        throw createError(`Only ${rupees(left)} of the security is left.`, 409)
      }

      const [payment] = await Payment.create([{
        organization: due.organization, property: due.property, tenant: due.tenant, rentDue: due._id, amount,
        method: 'CASH', status: 'VERIFIED', paymentDate: new Date(), notes: `${DEPOSIT_ADJUSTED_NOTE}: ${note}`,
        recordedBy: user._id, verifiedBy: user._id, verifiedAt: new Date(), receiptNumber: await nextReceiptNumber(due.organization, session),
      }], { session })

      due.paidAmount += amount
      due.status = dueStatusFor(due)
      await due.save({ session })

      deposit.adjustments.push({ due: due._id, payment: payment._id, billingMonth: due.billingMonth, amount, note, by: user._id, byName: user.name })
      await deposit.save({ session })
      return { payment, due, securityLeft: deposit.amount - deposit.adjusted }
    },
  })
  if (repeated) return result
  const who = await Tenant.findById(result.due.tenant).select('name').lean()
  await recordChange({ user, area: 'SECURITY', property: result.due.property, action: `₹${amount} of ${who?.name || 'a resident'}'s security used for ${result.due.billingMonth} rent. Reason: ${note}` })
  return result
}
