import { recordChange } from './changeLogService.js'
import jwt from 'jsonwebtoken'

import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'
import SupportActivity from '../models/SupportActivity.js'
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import { createError } from './access.js'

export const VIEW_MS = 8 * 60 * 60 * 1000
const VIEWABLE_ROLES = ['PROPERTY_MANAGER', 'STAFF', 'TENANT']
const ROLE_WORDS = { PROPERTY_MANAGER: 'manager', STAFF: 'staff', TENANT: 'tenant' }

export const logSupport = (user, action, detail = '') =>
  SupportActivity.create({ organization: user.organization, user: user._id, userName: user.name, action, detail: String(detail).slice(0, 300) })
    .catch((error) => console.error('[support] could not record activity:', error.name))

// The person actually signed in, whether or not they are looking at someone else's screens.
export const supportOf = (req) => req.support || (req.user?.isSupport ? req.user : null)

const requireSupport = (req) => {
  const support = supportOf(req)
  if (!support) throw createError('Only the maintenance login can do this.', 403)
  return support
}

export const viewOptions = async (req) => {
  const support = requireSupport(req)
  const users = await User.find({ organization: support.organization, role: { $in: VIEWABLE_ROLES }, status: 'ACTIVE', isSupport: { $ne: true } })
    .select('name role').sort({ role: 1, name: 1 }).limit(500).lean()
  const ids = users.map((u) => u._id)
  const [managed, staffed, stays] = await Promise.all([
    PropertyManagerAssignment.find({ manager: { $in: ids }, status: 'ACTIVE' }).select('manager property').populate('property', 'name').lean(),
    StaffAssignment.find({ staff: { $in: ids }, status: 'ACTIVE' }).select('staff property').populate('property', 'name').lean(),
    Tenant.find({ user: { $in: ids }, organization: support.organization }).select('user property').populate('property', 'name').lean(),
  ])
  const place = new Map()
  for (const [rows, key] of [[managed, 'manager'], [staffed, 'staff'], [stays, 'user']]) {
    for (const row of rows) {
      const name = row.property?.name
      if (name) place.set(String(row[key]), [...new Set([...(place.get(String(row[key])) || []), name])])
    }
  }
  return { people: users.map((u) => ({ userId: u._id, name: u.name, role: u.role, property: (place.get(String(u._id)) || []).join(', ') })) }
}

const findViewable = (support, userId) =>
  User.findOne({ _id: userId, organization: support.organization, role: { $in: VIEWABLE_ROLES }, status: 'ACTIVE', isSupport: { $ne: true } })

export const startView = async (req, userId) => {
  const support = requireSupport(req)
  const target = await findViewable(support, userId)
  if (!target) throw createError('That account cannot be viewed.', 404)
  await logSupport(support, 'VIEW_AS', `${target.name} (${ROLE_WORDS[target.role]})`)
  return jwt.sign({ typ: 'view', by: String(support._id), as: String(target._id) }, process.env.JWT_SECRET, { expiresIn: VIEW_MS / 1000 })
}

// Whose screens the view cookie asks for, if it is genuine and belongs to this person.
export const viewedUser = async (support, token) => {
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET)
    if (claims.typ !== 'view' || claims.by !== String(support._id)) return null
    return await findViewable(support, claims.as)
  } catch {
    return null
  }
}

// --------------------------------------------------
// THE OWNER'S CONTROL
// --------------------------------------------------

export const getAccess = async (user) => {
  const [accounts, activity] = await Promise.all([
    User.find({ organization: user.organization, isSupport: true }).select('name email phone status lastLoginAt createdAt').lean(),
    SupportActivity.find({ organization: user.organization }).sort({ createdAt: -1 }).limit(100).lean(),
  ])
  return { accounts, activity }
}

export const setAccess = async (user, id, enabled) => {
  const account = await User.findOne({ _id: id, organization: user.organization, isSupport: true })
  if (!account) throw createError('Maintenance account not found.', 404)
  account.status = enabled ? 'ACTIVE' : 'SUSPENDED'
  // Switching off ends every sign-in at once.
  if (!enabled) account.tokenVersion += 1
  await account.save()
  await recordChange({ user, area: 'ACCESS', action: `Maintenance access ${enabled ? 'turned on' : 'turned off'} for ${account.name}.` })
  return getAccess(user)
}
