// The list of what is in the room: made by the team, agreed by the resident, and never changed after that.
import Deposit from '../models/Deposit.js'
import RoomList from '../models/RoomList.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { isPhoto } from '../utils/photoCheck.js'
import { checkResidentAccess, createError, notifyStaff, notifyTenantInApp } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

export const ROOM_ITEMS = ['Bed', 'Mattress', 'Almirah', 'Fan', 'Light', 'Table', 'Chair', 'Room key']
const NAMES = { IN: 'Room list at move-in', OUT: 'Room list at leaving' }

const load = async (user, tenantId, permission) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Tenant not found.', 404)
  await checkResidentAccess({ user, tenantId, propertyId: tenant.property, permission })
  return tenant
}

const itemView = ({ photo, ...item }) => ({ ...item, hasPhoto: Boolean(photo?.storage) })
const view = (list) => (list ? { ...list, items: list.items.map(itemView), total: chargesOf(list).reduce((sum, c) => sum + c.amount, 0) } : null)

// What the settlement takes for this list, one line for each damaged thing.
export const chargesOf = (list) =>
  (list?.kind === 'OUT' ? list.items : []).filter((i) => i.charge > 0 && !i.own).map((i) => ({ reason: `Room: ${i.name} ${i.condition.toLowerCase()}`, amount: i.charge }))

export const leavingList = (tenantId, session = null) => RoomList.findOne({ tenant: tenantId, kind: 'OUT' }).session(session).lean()

// Why this list cannot be changed now, or null.
const closed = async (tenant, kind) => {
  if (kind === 'IN') return tenant.status === 'LEFT' ? 'This resident has moved out.' : null
  if (!['NOTICE_PERIOD', 'LEFT'].includes(tenant.status)) return 'The leaving list can be made after notice is given.'
  if (await Deposit.exists({ tenant: tenant._id, status: 'SETTLED' })) return 'The security is already settled.'
  return null
}

export const getRoomLists = async ({ user, tenantId }) => {
  const tenant = await load(user, tenantId, PERMISSIONS.VIEW_TENANTS)
  const lists = await RoomList.find({ tenant: tenantId }).lean()
  const byKind = Object.fromEntries(lists.map((l) => [l.kind, l]))
  const start = (source) => (source ? source.items.map(({ name, count, own }) => ({ name, count, own })) : ROOM_ITEMS.map((name) => ({ name, count: 1, own: false })))
    .map((i) => ({ ...i, condition: 'GOOD', note: '', charge: 0 }))
  return {
    tenant: { _id: tenant._id, name: tenant.name, status: tenant.status },
    IN: { list: view(byKind.IN), start: start(null), closed: await closed(tenant, 'IN') },
    // Leaving begins from what was there at move-in.
    OUT: { list: view(byKind.OUT), start: start(byKind.IN), before: view(byKind.IN)?.items || [], closed: await closed(tenant, 'OUT') },
  }
}

export const saveRoomList = async ({ user, tenantId, kind, items, revision = 0, send = false }) => {
  const tenant = await load(user, tenantId, PERMISSIONS.EDIT_TENANTS)
  const problem = await closed(tenant, kind)
  if (problem) throw createError(problem, 409)

  const old = await RoomList.findOne({ tenant: tenantId, kind }).lean()
  if (old?.status === 'AGREED') throw createError('The resident has agreed to this list. It cannot be changed.', 409)
  const photos = new Map((old?.items || []).map((i) => [String(i._id), i.photo]))
  const rows = items.map(({ _id, ...item }) => ({
    ...(_id && photos.has(String(_id)) ? { _id, ...(photos.get(String(_id)) ? { photo: photos.get(String(_id)) } : {}) } : {}),
    ...item, charge: kind === 'OUT' && !item.own ? item.charge || 0 : 0,
  }))
  const set = { items: rows, status: send ? 'WAITING' : 'DRAFT', savedBy: user._id, savedByName: user.name, ...(send ? { residentNote: null, answeredAt: null, answeredVia: null } : {}) }
  const stale = 'This list has just been changed. Open it again.'

  let saved
  if (!old) {
    saved = await RoomList.create({ organization: user.organization, property: tenant.property, tenant: tenantId, kind, ...set }).catch((error) => {
      throw error.code === 11000 ? createError(stale, 409) : error
    })
    saved = saved.toObject()
  } else {
    saved = await RoomList.findOneAndUpdate({ _id: old._id, status: { $ne: 'AGREED' }, revision }, { $set: set, $inc: { revision: 1 } }, { returnDocument: 'after', runValidators: true }).lean()
    if (!saved) throw createError(stale, 409)
    const kept = new Set(saved.items.map((i) => String(i._id)))
    await Promise.all(old.items.filter((i) => i.photo?.storage && !kept.has(String(i._id))).map((i) => deleteKycFile(i.photo)))
  }
  if (send) {
    await notifyTenantInApp({ tenant, type: 'ROOM_LIST', title: NAMES[kind], message: 'Please check the list of things in your room and say if it is right.', data: { roomList: kind } })
  }
  return view(saved)
}

