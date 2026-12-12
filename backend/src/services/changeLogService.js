import ChangeLog from '../models/ChangeLog.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, createError, isOwner } from './access.js'

// What changed between two versions of a record, for the named fields only.
export const diffFields = (before, after, names) =>
  names
    .filter((name) => String(before?.[name] ?? '') !== String(after?.[name] ?? ''))
    .map((field) => ({ field, from: before?.[field] ?? null, to: after?.[field] ?? null }))

// Writing the log must never stop the change itself, so a failure is only reported.
export const recordChange = async ({ user, area, action, subject = null, property = null, fields = [] }) => {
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
  const filter = { organization: user.organization, ...(area ? { area } : {}) }
  if (isOwner(user)) {
    if (propertyId) filter.property = propertyId
  } else if (user.role === 'PROPERTY_MANAGER') {
    const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_TENANTS)).map(String)
    if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
    filter.property = propertyId || { $in: allowed }
  } else {
    throw createError('Only the owner and managers can see the change log.', 403)
  }
  const changes = await ChangeLog.find(filter).sort({ createdAt: -1 }).limit(limit).populate('property', 'name').lean()
  return { changes }
}
