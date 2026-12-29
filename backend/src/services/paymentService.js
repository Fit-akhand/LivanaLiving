import { assertMonthOpen } from '../models/monthLock.js'
import { todayInIndia } from '../utils/passRules.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import PaymentSettings from '../models/PaymentSettings.js'
import Allocation from '../models/Allocation.js'
import User from '../models/User.js'
import { notifyPaymentOutcome, notifyPaymentSubmitted } from './eventMessaging.js'
import { nextReceiptNumber } from './receiptNumber.js'
import { qrOf } from '../utils/bankRules.js'
import { useAdvances } from './advanceService.js'
import { saveOnce } from './saveOnce.js'
import { referenceUsedElsewhere } from './transactionReferences.js'
import {
  createNotification,
  createNotifications,
} from './notificationService.js'


import StaffAssignment from '../models/StaffAssignment.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'


const createError = (
  message,
  statusCode
) => {
  const error = new Error(message)
  
  error.statusCode =
  statusCode
  
  return error
}

// const notifyPropertyManagerPaymentReceived = async ({ payment }) => {
//   const managerAssignment = await PropertyManagerAssignment.findOne({
//     property: payment.property,
//     status: 'ACTIVE',
//   }).select('manager')

//   if (!managerAssignment?.manager) {
//     return null
//   }

//   const manager = await User.findOne({
//     _id: managerAssignment.manager,
//     organization: payment.organization,
//     role: 'PROPERTY_MANAGER',
//     status: 'ACTIVE',
//   }).select('_id')

//   if (!manager) {
//     return null
//   }

//   return createNotification({
//     recipient: manager._id,
//     organization: payment.organization,
//     property: payment.property,
//     type: 'PAYMENT_RECEIVED',
//     title: 'New Payment Received',
//     message: `A rent payment of ₹${payment.amount} has been submitted for verification.`,
//     data: {
//       paymentId: payment._id,
//       tenantId: payment.tenant,
//       rentDueId: payment.rentDue,
//       amount: payment.amount,
//       method: payment.method,
//       transactionReference: payment.transactionReference,
//       status: payment.status,
//     },
//     createdBy: payment.recordedBy,
//   })
// }

const notifyPropertyManagerPaymentReceived = async ({ payment }) => {
  console.log('🔔 PAYMENT_RECEIVED: finding manager...')
  console.log('Property:', payment.property)
  console.log('Organization:', payment.organization)

  const managerAssignments = await PropertyManagerAssignment.find({
    property: payment.property,
    status: 'ACTIVE',
  }).select('manager')

  const managerIds = managerAssignments
    .map((assignment) => assignment.manager)
    .filter(Boolean)

  if (!managerIds.length) {
    console.log('❌ No active managers found')
    return []
  }

  const managers = await User.find({
    _id: { $in: managerIds },
    organization: payment.organization,
    role: 'PROPERTY_MANAGER',
    status: 'ACTIVE',
  }).select('_id')

  if (!managers.length) {
    console.log('❌ No valid active managers found')
    return []
  }

  return createNotifications({
    recipients: managers.map((manager) => manager._id),
    organization: payment.organization,
    property: payment.property,
    type: 'PAYMENT_RECEIVED',
    title: 'New Payment Received',
    message: `A rent payment of ₹${payment.amount} has been submitted for verification.`,
    data: {
      paymentId: payment._id,
      tenantId: payment.tenant,
      rentDueId: payment.rentDue,
      amount: payment.amount,
      method: payment.method,
      transactionReference: payment.transactionReference,
      status: payment.status,
    },
    createdBy: payment.recordedBy,
  })
}

// --------------------------------------------------
// CHECK PAYMENT ACCESS
// --------------------------------------------------

