// A Salary expense names the person and the month it is for, and never repeats a salary that is in Payroll.
import Employee from '../models/Employee.js'
import Payroll from '../models/Payroll.js'
import Property from '../models/Property.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError } from './access.js'
import { stillOwed } from './salaryMoney.js'

export const monthWords = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const salaryWords = (salaryOf) => (salaryOf?.name ? `${salaryOf.name}, ${monthWords(salaryOf.month)}` : null)

// Checks the choice and gives what is stored on the expense. `current` is the entry being changed.
export const salaryFor = async ({ organization, propertyId, employeeId, month, current = null }) => {
  if (!employeeId) throw createError('Choose the employee this salary is for.', 400)
  if (!month) throw createError('Choose the month this salary is for.', 400)
  if (month > todayInIndia().slice(0, 7)) throw createError(`${monthWords(month)} has not begun. Money given now is an advance: save it in Salary advances.`, 400)

  const employee = await Employee.findOne({ _id: employeeId, organization, property: propertyId }).select('name joinDate').lean()
  if (!employee) throw createError('Choose an employee of this property.', 400)
  if (month < employee.joinDate.slice(0, 7)) throw createError(`${employee.name} had not joined in ${monthWords(month)}.`, 400)

  const same = current?.source === 'DIRECT' && String(current.employee) === String(employeeId) && current.month === month
  const payroll = same ? null : await Payroll.findOne({ employee: employeeId, month }).select('status').lean()
  if (payroll) {
    throw createError(payroll.status === 'PAID'
      ? `${employee.name}'s ${monthWords(month)} salary is already paid in Payroll.`
      : `${employee.name}'s ${monthWords(month)} salary is waiting in Payroll. Pay it there, so it is not paid twice.`, 409)
  }
  return { employee: employee._id, name: employee.name, month, source: 'DIRECT' }
}

// The people to choose from: those working now, and apart from them those who left. What is still owed is a
// salary figure, so it goes only to those who handle salaries there.
export const salaryPeople = async ({ user, propertyId }) => {
  const mayAdd = (await accessiblePropertyIds(user, [PERMISSIONS.ADD_EXPENSES, PERMISSIONS.EDIT_EXPENSES, PERMISSIONS.MANAGE_PAYROLL])).map(String)
  if (!mayAdd.includes(String(propertyId)) || !(await Property.exists({ _id: propertyId, organization: user.organization }))) throw createError('You are not allowed to add expenses here.', 403)
  const paysHere = (await accessiblePropertyIds(user, PERMISSIONS.MANAGE_PAYROLL)).map(String).includes(String(propertyId))
  const employees = await Employee.find({ organization: user.organization, property: propertyId }).select('name designation isManager status leftDate joinDate owedAtLeaving leftMarkedAt').sort({ name: 1 }).lean()
  const owed = paysHere ? await stillOwed(employees) : new Map()
  const show = (e) => ({ _id: e._id, name: e.name, designation: e.isManager ? 'Manager' : e.designation, joinDate: e.joinDate })
  return {
    mayAddPeople: paysHere,
    working: employees.filter((e) => e.status === 'ACTIVE').map(show),
    left: employees.filter((e) => e.status === 'LEFT')
      .sort((a, b) => String(b.leftDate).localeCompare(String(a.leftDate)))
      .map((e) => ({ ...show(e), leftDate: e.leftDate, ...(paysHere ? { owed: owed.get(String(e._id)) || 0 } : {}) })),
  }
}

// Is this month's salary already in Payroll? Asked by the form, to link there before anything is saved.
export const salaryInPayroll = async ({ user, employeeId, month }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization }).select('property').lean()
  if (!employee) throw createError('Employee not found.', 404)
  const mayAdd = (await accessiblePropertyIds(user, [PERMISSIONS.ADD_EXPENSES, PERMISSIONS.EDIT_EXPENSES, PERMISSIONS.MANAGE_PAYROLL])).map(String)
  if (!mayAdd.includes(String(employee.property))) throw createError('You are not allowed to add expenses here.', 403)
  const payroll = await Payroll.findOne({ employee: employeeId, month }).select('status').lean()
  return { payroll: payroll ? { _id: payroll._id, status: payroll.status } : null }
}
