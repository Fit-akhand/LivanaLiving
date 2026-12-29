import { SEES_DUES } from './moneyLists.js'
import { bankDetailsOf, qrOf } from '../utils/bankRules.js'
import RentPlan from '../models/RentPlan.js'
import RentDue from '../models/RentDue.js'
import Tenant from '../models/Tenant.js'
import Allocation from '../models/Allocation.js'
import PaymentSettings from '../models/PaymentSettings.js'
import StaffAssignment from '../models/StaffAssignment.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { useAdvances } from './advanceService.js'

const createError = (message, statusCode) => {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

const checkPropertyAccess = async ({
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

  if (user.role === 'BUSINESS_OWNER') {
  return
}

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

  return
}

if (user.role !== 'PROPERTY_MANAGER') {
  throw createError(
    'You are not authorized to access this property.',
    403
  )
}
}

export const createRentPlan = async ({
  user,
  rentData,
}) => {
  const {
    tenantId,
    allocationId,
    monthlyRent,
    dueDay,
    startDate,
    notes,
  } = rentData

  const tenant = await Tenant.findOne({
    _id: tenantId,
    organization: user.organization,
    status: 'ACTIVE',
  })

  if (!tenant) {
    throw createError(
      'Active tenant not found.',
      404
    )
  }

  const allocation =
    await Allocation.findOne({
      _id: allocationId,
      organization: user.organization,
      tenant: tenantId,
      status: 'ACTIVE',
    })

  if (!allocation) {
    throw createError(
      'Active bed allocation not found for this tenant.',
      404
    )
  }

  await checkPropertyAccess({
    user,
    propertyId: allocation.property,
    permission: 'ADD_DUES',
  })

  const existingPlan =
    await RentPlan.findOne({
      tenant: tenantId,
      status: 'ACTIVE',
    })

  if (existingPlan) {
    throw createError(
      'Tenant already has an active rent plan.',
      409
    )
  }

  const rentPlan = await RentPlan.create({
    organization: user.organization,
    property: allocation.property,
    tenant: tenantId,
    allocation: allocationId,
    monthlyRent,
    dueDay,
    startDate,
    notes: notes || null,
    status: 'ACTIVE',
  })

  return rentPlan
}

export const generateRentDue = async ({
  user,
  rentPlanId,
  billingMonth,
}) => {
  const rentPlan =
    await RentPlan.findOne({
      _id: rentPlanId,
      organization: user.organization,
      status: 'ACTIVE',
    })

  if (!rentPlan) {
    throw createError(
      'Active rent plan not found.',
      404
    )
  }

  await checkPropertyAccess({
    user,
    propertyId: rentPlan.property,
    permission: 'ADD_DUES',
  })

  const existingDue =
    await RentDue.findOne({
      rentPlan: rentPlan._id,
      billingMonth,
    })

  if (existingDue) {
    throw createError(
      'Rent due for this billing month already exists.',
      409
    )
  }

  const [year, month] =
    billingMonth.split('-').map(Number)

  const dueDate = new Date(
    year,
    month - 1,
    rentPlan.dueDay
  )

  const rentDue = await RentDue.create({
    organization: rentPlan.organization,
    property: rentPlan.property,
    tenant: rentPlan.tenant,
    allocation: rentPlan.allocation,
    rentPlan: rentPlan._id,
    billingMonth,
    dueDate,
    amount: rentPlan.monthlyRent,
    paidAmount: 0,
    status: 'PENDING',
  })

  // Rent paid early pays this month by itself.
  await useAdvances(rentPlan.organization, [rentPlan.tenant])

  return RentDue.findById(rentDue._id)
}

export const getRentPlans = async ({
  user,
  tenantId,
}) => {
  const filter = {
    organization: user.organization,
    status: 'ACTIVE',
  }

  if (tenantId) {
    filter.tenant = tenantId
  }

  let rentPlans =
    await RentPlan.find(filter)
      .populate(
        'tenant',
        'name phone email status'
      )
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'allocation',
        'room bed startDate endDate status'
      )
      .sort({
        createdAt: -1,
      })

  if (user.role === 'BUSINESS_OWNER') {
  return rentPlans
}

if (user.role === 'STAFF') {
  const assignments =
    await StaffAssignment.find({
      staff: user._id,
      status: 'ACTIVE',
    }).select('property permissions')

  const propertyIds =
    assignments
      .filter((assignment) =>
        assignment.permissions.includes(
          'VIEW_DUES'
        )
      )
      .map((assignment) =>
        assignment.property.toString()
      )

  if (!propertyIds.length) {
    throw createError(
      'You are not authorized to view rent plans.',
      403
    )
  }

  rentPlans = rentPlans.filter((plan) =>
    propertyIds.includes(
      plan.property._id.toString()
    )
  )

  return rentPlans
}

if (user.role !== 'PROPERTY_MANAGER') {
  throw createError(
    'You are not authorized to view rent plans.',
    403
  )
}

  const assignments =
    await PropertyManagerAssignment.find({
      manager: user._id,
      status: 'ACTIVE',
    }).select('property')

  const propertyIds = assignments.map(
    (assignment) =>
      assignment.property.toString()
  )

  rentPlans = rentPlans.filter((plan) =>
    propertyIds.includes(
      plan.property._id.toString()
    )
  )

  return rentPlans
}

