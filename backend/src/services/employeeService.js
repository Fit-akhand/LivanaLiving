import Employee from '../models/Employee.js'
import Attendance from '../models/Attendance.js'
import PayrollAdjustment from '../models/PayrollAdjustment.js'
import Payroll from '../models/Payroll.js'
import Property from '../models/Property.js'
import Expense from '../models/Expense.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { calculatePayroll } from './payrollCalculator.js'
import { payerFor } from './expensePayerService.js'
import { recordChange } from './changeLogService.js'
import { todayInIndia } from '../utils/passRules.js'
import { previousMonth } from '../modules/reports/reportRules.js'
import { daysInMonth } from './payrollCalculator.js'

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
const id = (value) => String(value?._id || value)
const isOwner = (user) => user.role === 'BUSINESS_OWNER'

// Words for the change log: day/month/year, whole rupees, "December 2026".
const dmy = (day) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : '')
const rupees = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`
const monthWords = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const rate = (e) => `${rupees(e.salary)} a ${e.payType === 'DAILY' ? 'day' : 'month'}`
const reasonOf = (text) => (text ? ` (${text})` : '')

// What each kind of work needs from a manager on that property. The owner can do everything.
//   view       – see employees and attendance
//   attendance – mark attendance
//   payroll    – add and edit employees, salaries, advances, bonuses and deductions, and pay salaries
const NEEDS = {
  view: [PERMISSIONS.VIEW_STAFF, PERMISSIONS.MANAGE_STAFF, PERMISSIONS.MANAGE_PAYROLL],
  attendance: [PERMISSIONS.MANAGE_STAFF, PERMISSIONS.MANAGE_PAYROLL],
  payroll: [PERMISSIONS.MANAGE_PAYROLL],
}
export const PAYROLL_REFUSED = 'You are not allowed to handle salaries for this property. Ask the owner.'

// Property ids where this user may do `need`; null means every property of the organisation (the owner).
const allowedProperties = async (user, need) => {
  if (isOwner(user)) return null
  if (user.role !== 'PROPERTY_MANAGER') return []
  const rows = await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE', permissions: { $in: NEEDS[need] } }).select('property').lean()
  return rows.map((r) => id(r.property))
}

const assertAccess = async (user, propertyId, need = 'view') => {
  if (!user.organization) throw fail('User is not associated with an organization.')
  const property = await Property.findOne({ _id: propertyId, organization: user.organization }).select('name')
  if (!property) throw fail('Property not found.', 404)
  const allowed = await allowedProperties(user, need)
  if (allowed === null || allowed.includes(id(propertyId))) return property
  throw fail(need === 'payroll' ? PAYROLL_REFUSED : 'You do not have permission to do this.', 403)
}

// Property ids to look at for `need`: the one chosen (checked), or all the user may see (null = all).
const scopeFor = async (user, propertyId, need) => {
  if (propertyId) {
    await assertAccess(user, propertyId, need)
    return [id(propertyId)]
  }
  return allowedProperties(user, need)
}

const notAfterToday = (day, message = 'The date cannot be after today.') => {
  if (day && day > todayInIndia()) throw fail(message)
}

// Salary figures go only to people who may handle salaries for that employee's property.
const salaryShown = async (user) => {
  const allowed = await allowedProperties(user, 'payroll')
  return (employee) => allowed === null || allowed.includes(id(employee.property))
}
const withoutSalary = (employee) => {
  const { salary: _s, payType: _p, ...rest } = employee.toObject ? employee.toObject() : employee
  return rest
}

// ---------------------------------------------------------------- employees

export const listEmployees = async ({ user, propertyId, status }) => {
  const properties = await scopeFor(user, propertyId, 'view')
  const filter = { organization: user.organization }
  if (properties) filter.property = { $in: properties }
  if (status) filter.status = status
  const rows = await Employee.find(filter).populate('property', 'name').sort({ status: 1, name: 1 })
  const shows = await salaryShown(user)
  return rows.map((e) => (shows(e) ? e : withoutSalary(e)))
}

export const getEmployee = async ({ user, employeeId }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization }).populate('property', 'name')
  if (!employee) throw fail('Employee not found.', 404)
  await assertAccess(user, employee.property._id, 'view')
  return (await salaryShown(user))(employee) ? employee : withoutSalary(employee)
}

export const createEmployee = async ({ user, data }) => {
  const property = await assertAccess(user, data.propertyId, 'payroll')
  const { propertyId, ...rest } = data
  const employee = await Employee.create({ ...rest, organization: user.organization, property: propertyId })
  await recordChange({ user, area: 'SALARY', property: propertyId, action: `Added ${employee.name} (${employee.designation}) at ${property.name}, ${rate(employee)}, from ${dmy(employee.joinDate)}.` })
  return employee
}

export const updateEmployee = async ({ user, employeeId, data }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  await assertAccess(user, employee.property, 'payroll')
  const { propertyId, ...rest } = data
  if (propertyId && String(propertyId) !== String(employee.property)) {
    await assertAccess(user, propertyId, 'payroll')
    employee.property = propertyId
  }
  const before = { salary: employee.salary, payType: employee.payType }
  Object.assign(employee, rest)
  await employee.save()
  if (before.salary !== employee.salary || before.payType !== employee.payType) {
    await recordChange({ user, area: 'SALARY', property: employee.property, action: before.payType === employee.payType
      ? `${employee.name}'s salary changed from ${rupees(before.salary)} to ${rate(employee)}.`
      : `${employee.name}'s salary changed from ${rate(before)} to ${rate(employee)}.` })
  }
  return employee
}

