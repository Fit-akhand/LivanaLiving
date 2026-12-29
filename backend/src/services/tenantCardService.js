// The tenant list as cards: who, where, what they pay and what is pending. Money and ID photos are added
// only for properties where this user may see them.
import Allocation from '../models/Allocation.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import RentPlan from '../models/RentPlan.js'
import '../models/Bed.js'
import '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { pendingOf } from './pendingService.js'
import { accessiblePropertyIds, isOwner } from './access.js'
import { KYC_VIEW_PERMISSIONS } from './kycService.js'
import { getTenants } from './tenantService.js'

const byTenant = (rows) => new Map(rows.map((row) => [String(row.tenant), row]))

export const getTenantCards = async ({ user, propertyId, status }) => {
  // Who is listed is decided by the same rules as the plain list.
  const tenants = await getTenants({ user, propertyId, status })
  const may = async (permission) => new Set((await accessiblePropertyIds(user, permission)).map(String))
  const [seesRooms, seesMoney, seesDeposits, seesPapers, bookingPapers] = await Promise.all([
    may([PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_ALLOCATIONS]),
    may([PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS]),
    // Deposits follow their own screen: the owner, and managers who may view tenants.
    user.role === 'STAFF' ? new Set() : may(PERMISSIONS.VIEW_TENANTS),
    may(KYC_VIEW_PERMISSIONS),
    may(PERMISSIONS.MANAGE_BOOKINGS),
  ])

  const ids = tenants.map((t) => t._id)
  const [allocations, plans, { residents }, deposits, booked] = await Promise.all([
    Allocation.find({ tenant: { $in: ids }, status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber floor').populate('bed', 'bedNumber').lean(),
    RentPlan.find({ tenant: { $in: ids }, status: 'ACTIVE' }).select('tenant monthlyRent dueDay').lean(),
    pendingOf({ organization: user.organization, tenantIds: ids }),
    Deposit.find({ tenant: { $in: ids } }).select('tenant amount agreedAmount status').lean(),
    // People who moved in through a booking: whoever manages bookings looks after their papers.
    Booking.find({ tenant: { $in: ids }, status: 'COMPLETED' }).distinct('tenant'),
  ])

  const stay = byTenant(allocations)
  const plan = byTenant(plans)
  const deposit = byTenant(deposits)
  const cameByBooking = new Set(booked.map(String))

  return tenants.map((t) => {
    const id = String(t._id)
    const property = String(t.property?._id || t.property)
    const here = stay.get(id)
    const photo = seesPapers.has(property) || (bookingPapers.has(property) && cameByBooking.has(id))
      ? [...(t.kyc?.documents || [])].reverse().find((d) => d.kind === 'PHOTO' && d.mimeType?.startsWith('image/'))
      : null
    const held = deposit.get(id)
    const owes = residents.get(id)
    const agreed = owes?.agreed || held?.agreedAmount || held?.amount || 0

    return {
      _id: t._id,
      name: t.name,
      phone: t.phone,
      email: t.email,
      status: t.status,
      property: t.property ? { _id: t.property._id, name: t.property.name } : null,
      moveInDate: t.moveInDate,
      expectedMoveOutDate: t.expectedMoveOutDate,
      agreementEndDate: t.agreementEndDate,
      photoId: photo?._id || null,
      ...(seesRooms.has(property) ? { stay: here ? { roomNumber: here.room?.roomNumber || null, bedNumber: here.bed?.bedNumber || null, floor: here.room?.floor ?? null } : null } : {}),
      ...(seesMoney.has(property) ? { rent: plan.get(id) ? { monthly: plan.get(id).monthlyRent, dueDay: plan.get(id).dueDay } : null, pending: { amount: owes?.total || 0, rent: owes?.rent || 0, security: owes?.security || 0, overdue: Boolean(owes?.overdue) } } : {}),
      ...(isOwner(user) || seesDeposits.has(property) ? { deposit: held || agreed ? { received: held?.amount || 0, agreed, settled: held?.status === 'SETTLED' } : null } : {}),
    }
  })
}
