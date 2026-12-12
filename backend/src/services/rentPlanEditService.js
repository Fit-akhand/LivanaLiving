// Changing one resident's monthly rent and the day their rent cycle starts. Bills that already have money
// against them are never touched: the change reaches only this month's and later unpaid bills.
import Payment from '../models/Payment.js'
import PriceChange from '../models/PriceChange.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { currentMonth } from '../utils/moneyDates.js'
import { accessiblePropertyIds, createError } from './access.js'
import { useAdvances } from './advanceService.js'
import { diffFields, recordChange } from './changeLogService.js'

export const saveTenantRentPlan = async ({ user, tenantId, monthlyRent, dueDay }) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Resident not found.', 404)
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.ADD_DUES)).map(String)
  if (!allowed.includes(String(tenant.property))) throw createError('You do not have permission to change rent here.', 403)
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 409)

  const plan = await RentPlan.findOne({ tenant: tenant._id, organization: user.organization, status: 'ACTIVE' })
  if (!plan) throw createError('This resident has no rent plan yet.', 404)
  const rent = monthlyRent ?? plan.monthlyRent
  const day = dueDay ?? plan.dueDay
  if (rent === plan.monthlyRent && day === plan.dueDay) return { plan, updated: 0, kept: 0 }

  const before = { monthlyRent: plan.monthlyRent, dueDay: plan.dueDay }
  plan.monthlyRent = rent
  plan.dueDay = day
  await plan.save()

  // This month and later, with nothing paid or waiting: those bills follow the new rent and day.
  const open = await RentDue.find({
    organization: user.organization, tenant: tenant._id, billingMonth: { $gte: currentMonth() },
    status: { $in: ['PENDING', 'OVERDUE'] }, paidAmount: 0, lateFee: 0, 'credits.0': { $exists: false }, 'adjustments.0': { $exists: false },
  })
  const withMoney = new Set((await Payment.find({ rentDue: { $in: open.map((d) => d._id) }, status: { $in: ['PENDING', 'VERIFIED'] } }).select('rentDue').lean()).map((p) => String(p.rentDue)))
  let updated = 0
  for (const due of open) {
    if (withMoney.has(String(due._id))) continue
    const [year, month] = due.billingMonth.split('-').map(Number)
    due.amount = rent
    due.dueDate = new Date(year, month - 1, day)
    due.status = due.dueDate < new Date() ? 'OVERDUE' : 'PENDING'
    await due.save()
    updated += 1
  }

  await PriceChange.create({
    organization: user.organization, property: tenant.property, kind: 'RESIDENT_RENT', tenant: tenant._id, tenantName: tenant.name,
    before, after: { monthlyRent: rent, dueDay: day }, changedBy: user._id, changedByName: user.name,
  })
  await recordChange({ user, area: 'RENT', action: `${tenant.name}'s rent plan changed: rent ₹${before.monthlyRent} to ₹${rent}, due day ${before.dueDay} to ${day}`, subject: tenant.name, property: tenant.property, fields: diffFields(before, { monthlyRent: rent, dueDay: day }, ['monthlyRent', 'dueDay']) })
  await useAdvances(user.organization, [tenant._id])
  return { plan, updated, kept: open.length - updated }
}
