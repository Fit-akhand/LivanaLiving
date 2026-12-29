import { recordChange } from './changeLogService.js'
import Allocation from '../models/Allocation.js'
import Bed from '../models/Bed.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import Room from '../models/Room.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { agreementEndDay, dueDayFromCycle, rentCycleFor } from '../utils/agreementDates.js'
import { paymentMethodFor } from '../utils/bookingRules.js'
import { missingPersonDetails } from '../utils/licenceRules.js'
import { todayInIndia } from '../utils/passRules.js'
import { isPhoto } from '../utils/photoCheck.js'
import { referenceUsedElsewhere } from './transactionReferences.js'
import { checkPropertyAccess, createError } from './access.js'
import { openBookingForBed } from './bookingHolds.js'
import { dayOf, localPhone } from './bookingService.js'
import { lastFour } from './kycService.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'
import { verifyPayment } from './paymentService.js'
import { MAX_ADVANCE_MONTHS, mayHandle, monthAfter, recordAdvance } from './advanceService.js'

const pad = (n) => String(n).padStart(2, '0')

export const monthsBetween = (fromMonth, toMonth) => {
  const [fy, fm] = fromMonth.split('-').map(Number)
  const [ty, tm] = toMonth.split('-').map(Number)
  const total = (ty - fy) * 12 + (tm - fm)
  if (total < 0) return []
  const out = []
  let y = fy
  let m = fm
  for (let i = 0; i <= total; i += 1) {
    out.push(`${y}-${pad(m)}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

const dueDateForMonth = (billingMonth, dueDay) => {
  const [y, m] = billingMonth.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const day = Math.min(Math.max(1, dueDay), lastDay)
  return new Date(`${billingMonth}-${pad(day)}`)
}

const canVerify = async (user, propertyId) => {
  if (user.role === 'BUSINESS_OWNER') return true
  if (user.role !== 'PROPERTY_MANAGER') return false
  return checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.VERIFY_PAYMENTS }).then(
    () => true,
    () => false
  )
}

const assertCanAddExisting = async (user, propertyId, collectsMoney) => {
  const needed = [PERMISSIONS.ADD_TENANTS, PERMISSIONS.ADD_ALLOCATIONS, PERMISSIONS.ADD_DUES]
  if (collectsMoney) needed.push(PERMISSIONS.COLLECT_RENT)
  for (const permission of needed) {
    await checkPropertyAccess({ user, propertyId, permission })
  }
}

export const addExistingResident = async ({ user, data }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)

  const bed = await Bed.findOne({ _id: data.bedId, organization: user.organization, deletedAt: null })
  if (!bed) throw createError('Bed not found.', 404)

  const securityAmount = Number(data.security?.amount || 0)
  const fullSecurity = Number(data.security?.agreed ?? data.security?.agreedAmount ?? securityAmount)
  if (fullSecurity < securityAmount) throw createError('The full security agreed cannot be less than the security received.', 400)
  const rentAmount = data.rent.mode === 'PAID' ? Number(data.rent.amount || 0) : 0
  await assertCanAddExisting(user, bed.property, securityAmount + rentAmount > 0)

  const room = await Room.findById(bed.room).select('status roomNumber')
  if (room?.status !== 'ACTIVE') throw createError('That room is not in use.', 400)
  if (bed.status !== 'AVAILABLE') {
    throw createError(
      bed.status === 'OCCUPIED'
        ? 'That bed is already occupied.'
        : 'That bed is not available.',
      409
    )
  }
  if (await openBookingForBed(bed._id)) {
    throw createError('That bed is held for an open booking.', 409)
  }

  const today = todayInIndia()
  const currentMonth = today.slice(0, 7)
  const moveInDay = dayOf(data.moveInDate)
  if (moveInDay > today) {
    throw createError('Shifting date cannot be in the future for someone who already lives here.', 400)
  }

  const months = monthsBetween(data.rent.fromMonth, currentMonth)
  if (!months.length) {
    throw createError(`The chosen rent month cannot be after ${currentMonth}.`, 400)
  }
  if (months.length > 36) {
    throw createError('Rent bills can only be generated up to 36 months back.', 400)
  }

  // Months from the chosen month up to this month are paid first. Anything above that is advance rent.
  const maxPayable = data.monthlyRent * months.length
  const advanceAmount = Math.max(0, rentAmount - maxPayable)
  const rentForMonths = rentAmount - advanceAmount
  const paymentMethod = data.rent.method || 'CASH'
  if (data.rent.mode === 'PAID') {
    if (advanceAmount > data.monthlyRent * MAX_ADVANCE_MONTHS) {
      throw createError(`Advance rent can be at most ${MAX_ADVANCE_MONTHS} months of rent. The most you can enter here is ₹${(maxPayable + data.monthlyRent * MAX_ADVANCE_MONTHS).toLocaleString('en-IN')}.`, 400)
    }
    if (advanceAmount > 0) {
      if (!(await mayHandle(user, bed.property))) throw createError('Only the owner or a manager who can verify payments can take advance rent.', 403)
      if (paymentMethod === 'UPI' && !data.rent.reference?.trim()) throw createError('Enter the UTR for the advance rent.', 400)
    }
    if (data.rent.paymentDate && data.rent.paymentDate > today) {
      throw createError('Rent payment date cannot be in the future.', 400)
    }
  }
  if (securityAmount > 0 && data.security?.receivedOn && data.security.receivedOn > today) {
    throw createError('Security payment date cannot be in the future.', 400)
  }

  const name = data.name.trim()
  const phone = localPhone(data.phone)
  const duplicate = await Tenant.findOne({
    organization: user.organization,
    phone: { $in: [phone, `+91${phone}`] },
    status: { $ne: 'LEFT' },
  }).select('name')
  if (duplicate) {
    throw createError(`${duplicate.name} is already an active resident with this mobile number.`, 409)
  }

  let kycDetails = {}
  let agreementFields = { agreementMonths: null, lockInMonths: null, agreementEndDate: null }
  if (data.makeAgreement) {
    const agr = data.agreement
    const idLast4 = lastFour(agr.idNumber)
    if (!idLast4) throw createError('Enter at least the last 4 characters of the ID number.', 400)
    kycDetails = {
      fatherName: agr.fatherName.trim(),
      motherName: agr.motherName.trim(),
      singleNameOk: Boolean(agr.singleNameOk),
      permanentAddress: agr.permanentAddress.trim(),
      idType: agr.idType,
      idLast4,
    }
    const missing = missingPersonDetails({ name, gender: data.gender, details: kycDetails })
    if (missing.length) {
      throw createError(`Fill in the agreement details first: ${missing.join(', ')}.`, 400)
    }
    const endDay = agr.expectedMoveOutDate
      ? dayOf(agr.expectedMoveOutDate)
      : agreementEndDay(moveInDay, agr.agreementMonths)
    if (endDay <= moveInDay) {
      throw createError('The agreement end date must be after the date of shifting.', 400)
    }
    agreementFields = {
      agreementMonths: agr.agreementMonths,
      lockInMonths: agr.lockInMonths,
      agreementEndDate: new Date(endDay),
    }
  }

  // Check UTR collision against OTHER residents only (same resident may share one UTR across security & rent).
  const checkRefAgainstOthers = async (ref) => {
    if (await referenceUsedElsewhere({ organization: user.organization, reference: ref })) {
      throw createError('This transaction reference (UTR) is already recorded for another resident.', 409)
    }
  }
  if (securityAmount > 0 && data.security?.reference) {
    await checkRefAgainstOthers(data.security.reference)
  }
  if (data.rent.mode === 'PAID' && data.rent.reference) {
    await checkRefAgainstOthers(data.rent.reference)
  }

  const dueDay = data.dueDay ?? dueDayFromCycle(data.cycle, moveInDay)
  const { cycle } = rentCycleFor(`${moveInDay.slice(0, 7)}-${pad(dueDay)}`)

  const undo = []
  let tenant, allocation, plan, deposit, createdDues = [], createdPayments = []
  try {
    const claimedBed = await Bed.findOneAndUpdate(
      { _id: bed._id, status: 'AVAILABLE' },
      { $set: { status: 'OCCUPIED' } }
    )
    if (!claimedBed) throw createError('That bed has just been taken. Pick another bed.', 409)
    undo.push(() => Bed.updateOne({ _id: bed._id }, { $set: { status: 'AVAILABLE' } }))

    const moveInDate = new Date(moveInDay)
    tenant = await Tenant.create({
      organization: user.organization,
      property: bed.property,
      name,
      phone,
      email: data.email || null,
      gender: data.gender,
      address: kycDetails.permanentAddress || null,
      moveInDate,
      ...agreementFields,
      ...(data.makeAgreement ? { kyc: { details: kycDetails, documents: [] } } : {}),
    })
    undo.push(() => Tenant.deleteOne({ _id: tenant._id }))

    allocation = await Allocation.create({
      organization: user.organization,
      property: bed.property,
      tenant: tenant._id,
      room: bed.room,
      bed: bed._id,
      startDate: moveInDate,
      notes: 'Existing resident added from room map',
    })
    undo.push(() => Allocation.deleteOne({ _id: allocation._id }))

    const owner = { organization: user.organization, property: bed.property, tenant: tenant._id }

    plan = await RentPlan.create({
      ...owner,
      allocation: allocation._id,
      monthlyRent: data.monthlyRent,
      dueDay,
      startDate: moveInDate,
    })
    undo.push(() => RentPlan.deleteOne({ _id: plan._id }))

    createdDues = await RentDue.insertMany(
      months.map((billingMonth) => ({
        ...owner,
        allocation: allocation._id,
        rentPlan: plan._id,
        billingMonth,
        dueDate: dueDateForMonth(billingMonth, dueDay),
        amount: data.monthlyRent,
        paidAmount: 0,
        status: 'PENDING',
        notes: 'Existing resident onboarding',
      }))
    )
    undo.push(() => RentDue.deleteMany({ _id: { $in: createdDues.map((d) => d._id) } }))

    if (fullSecurity > 0) {
      const secDate = data.security.receivedOn || moveInDay
      const secMethod = data.security.method || 'CASH'
      const secRef = data.security.reference?.trim() || null
      deposit = await Deposit.create({
        ...owner,
        amount: securityAmount,
        agreedAmount: fullSecurity,
        receivedOn: secDate,
        method: secMethod,
        // Nothing received yet: all of it is still to come.
        receipts: securityAmount <= 0 ? [] : [
          {
            amount: securityAmount,
            method: secMethod,
            reference: secRef,
            receivedOn: secDate,
            recordedBy: user._id,
            recordedByName: user.name,
            note: 'Existing resident security deposit',
          },
        ],
        recordedBy: user._id,
      })
      undo.push(() => Deposit.deleteOne({ _id: deposit._id }))
    }

    if (data.rent.mode === 'PAID' && rentForMonths > 0) {
      let remaining = rentForMonths
      const payMethod = paymentMethodFor(data.rent.method || 'CASH')
      const payRef = data.rent.reference?.trim() || null
      const payDate = data.rent.paymentDate ? new Date(`${data.rent.paymentDate}T00:00:00+05:30`) : new Date()
      const rows = []
      for (const due of createdDues) {
        if (remaining <= 0) break
        const share = Math.min(remaining, due.amount)
        rows.push({
          ...owner,
          rentDue: due._id,
          amount: share,
          method: payMethod,
          transactionReference: payRef,
          paymentDate: payDate,
          recordedBy: user._id,
          status: 'PENDING',
          notes: 'Existing resident rent paid',
        })
        remaining -= share
      }
      if (rows.length) {
        createdPayments = await Payment.insertMany(rows)
        undo.push(() => Payment.deleteMany({ _id: { $in: createdPayments.map((p) => p._id) } }))
      }
    }
  } catch (error) {
    for (const step of undo.reverse()) {
      await step().catch(() => {})
    }
    throw error
  }

  let verifiedCount = 0
  if (createdPayments.length && data.markVerified !== false && (await canVerify(user, bed.property))) {
    for (const p of createdPayments) {
      const ok = await verifyPayment({ user, paymentId: p._id }).then(() => true, () => false)
      if (ok) verifiedCount += 1
    }
  }

  await recordChange({ user, area: 'TENANT', property: bed.property, room: room.roomNumber, action: `${name} added as an existing resident (room ${room.roomNumber}, bed ${bed.bedNumber}), rent ₹${data.monthlyRent} a month` })

  let advanceSaved = 0
  let advanceNote = null
  if (advanceAmount > 0) {
    try {
      await recordAdvance({
        user, tenantId: tenant._id, amount: advanceAmount, method: paymentMethod,
        reference: data.rent.reference?.trim() || null, receivedOn: today, forMonth: monthAfter(currentMonth),
        note: 'Taken when the resident was added',
      })
      advanceSaved = advanceAmount
    } catch (error) {
      advanceNote = `The resident was added, but the advance rent of ₹${advanceAmount.toLocaleString('en-IN')} was not saved: ${error.message} Add it from the resident's page.`
    }
  }

  return {
    advanceSaved,
    advanceNote,
    tenantId: tenant._id,
    allocationId: allocation._id,
    rentPlanId: plan._id,
    depositId: deposit?._id || null,
    paymentIds: createdPayments.map((p) => p._id),
    duesCreated: createdDues.length,
    paymentsVerified: verifiedCount,
    makeAgreement: Boolean(data.makeAgreement),
    cycle,
    dueDay,
    nextPath: data.makeAgreement ? `/tenants/${tenant._id}/sign` : `/tenants/${tenant._id}/onboarding`,
  }
}

export const saveExistingPaymentProof = async ({ user, paymentId, file }) => {
  const payment = await Payment.findOne({ _id: paymentId, organization: user.organization }).select('+proof')
  if (!payment) throw createError('Payment not found.', 404)
  await checkPropertyAccess({
    user,
    propertyId: payment.property,
    permission: [PERMISSIONS.COLLECT_RENT, PERMISSIONS.ADD_TENANTS],
  })
  if (!file) throw createError('Choose a photo to upload.', 400)
  if (!isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP photo.', 400)

  const saved = await saveKycFile({
    organization: user.organization,
    tenantId: payment.tenant,
    buffer: file.buffer,
    mimeType: file.mimetype,
  })
  const old = payment.proof?.storage ? payment.proof.toObject() : null
  payment.proof = { ...saved, mimeType: file.mimetype, uploadedAt: new Date() }
  payment.hasProof = true
  await payment.save()
  if (old) await deleteKycFile(old).catch(() => {})
  return { hasProof: true }
}
