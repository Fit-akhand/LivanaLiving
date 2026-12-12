import Allocation from '../models/Allocation.js'
import Bed from '../models/Bed.js'
import Booking, { OPEN_BOOKING_STATUSES } from '../models/Booking.js'
import Property from '../models/Property.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import Room from '../models/Room.js'
import '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { bedMapState } from '../utils/bedMapRules.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError } from './access.js'

const byNumber = (key) => (a, b) => String(a[key]).localeCompare(String(b[key]), 'en', { numeric: true })
const day = (value) => (value ? todayInIndia(new Date(value)) : null)

// Every room and bed, floor by floor. Names, bookings and money appear only with the matching permission.
export const getRoomMap = async ({ user, propertyId }) => {
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_ROOMS)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not authorized to view rooms of this property.', 403)
  if (!allowed.length && user.role !== 'BUSINESS_OWNER') throw createError('You are not authorized to view rooms.', 403)
  const ids = propertyId ? [String(propertyId)] : allowed

  const may = async (permissions) => new Set((await accessiblePropertyIds(user, permissions)).map(String))
  const [seesPeople, seesBookings, seesMoney, addsRooms, removesRooms, editsRooms, addsTenants, addsAllocations, addsDues] = await Promise.all([
    may([PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_ALLOCATIONS]),
    may([PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]),
    may([PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS]),
    // Staff cannot add rooms or beds.
    user.role === 'STAFF' ? new Set() : may(PERMISSIONS.ADD_ROOMS),
    may(PERMISSIONS.REMOVE_ROOMS),
    may(PERMISSIONS.EDIT_ROOMS),
    may(PERMISSIONS.ADD_TENANTS),
    may(PERMISSIONS.ADD_ALLOCATIONS),
    may(PERMISSIONS.ADD_DUES),
  ])

  const scope = { organization: user.organization, property: { $in: ids } }
  const [properties, rooms, beds, allocations, bookings] = await Promise.all([
    Property.find({ _id: { $in: ids }, organization: user.organization, status: 'ACTIVE' }).select('name floors').sort({ name: 1 }).lean(),
    Room.find({ ...scope, deletedAt: null }).select('property roomNumber floor type capacity status').lean(),
    Bed.find({ ...scope, deletedAt: null }).select('room bedNumber status').lean(),
    Allocation.find({ ...scope, status: 'ACTIVE' }).select('bed tenant').populate('tenant', 'name phone status moveInDate expectedMoveOutDate').lean(),
    Booking.find({ ...scope, status: { $in: OPEN_BOOKING_STATUSES }, bed: { $ne: null } }).select('bed guest.name guest.phone expectedMoveInDate').lean(),
  ])
  const tenantIds = allocations.map((a) => a.tenant?._id).filter(Boolean)
  const [plans, dues] = await Promise.all([
    RentPlan.find({ tenant: { $in: tenantIds }, status: 'ACTIVE' }).select('tenant monthlyRent').lean(),
    RentDue.find({ tenant: { $in: tenantIds }, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }).select('tenant amount paidAmount').lean(),
  ])

  const allocationByBed = new Map(allocations.map((a) => [String(a.bed), a]))
  const bookingByBed = new Map(bookings.map((b) => [String(b.bed), b]))
  const rentByTenant = new Map(plans.map((p) => [String(p.tenant), p.monthlyRent]))
  const dueByTenant = new Map()
  for (const d of dues) dueByTenant.set(String(d.tenant), (dueByTenant.get(String(d.tenant)) || 0) + d.amount - d.paidAmount)
  const bedsByRoom = new Map()
  for (const bed of beds) {
    const key = String(bed.room)
    if (!bedsByRoom.has(key)) bedsByRoom.set(key, [])
    bedsByRoom.get(key).push(bed)
  }

  const bedView = (bed, room) => {
    const property = String(room.property)
    const resident = allocationByBed.get(String(bed._id))?.tenant || null
    const booking = bookingByBed.get(String(bed._id)) || null
    const state = bedMapState({ roomStatus: room.status, bedStatus: bed.status, resident, held: Boolean(booking) })
    return {
      _id: bed._id,
      bedNumber: bed.bedNumber,
      state,
      ...(state === 'VACATING' ? { vacantFrom: day(resident.expectedMoveOutDate) } : {}),
      // A bed can be offered when nobody has booked it and it is free, or will be on a known day.
      bookable: !booking && room.status === 'ACTIVE' && (state === 'VACANT' || (state === 'VACATING' && Boolean(resident.expectedMoveOutDate))),
      booked: Boolean(booking),
      ...(resident && seesPeople.has(property)
        ? { resident: { _id: resident._id, name: resident.name, phone: resident.phone, moveInDate: resident.moveInDate } }
        : {}),
      ...(booking && seesBookings.has(property)
        ? { booking: { _id: booking._id, name: booking.guest?.name || null, phone: booking.guest?.phone || null, moveInDate: day(booking.expectedMoveInDate) } }
        : {}),
      ...(resident && seesMoney.has(property)
        ? { monthlyRent: rentByTenant.get(String(resident._id)) ?? null, pending: dueByTenant.get(String(resident._id)) || 0 }
        : {}),
    }
  }

  const counts = { OCCUPIED: 0, VACANT: 0, VACATING: 0, BOOKED: 0, MAINTENANCE: 0, INACTIVE: 0 }
  const result = properties.map((property) => {
    const floors = new Map((property.floors || []).map((floor) => [floor, []]))
    for (const room of rooms.filter((r) => String(r.property) === String(property._id)).sort(byNumber('roomNumber'))) {
      const list = (bedsByRoom.get(String(room._id)) || []).sort(byNumber('bedNumber')).map((bed) => bedView(bed, room))
      for (const bed of list) counts[bed.state] += 1
      if (!floors.has(room.floor)) floors.set(room.floor, [])
      floors.get(room.floor).push({ _id: room._id, roomNumber: room.roomNumber, floor: room.floor, type: room.type, capacity: room.capacity, status: room.status, missingBeds: room.status === 'ACTIVE' ? Math.max(0, room.capacity - list.length) : 0, beds: list })
    }
    return {
      _id: property._id,
      name: property.name,
      canAddRooms: addsRooms.has(String(property._id)),
      canRemoveRooms: removesRooms.has(String(property._id)),
      canEditRooms: editsRooms.has(String(property._id)),
      canAddResidents:
        addsTenants.has(String(property._id)) &&
        addsAllocations.has(String(property._id)) &&
        addsDues.has(String(property._id)),
      floors: [...floors.entries()].sort(([a], [b]) => a - b).map(([floor, list]) => ({ floor, rooms: list })),
    }
  })

  return { counts, properties: result }
}

