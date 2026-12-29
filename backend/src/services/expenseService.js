import { assertMonthOpen } from '../models/monthLock.js'
import Enquiry from '../models/Enquiry.js'
import Expense from '../models/Expense.js'
import Payroll from '../models/Payroll.js'
import PayrollAdjustment from '../models/PayrollAdjustment.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'

import { PERMISSIONS } from '../constants/permissions.js'
import { currentBills, isOnline, MAX_BILLS, payerKey, showExpense } from '../utils/expenseRules.js'
import { expenseChanges } from '../utils/expenseSummary.js'
import { todayInIndia } from '../utils/passRules.js'
import { isPhoto } from '../utils/photoCheck.js'
import { accessiblePropertyIds, createError } from './access.js'
import { payerFilter, payerFor } from './expensePayerService.js'
import { salaryFor, salaryWords } from './salaryEntryService.js'
import { refreshDrafts, reopenPayroll } from './salaryMoney.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

// Money is already spent when it is recorded, so an expense is never dated after today in India.
export const assertExpenseDateNotAhead = (value) => {
  if (value == null) return
  const date = new Date(value)
  if (!Number.isNaN(date.getTime()) && todayInIndia(date) > todayInIndia()) throw createError('The expense date cannot be after today.', 400)
}

// --------------------------------------------------
// WHO MAY DO WHAT
// --------------------------------------------------

const needOrganization = (user) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
}

// The owner, or a manager or team member with one of these permissions on this property.
const checkExpenseAccess = async ({ user, propertyId, permission }) => {
  needOrganization(user)
  if (user.role === 'BUSINESS_OWNER') return
  if (!['PROPERTY_MANAGER', 'STAFF'].includes(user.role)) throw createError('You are not authorized to access expenses.', 403)

  const assignment = user.role === 'PROPERTY_MANAGER'
    ? await PropertyManagerAssignment.findOne({ manager: user._id, property: propertyId, status: 'ACTIVE' })
    : await StaffAssignment.findOne({ staff: user._id, property: propertyId, status: 'ACTIVE' })
  if (!assignment) throw createError('You are not assigned to this property.', 403)
  if (permission && !assignment.permissions.includes(permission)) throw createError('You do not have permission to perform this action.', 403)
}

const findExpense = async (user, expenseId, select = '') => {
  needOrganization(user)
  const expense = await Expense.findOne({ _id: expenseId, organization: user.organization }).select(select)
  if (!expense) throw createError('Expense not found.', 404)
  return expense
}

const withPeople = (query) =>
  query
    .populate('recordedBy', 'name email role')
    .populate('voidedBy', 'name email role')
    .populate('updatedBy', 'name role')
    .lean()

const remember = (expense, user, changes) => {
  expense.updatedBy = user._id
  expense.history.push({ by: user._id, byName: user.name, byRole: user.role, changes })
}

// --------------------------------------------------
// CREATE
// --------------------------------------------------

export const createExpense = async ({ user, expenseData }) => {
  const { propertyId, category, amount, paymentMethod, expenseDate, description, receiptUrl, paidTo, otherType, spentBy, transactionNumber, salaryEmployee, salaryMonth } = expenseData

  if (!(await Property.exists({ _id: propertyId, organization: user.organization }))) throw createError('Property not found.', 404)
  await checkExpenseAccess({ user, propertyId, permission: PERMISSIONS.ADD_EXPENSES })
  assertExpenseDateNotAhead(expenseDate)
  const salaryOf = category === 'SALARY' ? await salaryFor({ organization: user.organization, propertyId, employeeId: salaryEmployee, month: salaryMonth }) : null

  const expense = await Expense.create({
    organization: user.organization,
    property: propertyId,
    category,
    amount,
    paymentMethod,
    expenseDate,
    description: description || null,
    receiptUrl: receiptUrl || null,
    // A salary is paid to the employee.
    paidTo: salaryOf?.name || paidTo || null,
    salaryOf,
    otherType: category === 'OTHER' ? otherType || null : null,
    paidBy: await payerFor({ organization: user.organization, propertyId, method: paymentMethod, spentBy }),
    transactionNumber: paymentMethod === 'CASH' ? null : transactionNumber || null,
    recordedBy: user._id,
    status: 'ACTIVE',
  })
  if (salaryOf) await refreshDrafts(salaryOf.employee, salaryOf.month)
  return showExpense(expense.toObject())
}

// --------------------------------------------------
// READ
// --------------------------------------------------

