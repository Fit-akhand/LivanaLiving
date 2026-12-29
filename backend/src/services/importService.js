// Residents who already live here, added from an Excel or CSV sheet. Checking changes nothing. Saving reads each
// row again and goes through the same service as "Add existing resident", so every rule is the same.
import Bed from '../models/Bed.js'
import Property from '../models/Property.js'
import Room from '../models/Room.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { readSheet, writeSheet } from '../utils/sheetFile.js'
import { checkPropertyAccess, createError } from './access.js'
import { heldBedIds } from './bookingHolds.js'
import { localPhone } from './bookingService.js'
import { addExistingResident, monthsBetween } from './existingResidentService.js'

export const MAX_IMPORT_ROWS = 300
export const ROWS_AT_ONCE = 25
const MAX_RUPEES = 10_000_000

const CYCLES = ['1 to 7', '15 to 20']
const PAID_BY = { Cash: 'CASH', UPI: 'UPI', 'Bank transfer': 'BANK_TRANSFER', Other: 'OTHER' }
const GENDERS = { male: 'MALE', m: 'MALE', boy: 'MALE', female: 'FEMALE', f: 'FEMALE', girl: 'FEMALE', other: 'OTHER' }

export const COLUMNS = [
  ['room', 'Room', 'Must be filled. The room number, as it is in the app. Already filled for free beds.'],
  ['bed', 'Bed', 'Must be filled. The bed in that room. Already filled for free beds.'],
  ['name', 'Name', 'Must be filled. Full name of the resident. Leave it empty for a bed nobody uses.'],
  ['phone', 'Mobile number', 'Must be filled. 10 digits.'],
  ['gender', 'Gender', 'Must be filled. Male, Female or Other.'],
  ['shiftedOn', 'Shifted on', 'Must be filled. The day they moved in, day first: 05/11/2026 is 5 November 2026.'],
  ['rent', 'Rent', 'Must be filled. Rent for one month in whole rupees.'],
  ['cycle', 'Rent cycle', '1 to 7, or 15 to 20. If empty, it is taken from the day they moved in.'],
  ['dueFrom', 'Rent due from', 'The first month they still have to pay, like 11/2026. Bills are made from that month to this month. If empty: this month.'],
  ['received', 'Security received', 'Security taken till now, in whole rupees. If empty: 0.'],
  ['full', 'Full security', 'The security that was agreed. If empty: the same as the security received.'],
  ['securityDate', 'Security date', 'The day the security was received, day first. If empty: the day they moved in.'],
  ['paidBy', 'Security paid by', 'Cash, UPI, Bank transfer or Other. If empty: Cash.'],
]
const KEYS = COLUMNS.map(([key]) => key)

/* ------------------------------------------------------------ one cell */

const pad = (n) => String(n).padStart(2, '0')
const same = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const plainName = (value, word) => same(value).replace(new RegExp(`^${word}\\s*(no\\.?|number)?\\s*`), '')