export const setEmployeeStatus = async ({ user, employeeId, status, leftDate }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  await assertAccess(user, employee.property, 'payroll')
  employee.status = status
  employee.leftDate = status === 'LEFT' ? leftDate || todayInIndia() : null
  await employee.save()
  if (status === 'LEFT') await recordChange({ user, area: 'SALARY', property: employee.property, action: `${employee.name} left on ${dmy(employee.leftDate)}.` })
  return employee
}

// --------------------------------------------------------------- attendance

// Worked there on `date`: joined by then and had not left before it.
const workedOn = (employee, date) => employee.joinDate <= date && (!employee.leftDate || employee.leftDate >= date)

// The sheet for a day: everyone who worked that day, including someone who has left since, so their past
// days can be corrected. With no property chosen it lists everyone the user may see.
export const getAttendanceSheet = async ({ user, propertyId, date }) => {
  const properties = await scopeFor(user, propertyId, 'view')
  const filter = { organization: user.organization, joinDate: { $lte: date }, $or: [{ leftDate: null }, { leftDate: { $gte: date } }] }
  if (properties) filter.property = { $in: properties }
  const employees = await Employee.find(filter).populate('property', 'name').sort({ name: 1 }).lean()
  const records = await Attendance.find({ employee: { $in: employees.map((e) => e._id) }, date }).lean()
  const byEmployee = new Map(records.map((r) => [String(r.employee), r]))
  return employees.map((e) => ({
    employeeId: e._id, name: e.name, designation: e.designation, weeklyOff: e.weeklyOff,
    propertyId: e.property?._id || null, propertyName: e.property?.name || null, left: e.status === 'LEFT',
    status: byEmployee.get(String(e._id))?.status || null, note: byEmployee.get(String(e._id))?.note || null,
  }))
}

// Saves the sheet. Each person is checked against their own property and their own working dates.
export const saveAttendance = async ({ user, propertyId, date, entries }) => {
  notAfterToday(date, 'Attendance cannot be marked for a day that has not come yet.')
  if (propertyId) await assertAccess(user, propertyId, 'attendance')
  const allowed = await allowedProperties(user, 'attendance')
  const employees = await Employee.find({ _id: { $in: entries.map((e) => e.employeeId) }, organization: user.organization }).lean()
  const byId = new Map(employees.map((e) => [id(e), e]))

  for (const entry of entries) {
    const employee = byId.get(String(entry.employeeId))
    if (!employee) throw fail('Employee not found.', 404)
    if (propertyId && id(employee.property) !== String(propertyId)) throw fail(`${employee.name} does not work at this property.`)
    if (allowed !== null && !allowed.includes(id(employee.property))) throw fail('You do not have permission to do this.', 403)
    if (!workedOn(employee, date)) throw fail(`${employee.name} did not work here on that day.`)
  }

  const ops = entries.map((e) => {
    const employee = byId.get(String(e.employeeId))
    return e.status
      ? { updateOne: { filter: { employee: employee._id, date }, update: { $set: { organization: user.organization, property: employee.property, status: e.status, note: e.note || null, markedBy: user._id } }, upsert: true } }
      : { deleteOne: { filter: { employee: employee._id, date } } }
  })
  if (ops.length) await Attendance.bulkWrite(ops)
  return { saved: ops.length }
}

