// One report screen: who has paid, whose papers and agreements are in order, and how money and beds stand.
// Each section covers only the properties where this user holds the matching permission.
import Advance from '../../models/Advance.js'
import Allocation from '../../models/Allocation.js'
import Complaint from '../../models/Complaint.js'
import Enquiry from '../../models/Enquiry.js'
import Expense from '../../models/Expense.js'
import Payment from '../../models/Payment.js'
import Property from '../../models/Property.js'
import RentDue from '../../models/RentDue.js'
import SignedDocument from '../../models/SignedDocument.js'
import Tenant from '../../models/Tenant.js'
import '../../models/Bed.js'
import '../../models/Room.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { accessiblePropertyIds, createError } from '../../services/access.js'
import { currentMonth, monthRange } from '../../utils/moneyDates.js'
import { collectedIn, collectionRows } from '../../services/monthlyCollection.js'
import { addDays, todayInIndia } from '../../utils/passRules.js'

const id = (value) => String(value?._id || value)
const count = (rows, key) => rows.reduce((totals, row) => ({ ...totals, [row[key]]: (totals[row[key]] || 0) + 1 }), {})
const day = (value) => todayInIndia(new Date(value))

// The months up to and including `month`, oldest first.
export const monthsUpTo = (month, size = 6) => {
  const [year, number] = month.split('-').map(Number)
  return Array.from({ length: size }, (_, i) => new Date(Date.UTC(year, number - size + i, 1)).toISOString().slice(0, 7))
}

export const rentState = ({ amount, paid, overdue }) => (paid >= amount ? 'PAID' : overdue ? 'OVERDUE' : paid > 0 ? 'PARTIAL' : 'UNPAID')

export const endingGroupFor = (end, today) => {
  if (!end) return 'NO_DATE'
  if (end < today) return 'ENDED'
  if (end <= addDays(today, 30)) return 'IN_30'
  if (end <= addDays(today, 60)) return 'IN_60'
  return 'LATER'
}