export const getExpenses = async ({ user, propertyId, category, paymentMethod, status, startDate, endDate, payer }) => {
  needOrganization(user)
  const filter = {
    organization: user.organization,
    ...(propertyId ? { property: propertyId } : {}),
    ...(category ? { category } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(status ? { status } : {}),
    ...payerFilter(payer),
  }
  if (startDate || endDate) filter.expenseDate = { ...(startDate ? { $gte: startDate } : {}), ...(endDate ? { $lte: endDate } : {}) }

  if (user.role !== 'BUSINESS_OWNER') {
    if (!['PROPERTY_MANAGER', 'STAFF'].includes(user.role)) throw createError('You are not authorized to view expenses.', 403)
    const allowed = await accessiblePropertyIds(user, PERMISSIONS.VIEW_EXPENSES)
    if (!allowed.length) {
      if (user.role === 'PROPERTY_MANAGER') return []
      throw createError('You are not authorized to view expenses.', 403)
    }
    if (propertyId && !allowed.some((id) => String(id) === String(propertyId))) throw createError('You are not authorized to view expenses for this property.', 403)
    filter.property = propertyId || { $in: allowed }
  }

  const expenses = await withPeople(Expense.find(filter).populate('property', 'name type city state').sort({ expenseDate: -1, createdAt: -1 }))
  return expenses.map(showExpense)
}

export const getExpenseById = async ({ user, expenseId }) => {
  needOrganization(user)
  const expense = await withPeople(
    Expense.findOne({ _id: expenseId, organization: user.organization }).populate('property', 'name type address city state pincode status')
  )
  if (!expense) throw createError('Expense not found.', 404)
  await checkExpenseAccess({ user, propertyId: expense.property._id, permission: PERMISSIONS.VIEW_EXPENSES })
  return showExpense(expense)
}

// --------------------------------------------------
// UPDATE: every change is kept with what it was, what it is now, who and when
// --------------------------------------------------

const FIELDS = ['category', 'amount', 'paymentMethod', 'expenseDate', 'description', 'receiptUrl', 'paidTo', 'otherType', 'transactionNumber']

// The payer after an edit. Undefined means it stays as it is, so an old "Not written" is never guessed.
const nextPayer = async (expense, { paymentMethod, spentBy }) => {
  const method = paymentMethod ?? expense.paymentMethod
  const now = payerKey(expense.paidBy)
  const moved = method !== expense.paymentMethod
  const choose = (person) => payerFor({ organization: expense.organization, propertyId: expense.property, method, spentBy: person })

  if (isOnline(method)) {
    // An old entry gets the set name only when someone asks for it.
    return now !== 'online' && (moved || spentBy === 'online') ? choose() : undefined
  }
  if (spentBy === now) return undefined
  if (spentBy && spentBy !== 'online') return choose(spentBy)
  // Nobody was chosen: cash is refused when it needs a new name.
  if (now === 'online' || (now !== 'none' && spentBy === null) || (now === 'none' && moved && method === 'CASH')) return choose()
  return undefined
}

export const updateExpense = async ({ user, expenseId, expenseData }) => {
  const expense = await findExpense(user, expenseId)
  if (expense.status === 'VOIDED') throw createError('A cancelled expense cannot be changed.', 409)
  await checkExpenseAccess({ user, propertyId: expense.property, permission: PERMISSIONS.EDIT_EXPENSES })
  assertExpenseDateNotAhead(expenseData.expenseDate)

  // "What type" belongs to Other only: it is needed then and cleared otherwise.
  const becomes = expenseData.category ?? expense.category
  const given = expenseData.otherType === undefined ? expense.otherType : expenseData.otherType
  if (becomes === 'OTHER' && !given) throw createError('Say what type of expense this is.', 400)
  const wanted = { ...expenseData }
  if (becomes !== 'OTHER') wanted.otherType = null
  else if (expenseData.otherType === undefined && expenseData.category !== undefined) wanted.otherType = given
  // Cash has no transaction number.
  if ((expenseData.paymentMethod ?? expense.paymentMethod) === 'CASH') wanted.transactionNumber = null

  // Money from Payroll or Salary advances keeps its person, month and kind; only those pages change them.
  const linked = (await Payroll.exists({ expense: expense._id })) || (await PayrollAdjustment.exists({ expense: expense._id }))
  const wasSalary = expense.category === 'SALARY'
  const old = expense.salaryOf?.toObject() || null
  let salaryOf
  if (linked && wasSalary && becomes !== 'SALARY') throw createError('This entry comes from Payroll or Salary advances, so it stays a Salary.', 409)
  if (!linked && becomes === 'SALARY') {
    const asked = expenseData.salaryEmployee || expenseData.salaryMonth
    // An older salary that names nobody may be corrected without guessing who it was.
    if (!wasSalary || asked) {
      salaryOf = await salaryFor({ organization: user.organization, propertyId: expense.property, employeeId: expenseData.salaryEmployee || old?.employee, month: expenseData.salaryMonth || old?.month, current: old })
      wanted.paidTo = salaryOf.name
    } else if (old) delete wanted.paidTo
  } else if (wasSalary && becomes !== 'SALARY') salaryOf = null

  const changes = expenseChanges(expense, wanted, FIELDS)

  // A salary or referral reward was worked out elsewhere, so its amount is not edited by hand.
  if (
    changes.some((change) => change.field === 'amount') &&
    (linked || (await Enquiry.exists({ 'referral.history.expense': expense._id })))
  ) {
    throw createError('This amount comes from a salary, an advance or a referral reward and cannot be changed here.', 409)
  }

  const payer = await nextPayer(expense, expenseData)
  for (const { field, to } of changes) expense[field] = to
  if (payer !== undefined && (payerKey(payer) !== payerKey(expense.paidBy) || payer?.name !== expense.paidBy?.name)) {
    changes.push({ field: 'paidBy', from: expense.paidBy?.name || null, to: payer?.name || null })
    expense.paidBy = payer
  }
  if (salaryOf !== undefined && salaryWords(salaryOf) !== salaryWords(old)) {
    changes.push({ field: 'salaryOf', from: salaryWords(old), to: salaryWords(salaryOf) })
    expense.salaryOf = salaryOf
  }
  if (!changes.length) return showExpense(expense.toObject())

  remember(expense, user, changes)
  await expense.save()
  for (const salary of [old, salaryOf]) if (salary) await refreshDrafts(salary.employee, salary.month)
  return showExpense(expense.toObject())
}

// --------------------------------------------------
// CANCEL (kept with the reason, never erased)
// --------------------------------------------------

export const voidExpense = async ({ user, expenseId, reason }) => {
  const expense = await findExpense(user, expenseId)
  if (expense.status === 'VOIDED') throw createError('This expense is already cancelled.', 409)
  await checkExpenseAccess({ user, propertyId: expense.property, permission: PERMISSIONS.REMOVE_EXPENSES })
  if (await PayrollAdjustment.exists({ expense: expense._id })) throw createError('This is a salary advance. Remove it in Salary advances, and its expense is cancelled too.', 409)
  Object.assign(expense, { status: 'VOIDED', voidedBy: user._id, voidedAt: new Date(), voidReason: reason })
  await expense.save()
  // The salary is not paid any more: it waits in Payroll again, and is owed again to someone who left.
  await reopenPayroll(expense._id)
  if (expense.salaryOf?.employee) await refreshDrafts(expense.salaryOf.employee, expense.salaryOf.month)
  return showExpense(expense.toObject())
}

// --------------------------------------------------
// BILLS: private photos or PDFs
// --------------------------------------------------

// Whoever may change expenses, or the person who added this one.
const checkBillAccess = async (user, expense) => {
  const own = String(expense.recordedBy) === String(user._id)
  await checkExpenseAccess({ user, propertyId: expense.property, permission: own ? PERMISSIONS.ADD_EXPENSES : PERMISSIONS.EDIT_EXPENSES })
  if (expense.status === 'VOIDED') throw createError('A cancelled expense cannot be changed.', 409)
}

const isBill = (file) => (file.mimetype === 'application/pdf' ? file.buffer.toString('latin1', 0, 5) === '%PDF-' : isPhoto(file.buffer, file.mimetype))

export const addBill = async ({ user, expenseId, file }) => {
  const expense = await findExpense(user, expenseId)
  await checkBillAccess(user, expense)
  if (!file) throw createError('Choose a photo or PDF of the bill.', 400)
  if (!isBill(file)) throw createError('Upload a JPG, PNG or WEBP photo, or a PDF.', 400)
  if (currentBills(expense).length >= MAX_BILLS) throw createError(`An expense can have ${MAX_BILLS} bills. Take one off first.`, 409)

  const saved = { ...(await saveKycFile({ organization: user.organization, tenantId: `expense-${expense._id}`, buffer: file.buffer, mimeType: file.mimetype })), mimeType: file.mimetype }
  const updated = await Expense.findOneAndUpdate(
    { _id: expense._id, status: 'ACTIVE' },
    {
      $push: {
        bills: { file: saved, mimeType: file.mimetype, addedByName: user.name || null, addedAt: new Date() },
        history: { at: new Date(), by: user._id, byName: user.name, byRole: user.role, changes: [{ field: 'bill', from: null, to: 'added' }] },
      },
      $set: { updatedBy: user._id },
    },
    { returnDocument: 'after' }
  ).lean()
  if (!updated) {
    await deleteKycFile(saved)
    throw createError('This expense has just been cancelled.', 409)
  }
  return showExpense(updated)
}

export const removeBill = async ({ user, expenseId, billId }) => {
  const expense = await findExpense(user, expenseId)
  await checkBillAccess(user, expense)
  // A missing bill may still be added to a closed month, but none is taken off.
  await assertMonthOpen({ property: expense.property, day: todayInIndia(expense.expenseDate) })
  const updated = await Expense.findOneAndUpdate(
    { _id: expense._id, bills: { $elemMatch: { _id: billId, removedAt: null } } },
    {
      $set: { 'bills.$.removedAt': new Date(), updatedBy: user._id },
      $push: { history: { at: new Date(), by: user._id, byName: user.name, byRole: user.role, changes: [{ field: 'bill', from: 'added', to: null }] } },
    },
    { returnDocument: 'after' }
  ).lean()
  if (!updated) throw createError('Bill not found.', 404)
  return showExpense(updated)
}

export const findBill = async ({ user, expenseId, billId }) => {
  const expense = await findExpense(user, expenseId, '+bills.file')
  const own = String(expense.recordedBy) === String(user._id)
  await checkExpenseAccess({ user, propertyId: expense.property, permission: own ? null : PERMISSIONS.VIEW_EXPENSES })
  const bill = expense.bills.id(billId)
  if (!bill || bill.removedAt) throw createError('Bill not found.', 404)
  return bill.file.toObject()
}