const checkPaymentAccess = async ({
  user,
  propertyId,
  permission,
}) => {
  if (!user.organization) {
    const error = new Error(
      'User is not associated with an organization.'
    )

    error.statusCode = 400
    throw error
  }

  // BUSINESS OWNER
  if (user.role === 'BUSINESS_OWNER') {
    return true
  }

  // PROPERTY MANAGER
  if (user.role === 'PROPERTY_MANAGER') {
    const assignment =
      await PropertyManagerAssignment.findOne({
        manager: user._id,
        property: propertyId,
        status: 'ACTIVE',
      })

    if (!assignment) {
      const error = new Error(
        'You are not assigned to this property.'
      )

      error.statusCode = 403
      throw error
    }

    if (
      permission &&
      !assignment.permissions.includes(permission)
    ) {
      const error = new Error(
        'You do not have permission to perform this action.'
      )

      error.statusCode = 403
      throw error
    }

    return true
  }

  // STAFF
  if (user.role === 'STAFF') {
    const assignment =
      await StaffAssignment.findOne({
        staff: user._id,
        property: propertyId,
        status: 'ACTIVE',
      })

    if (!assignment) {
      throw createError(
        'You are not assigned to this property.',
        403
      )
    }

    if (
      permission &&
      !assignment.permissions.includes(permission)
    ) {
      throw createError(
        'You do not have permission to perform this action.',
        403
      )
    }

    return true
  }

  // OTHER ROLES
  const error = new Error(
    'You are not authorized to access payments.'
  )

  error.statusCode = 403
  throw error
}

// --------------------------------------------------
// CHECK PAYMENT VERIFICATION ACCESS
// --------------------------------------------------

// --------------------------------------------------
// CHECK PAYMENT VERIFICATION ACCESS
// --------------------------------------------------

// --------------------------------------------------
// CHECK PAYMENT VERIFICATION ACCESS
// --------------------------------------------------

