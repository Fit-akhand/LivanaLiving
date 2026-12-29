import { referenceUsedElsewhere } from './transactionReferences.js'
import { qrOf } from '../utils/bankRules.js'
import mongoose from 'mongoose'

import Allocation from '../models/Allocation.js'
import Bed from '../models/Bed.js'
import Booking, { BOOKING_STATUSES, OPEN_BOOKING_STATUSES } from '../models/Booking.js'
import Enquiry, { OPEN_ENQUIRY_STATUSES } from '../models/Enquiry.js'
import PaymentSettings from '../models/PaymentSettings.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'
import Property from '../models/Property.js'
import Room from '../models/Room.js'
import { bookingPriceChanges, effectiveOffer } from '../utils/pricing.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { normalizePhone } from '../messaging/phone.js'
import { bedState, bookingAccess, canBook, paymentStatusFor, tokenPaid } from '../utils/bookingRules.js'
import { todayInIndia } from '../utils/passRules.js'
import { agreementEndDay, DEFAULT_AGREEMENT_MONTHS } from '../utils/agreementDates.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, notifyStaff } from './access.js'
import { heldBedIds } from './bookingHolds.js'
import { buildReferral } from './referralService.js'
import { saveOnce } from './saveOnce.js'
import { deleteKycFile } from './kycStorage.js'

export const BOOKING_VIEW = [PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]
const BED_VIEW = [...BOOKING_VIEW, PERMISSIONS.VIEW_ROOMS, PERMISSIONS.VIEW_ALLOCATIONS]

// A stored date as the calendar day in India (YYYY-MM-DD).
export const dayOf = (value) => (value ? todayInIndia(new Date(value)) : null)

// "+919000045678" -> "9000045678", the form tenant records use.
export const localPhone = (raw) => {
  const phone = normalizePhone(raw)
  if (!phone) throw createError('Enter a valid 10-digit mobile number.', 400)
  return phone.startsWith('+91') ? phone.slice(3) : phone
}

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

// The agreement terms of a booking. The move-out date follows from the move-in date and the length, unless
// someone sets a different one. Unless a lock-in is given, it is the whole length of the agreement.
const termsFor = ({ moveInDay, agreementMonths = DEFAULT_AGREEMENT_MONTHS, lockInMonths = agreementMonths, expectedMoveOutDate }) => {
  if (lockInMonths > agreementMonths) throw createError('The lock-in period cannot be longer than the agreement.', 400)
  const moveOutDay = expectedMoveOutDate ? dayOf(expectedMoveOutDate) : agreementEndDay(moveInDay, agreementMonths)
  if (moveOutDay <= moveInDay) throw createError('The move-out date must be after the move-in date.', 400)
  return { agreementMonths, lockInMonths, expectedMoveOutDate: new Date(moveOutDay) }
}

// The listed price and deposit for a room, or for the property when no room is chosen yet.
export const listedFor = async (propertyId, roomId = null) => {
  const [property, room] = await Promise.all([
    Property.findById(propertyId).select('offer').lean(),
    roomId ? Room.findOne({ _id: roomId, property: propertyId }).select('offer').lean() : null,
  ])
  const offer = effectiveOffer(property, room)
  return { listPrice: offer.monthlyPrice, listDeposit: offer.deposit }
}

