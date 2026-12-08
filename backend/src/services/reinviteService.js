// Inviting a person again, even after they joined: their old password and every sign-in stop working, and a new link
// lets them choose a new password. Their records and rights are kept.
import ManagerInvitation from '../models/ManagerInvitation.js'
import PasswordResetToken from '../models/PasswordResetToken.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import RefreshSession from '../models/RefreshSession.js'
import StaffAssignment from '../models/StaffAssignment.js'
import StaffInvitation from '../models/StaffInvitation.js'
import User from '../models/User.js'
import { generateInvitationToken } from '../utils/invitationToken.js'
import { createError } from './access.js'
import { sendInvitationMessage } from './eventMessaging.js'
import { MANAGER_ALLOWED_PERMISSIONS } from '../constants/managerPermissions.js'
import { STAFF_ALLOWED_PERMISSIONS } from '../constants/staffPermissions.js'

const THREE_DAYS = 3 * 24 * 60 * 60 * 1000
const link = (path, token) => `${process.env.FRONTEND_URL || 'http://localhost:5183'}${path}${token}`

// Wipes the password and closes every sign-in, reset link and session of one account.
export const prepareReinvite = async (user) => {
  user.passwordHash = null
  user.status = 'INVITED'
  user.tokenVersion = (user.tokenVersion || 0) + 1
  await user.save()
  await Promise.all([PasswordResetToken.deleteMany({ user: user._id }), RefreshSession.deleteMany({ user: user._id })])
}

export const reinviteManager = async ({ owner, managerId }) => {
  const user = await User.findOne({ _id: managerId, role: 'PROPERTY_MANAGER' })
  if (!user || String(user.organization) !== String(owner.organization)) throw createError('Manager not found.', 404)
  const assignment = await PropertyManagerAssignment.findOne({ manager: user._id, status: 'ACTIVE' }).populate('property', 'name')
  if (!assignment) throw createError('Give this manager a property first.', 409)

  await prepareReinvite(user)
  await ManagerInvitation.updateMany({ organization: owner.organization, phone: user.phone, status: 'PENDING' }, { $set: { status: 'CANCELLED' } })
  const { token, tokenHash } = generateInvitationToken()
  const expiresAt = new Date(Date.now() + THREE_DAYS)
  await ManagerInvitation.create({
    organization: owner.organization, property: assignment.property._id, managerName: user.name, phone: user.phone, email: user.email || null,
    permissions: assignment.permissions.filter((p) => MANAGER_ALLOWED_PERMISSIONS.includes(p)).length ? assignment.permissions : MANAGER_ALLOWED_PERMISSIONS,
    invitedBy: owner._id, invitationTokenHash: tokenHash, status: 'PENDING', expiresAt,
  })
  const invitationLink = link('/manager/activate/', token)
  await sendInvitationMessage({ organization: owner.organization, property: assignment.property._id, propertyName: assignment.property.name, inviterName: owner.name, name: user.name, role: 'a property manager', link: invitationLink, phone: user.phone, email: user.email })
  return { invitationLink, expiresAt, manager: { name: user.name, phone: user.phone } }
}

export const reinviteStaff = async ({ user: inviter, staffId, canManage }) => {
  const user = await User.findOne({ _id: staffId, role: 'STAFF' })
  if (!user || String(user.organization) !== String(inviter.organization)) throw createError('Staff member not found.', 404)
  const assignment = await StaffAssignment.findOne({ staff: user._id, status: 'ACTIVE' }).populate('property', 'name')
  if (!assignment) throw createError('This staff member has no property.', 409)
  if (!(await canManage(assignment.property._id))) throw createError('You do not have permission to manage staff here.', 403)

  await prepareReinvite(user)
  await StaffInvitation.updateMany({ organization: inviter.organization, phone: user.phone, status: 'PENDING' }, { $set: { status: 'CANCELLED' } })
  const { token, tokenHash } = generateInvitationToken()
  const expiresAt = new Date(Date.now() + THREE_DAYS)
  await StaffInvitation.create({
    organization: inviter.organization, property: assignment.property._id, staffName: user.name, phone: user.phone, email: user.email || null,
    designation: assignment.designation || 'Staff', permissions: assignment.permissions.filter((p) => STAFF_ALLOWED_PERMISSIONS.includes(p)),
    joiningDate: assignment.joiningDate || null, notes: assignment.notes || '', invitedBy: inviter._id, invitationTokenHash: tokenHash, status: 'PENDING', expiresAt,
  })
  const invitationLink = link('/staff/activate/', token)
  await sendInvitationMessage({ organization: inviter.organization, property: assignment.property._id, propertyName: assignment.property.name, inviterName: inviter.name, name: user.name, role: 'a staff member', link: invitationLink, phone: user.phone, email: user.email })
  return { invitationLink, expiresAt, staff: { name: user.name, phone: user.phone } }
}
