// A room whose capacity is more than the beds it has can never show a free bed that is not there. These helpers
// find such rooms and add the missing beds (as AVAILABLE), naming them A, B, C… after the ones already there.
import Bed from '../models/Bed.js'
import Room from '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, createError } from './access.js'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

// The next names not yet used in the room, as many as are missing.
export const missingBedNames = (capacity, existingNames) => {
  const used = new Set(existingNames.map((n) => String(n).toUpperCase()))
  const names = []
  for (const letter of LETTERS) {
    if (names.length >= capacity - existingNames.length) break
    if (!used.has(letter)) names.push(letter)
  }
  return names
}

// Adds every missing bed to one room. Returns the names added.
export const fillRoom = async (room) => {
  const beds = await Bed.find({ room: room._id, deletedAt: null, status: { $ne: 'INACTIVE' } }).select('bedNumber').lean()
  const all = await Bed.find({ room: room._id }).select('bedNumber').lean()
  const names = missingBedNames(room.capacity, all.map((b) => b.bedNumber)).slice(0, Math.max(0, room.capacity - beds.length))
  for (const bedNumber of names) {
    await Bed.create({ organization: room.organization, property: room.property, room: room._id, bedNumber, status: 'AVAILABLE' })
  }
  return names
}

export const addMissingBeds = async ({ user, roomId }) => {
  const room = await Room.findOne({ _id: roomId, organization: user.organization, deletedAt: null })
  if (!room) throw createError('Room not found.', 404)
  const allowed = user.role === 'STAFF' ? [] : (await accessiblePropertyIds(user, PERMISSIONS.ADD_ROOMS)).map(String)
  if (!allowed.includes(String(room.property))) throw createError('You are not authorized to add beds here.', 403)
  if (room.status !== 'ACTIVE') throw createError('This room is not in use.', 400)
  const added = await fillRoom(room)
  if (!added.length) throw createError('This room already has all its beds.', 409)
  return { added }
}

// Rooms (in the given properties) with fewer beds than their capacity.
export const roomsMissingBeds = async (filter) => {
  const rooms = await Room.find({ ...filter, deletedAt: null, status: 'ACTIVE' }).select('organization property roomNumber capacity').lean()
  const counts = new Map((await Bed.aggregate([
    { $match: { room: { $in: rooms.map((r) => r._id) }, deletedAt: null, status: { $ne: 'INACTIVE' } } },
    { $group: { _id: '$room', n: { $sum: 1 } } },
  ])).map((c) => [String(c._id), c.n]))
  return rooms.map((room) => ({ ...room, beds: counts.get(String(room._id)) || 0 })).filter((room) => room.beds < room.capacity)
}