const realDay = (year, month, day) => {
  const date = new Date(Date.UTC(year, month - 1, day))
  return year >= 1990 && year < 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${year}-${pad(month)}-${pad(day)}` : null
}

// "05/11/2026", "5-11-26" and "2026-11-05" -> "2026-11-05". Null when it is not a real day. The day comes first.
export const readDay = (value) => {
  const text = String(value).trim()
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/)
  if (m) return realDay(+m[1], +m[2], +m[3])
  m = text.match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})$/)
  return m ? realDay(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]) : null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
// "11/2026", "2026-11", "Nov 2026" or any day of the month -> "2026-11".
export const readMonth = (value) => {
  const text = String(value).trim()
  let m = text.match(/^(\d{1,2})[/.\- ](\d{4})$/)
  if (m) return realDay(+m[2], +m[1], 1)?.slice(0, 7) || null
  m = text.match(/^(\d{4})-(\d{1,2})$/)
  if (m) return realDay(+m[1], +m[2], 1)?.slice(0, 7) || null
  m = text.match(/^([a-z]{3,9})[ \-/']+(\d{4}|\d{2})$/i)
  if (m) {
    const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1
    return month ? realDay(m[2].length === 2 ? 2000 + +m[2] : +m[2], month, 1)?.slice(0, 7) || null : null
  }
  return readDay(text)?.slice(0, 7) || null
}

// "₹8,000.00" -> 8000. Null when it is not whole rupees.
export const readRupees = (value) => {
  const text = String(value).replace(/₹|rs\.?|,|\s|\/-/gi, '')
  if (!/^\d+(\.0+)?$/.test(text)) return null
  const amount = Number(text)
  return amount <= MAX_RUPEES ? amount : null
}

// A real date cell is a count of days; the app keeps it as "2026-11-05" text from here on.
const DATE_COLUMNS = ['shiftedOn', 'dueFrom', 'securityDate']
const cellText = (key, value, old) => {
  if (typeof value !== 'number') return String(value ?? '').trim().slice(0, 200)
  if (DATE_COLUMNS.includes(key) && value > 20000 && value < 80000) return new Date(Date.UTC(1899, 11, 30) + (Math.floor(value) + (old ? 1462 : 0)) * 86400000).toISOString().slice(0, 10)
  return String(value)
}

/* ------------------------------------------------------------- one row */

// What the property looks like now, read once for all rows.
const loadPlace = async (user, propertyId) => {
  for (const permission of [PERMISSIONS.ADD_TENANTS, PERMISSIONS.ADD_ALLOCATIONS, PERMISSIONS.ADD_DUES]) await checkPropertyAccess({ user, propertyId, permission })
  const [rooms, beds, held, mayTakeMoney] = await Promise.all([
    Room.find({ organization: user.organization, property: propertyId, deletedAt: null }).select('roomNumber status').lean(),
    Bed.find({ organization: user.organization, property: propertyId, deletedAt: null }).select('room bedNumber status').lean(),
    heldBedIds(propertyId),
    checkPropertyAccess({ user, propertyId, permission: PERMISSIONS.COLLECT_RENT }).then(() => true, () => false),
  ])
  return { rooms, beds, held, mayTakeMoney }
}

// -> { data } for addExistingResident, and every mistake found in the row.
export const readRow = (cells, place, today = todayInIndia()) => {
  const errors = []
  const wrong = (message) => { errors.push(message); return null }
  const has = (key) => Boolean(String(cells[key] ?? '').trim())

  const room = has('room') ? place.rooms.find((r) => plainName(r.roomNumber, 'room') === plainName(cells.room, 'room')) : wrong('Enter the room.')
  if (has('room') && !room) wrong(`There is no room ${cells.room} in this property.`)
  else if (room && room.status !== 'ACTIVE') wrong(`Room ${cells.room} is not in use.`)
  const bed = room && has('bed') ? place.beds.find((b) => String(b.room) === String(room._id) && plainName(b.bedNumber, 'bed') === plainName(cells.bed, 'bed')) : null
  if (!has('bed')) wrong('Enter the bed.')
  else if (room && !bed) wrong(`There is no bed ${cells.bed} in room ${cells.room}.`)
  else if (bed?.status === 'OCCUPIED') wrong('This bed is already used by someone.')
  else if (bed && bed.status !== 'AVAILABLE') wrong('This bed is not in use now.')
  else if (bed && place.held.has(String(bed._id))) wrong('This bed is kept for a booking.')

  const name = String(cells.name ?? '').trim()
  if (name.length < 2 || name.length > 100) wrong('Enter the full name.')
  let phone = null
  try { phone = localPhone(String(cells.phone ?? '')) } catch { /* said below */ }
  if (!/^[6-9]\d{9}$/.test(phone || '')) phone = wrong('Enter a 10-digit mobile number.')
  const gender = GENDERS[same(cells.gender)] || wrong('Gender must be Male, Female or Other.')

  const day = has('shiftedOn') ? readDay(cells.shiftedOn) || wrong(`"Shifted on" is not a real date: ${cells.shiftedOn}. Write the day first, like 05/11/2026.`) : wrong('Enter the day they shifted.')
  if (day > today) wrong('"Shifted on" cannot be after today.')
  const rent = has('rent') ? readRupees(cells.rent) || wrong('Rent must be in whole rupees.') : wrong('Enter the rent.')
  const cycle = has('cycle') ? CYCLES.find((c) => c === same(cells.cycle).replace(/\s*(-|–|to)\s*/, ' to ')) || wrong('Rent cycle must be "1 to 7" or "15 to 20".') : undefined

  const month = today.slice(0, 7)
  const fromMonth = has('dueFrom') ? readMonth(cells.dueFrom) || wrong(`"Rent due from" is not a month: ${cells.dueFrom}. Write it like 11/2026.`) : month
  if (fromMonth > month) wrong('"Rent due from" cannot be after this month.')
  else if (fromMonth && day && fromMonth < day.slice(0, 7)) wrong('"Rent due from" is before they shifted.')
  else if (fromMonth && monthsBetween(fromMonth, month).length > 36) wrong('"Rent due from" can be at most 36 months back.')

  const received = has('received') ? readRupees(cells.received) ?? wrong('Security received must be in whole rupees.') : 0
  const full = has('full') ? readRupees(cells.full) ?? wrong('Full security must be in whole rupees.') : received
  if (received !== null && full !== null && full < received) wrong('Full security cannot be less than the security received.')
  const securityDay = has('securityDate') ? readDay(cells.securityDate) || wrong(`"Security date" is not a real date: ${cells.securityDate}. Write the day first.`) : day
  if (securityDay > today && has('securityDate')) wrong('"Security date" cannot be after today.')
  const method = has('paidBy') ? Object.entries(PAID_BY).find(([word]) => same(word) === same(cells.paidBy))?.[1] || wrong('Security paid by must be Cash, UPI, Bank transfer or Other.') : 'CASH'
  if (received > 0 && !place.mayTakeMoney) wrong('You are not allowed to record security money here.')

  return {
    errors, phone, bedId: bed ? String(bed._id) : null,
    data: errors.length ? null : {
      bedId: String(bed._id), name, phone, gender, moveInDate: new Date(day), monthlyRent: rent, cycle, makeAgreement: false,
      security: { amount: received, agreed: full, receivedOn: securityDay, method }, rent: { mode: 'UNPAID', fromMonth },
    },
  }
}

const residentsByPhone = async (user, phones) => {
  const people = await Tenant.find({ organization: user.organization, phone: { $in: phones.flatMap((p) => [p, `+91${p}`]) }, status: { $ne: 'LEFT' } }).select('name phone').lean()
  return new Map(people.map((p) => [p.phone.replace(/^\+91/, ''), p]))
}

/* --------------------------------------------------------- the 3 steps */

// 1. The sheet to fill, with the free beds already in it.
export const importTemplate = async ({ user, propertyId }) => {
  const place = await loadPlace(user, propertyId)
  const property = await Property.findById(propertyId).select('name').lean()
  const inOrder = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true })
  const roomOf = new Map(place.rooms.filter((r) => r.status === 'ACTIVE').map((r) => [String(r._id), r.roomNumber]))
  const free = place.beds
    .filter((b) => b.status === 'AVAILABLE' && !place.held.has(String(b._id)) && roomOf.has(String(b.room)))
    .map((b) => [roomOf.get(String(b.room)), b.bedNumber])
    .sort((a, b) => inOrder(a[0], b[0]) || inOrder(a[1], b[1])).slice(0, MAX_IMPORT_ROWS)
  const choice = (key, options) => ({ column: KEYS.indexOf(key), options })
  return {
    fileName: `residents-${String(property?.name || 'property').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'property'}.xlsx`,
    buffer: writeSheet([
      {
        name: 'Residents', widths: [10, 8, 26, 16, 10, 14, 10, 12, 15, 18, 14, 14, 18],
        rows: [COLUMNS.map(([, title]) => title), ...free.map((cells) => KEYS.map((_, i) => cells[i] ?? ''))],
        choices: free.length ? [choice('gender', ['Male', 'Female', 'Other']), choice('cycle', CYCLES), choice('paidBy', Object.keys(PAID_BY))] : [],
      },
      {
        name: 'How to fill', widths: [22, 110],
        rows: [['Column', 'What to write'], ...COLUMNS.map(([, title, help]) => [title, help]), ['', ''],
          ['Good to know', 'One row for each resident. Rows without a name are left out. At most 300 rows.'],
          ['', 'If this month is already paid, write this month in "Rent due from" and record the payment in the app afterwards.'],
          ['', 'Nothing is saved until you have seen every row in the app and pressed Add.']],
      },
    ]),
  }
}

// 2. Every row with its mistakes. Nothing is saved.
export const checkImport = async ({ user, propertyId, file }) => {
  const place = await loadPlace(user, propertyId)
  if (!file) throw createError('Choose the sheet.', 400)
  const { rows, old } = readSheet(file.buffer)

  const headAt = rows.findIndex((r) => r.cells.some((c) => same(c) === 'name') && r.cells.some((c) => same(c) === 'room'))
  if (headAt < 0) throw createError('The first row must have the column names. Download the sheet from here and fill that one.', 400)
  const head = rows[headAt].cells.map(same)
  const at = Object.fromEntries(COLUMNS.map(([key, title]) => [key, head.indexOf(same(title))]))
  const missing = COLUMNS.filter(([key]) => ['room', 'bed', 'name', 'phone', 'gender', 'shiftedOn', 'rent'].includes(key) && at[key] < 0).map(([, title]) => title)
  if (missing.length) throw createError(`These columns are missing: ${missing.join(', ')}.`, 400)

  const list = rows.slice(headAt + 1)
    .map(({ line, cells }) => ({ line, cells: Object.fromEntries(KEYS.map((key) => [key, at[key] < 0 ? '' : cellText(key, cells[at[key]], old)])) }))
    // A free bed nobody was written for is not a mistake.
    .filter(({ cells }) => KEYS.some((key) => !['room', 'bed'].includes(key) && cells[key]))
  if (!list.length) throw createError('There is nobody in this sheet yet. Fill it and choose it again.', 400)
  if (list.length > MAX_IMPORT_ROWS) throw createError(`This sheet has ${list.length} residents. Add at most ${MAX_IMPORT_ROWS} at a time.`, 400)

  const read = list.map((row) => ({ ...row, ...readRow(row.cells, place) }))
  const known = await residentsByPhone(user, read.map((r) => r.phone).filter(Boolean))
  const [phones, beds] = [new Map(), new Map()]
  const out = read.map(({ line, cells, errors, phone, bedId }) => {
    const person = phone && known.get(phone)
    if (person) return { line, cells, already: true, errors: [`${person.name} is already a resident with this mobile number.`] }
    const all = [...errors]
    if (phone && phones.has(phone)) all.push(`The same mobile number is in row ${phones.get(phone)}.`)
    if (bedId && beds.has(bedId)) all.push(`The same bed is in row ${beds.get(bedId)}.`)
    if (phone && !phones.has(phone)) phones.set(phone, line)
    if (bedId && !beds.has(bedId)) beds.set(bedId, line)
    return { line, cells, already: false, errors: all }
  })
  return { rows: out, good: out.filter((r) => !r.errors.length).length, atOnce: ROWS_AT_ONCE }
}

// 3. Adds the good ones, one after another. A row that fails leaves nothing behind and does not stop the rest.
export const addImported = async ({ user, propertyId, rows }) => {
  const place = await loadPlace(user, propertyId)
  const results = []
  for (const { line, cells } of rows) {
    const { data, errors } = readRow(cells, place)
    if (!data) {
      results.push({ line, added: false, reason: errors.join(' ') })
      continue
    }
    try {
      const { tenantId } = await addExistingResident({ user, data })
      results.push({ line, added: true, tenantId })
    } catch (error) {
      if (!error.statusCode) console.error('[import] a row failed:', error.message)
      results.push({ line, added: false, reason: error.statusCode ? error.message : 'Something went wrong. Try this row again.' })
    }
  }
  return { results }
}
