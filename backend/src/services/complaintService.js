import Allocation from '../models/Allocation.js'
import Bed from '../models/Bed.js'
import Complaint from '../models/Complaint.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import Room from '../models/Room.js'
import StaffAssignment from '../models/StaffAssignment.js'
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { WAITING_ON_US, lateFilter, timing } from '../utils/complaintRules.js'
import { isPhoto } from '../utils/photoCheck.js'
import { notifyStaff, notifyTenantInApp } from './access.js'
import { notifyComplaintCreated, notifyComplaintStatus } from './eventMessaging.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

const createError = (message, statusCode) => Object.assign(new Error(message), { statusCode })

const TEAM = ['BUSINESS_OWNER', 'PROPERTY_MANAGER', 'STAFF']
const MAX_EVENTS = 200
export const COMPLAINT_PAGE = 50

/*
|--------------------------------------------------------------------------
| Who may do what
|--------------------------------------------------------------------------
*/
const assignmentOf = (user, propertyId) =>
  user.role === 'PROPERTY_MANAGER'
    ? PropertyManagerAssignment.findOne({ manager: user._id, property: propertyId, status: 'ACTIVE' })
    : StaffAssignment.findOne({ staff: user._id, property: propertyId, status: 'ACTIVE' })

// The owner, or a manager or team member with this permission on this property.
const assertTeam = async (user, propertyId, permission, doing) => {
  if (!TEAM.includes(user.role)) throw createError(`You are not authorized to ${doing}.`, 403)
  if (user.role === 'BUSINESS_OWNER') return
  const assignment = await assignmentOf(user, propertyId)
  if (!assignment) throw createError('You are not assigned to this property.', 403)
  if (!assignment.permissions.includes(permission)) throw createError(`You do not have permission to ${doing}.`, 403)
}

const tenantOf = async (user) => {
  const tenant = await Tenant.findOne({ user: user._id, organization: user.organization })
  if (!tenant) throw createError('Tenant account is not linked to a tenant.', 404)
  return tenant
}

const idOf = (value) => String(value?._id || value || '')

// One complaint this person may work with. A resident gets only their own, whatever ID they type.
const findFor = async (user, complaintId, { permission = PERMISSIONS.MANAGE_COMPLAINTS, doing, select = '' }) => {
  const complaint = await Complaint.findOne({ _id: complaintId, organization: user.organization }).select(select)
  if (!complaint) throw createError('Complaint not found.', 404)
  if (user.role === 'TENANT') {
    const tenant = await tenantOf(user)
    if (idOf(complaint.tenant) !== idOf(tenant)) throw createError(`You are not authorized to ${doing}.`, 403)
  } else await assertTeam(user, complaint.property, permission, doing)
  return complaint
}

const eventBy = (user, kind, extra = {}) => ({ kind, by: user._id, byName: user.name || null, byResident: user.role === 'TENANT', at: new Date(), ...extra })
const words = (status) => String(status).replaceAll('_', ' ').toLowerCase()

// Changes a complaint only while it is still in one of `from`, and writes the change down with it.
const move = async (complaint, from, set, event, extra = {}) => {
  const saved = await Complaint.findOneAndUpdate(
    { _id: complaint._id, status: { $in: from } },
    { $set: set, $push: { events: event }, ...extra },
    { returnDocument: 'after', runValidators: true }
  )
  if (!saved) throw createError('This complaint has just been changed. Open it again.', 409)
  return saved
}

