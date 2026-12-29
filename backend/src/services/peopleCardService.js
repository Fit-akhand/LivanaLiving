// Properties and managers as cards: the same figures as the home screen, gathered per property and per person.
import Allocation from '../models/Allocation.js'
import Booking, { OPEN_BOOKING_STATUSES } from '../models/Booking.js'
import Complaint from '../models/Complaint.js'
import Expense from '../models/Expense.js'
import Payment from '../models/Payment.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import Room from '../models/Room.js'
import Employee from '../models/Employee.js'
import Tenant from '../models/Tenant.js'
import '../models/User.js'
import { getDashboardHome } from '../modules/dashboard/dashboardHomeService.js'
import { monthRange } from '../utils/moneyDates.js'
import { createError, isOwner } from './access.js'
import { listManagers } from './managerDirectoryService.js'

const id = (value) => String(value?._id || value)
const countBy = (rows, key) => rows.reduce((map, row) => map.set(id(row[key]), (map.get(id(row[key])) || 0) + 1), new Map())
const OPEN_COMPLAINT = { $nin: ['RESOLVED', 'CLOSED', 'CANCELLED'] }

export const getPropertyCards = async (user) => {
  // Money and beds come from the home screen, so both always agree and follow the same permissions.
  const home = await getDashboardHome({ user })
  const ids = home.properties.map((p) => p._id)
  const scope = { organization: user.organization, property: { $in: ids } }
  const [properties, rooms, residents, managers, employees, complaints] = await Promise.all([
    Property.find({ _id: { $in: ids } }).select('name type address city state pincode status').lean(),
    Room.find({ ...scope, deletedAt: null }).select('property floor').lean(),
    Tenant.find({ ...scope, status: { $in: ['ACTIVE', 'NOTICE_PERIOD'] } }).select('property status').lean(),
    PropertyManagerAssignment.find({ property: { $in: ids }, status: 'ACTIVE' }).populate('manager', 'name phone status').lean(),
    // A manager counts at every property they look after.
    Employee.find({ organization: user.organization, status: 'ACTIVE', $or: [{ property: { $in: ids } }, { worksAt: { $in: ids } }] }).select('property worksAt').lean(),
    Complaint.find({ ...scope, status: OPEN_COMPLAINT }).select('property').lean(),
  ])
  const details = new Map(properties.map((p) => [id(p), p]))
  const roomCount = countBy(rooms, 'property')
  const residentCount = countBy(residents, 'property')
  const employeeCount = countBy(employees.flatMap((e) => [e.property, ...(e.worksAt || [])]).map((property) => ({ property })), 'property')
  const complaintCount = countBy(complaints, 'property')

  return home.properties.map((row) => {
    const key = id(row._id)
    const p = details.get(key) || {}
    return {
      ...row,
      type: p.type,
      address: p.address,
      state: p.state,
      pincode: p.pincode,
      rooms: roomCount.get(key) || 0,
      floors: new Set(rooms.filter((r) => id(r.property) === key).map((r) => r.floor)).size,
      vacant: row.vacant || 0,
      residents: residentCount.get(key) || 0,
      employees: employeeCount.get(key) || 0,
      openComplaints: complaintCount.get(key) || 0,
      // Only the owner sees who manages what; managers see their own team on the staff screen.
      managers: managers.filter((a) => id(a.property) === key && a.manager?.status === 'ACTIVE').map((a) => ({ _id: a.manager._id, name: a.manager.name, phone: a.manager.phone })),
    }
  })
}

const between = () => {
  const { start, end } = monthRange()
  return { $gte: start, $lt: end }
}

