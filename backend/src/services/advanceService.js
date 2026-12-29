import { referenceUsedElsewhere } from './transactionReferences.js'
// Rent paid early: taking it, using it for rent, giving it back and adding it up.
import mongoose from 'mongoose'
import Advance from '../models/Advance.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { balanceOf, planAdvance, rentMethodFor } from '../utils/advanceRules.js'
import { groupTotals } from '../utils/expenseSummary.js'
import { dueStatusFor } from '../utils/dueState.js'
import { currentMonth } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError, isOwner, notifyStaff, notifyTenantInApp, tenantForUser } from './access.js'
import { nextReceiptNumber } from './receiptNumber.js'
import { saveOnce } from './saveOnce.js'

const OPEN_DUES = ['PENDING', 'PARTIAL', 'OVERDUE']
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const who = (user) => ({ by: user._id, byName: user.name, byRole: user.role })

// --------------------------------------------------
// USING AN ADVANCE FOR RENT
// --------------------------------------------------

// Pays this resident's unpaid rent from their advance. Each part becomes an ordinary verified payment, so
// dues, receipts and reports stay right. Safe to call at any time: with nothing to do it changes nothing.
export const applyAdvances = async (organization, tenantId) => {
  const open = { organization, tenant: tenantId, status: 'ACTIVE', balance: { $gt: 0 } }
  if (!(await Advance.exists(open))) return { applied: 0, months: [] }

  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      result = { applied: 0, months: [] }
      const advances = await Advance.find(open).sort({ receivedOn: 1, createdAt: 1 }).session(session)
      const dues = await RentDue.find({ organization, tenant: tenantId, status: { $in: OPEN_DUES } }).session(session)
      const waiting = await Payment.find({ rentDue: { $in: dues.map((d) => d._id) }, status: 'PENDING' }).select('rentDue amount').session(session).lean()
      const pending = new Map()
      for (const p of waiting) pending.set(String(p.rentDue), (pending.get(String(p.rentDue)) || 0) + p.amount)

      for (const { advance, due, amount } of planAdvance(advances, dues, pending)) {
        const now = new Date()
        const [payment] = await Payment.create([{
          organization, property: due.property, tenant: tenantId, rentDue: due._id, amount,
          method: rentMethodFor(advance.method), status: 'VERIFIED', paymentDate: now, advance: advance._id,
          notes: `Paid from advance ${advance.receiptNumber}`,
          recordedBy: advance.takenBy.by, verifiedBy: advance.takenBy.by, verifiedAt: now,
          receiptNumber: await nextReceiptNumber(organization, session),
        }], { session })

        due.paidAmount += amount
        due.status = due.paidAmount >= due.amount ? 'PAID' : 'PARTIAL'
        await due.save({ session })

        advance.used += amount
        advance.balance = balanceOf(advance)
        advance.applied.push({ amount, due: due._id, billingMonth: due.billingMonth, payment: payment._id, at: now })
        await advance.save({ session })

        result.applied += amount
        if (!result.months.includes(due.billingMonth)) result.months.push(due.billingMonth)
      }
    })
  } finally {
    await session.endSession()
  }

  if (result.applied) {
    const tenant = await Tenant.findById(tenantId)
    notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Rent paid from your advance', message: `${rupees(result.applied)} from your advance paid rent for ${result.months.join(', ')}.` })
  }
  return result
}

// For the places that create rent: a problem with an advance must never undo or block the rent itself.
// Whatever is missed is picked up by the next call and by the daily job.
export const useAdvances = async (organization, tenantIds) => {
  for (const tenantId of new Set(tenantIds.map(String))) {
    await applyAdvances(organization, tenantId).catch((error) => console.error('[advance] could not use an advance for rent:', error.message))
  }
}

export const useAllAdvances = async (organization) =>
  useAdvances(organization, await Advance.distinct('tenant', { organization, status: 'ACTIVE', balance: { $gt: 0 } }))

// --------------------------------------------------
// OWNER AND MANAGER
// --------------------------------------------------

const allowedProperties = async (user, permission) => (await accessiblePropertyIds(user, permission)).map(String)

