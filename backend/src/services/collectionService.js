// Rent that can be taken at the desk right now: every unpaid month in the properties where this user
// collects rent, with what is already waiting to be verified so nobody is charged twice.
import Allocation from '../models/Allocation.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import '../models/Bed.js'
import '../models/Property.js'
import '../models/Room.js'
import '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError } from './access.js'

const id = (value) => String(value?._id || value)

export const listCollectable = async ({ user, propertyId = null }) => {
  let ids = await accessiblePropertyIds(user, PERMISSIONS.COLLECT_RENT)
  if (propertyId) ids = ids.filter((p) => id(p) === String(propertyId))
  if (!ids.length) throw createError('You are not authorized to collect rent here.', 403)
  const verifies = new Set((await accessiblePropertyIds(user, PERMISSIONS.VERIFY_PAYMENTS)).map(id))

  const dues = await RentDue.find({ organization: user.organization, property: { $in: ids }, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    .select('tenant property billingMonth dueDate amount paidAmount status')
    .populate('tenant', 'name phone')
    .populate('property', 'name')
    .sort({ dueDate: 1 })
    .lean()
  const [waiting, stays] = await Promise.all([
    Payment.find({ organization: user.organization, rentDue: { $in: dues.map((d) => d._id) }, status: 'PENDING' }).select('rentDue amount').lean(),
    Allocation.find({ organization: user.organization, tenant: { $in: dues.map((d) => d.tenant?._id).filter(Boolean) }, status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
  ])
  const waitingFor = waiting.reduce((map, p) => map.set(id(p.rentDue), (map.get(id(p.rentDue)) || 0) + p.amount), new Map())
  const place = new Map(stays.map((a) => [id(a.tenant), a.room && a.bed ? `Room ${a.room.roomNumber} · Bed ${a.bed.bedNumber}` : null]))
  const today = todayInIndia()

  return dues
    .filter((d) => d.tenant && d.amount - d.paidAmount > 0)
    .map((d) => ({
      rentDueId: d._id,
      tenantId: d.tenant._id,
      name: d.tenant.name,
      phone: d.tenant.phone,
      place: place.get(id(d.tenant)) || null,
      property: d.property?.name || null,
      billingMonth: d.billingMonth,
      balance: d.amount - d.paidAmount,
      overdue: d.status === 'OVERDUE' || todayInIndia(d.dueDate) < today,
      waiting: waitingFor.get(id(d._id)) || 0,
      canVerify: verifies.has(id(d.property)),
    }))
}