export const getSummaryReport = async ({ user, propertyId = null, month = currentMonth() }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const scopeFor = async (permission) => {
    const allowed = await accessiblePropertyIds(user, permission)
    return propertyId ? allowed.filter((p) => id(p) === String(propertyId)) : allowed
  }
  if (propertyId && !(await scopeFor(null)).length) throw createError('You are not authorized to access this property.', 403)

  const [tenantIds, paperIds, dueIds, payIds, expenseIds, complaintIds, bookingIds] = await Promise.all([
    scopeFor(PERMISSIONS.VIEW_TENANTS),
    scopeFor([PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_DOCUMENTS]),
    scopeFor([PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS]),
    scopeFor(PERMISSIONS.VIEW_PAYMENTS),
    scopeFor(PERMISSIONS.VIEW_EXPENSES),
    scopeFor(PERMISSIONS.VIEW_COMPLAINTS),
    scopeFor([PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS]),
  ])
  const scoped = (ids) => ({ organization: user.organization, property: { $in: ids } })
  const today = todayInIndia()
  const properties = await Property.find({ organization: user.organization }).select('name').lean()
  const propertyName = new Map(properties.map((p) => [id(p), p.name]))

  const everyone = [...new Set([...tenantIds, ...paperIds, ...dueIds].map(id))]
  const [tenants, stays] = await Promise.all([
    Tenant.find({ ...scoped(everyone) }).select('name phone property status moveInDate agreementEndDate kyc.status kyc.documents.kind kyc.police.status').lean(),
    Allocation.find({ ...scoped(everyone), status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean(),
  ])
  const place = new Map(stays.map((a) => [id(a.tenant), a.room && a.bed ? `${a.room.roomNumber} · ${a.bed.bedNumber}` : null]))
  const tenantById = new Map(tenants.map((t) => [id(t), t]))
  const living = (ids) => {
    const allowed = new Set(ids.map(id))
    return tenants.filter((t) => allowed.has(id(t.property)) && ['ACTIVE', 'NOTICE_PERIOD'].includes(t.status))
  }
  const who = (tenantId) => {
    const t = tenantById.get(id(tenantId))
    return { tenantId: id(tenantId), name: t?.name || 'Resident', phone: t?.phone || null, property: propertyName.get(id(t?.property)) || null, place: place.get(id(tenantId)) || null }
  }

  // ── Rent: who has paid for the month ───────────────
  let rent = null
  if (dueIds.length) {
    const dues = await RentDue.find({ ...scoped(dueIds), billingMonth: month, status: { $ne: 'CANCELLED' } }).select('tenant amount paidAmount dueDate status').lean()
    const rows = dues.map((d) => ({ ...who(d.tenant), amount: d.amount, paid: d.paidAmount, balance: Math.max(0, d.amount - d.paidAmount), dueDate: d.dueDate, state: rentState({ amount: d.amount, paid: d.paidAmount, overdue: d.status === 'OVERDUE' || day(d.dueDate) < today }) }))
    const billed = new Set(rows.map((r) => r.tenantId))
    // Living there but with no rent raised for the month.
    for (const t of living(dueIds)) if (!billed.has(id(t))) rows.push({ ...who(t._id), amount: 0, paid: 0, balance: 0, dueDate: null, state: 'NOT_BILLED' })
    const total = (key) => rows.reduce((sum, r) => sum + r[key], 0)
    // With no rent created for this month, the screen offers the latest earlier month that has some.
    const earlier = dues.length ? null : await RentDue.findOne({ ...scoped(dueIds), billingMonth: { $lt: month }, status: { $ne: 'CANCELLED' } }).sort({ billingMonth: -1 }).select('billingMonth').lean()
    rent = { raised: dues.length, hasRent: dues.length > 0, earlierMonth: earlier?.billingMonth || null, lastRentMonth: earlier?.billingMonth || null, counts: count(rows, 'state'), billed: total('amount'), collected: total('paid'), pending: total('balance'), rows: rows.sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)) }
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
  const sum = (rows) => rows.reduce((total, r) => total + r.amount, 0)
  const months = monthsUpTo(month)
  const range = { $gte: monthRange(months[0]).start, $lt: monthRange(month).end }
  const [payments, expenses, collected, advances] = await Promise.all([
    payIds.length ? Payment.find({ ...scoped(payIds), status: 'VERIFIED', paymentDate: range }).select('amount method paymentDate').lean() : [],
    expenseIds.length ? Expense.find({ ...scoped(expenseIds), status: 'ACTIVE', expenseDate: range }).select('amount category expenseDate').lean() : [],
    payIds.length ? collectionRows({ organization: user.organization, propertyIds: payIds, months }) : [],
    payIds.length ? Advance.find({ ...scoped(payIds), status: 'ACTIVE' }).select('amount receivedOn balance applied.amount applied.at returns.amount returns.returnedOn').lean() : [],
  ])
  // Rent and security collected in a month, kept apart so the screen can show both.
  const split = (m) => collected.filter((r) => r.month === m).reduce((t, r) => ({ rent: t.rent + r.rent, security: t.security + r.security }), { rent: 0, security: 0 })
  // Advance rent: what came in, what paid rent and what was given back in the month, and what is held now.
  const advance = advances.length
    ? {
        received: sum(advances.filter((a) => String(a.receivedOn).startsWith(month))),
        used: sum(advances.flatMap((a) => a.applied || []).filter((x) => day(x.at).startsWith(month))),
        returned: sum(advances.flatMap((a) => a.returns || []).filter((x) => String(x.returnedOn).startsWith(month))),
        heldNow: advances.reduce((total, a) => total + (a.balance || 0), 0),
      }
    : null
  const inMonth = (rows, key, m) => rows.filter((r) => day(r[key]).startsWith(m))
  const grouped = (rows, key) => Object.entries(rows.reduce((totals, r) => ({ ...totals, [r[key]]: (totals[r[key]] || 0) + r.amount }), {})).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount)
  const money = payIds.length || expenseIds.length
    ? {
        months: months.map((m) => ({ month: m, ...(payIds.length ? { collection: collectedIn(collected, m), ...split(m) } : {}), ...(expenseIds.length ? { expenses: sum(inMonth(expenses, 'expenseDate', m)) } : {}) })),
        byCategory: grouped(inMonth(expenses, 'expenseDate', month), 'category'),
        byMethod: grouped(inMonth(payments, 'paymentDate', month), 'method'),
        advance,
      }
    : null

  // ── Complaints and the way from lead to resident ───
  const { start, end } = monthRange(month)
  const [complaintRows, leads] = await Promise.all([
    complaintIds.length ? Complaint.find(scoped(complaintIds)).select('status category').lean() : [],
    bookingIds.length ? Enquiry.find({ ...scoped(bookingIds), createdAt: { $gte: start, $lt: end } }).select('status visits').lean() : [],
  ])
  const complaints = complaintIds.length
    ? { total: complaintRows.length, byStatus: count(complaintRows, 'status'), byCategory: count(complaintRows.filter((c) => !['RESOLVED', 'CLOSED', 'CANCELLED'].includes(c.status)), 'category') }
    : null
  const funnel = bookingIds.length
    ? {
        leads: leads.length,
        visited: leads.filter((l) => l.visits?.some((v) => !['PLANNED', 'NO_SHOW'].includes(v.outcome)) || ['VISITED', 'BOOKED', 'CONVERTED'].includes(l.status)).length,
        booked: leads.filter((l) => ['BOOKED', 'CONVERTED'].includes(l.status)).length,
        movedIn: leads.filter((l) => l.status === 'CONVERTED').length,
        lost: leads.filter((l) => l.status === 'LOST').length,
      }
    : null

  return { today, month, rent, documents, agreements, money, complaints, funnel }
}