/*
|--------------------------------------------------------------------------
| Create
|--------------------------------------------------------------------------
*/
export const createComplaint = async ({ user, data }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)

  let tenant = null
  let { propertyId, roomId = null, bedId = null } = data

  if (user.role === 'TENANT') {
    tenant = await tenantOf(user)
    const stay = await Allocation.findOne({ organization: user.organization, tenant: tenant._id, status: 'ACTIVE' })
    if (!stay) throw createError('You do not have an active allocation.', 400)
    propertyId = stay.property
    roomId = stay.room
    bedId = stay.bed
  } else {
    if (!TEAM.includes(user.role)) throw createError('You are not authorized to create complaints.', 403)
    if (!propertyId) throw createError('Property is required.', 400)
    await assertTeam(user, propertyId, PERMISSIONS.MANAGE_COMPLAINTS, 'create complaints')
    if (!(await Property.exists({ _id: propertyId, organization: user.organization }))) throw createError('Property not found.', 404)
    if (data.tenantId) {
      tenant = await Tenant.findOne({ _id: data.tenantId, organization: user.organization })
      if (!tenant) throw createError('Tenant not found.', 404)
      if (idOf(tenant.property) !== String(propertyId)) throw createError('This resident does not live in the chosen property.', 400)
      // Their room and bed, unless others were given.
      if (!roomId) {
        const stay = await Allocation.findOne({ organization: user.organization, tenant: tenant._id, property: propertyId, status: 'ACTIVE' }).select('room bed')
        roomId = stay?.room || null
        bedId = stay?.bed || null
      }
    }
  }

  if (roomId && !(await Room.exists({ _id: roomId, organization: user.organization, property: propertyId }))) {
    throw createError('Room not found in this property.', 404)
  }
  if (bedId && !(await Bed.exists({ _id: bedId, organization: user.organization, property: propertyId, ...(roomId ? { room: roomId } : {}) }))) {
    throw createError('Bed not found in this room.', 404)
  }

  const complaint = await Complaint.create({
    organization: user.organization,
    property: propertyId,
    tenant: tenant?._id || null,
    room: roomId,
    bed: bedId,
    title: data.title,
    description: data.description,
    category: data.category,
    priority: data.priority || 'MEDIUM',
    status: 'OPEN',
    createdBy: user._id,
    events: [eventBy(user, 'CREATED')],
  })
  await notifyComplaintCreated(complaint)
  return withTiming(complaint)
}

const withTiming = (complaint) => {
  const { events: _events, ...row } = complaint.toObject ? complaint.toObject() : complaint
  return { ...row, ...timing(row) }
}

/*
|--------------------------------------------------------------------------
| Lists
|--------------------------------------------------------------------------
*/
const propertiesFor = async (user) =>
  (user.role === 'PROPERTY_MANAGER' ? PropertyManagerAssignment : StaffAssignment)
    .find({ [user.role === 'PROPERTY_MANAGER' ? 'manager' : 'staff']: user._id, status: 'ACTIVE', permissions: PERMISSIONS.VIEW_COMPLAINTS })
    .distinct('property')

// What this person may list, with their filters on top. null = nothing.
const listFilter = async (user, filters) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const filter = { organization: user.organization }
  for (const [name, field] of [['propertyId', 'property'], ['tenantId', 'tenant'], ['roomId', 'room'], ['bedId', 'bed']]) {
    if (filters[name]) filter[field] = filters[name]
  }
  for (const name of ['status', 'priority', 'category', 'assignedTo']) if (filters[name]) filter[name] = filters[name]

  if (user.role === 'BUSINESS_OWNER') return filter
  // Last, so nothing in the address can widen it: a resident reads only their own.
  if (user.role === 'TENANT') return { ...filter, tenant: (await tenantOf(user))._id }
  if (!TEAM.includes(user.role)) throw createError('You are not authorized to view complaints.', 403)

  const allowed = await propertiesFor(user)
  if (!allowed.length && user.role === 'STAFF') throw createError('You are not authorized to view complaints.', 403)
  if (filters.propertyId) return allowed.some((id) => String(id) === String(filters.propertyId)) ? filter : null
  return allowed.length ? { ...filter, property: { $in: allowed } } : null
}

// A resident sees who handles it by name; the team also needs the resident's number.
const populated = (query, user) =>
  query
    .populate('property', 'name city state')
    .populate('tenant', user.role === 'TENANT' ? 'name' : 'name phone email status')
    .populate('room', 'roomNumber floor roomType')
    .populate('bed', 'bedNumber status')
    .populate('createdBy', 'name role')
    .populate('assignedTo', 'name role')
    .populate('resolvedBy', 'name role')

