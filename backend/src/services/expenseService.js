import Enquiry from '../models/Enquiry.js'
import Expense from '../models/Expense.js'
import Payroll from '../models/Payroll.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'

import { PERMISSIONS } from '../constants/permissions.js'
import { expenseChanges } from '../utils/expenseSummary.js'
import { todayInIndia } from '../utils/passRules.js'

// Money is already spent when it is recorded, so an expense is never dated after today in India.
export const assertExpenseDateNotAhead = (value) => {
  if (value == null) return
  const date = new Date(value)
  if (!Number.isNaN(date.getTime()) && todayInIndia(date) > todayInIndia()) throw createError('The expense date cannot be after today.', 400)
}

// --------------------------------------------------
// ERROR
// --------------------------------------------------

const createError = (
  message,
  statusCode
) => {
  const error = new Error(message)

  error.statusCode = statusCode

  return error
}

// --------------------------------------------------
// PROPERTY ACCESS
// --------------------------------------------------

const checkExpenseAccess = async ({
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
  if (
    user.role === 'BUSINESS_OWNER'
  ) {
    return
  }

  // PROPERTY MANAGER
  if (
    user.role === 'PROPERTY_MANAGER'
  ) {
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

  // STAFF
if (user.role === 'STAFF') {
  const assignment = await StaffAssignment.findOne({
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

  throw createError(
    'You are not authorized to access expenses.',
    403
  )
}

// --------------------------------------------------
// VERIFY PROPERTY
// --------------------------------------------------

const getProperty = async ({
  user,
  propertyId,
}) => {
  const property =
    await Property.findOne({
      _id: propertyId,
      organization: user.organization,
    })

  if (!property) {
    throw createError(
      'Property not found.',
      404
    )
  }

  return property
}

// --------------------------------------------------
// CREATE EXPENSE
// --------------------------------------------------

export const createExpense = async ({
  user,
  expenseData,
}) => {
  const {
    propertyId,
    category,
    amount,
    paymentMethod,
    expenseDate,
    description,
    receiptUrl,
    paidTo,
    otherType,
  } = expenseData

  await getProperty({
    user,
    propertyId,
  })

  await checkExpenseAccess({
    user,
    propertyId,
    permission:
      PERMISSIONS.ADD_EXPENSES,
  })

  assertExpenseDateNotAhead(expenseDate)

  const expense =
    await Expense.create({
      organization:
        user.organization,

      property:
        propertyId,

      category,

      amount,

      paymentMethod,

      expenseDate,

      description:
        description || null,

      receiptUrl:
        receiptUrl || null,

      paidTo:
        paidTo || null,

      otherType:
        category === 'OTHER' ? otherType || null : null,

      recordedBy:
        user._id,

      status: 'ACTIVE',
    })

  return expense
}

// --------------------------------------------------
// GET EXPENSES
// --------------------------------------------------

export const getExpenses = async ({
  user,
  propertyId,
  category,
  paymentMethod,
  status,
  startDate,
  endDate,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const filter = {
    organization:
      user.organization,
  }

  if (propertyId) {
    filter.property =
      propertyId
  }

  if (category) {
    filter.category =
      category
  }

  if (paymentMethod) {
    filter.paymentMethod =
      paymentMethod
  }

  if (status) {
    filter.status =
      status
  }

  if (startDate || endDate) {
    filter.expenseDate = {}

    if (startDate) {
      filter.expenseDate.$gte =
        startDate
    }

    if (endDate) {
      filter.expenseDate.$lte =
        endDate
    }
  }

  // BUSINESS OWNER
  if (
    user.role === 'BUSINESS_OWNER'
  ) {
    return Expense.find(filter)
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'voidedBy',
        'name email role'
      )
      .populate(
        'updatedBy',
        'name role'
      )
      .sort({
        expenseDate: -1,
        createdAt: -1,
      })
  }

  // PROPERTY MANAGER
  if (
    user.role === 'PROPERTY_MANAGER'
  ) {
    const assignments =
      await PropertyManagerAssignment.find({
        manager: user._id,
        status: 'ACTIVE',
      }).select('property permissions')

    const allowedProperties =
      assignments
        .filter((assignment) =>
          assignment.permissions.includes(
            PERMISSIONS.VIEW_EXPENSES
          )
        )
        .map(
          (assignment) =>
            assignment.property
        )

    if (
      allowedProperties.length === 0
    ) {
      return []
    }

    if (
      propertyId &&
      !allowedProperties.some((id) => String(id) === String(propertyId))
    ) {
      throw createError(
        'You are not authorized to view expenses for this property.',
        403
      )
    }

    filter.property = propertyId || {
      $in: allowedProperties,
    }

    return Expense.find(filter)
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'voidedBy',
        'name email role'
      )
      .populate(
        'updatedBy',
        'name role'
      )
      .sort({
        expenseDate: -1,
        createdAt: -1,
      })
  }

  // STAFF
if (user.role === 'STAFF') {
  const assignments =
    await StaffAssignment.find({
      staff: user._id,
      status: 'ACTIVE',
    }).select('property permissions')

  const allowedProperties =
    assignments
      .filter((assignment) =>
        assignment.permissions.includes(
          PERMISSIONS.VIEW_EXPENSES
        )
      )
      .map(
        (assignment) =>
          assignment.property
      )

  if (
    allowedProperties.length === 0
  ) {
    throw createError(
      'You are not authorized to view expenses.',
      403
    )
  }

  if (
    propertyId &&
    !allowedProperties.some((id) => String(id) === String(propertyId))
  ) {
    throw createError(
      'You are not authorized to view expenses for this property.',
      403
    )
  }

  filter.property = propertyId || {
    $in: allowedProperties,
  }

  return Expense.find(filter)
    .populate(
      'property',
      'name type city state'
    )
    .populate(
      'recordedBy',
      'name email role'
    )
    .populate(
      'voidedBy',
      'name email role'
    )
    .populate(
      'updatedBy',
      'name role'
    )
    .sort({
      expenseDate: -1,
      createdAt: -1,
    })
}

  throw createError(
    'You are not authorized to view expenses.',
    403
  )
}

// --------------------------------------------------
// GET EXPENSE BY ID
// --------------------------------------------------

export const getExpenseById = async ({
  user,
  expenseId,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const expense =
    await Expense.findOne({
      _id: expenseId,
      organization:
        user.organization,
    })
      .populate(
        'property',
        'name type address city state pincode status'
      )
      .populate(
        'recordedBy',
        'name email role'
      )
      .populate(
        'voidedBy',
        'name email role'
      )
      .populate(
        'updatedBy',
        'name role'
      )

  if (!expense) {
    throw createError(
      'Expense not found.',
      404
    )
  }

  await checkExpenseAccess({
    user,
    propertyId:
      expense.property._id,
    permission:
      PERMISSIONS.VIEW_EXPENSES,
  })

  return expense
}

// --------------------------------------------------
// UPDATE EXPENSE
// --------------------------------------------------

export const updateExpense = async ({
  user,
  expenseId,
  expenseData,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const expense =
    await Expense.findOne({
      _id: expenseId,
      organization:
        user.organization,
    })

  if (!expense) {
    throw createError(
      'Expense not found.',
      404
    )
  }

  if (
    expense.status === 'VOIDED'
  ) {
    throw createError(
      'A voided expense cannot be updated.',
      409
    )
  }

  await checkExpenseAccess({
    user,
    propertyId:
      expense.property,
    permission:
      PERMISSIONS.EDIT_EXPENSES,
  })

  const allowedFields = [
    'category',
    'amount',
    'paymentMethod',
    'expenseDate',
    'description',
    'receiptUrl',
    'paidTo',
    'otherType',
  ]

  assertExpenseDateNotAhead(expenseData.expenseDate)

  // "What type" belongs to Other only: it is needed then and cleared otherwise.
  const becomes = expenseData.category ?? expense.category
  const given = expenseData.otherType === undefined ? expense.otherType : expenseData.otherType
  if (becomes === 'OTHER' && !given) throw createError('Say what type of expense this is.', 400)
  const wanted = { ...expenseData }
  if (becomes !== 'OTHER') wanted.otherType = null
  else if (expenseData.otherType === undefined && expenseData.category !== undefined) wanted.otherType = given

  const changes = expenseChanges(expense, wanted, allowedFields)
  if (!changes.length) return expense

  // A salary or referral reward was worked out elsewhere, so its amount is not edited by hand.
  if (
    changes.some((change) => change.field === 'amount') &&
    ((await Payroll.exists({ expense: expense._id })) ||
      (await Enquiry.exists({ 'referral.history.expense': expense._id })))
  ) {
    throw createError(
      'This amount comes from a salary or a referral reward and cannot be changed here.',
      409
    )
  }

  for (const { field, to } of changes) {
    expense[field] = to
  }

  expense.updatedBy = user._id
  expense.history.push({
    by: user._id,
    byName: user.name,
    byRole: user.role,
    changes,
  })

  await expense.save()

  return expense
}

// --------------------------------------------------
// VOID EXPENSE
// --------------------------------------------------

export const voidExpense = async ({
  user,
  expenseId,
  reason,
}) => {
  if (!user.organization) {
    throw createError(
      'User is not associated with an organization.',
      400
    )
  }

  const expense =
    await Expense.findOne({
      _id: expenseId,
      organization:
        user.organization,
    })

  if (!expense) {
    throw createError(
      'Expense not found.',
      404
    )
  }

  if (
    expense.status === 'VOIDED'
  ) {
    throw createError(
      'Expense is already voided.',
      409
    )
  }

  await checkExpenseAccess({
    user,
    propertyId:
      expense.property,
    permission:
      PERMISSIONS.REMOVE_EXPENSES,
  })

  expense.status =
    'VOIDED'

  expense.voidedBy =
    user._id

  expense.voidedAt =
    new Date()

  expense.voidReason =
    reason

  await expense.save()

  return expense
}

// --------------------------------------------------
// DELETE EXPENSE
// --------------------------------------------------
//
// Intentionally disabled for now.
//
// Financial records should be voided instead of
// permanently deleted.
//
// --------------------------------------------------