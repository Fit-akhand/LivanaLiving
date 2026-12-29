import Allocation from '../models/Allocation.js'
import Bed from '../models/Bed.js'
import Booking, { OPEN_BOOKING_STATUSES } from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Enquiry from '../models/Enquiry.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import Room from '../models/Room.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { paymentMethodFor, splitMoveInMoney, splitReceipts, tokenPaid } from '../utils/bookingRules.js'
import { addDays, todayInIndia } from '../utils/passRules.js'
import { bookingPriceChanges } from '../utils/pricing.js'
import { missingPersonDetails } from '../utils/licenceRules.js'
import { agreementEndDay, dueDayFromCycle } from '../utils/agreementDates.js'
import { checkPropertyAccess, createError, notifyStaff } from './access.js'
import { openBookingForBed } from './bookingHolds.js'
import { dayOf, listedFor, loadBooking, localPhone } from './bookingService.js'
import { verifyPayment } from './paymentService.js'
import { referenceUsedElsewhere } from './transactionReferences.js'
import { mayHandle, monthAfter, recordAdvance, useAdvances } from './advanceService.js'

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

// Moving someone in needs every right it uses: bookings, tenants, beds, rent and (when taken) money.
const assertCanMoveIn = async (user, propertyId, collects) => {
  const needed = [PERMISSIONS.ADD_TENANTS, PERMISSIONS.ADD_ALLOCATIONS, PERMISSIONS.ADD_DUES]
  if (collects) needed.push(PERMISSIONS.COLLECT_RENT)
  for (const permission of needed) await checkPropertyAccess({ user, propertyId, permission })
}

const canVerify = async (user, propertyId) => {
  if (user.role === 'BUSINESS_OWNER') return true
  if (user.role !== 'PROPERTY_MANAGER') return false
  return checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.VERIFY_PAYMENTS }).then(() => true, () => false)
}

