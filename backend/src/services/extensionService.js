// A resident asks to stay longer; whoever manages agreements renews or says no.
import SignedDocument from '../models/SignedDocument.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { checkResidentAccess, createError, notifyStaff, notifyTenantInApp, tenantForUser } from './access.js'

const months = (n) => `${n} month${n === 1 ? '' : 's'}`

const standing = async (tenant) => {
  const agreements = { tenant: tenant._id, kind: 'AGREEMENT' }
  const [signed, open] = await Promise.all([
    SignedDocument.exists({ ...agreements, status: 'COMPLETED' }),
    SignedDocument.exists({ ...agreements, status: { $in: ['SENT', 'TENANT_SIGNED'] } }),
  ])
  let why = null
  if (!signed) why = 'You can ask to extend once your first agreement is signed.'
  else if (tenant.status === 'LEFT') why = 'You have moved out.'
  else if (tenant.status === 'NOTICE_PERIOD') why = 'You have given move-out notice. Withdraw it first if you want to stay.'
  else if (open) why = 'A new agreement is already waiting for signatures.'
  return { signed: Boolean(signed), open: Boolean(open), why }
}

export const myExtension = async (user) => {
  const tenant = await tenantForUser(user)
  const { signed, open, why } = await standing(tenant)
  const r = tenant.extensionRequest
  return {
    signed,
    toSign: open,
    endDate: tenant.agreementEndDate ? todayInIndia(tenant.agreementEndDate) : null,
    canAsk: !why && r?.status !== 'WAITING',
    why,
    request: r?.status ? { months: r.months, note: r.note, askedAt: r.askedAt, status: r.status, reason: r.reason, agreedMonths: r.agreedMonths } : null,
  }
}

export const askExtension = async (user, data) => {
  const tenant = await tenantForUser(user)
  const { why } = await standing(tenant)
  if (why) throw createError(why, 409)
  const saved = await Tenant.updateOne(
    { _id: tenant._id, 'extensionRequest.status': { $ne: 'WAITING' } },
    { $set: { extensionRequest: { months: data.months, note: data.note || null, askedAt: new Date(), status: 'WAITING' } } }
  )
  if (!saved.modifiedCount) throw createError('Your request is already waiting for an answer.', 409)
  notifyStaff({
    organization: tenant.organization, property: tenant.property?._id || tenant.property, type: 'GENERAL', external: false,
    title: 'Asked to extend the agreement',
    message: `${tenant.name} wants to extend their agreement by ${months(data.months)}. See “Agreements ending”.`,
    data: { tenantId: tenant._id },
  })
  return myExtension(user)
}

export const withdrawExtension = async (user) => {
  const tenant = await tenantForUser(user)
  const saved = await Tenant.updateOne({ _id: tenant._id, 'extensionRequest.status': 'WAITING' }, { $unset: { extensionRequest: 1 } })
  if (!saved.modifiedCount) throw createError('There is no request waiting.', 409)
  notifyStaff({
    organization: tenant.organization, property: tenant.property?._id || tenant.property, type: 'GENERAL', external: false,
    title: 'Extension request taken back', message: `${tenant.name} took back their request to extend the agreement.`, data: { tenantId: tenant._id },
  })
  return myExtension(user)
}

export const declineExtension = async ({ user, tenantId, reason }) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Resident not found.', 404)
  await checkResidentAccess({ user, tenantId: tenant._id, propertyId: tenant.property, permission: [PERMISSIONS.MANAGE_DOCUMENTS, PERMISSIONS.EDIT_TENANTS] })
  const saved = await Tenant.updateOne(
    { _id: tenant._id, 'extensionRequest.status': 'WAITING' },
    { $set: { 'extensionRequest.status': 'DECLINED', 'extensionRequest.reason': reason, 'extensionRequest.decidedAt': new Date(), 'extensionRequest.decidedByName': user.name } }
  )
  if (!saved.modifiedCount) throw createError('There is no request waiting.', 409)
  notifyTenantInApp({ tenant, type: 'GENERAL', title: 'About your extension request', message: `Your request to extend was not accepted: ${reason}` })
  return { declined: true }
}

// Called when an agreement is made: a waiting request has its answer.
export const answerExtension = async ({ user, tenant, document, agreedMonths }) => {
  const saved = await Tenant.updateOne(
    { _id: tenant._id, 'extensionRequest.status': 'WAITING' },
    { $set: { 'extensionRequest.status': 'ACCEPTED', 'extensionRequest.document': document._id, 'extensionRequest.agreedMonths': agreedMonths, 'extensionRequest.decidedAt': new Date(), 'extensionRequest.decidedByName': user.name } }
  )
  if (saved.modifiedCount) {
    notifyTenantInApp({ tenant, type: 'DOCUMENT_TO_SIGN', title: 'Your extension is ready to sign', message: `An agreement for ${months(agreedMonths)} is ready. Open “Documents” to read and sign it.`, data: { documentId: document._id } })
  }
}

// That agreement was cancelled, so the resident is still waiting.
export const reopenExtension = (document) =>
  Tenant.updateOne(
    { _id: document.tenant, 'extensionRequest.status': 'ACCEPTED', 'extensionRequest.document': document._id },
    { $set: { 'extensionRequest.status': 'WAITING', 'extensionRequest.document': null, 'extensionRequest.agreedMonths': null, 'extensionRequest.decidedAt': null, 'extensionRequest.decidedByName': null } }
  )
