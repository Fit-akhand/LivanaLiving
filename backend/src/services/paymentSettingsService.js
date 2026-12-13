import PaymentSettings from '../models/PaymentSettings.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import PaymentSettingsChange from '../models/PaymentSettingsChange.js'
import { BANK_LABELS, missingBankFields, settingsChanges } from '../utils/bankRules.js'
import { createError as httpError, isOwner } from './access.js'
import { recordChange } from './changeLogService.js'

// --------------------------------------------------
// PROPERTY ACCESS
// --------------------------------------------------

const checkPropertyAccess = async ({
  user,
  propertyId,
  permission = null,
}) => {
  if (!user.organization) {
    const error = new Error(
      'User is not associated with an organization.'
    )

    error.statusCode = 400
    throw error
  }

  const property = await Property.findOne({
    _id: propertyId,
    organization: user.organization,
  })

  if (!property) {
    const error = new Error(
      'Property not found.'
    )

    error.statusCode = 404
    throw error
  }

  // Business Owner has access to
  // every property in organization.
  if (
    user.role === 'BUSINESS_OWNER'
  ) {
    return property
  }

  // Property Manager requires
  // active assignment.
  if (
    user.role === 'PROPERTY_MANAGER'
  ) {
    const assignment =
      await PropertyManagerAssignment.findOne({
        manager: user._id,
        property: property._id,
        status: 'ACTIVE',
      })

    if (!assignment) {
      const error = new Error(
        'You are not assigned to this property.'
      )

      error.statusCode = 403
      throw error
    }

    if (permission) {
      const requiredPermissions =
        Array.isArray(permission)
          ? permission
          : [permission]

      const hasPermission =
        requiredPermissions.some(
          (required) =>
            assignment.permissions.includes(
              required
            )
        )

      if (!hasPermission) {
        const error = new Error(
          'You do not have permission to perform this action.'
        )

        error.statusCode = 403
        throw error
      }
    }

    return property
  }

  const error = new Error(
    'You are not authorized to access this property.'
  )

  error.statusCode = 403
  throw error
}

// --------------------------------------------------
// GET PAYMENT SETTINGS
// --------------------------------------------------

export const getPaymentSettings = async ({
  user,
  propertyId,
}) => {
  await checkPropertyAccess({
  user,
  propertyId,
  permission:
    PERMISSIONS.VIEW_PAYMENT_SETTINGS,
})

  const paymentSettings =
    await PaymentSettings.findOne({
      property: propertyId,
      organization: user.organization,
    }).select('+qrImageData').populate(
      'property',
      'name type city state address pincode status'
    )

  if (!paymentSettings) {
    const error = new Error(
      'Payment settings not configured for this property.'
    )

    error.statusCode = 404
    throw error
  }

  return paymentSettings
}

// --------------------------------------------------
// CHANGES (owner only)
// --------------------------------------------------

// Where the money goes is decided by the owner alone.
const requireOwner = async (user, propertyId) => {
  if (!isOwner(user)) throw httpError('Only the owner can change payment details.', 403)
  await checkPropertyAccess({ user, propertyId })
}

const EDITABLE = Object.keys(BANK_LABELS)

// Nothing typed here may reach a log. An unexpected database error is replaced by a plain one, because
// its details can contain the values being saved.
const withoutValues = async (work) => {
  try {
    return await work()
  } catch (error) {
    if (error.statusCode) throw error
    console.error(`[payment-settings] could not save (${error.name || 'Error'}${error.code ? ` ${error.code}` : ''})`)
    const plain = httpError('Payment settings could not be saved. Please try again.', 503)
    throw plain
  }
}

const nextValues = (current, data) => {
  const next = Object.fromEntries(EDITABLE.map((field) => [field, current?.[field] ?? null]))
  if (!current) {
    next.paymentInstructions = 'Pay the company directly, then enter the transaction reference.'
    next.isEnabled = true
  }
  for (const field of EDITABLE) if (data[field] !== undefined) next[field] = data[field]
  const missing = missingBankFields(next)
  if (missing.length) throw httpError(`Fill in all the bank details, or leave all four empty. Missing: ${missing.map((f) => BANK_LABELS[f]).join(', ')}.`, 400)
  return next
}

const saveOne = async (user, propertyId, current, next) => {
  const changes = settingsChanges(current, next)
  const settings = await PaymentSettings.findOneAndUpdate(
    { organization: user.organization, property: propertyId },
    { $set: next },
    { upsert: true, returnDocument: 'after', runValidators: true }
  )
  if (changes.length) {
    await PaymentSettingsChange.create({ organization: user.organization, property: propertyId, changedBy: user._id, changedByName: user.name, changes })
    // Only the names of what changed: account numbers and UPI IDs never go into the change log.
    const property = await Property.findById(propertyId).select('name').lean()
    await recordChange({ user, area: 'PAYMENT_DETAILS', property: propertyId, action: `Payment details changed${property?.name ? ` for ${property.name}` : ''}: ${changes.map((c) => c.label).join(', ')}.` })
  }
  return settings
}

// Saves one property and, when asked, copies the same UPI and bank details to all the others.
const save = async (user, propertyId, current, data) => {
  const next = nextValues(current?.toObject(), data)
  const settings = await saveOne(user, propertyId, current?.toObject(), next)
  if (data.applyToAll) {
    const others = await Property.find({ organization: user.organization, status: 'ACTIVE', _id: { $ne: propertyId } }).select('_id').lean()
    for (const other of others) {
      const existing = await PaymentSettings.findOne({ organization: user.organization, property: other._id }).select('+qrImageData').lean()
      await saveOne(user, other._id, existing, next)
    }
  }
  return settings
}

// The uploaded QR picture is included, so saving other fields never loses it.
const find = (user, propertyId) => PaymentSettings.findOne({ property: propertyId, organization: user.organization }).select('+qrImageData')

const findExisting = async (user, propertyId) => {
  const settings = await find(user, propertyId)
  if (!settings) throw httpError('Payment settings not configured for this property.', 404)
  return settings
}

export const createPaymentSettings = async ({ user, propertyId, settingsData }) => {
  await requireOwner(user, propertyId)
  return withoutValues(async () => {
    if (await find(user, propertyId)) throw httpError('Payment settings already exist for this property.', 409)
    return save(user, propertyId, null, settingsData)
  })
}

export const updatePaymentSettings = async ({ user, propertyId, settingsData }) => {
  await requireOwner(user, propertyId)
  return withoutValues(async () => save(user, propertyId, await findExisting(user, propertyId), settingsData))
}

const setEnabled = async (user, propertyId, isEnabled) => {
  await requireOwner(user, propertyId)
  return withoutValues(async () => save(user, propertyId, await findExisting(user, propertyId), { isEnabled }))
}

export const enablePaymentSettings = ({ user, propertyId }) => setEnabled(user, propertyId, true)
export const disablePaymentSettings = ({ user, propertyId }) => setEnabled(user, propertyId, false)

export const getPaymentSettingsHistory = async ({ user, propertyId }) => {
  await requireOwner(user, propertyId)
  return PaymentSettingsChange.find({ organization: user.organization, property: propertyId }).sort({ createdAt: -1 }).limit(50).lean()
}