// Every bed of a property with whether it can be booked for the given day.
export const bedOptions = async ({ user, propertyId, moveInDate, bookingId = null }) => {
  await checkPropertyAccess({ user, propertyId, permission: BED_VIEW })
  const moveInDay = moveInDate ? dayOf(moveInDate) : todayInIndia()

  const [property, rooms, beds, allocations, held] = await Promise.all([
    Property.findById(propertyId).select('offer').lean(),
    Room.find({ property: propertyId, status: { $in: ['ACTIVE', 'MAINTENANCE'] } }).select('roomNumber floor type status offer').sort({ roomNumber: 1 }).collation({ locale: 'en', numericOrdering: true }).lean(),
    Bed.find({ property: propertyId, deletedAt: null }).select('room bedNumber status').sort({ bedNumber: 1 }).collation({ locale: 'en', numericOrdering: true }).lean(),
    Allocation.find({ property: propertyId, status: 'ACTIVE' }).select('bed tenant').lean(),
    heldBedIds(propertyId, bookingId),
  ])
  const leaving = await Tenant.find({ _id: { $in: allocations.map((a) => a.tenant) }, status: 'NOTICE_PERIOD', expectedMoveOutDate: { $ne: null } })
    .select('expectedMoveOutDate')
    .lean()
  const leavesOnByTenant = new Map(leaving.map((t) => [String(t._id), dayOf(t.expectedMoveOutDate)]))
  const leavesOnByBed = new Map(allocations.map((a) => [String(a.bed), leavesOnByTenant.get(String(a.tenant)) || null]))

  return rooms
    .map((room) => ({
      _id: room._id,
      roomNumber: room.roomNumber,
      floor: room.floor,
      type: room.type,
      // Used to fill in the rent and deposit when a bed in this room is chosen.
      offer: effectiveOffer(property, room),
      beds: beds
        .filter((bed) => String(bed.room) === String(room._id))
        .map((bed) => {
          const leavesOn = leavesOnByBed.get(String(bed._id)) || null
          const state = bedState({ bedStatus: bed.status, roomStatus: room.status, held: held.has(String(bed._id)), leavesOn, moveInDay })
          return { _id: bed._id, bedNumber: bed.bedNumber, state, leavesOn }
        }),
    }))
}

// Checks that a room (and bed) belong to the property and that the bed can be held for that day.
const resolveBed = async ({ organization, propertyId, roomId, bedId, moveInDate, bookingId = null }) => {
  if (!bedId) {
    if (!roomId) return { room: null, bed: null }
    const room = await Room.findOne({ _id: roomId, property: propertyId, organization, deletedAt: null }).select('_id roomNumber status')
    if (!room) throw createError('Room not found in this property.', 404)
    // A room is booked only while it has a bed that can really be held for that day.
    const beds = await Bed.find({ room: room._id, deletedAt: null }).select('bedNumber status').lean()
    if (!beds.length) throw createError(`Room ${room.roomNumber} has no beds yet. Add its beds first.`, 409)
    const [held, allocations] = await Promise.all([
      heldBedIds(propertyId, bookingId),
      Allocation.find({ bed: { $in: beds.map((b) => b._id) }, status: 'ACTIVE' }).select('bed tenant').lean(),
    ])
    const leaving = await Tenant.find({ _id: { $in: allocations.map((a) => a.tenant) }, status: 'NOTICE_PERIOD', expectedMoveOutDate: { $ne: null } }).select('expectedMoveOutDate').lean()
    const leavesOn = new Map(leaving.map((t) => [String(t._id), dayOf(t.expectedMoveOutDate)]))
    const leavesByBed = new Map(allocations.map((a) => [String(a.bed), leavesOn.get(String(a.tenant)) || null]))
    const anyFree = beds.some((bed) => canBook(bedState({ bedStatus: bed.status, roomStatus: room.status, held: held.has(String(bed._id)), leavesOn: leavesByBed.get(String(bed._id)) || null, moveInDay: dayOf(moveInDate) })))
    if (!anyFree) throw createError(`Room ${room.roomNumber} has no free bed for that day.`, 409)
    return { room: room._id, bed: null }
  }

  const bed = await Bed.findOne({ _id: bedId, property: propertyId, organization, deletedAt: null })
  if (!bed) throw createError('Bed not found in this property.', 404)
  const [room, held, allocation] = await Promise.all([
    Room.findById(bed.room).select('status'),
    heldBedIds(propertyId, bookingId),
    Allocation.findOne({ bed: bed._id, status: 'ACTIVE' }).select('tenant'),
  ])
  const occupant = allocation ? await Tenant.findById(allocation.tenant).select('status expectedMoveOutDate') : null
  const state = bedState({
    bedStatus: bed.status,
    roomStatus: room?.status,
    held: held.has(String(bed._id)),
    leavesOn: occupant?.status === 'NOTICE_PERIOD' ? dayOf(occupant.expectedMoveOutDate) : null,
    moveInDay: dayOf(moveInDate),
  })
  if (!canBook(state)) {
    const why = {
      HELD: 'is already booked by someone else',
      OCCUPIED: 'is occupied',
      LATER: `becomes vacant on ${dayOf(occupant?.expectedMoveOutDate)}. Choose that date or a later one`,
      MAINTENANCE: 'is under maintenance',
      UNAVAILABLE: 'is not in use',
    }[state]
    throw createError(`Bed ${bed.bedNumber} ${why}.`, 409)
  }
  return { room: bed.room, bed: bed._id }
}