export const getRentDues = async ({
  user,
  tenantId,
  status,
}) => {
  const filter = {
    organization: user.organization,
  }

  if (tenantId) {
    filter.tenant = tenantId
  }

  if (status) {
    filter.status = status
  }

  // A resident's request reads only their own bills.
  if (user.role === 'TENANT') {
    const own = await Tenant.findOne({ user: user._id, organization: user.organization }).select('_id')
    if (!own) return []
    filter.tenant = own._id
  }

  let dues =
    await RentDue.find(filter)
      .populate(
        'tenant',
        'name phone email status'
      )
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'rentPlan',
        'monthlyRent dueDay'
      )
      .sort({
        dueDate: -1,
      })

  if (user.role === 'BUSINESS_OWNER' || user.role === 'TENANT') {
  return dues
}

if (user.role === 'STAFF') {
  const assignments =
    await StaffAssignment.find({
      staff: user._id,
      status: 'ACTIVE',
    }).select('property permissions')

  const propertyIds =
    assignments
      .filter((assignment) =>
        assignment.permissions.includes(
          PERMISSIONS.VIEW_DUES
        )
      )
      .map((assignment) =>
        assignment.property.toString()
      )

  if (!propertyIds.length) {
    throw createError(
      'You are not authorized to view rent dues.',
      403
    )
  }

  dues = dues.filter((due) =>
    propertyIds.includes(
      due.property._id.toString()
    )
  )

  return dues
}

if (user.role !== 'PROPERTY_MANAGER') {
  throw createError(
    'You are not authorized to view rent dues.',
    403
  )
}

  const assignments =
    await PropertyManagerAssignment.find({
      manager: user._id,
      status: 'ACTIVE',
      permissions: { $in: SEES_DUES },
    }).select('property')

  const propertyIds = assignments.map(
    (assignment) =>
      assignment.property.toString()
  )

  if (!propertyIds.length) throw createError('You do not have permission to see rent.', 403)

  dues = dues.filter((due) =>
    propertyIds.includes(
      due.property._id.toString()
    )
  )

  return dues
}

// --------------------------------------------------
// GET TENANT RENT PAYMENT INFO
// --------------------------------------------------

