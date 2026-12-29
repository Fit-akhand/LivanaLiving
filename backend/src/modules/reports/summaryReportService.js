// One report screen: who has paid, whose papers and agreements are in order, and how money and beds stand.
// Each section covers only the properties where this user holds the matching permission.
import Advance from '../../models/Advance.js'
import Allocation from '../../models/Allocation.js'
import Bed from '../../models/Bed.js'
import Booking from '../../models/Booking.js'
import Complaint from '../../models/Complaint.js'
import Deposit from '../../models/Deposit.js'
import Enquiry from '../../models/Enquiry.js'
import Expense from '../../models/Expense.js'
import Payment from '../../models/Payment.js'
import Property from '../../models/Property.js'
import RentDue from '../../models/RentDue.js'
import Room from '../../models/Room.js'
import SignedDocument from '../../models/SignedDocument.js'
import Tenant from '../../models/Tenant.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { accessiblePropertyIds, createError } from '../../services/access.js'
import { pendingOf, pendingTotals } from '../../services/pendingService.js'
import { heldBedIds } from '../../services/bookingHolds.js'
import { collectionRows, rentCollectedIn, securityReceivedIn } from '../../services/monthlyCollection.js'
import { bedMapState } from '../../utils/bedMapRules.js'
import { currentMonth, monthRange } from '../../utils/moneyDates.js'
import { todayInIndia } from '../../utils/passRules.js'
import { daysBetween, endingGroupFor, LATE_GROUPS, lateGroupFor, monthsUpTo, previousMonth, rentState } from './reportRules.js'

export { endingGroupFor, monthsUpTo, rentState } from './reportRules.js'

const id = (value) => String(value?._id || value)
const count = (rows, key) => rows.reduce((totals, row) => ({ ...totals, [row[key]]: (totals[row[key]] || 0) + 1 }), {})
const day = (value) => todayInIndia(new Date(value))
const sumOf = (rows, key = 'amount') => rows.reduce((total, r) => total + (r[key] || 0), 0)
const LIVING = ['ACTIVE', 'NOTICE_PERIOD']

