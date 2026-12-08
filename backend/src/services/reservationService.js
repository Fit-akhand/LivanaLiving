import Advance from '../models/Advance.js'
import crypto from 'node:crypto'

import Booking from '../models/Booking.js'
import Payment from '../models/Payment.js'
import PaymentSettings from '../models/PaymentSettings.js'
import Property from '../models/Property.js'
import Reservation, { WAITING_STATUSES } from '../models/Reservation.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { normalizePhone } from '../messaging/phone.js'
import { audienceProblem, bedsStillOpen, moveInProblem, reservationOpen } from '../utils/reservationRules.js'
import { isPhoto } from '../utils/photoCheck.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, notifyStaff } from './access.js'
import { BOOKING_VIEW, createBooking, localPhone } from './bookingService.js'
import { findPublicListing, vacancySummary } from './listingService.js'

const fingerprint = (token) => crypto.createHash('sha256').update(String(token)).digest('hex')
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

// --------------------------------------------------
// PUBLIC SIDE (no sign-in)
// --------------------------------------------------

const openListing = async (orgSlug, propertySlug) => {
  const { org, listing, property } = await findPublicListing(orgSlug, propertySlug)
  const payment = await PaymentSettings.findOne({ organization: org._id, property: property._id }).select('upiId accountName isEnabled').lean()
  if (!reservationOpen(listing, payment)) throw createError('Online reservation is not available for this property. Please send an enquiry.', 404)
  return { org, listing, property, payment }
}

// Free beds per sharing type, less the requests already waiting for a check.
const openBeds = async (propertyId) => {
  const [vacancy, waiting] = await Promise.all([
    vacancySummary(propertyId),
    Reservation.find({ property: propertyId, status: { $in: WAITING_STATUSES } }).select('sharing').lean(),
  ])
  return vacancy.types.map((t) => ({ type: t.type, open: bedsStillOpen(t.available, waiting.filter((w) => w.sharing === t.type).length) }))
}

// What the payer needs. Only the UPI ID is shown to the public, never the bank account number.
export const getReserveInfo = async (orgSlug, propertySlug) => {
  const { listing, property, payment } = await openListing(orgSlug, propertySlug)
  return {
    property: property.name,
    amount: listing.reserveAmount,
    terms: listing.reserveTerms || '',
    audience: listing.audience,
    upi: { upiId: payment.upiId, name: payment.accountName || '' },
    types: await openBeds(property._id),
  }
}

// Everything that can be refused is checked here, before the person is asked to pay.
const eligibility = async ({ org, listing, property }, data) => {
  if (data.amount !== listing.reserveAmount) throw createError('The token amount has changed. Please reload the page before paying.', 409)
  const problem = moveInProblem(data.moveInDate) || audienceProblem(listing.audience, data.gender)
  if (problem) throw createError(problem, 400)
  const phone = localPhone(data.phone)

  const [waiting, booked] = await Promise.all([
    Reservation.exists({ property: property._id, phone, status: { $in: WAITING_STATUSES } }),
    Booking.exists({ organization: org._id, 'guest.phone': phone, status: { $in: ['PENDING', 'CONFIRMED'] } }),
  ])
  if (waiting || booked) throw createError('This mobile number already has a request or a booking with us. Please call us, and do not pay again.', 409)

  const beds = await openBeds(property._id)
  if (!beds.find((b) => b.type === data.sharing)?.open) {
    throw createError('No bed of this kind is open for online reservation now. If you have already paid, please call us.', 409)
  }
  return phone
}

export const checkReservation = async (orgSlug, propertySlug, data) => {
  await eligibility(await openListing(orgSlug, propertySlug), data)
  return { ok: true }
}

