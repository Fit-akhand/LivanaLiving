// Account deletion: a resident asks and can take it back, the owner answers. What goes: the sign-in, phone,
// e-mail, password and picture (and the ID papers if the owner ticks it). What stays: name, rent, receipts and
// signed agreements, because they are the accounts.
import mongoose from 'mongoose'

import AccountDeletion from '../models/AccountDeletion.js'
import Booking from '../models/Booking.js'
import MessageLog from '../models/MessageLog.js'
import Organization from '../models/Organization.js'
import PasswordResetToken from '../models/PasswordResetToken.js'
import RefreshSession from '../models/RefreshSession.js'
import Tenant from '../models/Tenant.js'
import TenantInvitation from '../models/TenantInvitation.js'
import TenantLink from '../models/TenantLink.js'
import User from '../models/User.js'
import { createError, isOwner, notifyTenantInApp, tenantForUser } from './access.js'
import { recordChange } from './changeLogService.js'
import { deleteKycFile } from './kycStorage.js'
import { createNotifications } from './notificationService.js'

const ANSWERED = 'This request has already been answered or taken back.'
const mine = (request) => (request ? { _id: request._id, status: request.status, askedAt: request.askedAt, decidedAt: request.decidedAt, reason: request.reason } : null)

export const myDeletion = async (user) => {
  const tenant = await tenantForUser(user)
  const request = await AccountDeletion.findOne({ user: user._id }).sort({ askedAt: -1 }).lean()
  return { movedOut: tenant.status === 'LEFT', request: mine(request) }
}

export const askDeletion = async (user, { note } = {}) => {
  if (user.isDemo) throw createError('The demo account cannot be deleted.', 403)
  const tenant = await tenantForUser(user)
  let request
  try {
    request = await AccountDeletion.create({
      organization: tenant.organization, property: tenant.property?._id || tenant.property, tenant: tenant._id, user: user._id, note: note || null,
    })
  } catch (error) {
    if (error?.code === 11000) throw createError('You have already asked. The owner will answer.', 409)
    throw error
  }
  const org = await Organization.findById(tenant.organization).select('owner').lean()
  if (org?.owner) {
    await createNotifications({
      recipients: [org.owner], organization: tenant.organization, property: request.property, type: 'ACCOUNT_DELETION',
      title: 'Account deletion asked', message: `${tenant.name} asked to delete their account. Answer in Setup, Deletion requests.`, data: { requestId: request._id },
    }).catch((error) => console.error('[notify] account deletion failed:', error.message))
  }
  return { movedOut: tenant.status === 'LEFT', request: mine(request) }
}

export const withdrawDeletion = async (user) => {
  const request = await AccountDeletion.findOneAndUpdate({ user: user._id, status: 'WAITING' }, { $set: { status: 'WITHDRAWN', decidedAt: new Date() } }, { returnDocument: 'after' })
  if (!request) throw createError(ANSWERED, 409)
  return { request: mine(request) }
}

const mustBeOwner = (user) => {
  if (!isOwner(user)) throw createError('Only the owner can answer deletion requests.', 403)
}

export const listDeletions = async ({ user }) => {
  mustBeOwner(user)
  const rows = await AccountDeletion.find({ organization: user.organization }).sort({ askedAt: -1 }).limit(200)
    .populate('tenant', 'name status actualMoveOutDate kyc.documents._id').populate('property', 'name').lean()
  // Waiting ones first.
  rows.sort((a, b) => (b.status === 'WAITING') - (a.status === 'WAITING'))
  return {
    requests: rows.map(({ tenant, ...r }) => ({
      ...r, name: tenant?.name || 'Resident', movedOut: tenant?.status === 'LEFT', movedOutOn: tenant?.actualMoveOutDate || null, idPapers: tenant?.kyc?.documents?.length || 0,
    })),
  }
}

const plain = (file) => (typeof file?.toObject === 'function' ? file.toObject() : file)
const sameFile = (a, b) => (a.fileId ? String(a.fileId) === String(b.fileId) : Boolean(a.publicId) && a.publicId === b.publicId)

