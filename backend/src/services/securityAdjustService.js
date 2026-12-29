import { recordChange } from './changeLogService.js'
import Deposit from '../models/Deposit.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import SecurityAdjustRequest from '../models/SecurityAdjustRequest.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { createError, notifyStaff, tenantForUser } from './access.js'
import { chargesOf, leavingList } from './roomListService.js'
import { createNotifications } from './notificationService.js'
import {
  assertDepositAccess,
  buildSettlement,
  mustForfeit,
  openDuesForSettlement,
  remainingDepositOf,
  settleDeposit,
} from './depositService.js'

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

const summaryFor = async (tenant, deposit, keepSecurity = false) => {
  if (!deposit) return null
  const dues = await openDuesForSettlement(tenant.organization, tenant._id)
  const depositAmount = remainingDepositOf(deposit)
  const forfeit = mustForfeit(tenant, keepSecurity)
  const calc = buildSettlement({ depositAmount, dues, deductions: chargesOf(await leavingList(tenant._id)), forfeit })
  return {
    depositAmount,
    originalAmount: deposit.amount,
    alreadyAdjusted: deposit.adjusted || 0,
    status: deposit.status,
    shortNoticeDays: tenant.noticeShortDays || 0,
    ...calc,
  }
}

export const getMySecurityAdjust = async (user) => {
  const tenant = await tenantForUser(user)
  const [deposit, request] = await Promise.all([
    Deposit.findOne({ tenant: tenant._id }).lean(),
    SecurityAdjustRequest.findOne({ tenant: tenant._id }).sort({ createdAt: -1 }).lean(),
  ])
  const preview = deposit && deposit.status === 'HELD' ? await summaryFor(tenant, deposit, false) : null
  return {
    canApply: tenant.status === 'NOTICE_PERIOD' && deposit?.status === 'HELD' && !request?.open,
    tenantStatus: tenant.status,
    noticeShortDays: tenant.noticeShortDays || 0,
    deposit: deposit
      ? {
          _id: deposit._id,
          amount: deposit.amount,
          adjusted: deposit.adjusted || 0,
          remaining: remainingDepositOf(deposit),
          status: deposit.status,
          settlement: deposit.settlement || null,
        }
      : null,
    preview,
    request,
  }
}

export const applySecurityAdjust = async (user, { note } = {}) => {
  const tenant = await tenantForUser(user)
  if (tenant.status !== 'NOTICE_PERIOD') {
    throw createError('Give move-out notice before applying to adjust your security.', 409)
  }
  const deposit = await Deposit.findOne({ tenant: tenant._id })
  if (!deposit || deposit.status !== 'HELD') {
    throw createError('No held security deposit found to adjust.', 409)
  }
  if (await SecurityAdjustRequest.exists({ tenant: tenant._id, open: true })) {
    throw createError('Your security adjustment request is already waiting for the management.', 409)
  }

  let request
  try {
    request = await SecurityAdjustRequest.create({
      organization: tenant.organization,
      property: tenant.property?._id || tenant.property,
      tenant: tenant._id,
      deposit: deposit._id,
      note: note?.trim() || null,
      status: 'WAITING',
      open: true,
      askedAt: new Date(),
    })
  } catch (error) {
    if (error?.code === 11000) {
      throw createError('Your security adjustment request is already waiting for the management.', 409)
    }
    throw error
  }

  await notifyStaff({
    organization: tenant.organization,
    property: tenant.property?._id || tenant.property,
    type: 'SECURITY_ADJUST_REQUEST',
    title: 'Security adjustment requested',
    message: `${tenant.name} asked to adjust and settle their security deposit.`,
    data: { tenantId: tenant._id, requestId: request._id },
    external: false,
  })

  return { request }
}

export const withdrawSecurityAdjust = async (user, requestId) => {
  const tenant = await tenantForUser(user)
  const request = await SecurityAdjustRequest.findOne({ _id: requestId, tenant: tenant._id })
  if (!request) throw createError('Security adjustment request not found.', 404)
  if (!request.open || request.status !== 'WAITING') {
    throw createError('This request can no longer be withdrawn.', 409)
  }
  request.status = 'WITHDRAWN'
  request.open = false
  request.decidedAt = new Date()
  await request.save()
  return { request }
}

