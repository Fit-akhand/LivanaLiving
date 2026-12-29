// An employee's photo and documents: private files, sent only after the access check.
import { isPhoto } from '../utils/photoCheck.js'
import { createError } from './access.js'
import { employeeFor, showEmployee } from './employeeService.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

export const MAX_DOCUMENTS = 15
const isPaper = (file) => (file.mimetype === 'application/pdf' ? file.buffer.toString('latin1', 0, 5) === '%PDF-' : isPhoto(file.buffer, file.mimetype))
const store = async (employee, file) => ({ ...(await saveKycFile({ organization: employee.organization, tenantId: `employee-${employee._id}`, buffer: file.buffer, mimeType: file.mimetype })), mimeType: file.mimetype, uploadedAt: new Date() })

export const savePhoto = async ({ user, employeeId, file }) => {
  const employee = await employeeFor(user, employeeId, 'attendance', '+photo')
  if (!file) throw createError('Choose a photo.', 400)
  if (!isPhoto(file.buffer, file.mimetype)) throw createError('Upload a JPG, PNG or WEBP photo.', 400)
  const old = employee.photo?.storage ? employee.photo.toObject() : null
  employee.photo = await store(employee, file)
  employee.photoAt = new Date()
  await employee.save()
  if (old) await deleteKycFile(old)
  return showEmployee(user, employee)
}

export const findPhoto = async ({ user, employeeId }) => {
  const employee = await employeeFor(user, employeeId, 'view', '+photo')
  if (!employee.photo?.storage) throw createError('No photo.', 404)
  return employee.photo.toObject()
}

export const addDocument = async ({ user, employeeId, kind, file }) => {
  const employee = await employeeFor(user, employeeId, 'attendance', '+documents.file')
  if (!file) throw createError('Choose a photo or PDF.', 400)
  if (!isPaper(file)) throw createError('Upload a JPG, PNG or WEBP photo, or a PDF.', 400)
  // A new one takes the place of the old one of its kind. "Other" papers are kept side by side.
  const old = kind === 'OTHER' ? [] : employee.documents.filter((d) => d.kind === kind)
  if (employee.documents.length - old.length >= MAX_DOCUMENTS) throw createError(`An employee can have ${MAX_DOCUMENTS} documents. Remove one first.`, 409)
  const saved = await store(employee, file)
  const gone = old.map((d) => d.file.toObject())
  for (const d of old) employee.documents.pull(d._id)
  employee.documents.push({ kind, file: saved, mimeType: file.mimetype, uploadedAt: new Date(), uploadedByName: user.name || null })
  await employee.save()
  await Promise.all(gone.map(deleteKycFile))
  return showEmployee(user, employee)
}

export const findDocument = async ({ user, employeeId, docId }) => {
  const employee = await employeeFor(user, employeeId, 'attendance', '+documents.file')
  const document = employee.documents.id(docId)
  if (!document) throw createError('Document not found.', 404)
  return document.file.toObject()
}

export const removeDocument = async ({ user, employeeId, docId }) => {
  const employee = await employeeFor(user, employeeId, 'attendance', '+documents.file')
  const document = employee.documents.id(docId)
  if (!document) throw createError('Document not found.', 404)
  const gone = document.file.toObject()
  employee.documents.pull(document._id)
  await employee.save()
  await deleteKycFile(gone)
  return showEmployee(user, employee)
}