export const approveDeletion = async ({ user, requestId, removeIdPapers = false }) => {
  mustBeOwner(user)
  let files = []
  let tenant
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      files = []
      const request = await AccountDeletion.findOneAndUpdate(
        { _id: requestId, organization: user.organization, status: 'WAITING' },
        { $set: { status: 'APPROVED', decidedAt: new Date(), decidedBy: user._id, decidedByName: user.name, idPapersRemoved: removeIdPapers } },
        { returnDocument: 'after', session }
      )
      if (!request) {
        const exists = await AccountDeletion.exists({ _id: requestId, organization: user.organization }).session(session)
        throw createError(exists ? ANSWERED : 'Request not found.', exists ? 409 : 404)
      }
      tenant = await Tenant.findById(request.tenant).select('+profilePicture').session(session)
      if (!tenant || tenant.status !== 'LEFT') throw createError('This resident still lives here. Approve after they have moved out.', 409)
      const account = await User.findById(request.user).select('+profilePicture').session(session)

      const papers = tenant.kyc?.documents || []
      const pictures = [account?.profilePicture, tenant.profilePicture].filter((p) => p?.storage).map(plain)
      // A picture that is also one of the ID papers goes only together with the papers.
      files = removeIdPapers ? [...papers.map(plain), ...pictures.filter((p) => !papers.some((d) => sameFile(p, d)))] : pictures.filter((p) => !papers.some((d) => sameFile(p, d)))
      files = files.filter((f, i) => !files.slice(0, i).some((g) => sameFile(f, g)))

      if (account) {
        await User.updateOne(
          { _id: account._id },
          // The phone is required and unique, so it becomes a word that is nobody's number.
          { $set: { phone: `deleted-${account._id}`, status: 'DEACTIVATED', isPhoneVerified: false, isEmailVerified: false, profilePhoto: null, profilePictureAt: null }, $unset: { email: 1, passwordHash: 1, profilePicture: 1 }, $inc: { tokenVersion: 1 } },
          { session }
        )
        await RefreshSession.deleteMany({ user: account._id }, { session })
        await PasswordResetToken.deleteMany({ user: account._id }, { session })
      }
      await Tenant.updateOne(
        { _id: tenant._id },
        { $set: { phone: 'Removed', email: null, 'emergencyContact.phone': null, 'kyc.details.guardianPhone': null, ...(removeIdPapers ? { 'kyc.documents': [], 'kyc.details.idType': null, 'kyc.details.idLast4': null } : {}) }, $unset: { profilePicture: 1 } },
        { session }
      )
      await Booking.updateMany({ tenant: tenant._id }, { $set: { 'guest.phone': null, 'guest.email': null } }, { session })
      await MessageLog.updateMany({ $or: [{ tenant: tenant._id }, { user: request.user }] }, { $set: { to: null } }, { session })
      await TenantInvitation.deleteMany({ tenant: tenant._id }, { session })
      await TenantLink.deleteMany({ tenant: tenant._id }, { session })
    })
  } finally {
    await session.endSession()
  }
  // The files go last: a file cannot be put back if saving fails.
  await Promise.all(files.map((file) => deleteKycFile(file).catch((error) => console.error('[account deletion] a file could not be removed:', error.message))))
  await recordChange({ user, area: 'TENANT', action: `Account deleted${removeIdPapers ? ', with ID papers' : ''}`, subject: tenant.name, property: tenant.property })
  return { status: 'APPROVED' }
}

export const declineDeletion = async ({ user, requestId, reason }) => {
  mustBeOwner(user)
  const request = await AccountDeletion.findOneAndUpdate(
    { _id: requestId, organization: user.organization, status: 'WAITING' },
    { $set: { status: 'DECLINED', decidedAt: new Date(), decidedBy: user._id, decidedByName: user.name, reason } },
    { returnDocument: 'after' }
  )
  if (!request) {
    const exists = await AccountDeletion.exists({ _id: requestId, organization: user.organization })
    throw createError(exists ? ANSWERED : 'Request not found.', exists ? 409 : 404)
  }
  await notifyTenantInApp({
    tenant: await Tenant.findById(request.tenant), type: 'ACCOUNT_DELETION', title: 'Account deletion declined',
    message: `The owner did not delete your account: ${reason}`, data: { requestId: request._id },
  })
  return { status: 'DECLINED' }
}