const tenantFor = async (user, tenantId, permission) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Resident not found.', 404)
  if (!(await allowedProperties(user, permission)).includes(String(tenant.property))) throw createError('You do not have permission to do this.', 403)
  return tenant
}

const populated = (query) => query.populate('tenant', 'name phone status').populate('property', 'name')

export const listAdvances = async ({ user, tenantId, propertyId }) => {
  const allowed = await allowedProperties(user, PERMISSIONS.VIEW_PAYMENTS)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
  const filter = { organization: user.organization, property: propertyId || { $in: allowed } }
  if (tenantId) {
    // A resident who changed property keeps their whole history.
    await tenantFor(user, tenantId, PERMISSIONS.VIEW_PAYMENTS)
    delete filter.property
    filter.tenant = tenantId
  }
  const advances = await populated(Advance.find(filter)).sort({ receivedOn: -1, createdAt: -1 }).limit(300).lean()
  return { advances, balance: advances.reduce((sum, a) => sum + (a.status === 'ACTIVE' ? a.balance : 0), 0) }
}

// Only the owner, or a manager who may verify payments at this property, can take advance rent.
export const mayHandle = async (user, propertyId) => {
  if (isOwner(user)) return true
  if (user.role !== 'PROPERTY_MANAGER') return false
  return (await allowedProperties(user, PERMISSIONS.VERIFY_PAYMENTS)).includes(String(propertyId))
}

export const MAX_ADVANCE_MONTHS = 12

export const takeAdvance = async ({ user, data, key = null }) => {
  const tenant = await tenantFor(user, data.tenantId, PERMISSIONS.VERIFY_PAYMENTS)
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 409)
  const receivedOn = data.receivedOn || todayInIndia()
  if (receivedOn > todayInIndia()) throw createError('The date cannot be in the future.', 400)
  const reference = data.reference || null
  if (reference && (await referenceUsedElsewhere({ organization: user.organization, reference, tenantId: tenant._id }))) throw createError('This transaction number has already been recorded.', 409)

  const { result: advance, repeated } = await saveOnce({
    user, key, action: 'TAKE_ADVANCE', payload: data,
    work: async (session) => (await Advance.create([{
      organization: user.organization, property: tenant.property, tenant: tenant._id,
      amount: data.amount, balance: data.amount, method: data.method, reference, receivedOn, note: data.note || null,
      forMonth: data.forMonth || currentMonth(),
      takenBy: who(user), receiptNumber: await nextReceiptNumber(user.organization, session),
    }], { session }))[0],
  })
  if (repeated) {
    const saved = await populated(Advance.findById(advance._id)).lean()
    return { advance: saved, usedNow: saved.used }
  }

  const message = `${rupees(advance.amount)} advance received by ${user.name} (receipt ${advance.receiptNumber}).`
  notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Advance received', message })
  // The owner hears about money a manager takes.
  if (!isOwner(user)) {
    notifyStaff({ organization: user.organization, property: tenant.property, type: 'GENERAL', title: 'Advance taken', message: `${tenant.name}: ${message}`, external: false })
  }

  await useAdvances(user.organization, [tenant._id])
  const saved = await populated(Advance.findById(advance._id)).lean()
  return { advance: saved, usedNow: saved.used }
}

const loadAdvance = async (user, id) => {
  const advance = await Advance.findOne({ _id: id, organization: user.organization })
  if (!advance) throw createError('Advance not found.', 404)
  if (!(await allowedProperties(user, PERMISSIONS.VERIFY_PAYMENTS)).includes(String(advance.property))) throw createError('You do not have permission to do this.', 403)
  if (advance.status === 'CANCELLED') throw createError('This entry was cancelled.', 409)
  return advance
}