const duplicateHold = (error) =>
  error?.code === 11000 ? createError('Someone has just booked this bed. Choose another one.', 409) : error

export const loadBooking = async (user, id, permission = BOOKING_VIEW) => {
  const booking = await Booking.findOne({ _id: id, organization: user.organization })
  if (!booking) throw createError('Booking not found.', 404)
  const permissions = Array.isArray(permission) ? permission : [permission]
  await checkPropertyAccess({ user, propertyId: booking.property, permission: permissions })
  return booking
}

const POPULATE = [
  { path: 'property', select: 'name' },
  { path: 'room', select: 'roomNumber floor type' },
  { path: 'bed', select: 'bedNumber status' },
  { path: 'tenant', select: 'name phone status' },
  { path: 'createdBy', select: 'name' },
  { path: 'checkedInBy', select: 'name' },
  { path: 'cancelledBy', select: 'name' },
]

// What this user may do with bookings, for each property.
export const accessByProperty = async (user) => {
  if (user.role === 'BUSINESS_OWNER') {
    const ids = await accessiblePropertyIds(user)
    return Object.fromEntries(ids.map((id) => [String(id), bookingAccess(user)]))
  }
  const [Model, field] = user.role === 'PROPERTY_MANAGER' ? [PropertyManagerAssignment, 'manager'] : [StaffAssignment, 'staff']
  if (!['PROPERTY_MANAGER', 'STAFF'].includes(user.role)) return {}
  const rows = await Model.find({ [field]: user._id, status: 'ACTIVE' }).select('property permissions').lean()
  return Object.fromEntries(rows.map((r) => [String(r.property), bookingAccess({ role: user.role, permissions: r.permissions })]))
}

export const bookingView = (booking, access = {}) => {
  const doc = booking.toObject ? booking.toObject() : booking
  const paid = tokenPaid(doc)
  const can = access[String(doc.property?._id || doc.property)] || bookingAccess({})
  const { kyc, ...rest } = doc
  return {
    ...rest,
    // ID details and photos are only for people who manage the booking.
    ...(can.manage
      ? {
          kyc: {
            details: kyc?.details || {},
            documents: (kyc?.documents || []).map((d) => ({ _id: d._id, kind: d.kind, mimeType: d.mimeType, bytes: d.bytes, uploadedAt: d.uploadedAt, uploadedVia: d.uploadedVia })),
          },
        }
      : {}),
    can,
    person: { name: doc.tenant?.name || doc.guest?.name || null, phone: doc.tenant?.phone || doc.guest?.phone || null },
    tokenPaid: paid,
  }
}

const view = async (user, booking) => bookingView(await booking.populate(POPULATE), await accessByProperty(user))

// Where booking money should be paid: the property's UPI details, for making a QR code.
export const upiDetails = async ({ user, propertyId }) => {
  await checkPropertyAccess({ user, propertyId, permission: [PERMISSIONS.MANAGE_BOOKINGS, PERMISSIONS.COLLECT_RENT] })
  const settings = await PaymentSettings.findOne({ organization: user.organization, property: propertyId, isEnabled: true })
    .select('+qrImageData upiId accountName qrImageUrl')
    .lean()
  return { upiId: settings?.upiId || null, accountName: settings?.accountName || null, qrImageUrl: qrOf(settings) }
}

