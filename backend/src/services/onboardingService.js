import Allocation from '../models/Allocation.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import RentPlan from '../models/RentPlan.js'
import SignedDocument from '../models/SignedDocument.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, isOwner } from './access.js'
import { missingForSubmit } from './kycService.js'
import { saveOnce } from './saveOnce.js'

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

const loadTenant = async (user, tenantId, permission) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization }).populate('property', 'name')
  if (!tenant) throw createError('Tenant not found.', 404)
  await checkPropertyAccess({ user, propertyId: tenant.property._id, permission })
  return tenant
}

const allowed = (user, propertyId, permission) =>
  checkPropertyAccess({ user, propertyId, permission }).then(() => true, () => false)

// The move-in checklist. Pure, so it can be tested.
export const onboardingSteps = ({ tenant, allocation, rentPlan, firstDue, firstDuePending = 0, deposit, agreedDeposit, noDeposit = false, agreement }) => {
  const kinds = new Set((tenant.kyc?.documents || []).map((d) => d.kind))
  const status = tenant.kyc?.status
  const missing = missingForSubmit(tenant)
  const received = deposit?.amount || 0
  const depositDone = agreedDeposit > 0 ? received >= agreedDeposit : noDeposit || received > 0
  const rentLeft = firstDue ? Math.max(0, firstDue.amount - firstDue.paidAmount) : null

  return [
    { key: 'BED', label: 'Bed allocated', done: Boolean(allocation), detail: allocation ? `Room ${allocation.room?.roomNumber}, bed ${allocation.bed?.bedNumber}` : 'No bed yet' },
    { key: 'ID', label: 'Photo and ID uploaded', done: kinds.has('PHOTO') && kinds.has('ID_FRONT'), detail: kinds.has('ID_FRONT') ? (kinds.has('PHOTO') ? 'Uploaded' : 'Photo missing') : 'ID card missing' },
    { key: 'DETAILS', label: 'Resident details verified', done: status === 'VERIFIED', detail: status === 'VERIFIED' ? 'Verified' : status === 'SUBMITTED' ? 'Waiting for verification' : missing.length ? `${missing.length} item(s) to fill` : 'Ready to verify' },
    {
      key: 'AGREEMENT', label: 'Agreement signed', done: agreement?.status === 'COMPLETED',
      detail: !agreement ? 'Not made yet' : agreement.status === 'SENT' ? 'Waiting for the resident to sign' : agreement.status === 'TENANT_SIGNED' ? 'Waiting for the management signature' : 'Signed by both',
    },
    { key: 'DEPOSIT', label: 'Security deposit received', done: depositDone, detail: agreedDeposit > 0 ? `${rupees(received)} of ${rupees(agreedDeposit)}` : received ? rupees(received) : noDeposit ? 'No deposit agreed' : 'Not recorded' },
    { key: 'RENT_PLAN', label: 'Monthly rent set', done: Boolean(rentPlan), detail: rentPlan ? `${rupees(rentPlan.monthlyRent)} due on day ${rentPlan.dueDay}` : 'Not set' },
    {
      key: 'FIRST_RENT', label: 'First rent received', done: rentLeft === 0,
      // All the money is in; it only needs verifying.
      waiting: rentLeft > 0 && firstDuePending >= rentLeft,
      detail: rentLeft === null ? 'No rent due yet' : rentLeft === 0 ? 'Paid' : firstDuePending >= rentLeft ? `${rupees(firstDuePending)} waiting to be verified` : `${rupees(rentLeft)} pending`,
    },
    { key: 'APP', label: 'Resident app set up', done: Boolean(tenant.user), detail: tenant.user ? 'Joined' : 'Not invited yet', optional: true },
  ]
}

