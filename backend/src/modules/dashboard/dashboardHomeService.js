// Everything the owner's and manager's home screen shows, in one answer. Each part is counted only over
// the properties where this user holds the matching permission, and is left out when they hold it nowhere.
import Allocation from '../../models/Allocation.js'
import Announcement from '../../models/Announcement.js'
import Bed from '../../models/Bed.js'
import Booking, { OPEN_BOOKING_STATUSES } from '../../models/Booking.js'
import Complaint from '../../models/Complaint.js'
import Employee from '../../models/Employee.js'
import Enquiry from '../../models/Enquiry.js'
import Expense from '../../models/Expense.js'
import Payment from '../../models/Payment.js'
import Property from '../../models/Property.js'
import RentDue from '../../models/RentDue.js'
import Room from '../../models/Room.js'
import '../../models/Tenant.js'
import Tenant from '../../models/Tenant.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { accessiblePropertyIds, createError, isOwner } from '../../services/access.js'
import { listEndingAgreements } from '../../services/agreementEndingService.js'
import { heldBedIds } from '../../services/bookingHolds.js'
import { bedMapState } from '../../utils/bedMapRules.js'
import { collectionRows, rentCollectedIn, securityReceivedIn } from '../../services/monthlyCollection.js'
import { currentMonth, dayRange, monthRange } from '../../utils/moneyDates.js'
import { addDays, todayInIndia } from '../../utils/passRules.js'

const UNPAID = ['PENDING', 'PARTIAL', 'OVERDUE']
const CLOSED_COMPLAINTS = ['RESOLVED', 'CLOSED', 'CANCELLED']
const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + (row[key] || 0), 0)
const dayOf = (value) => todayInIndia(new Date(value))
const id = (value) => String(value?._id || value)

