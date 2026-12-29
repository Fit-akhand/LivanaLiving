import Deposit from '../models/Deposit.js'
import Tenant from '../models/Tenant.js'
import RentDue from '../models/RentDue.js'
import Payment from '../models/Payment.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkPropertyAccess } from './tenantService.js'
import { nextReceiptNumber } from './receiptNumber.js'
import { useAdvances } from './advanceService.js'
import { todayInIndia } from '../utils/passRules.js'
import { isPhoto } from '../utils/photoCheck.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'
import { recordChange } from './changeLogService.js'
import { chargesOf, leavingList } from './roomListService.js'
import { saveOnce } from './saveOnce.js'

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })

export const remainingDepositOf = (deposit) => Math.max(0, Number(deposit?.amount || 0) - Number(deposit?.adjusted || 0))

export const mustForfeit = (tenant, keepSecurity = false) =>
  Boolean(Number(tenant?.noticeShortDays || 0) > 0 && !keepSecurity)

// Owners may do everything. Managers need the tenant permission on the property.
export const assertDepositAccess = async (user, propertyId, write) => {
  if (!user.organization) throw fail('User is not associated with an organization.')
  if (user.role === 'BUSINESS_OWNER') return
  if (user.role === 'PROPERTY_MANAGER') {
    const a = await PropertyManagerAssignment.findOne({ manager: user._id, property: propertyId, status: 'ACTIVE' })
    if (a?.permissions.includes(write ? PERMISSIONS.EDIT_TENANTS : PERMISSIONS.VIEW_TENANTS)) return
  }
  throw fail('You do not have permission to do this.', 403)
}

const loadTenant = async (user, tenantId) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw fail('Tenant not found.', 404)
  return tenant
}

export const listDeposits = async ({ user, propertyId }) => {
  if (!user.organization) throw fail('User is not associated with an organization.')
  const filter = { organization: user.organization }
  if (propertyId) { await assertDepositAccess(user, propertyId, false); filter.property = propertyId }
  else if (user.role !== 'BUSINESS_OWNER') {
    const rows = await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE', permissions: PERMISSIONS.VIEW_TENANTS }).select('property')
    filter.property = { $in: rows.map((r) => r.property) }
  }
  return Deposit.find(filter).populate('tenant', 'name phone status noticeShortDays').populate('property', 'name').sort({ createdAt: -1 })
}

export const getTenantDeposit = async ({ user, tenantId }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertDepositAccess(user, tenant.property, false)
  return Deposit.findOne({ tenant: tenantId })
}

const receiptOf = (user, data) => ({ amount: data.amount, method: data.method, receivedOn: data.receivedOn, recordedBy: user._id, recordedByName: user.name })

export const saveDeposit = async ({ user, tenantId, data, key = null }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertDepositAccess(user, tenant.property, true)
  if (data.receivedOn > todayInIndia()) throw fail('The day cannot be after today.')
  const { result } = await saveOnce({
    user, key, action: 'SAVE_DEPOSIT', payload: { tenantId, ...data },
    work: async (session) => {
      const existing = await Deposit.findOne({ tenant: tenantId }).session(session)
      if (existing?.status === 'SETTLED') throw fail('This deposit has already been settled.', 409)
      if (existing) {
        if (data.amount < (existing.adjusted || 0)) {
          throw fail(`₹${existing.adjusted} of this deposit has already been adjusted towards rent.`, 400)
        }
        const agreed = data.agreedAmount ?? existing.agreedAmount
        if (agreed && agreed < data.amount) throw fail('The full security cannot be less than what was received.')
        // The list of money received has to add up to the amount: a correction goes on the last part.
        const parts = existing.receipts
        if (!parts.length && existing.amount > 0) parts.push({ amount: existing.amount, method: existing.method, receivedOn: existing.receivedOn, recordedBy: existing.recordedBy })
        const change = data.amount - existing.amount
        const last = parts.at(-1)
        if (!last || (last.note === 'Booking token' && change > 0)) {
          // Money on top of a booking token is new money, with its own day and person.
          if (last) parts.push(receiptOf(user, { ...data, amount: change }))
          else if (data.amount > 0) parts.push(receiptOf(user, data))
        } else if (last.amount + change > 0) Object.assign(last, { amount: last.amount + change, method: data.method, receivedOn: data.receivedOn })
        else if (parts.length === 1) parts.pop()
        else throw fail(`This security came in ${parts.length} parts. The total cannot go below ₹${existing.amount - last.amount + 1} here.`, 409)
        Object.assign(existing, data)
        await existing.save({ session })
        return existing
      }
      if (!data.amount && !data.agreedAmount) throw fail('Enter the full security.')
      if (data.agreedAmount && data.agreedAmount < data.amount) throw fail('The full security cannot be less than what was received.')
      const [created] = await Deposit.create([{ ...data, receipts: data.amount > 0 ? [receiptOf(user, data)] : [], organization: user.organization, property: tenant.property, tenant: tenantId, recordedBy: user._id }], { session })
      return created
    },
  })
  return result
}