// One click from a booking: creates the tenant, gives them the bed, sets up rent and records the money.
export const moveIn = async ({ user, bookingId, data }) => {
  const booking = await loadBooking(user, bookingId, PERMISSIONS.MANAGE_BOOKINGS)
  if (!OPEN_BOOKING_STATUSES.includes(booking.status)) {
    throw createError(booking.status === 'COMPLETED' ? 'This person has already moved in.' : `This booking is ${booking.status.toLowerCase()}.`, 409)
  }

  const token = tokenPaid(booking)
  const depositNow = data.depositNow?.amount || 0
  const rentNow = data.rentNow?.amount || 0
  await assertCanMoveIn(user, booking.property, depositNow + rentNow > 0)

  const moveInDay = dayOf(data.moveInDate)
  const today = todayInIndia()
  if (moveInDay > today) throw createError('Move-in is recorded on the day the person arrives. Choose today or an earlier date.', 400)
  if (moveInDay < addDays(today, -365)) throw createError('The move-in date is more than a year old.', 400)

  for (const received of [data.depositNow, data.rentNow]) {
    if (received?.reference && (await referenceUsedElsewhere({ organization: user.organization, reference: received.reference, tenantId: booking.tenant, bookingId: booking._id }))) {
      throw createError('This transaction number has already been recorded.', 409)
    }
  }
  const money = splitMoveInMoney({
    token,
    tokenAppliesTo: data.tokenAppliesTo,
    depositNow,
    rentNow,
    firstMonthRent: data.firstMonthRent,
    agreedDeposit: data.depositAmount,
    monthlyRent: data.monthlyRent,
  })

  // Advance rent: checked now, so staff get a clear error and nothing is half done.
  if (money.advance > 0) {
    if (!(await mayHandle(user, booking.property))) throw createError('Only the owner or a manager who can verify payments can take advance rent. Take only the first month, or ask them.', 403)
    if (data.rentNow.method !== 'CASH' && !data.rentNow.reference) throw createError('Enter the transaction number for the advance rent.', 400)
  }

  const bed = await Bed.findOne({ _id: data.bedId, property: booking.property, organization: user.organization })
  if (!bed) throw createError('Bed not found in this property.', 404)
  const room = await Room.findById(bed.room).select('status roomNumber')
  if (room?.status !== 'ACTIVE') throw createError('That room is not in use.', 400)
  if (bed.status !== 'AVAILABLE') {
    throw createError(bed.status === 'OCCUPIED' ? 'That bed is still occupied. Move the current resident out first, or pick another bed.' : 'That bed is not in use.', 409)
  }
  if (await openBookingForBed(bed._id, booking._id)) throw createError('That bed is booked for someone else.', 409)

  const name = (data.name || booking.guest?.name || '').trim()
  // A quick move-in skips the ID, licence and agreement details; they can be added later from the checklist.
  const gender = data.gender || booking.guest?.gender || (data.skipDetails ? 'OTHER' : undefined)
  let tenant = booking.tenant ? await Tenant.findById(booking.tenant) : null
  let phone = null
  if (!tenant) {
    if (name.length < 2) throw createError('Enter the resident’s name.', 400)
    if (!gender) throw createError('Choose the gender.', 400)
    phone = localPhone(data.phone || booking.guest?.phone)
    // The licence details come first, so the agreement can be completed on the spot.
    const missing = data.skipDetails ? [] : missingPersonDetails({ name, gender, details: booking.kyc?.details || {} })
    if (missing.length) throw createError(`Fill in the licence details first: ${missing.join(', ')}.`, 400)
    const same = await Tenant.findOne({ organization: user.organization, phone: { $in: [phone, `+91${phone}`] }, status: { $ne: 'LEFT' } }).select('name')
    if (same) throw createError(`${same.name} is already a resident with this mobile number.`, 409)
  }

  const agreementMonths = data.agreementMonths ?? booking.agreementMonths
  const lockInMonths = data.lockInMonths ?? booking.lockInMonths
  if (lockInMonths > agreementMonths) throw createError('The lock-in period cannot be longer than the agreement.', 400)
  // Counted from the day they actually move in. A date typed by hand is kept.
  const plannedDay = booking.expectedMoveOutDate ? dayOf(booking.expectedMoveOutDate) : null
  const typed = plannedDay && plannedDay !== agreementEndDay(dayOf(booking.expectedMoveInDate), booking.agreementMonths) ? plannedDay : null
  const endDay = data.expectedMoveOutDate ? dayOf(data.expectedMoveOutDate) : typed || agreementEndDay(moveInDay, agreementMonths)
  if (endDay <= moveInDay) throw createError('The move-out date must be after the move-in date.', 400)
  const agreement = { agreementMonths, lockInMonths, agreementEndDate: new Date(endDay) }

  // Take the booking, so a second tap or a second person cannot move it in twice.
  const claimed = await Booking.findOneAndUpdate(
    {
      _id: booking._id,
      status: { $in: OPEN_BOOKING_STATUSES },
      $or: [{ checkInStartedAt: null }, { checkInStartedAt: { $lt: new Date(Date.now() - 120000) } }],
    },
    { $set: { checkInStartedAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!claimed) throw createError('This move-in is already being saved.', 409)

  // Undo steps, run newest first if anything fails. (Written this way so it also works on a single database server.)
  const undo = [() => Booking.updateOne({ _id: booking._id }, { $set: { checkInStartedAt: null } })]
  let result
  try {
    const taken = await Bed.findOneAndUpdate({ _id: bed._id, status: 'AVAILABLE' }, { $set: { status: 'OCCUPIED' } })
    if (!taken) throw createError('That bed has just been taken. Pick another one.', 409)
    undo.push(() => Bed.updateOne({ _id: bed._id }, { $set: { status: 'AVAILABLE' } }))

    const moveInDate = new Date(moveInDay)
    // ID details and photos taken at booking go straight onto the new resident's profile.
    const idDetails = booking.kyc?.details?.toObject ? booking.kyc.details.toObject() : booking.kyc?.details || {}
    const idDocuments = (booking.kyc?.documents || []).map((d) => (d.toObject ? d.toObject() : d))

    if (!tenant) {
      tenant = await Tenant.create({
        kyc: { details: idDetails, documents: idDocuments },
        ...agreement,
        address: idDetails.permanentAddress || undefined,
        organization: user.organization,
        property: booking.property,
        name,
        phone,
        email: data.email || booking.guest?.email || null,
        gender,
        emergencyContact: data.emergencyContact || undefined,
        moveInDate,
      })
      const id = tenant._id
      undo.push(() => Tenant.deleteOne({ _id: id }))
    } else if (await Allocation.exists({ tenant: tenant._id, status: 'ACTIVE' })) {
      throw createError('This resident already has a bed.', 409)
    } else {
      await Tenant.updateOne({ _id: tenant._id }, { $set: agreement })
    }

    const allocation = await Allocation.create({
      organization: user.organization,
      property: booking.property,
      tenant: tenant._id,
      room: bed.room,
      bed: bed._id,
      startDate: moveInDate,
      notes: `Moved in from booking ${booking._id}`,
    })
    undo.push(() => Allocation.deleteOne({ _id: allocation._id }))

    const owner = { organization: user.organization, property: booking.property, tenant: tenant._id }

    if (await RentPlan.exists({ tenant: tenant._id, status: 'ACTIVE' })) throw createError('This resident already has a rent plan.', 409)
    const dueDay = data.dueDay ?? dueDayFromCycle(data.cycle, moveInDay)
    const plan = await RentPlan.create({ ...owner, allocation: allocation._id, monthlyRent: data.monthlyRent, dueDay, startDate: moveInDate })
    undo.push(() => RentPlan.deleteOne({ _id: plan._id }))

    const due = await RentDue.create({
      ...owner,
      allocation: allocation._id,
      rentPlan: plan._id,
      billingMonth: moveInDay.slice(0, 7),
      dueDate: moveInDate,
      amount: data.firstMonthRent,
      status: data.firstMonthRent > 0 ? 'PENDING' : 'PAID',
      notes: 'First month, created at move-in',
    })
    undo.push(() => RentDue.deleteOne({ _id: due._id }))

    const fromToken = splitReceipts(booking.receipts, money.rentFromToken)

    if (money.deposit > 0 || data.depositAmount > 0) {
      const receipts = [
        ...(money.depositFromToken
          ? fromToken.deposit.map((r) => ({
              amount: r.amount, method: r.method, reference: r.reference, receivedOn: r.receivedOn,
              recordedBy: r.recordedBy, recordedByName: r.recordedByName, note: 'Booking token',
            }))
          : []),
        ...(depositNow
          ? [{ amount: depositNow, method: data.depositNow.method, reference: data.depositNow.reference || null, receivedOn: today, recordedBy: user._id, recordedByName: user.name, note: 'At move-in' }]
          : []),
      ]
      const last = receipts[receipts.length - 1]
      const deposit = await Deposit.create({
        ...owner,
        amount: money.deposit,
        agreedAmount: data.depositAmount,
        receivedOn: last?.receivedOn || today,
        method: last?.method || 'CASH',
        receipts,
        recordedBy: user._id,
      })
      undo.push(() => Deposit.deleteOne({ _id: deposit._id }))
    }

    // Rent money: the token (if it goes to rent) and anything paid on the spot.
    const rentPayments = []
    if (money.rentFromToken) {
      for (const r of fromToken.rent) {
        rentPayments.push({ amount: r.amount, method: paymentMethodFor(r.method), transactionReference: r.reference, paymentDate: new Date(r.receivedOn), recordedBy: r.recordedBy || user._id, notes: 'Booking token' })
      }
    }
    if (money.rentNow > 0) {
      rentPayments.push({ amount: money.rentNow, method: paymentMethodFor(data.rentNow.method), transactionReference: data.rentNow.reference || null, paymentDate: new Date(), recordedBy: user._id, notes: 'Collected at move-in' })
    }
    const payments = rentPayments.length
      ? await Payment.insertMany(rentPayments.map((p) => ({ ...owner, rentDue: due._id, status: 'PENDING', ...p })))
      : []
    if (payments.length) undo.push(() => Payment.deleteMany({ _id: { $in: payments.map((p) => p._id) } }))

    // The bed taken may not be the one booked, so its listed price is looked up again.
    const listed = await listedFor(booking.property, bed.room)
    const priceChanges = bookingPriceChanges({
      previous: { monthlyRent: booking.monthlyRent || listed.listPrice, depositAmount: booking.depositAmount || listed.listDeposit },
      agreed: { monthlyRent: data.monthlyRent, depositAmount: data.depositAmount },
      listed, by: user, stage: 'MOVE_IN',
    })

    await Booking.updateOne(
      { _id: booking._id },
      {
        $push: { priceChanges: { $each: priceChanges } },
        $set: {
          ...listed,
          // The photos now belong to the resident (kept on the booking only if the resident already existed).
          ...(booking.tenant ? {} : { 'kyc.documents': [] }),
          status: 'COMPLETED', tenant: tenant._id, room: bed.room, bed: bed._id, allocation: allocation._id,
          monthlyRent: data.monthlyRent, depositAmount: data.depositAmount,
          agreementMonths, lockInMonths, expectedMoveOutDate: agreement.agreementEndDate,
          checkedInAt: new Date(), checkedInBy: user._id, checkInStartedAt: null,
        },
      }
    )
    result = { tenant, payments }
  } catch (error) {
    for (const step of undo.reverse()) {
      await step().catch((e) => console.error('[move-in] undo failed:', e.message))
    }
    throw error
  }

  // Everything below is extra: the move-in is already saved.
  if (booking.enquiry) {
    await Enquiry.updateOne(
      { _id: booking.enquiry },
      {
        $set: { status: 'CONVERTED', tenant: result.tenant._id },
        $push: { notes: { text: `Moved in on ${moveInDay}.`, by: user._id, byName: user.name, at: new Date() } },
      }
    )
  }

  let verified = 0
  if (result.payments.length && data.markVerified && (await canVerify(user, booking.property))) {
    for (const payment of result.payments) {
      try {
        await verifyPayment({ user, paymentId: payment._id })
        verified += 1
      } catch (error) {
        console.error('[move-in] could not verify a payment:', error.message)
      }
    }
  }
  const awaiting = result.payments.length - verified

  // The extra months go in as advance rent, with the same transaction number. The move-in is already saved.
  let advanceSaved = 0
  let advanceNote = null
  if (money.advance > 0) {
    try {
      await recordAdvance({
        user, tenantId: result.tenant._id, amount: money.advance, method: data.rentNow.method,
        reference: data.rentNow.reference || null, receivedOn: today, forMonth: monthAfter(moveInDay.slice(0, 7)),
        note: 'Taken at move-in',
      })
      advanceSaved = money.advance
    } catch (error) {
      advanceNote = `Moved in, but the advance rent of ${rupees(money.advance)} was not saved: ${error.message} Add it from the resident's page.`
      console.error('[move-in] could not save the advance:', error.message)
    }
  }

  // A returning resident may already have money with us.
  await useAdvances(user.organization, [result.tenant._id])

  notifyStaff({
    organization: user.organization,
    property: booking.property,
    type: 'MOVE_IN',
    title: 'New resident moved in',
    message: `${result.tenant.name} moved into room ${room.roomNumber}, bed ${bed.bedNumber}. Added by ${user.name}.${money.deposit ? ` Deposit ${rupees(money.deposit)}.` : ''}${awaiting ? ` ${awaiting} payment(s) to verify.` : ''}`,
    data: { tenantId: result.tenant._id, bookingId: booking._id },
    external: false,
  })

  return { tenantId: result.tenant._id, paymentsAwaitingVerification: awaiting, depositPending: money.depositPending, rentPending: money.rentPending, advanceSaved, advanceNote }
}