export const createReservation = async (orgSlug, propertySlug, data) => {
  const found = await openListing(orgSlug, propertySlug)
  const { org, listing, property } = found
  const phone = await eligibility(found, data)

  const [asked, paid, receipt, advance] = await Promise.all([
    Reservation.exists({ organization: org._id, utr: data.utr, status: { $ne: 'REJECTED' } }),
    Payment.exists({ organization: org._id, transactionReference: data.utr, status: { $in: ['PENDING', 'VERIFIED'] } }),
    Booking.exists({ organization: org._id, 'receipts.reference': data.utr }),
    Advance.exists({ organization: org._id, reference: data.utr, status: 'ACTIVE' }),
  ])
  if (asked || paid || receipt || advance) throw createError('This transaction number has already been used. Check it, or call us.', 409)

  const token = crypto.randomBytes(24).toString('base64url')
  const reservation = await Reservation.create({
    organization: org._id,
    property: property._id,
    name: data.name,
    phone,
    gender: data.gender,
    sharing: data.sharing,
    moveInDay: data.moveInDate,
    amount: listing.reserveAmount,
    utr: data.utr,
    tokenHash: fingerprint(token),
  }).catch((error) => {
    if (error?.code === 11000) throw createError('We already have this request. Please do not pay again.', 409)
    throw error
  })

  notifyStaff({
    organization: org._id,
    property: property._id,
    type: 'BOOKING_NEW',
    title: 'Online reservation to check',
    message: `${reservation.name} says they paid ${rupees(reservation.amount)} to reserve a bed at ${property.name}. Check the bank, then approve it under Bookings.`,
    data: { reservationId: reservation._id },
    external: false,
  })

  return { token }
}

// The private page of the person who asked.
export const getReservationStatus = async (token) => {
  const reservation = await Reservation.findOne({ tokenHash: fingerprint(token) })
    .populate('property', 'name address city')
    .populate({ path: 'booking', select: 'status room bed expectedMoveInDate', populate: [{ path: 'room', select: 'roomNumber' }, { path: 'bed', select: 'bedNumber' }] })
    .lean()
  if (!reservation) throw createError('This page does not exist.', 404)
  const status = reservation.status === 'CHECKING' ? 'PENDING' : reservation.status
  const booking = reservation.booking
  return {
    status,
    firstName: reservation.name.split(/\s+/)[0],
    property: reservation.property?.name || '',
    amount: reservation.amount,
    hasProof: Boolean(reservation.hasProof),
    utrEnding: reservation.utr.slice(-4),
    sentOn: reservation.createdAt,
    moveInDay: reservation.moveInDay,
    reason: status === 'REJECTED' ? reservation.rejectReason : '',
    // A booking cancelled later is no longer a held bed.
    bed: status === 'APPROVED' && booking && ['PENDING', 'CONFIRMED', 'COMPLETED'].includes(booking.status)
      ? { roomNumber: booking.room?.roomNumber, bedNumber: booking.bed?.bedNumber, moveInDate: booking.expectedMoveInDate }
      : null,
  }
}