export const getComplaints = async ({ user, filters = {} }) => {
  const filter = await listFilter(user, filters)
  if (!filter) return []
  return (await populated(Complaint.find(filter), user).sort({ createdAt: -1 }).lean()).map(withTiming)
}

// The Complaints page: one tab at a time, 50 rows, and the number on each tab.
export const complaintPage = async ({ user, tab = 'OPEN', page = 1, propertyId }) => {
  const base = await listFilter(user, { propertyId })
  if (!base) return { complaints: [], total: 0, page: 1, pages: 1, counts: { OPEN: 0, LATE: 0, WAITING: 0, ALL: 0 } }
  const tabs = { OPEN: { status: { $in: WAITING_ON_US } }, LATE: lateFilter(), WAITING: { status: 'RESOLVED' }, ALL: {} }
  const names = Object.keys(tabs)
  const numbers = await Promise.all(names.map((name) => Complaint.countDocuments({ ...base, ...tabs[name] })))
  const counts = Object.fromEntries(names.map((name, i) => [name, numbers[i]]))
  const rows = await populated(Complaint.find({ ...base, ...tabs[tab] }), user)
    .sort({ createdAt: tab === 'LATE' ? 1 : -1, _id: -1 }).skip((page - 1) * COMPLAINT_PAGE).limit(COMPLAINT_PAGE).lean()
  return { complaints: rows.map(withTiming), total: counts[tab], page, pages: Math.max(1, Math.ceil(counts[tab] / COMPLAINT_PAGE)), counts }
}

/*
|--------------------------------------------------------------------------
| One complaint
|--------------------------------------------------------------------------
*/
// Older complaints have no history of their own: say what is known.
const historyOf = (complaint) => {
  const events = (complaint.events || []).map(({ photo, ...event }) => ({ ...event, hasPhoto: Boolean(photo?.storage) }))
  if (!events.some((e) => e.kind === 'CREATED')) {
    if (complaint.resolvedAt && !events.some((e) => e.kind === 'STATUS')) {
      events.unshift({ kind: 'STATUS', text: 'resolved', byName: complaint.resolvedBy?.name || null, at: complaint.resolvedAt })
    }
    events.unshift({ kind: 'CREATED', byName: complaint.createdBy?.name || null, byResident: complaint.createdBy?.role === 'TENANT', at: complaint.createdAt })
  }
  return events
}

export const getComplaintById = async ({ user, complaintId }) => {
  await findFor(user, complaintId, { permission: PERMISSIONS.VIEW_COMPLAINTS, doing: 'view this complaint' })
  const complaint = await populated(Complaint.findById(complaintId).select('+events'), user).lean()
  return { ...withTiming(complaint), history: historyOf(complaint) }
}

const EDITABLE = ['title', 'description', 'category', 'priority']

export const updateComplaint = async ({ user, complaintId, data }) => {
  const complaint = await findFor(user, complaintId, { doing: 'manage complaints' })
  if (user.role === 'TENANT' && complaint.status !== 'OPEN') throw createError('Only open complaints can be edited.', 400)
  const changed = EDITABLE.filter((field) => data[field] !== undefined && data[field] !== complaint[field])
  if (!changed.length) return withTiming(complaint)
  return withTiming(await move(complaint, [complaint.status], Object.fromEntries(changed.map((f) => [f, data[f]])),
    eventBy(user, 'CHANGED', { text: changed.map((f) => (f === 'priority' || f === 'category' ? `${f} to ${words(data[f])}` : f)).join(', ') })))
}

export const deleteComplaint = async ({ user, complaintId }) => {
  if (user.role === 'STAFF') throw createError('You are not authorized to delete complaints.', 403)
  const complaint = await findFor(user, complaintId, { doing: 'delete complaints', select: '+events' })
  if (user.role === 'TENANT' && complaint.status !== 'OPEN') throw createError('Only open complaints can be deleted.', 400)
  await complaint.deleteOne()
  await Promise.all((complaint.events || []).filter((e) => e.photo?.storage).map((e) => deleteKycFile(e.photo)))
  return { message: 'Complaint deleted successfully.' }
}

