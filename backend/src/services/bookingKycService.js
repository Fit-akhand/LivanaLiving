import { ID_TYPES } from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { createError } from './access.js'
import { loadBooking } from './bookingService.js'
import { lastFour } from './kycService.js'
import { deleteKycFile, KYC_MAX_BYTES, KYC_MIME_TYPES, saveKycFile } from './kycStorage.js'

// ID details and photos taken while booking. They move to the resident's profile at move-in, so the
// agreement is already filled in. Anyone who may manage the booking may add them.

export const BOOKING_DOCUMENT_KINDS = ['PHOTO', 'ID_FRONT', 'ID_BACK', 'OTHER']
const DETAIL_FIELDS = ['fatherName', 'motherName', 'singleNameOk', 'dateOfBirth', 'permanentAddress', 'idType']

const load = async (user, id, { open = true } = {}) => {
  const booking = await loadBooking(user, id, PERMISSIONS.MANAGE_BOOKINGS)
  if (open && !['PENDING', 'CONFIRMED'].includes(booking.status)) {
    throw createError(booking.status === 'COMPLETED' ? 'This person has moved in. Change these on their tenant profile.' : 'This booking is closed.', 409)
  }
  return booking
}

export const bookingKycView = (kyc) => ({
  details: kyc?.details || {},
  documents: (kyc?.documents || []).map((d) => ({
    _id: d._id, kind: d.kind, mimeType: d.mimeType, bytes: d.bytes, originalName: d.originalName, uploadedAt: d.uploadedAt, uploadedVia: d.uploadedVia,
  })),
})

export const saveBookingDetails = async ({ user, id, data }) => {
  const booking = await load(user, id)
  for (const field of DETAIL_FIELDS) {
    if (data[field] === undefined) continue
    const value = typeof data[field] === 'string' ? data[field].trim() : data[field]
    booking.kyc.details[field] = value === '' ? null : value
  }
  if (data.idType && !ID_TYPES.includes(data.idType)) throw createError('Choose a valid ID type.', 400)
  if (data.idNumber) {
    const last = lastFour(data.idNumber)
    if (!last) throw createError('Enter at least the last 4 characters of the ID number.', 400)
    booking.kyc.details.idLast4 = last
  }
  await booking.save()
  return bookingKycView(booking.toObject().kyc)
}

export const addBookingDocument = async ({ user, id, kind, file }) => {
  const booking = await load(user, id)
  if (!BOOKING_DOCUMENT_KINDS.includes(kind)) throw createError('Choose what this file is.', 400)
  if (!file) throw createError('Choose a file to upload.', 400)
  if (!KYC_MIME_TYPES.includes(file.mimetype)) throw createError('Only JPG, PNG, WEBP images and PDF files are allowed.', 400)
  if (file.size > KYC_MAX_BYTES) throw createError('The file is larger than 4 MB. Take a smaller photo or compress the PDF.', 400)
  if (kind === 'PHOTO' && file.mimetype === 'application/pdf') throw createError('The photo must be an image, not a PDF.', 400)
  if (kind === 'OTHER' && booking.kyc.documents.filter((d) => d.kind === 'OTHER').length >= 3) throw createError('You can keep up to 3 extra files. Remove one first.', 400)

  const stored = await saveKycFile({ organization: booking.organization, tenantId: booking._id, buffer: file.buffer, mimeType: file.mimetype })
  // One file per kind (except "other"): a new one replaces the old one.
  const replaced = kind === 'OTHER' ? [] : booking.kyc.documents.filter((d) => d.kind === kind)
  booking.kyc.documents = booking.kyc.documents.filter((d) => !replaced.includes(d))
  booking.kyc.documents.push({ kind, ...stored, mimeType: file.mimetype, originalName: String(file.originalname || '').slice(0, 200), uploadedBy: user._id, uploadedVia: 'STAFF' })
  await booking.save()
  await Promise.all(replaced.map((d) => deleteKycFile(d)))
  return bookingKycView(booking.toObject().kyc)
}

export const findBookingDocument = async ({ user, id, docId }) => {
  const booking = await load(user, id, { open: false })
  const doc = booking.kyc.documents.id(docId)
  if (!doc) throw createError('File not found.', 404)
  return doc
}

export const removeBookingDocument = async ({ user, id, docId }) => {
  const booking = await load(user, id)
  const doc = booking.kyc.documents.id(docId)
  if (!doc) throw createError('File not found.', 404)
  booking.kyc.documents.pull(doc._id)
  await booking.save()
  await deleteKycFile(doc)
  return bookingKycView(booking.toObject().kyc)
}
