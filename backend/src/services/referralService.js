import Enquiry from '../models/Enquiry.js'
import Expense from '../models/Expense.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { normalizePhone } from '../messaging/phone.js'
import { planCredit, referralState } from '../utils/referralRules.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, notifyTenantInApp } from './access.js'
import { payerFor } from './expensePayerService.js'

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`
const lastTen = (phone) => String(phone || '').replace(/\D/g, '').slice(-10)
const OPEN_DUES = ['PENDING', 'PARTIAL', 'OVERDUE']

// Checks who referred a lead: one of your residents, or anyone else by name and mobile number.
export const buildReferral = async ({ user, input, referredPhone, current = null }) => {
  if (!input) return current
  const reward = input.reward ?? current?.reward ?? 0
  let tenant = null
  let name = (input.name || '').trim()
  let phone = (input.phone || '').trim()

  if (input.tenantId) {
    tenant = await Tenant.findOne({ _id: input.tenantId, organization: user.organization }).select('name phone property status')
    if (!tenant) throw createError('The referring resident was not found.', 404)
    await checkPropertyAccess({ user, propertyId: tenant.property, permission: PERMISSIONS.VIEW_TENANTS })
    if (tenant.status === 'LEFT' && String(current?.tenant) !== String(tenant._id)) throw createError('That resident has moved out.', 400)
    name = tenant.name
    phone = tenant.phone
  } else {
    if (name.length < 2) throw createError('Enter the name of the person who referred them.', 400)
    const valid = normalizePhone(phone)
    if (!valid) throw createError('Enter the referrer’s 10-digit mobile number.', 400)
    phone = valid
  }
  if (referredPhone && lastTen(phone) === lastTen(referredPhone)) throw createError('A person cannot refer themselves.', 400)

  const applied = current?.applied || 0
  if (applied > 0) {
    const sameReferrer = tenant ? String(current.tenant) === String(tenant._id) : !current.tenant && lastTen(current.phone) === lastTen(phone)
    if (!sameReferrer) throw createError('Part of this reward has been given, so the referrer cannot be changed.', 409)
    if (reward < applied) throw createError(`${rupees(applied)} has already been given.`, 400)
  }
  return { tenant: tenant?._id || null, name, phone, reward, applied, history: current?.history || [] }
}

// Giving a reward moves money, so only the owner or a manager who verifies payments may do it.
const mayGive = async (user, propertyId) => {
  if (user.role === 'BUSINESS_OWNER') return true
  if (user.role !== 'PROPERTY_MANAGER') return false
  return checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.VERIFY_PAYMENTS }).then(() => true, () => false)
}

const pendingFor = async (dueIds) => {
  const rows = await Payment.find({ rentDue: { $in: dueIds }, status: 'PENDING' }).select('rentDue amount').lean()
  const map = new Map()
  for (const p of rows) map.set(String(p.rentDue), (map.get(String(p.rentDue)) || 0) + p.amount)
  return map
}

export const listReferrals = async ({ user, propertyId }) => {
  const allowed = (await accessiblePropertyIds(user, [PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS])).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)

  const leads = await Enquiry.find({ organization: user.organization, property: propertyId || { $in: allowed }, 'referral.name': { $ne: null } })
    .select('name phone status property referral createdAt')
    .populate('property', 'name')
    .populate('referral.tenant', 'name phone property status')
    .sort({ createdAt: -1 })
    .limit(300)
    .lean()

  const items = []
  for (const lead of leads) {
    const tenant = lead.referral.tenant
    const state = referralState(lead)
    // The resident may live in another property; giving the reward is checked against theirs.
    const canGive = state === 'DUE' && (await mayGive(user, tenant?.property || lead.property?._id))
    let pendingRent = null
    if (canGive && tenant) {
      const dues = await RentDue.find({ tenant: tenant._id, status: { $in: OPEN_DUES } }).lean()
      const pending = await pendingFor(dues.map((d) => d._id))
      pendingRent = planCredit(Number.MAX_SAFE_INTEGER, dues, pending).reduce((sum, p) => sum + p.amount, 0)
    }
    items.push({
      _id: lead._id,
      lead: { name: lead.name, phone: lead.phone, status: lead.status },
      property: lead.property,
      referrer: { tenantId: tenant?._id || null, name: tenant?.name || lead.referral.name, phone: tenant?.phone || lead.referral.phone },
      reward: lead.referral.reward,
      applied: lead.referral.applied,
      history: lead.referral.history,
      state,
      canGive,
      pendingRent,
    })
  }
  return { items }
}

const loadEarned = async (user, enquiryId) => {
  const lead = await Enquiry.findOne({ _id: enquiryId, organization: user.organization })
  if (!lead?.referral?.name) throw createError('Referral not found.', 404)
  await checkPropertyAccess({ user, propertyId: lead.property, permission: [PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS] })
  const state = referralState(lead)
  if (state === 'GIVEN') throw createError('This reward has already been given.', 409)
  if (state !== 'DUE') throw createError('The reward is earned only after the referred person moves in.', 409)
  return lead
}

// Marks part of a reward as given, only if nobody else has done so in the meantime.
const reserve = async (lead, amount) => {
  const result = await Enquiry.updateOne(
    { _id: lead._id, 'referral.applied': lead.referral.applied },
    { $inc: { 'referral.applied': amount } }
  )
  if (!result.modifiedCount) throw createError('This reward was just updated by someone else. Refresh and try again.', 409)
}
const release = (lead, amount) => Enquiry.updateOne({ _id: lead._id }, { $inc: { 'referral.applied': -amount } })
const remember = (lead, entry) => Enquiry.updateOne({ _id: lead._id }, { $push: { 'referral.history': entry } })

// Takes the reward off the referring resident's unpaid rent.
export const applyToRent = async ({ user, enquiryId }) => {
  const lead = await loadEarned(user, enquiryId)
  if (!lead.referral.tenant) throw createError('The referrer is not a resident. Pay them and mark it as paid.', 400)
  const tenant = await Tenant.findOne({ _id: lead.referral.tenant, organization: user.organization })
  if (!tenant) throw createError('The referring resident was not found.', 404)
  if (!(await mayGive(user, tenant.property))) throw createError('Only the owner or a manager who verifies payments can give a reward.', 403)

  const dues = await RentDue.find({ tenant: tenant._id, status: { $in: OPEN_DUES } })
  const plan = planCredit(lead.referral.reward - lead.referral.applied, dues, await pendingFor(dues.map((d) => d._id)))
  const total = plan.reduce((sum, p) => sum + p.amount, 0)
  if (!total) throw createError(`${tenant.name} has no unpaid rent right now. The reward stays here and can be applied to a later month.`, 409)

  await reserve(lead, total)
  let given = 0
  for (const { due, amount } of plan) {
    const after = due.amount - amount
    // Only if the due is still as it was when the amount was worked out.
    const result = await RentDue.updateOne(
      { _id: due._id, amount: due.amount, paidAmount: due.paidAmount },
      {
        $set: { amount: after, ...(due.paidAmount >= after ? { status: 'PAID' } : {}) },
        $push: { credits: { amount, reason: `Referral reward for ${lead.name}`, enquiry: lead._id, by: user._id, byName: user.name } },
      }
    )
    if (!result.modifiedCount) {
      await release(lead, amount)
      continue
    }
    given += amount
    await remember(lead, { amount, kind: 'RENT_CREDIT', due: due._id, billingMonth: due.billingMonth, by: user._id, byName: user.name })
  }
  if (!given) throw createError('The rent changed while saving. Try again.', 409)

  notifyTenantInApp({
    tenant,
    type: 'GENERAL',
    title: 'Referral reward',
    message: `${rupees(given)} was taken off your rent for referring ${lead.name}.`,
  })
  return { applied: given, remaining: lead.referral.reward - lead.referral.applied - given }
}

// A referrer who is not getting rent off is paid directly; it is recorded as an expense.
export const payReward = async ({ user, enquiryId, method, spentBy }) => {
  const lead = await loadEarned(user, enquiryId)
  if (!(await mayGive(user, lead.property))) throw createError('Only the owner or a manager who verifies payments can give a reward.', 403)
  await checkPropertyAccess({ user, propertyId: lead.property, permission: PERMISSIONS.ADD_EXPENSES })

  const amount = lead.referral.reward - lead.referral.applied
  const paidBy = await payerFor({ organization: user.organization, propertyId: lead.property, method, spentBy })
  await reserve(lead, amount)
  try {
    const expense = await Expense.create({
      organization: user.organization, property: lead.property, category: 'MARKETING', amount, paymentMethod: method,
      expenseDate: new Date(todayInIndia()), description: `Referral reward to ${lead.referral.name} for ${lead.name}`.slice(0, 500), paidTo: String(lead.referral.name).slice(0, 120), paidBy, recordedBy: user._id,
    })
    await remember(lead, { amount, kind: 'PAID_OUT', method, expense: expense._id, by: user._id, byName: user.name })
    return { applied: amount, remaining: 0 }
  } catch (error) {
    await release(lead, amount)
    throw error
  }
}