// Money taken on a booking cannot exceed the first month's rent plus the deposit, when those are set.
const checkNotTooMuch = (paid, monthlyRent, depositAmount) => {
  const due = (monthlyRent || 0) + (depositAmount || 0)
  if (due > 0 && paid > due) throw createError(`The rent and deposit come to ${rupees(due)}; ${rupees(paid)} is more than that.`, 400)
}

export const listBookings = async ({ user, propertyId, status = 'OPEN', search, page = 1, limit = 20 }) => {
  const allowed = (await accessiblePropertyIds(user, BOOKING_VIEW)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)

  const toId = (value) => new mongoose.Types.ObjectId(String(value))
  const base = { organization: toId(user.organization), property: propertyId ? toId(propertyId) : { $in: allowed.map(toId) } }
  const filter = { ...base }
  if (status !== 'ALL') filter.status = status === 'OPEN' ? { $in: OPEN_BOOKING_STATUSES } : status
  if (search) {
    const text = String(search).trim().slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (text) filter.$or = [{ 'guest.name': { $regex: text, $options: 'i' } }, { 'guest.phone': { $regex: text } }]
  }
  // Open bookings are worked in move-in order; the history reads newest first.
  const sort = status === 'OPEN' ? { expectedMoveInDate: 1 } : { createdAt: -1 }

  const [bookings, total, grouped] = await Promise.all([
    Booking.find(filter).populate(POPULATE).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Booking.countDocuments(filter),
    Booking.aggregate([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ])
  const counts = Object.fromEntries(BOOKING_STATUSES.map((s) => [s, 0]))
  for (const g of grouped) counts[g._id] = g.n

  const access = await accessByProperty(user)
  return {
    bookings: bookings.map((booking) => bookingView(booking, access)),
    counts,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  }
}

export const getBooking = async ({ user, id }) => view(user, await loadBooking(user, id))

const makeReceipt = (user, receipt) => ({
  amount: receipt.amount,
  method: receipt.method,
  reference: receipt.reference || null,
  receivedOn: todayInIndia(),
  recordedBy: user._id,
  recordedByName: user.name,
})

const requireCollect = (user, propertyId) =>
  checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.COLLECT_RENT })

