// Who paid an expense. Online money always carries the one name set in Rent rules; cash carries the person
// who spent it: the owner, or a manager or employee of that property.
import Employee from '../models/Employee.js'
import Expense from '../models/Expense.js'
import FinanceSettings from '../models/FinanceSettings.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'
import User from '../models/User.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { isOnline, payerKey } from '../utils/expenseRules.js'
import { accessiblePropertyIds, createError } from './access.js'

export const onlinePayerName = async (organization) =>
  (await FinanceSettings.findOne({ organization }).select('onlinePayerName').lean())?.onlinePayerName || null

// Everyone whose cash may be spent at this property, each person once.
export const peopleOf = async ({ organization, propertyId }) => {
  const here = { property: propertyId, status: 'ACTIVE' }
  const [managing, team, employees, owners] = await Promise.all([
    PropertyManagerAssignment.find(here).select('manager').lean(),
    StaffAssignment.find(here).select('staff').lean(),
    Employee.find({ ...here, organization }).select('name user').sort({ name: 1 }).lean(),
    User.find({ organization, role: 'BUSINESS_OWNER', status: 'ACTIVE', isSupport: { $ne: true } }).select('name').lean(),
  ])
  const accounts = await User.find({ _id: { $in: [...managing.map((m) => m.manager), ...team.map((t) => t.staff)] }, organization }).select('name role').sort({ name: 1 }).lean()
  const people = [
    ...owners.map((u) => ({ kind: 'OWNER', user: u._id, name: u.name })),
    ...accounts.map((u) => ({ kind: u.role === 'PROPERTY_MANAGER' ? 'MANAGER' : 'EMPLOYEE', user: u._id, name: u.name })),
  ]
  const known = new Set(people.map((p) => String(p.user)))
  people.push(...employees.filter((e) => !e.user || !known.has(String(e.user))).map((e) => ({ kind: 'EMPLOYEE', employee: e._id, name: e.name })))
  return people
}

// `spentBy` is a key from the list above. Null means "not written", which only other ways of paying may be.
export const payerFor = async ({ organization, propertyId, method, spentBy }) => {
  if (isOnline(method)) {
    const name = await onlinePayerName(organization)
    return name ? { kind: 'ONLINE', user: null, employee: null, name } : null
  }
  if (!spentBy) {
    if (method === 'CASH') throw createError('Choose who spent the cash.', 400)
    return null
  }
  const person = (await peopleOf({ organization, propertyId })).find((p) => payerKey(p) === spentBy)
  if (!person) throw createError('Choose the owner, or a manager or employee of this property.', 400)
  return { user: null, employee: null, ...person }
}

const MAY_ASK = [PERMISSIONS.ADD_EXPENSES, PERMISSIONS.EDIT_EXPENSES, PERMISSIONS.VIEW_EXPENSES, PERMISSIONS.MANAGE_PAYROLL]

// The choices on the forms (one property), names only.
export const payerChoices = async ({ user, propertyId }) => {
  const allowed = (await accessiblePropertyIds(user, MAY_ASK)).map(String)
  if (!allowed.includes(String(propertyId))) throw createError('You are not allowed to see this property’s expenses.', 403)
  const people = await peopleOf({ organization: user.organization, propertyId })
  return { online: await onlinePayerName(user.organization), people: people.map((p) => ({ id: payerKey(p), name: p.name, kind: p.kind })) }
}

// The choices of the "who paid" filter: only those who appear on an entry, also after they left.
export const payersUsed = async ({ user, propertyId }) => {
  const allowed = await accessiblePropertyIds(user, PERMISSIONS.VIEW_EXPENSES)
  const wanted = propertyId ? allowed.filter((id) => String(id) === String(propertyId)) : allowed
  if (propertyId && !wanted.length) throw createError('You are not authorized to view expenses for this property.', 403)
  const rows = await Expense.aggregate([
    { $match: { organization: user.organization, property: { $in: wanted }, status: 'ACTIVE' } },
    { $sort: { createdAt: 1 } },
    { $group: { _id: { kind: { $eq: ['$paidBy.kind', 'ONLINE'] }, user: '$paidBy.user', employee: '$paidBy.employee' }, paidBy: { $last: '$paidBy' } } },
  ])
  const payers = rows.map(({ paidBy }) => ({ id: payerKey(paidBy), name: paidBy?.name || null, kind: paidBy?.kind || null }))
  const unique = [...new Map(payers.map((p) => [p.id, p])).values()]
  return { payers: unique.sort((a, b) => (a.id === 'none') - (b.id === 'none') || String(a.name).localeCompare(String(b.name))) }
}

// The filter as a database condition.
export const payerFilter = (payer) => {
  if (!payer) return {}
  if (payer === 'none') return { 'paidBy.kind': null }
  if (payer === 'online') return { 'paidBy.kind': 'ONLINE' }
  const [kind, id] = payer.split(':')
  return { [`paidBy.${kind}`]: id }
}