export const addRoomPhoto = async ({ user, tenantId, kind, itemId, file }) => {
  const tenant = await load(user, tenantId, PERMISSIONS.EDIT_TENANTS)
  const problem = await closed(tenant, kind)
  if (problem) throw createError(problem, 409)
  if (!file) throw createError('Choose a photo.', 400)
  if (!isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP photo.', 400)
  const list = await RoomList.findOne({ tenant: tenantId, kind, 'items._id': itemId }).lean()
  if (!list) throw createError('Save the list first.', 404)
  if (list.status === 'AGREED') throw createError('The resident has agreed to this list. It cannot be changed.', 409)

  const photo = { ...(await saveKycFile({ organization: user.organization, tenantId, buffer: file.buffer, mimeType: file.mimetype })), mimeType: file.mimetype }
  const saved = await RoomList.findOneAndUpdate(
    { _id: list._id, status: { $ne: 'AGREED' }, 'items._id': itemId }, { $set: { 'items.$.photo': photo }, $inc: { revision: 1 } }, { returnDocument: 'after', runValidators: true }
  ).lean()
  if (!saved) {
    await deleteKycFile(photo)
    throw createError('This list has just been changed. Open it again.', 409)
  }
  const old = list.items.find((i) => String(i._id) === String(itemId))?.photo
  if (old?.storage) await deleteKycFile(old)
  return view(saved)
}

const photoOf = (list, itemId) => {
  const photo = list?.items.find((i) => String(i._id) === String(itemId))?.photo
  if (!photo?.storage) throw createError('Photo not found.', 404)
  return photo
}

export const findRoomPhoto = async ({ user, tenantId, kind, itemId }) => {
  await load(user, tenantId, PERMISSIONS.VIEW_TENANTS)
  return photoOf(await RoomList.findOne({ tenant: tenantId, kind }).lean(), itemId)
}

/* ------------------------------------------------------- the resident's side */

const SHOWN = { status: { $ne: 'DRAFT' } }

export const residentRoomLists = async (tenant) =>
  (await RoomList.find({ tenant: tenant._id, ...SHOWN }).sort({ kind: 1 }).lean()).map(view)
    .map(({ kind, items, status, revision, residentNote, answeredAt, total }) => ({ kind, title: NAMES[kind], items, status, revision, residentNote, answeredAt, total }))

export const residentRoomPhoto = async (tenant, kind, itemId) => photoOf(await RoomList.findOne({ tenant: tenant._id, kind, ...SHOWN }).lean(), itemId)

export const answerRoomList = async (tenant, kind, { agree, note, revision }, via) => {
  if (!agree && !note) throw createError('Write what is not right.', 400)
  const saved = await RoomList.findOneAndUpdate(
    { tenant: tenant._id, kind, status: { $in: ['WAITING', 'WRONG'] }, revision },
    { $set: { status: agree ? 'AGREED' : 'WRONG', residentNote: agree ? null : note, answeredAt: new Date(), answeredVia: via } },
    { returnDocument: 'after' }
  ).lean()
  if (!saved) throw createError('This list has changed, or it is already agreed. Open it again.', 409)
  await notifyStaff({
    organization: tenant.organization, property: tenant.property?._id || tenant.property, type: 'ROOM_LIST', external: false,
    title: agree ? 'Room list agreed' : 'Room list is not right', message: agree ? `${tenant.name} agreed to the ${NAMES[kind].toLowerCase()}.` : `${tenant.name}: ${note}`,
    data: { tenantId: tenant._id, roomList: kind },
  })
  return { status: saved.status }
}
