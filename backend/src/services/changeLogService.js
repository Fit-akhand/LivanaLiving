import ChangeLog from '../models/ChangeLog.js'
import { createError, isOwner } from './access.js'

// What changed between two versions of a record, for the named fields only.
export const diffFields = (before, after, names) =>
  names
    .filter((name) => String(before?.[name] ?? '') !== String(after?.[name] ?? ''))
    .map((field) => ({ field, from: before?.[field] ?? null, to: after?.[field] ?? null }))

// Writing the log must never stop the change itself, so a failure is only reported.
export const recordChange = async ({ user, area, action, subject = null, property = null, fields = [] }) => {
  if (!fields.length && area !== 'OTHER') return null
  try {
    return await ChangeLog.create({
      organization: user.organization, property, area, action, subject, fields,
      by: user._id, byName: user.name || '',
    })
  } catch (error) {
    console.error('[change log] could not write:', error.message)
    return null
  }
}

export const listChanges = async ({ user, area, propertyId, limit = 100 }) => {
  if (!isOwner(user)) throw createError('Only the owner can see the change log.', 403)
  const filter = { organization: user.organization, ...(area ? { area } : {}), ...(propertyId ? { property: propertyId } : {}) }
  const changes = await ChangeLog.find(filter).sort({ createdAt: -1 }).limit(limit).populate('property', 'name').lean()
  return { changes }
}
