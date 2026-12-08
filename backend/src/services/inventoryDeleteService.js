// Deleting rooms and beds. Something never used is erased. Something with past records (stays, bookings,
// complaints, visits) is hidden everywhere instead, so that history stays readable.
import Allocation from '../models/Allocation.js'
import Bed from '../models/Bed.js'
import Booking, { OPEN_BOOKING_STATUSES } from '../models/Booking.js'
import Complaint from '../models/Complaint.js'
import Enquiry from '../models/Enquiry.js'
import Property from '../models/Property.js'
import Room from '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, createError } from './access.js'

const checkAccess = async (user, propertyId) => {
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.REMOVE_ROOMS)).map(String)
  if (!allowed.includes(String(propertyId))) throw createError('You are not authorized to delete rooms or beds here.', 403)
}

// Why these beds cannot go yet, or null when nobody is on them or waiting for them.
export const inUse = async (bedIds, roomId = null) => {
  if ((await Bed.exists({ _id: { $in: bedIds }, status: 'OCCUPIED' })) || (await Allocation.exists({ bed: { $in: bedIds }, status: 'ACTIVE' }))) {
    return 'A resident is staying here. Move them out or to another bed first.'
  }
  const wanted = [{ bed: { $in: bedIds } }, ...(roomId ? [{ room: roomId }] : [])]
  if (await Booking.exists({ status: { $in: OPEN_BOOKING_STATUSES }, $or: wanted })) {
    return 'There is an open booking here. Cancel it or give it another bed first.'
  }
  return null
}

const hasHistory = async ({ bedIds, roomId }) => {
  const where = (prefix = '') => [{ [`${prefix}bed`]: { $in: bedIds } }, ...(roomId ? [{ [`${prefix}room`]: roomId }] : [])]
  const found = await Promise.all([
    Allocation.exists({ $or: where() }),
    Booking.exists({ $or: where() }),
    Complaint.exists({ $or: where() }),
    Enquiry.exists({ $or: where('visits.') }),
  ])
  return found.some(Boolean)
}

// Hidden records give up their name, so a new room 101 or bed A can be made.
const retire = (Model, doc, field, keep) =>
  Model.updateOne({ _id: doc._id }, { $set: { status: 'INACTIVE', deletedAt: new Date(), [field]: `${doc[field].slice(0, keep)} (del ${String(doc._id).slice(-4)})` } })

const removeBed = async (bed) => {
  if (await hasHistory({ bedIds: [bed._id] })) {
    await retire(Bed, bed, 'bedNumber', 35)
    return true
  }
  await Bed.deleteOne({ _id: bed._id })
  return false
}

export const deleteBed = async ({ user, bedId }) => {
  const bed = await Bed.findOne({ _id: bedId, organization: user.organization, deletedAt: null })
  if (!bed) throw createError('Bed not found.', 404)
  await checkAccess(user, bed.property)
  const reason = await inUse([bed._id])
  if (reason) throw createError(reason, 409)
  const recordsKept = await removeBed(bed)
  return { bedNumber: bed.bedNumber, recordsKept }
}

export const deleteRoom = async ({ user, roomId }) => {
  const room = await Room.findOne({ _id: roomId, organization: user.organization, deletedAt: null })
  if (!room) throw createError('Room not found.', 404)
  await checkAccess(user, room.property)
  const beds = await Bed.find({ room: room._id, deletedAt: null })
  const reason = await inUse(beds.map((b) => b._id), room._id)
  if (reason) throw createError(reason, 409)

  for (const bed of beds) await removeBed(bed)
  // Beds already hidden earlier still belong to the room, so the room is hidden with them.
  const kept = Boolean(await Bed.exists({ room: room._id })) || (await hasHistory({ bedIds: [], roomId: room._id }))
  if (kept) await retire(Room, room, 'roomNumber', 9)
  else await Room.deleteOne({ _id: room._id })
  // The floor stays on the map until it is removed too.
  await Property.updateOne({ _id: room.property }, { $addToSet: { floors: room.floor } })
  return { roomNumber: room.roomNumber, beds: beds.length, recordsKept: kept }
}