export const createBooking = async ({ user, data }) => {
  const { propertyId } = data
  await checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.MANAGE_BOOKINGS })
  if (data.receipt) await requireCollect(user, propertyId)
  if (data.receipt?.reference && (await referenceUsedElsewhere({ organization: user.organization, reference: data.receipt.reference }))) {
    throw createError('This transaction number has already been recorded.', 409)
  }

  let enquiry = null
  if (data.enquiryId) {
    enquiry = await Enquiry.findOne({ _id: data.enquiryId, organization: user.organization })
    if (!enquiry) throw createError('Enquiry not found.', 404)
    await checkPropertyAccess({ user, propertyId: enquiry.property, permission: PERMISSIONS.MANAGE_BOOKINGS })
    if (enquiry.status === 'CONVERTED') throw createError('This person has already moved in.', 409)
    const existing = await Booking.exists({ enquiry: enquiry._id, status: { $in: OPEN_BOOKING_STATUSES } })
    if (existing) throw createError('This enquiry already has an open booking.', 409)
  }

  const phone = localPhone(data.phone)
  if (await Booking.exists({ organization: user.organization, 'guest.phone': phone, status: { $in: OPEN_BOOKING_STATUSES } })) {
    throw createError('There is already an open booking for this mobile number.', 409)
  }

  const moveInDay = dayOf(data.expectedMoveInDate)
  if (moveInDay < todayInIndia()) throw createError('The move-in date cannot be in the past.', 400)

  const terms = termsFor({ moveInDay, agreementMonths: data.agreementMonths, lockInMonths: data.lockInMonths, expectedMoveOutDate: data.expectedMoveOutDate })

  // A walk-in has a lead too, so every booking shows up in the lead summary. An open lead with the same
  // number is used before a new one is made.
  if (!enquiry) {
    const contact = normalizePhone(data.phone)
    enquiry =
      (await Enquiry.findOne({ organization: user.organization, property: propertyId, phone: contact, status: { $in: OPEN_ENQUIRY_STATUSES } }).sort({ createdAt: -1 })) ||
      new Enquiry({
        organization: user.organization,
        property: propertyId,
        name: data.name,
        phone: contact,
        email: data.email || null,
        gender: data.gender || null,
        sharing: data.sharing || null,
        moveInDate: data.expectedMoveInDate,
        source: data.source || 'WALK_IN',
        createdBy: user._id,
      })
  }

  const place = await resolveBed({
    organization: user.organization, propertyId, roomId: data.roomId, bedId: data.bedId, moveInDate: data.expectedMoveInDate,
  })

  // Who referred them, if anyone. A walk-in marked as a referral must say who.
  if (data.source === 'REFERRAL' && !data.referral && !enquiry.referral) throw createError('Say who referred them.', 400)
  if (data.referral) {
    enquiry.referral = await buildReferral({ user, input: data.referral, referredPhone: enquiry.phone, current: enquiry.referral?.toObject() || null })
    enquiry.source = 'REFERRAL'
  }

  const receipts = data.receipt ? [makeReceipt(user, data.receipt)] : []
  // Left empty, the rent and deposit are the listed ones. Anything else is recorded as a change.
  const listed = await listedFor(propertyId, place.room)
  const agreed = { monthlyRent: data.monthlyRent ?? listed.listPrice ?? 0, depositAmount: data.depositAmount ?? listed.listDeposit ?? 0 }
  const asked = data.amount ?? 0
  const paid = data.receipt?.amount || 0
  if (asked > 0 && paid > asked) throw createError(`The token asked is ${rupees(asked)}; ${rupees(paid)} is more than that.`, 400)
  checkNotTooMuch(paid, agreed.monthlyRent, agreed.depositAmount)

  const booking = await Booking.create({
    organization: user.organization,
    property: propertyId,
    enquiry: enquiry?._id || null,
    guest: { name: data.name, phone, email: data.email || null, gender: data.gender || null },
    room: place.room,
    bed: place.bed,
    sharing: data.sharing || null,
    expectedMoveInDate: data.expectedMoveInDate,
    ...terms,
    ...agreed,
    ...listed,
    priceChanges: bookingPriceChanges({ agreed, listed, by: user, stage: 'BOOKING' }),
    amount: asked,
    receipts,
    paymentStatus: paymentStatusFor(asked, paid),
    // Money in hand confirms the booking.
    status: paid > 0 ? 'CONFIRMED' : 'PENDING',
    confirmedBy: paid > 0 ? user._id : null,
    confirmedAt: paid > 0 ? new Date() : null,
    notes: data.notes || '',
    createdBy: user._id,
  }).catch((error) => { throw duplicateHold(error) })

  if (enquiry) {
    enquiry.status = 'BOOKED'
    enquiry.booking = booking._id
    enquiry.property = propertyId
    enquiry.notes.push({ text: `Booked${paid ? ` with ${rupees(paid)} token` : ''}, moving in on ${moveInDay}.`, by: user._id, byName: user.name })
    await enquiry.save()
  }

  notifyStaff({
    organization: user.organization,
    property: propertyId,
    type: 'BOOKING_NEW',
    title: 'New booking',
    message: `${data.name} booked for ${moveInDay}${paid ? ` and paid ${rupees(paid)}` : ''}. Added by ${user.name}.`,
    data: { bookingId: booking._id },
    external: false,
  })

  return view(user, booking)
}

