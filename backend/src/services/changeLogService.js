import ChangeLog from '../models/ChangeLog.js'
import { createError, isOwner } from './access.js'

// What changed between two versions of a record, for the named fields only.
export const diffFields = (before, after, names) =>
  names
    .filter((name) => String(before?.[name] ?? '') !== String(after?.[name] ?? ''))
    .map((field) => ({ field, from: before?.[field] ?? null, to: after?.[field] ?? null }))

// Writing the log must never stop the change itself, so a failure is only reported.
export const recordChange = async ({ user, area, action, subject = null, property = null, room = null, fields = [] }) => {
  try {
    return await ChangeLog.create({
      organization: user.organization, property, room: room ? String(room) : null, area, action, subject, fields,
      by: user._id, byName: user.name || '',
    })
  } catch (error) {
    console.error('[change log] could not write:', error.message)
    return null
  }
}

// The filters on the owner's page. Each one covers one or more stored areas; "Everything" is no filter.
export const CHANGE_FILTERS = {
  RESIDENTS: ['TENANT', 'ROOM'],
  RENT: ['RENT', 'SECURITY'],
  PRICES: ['PRICE'],
  PAYMENT_DETAILS: ['PAYMENT_DETAILS'],
  ACCESS: ['ACCESS'],
  SALARY: ['SALARY'],
}

// Only the owner reads the change log.
export const listChanges = async ({ user, area, propertyId, limit = 100 }) => {
  if (!isOwner(user)) throw createError('Only the owner can see the change log.', 403)
  const areas = CHANGE_FILTERS[area] || (area ? [area] : null)
  const filter = { organization: user.organization, ...(areas ? { area: { $in: areas } } : {}), ...(propertyId ? { property: propertyId } : {}) }
  const changes = await ChangeLog.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).populate('property', 'name').lean()
  return { changes }
}
