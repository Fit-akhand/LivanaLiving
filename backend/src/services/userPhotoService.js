// Everyone's own profile picture and name: owner, manager, staff and resident. The phone, e-mail and role are never
// changed here. A resident's picture is also kept on their resident record.
import Employee from '../models/Employee.js'
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import { isPhoto } from '../utils/photoCheck.js'
import { createError } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

const sameFile = (a, b) => Boolean(a && b) && ((a.fileId && String(a.fileId) === String(b.fileId)) || (a.publicId && a.publicId === b.publicId))

const mine = async (user) => {
  const doc = await User.findById(user._id).select('+profilePicture profilePictureAt role organization')
  if (!doc) throw createError('Account not found.', 404)
  const tenant = doc.role === 'TENANT' ? await Tenant.findOne({ user: doc._id }).select('+profilePicture organization kyc.documents') : null
  return { doc, tenant }
}

// The live photo taken at booking or move-in stays with the resident's papers. It shows as the profile picture until
// the resident adds their own, and it is never deleted by changing or removing the profile picture.
const livePhoto = (tenant) => [...(tenant?.kyc?.documents || [])].reverse().find((d) => d.kind === 'PHOTO' && d.mimeType?.startsWith('image/') && d.storage) || null

const current = ({ doc, tenant }) =>
  doc.profilePicture?.storage ? doc.profilePicture
    : tenant?.profilePicture?.storage ? tenant.profilePicture
      : livePhoto(tenant)

// The earlier profile pictures that may be deleted. A file that is also one of the resident's papers is never one of them.
const ownFiles = (own) =>
  [own.doc.profilePicture, own.tenant?.profilePicture]
    .filter((p) => p?.storage)
    .filter((p) => !(own.tenant?.kyc?.documents || []).some((d) => sameFile(d, p)))

export const photoInfo = async (user) => {
  const own = await mine(user)
  const picture = current(own)
  const ownPicture = Boolean(own.doc.profilePicture?.storage || own.tenant?.profilePicture?.storage)
  // The photo taken at booking stands in while the resident has no picture of their own.
  const isLivePhoto = Boolean(picture) && !ownPicture
  return { updatedAt: picture ? picture.uploadedAt || own.doc.profilePictureAt || new Date(0) : null, own: ownPicture, isLivePhoto }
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
  const old = ownFiles(own)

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
  const old = ownFiles(own)
  await User.updateOne({ _id: own.doc._id }, { $unset: { profilePicture: 1 }, $set: { profilePictureAt: null } })
  if (own.tenant) await Tenant.updateOne({ _id: own.tenant._id }, { $unset: { profilePicture: 1 } })
  const gone = []
  for (const p of old) if (!gone.some((g) => sameFile(g, p))) gone.push(p)
  await Promise.all(gone.map((p) => deleteKycFile(typeof p.toObject === 'function' ? p.toObject() : p)))
  return { updatedAt: null }
}

// Update own profile details (name, email, mobile number). Role and organization are never changed here.
// A resident's details are synced onto their linked Tenant record so directory and sign-in stay consistent.
export const updateMyProfile = async (user, { name, phone, email } = {}) => {
  const currentDoc = await User.findById(user._id)
  if (!currentDoc) throw createError('Account not found.', 404)

  // A resident's name and mobile number are written by the property team from their ID. There is no OTP, so a
  // number a resident types cannot be trusted: residents cannot change their own profile here at all.
  if (currentDoc.role === 'TENANT') {
    throw createError('Your name and mobile number are taken from your ID. Ask the property team to change them.', 403)
  }

  const setFields = {}
  const unsetFields = {}
  const tenantSet = {}
  const tenantUnset = {}

  if (name !== undefined) {
    const cleanName = String(name || '').trim().replace(/\s+/g, ' ')
    if (cleanName.length < 2 || cleanName.length > 100) {
      throw createError('Enter your name (2 to 100 letters).', 400)
    }
    setFields.name = cleanName
    tenantSet.name = cleanName
  }

  if (phone !== undefined) {
    const cleanPhone = String(phone || '').trim().replace(/[\s-]/g, '')
    if (!/^\+?[0-9]{10,15}$/.test(cleanPhone)) {
      throw createError('Enter a valid 10 to 15 digit mobile number.', 400)
    }
    if (cleanPhone !== currentDoc.phone) {
      const taken = await User.findOne({ phone: cleanPhone, _id: { $ne: currentDoc._id } }).select('_id')
      if (taken) throw createError('An account with this mobile number already exists.', 409)
      setFields.phone = cleanPhone
      tenantSet.phone = cleanPhone
    }
  }

  if (email !== undefined) {
    const cleanEmail = String(email || '').trim().toLowerCase()
    if (!cleanEmail) {
      if (currentDoc.role === 'BUSINESS_OWNER') {
        throw createError('The business owner account must keep an email address.', 400)
      }
      unsetFields.email = 1
      tenantUnset.email = 1
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw createError('Enter a valid email address.', 400)
      }
      if (cleanEmail !== (currentDoc.email || '')) {
        const taken = await User.findOne({ email: cleanEmail, _id: { $ne: currentDoc._id } }).select('_id')
        if (taken) throw createError('An account with this email address already exists.', 409)
        setFields.email = cleanEmail
        tenantSet.email = cleanEmail
      }
    }
  }

  const updateOp = {
    ...(Object.keys(setFields).length ? { $set: setFields } : {}),
    ...(Object.keys(unsetFields).length ? { $unset: unsetFields } : {}),
  }

  const doc = Object.keys(updateOp).length
    ? await User.findByIdAndUpdate(currentDoc._id, updateOp, { returnDocument: 'after' })
    : currentDoc

  // A manager's employee record carries the same name and number.
  if (doc.role === 'PROPERTY_MANAGER' && (setFields.name || setFields.phone)) {
    await Employee.updateOne({ user: doc._id }, { $set: { ...(setFields.name ? { name: setFields.name } : {}), ...(setFields.phone ? { phone: setFields.phone } : {}) } })
  }

  if (doc.role === 'TENANT') {
    const tenantOp = {
      ...(Object.keys(tenantSet).length ? { $set: tenantSet } : {}),
      ...(Object.keys(tenantUnset).length ? { $unset: tenantUnset } : {}),
    }
    if (Object.keys(tenantOp).length) {
      await Tenant.updateMany({ user: doc._id }, tenantOp)
    }
  }

  return { id: doc._id, name: doc.name, phone: doc.phone, email: doc.email || null, role: doc.role }
}

export const updateMyName = async (user, name) => updateMyProfile(user, { name })
