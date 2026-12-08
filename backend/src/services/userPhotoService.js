// Everyone's own profile picture and name: owner, manager, staff and resident. The phone, e-mail and role are never
// changed here. A resident's picture is also kept on their resident record.
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import { isPhoto } from '../utils/photoCheck.js'
import { createError } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

const sameFile = (a, b) => Boolean(a && b) && ((a.fileId && String(a.fileId) === String(b.fileId)) || (a.publicId && a.publicId === b.publicId))

const mine = async (user) => {
  const doc = await User.findById(user._id).select('+profilePicture profilePictureAt role organization')
  if (!doc) throw createError('Account not found.', 404)
  const tenant = doc.role === 'TENANT' ? await Tenant.findOne({ user: doc._id }).select('+profilePicture organization') : null
  return { doc, tenant }
}

const current = ({ doc, tenant }) => (doc.profilePicture?.storage ? doc.profilePicture : tenant?.profilePicture?.storage ? tenant.profilePicture : null)

export const photoInfo = async (user) => {
  const own = await mine(user)
  const picture = current(own)
  return { updatedAt: picture ? picture.uploadedAt || own.doc.profilePictureAt || new Date(0) : null }
}

export const findPhoto = async (user) => {
  const picture = current(await mine(user))
  if (!picture) throw createError('You have not added a picture.', 404)
  return picture
}

export const savePhoto = async (user, file) => {
  const own = await mine(user)
  if (!file) throw createError('Choose a picture.', 400)
  if (!isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP picture.', 400)

  const saved = await saveKycFile({ organization: user.organization || own.doc.organization || 'none', tenantId: user._id, buffer: file.buffer, mimeType: file.mimetype })
  const uploadedAt = new Date()
  const picture = { ...saved, mimeType: file.mimetype, uploadedAt }
  const old = [own.doc.profilePicture, own.tenant?.profilePicture].filter((p) => p?.storage)

  await User.updateOne({ _id: own.doc._id }, { $set: { profilePicture: picture, profilePictureAt: uploadedAt } })
  if (own.tenant) await Tenant.updateOne({ _id: own.tenant._id }, { $set: { profilePicture: picture } })
  // Each earlier file goes once, even when the user and the resident record shared it.
  const gone = []
  for (const p of old) if (!gone.some((g) => sameFile(g, p))) gone.push(p)
  await Promise.all(gone.map((p) => deleteKycFile(typeof p.toObject === 'function' ? p.toObject() : p)))
  return { updatedAt: uploadedAt }
}

export const removePhoto = async (user) => {
  const own = await mine(user)
  const old = [own.doc.profilePicture, own.tenant?.profilePicture].filter((p) => p?.storage)
  await User.updateOne({ _id: own.doc._id }, { $unset: { profilePicture: 1 }, $set: { profilePictureAt: null } })
  if (own.tenant) await Tenant.updateOne({ _id: own.tenant._id }, { $unset: { profilePicture: 1 } })
  const gone = []
  for (const p of old) if (!gone.some((g) => sameFile(g, p))) gone.push(p)
  await Promise.all(gone.map((p) => deleteKycFile(typeof p.toObject === 'function' ? p.toObject() : p)))
  return { updatedAt: null }
}

// Only the name can be changed. A resident's name is kept the same on their resident record.
export const updateMyName = async (user, name) => {
  const clean = String(name || '').trim().replace(/\s+/g, ' ')
  if (clean.length < 2 || clean.length > 100) throw createError('Enter your name (2 to 100 letters).', 400)
  const doc = await User.findByIdAndUpdate(user._id, { $set: { name: clean } }, { returnDocument: 'after' })
  if (doc.role === 'TENANT') await Tenant.updateMany({ user: doc._id }, { $set: { name: clean } })
  return { id: doc._id, name: doc.name, phone: doc.phone, email: doc.email, role: doc.role }
}