export const getOnboarding = async ({ user, tenantId }) => {
  const tenant = await loadTenant(user, tenantId, [PERMISSIONS.VIEW_TENANTS])
  const propertyId = tenant.property._id

  // Booking managers keep up the papers of people who came through a booking.
  const booked = await Booking.exists({ tenant: tenant._id, status: 'COMPLETED' })
  const papers = booked ? [PERMISSIONS.MANAGE_BOOKINGS] : []

  const [seesMoney, collect, verify, editTenant, manageDocs] = await Promise.all([
    allowed(user, propertyId, [PERMISSIONS.VIEW_PAYMENTS, PERMISSIONS.COLLECT_RENT]),
    allowed(user, propertyId, PERMISSIONS.COLLECT_RENT),
    user.role === 'STAFF' ? false : allowed(user, propertyId, PERMISSIONS.VERIFY_PAYMENTS),
    allowed(user, propertyId, [PERMISSIONS.EDIT_TENANTS, PERMISSIONS.UPDATE_TENANTS, PERMISSIONS.MANAGE_DOCUMENTS, ...papers]),
    allowed(user, propertyId, [PERMISSIONS.MANAGE_DOCUMENTS, PERMISSIONS.EDIT_TENANTS, ...papers]),
  ])

  const [allocation, rentPlan, dues, deposit, booking, agreement] = await Promise.all([
    Allocation.findOne({ tenant: tenantId, status: 'ACTIVE' }).populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
    RentPlan.findOne({ tenant: tenantId, status: 'ACTIVE' }).lean(),
    RentDue.find({ tenant: tenantId, status: { $ne: 'CANCELLED' } }).sort({ billingMonth: 1 }).lean(),
    Deposit.findOne({ tenant: tenantId }).lean(),
    Booking.findOne({ tenant: tenantId, status: 'COMPLETED' }).sort({ checkedInAt: -1 }).populate('checkedInBy', 'name').lean(),
    SignedDocument.findOne({ tenant: tenantId, kind: 'AGREEMENT', status: { $ne: 'CANCELLED' } }).sort({ createdAt: -1 }).select('title status createdAt completedAt signatures.role signatures.signedAt').lean(),
  ])
  const payments = await Payment.find({ tenant: tenantId }).sort({ createdAt: -1 }).limit(50).populate('recordedBy', 'name').populate('verifiedBy', 'name').lean()

  const firstDue = dues[0] || null
  const firstDuePending = firstDue
    ? payments.filter((p) => String(p.rentDue) === String(firstDue._id) && p.status === 'PENDING').reduce((t, p) => t + p.amount, 0)
    : 0
  const agreedDeposit = deposit?.agreedAmount || booking?.depositAmount || 0
  const noDeposit = Boolean(booking) && !booking.depositAmount
  const steps = onboardingSteps({ tenant, allocation, rentPlan, firstDue, firstDuePending, deposit, agreedDeposit, noDeposit, agreement })

  return {
    tenant: { _id: tenant._id, name: tenant.name, phone: tenant.phone, status: tenant.status, moveInDate: tenant.moveInDate, property: tenant.property, kycStatus: tenant.kyc?.status || 'NOT_STARTED', extensionRequest: tenant.extensionRequest || null },
    allocation,
    agreement,
    movedInBy: booking?.checkedInBy?.name || null,
    steps,
    money: seesMoney
      ? {
          agreedDeposit,
          deposit: deposit ? { amount: deposit.amount, status: deposit.status, receipts: deposit.receipts || [] } : null,
          dues: dues.filter((d) => d.status !== 'PAID').map((d) => ({ _id: d._id, billingMonth: d.billingMonth, amount: d.amount, paidAmount: d.paidAmount, status: d.status, credits: d.credits || [] })),
          payments: payments.map((p) => ({
            _id: p._id, rentDue: p.rentDue, amount: p.amount, method: p.method, status: p.status, paymentDate: p.paymentDate, notes: p.notes,
            reference: p.transactionReference, receiptNumber: p.receiptNumber, recordedBy: p.recordedBy?.name || null, verifiedBy: p.verifiedBy?.name || null,
          })),
        }
      : null,
    can: { collect, verify, editTenant, manageDocs, countersign: manageDocs && (isOwner(user) || user.role === 'PROPERTY_MANAGER') },
  }
}

// The first record for each tenant in a list that is already sorted.
const firstByTenant = (rows) => {
  const map = new Map()
  for (const row of rows) if (!map.has(String(row.tenant))) map.set(String(row.tenant), row)
  return map
}

// How each unfinished step reads in the list.
const MISSING_LABELS = {
  BED: 'No bed', ID: 'Photo or ID missing', DETAILS: 'Details not verified', AGREEMENT: 'Agreement not signed',
  DEPOSIT: 'Deposit pending', RENT_PLAN: 'Rent not set', FIRST_RENT: 'First rent pending',
}