const mustBeOpen = (booking) => {
  if (!OPEN_BOOKING_STATUSES.includes(booking.status)) {
    throw createError(`This booking is ${booking.status === 'COMPLETED' ? 'already moved in' : booking.status.toLowerCase()}.`, 409)
  }
  if (booking.checkInStartedAt && Date.now() - booking.checkInStartedAt.getTime() < 120000) {
    throw createError('A move-in is being saved for this booking. Try again in a moment.', 409)
  }
}

export const updateBooking = async ({ user, id, data }) => {
  const booking = await loadBooking(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  mustBeOpen(booking)

  const moveInDate = data.expectedMoveInDate || booking.expectedMoveInDate
  if (data.expectedMoveInDate && dayOf(moveInDate) < todayInIndia()) throw createError('The move-in date cannot be in the past.', 400)

  if (data.bedId !== undefined || data.roomId !== undefined || data.expectedMoveInDate) {
    const bedId = data.bedId !== undefined ? data.bedId : booking.bed
    const place = await resolveBed({
      organization: user.organization,
      propertyId: booking.property,
      roomId: data.roomId !== undefined ? data.roomId : booking.room,
      bedId,
      moveInDate,
      bookingId: booking._id,
    })
    booking.room = place.room
    booking.bed = place.bed
    booking.expectedMoveInDate = moveInDate
  }

  const termsChanged = data.agreementMonths !== undefined || data.lockInMonths !== undefined || data.expectedMoveOutDate !== undefined || Boolean(data.expectedMoveInDate)
  if (termsChanged) {
    // A new date or length moves the move-out date with it, unless one is given.
    const recalculate = data.expectedMoveOutDate === undefined && data.agreementMonths === undefined && !data.expectedMoveInDate
    Object.assign(booking, termsFor({
      moveInDay: dayOf(booking.expectedMoveInDate),
      agreementMonths: data.agreementMonths ?? booking.agreementMonths,
      lockInMonths: data.lockInMonths ?? booking.lockInMonths,
      expectedMoveOutDate: data.expectedMoveOutDate || (recalculate ? booking.expectedMoveOutDate : null),
    }))
  }
  const previous = { monthlyRent: booking.monthlyRent, depositAmount: booking.depositAmount }
  // A different room has its own listed price. The agreed amounts change only if they are sent.
  if (data.bedId !== undefined || data.roomId !== undefined) Object.assign(booking, await listedFor(booking.property, booking.room))
  for (const field of ['monthlyRent', 'depositAmount', 'amount', 'notes', 'sharing']) {
    if (data[field] !== undefined) booking[field] = data[field]
  }
  booking.priceChanges.push(...bookingPriceChanges({ previous, agreed: data, listed: booking, by: user, stage: 'EDIT' }))
  if (data.gender !== undefined) booking.guest.gender = data.gender
  booking.paymentStatus = paymentStatusFor(booking.amount, tokenPaid(booking))

  await booking.save().catch((error) => { throw duplicateHold(error) })
  return view(user, booking)
}

export const addReceipt = async ({ user, id, receipt, key = null }) => {
  const found = await loadBooking(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  await requireCollect(user, found.property)

  await saveOnce({
    user, key, action: 'BOOKING_RECEIPT', payload: { id, ...receipt },
    work: async (session) => {
      const booking = await Booking.findById(found._id).session(session)
      mustBeOpen(booking)
      if (receipt.reference && (await referenceUsedElsewhere({ organization: user.organization, reference: receipt.reference, tenantId: booking.tenant, bookingId: booking._id }))) {
        throw createError('This transaction number has already been recorded.', 409)
      }
      const paid = tokenPaid(booking) + receipt.amount
      if (booking.amount > 0 && paid > booking.amount) {
        throw createError(`Only ${rupees(booking.amount - tokenPaid(booking))} of the token is left to collect.`, 400)
      }
      checkNotTooMuch(paid, booking.monthlyRent, booking.depositAmount)
      booking.receipts.push(makeReceipt(user, receipt))
      booking.paymentStatus = paymentStatusFor(booking.amount, paid)
      if (booking.status === 'PENDING') {
        booking.status = 'CONFIRMED'
        booking.confirmedBy = user._id
        booking.confirmedAt = new Date()
      }
      await booking.save({ session })
      return { _id: booking._id }
    },
  })
  return view(user, await loadBooking(user, id, PERMISSIONS.MANAGE_BOOKINGS))
}

export const confirmBooking = async ({ user, id }) => {
  const booking = await loadBooking(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  if (booking.status !== 'PENDING') throw createError('Only pending bookings can be confirmed.', 409)
  booking.status = 'CONFIRMED'
  booking.confirmedBy = user._id
  booking.confirmedAt = new Date()
  await booking.save()
  return view(user, booking)
}

export const cancelBooking = async ({ user, id, reason, refundAmount = 0, refundMethod = null }) => {
  const booking = await loadBooking(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  mustBeOpen(booking)

  const paid = tokenPaid(booking)
  if (refundAmount > paid) throw createError(`Only ${rupees(paid)} was received, so ${rupees(refundAmount)} cannot be returned.`, 400)
  if (refundAmount > 0) {
    await requireCollect(user, booking.property)
    if (!refundMethod) throw createError('Choose how the money was returned.', 400)
  }

  // Someone who is not joining should not have their ID photos kept.
  const idFiles = [...booking.kyc.documents]
  booking.kyc.documents = []
  booking.status = 'CANCELLED'
  booking.cancelledBy = user._id
  booking.cancelledAt = new Date()
  booking.cancellationReason = reason || ''
  if (refundAmount > 0) booking.refund = { amount: refundAmount, method: refundMethod, on: todayInIndia() }
  await booking.save()
  await Promise.all(idFiles.map((d) => deleteKycFile(d)))

  if (booking.enquiry) {
    await Enquiry.updateOne(
      { _id: booking.enquiry, status: 'BOOKED' },
      {
        $set: { status: 'CONTACTED', booking: null },
        $push: { notes: { text: `Booking cancelled${reason ? `: ${reason}` : '.'}`.slice(0, 1000), by: user._id, byName: user.name, at: new Date() } },
      }
    )
  }
  return view(user, booking)
}

// Bookings that took money are kept as a record.
export const deleteBooking = async ({ user, id }) => {
  const booking = await loadBooking(user, id, PERMISSIONS.REMOVE_BOOKINGS)
  if (!['CANCELLED', 'EXPIRED'].includes(booking.status)) throw createError('Only cancelled or expired bookings can be deleted.', 409)
  if (booking.receipts.length) throw createError('Money was received on this booking, so it is kept as a record.', 409)
  await Enquiry.updateOne({ booking: booking._id }, { $set: { booking: null } })
  await booking.deleteOne()
  return { deleted: true }
}

// Closes unpaid bookings whose move-in day has passed, releasing their beds.
export const expirePendingBookings = async ({ user }) => {
  if (user.role !== 'BUSINESS_OWNER') throw createError('Only business owners can expire bookings.', 403)
  const filter = {
    organization: user.organization,
    status: 'PENDING',
    'receipts.0': { $exists: false },
    expectedMoveInDate: { $lt: new Date(todayInIndia()) },
  }
  const stale = await Booking.find(filter).select('kyc.documents').lean()
  const ids = stale.map((b) => b._id)
  if (ids.length) {
    await Booking.updateMany({ _id: { $in: ids } }, { $set: { status: 'EXPIRED', 'kyc.documents': [] } })
    await Promise.all(stale.flatMap((b) => b.kyc?.documents || []).map((d) => deleteKycFile(d)))
    await Enquiry.updateMany({ booking: { $in: ids }, status: 'BOOKED' }, { $set: { status: 'CONTACTED', booking: null } })
  }
  return { modifiedCount: ids.length }
}
