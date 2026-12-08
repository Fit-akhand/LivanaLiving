// The picture a resident chooses for their own account. It never replaces the photo taken for their papers.
import Tenant from '../models/Tenant.js'
import { isPhoto } from '../utils/photoCheck.js'
import { createError } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

const own = async (user) => {
  const tenant = await Tenant.findOne({ user: user._id, organization: user.organization }).select('+profilePicture organization')
  if (!tenant) throw createError('No resident record is linked to your account.', 404)
  return tenant
}

// When it was last changed, so screens know whether there is one and fetch a new one after a change.
export const profilePictureInfo = async (user) => ({ updatedAt: (await own(user)).profilePicture?.uploadedAt || null })

export const findProfilePicture = async (user) => {
  const tenant = await own(user)
  if (!tenant.profilePicture?.storage) throw createError('You have not added a picture.', 404)
  return tenant.profilePicture
}

export const saveProfilePicture = async (user, file) => {
  const tenant = await own(user)
  if (!file) throw createError('Choose a picture.', 400)
  if (!isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP picture.', 400)

  const saved = await saveKycFile({ organization: tenant.organization, tenantId: tenant._id, buffer: file.buffer, mimeType: file.mimetype })
  const uploadedAt = new Date()
  // The one being replaced is read and swapped in one step, so no file is left behind.
  const before = await Tenant.findOneAndUpdate(
    { _id: tenant._id },
    { $set: { profilePicture: { ...saved, mimeType: file.mimetype, uploadedAt } } },
    { projection: { profilePicture: 1 }, returnDocument: 'before' }
  ).lean()
  if (before?.profilePicture?.storage) await deleteKycFile(before.profilePicture)
  return { updatedAt: uploadedAt }
}