export const getTenantRentPaymentInfo = async ({
  user,
  rentDueId,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  // ------------------------------------------------
  // TENANT ONLY
  // ------------------------------------------------

  if (user.role !== 'TENANT') {
    throw createError(
      'Only tenants can access this payment information.',
      403
    )
  }

  // ------------------------------------------------
  // FIND TENANT'S OWN RENT DUE
  // ------------------------------------------------

  // `RentDue.tenant` holds the Tenant record id, not the login (User) id.
  const ownTenant = await Tenant.findOne({
    user: user._id,
    organization: user.organization,
  }).select('_id')

  const rentDue =
    await RentDue.findOne({
      _id: rentDueId,
      organization: user.organization,
      tenant: ownTenant?._id,
    })
      .populate(
        'property',
        'name type address city state pincode status'
      )
      .populate(
        'rentPlan',
        'monthlyRent dueDay'
      )

  if (!rentDue) {
    throw createError(
      'Rent due not found.',
      404
    )
  }

  // ------------------------------------------------
  // CALCULATE REMAINING
  // ------------------------------------------------

  const remainingAmount =
    Math.max(
      rentDue.amount -
        rentDue.paidAmount,
      0
    )

  // ------------------------------------------------
  // PAYMENT SETTINGS
  // ------------------------------------------------

  const paymentSettings =
    await PaymentSettings.findOne({
      organization:
        user.organization,
      property:
        rentDue.property._id,
    }).select(
      '+qrImageData upiId accountName accountHolderName accountNumber ifsc bankName qrImageUrl paymentInstructions isEnabled'
    )

  if (!paymentSettings) {
    throw createError(
      'Payment settings are not configured for this property.',
      404
    )
  }

  // ------------------------------------------------
  // PAYMENT DISABLED
  // ------------------------------------------------

  if (!paymentSettings.isEnabled) {
    throw createError(
      'Online rent payment is currently disabled for this property.',
      400
    )
  }

  // ------------------------------------------------
  // RESPONSE
  // ------------------------------------------------

  return {
    rentDue: {
      _id: rentDue._id,
      billingMonth:
        rentDue.billingMonth,
      dueDate:
        rentDue.dueDate,
      amount:
        rentDue.amount,
      paidAmount:
        rentDue.paidAmount,
      remainingAmount,
      status:
        rentDue.status,
    },

    property: {
      _id:
        rentDue.property._id,
      name:
        rentDue.property.name,
      type:
        rentDue.property.type,
    },

    paymentSettings: {
      upiId:
        paymentSettings.upiId,
      accountName:
        paymentSettings.accountName,
      qrImageUrl: qrOf(paymentSettings),
      bank: bankDetailsOf(paymentSettings),
      paymentInstructions:
        paymentSettings.paymentInstructions,
      isEnabled:
        paymentSettings.isEnabled,
    },
  }
}
export const generateMonthlyDues = async ({
  user,
  billingMonth,
  propertyId,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const planFilter = {
    organization: user.organization,
    status: 'ACTIVE',
  }

  if (propertyId) planFilter.property = propertyId

  const plans = await RentPlan.find(planFilter)

  // Access is checked once per property, not once per plan.
  const propertyIds = [
    ...new Set(plans.map((p) => String(p.property))),
  ]

  for (const id of propertyIds) {
    await checkPropertyAccess({
      user,
      propertyId: id,
      permission: 'ADD_DUES',
    })
  }

  const { created, skipped } = await createDuesForPlans(plans, billingMonth)

  return { billingMonth, created, skipped }
}

// Creates the rent due for `billingMonth` for every plan that does not have one yet. No access checks:
// callers (the owner endpoint and the daily job) decide who may do this.
export const createDuesForPlans = async (plans, billingMonth) => {
  const existing = await RentDue.find({
    rentPlan: { $in: plans.map((p) => p._id) },
    billingMonth,
  }).select('rentPlan')

  const hasDue = new Set(existing.map((d) => String(d.rentPlan)))
  const [year, month] = billingMonth.split('-').map(Number)

  const toCreate = plans
    .filter((plan) => !hasDue.has(String(plan._id)))
    .map((plan) => ({
      organization: plan.organization,
      property: plan.property,
      tenant: plan.tenant,
      allocation: plan.allocation,
      rentPlan: plan._id,
      billingMonth,
      dueDate: new Date(year, month - 1, plan.dueDay),
      amount: plan.monthlyRent,
      paidAmount: 0,
      status: 'PENDING',
    }))

  if (toCreate.length) {
    await RentDue.insertMany(toCreate)
    for (const organization of new Set(toCreate.map((due) => String(due.organization)))) {
      await useAdvances(organization, toCreate.filter((due) => String(due.organization) === organization).map((due) => due.tenant))
    }
  }

  return { created: toCreate.length, skipped: plans.length - toCreate.length }
}