export const saveDepositProof = async ({ user, depositId, file }) => {
  const deposit = await Deposit.findOne({ _id: depositId, organization: user.organization }).select('+proof')
  if (!deposit) throw fail('Deposit not found.', 404)
  await checkPropertyAccess({
    user,
    propertyId: deposit.property,
    permission: [PERMISSIONS.EDIT_TENANTS, PERMISSIONS.ADD_TENANTS, PERMISSIONS.COLLECT_RENT],
  })
  if (!file) throw fail('Choose an image file to upload.')
  if (!isPhoto(file.buffer, file.mimetype)) throw fail('Upload a JPG, PNG or WEBP picture.')

  const saved = await saveKycFile({
    organization: user.organization,
    tenantId: deposit.tenant,
    buffer: file.buffer,
    mimeType: file.mimetype,
  })
  const old = deposit.proof?.storage ? (typeof deposit.proof.toObject === 'function' ? deposit.proof.toObject() : deposit.proof) : null
  deposit.proof = { ...saved, mimeType: file.mimetype, uploadedAt: new Date() }
  deposit.hasProof = true
  await deposit.save()
  if (old) await deleteKycFile(old).catch(() => {})
  return { hasProof: true }
}

export const findDepositProof = async ({ user, depositId }) => {
  const deposit = await Deposit.findOne({ _id: depositId, organization: user.organization }).select('+proof')
  if (!deposit) throw fail('Deposit not found.', 404)
  if (user.role === 'TENANT') {
    const mine = await Tenant.findOne({ _id: deposit.tenant, user: user._id }).select('_id').lean()
    if (!mine) throw fail('You cannot view this receipt.', 403)
  } else {
    await checkPropertyAccess({
      user,
      propertyId: deposit.property,
      permission: [PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_PAYMENTS, PERMISSIONS.COLLECT_RENT],
    })
  }
  if (!deposit.proof?.storage) throw fail('No security deposit proof uploaded.', 404)
  return deposit.proof
}

// What would happen if the tenant were settled now. Dues are taken from the deposit, oldest first.
// When `forfeit` is true (short notice, not waived), the whole remaining security is forfeited:
// refund is 0 and any unpaid rent or deductions remain owed.
export const buildSettlement = ({ depositAmount, dues, deductions = [], forfeit = false }) => {
  const deductionsTotal = deductions.reduce((t, d) => t + d.amount, 0)
  const sorted = [...dues].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
  const unpaidRent = sorted.reduce((t, d) => t + (d.amount - d.paidAmount), 0)

  if (forfeit) {
    return {
      deductionsTotal,
      unpaidRent,
      rentAdjusted: 0,
      adjustments: [],
      forfeited: Math.max(0, depositAmount),
      refundAmount: 0,
      stillOwed: deductionsTotal + unpaidRent,
    }
  }

  let available = depositAmount
  const adjustments = []

  // Fixed deductions (damages, keys...) come out of the deposit first, then unpaid rent.
  available -= Math.min(available, deductionsTotal)
  for (const due of sorted) {
    const owed = due.amount - due.paidAmount
    const take = Math.min(available, owed)
    if (take > 0) adjustments.push({ dueId: due._id, billingMonth: due.billingMonth, amount: take, fullyCleared: take === owed })
    available -= take
  }

  const rentAdjusted = adjustments.reduce((t, a) => t + a.amount, 0)
  const stillOwed = Math.max(0, deductionsTotal - depositAmount) + Math.max(0, unpaidRent - rentAdjusted)
  return { deductionsTotal, unpaidRent, rentAdjusted, adjustments, forfeited: 0, refundAmount: Math.max(0, available), stillOwed }
}

export const openDuesForSettlement = (organization, tenantId, session = null) =>
  RentDue.find({ organization, tenant: tenantId, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }).sort({ dueDate: 1 }).session(session)

