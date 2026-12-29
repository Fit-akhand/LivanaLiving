// The Rent and Payments pages: 50 rows at a time, with search and totals over everything that matches.
import Payment from '../models/Payment.js'
import Property from '../models/Property.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, isOwner } from './access.js'
import { pendingOf, pendingTotals } from './pendingService.js'

export const PAGE_SIZE = 50

// Whoever sees payments or collects rent also has to see the bills they are for.
export const SEES_DUES = [PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS, PERMISSIONS.COLLECT_RENT]

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Only what this person may see: the owner everything in the organisation, others their own properties.
const scope = async (user, permission, propertyId) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const filter = { organization: user.organization }
  if (isOwner(user)) return propertyId ? { ...filter, property: propertyId } : filter
  const allowed = await accessiblePropertyIds(user, permission)
  if (!allowed.length) throw createError('You do not have permission to see this.', 403)
  if (propertyId && !allowed.map(String).includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
  return { ...filter, property: propertyId || { $in: allowed } }
}

const residentsLike = async (organization, search) => {
  const or = [{ name: new RegExp(escape(search), 'i') }]
  const digits = search.replace(/\D/g, '')
  if (digits.length >= 4) or.push({ phone: new RegExp(`${digits.slice(-10)}`) })
  return Tenant.find({ organization, $or: or }).distinct('_id')
}

const pageOf = async (Model, filter, { page, sort, populate }) => {
  const [total, rows] = await Promise.all([
    Model.countDocuments(filter),
    Model.find(filter).sort(sort).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).populate(populate).lean(),
  ])
  return { rows, total, page, more: page * PAGE_SIZE < total }
}

// What is pending now (as on the dashboard), and who still has to give security: each resident once.
const pendingHere = async ({ user, propertyId, tenants }) => {
  const allowed = (await accessiblePropertyIds(user, SEES_DUES)).filter((p) => !propertyId || String(p) === String(propertyId))
  const { residents } = await pendingOf({ organization: user.organization, propertyIds: allowed, tenantIds: tenants?.$in || null })
  const names = new Map((await Property.find({ _id: { $in: allowed } }).select('name').lean()).map((p) => [String(p._id), p.name]))
  return {
    pending: pendingTotals(residents),
    security: [...residents.values()].filter((r) => r.security > 0).sort((a, b) => b.security - a.security)
      .map((r) => ({ tenantId: r.tenant, name: r.name, phone: r.phone, property: names.get(String(r.property)) || null, agreed: r.agreed, received: r.received, left: r.security })),
  }
}

export const tenantPending = async ({ user, tenantId }) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization }).select('property').lean()
  if (!tenant) throw createError('Tenant not found.', 404)
  await checkPropertyAccess({ user, propertyId: tenant.property, permission: SEES_DUES })
  const row = (await pendingOf({ organization: user.organization, tenantIds: [tenant._id] })).residents.get(String(tenantId))
  return { rent: row?.rent || 0, security: row?.security || 0, total: row?.total || 0, overdue: Boolean(row?.overdue), agreed: row?.agreed || 0, received: row?.received || 0 }
}

export const rentPage = async ({ user, page = 1, status, propertyId, search }) => {
  const filter = await scope(user, SEES_DUES, propertyId)
  if (status) filter.status = status
  if (search) filter.tenant = { $in: await residentsLike(user.organization, search) }

  const [pending, list, [sums]] = await Promise.all([
    page === 1 ? pendingHere({ user, propertyId, tenants: filter.tenant }) : null,
    pageOf(RentDue, filter, {
      page, sort: { dueDate: -1, _id: -1 },
      populate: [{ path: 'tenant', select: 'name phone' }, { path: 'property', select: 'name' }],
    }),
    // A cancelled bill is not money anyone owes.
    RentDue.aggregate([
      { $match: status ? RentDue.find(filter).cast(RentDue) : { ...RentDue.find(filter).cast(RentDue), status: { $ne: 'CANCELLED' } } },
      { $group: { _id: null, amount: { $sum: '$amount' }, paid: { $sum: '$paidAmount' } } },
    ]),
  ])
  const { amount = 0, paid = 0 } = sums || {}
  return { ...list, ...(pending || {}), totals: { amount, paid, left: Math.max(0, amount - paid) } }
}

export const paymentPage = async ({ user, page = 1, status, method, propertyId, search }) => {
  const filter = await scope(user, PERMISSIONS.VIEW_PAYMENTS, propertyId)
  if (status) filter.status = status
  if (method) filter.method = method
  if (search) {
    const text = new RegExp(escape(search), 'i')
    filter.$or = [{ tenant: { $in: await residentsLike(user.organization, search) } }, { transactionReference: text }, { receiptNumber: text }]
  }

  const [list, sums] = await Promise.all([
    pageOf(Payment, filter, { page, sort: { createdAt: -1, _id: -1 }, populate: [{ path: 'tenant', select: 'name phone' }, { path: 'property', select: 'name' }] }),
    Payment.aggregate([{ $match: Payment.find(filter).cast(Payment) }, { $group: { _id: '$status', amount: { $sum: '$amount' } } }]),
  ])
  const of = (name) => sums.find((s) => s._id === name)?.amount || 0
  return { ...list, totals: { verified: of('VERIFIED'), pending: of('PENDING'), rejected: of('REJECTED') } }
}

export const oneDue = async ({ user, dueId }) => {
  const filter = await scope(user, SEES_DUES, null)
  const due = await RentDue.findOne({ ...filter, _id: dueId }).populate('tenant', 'name phone').populate('property', 'name').lean()
  if (!due) throw createError('That bill was not found.', 404)
  return due
}
