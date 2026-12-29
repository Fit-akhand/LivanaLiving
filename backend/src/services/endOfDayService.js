// End of day: one property, one day, on one page. A manager counts the cash and closes the day.
import Booking from '../models/Booking.js'
import DayClose from '../models/DayClose.js'
import Enquiry from '../models/Enquiry.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import User from '../models/User.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { dayRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { writeSheet } from '../utils/sheetFile.js'
import { accessiblePropertyIds, createError, isOwner, notifyStaff } from './access.js'
import { cashOfDay } from './cashService.js'
import { moneyMoves, round2, sumOf, waitingPayments, wayOf } from './moneyMoves.js'
import { saveOnce } from './saveOnce.js'

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const dmy = (day) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`
const notAhead = (day) => { if (day > todayInIndia()) throw createError('The day cannot be after today.', 400) }

const placeFor = async (user, propertyId) => {
  const allowed = (await accessiblePropertyIds(user)).map(String)
  const property = allowed.includes(String(propertyId)) ? await Property.findOne({ _id: propertyId, organization: user.organization }).select('name').lean() : null
  if (!property) throw createError('You are not assigned to this property.', 403)
  return property
}
// The parts of the page this person has the right to see here.
const partsFor = async (user, propertyId) => {
  const may = async (permission) => (await accessiblePropertyIds(user, permission)).map(String).includes(String(propertyId))
  const [collection, expenses, bookings] = await Promise.all([may(PERMISSIONS.VIEW_PAYMENTS), may(PERMISSIONS.VIEW_EXPENSES), may(PERMISSIONS.VIEW_BOOKINGS)])
  return { collection, expenses, bookings }
}

const moneyOf = async (organization, propertyId, day) => {
  const moves = await moneyMoves({ organization, propertyIds: [propertyId], from: day, to: day })
  const collection = moves.filter((m) => !m.out)
  const expenses = moves.filter((m) => m.kind === 'EXPENSE')
  const givenBack = moves.filter((m) => m.out && m.kind !== 'EXPENSE')
  return { collection, expenses, givenBack, totals: { collection: sumOf(collection), expenses: sumOf(expenses), givenBack: sumOf(givenBack) } }
}
const byWay = (rows) => Object.fromEntries(['CASH', 'ONLINE', 'OTHER'].map((way) => [way.toLowerCase(), sumOf(rows.filter((r) => wayOf(r.method) === way))]))
const part = (rows) => ({ total: sumOf(rows), ...byWay(rows), entries: rows.map(({ holder: _h, property: _p, at: _a, ...row }) => row) })

const bookingsOf = async (organization, propertyId, day) => {
  const { start, end } = dayRange(day)
  const on = { $gte: start, $lt: end }
  const here = { organization, property: propertyId }
  const [bookings, enquiries, visited] = await Promise.all([
    Booking.find({ ...here, $or: [{ createdAt: on }, { confirmedAt: on }, { cancelledAt: on }] }).select('guest tenant createdAt confirmedAt cancelledAt').populate('tenant', 'name').lean(),
    Enquiry.find({ ...here, createdAt: on }).select('name source').sort({ createdAt: 1 }).lean(),
    Enquiry.find({ organization, visits: { $elemMatch: { on, property: { $in: [propertyId, null] } } } }).select('name property visits').lean(),
  ])
  const inDay = (value) => value && value >= start && value < end
  const show = (field) => bookings.filter((b) => inDay(b[field])).map((b) => ({ key: `${field}:${b._id}`, name: b.tenant?.name || b.guest?.name || '—', link: `/bookings/${b._id}` }))
  const same = (e, v) => String(v.property || e.property) === String(propertyId)
  return {
    created: show('createdAt'), confirmed: show('confirmedAt'), cancelled: show('cancelledAt'),
    enquiries: enquiries.map((e) => ({ key: String(e._id), name: e.name, note: e.source, link: '/enquiries' })),
    visits: visited.flatMap((e) => e.visits.filter((v) => inDay(v.on) && same(e, v)).map((v) => ({ key: String(v._id), name: e.name, note: v.outcome, link: '/enquiries' }))),
  }
}

const differences = (then, now) => [['collection', 'Collection'], ['expenses', 'Expenses'], ['givenBack', 'Given back']]
  .filter(([key]) => round2(now[key] - then[key]) !== 0)
  .map(([key, label]) => ({ key, label, then: then[key], now: now[key], change: round2(now[key] - then[key]) }))

export const getDay = async ({ user, propertyId, day = todayInIndia() }) => {
  notAhead(day)
  const property = await placeFor(user, propertyId)
  const { organization } = user
  const [parts, money, closes] = await Promise.all([
    partsFor(user, propertyId), moneyOf(organization, property._id, day), DayClose.find({ property: property._id, day }).sort({ createdAt: -1 }).lean(),
  ])
  const owner = isOwner(user)
  const manager = user.role === 'PROPERTY_MANAGER'
  const seesCash = (id) => owner || String(id) === String(user._id)

  // The owner sees the cash of each manager of this property, and of whoever closed the day.
  const ids = owner
    ? [...new Set([...(await PropertyManagerAssignment.find({ property: property._id, status: 'ACTIVE' }).distinct('manager')), ...closes.map((c) => c.closedBy)].map(String))]
    : manager ? [String(user._id)] : []
  const names = new Map((await User.find({ _id: { $in: ids } }).select('name').lean()).map((u) => [String(u._id), u.name]))
  const [places, sums] = await Promise.all([
    PropertyManagerAssignment.find({ manager: { $in: ids }, status: 'ACTIVE' }).select('manager').lean(),
    Promise.all(ids.map((managerId) => cashOfDay({ organization, managerId, day }))),
  ])
  const cash = ids.map((managerId, i) => (sums[i] ? { manager: managerId, name: names.get(managerId) || '—', places: places.filter((p) => String(p.manager) === managerId).length || 1, ...sums[i] } : null)).filter(Boolean)

  const closings = closes.map((c) => ({
    _id: c._id, at: c.createdAt, byName: c.closedByName, note: c.note,
    totals: Object.fromEntries([...(parts.collection ? ['collection', 'givenBack'] : []), ...(parts.expenses ? ['expenses'] : [])].map((key) => [key, c.totals[key]])),
    cash: c.cash && seesCash(c.closedBy) ? { ...c.cash, difference: round2(c.cash.counted - c.cash.expected) } : null,
  }))
  const last = closes[0]
  let changed = []
  if (last) {
    changed = differences(last.totals, money.totals).filter((c) => (c.key === 'expenses' ? parts.expenses : parts.collection))
    const now = last.cash && cash.find((c) => c.manager === String(last.closedBy))
    if (now && now.expected !== last.cash.expected) changed.push({ key: 'cash', label: 'Cash that should be in hand', then: last.cash.expected, now: now.expected, change: round2(now.expected - last.cash.expected) })
  }

  return {
    property: { _id: property._id, name: property.name }, day, today: todayInIndia(), mayClose: manager,
    collection: parts.collection ? { ...part(money.collection), waiting: await waitingPayments({ organization, propertyIds: [property._id], day }) } : null,
    givenBack: parts.collection ? part(money.givenBack) : null,
    expenses: parts.expenses ? part(money.expenses) : null,
    bookings: parts.bookings ? await bookingsOf(organization, property._id, day) : null,
    cash, closings, changed,
  }
}

// Every property of this person, and which of them are closed that day.
export const listDay = async ({ user, day = todayInIndia() }) => {
  notAhead(day)
  const ids = await accessiblePropertyIds(user)
  const [properties, closes] = await Promise.all([
    Property.find({ _id: { $in: ids } }).select('name').sort({ name: 1 }).lean(),
    DayClose.find({ organization: user.organization, property: { $in: ids }, day }).sort({ createdAt: -1 }).lean(),
  ])
  const rows = properties.map((p) => {
    const close = closes.find((c) => String(c.property) === String(p._id))
    return { _id: p._id, name: p.name, closed: close ? { byName: close.closedByName, at: close.createdAt } : null }
  })
  return { day, properties: rows, closed: rows.filter((r) => r.closed).length }
}

export const closeDay = async ({ user, propertyId, day, note = null, counted = null, reason = null, seen = null, key = null }) => {
  if (user.role !== 'PROPERTY_MANAGER') throw createError('Only a manager can close the day.', 403)
  notAhead(day)
  const property = await placeFor(user, propertyId)
  const { totals } = await moneyOf(user.organization, property._id, day)
  const sums = await cashOfDay({ organization: user.organization, managerId: user._id, day })
  let cash = null
  if (sums) {
    if (counted === null) throw createError('Count the cash and write it.', 400)
    if (seen !== null && seen !== sums.expected) throw createError(`Something changed while you were counting: ${rupees(sums.expected)} should be in hand now. Check it and close again.`, 409)
    if (counted !== sums.expected && !reason) throw createError(`${rupees(sums.expected)} should be in hand. Say why it is different.`, 400)
    cash = { expected: sums.expected, counted, reason: counted === sums.expected ? null : reason }
  }
  const { result, repeated } = await saveOnce({
    user, key, action: 'CLOSE_DAY', payload: { propertyId, day, note, counted, reason },
    work: async (session) => (await DayClose.create([{ organization: user.organization, property: property._id, day, closedBy: user._id, closedByName: user.name || null, note, totals, cash }], { session }))[0],
  })
  if (!repeated) {
    const gap = cash ? round2(cash.counted - cash.expected) : 0
    await notifyStaff({
      organization: user.organization, property: null, type: 'GENERAL', external: false, title: gap ? `Day closed: cash ${gap < 0 ? 'short' : 'extra'}` : 'Day closed',
      message: `${user.name} closed ${dmy(day)} at ${property.name}. Collection ${rupees(totals.collection)}, expenses ${rupees(totals.expenses)}.${gap ? ` Cash ${gap < 0 ? 'short' : 'extra'} by ${rupees(Math.abs(gap))}: ${cash.reason}` : ''}`.slice(0, 480),
      data: { link: `/end-of-day?property=${property._id}&day=${day}` },
    })
  }
  return { closing: { _id: result._id } }
}

const KINDS = { RENT: 'Rent', SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money', SECURITY_BACK: 'Security given back', ADVANCE_BACK: 'Advance given back', BOOKING_BACK: 'Booking money given back' }
const word = (value) => (value === 'UPI' ? 'UPI' : String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()))
// The same page as a sheet, with only the parts this person may see.
export const dayWorkbook = async ({ user, propertyId, day = todayInIndia() }) => {
  const d = await getDay({ user, propertyId, day })
  const ways = (label, p) => (p ? [[label, p.total], [`${label}: cash`, p.cash], [`${label}: online`, p.online], [`${label}: other`, p.other]] : [])
  const last = d.closings[0]
  const summary = [
    ['End of day', ''], ['Property', d.property.name], ['Day', dmy(d.day)], ...ways('Collection', d.collection), ...(d.collection ? [['Waiting to be verified (not counted)', sumOf(d.collection.waiting)]] : []),
    ...ways('Expenses', d.expenses), ...ways('Given back', d.givenBack),
    ...d.cash.flatMap((c) => [
      [`Cash of ${c.name}: when the day began`, c.began], ['Taken', c.taken], ['Spent', c.spent], ['Given back to residents', c.givenBack], ['Handed over', c.handedOver], ['Should be in hand', c.expected],
    ]),
    ['Closed by', last ? last.byName || '—' : 'Not closed'], ...(last?.cash ? [['Counted cash', last.cash.counted], ['Difference', last.cash.difference], ['Reason', last.cash.reason || '']] : []), ...(last?.note ? [['Note', last.note]] : []),
    ...d.changed.map((c) => [`Changed after closing: ${c.label}`, c.change]),
  ]
  const pages = [{ name: 'Summary', widths: [44, 26], rows: summary }]
  if (d.collection) {
    pages.push({ name: 'Collection', widths: [26, 26, 16, 14, 16, 26], rows: [['What', 'Who', 'How', 'Amount (₹)', 'Given back (₹)', 'Waiting to be verified (₹)'],
      ...d.collection.entries.map((e) => [KINDS[e.kind], e.name || '', word(e.method), e.amount]),
      ...d.collection.waiting.map((e) => ['Waiting to be verified', e.name || '', word(e.method), '', '', e.amount]),
      ...d.givenBack.entries.map((e) => [KINDS[e.kind], e.name || '', word(e.method), '', e.amount])] })
  }
  if (d.expenses) pages.push({ name: 'Expenses', widths: [20, 26, 24, 16, 14, 40], rows: [['Category', 'Paid to', 'Who paid', 'How', 'Amount (₹)', 'Note'], ...d.expenses.entries.map((e) => [e.otherType || word(e.category), e.name || '', e.paidByName || '', word(e.method), e.amount, e.note || ''])] })
  if (d.bookings) pages.push({ name: 'Bookings', widths: [22, 30], rows: [['What', 'Who'], ...[['created', 'New booking'], ['confirmed', 'Confirmed'], ['cancelled', 'Cancelled'], ['enquiries', 'Enquiry'], ['visits', 'Visit']].flatMap(([key, label]) => d.bookings[key].map((b) => [label, b.name]))] })
  return { fileName: `end-of-day-${d.property.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${day}.xlsx`, buffer: writeSheet(pages.map((p) => ({ ...p, numbers: true }))) }
}