export const getManagerCards = async (owner) => {
  const { managers, invitations } = await listManagers({ owner })
  const managerIds = managers.map((m) => m._id)
  const properties = await getPropertyCards(owner)
  const byProperty = new Map(properties.map((p) => [id(p._id), p]))
  const mine = { organization: owner.organization }
  const month = between()
  const [verified, expenses, bookings, moveIns] = await Promise.all([
    Payment.find({ ...mine, verifiedBy: { $in: managerIds }, verifiedAt: month }).select('verifiedBy amount').lean(),
    // What they spent themselves, whoever entered it.
    Expense.find({ ...mine, 'paidBy.user': { $in: managerIds }, status: 'ACTIVE', expenseDate: month }).select('paidBy amount').lean().then((rows) => rows.map((e) => ({ spender: e.paidBy.user, amount: e.amount }))),
    Booking.find({ ...mine, createdBy: { $in: managerIds }, createdAt: month }).select('createdBy').lean(),
    Booking.find({ ...mine, checkedInBy: { $in: managerIds }, status: 'COMPLETED', updatedAt: month }).select('checkedInBy').lean(),
  ])
  const total = (rows, key, who) => rows.filter((r) => id(r[key]) === who).reduce((sum, r) => sum + r.amount, 0)

  return {
    invitations,
    managers: managers.map((m) => {
      const key = id(m._id)
      const places = m.properties.filter((p) => p.status === 'ACTIVE').map((p) => byProperty.get(id(p._id))).filter(Boolean)
      const add = (field) => places.reduce((sum, p) => sum + (p[field] || 0), 0)
      return {
        ...m,
        looksAfter: { residents: add('residents'), vacant: add('vacant'), beds: add('beds'), dues: add('dues'), collection: add('collection'), openComplaints: add('openComplaints') },
        thisMonth: {
          verified: total(verified, 'verifiedBy', key),
          verifiedCount: verified.filter((r) => id(r.verifiedBy) === key).length,
          expenses: total(expenses, 'spender', key),
          bookings: bookings.filter((r) => id(r.createdBy) === key).length,
          moveIns: moveIns.filter((r) => id(r.checkedInBy) === key).length,
        },
        permissionCount: new Set(m.properties.flatMap((p) => p.permissions)).size,
      }
    }),
  }
}

// The last things one manager did, newest first.
export const getManagerActivity = async (owner, managerId) => {
  if (!isOwner(owner)) throw createError('Only the owner can see this.', 403)
  const { managers } = await listManagers({ owner })
  if (!managers.some((m) => id(m._id) === managerId)) throw createError('Manager not found.', 404)
  const mine = { organization: owner.organization }
  const [payments, expenses, bookings] = await Promise.all([
    Payment.find({ ...mine, verifiedBy: managerId }).sort({ verifiedAt: -1 }).limit(8).populate('tenant', 'name').select('tenant amount verifiedAt').lean(),
    Expense.find({ ...mine, recordedBy: managerId, status: 'ACTIVE' }).sort({ createdAt: -1 }).limit(8).select('category amount createdAt description').lean(),
    Booking.find({ ...mine, createdBy: managerId }).sort({ createdAt: -1 }).limit(8).select('guest.name status createdAt').lean(),
  ])
  return {
    openBookings: await Booking.countDocuments({ ...mine, createdBy: managerId, status: { $in: OPEN_BOOKING_STATUSES } }),
    activeStays: await Allocation.countDocuments({ ...mine, createdBy: managerId, status: 'ACTIVE' }),
    items: [
      ...payments.map((p) => ({ _id: p._id, kind: 'PAYMENT', title: `Verified payment from ${p.tenant?.name || 'a resident'}`, amount: p.amount, at: p.verifiedAt, to: `/payments/${p._id}` })),
      ...expenses.map((e) => ({ _id: e._id, kind: 'EXPENSE', title: `Recorded ${String(e.category).toLowerCase().replaceAll('_', ' ')} expense`, note: e.description, amount: e.amount, at: e.createdAt, to: `/expenses/${e._id}` })),
      ...bookings.map((b) => ({ _id: b._id, kind: 'BOOKING', title: `Booked ${b.guest?.name || 'a resident'}`, note: String(b.status).toLowerCase(), at: b.createdAt, to: `/bookings/${b._id}` })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 12),
  }
}
