import mongoose from 'mongoose'

import Enquiry, { ENQUIRY_STATUSES, OPEN_ENQUIRY_STATUSES, SEEN_OUTCOMES } from '../models/Enquiry.js'
import Bed from '../models/Bed.js'
import Booking, { OPEN_BOOKING_STATUSES } from '../models/Booking.js'
import Room from '../models/Room.js'
import { statusAfterVisit } from '../utils/leadRules.js'
import { recordChange } from './changeLogService.js'
import { buildReferral } from './referralService.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { normalizePhone } from '../messaging/phone.js'
import { accessiblePropertyIds, checkPropertyAccess, createError } from './access.js'

const VIEW = [PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]

const loadEnquiry = async (user, id, permission = VIEW) => {
  const enquiry = await Enquiry.findOne({ _id: id, organization: user.organization })
  if (!enquiry) throw createError('Enquiry not found.', 404)
  await checkPropertyAccess({ user, propertyId: enquiry.property, permission })
  return enquiry
}

export const listEnquiries = async ({ user, status, propertyId, search }) => {
  const allowed = (await accessiblePropertyIds(user, VIEW)).map(String)
  if (!allowed.length) return { enquiries: [], counts: {} }
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)

  const toId = (id) => new mongoose.Types.ObjectId(String(id))
  const base = {
    organization: toId(user.organization),
    property: propertyId ? toId(propertyId) : { $in: allowed.map(toId) },
  }
  const filter = { ...base }
  if (status && status !== 'ALL') {
    filter.status = status === 'OPEN' ? { $in: OPEN_ENQUIRY_STATUSES } : status
  }
  if (search) {
    const text = String(search).trim().slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (text) filter.$or = [{ name: { $regex: text, $options: 'i' } }, { phone: { $regex: text } }]
  }

  const [enquiries, grouped, visited, booked] = await Promise.all([
    Enquiry.find(filter).populate('property', 'name').sort({ createdAt: -1 }).limit(300).lean(),
    Enquiry.aggregate([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Enquiry.countDocuments({ ...base, $or: [{ 'visits.outcome': { $in: SEEN_OUTCOMES } }, { status: 'VISITED' }] }),
    Enquiry.countDocuments({ ...base, $or: [{ booking: { $ne: null } }, { status: { $in: ['BOOKED', 'CONVERTED'] } }] }),
  ])
  const counts = Object.fromEntries(ENQUIRY_STATUSES.map((s) => [s, 0]))
  for (const g of grouped) counts[g._id] = g.n
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
  return { enquiries, counts, funnel: { total, visited, booked, movedIn: counts.CONVERTED } }
}

const detail = (enquiry) =>
  enquiry.populate([
    { path: 'property', select: 'name' },
    { path: 'tenant', select: 'name status' },
    { path: 'booking', select: 'status expectedMoveInDate' },
    { path: 'referral.tenant', select: 'name phone' },
  ])

export const getEnquiry = async ({ user, id }) => detail(await loadEnquiry(user, id))

export const createEnquiry = async ({ user, data }) => {
  await checkPropertyAccess({ user, propertyId: data.propertyId, permission: PERMISSIONS.MANAGE_BOOKINGS })
  const phone = normalizePhone(data.phone)
  if (!phone) throw createError('Enter a valid 10-digit mobile number.', 400)
  const source = data.source || 'WALK_IN'
  if (source === 'REFERRAL' && !data.referral) throw createError('Say who referred them.', 400)
  const referral = data.referral ? await buildReferral({ user, input: data.referral, referredPhone: phone }) : null
  return Enquiry.create({
    referral,
    organization: user.organization,
    property: data.propertyId,
    name: data.name,
    phone,
    email: data.email || null,
    gender: data.gender || null,
    sharing: data.sharing || null,
    moveInDate: data.moveInDate || null,
    message: data.message || '',
    source: referral ? 'REFERRAL' : source,
    createdBy: user._id,
  })
}

// Removes a lead that was added by mistake or twice. A lead that has a booking, moved in, or has had reward money
// is kept as a record.
// Removing an enquiry keeps it in the database (deletedAt) but leaves it out of every list, count and report.
// Someone who booked or moved in is kept as a record.
export const deleteEnquiry = async ({ user, id }) => {
  const enquiry = await loadEnquiry(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  if (['BOOKED', 'CONVERTED'].includes(enquiry.status) || enquiry.tenant) throw createError('This person has booked or moved in, so the enquiry is kept as a record.', 409)
  if (enquiry.booking && (await Booking.exists({ _id: enquiry.booking }))) throw createError('This enquiry has a booking. Cancel or delete the booking first.', 409)
  if (enquiry.referral?.applied > 0 || enquiry.referral?.history?.length) throw createError('A reward was given for this enquiry, so it is kept as a record.', 409)
  const removed = await Enquiry.findOneAndUpdate(
    { _id: enquiry._id, organization: user.organization },
    { $set: { deletedAt: new Date(), deletedBy: user._id } },
    { returnDocument: 'after' },
  )
  if (!removed) throw createError('Enquiry not found.', 404)
  await recordChange({ user, area: 'OTHER', property: enquiry.property, action: `Removed the enquiry of ${enquiry.name}.` })
  return { removed: true }
}

export const updateEnquiry = async ({ user, id, data }) => {
  const enquiry = await loadEnquiry(user, id, PERMISSIONS.MANAGE_BOOKINGS)

  if (data.status && data.status !== enquiry.status) {
    if (enquiry.booking && (await Booking.exists({ _id: enquiry.booking, status: { $in: OPEN_BOOKING_STATUSES } }))) {
      throw createError('This person has an open booking. Cancel or complete it from the Bookings section.', 409)
    }
    if (data.status === 'LOST' && !data.lostReason?.trim()) throw createError('Say why they are not joining.', 400)
    enquiry.status = data.status
    enquiry.lostReason = data.status === 'LOST' ? data.lostReason : null
  } else if (data.lostReason?.trim() && enquiry.status === 'LOST') {
    enquiry.lostReason = data.lostReason
  }
  if (data.followUpOn !== undefined) enquiry.followUpOn = data.followUpOn || null
  if (data.visitOn !== undefined) {
    enquiry.visitOn = data.visitOn || null
    if (data.visitOn && ['NEW', 'CONTACTED'].includes(enquiry.status) && !data.status) enquiry.status = 'VISIT_SCHEDULED'
  }
  if (data.tenantId) {
    enquiry.tenant = data.tenantId
    enquiry.status = 'CONVERTED'
  }
  if (data.referral) {
    const current = enquiry.referral?.toObject() || null
    enquiry.referral = await buildReferral({ user, input: data.referral, referredPhone: enquiry.phone, current })
    enquiry.source = 'REFERRAL'
  }
  if (data.note) enquiry.notes.push({ text: data.note, by: user._id, byName: user.name })

  await enquiry.save()
  return detail(enquiry)
}

// The room (and bed) named in a visit must belong to a property the user can work with.
const visitPlace = async (user, enquiry, { propertyId, roomId, bedId }) => {
  const property = propertyId || enquiry.property
  await checkPropertyAccess({ user, propertyId: property, permission: PERMISSIONS.MANAGE_BOOKINGS })
  const bed = bedId ? await Bed.findOne({ _id: bedId, property, organization: user.organization, deletedAt: null }).select('room bedNumber') : null
  if (bedId && !bed) throw createError('Bed not found in this property.', 404)
  const wantedRoom = bed?.room || roomId
  const room = wantedRoom ? await Room.findOne({ _id: wantedRoom, property, organization: user.organization, deletedAt: null }).select('roomNumber') : null
  if (wantedRoom && !room) throw createError('Room not found in this property.', 404)
  return { property, room: room?._id || null, bed: bed?._id || null, roomNumber: room?.roomNumber || null, bedNumber: bed?.bedNumber || null }
}

const afterVisit = (enquiry, visit) => {
  enquiry.status = statusAfterVisit(enquiry.status, visit.outcome)
  const planned = enquiry.visits.filter((v) => v.outcome === 'PLANNED').map((v) => v.on)
  enquiry.visitOn = planned.length ? new Date(Math.min(...planned)) : null
}

export const addVisit = async ({ user, id, data }) => {
  const enquiry = await loadEnquiry(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  const place = await visitPlace(user, enquiry, data)
  const visit = { on: data.on, outcome: data.outcome || 'PLANNED', note: data.note || '', ...place, by: user._id, byName: user.name }
  enquiry.visits.push(visit)
  afterVisit(enquiry, visit)
  await enquiry.save()
  return detail(enquiry)
}

export const updateVisit = async ({ user, id, visitId, data }) => {
  const enquiry = await loadEnquiry(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  const visit = enquiry.visits.id(visitId)
  if (!visit) throw createError('Visit not found.', 404)
  if (data.on) visit.on = data.on
  if (data.outcome) visit.outcome = data.outcome
  if (data.note !== undefined) visit.note = data.note
  afterVisit(enquiry, visit)
  await enquiry.save()
  return detail(enquiry)
}
