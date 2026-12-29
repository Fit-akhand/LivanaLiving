// Rent that can be taken at the desk right now: every unpaid month in the properties where this user
// collects rent, with what is already waiting to be verified so nobody is charged twice.
import Allocation from '../models/Allocation.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import '../models/Bed.js'
import Property from '../models/Property.js'
import '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError } from './access.js'
import { isOverdue, pendingOf, pendingTotals } from './pendingService.js'

const id = (value) => String(value?._id || value)

export const listCollectable = async ({ user, propertyId = null }) => {
  let ids = await accessiblePropertyIds(user, PERMISSIONS.COLLECT_RENT)
  if (propertyId) ids = ids.filter((p) => id(p) === String(propertyId))
  if (!ids.length) throw createError('You are not authorized to collect rent here.', 403)
  const verifies = new Set((await accessiblePropertyIds(user, PERMISSIONS.VERIFY_PAYMENTS)).map(id))

  const dues = await RentDue.find({ organization: user.organization, property: { $in: ids }, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    .select('tenant property billingMonth dueDate amount paidAmount status')
    .populate('tenant', 'name phone status')
    .populate('property', 'name')
    .sort({ dueDate: 1 })
    .lean()
  const { residents } = await pendingOf({ organization: user.organization, propertyIds: ids })
  const owesSecurity = [...residents.values()].filter((r) => r.security > 0)
  const [waiting, stays] = await Promise.all([
    Payment.find({ organization: user.organization, rentDue: { $in: dues.map((d) => d._id) }, status: 'PENDING' }).select('rentDue amount').lean(),
    Allocation.find({ organization: user.organization, tenant: { $in: [...dues.map((d) => d.tenant?._id).filter(Boolean), ...owesSecurity.map((r) => r.tenant)] }, status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
  ])
  const waitingFor = waiting.reduce((map, p) => map.set(id(p.rentDue), (map.get(id(p.rentDue)) || 0) + p.amount), new Map())
  const place = new Map(stays.map((a) => [id(a.tenant), a.room && a.bed ? `Room ${a.room.roomNumber} · Bed ${a.bed.bedNumber}` : null]))
  const today = todayInIndia()

  // Security still to come goes with one bill only, the oldest, so it is never counted twice.
  const given = new Set()
  const securityFor = (tenant) => {
    if (given.has(id(tenant))) return 0
    given.add(id(tenant))
    return residents.get(id(tenant))?.security || 0
  }
  const bills = dues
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
      overdue: isOverdue(d, today),
      security: securityFor(d.tenant),
      movedOut: d.tenant.status === 'LEFT',
      waiting: waitingFor.get(id(d._id)) || 0,
      canVerify: verifies.has(id(d.property)),
    }))
  const names = new Map((await Property.find({ _id: { $in: ids } }).select('name').lean()).map((p) => [id(p), p.name]))
  const onlySecurity = owesSecurity.filter((r) => !given.has(id(r.tenant))).map((r) => ({
    rentDueId: null, tenantId: r.tenant, name: r.name, phone: r.phone, place: place.get(id(r.tenant)) || null, property: names.get(id(r.property)) || null,
    billingMonth: null, balance: 0, overdue: false, security: r.security, movedOut: false, waiting: 0, canVerify: verifies.has(id(r.property)),
  }))
  return { dues: [...bills, ...onlySecurity], pending: pendingTotals(residents) }
}