const forFloors = async (user, propertyId) => {
  const allowed = user.role === 'STAFF' ? [] : (await accessiblePropertyIds(user, PERMISSIONS.ADD_ROOMS)).map(String)
  if (!allowed.includes(String(propertyId))) throw createError('You are not authorized to add floors to this property.', 403)
}

export const addFloor = async ({ user, propertyId, floor }) => {
  await forFloors(user, propertyId)
  const [property, hasRooms] = await Promise.all([
    Property.findOne({ _id: propertyId, organization: user.organization }).select('floors').lean(),
    Room.exists({ property: propertyId, floor, deletedAt: null }),
  ])
  if (!property) throw createError('Property not found.', 404)
  if (hasRooms || property.floors?.includes(floor)) throw createError('This floor is already there.', 409)
  await Property.updateOne({ _id: propertyId }, { $addToSet: { floors: floor } })
  return { floor }
}

// Only a floor without rooms can be removed.
export const removeFloor = async ({ user, propertyId, floor }) => {
  await forFloors(user, propertyId)
  if (await Room.exists({ property: propertyId, floor, deletedAt: null })) throw createError('This floor has rooms, so it cannot be removed.', 409)
  await Property.updateOne({ _id: propertyId, organization: user.organization }, { $pull: { floors: floor } })
  return { floor }
}