export const returnAdvance = async ({ user, id, data, key = null }) => {
  const found = await loadAdvance(user, id)
  const returnedOn = data.returnedOn || todayInIndia()
  if (returnedOn > todayInIndia()) throw createError('The date cannot be in the future.', 400)
  if (returnedOn < found.receivedOn) throw createError('The money cannot go back before it was received.', 400)

  // Only if the balance still covers it, even if rent used some of it a moment ago.
  const { result: saved, repeated } = await saveOnce({
    user, key, action: 'RETURN_ADVANCE', payload: { id, ...data },
    work: async (session) => {
      const changed = await Advance.findOneAndUpdate(
        { _id: found._id, status: 'ACTIVE', balance: { $gte: data.amount } },
        {
          $inc: { returned: data.amount, balance: -data.amount },
          $push: { returns: { amount: data.amount, method: data.method, returnedOn, note: data.note || null, ...who(user) } },
        },
        { returnDocument: 'after', session }
      )
      if (changed) return changed
      const now = await Advance.findById(found._id).select('balance').session(session).lean()
      throw createError(`Only ${rupees(now.balance)} of this advance is left.`, 409)
    },
  })
  if (repeated) return { advance: await populated(Advance.findById(saved._id)).lean() }
  const tenant = await Tenant.findById(saved.tenant)
  notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Advance returned', message: `${rupees(data.amount)} of your advance was returned by ${user.name}.` })
  return { advance: await populated(Advance.findById(saved._id)).lean() }
}

// What an advance paid is undone: those rent payments are marked taken back and the bills are open again.
const takeBack = async (advance, user, reason, session) => {
  let undone = 0
  for (const entry of advance.applied) {
    const payment = await Payment.findById(entry.payment).session(session)
    const due = await RentDue.findById(entry.due).session(session)
    if (payment && payment.status === 'VERIFIED') {
      payment.status = 'REJECTED'
      payment.rejectedBy = user._id
      payment.rejectedAt = new Date()
      payment.rejectionReason = reason
      await payment.save({ session })
      if (due) {
        due.paidAmount = Math.max(0, due.paidAmount - payment.amount)
        due.status = dueStatusFor(due)
        await due.save({ session })
      }
      undone += payment.amount
    }
  }
  advance.used = 0
  advance.applied = []
  advance.balance = balanceOf(advance)
  return undone
}

// Run `work` on an advance with its rent payments taken back first, all or nothing.
const withTakeBack = async (id, user, reason, work) => {
  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      const advance = await Advance.findOne({ _id: id, status: 'ACTIVE' }).session(session)
      if (!advance) throw createError('This entry was cancelled.', 409)
      const undone = await takeBack(advance, user, reason, session)
      result = await work(advance, undone, session)
      await advance.save({ session })
    })
  } finally {
    await session.endSession()
  }
  return result
}

const tellOwner = (user, tenant, title, message) => {
  if (!isOwner(user)) notifyStaff({ organization: user.organization, property: tenant.property, type: 'GENERAL', title, message: `${tenant.name}: ${message}`, external: false })
}

// Change an entry. What it had paid is taken back, then the changed entry pays again.
export const updateAdvance = async ({ user, id, data }) => {
  const found = await loadAdvance(user, id)
  const tenant = await Tenant.findById(found.tenant)
  const receivedOn = data.receivedOn ?? found.receivedOn
  if (receivedOn > todayInIndia()) throw createError('The date cannot be in the future.', 400)
  const amount = data.amount ?? found.amount
  if (amount < found.returned) throw createError(`${rupees(found.returned)} was already given back, so the amount cannot be less than that.`, 400)
  const reference = data.reference === undefined ? found.reference : data.reference || null
  if (reference && reference !== found.reference && (await referenceUsedElsewhere({ organization: user.organization, reference, tenantId: found.tenant?._id || found.tenant }))) throw createError('This transaction number has already been recorded.', 409)

  const changes = []
  for (const [field, label] of [['amount', 'amount'], ['method', 'paid by'], ['reference', 'transaction number'], ['receivedOn', 'date'], ['forMonth', 'month'], ['note', 'note']]) {
    const next = field === 'reference' ? reference : data[field]
    if (next !== undefined && String(next ?? '') !== String(found[field] ?? '')) changes.push(`${label}: ${found[field] ?? 'empty'} → ${next ?? 'empty'}`)
  }
  if (!changes.length) return { advance: await populated(Advance.findById(found._id)).lean() }

  await withTakeBack(id, user, 'Advance was changed', async (advance, undone) => {
    Object.assign(advance, {
      amount, receivedOn, reference,
      method: data.method ?? advance.method,
      forMonth: data.forMonth ?? advance.forMonth,
      note: data.note === undefined ? advance.note : data.note || null,
    })
    advance.balance = balanceOf(advance)
    advance.history.push({ ...who(user), change: changes.join('; ').slice(0, 300), undone })
  })
  await useAdvances(user.organization, [found.tenant])
  tellOwner(user, tenant, 'Advance changed', `${user.name} changed an advance (${changes.join('; ')}).`)
  notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Your advance was changed', message: `The advance with receipt ${found.receiptNumber} was changed by ${user.name}.` })
  return { advance: await populated(Advance.findById(found._id)).lean() }
}