// The optional payment photo, added with the private link. Only a request still waiting takes one, so
// nobody can store files here without first making a request.
export const addReservationProof = async (token, file) => {
  const reservation = await Reservation.findOne({ tokenHash: fingerprint(token) }).select('+proof')
  if (!reservation) throw createError('This page does not exist.', 404)
  if (reservation.status !== 'PENDING') throw createError('This request has already been checked.', 409)
  if (!file) throw createError('Choose a photo.', 400)
  if (!isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP photo.', 400)

  const saved = await saveKycFile({ organization: reservation.organization, tenantId: `reservation-${reservation._id}`, buffer: file.buffer, mimeType: file.mimetype })
  const old = reservation.proof?.storage ? reservation.proof.toObject() : null
  const updated = await Reservation.updateOne(
    { _id: reservation._id, status: 'PENDING' },
    { $set: { proof: { ...saved, mimeType: file.mimetype, uploadedAt: new Date() }, hasProof: true } }
  )
  if (!updated.matchedCount) {
    await deleteKycFile(saved)
    throw createError('This request has already been checked.', 409)
  }
  if (old) await deleteKycFile(old)
  return { hasProof: true }
}

// --------------------------------------------------
// STAFF SIDE
// --------------------------------------------------

// Approving means saying the money is in the bank, so it needs the right to verify payments as well.
const DECIDE = [PERMISSIONS.MANAGE_BOOKINGS, PERMISSIONS.VERIFY_PAYMENTS]

const canDecide = async (user, propertyId) => {
  for (const permission of DECIDE) {
    if (!(await checkPropertyAccess({ user, propertyId, permission }).then(() => true, () => false))) return false
  }
  return true
}

export const listReservations = async ({ user, propertyId, status = 'WAITING' }) => {
  const allowed = (await accessiblePropertyIds(user, BOOKING_VIEW)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
  const filter = { organization: user.organization, property: propertyId || { $in: allowed } }
  if (status === 'WAITING') filter.status = { $in: WAITING_STATUSES }
  else if (status !== 'ALL') filter.status = status

  const rows = await Reservation.find(filter).sort({ createdAt: status === 'WAITING' ? 1 : -1 }).limit(100).populate('property', 'name').select('-tokenHash').lean()
  const ids = [...new Set(rows.map((r) => String(r.property?._id)))]
  const rights = new Map(await Promise.all(ids.map(async (id) => [id, await canDecide(user, id)])))
  return { reservations: rows.map((r) => ({ ...r, canDecide: rights.get(String(r.property?._id)) || false })) }
}

const loadForDecision = async (user, id) => {
  const reservation = await Reservation.findOne({ _id: id, organization: user.organization })
  if (!reservation) throw createError('Request not found.', 404)
  for (const permission of DECIDE) await checkPropertyAccess({ user, propertyId: reservation.property, permission })
  return reservation
}

// Takes the request, so two people cannot decide it at once. A claim left behind by a crash lapses.
const claim = async (reservation) => {
  const claimed = await Reservation.findOneAndUpdate(
    { _id: reservation._id, $or: [{ status: 'PENDING' }, { status: 'CHECKING', checkingSince: { $lt: new Date(Date.now() - 120000) } }] },
    { $set: { status: 'CHECKING', checkingSince: new Date() } },
    { returnDocument: 'after' }
  )
  if (!claimed) throw createError('This request has already been decided, or someone is deciding it now.', 409)
  return claimed
}

// A payment screenshot can show private banking details, so only the people who decide may open it.
export const findReservationProof = async ({ user, id }) => {
  await loadForDecision(user, id)
  const reservation = await Reservation.findOne({ _id: id, organization: user.organization }).select('+proof')
  if (!reservation?.proof?.storage) throw createError('No photo was added to this request.', 404)
  return reservation.proof
}

const decided = (user) => ({ decidedBy: user._id, decidedByName: user.name, decidedAt: new Date(), checkingSince: null })

export const approveReservation = async ({ user, id, data }) => {
  const reservation = await claim(await loadForDecision(user, id))
  try {
    // An approval that stopped halfway has already made the booking: finish it instead of booking twice.
    const made = await Booking.findOne({ organization: user.organization, 'receipts.reference': reservation.utr }).select('_id')
    let bookingId = made?._id
    if (!bookingId) {
      const property = await Property.exists({ _id: reservation.property, organization: user.organization, status: 'ACTIVE' })
      if (!property) throw createError('This property is not active.', 409)
      const booking = await createBooking({
        user,
        data: {
          propertyId: String(reservation.property),
          source: 'WEBSITE',
          name: reservation.name,
          phone: normalizePhone(reservation.phone),
          gender: reservation.gender,
          sharing: reservation.sharing,
          bedId: data.bedId,
          expectedMoveInDate: new Date(data.moveInDate),
          ...(data.monthlyRent !== undefined ? { monthlyRent: data.monthlyRent } : {}),
          ...(data.depositAmount !== undefined ? { depositAmount: data.depositAmount } : {}),
          amount: reservation.amount,
          receipt: { amount: reservation.amount, method: 'UPI', reference: reservation.utr },
          notes: 'Reserved online',
        },
      })
      bookingId = booking._id
    }
    await Reservation.updateOne({ _id: reservation._id }, { $set: { status: 'APPROVED', booking: bookingId, ...decided(user) } })
    return { bookingId }
  } catch (error) {
    await Reservation.updateOne({ _id: reservation._id, status: 'CHECKING' }, { $set: { status: 'PENDING', checkingSince: null } })
    throw error
  }
}

export const rejectReservation = async ({ user, id, reason }) => {
  const reservation = await claim(await loadForDecision(user, id))
  await Reservation.updateOne({ _id: reservation._id }, { $set: { status: 'REJECTED', rejectReason: reason, ...decided(user) } })
  return { rejected: true }
}