const previousMonth = (month) => {
  const [year, number] = month.split('-').map(Number)
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`
}
const daysIn = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()

// The days being looked at, and the same stretch of the month before it. A month still running is compared
// with the same number of days, not with a whole month.
export const periodFor = (month, today = todayInIndia()) => {
  const running = month === today.slice(0, 7)
  const lastDay = running ? Number(today.slice(8)) : daysIn(month)
  const before = previousMonth(month)
  const beforeLast = running ? Math.min(lastDay, daysIn(before)) : daysIn(before)
  const pad = (n) => String(n).padStart(2, '0')
  return {
    month,
    running,
    days: Array.from({ length: lastDay }, (_, i) => `${month}-${pad(i + 1)}`),
    previous: { month: before, from: `${before}-01`, to: `${before}-${pad(beforeLast)}` },
  }
}

const between = (from, to) => ({ $gte: dayRange(from).start, $lt: dayRange(to).end })

export const getDashboardHome = async ({ user, propertyId = null, month = currentMonth() }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  if (month > currentMonth()) throw createError('Choose this month or an earlier one.', 400)

  const scopeFor = async (permission) => {
    const allowed = await accessiblePropertyIds(user, permission)
    return propertyId ? allowed.filter((p) => id(p) === String(propertyId)) : allowed
  }
  const everything = await scopeFor(null)
  if (propertyId && !everything.length) throw createError('You are not authorized to access this property.', 403)

  const [payIds, dueIds, expenseIds, roomIds, tenantIds, complaintIds, bookingIds, staffIds] = await Promise.all([
    scopeFor(PERMISSIONS.VIEW_PAYMENTS),
    // As on the room map and tenant cards: managers see pending rent through the payments permission.
    scopeFor([PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS]),
    scopeFor(PERMISSIONS.VIEW_EXPENSES),
    scopeFor(PERMISSIONS.VIEW_ROOMS),
    scopeFor(PERMISSIONS.VIEW_TENANTS),
    scopeFor(PERMISSIONS.VIEW_COMPLAINTS),
    scopeFor([PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]),
    scopeFor(PERMISSIONS.VIEW_STAFF),
  ])
  const scoped = (ids) => ({ organization: user.organization, property: { $in: ids } })
  const properties = await Property.find({ _id: { $in: everything }, organization: user.organization }).select('name city').sort({ name: 1 }).lean()
  const propertyName = new Map(properties.map((p) => [id(p), p.name]))

  const period = periodFor(month)
  const today = todayInIndia()
  const first = period.days[0]
  const last = period.days.at(-1)

  // ── Money ──────────────────────────────────────────
  const received = (from, to) => Payment.find({ ...scoped(payIds), status: 'VERIFIED', paymentDate: between(from, to) }).select('property amount paymentDate').lean()
  const spent = (from, to) => Expense.find({ ...scoped(expenseIds), status: 'ACTIVE', expenseDate: between(from, to) }).select('property amount expenseDate').lean()

  const [paid, paidBefore, paidRecentDays, waiting, costs, costsBefore, costsToday, unpaid] = await Promise.all([
    payIds.length ? received(first, last) : [],
    payIds.length ? received(period.previous.from, period.previous.to) : [],
    payIds.length ? received(addDays(today, -1), today) : [],
    payIds.length ? Payment.find({ ...scoped(payIds), status: 'PENDING' }).select('amount').lean() : [],
    expenseIds.length ? spent(first, last) : [],
    expenseIds.length ? spent(period.previous.from, period.previous.to) : [],
    expenseIds.length ? spent(today, today) : [],
    dueIds.length ? RentDue.find({ ...scoped(dueIds), status: { $in: UNPAID }, billingMonth: { $lte: month } }).select('property tenant amount paidAmount dueDate billingMonth status').lean() : [],
  ])

  const owed = unpaid
    .map((d) => ({ ...d, left: d.amount - d.paidAmount, overdue: d.status === 'OVERDUE' || dayOf(d.dueDate) < today }))
    .filter((d) => d.left > 0)

  const perDay = (rows, key) => {
    const totals = new Map()
    for (const row of rows) totals.set(dayOf(row[key]), (totals.get(dayOf(row[key])) || 0) + row.amount)
    return totals
  }
  const inByDay = perDay(paid, 'paymentDate')
  const outByDay = perDay(costs, 'expenseDate')

  // Rent collected is the rent paid for a month's bills, whenever it came in. Security is held for residents
  // and given back, so it is shown apart and never counted as income. A running month is set against the
  // same days of the month before.
  const [rows, rowsBefore] = payIds.length
    ? await Promise.all([
        collectionRows({ organization: user.organization, propertyIds: payIds, months: [month] }),
        collectionRows({ organization: user.organization, propertyIds: payIds, months: [period.previous.month], until: period.running ? period.previous.to : null }),
      ])
    : [[], []]
  const collection = payIds.length
    ? {
        total: rentCollectedIn(rows, month),
        previous: rentCollectedIn(rowsBefore, period.previous.month),
        security: securityReceivedIn(rows, month),
        today: sum(paidRecentDays.filter((p) => dayOf(p.paymentDate) === today)),
        yesterday: sum(paidRecentDays.filter((p) => dayOf(p.paymentDate) !== today)),
        waiting: { count: waiting.length, amount: sum(waiting) },
      }
    : null
  const expenses = expenseIds.length ? { total: sum(costs), previous: sum(costsBefore), today: sum(costsToday) } : null
  const dues = dueIds.length
    ? {
        // Only bills due up to the month chosen at the top, not later ones.
        total: sum(owed, 'left'),
        byMonth: sum(owed, 'left'),
        month: sum(owed.filter((d) => d.billingMonth === month), 'left'),
        overdue: sum(owed.filter((d) => d.overdue), 'left'),
        overdueTenants: new Set(owed.filter((d) => d.overdue).map((d) => id(d.tenant))).size,
      }
    : null

  // ── Beds, people and work ──────────────────────────
  const [rooms, beds, allocations, held, tenants, complaints, bookings, employees, enquiries] = await Promise.all([
    roomIds.length ? Room.find({ ...scoped(roomIds), deletedAt: null }).select('property floor status').lean() : [],
    roomIds.length ? Bed.find({ ...scoped(roomIds), deletedAt: null }).select('property room status').lean() : [],
    roomIds.length ? Allocation.find({ ...scoped(roomIds), status: 'ACTIVE' }).select('bed tenant').populate('tenant', 'status').lean() : [],
    Promise.all(roomIds.map((p) => heldBedIds(p))),
    tenantIds.length ? Tenant.find({ ...scoped(tenantIds), status: { $in: ['ACTIVE', 'NOTICE_PERIOD'] } }).select('status').lean() : [],
    complaintIds.length ? Complaint.find({ ...scoped(complaintIds), status: { $nin: CLOSED_COMPLAINTS } }).select('priority').lean() : [],
    bookingIds.length ? Booking.countDocuments({ ...scoped(bookingIds), status: { $in: OPEN_BOOKING_STATUSES } }) : 0,
    staffIds.length ? Employee.countDocuments({ ...scoped(staffIds), status: 'ACTIVE' }) : 0,
    bookingIds.length ? Enquiry.countDocuments({ ...scoped(bookingIds), status: 'NEW' }) : 0,
  ])

  const roomById = new Map(rooms.map((r) => [id(r), r]))
  const resident = new Map(allocations.map((a) => [id(a.bed), a.tenant]))
  const heldBeds = new Set(held.flatMap((set) => [...set]))
  const blank = () => ({ total: 0, occupied: 0, vacant: 0, reserved: 0, maintenance: 0 })
  const bedTotals = blank()
  const bedsByProperty = new Map()
  for (const bed of beds) {
    const state = bedMapState({ roomStatus: roomById.get(id(bed.room))?.status, bedStatus: bed.status, resident: resident.get(id(bed)), held: heldBeds.has(id(bed)) })
    const group = { OCCUPIED: 'occupied', VACATING: 'occupied', VACANT: 'vacant', BOOKED: 'reserved', MAINTENANCE: 'maintenance' }[state]
    if (!group) continue // beds not in use are not counted
    if (!bedsByProperty.has(id(bed.property))) bedsByProperty.set(id(bed.property), blank())
    for (const counts of [bedTotals, bedsByProperty.get(id(bed.property))]) {
      counts.total += 1
      counts[group] += 1
    }
  }
  const percent = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0)

  // ── Lists ──────────────────────────────────────────
  const recent = payIds.length
    ? await Payment.find({ ...scoped(payIds), status: 'VERIFIED', paymentDate: between(first, last) })
        .sort({ paymentDate: -1, verifiedAt: -1 }).limit(5).populate('tenant', 'name').select('tenant property amount method paymentDate').lean()
    : []

  const byTenant = new Map()
  for (const due of owed) {
    const key = id(due.tenant)
    const row = byTenant.get(key) || { tenant: key, property: id(due.property), amount: 0, since: due.dueDate, overdue: false }
    row.amount += due.left
    row.overdue ||= due.overdue
    if (due.dueDate < row.since) row.since = due.dueDate
    byTenant.set(key, row)
  }
  const top = [...byTenant.values()].sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.amount - a.amount).slice(0, 5)

  const listed = [...recent.map((p) => id(p.tenant)), ...top.map((d) => d.tenant)]
  const [people, places] = await Promise.all([
    Tenant.find({ _id: { $in: listed }, organization: user.organization }).select('name').lean(),
    Allocation.find({ tenant: { $in: listed }, organization: user.organization, status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
  ])
  const nameById = new Map(people.map((t) => [id(t), t.name]))
  const placeByTenant = new Map(places.map((a) => [id(a.tenant), a.room && a.bed ? `Room ${a.room.roomNumber} · Bed ${a.bed.bedNumber}` : null]))
  const person = (tenant) => ({ _id: tenant, name: nameById.get(tenant) || 'Resident', place: placeByTenant.get(tenant) || null })

  const [announcement, endings] = await Promise.all([
    Announcement.findOne({ ...scoped(everything), status: 'PUBLISHED' }).sort({ publishedAt: -1, createdAt: -1 }).select('title message publishedAt createdAt').lean(),
    tenantIds.length ? listEndingAgreements({ user, propertyId }).catch(() => null) : null,
  ])

  const propertyRows = properties.map((p) => {
    const key = id(p)
    const counts = bedsByProperty.get(key) || blank()
    const mine = (rows) => rows.filter((row) => id(row.property) === key)
    return {
      _id: p._id,
      name: p.name,
      city: p.city,
      ...(roomIds.some((r) => id(r) === key) ? { occupancy: percent(counts.occupied, counts.total), occupied: counts.occupied, beds: counts.total, vacant: counts.vacant } : {}),
      ...(payIds.some((r) => id(r) === key) ? { collection: rentCollectedIn(rows, month, key) } : {}),
      ...(dueIds.some((r) => id(r) === key) ? { dues: sum(mine(owed), 'left') } : {}),
    }
  })

  return {
    today,
    period: { month, running: period.running, from: first, to: last, previous: period.previous },
    owner: isOwner(user),
    collection,
    expenses,
    dues,
    // Net income: rent collected minus what was spent. Security never goes into it.
    net: collection && expenses ? { total: collection.total - expenses.total, previous: collection.previous - expenses.previous } : null,
    series: collection || expenses ? period.days.map((day) => ({ day, ...(collection ? { collection: inByDay.get(day) || 0 } : {}), ...(expenses ? { expenses: outByDay.get(day) || 0 } : {}) })) : [],
    portfolio: { properties: properties.length, cities: new Set(properties.map((p) => p.city).filter(Boolean)).size },
    beds: roomIds.length ? { ...bedTotals, rooms: rooms.length, floors: new Set(rooms.map((r) => `${id(r.property)}:${r.floor}`)).size, occupancy: percent(bedTotals.occupied, bedTotals.total) } : null,
    tenants: tenantIds.length ? { staying: tenants.length, notice: tenants.filter((t) => t.status === 'NOTICE_PERIOD').length } : null,
    complaints: complaintIds.length ? { open: complaints.length, high: complaints.filter((c) => ['HIGH', 'URGENT'].includes(c.priority)).length } : null,
    bookings: bookingIds.length ? { open: bookings, newEnquiries: enquiries } : null,
    // Employees are on the payroll and do not sign in; managers are the only team members who sign in.
    employees: staffIds.length ? { active: employees } : null,
    agreements: endings ? endings.counts : null,
    properties: propertyRows,
    recentCollections: recent.map((p) => ({ _id: p._id, amount: p.amount, method: p.method, date: p.paymentDate, property: propertyName.get(id(p.property)) || null, tenant: person(id(p.tenant)) })),
    topDues: top.map((d) => ({ amount: d.amount, since: d.since, overdue: d.overdue, property: propertyName.get(d.property) || null, tenant: person(d.tenant) })),
    announcement: announcement ? { title: announcement.title, message: announcement.message, date: announcement.publishedAt || announcement.createdAt } : null,
  }
}