// A wrong entry. Rent it had paid is taken back, so those bills are open again. Not once any was given back.
export const cancelAdvance = async ({ user, id, reason }) => {
  const found = await loadAdvance(user, id)
  if (found.returned > 0) throw createError('Part of this advance was given back, so it cannot be cancelled. Change the entry instead.', 409)
  const tenant = await Tenant.findById(found.tenant)
  await withTakeBack(id, user, `Advance cancelled: ${reason}`, async (advance, undone) => {
    advance.status = 'CANCELLED'
    advance.balance = 0
    advance.cancelled = { ...who(user), at: new Date(), reason }
    advance.history.push({ ...who(user), change: `Cancelled: ${reason}`.slice(0, 300), undone })
  })
  await useAdvances(user.organization, [found.tenant])
  tellOwner(user, tenant, 'Advance cancelled', `${user.name} cancelled an advance of ${rupees(found.amount)}.`)
  notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Advance entry cancelled', message: `The entry of ${rupees(found.amount)} (receipt ${found.receiptNumber}) was cancelled. Reason: ${reason}` })
  return { advance: await populated(Advance.findById(found._id)).lean() }
}

// Money taken, used and returned between two days (both included), and what is still held today.
export const advanceSummary = async ({ user, from, to, propertyId }) => {
  const allowed = await allowedProperties(user, PERMISSIONS.VIEW_PAYMENTS)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
  const advances = await populated(Advance.find({ organization: user.organization, property: propertyId || { $in: allowed }, status: 'ACTIVE' }))
    .sort({ receivedOn: -1, createdAt: -1 }).lean()

  const inPeriod = (day) => day >= from && day <= to
  const taken = advances.filter((a) => inPeriod(a.receivedOn))
  const sum = (rows) => rows.reduce((total, row) => total + row.amount, 0)

  return {
    from, to,
    taken: sum(taken),
    count: taken.length,
    used: sum(advances.flatMap((a) => a.applied).filter((x) => inPeriod(todayInIndia(new Date(x.at))))),
    returned: sum(advances.flatMap((a) => a.returns).filter((x) => inPeriod(x.returnedOn))),
    heldNow: advances.reduce((total, a) => total + a.balance, 0),
    byPerson: groupTotals(taken, (a) => String(a.takenBy.by), (a) => ({ name: a.takenBy.byName, role: a.takenBy.byRole })),
    byProperty: groupTotals(taken, (a) => String(a.property?._id), (a) => ({ name: a.property?.name })),
    entries: taken,
  }
}

// --------------------------------------------------
// RESIDENT
// --------------------------------------------------

export const myAdvances = async (user) => {
  const tenant = await tenantForUser(user)
  const advances = await Advance.find({ tenant: tenant._id, status: 'ACTIVE' }).sort({ receivedOn: -1, createdAt: -1 }).lean()
  return {
    balance: advances.reduce((sum, a) => sum + a.balance, 0),
    advances: advances.map((a) => ({
      _id: a._id, amount: a.amount, method: a.method, receivedOn: a.receivedOn, forMonth: a.forMonth, receiptNumber: a.receiptNumber,
      takenByName: a.takenBy.byName, balance: a.balance,
      applied: a.applied.map((x) => ({ amount: x.amount, billingMonth: x.billingMonth })),
      returns: a.returns.map((x) => ({ amount: x.amount, returnedOn: x.returnedOn })),
    })),
  }
}

// Used by move-in and Add resident: the same rules as taking an advance by hand.
export const recordAdvance = ({ user, tenantId, amount, method, reference, receivedOn, forMonth, note }) =>
  takeAdvance({ user, data: { tenantId, amount, method, reference, receivedOn, forMonth, note } })

// The month after the given 'YYYY-MM'.
export const monthAfter = (month) => {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}