// A month's register: everyone who worked any day of it (including people who have left since) with their marks.
export const getAttendanceRegister = async ({ user, propertyId, month }) => {
  const properties = await scopeFor(user, propertyId, 'view')
  const first = `${month}-01`
  const last = `${month}-${String(daysInMonth(month)).padStart(2, '0')}`
  const filter = { organization: user.organization, joinDate: { $lte: last }, $or: [{ leftDate: null }, { leftDate: { $gte: first } }] }
  if (properties) filter.property = { $in: properties }
  const employees = await Employee.find(filter).populate('property', 'name').sort({ name: 1 }).lean()
  const records = await Attendance.find({ employee: { $in: employees.map((e) => e._id) }, date: { $gte: first, $lte: last } }).select('employee date status').lean()
  const marks = new Map()
  for (const r of records) {
    const key = String(r.employee)
    if (!marks.has(key)) marks.set(key, {})
    marks.get(key)[r.date] = r.status
  }
  return {
    month, first, last, today: todayInIndia(),
    rows: employees.map((e) => ({
      name: e.name, designation: e.designation, propertyName: e.property?.name || '', joinDate: e.joinDate, leftDate: e.leftDate || null,
      weeklyOff: e.weeklyOff ?? null, marks: marks.get(String(e._id)) || {},
    })),
  }
}

export const getMonthAttendance = async ({ user, employeeId, month }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  await assertAccess(user, employee.property, 'view')
  return Attendance.find({ employee: employeeId, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: 1 }).lean()
}

// -------------------------------------------------------------- adjustments

export const listAdjustments = async ({ user, employeeId, month }) => {
  const filter = { organization: user.organization }
  if (employeeId) {
    const employee = await Employee.findOne({ _id: employeeId, organization: user.organization }).select('property')
    if (!employee) throw fail('Employee not found.', 404)
    await assertAccess(user, employee.property, 'payroll')
    filter.employee = employeeId
  } else {
    const properties = await allowedProperties(user, 'payroll')
    if (properties) filter.property = { $in: properties }
  }
  if (month) filter.month = month
  return PayrollAdjustment.find(filter).populate('employee', 'name').sort({ date: -1 })
}