const checkPaymentVerificationAccess = async ({
  user,
  propertyId,
  permission,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  // BUSINESS OWNER
  if (user.role === 'BUSINESS_OWNER') {
    return
  }

  // PROPERTY MANAGER
  if (user.role === 'PROPERTY_MANAGER') {
    const assignment =
      await PropertyManagerAssignment.findOne({
        manager: user._id,
        property: propertyId,
        status: 'ACTIVE',
      })

    if (!assignment) {
      throw createError(
        'You are not assigned to this property.',
        403
      )
    }

    if (
      permission &&
      !assignment.permissions.includes(
        permission
      )
    ) {
      throw createError(
        'You do not have permission to perform this action.',
        403
      )
    }

    return
  }

  // TENANT / STAFF / OTHER ROLES
  throw createError(
    'Only business owners and property managers can verify or reject payments.',
    403
  )
}

// --------------------------------------------------
// CREATE PAYMENT
// --------------------------------------------------

// Records one payment inside the caller's transaction.
export const createPaymentIn = async (session, {
  user,
  paymentData,
}) => {
  if (!user.organization) {
    const error = new Error(
      'User is not associated with an organization.'
    )

    error.statusCode = 400
    throw error
  }

  const rentDue = await RentDue.findOne({
    _id: paymentData.rentDueId,
    organization: user.organization,
  }).session(session)

  if (!rentDue) {
    const error = new Error(
      'Rent due not found.'
    )

    error.statusCode = 404
    throw error
  }

  // Check property access + COLLECT_RENT
  await checkPaymentAccess({
    user,
    propertyId: rentDue.property,
    permission: PERMISSIONS.COLLECT_RENT,
  })

  // Cannot pay an already fully paid due.
  if (rentDue.status === 'PAID') {
    const error = new Error(
      'This rent due has already been fully paid.'
    )

    error.statusCode = 409
    throw error
  }

  const remainingAmount =
    rentDue.amount - rentDue.paidAmount

  if (remainingAmount <= 0) {
    const error = new Error(
      'No remaining amount is due.'
    )

    error.statusCode = 409
    throw error
  }

  if (paymentData.amount > remainingAmount) {
    const error = new Error(
      `Payment amount cannot exceed the remaining due amount of ₹${remainingAmount}.`
    )

    error.statusCode = 400
    throw error
  }

  const reference = paymentData.transactionReference?.trim()
  if (
    paymentData.method === 'UPI' &&
    reference &&
    (await referenceUsedElsewhere({ organization: rentDue.organization, reference, tenantId: rentDue.tenant }))
  ) {
    throw createError('A payment with this transaction reference already exists.', 409)
  }

  const [payment] = await Payment.create([{
    organization: rentDue.organization,
    property: rentDue.property,
    tenant: rentDue.tenant,
    rentDue: rentDue._id,
    amount: paymentData.amount,
    method: paymentData.method,
    transactionReference:
      paymentData.transactionReference || null,
    paymentDate: paymentData.paymentDate,
    notes: paymentData.notes || null,
    recordedBy: user._id,
    status: 'PENDING',
  }], { session })

  return payment
}

// Saved once for one form (see saveOnce). With `verify`, the payment is recorded and verified together.
export const createPayment = async ({ user, paymentData, key = null }) => {
  const { verify = false, ...data } = paymentData
  const { result, repeated } = await saveOnce({
    user, key, action: 'PAYMENT', payload: paymentData,
    work: async (session) => {
      const payment = await createPaymentIn(session, { user, paymentData: data })
      return verify ? verifyPaymentIn(session, { user, paymentId: payment._id }) : payment
    },
  })
  if (verify && !repeated) await notifyPaymentOutcome(result, 'VERIFIED')
  return result
}

const createPaymentReceivedNotifications = async ({
  payment,
}) => {
  const managerAssignments =
    await PropertyManagerAssignment.find({
      property: payment.property,
      status: 'ACTIVE',
    }).select('manager')

  const managerIds =
    managerAssignments.map(
      (assignment) => assignment.manager
    )

  const businessOwners =
    await User.find({
      organization: payment.organization,
      role: 'BUSINESS_OWNER',
      isSupport: { $ne: true },
      status: 'ACTIVE',
    }).select('_id')

  const recipients = [
    ...managerIds,
    ...businessOwners.map(
      (owner) => owner._id
    ),
  ]

  if (!recipients.length) {
    return []
  }

  return createNotifications({
    recipients,

    organization:
      payment.organization,

    property:
      payment.property,

    type:
      'PAYMENT_RECEIVED',

    title:
      'New Payment Received',

    message:
      `A rent payment of ₹${payment.amount} has been submitted.`,

    data: {
      paymentId:
        payment._id,

      tenantId:
        payment.tenant,

      rentDueId:
        payment.rentDue,

      amount:
        payment.amount,

      method:
        payment.method,

      transactionReference:
        payment.transactionReference,

      status:
        payment.status,
    },

    createdBy:
      payment.recordedBy,
  })
}

// --------------------------------------------------
// CREATE PAYMENT - TENANT
// --------------------------------------------------

export const createTenantPayment = async ({
  user,
  paymentData,
  key = null,
}) => {
  // ------------------------------------------------
  // USER VALIDATION
  // ------------------------------------------------

  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  if (user.role !== 'TENANT') {
    throw createError(
      'Only tenants can submit rent payments.',
      403
    )
  }

  // ------------------------------------------------
  // FIND TENANT PROFILE
  // ------------------------------------------------

  const tenant =
    await Tenant.findOne({
      user: user._id,
      organization: user.organization,
    })

  if (!tenant) {
    throw createError(
      'Tenant profile not found.',
      404
    )
  }

  // ------------------------------------------------
  // FIND RENT DUE
  // ------------------------------------------------

  const rentDue =
    await RentDue.findOne({
      _id: paymentData.rentDueId,
      organization: user.organization,
      tenant: tenant._id,
    })

  if (!rentDue) {
    throw createError(
      'Rent due not found for this tenant.',
      404
    )
  }

  // ------------------------------------------------
  // RENT DUE STATUS
  // ------------------------------------------------

  if (rentDue.status === 'PAID') {
    throw createError(
      'This rent due has already been fully paid.',
      409
    )
  }

  // ------------------------------------------------
  // REMAINING AMOUNT
  // ------------------------------------------------

  const remainingAmount =
    rentDue.amount -
    rentDue.paidAmount

  if (remainingAmount <= 0) {
    throw createError(
      'No remaining amount is due.',
      409
    )
  }

  if (
    paymentData.amount >
    remainingAmount
  ) {
    throw createError(
      `Payment amount cannot exceed the remaining due amount of ₹${remainingAmount}.`,
      400
    )
  }

  // ------------------------------------------------
  // PAYMENT METHOD
  // ------------------------------------------------

  if (
    !['UPI', 'ONLINE'].includes(paymentData.method)
  ) {
    throw createError(
      'Residents can report only UPI or bank transfer payments.',
      400
    )
  }

  // ------------------------------------------------
  // PAYMENT SETTINGS
  // ------------------------------------------------

  const paymentSettings =
    await PaymentSettings.findOne({
      organization:
        user.organization,

      property:
        rentDue.property,

      isEnabled: true,
    })

  if (!paymentSettings) {
    throw createError(
      'Online payment is currently unavailable for this property.',
      400
    )
  }

  // ------------------------------------------------
  // DUPLICATE UTR CHECK
  // ------------------------------------------------

  if (await referenceUsedElsewhere({ organization: user.organization, reference: paymentData.transactionReference, tenantId: tenant._id })) {
    throw createError(
      'A payment with this transaction reference already exists.',
      409
    )
  }

  // ------------------------------------------------
  // CREATE PAYMENT
  // ------------------------------------------------

  await assertMonthOpen({ property: rentDue.property, day: todayInIndia(new Date(paymentData.paymentDate)) }, {
    message: () => 'The accounts of that month are closed. Please give the payment to your manager.',
  })

  const { result: payment, repeated } = await saveOnce({
    user, key, action: 'TENANT_PAYMENT', payload: paymentData,
    work: async (session) => (await Payment.create([{
    organization:
      rentDue.organization,

    property:
      rentDue.property,

    tenant:
      tenant._id,

    rentDue:
      rentDue._id,

    amount:
      paymentData.amount,

    // ONLINE is a bank transfer.
    method:
      paymentData.method,

    transactionReference:
      paymentData.transactionReference,

    paymentDate:
      paymentData.paymentDate,

    notes:
      paymentData.notes || null,

    recordedBy:
      user._id,

    status:
      'PENDING',

    verifiedBy:
      null,

    verifiedAt:
      null,
  }], { session }))[0],
  })
  if (repeated) return payment

  try {
  await notifyPropertyManagerPaymentReceived({
    payment,
  })
} catch (error) {
  console.error(
    'Failed to create PAYMENT_RECEIVED notification:',
    error
  )
}

await notifyPaymentSubmitted(payment)

return payment
}

// --------------------------------------------------
// GET TENANT PAYMENT INFORMATION
// --------------------------------------------------

export const getTenantPaymentInformation = async ({
  user,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  // TENANT ONLY
  if (user.role !== 'TENANT') {
    throw createError(
      'Only tenants can access this payment information.',
      403
    )
  }

  // FIND TENANT PROFILE
  const tenant =
    await Tenant.findOne({
      user: user._id,
      organization: user.organization,
    }).populate(
      'property',
      'name type address city state pincode status'
    )

  if (!tenant) {
    throw createError(
      'Tenant profile not found.',
      404
    )
  }

  // GET ALL RENT DUES FOR THIS TENANT
  const dues =
    await RentDue.find({
      organization:
        user.organization,

      tenant:
        tenant._id,
    })
      .populate(
        'rentPlan',
        'monthlyRent dueDay'
      )
      .sort({
        dueDate: -1,
      })

  // GET ACTIVE PAYMENT SETTINGS
  const paymentSettings =
    await PaymentSettings.findOne({
      organization:
        user.organization,

      property:
        tenant.property._id,

      isEnabled: true,
    }).select(
      '+qrImageData upiId accountName accountHolderName accountNumber ifsc bankName qrImageUrl paymentInstructions isEnabled'
    )

  return {
    tenant: {
      id: tenant._id,
      name: tenant.name,
      phone: tenant.phone,
      email: tenant.email,
      status: tenant.status,
    },

    property:
      tenant.property,

    dues,

    paymentSettings: paymentSettings
      ? { ...paymentSettings.toObject(), qrImageUrl: qrOf(paymentSettings), qrImageData: undefined }
      : null,
  }
}

// --------------------------------------------------
// GET PAYMENTS
// --------------------------------------------------

export const getPayments = async ({
  user,
  status,
  method,
  tenantId,
  rentDueId,
  propertyId,
}) => {
  if (!user.organization) {
    const error = new Error(
      'User is not associated with an organization.'
    )

    error.statusCode = 400
    throw error
  }

  const filter = {
    organization: user.organization,
  }

  // The property chosen at the top of the screen: only that one, and only if this person may see it.
  const within = (allowed) => {
    if (!propertyId) return { $in: allowed }
    return allowed.map(String).includes(String(propertyId)) ? propertyId : { $in: [] }
  }
  if (propertyId && user.role === 'BUSINESS_OWNER') filter.property = propertyId

  if (status) {
    filter.status = status
  }

  if (method) {
    filter.method = method
  }

  if (tenantId) {
    filter.tenant = tenantId
  }

  if (rentDueId) {
    filter.rentDue = rentDueId
  }

  // Owner can see organization payments.
  if (user.role === 'BUSINESS_OWNER') {
    return Payment.find(filter)
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'tenant',
        'name phone email status'
      )
      .populate(
        'rentDue',
        'billingMonth amount paidAmount status dueDate'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'verifiedBy',
        'name email role'
      )
      .sort({
        createdAt: -1,
      })
  }

  if (user.role === 'PROPERTY_MANAGER') {
    const assignments =
      await PropertyManagerAssignment.find({
        manager: user._id,
        status: 'ACTIVE',
        permissions: PERMISSIONS.VIEW_PAYMENTS,
      }).select('property')

    const propertyIds =
      assignments.map(
        (assignment) =>
          assignment.property
      )

    if (propertyIds.length === 0) {
      throw createError('You do not have permission to see payments.', 403)
    }

    filter.property = within(propertyIds)

    return Payment.find(filter)
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'tenant',
        'name phone email status'
      )
      .populate(
        'rentDue',
        'billingMonth amount paidAmount status dueDate'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'verifiedBy',
        'name email role'
      )
      .sort({
        createdAt: -1,
      })
  }

  if (user.role === 'STAFF') {
  const assignments =
    await StaffAssignment.find({
      staff: user._id,
      status: 'ACTIVE',
    }).select('property permissions')

  const viewableProperties =
    assignments
      .filter((assignment) =>
        assignment.permissions.includes(
          PERMISSIONS.VIEW_PAYMENTS
        )
      )
      .map((assignment) => assignment.property)

  if (viewableProperties.length === 0) {
    const error = new Error(
      'You are not authorized to view payments.'
    )

    error.statusCode = 403
    throw error
  }

  filter.property = within(viewableProperties)

  return Payment.find(filter)
    .populate(
      'property',
      'name type city state'
    )
    .populate(
      'tenant',
      'name phone email status'
    )
    .populate(
      'rentDue',
      'billingMonth amount paidAmount status dueDate'
    )
    .populate(
      'recordedBy',
      'name email role'
    )
    .populate(
      'verifiedBy',
      'name email role'
    )
    .sort({
      createdAt: -1,
    })
}

  const error = new Error(
    'You are not authorized to view payments.'
  )

  error.statusCode = 403
  throw error
}