export const previewSettlement = async ({ user, tenantId, deductions = [], keepSecurity = false }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertDepositAccess(user, tenant.property, false)
  const deposit = await Deposit.findOne({ tenant: tenantId })
  if (!deposit) throw fail('No security deposit is recorded for this tenant.', 404)
  const dues = await openDuesForSettlement(user.organization, tenantId)
  const roomList = await leavingList(tenantId)
  const roomCharges = chargesOf(roomList)
  const depositAmount = remainingDepositOf(deposit)
  const forfeit = mustForfeit(tenant, keepSecurity)
  return {
    tenant: { _id: tenant._id, name: tenant.name, status: tenant.status, noticeShortDays: tenant.noticeShortDays || 0 },
    deposit,
    depositAmount,
    shortNotice: (tenant.noticeShortDays || 0) > 0,
    forfeit,
    keepSecurity: Boolean(keepSecurity),
    dues,
    // Damage written on the leaving list is always part of it.
    roomCharges,
    roomListStatus: roomList?.status || null,
    ...buildSettlement({ depositAmount, dues, deductions: [...roomCharges, ...deductions], forfeit }),
  }
}

export const settleDeposit = async ({ user, tenantId, deductions = [], refundMethod, settledOn, keepSecurity = false, key = null }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertDepositAccess(user, tenant.property, true)
  if (tenant.status === 'ACTIVE') throw fail('Start the notice period (or move the tenant out) before settling the deposit.', 409)

  // An advance still held pays unpaid rent before the deposit is touched.
  if (await Deposit.exists({ tenant: tenantId, status: 'HELD' })) await useAdvances(user.organization, [tenantId])

  const { result: deposit, repeated } = await saveOnce({
    user, key, action: 'SETTLE_DEPOSIT', payload: { tenantId, deductions, refundMethod, settledOn, keepSecurity },
    work: async (session) => {
      const deposit = await Deposit.findOne({ tenant: tenantId }).session(session)
      if (!deposit) throw fail('No security deposit is recorded for this tenant.', 404)
      if (deposit.status === 'SETTLED') throw fail('This deposit has already been settled.', 409)

      const dues = await openDuesForSettlement(user.organization, tenantId, session)
      const taken = [...chargesOf(await leavingList(tenantId, session)), ...deductions]
      const result = buildSettlement({ depositAmount: remainingDepositOf(deposit), dues, deductions: taken, forfeit: mustForfeit(tenant, keepSecurity) })

      // Rent paid out of the deposit is recorded as a normal verified payment, so dues, receipts and reports stay right.
      for (const adj of result.adjustments) {
        const due = dues.find((d) => String(d._id) === String(adj.dueId))
        await Payment.create([{
          organization: user.organization, property: tenant.property, tenant: tenant._id, rentDue: due._id, amount: adj.amount,
          method: 'CASH', status: 'VERIFIED', paymentDate: new Date(), notes: 'Adjusted from security deposit',
          recordedBy: user._id, verifiedBy: user._id, verifiedAt: new Date(), receiptNumber: await nextReceiptNumber(user.organization, session),
        }], { session })
        due.paidAmount += adj.amount
        due.status = due.paidAmount >= due.amount ? 'PAID' : 'PARTIAL'
        await due.save({ session })
      }

      deposit.status = 'SETTLED'
      deposit.settlement = {
        settledOn: settledOn || todayInIndia(),
        rentAdjusted: result.rentAdjusted,
        forfeited: result.forfeited || 0,
        deductions: taken,
        deductionsTotal: result.deductionsTotal,
        refundAmount: result.refundAmount,
        refundMethod: result.refundAmount > 0 ? refundMethod || 'CASH' : null,
        stillOwed: result.stillOwed,
        settledBy: user._id,
      }
      await deposit.save({ session })
      return deposit
    },
  })
  if (repeated) return deposit
  const result = deposit.settlement
  const parts = [
    result.rentAdjusted ? `₹${result.rentAdjusted} adjusted against rent` : null,
    result.forfeited ? `₹${result.forfeited} forfeited` : null,
    result.deductionsTotal ? `₹${result.deductionsTotal} deducted` : null,
    result.refundAmount ? `₹${result.refundAmount} refunded` : null,
  ].filter(Boolean)
  await recordChange({
    user, area: 'SECURITY', property: tenant.property, subject: tenant.name,
    action: `Security of ${tenant.name} settled${parts.length ? `: ${parts.join(', ')}` : ''}.`,
    fields: [
      { field: 'rentAdjusted', from: null, to: result.rentAdjusted || 0 },
      { field: 'forfeited', from: null, to: result.forfeited || 0 },
      { field: 'refundAmount', from: null, to: result.refundAmount || 0 },
    ],
  })
  return deposit
}