export const createAdjustment = async ({ user, data }) => {
  const employee = await Employee.findOne({ _id: data.employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  await assertAccess(user, employee.property, 'payroll')
  notAfterToday(data.date)
  const { employeeId, method, givenBy, spentBy, ...rest } = data
  const month = data.month || data.date.slice(0, 7)

  // A paid month is closed: a bonus or deduction goes into a later month.
  if (data.type !== 'ADVANCE' && (await Payroll.exists({ employee: employee._id, month, status: 'PAID' }))) {
    throw fail(`${employee.name}'s ${monthWords(month)} salary is already paid. Put this in a later month.`, 409)
  }

  const paidBy = data.type === 'ADVANCE' ? await payerFor({ organization: user.organization, propertyId: employee.property, method, spentBy }) : null

  const adjustment = new PayrollAdjustment({
    ...rest, organization: user.organization, property: employee.property, employee: employee._id, month, createdBy: user._id,
    ...(data.type === 'ADVANCE' ? { method, givenBy: givenBy || paidBy?.name || user.name || null } : {}),
  })

  // An advance leaves the cash the day it is given. The salary later takes it back and pays only the rest,
  // so advance + salary paid = what was earned.
  if (data.type === 'ADVANCE') {
    const expense = await Expense.create({
      organization: user.organization, property: employee.property, category: 'SALARY', amount: data.amount,
      paymentMethod: method, expenseDate: new Date(`${data.date}T00:00:00+05:30`),
      description: `Advance - ${employee.name}${data.reason ? ` - ${data.reason}` : ''}`.slice(0, 500), paidTo: employee.name, paidBy, recordedBy: user._id,
    })
    adjustment.expense = expense._id
  }
  await adjustment.save()

  const words = {
    ADVANCE: `Advance given to ${employee.name}: ${rupees(data.amount)}${reasonOf(data.reason)}.`,
    BONUS: `Bonus for ${employee.name}: ${rupees(data.amount)} in ${monthWords(month)}${reasonOf(data.reason)}.`,
    DEDUCTION: `Deduction from ${employee.name}: ${rupees(data.amount)} in ${monthWords(month)}${reasonOf(data.reason)}.`,
  }
  await recordChange({ user, area: 'SALARY', property: employee.property, action: words[data.type] })
  return adjustment
}

export const deleteAdjustment = async ({ user, adjustmentId }) => {
  const adjustment = await PayrollAdjustment.findOne({ _id: adjustmentId, organization: user.organization }).populate('employee', 'name')
  if (!adjustment) throw fail('Entry not found.', 404)
  await assertAccess(user, adjustment.property, 'payroll')
  if (adjustment.status === 'APPLIED' || adjustment.recoveredAmount > 0) throw fail('This entry was already used in a salary and cannot be deleted.', 409)
  // The money of an unused advance is taken off the books again.
  if (adjustment.expense) {
    await Expense.updateOne({ _id: adjustment.expense, status: 'ACTIVE' }, { $set: { status: 'VOIDED', voidedBy: user._id, voidedAt: new Date(), voidReason: 'Advance removed' } })
  }
  await adjustment.deleteOne()
  const kind = { ADVANCE: 'advance', BONUS: 'bonus', DEDUCTION: 'deduction' }[adjustment.type]
  await recordChange({ user, area: 'SALARY', property: adjustment.property, action: `Removed the ${kind} of ${rupees(adjustment.amount)} for ${adjustment.employee?.name || 'an employee'}.` })
  return { deleted: true }
}

// ------------------------------------------------------------------ payroll

const advanceBalanceFor = async (employeeId, month) => {
  const rows = await PayrollAdjustment.find({ employee: employeeId, type: 'ADVANCE', status: 'OPEN', month: { $lte: month } })
  return rows.reduce((t, a) => t + a.amount - a.recoveredAmount, 0)
}

export const generatePayroll = async ({ user, month, propertyId }) => {
  const properties = await scopeFor(user, propertyId, 'payroll')
  const filter = { organization: user.organization, status: { $in: ['ACTIVE', 'LEFT'] }, joinDate: { $lte: `${month}-31` } }
  if (properties) filter.property = { $in: properties }
  // People who left before this month started have nothing to be paid.
  const employees = (await Employee.find(filter)).filter((e) => !e.leftDate || e.leftDate >= `${month}-01`)

  let created = 0
  let updated = 0
  let locked = 0
  for (const employee of employees) {
    const existing = await Payroll.findOne({ employee: employee._id, month })
    if (existing?.status === 'PAID') { locked++; continue }

    const [records, adjustments, advanceBalance] = await Promise.all([
      Attendance.find({ employee: employee._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).lean(),
      PayrollAdjustment.find({ employee: employee._id, month, type: { $in: ['BONUS', 'DEDUCTION'] }, status: 'OPEN' }).lean(),
      advanceBalanceFor(employee._id, month),
    ])
    const figures = calculatePayroll({ employee, month, records, adjustments, advanceBalance })

    if (existing) { Object.assign(existing, figures); await existing.save(); updated++ }
    else { await Payroll.create({ ...figures, organization: user.organization, property: employee.property, employee: employee._id, month }); created++ }
  }
  return { month, created, updated, locked }
}

export const listPayroll = async ({ user, month, propertyId }) => {
  const properties = await scopeFor(user, propertyId, 'payroll')
  const filter = { organization: user.organization, month }
  if (properties) filter.property = { $in: properties }
  const rows = await Payroll.find(filter).populate('employee', 'name designation phone').populate('property', 'name').sort({ status: 1 })
  const sum = (list, key = 'netPay') => list.reduce((t, r) => t + r[key], 0)
  return {
    payrolls: rows,
    summary: {
      count: rows.length, totalNet: sum(rows), paid: sum(rows.filter((r) => r.status === 'PAID')),
      pending: sum(rows.filter((r) => r.status === 'DRAFT')), advanceRecovered: sum(rows, 'advanceRecovered'),
    },
  }
}

// Last month's salaries for the properties this user runs salaries for. null when they run none (not an error).
export const getPayrollDue = async ({ user, propertyId }) => {
  const allowed = await allowedProperties(user, 'payroll')
  if (allowed !== null && !allowed.length) return { due: null }
  if (propertyId && allowed !== null && !allowed.includes(String(propertyId))) return { due: null }
  if (propertyId) await assertAccess(user, propertyId, 'payroll')

  const month = previousMonth(todayInIndia().slice(0, 7))
  const first = `${month}-01`
  const last = `${month}-${String(daysInMonth(month)).padStart(2, '0')}`
  const scope = propertyId ? [String(propertyId)] : allowed
  const filter = { organization: user.organization, joinDate: { $lte: last }, $or: [{ leftDate: null }, { leftDate: { $gte: first } }] }
  if (scope) filter.property = { $in: scope }
  const employees = await Employee.find(filter).select('_id').lean()
  const payrolls = await Payroll.find({ employee: { $in: employees.map((e) => e._id) }, month }).select('employee status netPay').lean()
  const calculated = new Set(payrolls.map((p) => String(p.employee)))
  const toPay = payrolls.filter((p) => p.status !== 'PAID')
  return {
    due: {
      month, employees: employees.length, paid: payrolls.length - toPay.length, toPay: toPay.length,
      toPayAmount: Math.round(toPay.reduce((t, p) => t + p.netPay, 0)),
      notCalculated: employees.filter((e) => !calculated.has(String(e._id))).length,
    },
  }
}

export const getPayroll = async ({ user, payrollId }) => {
  const payroll = await Payroll.findOne({ _id: payrollId, organization: user.organization })
    .populate('employee', 'name designation phone joinDate').populate('property', 'name city')
  if (!payroll) throw fail('Salary record not found.', 404)
  await assertAccess(user, payroll.property._id, 'payroll')
  return payroll
}

// Marks a salary as paid: settles advances / bonuses / deductions and records the money as a SALARY expense.
// Advances were already counted as expenses when given, so only the rest is recorded now.
export const payPayroll = async ({ user, payrollId, method, spentBy, reference, paidOn }) => {
  const payroll = await Payroll.findOne({ _id: payrollId, organization: user.organization }).populate('employee', 'name')
  if (!payroll) throw fail('Salary record not found.', 404)
  await assertAccess(user, payroll.property, 'payroll')
  if (payroll.status === 'PAID') throw fail('This salary is already paid.', 409)
  notAfterToday(paidOn)

  const date = paidOn || todayInIndia()
  const paidBy = payroll.netPay > 0 ? await payerFor({ organization: user.organization, propertyId: payroll.property, method, spentBy }) : null

  // Take back advances, oldest first, up to the amount shown on the slip.
  let toRecover = payroll.advanceRecovered
  const advances = await PayrollAdjustment.find({ employee: payroll.employee._id, type: 'ADVANCE', status: 'OPEN', month: { $lte: payroll.month } }).sort({ date: 1 })
  for (const advance of advances) {
    if (toRecover <= 0) break
    const take = Math.min(toRecover, advance.amount - advance.recoveredAmount)
    advance.recoveredAmount += take
    if (advance.recoveredAmount >= advance.amount) advance.status = 'APPLIED'
    await advance.save()
    toRecover -= take
  }
  await PayrollAdjustment.updateMany(
    { employee: payroll.employee._id, month: payroll.month, type: { $in: ['BONUS', 'DEDUCTION'] }, status: 'OPEN' },
    { $set: { status: 'APPLIED' } }
  )

  const expense = payroll.netPay > 0
    ? await Expense.create({
        organization: payroll.organization, property: payroll.property, category: 'SALARY', amount: Math.round(payroll.netPay),
        paymentMethod: method === 'OTHER' ? 'OTHER' : method, expenseDate: new Date(`${date}T00:00:00+05:30`),
        description: `Salary - ${payroll.employee.name} - ${payroll.month}`, paidTo: payroll.employee.name, paidBy,
        transactionNumber: method === 'CASH' ? null : reference?.slice(0, 60) || null, recordedBy: user._id,
      })
    : null

  Object.assign(payroll, { status: 'PAID', paidOn: date, paymentMethod: method, reference: reference || null, expense: expense?._id || null, paidBy: user._id })
  await payroll.save()
  const back = payroll.advanceRecovered > 0 ? ` after taking back ${rupees(payroll.advanceRecovered)} advance` : ''
  await recordChange({ user, area: 'SALARY', property: payroll.property, action: `Paid ${payroll.employee.name}'s ${monthWords(payroll.month)} salary: ${rupees(payroll.netPay)}${back}.` })
  return payroll
}