// --------------------------------------------------
// GET PAYMENT BY ID
// --------------------------------------------------

export const getPaymentById = async ({
  user,
  paymentId,
}) => {
  if (!user.organization) {
    const error = new Error(
      'User is not associated with an organization.'
    )

    error.statusCode = 400
    throw error
  }

  const payment = await Payment.findOne({
    _id: paymentId,
    organization: user.organization,
  })
    .populate(
      'property',
      'name type city state'
    )
    .populate(
      'tenant',
      'name phone email status'
    )
    .populate(
      'rentDue',
      'billingMonth amount paidAmount status dueDate'
    )
    .populate(
      'recordedBy',
      'name email role'
    )
    .populate(
      'verifiedBy',
      'name email role'
    )

  if (!payment) {
    const error = new Error(
      'Payment not found.'
    )

    error.statusCode = 404
    throw error
  }

  await checkPaymentAccess({
    user,
    propertyId: payment.property._id,
    permission: PERMISSIONS.VIEW_PAYMENTS,
  })

  return payment
}

// --------------------------------------------------
// VERIFY PAYMENT
// --------------------------------------------------

// Verifies one payment inside the caller's transaction.
export const verifyPaymentIn = async (session, {
  user,
  paymentId,
}) => {
  // Confirming money is for the business alone, whichever screen asks.
  if (user.isSupport) throw createError('The maintenance login cannot approve or reject payments. Ask the owner.', 403)

  if (!user.organization) {
    const error = new Error(
      'User is not associated with an organization.'
    )

    error.statusCode = 400
    throw error
  }

    const payment =
      await Payment.findOne({
        _id: paymentId,
        organization: user.organization,
      }).session(session)

    if (!payment) {
      const error = new Error(
        'Payment not found.'
      )

      error.statusCode = 404
      throw error
    }

    await checkPaymentVerificationAccess({
      user,
      propertyId: payment.property,
      permission: PERMISSIONS.VERIFY_PAYMENTS,
    })

    if (payment.status === 'VERIFIED') {
      const error = new Error(
        'Payment has already been verified.'
      )

      error.statusCode = 409
      throw error
    }

    if (payment.status === 'REJECTED') {
      const error = new Error(
        'A rejected payment cannot be verified.'
      )

      error.statusCode = 400
      throw error
    }

    const rentDue =
      await RentDue.findOne({
        _id: payment.rentDue,
        organization: user.organization,
      }).session(session)

    if (!rentDue) {
      const error = new Error(
        'Rent due associated with this payment was not found.'
      )

      error.statusCode = 404
      throw error
    }

    const remainingAmount =
      rentDue.amount -
      rentDue.paidAmount

    if (payment.amount > remainingAmount) {
      const error = new Error(
        'This payment exceeds the remaining rent due amount.'
      )

      error.statusCode = 409
      throw error
    }

    // Mark payment verified.
    payment.status = 'VERIFIED'
    payment.verifiedBy = user._id
    payment.verifiedAt = new Date()
    payment.receiptNumber ??= await nextReceiptNumber(payment.organization, session)

    payment.rejectedBy = null
    payment.rejectedAt = null
    payment.rejectionReason = null

    await payment.save({
      session,
    })

    // Update rent due.
    rentDue.paidAmount +=
      payment.amount

    if (
      rentDue.paidAmount >=
      rentDue.amount
    ) {
      rentDue.paidAmount =
        rentDue.amount

      rentDue.status = 'PAID'
    } else if (
      rentDue.paidAmount > 0
    ) {
      rentDue.status = 'PARTIAL'
    } else {
      rentDue.status = 'PENDING'
    }

    await rentDue.save({
      session,
    })

    // Notify tenant that payment was verified.
try {
  await createNotification({
    recipient: payment.recordedBy,
    organization: payment.organization,
    property: payment.property,
    type: 'PAYMENT_VERIFIED',
    title: 'Payment Verified',
    message: `Your rent payment of ₹${payment.amount} has been verified successfully.`,
    data: {
      paymentId: payment._id,
      tenantId: payment.tenant,
      rentDueId: payment.rentDue,
      amount: payment.amount,
      method: payment.method,
      transactionReference:
        payment.transactionReference,
      status: payment.status,
    },
    createdBy: user._id,
    session,
  })
} catch (error) {
  console.error(
    'Failed to create PAYMENT_VERIFIED notification:',
    error
  )

  throw error
}

  return payment
}