// People who moved in through a booking and still have something missing.
export const listIncomplete = async ({ user, propertyId }) => {
  const allowedIds = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_TENANTS)).map(String)
  if (propertyId && !allowedIds.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)

  const bookings = await Booking.find({
    organization: user.organization,
    property: propertyId || { $in: allowedIds },
    status: 'COMPLETED',
    tenant: { $ne: null },
    checkedInAt: { $ne: null },
  }).sort({ checkedInAt: -1 }).populate('checkedInBy', 'name').populate('property', 'name').lean()
  const ids = bookings.map((b) => b.tenant)

  const [tenants, allocations, plans, dues, pending, deposits, agreements] = await Promise.all([
    Tenant.find({ _id: { $in: ids }, status: { $ne: 'LEFT' } }).select('name phone user kyc moveInDate').lean(),
    Allocation.find({ tenant: { $in: ids }, status: 'ACTIVE' }).populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
    RentPlan.find({ tenant: { $in: ids }, status: 'ACTIVE' }).lean(),
    RentDue.find({ tenant: { $in: ids }, status: { $ne: 'CANCELLED' } }).sort({ billingMonth: 1 }).lean(),
    Payment.find({ tenant: { $in: ids }, status: 'PENDING' }).select('tenant rentDue amount').lean(),
    Deposit.find({ tenant: { $in: ids } }).lean(),
    SignedDocument.find({ tenant: { $in: ids }, kind: 'AGREEMENT', status: { $ne: 'CANCELLED' } }).sort({ createdAt: -1 }).select('tenant status').lean(),
  ])
  const tenantById = new Map(tenants.map((t) => [String(t._id), t]))
  const [allocationOf, planOf, dueOf, depositOf, agreementOf] = [allocations, plans, dues, deposits, agreements].map(firstByTenant)

  const items = []
  const seen = new Set()
  for (const booking of bookings) {
    const key = String(booking.tenant)
    const tenant = tenantById.get(key)
    if (!tenant || seen.has(key)) continue
    seen.add(key)
    const firstDue = dueOf.get(key) || null
    const deposit = depositOf.get(key) || null
    const steps = onboardingSteps({
      tenant,
      allocation: allocationOf.get(key),
      rentPlan: planOf.get(key),
      firstDue,
      firstDuePending: pending.filter((p) => firstDue && String(p.rentDue) === String(firstDue._id)).reduce((sum, p) => sum + p.amount, 0),
      deposit,
      agreedDeposit: deposit?.agreedAmount || booking.depositAmount || 0,
      noDeposit: !booking.depositAmount,
      agreement: agreementOf.get(key),
    })
    // Only the names of what is missing: amounts stay on the checklist, which checks who may see money.
    const missing = steps
      .filter((s) => !s.done && !s.optional)
      .map((s) => ({ key: s.key, label: s.waiting ? 'Rent to be verified' : MISSING_LABELS[s.key] || s.label }))
    if (!missing.length) continue
    items.push({
      tenant: { _id: tenant._id, name: tenant.name, phone: tenant.phone },
      property: booking.property,
      movedInOn: tenant.moveInDate,
      movedInBy: booking.checkedInBy?.name || null,
      missing,
    })
  }
  return { total: items.length, items }
}

// Deposit money received after move-in (the balance, paid in one or more parts).
export const collectDeposit = async ({ user, tenantId, data, key = null }) => {
  const tenant = await loadTenant(user, tenantId, PERMISSIONS.COLLECT_RENT)
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 400)
  const receivedOn = data.receivedOn || todayInIndia()
  if (receivedOn > todayInIndia()) throw createError('The day cannot be after today.', 400)

  const { result } = await saveOnce({
    user, key, action: 'COLLECT_DEPOSIT', payload: { tenantId, ...data },
    work: async (session) => {
      const existing = await Deposit.findOne({ tenant: tenant._id }).session(session)
      if (existing?.status === 'SETTLED') throw createError('This deposit has already been settled.', 409)
      const booking = await Booking.findOne({ tenant: tenant._id, status: 'COMPLETED' }).sort({ checkedInAt: -1 }).select('depositAmount').session(session).lean()

      const agreed = existing?.agreedAmount || booking?.depositAmount || 0
      const held = existing?.amount || 0
      if (agreed > 0 && held + data.amount > agreed) {
        throw createError(`Only ${rupees(Math.max(0, agreed - held))} of the deposit is left to collect.`, 400)
      }

      const receipt = { amount: data.amount, method: data.method, reference: data.reference || null, receivedOn, recordedBy: user._id, recordedByName: user.name }
      if (existing) {
        // Keep the history complete for deposits entered before receipts were listed.
        if (!existing.receipts.length && existing.amount > 0) existing.receipts.push({ amount: existing.amount, method: existing.method, receivedOn: existing.receivedOn, recordedBy: existing.recordedBy })
        existing.receipts.push(receipt)
        existing.amount = held + data.amount
        existing.method = data.method
        existing.receivedOn = receipt.receivedOn
        await existing.save({ session })
        return existing
      }
      const [created] = await Deposit.create([{
        organization: user.organization, property: tenant.property._id, tenant: tenant._id, amount: data.amount, agreedAmount: agreed || null,
        receivedOn: receipt.receivedOn, method: data.method, receipts: [receipt], recordedBy: user._id,
      }], { session })
      return created
    },
  })
  return result
}