export const listSecurityAdjustRequests = async ({ user, propertyId }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const filter = { organization: user.organization, status: 'WAITING', open: true }
  if (propertyId) {
    await assertDepositAccess(user, propertyId, false)
    filter.property = propertyId
  } else if (user.role !== 'BUSINESS_OWNER') {
    const rows = await PropertyManagerAssignment.find({
      manager: user._id,
      status: 'ACTIVE',
      permissions: { $in: [PERMISSIONS.VIEW_TENANTS, PERMISSIONS.EDIT_TENANTS] },
    }).select('property')
    filter.property = { $in: rows.map((r) => r.property) }
  }

  const rows = await SecurityAdjustRequest.find(filter)
    .populate('tenant', 'name phone status expectedMoveOutDate noticeShortDays moveOutReason')
    .populate('property', 'name')
    .populate('deposit', 'amount adjusted status')
    .sort({ askedAt: 1 })
    .lean()

  const items = await Promise.all(
    rows.map(async (row) => {
      const preview =
        row.tenant && row.deposit?.status === 'HELD'
          ? await summaryFor({ ...row.tenant, organization: row.organization }, row.deposit, false)
          : null
      const waivedPreview =
        row.tenant && row.deposit?.status === 'HELD' && (row.tenant.noticeShortDays || 0) > 0
          ? await summaryFor({ ...row.tenant, organization: row.organization }, row.deposit, true)
          : null
      return { ...row, preview, waivedPreview }
    })
  )
  return items
}

export const approveSecurityAdjust = async ({
  user,
  requestId,
  keepSecurity = false,
  deductions = [],
  refundMethod = 'CASH',
}) => {
  const existing = await SecurityAdjustRequest.findOne({ _id: requestId, organization: user.organization })
  if (!existing) throw createError('Request not found.', 404)
  await assertDepositAccess(user, existing.property, true)

  const claimed = await SecurityAdjustRequest.findOneAndUpdate(
    { _id: requestId, status: 'WAITING', open: true },
    {
      $set: {
        status: 'APPROVED',
        open: false,
        decidedAt: new Date(),
        decidedBy: user._id,
        decidedByName: user.name,
        keepSecurity: Boolean(keepSecurity),
      },
    },
    { returnDocument: 'after' }
  )
  if (!claimed) throw createError('This request has already been handled.', 409)

  let settled
  try {
    settled = await settleDeposit({
      user,
      tenantId: claimed.tenant,
      deductions,
      refundMethod,
      keepSecurity: Boolean(keepSecurity),
    })
  } catch (error) {
    await SecurityAdjustRequest.updateOne(
      { _id: claimed._id },
      { $set: { status: 'WAITING', open: true, decidedAt: null, decidedBy: null, decidedByName: null, keepSecurity: false } }
    )
    throw error
  }

  const tenant = await Tenant.findById(claimed.tenant).select('user name property').lean()
  {
    const s = settled.settlement || {}
    await recordChange({
      user, area: 'SECURITY', action: 'Security deposit settled', subject: tenant?.name, property: tenant?.property,
      fields: [
        { field: 'rentAdjusted', from: null, to: s.rentAdjusted || 0 },
        { field: 'forfeited', from: null, to: s.forfeited || 0 },
        { field: 'refundAmount', from: null, to: s.refundAmount || 0 },
      ],
    })
  }
  if (tenant?.user) {
    const s = settled.settlement || {}
    const parts = [
      s.rentAdjusted ? `${rupees(s.rentAdjusted)} adjusted towards unpaid rent` : null,
      s.forfeited ? `${rupees(s.forfeited)} forfeited (short notice)` : null,
      `${rupees(s.refundAmount || 0)} refundable`,
    ].filter(Boolean)
    await createNotifications({
      recipients: [tenant.user],
      organization: user.organization,
      property: tenant.property,
      type: 'SECURITY_ADJUST_APPROVED',
      title: 'Security deposit adjusted',
      message: `Your security adjustment was approved: ${parts.join(', ')}.`,
      data: { requestId: claimed._id, depositId: settled._id },
      createdBy: user._id,
    })
  }

  return { request: claimed, deposit: settled }
}

export const declineSecurityAdjust = async ({ user, requestId, reason }) => {
  const cleanReason = String(reason || '').trim()
  if (cleanReason.length < 3 || cleanReason.length > 300) {
    throw createError('Give a reason for declining (3 to 300 characters).', 400)
  }
  const existing = await SecurityAdjustRequest.findOne({ _id: requestId, organization: user.organization })
  if (!existing) throw createError('Request not found.', 404)
  await assertDepositAccess(user, existing.property, true)
  if (!existing.open || existing.status !== 'WAITING') {
    throw createError('This request has already been handled.', 409)
  }

  existing.status = 'DECLINED'
  existing.open = false
  existing.decidedAt = new Date()
  existing.decidedBy = user._id
  existing.decidedByName = user.name
  existing.reason = cleanReason
  await existing.save()

  const tenant = await Tenant.findById(existing.tenant).select('user property').lean()
  if (tenant?.user) {
    await createNotifications({
      recipients: [tenant.user],
      organization: user.organization,
      property: tenant.property,
      type: 'SECURITY_ADJUST_DECLINED',
      title: 'Security adjustment declined',
      message: `Your request to adjust security was declined: ${cleanReason}`,
      data: { requestId: existing._id },
      createdBy: user._id,
    })
  }

  return existing
}