export const verifyPayment = async ({ user, paymentId }) => {
  const { result: payment } = await saveOnce({
    user, action: 'VERIFY_PAYMENT',
    work: (session) => verifyPaymentIn(session, { user, paymentId }),
  })
  await notifyPaymentOutcome(payment, 'VERIFIED')
  return payment
}

// --------------------------------------------------
// REJECT PAYMENT
// --------------------------------------------------

export const rejectPayment = async ({
  user,
  paymentId,
  notes,
}) => {
  // Confirming money is for the business alone, whichever screen asks.
  if (user.isSupport) throw createError('The maintenance login cannot approve or reject payments. Ask the owner.', 403)

  if (!user.organization) {
    const error = new Error(
      'User is not associated with an organization.'
    )

    error.statusCode = 400
    throw error
  }

  const payment =
    await Payment.findOne({
      _id: paymentId,
      organization: user.organization,
    })

  if (!payment) {
    const error = new Error(
      'Payment not found.'
    )

    error.statusCode = 404
    throw error
  }

  await checkPaymentVerificationAccess({
    user,
    propertyId: payment.property,
    permission: PERMISSIONS.REJECT_PAYMENTS,
  })

  if (payment.status === 'VERIFIED') {
    const error = new Error(
      'A verified payment cannot be rejected.'
    )

    error.statusCode = 400
    throw error
  }

  if (payment.status === 'REJECTED') {
    const error = new Error(
      'Payment is already rejected.'
    )

    error.statusCode = 409
    throw error
  }

  payment.status = 'REJECTED'

  if (notes !== undefined) {
    payment.rejectionReason = notes
  }

  payment.rejectedBy = user._id
  payment.rejectedAt = new Date()

  payment.verifiedBy = null
  payment.verifiedAt = null

  // Only while it is still waiting, even if someone verified it a moment ago.
  const { rejectionReason, rejectedBy, rejectedAt } = payment
  const { matchedCount } = await Payment.updateOne(
    { _id: payment._id, status: 'PENDING' },
    { $set: { status: 'REJECTED', rejectionReason, rejectedBy, rejectedAt, verifiedBy: null, verifiedAt: null } }
  )
  if (!matchedCount) throw createError('This payment was just verified or rejected. Reload the page and check it.', 409)

  // The rent is open again, so an advance may pay it.
  await useAdvances(payment.organization, [payment.tenant])

try {
  await createNotification({
    recipient: payment.recordedBy,
    organization: payment.organization,
    property: payment.property,
    type: 'PAYMENT_REJECTED',
    title: 'Payment Rejected',
    message: `Your rent payment of ₹${payment.amount} was rejected.${payment.rejectionReason ? ` Reason: ${payment.rejectionReason}` : ''}`,
    data: {
      paymentId: payment._id,
      tenantId: payment.tenant,
      rentDueId: payment.rentDue,
      amount: payment.amount,
      method: payment.method,
      transactionReference:
        payment.transactionReference,
      status: payment.status,
      rejectionReason:
        payment.rejectionReason,
    },
    createdBy: user._id,
  })
} catch (error) {
  console.error(
    'Failed to create PAYMENT_REJECTED notification:',
    error
  )
}

await notifyPaymentOutcome(payment, 'REJECTED')

return payment
}