export const getSummaryReport = async ({ user, propertyId = null, month = currentMonth() }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const scopeFor = async (permission) => {
    const allowed = await accessiblePropertyIds(user, permission)
    return propertyId ? allowed.filter((p) => id(p) === String(propertyId)) : allowed
  }
  if (propertyId && !(await scopeFor(null)).length) throw createError('You are not authorized to access this property.', 403)

  const [tenantIds, paperIds, dueIds, payIds, expenseIds, complaintIds, bookingIds, roomIds] = await Promise.all([
    scopeFor(PERMISSIONS.VIEW_TENANTS),
    scopeFor([PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_DOCUMENTS]),
    scopeFor([PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS]),
    scopeFor(PERMISSIONS.VIEW_PAYMENTS),
    scopeFor(PERMISSIONS.VIEW_EXPENSES),
    scopeFor(PERMISSIONS.VIEW_COMPLAINTS),
    scopeFor([PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]),
    scopeFor(PERMISSIONS.VIEW_ROOMS),
  ])
  const scoped = (ids) => ({ organization: user.organization, property: { $in: ids } })
  const today = todayInIndia()
  const running = month === today.slice(0, 7)
  const before = previousMonth(month)
  const properties = await Property.find({ organization: user.organization }).select('name').sort({ name: 1 }).lean()
  const propertyName = new Map(properties.map((p) => [id(p), p.name]))
  // A table per property only makes sense for "All properties" with more than one to compare.
  const perProperty = (ids) => (!propertyId && ids.length > 1 ? properties.filter((p) => ids.some((x) => id(x) === id(p))) : null)

  // Only the people living there now and anyone billed for the month, never everyone who ever lived there.
  const [dues, duesBefore] = dueIds.length
    ? await Promise.all([
        RentDue.find({ ...scoped(dueIds), billingMonth: month, status: { $ne: 'CANCELLED' } }).select('tenant property amount paidAmount dueDate status').lean(),
        RentDue.find({ ...scoped(dueIds), billingMonth: before, status: { $ne: 'CANCELLED' } }).select('amount paidAmount').lean(),
      ])
    : [[], []]
  const everyone = [...new Set([...tenantIds, ...paperIds, ...dueIds].map(id))]
  const [tenants, stays] = everyone.length
    ? await Promise.all([
        Tenant.find({ ...scoped(everyone), $or: [{ status: { $in: LIVING } }, { _id: { $in: dues.map((d) => d.tenant) } }] })
          .select('name phone property status moveInDate agreementEndDate kyc.status kyc.documents.kind kyc.police.status').lean(),
        Allocation.find({ ...scoped(everyone), status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
      ])
    : [[], []]
  const place = new Map(stays.map((a) => [id(a.tenant), a.room && a.bed ? `${a.room.roomNumber} · ${a.bed.bedNumber}` : null]))
  const tenantById = new Map(tenants.map((t) => [id(t), t]))
  const living = (ids) => {
    const allowed = new Set(ids.map(id))
    return tenants.filter((t) => allowed.has(id(t.property)) && LIVING.includes(t.status))
  }
  const who = (tenantId) => {
    const t = tenantById.get(id(tenantId))
    return { tenantId: id(tenantId), name: t?.name || 'Resident', phone: t?.phone || null, property: propertyName.get(id(t?.property)) || null, place: place.get(id(tenantId)) || null }
  }

  // ── Rent: who has paid for the month ───────────────
  let rent = null
  if (dueIds.length) {
    const rows = dues.map((d) => {
      const due = day(d.dueDate)
      const balance = Math.max(0, d.amount - d.paidAmount)
      const late = balance > 0 ? Math.max(0, daysBetween(due, today)) : 0
      return {
        ...who(d.tenant), propertyId: id(d.property), amount: d.amount, paid: d.paidAmount, balance, dueDate: d.dueDate,
        state: rentState({ amount: d.amount, paid: d.paidAmount, overdue: d.status === 'OVERDUE' || due < today }),
        daysLate: late, late: lateGroupFor(late),
      }
    })
    const billed = new Set(rows.map((r) => r.tenantId))
    // Living there but with no rent raised for the month.
    for (const t of living(dueIds)) if (!billed.has(id(t))) rows.push({ ...who(t._id), propertyId: id(t.property), amount: 0, paid: 0, balance: 0, dueDate: null, state: 'NOT_BILLED', daysLate: 0, late: null })
    const total = (key, list = rows) => sumOf(list, key)
    // With no rent created for this month, the screen offers the latest earlier month that has some.
    const earlier = dues.length ? null : await RentDue.findOne({ ...scoped(dueIds), billingMonth: { $lt: month }, status: { $ne: 'CANCELLED' } }).sort({ billingMonth: -1 }).select('billingMonth').lean()
    const lateRows = (g) => rows.filter((r) => r.late === g)
    const overdueOf = (list) => new Set(list.filter((r) => r.state === 'OVERDUE').map((r) => r.tenantId)).size
    const byProperty = perProperty(dueIds)?.map((p) => {
      const mine = rows.filter((r) => r.propertyId === id(p))
      return { property: p.name, rent: total('amount', mine), collected: total('paid', mine), pending: total('balance', mine), overdue: overdueOf(mine) }
    }) || null
    rent = {
      raised: dues.length, hasRent: dues.length > 0, earlierMonth: earlier?.billingMonth || null, lastRentMonth: earlier?.billingMonth || null,
      counts: count(rows, 'state'), billed: total('amount'), collected: total('paid'), pending: total('balance'),
      // Last month's whole figures; while this month runs, part of a month is set against a whole one.
      previous: { month: before, billed: sumOf(duesBefore), collected: sumOf(duesBefore, 'paidAmount') },
      late: Object.fromEntries(LATE_GROUPS.map((g) => [g, { count: lateRows(g).length, amount: total('balance', lateRows(g)) }])),
      byProperty,
      rows: rows.map(({ propertyId: _p, ...r }) => r).sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)),
    }
  }

  // ── Papers ─────────────────────────────────────────
  let documents = null
  if (paperIds.length) {
    const rows = living(paperIds).map((t) => {
      const kinds = new Set((t.kyc?.documents || []).map((d) => d.kind))
      return { ...who(t._id), state: t.kyc?.status || 'NOT_STARTED', photo: kinds.has('PHOTO'), idProof: kinds.has('ID_FRONT'), police: t.kyc?.police?.status || 'NOT_STARTED' }
    })
    documents = { total: rows.length, counts: count(rows, 'state'), police: count(rows, 'police'), noPhoto: rows.filter((r) => !r.photo).length, noId: rows.filter((r) => !r.idProof).length, rows: rows.sort((a, b) => a.name.localeCompare(b.name)) }
  }

  // ── Agreements ─────────────────────────────────────
  let agreements = null
  if (tenantIds.length) {
    const residents = living(tenantIds)
    const signed = await SignedDocument.find({ organization: user.organization, tenant: { $in: residents.map((t) => t._id) }, kind: 'AGREEMENT', status: { $ne: 'CANCELLED' } }).select('tenant status createdAt').sort({ createdAt: 1 }).lean()
    const latest = new Map()
    for (const doc of signed) if (latest.get(id(doc.tenant)) !== 'COMPLETED') latest.set(id(doc.tenant), doc.status)
    const STATE = { COMPLETED: 'SIGNED', TENANT_SIGNED: 'AWAITING_COUNTERSIGN', SENT: 'AWAITING_RESIDENT', DRAFT: 'NOT_MADE' }
    const rows = residents.map((t) => {
      const end = t.agreementEndDate ? day(t.agreementEndDate) : null
      return { ...who(t._id), state: STATE[latest.get(id(t))] || 'NOT_MADE', endDate: end, ending: endingGroupFor(end, today) }
    })
    agreements = { total: rows.length, counts: count(rows, 'state'), ending: count(rows, 'ending'), rows: rows.sort((a, b) => (a.endDate || '9999').localeCompare(b.endDate || '9999')) }
  }

  // ── Money over six months ──────────────────────────
  // Rent collected is rent paid for a month's bills, whenever it came in. Security is held for residents and
  // given back, so it is shown apart and never counted in "Left".
  const months = monthsUpTo(month)
  const range = { $gte: monthRange(months[0]).start, $lt: monthRange(month).end }
  const [payments, expenses, collected, advances] = await Promise.all([
    payIds.length ? Payment.find({ ...scoped(payIds), status: 'VERIFIED', paymentDate: range }).select('amount method paymentDate').lean() : [],
    expenseIds.length ? Expense.find({ ...scoped(expenseIds), status: 'ACTIVE', expenseDate: range }).select('property amount category expenseDate').lean() : [],
    payIds.length ? collectionRows({ organization: user.organization, propertyIds: payIds, months }) : [],
    payIds.length ? Advance.find({ ...scoped(payIds), status: 'ACTIVE' }).select('amount receivedOn balance applied.amount applied.at returns.amount returns.returnedOn').lean() : [],
  ])
  // Advance rent: what came in, what paid rent and what was given back in the month, and what is held now.
  const advance = advances.length
    ? {
        received: sumOf(advances.filter((a) => String(a.receivedOn).startsWith(month))),
        used: sumOf(advances.flatMap((a) => a.applied || []).filter((x) => day(x.at).startsWith(month))),
        returned: sumOf(advances.flatMap((a) => a.returns || []).filter((x) => String(x.returnedOn).startsWith(month))),
        heldNow: advances.reduce((total, a) => total + (a.balance || 0), 0),
      }
    : null
  const inMonth = (rows, key, m) => rows.filter((r) => day(r[key]).startsWith(m))
  const grouped = (rows, key) => Object.entries(rows.reduce((totals, r) => ({ ...totals, [r[key]]: (totals[r[key]] || 0) + r.amount }), {})).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount)
  const moneyIds = [...new Set([...payIds, ...expenseIds].map(id))]
  const money = payIds.length || expenseIds.length
    ? {
        months: months.map((m) => ({
          month: m,
          ...(payIds.length ? { rent: rentCollectedIn(collected, m), security: securityReceivedIn(collected, m) } : {}),
          ...(expenseIds.length ? { expenses: sumOf(inMonth(expenses, 'expenseDate', m)) } : {}),
        })),
        byCategory: grouped(inMonth(expenses, 'expenseDate', month), 'category'),
        byMethod: grouped(inMonth(payments, 'paymentDate', month), 'method'),
        byProperty: perProperty(moneyIds)?.map((p) => ({
          property: p.name,
          ...(payIds.some((x) => id(x) === id(p)) ? { rent: rentCollectedIn(collected, month, id(p)), security: securityReceivedIn(collected, month, id(p)) } : {}),
          ...(expenseIds.some((x) => id(x) === id(p)) ? { spent: sumOf(inMonth(expenses, 'expenseDate', month).filter((e) => id(e.property) === id(p))) } : {}),
        })) || null,
        advance,
      }
    : null

  // ── Beds and security ──────────────────────────────
  let beds = null
  if (roomIds.length) {
    const [rooms, bedRows, allocations, held] = await Promise.all([
      Room.find({ ...scoped(roomIds), deletedAt: null }).select('property status').lean(),
      Bed.find({ ...scoped(roomIds), deletedAt: null }).select('property room status').lean(),
      Allocation.find({ ...scoped(roomIds), status: 'ACTIVE' }).select('bed tenant').populate('tenant', 'status').lean(),
      Promise.all(roomIds.map((p) => heldBedIds(p))),
    ])
    const roomStatus = new Map(rooms.map((r) => [id(r), r.status]))
    const resident = new Map(allocations.map((a) => [id(a.bed), a.tenant]))
    const heldBeds = new Set(held.flatMap((set) => [...set].map(String)))
    const blank = () => ({ total: 0, occupied: 0, notice: 0, vacant: 0, booked: 0, maintenance: 0 })
    const totals = blank()
    const byId = new Map()
    for (const bed of bedRows) {
      const state = bedMapState({ roomStatus: roomStatus.get(id(bed.room)), bedStatus: bed.status, resident: resident.get(id(bed)), held: heldBeds.has(id(bed)) })
      const group = { OCCUPIED: 'occupied', VACATING: 'occupied', VACANT: 'vacant', BOOKED: 'booked', MAINTENANCE: 'maintenance' }[state]
      if (!group) continue // beds not in use are not counted
      if (!byId.has(id(bed.property))) byId.set(id(bed.property), blank())
      for (const c of [totals, byId.get(id(bed.property))]) {
        c.total += 1
        c[group] += 1
        if (state === 'VACATING') c.notice += 1
      }
    }
    beds = { ...totals, byProperty: perProperty(roomIds)?.map((p) => ({ property: p.name, ...(byId.get(id(p)) || blank()) })) || null }
  }

  let security = null
  if (payIds.length) {
    const deposits = await Deposit.find({ ...scoped(payIds), status: 'HELD' }).select('property amount agreedAmount adjusted').lean()
    const { residents } = await pendingOf({ organization: user.organization, propertyIds: payIds })
    const figures = (list, property = null) => ({
      residents: list.filter((d) => d.amount > 0).length,
      received: sumOf(list),
      used: sumOf(list, 'adjusted'),
      heldNow: list.reduce((total, d) => total + Math.max(0, d.amount - (d.adjusted || 0)), 0),
      toReceive: pendingTotals(residents, property).security,
    })
    security = { ...figures(deposits), byProperty: perProperty(payIds)?.map((p) => ({ property: p.name, ...figures(deposits.filter((d) => id(d.property) === id(p)), p) })) || null }
  }

  // ── Complaints and the way from lead to resident ───
  const { start, end } = monthRange(month)
  const [complaintRows, leads, bookingsMade, moveIns] = await Promise.all([
    complaintIds.length ? Complaint.find(scoped(complaintIds)).select('status category').lean() : [],
    bookingIds.length ? Enquiry.find({ ...scoped(bookingIds), createdAt: { $gte: start, $lt: end } }).select('name phone property source status visits createdAt').sort({ createdAt: -1 }).lean() : [],
    bookingIds.length ? Booking.countDocuments({ ...scoped(bookingIds), createdAt: { $gte: start, $lt: end }, status: { $nin: ['CANCELLED', 'EXPIRED'] } }) : 0,
    bookingIds.length ? Tenant.countDocuments({ ...scoped(bookingIds), moveInDate: { $gte: start, $lt: end } }) : 0,
  ])
  const complaints = complaintIds.length
    ? { total: complaintRows.length, byStatus: count(complaintRows, 'status'), byCategory: count(complaintRows.filter((c) => !['RESOLVED', 'CLOSED', 'CANCELLED'].includes(c.status)), 'category') }
    : null
  // The funnel counts only the leads that came in this month; the month's bookings and move-ins count all.
  const funnel = bookingIds.length
    ? {
        leads: leads.length,
        visited: leads.filter((l) => l.visits?.some((v) => !['PLANNED', 'NO_SHOW'].includes(v.outcome)) || ['VISITED', 'BOOKED', 'CONVERTED'].includes(l.status)).length,
        booked: leads.filter((l) => ['BOOKED', 'CONVERTED'].includes(l.status)).length,
        movedIn: leads.filter((l) => l.status === 'CONVERTED').length,
        lost: leads.filter((l) => l.status === 'LOST').length,
        bookingsInMonth: bookingsMade,
        moveInsInMonth: moveIns,
        rows: leads.map((l) => ({ name: l.name, phone: l.phone, property: propertyName.get(id(l.property)) || null, source: l.source, status: l.status, cameOn: day(l.createdAt) })),
      }
    : null

  return { today, month, running, previousMonth: before, rent, documents, agreements, money, beds, security, complaints, funnel }
}