/*
|--------------------------------------------------------------------------
| Messages and photos
|--------------------------------------------------------------------------
*/
const tell = async (complaint, user, title, message, dataType = 'COMPLAINT_STATUS_CHANGED') => {
  const data = { complaintId: complaint._id }
  if (user.role === 'TENANT') {
    return notifyStaff({ organization: complaint.organization, property: complaint.property, type: dataType, title, message, data, external: false })
  }
  const tenant = complaint.tenant && (await Tenant.findById(complaint.tenant))
  return tenant ? notifyTenantInApp({ tenant, type: dataType, title, message, data }) : null
}

export const addMessage = async ({ user, complaintId, text = '', file = null }) => {
  const complaint = await findFor(user, complaintId, { doing: 'write on this complaint' })
  const said = String(text || '').trim()
  if (!said && !file) throw createError('Write a message or add a photo.', 400)
  if (said.length > 1000) throw createError('Keep the message under 1,000 characters.', 400)
  if (['CLOSED', 'CANCELLED'].includes(complaint.status)) throw createError('This complaint is closed.', 409)
  if (file && !isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP photo.', 400)

  const photo = file
    ? { ...(await saveKycFile({ organization: user.organization, tenantId: complaint.tenant || 'complaints', buffer: file.buffer, mimeType: file.mimetype })), mimeType: file.mimetype }
    : undefined
  const saved = await Complaint.updateOne(
    { _id: complaint._id, status: { $nin: ['CLOSED', 'CANCELLED'] }, [`events.${MAX_EVENTS - 1}`]: { $exists: false } },
    { $push: { events: eventBy(user, 'MESSAGE', { text: said || null, ...(photo ? { photo } : {}) }) } }
  )
  if (!saved.modifiedCount) {
    if (photo) await deleteKycFile(photo)
    throw createError('This complaint cannot take more messages.', 409)
  }
  await tell(complaint, user, `Message on "${complaint.title}"`.slice(0, 150), said ? `${user.name}: ${said}`.slice(0, 1000) : `${user.name} added a photo.`)
  return { saved: true }
}

export const findComplaintPhoto = async ({ user, complaintId, eventId }) => {
  const complaint = await findFor(user, complaintId, { permission: PERMISSIONS.VIEW_COMPLAINTS, doing: 'view this complaint', select: '+events' })
  const photo = complaint.events?.id(eventId)?.photo
  if (!photo?.storage) throw createError('Photo not found.', 404)
  return photo
}

/*
|--------------------------------------------------------------------------
| Assign
|--------------------------------------------------------------------------
*/
export const assignComplaint = async ({ user, complaintId, assignedTo }) => {
  if (!TEAM.includes(user.role)) throw createError('You are not authorized to assign complaints.', 403)
  const complaint = await findFor(user, complaintId, { doing: 'manage complaints' })

  const assignee = await User.findById(assignedTo)
  if (!assignee) throw createError('Assigned user does not exist.', 404)
  if (idOf(assignee.organization) !== idOf(user.organization)) throw createError('Assigned user belongs to a different organization.', 403)
  if (assignee.status !== 'ACTIVE') throw createError('Assigned user is not active.', 403)
  // The owner can take a complaint too.
  if (!TEAM.includes(assignee.role)) throw createError('This user is not eligible to handle complaints.', 403)
  if (assignee.role !== 'BUSINESS_OWNER' && !(await assignmentOf(assignee, complaint.property))) {
    throw createError(`Assigned ${assignee.role === 'STAFF' ? 'staff' : 'manager'} is not assigned to this property.`, 403)
  }
  if (!WAITING_ON_US.includes(complaint.status)) throw createError('This complaint is no longer open.', 409)

  // Work that has begun stays begun when it goes to someone else.
  return withTiming(await move(complaint, WAITING_ON_US, { assignedTo: assignee._id, ...(complaint.status === 'IN_PROGRESS' ? {} : { status: 'ASSIGNED' }) }, eventBy(user, 'ASSIGNED', { text: assignee.name })))
}

// The owner, plus the active managers and staff of the complaint's property, sorted by name.
export const listAssignees = async ({ user, complaintId }) => {
  if (!TEAM.includes(user.role)) throw createError('You are not authorized to assign complaints.', 403)
  const complaint = await findFor(user, complaintId, { doing: 'manage complaints' })

  const [managers, staff] = await Promise.all([
    PropertyManagerAssignment.find({ property: complaint.property, status: 'ACTIVE' }).select('manager').lean(),
    StaffAssignment.find({ property: complaint.property, status: 'ACTIVE' }).select('staff').lean(),
  ])
  const people = await User.find({
    organization: user.organization,
    status: 'ACTIVE',
    $or: [
      { role: 'BUSINESS_OWNER' },
      { role: 'PROPERTY_MANAGER', _id: { $in: managers.map((m) => m.manager) } },
      { role: 'STAFF', _id: { $in: staff.map((m) => m.staff) } },
    ],
  }).select('name role').lean()

  return {
    assignees: people
      .map((p) => ({ _id: p._id, name: p.name, role: p.role }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' })),
  }
}

/*
|--------------------------------------------------------------------------
| Status, and the resident's answer
|--------------------------------------------------------------------------
*/
const NEXT = {
  OPEN: ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  ASSIGNED: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  IN_PROGRESS: ['RESOLVED', 'CANCELLED'],
  // The resident normally closes it. The team can when nobody answers.
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
  CANCELLED: [],
}

export const changeComplaintStatus = async ({ user, complaintId, status, resolutionNotes }) => {
  if (!TEAM.includes(user.role)) throw createError('You are not authorized to change complaint status.', 403)
  const complaint = await findFor(user, complaintId, { doing: 'manage complaints' })
  if (!NEXT[complaint.status]?.includes(status)) throw createError(`Cannot change complaint status from ${complaint.status} to ${status}.`, 400)

  const set = { status }
  if (status === 'RESOLVED') Object.assign(set, { resolvedBy: user._id, resolvedAt: new Date(), ...(resolutionNotes !== undefined ? { resolutionNotes } : {}) })
  if (status === 'CLOSED') set.closedAt = new Date()
  if (complaint.status === 'RESOLVED' && status === 'IN_PROGRESS') Object.assign(set, { resolvedBy: null, resolvedAt: null })
  const note = status === 'RESOLVED' && resolutionNotes ? `: ${resolutionNotes}` : ''
  const saved = await move(complaint, [complaint.status], set, eventBy(user, 'STATUS', { text: `${words(status)}${note}`.slice(0, 1000) }))
  await notifyComplaintStatus(saved)
  return withTiming(saved)
}

// "Yes, it is fixed" closes it. "No, not fixed" opens it again, counts it, and starts the time to fix afresh.
export const answerComplaint = async ({ user, complaintId, fixed, note }) => {
  if (user.role !== 'TENANT') throw createError('Only the resident can answer this.', 403)
  const complaint = await findFor(user, complaintId, { doing: 'answer this complaint' })
  if (complaint.status !== 'RESOLVED') throw createError('This complaint is not waiting for your answer.', 409)
  const now = new Date()
  const saved = fixed
    ? await move(complaint, ['RESOLVED'], { status: 'CLOSED', closedAt: now }, eventBy(user, 'FIXED_YES', { text: note || null }))
    : await move(complaint, ['RESOLVED'], { status: complaint.assignedTo ? 'ASSIGNED' : 'OPEN', clockFrom: now, resolvedAt: null, resolvedBy: null }, eventBy(user, 'FIXED_NO', { text: note || null }), { $inc: { reopened: 1 } })
  await tell(saved, user, fixed ? 'Complaint closed' : 'Complaint opened again', fixed ? `${user.name} says "${complaint.title}" is fixed.` : `${user.name} says "${complaint.title}" is not fixed.${note ? ` ${note}` : ''}`)
  return withTiming(saved)
}