export const getTenantPaymentHistory = async ({
  user,
  tenantId,
  status,
  method,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  let targetTenantId = tenantId

  // --------------------------------------------------
  // TENANT ACCESS
  // --------------------------------------------------

  if (user.role === 'TENANT') {
    const tenant = await Tenant.findOne({
      user: user._id,
      organization: user.organization,
    }).select('_id name phone email status')

    if (!tenant) {
      throw createError(
        'Tenant account is not linked to a tenant.',
        400
      )
    }

    // Ignore any tenantId supplied by the tenant.
    // Always use the authenticated user's tenant.
    targetTenantId = tenant._id
  }

  // --------------------------------------------------
  // OWNER / MANAGER REQUIRE TENANT ID
  // --------------------------------------------------

  if (
    user.role !== 'TENANT' &&
    !targetTenantId
  ) {
    throw createError(
      'tenantId is required.',
      400
    )
  }

  // --------------------------------------------------
  // FIND TARGET TENANT
  // --------------------------------------------------

  const tenant = await Tenant.findOne({
    _id: targetTenantId,
    organization: user.organization,
  })

  if (!tenant) {
    throw createError(
      'Tenant not found.',
      404
    )
  }

  // --------------------------------------------------
  // PROPERTY MANAGER ACCESS
  // --------------------------------------------------

  if (user.role === 'PROPERTY_MANAGER') {
    const allocation =
      await Allocation.findOne({
        tenant: targetTenantId,
        status: 'ACTIVE',
      })

    if (!allocation) {
      throw createError(
        'Tenant does not have an active allocation.',
        400
      )
    }

    const assignment =
      await PropertyManagerAssignment.findOne({
        manager: user._id,
        property: allocation.property,
        status: 'ACTIVE',
      })

    if (!assignment) {
      throw createError(
        'You are not assigned to this tenant’s property.',
        403
      )
    }

    if (
      !assignment.permissions.includes(
        PERMISSIONS.VIEW_PAYMENTS
      )
    ) {
      throw createError(
        'You do not have permission to view payments.',
        403
      )
    }
  }

  // --------------------------------------------------
  // ROLE ACCESS
  // --------------------------------------------------

  if (
    ![
      'BUSINESS_OWNER',
      'PROPERTY_MANAGER',
      'TENANT',
    ].includes(user.role)
  ) {
    throw createError(
      'You are not authorized to view payment history.',
      403
    )
  }

  // --------------------------------------------------
  // PAYMENT FILTER
  // --------------------------------------------------

  const filter = {
    organization: user.organization,
    tenant: targetTenantId,
  }

  if (status) {
    filter.status = status
  }

  if (method) {
    filter.method = method
  }

  // --------------------------------------------------
  // GET PAYMENT HISTORY
  // --------------------------------------------------

  const payments = await Payment.find(filter)
    .sort({
      paymentDate: -1,
      createdAt: -1,
    })
    .populate(
      'rentDue',
      'billingMonth dueDate amount paidAmount status'
    )
    .populate(
      'recordedBy',
      'name email role'
    )
    .populate(
      'verifiedBy',
      'name email role'
    )
    .populate(
      'rejectedBy',
      'name email role'
    )

  return {
    tenant,
    payments,
  }
}
